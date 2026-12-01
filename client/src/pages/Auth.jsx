import { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Compass,
  Gamepad2,
  KeyRound,
  Lock,
  Mail,
  MessageSquare,
  Shield,
  Sparkles,
  Swords,
  UserRound,
  Users,
  Volume2,
} from 'lucide-react';
import { authApi } from '../api.js';
import { useApp } from '../state.jsx';
import { Badge, Button, Field, InlineNote, Input } from '../ui.jsx';
import { useToast } from '../ui.jsx';

/* ------------------------------------------------------------------ *
 * Landing page (public)
 * ------------------------------------------------------------------ */

const FEATURES = [
  {
    icon: Users,
    title: 'Find players who fit',
    body: 'Filter by game, platform, region, experience and who is online right now — every result comes from real profiles.',
  },
  {
    icon: Swords,
    title: 'Build a squad',
    body: 'Create a squad with roles, invites and announcements, or join one that already plays your game.',
  },
  {
    icon: MessageSquare,
    title: 'Talk where you play',
    body: 'Direct messages, group chats and community channels that persist — with read state and attachments.',
  },
  {
    icon: Compass,
    title: 'Communities with real roles',
    body: 'Owner, administrator, moderator and member permissions enforced on the server, not just hidden buttons.',
  },
  {
    icon: Volume2,
    title: 'Voice rooms that work',
    body: 'Peer-to-peer WebRTC audio with mute, deafen and live speaking indicators inside your squad and community rooms.',
  },
  {
    icon: Shield,
    title: 'Safety built in',
    body: 'Blocking, reporting, privacy controls and a moderation queue staffed through a protected admin panel.',
  },
];

export function Landing() {
  return (
    <div className="landing">
      <header className="landing-nav">
        <Link to="/" className="brand" aria-label="SquadUp">
          <img src="/logo.svg" alt="" width={34} height={34} />
          <span className="brand-text">
            <strong>SquadUp</strong>
            <em>Find your people. Build your squad.</em>
          </span>
        </Link>
        <nav className="row" style={{ gap: 8 }}>
          <Link to="/login" className="btn btn-ghost btn-sm">
            Sign in
          </Link>
          <Link to="/signup" className="btn btn-primary btn-sm">
            Create account
          </Link>
        </nav>
      </header>

      <section className="landing-hero">
        <div>
          <span className="eyebrow">
            <Sparkles size={13} /> Built for players, not algorithms
          </span>
          <h1>
            Find your people.
            <br />
            <span className="gradient-text">Build your squad.</span>
          </h1>
          <p className="muted" style={{ fontSize: 15.5, maxWidth: 520 }}>
            SquadUp is a social platform for gamers: discover teammates by game, platform, region and skill level, run
            squads with real roles, and talk in direct messages, community channels and voice rooms.
          </p>
          <div className="row row-wrap" style={{ gap: 10, marginTop: 22 }}>
            <Link to="/signup" className="btn btn-primary btn-lg">
              Create your profile <ArrowRight size={16} />
            </Link>
            <Link to="/login" className="btn btn-outline btn-lg">
              I already have an account
            </Link>
          </div>
          <div className="row row-wrap" style={{ gap: 16, marginTop: 20 }}>
            <span className="hint">
              <Check size={13} /> No fake statistics
            </span>
            <span className="hint">
              <Check size={13} /> Server-side permissions
            </span>
            <span className="hint">
              <Check size={13} /> Free to join
            </span>
          </div>
        </div>

        <div className="mock-window" aria-hidden="true">
          <div className="mock-bar">
            <i /> <i /> <i />
            <span>squadup · overview</span>
          </div>
          <div className="mock-body">
            <div className="mock-row">
              <span className="avatar mock-avatar" />
              <div className="grow">
                <strong>Your squad is online</strong>
                <em>3 teammates playing Valorant · EU West</em>
              </div>
              <Badge tone="badge-ok">Live</Badge>
            </div>
            <div className="mock-row">
              <span className="avatar mock-avatar alt" />
              <div className="grow">
                <strong>Night Owls</strong>
                <em>12 members · Ranked squad</em>
              </div>
              <Badge tone="badge-brand">Member</Badge>
            </div>
            <div className="mock-row">
              <span className="avatar mock-avatar alt2" />
              <div className="grow">
                <strong>#looking-for-group</strong>
                <em>“Anyone up for Rocket League tonight?”</em>
              </div>
              <Badge tone="badge-muted">2 new</Badge>
            </div>
            <div className="mock-row">
              <span className="avatar mock-avatar" />
              <div className="grow">
                <strong>Voice room</strong>
                <em>Connected · mic on</em>
              </div>
              <Badge tone="badge-violet">4 in room</Badge>
            </div>
          </div>
        </div>
      </section>

      <section className="feature-grid">
        {FEATURES.map((f) => (
          <article key={f.title} className="feature-card">
            <span className="feature-icon">
              <f.icon size={18} />
            </span>
            <h3>{f.title}</h3>
            <p className="muted small">{f.body}</p>
          </article>
        ))}
      </section>

      <section className="hero-card" style={{ textAlign: 'center' }}>
        <h2>Your next teammate is already here</h2>
        <p className="muted">Create a profile in under a minute, then find players for the games you actually play.</p>
        <Link to="/signup" className="btn btn-primary btn-lg" style={{ marginTop: 14 }}>
          Get started <ArrowRight size={16} />
        </Link>
      </section>

      <footer className="landing-foot">
        <span>© {new Date().getFullYear()} SquadUp</span>
        <nav className="row row-wrap" style={{ gap: 14 }}>
          <Link to="/about">About</Link>
          <Link to="/terms">Terms</Link>
          <Link to="/privacy">Privacy</Link>
          <Link to="/guidelines">Community guidelines</Link>
          <Link to="/safety">Safety center</Link>
          <Link to="/support">Support</Link>
        </nav>
      </footer>
    </div>
  );
}

