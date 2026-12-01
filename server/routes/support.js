import express from 'express';
import { db, now, newId } from '../db.js';
import { fail, cleanText, requireText, oneOf, pageParams, paged, notify, rateLimit } from '../lib.js';
import { requireAuth } from '../auth.js';

const router = express.Router();

const STAFF = new Set(['owner', 'admin', 'moderator']);
const isStaff = (user) => !!user && STAFF.has(user.role);

const KINDS = ['account', 'bug', 'contact', 'security', 'report', 'other'];
const STATUSES = ['open', 'in_progress', 'resolved', 'closed'];

function ticketDTO(row, viewerId, staff) {
  return {
    id: row.id,
    kind: row.kind,
    subject: row.subject,
    body: row.body,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    email: staff ? row.email : undefined,
    mine: row.user_id === viewerId,
    authorName: row.user_id
      ? (() => {
          const u = db.prepare('SELECT username, display_name FROM users WHERE id = ?').get(row.user_id);
          return u ? u.display_name || u.username : null;
        })()
      : null,
    replies: db
      .prepare(
        `SELECT sr.*, u.username, u.display_name FROM support_replies sr LEFT JOIN users u ON u.id = sr.author_id
         WHERE sr.ticket_id = ? ORDER BY sr.created_at ASC`
      )
      .all(row.id)
      .map((reply) => ({
        id: reply.id,
        body: reply.body,
        isStaff: !!reply.is_staff,
        createdAt: reply.created_at,
        authorName: reply.is_staff ? 'SquadUp Support' : reply.display_name || reply.username || 'You',
      })),
  };
}

/* ------------------------------------------------------------------ *
 * Public help content
 * ------------------------------------------------------------------ */

const FAQ = [
  {
    id: 'account',
    question: 'How do I create a SquadUp account?',
    answer:
      'Choose Sign up, enter your email and a password, then complete the short onboarding wizard. You pick a unique username, upload a profile picture, select your games, platform, region and experience level.',
  },
  {
    id: 'friends',
    question: 'Why can I not send a friend request?',
    answer:
      'You can only have one pending request between two players at a time. If the other player has blocked you, or you have blocked them, requests are rejected by the server. You also cannot send a request to yourself.',
  },
  {
    id: 'privacy',
    question: 'Who can see my profile?',
    answer:
      'In Settings → Privacy you can make your profile public, visible to friends only, or private. You can also hide your online status, restrict who may send friend requests and who may message you.',
  },
  {
    id: 'squads',
    question: 'What is the difference between a squad and a community?',
    answer:
      'A squad is a small group of players built around one main game, with a member limit and roles. A community is a larger space with text and voice channels, rules and layered moderation roles.',
  },
  {
    id: 'voice',
    question: 'How does voice chat work?',
    answer:
      'Voice rooms use peer-to-peer WebRTC audio between browsers. Your microphone audio is sent directly to the other participants in the room; SquadUp only relays the connection signalling. Browsers require HTTPS (or localhost) and microphone permission.',
  },
  {
    id: 'email',
    question: 'I did not receive the verification or reset email.',
    answer:
      'Email delivery depends on the mail provider configured for this deployment. If mail is not configured, verification and reset links are written to the server log instead of being emailed. Ask an administrator to check the mail configuration.',
  },
  {
    id: 'data',
    question: 'Can I delete my account?',
    answer:
      'Yes. Settings → Account → Delete account removes your profile, messages you authored, memberships and friend connections. This cannot be undone.',
  },
  {
    id: 'safety',
    question: 'How do I report someone?',
    answer:
      'Every profile, message, squad and community has a report action. Reports go to the moderation queue where staff review the evidence and can warn, suspend or ban accounts.',
  },
];

router.get('/faq', (req, res) => res.json({ items: FAQ }));

/* ------------------------------------------------------------------ *
 * Tickets
 * ------------------------------------------------------------------ */

