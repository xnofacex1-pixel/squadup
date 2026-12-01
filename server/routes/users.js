import express from 'express';
import { db, now } from '../db.js';
import {
  fail,
  cleanText,
  oneOf,
  pageParams,
  paged,
  bool,
  parseJson,
  userDTO,
  requireUserById,
  blockedEither,
  presenceOf,
  regionLabel,
  REGIONS,
  PLATFORMS,
  EXPERIENCE_LEVELS,
  VR_HEADSETS,
  PLAY_STYLES,
  LANGUAGES,
  AVAILABILITY_SLOTS,
} from '../lib.js';
import { requireActive } from '../auth.js';
import { uploadImage, publicUrl } from '../upload.js';
import {
  userCard,
  conversationsForUser,
  unreadNotificationCount,
  pendingRequestCount,
  pendingSquadInviteCount,
  unreadMessageCount,
  squadSummary,
  communitySummary,
  gamesForUser,
  setUserGames,
  blockedIdsOf,
} from '../query.js';
import { onlineUserIds } from '../realtime.js';

const router = express.Router();
const regionValues = REGIONS.map((r) => r.value);
const platformValues = PLATFORMS.map((p) => p.value);
const experienceValues = EXPERIENCE_LEVELS.map((e) => e.value);
const vrValues = VR_HEADSETS.map((h) => h.value);
const playStyleValues = PLAY_STYLES.map((s) => s.value);
const languageValues = LANGUAGES.map((l) => l.value);
const availabilityValues = AVAILABILITY_SLOTS.map((s) => s.value);

/* ------------------------------------------------------------------ *
 * Player discovery
 * ------------------------------------------------------------------ */

router.get('/', requireActive, (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 24);
  const q = String(req.query.q || '').trim();
  const game = String(req.query.game || '').trim();
  const platform = String(req.query.platform || '').trim();
  const region = String(req.query.region || '').trim();
  const experience = String(req.query.experience || '').trim();
  const status = String(req.query.status || '').trim();
  const sort = String(req.query.sort || 'recent');

  const clauses = [
    'u.deleted_at IS NULL',
    'u.onboarding_complete = 1',
    'u.username IS NOT NULL',
    "u.state = 'active'",
    'u.id <> ?',
  ];
  const params = [req.user.id];

  const blocked = [...blockedIdsOf(req.user.id)];
  if (blocked.length) {
    clauses.push(`u.id NOT IN (${blocked.map(() => '?').join(',')})`);
    params.push(...blocked);
  }
  if (q) {
    clauses.push('(u.username LIKE ? OR u.display_name LIKE ?)');
    params.push(`%${q}%`, `%${q}%`);
  }
  if (game) {
    clauses.push(
      'EXISTS (SELECT 1 FROM user_games ug JOIN games g ON g.id = ug.game_id WHERE ug.user_id = u.id AND g.slug = ?)'
    );
    params.push(game);
  }
  if (platform) {
    clauses.push('u.platform = ?');
    params.push(platform);
  }
  if (region) {
    clauses.push('u.region = ?');
    params.push(region);
  }
  if (experience) {
    clauses.push('u.experience = ?');
    params.push(experience);
  }
  const vrHeadset = String(req.query.vrHeadset || '').trim();
  if (vrHeadset) {
    clauses.push('u.vr_headset = ?');
    params.push(vrHeadset);
  }
  const language = String(req.query.language || '').trim();
  if (language) {
    clauses.push('u.language = ?');
    params.push(language);
  }
  const playStyle = String(req.query.playStyle || '').trim();
  if (playStyle === 'casual' || playStyle === 'competitive') {
    clauses.push("(u.play_style = ? OR u.play_style = 'both')");
    params.push(playStyle);
  } else if (playStyle === 'both') {
    clauses.push("u.play_style = 'both'");
  }
  const skill = String(req.query.skill || '').trim();
  if (skill) {
    clauses.push('COALESCE(u.skill_level, u.experience) = ?');
    params.push(skill);
  }
  const availability = String(req.query.availability || '').trim();
  if (availability) {
    clauses.push('u.availability LIKE ?');
    params.push(`%"${availability}"%`);
  }
  if (status === 'online') {
    const online = onlineUserIds().filter((id) => id !== req.user.id);
    if (!online.length) return res.json({ ...paged([], 0, page, limit) });
    clauses.push(`u.id IN (${online.map(() => '?').join(',')})`);
    params.push(...online);
  }

  const where = clauses.join(' AND ');
  const total = db.prepare(`SELECT COUNT(*) AS c FROM users u WHERE ${where}`).get(...params).c;
  const orderBy =
    sort === 'new'
      ? 'u.created_at DESC'
      : sort === 'name'
        ? 'u.username ASC'
        : 'u.last_seen DESC';

  let rows = db
    .prepare(`SELECT u.* FROM users u WHERE ${where} ORDER BY ${orderBy} LIMIT 200`)
    .all(...params);

  if (sort === 'online') {
    rows = rows.sort((a, b) => {
      const ao = presenceOf(a) === 'online' ? 0 : 1;
      const bo = presenceOf(b) === 'online' ? 0 : 1;
      if (ao !== bo) return ao - bo;
      return (b.last_seen || 0) - (a.last_seen || 0);
    });
  }
  const pageRows = rows.slice(offset, offset + limit);

  res.json(paged(pageRows.map((row) => userCard(row, req.user.id)), total, page, limit));
});

