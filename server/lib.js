import { db, now, newId } from './db.js';
import { isOnline } from './realtime.js';
import { hasPermission, PERMISSIONS } from './roles.js';

export { now, newId };

export const REGIONS = [
  { value: 'na-east', label: 'North America — East' },
  { value: 'na-west', label: 'North America — West' },
  { value: 'sa', label: 'South America' },
  { value: 'eu-west', label: 'Europe — West' },
  { value: 'eu-east', label: 'Europe — East' },
  { value: 'mena', label: 'Middle East & North Africa' },
  { value: 'africa', label: 'Africa' },
  { value: 'apac', label: 'Asia Pacific' },
  { value: 'oceania', label: 'Oceania' },
];

export const PLATFORMS = [
  { value: 'pc', label: 'PC' },
  { value: 'playstation', label: 'PlayStation' },
  { value: 'xbox', label: 'Xbox' },
  { value: 'switch', label: 'Nintendo Switch' },
  { value: 'mobile', label: 'Mobile' },
  { value: 'vr', label: 'VR' },
];

export const EXPERIENCE_LEVELS = [
  { value: 'beginner', label: 'Beginner', hint: 'Just getting started' },
  { value: 'intermediate', label: 'Intermediate', hint: 'Comfortable with the basics' },
  { value: 'advanced', label: 'Advanced', hint: 'Competitive and consistent' },
  { value: 'competitive', label: 'Competitive', hint: 'Ranked / tournament play' },
  { value: 'veteran', label: 'Veteran', hint: 'Years of experience' },
];

export const VR_HEADSETS = [
  { value: 'quest-2', label: 'Meta Quest 2', kind: 'standalone' },
  { value: 'quest-3', label: 'Meta Quest 3', kind: 'standalone' },
  { value: 'quest-3s', label: 'Meta Quest 3S', kind: 'standalone' },
  { value: 'steamvr', label: 'SteamVR', kind: 'pcvr' },
  { value: 'valve-index', label: 'Valve Index', kind: 'pcvr' },
  { value: 'htc-vive', label: 'HTC Vive', kind: 'pcvr' },
  { value: 'psvr2', label: 'PlayStation VR2', kind: 'console' },
  { value: 'other', label: 'Other VR headset', kind: 'other' },
];

export const PLAY_STYLES = [
  { value: 'casual', label: 'Casual' },
  { value: 'competitive', label: 'Competitive' },
  { value: 'both', label: 'Casual & competitive' },
];

export const LANGUAGES = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Spanish' },
  { value: 'fr', label: 'French' },
  { value: 'de', label: 'German' },
  { value: 'pt', label: 'Portuguese' },
  { value: 'it', label: 'Italian' },
  { value: 'nl', label: 'Dutch' },
  { value: 'pl', label: 'Polish' },
  { value: 'ru', label: 'Russian' },
  { value: 'tr', label: 'Turkish' },
  { value: 'ar', label: 'Arabic' },
  { value: 'hi', label: 'Hindi' },
  { value: 'ja', label: 'Japanese' },
  { value: 'ko', label: 'Korean' },
  { value: 'zh', label: 'Chinese' },
  { value: 'sv', label: 'Swedish' },
  { value: 'other', label: 'Other' },
];

export const AVAILABILITY_SLOTS = [
  { value: 'weekday-morning', label: 'Weekday mornings' },
  { value: 'weekday-afternoon', label: 'Weekday afternoons' },
  { value: 'weekday-evening', label: 'Weekday evenings' },
  { value: 'weekday-late', label: 'Weekday late nights' },
  { value: 'weekend-morning', label: 'Weekend mornings' },
  { value: 'weekend-afternoon', label: 'Weekend afternoons' },
  { value: 'weekend-evening', label: 'Weekend evenings' },
  { value: 'weekend-late', label: 'Weekend late nights' },
];

export const labelOf = (list, value) => (list || []).find((item) => item.value === value)?.label || null;

