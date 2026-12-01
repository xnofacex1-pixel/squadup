import express from 'express';
import { db, now, newId } from '../db.js';
import {
  fail,
  cleanText,
  requireText,
  oneOf,
  pageParams,
  paged,
  notify,
  rateLimit,
  requireUserById,
  blockedEither,
  presenceOf,
  REGIONS,
} from '../lib.js';
import { requireActive } from '../auth.js';
import { uploadImage, publicUrl } from '../upload.js';
import { squadSummary, squadMembers } from '../query.js';

const router = express.Router();
const regionValues = REGIONS.map((r) => r.value);

const slugify = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'squad';

function uniqueSlug(name) {
  const base = slugify(name);
  let candidate = base;
  let i = 1;
  while (db.prepare('SELECT 1 FROM squads WHERE slug = ?').get(candidate)) {
    candidate = `${base}-${++i}`;
  }
  return candidate;
}

export function squadRole(squadId, userId) {
  if (!userId) return null;
  return db.prepare('SELECT * FROM squad_members WHERE squad_id = ? AND user_id = ?').get(squadId, userId) || null;
}

function requireSquad(id) {
  const row = db.prepare('SELECT * FROM squads WHERE id = ? OR slug = ?').get(id, id);
  if (!row) fail(404, 'Squad not found.');
  return row;
}

const canManage = (role) => role === 'owner' || role === 'moderator';

function announcementRows(squadId) {
  return db
    .prepare(
      `SELECT a.*, u.username, u.display_name, u.avatar_url FROM squad_announcements a
       JOIN users u ON u.id = a.author_id WHERE a.squad_id = ? ORDER BY a.created_at DESC LIMIT 30`
    )
    .all(squadId)
    .map((row) => ({
      id: row.id,
      body: row.body,
      createdAt: row.created_at,
      author: {
        id: row.author_id,
        username: row.username,
        displayName: row.display_name || row.username,
        avatarUrl: row.avatar_url,
      },
    }));
}

/* ------------------------------------------------------------------ *
 * Browse + create
 * ------------------------------------------------------------------ */

router.get('/', requireActive, (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 20);
  const q = String(req.query.q || '').trim();
  const game = String(req.query.game || '').trim();
  const region = String(req.query.region || '').trim();
  const mine = req.query.mine === 'true' || req.query.mine === '1';

  const clauses = ['1 = 1'];
  const params = [];
  if (mine) {
    clauses.push('EXISTS (SELECT 1 FROM squad_members sm WHERE sm.squad_id = s.id AND sm.user_id = ?)');
    params.push(req.user.id);
  } else {
    clauses.push("(s.visibility = 'public' OR EXISTS (SELECT 1 FROM squad_members sm WHERE sm.squad_id = s.id AND sm.user_id = ?))");
    params.push(req.user.id);
  }
  if (q) {
    clauses.push('(s.name LIKE ? OR s.description LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (game) {
    clauses.push('s.game_id = (SELECT id FROM games WHERE slug = ?)');
    params.push(game);
  }
  if (region) {
    clauses.push('s.region = ?');
    params.push(region);
  }
  const where = clauses.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS c FROM squads s WHERE ${where}`).get(...params).c;
  const rows = db
    .prepare(
      `SELECT s.* FROM squads s WHERE ${where}
       ORDER BY (SELECT COUNT(*) FROM squad_members m WHERE m.squad_id = s.id) DESC, s.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  res.json(paged(rows.map((row) => squadSummary(row, req.user.id)), total, page, limit));
});

