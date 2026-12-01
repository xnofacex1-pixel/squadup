import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import {
  Activity,
  Ban,
  Check,
  MessageSquare,
  Search,
  ShieldOff,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { conversationsApi, errorMessage, friendsApi } from '../api.js';
import { useApp } from '../state.jsx';
import { timeAgo } from '../format.js';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardHead,
  ConfirmModal,
  Empty,
  ErrorState,
  Field,
  Input,
  Loading,
  PageHead,
  Tabs,
  useToast,
} from '../ui.jsx';

const TABS = [
  { value: 'all', label: 'All friends', icon: Users },
  { value: 'online', label: 'Online', icon: Activity },
  { value: 'requests', label: 'Requests', icon: UserPlus },
  { value: 'blocked', label: 'Blocked', icon: Ban },
  { value: 'activity', label: 'Activity', icon: Activity },
];

function FriendRow({ friend, onMessage, onRemove, onBlock, busy }) {
  return (
    <div className="list-row">
      <Avatar user={friend} size={42} showStatus />
      <div className="grow">
        <div className="row" style={{ gap: 8 }}>
          <Link to={`/u/${friend.username}`} className="strong-link">
            {friend.displayName || friend.username}
          </Link>
          <Badge tone={friend.status === 'online' ? 'badge-ok' : 'badge-muted'}>
            {friend.status === 'online' ? 'Online' : 'Offline'}
          </Badge>
        </div>
        <div className="hint">
          @{friend.username}
          {friend.favoriteGame ? ` · ${friend.favoriteGame}` : ''}
          {friend.friendsSince ? ` · friends since ${timeAgo(friend.friendsSince)}` : ''}
        </div>
      </div>
      <div className="row" style={{ gap: 6 }}>
        <Button size="sm" variant="outline" icon={MessageSquare} onClick={() => onMessage(friend)}>
          Message
        </Button>
        <Button size="sm" variant="ghost" icon={UserMinus} loading={busy} onClick={() => onRemove(friend)}>
          Remove
        </Button>
        <Button size="sm" variant="ghost" icon={Ban} onClick={() => onBlock(friend)} title="Block player">
          <span className="desktop-only">Block</span>
        </Button>
      </div>
    </div>
  );
}

function RequestRow({ request, direction, onAccept, onDecline, onCancel, busy }) {
  const user = request.user;
  if (!user) return null;
  return (
    <div className="list-row">
      <Avatar user={user} size={42} showStatus />
      <div className="grow">
        <Link to={`/u/${user.username}`} className="strong-link">
          {user.displayName || user.username}
        </Link>
        <div className="hint">
          @{user.username} · {timeAgo(request.createdAt)}
          {user.favoriteGame ? ` · ${user.favoriteGame}` : ''}
        </div>
        {request.message && <div className="small dim">“{request.message}”</div>}
      </div>
      {direction === 'incoming' ? (
        <div className="row" style={{ gap: 6 }}>
          <Button size="sm" variant="primary" icon={Check} loading={busy} onClick={() => onAccept(request)}>
            Accept
          </Button>
          <Button size="sm" variant="ghost" icon={X} onClick={() => onDecline(request)}>
            Decline
          </Button>
        </div>
      ) : (
        <Button size="sm" variant="ghost" icon={X} onClick={() => onCancel(request)}>
          Cancel request
        </Button>
      )}
    </div>
  );
}

