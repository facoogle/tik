'use strict';

const path = require('path');
const fs = require('fs');

// Load local .env (no extra dependency)
(function loadEnvFile() {
  try {
    const envPath = path.join(__dirname, '.env');
    if (!fs.existsSync(envPath)) return;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i].trim();
      if (!line || line.startsWith('#')) continue;
      const eq = line.indexOf('=');
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim();
      let val = line.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      if (process.env[key] == null || process.env[key] === '') {
        process.env[key] = val;
      }
    }
  } catch (_) {}
})();

// Accept common typos / old names from .env
if (!process.env.TIKTOK_USERNAME) {
  process.env.TIKTOK_USERNAME =
    process.env.TIK_TOK_USERNAME ||
    process.env.TIKTOK_USER ||
    process.env.TIKTOK_LIVE_TOKEN ||
    '';
}

const TIKTOK_USERNAME = String(process.env.TIKTOK_USERNAME || '')
  .trim()
  .replace(/^@/, '');
const TIKTOK_ROOM_ID = (process.env.TIKTOK_ROOM_ID || '').trim();
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || 'admindev';

const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const { TikTokLiveConnection, WebcastEvent, ControlEvent } = require('tiktok-live-connector');
const WebSocket = require('ws');

const PORT = process.env.PORT || 3000;
const TIKTOK_SIGN_API_KEY = (
  process.env.TIKTOK_SIGN_API_KEY ||
  process.env.EULER_API_KEY ||
  process.env.SIGN_API_KEY ||
  ''
).trim();

const DAMAGE_PER_DIAMOND = 1;
// Aprox. lo que suele cobrar el creador por diamante (TikTok se queda ~50%).
// Ajustable por .env: CREATOR_USD_PER_DIAMOND=0.005
const CREATOR_USD_PER_DIAMOND = Math.max(
  0.0001,
  Number(process.env.CREATOR_USD_PER_DIAMOND) || 0.005
);
const POWER_FILL_PER_LIKE = 0.08;
const POWER_FILL_SMALL_GIFT = 4;
const POWER_THRESHOLD = 100;
const POWER_DURATION_MS = 60_000;
const MATCH_DURATION_MS = 5 * 60_000;
const POST_GAME_WAIT_MS = 7_000;
const GIFT_MIN_INTERVAL_MS = 120;
const LIKE_BATCH_MS = 40;
const MAX_LIKES_PER_BATCH = 400;
const GIFT_BATCH_MS = 500;

const BONUS_POOL_RATE = 0.01;
const CRIT_CHANCE = 0.05;
const COMBO_CHAIN_THRESHOLD = 5;
const COMBO_DAMAGE_BONUS = 1.2;
const SUDDEN_DEATH_DAMAGE_MULT = 5;
const VIP_SESSION_DIAMONDS = 4000;
const VIP_FOLLOWER_MIN = 50000;
const AUTO_JOIN_SOLDIER_ENABLED = false;
const RESPAWN_LIKES_NEEDED = 100;
const MAX_LIVE_SOLDIERS_HINT = 8;
const TOWER_MAX_HP = 14000;
const HEAL_ON_LIKE_RESPAWN = 1100;
const HEAL_ON_CHAT_RESPAWN = 850;
const HEAL_ON_GIFT_SPAWN = 520;
const HEAL_ON_AUTO_JOIN = 380;

const KILL_FEED_MIN_DAMAGE = 1200;
const KILL_FEED_MIN_MULT = 25;
const MAX_SOLDIER_EMITS_PER_SEC = 3;
const MAX_JOIN_EFFECTS_PER_SEC = 1;

const LEADERBOARD_FILE = path.join(__dirname, 'data', 'leaderboard.json');

const awaitingRespawn = new Map();
const userLikeBank = new Map();

let gameState = {
  red: { hp: TOWER_MAX_HP, maxHp: TOWER_MAX_HP, captain: null },
  blue: { hp: TOWER_MAX_HP, maxHp: TOWER_MAX_HP, captain: null },
  running: true,
  winner: null,
  gameStartedAt: Date.now(),
};

let matchDurationMs = MATCH_DURATION_MS;
let bonusPool = 0;
let suddenDeath = false;
let suddenDeathAnnounced = false;
let lastGiftTeam = null;
let comboCount = 0;

const userTeams = new Map();
const teamSpend = { red: new Map(), blue: new Map() };
const teamMatchDamage = { red: new Map(), blue: new Map() };
const lastGiftAt = new Map();
const userLifetimeGifts = new Map();
let lastHitOnTower = { red: null, blue: null };
let lastLikeCount = 0;
let powerBoost = { progress: 0, activeUntil: 0 };
let doubleMultiplierUntil = 0;
let postGameTimer = null;
let tiktokConn = null;
let reconnectTimer = null;
let likeBatchTimer = null;
let pendingLikes = 0;
let last60Announced = false;
const lastWelcomeAt = new Map();
const WELCOME_COOLDOWN_MS = 180_000;
const SPIKER_INTERVAL_MS = 45_000;
const BONUS_DROP_BUCKETS = [1, 2, 5, 10, 50, 100];

const giftBatchQueue = [];
let giftBatchTimer = null;
let soldierEmitBudget = MAX_SOLDIER_EMITS_PER_SEC;
let joinEffectBudget = MAX_JOIN_EFFECTS_PER_SEC;

/** Admin-only: donaciones / estimado de cobro (no se manda al overlay público). */
const liveEarnings = {
  sessionStartedAt: Date.now(),
  diamondsSession: 0,
  diamondsMatch: 0,
  giftsSession: 0,
  giftsMatch: 0,
  simDiamondsSession: 0,
  simGiftsSession: 0,
  lastGiftAt: 0,
  lastGift: null,
};

function isSimulatedGiftUser(uid) {
  return String(uid || '').indexOf('sim_') === 0;
}

function recordGiftEarnings(diamonds, user, giftMeta, simulated) {
  const d = Math.max(0, Math.floor(Number(diamonds) || 0));
  if (d <= 0) return;
  if (simulated) {
    liveEarnings.simDiamondsSession += d;
    liveEarnings.simGiftsSession += 1;
  } else {
    liveEarnings.diamondsSession += d;
    liveEarnings.diamondsMatch += d;
    liveEarnings.giftsSession += 1;
    liveEarnings.giftsMatch += 1;
  }
  liveEarnings.lastGiftAt = Date.now();
  liveEarnings.lastGift = {
    nickname: (user && user.nickname) || 'Fan',
    diamonds: d,
    giftName: (giftMeta && giftMeta.name) || 'Regalo',
    giftEmoji: (giftMeta && giftMeta.emoji) || '🎁',
    simulated: !!simulated,
    at: liveEarnings.lastGiftAt,
  };
}

function buildEarningsSnapshot() {
  const real = liveEarnings.diamondsSession;
  const sim = liveEarnings.simDiamondsSession;
  const match = liveEarnings.diamondsMatch;
  const usdReal = real * CREATOR_USD_PER_DIAMOND;
  const usdMatch = match * CREATOR_USD_PER_DIAMOND;
  const usdWithSim = (real + sim) * CREATOR_USD_PER_DIAMOND;
  const elapsedMs = Math.max(1, Date.now() - liveEarnings.sessionStartedAt);
  const hours = elapsedMs / 3_600_000;
  const usdPerHour = hours > 0 ? usdReal / hours : 0;
  return {
    sessionStartedAt: liveEarnings.sessionStartedAt,
    elapsedMs,
    rateUsdPerDiamond: CREATOR_USD_PER_DIAMOND,
    diamondsSession: real,
    diamondsMatch: match,
    giftsSession: liveEarnings.giftsSession,
    giftsMatch: liveEarnings.giftsMatch,
    simDiamondsSession: sim,
    simGiftsSession: liveEarnings.simGiftsSession,
    approxUsdSession: Math.round(usdReal * 100) / 100,
    approxUsdMatch: Math.round(usdMatch * 100) / 100,
    approxUsdWithSim: Math.round(usdWithSim * 100) / 100,
    approxUsdPerHour: Math.round(usdPerHour * 100) / 100,
    lastGift: liveEarnings.lastGift,
    note:
      'Estimado orientativo (~$' +
      CREATOR_USD_PER_DIAMOND +
      ' USD/💎 creador). El cobro real depende del país, impuestos y TikTok.',
  };
}

