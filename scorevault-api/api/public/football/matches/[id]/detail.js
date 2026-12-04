const { resolveEspnDetail, proxyRender, send } = require('../../../../_lib/espn');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = async (req, res) => {
  try {
    const id = String(req.query.id || '');
    if (UUID_RE.test(id)) {
      return proxyRender(req, res, `/api/public/football/matches/${id}/detail`);
    }
    const espnId = id.replace(/^espn-/, '');
    if (!/^\d+$/.test(espnId)) {
      return res.status(404).json({ success: false, error: 'Match not found' });
    }
    const found = await resolveEspnDetail(espnId);
    if (found) return send(res, found.match, 60);
    return res.status(404).json({ success: false, error: 'Match not found' });
  } catch (e) {
    res.status(500).json({ success: false, error: String((e && e.message) || e) });
  }
};
