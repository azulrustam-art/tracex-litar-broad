'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getOrCreateDesktopDeviceInfo,
  startLoopbackGoogleAuth,
  cancelLoopbackGoogleAuth,
} = require('./google-loopback-auth');

test('getOrCreateDesktopDeviceInfo persists a stable 64-char SHA-256 desktop deviceId', () => {
  let mem = {};
  const loadSettings = () => ({ ...mem });
  const saveSettings = (next) => { mem = { ...next }; };

  const first = getOrCreateDesktopDeviceInfo({
    loadSettings,
    saveSettings,
    platform: 'win32',
    hostname: 'BENCH-PC',
  });
  assert.match(first.deviceId, /^[a-f0-9]{64}$/);
  assert.equal(first.deviceType, 'desktop');
  assert.match(first.deviceLabel, /Windows/);
  assert.match(first.deviceLabel, /BENCH-PC/);

  const second = getOrCreateDesktopDeviceInfo({
    loadSettings,
    saveSettings,
    platform: 'win32',
    hostname: 'BENCH-PC',
  });
  assert.equal(second.deviceId, first.deviceId);
  assert.equal(second.deviceType, 'desktop');
});

test('startLoopbackGoogleAuth serves http://localhost GIS page, rejects bad state, and resolves idToken', async () => {
  const clientId = '575689730785-uvktknngjar62eglk9t7kkj48ijgg6k9.apps.googleusercontent.com';
  let openedUrl = '';
  let focused = false;

  const authPromise = startLoopbackGoogleAuth({
    clientId,
    port: 0,
    timeoutMs: 10_000,
    openExternal: async (url) => {
      openedUrl = url;
    },
    onFocusWindow: () => {
      focused = true;
    },
  });

  // Wait briefly for openExternal to be invoked
  await new Promise((r) => setTimeout(r, 30));
  assert.match(openedUrl, /^http:\/\/localhost:\d+\/auth\/google\?state=[a-f0-9]+$/);
  assert.doesNotMatch(openedUrl, /^file:\/\//);

  const parsed = new URL(openedUrl);
  const state = parsed.searchParams.get('state');

  // Invalid state rejected
  const badGet = await fetch(`${parsed.origin}/auth/google?state=bad`);
  assert.equal(badGet.status, 403);

  // Valid GET returns GIS HTML containing clientId (and no client secret)
  const okGet = await fetch(openedUrl);
  assert.equal(okGet.status, 200);
  const html = await okGet.text();
  assert.match(html, /accounts\.google\.com\/gsi\/client/);
  assert.ok(html.includes(clientId));
  assert.doesNotMatch(html, /GOCSPX-/);

  // Invalid state callback rejected
  const badPost = await fetch(`${parsed.origin}/auth/callback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state: 'wrong', idToken: 'fake-tok' }),
  });
  assert.equal(badPost.status, 403);

  // Valid callback resolves idToken and focuses window
  const okPost = await fetch(`${parsed.origin}/auth/callback`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ state, idToken: 'google-id-token-123' }),
  });
  assert.equal(okPost.status, 200);

  const result = await authPromise;
  assert.equal(result.ok, true);
  assert.equal(result.idToken, 'google-id-token-123');
  assert.equal(result.loopbackOrigin, parsed.origin);
  assert.equal(focused, true);
});

test('cancelLoopbackGoogleAuth resolves active session as DESKTOP_AUTH_CANCELLED', async () => {
  const authPromise = startLoopbackGoogleAuth({
    clientId: '575689730785-uvktknngjar62eglk9t7kkj48ijgg6k9.apps.googleusercontent.com',
    port: 0,
    timeoutMs: 10_000,
    openExternal: async () => {},
  });

  await new Promise((r) => setTimeout(r, 20));
  cancelLoopbackGoogleAuth();

  const result = await authPromise;
  assert.equal(result.ok, false);
  assert.equal(result.error, 'DESKTOP_AUTH_CANCELLED');
});
