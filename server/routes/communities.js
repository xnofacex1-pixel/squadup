import express from 'express';
import { db, now, newId, slugify } from '../db.js';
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
} from '../lib.js';
import { requireActive } from '../auth.js';
import { uploadImage, publicUrl } from '../upload.js';
import { sendToUser } from '../realtime.js';

const router = express.Router();
router.use(requireActive);

const RANK = { owner: 3, administrator: 2, moderator: 1, member: 0 };

export function communityRole(communityId, userId) {
  if (!userId) return null;
  return db
    .prepare('SELECT * FROM community_members WHERE community_id = ? AND user_id = ?')
    .get(communityId, userId) || null;
}

const rankOf = (role) => (role ? RANK[role.role] ?? 0 : -1);

function requireCommunity(id) {
  const row = db.prepare('SELECT * FROM communities WHERE id = ? OR slug = ?').get(id, id);
  if (!row) fail(404, 'Community not found.');
  return row;
}

function uniqueSlug(name) {
  const base = slugify(name);
  let candidate = base;
  let i = 1;
  while (db.prepare('SELECT 1 FROM communities WHERE slug = ?').get(candidate)) candidate = `${base}-${++i}`;
  return candidate;
}

function channelDTO(row, myRank) {
  const last = db
    .prepare(
      `SELECT cm.*, u.username, u.display_name FROM channel_messages cm JOIN users u ON u.id = cm.sender_id
       WHERE cm.channel_id = ? AND cm.deleted = 0 ORDER BY cm.created_at DESC LIMIT 1`
    )
    .get(row.id);
  const pinned = db
    .prepare('SELECT COUNT(*) AS c FROM channel_messages WHERE channel_id = ? AND pinned = 1 AND deleted = 0')
    .get(row.id).c;
  return {
    id: row.id,
    communityId: row.community_id,
    name: row.name,
    type: row.type,
    topic: row.topic,
    position: row.position,
    pinnedCount: pinned,
    canManage: myRank >= 2,
    lastMessage: last
      ? {
          body: last.body,
          senderName: last.display_name || last.username,
          createdAt: last.created_at,
        }
      : null,
  };
}

function communityDTO(row, viewerId) {
  const role = communityRole(row.id, viewerId);
  const myRank = rankOf(role);
  const memberCount = db.prepare('SELECT COUNT(*) AS c FROM community_members WHERE community_id = ?').get(row.id).c;
  const channelCount = db.prepare('SELECT COUNT(*) AS c FROM community_channels WHERE community_id = ?').get(row.id).c;
  const owner = db.prepare('SELECT username, display_name, avatar_url FROM users WHERE id = ?').get(row.owner_id);
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    iconUrl: row.icon_url,
    bannerUrl: row.banner_url,
    description: row.description,
    rules: row.rules,
    visibility: row.visibility,
    ownerId: row.owner_id,
    ownerName: owner ? owner.display_name || owner.username : null,
    createdAt: row.created_at,
    memberCount,
    channelCount,
    myRole: role?.role || null,
    isMember: !!role,
    permissions: {
      canManage: myRank >= 2,
      canModerate: myRank >= 1,
      canDelete: myRank >= 3,
      canManageRoles: myRank >= 2,
    },
  };
}

/* ------------------------------------------------------------------ *
 * Browse + create
 * ------------------------------------------------------------------ */

