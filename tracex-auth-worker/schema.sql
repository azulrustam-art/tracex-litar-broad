-- TraceX Litar Broad Community Auth & Coupon Licensing Schema (Cloudflare D1)
-- Pure DDL only (no PRAGMA statements, as D1 remote migrations reject PRAGMA).

CREATE TABLE IF NOT EXISTS users (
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

CREATE TABLE IF NOT EXISTS activation_coupons (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  code_hash TEXT,
  code_preview TEXT,
  tier TEXT NOT NULL DEFAULT 'PRO',
  max_devices INTEGER NOT NULL DEFAULT 2 CHECK (max_devices >= 1),
  entitlement_days INTEGER NOT NULL DEFAULT 14 CHECK (entitlement_days >= 1 AND entitlement_days <= 365),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED')),
  expires_at TEXT,
  redeemed_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  redeemed_at TEXT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  revoked_at TEXT
);

CREATE TABLE IF NOT EXISTS device_activations (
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

CREATE INDEX IF NOT EXISTS idx_users_google_sub ON users(google_sub);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_coupons_code ON activation_coupons(code);
CREATE UNIQUE INDEX IF NOT EXISTS idx_coupons_code_hash ON activation_coupons(code_hash);
CREATE INDEX IF NOT EXISTS idx_coupons_status_created ON activation_coupons(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_coupons_redeemed_by ON activation_coupons(redeemed_by_user_id);
CREATE INDEX IF NOT EXISTS idx_device_activations_coupon ON device_activations(coupon_id);
CREATE INDEX IF NOT EXISTS idx_device_activations_user ON device_activations(user_id);
CREATE INDEX IF NOT EXISTS idx_device_activations_user_slot ON device_activations(user_id, device_type, is_active);
CREATE INDEX IF NOT EXISTS idx_device_activations_user_device ON device_activations(user_id, device_id);
