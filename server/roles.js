import { db, now, newId } from './db.js';

/**
 * Staff role + permission engine.
 *
 * `users.role` stores the staff role key ('owner', 'moderator', ...) or 'user'.
 * Built-in roles are defined here; the owner can add custom roles in the
 * `staff_roles_custom` table. Every permission check runs on the server.
 */

export const PERMISSIONS = {
  adminAccess: 'admin.access',
  usersView: 'users.view',
  usersModerate: 'users.moderate',
  usersDelete: 'users.delete',
  staffView: 'staff.view',
  staffManage: 'staff.manage',
  rolesManage: 'roles.manage',
  reportsView: 'reports.view',
  reportsResolve: 'reports.resolve',
  contentModerate: 'content.moderate',
  ticketsView: 'tickets.view',
  ticketsManage: 'tickets.manage',
  auditView: 'audit.view',
  newsManage: 'news.manage',
  gamesReview: 'games.review',
  platformSettings: 'platform.settings',
};

export const PERMISSION_LABELS = {
  'admin.access': 'Access the staff console',
  'users.view': 'View member accounts',
  'users.moderate': 'Warn, suspend and ban members',
  'users.delete': 'Delete member accounts',
  'staff.view': 'View the staff roster',
  'staff.manage': 'Promote and demote staff',
  'roles.manage': 'Create and edit staff roles',
  'reports.view': 'View the report queue',
  'reports.resolve': 'Resolve reports',
  'content.moderate': 'Remove inappropriate content',
  'tickets.view': 'View support tickets',
  'tickets.manage': 'Reply to and close tickets',
  'audit.view': 'Read the audit log',
  'news.manage': 'Publish news posts',
  'games.review': 'Review game suggestions',
  'platform.settings': 'Change platform settings',
};

export const BUILTIN_ROLES = [
  {
    key: 'owner',
    label: 'Owner',
    rank: 100,
    color: '#ffd166',
    description: 'Full control of SquadUp. Cannot be demoted or removed by anyone else.',
    perms: ['*'],
  },
  {
    key: 'co-owner',
    label: 'Co-Owner',
    rank: 90,
    color: '#ff9f43',
    description: 'Runs the platform alongside the owner and can manage other staff.',
    perms: [
      'admin.access',
      'users.view',
      'users.moderate',
      'users.delete',
      'staff.view',
      'staff.manage',
      'reports.view',
      'reports.resolve',
      'content.moderate',
      'tickets.view',
      'tickets.manage',
      'audit.view',
      'news.manage',
      'games.review',
    ],
  },
  {
    key: 'head-admin',
    label: 'Head Admin',
    rank: 80,
    color: '#ff6b81',
    description: 'Leads the administration team and manages staff below their rank.',
    perms: [
      'admin.access',
      'users.view',
      'users.moderate',
      'users.delete',
      'staff.view',
      'staff.manage',
      'reports.view',
      'reports.resolve',
      'content.moderate',
      'tickets.view',
      'tickets.manage',
      'audit.view',
      'games.review',
    ],
  },
  {
    key: 'administrator',
    label: 'Administrator',
    rank: 70,
    color: '#e056fd',
    description: 'Handles accounts, reports and support across the platform.',
    perms: [
      'admin.access',
      'users.view',
      'users.moderate',
      'staff.view',
      'reports.view',
      'reports.resolve',
      'content.moderate',
      'tickets.view',
      'tickets.manage',
      'audit.view',
    ],
  },
  {
    key: 'head-moderator',
    label: 'Head Moderator',
    rank: 60,
    color: '#4dabf7',
    description: 'Leads moderation and can act on any report.',
    perms: [
      'admin.access',
      'users.view',
      'users.moderate',
      'reports.view',
      'reports.resolve',
      'content.moderate',
      'tickets.view',
      'audit.view',
    ],
  },
  {
    key: 'moderator',
    label: 'Moderator',
    rank: 50,
    color: '#3bc9db',
    description: 'Reviews reports and moderates community content.',
    perms: ['admin.access', 'users.view', 'users.moderate', 'reports.view', 'reports.resolve', 'content.moderate'],
  },
  {
    key: 'support',
    label: 'Support Staff',
    rank: 40,
    color: '#51cf66',
    description: 'Answers support tickets and helps members.',
    perms: ['admin.access', 'users.view', 'tickets.view', 'tickets.manage', 'reports.view'],
  },
  {
    key: 'developer',
    label: 'Developer',
    rank: 40,
    color: '#845ef7',
    description: 'Platform engineering access with audit visibility.',
    perms: ['admin.access', 'users.view', 'audit.view', 'platform.settings', 'games.review'],
  },
  {
    key: 'helper',
    label: 'Helper',
    rank: 30,
    color: '#94a3b8',
    description: 'Assists members and escalates issues to moderators.',
    perms: ['admin.access', 'users.view', 'reports.view', 'tickets.view'],
  },
];

