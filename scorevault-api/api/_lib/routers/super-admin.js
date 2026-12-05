// /api/super-admin/* (inventory §1.10, 59 rows) — Router lib (explicit route files call route()).
// Super-admin panel (#/super-admin, 26 pages). Roles: SUPER_ADMIN only
// (requireSAOnly). The site owner uses #/site-owner and its own
// /api/site-owner/* endpoints, never this namespace.
//
// Sections: metrics, transactions, audit-log, users, admins,
// commission (daily / depositors / country-report / pay / settle-all /
// payout-requests), payout-requests queue, affiliate-withdrawals,
// gateway (+ keys, branch settings, withdrawal gate, diagnostics),
// messages (owner -> SA), upgrade-chats.
// SA TWINS (role-separation fix, deploy 1) — same implementation as the
// /api/admin/* originals, audit prefix 'super_admin': matches
// (GET/POST, POST /auto, GET /auto/{id}, PATCH /{id}/status|score,
// POST /{id}/settle), booking-codes (GET/POST), and the four deposit
// queues (GET [/pending], GET /{id}, POST /{id}/approve|reject).
//
// FLAGS (see backend-progress.md for the full list):
// - Gateway secret keys are stored as plain settings JSON — NO
//   encryption helper exists. Do NOT put a live key here until the
//   Secure Vault treatment lands. Audit logs never record key values.
// - Commission pay / settle-all / affiliate-withdrawal process are
//   BOOKKEEPING: they mark `commissions` rows PAID and record a
//   commission_payouts row. No wallet is debited — no source wallet
//   for commission payouts is defined in the frontend.
// - Diagnostics endpoints report key presence only; no live provider
//   call is made (no provider credentials exist).
'use strict';
// Router lib: explicit route files under api/ call route(req, res, rest).
// (Was [...all].js; Vercel catch-alls match only one path segment here.)

const crypto = require('node:crypto');
const { sql, ApiError, ok, body, query, pageParams, getSetting, getSettings, num } = require('../db');
const { requireAuth } = require('../auth');
const { hashPassword, uniqueReferralCode, publicUser } = require('../auth');
const { publicDeposit, publicWithdrawal, creditWallet, debitWallet, ensureWallet } = require('../wallet');
const {
  requireSAOnly, audit, setSetting, getUserOr404, publicBet, publicMessage,
  payCommissions, pendingCommissionTotal, DEPOSIT_QUEUES,
} = require('../admin');
// Shared match / booking-code / deposit-queue implementations (one
// implementation behind both /api/admin/* and /api/super-admin/*).
const {
  listMatches, createMatch, getAdminMatch, updateMatchStatus, updateMatchScore,
  settleMatch, editMatch, lockMatch, postponeMatch, deleteMatch,
  listBookingCodes, createBookingCode,
  queueList, queueDetail, approveQueueDeposit, rejectQueueDeposit,
} = require('./admin');

const SITE_URL = (process.env.SITE_URL || 'https://scorevault-rho.vercel.app').replace(/\/$/, '');

const GATEWAY_ENUM = ['AKWAPAY', 'CEDILINK', 'DUOSEND', 'GMP', 'KORAPAY', 'FLUTTERWAVE', 'MANUAL'];
const LIMIT_DEFAULTS = {
  ghMinDeposit: 50, ngMinDeposit: 10000, ghMinStake: 150, ngMinStake: 15000,
  ghMinWithdrawal: 2000, ngMinWithdrawal: 200000,
};

function keyPresence(stored) {
  if (!stored || typeof stored !== 'object') {
    return { secretKeySet: false, secretKeyLast4: null, webhookSecretSet: false };
  }
  const sk = String(stored.secretKey || '');
  return {
    secretKeySet: !!sk,
    secretKeyLast4: sk ? sk.slice(-4) : null,
    webhookSecretSet: !!stored.webhookSecret,
  };
}

function publicPayoutRequest(r) {
  return {
    id: r.id, userId: r.user_id, email: r.user_email || null, kind: r.kind,
    amount: num(r.amount),
    currency: r.currency, status: r.status, reason: r.reason,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

// ---------------------------------------------------------------- metrics
async function metrics() {
  const users = await sql`SELECT COUNT(*) AS c FROM users`;
  const byRole = await sql`SELECT role, COUNT(*) AS c FROM users GROUP BY role`;
  const bets = await sql`SELECT COUNT(*) AS c FROM bets WHERE status = 'OPEN'`;
  const dep = await sql`
    SELECT currency, COALESCE(SUM(credited_amount), 0) AS total, COUNT(*) AS c
    FROM deposits WHERE status = 'APPROVED' GROUP BY currency`;
  const wagered = await sql`SELECT COALESCE(SUM(stake), 0) AS total FROM bets`;
  const pendDep = await sql`SELECT COUNT(*) AS c FROM deposits WHERE status = 'PENDING'`;
  const pendWd = await sql`SELECT COUNT(*) AS c FROM withdrawals WHERE status = 'PENDING'`;
  const roles = {};
  for (const r of byRole) roles[r.role] = Number(r.c);
  const depositsByCurrency = {};
  let totalDeposits = 0;
  for (const r of dep) {
    depositsByCurrency[r.currency] = { total: num(r.total), count: Number(r.c) };
    totalDeposits += Number(r.total);
  }
  return {
    totalUsers: Number(users[0].c),
    usersByRole: roles,
    totalAdmins: roles.ADMIN || 0,
    totalSuperAdmins: roles.SUPER_ADMIN || 0,
    activeBets: Number(bets[0].c),
    totalDeposits,
    depositsByCurrency,
    totalWagered: num(wagered[0].total),
    pendingDeposits: Number(pendDep[0].c),
    pendingWithdrawals: Number(pendWd[0].c),
  };
}

async function depositsByCountry() {
  const rows = await sql`
    SELECT currency, COALESCE(SUM(credited_amount), 0) AS total, COUNT(*) AS c
    FROM deposits WHERE status = 'APPROVED' GROUP BY currency`;
  const todayRows = await sql`
    SELECT currency, COALESCE(SUM(credited_amount), 0) AS total, COUNT(*) AS c
    FROM deposits WHERE status = 'APPROVED' AND created_at::date = CURRENT_DATE
    GROUP BY currency`;
  const monthRows = await sql`
    SELECT currency, COALESCE(SUM(credited_amount), 0) AS total, COUNT(*) AS c
    FROM deposits WHERE status = 'APPROVED'
      AND date_trunc('month', created_at) = date_trunc('month', CURRENT_DATE)
    GROUP BY currency`;
  const wdRows = await sql`
    SELECT currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
    FROM withdrawals WHERE status = 'SETTLED' GROUP BY currency`;
  // The SA dashboard reads the per-country today / all-time / this-month /
  // withdrawals breakdown (R3); `total`/`count` stay for compatibility.
  const out = {
    ghana: { total: 0, count: 0, totalDepositsToday: 0, totalDepositsAllTime: 0, totalDepositsThisMonth: 0, totalWithdrawalsAllTime: 0, totalDepositCount: 0 },
    nigeria: { total: 0, count: 0, totalDepositsToday: 0, totalDepositsAllTime: 0, totalDepositsThisMonth: 0, totalWithdrawalsAllTime: 0, totalDepositCount: 0 },
  };
  const slot = (cur) => (cur === 'NGN' ? 'nigeria' : 'ghana');
  for (const r of rows) {
    out[slot(r.currency)].total = num(r.total);
    out[slot(r.currency)].totalDepositsAllTime = num(r.total);
    out[slot(r.currency)].count = Number(r.c);
    out[slot(r.currency)].totalDepositCount = Number(r.c);
  }
  for (const r of todayRows) out[slot(r.currency)].totalDepositsToday = num(r.total);
  for (const r of monthRows) out[slot(r.currency)].totalDepositsThisMonth = num(r.total);
  for (const r of wdRows) out[slot(r.currency)].totalWithdrawalsAllTime = num(r.total);
  return out;
}

// ------------------------------------------------------------------- users
async function listUsers(req) {
  const { page, size, offset } = pageParams(req, 50, 100);
  const search = String((query(req).search || '')).trim();
  let rows;
  if (search) {
    const like = `%${search}%`;
    rows = await sql`
      SELECT * FROM users
      WHERE email ILIKE ${like} OR first_name ILIKE ${like} OR last_name ILIKE ${like}
        OR phone ILIKE ${like}
      ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
  } else {
    rows = await sql`SELECT * FROM users ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
  }
  return rows.map(publicUser);
}

async function userDetail(id) {
  const u = await getUserOr404(id);
  const wallet = await sql`SELECT * FROM wallets WHERE user_id = ${id}`;
  const out = publicUser(u);
  out.balance = wallet.length ? num(wallet[0].balance) : 0;
  out.currency = wallet.length ? wallet[0].currency : 'GHS';
  return out;
}

async function adjustFunds(user, id, b, dir, auditPrefix) {
  const prefix = auditPrefix || 'super_admin';
  const target = await getUserOr404(id);
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, 'Enter a valid amount.');
  const currency = String(b.currency || 'GHS').toUpperCase();
  const reason = String(b.reason || 'Super Admin adjustment');
  let res;
  if (dir === 'add') {
    res = await creditWallet(id, amount, 'ADMIN_CREDIT', null, { reason, by: user.id });
  } else {
    res = await debitWallet(id, amount, 'ADJUSTMENT', null, { reason, by: user.id });
  }
  await audit(user.id, dir === 'add' ? `${prefix}.user.add_funds` : `${prefix}.user.debit_funds`,
    id, { amount, currency, reason });
  return { balance: res.balance, currency: res.currency };
}

// ------------------------------------------------------------------ admins
async function adminsWithCommission() {
  const rows = await sql`
    SELECT u.*, COALESCE(SUM(CASE WHEN c.status = 'PENDING' THEN c.amount ELSE 0 END), 0) AS pending_commission,
      COALESCE(SUM(CASE WHEN c.status = 'PAID' THEN c.amount ELSE 0 END), 0) AS paid_commission,
      MAX(c.currency) AS commission_currency
    FROM users u LEFT JOIN commissions c ON c.user_id = u.id
    WHERE u.role IN ('ADMIN', 'SUPER_ADMIN')
    GROUP BY u.id ORDER BY u.created_at DESC`;
  return rows.map((u) => {
    const p = publicUser(u);
    p.commissionBalance = num(u.pending_commission);
    p.commissionCurrency = u.commission_currency || 'GHS';
    p.pendingCommission = num(u.pending_commission);
    p.paidCommission = num(u.paid_commission);
    return p;
  });
}

async function createAdmin(user, b) {
  const email = String(b.email || '').trim().toLowerCase();
  const password = String(b.password || '');
  if (!email || !/^\S+@\S+\.\S+$/.test(email)) throw new ApiError(400, 'Enter a valid email.');
  if (password.length < 8) throw new ApiError(400, 'Password must be at least 8 characters.');
  const firstName = String(b.firstName || '').trim();
  const lastName = String(b.lastName || '').trim();
  if (!firstName || !lastName) throw new ApiError(400, 'First and last name are required.');
  let rate = b.commissionRate != null ? Number(b.commissionRate) : null;
  if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
    throw new ApiError(400, 'Commission rate must be between 0 and 100.');
  }
  const existing = await sql`SELECT 1 FROM users WHERE lower(email) = lower(${email})`;
  if (existing.length) throw new ApiError(400, 'An account with this email already exists.');
  const referralCode = await uniqueReferralCode();
  const rows = await sql`
    INSERT INTO users (email, password_hash, first_name, last_name, phone, country,
      role, status, referral_code, commission_rate)
    VALUES (${email}, ${hashPassword(password)}, ${firstName}, ${lastName}, '',
      'GH', 'ADMIN', 'ACTIVE', ${referralCode}, ${rate})
    RETURNING *`;
  await ensureWallet(rows[0].id, 'GHS');
  await audit(user.id, 'super_admin.admin.create', rows[0].id, { email, commissionRate: rate });
  return publicUser(rows[0]);
}

