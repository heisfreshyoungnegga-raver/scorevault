// GET /api/affiliate/commission/daily-summary[?date=YYYY-MM-DD]
// The caller's own commission earned on that date (default today).
// Commissions are created when a referred user's deposit is approved
// (later worker); until then this returns zeros. (User-side alias;
// see links.js note. The admin daily summary lives at
// GET /api/admin/affiliate/commission/daily-summary — later worker.)
'use strict';

const { sql, ApiError, ok, handler, query, num } = require('../../_lib/db');
const { requireAuth } = require('../../_lib/auth');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const q = query(req);
  const date = (q.date || new Date().toISOString().slice(0, 10)).toString();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, 'date must be YYYY-MM-DD.');
  const rows = await sql`
    SELECT currency, count(*)::int AS n, coalesce(sum(amount), 0) AS total
    FROM commissions
    WHERE user_id = ${user.id} AND created_at::date = ${date}::date
    GROUP BY currency`;
  const byCurrency = rows.map((r) => ({
    currency: r.currency, count: r.n, total: num(r.total),
  }));
  const total = byCurrency.reduce((a, c) => a + c.total, 0);
  return ok(res, {
    date,
    total,
    currency: byCurrency.length === 1 ? byCurrency[0].currency : null,
    count: byCurrency.reduce((a, c) => a + c.count, 0),
    byCurrency,
  });
});
