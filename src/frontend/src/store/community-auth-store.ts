/**
 * TraceX Litar Broad (PROFIXER MAJU ENTERPRISE) — Community Auth & Coupon Store.
 *
 * Connects to the standalone Cloudflare Worker (`tracex-auth-worker`) endpoints:
 *   - POST /auth/google
 *   - POST /coupons/redeem
 *   - POST /entitlement/verify
 *
 * Strictly isolated from `tracex_db` IndexedDB, library files, and board viewer
 * state (never affects `isolateBoardview: true`).
 */
import { useSyncExternalStore } from 'react';
import { getDefaultDeviceName, getOrCreateDeviceFingerprint } from '../lib/device-fingerprint';

export const AUTH_STORAGE_KEY = 'tracex-community-auth-v1';
export const CONFIG_STORAGE_KEY = 'tracex-community-config-v1';
export const DEFAULT_GRACE_PERIOD_DAYS = 14;

const VERIFY_INTERVAL_MS = 6 * 60 * 60 * 1000;

export type EntitlementStatus = 'none' | 'active' | 'offline_grace' | 'revoked' | 'expired';

export interface CommunityUser {
  id: string;
  email: string;
  name?: string | null;
  picture?: string | null;
  role?: string;
}

export interface CommunityCouponSummary {
  id: string;
  code: string;
  tier: string;
  maxDevices: number;
  activeDevices?: number;
  status?: string;
  expiresAt?: string | null;
  redeemedAt?: string | null;
}

export interface CommunityEntitlement {
  userId: string;
  couponId: string;
  code: string;
  tier: string;
  deviceFingerprint: string;
  maxDevices: number;
  activeDevices?: number;
  expiresAt: string;
  couponExpiresAt?: string | null;
}

export interface CommunityErrorInfo {
  status: number;
  code: string;
  detail?: string;
}

export interface CommunityConfig {
  workerUrl: string;
  googleClientId: string;
}

export interface PersistedAuthData {
  sessionToken: string;
  entitlementToken: string;
  gracePeriodDays: number;
  user: CommunityUser | null;
  activeCoupon: CommunityCouponSummary | null;
  entitlement: CommunityEntitlement | null;
  lastVerifiedAt: string | null;
}

export interface CommunityAuthState extends PersistedAuthData {
  workerUrl: string;
  googleClientId: string;
  deviceFingerprint: string;
  entitlementStatus: EntitlementStatus;
  modalOpen: boolean;
  busy: boolean;
  verifying: boolean;
  error: CommunityErrorInfo | null;
}

interface JwtPayloadLike {
  sub?: string;
  type?: string;
  exp?: number;
  iat?: number;
  deviceFingerprint?: string;
  tier?: string;
  code?: string;
  couponId?: string;
}

type FetchLike = typeof fetch;

export const DEFAULT_AUTH_WORKER_URL = 'https://tracex-auth-worker.azulrustam.workers.dev';
export const DEFAULT_GOOGLE_CLIENT_ID = '575689730785-uvktknngjar62eglk9t7kkj48ijgg6k9.apps.googleusercontent.com';

const ENV_WORKER_URL =
  typeof import.meta !== 'undefined' && typeof import.meta.env?.VITE_TRACEX_AUTH_WORKER_URL === 'string' && import.meta.env.VITE_TRACEX_AUTH_WORKER_URL.trim()
    ? import.meta.env.VITE_TRACEX_AUTH_WORKER_URL.trim().replace(/\/+$/, '')
    : DEFAULT_AUTH_WORKER_URL;

const ENV_GOOGLE_CLIENT_ID =
  typeof import.meta !== 'undefined' && typeof import.meta.env?.VITE_GOOGLE_CLIENT_ID === 'string' && import.meta.env.VITE_GOOGLE_CLIENT_ID.trim()
    ? import.meta.env.VITE_GOOGLE_CLIENT_ID.trim()
    : DEFAULT_GOOGLE_CLIENT_ID;

function normalizeWorkerUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

