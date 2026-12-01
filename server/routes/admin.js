import express from 'express';
import { db, now, newId } from '../db.js';
import { fail, cleanText, oneOf, pageParams, paged, notify, requireUserById } from '../lib.js';
import { requireAdmin, requireAuth } from '../auth.js';
import { presenceOf } from '../lib.js';

const router = express.Router();
router.use(requireAuth, requireAdmin);

function logAction(actorId, action, { targetUserId = null, reason = null, reportId = null, meta = null } = {}) {
  db.prepare(
    'INSERT INTO moderation_actions (id, actor_id, target_user_id, action, reason, report_id, meta, created_at) VALUES (?,?,?,?,?,?,?,?)'
  ).run(newId(), actorId, targetUserId, action, reason, reportId, meta ? JSON.stringify(meta) : null, now());
}

const startOfDay = (offsetDays = 0) => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime() - offsetDays * 24 * 60 * 60 * 1000;
};

/* ------------------------------------------------------------------ *
 * Overview
 * ------------------------------------------------------------------ */

router.get('/overview', (req, res) => {
  const weekAgo = now() - 7 * 24 * 60 * 60 * 1000;
  const totals = {
    users: db.prepare('SELECT COUNT(*) AS c FROM users WHERE deleted_at IS NULL').get().c,
    activeUsers: db.prepare('SELECT COUNT(*) AS c FROM users WHERE deleted_at IS NULL AND last_seen_at > ?').get(weekAgo).c,
    newUsers: db.prepare('SELECT COUNT(*) AS c FROM users WHERE created_at > ?').get(weekAgo).c,
    squads: db.prepare('SELECT COUNT(*) AS c FROM squads').get().c,
    communities: db.prepare('SELECT COUNT(*) AS c FROM communities').get().c,
    messages:
      db.prepare('SELECT COUNT(*) AS c FROM messages WHERE deleted = 0').get().c +
      db.prepare('SELECT COUNT(*) AS c FROM channel_messages WHERE deleted = 0').get().c,
    pendingReports: db.prepare("SELECT COUNT(*) AS c FROM reports WHERE status = 'pending'").get().c,
    suspended: db.prepare("SELECT COUNT(*) AS c FROM users WHERE status = 'suspended'").get().c,
    banned: db.prepare("SELECT COUNT(*) AS c FROM users WHERE status = 'banned'").get().c,
    openTickets: db.prepare("SELECT COUNT(*) AS c FROM support_tickets WHERE status = 'open'").get().c,
    friendships: db.prepare('SELECT COUNT(*) AS c FROM friendships').get().c,
  };
  const signups = [];
  for (let i = 13; i >= 0; i -= 1) {
    const from = startOfDay(i);
    const to = startOfDay(i - 1);
    signups.push({
      day: new Date(from).toISOString().slice(0, 10),
      count: db.prepare('SELECT COUNT(*) AS c FROM users WHERE created_at >= ? AND created_at < ?').get(from, to).c,
    });
  }
  const recentActions = db
    .prepare(
      `SELECT ma.*, a.username AS actor_name, t.username AS target_name FROM moderation_actions ma
       LEFT JOIN users a ON a.id = ma.actor_id LEFT JOIN users t ON t.id = ma.target_user_id
       ORDER BY ma.created_at DESC LIMIT 10`
    )
    .all()
    .map((row) => ({
      id: row.id,
      action: row.action,
      reason: row.reason,
      createdAt: row.created_at,
      actorName: row.actor_name,
      targetName: row.target_name,
    }));
  res.json({ totals, signups, recentActions });
});

/* ------------------------------------------------------------------ *
 * Users
 * ------------------------------------------------------------------ */

router.get('/users', (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 25);
  const q = String(req.query.q || '').trim();
  const status = String(req.query.status || '').trim();
  const clauses = ['u.deleted_at IS NULL'];
  const params = [];
  if (q) {
    clauses.push('(u.username LIKE ? OR u.display_name LIKE ? OR u.email LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (status) {
    clauses.push('u.status = ?');
    params.push(status);
  }
  const where = clauses.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS c FROM users u WHERE ${where}`).get(...params).c;
  const rows = db
    .prepare(`SELECT u.* FROM users u WHERE ${where} ORDER BY u.created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  res.json(
    paged(
      rows.map((row) => ({
        id: row.id,
        username: row.username,
        displayName: row.display_name || row.username,
        email: row.email,
        role: row.role,
        status: row.status,
        avatarUrl: row.avatar_url,
        createdAt: row.created_at,
        lastSeenAt: row.last_seen_at,
        statusLabel: presenceOf(row),
        reportsAgainst: db.prepare('SELECT COUNT(*) AS c FROM reports WHERE target_user_id = ?').get(row.id).c,
      })),
      total,
      page,
      limit
    )
  );
});

