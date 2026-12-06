BEGIN;
ALTER TABLE seven_tv_sessions ADD COLUMN session_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE seven_tv_sessions ADD CONSTRAINT seven_tv_sessions_public_id_unique UNIQUE(session_id);
ALTER TABLE seven_tv_sessions ADD COLUMN device_kind text NOT NULL DEFAULT 'unknown' CHECK(device_kind IN ('android-tv','android','fire-tv','roku','samsung-tv','lg-tv','windows','macos','linux','other','unknown'));
CREATE INDEX seven_tv_sessions_account_expiry_idx ON seven_tv_sessions(account_id,expires_at DESC,session_id);
COMMIT;
