import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  Bug,
  ChevronDown,
  LifeBuoy,
  Mail,
  MessageSquare,
  Plus,
  Search,
  Send,
  ShieldAlert,
  UserRound,
} from 'lucide-react';
import { errorMessage, supportApi } from '../api.js';
import { useApp } from '../state.jsx';
import { timeAgo } from '../format.js';
import {
  Badge,
  Button,
  Card,
  CardHead,
  Empty,
  ErrorState,
  Field,
  Input,
  Loading,
  Modal,
  PageHead,
  Select,
  Textarea,
  useToast,
} from '../ui.jsx';

const KINDS = [
  { value: 'account', label: 'Account help', icon: UserRound },
  { value: 'bug', label: 'Bug report', icon: Bug },
  { value: 'contact', label: 'Contact support', icon: Mail },
  { value: 'security', label: 'Report a security problem', icon: ShieldAlert },
  { value: 'other', label: 'Something else', icon: MessageSquare },
];

const STATUS_TONE = {
  open: 'badge-warn',
  in_progress: 'badge-brand',
  resolved: 'badge-ok',
  closed: 'badge-muted',
};

export function Support() {
  const { user } = useApp();
  const toast = useToast();
  const [faq, setFaq] = useState(null);
  const [faqError, setFaqError] = useState(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(null);
  const [tickets, setTickets] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [active, setActive] = useState(null);

  const loadFaq = useCallback(async () => {
    try {
      setFaqError(null);
      const res = await supportApi.faq();
      setFaq(res.items || []);
    } catch (err) {
      setFaqError(errorMessage(err, 'Could not load the help centre.'));
    }
  }, []);

  const loadTickets = useCallback(async () => {
    if (!user) return;
    try {
      const res = await supportApi.tickets();
      setTickets(res.items || []);
    } catch (err) {
      toast.error(errorMessage(err, 'Could not load your support requests.'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.id]);

  useEffect(() => {
    loadFaq();
    loadTickets();
  }, [loadFaq, loadTickets]);

  const visibleFaq = useMemo(() => {
    const items = faq || [];
    const needle = query.trim().toLowerCase();
    if (!needle) return items;
    return items.filter(
      (item) =>
        (item.question || '').toLowerCase().includes(needle) || (item.answer || '').toLowerCase().includes(needle)
    );
  }, [faq, query]);

  return (
    <div className="page">
      <PageHead
        eyebrow="Support"
        title="Support centre"
        description="Answers to common questions, plus a real support queue — your requests are stored and their status is visible below."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setShowNew(true)}>
            Contact support
          </Button>
        }
      />

      <div className="grid grid-3">
        {KINDS.slice(0, 3).map((kind) => {
          const Icon = kind.icon;
          return (
            <Card key={kind.value} className="support-tile" onClick={() => setShowNew(kind.value)}>
              <Icon size={20} />
              <strong>{kind.label}</strong>
              <span className="hint">
                {kind.value === 'account' && 'Sign-in, profile or account issues.'}
                {kind.value === 'bug' && 'Report something that is broken.'}
                {kind.value === 'contact' && 'Ask the team a question.'}
              </span>
            </Card>
          );
        })}
      </div>

      <Card>
        <CardHead
          title="Frequently asked questions"
          icon={LifeBuoy}
          action={
            <div className="search-wrap">
              <Search size={16} />
              <Input
                placeholder="Search help"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                aria-label="Search help articles"
              />
            </div>
          }
        />
        {faqError ? (
          <ErrorState message={faqError} onRetry={loadFaq} />
        ) : !faq ? (
          <Loading label="Loading help articles…" />
        ) : visibleFaq.length === 0 ? (
          <Empty icon={Search} title="No matching articles">
            Try a different search, or contact support below.
          </Empty>
        ) : (
          <div className="faq-list">
            {visibleFaq.map((item) => (
              <div key={item.id} className={`faq-item ${open === item.id ? 'open' : ''}`}>
                <button type="button" className="faq-q" onClick={() => setOpen(open === item.id ? null : item.id)}>
                  <span>{item.question}</span>
                  <ChevronDown size={16} />
                </button>
                {open === item.id && <p className="faq-a">{item.answer}</p>}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card>
        <CardHead
          title="Your support requests"
          icon={MessageSquare}
          action={
            <Button size="sm" variant="outline" onClick={loadTickets}>
              Refresh
            </Button>
          }
        />
        {!user ? (
          <Empty icon={UserRound} title="Sign in to track requests">
            <Link to="/login" className="strong-link">
              Sign in
            </Link>{' '}
            to see the status of your support requests.
          </Empty>
        ) : !tickets ? (
          <Loading label="Loading your requests…" />
        ) : tickets.length === 0 ? (
          <Empty icon={MessageSquare} title="No support requests yet">
            Use “Contact support” to open one.
          </Empty>
        ) : (
          <div className="list">
            {tickets.map((ticket) => (
              <button type="button" key={ticket.id} className="list-row" onClick={() => setActive(ticket.id)}>
                <div className="grow" style={{ textAlign: 'left' }}>
                  <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                    <strong>{ticket.subject}</strong>
                    <Badge tone={STATUS_TONE[ticket.status] || 'badge-muted'}>{ticket.status.replace('_', ' ')}</Badge>
                    <Badge tone="badge-muted">{ticket.kind}</Badge>
                  </div>
                  <div className="hint">
                    Updated {timeAgo(ticket.updatedAt)} · {ticket.replies?.length || 0} repl
                    {(ticket.replies?.length || 0) === 1 ? 'y' : 'ies'}
                  </div>
                </div>
              </button>
            ))}
          </div>
        )}
      </Card>

      <Card className="safety-note">
        <div className="row" style={{ gap: 12 }}>
          <AlertTriangle size={18} />
          <div>
            <strong>Reporting a security problem</strong>
            <p className="hint" style={{ margin: '4px 0 0' }}>
              Choose “Report a security problem” to open a ticket that staff can triage. Please do not include passwords
              or other secrets in the message.
            </p>
          </div>
        </div>
      </Card>

      {showNew && (
        <NewTicketModal
          defaultKind={typeof showNew === 'string' ? showNew : 'contact'}
          onClose={() => setShowNew(false)}
          onCreated={() => {
            setShowNew(false);
            loadTickets();
          }}
        />
      )}

      {active && <TicketModal id={active} onClose={() => setActive(null)} onChanged={loadTickets} />}
    </div>
  );
}

function NewTicketModal({ defaultKind, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({ kind: defaultKind || 'contact', subject: '', body: '', email: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await supportApi.createTicket(form);
      toast.success('Support request submitted.');
      onCreated();
    } catch (err) {
      setError(errorMessage(err, 'Could not submit your request.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Contact support"
      subtitle="Your request is stored in the support queue and its status is visible on this page."
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant="primary"
            icon={Send}
            loading={busy}
            disabled={form.subject.trim().length < 4 || form.body.trim().length < 10}
            onClick={submit}
          >
            Submit request
          </Button>
        </>
      }
    >
      <form className="form" onSubmit={submit}>
        <Field label="What do you need help with?">
          <Select value={form.kind} onChange={(event) => set('kind', event.target.value)}>
            {KINDS.map((kind) => (
              <option key={kind.value} value={kind.value}>
                {kind.label}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subject">
          <Input
            value={form.subject}
            onChange={(event) => set('subject', event.target.value)}
            maxLength={140}
            placeholder="Short summary"
          />
        </Field>
        <Field label="Details" hint="Describe what happened, and what you expected instead.">
          <Textarea value={form.body} onChange={(event) => set('body', event.target.value)} rows={6} maxLength={5000} />
        </Field>
        {error && <p className="form-error">{error}</p>}
      </form>
    </Modal>
  );
}

function TicketModal({ id, onClose, onChanged }) {
  const toast = useToast();
  const [ticket, setTicket] = useState(null);
  const [error, setError] = useState(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await supportApi.ticket(id);
      setTicket(res.ticket);
    } catch (err) {
      setError(errorMessage(err, 'Could not load this request.'));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const sendReply = async () => {
    if (!reply.trim()) return;
    setBusy(true);
    try {
      const res = await supportApi.reply(id, reply.trim());
      setTicket(res.ticket);
      setReply('');
      onChanged?.();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not send your reply.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Support request" onClose={onClose} wide>
      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : !ticket ? (
        <Loading label="Loading request…" />
      ) : (
        <div className="stack">
          <div className="row row-between wrap">
            <div>
              <strong>{ticket.subject}</strong>
              <div className="hint">
                Opened {timeAgo(ticket.createdAt)} · {ticket.kind}
              </div>
            </div>
            <Badge tone={STATUS_TONE[ticket.status] || 'badge-muted'}>{ticket.status.replace('_', ' ')}</Badge>
          </div>

          <div className="ticket-thread">
            <div className="msg">
              <Avatar user={{ displayName: ticket.authorName || 'You' }} size={30} />
              <div className="msg-bubble">
                <div className="msg-author">{ticket.authorName || 'You'}</div>
                <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{ticket.body}</p>
                <div className="msg-meta">{timeAgo(ticket.createdAt)}</div>
              </div>
            </div>
            {(ticket.replies || []).map((item) => (
              <div className="msg" key={item.id}>
                <Avatar user={{ displayName: item.authorName }} size={30} />
                <div className="msg-bubble">
                  <div className="msg-author">
                    {item.authorName} {item.isStaff && <Badge tone="badge-brand">Staff</Badge>}
                  </div>
                  <p style={{ margin: 0, whiteSpace: 'pre-wrap' }}>{item.body}</p>
                  <div className="msg-meta">{timeAgo(item.createdAt)}</div>
                </div>
              </div>
            ))}
          </div>

          {ticket.status !== 'closed' && (
            <div className="row" style={{ gap: 8 }}>
              <Input
                value={reply}
                onChange={(event) => setReply(event.target.value)}
                placeholder="Add a reply…"
                maxLength={5000}
                aria-label="Reply to support"
              />
              <Button variant="primary" loading={busy} disabled={!reply.trim()} onClick={sendReply}>
                Reply
              </Button>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
