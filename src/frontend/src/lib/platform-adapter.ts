/**
 * Platform adapter unifying TraceX Litar Broad WebApp and Electron Desktop Installer.
 *
 * Handles:
 *  - Runtime detection (`web` vs `desktop` Electron)
 *  - Device slot category (`desktop` vs `mobile`)
 *  - Stable `deviceId` resolution (Electron `userData/settings.json` on desktop,
 *    persisted SHA-256 fingerprint in `localStorage` on web/mobile)
 *  - Google sign-in transport selection (inline GIS on WebApp, loopback
 *    `http://localhost` system-browser flow on Desktop — never `file://`)
 */
import { getDefaultDeviceName, getOrCreateDeviceFingerprint } from './device-fingerprint';
import { isInstallerBuild, isOfflineBuild, isWebBuild } from '../store/build-mode';

export type PlatformRuntime = 'web' | 'desktop';
export type DeviceSlotType = 'desktop' | 'mobile';
export type BuildTarget = 'web' | 'installer' | 'offline' | 'standard';

export interface PlatformDeviceInfo {
  runtime: PlatformRuntime;
  deviceId: string;
  deviceType: DeviceSlotType;
  deviceLabel: string;
}

export interface DesktopGoogleSignInResult {
  ok: boolean;
  idToken?: string;
  loopbackOrigin?: string;
  error?: string;
  detail?: string;
}

export interface DeviceEnvInput {
  runtime?: PlatformRuntime;
  userAgent?: string;
  maxTouchPoints?: number;
  coarsePointer?: boolean;
  viewportWidth?: number;
}

export function isDesktopRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.electronAPI);
}

export function getPlatformRuntime(): PlatformRuntime {
  return isDesktopRuntime() ? 'desktop' : 'web';
}

export function getBuildTarget(): BuildTarget {
  if (isOfflineBuild()) return 'offline';
  if (isInstallerBuild()) return 'installer';
  if (isWebBuild()) return 'web';
  return 'standard';
}

export function isFileProtocol(): boolean {
  return typeof location !== 'undefined' && location.protocol === 'file:';
}

/**
 * Determine whether this device maps to the `desktop` (PC / Installer) or
 * `mobile` (Tablet / Phone) slot. Electron desktop apps always map to `desktop`.
 */
export function detectDeviceType(env: DeviceEnvInput = {}): DeviceSlotType {
  const runtime = env.runtime ?? getPlatformRuntime();
  if (runtime === 'desktop') return 'desktop';

  const ua =
    env.userAgent ??
    (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
  const maxTouchPoints =
    env.maxTouchPoints ??
    (typeof navigator !== 'undefined' ? navigator.maxTouchPoints || 0 : 0);

  if (/Android|iPhone|iPad|iPod|Tablet|Mobile|Silk|Kindle|PlayBook/i.test(ua)) {
    return 'mobile';
  }
  // iPadOS reports a Macintosh UA with multi-touch support.
  if (/Macintosh/i.test(ua) && maxTouchPoints > 1) {
    return 'mobile';
  }

  let coarse = env.coarsePointer;
  if (coarse === undefined && typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    coarse = window.matchMedia('(pointer: coarse)').matches;
  }
  const width = env.viewportWidth ?? (typeof window !== 'undefined' ? window.innerWidth : 0);
  if (coarse && width > 0 && width <= 1280) {
    return 'mobile';
  }

  return 'desktop';
}

export function buildDeviceLabel(
  runtime: PlatformRuntime,
  deviceType: DeviceSlotType,
  userAgent?: string,
): string {
  if (runtime === 'desktop') {
    const ua = userAgent ?? (typeof navigator !== 'undefined' ? navigator.userAgent || '' : '');
    let os = 'Desktop';
    if (/Windows/i.test(ua)) os = 'Windows';
    else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
    else if (/Linux/i.test(ua)) os = 'Linux';
    return `TraceX Desktop (${os})`;
  }

  const base = userAgent ? inferLabelFromUa(userAgent) : getDefaultDeviceName();
  return deviceType === 'mobile' ? `${base} (Mobile)` : `${base} (Web)`;
}

function inferLabelFromUa(ua: string): string {
  let os = 'Web';
  if (/Windows/i.test(ua)) os = 'Windows';
  else if (/Mac OS X|Macintosh/i.test(ua)) os = 'macOS';
  else if (/iPad|iPhone|iPod/i.test(ua)) os = 'iOS';
  else if (/Android/i.test(ua)) os = 'Android';
  else if (/Linux/i.test(ua)) os = 'Linux';

  let browser = 'Browser';
  if (/Edg\//i.test(ua)) browser = 'Edge';
  else if (/Chrome\//i.test(ua)) browser = 'Chrome';
  else if (/Firefox\//i.test(ua)) browser = 'Firefox';
  else if (/Safari\//i.test(ua)) browser = 'Safari';
  return `${os} · ${browser}`;
}

export function canUseInlineGis(): boolean {
  return !isDesktopRuntime() && !isFileProtocol();
}

export async function getPlatformDeviceInfo(): Promise<PlatformDeviceInfo> {
  const runtime = getPlatformRuntime();

  if (runtime === 'desktop' && typeof window !== 'undefined' && window.electronAPI?.auth?.getDeviceInfo) {
    try {
      const info = await window.electronAPI.auth.getDeviceInfo();
      if (info && typeof info.deviceId === 'string' && info.deviceId.trim().length >= 4) {
        return {
          runtime: 'desktop',
          deviceId: info.deviceId.trim().toLowerCase(),
          deviceType: 'desktop',
          deviceLabel: (info.deviceLabel || buildDeviceLabel('desktop', 'desktop')).slice(0, 120),
        };
      }
    } catch {
      /* fall through to local fingerprint */
    }
  }

  const deviceId = await getOrCreateDeviceFingerprint();
  const deviceType = detectDeviceType({ runtime });
  const deviceLabel = buildDeviceLabel(runtime, deviceType).slice(0, 120);

  return {
    runtime,
    deviceId,
    deviceType,
    deviceLabel,
  };
}

export async function startDesktopGoogleSignIn(clientId: string): Promise<DesktopGoogleSignInResult> {
  if (typeof window === 'undefined' || !window.electronAPI?.auth?.startGoogleSignIn) {
    return {
      ok: false,
      error: 'DESKTOP_AUTH_UNAVAILABLE',
      detail: 'Electron loopback Google Sign-In bridge is not available in this environment.',
    };
  }
  return window.electronAPI.auth.startGoogleSignIn({ clientId: clientId.trim() });
}

export async function cancelDesktopGoogleSignIn(): Promise<void> {
  if (typeof window !== 'undefined' && window.electronAPI?.auth?.cancelGoogleSignIn) {
    await window.electronAPI.auth.cancelGoogleSignIn();
  }
}

export const platformAdapter = {
  isDesktopRuntime,
  getPlatformRuntime,
  getBuildTarget,
  isFileProtocol,
  detectDeviceType,
  buildDeviceLabel,
  canUseInlineGis,
  getPlatformDeviceInfo,
  startDesktopGoogleSignIn,
  cancelDesktopGoogleSignIn,
};
