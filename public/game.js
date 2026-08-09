(function () {
  'use strict';

  const EMOJI_BULLETS = ['💥', '⚡', '❤️', '🔥', '✨', '🌟', '💫', '🎯'];

  const socket = io({ transports: ['websocket', 'polling'] });

  const stage = document.getElementById('stage');
  const canvas = document.getElementById('gameCanvas');
  const ctx = canvas.getContext('2d', { alpha: true });
  const giftDropCanvas = document.getElementById('giftDropCanvas');
  const pctx = giftDropCanvas.getContext('2d');

  const hpRed = document.getElementById('hpRed');
  const hpBlue = document.getElementById('hpBlue');
  const powerFill = document.getElementById('powerFill');
  const powerOverlay = document.getElementById('powerOverlay');
  const powerLabel = document.getElementById('powerLabel');
  const giftOverlay = document.getElementById('giftOverlay');
  const giftCaption = document.getElementById('giftCaption');
  const giftPrizeToast = document.getElementById('giftPrizeToast');
  const giftPrizeEmoji = document.getElementById('giftPrizeEmoji');
  const giftPrizeTitle = document.getElementById('giftPrizeTitle');
  const giftPrizeRewards = document.getElementById('giftPrizeRewards');
  let giftPrizeHideTimer = null;
  const welcomeOverlay = document.getElementById('welcomeOverlay');
  const welcomeAvatar = document.getElementById('welcomeAvatar');
  const welcomeTitle = document.getElementById('welcomeTitle');
  const spikerEl = document.getElementById('spiker');
  const mvp = document.getElementById('mvp');
  const mvpAvatar = document.getElementById('mvpAvatar');
  const mvpTitle = document.getElementById('mvpTitle');
  const statusEl = document.getElementById('status');
  const capRed = document.getElementById('capRed');
  const capBlue = document.getElementById('capBlue');
  const viewerBadge = document.getElementById('viewerBadge');
  const critFlashEl = document.getElementById('critFlash');
  const suddenDeathEl = document.getElementById('suddenDeathOverlay');
  const bonusPoolCelebration = document.getElementById('bonusPoolCelebration');
  const bonusPoolCelebrationInner = document.getElementById('bonusPoolCelebrationInner');
  const vipBanner = document.getElementById('vipBanner');
  const leaderboardPanel = document.getElementById('leaderboardPanel');
  const leaderboardList = document.getElementById('leaderboardList');
  const bonusPoolAmountEl = document.getElementById('bonusPoolAmount');
  const comboFill = document.getElementById('comboFill');
  const comboLabel = document.getElementById('comboLabel');
  const topHudEl = document.getElementById('topHud');
  const matchTimerEl = document.getElementById('matchTimer');
  const killFeedEl = document.getElementById('killFeed');
  const teamTopRedEl = document.getElementById('teamTopRed');
  const teamTopBlueEl = document.getElementById('teamTopBlue');
  const captainChipRedEl = document.getElementById('captainChipRed');
  const captainChipBlueEl = document.getElementById('captainChipBlue');
  const teamTotalRedEl = document.getElementById('teamTotalRed');
  const teamTotalBlueEl = document.getElementById('teamTotalBlue');

  
  let hudTopReservePx = 0;

  let W = 360;
  let H = 640;

  let gameStartedAt = Date.now();
  let teamTopState = { red: [], blue: [] };
  let teamTotalsState = { red: 0, blue: 0 };

  let bonusPool = 0;
  let comboCountState = 0;
  let suddenDeathActive = false;
  let matchDurationMs = 5 * 60 * 1000;
  const towerImpactMeter = { red: 0, blue: 0 };
  const towerHealFlash = { red: 0, blue: 0 };
  const TOWER_IMPACT_THRESHOLD = 100;
  const TOWER_IMPACT_GAIN_MULT = 1.0;
  let camZoom = 1;
  let camPanX = 0;
  let camPanY = 0;

  let gameState = {
    red: { hp: 14000, maxHp: 14000, captain: null },
    blue: { hp: 14000, maxHp: 14000, captain: null },
    running: true,
    winner: null,
  };
  let powerProgress = 0;
  let powerUntil = 0;

  const bullets = [];
  const floatTexts = [];
  const likePopTexts = [];
  const likeBridgePulses = [];
  const towerBurstEffects = [];
  const particles = [];
  const soldiers = [];
  const combatShots = [];
  const combatExplosions = [];
  const MAX_COMBAT_SOLDIERS = 12;
  const MAX_COMBAT_SHOTS = 18;
  const MAX_PARTICLES = 28;
  const MAX_EXPLOSIONS = 3;
  const MAX_SMOKES = 10;
  const MAX_FLOATS = 6;
  const MAX_BULLETS = 22;
  const MAX_GIFT_QUEUE = 3;
  const MAX_JOIN_QUEUE = 4;
  const RESPAWN_LIKES_DEFAULT = 100;
  let respawnLikesNeeded = RESPAWN_LIKES_DEFAULT;
  let localVictorySent = false;
  const smokes = [];
  const confetti = [];
  const fireworks = [];
  const welcomeFlies = [];
  let shotSoundBudget = 0;
  let boomSoundBudget = 0;
  let perfHeavy = false;
  let frameSkip = 0;
  let lastWelcomeUiAt = 0;
  let lastLikeFxAt = 0;

  
  const profileImageCache = Object.create(null);
  const MAX_VISIBLE_JOINS = 1;
  const JOIN_SLOT_COUNT = 2;
  const JOIN_SAFE_EDGE = 8;
  const JOIN_MAX_WIDTH_FRAC = 0.42;
  const joinQueue = [];
  const activeJoinParticles = [];

  const imgCache = new Map();
  const giftQueue = [];
  let giftBusy = false;

  const BASE_SHIP_HP = 3200; // ~15s+ con varios rivales disparando
  const MAX_SHIP_HP = 12000;
  const BASE_SHIP_R = 9;
  const MAX_SHIP_R = 20; // hard visual size cap (px radius)
  const MAX_SHIP_SCALE = 2.55;
  const HIT_DAMAGE_MIN = 95;
  const HIT_DAMAGE_SPAN = 45; // ~95–140 ≈ 3–4% de barra base (se nota)
  const HURT_IFRAMES = 12;
  const GIFT_HP_MIN = 1600;
  const GIFT_HP_PER_DIAMOND = 220;
  const GIFT_HP_GAIN_CAP = 4500;

  function loadProfileForJoin(url) {
    return loadImage(url);
  }

  function truncateNickname(s, maxLen) {
    const t = String(s || '');
    if (t.length <= maxLen) return t;
    return t.slice(0, maxLen - 1) + '…';
  }

  function formatDamage(n) {
    const v = Math.floor(Number(n) || 0);
    if (v >= 1_000_000) return (v / 1_000_000).toFixed(1).replace(/\.0$/, '') + 'M';
    if (v >= 10_000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
    if (v >= 1000) return (v / 1000).toFixed(1) + 'k';
    return String(v);
  }

  
  function getJoinSlotCenterYs() {
    const minY = hudTopReservePx + 14;
    const maxY = H - 52;
    const boxHalf = 21;
    const minCenter = minY + boxHalf;
    const maxCenter = maxY - boxHalf;
    const ys = [];
    if (maxCenter <= minCenter) {
      const mid = (minY + maxY) * 0.5;
      const step = 12;
      for (let s = 0; s < JOIN_SLOT_COUNT; s++) {
        ys.push(mid + (s - (JOIN_SLOT_COUNT - 1) / 2) * step);
      }
      return ys;
    }
    for (let s = 0; s < JOIN_SLOT_COUNT; s++) {
      const t = JOIN_SLOT_COUNT === 1 ? 0.5 : s / (JOIN_SLOT_COUNT - 1);
      ys.push(minCenter + (maxCenter - minCenter) * t);
    }
    return ys;
  }

  function computeJoinBoxMetrics(nickname, c, gPre) {
    const g = gPre || towerGeom();
    const betweenW = Math.max(56, g.blue.x - (g.red.x + g.red.w) - 2 * JOIN_SAFE_EDGE);
    const maxW = Math.max(88, Math.min(W * JOIN_MAX_WIDTH_FRAC, betweenW - JOIN_SAFE_EDGE));
    const maxChars = betweenW < 130 ? 14 : betweenW < 180 ? 18 : 22;
    const name = truncateNickname(nickname, maxChars);
    c.font = 'bold 13px Segoe UI, system-ui, -apple-system, sans-serif';
    const textW = c.measureText(name).width;
    const avatarR = Math.min(14, W * 0.038);
    const padL = 8;
    const padR = 8;
    const gapText = 8;
    const boxH = Math.max(avatarR * 2 + 8, 36);
    let boxW = padL + avatarR * 2 + gapText + textW + padR;
    if (boxW > maxW) {
      boxW = maxW;
    }
    return {
      name: name,
      textW: textW,
      avatarR: avatarR,
      padL: padL,
      padR: padR,
      gapText: gapText,
      boxW: boxW,
      boxH: boxH,
    };
  }

  function tryDrainJoinQueue() {
    while (activeJoinParticles.length < MAX_VISIBLE_JOINS && joinQueue.length > 0) {
      const used = new Set();
      for (let j = 0; j < activeJoinParticles.length; j++) {
        used.add(activeJoinParticles[j].slotIndex);
      }
      let slot = -1;
      for (let s = 0; s < JOIN_SLOT_COUNT; s++) {
        if (!used.has(s)) {
          slot = s;
          break;
        }
      }
      if (slot < 0) break;

      const item = joinQueue.shift();
      const ys = getJoinSlotCenterYs();
      const slotY = ys[slot];

      const p = {
        uniqueId: item.uniqueId || '',
        nickname: item.nickname || 'Player',
        profilePictureUrl: item.profilePictureUrl || '',
        img: null,
        slotIndex: slot,
        slotY: slotY,
        born: performance.now(),
        enteringMs: 220,
        waitingMs: 1000,
        exitingMs: 260,
        state: 'entering',
        alpha: 0,
        boxX: 0,
      };

      activeJoinParticles.push(p);

      loadProfileForJoin(item.profilePictureUrl || '').then(function (img) {
        for (let k = 0; k < activeJoinParticles.length; k++) {
          if (activeJoinParticles[k] === p) {
            activeJoinParticles[k].img = img;
            break;
          }
        }
      });
    }
  }

  function updateAndDrawJoinParticles(c) {
    tryDrainJoinQueue();

    const gCached = towerGeom();
    const slotYs = getJoinSlotCenterYs();
    for (let sj = 0; sj < activeJoinParticles.length; sj++) {
      const jp = activeJoinParticles[sj];
      if (jp.slotIndex >= 0 && jp.slotIndex < slotYs.length) {
        jp.slotY = slotYs[jp.slotIndex];
      }
    }

    const now = performance.now();
    const metricsFont = 'bold 13px Segoe UI, system-ui, -apple-system, sans-serif';

    for (let i = activeJoinParticles.length - 1; i >= 0; i--) {
      const p = activeJoinParticles[i];
      const elapsed = now - p.born;
      const enterEnd = p.enteringMs;
      const waitEnd = enterEnd + p.waitingMs;
      const exitEnd = waitEnd + p.exitingMs;

      c.font = metricsFont;
      const m = computeJoinBoxMetrics(p.nickname, c, gCached);
      const boxW = m.boxW;
      const boxH = m.boxH;
      const slotY = p.slotY;
      const boxY = slotY - boxH / 2;

      const padH = 5;
      const leftBound = gCached.red.x + gCached.red.w + padH;
      const rightBound = gCached.blue.x - padH;
      const arenaMidX = (gCached.red.x + gCached.red.w + gCached.blue.x) * 0.5;
      let targetX = arenaMidX - boxW * 0.5;
      if (targetX < leftBound) targetX = leftBound;
      if (targetX + boxW > rightBound) targetX = Math.max(leftBound, rightBound - boxW);
      const enterX = -boxW - 24;
      const exitX = W + boxW + 24;

      if (elapsed < enterEnd) {
        p.state = 'entering';
        const t = elapsed / enterEnd;
        const e = 1 - Math.pow(1 - t, 3);
        p.boxX = enterX + (targetX - enterX) * e;
        p.alpha = e;
      } else if (elapsed < waitEnd) {
        p.state = 'waiting';
        p.boxX = targetX;
        p.alpha = 1;
      } else if (elapsed < exitEnd) {
        p.state = 'exiting';
        const u = (elapsed - waitEnd) / p.exitingMs;
        p.boxX = targetX + (exitX - targetX) * (u * u);
        p.alpha = 1 - u * u;
      } else {
        activeJoinParticles.splice(i, 1);
        continue;
      }

      const r = m.avatarR;
      const cx = p.boxX + m.padL + r;
      const cy = slotY;
      const pulse = 0.5 + 0.5 * Math.sin(now * 0.01 + i * 0.7);

      c.save();
      c.globalAlpha = p.alpha;

      const cardGrad = c.createLinearGradient(p.boxX, boxY, p.boxX + boxW, boxY + boxH);
      cardGrad.addColorStop(0, 'rgba(16, 10, 34, 0.82)');
      cardGrad.addColorStop(1, 'rgba(11, 26, 44, 0.82)');
      c.fillStyle = cardGrad;
      if (typeof c.roundRect === 'function') {
        c.beginPath();
        c.roundRect(p.boxX, boxY, boxW, boxH, 10);
        c.fill();
      } else {
        c.fillRect(p.boxX, boxY, boxW, boxH);
      }
      c.strokeStyle = 'rgba(255,255,255,0.24)';
      c.lineWidth = 1;
      if (typeof c.roundRect === 'function') {
        c.beginPath();
        c.roundRect(p.boxX, boxY, boxW, boxH, 10);
        c.stroke();
      }

      const shineX = p.boxX + ((now * 0.05 + i * 31) % (boxW + 34)) - 24;
      const shine = c.createLinearGradient(shineX, boxY, shineX + 24, boxY);
      shine.addColorStop(0, 'rgba(255,255,255,0)');
      shine.addColorStop(0.5, 'rgba(255,255,255,0.18)');
      shine.addColorStop(1, 'rgba(255,255,255,0)');
      c.fillStyle = shine;
      c.fillRect(p.boxX, boxY, boxW, boxH);

      c.save();
      c.strokeStyle = 'rgba(255,255,255,' + (0.16 + pulse * 0.2) + ')';
      c.lineWidth = 2;
      c.beginPath();
      c.arc(cx, cy, r + 3, 0, Math.PI * 2);
      c.stroke();
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.clip();
      if (p.img) {
        c.drawImage(p.img, cx - r, cy - r, r * 2, r * 2);
      } else {
        c.fillStyle = 'rgba(90,70,120,0.95)';
        c.beginPath();
        c.arc(cx, cy, r, 0, Math.PI * 2);
        c.fill();
      }
      c.restore();

      c.strokeStyle = 'rgba(255,255,255,0.45)';
      c.lineWidth = 1.5;
      c.beginPath();
      c.arc(cx, cy, r, 0, Math.PI * 2);
      c.stroke();

      const badgeW = 24;
      const badgeH = 11;
      const badgeX = p.boxX + boxW - badgeW - 6;
      const badgeY = boxY + 4;
      c.fillStyle = 'rgba(118, 246, 255, 0.9)';
      if (typeof c.roundRect === 'function') {
        c.beginPath();
        c.roundRect(badgeX, badgeY, badgeW, badgeH, 6);
        c.fill();
      } else {
        c.fillRect(badgeX, badgeY, badgeW, badgeH);
      }
      c.font = '700 8px Segoe UI, sans-serif';
      c.fillStyle = '#072231';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('NEW', badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.5);

      const textX = p.boxX + m.padL + r * 2 + m.gapText;
      c.textAlign = 'left';
      c.textBaseline = 'middle';
      c.font = metricsFont;
      c.fillStyle = '#ffffff';
      c.shadowColor = 'rgba(0,0,0,0.75)';
      c.shadowBlur = 3;
      const maxTextW = p.boxX + boxW - m.padR - textX;
      let drawName = m.name;
      if (c.measureText(drawName).width > maxTextW && maxTextW > 20) {
        while (drawName.length > 2 && c.measureText(drawName + '…').width > maxTextW) {
          drawName = drawName.slice(0, -1);
        }
        drawName += '…';
      }
      c.fillText(drawName, textX, cy);
      c.shadowBlur = 0;

      c.restore();
    }
  }

  function loadImage(url) {
    if (!url) return Promise.resolve(null);
    const key = String(url);
    if (imgCache.has(key)) return imgCache.get(key);
    const p = new Promise(function (resolve) {
      const im = new Image();
      // Do NOT set crossOrigin — TikTok CDN usually fails CORS and then
      // the avatar never loads. Drawing without CORS is fine (no export).
      im.onload = function () {
        resolve(im);
      };
      im.onerror = function () {
        imgCache.delete(key);
        resolve(null);
      };
      im.src = key;
    });
    imgCache.set(key, p);
    return p;
  }

  function resize() {
    const r = stage.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, perfHeavy ? 1.25 : 1.5);
    W = Math.floor(r.width);
    H = Math.floor(r.height);
    if (topHudEl && H > 0) {
      const rHud = topHudEl.getBoundingClientRect();
      const measured = Math.ceil(Math.max(0, rHud.bottom - r.top) + 10);
      hudTopReservePx = Math.floor(
        Math.max(H * 0.1, Math.min(H * 0.22, measured || H * 0.14))
      );
    } else {
      hudTopReservePx = Math.floor(H * 0.34);
    }
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const pr = giftOverlay.getBoundingClientRect();
    const pw = Math.max(200, Math.floor(pr.width));
    const ph = Math.max(200, Math.floor(pr.height * 0.72));
    giftDropCanvas.width = pw * dpr;
    giftDropCanvas.height = ph * dpr;
    giftDropCanvas.style.width = pw + 'px';
    giftDropCanvas.style.height = ph + 'px';
    pctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    giftDropLogicalW = pw;
    giftDropLogicalH = ph;
    const ysJoin = getJoinSlotCenterYs();
    for (let j = 0; j < activeJoinParticles.length; j++) {
      const jp = activeJoinParticles[j];
      if (jp.slotIndex >= 0 && jp.slotIndex < ysJoin.length) {
        jp.slotY = ysJoin[jp.slotIndex];
      }
    }
  }

  let giftDropLogicalW = 360;
  let giftDropLogicalH = 400;

  window.addEventListener('resize', resize);
  new ResizeObserver(resize).observe(stage);
  if (topHudEl) {
    new ResizeObserver(resize).observe(topHudEl);
  }

  
  function towerGeom() {
    const marginX = Math.max(8, W * 0.03);
    const bottomReserve = Math.max(48, H * 0.1);
    const playTop = Math.max(H * 0.07, hudTopReservePx + 10);
    const bandEnd = H - bottomReserve;
    const bandH = Math.max(0, bandEnd - playTop);

    // Smaller portraits = more arena space + less pixel fill under load
    const tw = Math.min(W * 0.24, (W - 2 * marginX - 20) * 0.36);
    const th = Math.min(H * 0.28, Math.max(tw * 1.22, H * 0.18));
    const y = playTop + Math.max(0, (bandH - th) * 0.08);

    const red = {
      x: marginX,
      y: y,
      w: tw,
      h: th,
      cx: marginX + tw / 2,
      cy: y + th / 2,
    };
    const blue = {
      x: W - marginX - tw,
      y: y,
      w: tw,
      h: th,
      cx: W - marginX - tw / 2,
      cy: y + th / 2,
    };
    return { red, blue, tw, th };
  }

  function hpRatio(side) {
    const g = gameState[side];
    if (!g || !g.maxHp) return 1;
    return Math.max(0, Math.min(1, g.hp / g.maxHp));
  }

  function renderMiniCaptain(el, cap) {
    if (!el) return;
    if (cap && cap.userId) {
      el.classList.add('on');
      el.innerHTML =
        '<span class="cup">👑</span><img alt="" src="' +
        (cap.avatar || '') +
        '" /><span class="name">' +
        truncateNickname(cap.nickname || '', 11) +
        '</span>';
    } else {
      el.classList.remove('on');
      el.innerHTML = '<span class="cup">👑</span><span class="name">—</span>';
    }
  }

  function fillMiniTeamEl(ol, entries) {
    if (!ol) return;
    ol.innerHTML = '';
    (entries || []).forEach(function (e, i) {
      const li = document.createElement('li');
      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = i + 1 + '.';
      const img = document.createElement('img');
      img.src = e.avatar || '';
      img.alt = '';
      const nick = document.createElement('span');
      nick.className = 'nick';
      nick.textContent = truncateNickname(e.nickname || '', 12);
      const dmg = document.createElement('span');
      dmg.className = 'dmg';
      const d = e.damage != null ? e.damage : e.coins;
      dmg.textContent = d != null ? formatDamage(d) : '';
      li.appendChild(rank);
      li.appendChild(img);
      li.appendChild(nick);
      li.appendChild(dmg);
      ol.appendChild(li);
    });
  }

  function renderTeamTotals() {
    if (teamTotalRedEl) {
      teamTotalRedEl.textContent =
        'Σ ' + formatDamage(teamTotalsState.red) + ' pts';
    }
    if (teamTotalBlueEl) {
      teamTotalBlueEl.textContent =
        'Σ ' + formatDamage(teamTotalsState.blue) + ' pts';
    }
  }

  function renderTeamTop() {
    fillMiniTeamEl(teamTopRedEl, teamTopState.red);
    fillMiniTeamEl(teamTopBlueEl, teamTopState.blue);
    renderTeamTotals();
  }

  function updateMatchTimer() {
    if (!matchTimerEl) return;
    if (!gameState.running) {
      matchTimerEl.textContent = '—';
      matchTimerEl.classList.remove('sd');
      return;
    }
    if (suddenDeathActive) {
      matchTimerEl.textContent = 'FINAL';
      matchTimerEl.classList.add('sd');
      return;
    }
    matchTimerEl.classList.remove('sd');
    const left = Math.max(0, matchDurationMs - (Date.now() - gameStartedAt));
    const s = Math.floor(left / 1000);
    const m = Math.floor(s / 60);
    const sec = s % 60;
    matchTimerEl.textContent = String(m).padStart(2, '0') + ':' + String(sec).padStart(2, '0');
  }

  function pushKillFeed(ev) {
    if (!killFeedEl || !ev || !ev.killFeed) return;
    const k = ev.killFeed;
    const line = document.createElement('div');
    line.className = 'kill-feed-line' + (ev.isCrit ? ' crit' : '');
    const giftBit =
      (k.giftEmoji || ev.giftEmoji || '🎁') +
      ' ' +
      (k.giftName || ev.giftName || 'Regalo');
    line.textContent =
      (k.nickname || 'Fan') +
      ' ' +
      giftBit +
      ' → ' +
      (k.targetLabel || '') +
      '  -' +
      Math.floor(k.damage || ev.damage || 0) +
      (ev.isCrit ? ' · CRIT' : '');
    killFeedEl.insertBefore(line, killFeedEl.firstChild);
    while (killFeedEl.children.length > 6) {
      killFeedEl.removeChild(killFeedEl.lastChild);
    }
  }

  function updateHud() {
    if (hpRed) hpRed.style.transform = 'scaleX(' + hpRatio('red') + ')';
    if (hpBlue) hpBlue.style.transform = 'scaleX(' + hpRatio('blue') + ')';
    if (powerFill) powerFill.style.width = Math.min(100, powerProgress) + '%';
    if (bonusPoolAmountEl) {
      bonusPoolAmountEl.textContent = String(Math.floor(bonusPool));
    }
    if (comboFill && comboLabel) {
      const step = Math.min(5, Math.max(0, comboCountState));
      comboFill.style.width = (step / 5) * 100 + '%';
      comboLabel.textContent = step + ' / 5' + (step >= 5 ? ' ⚡ bonus' : '');
    }
    const now = Date.now();
    const powerOn = now < powerUntil;
    powerOverlay.classList.toggle('on', powerOn);
    if (powerOn) {
      const s = Math.max(0, Math.ceil((powerUntil - now) / 1000));
      powerLabel.textContent = '⚡ MODO PODER! EFECTO DOBLE - ' + s + ' s';
    } else {
      powerLabel.textContent = '⚡ BARRA DE PODER — LIKES E INTERACCIÓN';
    }

    const rc = gameState.red && gameState.red.captain;
    const bc = gameState.blue && gameState.blue.captain;
    if (capRed) {
      if (rc && rc.userId) {
        capRed.style.opacity = 1;
        capRed.innerHTML =
          '<span>👑</span><img alt="" src="' +
          (rc.avatar || '') +
          '" />' +
          (rc.nickname || '');
      } else {
        capRed.style.opacity = 0;
        capRed.innerHTML = '';
      }
    }
    if (capBlue) {
      if (bc && bc.userId) {
        capBlue.style.opacity = 1;
        capBlue.innerHTML =
          (bc.nickname || '') +
          '<img alt="" src="' +
          (bc.avatar || '') +
          '" /><span>👑</span>';
      } else {
        capBlue.style.opacity = 0;
        capBlue.innerHTML = '';
      }
    }

    renderMiniCaptain(captainChipRedEl, rc);
    renderMiniCaptain(captainChipBlueEl, bc);

    if (stage) {
      stage.classList.toggle('sudden-death-pulse', suddenDeathActive);
    }
    if (suddenDeathEl) {
      suddenDeathEl.classList.toggle('on', suddenDeathActive);
      suddenDeathEl.setAttribute('aria-hidden', suddenDeathActive ? 'false' : 'true');
    }
  }

  let sharedAudioContext = null;
  let audioUnlocked = false;
  let pendingVipChime = false;
  const pendingSpikerTts = [];
  const soundBtn = document.getElementById('soundBtn');
  
  const ENABLE_SPIKER_TTS = true;
  let lastAnnounceAt = 0;
  let lastHpRatio = { red: 1, blue: 1 };

  
  function getSharedAudioContext() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    if (!sharedAudioContext) {
      try {
        sharedAudioContext = new Ctx();
      } catch (_) {
        return null;
      }
    }
    return sharedAudioContext;
  }

  function markSoundReady() {
    audioUnlocked = true;
    if (soundBtn) soundBtn.classList.add('on');
  }

  function flushPendingSpikerTts() {
    if (!pendingSpikerTts.length) return;
    const last = pendingSpikerTts[pendingSpikerTts.length - 1];
    pendingSpikerTts.length = 0;
    speakSpikerLinesImmediate(last);
  }

  function pickSpanishVoice() {
    if (!('speechSynthesis' in window)) return null;
    const voices = speechSynthesis.getVoices() || [];
    const score = function (v) {
      const name = String(v.name || '').toLowerCase();
      const lang = String(v.lang || '').toLowerCase();
      let s = 0;
      if (lang.indexOf('es') === 0) s += 10;
      if (lang === 'es-ar' || lang === 'es-mx' || lang === 'es-us') s += 8;
      if (lang === 'es-es') s += 5;
      if (name.indexOf('google') >= 0) s += 20;
      if (name.indexOf('español') >= 0 || name.indexOf('spanish') >= 0) s += 6;
      if (name.indexOf('latina') >= 0 || name.indexOf('mexico') >= 0) s += 4;
      if (name.indexOf('natural') >= 0 || name.indexOf('neural') >= 0) s += 3;
      return s;
    };
    let best = null;
    let bestScore = -1;
    for (let i = 0; i < voices.length; i++) {
      const sc = score(voices[i]);
      if (sc > bestScore) {
        bestScore = sc;
        best = voices[i];
      }
    }
    return bestScore >= 10 ? best : null;
  }

  function speakSpikerLinesImmediate(lines) {
    if (!ENABLE_SPIKER_TTS) return;
    if (!lines || !lines.length || !('speechSynthesis' in window)) return;
    try {
      speechSynthesis.cancel();
      const text = lines.join('! ');
      const u = new SpeechSynthesisUtterance(text);
      const voice = pickSpanishVoice();
      if (voice) {
        u.voice = voice;
        u.lang = voice.lang || 'es-US';
      } else {
        u.lang = 'es-US';
      }
      // Chrome: más ritmo y energía de relator
      u.rate = suddenDeathActive ? 1.28 : 1.18;
      u.pitch = 1.22;
      u.volume = 1;
      speechSynthesis.speak(u);
    } catch (_) {}
  }

  function announceLine(text, force) {
    if (!text) return;
    const now = Date.now();
    if (!force && now - lastAnnounceAt < 9000) return;
    lastAnnounceAt = now;
    showSpiker([text]);
  }

  function unlockAudioPlayback() {
    if (audioUnlocked && sharedAudioContext && sharedAudioContext.state === 'running') {
      if (soundBtn) soundBtn.classList.add('on');
      return;
    }
    const ac = getSharedAudioContext();
    if (!ac) {
      markSoundReady();
      return;
    }
    const already = audioUnlocked;
    const finish = function () {
      markSoundReady();
      flushPendingSpikerTts();
      if (pendingVipChime) {
        pendingVipChime = false;
        playVipChimeNow();
      }
      if (!already) {
        shotSoundBudget = 2;
        boomSoundBudget = 1;
        playShotSound('red');
      }
    };
    if (ac.state === 'suspended') {
      ac.resume().then(finish).catch(finish);
    } else {
      finish();
    }
  }

  function setupAudioUnlockListeners() {
    const onFirstInteraction = function () {
      unlockAudioPlayback();
    };
    window.addEventListener('pointerdown', onFirstInteraction, { passive: true });
    window.addEventListener('keydown', onFirstInteraction);
    window.addEventListener('touchstart', onFirstInteraction, { passive: true });
    window.addEventListener('click', onFirstInteraction);
    if (stage) stage.addEventListener('pointerdown', onFirstInteraction, { passive: true });
    if (stage) stage.addEventListener('touchstart', onFirstInteraction, { passive: true });
    if (soundBtn) {
      soundBtn.addEventListener('click', function (e) {
        e.preventDefault();
        e.stopPropagation();
        unlockAudioPlayback();
      });
    }
  }

  function playVipChimeNow() {
    const ac = getSharedAudioContext();
    if (!ac || !audioUnlocked) return;
    function runOsc() {
      try {
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(523, ac.currentTime);
        o.frequency.exponentialRampToValueAtTime(784, ac.currentTime + 0.12);
        g.gain.setValueAtTime(0.22, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.01, ac.currentTime + 0.35);
        o.connect(g);
        g.connect(ac.destination);
        o.start();
        o.stop(ac.currentTime + 0.35);
      } catch (_) {}
    }
    if (ac.state === 'suspended') {
      ac.resume().then(runOsc).catch(runOsc);
    } else {
      runOsc();
    }
  }

  function playVipChime() {
    if (!audioUnlocked) {
      pendingVipChime = true;
      return;
    }
    playVipChimeNow();
  }

  function playShotSound(team) {
    if (!audioUnlocked || shotSoundBudget <= 0) return;
    shotSoundBudget -= 1;
    const ac = getSharedAudioContext();
    if (!ac) return;
    try {
      if (ac.state === 'suspended') ac.resume().catch(function () {});
      const t0 = ac.currentTime;
      const o = ac.createOscillator();
      const o2 = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'square';
      o2.type = 'sawtooth';
      const base = team === 'red' ? 920 : 700;
      o.frequency.setValueAtTime(base, t0);
      o.frequency.exponentialRampToValueAtTime(base * 0.35, t0 + 0.09);
      o2.frequency.setValueAtTime(base * 1.5, t0);
      o2.frequency.exponentialRampToValueAtTime(base * 0.5, t0 + 0.08);
      g.gain.setValueAtTime(0.16, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.1);
      o.connect(g);
      o2.connect(g);
      g.connect(ac.destination);
      o.start(t0);
      o2.start(t0);
      o.stop(t0 + 0.11);
      o2.stop(t0 + 0.11);
    } catch (_) {}
  }

  function playExplosionSound(force) {
    if (!audioUnlocked) return;
    if (!force && boomSoundBudget <= 0) return;
    if (!force) boomSoundBudget -= 1;
    else boomSoundBudget = Math.max(0, boomSoundBudget - 1);
    const ac = getSharedAudioContext();
    if (!ac) return;
    try {
      if (ac.state === 'suspended') ac.resume().catch(function () {});
      const t0 = ac.currentTime;
      const dur = force ? 0.42 : 0.34;
      const buffer = ac.createBuffer(1, Math.floor(ac.sampleRate * dur), ac.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) {
        const env = 1 - i / data.length;
        data[i] = (Math.random() * 2 - 1) * env * env;
      }
      const src = ac.createBufferSource();
      src.buffer = buffer;
      const filter = ac.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(force ? 3200 : 2800, t0);
      filter.frequency.exponentialRampToValueAtTime(140, t0 + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(force ? 0.55 : 0.42, t0);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
      const thump = ac.createOscillator();
      const thumpG = ac.createGain();
      thump.type = 'sine';
      thump.frequency.setValueAtTime(force ? 150 : 130, t0);
      thump.frequency.exponentialRampToValueAtTime(32, t0 + 0.26);
      thumpG.gain.setValueAtTime(force ? 0.38 : 0.28, t0);
      thumpG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.28);
      const crack = ac.createOscillator();
      const crackG = ac.createGain();
      crack.type = 'square';
      crack.frequency.setValueAtTime(480, t0);
      crack.frequency.exponentialRampToValueAtTime(80, t0 + 0.1);
      crackG.gain.setValueAtTime(force ? 0.12 : 0.08, t0);
      crackG.gain.exponentialRampToValueAtTime(0.001, t0 + 0.11);
      src.connect(filter);
      filter.connect(g);
      g.connect(ac.destination);
      thump.connect(thumpG);
      thumpG.connect(ac.destination);
      crack.connect(crackG);
      crackG.connect(ac.destination);
      src.start(t0);
      thump.start(t0);
      thump.stop(t0 + 0.3);
      crack.start(t0);
      crack.stop(t0 + 0.12);
    } catch (_) {}
  }

  function speakSpikerLines(lines) {
    if (!ENABLE_SPIKER_TTS) return;
    if (!lines || !lines.length || !('speechSynthesis' in window)) return;
    if (!audioUnlocked) {
      pendingSpikerTts.push(lines.slice());
      return;
    }
    speakSpikerLinesImmediate(lines);
  }

  function flashCrit() {
    if (!critFlashEl) return;
    critFlashEl.classList.add('on');
    setTimeout(function () {
      critFlashEl.classList.remove('on');
    }, 80);
  }

  function spawnTowerSparks(cx, cy, count) {
    let n = Math.min(80, count | 0);
    if (perfHeavy) n = Math.min(n, 6);
    else n = Math.min(n, 16);
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 2 + Math.random() * 5;
      particles.push({
        x: cx + (Math.random() - 0.5) * 24,
        y: cy + (Math.random() - 0.5) * 16,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 1.2,
        r: 0.8 + Math.random() * 2.2,
        c: Math.random() < 0.5 ? 'rgba(255,230,120,' : 'rgba(255,100,200,',
        life: 0.85 + Math.random() * 0.15,
      });
    }
  }

  function bumpCameraToTower(targetTower, strength) {
    const g = towerGeom();
    const tr = targetTower === 'red' ? g.red : g.blue;
    const s = strength || 1;
    camZoom = Math.min(1.14, camZoom + 0.06 * s);
    camPanX += (tr.cx - W * 0.5) * 0.08 * s;
    camPanY += (tr.cy - H * 0.5) * 0.06 * s;
  }

  function resolveGiftEmoji(ev) {
    if (ev && ev.giftEmoji) return ev.giftEmoji;
    const n = String((ev && (ev.giftName || ev.giftLabel)) || '').toLowerCase();
    if (n.indexOf('rose') >= 0 || n.indexOf('rosa') >= 0) return '🌹';
    if (n.indexOf('heart') >= 0 || n.indexOf('amor') >= 0) return '💖';
    const d = (ev && ev.giftDiamondTotal) || 0;
    if (d <= 1) return '🌹';
    if (d < 10) return '🎁';
    if (d < 100) return '💎';
    return '👑';
  }

  function spawnGiftBarrage(ev) {
    const g = towerGeom();
    const fromTeam = ev.team === 'blue' ? 'blue' : 'red';
    const target = ev.targetTower === 'blue' ? 'blue' : 'red';
    const from = fromTeam === 'red' ? g.red : g.blue;
    const to = target === 'red' ? g.red : g.blue;
    const emoji = resolveGiftEmoji(ev);
    const diamonds = Math.max(1, ev.giftDiamondTotal || 1);
    const count = perfHeavy
      ? Math.min(8, 4 + Math.min(4, diamonds))
      : Math.min(16, 6 + Math.min(8, diamonds));
    const sizeBase = diamonds <= 1 ? 20 : diamonds < 20 ? 24 : 30;

    for (let i = 0; i < count; i++) {
      const sx = from.cx + (Math.random() - 0.5) * from.w * 0.85;
      const sy = from.cy + (Math.random() - 0.5) * from.h * 0.7;
      const tx = to.cx + (Math.random() - 0.5) * to.w * 0.7;
      const ty = to.cy + (Math.random() - 0.5) * to.h * 0.55;
      bullets.push({
        emoji: emoji,
        sx: sx,
        sy: sy,
        tx: tx,
        ty: ty,
        t: Math.random() * 0.15,
        spd: 0.028 + Math.random() * 0.03,
        size: sizeBase + Math.random() * 8,
        gift: true,
      });
    }

    if (!perfHeavy) {
      for (let j = 0; j < Math.min(6, 2 + diamonds); j++) {
        bullets.push({
          emoji: emoji,
          sx: to.cx + (Math.random() - 0.5) * Math.max(80, to.w * 1.4),
          sy: -20 - Math.random() * 80,
          tx: to.cx + (Math.random() - 0.5) * to.w * 0.9,
          ty: to.cy + (Math.random() - 0.5) * to.h * 0.5,
          t: 0,
          spd: 0.03 + Math.random() * 0.03,
          size: sizeBase * 0.85 + Math.random() * 8,
          gift: true,
        });
      }
    }
    if (bullets.length > MAX_BULLETS) bullets.splice(0, bullets.length - MAX_BULLETS);
  }

  function spawnEmojiBurst(count, fromTeam) {
    const g = towerGeom();
    const hardCap = perfHeavy ? 6 : 14;
    const n = Math.min(hardCap, Math.max(1, count | 0));
    for (let i = 0; i < n; i++) {
      const team = Math.random() < 0.5 ? 'red' : 'blue';
      const from = team === 'red' ? g.red : g.blue;
      const to = team === 'red' ? g.blue : g.red;
      const sx = from.cx + (Math.random() - 0.5) * from.w * 0.7;
      const sy = from.cy + (Math.random() - 0.5) * from.h * 0.5;
      const tx = to.cx + (Math.random() - 0.5) * to.w * 0.8;
      const ty = to.cy + (Math.random() - 0.5) * to.h * 0.5;
      bullets.push({
        emoji: EMOJI_BULLETS[(Math.random() * EMOJI_BULLETS.length) | 0],
        sx,
        sy,
        tx,
        ty,
        t: Math.random() * 0.2,
        spd: 0.02 + Math.random() * 0.04,
      });
    }
  }

  function spawnFloat(targetTower, text, crit) {
    const g = towerGeom();
    const tr = targetTower === 'red' ? g.red : g.blue;
    const x = tr.cx + (Math.random() - 0.5) * tr.w * 0.5;
    const y = tr.y + tr.h * 0.2;
    const teamColor = targetTower === 'red' ? '#ff9ec9' : '#9ffff8';
    floatTexts.push({
      x,
      y,
      text,
      crit: !!crit,
      teamColor: teamColor,
      vy: -1.1 - Math.random() * 0.5,
      vx: (Math.random() - 0.5) * 1.0,
      a: 1,
    });
  }

  function spawnLikePops(count) {
    const n = Math.max(1, Math.min(3, Math.ceil((count || 1) / 80)));
    const centerX = W * 0.5;
    const minY = Math.max(hudTopReservePx + 18, H * 0.22);
    const maxY = Math.min(H * 0.4, minY + 70);
    const laneStep = Math.max(16, (maxY - minY) / 3);
    const laneBase = [minY, minY + laneStep, minY + laneStep * 2];
    for (let i = 0; i < n; i++) {
      const lane = laneBase[i % laneBase.length];
      const x = Math.max(84, Math.min(W - 84, centerX + (Math.random() - 0.5) * 90));
      const y = Math.max(minY, Math.min(maxY, lane + (Math.random() - 0.5) * 8));
      likePopTexts.push({
        x,
        y,
        text: '👍 +' + count + ' likes',
        born: performance.now(),
        vy: -0.22 - Math.random() * 0.16,
        vx: (Math.random() - 0.5) * 0.12,
        a: 1,
      });
    }
  }

  function spawnLikeBridgePulse(count) {
    const g = towerGeom();
    const intensity = Math.max(2, Math.min(8, Math.ceil((count || 1) / 60)));
    const yMid = Math.max(hudTopReservePx + 20, Math.min(H * 0.56, g.red.y + g.red.h + 6));
    for (let i = 0; i < intensity; i++) {
      const fromLeft = i % 2 === 0;
      const from = fromLeft ? g.red : g.blue;
      const to = fromLeft ? g.blue : g.red;
      likeBridgePulses.push({
        sx: from.cx,
        sy: yMid + (Math.random() - 0.5) * 18,
        tx: to.cx,
        ty: yMid + (Math.random() - 0.5) * 18,
        t: Math.random() * 0.12,
        spd: 0.02 + Math.random() * 0.015,
        size: 13 + Math.random() * 4,
        emoji: fromLeft ? '💗' : '✨',
        color: fromLeft ? 'rgba(255,120,180,0.95)' : 'rgba(120,245,255,0.95)',
        trail: fromLeft ? 'rgba(255,120,180,0.55)' : 'rgba(120,245,255,0.55)',
        life: 1,
      });
    }
  }

  function triggerTowerBurst(side) {
    const g = towerGeom();
    const t = side === 'red' ? g.red : g.blue;
    const cx = t.cx;
    const cy = t.y + t.h * 0.55;
    towerBurstEffects.push({
      side,
      born: performance.now(),
      durationMs: 520,
      sx: cx,
      sy: cy,
    });
    bumpCameraToTower(side, 1.2);
    spawnTowerSparks(cx, cy, 70);
    spawnExplosion(cx, cy, 420);
  }

  function addTowerImpact(targetTower, damage) {
    const key = targetTower === 'red' ? 'red' : 'blue';
    const rawGain = Math.min(26, Math.max(5, Math.floor((damage || 0) / 750)));
    const gain = Math.max(1, Math.round(rawGain * TOWER_IMPACT_GAIN_MULT));
    towerImpactMeter[key] = Math.min(TOWER_IMPACT_THRESHOLD, towerImpactMeter[key] + gain);
    if (towerImpactMeter[key] >= TOWER_IMPACT_THRESHOLD) {
      towerImpactMeter[key] = 0;
      triggerTowerBurst(key);
    }
  }

  function spawnExplosion(x, y, power) {
    const base = perfHeavy ? 8 : 18;
    const n = Math.min(perfHeavy ? 12 : 28, base + Math.min(10, ((power | 0) / 80) | 0));
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = 1.5 + Math.random() * (5 + Math.min(4, power * 0.008));
      particles.push({
        x,
        y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 0.8,
        r: 1.2 + Math.random() * 2,
        c: Math.random() < 0.5 ? 'rgba(255,200,80,' : 'rgba(255,60,140,',
        life: 1,
      });
    }
    if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
  }

  function drawBackground() {
    const t = performance.now() * 0.001;
    if (perfHeavy) {
      ctx.fillStyle = suddenDeathActive ? 'rgba(70,12,24,0.5)' : 'rgba(40,18,55,0.42)';
      ctx.fillRect(0, 0, W, H);
      return;
    }
    const grd = ctx.createLinearGradient(0, 0, W, H);
    if (suddenDeathActive) {
      grd.addColorStop(0, 'rgba(120,20,40,0.55)');
      grd.addColorStop(0.45, 'rgba(80,10,25,0.45)');
      grd.addColorStop(1, 'rgba(40,5,15,0.5)');
    } else {
      grd.addColorStop(0, 'rgba(255,200,230,0.38)');
      grd.addColorStop(0.45, 'rgba(180,120,255,0.22)');
      grd.addColorStop(1, 'rgba(120,255,240,0.32)');
    }
    ctx.fillStyle = grd;
    ctx.fillRect(0, 0, W, H);

    const powerOn = Date.now() < powerUntil;
    if (powerOn && !suddenDeathActive) {
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      const pulse = 0.35 + Math.sin(t * 4) * 0.12;
      const rg = ctx.createRadialGradient(W * 0.5, H * 0.15, 0, W * 0.5, H * 0.35, H * 0.6);
      rg.addColorStop(0, 'rgba(255, 240, 120, ' + pulse + ')');
      rg.addColorStop(1, 'rgba(255, 200, 80, 0)');
      ctx.fillStyle = rg;
      ctx.fillRect(0, 0, W, H);
      ctx.strokeStyle = 'rgba(255,255,220,0.35)';
      ctx.lineWidth = 2;
      for (let i = 0; i < 5; i++) {
        const x0 = ((t * 80 + i * 97) % (W + 80)) - 40;
        ctx.beginPath();
        ctx.moveTo(x0, 0);
        ctx.lineTo(x0 + (i % 2 === 0 ? 30 : -25), H * (0.35 + (i % 3) * 0.08));
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = suddenDeathActive ? 0.1 : 0.14;
    for (let i = 0; i < 18; i++) {
      ctx.fillStyle = suddenDeathActive ? '#ffaaaa' : '#fff';
      ctx.beginPath();
      ctx.arc((i * 73) % W, (i * 41 + t * 20) % H, 2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  const towerPortraits = { red: null, blue: null };
  const TOWER_NAMES = { red: 'CRISTIANO', blue: 'MESSI' };
  loadImage('/assets/ronaldo.jpg').then(function (im) {
    towerPortraits.red = im;
  });
  loadImage('/assets/messi.jpg').then(function (im) {
    towerPortraits.blue = im;
  });

  // Cover-crop portrait focusing on the face (upper third).
  function drawCoverPortrait(img, dx, dy, dw, dh, focusY) {
    if (!img) return;
    const iw = img.width || 1;
    const ih = img.height || 1;
    const target = dw / Math.max(1, dh);
    let sw;
    let sh;
    if (iw / ih > target) {
      sh = ih;
      sw = ih * target;
    } else {
      sw = iw;
      sh = iw / target;
    }
    const fy = focusY == null ? 0.22 : focusY;
    const sx = Math.max(0, (iw - sw) * 0.5);
    const sy = Math.max(0, Math.min(ih - sh, (ih - sh) * fy));
    ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  }

  function drawTower(side) {
    const g = towerGeom();
    const t = side === 'red' ? g.red : g.blue;
    const ratio = hpRatio(side);
    const dmg = 1 - ratio;
    const col1 = side === 'red' ? '#c9184a' : '#008b8b';
    const col2 = side === 'red' ? '#ff5c9a' : '#2ee6dc';
    const frame = side === 'red' ? '#ff7eb3' : '#7ef9ff';
    const img = towerPortraits[side];
    const x = t.x;
    const y = t.y;
    const w = t.w;
    const h = t.h;

    ctx.save();
    if (!perfHeavy) {
      ctx.shadowColor = side === 'red' ? 'rgba(255,60,130,0.65)' : 'rgba(0,220,200,0.65)';
      ctx.shadowBlur = 18;
    }

    const r = Math.min(22, w * 0.14);
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.fillStyle = col1;
    ctx.fill();
    ctx.shadowBlur = 0;

    ctx.save();
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x + 3, y + 3, w - 6, h - 6, Math.max(10, r - 2));
    } else {
      ctx.rect(x + 3, y + 3, w - 6, h - 6);
    }
    ctx.clip();

    if (img) {
      drawCoverPortrait(img, x + 3, y + 3, w - 6, h - 6, side === 'red' ? 0.18 : 0.2);
      const fade = ctx.createLinearGradient(x, y + h * 0.55, x, y + h);
      fade.addColorStop(0, 'rgba(0,0,0,0)');
      fade.addColorStop(0.55, 'rgba(0,0,0,0.25)');
      fade.addColorStop(1, 'rgba(0,0,0,0.72)');
      ctx.fillStyle = fade;
      ctx.fillRect(x, y + h * 0.5, w, h * 0.5);
      const topFade = ctx.createLinearGradient(x, y, x, y + h * 0.28);
      topFade.addColorStop(0, 'rgba(0,0,0,0.45)');
      topFade.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = topFade;
      ctx.fillRect(x, y, w, h * 0.28);
    } else {
      const gfill = ctx.createLinearGradient(x, y, x + w, y + h);
      gfill.addColorStop(0, col1);
      gfill.addColorStop(1, col2);
      ctx.fillStyle = gfill;
      ctx.fillRect(x, y, w, h);
    }

    if (dmg > 0.05) {
      ctx.fillStyle = 'rgba(20,0,10,' + Math.min(0.45, dmg * 0.55) + ')';
      ctx.fillRect(x, y, w, h);
    }
    ctx.restore();

    ctx.strokeStyle = frame;
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    if (typeof ctx.roundRect === 'function') {
      ctx.roundRect(x, y, w, h, r);
    } else {
      ctx.rect(x, y, w, h);
    }
    ctx.stroke();

    const cta = side === 'red' ? 'COMENTA A o 1' : 'COMENTA B o 2';
    const ctaSize = Math.max(16, Math.min(30, w * 0.2));
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '900 ' + ctaSize + 'px Impact, Haettenschweiler, Arial Black, sans-serif';
    ctx.lineWidth = Math.max(3, ctaSize * 0.15);
    ctx.strokeStyle = 'rgba(0,0,0,0.9)';
    ctx.fillStyle = '#fff';
    ctx.strokeText(cta, t.cx, y + 10);
    ctx.fillText(cta, t.cx, y + 10);
    ctx.font = '800 ' + Math.max(11, ctaSize * 0.45) + 'px Segoe UI, system-ui, sans-serif';
    ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.lineWidth = 2.5;
    ctx.fillStyle = side === 'red' ? '#ffd0e4' : '#c8ffff';
    ctx.strokeText(TOWER_NAMES[side], t.cx, y + 10 + ctaSize + 2);
    ctx.fillText(TOWER_NAMES[side], t.cx, y + 10 + ctaSize + 2);
    ctx.restore();

    const barH = 11;
    const barY = y + h - 28;
    const flash = towerHealFlash[side] || 0;
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(x + 8, barY, w - 16, barH);
    ctx.fillStyle = side === 'red' ? '#ff5a9a' : '#5af0ff';
    ctx.fillRect(x + 8, barY, Math.max(0, (w - 16) * ratio), barH);
    if (flash > 0) {
      ctx.fillStyle = 'rgba(180,255,140,' + flash * 0.75 + ')';
      ctx.fillRect(x + 8, barY, Math.max(0, (w - 16) * ratio), barH);
      ctx.strokeStyle = 'rgba(200,255,160,' + flash + ')';
      ctx.lineWidth = 2;
      ctx.strokeRect(x + 6, barY - 2, w - 12, barH + 4);
    }

    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.font = 'bold 11px Segoe UI, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(TOWER_NAMES[side], t.cx, y + h - 12);

    ctx.restore();
  }

  function drawBullets() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.t += b.spd;
      if (b.t >= 1) {
        bullets.splice(i, 1);
        continue;
      }
      const x = b.sx + (b.tx - b.sx) * b.t;
      const y = b.sy + (b.ty - b.sy) * b.t;
      const sz = b.size || 22;
      ctx.save();
      if (b.gift) {
        ctx.shadowColor = 'rgba(255,80,160,0.85)';
        ctx.shadowBlur = 12;
        const wobble = Math.sin(b.t * 18 + i) * 3;
        ctx.font = Math.floor(sz) + 'px Segoe UI Emoji, Apple Color Emoji';
        ctx.fillText(b.emoji, x + wobble, y);
      } else {
        ctx.font = '22px Segoe UI Emoji, Apple Color Emoji';
        ctx.fillText(b.emoji, x, y);
      }
      ctx.restore();
    }
  }

  function drawFloats() {
    ctx.textAlign = 'center';
    for (let i = floatTexts.length - 1; i >= 0; i--) {
      const f = floatTexts[i];
      f.x += f.vx;
      f.y += f.vy;
      f.a -= 0.012;
      if (f.a <= 0) {
        floatTexts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, f.a);
      ctx.font = (f.crit ? '900 28px' : '800 23px') + ' Segoe UI, sans-serif';
      ctx.fillStyle = f.crit ? '#fff59d' : f.teamColor || '#fff';
      ctx.shadowColor = f.crit ? '#ff2d78' : 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = f.crit ? 14 : 6;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  function drawLikePops() {
    ctx.textAlign = 'center';
    for (let i = likePopTexts.length - 1; i >= 0; i--) {
      const f = likePopTexts[i];
      const age = performance.now() - (f.born || 0);
      const hold = age < 280;
      if (!hold) {
        f.x += f.vx;
        f.y += f.vy;
      }
      f.a -= hold ? 0.005 : 0.009;
      if (f.a <= 0) {
        likePopTexts.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, f.a);
      ctx.font = '800 18px Segoe UI, sans-serif';
      ctx.fillStyle = '#d8fff8';
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 6;
      ctx.fillText(f.text, f.x, f.y);
      ctx.restore();
    }
  }

  function drawLikeBridgePulses() {
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let i = likeBridgePulses.length - 1; i >= 0; i--) {
      const p = likeBridgePulses[i];
      p.t += p.spd * 1.35;
      p.life -= 0.011;
      if (p.t >= 1 || p.life <= 0) {
        likeBridgePulses.splice(i, 1);
        continue;
      }
      const x = p.sx + (p.tx - p.sx) * p.t;
      const y = p.sy + (p.ty - p.sy) * p.t;
      const t0 = Math.max(0, p.t - 0.08);
      const px = p.sx + (p.tx - p.sx) * t0;
      const py = p.sy + (p.ty - p.sy) * t0;
      ctx.save();
      ctx.globalAlpha = Math.max(0, p.life);
      ctx.strokeStyle = p.trail;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(x, y);
      ctx.stroke();
      ctx.font = '900 ' + Math.floor(p.size) + 'px Segoe UI Emoji, Apple Color Emoji';
      ctx.fillStyle = p.color;
      ctx.shadowColor = p.color;
      ctx.shadowBlur = 9;
      ctx.fillText(p.emoji, x, y);
      ctx.restore();
    }
  }

  function drawTowerBurstEffects() {
    const now = performance.now();
    for (let i = towerBurstEffects.length - 1; i >= 0; i--) {
      const e = towerBurstEffects[i];
      const p = (now - e.born) / e.durationMs;
      if (p >= 1) {
        towerBurstEffects.splice(i, 1);
        continue;
      }
      const inPhase = Math.min(1, p / 0.58);
      const ex = inPhase < 1 ? 1 - Math.pow(1 - inPhase, 3) : 1;
      const tx = W * 0.5;
      const ty = Math.max(hudTopReservePx + 86, H * 0.52);
      const x = e.sx + (tx - e.sx) * ex;
      const y = e.sy + (ty - e.sy) * ex;
      const baseR = 14 + 54 * ex;
      const core = e.side === 'red' ? 'rgba(255,100,160,' : 'rgba(110,235,255,';
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.fillStyle = core + (0.35 + (1 - p) * 0.3) + ')';
      ctx.beginPath();
      ctx.arc(x, y, baseR, 0, Math.PI * 2);
      ctx.fill();
      if (p > 0.58) {
        const q = (p - 0.58) / 0.42;
        const rr = baseR + q * 95;
        ctx.strokeStyle = core + (0.65 * (1 - q)) + ')';
        ctx.lineWidth = 4 + (1 - q) * 2;
        ctx.beginPath();
        ctx.arc(x, y, rr, 0, Math.PI * 2);
        ctx.stroke();
        ctx.font = '900 32px Segoe UI Emoji, Apple Color Emoji';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = 'rgba(255,255,255,' + (0.95 - q * 0.7) + ')';
        ctx.fillText('💥', x, y);
      }
      ctx.restore();
    }
  }

  function drawParticles() {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx;
      p.y += p.vy;
      p.vy += p.fire ? -0.04 : 0.12;
      if (p.fire) p.vx *= 0.98;
      p.life -= p.fire ? 0.02 : 0.014;
      if (p.life <= 0) {
        particles.splice(i, 1);
        continue;
      }
      ctx.fillStyle = p.c + p.life * 0.9 + ')';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSmokes() {
    for (let i = smokes.length - 1; i >= 0; i--) {
      const s = smokes[i];
      s.x += s.vx;
      s.y += s.vy;
      s.a -= 0.007;
      s.r += 0.3;
      if (s.a <= 0) {
        smokes.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalAlpha = s.a;
      const g = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.r);
      g.addColorStop(0, 'rgba(40,20,60,0.45)');
      g.addColorStop(1, 'rgba(10,5,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function combatArena() {
    const top = Math.max(hudTopReservePx + 6, H * 0.08);
    const bottom = H - Math.max(78, H * 0.12);
    return {
      left: Math.max(4, W * 0.02),
      right: Math.min(W - 4, W * 0.98),
      top: top,
      bottom: bottom,
      midX: W * 0.5,
      midY: (top + bottom) * 0.5,
    };
  }

  // Keep Cristiano (red) left / Messi (blue) right — no mid-field crossing.
  function teamLane(team, a) {
    const gap = Math.max(22, W * 0.035);
    if (team === 'red') {
      return { left: a.left, right: a.midX - gap, midFight: a.midX - gap - 12 };
    }
    return { left: a.midX + gap, right: a.right, midFight: a.midX + gap + 12 };
  }

  function spawnCombatSoldier(team, nick, img, meta) {
    if (!gameState.running) return -1;
    if (soldiers.length >= MAX_COMBAT_SOLDIERS) {
      let removeIdx = -1;
      // 1) sacar bots primero
      for (let i = 0; i < soldiers.length; i++) {
        if (soldiers[i].isBot) {
          removeIdx = i;
          break;
        }
      }
      // 2) si no hay bots, sacar al de menos poder de donación (no donors tanky)
      if (removeIdx < 0) {
        let worst = Infinity;
        for (let i = 0; i < soldiers.length; i++) {
          const p = soldiers[i].giftPower || 0;
          if (p < worst) {
            worst = p;
            removeIdx = i;
          }
        }
      }
      if (removeIdx < 0) removeIdx = 0;
      soldiers.splice(removeIdx, 1);
    }
    const a = combatArena();
    const lane = teamLane(team, a);
    const spanX = Math.max(20, lane.right - lane.left);
    const spanY = a.bottom - a.top;
    const x = lane.left + spanX * (0.12 + Math.random() * 0.7);
    const y = a.top + spanY * (0.06 + Math.random() * 0.88);
    const dir = team === 'red' ? 1 : -1;
    const uid = (meta && (meta.uniqueId || meta.userId)) || '';
    soldiers.push({
      team: team,
      nickname: nick || '',
      label: nick || '',
      uniqueId: uid,
      userId: (meta && meta.userId) || uid,
      isBot: !!(meta && meta.bot) || String(uid).indexOf('bot_') === 0,
      epoch: fightEpoch,
      x: x,
      y: y,
      vx: dir * (1.6 + Math.random() * 2.2) + (Math.random() - 0.5) * 1.4,
      vy: (Math.random() - 0.5) * 3.2,
      hp: BASE_SHIP_HP,
      maxHp: BASE_SHIP_HP,
      fireCd: 18 + Math.floor(Math.random() * 30),
      bob: Math.random() * Math.PI * 2,
      wander: Math.random() * Math.PI * 2,
      radius: BASE_SHIP_R,
      hitRadius: BASE_SHIP_R,
      visualScale: 1,
      growPulse: 0,
      facing: team === 'red' ? 0 : Math.PI,
      img: img || null,
      hitFlash: 0,
      hurtCd: 0,
      hpChip: 1,
      alive: true,
      seekTick: soldiers.length & 1,
      giftPower: 0,
      armor: 0,
    });
    return soldiers.length - 1;
  }

  function findSoldierByUser(uid, nick, team) {
    for (let i = 0; i < soldiers.length; i++) {
      const s = soldiers[i];
      if (!s.alive || (s.epoch != null && s.epoch !== fightEpoch)) continue;
      if (team && s.team !== team) continue;
      if (uid && (s.uniqueId === uid || s.userId === uid)) return s;
      if (nick && s.nickname === nick) return s;
    }
    return null;
  }

  function applySoldierAvatar(unit, avatarUrl) {
    if (!unit || !avatarUrl) return;
    loadImage(avatarUrl).then(function (im) {
      if (im && unit.alive) unit.img = im;
    });
  }

  /** Grow ship + HP when donor gifts. Radius hard-capped at MAX_SHIP_R (20px). */
  function boostSoldierFromGift(user, diamonds, team) {
    const uid = (user && (user.uniqueId || user.userId)) || '';
    const nick = (user && user.nickname) || '';
    let unit = findSoldierByUser(uid, nick, team);
    if (!unit) {
      const idx = spawnCombatSoldier(team, nick, null, {
        uniqueId: uid,
        userId: (user && user.userId) || uid,
        bot: false,
      });
      if (idx < 0) return null;
      unit = soldiers[idx];
    }
    applySoldierAvatar(unit, user && user.avatar);

    const d = Math.max(1, Number(diamonds) || 1);
    // Donar = mucho más tanky que el resto (no solo crecer visual).
    const hpGain = Math.min(GIFT_HP_GAIN_CAP, GIFT_HP_MIN + Math.floor(d * GIFT_HP_PER_DIAMOND));
    const beforeHp = unit.hp | 0;
    unit.maxHp = Math.min(MAX_SHIP_HP, Math.max(unit.maxHp || BASE_SHIP_HP, BASE_SHIP_HP) + hpGain);
    unit.hp = Math.min(unit.maxHp, unit.hp + hpGain);
    unit.hpChip = Math.max(0, Math.min(1, unit.hp / unit.maxHp));
    // Armadura extra: los donors absorben menos daño por hit.
    unit.armor = Math.min(0.55, (unit.armor || 0) + 0.1 + Math.min(0.25, d * 0.03));
    const grow = Math.min(7, 3 + d * 0.85);
    unit.radius = Math.min(MAX_SHIP_R, (unit.radius || BASE_SHIP_R) + grow);
    // Hitbox crece menos que el visual → no se vuelven imanes de balas
    unit.hitRadius = Math.min(14, BASE_SHIP_R + (unit.radius - BASE_SHIP_R) * 0.35);
    unit.visualScale = Math.min(
      MAX_SHIP_SCALE,
      (unit.visualScale || 1) + 0.28 + Math.min(0.55, d * 0.1)
    );
    unit.giftPower = (unit.giftPower || 0) + d;
    unit.hitFlash = 1;
    unit.growPulse = 1;
    unit.lastHpGain = Math.max(0, (unit.hp | 0) - beforeHp);
    floatTexts.push({
      x: unit.x,
      y: unit.y - (unit.radius || BASE_SHIP_R) - 10,
      text: '+' + unit.lastHpGain + ' HP',
      crit: true,
      teamColor: '#ffe08a',
      vy: -1.6,
      vx: (Math.random() - 0.5) * 0.4,
      a: 1,
    });
    return unit;
  }

  function showGiftPrizeToast(ev, unit) {
    if (!giftPrizeToast || !giftPrizeTitle || !giftPrizeRewards) return;
    const emoji = resolveGiftEmoji(ev);
    const nick = (ev.user && ev.user.nickname) || 'Fan';
    const giftName = ev.giftName || (emoji === '🌹' ? 'Rosa' : 'Regalo');
    const mult = Math.max(1, Number(ev.totalMultiplier) || 1);
    const dmg = Math.floor(ev.damage || 0);
    const hpGain = unit && unit.lastHpGain != null ? unit.lastHpGain : 0;
    const sizePx = unit ? Math.round(unit.radius || BASE_SHIP_R) : BASE_SHIP_R;
    const bits = [
      '×' + (Math.round(mult * 10) / 10),
      '-' + dmg + ' rival',
      '+' + hpGain + ' vida',
      'HP ' + (unit ? Math.ceil(unit.hp) : '?'),
      'nave ' + sizePx + 'px',
    ];
    if (unit && unit.armor > 0.05) {
      bits.push('armor ' + Math.round(unit.armor * 100) + '%');
    }
    if (ev.isCrit) bits.push('CRIT');
    if (ev.doubleBonus) bits.push('DOBLE');
    if (giftPrizeEmoji) giftPrizeEmoji.textContent = emoji;
    giftPrizeTitle.textContent = nick + ' · ' + emoji + ' ' + giftName;
    giftPrizeRewards.textContent = 'Premio: ' + bits.join(' · ');
    giftPrizeToast.classList.add('show');
    giftPrizeToast.setAttribute('aria-hidden', 'false');
    if (giftPrizeHideTimer) clearTimeout(giftPrizeHideTimer);
    giftPrizeHideTimer = setTimeout(function () {
      giftPrizeToast.classList.remove('show');
      giftPrizeToast.setAttribute('aria-hidden', 'true');
    }, 2800);
  }

  function trimFxArrays() {
    if (particles.length > MAX_PARTICLES) particles.splice(0, particles.length - MAX_PARTICLES);
    if (combatShots.length > MAX_COMBAT_SHOTS) combatShots.splice(0, combatShots.length - MAX_COMBAT_SHOTS);
    if (combatExplosions.length > MAX_EXPLOSIONS) {
      combatExplosions.splice(0, combatExplosions.length - MAX_EXPLOSIONS);
    }
    if (smokes.length > MAX_SMOKES) smokes.splice(0, smokes.length - MAX_SMOKES);
    if (floatTexts.length > MAX_FLOATS) floatTexts.splice(0, floatTexts.length - MAX_FLOATS);
    if (bullets.length > MAX_BULLETS) bullets.splice(0, bullets.length - MAX_BULLETS);
    if (confetti.length > 80) confetti.splice(0, confetti.length - 80);
    if (fireworks.length > 60) fireworks.splice(0, fireworks.length - 60);
  }

  function winnerPortraitUrl(team) {
    return team === 'blue' ? '/assets/messi.jpg' : '/assets/ronaldo.jpg';
  }

  let victoryResetTimer1 = null;
  let victoryResetTimer2 = null;
  let fightEpoch = 0;

  function clearAllFighters() {
    soldiers.length = 0;
    combatShots.length = 0;
    combatExplosions.length = 0;
  }

  function stopNarrator() {
    try {
      if ('speechSynthesis' in window) speechSynthesis.cancel();
    } catch (_) {}
    pendingSpikerTts.length = 0;
  }

  function hardResetArena() {
    fightEpoch += 1;
    clearAllFighters();
    particles.length = 0;
    smokes.length = 0;
    floatTexts.length = 0;
    bullets.length = 0;
    confetti.length = 0;
    fireworks.length = 0;
    likePopTexts.length = 0;
    likeBridgePulses.length = 0;
    towerBurstEffects.length = 0;
    welcomeFlies.length = 0;
  }

  function clearVictoryTimers() {
    if (victoryResetTimer1) clearTimeout(victoryResetTimer1);
    if (victoryResetTimer2) clearTimeout(victoryResetTimer2);
    victoryResetTimer1 = null;
    victoryResetTimer2 = null;
  }

  function ingestGameState(gs, force) {
    if (!gs) return;
    const incomingStart = Number(gs.gameStartedAt) || 0;
    const currentStart = Number(gameStartedAt) || 0;
    // Ignore stale snapshots from a previous match after we already restarted.
    if (
      !force &&
      currentStart &&
      incomingStart &&
      incomingStart < currentStart &&
      gs.running === false
    ) {
      return;
    }
    gameState = gs;
    if (gs.gameStartedAt != null) gameStartedAt = gs.gameStartedAt;
  }

  function beginNewMatchFromServer(p) {
    clearVictoryTimers();
    stopNarrator();
    const gs = (p && p.gameState) || null;
    if (gs) {
      gameState = gs;
      if (gs.gameStartedAt != null) gameStartedAt = gs.gameStartedAt;
      else gameStartedAt = Date.now();
    } else {
      gameState = {
        red: { hp: 14000, maxHp: 14000, captain: null },
        blue: { hp: 14000, maxHp: 14000, captain: null },
        running: true,
        winner: null,
        gameStartedAt: Date.now(),
      };
      gameStartedAt = gameState.gameStartedAt;
    }
    gameState.running = true;
    gameState.winner = null;
    powerProgress = 0;
    powerUntil = 0;
    towerImpactMeter.red = 0;
    towerImpactMeter.blue = 0;
    towerHealFlash.red = 0;
    towerHealFlash.blue = 0;
    suddenDeathActive = false;
    localVictorySent = false;
    hardResetArena();
    if (mvp) mvp.classList.remove('show');
    if (bonusPoolCelebration) bonusPoolCelebration.classList.remove('show');
    if (p && p.teamTop) teamTopState = p.teamTop;
    if (p && p.teamTotals) teamTotalsState = p.teamTotals;
    renderTeamTop();
    if (p && p.leaderboardTop && p.leaderboardTop.length) {
      showLeaderboardBrief(p.leaderboardTop);
    }
    if (p && p.bonusPool != null) bonusPool = p.bonusPool;
    updateHud();
  }

  function announceVictory(winnerTeam) {
    const winName = winnerTeam === 'red' ? 'Cristiano' : 'Messi';
    const loseName = winnerTeam === 'red' ? 'Messi' : 'Cristiano';
    const lines = [
      '¡Victoria para ' + winName + '! ¡Se lleva la batalla!',
      '¡' + winName + ' gana esta batalla contra ' + loseName + '!',
      '¡Qué final! ' + winName + ' se corona ganador!',
    ];
    const line = lines[(Math.random() * lines.length) | 0];
    lastAnnounceAt = Date.now();
    showSpiker([line]);
    // Force TTS even if cooldown / previous cancel
    setTimeout(function () {
      speakSpikerLinesImmediate([line]);
    }, 120);
  }

  function launchFireworkRocket(x, hue) {
    fireworks.push({
      kind: 'rocket',
      x: x,
      y: H + 8,
      vx: (Math.random() - 0.5) * 1.8,
      vy: -(7.5 + Math.random() * 4.5),
      hue: hue,
      targetY: H * (0.18 + Math.random() * 0.35),
      trail: [],
    });
  }

  function burstFirework(x, y, hue) {
    const n = 42 + ((Math.random() * 18) | 0);
    for (let i = 0; i < n; i++) {
      const ang = (Math.PI * 2 * i) / n + Math.random() * 0.2;
      const sp = 1.6 + Math.random() * 4.2;
      fireworks.push({
        kind: 'spark',
        x: x,
        y: y,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp,
        life: 0.85 + Math.random() * 0.35,
        r: 1.4 + Math.random() * 2.2,
        hue: hue + (Math.random() - 0.5) * 40,
      });
    }
    for (let j = 0; j < 10; j++) {
      particles.push({
        x: x,
        y: y,
        vx: (Math.random() - 0.5) * 3,
        vy: (Math.random() - 0.5) * 3 - 1,
        r: 2 + Math.random() * 3,
        c: 'rgba(255,230,140,',
        life: 0.5 + Math.random() * 0.3,
        fire: true,
      });
    }
    playExplosionSound(true);
  }

  function spawnVictoryFireworks(winnerTeam) {
    const baseHue = winnerTeam === 'red' ? 340 : 185;
    for (let i = 0; i < 14; i++) {
      (function (idx) {
        setTimeout(function () {
          if (gameState.running) return;
          const x = W * (0.12 + Math.random() * 0.76);
          const hue = baseHue + (Math.random() - 0.5) * 70 + (idx % 3) * 25;
          launchFireworkRocket(x, hue);
        }, idx * 160);
      })(i);
    }
    // Extra mid-show bursts
    setTimeout(function () {
      if (gameState.running) return;
      for (let k = 0; k < 4; k++) {
        burstFirework(W * (0.2 + Math.random() * 0.6), H * (0.22 + Math.random() * 0.25), baseHue + k * 30);
      }
    }, 900);
  }

  function updateAndDrawFireworks() {
    for (let i = fireworks.length - 1; i >= 0; i--) {
      const f = fireworks[i];
      if (f.kind === 'rocket') {
        f.trail.push({ x: f.x, y: f.y, a: 1 });
        if (f.trail.length > 10) f.trail.shift();
        f.x += f.vx;
        f.y += f.vy;
        f.vy += 0.06;
        for (let t = 0; t < f.trail.length; t++) {
          const tr = f.trail[t];
          tr.a -= 0.08;
          ctx.fillStyle = 'hsla(' + f.hue + ',100%,70%,' + Math.max(0, tr.a) + ')';
          ctx.beginPath();
          ctx.arc(tr.x, tr.y, 2, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.fillStyle = '#fff6c8';
        ctx.beginPath();
        ctx.arc(f.x, f.y, 3, 0, Math.PI * 2);
        ctx.fill();
        if (f.y <= f.targetY || f.vy >= -0.5) {
          fireworks.splice(i, 1);
          burstFirework(f.x, f.y, f.hue);
        }
        continue;
      }
      // spark
      f.x += f.vx;
      f.y += f.vy;
      f.vx *= 0.985;
      f.vy *= 0.985;
      f.vy += 0.035;
      f.life -= 0.016;
      if (f.life <= 0) {
        fireworks.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = 'hsla(' + f.hue + ',100%,' + (55 + f.life * 30) + '%,' + f.life + ')';
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r * f.life, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function showWinnerOverlay(winnerTeam, subtitle) {
    const winName = winnerTeam === 'red' ? 'CRISTIANO' : 'MESSI';
    const loseName = winnerTeam === 'red' ? 'MESSI' : 'CRISTIANO';
    mvp.classList.add('show');
    mvpAvatar.src = winnerPortraitUrl(winnerTeam);
    mvpAvatar.alt = winName;
    mvpTitle.textContent =
      subtitle || ('¡' + winName + ' gana la batalla contra ' + loseName + '!');
    for (let i = 0; i < 160; i++) {
      confetti.push({
        x: Math.random() * W,
        y: -10 - Math.random() * 100,
        vy: 3 + Math.random() * 5,
        vx: (Math.random() - 0.5) * 3,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.15,
        w: 6 + Math.random() * 8,
        h: 4 + Math.random() * 5,
        hue: Math.random() * 360,
      });
    }
    spawnVictoryFireworks(winnerTeam);
    announceVictory(winnerTeam);
  }

  function showCombatVictory(winner, destroyedTower, mvpUser) {
    if (localVictorySent) return;
    localVictorySent = true;
    gameState.running = false;
    gameState.winner = winner;
    updateHud();
    hardResetArena();
    stopNarrator();
    showWinnerOverlay(winner);
    playExplosionSound(true);
    playExplosionSound(true);
    socket.emit('combatVictory', {
      winner: winner,
      destroyedTower: destroyedTower,
      mvp: {
        nickname: winner === 'red' ? 'Cristiano' : 'Messi',
        avatar: winnerPortraitUrl(winner),
        team: winner,
      },
    });
    clearVictoryTimers();
    // After winner screen, ask server to restart for real (server restarts immediately).
    victoryResetTimer1 = setTimeout(function () {
      if (!gameState.running) socket.emit('requestMatchReset');
    }, 6500);
    // Safety net if the first request was missed.
    victoryResetTimer2 = setTimeout(function () {
      if (!gameState.running) socket.emit('requestMatchReset');
    }, 11000);
  }

  function maybeAnnounceHpSwing() {
    if (!gameState || !gameState.running) return;
    const r = hpRatio('red');
    const b = hpRatio('blue');
    const prevR = lastHpRatio.red;
    const prevB = lastHpRatio.blue;
    lastHpRatio = { red: r, blue: b };

    if (prevR < 0.4 && r - prevR > 0.08) {
      announceLine('¡Increíble! Cristiano está remontando con fuerza.');
    } else if (prevB < 0.4 && b - prevB > 0.08) {
      announceLine('¡Qué locura! El equipo de Messi está remontando.');
    } else if (r < 0.2 && prevR >= 0.2) {
      announceLine('Cristiano está al borde. ¡Necesitan apoyo ya!');
    } else if (b < 0.2 && prevB >= 0.2) {
      announceLine('Messi tiembla. ¡Likes y regalos ahora!');
    }
  }

  function applyTowerHealLocal(team, heal, nickname) {
    if (!gameState.running) return;
    const key = team === 'blue' ? 'blue' : 'red';
    const side = gameState[key];
    if (!side) return;
    const before = side.hp;
    side.hp = Math.min(side.maxHp || 14000, side.hp + Math.max(0, heal | 0));
    const gained = Math.floor(side.hp - before);
    if (gained <= 0) return;
    towerHealFlash[key] = 1;
    spawnFloat(key, '+' + gained, true);
    updateHud();
    maybeAnnounceHpSwing();
    const who = nickname ? nickname + ' ' : '';
    const label = key === 'red' ? 'Cristiano' : 'Messi';
    announceLine(who + 'refuerza a ' + label + '. ¡La barra sube!');
  }

  function applyCombatKillToTower(victimTeam, killerTeam, mvp) {
    if (!gameState.running) return;
    const targetTower = victimTeam === 'red' ? 'red' : 'blue';
    const dmg = 180 + Math.floor(Math.random() * 120);
    const side = gameState[targetTower];
    if (!side) return;
    side.hp = Math.max(0, (side.hp || 0) - dmg);
    spawnFloat(targetTower, '-' + dmg, dmg >= 250);
    const g = towerGeom();
    const tr = targetTower === 'red' ? g.red : g.blue;
    spawnTowerSparks(tr.cx, tr.cy, 12);
    bumpCameraToTower(targetTower, 0.85);
    updateHud();
    maybeAnnounceHpSwing();
    if (side.hp <= 0) {
      showCombatVictory(killerTeam, targetTower, mvp);
    }
  }

  function drawPlaneUnit(s, simple) {
    const body = s.team === 'red' ? '#ff4d8d' : '#3ad8ff';
    const wing = s.team === 'red' ? '#ff9ec4' : '#9af0ff';
    const flash = s.hitFlash > 0;
    const lifeRatio = Math.max(0, Math.min(1, s.hp / (s.maxHp || BASE_SHIP_HP)));
    const burning = !simple && lifeRatio < 0.45;
    const r = Math.max(BASE_SHIP_R * 0.85, Math.min(MAX_SHIP_R, s.radius || BASE_SHIP_R));
    if (s.growPulse > 0) s.growPulse = Math.max(0, s.growPulse - 0.04);
    const pulse = 1 + (s.growPulse || 0) * 0.35;
    const sizeMul = Math.max(r / BASE_SHIP_R, s.visualScale || 1) * pulse;
    const sc = (simple ? 0.7 : 0.82) * sizeMul;
    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.rotate(s.facing);
    ctx.scale(sc, sc);
    if (flash) ctx.globalAlpha = 0.55 + s.hitFlash * 0.45;

    ctx.fillStyle = wing;
    ctx.beginPath();
    ctx.moveTo(-2, 0);
    ctx.lineTo(-7, -11);
    ctx.lineTo(8, -8);
    ctx.lineTo(3, 0);
    ctx.lineTo(8, 8);
    ctx.lineTo(-7, 11);
    ctx.closePath();
    ctx.fill();

    ctx.fillStyle = body;
    ctx.beginPath();
    ctx.ellipse(1, 0, 11, 4.6, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(9, 0);
    ctx.lineTo(16, -2.4);
    ctx.lineTo(16, 2.4);
    ctx.closePath();
    ctx.fill();

    if (!simple) {
      const tNow = performance.now() * 0.02;
      const eng = 3 + Math.sin(tNow + s.bob) * 1.2 + (burning ? 2 : 0);
      ctx.fillStyle = 'rgba(255,200,80,0.85)';
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.lineTo(-12 - eng, -1.6);
      ctx.lineTo(-12 - eng * 0.7, 0);
      ctx.lineTo(-12 - eng, 1.6);
      ctx.closePath();
      ctx.fill();
      if (burning) {
        drawWingFireLocal(-2, -9, 1 - lifeRatio, tNow);
        drawWingFireLocal(-2, 9, 1 - lifeRatio, tNow + 1.7);
      }
    }
    ctx.restore();

    // Avatar upright — scales with gift power (capped ~20px)
    const cr = Math.max(6, Math.min(MAX_SHIP_R, r * 0.95 * pulse));
    ctx.save();
    ctx.translate(s.x, s.y);
    if (flash) ctx.globalAlpha = 0.55 + s.hitFlash * 0.45;
    if (s.growPulse > 0.2) {
      ctx.beginPath();
      ctx.arc(0, 0, cr + 6 + s.growPulse * 10, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255,220,100,' + s.growPulse * 0.7 + ')';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(0, 0, cr + 1.4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.95)';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, cr, 0, Math.PI * 2);
    ctx.clip();
    if (s.img && s.img.complete && s.img.naturalWidth > 0) {
      ctx.drawImage(s.img, -cr, -cr, cr * 2, cr * 2);
    } else {
      ctx.fillStyle = body;
      ctx.fillRect(-cr, -cr, cr * 2, cr * 2);
      const letter = truncateNickname(s.nickname || '?', 1).toUpperCase();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold ' + Math.max(9, cr) + 'px Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(letter, 0, 1);
    }
    ctx.restore();

    ctx.save();
    ctx.translate(s.x, s.y);
    ctx.strokeStyle = flash ? 'rgba(255,255,180,0.95)' : 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, cr, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  function drawWingFireLocal(lx, ly, inten, tNow) {
    const flick = 0.65 + 0.35 * Math.sin(tNow * 2.4 + lx + ly);
    const h = (7 + inten * 10) * flick;
    const w = 3.2 + inten * 2.5;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.globalCompositeOperation = 'lighter';
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,255,200,' + (0.85 * inten) + ')');
    g.addColorStop(0.35, 'rgba(255,140,40,' + (0.7 * inten) + ')');
    g.addColorStop(1, 'rgba(255,40,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.quadraticCurveTo(w, -h * 0.35, 0, -h);
    ctx.quadraticCurveTo(-w, -h * 0.35, 0, 0);
    ctx.fill();
    ctx.restore();
  }

  function spawnShipFireBurst(x, y, facing, big) {
    const n = big ? 22 : 10;
    const back = facing + Math.PI;
    for (let i = 0; i < n; i++) {
      const ang = back + (Math.random() - 0.5) * 1.1;
      const sp = (big ? 1.4 : 0.7) + Math.random() * (big ? 3.8 : 2.2);
      particles.push({
        x: x + Math.cos(back) * 10 + (Math.random() - 0.5) * 8,
        y: y + Math.sin(back) * 10 + (Math.random() - 0.5) * 8,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 0.4,
        r: 1.4 + Math.random() * (big ? 3.5 : 2),
        c: Math.random() < 0.45 ? 'rgba(255,230,120,' : 'rgba(255,90,30,',
        life: 0.55 + Math.random() * 0.35,
        fire: true,
      });
    }
    // Side wing fires spray
    for (let s = -1; s <= 1; s += 2) {
      const sideAng = facing + s * (Math.PI * 0.5);
      for (let i = 0; i < (big ? 8 : 4); i++) {
        particles.push({
          x: x + Math.cos(sideAng) * 12,
          y: y + Math.sin(sideAng) * 12,
          vx: Math.cos(sideAng) * (0.6 + Math.random() * 2) + (Math.random() - 0.5),
          vy: Math.sin(sideAng) * (0.6 + Math.random() * 2) - 0.8,
          r: 1.2 + Math.random() * 2.4,
          c: 'rgba(255,120,40,',
          life: 0.45 + Math.random() * 0.3,
          fire: true,
        });
      }
    }
  }

  function nearestEnemy(s) {
    let best = null;
    let bestD = Infinity;
    for (let i = 0; i < soldiers.length; i++) {
      const o = soldiers[i];
      if (!o.alive || o.team === s.team) continue;
      const dx = o.x - s.x;
      const dy = o.y - s.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = o;
      }
    }
    return best;
  }

  function fireCombatShot(from, to) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const speed = 6.5 + Math.random() * 2.5;
    if (combatShots.length >= MAX_COMBAT_SHOTS) combatShots.shift();
    combatShots.push({
      x: from.x,
      y: from.y,
      vx: (dx / len) * speed,
      vy: (dy / len) * speed,
      team: from.team,
      life: 1,
      r: 2.6,
      spent: false,
      fromNick: from.nickname || '',
      fromId: from.uniqueId || '',
      fromAvatar: '',
    });
    playShotSound(from.team);
  }

  function spawnCombatExplosion(x, y, team, big, facing) {
    const n = big ? 36 : 16;
    const core = team === 'red' ? 'rgba(255,90,140,' : 'rgba(90,220,255,';
    for (let i = 0; i < n; i++) {
      const ang = Math.random() * Math.PI * 2;
      const sp = (big ? 3.2 : 1.8) + Math.random() * (big ? 7.5 : 4.2);
      particles.push({
        x: x + (Math.random() - 0.5) * 14,
        y: y + (Math.random() - 0.5) * 14,
        vx: Math.cos(ang) * sp,
        vy: Math.sin(ang) * sp - 1.1,
        r: 1.2 + Math.random() * (big ? 4 : 2.4),
        c: Math.random() < 0.4 ? 'rgba(255,220,120,' : core,
        life: 0.8 + Math.random() * 0.3,
      });
    }
    smokes.push({
      x: x,
      y: y,
      vx: (Math.random() - 0.5) * 0.5,
      vy: -0.6 - Math.random() * 0.7,
      r: big ? 26 : 12,
      a: big ? 0.55 : 0.35,
    });
    spawnShipFireBurst(x, y, facing != null ? facing : 0, !!big);
    if (big) {
      smokes.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y + (Math.random() - 0.5) * 12,
        vx: (Math.random() - 0.5) * 0.8,
        vy: -0.9,
        r: 20,
        a: 0.4,
      });
      combatExplosions.push({ x: x, y: y, team: team, t: 0, big: true });
      combatExplosions.push({
        x: x + (Math.random() - 0.5) * 18,
        y: y + (Math.random() - 0.5) * 18,
        team: team,
        t: -0.15,
        big: false,
      });
      playExplosionSound(true);
      setTimeout(function () {
        playExplosionSound(true);
      }, 80);
      camZoom = Math.min(1.14, camZoom + 0.05);
      camPanX += (x - W * 0.5) * 0.03;
      camPanY += (y - H * 0.5) * 0.02;
    } else {
      combatExplosions.push({ x: x, y: y, team: team, t: 0, big: false });
      playExplosionSound(false);
    }
  }

  function updateCombatShots() {
    for (let i = combatShots.length - 1; i >= 0; i--) {
      const b = combatShots[i];
      if (b.spent) {
        combatShots.splice(i, 1);
        continue;
      }
      b.x += b.vx;
      b.y += b.vy;
      b.life -= 0.012;
      if (b.life <= 0 || b.x < -20 || b.x > W + 20 || b.y < -20 || b.y > H + 20) {
        combatShots.splice(i, 1);
        continue;
      }
      let hit = false;
      for (let j = 0; j < soldiers.length; j++) {
        const s = soldiers[j];
        if (!s.alive || s.team === b.team) continue;
        if ((s.hurtCd || 0) > 0) continue;
        const hr = s.hitRadius != null ? s.hitRadius : Math.min(12, s.radius || BASE_SHIP_R);
        const dx = s.x - b.x;
        const dy = s.y - b.y;
        const rr = hr + b.r;
        if (dx * dx + dy * dy <= rr * rr) {
          b.spent = true;
          const rawHit = HIT_DAMAGE_MIN + Math.random() * HIT_DAMAGE_SPAN;
          const resist = Math.max(0, Math.min(0.6, s.armor || 0));
          const beforeRatio = Math.max(0, s.hp / (s.maxHp || BASE_SHIP_HP));
          const dealt = Math.max(1, rawHit * (1 - resist));
          s.hp -= dealt;
          s.hitFlash = 1;
          s.hurtCd = HURT_IFRAMES;
          s.hpChip = Math.max(s.hpChip != null ? s.hpChip : beforeRatio, beforeRatio);
          spawnCombatExplosion(b.x, b.y, b.team, false, s.facing);
          floatTexts.push({
            x: s.x,
            y: s.y - (s.radius || BASE_SHIP_R) - 4,
            text: '-' + Math.round(dealt),
            crit: false,
            teamColor: b.team === 'red' ? '#ff9ec9' : '#9ffff8',
            vy: -1.4,
            vx: (Math.random() - 0.5) * 0.8,
            a: 1,
          });
          if (s.hp <= 0) {
            s.alive = false;
            spawnCombatExplosion(s.x, s.y, s.team, true, s.facing);
            if (!s.isBot && s.uniqueId) {
              socket.emit('fighterDown', {
                uniqueId: s.uniqueId,
                userId: s.userId || s.uniqueId,
                team: s.team,
                nickname: s.nickname,
                avatar: '',
              });
            }
            applyCombatKillToTower(s.team, b.team, {
              nickname: b.fromNick || (b.team === 'red' ? 'Equipo Rojo' : 'Equipo Azul'),
              avatar: '',
              team: b.team,
            });
            floatTexts.push({
              x: s.x,
              y: s.y,
              text: '💥',
              crit: true,
              teamColor: '#fff59d',
              vy: -1.2,
              vx: 0,
              a: 1,
            });
            if (Math.random() < 0.28) {
              const atk = b.team === 'red' ? 'Cristiano' : 'Messi';
              const lines = [
                '¡Explosión brutal! ' + atk + ' conecta de lleno.',
                '¡Boom! Esa baja duele en la torre.',
                '¡Qué disparo! ' + atk + ' prende el combate.',
                '¡Se arma el caos en el medio del campo!',
              ];
              announceLine(lines[(Math.random() * lines.length) | 0]);
            }
          }
          hit = true;
          break;
        }
      }
      if (hit) combatShots.splice(i, 1);
    }
  }

  function drawCombatShots() {
    for (let i = 0; i < combatShots.length; i++) {
      const b = combatShots[i];
      const col = b.team === 'red' ? 'rgba(255,120,170,' : 'rgba(120,230,255,';
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = col + '0.85)';
      ctx.lineWidth = 3.4;
      ctx.beginPath();
      ctx.moveTo(b.x - b.vx * 1.8, b.y - b.vy * 1.8);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.fillStyle = col + '1)';
      ctx.shadowColor = b.team === 'red' ? '#ff4d8d' : '#4de8ff';
      ctx.shadowBlur = soldiers.length > 14 ? 4 : 14;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  function drawCombatExplosions() {
    for (let i = combatExplosions.length - 1; i >= 0; i--) {
      const e = combatExplosions[i];
      e.t += 0.06;
      if (e.t < 0) continue;
      if (e.t >= 1) {
        combatExplosions.splice(i, 1);
        continue;
      }
      const core = e.team === 'red' ? 'rgba(255,100,150,' : 'rgba(100,230,255,';
      const r = (e.big ? 28 : 16) + e.t * (e.big ? 55 : 32);
      ctx.save();
      ctx.globalCompositeOperation = 'screen';
      ctx.strokeStyle = core + (0.85 * (1 - e.t)) + ')';
      ctx.lineWidth = 3 + (1 - e.t) * 4;
      ctx.beginPath();
      ctx.arc(e.x, e.y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.fillStyle = 'rgba(255,230,160,' + 0.35 * (1 - e.t) + ')';
      ctx.beginPath();
      ctx.arc(e.x, e.y, r * 0.35, 0, Math.PI * 2);
      ctx.fill();
      if (e.big && e.t < 0.45) {
        ctx.font = '900 26px Segoe UI Emoji, Apple Color Emoji';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.globalAlpha = 1 - e.t / 0.45;
        ctx.fillText('💥', e.x, e.y);
      }
      ctx.restore();
    }
  }

  function drawSoldiers() {
    if (!gameState.running) {
      // Avoid "frozen" leftovers while the winner screen is up.
      if (soldiers.length || combatShots.length) clearAllFighters();
      drawCombatExplosions();
      return;
    }
    const a = combatArena();
    updateCombatShots();
    trimFxArrays();
    const busy = perfHeavy || soldiers.length > 4;
    const frame = (performance.now() / 16) | 0;

    for (let i = soldiers.length - 1; i >= 0; i--) {
      const s = soldiers[i];
      if (!s.alive || (s.epoch != null && s.epoch !== fightEpoch)) {
        soldiers.splice(i, 1);
        continue;
      }

      s.bob += 0.12;
      s.wander += 0.035 + Math.random() * 0.02;
      s.fireCd -= 1;
      if (s.hurtCd > 0) s.hurtCd -= 1;
      if (s.hitFlash > 0) s.hitFlash -= 0.08;

      const doSeek = !busy || ((i + frame) & 1) === 0;
      const enemy = doSeek ? nearestEnemy(s) : null;
      const lane = teamLane(s.team, a);
      if (enemy) {
        const dx = enemy.x - s.x;
        const dy = enemy.y - s.y;
        const dist = Math.sqrt(dx * dx + dy * dy) || 1;
        s.facing = Math.atan2(dy, dx);
        // Stay on own half: chase Y hard, ease toward the mid edge to shoot across.
        const holdX = lane.midFight;
        s.vx += (holdX - s.x) * 0.012;
        s.vy += (dy / dist) * 0.28;
        s.vx += Math.cos(s.wander) * 0.08;
        s.vy += Math.sin(s.wander * 1.3) * 0.16;

        if (s.fireCd <= 0 && dist < 420) {
          fireCombatShot(s, enemy);
          // Cadencia más lenta → combates ~15s para naves base
          s.fireCd = busy
            ? 48 + Math.floor(Math.random() * 30)
            : 36 + Math.floor(Math.random() * 24);
        }
      } else {
        s.vx += (lane.midFight - s.x) * 0.008 + Math.cos(s.wander) * 0.16;
        s.vy += Math.sin(s.wander * 1.1) * 0.2;
        if (Math.abs(s.vx) + Math.abs(s.vy) > 0.2) {
          s.facing = Math.atan2(s.vy, s.vx);
        }
      }

      const speed = Math.sqrt(s.vx * s.vx + s.vy * s.vy);
      const maxSp = 3.6;
      if (speed > maxSp) {
        s.vx = (s.vx / speed) * maxSp;
        s.vy = (s.vy / speed) * maxSp;
      }

      s.x += s.vx;
      s.y += s.vy + Math.sin(s.bob) * 0.35;

      if (s.x < lane.left + s.radius) {
        s.x = lane.left + s.radius;
        s.vx = Math.abs(s.vx) * 0.55;
      }
      if (s.x > lane.right - s.radius) {
        s.x = lane.right - s.radius;
        s.vx = -Math.abs(s.vx) * 0.55;
      }
      if (s.y < a.top + s.radius) {
        s.y = a.top + s.radius;
        s.vy = Math.abs(s.vy) * 0.9;
      }
      if (s.y > a.bottom - s.radius) {
        s.y = a.bottom - s.radius;
        s.vy = -Math.abs(s.vy) * 0.9;
      }

      drawPlaneUnit(s, busy);

      // Barra de vida grande + chip de daño (se ve bajar)
      const label = truncateNickname(s.label || s.nickname || '', 8);
      const maxHp = s.maxHp || BASE_SHIP_HP;
      const lifeRatio = Math.max(0, Math.min(1, s.hp / maxHp));
      if (s.hpChip == null) s.hpChip = lifeRatio;
      if (s.hpChip < lifeRatio) s.hpChip = lifeRatio;
      else if (s.hpChip > lifeRatio) s.hpChip = Math.max(lifeRatio, s.hpChip - 0.012);

      const barW = Math.max(48, Math.min(72, 42 + (s.radius || BASE_SHIP_R) * 1.4));
      const barH = 7;
      const barX = s.x - barW / 2;
      const barY = s.y - Math.max(20, (s.radius || BASE_SHIP_R) + 12);
      ctx.save();
      // fondo
      ctx.fillStyle = 'rgba(0,0,0,0.72)';
      ctx.fillRect(barX - 1, barY - 1, barW + 2, barH + 2);
      // chip (daño reciente)
      ctx.fillStyle = 'rgba(255, 90, 70, 0.95)';
      ctx.fillRect(barX, barY, barW * s.hpChip, barH);
      // vida actual
      let fill = '#5dff8a';
      if (lifeRatio < 0.55) fill = '#ffe066';
      if (lifeRatio < 0.28) fill = '#ff5a6a';
      if (s.team === 'blue' && lifeRatio >= 0.55) fill = '#5af0ff';
      if (s.team === 'red' && lifeRatio >= 0.55) fill = '#ff7eb3';
      if (s.hitFlash > 0.4) fill = '#ffffff';
      ctx.fillStyle = fill;
      ctx.fillRect(barX, barY, Math.max(0, barW * lifeRatio), barH);
      // borde
      ctx.strokeStyle = 'rgba(255,255,255,0.55)';
      ctx.lineWidth = 1;
      ctx.strokeRect(barX - 1, barY - 1, barW + 2, barH + 2);

      ctx.font = 'bold 10px Segoe UI, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      const pct = Math.round(lifeRatio * 100);
      const hpTxt = (label ? label + ' · ' : '') + pct + '%';
      ctx.strokeText(hpTxt, s.x, barY - 2);
      ctx.fillStyle = '#fff';
      ctx.fillText(hpTxt, s.x, barY - 2);
      ctx.restore();
    }

    drawCombatShots();
    if (!busy || (frame & 1) === 0) drawCombatExplosions();
  }

  function drawWelcomeFlies() {
    for (let i = welcomeFlies.length - 1; i >= 0; i--) {
      const w = welcomeFlies[i];
      w.t += 0.018;
      if (w.t >= 1) {
        welcomeFlies.splice(i, 1);
        continue;
      }
      const e = 1 - Math.pow(1 - w.t, 3);
      const x = w.sx + (w.tx - w.sx) * e;
      const y = w.sy + (w.ty - w.sy) * e;
      ctx.save();
      ctx.globalAlpha = 0.95;
      if (w.img) {
        ctx.beginPath();
        ctx.arc(x, y, 12, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(w.img, x - 12, y - 12, 24, 24);
      } else {
        ctx.fillStyle = '#fff';
        ctx.beginPath();
        ctx.arc(x, y, 10, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
  }

  function drawConfetti() {
    for (let i = confetti.length - 1; i >= 0; i--) {
      const c = confetti[i];
      c.x += c.vx;
      c.y += c.vy;
      c.rot += c.vr;
      if (c.y > H + 30) {
        confetti.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.fillStyle = 'hsla(' + c.hue + ',90%,62%,0.95)';
      ctx.fillRect(-c.w * 0.5, -c.h * 0.5, c.w, c.h);
      ctx.restore();
    }
  }

  function tick() {
    try {
      frameSkip += 1;
      perfHeavy =
        soldiers.length >= 5 ||
        particles.length > 30 ||
        bullets.length > 24 ||
        giftQueue.length > 1 ||
        joinQueue.length > 2;

      shotSoundBudget = perfHeavy ? 3 : 8;
      boomSoundBudget = perfHeavy ? 2 : 5;
      if (towerHealFlash.red > 0) towerHealFlash.red = Math.max(0, towerHealFlash.red - 0.035);
      if (towerHealFlash.blue > 0) towerHealFlash.blue = Math.max(0, towerHealFlash.blue - 0.035);
      camZoom += (1 - camZoom) * 0.038;
      if (camZoom < 1.0005) camZoom = 1;
      camPanX *= 0.92;
      camPanY *= 0.92;

      updateMatchTimer();

      // Under load, skip every other frame of heavy FX layers.
      const drawFx = !perfHeavy || (frameSkip & 1) === 0;

      const cx = W * 0.5;
      const cy = H * 0.5;
      ctx.save();
      ctx.translate(cx + camPanX, cy + camPanY);
      ctx.scale(camZoom, camZoom);
      ctx.translate(-cx, -cy);

      drawBackground();
      drawTower('red');
      drawTower('blue');
      if (drawFx) drawTowerBurstEffects();
      if (!perfHeavy) {
        (function drawArenaMid() {
          const a = combatArena();
          ctx.save();
          ctx.fillStyle = 'rgba(255,255,255,0.03)';
          ctx.fillRect(a.left, a.top, a.right - a.left, a.bottom - a.top);
          ctx.strokeStyle = 'rgba(255,255,255,0.14)';
          ctx.lineWidth = 1.5;
          ctx.setLineDash([5, 7]);
          ctx.strokeRect(a.left, a.top, a.right - a.left, a.bottom - a.top);
          ctx.beginPath();
          ctx.moveTo(a.midX, a.top + 8);
          ctx.lineTo(a.midX, a.bottom - 8);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        })();
      }
      const gr = hpRatio('red');
      const gb = hpRatio('blue');
      if (!perfHeavy && gr < 0.35 && Math.random() < 0.04) {
        const g = towerGeom();
        smokes.push({
          x: g.red.cx + (Math.random() - 0.5) * g.red.w,
          y: g.red.y + g.red.h,
          vx: (Math.random() - 0.5) * 0.6,
          vy: -0.8 - Math.random(),
          r: 8 + Math.random() * 16,
          a: 0.35,
        });
      }
      if (!perfHeavy && gb < 0.35 && Math.random() < 0.04) {
        const g = towerGeom();
        smokes.push({
          x: g.blue.cx + (Math.random() - 0.5) * g.blue.w,
          y: g.blue.y + g.blue.h,
          vx: (Math.random() - 0.5) * 0.6,
          vy: -0.8 - Math.random(),
          r: 8 + Math.random() * 16,
          a: 0.35,
        });
      }
      if (drawFx) {
        drawSmokes();
        drawBullets();
        drawParticles();
        drawFloats();
        drawLikePops();
        if (!perfHeavy) drawLikeBridgePulses();
      } else {
        // Still advance bullets lightly so gifts don't freeze mid-air.
        drawBullets();
      }
      drawSoldiers();
      if (!perfHeavy) drawWelcomeFlies();
      if (drawFx) {
        drawConfetti();
        updateAndDrawFireworks();
      }
      if (!perfHeavy) updateAndDrawJoinParticles(ctx);
      ctx.restore();
    } catch (err) {
      try {
        ctx.restore();
      } catch (_) {}
      console.error('tick error', err);
    }
    requestAnimationFrame(tick);
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  function drawGiftThankYouFrame(pw, ph, av, nick, subline, giftEmoji) {
    pctx.clearRect(0, 0, pw, ph);
    const bg = pctx.createLinearGradient(0, 0, 0, ph);
    bg.addColorStop(0, '#1a3550');
    bg.addColorStop(1, '#0f1a28');
    pctx.fillStyle = bg;
    pctx.fillRect(0, 0, pw, ph);
    pctx.textAlign = 'center';
    pctx.fillStyle = 'rgba(255,255,255,0.95)';
    pctx.font = '900 15px Segoe UI, sans-serif';
    pctx.fillText('🎁 REGALO EN VIVO', pw * 0.5, ph * 0.12);
    pctx.fillStyle = 'rgba(255,255,255,0.75)';
    pctx.font = '700 12px Segoe UI, sans-serif';
    pctx.fillText(subline || 'Gracias', pw * 0.5, ph * 0.2);
    // Big gift emoji so chat understands roses etc.
    pctx.font = Math.floor(Math.min(pw, ph) * 0.22) + 'px Segoe UI Emoji, Apple Color Emoji';
    pctx.fillText(giftEmoji || '🌹', pw * 0.5, ph * 0.38);
    const br = Math.min(pw, ph) * 0.1;
    const bx = pw * 0.5;
    const by = ph * 0.58;
    pctx.save();
    pctx.beginPath();
    pctx.arc(bx, by, br, 0, Math.PI * 2);
    pctx.clip();
    if (av) pctx.drawImage(av, bx - br, by - br, br * 2, br * 2);
    else {
      pctx.fillStyle = '#ff6b9d';
      pctx.fillRect(bx - br, by - br, br * 2, br * 2);
    }
    pctx.restore();
    pctx.strokeStyle = 'rgba(255,255,255,0.85)';
    pctx.lineWidth = 3;
    pctx.beginPath();
    pctx.arc(bx, by, br, 0, Math.PI * 2);
    pctx.stroke();
    pctx.fillStyle = 'rgba(255,255,255,0.9)';
    pctx.font = '800 12px Segoe UI, sans-serif';
    const showNick = (nick || 'Guest').slice(0, 18);
    pctx.fillText(showNick, pw * 0.5, ph * 0.78);
  }

  async function runGiftThankYouPanel(ev, subline) {
    const pw = giftDropLogicalW;
    const ph = giftDropLogicalH;
    const nick = (ev.user && ev.user.nickname) || 'Guest';
    const emoji = resolveGiftEmoji(ev);
    const giftName = ev.giftName || (emoji === '🌹' ? 'Rosa' : 'Regalo');
    giftCaption.textContent =
      emoji + ' ' + nick + ' envió ' + giftName + (subline ? ' — ' + subline : '');
    const av = await loadImage(ev.user && ev.user.avatar);
    drawGiftThankYouFrame(pw, ph, av, nick, emoji + ' ' + giftName, emoji);
    await sleep(380);
  }

  async function processGift(ev) {
    const emoji = resolveGiftEmoji(ev);
    const giftName = ev.giftName || (emoji === '🌹' ? 'Rosa' : 'Regalo');
    const targetName = ev.targetTower === 'red' ? 'Cristiano' : 'Messi';
    const heavy = perfHeavy || giftQueue.length > 0;
    const diamonds = ev.giftDiamondTotal || 0;

    spawnGiftBarrage(ev);

    ingestGameState(ev.gameState);
    if (ev.bonusPool != null) bonusPool = ev.bonusPool;
    if (ev.comboCount != null) comboCountState = ev.comboCount;
    const g = towerGeom();
    const target = ev.targetTower;
    const tr = target === 'red' ? g.red : g.blue;
    spawnTowerSparks(tr.cx, tr.cy, Math.min(heavy ? 10 : 40, 12 + Math.floor(ev.damage / 120)));
    spawnExplosion(tr.cx, tr.cy, Math.min(heavy ? 180 : 420, ev.damage));
    addTowerImpact(target, ev.damage);

    const serverCrit = !!ev.isCrit;
    const bigMult = ev.totalMultiplier >= 25 || ev.damage >= 4000 || diamonds >= 80;
    if (bigMult && !heavy) bumpCameraToTower(target, 1);
    const ra =
      gameState[target] && gameState[target].maxHp
        ? gameState[target].hp / gameState[target].maxHp
        : 1;
    if (ra < 0.12 && !heavy) bumpCameraToTower(target, 1.3);

    if (serverCrit) flashCrit();

    const isCrit = serverCrit || ev.totalMultiplier >= 50 || ev.damage >= 8000;
    spawnFloat(
      target,
      emoji + ' -' + Math.floor(ev.damage || 0) + (isCrit ? ' CRIT' : ''),
      isCrit
    );
    if (!heavy) spawnFloat(target, giftName, false);
    if (ev.teamTop) {
      teamTopState = ev.teamTop;
      renderTeamTop();
    }
    if (ev.teamTotals) {
      teamTotalsState = ev.teamTotals;
      renderTeamTotals();
    }
    pushKillFeed(ev);
    updateHud();
    maybeAnnounceHpSwing();

    // Skip slow overlay/TTS when the room is busy — keep damage + barrage only.
    if (heavy || diamonds < 10) {
      if (giftCaption) {
        giftCaption.textContent =
          emoji +
          ' ' +
          ((ev.user && ev.user.nickname) || 'Alguien') +
          ' → ' +
          targetName;
      }
      return;
    }

    giftOverlay.classList.add('show');
    giftCaption.textContent = '';
    resize();
    await runGiftThankYouPanel(ev, 'pega al rival');
    if (ev.doubleBonus) {
      await sleep(40);
      await runGiftThankYouPanel(ev, '¡bonus doble!');
    }
    giftCaption.textContent =
      ev.caption ||
      emoji +
        ' ' +
        ((ev.user && ev.user.nickname) || 'Alguien') +
        ' envió ' +
        giftName +
        ' → ' +
        targetName;
    if (diamonds <= 1 || /rosa|rose/i.test(giftName)) {
      announceLine(
        ((ev.user && ev.user.nickname) || 'Un fan') +
          ' mandó una rosa a ' +
          targetName +
          '. ¡Eso duele!',
        false
      );
    }
    await sleep(220);
    giftOverlay.classList.remove('show');
  }

  function enqueueGift(ev) {
    giftQueue.push(ev);
    while (giftQueue.length > MAX_GIFT_QUEUE) {
      const dropped = giftQueue.shift();
      if (dropped && dropped.gameState) ingestGameState(dropped.gameState);
    }
    drainGift();
  }

  async function drainGift() {
    if (giftBusy) return;
    giftBusy = true;
    while (giftQueue.length) {
      const ev = giftQueue.shift();
      await processGift(ev);
    }
    giftBusy = false;
  }

  function showSpiker(lines) {
    spikerEl.innerHTML = '';
    lines.forEach(function (l) {
      const d = document.createElement('div');
      d.className = 'line';
      d.textContent = l;
      spikerEl.appendChild(d);
    });
    spikerEl.classList.add('show');
    speakSpikerLines(lines);
    setTimeout(function () {
      spikerEl.classList.remove('show');
      spikerEl.innerHTML = '';
    }, 5200);
  }

  function showLeaderboardBrief(entries) {
    if (!leaderboardPanel || !leaderboardList || !entries || !entries.length) return;
    leaderboardList.innerHTML = '';
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const li = document.createElement('li');
      li.textContent = i + 1 + '. ' + (e.nickname || '—') + ' — ' + Math.floor(e.damage || 0) + ' pts';
      leaderboardList.appendChild(li);
    }
    leaderboardPanel.classList.add('show');
    setTimeout(function () {
      leaderboardPanel.classList.remove('show');
    }, 9000);
  }

  function showBonusPoolCelebration(amount, winnerName) {
    if (!bonusPoolCelebration || !bonusPoolCelebrationInner) return;
    bonusPoolCelebrationInner.innerHTML =
      '⭐ BONUS DE PARTIDA<br/>' +
      Math.floor(amount) +
      ' pts<br/><span style="font-size:70%">' +
      (winnerName || 'Destacado') +
      '</span>';
    bonusPoolCelebration.classList.add('show');
    const confettiN = perfHeavy ? 40 : 90;
    for (let j = 0; j < confettiN; j++) {
      confetti.push({
        x: Math.random() * W,
        y: -10 - Math.random() * 120,
        vy: 4 + Math.random() * 6,
        vx: (Math.random() - 0.5) * 4,
        rot: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.2,
        w: 6 + Math.random() * 10,
        h: 4 + Math.random() * 6,
        hue: (Math.random() < 0.5 ? 300 : 170) + Math.random() * 40,
      });
    }
    setTimeout(function () {
      bonusPoolCelebration.classList.remove('show');
    }, 6500);
  }

  function showViewerWelcome(payload) {
    const u = payload.user;
    const name = (u && u.nickname) || 'Player';
    const team = payload.team === 'blue' ? 'blue' : 'red';
    const now = performance.now();
    const showUi = payload.vip || now - lastWelcomeUiAt > 2500;
    if (showUi) lastWelcomeUiAt = now;

    if (showUi) {
      welcomeAvatar.src = (u && u.avatar) || '';
      welcomeTitle.textContent =
        (payload.vip ? '⭐ ' : '👋 ') + name;
      welcomeOverlay.classList.add('show');
      setTimeout(function () {
        welcomeOverlay.classList.remove('show');
      }, 700);
    }
    if (payload.vip && vipBanner) {
      vipBanner.textContent = '⭐ VIP — ' + name.toUpperCase();
      vipBanner.classList.add('show');
      playVipChime();
      setTimeout(function () {
        vipBanner.classList.remove('show');
      }, 3800);
    }

    // Always spawn with nickname; load avatar async (even under load)
    const idx = spawnCombatSoldier(team, name, null, {
      uniqueId: (u && (u.uniqueId || u.userId)) || '',
      userId: (u && u.userId) || '',
      bot: false,
    });
    if (idx < 0) return;
    const avatarUrl = u && u.avatar;
    applySoldierAvatar(soldiers[idx], avatarUrl);
    if (!perfHeavy && welcomeFlies.length < 2 && avatarUrl) {
      loadImage(avatarUrl).then(function (im) {
        if (!im || perfHeavy) return;
        const g = towerGeom();
        const t = team === 'red' ? g.red : g.blue;
        welcomeFlies.push({
          sx: W * 0.5,
          sy: H * 0.5,
          tx: t.cx,
          ty: t.cy,
          t: 0,
          img: im,
        });
      });
    }
  }

  socket.on('init', function (payload) {
    gameState = payload.gameState;
    powerProgress =
      payload.powerBoost && payload.powerBoost.progress != null ? payload.powerBoost.progress : 0;
    const fu = payload.powerBoost && payload.powerBoost.activeUntil;
    powerUntil = fu && fu > Date.now() ? fu : 0;
    bonusPool = payload.bonusPool != null ? payload.bonusPool : 0;
    comboCountState = payload.comboCount || 0;
    suddenDeathActive = !!payload.suddenDeath;
    matchDurationMs = payload.matchDurationMs || matchDurationMs;
    if (payload.gameStartedAt != null) gameStartedAt = payload.gameStartedAt;
    towerImpactMeter.red = 0;
    towerImpactMeter.blue = 0;
    if (payload.teamTop) teamTopState = payload.teamTop;
    if (payload.teamTotals) teamTotalsState = payload.teamTotals;
    if (payload.respawnLikesNeeded) respawnLikesNeeded = payload.respawnLikesNeeded;
    localVictorySent = false;
    resize();
    renderTeamTop();
    updateHud();
  });

  socket.on('state', function (payload) {
    if (!payload || !payload.gameState) return;
    ingestGameState(payload.gameState);
    if (payload.powerBoost) {
      powerProgress = payload.powerBoost.progress || 0;
      const fu = payload.powerBoost.activeUntil;
      powerUntil = fu && fu > Date.now() ? fu : 0;
    }
    if (payload.bonusPool != null) bonusPool = payload.bonusPool;
    if (payload.comboCount != null) comboCountState = payload.comboCount;
    if (payload.suddenDeath != null) suddenDeathActive = payload.suddenDeath;
    if (payload.matchDurationMs != null) matchDurationMs = payload.matchDurationMs;
    if (payload.teamTop) {
      teamTopState = payload.teamTop;
      renderTeamTop();
    }
    if (payload.teamTotals) {
      teamTotalsState = payload.teamTotals;
      renderTeamTotals();
    }
    updateHud();
  });

  socket.on('powerMode', function (p) {
    powerProgress = p.powerProgress || 0;
    const fu = p.until;
    powerUntil = fu && fu > Date.now() ? fu : 0;
    updateHud();
  });

  socket.on('likeBurst', function (p) {
    powerProgress = p.powerProgress != null ? p.powerProgress : powerProgress;
    const c = p.count || 1;
    const now = performance.now();
    if (!perfHeavy || now - lastLikeFxAt > 280) {
      lastLikeFxAt = now;
      const burst = perfHeavy
        ? Math.min(6, Math.max(2, Math.floor(c * 0.15)))
        : Math.min(12, Math.max(3, Math.floor(c * 0.25)));
      spawnEmojiBurst(burst);
      if (!perfHeavy) spawnLikePops(c);
      if (!perfHeavy && soldiers.length < 8) spawnLikeBridgePulse(c);
    }
    updateHud();
  });

  socket.on('giftStrike', function (ev) {
    if (!ev) return;
    const team = ev.team === 'blue' ? 'blue' : 'red';
    const unit = boostSoldierFromGift(ev.user || {}, ev.giftDiamondTotal || 1, team);
    showGiftPrizeToast(ev, unit);
    enqueueGift(ev);
  });

  socket.on('viewerJoin', function (payload) {
    showViewerWelcome(payload);
  });

  socket.on('viewerJoinEffect', function (joinData) {
    if (!joinData) return;
    if (perfHeavy && joinQueue.length >= MAX_JOIN_QUEUE) return;
    joinQueue.push({
      uniqueId: joinData.uniqueId || '',
      nickname: joinData.nickname || 'Player',
      profilePictureUrl: joinData.profilePictureUrl || '',
    });
    while (joinQueue.length > MAX_JOIN_QUEUE) joinQueue.shift();
  });

  socket.on('viewerCount', function (p) {
    if (p.count != null) {
      viewerBadge.style.display = 'block';
      viewerBadge.textContent = '👀 ' + p.count;
    }
  });

  socket.on('spiker', function (p) {
    if (!gameState.running) return;
    if (p.lines && p.lines.length) showSpiker(p.lines);
  });

  socket.on('gameOver', function (p) {
    if (gameState.running === false && localVictorySent) {
      // Already in post-game; keep overlay, just sync HP snapshot if same match.
      if (p && p.gameState) ingestGameState(p.gameState, true);
      gameState.running = false;
      hardResetArena();
      updateHud();
      return;
    }
    if (p && p.gameState) ingestGameState(p.gameState, true);
    gameState.running = false;
    hardResetArena();
    stopNarrator();
    updateHud();
    const winner = p.winner === 'blue' ? 'blue' : 'red';
    if (!localVictorySent) {
      localVictorySent = true;
      showWinnerOverlay(winner);
      playExplosionSound(true);
      clearVictoryTimers();
      victoryResetTimer1 = setTimeout(function () {
        if (!gameState.running) socket.emit('requestMatchReset');
      }, 6500);
      victoryResetTimer2 = setTimeout(function () {
        if (!gameState.running) socket.emit('requestMatchReset');
      }, 11000);
    } else {
      mvpAvatar.src = winnerPortraitUrl(winner);
      mvp.classList.add('show');
    }
  });

  socket.on('gameReset', function (p) {
    beginNewMatchFromServer(p || {});
  });

  socket.on('matchConfig', function (p) {
    if (p.matchDurationMs != null) matchDurationMs = p.matchDurationMs;
  });

  socket.on('suddenDeath', function (p) {
    suddenDeathActive = !!(p && p.active);
    updateHud();
  });

  socket.on('bonusPoolWin', function (p) {
    bonusPool = 0;
    updateHud();
    const w = (p && p.winner && p.winner.nickname) || (p && p.mvp && p.mvp.nickname) || 'Player';
    showBonusPoolCelebration(p && p.amount != null ? p.amount : 0, w);
  });

  socket.on('towerHeal', function (p) {
    if (!p) return;
    const team = p.team === 'blue' ? 'blue' : 'red';
    if (p.gameState) ingestGameState(p.gameState);
    else applyTowerHealLocal(team, p.heal, p.nickname);
    if (p.heal > 0 && gameState.running) {
      towerHealFlash[team] = 1;
      spawnFloat(team, '+' + Math.floor(p.heal), true);
      const g = towerGeom();
      const tr = team === 'red' ? g.red : g.blue;
      spawnTowerSparks(tr.cx, tr.cy + 10, 10);
    }
    updateHud();
    maybeAnnounceHpSwing();
  });

  socket.on('soldier', function (s) {
    if (!gameState || !gameState.running) return;
    const team = s.team === 'blue' ? 'blue' : 'red';
    const nick = (s.user && s.user.nickname) || '';
    const uid = (s.user && (s.user.uniqueId || s.user.userId)) || '';
    const avatarUrl = s.user && s.user.avatar;

    // Gift / respawn: upgrade existing ship instead of flooding duplicates
    if (s.fromGift || s.respawn) {
      const existing = findSoldierByUser(uid, nick, team);
      if (existing) {
        applySoldierAvatar(existing, avatarUrl);
        if (s.respawn && !s.fromGift) {
          existing.hp = Math.min(existing.maxHp, existing.hp + 80);
          existing.hitFlash = 0.8;
        }
        return;
      }
    }

    const idx = spawnCombatSoldier(team, nick, null, {
      uniqueId: uid,
      userId: (s.user && s.user.userId) || uid,
      bot: !!s.bot || String(uid).indexOf('bot_') === 0,
    });
    if (idx < 0) return;
    applySoldierAvatar(soldiers[idx], avatarUrl);
  });

  socket.on('respawnProgress', function (p) {
    if (!p || !p.nickname) return;
    floatTexts.push({
      x: W * 0.5,
      y: H * 0.22,
      text: p.nickname + ' respawn ' + (p.likes || 0) + '/' + (p.needed || respawnLikesNeeded),
      crit: false,
      teamColor: '#fff8d0',
      vy: -0.6,
      vx: 0,
      a: 1,
    });
  });

  socket.on('tiktokStatus', function (s) {
    statusEl.textContent = s.msg || '';
  });

  setupAudioUnlockListeners();
  if ('speechSynthesis' in window) {
    speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = function () {
      speechSynthesis.getVoices();
    };
  }
  resize();
  requestAnimationFrame(tick);
})();
