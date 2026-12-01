export const PRESENCE = {
  online: { label: 'Online', color: 'ok' },
  away: { label: 'Away', color: 'warn' },
  busy: { label: 'Do not disturb', color: 'danger' },
  offline: { label: 'Offline', color: 'offline' },
};

export function initials(name = '') {
  const clean = String(name).replace(/[^a-zA-Z0-9 ]/g, ' ').trim();
  if (!clean) return '?';
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

export function timeAgo(input) {
  if (!input) return '';
  const ts = typeof input === 'number' ? input : new Date(input).getTime();
  if (!Number.isFinite(ts)) return '';
  const diff = Date.now() - ts;
  if (diff < 45_000) return 'just now';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `${weeks}w ago`;
  return formatDate(ts);
}

export function formatDate(input) {
  if (!input) return '';
  const d = new Date(typeof input === 'number' ? input : input);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatMonthYear(input) {
  if (!input) return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
}

export function formatTime(input) {
  if (!input) return '';
  const d = new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
}

export function dayLabel(input) {
  const d = new Date(input);
  const today = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  if (same(d, today)) return 'Today';
  const yesterday = new Date(today.getTime() - 86_400_000);
  if (same(d, yesterday)) return 'Yesterday';
  return d.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
}

export function compactNumber(n) {
  const value = Number(n) || 0;
  if (value < 1000) return String(value);
  if (value < 1_000_000) return `${(value / 1000).toFixed(value < 10_000 ? 1 : 0)}k`;
  return `${(value / 1_000_000).toFixed(1)}m`;
}

export const GAME_ACCENTS = {
  minecraft: '#4ade80',
  fortnite: '#a78bfa',
  roblox: '#f87171',
  valorant: '#fb7185',
  'counter-strike-2': '#fbbf24',
  'rocket-league': '#38bdf8',
  'call-of-duty': '#a3e635',
  'gta-v': '#34d399',
  vrchat: '#c084fc',
  'apex-legends': '#f97316',
  'overwatch-2': '#facc15',
  'league-of-legends': '#22d3ee',
};

export function gameColor(slug, fallback) {
  return GAME_ACCENTS[slug] || fallback || '#22d3ee';
}

export const PLATFORM_LABELS = {
  pc: 'PC',
  playstation: 'PlayStation',
  xbox: 'Xbox',
  switch: 'Switch',
  mobile: 'Mobile',
  vr: 'VR',
  crossplay: 'Cross-play',
};

export const EXPERIENCE_LABELS = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  competitive: 'Competitive',
  pro: 'Pro',
};

export const EXPERIENCE_TONE = {
  beginner: 'badge-ok',
  intermediate: 'badge-brand',
  advanced: 'badge-violet',
  competitive: 'badge-warn',
  pro: 'badge-danger',
};

export const ROLE_LABELS = {
  owner: 'Owner',
  admin: 'Admin',
  administrator: 'Administrator',
  moderator: 'Moderator',
  member: 'Member',
};

export const ROLE_TONE = {
  owner: 'badge-danger',
  admin: 'badge-violet',
  administrator: 'badge-violet',
  moderator: 'badge-brand',
  member: '',
};

export const REPORT_CATEGORIES = [
  { value: 'harassment', label: 'Harassment or bullying' },
  { value: 'hate', label: 'Hate speech' },
  { value: 'spam', label: 'Spam or advertising' },
  { value: 'cheating', label: 'Cheating or exploits' },
  { value: 'impersonation', label: 'Impersonation' },
  { value: 'sexual', label: 'Sexual or adult content' },
  { value: 'violence', label: 'Violence or threats' },
  { value: 'other', label: 'Something else' },
];

export function categoryLabel(value) {
  return REPORT_CATEGORIES.find((c) => c.value === value)?.label || value || 'Other';
}

export function pluralize(count, singular, plural) {
  return `${count} ${count === 1 ? singular : plural || `${singular}s`}`;
}

/* Aliases used by shared components */
export const formatRelative = timeAgo;
export const GAME_PLACEHOLDER = 'No favorite game yet';
