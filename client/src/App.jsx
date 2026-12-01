import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams } from 'react-router-dom';
import {
  Bell,
  BookOpen,
  ChevronRight,
  Compass,
  Gamepad2,
  Home,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Settings as SettingsIcon,
  Shield,
  Swords,
  Users,
  UserRound,
  X,
} from 'lucide-react';
import { useApp } from './state.jsx';
import { Avatar, Badge, Button, IconButton, Loading, useToast } from './ui.jsx';
import { Landing, Login, Signup, ForgotPassword, ResetPassword } from './pages/Auth.jsx';
import { Onboarding } from './pages/Onboarding.jsx';
import { Dashboard } from './pages/Dashboard.jsx';
import { FindPlayers } from './pages/Players.jsx';
import { Friends } from './pages/Friends.jsx';
import { Squads, SquadDetail } from './pages/Squads.jsx';
import { Messages } from './pages/Messages.jsx';
import { Communities, CommunityDetail } from './pages/Communities.jsx';
import { GameLibrary } from './pages/Library.jsx';
import { Notifications } from './pages/Notifications.jsx';
import { Profile } from './pages/Profile.jsx';
import { Settings } from './pages/Settings.jsx';
import { Owner } from './pages/Owner.jsx';
import { Support } from './pages/Support.jsx';
import { LegalPage } from './pages/Legal.jsx';
import { CallProvider, CallOverlay, useCall } from './calls.jsx';
import { errorMessage } from './api.js';

const NAV = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/players', label: 'Find Players', icon: Search },
  { to: '/friends', label: 'Friends', icon: Users, badge: 'requests' },
  { to: '/squads', label: 'Squads', icon: Swords },
  { to: '/messages', label: 'Messages', icon: MessageSquare, badge: 'messages' },
  { to: '/communities', label: 'Communities', icon: Compass },
  { to: '/library', label: 'Game Library', icon: Gamepad2 },
  { to: '/notifications', label: 'Notifications', icon: Bell, badge: 'notifications' },
  { to: '/profile', label: 'My Profile', icon: UserRound },
  { to: '/settings', label: 'Settings', icon: SettingsIcon },
];

function Logo({ compact = false }) {
  return (
    <Link to="/dashboard" className="brand" aria-label="SquadUp home">
      <img src="/logo.svg" alt="" width={compact ? 30 : 34} height={compact ? 30 : 34} />
      {!compact && (
        <span className="brand-text">
          <strong>SquadUp</strong>
          <em>Find your people. Build your squad.</em>
        </span>
      )}
    </Link>
  );
}

function Badge_count({ value }) {
  if (!value) return null;
  return <span className="nav-badge">{value > 99 ? '99+' : value}</span>;
}

function Sidebar({ open, onClose }) {
  const { user, counts } = useApp();
  const isStaff = !!user?.role && user.role !== 'user';
  const isOwner = user?.role === 'owner' || user?.isOwner === true;
  const location = useLocation();

  useEffect(() => {
    onClose?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  return (
    <>
      <div className={`sidebar-scrim ${open ? 'show' : ''}`} onClick={onClose} />
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <Logo />
          <IconButton icon={X} label="Close menu" className="sidebar-close" onClick={onClose} />
        </div>

        <nav className="nav" aria-label="Main">
          {NAV.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
            >
              <item.icon />
              <span>{item.label}</span>
              <Badge_count value={item.badge ? counts[item.badge] : 0} />
            </NavLink>
          ))}
          {isOwner && (
            <>
              <div className="nav-sep">Owner</div>
              <NavLink
                to="/owner"
                className={({ isActive }) => `nav-link owner-console-link ${isActive ? 'active' : ''}`}
              >
                <Shield />
                <span>OWNER CONSOLE</span>
              </NavLink>
            </>
          )}
          {isStaff && !isOwner && (
            <>
              <div className="nav-sep">Staff</div>
              <NavLink to="/owner" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                <Shield />
                <span>Staff Console</span>
              </NavLink>
            </>
          )}
        </nav>

        <div className="sidebar-foot">
          <NavLink to="/support" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <LifeBuoy />
            <span>Support</span>
          </NavLink>
          <NavLink to="/about" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
            <BookOpen />
            <span>About & Legal</span>
          </NavLink>
        </div>
      </aside>
    </>
  );
}