/* ------------------------------------------------------------------ *
 * Shared auth layout
 * ------------------------------------------------------------------ */

function AuthShell({ title, subtitle, children, footer, aside }) {
  return (
    <div className="auth-shell">
      <div className="auth-card">
        <div className="auth-form-side">
          <Link to="/" className="brand" style={{ marginBottom: 22 }}>
            <img src="/logo.svg" alt="" width={34} height={34} />
            <span className="brand-text">
              <strong>SquadUp</strong>
              <em>Find your people. Build your squad.</em>
            </span>
          </Link>
          <h1>{title}</h1>
          {subtitle && <p className="muted" style={{ marginBottom: 18 }}>{subtitle}</p>}
          {children}
          {footer && <div className="auth-foot">{footer}</div>}
        </div>
        <aside className="auth-aside">{aside}</aside>
      </div>
    </div>
  );
}

const ASIDE = (
  <>
    <h3>Built for the way players actually group up</h3>
    <ul className="auth-points">
      <li>
        <Users size={16} /> Discover players by game, platform, region and experience
      </li>
      <li>
        <Swords size={16} /> Squads with owners, moderators and invites
      </li>
      <li>
        <MessageSquare size={16} /> Persistent messages, group chats and channels
      </li>
      <li>
        <Volume2 size={16} /> Real WebRTC voice rooms with speaking indicators
      </li>
      <li>
        <Shield size={16} /> Blocking, reporting and privacy controls
      </li>
    </ul>
    <p className="hint" style={{ marginTop: 'auto' }}>
      Passwords are hashed with bcrypt. Sessions use signed, http-only cookies.
    </p>
  </>
);

/* ------------------------------------------------------------------ *
 * Sign in
 * ------------------------------------------------------------------ */

