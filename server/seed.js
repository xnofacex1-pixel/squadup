import { db, now, newId } from './db.js';
import { catalogRows } from './catalog.js';
import { hashPassword, generateTemporaryPassword } from './auth.js';

const DAY = 24 * 60 * 60 * 1000;
const MIN = 60 * 1000;

const GAMES = [
  {
    id: 'game-minecraft',
    slug: 'minecraft',
    name: 'Minecraft',
    genre: 'Sandbox / Survival',
    platforms: ['pc', 'playstation', 'xbox', 'switch', 'mobile'],
    accent: '#6ec24a',
    icon: 'MC',
    description:
      'Build, mine and explore procedurally generated worlds alone or with friends. SquadUp groups are great for survival realms, creative builds and modded servers.',
  },
  {
    id: 'game-fortnite',
    slug: 'fortnite',
    name: 'Fortnite',
    genre: 'Battle Royale',
    platforms: ['pc', 'playstation', 'xbox', 'switch', 'mobile'],
    accent: '#8b5cf6',
    icon: 'FN',
    description:
      'Drop in with a squad, build cover and fight to the final circle. Find teammates for builds, zero build, ranked and creative maps.',
  },
  {
    id: 'game-roblox',
    slug: 'roblox',
    name: 'Roblox',
    genre: 'User-generated / Sandbox',
    platforms: ['pc', 'xbox', 'mobile'],
    accent: '#e8453c',
    icon: 'RB',
    description:
      'Thousands of player-made experiences in one platform. Team up for obbies, tycoons, roleplay servers and competitive minigames.',
  },
  {
    id: 'game-valorant',
    slug: 'valorant',
    name: 'Valorant',
    genre: 'Tactical FPS',
    platforms: ['pc'],
    accent: '#ff4655',
    icon: 'VL',
    description:
      'Five-versus-five tactical shooter built around agent abilities and precise gunplay. Find ranked duos, full stacks and scrim partners.',
  },
  {
    id: 'game-cs2',
    slug: 'counter-strike-2',
    name: 'Counter-Strike 2',
    genre: 'Tactical FPS',
    platforms: ['pc'],
    accent: '#f5a623',
    icon: 'CS',
    description:
      'The long-running competitive shooter, rebuilt on Source 2. Search for Premier teammates, wingman partners and practice groups.',
  },
  {
    id: 'game-rocket-league',
    slug: 'rocket-league',
    name: 'Rocket League',
    genre: 'Sports / Arcade',
    platforms: ['pc', 'playstation', 'xbox', 'switch'],
    accent: '#2f8fff',
    icon: 'RL',
    description:
      'Rocket-powered car football with a famously high skill ceiling. Pair up for doubles, standard or casual chaos.',
  },
  {
    id: 'game-cod',
    slug: 'call-of-duty',
    name: 'Call of Duty',
    genre: 'FPS',
    platforms: ['pc', 'playstation', 'xbox'],
    accent: '#9aa4b2',
    icon: 'CD',
    description:
      'Fast-paced multiplayer and large-scale modes. Build squads for search and destroy, resurgence and objective playlists.',
  },
  {
    id: 'game-gta-v',
    slug: 'gta-v',
    name: 'Grand Theft Auto V',
    genre: 'Open World / Action',
    platforms: ['pc', 'playstation', 'xbox'],
    accent: '#f0b429',
    icon: 'GT',
    description:
      'Open-world crime sandbox with online heists, races and roleplay servers. Find crews for heists, car meets and RP scenes.',
  },
  {
    id: 'game-vrchat',
    slug: 'vrchat',
    name: 'VRChat',
    genre: 'Social / VR',
    platforms: ['pc', 'vr'],
    accent: '#00b8d4',
    icon: 'VR',
    description:
      'Social platform with player-created worlds and avatars. Meet communities for world hopping, events and hangout nights.',
  },
  {
    id: 'game-apex',
    slug: 'apex-legends',
    name: 'Apex Legends',
    genre: 'Battle Royale',
    platforms: ['pc', 'playstation', 'xbox', 'switch'],
    accent: '#da292a',
    icon: 'AX',
    description:
      'Hero-based battle royale built around movement and squad play. Find a third for ranked or a duo for casual drops.',
  },
  {
    id: 'game-overwatch-2',
    slug: 'overwatch-2',
    name: 'Overwatch 2',
    genre: 'Hero Shooter',
    platforms: ['pc', 'playstation', 'xbox', 'switch'],
    accent: '#f99e1a',
    icon: 'OW',
    description:
      'Five-versus-five hero shooter with role-based team play. Look for tanks, supports and full groups for competitive.',
  },
  {
    id: 'game-lol',
    slug: 'league-of-legends',
    name: 'League of Legends',
    genre: 'MOBA',
    platforms: ['pc'],
    accent: '#0ac8b9',
    icon: 'LoL',
    description:
      'Five-versus-five MOBA with deep strategy and champion mastery. Find duo partners, clash teams and flex queue groups.',
  },
];

