import express from 'express';
import { db, now, newId } from '../db.js';
import {
  fail,
  cleanText,
  pageParams,
  paged,
  notify,
  rateLimit,
  requireUserById,
  blockedEither,
  areFriends,
  presenceOf,
} from '../lib.js';
import { requireActive } from '../auth.js';
import { uploadAttachment, publicUrl } from '../upload.js';
import { conversationSummary, conversationsForUser, isConversationMember } from '../query.js';
import { sendToUser } from '../realtime.js';

const router = express.Router();
router.use(requireActive);

function messageDTO(row, viewerId) {
  return {
    id: row.id,
    conversationId: row.conversation_id,
    body: row.deleted ? null : row.body,
    attachmentUrl: row.deleted ? null : row.attachment_url,
    deleted: !!row.deleted,
    createdAt: row.created_at,
    mine: row.sender_id === viewerId,
    sender: {
      id: row.sender_id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      status: presenceOf({ id: row.sender_id, state: row.state }),
    },
  };
}

function requireConversation(id, userId) {
  const conversation = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  if (!conversation) fail(404, 'Conversation not found.');
  if (!isConversationMember(conversation.id, userId)) fail(403, 'You are not part of this conversation.');
  return conversation;
}

const messageSelect = `SELECT m.*, u.username, u.display_name, u.avatar_url, u.state
   FROM messages m JOIN users u ON u.id = m.sender_id`;

/* ---------------------------------------------------------------- *
 * Conversation list
 * ---------------------------------------------------------------- */

router.get('/', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  let items = conversationsForUser(req.user.id, 60);
  if (q) {
    items = items.filter(
      (c) =>
        c.title.toLowerCase().includes(q) ||
        (c.lastMessage?.body || '').toLowerCase().includes(q) ||
        c.members.some((m) => m.username.toLowerCase().includes(q))
    );
  }
  res.json({ items, total: items.length });
});

router.get('/unread', (req, res) => {
  const row = db
    .prepare(
      `SELECT COUNT(*) AS c FROM messages m
       JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
       WHERE m.sender_id <> ? AND m.deleted = 0
         AND m.created_at > COALESCE(cm.last_read_at, 0)`
    )
    .get(req.user.id, req.user.id);
  res.json({ count: row.c });
});

/* ---------------------------------------------------------------- *
 * Attachments
 * ---------------------------------------------------------------- */

router.post('/attachments', (req, res, next) => {
  uploadAttachment(req, res, (err) => {
    if (err) return next(Object.assign(err, { status: 400 }));
    if (!req.file) return res.status(400).json({ error: 'Choose an image to attach.' });
    return res.json({ ok: true, url: publicUrl(req.file) });
  });
});

/* ---------------------------------------------------------------- *
 * Create conversations
 * ---------------------------------------------------------------- */

router.post('/', rateLimit({ windowMs: 60_000, max: 30 }), (req, res) => {
  const target = requireUserById(String(req.body?.userId || ''));
  if (target.id === req.user.id) fail(400, 'You cannot message yourself.');
  if (blockedEither(req.user.id, target.id)) fail(403, 'Messaging is not available with this player.');

  const settings = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(target.id);
  const policy = settings?.message_policy || 'everyone';
  if (policy === 'nobody') fail(403, 'This player does not accept direct messages.');
  if (policy === 'friends' && !areFriends(req.user.id, target.id)) {
    fail(403, 'This player only accepts messages from friends.');
  }

  const existing = db
    .prepare(
      `SELECT c.* FROM conversations c
       JOIN conversation_members a ON a.conversation_id = c.id AND a.user_id = ?
       JOIN conversation_members b ON b.conversation_id = c.id AND b.user_id = ?
       WHERE c.type = 'dm' LIMIT 1`
    )
    .get(req.user.id, target.id);

  if (existing) {
    return res.json({ conversation: conversationSummary(existing, req.user.id) });
  }

  const id = newId();
  db.transaction(() => {
    db.prepare("INSERT INTO conversations (id, type, name, created_by, created_at, last_message_at) VALUES (?,?,?,?,?,?)").run(
      id,
      'dm',
      null,
      req.user.id,
      now(),
      now()
    );
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id, last_read_at, joined_at) VALUES (?,?,?,?)').run(
      id,
      req.user.id,
      now(),
      now()
    );
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id, last_read_at, joined_at) VALUES (?,?,NULL,?)').run(
      id,
      target.id,
      now()
    );
  });
  const row = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  sendToUser(target.id, { type: 'conversation:new', conversationId: id });
  return res.status(201).json({ conversation: conversationSummary(row, req.user.id) });
});

