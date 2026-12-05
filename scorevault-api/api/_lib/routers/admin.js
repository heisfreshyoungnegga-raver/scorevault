// /api/admin/* (inventory §1.9, 29 rows) — Router lib (explicit route files call route()).
// Admin panel (#/admin) ONLY. Roles: ADMIN only (requireAdminOnly).
// A SUPER_ADMIN visiting #/admin is redirected client-side to
// #/super-admin; the SA panel uses its own /api/super-admin/* twins
// (same implementations, 'super_admin' audit prefix).
//
// Routes:
// - GET/POST /api/admin/matches, PATCH /{id}/status, PATCH /{id}/score,
//   POST /{id}/settle, POST /matches/auto, GET /matches/auto/{id}
// - Deposit queues x4 (simple / manual-momo / bank / binance):
//   GET [/pending], GET /{id} (momo + bank), POST /{id}/approve|reject
// - GET/POST /api/admin/booking-codes
// - GET /api/admin/metrics, GET /api/admin/users[/{id}],
//   PATCH /api/admin/users/{id}/toggle-status|activate|deactivate,
//   GET /api/admin/affiliate-withdrawals — ADMIN-SCOPED (role-separation
//   fix, deploy 1): every one of these is filtered to the caller's own
//   branch (referred_by = caller.id); a target outside the branch is a
//   404. No process/reject for affiliate-withdrawals (SA-only).
// - GET /api/admin/affiliate/stats|links|referred-users|
//   commission/daily-summary|payout-requests,
//   POST /api/admin/affiliate/links, POST /api/admin/affiliate/payout-request
// - POST /api/admin/bets/settle (manual settlement trigger)
//
// Admin matches: NO odds are generated server-side (inventory §10 Q1 —
// the create calls send no odds and no odds model is defined). The
// match is stored in admin_matches; the PUBLIC admin-matches endpoint
// stays empty per Prince's order, so these matches never surface on
// the public board.
'use strict';
// Router lib: explicit route files under api/ call route(req, res, rest).
// (Was [...all].js; Vercel catch-alls match only one path segment here.)

const { sql, ApiError, ok, body, query, pageParams, getSetting, num } = require('../db');
const { requireAuth, publicUser } = require('../auth');
const { publicDeposit } = require('../wallet');
const {
  requireAdminOnly, audit, publicAdminMatch, publicCode, uniqueBookingCode,
  DEPOSIT_QUEUES, approveQueuedDeposit, rejectQueuedDeposit, listQueuedDeposits,
  pendingCommissionTotal,
} = require('../admin');
const { settleBets, settleAdminMatch } = require('../settle');

const SITE_URL = (process.env.SITE_URL || 'https://scorevault-rho.vercel.app').replace(/\/$/, '');
const MATCH_STATUSES = ['UPCOMING', 'LIVE', 'FINISHED', 'CANCELLED', 'POSTPONED'];

function depositWithScreenshot(d) {
  const p = publicDeposit(d);
  return { ...p, screenshotUrl: p.receiptUrl };
}

// ------------------------------------------------------------ matches
async function listMatches(req) {
  const { page, size, offset } = pageParams(req, 100, 100);
  const rows = await sql`
    SELECT * FROM admin_matches ORDER BY kickoff_at DESC LIMIT ${size} OFFSET ${offset}`;
  return rows.map(publicAdminMatch);
}

