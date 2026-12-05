// Player support chat (Phase-2, N8) — the player side of the SA Support
// inbox. No player -> support plumbing existed before this: the messages
// table only carried owner <-> SA broadcasts and upgrade chats.
//   GET  /api/support/messages — the caller's own threads (flat
//        chronological list of their messages + SA replies).
//   POST /api/support/messages — send a message to support ({body}).
// Threads live in the existing messages table: a root message has
// parent_id NULL, user_id = sender_id = the player; SA replies are
// children of the player's latest root (see routers/super-admin.js
// supportThreads/supportReply).
'use strict';

const { sql, ApiError, ok, handler, body } = require('../_lib/db');
const { requireAuth } = require('../_lib/auth');

module.exports = handler(async (req, res) => {
  const { user } = await requireAuth(req);
  if (req.method === 'GET') {
    const rows = await sql`
      SELECT m.*, u.email AS sender_email, u.first_name, u.last_name
      FROM messages m LEFT JOIN users u ON u.id = m.sender_id
      WHERE (m.user_id = ${user.id} AND m.parent_id IS NULL)
         OR m.parent_id IN (SELECT id FROM messages WHERE user_id = ${user.id} AND parent_id IS NULL)
      ORDER BY m.created_at ASC`;
    return ok(res, rows.map((r) => ({
      id: r.id,
      body: r.body,
      senderId: r.sender_id,
      senderEmail: r.sender_email,
      senderName: `${r.first_name || ''} ${r.last_name || ''}`.trim(),
      fromPlayer: String(r.sender_id) === String(user.id),
      createdAt: r.created_at,
    })));
  }
  if (req.method === 'POST') {
    const b = body(req);
    const text = String(b.body || b.content || '').trim();
    if (!text) throw new ApiError(400, 'Write a message first.');
    if (text.length > 2000) throw new ApiError(400, 'Message is too long (max 2000 characters).');
    const ins = await sql`
      INSERT INTO messages (user_id, sender_id, recipient_id, parent_id,
        body, msg_type, direction)
      VALUES (${user.id}, ${user.id}, NULL, NULL, ${text}, 'TEXT', 'in')
      RETURNING *`;
    return ok(res, { id: ins[0].id, body: text, createdAt: ins[0].created_at }, 201);
  }
  throw new ApiError(405, 'Method not allowed.');
});
