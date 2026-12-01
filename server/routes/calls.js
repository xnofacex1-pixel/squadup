import express from 'express';
import { db, now, newId } from '../db.js';
import { fail, rateLimit, notify, friendIdsOf, blockedEither } from '../lib.js';
import { requireActive } from '../auth.js';
import { sendToUser } from '../realtime.js';

const router = express.Router();
router.use(requireActive);

/**
 * Call signalling + membership.
 *
 * Media is peer-to-peer WebRTC and never touches this server. This router owns
 * the call record (who is in it, who is ringing, who left), enforces that only
 * invited members can join, and relays SDP/ICE between participants over the
 * authenticated WebSocket channel.
 */

const MAX_PARTICIPANTS = 12;
const CALL_KINDS = ['direct', 'group', 'squad', 'community'];

function callRow(id) {
  return db.prepare('SELECT * FROM calls WHERE id = ?').get(id);
}

function memberRows(callId) {
  return db
    .prepare(
      `SELECT cm.*, u.username, u.display_name, u.avatar_url
       FROM call_members cm JOIN users u ON u.id = cm.user_id
       WHERE cm.call_id = ? ORDER BY cm.joined_at IS NULL, cm.joined_at ASC`
    )
    .all(callId);
}

export function callDTO(call, viewerId = null) {
  if (!call) return null;
  const rows = memberRows(call.id);
  const participants = rows.map((row) => ({
    id: row.user_id,
    username: row.username,
    displayName: row.display_name || row.username,
    avatarUrl: row.avatar_url,
    status: row.status,
    muted: !!row.muted,
    video: !!row.video,
    joinedAt: row.joined_at,
    leftAt: row.left_at,
  }));
  return {
    id: call.id,
    kind: call.kind,
    title: call.title,
    video: !!call.video,
    status: call.status,
    hostId: call.host_id,
    createdAt: call.created_at,
    endedAt: call.ended_at,
    participants,
    joinedIds: participants.filter((p) => p.status === 'joined').map((p) => p.id),
    viewerStatus: viewerId ? rows.find((r) => r.user_id === viewerId)?.status || null : null,
  };
}

function notifyMembers(callId, payload, exceptUserId = null) {
  for (const row of memberRows(callId)) {
    if (row.user_id === exceptUserId) continue;
    sendToUser(row.user_id, payload);
  }
}

function assertMember(callId, userId) {
  const member = db.prepare('SELECT * FROM call_members WHERE call_id = ? AND user_id = ?').get(callId, userId);
  if (!member) fail(403, 'You are not part of this call.');
  return member;
}

/** End a call once nobody is still connected. */
function closeIfEmpty(callId) {
  const call = callRow(callId);
  if (!call || call.status === 'ended') return;
  const live = db
    .prepare("SELECT COUNT(*) AS c FROM call_members WHERE call_id = ? AND status = 'joined'")
    .get(callId).c;
  const ringing = db
    .prepare("SELECT COUNT(*) AS c FROM call_members WHERE call_id = ? AND status = 'invited'")
    .get(callId).c;
  if (live === 0 && ringing === 0) {
    db.prepare("UPDATE calls SET status = 'ended', ended_at = ? WHERE id = ?").run(now(), callId);
    notifyMembers(callId, { type: 'call:ended', callId });
  }
}

function assertFriendOrGroup(hostId, targetId) {
  if (targetId === hostId) fail(400, 'You cannot call yourself.');
  const target = db.prepare("SELECT id, state FROM users WHERE id = ? AND state = 'active'").get(targetId);
  if (!target) fail(404, 'Player not found.');
  if (blockedEither(hostId, targetId)) fail(403, 'You cannot call this player.');
  const friends = friendIdsOf(hostId);
  if (!friends.includes(targetId)) fail(403, 'You can only call friends. Add them as a friend first.');
}

router.get('/active', (req, res) => {
  const row = db
    .prepare(
      `SELECT c.* FROM calls c JOIN call_members cm ON cm.call_id = c.id
       WHERE cm.user_id = ? AND cm.status IN ('invited','joined') AND c.status IN ('ringing','active')
       ORDER BY c.created_at DESC LIMIT 1`
    )
    .get(req.user.id);
  res.json({ call: row ? callDTO(row, req.user.id) : null });
});

