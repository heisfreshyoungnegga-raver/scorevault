// GET /api/wallet — balance (header, wallet page, deposit page, casino).
// Frontend reads w.balance (or w.data.balance) and caches it to
// localStorage `7up_bal`. Currency is derived client-side from
// user.country; the wallet's own currency is returned as well.
'use strict';

const { ApiError, ok, handler } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { getBalance } = require('../_lib/wallet');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const bal = await getBalance(user.id);
  return ok(res, {
    balance: bal.balance,
    bonusBalance: bal.bonusBalance,
    currency: bal.currency,
    userId: user.id,
  });
});
