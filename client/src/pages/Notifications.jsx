import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, BellOff, CheckCheck, Filter, Trash2, X } from 'lucide-react';
import { errorMessage, notificationsApi } from '../api.js';
import { useApp } from '../state.jsx';
import { timeAgo } from '../format.js';
import { Avatar, Badge, Button, Card, Empty, ErrorState, Loading, PageHead, Select, useToast } from '../ui.jsx';

const TYPE_LABELS = {
  friend_request: 'Friend requests',
  friend_accept: 'Accepted requests',
  message: 'Messages',
  squad_invite: 'Squad invitations',
  squad_join: 'Squad activity',
  community_invite: 'Community invitations',
  community_announcement: 'Community announcements',
  moderation: 'Moderation notices',
  security: 'Account security',
  support: 'Support updates',
};

const TONE = {
  friend_request: 'badge-brand',
  friend_accept: 'badge-ok',
  message: 'badge-brand',
  squad_invite: 'badge-brand',
  moderation: 'badge-danger',
  security: 'badge-warn',
};

export function Notifications() {
  const { refreshCounts, user } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('all');
  const [type, setType] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await notificationsApi.list();
      setData(res);
    } catch (err) {
      setError(errorMessage(err, 'Could not load notifications.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const items = data?.items || [];

  const visible = useMemo(() => {
    return items.filter((item) => {
      if (tab === 'unread' && item.read) return false;
      if (tab === 'read' && !item.read) return false;
      if (type && item.type !== type) return false;
      return true;
    });
  }, [items, tab, type]);

  const unread = data?.unread ?? items.filter((item) => !item.read).length;

  const types = useMemo(() => {
    const seen = new Set(items.map((item) => item.type));
    return [...seen];
  }, [items]);

  const open = async (notification) => {
    if (!notification.read) {
      try {
        await notificationsApi.read(notification.id);
        setData((prev) =>
          prev
            ? {
                ...prev,
                unread: Math.max(0, (prev.unread || 1) - 1),
                items: prev.items.map((item) => (item.id === notification.id ? { ...item, read: true } : item)),
              }
            : prev
        );
        refreshCounts();
      } catch {
        /* opening the destination is still useful even if the read call fails */
      }
    }
    if (notification.link) navigate(notification.link);
  };

  const markAll = async () => {
    setBusy(true);
    try {
      await notificationsApi.readAll();
      setData((prev) =>
        prev ? { ...prev, unread: 0, items: prev.items.map((item) => ({ ...item, read: true })) } : prev
      );
      await refreshCounts();
      toast.success('All notifications marked as read.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (notification) => {
    try {
      await notificationsApi.remove(notification.id);
      setData((prev) =>
        prev
          ? {
              ...prev,
              unread: notification.read ? prev.unread : Math.max(0, (prev.unread || 1) - 1),
              items: prev.items.filter((item) => item.id !== notification.id),
            }
          : prev
      );
      await refreshCounts();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  const clearAll = async () => {
    if (!items.length) return;
    setBusy(true);
    try {
      await notificationsApi.clear();
      setData({ items: [], total: 0, unread: 0 });
      await refreshCounts();
      toast.success('Notification center cleared.');
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <Loading label="Loading notifications…" />;

  return (
    <div className="page">
      <PageHead
        eyebrow="Inbox"
        title="Notifications"
        description="Friend requests, messages, invitations, moderation notices and security alerts in one place."
        actions={
          <>
            <Button variant="outline" icon={CheckCheck} onClick={markAll} loading={busy} disabled={!unread}>
              Mark all read
            </Button>
            <Button variant="ghost" icon={Trash2} onClick={clearAll} disabled={!items.length}>
              Clear all
            </Button>
          </>
        }
      />

      <Card>
        <div className="row row-between wrap">
          <div className="tabs">
            {[
              { value: 'all', label: 'All', count: items.length },
              { value: 'unread', label: 'Unread', count: unread },
              { value: 'read', label: 'Read', count: items.filter((item) => item.read).length },
            ].map((option) => (
              <button
                key={option.value}
                type="button"
                className={`tab ${tab === option.value ? 'active' : ''}`}
                onClick={() => setTab(option.value)}
              >
                {option.label}
                {option.count > 0 && <span className="tab-count">{option.count}</span>}
              </button>
            ))}
          </div>
          <label className="field inline">
            <Filter size={14} />
            <Select value={type} onChange={(event) => setType(event.target.value)} aria-label="Filter by type">
              <option value="">Every type</option>
              {types.map((value) => (
                <option key={value} value={value}>
                  {TYPE_LABELS[value] || value}
                </option>
              ))}
            </Select>
          </label>
        </div>
      </Card>

      {visible.length === 0 ? (
        <Empty icon={BellOff} title="You are all caught up">
          {items.length === 0
            ? 'New activity on your account will appear here.'
            : 'No notifications match the current filter.'}
        </Empty>
      ) : (
        <div className="list">
          {visible.map((notification) => (
            <Card key={notification.id} className={`notification ${notification.read ? '' : 'unread'}`}>
              <div className="list-row" style={{ border: 0, padding: 0 }}>
                <Avatar
                  user={notification.actor || { displayName: notification.title }}
                  size={40}
                />
                <div className="grow">
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <strong>{notification.title}</strong>
                    <Badge tone={TONE[notification.type] || 'badge-muted'}>
                      {TYPE_LABELS[notification.type] || 'Update'}
                    </Badge>
                    {!notification.read && <Badge tone="badge-brand">New</Badge>}
                  </div>
                  {notification.body && <div className="muted clamp-3">{notification.body}</div>}
                  <div className="tiny dim">{timeAgo(notification.createdAt)}</div>
                </div>
                <div className="row" style={{ gap: 4 }}>
                  {notification.link && (
                    <Button size="sm" variant="outline" onClick={() => open(notification)}>
                      Open
                    </Button>
                  )}
                  {!notification.link && !notification.read && (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Bell}
                      onClick={async () => {
                        await notificationsApi.read(notification.id).catch(() => {});
                        await load();
                        refreshCounts();
                      }}
                    >
                      <span className="desktop-only">Mark read</span>
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" icon={X} onClick={() => remove(notification)} aria-label="Delete notification" />
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <div className="hint">
        Manage which notifications you receive in{' '}
        <Link to="/settings?section=notifications" className="link-btn">
          notification settings
        </Link>
        . Signed in as {user?.username}.
      </div>
    </div>
  );
}
