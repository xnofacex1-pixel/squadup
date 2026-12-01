/**
 * ICE server configuration shared by voice rooms and calls.
 *
 * STUN only lets two browsers find each other. When both are behind symmetric
 * NAT or CGNAT (many mobile carriers, some corporate and hotel networks) the
 * media has to be relayed by a TURN server. The credentials for that relay are
 * kept on the server and fetched here at runtime, so no TURN key is ever baked
 * into the JavaScript bundle.
 *
 * If the endpoint is unreachable the client falls back to public STUN, which is
 * still correct for direct connections — it never reports a relay that is not
 * configured.
 */

const FALLBACK = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
];

let cached = null;
let info = null;
let inflight = null;

/** Synchronous accessor for code paths that cannot await (peer creation). */
export function iceServers() {
  return cached || FALLBACK;
}

/** true when the server supplied TURN credentials, false when only STUN, null when unknown. */
export function relayConfigured() {
  return info ? Boolean(info.turnConfigured) : null;
}

export function loadIceServers() {
  if (cached) return Promise.resolve(cached);
  if (!inflight) {
    inflight = fetch('/api/voice/ice', { credentials: 'same-origin' })
      .then((res) => {
        if (!res.ok) throw new Error(`ice ${res.status}`);
        return res.json();
      })
      .then((payload) => {
        const list = Array.isArray(payload?.iceServers)
          ? payload.iceServers.filter((server) => server && server.urls && server.urls.length)
          : [];
        cached = list.length ? list : FALLBACK;
        info = { turnConfigured: Boolean(payload?.turnConfigured) };
        return cached;
      })
      .catch(() => {
        cached = FALLBACK;
        info = { turnConfigured: false, degraded: true };
        return cached;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}
