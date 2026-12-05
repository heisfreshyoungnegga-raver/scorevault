// POST /api/booking/codes (inventory §1.8 #64) + POST /api/booking/redeem
// (inventory §1.8 #63). Two files share this module's helpers via the
// route files themselves; the create handler lives in
// api/booking/codes.js and redeem in api/booking/redeem.js — this file
// is NOT a route, it only holds the shared code-enrichment logic.
//
// Create: {label, currency, stake, selections:[{fixture_id, market,
//   pick, odds}], expiresAt} -> {code}. Called right after placing a
// bet (the bet's own bookingCode is verification-only) and by the SA
// Codes / Random / Create tools (which also send `kind` and richer
// selection shapes — accepted as-is, stored verbatim in jsonb).
// Redeem: public, no auth. {code} -> {booking, enrichedSelections,
//   currentTotalOdds}. Burns one redemption: the code flips ACTIVE ->
//   REDEEMED on the first successful redeem (inventory §7.2). A code
//   with no selections, or already redeemed/expired, is refused.
// Enrichment: each stored selection is re-resolved against the live
// feed (ESPN / admin match) so the slip gets league + team names +
// current odds; selections whose match cannot be found, or whose odds
// are <= 0, are dropped — exactly like the frontend's slipFromRedeemed
// filter (entries with no id or odd <= 0 are dropped).
'use strict';

const { sql, ApiError, num } = require('../_lib/db');
const { lookupMatch, oddsFor } = require('../_lib/odds');

async function enrichSelections(stored) {
  const out = [];
  let total = 1;
  for (const s of stored || []) {
    const fixtureId = String(s.fixture_id || s.matchId || s.match_id || '').trim();
    const market = String(s.market || '1X2');
    const pick = String(s.pick || s.selection || '').trim();
    const storedOdds = Number(s.odds ?? s.submittedOdds ?? 0);
    if (!fixtureId || !pick || !(storedOdds > 0)) continue;
    let homeTeam = s.homeTeam || '';
    let awayTeam = s.awayTeam || '';
    let league = s.league || '';
    let odds = storedOdds;
    try {
      const found = await lookupMatch(fixtureId, sql);
      if (!found) continue;
      homeTeam = found.match.homeTeam || homeTeam;
      awayTeam = found.match.awayTeam || awayTeam;
      league = found.match.league || league;
      const current = oddsFor(found.match, found.odds, market, pick);
      if (current !== null && current > 0) odds = current;
    } catch (e) { /* feed unreachable: fall back to stored values */ }
    if (!(odds > 0)) continue;
    total *= odds;
    out.push({
      fixture_id: fixtureId,
      matchId: fixtureId,
      league,
      match: homeTeam && awayTeam ? `${homeTeam} vs ${awayTeam}` : (s.match || ''),
      homeTeam,
      awayTeam,
      pick,
      selection: pick,
      odds: round2(odds),
      market,
    });
  }
  return { enriched: out, totalOdds: round2(total) };
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

module.exports = { enrichSelections };