async function createMatch(user, b, auto, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const homeTeam = String(b.homeTeam || '').trim();
  const awayTeam = String(b.awayTeam || '').trim();
  const league = String(b.league || '').trim();
  if (!homeTeam || !awayTeam) throw new ApiError(400, 'Home and away teams are required.');
  const kickoffAt = b.kickoffAt ? new Date(b.kickoffAt) : null;
  if (!kickoffAt || Number.isNaN(kickoffAt.getTime())) throw new ApiError(400, 'Enter a valid kickoff time.');
  const fsh = b.finalScoreHome != null ? Number(b.finalScoreHome) : null;
  const fsa = b.finalScoreAway != null ? Number(b.finalScoreAway) : null;
  if ((fsh !== null && !Number.isInteger(fsh)) || (fsa !== null && !Number.isInteger(fsa))) {
    throw new ApiError(400, 'Final scores must be whole numbers.');
  }
  const rows = await sql`
    INSERT INTO admin_matches
      (league, home_team, away_team, sport, kickoff_at, featured,
       final_score_home, final_score_away, created_by)
    VALUES (${league}, ${homeTeam}, ${awayTeam}, ${String(b.sport || 'football')},
      ${kickoffAt.toISOString()}, ${!!b.featured}, ${fsh}, ${fsa}, ${user.id})
    RETURNING *`;
  await audit(user.id, `${prefix}.match.${auto ? 'auto_create' : 'create'}`, rows[0].id,
    { homeTeam, awayTeam, league });
  return publicAdminMatch(rows[0]);
}

// Shared match actions (used by /api/admin/* and the /api/super-admin/*
// twins — one implementation, audit prefix 'admin' vs 'super_admin').
async function getAdminMatch(id) {
  const rows = await sql`SELECT * FROM admin_matches WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Match not found.');
  return publicAdminMatch(rows[0]);
}

async function updateMatchStatus(user, id, b, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const rows = await sql`SELECT * FROM admin_matches WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Match not found.');
  const status = String(b.status || '').toUpperCase();
  if (!MATCH_STATUSES.includes(status)) throw new ApiError(400, 'Invalid status.');
  const upd = await sql`
    UPDATE admin_matches SET status = ${status}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  await audit(user.id, `${prefix}.match.status`, id, { status });
  return publicAdminMatch(upd[0]);
}

async function updateMatchScore(user, id, b, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const rows = await sql`SELECT * FROM admin_matches WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Match not found.');
  const sh = Number(b.scoreHome);
  const sa = Number(b.scoreAway);
  if (!Number.isInteger(sh) || !Number.isInteger(sa) || sh < 0 || sa < 0) {
    throw new ApiError(400, 'Enter valid scores.');
  }
  const minute = b.minutePlayed != null ? Number(b.minutePlayed) : null;
  const upd = await sql`
    UPDATE admin_matches SET score_home = ${sh}, score_away = ${sa},
      minute_played = ${minute}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  await audit(user.id, `${prefix}.match.score`, id, { scoreHome: sh, scoreAway: sa });
  return publicAdminMatch(upd[0]);
}

async function settleMatch(user, id, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const out = await settleAdminMatch(id);
  if (out.error) throw new ApiError(404, out.error);
  await audit(user.id, `${prefix}.match.settle`, id, out.settled);
  return out;
}

// ------------------------------------------------------- match lifecycle
// Phase-2 features (N3): edit / lock-unlock / postpone / delete for
// admin-created matches. Shared by /api/admin/* and the
// /api/super-admin/* twins (audit prefix 'admin' vs 'super_admin').
// There are NO crest or odds columns on admin_matches (no odds model
// exists — inventory §5.2), so edit covers names, league and kickoff
// only; kickoff changes are allowed only while the match is UPCOMING.
// Delete is refused (409) when settled bets reference the match.
async function editMatch(user, id, b, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const rows = await sql`SELECT * FROM admin_matches WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Match not found.');
  const m = rows[0];
  const homeTeam = b.homeTeam != null ? String(b.homeTeam).trim() : null;
  const awayTeam = b.awayTeam != null ? String(b.awayTeam).trim() : null;
  const league = b.league != null ? String(b.league).trim() : null;
  let kickoffAt = null;
  let kickoffChanged = false;
  if (b.kickoffAt != null && String(b.kickoffAt).trim() !== '') {
    if (m.status !== 'UPCOMING') {
      throw new ApiError(409, 'Kickoff can only be changed before the match starts.');
    }
    kickoffAt = new Date(b.kickoffAt);
    if (Number.isNaN(kickoffAt.getTime())) throw new ApiError(400, 'Enter a valid kickoff time.');
    kickoffChanged = true;
  }
  if (homeTeam !== null && !homeTeam) throw new ApiError(400, 'Home team cannot be empty.');
  if (awayTeam !== null && !awayTeam) throw new ApiError(400, 'Away team cannot be empty.');
  if (homeTeam === null && awayTeam === null && league === null && !kickoffChanged) {
    throw new ApiError(400, 'Nothing to change.');
  }
  const upd = await sql`
    UPDATE admin_matches SET
      home_team = COALESCE(${homeTeam}, home_team),
      away_team = COALESCE(${awayTeam}, away_team),
      league = COALESCE(${league}, league),
      kickoff_at = ${kickoffChanged ? kickoffAt.toISOString() : m.kickoff_at},
      updated_at = now()
    WHERE id = ${id} RETURNING *`;
  await audit(user.id, `${prefix}.match.edit`, id,
    { homeTeam, awayTeam, league, kickoffAt: kickoffChanged ? kickoffAt.toISOString() : undefined });
  return publicAdminMatch(upd[0]);
}

