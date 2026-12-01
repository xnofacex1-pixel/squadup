import express from 'express';
import { db, now, newId } from '../db.js';
import {
  fail,
  cleanText,
  notify,
  rateLimit,
  relationship,
  areFriends,
  blockedEither,
  isBlockedBy,
  requireUserById,
  userDTO,
  presenceOf,
  bool,
} from '../lib.js';
import { requireActive } from '../auth.js';
import { userCard } from '../query.js';

const router = express.Router();
router.use(requireActive);

const pair = (a, b) => (a < b ? [a, b] : [b, a]);

function friendRows(userId) {
  const rows = db
    .prepare(
      `SELECT u.*, f.created_at AS friends_since FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
       WHERE (f.user_a = ? OR f.user_b = ?) AND u.deleted_at IS NULL`
    )
    .all(userId, userId, userId);
  return rows.map((row) => ({ ...userCard(row, userId), friendsSince: row.friends_since }));
}

function requestRow(row, direction) {
  const otherId = direction === 'incoming' ? row.from_id : row.to_id;
  const other = db.prepare('SELECT * FROM users WHERE id = ?').get(otherId);
  return {
    id: row.id,
    status: row.status,
    message: row.message,
    createdAt: row.created_at,
    direction,
    user: other
      ? {
          id: other.id,
          username: other.username,
          displayName: other.display_name || other.username,
          avatarUrl: other.avatar_url,
          status: presenceOf(other),
          favoriteGame: (() => {
            const g = db
              .prepare(
                `SELECT g.name FROM user_games ug JOIN games g ON g.id = ug.game_id
                 WHERE ug.user_id = ? ORDER BY ug.is_favorite DESC LIMIT 1`
              )
              .get(other.id);
            return g?.name || null;
          })(),
        }
      : null,
  };
}

/* ------------------------------------------------------------------ *
 * Overview
 * ------------------------------------------------------------------ */

router.get('/', (req, res) => {
  const friends = friendRows(req.user.id);
  const online = friends.filter((f) => f.status === 'online');
  const offline = friends.filter((f) => f.status !== 'online');
  const incoming = db
    .prepare("SELECT * FROM friend_requests WHERE to_id = ? AND status = 'pending' ORDER BY created_at DESC")
    .all(req.user.id)
    .map((row) => requestRow(row, 'incoming'));
  const outgoing = db
    .prepare("SELECT * FROM friend_requests WHERE from_id = ? AND status = 'pending' ORDER BY created_at DESC")
    .all(req.user.id)
    .map((row) => requestRow(row, 'outgoing'));
  const blocked = db
    .prepare(
      `SELECT u.*, b.created_at AS blocked_at FROM blocked_users b JOIN users u ON u.id = b.blocked_id
       WHERE b.blocker_id = ? ORDER BY b.created_at DESC`
    )
    .all(req.user.id)
    .map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      blockedAt: row.blocked_at,
    }));

  res.json({
    friends,
    online,
    offline,
    incoming,
    outgoing,
    blocked,
    counts: { total: friends.length, online: online.length, incoming: incoming.length, outgoing: outgoing.length },
  });
});

