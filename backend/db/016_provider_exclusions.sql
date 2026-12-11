BEGIN;
CREATE TABLE seven_tv_provider_exclusions (
 account_id uuid NOT NULL REFERENCES seven_tv_provider_accounts(id) ON DELETE CASCADE,
 item_id uuid NOT NULL,
 status integer NOT NULL CHECK(status=403),
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,item_id)
);
COMMIT;
