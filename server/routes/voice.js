import express from 'express';
import { db, now } from '../db.js';
import { fail, rateLimit } from '../lib.js';
import { requireActive } from '../auth.js';
import { sendToUser } from '../realtime.js';

const router = express.Router();
router.use(requireActive);

/**
 * ICE configuration for the browser's RTCPeerConnection.
 *
 * STUN alone only works when both peers can reach each other directly. Behind
 * symmetric NAT or CGNAT (common on mobile networks) the media must be relayed,
 * which needs TURN. The TURN username/credential stay on the server and are
 * handed to signed-in clients at runtime so no secret is bundled into the
 * client build. When TURN is not configured the response says so explicitly
 * (turnConfigured: false) instead of implying calls work everywhere.
 */
router.get('/ice', (req, res) => {
  const stunUrls = String(
    process.env.STUN_URLS || 'stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302'
  )
    .split(',')
    .map((url) => url.trim())
    .filter(Boolean);

  const turnUrl = String(process.env.TURN_URL || '').trim();
  const username = String(process.env.TURN_USERNAME || '').trim();
  const credential = String(process.env.TURN_CREDENTIAL || '').trim();
  const turnConfigured = Boolean(turnUrl && username && credential);

  const iceServers = [{ urls: stunUrls.length ? stunUrls : ['stun:stun.l.google.com:19302'] }];
  if (turnConfigured) {
    iceServers.push({
      urls: turnUrl
        .split(',')
        .map((url) => url.trim())
        .filter(Boolean),
      username,
      credential,
    });
  }

  res.json({ iceServers, turnConfigured });
});

/**
 * Voice rooms are peer-to-peer WebRTC. This router never carries audio: it
 * validates room membership, tracks who is present, and relays SDP/ICE
 * signalling between participants over the authenticated WebSocket channel.
 */

const ROOM_RE = /^(squad|community):[A-Za-z0-9_-]{1,64}$/;

function parseRoom(roomKey) {
  if (!ROOM_RE.test(String(roomKey || ''))) fail(400, 'Unknown voice room.');
  const [kind, id] = roomKey.split(':');
  return { kind, id };
}

function assertAccess(roomKey, user) {
  const { kind, id } = parseRoom(roomKey);
  if (kind === 'squad') {
    const squad = db.prepare('SELECT * FROM squads WHERE id = ?').get(id);
    if (!squad) fail(404, 'Squad not found.');
    const member = db.prepare('SELECT * FROM squad_members WHERE squad_id = ? AND user_id = ?').get(id, user.id);
    if (!member) fail(403, 'Join the squad before using its voice room.');
    return { name: squad.name, kind };
  }
  const community = db.prepare('SELECT * FROM communities WHERE id = ?').get(id);
  if (!community) fail(404, 'Community not found.');
  const member = db.prepare('SELECT * FROM community_members WHERE community_id = ? AND user_id = ?').get(id, user.id);
  if (!member) fail(403, 'Join the community before using its voice room.');
  return { name: community.name, kind };
}

function participants(roomKey) {
  return db
    .prepare(
      `SELECT vp.*, u.username, u.display_name, u.avatar_url FROM voice_participants vp
       JOIN users u ON u.id = vp.user_id WHERE vp.room_key = ? ORDER BY vp.joined_at ASC`
    )
    .all(roomKey)
    .map((row) => ({
      id: row.user_id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      muted: !!row.muted,
      deafened: !!row.deafened,
      speaking: !!row.speaking,
      joinedAt: row.joined_at,
    }));
}

function broadcastRoom(roomKey, payload, exceptUserId = null) {
  for (const row of db.prepare('SELECT user_id FROM voice_participants WHERE room_key = ?').all(roomKey)) {
    if (row.user_id === exceptUserId) continue;
    sendToUser(row.user_id, payload);
  }
}