/* ------------------------------------------------------------------ *
 * Dashboard (must be before /:id)
 * ------------------------------------------------------------------ */

router.get('/me/dashboard', requireActive, (req, res) => {
  const me = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const friends = db
    .prepare(
      `SELECT u.* FROM friendships f JOIN users u ON u.id = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END
       WHERE (f.user_a = ? OR f.user_b = ?) AND u.deleted_at IS NULL`
    )
    .all(req.user.id, req.user.id, req.user.id);
  const friendCards = friends.map((f) => userCard(f, req.user.id));
  const online = friendCards.filter((f) => f.status === 'online');
  const offline = friendCards.filter((f) => f.status !== 'online');

  const pendingRequests = db
    .prepare(
      `SELECT fr.*, u.username, u.display_name, u.avatar_url, u.experience, u.region
       FROM friend_requests fr JOIN users u ON u.id = fr.from_id
       WHERE fr.to_id = ? AND fr.status = 'pending' ORDER BY fr.created_at DESC LIMIT 5`
    )
    .all(req.user.id)
    .map((row) => ({
      id: row.id,
      createdAt: row.created_at,
      message: row.message,
      user: {
        id: row.from_id,
        username: row.username,
        displayName: row.display_name || row.username,
        avatarUrl: row.avatar_url,
        experience: row.experience,
        regionLabel: regionLabel(row.region),
      },
    }));

  const conversations = conversationsForUser(req.user.id, 5);

  const squads = db
    .prepare(
      `SELECT s.* FROM squads s JOIN squad_members sm ON sm.squad_id = s.id WHERE sm.user_id = ?
       ORDER BY s.created_at DESC LIMIT 4`
    )
    .all(req.user.id)
    .map((row) => squadSummary(row, req.user.id));

  const memberGameIds = new Set(gamesForUser(req.user.id).map((g) => g.id));
  const candidates = db
    .prepare(
      `SELECT u.* FROM users u
       WHERE u.deleted_at IS NULL AND u.onboarding_complete = 1 AND u.username IS NOT NULL
         AND u.state = 'active' AND u.id <> ?
         AND u.id NOT IN (SELECT CASE WHEN user_a = ? THEN user_b ELSE user_a END FROM friendships WHERE user_a = ? OR user_b = ?)
       ORDER BY u.last_seen DESC LIMIT 40`
    )
    .all(req.user.id, req.user.id, req.user.id, req.user.id);
  const blockedSet = blockedIdsOf(req.user.id);
  const recommended = candidates
    .filter((c) => !blockedSet.has(c.id))
    .map((c) => ({ row: c, card: userCard(c, req.user.id), shared: (userDTO(c, req.user.id).games || []).filter((g) => memberGameIds.has(g.id)).length }))
    .sort((a, b) => b.shared - a.shared || (b.row.last_seen || 0) - (a.row.last_seen || 0))
    .slice(0, 6)
    .map((entry) => ({ ...entry.card, sharedGames: entry.shared }));

  const communities = db
    .prepare(
      `SELECT c.* FROM communities c
       WHERE c.visibility = 'public'
         AND c.id NOT IN (SELECT community_id FROM community_members WHERE user_id = ?)
       ORDER BY (SELECT COUNT(*) FROM community_members m WHERE m.community_id = c.id) DESC LIMIT 4`
    )
    .all(req.user.id)
    .map((row) => communitySummary(row, req.user.id));

  const notifications = db
    .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 5')
    .all(req.user.id)
    .map((n) => ({ ...n, read: bool(n.read) }));

  const invites = db
    .prepare(
      `SELECT si.*, s.name AS squad_name, s.id AS squad_id, u.username AS inviter_username, u.display_name AS inviter_name
       FROM squad_invitations si JOIN squads s ON s.id = si.squad_id JOIN users u ON u.id = si.from_id
       WHERE si.to_id = ? AND si.status = 'pending' ORDER BY si.created_at DESC LIMIT 5`
    )
    .all(req.user.id)
    .map((row) => ({
      id: row.id,
      squadId: row.squad_id,
      squadName: row.squad_name,
      createdAt: row.created_at,
      inviter: { username: row.inviter_username, displayName: row.inviter_name || row.inviter_username },
    }));

  res.json({
    user: userDTO(me, req.user.id),
    stats: {
      friends: friendCards.length,
      onlineFriends: online.length,
      squads: squads.length,
      communities: db.prepare('SELECT COUNT(*) AS c FROM community_members WHERE user_id = ?').get(req.user.id).c,
      unreadMessages: unreadMessageCount(req.user.id),
      pendingRequests: pendingRequestCount(req.user.id),
      pendingInvites: pendingSquadInviteCount(req.user.id),
      notifications: unreadNotificationCount(req.user.id),
    },
    onlineFriends: online.slice(0, 8),
    offlineFriends: offline.slice(0, 4),
    pendingRequests,
    conversations,
    squads,
    recommendedPlayers: recommended,
    recommendedCommunities: communities,
    favoriteGames: gamesForUser(req.user.id).slice(0, 6),
    notifications,
    invitations: invites,
  });
});

