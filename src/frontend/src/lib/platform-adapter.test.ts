import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  buildDeviceLabel,
  canUseInlineGis,
  detectDeviceType,
  getBuildTarget,
  getPlatformDeviceInfo,
  getPlatformRuntime,
  startDesktopGoogleSignIn,
} from './platform-adapter';

const memStorage = new Map<string, string>();
const localStorageMock: Storage = {
  get length() { return memStorage.size; },
  clear() { memStorage.clear(); },
  getItem(k: string) { return memStorage.has(k) ? memStorage.get(k)! : null; },
  key(i: number) { return Array.from(memStorage.keys())[i] ?? null; },
  removeItem(k: string) { memStorage.delete(k); },
  setItem(k: string, v: string) { memStorage.set(k, String(v)); },
};

describe('platformAdapter', () => {
  beforeEach(() => {
    memStorage.clear();
    vi.stubGlobal('localStorage', localStorageMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('detects web desktop and mobile/tablet UAs accurately', () => {
    expect(
      detectDeviceType({
        runtime: 'web',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/130.0',
        maxTouchPoints: 0,
      }),
    ).toBe('desktop');

    expect(
      detectDeviceType({
        runtime: 'web',
        userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S928B) AppleWebKit/537.36 Mobile Safari/537.36',
      }),
    ).toBe('mobile');

    expect(
      detectDeviceType({
        runtime: 'web',
        userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1',
      }),
    ).toBe('mobile');

    // iPadOS desktop-class UA with multi-touch
    expect(
      detectDeviceType({
        runtime: 'web',
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15',
        maxTouchPoints: 5,
      }),
    ).toBe('mobile');

    // Desktop Electron runtime always maps to desktop
    expect(
      detectDeviceType({
        runtime: 'desktop',
        userAgent: 'Android Tablet',
        maxTouchPoints: 5,
      }),
    ).toBe('desktop');
  });

  it('formats device labels and detects build targets', () => {
    expect(buildDeviceLabel('desktop', 'desktop', 'Windows NT 10.0')).toBe('TraceX Desktop (Windows)');
    expect(buildDeviceLabel('web', 'mobile', 'Android 14 Chrome/130.0')).toBe('Android · Chrome (Mobile)');
    expect(buildDeviceLabel('web', 'desktop', 'Windows NT 10.0 Chrome/130.0')).toBe('Windows · Chrome (Web)');

    vi.stubEnv('MODE', 'web');
    expect(getBuildTarget()).toBe('web');

    vi.stubEnv('MODE', 'installer');
    expect(getBuildTarget()).toBe('installer');

    vi.stubEnv('MODE', 'offline');
    expect(getBuildTarget()).toBe('offline');
  });

  it('disables inline GIS on file:// and Electron desktop, and invokes loopback bridge on desktop', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('location', { protocol: 'file:' });
    expect(canUseInlineGis()).toBe(false);

    vi.stubGlobal('location', { protocol: 'https:' });
    expect(getPlatformRuntime()).toBe('web');
    expect(canUseInlineGis()).toBe(true);

    const startGoogleSignIn = vi.fn(async () => ({
      ok: true,
      idToken: 'desktop-id-tok',
      loopbackOrigin: 'http://localhost:47821',
    }));
    const getDeviceInfo = vi.fn(async () => ({
      deviceId: 'a'.repeat(64),
      deviceType: 'desktop' as const,
      deviceLabel: 'TraceX Desktop (Windows · BENCH)',
    }));
    vi.stubGlobal('window', {
      electronAPI: {
        auth: {
          getDeviceInfo,
          startGoogleSignIn,
          cancelGoogleSignIn: vi.fn(async () => true),
        },
      },
    });

    expect(getPlatformRuntime()).toBe('desktop');
    expect(canUseInlineGis()).toBe(false);

    const devInfo = await getPlatformDeviceInfo();
    expect(devInfo.runtime).toBe('desktop');
    expect(devInfo.deviceType).toBe('desktop');
    expect(devInfo.deviceId).toBe('a'.repeat(64));
    expect(devInfo.deviceLabel).toBe('TraceX Desktop (Windows · BENCH)');

    const authRes = await startDesktopGoogleSignIn('client-123.apps.googleusercontent.com');
    expect(authRes.ok).toBe(true);
    expect(authRes.idToken).toBe('desktop-id-tok');
    expect(startGoogleSignIn).toHaveBeenCalledWith({ clientId: 'client-123.apps.googleusercontent.com' });
  });
});
