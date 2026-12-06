BEGIN;
CREATE TABLE IF NOT EXISTS seven_tv_accounts (
  id uuid PRIMARY KEY,
  username text NOT NULL UNIQUE CHECK (username ~ '^[a-z0-9_.-]{3,32}$'),
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS seven_tv_orders (
  id text PRIMARY KEY CHECK (id ~ '^seventv_[a-f0-9]{32}$'),
  account_id uuid NOT NULL REFERENCES seven_tv_accounts(id),
  plan text NOT NULL CHECK (plan IN ('monthly','semiannual','annual')),
  amount integer NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','paid')),
  transaction_id text UNIQUE,
  invoice_slug text,
  paid_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((plan='monthly' AND amount=2500) OR (plan='semiannual' AND amount=13000) OR (plan='annual' AND amount=24000)),
  CHECK ((status='pending' AND transaction_id IS NULL AND invoice_slug IS NULL AND paid_at IS NULL)
      OR (status='paid' AND transaction_id IS NOT NULL AND invoice_slug IS NOT NULL AND paid_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS seven_tv_orders_account_idx ON seven_tv_orders(account_id,created_at DESC);
CREATE TABLE IF NOT EXISTS seven_tv_provisioning_queue (
  order_id text PRIMARY KEY REFERENCES seven_tv_orders(id),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','processing','completed','review')),
  created_at timestamptz NOT NULL DEFAULT now()
);
COMMIT;
