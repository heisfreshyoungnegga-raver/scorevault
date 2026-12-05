// GET /api/super-admin/commission/payout-requests/balance — explicit route file.
// (Was served by a [...all].js catch-all; Vercel catch-alls match only one
// path segment in this file-upload deployment, so multi-segment routes need
// explicit files. Behavior lives in api/_lib/routers/super-admin.js.)
'use strict';

const { handler } = require('../../../_lib/db');
const { route } = require('../../../_lib/routers/super-admin.js');

module.exports = handler((req, res) => route(req, res, ['commission', 'payout-requests', 'balance']));
