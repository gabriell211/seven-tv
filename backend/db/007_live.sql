BEGIN;
CREATE TABLE IF NOT EXISTS seven_tv_live_channels (
 catalog_id uuid PRIMARY KEY REFERENCES seven_tv_catalog(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS seven_tv_programmes (
 id uuid PRIMARY KEY,
 catalog_id uuid NOT NULL REFERENCES seven_tv_live_channels(catalog_id) ON DELETE CASCADE,
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=3000),
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL CHECK(ends_at>starts_at)
);
CREATE INDEX IF NOT EXISTS seven_tv_programmes_channel_time_idx ON seven_tv_programmes(catalog_id,starts_at,ends_at);
COMMIT;
