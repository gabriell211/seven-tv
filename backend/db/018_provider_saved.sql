BEGIN;
CREATE TABLE seven_tv_provider_saved (
 account_id uuid NOT NULL REFERENCES seven_tv_provider_accounts(id) ON DELETE CASCADE,
 collection text NOT NULL CHECK(collection IN ('favorites','watchlist')),
 item_id uuid NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,collection,item_id)
);
COMMIT;
