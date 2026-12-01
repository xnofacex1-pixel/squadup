/**
 * End-to-end API workflow test for SquadUp.
 *
 * Boots the real server on a throwaway DATA_DIR, then drives the product
 * workflows the way the client does: registration, onboarding, discovery,
 * friend requests, messaging, squads, communities, channel chat,
 * notifications, privacy, blocking, reporting, admin moderation and
 * persistence across a restart.
 *
 * Run with: node server/tests/e2e.test.js
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const PORT = Number(process.env.E2E_PORT || 4517);
const BASE = `http://127.0.0.1:${PORT}`;
const DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'squadup-e2e-'));
const OWNER = { email: 'owner-e2e@squadup.test', password: 'OwnerPass!2345' };

let passed = 0;
let serverLog = '';
const failures = [];

function ok(condition, label, detail) {
  if (condition) {
    passed += 1;
    console.log(`PASS  ${label}`);
    return true;
  }
  failures.push(label + (detail ? ` — ${detail}` : ''));
  console.log(`FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  return false;
}

function eq(actual, expected, label) {
  return ok(
    JSON.stringify(actual) === JSON.stringify(expected),
    label,
    `expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`
  );
}

/* ---------------------------------------------------------------- *
 * Tiny HTTP client with its own cookie jar (one per account)
 * ---------------------------------------------------------------- */

class Client {
  constructor(name) {
    this.name = name;
    this.cookies = new Map();
  }

