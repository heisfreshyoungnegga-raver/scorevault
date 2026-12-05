// GET /api/public/team-badges — public badge-override map for the player
// site (Phase-2, N5). Returns {team: logoUrl} for every stored override
// so crestSVG can prefer it over the feed logo. No auth: badge URLs are
// public content already shown on the board.
'use strict';

const { sql, ok, handler } = require('../_lib/db');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') return res.status(405).json({ success: false, message: 'Method not allowed.' });
  const rows = await sql`SELECT team, logo_url FROM team_badges WHERE logo_url IS NOT NULL AND logo_url <> ''`;
  const map = {};
  for (const r of rows) map[r.team] = r.logo_url;
  return ok(res, map);
});
