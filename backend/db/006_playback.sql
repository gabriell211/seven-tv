BEGIN;
CREATE TABLE IF NOT EXISTS seven_tv_media (
 catalog_id uuid PRIMARY KEY REFERENCES seven_tv_catalog(id) ON DELETE CASCADE,
 duration_seconds integer NOT NULL CHECK(duration_seconds BETWEEN 1 AND 86400),
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS seven_tv_watch_progress (
 account_id uuid NOT NULL REFERENCES seven_tv_accounts(id) ON DELETE CASCADE,
 catalog_id uuid NOT NULL REFERENCES seven_tv_catalog(id) ON DELETE CASCADE,
 position_seconds integer NOT NULL CHECK(position_seconds BETWEEN 0 AND 86400),
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,catalog_id)
);
CREATE INDEX IF NOT EXISTS seven_tv_progress_recent_idx ON seven_tv_watch_progress(account_id,updated_at DESC);
COMMIT;
