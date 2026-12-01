import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import initSqlJs from 'sql.js';

export const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
const DB_FILE = path.join(DATA_DIR, 'squadup.db');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,
  username TEXT UNIQUE COLLATE NOCASE,
  display_name TEXT,
  avatar_url TEXT,
  bio TEXT,
  region TEXT,
  experience TEXT,
  platform TEXT,
  role TEXT NOT NULL DEFAULT 'user',
  state TEXT NOT NULL DEFAULT 'active',
  suspended_until INTEGER,
  onboarding_complete INTEGER NOT NULL DEFAULT 0,
  email_verified INTEGER NOT NULL DEFAULT 0,
  verify_token TEXT,
  reset_token TEXT,
  reset_expires INTEGER,
  profile_visibility TEXT NOT NULL DEFAULT 'public',
  friend_policy TEXT NOT NULL DEFAULT 'everyone',
  message_policy TEXT NOT NULL DEFAULT 'everyone',
  show_online INTEGER NOT NULL DEFAULT 1,
  show_games INTEGER NOT NULL DEFAULT 1,
  show_region INTEGER NOT NULL DEFAULT 1,
  show_socials INTEGER NOT NULL DEFAULT 1,
  socials TEXT,
  gaming_ids TEXT,
  theme TEXT NOT NULL DEFAULT 'dark',
  accent TEXT NOT NULL DEFAULT 'cyan',
  reduced_motion INTEGER NOT NULL DEFAULT 0,
  font_scale REAL NOT NULL DEFAULT 1,
  last_seen INTEGER,
  created_at INTEGER NOT NULL,
  deleted_at INTEGER
);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  notify_friend_requests INTEGER NOT NULL DEFAULT 1,
  notify_messages INTEGER NOT NULL DEFAULT 1,
  notify_squads INTEGER NOT NULL DEFAULT 1,
  notify_communities INTEGER NOT NULL DEFAULT 1,
  notify_announcements INTEGER NOT NULL DEFAULT 1,
  notify_moderation INTEGER NOT NULL DEFAULT 1,
  notify_security INTEGER NOT NULL DEFAULT 1,
  email_digest INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  genre TEXT,
  platforms TEXT,
  accent TEXT,
  icon TEXT,
  sort INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS user_games (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  game_id TEXT NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  is_favorite INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, game_id)
);