export const REPORT_CATEGORIES = [
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'hate', label: 'Hate speech' },
  { value: 'spam', label: 'Spam or scam' },
  { value: 'cheating', label: 'Cheating or exploits' },
  { value: 'nsfw', label: 'Inappropriate content' },
  { value: 'impersonation', label: 'Impersonation' },
  { value: 'other', label: 'Something else' },
];

export const SQUAD_ROLES = ['owner', 'moderator', 'member'];
export const COMMUNITY_ROLES = ['owner', 'administrator', 'moderator', 'member'];

export const regionLabel = (value) => REGIONS.find((r) => r.value === value)?.label || value || '';
export const platformLabel = (value) => PLATFORMS.find((p) => p.value === value)?.label || value || '';

export const parseJson = (value, fallback = null) => {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};

export const bool = (value) => value === 1 || value === true || value === '1' || value === 'true';

export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const fail = (status, message, extra) => {
  throw new HttpError(status, message, extra);
};

export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
export const USERNAME_RE = /^[a-zA-Z0-9_.]{3,20}$/;

export function validateEmail(email) {
  const value = String(email || '').trim().toLowerCase();
  if (!EMAIL_RE.test(value) || value.length > 190) fail(400, 'Enter a valid email address.');
  return value;
}

export function validatePassword(password) {
  const value = String(password || '');
  if (value.length < 8) fail(400, 'Password must be at least 8 characters long.');
  if (value.length > 200) fail(400, 'Password must be 200 characters or fewer.');
  if (!/[a-zA-Z]/.test(value) || !/[0-9]/.test(value))
    fail(400, 'Password must include at least one letter and one number.');
  return value;
}

export function validateUsername(username) {
  const value = String(username || '').trim();
  if (!USERNAME_RE.test(value))
    fail(400, 'Username must be 3-20 characters using letters, numbers, underscores or dots.');
  return value;
}

export function cleanText(value, { max = 2000, field = 'Text' } = {}) {
  const text = String(value ?? '').replace(/\u0000/g, '').trim();
  if (text.length > max) fail(400, `${field} must be ${max} characters or fewer.`);
  return text;
}

export function requireText(value, { max = 2000, field = 'Text', min = 1 } = {}) {
  const text = cleanText(value, { max, field });
  if (text.length < min) fail(400, `${field} is required.`);
  return text;
}

export const oneOf = (value, allowed, field, fallback = null) => {
  if (value === undefined || value === null || value === '') return fallback;
  if (!allowed.includes(value)) fail(400, `Invalid ${field}.`);
  return value;
};

export const clampInt = (value, min, max, fallback) => {
  const num = Number.parseInt(value, 10);
  if (Number.isNaN(num)) return fallback;
  return Math.min(max, Math.max(min, num));
};

export const pageParams = (query, defaultLimit = 20) => {
  const page = clampInt(query.page, 1, 10000, 1);
  const limit = clampInt(query.limit, 1, 50, defaultLimit);
  return { page, limit, offset: (page - 1) * limit };
};

export const paged = (items, total, page, limit) => ({
  items,
  total,
  page,
  limit,
  hasMore: page * limit < total,
});

/* ------------------------------------------------------------------ *
 * Presence + relationships
 * ------------------------------------------------------------------ */

export const presenceOf = (user) => {
  if (!user) return 'offline';
  if (user.state !== 'active') return 'offline';
  const manual = String(user.status || '').toLowerCase();
  if (manual === 'invisible' || manual === 'offline') return 'offline';
  if (manual === 'away' || manual === 'dnd') return manual;
  return isOnline(user.id) ? 'online' : 'offline';
};

export function friendIdsOf(userId) {
  const rows = db
    .prepare('SELECT user_a, user_b FROM friendships WHERE user_a = ? OR user_b = ?')
    .all(userId, userId);
  return rows.map((r) => (r.user_a === userId ? r.user_b : r.user_a));
}

