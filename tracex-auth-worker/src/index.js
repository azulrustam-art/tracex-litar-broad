/**
 * TraceX Litar Broad — Community Auth & Coupon Entitlement Worker
 * Pure Cloudflare Workers ESM using Web Crypto (`crypto.subtle`) and D1.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

const COUPON_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;
const VALID_GOOGLE_ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']);

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64UrlToBytes(input) {
  if (typeof input !== 'string' || !input) {
    throw new Error('Invalid base64url input');
  }
  const padded = input.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (padded.length % 4)) % 4;
  const binary = atob(padded + '='.repeat(padLen));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function encodeJsonBase64Url(value) {
  return bytesToBase64Url(textEncoder.encode(JSON.stringify(value)));
}

function decodeJsonBase64Url(segment) {
  return JSON.parse(textDecoder.decode(base64UrlToBytes(segment)));
}

async function importHmacKey(secret) {
  if (!secret || typeof secret !== 'string' || secret.trim().length < 1) {
    throw new Error('JWT_SECRET is not configured');
  }
  return crypto.subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  );
}

/**
 * Sign an HS256 JWT using Web Crypto.
 */
export async function signJwt(payload, secret, expiresInSeconds) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('JWT_SECRET is not configured');
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const fullPayload = {
    ...payload,
    iat: typeof payload.iat === 'number' ? payload.iat : nowSec,
    exp:
      typeof payload.exp === 'number'
        ? payload.exp
        : nowSec + (typeof expiresInSeconds === 'number' ? expiresInSeconds : SESSION_TTL_SECONDS),
  };

  const headerSegment = encodeJsonBase64Url({ alg: 'HS256', typ: 'JWT' });
  const payloadSegment = encodeJsonBase64Url(fullPayload);
  const signingInput = `${headerSegment}.${payloadSegment}`;

  const key = await importHmacKey(secret);
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, textEncoder.encode(signingInput)));
  return `${signingInput}.${bytesToBase64Url(signature)}`;
}

/**
 * Verify an HS256 JWT signature, algorithm header, and expiration claim.
 */
export async function verifyJwt(token, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('JWT_SECRET is not configured');
  }
  if (typeof token !== 'string') {
    throw new Error('Missing JWT');
  }
  const parts = token.trim().split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed JWT');
  }
  const [headerSegment, payloadSegment, sigSegment] = parts;
  let header;
  let payload;
  let signature;
  try {
    header = decodeJsonBase64Url(headerSegment);
    payload = decodeJsonBase64Url(payloadSegment);
    signature = base64UrlToBytes(sigSegment);
  } catch {
    throw new Error('Invalid JWT encoding');
  }

  if (!header || header.alg !== 'HS256') {
    throw new Error('Unsupported JWT algorithm');
  }
  const signingInput = `${headerSegment}.${payloadSegment}`;
  const key = await importHmacKey(secret);
  const valid = await crypto.subtle.verify('HMAC', key, signature, textEncoder.encode(signingInput));
  if (!valid) {
    throw new Error('Invalid JWT signature');
  }
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid JWT payload');
  }
  if (typeof payload.exp !== 'number' || nowSeconds >= payload.exp) {
    throw new Error('JWT expired');
  }
  return payload;
}

async function constantTimeEqual(a, b) {
  const hashA = new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(String(a ?? ''))));
  const hashB = new Uint8Array(await crypto.subtle.digest('SHA-256', textEncoder.encode(String(b ?? ''))));
  let diff = 0;
  for (let i = 0; i < 32; i++) {
    diff |= hashA[i] ^ hashB[i];
  }
  return diff === 0;
}

function buildCorsHeaders(request, env) {
  const configured = String(env?.CORS_ORIGIN ?? '*').trim() || '*';
  const reqOrigin = request.headers.get('Origin') || '';
  const headers = new Headers({
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, x-admin-key',
    'Access-Control-Max-Age': '86400',
  });

  if (configured === '*') {
    headers.set('Access-Control-Allow-Origin', '*');
  } else {
    const allowList = configured
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
    if (reqOrigin && allowList.includes(reqOrigin)) {
      headers.set('Access-Control-Allow-Origin', reqOrigin);
      headers.set('Vary', 'Origin');
    } else if (allowList.length > 0) {
      headers.set('Access-Control-Allow-Origin', allowList[0]);
      headers.set('Vary', 'Origin');
    }
  }
  return headers;
}