setInterval(function () {
  soldierEmitBudget = MAX_SOLDIER_EMITS_PER_SEC;
  joinEffectBudget = MAX_JOIN_EFFECTS_PER_SEC;
}, 1000);

const BOT_NAMES = [
  'LunaGamer', 'PixelKing', 'NinjaFox', 'StarBlaze', 'VaporWave',
  'IceQueen', 'ThunderKid', 'NeonPulse', 'ShadowCat', 'MysticJay',
  'FireWolf', 'CrystalMia', 'RapidAce', 'GlowByte', 'StormNova',
  'CherryBoom', 'DarkSpark', 'AquaDrift', 'GoldRush', 'SkyPilot',
  'RogueByte', 'MintGhost', 'CosmoRex', 'BlushNova', 'TurboLeo',
  'KiraFlash', 'VoidRunner', 'SunnyBolt', 'EchoFang', 'PrismGirl',
  'MaxStrike', 'LilyPulse', 'ZedStorm', 'NovaChip', 'PinkRocket',
];

let botWaveTimer = null;
let botWaveWanted = false;
  let botWaveConfig = {
  active: false,
  intervalMs: 2200,
  team: 'both',
  withDamage: false,
};
let lastSpikerKey = '';
let recentSpikerKeys = [];

function randomBotName() {
  const base = BOT_NAMES[Math.floor(Math.random() * BOT_NAMES.length)];
  const suffix = Math.floor(Math.random() * 900) + 10;
  return String(base + suffix).slice(0, 24);
}

function pickBotTeam() {
  if (botWaveConfig.team === 'red') return 'red';
  if (botWaveConfig.team === 'blue') return 'blue';
  // Keep pressure on both sides; slight random bias.
  return Math.random() < 0.5 ? 'red' : 'blue';
}

function spawnAutoBot(io) {
  if (!gameState.running || !botWaveConfig.active) return;

  // Half density: usually one bot, rarely both sides.
  const teams =
    botWaveConfig.team === 'both'
      ? Math.random() < 0.22
        ? ['red', 'blue']
        : [pickBotTeam()]
      : [pickBotTeam()];

  for (let t = 0; t < teams.length; t++) {
    const team = teams[t];
    const nickname = randomBotName();
    const uid = 'bot_' + Date.now() + '_' + Math.floor(Math.random() * 1e6) + '_' + t;
    const user = {
      nickname,
      uniqueId: uid,
      userId: uid,
      avatar: '',
      team,
    };
    io.emit('soldier', {
      team,
      user,
      fromGift: false,
      bot: true,
    });
  }
}

function startBotWave(io, opts = {}) {
  stopBotWave(false);
  const intervalMs = Math.max(1400, Number(opts.intervalMs) || botWaveConfig.intervalMs || 1800);
  const team =
    opts.team === 'red' || opts.team === 'blue' || opts.team === 'both'
      ? opts.team
      : botWaveConfig.team;
  const withDamage = opts.withDamage === true;
  botWaveWanted = true;
  botWaveConfig = { active: true, intervalMs, team, withDamage };
  botWaveTimer = setInterval(() => spawnAutoBot(io), intervalMs);
  spawnAutoBot(io);
}

function stopBotWave(fromAdmin) {
  if (botWaveTimer) {
    clearInterval(botWaveTimer);
    botWaveTimer = null;
  }
  botWaveConfig.active = false;
  if (fromAdmin) botWaveWanted = false;
}

function resumeBotWaveIfNeeded(io) {
  if (!botWaveWanted) return;
  // Always restart the interval so post-match state can't leave a dead timer.
  startBotWave(io, {
    intervalMs: botWaveConfig.intervalMs,
    team: botWaveConfig.team,
    withDamage: botWaveConfig.withDamage,
  });
  // Burst after reset so the arena fills again quickly (half density).
  setTimeout(function () {
    if (!gameState.running || !botWaveWanted) return;
    spawnAutoBot(io);
  }, 250);
  setTimeout(function () {
    if (!gameState.running || !botWaveWanted) return;
    spawnAutoBot(io);
  }, 900);
}

function healTeamTower(io, team, amount, nickname, reason) {
  if (!gameState.running) return 0;
  const key = team === 'blue' ? 'blue' : 'red';
  const side = gameState[key];
  if (!side) return 0;
  const before = side.hp;
  const heal = Math.max(0, Math.floor(amount || 0));
  if (heal <= 0) return 0;
  side.hp = Math.min(side.maxHp, side.hp + heal);
  const gained = side.hp - before;
  if (gained <= 0) return 0;
  broadcastState(io);
  io.emit('towerHeal', {
    team: key,
    heal: gained,
    nickname: nickname || '',
    reason: reason || 'respawn',
    gameState: JSON.parse(JSON.stringify(gameState)),
  });
  return gained;
}

function emitSoldier(io, team, user, extra) {
  // Under heavy chat/joins, drop excess spawns so clients stay playable.
  if (soldierEmitBudget <= 0 && !(extra && extra.fromGift)) return;
  if (soldierEmitBudget > 0) soldierEmitBudget -= 1;

  const payload = {
    team,
    user: { ...user, team, nickname: user.nickname },
    ...(extra || {}),
  };
  io.emit('soldier', payload);

  if (!extra) return;
  let heal = 0;
  let reason = '';
  if (extra.fromLikes) {
    heal = HEAL_ON_LIKE_RESPAWN;
    reason = 'likes';
  } else if (extra.fromChat && extra.respawn) {
    heal = HEAL_ON_CHAT_RESPAWN;
    reason = 'chat';
  } else if (extra.fromGift) {
    heal = HEAL_ON_GIFT_SPAWN;
    reason = 'gift';
  } else if (extra.autoJoin) {
    heal = HEAL_ON_AUTO_JOIN;
    reason = 'join';
  } else if (extra.respawn) {
    heal = HEAL_ON_CHAT_RESPAWN;
    reason = 'respawn';
  }
  if (heal > 0) {
    const gained = healTeamTower(io, team, heal, user.nickname, reason);
    if (gained > 0) {
      const name = team === 'red' ? 'Cristiano' : 'Messi';
      io.emit('spiker', {
        lines: [
          (user.nickname || 'Un jugador') +
            ' refuerza a ' +
            name +
            '. ¡La barra sube ' +
            gained +
            '!',
        ],
        shake: false,
      });
    }
  }
}

function markFighterDown(uid, team, user) {
  if (!uid) return;
  awaitingRespawn.set(uid, {
    team: team === 'blue' ? 'blue' : 'red',
    nickname: (user && user.nickname) || 'Jugador',
    avatar: (user && user.avatar) || '',
    userId: (user && user.userId) || uid,
    uniqueId: uid,
  });
}

