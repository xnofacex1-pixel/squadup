import express from 'express';
import { db, now, newId } from '../db.js';
import { notify, audit } from '../lib.js';
import { requireActive, requirePermission } from '../auth.js';
import {
  PERMISSIONS,
  PERMISSION_LABELS,
  listRoles,
  roleDefinition,
  canAssignRole,
  applyStaffRole,
  createCustomRole,
  updateCustomRole,
  deleteCustomRole,
  recordAudit,
  auditEntries,
  hasPermission,
  ownerExists,
} from '../roles.js';

const router = express.Router();

/* ------------------------------------------------------------------ *
 * Helpers
 * ------------------------------------------------------------------ */

const int = (value, fallback, min, max) => {
  const n = Number.parseInt(value, 10);
  if (Number.isNaN(n)) return fallback;
  return Math.min(Math.max(n, min), max);
};

const clean = (value, max = 2000) => String(value ?? '').trim().slice(0, max);

const paging = (query) => {
  const page = int(query.page, 1, 1, 100000);
  const limit = int(query.limit, 25, 1, 100);
  return { page, limit, offset: (page - 1) * limit };
};

function userRow(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(id) || null;
}

function memberCard(row) {
  if (!row) return null;
  const def = roleDefinition(row.role);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    email: row.email,
    avatarUrl: row.avatar_url || null,
    role: row.role || 'user',
    roleLabel: def?.label || 'Member',
    roleColor: def?.color || null,
    state: row.state,
    status: row.status || 'online',
    createdAt: row.created_at,
    lastSeen: row.last_seen,
    twoFactor: !!row.twofa_enabled,
  };
}

function touchSessions(userId) {
  const stamp = now();
  db.prepare('UPDATE sessions SET expires_at = ? WHERE user_id = ?').run(stamp - 1000, userId);
}

/** Owners can never be demoted, suspended or banned by anyone else. */
function assertCanTouchTarget(actor, target) {
  if (!target) {
    const error = new Error('That account no longer exists.');
    error.status = 404;
    throw error;
  }
  if (target.id === actor.id) {
    const error = new Error('You cannot perform that action on your own account.');
    error.status = 400;
    throw error;
  }
  if (target.role === 'owner' && actor.role !== 'owner') {
    const error = new Error('The owner account cannot be modified by other staff.');
    error.status = 403;
    throw error;
  }
}

/* ------------------------------------------------------------------ *
 * Session / identity
 * ------------------------------------------------------------------ */

router.get('/me', requireActive, (req, res) => {
  const def = roleDefinition(req.user.role);
  res.json({
    staff: hasPermission(req.user, PERMISSIONS.adminAccess),
    role: req.user.role || 'user',
    roleLabel: def?.label || 'Member',
    roleColor: def?.color || null,
    rank: def?.rank ?? 0,
    permissions: def?.perms || [],
    permissionLabels: PERMISSION_LABELS,
    isOwner: req.user.role === 'owner',
    ownerAssigned: ownerExists(),
  });
});

/* ------------------------------------------------------------------ *
 * Overview
 * ------------------------------------------------------------------ */

