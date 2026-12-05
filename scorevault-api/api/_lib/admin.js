// ScoreVault phase-2 shared helpers (admin / super-admin / site-owner).
// Roles are enforced server-side on every route — the frontend's role
// checks are client-side only and must not be trusted.
//
// Money: numeric(12,2) in MAJOR units (cedis/naira). Commission default
// is 60% (settings.commission_rate_default, seeded in phase 1) — PRINCE
// TO CONFIRM (inventory §10 Q7). Per-admin override: users.commission_rate.
'use strict';

const crypto = require('node:crypto');
const { sql, ApiError, num, getSetting, pageParams } = require('./db');
const { requireAuth, requireRole, publicUser } = require('./auth');
const { approveDepositCredit, creditWallet, debitWallet } = require('./wallet');

const ADMIN_ROLES = ['ADMIN', 'SUPER_ADMIN', 'SITE_OWNER'];
const SA_ROLES = ['SUPER_ADMIN', 'SITE_OWNER'];
const OWNER_ROLES = ['SITE_OWNER'];

async function requireAdmin(req) {
  const { user } = await requireAuth(req);
  requireRole(user, ADMIN_ROLES);
  return user;
}

async function requireSA(req) {
  const { user } = await requireAuth(req);
  requireRole(user, SA_ROLES);
  return user;
}

async function requireOwner(req) {
  const { user } = await requireAuth(req);
  requireRole(user, OWNER_ROLES);
  return user;
}

// Exact-role gates (role-separation fix, deploy 1 — defined here, NOT
// wired into any route yet; the tightening deploy will use these).
async function requireAdminOnly(req) {
  const { user } = await requireAuth(req);
  requireRole(user, ['ADMIN']);
  return user;
}

async function requireSAOnly(req) {
  const { user } = await requireAuth(req);
  requireRole(user, ['SUPER_ADMIN']);
  return user;
}

async function audit(actorId, action, target, meta) {
  try {
    await sql`INSERT INTO audit_log (actor_id, action, target, meta)
      VALUES (${actorId || null}, ${action}, ${target || null}, ${JSON.stringify(meta || {})}::jsonb)`;
  } catch (e) {
    console.error('[scorevault] audit write failed', action, e.message);
  }
}

async function setSetting(key, value) {
  await sql`INSERT INTO settings (key, value) VALUES (${key}, ${JSON.stringify(value)}::jsonb)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`;
}

