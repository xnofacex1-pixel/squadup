import { db, now } from './db.js';
import { bool, parseJson, presenceOf, userDTO, regionLabel } from './lib.js';

export const publicUser = (row, viewerId = null) => userDTO(row, viewerId);

export function memberCounts(userId) {
  return {
    friends: db.prepare('SELECT COUNT(*) AS c FROM friendships WHERE user_a = ? OR user_b = ?').get(userId, userId).c,
    squads: db.prepare('SELECT COUNT(*) AS c FROM squad_members WHERE user_id = ?').get(userId).c,
    communities: db.prepare('SELECT COUNT(*) AS c FROM community_members WHERE user_id = ?').get(userId).c,
  };
}

export function unreadNotificationCount(userId) {
  return db.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND read = 0').get(userId).c;
}

export function pendingRequestCount(userId) {
  return db
    .prepare("SELECT COUNT(*) AS c FROM friend_requests WHERE to_id = ? AND status = 'pending'")
    .get(userId).c;
}

export function pendingSquadInviteCount(userId) {
  return db
    .prepare("SELECT COUNT(*) AS c FROM squad_invitations WHERE to_id = ? AND status = 'pending'")
    .get(userId).c;
}

export function unreadMessageCount(userId) {
  return (
    db
      .prepare(
        `SELECT COUNT(*) AS c FROM messages m
         JOIN conversation_members cm ON cm.conversation_id = m.conversation_id AND cm.user_id = ?
         WHERE m.deleted = 0 AND m.sender_id <> ?
           AND (cm.last_read_at IS NULL OR m.created_at > cm.last_read_at)`
      )
      .get(userId, userId).c || 0
  );
}

export function conversationSummary(row, userId) {
  const lastMessage = db
    .prepare(
      `SELECT m.*, u.username, u.display_name, u.avatar_url
       FROM messages m JOIN users u ON u.id = m.sender_id
       WHERE m.conversation_id = ? ORDER BY m.created_at DESC LIMIT 1`
    )
    .get(row.id);
  const members = db
    .prepare(
      `SELECT u.* FROM conversation_members cm JOIN users u ON u.id = cm.user_id
       WHERE cm.conversation_id = ? AND u.deleted_at IS NULL ORDER BY u.username`
    )
    .all(row.id);
  const unread = db
    .prepare(
      `SELECT COUNT(*) AS c FROM messages m
       WHERE m.conversation_id = ? AND m.sender_id <> ? AND m.deleted = 0
         AND (m.created_at > COALESCE((SELECT last_read_at FROM conversation_members WHERE conversation_id = ? AND user_id = ?), 0))`
    )
    .get(row.id, userId, row.id, userId).c;
  const others = members.filter((m) => m.id !== userId);
  const title =
    row.type === 'dm'
      ? others[0]?.display_name || others[0]?.username || 'Direct message'
      : row.name || 'Group conversation';
  return {
    id: row.id,
    type: row.type,
    name: row.name,
    title,
    iconUrl: row.icon_url,
    avatarUrl: row.type === 'dm' ? others[0]?.avatar_url || null : row.icon_url,
    createdAt: row.created_at,
    lastMessageAt: row.last_message_at || row.created_at,
    lastReadAt: row.last_read_at || null,
    unread,
    otherUser: row.type === 'dm' && others[0] ? { id: others[0].id, username: others[0].username, status: presenceOf(others[0]) } : null,
    memberCount: members.length,
    members: members.map((m) => ({
      id: m.id,
      username: m.username,
      displayName: m.display_name || m.username,
      avatarUrl: m.avatar_url,
      status: presenceOf(m),
    })),
    lastMessage: lastMessage
      ? {
          id: lastMessage.id,
          body: lastMessage.deleted ? null : lastMessage.body,
          deleted: bool(lastMessage.deleted),
          attachmentUrl: lastMessage.deleted ? null : lastMessage.attachment_url,
          createdAt: lastMessage.created_at,
          senderId: lastMessage.sender_id,
          senderName: lastMessage.display_name || lastMessage.username,
        }
      : null,
  };
}

export function conversationsForUser(userId, limit = 30) {
  const rows = db
    .prepare(
      `SELECT c.*, cm.last_read_at FROM conversations c
       JOIN conversation_members cm ON cm.conversation_id = c.id AND cm.user_id = ?
       ORDER BY COALESCE(c.last_message_at, c.created_at) DESC LIMIT ?`
    )
    .all(userId, limit);
  return rows.map((row) => conversationSummary(row, userId));
}

