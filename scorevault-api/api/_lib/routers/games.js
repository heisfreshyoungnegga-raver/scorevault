// /api/games/* — the 3 playable casino games (inventory §1.12).
// Router lib (explicit route files call route()): serves every path under /api/games/.
// - POST /api/games/aviator/play {stake}
// - GET  /api/games/aviator/current
// - POST /api/games/aviator/cashout {roundId, cashoutAt}
// - GET  /api/games/aviator/history?limit=15
// - POST /api/games/mines/start {stake, bombCount}
// - POST /api/games/mines/reveal {roundId, tileIdx}
// - POST /api/games/mines/cashout {roundId}
// - GET  /api/games/mines/history?limit=20
// - POST /api/games/spin-da-bottle/play {choice, stake}
// - GET  /api/games/spin-da-bottle/history?limit=20
// Outcome logic + house edges are documented in api/_lib/casino.js.
// Stakes debit / wins credit via wallet.js (GAME_BET / GAME_WIN ledger
// kinds); balances can never go negative (debitWallet enforces it).
'use strict';
// Router lib: explicit route files under api/ call route(req, res, rest).
// (Was [...all].js; Vercel catch-alls match only one path segment here.)

const crypto = require('node:crypto');
const { sql, ApiError, ok, query, body, num } = require('../db');
const { requireAuth } = require('../auth');
const { debitWallet, creditWallet, getBalance } = require('../wallet');
const {
  currentCrashRound, describeCrashRound, minesMultiplier, randomBombs,
  MINES_TOTAL, round2,
} = require('../casino');

async function ownSession(userId, sessionId, game) {
  const rows = await sql`
    SELECT * FROM casino_sessions WHERE id = ${sessionId} AND user_id = ${userId}
    AND game = ${game}`;
  if (!rows.length) throw new ApiError(404, 'Round not found.');
  return rows[0];
}

async function updateSession(id, state, status) {
  const rows = await sql`
    UPDATE casino_sessions SET state = ${JSON.stringify(state)}::jsonb,
      status = ${status}, updated_at = now() WHERE id = ${id} RETURNING *`;
  return rows[0];
}

// --------------------------------------------------------------- aviator
async function aviatorPlay(user, b) {
  const stake = Number(b.stake);
  if (!Number.isFinite(stake) || stake < 1) throw new ApiError(400, 'Enter a stake of at least 1.');
  const cur = await currentCrashRound();
  if (cur.state !== 'WAITING') throw new ApiError(409, 'Round already started. Wait for the next round.');
  const deb = await debitWallet(user.id, stake, 'GAME_BET', null, { game: 'crash' });
  const rows = await sql`
    INSERT INTO casino_sessions (user_id, game, state, stake, status)
    VALUES (${user.id}, 'crash',
      ${JSON.stringify({ roundId: cur.round.id, hash: cur.hash, stake })}::jsonb,
      ${stake}, 'ACTIVE')
    RETURNING *`;
  return { id: rows[0].id, roundId: rows[0].id, hash: cur.hash, stake, walletBalance: deb.balance };
}

async function aviatorCurrent() {
  const cur = await currentCrashRound();
  if (cur.state === 'WAITING') {
    return { hash: cur.hash, state: 'WAITING', countdownSecondsRemaining: cur.countdownSecondsRemaining };
  }
  if (cur.state === 'RUNNING') {
    return { hash: cur.hash, state: 'RUNNING', multiplier: cur.multiplier };
  }
  return { hash: cur.hash, state: 'CRASHED', crashPoint: cur.crashPoint, multiplier: cur.crashPoint };
}

async function aviatorCashout(user, b) {
  const session = await ownSession(user.id, String(b.roundId || ''), 'crash');
  if (session.status !== 'ACTIVE') throw new ApiError(409, 'This round is already settled.');
  const st = session.state || {};
  const rows = await sql`SELECT * FROM aviator_rounds WHERE id = ${st.roundId}`;
  if (!rows.length) throw new ApiError(409, 'Round not found.');
  const cur = describeCrashRound(rows[0]);
  if (cur.state === 'CRASHED') throw new ApiError(409, 'The car already crashed.');
  const stake = Number(session.stake);
  let payAt;
  if (cur.state === 'WAITING') {
    payAt = 1; // round has not started: stake back, no profit
  } else {
    const asked = Number(b.cashoutAt);
    if (!Number.isFinite(asked) || asked < 1) throw new ApiError(400, 'Enter a valid cash-out multiplier.');
    // Small tolerance for client/server clock skew: pay at most the
    // server multiplier right now, never more than asked + 0.05.
    payAt = Math.min(asked, cur.multiplier);
    if (asked > cur.multiplier + 0.05) payAt = cur.multiplier;
    payAt = Math.max(1, round2(payAt));
  }
  const payout = round2(stake * payAt);
  const cred = await creditWallet(user.id, payout, 'GAME_WIN', session.id, { game: 'crash', multiplier: payAt });
  await updateSession(session.id, { ...st, cashedAt: payAt, payout }, 'CASHED_OUT');
  return { multiplier: payAt, payout, walletBalance: cred.balance };
}