async function lockMatch(user, id, b, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const rows = await sql`SELECT * FROM admin_matches WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Match not found.');
  if (rows[0].status !== 'UPCOMING') {
    throw new ApiError(409, 'Only an upcoming match can be locked or unlocked.');
  }
  if (typeof b.locked !== 'boolean') throw new ApiError(400, 'locked must be a boolean.');
  const upd = await sql`
    UPDATE admin_matches SET betting_locked = ${b.locked}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  await audit(user.id, `${prefix}.match.lock`, id, { locked: b.locked });
  return publicAdminMatch(upd[0]);
}

async function postponeMatch(user, id, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const rows = await sql`SELECT * FROM admin_matches WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Match not found.');
  if (!['UPCOMING', 'LIVE'].includes(rows[0].status)) {
    throw new ApiError(409, 'Only an upcoming or live match can be postponed.');
  }
  const upd = await sql`
    UPDATE admin_matches SET status = 'POSTPONED', updated_at = now()
    WHERE id = ${id} RETURNING *`;
  await audit(user.id, `${prefix}.match.postpone`, id, { from: rows[0].status });
  return publicAdminMatch(upd[0]);
}

async function deleteMatch(user, id, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const rows = await sql`SELECT * FROM admin_matches WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Match not found.');
  const settled = await sql`
    SELECT b.id FROM bets b JOIN bet_selections s ON s.bet_id = b.id
    WHERE s.fixture_id = ${id} AND b.status IN ('WON', 'LOST', 'VOID', 'CASHED_OUT')
    LIMIT 1`;
  if (settled.length) {
    throw new ApiError(409, 'This match has settled bets and cannot be deleted.');
  }
  await sql`DELETE FROM admin_matches WHERE id = ${id}`;
  await audit(user.id, `${prefix}.match.delete`, id,
    { homeTeam: rows[0].home_team, awayTeam: rows[0].away_team, league: rows[0].league });
  return { deleted: true, id };
}

// ------------------------------------------------------ deposit queues
async function queueList(queueKey, req, pendingOnly) {
  const queue = DEPOSIT_QUEUES[queueKey];
  const rows = await listQueuedDeposits(queue, req, pendingOnly);
  return rows.map(depositWithScreenshot);
}

async function queueDetail(queueKey, id) {
  const queue = DEPOSIT_QUEUES[queueKey];
  const rows = await sql`SELECT * FROM deposits WHERE id = ${id} AND method = ${queue.method}`;
  if (!rows.length) throw new ApiError(404, 'Deposit not found.');
  return depositWithScreenshot(rows[0]);
}

// Shared queue approve/reject (used by /api/admin/* and the
// /api/super-admin/* twins — one implementation, same per-queue
// creditField and response shapes).
async function approveQueueDeposit(queueKey, id, user, b) {
  const out = await approveQueuedDeposit(DEPOSIT_QUEUES[queueKey], id, user, b);
  return { credited: out.credited, currency: out.currency };
}

async function rejectQueueDeposit(queueKey, id, user, b) {
  const row = await rejectQueuedDeposit(DEPOSIT_QUEUES[queueKey], id, user, b);
  return depositWithScreenshot(row);
}