// -------------------------------------------------------------- commission
async function commissionDaily(q) {
  const date = String(q.date || new Date().toISOString().slice(0, 10));
  const adminId = q.adminId || null;
  const rows = adminId
    ? await sql`
        SELECT user_id, currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
        FROM commissions WHERE created_at::date = ${date}::date AND user_id = ${adminId}
        GROUP BY user_id, currency`
    : await sql`
        SELECT user_id, currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
        FROM commissions WHERE created_at::date = ${date}::date
        GROUP BY user_id, currency`;
  const out = [];
  for (const r of rows) {
    const u = await sql`SELECT email, first_name, last_name, commission_rate FROM users WHERE id = ${r.user_id}`;
    // Total deposits that admin's branch took on this day (R3/SA daily
    // detail reads totalDeposits + depositsCount).
    const dep = await sql`
      SELECT COALESCE(SUM(d.credited_amount), 0) AS total
      FROM deposits d JOIN users u2 ON u2.id = d.user_id
      WHERE d.status = 'APPROVED' AND d.created_at::date = ${date}::date
        AND u2.referred_by = ${r.user_id}`;
    out.push({
      adminId: r.user_id,
      adminEmail: u.length ? u[0].email : null,
      adminName: u.length ? `${u[0].first_name} ${u[0].last_name}`.trim() : null,
      commissionPercent: u.length && u[0].commission_rate !== null ? Number(u[0].commission_rate) : null,
      commissionEarned: num(r.total),
      commissionCurrency: r.currency,
      depositsCount: Number(r.c),
      depositCount: Number(r.c),
      totalDeposits: num(dep[0].total),
      date,
    });
  }
  return out;
}

async function commissionDepositors(adminId, q) {
  const date = String(q.date || new Date().toISOString().slice(0, 10));
  const rows = await sql`
    SELECT c.referred_user_id, c.source_deposit_id, c.amount, c.currency, c.rate, c.created_at,
      u.email, u.first_name, u.last_name, d.amount AS deposit_amount
    FROM commissions c
    LEFT JOIN users u ON u.id = c.referred_user_id
    LEFT JOIN deposits d ON d.id = c.source_deposit_id
    WHERE c.user_id = ${adminId} AND c.created_at::date = ${date}::date
    ORDER BY c.created_at DESC`;
  return rows.map((r) => ({
    userId: r.referred_user_id,
    email: r.email,
    name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
    depositAmount: r.deposit_amount === null ? null : num(r.deposit_amount),
    depositId: r.source_deposit_id,
    commissionEarned: num(r.amount),
    commissionCurrency: r.currency,
    rate: num(r.rate),
    date,
  }));
}

async function countryReport(q) {
  const days = Math.min(365, Math.max(1, parseInt(q.days, 10) || 1));
  const rows = await sql`
    SELECT created_at::date AS d, currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
    FROM commissions WHERE created_at >= now() - (${days} || ' days')::interval
    GROUP BY d, currency ORDER BY d DESC`;
  const byDay = {};
  for (const r of rows) {
    const key = String(r.d).slice(0, 10);
    byDay[key] = byDay[key] || { date: key, ghana: { total: 0, count: 0 }, nigeria: { total: 0, count: 0 } };
    const slot = r.currency === 'NGN' ? 'nigeria' : 'ghana';
    byDay[key][slot] = { total: num(r.total), count: Number(r.c) };
  }
  // Per-admin rollup over the same range (R2 — the By admin tab has no
  // other source for range-scoped per-admin commission).
  const adminRows = await sql`
    SELECT user_id, currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
    FROM commissions WHERE created_at >= now() - (${days} || ' days')::interval
    GROUP BY user_id, currency ORDER BY total DESC`;
  const byAdmin = [];
  for (const r of adminRows) {
    const u = await sql`SELECT email, first_name, last_name, commission_rate FROM users WHERE id = ${r.user_id}`;
    byAdmin.push({
      adminId: r.user_id,
      adminEmail: u.length ? u[0].email : null,
      adminName: u.length ? `${u[0].first_name} ${u[0].last_name}`.trim() : null,
      commissionRate: u.length && u[0].commission_rate !== null ? Number(u[0].commission_rate) : null,
      amount: num(r.total),
      currency: r.currency,
      count: Number(r.c),
    });
  }
  return { days, report: Object.values(byDay), byAdmin };
}

