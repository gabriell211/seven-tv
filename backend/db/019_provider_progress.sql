BEGIN;
CREATE TABLE seven_tv_provider_progress (
 account_id uuid NOT NULL REFERENCES seven_tv_provider_accounts(id) ON DELETE CASCADE,
 item_id uuid NOT NULL,
 position_seconds double precision NOT NULL CHECK(position_seconds>=0),
 duration_seconds double precision NOT NULL CHECK(duration_seconds>0),
 completed boolean NOT NULL DEFAULT false,
 updated_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(account_id,item_id)
);
CREATE INDEX seven_tv_provider_continue ON seven_tv_provider_progress(account_id,updated_at DESC) WHERE NOT completed;
COMMIT;