const DEMO_PASSWORD = 'SquadUp123';

const DEMO_USERS = [
  {
    username: 'nova',
    displayName: 'Nova',
    bio: 'Valorant IGL. I call the strats, you hit the shots. Ranked grind most evenings, chill customs on weekends.',
    region: 'na-east',
    platform: 'pc',
    experience: 'advanced',
    games: ['valorant', 'cs2', 'apex-legends'],
    favorite: 'valorant',
    minutesAgo: 4,
    socials: { twitter: 'https://twitter.com/novaplays' },
    gamingIds: { riot: 'Nova#NA1', steam: 'nova_igl' },
  },
  {
    username: 'pixelpanda',
    displayName: 'Pixel Panda',
    bio: 'Minecraft builder — redstone contraptions, mega bases and a survival realm that has been running for three years.',
    region: 'eu-west',
    platform: 'pc',
    experience: 'intermediate',
    games: ['minecraft', 'roblox', 'vrchat'],
    favorite: 'minecraft',
    minutesAgo: 18,
    gamingIds: { minecraft: 'PixelPanda', steam: 'pixelpanda' },
  },
  {
    username: 'ghostbyte',
    displayName: 'GhostByte',
    bio: 'CS2 AWP enjoyer. Premier rating grinder, occasional tournament stand-in. Looking for a consistent five stack.',
    region: 'eu-east',
    platform: 'pc',
    experience: 'competitive',
    games: ['counter-strike-2', 'valorant', 'call-of-duty'],
    favorite: 'counter-strike-2',
    minutesAgo: 42,
    gamingIds: { steam: 'ghostbyte_awp' },
  },
  {
    username: 'lunarlily',
    displayName: 'Lunar Lily',
    bio: 'Rocket League Champ 2. Aerials are my love language. Doubles partner wanted, no tilt allowed.',
    region: 'na-west',
    platform: 'pc',
    experience: 'advanced',
    games: ['rocket-league', 'fortnite'],
    favorite: 'rocket-league',
    minutesAgo: 9,
    socials: { twitch: 'https://twitch.tv/lunarlily' },
    gamingIds: { epic: 'LunarLily', steam: 'lunarlily' },
  },
  {
    username: 'driftrunner',
    displayName: 'Drift Runner',
    bio: 'GTA V roleplay and racing crews. Night drives, car meets, the occasional heist when the squad is online.',
    region: 'oceania',
    platform: 'playstation',
    experience: 'intermediate',
    games: ['gta-v', 'call-of-duty', 'rocket-league'],
    favorite: 'gta-v',
    minutesAgo: 130,
    gamingIds: { psn: 'DriftRunner_AU' },
  },
  {
    username: 'vexvr',
    displayName: 'Vex',
    bio: 'VRChat world hopper and avatar tinkerer. I know every cozy world worth visiting.',
    region: 'apac',
    platform: 'vr',
    experience: 'veteran',
    games: ['vrchat', 'minecraft'],
    favorite: 'vrchat',
    minutesAgo: 26,
    gamingIds: { vrchat: 'VexVR' },
  },
  {
    username: 'ashfall',
    displayName: 'Ashfall',
    bio: 'Overwatch 2 support main. Kiriko and Ana. Positive vibes only, comms always on.',
    region: 'eu-west',
    platform: 'xbox',
    experience: 'intermediate',
    games: ['overwatch-2', 'valorant'],
    favorite: 'overwatch-2',
    minutesAgo: 61,
    gamingIds: { xbox: 'AshfallOW' },
  },
  {
    username: 'kryptokid',
    displayName: 'Krypto Kid',
    bio: 'Fortnite builds, clip farming, creative 1v1s. Always down to teach newer players.',
    region: 'na-east',
    platform: 'pc',
    experience: 'advanced',
    games: ['fortnite', 'minecraft', 'roblox'],
    favorite: 'fortnite',
    minutesAgo: 3,
    socials: { youtube: 'https://youtube.com/@kryptokid' },
    gamingIds: { epic: 'KryptoKid' },
  },
  {
    username: 'serene',
    displayName: 'Serene',
    bio: 'Jungle main, squad leader, patient coach. Flex queue and clash nights with people who actually communicate.',
    region: 'eu-east',
    platform: 'pc',
    experience: 'veteran',
    games: ['league-of-legends', 'valorant'],
    favorite: 'league-of-legends',
    minutesAgo: 240,
    gamingIds: { riot: 'Serene#EUW' },
  },
  {
    username: 'blaze',
    displayName: 'Blaze',
    bio: 'Apex Wraith main. Aggressive pushes, fast rotations, ranked to Masters every split.',
    region: 'na-west',
    platform: 'playstation',
    experience: 'competitive',
    games: ['apex-legends', 'call-of-duty'],
    favorite: 'apex-legends',
    minutesAgo: 15,
    gamingIds: { psn: 'BlazeApex', steam: 'blazeapex' },
  },
  {
    username: 'momo',
    displayName: 'Momo',
    bio: 'Roblox developer and obby enthusiast. I build small games and test them with friends.',
    region: 'apac',
    platform: 'mobile',
    experience: 'beginner',
    games: ['roblox', 'minecraft'],
    favorite: 'roblox',
    minutesAgo: 420,
    gamingIds: { roblox: 'MomoBuilds' },
  },
  {
    username: 'static',
    displayName: 'Static',
    bio: 'Call of Duty search and destroy. SnD fundamentals, map control, and a lot of patience.',
    region: 'na-east',
    platform: 'xbox',
    experience: 'advanced',
    games: ['call-of-duty', 'gta-v'],
    favorite: 'call-of-duty',
    minutesAgo: 55,
    gamingIds: { xbox: 'StaticSnD' },
  },
  {
    username: 'fable',
    displayName: 'Fable',
    bio: 'Story games by day, VRChat nights by weekend. Here for the cozy corners of the internet.',
    region: 'sa',
    platform: 'pc',
    experience: 'beginner',
    games: ['vrchat', 'minecraft', 'roblox'],
    favorite: 'vrchat',
    minutesAgo: 780,
    gamingIds: { steam: 'fableplays' },
  },
  {
    username: 'nyx',
    displayName: 'Nyx',
    bio: 'Rocket League and Valorant. Two very different games, one very average rank.',
    region: 'mena',
    platform: 'pc',
    experience: 'intermediate',
    games: ['rocket-league', 'valorant'],
    favorite: 'rocket-league',
    minutesAgo: 34,
    gamingIds: { epic: 'NyxRL', riot: 'Nyx#MENA' },
  },
];