function jsonResponse(request, env, status, body) {
  const headers = buildCorsHeaders(request, env);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  return new Response(JSON.stringify(body), { status, headers });
}

async function readJsonBody(request) {
  try {
    const text = await request.text();
    if (!text.trim()) return {};
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return null;
  }
}

function getBearerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function parseEntitlementDays(env) {
  const raw = Number.parseInt(String(env?.ENTITLEMENT_DAYS ?? '14'), 10);
  if (!Number.isFinite(raw) || raw < 1) return 14;
  return Math.min(raw, 365);
}

function normalizeCouponCode(value) {
  return String(value ?? '').trim().toUpperCase();
}

function isPlaceholderClientId(clientId) {
  const normalized = String(clientId ?? '').trim().toLowerCase();
  return (
    !normalized ||
    normalized.includes('your_google_oauth_client_id') ||
    normalized.includes('your-google-oauth-client-id')
  );
}

function isExpiredIso(isoString, nowMs = Date.now()) {
  if (!isoString) return false;
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return false;
  return nowMs >= ts;
}

function generateCouponCode(prefix = 'TX') {
  const cleanPrefix =
    String(prefix || 'TX')
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '')
      .slice(0, 6) || 'TX';
  const rand = new Uint8Array(12);
  crypto.getRandomValues(rand);
  const chars = [];
  for (let i = 0; i < rand.length; i++) {
    chars.push(COUPON_ALPHABET[rand[i] % COUPON_ALPHABET.length]);
  }
  const joined = chars.join('');
  return `${cleanPrefix}-${joined.slice(0, 4)}-${joined.slice(4, 8)}-${joined.slice(8, 12)}`;
}

async function requireAdmin(request, env) {
  if (!env?.ADMIN_API_KEY || typeof env.ADMIN_API_KEY !== 'string' || !env.ADMIN_API_KEY.trim()) {
    return jsonResponse(request, env, 500, { ok: false, error: 'ADMIN_API_KEY_NOT_CONFIGURED' });
  }
  const supplied = request.headers.get('x-admin-key') || '';
  if (!supplied) {
    return jsonResponse(request, env, 401, { ok: false, error: 'ADMIN_KEY_REQUIRED' });
  }
  const matches = await constantTimeEqual(supplied, env.ADMIN_API_KEY);
  if (!matches) {
    return jsonResponse(request, env, 401, { ok: false, error: 'INVALID_ADMIN_KEY' });
  }
  return null;
}

function requireDb(request, env) {
  if (!env?.DB || typeof env.DB.prepare !== 'function') {
    return jsonResponse(request, env, 500, { ok: false, error: 'DB_NOT_BOUND' });
  }
  return null;
}

function requireJwtSecret(request, env) {
  if (!env?.JWT_SECRET || typeof env.JWT_SECRET !== 'string' || !env.JWT_SECRET.trim()) {
    return jsonResponse(request, env, 500, { ok: false, error: 'JWT_SECRET_NOT_CONFIGURED' });
  }
  return null;
}

async function defaultVerifyGoogleIdToken(idToken, fetchImpl = fetch) {
  const url = `https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`;
  const res = await fetchImpl(url, { method: 'GET' });
  if (!res.ok) {
    throw new Error('GOOGLE_TOKEN_INVALID');
  }
  return res.json();
}