export function areFriends(a, b) {
  if (!a || !b) return false;
  const [x, y] = [a, b].sort();
  return !!db.prepare('SELECT 1 FROM friendships WHERE user_a = ? AND user_b = ?').get(x, y);
}

export function blockedEither(a, b) {
  if (!a || !b) return false;
  return !!db
    .prepare(
      'SELECT 1 FROM blocked_users WHERE (blocker_id = ? AND blocked_id = ?) OR (blocker_id = ? AND blocked_id = ?)'
    )
    .get(a, b, b, a);
}

export function isBlockedBy(blockerId, blockedId) {
  return !!db
    .prepare('SELECT 1 FROM blocked_users WHERE blocker_id = ? AND blocked_id = ?')
    .get(blockerId, blockedId);
}

export function relationship(viewerId, targetId) {
  if (!viewerId || !targetId || viewerId === targetId) {
    return { isSelf: viewerId === targetId, friend: false, incoming: null, outgoing: null, blocked: false, blockedBy: false };
  }
  const friend = areFriends(viewerId, targetId);
  const incoming = db
    .prepare("SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'")
    .get(targetId, viewerId);
  const outgoing = db
    .prepare("SELECT * FROM friend_requests WHERE from_id = ? AND to_id = ? AND status = 'pending'")
    .get(viewerId, targetId);
  return {
    isSelf: false,
    friend,
    incoming: incoming || null,
    outgoing: outgoing || null,
    blocked: isBlockedBy(viewerId, targetId),
    blockedBy: isBlockedBy(targetId, viewerId),
  };
}

export function countFriends(userId) {
  return db
    .prepare('SELECT COUNT(*) AS c FROM friendships WHERE user_a = ? OR user_b = ?')
    .get(userId, userId).c;
}

/* ------------------------------------------------------------------ *
 * User shaping
 * ------------------------------------------------------------------ */

