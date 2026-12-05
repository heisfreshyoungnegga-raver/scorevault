// ScoreVault phase-2 odds / results helpers.
// Match identity: 'espn-<n>' (ESPN feed) or a Render UUID (legacy feed)
// or an admin_matches uuid (admin-created matches, stored locally).
// Odds come from the ESPN feed (DraftKings moneylines -> decimal 1X2,
// ScoreVault deterministic fallback when ESPN has no line). Admin
// matches have NO odds stored anywhere (inventory §10 Q1) — lookups
// return odds: [] for them and callers must accept submitted odds.
//
// No fixture/team/kickoff/result is ever invented here: a lookup that
// finds nothing returns null and the caller refuses the bet.
'use strict';

const {
  fetchMatches, applyRenderIds, resolveEspnDetail, getRenderMap, dayRange,
} = require('./espn');

// Map a 1X2 selection string to HOME / DRAW / AWAY against a match.
// Accepts team names, 'Draw'/'X', '1'/'2', and HOME/DRAW/AWAY already.
function sideOf(selection, match) {
  const s = String(selection || '').trim();
  if (!s) return null;
  const up = s.toUpperCase();
  if (up === 'DRAW' || up === 'X' || up === 'TIE') return 'DRAW';
  if (up === 'HOME' || up === '1') return 'HOME';
  if (up === 'AWAY' || up === '2') return 'AWAY';
  if (match) {
    if (s === match.homeTeam || s === match.home_team) return 'HOME';
    if (s === match.awayTeam || s === match.away_team) return 'AWAY';
  }
  return null;
}

// Resolve a match id to {source, match, odds, status, scoreHome, scoreAway}.
// match: {id, league, homeTeam, awayTeam, kickoffAt, status, scoreHome,
//   scoreAway}; odds: [{selection, odd, market}] (1X2 only). Returns null
// when the match cannot be found anywhere.
async function lookupMatch(matchId, db) {
  const id = String(matchId || '').trim();
  if (!id) return null;
  // 1. Admin-created match (local table). admin_matches.id is a UUID,
  // so only query it for UUID-shaped ids — an 'espn-…' id would make
  // Postgres throw 'invalid input syntax for type uuid'.
  if (db && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) {
    const rows = await db`
      SELECT * FROM admin_matches WHERE id = ${id}`;
    if (rows.length) {
      const r = rows[0];
      return {
        source: 'admin',
        match: {
          id: r.id, league: r.league, homeTeam: r.home_team, awayTeam: r.away_team,
          kickoffAt: r.kickoff_at, status: r.status,
          scoreHome: r.score_home, scoreAway: r.score_away,
        },
        odds: [],
        status: r.status,
        scoreHome: r.score_home, scoreAway: r.score_away,
      };
    }
  }
  // 2. ESPN match.
  if (id.startsWith('espn-')) {
    const num = id.slice(5);
    if (!/^\d+$/.test(num)) return null;
    const hit = await resolveEspnDetail(num);
    if (!hit) return null;
    return {
      source: 'espn',
      match: hit.match,
      odds: hit.odds || [],
      status: hit.match.status,
      scoreHome: hit.match.scoreHome, scoreAway: hit.match.scoreAway,
    };
  }
  // 3. Legacy Render UUID — reverse-lookup in Render's lists. The map
  // only translates the UUID to the ESPN id; the ODDS always come from
  // ESPN (the live feed), never from Render's own list — Render's odds
  // are a different (stale) line and would reject bets placed at the
  // ESPN odds the frontend shows. Fall back to Render's match/odds
  // only if ESPN cannot resolve the event at all.
  try {
    const map = await getRenderMap();
    for (const [extId, v] of map) {
      if (v.uuid === id) {
        const num = String(extId || '').replace(/^espn-/, '');
        if (/^\d+$/.test(num)) {
          const hit = await resolveEspnDetail(num);
          if (hit) {
            return {
              source: 'espn',
              match: hit.match,
              odds: hit.odds || [],
              status: hit.match.status,
              scoreHome: hit.match.scoreHome, scoreAway: hit.match.scoreAway,
            };
          }
        }
        return {
          source: 'render',
          match: v.match,
          odds: v.odds || [],
          status: v.match.status,
          scoreHome: v.match.scoreHome, scoreAway: v.match.scoreAway,
        };
      }
    }
  } catch (e) { /* Render unreachable — fall through to null */ }
  return null;
}