const DEMO_SQUADS = [
  {
    name: 'Night Owls',
    slug: 'night-owls',
    description:
      'Late-night Valorant stack. Comms required, tilt optional. We run ranked most weeknights and scrim on Sundays.',
    game: 'valorant',
    region: 'na-east',
    max: 12,
    owner: 'nova',
    members: ['ghostbyte', 'nyx', 'ashfall', 'serene'],
    announcements: [
      'Scrim block moved to Sunday 8pm ET. Bring your VOD notes.',
      'Welcome to the squad — drop your main role in #squad-chat so we can build comps.',
    ],
  },
  {
    name: 'Block Party Builders',
    slug: 'block-party-builders',
    description:
      'A survival realm and creative build collective. Redstone, terraforming and community projects every season.',
    game: 'minecraft',
    region: 'eu-west',
    max: 20,
    owner: 'pixelpanda',
    members: ['momo', 'vexvr', 'fable', 'kryptokid'],
    announcements: ['Season 4 realm resets Friday. Back up your inventory before then.'],
  },
  {
    name: 'Rocket Rebels',
    slug: 'rocket-rebels',
    description: 'Doubles and standard grinders from Diamond to Grand Champ. Practice nights and replay reviews.',
    game: 'rocket-league',
    region: 'na-west',
    max: 8,
    owner: 'lunarlily',
    members: ['driftrunner', 'nyx'],
    announcements: ['Replay review night Thursday — post a close loss and we will break it down.'],
  },
  {
    name: 'CoD Coalition',
    slug: 'cod-coalition',
    description: 'Search and destroy focused squad. Map callouts, coordinated pushes, and zero mic toxicity.',
    game: 'call-of-duty',
    region: 'na-east',
    max: 10,
    owner: 'static',
    members: ['blaze', 'driftrunner', 'ghostbyte'],
    announcements: ['SnD practice lobby tonight at 9pm ET.'],
  },
];