async function getUserOr404(id) {
  const rows = await sql`SELECT * FROM users WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'User not found.');
  return rows[0];
}

// ---------------------------------------------------------------- shapes

function publicBet(bet, selections) {
  const sels = (selections || []).map((s) => ({
    id: s.id,
    matchId: s.fixture_id,
    match_id: s.fixture_id,
    fixture_id: s.fixture_id,
    market: s.market,
    selection: s.selection,
    pick: s.selection,
    odds: num(s.submitted_odds),
    oddsLocked: num(s.submitted_odds),
    submittedOdds: num(s.submitted_odds),
    homeTeam: s.home_team,
    awayTeam: s.away_team,
    league: s.league,
    kickoffAt: s.kickoff_at,
    status: s.status,
    result: s.status,
  }));
  return {
    id: bet.id,
    bookingCode: bet.booking_code,
    status: bet.status,
    stake: num(bet.stake),
    currency: bet.currency,
    totalOdds: num(bet.total_odds),
    odds: num(bet.total_odds),
    potentialReturn: num(bet.potential_win),
    potentialWin: num(bet.potential_win),
    cashoutPayout: bet.cashout_payout === null ? null : num(bet.cashout_payout),
    winSeen: !!bet.win_seen,
    placedAt: bet.placed_at,
    createdAt: bet.placed_at,
    settledAt: bet.settled_at,
    selections: sels,
    legs: sels,
  };
}

function publicCode(row) {
  return {
    id: row.id,
    code: row.code,
    bookingCode: row.code,
    value: row.code,
    label: row.label,
    kind: row.kind,
    currency: row.currency,
    stake: num(row.stake),
    selections: row.selections || [],
    status: row.status,
    expiresAt: row.expires_at,
    redeemedAt: row.redeemed_at,
    createdAt: row.created_at,
  };
}

function publicAdminMatch(row) {
  return {
    id: row.id,
    homeTeam: row.home_team,
    awayTeam: row.away_team,
    league: row.league,
    sport: row.sport,
    kickoffAt: row.kickoff_at,
    featured: !!row.featured,
    status: row.status,
    scoreHome: row.score_home,
    scoreAway: row.score_away,
    minutePlayed: row.minute_played,
    finalScoreHome: row.final_score_home,
    finalScoreAway: row.final_score_away,
    bettingLocked: !!row.betting_locked,
    settledAt: row.settled_at,
    createdAt: row.created_at,
  };
}

function publicMessage(row) {
  return {
    id: row.id,
    body: row.body,
    msgType: row.msg_type,
    attachmentUrl: row.attachment_url,
    attachmentName: row.attachment_name,
    linkUrl: row.link_url,
    senderId: row.sender_id,
    userId: row.user_id,
    adminId: row.admin_id,
    recipientId: row.recipient_id,
    parentId: row.parent_id,
    unread: row.unread === undefined ? undefined : !!row.unread,
    replyCount: row.reply_count === undefined ? undefined : Number(row.reply_count),
    readCount: row.read_count === undefined ? undefined : Number(row.read_count),
    totalSuperAdmins: row.total_sas === undefined ? undefined : Number(row.total_sas),
    createdAt: row.created_at,
  };
}

function bookingCodeValue() {
  // Short uppercase code, unambiguous alphabet (same as referral codes).
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = 'SV';
  for (let i = 0; i < 6; i++) code += alphabet[crypto.randomInt(0, alphabet.length)];
  return code;
}

async function uniqueBookingCode() {
  for (let i = 0; i < 10; i++) {
    const code = bookingCodeValue();
    const rows = await sql`SELECT 1 FROM booking_codes WHERE code = ${code}`;
    if (!rows.length) return code;
  }
  throw new ApiError(500, 'Could not generate a booking code.');
}

// ------------------------------------------------------- deposit queues
// The four queues (simple / manual_momo / bank / binance) share one
// shape: list PENDING (+ all), detail, approve (credit via
// approveDepositCredit — exactly-once, 409 on double-approve), reject.
// `creditField` is the approve-body field the frontend sends per queue
// (inventory §4): creditedAmount / creditedGhsAmount / creditedNgnAmount.

const DEPOSIT_QUEUES = {
  'simple-deposits': { method: 'simple', creditField: 'creditedAmount' },
  'manual-momo-deposits': { method: 'manual_momo', creditField: 'creditedGhsAmount' },
  'bank-deposits': { method: 'manual_bank', creditField: 'creditedNgnAmount' },
  'binance-deposits': { method: 'binance', creditField: 'creditedGhsAmount' },
};

// Book the referrer's commission when a deposit is approved. The
// referrer is the ADMIN/SUPER_ADMIN/SITE_OWNER the depositor registered
// under (users.referred_by). Rate = referrer's override ?? site default
// (60% — unconfirmed, see header). Amount = rate% of the CREDITED
// amount (never the gateway-charged total). Best-effort: a failure here
// must not undo the deposit credit, but it is audit-logged.
async function bookCommission(deposit, creditedAmount) {
  try {
    const uRows = await sql`SELECT referred_by FROM users WHERE id = ${deposit.user_id}`;
    const referrerId = uRows.length ? uRows[0].referred_by : null;
    if (!referrerId) return null;
    const rRows = await sql`SELECT id, role, commission_rate FROM users WHERE id = ${referrerId}`;
    if (!rRows.length) return null;
    const ref = rRows[0];
    if (!['ADMIN', 'SUPER_ADMIN', 'SITE_OWNER'].includes(ref.role)) return null;
    const defRate = await getSetting('commission_rate_default');
    const rate = ref.commission_rate === null ? Number(defRate ?? 60) : Number(ref.commission_rate);
    const amount = Math.round(Number(creditedAmount) * rate) / 100;
    if (!(amount > 0)) return null;
    const rows = await sql`
      INSERT INTO commissions (user_id, source_deposit_id, referred_user_id, amount, currency, rate, status)
      VALUES (${referrerId}, ${deposit.id}, ${deposit.user_id}, ${amount}, ${deposit.currency}, ${rate}, 'PENDING')
      RETURNING *`;
    return rows[0];
  } catch (e) {
    console.error('[scorevault] commission booking failed for deposit', deposit.id, e.message);
    return null;
  }
}

async function approveQueuedDeposit(queue, depositId, reviewer, b) {
  const rows = await sql`SELECT * FROM deposits WHERE id = ${depositId} AND method = ${queue.method}`;
  if (!rows.length) throw new ApiError(404, 'Deposit not found.');
  const dep = rows[0];
  const credited = b[queue.creditField] != null ? Number(b[queue.creditField]) : null;
  if (credited !== null && (!Number.isFinite(credited) || credited <= 0)) {
    throw new ApiError(400, 'Enter a valid credited amount.');
  }
  const res = await approveDepositCredit(dep, reviewer.id, credited, b.adminNote);
  await bookCommission(dep, res.credited);
  await audit(reviewer.id, 'deposit.approve', dep.id, { method: dep.method, credited: res.credited, userId: dep.user_id });
  return res;
}

async function rejectQueuedDeposit(queue, depositId, reviewer, b) {
  const note = String(b.adminNote || b.reason || '').trim();
  if (!note) throw new ApiError(400, 'A reason is required to reject.');
  const rows = await sql`
    UPDATE deposits SET status = 'REJECTED', reviewed_by = ${reviewer.id},
      admin_note = ${note}, updated_at = now()
    WHERE id = ${depositId} AND method = ${queue.method} AND status = 'PENDING'
    RETURNING *`;
  if (!rows.length) throw new ApiError(409, 'Deposit is not pending.');
  await audit(reviewer.id, 'deposit.reject', depositId, { method: queue.method, note });
  return rows[0];
}

async function listQueuedDeposits(queue, req, pendingOnly) {
  const { page, size, offset } = pageParams(req, 50, 100);
  const rows = pendingOnly
    ? await sql`SELECT * FROM deposits WHERE method = ${queue.method} AND status = 'PENDING'
        ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`
    : await sql`SELECT * FROM deposits WHERE method = ${queue.method}
        ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
  return rows;
}

