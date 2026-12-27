import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { handleRequest, hashCouponCode, maskCouponCode } from '../src/index.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const schemaSql = fs.readFileSync(path.join(here, '../schema.sql'), 'utf8');

function createD1Adapter() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');
  sqlite.exec(schemaSql);

  function makeStatement(sql, boundArgs = []) {
    return {
      bind(...args) {
        return makeStatement(sql, args);
      },
      async first(colName) {
        const stmt = sqlite.prepare(sql);
        const row = stmt.get(...boundArgs) ?? null;
        if (!row) return null;
        if (typeof colName === 'string') return row[colName];
        return { ...row };
      },
      async all() {
        const stmt = sqlite.prepare(sql);
        const results = stmt.all(...boundArgs).map(r => ({ ...r }));
        return { results, success: true, meta: { changes: 0 } };
      },
      async run() {
        const stmt = sqlite.prepare(sql);
        const info = stmt.run(...boundArgs);
        return {
          success: true,
          meta: {
            changes: Number(info.changes ?? 0),
            last_row_id: Number(info.lastInsertRowid ?? 0),
          },
        };
      },
    };
  }

  return {
    _sqlite: sqlite,
    prepare(sql) {
      return makeStatement(sql);
    },
    async batch(statements) {
      const out = [];
      for (const s of statements) {
        out.push(await s.run());
      }
      return out;
    },
  };
}

function createEnv(db) {
  return {
    DB: db,
    GOOGLE_CLIENT_ID: 'test-client-id.apps.googleusercontent.com',
    ENTITLEMENT_DAYS: '14',
    CORS_ORIGIN: '*',
    JWT_SECRET: 'test-jwt-secret-for-unit-tests-only-123456',
    ADMIN_API_KEY: 'test-admin-key-for-unit-tests-only',
  };
}

function makeReq(method, pathname, { body, headers = {} } = {}) {
  const hdrs = new Headers(headers);
  let payload;
  if (body !== undefined) {
    hdrs.set('Content-Type', 'application/json');
    payload = JSON.stringify(body);
  }
  return new Request(`https://tracex-auth.example.workers.dev${pathname}`, {
    method,
    headers: hdrs,
    body: payload,
  });
}

function makeFakeGoogleVerifier(usersByToken) {
  return async (idToken) => {
    const entry = usersByToken[idToken];
    if (!entry) throw new Error('GOOGLE_TOKEN_INVALID');
    return entry;
  };
}

test('CORS OPTIONS preflight and GET /health succeed', async () => {
  const env = createEnv(createD1Adapter());

  const optRes = await handleRequest(
    makeReq('OPTIONS', '/auth/google', { headers: { Origin: 'https://app.example.com' } }),
    env,
  );
  assert.equal(optRes.status, 204);
  assert.equal(optRes.headers.get('Access-Control-Allow-Origin'), '*');
  assert.match(optRes.headers.get('Access-Control-Allow-Headers') || '', /x-admin-key/i);

  const healthRes = await handleRequest(makeReq('GET', '/health'), env);
  assert.equal(healthRes.status, 200);
  assert.equal(healthRes.headers.get('Cache-Control'), 'no-store');
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.db, 'ok');
  assert.equal(health.service, 'tracex-auth-worker');
  assert.equal(health.entitlementDays, 14);
});

