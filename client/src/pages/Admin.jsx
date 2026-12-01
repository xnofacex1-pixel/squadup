import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Ban,
  CheckCircle2,
  Flag,
  Gavel,
  MessageSquare,
  Search,
  Shield,
  ShieldCheck,
  Swords,
  Trash2,
  Users,
  UserCheck,
  UserX,
} from 'lucide-react';
import { adminApi, errorMessage } from '../api.js';
import { useApp } from '../state.jsx';
import { formatDate, timeAgo } from '../format.js';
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
  Tabs,
  Textarea,
  useToast,
} from '../ui.jsx';

const STATUS_TONE = {
  active: 'badge-ok',
  suspended: 'badge-warn',
  banned: 'badge-danger',
  pending: 'badge-warn',
  resolved: 'badge-ok',
  rejected: 'badge-muted',
};

const TARGET_LABEL = {
  profile: 'Profile',
  message: 'Message',
  channel_message: 'Channel message',
  community: 'Community',
  squad: 'Squad',
};

export function Admin() {
  const { user } = useApp();
  const toast = useToast();
  const [tab, setTab] = useState('overview');
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState(null);

  const isStaff = user && (user.role === 'owner' || user.role === 'admin');

  const loadOverview = useCallback(async () => {
    try {
      setError(null);
      const res = await adminApi.overview();
      setOverview(res);
    } catch (err) {
      setError(errorMessage(err, 'Could not load administration data.'));
    }
  }, []);

  useEffect(() => {
    if (isStaff) loadOverview();
  }, [isStaff, loadOverview]);

  if (!isStaff) {
    return (
      <div className="page">
        <Empty icon={Shield} title="Administrators only">
          This area is restricted to platform staff. Every administrative action is verified on the server.
        </Empty>
      </div>
    );
  }

  const totals = overview?.totals || {};

  return (
    <div className="page">
      <PageHead
        eyebrow="Administration"
        title="Admin panel"
        description="Live platform totals, account management, the moderation queue and the administrative action log."
        actions={
          <Button variant="outline" onClick={loadOverview}>
            Refresh
          </Button>
        }
      />

      {error ? (
        <ErrorState message={error} onRetry={loadOverview} />
      ) : !overview ? (
        <Loading label="Loading administration data…" />
      ) : (
        <>
          <div className="stat-grid">
            <Stat label="Registered users" value={totals.users ?? 0} icon={Users} accent="brand" />
            <Stat label="Active (7 days)" value={totals.activeUsers ?? 0} icon={Activity} accent="ok" />
            <Stat label="New (7 days)" value={totals.newUsers ?? 0} icon={UserCheck} accent="brand" />
            <Stat label="Squads" value={totals.squads ?? 0} icon={Swords} />
            <Stat label="Communities" value={totals.communities ?? 0} icon={Users} />
            <Stat label="Messages" value={totals.messages ?? 0} icon={MessageSquare} />
            <Stat label="Pending reports" value={totals.pendingReports ?? 0} icon={Flag} accent="warn" />
            <Stat label="Open tickets" value={totals.openTickets ?? 0} icon={ShieldCheck} accent="warn" />
            <Stat label="Suspended" value={totals.suspended ?? 0} icon={UserX} accent="warn" />
            <Stat label="Banned" value={totals.banned ?? 0} icon={Ban} accent="danger" />
          </div>

          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              { value: 'overview', label: 'Overview', icon: Activity },
              { value: 'users', label: 'Users', icon: Users },
              { value: 'reports', label: 'Reports', icon: Flag, count: totals.pendingReports || 0 },
              { value: 'log', label: 'Moderation log', icon: Gavel },
            ]}
          />

          {tab === 'overview' && <OverviewTab overview={overview} />}
          {tab === 'users' && <UsersTab onChange={loadOverview} />}
          {tab === 'reports' && <ReportsTab onChange={loadOverview} />}
          {tab === 'log' && <LogTab />}
        </>
      )}
    </div>
  );
}

