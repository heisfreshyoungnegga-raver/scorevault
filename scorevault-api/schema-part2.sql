-- ScoreVault schema part 2 — phase 2 (bets/admin/casino worker, 2026-12-04).
-- Applied as OWNER (neondb_owner) via Neon MCP run_sql_transaction;
-- ownership is then transferred to scorevault_app (bottom of file).
-- MONEY: numeric(12,2) in MAJOR units (cedis GHS / naira NGN), as in
-- schema-core.sql. The Neon HTTP driver returns numeric as strings;
-- db.js num() normalises them.
--
-- Tables added here (core already has users, sessions, otps, wallets,
-- transactions, deposits, withdrawals, referrals, commissions, settings,
-- audit_log). commission_payouts is NEW (core has only `commissions`,
-- the per-deposit earnings rows) — no table is duplicated.

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ------------------------------------------------------------------ bets
-- One row per placed bet. status OPEN until settled. booking_code is the
-- VERIFICATION code only (inventory §7.1): the redeemable code users
-- share lives in booking_codes. win_seen drives GET /api/bets/unseen-wins.
CREATE TABLE IF NOT EXISTS bets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  stake numeric(12,2) NOT NULL CHECK (stake > 0),
  currency text NOT NULL DEFAULT 'GHS',
  total_odds numeric(10,2) NOT NULL CHECK (total_odds > 0),
  potential_win numeric(12,2) NOT NULL CHECK (potential_win >= 0),
  status text NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN','WON','LOST','VOID','CASHED_OUT')),
  booking_code text NOT NULL,
  cashout_payout numeric(12,2),
  win_seen boolean NOT NULL DEFAULT false,
  placed_at timestamptz NOT NULL DEFAULT now(),
  settled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bets_user_idx ON bets (user_id, placed_at DESC);
CREATE INDEX IF NOT EXISTS bets_status_idx ON bets (status, placed_at DESC);
CREATE INDEX IF NOT EXISTS bets_booking_code_idx ON bets (booking_code);

-- -------------------------------------------------------- bet_selections
-- One row per leg. submitted_odds is the odds snapshot locked at
-- placement (2dp string in the request, stored numeric). status is per
-- leg; result is derived from status for the frontend (result = status).
-- fixture_id is the match id as the frontend knows it: 'espn-<n>' or a
-- Render UUID (admin matches use the admin_matches uuid).
CREATE TABLE IF NOT EXISTS bet_selections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bet_id uuid NOT NULL REFERENCES bets(id) ON DELETE CASCADE,
  fixture_id text NOT NULL,
  market text NOT NULL DEFAULT '1X2',
  selection text NOT NULL,
  submitted_odds numeric(10,2) NOT NULL CHECK (submitted_odds > 0),
  status text NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN','WON','LOST','VOID')),
  home_team text NOT NULL DEFAULT '',
  away_team text NOT NULL DEFAULT '',
  league text NOT NULL DEFAULT '',
  kickoff_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS bet_selections_bet_idx ON bet_selections (bet_id);
CREATE INDEX IF NOT EXISTS bet_selections_fixture_idx ON bet_selections (fixture_id, status);

-- --------------------------------------------------------- booking_codes
-- Redeemable codes (inventory §1.8). The bet's own bookingCode is NOT
-- redeemable — redeem only knows this table. status flips ACTIVE ->
-- REDEEMED on the first redeem (one redemption per code, inventory
-- §7.2); EXPIRED is set lazily on read when past expires_at.
CREATE TABLE IF NOT EXISTS booking_codes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  label text NOT NULL DEFAULT '',
  kind text,                                -- admin tool market label
  currency text NOT NULL DEFAULT 'GHS',
  stake numeric(12,2) NOT NULL DEFAULT 10 CHECK (stake >= 0),
  selections jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE','REDEEMED','EXPIRED')),
  expires_at timestamptz,
  redeemed_at timestamptz,
  redeemed_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS booking_codes_status_idx ON booking_codes (status, created_at DESC);
CREATE INDEX IF NOT EXISTS booking_codes_user_idx ON booking_codes (user_id, created_at DESC);