router.get('/me/squads', requireActive, (req, res) => {
  const rows = db
    .prepare(
      `SELECT s.* FROM squads s JOIN squad_members sm ON sm.squad_id = s.id
       WHERE sm.user_id = ? ORDER BY s.created_at DESC`
    )
    .all(req.user.id);
  res.json({ items: rows.map((row) => squadSummary(row, req.user.id)) });
});

router.get('/me/communities', requireActive, (req, res) => {
  const rows = db
    .prepare(
      `SELECT c.* FROM communities c JOIN community_members cm ON cm.community_id = c.id
       WHERE cm.user_id = ? ORDER BY c.created_at DESC`
    )
    .all(req.user.id);
  res.json({ items: rows.map((row) => communitySummary(row, req.user.id)) });
});

router.get('/me/invitations', requireActive, (req, res) => {
  const squadInvites = db
    .prepare(
      `SELECT si.*, s.name AS squad_name, s.image_url, u.username, u.display_name FROM squad_invitations si
       JOIN squads s ON s.id = si.squad_id JOIN users u ON u.id = si.from_id
       WHERE si.to_id = ? AND si.status = 'pending' ORDER BY si.created_at DESC`
    )
    .all(req.user.id)
    .map((row) => ({
      id: row.id,
      kind: 'squad',
      createdAt: row.created_at,
      squad: { id: row.squad_id, name: row.squad_name, imageUrl: row.image_url },
      from: { username: row.username, displayName: row.display_name || row.username },
    }));
  const communityInvites = db
    .prepare(
      `SELECT ci.*, c.name AS community_name, c.icon_url, u.username, u.display_name FROM community_invitations ci
       JOIN communities c ON c.id = ci.community_id JOIN users u ON u.id = ci.from_id
       WHERE ci.to_id = ? AND ci.status = 'pending' ORDER BY ci.created_at DESC`
    )
    .all(req.user.id)
    .map((row) => ({
      id: row.id,
      kind: 'community',
      createdAt: row.created_at,
      community: { id: row.community_id, name: row.community_name, iconUrl: row.icon_url },
      from: { username: row.username, displayName: row.display_name || row.username },
    }));
  res.json({ items: [...squadInvites, ...communityInvites].sort((a, b) => b.createdAt - a.createdAt) });
});

/* ------------------------------------------------------------------ *
 * Settings, privacy, profile edits
 * ------------------------------------------------------------------ */

