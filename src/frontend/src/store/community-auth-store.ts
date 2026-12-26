/**
 * TraceX Litar Broad (PROFIXER MAJU ENTERPRISE) — Community Auth & Coupon Store.
 *
 * Connects to the standalone Cloudflare Worker (`tracex-auth-worker`) endpoints:
 *   - POST /auth/google
 *   - POST /coupons/redeem
 *   - POST /entitlement/verify
 *   - GET  /devices/status
 *   - POST /devices/release
 *
 * Enforces 1 PC (`desktop`) + 1 Tablet/HP (`mobile`) slot per account.
 * Strictly isolated from `tracex_db` IndexedDB, library files, and board viewer
 * state (never affects `isolateBoardview: true`).
 */
import { useSyncExternalStore } from 'react';
import {
  platformAdapter,
  type BuildTarget,
  type DeviceSlotType,
  type PlatformRuntime,
} from '../lib/platform-adapter';

export const AUTH_STORAGE_KEY = 'tracex-community-auth-v1';
export const CONFIG_STORAGE_KEY = 'tracex-community-config-v1';
export const DEFAULT_GRACE_PERIOD_DAYS = 14;

const VERIFY_INTERVAL_MS = 6 * 60 * 60 * 1000;

export type EntitlementStatus = 'none' | 'active' | 'offline_grace' | 'revoked' | 'expired';
export type CommunityAccountViewState = 'logged_out' | 'signed_in_free' | 'pro_active';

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
  daysRemaining?: number | null;
}

export interface CommunityEntitlement {
  userId: string;
  couponId: string;
  code: string;
  tier: string;
  deviceFingerprint: string;
  deviceId?: string;
  deviceType?: DeviceSlotType;
  deviceLabel?: string | null;
  maxDevices: number;
  activeDevices?: number;
  expiresAt: string;
  couponExpiresAt?: string | null;
  daysRemaining?: number | null;
}

export interface DeviceSlotRecord {
  id: string;
  couponId?: string;
  deviceId: string;
  deviceType: DeviceSlotType;
  deviceLabel: string;
  activatedAt?: string | null;
  lastSeenAt?: string | null;
}

export interface DeviceSlotSummary {
  deviceType: DeviceSlotType;
  limit: number;
  used: number;
  isActive: boolean;
  device: DeviceSlotRecord | null;
}

export interface DeviceSlotsState {
  desktop: DeviceSlotSummary;
  mobile: DeviceSlotSummary;
  totalActive: number;
  totalLimit: number;
}

export interface CommunityErrorInfo {
  status: number;
  code: string;
  detail?: string;
  deviceType?: DeviceSlotType;
  occupiedSlot?: DeviceSlotRecord | null;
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
  slots: DeviceSlotsState;
  lastVerifiedAt: string | null;
}

export interface CommunityAuthState extends PersistedAuthData {
  workerUrl: string;
  googleClientId: string;
  runtime: PlatformRuntime;
  buildTarget: BuildTarget;
  deviceId: string;
  deviceFingerprint: string;
  deviceType: DeviceSlotType;
  deviceLabel: string;
  entitlementStatus: EntitlementStatus;
  accountState: CommunityAccountViewState;
  modalOpen: boolean;
  busy: boolean;
  verifying: boolean;
  releasingSlot: DeviceSlotType | null;
  error: CommunityErrorInfo | null;
}

