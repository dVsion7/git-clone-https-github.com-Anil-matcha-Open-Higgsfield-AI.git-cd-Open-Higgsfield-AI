'use client';

import { useEffect, useRef, useState } from 'react';

const GRAVITY = 1400;
const FLAP_VELOCITY = -430;
const PIPE_GAP = 190;
const PIPE_WIDTH = 78;
const PIPE_SPEED = 190;
const PIPE_INTERVAL = 1450;
const BIRD_RADIUS = 16;
const STORAGE_KEY = 'sky-hopper-best-score';

export default function GamePage() {
  const canvasRef = useRef(null);
  const [status, setStatus] = useState('ready'); // ready | playing | over
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);

  const stateRef = useRef(null);
  const statusRef = useRef('ready');
  const flapRef = useRef(() => {});

  useEffect(() => {
    statusRef.current = status;
  }, [status]);

  useEffect(() => {
    const stored = Number(window.localStorage.getItem(STORAGE_KEY) || 0);
    setBest(stored);
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
      const rect = canvas.parentElement.getBoundingClientRect();
      width = rect.width;
      height = rect.height;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    resize();
    window.addEventListener('resize', resize);

    function freshState() {
      return {
        birdY: height / 2,
        birdV: 0,
        rotation: 0,
        pipes: [],
        timeSincePipe: 0,
        score: 0,
        particles: [],
      };
    }
    stateRef.current = freshState();

    function spawnPipe() {
      const margin = 60;
      const gapCenter = margin + Math.random() * (height - margin * 2 - PIPE_GAP) + PIPE_GAP / 2;
      stateRef.current.pipes.push({ x: width + PIPE_WIDTH, gapCenter, passed: false });
    }

    function flap() {
      const s = stateRef.current;
      if (statusRef.current === 'ready') {
        statusRef.current = 'playing';
        setStatus('playing');
      }
      if (statusRef.current === 'playing') {
        s.birdV = FLAP_VELOCITY;
      } else if (statusRef.current === 'over') {
        stateRef.current = freshState();
        statusRef.current = 'playing';
        setStatus('playing');
        setScore(0);
      }
    }

    function handleKey(e) {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        flap();
      }
    }

    flapRef.current = flap;
    window.addEventListener('keydown', handleKey);

    let lastTime = performance.now();
    let raf;

    function endGame() {
      statusRef.current = 'over';
      setStatus('over');
      const s = stateRef.current;
      const currentBest = Number(window.localStorage.getItem(STORAGE_KEY) || 0);
      if (s.score > currentBest) {
        window.localStorage.setItem(STORAGE_KEY, String(s.score));
        setBest(s.score);
      }
      for (let i = 0; i < 24; i++) {
        s.particles.push({
          x: width * 0.32,
          y: s.birdY,
          vx: (Math.random() - 0.5) * 260,
          vy: (Math.random() - 0.8) * 260,
          life: 1,
        });
      }
    }

    function update(dt) {
      const s = stateRef.current;

      s.particles.forEach((p) => {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += GRAVITY * 0.5 * dt;
        p.life -= dt * 1.2;
      });
      s.particles = s.particles.filter((p) => p.life > 0);

      if (statusRef.current !== 'playing') return;

      s.birdV += GRAVITY * dt;
      s.birdY += s.birdV * dt;
      s.rotation = Math.max(-0.5, Math.min(1.1, s.birdV / 600));

      s.timeSincePipe += dt * 1000;
      if (s.timeSincePipe >= PIPE_INTERVAL) {
        s.timeSincePipe = 0;
        spawnPipe();
      }

      const birdX = width * 0.32;
      s.pipes.forEach((pipe) => {
        pipe.x -= PIPE_SPEED * dt;
        if (!pipe.passed && pipe.x + PIPE_WIDTH < birdX) {
          pipe.passed = true;
          s.score += 1;
          setScore(s.score);
        }
      });
      s.pipes = s.pipes.filter((pipe) => pipe.x > -PIPE_WIDTH);

      if (s.birdY - BIRD_RADIUS < 0 || s.birdY + BIRD_RADIUS > height) {
        endGame();
        return;
      }

      for (const pipe of s.pipes) {
        const withinX = birdX + BIRD_RADIUS > pipe.x && birdX - BIRD_RADIUS < pipe.x + PIPE_WIDTH;
        if (withinX) {
          const gapTop = pipe.gapCenter - PIPE_GAP / 2;
          const gapBottom = pipe.gapCenter + PIPE_GAP / 2;
          if (s.birdY - BIRD_RADIUS < gapTop || s.birdY + BIRD_RADIUS > gapBottom) {
            endGame();
            return;
          }
        }
      }
    }

    function drawBackground() {
      const grad = ctx.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, '#1b1033');
      grad.addColorStop(0.55, '#3a1f5d');
      grad.addColorStop(1, '#7b3fa0');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);

      const t = performance.now() * 0.00003;
      ctx.fillStyle = 'rgba(255,255,255,0.5)';
      for (let i = 0; i < 40; i++) {
        const sx = (i * 97 + Math.sin(t * 3 + i) * 8) % width;
        const sy = (i * 53) % height;
        ctx.globalAlpha = 0.15 + (Math.sin(i * 12.9) + 1) * 0.15;
        ctx.beginPath();
        ctx.arc(sx, sy, 1.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    function drawPipes() {
      const s = stateRef.current;
      s.pipes.forEach((pipe) => {
        const gapTop = pipe.gapCenter - PIPE_GAP / 2;
        const gapBottom = pipe.gapCenter + PIPE_GAP / 2;
        const grad = ctx.createLinearGradient(pipe.x, 0, pipe.x + PIPE_WIDTH, 0);
        grad.addColorStop(0, '#3ddc97');
        grad.addColorStop(1, '#1fa876');
        ctx.fillStyle = grad;
        ctx.fillRect(pipe.x, 0, PIPE_WIDTH, gapTop);
        ctx.fillRect(pipe.x, gapBottom, PIPE_WIDTH, height - gapBottom);
        ctx.fillStyle = 'rgba(255,255,255,0.25)';
        ctx.fillRect(pipe.x - 4, gapTop - 16, PIPE_WIDTH + 8, 16);
        ctx.fillRect(pipe.x - 4, gapBottom, PIPE_WIDTH + 8, 16);
      });
    }

    function drawBird() {
      const s = stateRef.current;
      const birdX = width * 0.32;
      ctx.save();
      ctx.translate(birdX, s.birdY);
      ctx.rotate(s.rotation);
      ctx.fillStyle = '#ffd23f';
      ctx.beginPath();
      ctx.arc(0, 0, BIRD_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ff9f1c';
      ctx.beginPath();
      ctx.moveTo(BIRD_RADIUS - 2, 0);
      ctx.lineTo(BIRD_RADIUS + 10, -4);
      ctx.lineTo(BIRD_RADIUS + 10, 4);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#22223b';
      ctx.beginPath();
      ctx.arc(5, -5, 2.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    function drawParticles() {
      const s = stateRef.current;
      s.particles.forEach((p) => {
        ctx.globalAlpha = Math.max(p.life, 0);
        ctx.fillStyle = '#ffd23f';
        ctx.beginPath();
        ctx.arc(p.x, p.y, 3, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    }

    function draw() {
      drawBackground();
      drawPipes();
      drawBird();
      drawParticles();
    }

    function loop(now) {
      const dt = Math.min((now - lastTime) / 1000, 0.033);
      lastTime = now;
      update(dt);
      draw();
      raf = requestAnimationFrame(loop);
    }
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', handleKey);
    };
  }, []);

  const handlePointerDown = (e) => {
    e.preventDefault();
    flapRef.current();
  };

  return (
    <div style={styles.page}>
      <div style={styles.frame} onPointerDown={handlePointerDown}>
        <canvas ref={canvasRef} style={styles.canvas} />

        <div style={styles.hud}>
          <div style={styles.scoreBadge}>{score}</div>
        </div>

        {status !== 'playing' && (
          <div style={styles.overlay}>
            <h1 style={styles.title}>Sky Hopper</h1>
            {status === 'over' && (
              <div style={styles.resultBox}>
                <p style={styles.resultLabel}>Score</p>
                <p style={styles.resultScore}>{score}</p>
                <p style={styles.bestLabel}>Best: {best}</p>
              </div>
            )}
            <p style={styles.hint}>Tap, click, or press space to {status === 'over' ? 'try again' : 'start'}</p>
          </div>
        )}
      </div>
    </div>
  );
}

const styles = {
  page: {
    minHeight: '100dvh',
    width: '100%',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    background: '#0b0714',
    touchAction: 'none',
    overscrollBehavior: 'none',
  },
  frame: {
    position: 'relative',
    width: '100%',
    maxWidth: 480,
    height: '100dvh',
    overflow: 'hidden',
    boxShadow: '0 0 60px rgba(0,0,0,0.6)',
  },
  canvas: {
    display: 'block',
    width: '100%',
    height: '100%',
    touchAction: 'none',
  },
  hud: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    display: 'flex',
    justifyContent: 'center',
    padding: '18px 0',
    pointerEvents: 'none',
  },
  scoreBadge: {
    fontFamily: 'system-ui, sans-serif',
    fontSize: 44,
    fontWeight: 800,
    color: '#fff',
    textShadow: '0 2px 8px rgba(0,0,0,0.5)',
  },
  overlay: {
    position: 'absolute',
    inset: 0,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 18,
    background: 'rgba(11,7,20,0.35)',
    color: '#fff',
    fontFamily: 'system-ui, sans-serif',
    textAlign: 'center',
    padding: 24,
  },
  title: {
    fontSize: 42,
    fontWeight: 800,
    margin: 0,
    letterSpacing: -0.5,
    textShadow: '0 2px 10px rgba(0,0,0,0.5)',
  },
  resultBox: {
    background: 'rgba(255,255,255,0.1)',
    border: '1px solid rgba(255,255,255,0.2)',
    borderRadius: 16,
    padding: '16px 32px',
    backdropFilter: 'blur(6px)',
  },
  resultLabel: {
    margin: 0,
    fontSize: 13,
    opacity: 0.75,
    textTransform: 'uppercase',
    letterSpacing: 1,
  },
  resultScore: {
    margin: '4px 0',
    fontSize: 40,
    fontWeight: 800,
  },
  bestLabel: {
    margin: 0,
    fontSize: 14,
    opacity: 0.8,
  },
  hint: {
    margin: 0,
    fontSize: 15,
    opacity: 0.85,
  },
};