router.get('/me/settings', requireActive, (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const settings = db.prepare('SELECT * FROM user_settings WHERE user_id = ?').get(req.user.id) || {};
  const blocked = db
    .prepare(
      `SELECT u.id, u.username, u.display_name, u.avatar_url, b.created_at FROM blocked_users b
       JOIN users u ON u.id = b.blocked_id WHERE b.blocker_id = ? ORDER BY b.created_at DESC`
    )
    .all(req.user.id)
    .map((row) => ({
      id: row.id,
      username: row.username,
      displayName: row.display_name || row.username,
      avatarUrl: row.avatar_url,
      blockedAt: row.created_at,
    }));
  res.json({
    account: {
      email: user.email,
      username: user.username,
      emailVerified: bool(user.email_verified),
      createdAt: user.created_at,
      role: user.role,
    },
    profile: {
      displayName: user.display_name,
      bio: user.bio,
      region: user.region,
      platform: user.platform,
      experience: user.experience,
      socials: parseJson(user.socials, {}),
      gamingIds: parseJson(user.gaming_ids, {}),
      avatarUrl: user.avatar_url,
      games: gamesForUser(req.user.id),
    },
    privacy: {
      profileVisibility: user.profile_visibility,
      friendPolicy: user.friend_policy,
      messagePolicy: user.message_policy,
      showOnline: bool(user.show_online),
      showGames: bool(user.show_games),
      showRegion: bool(user.show_region),
      showSocials: bool(user.show_socials),
    },
    notifications: {
      friendRequests: bool(settings.notify_friend_requests ?? 1),
      messages: bool(settings.notify_messages ?? 1),
      squads: bool(settings.notify_squads ?? 1),
      communities: bool(settings.notify_communities ?? 1),
      announcements: bool(settings.notify_announcements ?? 1),
      moderation: bool(settings.notify_moderation ?? 1),
      security: bool(settings.notify_security ?? 1),
      emailDigest: bool(settings.email_digest ?? 0),
    },
    appearance: {
      theme: user.theme,
      accent: user.accent,
      reducedMotion: bool(user.reduced_motion),
      fontScale: user.font_scale,
    },
    blocked,
  });
});

router.patch('/me/settings', requireActive, (req, res) => {
  const body = req.body || {};
  const userFields = [];
  const userParams = [];
  const setUser = (column, value) => {
    userFields.push(`${column} = ?`);
    userParams.push(value);
  };

  if (body.privacy) {
    const p = body.privacy;
    if (p.profileVisibility !== undefined) setUser('profile_visibility', oneOf(p.profileVisibility, ['public', 'friends', 'private'], 'profile visibility'));
    if (p.friendPolicy !== undefined) setUser('friend_policy', oneOf(p.friendPolicy, ['everyone', 'friends_of_friends', 'nobody'], 'friend request policy'));
    if (p.messagePolicy !== undefined) setUser('message_policy', oneOf(p.messagePolicy, ['everyone', 'friends', 'nobody'], 'message policy'));
    for (const [key, column] of [
      ['showOnline', 'show_online'],
      ['showGames', 'show_games'],
      ['showRegion', 'show_region'],
      ['showSocials', 'show_socials'],
      ['showSteam', 'show_steam'],
      ['showVr', 'show_vr'],
      ['showAvailability', 'show_availability'],
    ]) {
      if (p[key] !== undefined) setUser(column, p[key] ? 1 : 0);
    }
  }
  if (body.appearance) {
    const a = body.appearance;
    if (a.theme !== undefined) setUser('theme', oneOf(a.theme, ['dark', 'light'], 'theme'));
    if (a.accent !== undefined) setUser('accent', oneOf(a.accent, ['cyan', 'blue', 'violet', 'lime', 'rose'], 'accent'));
    if (a.reducedMotion !== undefined) setUser('reduced_motion', a.reducedMotion ? 1 : 0);
    if (a.fontScale !== undefined) {
      const scale = Number(a.fontScale);
      if (!Number.isFinite(scale) || scale < 0.85 || scale > 1.3) fail(400, 'Font scale must be between 0.85 and 1.3.');
      setUser('font_scale', scale);
    }
  }
  if (userFields.length) {
    db.prepare(`UPDATE users SET ${userFields.join(', ')} WHERE id = ?`).run(...userParams, req.user.id);
  }

  if (body.notifications) {
    const n = body.notifications;
    const map = {
      friendRequests: 'notify_friend_requests',
      messages: 'notify_messages',
      squads: 'notify_squads',
      communities: 'notify_communities',
      announcements: 'notify_announcements',
      moderation: 'notify_moderation',
      security: 'notify_security',
      emailDigest: 'email_digest',
    };
    const fields = [];
    const params = [];
    for (const [key, column] of Object.entries(map)) {
      if (n[key] !== undefined) {
        fields.push(`${column} = ?`);
        params.push(n[key] ? 1 : 0);
      }
    }
    if (fields.length) {
      db.prepare('INSERT OR IGNORE INTO user_settings (user_id) VALUES (?)').run(req.user.id);
      db.prepare(`UPDATE user_settings SET ${fields.join(', ')} WHERE user_id = ?`).run(...params, req.user.id);
    }
  }

  res.json({ ok: true });
});

