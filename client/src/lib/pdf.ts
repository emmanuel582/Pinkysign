import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

export type PdfDoc = Awaited<ReturnType<typeof pdfjs.getDocument>['promise']>;

export async function loadPdf(url: string, headers?: Record<string, string>): Promise<PdfDoc> {
  const res = await fetch(url, { credentials: 'include', headers });
  if (!res.ok) throw new Error('Could not load document');
  const data = new Uint8Array(await res.arrayBuffer());
  return pdfjs.getDocument({ data }).promise;
}

/**
 * Render a PDF page cleanly into a canvas at a CSS width.
 * Returns a cancel function so StrictMode double-renders never corrupt the canvas transform.
 */
export function startRenderPage(
  doc: PdfDoc,
  pageNo: number,
  canvas: HTMLCanvasElement,
  cssWidth: number,
  onDone?: () => void
) {
  let cancelled = false;
  let task: ReturnType<Awaited<ReturnType<PdfDoc['getPage']>>['render']> | null = null;

  (async () => {
    try {
      const page = await doc.getPage(pageNo);
      if (cancelled) return;
      const base = page.getViewport({ scale: 1 });
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const scale = (cssWidth / base.width) * dpr;
      const viewport = page.getViewport({ scale });

      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${cssWidth}px`;
      canvas.style.height = `${(cssWidth * base.height) / base.width}px`;

      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      task = page.render({ canvas, viewport, background: 'rgb(255,255,255)' });
      await task.promise;
      if (!cancelled) onDone?.();
    } catch {
      // ignore cancellation errors
    }
  })();

  return () => {
    cancelled = true;
    try { task?.cancel(); } catch {}
  };
}
