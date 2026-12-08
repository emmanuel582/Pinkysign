import { useEffect, useRef, useState } from 'react';

interface HubNode {
  name: string;
  code: string;
  country: string;
  role: string;
  lat: number;
  lng: number;
  hub?: boolean;
}

const NODES: HubNode[] = [
  // Primary touring hubs (cycles smoothly with cubic smoothstep camera pan)
  { name: 'Brisbane', code: 'AU', country: 'au', role: 'Pink Tax HQ', lat: -27.47, lng: 153.02, hub: true },
  { name: 'Sydney', code: 'AU', country: 'au', role: 'Client Signing', lat: -33.87, lng: 151.21, hub: true },
  { name: 'Singapore', code: 'SG', country: 'sg', role: 'Client Signing', lat: 1.35, lng: 103.82, hub: true },
  { name: 'London', code: 'UK', country: 'gb', role: 'Client Signing', lat: 51.51, lng: -0.13, hub: true },
  { name: 'Lagos', code: 'NG', country: 'ng', role: 'Client Signing', lat: 6.52, lng: 3.38, hub: true },
  { name: 'New York', code: 'US', country: 'us', role: 'Client Signing', lat: 40.71, lng: -74.01, hub: true },
  // Secondary regional nodes firing animated pink laser beams to nearest hub
  { name: 'Melbourne', code: 'AU', country: 'au', role: 'Client', lat: -37.81, lng: 144.96 },
  { name: 'Perth', code: 'AU', country: 'au', role: 'Client', lat: -31.95, lng: 115.86 },
  { name: 'Auckland', code: 'NZ', country: 'nz', role: 'Client', lat: -36.85, lng: 174.76 },
  { name: 'Tokyo', code: 'JP', country: 'jp', role: 'Client', lat: 35.68, lng: 139.65 },
  { name: 'Dubai', code: 'AE', country: 'ae', role: 'Client', lat: 25.20, lng: 55.27 },
  { name: 'Frankfurt', code: 'DE', country: 'de', role: 'Client', lat: 50.11, lng: 8.68 },
  { name: 'Johannesburg', code: 'ZA', country: 'za', role: 'Client', lat: -26.20, lng: 28.05 },
  { name: 'Toronto', code: 'CA', country: 'ca', role: 'Client', lat: 43.65, lng: -79.38 },
  { name: 'San Francisco', code: 'US', country: 'us', role: 'Client', lat: 37.77, lng: -122.42 },
  { name: 'Mumbai', code: 'IN', country: 'in', role: 'Client', lat: 19.08, lng: 72.88 },
  { name: 'Hong Kong', code: 'HK', country: 'hk', role: 'Client', lat: 22.32, lng: 114.17 },
  { name: 'Dublin', code: 'IE', country: 'ie', role: 'Client', lat: 53.35, lng: -6.26 },
  { name: 'Nairobi', code: 'KE', country: 'ke', role: 'Client', lat: -1.29, lng: 36.82 },
];

// Accurate simplified Natural-Earth continent polygons [lng, lat] for dense dotted world map
const CONTINENTS: [number, number][][] = [
  // Australia
  [[114,-22],[122,-18],[130,-12],[136,-12],[142,-11],[146,-18],[153,-26],[151,-34],[147,-38],[140,-38],[135,-34],[128,-32],[122,-34],[115,-34],[113,-26]],
  // Tasmania
  [[144.5,-40.8],[148.2,-41.0],[147.5,-43.4],[145.2,-42.8]],
  // New Zealand
  [[172.5,-34.5],[178.5,-37.5],[175.5,-41.4],[170.5,-45.8],[166.5,-46.2],[171.5,-41.0],[174.0,-38.0]],
  // Papua New Guinea & Indonesia
  [[141,-2.5],[150,-6],[150,-10],[141,-9]],
  [[95,5],[105,-6],[115,-8],[125,-8],[130,-4],[118,2],[106,-1]],
  // Europe
  [[-9,37],[-9,43],[-2,43],[3,43],[7,44],[12,45],[16,40],[23,37],[28,41],[30,46],[38,47],[42,55],[58,60],[55,68],[32,70],[20,70],[12,65],[5,61],[9,55],[4,52],[-5,48]],
  // UK & Ireland
  [[-6,50],[1.5,51],[1,53],[-2,58],[-6,57],[-5,52]],
  [[-10,51.5],[-6,52],[-6,55],[-9.5,54]],
  // Africa
  [[-17,15],[-13,28],[-6,36],[10,37],[25,32],[33,31],[43,12],[51,11],[41,-1],[40,-15],[35,-24],[28,-33],[18,-35],[12,-18],[9,4],[-5,5],[-15,11]],
  // Madagascar
  [[44,-25],[49,-12],[50,-16],[47,-25]],
  // Asia
  [[27,40],[36,36],[42,37],[48,30],[59,22],[52,15],[44,13],[36,28],[38,37],[48,40],[52,46],[60,55],[62,68],[90,72],[135,71],[168,66],[160,56],[142,54],[138,44],[130,40],[126,35],[122,38],[120,30],[114,22],[108,16],[105,10],[100,13],[98,2],[103,1],[104,5],[97,16],[90,22],[80,8],[72,20],[67,25],[57,26],[49,30]],
  // Japan
  [[130,31],[136,34],[141,38],[145,44],[141,45],[139,38],[131,34]],
  // Philippines
  [[120,18],[124,14],[126,7],[122,7],[120,14]],
  // North America
  [[-166,65],[-155,71],[-135,69],[-115,69],[-95,69],[-80,63],[-64,60],[-55,52],[-66,44],[-70,41],[-76,35],[-81,25],[-83,30],[-90,29],[-97,26],[-97,19],[-87,21],[-84,10],[-78,8],[-84,11],[-92,15],[-105,20],[-112,30],[-117,33],[-124,42],[-125,49],[-135,58],[-152,60],[-164,56]],
  // Greenland
  [[-52,60],[-42,60],[-20,70],[-18,80],[-45,82],[-68,76],[-55,68]],
  // South America
  [[-80,9],[-75,11],[-62,10],[-50,1],[-35,-6],[-38,-14],[-42,-23],[-52,-33],[-65,-42],[-68,-54],[-74,-52],[-73,-40],[-71,-20],[-81,-5],[-78,2]],
];

