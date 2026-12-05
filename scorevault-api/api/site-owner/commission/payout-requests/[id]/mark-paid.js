// POST /api/site-owner/commission/payout-requests/{id}/mark-paid — explicit route file.
// Behavior lives in api/_lib/routers/site-owner.js.
'use strict';

const { handler, query } = require('../../../../_lib/db');
const { route } = require('../../../../_lib/routers/site-owner.js');

module.exports = handler((req, res) => route(req, res, ['commission', 'payout-requests', String(query(req).id || ''), 'mark-paid']));
