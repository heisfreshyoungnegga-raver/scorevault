// POST /api/bets + GET /api/bets (inventory §1.7 #57-58).
//
// POST {stake, currency:'GHS', selections:[{matchId, market, selection,
//   submittedOdds}]} — submittedOdds is a 2dp STRING from the frontend.
// Validation (literal, inventory §7.1):
// - Non-admins must have a completed deposit first (deposit-first gate).
// - Stake must meet the branch minimum (settings.limits ghMinStake /
//   ngMinStake) and the wallet must cover it (debitWallet 422s).
// - Every selection's match must EXIST (ESPN feed, admin_matches, or
//   Render UUID map) and must not be finished. A match that cannot be
//   found is refused — fixtures are never invented.
// - ODDS TOLERANCE (decision, documented): where the feed has a current
//   1X2 line for the selection, the submitted odds must be within
//   max(0.10, 10% of current odds) of it, else 400 "Odds have changed".
//   Where the feed has NO line (non-1X2 markets, admin matches with no
//   stored odds, Render unreachable) the submitted odds are accepted
//   as-is — they cannot be verified — and the bet is still placed.
// - totalOdds is server-computed (product of submitted odds) and is
//   authoritative; potential_win = stake x totalOdds. The multi-bet
//   bonus is client-side only and is NOT applied (inventory §10 Q2).
// - The bet's bookingCode is a VERIFICATION code ('GB' + 6 chars).
//   The redeemable code is created separately via POST /api/booking/codes.
// - The stake is debited via wallet.js (BET_PLACE ledger row). If the
//   debit fails, the bet rows are removed and the 422 surfaces.
'use strict';

const crypto = require('node:crypto');
const { sql, ApiError, ok, handler, body, pageParams, getSetting, num } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { debitWallet } = require('../_lib/wallet');
const { publicBet } = require('../_lib/admin');
const { lookupMatch, oddsFor } = require('../_lib/odds');
const { enforceDepositFirst } = require('../_lib/gate');

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function betBookingCode() {
  let code = 'GB';
  for (let i = 0; i < 6; i++) code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
  return code;
}

function oddsWithinTolerance(submitted, current) {
  const tol = Math.max(0.10, 0.10 * current);
  return Math.abs(submitted - current) <= tol + 1e-9;
}

async function loadBetWithSelections(betId, userId) {
  const bets = await sql`SELECT * FROM bets WHERE id = ${betId} AND user_id = ${userId}`;
  if (!bets.length) return null;
  const sels = await sql`SELECT * FROM bet_selections WHERE bet_id = ${betId} ORDER BY created_at ASC`;
  return publicBet(bets[0], sels);
}

module.exports = handler(async (req, res) => {
  const { user } = await requireAuth(req);

  if (req.method === 'GET') {
    const { page, size, offset } = pageParams(req, 50, 100);
    const bets = await sql`
      SELECT * FROM bets WHERE user_id = ${user.id}
      ORDER BY placed_at DESC LIMIT ${size} OFFSET ${offset}`;
    const out = [];
    for (const b of bets) {
      const sels = await sql`SELECT * FROM bet_selections WHERE bet_id = ${b.id} ORDER BY created_at ASC`;
      out.push(publicBet(b, sels));
    }
    return ok(res, out);
  }

  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');

  const b = body(req);
  const stake = Number(b.stake);
  if (!Number.isFinite(stake) || stake <= 0) throw new ApiError(400, 'Enter a valid stake.');
  const currency = String(b.currency || 'GHS').toUpperCase();
  const selections = Array.isArray(b.selections) ? b.selections : [];
  if (!selections.length) throw new ApiError(400, 'Add at least one selection.');

  await enforceDepositFirst(user);
  const limits = await getSetting('limits');
  const minStake = currency === 'NGN'
    ? (limits.ngMinStake ?? 15000)
    : (limits.ghMinStake ?? 150);
  if (stake < minStake) throw new ApiError(400, `Minimum stake is ${minStake}.`);

  // Validate every selection before touching money.
  let totalOdds = 1;
  const legs = [];
  for (const s of selections) {
    const matchId = String(s.matchId || s.match_id || s.fixture_id || '').trim();
    const market = String(s.market || '1X2').toUpperCase();
    const selection = String(s.selection || s.pick || '').trim();
    const submitted = Number(s.submittedOdds ?? s.odds);
    if (!matchId || !selection || !Number.isFinite(submitted) || submitted <= 1) {
      throw new ApiError(400, 'Each selection needs a match, a pick and valid odds.');
    }
    const found = await lookupMatch(matchId, sql);
    if (!found) throw new ApiError(400, `Match not found: ${matchId}.`);
    const st = String(found.status || '').toUpperCase();
    if (st === 'COMPLETED' || st === 'FINISHED' || st === 'CANCELLED') {
      throw new ApiError(400, 'One of the matches has already finished.');
    }
    const current = oddsFor(found.match, found.odds, market, selection);
    if (current !== null && !oddsWithinTolerance(submitted, current)) {
      throw new ApiError(400, `Odds have changed for ${found.match.homeTeam} vs ${found.match.awayTeam}. Please refresh the slip.`);
    }
    totalOdds *= submitted;
    legs.push({
      fixtureId: matchId,
      market,
      selection,
      submittedOdds: Math.round(submitted * 100) / 100,
      homeTeam: found.match.homeTeam || '',
      awayTeam: found.match.awayTeam || '',
      league: found.match.league || '',
      kickoffAt: found.match.kickoffAt || null,
    });
  }
  totalOdds = Math.round(totalOdds * 100) / 100;
  const potentialWin = Math.round(stake * totalOdds * 100) / 100;
  const bookingCode = betBookingCode();

  const betRows = await sql`
    INSERT INTO bets (user_id, stake, currency, total_odds, potential_win, status, booking_code)
    VALUES (${user.id}, ${stake}, ${currency}, ${totalOdds}, ${potentialWin}, 'OPEN', ${bookingCode})
    RETURNING *`;
  const bet = betRows[0];
  try {
    for (const leg of legs) {
      await sql`
        INSERT INTO bet_selections
          (bet_id, fixture_id, market, selection, submitted_odds, home_team, away_team, league, kickoff_at)
        VALUES (${bet.id}, ${leg.fixtureId}, ${leg.market}, ${leg.selection}, ${leg.submittedOdds},
                ${leg.homeTeam}, ${leg.awayTeam}, ${leg.league}, ${leg.kickoffAt})`;
    }
    await debitWallet(user.id, stake, 'BET_PLACE', bet.id, { bookingCode });
  } catch (e) {
    await sql`DELETE FROM bet_selections WHERE bet_id = ${bet.id}`;
    await sql`DELETE FROM bets WHERE id = ${bet.id}`;
    throw e;
  }
  return ok(res, await loadBetWithSelections(bet.id, user.id), 201);
});
