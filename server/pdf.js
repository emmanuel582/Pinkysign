import fs from 'node:fs';
import crypto from 'node:crypto';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const safe = (s) => String(s ?? '').replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');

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
      page.drawRectangle({ x, y, width: w, height: h, borderColor: rgb(0.58, 0.24, 0.57), borderWidth: 1.4, color: rgb(0.99, 0.96, 0.99) });
      const text = safe(f.value || 'APPROVED — PIC ACCOUNTING');
      const size = fitText(bold, text, w - 8, h - 6);
      const tw = bold.widthOfTextAtSize(text, size);
      page.drawText(text, { x: x + (w - tw) / 2, y: y + (h - size) / 2 + size * 0.15, size, font: bold, color: rgb(0.45, 0.14, 0.45) });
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

const fmt = (iso) => (iso ? new Date(iso).toUTCString().replace('GMT', 'UTC') : '-');

export async function appendCertificate(pdf, { envelope, documents = [], recipients, events, attachments = [], docHash, ownerName, ownerEmail, firmName }) {
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const PW = 612, PH = 792, M = 48;
  const accent = rgb(0.62, 0.25, 0.61);
  const dark = rgb(0.07, 0.07, 0.08);
  const grey = rgb(0.42, 0.42, 0.46);
  const line = rgb(0.88, 0.88, 0.9);

  let page, y;
  const newPage = () => {
    page = pdf.addPage([PW, PH]);
    page.drawRectangle({ x: 0, y: PH - 6, width: PW, height: 6, color: accent });
    y = PH - M;
  };
  const ensure = (need) => { if (y - need < M) newPage(); };
  const text = (t, o = {}) => {
    const f = o.font || font, size = o.size || 9.5;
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

  newPage();
  text(`PinkySign · ${firmName || 'Pic Accounting'}`, { font: bold, size: 12, color: accent });
  y -= 26; text('Certificate of Completion & Signing Audit', { font: bold, size: 19 });
  y -= 18;
  text('Cryptographic execution record under ESIGN Act, UETA, Australian ETA 1999 & eIDAS.', { color: grey });
  y -= 24;

  const rows = [
    ['Envelope / Bundle ID', envelope.id],
    ['Bundle Title', envelope.title],
    ['Category', envelope.category || 'General'],
    ['Documents in Bundle', String(documents.length || 1)],
    ['Total Pages', String(envelope.page_count)],
    ['Status', envelope.status.toUpperCase()],
    ['Prepared By', `${ownerName} <${ownerEmail}>`],
    ['Created', fmt(envelope.created_at)],
    ['Sent', fmt(envelope.sent_at)],
    ['Completed', fmt(envelope.completed_at)],
    ['Signing Order', envelope.signing_order === 'sequential' ? 'Sequential' : 'Parallel'],
  ];
  for (const [k, v] of rows) {
    text(k, { color: grey, size: 9 });
    text(v, { x: M + 135, size: 9.5 });
    y -= 14.5;
  }
  y -= 4;
  text('Original Bundle SHA-256 Digest', { color: grey, size: 9 }); y -= 12;
  text(docHash || '-', { font: mono, size: 8.2 }); y -= 22;

  if (documents.length > 0) {
    ensure(40 + documents.length * 14);
    page.drawLine({ start: { x: M, y: y + 8 }, end: { x: PW - M, y: y + 8 }, thickness: 0.6, color: line });
    y -= 10;
    text('Bundle Documents', { font: bold, size: 11.5 }); y -= 18;
    for (const d of documents) {
      text(`${d.order_index}. ${d.title}`, { size: 9.2, font: bold });
      text(`${d.page_count}p · ${d.action_type.toUpperCase()}`, { x: PW - M - 110, size: 8.5, color: grey });
      y -= 14;
    }
    y -= 10;
  }

  page.drawLine({ start: { x: M, y: y + 8 }, end: { x: PW - M, y: y + 8 }, thickness: 0.6, color: line });
  y -= 10;
  text('Signers & Verification', { font: bold, size: 11.5 }); y -= 20;

  for (const r of recipients) {
    ensure(96);
    const top = y;
    text(`${r.name || r.role_name || 'Recipient'}`, { font: bold, size: 10.5 });
    text(`${r.role.toUpperCase()}${r.auth_method && r.auth_method !== 'none' ? ` · ${r.auth_method.toUpperCase()}` : ''}`, { x: PW - M - 150, size: 8, color: grey });
    y -= 13; text(r.email || '-', { color: grey, size: 9 });
    y -= 14; text(`Status: ${r.status}`, { size: 9 });
    y -= 11; text(`Sent: ${fmt(r.sent_at)}`, { size: 8.5, color: grey });
    y -= 11; text(`Viewed: ${fmt(r.viewed_at)}`, { size: 8.5, color: grey });
    y -= 11; text(`${r.status === 'declined' ? 'Declined' : 'Signed'}: ${fmt(r.signed_at)}`, { size: 8.5, color: grey });
    y -= 11; text(`IP address: ${r.ip || '-'}`, { size: 8.5, color: grey });
    if (r.declined_reason) { y -= 11; text(`Reason: ${r.declined_reason}`, { size: 8.5, color: rgb(0.8, 0.2, 0.2) }); }
    if (r.signature_data) {
      const img = await embedImage(pdf, r.signature_data);
      if (img) {
        const s = Math.min(150 / img.width, 46 / img.height);
        const bx = PW - M - 170;
        page.drawRectangle({ x: bx, y: top - 70, width: 170, height: 56, borderColor: line, borderWidth: 0.8 });
        page.drawImage(img, { x: bx + 10, y: top - 64, width: img.width * s, height: img.height * s });
      }
    }
    y -= 18;
    page.drawLine({ start: { x: M, y: y + 8 }, end: { x: PW - M, y: y + 8 }, thickness: 0.4, color: line });
    y -= 10;
  }

  if (attachments.length > 0) {
    ensure(40 + attachments.length * 14);
    text('Supporting Attachments Uploaded by Signers', { font: bold, size: 11.5 }); y -= 18;
    for (const a of attachments) {
      text(`• ${a.original_name} (${Math.max(1, Math.round(a.size_bytes / 1024))} KB)`, { size: 9 });
      y -= 13;
    }
    y -= 10;
  }

  ensure(60);
  text('Complete Audit Trail', { font: bold, size: 11.5 }); y -= 18;
  for (const e of events) {
    const detail = wrap(`${e.detail || ''}`, font, 8.5, PW - M * 2 - 155);
    ensure(14 + detail.length * 11);
    text(fmt(e.created_at), { size: 8, color: grey, font: mono });
    text(e.type.replace(/_/g, ' ').toUpperCase(), { x: M + 158, size: 8.5, font: bold });
    y -= 11;
    for (const l of detail) { text(l, { x: M + 158, size: 8.5, color: grey }); y -= 11; }
    if (e.ip) { text(`IP ${e.ip}`, { x: M + 158, size: 8, color: grey }); y -= 11; }
    y -= 4;
  }
}

export async function buildAuditReportPdf(certificate) {
  const pdf = await PDFDocument.create();
  await appendCertificate(pdf, certificate);
  pdf.setProducer('Pink Strategic Accounting');
  pdf.setModificationDate(new Date());
  return Buffer.from(await pdf.save());
}

export async function buildFinalPdf({ filePath, fields, wholeDocSigners = [], autoInitials = 'none', certificate }) {
  const pdf = await PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true });
  await stampFields(pdf, fields);

  // FuseSign Whole-Document Signing: stamp initials on every page (if enabled) + signature execution block on last page
  if (wholeDocSigners.length > 0) {
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const pages = pdf.getPages();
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
          p.drawImage(img, { x, y: 18, width: iw, height: ih });
          offset += iw + 12;
        }
      }
    }
    // Add compact signing execution box on bottom of last document page if no explicit signature field was placed
    const lastPage = pages[pages.length - 1];
    if (lastPage) {
      const { width: W } = lastPage.getSize();
      const boxH = 54;
      let y = 44;
      for (const s of wholeDocSigners) {
        if (!s.signature_data) continue;
        lastPage.drawRectangle({ x: 44, y, width: W - 88, height: boxH, borderColor: rgb(0.84, 0.84, 0.88), borderWidth: 0.7, color: rgb(0.99, 0.99, 1) });
        const img = await embedImage(pdf, s.signature_data);
        if (img) {
          const sc = Math.min(160 / img.width, 36 / img.height);
          lastPage.drawImage(img, { x: 56, y: y + 9, width: img.width * sc, height: img.height * sc });
        }
        lastPage.drawText(safe(`Signed electronically by ${s.name}`), { x: 230, y: y + 32, size: 9, font: bold, color: rgb(0.1, 0.1, 0.12) });
        lastPage.drawText(safe(`${s.email}  |  ${fmt(s.signed_at)}`), { x: 230, y: y + 18, size: 8, font, color: rgb(0.4, 0.4, 0.45) });
        y += boxH + 8;
      }
    }
  }

  if (certificate) await appendCertificate(pdf, certificate);
  pdf.setProducer('Pink Strategic Accounting');
  pdf.setModificationDate(new Date());
  return Buffer.from(await pdf.save());
}