async function settleAllPreview() {
  const rows = await sql`
    SELECT user_id, currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
    FROM commissions WHERE status = 'PENDING' GROUP BY user_id, currency`;
  const lines = [];
  let grandTotal = 0;
  for (const r of rows) {
    const u = await sql`SELECT email, first_name, last_name FROM users WHERE id = ${r.user_id}`;
    lines.push({
      adminId: r.user_id,
      adminEmail: u.length ? u[0].email : null,
      adminName: u.length ? `${u[0].first_name} ${u[0].last_name}`.trim() : null,
      amount: num(r.total),
      currency: r.currency,
      count: Number(r.c),
    });
    grandTotal += Number(r.total);
  }
  return { lines, total: round2(grandTotal), count: lines.length };
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

async function settleAll(user) {
  const preview = await settleAllPreview();
  const settled = [];
  for (const line of preview.lines) {
    const out = await payCommissions(line.adminId, line.amount, line.currency, 'settle_all', user.id);
    settled.push({ adminId: line.adminId, amount: line.amount, currency: line.currency, commissionsPaid: out.commissionsPaid });
  }
  await audit(user.id, 'super_admin.commission.settle_all', null, { lines: settled.length });
  return { settled, total: preview.total };
}

// ---------------------------------------------------------------- messages
// Root messages are owner broadcasts (recipient_id NULL) or direct
// messages to one SA. Replies are children (parent_id set). Read state
// for broadcasts lives in message_reads; direct messages use read_at.
async function saMessageList(user) {
  const rows = await sql`
    SELECT m.*,
      (SELECT COUNT(*) FROM messages r WHERE r.parent_id = m.id) AS reply_count,
      (SELECT COUNT(*) FROM message_reads mr WHERE mr.message_id = m.id AND mr.user_id = ${user.id}) AS read_count
    FROM messages m
    WHERE m.parent_id IS NULL AND m.sender_id IN (SELECT id FROM users WHERE role = 'SITE_OWNER')
    ORDER BY m.created_at DESC`;
  return rows.map((r) => {
    const p = publicMessage(r);
    p.unread = Number(r.read_count) === 0 && !r.read_at;
    return p;
  });
}

async function saMessageDetail(user, id) {
  const rows = await sql`SELECT * FROM messages WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Message not found.');
  const msg = rows[0];
  const replies = await sql`
    SELECT m.*, u.email AS sender_email, u.first_name, u.last_name
    FROM messages m LEFT JOIN users u ON u.id = m.sender_id
    WHERE m.parent_id = ${id} ORDER BY m.created_at ASC`;
  const readBy = await sql`
    SELECT u.id, u.email, u.first_name, u.last_name, mr.read_at
    FROM message_reads mr JOIN users u ON u.id = mr.user_id
    WHERE mr.message_id = ${id} ORDER BY mr.read_at ASC`;
  return {
    message: publicMessage(msg),
    replies: replies.map((r) => ({
      ...publicMessage(r),
      senderEmail: r.sender_email,
      senderName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
    })),
    readBy: readBy.map((r) => ({
      superAdminId: r.id,
      superAdminEmail: r.email,
      superAdminName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
      readAt: r.read_at,
    })),
  };
}

async function saMessageRead(user, id) {
  const rows = await sql`SELECT * FROM messages WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Message not found.');
  await sql`
    INSERT INTO message_reads (message_id, user_id) VALUES (${id}, ${user.id})
    ON CONFLICT (message_id, user_id) DO NOTHING`;
  if (rows[0].recipient_id === user.id) {
    await sql`UPDATE messages SET read_at = now() WHERE id = ${id} AND read_at IS NULL`;
  }
  return { read: true };
}

async function saMessageReply(user, id, b) {
  const rows = await sql`SELECT * FROM messages WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Message not found.');
  const bodyText = String(b.body || b.content || '').trim();
  if (!bodyText && !b.attachmentUrl && !b.linkUrl) {
    throw new ApiError(400, 'Write a message first.');
  }
  const ins = await sql`
    INSERT INTO messages (user_id, admin_id, sender_id, recipient_id, parent_id,
      body, msg_type, attachment_url, attachment_name, link_url, direction)
    VALUES (${rows[0].user_id}, ${user.id}, ${user.id}, ${rows[0].sender_id}, ${id},
      ${bodyText || null}, ${String(b.msgType || 'TEXT')}, ${b.attachmentUrl || null},
      ${b.attachmentName || null}, ${b.linkUrl || null}, 'out')
    RETURNING *`;
  await audit(user.id, 'super_admin.message.reply', id, {});
  return publicMessage(ins[0]);
}

async function saUnreadCount(user) {
  const rows = await sql`
    SELECT COUNT(*) AS c FROM messages m
    WHERE m.parent_id IS NULL
      AND m.sender_id IN (SELECT id FROM users WHERE role = 'SITE_OWNER')
      AND NOT EXISTS (SELECT 1 FROM message_reads mr WHERE mr.message_id = m.id AND mr.user_id = ${user.id})`;
  return { unreadCount: Number(rows[0].c) };
}

// ------------------------------------------------------------------ router
// ------------------------------------------------------- phase-2 features
// N1 — SA user delete + role change (USER <-> ADMIN only; promoting to
// SUPER_ADMIN stays owner-only, so SUPER_ADMIN/SITE_OWNER are rejected).
async function deleteUser(user, id) {
  if (String(id) === String(user.id)) throw new ApiError(400, 'You cannot delete your own account.');
  const target = await getUserOr404(id);
  if (target.role === 'SUPER_ADMIN' || target.role === 'SITE_OWNER') {
    throw new ApiError(403, 'Super admins and the site owner cannot be deleted.');
  }
  // FKs without an ON DELETE action would block the delete: clear the
  // reviewer/audit references first, and clear the branch link of users
  // the target referred (they keep their accounts). Everything else
  // cascades (sessions, wallets, transactions, deposits, withdrawals,
  // bets + selections, referrals, commissions, affiliate links, payout
  // requests, messages, upgrade chats, gate cycles, casino sessions).
  await sql`UPDATE users SET referred_by = NULL WHERE referred_by = ${id}`;
  await sql`DELETE FROM commissions WHERE referred_user_id = ${id}`;
  await sql`UPDATE deposits SET reviewed_by = NULL WHERE reviewed_by = ${id}`;
  await sql`UPDATE withdrawals SET reviewed_by = NULL WHERE reviewed_by = ${id}`;
  await sql`UPDATE payout_requests SET reviewed_by = NULL WHERE reviewed_by = ${id}`;
  await sql`UPDATE gateway_requests SET reviewed_by = NULL WHERE reviewed_by = ${id}`;
  await sql`UPDATE audit_log SET actor_id = NULL WHERE actor_id = ${id}`;
  await sql`DELETE FROM users WHERE id = ${id}`;
  await audit(user.id, 'super_admin.user.delete', id, { email: target.email, role: target.role });
  return { deleted: true, id, email: target.email };
}

async function changeUserRole(user, id, b) {
  if (String(id) === String(user.id)) throw new ApiError(400, 'You cannot change your own role.');
  const target = await getUserOr404(id);
  if (target.role === 'SUPER_ADMIN' || target.role === 'SITE_OWNER') {
    throw new ApiError(403, 'Super admin and site owner roles cannot be changed here.');
  }
  const role = String(b.role || '').toUpperCase();
  if (role !== 'USER' && role !== 'ADMIN') {
    throw new ApiError(400, 'Role must be USER or ADMIN. Promoting to SUPER_ADMIN is owner-only.');
  }
  if (role === target.role) return publicUser(target);
  const upd = await sql`
    UPDATE users SET role = ${role}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  await audit(user.id, 'super_admin.user.role', id, { from: target.role, to: role });
  return publicUser(upd[0]);
}

// N4 — Give a bonus. Scope 'one' credits a single account; scope 'all'
// credits every ACTIVE player whose wallet holds the chosen currency
// (wallets are single-currency, so a GHS bonus can only land in GHS
// wallets and an NGN bonus only in NGN wallets). Each credit is a real
// balance change with a `Bonus` ledger row.
async function giveBonus(user, b) {
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, 'Enter a valid bonus amount.');
  const currency = String(b.currency || 'GHS').toUpperCase();
  if (currency !== 'GHS' && currency !== 'NGN') throw new ApiError(400, 'Currency must be GHS or NGN.');
  const note = String(b.note || '').trim().slice(0, 200);
  const scope = String(b.scope || '').toLowerCase();
  let targets = [];
  if (scope === 'one') {
    const target = await getUserOr404(String(b.userId || ''));
    const wallet = await sql`SELECT * FROM wallets WHERE user_id = ${target.id}`;
    const cur = wallet.length ? wallet[0].currency : 'GHS';
    if (cur !== currency) {
      throw new ApiError(400, `This account holds ${cur}, not ${currency}. Pick the account's currency.`);
    }
    targets = [target];
  } else if (scope === 'all') {
    targets = await sql`
      SELECT u.* FROM users u JOIN wallets w ON w.user_id = u.id
      WHERE u.status = 'ACTIVE' AND u.role = 'USER' AND w.currency = ${currency}
      ORDER BY u.created_at ASC`;
  } else {
    throw new ApiError(400, 'Scope must be "one" or "all".');
  }
  if (!targets.length) {
    throw new ApiError(400, scope === 'all'
      ? `No active players hold ${currency}.`
      : 'Account not found.');
  }
  let credited = 0;
  const failed = [];
  for (const t of targets) {
    try {
      await creditWallet(t.id, amount, 'Bonus', null, { note, by: user.id, scope });
      credited++;
    } catch (e) {
      failed.push({ userId: t.id, error: e.message });
    }
  }
  await audit(user.id, 'super_admin.bonus', null,
    { scope, amount, currency, credited, failed: failed.length, note,
      userId: scope === 'one' ? targets[0].id : undefined });
  return { credited, failed: failed.length, amount, currency, scope, note };
}