router.post('/', requireActive, rateLimit({ windowMs: 60 * 60_000, max: 20 }), (req, res) => {
  const name = requireText(req.body?.name, { max: 60, field: 'Squad name', min: 3 });
  const description = cleanText(req.body?.description || '', { max: 600, field: 'Description' });
  const region = oneOf(req.body?.region, regionValues, 'region', 'na-east');
  const visibility = oneOf(req.body?.visibility, ['public', 'private'], 'visibility', 'public');
  const maxMembersRaw = Number.parseInt(req.body?.maxMembers, 10);
  const maxMembers = Number.isFinite(maxMembersRaw) ? Math.min(100, Math.max(2, maxMembersRaw)) : 20;
  const gameSlug = req.body?.gameSlug ? String(req.body.gameSlug) : null;
  const game = gameSlug ? db.prepare('SELECT * FROM games WHERE slug = ?').get(gameSlug) : null;
  if (gameSlug && !game) fail(400, 'Choose a game from the SquadUp game catalog.');

  const id = newId();
  const slug = uniqueSlug(name);
  db.transaction(() => {
    db.prepare(
      `INSERT INTO squads (id, name, slug, image_url, description, game_id, region, max_members, visibility, owner_id, created_at)
       VALUES (?,?,?,NULL,?,?,?,?,?,?,?)`
    ).run(id, name, slug, description, game?.id || null, region, maxMembers, visibility, req.user.id, now());
    db.prepare("INSERT INTO squad_members (squad_id, user_id, role, joined_at) VALUES (?,?,'owner',?)").run(id, req.user.id, now());
  });
  const row = db.prepare('SELECT * FROM squads WHERE id = ?').get(id);
  res.status(201).json({ squad: squadSummary(row, req.user.id) });
});

/* ------------------------------------------------------------------ *
 * Invitations (declare before /:id)
 * ------------------------------------------------------------------ */

router.get('/invitations/pending', requireActive, (req, res) => {
  const rows = db
    .prepare(
      `SELECT si.*, s.name AS squad_name, s.image_url, s.description, u.username, u.display_name, u.avatar_url
       FROM squad_invitations si JOIN squads s ON s.id = si.squad_id JOIN users u ON u.id = si.from_id
       WHERE si.to_id = ? AND si.status = 'pending' ORDER BY si.created_at DESC`
    )
    .all(req.user.id);
  res.json({
    items: rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      squad: { id: row.squad_id, name: row.squad_name, imageUrl: row.image_url, description: row.description },
      from: {
        username: row.username,
        displayName: row.display_name || row.username,
        avatarUrl: row.avatar_url,
      },
    })),
  });
});

router.post('/invitations/:id/accept', requireActive, (req, res) => {
  const invite = db.prepare('SELECT * FROM squad_invitations WHERE id = ?').get(req.params.id);
  if (!invite) fail(404, 'That invitation no longer exists.');
  if (invite.to_id !== req.user.id) fail(403, 'That invitation is not yours.');
  if (invite.status !== 'pending') fail(409, 'That invitation has already been handled.');
  const squad = db.prepare('SELECT * FROM squads WHERE id = ?').get(invite.squad_id);
  if (!squad) fail(404, 'That squad no longer exists.');
  if (squadRole(squad.id, req.user.id)) fail(409, 'You are already a member of this squad.');
  const count = db.prepare('SELECT COUNT(*) AS c FROM squad_members WHERE squad_id = ?').get(squad.id).c;
  if (count >= squad.max_members) fail(409, 'That squad is already full.');

  db.transaction(() => {
    db.prepare('INSERT INTO squad_members (squad_id, user_id, role, joined_at) VALUES (?,?,\'member\',?)').run(
      squad.id,
      req.user.id,
      now()
    );
    db.prepare("UPDATE squad_invitations SET status = 'accepted', responded_at = ? WHERE id = ?").run(now(), invite.id);
  });
  notify(squad.owner_id, {
    type: 'squad_invite',
    title: `${req.user.display_name || req.user.username} joined ${squad.name}`,
    link: `/squads/${squad.id}`,
    actorId: req.user.id,
  });
  const row = db.prepare('SELECT * FROM squads WHERE id = ?').get(squad.id);
  res.json({ ok: true, squad: squadSummary(row, req.user.id) });
});