function emptyAuthData(): PersistedAuthData {
  return {
    sessionToken: '',
    entitlementToken: '',
    gracePeriodDays: DEFAULT_GRACE_PERIOD_DAYS,
    user: null,
    activeCoupon: null,
    entitlement: null,
    lastVerifiedAt: null,
  };
}

function loadConfig(): CommunityConfig {
  const defaults: CommunityConfig = {
    workerUrl: ENV_WORKER_URL,
    googleClientId: ENV_GOOGLE_CLIENT_ID,
  };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<CommunityConfig>;
    const savedWorkerUrl = typeof parsed.workerUrl === 'string' ? normalizeWorkerUrl(parsed.workerUrl) : '';
    const savedClientId = typeof parsed.googleClientId === 'string' ? parsed.googleClientId.trim() : '';
    return {
      workerUrl: savedWorkerUrl || defaults.workerUrl,
      googleClientId: savedClientId || defaults.googleClientId,
    };
  } catch {
    return defaults;
  }
}

function saveConfig(config: CommunityConfig): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* private mode / quota */
  }
}

function loadAuthData(): PersistedAuthData {
  if (typeof localStorage === 'undefined') return emptyAuthData();
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return emptyAuthData();
    const parsed = JSON.parse(raw) as Partial<PersistedAuthData>;
    const grace =
      typeof parsed.gracePeriodDays === 'number' && Number.isFinite(parsed.gracePeriodDays) && parsed.gracePeriodDays >= 1
        ? parsed.gracePeriodDays
        : DEFAULT_GRACE_PERIOD_DAYS;
    return {
      sessionToken: typeof parsed.sessionToken === 'string' ? parsed.sessionToken : '',
      entitlementToken: typeof parsed.entitlementToken === 'string' ? parsed.entitlementToken : '',
      gracePeriodDays: grace,
      user: parsed.user && typeof parsed.user === 'object' ? parsed.user : null,
      activeCoupon: parsed.activeCoupon && typeof parsed.activeCoupon === 'object' ? parsed.activeCoupon : null,
      entitlement: parsed.entitlement && typeof parsed.entitlement === 'object' ? parsed.entitlement : null,
      lastVerifiedAt: typeof parsed.lastVerifiedAt === 'string' ? parsed.lastVerifiedAt : null,
    };
  } catch {
    return emptyAuthData();
  }
}

function saveAuthData(state: CommunityAuthState): void {
  if (typeof localStorage === 'undefined') return;
  const payload: PersistedAuthData = {
    sessionToken: state.sessionToken,
    entitlementToken: state.entitlementToken,
    gracePeriodDays: state.gracePeriodDays,
    user: state.user,
    activeCoupon: state.activeCoupon,
    entitlement: state.entitlement,
    lastVerifiedAt: state.lastVerifiedAt,
  };
  try {
    localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    /* private mode / quota */
  }
}

function clearAuthStorageOnly(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * Decode a JWT payload segment without verifying its signature (used locally
 * for offline grace-period inspection only; authoritative verification always
 * happens on the Cloudflare Worker).
 */
export function decodeJwtPayload(token: string): JwtPayloadLike | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  try {
    const padded = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padLen = (4 - (padded.length % 4)) % 4;
    const binary = atob(padded + '='.repeat(padLen));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    const text = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' ? (parsed as JwtPayloadLike) : null;
  } catch {
    return null;
  }
}

/**
 * Evaluate whether a stored `entitlementToken` can continue in offline grace mode.
 */
export function evaluateOfflineGrace(
  data: Pick<PersistedAuthData, 'entitlementToken' | 'gracePeriodDays' | 'lastVerifiedAt'> & {
    deviceFingerprint?: string;
  },
  nowMs = Date.now(),
): EntitlementStatus {
  if (!data.entitlementToken) return 'none';
  const payload = decodeJwtPayload(data.entitlementToken);
  if (!payload || payload.type !== 'entitlement' || typeof payload.exp !== 'number') {
    return 'expired';
  }
  if (nowMs >= payload.exp * 1000) {
    return 'expired';
  }
  if (
    data.deviceFingerprint &&
    payload.deviceFingerprint &&
    data.deviceFingerprint !== payload.deviceFingerprint
  ) {
    return 'expired';
  }

  const graceDays =
    typeof data.gracePeriodDays === 'number' && data.gracePeriodDays >= 1
      ? data.gracePeriodDays
      : DEFAULT_GRACE_PERIOD_DAYS;
  const anchorMs = data.lastVerifiedAt
    ? Date.parse(data.lastVerifiedAt)
    : typeof payload.iat === 'number'
      ? payload.iat * 1000
      : NaN;

  if (Number.isFinite(anchorMs)) {
    const elapsedMs = nowMs - anchorMs;
    if (elapsedMs > graceDays * 24 * 60 * 60 * 1000) {
      return 'expired';
    }
  }
  return 'offline_grace';
}

