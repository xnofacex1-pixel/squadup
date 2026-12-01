import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Filter, RotateCcw, Search, SlidersHorizontal, Users } from 'lucide-react';
import { errorMessage, usersApi } from '../api.js';
import { useApp } from '../state.jsx';
import { PlayerCard } from '../components.jsx';
import {
  Button,
  Card,
  Empty,
  ErrorState,
  Input,
  Loading,
  PageHead,
  Select,
  Skeleton,
} from '../ui.jsx';

const SORTS = [
  { value: 'active', label: 'Recently active' },
  { value: 'online', label: 'Online first' },
  { value: 'new', label: 'New members' },
  { value: 'name', label: 'Username A–Z' },
];

const PAGE_SIZE = 12;

export function FindPlayers() {
  const { games, platforms, regions, experienceLevels, meta, setPresence } = useApp();
  const [params, setParams] = useSearchParams();
  const [filters, setFilters] = useState({
    q: params.get('q') || '',
    game: params.get('game') || '',
    platform: params.get('platform') || '',
    vrHeadset: params.get('vrHeadset') || '',
    language: params.get('language') || '',
    playStyle: params.get('playStyle') || '',
    region: params.get('region') || '',
    experience: params.get('experience') || '',
    status: params.get('status') || '',
    sort: params.get('sort') || 'active',
  });
  const [query, setQuery] = useState(filters.q);
  const [page, setPage] = useState(1);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const setFilter = (key, value) => {
    setFilters((prev) => ({ ...prev, [key]: value }));
    setPage(1);
  };

  /* keep the URL in sync so filters survive a refresh and can be shared */
  useEffect(() => {
    const next = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (!value) continue;
      if (key === 'sort' && value === 'active') continue;
      next.set(key, value);
    }
    setParams(next, { replace: true });
  }, [filters, setParams]);

  /* debounce the free-text search */
  useEffect(() => {
    const timer = setTimeout(() => {
      if (query !== filters.q) setFilter('q', query);
    }, 300);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setError(null);
      const res = await usersApi.search({ ...filters, page, limit: PAGE_SIZE });
      setResult(res);
      setPresence(res.items || []);
    } catch (err) {
      setError(errorMessage(err, 'Could not search players.'));
    } finally {
      setLoading(false);
    }
  }, [filters, page, setPresence]);

  useEffect(() => {
    load();
  }, [load]);

  const totalPages = useMemo(() => {
    if (!result) return 1;
    return Math.max(1, Math.ceil((result.total || 0) / (result.limit || PAGE_SIZE)));
  }, [result]);

  const activeCount = useMemo(
    () => Object.entries(filters).filter(([key, value]) => key !== 'sort' && value).length,
    [filters]
  );

  const reset = () => {
    setQuery('');
    setFilters({
      q: '',
      game: '',
      platform: '',
      vrHeadset: '',
      language: '',
      playStyle: '',
      region: '',
      experience: '',
      status: '',
      sort: 'active',
    });
    setPage(1);
  };

  return (
    <div className="page">
      <PageHead
        eyebrow="Discovery"
        title="Find players"
        description="Filter by game, platform, region and experience level. Results come straight from player profiles."
        actions={
          <Button variant="ghost" icon={RotateCcw} onClick={reset}>
            Reset filters
          </Button>
        }
      />

      <Card>
        <div className="search-wrap">
          <Search size={18} />
          <Input
            placeholder="Search by username or display name"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label="Search players"
          />
        </div>

        <div className="filter-bar">
          <label className="field">
            <span>Game</span>
            <Select value={filters.game} onChange={(event) => setFilter('game', event.target.value)}>
              <option value="">Any game</option>
              {games.map((game) => (
                <option key={game.slug} value={game.slug}>
                  {game.name}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Platform</span>
            <Select value={filters.platform} onChange={(event) => setFilter('platform', event.target.value)}>
              <option value="">Any platform</option>
              {platforms.map((platform) => (
                <option key={platform.value} value={platform.value}>
                  {platform.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Region</span>
            <Select value={filters.region} onChange={(event) => setFilter('region', event.target.value)}>
              <option value="">Any region</option>
              {regions.map((region) => (
                <option key={region.value} value={region.value}>
                  {region.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Experience</span>
            <Select value={filters.experience} onChange={(event) => setFilter('experience', event.target.value)}>
              <option value="">Any level</option>
              {experienceLevels.map((level) => (
                <option key={level.value} value={level.value}>
                  {level.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>VR headset</span>
            <Select value={filters.vrHeadset} onChange={(event) => setFilter('vrHeadset', event.target.value)}>
              <option value="">Any headset</option>
              {(meta.vrHeadsets || []).map((headset) => (
                <option key={headset.value} value={headset.value}>
                  {headset.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Language</span>
            <Select value={filters.language} onChange={(event) => setFilter('language', event.target.value)}>
              <option value="">Any language</option>
              {(meta.languages || []).map((language) => (
                <option key={language.value} value={language.value}>
                  {language.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Play style</span>
            <Select value={filters.playStyle} onChange={(event) => setFilter('playStyle', event.target.value)}>
              <option value="">Any style</option>
              {(meta.playStyles || []).map((style) => (
                <option key={style.value} value={style.value}>
                  {style.label}
                </option>
              ))}
            </Select>
          </label>
          <label className="field">
            <span>Status</span>
            <Select value={filters.status} onChange={(event) => setFilter('status', event.target.value)}>
              <option value="">Any status</option>
              <option value="online">Online now</option>
            </Select>
          </label>
          <label className="field">
            <span>Sort</span>
            <Select value={filters.sort} onChange={(event) => setFilter('sort', event.target.value)}>
              {SORTS.map((sort) => (
                <option key={sort.value} value={sort.value}>
                  {sort.label}
                </option>
              ))}
            </Select>
          </label>
        </div>
        <div className="hint">
          <SlidersHorizontal size={12} /> {activeCount} filter{activeCount === 1 ? '' : 's'} active
        </div>
      </Card>

      {error ? (
        <ErrorState message={error} onRetry={load} />
      ) : loading && !result ? (
        <div className="grid grid-3">
          {Array.from({ length: 6 }).map((_, index) => (
            <Card key={index}>
              <Skeleton height={18} width="60%" />
              <Skeleton height={12} width="40%" />
              <Skeleton height={12} width="80%" />
            </Card>
          ))}
        </div>
      ) : !result || result.items.length === 0 ? (
        <Empty icon={Users} title="No players match those filters" action={<Button onClick={reset}>Clear filters</Button>}>
          Try removing a filter or searching a different game.
        </Empty>
      ) : (
        <>
          <div className="row row-between">
            <span className="hint">
              <Filter size={12} /> {result.total} player{result.total === 1 ? '' : 's'} found
            </span>
            {loading && <Loading label="Updating…" />}
          </div>

          <div className="grid grid-3">
            {result.items.map((player) => (
              <PlayerCard key={player.id} player={player} onChanged={load} />
            ))}
          </div>

          {totalPages > 1 && (
            <div className="row" style={{ justifyContent: 'center', gap: 10 }}>
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>
                Previous
              </Button>
              <span className="hint">
                Page {page} of {totalPages}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
              >
                Next
              </Button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