// ------------------------------------------------------------- affiliate
async function affiliateStats(user) {
  const referred = await sql`SELECT COUNT(*) AS c FROM users WHERE referred_by = ${user.id}`;
  const comm = await sql`
    SELECT status, currency, COALESCE(SUM(amount), 0) AS total
    FROM commissions WHERE user_id = ${user.id} GROUP BY status, currency`;
  const byStatus = {};
  for (const r of comm) {
    byStatus[r.status] = byStatus[r.status] || {};
    byStatus[r.status][r.currency] = num(r.total);
  }
  const links = await sql`SELECT COUNT(*) AS c FROM affiliate_links WHERE user_id = ${user.id} AND active = true`;
  // Lifetime / payout figures the admin portal cards read (R6a). The
  // pending balance is the same cross-currency sum POST
  // /affiliate/payout-request uses, so the Request Payout gate and the
  // request itself can never disagree.
  const pendingByCurrency = byStatus.PENDING || {};
  const paidByCurrency = byStatus.PAID || {};
  const sumMap = (m) => Object.values(m).reduce((a, v) => a + Number(v || 0), 0);
  const lastPaid = await sql`
    SELECT MAX(updated_at) AS t FROM payout_requests
    WHERE user_id = ${user.id} AND status IN ('PAID', 'PROCESSED')`;
  const rateRow = await sql`SELECT commission_rate FROM users WHERE id = ${user.id}`;
  const defRate = await getSetting('commission_rate_default');
  return {
    referredUsers: Number(referred[0].c),
    totalReferrals: Number(referred[0].c),
    totalCommission: byStatus,
    pendingCommission: pendingByCurrency,
    paidCommission: paidByCurrency,
    commissionBalance: sumMap(pendingByCurrency),
    commissionBalanceByCurrency: pendingByCurrency,
    totalEarnedLifetime: sumMap(byStatus.PENDING || {}) + sumMap(paidByCurrency),
    totalPaidOutLifetime: sumMap(paidByCurrency),
    lastPayoutAt: lastPaid[0] && lastPaid[0].t ? lastPaid[0].t : null,
    commissionRate: rateRow.length && rateRow[0].commission_rate !== null
      ? Number(rateRow[0].commission_rate) : Number(defRate ?? 60),
    activeLinks: Number(links[0].c),
  };
}

async function affiliateLinks(user) {
  const rows = await sql`
    SELECT * FROM affiliate_links WHERE user_id = ${user.id} ORDER BY created_at DESC`;
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    code: r.code,
    url: `${SITE_URL}/?ref=${r.code}`,
    link: `${SITE_URL}/?ref=${r.code}`,
    active: !!r.active,
    expiresAt: r.expires_at,
    createdAt: r.created_at,
  }));
}

async function createAffiliateLink(user, b) {
  if (b.ensureExisting) {
    const existing = await sql`
      SELECT * FROM affiliate_links WHERE user_id = ${user.id} AND active = true
      ORDER BY created_at DESC LIMIT 1`;
    if (existing.length) {
      const r = existing[0];
      return {
        id: r.id, label: r.label, code: r.code,
        url: `${SITE_URL}/?ref=${r.code}`, link: `${SITE_URL}/?ref=${r.code}`,
        active: true, expiresAt: r.expires_at, createdAt: r.created_at,
      };
    }
  }
  const label = String(b.label || 'Admin referral link').slice(0, 200);
  const rows = await sql`
    INSERT INTO affiliate_links (user_id, label, code)
    VALUES (${user.id}, ${label}, ${user.referral_code}) RETURNING *`;
  const r = rows[0];
  return {
    id: r.id, label: r.label, code: r.code,
    url: `${SITE_URL}/?ref=${r.code}`, link: `${SITE_URL}/?ref=${r.code}`,
    active: true, expiresAt: r.expires_at, createdAt: r.created_at,
  };
}

