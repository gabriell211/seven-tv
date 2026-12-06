BEGIN;
CREATE TABLE seven_tv_pairing (
 secret_hash text PRIMARY KEY CHECK(secret_hash ~ '^[a-f0-9]{64}$'),
 code text NOT NULL UNIQUE CHECK(code ~ '^[A-F0-9]{10}$'),
 expires_at timestamptz NOT NULL DEFAULT now()+interval '10 minutes',
 account_id uuid,
 profile_id uuid,
 CHECK((account_id IS NULL)=(profile_id IS NULL)),
 FOREIGN KEY(account_id,profile_id) REFERENCES seven_tv_profiles(account_id,id) ON DELETE CASCADE
);
CREATE INDEX seven_tv_pairing_expiry ON seven_tv_pairing(expires_at);
COMMIT;