function pointInPoly(x: number, y: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0], yi = poly[i][1];
    const xj = poly[j][0], yj = poly[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

function isLand(lng: number, lat: number): boolean {
  for (const poly of CONTINENTS) {
    if (pointInPoly(lng, lat, poly)) return true;
  }
  return false;
}

interface DotPt {
  lng: number;
  lat: number;
}

function generateMapDots(): DotPt[] {
  const pts: DotPt[] = [];
  let idx = 0;
  // Dense uniform grid matching pxxl.app's dotted-map aesthetic
  for (let lat = -56; lat <= 72; lat += 1.65) {
    const cosLat = Math.cos((lat * Math.PI) / 180);
    const stepLng = 1.75 / Math.max(0.32, cosLat);
    for (let lng = -178; lng <= 178; lng += stepLng) {
      idx++;
      if (isLand(lng, lat)) {
        if (((idx * 7919) % 100) / 100 < cosLat * cosLat * 1.35 + 0.15) {
          pts.push({ lng, lat });
        }
      }
    }
  }
  return pts;
}

const MAP_DOTS = generateMapDots();
const HUBS = NODES.filter((n) => n.hub);

function toVec(lat: number, lng: number): [number, number, number] {
  const la = (lat * Math.PI) / 180;
  const lo = (lng * Math.PI) / 180;
  return [Math.cos(la) * Math.cos(lo), Math.sin(la), Math.cos(la) * Math.sin(lo)];
}

function slerpArc(a: HubNode, b: HubNode, steps = 44): { lat: number; lng: number }[] {
  const out: { lat: number; lng: number }[] = [];
  let dLng = b.lng - a.lng;
  if (dLng > 180) dLng -= 360;
  if (dLng < -180) dLng += 360;
  const dist = Math.hypot(dLng, b.lat - a.lat);
  const arch = Math.min(18, dist * 0.16);
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let lng = a.lng + dLng * t;
    if (lng > 180) lng -= 360;
    if (lng < -180) lng += 360;
    const lat = a.lat + (b.lat - a.lat) * t + Math.sin(Math.PI * t) * arch;
    out.push({ lat: Math.max(-80, Math.min(82, lat)), lng });
  }
  return out;
}

interface ArcDef {
  pts: { lat: number; lng: number }[];
  steady: boolean;
  offset: number;
}

function buildArcs(): ArcDef[] {
  const arcs: ArcDef[] = [];
  // Steady white backbone connecting hubs
  const backbonePairs: [number, number][] = [
    [0, 1], [0, 2], [2, 3], [3, 4], [3, 5], [2, 4],
  ];
  for (const [i, j] of backbonePairs) {
    if (HUBS[i] && HUBS[j]) arcs.push({ pts: slerpArc(HUBS[i], HUBS[j]), steady: true, offset: 0 });
  }
  // Animated pink laser beams from each regional client node to its nearest hub
  let idx = 0;
  for (const node of NODES) {
    if (node.hub) continue;
    const nv = toVec(node.lat, node.lng);
    let best = HUBS[0];
    let bestDot = -2;
    for (const h of HUBS) {
      const hv = toVec(h.lat, h.lng);
      const d = nv[0] * hv[0] + nv[1] * hv[1] + nv[2] * hv[2];
      if (d > bestDot) { bestDot = d; best = h; }
    }
    arcs.push({ pts: slerpArc(node, best), steady: false, offset: (idx * 0.61) % 1 });
    idx++;
  }
  // Also fire live pulses between primary hubs
  for (const [i, j] of backbonePairs) {
    if (HUBS[i] && HUBS[j]) {
      arcs.push({ pts: slerpArc(HUBS[i], HUBS[j]), steady: false, offset: (idx * 0.61) % 1 });
      idx++;
    }
  }
  return arcs;
}

