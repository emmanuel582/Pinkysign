import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { signPdfDocument, getSigningCertificateInfo } from './signpdf.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Normalize Unicode punctuation into crisp WinAnsi-safe ASCII so pdf-lib never prints '?' */
const safe = (s) =>
  String(s ?? '')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u00B7\u2022]/g, '|')
    .replace(/[\u00A0\u202F\u2009]/g, ' ')
    .replace(/[^\x20-\x7E]/g, '');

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
  const maxW = 595.28, maxH = 841.89;
  const scale = Math.min((maxW - 48) / img.width, (maxH - 48) / img.height, 1);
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

/** Extract a subset of 1-based page numbers from a PDF for per-document recipient permissions. */
export async function extractPagesPdf(filePath, allowedPages) {
  const src = await PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true });
  const total = src.getPageCount();
  const indices = [...new Set(allowedPages)]
    .map((p) => Number(p) - 1)
    .filter((i) => i >= 0 && i < total)
    .sort((a, b) => a - b);
  const out = await PDFDocument.create();
  if (indices.length > 0) {
    const copied = await out.copyPages(src, indices);
    copied.forEach((p) => out.addPage(p));
  }
  return Buffer.from(await out.save());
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

function fitText(font, text, maxW, maxH, maxPt = 10.5) {
  let size = Math.min(maxH * 0.56, maxPt);
  while (size > 6 && font.widthOfTextAtSize(text, size) > maxW) size -= 0.5;
  return size;
}

function truncateText(font, str, size, maxW) {
  const clean = safe(str);
  if (font.widthOfTextAtSize(clean, size) <= maxW) return clean;
  let out = clean;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, size) > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