function Topbar({ onMenu, onSearch }) {
  const { user, counts, connected } = useApp();
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const toast = useToast();
  const { logout } = useApp();
  const isOwner = user?.role === 'owner' || user?.isOwner === true;

  const signOut = async () => {
    setMenuOpen(false);
    await logout();
    toast.info('Signed out. See you soon.');
    navigate('/');
  };

  return (
    <header className="topbar">
      <div className="row" style={{ gap: 10, minWidth: 0 }}>
        <IconButton icon={Menu} label="Open menu" className="menu-btn" onClick={onMenu} />
        <form
          className="topbar-search"
          onSubmit={(e) => {
            e.preventDefault();
            const value = new FormData(e.currentTarget).get('q');
            onSearch(String(value || ''));
          }}
        >
          <Search size={16} />
          <input name="q" placeholder="Search players, squads, communities…" aria-label="Search players" />
        </form>
      </div>

      <div className="row" style={{ gap: 6 }}>
        <span className="live-pill" title={connected ? 'Realtime connected' : 'Realtime reconnecting'}>
          <i className={connected ? 'on' : ''} />
          {connected ? 'Live' : 'Offline'}
        </span>
        <Link to="/notifications" className="btn btn-icon btn-ghost" aria-label="Notifications" title="Notifications">
          <Bell />
          {counts.notifications > 0 && <i className="icon-badge">{counts.notifications > 9 ? '9+' : counts.notifications}</i>}
        </Link>

        <div className="user-menu">
          <button className="user-chip" onClick={() => setMenuOpen((v) => !v)} aria-haspopup="menu" aria-expanded={menuOpen}>
            <Avatar user={user} size={32} showStatus />
            <span className="user-chip-text">
              <strong>{user?.displayName || user?.username}</strong>
              <em>@{user?.username}</em>
            </span>
            <ChevronRight size={14} className="chev" />
          </button>
          {menuOpen && (
            <>
              <div className="menu-backdrop" onClick={() => setMenuOpen(false)} />
              <div className="menu" role="menu">
                <button onClick={() => { setMenuOpen(false); navigate('/profile'); }} role="menuitem">
                  <UserRound /> My profile
                </button>
                <button onClick={() => { setMenuOpen(false); navigate('/settings'); }} role="menuitem">
                  <SettingsIcon /> Settings
                </button>
                <button onClick={() => { setMenuOpen(false); navigate('/support'); }} role="menuitem">
                  <LifeBuoy /> Support
                </button>
                {isOwner && (
                  <button
                    onClick={() => { setMenuOpen(false); navigate('/owner'); }}
                    role="menuitem"
                    className="owner-item"
                  >
                    <Shield /> OWNER CONSOLE
                  </button>
                )}
                <div className="menu-sep" />
                <button onClick={signOut} role="menuitem" className="danger">
                  <LogOut /> Sign out
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

function MobileBar() {
  const { counts } = useApp();
  const items = [
    { to: '/dashboard', label: 'Home', icon: Home },
    { to: '/players', label: 'Players', icon: Search },
    { to: '/messages', label: 'Chat', icon: MessageSquare, badge: counts.messages },
    { to: '/squads', label: 'Squads', icon: Swords },
    { to: '/notifications', label: 'Alerts', icon: Bell, badge: counts.notifications },
  ];
  return (
    <nav className="mobile-bar" aria-label="Quick navigation">
      {items.map((item) => (
        <NavLink key={item.to} to={item.to} className={({ isActive }) => `mobile-link ${isActive ? 'active' : ''}`}>
          <span className="mobile-icon">
            <item.icon />
            <Badge_count value={item.badge} />
          </span>
          {item.label}
        </NavLink>
      ))}
    </nav>
  );
}

function Shell({ children }) {
  const [menu, setMenu] = useState(false);
  const navigate = useNavigate();
  return (
    <div className="app-shell">
      <Sidebar open={menu} onClose={() => setMenu(false)} />
      <div className="app-main">
        <Topbar onMenu={() => setMenu(true)} onSearch={(q) => navigate(`/players?q=${encodeURIComponent(q)}`)} />
        <main className="page">{children}</main>
      </div>
      <MobileBar />
    </div>
  );
}

function RequireAuth({ children, allowIncomplete = false }) {
  const { user, booting } = useApp();
  const location = useLocation();

  if (booting) return <Loading label="Starting SquadUp…" />;
  if (!user) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (!allowIncomplete && user.onboardingComplete === false) return <Navigate to="/onboarding" replace />;
  if (user.state && user.state !== 'active' && location.pathname !== '/support') {
    return (
      <Shell>
        <div className="card">
          <Badge tone="badge-danger" icon={Shield}>
            Account restricted
          </Badge>
          <h2 style={{ marginTop: 12 }}>Your account is {user.state}</h2>
          <p className="muted">
            Contact support if you believe this is a mistake. You can still open the support center to reach the team.
          </p>
          <div className="row" style={{ marginTop: 16 }}>
            <Button variant="primary" onClick={() => navigate('/support')}>
              Contact support
            </Button>
          </div>
        </div>
      </Shell>
    );
  }
  return <Shell>{children}</Shell>;
}

function GuestOnly({ children }) {
  const { user, booting } = useApp();
  if (booting) return <Loading label="Loading…" />;
  if (user) return <Navigate to={user.onboardingComplete === false ? '/onboarding' : '/dashboard'} replace />;
  return children;
}

function CallRoute() {
  const { id } = useParams();
  const { call, joinCall } = useCall();
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!id || call?.id === id) return;
    joinCall(id, { accept: true }).catch((err) =>
      setError(errorMessage(err, 'This call has ended or is no longer available.')),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  return (
    <Shell>
      <div className="card center" style={{ padding: 48 }}>
        <h2>{error ? 'Call unavailable' : 'Connecting to call…'}</h2>
        <p className="muted">
          {error || 'If your browser asks for microphone or camera access, allow it to join.'}
        </p>
        <div className="row" style={{ marginTop: 16, justifyContent: 'center' }}>
          <Link to="/messages" className="btn">Back to messages</Link>
        </div>
      </div>
    </Shell>
  );
}

export default function App() {
  const { user, booting } = useApp();
  const location = useLocation();
  const home = useMemo(() => {
    if (booting) return null;
    if (!user) return <Landing />;
    if (user.onboardingComplete === false) return <Navigate to="/onboarding" replace />;
    return <Navigate to="/dashboard" replace />;
  }, [booting, user]);

  return (
    <CallProvider>
      <Routes>
      <Route path="/" element={home} />
      <Route path="/login" element={<GuestOnly><Login /></GuestOnly>} />
      <Route path="/signup" element={<GuestOnly><Signup /></GuestOnly>} />
      <Route path="/forgot-password" element={<GuestOnly><ForgotPassword /></GuestOnly>} />
      <Route path="/reset-password" element={<ResetPassword />} />

      <Route
        path="/onboarding"
        element={
          <RequireAuth allowIncomplete>
            <Onboarding />
          </RequireAuth>
        }
      />

      <Route path="/dashboard" element={<RequireAuth><Dashboard /></RequireAuth>} />
      <Route path="/players" element={<RequireAuth><FindPlayers /></RequireAuth>} />
      <Route path="/friends" element={<RequireAuth><Friends /></RequireAuth>} />
      <Route path="/squads" element={<RequireAuth><Squads /></RequireAuth>} />
      <Route path="/squads/:id" element={<RequireAuth><SquadDetail /></RequireAuth>} />
      <Route path="/messages" element={<RequireAuth><Messages /></RequireAuth>} />
      <Route path="/messages/:id" element={<RequireAuth><Messages /></RequireAuth>} />
      <Route path="/communities" element={<RequireAuth><Communities /></RequireAuth>} />
      <Route path="/communities/:id" element={<RequireAuth><CommunityDetail /></RequireAuth>} />
      <Route path="/communities/:id/:channelId" element={<RequireAuth><CommunityDetail /></RequireAuth>} />
      <Route path="/library" element={<RequireAuth><GameLibrary /></RequireAuth>} />
      <Route path="/notifications" element={<RequireAuth><Notifications /></RequireAuth>} />
      <Route path="/profile" element={<RequireAuth><Profile /></RequireAuth>} />
      <Route path="/u/:username" element={<RequireAuth><Profile /></RequireAuth>} />
      <Route path="/settings" element={<RequireAuth><Settings /></RequireAuth>} />
      <Route path="/owner" element={<RequireAuth><Owner /></RequireAuth>} />
      <Route path="/admin" element={<Navigate to="/owner" replace />} />
      <Route path="/support" element={<RequireAuth><Support /></RequireAuth>} />
      <Route path="/calls/:id" element={<RequireAuth><CallRoute /></RequireAuth>} />
      <Route path="/terms" element={<LegalPage kind="terms" />} />
      <Route path="/privacy" element={<LegalPage kind="privacy" />} />
      <Route path="/guidelines" element={<LegalPage kind="guidelines" />} />
      <Route path="/safety" element={<LegalPage kind="safety" />} />
      <Route path="/about" element={<LegalPage kind="about" />} />
      <Route
        path="*"
        element={
          <Shell>
            <div className="card center" style={{ padding: 48 }}>
              <h2>Page not found</h2>
              <p className="muted">That page does not exist or moved. Path: {location.pathname}</p>
              <Link to="/dashboard" className="btn btn-primary">Back to overview</Link>
            </div>
          </Shell>
        }
      />
      </Routes>
      <CallOverlay />
    </CallProvider>
  );
}
