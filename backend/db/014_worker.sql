BEGIN;
ALTER TABLE seven_tv_sigma_memberships ADD COLUMN IF NOT EXISTS sync_attempted_at timestamptz;
CREATE TABLE IF NOT EXISTS seven_tv_worker_health (
 id integer PRIMARY KEY CHECK(id=1),
 worker_id uuid NOT NULL,
 checked_at timestamptz NOT NULL DEFAULT now(),
 ready boolean NOT NULL DEFAULT false
);
COMMIT;
