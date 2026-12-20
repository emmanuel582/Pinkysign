import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { PDFDocument, PDFName, PDFString, StandardFonts, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import { signPdfDocument, getSigningCertificateInfo } from './signpdf.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** Deterministic FuseSign-style uppercase UUID Signature ID for each signed field */
export function signatureIdFor(envelopeId, fieldId) {
  const h = crypto.createHash('sha256').update(`${envelopeId || 'env'}:${fieldId || 'sig'}`).digest('hex').toUpperCase();
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** Clean string normalizer — preserves Unicode (including Vietnamese) when Open Sans TTF is embedded */
const cleanText = (s, asciiOnly = false) => {
  const str = String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
  if (!asciiOnly) return str;
  return str
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u00B7\u2022]/g, '|')
    .replace(/[\u00A0\u202F\u2009]/g, ' ')
    .replace(/[^\x20-\x7E]/g, '');
};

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

let cachedFontBytes = null;
function loadFontBytes() {
  if (cachedFontBytes !== null) return cachedFontBytes;
  const dir = path.resolve(__dirname, './assets/fonts');
  const regPath = path.join(dir, 'OpenSans-Regular.ttf');
  const boldPath = path.join(dir, 'OpenSans-Bold.ttf');
  const italPath = path.join(dir, 'OpenSans-Italic.ttf');
  if (fs.existsSync(regPath) && fs.existsSync(boldPath) && fs.existsSync(italPath)) {
    cachedFontBytes = {
      regular: fs.readFileSync(regPath),
      bold: fs.readFileSync(boldPath),
      italic: fs.readFileSync(italPath),
    };
  } else {
    cachedFontBytes = false;
  }
  return cachedFontBytes;
}

async function embedBrandFonts(pdf) {
  const bytes = loadFontBytes();
  if (bytes) {
    pdf.registerFontkit(fontkit);
    const [regular, bold, italic] = await Promise.all([
      pdf.embedFont(bytes.regular, { subset: true }),
      pdf.embedFont(bytes.bold, { subset: true }),
      pdf.embedFont(bytes.italic, { subset: true }),
    ]);
    return { regular, bold, italic, unicode: true };
  }
  const [regular, bold, italic] = await Promise.all([
    pdf.embedFont(StandardFonts.Helvetica),
    pdf.embedFont(StandardFonts.HelveticaBold),
    pdf.embedFont(StandardFonts.HelveticaOblique),
  ]);
  return { regular, bold, italic, unicode: false };
}

/** Add a real clickable PDF URI link annotation over a drawn text rectangle */
function addLinkAnnotation(pdf, page, { x, y, width, height, url }) {
  try {
    const link = pdf.context.register(
      pdf.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [x, y - 2, x + width, y + height + 2],
        Border: [0, 0, 0],
        A: {
          Type: 'Action',
          S: 'URI',
          URI: PDFString.of(url),
        },
      })
    );
    const existing = page.node.Annots();
    if (existing) existing.push(link);
    else page.node.set(PDFName.of('Annots'), pdf.context.obj([link]));
  } catch {
    // Non-fatal if PDF structure disallows annotation
  }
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
  let size = Math.min(maxH * 0.58, maxPt);
  while (size > 6.5 && font.widthOfTextAtSize(text, size) > maxW) size -= 0.4;
  return size;
}

function truncateText(font, str, size, maxW, asciiOnly = false) {
  const clean = cleanText(str, asciiOnly);
  if (!clean) return '';
  if (font.widthOfTextAtSize(clean, size) <= maxW) return clean;
  let out = clean;
  while (out.length > 1 && font.widthOfTextAtSize(`${out}...`, size) > maxW) {
    out = out.slice(0, -1);
  }
  return `${out}...`;
}

