// POST /api/booking/codes (inventory §1.8 #64).
// Creates a redeemable booking code. Authenticated (the frontend calls
// it right after placing a bet, and SA tools call it with an admin
// token). The bet's own bookingCode is verification-only — this is the
// code the user sees/shares. Admin variants send `kind` (market label)
// and richer selection shapes; they are stored verbatim in jsonb.
'use strict';

const { sql, ApiError, ok, handler, body, num } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');
const { publicCode, uniqueBookingCode } = require('../_lib/admin');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const { user } = await requireAuth(req);
  const b = body(req);
  const selections = Array.isArray(b.selections) ? b.selections : [];
  if (!selections.length) throw new ApiError(400, 'Add at least one selection.');
  const stake = Number(b.stake ?? 10);
  if (!Number.isFinite(stake) || stake < 0) throw new ApiError(400, 'Enter a valid stake.');
  const currency = String(b.currency || 'GHS').toUpperCase();
  const label = String(b.label || '').slice(0, 200);
  let expiresAt = b.expiresAt ? new Date(b.expiresAt) : new Date(Date.now() + 24 * 3600 * 1000);
  if (Number.isNaN(expiresAt.getTime())) expiresAt = new Date(Date.now() + 24 * 3600 * 1000);
  const code = await uniqueBookingCode();
  const rows = await sql`
    INSERT INTO booking_codes
      (code, user_id, created_by, label, kind, currency, stake, selections, status, expires_at)
    VALUES (${code}, ${user.id}, ${user.id}, ${label}, ${b.kind || null}, ${currency},
            ${stake}, ${JSON.stringify(selections)}::jsonb, 'ACTIVE', ${expiresAt.toISOString()})
    RETURNING *`;
  return ok(res, publicCode(rows[0]), 201);
});
