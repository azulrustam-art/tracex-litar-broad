-- TraceX Litar Broad D1 Migration 0003: SHA-256 coupon hashes, masked previews, and per-coupon entitlement_days
-- Pure SQL only (no PRAGMA statements, compatible with Cloudflare D1 Console & wrangler --remote).

ALTER TABLE activation_coupons ADD COLUMN code_hash TEXT;
ALTER TABLE activation_coupons ADD COLUMN code_preview TEXT;
ALTER TABLE activation_coupons ADD COLUMN entitlement_days INTEGER NOT NULL DEFAULT 14 CHECK (entitlement_days >= 1 AND entitlement_days <= 365);

CREATE UNIQUE INDEX IF NOT EXISTS idx_coupons_code_hash ON activation_coupons(code_hash);
CREATE INDEX IF NOT EXISTS idx_coupons_status_created ON activation_coupons(status, created_at DESC);