export function isConversationMember(conversationId, userId) {
  return !!db
    .prepare('SELECT 1 FROM conversation_members WHERE conversation_id = ? AND user_id = ?')
    .get(conversationId, userId);
}

export function squadSummary(row, viewerId) {
  const memberCount = db.prepare('SELECT COUNT(*) AS c FROM squad_members WHERE squad_id = ?').get(row.id).c;
  const membership = viewerId
    ? db.prepare('SELECT * FROM squad_members WHERE squad_id = ? AND user_id = ?').get(row.id, viewerId)
    : null;
  const game = row.game_id ? db.prepare('SELECT * FROM games WHERE id = ?').get(row.game_id) : null;
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(row.owner_id);
  const pendingInvites = viewerId
    ? db
        .prepare("SELECT COUNT(*) AS c FROM squad_invitations WHERE squad_id = ? AND to_id = ? AND status = 'pending'")
        .get(row.id, viewerId).c
    : 0;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    imageUrl: row.image_url,
    description: row.description,
    region: row.region,
    regionLabel: regionLabel(row.region),
    maxMembers: row.max_members,
    memberCount,
    visibility: row.visibility,
    createdAt: row.created_at,
    game: game ? { id: game.id, slug: game.slug, name: game.name, accent: game.accent, icon: game.icon } : null,
    owner: owner
      ? { id: owner.id, username: owner.username, displayName: owner.display_name || owner.username, avatarUrl: owner.avatar_url }
      : null,
    myRole: membership?.role || null,
    isMember: !!membership,
    invitePending: pendingInvites > 0,
    isFull: memberCount >= row.max_members,
  };
}

export function squadMembers(squadId, viewerId) {
  const rows = db
    .prepare(
      `SELECT u.*, sm.role, sm.joined_at FROM squad_members sm JOIN users u ON u.id = sm.user_id
       WHERE sm.squad_id = ? AND u.deleted_at IS NULL
       ORDER BY CASE sm.role WHEN 'owner' THEN 0 WHEN 'moderator' THEN 1 ELSE 2 END, u.username`
    )
    .all(squadId);
  return rows.map((row) => ({
    id: row.id,
    username: row.username,
    displayName: row.display_name || row.username,
    avatarUrl: row.avatar_url,
    role: row.role,
    status: presenceOf(row),
    experience: row.experience,
    platform: row.platform,
    favoriteGame: (() => {
      const g = db
        .prepare(
          `SELECT g.name, g.slug FROM user_games ug JOIN games g ON g.id = ug.game_id
           WHERE ug.user_id = ? ORDER BY ug.is_favorite DESC LIMIT 1`
        )
        .get(row.id);
      return g ? g.name : null;
    })(),
    joinedAt: row.joined_at,
    isSelf: viewerId === row.id,
  }));
}

export function communitySummary(row, viewerId) {
  const memberCount = db.prepare('SELECT COUNT(*) AS c FROM community_members WHERE community_id = ?').get(row.id).c;
  const channelCount = db.prepare('SELECT COUNT(*) AS c FROM community_channels WHERE community_id = ?').get(row.id).c;
  const voiceCount = db
    .prepare("SELECT COUNT(*) AS c FROM community_channels WHERE community_id = ? AND type = 'voice'")
    .get(row.id).c;
  const membership = viewerId
    ? db.prepare('SELECT * FROM community_members WHERE community_id = ? AND user_id = ?').get(row.id, viewerId)
    : null;
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(row.owner_id);
  const lastMessageAt =
    db
      .prepare(
        `SELECT MAX(m.created_at) AS at FROM channel_messages m
         JOIN community_channels c ON c.id = m.channel_id WHERE c.community_id = ?`
      )
      .get(row.id)?.at || null;
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    iconUrl: row.icon_url,
    bannerUrl: row.banner_url,
    description: row.description,
    rules: membership ? row.rules : row.rules,
    visibility: row.visibility,
    createdAt: row.created_at,
    memberCount,
    channelCount,
    voiceCount,
    lastMessageAt,
    owner: owner
      ? { id: owner.id, username: owner.username, displayName: owner.display_name || owner.username, avatarUrl: owner.avatar_url }
      : null,
    myRole: membership?.role || null,
    isMember: !!membership,
  };
}

