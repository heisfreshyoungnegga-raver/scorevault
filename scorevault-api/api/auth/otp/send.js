// POST /api/auth/otp/send — {phone} -> {sent, delivered, expiresInSeconds}.
// Register step 1->2 in the frontend (app261.js:4090). No response fields
// are consumed by the frontend; success alone advances the flow.
// DELIVERY IS A STUB: no SMS provider is configured yet (see api/_lib/otp.js).
// With SCOREVAULT_OTP_DEBUG=1 the response also carries `code` — TESTING
// ONLY, never enable in production.
'use strict';

const { ApiError, ok, handler, body } = require('../../_lib/db');
const { sendOtp } = require('../../_lib/otp');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const b = body(req);
  const result = await sendOtp(b.phone, 'register');
  return ok(res, result);
});
