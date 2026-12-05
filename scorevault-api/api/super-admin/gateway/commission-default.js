// PUT /api/super-admin/gateway/commission-default — explicit route file.
// Behavior lives in api/_lib/routers/super-admin.js.
'use strict';

const { handler } = require('../../_lib/db');
const { route } = require('../../_lib/routers/super-admin.js');

module.exports = handler((req, res) => route(req, res, ['gateway', 'commission-default']));
