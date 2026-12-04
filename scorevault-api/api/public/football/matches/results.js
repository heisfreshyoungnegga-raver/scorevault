const { fetchMatches, applyRenderIds, cached, send, dayRange } = require('../../../_lib/espn');

module.exports = async (req, res) => {
  try {
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const items = await cached('results', 600000, async () => {
      const raw = await fetchMatches({
        dates: dayRange(-7, -1),
        states: new Set(['post']),
        market: '1x2',
      });
      raw.sort((a, b) => new Date(b.match.kickoffAt) - new Date(a.match.kickoffAt));
      return raw;
    });
    await applyRenderIds(items);
    send(res, items.slice(0, limit), 600);
  } catch (e) {
    res.status(500).json({ success: false, error: String((e && e.message) || e) });
  }
};