export function Login() {
  const { login } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const location = useLocation();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await login({ email: form.email.trim(), password: form.password });
      toast.success(`Welcome back${res?.user?.displayName ? `, ${res.user.displayName}` : ''}.`);
      const next = location.state?.from || (res?.user?.onboardingComplete === false ? '/onboarding' : '/dashboard');
      navigate(next, { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Sign in to SquadUp"
      subtitle="Pick up where you left off with your squad."
      aside={ASIDE}
      footer={
        <>
          New here? <Link to="/signup">Create an account</Link>
        </>
      }
    >
      <form className="stack" onSubmit={submit}>
        {error && <div className="err">{error}</div>}
        <Field label="Email or username" htmlFor="login-email">
          <Input
            id="login-email"
            autoComplete="username"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="you@example.com"
            required
          />
        </Field>
        <Field label="Password" htmlFor="login-password">
          <Input
            id="login-password"
            type="password"
            autoComplete="current-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder="Your password"
            required
          />
        </Field>
        <div className="spread">
          <label className="hint row" style={{ gap: 6 }}>
            <input type="checkbox" defaultChecked /> Keep me signed in
          </label>
          <Link to="/forgot-password" className="link-btn">
            Forgot password?
          </Link>
        </div>
        <Button type="submit" variant="primary" block loading={busy} icon={Lock}>
          Sign in
        </Button>
      </form>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ *
 * Sign up
 * ------------------------------------------------------------------ */

export function Signup() {
  const { signup } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '', confirm: '' });
  const [accept, setAccept] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const strength = useMemo(() => {
    const p = form.password;
    let score = 0;
    if (p.length >= 8) score += 1;
    if (p.length >= 12) score += 1;
    if (/[A-Z]/.test(p) && /[a-z]/.test(p)) score += 1;
    if (/\d/.test(p)) score += 1;
    if (/[^A-Za-z0-9]/.test(p)) score += 1;
    return Math.min(score, 4);
  }, [form.password]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) return setError('Those passwords do not match.');
    if (form.password.length < 8) return setError('Use at least 8 characters for your password.');
    if (!accept) return setError('Please accept the terms and community guidelines to continue.');
    setBusy(true);
    try {
      await signup({ email: form.email.trim(), password: form.password, acceptTerms: true });
      toast.success('Account created. Let’s set up your profile.');
      navigate('/onboarding', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Create your account"
      subtitle="Two fields now, then a quick profile setup so players can find you."
      aside={ASIDE}
      footer={
        <>
          Already have an account? <Link to="/login">Sign in</Link>
        </>
      }
    >
      <form className="stack" onSubmit={submit}>
        {error && <div className="err">{error}</div>}
        <Field label="Email" htmlFor="signup-email" hint="We only use this for sign-in and account security.">
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            placeholder="you@example.com"
            required
          />
        </Field>
        <Field label="Password" htmlFor="signup-password" hint="At least 8 characters.">
          <Input
            id="signup-password"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            placeholder="Choose a password"
            required
          />
        </Field>
        {form.password && (
          <div className="row" style={{ gap: 6 }}>
            {[0, 1, 2, 3].map((i) => (
              <span
                key={i}
                className="step-dot"
                style={{ flex: 1, background: i < strength ? 'var(--brand)' : 'var(--panel-3)' }}
              />
            ))}
            <span className="hint" style={{ minWidth: 74 }}>
              {['Weak', 'Fair', 'Good', 'Strong'][Math.max(strength - 1, 0)]}
            </span>
          </div>
        )}
        <Field label="Confirm password" htmlFor="signup-confirm">
          <Input
            id="signup-confirm"
            type="password"
            autoComplete="new-password"
            value={form.confirm}
            onChange={(e) => setForm({ ...form, confirm: e.target.value })}
            placeholder="Repeat your password"
            required
          />
        </Field>
        <label className="hint row" style={{ gap: 8, alignItems: 'flex-start' }}>
          <input type="checkbox" checked={accept} onChange={(e) => setAccept(e.target.checked)} style={{ marginTop: 2 }} />
          <span>
            I agree to the <Link to="/terms">Terms of Service</Link> and{' '}
            <Link to="/guidelines">Community Guidelines</Link>.
          </span>
        </label>
        <Button type="submit" variant="primary" block loading={busy} icon={UserRound}>
          Create account
        </Button>
      </form>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ *
 * Forgot password
 * ------------------------------------------------------------------ */

export function ForgotPassword() {
  const { meta } = useApp();
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await authApi.forgotPassword(email.trim());
      setSent(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter the email on your account and we’ll send a reset link."
      aside={ASIDE}
      footer={
        <>
          Remembered it? <Link to="/login">Back to sign in</Link>
        </>
      }
    >
      {sent ? (
        <div className="stack">
          <InlineNote tone="ok">
            <CheckCircle2 size={15} /> If an account exists for {email}, a reset link is on its way.
          </InlineNote>
          {!meta.mailConfigured && (
            <InlineNote>
              Email delivery is not configured on this deployment yet, so no message can actually be sent. Ask an
              administrator to set the SMTP environment variables, or contact support for help.
            </InlineNote>
          )}
          <Link to="/login" className="btn btn-outline btn-block">
            Return to sign in
          </Link>
        </div>
      ) : (
        <form className="stack" onSubmit={submit}>
          {error && <div className="err">{error}</div>}
          <Field label="Email" htmlFor="forgot-email">
            <Input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              required
            />
          </Field>
          <Button type="submit" variant="primary" block loading={busy} icon={Mail}>
            Send reset link
          </Button>
          {!meta.mailConfigured && (
            <InlineNote>
              Heads up: outbound email is not configured on this deployment. The request is recorded, but no email can
              be delivered until SMTP settings are added.
            </InlineNote>
          )}
        </form>
      )}
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ *
 * Reset password
 * ------------------------------------------------------------------ */

export function ResetPassword() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const [token, setToken] = useState(params.get('token') || '');
  const [form, setForm] = useState({ password: '', confirm: '' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (params.get('token')) setToken(params.get('token'));
  }, [params]);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (form.password !== form.confirm) return setError('Those passwords do not match.');
    if (form.password.length < 8) return setError('Use at least 8 characters.');
    setBusy(true);
    try {
      await authApi.resetPassword({ token: token.trim(), password: form.password });
      toast.success('Password updated. Sign in with your new password.');
      navigate('/login', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Choose a new password" subtitle="Your reset link is single use." aside={ASIDE}>
      <form className="stack" onSubmit={submit}>
        {error && <div className="err">{error}</div>}
        <Field label="Reset token" htmlFor="reset-token" hint="Paste the token from your reset email.">
          <Input id="reset-token" value={token} onChange={(e) => setToken(e.target.value)} required />
        </Field>
        <Field label="New password" htmlFor="reset-password">
          <Input
            id="reset-password"
            type="password"
            autoComplete="new-password"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
        </Field>
        <Field label="Confirm new password" htmlFor="reset-confirm">
          <Input
            id="reset-confirm"
            type="password"
            autoComplete="new-password"
            value={form.confirm}
            onChange={(e) => setForm({ ...form, confirm: e.target.value })}
            required
          />
        </Field>
        <Button type="submit" variant="primary" block loading={busy} icon={KeyRound}>
          Update password
        </Button>
      </form>
    </AuthShell>
  );
}

/* ------------------------------------------------------------------ *
 * Email verification
 * ------------------------------------------------------------------ */

export function VerifyEmail() {
  const [params] = useSearchParams();
  const [status, setStatus] = useState(params.get('token') ? 'working' : 'idle');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const { refresh, user } = useApp();
  const toast = useToast();

  useEffect(() => {
    const token = params.get('token');
    if (!token) return;
    let cancelled = false;
    (async () => {
      try {
        await authApi.verifyEmail(token);
        if (!cancelled) {
          setStatus('done');
          setMessage('Your email address is verified.');
          refresh?.();
        }
      } catch (err) {
        if (!cancelled) {
          setStatus('error');
          setMessage(err.message);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const resend = async () => {
    setBusy(true);
    try {
      await authApi.resendVerification();
      toast.success('Verification email requested.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Email verification" subtitle="Verify your address to secure your account." aside={ASIDE}>
      <div className="stack">
        {status === 'working' && (
          <InlineNote>
            <CheckCircle2 size={15} /> Verifying your token…
          </InlineNote>
        )}
        {status === 'done' && <InlineNote tone="ok">{message}</InlineNote>}
        {status === 'error' && <div className="err">{message}</div>}
        {status === 'idle' && (
          <InlineNote>
            {user?.emailVerified
              ? 'This account is already verified.'
              : 'Open the verification link from your email to finish. You can request a new link below.'}
          </InlineNote>
        )}
        <Button variant="outline" onClick={resend} loading={busy} icon={Mail}>
          Resend verification email
        </Button>
        <Link to={user ? '/dashboard' : '/login'} className="btn btn-primary btn-block">
          Continue
        </Link>
      </div>
    </AuthShell>
  );
}
