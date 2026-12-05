// GET /api/bets/{id}/cashout/preview — explicit route file.
// (Was served by a [...all].js catch-all; Vercel catch-alls match only one
// path segment in this file-upload deployment, so multi-segment routes need
// explicit files. Behavior lives in api/_lib/routers/bets.js.)
'use strict';

const { handler, query } = require('../../../_lib/db');
const { route } = require('../../../_lib/routers/bets.js');

module.exports = handler((req, res) => route(req, res, [String(query(req).id || ''), 'cashout', 'preview']));