router.get('/activity', (req, res) => {
  const friendIds = friendRows(req.user.id).map((f) => f.id);
  if (!friendIds.length) return res.json({ items: [] });
  const placeholders = friendIds.map(() => '?').join(',');
  const joins = db
    .prepare(
      `SELECT sm.user_id, sm.joined_at AS at, s.name AS squad_name, s.id AS squad_id, s.slug
       FROM squad_members sm JOIN squads s ON s.id = sm.squad_id
       WHERE sm.user_id IN (${placeholders}) AND sm.role <> 'owner'
       ORDER BY sm.joined_at DESC LIMIT 15`
    )
    .all(friendIds);
  const games = db
    .prepare(
      `SELECT ug.user_id, ug.created_at AS at, g.name AS game_name, g.slug
       FROM user_games ug JOIN games g ON g.id = ug.game_id
       WHERE ug.user_id IN (${placeholders}) ORDER BY ug.created_at DESC LIMIT 15`
    )
    .all(friendIds);
  const users = new Map(
    db
      .prepare(`SELECT * FROM users WHERE id IN (${placeholders})`)
      .all(friendIds)
      .map((u) => [u.id, u])
  );
  const items = [
    ...joins.map((j) => ({
      kind: 'squad',
      at: j.at,
      user: { id: j.user_id, username: users.get(j.user_id)?.username, displayName: users.get(j.user_id)?.display_name },
      text: `joined the squad ${j.squad_name}`,
      link: `/squads/${j.squad_id}`,
    })),
    ...games.map((g) => ({
      kind: 'game',
      at: g.at,
      user: { id: g.user_id, username: users.get(g.user_id)?.username, displayName: users.get(g.user_id)?.display_name },
      text: `added ${g.game_name} to their library`,
      link: `/games/${g.slug}`,
    })),
  ]
    .sort((a, b) => b.at - a.at)
    .slice(0, 20);
  res.json({ items });
});

/* ------------------------------------------------------------------ *
 * Requests
 * ------------------------------------------------------------------ */

router.post('/requests', rateLimit({ windowMs: 60_000, max: 30 }), (req, res) => {
  const targetId = String(req.body?.userId || '');
  const message = cleanText(req.body?.message || '', { max: 200, field: 'Message' }) || null;
  if (targetId === req.user.id) fail(400, 'You cannot send a friend request to yourself.');
  const target = requireUserById(targetId);
  if (target.state !== 'active') fail(400, 'That account is not available.');
  if (blockedEither(req.user.id, target.id))
    fail(403, 'Friend requests are unavailable with this player.');
  if (areFriends(req.user.id, target.id)) fail(409, 'You are already friends with this player.');

  if (target.friend_policy === 'nobody') fail(403, 'This player is not accepting friend requests.');
  if (target.friend_policy === 'friends_of_friends') {
    const mine = new Set(
      db
        .prepare('SELECT user_a, user_b FROM friendships WHERE user_a = ? OR user_b = ?')
        .all(target.id, target.id)
        .map((r) => (r.user_a === target.id ? r.user_b : r.user_a))
    );
    const shared = db
      .prepare('SELECT user_a, user_b FROM friendships WHERE user_a = ? OR user_b = ?')
      .all(req.user.id, req.user.id)
      .some((r) => mine.has(r.user_a === req.user.id ? r.user_b : r.user_a));
    if (!shared) fail(403, 'This player only accepts requests from friends of friends.');
  }

  const reverse = db
    .prepare("SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'")
    .get(target.id, req.user.id);
  if (reverse) {
    // They already asked us: accept instead of creating a second request.
    return acceptRequest(res, req.user.id, reverse.id, req.user.id);
  }
  const existing = db
    .prepare("SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'")
    .get(req.user.id, target.id);
  if (existing) fail(409, 'You already have a pending request with this player.');

  const id = newId();
  db.prepare(
    "INSERT INTO friend_requests (id, from_id, to_id, status, message, created_at) VALUES (?,?,?,'pending',?,?)"
  ).run(id, req.user.id, target.id, message, now());
  const notification = notify(target.id, {
    type: 'friend_request',
    title: `${req.user.display_name || req.user.username} sent you a friend request`,
    body: message,
    link: '/friends?tab=requests',
    actorId: req.user.id,
  });
  res.status(201).json({ ok: true, request: { id, status: 'pending' }, notification });
});