test('Full auth, coupon generate/redeem, max_devices, verify, and revoke flow', async () => {
  const env = createEnv(createD1Adapter());
  const nowSec = Math.floor(Date.now() / 1000);
  const deps = {
    verifyGoogleIdToken: makeFakeGoogleVerifier({
      'tok-user-1': {
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: 'google-sub-1',
        email: 'Tech1@TraceX.my',
        email_verified: 'true',
        name: 'Juruteknik 1',
        exp: nowSec + 3600,
      },
      'tok-user-2': {
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: 'google-sub-2',
        email: 'Tech2@TraceX.my',
        email_verified: true,
        name: 'Juruteknik 2',
        exp: nowSec + 3600,
      },
    }),
  };

  // Admin endpoints reject missing/wrong x-admin-key
  const noKey = await handleRequest(makeReq('POST', '/admin/coupons/generate', { body: { count: 1 } }), env, deps);
  assert.equal(noKey.status, 401);

  const badKey = await handleRequest(
    makeReq('POST', '/admin/coupons/generate', {
      headers: { 'x-admin-key': 'wrong-key' },
      body: { count: 1 },
    }),
    env,
    deps,
  );
  assert.equal(badKey.status, 401);

  // Generate coupon with maxDevices = 2
  const genRes = await handleRequest(
    makeReq('POST', '/admin/coupons/generate', {
      headers: { 'x-admin-key': env.ADMIN_API_KEY },
      body: { count: 1, tier: 'COMMUNITY', maxDevices: 2, expiresInDays: 30, prefix: 'TX' },
    }),
    env,
    deps,
  );
  assert.equal(genRes.status, 201);
  const genData = await genRes.json();
  assert.equal(genData.ok, true);
  assert.equal(genData.count, 1);
  const couponCode = genData.coupons[0].code;
  assert.match(couponCode, /^TX-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);

  // Google auth rejects invalid token
  const badAuth = await handleRequest(
    makeReq('POST', '/auth/google', { body: { idToken: 'bad-token' } }),
    env,
    deps,
  );
  assert.equal(badAuth.status, 401);

  // Google auth upserts user 1 with no activeCoupon yet
  const auth1Res = await handleRequest(
    makeReq('POST', '/auth/google', { body: { idToken: 'tok-user-1' } }),
    env,
    deps,
  );
  assert.equal(auth1Res.status, 200);
  const auth1 = await auth1Res.json();
  assert.equal(auth1.ok, true);
  assert.equal(auth1.user.email, 'tech1@tracex.my');
  assert.equal(auth1.activeCoupon, null);
  assert.ok(auth1.sessionToken);

  // Redeem on device A (desktop) binds coupon to user 1
  const r1 = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
      body: {
        code: couponCode.toLowerCase(),
        deviceId: 'dev-alpha-001',
        deviceType: 'desktop',
        deviceLabel: 'Bench PC',
      },
    }),
    env,
    deps,
  );
  assert.equal(r1.status, 200);
  const rd1 = await r1.json();
  assert.equal(rd1.ok, true);
  assert.equal(rd1.entitlement.activeDevices, 1);
  assert.equal(rd1.entitlement.deviceType, 'desktop');
  assert.equal(rd1.entitlement.daysRemaining, 14);
  assert.equal(rd1.slots.desktop.used, 1);
  assert.equal(rd1.slots.mobile.used, 0);
  assert.ok(rd1.entitlementToken);

  // Idempotent re-redeem on same desktop device keeps activeDevices = 1
  const r1Again = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
      body: { code: couponCode, deviceId: 'dev-alpha-001', deviceType: 'desktop' },
    }),
    env,
    deps,
  );
  assert.equal(r1Again.status, 200);
  const rd1Again = await r1Again.json();
  assert.equal(rd1Again.entitlement.activeDevices, 1);

  // Device B (mobile) allowed concurrently alongside desktop (1 PC + 1 HP)
  const r2 = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
      body: {
        code: couponCode,
        deviceId: 'dev-beta-002',
        deviceType: 'mobile',
        deviceLabel: 'Bench iPad',
      },
    }),
    env,
    deps,
  );
  assert.equal(r2.status, 200);
  const rd2 = await r2.json();
  assert.equal(rd2.entitlement.activeDevices, 2);
  assert.equal(rd2.entitlement.deviceType, 'mobile');
  assert.equal(rd2.slots.desktop.used, 1);
  assert.equal(rd2.slots.mobile.used, 1);
  assert.equal(rd2.slots.totalActive, 2);

  // GET /devices/status reflects 1/1 desktop and 1/1 mobile
  const statusRes = await handleRequest(
    makeReq('GET', '/devices/status', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
    }),
    env,
    deps,
  );
  assert.equal(statusRes.status, 200);
  const statusData = await statusRes.json();
  assert.equal(statusData.slots.desktop.used, 1);
  assert.equal(statusData.slots.desktop.device.deviceLabel, 'Bench PC');
  assert.equal(statusData.slots.mobile.used, 1);
  assert.equal(statusData.slots.mobile.device.deviceLabel, 'Bench iPad');

  // Device C (2nd desktop) rejected with 403 SLOT_FULL
  const r3 = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
      body: { code: couponCode, deviceId: 'dev-gamma-003', deviceType: 'desktop' },
    }),
    env,
    deps,
  );
  assert.equal(r3.status, 403);
  const r3Data = await r3.json();
  assert.equal(r3Data.error, 'SLOT_FULL');
  assert.equal(r3Data.occupiedSlot.deviceId, 'dev-alpha-001');
  assert.equal(r3Data.slots.desktop.used, 1);

  // Second user trying same coupon gets COUPON_ALREADY_REDEEMED
  const auth2Res = await handleRequest(
    makeReq('POST', '/auth/google', { body: { idToken: 'tok-user-2' } }),
    env,
    deps,
  );
  const auth2 = await auth2Res.json();
  const rOther = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth2.sessionToken}` },
      body: { code: couponCode, deviceFingerprint: 'dev-other-001' },
    }),
    env,
    deps,
  );
  assert.equal(rOther.status, 409);
  assert.equal((await rOther.json()).error, 'COUPON_ALREADY_REDEEMED');

  // Entitlement verify succeeds with matching device and fails with mismatched device
  const verOk = await handleRequest(
    makeReq('POST', '/entitlement/verify', {
      body: { entitlementToken: rd1.entitlementToken, deviceFingerprint: 'dev-alpha-001' },
    }),
    env,
    deps,
  );
  assert.equal(verOk.status, 200);
  const verData = await verOk.json();
  assert.equal(verData.valid, true);
  assert.equal(verData.entitlement.deviceType, 'desktop');
  assert.equal(verData.slots.totalActive, 2);

  const verMismatch = await handleRequest(
    makeReq('POST', '/entitlement/verify', {
      body: { entitlementToken: rd1.entitlementToken, deviceFingerprint: 'wrong-device-id' },
    }),
    env,
    deps,
  );
  assert.equal(verMismatch.status, 403);
  assert.equal((await verMismatch.json()).error, 'DEVICE_MISMATCH');

  // Re-login user 1 with already-active deviceId returns activeCoupon, slots, and resumed entitlementToken
  const auth1Again = await (
    await handleRequest(
      makeReq('POST', '/auth/google', {
        body: { idToken: 'tok-user-1', deviceId: 'dev-alpha-001', deviceType: 'desktop' },
      }),
      env,
      deps,
    )
  ).json();
  assert.equal(auth1Again.activeCoupon?.code, maskCouponCode(couponCode));
  assert.equal(auth1Again.activeCoupon?.codePreview, maskCouponCode(couponCode));
  assert.notEqual(auth1Again.activeCoupon?.code, couponCode);
  assert.equal(auth1Again.activeCoupon?.activeDevices, 2);
  assert.equal(auth1Again.slots.totalActive, 2);
  assert.ok(auth1Again.entitlementToken);
  assert.equal(auth1Again.entitlement.deviceId, 'dev-alpha-001');

  // Revoke coupon -> subsequent verify fails with COUPON_REVOKED and slots reset to 0
  const revRes = await handleRequest(
    makeReq('POST', '/admin/coupons/revoke', {
      headers: { 'x-admin-key': env.ADMIN_API_KEY },
      body: { code: couponCode, reason: 'chargeback test' },
    }),
    env,
    deps,
  );
  assert.equal(revRes.status, 200);
  const revData = await revRes.json();
  assert.equal(revData.coupon.status, 'REVOKED');
  assert.equal(revData.coupon.revokedDevices, 2);

  const verRevoked = await handleRequest(
    makeReq('POST', '/entitlement/verify', {
      body: { entitlementToken: rd1.entitlementToken, deviceFingerprint: 'dev-alpha-001' },
    }),
    env,
    deps,
  );
  assert.equal(verRevoked.status, 403);
  assert.equal((await verRevoked.json()).error, 'COUPON_REVOKED');

  const auth1AfterRevoke = await (
    await handleRequest(makeReq('POST', '/auth/google', { body: { idToken: 'tok-user-1' } }), env, deps)
  ).json();
  assert.equal(auth1AfterRevoke.activeCoupon, null);
  assert.equal(auth1AfterRevoke.slots.totalActive, 0);
});

test('1 desktop + 1 mobile slot enforcement, release, replaceSlot, and auth guards', async () => {
  const env = createEnv(createD1Adapter());
  const nowSec = Math.floor(Date.now() / 1000);
  const deps = {
    verifyGoogleIdToken: makeFakeGoogleVerifier({
      'tok-slot': {
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: 'google-sub-slot',
        email: 'slot@profixer.my',
        email_verified: true,
        name: 'Slot Tester',
        exp: nowSec + 3600,
      },
    }),
  };

  // Unauthenticated /devices/status and /devices/release must fail with 401
  assert.equal((await handleRequest(makeReq('GET', '/devices/status'), env, deps)).status, 401);
  assert.equal(
    (await handleRequest(makeReq('POST', '/devices/release', { body: { deviceType: 'desktop' } }), env, deps)).status,
    401,
  );

  const genRes = await handleRequest(
    makeReq('POST', '/admin/coupons/generate', {
      headers: { 'x-admin-key': env.ADMIN_API_KEY },
      body: { count: 1, tier: 'PRO', maxDevices: 2, expiresInDays: 30, prefix: 'TX' },
    }),
    env,
    deps,
  );
  const code = (await genRes.json()).coupons[0].code;

  const auth = await (
    await handleRequest(makeReq('POST', '/auth/google', { body: { idToken: 'tok-slot' } }), env, deps)
  ).json();
  const bearer = { Authorization: `Bearer ${auth.sessionToken}` };

  // PC #1 takes desktop slot
  const pc1Res = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: bearer,
      body: { code, deviceId: 'pc-one-0001', deviceType: 'desktop', deviceLabel: 'PC Kaunter' },
    }),
    env,
    deps,
  );
  assert.equal(pc1Res.status, 200);
  const pc1 = await pc1Res.json();

  // HP #1 takes mobile slot
  const hp1Res = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: bearer,
      body: { code, deviceId: 'hp-one-0001', deviceType: 'mobile', deviceLabel: 'Samsung S24' },
    }),
    env,
    deps,
  );
  assert.equal(hp1Res.status, 200);
  const hp1 = await hp1Res.json();

  // 2nd mobile gets 403 SLOT_FULL
  const hp2Full = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: bearer,
      body: { code, deviceId: 'hp-two-0002', deviceType: 'mobile', deviceLabel: 'iPad Mini' },
    }),
    env,
    deps,
  );
  assert.equal(hp2Full.status, 403);
  assert.equal((await hp2Full.json()).error, 'SLOT_FULL');

  // Release desktop slot via POST /devices/release
  const relRes = await handleRequest(
    makeReq('POST', '/devices/release', {
      headers: bearer,
      body: { deviceType: 'desktop' },
    }),
    env,
    deps,
  );
  assert.equal(relRes.status, 200);
  const relData = await relRes.json();
  assert.equal(relData.releasedCount, 1);
  assert.equal(relData.releasedDeviceType, 'desktop');
  assert.deepEqual(relData.releasedDeviceIds, ['pc-one-0001']);
  assert.equal(relData.slots.desktop.used, 0);
  assert.equal(relData.slots.mobile.used, 1);

  // Released PC #1 verify now fails with 403 DEVICE_REVOKED
  const pc1VerAfter = await handleRequest(
    makeReq('POST', '/entitlement/verify', {
      body: { entitlementToken: pc1.entitlementToken, deviceId: 'pc-one-0001' },
    }),
    env,
    deps,
  );
  assert.equal(pc1VerAfter.status, 403);
  assert.equal((await pc1VerAfter.json()).error, 'DEVICE_REVOKED');

  // Mobile HP #1 remains valid
  const hp1VerAfter = await handleRequest(
    makeReq('POST', '/entitlement/verify', {
      body: { entitlementToken: hp1.entitlementToken, deviceId: 'hp-one-0001' },
    }),
    env,
    deps,
  );
  assert.equal(hp1VerAfter.status, 200);
  assert.equal((await hp1VerAfter.json()).valid, true);

  // PC #2 can now claim desktop slot
  const pc2Res = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: bearer,
      body: { code, deviceId: 'pc-two-0002', deviceType: 'desktop', deviceLabel: 'PC Meja 2' },
    }),
    env,
    deps,
  );
  assert.equal(pc2Res.status, 200);
  const pc2 = await pc2Res.json();
  assert.equal(pc2.slots.desktop.used, 1);
  assert.equal(pc2.slots.desktop.device.deviceId, 'pc-two-0002');
  assert.equal(pc2.slots.mobile.used, 1);

  // PC #3 with replaceSlot: true replaces PC #2 cleanly
  const pc3Res = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: bearer,
      body: {
        code,
        deviceId: 'pc-three-0003',
        deviceType: 'desktop',
        deviceLabel: 'PC Rumah',
        replaceSlot: true,
      },
    }),
    env,
    deps,
  );
  assert.equal(pc3Res.status, 200);
  const pc3 = await pc3Res.json();
  assert.equal(pc3.slots.desktop.device.deviceId, 'pc-three-0003');
  assert.equal(pc3.slots.mobile.used, 1);

  const pc2Revoked = await handleRequest(
    makeReq('POST', '/entitlement/verify', {
      body: { entitlementToken: pc2.entitlementToken, deviceId: 'pc-two-0002' },
    }),
    env,
    deps,
  );
  assert.equal(pc2Revoked.status, 403);
  assert.equal((await pc2Revoked.json()).error, 'DEVICE_REVOKED');
});

test('maxDevices = 1 coupon still returns MAX_DEVICES_REACHED when adding mobile after desktop', async () => {
  const env = createEnv(createD1Adapter());
  const nowSec = Math.floor(Date.now() / 1000);
  const deps = {
    verifyGoogleIdToken: makeFakeGoogleVerifier({
      'tok-one': {
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: 'google-sub-one',
        email: 'one@profixer.my',
        email_verified: true,
        exp: nowSec + 3600,
      },
    }),
  };

  const genRes = await handleRequest(
    makeReq('POST', '/admin/coupons/generate', {
      headers: { 'x-admin-key': env.ADMIN_API_KEY },
      body: { count: 1, tier: 'SOLO', maxDevices: 1, prefix: 'TX' },
    }),
    env,
    deps,
  );
  const code = (await genRes.json()).coupons[0].code;
  const auth = await (
    await handleRequest(makeReq('POST', '/auth/google', { body: { idToken: 'tok-one' } }), env, deps)
  ).json();

  assert.equal(
    (
      await handleRequest(
        makeReq('POST', '/coupons/redeem', {
          headers: { Authorization: `Bearer ${auth.sessionToken}` },
          body: { code, deviceId: 'solo-pc-0001', deviceType: 'desktop' },
        }),
        env,
        deps,
      )
    ).status,
    200,
  );

  const mobRes = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth.sessionToken}` },
      body: { code, deviceId: 'solo-mob-0001', deviceType: 'mobile' },
    }),
    env,
    deps,
  );
  assert.equal(mobRes.status, 403);
  assert.equal((await mobRes.json()).error, 'MAX_DEVICES_REACHED');
});

