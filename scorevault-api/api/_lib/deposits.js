// Shared manual-deposit submission (phase 1).
// Used by POST /api/wallet/momo-deposits, POST /api/wallet/bank-deposits
// and POST /api/deposits. A submission creates a PENDING deposits row and
// credits NOTHING — a super-admin approves it in the queue (later worker,
// via wallet.js approveDepositCredit).
// Server-side gates (mirroring the frontend's deposit-page gates):
//  - deposits must be enabled (settings.deposits_enabled)
//  - USERs must have a referral set (hasReferral) — the deposit page
//    renders a referral-required view otherwise
//  - amount must meet the country minimum
'use strict';

const { sql, ApiError, getSettings } = require('./db');
const { publicDeposit } = require('./wallet');

async function submitDeposit(user, fields) {
  const method = fields.method; // manual_momo | manual_bank | binance | simple
  if (!['manual_momo', 'manual_bank', 'binance', 'simple'].includes(method)) {
    throw new ApiError(400, 'Unknown deposit method.');
  }
  const amount = Number(fields.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new ApiError(400, 'Enter a valid amount.');
  }
  const s = await getSettings(['deposits_enabled', 'limits']);
  if (s.deposits_enabled === false) {
    throw new ApiError(403, 'Deposits are currently disabled.');
  }
  if (user.role === 'USER' && !user.referred_by) {
    throw new ApiError(403, 'Set your referral code before depositing.');
  }
  const limits = s.limits || {};
  const currency = fields.currency || (user.country === 'NG' ? 'NGN' : 'GHS');
  let min;
  if (currency === 'NGN') min = limits.ngMinDeposit ?? 10000;
  else min = Math.max(100, limits.ghMinDeposit ?? 50); // MoMo card floor is GH₵100
  if (method === 'manual_bank') min = limits.ngMinDeposit ?? 10000;
  if (amount < min) {
    throw new ApiError(400, `Minimum deposit is ${currency === 'NGN' ? '₦' : 'GH₵'}${min}.`);
  }
  const reference = String(fields.reference || '').trim();
  if (!reference) throw new ApiError(400, 'Transaction reference is required.');
  if (method === 'manual_momo' && !/^\d{11}$/.test(reference)) {
    throw new ApiError(400, 'Transaction ID must be 11 numbers.');
  }
  const rows = await sql`
    INSERT INTO deposits
      (user_id, method, amount, expected_credit, currency, network,
       sender_name, reference, receipt_url, user_note, status)
    VALUES (${user.id}, ${method}, ${amount}, ${fields.expectedCredit ?? amount},
            ${currency}, ${fields.network || null}, ${fields.senderName || null},
            ${reference}, ${fields.receiptUrl || null}, ${fields.userNote || null}, 'PENDING')
    RETURNING *`;
  return publicDeposit(rows[0]);
}

module.exports = { submitDeposit };