export const STAFF_ROLE_KEYS = BUILTIN_ROLES.map((r) => r.key);

const LEGACY_ROLE_MAP = {
  admin: 'administrator',
  owner: 'owner',
  moderator: 'moderator',
  helper: 'helper',
  support: 'support',
  developer: 'developer',
  user: null,
  member: null,
  '': null,
};

export function normalizeRoleKey(key) {
  const raw = String(key || '').trim().toLowerCase();
  if (!raw) return null;
  if (Object.prototype.hasOwnProperty.call(LEGACY_ROLE_MAP, raw)) return LEGACY_ROLE_MAP[raw];
  return raw;
}

let customCache = { at: 0, rows: [] };

function customRoleRows() {
  if (Date.now() - customCache.at < 5000) return customCache.rows;
  let rows = [];
  try {
    rows = db.prepare('SELECT * FROM staff_roles_custom ORDER BY rank DESC, label ASC').all();
  } catch {
    rows = [];
  }
  customCache = { at: Date.now(), rows };
  return rows;
}

function parsePerms(value) {
  try {
    const parsed = JSON.parse(value || '[]');
    return Array.isArray(parsed) ? parsed.filter((p) => typeof p === 'string') : [];
  } catch {
    return [];
  }
}

function customRoleDefinition(row) {
  return {
    key: row.key,
    label: row.label,
    rank: Number(row.rank) || 30,
    color: row.color || '#7c8cff',
    description: 'Custom staff role.',
    perms: parsePerms(row.perms),
    custom: true,
  };
}

export function listRoles() {
  return [...BUILTIN_ROLES, ...customRoleRows().map(customRoleDefinition)];
}

export function roleDefinition(key) {
  const normalized = normalizeRoleKey(key);
  if (!normalized) return null;
  const builtin = BUILTIN_ROLES.find((r) => r.key === normalized);
  if (builtin) return builtin;
  const row = customRoleRows().find((r) => r.key === normalized);
  return row ? customRoleDefinition(row) : null;
}

export function staffRank(key) {
  return roleDefinition(key)?.rank ?? 0;
}

export function isStaff(userOrId) {
  const row = resolveUser(userOrId);
  if (!row) return false;
  return !!roleDefinition(row.role);
}

function resolveUser(userOrId) {
  if (!userOrId) return null;
  if (typeof userOrId === 'string') {
    return db.prepare('SELECT id, role, state FROM users WHERE id = ? AND deleted_at IS NULL').get(userOrId) || null;
  }
  return userOrId;
}

export function permissionsOf(userOrId) {
  const row = resolveUser(userOrId);
  if (!row || row.state !== 'active') return [];
  const def = roleDefinition(row.role);
  if (!def) return [];
  return def.perms;
}

export function hasPermission(userOrId, permission) {
  const perms = permissionsOf(userOrId);
  if (!perms.length) return false;
  if (perms.includes('*')) return true;
  return perms.includes(permission);
}

export function hasAnyPermission(userOrId, list = []) {
  return list.some((p) => hasPermission(userOrId, p));
}

/** Can `actorRole` change `targetRole` into `newRole`? Rank must strictly decrease. */
export function canAssignRole(actorRoleKey, targetRoleKey, newRoleKey) {
  const actor = normalizeRoleKey(actorRoleKey);
  const target = normalizeRoleKey(targetRoleKey);
  const next = normalizeRoleKey(newRoleKey);
  if (!actor) return { ok: false, reason: 'You do not have staff permissions.' };
  if (target === 'owner') return { ok: false, reason: 'The owner account cannot be changed by staff.' };
  if (next === 'owner' && actor !== 'owner') {
    return { ok: false, reason: 'Only the owner can assign the owner role.' };
  }
  if (actor === 'owner') return { ok: true };
  const actorRank = staffRank(actor);
  const targetRank = staffRank(target);
  const nextRank = next ? staffRank(next) : 0;
  if (target && targetRank >= actorRank) {
    return { ok: false, reason: 'You can only manage staff below your own rank.' };
  }
  if (next && nextRank >= actorRank) {
    return { ok: false, reason: 'You cannot grant a role equal to or above your own rank.' };
  }
  return { ok: true };
}