function creditLikesForRespawn(raw, io) {
  const user = extractUser(raw);
  const uid = user.uniqueId || user.userId;
  if (!uid) return;
  if (!awaitingRespawn.has(uid)) return;

  const add =
    Number(raw.likeCount) ||
    Number(raw.repeatCount) ||
    Number(raw.count) ||
    1;
  const next = (userLikeBank.get(uid) || 0) + Math.max(1, Math.floor(add));
  userLikeBank.set(uid, next);

  io.emit('respawnProgress', {
    uniqueId: uid,
    nickname: user.nickname,
    likes: next,
    needed: RESPAWN_LIKES_NEEDED,
  });

  if (next < RESPAWN_LIKES_NEEDED) return;

  const info = awaitingRespawn.get(uid);
  awaitingRespawn.delete(uid);
  userLikeBank.set(uid, 0);
  const team = info.team || getTeam(uid);
  emitSoldier(
    io,
    team,
    {
      nickname: user.nickname || info.nickname,
      uniqueId: uid,
      userId: user.userId || info.userId,
      avatar: user.avatar || info.avatar,
      team,
    },
    { respawn: true, fromLikes: true }
  );
  io.emit('spiker', {
    lines: [(user.nickname || info.nickname) + ' volvió al combate con likes.'],
    shake: false,
  });
}

function clearRespawnState() {
  awaitingRespawn.clear();
  userLikeBank.clear();
}

function dayKey() {
  return new Date().toISOString().slice(0, 10);
}

function readLeaderboard() {
  try {
    const d = fs.readFileSync(LEADERBOARD_FILE, 'utf8');
    return JSON.parse(d);
  } catch (_) {
    return { dayKey: dayKey(), entries: {} };
  }
}

function writeLeaderboard(lb) {
  fs.mkdirSync(path.dirname(LEADERBOARD_FILE), { recursive: true });
  fs.writeFileSync(LEADERBOARD_FILE, JSON.stringify(lb, null, 2), 'utf8');
}

function recordDamage(uid, nickname, avatar, dmg) {
  if (!uid || dmg <= 0) return;
  let lb = readLeaderboard();
  if (lb.dayKey !== dayKey()) {
    lb = { dayKey: dayKey(), entries: {} };
  }
  const e = lb.entries[uid] || { nickname: nickname || 'Player', avatar: avatar || '', damage: 0 };
  e.damage += dmg;
  e.nickname = nickname || e.nickname;
  e.avatar = avatar || e.avatar;
  lb.entries[uid] = e;
  writeLeaderboard(lb);
}

function topLeaderboard(n) {
  const lb = readLeaderboard();
  if (lb.dayKey !== dayKey()) return [];
  return Object.entries(lb.entries)
    .map(([uid, v]) => ({ uid, nickname: v.nickname, damage: v.damage, avatar: v.avatar }))
    .sort((a, b) => b.damage - a.damage)
    .slice(0, n);
}

function addMatchDamage(teamKey, uid, damage, nickname, avatar) {
  if (!uid || damage <= 0) return;
  const m = teamMatchDamage[teamKey];
  const cur = m.get(uid) || { userId: uid, nickname, avatar, damage: 0 };
  cur.damage += damage;
  cur.nickname = nickname || cur.nickname;
  cur.avatar = avatar || cur.avatar;
  m.set(uid, cur);
}

function sumTeamMatchDamage(teamKey) {
  let s = 0;
  for (const [, v] of teamMatchDamage[teamKey]) {
    s += v.damage || 0;
  }
  return Math.floor(s);
}

function teamMatchTotals() {
  return {
    red: sumTeamMatchDamage('red'),
    blue: sumTeamMatchDamage('blue'),
  };
}

function topTeamContributors(teamKey, n) {
  const m = teamMatchDamage[teamKey];
  return [...m.values()]
    .sort((a, b) => b.damage - a.damage)
    .slice(0, n)
    .map((u) => ({
      nickname: u.nickname || 'Player',
      avatar: u.avatar || '',
      damage: Math.floor(u.damage || 0),
    }));
}

function hashTeam(uid) {
  let h = 0;
  const s = String(uid || 'anon');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h % 2 === 0 ? 'red' : 'blue';
}

function getTeam(uid) {
  if (!userTeams.has(uid)) userTeams.set(uid, hashTeam(uid));
  return userTeams.get(uid);
}

function assignTeamFromChat(uid, text) {
  const t = String(text || '').trim().toLowerCase();
  if (t === 'a' || t === '1' || t === 'red') {
    userTeams.set(uid, 'red');
    return true;
  }
  if (t === 'b' || t === '2' || t === 'blue') {
    userTeams.set(uid, 'blue');
    return true;
  }
  return false;
}

function pickCaptain(teamKey) {
  const m = teamSpend[teamKey];
  let best = null;
  for (const [, v] of m) {
    if (!best || v.coins > best.coins) best = { ...v };
  }
  return best;
}

function updateCaptains() {
  gameState.red.captain = pickCaptain('red');
  gameState.blue.captain = pickCaptain('blue');
}

function addTeamSpend(teamKey, uid, coins, nickname, avatar) {
  const m = teamSpend[teamKey];
  const cur = m.get(uid) || { userId: uid, nickname, avatar, coins: 0 };
  cur.coins += coins;
  cur.nickname = nickname || cur.nickname;
  cur.avatar = avatar || cur.avatar;
  m.set(uid, cur);
  updateCaptains();
}

function weightedMultiplier(giftDiamondTotal) {
  const w = Math.min(1, giftDiamondTotal / 500);
  const roll = Math.random();
  const biasHigh = 0.15 + w * 0.55;
  if (roll < 0.1 - w * 0.05) return 1;
  if (roll < 0.28) return 2;
  if (roll < 0.48 - w * 0.08) return 5;
  if (roll < 0.72 - w * 0.1) return 10;
  if (roll < 0.92 - w * 0.05 + biasHigh * 0.02) return 50;
  return 100;
}

function shouldNearMiss(giftDiamondTotal) {
  return giftDiamondTotal >= 40 && Math.random() < 0.38;
}

function rollSpin(giftDiamondTotal) {
  const near = shouldNearMiss(giftDiamondTotal);
  let finalM = weightedMultiplier(giftDiamondTotal);
  if (near) {
    const decoys = [100, 100, 50];
    if (finalM >= 50) finalM = [5, 10][Math.floor(Math.random() * 2)];
    return { finalMultiplier: finalM, nearMiss: true, decoys };
  }
  return { finalMultiplier: finalM, nearMiss: false, decoys: [] };
}

function rollSpinTiered(giftDiamondTotal) {
  const spin1 = rollSpin(giftDiamondTotal);
  let m1 = spin1.finalMultiplier;
  let wheelType = 'standard';
  if (giftDiamondTotal <= 1) {
    wheelType = 'rose';
  } else if (giftDiamondTotal >= 100) {
    wheelType = 'wand';
    m1 = Math.max(5, m1);
  }
  return { ...spin1, finalMultiplier: m1, wheelType };
}

function rollSecondSpin(giftDiamondTotal) {
  return weightedMultiplier(giftDiamondTotal * 0.85);
}

function nowPowerMult() {
  return Date.now() < powerBoost.activeUntil ? 2 : 1;
}

function isDoubleMultiplierRound() {
  const t = Date.now();
  if (t < doubleMultiplierUntil) return true;
  const elapsed = t - gameState.gameStartedAt;
  return elapsed >= matchDurationMs - 60_000;
}

function applyDamage(targetTower, damage, attacker) {
  const key = targetTower === 'red' ? 'red' : 'blue';
  const prev = gameState[key].hp;
  const next = Math.max(0, prev - damage);
  gameState[key].hp = next;
  lastHitOnTower[key] = attacker;
  return { prev, next, destroyed: prev > 0 && next <= 0 };
}

function flushLikes(io) {
  if (pendingLikes <= 0) return;
  // Cap visual spam hard — likes only fill power; client gets a tiny burst.
  const n = Math.min(pendingLikes, 24, MAX_LIKES_PER_BATCH);
  pendingLikes -= n;
  if (pendingLikes > 120) pendingLikes = Math.floor(pendingLikes * 0.35);
  powerBoost.progress = Math.min(POWER_THRESHOLD, powerBoost.progress + n * POWER_FILL_PER_LIKE);
  io.emit('likeBurst', { count: Math.min(10, n), powerProgress: powerBoost.progress });
  maybeStartPowerMode(io);
}

