const { espnIndex, getRenderMap, resolveEspnDetail, proxyRender, send } = require('../../../../_lib/espn');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

module.exports = async (req, res) => {
  try {
    const id = String(req.query.id || '');
    if (UUID_RE.test(id)) {
      return proxyRender(req, res, `/api/public/football/matches/${id}/odds`);
    }
    const espnId = id.replace(/^espn-/, '');
    if (!/^\d+$/.test(espnId)) {
      return res.status(404).json({ success: false, error: 'Match not found' });
    }
    const key = 'espn-' + espnId;
    const hit = espnIndex.get(key);
    if (hit) {
      return send(res, { match_result: hit.odds.map((o) => ({ ...o, market: 'match_result' })) }, 60);
    }
    try {
      const map = await getRenderMap();
      const rm = map.get(key);
      if (rm && rm.odds && rm.odds.length) {
        return send(res, { match_result: rm.odds }, 60);
      }
    } catch (e) { /* fall through */ }
    const found = await resolveEspnDetail(espnId);
    if (found) {
      return send(res, { match_result: found.odds.map((o) => ({ ...o, market: 'match_result' })) }, 60);
    }
    return proxyRender(req, res, `/api/public/football/matches/${id}/odds`);
  } catch (e) {
    res.status(500).json({ success: false, error: String((e && e.message) || e) });
  }
};