router.get('/:roomKey', (req, res) => {
  assertAccess(req.params.roomKey, req.user);
  res.json({ roomKey: req.params.roomKey, participants: participants(req.params.roomKey) });
});

router.post('/:roomKey/join', rateLimit({ windowMs: 10_000, max: 20 }), (req, res) => {
  const roomKey = req.params.roomKey;
  const info = assertAccess(roomKey, req.user);
  const existing = db.prepare('SELECT 1 FROM voice_participants WHERE room_key = ? AND user_id = ?').get(roomKey, req.user.id);
  if (!existing) {
    db.prepare(
      'INSERT INTO voice_participants (room_key, user_id, muted, deafened, speaking, joined_at) VALUES (?,?,?,?,0,?)'
    ).run(roomKey, req.user.id, req.body?.muted ? 1 : 0, req.body?.deafened ? 1 : 0, now());
  }
  const others = participants(roomKey).filter((p) => p.id !== req.user.id);
  broadcastRoom(roomKey, {
    type: 'voice:join',
    roomKey,
    participant: {
      id: req.user.id,
      username: req.user.username,
      displayName: req.user.display_name || req.user.username,
      avatarUrl: req.user.avatar_url,
      muted: !!req.body?.muted,
      deafened: !!req.body?.deafened,
      speaking: false,
    },
  });
  res.json({ roomKey, roomName: info.name, participants: participants(roomKey), peers: others.map((p) => p.id) });
});

router.post('/:roomKey/leave', (req, res) => {
  const roomKey = req.params.roomKey;
  parseRoom(roomKey);
  db.prepare('DELETE FROM voice_participants WHERE room_key = ? AND user_id = ?').run(roomKey, req.user.id);
  broadcastRoom(roomKey, { type: 'voice:leave', roomKey, userId: req.user.id });
  res.json({ ok: true, participants: participants(roomKey) });
});

router.patch('/:roomKey/state', (req, res) => {
  const roomKey = req.params.roomKey;
  parseRoom(roomKey);
  const row = db.prepare('SELECT * FROM voice_participants WHERE room_key = ? AND user_id = ?').get(roomKey, req.user.id);
  if (!row) fail(409, 'You are not in this voice room.');
  const muted = req.body?.muted === undefined ? row.muted : req.body.muted ? 1 : 0;
  const deafened = req.body?.deafened === undefined ? row.deafened : req.body.deafened ? 1 : 0;
  const speaking = req.body?.speaking === undefined ? row.speaking : req.body.speaking ? 1 : 0;
  db.prepare('UPDATE voice_participants SET muted = ?, deafened = ?, speaking = ? WHERE room_key = ? AND user_id = ?').run(
    muted,
    deafened,
    speaking,
    roomKey,
    req.user.id
  );
  broadcastRoom(
    roomKey,
    { type: 'voice:state', roomKey, userId: req.user.id, muted: !!muted, deafened: !!deafened, speaking: !!speaking },
    req.user.id
  );
  res.json({ ok: true });
});

router.post('/:roomKey/signal', rateLimit({ windowMs: 10_000, max: 200 }), (req, res) => {
  const roomKey = req.params.roomKey;
  parseRoom(roomKey);
  const to = String(req.body?.to || '');
  if (!to) fail(400, 'Missing signal target.');
  if (to === req.user.id) fail(400, 'You cannot signal yourself.');
  const target = db.prepare('SELECT 1 FROM voice_participants WHERE room_key = ? AND user_id = ?').get(roomKey, to);
  if (!target) fail(404, 'That participant is no longer in the voice room.');
  const me = db.prepare('SELECT 1 FROM voice_participants WHERE room_key = ? AND user_id = ?').get(roomKey, req.user.id);
  if (!me) fail(409, 'Join the voice room first.');
  sendToUser(to, {
    type: 'voice:signal',
    roomKey,
    from: req.user.id,
    fromName: req.user.display_name || req.user.username,
    data: req.body?.data ?? null,
  });
  res.json({ ok: true });
});

export default router;