export function channelSummary(row, viewerId) {
  const last = db
    .prepare(
      `SELECT m.*, u.display_name, u.username FROM channel_messages m JOIN users u ON u.id = m.sender_id
       WHERE m.channel_id = ? AND m.deleted = 0 ORDER BY m.created_at DESC LIMIT 1`
    )
    .get(row.id);
  return {
    id: row.id,
    communityId: row.community_id,
    name: row.name,
    type: row.type,
    topic: row.topic,
    position: row.position,
    lastMessage: last
      ? { body: last.body, senderName: last.display_name || last.username, createdAt: last.created_at }
      : null,
  };
}

export function userCard(row, viewerId) {
  const dto = userDTO(row, viewerId);
  return {
    id: dto.id,
    username: dto.username,
    displayName: dto.displayName,
    avatarUrl: dto.avatarUrl,
    bio: dto.bio,
    region: dto.region,
    regionLabel: dto.regionLabel,
    platform: dto.platform,
    platformLabel: dto.platformLabel,
    experience: dto.experience,
    status: dto.status,
    lastSeen: dto.lastSeen,
    createdAt: dto.createdAt,
    favoriteGame: dto.favoriteGame,
    games: dto.games,
    counts: dto.counts,
    relationship: dto.relationship,
    profileRestricted: dto.profileRestricted,
  };
}

export const stats = {
  totalUsers: () => db.prepare('SELECT COUNT(*) AS c FROM users WHERE deleted_at IS NULL').get().c,
  activeUsers: (since) =>
    db.prepare('SELECT COUNT(*) AS c FROM users WHERE deleted_at IS NULL AND last_seen > ?').get(since).c,
  newUsers: (since) =>
    db.prepare('SELECT COUNT(*) AS c FROM users WHERE deleted_at IS NULL AND created_at > ?').get(since).c,
  squads: () => db.prepare('SELECT COUNT(*) AS c FROM squads').get().c,
  communities: () => db.prepare('SELECT COUNT(*) AS c FROM communities').get().c,
  messages: () =>
    db.prepare('SELECT COUNT(*) AS c FROM messages').get().c + db.prepare('SELECT COUNT(*) AS c FROM channel_messages').get().c,
  pendingReports: () => db.prepare("SELECT COUNT(*) AS c FROM reports WHERE status = 'pending'").get().c,
  suspended: () => db.prepare("SELECT COUNT(*) AS c FROM users WHERE state = 'suspended'").get().c,
  banned: () => db.prepare("SELECT COUNT(*) AS c FROM users WHERE state = 'banned'").get().c,
  openTickets: () => db.prepare("SELECT COUNT(*) AS c FROM support_tickets WHERE status = 'open'").get().c,
};

export function blockedIdsOf(userId) {
  const rows = db
    .prepare('SELECT blocked_id FROM blocked_users WHERE blocker_id = ? UNION SELECT blocker_id FROM blocked_users WHERE blocked_id = ?')
    .all(userId, userId);
  return new Set(rows.map((r) => r.blocked_id));
}

export function gamesForUser(userId) {
  return db
    .prepare(
      `SELECT g.*, ug.is_favorite FROM user_games ug JOIN games g ON g.id = ug.game_id
       WHERE ug.user_id = ? ORDER BY ug.is_favorite DESC, g.sort ASC`
    )
    .all(userId)
    .map((g) => ({
      id: g.id,
      slug: g.slug,
      name: g.name,
      genre: g.genre,
      accent: g.accent,
      icon: g.icon,
      description: g.description,
      favorite: bool(g.is_favorite),
    }));
}

export function setUserGames(userId, slugs, favoriteSlug) {
  const rows = db.prepare('SELECT id, slug FROM games').all();
  const bySlug = new Map(rows.map((r) => [r.slug, r.id]));
  db.prepare('DELETE FROM user_games WHERE user_id = ?').run(userId);
  for (const slug of new Set(slugs)) {
    const gameId = bySlug.get(slug);
    if (!gameId) continue;
    db.prepare('INSERT OR IGNORE INTO user_games (user_id, game_id, is_favorite, created_at) VALUES (?,?,?,?)').run(
      userId,
      gameId,
      slug === favoriteSlug ? 1 : 0,
      now()
    );
  }
}

export { parseJson };