// Current decimal odds for one selection of a match, or null when the
// feed has no line for it. Only the 1X2 market is resolvable from the
// ESPN feed; other markets return null (caller accepts submitted odds).
function oddsFor(match, odds, market, selection) {
  const m = String(market || '1X2').toUpperCase();
  if (m !== '1X2' && m !== 'MATCH_RESULT') return null;
  const side = sideOf(selection, match);
  if (!side) return null;
  const want = side === 'HOME' ? match.homeTeam : side === 'AWAY' ? match.awayTeam : 'Draw';
  for (const o of odds || []) {
    const sel = String(o.selection || '');
    if (sel === want) return Number(o.odd);
    if (side === 'DRAW' && (sel.toUpperCase() === 'DRAW' || sel.toUpperCase() === 'X')) {
      return Number(o.odd);
    }
  }
  return null;
}

// Decide one leg from a final score. Returns 'WON' | 'LOST' | 'VOID' |
// null (cannot decide — unknown market or unparseable selection).
// Supported: 1X2 / MATCH_RESULT, CORRECT_SCORE ("2-1", "2:1"),
// OVER_UNDER ("Over 2.5" / "Under 2.5"), BTTS ("Yes" / "No" / "GG").
function outcomeOfLeg(market, selection, scoreHome, scoreAway, match) {
  if (scoreHome === null || scoreHome === undefined ||
      scoreAway === null || scoreAway === undefined) return null;
  const m = String(market || '1X2').toUpperCase();
  const sel = String(selection || '').trim();
  if (m === '1X2' || m === 'MATCH_RESULT') {
    const side = sideOf(sel, match);
    if (!side) return null;
    const actual = scoreHome > scoreAway ? 'HOME' : scoreAway > scoreHome ? 'AWAY' : 'DRAW';
    return side === actual ? 'WON' : 'LOST';
  }
  if (m === 'CORRECT_SCORE') {
    const mm = sel.match(/^(\d+)\s*[-:]\s*(\d+)$/);
    if (!mm) return null;
    return (Number(mm[1]) === Number(scoreHome) && Number(mm[2]) === Number(scoreAway))
      ? 'WON' : 'LOST';
  }
  if (m === 'OVER_UNDER') {
    const mm = sel.match(/^(over|under)\s+(\d+(?:\.\d+)?)$/i);
    if (!mm) return null;
    const total = Number(scoreHome) + Number(scoreAway);
    const line = Number(mm[2]);
    if (total === line) return 'VOID'; // push
    const over = total > line;
    return (mm[1].toLowerCase() === 'over') === over ? 'WON' : 'LOST';
  }
  if (m === 'BTTS') {
    const up = sel.toUpperCase();
    const yes = up === 'YES' || up === 'GG' || up === 'BOTH';
    const no = up === 'NO' || up === 'NG';
    if (!yes && !no) return null;
    const both = Number(scoreHome) > 0 && Number(scoreAway) > 0;
    return both === yes ? 'WON' : 'LOST';
  }
  return null; // other markets: no rule — leave the leg OPEN
}

// Finished-match results map for settlement: keys are 'espn-<n>' and
// Render UUIDs; values {scoreHome, scoreAway}. Admin FINISHED matches
// are merged in (their uuid is the key).
async function fetchResultsMap(db) {
  const map = new Map();
  try {
    const raw = await fetchMatches({
      dates: dayRange(-7, 0),
      states: new Set(['post']),
      market: '1x2',
    });
    await applyRenderIds(raw);
    for (const it of raw) {
      const m = it.match;
      map.set(m.externalId || m.id, {
        scoreHome: m.scoreHome, scoreAway: m.scoreAway,
      });
      if (m.id && m.id !== m.externalId) {
        map.set(m.id, { scoreHome: m.scoreHome, scoreAway: m.scoreAway });
      }
    }
  } catch (e) { /* ESPN unreachable — admin matches may still settle */ }
  if (db) {
    const rows = await db`SELECT * FROM admin_matches WHERE status = 'FINISHED'`;
    for (const r of rows) {
      if (r.score_home !== null && r.score_away !== null) {
        map.set(r.id, { scoreHome: r.score_home, scoreAway: r.score_away });
      } else if (r.final_score_home !== null && r.final_score_away !== null) {
        map.set(r.id, { scoreHome: r.final_score_home, scoreAway: r.final_score_away });
      }
    }
  }
  return map;
}

module.exports = {
  sideOf,
  lookupMatch,
  oddsFor,
  outcomeOfLeg,
  fetchResultsMap,
};
