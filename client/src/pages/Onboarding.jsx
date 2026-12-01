import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Gamepad2,
  Globe2,
  ImagePlus,
  Monitor,
  Sparkles,
  Trophy,
  UserRound,
} from 'lucide-react';
import { authApi, usersApi } from '../api.js';
import { useApp } from '../state.jsx';
import { Avatar, Badge, Button, Field, InlineNote, Input, Select, Textarea, useToast } from '../ui.jsx';
import { GamePicker } from '../components.jsx';
import { EXPERIENCE_LABELS, PLATFORM_LABELS } from '../format.js';

const STEPS = [
  { id: 'account', label: 'Account', icon: CheckCircle2 },
  { id: 'username', label: 'Username', icon: UserRound },
  { id: 'avatar', label: 'Photo', icon: ImagePlus },
  { id: 'games', label: 'Games', icon: Gamepad2 },
  { id: 'platform', label: 'Platform', icon: Monitor },
  { id: 'region', label: 'Region', icon: Globe2 },
  { id: 'experience', label: 'Experience', icon: Trophy },
  { id: 'finish', label: 'Finish', icon: Sparkles },
];

export function Onboarding() {
  const { user, games, regions, platforms, experienceLevels, refresh, patchUser } = useApp();
  const navigate = useNavigate();
  const toast = useToast();

  const [step, setStep] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [uploading, setUploading] = useState(false);

  const [form, setForm] = useState({
    username: user?.username || '',
    displayName: user?.displayName || '',
    bio: user?.bio || '',
    avatarUrl: user?.avatarUrl || '',
    games: (user?.games || []).map((g) => g.slug),
    favoriteGame: user?.favoriteGame?.slug || user?.favoriteGame || null,
    platform: user?.platform || '',
    region: user?.region || '',
    experience: user?.experience || '',
  });

  const [usernameState, setUsernameState] = useState({ checking: false, available: null, message: '' });

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  /* Live username availability check */
  useEffect(() => {
    const value = form.username.trim();
    if (!value || value === user?.username) {
      setUsernameState({ checking: false, available: null, message: '' });
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(value)) {
      setUsernameState({ checking: false, available: false, message: '3–20 characters: letters, numbers and underscores.' });
      return;
    }
    let cancelled = false;
    setUsernameState({ checking: true, available: null, message: '' });
    const timer = setTimeout(async () => {
      try {
        const res = await authApi.usernameAvailable(value);
        if (cancelled) return;
        const available = res.available !== false;
        setUsernameState({ checking: false, available, message: available ? 'Available' : 'That username is taken.' });
      } catch (err) {
        if (!cancelled) setUsernameState({ checking: false, available: null, message: err.message });
      }
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [form.username, user?.username]);

  const uploadAvatar = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const res = await usersApi.uploadAvatar(file);
      const url = res.avatarUrl || res.user?.avatarUrl || res.url;
      set({ avatarUrl: url });
      toast.success('Profile picture uploaded.');
    } catch (err) {
      toast.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const canContinue = useMemo(() => {
    if (step === 2) return form.username.trim().length >= 3 && usernameState.available !== false;
    if (step === 4) return form.games.length > 0;
    if (step === 5) return !!form.platform;
    if (step === 6) return !!form.region;
    if (step === 7) return !!form.experience;
    return true;
  }, [step, form, usernameState]);

  const finish = async () => {
    setBusy(true);
    setError('');
    try {
      const res = await authApi.onboarding({
        username: form.username.trim(),
        displayName: form.displayName.trim() || form.username.trim(),
        bio: form.bio.trim(),
        avatarUrl: form.avatarUrl || undefined,
        region: form.region || undefined,
        platform: form.platform || undefined,
        experience: form.experience || undefined,
        games: form.games,
        favoriteGame: form.favoriteGame || form.games[0] || undefined,
      });
      if (res?.user) patchUser?.(res.user);
      await refresh?.();
      toast.success('Your profile is ready. Welcome to SquadUp!');
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const next = () => {
    setError('');
    if (step === 7) return finish();
    setStep((s) => Math.min(s + 1, 8));
  };

  const back = () => {
    setError('');
    setStep((s) => Math.max(s - 1, 1));
  };

  return (
    <div className="auth-shell">
      <div className="card" style={{ width: 'min(720px, 100%)', padding: 26 }}>
        <div className="spread" style={{ marginBottom: 6 }}>
          <div className="row" style={{ gap: 10 }}>
            <img src="/logo.svg" alt="" width={30} height={30} />
            <strong style={{ fontSize: 15 }}>Set up your player profile</strong>
          </div>
          <span className="hint mono">
            Step {step} of {STEPS.length}
          </span>
        </div>

        <div className="step-dots" style={{ marginBottom: 4 }}>
          {STEPS.map((s, i) => (
            <span key={s.id} className={`step-dot ${i < step ? 'on' : ''}`} style={{ flex: 1 }} />
          ))}
        </div>

        <div className="row row-wrap" style={{ gap: 6, marginBottom: 14 }}>
          {STEPS.map((s, i) => (
            <span key={s.id} className={`tag ${i + 1 === step ? 'active-tag' : ''}`}>
              <s.icon size={12} /> {s.label}
            </span>
          ))}
        </div>

        {error && <div className="err" style={{ marginBottom: 12 }}>{error}</div>}

        {step === 1 && (
          <div className="stack">
            <h2>Account created</h2>
            <p className="muted small">
              Your account is ready{user?.email ? ` for ${user.email}` : ''}. Next we’ll pick a unique username and build
              the profile other players will see.
            </p>
            <InlineNote tone="ok">
              <CheckCircle2 size={15} /> You can change every detail later in Settings.
            </InlineNote>
          </div>
        )}

        {step === 2 && (
          <div className="stack">
            <h2>Choose your username</h2>
            <p className="muted small">This is how other players find and mention you. It must be unique.</p>
            <Field
              label="Username"
              htmlFor="ob-username"
              hint={usernameState.message || '3–20 characters: letters, numbers and underscores.'}
              error={usernameState.available === false ? usernameState.message : undefined}
            >
              <Input
                id="ob-username"
                value={form.username}
                onChange={(e) => set({ username: e.target.value.replace(/\s/g, '') })}
                placeholder="nightowl_92"
                autoComplete="off"
                maxLength={20}
              />
            </Field>
            {usernameState.available && (
              <InlineNote tone="ok">
                <Check size={14} /> @{form.username} is available
              </InlineNote>
            )}
            <Field label="Display name" htmlFor="ob-display" hint="Optional — shown instead of your username.">
              <Input
                id="ob-display"
                value={form.displayName}
                onChange={(e) => set({ displayName: e.target.value })}
                placeholder="Night Owl"
                maxLength={40}
              />
            </Field>
            <Field label="Short bio" htmlFor="ob-bio" hint="Tell players what you play and how you like to play it.">
              <Textarea
                id="ob-bio"
                rows={3}
                value={form.bio}
                maxLength={400}
                onChange={(e) => set({ bio: e.target.value })}
                placeholder="Competitive Valorant player, EU West, evenings and weekends."
              />
            </Field>
          </div>
        )}

        {step === 3 && (
          <div className="stack">
            <h2>Add a profile picture</h2>
            <p className="muted small">PNG, JPEG or WebP up to 4 MB. You can skip this and add one later.</p>
            <div className="upload-box">
              <Avatar user={{ ...user, avatarUrl: form.avatarUrl, username: form.username || user?.username }} size={64} />
              <div className="grow">
                <label className="btn btn-outline btn-sm" style={{ cursor: 'pointer' }}>
                  <ImagePlus size={14} /> {uploading ? 'Uploading…' : form.avatarUrl ? 'Replace image' : 'Choose image'}
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif"
                    hidden
                    onChange={(e) => uploadAvatar(e.target.files?.[0])}
                    disabled={uploading}
                  />
                </label>
                <p className="hint" style={{ marginTop: 6 }}>
                  {form.avatarUrl ? 'Looking good — this is your current picture.' : 'A clear picture helps teammates recognise you.'}
                </p>
              </div>
            </div>
            <Field label="Or paste an image URL" htmlFor="ob-avatar-url">
              <Input
                id="ob-avatar-url"
                value={form.avatarUrl}
                onChange={(e) => set({ avatarUrl: e.target.value })}
                placeholder="https://…"
              />
            </Field>
          </div>
        )}

        {step === 4 && (
          <div className="stack">
            <h2>Which games do you play?</h2>
            <p className="muted small">Pick at least one. These power player discovery and recommendations.</p>
            <GamePicker
              games={games}
              selected={form.games}
              favorite={form.favoriteGame}
              onChange={(list, fav) => set({ games: list, favoriteGame: fav })}
            />
            {form.favoriteGame && (
              <InlineNote tone="ok">
                <Gamepad2 size={14} /> Favorite game:{' '}
                {games.find((g) => g.slug === form.favoriteGame)?.name || form.favoriteGame}
              </InlineNote>
            )}
          </div>
        )}

        {step === 5 && (
          <div className="stack">
            <h2>Where do you play?</h2>
            <p className="muted small">Your main platform helps players find compatible teammates.</p>
            <div className="grid grid-2">
              {(platforms.length ? platforms : Object.entries(PLATFORM_LABELS).map(([value, label]) => ({ value, label }))).map(
                (p) => {
                  const value = typeof p === 'string' ? p : p.value;
                  const label = typeof p === 'string' ? PLATFORM_LABELS[p] || p : p.label || p.name;
                  return (
                    <button
                      type="button"
                      key={value}
                      className={`game-chip ${form.platform === value ? 'active' : ''}`}
                      onClick={() => set({ platform: value })}
                    >
                      <span className="game-chip-icon">
                        <Monitor size={15} />
                      </span>
                      <span className="grow" style={{ textAlign: 'left' }}>
                        <strong>{label}</strong>
                      </span>
                      {form.platform === value && <Check size={15} />}
                    </button>
                  );
                }
              )}
            </div>
          </div>
        )}

        {step === 6 && (
          <div className="stack">
            <h2>Your region</h2>
            <p className="muted small">Used for latency-friendly squad matching and discovery filters.</p>
            <Field label="Region" htmlFor="ob-region">
              <Select id="ob-region" value={form.region} onChange={(e) => set({ region: e.target.value })}>
                <option value="">Select your region…</option>
                {regions.map((r) => {
                  const value = typeof r === 'string' ? r : r.value || r.slug;
                  const label = typeof r === 'string' ? r : r.label || r.name;
                  return (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  );
                })}
              </Select>
            </Field>
          </div>
        )}

        {step === 7 && (
          <div className="stack">
            <h2>Experience level</h2>
            <p className="muted small">Be honest — it helps squads match expectations.</p>
            <div className="grid grid-2">
              {(experienceLevels.length
                ? experienceLevels
                : Object.entries(EXPERIENCE_LABELS).map(([value, label]) => ({ value, label }))
              ).map((lvl) => {
                const value = typeof lvl === 'string' ? lvl : lvl.value || lvl.slug;
                const label = typeof lvl === 'string' ? EXPERIENCE_LABELS[lvl] || lvl : lvl.label || lvl.name;
                return (
                  <button
                    type="button"
                    key={value}
                    className={`game-chip ${form.experience === value ? 'active' : ''}`}
                    onClick={() => set({ experience: value })}
                  >
                    <span className="game-chip-icon">
                      <Trophy size={15} />
                    </span>
                    <span className="grow" style={{ textAlign: 'left' }}>
                      <strong>{label}</strong>
                    </span>
                    {form.experience === value && <Check size={15} />}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {step === 8 && (
          <div className="stack">
            <h2>Ready to go</h2>
            <div className="card" style={{ background: 'var(--panel-2)' }}>
              <div className="row" style={{ gap: 14, alignItems: 'flex-start' }}>
                <Avatar
                  user={{ ...user, avatarUrl: form.avatarUrl, username: form.username || user?.username }}
                  size={64}
                  showStatus
                />
                <div className="grow">
                  <strong style={{ fontSize: 16 }}>{form.displayName || form.username || 'Your profile'}</strong>
                  <div className="hint">@{form.username || user?.username}</div>
                  <p className="small muted" style={{ marginTop: 6 }}>
                    {form.bio || 'No bio yet.'}
                  </p>
                  <div className="row row-wrap" style={{ gap: 6, marginTop: 8 }}>
                    {form.platform && <Badge tone="badge-brand">{PLATFORM_LABELS[form.platform] || form.platform}</Badge>}
                    {form.region && <Badge tone="badge-muted">{form.region}</Badge>}
                    {form.experience && (
                      <Badge tone="badge-violet">{EXPERIENCE_LABELS[form.experience] || form.experience}</Badge>
                    )}
                  </div>
                </div>
              </div>
              {form.games.length > 0 && (
                <>
                  <div className="divider" style={{ margin: '12px 0' }} />
                  <div className="row row-wrap" style={{ gap: 6 }}>
                    {form.games.map((slug) => {
                      const game = games.find((g) => g.slug === slug);
                      return (
                        <span key={slug} className={`tag ${slug === form.favoriteGame ? 'active-tag' : ''}`}>
                          <Gamepad2 size={12} /> {game?.name || slug}
                          {slug === form.favoriteGame && ' ★'}
                        </span>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
            <InlineNote>
              Everything here can be edited any time from your profile and settings pages.
            </InlineNote>
          </div>
        )}

        <div className="row" style={{ marginTop: 20, justifyContent: 'space-between' }}>
          <Button variant="ghost" onClick={back} disabled={step === 1 || busy} icon={ArrowLeft}>
            Back
          </Button>
          <Button variant="primary" onClick={next} loading={busy} disabled={!canContinue}>
            {step === 7 ? 'Finish setup' : step === 8 ? 'Enter SquadUp' : 'Continue'}
            <ArrowRight size={15} />
          </Button>
        </div>
      </div>
    </div>
  );
}
