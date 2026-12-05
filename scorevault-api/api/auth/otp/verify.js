// POST /api/auth/otp/verify — {phone, code} -> {verified:true}.
// Register step 2 in the frontend (app261.js:4102). 6-digit code, 10-min
// expiry, max 5 attempts (settings.otp).
'use strict';

const { ApiError, ok, handler, body } = require('../../_lib/db');
const { verifyOtp } = require('../../_lib/otp');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const b = body(req);
  const result = await verifyOtp(b.phone, b.code, 'register');
  return ok(res, result);
});
