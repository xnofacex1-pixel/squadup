import { WebSocketServer } from 'ws';
import { db, now } from './db.js';
import { parseJson } from './lib.js';

/** userId -> Set<ws> */
const clients = new Map();
/** roomKey -> Map<userId, {muted, deafened, speaking}> */
const rooms = new Map();
let wss = null;

export function isOnline(userId) {
  const set = clients.get(userId);
  return !!set && set.size > 0;
}

export function onlineUserIds() {
  return [...clients.keys()];
}

function send(ws, payload) {
  if (ws.readyState === 1) {
    try {
      ws.send(JSON.stringify(payload));
    } catch {
      /* ignore broken socket */
    }
  }
}

export function sendToUser(userId, payload) {
  const set = clients.get(userId);
  if (!set) return;
  for (const ws of set) send(ws, payload);
}

export function broadcast(payload, { exclude = null } = {}) {
  for (const [userId, set] of clients) {
    if (userId === exclude) continue;
    for (const ws of set) send(ws, payload);
  }
}

export function broadcastPresence(userId, online) {
  const friendRows = db
    .prepare('SELECT user_a, user_b FROM friendships WHERE user_a = ? OR user_b = ?')
    .all(userId, userId);
  const audience = new Set(friendRows.map((r) => (r.user_a === userId ? r.user_b : r.user_a)));
  const payload = { type: 'presence', payload: { userId, online } };
  for (const friend of audience) sendToUser(friend, payload);
}

export function roomKeyFor(scope, id) {
  return `${scope}:${id}`;
}

export function roomParticipants(roomKey) {
  const map = rooms.get(roomKey);
  if (!map) return [];
  return [...map.entries()].map(([userId, state]) => ({ userId, ...state }));
}

function broadcastRoom(roomKey) {
  const participants = roomParticipants(roomKey);
  const map = rooms.get(roomKey);
  if (!map) return;
  for (const userId of map.keys()) sendToUser(userId, { type: 'voice:participants', payload: { roomKey, participants } });
}

export function removeUserFromRooms(userId) {
  for (const [roomKey, map] of rooms) {
    if (map.delete(userId)) {
      db.prepare('DELETE FROM voice_participants WHERE room_key = ? AND user_id = ?').run(roomKey, userId);
      broadcastRoom(roomKey);
    }
  }
}

function parseCookies(header = '') {
  const out = {};
  header.split(';').forEach((part) => {
    const idx = part.indexOf('=');
    if (idx === -1) return;
    const key = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (key) out[key] = decodeURIComponent(value);
  });
  return out;
}

