BEGIN;
ALTER TABLE seven_tv_catalog ADD COLUMN IF NOT EXISTS age_rating smallint CHECK(age_rating IN (0,10,12,14,16,18));
CREATE TABLE IF NOT EXISTS seven_tv_parental_settings (
 account_id uuid PRIMARY KEY REFERENCES seven_tv_accounts(id) ON DELETE CASCADE,
 max_age smallint NOT NULL CHECK(max_age IN (0,10,12,14,16,18)),
 enabled boolean NOT NULL DEFAULT true,
 pin_hash text NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
