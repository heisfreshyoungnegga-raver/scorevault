// ScoreVault auth (phase 1, backend-core worker).
// - Passwords: scrypt (node:crypto, no new deps). Stored as
//   "scrypt$N$r$p$saltHex$hashHex".
// - Sessions: opaque tokens (crypto.randomBytes, 32 bytes, base64url).
//   Only the sha256 hash is stored in sessions.token_hash. 30-day expiry.
// - The frontend stores `7up_token` + `7up_user` in localStorage and sends
//   `Authorization: Bearer <token>` on every call. Login/register return
//   {accessToken, user}; there is no refresh or logout endpoint (the
//   frontend logs out by clearing localStorage).
'use strict';

const crypto = require('node:crypto');
const { sql, ApiError } = require('./db');

const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days
const SCRYPT_N = 16384;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const SCRYPT_KEYLEN = 64;

// Referral codes: 8 chars, unambiguous alphabet (no 0/O, 1/I/l).
const REF_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateReferralCode() {
  let code = '';
  for (let i = 0; i < 8; i++) {
    code += REF_ALPHABET[crypto.randomInt(0, REF_ALPHABET.length)];
  }
  return code;
}

async function uniqueReferralCode() {
  for (let i = 0; i < 10; i++) {
    const code = generateReferralCode();
    const rows = await sql`SELECT 1 FROM users WHERE referral_code = ${code}`;
    if (!rows.length) return code;
  }
  throw new ApiError(500, 'Could not generate a referral code');
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(password, salt, SCRYPT_KEYLEN, {
    N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P,
  });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString('hex')}$${hash.toString('hex')}`;
}

function verifyPassword(password, stored) {
  try {
    const parts = String(stored).split('$');
    if (parts[0] !== 'scrypt' || parts.length !== 6) return false;
    const [, n, r, p, saltHex, hashHex] = parts;
    const salt = Buffer.from(saltHex, 'hex');
    const expected = Buffer.from(hashHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length, {
      N: Number(n), r: Number(r), p: Number(p),
    });
    return crypto.timingSafeEqual(actual, expected);
  } catch (e) {
    return false;
  }
}

function hashToken(token) {
  return crypto.createHash('sha256').update(token).digest('hex');
}

async function createSession(userId) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  await sql`INSERT INTO sessions (token_hash, user_id, expires_at)
            VALUES (${hashToken(token)}, ${userId}, ${expiresAt})`;
  return { token, expiresAt };
}

async function deleteSession(token) {
  await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
}

// Public user shape the frontend stores in localStorage `7up_user` and
// reads on boot. `referralCode` here is the user's OWN code (the one
// other people use to register under them); the code the user THEMSELVES
// registered with lives on GET /api/users/me/referral.
function publicUser(u) {
  return {
    id: u.id,
    email: u.email,
    firstName: u.first_name,
    lastName: u.last_name,
    phone: u.phone,
    country: u.country,
    role: u.role,
    status: u.status,
    hasReferral: !!u.referred_by,
    referralCode: u.referral_code,
    commissionRate: u.commission_rate === null ? null : Number(u.commission_rate),
    createdAt: u.created_at,
  };
}

async function getUserById(id) {
  const rows = await sql`SELECT * FROM users WHERE id = ${id}`;
  return rows[0] || null;
}

async function getUserByEmail(email) {
  const rows = await sql`SELECT * FROM users WHERE lower(email) = lower(${email})`;
  return rows[0] || null;
}

async function getUserByReferralCode(code) {
  const rows = await sql`SELECT * FROM users WHERE referral_code = ${String(code).toUpperCase()}`;
  return rows[0] || null;
}

// Resolve the Bearer token to a user. Throws 401 on missing/invalid/
// expired tokens and on suspended/banned accounts.
async function requireAuth(req) {
  const header = req.headers && (req.headers.authorization || req.headers.Authorization);
  if (!header || !/^Bearer\s+/i.test(header)) {
    throw new ApiError(401, 'Not signed in. Please log in.');
  }
  const token = header.replace(/^Bearer\s+/i, '').trim();
  if (!token) throw new ApiError(401, 'Not signed in. Please log in.');
  const rows = await sql`
    SELECT s.*, u.* FROM sessions s
    JOIN users u ON u.id = s.user_id
    WHERE s.token_hash = ${hashToken(token)}`;
  const row = rows[0];
  if (!row) throw new ApiError(401, 'Session expired. Please log in again.');
  if (new Date(row.expires_at).getTime() < Date.now()) {
    await sql`DELETE FROM sessions WHERE token_hash = ${hashToken(token)}`;
    throw new ApiError(401, 'Session expired. Please log in again.');
  }
  if (row.status !== 'ACTIVE') {
    throw new ApiError(403, 'This account is not active. Contact support.');
  }
  const user = {
    id: row.user_id,
    email: row.email,
    first_name: row.first_name,
    last_name: row.last_name,
    phone: row.phone,
    country: row.country,
    role: row.role,
    status: row.status,
    referred_by: row.referred_by,
    referral_code: row.referral_code,
    commission_rate: row.commission_rate,
    created_at: row.created_at,
  };
  return { user, sessionId: row.id, token };
}

// Role gate. Roles are checked server-side on every route — the
// frontend's role checks are client-side only and must not be trusted.
function requireRole(user, roles) {
  const allowed = Array.isArray(roles) ? roles : [roles];
  if (!allowed.includes(user.role)) {
    throw new ApiError(403, 'Access denied.');
  }
}

module.exports = {
  generateReferralCode,
  uniqueReferralCode,
  hashPassword,
  verifyPassword,
  hashToken,
  createSession,
  deleteSession,
  publicUser,
  getUserById,
  getUserByEmail,
  getUserByReferralCode,
  requireAuth,
  requireRole,
  SESSION_TTL_MS,
};
