// PATCH /api/v1/super-admin/users/{id}/toggle-status — explicit route file.
// (Was served by a [...all].js catch-all; Vercel catch-alls match only one
// path segment in this file-upload deployment, so multi-segment routes need
// explicit files. Behavior lives in api/_lib/routers/v1-sa.js.)
'use strict';

const { handler, query } = require('../../../../_lib/db');
const { route } = require('../../../../_lib/routers/v1-sa.js');

module.exports = handler((req, res) => route(req, res, ['users', String(query(req).id || ''), 'toggle-status']));
