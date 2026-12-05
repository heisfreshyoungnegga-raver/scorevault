// POST /api/auth/request-password-reset — {email}.
// Frontend forgot-password page (app261.js:2222). No response fields are
// consumed. Always returns success (never reveals whether the email
// exists). OPEN ITEM: this only issues a reset OTP row (purpose
// 'password_reset'). There is NO reset-confirm endpoint in the frontend
// inventory, and no email/SMS delivery is configured, so a completed
// reset flow does not exist yet — it needs a confirm endpoint + a
// delivery channel + Prince's decision. See backend-progress.md.
'use strict';

const { ApiError, ok, handler, body } = require('../_lib/db');
const { getUserByEmail } = require('../_lib/auth');
const { sendOtp } = require('../_lib/otp');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const b = body(req);
  const email = String(b.email || '').trim().toLowerCase();
  const user = email ? await getUserByEmail(email) : null;
  if (user) {
    try { await sendOtp(email, 'password_reset'); } catch (e) { /* never leak */ }
  }
  return ok(res, { sent: true, message: 'If that email is registered, a reset code was sent.' });
});