function maybeStartPowerMode(io) {
  if (powerBoost.progress < POWER_THRESHOLD) return;
  if (Date.now() < powerBoost.activeUntil) return;
  powerBoost.progress = 0;
  powerBoost.activeUntil = Date.now() + POWER_DURATION_MS;
  io.emit('powerMode', {
    active: true,
    until: powerBoost.activeUntil,
    powerProgress: 0,
  });
}

function forcePowerMode(io, durationMs) {
  const d = durationMs || POWER_DURATION_MS;
  powerBoost.progress = 0;
  powerBoost.activeUntil = Date.now() + d;
  io.emit('powerMode', {
    active: true,
    until: powerBoost.activeUntil,
    powerProgress: 0,
  });
}

function scheduleGameReset(io, opts) {
  const immediate = !!(opts && opts.immediate);
  if (immediate) {
    if (postGameTimer) {
      clearTimeout(postGameTimer);
      postGameTimer = null;
    }
    resetMatch(io);
    return;
  }
  // Do not postpone an already-scheduled reset (repeated combatVictory / requests).
  if (postGameTimer) return;
  postGameTimer = setTimeout(() => {
    postGameTimer = null;
    resetMatch(io);
  }, POST_GAME_WAIT_MS);
}

function resetMatch(io) {
  if (postGameTimer) {
    clearTimeout(postGameTimer);
    postGameTimer = null;
  }
  last60Announced = false;
  suddenDeath = false;
  suddenDeathAnnounced = false;
  lastGiftTeam = null;
  comboCount = 0;
  clearRespawnState();
  gameState = {
    red: { hp: TOWER_MAX_HP, maxHp: TOWER_MAX_HP, captain: null },
    blue: { hp: TOWER_MAX_HP, maxHp: TOWER_MAX_HP, captain: null },
    running: true,
    winner: null,
    gameStartedAt: Date.now(),
  };
  lastHitOnTower = { red: null, blue: null };
  teamSpend.red.clear();
  teamSpend.blue.clear();
  teamMatchDamage.red.clear();
  teamMatchDamage.blue.clear();
  liveEarnings.diamondsMatch = 0;
  liveEarnings.giftsMatch = 0;
  powerBoost = { progress: 0, activeUntil: 0 };
  doubleMultiplierUntil = 0;
  io.emit('gameReset', {
    gameState,
    powerBoost,
    bonusPool,
    suddenDeath,
    matchDurationMs,
    comboCount,
    leaderboardTop: topLeaderboard(5),
    gameStartedAt: gameState.gameStartedAt,
    teamTop: {
      red: topTeamContributors('red', 3),
      blue: topTeamContributors('blue', 3),
    },
    teamTotals: teamMatchTotals(),
    clearFighters: true,
  });
  resumeBotWaveIfNeeded(io);
}

function broadcastState(io) {
  io.emit('state', {
    gameState,
    powerBoost,
    bonusPool,
    suddenDeath,
    comboCount,
    matchDurationMs,
    teamTop: {
      red: topTeamContributors('red', 3),
      blue: topTeamContributors('blue', 3),
    },
    teamTotals: teamMatchTotals(),
  });
}

function extractUser(g) {
  const u = g.user || g;
  const pic =
    u.profilePicture ||
    u.avatarThumb ||
    u.avatar_thumb ||
    u.avatarMedium ||
    u.avatar_medium ||
    {};
  const urlList =
    (Array.isArray(pic.url) && pic.url) ||
    (Array.isArray(pic.url_list) && pic.url_list) ||
    (Array.isArray(u.profilePictureUrl) && u.profilePictureUrl) ||
    null;
  let avatar =
    (typeof u.profilePictureUrl === 'string' && u.profilePictureUrl) ||
    (typeof u.avatarUrl === 'string' && u.avatarUrl) ||
    (typeof u.avatar === 'string' && u.avatar) ||
    (urlList && urlList[0]) ||
    (typeof pic.url === 'string' && pic.url) ||
    '';
  if (avatar && typeof avatar !== 'string') avatar = '';
  return {
    userId: String(u.userId || u.user_id || u.uniqueId || ''),
    uniqueId: String(u.uniqueId || u.unique_id || ''),
    nickname: String(u.nickname || u.NickName || 'Player'),
    avatar: avatar,
  };
}

function extractFollowerCount(raw) {
  const u = raw.user || raw;
  const n =
    u.followerCount ??
    u.follower_count ??
    raw.followerCount ??
    raw.viewerCount ??
    raw.memberCount;
  if (n == null) return null;
  const v = Number(n);
  return Number.isFinite(v) ? v : null;
}

function extractGiftMoney(g) {
  if (g._mergedDiamonds != null) {
    return Math.max(1, Math.floor(Number(g._mergedDiamonds)));
  }
  const repeat = Math.max(1, parseInt(g.repeatCount, 10) || 1);
  let per = 1;
  if (g.extendedGiftInfo && g.extendedGiftInfo.diamond_count != null) {
    per = Number(g.extendedGiftInfo.diamond_count) || 1;
  } else if (g.giftDetails && g.giftDetails.diamondCount != null) {
    per = Number(g.giftDetails.diamondCount) || 1;
  } else if (g.diamondCount != null) {
    per = Number(g.diamondCount) || 1;
  } else if (g.gift && g.gift.diamond_count != null) {
    per = Number(g.gift.diamond_count) || 1;
  }
  return Math.max(1, Math.floor(per * repeat));
}

function extractGiftMeta(g) {
  const details = g.giftDetails || g.extendedGiftInfo || g.gift || {};
  const name = String(
    g.giftName ||
      details.giftName ||
      details.name ||
      details.describe ||
      g.describe ||
      ''
  ).trim();
  let pictureUrl = '';
  if (typeof g.giftPictureUrl === 'string') pictureUrl = g.giftPictureUrl;
  else if (details.giftImage && details.giftImage.url_list && details.giftImage.url_list[0]) {
    pictureUrl = details.giftImage.url_list[0];
  } else if (details.icon && details.icon.url_list && details.icon.url_list[0]) {
    pictureUrl = details.icon.url_list[0];
  } else if (typeof details.giftPictureUrl === 'string') {
    pictureUrl = details.giftPictureUrl;
  }
  const diamonds = extractGiftMoney(g);
  const lower = name.toLowerCase();
  let emoji = '🎁';
  if (lower.includes('rose') || lower.includes('rosa') || diamonds <= 1) emoji = '🌹';
  else if (lower.includes('heart') || lower.includes('amor') || lower.includes('love')) emoji = '💖';
  else if (lower.includes('gg') || lower.includes('finger')) emoji = '👍';
  else if (lower.includes('doughnut') || lower.includes('donut')) emoji = '🍩';
  else if (lower.includes('ice')) emoji = '🍦';
  else if (lower.includes('perfume')) emoji = '✨';
  else if (lower.includes('universe') || lower.includes('galaxy') || lower.includes('drama')) emoji = '🌌';
  else if (lower.includes('lion')) emoji = '🦁';
  else if (lower.includes('tiktok') || lower.includes('music')) emoji = '🎵';
  else if (diamonds >= 100) emoji = '👑';
  else if (diamonds >= 10) emoji = '💎';
  const displayName = name || (diamonds <= 1 ? 'Rosa' : 'Regalo');
  return { name: displayName, emoji, pictureUrl, diamonds };
}

function queueGiftForBatch(raw, io) {
  if (!gameState.running) return;
  if (raw.repeatEnd === false) return;
  giftBatchQueue.push(raw);
  if (!giftBatchTimer) {
    giftBatchTimer = setTimeout(() => {
      giftBatchTimer = null;
      flushGiftBatch(io);
    }, GIFT_BATCH_MS);
  }
}