async function getActiveCouponForUser(db, userId, nowIso) {
  const row = await db
    .prepare(
      `SELECT c.id, c.code, c.tier, c.max_devices, c.status, c.expires_at, c.redeemed_by_user_id, c.redeemed_at,
              (SELECT COUNT(*) FROM device_activations d WHERE d.coupon_id = c.id AND d.revoked_at IS NULL) AS active_devices
       FROM activation_coupons c
       WHERE c.redeemed_by_user_id = ?
         AND c.status = 'ACTIVE'
         AND (c.expires_at IS NULL OR c.expires_at > ?)
       ORDER BY c.redeemed_at DESC, c.created_at DESC
       LIMIT 1`,
    )
    .bind(userId, nowIso)
    .first();

  if (!row) return null;
  return {
    id: row.id,
    code: row.code,
    tier: row.tier,
    maxDevices: row.max_devices,
    activeDevices: Number(row.active_devices ?? 0),
    status: row.status,
    expiresAt: row.expires_at ?? null,
    redeemedAt: row.redeemed_at ?? null,
  };
}

async function authenticateSession(request, env) {
  const secretErr = requireJwtSecret(request, env);
  if (secretErr) return { errorResponse: secretErr };

  const token = getBearerToken(request);
  if (!token) {
    return { errorResponse: jsonResponse(request, env, 401, { ok: false, error: 'SESSION_TOKEN_REQUIRED' }) };
  }

  let payload;
  try {
    payload = await verifyJwt(token, env.JWT_SECRET);
  } catch {
    return { errorResponse: jsonResponse(request, env, 401, { ok: false, error: 'INVALID_SESSION_TOKEN' }) };
  }

  if (payload.type !== 'session' || !payload.sub) {
    return { errorResponse: jsonResponse(request, env, 401, { ok: false, error: 'INVALID_SESSION_TOKEN' }) };
  }

  const user = await env.DB
    .prepare('SELECT id, google_sub, email, name, picture, role, created_at, updated_at, last_login_at FROM users WHERE id = ?')
    .bind(payload.sub)
    .first();

  if (!user) {
    return { errorResponse: jsonResponse(request, env, 401, { ok: false, error: 'USER_NOT_FOUND' }) };
  }
  return { user, payload };
}

async function handleHealth(request, env) {
  const entitlementDays = parseEntitlementDays(env);
  let dbStatus = 'unbound';
  if (env?.DB && typeof env.DB.prepare === 'function') {
    try {
      const row = await env.DB.prepare('SELECT 1 AS ok').first();
      dbStatus = row && Number(row.ok) === 1 ? 'ok' : 'error';
    } catch {
      dbStatus = 'error';
    }
  }
  return jsonResponse(request, env, 200, {
    ok: dbStatus !== 'error',
    service: 'tracex-auth-worker',
    db: dbStatus,
    entitlementDays,
    timestamp: new Date().toISOString(),
  });
}

