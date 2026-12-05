-- ScoreVault core schema — phase 1 (backend-core worker, 2026-12-04).
-- Applied as OWNER (neondb_owner) via Neon MCP run_sql; ownership is then
-- transferred to scorevault_app (see bottom of this file).
--
-- MONEY CONVENTION (locked, whole backend): numeric(12,2) in MAJOR units —
-- cedis (GHS) and naira (NGN). The frontend sends and displays amounts in
-- cedis/naira everywhere (CediLink/DuoSend init amounts are cedis, stake is
-- cedis, wallet balance is cedis). NEVER store pesewas/kobo here; any future
-- gateway that speaks minor units must convert at its boundary.
-- All money columns are numeric(12,2); JS numbers round-trip via the Neon
-- driver as strings for numeric — db.js normalises them to Number.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ---------------------------------------------------------------- users
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  password_hash text NOT NULL,
  first_name text NOT NULL DEFAULT '',
  last_name text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  country text NOT NULL DEFAULT 'GH',
  role text NOT NULL DEFAULT 'USER'
    CHECK (role IN ('USER','ADMIN','SUPER_ADMIN','SITE_OWNER')),
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE','SUSPENDED','BANNED')),
  referral_code text NOT NULL,
  referred_by uuid REFERENCES users(id),
  commission_rate numeric(5,2),           -- per-admin override %; NULL = site default
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_lower_idx ON users (lower(email));
CREATE UNIQUE INDEX IF NOT EXISTS users_referral_code_idx ON users (referral_code);
CREATE INDEX IF NOT EXISTS users_referred_by_idx ON users (referred_by);
CREATE INDEX IF NOT EXISTS users_role_idx ON users (role);

-- ------------------------------------------------------------- sessions
-- Opaque tokens: only the sha256 hash is stored. 30-day expiry.
CREATE TABLE IF NOT EXISTS sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id);
CREATE INDEX IF NOT EXISTS sessions_expires_idx ON sessions (expires_at);

-- ------------------------------------------------------------------ otps
-- 6-digit codes, sha256-hashed. purpose: 'register' | 'password_reset'.
-- Rate-limiting is enforced in code (max 5 sends / phone / hour, max 5
-- attempts per code); the table only stores the facts.
CREATE TABLE IF NOT EXISTS otps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  target text NOT NULL,                    -- phone (digits) or email
  code_hash text NOT NULL,
  purpose text NOT NULL DEFAULT 'register',
  expires_at timestamptz NOT NULL,
  attempts int NOT NULL DEFAULT 0,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS otps_target_idx ON otps (target, purpose, created_at DESC);

