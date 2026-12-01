import express from 'express';
import crypto from 'node:crypto';
import { db, now } from '../db.js';
import { fail, HttpError } from '../lib.js';
import { requireAuth, requireActive, hashPassword, verifyPassword } from '../auth.js';
import {
  generateSecret,
  otpauthUrl,
  generateBackupCodes,
  storeBackupCodes,
  verifyTotp,
  verifyUserCode,
  consumeBackupCode,
} from '../totp.js';

const router = express.Router();

const sha = (value) => crypto.createHash('sha256').update(String(value)).digest('hex');

function deviceLabel(userAgent = '') {
  const ua = String(userAgent);
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua)
    ? 'Edge'
    : /OPR\//.test(ua)
      ? 'Opera'
      : /Chrome\//.test(ua) && !/Chromium/.test(ua)
        ? 'Chrome'
        : /Firefox\//.test(ua)
          ? 'Firefox'
          : /Safari\//.test(ua)
            ? 'Safari'
            : 'Browser';
  const os = /Windows NT/.test(ua)
    ? 'Windows'
    : /iPhone|iPad|iPod/.test(ua)
      ? 'iOS'
      : /Android/.test(ua)
        ? 'Android'
        : /Mac OS X/.test(ua)
          ? 'macOS'
          : /Linux/.test(ua)
            ? 'Linux'
            : 'Unknown OS';
  return `${browser} on ${os}`;
}

/** Public id for a session row: a short hash of the session token. */
const sessionPublicId = (token) => sha(token).slice(0, 16);

/* ------------------------------------------------------------------ *
 * Session / device management
 * ------------------------------------------------------------------ */

router.get('/sessions', requireActive, (req, res) => {
  const rows = db
    .prepare('SELECT token, created_at, expires_at, user_agent, ip, last_used FROM sessions WHERE user_id = ? ORDER BY created_at DESC')
    .all(req.user.id);
  const current = req.sessionToken ? sessionPublicId(req.sessionToken) : null;
  res.json({
    sessions: rows.map((row) => ({
      id: sessionPublicId(row.token),
      device: deviceLabel(row.user_agent),
      ip: row.ip || null,
      createdAt: row.created_at,
      lastUsed: row.last_used || row.created_at,
      expiresAt: row.expires_at,
      current: sessionPublicId(row.token) === current,
    })),
    currentDevice: current ? deviceLabel(req.headers['user-agent'] || '') : null,
  });
});

router.delete('/sessions/:id', requireActive, (req, res) => {
  const target = String(req.params.id || '');
  const rows = db.prepare('SELECT token FROM sessions WHERE user_id = ?').all(req.user.id);
  const match = rows.find((row) => sessionPublicId(row.token) === target);
  if (!match) throw new HttpError(404, 'That session is no longer active.');
  const isCurrent = req.sessionToken === match.token;
  db.prepare('DELETE FROM sessions WHERE token = ?').run(match.token);
  res.json({ ok: true, signedOut: isCurrent });
});

router.post('/sessions/revoke-others', requireActive, (req, res) => {
  const keep = req.sessionToken || '';
  const result = db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(req.user.id, keep);
  res.json({ ok: true, revoked: result.changes || 0 });
});

/* ------------------------------------------------------------------ *
 * Optional two-factor authentication
 * ------------------------------------------------------------------ */

router.get('/2fa', requireActive, (req, res) => {
  const row = db.prepare('SELECT twofa_enabled, twofa_secret, twofa_backup FROM users WHERE id = ?').get(req.user.id);
  let backupLeft = 0;
  try {
    backupLeft = JSON.parse(row?.twofa_backup || '[]').length;
  } catch {
    backupLeft = 0;
  }
  res.json({ enabled: !!row?.twofa_enabled, backupCodesLeft: backupLeft });
});

router.post('/2fa/setup', requireActive, (req, res) => {
  const secret = generateSecret();
  db.prepare('UPDATE users SET twofa_secret = ?, twofa_enabled = 0 WHERE id = ?').run(secret, req.user.id);
  res.json({
    secret,
    otpauth: otpauthUrl({ secret, account: req.user.email || req.user.username }),
    manualEntry: secret.match(/.{1,4}/g)?.join(' ') || secret,
  });
});