const DEMO_COMMUNITIES = [
  {
    name: 'Minecraft Builders Guild',
    slug: 'minecraft-builders-guild',
    description:
      'A community for builders, redstone engineers and survival players. Share projects, find collaborators and join seasonal server events.',
    owner: 'pixelpanda',
    members: ['momo', 'vexvr', 'fable', 'kryptokid', 'nova'],
    rules:
      '1. Credit other people\'s builds and designs.\n2. No griefing or stealing on community servers.\n3. Keep self-promotion in the showcase channel.\n4. Be kind to new players.',
    channels: [
      { name: 'announcements', type: 'text', topic: 'Server news and events', pinned: true },
      { name: 'general', type: 'text', topic: 'Talk builds, seeds and survival plans' },
      { name: 'build-showcase', type: 'text', topic: 'Screenshots of your latest projects' },
      { name: 'looking-for-group', type: 'text', topic: 'Find players for your realm or server' },
      { name: 'Build Room', type: 'voice' },
      { name: 'Chill Lounge', type: 'voice' },
    ],
    messages: {
      general: [
        ['pixelpanda', 'Working on a nether hub with eight tunnels, one per biome. Will post screenshots later.'],
        ['momo', 'That sounds huge. Do you need help gathering quartz?'],
        ['pixelpanda', 'Always. Bring a silk touch pick and I will give you a shulker of supplies.'],
        ['vexvr', 'I can build the signage for each tunnel if you want a consistent look.'],
      ],
      'build-showcase': [
        ['fable', 'Finished a small lakeside cottage this week. First time using deepslate properly.'],
        ['kryptokid', 'That roof gradient is clean. What blocks did you use?'],
        ['fable', 'Deepslate tiles with polished blackstone on the edges.'],
      ],
      announcements: [
        ['pixelpanda', 'Season 4 community realm opens Friday. Rules and mod list are pinned in the channel.'],
      ],
    },
  },
  {
    name: 'Valorant Ranked Hub',
    slug: 'valorant-ranked-hub',
    description:
      'A focused community for ranked Valorant. Find duos, full stacks and coaching threads. Every rank welcome, comms encouraged.',
    owner: 'nova',
    members: ['ghostbyte', 'nyx', 'ashfall', 'serene', 'kryptokid'],
    rules:
      '1. No rank shaming.\n2. Use the LFG channel for stack requests.\n3. Post clips in the clips channel only.\n4. Zero tolerance for harassment.',
    channels: [
      { name: 'announcements', type: 'text', topic: 'Patch notes and community events', pinned: true },
      { name: 'ranked-lfg', type: 'text', topic: 'Find a duo or full stack' },
      { name: 'clips', type: 'text', topic: 'Your best plays' },
      { name: 'Queue Voice', type: 'voice' },
    ],
    messages: {
      'ranked-lfg': [
        ['ghostbyte', 'Diamond 2 controller player looking for a stack tonight, EU servers.'],
        ['ashfall', 'I can play support if you still need one. What time?'],
        ['ghostbyte', 'Around 8pm CET. I will post in the voice channel when I am on.'],
        ['serene', 'Count me in if you need an initiator.'],
      ],
      announcements: [
        ['nova', 'Community scrim night is Sunday. Sign up in ranked-lfg with your rank and role.'],
      ],
    },
  },
  {
    name: 'Chill Vibes Lounge',
    slug: 'chill-vibes-lounge',
    description:
      'A low-pressure hangout community for people who like games, music and quiet company. No ranking, no grind, just good company.',
    owner: 'fable',
    members: ['vexvr', 'momo', 'ashfall', 'serene', 'lunarlily'],
    rules:
      '1. Be respectful.\n2. No political arguments.\n3. Keep voice channels calm.\n4. Ask before sharing links.',
    channels: [
      { name: 'announcements', type: 'text', topic: 'Community nights and updates', pinned: true },
      { name: 'general', type: 'text', topic: 'Say hello' },
      { name: 'music', type: 'text', topic: 'Share what you are listening to' },
      { name: 'Lounge', type: 'voice' },
    ],
    messages: {
      general: [
        ['fable', 'Welcome to the lounge. Grab a beanbag and say hi.'],
        ['momo', 'Hi! Mostly playing Roblox but I like hanging out here while I build.'],
        ['vexvr', 'Anyone up for a VRChat world hop this weekend? I found a really calm world.'],
        ['lunarlily', 'I am in, as long as there is no rocket league ranked involved.'],
      ],
      music: [['serene', 'Lo-fi playlists while working — highly recommend for focus.']],
    },
  },
];

