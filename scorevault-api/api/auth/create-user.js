// POST /api/auth/create-user — privileged role creation (bootstrap only).
// Public registration (POST /api/auth/register) creates USERs only.
// ADMIN / SUPER_ADMIN / SITE_OWNER accounts can ONLY be created by an
// existing SUPER_ADMIN or SITE_OWNER through this endpoint.
// Body: {email, password, firstName, lastName, phone, country, role,
//        commissionRate?} — role must be ADMIN, SUPER_ADMIN or SITE_OWNER.
// NOTE: the frontend's own admin-creation endpoints are
// POST /api/super-admin/admins/with-commission and
// POST /api/site-owner/super-admins — those belong to the later worker
// (admin/super-admin phase) and will supersede this bootstrap endpoint
// for day-to-day use. This endpoint exists so the FIRST super-admin can
// be created by SQL-promoting one account, then used to create the rest.
// The first super-admin itself is created by direct SQL — see
// ~/workspace/scorevault/backend-progress.md ("Super-admin bootstrap").
'use strict';

const { sql, ApiError, ok, handler, body, currencyForCountry } = require('../_lib/db');
const {
  hashPassword, publicUser, requireAuth, requireRole,
  uniqueReferralCode, getUserByEmail,
} = require('../_lib/auth');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const { user: actor } = await requireAuth(req);
  requireRole(actor, ['SUPER_ADMIN', 'SITE_OWNER']);
  // Only a SITE_OWNER may create another SITE_OWNER.
  const b = body(req);
  const role = String(b.role || '').toUpperCase();
  if (!['ADMIN', 'SUPER_ADMIN', 'SITE_OWNER'].includes(role)) {
    throw new ApiError(400, 'Role must be ADMIN, SUPER_ADMIN or SITE_OWNER.');
  }
  if (role === 'SITE_OWNER' && actor.role !== 'SITE_OWNER') {
    throw new ApiError(403, 'Only the site owner can create another site owner.');
  }
  const email = String(b.email || '').trim().toLowerCase();
  if (!/.+@.+\..+/.test(email)) throw new ApiError(400, 'Enter a valid email address.');
  if (typeof b.password !== 'string' || b.password.length < 8) {
    throw new ApiError(400, 'Password needs 8+ characters.');
  }
  const existing = await getUserByEmail(email);
  if (existing) throw new ApiError(400, 'This email is already registered.');
  const referralCode = await uniqueReferralCode();
  const country = String(b.country || 'GH').toUpperCase();
  const rate = b.commissionRate === undefined || b.commissionRate === null
    ? null : Number(b.commissionRate);
  if (rate !== null && (!Number.isFinite(rate) || rate < 0 || rate > 100)) {
    throw new ApiError(400, 'commissionRate must be 0-100.');
  }
  let rows;
  try {
    rows = await sql`INSERT INTO users
      (email, password_hash, first_name, last_name, phone, country, role, status, referral_code, commission_rate)
      VALUES (${email}, ${hashPassword(b.password)}, ${String(b.firstName || '').trim()},
              ${String(b.lastName || '').trim()}, ${String(b.phone || '').trim()},
              ${country}, ${role}, 'ACTIVE', ${referralCode}, ${rate})
      RETURNING *`;
  } catch (e) {
    if (String(e.message || '').includes('duplicate key')) {
      throw new ApiError(400, 'This email is already registered.');
    }
    throw e;
  }
  const created = rows[0];
  await sql`INSERT INTO wallets (user_id, currency, balance, bonus_balance)
            VALUES (${created.id}, ${currencyForCountry(country)}, 0, 0)
            ON CONFLICT (user_id) DO NOTHING`;
  await sql`INSERT INTO audit_log (actor_id, action, target, meta)
            VALUES (${actor.id}, 'create_user', ${created.id},
                    ${JSON.stringify({ role, email })}::jsonb)`;
  return ok(res, { user: publicUser(created) }, 201);
});
