import express from 'express';
import { db, now } from '../db.js';
import { fail, pageParams, paged, bool } from '../lib.js';
import { requireActive } from '../auth.js';

const router = express.Router();
router.use(requireActive);

router.get('/', (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 20);
  const onlyUnread = req.query.filter === 'unread';
  const type = req.query.type && req.query.type !== 'all' ? String(req.query.type) : null;

  const clauses = ['n.user_id = ?'];
  const params = [req.user.id];
  if (onlyUnread) clauses.push('n.read = 0');
  if (type) {
    clauses.push('n.type = ?');
    params.push(type);
  }
  const where = clauses.join(' AND ');

  const total = db.prepare(`SELECT COUNT(*) AS c FROM notifications n WHERE ${where}`).get(...params).c;
  const rows = db
    .prepare(
      `SELECT n.*, u.username AS actor_username, u.display_name AS actor_name, u.avatar_url AS actor_avatar
       FROM notifications n LEFT JOIN users u ON u.id = n.actor_id
       WHERE ${where} ORDER BY n.created_at DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c;

  res.json({
    ...paged(
      rows.map((row) => ({
        id: row.id,
        type: row.type,
        title: row.title,
        body: row.body,
        link: row.link,
        read: bool(row.read),
        createdAt: row.created_at,
        actor: row.actor_username
          ? {
              id: row.actor_id,
              username: row.actor_username,
              displayName: row.actor_name || row.actor_username,
              avatarUrl: row.actor_avatar,
            }
          : null,
      })),
      total,
      page,
      limit
    ),
    unread,
  });
});

router.post('/:id/read', (req, res) => {
  const row = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id);
  if (!row) fail(404, 'Notification not found.');
  if (row.user_id !== req.user.id) fail(403, 'You cannot change this notification.');
  db.prepare('UPDATE notifications SET read = 1 WHERE id = ?').run(row.id);
  const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c;
  res.json({ ok: true, unread });
});

router.post('/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true, unread: 0 });
});

router.delete('/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id);
  if (!row) fail(404, 'Notification not found.');
  if (row.user_id !== req.user.id) fail(403, 'You cannot delete this notification.');
  db.prepare('DELETE FROM notifications WHERE id = ?').run(row.id);
  const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0').get(req.user.id).c;
  res.json({ ok: true, unread });
});

router.delete('/', (req, res) => {
  db.prepare('DELETE FROM notifications WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

export default router;
