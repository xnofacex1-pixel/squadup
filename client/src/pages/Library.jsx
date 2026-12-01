import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Check,
  Gamepad2,
  Headset,
  Heart,
  Plus,
  Search,
  Star,
  Users,
  X,
} from 'lucide-react';
import { errorMessage, gamesApi, usersApi } from '../api.js';
import { useApp } from '../state.jsx';
import {
  Badge,
  Button,
  Card,
  Empty,
  ErrorState,
  Input,
  Loading,
  Modal,
  PageHead,
  Select,
  Skeleton,
  useToast,
} from '../ui.jsx';

const CATEGORIES = [
  { value: '', label: 'All games' },
  { value: 'pc', label: 'PC & Steam' },
  { value: 'console', label: 'Console' },
  { value: 'mobile', label: 'Mobile' },
  { value: 'vr', label: 'VR' },
];

const MODES = [
  { value: '', label: 'Any mode' },
  { value: 'multiplayer', label: 'Multiplayer' },
  { value: 'coop', label: 'Co-op' },
  { value: 'singleplayer', label: 'Single-player' },
];

const SORTS = [
  { value: 'popular', label: 'Most played here' },
  { value: 'name', label: 'Name A–Z' },
  { value: 'new', label: 'Recently added' },
];

const PLATFORM_LABELS = {
  pc: 'PC',
  steam: 'Steam',
  playstation5: 'PS5',
  playstation4: 'PS4',
  xboxseries: 'Xbox Series',
  xboxone: 'Xbox One',
  switch: 'Switch',
  android: 'Android',
  ios: 'iOS',
  macos: 'macOS',
  linux: 'Linux',
  quest: 'Quest',
  steamvr: 'SteamVR',
  psvr2: 'PSVR2',
  vr: 'VR',
};

const label = (key) => PLATFORM_LABELS[key] || key;

/** Compact "what is this game on" row, so a console-only title never looks like a PC game. */
function PlatformRow({ game }) {
  const list = (game.platforms || []).slice(0, 5);
  return (
    <div className="platform-row">
      {list.map((p) => (
        <span className="platform-pill" key={p}>
          {label(p)}
        </span>
      ))}
      {(game.platforms || []).length > 5 && (
        <span className="platform-pill more">+{game.platforms.length - 5}</span>
      )}
    </div>
  );
}

function GameCard({ game, owned, favorite, onToggle, onOpen }) {
  return (
    <Card hover className="game-card">
      <button type="button" className="game-card-main" onClick={() => onOpen(game)}>
        <span
          className="game-icon"
          style={{ background: `${game.accent || '#2563eb'}22`, color: game.accent || '#60a5fa' }}
        >
          {game.icon || game.name.slice(0, 2).toUpperCase()}
        </span>
        <span className="game-card-text">
          <strong>{game.name}</strong>
          <span className="muted small">{game.genre}</span>
        </span>
      </button>

      <PlatformRow game={game} />

      <div className="game-card-tags">
        {game.isVr && (
          <Badge tone="accent" icon={Headset}>
            VR
          </Badge>
        )}
        {(game.modes || []).slice(0, 2).map((m) => (
          <Badge key={m}>{m}</Badge>
        ))}
      </div>

      <div className="game-card-actions">
        <Button
          size="sm"
          variant={owned ? 'default' : 'primary'}
          icon={owned ? Check : Plus}
          onClick={() => onToggle(game)}
        >
          {owned ? 'In library' : 'Add'}
        </Button>
        <button
          type="button"
          className={`fav-btn ${favorite ? 'on' : ''}`}
          onClick={() => onToggle(game, { favorite: true })}
          aria-label={favorite ? `Unset ${game.name} as favourite` : `Set ${game.name} as favourite`}
          title="Favourite game"
        >
          <Star />
        </button>
      </div>
    </Card>
  );
}

