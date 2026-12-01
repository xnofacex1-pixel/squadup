import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Flag, Gamepad2, Globe2, MessageSquare, Monitor, Star, Swords, UserPlus } from 'lucide-react';
import { friendsApi, conversationsApi, reportsApi } from './api.js';
import { useApp } from './state.jsx';
import { Avatar, Badge, Button, Field, Input, Modal, Select, Textarea, useToast } from './ui.jsx';
import { formatRelative, GAME_PLACEHOLDER, PRESENCE } from './format.js';

/* ------------------------------------------------------------------ *
 * Player card — used on dashboard, discovery and friend lists
 * ------------------------------------------------------------------ */

export function PlayerCard({ player, onChanged, compact = false }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [relationship, setRelationship] = useState(player.relationship || {});
  const status = player.status || 'offline';
  const game = player.favoriteGame;

  const addFriend = async () => {
    setBusy(true);
    try {
      await friendsApi.request({ userId: player.id });
      setRelationship((rel) => ({ ...rel, outgoing: { id: 'pending' } }));
      toast.success(`Friend request sent to ${player.displayName || player.username}.`);
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const accept = async () => {
    if (!relationship.incoming?.id) return;
    setBusy(true);
    try {
      await friendsApi.accept(relationship.incoming.id);
      setRelationship((rel) => ({ ...rel, friend: true, incoming: null }));
      toast.success('Friend request accepted.');
      onChanged?.();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  const message = async () => {
    setBusy(true);
    try {
      const res = await conversationsApi.create({ userId: player.id });
      navigate(`/messages/${res.conversation?.id || res.id}`);
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className={`player-card ${compact ? 'compact' : ''}`}>
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        <Avatar user={player} size={compact ? 44 : 52} showStatus ring={status === 'online'} />
        <div className="grow" style={{ minWidth: 0 }}>
          <Link to={`/u/${player.username}`} className="player-name">
            {player.displayName || player.username}
          </Link>
          <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginTop: 2 }}>
            <span className="muted small">@{player.username}</span>
            <span className={`presence-text ${status}`}>{PRESENCE[status]?.label || 'Offline'}</span>
          </div>
        </div>
        {player.experience && <Badge tone="badge-muted">{player.experience}</Badge>}
      </div>

      {player.bio && !compact && <p className="clamp-2 muted small" style={{ marginTop: 10 }}>{player.bio}</p>}

      <div className="player-meta">
        <span title="Favorite game">
          <Gamepad2 size={13} /> {game?.name || GAME_PLACEHOLDER}
        </span>
        <span title="Platform">
          <Monitor size={13} /> {player.platformLabel || 'Any platform'}
        </span>
        <span title="Region">
          <Globe2 size={13} /> {player.regionLabel || 'Global'}
        </span>
      </div>

      {player.sharedGames?.length > 0 && (
        <div className="row row-wrap" style={{ gap: 6, marginTop: 8 }}>
          <span className="hint">Plays your games:</span>
          {player.sharedGames.slice(0, 3).map((g) => (
            <Badge key={g.id} tone="badge-brand">
              {g.name}
            </Badge>
          ))}
        </div>
      )}

      <div className="player-actions">
        <Link to={`/u/${player.username}`} className="btn btn-outline btn-sm">
          View profile
        </Link>
        {relationship.friend ? (
          <Button size="sm" variant="ghost" icon={MessageSquare} onClick={message} loading={busy}>
            Message
          </Button>
        ) : relationship.incoming ? (
          <Button size="sm" variant="ok" icon={Check} onClick={accept} loading={busy}>
            Accept request
          </Button>
        ) : relationship.outgoing ? (
          <Button size="sm" variant="ghost" disabled>
            Request sent
          </Button>
        ) : (
          <Button size="sm" variant="primary" icon={UserPlus} onClick={addFriend} loading={busy}>
            Add friend
          </Button>
        )}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ *
 * Report dialog — shared by profiles, squads, communities and messages
 * ------------------------------------------------------------------ */

export function ReportModal({ target, onClose }) {
  const { reportCategories } = useApp();
  const toast = useToast();
  const [category, setCategory] = useState('');
  const [explanation, setExplanation] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    if (!category) return toast.error('Choose a report category.');
    if (explanation.trim().length < 10) return toast.error('Please describe the problem in at least 10 characters.');
    setBusy(true);
    try {
      await reportsApi.create({
        targetType: target.targetType,
        targetId: target.targetId,
        targetUserId: target.targetUserId || undefined,
        category,
        explanation: explanation.trim(),
      });
      toast.success('Report submitted. Our moderation team will review it.');
      onClose();
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Report content"
      subtitle="Reports are private. The person you report will not be told who submitted it."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="danger" onClick={submit} loading={busy} icon={Flag}>
            Submit report
          </Button>
        </>
      }
    >
      <form className="stack" onSubmit={submit}>
        <Field label="Category" htmlFor="report-category">
          <Select id="report-category" value={category} onChange={(e) => setCategory(e.target.value)} required>
            <option value="">Select a reason…</option>
            {(reportCategories.length
              ? reportCategories
              : ['Harassment', 'Hate speech', 'Spam', 'Impersonation', 'Cheating', 'Inappropriate content', 'Other']
            ).map((c) => {
              const value = typeof c === 'string' ? c : c.value || c.slug;
              const label = typeof c === 'string' ? c : c.label || c.name;
              return (
                <option key={value} value={value}>
                  {label}
                </option>
              );
            })}
          </Select>
        </Field>
        <Field label="What happened?" htmlFor="report-body" hint="Include links, times or quotes that help us review this.">
          <Textarea
            id="report-body"
            rows={5}
            value={explanation}
            maxLength={1000}
            onChange={(e) => setExplanation(e.target.value)}
            placeholder="Describe the behaviour or content you are reporting…"
          />
        </Field>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ *
 * Game picker — onboarding, profile editor and settings
 * ------------------------------------------------------------------ */

export function GamePicker({ games = [], selected = [], favorite = null, onChange, max = 12 }) {
  const [query, setQuery] = useState('');
  const chosen = new Set(selected.map((g) => (typeof g === 'string' ? g : g.slug)));
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return games.filter((g) => !q || g.name.toLowerCase().includes(q) || (g.genre || '').toLowerCase().includes(q));
  }, [games, query]);

  const toggle = (slug) => {
    const next = new Set(chosen);
    if (next.has(slug)) next.delete(slug);
    else if (next.size >= max) return;
    else next.add(slug);
    onChange([...next], favorite && next.has(favorite) ? favorite : [...next][0] || null);
  };

  const setFav = (slug) => {
    if (!chosen.has(slug)) return;
    onChange([...chosen], slug);
  };

  return (
    <div className="stack">
      <div className="row" style={{ gap: 8 }}>
        <Input placeholder="Filter games…" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Filter games" />
        <Badge tone="badge-brand">{chosen.size} selected</Badge>
      </div>
      <div className="game-grid">
        {filtered.map((g) => {
          const active = chosen.has(g.slug);
          const isFav = favorite === g.slug;
          return (
            <button
              type="button"
              key={g.slug}
              className={`game-chip ${active ? 'active' : ''}`}
              onClick={() => toggle(g.slug)}
              aria-pressed={active}
            >
              <span className="game-chip-icon" style={{ background: g.accent || 'var(--panel-3)' }}>
                {g.icon ? <img src={g.icon} alt="" /> : <Gamepad2 size={16} />}
              </span>
              <span className="grow" style={{ textAlign: 'left', minWidth: 0 }}>
                <strong>{g.name}</strong>
                <em>{g.genre || 'Game'}</em>
              </span>
              {active && (
                <span
                  className={`fav-toggle ${isFav ? 'on' : ''}`}
                  role="button"
                  tabIndex={0}
                  title={isFav ? 'Favorite game' : 'Set as favorite'}
                  onClick={(e) => {
                    e.stopPropagation();
                    setFav(g.slug);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.stopPropagation();
                      setFav(g.slug);
                    }
                  }}
                >
                  <Star size={14} fill={isFav ? 'currentColor' : 'none'} />
                </span>
              )}
            </button>
          );
        })}
        {filtered.length === 0 && <p className="hint">No games match that filter.</p>}
      </div>
      <p className="hint">Tap a game to add it to your profile. Tap the star to make it your favorite.</p>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Small shared pieces
 * ------------------------------------------------------------------ */

export function UserRow({ user, right, meta }) {
  return (
    <div className="user-row">
      <Avatar user={user} size={38} showStatus />
      <div className="grow" style={{ minWidth: 0 }}>
        <Link to={`/u/${user.username}`} className="strong-link">
          {user.displayName || user.username}
        </Link>
        <div className="hint">{meta || `@${user.username}`}</div>
      </div>
      {right}
    </div>
  );
}

export function SquadCard({ squad }) {
  return (
    <Link to={`/squads/${squad.id}`} className="squad-card">
      <div className="squad-card-top">
        {squad.imageUrl ? (
          <img src={squad.imageUrl} alt="" className="squad-thumb" />
        ) : (
          <span className="squad-thumb placeholder">
            <Swords size={20} />
          </span>
        )}
        <div className="grow" style={{ minWidth: 0 }}>
          <strong className="clamp-1">{squad.name}</strong>
          <div className="hint clamp-1">
            {squad.game?.name || 'Multi-game'} · {squad.regionLabel || 'Global'}
          </div>
        </div>
        {squad.visibility === 'private' && <Badge tone="badge-muted">Private</Badge>}
      </div>
      <p className="clamp-2 muted small">{squad.description || 'No description yet.'}</p>
      <div className="squad-card-foot">
        <span className="hint">
          {squad.memberCount}/{squad.maxMembers} members
        </span>
        {squad.myRole ? (
          <Badge tone="badge-brand">{squad.myRole}</Badge>
        ) : squad.invitePending ? (
          <Badge tone="badge-warn">Invited</Badge>
        ) : (
          <Badge tone="badge-muted">{squad.isFull ? 'Full' : 'Open'}</Badge>
        )}
      </div>
    </Link>
  );
}

export function CommunityCard({ community }) {
  return (
    <Link to={`/communities/${community.id}`} className="community-card">
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
        {community.iconUrl ? (
          <img src={community.iconUrl} alt="" className="community-icon" />
        ) : (
          <span className="community-icon placeholder">{community.name.slice(0, 1).toUpperCase()}</span>
        )}
        <div className="grow" style={{ minWidth: 0 }}>
          <strong className="clamp-1">{community.name}</strong>
          <div className="hint clamp-1">
            {community.memberCount} members · {community.channelCount} channels
          </div>
        </div>
        {community.myRole ? <Badge tone="badge-brand">{community.myRole}</Badge> : <Badge tone="badge-muted">Public</Badge>}
      </div>
      <p className="clamp-2 muted small">{community.description || 'No description yet.'}</p>
      {community.lastMessageAt && <span className="hint">Active {formatRelative(community.lastMessageAt)}</span>}
    </Link>
  );
}
