import express from 'express';
import { db } from '../db.js';
import { fail, pageParams, paged, parseJson } from '../lib.js';
import { userCard } from '../query.js';
import { requireActive } from '../auth.js';

const router = express.Router();
router.use(requireActive);

/**
 * Searchable game catalog.
 *
 * One scalable endpoint serves every game, instead of a page per title. Rows
 * come from the seeded catalog (server/catalog.js) and platform availability is
 * per game, so a console-only title never claims to run on PC.
 */

function gameDTO(row, viewerId = null) {
  const players = db
    .prepare('SELECT COUNT(*) AS c FROM user_games WHERE game_id = ?')
    .get(row.id).c;
  const mine = viewerId
    ? db.prepare('SELECT * FROM user_games WHERE user_id = ? AND game_id = ?').get(viewerId, row.id)
    : null;
  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    description: row.description,
    genre: row.genre,
    category: row.category || 'pc',
    platforms: parseJson(row.platforms, []),
    vrPlatforms: parseJson(row.vr_platforms, []),
    modes: parseJson(row.modes, []),
    isVr: !!row.is_vr,
    accent: row.accent,
    icon: row.icon,
    playerCount: players,
    inLibrary: !!mine,
    favorite: !!(mine && mine.is_favorite),
  };
}

const contains = (column, value) => `${column} LIKE '%' || ? || '%'`;

router.get('/', (req, res) => {
  const { page, limit, offset } = pageParams(req, { limit: 24, max: 100 });
  const q = String(req.query.q || '').trim();
  const platform = String(req.query.platform || '').trim();
  const genre = String(req.query.genre || '').trim();
  const category = String(req.query.category || '').trim();
  const mode = String(req.query.mode || '').trim();
  const vr = String(req.query.vr || '').trim();

  const where = [];
  const params = [];
  if (q) {
    where.push('(g.name LIKE ? OR g.genre LIKE ? OR g.description LIKE ?)');
    params.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
  if (platform) {
    where.push(contains('g.platforms', '"' + platform.replace(/"/g, '') + '"'));
    params.push('');
  }
  if (genre) {
    where.push('g.genre LIKE ?');
    params.push(`%${genre}%`);
  }
  if (category) {
    where.push('g.category = ?');
    params.push(category);
  }
  if (mode) {
    where.push(contains('g.modes', mode));
    params.push('');
  }
  if (vr === 'only') where.push('g.is_vr = 1');
  if (vr === 'exclude') where.push('g.is_vr = 0');

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sort = String(req.query.sort || 'name');
  const orderBy =
    sort === 'popular'
      ? '(SELECT COUNT(*) FROM user_games ug WHERE ug.game_id = g.id) DESC, g.name ASC'
      : 'g.name ASC';

  const total = db.prepare(`SELECT COUNT(*) AS c FROM games g ${whereSql}`).get(...params).c;
  const rows = db
    .prepare(`SELECT g.* FROM games g ${whereSql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset);

  const genres = db
    .prepare('SELECT DISTINCT genre FROM games WHERE genre IS NOT NULL ORDER BY genre ASC')
    .all()
    .map((r) => r.genre)
    .filter(Boolean);

  res.json({
    ...paged(rows.map((row) => gameDTO(row, req.user.id)), total, page, limit),
    facets: { genres },
  });
});

/** Games the viewer has added, with their favourite flag. */
router.get('/mine', (req, res) => {
  const rows = db
    .prepare(
      `SELECT g.* FROM games g JOIN user_games ug ON ug.game_id = g.id
       WHERE ug.user_id = ? ORDER BY ug.is_favorite DESC, g.name ASC`
    )
    .all(req.user.id);
  res.json({ games: rows.map((row) => gameDTO(row, req.user.id)) });
});

router.get('/:slug', (req, res) => {
  const row = db.prepare('SELECT * FROM games WHERE slug = ?').get(req.params.slug);
  if (!row) fail(404, 'Game not found.');
  const game = gameDTO(row, req.user.id);

  const playerIds = db
    .prepare('SELECT user_id FROM user_games WHERE game_id = ? ORDER BY rowid DESC LIMIT 12')
    .all(row.id)
    .map((r) => r.user_id);
  const players = playerIds
    .map((id) => db.prepare("SELECT * FROM users WHERE id = ? AND state = 'active'").get(id))
    .filter(Boolean)
    .map((u) => userCard(u, req.user.id));

  let communities = [];
  try {
    const cols = db.prepare('PRAGMA table_info(communities)').all().map((c) => c.name);
    if (cols.includes('game_id')) {
      communities = db
        .prepare('SELECT id, name, slug, icon_url, description, member_count FROM communities WHERE game_id = ? LIMIT 6')
        .all(row.id);
    }
  } catch {
    communities = [];
  }

  res.json({ game, players, communities });
});

export default router;