router.post('/invitations/:id/decline', requireActive, (req, res) => {
  const invite = db.prepare('SELECT * FROM squad_invitations WHERE id = ?').get(req.params.id);
  if (!invite) fail(404, 'That invitation no longer exists.');
  if (invite.to_id !== req.user.id) fail(403, 'That invitation is not yours.');
  db.prepare("UPDATE squad_invitations SET status = 'declined', responded_at = ? WHERE id = ?").run(now(), invite.id);
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Squad detail + management
 * ------------------------------------------------------------------ */

router.get('/:id', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (squad.visibility === 'private' && !role) fail(403, 'This squad is private. Ask a member for an invitation.');
  const voice = db
    .prepare(
      `SELECT vp.*, u.username, u.display_name, u.avatar_url FROM voice_participants vp
       JOIN users u ON u.id = vp.user_id WHERE vp.room_key = ?`
    )
    .all(`squad:${squad.id}`)
    .map((row) => ({
      id: row.user_id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      muted: !!row.muted,
      deafened: !!row.deafened,
      joinedAt: row.joined_at,
    }));
  res.json({
    squad: squadSummary(squad, req.user.id),
    members: squadMembers(squad.id, req.user.id),
    announcements: announcementRows(squad.id),
    voice,
    permissions: {
      canManage: canManage(role?.role),
      canInvite: !!role && !(db.prepare('SELECT COUNT(*) AS c FROM squad_members WHERE squad_id = ?').get(squad.id).c >= squad.max_members),
      canAnnounce: canManage(role?.role),
      canDelete: role?.role === 'owner',
      canKick: canManage(role?.role),
      canChangeRoles: role?.role === 'owner',
    },
    myRole: role?.role || null,
  });
});

router.patch('/:id', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (!canManage(role?.role)) fail(403, 'Only the squad owner or a moderator can edit this squad.');
  const fields = [];
  const params = [];
  const set = (column, value) => {
    fields.push(`${column} = ?`);
    params.push(value);
  };
  if (req.body?.name !== undefined) set('name', requireText(req.body.name, { max: 60, field: 'Squad name', min: 3 }));
  if (req.body?.description !== undefined) set('description', cleanText(req.body.description, { max: 600, field: 'Description' }));
  if (req.body?.region !== undefined) set('region', oneOf(req.body.region, regionValues, 'region'));
  if (req.body?.visibility !== undefined) {
    if (role.role !== 'owner') fail(403, 'Only the squad owner can change visibility.');
    set('visibility', oneOf(req.body.visibility, ['public', 'private'], 'visibility'));
  }
  if (req.body?.maxMembers !== undefined) {
    if (role.role !== 'owner') fail(403, 'Only the squad owner can change the member limit.');
    const count = db.prepare('SELECT COUNT(*) AS c FROM squad_members WHERE squad_id = ?').get(squad.id).c;
    const value = Math.min(100, Math.max(count, Number.parseInt(req.body.maxMembers, 10) || count));
    set('max_members', value);
  }
  if (req.body?.gameSlug !== undefined) {
    const game = req.body.gameSlug ? db.prepare('SELECT * FROM games WHERE slug = ?').get(String(req.body.gameSlug)) : null;
    if (req.body.gameSlug && !game) fail(400, 'Unknown game.');
    set('game_id', game?.id || null);
  }
  if (req.body?.imageUrl !== undefined) set('image_url', cleanText(req.body.imageUrl, { max: 400, field: 'Image URL' }) || null);
  if (!fields.length) return res.json({ ok: true });
  db.prepare(`UPDATE squads SET ${fields.join(', ')} WHERE id = ?`).run(...params, squad.id);
  const fresh = db.prepare('SELECT * FROM squads WHERE id = ?').get(squad.id);
  res.json({ ok: true, squad: squadSummary(fresh, req.user.id) });
});

