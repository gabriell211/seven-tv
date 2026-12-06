BEGIN;
CREATE TABLE IF NOT EXISTS seven_tv_sigma_memberships (
 account_id uuid PRIMARY KEY REFERENCES seven_tv_accounts(id),
 sigma_customer_id text NOT NULL UNIQUE,
 sigma_username text NOT NULL UNIQUE,
 server_id text NOT NULL,
 package_id text NOT NULL,
 expires_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE seven_tv_provisioning_queue ADD COLUMN IF NOT EXISTS claimed_at timestamptz;
ALTER TABLE seven_tv_provisioning_queue ADD COLUMN IF NOT EXISTS review_reason text;
ALTER TABLE seven_tv_provisioning_queue ADD COLUMN IF NOT EXISTS completed_at timestamptz;
CREATE INDEX IF NOT EXISTS seven_tv_queue_pending_idx ON seven_tv_provisioning_queue(created_at,order_id) WHERE state='pending';
COMMIT;
