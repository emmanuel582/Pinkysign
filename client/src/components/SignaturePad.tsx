import { useEffect, useRef, useState } from 'react';
import { Eraser, PenLine, Type, Upload } from 'lucide-react';
import clsx from 'clsx';

export const SIG_FONTS = ['Dancing Script', 'Great Vibes', 'Caveat', 'Homemade Apple'];
const INKS = [
  { name: 'Black', color: '#111114' },
  { name: 'Blue', color: '#1d3fbf' },
  { name: 'Navy', color: '#0b1d4d' },
];

/** Crop transparent edges from a canvas and return a PNG data URL. */
function trimCanvas(src: HTMLCanvasElement, pad = 8): string | null {
  const ctx = src.getContext('2d')!;
  const { width, height } = src;
  const data = ctx.getImageData(0, 0, width, height).data;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] > 8) {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  minX = Math.max(0, minX - pad); minY = Math.max(0, minY - pad);
  maxX = Math.min(width, maxX + pad); maxY = Math.min(height, maxY + pad);
  const out = document.createElement('canvas');
  out.width = maxX - minX; out.height = maxY - minY;
  out.getContext('2d')!.drawImage(src, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return out.toDataURL('image/png');
}

export function renderTyped(text: string, font: string, color: string, initials = false) {
  const c = document.createElement('canvas');
  c.width = 900; c.height = 260;
  const ctx = c.getContext('2d')!;
  let size = initials ? 150 : 120;
  ctx.font = `${size}px "${font}"`;
  while (ctx.measureText(text).width > 840 && size > 30) { size -= 4; ctx.font = `${size}px "${font}"`; }
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 30, 135);
  return trimCanvas(c);
}

export function SignaturePad({ kind, defaultName, onChange }: { kind: 'signature' | 'initials'; defaultName: string; onChange: (dataUrl: string | null) => void }) {
  const [tab, setTab] = useState<'type' | 'draw' | 'upload'>('type');
  const [ink, setInk] = useState(INKS[0].color);
  const initialText = kind === 'initials' ? defaultName.split(/\s+/).filter(Boolean).map((p) => p[0]?.toUpperCase()).join('') : defaultName;
  const [typed, setTyped] = useState(initialText);
  const [font, setFont] = useState(SIG_FONTS[0]);
  const [uploaded, setUploaded] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const last = useRef<{ x: number; y: number } | null>(null);
  const [hasInk, setHasInk] = useState(false);

  useEffect(() => {
    if (tab === 'type') {
      document.fonts.load(`40px "${font}"`).finally(() => onChange(typed.trim() ? renderTyped(typed.trim(), font, ink, kind === 'initials') : null));
    } else if (tab === 'upload') onChange(uploaded);
    else onChange(hasInk && canvasRef.current ? trimCanvas(canvasRef.current) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, typed, font, ink, uploaded]);

  useEffect(() => {
    if (tab !== 'draw') return;
    const c = canvasRef.current!;
    const r = c.getBoundingClientRect();
    c.width = r.width * 2; c.height = r.height * 2;
    setHasInk(false);
  }, [tab]);

  const pos = (e: React.PointerEvent) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) * 2, y: (e.clientY - r.top) * 2 };
  };
  const down = (e: React.PointerEvent) => { drawing.current = true; last.current = pos(e); (e.target as Element).setPointerCapture(e.pointerId); };
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return;
    const ctx = canvasRef.current!.getContext('2d')!;
    const p = pos(e);
    ctx.strokeStyle = ink; ctx.lineWidth = 5 * (e.pressure && e.pointerType === 'pen' ? 0.6 + e.pressure : 1); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(last.current!.x, last.current!.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p;
    if (!hasInk) setHasInk(true);
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false;
    onChange(canvasRef.current ? trimCanvas(canvasRef.current) : null);
  };
  const clear = () => {
    const c = canvasRef.current!;
    c.getContext('2d')!.clearRect(0, 0, c.width, c.height);
    setHasInk(false); onChange(null);
  };
  const onFile = (f?: File) => {
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // remove near-white background so the signature sits on the page cleanly
        const c = document.createElement('canvas');
        const s = Math.min(1, 900 / img.width);
        c.width = img.width * s; c.height = img.height * s;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const d = ctx.getImageData(0, 0, c.width, c.height);
        for (let i = 0; i < d.data.length; i += 4) {
          const v = (d.data[i] + d.data[i + 1] + d.data[i + 2]) / 3;
          if (v > 225) d.data[i + 3] = 0;
        }
        ctx.putImageData(d, 0, 0);
        setUploaded(trimCanvas(c));
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(f);
  };

  const tabs = [
    { id: 'type', label: 'Type', icon: Type },
    { id: 'draw', label: 'Draw', icon: PenLine },
    { id: 'upload', label: 'Upload', icon: Upload },
  ] as const;

  return (
    <div>
      <div className="flex items-center justify-between gap-3 mb-3">
        <div className="seg">
          {tabs.map((t) => (
            <button key={t.id} type="button" onClick={() => setTab(t.id)} className={clsx('seg-item', tab === t.id && 'seg-active')}>
              <t.icon size={14} /> {t.label}
            </button>
          ))}
        </div>
        {tab !== 'upload' && (
          <div className="flex items-center gap-1.5">
            {INKS.map((i) => (
              <button key={i.color} type="button" title={i.name} onClick={() => setInk(i.color)}
                className={clsx('h-5 w-5 rounded-full ring-offset-2 ring-offset-[var(--color-surface)] transition', ink === i.color ? 'ring-2 ring-brand' : 'ring-1 ring-line-muted')}
                style={{ background: i.color }} />
            ))}
          </div>
        )}
      </div>

      {tab === 'type' && (
        <div className="space-y-3">
          <input className="input" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={kind === 'initials' ? 'Your initials' : 'Your full name'} maxLength={kind === 'initials' ? 5 : 60} />
          <div className="grid grid-cols-2 gap-2">
            {SIG_FONTS.map((f) => (
              <button key={f} type="button" onClick={() => setFont(f)}
                className={clsx('paper h-[76px] rounded-lg px-3 text-left truncate transition border-2', font === f ? 'border-brand' : 'border-transparent hover:border-line-muted')}
                style={{ fontFamily: `"${f}"`, color: ink, fontSize: kind === 'initials' ? 34 : 28 }}>
                {typed || (kind === 'initials' ? 'AB' : 'Your name')}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'draw' && (
        <div className="relative">
          <canvas ref={canvasRef} className="paper w-full h-[180px] rounded-lg touch-none cursor-crosshair"
            onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
          <div className="pointer-events-none absolute left-6 right-6 bottom-10 border-b border-dashed border-black/20" />
          {!hasInk && <div className="pointer-events-none absolute inset-0 grid place-items-center text-sm text-black/35">Draw your {kind} here</div>}
          <button type="button" onClick={clear} className="absolute top-2 right-2 btn-ghost-dark"><Eraser size={14} /> Clear</button>
        </div>
      )}

      {tab === 'upload' && (
        <label className="paper flex h-[180px] cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-black/15 text-black/50 hover:border-brand/60 transition"
          onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); onFile(e.dataTransfer.files[0]); }}>
          {uploaded ? <img src={uploaded} className="max-h-[140px] max-w-[85%] object-contain" /> : (<><Upload size={22} /><span className="mt-2 text-sm">Upload an image of your {kind}</span><span className="text-xs mt-1">PNG or JPG · white background is removed</span></>)}
          <input type="file" accept="image/png,image/jpeg" className="hidden" onChange={(e) => onFile(e.target.files?.[0])} />
        </label>
      )}
    </div>
  );
}
