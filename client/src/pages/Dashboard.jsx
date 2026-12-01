import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  Compass,
  Gamepad2,
  MessageSquare,
  Search,
  Shield,
  Sparkles,
  Swords,
  UserPlus,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { conversationsApi, errorMessage, friendsApi, usersApi } from '../api.js';
import { useApp } from '../state.jsx';
import { timeAgo, gameColor } from '../format.js';
import { PlayerCard, CommunityCard } from '../components.jsx';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHead,
  Empty,
  ErrorState,
  Loading,
  PageHead,
  Stat,
  useToast,
} from '../ui.jsx';

export function Dashboard() {
  const { user, refreshCounts, setPresence } = useApp();
  const isOwner = user?.role === 'owner' || user?.isOwner === true;
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await usersApi.dashboard();
      setData(res);
      setPresence([...(res.onlineFriends || []), ...(res.offlineFriends || [])]);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your dashboard.'));
    }
  }, [setPresence]);

  useEffect(() => {
    load();
  }, [load]);

  const acceptRequest = async (request) => {
    setBusy(request.id);
    try {
      await friendsApi.accept(request.id);
      toast.success(`You and ${request.user.displayName || request.user.username} are now friends.`);
      await load();
      await refreshCounts();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const declineRequest = async (request) => {
    setBusy(request.id);
    try {
      await friendsApi.decline(request.id);
      await load();
      await refreshCounts();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const openConversation = async (conversation) => {
    if (conversation?.id) {
      navigate(`/messages/${conversation.id}`);
      return;
    }
    navigate('/messages');
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <Loading label="Loading your dashboard…" />;

  const stats = data.stats || {};
  const firstName = (data.user?.displayName || user?.displayName || user?.username || 'player').split(' ')[0];
  const hour = new Date().getHours();
  const greeting = hour < 5 ? 'Still up' : hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="page">
      <PageHead
        eyebrow="Overview"
        title={`${greeting}, ${firstName}`}
        description="Your squads, friends and communities at a glance. Jump back into a conversation or find someone new to play with."
        actions={
          <>
            <Button variant="primary" icon={Search} onClick={() => navigate('/players')}>
              Find players
            </Button>
            <Button variant="outline" icon={Swords} onClick={() => navigate('/squads')}>
              My squads
            </Button>
            {isOwner && (
              <Button variant="primary" icon={Shield} className="owner-console-btn" onClick={() => navigate('/owner')}>
                OWNER CONSOLE
              </Button>
            )}
          </>
        }
      />

      <div className="stat-grid">
        <Stat label="Friends" value={stats.friends ?? 0} icon={Users} />
        <Stat label="Online now" value={stats.onlineFriends ?? 0} icon={Zap} accent />
        <Stat label="Squads" value={stats.squads ?? 0} icon={Swords} />
        <Stat label="Communities" value={stats.communities ?? 0} icon={Compass} />
        <Stat label="Unread messages" value={stats.unreadMessages ?? 0} icon={MessageSquare} />
        <Stat label="Friend requests" value={stats.pendingRequests ?? 0} icon={UserPlus} />
        <Stat label="Squad invites" value={stats.pendingInvites ?? 0} icon={Sparkles} />
        <Stat label="Notifications" value={stats.notifications ?? 0} icon={Bell} />
      </div>

      <div className="grid grid-3">
        <Card className="span-2">
          <CardHead
            title="Online friends"
            icon={Zap}
            action={
              <Link to="/friends?tab=online" className="link-btn">
                View all
              </Link>
            }
          />
          {(data.onlineFriends || []).length === 0 ? (
            <Empty icon={Users} title="No friends online right now" action={<Button onClick={() => navigate('/players')}>Find players</Button>}>
              Your online friends will appear here. Everyone else is listed as offline.
            </Empty>
          ) : (
            <div className="list">
              {data.onlineFriends.map((friend) => (
                <div className="list-row" key={friend.id}>
                  <Avatar user={friend} size={40} showStatus />
                  <div className="grow">
                    <Link to={`/u/${friend.username}`} className="strong-link">
                      {friend.displayName || friend.username}
                    </Link>
                    <div className="hint">
                      @{friend.username}
                      {friend.favoriteGame ? ` · ${friend.favoriteGame}` : ''}
                    </div>
                  </div>
                  <Button size="sm" variant="outline" icon={MessageSquare} onClick={() => openConversation()}>
                    Message
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHead
            title="Friend requests"
            icon={UserPlus}
            action={
              <Link to="/friends?tab=requests" className="link-btn">
                All
              </Link>
            }
          />
          {(data.pendingRequests || []).length === 0 ? (
            <Empty icon={UserPlus} title="Nothing waiting">
              New requests will show up here.
            </Empty>
          ) : (
            <div className="list">
              {data.pendingRequests.map((request) => (
                <div className="list-row" key={request.id}>
                  <Avatar user={request.user} size={38} />
                  <div className="grow">
                    <Link to={`/u/${request.user.username}`} className="strong-link">
                      {request.user.displayName || request.user.username}
                    </Link>
                    <div className="hint">{timeAgo(request.createdAt)}</div>
                  </div>
                  <div className="row" style={{ gap: 4 }}>
                    <Button
                      size="sm"
                      variant="ok"
                      icon={Check}
                      loading={busy === request.id}
                      onClick={() => acceptRequest(request)}
                    >
                      <span className="desktop-only">Accept</span>
                    </Button>
                    <Button size="sm" variant="ghost" icon={X} onClick={() => declineRequest(request)}>
                      <span className="desktop-only">Decline</span>
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <div className="grid grid-2">
        <Card>
          <CardHead
            title="Recent messages"
            icon={MessageSquare}
            action={
              <Link to="/messages" className="link-btn">
                Open inbox
              </Link>
            }
          />
          {(data.conversations || []).length === 0 ? (
            <Empty icon={MessageSquare} title="No conversations yet" action={<Button onClick={() => navigate('/friends')}>Message a friend</Button>}>
              Messages you exchange with friends and groups appear here.
            </Empty>
          ) : (
            <div className="list">
              {data.conversations.map((conversation) => (
                <button
                  type="button"
                  className="list-row conv"
                  key={conversation.id}
                  onClick={() => openConversation(conversation)}
                >
                  <Avatar
                    user={{
                      displayName: conversation.title,
                      avatarUrl: conversation.avatarUrl,
                      status: conversation.otherUser?.status,
                    }}
                    size={38}
                  />
                  <div className="grow" style={{ textAlign: 'left' }}>
                    <div className="row" style={{ gap: 8 }}>
                      <strong>{conversation.title}</strong>
                      {conversation.unread > 0 && <Badge tone="badge-brand">{conversation.unread}</Badge>}
                    </div>
                    <div className="hint clamp-1">
                      {conversation.lastMessage
                        ? `${conversation.lastMessage.senderName}: ${conversation.lastMessage.body || 'Attachment'}`
                        : 'No messages yet'}
                    </div>
                  </div>
                  <span className="tiny dim">{timeAgo(conversation.lastMessageAt)}</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHead
            title="Active squads"
            icon={Swords}
            action={
              <Link to="/squads" className="link-btn">
                All squads
              </Link>
            }
          />
          {(data.squads || []).length === 0 ? (
            <Empty icon={Swords} title="You are not in a squad yet" action={<Button onClick={() => navigate('/squads')}>Browse squads</Button>}>
              Squads are small groups that play together regularly.
            </Empty>
          ) : (
            <div className="list">
              {data.squads.map((squad) => (
                <Link to={`/squads/${squad.id}`} className="list-row" key={squad.id}>
                  <Avatar user={{ displayName: squad.name, avatarUrl: squad.imageUrl }} size={38} square />
                  <div className="grow">
                    <strong>{squad.name}</strong>
                    <div className="hint">
                      {squad.game?.name || 'Multi-game'} · {squad.memberCount}/{squad.maxMembers} members
                    </div>
                  </div>
                  <Badge tone="badge-muted">{squad.myRole || 'member'}</Badge>
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      {(data.invitations || []).length > 0 && (
        <Card>
          <CardHead title="Squad invitations" icon={Sparkles} />
          <div className="list">
            {data.invitations.map((invite) => (
              <div className="list-row" key={invite.id}>
                <Avatar user={{ displayName: invite.squadName }} size={36} square />
                <div className="grow">
                  <strong>{invite.squadName}</strong>
                  <div className="hint">
                    Invited by {invite.inviter?.displayName || invite.inviter?.username} · {timeAgo(invite.createdAt)}
                  </div>
                </div>
                <Button size="sm" variant="outline" onClick={() => navigate(`/squads/${invite.squadId}`)}>
                  View squad
                </Button>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <CardHead
          title="Players you may want to squad with"
          icon={Users}
          action={
            <Link to="/players" className="link-btn">
              Find players
            </Link>
          }
        />
        {(data.recommendedPlayers || []).length === 0 ? (
          <Empty icon={Users} title="No suggestions right now">
            As more players join, we will suggest people who share your games.
          </Empty>
        ) : (
          <div className="grid grid-3">
            {data.recommendedPlayers.map((player) => (
              <PlayerCard key={player.id} player={player} onChanged={load} compact />
            ))}
          </div>
        )}
      </Card>

      <div className="grid grid-2">
        <Card>
          <CardHead
            title="Communities to join"
            icon={Compass}
            action={
              <Link to="/communities" className="link-btn">
                Browse
              </Link>
            }
          />
          {(data.recommendedCommunities || []).length === 0 ? (
            <Empty icon={Compass} title="No suggestions yet">
              Public communities you have not joined will be listed here.
            </Empty>
          ) : (
            <div className="grid">
              {data.recommendedCommunities.map((community) => (
                <CommunityCard key={community.id} community={community} />
              ))}
            </div>
          )}
        </Card>

        <Card>
          <CardHead
            title="Favorite games"
            icon={Gamepad2}
            action={
              <Link to="/library" className="link-btn">
                Library
              </Link>
            }
          />
          {(data.favoriteGames || []).length === 0 ? (
            <Empty icon={Gamepad2} title="No games on your profile yet" action={<Button onClick={() => navigate('/library')}>Add games</Button>}>
              Add the games you play so players can find you.
            </Empty>
          ) : (
            <div className="chips">
              {data.favoriteGames.map((game) => (
                <Link
                  key={game.id}
                  to={`/players?game=${game.slug}`}
                  className="game-chip"
                  style={{ borderColor: gameColor(game.slug, game.accent) }}
                >
                  <span className="game-chip-icon" style={{ background: gameColor(game.slug, game.accent) }}>
                    {game.name.slice(0, 1)}
                  </span>
                  {game.name}
                  {game.favorite && <Badge tone="badge-brand">Main</Badge>}
                </Link>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card>
        <CardHead
          title="Recent notifications"
          icon={Bell}
          action={
            <Link to="/notifications" className="link-btn">
              Notification center
            </Link>
          }
        />
        {(data.notifications || []).length === 0 ? (
          <Empty icon={Bell} title="Nothing to catch up on">
            Friend requests, messages and moderation notices appear here.
          </Empty>
        ) : (
          <div className="list">
            {data.notifications.map((notification) => (
              <div className="list-row" key={notification.id}>
                <span className={`dot ${notification.read ? '' : 'on'}`} />
                <div className="grow">
                  <strong>{notification.title}</strong>
                  {notification.body && <div className="hint clamp-2">{notification.body}</div>}
                  <div className="tiny dim">{timeAgo(notification.createdAt || notification.created_at)}</div>
                </div>
                {notification.link && (
                  <Link to={notification.link} className="link-btn">
                    Open
                  </Link>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
