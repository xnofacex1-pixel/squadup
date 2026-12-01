import { db } from './db.js';

/**
 * Test / demo data purge.
 *
 * Rules, in order of importance:
 *  - Never delete an administrator or the configured OWNER_EMAIL account.
 *  - Only delete an account whose email is on a reserved demo/test domain
 *    (example.com, squadup.test, ...). A real mail domain is always kept, even
 *    if the username looks like a test user, because we cannot confirm it.
 *  - Everything else (friends, messages, squads, communities, notifications,
 *    calls) is removed through foreign-key cascades plus orphan sweeps, so no
 *    genuine user content is touched.
 */

const TEST_DOMAINS = [
  'example.com',
  'example.org',
  'example.net',
  'example.invalid',
  'squadup.test',
  'test.local',
  'localhost',
];

/** Legacy catalog slugs that were replaced by canonical ones. */
const GAME_ALIASES = {
  'gta-v': 'grand-theft-auto-v',
  'gta5': 'grand-theft-auto-v',
  'cs2': 'counter-strike-2',
  'cod': 'call-of-duty',
};

const columns = (table) => {
  try {
    return db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  } catch {
    return [];
  }
};

const pick = (table, candidates) => {
  const cols = columns(table);
  return candidates.find((c) => cols.includes(c)) || null;
};

const run = (sql, ...args) => {
  try {
    return db.prepare(sql).run(...args).changes ?? 0;
  } catch {
    return 0;
  }
};

export function isTestAccount(user) {
  if (!user) return false;
  if (user.role === 'admin') return false;
  const ownerEmail = (process.env.OWNER_EMAIL || '').toLowerCase();
  const email = String(user.email || '').toLowerCase();
  if (ownerEmail && email === ownerEmail) return false;
  if (!email.includes('@')) return false;
  const domain = email.split('@').pop();
  return TEST_DOMAINS.includes(domain);
}

/** Move profile game links off legacy slugs, then drop the duplicate game row. */
function remapLegacyGames() {
  let moved = 0;
  for (const [from, to] of Object.entries(GAME_ALIASES)) {
    const legacy = db.prepare('SELECT id FROM games WHERE slug = ?').get(from);
    if (!legacy) continue;
    const target = db.prepare('SELECT id FROM games WHERE slug = ?').get(to);
    if (target) {
      moved += run('UPDATE OR IGNORE user_games SET game_id = ? WHERE game_id = ?', target.id, legacy.id);
      run('DELETE FROM user_games WHERE game_id = ?', legacy.id);
    }
    run('DELETE FROM games WHERE id = ?', legacy.id);
  }
  return moved;
}

/** Remove rows that point at users which no longer exist. */
function sweepOrphans() {
  const pairs = [
    ['user_games', ['user_id']],
    ['user_settings', ['user_id']],
    ['friendships', ['user_a', 'user_b']],
    ['friend_requests', ['sender_id', 'receiver_id']],
    ['blocked_users', ['blocker_id', 'blocked_id']],
    ['squad_members', ['user_id']],
    ['squad_invitations', ['invitee_id', 'inviter_id']],
    ['community_members', ['user_id']],
    ['community_invitations', ['invitee_id', 'inviter_id']],
    ['conversation_members', ['user_id']],
    ['messages', ['user_id', 'author_id', 'sender_id']],
    ['channel_messages', ['user_id', 'author_id', 'sender_id']],
    ['notifications', ['user_id']],
    ['reports', ['reporter_id']],
    ['moderation_actions', ['actor_id']],
    ['voice_participants', ['user_id']],
    ['call_members', ['user_id']],
    ['sessions', ['user_id']],
  ];
  let removed = 0;
  for (const [table, candidates] of pairs) {
    for (const column of candidates) {
      if (!columns(table).includes(column)) continue;
      removed += run(`DELETE FROM ${table} WHERE ${column} IS NOT NULL AND ${column} NOT IN (SELECT id FROM users)`);
    }
  }

  // Aggregates that lost all of their members.
  const squadMemberCol = pick('squad_members', ['squad_id']);
  if (squadMemberCol) {
    removed += run(`DELETE FROM squads WHERE id NOT IN (SELECT ${squadMemberCol} FROM squad_members)`);
  }
  const communityMemberCol = pick('community_members', ['community_id']);
  if (communityMemberCol) {
    removed += run(`DELETE FROM communities WHERE id NOT IN (SELECT ${communityMemberCol} FROM community_members)`);
  }
  const convMemberCol = pick('conversation_members', ['conversation_id']);
  if (convMemberCol) {
    removed += run(`DELETE FROM conversations WHERE id NOT IN (SELECT ${convMemberCol} FROM conversation_members)`);
  }

  // Aggregates whose owner account is gone.
  for (const [table, candidates] of [
    ['squads', ['owner_id', 'ownerId', 'created_by']],
    ['communities', ['owner_id', 'ownerId', 'created_by']],
    ['calls', ['host_id', 'hostId']],
  ]) {
    const ownerCol = pick(table, candidates);
    if (!ownerCol) continue;
    removed += run(`DELETE FROM ${table} WHERE ${ownerCol} NOT IN (SELECT id FROM users)`);
  }
  return removed;
}

