import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const safe = (s) => String(s ?? '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

function loadLogoBytes() {
  const candidates = [
    path.resolve(__dirname, './assets/pink-logo.png'),
    path.resolve(__dirname, '../client/public/pink-logo.png'),
  ];
  for (const fp of candidates) {
    if (fs.existsSync(fp)) return fs.readFileSync(fp);
  }
  return null;
}

export async function pageCount(buf) {
  const pdf = await PDFDocument.load(buf, { ignoreEncryption: true });
  return pdf.getPageCount();
}

export async function imageToPdf(buf, mime) {
  const pdf = await PDFDocument.create();
  const img = mime.includes('png') ? await pdf.embedPng(buf) : await pdf.embedJpg(buf);
  const maxW = 612, maxH = 792;
  const scale = Math.min(maxW / img.width, maxH / img.height, 1);
  const w = img.width * scale, h = img.height * scale;
  const page = pdf.addPage([maxW, maxH]);
  page.drawImage(img, { x: (maxW - w) / 2, y: (maxH - h) / 2, width: w, height: h });
  return Buffer.from(await pdf.save());
}

/** Merge multiple PDF files into one combined bundle PDF, returning buffer + per-doc page ranges. */
export async function mergePdfs(filePaths) {
  const merged = await PDFDocument.create();
  const offsets = [];
  let cursor = 1;
  for (const fp of filePaths) {
    const src = await PDFDocument.load(fs.readFileSync(fp), { ignoreEncryption: true });
    const indices = src.getPageIndices();
    const copied = await merged.copyPages(src, indices);
    copied.forEach((p) => merged.addPage(p));
    offsets.push({ startPage: cursor, pageCount: indices.length });
    cursor += indices.length;
  }
  return { buffer: Buffer.from(await merged.save()), totalPages: cursor - 1, offsets };
}

function dataUrlToBytes(dataUrl) {
  const m = /^data:(image\/(png|jpe?g));base64,(.+)$/.exec(dataUrl || '');
  if (!m) return null;
  return { mime: m[1], bytes: Buffer.from(m[3], 'base64') };
}

async function embedImage(pdf, dataUrl) {
  const d = dataUrlToBytes(dataUrl);
  if (!d) return null;
  return d.mime.includes('png') ? pdf.embedPng(d.bytes) : pdf.embedJpg(d.bytes);
}

function fitText(font, text, maxW, maxH) {
  let size = Math.min(maxH * 0.62, 14);
  while (size > 5 && font.widthOfTextAtSize(text, size) > maxW - 4) size -= 0.5;
  return size;
}

export async function stampFields(pdf, fields) {
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();
  for (const f of fields) {
    if (f.value == null || f.value === '') continue;
    const page = pages[f.page - 1];
    if (!page) continue;
    const { width: W, height: H } = page.getSize();
    const x = f.x * W, w = f.w * W, h = f.h * H;
    const y = H - f.y * H - h;
    if (f.type === 'signature' || f.type === 'initials') {
      const img = await embedImage(pdf, f.value);
      if (!img) continue;
      const s = Math.min(w / img.width, h / img.height);
      const iw = img.width * s, ih = img.height * s;
      page.drawImage(img, { x: x + (w - iw) / 2, y: y + (h - ih) / 2, width: iw, height: ih });
    } else if (f.type === 'stamp') {
      page.drawRectangle({ x, y, width: w, height: h, borderColor: rgb(0.64, 0.26, 0.63), borderWidth: 1.4, color: rgb(0.98, 0.96, 0.99) });
      const text = safe(f.value || 'APPROVED - PINK ACCOUNTING');
      const size = fitText(bold, text, w - 8, h - 6);
      const tw = bold.widthOfTextAtSize(text, size);
      page.drawText(text, { x: x + (w - tw) / 2, y: y + (h - size) / 2 + size * 0.15, size, font: bold, color: rgb(0.49, 0.17, 0.48) });
    } else if (f.type === 'checkbox') {
      if (f.value === 'true') {
        const p = Math.min(w, h);
        const cx = x + w / 2, cy = y + h / 2;
        page.drawLine({ start: { x: cx - p * 0.3, y: cy }, end: { x: cx - p * 0.08, y: cy - p * 0.25 }, thickness: Math.max(1.2, p * 0.12), color: rgb(0.05, 0.05, 0.05) });
        page.drawLine({ start: { x: cx - p * 0.08, y: cy - p * 0.25 }, end: { x: cx + p * 0.32, y: cy + p * 0.28 }, thickness: Math.max(1.2, p * 0.12), color: rgb(0.05, 0.05, 0.05) });
      }
    } else {
      const text = safe(f.value);
      const size = fitText(font, text, w, h);
      page.drawText(text, { x: x + 2, y: y + (h - size) / 2 + size * 0.2, size, font, color: rgb(0.05, 0.05, 0.1) });
    }
  }
}

const fmt = (iso) => {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    const aest = d.toLocaleString('en-AU', {
      timeZone: 'Australia/Brisbane',
      day: '2-digit', month: 'short', year: 'numeric',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    });
    return `${aest} AEST`;
  } catch {
    return new Date(iso).toUTCString().replace('GMT', 'UTC');
  }
};

