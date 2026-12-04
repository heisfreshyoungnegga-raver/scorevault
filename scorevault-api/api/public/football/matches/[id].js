const { resolveEspnDetail, proxyRender, send } = require('../../../_lib/espn');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = async (req, res) => {
  try {
    const id = String(req.query.id || '');

    // Reserved single-segment routes live on Render, not here.
    if (id === 'featured' || id === 'with-odds') {
      return proxyRender(req, res, `/api/public/football/matches/${id}`);
    }

    // Render UUID: Render's own detail endpoint (flat match, no odds).
    if (UUID_RE.test(id)) {
      return proxyRender(req, res, `/api/public/football/matches/${id}`);
    }

    const espnId = id.replace(/^espn-/, '');
    if (!/^\d+$/.test(espnId)) {
      return res.status(404).json({ success: false, error: 'Match not found' });
    }
    const key = 'espn-' + espnId;

    // 1. Seen in a recent list fetch, 2. in Render's lists, 3. ESPN core sweep.
    const found = await resolveEspnDetail(espnId);
    if (found) return send(res, found.match, 60);

    return res.status(404).json({ success: false, error: 'Match not found' });
  } catch (e) {
    res.status(500).json({ success: false, error: String((e && e.message) || e) });
  }
};