  cookieHeader() {
    return [...this.cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  store(res) {
    const raw = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
    for (const line of raw) {
      const [pair] = line.split(';');
      const index = pair.indexOf('=');
      if (index === -1) continue;
      const key = pair.slice(0, index).trim();
      const value = pair.slice(index + 1).trim();
      if (!value || value === 'deleted') this.cookies.delete(key);
      else this.cookies.set(key, value);
    }
  }

  async request(method, url, body) {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const cookie = this.cookieHeader();
    if (cookie) headers.cookie = cookie;
    const res = await fetch(BASE + url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    this.store(res);
    const text = await res.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = { raw: text };
    }
    return { status: res.status, body: json };
  }

  get(url) {
    return this.request('GET', url);
  }

  post(url, body) {
    return this.request('POST', url, body ?? {});
  }

  patch(url, body) {
    return this.request('PATCH', url, body ?? {});
  }

  put(url, body) {
    return this.request('PUT', url, body ?? {});
  }

  del(url, body) {
    return this.request('DELETE', url, body ?? {});
  }
}

/* ---------------------------------------------------------------- *
 * Server lifecycle
 * ---------------------------------------------------------------- */

let server = null;

async function waitForReady(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return true;
    } catch {
      /* not up yet */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Server did not become ready in time.');
}

async function startServer() {
  server = spawn(process.execPath, ['server/index.js'], {
    env: {
      ...process.env,
      PORT: String(PORT),
      DATA_DIR,
      SEED_DEMO: 'true',
      SQUADUP_KEEP_TEST_ACCOUNTS: '1',
      OWNER_EMAIL: OWNER.email,
      OWNER_PASSWORD: OWNER.password,
      APP_URL: BASE,
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.on('data', (chunk) => {
    serverLog += chunk.toString();
  });
  server.stderr.on('data', (chunk) => {
    serverLog += chunk.toString();
  });
  try {
    await waitForReady();
  } catch (err) {
    console.error('--- server output ---\n' + serverLog.slice(-4000));
    throw err;
  }
  return serverLog;
}

async function stopServer() {
  if (!server) return;
  const done = new Promise((resolve) => server.once('exit', resolve));
  server.kill('SIGTERM');
  await Promise.race([done, new Promise((resolve) => setTimeout(resolve, 5000))]);
  server = null;
  await new Promise((resolve) => setTimeout(resolve, 400));
}

/* ---------------------------------------------------------------- *
 * Workflow
 * ---------------------------------------------------------------- */

const stamp = Date.now().toString(36);

async function signup(client, email) {
  const res = await client.post('/api/auth/signup', { email, password: 'TestPass!2345', acceptTerms: true });
  ok(res.status === 200 || res.status === 201, `signup ${email}`, `status ${res.status} ${JSON.stringify(res.body)}`);
  return res.body?.user || res.body;
}

async function onboard(client, user, username, meta) {
  const res = await client.post('/api/auth/onboarding', {
    username,
    displayName: username.toUpperCase(),
    bio: `E2E test profile for ${username}.`,
    region: meta.regions?.[0]?.value || 'na-east',
    platform: meta.platforms?.[0]?.value || 'pc',
    experience: meta.experienceLevels?.[1]?.value || 'intermediate',
    games: ['minecraft', 'valorant'],
    favoriteGame: 'minecraft',
  });
  ok(res.status === 200, `onboarding ${username}`, `status ${res.status} ${JSON.stringify(res.body)}`);
  return res.body?.user || res.body || user;
}

async function main() {
  await startServer();
  const anon = new Client('anon');

  const health = await anon.get('/api/health');
  ok(health.status === 200 && health.body?.ok === true, 'health endpoint responds');

  const metaRes = await anon.get('/api/meta');
  const meta = metaRes.body || {};
  ok(metaRes.status === 200 && Array.isArray(meta.games) && meta.games.length >= 10, 'game catalog is served');
  ok(Array.isArray(meta.regions) && meta.regions.length > 0, 'regions are served');

  const firstCategory = meta.reportCategories?.[0];
  const categoryValue = typeof firstCategory === 'string' ? firstCategory : firstCategory?.value || 'harassment';

  /* ---------------- accounts + onboarding ---------------- */
  const alice = new Client('alice');
  const bob = new Client('bob');
  const carol = new Client('carol');
  const aEmail = `alice-${stamp}@squadup.test`;
  const bEmail = `bob-${stamp}@squadup.test`;
  const cEmail = `carol-${stamp}@squadup.test`;

  await signup(alice, aEmail);
  await signup(bob, bEmail);
  await signup(carol, cEmail);

  const aUser = await onboard(alice, null, `alice${stamp}`, meta);
  const bUser = await onboard(bob, null, `bob${stamp}`, meta);
  const cUser = await onboard(carol, null, `carol${stamp}`, meta);
  ok(!!aUser?.id && !!bUser?.id && !!cUser?.id, 'onboarding returns the created profiles');

  const duplicate = await new Client('dup').post('/api/auth/signup', {
    email: aEmail,
    password: 'TestPass!2345',
    acceptTerms: true,
  });
  ok(duplicate.status === 409, 'duplicate email is rejected', `status ${duplicate.status}`);

  const weak = await new Client('weak').post('/api/auth/signup', { email: `weak-${stamp}@squadup.test`, password: 'short' });
  ok(weak.status === 400, 'weak password is rejected', `status ${weak.status}`);

  const takenName = await new Client('taken').post('/api/auth/onboarding', { username: `alice${stamp}` });
  ok(takenName.status === 401 || takenName.status === 409, 'anonymous onboarding is refused', `status ${takenName.status}`);

  /* ---------------- login / logout / session ---------------- */
  const relogin = new Client('alice2');
  const loginRes = await relogin.post('/api/auth/login', { email: aEmail, password: 'TestPass!2345' });
  ok(loginRes.status === 200, 'login with correct password works', `status ${loginRes.status}`);
  const me = await relogin.get('/api/auth/me');
  ok(me.body?.user?.username === `alice${stamp}`, 'session persists across requests');

  const badLogin = await new Client('bad').post('/api/auth/login', { email: aEmail, password: 'WrongPass!2345' });
  ok(badLogin.status === 401, 'wrong password is rejected', `status ${badLogin.status}`);

  const logout = await relogin.post('/api/auth/logout');
  ok(logout.status === 200, 'logout succeeds');
  const afterLogout = await relogin.get('/api/auth/me');
  ok(
    afterLogout.body?.user === null,
    'session is invalid after logout',
    JSON.stringify(afterLogout.body).slice(0, 120)
  );

  /* ---------------- password reset flow ---------------- */
  const forgot = await new Client('forgot').post('/api/auth/forgot-password', { email: aEmail });
  ok(forgot.status === 200, 'forgot-password accepts a known email', `status ${forgot.status}`);

  /* ---------------- player discovery ---------------- */
  const search = await alice.get(`/api/users?q=bob${stamp}`);
  ok(
    search.status === 200 && (search.body?.items || []).some((item) => item.username === `bob${stamp}`),
    'player search finds the new account'
  );
  const filtered = await alice.get('/api/users?game=minecraft&platform=pc');
  ok(filtered.status === 200 && Array.isArray(filtered.body?.items), 'player search honours game/platform filters');
  const selfExcluded = await alice.get('/api/users?limit=100');
  ok(
    !(selfExcluded.body?.items || []).some((item) => item.id === aUser.id),
    'player discovery excludes the current user'
  );

  /* ---------------- game library endpoints ---------------- */
  const catalog = await alice.get('/api/games');
  ok(
    catalog.status === 200 && (catalog.body?.items || []).length > 0 && typeof catalog.body?.total === 'number',
    'game library catalog returns real rows',
    `status ${catalog.status} items ${(catalog.body?.items || []).length}`
  );
  const popular = await alice.get('/api/games?sort=popular&limit=5');
  ok(
    popular.status === 200 && (popular.body?.items || []).length > 0 && popular.body.items.length <= 5,
    'game library supports sorting and pagination',
    `status ${popular.status}`
  );
  const vrOnly = await alice.get('/api/games?vr=only&limit=50');
  ok(
    vrOnly.status === 200 &&
      (vrOnly.body?.items || []).length > 0 &&
      vrOnly.body.items.every((game) => game.isVr === true),
    'VR filter returns only VR titles',
    `status ${vrOnly.status} items ${(vrOnly.body?.items || []).length}`
  );
  const myGames = await alice.get('/api/games/mine');
  ok(
    myGames.status === 200 && Array.isArray(myGames.body?.games),
    'my game library loads for the signed-in player',
    `status ${myGames.status}`
  );

  /* ---------------- friend requests ---------------- */
  const selfReq = await alice.post('/api/friends/requests', { userId: aUser.id });
  ok(selfReq.status === 400, 'cannot send a friend request to yourself', `status ${selfReq.status}`);

  const req1 = await alice.post('/api/friends/requests', { userId: bUser.id });
  ok(req1.status === 200 || req1.status === 201, 'friend request is created', `status ${req1.status}`);

  const req2 = await alice.post('/api/friends/requests', { userId: bUser.id });
  ok(req2.status === 409, 'duplicate friend request is rejected', `status ${req2.status}`);

  const bobFriends = await bob.get('/api/friends');
  const incoming = bobFriends.body?.incoming || [];
  ok(incoming.length === 1 && incoming[0].user?.id === aUser.id, 'recipient sees the incoming request');

  const acceptRes = await bob.post(`/api/friends/requests/${incoming[0].id}/accept`);
  ok(acceptRes.status === 200, 'friend request can be accepted', `status ${acceptRes.status}`);

  const aliceFriends = await alice.get('/api/friends');
  ok(
    (aliceFriends.body?.friends || []).some((friend) => friend.id === bUser.id),
    'friendship appears for both accounts'
  );

  /* ---------------- messaging ---------------- */
  const convRes = await alice.post('/api/conversations', { userId: bUser.id });
  const conversation = convRes.body?.conversation || convRes.body;
  ok(!!conversation?.id, 'direct conversation is created', JSON.stringify(convRes.body).slice(0, 160));

  const text = `Hey Bob, ready for a match? ${stamp}`;
  const sent = await alice.post(`/api/conversations/${conversation.id}/messages`, { body: text });
  ok(sent.status === 200 || sent.status === 201, 'message is sent', `status ${sent.status}`);

  const bobMessages = await bob.get(`/api/conversations/${conversation.id}/messages`);
  const items = bobMessages.body?.items || bobMessages.body?.messages || [];
  ok(items.some((item) => item.body === text), 'recipient reads the message back from the database');

  const unread = await bob.get('/api/conversations/unread');
  ok((unread.body?.count ?? unread.body?.unread ?? 0) >= 1, 'unread message count is reported');

  await bob.post(`/api/conversations/${conversation.id}/read`);
  const afterRead = await bob.get('/api/conversations/unread');
  ok((afterRead.body?.count ?? afterRead.body?.unread ?? 0) === 0, 'marking read clears the unread count');

  const stranger = await carol.get(`/api/conversations/${conversation.id}/messages`);
  ok(stranger.status === 403 || stranger.status === 404, 'outsiders cannot read a private conversation', `status ${stranger.status}`);

  const bobReply = await bob.post(`/api/conversations/${conversation.id}/messages`, { body: 'On my way.' });
  ok(bobReply.status === 200 || bobReply.status === 201, 'the other participant can reply');

  /* ---------------- squads ---------------- */
  const squadName = `Night Owls ${stamp}`;
  const squadRes = await alice.post('/api/squads', {
    name: squadName,
    description: 'Late-night ranked squad for testing.',
    gameSlug: 'valorant',
    region: meta.regions?.[0]?.value || 'na-east',
    maxMembers: 8,
    visibility: 'public',
  });
  const squad = squadRes.body?.squad || squadRes.body;
  ok(squadRes.status === 201 && !!squad?.id, 'squad is created', `status ${squadRes.status}`);
  ok(squad?.myRole === 'owner', 'creator becomes squad owner');

  const inviteRes = await alice.post(`/api/squads/${squad.id}/invite`, { userId: bUser.id });
  ok(inviteRes.status === 200 || inviteRes.status === 201, 'squad invitation is sent', `status ${inviteRes.status}`);

  const pending = await bob.get('/api/squads/invitations/pending');
  const invite = (pending.body?.items || []).find((item) => item.squadId === squad.id || item.squad?.id === squad.id);
  ok(!!invite, 'invited player sees the pending squad invitation');
  if (invite) {
    const acceptInvite = await bob.post(`/api/squads/invitations/${invite.id}/accept`);
    ok(acceptInvite.status === 200, 'squad invitation can be accepted', `status ${acceptInvite.status}`);
  }

  const squadDetail = await alice.get(`/api/squads/${squad.id}`);
  const members = squadDetail.body?.members || [];
  ok(members.some((member) => member.id === bUser.id), 'accepted member appears in the squad roster');

  const announce = await alice.post(`/api/squads/${squad.id}/announcements`, { body: 'Scrim at 9pm.' });
  ok(announce.status === 200 || announce.status === 201, 'owner can post a squad announcement');

  const memberAnnounce = await bob.post(`/api/squads/${squad.id}/announcements`, { body: 'I should not be able to post.' });
  ok(memberAnnounce.status === 403, 'regular members cannot post announcements', `status ${memberAnnounce.status}`);

  const outsiderSquad = await carol.get(`/api/squads/${squad.id}`);
  ok(outsiderSquad.status === 200, 'public squad detail is readable by other players');

  /* ---------------- communities + channels ---------------- */
  const communityName = `Test Guild ${stamp}`;
  const communityRes = await alice.post('/api/communities', {
    name: communityName,
    description: 'A community created by the end-to-end test.',
    visibility: 'public',
  });
  const community = communityRes.body?.community || communityRes.body;
  ok(communityRes.status === 201 && !!community?.id, 'community is created', `status ${communityRes.status}`);
  ok(community?.myRole === 'owner', 'creator becomes community owner');

  const channelRes = await alice.post(`/api/communities/${community.id}/channels`, {
    name: `general-${stamp}`,
    type: 'text',
    topic: 'General chat',
  });
  const channel = channelRes.body?.channel || channelRes.body;
  ok(channelRes.status === 201 && !!channel?.id, 'text channel is created', `status ${channelRes.status}`);

  const joinRes = await bob.post(`/api/communities/${community.id}/join`);
  ok(joinRes.status === 200, 'public community can be joined', `status ${joinRes.status}`);

  const chanMsg = await alice.post(`/api/communities/channels/${channel.id}/messages`, { body: `Welcome ${stamp}` });
  ok(chanMsg.status === 200 || chanMsg.status === 201, 'channel message is sent', `status ${chanMsg.status}`);

  const chanRead = await bob.get(`/api/communities/channels/${channel.id}/messages`);
  const chanItems = chanRead.body?.messages || chanRead.body?.items || [];
  ok(chanItems.some((item) => (item.body || '').includes(`Welcome ${stamp}`)), 'channel messages persist for members');

  const outsiderChan = await carol.get(`/api/communities/channels/${channel.id}/messages`);
  ok(outsiderChan.status === 403 || outsiderChan.status === 404, 'non-members cannot read channel history', `status ${outsiderChan.status}`);

  const badChannel = await bob.post(`/api/communities/${community.id}/channels`, { name: 'nope', type: 'text' });
  ok(badChannel.status === 403, 'members without permission cannot create channels', `status ${badChannel.status}`);

  /* ---------------- notifications ---------------- */
  const notifications = await bob.get('/api/notifications');
  ok((notifications.body?.items || []).length > 0, 'notifications are generated for events');
  const unreadBadge = notifications.body?.unread ?? 0;
  ok(unreadBadge > 0, 'notification badge count is reported');
  const readAll = await bob.post('/api/notifications/read-all');
  ok(readAll.status === 200, 'mark-all-as-read succeeds');
  const afterNotif = await bob.get('/api/notifications');
  ok((afterNotif.body?.unread ?? 0) === 0, 'notification count clears after marking read');

  /* ---------------- privacy settings ---------------- */
  const privateRes = await alice.patch('/api/users/me/settings', {
    privacy: { profileVisibility: 'private', showOnline: false, showGames: false },
  });
  ok(privateRes.status === 200, 'privacy settings save', `status ${privateRes.status}`);

  const privateView = await carol.get(`/api/users/${aUser.id}`);
  ok(privateView.status === 200 && privateView.body?.restricted === true, 'private profile is restricted for strangers');

  const friendView = await bob.get(`/api/users/${aUser.id}`);
  ok(friendView.status === 200 && friendView.body?.restricted !== true, 'friends still see the private profile');

  await alice.patch('/api/users/me/settings', {
    privacy: { profileVisibility: 'public', showOnline: true, showGames: true },
  });

  /* ---------------- blocking ---------------- */
  const blockRes = await alice.post(`/api/friends/block/${cUser.id}`);
  ok(blockRes.status === 200, 'a player can be blocked', `status ${blockRes.status}`);

  const blockedReq = await carol.post('/api/friends/requests', { userId: aUser.id });
  ok(blockedReq.status === 403, 'blocked player cannot send a friend request', `status ${blockedReq.status}`);

  const blockedMsg = await carol.post('/api/conversations', { userId: aUser.id });
  ok(blockedMsg.status === 403 || blockedMsg.status === 400, 'blocked player cannot open a conversation', `status ${blockedMsg.status}`);

  const blockedList = await alice.get('/api/friends');
  ok((blockedList.body?.blocked || []).some((row) => row.id === cUser.id), 'blocked player is listed');

  const unblock = await alice.del(`/api/friends/block/${cUser.id}`);
  ok(unblock.status === 200, 'a player can be unblocked', `status ${unblock.status}`);

  /* ---------------- reporting ---------------- */
  const reportRes = await carol.post('/api/reports', {
    targetType: 'profile',
    targetId: aUser.id,
    targetUserId: aUser.id,
    category: categoryValue,
    explanation: 'End-to-end test report for moderation review.',
  });
  ok(reportRes.status === 200 || reportRes.status === 201, 'a report can be submitted', `status ${reportRes.status}`);

  const selfReport = await alice.post('/api/reports', {
    targetType: 'profile',
    targetId: aUser.id,
    targetUserId: aUser.id,
    category: 'harassment',
    explanation: 'Reporting myself should fail.',
  });
  ok(selfReport.status === 400, 'cannot report yourself', `status ${selfReport.status}`);

  /* ---------------- admin / moderation ---------------- */
  const nonStaff = await alice.get('/api/admin/overview');
  ok(nonStaff.status === 403, 'non-staff cannot read admin data', `status ${nonStaff.status}`);

  const owner = new Client('owner');
  const ownerLogin = await owner.post('/api/auth/login', { email: OWNER.email, password: OWNER.password });
  ok(ownerLogin.status === 200, 'owner account signs in with configured credentials', `status ${ownerLogin.status}`);

  const ownerMe = await owner.get('/api/owner/me');
  ok(
    ownerMe.status === 200 && ownerMe.body?.isOwner === true && ownerMe.body?.role === 'owner',
    'configured OWNER_EMAIL account is recognised as the owner',
    `status ${ownerMe.status} ${JSON.stringify(ownerMe.body).slice(0, 200)}`
  );
  ok(
    Array.isArray(ownerMe.body?.permissions) && ownerMe.body.permissions.includes('*'),
    'owner account holds every owner permission',
    JSON.stringify(ownerMe.body?.permissions)
  );

  const ownerSections = await Promise.all([
    owner.get('/api/owner/overview'),
    owner.get('/api/owner/members'),
    owner.get('/api/owner/staff'),
    owner.get('/api/owner/roles'),
    owner.get('/api/owner/audit'),
    owner.get('/api/owner/tickets'),
  ]);
  ok(
    ownerSections.every((r) => r.status === 200),
    'owner can open every owner console section',
    ownerSections.map((r) => r.status).join(',')
  );

  const aliceOwnerMe = await alice.get('/api/owner/me');
  ok(aliceOwnerMe.body?.isOwner === false, 'a normal account is not the owner');
  const aliceOwnerOverview = await alice.get('/api/owner/overview');
  ok(
    aliceOwnerOverview.status === 403,
    'a normal account cannot read owner console data',
    `status ${aliceOwnerOverview.status}`
  );

  const overview = await owner.get('/api/admin/overview');
  ok(
    overview.status === 200 && (overview.body?.totals?.users ?? 0) >= 3,
    'admin overview reports real totals',
    `status ${overview.status} ${JSON.stringify(overview.body).slice(0, 200)}`
  );
  ok((overview.body?.totals?.pendingReports ?? 0) >= 1, 'submitted report reaches the moderation queue');

  const userSearch = await owner.get(`/api/admin/users?q=carol${stamp}`);
  const found = (userSearch.body?.items || []).find((row) => row.username === `carol${stamp}`);
  ok(!!found, 'admin can search accounts');

  const selfPromote = await alice.patch(`/api/admin/users/${aUser.id}/role`, { role: 'owner' });
  ok(selfPromote.status === 403, 'a normal user cannot grant themselves admin', `status ${selfPromote.status}`);

  const reports = await owner.get('/api/admin/reports?status=pending');
  const report = (reports.body?.items || [])[0];
  ok(!!report, 'pending report is listed for staff');

  if (report) {
    const detail = await owner.get(`/api/admin/reports/${report.id}`);
    ok(detail.status === 200 && !!detail.body?.report, 'report detail loads with evidence');

    const notes = await owner.patch(`/api/admin/reports/${report.id}`, {
      status: 'pending',
      internalNotes: 'Reviewed during e2e test.',
    });
    ok(notes.status === 200, 'internal moderation notes can be saved');

    const privateNotes = await carol.get(`/api/reports/mine`);
    ok(
      !JSON.stringify(privateNotes.body || {}).includes('Reviewed during e2e test.'),
      'internal notes are not exposed to reporters'
    );

    const action = await owner.post(`/api/admin/reports/${report.id}/action`, {
      action: 'warn',
      reason: 'E2E test warning.',
    });
    ok(action.status === 200, 'moderation action is applied', `status ${action.status}`);
  }

  const suspend = await owner.patch(`/api/admin/users/${cUser.id}/status`, {
    status: 'suspended',
    reason: 'End-to-end test suspension.',
  });
  ok(suspend.status === 200, 'account can be suspended', `status ${suspend.status}`);
  const carolAfter = await carol.get('/api/auth/me');
  ok(
    carolAfter.status === 401 || carolAfter.status === 403 || carolAfter.body?.user === null,
    'suspended account loses its session',
    `status ${carolAfter.status}`
  );
  const carolLogin = await new Client('carol2').post('/api/auth/login', { email: cEmail, password: 'TestPass!2345' });
  ok(carolLogin.status === 401 || carolLogin.status === 403, 'suspended account cannot sign in', `status ${carolLogin.status}`);

  const reinstate = await owner.patch(`/api/admin/users/${cUser.id}/status`, {
    status: 'active',
    reason: 'End-to-end test reinstatement.',
  });
  ok(reinstate.status === 200, 'account can be reinstated', `status ${reinstate.status}`);

  const log = await owner.get('/api/admin/moderation-log');
  ok((log.body?.items || []).length >= 1, 'administrative actions are logged');

  /* ---------------- support tickets ---------------- */
  const ticket = await alice.post('/api/support/tickets', {
    kind: 'bug',
    subject: 'E2E support ticket',
    body: 'Created by the end-to-end test to verify the support queue.',
  });
  ok(ticket.status === 200 || ticket.status === 201, 'support ticket is created', `status ${ticket.status}`);
  const tickets = await alice.get('/api/support/tickets');
  ok((tickets.body?.items || []).length >= 1, 'support ticket status is visible to its author');

  /* ---------------- persistence across restart ---------------- */
  await stopServer();
  await startServer();

  const returning = new Client('bob-again');
  const bobLogin = await returning.post('/api/auth/login', { email: bEmail, password: 'TestPass!2345' });
  ok(bobLogin.status === 200, 'account survives a server restart', `status ${bobLogin.status}`);

  const convs = await returning.get('/api/conversations');
  const conv = (convs.body?.items || []).find((row) => row.id === conversation.id);
  ok(!!conv, 'conversations survive a server restart');
  ok(
    (conv?.lastMessage?.body || '').includes('On my way.') || (conv?.lastMessage?.body || '').includes(text),
    'messages survive a server restart',
    JSON.stringify(conv?.lastMessage || null).slice(0, 160)
  );

  const squadAfter = await returning.get(`/api/squads/${squad.id}`);
  ok(
    (squadAfter.body?.members || []).some((member) => member.id === bUser.id),
    'squad membership survives a server restart'
  );

  /* ---------------- owner role is authoritative and persistent ---------------- */
  const intruderClient = new Client('intruder');
  const intruderEmail = `intruder-${stamp}@squadup.test`;
  const intruderUser = await signup(intruderClient, intruderEmail);
  await onboard(intruderClient, intruderUser, `intruder${stamp}`, {});

  await stopServer();
  {
    // Simulate an ownership hijack directly in the database, then restart:
    // the server must restore the configured OWNER_EMAIL account and demote
    // whoever else was marked as owner.
    const { execFileSync } = await import('node:child_process');
    const dbFile = path.join(DATA_DIR, 'squadup.db');
    execFileSync('sqlite3', [dbFile, `UPDATE users SET role = 'owner' WHERE email = '${intruderEmail}' COLLATE NOCASE;`]);
    execFileSync('sqlite3', [dbFile, `UPDATE users SET role = 'user' WHERE email = '${OWNER.email}' COLLATE NOCASE;`]);
  }
  await startServer();

  const ownerAfter = new Client('owner-after');
  const ownerRelogin = await ownerAfter.post('/api/auth/login', { email: OWNER.email, password: OWNER.password });
  ok(ownerRelogin.status === 200, 'owner account still signs in after a restart', `status ${ownerRelogin.status}`);
  const ownerMeAfter = await ownerAfter.get('/api/owner/me');
  ok(
    ownerMeAfter.body?.isOwner === true && ownerMeAfter.body?.role === 'owner',
    'owner role is restored from OWNER_EMAIL after a restart',
    JSON.stringify(ownerMeAfter.body || {}).slice(0, 200)
  );

  const intruderAfter = new Client('intruder-after');
  const intruderLogin = await intruderAfter.post('/api/auth/login', {
    email: intruderEmail,
    password: 'TestPass!2345',
  });
  ok(intruderLogin.status === 200, 'previously promoted account can still sign in', `status ${intruderLogin.status}`);
  const intruderMe = await intruderAfter.get('/api/owner/me');
  ok(
    intruderMe.body?.isOwner === false && intruderMe.body?.staff === false,
    'a foreign account cannot keep the owner role',
    JSON.stringify(intruderMe.body || {}).slice(0, 200)
  );
  const intruderOverview = await intruderAfter.get('/api/owner/overview');
  ok(
    intruderOverview.status === 403,
    'a demoted account loses owner console access',
    `status ${intruderOverview.status}`
  );

  /* ---------------- account deletion ---------------- */
  const del = await returning.del('/api/auth/account', {
    password: 'TestPass!2345',
    confirm: `bob${stamp}`,
  });
  ok(del.status === 200, 'account deletion succeeds', `status ${del.status}`);
  const gone = await new Client('bob-gone').post('/api/auth/login', { email: bEmail, password: 'TestPass!2345' });
  ok(gone.status === 401 || gone.status === 403, 'deleted account cannot sign in', `status ${gone.status}`);
}

main()
  .catch((err) => {
    failures.push(`unhandled error: ${err?.message || err}`);
    console.error(err);
  })
  .finally(async () => {
    await stopServer();
    fs.rmSync(DATA_DIR, { recursive: true, force: true });
    console.log(`\n${passed} checks passed, ${failures.length} failed`);
    if (failures.length) {
      console.log('\nFailures:');
      for (const failure of failures) console.log(` - ${failure}`);
      console.log('\n--- server log tail ---');
      console.log(serverLog.slice(-3000));
      process.exit(1);
    }
    process.exit(0);
  });
