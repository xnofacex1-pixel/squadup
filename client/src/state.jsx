import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { api, authApi, metaApi } from './api.js';

const AppContext = createContext(null);

const FALLBACK_META = {
  games: [],
  regions: [],
  platforms: [],
  experienceLevels: [],
  reportCategories: [],
  mailConfigured: false,
};

function wsUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export function AppProvider({ children }) {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState(null);
  const [meta, setMeta] = useState(FALLBACK_META);
  const [online, setOnline] = useState(() => new Set());
  const [counts, setCounts] = useState({ notifications: 0, messages: 0, requests: 0, invites: 0 });
  const [connected, setConnected] = useState(false);
  const [realtimeTick, setRealtimeTick] = useState(0);

  const socketRef = useRef(null);
  const listeners = useRef(new Set());
  const reconnectTimer = useRef(null);
  const attempts = useRef(0);

  /* ---------------- session bootstrap ---------------- */

  const refreshMeta = useCallback(async () => {
    try {
      const data = await metaApi.load();
      setMeta({ ...FALLBACK_META, ...data });
    } catch {
      setMeta(FALLBACK_META);
    }
  }, []);

  const refreshCounts = useCallback(async () => {
    try {
      const [notif, conv] = await Promise.all([
        api.get('/notifications', { filter: 'unread', limit: 1 }),
        api.get('/conversations/unread'),
      ]);
      setCounts((prev) => ({
        ...prev,
        notifications: notif?.unread ?? 0,
        messages: conv?.count ?? conv?.unread ?? 0,
      }));
    } catch {
      /* Badges are cosmetic; leave previous values. */
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const res = await authApi.me();
      const me = res?.user ?? res ?? null;
      setUser(me && me.id ? me : null);
      if (me?.id) refreshCounts();
      return me && me.id ? me : null;
    } catch (err) {
      if (err?.status === 401) setUser(null);
      return null;
    }
  }, [refreshCounts]);

  useEffect(() => {
    let alive = true;
    (async () => {
      await Promise.all([refresh(), refreshMeta()]);
      if (alive) setBooting(false);
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---------------- realtime socket ---------------- */

  const emit = useCallback((message) => {
    for (const fn of listeners.current) {
      try {
        fn(message);
      } catch {
        /* A broken listener must not stop the others. */
      }
    }
  }, []);

  const subscribe = useCallback((handler) => {
    listeners.current.add(handler);
    return () => listeners.current.delete(handler);
  }, []);

  useEffect(() => {
    if (!user?.id) {
      socketRef.current?.close();
      socketRef.current = null;
      setConnected(false);
      return undefined;
    }

    let closed = false;

    const connect = () => {
      if (closed) return;
      let ws;
      try {
        ws = new WebSocket(wsUrl());
      } catch {
        return;
      }
      socketRef.current = ws;
      // Bridge for WebRTC signalling (calls.jsx) so it reuses this authenticated socket.
      window.__squadupSend = (payload) => {
        try {
          if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(payload));
        } catch {
          /* Socket closed; call code falls back to REST polling. */
        }
      };

      ws.onopen = () => {
        attempts.current = 0;
        setConnected(true);
      };
      ws.onclose = () => {
        setConnected(false);
        if (closed) return;
        attempts.current += 1;
        const delay = Math.min(15000, 800 * attempts.current);
        reconnectTimer.current = window.setTimeout(connect, delay);
      };
      ws.onerror = () => ws.close();
      ws.onmessage = (event) => {
        let data;
        try {
          data = JSON.parse(event.data);
        } catch {
          return;
        }
        const payload = data.payload ?? data;
        if (data.type === 'presence' || payload?.type === 'presence') {
          const { userId, online: isOnline } = payload;
          setOnline((prev) => {
            const next = new Set(prev);
            if (isOnline) next.add(userId);
            else next.delete(userId);
            return next;
          });
        }
        if (data.type === 'notification:new' || data.type === 'message:new' || data.type === 'conversation:new') {
          refreshCounts();
          setRealtimeTick((n) => n + 1);
        }
        emit({ ...data, payload });
      };
    };

    connect();

    return () => {
      closed = true;
      window.clearTimeout(reconnectTimer.current);
      socketRef.current?.close();
      socketRef.current = null;
      setConnected(false);
    };
  }, [emit, refreshCounts, user?.id]);

  /* ---------------- auth actions ---------------- */

  const login = useCallback(
    async (credentials) => {
      const res = await authApi.login(credentials);
      const me = res?.user ?? null;
      setUser(me);
      await Promise.all([refreshMeta(), refreshCounts()]);
      return me;
    },
    [refreshCounts, refreshMeta]
  );

  const signup = useCallback(async (body) => {
    const res = await authApi.signup(body);
    const me = res?.user ?? null;
    if (me) setUser(me);
    return me;
  }, []);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } finally {
      setUser(null);
      setCounts({ notifications: 0, messages: 0, requests: 0, invites: 0 });
      socketRef.current?.close();
    }
  }, []);

  const patchUser = useCallback((patch) => {
    setUser((prev) => (prev ? { ...prev, ...patch } : prev));
  }, []);

  const setPresence = useCallback((userId, isOnline) => {
    setOnline((prev) => {
      const next = new Set(prev);
      if (isOnline) next.add(userId);
      else next.delete(userId);
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({
      booting,
      user,
      meta,
      online,
      counts,
      setCounts,
      connected,
      realtimeTick,
      refresh,
      refreshMeta,
      refreshCounts,
      login,
      signup,
      logout,
      patchUser,
      subscribe,
      setPresence,
      games: meta.games || [],
      regions: meta.regions || [],
      platforms: meta.platforms || [],
      experienceLevels: meta.experienceLevels || [],
      reportCategories: meta.reportCategories || [],
    }),
    [
      booting,
      user,
      meta,
      online,
      counts,
      connected,
      realtimeTick,
      refresh,
      refreshMeta,
      refreshCounts,
      login,
      signup,
      logout,
      patchUser,
      subscribe,
      setPresence,
    ]
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}

export function usePresence(user) {
  const { online } = useApp();
  if (!user) return 'offline';
  if (user.id && online.has(user.id)) return 'online';
  return user.status || 'offline';
}
