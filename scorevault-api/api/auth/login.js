// POST /api/auth/login — {email, password} -> {accessToken, user}.
// 401 on bad credentials ("Invalid email or password." — the exact string
// the frontend shows). Suspended/banned accounts get 403.
'use strict';

const { ApiError, ok, handler, body } = require('../_lib/db');
const { verifyPassword, createSession, publicUser, getUserByEmail } = require('../_lib/auth');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const b = body(req);
  const email = String(b.email || '').trim().toLowerCase();
  const user = email ? await getUserByEmail(email) : null;
  if (!user || !verifyPassword(b.password || '', user.password_hash)) {
    throw new ApiError(401, 'Invalid email or password.');
  }
  if (user.status !== 'ACTIVE') {
    throw new ApiError(403, 'This account is not active. Contact support.');
  }
  const session = await createSession(user.id);
  return ok(res, { accessToken: session.token, user: publicUser(user) });
});