export async function appendCertificate(pdf, { envelope, documents = [], recipients, events, attachments = [], docHash, ownerName, ownerEmail, firmName }) {
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const logoBytes = loadLogoBytes();
  const logoImg = logoBytes ? await pdf.embedPng(logoBytes).catch(() => null) : null;

  const PW = 595.28, PH = 841.89, M = 44; // Standard A4 matching Australian accounting / FuseSign certificates
  const accent = rgb(0.64, 0.26, 0.63); // #a342a0 portal purple
  const dark = rgb(0.09, 0.07, 0.12);
  const grey = rgb(0.42, 0.38, 0.46);
  const line = rgb(0.89, 0.86, 0.92);
  const tint = rgb(0.98, 0.97, 0.99);

  let page, y;
  const newPage = (isFirst = false) => {
    page = pdf.addPage([PW, PH]);
    page.drawRectangle({ x: 0, y: PH - 5, width: PW, height: 5, color: accent });
    // Subtle footer on certificate pages
    page.drawLine({ start: { x: M, y: 34 }, end: { x: PW - M, y: 34 }, thickness: 0.5, color: line });
    page.drawText(safe(`Pink Accounting  |  Certificate of Completion  |  Bundle ${envelope.id}`), { x: M, y: 21, size: 7.5, font, color: grey });
    y = PH - (isFirst ? 44 : 46);
  };
  const ensure = (need) => { if (y - need < 54) newPage(false); };
  const text = (t, o = {}) => {
    const f = o.font || font, size = o.size || 9.2;
    page.drawText(safe(t), { x: o.x ?? M, y, size, font: f, color: o.color || dark, maxWidth: o.maxWidth });
  };
  const wrap = (t, f, size, maxW) => {
    const words = safe(t).split(' ');
    const lines = []; let cur = '';
    for (const wd of words) {
      const test = cur ? cur + ' ' + wd : wd;
      if (f.widthOfTextAtSize(test, size) > maxW && cur) { lines.push(cur); cur = wd; } else cur = test;
    }
    if (cur) lines.push(cur);
    return lines;
  };

  newPage(true);

  // Header row: Real Pink Accounting Logo + Document Execution Certificate title
  if (logoImg) {
    const lh = 26;
    const lw = (logoImg.width / logoImg.height) * lh;
    page.drawImage(logoImg, { x: M, y: y - lh + 6, width: lw, height: lh });
  } else {
    text(firmName || 'Pink Accounting', { font: bold, size: 13, color: accent });
  }
  const badgeText = envelope.status === 'completed' ? 'COMPLETED' : envelope.status.toUpperCase();
  const bw = bold.widthOfTextAtSize(badgeText, 8.5) + 18;
  page.drawRectangle({ x: PW - M - bw, y: y - 14, width: bw, height: 20, color: tint, borderColor: accent, borderWidth: 0.8 });
  page.drawText(safe(badgeText), { x: PW - M - bw + 9, y: y - 7, size: 8.5, font: bold, color: accent });

  y -= 44;
  text('Certificate of Completion', { font: bold, size: 19, color: dark });
  y -= 15;
  text('Electronic execution record under Australian Electronic Transactions Act 1999 (Cth) & ESIGN.', { size: 8.8, color: grey });
  y -= 20;

  // Summary box (FuseSign-style structured metadata table)
  const rows = [
    ['Bundle ID', envelope.id],
    ['Bundle Title', envelope.title],
    ['Practice', firmName || 'Pink Accounting & Tax Solutions Pty Ltd'],
    ['Prepared By', `${ownerName} (${ownerEmail})`],
    ['Documents & Pages', `${documents.length || 1} document${(documents.length || 1) > 1 ? 's' : ''} · ${envelope.page_count} page${envelope.page_count > 1 ? 's' : ''}`],
    ['Signing Order', envelope.signing_order === 'sequential' ? 'Sequential' : 'Parallel'],
    ['Created', fmt(envelope.created_at)],
    ['Sent', fmt(envelope.sent_at)],
    ['Completed', fmt(envelope.completed_at)],
  ];
  const boxH = rows.length * 15 + 36;
  page.drawRectangle({ x: M, y: y - boxH + 10, width: PW - M * 2, height: boxH, color: tint, borderColor: line, borderWidth: 0.7 });
  y -= 6;
  for (const [k, v] of rows) {
    text(k, { x: M + 12, color: grey, size: 8.5 });
    text(v, { x: M + 142, size: 8.8, font: k === 'Bundle Title' ? bold : font });
    y -= 15;
  }
  y -= 4;
  text('SHA-256 Digest', { x: M + 12, color: grey, size: 8.2 });
  text(docHash || '-', { x: M + 142, font: mono, size: 7.4, color: dark });
  y -= 26;

  if (documents.length > 0) {
    ensure(34 + documents.length * 15);
    text('Documents Included', { font: bold, size: 11, color: dark });
    y -= 16;
    for (const d of documents) {
      page.drawLine({ start: { x: M, y: y + 11 }, end: { x: PW - M, y: y + 11 }, thickness: 0.4, color: line });
      text(`${d.order_index}. ${d.title}`, { size: 8.8, font: bold });
      text(`${d.page_count} page${d.page_count > 1 ? 's' : ''}  |  ${d.action_type === 'view' ? 'View Only' : 'Signature Required'}`, { x: PW - M - 165, size: 8.2, color: grey });
      y -= 15;
    }
    y -= 10;
  }

  ensure(40);
  text('Signers & Electronic Verification', { font: bold, size: 11, color: dark });
  y -= 16;

  for (const r of recipients) {
    ensure(92);
    const cardH = r.declined_reason ? 86 : 76;
    const cardBottom = y - cardH + 10;
    page.drawRectangle({ x: M, y: cardBottom, width: PW - M * 2, height: cardH, color: rgb(1, 1, 1), borderColor: line, borderWidth: 0.7 });
    page.drawRectangle({ x: M, y: cardBottom, width: 3, height: cardH, color: r.status === 'signed' ? rgb(0.13, 0.65, 0.35) : accent });

    const top = y;
    y -= 4;
    text(`${r.name || r.role_name || 'Recipient'}`, { x: M + 12, font: bold, size: 10 });
    text(`${r.role.toUpperCase()}${r.auth_method && r.auth_method !== 'none' ? ` · ${r.auth_method.toUpperCase()}` : ''}`, { x: M + 210, size: 7.8, color: accent, font: bold });
    y -= 13; text(`${r.email || '-'}  |  Status: ${r.status.toUpperCase()}`, { x: M + 12, color: grey, size: 8.3 });
    y -= 12; text(`Sent: ${fmt(r.sent_at)}   |   Viewed: ${fmt(r.viewed_at)}`, { x: M + 12, size: 8, color: grey });
    y -= 12; text(`${r.status === 'declined' ? 'Declined' : 'Signed'}: ${fmt(r.signed_at)}   |   IP: ${r.ip || '-'}`, { x: M + 12, size: 8, color: grey });
    if (r.declined_reason) {
      y -= 12; text(`Reason: ${r.declined_reason}`, { x: M + 12, size: 8, color: rgb(0.78, 0.16, 0.16) });
    }
    if (r.signature_data) {
      const img = await embedImage(pdf, r.signature_data);
      if (img) {
        const bx = PW - M - 156;
        const by = cardBottom + 10;
        const s = Math.min(136 / img.width, 44 / img.height);
        page.drawRectangle({ x: bx, y: by, width: 146, height: 54, borderColor: line, borderWidth: 0.6, color: tint });
        page.drawImage(img, { x: bx + (146 - img.width * s) / 2, y: by + (54 - img.height * s) / 2, width: img.width * s, height: img.height * s });
      }
    }
    y = cardBottom - 12;
  }

  if (attachments.length > 0) {
    ensure(36 + attachments.length * 14);
    text('Supporting Attachments', { font: bold, size: 11, color: dark });
    y -= 16;
    for (const a of attachments) {
      text(`• ${a.original_name} (${Math.max(1, Math.round(a.size_bytes / 1024))} KB)`, { size: 8.8 });
      y -= 13;
    }
    y -= 10;
  }

  ensure(54);
  text('Chronological Audit Trail', { font: bold, size: 11, color: dark });
  y -= 16;
  let rowIdx = 0;
  for (const e of events) {
    const detail = wrap(`${e.detail || ''}${e.ip ? ` (IP ${e.ip})` : ''}`, font, 8.2, PW - M * 2 - 154);
    const rh = Math.max(16, detail.length * 11 + 8);
    ensure(rh + 4);
    if (rowIdx % 2 === 0) {
      page.drawRectangle({ x: M, y: y - rh + 11, width: PW - M * 2, height: rh, color: tint });
    }
    text(fmt(e.created_at), { x: M + 6, size: 7.6, color: grey, font: mono });
    text(e.type.replace(/_/g, ' ').toUpperCase(), { x: M + 150, size: 8, font: bold, color: dark });
    y -= 11;
    for (const l of detail) {
      text(l, { x: M + 150, size: 8, color: grey });
      y -= 10.5;
    }
    y -= 4;
    rowIdx++;
  }
}