function flushGiftBatch(io) {
  if (giftBatchQueue.length === 0) return;
  const batch = giftBatchQueue.splice(0, giftBatchQueue.length);
  const byUser = new Map();
  for (let i = 0; i < batch.length; i++) {
    const raw = batch[i];
    const user = extractUser(raw);
    const uid = user.uniqueId || user.userId;
    if (!uid) continue;
    const diamonds = extractGiftMoney(raw);
    if (!byUser.has(uid)) {
      byUser.set(uid, { last: raw, sum: 0 });
    }
    const e = byUser.get(uid);
    e.sum += diamonds;
    e.last = raw;
    e.user = user;
  }
  for (const [, v] of byUser) {
    const merged = { ...v.last, _mergedDiamonds: v.sum };
    processGiftInternal(merged, io);
  }
}

function processGiftInternal(raw, io) {
  if (!gameState.running) return;

  const user = extractUser(raw);
  const uid = user.uniqueId || user.userId;
  if (!uid) return;

  const now = Date.now();
  const last = lastGiftAt.get(uid) || 0;
  if (now - last < GIFT_MIN_INTERVAL_MS) return;
  lastGiftAt.set(uid, now);

  const giftDiamondTotal = extractGiftMoney(raw);
  const giftMeta = extractGiftMeta(raw);
  const team = getTeam(uid);
  const targetTower = team === 'red' ? 'blue' : 'red';

  if (lastGiftTeam === team) {
    comboCount += 1;
  } else {
    comboCount = 1;
    lastGiftTeam = team;
  }
  const comboActive = comboCount >= COMBO_CHAIN_THRESHOLD;
  const comboMult = comboActive ? COMBO_DAMAGE_BONUS : 1;

  userLifetimeGifts.set(uid, (userLifetimeGifts.get(uid) || 0) + giftDiamondTotal);

  recordGiftEarnings(
    giftDiamondTotal,
    user,
    giftMeta,
    isSimulatedGiftUser(uid)
  );

  bonusPool += Math.floor(giftDiamondTotal * BONUS_POOL_RATE);

  const spin1 = rollSpinTiered(giftDiamondTotal);
  let m1 = spin1.finalMultiplier;
  let m2 = 1;
  const doubleBonus = isDoubleMultiplierRound();
  if (doubleBonus) {
    m2 = rollSecondSpin(giftDiamondTotal);
  }

  const powerMult = nowPowerMult();
  const sdMult = suddenDeath ? SUDDEN_DEATH_DAMAGE_MULT : 1;
  const base = giftDiamondTotal * DAMAGE_PER_DIAMOND;
  let damage = Math.floor(base * m1 * m2 * powerMult * sdMult * comboMult);

  const isCrit = Math.random() < CRIT_CHANCE;
  if (isCrit) {
    damage = Math.floor(damage * 2);
  }
  if (damage < 1) damage = 1;

  const { destroyed } = applyDamage(targetTower, damage, {
    ...user,
    team,
    targetTower,
    multiplier: m1 * m2,
  });

  addTeamSpend(team, uid, giftDiamondTotal * (m1 * m2), user.nickname, user.avatar);
  addMatchDamage(team, uid, damage, user.nickname, user.avatar);
  recordDamage(uid, user.nickname, user.avatar, damage);

  powerBoost.progress = Math.min(
    POWER_THRESHOLD,
    powerBoost.progress + Math.min(25, giftDiamondTotal * 0.05 + POWER_FILL_SMALL_GIFT)
  );
  maybeStartPowerMode(io);

  const totalMult = m1 * m2;
  const targetLabel = targetTower === 'red' ? 'Cristiano' : 'Messi';
  const fromLabel = team === 'red' ? 'Cristiano' : 'Messi';
  const showKillFeed =
    damage >= KILL_FEED_MIN_DAMAGE ||
    totalMult >= KILL_FEED_MIN_MULT ||
    (!!isCrit && damage >= 500) ||
    giftDiamondTotal >= 1;

  const giftLabel = giftMeta.emoji + ' ' + giftMeta.name;
  const strikePayload = {
    user,
    team,
    targetTower,
    giftDiamondTotal,
    giftName: giftMeta.name,
    giftEmoji: giftMeta.emoji,
    giftPictureUrl: giftMeta.pictureUrl,
    giftLabel,
    multiplier1: m1,
    multiplier2: m2,
    totalMultiplier: totalMult,
    nearMiss: spin1.nearMiss,
    nearMissDecoys: spin1.decoys,
    bonusDropBuckets: BONUS_DROP_BUCKETS,
    damage,
    powerModeActive: Date.now() < powerBoost.activeUntil,
    doubleBonus,
    powerMult,
    suddenDeath,
    suddenDeathMult: sdMult,
    comboCount,
    comboActive,
    comboMult,
    isCrit,
    wheelType: spin1.wheelType,
    bonusPool,
    gameState: JSON.parse(JSON.stringify(gameState)),
    caption:
      giftMeta.emoji +
      ' ' +
      (user.nickname || 'Alguien') +
      ' envió ' +
      giftMeta.name +
      ' → daño a ' +
      targetLabel,
    teamTop: {
      red: topTeamContributors('red', 3),
      blue: topTeamContributors('blue', 3),
    },
    teamTotals: teamMatchTotals(),
  };
  if (showKillFeed) {
    strikePayload.killFeed = {
      nickname: user.nickname || 'Player',
      targetTower,
      targetLabel,
      damage,
      mult: totalMult,
      isCrit,
      giftEmoji: giftMeta.emoji,
      giftName: giftMeta.name,
    };
  }
  io.emit('giftStrike', strikePayload);

  awaitingRespawn.delete(uid);
  userLikeBank.set(uid, 0);
  emitSoldier(io, team, { ...user, team }, { fromGift: true, respawn: true });

  if (totalMult >= 50) {
    io.emit('spiker', {
      lines: [
        (user.nickname || 'Un fan') +
          ' mandó ' +
          giftMeta.emoji +
          ' ' +
          giftMeta.name +
          ' por ' +
          fromLabel +
          '. ¡Qué apoyo!',
      ],
      shake: true,
    });
  }

  broadcastState(io);

  if (destroyed) {
    const winTeam = targetTower === 'blue' ? 'red' : 'blue';
    const mvp = lastHitOnTower[targetTower];
    gameState.running = false;
    gameState.winner = winTeam;
    stopBotWave(false);

    const jpAmount = Math.floor(bonusPool);
    bonusPool = 0;
    io.emit('bonusPoolWin', {
      amount: jpAmount,
      winner: mvp,
      mvp,
      winTeam,
    });

    io.emit('gameOver', {
      winner: winTeam,
      destroyedTower: targetTower,
      mvp,
      gameState: JSON.parse(JSON.stringify(gameState)),
      bonusPoolAmount: jpAmount,
    });
    scheduleGameReset(io);
  }
}

function handleMemberJoin(raw, io) {
  const user = extractUser(raw);
  const uid = user.uniqueId || user.userId;
  if (!uid) return;
  const now = Date.now();
  const prev = lastWelcomeAt.get(uid) || 0;
  if (now - prev < WELCOME_COOLDOWN_MS) return;
  lastWelcomeAt.set(uid, now);

  const followers = extractFollowerCount(raw);
  const sessionD = userLifetimeGifts.get(uid) || 0;
  const isVip =
    sessionD >= VIP_SESSION_DIAMONDS ||
    (followers != null && followers >= VIP_FOLLOWER_MIN);
  const team = getTeam(uid);

  // Only VIP / rare joins get full welcome UI under load.
  if (isVip || joinEffectBudget > 0) {
    const allowEffect = isVip || joinEffectBudget > 0;
    if (!isVip) joinEffectBudget -= 1;
    io.emit('viewerJoin', {
      user,
      team,
      vip: isVip,
      followers,
      sessionDiamonds: sessionD,
      lite: !isVip,
    });
    if (allowEffect) {
      io.emit('viewerJoinEffect', {
        uniqueId: uid,
        nickname: user.nickname,
        profilePictureUrl: user.avatar || '',
        vip: isVip,
      });
    }
  }

  io.emit('teamPick', { user, team });
  if (AUTO_JOIN_SOLDIER_ENABLED) {
    emitSoldier(io, team, { ...user, team }, { autoJoin: true });
  }
}

