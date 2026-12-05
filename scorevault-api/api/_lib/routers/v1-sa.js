// /api/v1/super-admin/users/* (inventory §1.10 #107 + §3).
// NOTE the /v1/ prefix — unique in the codebase. Called by the SA Users
// page (saUsers toggle):
//   PATCH /api/v1/super-admin/users/{id}/toggle-status  (no body —
//     flips ACTIVE <-> SUSPENDED)
//   PATCH /api/v1/super-admin/users/{id}/{action}  (action =
//     'activate' | 'deactivate')
// The ADMIN panel uses its own /api/admin/users/{id}/* twins instead.
// Roles: SUPER_ADMIN only.
'use strict';
// Router lib: explicit route files under api/ call route(req, res, rest).
// (Was [...all].js; Vercel catch-alls match only one path segment here.)

const { sql, ApiError, ok } = require('../db');
const { publicUser } = require('../auth');
const { requireSAOnly, audit, getUserOr404 } = require('../admin');

async function route(req, res, rest) {
  if (req.method !== 'PATCH') throw new ApiError(405, 'Method not allowed.');
  const user = await requireSAOnly(req);
  if (rest[0] !== 'users' || !rest[1]) throw new ApiError(404, 'Not found.');
  const id = decodeURIComponent(rest[1]);
  const target = await getUserOr404(id);
  let status;
  const action = rest[2];
  if (!action || action === 'toggle-status') {
    status = target.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
  } else if (action === 'activate') {
    status = 'ACTIVE';
  } else if (action === 'deactivate') {
    status = 'SUSPENDED';
  } else {
    throw new ApiError(400, 'Unknown action.');
  }
  const upd = await sql`
    UPDATE users SET status = ${status}, updated_at = now()
    WHERE id = ${id} RETURNING *`;
  await audit(user.id, 'super_admin.user.toggle_status', id, { from: target.status, to: status });
  return ok(res, publicUser(upd[0]));
}

module.exports = { route };
