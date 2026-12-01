import express from 'express';
import { db, now, newId } from '../db.js';
import {
  fail,
  validateEmail,
  validatePassword,
  validateUsername,
  cleanText,
  oneOf,
  userDTO,
  notify,
  rateLimit,
  REGIONS,
  PLATFORMS,
  EXPERIENCE_LEVELS,
} from '../lib.js';
import {
  createSession,
  destroySession,
  hashPassword,
  verifyPassword,
  requireAuth,
  requireActive,
  randomToken,
  SESSION_COOKIE,
} from '../auth.js';
import { sendMail, mailConfigured, appUrl } from '../mailer.js';
import { setUserGames } from '../query.js';
import { unreadNotificationCount, pendingRequestCount, unreadMessageCount } from '../query.js';

const router = express.Router();

const regionValues = REGIONS.map((r) => r.value);
const platformValues = PLATFORMS.map((p) => p.value);
const experienceValues = EXPERIENCE_LEVELS.map((e) => e.value);

const baseUrl = (req) => appUrl(req);

function publicSession(user, req, extra = {}) {
  const dto = userDTO(user, user.id);
  return {
    user: dto,
    needsOnboarding: !dto.onboardingComplete,
    counts: {
      notifications: unreadNotificationCount(user.id),
      friendRequests: pendingRequestCount(user.id),
      messages: unreadMessageCount(user.id),
    },
    mail: { configured: mailConfigured() },
    ...extra,
  };
}

/* ------------------------------------------------------------------ *
 * Sign up / sign in / sign out
 * ------------------------------------------------------------------ */

router.post(
  '/signup',
  rateLimit({ windowMs: 15 * 60_000, max: 25 }),
  async (req, res) => {
    const email = validateEmail(req.body?.email);
    const password = validatePassword(req.body?.password);
    const acceptedTerms = req.body?.acceptTerms !== false;
    if (!acceptedTerms) fail(400, 'You must accept the Terms of Service and Privacy Policy to continue.');

    const existing = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
    if (existing) fail(409, 'An account with that email already exists. Try signing in instead.');

    const id = newId();
    db.prepare(
      `INSERT INTO users (id, email, password_hash, username, display_name, role, state, onboarding_complete,
        email_verified, verify_token, created_at, last_seen)
       VALUES (?,?,?,NULL,NULL,'user','active',0,0,?,?,?)`
    ).run(id, email, hashPassword(password), randomToken(), now(), now());
    db.prepare('INSERT INTO user_settings (user_id) VALUES (?)').run(id);

    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
    createSession(req, res, id);

    const verifyToken = user.verify_token;
    const link = `${baseUrl(req)}/verify-email?token=${verifyToken}`;
    const delivery = await sendMail({
      to: email,
      subject: 'Verify your SquadUp email',
      text: `Welcome to SquadUp!\n\nConfirm your email address to secure your account:\n${link}\n\nIf you did not create this account you can ignore this message.`,
      html: `<p>Welcome to SquadUp!</p><p><a href="${link}">Verify your email address</a></p>`,
    });

    res.status(201).json(
      publicSession(user, req, {
        emailVerification: {
          delivered: delivery.delivered,
          reason: delivery.reason || null,
          link: delivery.delivered ? null : link,
        },
      })
    );
  }
);

router.post(
  '/login',
  rateLimit({ windowMs: 15 * 60_000, max: 25 }),
  (req, res) => {
    const email = validateEmail(req.body?.email);
    const password = String(req.body?.password || '');
    const user = db
      .prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE AND deleted_at IS NULL')
      .get(email);
    if (!user || !verifyPassword(password, user.password_hash)) {
      fail(401, 'Email or password is incorrect.');
    }
    if (user.state === 'banned') {
      fail(403, 'This account has been banned. Contact support if you believe this is a mistake.', { code: 'banned' });
    }
    if (user.state === 'suspended') {
      fail(403, 'This account is suspended. Contact support if you believe this is a mistake.', { code: 'suspended' });
    }
    db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), user.id);
    createSession(req, res, user.id);
    const fresh = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id);
    res.json(publicSession(fresh, req));
  }
);

router.post('/logout', (req, res) => {
  destroySession(req.sessionToken);
  res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax' });
  res.json({ ok: true });
});

router.get('/me', (req, res) => {
  if (!req.user) return res.json({ user: null, mail: { configured: mailConfigured() } });
  if (req.user.state === 'banned' || req.user.state === 'suspended') {
    return res.status(403).json({
      error: 'This account is not active. Contact support if you believe this is a mistake.',
      code: req.user.state,
    });
  }
  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json(publicSession(row, req));
});

