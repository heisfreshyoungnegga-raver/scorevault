// /api/deposits — generic user-side deposit endpoints (task scope).
// The frontend itself calls POST /api/wallet/momo-deposits and
// POST /api/wallet/bank-deposits; these generic routes exist for API
// completeness and for the later worker's admin queues to share shapes.
// GET  /api/deposits — own deposits, paginated (?page=&size=).
// POST /api/deposits — {method, amount, currency?, network?, senderName?,
//   reference, receiptUrl?, userNote?} -> PENDING deposit.
'use strict';

const { sql, ApiError, ok, handler, body, pageParams } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { submitDeposit } = require('../_lib/deposits');
const { publicDeposit } = require('../_lib/wallet');

module.exports = handler(async (req, res) => {
  const { user } = await requireAuth(req);
  if (req.method === 'GET') {
    const { size, offset } = pageParams(req, 50, 100);
    const rows = await sql`
      SELECT * FROM deposits WHERE user_id = ${user.id}
      ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
    return ok(res, rows.map(publicDeposit));
  }
  if (req.method === 'POST') {
    const b = body(req);
    const deposit = await submitDeposit(user, {
      method: b.method || 'manual_momo',
      amount: b.amount,
      expectedCredit: b.expectedCredit,
      currency: b.currency,
      network: b.network,
      senderName: b.senderName,
      reference: b.reference,
      receiptUrl: b.receiptUrl,
      userNote: b.userNote,
    });
    return ok(res, deposit, 201);
  }
  throw new ApiError(405, 'Method not allowed.');
});
