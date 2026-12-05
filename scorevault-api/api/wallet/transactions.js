// GET /api/wallet/transactions?size=50 — wallet + transactions pages.
// The frontend accepts an array or {content:[...]} and reads
// {amount, kind, status, createdAt, ...} per row; `kind` values it matches:
// DEPOSIT, ADMIN_CREDIT, ADJUSTMENT, WITHDRAW, BET_WIN. Status is matched
// against /COMPLET|SUCCESS|APPROVED/i for "done". We return the plain
// array (BAPI unwraps `data`).
'use strict';

const { sql, ApiError, ok, handler, pageParams, num } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const { size, offset } = pageParams(req, 50, 100);
  const rows = await sql`
    SELECT id, kind, amount, currency, ref, status, meta, created_at
    FROM transactions
    WHERE user_id = ${user.id}
    ORDER BY created_at DESC
    LIMIT ${size} OFFSET ${offset}`;
  return ok(res, rows.map((r) => ({
    id: r.id,
    kind: r.kind,
    amount: num(r.amount),
    currency: r.currency,
    ref: r.ref,
    status: r.status,
    meta: r.meta,
    createdAt: r.created_at,
  })));
});