function handleRoomUserSeq(raw, io) {
  const n = raw.viewerCount ?? raw.totalUser ?? raw.total;
  if (n != null && Number.isFinite(Number(n))) {
    io.emit('viewerCount', { count: Number(n) });
  }
}

function handleChat(raw, io) {
  const user = extractUser(raw);
  const uid = user.uniqueId || user.userId;
  if (!uid) return;
  const comment = String(raw.comment || raw.text || '').trim();
  assignTeamFromChat(uid, comment);

  const t = comment.toLowerCase().replace(/\s+/g, '');
  if (t === 'a' || t === 'b' || t === '1' || t === '2' || t === 'red' || t === 'blue') {
    io.emit('teamPick', { user, team: getTeam(uid) });
  }

  const spawn = t === 'a' || t === '1' || t === 'red';
  const spawnB = t === 'b' || t === '2' || t === 'blue';
  const tapRespawn =
    t === 'tap' ||
    t === 'taptap' ||
    t === 'like' ||
    t === 'likes' ||
    t === 'reaparecer' ||
    t === 'revivir';

  if (spawn || spawnB) {
    const team = spawn ? 'red' : 'blue';
    awaitingRespawn.delete(uid);
    userLikeBank.set(uid, 0);
    emitSoldier(io, team, { ...user, team }, { respawn: true, fromChat: true });
    return;
  }

  // "tap tap" / like / reaparecer en chat: revive with current team
  if (tapRespawn) {
    const team = getTeam(uid);
    awaitingRespawn.delete(uid);
    userLikeBank.set(uid, 0);
    emitSoldier(io, team, { ...user, team }, { respawn: true, fromChat: true });
  }
}

function scheduleTikTokReconnect(io, delayMs) {
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = setTimeout(() => connectTikTok(io), delayMs);
}

function normalizeEulerPayload(msg) {
  // Euler cloud can send a bundle or a single typed message.
  if (!msg) return [];
  if (Array.isArray(msg.messages)) return msg.messages;
  if (msg.type && msg.data !== undefined) return [msg];
  if (msg.event && msg.data !== undefined) {
    return [{ type: msg.event, data: msg.data }];
  }
  return [];
}

function handleEulerCloudMessage(io, raw) {
  let parsed;
  try {
    parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch (_) {
    return;
  }
  const items = normalizeEulerPayload(parsed);
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item || !item.type) continue;
    const type = String(item.type);
    const data = item.data || item;

    if (
      type === 'WebcastChatMessage' ||
      type === 'chat' ||
      /ChatMessage$/i.test(type)
    ) {
      handleChat(data, io);
    } else if (
      type === 'WebcastGiftMessage' ||
      type === 'gift' ||
      /GiftMessage$/i.test(type)
    ) {
      queueGiftForBatch(data, io);
    } else if (
      type === 'WebcastMemberMessage' ||
      type === 'member' ||
      type === 'SyntheticJoinMessage' ||
      /MemberMessage$/i.test(type)
    ) {
      // SyntheticJoinMessage wraps presence differently
      if (type === 'SyntheticJoinMessage' && data && data.user) {
        handleMemberJoin({ user: data.user }, io);
      } else {
        handleMemberJoin(data, io);
      }
    } else if (
      type === 'WebcastLikeMessage' ||
      type === 'like' ||
      /LikeMessage$/i.test(type)
    ) {
      creditLikesForRespawn(data, io);
      const total = data.totalLikeCount != null ? Number(data.totalLikeCount) : null;
      if (total == null || !Number.isFinite(total)) {
        pendingLikes += Math.max(1, Number(data.likeCount) || 1);
      } else {
        const delta = Math.max(0, total - lastLikeCount);
        lastLikeCount = total;
        pendingLikes += Math.max(1, delta || Number(data.likeCount) || 1);
      }
      if (!likeBatchTimer) {
        likeBatchTimer = setTimeout(() => {
          likeBatchTimer = null;
          flushLikes(io);
        }, LIKE_BATCH_MS);
      }
    } else if (
      type === 'WebcastRoomUserSeqMessage' ||
      type === 'roomUser' ||
      /RoomUser/i.test(type)
    ) {
      handleRoomUserSeq(data, io);
    } else if (
      type === 'WebcastControlMessage' ||
      type === 'streamEnd' ||
      type === 'tiktok.disconnect'
    ) {
      const action = data && (data.action || data.reason);
      if (type === 'streamEnd' || action === 3 || action === 'STREAM_END' || action === 4005) {
        io.emit('tiktokStatus', { ok: false, msg: 'El live terminó. Reconectando...' });
        scheduleTikTokReconnect(io, 8000);
      }
    } else if (type === 'roomInfo' || type === 'tiktok.connect' || type === 'workerInfo') {
      // informational
    }
  }
}

function connectViaEulerCloud(io) {
  const apiKey = TIKTOK_SIGN_API_KEY;
  if (!apiKey) return false;

  const qs = new URLSearchParams({
    uniqueId: TIKTOK_USERNAME,
    apiKey: apiKey,
    schemaVersion: 'v1',
    'features.bundleEvents': 'true',
    'features.normalizeUniqueId': 'true',
    'features.rawMessages': 'false',
  });
  const url = 'wss://ws.eulerstream.com?' + qs.toString();
  console.log('[TikTok] Connecting via Euler Cloud WS @' + TIKTOK_USERNAME);

  const ws = new WebSocket(url);
  const wrapper = {
    disconnect() {
      try {
        ws.close();
      } catch (_) {}
    },
  };
  tiktokConn = wrapper;

  ws.on('open', () => {
    const msg = 'WS Euler abierto @' + TIKTOK_USERNAME + ' — esperando eventos del live…';
    console.log('[TikTok]', msg);
    io.emit('tiktokStatus', { ok: true, msg });
  });

  ws.on('message', (buf) => {
    handleEulerCloudMessage(io, buf.toString());
  });

  ws.on('close', (code) => {
    console.warn('[TikTok] Euler Cloud WS closed:', code);
    if (code === 4404) {
      const msg =
        '@' +
        TIKTOK_USERNAME +
        ' NO está EN VIVO (Euler 4404). Abrí el live en TikTok con ese @ exacto y reiniciá, o cambiá TIKTOK_USERNAME en .env.';
      console.warn('[TikTok]', msg);
      io.emit('tiktokStatus', { ok: false, msg });
      // Offline: retry slow — no point hammering while not live.
      scheduleTikTokReconnect(io, 45000);
      return;
    }
    if (code === 4401 || code === 4403) {
      io.emit('tiktokStatus', {
        ok: false,
        msg: 'API key de Euler inválida. Revisá TIKTOK_SIGN_API_KEY en .env',
      });
      scheduleTikTokReconnect(io, 60000);
      return;
    }
    io.emit('tiktokStatus', {
      ok: false,
      msg: 'Desconectado de TikTok (code ' + code + '). Reconectando...',
    });
    scheduleTikTokReconnect(io, 8000);
  });

  ws.on('error', (err) => {
    console.error('[TikTok] Euler Cloud WS error:', err && err.message ? err.message : err);
  });

  return true;
}