function wrapLines(font, str, size, maxW, asciiOnly = false) {
  const clean = cleanText(str, asciiOnly);
  if (!clean) return [''];
  const words = clean.split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const wd of words) {
    const test = cur ? `${cur} ${wd}` : wd;
    if (font.widthOfTextAtSize(test, size) > maxW && cur) {
      lines.push(cur);
      cur = wd;
    } else if (font.widthOfTextAtSize(wd, size) > maxW) {
      // Break ultra-long unbroken tokens (UUIDs, URLs, hashes) cleanly inside column
      if (cur) { lines.push(cur); cur = ''; }
      let chunk = '';
      for (const ch of wd) {
        if (font.widthOfTextAtSize(chunk + ch, size) > maxW && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      cur = chunk;
    } else {
      cur = test;
    }
  }
  if (cur) lines.push(cur);
  return lines;
}

/**
 * Precision field stamping onto original PDF pages (FuseSign-grade clean):
 * - Signatures sit crisp & unclipped over FuseSign's iconic centered Signature ID hairline rule
 * - Text, dates, and names render in Open Sans PURE BLACK (#000000) — never washed-out grey
 * - Original pages remain 100% pristine (no intrusive stamped footers)
 */
export async function stampFields(pdf, fields, envelopeId = '', fonts = null) {
  const fset = fonts || await embedBrandFonts(pdf);
  const font = fset.regular;
  const bold = fset.bold;
  const asciiOnly = !fset.unicode;
  const pureBlack = rgb(0, 0, 0);
  const sigRuleColor = rgb(0.42, 0.44, 0.48);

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
      const showSigId = f.type === 'signature' && w >= 95 && h >= 26;
      const idBandH = showSigId ? 9.5 : 0;
      const padX = Math.min(8, w * 0.05);
      const padY = Math.min(3, h * 0.06);
      const innerW = Math.max(8, w - padX * 2);
      const innerH = Math.max(8, h - idBandH - padY * 2);
      const s = Math.min(innerW / img.width, innerH / img.height);
      const iw = img.width * s;
      const ih = img.height * s;
      page.drawImage(img, {
        x: x + (w - iw) / 2,
        y: y + idBandH + padY + (innerH - ih) / 2,
        width: iw,
        height: ih,
      });

      // Iconic FuseSign hairline rule interrupted by centered Signature ID
      if (showSigId) {
        const sigId = signatureIdFor(envelopeId, f.id);
        const idSize = 4.6;
        const idW = font.widthOfTextAtSize(sigId, idSize);
        const lineY = y + 4.2;
        const centerX = x + w / 2;
        if (idW + 16 < w) {
          const gap = 4;
          const leftEnd = centerX - idW / 2 - gap;
          const rightStart = centerX + idW / 2 + gap;
          page.drawLine({ start: { x: x + 2, y: lineY }, end: { x: leftEnd, y: lineY }, thickness: 0.9, color: sigRuleColor });
          page.drawLine({ start: { x: rightStart, y: lineY }, end: { x: x + w - 2, y: lineY }, thickness: 0.9, color: sigRuleColor });
          page.drawText(sigId, { x: centerX - idW / 2, y: lineY - 1.5, size: idSize, font, color: sigRuleColor });
        } else {
          const shortId = sigId.slice(0, 18);
          const sw = font.widthOfTextAtSize(shortId, idSize);
          page.drawText(shortId, { x: centerX - sw / 2, y: lineY - 1.5, size: idSize, font, color: sigRuleColor });
        }
      }
    } else if (f.type === 'stamp') {
      page.drawRectangle({
        x: x + 1,
        y: y + 1,
        width: Math.max(4, w - 2),
        height: Math.max(4, h - 2),
        borderColor: rgb(0.78, 0.12, 0.39),
        borderWidth: 1.1,
        color: rgb(1, 1, 1),
      });
      const text = cleanText(f.value || 'APPROVED - PINK ACCOUNTING', asciiOnly);
      const size = fitText(bold, text, Math.max(10, w - 12), Math.max(8, h - 6), 9.5);
      const tw = bold.widthOfTextAtSize(text, size);
      page.drawText(text, {
        x: x + (w - tw) / 2,
        y: y + (h - size * 0.72) / 2,
        size,
        font: bold,
        color: rgb(0.78, 0.12, 0.39),
      });
    } else if (f.type === 'checkbox') {
      if (f.value === 'true') {
        const p = Math.min(w, h);
        const cx = x + w / 2;
        const cy = y + h / 2;
        const thick = Math.max(1.4, p * 0.13);
        page.drawLine({ start: { x: cx - p * 0.26, y: cy + p * 0.02 }, end: { x: cx - p * 0.06, y: cy - p * 0.22 }, thickness: thick, color: pureBlack });
        page.drawLine({ start: { x: cx - p * 0.06, y: cy - p * 0.22 }, end: { x: cx + p * 0.28, y: cy + p * 0.24 }, thickness: thick, color: pureBlack });
      }
    } else {
      const padX = Math.min(6, w * 0.04);
      const text = truncateText(font, f.value, 10.2, Math.max(12, w - padX * 2), asciiOnly);
      const size = fitText(font, text, Math.max(12, w - padX * 2), h, 10.2);
      page.drawText(text, {
        x: x + padX,
        y: y + (h - size * 0.72) / 2,
        size,
        font,
        color: pureBlack,
      });
    }
  }
}