function ensureUserGames(userId, gameSlugs, favoriteSlug) {
  for (const slug of gameSlugs) {
    const game = db.prepare('SELECT id FROM games WHERE slug = ?').get(slug);
    if (!game) continue;
    db.prepare(
      'INSERT OR IGNORE INTO user_games (user_id, game_id, is_favorite, created_at) VALUES (?,?,?,?)'
    ).run(userId, game.id, slug === favoriteSlug ? 1 : 0, now());
  }
}

function makeFriends(a, b) {
  const [x, y] = [a, b].sort();
  db.prepare('INSERT OR IGNORE INTO friendships (id, user_a, user_b, created_at) VALUES (?,?,?,?)').run(
    `fr-${x}-${y}`,
    x,
    y,
    now() - Math.floor(Math.random() * 40) * DAY
  );
}

export function ensureGames() {
  const rows = catalogRows();
  const upsert = db.prepare(
    `INSERT INTO games (id, slug, name, description, genre, category, platforms, vr_platforms, modes, is_vr, accent, icon, sort)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(slug) DO UPDATE SET
       name = excluded.name, description = excluded.description, genre = excluded.genre,
       category = excluded.category, platforms = excluded.platforms,
       vr_platforms = excluded.vr_platforms, modes = excluded.modes, is_vr = excluded.is_vr,
       accent = excluded.accent, icon = excluded.icon, sort = excluded.sort`
  );
  db.transaction(() => {
    for (const game of rows) {
      upsert.run(
        game.id,
        game.slug,
        game.name,
        game.description,
        game.genre,
        game.category,
        game.platforms,
        game.vrPlatforms,
        game.modes,
        game.isVr,
        game.accent,
        game.icon,
        game.sort
      );
    }
  });
  return true;
}