router.get('/overview', requirePermission(PERMISSIONS.adminAccess), (req, res) => {
  const stamp = now();
  const count = (sql, ...params) => db.prepare(sql).get(...params)?.c || 0;

  const registrations = [];
  for (let i = 13; i >= 0; i -= 1) {
    const dayStart = stamp - i * 86_400_000;
    const dayEnd = dayStart + 86_400_000;
    registrations.push({
      day: new Date(dayStart).toISOString().slice(0, 10),
      count: count('SELECT COUNT(*) AS c FROM users WHERE created_at >= ? AND created_at < ?', dayStart, dayEnd),
    });
  }

  res.json({
    users: {
      total: count('SELECT COUNT(*) AS c FROM users'),
      active7d: count('SELECT COUNT(*) AS c FROM users WHERE last_seen >= ?', stamp - 7 * 86_400_000),
      online: count('SELECT COUNT(*) AS c FROM users WHERE last_seen >= ?', stamp - 5 * 60_000),
      new7d: count('SELECT COUNT(*) AS c FROM users WHERE created_at >= ?', stamp - 7 * 86_400_000),
      suspended: count("SELECT COUNT(*) AS c FROM users WHERE state = 'suspended'"),
      banned: count("SELECT COUNT(*) AS c FROM users WHERE state = 'banned'"),
      staff: count("SELECT COUNT(*) AS c FROM users WHERE role IS NOT NULL AND role != 'user'"),
    },
    content: {
      communities: count('SELECT COUNT(*) AS c FROM communities'),
      squads: count('SELECT COUNT(*) AS c FROM squads'),
      messages: count('SELECT COUNT(*) AS c FROM messages'),
      channelMessages: count('SELECT COUNT(*) AS c FROM channel_messages'),
      games: count('SELECT COUNT(*) AS c FROM games'),
    },
    queues: {
      reports: count("SELECT COUNT(*) AS c FROM reports WHERE status = 'pending'"),
      tickets: count("SELECT COUNT(*) AS c FROM support_tickets WHERE status IN ('open','pending')"),
      appeals: count("SELECT COUNT(*) AS c FROM appeals WHERE status = 'open'"),
      suggestions: count("SELECT COUNT(*) AS c FROM game_suggestions WHERE status = 'pending'"),
    },
    registrations,
    recentMembers: db
      .prepare('SELECT * FROM users ORDER BY created_at DESC LIMIT 8')
      .all()
      .map(memberCard),
    recentAudit: auditEntries({ limit: 12 }),
  });
});

/* ------------------------------------------------------------------ *
 * Member management
 * ------------------------------------------------------------------ */

