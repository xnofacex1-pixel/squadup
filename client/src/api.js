const BASE = '/api';

export class ApiError extends Error {
  constructor(message, status, payload) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.payload = payload;
  }
}

function buildQuery(params) {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '') continue;
    search.set(key, String(value));
  }
  const qs = search.toString();
  return qs ? `?${qs}` : '';
}

async function request(path, { method = 'GET', body, form, signal, query } = {}) {
  const options = { method, credentials: 'same-origin', signal, headers: {} };
  if (form) {
    options.body = form;
  } else if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json';
    options.body = JSON.stringify(body);
  }
  let res;
  try {
    res = await fetch(`${BASE}${path}${buildQuery(query)}`, options);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw new ApiError('Network request failed. Check your connection and try again.', 0);
  }
  const text = await res.text();
  let payload = null;
  if (text) {
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { error: text.slice(0, 300) };
    }
  }
  if (!res.ok) {
    const message = payload?.error || `Request failed (${res.status}).`;
    throw new ApiError(message, res.status, payload);
  }
  return payload ?? {};
}

export const api = {
  get: (path, query, options) => request(path, { ...options, query }),
  post: (path, body, options) => request(path, { ...options, method: 'POST', body }),
  patch: (path, body, options) => request(path, { ...options, method: 'PATCH', body }),
  put: (path, body, options) => request(path, { ...options, method: 'PUT', body }),
  del: (path, body, options) => request(path, { ...options, method: 'DELETE', body }),
  upload: (path, form, options) => request(path, { ...options, method: 'POST', form }),
};

export function errorMessage(err, fallback = 'Something went wrong.') {
  if (!err) return fallback;
  if (err instanceof ApiError) return err.message;
  return err.message || fallback;
}

/* ---------------- domain helpers ---------------- */

export const authApi = {
  me: () => api.get('/auth/me'),
  signup: (body) => api.post('/auth/signup', body),
  login: (body) => api.post('/auth/login', body),
  logout: () => api.post('/auth/logout'),
  usernameAvailable: (username) => api.get('/auth/username-available', { username }),
  onboarding: (body) => api.post('/auth/onboarding', body),
  verifyEmail: (token) => api.post('/auth/verify-email', { token }),
  resendVerification: () => api.post('/auth/resend-verification'),
  forgotPassword: (email) => api.post('/auth/forgot-password', { email }),
  resetPassword: (body) => api.post('/auth/reset-password', body),
  changePassword: (body) => api.post('/auth/change-password', body),
  changeEmail: (body) => api.post('/auth/change-email', body),
  deleteAccount: (body) => api.del('/auth/account', body),
};

export const metaApi = {
  load: () => api.get('/meta'),
};

export const usersApi = {
  search: (query) => api.get('/users', query),
  dashboard: () => api.get('/users/me/dashboard'),
  mySquads: () => api.get('/users/me/squads'),
  myCommunities: () => api.get('/users/me/communities'),
  invitations: () => api.get('/users/me/invitations'),
  settings: () => api.get('/users/me/settings'),
  saveSettings: (body) => api.patch('/users/me/settings', body),
  updateMe: (body) => api.patch('/users/me', body),
  setGames: (body) => api.put('/users/me/games', body),
  uploadAvatar: (file) => {
    const form = new FormData();
    form.append('image', file);
    return api.upload('/users/me/avatar', form);
  },
  profile: (id) => api.get(`/users/${encodeURIComponent(id)}`),
  activity: (id) => api.get(`/users/${encodeURIComponent(id)}/activity`),
};

export const friendsApi = {
  list: () => api.get('/friends'),
  activity: () => api.get('/friends/activity'),
  request: (body) => api.post('/friends/requests', body),
  accept: (id) => api.post(`/friends/requests/${id}/accept`),
  decline: (id) => api.post(`/friends/requests/${id}/decline`),
  cancel: (id) => api.del(`/friends/requests/${id}`),
  remove: (userId) => api.del(`/friends/${userId}`),
  block: (userId) => api.post(`/friends/block/${userId}`),
  unblock: (userId) => api.del(`/friends/block/${userId}`),
  relationship: (userId) => api.get(`/friends/relationship/${userId}`),
};

export const notificationsApi = {
  list: () => api.get('/notifications'),
  read: (id) => api.post(`/notifications/${id}/read`),
  readAll: () => api.post('/notifications/read-all'),
  remove: (id) => api.del(`/notifications/${id}`),
  clear: () => api.del('/notifications'),
};

