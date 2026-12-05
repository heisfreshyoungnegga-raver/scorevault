// POST /api/wallet/momo-deposits — GH manual MoMo submission (app261.js:2643).
// Body: {transactionId, ghsAmountSent, expectedGhsCredit, senderName?,
//        screenshotUrl?, userNote:'Manual GH MoMo deposit'}
// Goes to the super-admin Manual-MoMo queue; credited only on approval.
'use strict';

const { ApiError, ok, handler, body } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { submitDeposit } = require('../_lib/deposits');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const b = body(req);
  const deposit = await submitDeposit(user, {
    method: 'manual_momo',
    amount: b.ghsAmountSent,
    expectedCredit: b.expectedGhsCredit,
    currency: 'GHS',
    network: 'MTN', // the manual card is MTN MoMoPay; no network field is sent
    senderName: b.senderName,
    reference: b.transactionId,
    receiptUrl: b.screenshotUrl,
    userNote: b.userNote,
  });
  return ok(res, deposit, 201);
});
