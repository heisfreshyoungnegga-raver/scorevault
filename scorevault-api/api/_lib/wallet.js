// ScoreVault wallet (phase 1, backend-core worker).
// Every movement goes through here so the balance and the ledger can never
// drift apart. The Neon HTTP driver has no interactive sessions, so each
// money operation is ONE SQL statement built as a CTE chain: the balance
// change and the ledger insert commit or roll back together, and a debit
// whose conditional UPDATE touches 0 rows writes no ledger row at all.
// Balances can never go below zero (DB CHECK + the conditional UPDATE).
//
// Money is numeric(12,2) in MAJOR units (cedis/naira) — see schema-core.sql.
// Amounts passed in here are positive numbers; direction is set by the
// function used (credit adds, debit subtracts).
'use strict';

const { sql, ApiError, num, currencyForCountry } = require('./db');

// Ensure a wallet row exists for the user (created at registration, but
// defensive for older rows). Returns the wallet row.
async function ensureWallet(userId, currency) {
  const rows = await sql`SELECT * FROM wallets WHERE user_id = ${userId}`;
  if (rows.length) return rows[0];
  const cur = currency || 'GHS';
  const created = await sql`
    INSERT INTO wallets (user_id, currency, balance, bonus_balance)
    VALUES (${userId}, ${cur}, 0, 0)
    ON CONFLICT (user_id) DO NOTHING
    RETURNING *`;
  if (created.length) return created[0];
  const again = await sql`SELECT * FROM wallets WHERE user_id = ${userId}`;
  return again[0];
}

async function getBalance(userId) {
  const rows = await sql`SELECT * FROM wallets WHERE user_id = ${userId}`;
  if (!rows.length) return { balance: 0, bonusBalance: 0, currency: 'GHS' };
  return {
    balance: num(rows[0].balance),
    bonusBalance: num(rows[0].bonus_balance),
    currency: rows[0].currency,
  };
}

function toMoney(amount) {
  const n = Number(amount);
  if (!Number.isFinite(n) || n <= 0) throw new ApiError(400, 'Amount must be a positive number.');
  // Round to 2dp (major units). Anything smaller than a pesewa/kobo is noise.
  return Math.round(n * 100) / 100;
}

// Credit a wallet and write the ledger row, atomically. `kind` is one of
// the transaction kinds the frontend recognises (DEPOSIT, ADMIN_CREDIT,
// ADJUSTMENT, BET_WIN, CASHOUT, COMMISSION, ...). `ref` ties the ledger
// row to the source record (deposit id, bet id, ...).
async function creditWallet(userId, amount, kind, ref, meta) {
  const amt = toMoney(amount);
  const wallet = await ensureWallet(userId);
  const rows = await sql`
    WITH credited AS (
      UPDATE wallets SET balance = balance + ${amt}, updated_at = now()
      WHERE user_id = ${userId}
      RETURNING balance, currency
    )
    INSERT INTO transactions (user_id, kind, amount, currency, ref, status, meta)
    SELECT ${userId}, ${kind}, ${amt}, currency, ${ref || null}, 'COMPLETED',
           ${JSON.stringify(meta || {})}::jsonb
    FROM credited
    RETURNING (SELECT balance FROM credited) AS balance`;
  if (!rows.length) throw new ApiError(500, 'Wallet credit failed.');
  return { balance: num(rows[0].balance), currency: wallet.currency };
}

// Debit a wallet and write the ledger row, atomically. Refuses with 422
// when the balance is insufficient — the conditional UPDATE touches 0
// rows, so no ledger row is written either.
async function debitWallet(userId, amount, kind, ref, meta) {
  const amt = toMoney(amount);
  const wallet = await ensureWallet(userId);
  const rows = await sql`
    WITH debited AS (
      UPDATE wallets SET balance = balance - ${amt}, updated_at = now()
      WHERE user_id = ${userId} AND balance >= ${amt}
      RETURNING balance, currency
    )
    INSERT INTO transactions (user_id, kind, amount, currency, ref, status, meta)
    SELECT ${userId}, ${kind}, ${-amt}, currency, ${ref || null}, 'COMPLETED',
           ${JSON.stringify(meta || {})}::jsonb
    FROM debited
    RETURNING (SELECT balance FROM debited) AS balance`;
  if (!rows.length) throw new ApiError(422, 'Insufficient balance.');
  return { balance: num(rows[0].balance), currency: wallet.currency };
}

