// GET /api/users/me/referral — account referral card (app261.js:4229).
//   -> {hasReferral, referralCode, adminName, myReferralCode, referralLink}
//   `referralCode` is the code THIS user registered with (their referrer's
//   code) — that is what the card displays as "Referral code set". `adminName`
//   is the referrer's display name ("You are under {admin}").
//   `myReferralCode` is the user's OWN code (for sharing); the referral
//   link is built from SITE_URL (default: the live site).
// POST /api/users/me/referral — {referralCode} (app261.js:4274).
//   Set-once: a user who already has a referrer gets 400. Invalid codes
//   get 400. Returns {user} so the frontend can refresh its session.
'use strict';

const { sql, ApiError, ok, handler, body } = require('../../_lib/db');
const { requireAuth, publicUser, getUserByReferralCode } = require('../../_lib/auth');

const SITE_URL = (process.env.SITE_URL || 'https://scorevault-rho.vercel.app').replace(/\/$/, '');

module.exports = handler(async (req, res) => {
  const { user } = await requireAuth(req);
  if (req.method === 'GET') {
    let referrer = null;
    if (user.referred_by) {
      const rows = await sql`SELECT * FROM users WHERE id = ${user.referred_by}`;
      referrer = rows[0] || null;
    }
    return ok(res, {
      hasReferral: !!user.referred_by,
      referralCode: referrer ? referrer.referral_code : null,
      adminName: referrer
        ? `${referrer.first_name} ${referrer.last_name}`.trim() || referrer.email
        : null,
      myReferralCode: user.referral_code,
      referralLink: `${SITE_URL}/?ref=${user.referral_code}`,
    });
  }
  if (req.method === 'POST') {
    const b = body(req);
    if (user.referred_by) {
      throw new ApiError(400, 'Your referral code is already set and cannot be changed.');
    }
    const code = String(b.referralCode || '').trim().toUpperCase();
    if (!code) throw new ApiError(400, 'Enter a referral code.');
    const referrer = await getUserByReferralCode(code);
    if (!referrer) throw new ApiError(400, 'Invalid referral code. Check it and try again.');
    if (referrer.id === user.id) throw new ApiError(400, 'You cannot use your own referral code.');
    const rows = await sql`
      UPDATE users SET referred_by = ${referrer.id}, updated_at = now()
      WHERE id = ${user.id} AND referred_by IS NULL
      RETURNING *`;
    if (!rows.length) {
      throw new ApiError(400, 'Your referral code is already set and cannot be changed.');
    }
    await sql`INSERT INTO referrals (referrer_id, referred_id)
              VALUES (${referrer.id}, ${user.id})
              ON CONFLICT (referred_id) DO NOTHING`;
    return ok(res, { user: publicUser(rows[0]) });
  }
  throw new ApiError(405, 'Method not allowed.');
});