const ARCS = buildArcs();

/**
 * Exact 1:1 pxxl.app AuthFlatMap — live HTML5 2D canvas moving dotted world map,
 * steady white hub backbone, traveling #ff63f9 laser pulses, pulsing rings, and
 * smooth cubic-eased camera pan tour with floating hub pill.
 */
export function AuthFlatMap() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [pill, setPill] = useState<{ x: number; y: number; visible: boolean; hub: HubNode }>({
    x: 0, y: 0, visible: false, hub: HUBS[0],
  });

  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Preload crisp circular flag icons from flagcdn
    const flags = new Map<string, HTMLImageElement>();
    for (const n of NODES) {
      if (flags.has(n.country)) continue;
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.src = `https://flagcdn.com/w80/${n.country}.webp`;
      flags.set(n.country, img);
    }

    let w = 800;
    let h = 800;
    let dpr = Math.min(window.devicePixelRatio || 1, 2);

    const resize = () => {
      const r = wrap.getBoundingClientRect();
      w = Math.max(320, r.width);
      h = Math.max(320, r.height);
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.min(2048, Math.floor(w * dpr));
      canvas.height = Math.min(2048, Math.floor(h * dpr));
      ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    resize();

    const flatZoom = 1.9;
    const spinDur = 2.4;
    const dwellDur = 2.6;
    const cycleDur = spinDur + dwellDur;

    const project = (lng: number, lat: number, focusLng: number, focusLat: number) => {
      const size = Math.max(w, h) * 1.15;
      const xSpan = size * 0.96 * flatZoom;
      let dlng = lng - focusLng;
      while (dlng > 180) dlng -= 360;
      while (dlng < -180) dlng += 360;
      const x = w / 2 + (dlng / 180) * (xSpan / 2);
      const y = h / 2 - ((lat - focusLat) / 90) * (xSpan / 4);
      return { x, y };
    };

    let raf = 0;
    const start = performance.now();
    let lastPillUpdate = 0;

    const draw = (nowMs: number) => {
      const t = Math.max(0, (nowMs - start) / 1000);
      const stepIdx = ((Math.floor(t / cycleDur) % HUBS.length) + HUBS.length) % HUBS.length;
      const prevIdx = (stepIdx - 1 + HUBS.length) % HUBS.length;
      const inCycle = t % cycleDur;

      const fromHub = HUBS[prevIdx];
      const toHub = HUBS[stepIdx];

      const rawP = Math.min(1, inCycle / spinDur);
      const ease = rawP * rawP * (3 - 2 * rawP);

      let dLng = toHub.lng - fromHub.lng;
      if (dLng > 180) dLng -= 360;
      if (dLng < -180) dLng += 360;
      const focusLng = fromHub.lng + dLng * ease;
      const focusLat = fromHub.lat + (toHub.lat - fromHub.lat) * ease;

      ctx.clearRect(0, 0, w, h);

      // 1. Dense dotted continents (#c9c4d4 @ 0.55)
      ctx.fillStyle = '#c9c4d4';
      ctx.globalAlpha = 0.52;
      const dotR = 1.05;
      for (let i = 0; i < MAP_DOTS.length; i++) {
        const pt = MAP_DOTS[i];
        const p = project(pt.lng, pt.lat, focusLng, focusLat);
        if (p.x < -4 || p.x > w + 4 || p.y < -4 || p.y > h + 4) continue;
        ctx.fillRect(p.x - dotR, p.y - dotR, dotR * 2, dotR * 2);
      }

      // 2. Steady white hub backbone + animated pink laser pulses
      ctx.lineCap = 'round';
      for (const arc of ARCS) {
        const projPts = arc.pts.map((pt) => project(pt.lng, pt.lat, focusLng, focusLat));
        if (arc.steady) {
          ctx.globalAlpha = 0.28;
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = 1.3;
          ctx.beginPath();
          for (let i = 0; i < projPts.length; i++) {
            const p = projPts[i];
            if (i === 0 || Math.abs(p.x - projPts[i - 1].x) > w * 0.45) ctx.moveTo(p.x, p.y);
            else ctx.lineTo(p.x, p.y);
          }
          ctx.stroke();
        } else {
          const prog = (((t / 3.2 + arc.offset) % 1) * 1.6);
          const head = Math.min(1, prog);
          const tail = Math.max(0, prog - 0.6);
          if (head <= tail) continue;
          const totalSegs = projPts.length - 1;
          const iStart = Math.floor(tail * totalSegs);
          const iEnd = Math.min(totalSegs, Math.ceil(head * totalSegs));
          ctx.lineWidth = 1.5;
          for (let i = iStart; i < iEnd; i++) {
            const p0 = projPts[i];
            const p1 = projPts[i + 1];
            if (Math.abs(p1.x - p0.x) > w * 0.45) continue;
            const segT = (i / totalSegs - tail) / Math.max(0.01, head - tail);
            const alpha = Math.max(0, Math.min(1, 0.15 + segT * 0.78));
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = '#ff63f9';
            ctx.beginPath();
            ctx.moveTo(p0.x, p0.y);
            ctx.lineTo(p1.x, p1.y);
            ctx.stroke();
          }
        }
      }

      // 3. Pulsing rings & circular flag pins
      for (const node of NODES) {
        const p = project(node.lng, node.lat, focusLng, focusLat);
        if (p.x < -30 || p.x > w + 30 || p.y < -30 || p.y > h + 30) continue;

        const phase = (t * 0.8 + node.name.length * 0.13) % 1;
        const ringR = (node.hub ? 8 + phase * 18 : 3 + phase * 11) * 0.8;
        ctx.globalAlpha = (1 - phase) * (node.hub ? 0.88 : 0.6);
        ctx.strokeStyle = node.hub ? '#ff63f9' : '#a1a1aa';
        ctx.lineWidth = node.hub ? 1.5 : 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, ringR, 0, Math.PI * 2);
        ctx.stroke();

        const pinR = node.hub ? 6.5 : 4.5;
        const img = flags.get(node.country);
        ctx.globalAlpha = 1;
        ctx.save();
        ctx.beginPath();
        ctx.arc(p.x, p.y, pinR, 0, Math.PI * 2);
        ctx.clip();
        if (img && img.complete && img.naturalWidth > 0) {
          ctx.drawImage(img, p.x - pinR, p.y - pinR, pinR * 2, pinR * 2);
        } else {
          ctx.fillStyle = node.hub ? '#ff63f9' : '#71717a';
          ctx.fill();
        }
        ctx.restore();

        ctx.strokeStyle = node.hub ? '#ff63f9' : 'rgba(255,255,255,0.35)';
        ctx.lineWidth = node.hub ? 1.6 : 1;
        ctx.beginPath();
        ctx.arc(p.x, p.y, pinR + (node.hub ? 1.5 : 0), 0, Math.PI * 2);
        ctx.stroke();
      }

      // 4. Update floating active hub pill smoothly
      if (nowMs - lastPillUpdate > 50) {
        lastPillUpdate = nowMs;
        const activeP = project(toHub.lng, toHub.lat, focusLng, focusLat);
        const arrived = inCycle > spinDur - 0.15 && inCycle < cycleDur - 0.25;
        setPill({ x: activeP.x, y: activeP.y, visible: arrived, hub: toHub });
      }

      raf = requestAnimationFrame(draw);
    };

    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  return (
    <div ref={wrapRef} className="pointer-events-none absolute inset-0 select-none overflow-hidden bg-[#0d0d0d]">
      <canvas ref={canvasRef} aria-hidden="true" className="absolute inset-0 size-full" />

      {/* Active Hub Floating Pill — exact pxxl.app tourMarker */}
      <div
        className="absolute left-0 top-0 z-10 flex -translate-x-[14px] -translate-y-1/2 items-center gap-2 transition-opacity duration-300"
        style={{
          transform: `translate(${pill.x - 14}px, ${pill.y}px) translateY(-50%)`,
          opacity: pill.visible ? 1 : 0,
        }}
      >
        <span className="size-7 shrink-0 overflow-hidden rounded-full ring-2 ring-[#ff63f9] bg-[#141416]">
          <img
            src={`https://flagcdn.com/w80/${pill.hub.country}.webp`}
            alt={pill.hub.code}
            className="size-full object-cover"
          />
        </span>
        <span className="whitespace-nowrap rounded-full bg-black/80 px-2.5 py-1 text-xs text-white shadow-lg border border-white/10">
          {pill.hub.name}, {pill.hub.code} - <span className="font-semibold">{pill.hub.role}</span>
        </span>
      </div>

      {/* Exact pxxl.app bottom magenta-plum radial wash */}
      <div
        className="pointer-events-none absolute inset-0 z-20"
        style={{ background: 'linear-gradient(to top, rgba(255, 99, 249, 0.26), transparent 55%)' }}
      />
    </div>
  );
}
