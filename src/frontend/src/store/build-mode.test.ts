import { describe, it, expect, afterEach, vi } from 'vitest';
import { isInstallerBuild, isLiteBuild, isOfflineBuild, isWebBuild } from './build-mode';

afterEach(() => vi.unstubAllEnvs());

describe('isLiteBuild', () => {
  it('is false outside the backend-free builds (NAS / Electron / tests)', () => {
    expect(isLiteBuild()).toBe(false);
  });

  it('is true under --mode lite', () => {
    vi.stubEnv('MODE', 'lite');
    expect(isLiteBuild()).toBe(true);
  });

  it('is true under --mode web', () => {
    vi.stubEnv('MODE', 'web');
    expect(isLiteBuild()).toBe(true);
  });

  it('is true under --mode offline (offline is also backend-free)', () => {
    vi.stubEnv('MODE', 'offline');
    expect(isLiteBuild()).toBe(true);
  });

  it('is false under --mode installer', () => {
    vi.stubEnv('MODE', 'installer');
    expect(isLiteBuild()).toBe(false);
  });
});

describe('isOfflineBuild', () => {
  it('is false by default and under --mode lite', () => {
    expect(isOfflineBuild()).toBe(false);
    vi.stubEnv('MODE', 'lite');
    expect(isOfflineBuild()).toBe(false);
  });

  it('is true only under --mode offline', () => {
    vi.stubEnv('MODE', 'offline');
    expect(isOfflineBuild()).toBe(true);
  });
});

describe('isWebBuild & isInstallerBuild', () => {
  it('detects web and lite as web builds', () => {
    vi.stubEnv('MODE', 'web');
    expect(isWebBuild()).toBe(true);
    expect(isInstallerBuild()).toBe(false);

    vi.stubEnv('MODE', 'lite');
    expect(isWebBuild()).toBe(true);
    expect(isInstallerBuild()).toBe(false);
  });

  it('detects installer mode separately', () => {
    vi.stubEnv('MODE', 'installer');
    expect(isInstallerBuild()).toBe(true);
    expect(isWebBuild()).toBe(false);
  });
});
