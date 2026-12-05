// ScoreVault OTP (phase 1, backend-core worker).
// 6-digit codes, 10-minute expiry, max 5 attempts per code, max 5 sends
// per target per hour (settings.otp — overridable in the settings table).
//
// *** DELIVERY IS A STUB — READ THIS BEFORE GOING LIVE ***
// No SMS provider is configured. sendOtp() stores the code and logs that
// one was issued, but NOTHING is delivered to the user's phone. Until
// Prince supplies an SMS provider + API key, real users cannot receive
// codes. The sender is deliberately pluggable: implement sendViaProvider()
// in this file (Twilio / Arkesel / Hubtel / mNotify — whichever Prince
// picks) and wire it in sendOtp(); the route code does not change.
// For TESTING ONLY, env SCOREVAULT_OTP_DEBUG=1 makes POST
// /api/auth/otp/send return the code in its response. Default OFF —
// never enable it in production: it defeats the whole point of OTP.
'use strict';

const crypto = require('node:crypto');
const { sql, ApiError, getSetting } = require('./db');

async function otpConfig() {
  const cfg = await getSetting('otp');
  return {
    expiryMinutes: (cfg && cfg.expiryMinutes) || 10,
    maxAttempts: (cfg && cfg.maxAttempts) || 5,
    maxSendsPerHour: (cfg && cfg.maxSendsPerHour) || 5,
  };
}

function hashCode(code) {
  return crypto.createHash('sha256').update(String(code)).digest('hex');
}

function normaliseTarget(target) {
  return String(target || '').trim().replace(/[\s+]/g, '');
}

// Pluggable SMS sender. Default implementation: log only, deliver nothing.
// Replace this function with a real provider call when Prince supplies one.
// It MUST return { delivered: boolean, providerMessageId?: string } and
// must never throw for a provider outage — sendOtp() records the attempt
// and returns delivered:false instead of failing the request outright.
async function sendViaProvider(target, code, purpose) {
  console.log(`[scorevault][otp] STUB sender — no SMS provider configured. ` +
    `target=${target} purpose=${purpose} delivered=false. ` +
    `Set SCOREVAULT_OTP_DEBUG=1 only for local testing, or wire a provider in api/_lib/otp.js.`);
  return { delivered: false };
}

async function sendOtp(target, purpose) {
  const cfg = await otpConfig();
  const t = normaliseTarget(target);
  if (!t) throw new ApiError(400, 'Phone number is required.');
  // Rate limit: max N sends per target per hour.
  const sent = await sql`
    SELECT count(*)::int AS n FROM otps
    WHERE target = ${t} AND purpose = ${purpose}
      AND created_at > now() - interval '1 hour'`;
  if (sent[0].n >= cfg.maxSendsPerHour) {
    throw new ApiError(429, 'Too many codes sent. Try again in an hour.');
  }
  const code = String(crypto.randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + cfg.expiryMinutes * 60 * 1000).toISOString();
  await sql`
    INSERT INTO otps (target, code_hash, purpose, expires_at, attempts)
    VALUES (${t}, ${hashCode(code)}, ${purpose}, ${expiresAt}, 0)`;
  const delivery = await sendViaProvider(t, code, purpose);
  return {
    sent: true,
    delivered: delivery.delivered,
    expiresInSeconds: cfg.expiryMinutes * 60,
    // TESTING ONLY. Never set in production.
    ...(process.env.SCOREVAULT_OTP_DEBUG === '1' ? { code } : {}),
  };
}

// Verify a code. Throws 400 on missing/expired/too-many-attempts/wrong.
// On success the OTP row is marked consumed (one-time use).
async function verifyOtp(target, code, purpose) {
  const cfg = await otpConfig();
  const t = normaliseTarget(target);
  if (!t || !code) throw new ApiError(400, 'Phone number and code are required.');
  const rows = await sql`
    SELECT * FROM otps
    WHERE target = ${t} AND purpose = ${purpose} AND consumed_at IS NULL
    ORDER BY created_at DESC LIMIT 1`;
  const row = rows[0];
  if (!row) throw new ApiError(400, 'No code found. Request a new one.');
  if (new Date(row.expires_at).getTime() < Date.now()) {
    throw new ApiError(400, 'Code expired. Request a new one.');
  }
  if (row.attempts >= cfg.maxAttempts) {
    throw new ApiError(400, 'Too many attempts. Request a new code.');
  }
  await sql`UPDATE otps SET attempts = attempts + 1 WHERE id = ${row.id}`;
  const expected = Buffer.from(row.code_hash, 'hex');
  const actual = Buffer.from(hashCode(code), 'hex');
  const match = expected.length === actual.length && crypto.timingSafeEqual(expected, actual);
  if (!match) throw new ApiError(400, 'Invalid code. Check and try again.');
  await sql`UPDATE otps SET consumed_at = now() WHERE id = ${row.id}`;
  return { verified: true };
}

module.exports = { sendOtp, verifyOtp, sendViaProvider, otpConfig, normaliseTarget };