// N5 — Team badges. GET lists every team on the admin-matches board
// (plus any team with a stored override) with its badge state; POST
// saves an override, an empty logo clears it.
async function listTeamBadges() {
  const rows = await sql`
    SELECT t.team, COUNT(*) AS c FROM (
      SELECT home_team AS team FROM admin_matches
      UNION ALL SELECT away_team FROM admin_matches
    ) t GROUP BY t.team ORDER BY t.team ASC`;
  const overrides = await sql`SELECT * FROM team_badges`;
  const ov = new Map(overrides.map((r) => [r.team, r.logo_url]));
  const out = rows.map((r) => ({
    team: r.team,
    logo: ov.get(r.team) || null,
    override: ov.has(r.team),
    matches: Number(r.c),
  }));
  for (const r of overrides) {
    if (!out.some((o) => o.team === r.team)) {
      out.push({ team: r.team, logo: r.logo_url, override: true, matches: 0 });
    }
  }
  out.sort((a, b) => String(a.team).localeCompare(String(b.team)));
  return out;
}

async function saveTeamBadge(user, b) {
  const team = String(b.team || '').trim();
  if (!team) throw new ApiError(400, 'Enter a team name.');
  const logo = String(b.logo || '').trim();
  if (!logo) {
    await sql`DELETE FROM team_badges WHERE team = ${team}`;
    await audit(user.id, 'super_admin.team_badge.clear', null, { team });
    return { cleared: true, team };
  }
  if (!/^https?:\/\//i.test(logo)) throw new ApiError(400, 'Logo must be an http(s) URL.');
  await sql`
    INSERT INTO team_badges (team, logo_url, updated_by)
    VALUES (${team}, ${logo}, ${user.id})
    ON CONFLICT (team) DO UPDATE SET logo_url = EXCLUDED.logo_url,
      updated_by = EXCLUDED.updated_by, updated_at = now()`;
  await audit(user.id, 'super_admin.team_badge.save', null, { team });
  return { ok: true, team, logo };
}

// N6 — Staff bets list + void. Void is unsettled (OPEN) bets only: the
// stake is refunded to the player's wallet with a ledger row and the
// bet (and its open legs) become VOID. The bet row is claimed first
// (status OPEN -> VOID) so a double-void can only refund once.
async function listBets(req) {
  const { page, size, offset } = pageParams(req, 50, 100);
  const q = query(req);
  const status = String(q.status || '').toUpperCase();
  const search = String(q.search || q.user || '').trim();
  const conds = [];
  const params = [];
  if (['OPEN', 'WON', 'LOST', 'VOID', 'CASHED_OUT'].includes(status)) {
    params.push(status);
    conds.push(`b.status = $${params.length}`);
  }
  if (search) {
    params.push(`%${search}%`);
    conds.push(`(u.email ILIKE $${params.length} OR b.booking_code ILIKE $${params.length} OR b.id::text ILIKE $${params.length})`);
  }
  params.push(size);
  params.push(offset);
  const rows = await sql.query(
    `SELECT b.*, u.email AS user_email FROM bets b
     LEFT JOIN users u ON u.id = b.user_id
     ${conds.length ? `WHERE ${conds.join(' AND ')}` : ''}
     ORDER BY b.placed_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  const out = [];
  for (const bet of rows) {
    const sels = await sql`SELECT * FROM bet_selections WHERE bet_id = ${bet.id} ORDER BY created_at ASC`;
    const p = publicBet(bet, sels);
    p.userId = bet.user_id;
    p.userEmail = bet.user_email || null;
    out.push(p);
  }
  return out;
}

async function voidBet(user, id) {
  const rows = await sql`SELECT * FROM bets WHERE id = ${id}`;
  if (!rows.length) throw new ApiError(404, 'Bet not found.');
  const bet = rows[0];
  const claimed = await sql`
    UPDATE bets SET status = 'VOID', settled_at = now()
    WHERE id = ${id} AND status = 'OPEN' RETURNING *`;
  if (!claimed.length) throw new ApiError(409, 'Only an unsettled (OPEN) bet can be voided.');
  await creditWallet(bet.user_id, Number(bet.stake), 'ADJUSTMENT', bet.id,
    { voidRefund: true, betId: bet.id, by: user.id });
  await sql`UPDATE bet_selections SET status = 'VOID' WHERE bet_id = ${id} AND status = 'OPEN'`;
  await audit(user.id, 'super_admin.bet.void', id,
    { userId: bet.user_id, stake: Number(bet.stake), currency: bet.currency });
  return { id, status: 'VOID', refunded: Number(bet.stake), currency: bet.currency };
}

// N7a — Admin invites: timed, one-time, single-use. The link points at
// the register page with ?invite=<token>; POST /api/auth/register
// consumes a valid token and creates an ADMIN instead of a USER.
async function listAdminInvites() {
  const rows = await sql`
    SELECT i.*, u.email AS creator_email FROM admin_invites i
    LEFT JOIN users u ON u.id = i.created_by
    ORDER BY i.created_at DESC LIMIT 100`;
  const now = Date.now();
  return rows.map((r) => ({
    id: r.id,
    token: r.token,
    email: r.email,
    createdBy: r.created_by,
    creatorEmail: r.creator_email,
    expiresAt: r.expires_at,
    usedAt: r.used_at,
    usedBy: r.used_by,
    createdAt: r.created_at,
    status: r.used_at ? 'USED' : (new Date(r.expires_at).getTime() < now ? 'EXPIRED' : 'PENDING'),
    link: `${SITE_URL}/#/register?invite=${r.token}`,
  }));
}

async function mintAdminInvite(user, b) {
  const email = String(b.email || '').trim().toLowerCase() || null;
  const hours = b.expiresHours != null ? Number(b.expiresHours) : 48;
  if (!Number.isFinite(hours) || hours < 1 || hours > 720) {
    throw new ApiError(400, 'Expiry must be 1–720 hours.');
  }
  const token = crypto.randomBytes(24).toString('hex');
  const expiresAt = new Date(Date.now() + hours * 3600 * 1000).toISOString();
  const rows = await sql`
    INSERT INTO admin_invites (token, created_by, email, expires_at)
    VALUES (${token}, ${user.id}, ${email}, ${expiresAt}) RETURNING *`;
  await audit(user.id, 'super_admin.admin_invite.mint', rows[0].id, { email, expiresHours: hours });
  return {
    id: rows[0].id, token, email, expiresAt, status: 'PENDING',
    link: `${SITE_URL}/#/register?invite=${token}`,
  };
}

// N8 — Player support threads. The messages table already carries
// player messages (user_id = the player, sender_id = the player for
// roots); a thread is one player, anchored on their latest root
// message. Replies from the SA are children of that root.
async function supportThreads() {
  const players = await sql`
    SELECT DISTINCT ON (m.user_id) m.user_id, u.email, u.first_name, u.last_name,
      m.id AS anchor_id, m.created_at AS first_at
    FROM messages m JOIN users u ON u.id = m.user_id
    WHERE m.parent_id IS NULL AND m.sender_id = m.user_id
      AND m.sender_id IN (SELECT id FROM users WHERE role = 'USER')
    ORDER BY m.user_id, m.created_at DESC`;
  const out = [];
  for (const p of players) {
    const last = await sql`
      SELECT body, created_at FROM messages
      WHERE (user_id = ${p.user_id} AND parent_id IS NULL)
         OR parent_id IN (SELECT id FROM messages WHERE user_id = ${p.user_id} AND parent_id IS NULL)
      ORDER BY created_at DESC LIMIT 1`;
    const unread = await sql`
      SELECT COUNT(*) AS c FROM messages
      WHERE user_id = ${p.user_id} AND parent_id IS NULL
        AND sender_id = ${p.user_id} AND read_at IS NULL`;
    out.push({
      userId: p.user_id,
      playerEmail: p.email,
      playerName: `${p.first_name || ''} ${p.last_name || ''}`.trim(),
      threadId: p.anchor_id,
      lastMessage: last.length ? last[0].body : null,
      lastAt: last.length ? last[0].created_at : p.first_at,
      unreadCount: Number(unread[0].c),
      createdAt: p.first_at,
    });
  }
  out.sort((a, b) => new Date(b.lastAt) - new Date(a.lastAt));
  return out;
}

