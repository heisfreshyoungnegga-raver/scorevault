// GET /api/deposits/{id} — one of the caller's own deposits.
'use strict';

const { sql, ApiError, ok, handler, query } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { publicDeposit } = require('../_lib/wallet');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const id = (query(req).id || '').toString();
  const rows = await sql`SELECT * FROM deposits WHERE id = ${id} AND user_id = ${user.id}`;
  if (!rows.length) throw new ApiError(404, 'Deposit not found.');
  return ok(res, publicDeposit(rows[0]));
});
