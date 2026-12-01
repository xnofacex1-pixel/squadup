import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Crown,
  Hash,
  Megaphone,
  MessageSquare,
  Pin,
  Plus,
  Search,
  Settings2,
  Shield,
  Trash2,
  UserPlus,
  Users,
  Volume2,
  X,
} from 'lucide-react';
import { communitiesApi, errorMessage, friendsApi } from '../api.js';
import { useApp } from '../state.jsx';
import { formatTime, dayLabel, timeAgo } from '../format.js';
import { ReportModal } from '../components.jsx';
import { VoicePanel } from '../voice.jsx';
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
  Modal,
  PageHead,
  Select,
  Tabs,
  Textarea,
  useToast,
} from '../ui.jsx';

const ROLE_TONE = {
  owner: 'badge-brand',
  administrator: 'badge-brand',
  moderator: 'badge-warn',
  member: 'badge-muted',
};

export function Communities() {
  const { refreshCounts } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [query, setQuery] = useState('');
  const [gameFilter, setGameFilter] = useState(params.get('game') || '');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('browse');
  const [showCreate, setShowCreate] = useState(false);
  const [invites, setInvites] = useState([]);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [res, pending] = await Promise.all([
        communitiesApi.list({ q: query, mine: tab === 'mine' ? 1 : undefined }),
        communitiesApi.pendingInvites(),
      ]);
      setData(res);
      setInvites(pending.items || pending || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load communities.'));
    }
  }, [query, tab]);

  useEffect(() => {
    const timer = setTimeout(load, query ? 280 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  const visible = useMemo(() => {
    const items = data?.items || [];
    if (!gameFilter) return items;
    const needle = gameFilter.toLowerCase();
    return items.filter(
      (community) =>
        (community.game?.slug || '').toLowerCase() === needle ||
        (community.name || '').toLowerCase().includes(needle) ||
        (community.description || '').toLowerCase().includes(needle)
    );
  }, [data, gameFilter]);

  const acceptInvite = async (invite) => {
    setBusy(invite.id);
    try {
      await communitiesApi.acceptInvite(invite.id);
      toast.success(`You joined ${invite.communityName || 'the community'}.`);
      await load();
      await refreshCounts();
      if (invite.communityId) navigate(`/communities/${invite.communityId}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="page">
      <PageHead
        eyebrow="Communities"
        title="Communities"
        description="Servers with text and voice channels. Join a public community or create your own space."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setShowCreate(true)}>
            Create community
          </Button>
        }
      />

      {invites.length > 0 && (
        <Card className="highlight-card">
          <CardHead title={`Community invitations (${invites.length})`} icon={UserPlus} />
          <div className="list">
            {invites.map((invite) => (
              <div className="list-row" key={invite.id}>
                <Avatar
                  user={{ displayName: invite.communityName || 'Community', avatarUrl: invite.communityIconUrl }}
                  size={38}
                  square
                />
                <div className="grow">
                  <strong>{invite.communityName}</strong>
                  <div className="hint">
                    Invited by {invite.inviter?.displayName || invite.inviter?.username || 'a member'} ·{' '}
                    {timeAgo(invite.createdAt)}
                  </div>
                </div>
                <Button size="sm" variant="ok" loading={busy === invite.id} onClick={() => acceptInvite(invite)}>
                  Join
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  icon={X}
                  onClick={async () => {
                    try {
                      await communitiesApi.declineInvite(invite.id);
                      await load();
                    } catch (err) {
                      toast.error(errorMessage(err));
                    }
                  }}
                  aria-label="Decline invitation"
                />
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <div className="row row-between wrap" style={{ gap: 12 }}>
          <Tabs
            items={[
              { value: 'browse', label: 'Discover' },
              { value: 'mine', label: 'My communities' },
            ]}
            value={tab}
            onChange={setTab}
          />
          <div className="row wrap" style={{ gap: 8 }}>
            <div className="search-wrap">
              <Search size={16} />
              <Input
                placeholder="Search communities"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search communities"
              />
            </div>
            {gameFilter && (
              <Button size="sm" variant="ghost" icon={X} onClick={() => setGameFilter('')}>
                {gameFilter}
              </Button>
            )}
          </div>
        </div>
      </Card>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <Loading label="Loading communities…" />
      ) : visible.length === 0 ? (
        <Empty
          icon={Users}
          title={tab === 'mine' ? 'You have not joined a community yet' : 'No communities found'}
          action={<Button onClick={() => setShowCreate(true)}>Create a community</Button>}
        >
          {tab === 'mine'
            ? 'Join a public community to see its channels here.'
            : 'Try another search term or start your own community.'}
        </Empty>
      ) : (
        <div className="grid grid-2">
          {visible.map((community) => (
            <Card key={community.id} className="community-card">
              <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                <Avatar user={{ displayName: community.name, avatarUrl: community.iconUrl }} size={52} square />
                <div className="grow">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <Link to={`/communities/${community.id}`} className="strong-link">
                      {community.name}
                    </Link>
                    {community.visibility === 'private' && <Badge tone="badge-muted">Private</Badge>}
                    {community.myRole && <Badge tone={ROLE_TONE[community.myRole] || 'badge-muted'}>{community.myRole}</Badge>}
                  </div>
                  <div className="hint">
                    {community.memberCount} member{community.memberCount === 1 ? '' : 's'} · {community.channelCount || 0}{' '}
                    channels
                  </div>
                </div>
              </div>
              <p className="muted clamp-2" style={{ minHeight: 42 }}>
                {community.description || 'No description yet.'}
              </p>
              <div className="row row-between">
                <span className="tiny dim">
                  {community.lastMessageAt ? `Active ${timeAgo(community.lastMessageAt)}` : 'No messages yet'}
                </span>
                <Link to={`/communities/${community.id}`} className="btn btn-sm btn-outline">
                  {community.isMember ? 'Open' : 'View'}
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      {showCreate && (
        <CreateCommunityModal
          onClose={() => setShowCreate(false)}
          onCreated={(community) => {
            setShowCreate(false);
            refreshCounts();
            navigate(`/communities/${community.id}`);
          }}
        />
      )}
    </div>
  );
}

function CreateCommunityModal({ onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', description: '', visibility: 'public', rules: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await communitiesApi.create(form);
      toast.success('Community created with a general channel.');
      onCreated(res.community || res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Create a community"
      subtitle="You become the owner. A #general text channel and a voice room are created for you."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={form.name.trim().length < 3} onClick={submit}>
            Create community
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={submit}>
        <Field label="Community name">
          <Input value={form.name} onChange={(event) => set('name', event.target.value)} maxLength={48} placeholder="Valorant EU Hub" />
        </Field>
        <Field label="Description">
          <Textarea
            value={form.description}
            onChange={(event) => set('description', event.target.value)}
            rows={3}
            maxLength={400}
            placeholder="What is this community about?"
          />
        </Field>
        <Field label="Visibility">
          <Select value={form.visibility} onChange={(event) => set('visibility', event.target.value)}>
            <option value="public">Public — anyone can join</option>
            <option value="private">Private — invite only</option>
          </Select>
        </Field>
        <Field label="Rules" hint="Shown to members on the community page.">
          <Textarea value={form.rules} onChange={(event) => set('rules', event.target.value)} rows={3} maxLength={1000} />
        </Field>
        {error && <p className="form-error">{error}</p>}
      </form>
    </Modal>
  );
}

export function CommunityDetail() {
  const { id, channelId } = useParams();
  const { user, refreshCounts, realtimeTick, setPresence } = useApp();
  const toast = useToast();
  const navigate = useNavigate();

  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showMembers, setShowMembers] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showChannel, setShowChannel] = useState(false);
  const [reportTarget, setReportTarget] = useState(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const bottomRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await communitiesApi.get(id);
      setData(res);
      setPresence(res.members || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this community.'));
    }
  }, [id, setPresence]);

  useEffect(() => {
    load();
  }, [load]);

  const channels = data?.channels || [];
  const textChannels = channels.filter((channel) => channel.type !== 'voice');
  const voiceChannels = channels.filter((channel) => channel.type === 'voice');

  const activeChannel = useMemo(() => {
    if (!channels.length) return null;
    const wanted = channelId || textChannels[0]?.id;
    return channels.find((channel) => String(channel.id) === String(wanted)) || textChannels[0] || null;
  }, [channels, channelId, textChannels]);

  const loadMessages = useCallback(
    async (channel, { silent } = {}) => {
      if (!channel || channel.type === 'voice') {
        setMessages([]);
        return;
      }
      if (!silent) setLoadingMessages(true);
      try {
        const res = await communitiesApi.messages(channel.id, { limit: 50 });
        setMessages(res.messages || res.items || []);
      } catch (err) {
        if (!silent) toast.error(errorMessage(err, 'Could not load channel messages.'));
      } finally {
        setLoadingMessages(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    loadMessages(activeChannel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeChannel?.id]);

  useEffect(() => {
    if (!realtimeTick) return;
    load();
    loadMessages(activeChannel, { silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeTick]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, activeChannel?.id]);

  const send = async (event) => {
    event?.preventDefault();
    const body = draft.trim();
    if (!body || !activeChannel || sending) return;
    setSending(true);
    try {
      await communitiesApi.sendMessage(activeChannel.id, { body });
      setDraft('');
      await loadMessages(activeChannel, { silent: true });
    } catch (err) {
      toast.error(errorMessage(err, 'Message not sent.'));
    } finally {
      setSending(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <Loading label="Loading community…" />;

  const { community, members = [], pinnedMessages = [] } = data;
  const myRole = community.myRole;
  const canManage = ['owner', 'administrator'].includes(myRole);
  const canModerate = ['owner', 'administrator', 'moderator'].includes(myRole);
  const isMember = !!myRole;

  return (
    <div className="page">
      <button type="button" className="link-btn" onClick={() => navigate('/communities')}>
        <ArrowLeft size={14} /> All communities
      </button>

      <Card className="community-hero">
        <div className="row wrap" style={{ gap: 16, alignItems: 'flex-start' }}>
          <Avatar user={{ displayName: community.name, avatarUrl: community.iconUrl }} size={76} square />
          <div className="grow">
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <h1 className="h1-inline">{community.name}</h1>
              {myRole && <Badge tone={ROLE_TONE[myRole] || 'badge-muted'}>{myRole}</Badge>}
              {community.visibility === 'private' && <Badge tone="badge-muted">Private</Badge>}
            </div>
            <p className="muted" style={{ marginTop: 4 }}>
              {community.description || 'No description yet.'}
            </p>
            <div className="chips" style={{ marginTop: 8 }}>
              <span className="chip static">{community.memberCount} members</span>
              <span className="chip static">{channels.length} channels</span>
              <span className="chip static">Created {timeAgo(community.createdAt)}</span>
            </div>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {!isMember && (
              <Button
                variant="primary"
                icon={Plus}
                onClick={async () => {
                  try {
                    await communitiesApi.join(community.id);
                    toast.success('Community joined.');
                    await load();
                    await refreshCounts();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              >
                Join community
              </Button>
            )}
            {isMember && (
              <Button variant="outline" icon={Users} onClick={() => setShowMembers(true)}>
                Members
              </Button>
            )}
            {canManage && (
              <>
                <Button variant="outline" icon={UserPlus} onClick={() => setShowInvite(true)}>
                  Invite
                </Button>
                <Button variant="ghost" icon={Settings2} onClick={() => setShowSettings(true)}>
                  Manage
                </Button>
              </>
            )}
            {isMember && myRole !== 'owner' && (
              <Button variant="ghost" onClick={() => setConfirmLeave(true)}>
                Leave
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div className="community-layout">
        <Card className="channel-rail">
          <div className="rail-head">
            <strong>Channels</strong>
            {canManage && (
              <Button size="sm" variant="ghost" icon={Plus} onClick={() => setShowChannel(true)} aria-label="Create channel" />
            )}
          </div>
          <div className="list">
            {textChannels.map((channel) => (
              <Link
                key={channel.id}
                to={`/communities/${community.id}/${channel.id}`}
                className={`rail-item ${activeChannel?.id === channel.id ? 'active' : ''}`}
              >
                <Hash size={15} />
                <span className="clamp-1">{channel.name}</span>
                {channel.unread > 0 && <Badge tone="badge-brand">{channel.unread}</Badge>}
              </Link>
            ))}
          </div>
          {voiceChannels.length > 0 && (
            <>
              <div className="rail-head" style={{ marginTop: 12 }}>
                <strong>Voice</strong>
              </div>
              <div className="list">
                {voiceChannels.map((channel) => (
                  <Link
                    key={channel.id}
                    to={`/communities/${community.id}/${channel.id}`}
                    className={`rail-item ${activeChannel?.id === channel.id ? 'active' : ''}`}
                  >
                    <Volume2 size={15} />
                    <span className="clamp-1">{channel.name}</span>
                  </Link>
                ))}
              </div>
            </>
          )}
        </Card>

        <Card className="channel-main">
          {!activeChannel ? (
            <Empty icon={Hash} title="No channels yet">
              {canManage ? 'Create the first channel for this community.' : 'An administrator has not created channels yet.'}
            </Empty>
          ) : activeChannel.type === 'voice' ? (
            <>
              <CardHead title={`# ${activeChannel.name}`} icon={Volume2} />
              <p className="hint">{activeChannel.topic || 'Community voice room. Allow microphone access to talk.'}</p>
              <VoicePanel
                roomKey={`community:${community.id}`}
                title={activeChannel.name}
                hint="Voice runs peer-to-peer over WebRTC through this server's signalling. Microphone access is required."
              />
            </>
          ) : (
            <>
              <CardHead
                title={`# ${activeChannel.name}`}
                icon={Hash}
                action={
                  canModerate ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Trash2}
                      onClick={async () => {
                        if (!window.confirm(`Delete #${activeChannel.name}? Messages in it are removed.`)) return;
                        try {
                          await communitiesApi.deleteChannel(activeChannel.id);
                          toast.success('Channel deleted.');
                          await load();
                          navigate(`/communities/${community.id}`);
                        } catch (err) {
                          toast.error(errorMessage(err));
                        }
                      }}
                      aria-label="Delete channel"
                    />
                  ) : null
                }
              />
              {activeChannel.topic && <p className="hint">{activeChannel.topic}</p>}

              {pinnedMessages.filter((item) => item.channelId === activeChannel.id).length > 0 && (
                <div className="pinned">
                  <Pin size={14} />
                  <div>
                    {pinnedMessages
                      .filter((item) => item.channelId === activeChannel.id)
                      .map((item) => (
                        <div key={item.id} className="tiny">
                          <strong>{item.authorName}</strong>: {item.body}
                        </div>
                      ))}
                  </div>
                </div>
              )}

              <div className="thread-body scroll">
                {loadingMessages && messages.length === 0 ? (
                  <Loading label="Loading messages…" />
                ) : messages.length === 0 ? (
                  <Empty icon={MessageSquare} title="No messages yet">
                    Be the first to post in #{activeChannel.name}.
                  </Empty>
                ) : (
                  messages.map((message, index) => {
                    const previous = messages[index - 1];
                    const newDay = !previous || dayLabel(previous.createdAt) !== dayLabel(message.createdAt);
                    const mine = message.mine ?? message.senderId === user?.id;
                    return (
                      <div key={message.id}>
                        {newDay && <div className="day-sep">{dayLabel(message.createdAt)}</div>}
                        <div className={`msg ${mine ? 'mine' : ''}`}>
                          {!mine && <Avatar user={{ displayName: message.senderName }} size={30} />}
                          <div className="msg-bubble">
                            {!mine && <div className="msg-author">{message.senderName}</div>}
                            {message.deleted ? (
                              <em className="dim">This message was deleted.</em>
                            ) : (
                              <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{message.body}</p>
                            )}
                            <div className="msg-meta">
                              <span>{formatTime(message.createdAt)}</span>
                              {message.pinned && <Pin size={10} />}
                              {(mine || canModerate) && !message.deleted && (
                                <button
                                  type="button"
                                  className="msg-action"
                                  aria-label="Delete message"
                                  onClick={async () => {
                                    try {
                                      await communitiesApi.deleteMessage(message.id);
                                      await loadMessages(activeChannel, { silent: true });
                                    } catch (err) {
                                      toast.error(errorMessage(err));
                                    }
                                  }}
                                >
                                  <Trash2 size={12} />
                                </button>
                              )}
                              {canModerate && !message.deleted && (
                                <button
                                  type="button"
                                  className="msg-action"
                                  aria-label="Pin message"
                                  onClick={async () => {
                                    try {
                                      await communitiesApi.pinMessage(message.id);
                                      await load();
                                      toast.success('Pinned.');
                                    } catch (err) {
                                      toast.error(errorMessage(err));
                                    }
                                  }}
                                >
                                  <Pin size={12} />
                                </button>
                              )}
                              {!mine && !message.deleted && (
                                <button
                                  type="button"
                                  className="msg-action"
                                  aria-label="Report message"
                                  onClick={() =>
                                    setReportTarget({
                                      targetType: 'message',
                                      targetId: message.id,
                                      targetUserId: message.senderId,
                                      label: 'channel message',
                                    })
                                  }
                                >
                                  <Megaphone size={12} />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
                <div ref={bottomRef} />
              </div>

              {isMember ? (
                <form className="composer" onSubmit={send}>
                  <div className="row" style={{ gap: 8 }}>
                    <Input
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      placeholder={`Message #${activeChannel.name}`}
                      maxLength={2000}
                      aria-label="Channel message"
                    />
                    <Button type="submit" variant="primary" loading={sending} disabled={!draft.trim()}>
                      Send
                    </Button>
                  </div>
                </form>
              ) : (
                <p className="hint">Join this community to post in its channels.</p>
              )}
            </>
          )}
        </Card>
      </div>

      {community.rules && (
        <Card>
          <CardHead title="Community rules" icon={Shield} />
          <p className="muted" style={{ whiteSpace: 'pre-wrap' }}>
            {community.rules}
          </p>
        </Card>
      )}

      {showMembers && (
        <Modal title={`Members (${members.length})`} onClose={() => setShowMembers(false)} wide>
          <div className="list">
            {members.map((member) => (
              <div className="list-row" key={member.id}>
                <Avatar user={member} size={38} showStatus />
                <div className="grow">
                  <Link to={`/u/${member.username}`} className="strong-link">
                    {member.displayName || member.username}
                  </Link>
                  <div className="hint">@{member.username}</div>
                </div>
                <Badge tone={ROLE_TONE[member.role] || 'badge-muted'} icon={member.role === 'owner' ? Crown : Users}>
                  {member.role}
                </Badge>
                {canManage && member.role !== 'owner' && member.id !== user?.id && (
                  <>
                    <Select
                      value={member.role}
                      aria-label={`Role for ${member.username}`}
                      onChange={async (event) => {
                        try {
                          await communitiesApi.setMemberRole(community.id, member.id, event.target.value);
                          await load();
                          toast.success('Role updated.');
                        } catch (err) {
                          toast.error(errorMessage(err));
                        }
                      }}
                    >
                      <option value="member">member</option>
                      <option value="moderator">moderator</option>
                      <option value="administrator">administrator</option>
                    </Select>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={X}
                      aria-label={`Remove ${member.username}`}
                      onClick={async () => {
                        try {
                          await communitiesApi.removeMember(community.id, member.id);
                          await load();
                        } catch (err) {
                          toast.error(errorMessage(err));
                        }
                      }}
                    />
                  </>
                )}
              </div>
            ))}
          </div>
        </Modal>
      )}

      {showInvite && (
        <InviteToCommunityModal community={community} onClose={() => setShowInvite(false)} onInvited={() => { setShowInvite(false); load(); }} />
      )}

      {showChannel && (
        <CreateChannelModal
          communityId={community.id}
          onClose={() => setShowChannel(false)}
          onCreated={async (channel) => {
            setShowChannel(false);
            await load();
            if (channel?.id) navigate(`/communities/${community.id}/${channel.id}`);
          }}
        />
      )}

      {showSettings && (
        <ManageCommunityModal
          community={community}
          onClose={() => setShowSettings(false)}
          onSaved={() => {
            setShowSettings(false);
            load();
          }}
        />
      )}

      {confirmLeave && (
        <ConfirmModal
          title="Leave this community?"
          message="You will lose access to its channels until you join again."
          confirmLabel="Leave"
          danger
          onClose={() => setConfirmLeave(false)}
          onConfirm={async () => {
            try {
              await communitiesApi.leave(community.id);
              await refreshCounts();
              navigate('/communities');
            } catch (err) {
              toast.error(errorMessage(err));
            }
          }}
        />
      )}

      {reportTarget && <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />}
    </div>
  );
}

function InviteToCommunityModal({ community, onClose, onInvited }) {
  const toast = useToast();
  const [friends, setFriends] = useState(null);
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    friendsApi
      .list()
      .then((res) => setFriends(res.friends || []))
      .catch((err) => toast.error(errorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Modal title={`Invite to ${community.name}`} onClose={onClose}>
      {!friends ? (
        <Loading label="Loading friends…" />
      ) : friends.length === 0 ? (
        <Empty icon={UserPlus} title="No friends to invite">
          Add friends first, then invite them here.
        </Empty>
      ) : (
        <div className="list">
          {friends.map((friend) => (
            <div className="list-row" key={friend.id}>
              <Avatar user={friend} size={36} showStatus />
              <div className="grow">
                <strong>{friend.displayName || friend.username}</strong>
                <div className="hint">@{friend.username}</div>
              </div>
              <Button
                size="sm"
                variant="primary"
                loading={busy === friend.id}
                onClick={async () => {
                  setBusy(friend.id);
                  try {
                    await communitiesApi.invite(community.id, { userId: friend.id });
                    toast.success('Invitation sent.');
                    onInvited();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  } finally {
                    setBusy(null);
                  }
                }}
              >
                Invite
              </Button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function CreateChannelModal({ communityId, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', type: 'text', topic: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await communitiesApi.createChannel(communityId, form);
      toast.success('Channel created.');
      onCreated(res.channel || res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Create channel"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={form.name.trim().length < 2} onClick={submit}>
            Create
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Channel name" hint="Lowercase letters, numbers and dashes.">
          <Input value={form.name} onChange={(event) => set('name', event.target.value)} placeholder="looking-for-group" />
        </Field>
        <Field label="Type">
          <Select value={form.type} onChange={(event) => set('type', event.target.value)}>
            <option value="text">Text channel</option>
            <option value="voice">Voice channel</option>
          </Select>
        </Field>
        <Field label="Topic">
          <Input value={form.topic} onChange={(event) => set('topic', event.target.value)} maxLength={200} />
        </Field>
        {error && <p className="form-error">{error}</p>}
      </div>
    </Modal>
  );
}

function ManageCommunityModal({ community, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: community.name,
    description: community.description || '',
    rules: community.rules || '',
    visibility: community.visibility,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await communitiesApi.update(community.id, form);
      toast.success('Community updated.');
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Manage community"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} onClick={save}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Name">
          <Input value={form.name} onChange={(event) => set('name', event.target.value)} maxLength={48} />
        </Field>
        <Field label="Description">
          <Textarea value={form.description} onChange={(event) => set('description', event.target.value)} rows={3} maxLength={400} />
        </Field>
        <Field label="Rules">
          <Textarea value={form.rules} onChange={(event) => set('rules', event.target.value)} rows={4} maxLength={1000} />
        </Field>
        <Field label="Visibility">
          <Select value={form.visibility} onChange={(event) => set('visibility', event.target.value)}>
            <option value="public">Public</option>
            <option value="private">Private</option>
          </Select>
        </Field>
        {error && <p className="form-error">{error}</p>}
      </div>
    </Modal>
  );
}