// ------------------------------------------------------------------
// Helpers for the later worker (admin queues). These do NOT create
// endpoints — they are the shared primitives the approve/settle routes
// must use so money is never credited twice or without a ledger row.
// ------------------------------------------------------------------

// Credit an APPROVED deposit exactly once. The deposit row is claimed
// with a status change PENDING -> APPROVED inside the same statement as
// the wallet credit + ledger insert, so a double-approve (two admins,
// retry, race) can only credit once: the second claim touches 0 rows,
// inserts nothing, and throws 409. `deposit` is the full deposits row.
async function approveDepositCredit(deposit, reviewerId, creditedAmount, adminNote) {
  if (!deposit || deposit.status !== 'PENDING') {
    throw new ApiError(409, 'Deposit is not pending.');
  }
  const amt = toMoney(creditedAmount != null ? creditedAmount : deposit.amount);
  const meta = JSON.stringify({ method: deposit.method, reference: deposit.reference });
  const rows = await sql`
    WITH claimed AS (
      UPDATE deposits
      SET status = 'APPROVED', reviewed_by = ${reviewerId},
          credited_amount = ${amt}, admin_note = ${adminNote || null},
          updated_at = now()
      WHERE id = ${deposit.id} AND status = 'PENDING'
      RETURNING id, user_id, currency
    ),
    credited AS (
      UPDATE wallets SET balance = balance + ${amt}, updated_at = now()
      WHERE user_id = (SELECT user_id FROM claimed)
      RETURNING balance
    )
    INSERT INTO transactions (user_id, kind, amount, currency, ref, status, meta)
    SELECT user_id, 'DEPOSIT', ${amt}, currency, id, 'COMPLETED', ${meta}::jsonb
    FROM claimed
    RETURNING id`;
  if (!rows.length) throw new ApiError(409, 'Deposit was already reviewed.');
  return { credited: amt, currency: deposit.currency };
}

// Create a withdrawal REQUEST (no money moves). Balance is checked at
// request time; the debit happens at settle time via debitWallet() in
// the later worker's settle route. Returns the created row.
async function createWithdrawalRequest(userId, fields) {
  const amt = toMoney(fields.amount);
  const wallet = await ensureWallet(userId);
  if (num(wallet.balance) < amt) {
    throw new ApiError(422, 'Insufficient balance.');
  }
  const rows = await sql`
    INSERT INTO withdrawals
      (user_id, amount, currency, method, account_number, account_name, network, phone, status)
    VALUES (${userId}, ${amt}, ${wallet.currency}, ${fields.method || 'momo'},
            ${fields.accountNumber || null}, ${fields.accountName || null},
            ${fields.network || null}, ${fields.phone || null}, 'PENDING')
    RETURNING *`;
  return rows[0];
}

// Serialise a withdrawals row for API responses.
function publicWithdrawal(w) {
  return {
    id: w.id,
    amount: num(w.amount),
    currency: w.currency,
    method: w.method,
    accountNumber: w.account_number,
    accountName: w.account_name,
    network: w.network,
    phone: w.phone,
    status: w.status,
    adminNote: w.admin_note,
    createdAt: w.created_at,
    updatedAt: w.updated_at,
  };
}

// Serialise a deposits row for API responses.
function publicDeposit(d) {
  return {
    id: d.id,
    method: d.method,
    amount: num(d.amount),
    expectedCredit: d.expected_credit === null ? null : num(d.expected_credit),
    creditedAmount: d.credited_amount === null ? null : num(d.credited_amount),
    currency: d.currency,
    network: d.network,
    senderName: d.sender_name,
    reference: d.reference,
    receiptUrl: d.receipt_url,
    userNote: d.user_note,
    status: d.status,
    adminNote: d.admin_note,
    createdAt: d.created_at,
    updatedAt: d.updated_at,
  };
}

module.exports = {
  ensureWallet,
  getBalance,
  creditWallet,
  debitWallet,
  approveDepositCredit,
  createWithdrawalRequest,
  publicWithdrawal,
  publicDeposit,
  currencyForCountry,
};