function wrapLines(font, str, size, maxW) {
  const words = safe(str).split(/\s+/).filter(Boolean);
  if (!words.length) return [''];
  const lines = [];
  let cur = '';
  for (const wd of words) {
    const test = cur ? `${cur} ${wd}` : wd;
    if (font.widthOfTextAtSize(test, size) > maxW && cur) {
      lines.push(cur);
      cur = wd;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Precision field stamping onto PDF pages:
 * - Signatures & initials are neatly padded inside their slot so ink never collides with borders
 * - Text, dates, and names use crisp 10.5pt cap-height-centered executive typography
 */
export async function stampFields(pdf, fields) {
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();
  for (const f of fields) {
    if (f.value == null || f.value === '') continue;
    const page = pages[f.page - 1];
    if (!page) continue;
    const { width: W, height: H } = page.getSize();
    const x = f.x * W;
    const w = f.w * W;
    const h = f.h * H;
    const y = H - f.y * H - h;

    if (f.type === 'signature' || f.type === 'initials') {
      const img = await embedImage(pdf, f.value);
      if (!img) continue;
      const padX = Math.min(8, w * 0.06);
      const padY = Math.min(5, h * 0.1);
      const innerW = Math.max(8, w - padX * 2);
      const innerH = Math.max(8, h - padY * 2);
      const s = Math.min(innerW / img.width, innerH / img.height);
      const iw = img.width * s;
      const ih = img.height * s;
      page.drawImage(img, {
        x: x + (w - iw) / 2,
        y: y + (h - ih) / 2,
        width: iw,
        height: ih,
      });
    } else if (f.type === 'stamp') {
      page.drawRectangle({
        x: x + 1,
        y: y + 1,
        width: Math.max(4, w - 2),
        height: Math.max(4, h - 2),
        borderColor: rgb(0.55, 0.23, 0.54),
        borderWidth: 1.1,
        color: rgb(0.985, 0.97, 0.99),
      });
      const text = safe(f.value || 'APPROVED - PINK ACCOUNTING');
      const size = fitText(bold, text, Math.max(10, w - 12), Math.max(8, h - 6), 10);
      const tw = bold.widthOfTextAtSize(text, size);
      page.drawText(text, {
        x: x + (w - tw) / 2,
        y: y + (h - size * 0.72) / 2,
        size,
        font: bold,
        color: rgb(0.45, 0.16, 0.44),
      });
    } else if (f.type === 'checkbox') {
      if (f.value === 'true') {
        const p = Math.min(w, h);
        const cx = x + w / 2;
        const cy = y + h / 2;
        const thick = Math.max(1.3, p * 0.12);
        page.drawLine({ start: { x: cx - p * 0.26, y: cy + p * 0.02 }, end: { x: cx - p * 0.06, y: cy - p * 0.22 }, thickness: thick, color: rgb(0.08, 0.08, 0.1) });
        page.drawLine({ start: { x: cx - p * 0.06, y: cy - p * 0.22 }, end: { x: cx + p * 0.28, y: cy + p * 0.24 }, thickness: thick, color: rgb(0.08, 0.08, 0.1) });
      }
    } else {
      const padX = Math.min(8, w * 0.05);
      const text = truncateText(font, f.value, 10.5, Math.max(12, w - padX * 2));
      const size = fitText(font, text, Math.max(12, w - padX * 2), h, 10.5);
      page.drawText(text, {
        x: x + padX,
        y: y + (h - size * 0.72) / 2,
        size,
        font,
        color: rgb(0.08, 0.08, 0.1),
      });
    }
  }
}

const fmt = (iso) => {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const parts = new Intl.DateTimeFormat('en-AU', {
      timeZone: 'Australia/Brisbane',
      year: 'numeric', month: 'numeric', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).formatToParts(d);
    const get = (t) => parts.find((p) => p.type === t)?.value || '00';
    const mon = months[Math.max(0, Math.min(11, Number(get('month')) - 1))];
    return `${get('day')} ${mon} ${get('year')}, ${get('hour')}:${get('minute')}:${get('second')} AEST`;
  } catch {
    return new Date(iso).toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
  }
};

/**
 * Executive print-ready A4 Certificate of Completion (FuseSign / law-firm standard):
 * - 48pt print-safe margins all around (zero edge clipping on physical printers)
 * - Crisp non-overlapping grid columns with strict width truncation & wrapping
 * - Real Pink Accounting logo, clean summary table, structured signer cards, and aligned audit trail
 */
export async function appendCertificate(pdf, { envelope, documents = [], recipients, events, attachments = [], docHash, ownerName, ownerEmail, firmName }) {
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const mono = await pdf.embedFont(StandardFonts.Courier);
  const logoBytes = loadLogoBytes();
  const logoImg = logoBytes ? await pdf.embedPng(logoBytes).catch(() => null) : null;

  const PW = 595.28;
  const PH = 841.89;
  const M = 48;
  const CW = PW - M * 2; // 499.28pt printable width

  const ink = rgb(0.08, 0.08, 0.1);
  const muted = rgb(0.38, 0.38, 0.42);
  const soft = rgb(0.55, 0.55, 0.6);
  const rule = rgb(0.86, 0.86, 0.89);
  const subtleBg = rgb(0.975, 0.975, 0.982);
  const accent = rgb(0.60, 0.24, 0.59);
  const green = rgb(0.11, 0.58, 0.32);

  let page;
  let y;
  let certPageNum = 0;

  const newPage = () => {
    certPageNum++;
    page = pdf.addPage([PW, PH]);
    // Thin crisp print-safe top accent bar inside printable margin
    page.drawRectangle({ x: M, y: PH - 34, width: CW, height: 2, color: accent });
    // Print-safe bottom footer rule + text
    page.drawLine({ start: { x: M, y: 40 }, end: { x: PW - M, y: 40 }, thickness: 0.5, color: rule });
    page.drawText(safe(`Pink Accounting  |  Certificate of Completion  |  ID ${envelope.id}`), {
      x: M, y: 26, size: 7.5, font, color: soft,
    });
    const pgLabel = `Certificate Page ${certPageNum}`;
    const pgW = font.widthOfTextAtSize(pgLabel, 7.5);
    page.drawText(pgLabel, { x: PW - M - pgW, y: 26, size: 7.5, font, color: soft });
    y = PH - 56;
  };

  const ensure = (need) => {
    if (y - need < 58) newPage();
  };

  newPage();

  // ---------------- HEADER ROW ----------------
  if (logoImg) {
    const lh = 24;
    const lw = (logoImg.width / logoImg.height) * lh;
    page.drawImage(logoImg, { x: M, y: y - lh + 4, width: lw, height: lh });
  } else {
    page.drawText(safe(firmName || 'Pink Accounting'), { x: M, y: y - 12, size: 13, font: bold, color: ink });
  }

  const statusText = envelope.status === 'completed' ? 'COMPLETED' : String(envelope.status || 'RECORD').toUpperCase();
  const stW = bold.widthOfTextAtSize(statusText, 8) + 18;
  page.drawRectangle({ x: PW - M - stW, y: y - 16, width: stW, height: 19, color: subtleBg, borderColor: rule, borderWidth: 0.7 });
  page.drawText(statusText, { x: PW - M - stW + 9, y: y - 9.5, size: 8, font: bold, color: envelope.status === 'completed' ? green : ink });

  y -= 42;
  page.drawText('Certificate of Completion', { x: M, y, size: 17, font: bold, color: ink });
  y -= 15;
  page.drawText('Electronic execution record under Australian Electronic Transactions Act 1999 (Cth) & ESIGN.', {
    x: M, y, size: 8.5, font, color: muted,
  });
  y -= 18;

  // ---------------- SUMMARY TABLE ----------------
  const certInfo = getSigningCertificateInfo();
  const lastEventHash = events?.length ? events[events.length - 1]?.event_hash : null;
  const summaryRows = [
    ['Document ID', envelope.id],
    ['Bundle Title', envelope.title],
    ['Practice', firmName || 'Pink Accounting & Tax Solutions Pty Ltd'],
    ['Prepared By', `${ownerName} (${ownerEmail})`],
    ['Contents', `${documents.length || 1} document${(documents.length || 1) > 1 ? 's' : ''}, ${envelope.page_count} page${envelope.page_count > 1 ? 's' : ''}`],
    ['Signing Order', envelope.signing_order === 'sequential' ? 'Sequential' : 'Parallel'],
    ['Digital Signature', `Embedded PKCS#7 (${certInfo.subjectCN} | SN ${certInfo.serialNumber.slice(0, 12)})`],
    ['Created', fmt(envelope.created_at)],
    ['Sent', fmt(envelope.sent_at)],
    ['Completed', fmt(envelope.completed_at)],
  ];
  if (lastEventHash) summaryRows.push(['Audit Chain Head', lastEventHash.slice(0, 32) + '...']);

  const rowH = 18;
  const labelW = 120;
  const valX = M + labelW + 10;
  const valMaxW = CW - labelW - 20;
  const digestH = 26;
  const tableH = summaryRows.length * rowH + digestH;
  const tableBottom = y - tableH;

  page.drawRectangle({ x: M, y: tableBottom, width: CW, height: tableH, color: subtleBg, borderColor: rule, borderWidth: 0.7 });

  let curY = y;
  summaryRows.forEach(([k, v], idx) => {
    const baseline = curY - 12.5;
    page.drawText(safe(k), { x: M + 10, y: baseline, size: 8.3, font: bold, color: muted });
    page.drawText(truncateText(idx === 1 ? bold : font, v, 8.6, valMaxW), {
      x: valX, y: baseline, size: 8.6, font: idx === 1 ? bold : font, color: ink,
    });
    curY -= rowH;
    page.drawLine({ start: { x: M, y: curY }, end: { x: PW - M, y: curY }, thickness: 0.4, color: rule });
  });

  // SHA-256 Digest row cleanly inside table bottom
  page.drawText('SHA-256 Digest', { x: M + 10, y: curY - 16, size: 8.2, font: bold, color: muted });
  page.drawText(truncateText(mono, docHash || '-', 7.3, valMaxW), { x: valX, y: curY - 16, size: 7.3, font: mono, color: ink });

  y = tableBottom - 22;

  // ---------------- DOCUMENTS INCLUDED ----------------
  if (documents.length > 0) {
    ensure(30 + documents.length * 18);
    page.drawText('Documents Included', { x: M, y, size: 10.5, font: bold, color: ink });
    y -= 10;
    const docTableH = documents.length * 18;
    page.drawRectangle({ x: M, y: y - docTableH, width: CW, height: docTableH, color: rgb(1, 1, 1), borderColor: rule, borderWidth: 0.6 });
    let dy = y;
    documents.forEach((d, idx) => {
      const base = dy - 12.5;
      const rightLabel = `${d.page_count} page${d.page_count > 1 ? 's' : ''}  |  ${d.action_type === 'view' ? 'View Only' : 'Signature Required'}`;
      const rw = font.widthOfTextAtSize(rightLabel, 8);
      const titleMaxW = CW - rw - 32;
      page.drawText(truncateText(bold, `${d.order_index}. ${d.title}`, 8.5, titleMaxW), { x: M + 10, y: base, size: 8.5, font: bold, color: ink });
      page.drawText(rightLabel, { x: PW - M - 10 - rw, y: base, size: 8, font, color: muted });
      dy -= 18;
      if (idx < documents.length - 1) {
        page.drawLine({ start: { x: M, y: dy }, end: { x: PW - M, y: dy }, thickness: 0.4, color: rule });
      }
    });
    y = dy - 22;
  }

  // ---------------- SIGNERS & VERIFICATION ----------------
  ensure(42);
  page.drawText('Signers & Electronic Verification', { x: M, y, size: 10.5, font: bold, color: ink });
  y -= 12;

  for (const r of recipients) {
    const hasReason = Boolean(r.declined_reason);
    const cardH = hasReason ? 94 : 82;
    ensure(cardH + 10);

    const cardBottom = y - cardH;
    page.drawRectangle({ x: M, y: cardBottom, width: CW, height: cardH, color: rgb(1, 1, 1), borderColor: rule, borderWidth: 0.7 });
    page.drawRectangle({ x: M, y: cardBottom, width: 3, height: cardH, color: r.status === 'signed' ? green : accent });

    const leftX = M + 12;
    const sigBoxW = 154;
    const sigBoxH = 56;
    const sigBoxX = PW - M - sigBoxW - 12;
    const sigBoxY = cardBottom + (cardH - sigBoxH) / 2;
    const leftMaxW = sigBoxX - leftX - 14; // Strict non-overlapping column width (~307pt)

    let sy = y - 16;
    const roleTag = `${String(r.role || 'signer').toUpperCase()}${r.auth_method && r.auth_method !== 'none' ? ` | ${String(r.auth_method).toUpperCase()}` : ''}`;
    page.drawText(truncateText(bold, r.name || r.role_name || 'Recipient', 9.8, leftMaxW), { x: leftX, y: sy, size: 9.8, font: bold, color: ink });
    sy -= 13;
    page.drawText(truncateText(font, `${r.email || '-'}  |  ${roleTag}  |  ${String(r.status || '').toUpperCase()}`, 8, leftMaxW), { x: leftX, y: sy, size: 8, font, color: muted });
    sy -= 13;
    page.drawText(truncateText(font, `Sent: ${fmt(r.sent_at)}`, 7.8, leftMaxW), { x: leftX, y: sy, size: 7.8, font, color: muted });
    sy -= 12;
    page.drawText(truncateText(font, `${r.status === 'declined' ? 'Declined' : 'Signed'}: ${fmt(r.signed_at)}`, 7.8, leftMaxW), { x: leftX, y: sy, size: 7.8, font, color: muted });
    sy -= 12;
    page.drawText(truncateText(font, `IP Address: ${r.ip || '-'}   |   Viewed: ${fmt(r.viewed_at)}`, 7.8, leftMaxW), { x: leftX, y: sy, size: 7.8, font, color: soft });
    if (hasReason) {
      sy -= 12;
      page.drawText(truncateText(font, `Reason: ${r.declined_reason}`, 7.8, leftMaxW), { x: leftX, y: sy, size: 7.8, font, color: rgb(0.75, 0.16, 0.16) });
    }

    // Dedicated right-hand signature frame
    page.drawRectangle({ x: sigBoxX, y: sigBoxY, width: sigBoxW, height: sigBoxH, color: subtleBg, borderColor: rule, borderWidth: 0.6 });
    if (r.signature_data) {
      const img = await embedImage(pdf, r.signature_data);
      if (img) {
        const s = Math.min((sigBoxW - 14) / img.width, (sigBoxH - 12) / img.height);
        const iw = img.width * s;
        const ih = img.height * s;
        page.drawImage(img, { x: sigBoxX + (sigBoxW - iw) / 2, y: sigBoxY + (sigBoxH - ih) / 2, width: iw, height: ih });
      }
    } else {
      const lbl = r.status === 'signed' ? 'Electronic Approval' : 'Pending';
      const lw = font.widthOfTextAtSize(lbl, 7.8);
      page.drawText(lbl, { x: sigBoxX + (sigBoxW - lw) / 2, y: sigBoxY + (sigBoxH - 7.8) / 2, size: 7.8, font, color: soft });
    }

    y = cardBottom - 10;
  }

  // ---------------- ATTACHMENTS ----------------
  if (attachments.length > 0) {
    y -= 8;
    ensure(28 + attachments.length * 14);
    page.drawText('Supporting Attachments', { x: M, y, size: 10.5, font: bold, color: ink });
    y -= 15;
    for (const a of attachments) {
      page.drawText(truncateText(font, `- ${a.original_name} (${Math.max(1, Math.round(a.size_bytes / 1024))} KB)`, 8.5, CW), {
        x: M + 4, y, size: 8.5, font, color: ink,
      });
      y -= 13;
    }
  }

  // ---------------- CHRONOLOGICAL AUDIT TRAIL ----------------
  y -= 10;
  ensure(56);
  page.drawText('Chronological Audit Trail', { x: M, y, size: 10.5, font: bold, color: ink });
  y -= 10;

  const colTimeW = 148;
  const colEventW = 92;
  const colDetailX = M + colTimeW + colEventW;
  const colDetailW = CW - colTimeW - colEventW - 8;

  const drawAuditHeader = () => {
    page.drawRectangle({ x: M, y: y - 18, width: CW, height: 18, color: subtleBg, borderColor: rule, borderWidth: 0.6 });
    page.drawText('TIMESTAMP (AEST)', { x: M + 8, y: y - 12, size: 7.2, font: bold, color: muted });
    page.drawText('EVENT', { x: M + colTimeW + 4, y: y - 12, size: 7.2, font: bold, color: muted });
    page.drawText('DETAILS', { x: colDetailX + 4, y: y - 12, size: 7.2, font: bold, color: muted });
    y -= 18;
  };
  drawAuditHeader();

  for (const e of events) {
    const detailText = `${e.detail || ''}${e.ip ? ` (IP ${e.ip})` : ''}`.trim() || '-';
    const dLines = wrapLines(font, detailText, 7.8, colDetailW - 8);
    const rh = Math.max(18, dLines.length * 10.5 + 8);
    if (y - rh < 56) {
      newPage();
      drawAuditHeader();
    }
    const rowBottom = y - rh;
    page.drawLine({ start: { x: M, y: rowBottom }, end: { x: PW - M, y: rowBottom }, thickness: 0.4, color: rule });
    page.drawLine({ start: { x: M, y }, end: { x: M, y: rowBottom }, thickness: 0.4, color: rule });
    page.drawLine({ start: { x: PW - M, y }, end: { x: PW - M, y: rowBottom }, thickness: 0.4, color: rule });

    const firstBase = y - 12;
    page.drawText(truncateText(mono, fmt(e.created_at), 7.2, colTimeW - 12), { x: M + 8, y: firstBase, size: 7.2, font: mono, color: muted });
    page.drawText(truncateText(bold, String(e.type || '').replace(/_/g, ' ').toUpperCase(), 7.4, colEventW - 8), { x: M + colTimeW + 4, y: firstBase, size: 7.4, font: bold, color: ink });
    dLines.forEach((lineStr, idx) => {
      page.drawText(lineStr, { x: colDetailX + 4, y: firstBase - idx * 10.5, size: 7.8, font, color: muted });
    });
    y = rowBottom;
  }
}

export async function buildAuditReportPdf(certificate) {
  const pdf = await PDFDocument.create();
  await appendCertificate(pdf, certificate);
  pdf.setProducer('Pink Accounting');
  pdf.setModificationDate(new Date());
  return signPdfDocument(pdf, {
    reason: `Certificate of Completion - Document ${certificate?.envelope?.id || ''}`,
    name: certificate?.firmName || 'Pink Accounting & Tax Solutions Pty Ltd',
  });
}

export async function buildFinalPdf({ filePath, fields, wholeDocSigners = [], autoInitials = 'none', certificate }) {
  const pdf = await PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true });
  await stampFields(pdf, fields);

  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const pages = pdf.getPages();

  // Print-safe per-page verification footer (y=18pt, rule at y=28pt — never clipped by printers)
  if (certificate?.envelope?.id) {
    const envId = certificate.envelope.id;
    const total = pages.length;
    pages.forEach((p, idx) => {
      const { width: W } = p.getSize();
      const margin = 44;
      p.drawLine({ start: { x: margin, y: 27 }, end: { x: W - margin, y: 27 }, thickness: 0.4, color: rgb(0.86, 0.86, 0.89) });
      const leftTxt = safe(`Signed electronically via Pink Accounting  |  Document ID: ${envId}`);
      const rightTxt = `Page ${idx + 1} of ${total}`;
      const rw = font.widthOfTextAtSize(rightTxt, 7.2);
      p.drawText(leftTxt, { x: margin, y: 16, size: 7.2, font, color: rgb(0.50, 0.50, 0.54) });
      p.drawText(rightTxt, { x: W - margin - rw, y: 16, size: 7.2, font, color: rgb(0.50, 0.50, 0.54) });
    });
  }

  // FuseSign Whole-Document Signing: auto-initials + clean execution block on last page
  if (wholeDocSigners.length > 0) {
    if (autoInitials === 'bottom_left' || autoInitials === 'bottom_right') {
      for (const p of pages) {
        const { width: W } = p.getSize();
        let offset = 0;
        for (const s of wholeDocSigners) {
          if (!s.signature_data) continue;
          const img = await embedImage(pdf, s.signature_data);
          if (!img) continue;
          const sc = Math.min(46 / img.width, 16 / img.height);
          const iw = img.width * sc, ih = img.height * sc;
          const x = autoInitials === 'bottom_left' ? 44 + offset : W - 44 - iw - offset;
          p.drawImage(img, { x, y: 31, width: iw, height: ih });
          offset += iw + 12;
        }
      }
    }
    const lastPage = pages[pages.length - 1];
    if (lastPage) {
      const { width: W } = lastPage.getSize();
      const boxH = 54;
      let y = 52;
      for (const s of wholeDocSigners) {
        if (!s.signature_data) continue;
        lastPage.drawRectangle({ x: 44, y, width: W - 88, height: boxH, borderColor: rgb(0.86, 0.86, 0.89), borderWidth: 0.6, color: rgb(0.985, 0.985, 0.99) });
        const img = await embedImage(pdf, s.signature_data);
        if (img) {
          const sc = Math.min(150 / img.width, 34 / img.height);
          lastPage.drawImage(img, { x: 56, y: y + (boxH - img.height * sc) / 2, width: img.width * sc, height: img.height * sc });
        }
        lastPage.drawText(safe(`Signed electronically by ${s.name}`), { x: 224, y: y + 32, size: 9, font: bold, color: rgb(0.08, 0.08, 0.1) });
        lastPage.drawText(safe(`${s.email}  |  ${fmt(s.signed_at)}`), { x: 224, y: y + 18, size: 8, font, color: rgb(0.42, 0.42, 0.46) });
        y += boxH + 8;
      }
    }
  }

  if (certificate) await appendCertificate(pdf, certificate);
  pdf.setProducer('Pink Accounting');
  pdf.setModificationDate(new Date());
  return signPdfDocument(pdf, {
    reason: `Electronically executed via Pink Accounting - Document ${certificate?.envelope?.id || ''}`,
    name: certificate?.firmName || 'Pink Accounting & Tax Solutions Pty Ltd',
  });
}
