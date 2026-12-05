// POST /api/booking/redeem (inventory §1.8 #63).
// PUBLIC — no auth required in the frontend. {code} ->
// {booking, enrichedSelections, currentTotalOdds}. Burns one redemption:
// the code flips ACTIVE -> REDEEMED on the first successful redeem
// (inventory §7.2), so a second redeem of the same code is refused.
'use strict';

const { sql, ApiError, ok, handler, body } = require('../_lib/db');
const { publicCode } = require('../_lib/admin');
const { enrichSelections } = require('../_lib/booking');

module.exports = handler(async (req, res) => {
  if (req.method !== 'POST') throw new ApiError(405, 'Method not allowed.');
  const b = body(req);
  const code = String(b.code || '').trim().toUpperCase();
  if (!code) throw new ApiError(400, 'Enter a booking code.');
  const rows = await sql`SELECT * FROM booking_codes WHERE code = ${code}`;
  if (!rows.length) throw new ApiError(404, `Code ${code} not recognised.`);
  const row = rows[0];
  if (row.status === 'REDEEMED') throw new ApiError(410, 'This code has already been redeemed.');
  if (row.status === 'EXPIRED' || (row.expires_at && new Date(row.expires_at).getTime() < Date.now())) {
    await sql`UPDATE booking_codes SET status = 'EXPIRED' WHERE id = ${row.id}`;
    throw new ApiError(410, 'This code has expired.');
  }
  const { enriched, totalOdds } = await enrichSelections(row.selections);
  if (!enriched.length) throw new ApiError(404, `Code ${code} has no selections.`);
  await sql`
    UPDATE booking_codes SET status = 'REDEEMED', redeemed_at = now()
    WHERE id = ${row.id} AND status = 'ACTIVE'`;
  return ok(res, {
    booking: publicCode({ ...row, status: 'REDEEMED' }),
    enrichedSelections: enriched,
    currentTotalOdds: totalOdds,
  });
});