function OverviewTab({ overview }) {
  const signups = overview.signups || [];
  const peak = Math.max(1, ...signups.map((day) => day.count));
  return (
    <div className="grid grid-2">
      <Card>
        <CardHead title="New registrations" icon={UserCheck} action={<span className="hint">Last 14 days</span>} />
        <div className="spark">
          {signups.map((day) => (
            <div key={day.day} className="spark-col" title={`${day.day}: ${day.count}`}>
              <div className="spark-bar" style={{ height: `${Math.max(4, (day.count / peak) * 100)}%` }} />
              <span>{day.day.slice(8)}</span>
            </div>
          ))}
        </div>
      </Card>

      <Card>
        <CardHead title="Recent moderation actions" icon={Gavel} />
        {(overview.recentActions || []).length === 0 ? (
          <Empty icon={Gavel} title="No actions recorded yet" />
        ) : (
          <div className="list">
            {overview.recentActions.map((action) => (
              <div key={action.id} className="list-row">
                <div className="grow">
                  <strong>{action.action.replace(/_/g, ' ')}</strong>
                  <div className="hint">
                    {action.actorName ? `by ${action.actorName}` : 'system'}
                    {action.targetName ? ` · target ${action.targetName}` : ''} · {timeAgo(action.createdAt)}
                  </div>
                  {action.reason && <div className="hint">“{action.reason}”</div>}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}

function UsersTab({ onChange }) {
  const toast = useToast();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(null);
  const [target, setTarget] = useState(null);
  const [action, setAction] = useState('suspend');

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await adminApi.users({ q: query, status, page, limit: 25 });
      setData(res);
    } catch (err) {
      setError(errorMessage(err, 'Could not load users.'));
    }
  }, [query, status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const apply = async () => {
    setBusy(target.id);
    try {
      await adminApi.setStatus(target.id, { status: action === 'reinstate' ? 'active' : action });
      toast.success(
        action === 'reinstate' ? `@${target.username} reinstated.` : `@${target.username} set to ${action}.`
      );
      setTarget(null);
      await load();
      onChange?.();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not update this account.'));
    } finally {
      setBusy(null);
    }
  };

  const items = data?.items || [];
  const total = data?.total || 0;
  const pages = Math.max(1, Math.ceil(total / (data?.limit || 25)));

  return (
    <>
      <Card>
        <CardHead
          title="Accounts"
          icon={Users}
          action={
            <div className="row" style={{ gap: 8 }}>
              <div className="search-wrap">
                <Search size={16} />
                <Input
                  placeholder="Search username or email"
                  value={query}
                  onChange={(event) => {
                    setQuery(event.target.value);
                    setPage(1);
                  }}
                  aria-label="Search accounts"
                />
              </div>
              <Select
                value={status}
                onChange={(event) => {
                  setStatus(event.target.value);
                  setPage(1);
                }}
                aria-label="Filter by status"
              >
                <option value="">All statuses</option>
                <option value="active">Active</option>
                <option value="suspended">Suspended</option>
                <option value="banned">Banned</option>
              </Select>
            </div>
          }
        />

        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !data ? (
          <Loading label="Loading accounts…" />
        ) : items.length === 0 ? (
          <Empty icon={Users} title="No accounts match this filter" />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Player</th>
                  <th>Email</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Reports</th>
                  <th>Joined</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <Link to={`/players/${row.id}`} className="user-inline">
                        <Avatar user={row} size={28} />
                        <span>
                          <strong>{row.displayName}</strong>
                          <span className="hint">@{row.username}</span>
                        </span>
                      </Link>
                    </td>
                    <td className="muted">{row.email}</td>
                    <td>
                      <Badge tone={row.role === 'member' ? 'badge-muted' : 'badge-brand'}>{row.role}</Badge>
                    </td>
                    <td>
                      <Badge tone={STATUS_TONE[row.status] || 'badge-muted'}>{row.status}</Badge>
                    </td>
                    <td>{row.reportsAgainst || 0}</td>
                    <td className="muted">{formatDate(row.createdAt)}</td>
                    <td>
                      <div className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setTarget(row);
                            setAction(row.status === 'active' ? 'suspend' : 'reinstate');
                          }}
                        >
                          {row.status === 'active' ? 'Moderate' : 'Reinstate'}
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {pages > 1 && (
          <div className="pager">
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="hint">
              Page {page} of {pages}
            </span>
            <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        )}
      </Card>

      {target && (
        <Modal
          title={`Moderate @${target.username}`}
          subtitle="Account status changes are applied on the server and written to the moderation log."
          onClose={() => setTarget(null)}
          footer={
            <>
              <Button variant="ghost" onClick={() => setTarget(null)}>
                Cancel
              </Button>
              <Button variant={action === 'reinstate' ? 'ok' : 'danger'} loading={busy === target.id} onClick={apply}>
                Apply
              </Button>
            </>
          }
        >
          <div className="stack">
            <Field label="Action">
              <Select value={action} onChange={(event) => setAction(event.target.value)}>
                <option value="reinstate">Reinstate account</option>
                <option value="suspend">Suspend account</option>
                <option value="ban">Ban account</option>
              </Select>
            </Field>
            <p className="hint" style={{ margin: 0 }}>
              Suspending or banning ends the player’s active sessions immediately. Banning also blocks future sign-in
              until reinstated.
            </p>
          </div>
        </Modal>
      )}
    </>
  );
}

function ReportsTab({ onChange }) {
  const toast = useToast();
  const [status, setStatus] = useState('pending');
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [activeId, setActiveId] = useState(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await adminApi.reports({ status, page, limit: 20 });
      setData(res);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the moderation queue.'));
    }
  }, [status, page]);

  useEffect(() => {
    load();
  }, [load]);

  const items = data?.items || [];
  const pages = Math.max(1, Math.ceil((data?.total || 0) / (data?.limit || 20)));

  return (
    <>
      <Card>
        <CardHead
          title="Moderation queue"
          icon={Flag}
          action={
            <Select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
              aria-label="Filter reports by status"
            >
              <option value="pending">Pending</option>
              <option value="resolved">Resolved</option>
              <option value="rejected">Rejected</option>
              <option value="all">All reports</option>
            </Select>
          }
        />
        {error ? (
          <ErrorState message={error} onRetry={load} />
        ) : !data ? (
          <Loading label="Loading reports…" />
        ) : items.length === 0 ? (
          <Empty icon={CheckCircle2} title="Queue is clear">
            No reports with this status.
          </Empty>
        ) : (
          <div className="list">
            {items.map((report) => (
              <button type="button" key={report.id} className="list-row" onClick={() => setActiveId(report.id)}>
                <div className="grow" style={{ textAlign: 'left' }}>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <strong>{TARGET_LABEL[report.targetType] || report.targetType}</strong>
                    <Badge tone={STATUS_TONE[report.status] || 'badge-muted'}>{report.status}</Badge>
                    <Badge tone="badge-muted">{report.category}</Badge>
                  </div>
                  <div className="hint">
                    Target: {report.targetName || report.targetId} · reported by {report.reporterName || 'unknown'} ·{' '}
                    {timeAgo(report.createdAt)}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}

        {pages > 1 && (
          <div className="pager">
            <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
              Previous
            </Button>
            <span className="hint">
              Page {page} of {pages}
            </span>
            <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        )}
      </Card>

      {activeId && (
        <ReportReview
          id={activeId}
          onClose={() => setActiveId(null)}
          onChanged={() => {
            load();
            onChange?.();
          }}
        />
      )}
    </>
  );
}

function ReportReview({ id, onClose, onChanged }) {
  const toast = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [notes, setNotes] = useState('');
  const [action, setAction] = useState('none');
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.report(id);
      setData(res.report);
      setNotes(res.report.internalNotes || '');
    } catch (err) {
      setError(errorMessage(err, 'Could not load this report.'));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const saveNotes = async (nextStatus) => {
    setBusy(true);
    try {
      await adminApi.updateReport(id, { status: nextStatus || data.status, internalNotes: notes });
      toast.success('Report updated.');
      await load();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not update this report.'));
    } finally {
      setBusy(false);
    }
  };

  const applyAction = async () => {
    setBusy(true);
    try {
      await adminApi.reportAction(id, { action, reason });
      toast.success('Moderation action recorded.');
      await load();
      onChanged();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not apply this action.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Review report" onClose={onClose} wide>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <Loading label="Loading report…" />
      ) : (
        <div className="stack">
          <div className="row row-between wrap">
            <div>
              <strong>
                {TARGET_LABEL[data.targetType] || data.targetType} #{data.targetId}
              </strong>
              <div className="hint">
                Reported by {data.reporterName || 'unknown'} · {timeAgo(data.createdAt)}
              </div>
            </div>
            <div className="row" style={{ gap: 6 }}>
              <Badge tone="badge-muted">{data.category}</Badge>
              <Badge tone={STATUS_TONE[data.status] || 'badge-muted'}>{data.status}</Badge>
            </div>
          </div>

          <Card>
            <CardHead title="Reported content" icon={AlertTriangle} />
            {data.evidence ? (
              <div className="evidence">
                <div className="hint">
                  {data.evidence.authorName ? `Author: ${data.evidence.authorName}` : null}
                  {data.evidence.createdAt ? ` · ${formatDate(data.evidence.createdAt)}` : null}
                </div>
                <p style={{ margin: '6px 0 0', whiteSpace: 'pre-wrap' }}>
                  {data.evidence.body || '[content removed or unavailable]'}
                </p>
              </div>
            ) : (
              <p className="muted" style={{ margin: 0 }}>
                No content snapshot is available for this report.
              </p>
            )}
            <p style={{ marginTop: 12 }}>
              <strong>Explanation: </strong>
              {data.explanation || '—'}
            </p>
            {data.targetUserId && (
              <Link to={`/players/${data.targetUserId}`} className="strong-link">
                View reported account
              </Link>
            )}
          </Card>

          <Field label="Internal moderation notes" hint="Only staff can read these notes.">
            <Textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} maxLength={2000} />
          </Field>

          <div className="row wrap" style={{ gap: 8 }}>
            <Button variant="outline" loading={busy} onClick={() => saveNotes('pending')}>
              Mark pending
            </Button>
            <Button variant="ok" icon={CheckCircle2} loading={busy} onClick={() => saveNotes('resolved')}>
              Resolve
            </Button>
            <Button variant="ghost" loading={busy} onClick={() => saveNotes('rejected')}>
              Reject
            </Button>
          </div>

          <div className="divider" />

          <div className="grid grid-2">
            <Field label="Moderation action">
              <Select value={action} onChange={(event) => setAction(event.target.value)}>
                <option value="none">No additional action</option>
                <option value="warn">Warn account</option>
                <option value="remove_content">Remove reported content</option>
                <option value="suspend">Suspend account</option>
                <option value="ban">Ban account</option>
              </Select>
            </Field>
            <Field label="Reason" hint="Shared with the account when a warning or suspension is applied.">
              <Input value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} />
            </Field>
          </div>
          <div className="row" style={{ justifyContent: 'flex-end' }}>
            <Button
              variant="danger"
              icon={Gavel}
              loading={busy}
              disabled={action === 'none' || !reason.trim()}
              onClick={applyAction}
            >
              Apply action
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function LogTab() {
  const [page, setPage] = useState(1);
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await adminApi.moderationLog({ page, limit: 30 });
      setData(res);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the moderation log.'));
    }
  }, [page]);

  useEffect(() => {
    load();
  }, [load]);

  const items = data?.items || [];
  const pages = Math.max(1, Math.ceil((data?.total || 0) / (data?.limit || 30)));

  return (
    <Card>
      <CardHead title="Moderation history" icon={Gavel} />
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !data ? (
        <Loading label="Loading log…" />
      ) : items.length === 0 ? (
        <Empty icon={Gavel} title="No administrative actions recorded" />
      ) : (
        <div className="list">
          {items.map((row) => (
            <div key={row.id} className="list-row">
              <div className="grow">
                <strong>{String(row.action || '').replace(/_/g, ' ')}</strong>
                <div className="hint">
                  {row.actorName || 'system'}
                  {row.targetName ? ` → ${row.targetName}` : ''} · {formatDate(row.createdAt)}
                </div>
                {row.reason && <div className="hint">“{row.reason}”</div>}
              </div>
            </div>
          ))}
        </div>
      )}
      {pages > 1 && (
        <div className="pager">
          <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
            Previous
          </Button>
          <span className="hint">
            Page {page} of {pages}
          </span>
          <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => setPage((p) => p + 1)}>
            Next
          </Button>
        </div>
      )}
    </Card>
  );
}
