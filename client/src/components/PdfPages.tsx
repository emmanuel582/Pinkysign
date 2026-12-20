import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Loader2 } from 'lucide-react';
import { loadPdf, startRenderPage, type PdfDoc } from '../lib/pdf';

interface Props {
  url: string;
  headers?: Record<string, string>;
  maxWidth?: number;
  overlay?: (page: number, size: { w: number; h: number }) => ReactNode;
  onPageRef?: (page: number, el: HTMLDivElement | null) => void;
  onLoaded?: (pages: number) => void;
  pageProps?: (page: number) => React.HTMLAttributes<HTMLDivElement>;
}

function PageCanvas({ doc, page, width }: { doc: PdfDoc; page: number; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [busy, setBusy] = useState(true);
  useEffect(() => {
    if (!ref.current) return;
    setBusy(true);
    return startRenderPage(doc, page, ref.current, width, () => setBusy(false));
  }, [doc, page, width]);
  return (
    <>
      <canvas ref={ref} className="block select-none bg-white" />
      {busy && <div className="absolute inset-0 grid place-items-center bg-white"><Loader2 className="animate-spin text-black/30" /></div>}
    </>
  );
}

export function PdfPages({ url, headers, maxWidth = 860, overlay, onPageRef, onLoaded, pageProps }: Props) {
  const wrap = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PdfDoc | null>(null);
  const [ratios, setRatios] = useState<number[]>([]);
  const [width, setWidth] = useState(0);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    setDoc(null); setError('');
    loadPdf(url, headers).then(async (d) => {
      const rs: number[] = [];
      for (let i = 1; i <= d.numPages; i++) { const p = await d.getPage(i); const v = p.getViewport({ scale: 1 }); rs.push(v.height / v.width); }
      if (!alive) return;
      setRatios(rs); setDoc(d); onLoaded?.(d.numPages);
    }).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url]);

  useEffect(() => {
    const el = wrap.current; if (!el) return;
    const ro = new ResizeObserver(() => {
      const pad = el.clientWidth < 480 ? 12 : 32;
      setWidth(Math.min(maxWidth, Math.max(240, el.clientWidth - pad)));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [maxWidth]);

  return (
    <div ref={wrap} className="w-full">
      {error && <div className="text-center text-danger text-sm py-20">{error}</div>}
      {!doc && !error && <div className="grid place-items-center py-32 text-soft"><Loader2 className="animate-spin" /></div>}
      {doc && width > 0 && (
        <div className="flex flex-col items-center gap-6 py-6">
          {ratios.map((r, i) => {
            const h = width * r;
            const extra = pageProps?.(i + 1) || {};
            const { style: extraStyle, ...restProps } = extra;
            return (
              <div key={i} className="relative">
                <div
                  ref={(el) => onPageRef?.(i + 1, el)}
                  data-page={i + 1}
                  className="relative bg-white shadow-[0_8px_40px_rgba(0,0,0,.45)] rounded-[3px] overflow-hidden"
                  {...restProps}
                  style={{ width, height: h, ...extraStyle }}
                >
                  <PageCanvas doc={doc} page={i + 1} width={width} />
                  <div className="absolute inset-0">{overlay?.(i + 1, { w: width, h })}</div>
                </div>
                <div className="mt-2 text-center text-[11px] text-soft font-mono">Page {i + 1} of {ratios.length}</div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
