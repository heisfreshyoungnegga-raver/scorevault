// GET /api/public/admin-matches/{id}/odds/all — explicit route file.
// Admin-created matches are OFF (Prince's order, 2026-12-04): ScoreVault
// shows ESPN games only. Returns an empty list in Render's exact shape.
// (Was public/admin-matches/[...all].js, which returned empty for all paths.)
'use strict';

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
  res.status(200).json({ success: true, data: [], timestamp: new Date().toISOString() });
};