export function gamesForUsers(userIds) {
  if (!userIds.length) return new Map();
  const placeholders = userIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT ug.user_id, ug.is_favorite, g.id, g.slug, g.name, g.accent, g.genre, g.icon
       FROM user_games ug JOIN games g ON g.id = ug.game_id
       WHERE ug.user_id IN (${placeholders})
       ORDER BY ug.is_favorite DESC, g.sort ASC`
    )
    .all(userIds);
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.user_id)) map.set(row.user_id, []);
    map.get(row.user_id).push({
      id: row.id,
      slug: row.slug,
      name: row.name,
      accent: row.accent,
      genre: row.genre,
      icon: row.icon,
      favorite: bool(row.is_favorite),
    });
  }
  return map;
}

export function userDTO(row, viewerId = null, { games = null } = {}) {
  if (!row) return null;
  const self = viewerId === row.id;
  const admin = viewerId ? isAdmin(viewerId) : false;
  const rel = relationship(viewerId, row.id);
  const privacyBlocksOthers = !self && row.profile_visibility === 'private' && !rel.friend && !admin;
  const list = games || gamesForUsers([row.id]).get(row.id) || [];
  const showOnline = self || bool(row.show_online);
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    avatarUrl: row.avatar_url,
    bio: privacyBlocksOthers ? null : row.bio,
    region: self || bool(row.show_region) ? row.region : null,
    regionLabel: self || bool(row.show_region) ? regionLabel(row.region) : null,
    experience: row.experience,
    platform: row.platform,
    platformLabel: platformLabel(row.platform),
    status: showOnline ? presenceOf(row) : 'offline',
    customStatus: self || bool(row.show_online) ? row.custom_status || null : null,
    bannerUrl: row.banner_url || null,
    lastSeen: showOnline ? row.last_seen : null,
    createdAt: row.created_at,
    email: self || admin ? row.email : undefined,
    role: self || admin ? row.role : undefined,
    staff: staffPublicInfo(row),
    state: self || admin ? row.state : undefined,
    emailVerified: self ? bool(row.email_verified) : undefined,
    onboardingComplete: self ? bool(row.onboarding_complete) : undefined,
    privacy: self
      ? {
          profileVisibility: row.profile_visibility,
          friendPolicy: row.friend_policy,
          messagePolicy: row.message_policy,
          showOnline: bool(row.show_online),
          showGames: bool(row.show_games),
          showRegion: bool(row.show_region),
          showSocials: bool(row.show_socials),
          showSteam: bool(row.show_steam),
          showVr: bool(row.show_vr),
          showAvailability: bool(row.show_availability),
        }
      : undefined,
    socials: self || bool(row.show_socials) ? parseJson(row.socials, {}) : undefined,
    gamingIds: self || bool(row.show_socials) ? parseJson(row.gaming_ids, {}) : undefined,
    steamUsername: self || bool(row.show_steam) ? row.steam_username || null : null,
    steamUrl: self || bool(row.show_steam) ? row.steam_url || null : null,
    vrHeadset: self || bool(row.show_vr) ? row.vr_headset || null : null,
    vrHeadsetLabel: self || bool(row.show_vr) ? labelOf(VR_HEADSETS, row.vr_headset) : null,
    consoleIds: self || bool(row.show_socials) ? parseJson(row.console_ids, {}) : undefined,
    availability: self || bool(row.show_availability) ? parseJson(row.availability, []) : [],
    availabilityLabels: (self || bool(row.show_availability)
      ? parseJson(row.availability, [])
      : []
    ).map((slot) => labelOf(AVAILABILITY_SLOTS, slot)).filter(Boolean),
    playStyle: row.play_style || null,
    playStyleLabel: labelOf(PLAY_STYLES, row.play_style),
    language: row.language || null,
    languageLabel: labelOf(LANGUAGES, row.language),
    timezone: row.timezone || null,
    skillLevel: row.skill_level || row.experience || null,
    games: self || bool(row.show_games) ? list : [],
    favoriteGame: (self || bool(row.show_games) ? list.find((g) => g.favorite) : null) || null,
    counts: {
      friends: countFriends(row.id),
      squads: db.prepare('SELECT COUNT(*) AS c FROM squad_members WHERE user_id = ?').get(row.id).c,
      communities: db.prepare('SELECT COUNT(*) AS c FROM community_members WHERE user_id = ?').get(row.id).c,
    },
    relationship: {
      ...rel,
      incoming: rel.incoming ? { id: rel.incoming.id } : null,
      outgoing: rel.outgoing ? { id: rel.outgoing.id } : null,
    },
    profileRestricted: privacyBlocksOthers,
  };
}

export function isAdmin(userId) {
  return hasPermission(userId, PERMISSIONS.adminAccess);
}

export function getUserById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(id);
}

export function getUserByUsername(username) {
  return db
    .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE AND deleted_at IS NULL')
    .get(String(username || ''));
}

export function requireUserById(id, status = 404) {
  const row = getUserById(id);
  if (!row) fail(status, 'User not found.');
  return row;
}

/* ------------------------------------------------------------------ *
 * Notifications
 * ------------------------------------------------------------------ */

const PREF_COLUMN = {
  friend_request: 'notify_friend_requests',
  friend_accept: 'notify_friend_requests',
  message: 'notify_messages',
  squad_invite: 'notify_squads',
  squad_announcement: 'notify_announcements',
  community_invite: 'notify_communities',
  community_announcement: 'notify_announcements',
  moderation: 'notify_moderation',
  security: 'notify_security',
  system: null,
};

export function notify(userId, { type, title, body = null, link = null, actorId = null, force = false }) {
  if (!userId) return null;
  if (!force) {
    const prefs = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(userId);
    const column = PREF_COLUMN[type];
    if (prefs && column && prefs[column] === 0) return null;
    const target = db.prepare('SELECT state FROM users WHERE id = ?').get(userId);
    if (!target || target.state === 'banned') return null;
  }
  const id = newId();
  db.prepare(
    'INSERT INTO notifications (id, user_id, actor_id, type, title, body, link, read, created_at) VALUES (?,?,?,?,?,?,?,0,?)'
  ).run(id, userId, actorId, type, title, body, link, now());
  const unread = db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0').get(userId).c;
  return { id, userId, type, title, body, link, unread };
}

export function audit(actorId, action, targetType = null, targetId = null, meta = null) {
  db.prepare(
    'INSERT INTO audit_log (id, actor_id, action, target_type, target_id, meta, created_at) VALUES (?,?,?,?,?,?,?)'
  ).run(newId(), actorId, action, targetType, targetId, meta ? JSON.stringify(meta) : null, now());
}

export function notifyAdmins({ type = 'moderation', title, body = null, link = null, actorId = null }) {
  const admins = db
    .prepare("SELECT id FROM users WHERE state = 'active' AND role IS NOT NULL AND role != 'user'")
    .all();
  for (const admin of admins) notify(admin.id, { type, title, body, link, actorId, force: true });
}

/* ------------------------------------------------------------------ *
 * Rate limiting (in-memory, per process)
 * ------------------------------------------------------------------ */

const buckets = new Map();

export function rateLimit({ windowMs = 60_000, max = 30, key = null } = {}) {
  return (req, res, next) => {
    const identity = key ? key(req) : req.user?.id || req.ip;
    const bucketKey = `${req.method}:${req.baseUrl}${req.path}:${identity}`;
    const stamp = Date.now();
    const entry = buckets.get(bucketKey) || { count: 0, reset: stamp + windowMs };
    if (stamp > entry.reset) {
      entry.count = 0;
      entry.reset = stamp + windowMs;
    }
    entry.count += 1;
    buckets.set(bucketKey, entry);
    if (entry.count > max) {
      res.set('Retry-After', String(Math.ceil((entry.reset - stamp) / 1000)));
      return res.status(429).json({ error: 'Too many requests. Please slow down and try again shortly.' });
    }
    if (buckets.size > 5000) {
      for (const [k, v] of buckets) if (v.reset < stamp) buckets.delete(k);
    }
    return next();
  };
}

export function firstOrNull(rows) {
  return rows && rows.length ? rows[0] : null;
}

export function jsonList(value, fallback = []) {
  const parsed = parseJson(value, fallback);
  return Array.isArray(parsed) ? parsed : fallback;
}

/* ------------------------------------------------------------------ *
 * Staff badges shown on public profiles
 * ------------------------------------------------------------------ */

const STAFF_LABELS = {
  owner: { label: 'Owner', color: '#f5b942' },
  'co-owner': { label: 'Co-Owner', color: '#f97316' },
  'head-admin': { label: 'Head Admin', color: '#ef4444' },
  administrator: { label: 'Administrator', color: '#f43f5e' },
  'head-moderator': { label: 'Head Moderator', color: '#a855f7' },
  moderator: { label: 'Moderator', color: '#8b5cf6' },
  support: { label: 'Support Staff', color: '#22d3ee' },
  developer: { label: 'Developer', color: '#34d399' },
  helper: { label: 'Helper', color: '#60a5fa' },
};

export function staffPublicInfo(user) {
  if (!user || !user.role || user.role === 'user') return null;
  const builtin = STAFF_LABELS[user.role];
  let label = builtin?.label || null;
  let color = builtin?.color || null;
  if (!label) {
    try {
      const row = db.prepare('SELECT label, color FROM staff_roles_custom WHERE key = ?').get(user.role);
      if (row) {
        label = row.label;
        color = row.color;
      }
    } catch {
      /* custom role table not present on very old databases */
    }
  }
  return {
    role: user.role,
    label: label || user.role,
    color,
    badge: user.staff_badge || null,
    since: user.staff_since || null,
  };
}
