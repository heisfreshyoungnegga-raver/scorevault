// GET /api/affiliate/referred-users — users who registered with the
// caller's referral code. (User-side alias; see links.js note.)
'use strict';

const { sql, ApiError, ok, handler, pageParams } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const { size, offset } = pageParams(req, 50, 100);
  const rows = await sql`
    SELECT id, email, first_name, last_name, phone, country, created_at
    FROM users WHERE referred_by = ${user.id}
    ORDER BY created_at DESC LIMIT ${size} OFFSET ${offset}`;
  return ok(res, rows.map((r) => ({
    id: r.id,
    email: r.email,
    firstName: r.first_name,
    lastName: r.last_name,
    phone: r.phone,
    country: r.country,
    createdAt: r.created_at,
  })));
});
