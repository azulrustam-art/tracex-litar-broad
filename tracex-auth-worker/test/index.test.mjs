import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

import { handleRequest } from '../src/index.js';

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

  // Redeem on device A binds coupon to user 1
  const r1 = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
      body: { code: couponCode.toLowerCase(), deviceFingerprint: 'dev-alpha-001', deviceName: 'Bench PC' },
    }),
    env,
    deps,
  );
  assert.equal(r1.status, 200);
  const rd1 = await r1.json();
  assert.equal(rd1.ok, true);
  assert.equal(rd1.entitlement.activeDevices, 1);
  assert.ok(rd1.entitlementToken);

  // Idempotent re-redeem on same device A keeps activeDevices = 1
  const r1Again = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
      body: { code: couponCode, deviceFingerprint: 'dev-alpha-001' },
    }),
    env,
    deps,
  );
  assert.equal(r1Again.status, 200);
  const rd1Again = await r1Again.json();
  assert.equal(rd1Again.entitlement.activeDevices, 1);

  // Device B allowed (max_devices = 2)
  const r2 = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
      body: { code: couponCode, deviceFingerprint: 'dev-beta-002', deviceName: 'Laptop' },
    }),
    env,
    deps,
  );
  assert.equal(r2.status, 200);
  const rd2 = await r2.json();
  assert.equal(rd2.entitlement.activeDevices, 2);

  // Device C rejected with MAX_DEVICES_REACHED
  const r3 = await handleRequest(
    makeReq('POST', '/coupons/redeem', {
      headers: { Authorization: `Bearer ${auth1.sessionToken}` },
      body: { code: couponCode, deviceFingerprint: 'dev-gamma-003' },
    }),
    env,
    deps,
  );
  assert.equal(r3.status, 403);
  assert.equal((await r3.json()).error, 'MAX_DEVICES_REACHED');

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
  assert.equal((await verOk.json()).valid, true);

  const verMismatch = await handleRequest(
    makeReq('POST', '/entitlement/verify', {
      body: { entitlementToken: rd1.entitlementToken, deviceFingerprint: 'wrong-device-id' },
    }),
    env,
    deps,
  );
  assert.equal(verMismatch.status, 403);
  assert.equal((await verMismatch.json()).error, 'DEVICE_MISMATCH');

  // Re-login user 1 returns activeCoupon
  const auth1Again = await (
    await handleRequest(makeReq('POST', '/auth/google', { body: { idToken: 'tok-user-1' } }), env, deps)
  ).json();
  assert.equal(auth1Again.activeCoupon?.code, couponCode);
  assert.equal(auth1Again.activeCoupon?.activeDevices, 2);

  // Revoke coupon -> subsequent verify fails with COUPON_REVOKED and activeCoupon becomes null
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
});
