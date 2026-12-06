BEGIN;
CREATE TABLE IF NOT EXISTS seven_tv_sessions (
  token_hash text PRIMARY KEY CHECK (token_hash ~ '^[a-f0-9]{64}$'),
  account_id uuid NOT NULL REFERENCES seven_tv_accounts(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seven_tv_sessions_exp_idx ON seven_tv_sessions(expires_at);
CREATE INDEX IF NOT EXISTS seven_tv_sessions_account_idx ON seven_tv_sessions(account_id);
COMMIT;