async function referredUsers(user) {
  const { page, size, offset } = pageParams({ query: {} }, 50, 100);
  // Per-user deposit/stake/commission figures the admin portal rows and
  // detail sheet read (R6d) — one query, subqueries keep it branch-safe.
  const rows = await sql`
    SELECT u.id, u.email, u.first_name, u.last_name, u.phone, u.country,
      u.role, u.status, u.referral_code, u.created_at,
      (SELECT COUNT(*) FROM deposits d WHERE d.user_id = u.id AND d.status = 'APPROVED') AS deposit_count,
      (SELECT COALESCE(SUM(credited_amount), 0) FROM deposits d WHERE d.user_id = u.id AND d.status = 'APPROVED') AS total_deposited,
      (SELECT COALESCE(SUM(stake), 0) FROM bets b WHERE b.user_id = u.id) AS lifetime_stake,
      (SELECT COALESCE(SUM(amount), 0) FROM commissions c WHERE c.referred_user_id = u.id) AS lifetime_commission
    FROM users u WHERE u.referred_by = ${user.id}
    ORDER BY u.created_at DESC LIMIT ${size} OFFSET ${offset}`;
  return rows.map((u) => ({
    id: u.id, userId: u.id, email: u.email, firstName: u.first_name, lastName: u.last_name,
    phone: u.phone, country: u.country, role: u.role, status: u.status,
    referralCode: u.referral_code, createdAt: u.created_at, joinedAt: u.created_at,
    depositCount: Number(u.deposit_count), totalDeposited: num(u.total_deposited),
    lifetimeStake: num(u.lifetime_stake), lifetimeCommission: num(u.lifetime_commission),
  }));
}

async function commissionDailySummary(user, q) {
  const date = String(q.date || new Date().toISOString().slice(0, 10));
  const rows = await sql`
    SELECT currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
    FROM commissions WHERE user_id = ${user.id} AND created_at::date = ${date}::date
    GROUP BY currency`;
  const totals = rows.map((r) => ({ currency: r.currency, commissionEarned: num(r.total), count: Number(r.c) }));
  // Day totals + per-depositor breakdown the admin daily-detail tab reads
  // (R6c): approved deposits from the caller's referred users on that day.
  const deps = await sql`
    SELECT d.user_id, u.email, u.first_name, u.last_name, d.currency,
      COUNT(*) AS c, COALESCE(SUM(d.credited_amount), 0) AS total
    FROM deposits d JOIN users u ON u.id = d.user_id
    WHERE d.status = 'APPROVED' AND d.created_at::date = ${date}::date
      AND u.referred_by = ${user.id}
    GROUP BY d.user_id, u.email, u.first_name, u.last_name, d.currency
    ORDER BY total DESC`;
  const depositsByUser = deps.map((d) => ({
    userId: d.user_id, email: d.email, firstName: d.first_name, lastName: d.last_name,
    currency: d.currency, depositCount: Number(d.c), depositTotal: num(d.total),
  }));
  const totalDeposits = depositsByUser.reduce((a, d) => a + Number(d.depositTotal || 0), 0);
  const totalDepositCount = depositsByUser.reduce((a, d) => a + d.depositCount, 0);
  const commissionEarned = totals.reduce((a, t) => a + Number(t.commissionEarned || 0), 0);
  return {
    date, adminId: user.id, totals,
    commissionEarned,
    commissionAmount: commissionEarned,
    commissionCurrency: totals[0] ? totals[0].currency : 'GHS',
    totalDeposits, totalDepositCount, depositsByUser,
  };
}