export function applyStaffRole(targetId, roleKey, actorId = null) {
  const normalized = normalizeRoleKey(roleKey);
  const def = normalized ? roleDefinition(normalized) : null;
  if (normalized && !def) throw Object.assign(new Error('That staff role does not exist.'), { status: 400 });
  const target = db.prepare('SELECT id, role FROM users WHERE id = ? AND deleted_at IS NULL').get(targetId);
  if (!target) throw Object.assign(new Error('User not found.'), { status: 404 });
  db.prepare('UPDATE users SET role = ?, staff_since = ? WHERE id = ?').run(
    def ? def.key : 'user',
    def ? now() : null,
    targetId
  );
  recordAudit({
    actorId,
    action: def ? 'staff.role.assign' : 'staff.role.remove',
    targetType: 'user',
    targetId,
    detail: { from: target.role, to: def ? def.key : 'user' },
  });
  customCache.at = 0;
  return db.prepare('SELECT id, username, role, staff_since FROM users WHERE id = ?').get(targetId);
}

export function createCustomRole({ key, label, perms, rank, color }, actorId = null) {
  const slug = String(key || label || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  if (!slug) throw Object.assign(new Error('Give the role a name.'), { status: 400 });
  if (BUILTIN_ROLES.some((r) => r.key === slug)) {
    throw Object.assign(new Error('That role name is reserved.'), { status: 409 });
  }
  const clean = (Array.isArray(perms) ? perms : []).filter((p) => PERMISSION_LABELS[p]);
  if (!clean.length) throw Object.assign(new Error('Select at least one permission.'), { status: 400 });
  const safeRank = Math.max(1, Math.min(95, Number(rank) || 25));
  try {
    db.prepare('INSERT INTO staff_roles_custom (key, label, perms, rank, color, created_at) VALUES (?,?,?,?,?,?)').run(
      slug,
      String(label || slug).slice(0, 40),
      JSON.stringify(clean),
      safeRank,
      color || '#7c8cff',
      now()
    );
  } catch {
    throw Object.assign(new Error('A role with that name already exists.'), { status: 409 });
  }
  customCache.at = 0;
  recordAudit({ actorId, action: 'staff.role.create', targetType: 'role', targetId: slug, detail: { label, perms: clean } });
  return roleDefinition(slug);
}

export function updateCustomRole(key, { label, perms, rank, color }, actorId = null) {
  const existing = customRoleRows().find((r) => r.key === key);
  if (!existing) throw Object.assign(new Error('Custom role not found.'), { status: 404 });
  const clean = perms === undefined ? parsePerms(existing.perms) : (Array.isArray(perms) ? perms : []).filter((p) => PERMISSION_LABELS[p]);
  db.prepare('UPDATE staff_roles_custom SET label = ?, perms = ?, rank = ?, color = ? WHERE key = ?').run(
    label ? String(label).slice(0, 40) : existing.label,
    JSON.stringify(clean),
    rank === undefined ? existing.rank : Math.max(1, Math.min(95, Number(rank) || existing.rank)),
    color || existing.color || '#7c8cff',
    key
  );
  customCache.at = 0;
  recordAudit({ actorId, action: 'staff.role.update', targetType: 'role', targetId: key, detail: { perms: clean } });
  return roleDefinition(key);
}

export function deleteCustomRole(key, actorId = null) {
  const existing = customRoleRows().find((r) => r.key === key);
  if (!existing) throw Object.assign(new Error('Custom role not found.'), { status: 404 });
  db.prepare("UPDATE users SET role = 'user' WHERE role = ?").run(key);
  db.prepare('DELETE FROM staff_roles_custom WHERE key = ?').run(key);
  customCache.at = 0;
  recordAudit({ actorId, action: 'staff.role.delete', targetType: 'role', targetId: key });
  return { ok: true };
}

export function ownerExists() {
  return !!db.prepare("SELECT 1 FROM users WHERE role = 'owner' AND deleted_at IS NULL LIMIT 1").get();
}

/**
 * Guarantees the platform always has exactly one owner, and that the account
 * named by the server-side OWNER_EMAIL setting holds it.
 *
 * When OWNER_EMAIL is configured it is authoritative: the matching existing
 * account is promoted on every startup, and any other account holding the
 * owner role is demoted to a normal member so ownership can never be hijacked.
 * No account is ever created here - if the email does not match an existing
 * account we log it and leave ownership untouched for a human to resolve.
 *
 * When OWNER_EMAIL is not configured the existing owner is kept, or the oldest
 * established account is bootstrapped once.
 */
export function ensureOwner() {
  const configured = String(process.env.OWNER_EMAIL || '').trim().toLowerCase();

  if (configured) {
    const byEmail = db
      .prepare('SELECT id, email, username, role FROM users WHERE email = ? COLLATE NOCASE AND deleted_at IS NULL')
      .get(configured);

    if (!byEmail) {
      console.warn(
        `[staff] OWNER_EMAIL (${configured}) does not match any existing account. No owner was assigned and no account was created.`
      );
      return null;
    }

    const intruders = db
      .prepare("SELECT id FROM users WHERE role = 'owner' AND id <> ? AND deleted_at IS NULL")
      .all(byEmail.id);

    if (byEmail.role !== 'owner' || intruders.length) {
      const promote = db.transaction(() => {
        for (const row of intruders) {
          db.prepare("UPDATE users SET role = 'user' WHERE id = ?").run(row.id);
        }
        db.prepare("UPDATE users SET role = 'owner', staff_since = COALESCE(staff_since, ?) WHERE id = ?").run(
          now(),
          byEmail.id
        );
      });
      promote();
      const action = byEmail.role === 'owner' ? 'staff.owner.bootstrap' : 'staff.owner.transfer';
      console.log(
        `[staff] owner assigned from OWNER_EMAIL (${byEmail.id})` +
          (intruders.length ? `; demoted ${intruders.length} previous owner account(s)` : '')
      );
      recordAudit({
        actorId: null,
        action,
        targetType: 'user',
        targetId: byEmail.id,
        detail: { source: 'OWNER_EMAIL', demoted: intruders.map((r) => r.id) },
      });
      return { id: byEmail.id, email: byEmail.email, username: byEmail.username };
    }

    return { id: byEmail.id, email: byEmail.email, username: byEmail.username };
  }

  const existing = db
    .prepare("SELECT id, email, username FROM users WHERE role = 'owner' AND deleted_at IS NULL LIMIT 1")
    .get();
  if (existing) return existing;

  const oldest = db
    .prepare(
      `SELECT id, email, username FROM users
       WHERE deleted_at IS NULL AND state = 'active' AND onboarding_complete = 1 AND username IS NOT NULL
       ORDER BY created_at ASC LIMIT 1`
    )
    .get();
  if (oldest) {
    db.prepare("UPDATE users SET role = 'owner', staff_since = ? WHERE id = ?").run(now(), oldest.id);
    console.log(`[staff] bootstrapped owner from the oldest account (${oldest.id})`);
    recordAudit({ actorId: null, action: 'staff.owner.bootstrap', targetType: 'user', targetId: oldest.id, detail: { source: 'oldest-account' } });
    return oldest;
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Audit log
 * ------------------------------------------------------------------ */

let auditColumns = null;

function auditColumnNames() {
  if (!auditColumns) {
    try {
      auditColumns = db.prepare('PRAGMA table_info(audit_log)').all().map((c) => c.name);
    } catch {
      auditColumns = [];
    }
  }
  return auditColumns;
}

export function recordAudit({ actorId = null, action, targetType = null, targetId = null, detail = null, ip = null }) {
  const cols = auditColumnNames();
  if (!cols.length) return null;
  const id = newId();
  const values = {
    id,
    actor_id: actorId,
    action,
    target_type: targetType,
    target_id: targetId,
    detail: typeof detail === 'string' ? detail : JSON.stringify(detail ?? null),
    created_at: now(),
    ip,
  };
  const keys = Object.keys(values).filter((k) => cols.includes(k));
  try {
    db.prepare(`INSERT INTO audit_log (${keys.join(',')}) VALUES (${keys.map(() => '?').join(',')})`).run(
      ...keys.map((k) => values[k])
    );
  } catch {
    /* Auditing must never break the request it records. */
  }
  return id;
}

export function auditEntries({ limit = 50, offset = 0, action = null } = {}) {
  const cols = auditColumnNames();
  if (!cols.length) return [];
  const where = action ? 'WHERE action LIKE ?' : '';
  const params = action ? [`${action}%`, limit, offset] : [limit, offset];
  return db
    .prepare(`SELECT * FROM audit_log ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params);
}