function connectTikTok(io) {
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  if (tiktokConn) {
    try {
      tiktokConn.disconnect();
    } catch (_) {}
    tiktokConn = null;
  }

  if (!TIKTOK_USERNAME) {
    const msg =
      'TIKTOK_USERNAME vacío. Poné en .env el user del live (sin @), ej: TIKTOK_USERNAME=baotuyenplu';
    console.error('[TikTok]', msg);
    io.emit('tiktokStatus', { ok: false, msg });
    return;
  }

  // Preferred path: free Community Cloud WebSocket (needs free API key).
  if (TIKTOK_SIGN_API_KEY) {
    connectViaEulerCloud(io);
    return;
  }

  io.emit('tiktokStatus', {
    ok: false,
    msg:
      'Falta API key gratis de Euler. Entrá a https://www.eulerstream.com/register , copiá la key y poné TIKTOK_SIGN_API_KEY=tu_key en .env, después reiniciá.',
  });
  console.error(
    '[TikTok] Sin TIKTOK_SIGN_API_KEY. TikTok ya no firma gratis. Creá cuenta gratis en https://www.eulerstream.com/register y agregá la key al .env'
  );

  // Still try local connector once (may fail with Business plan) for debug visibility.
  const options = {
    processInitialData: false,
    enableExtendedGiftInfo: false,
    enableWebsocketUpgrade: true,
    requestPollingIntervalMs: 2000,
    fetchRoomInfoOnConnect: true,
  };

  const conn = new TikTokLiveConnection(TIKTOK_USERNAME, options);
  const roomArg = TIKTOK_ROOM_ID ? TIKTOK_ROOM_ID : undefined;

  conn
    .connect(roomArg)
    .then((state) => {
      const roomId = (state && state.roomId) || '';
      const msg = 'Conectado al live @' + TIKTOK_USERNAME + (roomId ? ' (room ' + roomId + ')' : '');
      console.log('[TikTok]', msg);
      io.emit('tiktokStatus', { ok: true, msg });
    })
    .catch((err) => {
      const text = String(err && err.message ? err.message : err);
      console.error('[TikTok] connect failed:', text);
      let hint = '';
      if (/Business plan|sign|Premium|403|404|euler/i.test(text)) {
        hint =
          ' → Solución: key GRATIS en https://www.eulerstream.com/register y en .env: TIKTOK_SIGN_API_KEY=...';
      } else if (/user_not_found|offline|not.?live|19881007/i.test(text)) {
        hint = ' Revisá que @' + TIKTOK_USERNAME + ' esté EN VIVO ahora.';
      }
      io.emit('tiktokStatus', {
        ok: false,
        msg: (text.slice(0, 160) + hint).slice(0, 280),
      });
      scheduleTikTokReconnect(io, /Business plan|Premium/i.test(text) ? 60_000 : 15_000);
    });

  conn.on(WebcastEvent.GIFT, (p) => queueGiftForBatch(p, io));
  conn.on(WebcastEvent.CHAT, (p) => handleChat(p, io));
  conn.on(WebcastEvent.MEMBER, (p) => handleMemberJoin(p, io));
  conn.on(WebcastEvent.ROOM_USER, (p) => handleRoomUserSeq(p, io));
  conn.on(WebcastEvent.LIKE, (p) => {
    creditLikesForRespawn(p, io);
    const total = p.totalLikeCount != null ? Number(p.totalLikeCount) : null;
    if (total == null || !Number.isFinite(total)) {
      pendingLikes += Math.max(1, Number(p.likeCount) || 1);
    } else {
      const delta = Math.max(0, total - lastLikeCount);
      lastLikeCount = total;
      pendingLikes += Math.max(1, delta || Number(p.likeCount) || 1);
    }
    if (!likeBatchTimer) {
      likeBatchTimer = setTimeout(() => {
        likeBatchTimer = null;
        flushLikes(io);
      }, LIKE_BATCH_MS);
    }
  });
  conn.on(WebcastEvent.STREAM_END, () => {
    io.emit('tiktokStatus', { ok: false, msg: 'El live terminó. Reconectando...' });
    scheduleTikTokReconnect(io, 8000);
  });
  conn.on(ControlEvent.ERROR, (err) => {
    const info = err && (err.info || err.message || err.exception);
    console.error('[TikTok] error event:', String(info || err || 'error').slice(0, 200));
  });

  tiktokConn = conn;
}

function pickSpikerLine(candidates) {
  const options = (candidates || []).filter(Boolean);
  if (!options.length) return '';
  const fresh = options.filter(function (m) {
    return recentSpikerKeys.indexOf(m) === -1;
  });
  const pool = fresh.length ? fresh : options;
  const line = pool[Math.floor(Math.random() * pool.length)];
  recentSpikerKeys.push(line);
  if (recentSpikerKeys.length > 8) recentSpikerKeys.shift();
  lastSpikerKey = line;
  return line;
}

const _hpMemory = { red: 1, blue: 1 };

function spikerTick(io) {
  if (!gameState.running) return;
  const r = gameState.red.hp / gameState.red.maxHp;
  const b = gameState.blue.hp / gameState.blue.maxHp;
  const diff = Math.abs(r - b);
  const candidates = [];

  if (r < 0.32 && b > r + 0.1) {
    candidates.push(
      'Cristiano está contra las cuerdas... ¡necesitan una remontada urgente!',
      '¡El equipo de Cristiano sufre! Likes y regalos ahora o se complica.',
      'Messi empuja fuerte, Cristiano tiene que reaccionar ya.'
    );
  } else if (b < 0.32 && r > b + 0.1) {
    candidates.push(
      'Messi está al límite... ¡qué presión!',
      '¡Cristiano domina el momento! Messi pide refuerzos.',
      'La barra de Messi tiembla. ¡Apoyen con likes!'
    );
  }

  if (_hpMemory.red < 0.4 && r - _hpMemory.red > 0.1) {
    candidates.push(
      '¡Qué remontada de Cristiano! Esto se prende fuego.',
      'Cristiano revive y la platea enloquece.'
    );
  }
  if (_hpMemory.blue < 0.4 && b - _hpMemory.blue > 0.1) {
    candidates.push(
      '¡Messi revive la pelea! Remontada de locos.',
      'Messi recupera terreno, ¡qué respuesta!'
    );
  }

  if (diff > 0.22) {
    const lead = r > b ? 'Cristiano' : 'Messi';
    const trail = r > b ? 'Messi' : 'Cristiano';
    candidates.push(
      lead + ' va arriba, pero ' + trail + ' todavía puede dar vuelta todo.',
      'Ventaja para ' + lead + '. ¿Aguanta o se viene la remontada?',
      trail + ' está atrás... ¡es el momento de empujar!'
    );
  } else if (diff < 0.1 && Math.random() < 0.2) {
    candidates.push(
      '¡Qué pelea! Nadie suelta el resultado.',
      'Se vive un partidazo, cada like puede cambiar todo.',
      'La batalla está al rojo vivo, ¡no mires para otro lado!'
    );
  }

  candidates.push(
    'Escribí A o 1 para Cristiano, B o 2 para Messi y saltá al combate.',
    'Si te caés, juntá likes y volvé curando la barra.',
    '¡Regalos al rival y likes para tu equipo, vamos!',
    'Esto no para: la arena está llena de acción.',
    '¡Apoyen a su ídolo! Cada interacción suma en vivo.',
    'La platea pide más acción, ¡vamos con todo!'
  );

  _hpMemory.red = r;
  _hpMemory.blue = b;

  const line = pickSpikerLine(candidates);
  if (!line) return;

  io.emit('spiker', {
    lines: [line],
    shake: true,
    doubleMultiplierUntil,
  });
}

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