-- ---------------------------------------------------------- admin_matches
-- Admin-created matches (inventory §1.9). These are STORED here only.
-- The PUBLIC /api/public/admin-matches/* endpoint stays EMPTY per
-- Prince's order (fixtures stripped 2026-12-04) — do not wire this
-- table into that endpoint. final_score_* is the planned result for
-- /auto matches (Random/Create tools); score_* is the live/final
-- score set by the SA. NO odds are generated server-side for these
-- matches (inventory §10 Q1, open): the create calls send no odds and
-- there is no defined odds model — flagged in backend-progress.md.
CREATE TABLE IF NOT EXISTS admin_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  league text NOT NULL DEFAULT '',
  home_team text NOT NULL,
  away_team text NOT NULL,
  sport text NOT NULL DEFAULT 'football',
  kickoff_at timestamptz NOT NULL,
  featured boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'UPCOMING'
    CHECK (status IN ('UPCOMING','LIVE','FINISHED','CANCELLED','POSTPONED')),
  score_home int,
  score_away int,
  minute_played int,
  final_score_home int,
  final_score_away int,
  settled_at timestamptz,             -- set when bets on this match are settled (settleAdminMatch)
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS admin_matches_status_idx ON admin_matches (status, kickoff_at);

-- -------------------------------------------------------- casino_sessions
-- One row per casino round/session. state is the game state (bomb
-- positions for mines, round id + crash point is NOT stored here for
-- crash — the shared round lives in aviator_rounds; the session only
-- references it). status ACTIVE until cashed out / lost / completed.
CREATE TABLE IF NOT EXISTS casino_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game text NOT NULL CHECK (game IN ('crash','mines','bottle')),
  state jsonb NOT NULL DEFAULT '{}'::jsonb,
  stake numeric(12,2) NOT NULL CHECK (stake >= 0),
  status text NOT NULL DEFAULT 'ACTIVE'
    CHECK (status IN ('ACTIVE','CASHED_OUT','LOST','COMPLETED')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS casino_sessions_user_idx ON casino_sessions (user_id, game, created_at DESC);

-- --------------------------------------------------------- aviator_rounds
-- SHARED Car Crash (Aviator) rounds. The frontend polls
-- GET /api/games/aviator/current (1s) and every client follows the same
-- round: WAITING 6s -> RUNNING (multiplier grows) -> CRASHED at
-- crash_point. State is a pure function of started_at + crash_point +
-- now (see api/_lib/casino.js), so it is safe across stateless Vercel
-- invocations. crash_point is NEVER sent to clients before CRASHED.
CREATE TABLE IF NOT EXISTS aviator_rounds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hash text NOT NULL UNIQUE,
  crash_point numeric(10,2) NOT NULL CHECK (crash_point >= 1),
  started_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS aviator_rounds_started_idx ON aviator_rounds (started_at DESC);

-- --------------------------------------------------------------- messages
-- Owner <-> super-admin messaging. A root message (parent_id NULL) is
-- broadcast by the SITE_OWNER to all super-admins (recipient_id NULL)
-- or addressed to one SA (recipient_id set). Replies are children
-- (parent_id = root id). sender_id is the author; user_id/admin_id
-- keep the task-spec columns: user_id = the SA the message concerns,
-- admin_id = the sender when the sender is an admin/SA.
-- msg_type/attachment_*/link_url come from the frontend composer
-- (owMsgRead: {body, msgType, attachmentUrl, attachmentName, linkUrl}).
CREATE TABLE IF NOT EXISTS messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES users(id) ON DELETE CASCADE,
  admin_id uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_id uuid REFERENCES users(id) ON DELETE SET NULL,
  recipient_id uuid REFERENCES users(id) ON DELETE CASCADE,
  parent_id uuid REFERENCES messages(id) ON DELETE CASCADE,
  body text,
  msg_type text NOT NULL DEFAULT 'TEXT',
  attachment_url text,
  attachment_name text,
  link_url text,
  direction text NOT NULL DEFAULT 'in' CHECK (direction IN ('in','out')),
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS messages_parent_idx ON messages (parent_id, created_at);
CREATE INDEX IF NOT EXISTS messages_recipient_idx ON messages (recipient_id, created_at DESC);

-- ----------------------------------------------------------- message_reads
-- Per-SA read receipts for broadcast (recipient_id NULL) messages.
-- A direct message uses messages.read_at instead.
CREATE TABLE IF NOT EXISTS message_reads (
  message_id uuid NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, user_id)
);

-- ----------------------------------------------------------------- payouts
-- Site-owner level payout records (pay-all / per-SA payouts). The money
-- itself moves off-platform (manual transfer); this table is the record.
CREATE TABLE IF NOT EXISTS payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  admin_id uuid REFERENCES users(id) ON DELETE SET NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'GHS',
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','PAID','REJECTED')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payouts_user_idx ON payouts (user_id, created_at DESC);

-- ------------------------------------------------------ commission_payouts
-- NEW (core has only `commissions`, the earnings rows). One row per
-- commission payment: per-admin pay, settle-all lines, affiliate-
-- withdrawal processing, owner pay-all. Paying a commission is
-- BOOKKEEPING ONLY — it marks the underlying `commissions` rows PAID;
-- no wallet is debited because no source wallet for commission payouts
-- is defined anywhere in the frontend. Flagged in backend-progress.md.
CREATE TABLE IF NOT EXISTS commission_payouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'GHS',
  kind text NOT NULL DEFAULT 'pay'
    CHECK (kind IN ('pay','settle_all','affiliate_withdrawal','payout_request','pay_all')),
  status text NOT NULL DEFAULT 'PAID'
    CHECK (status IN ('PAID','PENDING')),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS commission_payouts_admin_idx ON commission_payouts (admin_id, created_at DESC);

