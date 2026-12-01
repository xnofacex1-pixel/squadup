import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CalendarDays,
  Flag,
  Gamepad2,
  Globe2,
  Headset,
  Lock,
  MessageSquare,
  Monitor,
  Phone,
  ShieldOff,
  Sparkles,
  Swords,
  Trophy,
  UserMinus,
  UserPlus,
  Users,
  Video,
} from 'lucide-react';
import { conversationsApi, errorMessage, friendsApi, usersApi } from '../api.js';
import { useApp } from '../state.jsx';
import { useCall } from '../calls.jsx';
import { formatMonthYear, gameColor, timeAgo } from '../format.js';
import { CommunityCard, ReportModal, SquadCard } from '../components.jsx';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHead,
  ConfirmModal,
  Empty,
  ErrorState,
  Loading,
  PageHead,
  useToast,
} from '../ui.jsx';

const EXPERIENCE_LABEL = {
  beginner: 'Beginner',
  intermediate: 'Intermediate',
  advanced: 'Advanced',
  pro: 'Competitive',
};

export function Profile() {
  const { id } = useParams();
  const { user: me, patchUser } = useApp();
  const { startCall } = useCall();
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [confirmBlock, setConfirmBlock] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [callBusy, setCallBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await usersApi.profile(id);
      setData(res);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this profile.'));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const profile = data?.user || data;
  const isSelf = profile && me && profile.id === me.id;
  const rel = profile?.relationship || {};
  const restricted = data?.restricted || profile?.profileRestricted;

  const act = async (fn, success) => {
    setBusy(true);
    try {
      await fn();
      if (success) toast.success(success);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'That action did not go through.'));
    } finally {
      setBusy(false);
    }
  };

  /* Starts a real WebRTC call through the shared CallProvider; the overlay
     renders only once signalling and media actually connect. */
  const callUser = async (video) => {
    setCallBusy(true);
    try {
      const created = await startCall({
        userIds: [profile.id],
        kind: 'direct',
        video,
        title: `${video ? 'Video' : 'Voice'} call with @${profile.username}`,
      });
      navigate(`/calls/${created.id}`);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not start the call.'));
    } finally {
      setCallBusy(false);
    }
  };

  const message = async () => {    setBusy(true);
    try {
      const res = await conversationsApi.open({ userId: profile.id });
      const conversation = res.conversation || res;
      navigate(`/messages/${conversation.id}`);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not open a conversation.'));
    } finally {
      setBusy(false);
    }
  };

  if (error) {
    return (
      <div className="page">
        <ErrorState message={error} onRetry={load} />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="page">
        <Loading label="Loading profile…" />
      </div>
    );
  }

  const counts = profile.counts || {};
  const setupRows = [
    profile.steamUsername && {
      key: 'steam',
      label: 'Steam',
      value: profile.steamUsername,
      href: profile.steamUrl,
    },
    profile.vrHeadsetLabel && { key: 'vr', label: 'VR headset', value: profile.vrHeadsetLabel },
    profile.playStyleLabel && { key: 'style', label: 'Play style', value: profile.playStyleLabel },
    ...Object.entries(profile.consoleIds || {})
      .filter(([, value]) => value)
      .map(([key, value]) => ({ key: `c-${key}`, label: key, value })),
    (profile.availabilityLabels || []).length > 0 && {
      key: 'times',
      label: 'Play times',
      value: profile.availabilityLabels.join(', '),
    },
  ].filter(Boolean);

  return (
    <div className="page">
      <div className="profile-hero">
        <div className="profile-hero-bg" />
        <div className="profile-hero-body">
          <Avatar user={profile} size={104} ring />
          <div className="profile-hero-info">
            <div className="row" style={{ gap: 10, flexWrap: 'wrap' }}>
              <h1>{profile.displayName || profile.username}</h1>
              {profile.role === 'owner' && <Badge tone="badge-brand">Owner</Badge>}
              {profile.role === 'admin' && <Badge tone="badge-brand">Admin</Badge>}
              {profile.status === 'online' && <Badge tone="badge-ok">Online</Badge>}
            </div>
            <div className="muted">@{profile.username}</div>
            <div className="row profile-meta wrap">
              {profile.platformLabel && (
                <span className="meta-chip">
                  <Monitor size={14} /> {profile.platformLabel}
                </span>
              )}
              {profile.regionLabel && (
                <span className="meta-chip">
                  <Globe2 size={14} /> {profile.regionLabel}
                </span>
              )}
              {profile.experience && (
                <span className="meta-chip">
                  <Trophy size={14} /> {EXPERIENCE_LABEL[profile.experience] || profile.experience}
                </span>
              )}
              <span className="meta-chip">
                <CalendarDays size={14} /> Joined {formatMonthYear(profile.createdAt)}
              </span>
            </div>
          </div>
          <div className="profile-hero-actions">
            {isSelf ? (
              <>
                <Button variant="primary" onClick={() => navigate('/settings')}>
                  Edit profile
                </Button>
                <Button variant="ghost" onClick={() => navigate('/settings?tab=privacy')}>
                  Privacy
                </Button>
              </>
            ) : (
              <>
                {rel.friend ? (
                  <>
                    <Button variant="primary" icon={MessageSquare} loading={busy} onClick={message}>
                      Message
                    </Button>
                    <Button variant="outline" icon={Phone} loading={callBusy} onClick={() => callUser(false)}>
                      Voice call
                    </Button>
                    <Button variant="outline" icon={Video} loading={callBusy} onClick={() => callUser(true)}>
                      Video call
                    </Button>
                    <Button variant="outline" icon={UserMinus} onClick={() => setConfirmRemove(true)}>
                      Remove friend
                    </Button>
                  </>
                ) : rel.blocked ? (
                  <Button variant="outline" icon={ShieldOff} onClick={() => act(() => friendsApi.unblock(profile.id), 'Unblocked.')}>
                    Unblock
                  </Button>
                ) : rel.outgoing ? (
                  <Button variant="outline" disabled>
                    Request sent
                  </Button>
                ) : rel.incoming ? (
                  <Button
                    variant="primary"
                    icon={Users}
                    loading={busy}
                    onClick={() => act(() => friendsApi.accept(rel.requestId), 'Friend request accepted.')}
                  >
                    Accept request
                  </Button>
                ) : (
                  <Button
                    variant="primary"
                    icon={UserPlus}
                    loading={busy}
                    onClick={() => act(() => friendsApi.request({ userId: profile.id }), 'Friend request sent.')}
                  >
                    Add friend
                  </Button>
                )}
                <Button variant="ghost" icon={Flag} onClick={() => setReporting(true)}>
                  Report
                </Button>
                {!rel.blocked && (
                  <Button variant="ghost" icon={Ban} onClick={() => setConfirmBlock(true)}>
                    Block
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      <div className="profile-grid">
        <div className="stack">
          <Card>
            <CardHead title="About" icon={Sparkles} />
            {profile.bio ? (
              <p style={{ whiteSpace: 'pre-wrap', margin: 0 }}>{profile.bio}</p>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                {restricted ? 'This player keeps their profile private.' : 'No biography yet.'}
              </p>
            )}
            <div className="profile-stats">
              <div>
                <strong>{counts.friends ?? 0}</strong>
                <span>Friends</span>
              </div>
              <div>
                <strong>{counts.squads ?? 0}</strong>
                <span>Squads</span>
              </div>
              <div>
                <strong>{counts.communities ?? 0}</strong>
                <span>Communities</span>
              </div>
              <div>
                <strong>{data.mutualFriends ?? 0}</strong>
                <span>Mutual</span>
              </div>
            </div>
          </Card>

          {setupRows.length > 0 && (
            <Card>
              <CardHead title="Gaming setup" icon={Headset} />
              <div className="kv-list">
                {setupRows.map((row) => (
                  <div key={row.key} className="kv">
                    <span>{row.label}</span>
                    <strong>
                      {row.href ? (
                        <a href={row.href} target="_blank" rel="noreferrer noopener">
                          {row.value}
                        </a>
                      ) : (
                        row.value
                      )}
                    </strong>
                  </div>
                ))}
              </div>
            </Card>
          )}

          <Card>
            <CardHead title="Games" icon={Gamepad2} />
            {(profile.games || []).length === 0 ? (
              <Empty icon={Gamepad2} title="No games listed">
                {restricted ? 'This player hides their game library.' : 'This player has not added games yet.'}
              </Empty>
            ) : (
              <div className="game-chips">
                {profile.games.map((game) => (
                  <Link
                    key={game.slug || game.id}
                    to={`/library?game=${game.slug || ''}`}
                    className="game-chip"
                    style={{ '--accent': gameColor(game.slug) }}
                  >
                    <span className="game-chip-dot" />
                    {game.name}
                    {profile.favoriteGame && profile.favoriteGame.slug === game.slug && <Badge tone="badge-brand">Main</Badge>}
                  </Link>
                ))}
              </div>
            )}
          </Card>

          {(profile.socials && Object.keys(profile.socials).length > 0) ||
          (profile.gamingIds && Object.keys(profile.gamingIds).length > 0) ? (
            <Card>
              <CardHead title="Links & gaming IDs" icon={Globe2} />
              <div className="kv-list">
                {Object.entries(profile.gamingIds || {}).map(([key, value]) => (
                  <div key={`g-${key}`} className="kv">
                    <span>{key}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
                {Object.entries(profile.socials || {}).map(([key, value]) => (
                  <div key={`s-${key}`} className="kv">
                    <span>{key}</span>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}
        </div>

        <div className="stack">
          <Card>
            <CardHead title="Squads" icon={Swords} />
            {(data.squads || []).length === 0 ? (
              <Empty icon={Swords} title="No squads" />
            ) : (
              <div className="card-list">
                {data.squads.map((squad) => (
                  <SquadCard key={squad.id} squad={squad} />
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHead title="Communities" icon={Users} />
            {(data.communities || []).length === 0 ? (
              <Empty icon={Users} title="No communities" />
            ) : (
              <div className="card-list">
                {data.communities.map((community) => (
                  <CommunityCard key={community.id} community={community} />
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>

      {reporting && (
        <ReportModal
          target={{ targetType: 'profile', targetId: profile.id, targetUserId: profile.id, name: profile.username }}
          onClose={() => setReporting(false)}
        />
      )}

      {confirmBlock && (
        <ConfirmModal
          title={`Block @${profile.username}?`}
          message="Blocking hides their content and stops messages and friend requests between you."
          confirmLabel="Block player"
          danger
          busy={busy}
          onClose={() => setConfirmBlock(false)}
          onConfirm={async () => {
            await act(() => friendsApi.block(profile.id), 'Player blocked.');
            setConfirmBlock(false);
          }}
        />
      )}

      {confirmRemove && (
        <ConfirmModal
          title={`Remove @${profile.username}?`}
          message="You will no longer be friends. You can send a new request later."
          confirmLabel="Remove friend"
          busy={busy}
          onClose={() => setConfirmRemove(false)}
          onConfirm={async () => {
            await act(() => friendsApi.remove(profile.id), 'Friend removed.');
            setConfirmRemove(false);
          }}
        />
      )}
    </div>
  );
}
