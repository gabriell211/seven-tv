BEGIN;
CREATE TABLE seven_tv_provider_metadata (
 account_id uuid NOT NULL REFERENCES seven_tv_provider_accounts(id) ON DELETE CASCADE,
 item_key text NOT NULL CHECK(length(item_key)<=700),
 payload jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,item_key)
);
COMMIT;
