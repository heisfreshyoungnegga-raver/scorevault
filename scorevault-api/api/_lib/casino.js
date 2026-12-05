// ScoreVault casino engine (phase 2) — server-side outcome generation.
// All three playable games (inventory §1.12): Car Crash (Aviator),
// Mines, Spin Da' Bottle. Every other casino tile is "coming soon" in
// the frontend with no backend calls — nothing is built for them.
//
// HOUSE EDGES (documented, deterministic from the code):
// - Car Crash: crash point X = 0.99 / (1 - U), U uniform in [0,1),
//   capped at 100x; U < 0.01 crashes instantly at 1.00x. A player who
//   cashes out at multiplier m is paid stake*m. Expected payout per
//   unit staked is 0.99 -> house edge 1%.
// - Mines: 25 tiles, B bombs (default 3). After k safe reveals the fair
//   multiplier is prod_{i<k} (25-i)/(25-B-i), times EDGE 0.97 (the
//   frontend's own cpMinesMultFor uses TOTAL 25, EDGE 0.97). House edge
//   3% per round.
// - Spin Da' Bottle: outcome uniform over UP / DOWN / MIDDLE; the
//   player picks UP or DOWN at spin. A match pays stake x 2 (the
//   frontend's own copy: "You won ... (stake × 2)"). P(win) = 1/3, so
//   RTP = 2/3 -> house edge 33.3%. MIDDLE always loses ("house takes
//   it"). This is steep but it is the literal frontend rule; Prince
//   should confirm the payout (flagged in backend-progress.md).
//
// Crash rounds are SHARED (all clients poll the same round): WAITING
// 6s -> RUNNING (multiplier = e^(0.06 * seconds since run start),
// capped at 50x for display, crash point capped at 100x) -> CRASHED
// when the multiplier reaches the crash point. State is a pure
// function of (started_at, crash_point, now) stored in aviator_rounds,
// so it survives stateless Vercel invocations. The crash point is
// NEVER exposed before the round crashes.
'use strict';

const crypto = require('node:crypto');
const { sql, ApiError, num } = require('./db');

const CRASH_WAIT_SECONDS = 6;
const CRASH_GROWTH = 0.06; // multiplier = e^(0.06 * t)
const CRASH_DISPLAY_CAP = 50;
const CRASH_POINT_CAP = 100;
const MINES_TOTAL = 25;
const MINES_EDGE = 0.97;

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function randomCrashPoint() {
  const u = crypto.randomInt(0, 1000000) / 1000000;
  if (u < 0.01) return 1;
  return round2(Math.min(CRASH_POINT_CAP, 0.99 / (1 - u)));
}

function crashMultiplierAt(elapsedSeconds) {
  return Math.exp(CRASH_GROWTH * elapsedSeconds);
}

// Current shared crash round + its derived state. Creates a new round
// when there is none, or when the last round crashed >5s ago.
async function currentCrashRound() {
  const rows = await sql`SELECT * FROM aviator_rounds ORDER BY started_at DESC LIMIT 1`;
  const now = Date.now();
  let round = rows[0] || null;
  if (round) {
    const start = new Date(round.started_at).getTime();
    const crashAt = start + CRASH_WAIT_SECONDS * 1000
      + (Math.log(Number(round.crash_point)) / CRASH_GROWTH) * 1000;
    if (now > crashAt + 5000) round = null; // stale: start a fresh round
  }
  if (!round) {
    const hash = crypto.randomBytes(8).toString('hex');
    const created = await sql`
      INSERT INTO aviator_rounds (hash, crash_point, started_at)
      VALUES (${hash}, ${randomCrashPoint()}, now())
      RETURNING *`;
    round = created[0];
  }
  return describeCrashRound(round, now);
}

function describeCrashRound(round, nowMs) {
  const now = nowMs || Date.now();
  const start = new Date(round.started_at).getTime();
  const waitMs = CRASH_WAIT_SECONDS * 1000;
  const crashPoint = Number(round.crash_point);
  if (now < start + waitMs) {
    return {
      round,
      state: 'WAITING',
      hash: round.hash,
      countdownSecondsRemaining: round2((start + waitMs - now) / 1000),
      multiplier: 1,
      crashPoint,
    };
  }
  const elapsed = (now - start - waitMs) / 1000;
  const mult = crashMultiplierAt(elapsed);
  if (mult >= crashPoint) {
    return { round, state: 'CRASHED', hash: round.hash, multiplier: crashPoint, crashPoint };
  }
  return {
    round,
    state: 'RUNNING',
    hash: round.hash,
    multiplier: round2(Math.min(mult, CRASH_DISPLAY_CAP)),
    crashPoint,
  };
}

function minesMultiplier(bombs, found) {
  if (found <= 0) return 1;
  let m = 1;
  for (let i = 0; i < found; i++) m *= (MINES_TOTAL - i) / (MINES_TOTAL - bombs - i);
  return round2(m * MINES_EDGE);
}

// Random bomb positions: `count` distinct tile indexes in [0, 25).
function randomBombs(count) {
  const tiles = Array.from({ length: MINES_TOTAL }, (_, i) => i);
  for (let i = tiles.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    [tiles[i], tiles[j]] = [tiles[j], tiles[i]];
  }
  return tiles.slice(0, count).sort((a, b) => a - b);
}

function publicCasinoSession(row) {
  return {
    id: row.id,
    roundId: row.id,
    game: row.game,
    stake: num(row.stake),
    status: row.status,
    state: row.state || {},
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

module.exports = {
  CRASH_WAIT_SECONDS,
  CRASH_GROWTH,
  CRASH_DISPLAY_CAP,
  MINES_TOTAL,
  MINES_EDGE,
  round2,
  randomCrashPoint,
  crashMultiplierAt,
  currentCrashRound,
  describeCrashRound,
  minesMultiplier,
  randomBombs,
  publicCasinoSession,
};
