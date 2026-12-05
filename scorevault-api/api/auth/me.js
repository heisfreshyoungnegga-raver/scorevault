// GET /api/auth/me — current user from the Bearer token.
'use strict';

const { ok, handler } = require('../_lib/db');
const { requireAuth, publicUser } = require('../_lib/auth');

module.exports = handler(async (req, res) => {
  const { user } = await requireAuth(req);
  return ok(res, publicUser(user));
});
