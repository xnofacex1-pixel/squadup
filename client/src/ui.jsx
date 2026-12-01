import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, Check, CheckCircle2, Info, Loader2, X } from 'lucide-react';
import { initials, PRESENCE } from './format.js';

/* ------------------------------------------------------------------ *
 * Toasts
 * ------------------------------------------------------------------ */

const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const counter = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (message, tone = 'ok') => {
      if (!message) return;
      const id = ++counter.current;
      setToasts((list) => [...list.slice(-3), { id, message, tone }]);
      window.setTimeout(() => dismiss(id), tone === 'error' ? 6000 : 3600);
    },
    [dismiss]
  );

  const value = useMemo(
    () => ({
      toast: push,
      success: (m) => push(m, 'ok'),
      error: (m) => push(m, 'error'),
      info: (m) => push(m, 'info'),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(
        <div className="toasts" role="status" aria-live="polite">
          {toasts.map((t) => (
            <div key={t.id} className={`toast ${t.tone}`}>
              {t.tone === 'error' ? (
                <AlertTriangle />
              ) : t.tone === 'info' ? (
                <Info />
              ) : (
                <CheckCircle2 />
              )}
              <div className="grow">{t.message}</div>
              <button className="btn-ghost btn btn-icon" onClick={() => dismiss(t.id)} aria-label="Dismiss">
                <X />
              </button>
            </div>
          ))}
        </div>,
        document.body
      )}
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside ToastProvider');
  return ctx;
}

/* ------------------------------------------------------------------ *
 * Primitives
 * ------------------------------------------------------------------ */

export function Avatar({ user, size = 40, square = false, ring = false, showStatus = false, className = '' }) {
  const name = user?.displayName || user?.username || 'Player';
  const status = user?.status || 'offline';
  const style = { width: size, height: size, fontSize: Math.max(11, size * 0.36) };
  return (
    <span
      className={`avatar ${square ? 'avatar-square' : ''} ${ring ? 'avatar-ring' : ''} ${className}`}
      style={style}
      title={name}
    >
      {user?.avatarUrl ? <img src={user.avatarUrl} alt={name} loading="lazy" /> : initials(name)}
      {showStatus && <i className={`status-dot ${status}`} aria-label={PRESENCE[status]?.label || 'Offline'} />}
    </span>
  );
}

export function Button({ children, variant = 'default', size, loading = false, icon: Icon, className = '', ...rest }) {
  const classes = [
    'btn',
    variant === 'primary' ? 'btn-primary' : '',
    variant === 'ghost' ? 'btn-ghost' : '',
    variant === 'outline' ? 'btn-outline' : '',
    variant === 'danger' ? 'btn-danger' : '',
    variant === 'ok' ? 'btn-ok' : '',
    size === 'sm' ? 'btn-sm' : '',
    size === 'lg' ? 'btn-lg' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <button className={classes} disabled={rest.disabled || loading} {...rest}>
      {loading ? <span className="spinner" /> : Icon ? <Icon /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon: Icon, label, className = '', ...rest }) {
  return (
    <button className={`btn btn-icon btn-ghost ${className}`} aria-label={label} title={label} {...rest}>
      <Icon />
    </button>
  );
}

export function Field({ label, hint, error, children, htmlFor }) {
  return (
    <div className="field">
      {label && <label htmlFor={htmlFor}>{label}</label>}
      {children}
      {hint && !error && <span className="hint">{hint}</span>}
      {error && <span className="err">{error}</span>}
    </div>
  );
}

export function Input({ className = '', ...rest }) {
  return <input className={`input ${className}`} {...rest} />;
}

export function Textarea({ className = '', ...rest }) {
  return <textarea className={`textarea ${className}`} {...rest} />;
}

export function Select({ children, className = '', ...rest }) {
  return (
    <select className={`select ${className}`} {...rest}>
      {children}
    </select>
  );
}

export function Toggle({ checked, onChange, label, description, disabled }) {
  return (
    <label className="switch" style={{ opacity: disabled ? 0.6 : 1 }}>
      <input type="checkbox" checked={!!checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      <span className="track" />
      {(label || description) && (
        <span className="stack-sm" style={{ gap: 1 }}>
          {label && <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{label}</span>}
          {description && <span className="hint">{description}</span>}
        </span>
      )}
    </label>
  );
}

export function Badge({ children, tone = '', icon: Icon }) {
  return (
    <span className={`badge ${tone}`}>
      {Icon && <Icon />}
      {children}
    </span>
  );
}

export function Dot({ status = 'offline' }) {
  return <i className={`dot ${status}`} />;
}

export function Card({ children, className = '', hover = false, ...rest }) {
  return (
    <div className={`card ${hover ? 'hover' : ''} ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function CardHead({ title, icon: Icon, action }) {
  return (
    <div className="card-head">
      <h3>
        {Icon && <Icon />}
        {title}
      </h3>
      {action}
    </div>
  );
}

export function Stat({ label, value, accent = false, icon: Icon }) {
  return (
    <div className={`stat ${accent ? 'accent' : ''}`}>
      <span className="stat-label">
        {Icon ? (
          <span className="row" style={{ gap: 6 }}>
            <Icon size={12} /> {label}
          </span>
        ) : (
          label
        )}
      </span>
      <span className="stat-value">{value}</span>
    </div>
  );
}

export function Empty({ icon: Icon, title, children, action }) {
  return (
    <div className="empty">
      {Icon && <Icon />}
      {title && <strong>{title}</strong>}
      {children && <span className="small">{children}</span>}
      {action}
    </div>
  );
}

export function Loading({ label = 'Loading…' }) {
  return (
    <div className="loading-page">
      <span className="spinner" />
      <span>{label}</span>
    </div>
  );
}

export function Skeleton({ height = 16, width = '100%', style }) {
  return <div className="skeleton" style={{ height, width, ...style }} />;
}

export function Tabs({ items, value, onChange }) {
  return (
    <div className="tabs" role="tablist">
      {items.map((item) => (
        <button
          key={item.value}
          role="tab"
          aria-selected={value === item.value}
          className={`tab ${value === item.value ? 'active' : ''}`}
          onClick={() => onChange(item.value)}
        >
          {item.icon && <item.icon size={15} />}
          {item.label}
          {item.count > 0 && <span className="nav-badge">{item.count > 99 ? '99+' : item.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, subtitle, children, footer, onClose, wide = false }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
    };
  }, [onClose]);

  return createPortal(
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="muted small" style={{ marginTop: 4 }}>{subtitle}</p>}
          </div>
          <IconButton icon={X} label="Close" onClick={onClose} />
        </div>
        {children}
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>,
    document.body
  );
}

export function ConfirmModal({ title, message, confirmLabel = 'Confirm', danger = false, onConfirm, onClose, busy }) {
  return (
    <Modal
      title={title}
      onClose={onClose}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} loading={busy}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="muted">{message}</p>
    </Modal>
  );
}

export function PageHead({ eyebrow, title, description, actions }) {
  return (
    <div className="page-head">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="row row-wrap">{actions}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  return (
    <Card>
      <div className="stack" style={{ alignItems: 'flex-start' }}>
        <Badge tone="badge-danger" icon={AlertTriangle}>
          Request failed
        </Badge>
        <p className="muted">{message || 'We could not load this content.'}</p>
        {onRetry && (
          <Button variant="outline" onClick={onRetry} icon={Loader2}>
            Try again
          </Button>
        )}
      </div>
    </Card>
  );
}

export function InlineNote({ children, tone = '' }) {
  const Icon = tone === 'warn' ? AlertTriangle : tone === 'danger' ? AlertTriangle : Info;
  return (
    <div className={`banner ${tone}`}>
      <Icon />
      <div>{children}</div>
    </div>
  );
}

export function CheckRow({ ok, children }) {
  return (
    <div className="row" style={{ alignItems: 'flex-start', gap: 8 }}>
      <Check size={15} style={{ color: ok ? 'var(--ok)' : 'var(--warn)', marginTop: 3, flex: 'none' }} />
      <span className="small muted">{children}</span>
    </div>
  );
}

export function useAsync(loader, deps = [], { immediate = true } = {}) {
  const [state, setState] = useState({ data: null, loading: immediate, error: null });
  const mounted = useRef(true);
  const loaderRef = useRef(loader);
  loaderRef.current = loader;

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const run = useCallback(async () => {
    setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await loaderRef.current();
      if (mounted.current) setState({ data, loading: false, error: null });
      return data;
    } catch (err) {
      if (mounted.current) setState({ data: null, loading: false, error: err });
      return null;
    }
  }, []);

  useEffect(() => {
    if (immediate) run();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { ...state, reload: run, setData: (data) => setState((s) => ({ ...s, data })) };
}