test('Migration 0002_device_slots.sql upgrades v1 device_activations cleanly', async () => {
  const migrationSql = fs.readFileSync(path.join(here, '../migrations/0002_device_slots.sql'), 'utf8');
  const migrationStatementsOnly = migrationSql.replace(/^\s*--.*$/gm, '');
  assert.doesNotMatch(migrationStatementsOnly, /\bPRAGMA\b/i);

  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      google_sub TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      name TEXT,
      picture TEXT,
      role TEXT NOT NULL DEFAULT 'USER',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      last_login_at TEXT
    );
    CREATE TABLE activation_coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      tier TEXT NOT NULL DEFAULT 'COMMUNITY',
      max_devices INTEGER NOT NULL DEFAULT 2 CHECK (max_devices >= 1),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
      expires_at TEXT,
      redeemed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      redeemed_at TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      revoked_at TEXT
    );
    CREATE TABLE device_activations (
      id TEXT PRIMARY KEY,
      coupon_id TEXT NOT NULL REFERENCES activation_coupons(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_fingerprint TEXT NOT NULL,
      device_name TEXT,
      activated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      revoked_at TEXT,
      UNIQUE(coupon_id, device_fingerprint)
    );
  `);

  sqlite.prepare(`INSERT INTO users (id, google_sub, email) VALUES ('u1', 'sub1', 'legacy@profixer.my')`).run();
  sqlite.prepare(`INSERT INTO activation_coupons (id, code, redeemed_by_user_id, redeemed_at) VALUES ('c1', 'TX-PRO-1111-2222', 'u1', '2026-12-01T00:00:00.000Z')`).run();
  sqlite.prepare(`INSERT INTO device_activations (id, coupon_id, user_id, device_fingerprint, device_name, revoked_at) VALUES ('d-active', 'c1', 'u1', 'fp-active-1', 'Old Bench PC', NULL)`).run();
  sqlite.prepare(`INSERT INTO device_activations (id, coupon_id, user_id, device_fingerprint, device_name, revoked_at) VALUES ('d-revoked', 'c1', 'u1', 'fp-revoked-2', 'Old Laptop', '2026-12-02T00:00:00.000Z')`).run();

  sqlite.exec(migrationSql);
  sqlite.exec(fs.readFileSync(path.join(here, '../migrations/0003_coupon_hashes.sql'), 'utf8'));

  const activeRow = sqlite.prepare(`SELECT device_id, device_type, device_label, is_active FROM device_activations WHERE id = 'd-active'`).get();
  assert.equal(activeRow.device_id, 'fp-active-1');
  assert.equal(activeRow.device_type, 'desktop');
  assert.equal(activeRow.device_label, 'Old Bench PC');
  assert.equal(activeRow.is_active, 1);

  const revokedRow = sqlite.prepare(`SELECT device_id, device_type, device_label, is_active FROM device_activations WHERE id = 'd-revoked'`).get();
  assert.equal(revokedRow.device_id, 'fp-revoked-2');
  assert.equal(revokedRow.device_type, 'desktop');
  assert.equal(revokedRow.device_label, 'Old Laptop');
  assert.equal(revokedRow.is_active, 0);

  const adapter = {
    prepare(sql) {
      function stmtObj(args = []) {
        return {
          bind: (...next) => stmtObj(next),
          first: async () => sqlite.prepare(sql).get(...args) ?? null,
          all: async () => ({ results: sqlite.prepare(sql).all(...args).map(r => ({ ...r })), success: true }),
          run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...args).changes ?? 0) } }),
        };
      }
      return stmtObj();
    },
  };

  const env = createEnv(adapter);
  const nowSec = Math.floor(Date.now() / 1000);
  const deps = {
    verifyGoogleIdToken: makeFakeGoogleVerifier({
      'tok-legacy': {
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: 'sub1',
        email: 'legacy@profixer.my',
        email_verified: true,
        exp: nowSec + 3600,
      },
    }),
  };

  const auth = await (
    await handleRequest(makeReq('POST', '/auth/google', { body: { idToken: 'tok-legacy' } }), env, deps)
  ).json();
  const status = await (
    await handleRequest(makeReq('GET', '/devices/status', { headers: { Authorization: `Bearer ${auth.sessionToken}` } }), env, deps)
  ).json();

  assert.equal(status.ok, true);
  assert.equal(status.slots.desktop.used, 1);
  assert.equal(status.slots.desktop.device.deviceId, 'fp-active-1');
  assert.equal(status.slots.desktop.device.deviceLabel, 'Old Bench PC');
  assert.equal(status.slots.mobile.used, 0);
});

test('SHA-256 hashed storage, TX-PRO defaults, GET /admin/coupons, masked owner 2nd-device redeem, and revoke by id', async () => {
  const db = createD1Adapter();
  const env = createEnv(db);
  const nowSec = Math.floor(Date.now() / 1000);
  const deps = {
    verifyGoogleIdToken: makeFakeGoogleVerifier({
      'tok-owner': {
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: 'sub-owner',
        email: 'owner@profixer.my',
        email_verified: true,
        name: 'Owner',
        exp: nowSec + 3600,
      },
      'tok-other': {
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: 'sub-other',
        email: 'other@profixer.my',
        email_verified: true,
        name: 'Other',
        exp: nowSec + 3600,
      },
    }),
  };

  // GET /admin/coupons rejects missing/wrong x-admin-key
  assert.equal((await handleRequest(makeReq('GET', '/admin/coupons'), env, deps)).status, 401);
  assert.equal(
    (await handleRequest(makeReq('GET', '/admin/coupons', { headers: { 'x-admin-key': 'bad' } }), env, deps)).status,
    401,
  );

  // Generate default TX-PRO coupon (14 days, 2 devices) + custom 30-day batch
  const genDefRes = await handleRequest(
    makeReq('POST', '/admin/coupons/generate', {
      headers: { 'x-admin-key': env.ADMIN_API_KEY },
      body: { count: 1, notes: 'Batch Bengkel A' },
    }),
    env,
    deps,
  );
  assert.equal(genDefRes.status, 201);
  const genDef = await genDefRes.json();
  assert.equal(genDef.storageMode, 'sha256_hashed');
  const c1 = genDef.coupons[0];
  assert.match(c1.code, /^TX-PRO-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
  assert.equal(c1.tier, 'PRO');
  assert.equal(c1.maxDevices, 2);
  assert.equal(c1.entitlementDays, 14);
  assert.equal(c1.codePreview, maskCouponCode(c1.code));

  const genCustomRes = await handleRequest(
    makeReq('POST', '/admin/coupons/generate', {
      headers: { 'x-admin-key': env.ADMIN_API_KEY },
      body: { count: 1, prefix: 'TX-PRO', entitlementDays: 30, expiresInDays: 60, notes: 'VIP 30 hari' },
    }),
    env,
    deps,
  );
  assert.equal(genCustomRes.status, 201);
  const c2 = (await genCustomRes.json()).coupons[0];
  assert.equal(c2.entitlementDays, 30);

  // Inspect raw D1 rows: ZERO plaintext stored anywhere
  const expectedHash = await hashCouponCode(c1.code);
  const rawRow = db._sqlite.prepare('SELECT code, code_hash, code_preview, entitlement_days FROM activation_coupons WHERE id = ?').get(c1.id);
  assert.equal(rawRow.code, `sha256:${expectedHash}`);
  assert.equal(rawRow.code_hash, expectedHash);
  assert.equal(rawRow.code_preview, c1.codePreview);
  assert.equal(rawRow.entitlement_days, 14);
  assert.notEqual(rawRow.code, c1.code);
  assert.notEqual(rawRow.code_preview, c1.code);

  // Owner signs in and redeems desktop with plaintext c1.code
  const ownerAuth = await (
    await handleRequest(makeReq('POST', '/auth/google', { body: { idToken: 'tok-owner' } }), env, deps)
  ).json();
  const otherAuth = await (
    await handleRequest(makeReq('POST', '/auth/google', { body: { idToken: 'tok-other' } }), env, deps)
  ).json();

  const deskRes = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${ownerAuth.sessionToken}` },
      body: { code: c1.code, deviceId: 'desk-1111', deviceType: 'desktop', deviceLabel: 'PC Meja 1' },
    }),
    env,
    deps,
  );
  assert.equal(deskRes.status, 200);
  const deskData = await deskRes.json();
  assert.equal(deskData.entitlement.code, c1.codePreview);
  assert.equal(deskData.entitlement.daysRemaining, 14);

  // Other user CANNOT redeem using masked preview of owner's coupon or unredeemed c2
  const stealRes = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${otherAuth.sessionToken}` },
      body: { code: c1.codePreview, deviceId: 'thief-0001', deviceType: 'mobile' },
    }),
    env,
    deps,
  );
  assert.equal(stealRes.status, 404);

  const unredeemedPreview = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${otherAuth.sessionToken}` },
      body: { code: c2.codePreview, deviceId: 'thief-0002', deviceType: 'desktop' },
    }),
    env,
    deps,
  );
  assert.equal(unredeemedPreview.status, 404);

  // Authenticated owner CAN activate 2nd device (mobile) using masked preview submitted by UI
  const mobRes = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${ownerAuth.sessionToken}` },
      body: { code: c1.codePreview, deviceId: 'mob-2222', deviceType: 'mobile', deviceLabel: 'iPad Pro' },
    }),
    env,
    deps,
  );
  assert.equal(mobRes.status, 200);
  const mobData = await mobRes.json();
  assert.equal(mobData.slots.desktop.used, 1);
  assert.equal(mobData.slots.mobile.used, 1);

  // Custom 30-day coupon gives 30 daysRemaining when redeemed
  const vipRes = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${otherAuth.sessionToken}` },
      body: { code: c2.code, deviceId: 'vip-pc-001', deviceType: 'desktop', deviceLabel: 'PC VIP' },
    }),
    env,
    deps,
  );
  assert.equal(vipRes.status, 200);
  assert.equal((await vipRes.json()).entitlement.daysRemaining, 30);

  // GET /admin/coupons returns summary KPIs, slots, and ZERO plaintext codes
  const listRes = await handleRequest(
    makeReq('GET', '/admin/coupons', { headers: { 'x-admin-key': env.ADMIN_API_KEY } }),
    env,
    deps,
  );
  assert.equal(listRes.status, 200);
  const listRaw = await listRes.text();
  assert.equal(listRaw.includes(c1.code), false);
  assert.equal(listRaw.includes(c2.code), false);

  const listData = JSON.parse(listRaw);
  assert.equal(listData.summary.total, 2);
  assert.equal(listData.summary.active, 2);
  assert.equal(listData.summary.redeemed, 2);
  assert.equal(listData.summary.activeDesktopSlots, 2);
  assert.equal(listData.summary.activeMobileSlots, 1);

  const row1 = listData.coupons.find(c => c.id === c1.id);
  assert.equal(row1.slots.desktop.used, 1);
  assert.equal(row1.slots.mobile.used, 1);
  assert.equal(row1.redeemedByEmail, 'owner@profixer.my');

  // Search filter works
  const qRes = await (
    await handleRequest(
      makeReq('GET', '/admin/coupons?q=Bengkel', { headers: { 'x-admin-key': env.ADMIN_API_KEY } }),
      env,
      deps,
    )
  ).json();
  assert.equal(qRes.total, 1);
  assert.equal(qRes.coupons[0].id, c1.id);

  // Revoke by couponId revokes coupon & both desktop+mobile slots
  const revIdRes = await handleRequest(
    makeReq('POST', '/admin/coupons/revoke', {
      headers: { 'x-admin-key': env.ADMIN_API_KEY },
      body: { couponId: c1.id, reason: 'refund' },
    }),
    env,
    deps,
  );
  assert.equal(revIdRes.status, 200);
  const revIdData = await revIdRes.json();
  assert.equal(revIdData.coupon.code, c1.codePreview);
  assert.equal(revIdData.coupon.revokedDevices, 2);

  // Status filter returns only revoked / active
  const revList = await (
    await handleRequest(
      makeReq('GET', '/admin/coupons?status=REVOKED', { headers: { 'x-admin-key': env.ADMIN_API_KEY } }),
      env,
      deps,
    )
  ).json();
  assert.equal(revList.total, 1);
  assert.equal(revList.coupons[0].id, c1.id);
  assert.equal(revList.summary.activeDesktopSlots, 1);
  assert.equal(revList.summary.activeMobileSlots, 0);
});