interface JwtPayloadLike {
  sub?: string;
  type?: string;
  exp?: number;
  iat?: number;
  deviceFingerprint?: string;
  deviceId?: string;
  deviceType?: DeviceSlotType;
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

export function createEmptySlots(): DeviceSlotsState {
  return {
    desktop: { deviceType: 'desktop', limit: 1, used: 0, isActive: false, device: null },
    mobile: { deviceType: 'mobile', limit: 1, used: 0, isActive: false, device: null },
    totalActive: 0,
    totalLimit: 2,
  };
}

function normalizeSlots(raw: unknown): DeviceSlotsState {
  if (!raw || typeof raw !== 'object') return createEmptySlots();
  const obj = raw as Partial<DeviceSlotsState>;
  const desk = obj.desktop;
  const mob = obj.mobile;
  const desktopDevice = desk?.device && typeof desk.device === 'object' ? desk.device : null;
  const mobileDevice = mob?.device && typeof mob.device === 'object' ? mob.device : null;
  const desktopUsed = desktopDevice || desk?.isActive || Number(desk?.used) > 0 ? 1 : 0;
  const mobileUsed = mobileDevice || mob?.isActive || Number(mob?.used) > 0 ? 1 : 0;
  return {
    desktop: {
      deviceType: 'desktop',
      limit: 1,
      used: desktopUsed,
      isActive: desktopUsed === 1,
      device: desktopDevice,
    },
    mobile: {
      deviceType: 'mobile',
      limit: 1,
      used: mobileUsed,
      isActive: mobileUsed === 1,
      device: mobileDevice,
    },
    totalActive: desktopUsed + mobileUsed,
    totalLimit: 2,
  };
}

export function computeDaysRemaining(expiresAtIso: string | null | undefined, nowMs = Date.now()): number | null {
  if (!expiresAtIso) return null;
  const ts = Date.parse(expiresAtIso);
  if (!Number.isFinite(ts)) return null;
  return Math.max(0, Math.ceil((ts - nowMs) / 86_400_000));
}

export function deriveAccountViewState(
  state: Pick<CommunityAuthState, 'user' | 'sessionToken' | 'entitlementStatus' | 'entitlementToken'>,
): CommunityAccountViewState {
  if (!state.user || !state.sessionToken) return 'logged_out';
  if (
    state.entitlementToken &&
    (state.entitlementStatus === 'active' || state.entitlementStatus === 'offline_grace')
  ) {
    return 'pro_active';
  }
  return 'signed_in_free';
}

function emptyAuthData(): PersistedAuthData {
  return {
    sessionToken: '',
    entitlementToken: '',
    gracePeriodDays: DEFAULT_GRACE_PERIOD_DAYS,
    user: null,
    activeCoupon: null,
    entitlement: null,
    slots: createEmptySlots(),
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
      slots: normalizeSlots(parsed.slots),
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
    slots: state.slots,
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
    deviceId?: string;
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
  const expectedDeviceId = data.deviceId || data.deviceFingerprint;
  const tokenDeviceId = payload.deviceId || payload.deviceFingerprint;
  if (expectedDeviceId && tokenDeviceId && expectedDeviceId !== tokenDeviceId) {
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
  const runtime = platformAdapter.getPlatformRuntime();
  const deviceType = platformAdapter.detectDeviceType({ runtime });
  const initialStatus = data.entitlementToken
    ? evaluateOfflineGrace(data)
    : 'none';
  const base: CommunityAuthState = {
    ...data,
    workerUrl: cfg.workerUrl,
    googleClientId: cfg.googleClientId,
    runtime,
    buildTarget: platformAdapter.getBuildTarget(),
    deviceId: '',
    deviceFingerprint: '',
    deviceType,
    deviceLabel: platformAdapter.buildDeviceLabel(runtime, deviceType),
    entitlementStatus: initialStatus,
    accountState: 'logged_out',
    modalOpen: false,
    busy: false,
    verifying: false,
    releasingSlot: null,
    error: null,
  };
  base.accountState = deriveAccountViewState(base);
  return base;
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
    const next: CommunityAuthState = { ...this.snap, ...patch };
    next.accountState = deriveAccountViewState(next);
    this.snap = next;
    if (persist) {
      saveAuthData(this.snap);
    }
    this.listeners.forEach(fn => fn());
  }

  openModal(): void {
    this.emit({ modalOpen: true, error: null });
    void this.initDeviceIdentity().then(() => {
      if (this.snap.sessionToken && this.snap.workerUrl && (typeof navigator === 'undefined' || navigator.onLine !== false)) {
        void this.fetchDeviceStatus();
      }
    });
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
    this.snap = buildInitialState();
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

  async initDeviceIdentity(): Promise<string> {
    if (this.snap.deviceId) return this.snap.deviceId;
    const info = await platformAdapter.getPlatformDeviceInfo();
    const patch: Partial<CommunityAuthState> = {
      runtime: info.runtime,
      buildTarget: platformAdapter.getBuildTarget(),
      deviceId: info.deviceId,
      deviceFingerprint: info.deviceId,
      deviceType: info.deviceType,
      deviceLabel: info.deviceLabel,
    };
    if (this.snap.entitlementToken && this.snap.entitlementStatus === 'offline_grace') {
      patch.entitlementStatus = evaluateOfflineGrace({
        ...this.snap,
        deviceId: info.deviceId,
        deviceFingerprint: info.deviceId,
      });
    }
    this.emit(patch);
    return info.deviceId;
  }

  async initDeviceFingerprint(): Promise<string> {
    return this.initDeviceIdentity();
  }

  private async requestJson<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: Record<string, unknown>,
    bearerToken?: string,
  ): Promise<
    | { ok: true; status: number; data: T }
    | {
        ok: false;
        status: number;
        code: string;
        detail?: string;
        deviceType?: DeviceSlotType;
        occupiedSlot?: DeviceSlotRecord | null;
        slots?: DeviceSlotsState;
      }
  > {
    const base = normalizeWorkerUrl(this.snap.workerUrl);
    if (!base) {
      return { ok: false, status: 0, code: 'WORKER_URL_MISSING' };
    }

    const headers: Record<string, string> = {};
    if (method === 'POST') {
      headers['Content-Type'] = 'application/json';
    }
    if (bearerToken) {
      headers.Authorization = `Bearer ${bearerToken}`;
    }

    let res: Response;
    try {
      res = await this.fetchImpl(`${base}${path}`, {
        method,
        headers,
        ...(method === 'POST' ? { body: JSON.stringify(body ?? {}) } : {}),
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
      const devType =
        parsed.deviceType === 'desktop' || parsed.deviceType === 'mobile'
          ? parsed.deviceType
          : undefined;
      const occupiedSlot =
        parsed.occupiedSlot && typeof parsed.occupiedSlot === 'object'
          ? (parsed.occupiedSlot as DeviceSlotRecord)
          : undefined;
      const slots = parsed.slots ? normalizeSlots(parsed.slots) : undefined;

      return {
        ok: false,
        status: res.status,
        code: typeof parsed.error === 'string' ? parsed.error : `HTTP_${res.status}`,
        detail: typeof parsed.message === 'string' ? parsed.message : undefined,
        deviceType: devType,
        occupiedSlot,
        slots,
      };
    }

    return { ok: true, status: res.status, data: parsed as T };
  }

  async signInWithDesktopLoopback(): Promise<boolean> {
    this.emit({ busy: true, error: null });
    const res = await platformAdapter.startDesktopGoogleSignIn(this.snap.googleClientId);
    if (!res.ok || !res.idToken) {
      this.emit({
        busy: false,
        error: {
          status: 0,
          code: res.error || 'DESKTOP_AUTH_CANCELLED',
          detail: res.detail,
        },
      });
      return false;
    }
    return this.signInWithGoogleIdToken(res.idToken);
  }

  async signInWithGoogleIdToken(idToken: string): Promise<boolean> {
    const cleanToken = idToken.trim();
    if (!cleanToken) {
      this.emit({ busy: false, error: { status: 400, code: 'GOOGLE_ID_TOKEN_REQUIRED' } });
      return false;
    }

    this.emit({ busy: true, error: null });
    const deviceId = await this.initDeviceIdentity();

    const res = await this.requestJson<{
      ok: true;
      sessionToken: string;
      user: CommunityUser;
      activeCoupon: CommunityCouponSummary | null;
      entitlementDays?: number;
      slots?: DeviceSlotsState;
      entitlementToken?: string;
      entitlement?: CommunityEntitlement;
    }>('POST', '/auth/google', {
      idToken: cleanToken,
      deviceId,
      deviceFingerprint: deviceId,
      deviceType: this.snap.deviceType,
      deviceLabel: this.snap.deviceLabel,
    });

    if (!res.ok) {
      this.emit({
        busy: false,
        error: { status: res.status, code: res.code, detail: res.detail },
      });
      return false;
    }

    const prevUserId = this.snap.user?.id || '';
    const entPayload = this.snap.entitlementToken ? decodeJwtPayload(this.snap.entitlementToken) : null;
    const isDifferentUser =
      Boolean(prevUserId && prevUserId !== res.data.user.id) ||
      Boolean(entPayload?.sub && entPayload.sub !== res.data.user.id) ||
      Boolean(this.snap.entitlement?.userId && this.snap.entitlement.userId !== res.data.user.id);

    const nextSlots = normalizeSlots(res.data.slots);
    const hasResumedEntitlement = Boolean(res.data.entitlementToken && res.data.entitlement);
    const shouldClearStale = isDifferentUser || !res.data.activeCoupon;

    this.emit(
      {
        busy: false,
        error: null,
        sessionToken: res.data.sessionToken,
        user: res.data.user,
        activeCoupon: res.data.activeCoupon ?? null,
        slots: nextSlots,
        ...(typeof res.data.entitlementDays === 'number' && res.data.entitlementDays >= 1
          ? { gracePeriodDays: res.data.entitlementDays }
          : {}),
        ...(hasResumedEntitlement
          ? {
              entitlementToken: res.data.entitlementToken!,
              entitlement: res.data.entitlement!,
              lastVerifiedAt: new Date().toISOString(),
              entitlementStatus: 'active' as EntitlementStatus,
            }
          : shouldClearStale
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

  async fetchDeviceStatus(): Promise<DeviceSlotsState | null> {
    if (!this.snap.sessionToken) return null;

    const res = await this.requestJson<{
      ok: true;
      user?: CommunityUser;
      activeCoupon?: CommunityCouponSummary | null;
      entitlementDays?: number;
      slots?: DeviceSlotsState;
    }>('GET', '/devices/status', undefined, this.snap.sessionToken);

    if (!res.ok) {
      if (res.status === 401) {
        this.emit({ error: { status: res.status, code: res.code, detail: res.detail } });
      }
      return null;
    }

    const slots = normalizeSlots(res.data.slots);
    const patch: Partial<CommunityAuthState> = {
      slots,
      activeCoupon: res.data.activeCoupon ?? null,
      ...(typeof res.data.entitlementDays === 'number' && res.data.entitlementDays >= 1
        ? { gracePeriodDays: res.data.entitlementDays }
        : {}),
    };

    if (!res.data.activeCoupon && this.snap.entitlementToken) {
      patch.entitlementToken = '';
      patch.entitlement = null;
      patch.lastVerifiedAt = null;
      patch.entitlementStatus = 'none';
    } else if (this.snap.entitlementToken && this.snap.deviceId) {
      const slotForDevice =
        this.snap.deviceType === 'mobile' ? slots.mobile.device : slots.desktop.device;
      if (slotForDevice && slotForDevice.deviceId !== this.snap.deviceId) {
        patch.entitlementToken = '';
        patch.entitlement = null;
        patch.entitlementStatus = 'none';
      }
    }

    this.emit(patch, true);
    return slots;
  }

  async redeemCoupon(
    rawCode: string,
    customDeviceLabel?: string,
    options?: { replaceSlot?: boolean },
  ): Promise<boolean> {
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
    const deviceId = await this.initDeviceIdentity();
    const deviceLabel = (customDeviceLabel || this.snap.deviceLabel).slice(0, 120);

    const res = await this.requestJson<{
      ok: true;
      entitlementToken: string;
      entitlement: CommunityEntitlement;
      slots?: DeviceSlotsState;
    }>(
      'POST',
      '/coupons/redeem',
      {
        code,
        deviceId,
        deviceFingerprint: deviceId,
        deviceType: this.snap.deviceType,
        deviceLabel,
        deviceName: deviceLabel,
        ...(options?.replaceSlot ? { replaceSlot: true } : {}),
      },
      this.snap.sessionToken,
    );

    if (!res.ok) {
      this.emit(
        {
          busy: false,
          ...(res.slots ? { slots: res.slots } : {}),
          error: {
            status: res.status,
            code: res.code,
            detail: res.detail,
            deviceType: res.deviceType,
            occupiedSlot: res.occupiedSlot,
          },
        },
        Boolean(res.slots),
      );
      return false;
    }

    const ent = res.data.entitlement;
    const nowIso = new Date().toISOString();
    const slots = res.data.slots ? normalizeSlots(res.data.slots) : this.snap.slots;
    const activeCoupon: CommunityCouponSummary = {
      id: ent.couponId,
      code: ent.code,
      tier: ent.tier,
      maxDevices: ent.maxDevices,
      activeDevices: ent.activeDevices ?? slots.totalActive,
      status: 'ACTIVE',
      expiresAt: ent.couponExpiresAt ?? ent.expiresAt,
      redeemedAt: this.snap.activeCoupon?.redeemedAt ?? nowIso,
      daysRemaining: ent.daysRemaining ?? computeDaysRemaining(ent.expiresAt),
    };

    this.emit(
      {
        busy: false,
        error: null,
        entitlementToken: res.data.entitlementToken,
        entitlement: {
          ...ent,
          daysRemaining: ent.daysRemaining ?? computeDaysRemaining(ent.expiresAt),
        },
        activeCoupon,
        slots,
        entitlementStatus: 'active',
        lastVerifiedAt: nowIso,
      },
      true,
    );
    return true;
  }

  async releaseDeviceSlot(deviceType: DeviceSlotType): Promise<boolean> {
    if (!this.snap.sessionToken) {
      this.emit({ error: { status: 401, code: 'SESSION_TOKEN_REQUIRED' } });
      return false;
    }

    this.emit({ releasingSlot: deviceType, error: null });
    const res = await this.requestJson<{
      ok: true;
      releasedCount: number;
      releasedDeviceType?: DeviceSlotType;
      releasedDeviceIds?: string[];
      activeCoupon?: CommunityCouponSummary | null;
      slots?: DeviceSlotsState;
    }>(
      'POST',
      '/devices/release',
      { deviceType },
      this.snap.sessionToken,
    );

    if (!res.ok) {
      this.emit({
        releasingSlot: null,
        error: { status: res.status, code: res.code, detail: res.detail },
      });
      return false;
    }

    const releasedIds = Array.isArray(res.data.releasedDeviceIds) ? res.data.releasedDeviceIds : [];
    const releasedSelf =
      (this.snap.deviceId && releasedIds.includes(this.snap.deviceId)) ||
      (this.snap.entitlement?.deviceType === deviceType && deviceType === this.snap.deviceType);

    const slots = normalizeSlots(res.data.slots);
    this.emit(
      {
        releasingSlot: null,
        error: null,
        slots,
        activeCoupon: res.data.activeCoupon !== undefined ? res.data.activeCoupon : this.snap.activeCoupon,
        ...(releasedSelf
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

  async verifyEntitlement(): Promise<EntitlementStatus> {
    if (this.verifyPromise) return this.verifyPromise;

    this.verifyPromise = (async () => {
      const deviceId = await this.initDeviceIdentity();
      if (!this.snap.entitlementToken) {
        this.emit({ entitlementStatus: 'none', verifying: false });
        return 'none' as EntitlementStatus;
      }

      if (!this.snap.workerUrl || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
        const graceStatus = evaluateOfflineGrace({
          ...this.snap,
          deviceId,
          deviceFingerprint: deviceId,
        });
        this.emit({ entitlementStatus: graceStatus, verifying: false });
        return graceStatus;
      }

      this.emit({ verifying: true });
      const res = await this.requestJson<{
        ok: true;
        valid: true;
        entitlement: CommunityEntitlement;
        slots?: DeviceSlotsState;
      }>('POST', '/entitlement/verify', {
        entitlementToken: this.snap.entitlementToken,
        deviceId,
        deviceFingerprint: deviceId,
        deviceLabel: this.snap.deviceLabel,
      });

      if (res.ok) {
        const nowIso = new Date().toISOString();
        const ent = res.data.entitlement;
        const slots = res.data.slots ? normalizeSlots(res.data.slots) : this.snap.slots;
        this.emit(
          {
            verifying: false,
            error: null,
            entitlement: {
              ...ent,
              daysRemaining: ent.daysRemaining ?? computeDaysRemaining(ent.expiresAt),
            },
            slots,
            activeCoupon: {
              id: ent.couponId,
              code: ent.code,
              tier: ent.tier,
              maxDevices: ent.maxDevices,
              activeDevices: ent.activeDevices ?? slots.totalActive,
              status: 'ACTIVE',
              expiresAt: ent.couponExpiresAt ?? ent.expiresAt,
              redeemedAt: this.snap.activeCoupon?.redeemedAt ?? null,
              daysRemaining: ent.daysRemaining ?? computeDaysRemaining(ent.expiresAt),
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
        const graceStatus = evaluateOfflineGrace({
          ...this.snap,
          deviceId,
          deviceFingerprint: deviceId,
        });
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
      releasingSlot: null,
      error: null,
    });
  }

  /**
   * Initialize device identity, verify on boot, re-verify when returning
   * online, and check periodically while online.
   */
  startPeriodicVerification(): () => void {
    void this.initDeviceIdentity().then(() => {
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
      if (this.snap.sessionToken) {
        void this.fetchDeviceStatus();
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