export function GameLibrary() {
  const { refresh, user } = useApp();
  const toast = useToast();
  const [params, setParams] = useSearchParams();

  const filters = useMemo(
    () => ({
      q: params.get('q') || '',
      category: params.get('category') || '',
      platform: params.get('platform') || '',
      genre: params.get('genre') || '',
      mode: params.get('mode') || '',
      vr: params.get('vr') || '',
      sort: params.get('sort') || 'popular',
    }),
    [params],
  );

  const [search, setSearch] = useState(filters.q);
  const [games, setGames] = useState([]);
  const [total, setTotal] = useState(0);
  const [facets, setFacets] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [mine, setMine] = useState(new Set());
  const [favorite, setFavorite] = useState(user?.favoriteGame || null);
  const [detail, setDetail] = useState(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const setFilter = useCallback(
    (key, value) => {
      const next = new URLSearchParams(params);
      if (value) next.set(key, value);
      else next.delete(key);
      setParams(next, { replace: true });
    },
    [params, setParams],
  );

  useEffect(() => {
    const timer = setTimeout(() => {
      if (search !== filters.q) setFilter('q', search.trim());
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError(null);
      const res = await gamesApi.list({ ...filters, limit: 48 });
      const items = res.items || res.games || res.data || [];
      setGames(items);
      setTotal(res.total ?? items.length);
      setFacets(res.facets || {});
    } catch (err) {
      setError(errorMessage(err, 'Could not load the game library.'));
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    let alive = true;
    gamesApi
      .mine()
      .then((res) => {
        if (!alive) return;
        setMine(new Set((res.games || []).map((g) => g.slug)));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const saveGames = useCallback(
    async (slugs, nextFavorite) => {
      await usersApi.setGames({ games: slugs, favoriteGame: nextFavorite });
      setMine(new Set(slugs));
      setFavorite(nextFavorite);
      refresh();
    },
    [refresh],
  );

  const onToggle = useCallback(
    async (game, opts = {}) => {
      const slugs = new Set(mine);
      let nextFavorite = favorite;
      if (opts.favorite) {
        const turningOff = favorite === game.slug;
        nextFavorite = turningOff ? null : game.slug;
        // A favourite must also be in the library, but untoggling keeps the game itself.
        if (!turningOff) slugs.add(game.slug);
      } else if (slugs.has(game.slug)) {
        slugs.delete(game.slug);
        if (nextFavorite === game.slug) nextFavorite = null;
      } else {
        slugs.add(game.slug);
      }
      try {
        await saveGames([...slugs], nextFavorite);
      } catch (err) {
        toast(errorMessage(err, 'Could not update your library.'), 'error');
      }
    },
    [mine, favorite, saveGames, toast],
  );

  const openDetail = useCallback(async (game) => {
    setDetail({ game, players: [], communities: [] });
    setDetailLoading(true);
    try {
      const res = await gamesApi.detail(game.slug);
      setDetail({ game: res.game || game, players: res.players || [], communities: res.communities || [] });
    } catch {
      /* keep the summary we already have */
    } finally {
      setDetailLoading(false);
    }
  }, []);

  const activeFilters =
    (filters.category ? 1 : 0) +
    (filters.platform ? 1 : 0) +
    (filters.genre ? 1 : 0) +
    (filters.mode ? 1 : 0) +
    (filters.vr ? 1 : 0) +
    (filters.q ? 1 : 0);

  return (
    <div className="stack">
      <PageHead
        eyebrow="Game library"
        title="Find your next game"
        description={`${total.toLocaleString()} games across PC, console, mobile and VR. Add games to your profile to get matched with players.`}
        actions={
          <Link to="/players" className="btn">
            <Users /> Find players
          </Link>
        }
      />

      <Card className="game-filters">
        <div className="search-row">
          <span className="search-icon">
            <Search />
          </span>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search games by name…"
            aria-label="Search games"
          />
          {search && (
            <button type="button" className="clear-btn" onClick={() => setSearch('')} aria-label="Clear search">
              <X />
            </button>
          )}
        </div>

        <div className="chip-row" role="tablist" aria-label="Game category">
          {CATEGORIES.map((c) => (
            <button
              key={c.value || 'all'}
              type="button"
              role="tab"
              aria-selected={filters.category === c.value}
              className={`chip ${filters.category === c.value ? 'active' : ''}`}
              onClick={() => setFilter('category', c.value)}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="filter-row">
          <Select value={filters.platform} onChange={(e) => setFilter('platform', e.target.value)} aria-label="Platform">
            <option value="">All platforms</option>
            {(facets.platforms || []).map((p) => (
              <option key={p} value={p}>
                {label(p)}
              </option>
            ))}
          </Select>
          <Select value={filters.genre} onChange={(e) => setFilter('genre', e.target.value)} aria-label="Genre">
            <option value="">All genres</option>
            {(facets.genres || []).map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </Select>
          <Select value={filters.mode} onChange={(e) => setFilter('mode', e.target.value)} aria-label="Mode">
            {MODES.map((m) => (
              <option key={m.value} value={m.value}>
                {m.label}
              </option>
            ))}
          </Select>
          <Select value={filters.sort} onChange={(e) => setFilter('sort', e.target.value)} aria-label="Sort">
            {SORTS.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </Select>
          <label className="toggle-inline">
            <input
              type="checkbox"
              checked={filters.vr === '1'}
              onChange={(e) => setFilter('vr', e.target.checked ? '1' : '')}
            />
            <span>VR only</span>
          </label>
          {activeFilters > 0 && (
            <Button size="sm" onClick={() => setParams(new URLSearchParams(), { replace: true })}>
              Reset
            </Button>
          )}
        </div>
      </Card>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : loading ? (
        <div className="game-grid">
          {Array.from({ length: 9 }).map((_, i) => (
            <Card key={i} className="game-card">
              <Skeleton height={44} width={44} />
              <Skeleton height={14} width="70%" />
              <Skeleton height={12} width="45%" />
            </Card>
          ))}
        </div>
      ) : games.length === 0 ? (
        <Empty icon={Gamepad2} title="No games match those filters">
          Try a different platform or clear your search.
        </Empty>
      ) : (
        <>
          <div className="game-grid">
            {games.map((game) => (
              <GameCard
                key={game.id || game.slug}
                game={game}
                owned={mine.has(game.slug)}
                favorite={favorite === game.slug}
                onToggle={onToggle}
                onOpen={openDetail}
              />
            ))}
          </div>
          {games.length < total && (
            <p className="muted center">
              Showing {games.length} of {total} games — narrow the filters to see more specific results.
            </p>
          )}
        </>
      )}

      {detail && (
        <Modal
          wide
          title={detail.game.name}
          subtitle={detail.game.genre}
          onClose={() => setDetail(null)}
          footer={
            <>
              <Button
                variant={mine.has(detail.game.slug) ? 'default' : 'primary'}
                icon={mine.has(detail.game.slug) ? Check : Plus}
                onClick={() => onToggle(detail.game)}
              >
                {mine.has(detail.game.slug) ? 'In your library' : 'Add to library'}
              </Button>
              <Link className="btn" to={`/players?game=${encodeURIComponent(detail.game.slug)}`}>
                <Users /> Find teammates
              </Link>
              <Link className="btn" to={`/communities?game=${encodeURIComponent(detail.game.slug)}`}>
                <Heart /> Communities
              </Link>
            </>
          }
        >
          <p>{detail.game.description}</p>
          <div className="detail-block">
            <h4>Platform availability</h4>
            <PlatformRow game={detail.game} />
            {detail.game.vrPlatforms?.length > 0 && (
              <p className="muted small">VR headsets: {detail.game.vrPlatforms.map(label).join(', ')}</p>
            )}
          </div>
          <div className="detail-block">
            <h4>Players here</h4>
            {detailLoading ? (
              <Skeleton height={40} />
            ) : detail.players.length === 0 ? (
              <p className="muted small">No SquadUp players have added this game yet. Be the first.</p>
            ) : (
              <div className="row wrap">
                {detail.players.slice(0, 8).map((p) => (
                  <Link key={p.id} to={`/u/${p.username}`} className="platform-pill">
                    @{p.username}
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="detail-block">
            <h4>Related communities</h4>
            {detailLoading ? (
              <Skeleton height={40} />
            ) : detail.communities.length === 0 ? (
              <p className="muted small">No communities for this game yet.</p>
            ) : (
              <div className="row wrap">
                {detail.communities.slice(0, 6).map((c) => (
                  <Link key={c.id} to={`/communities/${c.id}`} className="platform-pill">
                    {c.name}
                  </Link>
                ))}
              </div>
            )}
          </div>
        </Modal>
      )}
    </div>
  );
}

export default GameLibrary;
