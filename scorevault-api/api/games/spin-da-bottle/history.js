// GET /api/games/spin-da-bottle/history — explicit route file.
// (Was served by a [...all].js catch-all; Vercel catch-alls match only one
// path segment in this file-upload deployment, so multi-segment routes need
// explicit files. Behavior lives in api/_lib/routers/games.js.)
'use strict';

const { handler } = require('../../_lib/db');
const { route } = require('../../_lib/routers/games.js');

module.exports = handler((req, res) => route(req, res, ['spin-da-bottle', 'history']));
