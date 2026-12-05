// ScoreVault bet settlement (phase 2).
// Settles OPEN bets whose selections' matches are finished, using the
// ESPN results feed (state 'post' + scores) plus FINISHED admin_matches.
// No settlement endpoint is called by the frontend (inventory §10 Q3);
// settlement is server-side. Triggered manually via
// POST /api/admin/bets/settle (and per-match via
// POST /api/admin/matches/{id}/settle). There is NO cron yet — the
// site-owner auto_settle_daily toggle is persisted and read here, but
// no scheduled worker exists; that is a follow-up.
//
// Rules (literal):
// - A leg is decided by outcomeOfLeg() from the final score (1X2,
//   CORRECT_SCORE, OVER_UNDER, BTTS). Legs in markets with no rule stay
//   OPEN and keep the whole bet OPEN.
// - Any leg LOST -> bet LOST (no credit). All legs WON -> bet WON and
//   the wallet is credited potential_win via wallet.js (BET_WIN ledger
//   row). All legs VOID -> bet VOID and the stake is refunded.
// - VOID legs are dropped from the odds: effective odds = product of
//   the non-VOID legs' submitted odds; WON credit = stake x effective
//   odds (the multi-bet bonus is client-side only — inventory §10 Q2 —
//   and is NOT applied server-side; flagged in backend-progress.md).
// - Idempotent: only OPEN bets / OPEN legs are touched, so re-running
//   settle never double-credits.
'use strict';

const { sql, num } = require('./db');
const { creditWallet } = require('./wallet');
const { fetchResultsMap, outcomeOfLeg } = require('./odds');

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

async function settleBets({ matchId } = {}) {
  const results = await fetchResultsMap(sql);
  const bets = matchId
    ? await sql`
        SELECT b.* FROM bets b
        JOIN bet_selections s ON s.bet_id = b.id
        WHERE b.status = 'OPEN' AND s.fixture_id = ${matchId}`
    : await sql`SELECT * FROM bets WHERE status = 'OPEN' ORDER BY placed_at ASC`;
  const out = { checked: bets.length, won: 0, lost: 0, void: 0, refunded: 0, credited: 0, stillOpen: 0 };
  for (const bet of bets) {
    const sels = await sql`SELECT * FROM bet_selections WHERE bet_id = ${bet.id} ORDER BY created_at ASC`;
    let anyLost = false;
    let allDecided = true;
    let anyVoid = false;
    let effectiveOdds = 1;
    for (const s of sels) {
      if (s.status !== 'OPEN') {
        if (s.status === 'VOID') anyVoid = true;
        else if (s.status === 'LOST') anyLost = true;
        else if (s.status === 'WON') effectiveOdds *= Number(s.submitted_odds);
        continue;
      }
      const res = results.get(s.fixture_id);
      if (!res) { allDecided = false; continue; }
      const outcome = outcomeOfLeg(
        s.market, s.selection, res.scoreHome, res.scoreAway,
        { homeTeam: s.home_team, awayTeam: s.away_team },
      );
      if (!outcome) { allDecided = false; continue; }
      await sql`UPDATE bet_selections SET status = ${outcome} WHERE id = ${s.id}`;
      if (outcome === 'LOST') anyLost = true;
      else if (outcome === 'VOID') anyVoid = true;
      else effectiveOdds *= Number(s.submitted_odds);
    }
    if (!allDecided) { out.stillOpen++; continue; }
    const settledAt = new Date().toISOString();
    if (anyLost) {
      await sql`UPDATE bets SET status = 'LOST', settled_at = ${settledAt} WHERE id = ${bet.id}`;
      out.lost++;
    } else if (anyVoid && effectiveOdds === 1) {
      // Every leg void: refund the stake (ADJUSTMENT, not BET_WIN, so
      // a void refund never counts as a "win" for the withdrawal gate).
      await creditWallet(bet.user_id, Number(bet.stake), 'ADJUSTMENT', bet.id, { voidRefund: true, betId: bet.id });
      await sql`UPDATE bets SET status = 'VOID', settled_at = ${settledAt} WHERE id = ${bet.id}`;
      out.void++;
      out.refunded = round2(out.refunded + Number(bet.stake));
    } else {
      const win = round2(Number(bet.stake) * effectiveOdds);
      await creditWallet(bet.user_id, win, 'BET_WIN', bet.id, { betId: bet.id, effectiveOdds });
      await sql`
        UPDATE bets SET status = 'WON', total_odds = ${effectiveOdds},
          potential_win = ${win}, settled_at = ${settledAt} WHERE id = ${bet.id}`;
      out.won++;
      out.credited = round2(out.credited + win);
    }
  }
  return out;
}

// Settle one admin match: mark it FINISHED (using its planned final
// score when no live score was set), then settle bets on it.
async function settleAdminMatch(matchId) {
  const rows = await sql`SELECT * FROM admin_matches WHERE id = ${matchId}`;
  if (!rows.length) return { error: 'Match not found.' };
  const m = rows[0];
  const sh = m.score_home !== null ? m.score_home : m.final_score_home;
  const sa = m.score_away !== null ? m.score_away : m.final_score_away;
  await sql`
    UPDATE admin_matches
    SET status = 'FINISHED',
        score_home = ${sh}, score_away = ${sa},
        settled_at = now(), updated_at = now()
    WHERE id = ${matchId}`;
  const settled = await settleBets({ matchId });
  return { matchId, scoreHome: sh, scoreAway: sa, settled };
}

module.exports = { settleBets, settleAdminMatch, round2 };