export function ensureOwner() {
  const ownerEmail = (process.env.OWNER_EMAIL || 'owner@squadup.app').toLowerCase();
  const existingAdmin = db.prepare("SELECT * FROM users WHERE role = 'admin' AND deleted_at IS NULL").get();
  const byEmail = db.prepare('SELECT * FROM users WHERE email = ? COLLATE NOCASE').get(ownerEmail);

  if (byEmail) {
    if (byEmail.role !== 'admin' || !byEmail.onboarding_complete) {
      db.prepare("UPDATE users SET role = 'admin', state = 'active', onboarding_complete = 1 WHERE id = ?").run(byEmail.id);
    }
    if (!existingAdmin) console.log(`[bootstrap] existing account ${ownerEmail} promoted to owner/admin.`);
    return byEmail.id;
  }
  if (existingAdmin) return existingAdmin.id;

  const password = process.env.OWNER_PASSWORD || generateTemporaryPassword();
  const id = newId();
  let username = 'squadowner';
  if (db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get(username)) username = `owner${Math.floor(Math.random() * 900 + 100)}`;
  db.prepare(
    `INSERT INTO users (id, email, password_hash, username, display_name, bio, region, experience, platform,
      role, state, onboarding_complete, email_verified, profile_visibility, friend_policy, message_policy,
      show_online, show_games, show_region, show_socials, socials, gaming_ids, theme, accent, reduced_motion,
      font_scale, last_seen, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,'admin','active',1,1,'public','everyone','everyone',1,1,1,1,NULL,NULL,'dark','cyan',0,1,?,?)`
  ).run(
    id,
    ownerEmail,
    hashPassword(password),
    username,
    'SquadUp Owner',
    'Platform owner account. Handles moderation, reports and community health.',
    'na-east',
    'veteran',
    'pc',
    now(),
    now()
  );
  db.prepare('INSERT INTO user_settings (user_id) VALUES (?)').run(id);
  ensureUserGames(id, ['valorant', 'minecraft', 'rocket-league'], 'valorant');
  if (!process.env.OWNER_PASSWORD) {
    console.log('──────────────────────────────────────────────────────────────');
    console.log('[bootstrap] Owner account created (set OWNER_EMAIL / OWNER_PASSWORD to control this):');
    console.log(`[bootstrap]   email:    ${ownerEmail}`);
    console.log(`[bootstrap]   password: ${password}`);
    console.log('[bootstrap] Change this password after signing in.');
    console.log('──────────────────────────────────────────────────────────────');
  } else {
    console.log(`[bootstrap] Owner account ready for ${ownerEmail}.`);
  }
  return id;
}

