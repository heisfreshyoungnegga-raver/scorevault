// /api/site-owner/* (inventory §1.11, 32 rows) — Router lib (explicit route files call route()).
// Site-owner panel (#/site-owner, 7 tabs). Role: SITE_OWNER only
// (requireOwner). The owner funds endpoints now live here too
// (POST /api/site-owner/users/{id}/add-funds|debit-funds — twins of the
// SA ones, same implementation, audit prefix 'site_owner').
//
// Sections: dashboard, stats, users, super-admins, commission
// (payout-detail / payout-summary / payout-requests / pay-all /
// payout-settings), gateway (platform keys, platform defaults,
// requests, branches), cloudinary, messages (owner -> all SAs).
// OWNER TWINS (role-separation fix, deploy 1): POST
// /api/site-owner/users/{id}/add-funds|debit-funds — same implementation
// as the SA adjustFunds, audit prefix 'site_owner'.
//
// FLAGS (see backend-progress.md):
// - Platform gateway keys share the same settings keys the SA gateway
//   page writes (cedilink_keys / duosend_keys) — one platform key per
//   provider, not one per branch. Stored plaintext; Secure Vault
//   treatment still owed before any live key is added.
// - pay-all / per-request approve only bookkeep: commission rows are
//   marked PAID and a commission_payouts + payouts record is written.
//   The money itself moves off-platform (manual transfer).
// - auto_settle_daily is persisted in settings and read by the settle
//   worker; there is NO cron yet, so it changes nothing on its own.
'use strict';
// Router lib: explicit route files under api/ call route(req, res, rest).
// (Was [...all].js; Vercel catch-alls match only one path segment here.)

const { sql, ApiError, ok, body, query, pageParams, getSetting, num } = require('../db');
const { hashPassword, uniqueReferralCode, publicUser } = require('../auth');
const { ensureWallet } = require('../wallet');
const {
  requireOwner, audit, setSetting, getUserOr404, publicMessage,
  payCommissions, pendingCommissionTotal,
} = require('../admin');
// Shared funds adjustment (one implementation behind both
// /api/super-admin/users/{id}/add-funds|debit-funds and the
// /api/site-owner/* twins).
const { adjustFunds } = require('./super-admin');

const GATEWAY_ENUM = ['AKWAPAY', 'CEDILINK', 'DUOSEND', 'GMP', 'KORAPAY', 'FLUTTERWAVE', 'MANUAL'];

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
    id: r.id, userId: r.user_id, kind: r.kind, amount: num(r.amount),
    currency: r.currency, status: r.status, reason: r.reason,
    createdAt: r.created_at, updatedAt: r.updated_at,
  };
}

