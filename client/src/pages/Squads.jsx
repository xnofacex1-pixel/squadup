import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  ArrowLeft,
  Check,
  Crown,
  LogOut,
  Megaphone,
  Plus,
  Search,
  Shield,
  Swords,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { errorMessage, squadsApi, friendsApi } from '../api.js';
import { useApp } from '../state.jsx';
import { timeAgo, gameColor } from '../format.js';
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
  Textarea,
  Toggle,
  useToast,
} from '../ui.jsx';

const ROLE_ICON = { owner: Crown, moderator: Shield, member: Users };

export function Squads() {
  const { games, regions, refreshCounts } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [tab, setTab] = useState(params.get('tab') || 'browse');
  const [query, setQuery] = useState('');
  const [game, setGame] = useState('');
  const [region, setRegion] = useState('');
  const [data, setData] = useState(null);
  const [invites, setInvites] = useState([]);
  const [error, setError] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [busy, setBusy] = useState(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [list, pending] = await Promise.all([
        squadsApi.list({ q: query, game, region, mine: tab === 'mine' ? 1 : undefined }),
        squadsApi.pendingInvites(),
      ]);
      setData(list);
      setInvites(pending.items || pending || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load squads.'));
    }
  }, [query, game, region, tab]);

  useEffect(() => {
    const timer = setTimeout(load, query ? 280 : 0);
    return () => clearTimeout(timer);
  }, [load, query]);

  useEffect(() => {
    setParams(tab === 'browse' ? {} : { tab }, { replace: true });
  }, [tab, setParams]);

  const acceptInvite = async (invite) => {
    setBusy(invite.id);
    try {
      await squadsApi.acceptInvite(invite.id);
      toast.success(`You joined ${invite.squadName}.`);
      await load();
      await refreshCounts();
      navigate(`/squads/${invite.squadId}`);
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const declineInvite = async (invite) => {
    setBusy(invite.id);
    try {
      await squadsApi.declineInvite(invite.id);
      await load();
      await refreshCounts();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const squads = data?.items || [];

  return (
    <div className="page">
      <PageHead
        eyebrow="Squads"
        title="Squads"
        description="Small groups that play together. Create one, invite your friends, or join an open squad."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setShowCreate(true)}>
            Create squad
          </Button>
        }
      />

      {invites.length > 0 && (
        <Card className="highlight-card">
          <CardHead title={`Squad invitations (${invites.length})`} icon={UserPlus} />
          <div className="list">
            {invites.map((invite) => (
              <div className="list-row" key={invite.id}>
                <Avatar user={{ displayName: invite.squadName, avatarUrl: invite.squadImageUrl }} size={38} square />
                <div className="grow">
                  <strong>{invite.squadName}</strong>
                  <div className="hint">
                    Invited by {invite.inviter?.displayName || invite.inviter?.username || 'a member'} ·{' '}
                    {timeAgo(invite.createdAt)}
                  </div>
                </div>
                <div className="row" style={{ gap: 6 }}>
                  <Button size="sm" variant="ok" icon={Check} loading={busy === invite.id} onClick={() => acceptInvite(invite)}>
                    Accept
                  </Button>
                  <Button size="sm" variant="ghost" icon={X} onClick={() => declineInvite(invite)}>
                    Decline
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card>
        <div className="row row-between wrap" style={{ gap: 12 }}>
          <div className="tabs">
            <button type="button" className={`tab ${tab === 'browse' ? 'active' : ''}`} onClick={() => setTab('browse')}>
              All squads
            </button>
            <button type="button" className={`tab ${tab === 'mine' ? 'active' : ''}`} onClick={() => setTab('mine')}>
              My squads
            </button>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <div className="search-wrap">
              <Search size={16} />
              <Input
                placeholder="Search squads"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search squads"
              />
            </div>
            <Select value={game} onChange={(event) => setGame(event.target.value)} aria-label="Filter by game">
              <option value="">Any game</option>
              {games.map((option) => (
                <option key={option.slug} value={option.slug}>
                  {option.name}
                </option>
              ))}
            </Select>
            <Select value={region} onChange={(event) => setRegion(event.target.value)} aria-label="Filter by region">
              <option value="">Any region</option>
              {regions.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </Select>
          </div>
        </div>
      </Card>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <Loading label="Loading squads…" />
      ) : squads.length === 0 ? (
        <Empty
          icon={Swords}
          title={tab === 'mine' ? 'You have not joined a squad yet' : 'No squads found'}
          action={<Button onClick={() => setShowCreate(true)}>Create a squad</Button>}
        >
          {tab === 'mine'
            ? 'Browse open squads or create your own to get started.'
            : 'Try a different game or region, or start your own squad.'}
        </Empty>
      ) : (
        <div className="grid grid-2">
          {squads.map((squad) => {
            const accent = gameColor(squad.game?.slug, squad.game?.accent);
            return (
              <Card key={squad.id} className="squad-card">
                <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                  <Avatar user={{ displayName: squad.name, avatarUrl: squad.imageUrl }} size={52} square />
                  <div className="grow">
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      <Link to={`/squads/${squad.id}`} className="strong-link">
                        {squad.name}
                      </Link>
                      {squad.visibility === 'private' && <Badge tone="badge-muted">Private</Badge>}
                      {squad.myRole && <Badge tone="badge-brand">{squad.myRole}</Badge>}
                    </div>
                    <div className="hint">
                      {squad.game?.name || 'Multi-game'} · {squad.regionLabel || 'Global'} · {squad.memberCount}/
                      {squad.maxMembers} members
                    </div>
                  </div>
                  <span className="game-dot" style={{ background: accent }} aria-hidden="true" />
                </div>
                <p className="muted clamp-2" style={{ minHeight: 42 }}>
                  {squad.description || 'No description yet.'}
                </p>
                <div className="row row-between">
                  <span className="tiny dim">Owner {squad.owner?.displayName || squad.owner?.username}</span>
                  <Link to={`/squads/${squad.id}`} className="btn btn-sm btn-outline">
                    Open squad
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {showCreate && (
        <CreateSquadModal
          games={games}
          regions={regions}
          onClose={() => setShowCreate(false)}
          onCreated={(squad) => {
            setShowCreate(false);
            refreshCounts();
            navigate(`/squads/${squad.id}`);
          }}
        />
      )}
    </div>
  );
}

function CreateSquadModal({ games, regions, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: '',
    description: '',
    gameSlug: '',
    region: '',
    maxMembers: 10,
    visibility: 'public',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await squadsApi.create(form);
      toast.success('Squad created.');
      onCreated(res.squad || res);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Create a squad"
      subtitle="Give your squad a name, a main game and a size limit. You become the owner."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={form.name.trim().length < 3}>
            Create squad
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={submit}>
        <Field label="Squad name">
          <Input value={form.name} onChange={(event) => set('name', event.target.value)} maxLength={40} placeholder="Night Owls" />
        </Field>
        <Field label="Description" hint="What kind of players are you looking for?">
          <Textarea
            value={form.description}
            onChange={(event) => set('description', event.target.value)}
            maxLength={400}
            rows={3}
            placeholder="Chill ranked grind, mic required, EU evenings."
          />
        </Field>
        <div className="grid grid-2">
          <Field label="Main game">
            <Select value={form.gameSlug} onChange={(event) => set('gameSlug', event.target.value)}>
              <option value="">Multi-game squad</option>
              {games.map((game) => (
                <option key={game.slug} value={game.slug}>
                  {game.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Region">
            <Select value={form.region} onChange={(event) => set('region', event.target.value)}>
              <option value="">Any region</option>
              {regions.map((region) => (
                <option key={region.value} value={region.value}>
                  {region.label}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Maximum members">
            <Input
              type="number"
              min={2}
              max={100}
              value={form.maxMembers}
              onChange={(event) => set('maxMembers', Number(event.target.value))}
            />
          </Field>
          <Field label="Visibility">
            <Select value={form.visibility} onChange={(event) => set('visibility', event.target.value)}>
              <option value="public">Public — anyone can join</option>
              <option value="private">Private — invite only</option>
            </Select>
          </Field>
        </div>
        {error && <p className="form-error">{error}</p>}
      </form>
    </Modal>
  );
}

export function SquadDetail() {
  const { id } = useParams();
  const { user, refreshCounts, setPresence } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [announcement, setAnnouncement] = useState('');

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await squadsApi.get(id);
      setData(res);
      setPresence(res.members || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this squad.'));
    }
  }, [id, setPresence]);

  useEffect(() => {
    load();
  }, [load]);

  const act = async (fn, message) => {
    setBusy(true);
    try {
      await fn();
      if (message) toast.success(message);
      await load();
      await refreshCounts();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <Loading label="Loading squad…" />;

  const { squad, members = [], announcements = [], permissions = {}, myRole } = data;
  const canManage = !!permissions.canManage;

  return (
    <div className="page">
      <button type="button" className="link-btn" onClick={() => navigate('/squads')}>
        <ArrowLeft size={14} /> All squads
      </button>

      <Card className="squad-hero">
        <div className="row wrap" style={{ gap: 16, alignItems: 'flex-start' }}>
          <Avatar user={{ displayName: squad.name, avatarUrl: squad.imageUrl }} size={84} square />
          <div className="grow">
            <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
              <h1 className="h1-inline">{squad.name}</h1>
              {myRole && <Badge tone="badge-brand">{myRole}</Badge>}
              {squad.visibility === 'private' && <Badge tone="badge-muted">Private</Badge>}
            </div>
            <p className="muted" style={{ marginTop: 4 }}>
              {squad.description || 'No description yet.'}
            </p>
            <div className="chips" style={{ marginTop: 8 }}>
              <span className="chip static">{squad.game?.name || 'Multi-game'}</span>
              <span className="chip static">{squad.regionLabel || 'Global'}</span>
              <span className="chip static">
                {squad.memberCount}/{squad.maxMembers} members
              </span>
              <span className="chip static">Created {timeAgo(squad.createdAt)}</span>
            </div>
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            {!squad.isMember && (
              <Button variant="primary" icon={Plus} loading={busy} onClick={() => act(() => squadsApi.join(squad.id), 'Squad joined.')}>
                {squad.invitePending ? 'Accept invitation' : 'Join squad'}
              </Button>
            )}
            {squad.isMember && (
              <Button variant="outline" icon={LogOut} onClick={() => setConfirmLeave(true)}>
                Leave squad
              </Button>
            )}
            {permissions.canInvite && (
              <Button variant="outline" icon={UserPlus} onClick={() => setShowInvite(true)}>
                Invite
              </Button>
            )}
            {canManage && (
              <Button variant="ghost" onClick={() => setShowEdit(true)}>
                Edit squad
              </Button>
            )}
            {permissions.canDelete && (
              <Button variant="danger" icon={Trash2} onClick={() => setConfirmDelete(true)}>
                Delete
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-3">
        <div className="span-2 stack">
          <Card>
            <CardHead title="Announcements" icon={Megaphone} />
            {canManage && (
              <div className="row" style={{ gap: 8, marginBottom: 12 }}>
                <Input
                  value={announcement}
                  onChange={(event) => setAnnouncement(event.target.value)}
                  placeholder="Post an announcement for the squad"
                  maxLength={500}
                />
                <Button
                  variant="primary"
                  loading={busy}
                  disabled={announcement.trim().length < 2}
                  onClick={async () => {
                    await act(() => squadsApi.announce(squad.id, { body: announcement }), 'Announcement posted.');
                    setAnnouncement('');
                  }}
                >
                  Post
                </Button>
              </div>
            )}
            {announcements.length === 0 ? (
              <Empty icon={Megaphone} title="No announcements yet">
                {canManage ? 'Post the first update for your squad.' : 'The squad owner can post updates here.'}
              </Empty>
            ) : (
              <div className="list">
                {announcements.map((item) => (
                  <div className="list-row" key={item.id}>
                    <Avatar user={{ displayName: item.authorName || 'Squad' }} size={34} />
                    <div className="grow">
                      <div className="row" style={{ gap: 8 }}>
                        <strong>{item.authorName || 'Squad owner'}</strong>
                        <span className="tiny dim">{timeAgo(item.createdAt)}</span>
                      </div>
                      <p className="muted" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                        {item.body}
                      </p>
                    </div>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={X}
                        aria-label="Delete announcement"
                        onClick={() => act(() => squadsApi.deleteAnnouncement(squad.id, item.id), 'Announcement removed.')}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card>
            <CardHead title={`Members (${members.length})`} icon={Users} />
            <div className="list">
              {members.map((member) => {
                const RoleIcon = ROLE_ICON[member.role] || Users;
                return (
                  <div className="list-row" key={member.id}>
                    <Avatar user={member} size={40} showStatus />
                    <div className="grow">
                      <Link to={`/u/${member.username}`} className="strong-link">
                        {member.displayName || member.username}
                        {member.id === user?.id && <span className="tiny dim"> (you)</span>}
                      </Link>
                      <div className="hint">
                        @{member.username} · {member.favoriteGame || 'No main game'} · joined {timeAgo(member.joinedAt)}
                      </div>
                    </div>
                    <Badge tone={member.role === 'owner' ? 'badge-brand' : 'badge-muted'} icon={RoleIcon}>
                      {member.role}
                    </Badge>
                    {permissions.canChangeRoles && member.id !== user?.id && member.role !== 'owner' && (
                      <Select
                        value={member.role}
                        aria-label={`Change role for ${member.username}`}
                        onChange={(event) =>
                          act(
                            () => squadsApi.setMemberRole(squad.id, member.id, event.target.value),
                            'Member role updated.'
                          )
                        }
                      >
                        <option value="member">member</option>
                        <option value="moderator">moderator</option>
                      </Select>
                    )}
                    {permissions.canKick && member.id !== user?.id && member.role !== 'owner' && (
                      <Button
                        size="sm"
                        variant="ghost"
                        icon={X}
                        aria-label={`Remove ${member.username}`}
                        onClick={() => act(() => squadsApi.removeMember(squad.id, member.id), 'Member removed.')}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </Card>
        </div>

        <div className="stack">
          <Card>
            <CardHead title="Squad voice" icon={Swords} />
            <VoicePanel
              roomKey={`squad:${squad.id}`}
              title={squad.name}
              hint="Voice is peer-to-peer over WebRTC. Allow microphone access when prompted."
              compact
            />
          </Card>

          <Card>
            <CardHead title="Squad details" icon={Shield} />
            <dl className="kv">
              <dt>Owner</dt>
              <dd>
                <Link to={`/u/${squad.owner?.username}`} className="link-btn">
                  {squad.owner?.displayName || squad.owner?.username}
                </Link>
              </dd>
              <dt>Main game</dt>
              <dd>{squad.game?.name || 'Multi-game'}</dd>
              <dt>Region</dt>
              <dd>{squad.regionLabel || 'Global'}</dd>
              <dt>Capacity</dt>
              <dd>
                {squad.memberCount}/{squad.maxMembers}
              </dd>
              <dt>Visibility</dt>
              <dd>{squad.visibility === 'private' ? 'Invite only' : 'Public'}</dd>
              <dt>Your role</dt>
              <dd>{myRole || 'Not a member'}</dd>
            </dl>
          </Card>
        </div>
      </div>

      {showInvite && (
        <InviteModal
          squad={squad}
          existing={members.map((member) => member.id)}
          onClose={() => setShowInvite(false)}
          onInvited={() => {
            setShowInvite(false);
            load();
          }}
        />
      )}

      {showEdit && (
        <EditSquadModal
          squad={squad}
          onClose={() => setShowEdit(false)}
          onSaved={() => {
            setShowEdit(false);
            load();
          }}
        />
      )}

      {confirmLeave && (
        <ConfirmModal
          title="Leave this squad?"
          message="You will need an invitation to rejoin a private squad."
          confirmLabel="Leave squad"
          danger
          onClose={() => setConfirmLeave(false)}
          onConfirm={async () => {
            await act(() => squadsApi.leave(squad.id), 'You left the squad.');
            setConfirmLeave(false);
            navigate('/squads');
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmModal
          title="Delete this squad?"
          message="This permanently removes the squad, its announcements and its voice room."
          confirmLabel="Delete squad"
          danger
          onClose={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await act(() => squadsApi.remove(squad.id), 'Squad deleted.');
            setConfirmDelete(false);
            navigate('/squads');
          }}
        />
      )}
    </div>
  );
}

function InviteModal({ squad, existing, onClose, onInvited }) {
  const toast = useToast();
  const [friends, setFriends] = useState(null);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(null);

  useEffect(() => {
    friendsApi
      .list()
      .then((res) => setFriends((res.friends || []).filter((friend) => !existing.includes(friend.id))))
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

  const invite = async (friend) => {
    setBusy(friend.id);
    try {
      await squadsApi.invite(squad.id, { userId: friend.id });
      toast.success(`Invitation sent to ${friend.displayName || friend.username}.`);
      onInvited();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal title={`Invite players to ${squad.name}`} subtitle="Only your friends can be invited directly." onClose={onClose}>
      <div className="search-wrap">
        <Search size={16} />
        <Input placeholder="Search your friends" value={query} onChange={(event) => setQuery(event.target.value)} />
      </div>
      {!friends ? (
        <Loading label="Loading friends…" />
      ) : visible.length === 0 ? (
        <Empty icon={UserPlus} title="No friends to invite">
          Add friends first, then invite them to your squad.
        </Empty>
      ) : (
        <div className="list">
          {visible.map((friend) => (
            <div className="list-row" key={friend.id}>
              <Avatar user={friend} size={36} showStatus />
              <div className="grow">
                <strong>{friend.displayName || friend.username}</strong>
                <div className="hint">@{friend.username}</div>
              </div>
              <Button size="sm" variant="primary" loading={busy === friend.id} onClick={() => invite(friend)}>
                Invite
              </Button>
            </div>
          ))}
        </div>
      )}
    </Modal>
  );
}

function EditSquadModal({ squad, onClose, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: squad.name,
    description: squad.description || '',
    maxMembers: squad.maxMembers,
    visibility: squad.visibility,
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await squadsApi.update(squad.id, form);
      toast.success('Squad updated.');
      onSaved();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Edit squad"
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" onClick={save} loading={busy}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="form">
        <Field label="Squad name">
          <Input value={form.name} onChange={(event) => set('name', event.target.value)} maxLength={40} />
        </Field>
        <Field label="Description">
          <Textarea
            value={form.description}
            onChange={(event) => set('description', event.target.value)}
            rows={3}
            maxLength={400}
          />
        </Field>
        <div className="grid grid-2">
          <Field label="Maximum members">
            <Input
              type="number"
              min={2}
              max={100}
              value={form.maxMembers}
              onChange={(event) => set('maxMembers', Number(event.target.value))}
            />
          </Field>
          <Field label="Visibility">
            <Select value={form.visibility} onChange={(event) => set('visibility', event.target.value)}>
              <option value="public">Public</option>
              <option value="private">Private</option>
            </Select>
          </Field>
        </div>
        {error && <p className="form-error">{error}</p>}
      </div>
    </Modal>
  );
}
