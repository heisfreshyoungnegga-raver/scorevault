// /api/withdrawals — user-side withdrawal endpoints (task scope).
// The frontend itself calls POST /api/wallet/withdraw {amount, phone};
// this route accepts the fuller payload too.
// GET  /api/withdrawals — own withdrawals, paginated (?page=&size=).
// POST /api/withdrawals — {amount, network?, accountNumber?, accountName?,
//   phone?} -> PENDING withdrawal request (no money moves until settle).
'use strict';

const { sql, ApiError, ok, handler, body, pageParams, getSetting } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { createWithdrawalRequest, publicWithdrawal } = require('../_lib/wallet');
const { enforceWithdrawalGate } = require('../_lib/gate');

module.exports = handler(async (req, res) => {
  const { user } = await requireAuth(req);
  if (req.method === 'GET') {
    const { size, offset } = pageParams(req, 50, 100);
    const rows = await sql`
      SELECT * FROM withdrawals WHERE user_id = ${user.id}
      ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
    return ok(res, rows.map(publicWithdrawal));
  }
  if (req.method === 'POST') {
    const b = body(req);
    const amount = Number(b.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      throw new ApiError(400, 'Enter a valid withdrawal amount.');
    }
    const limits = await getSetting('limits');
    const min = user.country === 'NG'
      ? (limits.ngMinWithdrawal ?? 200000)
      : (limits.ghMinWithdrawal ?? 2000);
    if (amount < min) throw new ApiError(400, `Minimum withdrawal is ${min}.`);
    const phone = String(b.phone || b.accountNumber || '').trim();
    if (!phone) throw new ApiError(400, 'Phone number is required.');
    // Phase 2: server-side withdrawal-gate enforcement (see gate.js).
    await enforceWithdrawalGate(user);
    const row = await createWithdrawalRequest(user.id, {
      amount,
      phone,
      accountNumber: b.accountNumber || phone,
      accountName: b.accountName,
      network: b.network,
    });
    const w = publicWithdrawal(row);
    return ok(res, { ...w, transactionId: w.id, reference: w.id }, 201);
  }
  throw new ApiError(405, 'Method not allowed.');
});