export function initRealtime(server, { getUserFromToken }) {
  wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws, req) => {
    const cookies = parseCookies(req.headers.cookie || '');
    const token = cookies.sq_session;
    const user = token ? getUserFromToken(token) : null;
    if (!user || user.state !== 'active') {
      send(ws, { type: 'error', payload: { message: 'Not authenticated' } });
      ws.close();
      return;
    }

    ws.userId = user.id;
    if (!clients.has(user.id)) clients.set(user.id, new Set());
    clients.get(user.id).add(ws);
    db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
    send(ws, { type: 'ready', payload: { userId: user.id } });
    if (clients.get(user.id).size === 1) broadcastPresence(user.id, true);

    ws.on('message', (raw) => {
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const type = msg?.type;
      const payload = msg?.payload || {};

      if (type === 'ping') {
        send(ws, { type: 'pong', payload: { at: Date.now() } });
        db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
        return;
      }

      if (type === 'typing') {
        const conversationId = String(payload.conversationId || '');
        const members = db
          .prepare('SELECT user_id FROM conversation_members WHERE conversation_id = ?')
          .all(conversationId);
        for (const m of members) {
          if (m.user_id !== user.id) {
            sendToUser(m.user_id, { type: 'typing', payload: { conversationId, userId: user.id, name: user.display_name || user.username } });
          }
        }
        return;
      }

      if (type === 'voice:join') {
        const roomKey = String(payload.roomKey || '');
        if (!roomKey.includes(':')) return;
        const [scope, id] = roomKey.split(':');
        const allowed =
          scope === 'squad'
            ? !!db.prepare('SELECT 1 FROM squad_members WHERE squad_id = ? AND user_id = ?').get(id, user.id)
            : scope === 'community'
              ? !!db.prepare('SELECT 1 FROM community_members WHERE community_id = ? AND user_id = ?').get(id, user.id)
              : false;
        if (!allowed) {
          send(ws, { type: 'voice:error', payload: { message: 'You are not a member of this voice room.' } });
          return;
        }
        if (!rooms.has(roomKey)) rooms.set(roomKey, new Map());
        const existing = rooms.get(roomKey);
        const peers = [...existing.keys()];
        existing.set(user.id, { muted: false, deafened: false, speaking: false });
        db.prepare(
          'INSERT OR REPLACE INTO voice_participants (room_key, user_id, muted, deafened, speaking, joined_at) VALUES (?,?,?,?,?,?)'
        ).run(roomKey, user.id, 0, 0, 0, now());
        send(ws, { type: 'voice:joined', payload: { roomKey, peers } });
        for (const peerId of peers) {
          sendToUser(peerId, { type: 'voice:peer-joined', payload: { roomKey, userId: user.id } });
        }
        broadcastRoom(roomKey);
        return;
      }

      if (type === 'voice:leave') {
        const roomKey = String(payload.roomKey || '');
        const map = rooms.get(roomKey);
        if (map && map.delete(user.id)) {
          db.prepare('DELETE FROM voice_participants WHERE room_key = ? AND user_id = ?').run(roomKey, user.id);
          for (const peerId of map.keys()) {
            sendToUser(peerId, { type: 'voice:peer-left', payload: { roomKey, userId: user.id } });
          }
          broadcastRoom(roomKey);
        }
        return;
      }

      if (type === 'voice:signal') {
        const target = String(payload.to || '');
        if (!target) return;
        sendToUser(target, {
          type: 'voice:signal',
          payload: { from: user.id, roomKey: payload.roomKey, data: payload.data },
        });
        return;
      }

      if (type === 'call:signal') {
        // Only relay between two participants who are actually joined to the same live call.
        const callId = String(payload.callId || '');
        const target = String(payload.to || '');
        if (!callId || !target) return;
        const members = db
          .prepare("SELECT user_id FROM call_members WHERE call_id = ? AND status = 'joined'")
          .all(callId)
          .map((r) => r.user_id);
        if (!members.includes(user.id) || !members.includes(target)) return;
        sendToUser(target, {
          type: 'call:signal',
          payload: { from: user.id, callId, data: payload.data },
        });
        return;
      }

      if (type === 'voice:state') {
        const roomKey = String(payload.roomKey || '');
        const map = rooms.get(roomKey);
        if (!map || !map.has(user.id)) return;
        const state = map.get(user.id);
        state.muted = !!payload.muted;
        state.deafened = !!payload.deafened;
        state.speaking = !!payload.speaking;
        db.prepare('UPDATE voice_participants SET muted = ?, deafened = ?, speaking = ? WHERE room_key = ? AND user_id = ?').run(
          state.muted ? 1 : 0,
          state.deafened ? 1 : 0,
          state.speaking ? 1 : 0,
          roomKey,
          user.id
        );
        const participants = roomParticipants(roomKey);
        for (const peerId of map.keys()) {
          sendToUser(peerId, { type: 'voice:participants', payload: { roomKey, participants } });
        }
      }
    });

    ws.on('close', () => {
      const set = clients.get(user.id);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          clients.delete(user.id);
          db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
          broadcastPresence(user.id, false);
          removeUserFromRooms(user.id);
        }
      }
    });

    ws.on('error', () => {
      /* ignore */
    });
  });

  const heartbeat = setInterval(() => {
    if (!wss) return;
    for (const ws of wss.clients) {
      if (ws.readyState === 1) ws.ping();
    }
  }, 30_000);
  heartbeat.unref?.();
  return wss;
}

export const realtime = { clients, rooms, sendToUser, broadcast, isOnline, roomKeyFor, roomParticipants };
export { parseJson };