/**
 * Delete confirmed test accounts and their dependent data.
 * Safe to run on every boot: it is idempotent and never touches real accounts.
 */
export function purgeTestData({ log = true } = {}) {
  // The e2e harness creates its own @squadup.test fixtures and restarts the
  // server to prove data survives; those fixtures must not be purged mid-run.
  if (process.env.SQUADUP_KEEP_TEST_ACCOUNTS === '1') {
    return { deleted: [], kept: 0, orphanRows: 0, remappedGames: 0, skipped: true };
  }

  const users = db.prepare('SELECT id, email, username, role, created_at FROM users').all();
  const doomed = users.filter(isTestAccount);
  const kept = users.filter((u) => !isTestAccount(u));

  if (!doomed.length) {
    const remapped = remapLegacyGames();
    const orphans = sweepOrphans();
    if (log && (remapped || orphans)) {
      console.log(`[squadup] cleanup: no test accounts; ${orphans} orphan rows removed, ${remapped} game links remapped`);
    }
    return { deleted: [], kept: kept.length, orphanRows: orphans, remappedGames: remapped };
  }

  const ids = doomed.map((u) => u.id);
  const placeholders = ids.map(() => '?').join(',');

  db.transaction(() => {
    // Detach these accounts from any content a real user still owns.
    for (const [table, column] of [
      ['squad_members', 'user_id'],
      ['community_members', 'user_id'],
      ['conversation_members', 'user_id'],
      ['friendships', 'user_a'],
      ['friendships', 'user_b'],
      ['friend_requests', 'sender_id'],
      ['friend_requests', 'receiver_id'],
      ['blocked_users', 'blocker_id'],
      ['blocked_users', 'blocked_id'],
      ['notifications', 'user_id'],
      ['sessions', 'user_id'],
      ['call_members', 'user_id'],
      ['voice_participants', 'user_id'],
      ['user_games', 'user_id'],
      ['user_settings', 'user_id'],
      ['squad_invitations', 'invitee_id'],
      ['community_invitations', 'invitee_id'],
    ]) {
      if (columns(table).includes(column)) {
        run(`DELETE FROM ${table} WHERE ${column} IN (${placeholders})`, ...ids);
      }
    }

    // Messages and reports authored by the test accounts.
    for (const [table, column] of [
      ['messages', 'user_id'],
      ['channel_messages', 'user_id'],
      ['reports', 'reporter_id'],
      ['support_tickets', 'user_id'],
      ['support_replies', 'user_id'],
    ]) {
      if (columns(table).includes(column)) {
        run(`DELETE FROM ${table} WHERE ${column} IN (${placeholders})`, ...ids);
      }
    }

    run(`DELETE FROM users WHERE id IN (${placeholders})`, ...ids);
  });

  const remapped = remapLegacyGames();
  const orphans = sweepOrphans();

  if (log) {
    console.log(
      `[squadup] cleanup: removed ${doomed.length} test account(s) (${doomed
        .map((u) => u.email)
        .join(', ')}); kept ${kept.length} real account(s); ${orphans} orphan rows cleared`
    );
  }

  return {
    deleted: doomed.map((u) => u.email),
    kept: kept.length,
    orphanRows: orphans,
    remappedGames: remapped,
  };
}