-- --------------------------------------------------------- payout_requests
-- Admin/SA requests to be paid their pending commission. kind:
-- 'payout' (POST /api/admin/affiliate/payout-request and POST
-- /api/super-admin/commission/payout-requests) or
-- 'affiliate_withdrawal' (the SA affiliate-withdrawals queue, which the
-- admin panel also lists). amount is the pending-commission total at
-- request time; status PENDING until approved/rejected/processed/paid.
CREATE TABLE IF NOT EXISTS payout_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'payout'
    CHECK (kind IN ('payout','affiliate_withdrawal')),
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  currency text NOT NULL DEFAULT 'GHS',
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','APPROVED','REJECTED','PROCESSED','PAID')),
  reason text,
  reviewed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payout_requests_user_idx ON payout_requests (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payout_requests_status_idx ON payout_requests (status, created_at DESC);

-- ---------------------------------------------------------- affiliate_links
-- Admin referral links (GET/POST /api/admin/affiliate/links). code is
-- the admin's referral_code; label is free text. ensureExisting=true
-- returns the existing active link instead of creating a duplicate.
CREATE TABLE IF NOT EXISTS affiliate_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label text NOT NULL DEFAULT 'Admin referral link',
  code text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS affiliate_links_user_idx ON affiliate_links (user_id, created_at DESC);

-- -------------------------------------------------------- gateway_requests
-- Super-admin requests to change branch gateways; the SITE_OWNER
-- approves/rejects them (GET/POST /api/site-owner/gateway/requests/*).
-- Approve applies gh_gateway/ng_gateway to the settings. No frontend
-- SA endpoint creates these today — POST /api/super-admin/gateway/requests
-- exists for completeness (documented in backend-progress.md).
CREATE TABLE IF NOT EXISTS gateway_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  super_admin_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  gh_gateway text,
  ng_gateway text,
  status text NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING','APPROVED','REJECTED')),
  reviewed_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS gateway_requests_status_idx ON gateway_requests (status, created_at DESC);

-- ------------------------------------------------------------ upgrade_chats
-- Super-admin "upgrade chats": a user asking to become an admin.
-- set-commission writes the rate to users.commission_rate as well.
CREATE TABLE IF NOT EXISTS upgrade_chats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  admin_id uuid REFERENCES users(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'OPEN'
    CHECK (status IN ('OPEN','CLOSED')),
  commission_rate numeric(5,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS upgrade_chats_user_idx ON upgrade_chats (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS upgrade_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  chat_id uuid NOT NULL REFERENCES upgrade_chats(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES users(id) ON DELETE SET NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS upgrade_messages_chat_idx ON upgrade_messages (chat_id, created_at);

-- ------------------------------------------------------------- gate_cycles
-- Server-side withdrawal-gate cycle state (THREE_TIME loop). cycle_start
-- is the instant the current cycle began (epoch = account creation:
-- every deposit counts). A successful withdrawal SETTLE resets it to
-- now() — the next withdrawal needs 3 fresh qualifying deposits + a
-- fresh 500, exactly like the frontend's localStorage gate3LoopReset().
CREATE TABLE IF NOT EXISTS gate_cycles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  cycle_start timestamptz NOT NULL DEFAULT '1970-01-01T00:00:00Z',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- ------------------------------------------------------- seed settings
-- auto_settle_daily: persisted toggle (site-owner payout settings). The
-- settle worker reads it; there is NO cron yet — settlement runs via
-- POST /api/admin/bets/settle. platform_*_gateway are the owner-level
-- defaults shown on the setup tab (CEDILINK / GMP per inventory).
-- Gateway KEY values are stored as plain settings JSON — see the FLAG in
-- backend-progress.md: no encryption helper exists; do NOT put a live
-- key here until the Secure Vault treatment lands.
INSERT INTO settings (key, value) VALUES
  ('auto_settle_daily', 'false'::jsonb),
  ('gh_manual_momo_enabled', 'false'::jsonb),
  ('ghana_keys', 'null'::jsonb),
  ('cedilink_keys', 'null'::jsonb),
  ('duosend_keys', 'null'::jsonb),
  ('cloudinary', 'null'::jsonb),
  ('platform_gh_gateway', '"CEDILINK"'::jsonb),
  ('platform_ng_gateway', '"GMP"'::jsonb),
  ('branch_gateways', '{}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- ------------------------------------------- ownership transfer (pattern)
-- Same as schema-core.sql: the app role must OWN the tables.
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

-- ------------------------------------------- phase-2 features (2026-12-05)
-- N5 team badges: one override row per team name; the stored logo wins
-- over the feed logo wherever crests render (GET /api/public/team-badges).
CREATE TABLE IF NOT EXISTS team_badges (
  team text PRIMARY KEY,
  logo_url text,
  updated_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- N7a admin invites: timed, one-time, single-use invite tokens minted by
-- a super admin; POST /api/auth/register consumes one to create an ADMIN.
CREATE TABLE IF NOT EXISTS admin_invites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token text NOT NULL UNIQUE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  email text,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  used_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- N3 match lifecycle: betting lock flag on admin-created matches.
ALTER TABLE admin_matches ADD COLUMN IF NOT EXISTS betting_locked boolean NOT NULL DEFAULT false;
-- New tables go to the app role too (same pattern as above).
ALTER TABLE IF EXISTS team_badges OWNER TO scorevault_app;
ALTER TABLE IF EXISTS admin_invites OWNER TO scorevault_app;