router.get('/', (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 24);
  const q = String(req.query.q || '').trim();
  const mine = req.query.filter === 'mine' || req.query.mine === 'true';
  const clauses = [];
  const params = [];
  if (mine) {
    clauses.push('EXISTS (SELECT 1 FROM community_members cm WHERE cm.community_id = c.id AND cm.user_id = ?)');
    params.push(req.user.id);
  } else {
    clauses.push("(c.visibility = 'public' OR EXISTS (SELECT 1 FROM community_members cm WHERE cm.community_id = c.id AND cm.user_id = ?))");
    params.push(req.user.id);
  }
  if (q) {
    clauses.push('(c.name LIKE ? OR c.description LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  const where = clauses.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS c FROM communities c WHERE ${where}`).get(...params).c;
  const rows = db
    .prepare(
      `SELECT c.* FROM communities c WHERE ${where}
       ORDER BY (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id) DESC, c.created_at DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);
  res.json(paged(rows.map((row) => communityDTO(row, req.user.id)), total, page, limit));
});

router.post('/', rateLimit({ windowMs: 60 * 60_000, max: 10 }), (req, res) => {
  const name = requireText(req.body?.name, { max: 60, field: 'Community name', min: 3 });
  const description = cleanText(req.body?.description || '', { max: 600, field: 'Description' });
  const rules = cleanText(req.body?.rules || '', { max: 3000, field: 'Rules' });
  const visibility = oneOf(req.body?.visibility, ['public', 'private'], 'visibility', 'public');
  const id = newId();
  const slug = uniqueSlug(name);
  const timestamp = now();
  db.transaction(() => {
    db.prepare(
      `INSERT INTO communities (id, name, slug, icon_url, description, rules, visibility, owner_id, created_at)
       VALUES (?,?,?,NULL,?,?,?,?,?)`
    ).run(id, name, slug, description, rules, visibility, req.user.id, timestamp);
    db.prepare("INSERT INTO community_members (community_id, user_id, role, joined_at) VALUES (?,?,'owner',?)").run(
      id,
      req.user.id,
      timestamp
    );
    const defaults = [
      ['general', 'text', 'Say hello and find your next squad.'],
      ['announcements', 'text', 'Community announcements from the team.'],
      ['voice-lounge', 'voice', 'Drop in and talk.'],
    ];
    defaults.forEach(([channelName, type, topic], index) => {
      db.prepare(
        'INSERT INTO community_channels (id, community_id, name, type, topic, position, created_at) VALUES (?,?,?,?,?,?,?)'
      ).run(newId(), id, channelName, type, topic, index, timestamp);
    });
  });
  const row = db.prepare('SELECT * FROM communities WHERE id = ?').get(id);
  res.status(201).json({ community: communityDTO(row, req.user.id) });
});

/* ------------------------------------------------------------------ *
 * Invitations
 * ------------------------------------------------------------------ */

router.get('/invitations/pending', (req, res) => {
  const rows = db
    .prepare(
      `SELECT ci.*, c.name AS community_name, c.icon_url, c.description, u.username, u.display_name, u.avatar_url
       FROM community_invitations ci JOIN communities c ON c.id = ci.community_id JOIN users u ON u.id = ci.from_id
       WHERE ci.to_id = ? AND ci.status = 'pending' ORDER BY ci.created_at DESC`
    )
    .all(req.user.id);
  res.json({
    items: rows.map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      community: {
        id: row.community_id,
        name: row.community_name,
        iconUrl: row.icon_url,
        description: row.description,
      },
      from: { username: row.username, displayName: row.display_name || row.username, avatarUrl: row.avatar_url },
    })),
  });
});

router.post('/invitations/:id/accept', (req, res) => {
  const invite = db.prepare('SELECT * FROM community_invitations WHERE id = ?').get(req.params.id);
  if (!invite) fail(404, 'That invitation no longer exists.');
  if (invite.to_id !== req.user.id) fail(403, 'That invitation is not yours.');
  if (invite.status !== 'pending') fail(409, 'That invitation has already been handled.');
  if (communityRole(invite.community_id, req.user.id)) fail(409, 'You are already a member.');
  db.transaction(() => {
    db.prepare("INSERT INTO community_members (community_id, user_id, role, joined_at) VALUES (?,?,'member',?)").run(
      invite.community_id,
      req.user.id,
      now()
    );
    db.prepare("UPDATE community_invitations SET status = 'accepted', responded_at = ? WHERE id = ?").run(now(), invite.id);
  });
  const community = db.prepare('SELECT * FROM communities WHERE id = ?').get(invite.community_id);
  res.json({ ok: true, community: communityDTO(community, req.user.id) });
});

router.post('/invitations/:id/decline', (req, res) => {
  const invite = db.prepare('SELECT * FROM community_invitations WHERE id = ?').get(req.params.id);
  if (!invite) fail(404, 'That invitation no longer exists.');
  if (invite.to_id !== req.user.id) fail(403, 'That invitation is not yours.');
  db.prepare("UPDATE community_invitations SET status = 'declined', responded_at = ? WHERE id = ?").run(now(), invite.id);
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Channel messages (declared before /:id detail)
 * ------------------------------------------------------------------ */

router.get('/channels/:channelId/messages', (req, res) => {
  const channel = db.prepare('SELECT * FROM community_channels WHERE id = ?').get(req.params.channelId);
  if (!channel) fail(404, 'Channel not found.');
  const community = db.prepare('SELECT * FROM communities WHERE id = ?').get(channel.community_id);
  const role = communityRole(community.id, req.user.id);
  if (community.visibility === 'private' && !role) fail(403, 'This community is private.');
  if (!role) fail(403, 'Join this community to read its channels.');
  const limit = Math.min(100, Math.max(10, Number.parseInt(req.query.limit, 10) || 50));
  const before = Number.parseInt(req.query.before, 10);
  const rows = Number.isFinite(before)
    ? db
        .prepare(
          `SELECT cm.*, u.username, u.display_name, u.avatar_url, u.state FROM channel_messages cm
           JOIN users u ON u.id = cm.sender_id WHERE cm.channel_id = ? AND cm.created_at < ?
           ORDER BY cm.created_at DESC LIMIT ?`
        )
        .all(channel.id, before, limit + 1)
    : db
        .prepare(
          `SELECT cm.*, u.username, u.display_name, u.avatar_url, u.state FROM channel_messages cm
           JOIN users u ON u.id = cm.sender_id WHERE cm.channel_id = ?
           ORDER BY cm.created_at DESC LIMIT ?`
        )
        .all(channel.id, limit + 1);
  const hasMore = rows.length > limit;
  const messages = rows
    .slice(0, limit)
    .reverse()
    .map((row) => ({
      id: row.id,
      channelId: row.channel_id,
      body: row.deleted ? null : row.body,
      attachmentUrl: row.deleted ? null : row.attachment_url,
      deleted: !!row.deleted,
      pinned: !!row.pinned,
      createdAt: row.created_at,
      mine: row.sender_id === req.user.id,
      canDelete: row.sender_id === req.user.id || rankOf(role) >= 1,
      canPin: rankOf(role) >= 1,
      sender: {
        id: row.sender_id,
        username: row.username,
        displayName: row.display_name || row.username,
        avatarUrl: row.avatar_url,
        status: presenceOf({ id: row.sender_id, state: row.state }),
      },
    }));
  res.json({ messages, hasMore, channel: channelDTO(channel, rankOf(role)) });
});

router.post('/channels/:channelId/messages', rateLimit({ windowMs: 10_000, max: 20 }), (req, res) => {
  const channel = db.prepare('SELECT * FROM community_channels WHERE id = ?').get(req.params.channelId);
  if (!channel) fail(404, 'Channel not found.');
  if (channel.type !== 'text') fail(400, 'You cannot post text in a voice channel.');
  const role = communityRole(channel.community_id, req.user.id);
  if (!role) fail(403, 'Join this community before posting.');
  const body = cleanText(req.body?.body || '', { max: 4000, field: 'Message' });
  const attachmentUrl = req.body?.attachmentUrl ? cleanText(req.body.attachmentUrl, { max: 400, field: 'Attachment' }) : null;
  if (!body && !attachmentUrl) fail(400, 'Write a message before sending.');
  const id = newId();
  const createdAt = now();
  db.prepare(
    'INSERT INTO channel_messages (id, channel_id, sender_id, body, attachment_url, created_at) VALUES (?,?,?,?,?,?)'
  ).run(id, channel.id, req.user.id, body || null, attachmentUrl, createdAt);
  const message = {
    id,
    channelId: channel.id,
    body,
    attachmentUrl,
    deleted: false,
    pinned: false,
    createdAt,
    mine: true,
    canDelete: true,
    canPin: rankOf(role) >= 1,
    sender: {
      id: req.user.id,
      username: req.user.username,
      displayName: req.user.display_name || req.user.username,
      avatarUrl: req.user.avatar_url,
      status: 'online',
    },
  };
  const members = db
    .prepare('SELECT user_id FROM community_members WHERE community_id = ? AND user_id <> ?')
    .all(channel.community_id, req.user.id);
  for (const member of members) {
    sendToUser(member.user_id, {
      type: 'channel:message',
      communityId: channel.community_id,
      channelId: channel.id,
      message: { ...message, mine: false },
    });
  }
  res.status(201).json({ message });
});

router.post('/channels/:channelId/typing', (req, res) => {
  const channel = db.prepare('SELECT * FROM community_channels WHERE id = ?').get(req.params.channelId);
  if (!channel) fail(404, 'Channel not found.');
  if (!communityRole(channel.community_id, req.user.id)) fail(403, 'Join this community first.');
  const members = db
    .prepare('SELECT user_id FROM community_members WHERE community_id = ? AND user_id <> ?')
    .all(channel.community_id, req.user.id);
  for (const member of members) {
    sendToUser(member.user_id, {
      type: 'typing',
      scope: 'channel',
      id: channel.id,
      userId: req.user.id,
      username: req.user.username,
    });
  }
  res.json({ ok: true });
});

router.delete('/channels/messages/:messageId', (req, res) => {
  const message = db.prepare('SELECT * FROM channel_messages WHERE id = ?').get(req.params.messageId);
  if (!message) fail(404, 'Message not found.');
  const role = communityRole(
    db.prepare('SELECT community_id FROM community_channels WHERE id = ?').get(message.channel_id).community_id,
    req.user.id
  );
  const canModerate = rankOf(role) >= 1;
  if (message.sender_id !== req.user.id && !canModerate && !['owner', 'admin'].includes(req.user.role)) {
    fail(403, 'You cannot delete this message.');
  }
  db.prepare('UPDATE channel_messages SET deleted = 1, body = NULL, attachment_url = NULL, pinned = 0 WHERE id = ?').run(
    message.id
  );
  const communityId = db.prepare('SELECT community_id FROM community_channels WHERE id = ?').get(message.channel_id).community_id;
  for (const member of db.prepare('SELECT user_id FROM community_members WHERE community_id = ?').all(communityId)) {
    sendToUser(member.user_id, {
      type: 'channel:message-deleted',
      channelId: message.channel_id,
      messageId: message.id,
    });
  }
  res.json({ ok: true });
});

router.post('/channels/messages/:messageId/pin', (req, res) => {
  const message = db.prepare('SELECT * FROM channel_messages WHERE id = ?').get(req.params.messageId);
  if (!message) fail(404, 'Message not found.');
  const channel = db.prepare('SELECT * FROM community_channels WHERE id = ?').get(message.channel_id);
  const role = communityRole(channel.community_id, req.user.id);
  if (rankOf(role) < 1 && !['owner', 'admin'].includes(req.user.role)) {
    fail(403, 'Only moderators can pin messages.');
  }
  const next = message.pinned ? 0 : 1;
  db.prepare('UPDATE channel_messages SET pinned = ? WHERE id = ?').run(next, message.id);
  res.json({ ok: true, pinned: !!next });
});

/* ------------------------------------------------------------------ *
 * Community detail + management
 * ------------------------------------------------------------------ */

router.get('/:id', (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (community.visibility === 'private' && !role) fail(403, 'This community is private. Ask a member for an invitation.');
  const channels = db
    .prepare('SELECT * FROM community_channels WHERE community_id = ? ORDER BY position ASC, name ASC')
    .all(community.id);
  const members = db
    .prepare(
      `SELECT u.*, cm.role AS community_role, cm.joined_at FROM community_members cm JOIN users u ON u.id = cm.user_id
       WHERE cm.community_id = ? AND u.deleted_at IS NULL
       ORDER BY CASE cm.role WHEN 'owner' THEN 0 WHEN 'administrator' THEN 1 WHEN 'moderator' THEN 2 ELSE 3 END, u.username
       LIMIT 100`
    )
    .all(community.id);
  const pinned = db
    .prepare(
      `SELECT cm.*, u.username, u.display_name FROM channel_messages cm JOIN users u ON u.id = cm.sender_id
       WHERE cm.pinned = 1 AND cm.deleted = 0 AND cm.channel_id IN (SELECT id FROM community_channels WHERE community_id = ?)
       ORDER BY cm.created_at DESC LIMIT 10`
    )
    .all(community.id);
  const voice = db
    .prepare(
      `SELECT vp.*, u.username, u.display_name, u.avatar_url FROM voice_participants vp JOIN users u ON u.id = vp.user_id
       WHERE vp.room_key = ?`
    )
    .all(`community:${community.id}`);

  res.json({
    community: communityDTO(community, req.user.id),
    channels: channels.map((channel) => channelDTO(channel, rankOf(role))),
    members: members.map((member) => ({
      id: member.id,
      username: member.username,
      displayName: member.display_name || member.username,
      avatarUrl: member.avatar_url,
      role: member.community_role,
      status: presenceOf(member),
      joinedAt: member.joined_at,
      gameSlug: member.favorite_game_id
        ? db.prepare('SELECT slug FROM games WHERE id = ?').get(member.favorite_game_id)?.slug || null
        : null,
    })),
    pinnedMessages: pinned.map((row) => ({
      id: row.id,
      channelId: row.channel_id,
      body: row.body,
      createdAt: row.created_at,
      authorName: row.display_name || row.username,
    })),
    voice: voice.map((row) => ({
      id: row.user_id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      muted: !!row.muted,
      deafened: !!row.deafened,
      speaking: !!row.speaking,
    })),
  });
});

router.patch('/:id', (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (rankOf(role) < 2) fail(403, 'Only owners and administrators can edit this community.');
  const fields = [];
  const params = [];
  const set = (column, value) => {
    fields.push(`${column} = ?`);
    params.push(value);
  };
  if (req.body?.name !== undefined) set('name', requireText(req.body.name, { max: 60, field: 'Community name', min: 3 }));
  if (req.body?.description !== undefined) set('description', cleanText(req.body.description, { max: 600, field: 'Description' }));
  if (req.body?.rules !== undefined) set('rules', cleanText(req.body.rules, { max: 3000, field: 'Rules' }));
  if (req.body?.iconUrl !== undefined) set('icon_url', cleanText(req.body.iconUrl, { max: 400, field: 'Icon URL' }) || null);
  if (req.body?.visibility !== undefined) {
    if (rankOf(role) < 3) fail(403, 'Only the owner can change community visibility.');
    set('visibility', oneOf(req.body.visibility, ['public', 'private'], 'visibility'));
  }
  if (!fields.length) return res.json({ ok: true });
  db.prepare(`UPDATE communities SET ${fields.join(', ')} WHERE id = ?`).run(...params, community.id);
  const fresh = db.prepare('SELECT * FROM communities WHERE id = ?').get(community.id);
  return res.json({ ok: true, community: communityDTO(fresh, req.user.id) });
});

router.delete('/:id', (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (rankOf(role) < 3) fail(403, 'Only the community owner can delete it.');
  db.transaction(() => {
    db.prepare('DELETE FROM channel_messages WHERE channel_id IN (SELECT id FROM community_channels WHERE community_id = ?)').run(
      community.id
    );
    db.prepare('DELETE FROM community_channels WHERE community_id = ?').run(community.id);
    db.prepare('DELETE FROM community_invitations WHERE community_id = ?').run(community.id);
    db.prepare('DELETE FROM community_members WHERE community_id = ?').run(community.id);
    db.prepare('DELETE FROM voice_participants WHERE room_key = ?').run(`community:${community.id}`);
    db.prepare('DELETE FROM communities WHERE id = ?').run(community.id);
  });
  res.json({ ok: true });
});

router.post('/:id/join', (req, res) => {
  const community = requireCommunity(req.params.id);
  if (community.visibility !== 'public') fail(403, 'This community is private. You need an invitation.');
  if (communityRole(community.id, req.user.id)) fail(409, 'You are already a member.');
  db.prepare("INSERT INTO community_members (community_id, user_id, role, joined_at) VALUES (?,?,'member',?)").run(
    community.id,
    req.user.id,
    now()
  );
  notify(community.owner_id, {
    type: 'community_invite',
    title: `${req.user.display_name || req.user.username} joined ${community.name}`,
    link: `/communities/${community.id}`,
    actorId: req.user.id,
  });
  res.json({ ok: true, community: communityDTO(community, req.user.id) });
});

router.post('/:id/leave', (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (!role) fail(404, 'You are not a member of this community.');
  if (role.role === 'owner') fail(400, 'Transfer ownership or delete the community before leaving.');
  db.prepare('DELETE FROM community_members WHERE community_id = ? AND user_id = ?').run(community.id, req.user.id);
  db.prepare('DELETE FROM voice_participants WHERE room_key = ? AND user_id = ?').run(`community:${community.id}`, req.user.id);
  res.json({ ok: true });
});

router.post('/:id/invite', rateLimit({ windowMs: 60_000, max: 40 }), (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (!role) fail(403, 'Join this community before inviting players.');
  const target = requireUserById(String(req.body?.userId || ''));
  if (target.id === req.user.id) fail(400, 'You are already a member.');
  if (communityRole(community.id, target.id)) fail(409, 'That player is already a member.');
  if (blockedEither(req.user.id, target.id)) fail(403, 'You cannot invite this player.');
  const existing = db
    .prepare("SELECT 1 FROM community_invitations WHERE community_id = ? AND to_id = ? AND status = 'pending'")
    .get(community.id, target.id);
  if (existing) fail(409, 'That player already has a pending invitation.');
  const id = newId();
  db.prepare(
    "INSERT INTO community_invitations (id, community_id, from_id, to_id, status, created_at) VALUES (?,?,?,?,'pending',?)"
  ).run(id, community.id, req.user.id, target.id, now());
  notify(target.id, {
    type: 'community_invite',
    title: `${req.user.display_name || req.user.username} invited you to ${community.name}`,
    body: community.description || null,
    link: `/communities/${community.id}`,
    actorId: req.user.id,
  });
  res.status(201).json({ ok: true, invitation: { id } });
});

router.patch('/:id/members/:userId', (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (rankOf(role) < 2) fail(403, 'Only owners and administrators can change roles.');
  const nextRole = oneOf(req.body?.role, ['administrator', 'moderator', 'member'], 'role');
  const target = communityRole(community.id, req.params.userId);
  if (!target) fail(404, 'That player is not a member.');
  if (target.role === 'owner') fail(403, 'The owner role cannot be changed.');
  if (target.role === 'administrator' && rankOf(role) < 3) fail(403, 'Only the owner can change administrator roles.');
  db.prepare('UPDATE community_members SET role = ? WHERE community_id = ? AND user_id = ?').run(
    nextRole,
    community.id,
    req.params.userId
  );
  notify(req.params.userId, {
    type: 'moderation',
    title: `Your role in ${community.name} is now ${nextRole}`,
    link: `/communities/${community.id}`,
    actorId: req.user.id,
  });
  res.json({ ok: true });
});

router.delete('/:id/members/:userId', (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (rankOf(role) < 2) fail(403, 'Only owners and administrators can remove members.');
  const target = communityRole(community.id, req.params.userId);
  if (!target) fail(404, 'That player is not a member.');
  if (target.role === 'owner') fail(403, 'The owner cannot be removed.');
  if (rankOf(target) >= rankOf(role)) fail(403, 'You cannot remove a member with an equal or higher role.');
  db.prepare('DELETE FROM community_members WHERE community_id = ? AND user_id = ?').run(community.id, req.params.userId);
  db.prepare('DELETE FROM voice_participants WHERE room_key = ? AND user_id = ?').run(`community:${community.id}`, req.params.userId);
  notify(req.params.userId, {
    type: 'moderation',
    title: `You were removed from ${community.name}`,
    link: '/communities',
    actorId: req.user.id,
  });
  res.json({ ok: true });
});

router.post('/:id/channels', (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (rankOf(role) < 2) fail(403, 'Only owners and administrators can create channels.');
  const name = requireText(req.body?.name, { max: 40, field: 'Channel name', min: 2 })
    .toLowerCase()
    .replace(/[^a-z0-9-_ ]/g, '')
    .replace(/\s+/g, '-');
  const type = oneOf(req.body?.type, ['text', 'voice'], 'type', 'text');
  const topic = cleanText(req.body?.topic || '', { max: 200, field: 'Topic' });
  if (db.prepare('SELECT 1 FROM community_channels WHERE community_id = ? AND name = ?').get(community.id, name)) {
    fail(409, 'A channel with that name already exists.');
  }
  const position = db.prepare('SELECT COUNT(*) AS c FROM community_channels WHERE community_id = ?').get(community.id).c;
  const id = newId();
  db.prepare(
    'INSERT INTO community_channels (id, community_id, name, type, topic, position, created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(id, community.id, name, type, topic, position, now());
  const channel = db.prepare('SELECT * FROM community_channels WHERE id = ?').get(id);
  res.status(201).json({ channel: channelDTO(channel, rankOf(role)) });
});

router.patch('/channels/:channelId', (req, res) => {
  const channel = db.prepare('SELECT * FROM community_channels WHERE id = ?').get(req.params.channelId);
  if (!channel) fail(404, 'Channel not found.');
  const role = communityRole(channel.community_id, req.user.id);
  if (rankOf(role) < 2) fail(403, 'Only owners and administrators can edit channels.');
  const topic = req.body?.topic !== undefined ? cleanText(req.body.topic, { max: 200, field: 'Topic' }) : channel.topic;
  const name = req.body?.name
    ? requireText(req.body.name, { max: 40, field: 'Channel name', min: 2 })
        .toLowerCase()
        .replace(/[^a-z0-9-_ ]/g, '')
        .replace(/\s+/g, '-')
    : channel.name;
  db.prepare('UPDATE community_channels SET name = ?, topic = ? WHERE id = ?').run(name, topic, channel.id);
  const fresh = db.prepare('SELECT * FROM community_channels WHERE id = ?').get(channel.id);
  res.json({ ok: true, channel: channelDTO(fresh, rankOf(role)) });
});

router.delete('/channels/:channelId', (req, res) => {
  const channel = db.prepare('SELECT * FROM community_channels WHERE id = ?').get(req.params.channelId);
  if (!channel) fail(404, 'Channel not found.');
  const role = communityRole(channel.community_id, req.user.id);
  if (rankOf(role) < 2) fail(403, 'Only owners and administrators can delete channels.');
  const total = db.prepare('SELECT COUNT(*) AS c FROM community_channels WHERE community_id = ?').get(channel.community_id).c;
  if (total <= 1) fail(400, 'A community needs at least one channel.');
  db.transaction(() => {
    db.prepare('DELETE FROM channel_messages WHERE channel_id = ?').run(channel.id);
    db.prepare('DELETE FROM community_channels WHERE id = ?').run(channel.id);
  });
  res.json({ ok: true });
});

router.post('/:id/icon', (req, res, next) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (rankOf(role) < 2) return res.status(403).json({ error: 'Only owners and administrators can change the icon.' });
  return uploadImage(req, res, (err) => {
    if (err) return next(Object.assign(err, { status: 400 }));
    if (!req.file) return res.status(400).json({ error: 'Choose an image to upload.' });
    const url = publicUrl(req.file);
    db.prepare('UPDATE communities SET icon_url = ? WHERE id = ?').run(url, community.id);
    return res.json({ ok: true, iconUrl: url });
  });
});

router.get('/:id/voice', (req, res) => {
  const community = requireCommunity(req.params.id);
  const role = communityRole(community.id, req.user.id);
  if (community.visibility === 'private' && !role) fail(403, 'Private community.');
  if (!role) fail(403, 'Join this community to use its voice rooms.');
  const rows = db
    .prepare(
      `SELECT vp.*, u.username, u.display_name, u.avatar_url FROM voice_participants vp JOIN users u ON u.id = vp.user_id
       WHERE vp.room_key = ?`
    )
    .all(`community:${community.id}`);
  res.json({
    roomKey: `community:${community.id}`,
    participants: rows.map((row) => ({
      id: row.user_id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      muted: !!row.muted,
      deafened: !!row.deafened,
      speaking: !!row.speaking,
    })),
  });
});

export default router;