app.use(express.json({ limit: '32kb' }));
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.get('/admin', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

app.get('/api/leaderboard', (req, res) => {
  res.json({ ok: true, top: topLeaderboard(10), dayKey: dayKey() });
});

function adminAuth(req) {
  const h = req.headers.authorization || '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : req.body?.token;
  return tok === ADMIN_TOKEN;
}

app.post('/admin/api', (req, res) => {
  if (!adminAuth(req)) {
    return res.status(403).json({ ok: false, error: 'Unauthorized' });
  }
  const action = req.body && req.body.action;
  try {
    if (action === 'extendMatch') {
      const ms = Number(req.body.ms) || 60_000;
      matchDurationMs = Math.max(60_000, matchDurationMs + ms);
      io.emit('matchConfig', { matchDurationMs });
      return res.json({ ok: true, matchDurationMs });
    }
    if (action === 'spawnBot') {
      const team = req.body.team === 'blue' ? 'blue' : 'red';
      const nickname = String(req.body.name || 'Support Bot').slice(0, 24);
      io.emit('soldier', {
        team,
        user: {
          nickname,
          uniqueId: 'bot_' + Date.now(),
          avatar: '',
          team,
        },
        fromGift: false,
        bot: true,
      });
      return res.json({ ok: true });
    }
    if (action === 'startBotWave') {
      startBotWave(io, {
        intervalMs: req.body.intervalMs,
        team: req.body.team,
        withDamage: req.body.withDamage === true,
      });
      return res.json({ ok: true, botWave: { ...botWaveConfig } });
    }
    if (action === 'stopBotWave') {
      stopBotWave(true);
      return res.json({ ok: true, botWave: { ...botWaveConfig, wanted: botWaveWanted } });
    }
    if (action === 'powerMode') {
      const ms = Number(req.body.ms) || POWER_DURATION_MS;
      forcePowerMode(io, ms);
      return res.json({ ok: true, until: powerBoost.activeUntil });
    }
    if (action === 'suddenDeath') {
      suddenDeath = true;
      io.emit('suddenDeath', { active: true, damageMult: SUDDEN_DEATH_DAMAGE_MULT });
      return res.json({ ok: true });
    }
    if (action === 'simulateGift') {
      const team = req.body.team === 'blue' ? 'blue' : 'red';
      const diamonds = Math.max(1, Math.min(500, Number(req.body.diamonds) || 1));
      const nickname = String(req.body.name || 'Tester').slice(0, 24);
      const uid = 'sim_' + Date.now();
      userTeams.set(uid, team);
      const fake = {
        user: {
          userId: uid,
          uniqueId: uid,
          nickname,
          profilePictureUrl: '',
        },
        giftName: diamonds <= 1 ? 'Rose' : diamonds < 20 ? 'Heart Me' : 'Universe',
        diamondCount: diamonds,
        repeatCount: 1,
        _mergedDiamonds: diamonds,
      };
      processGiftInternal(fake, io);
      return res.json({ ok: true, team, diamonds, nickname, earnings: buildEarningsSnapshot() });
    }
    if (action === 'getEarnings') {
      return res.json({ ok: true, earnings: buildEarningsSnapshot() });
    }
    if (action === 'resetEarningsSession') {
      liveEarnings.sessionStartedAt = Date.now();
      liveEarnings.diamondsSession = 0;
      liveEarnings.diamondsMatch = 0;
      liveEarnings.giftsSession = 0;
      liveEarnings.giftsMatch = 0;
      liveEarnings.simDiamondsSession = 0;
      liveEarnings.simGiftsSession = 0;
      liveEarnings.lastGiftAt = 0;
      liveEarnings.lastGift = null;
      return res.json({ ok: true, earnings: buildEarningsSnapshot() });
    }
    return res.status(400).json({ ok: false, error: 'Unknown action' });
  } catch (e) {
    return res.status(500).json({ ok: false, error: String(e.message || e) });
  }
});

io.on('connection', (socket) => {
  socket.emit('init', {
    gameState: JSON.parse(JSON.stringify(gameState)),
    powerBoost,
    doubleMultiplierUntil,
    matchDurationMs,
    gameStartedAt: gameState.gameStartedAt,
    bonusPool,
    suddenDeath,
    comboCount,
    leaderboardTop: topLeaderboard(5),
    teamTop: {
      red: topTeamContributors('red', 3),
      blue: topTeamContributors('blue', 3),
    },
    teamTotals: teamMatchTotals(),
    respawnLikesNeeded: RESPAWN_LIKES_NEEDED,
  });

  socket.emit('tiktokStatus', {
    ok: tiktokConn != null,
    msg: tiktokConn ? 'Conectado.' : 'Conectando...',
  });

  socket.on('fighterDown', (payload) => {
    if (!payload) return;
    const uid = String(payload.uniqueId || payload.userId || '');
    if (!uid || uid.startsWith('bot_')) return;
    markFighterDown(uid, payload.team, {
      nickname: payload.nickname,
      avatar: payload.avatar,
      userId: payload.userId || uid,
      uniqueId: uid,
    });
  });

  socket.on('combatVictory', (payload) => {
    if (!payload) return;
    const destroyedTower = payload.destroyedTower === 'blue' ? 'blue' : 'red';
    const winTeam = payload.winner === 'blue' ? 'blue' : 'red';
    if (winTeam === destroyedTower) return;

    if (gameState.running) {
      gameState[destroyedTower].hp = 0;
      gameState.running = false;
      gameState.winner = winTeam;
      const mvp = {
        nickname: winTeam === 'red' ? 'Cristiano' : 'Messi',
        avatar: winTeam === 'red' ? '/assets/ronaldo.jpg' : '/assets/messi.jpg',
        team: winTeam,
      };
      const jpAmount = Math.floor(bonusPool);
      bonusPool = 0;
      stopBotWave(false);
      io.emit('bonusPoolWin', {
        amount: jpAmount,
        winner: mvp,
        mvp,
        winTeam,
      });
      io.emit('gameOver', {
        winner: winTeam,
        destroyedTower,
        mvp,
        gameState: JSON.parse(JSON.stringify(gameState)),
        bonusPoolAmount: jpAmount,
      });
      scheduleGameReset(io);
    }
  });

  socket.on('requestMatchReset', () => {
    if (gameState.running) return;
    // Client asks after winner screen: restart now (do not delay another 8s).
    scheduleGameReset(io, { immediate: true });
  });
});

setInterval(() => spikerTick(io), SPIKER_INTERVAL_MS);

setInterval(() => flushLikes(io), 350);

setInterval(() => {
  if (!gameState.running) return;
  const left = matchDurationMs - (Date.now() - gameState.gameStartedAt);
  if (left <= 60_000 && left > 0 && !last60Announced) {
    last60Announced = true;
    doubleMultiplierUntil = Date.now() + 60_000;
    io.emit('spiker', {
      lines: ['¡Último minuto! Cada apoyo pesa doble.'],
      shake: true,
      doubleMultiplierUntil,
    });
  }
}, 2000);

setInterval(() => {
  if (!gameState.running || suddenDeath) return;
  const elapsed = Date.now() - gameState.gameStartedAt;
  if (elapsed < matchDurationMs) return;
  if (gameState.red.hp <= 0 || gameState.blue.hp <= 0) return;
  if (suddenDeathAnnounced) return;
  suddenDeath = true;
  suddenDeathAnnounced = true;
  io.emit('suddenDeath', { active: true, damageMult: SUDDEN_DEATH_DAMAGE_MULT });
  io.emit('spiker', {
    lines: ['¡Se acabó el tiempo! Ronda final, sube la intensidad.'],
    shake: true,
  });
  broadcastState(io);
}, 2000);

server.listen(PORT, () => {
  console.log(`Tower battle server running at http://localhost:${PORT}`);
  console.log(`Admin panel: http://localhost:${PORT}/admin (token: ADMIN_TOKEN from env or admindev)`);
  if (TIKTOK_USERNAME) {
    console.log(
      `[TikTok] Account to connect: @${TIKTOK_USERNAME}` +
        (TIKTOK_ROOM_ID ? ` (room_id: ${TIKTOK_ROOM_ID.slice(0, 10)}…)` : '')
    );
  }
  connectTikTok(io);
});
