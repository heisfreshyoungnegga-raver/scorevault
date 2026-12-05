// GET /api/users/me — profile boot (app261.js:4379).
// PATCH /api/users/me — country picker {country} (app261.js:4371) and
// profile save {firstName, lastName} (app261.js:4390).
// Response includes the wallet balance/currency (the frontend reads the
// balance from GET /api/wallet, but including it here is harmless and
// useful). NOTE: changing country does NOT convert or re-denominate the
// wallet — the wallet keeps its original currency; the frontend derives
// the display currency from user.country. Revisit if multi-currency
// wallets are ever introduced.
'use strict';

const { sql, ApiError, ok, handler, body, num } = require('../_lib/db');
const { requireAuth, publicUser } = require('../_lib/auth');
const { getBalance } = require('../_lib/wallet');

module.exports = handler(async (req, res) => {
  const { user } = await requireAuth(req);
  if (req.method === 'GET') {
    const bal = await getBalance(user.id);
    return ok(res, { ...publicUser(user), balance: bal.balance, bonusBalance: bal.bonusBalance, walletCurrency: bal.currency });
  }
  if (req.method === 'PATCH') {
    const b = body(req);
    const updates = [];
    const params = [];
    if (b.firstName !== undefined) {
      const v = String(b.firstName || '').trim();
      if (!v) throw new ApiError(400, 'First name is required.');
      updates.push(`first_name = $${updates.length + 1}`);
      params.push(v);
    }
    if (b.lastName !== undefined) {
      const v = String(b.lastName || '').trim();
      if (!v) throw new ApiError(400, 'Last name is required.');
      updates.push(`last_name = $${updates.length + 1}`);
      params.push(v);
    }
    if (b.country !== undefined) {
      const v = String(b.country || '').trim().toUpperCase();
      if (v !== 'GH' && v !== 'NG') throw new ApiError(400, 'Country must be GH or NG.');
      updates.push(`country = $${updates.length + 1}`);
      params.push(v);
    }
    if (!updates.length) throw new ApiError(400, 'Nothing to update.');
    params.push(user.id);
    const rows = await sql.query(
      `UPDATE users SET ${updates.join(', ')}, updated_at = now() WHERE id = $${params.length} RETURNING *`,
      params,
    );
    return ok(res, publicUser(rows[0]));
  }
  throw new ApiError(405, 'Method not allowed.');
});