async function aviatorHistory(user, q) {
  const limit = Math.min(50, Math.max(1, parseInt(q.limit, 10) || 15));
  const rows = await sql`
    SELECT * FROM aviator_rounds ORDER BY started_at DESC LIMIT ${limit}`;
  return rows.map((r) => ({
    id: r.id,
    hash: r.hash,
    crashPoint: num(r.crash_point),
    result: { crashPoint: num(r.crash_point) },
    createdAt: r.created_at,
  }));
}

// ----------------------------------------------------------------- mines
async function minesStart(user, b) {
  const stake = Number(b.stake);
  if (!Number.isFinite(stake) || stake < 1) throw new ApiError(400, 'Enter a stake of at least 1.');
  let bombs = Number(b.bombCount);
  if (!Number.isFinite(bombs)) bombs = 3;
  bombs = Math.max(1, Math.min(24, Math.floor(bombs)));
  const deb = await debitWallet(user.id, stake, 'GAME_BET', null, { game: 'mines', bombCount: bombs });
  const rows = await sql`
    INSERT INTO casino_sessions (user_id, game, state, stake, status)
    VALUES (${user.id}, 'mines',
      ${JSON.stringify({ bombs: randomBombs(bombs), bombCount: bombs, revealed: [], found: 0, multiplier: 1, stake })}::jsonb,
      ${stake}, 'ACTIVE')
    RETURNING *`;
  return {
    roundId: rows[0].id,
    multiplier: 1,
    potentialPayout: round2(stake),
    walletBalance: deb.balance,
  };
}

async function minesReveal(user, b) {
  const session = await ownSession(user.id, String(b.roundId || ''), 'mines');
  if (session.status !== 'ACTIVE') throw new ApiError(409, 'This round is already settled.');
  const st = session.state || {};
  const idx = Number(b.tileIdx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= MINES_TOTAL) {
    throw new ApiError(400, 'Enter a valid tile.');
  }
  const revealed = st.revealed || [];
  if (revealed.includes(idx)) throw new ApiError(400, 'Tile already revealed.');
  const stake = Number(session.stake);
  if ((st.bombs || []).includes(idx)) {
    await updateSession(session.id, { ...st, revealed: [...revealed, idx] }, 'LOST');
    const bal = await getBalance(user.id);
    return { result: 'BOMB', bombPositions: st.bombs, newBalance: bal.balance };
  }
  const found = (st.found || 0) + 1;
  const mult = minesMultiplier(st.bombCount || 3, found);
  const newState = { ...st, revealed: [...revealed, idx], found, multiplier: mult };
  const safeTotal = MINES_TOTAL - (st.bombCount || 3);
  if (found >= safeTotal) {
    // Board cleared: auto-win at the max multiplier.
    const payout = round2(stake * mult);
    const cred = await creditWallet(user.id, payout, 'GAME_WIN', session.id, { game: 'mines', multiplier: mult });
    await updateSession(session.id, { ...newState, payout }, 'COMPLETED');
    return { result: 'AUTO_WIN', payout, multiplier: mult, newBalance: cred.balance };
  }
  await updateSession(session.id, newState, 'ACTIVE');
  return {
    result: 'SAFE',
    diamondsFound: found,
    multiplier: mult,
    potentialPayout: round2(stake * mult),
  };
}

async function minesCashout(user, b) {
  const session = await ownSession(user.id, String(b.roundId || ''), 'mines');
  if (session.status !== 'ACTIVE') throw new ApiError(409, 'This round is already settled.');
  const st = session.state || {};
  const found = st.found || 0;
  if (found < 1) throw new ApiError(400, 'Reveal at least one gem before cashing out.');
  const mult = minesMultiplier(st.bombCount || 3, found);
  const payout = round2(Number(session.stake) * mult);
  const cred = await creditWallet(user.id, payout, 'GAME_WIN', session.id, { game: 'mines', multiplier: mult });
  await updateSession(session.id, { ...st, payout }, 'CASHED_OUT');
  return { multiplier: mult, payout, bombPositions: st.bombs, newBalance: cred.balance };
}

