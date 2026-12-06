BEGIN;
CREATE TABLE IF NOT EXISTS seven_tv_seasons (
 id uuid PRIMARY KEY,
 series_id uuid NOT NULL REFERENCES seven_tv_catalog(id) ON DELETE CASCADE,
 number integer NOT NULL CHECK(number BETWEEN 1 AND 999),
 title text NOT NULL DEFAULT '' CHECK(length(title)<=200),
 UNIQUE(series_id,number)
);
CREATE TABLE IF NOT EXISTS seven_tv_episodes (
 catalog_id uuid PRIMARY KEY REFERENCES seven_tv_catalog(id) ON DELETE CASCADE,
 season_id uuid NOT NULL REFERENCES seven_tv_seasons(id) ON DELETE CASCADE,
 number integer NOT NULL CHECK(number BETWEEN 1 AND 9999),
 UNIQUE(season_id,number)
);
CREATE TABLE IF NOT EXISTS seven_tv_favorites (
 account_id uuid NOT NULL REFERENCES seven_tv_accounts(id) ON DELETE CASCADE,
 catalog_id uuid NOT NULL REFERENCES seven_tv_catalog(id) ON DELETE CASCADE,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,catalog_id)
);
CREATE INDEX IF NOT EXISTS seven_tv_favorites_recent_idx ON seven_tv_favorites(account_id,created_at DESC);
COMMIT;