export const squadsApi = {
  list: (query) => api.get('/squads', query),
  create: (body) => api.post('/squads', body),
  get: (id) => api.get(`/squads/${id}`),
  update: (id, body) => api.patch(`/squads/${id}`, body),
  remove: (id) => api.del(`/squads/${id}`),
  join: (id) => api.post(`/squads/${id}/join`),
  leave: (id) => api.post(`/squads/${id}/leave`),
  invite: (id, body) => api.post(`/squads/${id}/invite`, body),
  pendingInvites: () => api.get('/squads/invitations/pending'),
  acceptInvite: (id) => api.post(`/squads/invitations/${id}/accept`),
  declineInvite: (id) => api.post(`/squads/invitations/${id}/decline`),
  removeMember: (id, userId) => api.del(`/squads/${id}/members/${userId}`),
  setMemberRole: (id, userId, role) => api.patch(`/squads/${id}/members/${userId}`, { role }),
  announce: (id, body) => api.post(`/squads/${id}/announcements`, { body }),
  deleteAnnouncement: (id, announcementId) => api.del(`/squads/${id}/announcements/${announcementId}`),
  uploadImage: (id, file) => {
    const form = new FormData();
    form.append('image', file);
    return api.upload(`/squads/${id}/image`, form);
  },
  voice: (id) => api.get(`/squads/${id}/voice`),
};

export const conversationsApi = {
  list: (query) => api.get('/conversations', query),
  unread: () => api.get('/conversations/unread'),
  create: (body) => api.post('/conversations', body),
  get: (id) => api.get(`/conversations/${id}`),
  messages: (id, query) => api.get(`/conversations/${id}/messages`, query),
  send: (id, body) => api.post(`/conversations/${id}/messages`, body),
  read: (id) => api.post(`/conversations/${id}/read`),
  typing: (id) => api.post(`/conversations/${id}/typing`),
  remove: (id) => api.del(`/conversations/${id}`),
  deleteMessage: (id, messageId) => api.del(`/conversations/${id}/messages/${messageId}`),
  uploadAttachment: (file) => {
    const form = new FormData();
    form.append('attachment', file);
    return api.upload('/conversations/attachments', form);
  },
};

export const communitiesApi = {
  list: (query) => api.get('/communities', query),
  create: (body) => api.post('/communities', body),
  get: (id) => api.get(`/communities/${id}`),
  update: (id, body) => api.patch(`/communities/${id}`, body),
  remove: (id) => api.del(`/communities/${id}`),
  join: (id) => api.post(`/communities/${id}/join`),
  leave: (id) => api.post(`/communities/${id}/leave`),
  invite: (id, body) => api.post(`/communities/${id}/invite`, body),
  pendingInvites: () => api.get('/communities/invitations/pending'),
  acceptInvite: (id) => api.post(`/communities/invitations/${id}/accept`),
  declineInvite: (id) => api.post(`/communities/invitations/${id}/decline`),
  setMemberRole: (id, userId, role) => api.patch(`/communities/${id}/members/${userId}`, { role }),
  removeMember: (id, userId) => api.del(`/communities/${id}/members/${userId}`),
  createChannel: (id, body) => api.post(`/communities/${id}/channels`, body),
  updateChannel: (channelId, body) => api.patch(`/communities/channels/${channelId}`, body),
  deleteChannel: (channelId) => api.del(`/communities/channels/${channelId}`),
  uploadIcon: (id, file) => {
    const form = new FormData();
    form.append('image', file);
    return api.upload(`/communities/${id}/icon`, form);
  },
  messages: (channelId, query) => api.get(`/communities/channels/${channelId}/messages`, query),
  sendMessage: (channelId, body) => api.post(`/communities/channels/${channelId}/messages`, body),
  typing: (channelId) => api.post(`/communities/channels/${channelId}/typing`),
  deleteMessage: (messageId) => api.del(`/communities/channels/messages/${messageId}`),
  pinMessage: (messageId) => api.post(`/communities/channels/messages/${messageId}/pin`),
  voice: (id) => api.get(`/communities/${id}/voice`),
};

export const gamesApi = {
  list: (query) => api.get('/games', query),
  mine: () => api.get('/games/mine'),
  detail: (slug) => api.get(`/games/${encodeURIComponent(slug)}`),
};