/** FuseSign-identical Brisbane timestamp: "2026-12-21 07:47 +10:00" */
const fmtBrisbaneIso = (iso) => {
  if (!iso) return '-';
  try {
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Australia/Brisbane',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(d);
    const g = (t) => parts.find((p) => p.type === t)?.value || '00';
    return `${g('year')}-${g('month')}-${g('day')} ${g('hour')}:${g('minute')} +10:00`;
  } catch {
    return new Date(iso).toISOString().replace('T', ' ').slice(0, 16) + ' +00:00';
  }
};

function verificationModeLabel(r) {
  const m = String(r?.auth_method || 'none').toLowerCase();
  if (m === 'email_otp' || m === 'email') return 'Email 2FA';
  if (m === 'sms' || m === 'sms_otp') return 'SMS 2FA';
  if (m === 'access_code' || m === 'code') return 'Access Code';
  return 'No 2FA';
}

function signedPagesForRecipient(r, fields = [], envelope = {}) {
  if (envelope.signing_mode === 'whole') {
    return r.status === 'signed' ? `All (${envelope.page_count || 1})` : '-';
  }
  const pages = [...new Set(
    (fields || [])
      .filter((f) => f.recipient_id === r.id && f.value != null && f.value !== '')
      .map((f) => Number(f.page))
      .filter((n) => Number.isFinite(n) && n > 0)
  )].sort((a, b) => a - b);
  if (pages.length > 0) return pages.join(', ');
  return r.status === 'signed' ? (r.role === 'approver' ? 'Approved Electronically' : 'Completed') : 'Not Yet Signed';
}

function formatAuditTransaction(e, envelope, documents = [], fields = []) {
  const raw = cleanText(e.detail || '');
  const t = String(e.type || '').toLowerCase();
  if (t === 'signed' && !raw.includes('SignatureID')) {
    const recFields = (fields || []).filter((f) => f.type === 'signature' && f.value);
    const sigNote = recFields.length
      ? ` (SignatureID: ${signatureIdFor(envelope.id, recFields[0].id)})`
      : '';
    return `${raw || 'Document Signed'}${sigNote}${e.ip && !raw.includes(e.ip) ? ` from IP ${e.ip}` : ''}`;
  }
  if (e.ip && !raw.includes(e.ip)) {
    return `${raw || t}${raw ? ' ' : ''}(IP ${e.ip})`;
  }
  return raw || t.replace(/_/g, ' ');
}

/**
 * FuseSign-Identical & Superior A4 Execution Audit Certificate:
 * - 100% Open Sans (Regular, Bold, Italic) — zero Courier, zero washed-out grey
 * - 100% Pure Black (#000000) ink on crisp pure white — maximum legibility & print sharpness
 * - Solid 4.5pt Pink Accounting signature bars (#C81E64) separating sections cleanly
 * - Top-right real Pink Accounting logo + "Document electronically signed" + clickable URL
 * - Exact FuseSign sections: Document Details, Document Signers, Document Audit Log, More Information
 * - Upgraded with Embedded PKCS#7 signature metadata, SHA-256 hash & verified Audit Chain head
 * - Clean bottom-left italic footer on audit pages ONLY
 */