// Mark an admin's PENDING commissions PAID up to `amount` (oldest
// first) and record the payment. Bookkeeping only — no wallet is
// debited (see commission_payouts table comment).
async function payCommissions(adminId, amount, currency, kind, actorId) {
  const amt = Math.round(Number(amount) * 100) / 100;
  if (!Number.isFinite(amt) || amt <= 0) throw new ApiError(400, 'Enter a valid amount.');
  const pending = await sql`
    SELECT id, amount FROM commissions
    WHERE user_id = ${adminId} AND status = 'PENDING'
    ORDER BY created_at ASC`;
  let remaining = amt;
  const paidIds = [];
  for (const c of pending) {
    if (remaining <= 0) break;
    const v = Number(c.amount);
    if (v <= remaining + 0.001) {
      paidIds.push(c.id);
      remaining = Math.round((remaining - v) * 100) / 100;
    }
  }
  if (paidIds.length) {
    await sql.query(
      'UPDATE commissions SET status = $1 WHERE id = ANY($2::uuid[])',
      ['PAID', paidIds],
    );
  }
  const rows = await sql`
    INSERT INTO commission_payouts (admin_id, amount, currency, kind, status, created_by)
    VALUES (${adminId}, ${amt}, ${currency || 'GHS'}, ${kind}, 'PAID', ${actorId || null})
    RETURNING *`;
  return { payout: rows[0], commissionsPaid: paidIds.length };
}

async function pendingCommissionTotal(adminId) {
  const rows = await sql`
    SELECT COALESCE(SUM(amount), 0) AS total, currency FROM commissions
    WHERE user_id = ${adminId} AND status = 'PENDING' GROUP BY currency`;
  return rows.map((r) => ({ currency: r.currency, total: num(r.total) }));
}

module.exports = {
  ADMIN_ROLES,
  SA_ROLES,
  OWNER_ROLES,
  requireAdmin,
  requireSA,
  requireOwner,
  requireAdminOnly,
  requireSAOnly,
  audit,
  setSetting,
  getUserOr404,
  publicBet,
  publicCode,
  publicAdminMatch,
  publicMessage,
  bookingCodeValue,
  uniqueBookingCode,
  DEPOSIT_QUEUES,
  bookCommission,
  approveQueuedDeposit,
  rejectQueuedDeposit,
  listQueuedDeposits,
  payCommissions,
  pendingCommissionTotal,
  publicUser,
  creditWallet,
  debitWallet,
};