CREATE TABLE IF NOT EXISTS friend_requests (
  id TEXT PRIMARY KEY,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  message TEXT,
  created_at INTEGER NOT NULL,
  responded_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_friend_requests_pending ON friend_requests(from_id, to_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS idx_friend_requests_to ON friend_requests(to_id, status);
CREATE INDEX IF NOT EXISTS idx_friend_requests_from ON friend_requests(from_id, status);

CREATE TABLE IF NOT EXISTS friendships (
  id TEXT PRIMARY KEY,
  user_a TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  user_b TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  UNIQUE (user_a, user_b)
);

CREATE TABLE IF NOT EXISTS blocked_users (
  blocker_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id)
);

CREATE TABLE IF NOT EXISTS squads (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  image_url TEXT,
  description TEXT,
  game_id TEXT REFERENCES games(id),
  region TEXT,
  max_members INTEGER NOT NULL DEFAULT 20,
  visibility TEXT NOT NULL DEFAULT 'public',
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_squads_game ON squads(game_id);

CREATE TABLE IF NOT EXISTS squad_members (
  squad_id TEXT NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (squad_id, user_id)
);

CREATE TABLE IF NOT EXISTS squad_invitations (
  id TEXT PRIMARY KEY,
  squad_id TEXT NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  responded_at INTEGER
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_squad_invites_pending ON squad_invitations(squad_id, to_id) WHERE status = 'pending';

CREATE TABLE IF NOT EXISTS squad_announcements (
  id TEXT PRIMARY KEY,
  squad_id TEXT NOT NULL REFERENCES squads(id) ON DELETE CASCADE,
  author_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  type TEXT NOT NULL DEFAULT 'dm',
  name TEXT,
  icon_url TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at INTEGER NOT NULL,
  last_message_at INTEGER
);

CREATE TABLE IF NOT EXISTS conversation_members (
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  last_read_at INTEGER,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (conversation_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT,
  attachment_url TEXT,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_messages_conversation ON messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS communities (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  icon_url TEXT,
  banner_url TEXT,
  description TEXT,
  rules TEXT,
  visibility TEXT NOT NULL DEFAULT 'public',
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS community_members (
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'member',
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS community_channels (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  topic TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL REFERENCES community_channels(id) ON DELETE CASCADE,
  sender_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT,
  attachment_url TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_channel_messages ON channel_messages(channel_id, created_at);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  read INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at);

CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  target_user_id TEXT,
  category TEXT NOT NULL,
  explanation TEXT,
  snapshot TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  internal_notes TEXT,
  created_at INTEGER NOT NULL,
  resolved_by TEXT,
  resolved_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_reports_status ON reports(status, created_at);

CREATE TABLE IF NOT EXISTS moderation_actions (
  id TEXT PRIMARY KEY,
  actor_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  target_user_id TEXT,
  action TEXT NOT NULL,
  reason TEXT,
  report_id TEXT,
  meta TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  email TEXT,
  kind TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS support_replies (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_id TEXT,
  body TEXT NOT NULL,
  is_staff INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS voice_participants (
  room_key TEXT NOT NULL,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  muted INTEGER NOT NULL DEFAULT 0,
  deafened INTEGER NOT NULL DEFAULT 0,
  speaking INTEGER NOT NULL DEFAULT 0,
  joined_at INTEGER NOT NULL,
  PRIMARY KEY (room_key, user_id)
);

CREATE TABLE IF NOT EXISTS community_invitations (
  id TEXT PRIMARY KEY,
  community_id TEXT NOT NULL REFERENCES communities(id) ON DELETE CASCADE,
  from_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  responded_at INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  user_agent TEXT
);

CREATE TABLE IF NOT EXISTS audit_log (
  id TEXT PRIMARY KEY,
  actor_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT,
  target_id TEXT,
  meta TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  host_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL DEFAULT 'direct',
  title TEXT,
  video INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'ringing',
  created_at INTEGER NOT NULL,
  ended_at INTEGER
);

CREATE TABLE IF NOT EXISTS call_members (
  call_id TEXT NOT NULL REFERENCES calls(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'invited',
  joined_at INTEGER,
  left_at INTEGER,
  PRIMARY KEY (call_id, user_id)
);
`;

let SQL = null;
let conn = null;
let dirty = false;
let timer = null;
let closed = false;

export const now = () => Date.now();
export const newId = () => crypto.randomUUID();
export const slugify = (value) =>
  String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'squad';

const normalize = (value) => {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (value instanceof Date) return value.getTime();
  if (typeof value === 'object' && !(value instanceof Uint8Array)) return JSON.stringify(value);
  return value;
};

function bindParams(params) {
  const list = params.length === 1 && Array.isArray(params[0]) ? params[0] : params;
  return list.map(normalize);
}

function readRows(stmt) {
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  return rows;
}

class Statement {
  constructor(sql) {
    this.sql = sql;
  }

  all(...params) {
    const stmt = conn.prepare(this.sql);
    try {
      stmt.bind(bindParams(params));
      return readRows(stmt);
    } finally {
      stmt.free();
    }
  }

  get(...params) {
    return this.all(...params)[0];
  }

  run(...params) {
    const stmt = conn.prepare(this.sql);
    try {
      stmt.bind(bindParams(params));
      stmt.step();
    } finally {
      stmt.free();
    }
    const changes = conn.getRowsModified();
    const idRows = conn.exec('SELECT last_insert_rowid() AS id');
    const lastInsertRowid = idRows[0]?.values?.[0]?.[0] ?? 0;
    markDirty();
    return { changes, lastInsertRowid };
  }
}

function markDirty() {
  dirty = true;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, 15);
  if (typeof timer.unref === 'function') timer.unref();
}

export function flush() {
  if (!dirty || !conn || closed) return;
  dirty = false;
  try {
    const bytes = Buffer.from(conn.export());
    const tmp = `${DB_FILE}.tmp`;
    fs.writeFileSync(tmp, bytes);
    fs.renameSync(tmp, DB_FILE);
  } catch (err) {
    console.error('[db] failed to persist database', err.message);
  }
}

/**
 * Write a consistent snapshot of the live database into DATA_DIR/backups.
 *
 * sql.js keeps the whole database in memory, so conn.export() gives a snapshot
 * that matches the last committed transaction. Copying the .db file while a
 * flush is in progress could capture a half-written page, so this is used for
 * backups instead. Old snapshots are pruned; the newest is kept for restore.
 */
export function backupDatabase({ keep = 5, minIntervalMs = 60 * 60 * 1000, force = false } = {}) {
  try {
    if (!conn) return { created: false, reason: 'no_database' };
    const dir = path.join(DATA_DIR, 'backups');
    fs.mkdirSync(dir, { recursive: true });
    const existing = fs
      .readdirSync(dir)
      .filter((f) => /^squadup-[0-9T-]+\.db$/.test(f))
      .sort();
    const newest = existing[existing.length - 1];
    if (!force && newest) {
      const age = Date.now() - fs.statSync(path.join(dir, newest)).mtimeMs;
      if (age < minIntervalMs) return { created: false, reason: 'recent', file: newest };
    }
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = `squadup-${stamp}.db`;
    const target = path.join(dir, file);
    const tmp = `${target}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(conn.export()));
    fs.renameSync(tmp, target);
    const all = [...existing, file].sort();
    for (const old of all.slice(0, Math.max(0, all.length - keep))) {
      try {
        fs.unlinkSync(path.join(dir, old));
      } catch {
        /* a stale backup is not worth failing startup over */
      }
    }
    const sizeKb = Math.round(fs.statSync(target).size / 1024);
    console.log(`[db] backup written backups/${file} (${sizeKb} kB, keeping ${Math.min(all.length, keep)})`);
    return { created: true, file, path: target, sizeKb, kept: Math.min(all.length, keep) };
  } catch (err) {
    console.error('[db] backup failed', err.message);
    return { created: false, reason: 'error', error: err.message };
  }
}

export const db = {
  prepare: (sql) => new Statement(sql),
  exec: (sql) => {
    conn.exec(sql);
    markDirty();
  },
  get: (sql, params = []) => new Statement(sql).get(params),
  all: (sql, params = []) => new Statement(sql).all(params),
  run: (sql, params = []) => new Statement(sql).run(params),
  transaction(fn) {
    conn.exec('BEGIN');
    try {
      const result = fn();
      conn.exec('COMMIT');
      markDirty();
      return result;
    } catch (err) {
      try {
        conn.exec('ROLLBACK');
      } catch {
        /* ignore rollback failure */
      }
      throw err;
    }
  },
  persist: flush,
};

/**
 * Additive migrations. Every entry is applied only when the column is missing,
 * so existing accounts, messages and communities are preserved on upgrade.
 */
const MIGRATIONS = [
  ['users', 'steam_username', 'TEXT'],
  ['users', 'steam_url', 'TEXT'],
  ['users', 'vr_headset', 'TEXT'],
  ['users', 'console_ids', 'TEXT'],
  ['users', 'availability', 'TEXT'],
  ['users', 'play_style', 'TEXT'],
  ['users', 'language', 'TEXT'],
  ['users', 'timezone', 'TEXT'],
  ['users', 'skill_level', 'TEXT'],
  ['users', 'show_steam', 'INTEGER NOT NULL DEFAULT 1'],
  ['users', 'show_availability', 'INTEGER NOT NULL DEFAULT 1'],
  ['users', 'show_vr', 'INTEGER NOT NULL DEFAULT 1'],
  ['games', 'category', "TEXT NOT NULL DEFAULT 'pc'"],
  ['games', 'modes', 'TEXT'],
  ['games', 'vr_platforms', 'TEXT'],
  ['games', 'is_vr', 'INTEGER NOT NULL DEFAULT 0'],
  ['call_members', 'muted', 'INTEGER NOT NULL DEFAULT 0'],
  ['call_members', 'video', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'status', "TEXT NOT NULL DEFAULT 'online'"],
  ['users', 'custom_status', 'TEXT'],
  ['users', 'banner_url', 'TEXT'],
  ['users', 'twofa_secret', 'TEXT'],
  ['users', 'twofa_enabled', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'twofa_backup', 'TEXT'],
  ['users', 'staff_badge', 'TEXT'],
  ['users', 'staff_since', 'INTEGER'],
  ['messages', 'reply_to', 'TEXT'],
  ['messages', 'edited_at', 'INTEGER'],
  ['messages', 'pinned', 'INTEGER NOT NULL DEFAULT 0'],
  ['channel_messages', 'reply_to', 'TEXT'],
  ['channel_messages', 'edited_at', 'INTEGER'],
  ['channel_messages', 'pinned', 'INTEGER NOT NULL DEFAULT 0'],
  ['support_tickets', 'attachment_url', 'TEXT'],
  ['support_tickets', 'priority', "TEXT NOT NULL DEFAULT 'normal'"],
  ['support_tickets', 'assigned_to', 'TEXT'],
  ['support_tickets', 'closed_at', 'INTEGER'],
  ['sessions', 'ip', 'TEXT'],
  ['sessions', 'last_used', 'INTEGER'],
  ['communities', 'welcome_message', 'TEXT'],
  ['reports', 'assigned_to', 'TEXT'],
  ['reports', 'notes', 'TEXT'],
];

/**
 * Tables added after the original schema. Kept separate so existing databases
 * only gain new tables and never lose data.
 */
const EXTRA_SCHEMA = `
CREATE TABLE IF NOT EXISTS staff_roles_custom (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  perms TEXT NOT NULL,
  rank INTEGER NOT NULL DEFAULT 30,
  color TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS login_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS message_reactions (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS channel_reactions (
  message_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  emoji TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (message_id, user_id, emoji)
);

CREATE TABLE IF NOT EXISTS saved_messages (
  user_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, message_id)
);

CREATE TABLE IF NOT EXISTS squad_channels (
  id TEXT PRIMARY KEY,
  squad_id TEXT NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'text',
  topic TEXT,
  position INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS squad_channel_messages (
  id TEXT PRIMARY KEY,
  channel_id TEXT NOT NULL,
  sender_id TEXT NOT NULL,
  body TEXT,
  attachment_url TEXT,
  reply_to TEXT,
  pinned INTEGER NOT NULL DEFAULT 0,
  deleted INTEGER NOT NULL DEFAULT 0,
  edited_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS channel_reads (
  channel_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  last_read_at INTEGER NOT NULL,
  PRIMARY KEY (channel_id, user_id)
);

CREATE TABLE IF NOT EXISTS warnings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  moderator_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  severity TEXT NOT NULL DEFAULT 'warning',
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  acknowledged INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS appeals (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'suspension',
  subject TEXT,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  resolution TEXT,
  resolved_by TEXT,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER
);

CREATE TABLE IF NOT EXISTS moderation_notes (
  id TEXT PRIMARY KEY,
  subject_user_id TEXT NOT NULL,
  author_id TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  game_slug TEXT,
  host_id TEXT NOT NULL,
  squad_id TEXT,
  community_id TEXT,
  starts_at INTEGER NOT NULL,
  duration_min INTEGER NOT NULL DEFAULT 120,
  max_players INTEGER,
  visibility TEXT NOT NULL DEFAULT 'public',
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS event_attendees (
  event_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'going',
  created_at INTEGER NOT NULL,
  PRIMARY KEY (event_id, user_id)
);

CREATE TABLE IF NOT EXISTS game_suggestions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  platforms TEXT,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  reviewed_by TEXT
);

CREATE TABLE IF NOT EXISTS news_posts (
  id TEXT PRIMARY KEY,
  author_id TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  tag TEXT,
  published INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL
);
`;

function migrate() {
  for (const [table, column, def] of MIGRATIONS) {
    let cols = [];
    try {
      cols = db.prepare(`PRAGMA table_info(${table})`).all();
    } catch {
      continue;
    }
    if (!cols.some((c) => c.name === column)) {
      conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${def}`);
      dirty = true;
    }
  }
}

/**
 * Indexes for the queries that run on every page: conversation lists, channel
 * history, notification badges and membership lookups. Each entry is created
 * only when its table and every column exist, so a database from an older
 * release never fails to boot because of a missing column.
 */
const INDEX_CANDIDATES = [
  ['idx_messages_conversation', 'messages', ['conversation_id', 'created_at']],
  ['idx_messages_author', 'messages', ['user_id']],
  ['idx_channel_messages_channel', 'channel_messages', ['channel_id', 'created_at']],
  ['idx_notifications_user', 'notifications', ['user_id', 'created_at']],
  ['idx_notifications_unread', 'notifications', ['user_id', 'read']],
  ['idx_sessions_user', 'sessions', ['user_id']],
  ['idx_sessions_token', 'sessions', ['token']],
  ['idx_users_last_seen', 'users', ['last_seen']],
  ['idx_user_games_game', 'user_games', ['game_id']],
  ['idx_squad_members_user', 'squad_members', ['user_id']],
  ['idx_community_members_user', 'community_members', ['user_id']],
  ['idx_conversation_members_user', 'conversation_members', ['user_id']],
  ['idx_reports_status', 'reports', ['status', 'created_at']],
  ['idx_support_tickets_status', 'support_tickets', ['status', 'created_at']],
  ['idx_call_members_call', 'call_members', ['call_id']],
  ['idx_friendships_user_b', 'friendships', ['user_b']],
];

function tableColumns(table) {
  try {
    return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  } catch {
    return [];
  }
}

function ensureIndexes() {
  let created = 0;
  for (const [name, table, cols] of INDEX_CANDIDATES) {
    const present = tableColumns(table);
    if (!present.length) continue;
    if (!cols.every((c) => present.includes(c))) continue;
    try {
      conn.exec(`CREATE INDEX IF NOT EXISTS ${name} ON ${table}(${cols.join(', ')})`);
      created += 1;
    } catch {
      /* an index is an optimisation; it must never block startup */
    }
  }
  return created;
}

export async function initDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  SQL = await initSqlJs();
  conn = fs.existsSync(DB_FILE) ? new SQL.Database(fs.readFileSync(DB_FILE)) : new SQL.Database();
  conn.exec('PRAGMA foreign_keys = ON;');
  conn.exec(SCHEMA);
  conn.exec(EXTRA_SCHEMA);
  migrate();
  ensureIndexes();
  flush();
  const shutdown = () => {
    flush();
    closed = true;
  };
  process.on('exit', shutdown);
  process.on('SIGINT', () => {
    shutdown();
    process.exit(0);
  });
  process.on('SIGTERM', () => {
    shutdown();
    process.exit(0);
  });
  return db;
}

export default db;
