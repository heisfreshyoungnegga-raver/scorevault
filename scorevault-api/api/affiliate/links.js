// GET /api/affiliate/links — the caller's own referral link/code.
// NOTE: this path is NOT called by the frontend (the frontend uses
// GET /api/users/me/referral for users and GET /api/admin/affiliate/links
// for admins). It exists per the phase-1 task scope as the user-side
// affiliate alias; the later worker owns the admin affiliate endpoints.
'use strict';

const { ApiError, ok, handler } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');

const SITE_URL = (process.env.SITE_URL || 'https://scorevault-rho.vercel.app').replace(/\/$/, '');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const link = `${SITE_URL}/?ref=${user.referral_code}`;
  return ok(res, {
    referralCode: user.referral_code,
    link,
    links: [{ code: user.referral_code, url: link, label: 'My referral link', active: true }],
  });
});
