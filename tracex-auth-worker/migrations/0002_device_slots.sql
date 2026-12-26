-- TraceX Litar Broad D1 Migration 0002: Per-account 1 Desktop + 1 Mobile device slots
-- Pure SQL only (no PRAGMA statements, compatible with Cloudflare D1 Console & wrangler --remote).

ALTER TABLE device_activations ADD COLUMN device_id TEXT;
ALTER TABLE device_activations ADD COLUMN device_type TEXT NOT NULL DEFAULT 'desktop' CHECK (device_type IN ('desktop', 'mobile'));
ALTER TABLE device_activations ADD COLUMN device_label TEXT;
ALTER TABLE device_activations ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1));

UPDATE device_activations
SET device_id = COALESCE(device_id, device_fingerprint),
    device_label = COALESCE(device_label, device_name),
    is_active = CASE WHEN revoked_at IS NULL THEN 1 ELSE 0 END;

CREATE INDEX IF NOT EXISTS idx_device_activations_user_slot ON device_activations(user_id, device_type, is_active);
CREATE INDEX IF NOT EXISTS idx_device_activations_user_device ON device_activations(user_id, device_id);
