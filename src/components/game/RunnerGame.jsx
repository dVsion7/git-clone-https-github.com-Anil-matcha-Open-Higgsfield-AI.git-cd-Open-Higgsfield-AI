'use client';

import { useEffect, useRef, useState, useCallback } from 'react';

/**
 * "Pip's Pounce Run" — an original 2D side-scrolling runner.
 * Every visual (character, critters, foliage, sky) is procedurally drawn
 * on <canvas> with gradients/shapes — no external art assets.
 */

const WIDTH = 960;
const HEIGHT = 540;
const GROUND_Y = 430;
const GRAVITY = 2200;
const JUMP_VELOCITY = -800;
const POUNCE_GRAVITY_MULT = 2.6;
const BASE_SPEED = 340;
const MAX_SPEED = 700;

// ---------------------------------------------------------------------------
// Color helpers
// ---------------------------------------------------------------------------
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function rgbToCss([r, g, b], a = 1) {
  return `rgba(${r | 0},${g | 0},${b | 0},${a})`;
}
function lerpColor(a, b, t) {
  const ca = hexToRgb(a);
  const cb = hexToRgb(b);
  return [ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t];
}
function lerp(a, b, t) {
  return a + (b - a) * t;
}
function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------------------------------------------------------------------------
// Whimsical color themes the world cycles through as the player runs
// ---------------------------------------------------------------------------
const THEMES = [
  {
    name: 'Meadow Morning',
    skyTop: '#8fd8ff',
    skyBottom: '#ffe9b8',
    sun: '#fff2b0',
    hillFar: '#7bd4a0',
    hillNear: '#4fbf82',
    tree: '#3fa06a',
    trunk: '#8a5a3b',
    ground: '#5bc27a',
    groundDark: '#43a865',
    path: '#e8c993',
  },
  {
    name: 'Sunset Orchard',
    skyTop: '#ff9a76',
    skyBottom: '#ffd9a0',
    sun: '#fff0c2',
    hillFar: '#e08a6a',
    hillNear: '#d9704f',
    tree: '#c25b4a',
    trunk: '#6b4230',
    ground: '#e2985e',
    groundDark: '#c97e46',
    path: '#ffe3b0',
  },
  {
    name: 'Twilight Candy Hills',
    skyTop: '#6a5acd',
    skyBottom: '#c98bd9',
    sun: '#ffe0f5',
    hillFar: '#9f7bd1',
    hillNear: '#7e5bc2',
    tree: '#6a4bb0',
    trunk: '#4a3268',
    ground: '#a473d6',
    groundDark: '#8558bd',
    path: '#f3c9ff',
  },
];

// ---------------------------------------------------------------------------
// Entity type definitions
// ---------------------------------------------------------------------------
const COLLECTIBLES = {
  apple: { points: 10, color: '#ff5252', label: 'apple' },
  star: { points: 25, color: '#ffd54a', label: 'star' },
  gem: { points: 50, color: '#4ac9ff', label: 'gem' },
  heart: { points: 0, color: '#ff6fa5', label: 'heart' },
  boot: { points: 15, color: '#8a5cff', label: 'boot' },
};

function randPick(arr) {
  return arr[(Math.random() * arr.length) | 0];
}

