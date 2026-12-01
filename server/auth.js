import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { db, now, newId } from './db.js';
import { fail, HttpError } from './lib.js';
import { hasPermission, PERMISSIONS } from './roles.js';
import { verifyUserCode } from './totp.js';

export const SESSION_COOKIE = 'sq_session';
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

export const hashPassword = (password) => bcrypt.hashSync(password, 11);
export const verifyPassword = (password, hash) => bcrypt.compareSync(password, hash || '');
export const randomToken = () => crypto.randomBytes(32).toString('base64url');

const isSecure = (req) =>
  req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';

export function setSessionCookie(req, res, token) {
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isSecure(req),
    maxAge: SESSION_MS,
    path: '/',
  });
}

export function clearSessionCookie(req, res) {
  res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax', secure: isSecure(req) });
}

export function createSession(req, res, userId) {
  const token = randomToken();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at, user_agent) VALUES (?,?,?,?,?)').run(
    token,
    userId,
    now(),
    now() + SESSION_MS,
    String(req.headers['user-agent'] || '').slice(0, 200)
  );
  setSessionCookie(req, res, token);
  return token;
}

export function sessionUserFromToken(token) {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT u.*, s.token AS session_token, s.expires_at
       FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token = ? AND s.expires_at > ? AND u.deleted_at IS NULL`
    )
    .get(token, now());
  return row || null;
}

export function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

const lastSeenWrites = new Map();

export function attachUser(req, res, next) {
  const token = req.cookies?.[SESSION_COOKIE];
  const user = sessionUserFromToken(token);
  req.sessionToken = token || null;
  req.user = user || null;
  if (user) {
    const stamp = lastSeenWrites.get(user.id) || 0;
    if (Date.now() - stamp > 45_000) {
      lastSeenWrites.set(user.id, Date.now());
      db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
    }
  }
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'You need to sign in to do that.' });
  if (req.user.state === 'banned') {
    return res.status(403).json({ error: 'This account has been banned.', code: 'banned' });
  }
  return next();
}

export function requireActive(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'You need to sign in to do that.' });
  if (req.user.state === 'banned') return res.status(403).json({ error: 'This account has been banned.', code: 'banned' });
  if (req.user.state === 'suspended') {
    return res.status(403).json({
      error: 'This account is suspended. Contact support if you believe this is a mistake.',
      code: 'suspended',
    });
  }
  return next();
}

export function requireAdmin(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'You need to sign in to do that.' });
  if (!hasPermission(req.user, PERMISSIONS.adminAccess)) {
    return res.status(403).json({ error: 'Staff access required.' });
  }
  return next();
}

/** Server-side permission gate — never rely on the interface hiding a control. */
export function requirePermission(permission) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'You need to sign in to do that.' });
    if (req.user.state !== 'active') {
      return res.status(403).json({ error: 'This account cannot use staff tools.' });
    }
    if (!hasPermission(req.user, permission)) {
      return res.status(403).json({ error: 'You do not have permission to do that.', code: 'forbidden' });
    }
    return next();
  };
}

export function assertSameUser(req, userId) {
  if (!req.user || req.user.id !== userId) throw new HttpError(403, 'You can only change your own account.');
}

export function generateTemporaryPassword() {
  return `SQ-${crypto.randomBytes(9).toString('base64url')}`;
}

export function cleanupSessions() {
  db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(now());
}

export { fail, newId };