export async function buildAuditReportPdf(certificate) {
  const pdf = await PDFDocument.create();
  await appendCertificate(pdf, certificate);
  pdf.setProducer('Pink Accounting');
  pdf.setModificationDate(new Date());
  return Buffer.from(await pdf.save());
}

export async function buildFinalPdf({ filePath, fields, wholeDocSigners = [], autoInitials = 'none', certificate }) {
  const pdf = await PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true });
  await stampFields(pdf, fields);

  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();

  // FuseSign-style per-page verification footer on every signed document page
  if (certificate?.envelope?.id) {
    const envId = certificate.envelope.id;
    const total = pages.length;
    pages.forEach((p, idx) => {
      const { width: W } = p.getSize();
      const footer = safe(`Signed electronically via Pink Accounting  |  Bundle ID: ${envId}  |  Page ${idx + 1} of ${total}`);
      const tw = font.widthOfTextAtSize(footer, 7);
      p.drawText(footer, { x: Math.max(24, (W - tw) / 2), y: 10, size: 7, font, color: rgb(0.50, 0.46, 0.54) });
    });
  }

  // FuseSign Whole-Document Signing: stamp initials on every page (if enabled) + execution block on last page
  if (wholeDocSigners.length > 0) {
    if (autoInitials === 'bottom_left' || autoInitials === 'bottom_right') {
      for (const p of pages) {
        const { width: W } = p.getSize();
        let offset = 0;
        for (const s of wholeDocSigners) {
          if (!s.signature_data) continue;
          const img = await embedImage(pdf, s.signature_data);
          if (!img) continue;
          const sc = Math.min(48 / img.width, 18 / img.height);
          const iw = img.width * sc, ih = img.height * sc;
          const x = autoInitials === 'bottom_left' ? 36 + offset : W - 36 - iw - offset;
          p.drawImage(img, { x, y: 22, width: iw, height: ih });
          offset += iw + 12;
        }
      }
    }
    const lastPage = pages[pages.length - 1];
    if (lastPage) {
      const { width: W } = lastPage.getSize();
      const boxH = 54;
      let y = 46;
      for (const s of wholeDocSigners) {
        if (!s.signature_data) continue;
        lastPage.drawRectangle({ x: 44, y, width: W - 88, height: boxH, borderColor: rgb(0.86, 0.82, 0.90), borderWidth: 0.7, color: rgb(0.99, 0.98, 1) });
        const img = await embedImage(pdf, s.signature_data);
        if (img) {
          const sc = Math.min(160 / img.width, 36 / img.height);
          lastPage.drawImage(img, { x: 56, y: y + 9, width: img.width * sc, height: img.height * sc });
        }
        lastPage.drawText(safe(`Signed electronically by ${s.name}`), { x: 230, y: y + 32, size: 9, font: bold, color: rgb(0.1, 0.08, 0.12) });
        lastPage.drawText(safe(`${s.email}  |  ${fmt(s.signed_at)}`), { x: 230, y: y + 18, size: 8, font, color: rgb(0.42, 0.38, 0.46) });
        y += boxH + 8;
      }
    }
  }

  if (certificate) await appendCertificate(pdf, certificate);
  pdf.setProducer('Pink Accounting');
  pdf.setModificationDate(new Date());
  return Buffer.from(await pdf.save());
}