async function handleAuthGoogle(request, env, deps) {
  const dbErr = requireDb(request, env);
  if (dbErr) return dbErr;
  const secretErr = requireJwtSecret(request, env);
  if (secretErr) return secretErr;

  const clientId = String(env?.GOOGLE_CLIENT_ID ?? '').trim();
  if (isPlaceholderClientId(clientId)) {
    return jsonResponse(request, env, 500, { ok: false, error: 'GOOGLE_CLIENT_ID_NOT_CONFIGURED' });
  }

  const body = await readJsonBody(request);
  if (body === null) {
    return jsonResponse(request, env, 400, { ok: false, error: 'INVALID_JSON' });
  }

  const idToken = String(body.idToken ?? body.id_token ?? body.credential ?? '').trim();
  if (!idToken) {
    return jsonResponse(request, env, 400, { ok: false, error: 'GOOGLE_ID_TOKEN_REQUIRED' });
  }

  const verifier = deps.verifyGoogleIdToken || (tok => defaultVerifyGoogleIdToken(tok, deps.fetch));
  let claims;
  try {
    claims = await verifier(idToken, env);
  } catch {
    return jsonResponse(request, env, 401, { ok: false, error: 'INVALID_GOOGLE_ID_TOKEN' });
  }

  if (!claims || typeof claims !== 'object') {
    return jsonResponse(request, env, 401, { ok: false, error: 'INVALID_GOOGLE_ID_TOKEN' });
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const expSec = claims.exp !== undefined ? Number(claims.exp) : NaN;
  const emailVerified = claims.email_verified === true || claims.email_verified === 'true';
  const issuerValid = !claims.iss || VALID_GOOGLE_ISSUERS.has(String(claims.iss));

  if (
    claims.aud !== clientId ||
    !emailVerified ||
    !claims.sub ||
    !claims.email ||
    !issuerValid ||
    (Number.isFinite(expSec) && nowSec >= expSec)
  ) {
    return jsonResponse(request, env, 401, { ok: false, error: 'GOOGLE_TOKEN_CLAIMS_INVALID' });
  }

  const nowIso = new Date().toISOString();
  const googleSub = String(claims.sub).trim();
  const email = String(claims.email).trim().toLowerCase();
  const name = claims.name ? String(claims.name).trim() : null;
  const picture = claims.picture ? String(claims.picture).trim() : null;

  const existing = await env.DB
    .prepare('SELECT id FROM users WHERE google_sub = ?')
    .bind(googleSub)
    .first();

  const userId = existing?.id || crypto.randomUUID();
  await env.DB
    .prepare(
      `INSERT INTO users (id, google_sub, email, name, picture, role, created_at, updated_at, last_login_at)
       VALUES (?, ?, ?, ?, ?, 'USER', ?, ?, ?)
       ON CONFLICT(google_sub) DO UPDATE SET
         email = excluded.email,
         name = excluded.name,
         picture = excluded.picture,
         updated_at = excluded.updated_at,
         last_login_at = excluded.last_login_at`,
    )
    .bind(userId, googleSub, email, name, picture, nowIso, nowIso, nowIso)
    .run();

  const userRow = await env.DB
    .prepare('SELECT id, email, name, picture, role, created_at, last_login_at FROM users WHERE google_sub = ?')
    .bind(googleSub)
    .first();

  const activeCoupon = await getActiveCouponForUser(env.DB, userRow.id, nowIso);
  const sessionToken = await signJwt(
    {
      sub: userRow.id,
      email: userRow.email,
      role: userRow.role,
      type: 'session',
    },
    env.JWT_SECRET,
    SESSION_TTL_SECONDS,
  );

  return jsonResponse(request, env, 200, {
    ok: true,
    sessionToken,
    user: {
      id: userRow.id,
      email: userRow.email,
      name: userRow.name ?? null,
      picture: userRow.picture ?? null,
      role: userRow.role,
      createdAt: userRow.created_at,
      lastLoginAt: userRow.last_login_at,
    },
    activeCoupon,
  });
}

async function handleGenerateCoupons(request, env) {
  const adminErr = await requireAdmin(request, env);
  if (adminErr) return adminErr;
  const dbErr = requireDb(request, env);
  if (dbErr) return dbErr;

  const body = await readJsonBody(request);
  if (body === null) {
    return jsonResponse(request, env, 400, { ok: false, error: 'INVALID_JSON' });
  }

  const count = Number.parseInt(String(body.count ?? 1), 10);
  const maxDevices = Number.parseInt(String(body.maxDevices ?? body.max_devices ?? 2), 10);
  const tier = String(body.tier ?? 'COMMUNITY').trim().toUpperCase() || 'COMMUNITY';
  const prefix = String(body.prefix ?? 'TX').trim();
  const notes = body.notes ? String(body.notes).trim().slice(0, 500) : null;

  if (!Number.isFinite(count) || count < 1 || count > 100) {
    return jsonResponse(request, env, 400, { ok: false, error: 'INVALID_COUNT', message: 'count must be 1..100' });
  }
  if (!Number.isFinite(maxDevices) || maxDevices < 1 || maxDevices > 50) {
    return jsonResponse(request, env, 400, {
      ok: false,
      error: 'INVALID_MAX_DEVICES',
      message: 'maxDevices must be 1..50',
    });
  }

  let expiresAt = null;
  const rawExpiresAt = body.expiresAt ?? body.expires_at;
  const rawExpiresInDays = body.expiresInDays ?? body.expires_in_days;
  if (rawExpiresAt) {
    const parsed = Date.parse(String(rawExpiresAt));
    if (!Number.isFinite(parsed)) {
      return jsonResponse(request, env, 400, { ok: false, error: 'INVALID_EXPIRES_AT' });
    }
    expiresAt = new Date(parsed).toISOString();
  } else if (rawExpiresInDays !== undefined && rawExpiresInDays !== null && rawExpiresInDays !== '') {
    const days = Number.parseInt(String(rawExpiresInDays), 10);
    if (!Number.isFinite(days) || days < 1 || days > 3650) {
      return jsonResponse(request, env, 400, { ok: false, error: 'INVALID_EXPIRES_IN_DAYS' });
    }
    expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  }

  const createdAt = new Date().toISOString();
  const coupons = [];
  const usedCodes = new Set();

  for (let i = 0; i < count; i++) {
    let inserted = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = generateCouponCode(prefix);
      if (usedCodes.has(code)) continue;
      const id = crypto.randomUUID();
      try {
        await env.DB
          .prepare(
            `INSERT INTO activation_coupons (id, code, tier, max_devices, status, expires_at, notes, created_at)
             VALUES (?, ?, ?, ?, 'ACTIVE', ?, ?, ?)`,
          )
          .bind(id, code, tier, maxDevices, expiresAt, notes, createdAt)
          .run();
        usedCodes.add(code);
        inserted = {
          id,
          code,
          tier,
          maxDevices,
          status: 'ACTIVE',
          expiresAt,
          notes,
          createdAt,
        };
        break;
      } catch (err) {
        if (!String(err?.message || '').toUpperCase().includes('UNIQUE')) {
          throw err;
        }
      }
    }
    if (!inserted) {
      return jsonResponse(request, env, 500, { ok: false, error: 'COUPON_CODE_COLLISION' });
    }
    coupons.push(inserted);
  }

  return jsonResponse(request, env, 201, { ok: true, count: coupons.length, coupons });
}

