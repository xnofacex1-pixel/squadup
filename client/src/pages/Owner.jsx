import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Ban,
  Check,
  Flag,
  KeyRound,
  LifeBuoy,
  Plus,
  RotateCcw,
  ScrollText,
  Search,
  Shield,
  Trash2,
  UserCog,
  Users,
  X,
} from 'lucide-react';
import { errorMessage, ownerApi } from '../api.js';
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
  Modal,
  PageHead,
  Select,
  Stat,
  Textarea,
  useToast,
} from '../ui.jsx';

const TABS = [
  { id: 'overview', label: 'Overview', icon: Shield },
  { id: 'members', label: 'Members', icon: Users },
  { id: 'staff', label: 'Staff', icon: UserCog },
  { id: 'roles', label: 'Roles', icon: KeyRound },
  { id: 'moderation', label: 'Moderation', icon: Flag },
  { id: 'audit', label: 'Audit log', icon: ScrollText },
  { id: 'support', label: 'Support', icon: LifeBuoy },
];

const stateTone = (state) =>
  state === 'active' ? 'badge-ok' : state === 'suspended' ? 'badge-warn' : state === 'banned' ? 'badge-bad' : '';

export function Owner() {
  const [me, setMe] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [tab, setTab] = useState('overview');

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await ownerApi.me();
        if (alive) setMe(data);
      } catch (err) {
        if (alive) setError(errorMessage(err, 'Could not open the staff console.'));
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (loading) return <Loading label="Opening staff console…" />;
  if (error) return <ErrorState message={error} />;

  if (!me?.staff) {
    return (
      <Card>
        <Empty icon={Shield} title="Staff access only">
          <p className="muted">
            This console is limited to SquadUp staff. Ask an owner or administrator to assign you a staff role.
          </p>
          <Link className="btn btn-primary" to="/dashboard">
            Back to overview
          </Link>
        </Empty>
      </Card>
    );
  }

  return (
    <div className="stack">
      <PageHead
        eyebrow="Staff"
        title="Staff console"
        description={`Signed in as ${me.roleLabel}. Every action here is checked on the server against your role.`}
        actions={
          <Badge tone="badge-ok" icon={Shield}>
            {me.roleLabel}
          </Badge>
        }
      />

      <div className="tabs" role="tablist">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            className={`tab ${tab === item.id ? 'active' : ''}`}
            onClick={() => setTab(item.id)}
          >
            <item.icon size={16} />
            <span>{item.label}</span>
          </button>
        ))}
      </div>

      {tab === 'overview' && <OverviewTab me={me} />}
      {tab === 'members' && <MembersTab me={me} />}
      {tab === 'staff' && <StaffTab me={me} />}
      {tab === 'roles' && <RolesTab me={me} />}
      {tab === 'moderation' && <ModerationTab me={me} />}
      {tab === 'audit' && <AuditTab />}
      {tab === 'support' && <SupportTab me={me} />}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function useLoader(loader, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(true);

  const reload = useCallback(async () => {
    setBusy(true);
    try {
      setError(null);
      setData(await loader());
    } catch (err) {
      setError(errorMessage(err, 'Could not load that section.'));
    } finally {
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    reload();
  }, [reload]);

  return { data, error, busy, reload, setData };
}

function OverviewTab() {
  const { data, error, busy } = useLoader(() => ownerApi.overview(), []);

  if (busy) return <Loading label="Loading platform totals…" />;
  if (error) return <ErrorState message={error} />;

  const peak = Math.max(1, ...(data.registrations || []).map((r) => r.count));

  return (
    <div className="stack">
      <div className="grid grid-4">
        <Stat label="Registered members" value={data.users.total} icon={Users} accent />
        <Stat label="Active this week" value={data.users.active7d} icon={Check} />
        <Stat label="Online now" value={data.users.online} icon={Shield} />
        <Stat label="New in 7 days" value={data.users.new7d} icon={Plus} />
        <Stat label="Communities" value={data.content.communities} icon={Users} />
        <Stat label="Squads" value={data.content.squads} icon={Users} />
        <Stat label="Messages" value={data.content.messages + data.content.channelMessages} icon={ScrollText} />
        <Stat label="Games listed" value={data.content.games} icon={Flag} />
      </div>

      <div className="grid grid-2">
        <Card>
          <CardHead title="Queues needing review" icon={Flag} />
          <dl className="kv">
            <dt>Reports</dt>
            <dd>{data.queues.reports}</dd>
            <dt>Support tickets</dt>
            <dd>{data.queues.tickets}</dd>
            <dt>Appeals</dt>
            <dd>{data.queues.appeals}</dd>
            <dt>Game suggestions</dt>
            <dd>{data.queues.suggestions}</dd>
            <dt>Suspended</dt>
            <dd>{data.users.suspended}</dd>
            <dt>Banned</dt>
            <dd>{data.users.banned}</dd>
            <dt>Staff accounts</dt>
            <dd>{data.users.staff}</dd>
          </dl>
        </Card>

        <Card>
          <CardHead title="Registrations, last 14 days" icon={Plus} />
          <div className="bars">
            {data.registrations.map((row) => (
              <div key={row.day} className="bar-row" title={`${row.day}: ${row.count}`}>
                <span className="bar-day">{row.day.slice(5)}</span>
                <span className="bar-track">
                  <span className="bar-fill" style={{ width: `${Math.round((row.count / peak) * 100)}%` }} />
                </span>
                <span className="bar-count">{row.count}</span>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <div className="grid grid-2">
        <Card>
          <CardHead title="Newest members" icon={Users} />
          <ul className="list">
            {data.recentMembers.map((member) => (
              <li key={member.id} className="list-row">
                <Avatar user={{ username: member.username, avatarUrl: member.avatarUrl }} size={32} />
                <div className="grow">
                  <strong>{member.displayName}</strong>
                  <div className="muted small">@{member.username}</div>
                </div>
                <Badge tone={stateTone(member.state)}>{member.state}</Badge>
              </li>
            ))}
          </ul>
        </Card>

        <Card>
          <CardHead title="Latest staff activity" icon={ScrollText} />
          {data.recentAudit.length === 0 ? (
            <p className="muted">No staff actions recorded yet.</p>
          ) : (
            <ul className="list">
              {data.recentAudit.map((entry) => (
                <li key={entry.id} className="list-row">
                  <div className="grow">
                    <strong>{entry.action}</strong>
                    <div className="muted small">
                      {entry.actor_username ? `@${entry.actor_username}` : 'system'} · {timeAgo(entry.created_at)}
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function MembersTab({ me }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [state, setState] = useState('');
  const [page, setPage] = useState(1);
  const { data, error, busy, reload } = useLoader(
    () => ownerApi.members({ q, state, page, limit: 20 }),
    [q, state, page]
  );
  const [selected, setSelected] = useState(null);

  return (
    <div className="stack">
      <Card>
        <div className="row row-between wrap">
          <div className="row">
            <Search size={16} />
            <Input
              placeholder="Search username, display name or email"
              value={q}
              onChange={(e) => {
                setPage(1);
                setQ(e.target.value);
              }}
            />
          </div>
          <Select
            value={state}
            onChange={(e) => {
              setPage(1);
              setState(e.target.value);
            }}
          >
            <option value="">All account states</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
            <option value="banned">Banned</option>
          </Select>
        </div>
      </Card>

      {busy && !data ? (
        <Loading label="Loading members…" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <Card>
          <CardHead title={`${data.total} member${data.total === 1 ? '' : 's'}`} icon={Users} />
          {data.items.length === 0 ? (
            <Empty icon={Users} title="No members match that search" />
          ) : (
            <ul className="list">
              {data.items.map((member) => (
                <li key={member.id} className="list-row">
                  <Avatar user={{ username: member.username, avatarUrl: member.avatarUrl }} size={36} />
                  <div className="grow">
                    <strong>{member.displayName}</strong>
                    <div className="muted small">
                      @{member.username} · joined {timeAgo(member.createdAt)}
                    </div>
                  </div>
                  {member.role !== 'user' && <Badge tone="badge-ok">{member.roleLabel}</Badge>}
                  <Badge tone={stateTone(member.state)}>{member.state}</Badge>
                  <Button size="sm" variant="outline" onClick={() => setSelected(member.id)}>
                    Manage
                  </Button>
                </li>
              ))}
            </ul>
          )}

          <div className="row row-between" style={{ marginTop: 12 }}>
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="muted small">
              Page {data.page} of {data.pages}
            </span>
            <Button
              size="sm"
              variant="ghost"
              disabled={page >= data.pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
            </Button>
          </div>
        </Card>
      )}

      {selected && (
        <MemberModal
          id={selected}
          me={me}
          onClose={() => setSelected(null)}
          onChanged={() => {
            toast.success('Member updated.');
            reload();
          }}
        />
      )}
    </div>
  );
}

function MemberModal({ id, me, onClose, onChanged }) {
  const toast = useToast();
  const { data, error, busy, reload } = useLoader(() => ownerApi.member(id), [id]);
  const [reason, setReason] = useState('');
  const [days, setDays] = useState('');
  const [note, setNote] = useState('');
  const [confirm, setConfirm] = useState(null);
  const [working, setWorking] = useState(false);

  const act = async (fn, message) => {
    setWorking(true);
    try {
      await fn();
      toast.success(message);
      setReason('');
      setNote('');
      await reload();
      onChanged?.();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setWorking(false);
      setConfirm(null);
    }
  };

  const member = data?.member;
  const canModerate = me.permissions?.includes('users.moderate');

  return (
    <Modal title={member ? member.displayName : 'Member'} subtitle={member ? `@${member.username}` : ''} onClose={onClose} wide>
      {busy && !data ? (
        <Loading label="Loading member…" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : (
        <div className="stack">
          <dl className="kv">
            <dt>Email</dt>
            <dd>{member.email}</dd>
            <dt>Account state</dt>
            <dd>
              <Badge tone={stateTone(member.state)}>{member.state}</Badge>
            </dd>
            <dt>Staff role</dt>
            <dd>{member.roleLabel}</dd>
            <dt>Joined</dt>
            <dd>{timeAgo(member.createdAt)}</dd>
            <dt>Last seen</dt>
            <dd>{member.lastSeen ? timeAgo(member.lastSeen) : 'never'}</dd>
            <dt>Active sessions</dt>
            <dd>{data.sessions}</dd>
            <dt>Two-factor</dt>
            <dd>{member.twoFactor ? 'Enabled' : 'Not enabled'}</dd>
          </dl>

          {canModerate && (
            <Card>
              <CardHead title="Moderation action" icon={Flag} />
              <Field label="Reason (stored on the record)">
                <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} />
              </Field>
              <Field label="Suspension length in days (blank = indefinite)">
                <Input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" placeholder="e.g. 7" />
              </Field>
              <div className="row wrap">
                <Button
                  size="sm"
                  disabled={working || !reason.trim()}
                  onClick={() =>
                    act(() => ownerApi.warnMember(member.id, { reason, severity: 'warning' }), 'Warning issued.')
                  }
                >
                  Warn
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={working || !reason.trim()}
                  onClick={() =>
                    act(
                      () => ownerApi.setMemberState(member.id, { action: 'suspend', reason, days: Number(days) || 0 }),
                      'Member suspended.'
                    )
                  }
                >
                  Suspend
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={working || !reason.trim()}
                  onClick={() => setConfirm('ban')}
                >
                  <Ban size={14} /> Ban
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={working || member.state === 'active'}
                  onClick={() =>
                    act(
                      () => ownerApi.setMemberState(member.id, { action: 'unban', reason: reason || 'Restored by staff' }),
                      'Account restored.'
                    )
                  }
                >
                  <RotateCcw size={14} /> Restore
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={working}
                  onClick={() => act(() => ownerApi.revokeSessions(member.id), 'Sessions revoked.')}
                >
                  Sign out everywhere
                </Button>
              </div>
            </Card>
          )}

          <Card>
            <CardHead title="Internal note (staff only)" icon={ScrollText} />
            <Field label="Note">
              <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={2000} />
            </Field>
            <Button
              size="sm"
              disabled={working || !note.trim()}
              onClick={() => act(() => ownerApi.noteMember(member.id, { body: note }), 'Note saved.')}
            >
              Save note
            </Button>
            {data.notes.length > 0 && (
              <ul className="list" style={{ marginTop: 12 }}>
                {data.notes.map((row) => (
                  <li key={row.id} className="list-row">
                    <div className="grow">
                      <p style={{ margin: 0 }}>{row.body}</p>
                      <div className="muted small">{timeAgo(row.created_at)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHead title="History" icon={Flag} />
            {data.warnings.length === 0 && data.moderation.length === 0 ? (
              <p className="muted">No warnings or moderation actions on this account.</p>
            ) : (
              <ul className="list">
                {data.warnings.map((w) => (
                  <li key={w.id} className="list-row">
                    <Badge tone="badge-warn">warning</Badge>
                    <div className="grow">
                      <strong>{w.reason}</strong>
                      <div className="muted small">
                        {w.severity} · {timeAgo(w.created_at)}
                      </div>
                    </div>
                  </li>
                ))}
                {data.moderation.map((m) => (
                  <li key={m.id} className="list-row">
                    <Badge>{m.action}</Badge>
                    <div className="grow">
                      <strong>{m.reason}</strong>
                      <div className="muted small">{timeAgo(m.created_at)}</div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {confirm === 'ban' && (
        <ConfirmModal
          title="Ban this account?"
          message="The member is signed out immediately and cannot sign back in. You can restore the account later."
          confirmLabel="Ban account"
          danger
          busy={working}
          onClose={() => setConfirm(null)}
          onConfirm={() =>
            act(() => ownerApi.setMemberState(member.id, { action: 'ban', reason }), 'Member banned.')
          }
        />
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ */

function StaffTab({ me }) {
  const toast = useToast();
  const { data, error, busy, reload } = useLoader(() => ownerApi.staff(), []);
  const canManage = me.permissions?.includes('staff.manage');
  const roles = data?.roles || [];

  const assign = async (member, role) => {
    try {
      await ownerApi.setRole(member.id, role);
      toast.success('Staff role updated.');
      await reload();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  };

  if (busy) return <Loading label="Loading staff…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  return (
    <Card>
      <CardHead title="Staff roster" icon={UserCog} />
      {data.items.length === 0 ? (
        <Empty icon={UserCog} title="No staff accounts yet" />
      ) : (
        <ul className="list">
          {data.items.map((member) => (
            <li key={member.id} className="list-row">
              <Avatar user={{ username: member.username, avatarUrl: member.avatarUrl }} size={36} />
              <div className="grow">
                <strong>{member.displayName}</strong>
                <div className="muted small">@{member.username}</div>
              </div>
              <Badge tone="badge-ok">{member.roleLabel}</Badge>
              {canManage ? (
                <Select value={member.role} onChange={(e) => assign(member, e.target.value)}>
                  {roles.map((role) => (
                    <option key={role.key} value={role.key}>
                      {role.label}
                    </option>
                  ))}
                  <option value="user">Remove staff role</option>
                </Select>
              ) : (
                <span className="muted small">Read only</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */

function RolesTab({ me }) {
  const toast = useToast();
  const { data, error, busy, reload } = useLoader(() => ownerApi.roles(), []);
  const canManage = me.permissions?.includes('roles.manage');
  const [draft, setDraft] = useState({ key: '', label: '', rank: '10', color: '#38bdf8', perms: [] });

  if (busy) return <Loading label="Loading roles…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const togglePerm = (role, perm) => {
    const next = role.perms.includes(perm) ? role.perms.filter((p) => p !== perm) : [...role.perms, perm];
    return ownerApi
      .updateRole(role.key, { perms: next })
      .then(() => reload())
      .catch((err) => toast.error(errorMessage(err)));
  };

  return (
    <div className="stack">
      <Card>
        <CardHead title="Built-in roles" icon={KeyRound} />
        <ul className="list">
          {data.items.map((role) => (
            <li key={role.key} className="list-row">
              <div className="grow">
                <strong style={{ color: role.color || undefined }}>{role.label}</strong>
                <div className="muted small">
                  {role.key} · rank {role.rank} · {role.perms.length} permissions
                  {role.builtin ? ' · built-in' : ' · custom'}
                </div>
              </div>
              {canManage && !role.builtin && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    ownerApi
                      .deleteRole(role.key)
                      .then(() => {
                        toast.success('Role deleted.');
                        reload();
                      })
                      .catch((err) => toast.error(errorMessage(err)))
                  }
                >
                  <Trash2 size={14} /> Delete
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Card>

      {canManage && (
        <>
          <Card>
            <CardHead title="Permission matrix" icon={KeyRound} />
            <div className="perm-grid">
              {Object.entries(data.permissions).map(([perm, label]) => (
                <div key={perm} className="perm-row">
                  <span className="small">
                    <strong>{perm}</strong> — {label}
                  </span>
                  <div className="row wrap">
                    {data.items
                      .filter((role) => role.rank < 100 || role.builtin)
                      .map((role) => (
                        <button
                          key={role.key}
                          type="button"
                          className={`chip ${role.perms.includes(perm) ? 'chip-on' : ''}`}
                          title={`${role.label}: ${role.perms.includes(perm) ? 'granted' : 'not granted'}`}
                          onClick={() => togglePerm(role, perm)}
                        >
                          {role.label}
                        </button>
                      ))}
                  </div>
                </div>
              ))}
            </div>
            <p className="hint">Click a role chip to grant or remove that permission. The owner role always keeps full access.</p>
          </Card>

          <Card>
            <CardHead title="Create a custom role" icon={Plus} />
            <div className="grid grid-2">
              <Field label="Key (lowercase, no spaces)">
                <Input value={draft.key} onChange={(e) => setDraft({ ...draft, key: e.target.value })} placeholder="event-host" />
              </Field>
              <Field label="Label">
                <Input value={draft.label} onChange={(e) => setDraft({ ...draft, label: e.target.value })} placeholder="Event Host" />
              </Field>
              <Field label="Rank (higher = more authority)">
                <Input
                  value={draft.rank}
                  inputMode="numeric"
                  onChange={(e) => setDraft({ ...draft, rank: e.target.value })}
                />
              </Field>
              <Field label="Badge colour">
                <Input value={draft.color} onChange={(e) => setDraft({ ...draft, color: e.target.value })} />
              </Field>
            </div>
            <Field label="Permissions">
              <div className="row wrap">
                {Object.keys(data.permissions).map((perm) => (
                  <button
                    key={perm}
                    type="button"
                    className={`chip ${draft.perms.includes(perm) ? 'chip-on' : ''}`}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        perms: draft.perms.includes(perm)
                          ? draft.perms.filter((p) => p !== perm)
                          : [...draft.perms, perm],
                      })
                    }
                  >
                    {perm}
                  </button>
                ))}
              </div>
            </Field>
            <Button
              disabled={!draft.key.trim() || !draft.label.trim()}
              onClick={() =>
                ownerApi
                  .createRole({ ...draft, rank: Number(draft.rank) || 10 })
                  .then(() => {
                    toast.success('Role created.');
                    setDraft({ key: '', label: '', rank: '10', color: '#38bdf8', perms: [] });
                    reload();
                  })
                  .catch((err) => toast.error(errorMessage(err)))
              }
            >
              Create role
            </Button>
          </Card>
        </>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function ModerationTab({ me }) {
  const toast = useToast();
  const { data, error, busy, reload } = useLoader(
    async () => ({ warnings: await ownerApi.warnings(), appeals: await ownerApi.appeals() }),
    []
  );
  const canModerate = me.permissions?.includes('users.moderate');

  if (busy) return <Loading label="Loading moderation queues…" />;
  if (error) return <ErrorState message={error} onRetry={reload} />;

  const decide = (appeal, status) => {
    const resolution = window.prompt(`Resolution note for this ${status} appeal (optional):`) ?? '';
    ownerApi
      .decideAppeal(appeal.id, { status, resolution })
      .then(() => {
        toast.success(`Appeal ${status}.`);
        reload();
      })
      .catch((err) => toast.error(errorMessage(err)));
  };

  return (
    <div className="stack">
      <Card>
        <CardHead title="Open appeals" icon={Flag} />
        {data.appeals.length === 0 ? (
          <Empty icon={Flag} title="No appeals submitted" />
        ) : (
          <ul className="list">
            {data.appeals.map((appeal) => (
              <li key={appeal.id} className="list-row">
                <div className="grow">
                  <strong>
                    {appeal.username ? `@${appeal.username}` : 'Deleted account'} · {appeal.kind}
                  </strong>
                  <p style={{ margin: '4px 0' }}>{appeal.reason}</p>
                  <div className="muted small">
                    {appeal.status} · {timeAgo(appeal.created_at)}
                    {appeal.resolution ? ` · ${appeal.resolution}` : ''}
                  </div>
                </div>
                {canModerate && appeal.status === 'open' && (
                  <div className="row">
                    <Button size="sm" onClick={() => decide(appeal, 'accepted')}>
                      <Check size={14} /> Accept
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => decide(appeal, 'rejected')}>
                      <X size={14} /> Reject
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHead title="Recent warnings" icon={Flag} />
        {data.warnings.length === 0 ? (
          <Empty icon={Flag} title="No warnings issued" />
        ) : (
          <ul className="list">
            {data.warnings.map((w) => (
              <li key={w.id} className="list-row">
                <Badge tone="badge-warn">{w.severity}</Badge>
                <div className="grow">
                  <strong>{w.username ? `@${w.username}` : w.user_id}</strong>
                  <div className="muted small">
                    {w.reason} · by {w.moderator_username ? `@${w.moderator_username}` : 'staff'} ·{' '}
                    {timeAgo(w.created_at)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function AuditTab() {
  const [action, setAction] = useState('');
  const { data, error, busy, reload } = useLoader(() => ownerApi.audit({ action, limit: 80 }), [action]);

  return (
    <div className="stack">
      <Card>
        <div className="row row-between wrap">
          <Input placeholder="Filter by action, e.g. member.ban" value={action} onChange={(e) => setAction(e.target.value)} />
          <Button size="sm" variant="ghost" onClick={reload}>
            Refresh
          </Button>
        </div>
      </Card>
      {busy && !data ? (
        <Loading label="Loading audit log…" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : data.items.length === 0 ? (
        <Empty icon={ScrollText} title="No audit entries" />
      ) : (
        <Card>
          <ul className="list">
            {data.items.map((entry) => (
              <li key={entry.id} className="list-row">
                <Badge>{entry.action}</Badge>
                <div className="grow">
                  <strong>{entry.actor_username ? `@${entry.actor_username}` : 'system'}</strong>
                  <div className="muted small">
                    {entry.target_type || 'platform'}
                    {entry.target_id ? ` · ${entry.target_id}` : ''} · {timeAgo(entry.created_at)}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function SupportTab({ me }) {
  const toast = useToast();
  const [status, setStatus] = useState('open');
  const { data, error, busy, reload } = useLoader(() => ownerApi.tickets({ status }), [status]);
  const canManage = me.permissions?.includes('tickets.manage');

  const update = (ticket, body, message) => {
    ownerApi
      .updateTicket(ticket.id, body)
      .then(() => {
        toast.success(message);
        reload();
      })
      .catch((err) => toast.error(errorMessage(err)));
  };

  return (
    <div className="stack">
      <Card>
        <div className="row row-between wrap">
          <Select value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="open">Open</option>
            <option value="pending">Pending</option>
            <option value="closed">Closed</option>
            <option value="">All tickets</option>
          </Select>
          <span className="muted small">{data ? `${data.items.length} shown` : ''}</span>
        </div>
      </Card>

      {busy && !data ? (
        <Loading label="Loading tickets…" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : data.items.length === 0 ? (
        <Empty icon={LifeBuoy} title="No tickets in this queue" />
      ) : (
        <Card>
          <ul className="list">
            {data.items.map((ticket) => (
              <li key={ticket.id} className="list-row">
                <div className="grow">
                  <strong>{ticket.subject}</strong>
                  <div className="muted small">
                    {ticket.username ? `@${ticket.username}` : 'member'} · {ticket.category} ·{' '}
                    {ticket.priority || 'normal'} · {timeAgo(ticket.created_at)}
                  </div>
                </div>
                <Badge tone={ticket.status === 'open' ? 'badge-warn' : ticket.status === 'closed' ? 'badge-ok' : ''}>
                  {ticket.status}
                </Badge>
                {canManage && (
                  <div className="row">
                    {ticket.status !== 'pending' && (
                      <Button size="sm" variant="ghost" onClick={() => update(ticket, { status: 'pending' }, 'Marked pending.')}>
                        Pending
                      </Button>
                    )}
                    {ticket.status !== 'closed' && (
                      <Button size="sm" variant="ghost" onClick={() => update(ticket, { status: 'closed' }, 'Ticket closed.')}>
                        Close
                      </Button>
                    )}
                    {ticket.status === 'closed' && (
                      <Button size="sm" variant="ghost" onClick={() => update(ticket, { status: 'open' }, 'Ticket reopened.')}>
                        Reopen
                      </Button>
                    )}
                    <Button size="sm" variant="outline" onClick={() => update(ticket, { assignToMe: true }, 'Assigned to you.')}>
                      Assign me
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
