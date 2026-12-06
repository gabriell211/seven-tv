BEGIN;
CREATE TABLE IF NOT EXISTS seven_tv_admins (
 account_id uuid PRIMARY KEY REFERENCES seven_tv_accounts(id) ON DELETE CASCADE,
 granted_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
