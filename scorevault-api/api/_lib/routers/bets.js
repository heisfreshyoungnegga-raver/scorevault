// /api/bets/* sub-routes (inventory §1.7 #59-62).
// Router lib (explicit route files call route()): this file serves every path under /api/bets/ other
// than the exact /api/bets root (api/bets/index.js).
//
// - GET /api/bets/unseen-wins — WON bets not yet dismissed (win_seen
//   false). The frontend also computes leg-wins locally; the server list
//   is the trophy source (pickServerWin).
// - POST /api/bets/{id}/dismiss-win — marks win_seen = true.
// - GET /api/bets/{id}/cashout/preview?pct=100 — estimated payout.
// - POST /api/bets/{id}/cashout/full — pays out and marks CASHED_OUT.
//
// CASHOUT MARGIN (decision, documented): estimatedPayout = stake x
// totalOdds x prod(currentOdds_i / submittedOdds_i over still-open
// legs) x 0.90 (10% margin), capped at potential_win. A leg whose
// match finished is decided from the final score (WON -> factor 1,
// LOST -> UNAVAILABLE, VOID -> factor 1/submittedOdds). Refused
// (status UNAVAILABLE, payout 0) when any leg is lost, the match is
// finished without a resolvable result, or current odds are
// unavailable for an open leg. pct scales the payout (frontend always
// sends 100).
'use strict';
// Router lib: explicit route files under api/ call route(req, res, rest).
// (Was [...all].js; Vercel catch-alls match only one path segment here.)

const { sql, ApiError, ok, query, num } = require('../db');
const { requireAuth } = require('../auth');
const { creditWallet } = require('../wallet');
const { publicBet } = require('../admin');
const { lookupMatch, oddsFor, outcomeOfLeg, fetchResultsMap } = require('../odds');

const CASHOUT_MARGIN = 0.90;

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

async function loadBet(req, userId) {
  const id = req.params && req.params.id;
  // bets.id is a UUID: a non-UUID path segment is a 404, not a 500
  // (Postgres would throw 'invalid input syntax for type uuid').
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(id || ''))) {
    throw new ApiError(404, 'Bet not found.');
  }
  const rows = await sql`SELECT * FROM bets WHERE id = ${id} AND user_id = ${userId}`;
  if (!rows.length) throw new ApiError(404, 'Bet not found.');
  const sels = await sql`SELECT * FROM bet_selections WHERE bet_id = ${id} ORDER BY created_at ASC`;
  return { bet: rows[0], sels };
}

// Price a cashout. Returns {status, estimatedPayout}.
// The full ESPN results sweep (fetchResultsMap: 47 leagues x 7 days)
// is LAZY here: it runs only when a leg's match is finished AND the
// lookup's own scores are missing. lookupMatch already returns the
// final score for a finished ESPN/admin match, so an upcoming leg is
// priced from the cached live odds with no sweep at all.
async function priceCashout(bet, sels) {
  if (bet.status !== 'OPEN') return { status: 'UNAVAILABLE', estimatedPayout: 0 };
  let results = null;
  const getResults = async () => {
    if (!results) results = await fetchResultsMap(sql);
    return results;
  };
  let factor = 1;
  for (const s of sels) {
    if (s.status === 'LOST') return { status: 'UNAVAILABLE', estimatedPayout: 0 };
    if (s.status === 'WON') continue; // locked in at submitted odds
    if (s.status === 'VOID') { factor *= 1 / Number(s.submitted_odds); continue; }
    const found = await lookupMatch(s.fixture_id, sql);
    if (!found) return { status: 'UNAVAILABLE', estimatedPayout: 0 };
    const st = String(found.status || '').toUpperCase();
    if (st === 'COMPLETED' || st === 'FINISHED') {
      // Decide the leg from the final score: prefer the lookup's own
      // scores; the results sweep is only the fallback when they are
      // missing. (The old code swept first, so a finished leg older
      // than the sweep window came back UNAVAILABLE; this is strictly
      // more capable.)
      let sh = found.scoreHome;
      let sa = found.scoreAway;
      if (sh === null || sh === undefined || sa === null || sa === undefined) {
        const res = (await getResults()).get(s.fixture_id);
        if (!res) return { status: 'UNAVAILABLE', estimatedPayout: 0 };
        sh = res.scoreHome;
        sa = res.scoreAway;
      }
      const outcome = outcomeOfLeg(
        s.market, s.selection, sh, sa,
        { homeTeam: s.home_team, awayTeam: s.away_team },
      );
      if (outcome === 'LOST') return { status: 'UNAVAILABLE', estimatedPayout: 0 };
      if (outcome === 'WON') continue;
      if (outcome === 'VOID') { factor *= 1 / Number(s.submitted_odds); continue; }
      return { status: 'UNAVAILABLE', estimatedPayout: 0 };
    }
    const current = oddsFor(found.match, found.odds, s.market, s.selection);
    if (current === null || !(current > 0)) return { status: 'UNAVAILABLE', estimatedPayout: 0 };
    factor *= current / Number(s.submitted_odds);
  }
  const est = round2(Math.min(
    Number(bet.potential_win),
    Number(bet.stake) * Number(bet.total_odds) * factor * CASHOUT_MARGIN,
  ));
  if (!(est > 0)) return { status: 'UNAVAILABLE', estimatedPayout: 0 };
  return { status: 'AVAILABLE', estimatedPayout: est };
}

async function route(req, res, rest) {
  const { user } = await requireAuth(req);

  if (req.method === 'GET' && rest.length === 1 && rest[0] === 'unseen-wins') {
    const bets = await sql`
      SELECT * FROM bets WHERE user_id = ${user.id} AND status = 'WON' AND win_seen = false
      ORDER BY settled_at DESC LIMIT 50`;
    const out = [];
    for (const b of bets) {
      const sels = await sql`SELECT * FROM bet_selections WHERE bet_id = ${b.id} ORDER BY created_at ASC`;
      out.push(publicBet(b, sels));
    }
    return ok(res, out);
  }

  if (rest.length >= 2 && rest[0]) {
    const id = decodeURIComponent(rest[0]);
    req.params = { id };
    if (req.method === 'POST' && rest[1] === 'dismiss-win') {
      await sql`UPDATE bets SET win_seen = true WHERE id = ${id} AND user_id = ${user.id}`;
      return ok(res, { dismissed: true });
    }
    if (rest[1] === 'cashout' && rest[2] === 'preview' && req.method === 'GET') {
      const { bet, sels } = await loadBet(req, user.id);
      const priced = await priceCashout(bet, sels);
      const pct = Math.min(100, Math.max(0, Number(query(req).pct || 100)));
      if (priced.status === 'AVAILABLE' && pct !== 100) {
        priced.estimatedPayout = round2(priced.estimatedPayout * pct / 100);
      }
      return ok(res, priced);
    }
    if (rest[1] === 'cashout' && rest[2] === 'full' && req.method === 'POST') {
      const { bet, sels } = await loadBet(req, user.id);
      const priced = await priceCashout(bet, sels);
      if (priced.status !== 'AVAILABLE' || !(priced.estimatedPayout > 0)) {
        throw new ApiError(409, 'Cashout is not available for this bet.');
      }
      const payout = priced.estimatedPayout;
      await creditWallet(user.id, payout, 'CASHOUT', bet.id, { betId: bet.id });
      await sql`
        UPDATE bets SET status = 'CASHED_OUT', cashout_payout = ${payout},
          settled_at = now() WHERE id = ${bet.id} AND status = 'OPEN'`;
      return ok(res, { payout });
    }
  }
  throw new ApiError(404, 'Not found.');
}

module.exports = { route };
