import express from 'express';
import { db, now, newId } from '../db.js';
import { fail, cleanText, requireText, oneOf, pageParams, paged, REPORT_CATEGORIES, rateLimit } from '../lib.js';
import { requireActive } from '../auth.js';

const router = express.Router();
router.use(requireActive);

const TARGET_TYPES = ['profile', 'message', 'channel_message', 'squad', 'community', 'behavior'];

function resolveTarget(type, id) {
  if (type === 'profile') {
    const user = db.prepare('SELECT * FROM users WHERE id = ? OR username = ?').get(id, id);
    if (!user) fail(404, 'That profile no longer exists.');
    return {
      targetUserId: user.id,
      snapshot: { username: user.username, displayName: user.display_name, bio: user.bio },
    };
  }
  if (type === 'message') {
    const row = db.prepare('SELECT * FROM messages WHERE id = ?').get(id);
    if (!row) fail(404, 'That message no longer exists.');
    return { targetUserId: row.sender_id, snapshot: { body: row.body, createdAt: row.created_at } };
  }
  if (type === 'channel_message') {
    const row = db.prepare('SELECT * FROM channel_messages WHERE id = ?').get(id);
    if (!row) fail(404, 'That message no longer exists.');
    return { targetUserId: row.sender_id, snapshot: { body: row.body, createdAt: row.created_at } };
  }
  if (type === 'squad') {
    const row = db.prepare('SELECT * FROM squads WHERE id = ? OR slug = ?').get(id, id);
    if (!row) fail(404, 'That squad no longer exists.');
    return { targetUserId: row.owner_id, snapshot: { name: row.name, description: row.description } };
  }
  if (type === 'community') {
    const row = db.prepare('SELECT * FROM communities WHERE id = ? OR slug = ?').get(id, id);
    if (!row) fail(404, 'That community no longer exists.');
    return { targetUserId: row.owner_id, snapshot: { name: row.name, description: row.description } };
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ? OR username = ?').get(id, id);
  if (!user) fail(404, 'That player no longer exists.');
  return { targetUserId: user.id, snapshot: { username: user.username } };
}

router.post('/', rateLimit({ windowMs: 60 * 60_000, max: 12 }), (req, res) => {
  const targetType = oneOf(req.body?.targetType, TARGET_TYPES, 'targetType');
  const targetId = requireText(req.body?.targetId, { max: 120, field: 'Target' });
  const category = oneOf(
    req.body?.category,
    REPORT_CATEGORIES.map((entry) => (typeof entry === 'string' ? entry : entry.value)),
    'category'
  );
  const explanation = cleanText(req.body?.explanation || '', { max: 2000, field: 'Explanation' });
  if (!explanation) fail(400, 'Please explain what is wrong so moderators can review it.');
  const target = resolveTarget(targetType, targetId);
  if (target.targetUserId === req.user.id && targetType !== 'message' && targetType !== 'channel_message') {
    fail(400, 'You cannot report yourself.');
  }
  const duplicate = db
    .prepare(
      "SELECT 1 FROM reports WHERE reporter_id = ? AND target_type = ? AND target_id = ? AND status = 'pending'"
    )
    .get(req.user.id, targetType, targetId);
  if (duplicate) fail(409, 'You already have a pending report for this. Our team is reviewing it.');
  const id = newId();
  db.prepare(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, target_user_id, category, explanation, snapshot, status, created_at)
     VALUES (?,?,?,?,?,?,?,?,'pending',?)`
  ).run(
    id,
    req.user.id,
    targetType,
    targetId,
    target.targetUserId || null,
    category,
    explanation,
    JSON.stringify(target.snapshot || {}),
    now()
  );
  res.status(201).json({ ok: true, report: { id, status: 'pending', createdAt: now() } });
});

router.get('/mine', (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 20);
  const total = db.prepare('SELECT COUNT(*) AS c FROM reports WHERE reporter_id = ?').get(req.user.id).c;
  const rows = db
    .prepare('SELECT * FROM reports WHERE reporter_id = ? ORDER BY created_at DESC LIMIT ? OFFSET ?')
    .all(req.user.id, limit, offset);
  res.json(
    paged(
      rows.map((row) => ({
        id: row.id,
        targetType: row.target_type,
        targetId: row.target_id,
        category: row.category,
        explanation: row.explanation,
        status: row.status,
        createdAt: row.created_at,
        resolvedAt: row.resolved_at,
      })),
      total,
      page,
      limit
    )
  );
});

export default router;