function acceptRequest(res, userId, requestId, actorId) {
  const request = db.prepare('SELECT * FROM friend_requests WHERE id = ?').get(requestId);
  if (!request) fail(404, 'That friend request no longer exists.');
  if (request.to_id !== userId) fail(403, 'You cannot accept a request that was not sent to you.');
  if (request.status !== 'pending') fail(409, 'That request has already been handled.');
  const [a, b] = pair(request.from_id, request.to_id);
  db.transaction(() => {
    db.prepare("UPDATE friend_requests SET status = 'accepted', responded_at = ? WHERE id = ?").run(now(), request.id);
    db.prepare('INSERT OR IGNORE INTO friendships (id, user_a, user_b, created_at) VALUES (?,?,?,?)').run(
      newId(),
      a,
      b,
      now()
    );
    db.prepare('DELETE FROM blocked_users WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)').run(
      request.from_id,
      request.to_id,
      request.to_id,
      request.from_id
    );
  });
  const actor = db.prepare('SELECT * FROM users WHERE id = ?').get(actorId);
  notify(request.from_id, {
    type: 'friend_accept',
    title: `${actor.display_name || actor.username} accepted your friend request`,
    body: 'You can now message each other and invite them to squads.',
    link: `/players/${actor.username}`,
    actorId,
  });
  return res.json({ ok: true, friends: true });
}

router.post('/requests/:id/accept', (req, res) => acceptRequest(res, req.user.id, req.params.id, req.user.id));

router.post('/requests/:id/decline', (req, res) => {
  const request = db.prepare('SELECT * FROM friend_requests WHERE id = ?').get(req.params.id);
  if (!request) fail(404, 'That friend request no longer exists.');
  if (request.to_id !== req.user.id) fail(403, 'You cannot decline a request that was not sent to you.');
  if (request.status !== 'pending') fail(409, 'That request has already been handled.');
  db.prepare("UPDATE friend_requests SET status = 'declined', responded_at = ? WHERE id = ?").run(now(), request.id);
  res.json({ ok: true });
});

router.delete('/requests/:id', (req, res) => {
  const request = db.prepare('SELECT * FROM friend_requests WHERE id = ?').get(req.params.id);
  if (!request) fail(404, 'That friend request no longer exists.');
  if (request.from_id !== req.user.id) fail(403, 'You can only cancel requests you sent.');
  if (request.status !== 'pending') fail(409, 'That request has already been handled.');
  db.prepare("UPDATE friend_requests SET status = 'cancelled', responded_at = ? WHERE id = ?").run(now(), request.id);
  res.json({ ok: true });
});

router.delete('/:userId', (req, res) => {
  const [a, b] = pair(req.user.id, req.params.userId);
  const result = db.prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?').run(a, b);
  if (!result.changes) fail(404, 'You are not friends with this player.');
  db.prepare(
    "UPDATE friend_requests SET status = 'cancelled' WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND status = 'pending'"
  ).run(req.user.id, req.params.userId, req.params.userId, req.user.id);
  res.json({ ok: true });
});

/* ------------------------------------------------------------------ *
 * Blocking
 * ------------------------------------------------------------------ */

router.post('/block/:userId', (req, res) => {
  const target = requireUserById(req.params.userId);
  if (target.id === req.user.id) fail(400, 'You cannot block yourself.');
  db.transaction(() => {
    db.prepare('INSERT OR IGNORE INTO blocked_users (blocker_id, blocked_id, created_at) VALUES (?,?,?)').run(
      req.user.id,
      target.id,
      now()
    );
    const [a, b] = pair(req.user.id, target.id);
    db.prepare('DELETE FROM friendships WHERE user_a = ? AND user_b = ?').run(a, b);
    db.prepare(
      "UPDATE friend_requests SET status = 'cancelled' WHERE ((from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?)) AND status = 'pending'"
    ).run(req.user.id, target.id, target.id, req.user.id);
  });
  res.json({ ok: true, blocked: true });
});

router.delete('/block/:userId', (req, res) => {
  const result = db
    .prepare('DELETE FROM blocked_users WHERE blocker_id = ? AND blocked_id = ?')
    .run(req.user.id, req.params.userId);
  if (!result.changes) fail(404, 'That player is not blocked.');
  res.json({ ok: true, blocked: false });
});

router.get('/relationship/:userId', (req, res) => {
  const target = requireUserById(req.params.userId);
  res.json({ relationship: relationship(req.user.id, target.id) });
});

export default router;