router.get('/members', requirePermission(PERMISSIONS.usersView), (req, res) => {
  const { page, limit, offset } = paging(req.query);
  const where = [];
  const params = [];

  const q = clean(req.query.q, 80);
  if (q) {
    where.push('(username LIKE ? OR display_name LIKE ? OR email LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  const state = clean(req.query.state, 20);
  if (state) {
    where.push('state = ?');
    params.push(state);
  }
  const role = clean(req.query.role, 40);
  if (role) {
    where.push('role = ?');
    params.push(role);
  }
  if (req.query.staff === '1') where.push("role IS NOT NULL AND role != 'user'");

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const total = db.prepare(`SELECT COUNT(*) AS c FROM users ${clause}`).get(...params).c;
  const rows = db
    .prepare(`SELECT * FROM users ${clause} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);

  res.json({ items: rows.map(memberCard), total, page, limit, pages: Math.max(1, Math.ceil(total / limit)) });
});

router.get('/members/:id', requirePermission(PERMISSIONS.usersView), (req, res) => {
  const target = userRow(req.params.id);
  if (!target) return res.status(404).json({ error: 'Member not found.' });

  const sessions = db
    .prepare('SELECT COUNT(*) AS c FROM sessions WHERE user_id = ? AND expires_at > ?')
    .get(target.id, now()).c;

  res.json({
    member: memberCard(target),
    bio: target.bio || null,
    emailVerified: !!target.email_verified,
    sessions,
    warnings: db
      .prepare('SELECT * FROM warnings WHERE user_id = ? ORDER BY created_at DESC LIMIT 25')
      .all(target.id),
    moderation: db
      .prepare('SELECT * FROM moderation_actions WHERE target_user_id = ? ORDER BY created_at DESC LIMIT 25')
      .all(target.id),
    reportsAgainst: db
      .prepare(
        "SELECT * FROM reports WHERE target_id = ? AND target_type IN ('user','profile') ORDER BY created_at DESC LIMIT 25"
      )
      .all(target.id),
    notes: hasPermission(req.user, PERMISSIONS.usersView)
      ? db
          .prepare('SELECT * FROM moderation_notes WHERE subject_user_id = ? ORDER BY created_at DESC LIMIT 50')
          .all(target.id)
      : [],
    appeals: db.prepare('SELECT * FROM appeals WHERE user_id = ? ORDER BY created_at DESC').all(target.id),
  });
});

router.post('/members/:id/state', requirePermission(PERMISSIONS.usersModerate), (req, res) => {
  const target = userRow(req.params.id);
  try {
    assertCanTouchTarget(req.user, target);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }

  const action = clean(req.body?.action, 20);
  const reason = clean(req.body?.reason, 500);
  const days = int(req.body?.days, 0, 0, 3650);
  if (!reason) return res.status(400).json({ error: 'Add a reason for the record.' });

  let state;
  if (action === 'suspend') state = 'suspended';
  else if (action === 'ban') state = 'banned';
  else if (action === 'unsuspend' || action === 'unban') state = 'active';
  else return res.status(400).json({ error: 'Unknown moderation action.' });

  db.prepare('UPDATE users SET state = ? WHERE id = ?').run(state, target.id);
  if (state !== 'active') touchSessions(target.id);

  const meta = { reason, days: days || null, until: days ? now() + days * 86_400_000 : null };
  db.prepare(
    'INSERT INTO moderation_actions (id, actor_id, target_user_id, action, reason, report_id, meta, created_at) VALUES (?,?,?,?,?,?,?,?)'
  ).run(newId(), req.user.id, target.id, action, reason, null, JSON.stringify(meta), now());

  recordAudit({
    actorId: req.user.id,
    action: `member.${action}`,
    targetType: 'user',
    targetId: target.id,
    detail: meta,
    ip: req.ip,
  });

  notify(target.id, {
    type: 'moderation',
    title:
      state === 'banned'
        ? 'Your account has been banned'
        : state === 'suspended'
          ? 'Your account has been suspended'
          : 'Your account has been restored',
    body: reason,
    link: '/support',
    actorId: req.user.id,
    force: true,
  });

  res.json({ ok: true, state, member: memberCard(userRow(target.id)) });
});

router.post('/members/:id/warn', requirePermission(PERMISSIONS.usersModerate), (req, res) => {
  const target = userRow(req.params.id);
  try {
    assertCanTouchTarget(req.user, target);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }
  const reason = clean(req.body?.reason, 500);
  const severity = ['note', 'warning', 'severe'].includes(req.body?.severity) ? req.body.severity : 'warning';
  if (!reason) return res.status(400).json({ error: 'Add a reason for the warning.' });
  const days = int(req.body?.days, 0, 0, 365);

  const id = newId();
  db.prepare(
    'INSERT INTO warnings (id, user_id, moderator_id, reason, severity, created_at, expires_at, acknowledged) VALUES (?,?,?,?,?,?,?,0)'
  ).run(id, target.id, req.user.id, reason, severity, now(), days ? now() + days * 86_400_000 : null);

  db.prepare(
    'INSERT INTO moderation_actions (id, actor_id, target_user_id, action, reason, report_id, meta, created_at) VALUES (?,?,?,?,?,?,?,?)'
  ).run(newId(), req.user.id, target.id, 'warn', reason, null, JSON.stringify({ severity }), now());

  recordAudit({
    actorId: req.user.id,
    action: 'member.warn',
    targetType: 'user',
    targetId: target.id,
    detail: { reason, severity },
    ip: req.ip,
  });
  notify(target.id, {
    type: 'moderation',
    title: 'You received a warning from the SquadUp team',
    body: reason,
    link: '/support',
    actorId: req.user.id,
    force: true,
  });

  res.status(201).json({ ok: true, id });
});

router.post('/members/:id/note', requirePermission(PERMISSIONS.usersView), (req, res) => {
  const target = userRow(req.params.id);
  if (!target) return res.status(404).json({ error: 'Member not found.' });
  const body = clean(req.body?.body, 2000);
  if (!body) return res.status(400).json({ error: 'Write a note first.' });

  const id = newId();
  db.prepare('INSERT INTO moderation_notes (id, subject_user_id, author_id, body, created_at) VALUES (?,?,?,?,?)').run(
    id,
    target.id,
    req.user.id,
    body,
    now()
  );
  recordAudit({ actorId: req.user.id, action: 'member.note', targetType: 'user', targetId: target.id, ip: req.ip });
  res.status(201).json({ ok: true, id });
});

router.post('/members/:id/revoke-sessions', requirePermission(PERMISSIONS.usersModerate), (req, res) => {
  const target = userRow(req.params.id);
  try {
    assertCanTouchTarget(req.user, target);
  } catch (error) {
    return res.status(error.status || 400).json({ error: error.message });
  }
  touchSessions(target.id);
  recordAudit({
    actorId: req.user.id,
    action: 'member.revoke_sessions',
    targetType: 'user',
    targetId: target.id,
    ip: req.ip,
  });
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Staff management
 * ------------------------------------------------------------------ */

router.get('/staff', requirePermission(PERMISSIONS.staffView), (req, res) => {
  const rows = db
    .prepare("SELECT * FROM users WHERE role IS NOT NULL AND role != 'user' ORDER BY role, username")
    .all();
  res.json({ items: rows.map(memberCard), roles: listRoles() });
});

router.post('/staff/:id/role', requirePermission(PERMISSIONS.staffManage), (req, res) => {
  const target = userRow(req.params.id);
  if (!target) return res.status(404).json({ error: 'Member not found.' });
  const roleKey = clean(req.body?.role, 40) || 'user';
  if (!roleDefinition(roleKey)) return res.status(400).json({ error: 'That staff role does not exist.' });

  if (target.role === 'owner' && req.user.role !== 'owner') {
    return res.status(403).json({ error: 'Only the owner can change the owner role.' });
  }
  if (target.id === req.user.id && roleKey !== req.user.role) {
    return res.status(400).json({ error: 'You cannot change your own staff role.' });
  }
  if (!canAssignRole(req.user.role, target.role || 'user', roleKey)) {
    return res.status(403).json({ error: 'You cannot assign a role at or above your own rank.' });
  }

  applyStaffRole(target.id, roleKey, req.user.id);
  recordAudit({
    actorId: req.user.id,
    action: roleKey === 'user' ? 'staff.remove' : 'staff.assign',
    targetType: 'user',
    targetId: target.id,
    detail: { from: target.role || 'user', to: roleKey },
    ip: req.ip,
  });
  if (roleKey !== 'user') {
    notify(target.id, {
      type: 'moderation',
      title: `You are now ${roleDefinition(roleKey).label} on SquadUp`,
      body: 'Open the staff console to see what you can do.',
      link: '/owner',
      actorId: req.user.id,
      force: true,
    });
  }
  res.json({ ok: true, member: memberCard(userRow(target.id)) });
});

router.patch('/staff/:id/badge', requirePermission(PERMISSIONS.staffManage), (req, res) => {
  const target = userRow(req.params.id);
  if (!target) return res.status(404).json({ error: 'Member not found.' });
  const badge = clean(req.body?.badge, 40) || null;
  db.prepare('UPDATE users SET staff_badge = ? WHERE id = ?').run(badge, target.id);
  recordAudit({
    actorId: req.user.id,
    action: 'staff.badge',
    targetType: 'user',
    targetId: target.id,
    detail: { badge },
    ip: req.ip,
  });
  res.json({ ok: true, badge });
});

/* ------------------------------------------------------------------ *
 * Roles and permissions
 * ------------------------------------------------------------------ */

router.get('/roles', requirePermission(PERMISSIONS.staffView), (req, res) => {
  res.json({ items: listRoles(), permissions: PERMISSION_LABELS });
});

router.post('/roles', requirePermission(PERMISSIONS.rolesManage), (req, res) => {
  try {
    const role = createCustomRole(
      {
        key: req.body?.key,
        label: req.body?.label,
        perms: Array.isArray(req.body?.perms) ? req.body.perms : [],
        rank: req.body?.rank,
        color: req.body?.color,
      },
      req.user.id
    );
    res.status(201).json({ ok: true, role });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

router.patch('/roles/:key', requirePermission(PERMISSIONS.rolesManage), (req, res) => {
  try {
    const role = updateCustomRole(
      req.params.key,
      { label: req.body?.label, perms: req.body?.perms, rank: req.body?.rank, color: req.body?.color },
      req.user.id
    );
    res.json({ ok: true, role });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

router.delete('/roles/:key', requirePermission(PERMISSIONS.rolesManage), (req, res) => {
  try {
    deleteCustomRole(req.params.key, req.user.id);
    res.json({ ok: true });
  } catch (error) {
    res.status(error.status || 400).json({ error: error.message });
  }
});

/* ------------------------------------------------------------------ *
 * Audit log
 * ------------------------------------------------------------------ */

router.get('/audit', requirePermission(PERMISSIONS.auditView), (req, res) => {
  const limit = int(req.query.limit, 60, 1, 200);
  const offset = int(req.query.offset, 0, 0, 100000);
  const action = clean(req.query.action, 60) || null;
  res.json({ items: auditEntries({ limit, offset, action }) });
});

/* ------------------------------------------------------------------ *
 * Warnings, appeals and suggestions
 * ------------------------------------------------------------------ */

router.get('/warnings', requirePermission(PERMISSIONS.usersView), (req, res) => {
  const rows = db
    .prepare(
      `SELECT w.*, u.username, u.display_name, m.username AS moderator_username
       FROM warnings w
       LEFT JOIN users u ON u.id = w.user_id
       LEFT JOIN users m ON m.id = w.moderator_id
       ORDER BY w.created_at DESC LIMIT 100`
    )
    .all();
  res.json({ items: rows });
});

router.get('/appeals', requirePermission(PERMISSIONS.usersView), (req, res) => {
  const rows = db
    .prepare(
      `SELECT a.*, u.username, u.display_name, u.state
       FROM appeals a LEFT JOIN users u ON u.id = a.user_id
       ORDER BY a.created_at DESC LIMIT 100`
    )
    .all();
  res.json({ items: rows });
});

/** Any signed-in member can appeal a suspension, ban or warning. */
router.post('/appeals', requireActive, (req, res) => {
  const reason = clean(req.body?.reason, 2000);
  const subject = clean(req.body?.subject, 160) || null;
  const kind = ['suspension', 'ban', 'warning', 'other'].includes(req.body?.kind) ? req.body.kind : 'other';
  if (reason.length < 10) return res.status(400).json({ error: 'Explain your appeal in at least 10 characters.' });

  const existing = db
    .prepare("SELECT id FROM appeals WHERE user_id = ? AND status = 'open'")
    .get(req.user.id);
  if (existing) return res.status(409).json({ error: 'You already have an appeal waiting for review.' });

  const id = newId();
  db.prepare(
    'INSERT INTO appeals (id, user_id, kind, subject, reason, status, created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(id, req.user.id, kind, subject, reason, 'open', now());
  recordAudit({ actorId: req.user.id, action: 'appeal.submit', targetType: 'appeal', targetId: id });
  res.status(201).json({ ok: true, id, status: 'open' });
});

router.patch('/appeals/:id', requirePermission(PERMISSIONS.usersModerate), (req, res) => {
  const appeal = db.prepare('SELECT * FROM appeals WHERE id = ?').get(req.params.id);
  if (!appeal) return res.status(404).json({ error: 'Appeal not found.' });
  const status = ['accepted', 'rejected'].includes(req.body?.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Choose accepted or rejected.' });
  const resolution = clean(req.body?.resolution, 2000) || null;

  db.prepare('UPDATE appeals SET status = ?, resolution = ?, resolved_by = ?, resolved_at = ? WHERE id = ?').run(
    status,
    resolution,
    req.user.id,
    now(),
    appeal.id
  );

  if (status === 'accepted' && appeal.kind !== 'warning') {
    db.prepare("UPDATE users SET state = 'active' WHERE id = ? AND state IN ('suspended','banned')").run(appeal.user_id);
  }

  recordAudit({
    actorId: req.user.id,
    action: `appeal.${status}`,
    targetType: 'appeal',
    targetId: appeal.id,
    detail: { resolution },
    ip: req.ip,
  });
  notify(appeal.user_id, {
    type: 'moderation',
    title: status === 'accepted' ? 'Your appeal was accepted' : 'Your appeal was reviewed',
    body: resolution || (status === 'accepted' ? 'Your account has been restored.' : 'The decision stands.'),
    link: '/support',
    actorId: req.user.id,
    force: true,
  });

  res.json({ ok: true, status });
});

router.get('/suggestions', requirePermission(PERMISSIONS.gamesReview), (req, res) => {
  const rows = db
    .prepare(
      `SELECT s.*, u.username FROM game_suggestions s
       LEFT JOIN users u ON u.id = s.user_id
       ORDER BY s.created_at DESC LIMIT 100`
    )
    .all();
  res.json({ items: rows });
});

router.patch('/suggestions/:id', requirePermission(PERMISSIONS.gamesReview), (req, res) => {
  const row = db.prepare('SELECT * FROM game_suggestions WHERE id = ?').get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Suggestion not found.' });
  const status = ['pending', 'accepted', 'rejected'].includes(req.body?.status) ? req.body.status : null;
  if (!status) return res.status(400).json({ error: 'Choose pending, accepted or rejected.' });
  db.prepare('UPDATE game_suggestions SET status = ?, reviewed_by = ? WHERE id = ?').run(status, req.user.id, row.id);
  recordAudit({
    actorId: req.user.id,
    action: 'game.suggestion.review',
    targetType: 'game_suggestion',
    targetId: row.id,
    detail: { status },
    ip: req.ip,
  });
  if (row.user_id) {
    notify(row.user_id, {
      type: 'moderation',
      title: `Your game suggestion "${row.name}" was ${status}`,
      link: '/games',
      actorId: req.user.id,
    });
  }
  res.json({ ok: true, status });
});

/* ------------------------------------------------------------------ *
 * Support queue (staff side)
 * ------------------------------------------------------------------ */

router.get('/tickets', requirePermission(PERMISSIONS.ticketsView), (req, res) => {
  const status = clean(req.query.status, 20);
  const clause = status ? 'WHERE t.status = ?' : '';
  const rows = db
    .prepare(
      `SELECT t.*, u.username, u.display_name FROM support_tickets t
       LEFT JOIN users u ON u.id = t.user_id ${clause}
       ORDER BY CASE t.status WHEN 'open' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END, t.created_at DESC
       LIMIT 100`
    )
    .all(...(status ? [status] : []));
  res.json({ items: rows });
});

router.patch('/tickets/:id', requirePermission(PERMISSIONS.ticketsManage), (req, res) => {
  const ticket = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(req.params.id);
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });

  const status = ['open', 'pending', 'closed'].includes(req.body?.status) ? req.body.status : null;
  const priority = ['low', 'normal', 'high', 'urgent'].includes(req.body?.priority) ? req.body.priority : null;
  const assign = req.body?.assignToMe ? req.user.id : null;

  if (status) {
    db.prepare('UPDATE support_tickets SET status = ?, closed_at = ? WHERE id = ?').run(
      status,
      status === 'closed' ? now() : null,
      ticket.id
    );
  }
  if (priority) db.prepare('UPDATE support_tickets SET priority = ? WHERE id = ?').run(priority, ticket.id);
  if (assign) db.prepare('UPDATE support_tickets SET assigned_to = ? WHERE id = ?').run(assign, ticket.id);

  recordAudit({
    actorId: req.user.id,
    action: 'ticket.update',
    targetType: 'support_ticket',
    targetId: ticket.id,
    detail: { status, priority, assigned: !!assign },
    ip: req.ip,
  });
  notify(ticket.user_id, {
    type: 'support',
    title: `Support ticket updated: ${ticket.subject}`,
    body: status ? `Status is now ${status}.` : 'A staff member picked up your ticket.',
    link: '/support',
    actorId: req.user.id,
  });

  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Error handling for this router
 * ------------------------------------------------------------------ */

router.use((error, req, res, next) => {
  if (res.headersSent) return next(error);
  const status = error.status || 500;
  if (status >= 500) console.error('[owner]', error);
  res.status(status).json({ error: status >= 500 ? 'Something went wrong in the staff console.' : error.message });
});

export default router;