function buildInitialState(): CommunityAuthState {
  const cfg = loadConfig();
  const data = loadAuthData();
  const initialStatus = data.entitlementToken
    ? evaluateOfflineGrace(data)
    : 'none';
  return {
    ...data,
    workerUrl: cfg.workerUrl,
    googleClientId: cfg.googleClientId,
    deviceFingerprint: '',
    entitlementStatus: initialStatus,
    modalOpen: false,
    busy: false,
    verifying: false,
    error: null,
  };
}

class CommunityAuthStore {
  private snap: CommunityAuthState = buildInitialState();
  private listeners = new Set<() => void>();
  private fetchImpl: FetchLike = (...args) => fetch(...args);
  private verifyPromise: Promise<EntitlementStatus> | null = null;

  subscribe = (cb: () => void): (() => void) => {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  };

  get = (): CommunityAuthState => this.snap;

  private emit(patch: Partial<CommunityAuthState>, persist = false): void {
    this.snap = { ...this.snap, ...patch };
    if (persist) {
      saveAuthData(this.snap);
    }
    this.listeners.forEach(fn => fn());
  }

  openModal(): void {
    this.emit({ modalOpen: true, error: null });
    void this.initDeviceFingerprint();
  }

  closeModal(): void {
    this.emit({ modalOpen: false });
  }

  setConfig(patch: Partial<CommunityConfig>): void {
    const nextWorkerUrl =
      patch.workerUrl !== undefined ? normalizeWorkerUrl(patch.workerUrl) : this.snap.workerUrl;
    const nextClientId =
      patch.googleClientId !== undefined ? patch.googleClientId.trim() : this.snap.googleClientId;
    saveConfig({ workerUrl: nextWorkerUrl, googleClientId: nextClientId });
    this.emit({ workerUrl: nextWorkerUrl, googleClientId: nextClientId, error: null });
  }

  setFetchForTests(customFetch: FetchLike | null): void {
    this.fetchImpl = customFetch ?? ((...args) => fetch(...args));
  }

  reloadFromStorage(): void {
    const cfg = loadConfig();
    const data = loadAuthData();
    const status = data.entitlementToken ? evaluateOfflineGrace(data) : 'none';
    this.snap = {
      ...data,
      workerUrl: cfg.workerUrl,
      googleClientId: cfg.googleClientId,
      deviceFingerprint: '',
      entitlementStatus: status,
      modalOpen: false,
      busy: false,
      verifying: false,
      error: null,
    };
    this.listeners.forEach(fn => fn());
  }