-- --------------------------------------------------------------- wallets
-- One wallet per user. currency follows the user's country (GHS unless NG).
-- balance is the playable balance; bonus_balance is promo credit.
-- CHECK (balance >= 0) is the last line of defence — wallet.js also locks
-- the row (SELECT ... FOR UPDATE) and refuses to go negative.
CREATE TABLE IF NOT EXISTS wallets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  currency text NOT NULL DEFAULT 'GHS',
  balance numeric(12,2) NOT NULL DEFAULT 0 CHECK (balance >= 0),
  bonus_balance numeric(12,2) NOT NULL DEFAULT 0 CHECK (bonus_balance >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------- transactions
-- Append-only ledger. Every wallet movement writes exactly one row here.
-- kind values seen by the frontend: DEPOSIT, ADMIN_CREDIT, ADJUSTMENT,
-- WITHDRAW, BET_WIN (plus BET_PLACE, BET_LOSS, CASHOUT, COMMISSION, GAME_*).
-- amount is SIGNED: positive = credit, negative = debit.
CREATE TABLE IF NOT EXISTS transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL,
  amount numeric(12,2) NOT NULL,
  currency text NOT NULL DEFAULT 'GHS',
  ref text,
  status text NOT NULL DEFAULT 'COMPLETED'
    CHECK (status IN ('PENDING','COMPLETED','FAILED','REVERSED')),
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transactions_user_idx ON transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS transactions_kind_idx ON transactions (kind);

-- -------------------------------------------------------------- deposits
-- Manual deposits sit PENDING until a super-admin approves/rejects them
-- (admin queue endpoints belong to the later worker). Nothing is credited
-- on submit. method: manual_momo | manual_bank | binance | simple.
CREATE TABLE IF NOT EXISTS deposits (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method text NOT NULL
    CHECK (method IN ('manual_momo','manual_bank','binance','simple')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  expected_credit numeric(12,2),
  currency text NOT NULL DEFAULT 'GHS',
  network text,                            -- MTN | Telecel | AirtelTigo (MoMo)
  sender_name text,
  reference text NOT NULL,                 -- MoMo transactionId / bank transfer ref
  receipt_url text,
  user_note text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  reviewed_by uuid REFERENCES users(id),
  admin_note text,
  credited_amount numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS deposits_user_idx ON deposits (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS deposits_status_idx ON deposits (status, created_at DESC);
CREATE INDEX IF NOT EXISTS deposits_method_idx ON deposits (method, status);

-- ------------------------------------------------------------ withdrawals
-- A withdrawal request does NOT move money. Balance is checked at request
-- time; the debit happens at settle time (later worker, via wallet.js
-- debitWallet inside the approve/settle transaction).
CREATE TABLE IF NOT EXISTS withdrawals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'GHS',
  method text NOT NULL DEFAULT 'momo',
  account_number text,                     -- MoMo number (== phone for GH)
  account_name text,
  network text,                            -- MTN | Telecel | AirtelTigo
  phone text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','APPROVED','REJECTED','SETTLED','FAILED')),
  reviewed_by uuid REFERENCES users(id),
  admin_note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS withdrawals_user_idx ON withdrawals (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS withdrawals_status_idx ON withdrawals (status, created_at DESC);

-- ------------------------------------------------------------- referrals
-- One row per (referrer, referred) pair. referred_by on users is the
-- denormalised link; this table is the auditable record.
CREATE TABLE IF NOT EXISTS referrals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  referrer_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  referred_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (referrer_id, referred_id),
  UNIQUE (referred_id)
);
CREATE INDEX IF NOT EXISTS referrals_referrer_idx ON referrals (referrer_id, created_at DESC);

-- ------------------------------------------------------------ commissions
-- Earned by an admin/super-admin when a referred user deposits.
-- status PENDING until paid out (payout flow belongs to the later worker).
CREATE TABLE IF NOT EXISTS commissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE, -- earner
  source_deposit_id uuid REFERENCES deposits(id),
  referred_user_id uuid REFERENCES users(id),
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'GHS',
  rate numeric(5,2),
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','PAID','REVERSED')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS commissions_user_idx ON commissions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS commissions_status_idx ON commissions (status);

-- -------------------------------------------------------------- settings
-- Key/value store. value is JSON so numbers, strings, bools and objects
-- all fit. Read via getSetting() in db.js (with a code-side default).
-- Keys seeded below are the live defaults the frontend expects.
CREATE TABLE IF NOT EXISTS settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------------- audit_log
CREATE TABLE IF NOT EXISTS audit_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES users(id),
  action text NOT NULL,
  target text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_actor_idx ON audit_log (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_log_action_idx ON audit_log (action, created_at DESC);

-- ------------------------------------------------------- seed settings
-- Limits mirror the frontend's own fallbacks (app261.js LIMITS + effDepMin):
-- GH min deposit 50 / NG 10000, GH min stake 150 / NG 15000,
-- GH min withdrawal 2000 / NG 200000.
-- Gateways: MANUAL only. ALL automated gateways OFF — no keys exist.
-- gh_manual_momo / ng_manual_bank are NULL until Prince supplies the
-- MoMo merchant details / bank details (super-admin gateway page, later
-- worker, or direct SQL). The frontend hides the manual card when unset.
INSERT INTO settings (key, value) VALUES
  ('deposits_enabled', 'true'::jsonb),
  ('gh_gateway', '"MANUAL"'::jsonb),
  ('ng_gateway', '"MANUAL"'::jsonb),
  ('withdrawal_gate', '"THREE_TIME"'::jsonb),
  ('limits', '{"ghMinDeposit":50,"ngMinDeposit":10000,"ghMinStake":150,"ngMinStake":15000,"ghMinWithdrawal":2000,"ngMinWithdrawal":200000}'::jsonb),
  ('gh_manual_momo', 'null'::jsonb),
  ('ng_manual_bank', 'null'::jsonb),
  ('commission_rate_default', '60'::jsonb),
  ('otp', '{"expiryMinutes":10,"maxAttempts":5,"maxSendsPerHour":5}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------- ownership transfer (pattern)
-- The app role must OWN the tables: the engine runs DDL-ish operations at
-- runtime and grants alone cannot confer ALTER. Run AFTER the tables exist.
GRANT scorevault_app TO neondb_owner;
GRANT CREATE ON SCHEMA public TO scorevault_app;
DO $$
DECLARE r record;
BEGIN
  FOR r IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO scorevault_app', r.tablename);
  END LOOP;
  FOR r IN SELECT sequence_name FROM information_schema.sequences WHERE sequence_schema = 'public' LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO scorevault_app', r.sequence_name);
  END LOOP;
END $$;