router.post('/group', rateLimit({ windowMs: 60_000, max: 10 }), (req, res) => {
  const name = cleanText(req.body?.name || 'New group', { max: 80, field: 'Group name' }) || 'New group';
  const ids = Array.isArray(req.body?.userIds) ? [...new Set(req.body.userIds.map(String))] : [];
  const members = ids.filter((id) => id !== req.user.id).map((id) => requireUserById(id));
  if (members.length < 1) fail(400, 'Choose at least one other player for the group.');
  if (members.length > 20) fail(400, 'Groups are limited to 20 players.');
  for (const member of members) {
    if (blockedEither(req.user.id, member.id)) fail(403, 'One of the selected players cannot be messaged.');
  }
  const id = newId();
  db.transaction(() => {
    db.prepare("INSERT INTO conversations (id, type, name, created_by, created_at, last_message_at) VALUES (?,?,?,?,?,?)").run(
      id,
      'group',
      name,
      req.user.id,
      now(),
      now()
    );
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id, last_read_at, joined_at) VALUES (?,?,?,?)').run(
      id,
      req.user.id,
      now(),
      now()
    );
    for (const member of members) {
      db.prepare('INSERT INTO conversation_members (conversation_id, user_id, last_read_at, joined_at) VALUES (?,?,NULL,?)').run(
        id,
        member.id,
        now()
      );
      sendToUser(member.id, { type: 'conversation:new', conversationId: id });
    }
  });
  const row = db.prepare('SELECT * FROM conversations WHERE id = ?').get(id);
  res.status(201).json({ conversation: conversationSummary(row, req.user.id) });
});

/* ---------------------------------------------------------------- *
 * Single conversation
 * ---------------------------------------------------------------- */

router.get('/:id', (req, res) => {
  const conversation = requireConversation(req.params.id, req.user.id);
  const limit = Math.min(100, Math.max(10, Number.parseInt(req.query.limit, 10) || 50));
  const rows = db
    .prepare(`${messageSelect} WHERE m.conversation_id = ? ORDER BY m.created_at DESC LIMIT ?`)
    .all(conversation.id, limit + 1);
  const hasMore = rows.length > limit;
  const messages = rows.slice(0, limit).reverse().map((row) => messageDTO(row, req.user.id));
  res.json({
    conversation: conversationSummary(conversation, req.user.id),
    messages,
    hasMore,
  });
});

router.get('/:id/messages', (req, res) => {
  const conversation = requireConversation(req.params.id, req.user.id);
  const limit = Math.min(100, Math.max(10, Number.parseInt(req.query.limit, 10) || 50));
  const before = Number.parseInt(req.query.before, 10);
  const rows = Number.isFinite(before)
    ? db
        .prepare(`${messageSelect} WHERE m.conversation_id = ? AND m.created_at < ? ORDER BY m.created_at DESC LIMIT ?`)
        .all(conversation.id, before, limit + 1)
    : db
        .prepare(`${messageSelect} WHERE m.conversation_id = ? ORDER BY m.created_at DESC LIMIT ?`)
        .all(conversation.id, limit + 1);
  const hasMore = rows.length > limit;
  res.json({
    messages: rows.slice(0, limit).reverse().map((row) => messageDTO(row, req.user.id)),
    hasMore,
  });
});

router.post('/:id/messages', rateLimit({ windowMs: 10_000, max: 25 }), (req, res) => {
  const conversation = requireConversation(req.params.id, req.user.id);
  const body = cleanText(req.body?.body || '', { max: 4000, field: 'Message' });
  const attachmentUrl = req.body?.attachmentUrl ? cleanText(req.body.attachmentUrl, { max: 400, field: 'Attachment' }) : null;
  if (!body && !attachmentUrl) fail(400, 'Write a message before sending.');

  const memberIds = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
    .all(conversation.id)
    .map((row) => row.user_id);
  const others = memberIds.filter((id) => id !== req.user.id);
  for (const otherId of others) {
    if (blockedEither(req.user.id, otherId)) {
      fail(403, 'You cannot send messages in this conversation.');
    }
  }

  const id = newId();
  const createdAt = now();
  db.transaction(() => {
    db.prepare('INSERT INTO messages (id, conversation_id, sender_id, body, attachment_url, created_at) VALUES (?,?,?,?,?,?)').run(
      id,
      conversation.id,
      req.user.id,
      body || null,
      attachmentUrl,
      createdAt
    );
    db.prepare('UPDATE conversations SET last_message_at = ? WHERE id = ?').run(createdAt, conversation.id);
    db.prepare('UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?').run(
      createdAt,
      conversation.id,
      req.user.id
    );
  });

  const row = db.prepare(`${messageSelect} WHERE m.id = ?`).get(id);
  const dto = messageDTO(row, req.user.id);
  for (const otherId of others) {
    sendToUser(otherId, { type: 'message:new', conversationId: conversation.id, message: { ...dto, mine: false } });
    notify(otherId, {
      type: 'message',
      title: `New message from ${req.user.display_name || req.user.username}`,
      body: (body || 'Sent an image').slice(0, 140),
      link: `/messages?c=${conversation.id}`,
      actorId: req.user.id,
      realtimeOnly: true,
    });
  }
  res.status(201).json({ message: dto });
});

