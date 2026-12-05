// /api/wallet/withdrawals/admin/* (inventory §1.10 #129-131).
// Router lib (explicit route files call route()) under /api/wallet/withdrawals/.
// - GET  /api/wallet/withdrawals/admin/all?page=0&size=100
// - POST /api/wallet/withdrawals/admin/{id}/approve|reject {note}
// - POST /api/wallet/withdrawals/super-admin/{id}/settle|mark-failed {note}
//
// Money flow (phase-1 contract): a withdrawal REQUEST does not move
// money. Approve only flips PENDING -> APPROVED. SETTLE debits the
// wallet via debitWallet (re-checks funds — 422 if insufficient, the
// withdrawal stays APPROVED) and resets the user's withdrawal-gate
// cycle, so the next withdrawal needs a fresh gate. Mark-failed flips
// APPROVED -> FAILED with no debit (money stays in the wallet).
'use strict';
// Router lib: explicit route files under api/ call route(req, res, rest).
// (Was [...all].js; Vercel catch-alls match only one path segment here.)

const { sql, ApiError, ok, body, pageParams } = require('../db');
const { publicWithdrawal, debitWallet } = require('../wallet');
const { requireAdmin, requireSA, audit } = require('../admin');
const { resetGateCycle } = require('../gate');

async function route(req, res, rest) {
  const b = body(req);
  if (rest[0] === 'admin' && rest[1] === 'all' && req.method === 'GET') {
    await requireAdmin(req);
    const { page, size, offset } = pageParams(req, 100, 100);
    const rows = await sql`
      SELECT * FROM withdrawals ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
    return ok(res, rows.map(publicWithdrawal));
  }
  if (rest[0] === 'admin' && rest[1] && rest[2] && req.method === 'POST') {
    const user = await requireAdmin(req);
    const id = decodeURIComponent(rest[1]);
    const action = rest[2];
    const rows = await sql`SELECT * FROM withdrawals WHERE id = ${id}`;
    if (!rows.length) throw new ApiError(404, 'Withdrawal not found.');
    if (rows[0].status !== 'PENDING') throw new ApiError(409, 'Withdrawal is not pending.');
    const note = String(b.note || b.adminNote || '').trim();
    if (action === 'approve') {
      const upd = await sql`
        UPDATE withdrawals SET status = 'APPROVED', reviewed_by = ${user.id},
          admin_note = ${note || null}, updated_at = now()
        WHERE id = ${id} RETURNING *`;
      await audit(user.id, 'withdrawal.approve', id, { amount: Number(rows[0].amount) });
      return ok(res, publicWithdrawal(upd[0]));
    }
    if (action === 'reject') {
      const upd = await sql`
        UPDATE withdrawals SET status = 'REJECTED', reviewed_by = ${user.id},
          admin_note = ${note || null}, updated_at = now()
        WHERE id = ${id} RETURNING *`;
      await audit(user.id, 'withdrawal.reject', id, { note });
      return ok(res, publicWithdrawal(upd[0]));
    }
  }
  if (rest[0] === 'super-admin' && rest[1] && rest[2] && req.method === 'POST') {
    const user = await requireSA(req);
    const id = decodeURIComponent(rest[1]);
    const action = rest[2];
    const rows = await sql`SELECT * FROM withdrawals WHERE id = ${id}`;
    if (!rows.length) throw new ApiError(404, 'Withdrawal not found.');
    const note = String(b.note || b.adminNote || '').trim();
    if (action === 'settle') {
      if (rows[0].status !== 'APPROVED') throw new ApiError(409, 'Withdrawal is not approved.');
      // Debit re-checks funds: 422 leaves the withdrawal APPROVED.
      const deb = await debitWallet(rows[0].user_id, Number(rows[0].amount), 'WITHDRAW', id, { note });
      const upd = await sql`
        UPDATE withdrawals SET status = 'SETTLED', reviewed_by = ${user.id},
          admin_note = ${note || null}, updated_at = now()
        WHERE id = ${id} RETURNING *`;
      await resetGateCycle(rows[0].user_id);
      await audit(user.id, 'withdrawal.settle', id, { amount: Number(rows[0].amount), balance: deb.balance });
      return ok(res, publicWithdrawal(upd[0]));
    }
    if (action === 'mark-failed') {
      if (rows[0].status !== 'APPROVED') throw new ApiError(409, 'Withdrawal is not approved.');
      const upd = await sql`
        UPDATE withdrawals SET status = 'FAILED', reviewed_by = ${user.id},
          admin_note = ${note || null}, updated_at = now()
        WHERE id = ${id} RETURNING *`;
      await audit(user.id, 'withdrawal.mark_failed', id, { note });
      return ok(res, publicWithdrawal(upd[0]));
    }
  }
  throw new ApiError(404, 'Not found.');
}

module.exports = { route };