router.post('/2fa/enable', requireActive, (req, res) => {
  const code = String(req.body?.code || '').trim();
  const row = db.prepare('SELECT twofa_secret FROM users WHERE id = ?').get(req.user.id);
  if (!row?.twofa_secret) throw new HttpError(400, 'Start two-factor setup first.');
  if (!verifyTotp(row.twofa_secret, code)) {
    throw new HttpError(400, 'That code did not match. Check your authenticator app and try again.');
  }
  const backupCodes = generateBackupCodes();
  db.prepare('UPDATE users SET twofa_enabled = 1, twofa_backup = ? WHERE id = ?').run(storeBackupCodes(backupCodes), req.user.id);
  res.json({ ok: true, enabled: true, backupCodes });
});

router.post('/2fa/disable', requireActive, (req, res) => {
  const password = String(req.body?.password || '');
  const row = db.prepare('SELECT password_hash, twofa_enabled, twofa_secret, twofa_backup FROM users WHERE id = ?').get(req.user.id);
  if (!row?.twofa_enabled) return res.json({ ok: true, enabled: false });
  if (!verifyPassword(password, row.password_hash)) throw new HttpError(401, 'Your password is incorrect.');
  const code = String(req.body?.code || '').trim();
  if (code && !verifyUserCode(row, code)) throw new HttpError(400, 'That authentication code is not valid.');
  db.prepare('UPDATE users SET twofa_enabled = 0, twofa_secret = NULL, twofa_backup = NULL WHERE id = ?').run(req.user.id);
  res.json({ ok: true, enabled: false });
});

router.post('/2fa/backup-codes', requireActive, (req, res) => {
  const password = String(req.body?.password || '');
  const row = db.prepare('SELECT password_hash, twofa_enabled FROM users WHERE id = ?').get(req.user.id);
  if (!row?.twofa_enabled) throw new HttpError(400, 'Two-factor authentication is not enabled.');
  if (!verifyPassword(password, row.password_hash)) throw new HttpError(401, 'Your password is incorrect.');
  const codes = generateBackupCodes();
  db.prepare('UPDATE users SET twofa_backup = ? WHERE id = ?').run(storeBackupCodes(codes), req.user.id);
  res.json({ ok: true, backupCodes: codes });
});

/* ------------------------------------------------------------------ *
 * Presence + custom status
 * ------------------------------------------------------------------ */

const PRESENCE_VALUES = new Set(['online', 'away', 'dnd', 'invisible']);

router.patch('/presence', requireActive, (req, res) => {
  const status = String(req.body?.status || '').toLowerCase();
  const custom = req.body?.customStatus === undefined ? undefined : String(req.body.customStatus || '').slice(0, 80);
  if (status && !PRESENCE_VALUES.has(status)) throw new HttpError(400, 'Choose a valid status.');
  if (status) db.prepare('UPDATE users SET status = ?, last_seen = ? WHERE id = ?').run(status, now(), req.user.id);
  if (custom !== undefined) db.prepare('UPDATE users SET custom_status = ? WHERE id = ?').run(custom || null, req.user.id);
  const row = db.prepare('SELECT status, custom_status FROM users WHERE id = ?').get(req.user.id);
  res.json({ ok: true, status: row.status, customStatus: row.custom_status });
});

/** Consumes a backup code so it cannot be reused. */
router.post('/2fa/use-backup', (req, res) => {
  const challengeId = String(req.body?.challengeId || '');
  const code = String(req.body?.code || '');
  const challenge = db.prepare('SELECT * FROM login_challenges WHERE id = ?').get(challengeId);
  if (!challenge || challenge.expires_at < Date.now()) throw new HttpError(400, 'That sign-in attempt expired. Start again.');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(challenge.user_id);
  const remaining = consumeBackupCode(user, code);
  if (!remaining) throw new HttpError(400, 'That backup code is not valid.');
  db.prepare('UPDATE users SET twofa_backup = ? WHERE id = ?').run(remaining, user.id);
  db.prepare('DELETE FROM login_challenges WHERE id = ?').run(challengeId);
  res.json({ ok: true });
});

export default router;
