// POST /api/auth/register
// Frontend flows (app261.js, verified against the live bundle):
//  - doRegisterNew (2-step): sends {email,password,firstName,lastName,phone,
//    country, ref} — ref is compulsory CLIENT-side there.
//  - regFinish (3-step OTP flow): sends {email,password,firstName,lastName,
//    phone, country} — NO ref field at all (the referral collected in step
//    2 is stored in regForm but never sent).
// So the server CANNOT make ref compulsory without breaking the live
// 3-step flow: ref is OPTIONAL here. When supplied it MUST exist
// (400 "Invalid referral code."); when absent the user registers with
// hasReferral=false and sets a code later via POST /api/users/me/referral
// (the deposit page blocks USERs without a referral until they do).
// Returns {accessToken, user} (BAPI unwraps `data`).
'use strict';

const { sql, ApiError, ok, handler, body, currencyForCountry } = require('../_lib/db');
const {
  hashPassword, createSession, publicUser,
  uniqueReferralCode, getUserByEmail, getUserByReferralCode,
} = require('../_lib/auth');

function validEmail(email) {
  return typeof email === 'string' && /.+@.+\..+/.test(email);
}

function strongPassword(pw) {
  return typeof pw === 'string' && pw.length >= 8
    && /[A-Za-z]/.test(pw) && /[0-9]/.test(pw);
}

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const b = body(req);
  const email = String(b.email || '').trim().toLowerCase();
  const firstName = String(b.firstName || '').trim();
  const lastName = String(b.lastName || '').trim();
  const phone = String(b.phone || '').trim();
  const country = String(b.country || 'GH').trim().toUpperCase() || 'GH';
  const ref = b.ref ? String(b.ref).trim().toUpperCase() : null;

  if (!validEmail(email)) throw new ApiError(400, 'Enter a valid email address.');
  if (!strongPassword(b.password)) {
    throw new ApiError(400, 'Password needs 8+ characters with letters and a number.');
  }
  if (!firstName || !lastName) throw new ApiError(400, 'First and last name are required.');
  if (!phone) throw new ApiError(400, 'Phone number is required.');
  if (country !== 'GH' && country !== 'NG') throw new ApiError(400, 'Country must be GH or NG.');

  let referrer = null;
  if (ref) {
    referrer = await getUserByReferralCode(ref);
    if (!referrer) throw new ApiError(400, 'Invalid referral code.');
  }

  // Phase-2 admin invites (N7a): a valid, unused, unexpired invite token
  // creates an ADMIN instead of a USER. The token is single-use and is
  // consumed below, after the account is created.
  const inviteToken = b.inviteToken ? String(b.inviteToken).trim() : null;
  let role = 'USER';
  let invite = null;
  if (inviteToken) {
    const inv = await sql`SELECT * FROM admin_invites WHERE token = ${inviteToken}`;
    if (!inv.length) throw new ApiError(400, 'This admin invite is invalid.');
    invite = inv[0];
    if (invite.used_at) throw new ApiError(400, 'This admin invite has already been used.');
    if (new Date(invite.expires_at).getTime() < Date.now()) {
      throw new ApiError(400, 'This admin invite has expired.');
    }
    if (invite.email && String(invite.email).toLowerCase() !== email) {
      throw new ApiError(400, 'This admin invite was issued for a different email.');
    }
    role = 'ADMIN';
  }

  const existing = await getUserByEmail(email);
  if (existing) throw new ApiError(400, 'This email is already registered. Try logging in.');

  const referralCode = await uniqueReferralCode();
  const currency = currencyForCountry(country);
  // User + wallet + referral link, one transaction. A duplicate-email race
  // is caught by the unique index and surfaces as a 400 below.
  let userRows;
  try {
    userRows = await sql.transaction([
      sql`INSERT INTO users (email, password_hash, first_name, last_name, phone, country, role, status, referral_code, referred_by)
          VALUES (${email}, ${hashPassword(b.password)}, ${firstName}, ${lastName}, ${phone}, ${country}, ${role}, 'ACTIVE', ${referralCode}, ${referrer ? referrer.id : null})
          RETURNING *`,
    ]);
  } catch (e) {
    if (String(e.message || '').includes('duplicate key')) {
      throw new ApiError(400, 'This email is already registered. Try logging in.');
    }
    throw e;
  }
  const user = userRows[0][0];
  if (invite) {
    await sql`
      UPDATE admin_invites SET used_at = now(), used_by = ${user.id}
      WHERE id = ${invite.id} AND used_at IS NULL`;
  }
  await sql`INSERT INTO wallets (user_id, currency, balance, bonus_balance)
            VALUES (${user.id}, ${currency}, 0, 0)
            ON CONFLICT (user_id) DO NOTHING`;
  if (referrer) {
    await sql`INSERT INTO referrals (referrer_id, referred_id)
              VALUES (${referrer.id}, ${user.id})
              ON CONFLICT (referred_id) DO NOTHING`;
  }
  const session = await createSession(user.id);
  return ok(res, { accessToken: session.token, user: publicUser(user) }, 201);
});
