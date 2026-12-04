const { fetchMatches, applyRenderIds, cached, send, dayRange } = require('../../../_lib/espn');

module.exports = async (req, res) => {
  try {
    const items = await cached('today', 120000, async () => {
      const raw = await fetchMatches({
        dates: dayRange(0, 0),
        states: new Set(['pre', 'in', 'post']),
        market: '1x2',
      });
      raw.sort((a, b) => new Date(a.match.kickoffAt) - new Date(b.match.kickoffAt));
      return raw;
    });
    await applyRenderIds(items);
    send(res, items, 120);
  } catch (e) {
    res.status(500).json({ success: false, error: String((e && e.message) || e) });
  }
};