router.get('/history', (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.* FROM calls c JOIN call_members cm ON cm.call_id = c.id
       WHERE cm.user_id = ? AND c.status = 'ended' ORDER BY c.created_at DESC LIMIT 20`
    )
    .all(req.user.id);
  res.json({ calls: rows.map((row) => callDTO(row, req.user.id)) });
});

router.post('/', rateLimit({ windowMs: 60_000, max: 15 }), (req, res) => {
  const kind = CALL_KINDS.includes(req.body?.kind) ? req.body.kind : 'direct';
  const video = req.body?.video ? 1 : 0;
  const title = (req.body?.title || '').toString().trim().slice(0, 80) || null;
  const requested = Array.isArray(req.body?.userIds) ? req.body.userIds.filter(Boolean) : [];

  // Squad / community calls: caller must belong to the group.
  if (kind === 'squad' || kind === 'community') {
    const scopeId = String(req.body?.scopeId || '');
    const table = kind === 'squad' ? 'squads' : 'communities';
    const memberTable = kind === 'squad' ? 'squad_members' : 'community_members';
    const scopeColumn = kind === 'squad' ? 'squad_id' : 'community_id';
    const scope = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(scopeId);
    if (!scope) fail(404, 'Group not found.');
    const member = db.prepare(`SELECT * FROM ${memberTable} WHERE ${scopeColumn} = ? AND user_id = ?`).get(scopeId, req.user.id);
    if (!member) fail(403, 'Join the group before starting a call.');
    const members = db
      .prepare(`SELECT user_id FROM ${memberTable} WHERE ${scopeColumn} = ? AND user_id != ? LIMIT ?`)
      .all(scopeId, req.user.id, MAX_PARTICIPANTS - 1)
      .map((r) => r.user_id);
    return createCall(req, res, { kind, video, title: title || `${scope.name} call`, memberIds: members, scopeId });
  }

  if (!requested.length) fail(400, 'Choose at least one player to call.');
  if (requested.length > MAX_PARTICIPANTS - 1) fail(400, `Calls support up to ${MAX_PARTICIPANTS} people.`);
  for (const id of requested) assertFriendOrGroup(req.user.id, id);
  return createCall(req, res, { kind, video, title, memberIds: [...new Set(requested)], scopeId: null });
});

function createCall(req, res, { kind, video, title, memberIds, scopeId }) {
  // Reuse an existing live call the host is already in.
  const existing = db
    .prepare(
      `SELECT c.* FROM calls c JOIN call_members cm ON cm.call_id = c.id
       WHERE cm.user_id = ? AND cm.status = 'joined' AND c.status IN ('ringing','active')
       ORDER BY c.created_at DESC LIMIT 1`
    )
    .get(req.user.id);
  if (existing) {
    const dto = callDTO(existing, req.user.id);
    // Add the newly requested players to the running call instead.
    let added = 0;
    for (const userId of memberIds) {
      if (dto.participants.some((p) => p.id === userId)) continue;
      db.prepare('INSERT OR IGNORE INTO call_members (call_id, user_id, status) VALUES (?,?,?)').run(existing.id, userId, 'invited');
      notify(userId, {
        type: 'call',
        title: `${req.user.display_name || req.user.username} added you to a call`,
        body: 'Join the call to connect.',
        link: `/calls/${existing.id}`,
        actorId: req.user.id,
      });
      added += 1;
    }
    notifyMembers(existing.id, { type: 'call:updated', call: callDTO(callRow(existing.id)) });
    return res.json({ call: callDTO(callRow(existing.id), req.user.id), reused: true, added });
  }

  const callId = newId();
  const stamp = now();
  db.transaction(() => {
    db.prepare(
      'INSERT INTO calls (id, host_id, kind, title, video, status, created_at) VALUES (?,?,?,?,?,?,?)'
    ).run(callId, req.user.id, kind, title, video, kind === 'squad' || kind === 'community' ? 'active' : 'ringing', stamp);
    db.prepare('INSERT INTO call_members (call_id, user_id, status, joined_at) VALUES (?,?,?,?)').run(
      callId,
      req.user.id,
      'joined',
      stamp
    );
    for (const userId of memberIds) {
      db.prepare('INSERT OR IGNORE INTO call_members (call_id, user_id, status) VALUES (?,?,?)').run(callId, userId, 'invited');
    }
  });

  const dto = callDTO(callRow(callId), req.user.id);
  for (const userId of memberIds) {
    notify(userId, {
      type: 'call',
      title: `${req.user.display_name || req.user.username} is calling you`,
      body: video ? 'Incoming video call' : 'Incoming voice call',
      link: `/calls/${callId}`,
      actorId: req.user.id,
    });
  }
  notifyMembers(callId, { type: 'call:incoming', call: dto }, req.user.id);
  res.status(201).json({ call: dto, scopeId });
}

router.get('/:id', (req, res) => {
  const call = callRow(req.params.id);
  if (!call) fail(404, 'Call not found.');
  assertMember(call.id, req.user.id);
  res.json({ call: callDTO(call, req.user.id) });
});

router.post('/:id/accept', (req, res) => {
  const call = callRow(req.params.id);
  if (!call) fail(404, 'Call not found.');
  if (call.status === 'ended') fail(409, 'This call has ended.');
  const member = assertMember(call.id, req.user.id);
  if (member.status !== 'joined') {
    db.prepare("UPDATE call_members SET status = 'joined', joined_at = ?, left_at = NULL WHERE call_id = ? AND user_id = ?").run(
      now(),
      call.id,
      req.user.id
    );
    db.prepare("UPDATE calls SET status = 'active' WHERE id = ?").run(call.id);
  }
  notifyMembers(call.id, { type: 'call:joined', callId: call.id, userId: req.user.id });
  res.json({ call: callDTO(callRow(call.id), req.user.id) });
});

router.post('/:id/decline', (req, res) => {
  const call = callRow(req.params.id);
  if (!call) fail(404, 'Call not found.');
  assertMember(call.id, req.user.id);
  db.prepare("UPDATE call_members SET status = 'declined', left_at = ? WHERE call_id = ? AND user_id = ?").run(
    now(),
    call.id,
    req.user.id
  );
  notifyMembers(call.id, { type: 'call:declined', callId: call.id, userId: req.user.id });
  closeIfEmpty(call.id);
  res.json({ ok: true });
});

/** Leaving removes only this participant; everyone else stays connected. */
router.post('/:id/leave', (req, res) => {
  const call = callRow(req.params.id);
  if (!call) fail(404, 'Call not found.');
  assertMember(call.id, req.user.id);
  db.prepare("UPDATE call_members SET status = 'left', left_at = ? WHERE call_id = ? AND user_id = ?").run(
    now(),
    call.id,
    req.user.id
  );
  notifyMembers(call.id, { type: 'call:left', callId: call.id, userId: req.user.id });
  closeIfEmpty(call.id);
  res.json({ ok: true, call: callDTO(callRow(call.id), req.user.id) });
});

router.post('/:id/end', (req, res) => {
  const call = callRow(req.params.id);
  if (!call) fail(404, 'Call not found.');
  const member = assertMember(call.id, req.user.id);
  const live = db
    .prepare("SELECT COUNT(*) AS c FROM call_members WHERE call_id = ? AND status = 'joined'")
    .get(call.id).c;
  const isHost = call.host_id === req.user.id;
  // A host can end the whole call; anyone else only leaves it.
  if (!isHost && live > 1 && member.status === 'joined') {
    db.prepare("UPDATE call_members SET status = 'left', left_at = ? WHERE call_id = ? AND user_id = ?").run(
      now(),
      call.id,
      req.user.id
    );
    notifyMembers(call.id, { type: 'call:left', callId: call.id, userId: req.user.id });
    return res.json({ ok: true, call: callDTO(callRow(call.id), req.user.id) });
  }
  db.prepare("UPDATE calls SET status = 'ended', ended_at = ? WHERE id = ?").run(now(), call.id);
  db.prepare("UPDATE call_members SET status = 'left', left_at = ? WHERE call_id = ? AND status IN ('joined','invited')").run(
    now(),
    call.id
  );
  notifyMembers(call.id, { type: 'call:ended', callId: call.id });
  res.json({ ok: true, call: callDTO(callRow(call.id), req.user.id) });
});

router.post('/:id/invite', rateLimit({ windowMs: 60_000, max: 30 }), (req, res) => {
  const call = callRow(req.params.id);
  if (!call) fail(404, 'Call not found.');
  if (call.status === 'ended') fail(409, 'This call has ended.');
  assertMember(call.id, req.user.id);
  const userIds = Array.isArray(req.body?.userIds) ? [...new Set(req.body.userIds.filter(Boolean))] : [];
  if (!userIds.length) fail(400, 'Choose at least one friend to invite.');
  const current = memberRows(call.id);
  if (current.length + userIds.length > MAX_PARTICIPANTS) fail(400, `Calls support up to ${MAX_PARTICIPANTS} people.`);
  const friends = friendIdsOf(req.user.id);
  let invited = 0;
  for (const userId of userIds) {
    if (!friends.includes(userId)) fail(403, 'You can only invite friends.');
    if (current.some((m) => m.user_id === userId)) continue;
    db.prepare('INSERT OR IGNORE INTO call_members (call_id, user_id, status) VALUES (?,?,?)').run(call.id, userId, 'invited');
    notify(userId, {
      type: 'call',
      title: `${req.user.display_name || req.user.username} invited you to a call`,
      body: 'Tap to join the call.',
      link: `/calls/${call.id}`,
      actorId: req.user.id,
    });
    invited += 1;
  }
  notifyMembers(call.id, { type: 'call:updated', call: callDTO(callRow(call.id)) });
  res.json({ invited, call: callDTO(callRow(call.id), req.user.id) });
});

router.patch('/:id/state', (req, res) => {
  const call = callRow(req.params.id);
  if (!call) fail(404, 'Call not found.');
  assertMember(call.id, req.user.id);
  const muted = req.body?.muted ? 1 : 0;
  const video = req.body?.video ? 1 : 0;
  db.prepare('UPDATE call_members SET muted = ?, video = ? WHERE call_id = ? AND user_id = ?').run(
    muted,
    video,
    call.id,
    req.user.id
  );
  // Only the caller's own state changes: nobody else gets muted.
  notifyMembers(call.id, { type: 'call:state', callId: call.id, userId: req.user.id, muted: !!muted, video: !!video });
  res.json({ ok: true });
});

export default router;