/* ------------------------------------------------------------------ *
 * Onboarding + username
 * ------------------------------------------------------------------ */

router.get('/username-available', (req, res) => {
  const username = String(req.query.username || '').trim();
  if (!/^[a-zA-Z0-9_.]{3,20}$/.test(username)) {
    return res.json({ available: false, reason: 'invalid' });
  }
  const taken = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
  res.json({ available: !taken });
});

router.post('/onboarding', requireActive, (req, res) => {
  const username = validateUsername(req.body?.username);
  const displayName = cleanText(req.body?.displayName || username, { max: 40, field: 'Display name' });
  const bio = cleanText(req.body?.bio || '', { max: 400, field: 'Bio' });
  const region = oneOf(req.body?.region, regionValues, 'region', null);
  const platform = oneOf(req.body?.platform, platformValues, 'platform', null);
  const experience = oneOf(req.body?.experience, experienceValues, 'experience level', null);
  const avatarUrl = cleanText(req.body?.avatarUrl || '', { max: 300, field: 'Avatar' }) || null;
  const games = Array.isArray(req.body?.games) ? req.body.games.filter((g) => typeof g === 'string') : [];
  const favoriteGame = req.body?.favoriteGame ? String(req.body.favoriteGame) : null;

  const taken = db.prepare('SELECT id FROM users WHERE username = ? COLLATE NOCASE').get(username);
  if (taken && taken.id !== req.user.id) fail(409, 'That username is already taken.');

  db.prepare(
    `UPDATE users SET username = ?, display_name = ?, bio = ?, region = ?, platform = ?, experience = ?,
      avatar_url = COALESCE(?, avatar_url), onboarding_complete = 1
     WHERE id = ?`
  ).run(username, displayName, bio, region, platform, experience, avatarUrl, req.user.id);
  setUserGames(req.user.id, games, favoriteGame);

  notify(req.user.id, {
    type: 'system',
    title: 'Welcome to SquadUp',
    body: 'Your profile is ready. Find players, join a squad or start a conversation.',
    link: '/find-players',
  });

  const row = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  res.json(publicSession(row, req));
});

/* ------------------------------------------------------------------ *
 * Email verification + password recovery
 * ------------------------------------------------------------------ */

router.post('/verify-email', (req, res) => {
  const token = String(req.body?.token || '').trim();
  if (!token) fail(400, 'Verification token is missing.');
  const user = db.prepare('SELECT * FROM users WHERE verify_token = ?').get(token);
  if (!user) fail(400, 'That verification link is invalid or has already been used.');
  db.prepare('UPDATE users SET email_verified = 1, verify_token = NULL WHERE id = ?').run(user.id);
  notify(user.id, {
    type: 'security',
    title: 'Email verified',
    body: 'Your email address is now verified.',
    link: '/settings',
  });
  res.json({ ok: true, verified: true });
});

router.post('/resend-verification', requireActive, async (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (user.email_verified) return res.json({ ok: true, alreadyVerified: true });
  const token = user.verify_token || randomToken();
  db.prepare('UPDATE users SET verify_token = ? WHERE id = ?').run(token, user.id);
  const link = `${baseUrl(req)}/verify-email?token=${token}`;
  const delivery = await sendMail({
    to: user.email,
    subject: 'Verify your SquadUp email',
    text: `Confirm your email address:\n${link}`,
    html: `<p><a href="${link}">Verify your email address</a></p>`,
  });
  res.json({
    ok: true,
    emailVerification: { delivered: delivery.delivered, reason: delivery.reason || null, link: delivery.delivered ? null : link },
  });
});

router.post(
  '/forgot-password',
  rateLimit({ windowMs: 15 * 60_000, max: 10 }),
  async (req, res) => {
    const email = validateEmail(req.body?.email);
    const user = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE AND deleted_at IS NULL').get(email);
    let link = null;
    let delivered = false;
    if (user) {
      const token = randomToken();
      db.prepare('UPDATE users SET reset_token = ?, reset_expires = ? WHERE id = ?').run(
        token,
        now() + 60 * 60 * 1000,
        user.id
      );
      link = `${baseUrl(req)}/reset-password?token=${token}`;
      const result = await sendMail({
        to: user.email,
        subject: 'Reset your SquadUp password',
        text: `Reset your password within one hour:\n${link}\n\nIf you did not request this, you can ignore this email.`,
        html: `<p><a href="${link}">Reset your password</a> — this link expires in one hour.</p>`,
      });
      delivered = result.delivered;
    }
    res.json({
      ok: true,
      message: 'If an account exists for that email, a reset link has been sent.',
      delivery: delivered ? 'email' : mailConfigured() ? 'failed' : 'not_configured',
      resetLink: delivered || mailConfigured() ? null : link,
    });
  }
);

