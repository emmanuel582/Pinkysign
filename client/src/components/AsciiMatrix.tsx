import { useEffect, useMemo, useRef } from 'react';

const CHARSET = '..,:;~=+*#%@/\\|_^-<>[]{}()0123456789';

function buildStaticGrid(cols = 200, rows = 88): string {
  let seed = 1347967052;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const lines: string[] = [];
  for (let r = 0; r < rows; r++) {
    let row = '';
    for (let c = 0; c < cols; c++) {
      const s = Math.sin(r * 0.12) + Math.cos(c * 0.17) + Math.sin((r + c) * 0.055);
      if (r % 16 === 0 && c % 24 === 0) {
        row += '+';
      } else if (Math.abs(s) > 2.1) {
        row += '@';
      } else if (Math.abs(s) > 1.55) {
        row += CHARSET[Math.floor(rand() * CHARSET.length)];
      } else if (rand() > 0.84) {
        row += CHARSET[Math.floor(rand() * 10)];
      } else {
        row += ' ';
      }
    }
    lines.push(row);
  }
  return lines.join('\n');
}

interface Particle {
  x: number;
  y: number;
  glyph: string;
  life: number;
}

/**
 * Whisper-subtle pxxl.app hover-reactive ASCII matrix with proper opaque surface veil
 */
export function AsciiMatrix() {
  const rootRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const grid = useMemo(() => buildStaticGrid(), []);

  useEffect(() => {
    const root = rootRef.current;
    const canvas = canvasRef.current;
    if (!root || !canvas) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = 0;
    let height = 0;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);
    let hovering = false;
    let lastSpawn = 0;
    let lastIdle = 0;
    let raf = 0;
    const particles: Particle[] = [];

    const resize = () => {
      const r = root.getBoundingClientRect();
      width = Math.max(1, r.width);
      height = Math.max(1, r.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(root);
    resize();

    const spawn = (cx: number, cy: number, count: number, radius: number) => {
      for (let i = 0; i < count; i++) {
        const angle = (i / Math.max(1, count)) * Math.PI * 2 + Math.random() * 0.5;
        const dist = 8 + Math.random() * radius;
        particles.push({
          x: cx + Math.cos(angle) * dist,
          y: cy + Math.sin(angle) * dist,
          glyph: CHARSET[Math.floor(Math.random() * CHARSET.length)],
          life: 1,
        });
      }
      if (particles.length > 260) {
        particles.splice(0, particles.length - 260);
      }
    };

    const onMove = (e: PointerEvent) => {
      const r = root.getBoundingClientRect();
      const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom;
      hovering = inside;
      const now = performance.now();
      if (inside && now - lastSpawn > 24) {
        lastSpawn = now;
        spawn(e.clientX - r.left, e.clientY - r.top, 6, 76);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });

    const frame = (ts: number) => {
      if (!hovering && ts - lastIdle >= 75) {
        lastIdle = ts;
        const D = (ts * 5e-5) % 2;
        const tri = D <= 1 ? D : 2 - D;
        const ix = width * (0.12 + tri * 0.76);
        const iy = height * (0.5 + Math.sin(D * Math.PI * 2) * 0.22);
        spawn(ix, iy, 2, 34);
      }

      ctx.clearRect(0, 0, width, height);
      const isLight = document.documentElement.classList.contains('light');
      const rgb = isLight ? '17,17,20' : '255,255,255';
      ctx.font = '500 12px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';

      const decay = hovering ? 0.024 : 0.015;
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= decay;
        if (p.life <= 0) {
          particles.splice(i, 1);
          continue;
        }
        const alpha = Math.max(0, p.life * (isLight ? 0.16 : 0.22));
        ctx.fillStyle = `rgba(${rgb},${alpha.toFixed(3)})`;
        ctx.fillText(p.glyph, p.x, p.y);
      }

      raf = requestAnimationFrame(frame);
    };

    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('pointermove', onMove);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={rootRef} aria-hidden="true" className="pointer-events-none absolute inset-0 z-0 overflow-hidden opacity-65">
      <pre
        className="absolute -inset-[8%] select-none whitespace-pre font-mono text-[10.5px] font-medium leading-none tracking-[1px] text-fg"
        style={{ opacity: 0.06 }}
      >
        {grid}
      </pre>
      <canvas ref={canvasRef} className="absolute inset-0 size-full" />
      {/* Real opaque surface veil matching pxxl.app's bg-surface/75 so matrix stays whisper-clean */}
      <div className="absolute inset-0 bg-[#141415]/60 light:bg-[#f7f4f8]/65" />
    </div>
  );
}