router.post('/:id/read', (req, res) => {
  const conversation = requireConversation(req.params.id, req.user.id);
  db.prepare('UPDATE conversation_members SET last_read_at = ? WHERE conversation_id = ? AND user_id = ?').run(
    now(),
    conversation.id,
    req.user.id
  );
  res.json({ ok: true });
});

router.post('/:id/typing', (req, res) => {
  const conversation = requireConversation(req.params.id, req.user.id);
  const members = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ? AND user_id <> ?')
    .all(conversation.id, req.user.id);
  for (const member of members) {
    sendToUser(member.user_id, {
      type: 'typing',
      scope: 'conversation',
      id: conversation.id,
      userId: req.user.id,
      username: req.user.username,
    });
  }
  res.json({ ok: true });
});

router.delete('/:id', (req, res) => {
  const conversation = requireConversation(req.params.id, req.user.id);
  if (conversation.type === 'dm') {
    db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(conversation.id, req.user.id);
    return res.json({ ok: true, hidden: true });
  }
  db.prepare('DELETE FROM conversation_members WHERE conversation_id = ? AND user_id = ?').run(conversation.id, req.user.id);
  const remaining = db.prepare('SELECT COUNT(*) AS c FROM conversation_members WHERE conversation_id = ?').get(conversation.id).c;
  if (remaining === 0) {
    db.prepare('DELETE FROM messages WHERE conversation_id = ?').run(conversation.id);
    db.prepare('DELETE FROM conversations WHERE id = ?').run(conversation.id);
  }
  return res.json({ ok: true });
});

router.delete('/:id/messages/:messageId', (req, res) => {
  const conversation = requireConversation(req.params.id, req.user.id);
  const message = db
    .prepare('SELECT * FROM messages WHERE id = ? AND conversation_id = ?')
    .get(req.params.messageId, conversation.id);
  if (!message) fail(404, 'Message not found.');
  if (message.sender_id !== req.user.id && !['owner', 'admin'].includes(req.user.role)) {
    fail(403, 'You can only delete your own messages.');
  }
  db.prepare('UPDATE messages SET deleted = 1, body = NULL, attachment_url = NULL WHERE id = ?').run(message.id);
  for (const member of db.prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?').all(conversation.id)) {
    sendToUser(member.user_id, {
      type: 'message:deleted',
      conversationId: conversation.id,
      messageId: message.id,
    });
  }
  res.json({ ok: true });
});

router.delete('/messages/:id', (req, res) => {
  const message = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id);
  if (!message) fail(404, 'Message not found.');
  if (message.sender_id !== req.user.id) {
    const isAdmin = ['owner', 'admin'].includes(req.user.role);
    if (!isAdmin) fail(403, 'You can only delete your own messages.');
  }
  db.prepare('UPDATE messages SET deleted = 1, body = NULL, attachment_url = NULL WHERE id = ?').run(message.id);
  const members = db
    .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
    .all(message.conversation_id);
  for (const member of members) {
    sendToUser(member.user_id, {
      type: 'message:deleted',
      conversationId: message.conversation_id,
      messageId: message.id,
    });
  }
  res.json({ ok: true });
});

router.post('/messages/:id/report', rateLimit({ windowMs: 60 * 60_000, max: 15 }), (req, res) => {
  const message = db.prepare('SELECT * FROM messages WHERE id = ?').get(req.params.id);
  if (!message) fail(404, 'Message not found.');
  const conversation = db.prepare('SELECT * FROM conversations WHERE id = ?').get(message.conversation_id);
  if (!conversation || !isConversationMember(conversation.id, req.user.id)) {
    fail(403, 'You can only report messages you can see.');
  }
  const category = cleanText(req.body?.category || 'harassment', { max: 40, field: 'Category' }) || 'harassment';
  const explanation = cleanText(req.body?.explanation || '', { max: 1000, field: 'Explanation' });
  const id = newId();
  db.prepare(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, target_user_id, category, explanation, snapshot, status, created_at)
     VALUES (?,?,?,?,?,?,?,?,'pending',?)`
  ).run(
    id,
    req.user.id,
    'message',
    message.id,
    message.sender_id,
    category,
    explanation,
    JSON.stringify({ body: message.body, createdAt: message.created_at, conversationId: message.conversation_id }),
    now()
  );
  res.status(201).json({ ok: true, reportId: id });
});

export default router;