export const callsApi = {
  active: () => api.get('/calls/active'),
  history: () => api.get('/calls/history'),
  start: (body) => api.post('/calls', body),
  detail: (id) => api.get(`/calls/${id}`),
  accept: (id) => api.post(`/calls/${id}/accept`),
  decline: (id) => api.post(`/calls/${id}/decline`),
  leave: (id) => api.post(`/calls/${id}/leave`),
  end: (id) => api.post(`/calls/${id}/end`),
  invite: (id, userIds) => api.post(`/calls/${id}/invite`, { userIds }),
  setState: (id, body) => api.patch(`/calls/${id}/state`, body),
};

export const adminApi = {
  overview: () => api.get('/admin/overview'),
  users: (query) => api.get('/admin/users', query),
  setStatus: (id, body) => api.patch(`/admin/users/${id}/status`, body),
  setRole: (id, body) => api.patch(`/admin/users/${id}/role`, body),
  reports: (query) => api.get('/admin/reports', query),
  report: (id) => api.get(`/admin/reports/${id}`),
  updateReport: (id, body) => api.patch(`/admin/reports/${id}`, body),
  reportAction: (id, body) => api.post(`/admin/reports/${id}/action`, body),
  moderationLog: (query) => api.get('/admin/moderation-log', query),
};

export const supportApi = {
  faq: () => api.get('/support/faq'),
  createTicket: (body) => api.post('/support/tickets', body),
  tickets: () => api.get('/support/tickets'),
  ticket: (id) => api.get(`/support/tickets/${id}`),
  reply: (id, body) => api.post(`/support/tickets/${id}/replies`, { body }),
  setStatus: (id, body) => api.patch(`/support/tickets/${id}`, body),
};

export const reportsApi = {
  create: (body) => api.post('/reports', body),
  mine: () => api.get('/reports/mine'),
};

export const voiceApi = {
  state: (roomKey) => api.get(`/voice/${roomKey}`),
  join: (roomKey) => api.post(`/voice/${roomKey}/join`),
  leave: (roomKey) => api.post(`/voice/${roomKey}/leave`),
  setState: (roomKey, body) => api.patch(`/voice/${roomKey}/state`, body),
  signal: (roomKey, body) => api.post(`/voice/${roomKey}/signal`, body),
};

export const securityApi = {
  sessions: () => api.get('/security/sessions'),
  revokeSession: (id) => api.del(`/security/sessions/${encodeURIComponent(id)}`),
  revokeOthers: () => api.post('/security/sessions/revoke-others'),
  twoFactor: () => api.get('/security/2fa'),
  startTwoFactor: () => api.post('/security/2fa/setup'),
  enableTwoFactor: (body) => api.post('/security/2fa/enable', body),
  disableTwoFactor: (body) => api.post('/security/2fa/disable', body),
  backupCodes: () => api.post('/security/2fa/backup-codes'),
  setPresence: (body) => api.patch('/security/presence', body),
};

export const ownerApi = {
  me: () => api.get('/owner/me'),
  overview: () => api.get('/owner/overview'),
  members: (query) => api.get('/owner/members', query),
  member: (id) => api.get(`/owner/members/${id}`),
  setMemberState: (id, body) => api.post(`/owner/members/${id}/state`, body),
  warnMember: (id, body) => api.post(`/owner/members/${id}/warn`, body),
  noteMember: (id, body) => api.post(`/owner/members/${id}/note`, body),
  revokeSessions: (id) => api.post(`/owner/members/${id}/revoke-sessions`),
  staff: () => api.get('/owner/staff'),
  setRole: (id, role) => api.post(`/owner/staff/${id}/role`, { role }),
  setBadge: (id, badge) => api.patch(`/owner/staff/${id}/badge`, { badge }),
  roles: () => api.get('/owner/roles'),
  createRole: (body) => api.post('/owner/roles', body),
  updateRole: (key, body) => api.patch(`/owner/roles/${key}`, body),
  deleteRole: (key) => api.del(`/owner/roles/${key}`),
  audit: (query) => api.get('/owner/audit', query),
  warnings: () => api.get('/owner/warnings'),
  appeals: () => api.get('/owner/appeals'),
  submitAppeal: (body) => api.post('/owner/appeals', body),
  decideAppeal: (id, body) => api.patch(`/owner/appeals/${id}`, body),
  suggestions: () => api.get('/owner/suggestions'),
  reviewSuggestion: (id, status) => api.patch(`/owner/suggestions/${id}`, { status }),
  tickets: (query) => api.get('/owner/tickets', query),
  updateTicket: (id, body) => api.patch(`/owner/tickets/${id}`, body),
};