export function Friends() {
  const { refreshCounts, setPresence } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') || 'all';
  const [data, setData] = useState(null);
  const [activity, setActivity] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [confirm, setConfirm] = useState(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await friendsApi.list();
      setData(res);
      setPresence(res.friends);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your friends.'));
    }
  }, [setPresence]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (tab !== 'activity' || activity) return;
    friendsApi
      .activity()
      .then((res) => setActivity(res.items || []))
      .catch((err) => setActivity([{ kind: 'error', text: errorMessage(err, 'Activity unavailable.') }]));
  }, [tab, activity]);

  const run = async (id, fn, successMessage) => {
    setBusyId(id);
    try {
      await fn();
      if (successMessage) toast.success(successMessage);
      await load();
      await refreshCounts();
      setActivity(null);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const openConversation = async (friend) => {
    try {
      const res = await conversationsApi.create({ userId: friend.id });
      const conversation = res.conversation || res;
      navigate(`/messages/${conversation.id}`);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not open a conversation.'));
    }
  };

  const accept = (request) =>
    run(request.id, () => friendsApi.accept(request.id), 'Friend request accepted.');
  const decline = (request) =>
    run(request.id, () => friendsApi.decline(request.id), 'Friend request declined.');
  const cancel = (request) => run(request.id, () => friendsApi.cancel(request.id), 'Request cancelled.');
  const remove = (friend) =>
    run(friend.id, () => friendsApi.remove(friend.id), `Removed ${friend.username} from your friends.`);
  const block = (friend) =>
    run(friend.id, () => friendsApi.block(friend.id), `Blocked ${friend.username}.`);
  const unblock = (user) => run(user.id, () => friendsApi.unblock(user.id), `Unblocked ${user.username}.`);

  const lists = useMemo(() => {
    if (!data) return null;
    const matches = (list) =>
      list.filter((friend) => {
        if (!query.trim()) return true;
        const needle = query.trim().toLowerCase();
        return (
          friend.username?.toLowerCase().includes(needle) ||
          friend.displayName?.toLowerCase().includes(needle)
        );
      });
    return {
      all: matches(data.friends || []),
      online: matches(data.online || []),
      offline: matches(data.offline || []),
      incoming: data.incoming || [],
      outgoing: data.outgoing || [],
      blocked: (data.blocked || []).filter((user) =>
        query.trim() ? user.username.toLowerCase().includes(query.trim().toLowerCase()) : true
      ),
    };
  }, [data, query]);

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data || !lists) return <Loading label="Loading your friends…" />;

  const counts = data.counts || {};

  return (
    <div className="page">
      <PageHead
        eyebrow="Your circle"
        title="Friends"
        description="Everyone you play with, requests waiting on you, and players you have blocked."
        actions={
          <Button variant="primary" icon={UserPlus} onClick={() => navigate('/players')}>
            Find players
          </Button>
        }
      />

      <div className="stat-grid">
        <div className="stat">
          <span>Total friends</span>
          <strong>{counts.total ?? 0}</strong>
        </div>
        <div className="stat">
          <span>Online now</span>
          <strong className="ok-text">{counts.online ?? 0}</strong>
        </div>
        <div className="stat">
          <span>Requests received</span>
          <strong>{counts.incoming ?? 0}</strong>
        </div>
        <div className="stat">
          <span>Requests sent</span>
          <strong>{counts.outgoing ?? 0}</strong>
        </div>
      </div>

      <Tabs items={TABS} value={tab} onChange={(value) => setParams(value === 'all' ? {} : { tab: value })} />

      {tab !== 'requests' && tab !== 'blocked' && tab !== 'activity' && (
        <div className="search-wrap" style={{ maxWidth: 380 }}>
          <Search size={16} />
          <Input
            placeholder="Search your friends"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search friends"
          />
        </div>
      )}

      {tab === 'all' && (
        <Card>
          <CardHead title={`${lists.all.length} friends`} icon={Users} />
          {lists.all.length === 0 ? (
            <Empty icon={Users} title="No friends yet" action={<Button onClick={() => navigate('/players')}>Find players</Button>}>
              Send a friend request to start building your squad.
            </Empty>
          ) : (
            <div className="list">
              {lists.all.map((friend) => (
                <FriendRow
                  key={friend.id}
                  friend={friend}
                  busy={busyId === friend.id}
                  onMessage={openConversation}
                  onRemove={remove}
                  onBlock={block}
                />
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'online' && (
        <Card>
          <CardHead title="Online friends" icon={Activity} />
          {lists.online.length === 0 ? (
            <Empty icon={Activity} title="Nobody online right now">
              We will show your friends here as soon as they come online.
            </Empty>
          ) : (
            <div className="list">
              {lists.online.map((friend) => (
                <FriendRow
                  key={friend.id}
                  friend={friend}
                  busy={busyId === friend.id}
                  onMessage={openConversation}
                  onRemove={remove}
                  onBlock={block}
                />
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'requests' && (
        <div className="grid grid-2">
          <Card>
            <CardHead title="Waiting on you" icon={UserPlus} />
            {lists.incoming.length === 0 ? (
              <Empty icon={UserPlus} title="No pending requests">
                New friend requests will appear here.
              </Empty>
            ) : (
              <div className="list">
                {lists.incoming.map((request) => (
                  <RequestRow
                    key={request.id}
                    request={request}
                    direction="incoming"
                    busy={busyId === request.id}
                    onAccept={accept}
                    onDecline={decline}
                  />
                ))}
              </div>
            )}
          </Card>
          <Card>
            <CardHead title="Sent by you" icon={UserPlus} />
            {lists.outgoing.length === 0 ? (
              <Empty icon={UserPlus} title="No outgoing requests">
                Requests you send are listed here until they are answered.
              </Empty>
            ) : (
              <div className="list">
                {lists.outgoing.map((request) => (
                  <RequestRow
                    key={request.id}
                    request={request}
                    direction="outgoing"
                    busy={busyId === request.id}
                    onCancel={cancel}
                  />
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {tab === 'blocked' && (
        <Card>
          <CardHead title="Blocked players" icon={ShieldOff} />
          {lists.blocked.length === 0 ? (
            <Empty icon={ShieldOff} title="You have not blocked anyone">
              Blocked players cannot message you, send requests or see your profile.
            </Empty>
          ) : (
            <div className="list">
              {lists.blocked.map((user) => (
                <div className="list-row" key={user.id}>
                  <Avatar user={user} size={40} />
                  <div className="grow">
                    <strong>{user.displayName || user.username}</strong>
                    <div className="hint">@{user.username} · blocked {timeAgo(user.blockedAt)}</div>
                  </div>
                  <Button
                    size="sm"
                    variant="outline"
                    loading={busyId === user.id}
                    onClick={() => setConfirm({ type: 'unblock', user })}
                  >
                    Unblock
                  </Button>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === 'activity' && (
        <Card>
          <CardHead title="Friend activity" icon={Activity} />
          {!activity ? (
            <Loading label="Loading activity…" />
          ) : activity.length === 0 ? (
            <Empty icon={Activity} title="Nothing new yet">
              Squad joins and library additions from your friends show up here.
            </Empty>
          ) : (
            <div className="timeline">
              {activity.map((item, index) => (
                <div className="timeline-item" key={`${item.at}-${index}`}>
                  <span className="dot" />
                  <div>
                    <div>
                      <Link to={item.link || '#'} className="strong-link">
                        {item.user?.displayName || item.user?.username || 'A friend'}
                      </Link>{' '}
                      {item.text}
                    </div>
                    <div className="hint">{timeAgo(item.at)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {confirm?.type === 'unblock' && (
        <ConfirmModal
          title="Unblock player"
          message={`Unblock ${confirm.user.username}? They will be able to contact you again.`}
          confirmLabel="Unblock"
          busy={busyId === confirm.user.id}
          onConfirm={async () => {
            await unblock(confirm.user);
            setConfirm(null);
          }}
          onClose={() => setConfirm(null)}
        />
      )}
    </div>
  );
}