async function supportThread(user, userId) {
  const target = await getUserOr404(userId);
  const rows = await sql`
    SELECT m.*, u.email AS sender_email, u.first_name, u.last_name
    FROM messages m LEFT JOIN users u ON u.id = m.sender_id
    WHERE (m.user_id = ${userId} AND m.parent_id IS NULL)
       OR m.parent_id IN (SELECT id FROM messages WHERE user_id = ${userId} AND parent_id IS NULL)
    ORDER BY m.created_at ASC`;
  await sql`
    UPDATE messages SET read_at = now()
    WHERE user_id = ${userId} AND parent_id IS NULL
      AND sender_id = ${userId} AND read_at IS NULL`;
  return {
    userId,
    playerEmail: target.email,
    playerName: `${target.first_name || ''} ${target.last_name || ''}`.trim(),
    messages: rows.map((r) => ({
      ...publicMessage(r),
      senderEmail: r.sender_email,
      senderName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
      fromPlayer: String(r.sender_id) === String(userId),
    })),
  };
}

async function supportReply(user, b) {
  const userId = String(b.userId || '');
  const bodyText = String(b.body || b.content || '').trim();
  if (!userId) throw new ApiError(400, 'Pick a player to reply to.');
  if (!bodyText) throw new ApiError(400, 'Write a message first.');
  if (bodyText.length > 2000) throw new ApiError(400, 'Message is too long (max 2000 characters).');
  await getUserOr404(userId);
  const anchor = await sql`
    SELECT id FROM messages WHERE user_id = ${userId} AND parent_id IS NULL
    ORDER BY created_at DESC LIMIT 1`;
  if (!anchor.length) throw new ApiError(404, 'This player has not messaged support yet.');
  const ins = await sql`
    INSERT INTO messages (user_id, admin_id, sender_id, recipient_id, parent_id,
      body, msg_type, direction)
    VALUES (${userId}, ${user.id}, ${user.id}, ${userId}, ${anchor[0].id},
      ${bodyText}, 'TEXT', 'out')
    RETURNING *`;
  await audit(user.id, 'super_admin.support.reply', userId, { threadId: anchor[0].id });
  return publicMessage(ins[0]);
}