router.delete('/:id', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (role?.role !== 'owner') fail(403, 'Only the squad owner can delete this squad.');
  db.transaction(() => {
    db.prepare('DELETE FROM squad_announcements WHERE squad_id = ?').run(squad.id);
    db.prepare('DELETE FROM squad_invitations WHERE squad_id = ?').run(squad.id);
    db.prepare('DELETE FROM squad_members WHERE squad_id = ?').run(squad.id);
    db.prepare('DELETE FROM voice_participants WHERE room_key = ?').run(`squad:${squad.id}`);
    db.prepare('DELETE FROM squads WHERE id = ?').run(squad.id);
  });
  res.json({ ok: true });
});

router.post('/:id/join', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  if (squad.visibility !== 'public') fail(403, 'This squad is private. You need an invitation to join.');
  if (squadRole(squad.id, req.user.id)) fail(409, 'You are already a member of this squad.');
  const count = db.prepare('SELECT COUNT(*) AS c FROM squad_members WHERE squad_id = ?').get(squad.id).c;
  if (count >= squad.max_members) fail(409, 'This squad is full.');
  db.prepare("INSERT INTO squad_members (squad_id, user_id, role, joined_at) VALUES (?,?,'member',?)").run(
    squad.id,
    req.user.id,
    now()
  );
  notify(squad.owner_id, {
    type: 'squad_invite',
    title: `${req.user.display_name || req.user.username} joined ${squad.name}`,
    link: `/squads/${squad.id}`,
    actorId: req.user.id,
  });
  res.json({ ok: true, squad: squadSummary(squad, req.user.id) });
});

router.post('/:id/leave', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (!role) fail(404, 'You are not a member of this squad.');
  if (role.role === 'owner') fail(400, 'Transfer ownership or delete the squad instead of leaving it.');
  db.prepare('DELETE FROM squad_members WHERE squad_id = ? AND user_id = ?').run(squad.id, req.user.id);
  db.prepare('DELETE FROM voice_participants WHERE room_key = ? AND user_id = ?').run(`squad:${squad.id}`, req.user.id);
  res.json({ ok: true });
});

router.post('/:id/invite', requireActive, rateLimit({ windowMs: 60_000, max: 40 }), (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (!role) fail(403, 'Only squad members can invite players.');
  const target = requireUserById(String(req.body?.userId || ''));
  if (target.id === req.user.id) fail(400, 'You are already in this squad.');
  if (squadRole(squad.id, target.id)) fail(409, 'That player is already a member.');
  if (blockedEither(req.user.id, target.id)) fail(403, 'You cannot invite this player.');
  const count = db.prepare('SELECT COUNT(*) AS c FROM squad_members WHERE squad_id = ?').get(squad.id).c;
  if (count >= squad.max_members) fail(409, 'This squad is full.');
  const existing = db
    .prepare("SELECT * FROM squad_invitations WHERE squad_id = ? AND to_id = ? AND status = 'pending'")
    .get(squad.id, target.id);
  if (existing) fail(409, 'That player already has a pending invitation.');
  const id = newId();
  db.prepare(
    "INSERT INTO squad_invitations (id, squad_id, from_id, to_id, status, created_at) VALUES (?,?,?,?,'pending',?)"
  ).run(id, squad.id, req.user.id, target.id, now());
  notify(target.id, {
    type: 'squad_invite',
    title: `${req.user.display_name || req.user.username} invited you to ${squad.name}`,
    body: squad.description || null,
    link: '/squads?tab=invites',
    actorId: req.user.id,
  });
  res.status(201).json({ ok: true, invitation: { id } });
});

router.delete('/:id/members/:userId', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (!canManage(role?.role)) fail(403, 'Only the owner or a moderator can remove members.');
  const target = squadRole(squad.id, req.params.userId);
  if (!target) fail(404, 'That player is not in this squad.');
  if (target.role === 'owner') fail(403, 'The squad owner cannot be removed.');
  if (target.role === 'moderator' && role.role !== 'owner') fail(403, 'Only the owner can remove a moderator.');
  db.prepare('DELETE FROM squad_members WHERE squad_id = ? AND user_id = ?').run(squad.id, req.params.userId);
  db.prepare('DELETE FROM voice_participants WHERE room_key = ? AND user_id = ?').run(`squad:${squad.id}`, req.params.userId);
  notify(req.params.userId, {
    type: 'squad_invite',
    title: `You were removed from ${squad.name}`,
    link: '/squads',
    actorId: req.user.id,
  });
  res.json({ ok: true });
});

