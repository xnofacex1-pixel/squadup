import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Headphones, HeadphoneOff, Mic, MicOff, PhoneOff, Radio, ShieldAlert, Volume2 } from 'lucide-react';
import { voiceApi } from './api.js';
import { iceServers, loadIceServers, relayConfigured } from './ice.js';
import { Avatar, Badge, Button, Empty } from './ui.jsx';

const SPEAKING_THRESHOLD = 0.045;

/**
 * Peer-to-peer voice rooms.
 *
 * Audio never passes through the app server: it validates room membership,
 * relays SDP/ICE signalling over the authenticated socket, and broadcasts
 * mute/deafen/speaking state. Media flows directly between browsers over
 * WebRTC, so the connection state shown here is the real RTCPeerConnection
 * state — never a simulated indicator.
 */
export function useVoiceRoom({ roomKey, enabled = true, onError }) {
  const [status, setStatus] = useState('idle'); // idle | connecting | connected | error
  const [participants, setParticipants] = useState([]);
  const [muted, setMuted] = useState(false);
  const [deafened, setDeafened] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({});
  const [peerStates, setPeerStates] = useState({});

  const localStream = useRef(null);
  const peers = useRef(new Map());
  const audioEls = useRef(new Map());
  const audioCtx = useRef(null);
  const rafRef = useRef(0);
  const lastSent = useRef({ speaking: false, at: 0 });
  const roomRef = useRef(roomKey);
  const joinedRef = useRef(false);

  const reportError = useCallback(
    (message) => {
      setError(message);
      setStatus('error');
      onError?.(message);
    },
    [onError]
  );

  const sendSignal = useCallback(
    async (to, data) => {
      try {
        await voiceApi.signal(roomKey, { to, data });
      } catch (err) {
        // A peer that left mid-negotiation is expected; surface anything else.
        if (err?.status !== 404) reportError(err.message || 'Signalling failed.');
      }
    },
    [roomKey, reportError]
  );

  const attachRemote = useCallback((peerId, stream) => {
    setRemoteStreams((prev) => ({ ...prev, [peerId]: stream }));
    const el = audioEls.current.get(peerId);
    if (el && el.srcObject !== stream) {
      el.srcObject = stream;
      el.play().catch(() => {});
    }
  }, []);

  const createPeer = useCallback(
    (peerId, initiator) => {
      if (peers.current.has(peerId)) return peers.current.get(peerId);
      const pc = new RTCPeerConnection({ iceServers: iceServers() });
      peers.current.set(peerId, pc);

      localStream.current?.getTracks().forEach((track) => pc.addTrack(track, localStream.current));

      pc.onicecandidate = (event) => {
        if (event.candidate) sendSignal(peerId, { candidate: event.candidate });
      };
      pc.ontrack = (event) => attachRemote(peerId, event.streams[0]);
      pc.onconnectionstatechange = () => {
        if (['failed', 'closed'].includes(pc.connectionState)) {
          pc.close();
          peers.current.delete(peerId);
          setRemoteStreams((prev) => {
            const next = { ...prev };
            delete next[peerId];
            return next;
          });
        }
      };

      if (initiator) {
        pc.onnegotiationneeded = async () => {
          try {
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            await sendSignal(peerId, { sdp: pc.localDescription });
          } catch (err) {
            reportError(err.message || 'Could not start the audio connection.');
          }
        };
      }
      return pc;
    },
    [attachRemote, reportError, sendSignal]
  );

  /* ---- incoming signalling from the shared socket ---- */
  const handleSignal = useCallback(
    async (event) => {
      if (!joinedRef.current || event.roomKey !== roomRef.current) return;
      const from = event.from;
      const data = event.data || {};
      try {
        const pc = createPeer(from, false);
        if (data.sdp) {
          await pc.setRemoteDescription(data.sdp);
          if (data.sdp.type === 'offer') {
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await sendSignal(from, { sdp: pc.localDescription });
          }
        } else if (data.candidate) {
          await pc.addIceCandidate(data.candidate).catch(() => {});
        }
      } catch (err) {
        reportError(err.message || 'Voice negotiation failed.');
      }
    },
    [createPeer, reportError, sendSignal]
  );

  const handlePeerJoined = useCallback(
    async (event) => {
      if (!joinedRef.current || event.roomKey !== roomRef.current) return;
      if (event.userId === 'me') return;
      // Existing participants wait for the newcomer's offer.
      createPeer(event.userId, false);
    },
    [createPeer]
  );

  const handlePeerLeft = useCallback((event) => {
    if (event.roomKey !== roomRef.current) return;
    const pc = peers.current.get(event.userId);
    if (pc) {
      pc.close();
      peers.current.delete(event.userId);
    }
    setRemoteStreams((prev) => {
      const next = { ...prev };
      delete next[event.userId];
      return next;
    });
    setParticipants((prev) => prev.filter((p) => p.id !== event.userId));
    setPeerStates((prev) => {
      const next = { ...prev };
      delete next[event.userId];
      return next;
    });
  }, []);

  const handleRoomState = useCallback((event) => {
    if (event.roomKey !== roomRef.current) return;
    setPeerStates((prev) => ({
      ...prev,
      [event.userId]: { muted: event.muted, deafened: event.deafened, speaking: event.speaking },
    }));
  }, []);

  const applyParticipants = useCallback((list) => {
    if (!Array.isArray(list)) return;
    setParticipants(list);
    setPeerStates((prev) => {
      const next = { ...prev };
      for (const p of list) next[p.id] = { muted: p.muted, deafened: p.deafened, speaking: p.speaking };
      return next;
    });
  }, []);

  const handleVoiceEvent = useCallback(
    (message) => {
      switch (message.type) {
        case 'voice:joined':
          applyParticipants(message.payload?.participants || []);
          break;
        case 'voice:participants':
          applyParticipants(message.payload?.participants || []);
          break;
        case 'voice:signal':
          handleSignal(message.payload || message);
          break;
        case 'voice:peer-joined':
          handlePeerJoined(message.payload || message);
          break;
        case 'voice:peer-left':
          handlePeerLeft(message.payload || message);
          break;
        case 'voice:join':
          setParticipants((prev) =>
            prev.some((p) => p.id === (message.payload?.participant?.id ?? message.participant?.id))
              ? prev
              : [...prev, message.payload?.participant ?? message.participant].filter(Boolean)
          );
          break;
        case 'voice:leave':
          handlePeerLeft({ roomKey: message.payload?.roomKey ?? message.roomKey, userId: message.payload?.userId ?? message.userId });
          break;
        case 'voice:state':
          handleRoomState({
            roomKey: message.payload?.roomKey ?? message.roomKey,
            userId: message.payload?.userId ?? message.userId,
            muted: message.payload?.muted ?? message.muted,
            deafened: message.payload?.deafened ?? message.deafened,
            speaking: message.payload?.speaking ?? message.speaking,
          });
          break;
        default:
          break;
      }
    },
    [applyParticipants, handlePeerJoined, handlePeerLeft, handleRoomState, handleSignal]
  );

  /* ---- local microphone + speaking meter ---- */
  const startMeter = useCallback(() => {
    if (!localStream.current) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      audioCtx.current = ctx;
      const source = ctx.createMediaStreamSource(localStream.current);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.frequencyBinCount);

      const tick = () => {
        analyser.getByteFrequencyData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i += 1) sum += buffer[i] * buffer[i];
        const rms = Math.sqrt(sum / buffer.length) / 255;
        const active = rms > SPEAKING_THRESHOLD && !muted;
        setSpeaking(active);
        const now = Date.now();
        if (active !== lastSent.current.speaking && now - lastSent.current.at > 350) {
          lastSent.current = { speaking: active, at: now };
          voiceApi.setState(roomKey, { speaking: active }).catch(() => {});
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    } catch {
      /* Meter is cosmetic; voice still works without it. */
    }
  }, [muted, roomKey]);

  const stopMeter = useCallback(() => {
    cancelAnimationFrame(rafRef.current);
    audioCtx.current?.close().catch(() => {});
    audioCtx.current = null;
  }, []);

  const join = useCallback(async () => {
    if (joinedRef.current) return;
    setStatus('connecting');
    setError(null);
    // Resolve relay/STUN configuration before the first peer connection so a
    // TURN server is used from the start when one is configured.
    await loadIceServers();
    if (!navigator.mediaDevices?.getUserMedia) {
      reportError('This browser does not expose microphone access (getUserMedia). Try a modern browser over HTTPS.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
      localStream.current = stream;
      const res = await voiceApi.join(roomKey, { muted, deafened });
      joinedRef.current = true;
      roomRef.current = roomKey;
      applyParticipants(res.participants || []);
      setStatus('connected');
      startMeter();
      // Newcomer offers to everyone already in the room.
      for (const peerId of res.peers || []) {
        const pc = createPeer(peerId, true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        await sendSignal(peerId, { sdp: pc.localDescription });
      }
    } catch (err) {
      const message =
        err?.name === 'NotAllowedError' || err?.name === 'SecurityError'
          ? 'Microphone permission was denied. Allow microphone access to join voice.'
          : err?.name === 'NotFoundError'
            ? 'No microphone was found on this device.'
            : err?.message || 'Could not join the voice room.';
      if (localStream.current) {
        localStream.current.getTracks().forEach((t) => t.stop());
        localStream.current = null;
      }
      reportError(message);
    }
  }, [applyParticipants, createPeer, deafened, muted, reportError, roomKey, sendSignal, startMeter]);

  const leave = useCallback(async () => {
    if (!joinedRef.current) return;
    joinedRef.current = false;
    stopMeter();
    localStream.current?.getTracks().forEach((t) => t.stop());
    localStream.current = null;
    for (const [id, pc] of peers.current) {
      pc.close();
      peers.current.delete(id);
    }
    setRemoteStreams({});
    setParticipants([]);
    setPeerStates({});
    setSpeaking(false);
    setStatus('idle');
    try {
      await voiceApi.leave(roomKey);
    } catch {
      /* Leaving locally already stopped all media. */
    }
  }, [roomKey, stopMeter]);

  const toggleMute = useCallback(async () => {
    const next = !muted;
    setMuted(next);
    localStream.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    if (joinedRef.current) {
      voiceApi.setState(roomKey, { muted: next }).catch(() => {});
    }
  }, [muted, roomKey]);

  const toggleDeafen = useCallback(async () => {
    const next = !deafened;
    setDeafened(next);
    for (const el of audioEls.current.values()) el.muted = next;
    if (joinedRef.current) {
      voiceApi.setState(roomKey, { deafened: next }).catch(() => {});
    }
  }, [deafened, roomKey]);

  useEffect(() => {
    roomRef.current = roomKey;
  }, [roomKey]);

  useEffect(() => {
    if (!enabled) return undefined;
    return () => {
      if (joinedRef.current) {
        joinedRef.current = false;
        stopMeter();
        localStream.current?.getTracks().forEach((t) => t.stop());
        for (const [, pc] of peers.current) pc.close();
        peers.current.clear();
        voiceApi.leave(roomKey).catch(() => {});
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, roomKey]);

  return {
    status,
    participants,
    muted,
    deafened,
    speaking,
    error,
    remoteStreams,
    peerStates,
    audioEls,
    join,
    leave,
    toggleMute,
    toggleDeafen,
    handleVoiceEvent,
  };
}

export function VoicePanel({ roomKey, title = 'Voice room', hint, compact = false, onVoiceEvent }) {
  const [notice, setNotice] = useState(null);
  const voice = useVoiceRoom({
    roomKey,
    onError: (message) => setNotice(message),
  });
  const { handleVoiceEvent } = voice;

  useEffect(() => {
    if (!onVoiceEvent) return undefined;
    return onVoiceEvent(handleVoiceEvent);
  }, [handleVoiceEvent, onVoiceEvent]);

  const others = voice.participants.filter((p) => p.id !== 'me');
  const connected = voice.status === 'connected';

  const rows = useMemo(() => {
    if (!voice.participants.length) return [];
    return voice.participants.map((p) => {
      const state = voice.peerStates[p.id] || p;
      return { ...p, muted: state.muted, deafened: state.deafened, speaking: state.speaking };
    });
  }, [voice.participants, voice.peerStates]);

  return (
    <div className="voice-panel">
      <div className="row row-between">
        <div className="row" style={{ gap: 8 }}>
          <span className={`live-dot ${connected ? 'on' : ''}`} />
          <strong style={{ fontSize: '0.95rem' }}>{title}</strong>
        </div>
        <Badge tone={connected ? 'badge-ok' : 'badge-muted'}>
          {connected ? 'Connected' : voice.status === 'connecting' ? 'Connecting…' : 'Not connected'}
        </Badge>
      </div>

      {notice && (
        <div className="banner danger" style={{ marginTop: 10 }}>
          <ShieldAlert />
          <div>{notice}</div>
        </div>
      )}

      <div className="voice-grid">
        {rows.length === 0 && (
          <Empty icon={Radio} title="Nobody here yet">
            Join the room to start talking. Audio flows directly between browsers over WebRTC.
          </Empty>
        )}
        {rows.map((p) => (
          <div key={p.id} className={`voice-tile ${p.speaking ? 'speaking' : ''}`}>
            <Avatar user={p} size={compact ? 34 : 42} ring={p.speaking} />
            <span className="voice-name">{p.displayName || p.username}</span>
            <span className="voice-flags">
              {p.muted ? <MicOff size={12} /> : <Mic size={12} />}
              {p.deafened && <HeadphoneOff size={12} />}
            </span>
          </div>
        ))}
      </div>

      {Object.entries(voice.remoteStreams).map(([peerId, stream]) => (
        <audio
          key={peerId}
          autoPlay
          playsInline
          muted={voice.deafened}
          ref={(el) => {
            if (el) {
              voice.audioEls.current.set(peerId, el);
              if (el.srcObject !== stream) {
                el.srcObject = stream;
                el.play().catch(() => {});
              }
            } else {
              voice.audioEls.current.delete(peerId);
            }
          }}
        />
      ))}

      <div className="voice-controls">
        {!connected ? (
          <Button variant="primary" icon={Headphones} loading={voice.status === 'connecting'} onClick={voice.join}>
            Join voice
          </Button>
        ) : (
          <>
            <Button variant={voice.muted ? 'danger' : 'outline'} icon={voice.muted ? MicOff : Mic} onClick={voice.toggleMute}>
              {voice.muted ? 'Unmute' : 'Mute'}
            </Button>
            <Button
              variant={voice.deafened ? 'danger' : 'outline'}
              icon={voice.deafened ? HeadphoneOff : Volume2}
              onClick={voice.toggleDeafen}
            >
              {voice.deafened ? 'Undeafen' : 'Deafen'}
            </Button>
            <Button variant="ghost" icon={PhoneOff} onClick={voice.leave}>
              Leave
            </Button>
          </>
        )}
        {connected && (
          <span className="hint">
            {voice.speaking ? 'Speaking…' : 'Microphone live'} · {others.length} other
            {others.length === 1 ? '' : 's'} connected
          </span>
        )}
      </div>
      {hint && <p className="hint">{hint}</p>}
      {connected && relayConfigured() === false && (
        <p className="hint">
          This server has no TURN relay configured, so audio connects directly between browsers. That
          works on most home networks but can fail on restrictive mobile or corporate networks.
        </p>
      )}
    </div>
  );
}
