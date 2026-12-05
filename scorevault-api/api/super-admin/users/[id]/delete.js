// POST /api/super-admin/users/{id}/delete — explicit route file.
// Behavior lives in api/_lib/routers/super-admin.js.
'use strict';

const { handler, query } = require('../../../_lib/db');
const { route } = require('../../../_lib/routers/super-admin.js');

module.exports = handler((req, res) => route(req, res, ['users', String(query(req).id || ''), 'delete']));