router.post('/tickets', rateLimit({ windowMs: 60 * 60_000, max: 8 }), (req, res) => {
  const kind = oneOf(req.body?.kind, KINDS, 'kind', 'contact');
  const subject = requireText(req.body?.subject, { max: 140, field: 'Subject', min: 4 });
  const body = requireText(req.body?.body, { max: 5000, field: 'Message', min: 10 });
  const email = req.user ? req.user.email : cleanText(req.body?.email || '', { max: 200, field: 'Email' });
  if (!req.user && !email) fail(400, 'Add an email address so we can reply to you.');
  const id = newId();
  const timestamp = now();
  db.prepare(
    'INSERT INTO support_tickets (id, user_id, email, kind, subject, body, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)'
  ).run(id, req.user?.id || null, email || null, kind, subject, body, 'open', timestamp, timestamp);
  res.status(201).json({ ticket: { id, kind, subject, status: 'open', createdAt: timestamp } });
});

router.get('/tickets', requireAuth, (req, res) => {
  const { page, limit, offset } = pageParams(req.query, 20);
  const staff = isStaff(req.user);
  const onlyMine = req.query.scope !== 'all' || !staff;
  const where = onlyMine ? 'WHERE user_id = ?' : '';
  const params = onlyMine ? [req.user.id] : [];
  const total = db.prepare(`SELECT COUNT(*) AS c FROM support_tickets ${where}`).get(...params).c;
  const rows = db
    .prepare(`SELECT * FROM support_tickets ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);
  res.json(paged(rows.map((row) => ticketDTO(row, req.user.id, staff)), total, page, limit));
});

router.get('/tickets/:id', requireAuth, (req, res) => {
  const row = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(req.params.id);
  if (!row) fail(404, 'Ticket not found.');
  const staff = isStaff(req.user);
  if (!staff && row.user_id !== req.user.id) fail(403, 'You cannot view this ticket.');
  res.json({ ticket: ticketDTO(row, req.user.id, staff) });
});

router.post('/tickets/:id/replies', requireAuth, rateLimit({ windowMs: 60_000, max: 20 }), (req, res) => {
  const row = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(req.params.id);
  if (!row) fail(404, 'Ticket not found.');
  const staff = isStaff(req.user);
  if (!staff && row.user_id !== req.user.id) fail(403, 'You cannot reply to this ticket.');
  const body = requireText(req.body?.body, { max: 5000, field: 'Reply', min: 2 });
  const id = newId();
  db.transaction(() => {
    db.prepare('INSERT INTO support_replies (id, ticket_id, author_id, body, is_staff, created_at) VALUES (?,?,?,?,?,?)').run(
      id,
      row.id,
      req.user.id,
      body,
      staff ? 1 : 0,
      now()
    );
    db.prepare('UPDATE support_tickets SET updated_at = ?, status = ? WHERE id = ?').run(
      now(),
      staff ? 'in_progress' : row.status === 'closed' ? 'open' : row.status,
      row.id
    );
  });
  if (staff && row.user_id) {
    notify(row.user_id, {
      type: 'moderation',
      title: 'Support replied to your ticket',
      body: subject(body),
      link: '/support',
      actorId: req.user.id,
    });
  }
  const fresh = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(row.id);
  res.status(201).json({ ticket: ticketDTO(fresh, req.user.id, staff) });
});

router.patch('/tickets/:id', requireAuth, (req, res) => {
  if (!isStaff(req.user)) fail(403, 'Only staff can change ticket status.');
  const row = db.prepare('SELECT * FROM support_tickets WHERE id = ?').get(req.params.id);
  if (!row) fail(404, 'Ticket not found.');
  const status = oneOf(req.body?.status, STATUSES, 'status');
  db.prepare('UPDATE support_tickets SET status = ?, updated_at = ? WHERE id = ?').run(status, now(), row.id);
  if (row.user_id) {
    notify(row.user_id, {
      type: 'moderation',
      title: `Support ticket ${status.replace('_', ' ')}`,
      body: row.subject,
      link: '/support',
      actorId: req.user.id,
    });
  }
  res.json({ ok: true });
});

function subject(text) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  return clean.length > 120 ? `${clean.slice(0, 117)}...` : clean;
}

export default router;