router.patch('/me', requireActive, (req, res) => {
  const body = req.body || {};
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  const updates = [];
  const params = [];
  const set = (column, value) => {
    updates.push(`${column} = ?`);
    params.push(value);
  };

  if (body.displayName !== undefined) set('display_name', cleanText(body.displayName, { max: 40, field: 'Display name' }) || user.username);
  if (body.bio !== undefined) set('bio', cleanText(body.bio, { max: 400, field: 'Bio' }));
  if (body.region !== undefined) set('region', oneOf(body.region, regionValues, 'region', null));
  if (body.platform !== undefined) set('platform', oneOf(body.platform, platformValues, 'platform', null));
  if (body.experience !== undefined) set('experience', oneOf(body.experience, experienceValues, 'experience level', null));
  if (body.skillLevel !== undefined) set('skill_level', oneOf(body.skillLevel, experienceValues, 'skill level', null));
  if (body.steamUsername !== undefined)
    set('steam_username', cleanText(body.steamUsername, { max: 60, field: 'Steam username' }) || null);
  if (body.steamUrl !== undefined) {
    const raw = cleanText(body.steamUrl, { max: 300, field: 'Steam profile link' });
    if (raw && !/^https?:\/\//i.test(raw)) fail(400, 'Steam profile links must start with http:// or https://.');
    set('steam_url', raw || null);
  }
  if (body.vrHeadset !== undefined) set('vr_headset', oneOf(body.vrHeadset, vrValues, 'VR headset', null));
  if (body.playStyle !== undefined) set('play_style', oneOf(body.playStyle, playStyleValues, 'play style', null));
  if (body.language !== undefined) set('language', oneOf(body.language, languageValues, 'language', null));
  if (body.timezone !== undefined) set('timezone', cleanText(body.timezone, { max: 60, field: 'Time zone' }) || null);
  if (body.availability !== undefined) {
    const list = Array.isArray(body.availability) ? body.availability : [];
    set('availability', JSON.stringify(list.filter((slot) => availabilityValues.includes(slot))));
  }
  if (body.consoleIds !== undefined) {
    const ids = body.consoleIds && typeof body.consoleIds === 'object' ? body.consoleIds : {};
    const clean = {};
    for (const key of ['xbox', 'playstation', 'switch', 'steamdeck']) {
      if (ids[key]) clean[key] = cleanText(ids[key], { max: 60, field: `${key} username` });
    }
    set('console_ids', JSON.stringify(clean));
  }
  if (body.avatarUrl !== undefined) set('avatar_url', cleanText(body.avatarUrl, { max: 400, field: 'Avatar URL' }) || null);
  if (body.socials !== undefined) {
    const socials = body.socials && typeof body.socials === 'object' ? body.socials : {};
    const clean = {};
    for (const key of ['twitter', 'twitch', 'youtube', 'discord', 'steam']) {
      if (socials[key]) {
        const value = cleanText(socials[key], { max: 120, field: `${key} handle` });
        if (/^javascript:/i.test(value)) fail(400, 'That link is not allowed.');
        clean[key] = value;
      }
    }
    set('socials', JSON.stringify(clean));
  }
  if (body.gamingIds !== undefined) {
    const ids = body.gamingIds && typeof body.gamingIds === 'object' ? body.gamingIds : {};
    const clean = {};
    for (const key of ['steam', 'riot', 'xbox', 'playstation', 'epic', 'minecraft', 'roblox', 'vrchat']) {
      if (ids[key]) clean[key] = cleanText(ids[key], { max: 60, field: `${key} ID` });
    }
    set('gaming_ids', JSON.stringify(clean));
  }
  if (!updates.length) return res.json({ ok: true, user: userDTO(user, req.user.id) });
  db.prepare(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`).run(...params, req.user.id);
  const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json({ ok: true, user: userDTO(fresh, req.user.id) });
});

router.put('/me/games', requireActive, (req, res) => {
  const slugs = Array.isArray(req.body?.games) ? req.body.games.filter((s) => typeof s === 'string') : [];
  if (slugs.length > 30) fail(400, 'You can add up to 30 games.');
  const favorite = req.body?.favoriteGame ? String(req.body.favoriteGame) : null;
  if (favorite && !slugs.includes(favorite)) slugs.push(favorite);
  setUserGames(req.user.id, slugs, favorite);
  res.json({ ok: true, games: gamesForUser(req.user.id) });
});

router.post('/me/avatar', requireActive, (req, res, next) => {
  uploadImage(req, res, (err) => {
    if (err) return next(Object.assign(err, { status: 400 }));
    if (!req.file) return res.status(400).json({ error: 'Choose an image to upload.' });
    const url = publicUrl(req.file);
    db.prepare('UPDATE users SET avatar_url = ? WHERE id = ?').run(url, req.user.id);
    return res.json({ ok: true, avatarUrl: url });
  });
});

/* ------------------------------------------------------------------ *
 * Public profiles
 * ------------------------------------------------------------------ */

router.get('/:id', requireActive, (req, res) => {
  const row =
    db.prepare('SELECT * FROM users WHERE id = ? AND deleted_at IS NULL').get(req.params.id) ||
    db
      .prepare('SELECT * FROM users WHERE username = ? COLLATE NOCASE AND deleted_at IS NULL')
      .get(req.params.id);
  if (!row) fail(404, 'Player not found.');
  const blocked = blockedEither(req.user.id, row.id);
  if (blocked) {
    return res.json({
      user: {
        id: row.id,
        username: row.username,
        displayName: row.display_name || row.username,
        avatarUrl: row.avatar_url,
        blocked: true,
        relationship: { blocked: true, friend: false, incoming: null, outgoing: null },
      },
      restricted: true,
    });
  }
  const dto = userDTO(row, req.user.id);
  const squads = db
    .prepare(
      `SELECT s.* FROM squads s JOIN squad_members sm ON sm.squad_id = s.id WHERE sm.user_id = ? ORDER BY s.created_at DESC`
    )
    .all(row.id)
    .map((s) => squadSummary(s, req.user.id))
    .filter((s) => s.visibility === 'public' || s.isMember);
  const communities = db
    .prepare(
      `SELECT c.* FROM communities c JOIN community_members cm ON cm.community_id = c.id WHERE cm.user_id = ?`
    )
    .all(row.id)
    .map((c) => communitySummary(c, req.user.id))
    .filter((c) => c.visibility === 'public' || c.isMember);
  const mutual = db
    .prepare(
      `SELECT COUNT(*) AS c FROM friendships f
       WHERE (f.user_a = ? OR f.user_b = ?)
         AND EXISTS (SELECT 1 FROM friendships m WHERE (m.user_a = ? OR m.user_b = ?)
            AND ((m.user_a = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END)
              OR (m.user_b = CASE WHEN f.user_a = ? THEN f.user_b ELSE f.user_a END)))`
    )
    .get(req.user.id, req.user.id, req.user.id, req.user.id, row.id, row.id).c;
  res.json({
    user: dto,
    squads,
    communities,
    mutualFriends: dto.relationship.isSelf ? null : mutual,
    restricted: dto.profileRestricted,
  });
});

router.get('/:id/activity', requireActive, (req, res) => {
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!row) fail(404, 'Player not found.');
  if (blockedEither(req.user.id, row.id)) return res.json({ items: [] });
  const squads = db
    .prepare('SELECT s.id, s.name, sm.joined_at FROM squad_members sm JOIN squads s ON s.id = sm.squad_id WHERE sm.user_id = ? ORDER BY sm.joined_at DESC LIMIT 10')
    .all(row.id)
    .map((s) => ({ kind: 'squad', at: s.joined_at, text: `Joined ${s.name}`, link: `/squads/${s.id}` }));
  const posts = db
    .prepare('SELECT body, created_at, squad_id FROM squad_announcements WHERE author_id = ? ORDER BY created_at DESC LIMIT 10')
    .all(row.id)
    .map((p) => ({ kind: 'announcement', at: p.created_at, text: p.body, link: `/squads/${p.squad_id}` }));
  res.json({ items: [...squads, ...posts].sort((a, b) => b.at - a.at) });
});

export default router;