router.patch('/users/:id/status', (req, res) => {
  const target = requireUserById(req.params.id);
  const status = oneOf(req.body?.status, ['active', 'suspended', 'banned'], 'status');
  const reason = cleanText(req.body?.reason || '', { max: 500, field: 'Reason' });
  if (target.role === 'owner' && req.user.role !== 'owner') fail(403, 'Only an owner can moderate another owner.');
  if (target.id === req.user.id) fail(400, 'You cannot change your own account status.');
  if (status !== 'active' && !reason) fail(400, 'Add a reason so the action is auditable.');
  db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, target.id);
  if (status !== 'active') {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  }
  logAction(req.user.id, `user_${status}`, { targetUserId: target.id, reason });
  notify(target.id, {
    type: 'moderation',
    title: status === 'active' ? 'Your account has been restored' : `Your account has been ${status}`,
    body: reason || null,
    link: '/support',
    actorId: req.user.id,
  });
  res.json({ ok: true });
});

router.patch('/users/:id/role', (req, res) => {
  if (req.user.role !== 'owner') fail(403, 'Only the platform owner can change roles.');
  const target = requireUserById(req.params.id);
  const role = oneOf(req.body?.role, ['user', 'moderator', 'admin'], 'role');
  if (target.role === 'owner') fail(403, 'The owner role cannot be changed.');
  if (target.id === req.user.id) fail(400, 'You cannot change your own role.');
  db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, target.id);
  logAction(req.user.id, 'user_role_change', { targetUserId: target.id, meta: { role } });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Reports + moderation
 * ------------------------------------------------------------------ */

router.get('/reports', (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 20);
  const status = String(req.query.status || 'pending');
  const clauses = [];
  const params = [];
  if (status && status !== 'all') {
    clauses.push('r.status = ?');
    params.push(status);
  }
  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM reports r ${where}`).get(...params).c;
  const rows = db
    .prepare(
      `SELECT r.*, rep.username AS reporter_name, tgt.username AS target_name, tgt.status AS target_status
       FROM reports r LEFT JOIN users rep ON rep.id = r.reporter_id LEFT JOIN users tgt ON tgt.id = r.target_user_id
       ${where} ORDER BY r.created_at DESC LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  res.json(
    paged(
      rows.map((row) => ({
        id: row.id,
        targetType: row.target_type,
        targetId: row.target_id,
        targetUserId: row.target_user_id,
        targetName: row.target_name,
        targetStatus: row.target_status,
        category: row.category,
        explanation: row.explanation,
        status: row.status,
        reporterName: row.reporter_name,
        createdAt: row.created_at,
        resolvedAt: row.resolved_at,
      })),
      total,
      page,
      limit
    )
  );
});

router.get('/reports/:id', (req, res) => {
  const row = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!row) fail(404, 'Report not found.');
  const reporter = db.prepare('SELECT username, display_name FROM users WHERE id = ?').get(row.reporter_id);
  const target = row.target_user_id ? db.prepare('SELECT * FROM users WHERE id = ?').get(row.target_user_id) : null;
  res.json({
    report: {
      id: row.id,
      targetType: row.target_type,
      targetId: row.target_id,
      targetUserId: row.target_user_id,
      category: row.category,
      explanation: row.explanation,
      snapshot: row.snapshot ? JSON.parse(row.snapshot) : null,
      status: row.status,
      internalNotes: row.internal_notes,
      createdAt: row.created_at,
      resolvedAt: row.resolved_at,
      reporterName: reporter ? reporter.display_name || reporter.username : null,
      target: target
        ? {
            id: target.id,
            username: target.username,
            displayName: target.display_name || target.username,
            status: target.status,
            avatarUrl: target.avatar_url,
          }
        : null,
    },
    history: db
      .prepare(
        `SELECT ma.*, a.username AS actor_name FROM moderation_actions ma LEFT JOIN users a ON a.id = ma.actor_id
         WHERE ma.target_user_id = ? OR ma.report_id = ? ORDER BY ma.created_at DESC LIMIT 20`
      )
      .all(row.target_user_id, row.id)
      .map((action) => ({
        id: action.id,
        action: action.action,
        reason: action.reason,
        createdAt: action.created_at,
        actorName: action.actor_name,
      })),
  });
});

