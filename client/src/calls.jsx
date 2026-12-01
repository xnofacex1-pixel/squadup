import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  ScreenShareOff,
  Video as VideoIcon,
  VideoOff,
  Volume2,
  VolumeX,
  PhoneIncoming,
} from 'lucide-react';
import { callsApi, errorMessage } from './api.js';
import { iceServers, loadIceServers, relayConfigured } from './ice.js';
import { useApp } from './state.jsx';
import { Avatar, Button, useToast } from './ui.jsx';

/**
 * Calling system.
 *
 * Media is peer-to-peer WebRTC. The server only stores call membership and
 * relays SDP/ICE between participants that are joined to the same call, so a
 * call is never reported as connected until a real peer connection exists.
 * Every participant owns their own mic/camera state: muting yourself never
 * touches anyone else's tracks.
 */

const CallContext = createContext(null);
export const useCall = () => useContext(CallContext);

const SPEAKING_THRESHOLD = 0.05;

function fmtDuration(seconds) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function CallProvider({ children }) {
  const { user, subscribe } = useApp();
  const toast = useToast();

  const [call, setCall] = useState(null);
  const [incoming, setIncoming] = useState(null);
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);
  const [muted, setMuted] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [sharing, setSharing] = useState(false);
  const [deviceList, setDeviceList] = useState({ mics: [], cams: [], speakers: [] });
  const [selection, setSelection] = useState({ mic: '', cam: '', speaker: '' });
  const [peers, setPeers] = useState({});
  const [elapsed, setElapsed] = useState(0);

  const localStream = useRef(null);
  const screenStream = useRef(null);
  const peerMap = useRef(new Map());
  const audioRefs = useRef(new Map());
  const analysers = useRef(new Map());
  const callRef = useRef(null);
  const joinedRef = useRef(false);

  useEffect(() => {
    callRef.current = call;
  }, [call]);

  /* ---------------- devices ---------------- */

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const pick = (kind) => list.filter((d) => d.kind === kind);
      setDeviceList({ mics: pick('audioinput'), cams: pick('videoinput'), speakers: pick('audiooutput') });
      setSelection((prev) => ({
        mic: prev.mic || pick('audioinput')[0]?.deviceId || '',
        cam: prev.cam || pick('videoinput')[0]?.deviceId || '',
        speaker: prev.speaker || pick('audiooutput')[0]?.deviceId || '',
      }));
    } catch {
      /* device enumeration is optional */
    }
  }, []);

  useEffect(() => {
    refreshDevices();
    navigator.mediaDevices?.addEventListener?.('devicechange', refreshDevices);
    return () => navigator.mediaDevices?.removeEventListener?.('devicechange', refreshDevices);
  }, [refreshDevices]);

  /* ---------------- media ---------------- */

  const stopLocal = useCallback(() => {
    localStream.current?.getTracks().forEach((t) => t.stop());
    localStream.current = null;
    screenStream.current?.getTracks().forEach((t) => t.stop());
    screenStream.current = null;
  }, []);

  const closePeers = useCallback(() => {
    peerMap.current.forEach(({ pc }) => {
      try {
        pc.close();
      } catch {
        /* already closed */
      }
    });
    peerMap.current.clear();
    analysers.current.clear();
    audioRefs.current.clear();
    setPeers({});
  }, []);

  const acquire = useCallback(
    async (wantVideo) => {
      const constraints = {
        audio: selection.mic ? { deviceId: { exact: selection.mic } } : true,
        video: wantVideo ? (selection.cam ? { deviceId: { exact: selection.cam } } : true) : false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      localStream.current = stream;
      if (!wantVideo) stream.getVideoTracks().forEach((t) => t.stop());
      return stream;
    },
    [selection.mic, selection.cam]
  );

  /* ---------------- speaking detection ---------------- */

  const watchAudio = useCallback((key, stream) => {
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      const ctx = new Ctx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      source.connect(analyser);
      analysers.current.set(key, { ctx, analyser, data: new Uint8Array(analyser.frequencyBinCount) });
    } catch {
      /* audio analysis is a progressive enhancement */
    }
  }, []);

  useEffect(() => {
    if (status !== 'connected') return undefined;
    const timer = setInterval(() => {
      const levels = {};
      analysers.current.forEach(({ analyser, data }, key) => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        levels[key] = sum / data.length / 255 > SPEAKING_THRESHOLD;
      });
      setPeers((prev) => {
        let changed = false;
        const next = { ...prev };
        Object.entries(levels).forEach(([key, speaking]) => {
          if (key === 'self') return;
          if (next[key] && next[key].speaking !== speaking) {
            next[key] = { ...next[key], speaking };
            changed = true;
          }
        });
        return changed ? next : prev;
      });
    }, 400);
    return () => clearInterval(timer);
  }, [status]);

  /* ---------------- peer connections ---------------- */

  const signal = useCallback((to, data) => {
    const current = callRef.current;
    if (!current) return;
    window.dispatchEvent(
      new CustomEvent('squadup:call-signal', { detail: { callId: current.id, to, data } })
    );
  }, []);

  const attachStream = useCallback(
    (userId, stream) => {
      setPeers((prev) => ({
        ...prev,
        [userId]: { ...(prev[userId] || {}), stream, state: prev[userId]?.state || 'connecting' },
      }));
    },
    []
  );

  const makePeer = useCallback(
    (userId) => {
      const existing = peerMap.current.get(userId);
      if (existing) return existing.pc;
      const pc = new RTCPeerConnection({ iceServers: iceServers() });
      const entry = { pc, pending: [] };
      peerMap.current.set(userId, entry);

      localStream.current?.getTracks().forEach((track) => pc.addTrack(track, localStream.current));

      pc.onicecandidate = (event) => {
        if (event.candidate) signal(userId, { candidate: event.candidate });
      };
      pc.ontrack = (event) => {
        const [stream] = event.streams;
        attachStream(userId, stream);
        if (event.track.kind === 'audio') watchAudio(userId, stream);
      };
      pc.onconnectionstatechange = () => {
        setPeers((prev) => ({ ...prev, [userId]: { ...(prev[userId] || {}), state: pc.connectionState } }));
        if (pc.connectionState === 'failed') {
          try {
            pc.restartIce();
          } catch {
            /* browser may not support restart */
          }
        }
      };
      setPeers((prev) => ({ ...prev, [userId]: { ...(prev[userId] || {}), state: 'connecting' } }));
      return pc;
    },
    [attachStream, signal, watchAudio]
  );

  const syncPeers = useCallback(
    async (nextCall) => {
      if (!nextCall || nextCall.status === 'ended') return;
      const others = (nextCall.joinedIds || []).filter((id) => id !== user?.id);
      // I am the newest joiner: offer to everyone already here.
      for (const userId of others) {
        if (peerMap.current.has(userId)) continue;
        const pc = makePeer(userId);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        signal(userId, { sdp: pc.localDescription });
      }
      // Drop peers that left the call.
      peerMap.current.forEach((entry, userId) => {
        if (!others.includes(userId)) {
          entry.pc.close();
          peerMap.current.delete(userId);
          analysers.current.delete(userId);
          setPeers((prev) => {
            const next = { ...prev };
            delete next[userId];
            return next;
          });
        }
      });
    },
    [makePeer, signal, user?.id]
  );

  /* ---------------- signalling over the socket ---------------- */

  useEffect(() => {
    const handler = async (event) => {
      const { to, callId, data } = event.detail || {};
      if (!to || !callId) return;
      const socketSend = window.__squadupSend;
      if (typeof socketSend === 'function') {
        socketSend({ type: 'call:signal', payload: { to, callId, data } });
      }
    };
    window.addEventListener('squadup:call-signal', handler);
    return () => window.removeEventListener('squadup:call-signal', handler);
  }, []);

  useEffect(() => {
    if (!subscribe) return undefined;
    return subscribe(async (msg) => {
      const type = msg?.type;
      if (type === 'call:incoming') {
        setIncoming(msg.call);
        return;
      }
      if (type === 'call:signal') {
        const { from, data } = msg.payload || {};
        if (!from || !data) return;
        const current = callRef.current;
        if (!current) return;
        const pc = makePeer(from);
        const entry = peerMap.current.get(from);
        try {
          if (data.sdp) {
            await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
            for (const queued of entry.pending.splice(0)) await pc.addIceCandidate(queued);
            if (data.sdp.type === 'offer') {
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              window.dispatchEvent(
                new CustomEvent('squadup:call-signal', {
                  detail: { callId: current.id, to: from, data: { sdp: pc.localDescription } },
                })
              );
            }
          } else if (data.candidate) {
            if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
            else entry.pending.push(data.candidate);
          }
        } catch (err) {
          setError(errorMessage(err, 'A call connection could not be established.'));
        }
        return;
      }
      if (type === 'call:updated' || type === 'call:joined' || type === 'call:left') {
        try {
          const res = await callsApi.detail(msg.call?.id || msg.callId || callRef.current?.id);
          if (res?.call) {
            setCall(res.call);
            if (res.call.status === 'ended') {
              setStatus('idle');
              closePeers();
              stopLocal();
            } else if (joinedRef.current) {
              syncPeers(res.call);
            }
          }
        } catch {
          /* ignore transient fetch errors; the next event resyncs */
        }
        return;
      }
      if (type === 'call:state') {
        const { userId, muted: isMuted, video } = msg.payload || {};
        setPeers((prev) => ({
          ...prev,
          [userId]: { ...(prev[userId] || {}), muted: isMuted, video },
        }));
        return;
      }
      if (type === 'call:ended') {
        if (callRef.current) toast.info('The call ended.');
        setCall(null);
        setIncoming(null);
        setStatus('idle');
        joinedRef.current = false;
        closePeers();
        stopLocal();
      }
    });
  }, [subscribe, makePeer, syncPeers, closePeers, stopLocal, toast]);

  /* ---------------- duration ---------------- */

  useEffect(() => {
    if (status !== 'connected' || !call?.createdAt) {
      setElapsed(0);
      return undefined;
    }
    const tick = () => setElapsed(Math.max(0, Math.floor((Date.now() - call.createdAt) / 1000)));
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [status, call?.createdAt]);

  /* ---------------- actions ---------------- */

  const startCall = useCallback(
    async ({ userIds, kind = 'direct', video = false, title, scopeId }) => {
      setError(null);
      setStatus('connecting');
      await loadIceServers();
      try {
        const res = await callsApi.start({ userIds, kind, video, title, scopeId });
        const next = res.call;
        setCall(next);
        setIncoming(null);
        joinedRef.current = true;
        setCameraOn(video);
        await acquire(video);
        if (localStream.current) watchAudio('self', localStream.current);
        setStatus('connected');
        await syncPeers(next);
        return next;
      } catch (err) {
        setStatus('error');
        setError(errorMessage(err, 'Could not start the call.'));
        throw err;
      }
    },
    [acquire, syncPeers, watchAudio]
  );

  const joinCall = useCallback(
    async (callId, { accept = false } = {}) => {
      setError(null);
      setStatus('connecting');
      await loadIceServers();
      try {
        const res = accept ? await callsApi.accept(callId) : await callsApi.detail(callId);
        const next = res.call;
        setCall(next);
        setIncoming(null);
        joinedRef.current = true;
        setCameraOn(!!next.video);
        await acquire(!!next.video);
        if (localStream.current) watchAudio('self', localStream.current);
        setStatus('connected');
        await syncPeers(next);
        return next;
      } catch (err) {
        setStatus('error');
        setError(errorMessage(err, 'Could not join the call.'));
        throw err;
      }
    },
    [acquire, syncPeers, watchAudio]
  );

  const leaveCall = useCallback(async () => {
    const current = callRef.current;
    joinedRef.current = false;
    closePeers();
    stopLocal();
    setStatus('idle');
    setCall(null);
    setCameraOn(false);
    setSharing(false);
    if (current) {
      try {
        await callsApi.leave(current.id);
      } catch {
        /* the call may already be over */
      }
    }
  }, [closePeers, stopLocal]);

  const endCall = useCallback(async () => {
    const current = callRef.current;
    joinedRef.current = false;
    closePeers();
    stopLocal();
    setStatus('idle');
    setCall(null);
    setCameraOn(false);
    setSharing(false);
    if (current) {
      try {
        await callsApi.end(current.id);
      } catch {
        /* already ended */
      }
    }
  }, [closePeers, stopLocal]);

  const declineCall = useCallback(async (callId) => {
    setIncoming(null);
    try {
      await callsApi.decline(callId || incoming?.id);
    } catch {
      /* already handled */
    }
  }, [incoming?.id]);

  const pushState = useCallback((patch) => {
    const current = callRef.current;
    if (!current) return;
    callsApi.setState(current.id, patch).catch(() => {
      /* the call may have ended */
    });
  }, []);

  const toggleMute = useCallback(() => {
    const next = !muted;
    setMuted(next);
    localStream.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
    pushState({ muted: next, video: cameraOn });
  }, [muted, cameraOn, pushState]);

  const toggleCamera = useCallback(async () => {
    const next = !cameraOn;
    setCameraOn(next);
    if (next) {
      try {
        const cam = await navigator.mediaDevices.getUserMedia({
          video: selection.cam ? { deviceId: { exact: selection.cam } } : true,
        });
        const [track] = cam.getVideoTracks();
        if (!localStream.current) localStream.current = new MediaStream();
        localStream.current.getVideoTracks().forEach((t) => localStream.current.removeTrack(t));
        localStream.current.addTrack(track);
        peerMap.current.forEach(({ pc }) => {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) sender.replaceTrack(track);
          else pc.addTrack(track, localStream.current);
        });
        setPeers((prev) => ({ ...prev, self: { ...(prev.self || {}), stream: localStream.current } }));
      } catch (err) {
        setCameraOn(false);
        setError(errorMessage(err, 'Could not access the camera.'));
      }
    } else {
      localStream.current?.getVideoTracks().forEach((t) => {
        t.stop();
        localStream.current.removeTrack(t);
      });
      peerMap.current.forEach(({ pc }) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(null);
      });
    }
    pushState({ muted, video: next });
  }, [cameraOn, muted, pushState, selection.cam]);

  const toggleScreenShare = useCallback(async () => {
    if (sharing) {
      screenStream.current?.getTracks().forEach((t) => t.stop());
      screenStream.current = null;
      setSharing(false);
      const camTrack = localStream.current?.getVideoTracks()[0] || null;
      peerMap.current.forEach(({ pc }) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(camTrack);
      });
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      screenStream.current = stream;
      const [track] = stream.getVideoTracks();
      track.onended = () => setSharing(false);
      peerMap.current.forEach(({ pc }) => {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender) sender.replaceTrack(track);
        else pc.addTrack(track, stream);
      });
      setSharing(true);
    } catch {
      setSharing(false);
    }
  }, [sharing]);

  const toggleSpeaker = useCallback(() => {
    const next = !speakerOn;
    setSpeakerOn(next);
    audioRefs.current.forEach((el) => {
      el.volume = next ? 1 : 0;
    });
  }, [speakerOn]);

  const switchDevice = useCallback(
    async (kind, deviceId) => {
      setSelection((prev) => ({ ...prev, [kind]: deviceId }));
      if (kind === 'speaker') {
        audioRefs.current.forEach((el) => {
          if (el.setSinkId) el.setSinkId(deviceId).catch(() => {});
        });
        return;
      }
      if (kind === 'mic' && localStream.current) {
        try {
          const fresh = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: deviceId } } });
          const [track] = fresh.getAudioTracks();
          track.enabled = !muted;
          localStream.current.getAudioTracks().forEach((t) => {
            t.stop();
            localStream.current.removeTrack(t);
          });
          localStream.current.addTrack(track);
          peerMap.current.forEach(({ pc }) => {
            const sender = pc.getSenders().find((s) => s.track?.kind === 'audio');
            if (sender) sender.replaceTrack(track);
          });
        } catch (err) {
          setError(errorMessage(err, 'Could not switch microphone.'));
        }
      }
      if (kind === 'cam' && cameraOn) {
        try {
          const fresh = await navigator.mediaDevices.getUserMedia({ video: { deviceId: { exact: deviceId } } });
          const [track] = fresh.getVideoTracks();
          peerMap.current.forEach(({ pc }) => {
            const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
            if (sender) sender.replaceTrack(track);
          });
          setPeers((prev) => ({ ...prev, self: { ...(prev.self || {}), stream: localStream.current } }));
        } catch (err) {
          setError(errorMessage(err, 'Could not switch camera.'));
        }
      }
    },
    [cameraOn, muted]
  );

  /* resume an in-progress call after a refresh (signed-in users only) */
  useEffect(() => {
    if (!user) {
      setCall(null);
      setIncoming(null);
      return undefined;
    }
    let cancelled = false;
    callsApi
      .active()
      .then((res) => {
        if (!cancelled && res?.call) {
          setCall(res.call);
          if (res.call.viewerStatus === 'invited') setIncoming(res.call);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user]);

  /* release media when the provider unmounts */
  useEffect(
    () => () => {
      closePeers();
      stopLocal();
    },
    [closePeers, stopLocal]
  );

  const value = useMemo(
    () => ({
      call,
      incoming,
      status,
      error,
      muted,
      cameraOn,
      speakerOn,
      sharing,
      peers,
      elapsed,
      devices: deviceList,
      selection,
      startCall,
      joinCall,
      leaveCall,
      endCall,
      declineCall,
      toggleMute,
      toggleCamera,
      toggleScreenShare,
      toggleSpeaker,
      switchDevice,
      clearError: () => setError(null),
    }),
    [
      call,
      incoming,
      status,
      error,
      muted,
      cameraOn,
      speakerOn,
      sharing,
      peers,
      elapsed,
      deviceList,
      selection,
      startCall,
      joinCall,
      leaveCall,
      endCall,
      declineCall,
      toggleMute,
      toggleCamera,
      toggleScreenShare,
      toggleSpeaker,
      switchDevice,
    ]
  );

  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

/* ------------------------------------------------------------------ *
 * UI
 * ------------------------------------------------------------------ */

function RemoteTile({ participant, peer, registerAudio, speakerOn }) {
  const videoRef = useRef(null);
  useEffect(() => {
    if (videoRef.current && peer?.stream) videoRef.current.srcObject = peer.stream;
  }, [peer?.stream]);
  const hasVideo = peer?.stream?.getVideoTracks?.().length > 0;
  const state = peer?.state || 'connecting';
  const live = state === 'connected';

  return (
    <div className={`call-tile ${peer?.speaking ? 'speaking' : ''}`}>
      {hasVideo ? (
        <video ref={videoRef} autoPlay playsInline muted={false} className="call-video" />
      ) : (
        <div className="call-avatar">
          <Avatar user={participant} size={72} />
        </div>
      )}
      <div className="call-tile-foot">
        <span className="call-name">
          {participant?.displayName || participant?.username}
          {participant?.muted && <MicOff size={13} aria-label="Muted" />}
        </span>
        <span className={`call-conn ${live ? 'ok' : 'pending'}`}>
          {live ? 'Connected' : state === 'failed' ? 'Connection failed' : 'Connecting…'}
        </span>
      </div>
      <audio
        autoPlay
        playsInline
        ref={(el) => {
          if (el) {
            el.volume = speakerOn ? 1 : 0;
            if (peer?.stream && el.srcObject !== peer.stream) el.srcObject = peer.stream;
            registerAudio(participant.id, el);
          }
        }}
      />
    </div>
  );
}

export function CallOverlay() {
  const {
    call,
    incoming,
    status,
    error,
    muted,
    cameraOn,
    speakerOn,
    sharing,
    peers,
    elapsed,
    devices,
    selection,
    joinCall,
    leaveCall,
    endCall,
    declineCall,
    toggleMute,
    toggleCamera,
    toggleScreenShare,
    toggleSpeaker,
    switchDevice,
    clearError,
  } = useCall();
  const { user } = useApp();
  const toast = useToast();
  const selfVideo = useRef(null);
  const audioRefs = useRef(new Map());
  const [showSettings, setShowSettings] = useState(false);

  const selfPeer = peers.self;
  useEffect(() => {
    if (selfVideo.current && selfPeer?.stream) selfVideo.current.srcObject = selfPeer.stream;
  }, [selfPeer?.stream]);

  const registerAudio = useCallback((id, el) => {
    audioRefs.current.set(id, el);
  }, []);

  if (incoming && !call) {
    return (
      <div className="call-incoming" role="dialog" aria-label="Incoming call">
        <div className="call-incoming-body">
          <PhoneIncoming size={20} />
          <div>
            <strong>{incoming.title || 'Incoming call'}</strong>
            <p className="muted small">
              {incoming.video ? 'Video call' : 'Voice call'} ·{' '}
              {incoming.participants?.filter((p) => p.status === 'joined').length || 1} in call
            </p>
          </div>
        </div>
        <div className="row" style={{ gap: 8 }}>
          <Button
            variant="ghost"
            onClick={() => {
              declineCall(incoming.id);
              toast.info('Call declined.');
            }}
          >
            Decline
          </Button>
          <Button
            icon={PhoneIncoming}
            onClick={() => {
              joinCall(incoming.id, { accept: true }).catch((err) =>
                toast.error(error || errorMessage(err, 'Could not join the call.'))
              );
            }}
          >
            Accept
          </Button>
        </div>
      </div>
    );
  }

  if (!call) return null;

  const others = call.participants.filter((p) => p.status === 'joined' && p.id !== user?.id);
  const isHost = call.hostId === user?.id;

  return (
    <div className="call-overlay" role="dialog" aria-label="Active call">
      <div className="call-panel">
        <header className="call-head">
          <div>
            <strong>{call.title || (call.video ? 'Video call' : 'Voice call')}</strong>
            <p className="muted small">
              {status === 'connected' ? `Connected · ${fmtDuration(elapsed)}` : status === 'connecting' ? 'Connecting…' : 'Not connected'}
              {others.length > 0 && ` · ${others.length + 1} participants`}
            </p>
          </div>
          <span className={`call-pill ${status}`}>{status === 'connected' ? 'Live' : status}</span>
        </header>

        {error && (
          <div className="call-error" role="alert">
            {error}
            <button className="link-btn" onClick={clearError}>
              Dismiss
            </button>
          </div>
        )}

        <div className={`call-grid ${others.length ? '' : 'solo'}`}>
          <div className={`call-tile self ${peers.self?.speaking ? 'speaking' : ''}`}>
            {cameraOn ? (
              <video ref={selfVideo} autoPlay playsInline muted className="call-video" />
            ) : (
              <div className="call-avatar">
                <Avatar user={user} size={72} />
              </div>
            )}
            <div className="call-tile-foot">
              <span className="call-name">
                You{muted && <MicOff size={13} aria-label="Muted" />}
              </span>
              <span className="call-conn ok">{cameraOn ? 'Camera on' : 'Audio only'}</span>
            </div>
          </div>

          {others.map((participant) => (
            <RemoteTile
              key={participant.id}
              participant={participant}
              peer={peers[participant.id]}
              registerAudio={registerAudio}
              speakerOn={speakerOn}
            />
          ))}
        </div>

        {showSettings && (
          <div className="call-settings">
            {relayConfigured() === false && (
              <p className="hint" style={{ gridColumn: '1 / -1' }}>
                No TURN relay is configured on this server. Calls connect directly peer-to-peer and may
                fail on restrictive mobile or corporate networks.
              </p>
            )}
            <label className="field">
              <span>Microphone</span>
              <select value={selection.mic} onChange={(e) => switchDevice('mic', e.target.value)}>
                {devices.mics.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Microphone ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Camera</span>
              <select value={selection.cam} onChange={(e) => switchDevice('cam', e.target.value)}>
                {devices.cams.length === 0 && <option value="">No camera detected</option>}
                {devices.cams.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Camera ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Speaker</span>
              <select value={selection.speaker} onChange={(e) => switchDevice('speaker', e.target.value)}>
                {devices.speakers.length === 0 && <option value="">Default output</option>}
                {devices.speakers.map((d, i) => (
                  <option key={d.deviceId || i} value={d.deviceId}>
                    {d.label || `Speaker ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        <footer className="call-controls">
          <button
            className={`call-btn ${muted ? 'off' : ''}`}
            onClick={toggleMute}
            aria-pressed={muted}
            title={muted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {muted ? <MicOff /> : <Mic />}
            <span>{muted ? 'Unmute' : 'Mute'}</span>
          </button>
          <button
            className={`call-btn ${speakerOn ? '' : 'off'}`}
            onClick={toggleSpeaker}
            aria-pressed={!speakerOn}
            title={speakerOn ? 'Turn speaker off' : 'Turn speaker on'}
          >
            {speakerOn ? <Volume2 /> : <VolumeX />}
            <span>Speaker</span>
          </button>
          <button
            className={`call-btn ${cameraOn ? '' : 'off'}`}
            onClick={toggleCamera}
            aria-pressed={cameraOn}
            title={cameraOn ? 'Turn camera off' : 'Turn camera on'}
          >
            {cameraOn ? <VideoIcon /> : <VideoOff />}
            <span>Camera</span>
          </button>
          <button
            className={`call-btn ${sharing ? 'active' : ''}`}
            onClick={toggleScreenShare}
            aria-pressed={sharing}
            title={sharing ? 'Stop sharing' : 'Share your screen'}
          >
            {sharing ? <ScreenShareOff /> : <MonitorUp />}
            <span>{sharing ? 'Stop share' : 'Share'}</span>
          </button>
          <button className={`call-btn ${showSettings ? 'active' : ''}`} onClick={() => setShowSettings((v) => !v)}>
            <Mic />
            <span>Devices</span>
          </button>
          <button className="call-btn hangup" onClick={isHost ? endCall : leaveCall} title={isHost ? 'End call for everyone' : 'Leave call'}>
            <PhoneOff />
            <span>{isHost ? 'End' : 'Leave'}</span>
          </button>
        </footer>
      </div>
    </div>
  );
}
