// POST /api/wallet/withdrawals/super-admin/{id}/mark-failed — explicit route file.
// (Was served by a [...all].js catch-all; Vercel catch-alls match only one
// path segment in this file-upload deployment, so multi-segment routes need
// explicit files. Behavior lives in api/_lib/routers/wallet-withdrawals.js.)
'use strict';

const { handler, query } = require('../../../../_lib/db');
const { route } = require('../../../../_lib/routers/wallet-withdrawals.js');

module.exports = handler((req, res) => route(req, res, ['super-admin', String(query(req).id || ''), 'mark-failed']));
