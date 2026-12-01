import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Image as ImageIcon,
  Info,
  MessageSquare,
  MoreVertical,
  Paperclip,
  Plus,
  Search,
  Send,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { conversationsApi, errorMessage, friendsApi } from '../api.js';
import { useApp } from '../state.jsx';
import { formatTime, dayLabel, timeAgo } from '../format.js';
import { ReportModal } from '../components.jsx';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Empty,
  ErrorState,
  Input,
  Loading,
  Modal,
  PageHead,
  useToast,
} from '../ui.jsx';

export function Messages() {
  const { id } = useParams();
  const { user, realtimeTick, refreshCounts, setPresence } = useApp();
  const toast = useToast();
  const navigate = useNavigate();

  const [list, setList] = useState(null);
  const [listError, setListError] = useState(null);
  const [query, setQuery] = useState('');
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);
  const [threadError, setThreadError] = useState(null);
  const [draft, setDraft] = useState('');
  const [attachment, setAttachment] = useState(null);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showDetails, setShowDetails] = useState(false);
  const [reportTarget, setReportTarget] = useState(null);
  const bottomRef = useRef(null);
  const fileRef = useRef(null);

  const loadList = useCallback(async () => {
    try {
      setListError(null);
      const res = await conversationsApi.list();
      const items = res.items || [];
      setList(items);
      setPresence(
        items
          .map((conversation) => conversation.otherUser)
          .filter(Boolean)
          .map((other) => ({ ...other }))
      );
    } catch (err) {
      setListError(errorMessage(err, 'Could not load conversations.'));
    }
  }, [setPresence]);

  useEffect(() => {
    loadList();
  }, [loadList]);

  const loadThread = useCallback(
    async (conversationId, { silent } = {}) => {
      if (!silent) setLoadingThread(true);
      try {
        setThreadError(null);
        const res = await conversationsApi.get(conversationId);
        setThread(res.conversation);
        setMessages(res.messages || []);
        setHasMore(!!res.hasMore);
        if (!silent) await conversationsApi.read(conversationId).catch(() => {});
        refreshCounts();
      } catch (err) {
        setThreadError(errorMessage(err, 'Could not open this conversation.'));
      } finally {
        setLoadingThread(false);
      }
    },
    [refreshCounts]
  );

  useEffect(() => {
    if (!id) {
      setThread(null);
      setMessages([]);
      return;
    }
    loadThread(id);
  }, [id, loadThread]);

  /* refresh the open thread and the inbox when realtime events arrive */
  useEffect(() => {
    if (!realtimeTick) return;
    loadList();
    if (id) loadThread(id, { silent: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [realtimeTick]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: 'end' });
  }, [messages.length, id]);

  const filtered = useMemo(() => {
    const items = list || [];
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(
      (conversation) =>
        (conversation.title || '').toLowerCase().includes(needle) ||
        (conversation.otherUser?.username || '').toLowerCase().includes(needle) ||
        (conversation.lastMessage?.body || '').toLowerCase().includes(needle)
    );
  }, [list, query]);

  const send = async (event) => {
    event?.preventDefault();
    const body = draft.trim();
    if ((!body && !attachment) || !id || sending) return;
    setSending(true);
    try {
      await conversationsApi.send(id, { body, attachmentUrl: attachment?.url || null });
      setDraft('');
      setAttachment(null);
      await loadThread(id, { silent: true });
      await loadList();
    } catch (err) {
      toast.error(errorMessage(err, 'Message not sent.'));
    } finally {
      setSending(false);
    }
  };

  const uploadFile = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await conversationsApi.uploadAttachment(file);
      setAttachment({ url: res.url, name: file.name });
    } catch (err) {
      toast.error(errorMessage(err, 'Could not upload that image.'));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const removeMessage = async (message) => {
    try {
      await conversationsApi.deleteMessage(id, message.id);
      setMessages((prev) => prev.map((item) => (item.id === message.id ? { ...item, deleted: true, body: '' } : item)));
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const startConversation = async (friend) => {
    try {
      const res = await conversationsApi.create({ userId: friend.id });
      const conversation = res.conversation || res;
      setShowNew(false);
      await loadList();
      navigate(`/messages/${conversation.id}`);
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const active = thread;

  return (
    <div className="page">
      <PageHead
        eyebrow="Messages"
        title="Messages"
        description="Direct messages and group chats. Messages are stored on the server and stay after a refresh."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setShowNew(true)}>
            New message
          </Button>
        }
      />

      {listError ? (
        <ErrorState message={listError} onRetry={loadList} />
      ) : (
        <div className={`messenger ${id ? 'has-thread' : ''}`}>
          <Card className="messenger-list">
            <div className="search-wrap">
              <Search size={16} />
              <Input
                placeholder="Search conversations"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search conversations"
              />
            </div>

            {!list ? (
              <Loading label="Loading conversations…" />
            ) : filtered.length === 0 ? (
              <Empty icon={MessageSquare} title="No conversations">
                Start a chat with a friend to see it here.
              </Empty>
            ) : (
              <div className="list scroll">
                {filtered.map((conversation) => (
                  <button
                    type="button"
                    key={conversation.id}
                    className={`list-row conv ${conversation.id === id ? 'active' : ''}`}
                    onClick={() => navigate(`/messages/${conversation.id}`)}
                  >
                    <Avatar
                      user={{
                        displayName: conversation.title,
                        avatarUrl: conversation.avatarUrl,
                        status: conversation.otherUser?.status,
                      }}
                      size={42}
                      showStatus={!!conversation.otherUser}
                    />
                    <div className="grow" style={{ textAlign: 'left' }}>
                      <div className="row" style={{ gap: 8 }}>
                        <strong className="clamp-1">{conversation.title}</strong>
                        <span className="tiny dim">{timeAgo(conversation.lastMessageAt)}</span>
                      </div>
                      <div className="hint clamp-1">
                        {conversation.lastMessage
                          ? `${
                              conversation.lastMessage.senderId === user?.id
                                ? 'You'
                                : conversation.lastMessage.senderName
                            }: ${conversation.lastMessage.body || 'Image'}`
                          : 'No messages yet'}
                      </div>
                    </div>
                    {conversation.unread > 0 && <Badge tone="badge-brand">{conversation.unread}</Badge>}
                  </button>
                ))}
              </div>
            )}
          </Card>

          <Card className="messenger-thread">
            {!id ? (
              <Empty icon={MessageSquare} title="Select a conversation">
                Pick a chat from the list, or start a new one with a friend.
              </Empty>
            ) : threadError ? (
              <ErrorState message={threadError} onRetry={() => loadThread(id)} />
            ) : loadingThread && !active ? (
              <Loading label="Opening conversation…" />
            ) : !active ? (
              <Loading label="Opening conversation…" />
            ) : (
              <>
                <div className="thread-head">
                  <Button
                    variant="ghost"
                    icon={ArrowLeft}
                    className="mobile-only"
                    onClick={() => navigate('/messages')}
                    aria-label="Back to conversations"
                  />
                  <Avatar
                    user={{
                      displayName: active.title,
                      avatarUrl: active.avatarUrl,
                      status: active.otherUser?.status,
                    }}
                    size={40}
                    showStatus={!!active.otherUser}
                  />
                  <div className="grow">
                    <strong>{active.title}</strong>
                    <div className="hint">
                      {active.otherUser
                        ? active.otherUser.status === 'online'
                          ? 'Online'
                          : `Last seen ${timeAgo(active.otherUser.lastSeen)}`
                        : `${active.memberCount || active.members?.length || 0} members`}
                    </div>
                  </div>
                  <Button variant="ghost" icon={Info} onClick={() => setShowDetails(true)} aria-label="Conversation details" />
                </div>

                <div className="thread-body scroll">
                  {messages.length === 0 ? (
                    <Empty icon={MessageSquare} title="No messages yet">
                      Say hello — your messages are saved on the server.
                    </Empty>
                  ) : (
                    <>
                      {hasMore && (
                        <div className="row" style={{ justifyContent: 'center' }}>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={async () => {
                              try {
                                const oldest = messages[0]?.createdAt;
                                const res = await conversationsApi.messages(id, { before: oldest, limit: 50 });
                                setMessages((prev) => [...(res.messages || []), ...prev]);
                                setHasMore(!!res.hasMore);
                              } catch (err) {
                                toast.error(errorMessage(err));
                              }
                            }}
                          >
                            Load earlier messages
                          </Button>
                        </div>
                      )}
                      {messages.map((message, index) => {
                        const mine = message.mine ?? message.senderId === user?.id;
                        const previous = messages[index - 1];
                        const newDay =
                          !previous || dayLabel(previous.createdAt) !== dayLabel(message.createdAt);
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
                                  <>
                                    {message.body && <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{message.body}</p>}
                                    {message.attachmentUrl && (
                                      <a href={message.attachmentUrl} target="_blank" rel="noreferrer">
                                        <img
                                          src={message.attachmentUrl}
                                          alt="Attachment"
                                          className="msg-image"
                                          loading="lazy"
                                        />
                                      </a>
                                    )}
                                  </>
                                )}
                                <div className="msg-meta">
                                  <span>{formatTime(message.createdAt)}</span>
                                  {mine && !message.deleted && (
                                    <button
                                      type="button"
                                      className="msg-action"
                                      onClick={() => removeMessage(message)}
                                      aria-label="Delete message"
                                    >
                                      <Trash2 size={12} />
                                    </button>
                                  )}
                                  {!mine && !message.deleted && (
                                    <button
                                      type="button"
                                      className="msg-action"
                                      onClick={() =>
                                        setReportTarget({
                                          targetType: 'message',
                                          targetId: message.id,
                                          targetUserId: message.senderId,
                                          label: 'message',
                                        })
                                      }
                                      aria-label="Report message"
                                    >
                                      <MoreVertical size={12} />
                                    </button>
                                  )}
                                </div>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </>
                  )}
                  <div ref={bottomRef} />
                </div>

                <form className="composer" onSubmit={send}>
                  {attachment && (
                    <div className="attachment-preview">
                      <img src={attachment.url} alt={attachment.name} />
                      <button type="button" onClick={() => setAttachment(null)} aria-label="Remove attachment">
                        <X size={14} />
                      </button>
                    </div>
                  )}
                  <div className="row" style={{ gap: 8 }}>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      hidden
                      onChange={(event) => uploadFile(event.target.files?.[0])}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      icon={ImageIcon}
                      loading={uploading}
                      onClick={() => fileRef.current?.click()}
                      aria-label="Attach an image"
                    />
                    <Input
                      value={draft}
                      onChange={(event) => setDraft(event.target.value)}
                      placeholder="Write a message…"
                      maxLength={4000}
                      aria-label="Message"
                    />
                    <Button
                      type="submit"
                      variant="primary"
                      icon={Send}
                      loading={sending}
                      disabled={!draft.trim() && !attachment}
                    >
                      <span className="desktop-only">Send</span>
                    </Button>
                  </div>
                </form>
              </>
            )}
          </Card>
        </div>
      )}

      {showNew && <NewConversationModal onClose={() => setShowNew(false)} onPick={startConversation} />}

      {showDetails && active && (
        <Modal title="Conversation details" onClose={() => setShowDetails(false)}>
          <div className="stack">
            <div className="row" style={{ gap: 12 }}>
              <Avatar user={{ displayName: active.title, avatarUrl: active.avatarUrl }} size={56} />
              <div>
                <strong>{active.title}</strong>
                <div className="hint">{active.otherUser ? `@${active.otherUser.username}` : 'Group conversation'}</div>
              </div>
            </div>
            <dl className="kv">
              <dt>Type</dt>
              <dd>{active.type === 'group' ? 'Group chat' : 'Direct message'}</dd>
              <dt>Members</dt>
              <dd>{active.memberCount || active.members?.length || 2}</dd>
              <dt>Started</dt>
              <dd>{timeAgo(active.createdAt)}</dd>
            </dl>
            {Array.isArray(active.members) && active.members.length > 0 && (
              <div className="list">
                {active.members.map((member) => (
                  <div className="list-row" key={member.id}>
                    <Avatar user={member} size={32} showStatus />
                    <div className="grow">
                      <strong>{member.displayName || member.username}</strong>
                      <div className="hint">@{member.username}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}

      {reportTarget && <ReportModal target={reportTarget} onClose={() => setReportTarget(null)} />}
    </div>
  );
}

function NewConversationModal({ onClose, onPick }) {
  const toast = useToast();
  const [friends, setFriends] = useState(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    friendsApi
      .list()
      .then((res) => setFriends(res.friends || []))
      .catch((err) => toast.error(errorMessage(err)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const visible = useMemo(() => {
    if (!friends) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return friends;
    return friends.filter(
      (friend) =>
        friend.username.toLowerCase().includes(needle) ||
        (friend.displayName || '').toLowerCase().includes(needle)
    );
  }, [friends, query]);

  return (
    <Modal title="New message" subtitle="Pick a friend to start a direct conversation." onClose={onClose}>
      <div className="search-wrap">
        <Search size={16} />
        <Input placeholder="Search friends" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      {!friends ? (
        <Loading label="Loading friends…" />
      ) : visible.length === 0 ? (
        <Empty icon={UserPlus} title="No friends to message">
          Add friends from Find Players first.
        </Empty>
      ) : (
        <div className="list">
          {visible.map((friend) => (
            <button type="button" key={friend.id} className="list-row" onClick={() => onPick(friend)}>
              <Avatar user={friend} size={38} showStatus />
              <div className="grow" style={{ textAlign: 'left' }}>
                <strong>{friend.displayName || friend.username}</strong>
                <div className="hint">@{friend.username}</div>
              </div>
              <MessageSquare size={16} />
            </button>
          ))}
        </div>
      )}
    </Modal>
  );
}
