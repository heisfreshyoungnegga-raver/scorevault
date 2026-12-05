// ScoreVault shared DB layer (phase 1, backend-core worker).
// Neon serverless driver (fetch-based — correct for Vercel functions).
// Reads DATABASE_URL (app role scorevault_app). Lazily initialised so
// importing this file never throws when DATABASE_URL is unset (e.g. the
// public ESPN feed functions, which do not touch the DB).
//
// MONEY: numeric(12,2) in MAJOR units (cedis GHS / naira NGN) — see
// schema-core.sql. The Neon HTTP driver returns numeric columns as
// strings; use num() when a money value leaves the server.
'use strict';

const { neon } = require('@neondatabase/serverless');

let _client = null;

function getClient() {
  if (!_client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error('DATABASE_URL is not configured');
    _client = neon(url);
  }
  return _client;
}

// Tagged-template query function, e.g. await sql`SELECT * FROM users WHERE id = ${id}`
function sql(strings, ...values) {
  return getClient()(strings, ...values);
}

// Raw query with $1-style params (for dynamic SQL built by callers).
sql.query = (text, params) => getClient().query(text, params || []);

// Run an array of queries in ONE transaction. Queries must be built with
// the `sql` tag (they are lazy until awaited), e.g.
//   await tx([ sql`INSERT ...`, sql`UPDATE ...` ])
// Returns an array of results, one per query, in order. On any failure
// the whole transaction rolls back.
sql.transaction = (queries) => getClient().transaction(queries);

// ------------------------------------------------------------------
// Small helpers shared by every route.
// ------------------------------------------------------------------

// HTTP error with a status the handler wrapper turns into a JSON body.
class ApiError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Success envelope the frontend expects: {success, data}. BAPI.call
// unwraps `data` when present.
function ok(res, data, status = 200) {
  return res.status(status).json({ success: true, data });
}

function fail(res, err) {
  const status = (err && err.status) || 500;
  const message = (err && err.message) || 'Internal error';
  if (status >= 500) console.error('[scorevault]', err);
  return res.status(status).json({ success: false, message });
}

// Wrap a Vercel handler so thrown ApiErrors become JSON responses.
function handler(fn) {
  return async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      fail(res, err);
    }
  };
}

// Read a JSON body. Vercel parses it into req.body already; the local
// harness does the same. Tolerate a raw string body.
function body(req) {
  if (!req.body) return {};
  if (typeof req.body === 'string') {
    try { return JSON.parse(req.body); } catch (e) { return {}; }
  }
  return req.body;
}

// Query params (Vercel populates req.query; the harness does the same).
function query(req) {
  return req.query || {};
}

// ?page= (0-based, Spring-style) + ?size= pagination, clamped.
function pageParams(req, defSize = 50, maxSize = 100) {
  const q = query(req);
  const page = Math.max(0, parseInt(q.page, 10) || 0);
  let size = parseInt(q.size, 10);
  if (!size || size <= 0) size = defSize;
  size = Math.min(size, maxSize);
  return { page, size, offset: page * size };
}

// numeric(12,2) comes back from the Neon HTTP driver as a string.
function num(v) {
  if (v === null || v === undefined) return v;
  const n = Number(v);
  return Number.isFinite(n) ? n : v;
}

// ------------------------------------------------------------------
// Settings (key/value JSON store). Reads are cached per invocation;
// there is no cross-invocation cache (Vercel functions are stateless
// and short-lived, and settings change rarely).
// ------------------------------------------------------------------
const SETTING_DEFAULTS = {
  deposits_enabled: true,
  gh_gateway: 'MANUAL',
  ng_gateway: 'MANUAL',
  withdrawal_gate: 'THREE_TIME',
  limits: {
    ghMinDeposit: 50, ngMinDeposit: 10000,
    ghMinStake: 150, ngMinStake: 15000,
    ghMinWithdrawal: 2000, ngMinWithdrawal: 200000,
  },
  gh_manual_momo: null,
  ng_manual_bank: null,
  commission_rate_default: 60,
  otp: { expiryMinutes: 10, maxAttempts: 5, maxSendsPerHour: 5 },
};

async function getSetting(key) {
  const rows = await sql`SELECT value FROM settings WHERE key = ${key}`;
  if (!rows.length) return SETTING_DEFAULTS[key];
  return rows[0].value;
}

async function getSettings(keys) {
  const out = {};
  for (const k of keys) out[k] = await getSetting(k);
  return out;
}

// Currency for a country code: NG/NIGERIA -> NGN, everything else -> GHS
// (matches the frontend's limitCC() derivation from user.country).
function currencyForCountry(country) {
  const c = String(country || 'GH').toUpperCase();
  return c === 'NG' || c.includes('NIGERIA') ? 'NGN' : 'GHS';
}

module.exports = {
  sql,
  ApiError,
  ok,
  fail,
  handler,
  body,
  query,
  pageParams,
  num,
  getSetting,
  getSettings,
  currencyForCountry,
  SETTING_DEFAULTS,
};
