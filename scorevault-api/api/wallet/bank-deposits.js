// POST /api/wallet/bank-deposits — NG manual bank submission (app261.js:2570).
// Body: {transferReference, ngnAmountSent, expectedNgnCredit,
//        senderAccountName?, screenshotUrl?, userNote:'Manual NG bank deposit'}
// Goes to the super-admin Bank-deposits queue; credited only on approval.
'use strict';

const { ApiError, ok, handler, body } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { submitDeposit } = require('../_lib/deposits');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const b = body(req);
  const deposit = await submitDeposit(user, {
    method: 'manual_bank',
    amount: b.ngnAmountSent,
    expectedCredit: b.expectedNgnCredit,
    currency: 'NGN',
    senderName: b.senderAccountName,
    reference: b.transferReference,
    receiptUrl: b.screenshotUrl,
    userNote: b.userNote,
  });
  return ok(res, deposit, 201);
});