async function handleRevokeCoupon(request, env) {
  const adminErr = await requireAdmin(request, env);
  if (adminErr) return adminErr;
  const dbErr = requireDb(request, env);
  if (dbErr) return dbErr;

  const body = await readJsonBody(request);
  if (body === null) {
    return jsonResponse(request, env, 400, { ok: false, error: 'INVALID_JSON' });
  }

  const couponId = String(body.couponId ?? body.id ?? '').trim();
  const code = normalizeCouponCode(body.code);
  const reason = body.reason ? String(body.reason).trim().slice(0, 300) : null;

  if (!couponId && !code) {
    return jsonResponse(request, env, 400, { ok: false, error: 'CODE_OR_ID_REQUIRED' });
  }

  const existing = couponId
    ? await env.DB.prepare('SELECT id, code, tier, max_devices, status, notes, redeemed_by_user_id FROM activation_coupons WHERE id = ?').bind(couponId).first()
    : await env.DB.prepare('SELECT id, code, tier, max_devices, status, notes, redeemed_by_user_id FROM activation_coupons WHERE code = ?').bind(code).first();

  if (!existing) {
    return jsonResponse(request, env, 404, { ok: false, error: 'COUPON_NOT_FOUND' });
  }

  const nowIso = new Date().toISOString();
  const nextNotes = reason
    ? existing.notes
      ? `${existing.notes} | REVOKED: ${reason}`
      : `REVOKED: ${reason}`
    : existing.notes;

  await env.DB
    .prepare(
      `UPDATE activation_coupons
       SET status = 'REVOKED', revoked_at = ?, notes = ?
       WHERE id = ?`,
    )
    .bind(nowIso, nextNotes ?? null, existing.id)
    .run();

  const revokedDevices = await env.DB
    .prepare(
      `UPDATE device_activations
       SET revoked_at = ?
       WHERE coupon_id = ? AND revoked_at IS NULL`,
    )
    .bind(nowIso, existing.id)
    .run();

  return jsonResponse(request, env, 200, {
    ok: true,
    coupon: {
      id: existing.id,
      code: existing.code,
      tier: existing.tier,
      maxDevices: existing.max_devices,
      status: 'REVOKED',
      revokedAt: nowIso,
      revokedDevices: Number(revokedDevices?.meta?.changes ?? 0),
    },
  });
}

