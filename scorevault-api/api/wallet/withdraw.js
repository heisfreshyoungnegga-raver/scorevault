// POST /api/wallet/withdraw — {amount, phone} (app261.js:3118).
// Creates a PENDING withdrawal request. NO money moves here: the balance
// is checked at request time and the debit happens at settle time
// (via wallet.js debitWallet). The frontend enforces the withdrawal
// gate (THREE_TIME / BAR) client-side from transactions + bets;
// PHASE 2: the gate is now ALSO enforced server-side here (see
// api/_lib/gate.js) — a non-admin who has not passed the gate gets a
// 403 before any request row is created. Admins always pass.
'use strict';

const { ApiError, ok, handler, body, getSetting, num } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { createWithdrawalRequest, publicWithdrawal, getBalance } = require('../_lib/wallet');
const { enforceWithdrawalGate } = require('../_lib/gate');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const b = body(req);
  const amount = Number(b.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(400, 'Enter a valid withdrawal amount.');
  }
  const phone = String(b.phone || '').trim();
  if (!phone) throw new ApiError(400, 'Phone number is required.');
  const limits = await getSetting('limits');
  const min = user.country === 'NG'
    ? (limits.ngMinWithdrawal ?? 200000)
    : (limits.ghMinWithdrawal ?? 2000);
  if (amount < min) {
    throw new ApiError(400, `Minimum withdrawal is ${min}.`);
  }
  // Phase 2: server-side withdrawal-gate enforcement (THREE_TIME /
  // BAR — see api/_lib/gate.js). Admins always pass.
  await enforceWithdrawalGate(user);
  const row = await createWithdrawalRequest(user.id, {
    amount,
    phone,
    accountNumber: phone,
    accountName: `${user.first_name} ${user.last_name}`.trim() || undefined,
    network: b.network || undefined,
  });
  const w = publicWithdrawal(row);
  return ok(res, {
    ...w,
    transactionId: w.id,
    reference: w.id,
  }, 201);
});
