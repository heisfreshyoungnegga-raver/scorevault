// GET /api/wallet/deposit/gateway — deposit page + limits loader
// (app261.js:2340, 8410). THE gateway-config endpoint the frontend reads.
// There is NO /api/gateways or /api/settings/public in the frontend —
// limits and gateway selection all come from here.
//   -> {depositsEnabled, ghGateway, ngGateway, withdrawalGate, limits,
//       ngManualBank, ghManualMomo}
// LIVE DEFAULTS (seeded in schema-core.sql): MANUAL only for both
// countries; ALL automated gateways OFF (no keys exist — never invent
// them); withdrawalGate THREE_TIME; limits mirror the frontend's own
// fallbacks. ghManualMomo / ngManualBank are null until Prince supplies
// the MoMo merchant details / bank details — the frontend hides the
// manual card when they are unset.
'use strict';

const { ApiError, ok, handler, getSettings } = require('../../_lib/db');
const { requireAuth } = require('../../_lib/auth');

module.exports = handler(async (req, res) => {
  if (req.method !== 'GET') throw new ApiError(405, 'Method not allowed.');
  await requireAuth(req);
  const s = await getSettings([
    'deposits_enabled', 'gh_gateway', 'ng_gateway', 'withdrawal_gate',
    'limits', 'ng_manual_bank', 'gh_manual_momo',
  ]);
  return ok(res, {
    depositsEnabled: s.deposits_enabled !== false,
    ghGateway: s.gh_gateway || 'MANUAL',
    ngGateway: s.ng_gateway || 'MANUAL',
    withdrawalGate: s.withdrawal_gate || 'THREE_TIME',
    limits: s.limits || {},
    ngManualBank: s.ng_manual_bank || null,
    ghManualMomo: s.gh_manual_momo || null,
  });
});