export async function appendCertificate(pdf, { envelope, documents = [], recipients = [], fields = [], events = [], attachments = [], docHash, ownerName, ownerEmail, firmName }, fonts = null) {
  const fset = fonts || await embedBrandFonts(pdf);
  const font = fset.regular;
  const bold = fset.bold;
  const italic = fset.italic;
  const asciiOnly = !fset.unicode;

  const logoBytes = loadLogoBytes();
  const logoImg = logoBytes ? await pdf.embedPng(logoBytes).catch(() => null) : null;

  const PW = 595.28;
  const PH = 841.89;
  const M = 42;
  const CW = PW - M * 2; // 511.28pt

  const black = rgb(0, 0, 0);
  const linkBlue = rgb(0.11, 0.31, 0.78);
  const rule = rgb(0.84, 0.85, 0.88);
  const sigLine = rgb(0.32, 0.34, 0.38);
  const brandBar = rgb(0.784, 0.118, 0.392); // Pink Accounting signature #C81E64

  const verifyUrl = (process.env.PUBLIC_APP_URL || 'https://pinkysign.vercel.app').replace(/\/$/, '') + '/verify';
  const siteDisplay = 'www.pinktax.com.au';
  const siteUrl = 'https://www.pinktax.com.au';

  let page;
  let y;

  const newPage = () => {
    page = pdf.addPage([PW, PH]);
    // Exact FuseSign bottom-left italic footer (audit pages only)
    page.drawText(cleanText('Document electronically signed by Pink Accounting', asciiOnly), {
      x: M, y: 34, size: 7.5, font: italic, color: black,
    });
    page.drawText(cleanText(`Document ID: ${envelope.id}`, asciiOnly), {
      x: M, y: 23, size: 7.5, font: italic, color: black,
    });
    y = PH - 44;
  };

  const ensure = (need) => {
    if (y - need < 58) newPage();
  };

  const drawSectionHeader = (title) => {
    ensure(38);
    page.drawText(cleanText(title, asciiOnly), { x: M, y, size: 14.5, font: bold, color: black });
    y -= 8;
    page.drawRectangle({ x: M, y: y - 4, width: CW, height: 4, color: brandBar });
    y -= 14;
  };

  const drawLinkText = (text, url, { x, y: ty, size = 8.8, alignRight = false } = {}) => {
    const clean = cleanText(text, asciiOnly);
    const w = font.widthOfTextAtSize(clean, size);
    const dx = alignRight ? x - w : x;
    page.drawText(clean, { x: dx, y: ty, size, font, color: linkBlue });
    page.drawLine({ start: { x: dx, y: ty - 1.3 }, end: { x: dx + w, y: ty - 1.3 }, thickness: 0.55, color: linkBlue });
    addLinkAnnotation(pdf, page, { x: dx, y: ty, width: w, height: size, url });
    return w;
  };

  newPage();

  // ---------------- TOP-RIGHT BRAND HEADER (EXACT FUSESIGN LAYOUT) ----------------
  const topRightX = PW - M;
  let headerTopY = PH - 34;
  if (logoImg) {
    const lh = 28;
    const lw = (logoImg.width / logoImg.height) * lh;
    page.drawImage(logoImg, { x: topRightX - lw, y: headerTopY - lh, width: lw, height: lh });
    headerTopY -= lh + 11;
  } else {
    const fn = cleanText(firmName || 'Pink Accounting', asciiOnly);
    const fw = bold.widthOfTextAtSize(fn, 14);
    page.drawText(fn, { x: topRightX - fw, y: headerTopY - 14, size: 14, font: bold, color: black });
    headerTopY -= 26;
  }

  const tagLine = cleanText('Document electronically signed', asciiOnly);
  const tagW = italic.widthOfTextAtSize(tagLine, 8.6);
  page.drawText(tagLine, { x: topRightX - tagW, y: headerTopY, size: 8.6, font: italic, color: black });
  headerTopY -= 12.5;
  drawLinkText(siteDisplay, siteUrl, { x: topRightX, y: headerTopY, size: 8.6, alignRight: true });

  // Align Document Details right below brand block (matches FuseSign Page 9 proportions)
  y = Math.min(headerTopY - 10, PH - 108);

  // ---------------- SECTION 1: DOCUMENT DETAILS ----------------
  drawSectionHeader('Document Details');

  const certInfo = getSigningCertificateInfo();
  const lastEventHash = events?.length ? events[events.length - 1]?.event_hash : null;
  const detailRows = [
    { k: 'Document ID', v: envelope.id },
    { k: 'Document bundle', v: envelope.title },
    { k: 'Uploaded to PinkySign', v: fmtBrisbaneIso(envelope.created_at) },
    { k: 'PinkySign subscriber', v: firmName || 'Pink Accounting & Tax Solutions Pty Ltd' },
    { k: 'Initiator email', v: ownerEmail || '-', link: ownerEmail ? `mailto:${ownerEmail}` : null },
    { k: 'Document completed', v: fmtBrisbaneIso(envelope.completed_at) },
    { k: 'Digital signature', v: `Embedded PKCS#7 (RSA-2048 / SHA-256 · SN ${certInfo.serialNumber.slice(0, 12)})` },
    { k: 'SHA-256 digest', v: docHash || '-', small: true },
  ];
  if (lastEventHash) {
    detailRows.push({ k: 'Audit chain head', v: `${lastEventHash.slice(0, 32)}... (Verified SHA-256 chain)`, small: true });
  }

  const detailLabelW = 148;
  const detailValX = M + detailLabelW;
  const detailValW = CW - detailLabelW - 4;

  // Top hairline before first row
  page.drawLine({ start: { x: M, y: y + 4 }, end: { x: PW - M, y: y + 4 }, thickness: 0.5, color: rule });

  for (const row of detailRows) {
    const fsize = row.small ? 7.9 : 8.6;
    const vLines = wrapLines(font, row.v, fsize, detailValW, asciiOnly);
    const rh = Math.max(17.2, vLines.length * 10.8 + 6.5);
    ensure(rh + 4);
    const firstBase = y - 9.5;
    page.drawText(cleanText(row.k, asciiOnly), { x: M + 4, y: firstBase, size: 8.6, font: bold, color: black });
    if (row.link && vLines.length === 1) {
      drawLinkText(vLines[0], row.link, { x: detailValX, y: firstBase, size: fsize });
    } else {
      vLines.forEach((ln, idx) => {
        page.drawText(ln, { x: detailValX, y: firstBase - idx * 10.8, size: fsize, font, color: black });
      });
    }
    y -= rh;
    page.drawLine({ start: { x: M, y: y + 4 }, end: { x: PW - M, y: y + 4 }, thickness: 0.5, color: rule });
  }

  y -= 18;

  // ---------------- SECTION 2: DOCUMENT SIGNERS ----------------
  drawSectionHeader('Document Signers');

  const signerLeftW = 308;
  const signerLabelW = 96;
  const signerValX = M + signerLabelW;
  const signerValW = signerLeftW - signerLabelW - 6;
  const sigColX = M + signerLeftW + 24;
  const sigColW = CW - signerLeftW - 24;

  for (let rIdx = 0; rIdx < recipients.length; rIdx++) {
    const r = recipients[rIdx];
    const signerRows = [
      ['Name', r.name || r.role_name || 'Recipient'],
      ['Email', r.email || '-'],
      ['Mobile', r.phone ? r.phone : 'Not Provided'],
      ['IP Address/es', r.ip || 'Not Recorded'],
      ['Signed on Pages', signedPagesForRecipient(r, fields, envelope)],
      ['Verification Mode', verificationModeLabel(r)],
    ];
    if (r.declined_reason) signerRows.push(['Decline Reason', r.declined_reason]);

    const rowH = 16.8;
    const blockH = signerRows.length * rowH;
    ensure(blockH + 16);

    const blockTop = y;
    page.drawLine({ start: { x: M, y: blockTop + 4 }, end: { x: PW - M, y: blockTop + 4 }, thickness: 0.5, color: rule });

    let sy = blockTop;
    for (const [k, v] of signerRows) {
      const base = sy - 9.2;
      page.drawText(cleanText(k, asciiOnly), { x: M + 4, y: base, size: 8.5, font: bold, color: black });
      page.drawText(truncateText(font, v, 8.5, signerValW, asciiOnly), { x: signerValX, y: base, size: 8.5, font, color: black });
      sy -= rowH;
      page.drawLine({ start: { x: M, y: sy + 4 }, end: { x: M + signerLeftW, y: sy + 4 }, thickness: 0.5, color: rule });
    }

    // Right column: pure white signature sitting cleanly above a dark baseline (IDENTICAL to FuseSign!)
    const sigBaseY = blockTop - blockH + 20;
    const sigMaxW = sigColW - 20;
    const sigMaxH = Math.min(54, blockH - 28);
    const baselineStart = sigColX + 12;
    const baselineEnd = PW - M - 12;
    page.drawLine({ start: { x: baselineStart, y: sigBaseY }, end: { x: baselineEnd, y: sigBaseY }, thickness: 0.9, color: sigLine });

    if (r.signature_data) {
      const img = await embedImage(pdf, r.signature_data);
      if (img) {
        const sc = Math.min(sigMaxW / img.width, sigMaxH / img.height);
        const iw = img.width * sc;
        const ih = img.height * sc;
        page.drawImage(img, {
          x: baselineStart + ((baselineEnd - baselineStart) - iw) / 2,
          y: sigBaseY + 3,
          width: iw,
          height: ih,
        });
      }
    } else {
      const lbl = cleanText(r.status === 'signed' ? 'Electronic Approval Recorded' : 'Pending Signature', asciiOnly);
      const lw = italic.widthOfTextAtSize(lbl, 8.2);
      page.drawText(lbl, {
        x: baselineStart + ((baselineEnd - baselineStart) - lw) / 2,
        y: sigBaseY + 8,
        size: 8.2,
        font: italic,
        color: black,
      });
    }

    y = sy - (rIdx < recipients.length - 1 ? 14 : 18);
  }

  // ---------------- SECTION 3: DOCUMENT AUDIT LOG ----------------
  drawSectionHeader('Document Audit Log');

  const colDateW = 114;
  const colUserX = M + colDateW + 10;
  const colUserW = 136;
  const colTxX = colUserX + colUserW + 10;
  const colTxW = PW - M - colTxX - 2;

  const drawAuditTableHeader = () => {
    page.drawLine({ start: { x: M, y: y + 4 }, end: { x: PW - M, y: y + 4 }, thickness: 0.5, color: rule });
    const base = y - 10.5;
    page.drawText('Date', { x: M + 4, y: base, size: 8.8, font: bold, color: black });
    page.drawText('User', { x: colUserX, y: base, size: 8.8, font: bold, color: black });
    page.drawText('Transaction', { x: colTxX, y: base, size: 8.8, font: bold, color: black });
    y -= 19;
    page.drawLine({ start: { x: M, y: y + 4 }, end: { x: PW - M, y: y + 4 }, thickness: 0.7, color: rule });
  };

  drawAuditTableHeader();

  for (const e of events) {
    const dateStr = fmtBrisbaneIso(e.created_at);
    const actorStr = cleanText(e.actor || 'System', asciiOnly);
    const txStr = formatAuditTransaction(e, envelope, documents, fields);

    const userLines = wrapLines(font, actorStr, 8.2, colUserW, asciiOnly);
    const txLines = wrapLines(font, txStr, 8.2, colTxW, asciiOnly);
    const lineCount = Math.max(1, userLines.length, txLines.length);
    const rh = Math.max(16.8, lineCount * 10.6 + 6.2);

    if (y - rh < 56) {
      newPage();
      page.drawLine({ start: { x: M, y: y + 4 }, end: { x: PW - M, y: y + 4 }, thickness: 0.5, color: rule });
    }

    const base = y - 9.4;
    // Bold pure black ISO timestamp on left (IDENTICAL to FuseSign!)
    page.drawText(dateStr, { x: M + 4, y: base, size: 8.2, font: bold, color: black });
    userLines.forEach((ln, idx) => {
      page.drawText(ln, { x: colUserX, y: base - idx * 10.6, size: 8.2, font, color: black });
    });
    txLines.forEach((ln, idx) => {
      page.drawText(ln, { x: colTxX, y: base - idx * 10.6, size: 8.2, font, color: black });
    });

    y -= rh;
    page.drawLine({ start: { x: M, y: y + 4 }, end: { x: PW - M, y: y + 4 }, thickness: 0.5, color: rule });
  }

  // ---------------- OPTIONAL SUPPORTING ATTACHMENTS ----------------
  if (attachments.length > 0) {
    y -= 16;
    drawSectionHeader('Supporting Attachments');
    for (const a of attachments) {
      ensure(16);
      page.drawText(truncateText(font, `${a.original_name} (${Math.max(1, Math.round(a.size_bytes / 1024))} KB)`, 8.5, CW - 8, asciiOnly), {
        x: M + 4, y: y - 4, size: 8.5, font, color: black,
      });
      y -= 15.5;
    }
  }

  // ---------------- SECTION 4: MORE INFORMATION (IDENTICAL TO FUSESIGN!) ----------------
  y -= 16;
  ensure(66);
  drawSectionHeader('More Information');

  const infoPrefix = cleanText('For more information on electronic signatures and to validate this document was signed by the parties listed above, please visit ', asciiOnly);
  const infoLines = wrapLines(font, infoPrefix, 8.6, CW, asciiOnly);
  infoLines.forEach((ln, idx) => {
    page.drawText(ln, { x: M, y, size: 8.6, font, color: black });
    if (idx < infoLines.length - 1) y -= 12.2;
  });
  const lastLineW = font.widthOfTextAtSize(infoLines[infoLines.length - 1] + ' ', 8.6);
  const siteW = font.widthOfTextAtSize(siteDisplay, 8.6);
  if (lastLineW + siteW + 6 <= CW) {
    drawLinkText(siteDisplay, siteUrl, { x: M + lastLineW, y, size: 8.6 });
    page.drawText('.', { x: M + lastLineW + siteW, y, size: 8.6, font, color: black });
  } else {
    y -= 12.2;
    drawLinkText(siteDisplay, siteUrl, { x: M, y, size: 8.6 });
    page.drawText('.', { x: M + siteW, y, size: 8.6, font, color: black });
  }
  y -= 16;

  const verifyPrefix = 'To verify your document, visit: ';
  const pw = font.widthOfTextAtSize(verifyPrefix, 8.6);
  page.drawText(verifyPrefix, { x: M, y, size: 8.6, font, color: black });
  drawLinkText(verifyUrl, verifyUrl, { x: M + pw, y, size: 8.6 });
}