async function handleRedeemCoupon(request, env) {
  const dbErr = requireDb(request, env);
  if (dbErr) return dbErr;

  const auth = await authenticateSession(request, env);
  if (auth.errorResponse) return auth.errorResponse;
  const { user } = auth;

  const body = await readJsonBody(request);
  if (body === null) {
    return jsonResponse(request, env, 400, { ok: false, error: 'INVALID_JSON' });
  }

  const code = normalizeCouponCode(body.code);
  const deviceFingerprint = String(body.deviceFingerprint ?? body.device_fingerprint ?? '').trim();
  const deviceName = body.deviceName ?? body.device_name
    ? String(body.deviceName ?? body.device_name).trim().slice(0, 120)
    : null;

  if (!code) {
    return jsonResponse(request, env, 400, { ok: false, error: 'COUPON_CODE_REQUIRED' });
  }
  if (deviceFingerprint.length < 4 || deviceFingerprint.length > 256) {
    return jsonResponse(request, env, 400, {
      ok: false,
      error: 'INVALID_DEVICE_FINGERPRINT',
      message: 'deviceFingerprint must be 4..256 characters',
    });
  }

  let coupon = await env.DB
    .prepare(
      `SELECT id, code, tier, max_devices, status, expires_at, redeemed_by_user_id, redeemed_at
       FROM activation_coupons WHERE code = ?`,
    )
    .bind(code)
    .first();

  if (!coupon) {
    return jsonResponse(request, env, 404, { ok: false, error: 'COUPON_NOT_FOUND' });
  }
  if (coupon.status !== 'ACTIVE') {
    return jsonResponse(request, env, 403, { ok: false, error: 'COUPON_REVOKED' });
  }

  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  if (isExpiredIso(coupon.expires_at, nowMs)) {
    return jsonResponse(request, env, 403, { ok: false, error: 'COUPON_EXPIRED' });
  }

  if (coupon.redeemed_by_user_id && coupon.redeemed_by_user_id !== user.id) {
    return jsonResponse(request, env, 409, { ok: false, error: 'COUPON_ALREADY_REDEEMED' });
  }

  // Atomically bind an unredeemed coupon to this user; re-check owner on race.
  if (!coupon.redeemed_by_user_id) {
    const bindRes = await env.DB
      .prepare(
        `UPDATE activation_coupons
         SET redeemed_by_user_id = ?, redeemed_at = ?
         WHERE id = ? AND redeemed_by_user_id IS NULL AND status = 'ACTIVE'`,
      )
      .bind(user.id, nowIso, coupon.id)
      .run();

    coupon = await env.DB
      .prepare(
        `SELECT id, code, tier, max_devices, status, expires_at, redeemed_by_user_id, redeemed_at
         FROM activation_coupons WHERE id = ?`,
      )
      .bind(coupon.id)
      .first();

    if (!coupon || coupon.status !== 'ACTIVE') {
      return jsonResponse(request, env, 403, { ok: false, error: 'COUPON_REVOKED' });
    }
    if (coupon.redeemed_by_user_id !== user.id) {
      return jsonResponse(request, env, 409, { ok: false, error: 'COUPON_ALREADY_REDEEMED' });
    }
    void bindRes;
  }

  const existingDevice = await env.DB
    .prepare(
      `SELECT id, revoked_at FROM device_activations
       WHERE coupon_id = ? AND device_fingerprint = ?`,
    )
    .bind(coupon.id, deviceFingerprint)
    .first();

  let activeDevicesCount;
  if (existingDevice && !existingDevice.revoked_at) {
    await env.DB
      .prepare(
        `UPDATE device_activations
         SET last_seen_at = ?, device_name = COALESCE(?, device_name)
         WHERE id = ?`,
      )
      .bind(nowIso, deviceName, existingDevice.id)
      .run();
    const countRow = await env.DB
      .prepare('SELECT COUNT(*) AS cnt FROM device_activations WHERE coupon_id = ? AND revoked_at IS NULL')
      .bind(coupon.id)
      .first();
    activeDevicesCount = Number(countRow?.cnt ?? 0);
  } else {
    const countRow = await env.DB
      .prepare('SELECT COUNT(*) AS cnt FROM device_activations WHERE coupon_id = ? AND revoked_at IS NULL')
      .bind(coupon.id)
      .first();
    const currentCount = Number(countRow?.cnt ?? 0);
    if (currentCount >= coupon.max_devices) {
      return jsonResponse(request, env, 403, {
        ok: false,
        error: 'MAX_DEVICES_REACHED',
        maxDevices: coupon.max_devices,
        activeDevices: currentCount,
      });
    }

    if (existingDevice) {
      await env.DB
        .prepare(
          `UPDATE device_activations
           SET revoked_at = NULL, user_id = ?, device_name = COALESCE(?, device_name), last_seen_at = ?
           WHERE id = ?`,
        )
        .bind(user.id, deviceName, nowIso, existingDevice.id)
        .run();
    } else {
      await env.DB
        .prepare(
          `INSERT INTO device_activations (id, coupon_id, user_id, device_fingerprint, device_name, activated_at, last_seen_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(crypto.randomUUID(), coupon.id, user.id, deviceFingerprint, deviceName, nowIso, nowIso)
        .run();
    }
    activeDevicesCount = currentCount + 1;
  }

  const entitlementDays = parseEntitlementDays(env);
  const nowSec = Math.floor(nowMs / 1000);
  let expSec = nowSec + entitlementDays * 24 * 60 * 60;
  if (coupon.expires_at) {
    const couponExpSec = Math.floor(Date.parse(coupon.expires_at) / 1000);
    if (Number.isFinite(couponExpSec)) {
      expSec = Math.min(expSec, couponExpSec);
    }
  }
  const expiresAtIso = new Date(expSec * 1000).toISOString();

  const entitlementToken = await signJwt(
    {
      sub: user.id,
      email: user.email,
      type: 'entitlement',
      couponId: coupon.id,
      code: coupon.code,
      tier: coupon.tier,
      deviceFingerprint,
      exp: expSec,
    },
    env.JWT_SECRET,
  );

  return jsonResponse(request, env, 200, {
    ok: true,
    entitlementToken,
    entitlement: {
      userId: user.id,
      couponId: coupon.id,
      code: coupon.code,
      tier: coupon.tier,
      deviceFingerprint,
      maxDevices: coupon.max_devices,
      activeDevices: activeDevicesCount,
      expiresAt: expiresAtIso,
      couponExpiresAt: coupon.expires_at ?? null,
    },
  });
}

async function handleVerifyEntitlement(request, env) {
  const dbErr = requireDb(request, env);
  if (dbErr) return dbErr;
  const secretErr = requireJwtSecret(request, env);
  if (secretErr) return secretErr;

  const body = await readJsonBody(request);
  if (body === null) {
    return jsonResponse(request, env, 400, { ok: false, valid: false, error: 'INVALID_JSON' });
  }

  const entitlementToken = String(body.entitlementToken ?? body.token ?? getBearerToken(request) ?? '').trim();
  const deviceFingerprint = String(body.deviceFingerprint ?? body.device_fingerprint ?? '').trim();

  if (!entitlementToken) {
    return jsonResponse(request, env, 401, { ok: false, valid: false, error: 'ENTITLEMENT_TOKEN_REQUIRED' });
  }

  let payload;
  try {
    payload = await verifyJwt(entitlementToken, env.JWT_SECRET);
  } catch (err) {
    const code = String(err?.message || '').toLowerCase().includes('expired')
      ? 'ENTITLEMENT_EXPIRED'
      : 'INVALID_ENTITLEMENT_TOKEN';
    return jsonResponse(request, env, 401, { ok: false, valid: false, error: code });
  }

  if (payload.type !== 'entitlement' || !payload.sub || !payload.couponId || !payload.deviceFingerprint) {
    return jsonResponse(request, env, 401, { ok: false, valid: false, error: 'INVALID_ENTITLEMENT_TOKEN' });
  }

  if (deviceFingerprint && deviceFingerprint !== payload.deviceFingerprint) {
    return jsonResponse(request, env, 403, { ok: false, valid: false, error: 'DEVICE_MISMATCH' });
  }

  const coupon = await env.DB
    .prepare(
      `SELECT id, code, tier, max_devices, status, expires_at, redeemed_by_user_id
       FROM activation_coupons WHERE id = ?`,
    )
    .bind(payload.couponId)
    .first();

  if (!coupon) {
    return jsonResponse(request, env, 403, { ok: false, valid: false, error: 'COUPON_NOT_FOUND' });
  }
  if (coupon.status !== 'ACTIVE') {
    return jsonResponse(request, env, 403, { ok: false, valid: false, error: 'COUPON_REVOKED' });
  }
  if (isExpiredIso(coupon.expires_at)) {
    return jsonResponse(request, env, 403, { ok: false, valid: false, error: 'COUPON_EXPIRED' });
  }
  if (coupon.redeemed_by_user_id !== payload.sub) {
    return jsonResponse(request, env, 403, { ok: false, valid: false, error: 'COUPON_OWNER_MISMATCH' });
  }

  const device = await env.DB
    .prepare(
      `SELECT id, revoked_at FROM device_activations
       WHERE coupon_id = ? AND device_fingerprint = ?`,
    )
    .bind(coupon.id, payload.deviceFingerprint)
    .first();

  if (!device || device.revoked_at) {
    return jsonResponse(request, env, 403, { ok: false, valid: false, error: 'DEVICE_REVOKED' });
  }

  const nowIso = new Date().toISOString();
  await env.DB
    .prepare('UPDATE device_activations SET last_seen_at = ? WHERE id = ?')
    .bind(nowIso, device.id)
    .run();

  return jsonResponse(request, env, 200, {
    ok: true,
    valid: true,
    entitlement: {
      userId: payload.sub,
      couponId: coupon.id,
      code: coupon.code,
      tier: coupon.tier,
      maxDevices: coupon.max_devices,
      deviceFingerprint: payload.deviceFingerprint,
      expiresAt: new Date(payload.exp * 1000).toISOString(),
      couponExpiresAt: coupon.expires_at ?? null,
    },
  });
}

/**
 * Main HTTP router for Cloudflare Workers (injectable `deps` for unit testing).
 */
export async function handleRequest(request, env = {}, deps = {}) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: buildCorsHeaders(request, env) });
  }

  const url = new URL(request.url);
  const path = url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : url.pathname;

  try {
    if (request.method === 'GET' && path === '/health') {
      return await handleHealth(request, env);
    }
    if (request.method === 'POST' && path === '/auth/google') {
      return await handleAuthGoogle(request, env, deps);
    }
    if (request.method === 'POST' && path === '/admin/coupons/generate') {
      return await handleGenerateCoupons(request, env);
    }
    if (request.method === 'POST' && path === '/admin/coupons/revoke') {
      return await handleRevokeCoupon(request, env);
    }
    if (request.method === 'POST' && path === '/coupons/redeem') {
      return await handleRedeemCoupon(request, env);
    }
    if (request.method === 'POST' && path === '/entitlement/verify') {
      return await handleVerifyEntitlement(request, env);
    }

    return jsonResponse(request, env, 404, { ok: false, error: 'NOT_FOUND' });
  } catch (err) {
    console.error('[tracex-auth-worker] unhandled error:', err);
    return jsonResponse(request, env, 500, { ok: false, error: 'INTERNAL_ERROR' });
  }
}

export default {
  fetch(request, env) {
    return handleRequest(request, env);
  },
};
