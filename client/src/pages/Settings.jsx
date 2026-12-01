import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Bell,
  Check,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Monitor,
  Palette,
  Save,
  Shield,
  Trash2,
  Type,
  UserRound,
  Users,
} from 'lucide-react';
import { authApi, errorMessage, friendsApi, usersApi } from '../api.js';
import { useApp } from '../state.jsx';
import { timeAgo } from '../format.js';
import { GamePicker } from '../components.jsx';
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
  PageHead,
  Select,
  Textarea,
  Toggle,
  useToast,
} from '../ui.jsx';

const SECTIONS = [
  { id: 'account', label: 'Account', icon: UserRound },
  { id: 'profile', label: 'Profile', icon: Eye },
  { id: 'privacy', label: 'Privacy', icon: Shield },
  { id: 'security', label: 'Security', icon: Lock },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'blocked', label: 'Blocked users', icon: Users },
  { id: 'appearance', label: 'Appearance', icon: Palette },
  { id: 'accessibility', label: 'Accessibility', icon: Type },
];

export function Settings() {
  const { user, meta, patchUser, refreshCounts, games, regions, platforms, experienceLevels } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [section, setSection] = useState('account');
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      setData(await usersApi.settings());
    } catch (err) {
      setError(errorMessage(err, 'Could not load your settings.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const [account, setAccount] = useState({ displayName: '', bio: '', region: '', platform: '', experience: '' });
  const [profile, setProfile] = useState({ displayName: '', bio: '', region: '', platform: '', experience: '' });
  const [privacy, setPrivacy] = useState({});
  const [notifications, setNotifications] = useState({});
  const [appearance, setAppearance] = useState({});

  useEffect(() => {
    if (!data) return;
    setProfile({
      displayName: data.profile?.displayName || '',
      bio: data.profile?.bio || '',
      region: data.profile?.region || '',
      platform: data.profile?.platform || '',
      experience: data.profile?.experience || '',
      steamUsername: data.profile?.steamUsername || '',
      steamUrl: data.profile?.steamUrl || '',
      vrHeadset: data.profile?.vrHeadset || '',
      playStyle: data.profile?.playStyle || '',
      language: data.profile?.language || '',
      consoleIds: data.profile?.consoleIds || {},
      availability: data.profile?.availability || [],
    });
    setPrivacy(data.privacy || {});
    setNotifications(data.notifications || {});
    setAppearance(data.appearance || {});
  }, [data]);

  const save = async (patch, message = 'Settings saved.') => {
    setSaving(true);
    try {
      await usersApi.saveSettings(patch);
      if (patch.profile) patchUser(patch.profile);
      toast.success(message);
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not save your settings.'));
    } finally {
      setSaving(false);
    }
  };

  /* Profile fields are validated and stored by PATCH /users/me; the settings
     endpoint only persists privacy, appearance and notification preferences. */
  const saveProfile = async () => {
    setSaving(true);
    try {
      const res = await usersApi.updateMe({
        displayName: profile.displayName,
        bio: profile.bio,
        region: profile.region || null,
        platform: profile.platform || null,
        experience: profile.experience || null,
        steamUsername: profile.steamUsername || '',
        steamUrl: profile.steamUrl || '',
        vrHeadset: profile.vrHeadset || null,
        playStyle: profile.playStyle || null,
        language: profile.language || null,
        consoleIds: profile.consoleIds || {},
        availability: profile.availability || [],
      });
      if (res?.user) patchUser(res.user);
      toast.success('Profile saved.');
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not save your profile.'));
    } finally {
      setSaving(false);
    }
  };

  const setConsoleId = (key, value) =>
    setProfile((prev) => ({ ...prev, consoleIds: { ...(prev.consoleIds || {}), [key]: value } }));

  const toggleSlot = (value) =>
    setProfile((prev) => {
      const list = prev.availability || [];
      return {
        ...prev,
        availability: list.includes(value) ? list.filter((slot) => slot !== value) : [...list, value],
      };
    });

  const uploadAvatar = async (file) => {
    if (!file) return;
    try {
      const res = await usersApi.uploadAvatar(file);
      patchUser({ avatarUrl: res.avatarUrl || res.url });
      toast.success('Profile picture updated.');
      await load();
    } catch (err) {
      toast.error(errorMessage(err, 'Could not upload that image.'));
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return <Loading label="Loading settings…" />;

  const me = data.profile || {};

  return (
    <div className="page">
      <PageHead eyebrow="Settings" title="Settings" description="Manage your account, privacy, security and appearance." />

      <div className="settings-layout">
        <Card className="settings-nav">
          <div className="list">
            {SECTIONS.map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`rail-item ${section === item.id ? 'active' : ''}`}
                  onClick={() => setSection(item.id)}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </div>
        </Card>

        <div className="stack">
          {section === 'account' && (
            <Card>
              <CardHead title="Account" icon={UserRound} />
              <div className="stack">
                <div className="row" style={{ gap: 14 }}>
                  <Avatar user={{ ...me, avatarUrl: user?.avatarUrl || me.avatarUrl }} size={72} />
                  <div>
                    <input
                      ref={fileRef}
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      hidden
                      onChange={(event) => uploadAvatar(event.target.files?.[0])}
                    />
                    <Button variant="outline" size="sm" onClick={() => fileRef.current?.click()}>
                      Change picture
                    </Button>
                    <div className="hint" style={{ marginTop: 6 }}>
                      PNG, JPEG or WebP up to 4 MB.
                    </div>
                  </div>
                </div>

                <dl className="kv">
                  <dt>Username</dt>
                  <dd>@{data.account?.username}</dd>
                  <dt>Email</dt>
                  <dd>
                    {data.account?.email}{' '}
                    {data.account?.emailVerified ? (
                      <Badge tone="badge-ok" icon={Check}>
                        Verified
                      </Badge>
                    ) : (
                      <Badge tone="badge-warn">Unverified</Badge>
                    )}
                  </dd>
                  <dt>Member since</dt>
                  <dd>{timeAgo(data.account?.createdAt)}</dd>
                  <dt>Role</dt>
                  <dd>{data.account?.role || 'member'}</dd>
                </dl>

                {!data.account?.emailVerified && (
                  <div className="row row-between wrap">
                    <p className="hint" style={{ margin: 0 }}>
                      Verify your email to secure your account.
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      icon={Mail}
                      onClick={async () => {
                        try {
                          await authApi.resendVerification();
                          toast.success('Verification email requested.');
                        } catch (err) {
                          toast.error(errorMessage(err));
                        }
                      }}
                    >
                      Resend verification
                    </Button>
                  </div>
                )}

                <ChangeUsernameForm current={data.account?.username} onSaved={load} />
              </div>
            </Card>
          )}

          {section === 'profile' && (
            <Card>
              <CardHead title="Profile details" icon={UserRound} />
              <div className="form">
                <Field label="Display name">
                  <Input
                    value={profile.displayName}
                    onChange={(event) => setProfile((prev) => ({ ...prev, displayName: event.target.value }))}
                    maxLength={40}
                  />
                </Field>
                <Field label="Bio" hint="Shown on your public profile.">
                  <Textarea
                    value={profile.bio}
                    onChange={(event) => setProfile((prev) => ({ ...prev, bio: event.target.value }))}
                    rows={4}
                    maxLength={400}
                  />
                </Field>
                <div className="grid grid-2">
                  <Field label="Region">
                    <Select
                      value={profile.region}
                      onChange={(event) => setProfile((prev) => ({ ...prev, region: event.target.value }))}
                    >
                      <option value="">Not set</option>
                      {(regions || meta?.regions || []).map((region) => (
                        <option key={region.value || region} value={region.value || region}>
                          {region.label || region}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Main platform">
                    <Select
                      value={profile.platform}
                      onChange={(event) => setProfile((prev) => ({ ...prev, platform: event.target.value }))}
                    >
                      <option value="">Not set</option>
                      {(platforms || meta?.platforms || []).map((platform) => (
                        <option key={platform.value || platform} value={platform.value || platform}>
                          {platform.label || platform}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="Experience level">
                  <Select
                    value={profile.experience}
                    onChange={(event) => setProfile((prev) => ({ ...prev, experience: event.target.value }))}
                  >
                    <option value="">Not set</option>
                    {(experienceLevels || meta?.experienceLevels || []).map((level) => (
                      <option key={level.value || level} value={level.value || level}>
                        {level.label || level}
                      </option>
                    ))}
                  </Select>
                </Field>
                <div className="grid grid-2">
                  <Field label="Steam username">
                    <Input
                      value={profile.steamUsername || ''}
                      onChange={(event) => setProfile((prev) => ({ ...prev, steamUsername: event.target.value }))}
                      maxLength={60}
                      placeholder="Your Steam name"
                    />
                  </Field>
                  <Field label="Steam profile link" hint="Must start with http:// or https://.">
                    <Input
                      value={profile.steamUrl || ''}
                      onChange={(event) => setProfile((prev) => ({ ...prev, steamUrl: event.target.value }))}
                      maxLength={300}
                      placeholder="https://steamcommunity.com/id/you"
                    />
                  </Field>
                </div>
                <div className="grid grid-2">
                  <Field label="VR headset">
                    <Select
                      value={profile.vrHeadset || ''}
                      onChange={(event) => setProfile((prev) => ({ ...prev, vrHeadset: event.target.value }))}
                    >
                      <option value="">No VR / not set</option>
                      {(meta?.vrHeadsets || []).map((headset) => (
                        <option key={headset.value} value={headset.value}>
                          {headset.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Play style">
                    <Select
                      value={profile.playStyle || ''}
                      onChange={(event) => setProfile((prev) => ({ ...prev, playStyle: event.target.value }))}
                    >
                      <option value="">Not set</option>
                      {(meta?.playStyles || []).map((style) => (
                        <option key={style.value} value={style.value}>
                          {style.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <Field label="Language">
                  <Select
                    value={profile.language || ''}
                    onChange={(event) => setProfile((prev) => ({ ...prev, language: event.target.value }))}
                  >
                    <option value="">Not set</option>
                    {(meta?.languages || []).map((language) => (
                      <option key={language.value} value={language.value}>
                        {language.label}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Field
                  label="Console usernames"
                  hint="Only shown when you allow gaming IDs in Privacy."
                >
                  <div className="grid grid-2">
                    <Input
                      value={profile.consoleIds?.playstation || ''}
                      onChange={(event) => setConsoleId('playstation', event.target.value)}
                      maxLength={60}
                      placeholder="PlayStation"
                    />
                    <Input
                      value={profile.consoleIds?.xbox || ''}
                      onChange={(event) => setConsoleId('xbox', event.target.value)}
                      maxLength={60}
                      placeholder="Xbox"
                    />
                    <Input
                      value={profile.consoleIds?.switch || ''}
                      onChange={(event) => setConsoleId('switch', event.target.value)}
                      maxLength={60}
                      placeholder="Nintendo Switch"
                    />
                    <Input
                      value={profile.consoleIds?.steamdeck || ''}
                      onChange={(event) => setConsoleId('steamdeck', event.target.value)}
                      maxLength={60}
                      placeholder="Steam Deck"
                    />
                  </div>
                </Field>
                <Field label="Play times" hint="When you are usually online.">
                  <div className="chip-row">
                    {(meta?.availabilitySlots || []).map((slot) => (
                      <button
                        type="button"
                        key={slot.value}
                        className={`chip ${(profile.availability || []).includes(slot.value) ? 'active' : ''}`}
                        onClick={() => toggleSlot(slot.value)}
                      >
                        {slot.label}
                      </button>
                    ))}
                  </div>
                </Field>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <Button variant="primary" icon={Save} loading={saving} onClick={saveProfile}>
                    Save profile
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {section === 'profile' && (
            <Card>
              <CardHead title="Favorite games" icon={Monitor} />
              <GamePicker
                games={games || meta?.games || []}
                selected={me.games || []}
                favorite={me.favoriteGame}
                onChange={async (list, favorite) => {
                  try {
                    await usersApi.setGames({ games: list, favoriteGame: favorite });
                    toast.success('Game library updated.');
                    await load();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              />
            </Card>
          )}

          {section === 'privacy' && (
            <Card>
              <CardHead title="Privacy" icon={Shield} />
              <div className="stack">
                <Field label="Who can see your profile">
                  <Select
                    value={privacy.profileVisibility || 'public'}
                    onChange={(event) => setPrivacy((prev) => ({ ...prev, profileVisibility: event.target.value }))}
                  >
                    <option value="public">Everyone</option>
                    <option value="friends">Friends only</option>
                    <option value="private">Only me</option>
                  </Select>
                </Field>
                <Field label="Who can send friend requests">
                  <Select
                    value={privacy.friendPolicy || 'everyone'}
                    onChange={(event) => setPrivacy((prev) => ({ ...prev, friendPolicy: event.target.value }))}
                  >
                    <option value="everyone">Everyone</option>
                    <option value="friends_of_friends">Friends of friends</option>
                    <option value="nobody">Nobody</option>
                  </Select>
                </Field>
                <Field label="Who can message you">
                  <Select
                    value={privacy.messagePolicy || 'everyone'}
                    onChange={(event) => setPrivacy((prev) => ({ ...prev, messagePolicy: event.target.value }))}
                  >
                    <option value="everyone">Everyone</option>
                    <option value="friends">Friends only</option>
                    <option value="nobody">Nobody</option>
                  </Select>
                </Field>
                <Toggle
                  label="Show my online status"
                  description="When off, other players see you as offline."
                  checked={privacy.showOnline !== 0 && privacy.showOnline !== false}
                  onChange={(value) => setPrivacy((prev) => ({ ...prev, showOnline: value }))}
                />
                <Toggle
                  label="Show my games on my profile"
                  description="Hide your library from other players."
                  checked={privacy.showGames !== 0 && privacy.showGames !== false}
                  onChange={(value) => setPrivacy((prev) => ({ ...prev, showGames: value }))}
                />
                <Toggle
                  label="Show my region"
                  checked={privacy.showRegion !== 0 && privacy.showRegion !== false}
                  onChange={(value) => setPrivacy((prev) => ({ ...prev, showRegion: value }))}
                />
                <Toggle
                  label="Show my Steam profile"
                  description="Your Steam username and profile link."
                  checked={privacy.showSteam !== 0 && privacy.showSteam !== false}
                  onChange={(value) => setPrivacy((prev) => ({ ...prev, showSteam: value }))}
                />
                <Toggle
                  label="Show my VR headset"
                  checked={privacy.showVr !== 0 && privacy.showVr !== false}
                  onChange={(value) => setPrivacy((prev) => ({ ...prev, showVr: value }))}
                />
                <Toggle
                  label="Show my gaming IDs and links"
                  description="Console usernames and social links."
                  checked={privacy.showSocials !== 0 && privacy.showSocials !== false}
                  onChange={(value) => setPrivacy((prev) => ({ ...prev, showSocials: value }))}
                />
                <Toggle
                  label="Show my play times"
                  checked={privacy.showAvailability !== 0 && privacy.showAvailability !== false}
                  onChange={(value) => setPrivacy((prev) => ({ ...prev, showAvailability: value }))}
                />
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <Button variant="primary" icon={Save} loading={saving} onClick={() => save({ privacy })}>
                    Save privacy
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {section === 'security' && (
            <>
              <ChangePasswordForm />
              <Card>
                <CardHead title="Delete account" icon={Trash2} />
                <p className="hint">
                  Deleting your account removes your profile, friendships and messages from SquadUp. This cannot be
                  undone.
                </p>
                <DeleteAccountForm onDeleted={() => navigate('/', { replace: true })} />
              </Card>
            </>
          )}

          {section === 'notifications' && (
            <Card>
              <CardHead title="Notification preferences" icon={Bell} />
              <div className="stack">
                {[
                  ['friendRequests', 'Friend requests', 'When someone asks to be your friend.'],
                  ['messages', 'New messages', 'When you receive a direct message.'],
                  ['squadInvites', 'Squad invitations', 'When a squad invites you.'],
                  ['communityInvites', 'Community invitations', 'When a community invites you.'],
                  ['announcements', 'Community announcements', 'Pinned announcements from your communities.'],
                  ['moderation', 'Moderation notices', 'Updates about reports and account actions.'],
                  ['security', 'Account security', 'Sign-in and password alerts.'],
                ].map(([key, label, description]) => (
                  <Toggle
                    key={key}
                    label={label}
                    description={description}
                    checked={notifications[key] !== 0 && notifications[key] !== false}
                    onChange={(value) => setNotifications((prev) => ({ ...prev, [key]: value }))}
                  />
                ))}
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <Button variant="primary" icon={Save} loading={saving} onClick={() => save({ notifications })}>
                    Save notifications
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {section === 'blocked' && <BlockedUsers data={data} onChanged={load} />}

          {section === 'appearance' && (
            <Card>
              <CardHead title="Appearance" icon={Palette} />
              <div className="stack">
                <Field label="Theme">
                  <div className="row" style={{ gap: 8 }}>
                    {[
                      { value: 'dark', label: 'Dark' },
                      { value: 'light', label: 'Light' },
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={`theme-swatch ${(appearance.theme || 'dark') === option.value ? 'active' : ''}`}
                        onClick={() => {
                          setAppearance((prev) => ({ ...prev, theme: option.value }));
                          document.documentElement.dataset.theme = option.value;
                        }}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                </Field>
                <Field label="Accent colour">
                  <div className="row" style={{ gap: 8 }}>
                    {[
                      { value: 'blue', color: '#3b82f6' },
                      { value: 'cyan', color: '#22d3ee' },
                      { value: 'violet', color: '#8b5cf6' },
                      { value: 'lime', color: '#84cc16' },
                      { value: 'pink', color: '#ec4899' },
                    ].map((option) => (
                      <button
                        key={option.value}
                        type="button"
                        className={`accent-dot ${(appearance.accent || 'blue') === option.value ? 'active' : ''}`}
                        style={{ background: option.color }}
                        aria-label={option.value}
                        onClick={() => {
                          setAppearance((prev) => ({ ...prev, accent: option.value }));
                          document.documentElement.dataset.accent = option.value;
                        }}
                      />
                    ))}
                  </div>
                </Field>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <Button
                    variant="primary"
                    icon={Save}
                    loading={saving}
                    onClick={() =>
                      save({ appearance }, 'Appearance saved.').then(() => {
                        if (appearance.theme) document.documentElement.dataset.theme = appearance.theme;
                        if (appearance.accent) document.documentElement.dataset.accent = appearance.accent;
                      })
                    }
                  >
                    Save appearance
                  </Button>
                </div>
              </div>
            </Card>
          )}

          {section === 'accessibility' && (
            <Card>
              <CardHead title="Accessibility" icon={Type} />
              <div className="stack">
                <Toggle
                  label="Reduce motion"
                  description="Turns off animations and transitions."
                  checked={!!appearance.reducedMotion}
                  onChange={(value) => {
                    setAppearance((prev) => ({ ...prev, reducedMotion: value }));
                    document.documentElement.dataset.reducedMotion = value ? 'true' : 'false';
                  }}
                />
                <Field label="Text size">
                  <Select
                    value={String(appearance.fontScale || '1')}
                    onChange={(event) => {
                      const value = event.target.value;
                      setAppearance((prev) => ({ ...prev, fontScale: Number(value) }));
                      document.documentElement.style.setProperty('--font-scale', value);
                    }}
                  >
                    <option value="0.9">Small</option>
                    <option value="1">Default</option>
                    <option value="1.1">Large</option>
                    <option value="1.2">Extra large</option>
                  </Select>
                </Field>
                <div className="row" style={{ justifyContent: 'flex-end' }}>
                  <Button variant="primary" icon={Save} loading={saving} onClick={() => save({ appearance })}>
                    Save accessibility
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function ChangeUsernameForm({ current, onSaved }) {
  const toast = useToast();
  const [value, setValue] = useState(current || '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  return (
    <div className="form">
      <Field label="Username" hint="Unique, 3–20 characters. Letters, numbers and underscores." error={error}>
        <Input value={value} onChange={(event) => setValue(event.target.value)} maxLength={20} />
      </Field>
      <div className="row" style={{ justifyContent: 'flex-end' }}>
        <Button
          variant="outline"
          loading={busy}
          disabled={!value.trim() || value === current}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await usersApi.updateMe({ username: value.trim() });
              toast.success('Username updated.');
              onSaved();
            } catch (err) {
              setError(errorMessage(err, 'That username is not available.'));
            } finally {
              setBusy(false);
            }
          }}
        >
          Update username
        </Button>
      </div>
    </div>
  );
}

function ChangePasswordForm() {
  const toast = useToast();
  const [form, setForm] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [show, setShow] = useState(false);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  const submit = async (event) => {
    event.preventDefault();
    if (form.newPassword.length < 8) return setError('Use at least 8 characters.');
    if (form.newPassword !== form.confirm) return setError('The new passwords do not match.');
    setBusy(true);
    setError(null);
    try {
      await authApi.changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword });
      toast.success('Password changed. Other sessions were signed out.');
      setForm({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      setError(errorMessage(err, 'Could not change your password.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card>
      <CardHead
        title="Change password"
        icon={KeyRound}
        action={
          <Button size="sm" variant="ghost" icon={show ? EyeOff : Eye} onClick={() => setShow((prev) => !prev)}>
            {show ? 'Hide' : 'Show'}
          </Button>
        }
      />
      <form className="form" onSubmit={submit}>
        <Field label="Current password">
          <Input
            type={show ? 'text' : 'password'}
            value={form.currentPassword}
            onChange={(event) => set('currentPassword', event.target.value)}
            autoComplete="current-password"
          />
        </Field>
        <div className="grid grid-2">
          <Field label="New password">
            <Input
              type={show ? 'text' : 'password'}
              value={form.newPassword}
              onChange={(event) => set('newPassword', event.target.value)}
              autoComplete="new-password"
            />
          </Field>
          <Field label="Confirm new password">
            <Input
              type={show ? 'text' : 'password'}
              value={form.confirm}
              onChange={(event) => set('confirm', event.target.value)}
              autoComplete="new-password"
            />
          </Field>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button type="submit" variant="primary" loading={busy}>
            Update password
          </Button>
        </div>
      </form>
    </Card>
  );
}

function DeleteAccountForm({ onDeleted }) {
  const { logout } = useApp();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  return (
    <>
      <Button variant="danger" icon={Trash2} onClick={() => setConfirm(true)}>
        Delete my account
      </Button>
      {confirm && (
        <ConfirmModal
          title="Delete your account?"
          message="This permanently removes your profile, friendships, squad memberships and messages."
          confirmLabel="Delete account"
          danger
          busy={busy}
          onClose={() => setConfirm(false)}
          onConfirm={async () => {
            setBusy(true);
            try {
              await authApi.deleteAccount({ password });
              await logout();
              onDeleted();
            } catch (err) {
              toast.error(errorMessage(err, 'Could not delete your account.'));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field label="Confirm your password">
            <Input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              autoComplete="current-password"
            />
          </Field>
        </ConfirmModal>
      )}
    </>
  );
}

function BlockedUsers({ data, onChanged }) {
  const toast = useToast();
  const blocked = data.blocked || [];

  return (
    <Card>
      <CardHead title={`Blocked users (${blocked.length})`} icon={Users} />
      {blocked.length === 0 ? (
        <Empty icon={Users} title="No blocked users">
          Players you block cannot message you or send friend requests.
        </Empty>
      ) : (
        <div className="list">
          {blocked.map((person) => (
            <div className="list-row" key={person.id}>
              <Avatar user={person} size={36} />
              <div className="grow">
                <Link to={`/u/${person.username}`} className="strong-link">
                  {person.displayName || person.username}
                </Link>
                <div className="hint">Blocked {timeAgo(person.blockedAt)}</div>
              </div>
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  try {
                    await friendsApi.unblock(person.id);
                    toast.success('User unblocked.');
                    await onChanged();
                  } catch (err) {
                    toast.error(errorMessage(err));
                  }
                }}
              >
                Unblock
              </Button>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}
