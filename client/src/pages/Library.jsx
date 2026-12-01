import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, Gamepad2, Search, Star, Users } from 'lucide-react';
import { errorMessage, usersApi } from '../api.js';
import { useApp } from '../state.jsx';
import { gameColor } from '../format.js';
import { Badge, Button, Card, Empty, ErrorState, Input, Loading, PageHead, useToast } from '../ui.jsx';

export function GameLibrary() {
  const { games: catalog, refresh } = useApp();
  const toast = useToast();
  const navigate = useNavigate();
  const [mine, setMine] = useState(null);
  const [favorite, setFavorite] = useState(null);
  const [error, setError] = useState(null);
  const [query, setQuery] = useState('');
  const [genre, setGenre] = useState('all');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      setError(null);
      const res = await usersApi.settings();
      const owned = (res.profile?.games || []).map((game) => game.slug);
      setMine(owned);
      setFavorite((res.profile?.games || []).find((game) => game.favorite)?.slug || null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load your game library.'));
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const genres = useMemo(() => {
    const set = new Set(catalog.map((game) => game.genre).filter(Boolean));
    return ['all', ...[...set].sort()];
  }, [catalog]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return catalog.filter((game) => {
      if (genre !== 'all' && game.genre !== genre) return false;
      if (!needle) return true;
      return (
        game.name.toLowerCase().includes(needle) ||
        (game.genre || '').toLowerCase().includes(needle) ||
        (game.description || '').toLowerCase().includes(needle)
      );
    });
  }, [catalog, query, genre]);

  const persist = async (slugs, nextFavorite) => {
    setSaving(true);
    const previous = mine;
    const previousFavorite = favorite;
    setMine(slugs);
    setFavorite(nextFavorite);
    try {
      await usersApi.setGames({ games: slugs, favoriteGame: nextFavorite });
      await refresh();
      toast.success('Game library saved.');
    } catch (err) {
      setMine(previous);
      setFavorite(previousFavorite);
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const toggleGame = (slug) => {
    if (!mine) return;
    const owned = mine.includes(slug);
    const next = owned ? mine.filter((value) => value !== slug) : [...mine, slug];
    let nextFavorite = favorite;
    if (owned && favorite === slug) nextFavorite = next[0] || null;
    if (!owned && !nextFavorite) nextFavorite = slug;
    persist(next, nextFavorite);
  };

  const setMainGame = (slug) => {
    if (!mine) return;
    const next = mine.includes(slug) ? mine : [...mine, slug];
    persist(next, favorite === slug ? null : slug);
  };

  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!mine) return <Loading label="Loading the game library…" />;

  return (
    <div className="page">
      <PageHead
        eyebrow="Games"
        title="Game library"
        description="Add the games you play and pick the one you main. Players who share your games show up in Find Players."
        actions={
          <Button variant="outline" icon={Users} onClick={() => navigate('/players')}>
            Find players
          </Button>
        }
      />

      <Card>
        <div className="row row-between wrap" style={{ gap: 12 }}>
          <div className="search-wrap grow">
            <Search size={18} />
            <Input
              placeholder="Search games by name, genre or description"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label="Search games"
            />
          </div>
          <div className="chips">
            {genres.map((value) => (
              <button
                key={value}
                type="button"
                className={`chip ${genre === value ? 'active' : ''}`}
                onClick={() => setGenre(value)}
              >
                {value === 'all' ? 'All genres' : value}
              </button>
            ))}
          </div>
        </div>
        <div className="hint">
          {mine.length} game{mine.length === 1 ? '' : 's'} on your profile
          {favorite ? ` · main game set` : ' · pick a main game to stand out'}
          {saving && ' · saving…'}
        </div>
      </Card>

      {visible.length === 0 ? (
        <Empty icon={Gamepad2} title="No games match your search" action={<Button onClick={() => { setQuery(''); setGenre('all'); }}>Clear search</Button>}>
          Try a different name or genre.
        </Empty>
      ) : (
        <div className="grid grid-3">
          {visible.map((game) => {
            const owned = mine.includes(game.slug);
            const isFavorite = favorite === game.slug;
            const accent = gameColor(game.slug, game.accent);
            return (
              <Card key={game.id || game.slug} className={`game-card ${owned ? 'owned' : ''}`}>
                <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}>
                  <div
                    className="game-art"
                    style={{ background: `linear-gradient(135deg, ${accent}, ${accent}22)` }}
                    aria-hidden="true"
                  >
                    {game.name.slice(0, 1)}
                  </div>
                  <div className="grow">
                    <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
                      <strong>{game.name}</strong>
                      {isFavorite && <Badge tone="badge-brand" icon={Star}>Main</Badge>}
                      {owned && !isFavorite && <Badge tone="badge-ok" icon={Check}>In library</Badge>}
                    </div>
                    {game.genre && <div className="tiny dim">{game.genre}</div>}
                  </div>
                </div>

                <p className="muted clamp-3" style={{ minHeight: 48 }}>
                  {game.description || 'No description available for this game yet.'}
                </p>

                {Array.isArray(game.platforms) && game.platforms.length > 0 && (
                  <div className="chips">
                    {game.platforms.map((platform) => (
                      <span key={platform} className="chip static">
                        {platform}
                      </span>
                    ))}
                  </div>
                )}

                <div className="row row-between" style={{ marginTop: 'auto' }}>
                  <Button
                    size="sm"
                    variant={owned ? 'outline' : 'primary'}
                    icon={owned ? Check : Gamepad2}
                    onClick={() => toggleGame(game.slug)}
                    disabled={saving}
                  >
                    {owned ? 'Remove' : 'Add to profile'}
                  </Button>
                  <div className="row" style={{ gap: 6 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={Star}
                      onClick={() => setMainGame(game.slug)}
                      disabled={saving}
                      aria-label={`Set ${game.name} as main game`}
                    />
                    <Link to={`/players?game=${game.slug}`} className="btn btn-sm btn-ghost">
                      Find players
                    </Link>
                  </div>
                </div>

                <Link to={`/communities?game=${game.slug}`} className="link-btn tiny">
                  Related communities
                </Link>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