async function ownPayoutRequests(user, req) {
  const { page, size, offset } = pageParams(req, 5, 100);
  const rows = await sql`
    SELECT * FROM payout_requests WHERE user_id = ${user.id}
    ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
  return rows.map((r) => ({
    id: r.id, kind: r.kind, amount: num(r.amount), currency: r.currency,
    status: r.status, reason: r.reason, createdAt: r.created_at,
  }));
}

async function requestPayout(user) {
  const totals = await pendingCommissionTotal(user.id);
  const total = totals.reduce((a, t) => a + t.total, 0);
  if (!(total > 0)) throw new ApiError(400, 'No pending commission to withdraw.');
  const currency = totals[0].currency || 'GHS';
  const rows = await sql`
    INSERT INTO payout_requests (user_id, kind, amount, currency, status)
    VALUES (${user.id}, 'payout', ${total}, ${currency}, 'PENDING') RETURNING *`;
  await audit(user.id, 'affiliate.payout_request', rows[0].id, { amount: total, currency });
  return {
    id: rows[0].id, kind: 'payout', amount: num(rows[0].amount),
    currency, status: 'PENDING', createdAt: rows[0].created_at,
  };
}

// ---------------------------------------------------------- booking codes
async function listBookingCodes(req) {
  const { page, size, offset } = pageParams(req, 20, 100);
  const rows = await sql`
    SELECT * FROM booking_codes ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
  return rows.map(publicCode);
}

async function createBookingCode(user, b, auditPrefix) {
  const prefix = auditPrefix || 'admin';
  const selections = Array.isArray(b.selections) ? b.selections : [];
  if (!selections.length) throw new ApiError(400, 'Add at least one selection.');
  const stake = Number(b.stake ?? 10);
  if (!Number.isFinite(stake) || stake < 0) throw new ApiError(400, 'Enter a valid stake.');
  let expiresAt = b.expiresAt ? new Date(b.expiresAt) : null;
  if (!expiresAt || Number.isNaN(expiresAt.getTime())) {
    const hrs = Number(b.hrs) || 24;
    expiresAt = new Date(Date.now() + hrs * 3600 * 1000);
  }
  const code = await uniqueBookingCode();
  const rows = await sql`
    INSERT INTO booking_codes
      (code, user_id, created_by, label, kind, currency, stake, selections, status, expires_at)
    VALUES (${code}, ${user.id}, ${user.id}, ${String(b.label || '').slice(0, 200)},
      ${b.kind || null}, ${String(b.currency || 'GHS').toUpperCase()}, ${stake},
      ${JSON.stringify(selections)}::jsonb, 'ACTIVE', ${expiresAt.toISOString()})
    RETURNING *`;
  await audit(user.id, `${prefix}.booking_code.create`, rows[0].id, { code, label: b.label });
  return publicCode(rows[0]);
}

// ------------------------------------------- admin-scoped (own branch)
// Role-separation fix (deploy 1): endpoints the ADMIN panel calls on its
// OWN namespace, scoped strictly to the caller's branch — an ADMIN must
// never see another admin's or all-users' data. Every lookup below is
// filtered by referred_by = caller.id; a target outside the branch is a
// 404 (existence is not leaked).
async function adminMetrics(user) {
  const users = await sql`SELECT COUNT(*) AS c FROM users WHERE referred_by = ${user.id}`;
  const bets = await sql`
    SELECT COUNT(*) AS open_c, COALESCE(SUM(stake), 0) AS staked
    FROM bets WHERE status = 'OPEN'
      AND user_id IN (SELECT id FROM users WHERE referred_by = ${user.id})`;
  const wagered = await sql`
    SELECT COALESCE(SUM(stake), 0) AS total FROM bets
    WHERE user_id IN (SELECT id FROM users WHERE referred_by = ${user.id})`;
  const dep = await sql`
    SELECT COALESCE(SUM(credited_amount), 0) AS total FROM deposits
    WHERE status = 'APPROVED'
      AND user_id IN (SELECT id FROM users WHERE referred_by = ${user.id})`;
  return {
    totalUsers: Number(users[0].c),
    activeBets: Number(bets[0].open_c),
    totalDeposits: num(dep[0].total),
    totalWagered: num(wagered[0].total),
  };
}

async function listBranchUsers(user, req) {
  const { page, size, offset } = pageParams(req, 50, 100);
  const search = String((query(req).search || '')).trim();
  let rows;
  if (search) {
    const like = `%${search}%`;
    rows = await sql`
      SELECT * FROM users WHERE referred_by = ${user.id}
        AND (email ILIKE ${like} OR first_name ILIKE ${like} OR last_name ILIKE ${like}
          OR phone ILIKE ${like})
      ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
  } else {
    rows = await sql`
      SELECT * FROM users WHERE referred_by = ${user.id}
      ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
  }
  return rows.map(publicUser);
}

