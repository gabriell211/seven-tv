BEGIN;
ALTER TABLE seven_tv_sigma_memberships ADD COLUMN IF NOT EXISTS remote_status text NOT NULL DEFAULT 'UNKNOWN' CHECK(remote_status IN ('UNKNOWN','ACTIVE','INACTIVE','EXPIRED'));
ALTER TABLE seven_tv_sigma_memberships ADD COLUMN IF NOT EXISTS verified_at timestamptz;
CREATE INDEX IF NOT EXISTS seven_tv_memberships_sync_idx ON seven_tv_sigma_memberships(verified_at NULLS FIRST,account_id);
CREATE TABLE IF NOT EXISTS seven_tv_catalog (
 id uuid PRIMARY KEY,
 kind text NOT NULL CHECK(kind IN ('live','movies','series')),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 200),
 description text NOT NULL DEFAULT '' CHECK(length(description)<=3000),
 category text NOT NULL DEFAULT '' CHECK(length(category)<=100),
 published boolean NOT NULL DEFAULT false,
 rights_reference text NOT NULL CHECK(length(trim(rights_reference))>0),
 rights_from timestamptz NOT NULL,
 rights_until timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(rights_until>rights_from)
);
CREATE INDEX IF NOT EXISTS seven_tv_catalog_kind_idx ON seven_tv_catalog(kind,title,id) WHERE published;
COMMIT;
