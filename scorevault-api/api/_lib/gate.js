// ScoreVault withdrawal gate — server-side enforcement (phase 2).
// The frontend computed this client-side from transactions + bets
// (app261.js gate3State / gateState). This is the literal server port
// of that logic, reading the same sources (transactions ledger + bets).
//
// THREE_TIME (default, "old 3x300 + 500 loop, restored"): a USER may
// withdraw winnings only when, since the current cycle started:
//   1. they have at least one COMPLETED deposit (hasDeposit), AND
//   2. they have a win (any WON bet or a BET_WIN ledger row), AND
//   3. they made >= depCount deposits in [depAmt, feeAmt) — GH: 3 x
//      GH₵300 (NG: 3 x ₦30,000), AND
//   4. they made a deposit >= feeAmt (GH ₵500 / NG ₦50,000) AFTER the
//      3rd qualifying deposit (sequence enforced).
// A successful withdrawal SETTLE resets the cycle (gate_cycles table),
// so the next withdrawal needs 3 fresh qualifying deposits + a fresh
// 500 — exactly like the frontend's gate3LoopReset().
//
// BAR: the frontend hard-blocks withdrawals with a "KYC coming soon"
// screen and the withdrawal never proceeds (inventory §10 Q6). There
// is NO KYC endpoint anywhere in the frontend. Server behaviour mirrors
// the dead-end literally: under BAR, non-admin withdrawals are refused
// with 403 'KYC verification is coming soon.' — DO NOT invent KYC.
// This is a Prince decision (flagged in backend-progress.md).
//
// Bets (placeBet) only enforce the DEPOSIT-FIRST rule for non-admins:
// a USER with no completed deposit cannot place a bet (frontend popup
// sends them to #/deposit). Casino stakes are untouched by the gate.
'use strict';

const { sql, ApiError, getSetting } = require('./db');

const STAFF_ROLES = ['ADMIN', 'SUPER_ADMIN', 'SITE_OWNER'];

function isStaffRole(role) {
  return STAFF_ROLES.includes(role || '');
}

const GATE_CFG = {
  GH: { cur: 'GHS', depAmt: 300, depCount: 3, feeAmt: 500 },
  NG: { cur: 'NGN', depAmt: 30000, depCount: 3, feeAmt: 50000 },
};

function gateCfgFor(country) {
  const c = String(country || 'GH').toUpperCase();
  return (c === 'NG' || c.includes('NIGERIA')) ? GATE_CFG.NG : GATE_CFG.GH;
}

async function gateCycleStart(userId) {
  const rows = await sql`SELECT cycle_start FROM gate_cycles WHERE user_id = ${userId}`;
  if (!rows.length) return new Date(0);
  return new Date(rows[0].cycle_start);
}

async function resetGateCycle(userId) {
  await sql`
    INSERT INTO gate_cycles (user_id, cycle_start) VALUES (${userId}, now())
    ON CONFLICT (user_id) DO UPDATE SET cycle_start = now(), updated_at = now()`;
}

// Full THREE_TIME state for a user (mirrors frontend gate3State).
async function threeTimeState(user) {
  const cfg = gateCfgFor(user.country);
  const cycleStart = await gateCycleStart(user.id);
  const startIso = cycleStart.toISOString();
  const txs = await sql`
    SELECT amount, created_at FROM transactions
    WHERE user_id = ${user.id} AND kind = 'DEPOSIT' AND status = 'COMPLETED'
      AND created_at > ${startIso}
    ORDER BY created_at ASC`;
  const deposits = txs.map((t) => ({ amount: Number(t.amount), at: new Date(t.created_at).getTime() }));
  const hasDeposit = deposits.length > 0;
  const wonBets = await sql`
    SELECT 1 FROM bets WHERE user_id = ${user.id} AND status = 'WON' LIMIT 1`;
  const winTx = await sql`
    SELECT 1 FROM transactions WHERE user_id = ${user.id} AND kind = 'BET_WIN' LIMIT 1`;
  const hasWin = wonBets.length > 0 || winTx.length > 0;
  const qual = deposits.filter((d) => d.amount >= cfg.depAmt && d.amount < cfg.feeAmt);
  const qualCount = qual.length;
  let paid500 = false;
  if (qualCount >= cfg.depCount) {
    const thirdAt = qual[cfg.depCount - 1].at;
    paid500 = deposits.some((d) => d.amount >= cfg.feeAmt && d.at > thirdAt);
  }
  const gateActive = hasDeposit && hasWin;
  const passed = gateActive && qualCount >= cfg.depCount && paid500;
  return { gate: 'THREE_TIME', cfg, hasDeposit, hasWin, qualCount, paid500, gateActive, passed, cycleStart: startIso };
}

async function hasCompletedDeposit(userId) {
  const rows = await sql`
    SELECT 1 FROM transactions WHERE user_id = ${userId}
    AND kind = 'DEPOSIT' AND status = 'COMPLETED' LIMIT 1`;
  return rows.length > 0;
}

// Enforce the gate for a withdrawal request. Admins always pass.
// Throws 403 with the message the frontend shows in its popup.
async function enforceWithdrawalGate(user) {
  if (isStaffRole(user.role)) return { passed: true, isAdmin: true };
  const gate = (await getSetting('withdrawal_gate')) || 'THREE_TIME';
  if (gate === 'BAR') {
    if (!(await hasCompletedDeposit(user.id))) {
      throw new ApiError(403, 'Make your first deposit before withdrawing.');
    }
    // BAR dead-end (inventory §10 Q6): KYC does not exist; the
    // withdrawal never proceeds under BAR. Prince decision pending.
    throw new ApiError(403, 'KYC verification is coming soon. Withdrawals are paused until KYC launches.');
  }
  const st = await threeTimeState(user);
  if (!st.hasDeposit) {
    throw new ApiError(403, 'Make your first deposit before withdrawing.');
  }
  if (!st.passed) {
    throw new ApiError(403,
      `Withdrawal gate: ${st.qualCount}/3 deposits of ${st.cfg.depAmt} and a ${st.cfg.feeAmt} payment are required after your win.`);
  }
  return st;
}

// Deposit-first check for placing a bet (non-admins only).
async function enforceDepositFirst(user) {
  if (isStaffRole(user.role)) return;
  if (!(await hasCompletedDeposit(user.id))) {
    throw new ApiError(403, 'Make your first deposit before placing a bet.');
  }
}

module.exports = {
  GATE_CFG,
  gateCfgFor,
  gateCycleStart,
  resetGateCycle,
  threeTimeState,
  hasCompletedDeposit,
  enforceWithdrawalGate,
  enforceDepositFirst,
};