router.patch('/:id/members/:userId', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (role?.role !== 'owner') fail(403, 'Only the squad owner can change member roles.');
  const nextRole = oneOf(req.body?.role, ['moderator', 'member'], 'role');
  const target = squadRole(squad.id, req.params.userId);
  if (!target) fail(404, 'That player is not in this squad.');
  if (target.role === 'owner') fail(403, 'The owner role cannot be changed.');
  db.prepare('UPDATE squad_members SET role = ? WHERE squad_id = ? AND user_id = ?').run(nextRole, squad.id, req.params.userId);
  notify(req.params.userId, {
    type: 'squad_invite',
    title: `Your role in ${squad.name} is now ${nextRole}`,
    link: `/squads/${squad.id}`,
    actorId: req.user.id,
  });
  res.json({ ok: true });
});

router.post('/:id/announcements', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (!canManage(role?.role)) fail(403, 'Only the owner or a moderator can post announcements.');
  const body = requireText(req.body?.body, { max: 1000, field: 'Announcement' });
  const id = newId();
  db.prepare('INSERT INTO squad_announcements (id, squad_id, author_id, body, created_at) VALUES (?,?,?,?,?)').run(
    id,
    squad.id,
    req.user.id,
    body,
    now()
  );
  const members = db.prepare('SELECT user_id FROM squad_members WHERE squad_id = ? AND user_id <> ?').all(squad.id, req.user.id);
  for (const member of members) {
    notify(member.user_id, {
      type: 'squad_announcement',
      title: `Announcement in ${squad.name}`,
      body: body.slice(0, 160),
      link: `/squads/${squad.id}`,
      actorId: req.user.id,
    });
  }
  res.status(201).json({ ok: true, announcements: announcementRows(squad.id) });
});

router.delete('/:id/announcements/:announcementId', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (!canManage(role?.role)) fail(403, 'Only the owner or a moderator can remove announcements.');
  db.prepare('DELETE FROM squad_announcements WHERE id = ? AND squad_id = ?').run(req.params.announcementId, squad.id);
  res.json({ ok: true, announcements: announcementRows(squad.id) });
});

router.post('/:id/image', requireActive, (req, res, next) => {
  const squad = requireSquad(req.params.id);
  const role = squadRole(squad.id, req.user.id);
  if (!canManage(role?.role)) return res.status(403).json({ error: 'Only the owner or a moderator can change the squad image.' });
  return uploadImage(req, res, (err) => {
    if (err) return next(Object.assign(err, { status: 400 }));
    if (!req.file) return res.status(400).json({ error: 'Choose an image to upload.' });
    const url = publicUrl(req.file);
    db.prepare('UPDATE squads SET image_url = ? WHERE id = ?').run(url, squad.id);
    return res.json({ ok: true, imageUrl: url });
  });
});

router.get('/:id/voice', requireActive, (req, res) => {
  const squad = requireSquad(req.params.id);
  if (squad.visibility === 'private' && !squadRole(squad.id, req.user.id)) fail(403, 'Private squad.');
  const rows = db
    .prepare(
      `SELECT vp.*, u.username, u.display_name, u.avatar_url FROM voice_participants vp
       JOIN users u ON u.id = vp.user_id WHERE vp.room_key = ?`
    )
    .all(`squad:${squad.id}`);
  res.json({
    roomKey: `squad:${squad.id}`,
    participants: rows.map((row) => ({
      id: row.user_id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      muted: !!row.muted,
      deafened: !!row.deafened,
      speaking: !!row.speaking,
      joinedAt: row.joined_at,
    })),
  });
});

export default router;