async function createStaff(user, b, role) {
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
      'GH', ${role}, 'ACTIVE', ${referralCode}, ${rate})
    RETURNING *`;
  await ensureWallet(rows[0].id, 'GHS');
  await audit(user.id, `site_owner.${role === 'SUPER_ADMIN' ? 'super_admin' : 'admin'}.create`,
    rows[0].id, { email, commissionRate: rate });
  return publicUser(rows[0]);
}

async function staffStats(role) {
  const rows = await sql`
    SELECT u.id, u.email, u.first_name, u.last_name, u.status, u.commission_rate,
      (SELECT COUNT(*) FROM users r WHERE r.referred_by = u.id) AS referred_users,
      COALESCE(SUM(CASE WHEN c.status = 'PENDING' THEN c.amount ELSE 0 END), 0) AS pending_commission,
      COALESCE(SUM(CASE WHEN c.status = 'PAID' THEN c.amount ELSE 0 END), 0) AS paid_commission,
      COALESCE(SUM(c.amount), 0) AS total_commission
    FROM users u LEFT JOIN commissions c ON c.user_id = u.id
    WHERE u.role = ${role}
    GROUP BY u.id ORDER BY u.created_at DESC`;
  return rows.map((r) => ({
    id: r.id, email: r.email,
    name: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
    status: r.status,
    commissionRate: r.commission_rate === null ? null : num(r.commission_rate),
    referredUsers: Number(r.referred_users),
    pendingCommission: num(r.pending_commission),
    paidCommission: num(r.paid_commission),
    totalCommission: num(r.total_commission),
  }));
}

async function route(req, res, rest) {
  const user = await requireOwner(req);
  const b = body(req);
  const q = query(req);

  // ---- dashboard
  if (rest[0] === 'dashboard' && req.method === 'GET') {
    const counts = await sql`
      SELECT role, COUNT(*) AS c FROM users GROUP BY role`;
    const dep = await sql`
      SELECT COALESCE(SUM(credited_amount), 0) AS total, COUNT(*) AS c
      FROM deposits WHERE status = 'APPROVED'`;
    const wagered = await sql`SELECT COALESCE(SUM(stake), 0) AS total FROM bets`;
    const branches = await staffStats('SUPER_ADMIN');
    const roles = {};
    for (const r of counts) roles[r.role] = Number(r.c);
    return ok(res, {
      totalUsers: Object.values(roles).reduce((a, v) => a + v, 0),
      totalAdmins: roles.ADMIN || 0,
      totalSuperAdmins: roles.SUPER_ADMIN || 0,
      usersByRole: roles,
      revenue: {
        depositsAllTime: num(dep[0].total),
        depositsCount: Number(dep[0].c),
        totalWagered: num(wagered[0].total),
      },
      branches: branches.map((s) => ({
        id: s.id, email: s.email, name: s.name, status: s.status,
        commissionRate: s.commissionRate, referredUsers: s.referredUsers,
        pendingCommission: s.pendingCommission,
      })),
    });
  }

  // ---- stats
  if (rest[0] === 'stats') {
    if (rest[1] === 'overview' && req.method === 'GET') {
      const counts = await sql`SELECT role, COUNT(*) AS c FROM users GROUP BY role`;
      const dep = await sql`
        SELECT COALESCE(SUM(credited_amount), 0) AS total, COUNT(*) AS c
        FROM deposits WHERE status = 'APPROVED'`;
      const bets = await sql`
        SELECT COUNT(*) AS c, COALESCE(SUM(stake), 0) AS staked FROM bets`;
      const roles = {};
      for (const r of counts) roles[r.role] = Number(r.c);
      return ok(res, {
        totalUsers: Object.values(roles).reduce((a, v) => a + v, 0),
        usersByRole: roles,
        totalDeposits: num(dep[0].total),
        depositsCount: Number(dep[0].c),
        totalBets: Number(bets[0].c),
        totalWagered: num(bets[0].staked),
      });
    }
    if (rest[1] === 'super-admins' && req.method === 'GET') return ok(res, await staffStats('SUPER_ADMIN'));
    if (rest[1] === 'admins' && req.method === 'GET') return ok(res, await staffStats('ADMIN'));
  }

  // ---- users
  if (rest[0] === 'users') {
    if (rest.length === 1 && req.method === 'GET') {
      const { page, size, offset } = pageParams(req, 20, 100);
      const role = q.role ? String(q.role).toUpperCase() : null;
      const search = String(q.search || '').trim();
      let rows;
      if (role || search) {
        const like = `%${search}%`;
        rows = await sql.query(
          `SELECT * FROM users WHERE ($1::text IS NULL OR role = $1)
             AND ($2::text = '' OR email ILIKE $3 OR first_name ILIKE $3 OR last_name ILIKE $3 OR phone ILIKE $3)
           ORDER BY created_at DESC LIMIT $4 OFFSET $5`,
          [role, search, like, size, offset],
        );
      } else {
        rows = await sql`SELECT * FROM users ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
      }
      return ok(res, rows.map(publicUser));
    }
    if (rest.length === 2 && req.method === 'GET') {
      const u = await getUserOr404(decodeURIComponent(rest[1]));
      const wallet = await sql`SELECT * FROM wallets WHERE user_id = ${u.id}`;
      const out = publicUser(u);
      out.balance = wallet.length ? num(wallet[0].balance) : 0;
      out.currency = wallet.length ? wallet[0].currency : 'GHS';
      return ok(res, out);
    }
    if (rest.length === 3 && req.method === 'POST') {
      const id = decodeURIComponent(rest[1]);
      if (rest[2] === 'add-funds') return ok(res, await adjustFunds(user, id, b, 'add', 'site_owner'));
      if (rest[2] === 'debit-funds') return ok(res, await adjustFunds(user, id, b, 'debit', 'site_owner'));
    }
  }

  // ---- super-admins
  if (rest[0] === 'super-admins') {
    if (rest.length === 1 && req.method === 'GET') {
      const rows = await sql`
        SELECT * FROM users WHERE role = 'SUPER_ADMIN' ORDER BY created_at DESC`;
      return ok(res, rows.map(publicUser));
    }
    if (rest.length === 1 && req.method === 'POST') {
      return ok(res, await createStaff(user, b, 'SUPER_ADMIN'), 201);
    }
    if (rest.length === 2 && req.method === 'GET') {
      const u = await getUserOr404(decodeURIComponent(rest[1]));
      if (u.role !== 'SUPER_ADMIN') throw new ApiError(404, 'Super admin not found.');
      return ok(res, publicUser(u));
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
      await audit(user.id, 'site_owner.super_admin.commission_rate', id, { commissionRate: rate });
      return ok(res, publicUser(upd[0]));
    }
    if (rest.length === 3 && req.method === 'PATCH' && (rest[2] === 'activate' || rest[2] === 'deactivate')) {
      const id = decodeURIComponent(rest[1]);
      await getUserOr404(id);
      const status = rest[2] === 'activate' ? 'ACTIVE' : 'SUSPENDED';
      const upd = await sql`
        UPDATE users SET status = ${status}, updated_at = now()
        WHERE id = ${id} RETURNING *`;
      await audit(user.id, `site_owner.super_admin.${rest[2]}`, id, {});
      return ok(res, publicUser(upd[0]));
    }
  }

  // ---- commission
  if (rest[0] === 'commission') {
    if (rest[1] === 'super-admins' && rest[3] === 'payout-detail' && req.method === 'GET') {
      const id = decodeURIComponent(rest[2]);
      await getUserOr404(id);
      const days = Math.min(365, Math.max(1, parseInt(q.days, 10) || 30));
      const earned = await sql`
        SELECT currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
        FROM commissions WHERE user_id = ${id}
          AND created_at >= now() - (${days} || ' days')::interval
        GROUP BY currency`;
      const requests = await sql`
        SELECT * FROM payout_requests WHERE user_id = ${id}
        ORDER BY created_at DESC LIMIT 20`;
      const payouts = await sql`
        SELECT * FROM commission_payouts WHERE admin_id = ${id}
        ORDER BY created_at DESC LIMIT 20`;
      return ok(res, {
        adminId: id, days,
        earned: earned.map((r) => ({ currency: r.currency, total: num(r.total), count: Number(r.c) })),
        payoutRequests: requests.map(publicPayoutRequest),
        payouts: payouts.map((r) => ({
          id: r.id, amount: num(r.amount), currency: r.currency,
          kind: r.kind, status: r.status, createdAt: r.created_at,
        })),
      });
    }
    if (rest[1] === 'payout-summary' && req.method === 'GET') {
      const autoSettleDaily = !!(await getSetting('auto_settle_daily'));
      const rows = await sql`
        SELECT user_id, currency, COALESCE(SUM(amount), 0) AS total, COUNT(*) AS c
        FROM commissions WHERE status = 'PENDING' GROUP BY user_id, currency`;
      const pending = await sql`
        SELECT COUNT(*) AS c FROM payout_requests WHERE status = 'PENDING'`;
      const approved = await sql`
        SELECT COUNT(*) AS c FROM payout_requests WHERE status = 'APPROVED'`;
      return ok(res, {
        autoSettleDaily,
        pendingCommissions: rows.map((r) => ({
          adminId: r.user_id, currency: r.currency, total: num(r.total), count: Number(r.c),
        })),
        pendingRequests: Number(pending[0].c),
        approvedRequests: Number(approved[0].c),
      });
    }
    if (rest[1] === 'payout-requests' && rest.length === 2 && req.method === 'GET') {
      const { page, size, offset } = pageParams(req, 50, 100);
      const status = String(q.status || 'ALL').toUpperCase();
      const rows = status === 'ALL'
        ? await sql`SELECT * FROM payout_requests ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`
        : await sql`
            SELECT * FROM payout_requests WHERE status = ${status}
            ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
      return ok(res, rows.map(publicPayoutRequest));
    }
    if (rest[1] === 'payout-requests' && rest.length === 4 && req.method === 'POST') {
      const id = decodeURIComponent(rest[2]);
      const action = rest[3];
      const rows = await sql`SELECT * FROM payout_requests WHERE id = ${id}`;
      if (!rows.length) throw new ApiError(404, 'Payout request not found.');
      if (action === 'approve' || action === 'reject') {
        if (rows[0].status !== 'PENDING') throw new ApiError(409, 'Request is not pending.');
        const reason = String(b.reason || '').trim();
        if (action === 'reject' && !reason) throw new ApiError(400, 'A reason is required to reject.');
        const upd = await sql`
          UPDATE payout_requests SET status = ${action === 'approve' ? 'APPROVED' : 'REJECTED'},
            reason = ${reason || null}, reviewed_by = ${user.id}, updated_at = now()
          WHERE id = ${id} RETURNING *`;
        await audit(user.id, `site_owner.payout_request.${action}`, id, { reason });
        return ok(res, publicPayoutRequest(upd[0]));
      }
      if (action === 'mark-paid') {
        // N10: the owner panel's Mark paid button had no endpoint (the
        // router only handled approve/reject, so it 404'd). Same
        // bookkeeping as pay-all for this one request: commissions go
        // PAID, a payouts record is written, the request becomes PAID.
        // The money itself moves off-platform by manual transfer.
        if (rows[0].status !== 'APPROVED') {
          throw new ApiError(409, 'Only an approved request can be marked paid.');
        }
        const out = await payCommissions(rows[0].user_id, Number(rows[0].amount),
          rows[0].currency, 'pay_all', user.id);
        await sql`
          INSERT INTO payouts (user_id, admin_id, amount, currency, status)
          VALUES (${rows[0].user_id}, ${user.id}, ${Number(rows[0].amount)}, ${rows[0].currency}, 'PAID')`;
        const upd = await sql`
          UPDATE payout_requests SET status = 'PAID', reviewed_by = ${user.id},
            updated_at = now() WHERE id = ${id} RETURNING *`;
        await audit(user.id, 'site_owner.payout_request.mark_paid', id,
          { amount: Number(rows[0].amount), commissionsPaid: out.commissionsPaid });
        return ok(res, publicPayoutRequest(upd[0]));
      }
    }
    if (rest[1] === 'payout-requests' && rest[2] === 'pay-all' && req.method === 'POST') {
      const approved = await sql`
        SELECT * FROM payout_requests WHERE status = 'APPROVED' ORDER BY created_at ASC`;
      const paid = [];
      for (const r of approved) {
        const out = await payCommissions(r.user_id, Number(r.amount), r.currency, 'pay_all', user.id);
        await sql`
          INSERT INTO payouts (user_id, admin_id, amount, currency, status)
          VALUES (${r.user_id}, ${user.id}, ${Number(r.amount)}, ${r.currency}, 'PAID')`;
        await sql`
          UPDATE payout_requests SET status = 'PAID', reviewed_by = ${user.id},
            updated_at = now() WHERE id = ${r.id}`;
        paid.push({ requestId: r.id, adminId: r.user_id, amount: num(r.amount), currency: r.currency, commissionsPaid: out.commissionsPaid });
      }
      await audit(user.id, 'site_owner.payout_request.pay_all', null, { count: paid.length });
      return ok(res, { paid, count: paid.length });
    }
    if (rest[1] === 'payout-settings' && req.method === 'PUT') {
      if (typeof b.autoSettleDaily !== 'boolean') {
        throw new ApiError(400, 'autoSettleDaily must be a boolean.');
      }
      await setSetting('auto_settle_daily', b.autoSettleDaily);
      await audit(user.id, 'site_owner.commission.payout_settings', null, { autoSettleDaily: b.autoSettleDaily });
      return ok(res, { autoSettleDaily: b.autoSettleDaily });
    }
  }

  // ---- gateway
  if (rest[0] === 'gateway') {
    if (rest[1] === 'platform-keys' && rest.length === 2 && req.method === 'GET') {
      const s = await getSetting('cedilink_keys');
      const d = await getSetting('duosend_keys');
      return ok(res, { cediLinkKeys: keyPresence(s), duoSendKeys: keyPresence(d) });
    }
    if (rest[1] === 'platform-keys' && (rest[2] === 'cedilink' || rest[2] === 'duosend') && req.method === 'PUT') {
      // FLAG: same plaintext-settings storage as the SA gateway page;
      // Secure Vault treatment still owed before any live key is added.
      const key = rest[2] === 'cedilink' ? 'cedilink_keys' : 'duosend_keys';
      if (b.clear) {
        await setSetting(key, null);
        await audit(user.id, `site_owner.gateway.platform_keys.${rest[2]}.clear`, null, {});
        return ok(res, { cleared: true });
      }
      const v = {
        secretKey: String(b.secretKey || '').trim(),
        webhookSecret: String(b.webhookSecret || '').trim(),
      };
      if (!v.secretKey) throw new ApiError(400, 'Secret key is required.');
      await setSetting(key, v);
      await audit(user.id, `site_owner.gateway.platform_keys.${rest[2]}.set`, null, {});
      return ok(res, { saved: true });
    }
    if (rest[1] === 'platform-default') {
      if (req.method === 'GET') {
        return ok(res, {
          ghGateway: await getSetting('platform_gh_gateway'),
          ngGateway: await getSetting('platform_ng_gateway'),
        });
      }
      if (req.method === 'PUT') {
        const gh = b.ghGateway ? String(b.ghGateway).toUpperCase() : null;
        const ng = b.ngGateway ? String(b.ngGateway).toUpperCase() : null;
        for (const g of [gh, ng]) if (g && !GATEWAY_ENUM.includes(g)) throw new ApiError(400, 'Invalid gateway.');
        if (gh) await setSetting('platform_gh_gateway', gh);
        if (ng) await setSetting('platform_ng_gateway', ng);
        await audit(user.id, 'site_owner.gateway.platform_default', null, { ghGateway: gh, ngGateway: ng });
        return ok(res, { ghGateway: gh, ngGateway: ng });
      }
    }
    if (rest[1] === 'requests' && rest.length === 2 && req.method === 'GET') {
      const status = String(q.status || 'PENDING').toUpperCase();
      const { page, size, offset } = pageParams(req, 50, 100);
      const rows = status === 'ALL'
        ? await sql`SELECT * FROM gateway_requests ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`
        : await sql`
            SELECT * FROM gateway_requests WHERE status = ${status}
            ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
      const out = [];
      for (const r of rows) {
        const u = await sql`SELECT email FROM users WHERE id = ${r.super_admin_id}`;
        out.push({
          id: r.id, superAdminId: r.super_admin_id,
          superAdminEmail: u.length ? u[0].email : null,
          ghGateway: r.gh_gateway, ngGateway: r.ng_gateway,
          status: r.status, createdAt: r.created_at,
        });
      }
      return ok(res, out);
    }
    if (rest[1] === 'requests' && rest.length === 4 && req.method === 'POST') {
      const id = decodeURIComponent(rest[2]);
      const action = rest[3];
      const rows = await sql`SELECT * FROM gateway_requests WHERE id = ${id}`;
      if (!rows.length) throw new ApiError(404, 'Gateway request not found.');
      if (rows[0].status !== 'PENDING') throw new ApiError(409, 'Request is not pending.');
      if (action === 'approve') {
        if (rows[0].gh_gateway) await setSetting('gh_gateway', rows[0].gh_gateway);
        if (rows[0].ng_gateway) await setSetting('ng_gateway', rows[0].ng_gateway);
        await sql`
          UPDATE gateway_requests SET status = 'APPROVED', reviewed_by = ${user.id},
            updated_at = now() WHERE id = ${id}`;
        await audit(user.id, 'site_owner.gateway.request.approve', id,
          { ghGateway: rows[0].gh_gateway, ngGateway: rows[0].ng_gateway });
        return ok(res, { approved: true });
      }
      if (action === 'reject') {
        await sql`
          UPDATE gateway_requests SET status = 'REJECTED', reviewed_by = ${user.id},
            updated_at = now() WHERE id = ${id}`;
        await audit(user.id, 'site_owner.gateway.request.reject', id, {});
        return ok(res, { rejected: true });
      }
    }
    if (rest[1] === 'branches' && rest.length === 2 && req.method === 'GET') {
      const branches = await getSetting('branch_gateways');
      const sas = await sql`
        SELECT id, email, first_name, last_name FROM users WHERE role = 'SUPER_ADMIN'
        ORDER BY created_at DESC`;
      return ok(res, sas.map((s) => ({
        superAdminId: s.id, superAdminEmail: s.email,
        name: `${s.first_name || ''} ${s.last_name || ''}`.trim(),
        ...(branches && branches[s.id] ? branches[s.id] : { ghGateway: null, ngGateway: null }),
      })));
    }
    if (rest[1] === 'branches' && rest.length === 3 && req.method === 'PUT') {
      const saId = decodeURIComponent(rest[2]);
      await getUserOr404(saId);
      const gh = b.ghGateway ? String(b.ghGateway).toUpperCase() : null;
      const ng = b.ngGateway ? String(b.ngGateway).toUpperCase() : null;
      for (const g of [gh, ng]) if (g && !GATEWAY_ENUM.includes(g)) throw new ApiError(400, 'Invalid gateway.');
      const branches = (await getSetting('branch_gateways')) || {};
      branches[saId] = { ghGateway: gh, ngGateway: ng };
      await setSetting('branch_gateways', branches);
      await audit(user.id, 'site_owner.gateway.branch', saId, { ghGateway: gh, ngGateway: ng });
      return ok(res, { superAdminId: saId, ghGateway: gh, ngGateway: ng });
    }
  }

  // ---- cloudinary
  if (rest[0] === 'cloudinary') {
    if (req.method === 'GET') {
      const c = await getSetting('cloudinary');
      if (!c) return ok(res, { configured: false, cloudName: null, uploadPreset: null });
      return ok(res, { configured: true, cloudName: c.cloudName || null, uploadPreset: c.uploadPreset || null });
    }
    if (req.method === 'PUT') {
      if (b.clear) {
        await setSetting('cloudinary', null);
        await audit(user.id, 'site_owner.cloudinary.clear', null, {});
        return ok(res, { cleared: true });
      }
      const v = {
        cloudName: String(b.cloudName || '').trim(),
        uploadPreset: String(b.uploadPreset || '').trim(),
      };
      if (!v.cloudName || !v.uploadPreset) throw new ApiError(400, 'Cloud name and upload preset are required.');
      await setSetting('cloudinary', v);
      await audit(user.id, 'site_owner.cloudinary.set', null, {});
      return ok(res, { saved: true });
    }
  }

  // ---- messages (owner -> all super admins)
  if (rest[0] === 'messages') {
    if (rest.length === 1 && req.method === 'GET') {
      const totalSas = await sql`SELECT COUNT(*) AS c FROM users WHERE role = 'SUPER_ADMIN'`;
      const rows = await sql`
        SELECT m.*,
          (SELECT COUNT(*) FROM messages r WHERE r.parent_id = m.id) AS reply_count,
          (SELECT COUNT(DISTINCT mr.user_id) FROM message_reads mr WHERE mr.message_id = m.id) AS read_count
        FROM messages m
        WHERE m.parent_id IS NULL AND m.sender_id = ${user.id}
        ORDER BY m.created_at DESC`;
      return ok(res, rows.map((r) => {
        const p = publicMessage(r);
        p.totalSuperAdmins = Number(totalSas[0].c);
        return p;
      }));
    }
    if (rest.length === 2 && req.method === 'GET') {
      const id = decodeURIComponent(rest[1]);
      const rows = await sql`SELECT * FROM messages WHERE id = ${id}`;
      if (!rows.length) throw new ApiError(404, 'Message not found.');
      const replies = await sql`
        SELECT m.*, u.email AS sender_email, u.first_name, u.last_name
        FROM messages m LEFT JOIN users u ON u.id = m.sender_id
        WHERE m.parent_id = ${id} ORDER BY m.created_at ASC`;
      const readBy = await sql`
        SELECT u.id, u.email, u.first_name, u.last_name, mr.read_at
        FROM message_reads mr JOIN users u ON u.id = mr.user_id
        WHERE mr.message_id = ${id} ORDER BY mr.read_at ASC`;
      return ok(res, {
        message: publicMessage(rows[0]),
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
      });
    }
    if (rest.length === 1 && req.method === 'POST') {
      const bodyText = String(b.body || b.content || '').trim();
      if (!bodyText && !b.attachmentUrl && !b.linkUrl) {
        throw new ApiError(400, 'Write a message first.');
      }
      const rows = await sql`
        INSERT INTO messages (user_id, admin_id, sender_id, recipient_id, parent_id,
          body, msg_type, attachment_url, attachment_name, link_url, direction)
        VALUES (NULL, ${user.id}, ${user.id}, NULL, NULL,
          ${bodyText || null}, ${String(b.msgType || 'TEXT')}, ${b.attachmentUrl || null},
          ${b.attachmentName || null}, ${b.linkUrl || null}, 'out')
        RETURNING *`;
      await audit(user.id, 'site_owner.message.create', rows[0].id, {});
      return ok(res, publicMessage(rows[0]), 201);
    }
  }

  throw new ApiError(404, 'Not found.');
}

module.exports = { route };