// Branch user detail — 404 unless the target was referred by the caller.
async function branchUserDetail(user, id) {
  const rows = await sql`SELECT * FROM users WHERE id = ${id} AND referred_by = ${user.id}`;
  if (!rows.length) throw new ApiError(404, 'User not found.');
  return publicUser(rows[0]);
}

// Flip/set a branch user's status — 404 unless referred by the caller.
async function setBranchUserStatus(user, id, action) {
  const rows = await sql`SELECT * FROM users WHERE id = ${id} AND referred_by = ${user.id}`;
  if (!rows.length) throw new ApiError(404, 'User not found.');
  const current = rows[0].status;
  const status = action === 'toggle-status'
    ? (current === 'SUSPENDED' ? 'ACTIVE' : 'SUSPENDED')
    : (action === 'activate' ? 'ACTIVE' : 'SUSPENDED');
  const upd = await sql`
    UPDATE users SET status = ${status}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  await audit(user.id, `admin.user.${action === 'toggle-status' ? 'toggle_status' : action}`, id, { status });
  return publicUser(upd[0]);
}

function publicPayoutRequest(r) {
  return {
    id: r.id, userId: r.user_id, email: r.user_email || null, kind: r.kind,
    amount: num(r.amount),
    currency: r.currency, status: r.status, reason: r.reason,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

// The caller's OWN affiliate-withdrawal requests only (same item shape
// as the SA affiliate-withdrawals list). Processing stays SA-only —
// there is no process/reject endpoint here.
async function listOwnAffiliateWithdrawals(user, req) {
  const { page, size, offset } = pageParams(req, 50, 100);
  const rows = await sql`
    SELECT pr.*, u.email AS user_email FROM payout_requests pr
    LEFT JOIN users u ON u.id = pr.user_id
    WHERE pr.kind = 'affiliate_withdrawal' AND pr.user_id = ${user.id}
    ORDER BY pr.created_at DESC LIMIT ${size} OFFSET ${offset}`;
  return rows.map(publicPayoutRequest);
}

async function route(req, res, rest) {
  const user = await requireAdminOnly(req);
  const b = body(req);
  const q = query(req);

  // ---- metrics (admin-scoped: caller's branch only)
  if (rest[0] === 'metrics' && rest.length === 1 && req.method === 'GET') {
    return ok(res, await adminMetrics(user));
  }

  // ---- users (admin-scoped: referred_by = caller.id only)
  if (rest[0] === 'users') {
    if (rest.length === 1 && req.method === 'GET') return ok(res, await listBranchUsers(user, req));
    if (rest.length === 2 && req.method === 'GET') {
      return ok(res, await branchUserDetail(user, decodeURIComponent(rest[1])));
    }
    if (rest.length === 3 && req.method === 'PATCH') {
      const id = decodeURIComponent(rest[1]);
      const action = rest[2];
      if (action === 'toggle-status' || action === 'activate' || action === 'deactivate') {
        return ok(res, await setBranchUserStatus(user, id, action));
      }
    }
  }

  // ---- affiliate-withdrawals (admin-scoped: caller's own requests only)
  if (rest[0] === 'affiliate-withdrawals' && rest.length === 1 && req.method === 'GET') {
    return ok(res, await listOwnAffiliateWithdrawals(user, req));
  }

  // ---- bets settle (manual trigger)
  if (rest[0] === 'bets' && rest[1] === 'settle' && req.method === 'POST') {
    const out = await settleBets({});
    await audit(user.id, 'admin.bets.settle', null, out);
    return ok(res, out);
  }

  // ---- booking codes
  if (rest[0] === 'booking-codes') {
    if (req.method === 'GET') return ok(res, await listBookingCodes(req));
    if (req.method === 'POST') return ok(res, await createBookingCode(user, b), 201);
  }

  // ---- matches
  if (rest[0] === 'matches') {
    if (rest.length === 1) {
      if (req.method === 'GET') return ok(res, await listMatches(req));
      if (req.method === 'POST') return ok(res, await createMatch(user, b, false), 201);
    }
    if (rest[1] === 'auto') {
      if (req.method === 'POST' && rest.length === 2) {
        return ok(res, await createMatch(user, b, true), 201);
      }
      if (req.method === 'GET' && rest.length === 3) {
        return ok(res, await getAdminMatch(decodeURIComponent(rest[2])));
      }
    }
    if (rest.length === 2 && req.method === 'PATCH') {
      return ok(res, await editMatch(user, decodeURIComponent(rest[1]), b));
    }
    if (rest.length === 3) {
      const id = decodeURIComponent(rest[1]);
      const action = rest[2];
      if (action === 'status' && req.method === 'PATCH') {
        return ok(res, await updateMatchStatus(user, id, b));
      }
      if (action === 'score' && req.method === 'PATCH') {
        return ok(res, await updateMatchScore(user, id, b));
      }
      if (action === 'settle' && req.method === 'POST') {
        return ok(res, await settleMatch(user, id));
      }
      if (action === 'lock' && req.method === 'POST') {
        return ok(res, await lockMatch(user, id, b));
      }
      if (action === 'postpone' && req.method === 'POST') {
        return ok(res, await postponeMatch(user, id));
      }
      if (action === 'delete' && req.method === 'POST') {
        return ok(res, await deleteMatch(user, id));
      }
    }
  }

  // ---- deposit queues
  const queueKey = rest[0];
  if (DEPOSIT_QUEUES[queueKey]) {
    if (rest.length === 1 && req.method === 'GET') {
      return ok(res, await queueList(queueKey, req, false));
    }
    if (rest.length === 2 && rest[1] === 'pending' && req.method === 'GET') {
      return ok(res, await queueList(queueKey, req, true));
    }
    if (rest.length === 2 && req.method === 'GET') {
      return ok(res, await queueDetail(queueKey, decodeURIComponent(rest[1])));
    }
    if (rest.length === 3) {
      const id = decodeURIComponent(rest[1]);
      const action = rest[2];
      if (action === 'approve' && req.method === 'POST') {
        return ok(res, await approveQueueDeposit(queueKey, id, user, b));
      }
      if (action === 'reject' && req.method === 'POST') {
        return ok(res, await rejectQueueDeposit(queueKey, id, user, b));
      }
    }
  }

  // ---- affiliate
  if (rest[0] === 'affiliate') {
    if (rest[1] === 'stats' && req.method === 'GET') return ok(res, await affiliateStats(user));
    if (rest[1] === 'links' && req.method === 'GET') return ok(res, await affiliateLinks(user));
    if (rest[1] === 'links' && req.method === 'POST') return ok(res, await createAffiliateLink(user, b), 201);
    if (rest[1] === 'referred-users' && req.method === 'GET') return ok(res, await referredUsers(user));
    if (rest[1] === 'commission' && rest[2] === 'daily-summary' && req.method === 'GET') {
      return ok(res, await commissionDailySummary(user, q));
    }
    if (rest[1] === 'payout-requests' && req.method === 'GET') return ok(res, await ownPayoutRequests(user, req));
    if (rest[1] === 'payout-request' && req.method === 'POST') {
      return ok(res, await requestPayout(user), 201);
    }
  }

  throw new ApiError(404, 'Not found.');
}

module.exports = {
  route,
  // Shared implementations — the /api/super-admin/* twins call these so
  // /api/admin/* and /api/super-admin/* can never drift apart.
  depositWithScreenshot,
  listMatches,
  createMatch,
  getAdminMatch,
  updateMatchStatus,
  updateMatchScore,
  settleMatch,
  editMatch,
  lockMatch,
  postponeMatch,
  deleteMatch,
  listBookingCodes,
  createBookingCode,
  queueList,
  queueDetail,
  approveQueueDeposit,
  rejectQueueDeposit,
};
