BEGIN;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE TABLE seven_tv_provider_accounts (
 id uuid PRIMARY KEY,
 credentials_cipher text NOT NULL,
 credential_version text NOT NULL,
 generation uuid,
 state text NOT NULL DEFAULT 'loading' CHECK(state IN ('loading','ready','error')),
 item_count integer NOT NULL DEFAULT 0,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE seven_tv_provider_sessions (
 token_hash text PRIMARY KEY,
 account_id uuid NOT NULL REFERENCES seven_tv_provider_accounts(id) ON DELETE CASCADE,
 credential_version text NOT NULL,
 expires_at timestamptz NOT NULL
);
CREATE INDEX seven_tv_provider_session_expiry ON seven_tv_provider_sessions(expires_at);
CREATE TABLE seven_tv_provider_items (
 account_id uuid NOT NULL REFERENCES seven_tv_provider_accounts(id) ON DELETE CASCADE,
 generation uuid NOT NULL,
 id uuid NOT NULL,
 title text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('live','movies','series')),
 category text NOT NULL,
 search text NOT NULL,
 extension text NOT NULL,
 series_title text,
 season integer,
 episode integer,
 url_cipher text NOT NULL,
 PRIMARY KEY(account_id,generation,id)
);
CREATE INDEX seven_tv_provider_browse ON seven_tv_provider_items(account_id,generation,kind,title,id);
CREATE INDEX seven_tv_provider_groups ON seven_tv_provider_items(account_id,generation,category);
CREATE INDEX seven_tv_provider_series ON seven_tv_provider_items(account_id,generation,series_title,season,episode,id) WHERE series_title IS NOT NULL;
CREATE INDEX seven_tv_provider_search ON seven_tv_provider_items USING gin(search gin_trgm_ops);
COMMIT;