router.patch('/reports/:id', (req, res) => {
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report) fail(404, 'Report not found.');
  const status = req.body?.status ? oneOf(req.body.status, ['pending', 'resolved', 'rejected'], 'status') : report.status;
  const notes = req.body?.internalNotes !== undefined ? cleanText(req.body.internalNotes, { max: 2000, field: 'Notes' }) : report.internal_notes;
  db.prepare('UPDATE reports SET status = ?, internal_notes = ?, resolved_by = ?, resolved_at = ? WHERE id = ?').run(
    status,
    notes,
    status === 'pending' ? null : req.user.id,
    status === 'pending' ? null : now(),
    report.id
  );
  logAction(req.user.id, `report_${status}`, { reportId: report.id, targetUserId: report.target_user_id, reason: notes });
  res.json({ ok: true });
});

router.post('/reports/:id/action', (req, res) => {
  const report = db.prepare('SELECT * FROM reports WHERE id = ?').get(req.params.id);
  if (!report) fail(404, 'Report not found.');
  const action = oneOf(req.body?.action, ['warn', 'suspend', 'ban', 'remove_content', 'none'], 'action');
  const reason = cleanText(req.body?.reason || '', { max: 500, field: 'Reason' });
  if (action !== 'none' && !reason) fail(400, 'Add a reason for this moderation action.');

  if (action === 'suspend' || action === 'ban') {
    if (!report.target_user_id) fail(400, 'This report has no target account.');
    const status = action === 'ban' ? 'banned' : 'suspended';
    db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, report.target_user_id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(report.target_user_id);
    notify(report.target_user_id, {
      type: 'moderation',
      title: `Your account has been ${status}`,
      body: reason,
      link: '/support',
      actorId: req.user.id,
    });
  }

  if (action === 'warn' && report.target_user_id) {
    notify(report.target_user_id, {
      type: 'moderation',
      title: 'Moderation warning',
      body: reason,
      link: '/support',
      actorId: req.user.id,
    });
  }

  if (action === 'remove_content') {
    if (report.target_type === 'message') {
      db.prepare('UPDATE messages SET deleted = 1, body = NULL, attachment_url = NULL WHERE id = ?').run(report.target_id);
    } else if (report.target_type === 'channel_message') {
      db.prepare('UPDATE channel_messages SET deleted = 1, body = NULL, attachment_url = NULL, pinned = 0 WHERE id = ?').run(
        report.target_id
      );
    } else if (report.target_type === 'squad') {
      db.prepare('DELETE FROM squad_announcements WHERE squad_id = ?').run(report.target_id);
      db.prepare('DELETE FROM squads WHERE id = ?').run(report.target_id);
    } else if (report.target_type === 'community') {
      db.prepare('DELETE FROM communities WHERE id = ?').run(report.target_id);
    }
  }

  logAction(req.user.id, `report_action_${action}`, {
    reportId: report.id,
    targetUserId: report.target_user_id,
    reason,
  });
  db.prepare("UPDATE reports SET status = 'resolved', resolved_by = ?, resolved_at = ? WHERE id = ?").run(
    req.user.id,
    now(),
    report.id
  );
  notify(report.reporter_id, {
    type: 'moderation',
    title: 'Your report was reviewed',
    body: 'Thanks for helping keep SquadUp safe.',
    link: '/notifications',
    actorId: req.user.id,
  });
  res.json({ ok: true });
});

router.get('/moderation-log', (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 30);
  const total = db.prepare('SELECT COUNT(*) AS c FROM moderation_actions').get().c;
  const rows = db
    .prepare(
      `SELECT ma.*, a.username AS actor_name, t.username AS target_name FROM moderation_actions ma
       LEFT JOIN users a ON a.id = ma.actor_id LEFT JOIN users t ON t.id = ma.target_user_id
       ORDER BY ma.created_at DESC LIMIT ? OFFSET ?`
    )
    .all(limit, offset);
  res.json(
    paged(
      rows.map((row) => ({
        id: row.id,
        action: row.action,
        reason: row.reason,
        reportId: row.report_id,
        meta: row.meta ? JSON.parse(row.meta) : null,
        createdAt: row.created_at,
        actorName: row.actor_name,
        targetName: row.target_name,
      })),
      total,
      page,
      limit
    )
  );
});

export default router;