function seedDemoUsers(ownerId) {
  const marker = db.prepare('SELECT 1 FROM users WHERE username = ? COLLATE NOCASE').get('nova');
  if (marker) return false;
  const passwordHash = hashPassword(DEMO_PASSWORD);
  const ids = {};

  for (const user of DEMO_USERS) {
    const id = newId();
    ids[user.username] = id;
    db.prepare(
      `INSERT INTO users (id, email, password_hash, username, display_name, bio, region, experience, platform,
        role, state, onboarding_complete, email_verified, profile_visibility, friend_policy, message_policy,
        show_online, show_games, show_region, show_socials, socials, gaming_ids, theme, accent, reduced_motion,
        font_scale, last_seen, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,'user','active',1,1,'public','everyone','everyone',1,1,1,1,?,?, 'dark','cyan',0,1,?,?)`
    ).run(
      id,
      `${user.username}@example.com`,
      passwordHash,
      user.username,
      user.displayName,
      user.bio,
      user.region,
      user.experience,
      user.platform,
      JSON.stringify(user.socials || {}),
      JSON.stringify(user.gamingIds || {}),
      now() - user.minutesAgo * MIN,
      now() - (60 + Math.floor(Math.random() * 300)) * DAY
    );
    db.prepare('INSERT INTO user_settings (user_id) VALUES (?)').run(id);
    ensureUserGames(id, user.games, user.favorite);
  }

  // Friendships among demo players so profiles, counts and activity look natural.
  const pairs = [
    ['nova', 'ghostbyte'],
    ['nova', 'serene'],
    ['nova', 'nyx'],
    ['nova', 'kryptokid'],
    ['pixelpanda', 'momo'],
    ['pixelpanda', 'vexvr'],
    ['pixelpanda', 'fable'],
    ['lunarlily', 'nyx'],
    ['lunarlily', 'driftrunner'],
    ['ghostbyte', 'static'],
    ['ashfall', 'serene'],
    ['blaze', 'static'],
    ['fable', 'vexvr'],
    ['momo', 'kryptokid'],
    ['driftrunner', 'static'],
    ['ashfall', 'lunarlily'],
  ];
  pairs.forEach(([a, b]) => makeFriends(ids[a], ids[b]));

  // A pending friend request between demo players, visible from both profiles.
  db.prepare(
    "INSERT INTO friend_requests (id, from_id, to_id, status, message, created_at) VALUES (?,?,?,'pending',?,?)"
  ).run(newId(), ids.blaze, ids.nova, 'Hey, saw your Valorant clips. Looking for a fifth?', now() - 2 * DAY);

  for (const squad of DEMO_SQUADS) {
    const game = db.prepare('SELECT id FROM games WHERE slug = ?').get(squad.game);
    const id = newId();
    db.prepare(
      `INSERT INTO squads (id, name, slug, description, game_id, region, max_members, visibility, owner_id, created_at)
       VALUES (?,?,?,?,?,?,?,'public',?,?)`
    ).run(id, squad.name, squad.slug, squad.description, game?.id || null, squad.region, squad.max, ids[squad.owner], now() - 20 * DAY);
    db.prepare('INSERT INTO squad_members (squad_id, user_id, role, joined_at) VALUES (?,?,?,?)').run(
      id,
      ids[squad.owner],
      'owner',
      now() - 20 * DAY
    );
    for (const member of squad.members) {
      if (!ids[member]) return;
      const role = member === squad.members[0] ? 'moderator' : 'member';
      db.prepare('INSERT OR IGNORE INTO squad_members (squad_id, user_id, role, joined_at) VALUES (?,?,?,?)').run(
        id,
        ids[member],
        role,
        now() - Math.floor(Math.random() * 15) * DAY
      );
    }
    squad.announcements.forEach((body, index) => {
      db.prepare('INSERT INTO squad_announcements (id, squad_id, author_id, body, created_at) VALUES (?,?,?,?,?)').run(
        newId(),
        id,
        ids[squad.owner],
        body,
        now() - (index + 1) * DAY
      );
    });
  }

  for (const community of DEMO_COMMUNITIES) {
    const id = newId();
    db.prepare(
      `INSERT INTO communities (id, name, slug, description, rules, visibility, owner_id, created_at)
       VALUES (?,?,?,?,?,'public',?,?)`
    ).run(id, community.name, community.slug, community.description, community.rules, ids[community.owner], now() - 40 * DAY);
    db.prepare('INSERT INTO community_members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)').run(
      id,
      ids[community.owner],
      'owner',
      now() - 40 * DAY
    );
    community.members.forEach((member, index) => {
      if (!ids[member]) return;
      const role = index === 0 ? 'administrator' : index === 1 ? 'moderator' : 'member';
      db.prepare('INSERT OR IGNORE INTO community_members (community_id, user_id, role, joined_at) VALUES (?,?,?,?)').run(
        id,
        ids[member],
        role,
        now() - Math.floor(Math.random() * 30) * DAY
      );
    });
    community.channels.forEach((channel, index) => {
      const channelId = newId();
      db.prepare(
        'INSERT INTO community_channels (id, community_id, name, type, topic, position, created_at) VALUES (?,?,?,?,?,?,?)'
      ).run(channelId, id, channel.name, channel.type, channel.topic || null, index, now() - 40 * DAY);
      const msgs = community.messages[channel.name];
      if (msgs) {
        msgs.forEach(([author, body], msgIndex) => {
          db.prepare(
            'INSERT INTO channel_messages (id, channel_id, sender_id, body, attachment_url, pinned, deleted, created_at) VALUES (?,?,?,?,NULL,?,0,?)'
          ).run(
            newId(),
            channelId,
            ids[author] || ids[community.owner],
            body,
            channel.pinned && msgIndex === 0 ? 1 : 0,
            now() - (msgs.length - msgIndex) * 40 * MIN
          );
        });
      }
    });
  }

  // One direct conversation and one group conversation between demo players.
  const dmId = newId();
  db.prepare(
    "INSERT INTO conversations (id, type, name, icon_url, created_by, created_at, last_message_at) VALUES (?,?,NULL,NULL,?,?,?)"
  ).run(dmId, 'dm', ids.nova, now() - 3 * DAY, now() - 30 * MIN);
  [ids.nova, ids.ghostbyte].forEach((userId) =>
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id, last_read_at, joined_at) VALUES (?,?,?,?)').run(
      dmId,
      userId,
      now() - 60 * MIN,
      now() - 3 * DAY
    )
  );
  [
    ['ghostbyte', 'That last round was rough. We need to hold mid earlier.'],
    ['nova', 'Agreed. I will call the rotate next time instead of overcommitting.'],
    ['ghostbyte', 'Want to run it back tonight with Nyx?'],
    ['nova', 'Yes — 8pm, same stack. I will send the invite.'],
  ].forEach(([author, body], index) => {
    db.prepare(
      'INSERT INTO messages (id, conversation_id, sender_id, body, attachment_url, deleted, created_at) VALUES (?,?,?,?,NULL,0,?)'
    ).run(newId(), dmId, ids[author], body, now() - (4 - index) * 25 * MIN);
  });

  const groupId = newId();
  db.prepare(
    "INSERT INTO conversations (id, type, name, icon_url, created_by, created_at, last_message_at) VALUES (?,?,?,NULL,?,?,?)"
  ).run(groupId, 'group', 'Ranked Grind', ids.nova, now() - 6 * DAY, now() - 2 * 60 * MIN);
  [ids.nova, ids.ghostbyte, ids.nyx, ids.serene].forEach((userId) =>
    db.prepare('INSERT INTO conversation_members (conversation_id, user_id, last_read_at, joined_at) VALUES (?,?,?,?)').run(
      groupId,
      userId,
      now() - 3 * 60 * MIN,
      now() - 6 * DAY
    )
  );
  [
    ['nova', 'Ranked Grind group is live. Post your available nights.'],
    ['serene', 'Tuesday and Thursday after 7pm CET work for me.'],
    ['nyx', 'Weekends mostly. I can flex on Fridays.'],
    ['ghostbyte', 'Thursday it is. I will warm up an hour before.'],
  ].forEach(([author, body], index) => {
    db.prepare(
      'INSERT INTO messages (id, conversation_id, sender_id, body, attachment_url, deleted, created_at) VALUES (?,?,?,?,NULL,0,?)'
    ).run(newId(), groupId, ids[author], body, now() - (4 - index) * 60 * MIN);
  });

  // Sample moderation queue so the admin panel has real, reviewable reports.
  db.prepare(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, target_user_id, category, explanation, snapshot, status, created_at)
     VALUES (?,?,'profile',?,?,?,?,?, 'pending', ?)`
  ).run(
    newId(),
    ids.momo,
    ids.static,
    ids.static,
    'harassment',
    'This player kept insulting our team in voice chat after we lost a match.',
    JSON.stringify({ username: 'static', displayName: 'Static' }),
    now() - 8 * 60 * MIN
  );
  db.prepare(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, target_user_id, category, explanation, snapshot, status, created_at)
     VALUES (?,?,'message',?,?,?,?,?, 'pending', ?)`
  ).run(
    newId(),
    ids.fable,
    dmId,
    ids.ghostbyte,
    'spam',
    'Repeatedly pasted the same discord invite link in DMs.',
    JSON.stringify({ preview: 'join my server for free skins' }),
    now() - 2 * DAY
  );
  db.prepare(
    `INSERT INTO reports (id, reporter_id, target_type, target_id, target_user_id, category, explanation, snapshot, status, internal_notes, created_at, resolved_by, resolved_at)
     VALUES (?,?,'profile',?,?,?,?,?, 'resolved', ?, ?, ?, ?)`
  ).run(
    newId(),
    ids.serene,
    ids.blaze,
    ids.blaze,
    'other',
    'Suspected smurf account.',
    JSON.stringify({ username: 'blaze' }),
    'Reviewed match history with the reporter. No evidence of smurfing.',
    now() - 6 * DAY,
    ownerId,
    now() - 5 * DAY
  );

  return ids;
}

export function seedDatabase() {
  const seededGames = ensureGames();
  const ownerId = ensureOwner();
  let demoIds = null;
  if (process.env.SEED_DEMO === 'true') {
    demoIds = seedDemoUsers(ownerId);
  }
  if (seededGames) console.log('[seed] game catalog ready');
  return { ownerId, demoIds };
}

if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const { initDb } = await import('./db.js');
  await initDb();
  const result = seedDatabase();
  console.log('[seed] done', result.demoIds ? 'with demo content' : '(demo content already present)');
}