// ------------------------------------------------------------------ router
async function route(req, res, rest) {
  const user = await requireSAOnly(req);
  const b = body(req);
  const q = query(req);

  // ---- metrics
  if (rest[0] === 'metrics' && rest.length === 1 && req.method === 'GET') {
    return ok(res, await metrics());
  }
  if (rest[0] === 'metrics' && rest[1] === 'deposits' && rest[2] === 'by-country' && req.method === 'GET') {
    return ok(res, await depositsByCountry());
  }

  // ---- matches (SA twins of /api/admin/matches — same implementation,
  // audit prefix 'super_admin', behind requireSAOnly at route() top)
  if (rest[0] === 'matches') {
    if (rest.length === 1) {
      if (req.method === 'GET') return ok(res, await listMatches(req));
      if (req.method === 'POST') return ok(res, await createMatch(user, b, false, 'super_admin'), 201);
    }
    if (rest[1] === 'auto') {
      if (req.method === 'POST' && rest.length === 2) {
        return ok(res, await createMatch(user, b, true, 'super_admin'), 201);
      }
      if (req.method === 'GET' && rest.length === 3) {
        return ok(res, await getAdminMatch(decodeURIComponent(rest[2])));
      }
    }
    if (rest.length === 2 && req.method === 'PATCH') {
      return ok(res, await editMatch(user, decodeURIComponent(rest[1]), b, 'super_admin'));
    }
    if (rest.length === 3) {
      const id = decodeURIComponent(rest[1]);
      const action = rest[2];
      if (action === 'status' && req.method === 'PATCH') {
        return ok(res, await updateMatchStatus(user, id, b, 'super_admin'));
      }
      if (action === 'score' && req.method === 'PATCH') {
        return ok(res, await updateMatchScore(user, id, b, 'super_admin'));
      }
      if (action === 'settle' && req.method === 'POST') {
        return ok(res, await settleMatch(user, id, 'super_admin'));
      }
      if (action === 'lock' && req.method === 'POST') {
        return ok(res, await lockMatch(user, id, b, 'super_admin'));
      }
      if (action === 'postpone' && req.method === 'POST') {
        return ok(res, await postponeMatch(user, id, 'super_admin'));
      }
      if (action === 'delete' && req.method === 'POST') {
        return ok(res, await deleteMatch(user, id, 'super_admin'));
      }
    }
  }

  // ---- bonus (N4)
  if (rest[0] === 'bonus' && req.method === 'POST') {
    return ok(res, await giveBonus(user, b), 201);
  }

  // ---- team badges (N5)
  if (rest[0] === 'team-badges') {
    if (req.method === 'GET') return ok(res, await listTeamBadges());
    if (req.method === 'POST') return ok(res, await saveTeamBadge(user, b));
  }

  // ---- staff bets (N6)
  if (rest[0] === 'bets') {
    if (rest.length === 1 && req.method === 'GET') return ok(res, await listBets(req));
    if (rest.length === 3 && rest[2] === 'void' && req.method === 'POST') {
      return ok(res, await voidBet(user, decodeURIComponent(rest[1])));
    }
  }

  // ---- admin invites (N7a)
  if (rest[0] === 'admin-invites') {
    if (req.method === 'GET') return ok(res, await listAdminInvites());
    if (req.method === 'POST') return ok(res, await mintAdminInvite(user, b), 201);
  }

  // ---- player support threads (N8)
  if (rest[0] === 'support') {
    if (rest.length === 1 && req.method === 'GET') return ok(res, await supportThreads());
    if (rest.length === 2 && req.method === 'GET') {
      return ok(res, await supportThread(user, decodeURIComponent(rest[1])));
    }
    if (rest.length === 1 && req.method === 'POST') return ok(res, await supportReply(user, b), 201);
  }

  // ---- booking codes (SA twins of /api/admin/booking-codes)
  if (rest[0] === 'booking-codes') {
    if (req.method === 'GET') return ok(res, await listBookingCodes(req));
    if (req.method === 'POST') return ok(res, await createBookingCode(user, b, 'super_admin'), 201);
  }

  // ---- deposit queues (SA twins of the /api/admin/* queues — same
  // per-queue creditField and list/approve/reject/detail semantics)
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

  // ---- transactions
  if (rest[0] === 'transactions' && req.method === 'GET') {
    const { page, size, offset } = pageParams(req, 50, 100);
    const rows = await sql`
      SELECT t.*, u.email AS user_email FROM transactions t
      LEFT JOIN users u ON u.id = t.user_id
      ORDER BY t.created_at DESC LIMIT ${size} OFFSET ${offset}`;
    return ok(res, rows.map((r) => ({
      id: r.id, userId: r.user_id, userEmail: r.user_email, kind: r.kind,
      amount: num(r.amount), currency: r.currency, ref: r.ref,
      status: r.status, meta: r.meta, createdAt: r.created_at,
    })));
  }

  // ---- audit log
  if (rest[0] === 'audit-log' && req.method === 'GET') {
    const { page, size, offset } = pageParams(req, 50, 100);
    const rows = await sql`
      SELECT a.*, u.email AS actor_email FROM audit_log a
      LEFT JOIN users u ON u.id = a.actor_id
      ORDER BY a.created_at DESC LIMIT ${size} OFFSET ${offset}`;
    return ok(res, rows.map((r) => ({
      id: r.id, actorId: r.actor_id, actorEmail: r.actor_email, action: r.action,
      target: r.target, meta: r.meta, createdAt: r.created_at,
    })));
  }

  // ---- users
  if (rest[0] === 'users') {
    if (rest.length === 1 && req.method === 'GET') return ok(res, await listUsers(req));
    if (rest.length === 2 && req.method === 'GET') return ok(res, await userDetail(decodeURIComponent(rest[1])));
    if (rest.length === 3 && req.method === 'GET') {
      const id = decodeURIComponent(rest[1]);
      await getUserOr404(id);
      const { page, size, offset } = pageParams(req, 50, 100);
      if (rest[2] === 'deposits') {
        const rows = await sql`
          SELECT * FROM deposits WHERE user_id = ${id}
          ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
        return ok(res, rows.map(publicDeposit));
      }
      if (rest[2] === 'withdrawals') {
        const rows = await sql`
          SELECT * FROM withdrawals WHERE user_id = ${id}
          ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
        return ok(res, rows.map(publicWithdrawal));
      }
      if (rest[2] === 'bets') {
        const bets = await sql`
          SELECT * FROM bets WHERE user_id = ${id}
          ORDER BY placed_at DESC LIMIT ${size} OFFSET ${offset}`;
        const out = [];
        for (const bet of bets) {
          const sels = await sql`SELECT * FROM bet_selections WHERE bet_id = ${bet.id} ORDER BY created_at ASC`;
          out.push(publicBet(bet, sels));
        }
        return ok(res, out);
      }
    }
    if (rest.length === 3 && req.method === 'POST') {
      const id = decodeURIComponent(rest[1]);
      if (rest[2] === 'add-funds') return ok(res, await adjustFunds(user, id, b, 'add'));
      if (rest[2] === 'debit-funds') return ok(res, await adjustFunds(user, id, b, 'debit'));
      if (rest[2] === 'delete') return ok(res, await deleteUser(user, id));
      if (rest[2] === 'role') return ok(res, await changeUserRole(user, id, b));
    }
  }

  // ---- admins
  if (rest[0] === 'admins') {
    if (rest.length === 1 && req.method === 'GET') {
      const rows = await sql`
        SELECT * FROM users WHERE role = 'ADMIN' ORDER BY created_at DESC`;
      return ok(res, rows.map(publicUser));
    }
    if (rest[1] === 'with-commission') {
      if (rest.length === 2 && req.method === 'GET') return ok(res, await adminsWithCommission());
      if (rest.length === 2 && req.method === 'POST') return ok(res, await createAdmin(user, b), 201);
    }
    if (rest.length === 2 && req.method === 'GET') {
      return ok(res, await userDetail(decodeURIComponent(rest[1])));
    }
    if (rest.length === 3 && req.method === 'GET' && rest[2] === 'referred-users') {
      const id = decodeURIComponent(rest[1]);
      const rows = await sql`
        SELECT * FROM users WHERE referred_by = ${id} ORDER BY created_at DESC`;
      return ok(res, rows.map(publicUser));
    }
    if (rest.length === 3 && rest[2] === 'commission-rate' && req.method === 'PATCH') {
      const id = decodeURIComponent(rest[1]);
      const rate = Number(b.commissionRate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        throw new ApiError(400, 'Commission rate must be between 0 and 100.');
      }
      await getUserOr404(id);
      const upd = await sql`
        UPDATE users SET commission_rate = ${rate}, updated_at = now()
        WHERE id = ${id} RETURNING *`;
      await audit(user.id, 'super_admin.admin.commission_rate', id, { commissionRate: rate });
      return ok(res, publicUser(upd[0]));
    }
    if (rest.length === 3 && req.method === 'PATCH'
        && (rest[2] === 'activate' || rest[2] === 'deactivate')) {
      // N7b — per-admin activate/deactivate. (The v1 toggle-status
      // endpoint is for users, not admins; admins get their own here.)
      const id = decodeURIComponent(rest[1]);
      const target = await getUserOr404(id);
      if (target.role !== 'ADMIN') throw new ApiError(404, 'Admin not found.');
      const status = rest[2] === 'activate' ? 'ACTIVE' : 'SUSPENDED';
      const upd = await sql`
        UPDATE users SET status = ${status}, updated_at = now()
        WHERE id = ${id} RETURNING *`;
      await audit(user.id, `super_admin.admin.${rest[2]}`, id, { status });
      return ok(res, publicUser(upd[0]));
    }
    if (rest.length === 3 && rest[2] === 'add-funds' && req.method === 'POST') {
      return ok(res, await adjustFunds(user, decodeURIComponent(rest[1]), b, 'add'));
    }
  }

  // ---- commission
  if (rest[0] === 'commission') {
    if (rest[1] === 'daily' && rest.length === 2 && req.method === 'GET') {
      return ok(res, await commissionDaily(q));
    }
    if (rest[1] === 'daily' && rest.length === 4 && rest[3] === 'depositors' && req.method === 'GET') {
      return ok(res, await commissionDepositors(decodeURIComponent(rest[2]), q));
    }
    if (rest[1] === 'country-report' && rest[2] === 'daily' && req.method === 'GET') {
      return ok(res, await countryReport(q));
    }
    if (rest[1] === 'admins' && rest.length === 4 && rest[3] === 'pay' && req.method === 'POST') {
      const adminId = decodeURIComponent(rest[2]);
      await getUserOr404(adminId);
      const amount = Number(q.amount ?? b.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, 'Enter a valid amount.');
      const totals = await pendingCommissionTotal(adminId);
      const totalPending = totals.reduce((a, t) => a + t.total, 0);
      if (totalPending <= 0) throw new ApiError(400, 'This admin has no pending commission.');
      const effective = Math.min(amount, totalPending);
      const currency = totals[0].currency || 'GHS';
      const out = await payCommissions(adminId, effective, currency, 'pay', user.id);
      await audit(user.id, 'super_admin.commission.pay', adminId, { amount: effective, currency });
      return ok(res, { paid: effective, currency, commissionsPaid: out.commissionsPaid });
    }
    if (rest[1] === 'settle-all' && rest[2] === 'preview' && req.method === 'GET') {
      return ok(res, await settleAllPreview());
    }
    if (rest[1] === 'settle-all' && rest.length === 2 && req.method === 'POST') {
      return ok(res, await settleAll(user));
    }
    if (rest[1] === 'payout-requests' && rest[2] === 'balance' && req.method === 'GET') {
      const totals = await pendingCommissionTotal(user.id);
      const balance = totals.reduce((a, t) => a + t.total, 0);
      const all = await sql`
        SELECT status, COALESCE(SUM(amount), 0) AS total FROM commissions
        WHERE user_id = ${user.id} GROUP BY status`;
      let earned = 0, paid = 0;
      for (const r of all) { earned += Number(r.total); if (r.status === 'PAID') paid += Number(r.total); }
      const pendReq = await sql`
        SELECT 1 FROM payout_requests WHERE user_id = ${user.id} AND status = 'PENDING' LIMIT 1`;
      const me = await sql`SELECT commission_rate FROM users WHERE id = ${user.id}`;
      const defRate = await getSetting('commission_rate_default');
      return ok(res, {
        balance, currency: totals[0] ? totals[0].currency : 'GHS',
        pendingCommission: totals,
        hasPendingRequest: pendReq.length > 0,
        totalEarnedLifetime: earned,
        totalPaidOutLifetime: paid,
        commissionRate: me.length && me[0].commission_rate !== null
          ? Number(me[0].commission_rate) : Number(defRate ?? 60),
      });
    }
    if (rest[1] === 'payout-requests' && rest.length === 2 && req.method === 'GET') {
      const { page, size, offset } = pageParams(req, 50, 100);
      const rows = await sql`
        SELECT pr.*, u.email AS user_email FROM payout_requests pr
        LEFT JOIN users u ON u.id = pr.user_id
        WHERE pr.user_id = ${user.id}
        ORDER BY pr.created_at DESC LIMIT ${size} OFFSET ${offset}`;
      return ok(res, rows.map(publicPayoutRequest));
    }
    if (rest[1] === 'payout-requests' && rest.length === 2 && req.method === 'POST') {
      const totals = await pendingCommissionTotal(user.id);
      const total = totals.reduce((a, t) => a + t.total, 0);
      if (!(total > 0)) throw new ApiError(400, 'No pending commission to withdraw.');
      const rows = await sql`
        INSERT INTO payout_requests (user_id, kind, amount, currency, status)
        VALUES (${user.id}, 'payout', ${total}, ${totals[0].currency || 'GHS'}, 'PENDING')
        RETURNING *`;
      await audit(user.id, 'super_admin.commission.payout_request', rows[0].id, { amount: total });
      return ok(res, publicPayoutRequest(rows[0]), 201);
    }
  }

  // ---- payout-requests queue (SA review)
  if (rest[0] === 'payout-requests') {
    if (rest.length === 1 && req.method === 'GET') {
      const { page, size, offset } = pageParams(req, 50, 100);
      const rows = await sql`
        SELECT pr.*, u.email AS user_email FROM payout_requests pr
        LEFT JOIN users u ON u.id = pr.user_id
        ORDER BY pr.created_at DESC LIMIT ${size} OFFSET ${offset}`;
      return ok(res, rows.map(publicPayoutRequest));
    }
    if (rest.length === 3 && req.method === 'POST') {
      const id = decodeURIComponent(rest[1]);
      const action = rest[2];
      if (action === 'mark-paid') {
        // R5: an APPROVED request becomes PAID once the money has actually
        // been sent off-platform. Bookkeeping only — same convention as
        // approve/reject and the commission pay endpoints: no wallet is
        // debited; the payment itself moves by manual transfer.
        const rows = await sql`SELECT * FROM payout_requests WHERE id = ${id}`;
        if (!rows.length) throw new ApiError(404, 'Payout request not found.');
        if (rows[0].status !== 'APPROVED') {
          throw new ApiError(409, 'Only an approved request can be marked paid.');
        }
        const upd = await sql`
          UPDATE payout_requests SET status = 'PAID', reviewed_by = ${user.id},
            updated_at = now() WHERE id = ${id} RETURNING *`;
        await audit(user.id, 'super_admin.payout_request.mark_paid', id,
          { amount: Number(rows[0].amount), currency: rows[0].currency, kind: rows[0].kind });
        return ok(res, publicPayoutRequest(upd[0]));
      }
      if (action === 'approve' || action === 'reject') {
        const rows = await sql`SELECT * FROM payout_requests WHERE id = ${id}`;
        if (!rows.length) throw new ApiError(404, 'Payout request not found.');
        if (rows[0].status !== 'PENDING') throw new ApiError(409, 'Request is not pending.');
        const reason = String(b.reason || '').trim();
        if (action === 'reject' && !reason) throw new ApiError(400, 'A reason is required to reject.');
        const upd = await sql`
          UPDATE payout_requests SET status = ${action === 'approve' ? 'APPROVED' : 'REJECTED'},
            reason = ${reason || null}, reviewed_by = ${user.id}, updated_at = now()
          WHERE id = ${id} RETURNING *`;
        await audit(user.id, `super_admin.payout_request.${action}`, id, { reason });
        return ok(res, publicPayoutRequest(upd[0]));
      }
    }
  }

  // ---- affiliate-withdrawals queue
  if (rest[0] === 'affiliate-withdrawals') {
    if (rest.length === 1 && req.method === 'GET') {
      const { page, size, offset } = pageParams(req, 50, 100);
      const rows = await sql`
        SELECT pr.*, u.email AS user_email FROM payout_requests pr
        LEFT JOIN users u ON u.id = pr.user_id
        WHERE pr.kind = 'affiliate_withdrawal'
        ORDER BY pr.created_at DESC LIMIT ${size} OFFSET ${offset}`;
      return ok(res, rows.map(publicPayoutRequest));
    }
    if (rest.length === 3 && req.method === 'POST') {
      const id = decodeURIComponent(rest[1]);
      const action = rest[2];
      const rows = await sql`
        SELECT * FROM payout_requests WHERE id = ${id} AND kind = 'affiliate_withdrawal'`;
      if (!rows.length) throw new ApiError(404, 'Affiliate withdrawal not found.');
      if (rows[0].status !== 'PENDING') throw new ApiError(409, 'Request is not pending.');
      if (action === 'process') {
        const out = await payCommissions(rows[0].user_id, Number(rows[0].amount),
          rows[0].currency, 'affiliate_withdrawal', user.id);
        const upd = await sql`
          UPDATE payout_requests SET status = 'PROCESSED', reviewed_by = ${user.id},
            updated_at = now() WHERE id = ${id} RETURNING *`;
        await audit(user.id, 'super_admin.affiliate_withdrawal.process', id,
          { amount: Number(rows[0].amount), commissionsPaid: out.commissionsPaid });
        return ok(res, publicPayoutRequest(upd[0]));
      }
      if (action === 'reject') {
        const reason = String(b.reason || '').trim();
        if (!reason) throw new ApiError(400, 'A reason is required to reject.');
        const upd = await sql`
          UPDATE payout_requests SET status = 'REJECTED', reason = ${reason},
            reviewed_by = ${user.id}, updated_at = now() WHERE id = ${id} RETURNING *`;
        await audit(user.id, 'super_admin.affiliate_withdrawal.reject', id, { reason });
        return ok(res, publicPayoutRequest(upd[0]));
      }
    }
  }

  // ---- gateway
  if (rest[0] === 'gateway') {
    if (rest.length === 1 && req.method === 'GET') {
      const s = await getSettings([
        'gh_gateway', 'ng_gateway', 'ng_manual_bank', 'gh_manual_momo',
        'gh_manual_momo_enabled', 'ghana_keys', 'cedilink_keys', 'duosend_keys',
        'deposits_enabled', 'withdrawal_gate',
      ]);
      const pending = await sql`
        SELECT * FROM gateway_requests WHERE status = 'PENDING'
        ORDER BY created_at DESC LIMIT 1`;
      return ok(res, {
        active: {
          ghGateway: s.gh_gateway,
          ngGateway: s.ng_gateway,
          ngManualBank: s.ng_manual_bank,
          ghManualMomo: s.gh_manual_momo,
          ghManualMomoEnabled: !!s.gh_manual_momo_enabled,
        },
        withdrawalGate: s.withdrawal_gate || 'THREE_TIME',
        pendingRequest: pending.length ? {
          id: pending[0].id, superAdminId: pending[0].super_admin_id,
          ghGateway: pending[0].gh_gateway, ngGateway: pending[0].ng_gateway,
          status: pending[0].status, createdAt: pending[0].created_at,
        } : null,
        ghanaKeys: keyPresence(s.ghana_keys),
        cediLinkKeys: keyPresence(s.cedilink_keys),
        duoSendKeys: keyPresence(s.duosend_keys),
        depositsEnabled: s.deposits_enabled !== false,
      });
    }
    if (rest[1] === 'requests' && req.method === 'POST') {
      const gh = b.ghGateway ? String(b.ghGateway).toUpperCase() : null;
      const ng = b.ngGateway ? String(b.ngGateway).toUpperCase() : null;
      if (!gh && !ng) throw new ApiError(400, 'Request at least one gateway change.');
      for (const g of [gh, ng]) if (g && !GATEWAY_ENUM.includes(g)) throw new ApiError(400, 'Invalid gateway.');
      const rows = await sql`
        INSERT INTO gateway_requests (super_admin_id, gh_gateway, ng_gateway)
        VALUES (${user.id}, ${gh}, ${ng}) RETURNING *`;
      await audit(user.id, 'super_admin.gateway.request', rows[0].id, { ghGateway: gh, ngGateway: ng });
      return ok(res, { id: rows[0].id, status: 'PENDING' }, 201);
    }
    if (rest[1] === 'direct' && req.method === 'PUT') {
      const gh = b.ghGateway ? String(b.ghGateway).toUpperCase() : null;
      const ng = b.ngGateway ? String(b.ngGateway).toUpperCase() : null;
      if (!gh && !ng) throw new ApiError(400, 'Nothing to set.');
      for (const g of [gh, ng]) if (g && !GATEWAY_ENUM.includes(g)) throw new ApiError(400, 'Invalid gateway.');
      if (gh) await setSetting('gh_gateway', gh);
      if (ng) await setSetting('ng_gateway', ng);
      await audit(user.id, 'super_admin.gateway.direct', null, { ghGateway: gh, ngGateway: ng });
      return ok(res, { ghGateway: gh, ngGateway: ng });
    }
    if (rest[1] === 'deposits-enabled' && req.method === 'PUT') {
      if (typeof b.enabled !== 'boolean') throw new ApiError(400, 'enabled must be a boolean.');
      await setSetting('deposits_enabled', b.enabled);
      await audit(user.id, 'super_admin.gateway.deposits_enabled', null, { enabled: b.enabled });
      return ok(res, { enabled: b.enabled });
    }
    if (rest[1] === 'withdrawal-gate' && req.method === 'PUT') {
      const gate = String(b.withdrawalGate || '').toUpperCase();
      if (gate !== 'THREE_TIME' && gate !== 'BAR') throw new ApiError(400, 'withdrawalGate must be THREE_TIME or BAR.');
      await setSetting('withdrawal_gate', gate);
      await audit(user.id, 'super_admin.gateway.withdrawal_gate', null, { withdrawalGate: gate });
      return ok(res, { withdrawalGate: gate });
    }
    if (rest[1] === 'commission-default' && req.method === 'PUT') {
      // N9 — site-wide commission default % (settings key
      // commission_rate_default). Read at deposit time as the fallback
      // when an admin has no per-admin override; previously no SA UI
      // edited it. Validated 0–100 like the per-admin rate.
      const rate = Number(b.rate ?? b.commissionRate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        throw new ApiError(400, 'Commission rate must be between 0 and 100.');
      }
      await setSetting('commission_rate_default', rate);
      await audit(user.id, 'super_admin.gateway.commission_default', null, { rate });
      return ok(res, { commissionRateDefault: rate });
    }
    if (rest[1] === 'branch-settings') {
      if (req.method === 'GET') {
        const limits = (await getSetting('limits')) || {};
        const defRate = await getSetting('commission_rate_default');
        return ok(res, {
          ...LIMIT_DEFAULTS, ...limits,
          commissionRateDefault: Number(defRate ?? 60),
        });
      }
      if (req.method === 'PUT') {
        if (b.clear) {
          await setSetting('limits', LIMIT_DEFAULTS);
          await audit(user.id, 'super_admin.gateway.branch_settings.clear', null, {});
          return ok(res, { message: 'Branch settings reset to defaults.', ...LIMIT_DEFAULTS });
        }
        const limits = (await getSetting('limits')) || {};
        const next = { ...LIMIT_DEFAULTS, ...limits };
        for (const k of Object.keys(LIMIT_DEFAULTS)) {
          if (b[k] === null || b[k] === undefined) continue;
          const v = Number(b[k]);
          if (!Number.isFinite(v) || v < 0) throw new ApiError(400, `${k} must be a positive number.`);
          next[k] = v;
        }
        await setSetting('limits', next);
        await audit(user.id, 'super_admin.gateway.branch_settings', null, next);
        return ok(res, { message: 'Settings saved.', ...next });
      }
    }
    if (rest[1] === 'gh-manual-momo' && !rest[2] && req.method === 'PUT') {
      const v = {
        merchantId: String(b.merchantId || '').trim(),
        merchantName: String(b.merchantName || '').trim(),
        accountName: String(b.accountName || '').trim(),
      };
      if (!v.merchantId || !v.merchantName || !v.accountName) {
        throw new ApiError(400, 'Merchant ID, merchant name and account name are required.');
      }
      await setSetting('gh_manual_momo', v);
      await audit(user.id, 'super_admin.gateway.gh_manual_momo', null, {});
      return ok(res, { saved: true });
    }
    if (rest[1] === 'gh-manual-momo' && rest[2] === 'toggle' && req.method === 'PUT') {
      if (typeof b.enabled !== 'boolean') throw new ApiError(400, 'enabled must be a boolean.');
      await setSetting('gh_manual_momo_enabled', b.enabled);
      await audit(user.id, 'super_admin.gateway.gh_manual_momo.toggle', null, { enabled: b.enabled });
      return ok(res, { enabled: b.enabled });
    }
    if (rest[1] === 'ng-manual-bank' && req.method === 'PUT') {
      const v = {
        bankName: String(b.bankName || '').trim(),
        accountNumber: String(b.accountNumber || '').trim(),
        accountName: String(b.accountName || '').trim(),
      };
      if (!v.bankName || !v.accountNumber || !v.accountName) {
        throw new ApiError(400, 'Bank name, account number and account name are required.');
      }
      await setSetting('ng_manual_bank', v);
      await audit(user.id, 'super_admin.gateway.ng_manual_bank', null, {});
      return ok(res, { saved: true });
    }
    const keyRoutes = { 'ghana-keys': 'ghana_keys', 'cedilink-keys': 'cedilink_keys', 'duosend-keys': 'duosend_keys' };
    if (keyRoutes[rest[1]] && req.method === 'PUT') {
      // FLAG: keys are stored as plain settings JSON. No encryption
      // helper exists; do not put a live key here until the Secure
      // Vault treatment lands. Values are never audit-logged.
      if (b.clear) {
        await setSetting(keyRoutes[rest[1]], null);
        await audit(user.id, `super_admin.gateway.${rest[1]}.clear`, null, {});
        return ok(res, { cleared: true });
      }
      const v = {
        secretKey: String(b.secretKey || '').trim(),
        webhookSecret: String(b.webhookSecret || '').trim(),
      };
      if (!v.secretKey) throw new ApiError(400, 'Secret key is required.');
      await setSetting(keyRoutes[rest[1]], v);
      await audit(user.id, `super_admin.gateway.${rest[1]}.set`, null, {});
      return ok(res, { saved: true });
    }
    if ((rest[1] === 'cedilink' || rest[1] === 'duosend') && rest[2] === 'diagnostics' && req.method === 'GET') {
      const key = rest[1] === 'cedilink' ? 'cedilink_keys' : 'duosend_keys';
      const stored = await getSetting(key);
      const presence = keyPresence(stored);
      return ok(res, {
        gateway: rest[1].toUpperCase(),
        ...presence,
        configured: presence.secretKeySet,
        note: 'Presence only — no live provider check is made (no provider credentials are verified server-side).',
      });
    }
  }

  // ---- messages
  if (rest[0] === 'messages') {
    if (rest.length === 1 && req.method === 'GET') return ok(res, await saMessageList(user));
    if (rest[1] === 'unread-count' && req.method === 'GET') return ok(res, await saUnreadCount(user));
    if (rest.length === 2 && req.method === 'GET') {
      return ok(res, await saMessageDetail(user, decodeURIComponent(rest[1])));
    }
    if (rest.length === 3 && rest[2] === 'read' && req.method === 'POST') {
      return ok(res, await saMessageRead(user, decodeURIComponent(rest[1])));
    }
    if (rest.length === 3 && rest[2] === 'replies' && req.method === 'POST') {
      return ok(res, await saMessageReply(user, decodeURIComponent(rest[1]), b), 201);
    }
  }

  // ---- upgrade chats
  if (rest[0] === 'upgrade-chats') {
    if (rest.length === 1 && req.method === 'GET') {
      const { page, size, offset } = pageParams(req, 50, 100);
      const rows = await sql`
        SELECT uc.*, u.email, u.first_name, u.last_name,
          (SELECT COUNT(*) FROM upgrade_messages m WHERE m.chat_id = uc.id) AS message_count
        FROM upgrade_chats uc LEFT JOIN users u ON u.id = uc.user_id
        ORDER BY uc.updated_at DESC LIMIT ${size} OFFSET ${offset}`;
      return ok(res, rows.map((r) => ({
        id: r.id, userId: r.user_id, email: r.email,
        name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
        status: r.status, commissionRate: r.commission_rate === null ? null : num(r.commission_rate),
        messageCount: Number(r.message_count), createdAt: r.created_at, updatedAt: r.updated_at,
      })));
    }
    if (rest.length === 3 && rest[2] === 'messages' && req.method === 'GET') {
      const id = decodeURIComponent(rest[1]);
      const rows = await sql`
        SELECT m.*, u.email AS sender_email, u.first_name, u.last_name
        FROM upgrade_messages m LEFT JOIN users u ON u.id = m.sender_id
        WHERE m.chat_id = ${id} ORDER BY m.created_at ASC`;
      return ok(res, rows.map((r) => ({
        id: r.id, chatId: r.chat_id, senderId: r.sender_id,
        senderEmail: r.sender_email,
        senderName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
        body: r.body, content: r.body, createdAt: r.created_at,
      })));
    }
    if (rest.length === 3 && rest[2] === 'messages' && req.method === 'POST') {
      const id = decodeURIComponent(rest[1]);
      const chats = await sql`SELECT * FROM upgrade_chats WHERE id = ${id}`;
      if (!chats.length) throw new ApiError(404, 'Upgrade chat not found.');
      const content = String(b.content || b.body || '').trim();
      if (!content) throw new ApiError(400, 'Write a message first.');
      const rows = await sql`
        INSERT INTO upgrade_messages (chat_id, sender_id, body)
        VALUES (${id}, ${user.id}, ${content}) RETURNING *`;
      await sql`UPDATE upgrade_chats SET updated_at = now() WHERE id = ${id}`;
      return ok(res, { id: rows[0].id, chatId: id, body: content, createdAt: rows[0].created_at }, 201);
    }
    if (rest.length === 3 && rest[2] === 'set-commission' && req.method === 'POST') {
      const id = decodeURIComponent(rest[1]);
      const chats = await sql`SELECT * FROM upgrade_chats WHERE id = ${id}`;
      if (!chats.length) throw new ApiError(404, 'Upgrade chat not found.');
      const rate = Number(b.commissionRate);
      if (!Number.isFinite(rate) || rate < 0 || rate > 100) {
        throw new ApiError(400, 'Commission rate must be between 0 and 100.');
      }
      await sql`
        UPDATE upgrade_chats SET commission_rate = ${rate}, updated_at = now() WHERE id = ${id}`;
      await sql`
        UPDATE users SET commission_rate = ${rate}, updated_at = now()
        WHERE id = ${chats[0].user_id}`;
      await audit(user.id, 'super_admin.upgrade_chat.set_commission', id,
        { userId: chats[0].user_id, commissionRate: rate });
      return ok(res, { commissionRate: rate });
    }
  }

  throw new ApiError(404, 'Not found.');
}

module.exports = {
  route,
  // Shared implementation — the /api/site-owner/* funds twins call this
  // so the SA and owner endpoints can never drift apart.
  adjustFunds,
};
