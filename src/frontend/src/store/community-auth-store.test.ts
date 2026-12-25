import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DEVICE_FP_STORAGE_KEY, getOrCreateDeviceFingerprint } from '../lib/device-fingerprint';
import {
  AUTH_STORAGE_KEY,
  CONFIG_STORAGE_KEY,
  DEFAULT_AUTH_WORKER_URL,
  DEFAULT_GOOGLE_CLIENT_ID,
  DEFAULT_GRACE_PERIOD_DAYS,
  communityAuthStore,
  evaluateOfflineGrace,
} from './community-auth-store';

function makeFakeJwt(payload: Record<string, unknown>): string {
  const b64url = (obj: Record<string, unknown>) =>
    btoa(JSON.stringify(obj)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  return `${b64url({ alg: 'HS256', typ: 'JWT' })}.${b64url(payload)}.fakesig`;
}

function makeResponse(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const memStorage = new Map<string, string>();
const localStorageMock: Storage = {
  get length() { return memStorage.size; },
  clear() { memStorage.clear(); },
  getItem(k: string) { return memStorage.has(k) ? memStorage.get(k)! : null; },
  key(i: number) { return Array.from(memStorage.keys())[i] ?? null; },
  removeItem(k: string) { memStorage.delete(k); },
  setItem(k: string, v: string) { memStorage.set(k, String(v)); },
};
vi.stubGlobal('localStorage', localStorageMock);

describe('communityAuthStore', () => {
  beforeEach(() => {
    localStorage.clear();
    communityAuthStore.resetForTests();
  });

  it('creates a stable 64-char SHA-256 deviceFingerprint persisted separately from auth session', async () => {
    const fp1 = await getOrCreateDeviceFingerprint();
    const fp2 = await getOrCreateDeviceFingerprint();
    expect(fp1).toMatch(/^[a-f0-9]{64}$/);
    expect(fp2).toBe(fp1);
    expect(localStorage.getItem(DEVICE_FP_STORAGE_KEY)).toBe(fp1);

    communityAuthStore.logoutClearSession();
    expect(localStorage.getItem(DEVICE_FP_STORAGE_KEY)).toBe(fp1);
  });

  it('runs login -> redeem -> simulated refresh -> verify keeping status active', async () => {
    const nowSec = Math.floor(Date.now() / 1000);
    const entJwt = makeFakeJwt({
      sub: 'user-1',
      type: 'entitlement',
      couponId: 'cp-1',
      code: 'TX-PRO-AAAA-BBBB',
      tier: 'PRO',
      deviceFingerprint: await getOrCreateDeviceFingerprint(),
      iat: nowSec,
      exp: nowSec + 14 * 86400,
    });

    const mockFetch = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/auth/google')) {
        return makeResponse(200, {
          ok: true,
          sessionToken: 'sess-tok-1',
          user: { id: 'user-1', email: 'tech@profixer.my', name: 'Tech One' },
          activeCoupon: null,
        });
      }
      if (url.endsWith('/coupons/redeem')) {
        return makeResponse(200, {
          ok: true,
          entitlementToken: entJwt,
          entitlement: {
            userId: 'user-1',
            couponId: 'cp-1',
            code: 'TX-PRO-AAAA-BBBB',
            tier: 'PRO',
            deviceFingerprint: await getOrCreateDeviceFingerprint(),
            maxDevices: 2,
            activeDevices: 1,
            expiresAt: new Date((nowSec + 14 * 86400) * 1000).toISOString(),
          },
        });
      }
      if (url.endsWith('/entitlement/verify')) {
        return makeResponse(200, {
          ok: true,
          valid: true,
          entitlement: {
            userId: 'user-1',
            couponId: 'cp-1',
            code: 'TX-PRO-AAAA-BBBB',
            tier: 'PRO',
            deviceFingerprint: await getOrCreateDeviceFingerprint(),
            maxDevices: 2,
            expiresAt: new Date((nowSec + 14 * 86400) * 1000).toISOString(),
          },
        });
      }
      return makeResponse(404, { ok: false, error: 'NOT_FOUND' });
    });

    communityAuthStore.setConfig({ workerUrl: 'https://auth.example.workers.dev' });
    communityAuthStore.setFetchForTests(mockFetch as unknown as typeof fetch);

    expect(await communityAuthStore.signInWithGoogleIdToken('google-id-tok')).toBe(true);
    expect(communityAuthStore.get().user?.email).toBe('tech@profixer.my');

    expect(await communityAuthStore.redeemCoupon('tx-pro-aaaa-bbbb')).toBe(true);
    expect(communityAuthStore.get().entitlementStatus).toBe('active');
    expect(communityAuthStore.get().gracePeriodDays).toBe(DEFAULT_GRACE_PERIOD_DAYS);

    // Simulate full browser refresh by reloading purely from localStorage.
    communityAuthStore.reloadFromStorage();
    expect(communityAuthStore.get().sessionToken).toBe('sess-tok-1');
    expect(communityAuthStore.get().entitlementToken).toBe(entJwt);

    const status = await communityAuthStore.verifyEntitlement();
    expect(status).toBe('active');
    expect(communityAuthStore.get().activeCoupon?.code).toBe('TX-PRO-AAAA-BBBB');
  });

  it('maps 403 and 409 coupon errors cleanly', async () => {
    communityAuthStore.setConfig({ workerUrl: 'https://auth.example.workers.dev' });

    const errorCases: Array<[number, string]> = [
      [403, 'COUPON_REVOKED'],
      [403, 'COUPON_EXPIRED'],
      [403, 'MAX_DEVICES_REACHED'],
      [409, 'COUPON_ALREADY_REDEEMED'],
    ];

    communityAuthStore.setFetchForTests(
      (async (url: RequestInfo | URL) => {
        if (String(url).endsWith('/auth/google')) {
          return makeResponse(200, {
            ok: true,
            sessionToken: 'sess-err',
            user: { id: 'u1', email: 'a@b.my' },
            activeCoupon: null,
          });
        }
        return makeResponse(404, { ok: false, error: 'NOT_FOUND' });
      }) as unknown as typeof fetch,
    );
    await communityAuthStore.signInWithGoogleIdToken('tok');

    for (const [httpStatus, code] of errorCases) {
      communityAuthStore.setFetchForTests(
        (async () => makeResponse(httpStatus, { ok: false, error: code })) as unknown as typeof fetch,
      );
      const ok = await communityAuthStore.redeemCoupon('TX-PRO-TEST-0001');
      expect(ok).toBe(false);
      expect(communityAuthStore.get().error?.status).toBe(httpStatus);
      expect(communityAuthStore.get().error?.code).toBe(code);
    }
  });

  it('allows offline_grace within 14 days and expires once past exp or grace period', () => {
    const nowMs = Date.now();
    const nowSec = Math.floor(nowMs / 1000);
    const validJwt = makeFakeJwt({
      sub: 'user-1',
      type: 'entitlement',
      deviceFingerprint: 'abc',
      iat: nowSec,
      exp: nowSec + 20 * 86400,
    });

    expect(
      evaluateOfflineGrace(
        {
          entitlementToken: validJwt,
          gracePeriodDays: 14,
          lastVerifiedAt: new Date(nowMs - 5 * 86400_000).toISOString(),
          deviceFingerprint: 'abc',
        },
        nowMs,
      ),
    ).toBe('offline_grace');

    expect(
      evaluateOfflineGrace(
        {
          entitlementToken: validJwt,
          gracePeriodDays: 14,
          lastVerifiedAt: new Date(nowMs - 15 * 86400_000).toISOString(),
          deviceFingerprint: 'abc',
        },
        nowMs,
      ),
    ).toBe('expired');

    const expiredJwt = makeFakeJwt({
      sub: 'user-1',
      type: 'entitlement',
      deviceFingerprint: 'abc',
      iat: nowSec - 20 * 86400,
      exp: nowSec - 10,
    });
    expect(
      evaluateOfflineGrace(
        {
          entitlementToken: expiredJwt,
          gracePeriodDays: 14,
          lastVerifiedAt: new Date(nowMs).toISOString(),
          deviceFingerprint: 'abc',
        },
        nowMs,
      ),
    ).toBe('expired');
  });

  it('logoutClearSession removes only auth session while preserving device fingerprint and unrelated storage', async () => {
    localStorage.setItem('tracex-unrelated-note', 'keep-me');
    const fp = await getOrCreateDeviceFingerprint();
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify({ sessionToken: 's1', entitlementToken: '' }));
    communityAuthStore.reloadFromStorage();

    communityAuthStore.logoutClearSession();
    expect(localStorage.getItem(AUTH_STORAGE_KEY)).toBeNull();
    expect(localStorage.getItem(DEVICE_FP_STORAGE_KEY)).toBe(fp);
    expect(localStorage.getItem('tracex-unrelated-note')).toBe('keep-me');
  });

  it('uses production Worker URL and Google Client ID defaults and clears stale entitlement on account switch', async () => {
    expect(DEFAULT_AUTH_WORKER_URL).toBe('https://tracex-auth-worker.azulrustam.workers.dev');
    expect(DEFAULT_AUTH_WORKER_URL.endsWith('/')).toBe(false);
    expect(DEFAULT_GOOGLE_CLIENT_ID).toBe('575689730785-uvktknngjar62eglk9t7kkj48ijgg6k9.apps.googleusercontent.com');

    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify({ workerUrl: '   ', googleClientId: '' }));
    const nowSec = Math.floor(Date.now() / 1000);
    const user1EntJwt = makeFakeJwt({
      sub: 'user-1',
      type: 'entitlement',
      couponId: 'cp-1',
      code: 'TX-PRO-AAAA-BBBB',
      tier: 'PRO',
      deviceFingerprint: await getOrCreateDeviceFingerprint(),
      iat: nowSec,
      exp: nowSec + 14 * 86400,
    });
    localStorage.setItem(
      AUTH_STORAGE_KEY,
      JSON.stringify({
        sessionToken: 'sess-u1',
        entitlementToken: user1EntJwt,
        gracePeriodDays: 14,
        user: { id: 'user-1', email: 'u1@profixer.my' },
        activeCoupon: { id: 'cp-1', code: 'TX-PRO-AAAA-BBBB', tier: 'PRO', maxDevices: 2 },
        entitlement: { userId: 'user-1', couponId: 'cp-1', code: 'TX-PRO-AAAA-BBBB', tier: 'PRO', deviceFingerprint: 'fp', maxDevices: 2, expiresAt: new Date((nowSec + 14 * 86400) * 1000).toISOString() },
        lastVerifiedAt: new Date().toISOString(),
      }),
    );

    communityAuthStore.reloadFromStorage();
    expect(communityAuthStore.get().workerUrl).toBe(DEFAULT_AUTH_WORKER_URL);
    expect(communityAuthStore.get().googleClientId).toBe(DEFAULT_GOOGLE_CLIENT_ID);

    communityAuthStore.setFetchForTests(
      (async () =>
        makeResponse(200, {
          ok: true,
          sessionToken: 'sess-u2',
          user: { id: 'user-2', email: 'u2@profixer.my' },
          activeCoupon: null,
        })) as unknown as typeof fetch,
    );

    expect(await communityAuthStore.signInWithGoogleIdToken('tok-u2')).toBe(true);
    expect(communityAuthStore.get().user?.id).toBe('user-2');
    expect(communityAuthStore.get().entitlementToken).toBe('');
    expect(communityAuthStore.get().entitlement).toBeNull();
    expect(communityAuthStore.get().entitlementStatus).toBe('none');
  });
});
