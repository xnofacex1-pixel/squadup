import crypto from 'node:crypto';

/**
 * Minimal RFC 6238 TOTP implementation for optional two-factor authentication.
 * No third-party service or API key is involved: the secret stays server-side and
 * the user scans an otpauth:// URI with any authenticator app.
 */

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateSecret(bytes = 20) {
  const buf = crypto.randomBytes(bytes);
  let bits = '';
  for (const byte of buf) bits += byte.toString(2).padStart(8, '0');
  let out = '';
  for (let i = 0; i + 5 <= bits.length; i += 5) out += ALPHABET[parseInt(bits.slice(i, i + 5), 2)];
  return out;
}

function base32Decode(input) {
  const clean = String(input || '').toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = '';
  for (const char of clean) {
    const index = ALPHABET.indexOf(char);
    if (index === -1) continue;
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8), 2));
  return Buffer.from(bytes);
}

export function totpCode(secret, counter) {
  const key = base32Decode(secret);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 2 ** 32), 0);
  buf.writeUInt32BE(counter >>> 0, 4);
  const hmac = crypto.createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(binary % 1_000_000).padStart(6, '0');
}

/** Verifies a code allowing ±1 time step (30s) of clock drift. */
export function verifyTotp(secret, code, { window = 1, step = 30 } = {}) {
  const digits = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(digits) || !secret) return false;
  const counter = Math.floor(Date.now() / 1000 / step);
  for (let i = -window; i <= window; i += 1) {
    if (totpCode(secret, counter + i) === digits) return true;
  }
  return false;
}

export function otpauthUrl({ secret, account, issuer = 'SquadUp' }) {
  const label = encodeURIComponent(`${issuer}:${account || 'account'}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: 'SHA1',
    digits: '6',
    period: '30',
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

export function generateBackupCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i += 1) {
    const raw = crypto.randomBytes(5).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5, 10)}`);
  }
  return codes;
}

const hashBackup = (code) => crypto.createHash('sha256').update(String(code).trim().toUpperCase()).digest('hex');

export function storeBackupCodes(codes) {
  return JSON.stringify(codes.map(hashBackup));
}

/**
 * Accepts either a live TOTP code or one unused backup code.
 * Returns { ok, usedBackupIndex } so the caller can burn a used backup code.
 */
export function verifyUserCode(user, code) {
  if (!user) return false;
  if (user.twofa_secret && verifyTotp(user.twofa_secret, code)) return true;
  const raw = String(code || '').trim().toUpperCase();
  if (!raw) return false;
  let stored = [];
  try {
    stored = JSON.parse(user.twofa_backup || '[]');
  } catch {
    stored = [];
  }
  return Array.isArray(stored) && stored.includes(hashBackup(raw));
}

export function consumeBackupCode(user, code) {
  const raw = String(code || '').trim().toUpperCase();
  let stored = [];
  try {
    stored = JSON.parse(user.twofa_backup || '[]');
  } catch {
    stored = [];
  }
  const hashed = hashBackup(raw);
  if (!Array.isArray(stored) || !stored.includes(hashed)) return null;
  return JSON.stringify(stored.filter((h) => h !== hashed));
}