  resetForTests(): void {
    clearAuthStorageOnly();
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.removeItem(CONFIG_STORAGE_KEY);
      } catch {
        /* ignore */
      }
    }
    this.fetchImpl = (...args) => fetch(...args);
    this.verifyPromise = null;
    this.snap = buildInitialState();
    this.listeners.forEach(fn => fn());
  }

  async initDeviceFingerprint(): Promise<string> {
    if (this.snap.deviceFingerprint) return this.snap.deviceFingerprint;
    const fp = await getOrCreateDeviceFingerprint();
    const patch: Partial<CommunityAuthState> = { deviceFingerprint: fp };
    if (this.snap.entitlementToken && this.snap.entitlementStatus === 'offline_grace') {
      patch.entitlementStatus = evaluateOfflineGrace({ ...this.snap, deviceFingerprint: fp });
    }
    this.emit(patch);
    return fp;
  }

  private async postJson<T>(
    path: string,
    body: Record<string, unknown>,
    bearerToken?: string,
  ): Promise<{ ok: true; status: number; data: T } | { ok: false; status: number; code: string; detail?: string }> {
    const base = normalizeWorkerUrl(this.snap.workerUrl);
    if (!base) {
      return { ok: false, status: 0, code: 'WORKER_URL_MISSING' };
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }

    let res: Response;
    try {
      res = await this.fetchImpl(`${base}${path}`, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
      });
    } catch (err) {
      return {
        ok: false,
        status: 0,
        code: 'NETWORK_ERROR',
        detail: err instanceof Error ? err.message : String(err),
      };
    }

    let parsed: Record<string, unknown> = {};
    try {
      parsed = (await res.json()) as Record<string, unknown>;
    } catch {
      parsed = {};
    }

    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        code: typeof parsed.error === 'string' ? parsed.error : `HTTP_${res.status}`,
        detail: typeof parsed.message === 'string' ? parsed.message : undefined,
      };
    }

    return { ok: true, status: res.status, data: parsed as T };
  }

  async signInWithGoogleIdToken(idToken: string): Promise<boolean> {
    const cleanToken = idToken.trim();
    if (!cleanToken) {
      this.emit({ error: { status: 400, code: 'GOOGLE_ID_TOKEN_REQUIRED' } });
      return false;
    }

    this.emit({ busy: true, error: null });
    await this.initDeviceFingerprint();

    const res = await this.postJson<{
      ok: true;
      sessionToken: string;
      user: CommunityUser;
      activeCoupon: CommunityCouponSummary | null;
    }>('/auth/google', { idToken: cleanToken });

    if (!res.ok) {
      this.emit({
        busy: false,
        error: { status: res.status, code: res.code, detail: res.detail },
      });
      return false;
    }

    const entPayload = this.snap.entitlementToken ? decodeJwtPayload(this.snap.entitlementToken) : null;
    const isDifferentUser = Boolean(entPayload?.sub && entPayload.sub !== res.data.user.id);

    this.emit(
      {
        busy: false,
        error: null,
        sessionToken: res.data.sessionToken,
        user: res.data.user,
        activeCoupon: res.data.activeCoupon ?? null,
        ...(isDifferentUser
          ? {
              entitlementToken: '',
              entitlement: null,
              lastVerifiedAt: null,
              entitlementStatus: 'none' as EntitlementStatus,
            }
          : {}),
      },
      true,
    );
    return true;
  }

  async redeemCoupon(rawCode: string, deviceName?: string): Promise<boolean> {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      this.emit({ error: { status: 400, code: 'COUPON_CODE_REQUIRED' } });
      return false;
    }
    if (!this.snap.sessionToken) {
      this.emit({ error: { status: 401, code: 'SESSION_TOKEN_REQUIRED' } });
      return false;
    }

    this.emit({ busy: true, error: null });
    const fp = await this.initDeviceFingerprint();

    const res = await this.postJson<{
      ok: true;
      entitlementToken: string;
      entitlement: CommunityEntitlement;
    }>(
      '/coupons/redeem',
      {
        code,
        deviceFingerprint: fp,
        deviceName: (deviceName || getDefaultDeviceName()).slice(0, 120),
      },
      this.snap.sessionToken,
    );

    if (!res.ok) {
      this.emit({
        busy: false,
        error: { status: res.status, code: res.code, detail: res.detail },
      });
      return false;
    }

    const ent = res.data.entitlement;
    const nowIso = new Date().toISOString();
    const activeCoupon: CommunityCouponSummary = {
      id: ent.couponId,
      code: ent.code,
      tier: ent.tier,
      maxDevices: ent.maxDevices,
      activeDevices: ent.activeDevices,
      status: 'ACTIVE',
      expiresAt: ent.couponExpiresAt ?? ent.expiresAt,
      redeemedAt: this.snap.activeCoupon?.redeemedAt ?? nowIso,
    };

    this.emit(
      {
        busy: false,
        error: null,
        entitlementToken: res.data.entitlementToken,
        entitlement: ent,
        activeCoupon,
        entitlementStatus: 'active',
        lastVerifiedAt: nowIso,
      },
      true,
    );
    return true;
  }

  async verifyEntitlement(): Promise<EntitlementStatus> {
    if (this.verifyPromise) return this.verifyPromise;

    this.verifyPromise = (async () => {
      const fp = await this.initDeviceFingerprint();
      if (!this.snap.entitlementToken) {
        this.emit({ entitlementStatus: 'none', verifying: false });
        return 'none' as EntitlementStatus;
      }

      if (!this.snap.workerUrl || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        const graceStatus = evaluateOfflineGrace({ ...this.snap, deviceFingerprint: fp });
        this.emit({ entitlementStatus: graceStatus, verifying: false });
        return graceStatus;
      }

      this.emit({ verifying: true });
      const res = await this.postJson<{
        ok: true;
        valid: true;
        entitlement: CommunityEntitlement;
      }>('/entitlement/verify', {
        entitlementToken: this.snap.entitlementToken,
        deviceFingerprint: fp,
      });

      if (res.ok) {
        const nowIso = new Date().toISOString();
        const ent = res.data.entitlement;
        this.emit(
          {
            verifying: false,
            error: null,
            entitlement: ent,
            activeCoupon: {
              id: ent.couponId,
              code: ent.code,
              tier: ent.tier,
              maxDevices: ent.maxDevices,
              activeDevices: ent.activeDevices ?? this.snap.activeCoupon?.activeDevices,
              status: 'ACTIVE',
              expiresAt: ent.couponExpiresAt ?? ent.expiresAt,
              redeemedAt: this.snap.activeCoupon?.redeemedAt ?? null,
            },
            entitlementStatus: 'active',
            lastVerifiedAt: nowIso,
          },
          true,
        );
        return 'active' as EntitlementStatus;
      }

      // Network unreachable -> fall back to JWT grace period.
      if (res.status === 0) {
        const graceStatus = evaluateOfflineGrace({ ...this.snap, deviceFingerprint: fp });
        this.emit({ entitlementStatus: graceStatus, verifying: false });
        return graceStatus;
      }

      const nextStatus: EntitlementStatus =
        res.code === 'COUPON_REVOKED' || res.code === 'DEVICE_REVOKED'
          ? 'revoked'
          : 'expired';
      this.emit(
        {
          verifying: false,
          entitlementStatus: nextStatus,
          error: { status: res.status, code: res.code, detail: res.detail },
        },
        true,
      );
      return nextStatus;
    })().finally(() => {
      this.verifyPromise = null;
    });

    return this.verifyPromise;
  }

  /**
   * Clear ONLY the community auth session (`tracex-community-auth-v1`).
   * Preserves `deviceFingerprint`, `tracex_db` IndexedDB, library files, and `LOCAL` notes.
   */
  logoutClearSession(): void {
    clearAuthStorageOnly();
    this.emit({
      ...emptyAuthData(),
      entitlementStatus: 'none',
      busy: false,
      verifying: false,
      error: null,
    });
  }

  /**
   * Initialize device fingerprint, verify on boot, re-verify when returning
   * online, and check periodically while online.
   */
  startPeriodicVerification(): () => void {
    void this.initDeviceFingerprint().then(() => {
      if (this.snap.entitlementToken) {
        void this.verifyEntitlement();
      }
    });

    if (typeof window === 'undefined') {
      return () => {};
    }

    const onOnline = () => {
      if (this.snap.entitlementToken) {
        void this.verifyEntitlement();
      }
    };
    window.addEventListener('online', onOnline);
    const timer = window.setInterval(() => {
      if (this.snap.entitlementToken && navigator.onLine !== false) {
        void this.verifyEntitlement();
      }
    }, VERIFY_INTERVAL_MS);

    return () => {
      window.removeEventListener('online', onOnline);
      window.clearInterval(timer);
    };
  }
}

export const communityAuthStore = new CommunityAuthStore();

export function useCommunityAuth(): CommunityAuthState {
  return useSyncExternalStore(communityAuthStore.subscribe, communityAuthStore.get);
}
