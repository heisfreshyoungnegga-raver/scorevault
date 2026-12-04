// Admin-created matches are OFF: ScoreVault shows ESPN games only.
// This endpoint intentionally returns an empty list in Render's exact shape
// ({success, data:[]}) so the frontend's admin-match merge adds nothing.
// Reversible: delete this file and the /api/public/admin-matches rewrite to
// restore Render's hand-created fixtures.
module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=60');
  res.status(200).json({ success: true, data: [], timestamp: new Date().toISOString() });
};
