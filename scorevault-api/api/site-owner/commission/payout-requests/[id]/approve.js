// POST /api/site-owner/commission/payout-requests/{id}/approve — explicit route file.
// (Was served by a [...all].js catch-all; Vercel catch-alls match only one
// path segment in this file-upload deployment, so multi-segment routes need
// explicit files. Behavior lives in api/_lib/routers/site-owner.js.)
'use strict';

const { handler, query } = require('../../../../_lib/db');
const { route } = require('../../../../_lib/routers/site-owner.js');

module.exports = handler((req, res) => route(req, res, ['commission', 'payout-requests', String(query(req).id || ''), 'approve']));