export default function RunnerGame() {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);
  const stateRef = useRef(null);
  const [phase, setPhase] = useState('menu'); // menu | playing | paused | gameover
  const [hud, setHud] = useState({ score: 0, best: 0, lives: 3, combo: 0 });
  const [flash, setFlash] = useState(null);

  // -------------------------------------------------------------------------
  // Build a fresh world/game-state object
  // -------------------------------------------------------------------------
  const makeWorld = useCallback(() => {
    const best = Number(window.localStorage.getItem('pip-pounce-best') || 0);
    return {
      time: 0,
      distance: 0,
      speed: BASE_SPEED,
      score: 0,
      best,
      lives: 3,
      combo: 0,
      themeIdx: 0,
      themeTimer: 0,
      themeTransition: 1,
      player: {
        x: 150,
        y: GROUND_Y,
        vy: 0,
        w: 64,
        h: 64,
        onGround: true,
        pouncing: false,
        squash: 1,
        legPhase: 0,
        invincible: 0,
        starPower: 0,
        speedBoost: 0,
        bob: 0,
      },
      entities: [],
      particles: [],
      clouds: Array.from({ length: 6 }, (_, i) => ({
        x: (i / 6) * WIDTH * 1.4,
        y: 40 + Math.random() * 120,
        scale: 0.6 + Math.random() * 0.9,
        speed: 18 + Math.random() * 14,
      })),
      hills: Array.from({ length: 5 }, (_, i) => ({ x: i * 260, seed: Math.random() })),
      trees: Array.from({ length: 8 }, (_, i) => ({ x: i * 180, seed: Math.random() })),
      spawnTimer: 1.2,
      shake: 0,
      gameOver: false,
    };
  }, []);

  const resetGame = useCallback(() => {
    stateRef.current = makeWorld();
    setHud({ score: 0, best: stateRef.current.best, lives: 3, combo: 0 });
  }, [makeWorld]);

  // -------------------------------------------------------------------------
  // Input
  // -------------------------------------------------------------------------
  const inputRef = useRef({ jump: false, pounce: false, jumpQueued: false });

  const doJump = useCallback(() => {
    const s = stateRef.current;
    if (!s || phase !== 'playing') return;
    const p = s.player;
    if (p.onGround) {
      p.vy = JUMP_VELOCITY;
      p.onGround = false;
      spawnDust(s, p.x, GROUND_Y + p.h);
    } else {
      inputRef.current.jumpQueued = true;
      setTimeout(() => (inputRef.current.jumpQueued = false), 120);
    }
  }, [phase]);

  const doPounce = useCallback(() => {
    const s = stateRef.current;
    if (!s || phase !== 'playing') return;
    const p = s.player;
    if (!p.onGround) {
      p.pouncing = true;
    }
  }, [phase]);

  const startGame = useCallback(() => {
    resetGame();
    setPhase('playing');
  }, [resetGame]);

  const togglePause = useCallback(() => {
    setPhase((p) => (p === 'playing' ? 'paused' : p === 'paused' ? 'playing' : p));
  }, []);

  useEffect(() => {
    const onKeyDown = (e) => {
      if (['Space', 'ArrowUp', 'ArrowDown', 'KeyP', 'Enter'].includes(e.code)) e.preventDefault();
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        if (phase === 'menu' || phase === 'gameover') startGame();
        else doJump();
      } else if (e.code === 'ArrowDown') {
        doPounce();
      } else if (e.code === 'KeyP' || e.code === 'Escape') {
        togglePause();
      } else if (e.code === 'Enter') {
        if (phase === 'menu' || phase === 'gameover') startGame();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [phase, doJump, doPounce, startGame, togglePause]);

  // -------------------------------------------------------------------------
  // Particle / fx helpers
  // -------------------------------------------------------------------------
  function spawnDust(s, x, y) {
    for (let i = 0; i < 6; i++) {
      s.particles.push({
        x: x + (Math.random() - 0.5) * 20,
        y: y - Math.random() * 6,
        vx: (Math.random() - 0.5) * 60,
        vy: -Math.random() * 60,
        life: 0.4,
        maxLife: 0.4,
        color: '#ffffff',
        size: 6 + Math.random() * 4,
        kind: 'dust',
      });
    }
  }
  function spawnBurst(s, x, y, color, count = 12) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      s.particles.push({
        x,
        y,
        vx: Math.cos(a) * (80 + Math.random() * 60),
        vy: Math.sin(a) * (80 + Math.random() * 60) - 40,
        life: 0.6,
        maxLife: 0.6,
        color,
        size: 5 + Math.random() * 4,
        kind: 'burst',
      });
    }
  }
  function spawnFloatText(s, x, y, text, color) {
    s.particles.push({ x, y, vx: 0, vy: -50, life: 0.9, maxLife: 0.9, color, text, kind: 'text' });
  }

  // -------------------------------------------------------------------------
  // Entity spawning
  // -------------------------------------------------------------------------
  function spawnEntity(s) {
    const difficulty = clamp(s.distance / 6000, 0, 1);
    const roll = Math.random();
    let entity;

    if (roll < 0.30) {
      // ground hazard
      const tall = Math.random() < 0.4 * (0.5 + difficulty);
      entity = {
        type: 'hazard',
        kind: tall ? 'log' : 'rock',
        x: WIDTH + 60,
        y: GROUND_Y,
        w: tall ? 46 : 40,
        h: tall ? 58 : 34,
      };
    } else if (roll < 0.55) {
      entity = {
        type: 'enemy',
        kind: 'grump',
        x: WIDTH + 60,
        y: GROUND_Y,
        w: 52,
        h: 44,
        vx: -(60 + difficulty * 40),
        phase: Math.random() * 10,
        alive: true,
      };
    } else if (roll < 0.72) {
      entity = {
        type: 'enemy',
        kind: 'bounder',
        x: WIDTH + 60,
        y: GROUND_Y,
        w: 46,
        h: 46,
        vy: 0,
        hopTimer: 0,
        alive: true,
      };
    } else if (roll < 0.85) {
      entity = {
        type: 'enemy',
        kind: 'puffer',
        x: WIDTH + 60,
        y: GROUND_Y - (130 + Math.random() * 70),
        w: 46,
        h: 38,
        phase: Math.random() * 10,
        alive: true,
      };
    } else {
      const key = randPick(
        Math.random() < 0.06
          ? ['heart']
          : Math.random() < 0.15
          ? ['gem']
          : Math.random() < 0.3
          ? ['star', 'boot']
          : ['apple', 'apple', 'apple', 'star']
      );
      const high = Math.random() < 0.5;
      entity = {
        type: 'collectible',
        kind: key,
        x: WIDTH + 60,
        y: high ? GROUND_Y - 120 - Math.random() * 60 : GROUND_Y - 10,
        w: 30,
        h: 30,
        bob: Math.random() * 10,
        taken: false,
      };
    }
    s.entities.push(entity);
  }

  // -------------------------------------------------------------------------
  // Main simulation step
  // -------------------------------------------------------------------------
  function step(s, dt) {
    s.time += dt;
    const difficulty = clamp(s.distance / 8000, 0, 1);
    s.speed = clamp(BASE_SPEED + difficulty * (MAX_SPEED - BASE_SPEED), BASE_SPEED, MAX_SPEED) * (s.player.speedBoost > 0 ? 1.5 : 1);
    s.distance += s.speed * dt;
    s.score += dt * 6 * (s.player.speedBoost > 0 ? 2 : 1);

    // theme cycling
    s.themeTimer += dt;
    if (s.themeTimer > 14) {
      s.themeTimer = 0;
      s.themeIdx = (s.themeIdx + 1) % THEMES.length;
      s.themeTransition = 0;
    }
    s.themeTransition = clamp(s.themeTransition + dt / 2.2, 0, 1);

    // timers
    const p = s.player;
    if (p.invincible > 0) p.invincible -= dt;
    if (p.starPower > 0) p.starPower -= dt;
    if (p.speedBoost > 0) p.speedBoost -= dt;
    s.shake = Math.max(0, s.shake - dt * 4);

    // player physics
    p.legPhase += dt * (p.onGround ? 10 + s.speed / 60 : 0);
    p.bob = Math.sin(p.legPhase) * (p.onGround ? 4 : 0);
    const gravity = GRAVITY * (p.pouncing ? POUNCE_GRAVITY_MULT : 1);
    p.vy += gravity * dt;
    p.y += p.vy * dt;
    if (p.y >= GROUND_Y) {
      const wasFalling = p.vy > 0;
      p.y = GROUND_Y;
      p.vy = 0;
      if (!p.onGround && wasFalling) {
        spawnDust(s, p.x, GROUND_Y + p.h);
        if (p.pouncing) s.shake = 6;
      }
      p.onGround = true;
      p.pouncing = false;
      if (inputRef.current.jumpQueued) {
        p.vy = JUMP_VELOCITY;
        p.onGround = false;
        inputRef.current.jumpQueued = false;
      }
    }

    const playerBox = { x: p.x - p.w / 2 + 10, y: p.y - p.h + 8, w: p.w - 20, h: p.h - 8 };
    const playerFalling = p.vy > 0 && !p.onGround;

    // spawn logic
    s.spawnTimer -= dt;
    if (s.spawnTimer <= 0) {
      spawnEntity(s);
      s.spawnTimer = clamp(1.15 - difficulty * 0.55, 0.45, 1.15) + Math.random() * 0.4;
    }

    // update entities
    for (const e of s.entities) {
      if (e.type === 'enemy') {
        if (e.kind === 'grump') {
          e.x += (e.vx - s.speed) * dt;
        } else if (e.kind === 'bounder') {
          e.hopTimer += dt;
          e.x -= s.speed * dt;
          e.y = GROUND_Y - Math.abs(Math.sin(e.hopTimer * 3.4)) * 60;
        } else if (e.kind === 'puffer') {
          e.phase += dt;
          e.x -= s.speed * dt;
          e.y += Math.sin(e.phase * 2.2) * 30 * dt;
        }
      } else {
        e.x -= s.speed * dt;
      }
    }

    // collisions
    for (const e of s.entities) {
      if (e.done) continue;
      const box = { x: e.x - e.w / 2, y: e.y - e.h, w: e.w, h: e.h };
      const overlap =
        playerBox.x < box.x + box.w &&
        playerBox.x + playerBox.w > box.x &&
        playerBox.y < box.y + box.h &&
        playerBox.y + playerBox.h > box.y;
      if (!overlap) continue;

      if (e.type === 'collectible') {
        e.done = true;
        const def = COLLECTIBLES[e.kind];
        if (e.kind === 'heart') {
          s.lives = Math.min(5, s.lives + 1);
          spawnFloatText(s, e.x, e.y, '+1 life', def.color);
        } else if (e.kind === 'boot') {
          p.speedBoost = 6;
          s.score += def.points;
          spawnFloatText(s, e.x, e.y, 'SPEED!', def.color);
        } else if (e.kind === 'star') {
          p.starPower = 4.5;
          s.score += def.points;
          spawnFloatText(s, e.x, e.y, '+' + def.points, def.color);
        } else {
          s.score += def.points;
          spawnFloatText(s, e.x, e.y, '+' + def.points, def.color);
        }
        spawnBurst(s, e.x, e.y, def.color, 10);
      } else if (e.type === 'enemy' && e.alive) {
        const pounceHit = playerFalling && playerBox.y + playerBox.h < box.y + box.h * 0.6;
        if (pounceHit || p.starPower > 0) {
          e.alive = false;
          e.done = true;
          const pts = e.kind === 'puffer' ? 40 : e.kind === 'bounder' ? 30 : 20;
          s.combo += 1;
          s.score += pts * (1 + Math.min(s.combo, 5) * 0.2);
          spawnFloatText(s, e.x, e.y - 20, '+' + Math.round(pts * (1 + Math.min(s.combo, 5) * 0.2)) + (s.combo > 1 ? ` x${s.combo}` : ''), '#ffd54a');
          spawnBurst(s, e.x, e.y - 20, '#c084fc', 14);
          if (pounceHit && e.kind === 'bounder') {
            p.vy = JUMP_VELOCITY * 0.85;
            p.onGround = false;
          } else if (pounceHit) {
            p.vy = JUMP_VELOCITY * 0.55;
            p.onGround = false;
          }
        } else if (p.invincible <= 0) {
          e.done = true;
          hurtPlayer(s);
        }
      } else if (e.type === 'hazard' && p.invincible <= 0 && p.starPower <= 0) {
        e.done = true;
        hurtPlayer(s);
      }
    }

    if (!s.entities.length || s.distance % 1 < 1) {
      s.entities = s.entities.filter((e) => !e.done && e.x > -100);
    }

    // combo reset if nothing pounced in a while — track via timer
    s.comboTimer = (s.comboTimer || 0) - dt;
    if (s.comboTimer <= 0) s.combo = 0;

    // particles
    for (const pt of s.particles) {
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      if (pt.kind !== 'text') pt.vy += 260 * dt;
      pt.life -= dt;
    }
    s.particles = s.particles.filter((pt) => pt.life > 0);

    // parallax movers
    for (const c of s.clouds) {
      c.x -= c.speed * dt;
      if (c.x < -140) c.x = WIDTH + Math.random() * 100;
    }
    for (const h of s.hills) {
      h.x -= s.speed * 0.35 * dt;
      if (h.x < -300) h.x += 260 * 5;
    }
    for (const t of s.trees) {
      t.x -= s.speed * 0.65 * dt;
      if (t.x < -200) t.x += 180 * 8;
    }

    if (s.lives <= 0) {
      s.gameOver = true;
      if (s.score > s.best) {
        s.best = Math.round(s.score);
        window.localStorage.setItem('pip-pounce-best', String(s.best));
      }
    }
  }

  function hurtPlayer(s) {
    s.lives -= 1;
    s.player.invincible = 1.6;
    s.combo = 0;
    s.shake = 10;
    spawnBurst(s, s.player.x, s.player.y - 30, '#ff5252', 10);
  }

  // -------------------------------------------------------------------------
  // Drawing
  // -------------------------------------------------------------------------
  function drawScene(ctx, s) {
    const themeA = THEMES[s.themeIdx];
    const themeB = THEMES[(s.themeIdx + 1) % THEMES.length];
    const t = s.themeTransition;
    const theme = {};
    for (const k of Object.keys(themeA)) {
      if (k === 'name') continue;
      theme[k] = rgbToCss(lerpColor(themeA[k], themeB[k], t));
    }

    ctx.save();
    if (s.shake > 0) {
      ctx.translate((Math.random() - 0.5) * s.shake, (Math.random() - 0.5) * s.shake);
    }

    // sky
    const sky = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
    sky.addColorStop(0, theme.skyTop);
    sky.addColorStop(1, theme.skyBottom);
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);

    // sun/glow
    const sunGlow = ctx.createRadialGradient(WIDTH - 140, 100, 10, WIDTH - 140, 100, 160);
    sunGlow.addColorStop(0, theme.sun);
    sunGlow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sunGlow;
    ctx.fillRect(WIDTH - 340, -100, 400, 400);

    // clouds
    for (const c of s.clouds) drawCloud(ctx, c.x, c.y, c.scale);

    // far hills
    ctx.fillStyle = theme.hillFar;
    for (const h of s.hills) drawHill(ctx, h.x - 130, GROUND_Y - 20, 220, 110 + h.seed * 40);
    // near hills
    ctx.fillStyle = theme.hillNear;
    for (const h of s.hills) drawHill(ctx, h.x, GROUND_Y + 10, 260, 90 + h.seed * 30);

    // trees
    for (const tr of s.trees) drawTree(ctx, tr.x, GROUND_Y + 6, theme, 0.7 + tr.seed * 0.5);

    // ground
    ctx.fillStyle = theme.ground;
    ctx.fillRect(0, GROUND_Y + 34, WIDTH, HEIGHT - GROUND_Y - 34);
    ctx.fillStyle = theme.groundDark;
    ctx.fillRect(0, GROUND_Y + 34, WIDTH, 10);
    // path stripes
    ctx.fillStyle = theme.path;
    const stripeOffset = (s.distance * 0.6) % 80;
    for (let x = -80 + stripeOffset; x < WIDTH; x += 80) {
      ctx.beginPath();
      ctx.ellipse(x, GROUND_Y + 55, 26, 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // entities
    for (const e of s.entities) drawEntity(ctx, e, s);

    // particles behind player? draw after player for pop
    drawPlayer(ctx, s.player, s);

    for (const pt of s.particles) drawParticle(ctx, pt);

    ctx.restore();

    // vignette
    const vig = ctx.createRadialGradient(WIDTH / 2, HEIGHT / 2, HEIGHT * 0.35, WIDTH / 2, HEIGHT / 2, HEIGHT * 0.9);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(0,0,0,0.18)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, WIDTH, HEIGHT);
  }

  function drawCloud(ctx, x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    for (const [dx, dy, r] of [
      [0, 0, 24],
      [24, -8, 20],
      [-24, -4, 18],
      [44, 2, 14],
      [-42, 4, 14],
    ]) {
      ctx.beginPath();
      ctx.arc(dx, dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHill(ctx, x, baseY, w, h) {
    ctx.beginPath();
    ctx.moveTo(x - w / 2, baseY);
    ctx.quadraticCurveTo(x, baseY - h, x + w / 2, baseY);
    ctx.closePath();
    ctx.fill();
  }

  function drawTree(ctx, x, y, theme, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.fillStyle = theme.trunk;
    roundRect(ctx, -6, -40, 12, 44, 4);
    ctx.fill();
    ctx.fillStyle = theme.tree;
    for (const [dx, dy, r] of [
      [0, -70, 30],
      [-20, -55, 22],
      [20, -55, 22],
    ]) {
      ctx.beginPath();
      ctx.arc(dx, dy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function drawEyes(ctx, x, y, look = 0) {
    for (const side of [-1, 1]) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.ellipse(x + side * 9, y, 7, 8.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2a2a3a';
      ctx.beginPath();
      ctx.arc(x + side * 9 + look, y + 1, 3.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(x + side * 9 + look - 1.2, y - 0.5, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawPlayer(ctx, p, s) {
    const x = p.x;
    const y = p.y + 34; // feet baseline offset to align art with ground path
    const airborne = !p.onGround;
    const squashY = p.pouncing ? 0.82 : airborne ? 1.08 : 1;
    const squashX = p.pouncing ? 1.12 : airborne ? 0.94 : 1;

    ctx.save();
    if (p.invincible > 0 && Math.floor(p.invincible * 14) % 2 === 0) ctx.globalAlpha = 0.35;
    ctx.translate(x, y - p.h + p.bob);
    ctx.scale(squashX, squashY);

    // star-power aura
    if (p.starPower > 0) {
      ctx.save();
      ctx.globalAlpha = 0.5 + Math.sin(s.time * 20) * 0.2;
      const g = ctx.createRadialGradient(0, 10, 4, 0, 10, 46);
      g.addColorStop(0, 'rgba(255,224,102,0.6)');
      g.addColorStop(1, 'rgba(255,224,102,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 10, 46, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    if (p.speedBoost > 0) {
      ctx.save();
      ctx.strokeStyle = 'rgba(138,92,255,0.55)';
      ctx.lineWidth = 4;
      for (let i = 0; i < 3; i++) {
        ctx.beginPath();
        ctx.moveTo(-30 - i * 10, 10 + i * 6);
        ctx.lineTo(-55 - i * 10, 10 + i * 6);
        ctx.stroke();
      }
      ctx.restore();
    }

    // tail
    const tailWag = Math.sin(p.legPhase * (airborne ? 0 : 1) + (airborne ? 6 : 0)) * 12;
    ctx.fillStyle = '#e8823a';
    ctx.beginPath();
    ctx.moveTo(-22, 4);
    ctx.quadraticCurveTo(-46, -6 + tailWag, -40, -26 - (airborne ? 10 : 0));
    ctx.quadraticCurveTo(-34, -10, -18, -6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff6ea';
    ctx.beginPath();
    ctx.ellipse(-38, -22 - (airborne ? 10 : 0), 6, 5, 0.4, 0, Math.PI * 2);
    ctx.fill();

    // legs
    const legSwing = airborne ? 18 : Math.sin(p.legPhase) * 16;
    ctx.strokeStyle = '#e8823a';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-10, 18);
    ctx.lineTo(-10 + legSwing * (airborne ? -0.3 : 1), 34);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(10, 18);
    ctx.lineTo(10 - legSwing * (airborne ? -0.3 : 1), 34);
    ctx.stroke();

    // body
    const bodyGrad = ctx.createLinearGradient(0, -34, 0, 20);
    bodyGrad.addColorStop(0, '#ffab5e');
    bodyGrad.addColorStop(1, '#e8823a');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.ellipse(0, -6, 24, 26, 0, 0, Math.PI * 2);
    ctx.fill();

    // belly
    ctx.fillStyle = '#fff6ea';
    ctx.beginPath();
    ctx.ellipse(1, 2, 14, 15, 0, 0, Math.PI * 2);
    ctx.fill();

    // ears
    ctx.fillStyle = '#e8823a';
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(side * 12, -26);
      ctx.lineTo(side * 24, -46);
      ctx.lineTo(side * 4, -30);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ffd8b8';
      ctx.beginPath();
      ctx.moveTo(side * 13, -29);
      ctx.lineTo(side * 20, -41);
      ctx.lineTo(side * 8, -30);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#e8823a';
    }

    // head
    const headGrad = ctx.createLinearGradient(0, -46, 0, -14);
    headGrad.addColorStop(0, '#ffb670');
    headGrad.addColorStop(1, '#f0913f');
    ctx.fillStyle = headGrad;
    ctx.beginPath();
    ctx.ellipse(0, -30, 19, 17, 0, 0, Math.PI * 2);
    ctx.fill();

    // muzzle
    ctx.fillStyle = '#fff6ea';
    ctx.beginPath();
    ctx.ellipse(0, -24, 10, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2a2a3a';
    ctx.beginPath();
    ctx.ellipse(0, -26, 2.6, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();

    drawEyes(ctx, 0, -33, airborne ? 1 : 0);

    // cheeks
    ctx.fillStyle = 'rgba(255,150,150,0.45)';
    ctx.beginPath();
    ctx.ellipse(-13, -25, 4, 3, 0, 0, Math.PI * 2);
    ctx.ellipse(13, -25, 4, 3, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
    ctx.restore();
  }

  function drawEntity(ctx, e, s) {
    if (e.type === 'hazard') {
      const y = e.y + 34;
      if (e.kind === 'rock') {
        const g = ctx.createLinearGradient(0, y - e.h, 0, y);
        g.addColorStop(0, '#c9c2d8');
        g.addColorStop(1, '#8f88a3');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(e.x - e.w / 2, y);
        ctx.lineTo(e.x - e.w / 2 + 6, y - e.h);
        ctx.lineTo(e.x + e.w / 2 - 8, y - e.h + 6);
        ctx.lineTo(e.x + e.w / 2, y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#8a5a3b';
        roundRect(ctx, e.x - e.w / 2, y - e.h, e.w, e.h, 8);
        ctx.fill();
        ctx.strokeStyle = 'rgba(0,0,0,0.15)';
        ctx.lineWidth = 2;
        for (let i = 1; i < 4; i++) {
          ctx.beginPath();
          ctx.moveTo(e.x - e.w / 2, y - (e.h / 4) * i);
          ctx.lineTo(e.x + e.w / 2, y - (e.h / 4) * i);
          ctx.stroke();
        }
      }
      return;
    }

    if (e.type === 'collectible') {
      const def = COLLECTIBLES[e.kind];
      const bobY = e.y + Math.sin(s.time * 4 + e.bob) * 6 + 34;
      ctx.save();
      ctx.translate(e.x, bobY);
      const glow = ctx.createRadialGradient(0, 0, 2, 0, 0, 22);
      glow.addColorStop(0, 'rgba(255,255,255,0.5)');
      glow.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.fill();

      if (e.kind === 'apple') {
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.arc(0, 2, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff88';
        ctx.beginPath();
        ctx.ellipse(-4, -2, 3, 4, 0.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#5a3a20';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(0, -9);
        ctx.lineTo(2, -14);
        ctx.stroke();
        ctx.fillStyle = '#4fbf6a';
        ctx.beginPath();
        ctx.ellipse(5, -13, 5, 3, 0.6, 0, Math.PI * 2);
        ctx.fill();
      } else if (e.kind === 'star') {
        drawStar(ctx, 0, 0, 5, 12, 5, def.color);
      } else if (e.kind === 'gem') {
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(10, -2);
        ctx.lineTo(0, 13);
        ctx.lineTo(-10, -2);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffffff77';
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(4, -3);
        ctx.lineTo(-3, -1);
        ctx.closePath();
        ctx.fill();
      } else if (e.kind === 'heart') {
        ctx.fillStyle = def.color;
        ctx.beginPath();
        ctx.moveTo(0, 10);
        ctx.bezierCurveTo(-16, -4, -8, -16, 0, -6);
        ctx.bezierCurveTo(8, -16, 16, -4, 0, 10);
        ctx.fill();
      } else if (e.kind === 'boot') {
        ctx.fillStyle = def.color;
        roundRect(ctx, -10, -10, 14, 12, 3);
        ctx.fill();
        roundRect(ctx, -12, 2, 22, 8, 3);
        ctx.fill();
      }
      ctx.restore();
      return;
    }

    // enemies
    const y = e.y + 34;
    if (e.kind === 'grump') {
      ctx.save();
      ctx.translate(e.x, y);
      const squish = 1 + Math.sin(s.time * 6 + e.phase) * 0.05;
      ctx.scale(1, squish);
      const g = ctx.createLinearGradient(0, -e.h, 0, 0);
      g.addColorStop(0, '#b48cf0');
      g.addColorStop(1, '#8a5cd6');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, -e.h / 2, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#5a3a90';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-14, -e.h + 6);
      ctx.lineTo(-4, -e.h + 10);
      ctx.moveTo(14, -e.h + 6);
      ctx.lineTo(4, -e.h + 10);
      ctx.stroke();
      drawEyes(ctx, 0, -e.h / 2, 0);
      ctx.restore();
    } else if (e.kind === 'bounder') {
      ctx.save();
      ctx.translate(e.x, y);
      const g = ctx.createLinearGradient(0, -e.h, 0, 0);
      g.addColorStop(0, '#ff8fb0');
      g.addColorStop(1, '#e8577f');
      ctx.fillStyle = g;
      roundRect(ctx, -e.w / 2, -e.h, e.w, e.h * 0.7, 14);
      ctx.fill();
      ctx.fillStyle = '#fff';
      for (const dx of [-14, 0, 14]) {
        ctx.beginPath();
        ctx.arc(dx, -e.h + 8, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      drawEyes(ctx, 0, -e.h * 0.55, 0);
      ctx.fillStyle = '#e8577f';
      ctx.beginPath();
      ctx.ellipse(-e.w / 2 + 4, 0, 5, 8, 0, 0, Math.PI * 2);
      ctx.ellipse(e.w / 2 - 4, 0, 5, 8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    } else if (e.kind === 'puffer') {
      ctx.save();
      ctx.translate(e.x, e.y + 34);
      const wing = Math.sin(s.time * 16 + e.phase) * 14;
      ctx.fillStyle = 'rgba(255,255,255,0.6)';
      ctx.beginPath();
      ctx.ellipse(-16, wing * 0.2, 14, 6, 0.3, 0, Math.PI * 2);
      ctx.ellipse(16, -wing * 0.2, 14, 6, -0.3, 0, Math.PI * 2);
      ctx.fill();
      const g = ctx.createLinearGradient(0, -e.h / 2, 0, e.h / 2);
      g.addColorStop(0, '#ffe07a');
      g.addColorStop(1, '#ffb84a');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(0, 0, e.w / 2, e.h / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      drawEyes(ctx, 0, -2, 0);
      ctx.restore();
    }
  }

  function drawStar(ctx, cx, cy, spikes, outerR, innerR, color) {
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR);
    for (let i = 0; i < spikes; i++) {
      let x = cx + Math.cos(rot) * outerR;
      let y = cy + Math.sin(rot) * outerR;
      ctx.lineTo(x, y);
      rot += step;
      x = cx + Math.cos(rot) * innerR;
      y = cy + Math.sin(rot) * innerR;
      ctx.lineTo(x, y);
      rot += step;
    }
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  function drawParticle(ctx, pt) {
    if (pt.kind === 'text') {
      ctx.save();
      ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
      ctx.fillStyle = pt.color;
      ctx.font = 'bold 18px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.strokeStyle = 'rgba(0,0,0,0.35)';
      ctx.lineWidth = 3;
      ctx.strokeText(pt.text, pt.x, pt.y + 34);
      ctx.fillText(pt.text, pt.x, pt.y + 34);
      ctx.restore();
      return;
    }
    ctx.save();
    ctx.globalAlpha = clamp(pt.life / pt.maxLife, 0, 1);
    ctx.fillStyle = pt.color;
    ctx.beginPath();
    ctx.arc(pt.x, pt.y + 34, pt.size || 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // -------------------------------------------------------------------------
  // Game loop
  // -------------------------------------------------------------------------
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    let last = performance.now();

    function frame(now) {
      const dt = Math.min(0.033, (now - last) / 1000);
      last = now;
      const s = stateRef.current;
      if (s && phase === 'playing' && !s.gameOver) {
        step(s, dt);
        setHud({ score: Math.round(s.score), best: Math.round(Math.max(s.best, s.score)), lives: s.lives, combo: s.combo });
        if (s.gameOver) setPhase('gameover');
      }
      if (s) drawScene(ctx, s);
      rafRef.current = requestAnimationFrame(frame);
    }
    rafRef.current = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  // initialize a static preview world for the menu background
  useEffect(() => {
    if (!stateRef.current) stateRef.current = makeWorld();
  }, [makeWorld]);

  // -------------------------------------------------------------------------
  // Touch controls
  // -------------------------------------------------------------------------
  const handleTouchJump = (e) => {
    e.preventDefault();
    if (phase === 'menu' || phase === 'gameover') startGame();
    else doJump();
  };
  const handleTouchPounce = (e) => {
    e.preventDefault();
    doPounce();
  };

  return (
    <div className="w-full h-full min-h-screen flex flex-col items-center justify-center bg-[#0a0a12] py-6 px-3 select-none">
      <h1 className="text-3xl md:text-4xl font-extrabold mb-3 tracking-tight bg-gradient-to-r from-orange-300 via-pink-300 to-purple-300 bg-clip-text text-transparent">
        Pip&apos;s Pounce Run
      </h1>
      <div
        className="relative rounded-2xl overflow-hidden shadow-2xl border border-white/10"
        style={{ width: '100%', maxWidth: 960, aspectRatio: `${WIDTH} / ${HEIGHT}` }}
      >
        <canvas
          ref={canvasRef}
          width={WIDTH}
          height={HEIGHT}
          className="w-full h-full block"
          style={{ imageRendering: 'auto' }}
        />

        {/* HUD */}
        {phase === 'playing' || phase === 'paused' ? (
          <div className="absolute top-0 left-0 right-0 flex items-center justify-between px-4 py-3 text-white pointer-events-none">
            <div className="flex items-center gap-3 bg-black/30 backdrop-blur-sm px-3 py-1.5 rounded-full">
              <span className="font-bold text-lg">{hud.score}</span>
              <span className="text-xs text-white/60">best {hud.best}</span>
              {hud.combo > 1 && <span className="text-xs font-bold text-yellow-300">x{hud.combo}</span>}
            </div>
            <div className="flex gap-1 bg-black/30 backdrop-blur-sm px-3 py-1.5 rounded-full">
              {Array.from({ length: hud.lives }).map((_, i) => (
                <span key={i} className="text-pink-400 text-lg leading-none">♥</span>
              ))}
            </div>
          </div>
        ) : null}

        {phase === 'menu' && (
          <Overlay>
            <h2 className="text-2xl font-bold mb-2 text-white">Pounce, collect, and run!</h2>
            <p className="text-white/70 max-w-sm mb-6 text-sm leading-relaxed">
              Jump over rocks and logs, pounce down on grumps &amp; bounders from above, and
              gobble apples, stars, gems and hearts as the colorful world rolls by.
            </p>
            <PrimaryButton onClick={startGame}>Start Run</PrimaryButton>
            <Controls />
          </Overlay>
        )}

        {phase === 'paused' && (
          <Overlay>
            <h2 className="text-2xl font-bold mb-6 text-white">Paused</h2>
            <PrimaryButton onClick={togglePause}>Resume</PrimaryButton>
          </Overlay>
        )}

        {phase === 'gameover' && (
          <Overlay>
            <h2 className="text-2xl font-bold mb-1 text-white">Run over!</h2>
            <p className="text-white/70 mb-1">
              Score: <span className="font-bold text-white">{Math.round(stateRef.current?.score || 0)}</span>
            </p>
            <p className="text-white/50 mb-6 text-sm">Best: {Math.round(stateRef.current?.best || 0)}</p>
            <PrimaryButton onClick={startGame}>Run Again</PrimaryButton>
          </Overlay>
        )}

        {/* touch controls */}
        {phase === 'playing' && (
          <div className="absolute bottom-0 left-0 right-0 flex justify-between p-4 md:hidden">
            <button
              onTouchStart={handleTouchPounce}
              className="w-20 h-20 rounded-full bg-white/15 backdrop-blur-sm border border-white/20 active:bg-white/30 text-white font-bold text-sm"
            >
              Pounce
            </button>
            <button
              onTouchStart={handleTouchJump}
              className="w-20 h-20 rounded-full bg-white/15 backdrop-blur-sm border border-white/20 active:bg-white/30 text-white font-bold text-sm"
            >
              Jump
            </button>
          </div>
        )}

        {phase === 'playing' && (
          <button
            onClick={togglePause}
            className="absolute top-3 right-3 hidden md:flex w-9 h-9 rounded-full bg-black/30 hover:bg-black/50 text-white items-center justify-center text-sm"
            aria-label="Pause"
          >
            ❚❚
          </button>
        )}
      </div>
      <Controls compact />
    </div>
  );
}

function Overlay({ children }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/55 backdrop-blur-[2px] text-center px-6">
      {children}
    </div>
  );
}

function PrimaryButton({ onClick, children }) {
  return (
    <button
      onClick={onClick}
      className="px-8 py-3 rounded-full font-bold text-white bg-gradient-to-r from-orange-400 via-pink-400 to-purple-400 shadow-lg hover:brightness-110 active:scale-95 transition"
    >
      {children}
    </button>
  );
}

function Controls({ compact }) {
  return (
    <div className={`mt-4 text-white/50 text-xs ${compact ? 'hidden md:block' : ''}`}>
      <span className="mr-4">⬆ / Space — Jump</span>
      <span className="mr-4">⬇ — Pounce</span>
      <span>P — Pause</span>
    </div>
  );
}