async function minesHistory(user, q) {
  const limit = Math.min(50, Math.max(1, parseInt(q.limit, 10) || 20));
  const rows = await sql`
    SELECT * FROM casino_sessions WHERE user_id = ${user.id} AND game = 'mines'
    ORDER BY created_at DESC LIMIT ${limit}`;
  return rows.map((r) => ({
    roundId: r.id,
    stake: num(r.stake),
    bombCount: (r.state || {}).bombCount,
    diamondsFound: (r.state || {}).found || 0,
    multiplier: (r.state || {}).multiplier || 1,
    payout: (r.state || {}).payout || 0,
    status: r.status,
    createdAt: r.created_at,
  }));
}

// ---------------------------------------------------------- spin da bottle
async function bottlePlay(user, b) {
  const stake = Number(b.stake);
  if (!Number.isFinite(stake) || stake < 1) throw new ApiError(400, 'Enter a stake of at least 1.');
  const choice = String(b.choice || '').trim().toUpperCase();
  if (choice !== 'UP' && choice !== 'DOWN') throw new ApiError(400, 'Pick UP or DOWN.');
  const outcome = ['UP', 'DOWN', 'MIDDLE'][crypto.randomInt(0, 3)];
  const won = choice === outcome;
  const payout = won ? round2(stake * 2) : 0;
  await debitWallet(user.id, stake, 'GAME_BET', null, { game: 'bottle', choice });
  let balanceAfter;
  if (won) {
    const cred = await creditWallet(user.id, payout, 'GAME_WIN', null, { game: 'bottle', outcome });
    balanceAfter = cred.balance;
  } else {
    balanceAfter = (await getBalance(user.id)).balance;
  }
  const rows = await sql`
    INSERT INTO casino_sessions (user_id, game, state, stake, status)
    VALUES (${user.id}, 'bottle',
      ${JSON.stringify({ choice, outcome, won, payout })}::jsonb,
      ${stake}, 'COMPLETED')
    RETURNING *`;
  return {
    id: rows[0].id, roundId: rows[0].id, outcome, won, payout,
    balanceAfter, createdAt: rows[0].created_at,
  };
}

async function bottleHistory(user, q) {
  const limit = Math.min(50, Math.max(1, parseInt(q.limit, 10) || 20));
  const rows = await sql`
    SELECT * FROM casino_sessions WHERE user_id = ${user.id} AND game = 'bottle'
    ORDER BY created_at DESC LIMIT ${limit}`;
  return rows.map((r) => ({
    roundId: r.id,
    choice: (r.state || {}).choice,
    outcome: (r.state || {}).outcome,
    won: !!(r.state || {}).won,
    payout: num((r.state || {}).payout || 0),
    stake: num(r.stake),
    createdAt: r.created_at,
  }));
}

async function route(req, res, rest) {
  const { user } = await requireAuth(req);
  const q = query(req);
  const b = body(req);
  const game = rest[0];
  const action = rest[1] || '';
  if (!game) throw new ApiError(404, 'Not found.');
  if (game === 'aviator') {
    if (req.method === 'POST' && action === 'play') return ok(res, await aviatorPlay(user, b), 201);
    if (req.method === 'GET' && action === 'current') return ok(res, await aviatorCurrent());
    if (req.method === 'POST' && action === 'cashout') return ok(res, await aviatorCashout(user, b));
    if (req.method === 'GET' && action === 'history') return ok(res, await aviatorHistory(user, q));
  }
  if (game === 'mines') {
    if (req.method === 'POST' && action === 'start') return ok(res, await minesStart(user, b), 201);
    if (req.method === 'POST' && action === 'reveal') return ok(res, await minesReveal(user, b));
    if (req.method === 'POST' && action === 'cashout') return ok(res, await minesCashout(user, b));
    if (req.method === 'GET' && action === 'history') return ok(res, await minesHistory(user, q));
  }
  if (game === 'spin-da-bottle') {
    if (req.method === 'POST' && action === 'play') return ok(res, await bottlePlay(user, b), 201);
    if (req.method === 'GET' && action === 'history') return ok(res, await bottleHistory(user, q));
  }
  throw new ApiError(404, 'Not found.');
}

module.exports = { route };