router.post(
  '/reset-password',
  rateLimit({ windowMs: 15 * 60_000, max: 15 }),
  (req, res) => {
    const token = String(req.body?.token || '').trim();
    const password = validatePassword(req.body?.password);
    const user = db.prepare('SELECT * FROM users WHERE reset_token = ?').get(token);
    if (!user) fail(400, 'That reset link is invalid. Request a new one from the sign-in page.');
    if (!user.reset_expires || user.reset_expires < now()) fail(400, 'That reset link has expired. Request a new one.');
    db.prepare('UPDATE users SET password_hash = ?, reset_token = NULL, reset_expires = NULL WHERE id = ?').run(
      hashPassword(password),
      user.id
    );
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    notify(user.id, {
      type: 'security',
      title: 'Password changed',
      body: 'Your password was reset and all other sessions were signed out.',
      link: '/settings',
      force: true,
    });
    res.json({ ok: true });
  }
);

router.post('/change-password', requireActive, (req, res) => {
  const currentPassword = String(req.body?.currentPassword || '');
  const newPassword = validatePassword(req.body?.newPassword);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(currentPassword, user.password_hash)) fail(400, 'Your current password is incorrect.');
  if (currentPassword === newPassword) fail(400, 'Choose a password that is different from your current one.');
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), user.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ? AND token <> ?').run(user.id, req.sessionToken || '');
  notify(user.id, {
    type: 'security',
    title: 'Password updated',
    body: 'Your password was changed. Other sessions have been signed out.',
    link: '/settings',
    force: true,
  });
  res.json({ ok: true });
});

router.post('/change-email', requireActive, async (req, res) => {
  const email = validateEmail(req.body?.email);
  const password = String(req.body?.password || '');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(password, user.password_hash)) fail(400, 'Your password is incorrect.');
  const taken = db.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(email);
  if (taken && taken.id !== user.id) fail(409, 'That email is already in use.');
  const token = randomToken();
  db.prepare('UPDATE users SET email = ?, email_verified = 0, verify_token = ? WHERE id = ?').run(email, token, user.id);
  const link = `${baseUrl(req)}/verify-email?token=${token}`;
  const delivery = await sendMail({
    to: email,
    subject: 'Confirm your new SquadUp email',
    text: `Confirm your new email address:\n${link}`,
    html: `<p><a href="${link}">Confirm your new email address</a></p>`,
  });
  res.json({
    ok: true,
    emailVerification: { delivered: delivery.delivered, reason: delivery.reason || null, link: delivery.delivered ? null : link },
  });
});

/* ------------------------------------------------------------------ *
 * Account deletion
 * ------------------------------------------------------------------ */

router.delete('/account', requireActive, (req, res) => {
  const password = String(req.body?.password || '');
  const confirm = String(req.body?.confirm || '');
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  if (!verifyPassword(password, user.password_hash)) fail(400, 'Your password is incorrect.');
  if (confirm !== user.username) fail(400, 'Type your username exactly to confirm deletion.');

  const anonEmail = `deleted-${user.id}@squadup.invalid`;
  db.transaction(() => {
    db.prepare(
      `UPDATE users SET deleted_at = ?, state = 'deleted', email = ?, username = NULL, display_name = 'Deleted player',
        bio = NULL, avatar_url = NULL, socials = NULL, gaming_ids = NULL, verify_token = NULL, reset_token = NULL
       WHERE id = ?`
    ).run(now(), anonEmail, user.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM squad_members WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM community_members WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM conversation_members WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM user_games WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM friend_requests WHERE from_id = ? OR to_id = ?').run(user.id, user.id);
    db.prepare('DELETE FROM friendships WHERE user_a = ? OR user_b = ?').run(user.id, user.id);
    db.prepare('DELETE FROM blocked_users WHERE blocker_id = ? OR blocked_id = ?').run(user.id, user.id);
    db.prepare('DELETE FROM notifications WHERE user_id = ?').run(user.id);
    db.prepare('DELETE FROM squad_invitations WHERE from_id = ? OR to_id = ?').run(user.id, user.id);
  });
  res.clearCookie(SESSION_COOKIE, { path: '/', httpOnly: true, sameSite: 'lax' });
  res.json({ ok: true });
});

export default router;