test('GET /admin serves standalone Admin Kupon HTML with strict security headers and zero secrets', async () => {
  const env = createEnv(createD1Adapter());
  for (const routePath of ['/admin', '/admin/']) {
    const res = await handleRequest(makeReq('GET', routePath), env);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('Content-Type') || '', /text\/html/i);
    assert.equal(res.headers.get('Cache-Control'), 'no-store');
    assert.equal(res.headers.get('X-Frame-Options'), 'DENY');
    assert.equal(res.headers.get('X-Content-Type-Options'), 'nosniff');
    assert.equal(res.headers.get('Referrer-Policy'), 'no-referrer');
    assert.match(res.headers.get('Content-Security-Policy') || '', /default-src 'none'/);

    const html = await res.text();
    assert.match(html, /TraceX Admin Kupon/);
    assert.match(html, /TX-PRO/);
    assert.equal(html.includes(env.ADMIN_API_KEY), false);
    assert.equal(html.includes(env.JWT_SECRET), false);
  }
});

test('Migration 0003_coupon_hashes.sql upgrades v2 DB and preserves legacy plaintext coupon lookup', async () => {
  const migrationSql = fs.readFileSync(path.join(here, '../migrations/0003_coupon_hashes.sql'), 'utf8');
  const statementsOnly = migrationSql.replace(/^\s*--.*$/gm, '');
  assert.doesNotMatch(statementsOnly, /\bPRAGMA\b/i);

  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(`
    CREATE TABLE users (
      id TEXT PRIMARY KEY,
      google_sub TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      name TEXT,
      picture TEXT,
      role TEXT NOT NULL DEFAULT 'USER',
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      last_login_at TEXT
    );
    CREATE TABLE activation_coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      tier TEXT NOT NULL DEFAULT 'COMMUNITY',
      max_devices INTEGER NOT NULL DEFAULT 2 CHECK (max_devices >= 1),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
      expires_at TEXT,
      redeemed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      redeemed_at TEXT,
      notes TEXT,
      created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      revoked_at TEXT
    );
    CREATE TABLE device_activations (
      id TEXT PRIMARY KEY,
      coupon_id TEXT NOT NULL REFERENCES activation_coupons(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      device_fingerprint TEXT NOT NULL,
      device_id TEXT NOT NULL,
      device_type TEXT NOT NULL DEFAULT 'desktop' CHECK (device_type IN ('desktop', 'mobile')),
      device_name TEXT,
      device_label TEXT,
      activated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      last_seen_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
      is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
      revoked_at TEXT,
      UNIQUE(coupon_id, device_fingerprint)
    );
  `);

  sqlite.prepare(`INSERT INTO activation_coupons (id, code, tier) VALUES ('leg-1', 'TX-PRO-7777-8888', 'PRO')`).run();
  sqlite.exec(migrationSql);

  const adapter = {
    prepare(sql) {
      function stmtObj(args = []) {
        return {
          bind: (...next) => stmtObj(next),
          first: async () => sqlite.prepare(sql).get(...args) ?? null,
          all: async () => ({ results: sqlite.prepare(sql).all(...args).map(r => ({ ...r })), success: true }),
          run: async () => ({ success: true, meta: { changes: Number(sqlite.prepare(sql).run(...args).changes ?? 0) } }),
        };
      }
      return stmtObj();
    },
  };

  const env = createEnv(adapter);
  const nowSec = Math.floor(Date.now() / 1000);
  const deps = {
    verifyGoogleIdToken: makeFakeGoogleVerifier({
      'tok-leg': {
        iss: 'https://accounts.google.com',
        aud: env.GOOGLE_CLIENT_ID,
        sub: 'sub-leg',
        email: 'leg@profixer.my',
        email_verified: true,
        exp: nowSec + 3600,
      },
    }),
  };

  const auth = await (
    await handleRequest(makeReq('POST', '/auth/google', { body: { idToken: 'tok-leg' } }), env, deps)
  ).json();
  const redeemRes = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth.sessionToken}` },
      body: { code: 'TX-PRO-7777-8888', deviceId: 'leg-pc-01', deviceType: 'desktop' },
    }),
    env,
    deps,
  );
  assert.equal(redeemRes.status, 200);
  const redeemData = await redeemRes.json();
  assert.equal(redeemData.entitlement.code, 'TX-PRO-••••-8888');
  assert.equal(redeemData.entitlement.entitlementDays, 14);

  const revRes = await handleRequest(
    makeReq('POST', '/admin/coupons/revoke', {
      headers: { 'x-admin-key': env.ADMIN_API_KEY },
      body: { code: 'TX-PRO-7777-8888', reason: 'legacy revoke' },
    }),
    env,
    deps,
  );
  assert.equal(revRes.status, 200);
  assert.equal((await revRes.json()).coupon.status, 'REVOKED');
});