export async function buildAuditReportPdf(certificate) {
  const pdf = await PDFDocument.create();
  const fonts = await embedBrandFonts(pdf);
  await appendCertificate(pdf, certificate, fonts);
  pdf.setProducer('Pink Accounting');
  pdf.setModificationDate(new Date());
  return signPdfDocument(pdf, {
    reason: `Certificate of Completion - Document ${certificate?.envelope?.id || ''}`,
    name: certificate?.firmName || 'Pink Accounting & Tax Solutions Pty Ltd',
  });
}

export async function buildFinalPdf({ filePath, fields, wholeDocSigners = [], autoInitials = 'none', certificate }) {
  const pdf = await PDFDocument.load(fs.readFileSync(filePath), { ignoreEncryption: true });
  const fonts = await embedBrandFonts(pdf);
  await stampFields(pdf, fields, certificate?.envelope?.id || '', fonts);

  const pages = pdf.getPages();

  // Whole-Document Signing mode: crisp auto-initials + clean pure-black execution block on last page
  if (wholeDocSigners.length > 0) {
    const asciiOnly = !fonts.unicode;
    const black = rgb(0, 0, 0);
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
          p.drawImage(img, { x, y: 24, width: iw, height: ih });
          offset += iw + 12;
        }
      }
    }
    const lastPage = pages[pages.length - 1];
    if (lastPage) {
      const { width: W } = lastPage.getSize();
      const boxH = 52;
      let y = 44;
      for (const s of wholeDocSigners) {
        if (!s.signature_data) continue;
        lastPage.drawLine({ start: { x: 44, y: y + boxH }, end: { x: W - 44, y: y + boxH }, thickness: 0.6, color: rgb(0.84, 0.85, 0.88) });
        lastPage.drawLine({ start: { x: 44, y }, end: { x: W - 44, y }, thickness: 0.6, color: rgb(0.84, 0.85, 0.88) });
        const img = await embedImage(pdf, s.signature_data);
        if (img) {
          const sc = Math.min(150 / img.width, 34 / img.height);
          lastPage.drawImage(img, { x: 52, y: y + (boxH - img.height * sc) / 2, width: img.width * sc, height: img.height * sc });
        }
        lastPage.drawText(cleanText(`Signed electronically by ${s.name}`, asciiOnly), { x: 220, y: y + 30, size: 9, font: fonts.bold, color: black });
        lastPage.drawText(cleanText(`${s.email}  ·  ${fmtBrisbaneIso(s.signed_at)}`, asciiOnly), { x: 220, y: y + 16, size: 8.2, font: fonts.regular, color: black });
        y += boxH + 8;
      }
    }
  }

  if (certificate) {
    await appendCertificate(pdf, { ...certificate, fields: certificate.fields || fields }, fonts);
  }
  pdf.setProducer('Pink Accounting');
  pdf.setModificationDate(new Date());
  return signPdfDocument(pdf, {
    reason: `Electronically executed via Pink Accounting - Document ${certificate?.envelope?.id || ''}`,
    name: certificate?.firmName || 'Pink Accounting & Tax Solutions Pty Ltd',
  });
}
