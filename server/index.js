import express from 'express';
import cookieParser from 'cookie-parser';
import multer from 'multer';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { customAlphabet } from 'nanoid';
import { db, now, tx, DATA_DIR, UPLOAD_DIR, OUTPUT_DIR, ATTACH_DIR } from './db.js';
import { sendMail, mailConfigured, mailStatus, pollGraphBounces } from './mail.js';
import { getXeroStatus, syncFromXeroAndXpm, pushSignedPdfToXero } from './xero.js';
import { sha256, pageCount, imageToPdf, mergePdfs, extractPagesPdf, buildFinalPdf, buildAuditReportPdf } from './pdf.js';
import { verifyEmbeddedPdfSignature, getSigningCertificateInfo, getPublicCertPem } from './signpdf.js';
import { createBackupSnapshot, listBackups, restoreBackupSnapshot, BACKUP_DIR } from './backup.js';
import { getSharePointStatus, listSharePointFolders, fileCompletedEnvelopeToSharePoint } from './sharepoint.js';
import { generateTotpSecret, verifyTotp, buildOtpAuthUri } from './totp.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 4000);
const nid = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 14);
const slugId = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 8);
const tokenId = customAlphabet('0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz', 40);

const secretFile = path.join(DATA_DIR, '.secret');
const JWT_SECRET = process.env.JWT_SECRET || (fs.existsSync(secretFile) ? fs.readFileSync(secretFile, 'utf8') : (() => { const s = crypto.randomBytes(48).toString('hex'); fs.writeFileSync(secretFile, s); return s; })());

const COLORS = ['#ff63f9', '#7cc4ff', '#22c55e', '#f59e0b', '#a78bfa', '#f97316', '#2dd4bf', '#f43f5e'];
const ACTION_ROLES = ['signer', 'approver', 'viewer'];
const FIELD_TYPES = ['signature', 'initials', 'date', 'name', 'email', 'company', 'title', 'text', 'checkbox', 'dropdown', 'stamp', 'attachment', 'radio'];

const app = express();
app.set('trust proxy', true);
app.use(express.json({ limit: '20mb' }));
app.use(cookieParser());
const CORS_ORIGIN = process.env.CORS_ORIGIN || '';
if (CORS_ORIGIN) {
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'content-type, authorization, x-access-code, x-otp-token, x-api-key');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });
}
app.get('/api/health', (_req, res) => res.json({ ok: true, service: 'pink-accounting-esign', mail: mailConfigured() }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

let lastBase = process.env.APP_URL || `http://localhost:${PORT}`;
const baseUrl = (req) => {
  if (process.env.APP_URL) return process.env.APP_URL.replace(/\/$/, '');
  if (req) {
    const host = req.get('x-forwarded-host') || req.get('host');
    const proto = req.get('x-forwarded-proto') || req.protocol;
    lastBase = `${proto}://${host}`;
  }
  return lastBase;
};
const ipOf = (req) => (req.headers['x-forwarded-for']?.split(',')[0] || req.ip || '').replace('::ffff:', '');
const signLink = (req, token) => `${baseUrl(req)}/sign/${token}`;

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const SENDOPTS = { dotfiles: 'allow' };
const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const clamp = (n) => Math.max(0, Math.min(1, Number(n) || 0));

// ---------------------------------------------------------------- helpers
function formatUserAgent(ua = '') {
  const s = String(ua || '');
  if (!s) return 'Web Browser';
  let browser = 'Browser';
  if (/Edg\//i.test(s)) browser = 'Edge';
  else if (/OPR\//i.test(s)) browser = 'Opera';
  else if (/Chrome\//i.test(s) && !/Chromium/i.test(s)) browser = 'Chrome';
  else if (/Firefox\//i.test(s)) browser = 'Firefox';
  else if (/Safari\//i.test(s)) browser = 'Safari';
  else if (/curl|node|fetch/i.test(s)) browser = 'API Client';
  let os = '';
  if (/iPhone/i.test(s)) os = 'iPhone';
  else if (/iPad/i.test(s)) os = 'iPad';
  else if (/Android/i.test(s)) os = 'Android';
  else if (/Windows NT/i.test(s)) os = 'Windows';
  else if (/Mac OS X/i.test(s)) os = 'macOS';
  else if (/Linux/i.test(s)) os = 'Linux';
  return os ? `${browser} on ${os}` : browser;
}

function brisbaneDateKey(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Brisbane',
    year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(date);
  const g = (t) => parts.find((p) => p.type === t)?.value || '00';
  return `${g('year')}-${g('month')}-${g('day')}`;
}

function parseDocPerms(raw) {
  if (!raw) return {};
  if (typeof raw === 'object') return raw;
  try { return JSON.parse(raw) || {}; } catch { return {}; }
}

function recipientDocAccess(r, documents) {
  const perms = parseDocPerms(r?.doc_permissions);
  const allowedDocs = [];
  const allowedPages = [];
  const pageMap = new Map(); // origPage -> filteredPage (1-based)
  let restricted = false;
  let newCursor = 1;
  for (const d of documents) {
    const p = perms[d.id] || (r?.role === 'viewer' || r?.role === 'cc' ? 'view' : d.action_type || 'sign');
    if (p === 'no_access') {
      restricted = true;
      continue;
    }
    const startPage = newCursor;
    for (let orig = d.start_page; orig < d.start_page + d.page_count; orig++) {
      allowedPages.push(orig);
      pageMap.set(orig, newCursor++);
    }
    allowedDocs.push({ ...d, start_page: startPage, orig_start_page: d.start_page, recipient_access: p });
  }
  return { restricted, allowedDocs, allowedPages, pageMap, perms };
}

const userPublic = (u) => u && ({
  id: u.id, name: u.name, email: u.email, company: u.company || 'Pink Accounting & Tax Solutions Pty Ltd',
  job_title: u.job_title, firm_role: u.firm_role || 'admin', is_champion: u.is_champion !== 0,
  mfa_enabled: !!u.mfa_enabled, mfa_method: u.mfa_method || 'email',
  signature: u.signature, initials: u.initials,
  settings: JSON.parse(u.settings || '{}'), created_at: u.created_at,
});

function requireAdmin(req, _res, next) {
  const role = String(req.user?.firm_role || '').toLowerCase();
  if (role === 'admin' || role === 'partner' || req.user?.is_champion === 1) return next();
  return next(new HttpError(403, 'Partner or admin permission is required for this action'));
}

function auth(req, _res, next) {
  const t = req.cookies.ink_token || (req.headers.authorization?.startsWith('Bearer ey') ? req.headers.authorization.slice(7) : null);
  if (!t) return next(new HttpError(401, 'Not authenticated'));
  try {
    const { sub } = jwt.verify(t, JWT_SECRET);
    const u = db.prepare('SELECT * FROM users WHERE id = ?').get(sub);
    if (!u) throw new Error();
    req.user = u;
    next();
  } catch { next(new HttpError(401, 'Session expired')); }
}

function apiKeyAuth(req, _res, next) {
  const h = req.headers.authorization || '';
  const key = h.startsWith('Bearer ') ? h.slice(7) : req.headers['x-api-key'];
  if (!key) return next(new HttpError(401, 'Missing API key'));
  const row = db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').get(sha256(key));
  if (!row) return next(new HttpError(401, 'Invalid API key'));
  db.prepare('UPDATE api_keys SET last_used_at = ? WHERE id = ?').run(now(), row.id);
  req.user = db.prepare('SELECT * FROM users WHERE id = ?').get(row.owner_id);
  next();
}

function setSession(res, user, req) {
  const t = jwt.sign({ sub: user.id }, JWT_SECRET, { expiresIn: '30d' });
  const isHttps = req && ((req.headers['x-forwarded-proto'] || '').includes('https') || req.secure);
  res.cookie('ink_token', t, { httpOnly: true, sameSite: 'lax', secure: !!isHttps, maxAge: 30 * 864e5 });
}

function ownedEnvelope(req, id = req.params.id) {
  const e = db.prepare('SELECT * FROM envelopes WHERE id = ? AND owner_id = ?').get(id, req.user.id);
  if (!e) throw new HttpError(404, 'Document bundle not found');
  return e;
}

async function normalizePdfBuffer(file) {
  let buf = file.buffer;
  const mime = file.mimetype || '';
  if (mime === 'image/png' || mime === 'image/jpeg') buf = await imageToPdf(buf, mime);
  else if (mime !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf')) {
    throw new HttpError(400, `Unsupported file "${file.originalname}". Upload PDF, PNG, or JPG.`);
  }
  let pages;
  try { pages = await pageCount(buf); } catch { throw new HttpError(400, `Could not read "${file.originalname}" as a PDF`); }
  return { buf, pages };
}

/** Rebuild the combined bundle PDF from envelope_documents and update page offsets. */
async function rebuildBundle(envId) {
  const env = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(envId);
  const docs = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index, rowid').all(envId);
  if (!docs.length) return;
  const { buffer, totalPages, offsets } = await mergePdfs(docs.map((d) => d.file_path));
  const combinedPath = path.join(UPLOAD_DIR, `${envId}.pdf`);
  fs.writeFileSync(combinedPath, buffer);
  tx(() => {
    docs.forEach((d, i) => {
      db.prepare('UPDATE envelope_documents SET start_page = ?, page_count = ?, order_index = ? WHERE id = ?')
        .run(offsets[i].startPage, offsets[i].pageCount, i + 1, d.id);
    });
    db.prepare('UPDATE envelopes SET file_path = ?, page_count = ?, updated_at = ? WHERE id = ?')
      .run(combinedPath, totalPages, now(), envId);
  });
}

function fullEnvelope(id, { withTokens = false } = {}) {
  const e = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(id);
  if (!e) return null;
  const documents = db.prepare('SELECT id, title, original_name, page_count, start_page, action_type, order_index, doc_hash, rejected_reason FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(id);
  const recipients = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index, rowid').all(id).map((r) => {
    const { token, access_code, otp_code, otp_expires_at, ...rest } = r;
    const base = { ...rest, doc_permissions: parseDocPerms(r.doc_permissions), has_access_code: !!access_code, auth_method: r.auth_method || (access_code ? 'access_code' : 'none') };
    return withTokens ? { ...base, token, access_code } : base;
  });
  const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ? ORDER BY page, y, x').all(id).map((f) => ({ ...f, required: !!f.required }));
  const events = db.prepare('SELECT * FROM events WHERE envelope_id = ? ORDER BY id').all(id);
  const attachments = db.prepare('SELECT id, recipient_id, field_id, label, original_name, mime_type, size_bytes, created_at FROM attachments WHERE envelope_id = ? ORDER BY created_at').all(id);
  const owner = db.prepare('SELECT name, email, company FROM users WHERE id = ?').get(e.owner_id);
  const entity = e.entity_id ? db.prepare('SELECT id, name, entity_type, abn_acn FROM client_entities WHERE id = ?').get(e.entity_id) : null;
  return { ...e, is_template: !!e.is_template, allow_reassign: e.allow_reassign !== 0, documents, recipients, fields, events, attachments, owner, entity };
}

function fireWebhook(ownerId, payload) {
  const u = db.prepare('SELECT settings FROM users WHERE id = ?').get(ownerId);
  const s = JSON.parse(u?.settings || '{}');
  if (!s.webhook_url) return;
  const body = JSON.stringify(payload);
  const sig = crypto.createHmac('sha256', s.webhook_secret || '').update(body).digest('hex');
  fetch(s.webhook_url, { method: 'POST', headers: { 'content-type': 'application/json', 'x-inksign-signature': sig }, body }).catch(() => {});
}

function computeEventHash(prevHash, { envelopeId, type, actor, detail, ip, createdAt }) {
  return crypto
    .createHash('sha256')
    .update(`${prevHash || 'GENESIS'}|${envelopeId}|${type}|${actor || ''}|${detail || ''}|${ip || ''}|${createdAt}`)
    .digest('hex');
}

function logEvent(envelopeId, type, actor, detail, ip) {
  const ts = now();
  const prev = db.prepare('SELECT event_hash FROM events WHERE envelope_id = ? ORDER BY id DESC LIMIT 1').get(envelopeId);
  const prevHash = prev?.event_hash || 'GENESIS';
  const eventHash = computeEventHash(prevHash, { envelopeId, type, actor, detail, ip, createdAt: ts });
  db.prepare('INSERT INTO events (envelope_id, type, actor, detail, ip, created_at, prev_hash, event_hash) VALUES (?,?,?,?,?,?,?,?)')
    .run(envelopeId, type, actor || null, detail || null, ip || null, ts, prevHash, eventHash);
  const e = db.prepare('SELECT owner_id, title, status FROM envelopes WHERE id = ?').get(envelopeId);
  if (e) fireWebhook(e.owner_id, { event: `envelope.${type}`, envelope_id: envelopeId, title: e.title, status: e.status, actor, detail, event_hash: eventHash, timestamp: ts });
}

function verifyAuditChain(envelopeId) {
  const rows = db.prepare('SELECT * FROM events WHERE envelope_id = ? ORDER BY id ASC').all(envelopeId);
  let expectedPrev = 'GENESIS';
  let chainedCount = 0;
  for (const row of rows) {
    if (!row.event_hash) continue; // Legacy pre-chain events
    chainedCount++;
    const recomputed = computeEventHash(row.prev_hash || expectedPrev, {
      envelopeId: row.envelope_id,
      type: row.type,
      actor: row.actor,
      detail: row.detail,
      ip: row.ip,
      createdAt: row.created_at,
    });
    if (row.event_hash !== recomputed || (chainedCount > 1 && row.prev_hash !== expectedPrev)) {
      return { intact: false, totalEvents: rows.length, chainedEvents: chainedCount, brokenEventId: row.id };
    }
    expectedPrev = row.event_hash;
  }
  return { intact: true, totalEvents: rows.length, chainedEvents: chainedCount, headHash: expectedPrev === 'GENESIS' ? null : expectedPrev };
}

function notifyOwner(env, subject, heading, body, req) {
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(env.owner_id);
  const s = JSON.parse(owner.settings || '{}');
  if (s.notify_owner === false) return;
  sendMail({ ownerId: owner.id, envelopeId: env.id, to: owner.email, subject, heading, body, link: `${baseUrl(req)}/documents/${env.id}`, cta: 'Open bundle' });
}

function formatGreeting(tpl, name = '') {
  const full = String(name || '').trim() || 'there';
  const first = full.split(/\s+/)[0];
  if (tpl === '' || tpl === 'none') return '';
  if (tpl === 'dear') return `Dear ${first},\n\n`;
  if (!tpl) return `Hi ${first},\n\n`;
  return `${tpl.replace(/\{First Name\}/gi, first).replace(/\{Full Name\}/gi, full)}\n\n`;
}

function inviteRecipient(env, r, req, { reminder = false, idempotencyKey } = {}) {
  const owner = db.prepare('SELECT name, email, company, settings FROM users WHERE id = ?').get(env.owner_id);
  const s = JSON.parse(owner.settings || '{}');
  const greeting = formatGreeting(s.email_greeting, r.name);
  const verb = r.role === 'approver' ? 'approve' : r.role === 'viewer' ? 'review' : 'sign';
  const docCount = db.prepare('SELECT count(*) n FROM envelope_documents WHERE envelope_id = ?').get(env.id).n;
  const details = [
    { label: 'Document', value: env.title },
    ...(docCount > 1 ? [{ label: 'Files Included', value: `${docCount} documents` }] : []),
    ...(env.due_at ? [{ label: 'Due Date', value: new Date(env.due_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Brisbane' }) }] : []),
    ...(r.auth_method === 'otp_email' ? [{ label: 'Verification', value: '6-digit email verification code required' }] : []),
    ...(r.auth_method === 'access_code' ? [{ label: 'Verification', value: 'PIN code required' }] : []),
  ];
  const intro = `${greeting}${owner.name} from ${owner.company || 'Pink Accounting'} has sent you ${docCount > 1 ? `${docCount} documents` : 'a document'} to ${verb}.${env.message ? `\n\n${env.message}` : ''}`;
  return sendMail({
    ownerId: env.owner_id,
    envelopeId: env.id,
    recipientId: r.id,
    idempotencyKey,
    to: r.email,
    subject: `${reminder ? 'Reminder: ' : ''}${env.title} — Action Required`,
    heading: reminder ? `Reminder: ${env.title}` : `Please ${verb} ${env.title}`,
    body: intro,
    details,
    link: signLink(req, r.token),
    cta: verb === 'sign' ? 'Review & Sign' : verb === 'approve' ? 'Review & Approve' : 'View Document',
  });
}

function activateNext(env, req) {
  const recs = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const actionable = recs.filter((r) => ACTION_ROLES.includes(r.role));
  const pending = actionable.filter((r) => r.status === 'pending');
  if (!pending.length) return [];
  let batch;
  if (env.signing_order === 'sequential') {
    const active = actionable.filter((r) => ['sent', 'viewed'].includes(r.status));
    if (active.length) return [];
    const minOrder = Math.min(...pending.map((r) => r.order_index));
    batch = pending.filter((r) => r.order_index === minOrder);
  } else batch = pending;
  const ts = now();
  const owner = db.prepare('SELECT email FROM users WHERE id = ?').get(env.owner_id);
  for (const r of batch) {
    const upd = db.prepare("UPDATE recipients SET status = 'sent', sent_at = ? WHERE id = ? AND status = 'pending'").run(ts, r.id);
    if (!upd.changes) continue; // Idempotency: prevent duplicate dispatch on concurrent retry
    r.status = 'sent';
    if (r.email.toLowerCase() !== owner.email.toLowerCase() || env._emailSelf) {
      inviteRecipient(env, r, req, { idempotencyKey: `invite:${env.id}:${r.id}:${r.token}` });
    }
    logEvent(env.id, 'sent', 'system', `Sent to ${r.name} <${r.email}> (${r.role})`);
  }
  return batch;
}

async function regenerateFinal(envId) {
  const env = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(envId);
  const documents = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(envId);
  const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(envId);
  const recipients = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(envId);
  const events = db.prepare('SELECT * FROM events WHERE envelope_id = ? ORDER BY id').all(envId);
  const attachments = db.prepare('SELECT * FROM attachments WHERE envelope_id = ?').all(envId);
  const owner = db.prepare('SELECT name, email, company, settings FROM users WHERE id = ?').get(env.owner_id);
  const s = JSON.parse(owner?.settings || '{}');
  const wholeDocSigners = env.signing_mode === 'whole' ? recipients.filter((r) => r.status === 'signed' && r.signature_data) : [];
  const buf = await buildFinalPdf({
    filePath: env.file_path,
    fields,
    wholeDocSigners,
    autoInitials: env.auto_initials || s.auto_initials || 'none',
    certificate: { envelope: env, documents, recipients, events, attachments, docHash: env.doc_hash, ownerName: owner.name, ownerEmail: owner.email, firmName: owner.company },
  });
  const out = path.join(OUTPUT_DIR, `${envId}.pdf`);
  fs.writeFileSync(out, buf);
  db.prepare('UPDATE envelopes SET completed_path = ?, completed_hash = ? WHERE id = ?').run(out, sha256(buf), envId);
}

function formatSignedName(title, fmt = 'suffix_parens') {
  const clean = title.replace(/[^\w\- ]+/g, '').trim() || 'document';
  if (fmt === 'prefix_parens') return `(SIGNED) ${clean}.pdf`;
  if (fmt === 'prefix_brackets') return `[SIGNED] ${clean}.pdf`;
  if (fmt === 'suffix_brackets') return `${clean} [SIGNED].pdf`;
  return `${clean} (SIGNED).pdf`;
}

async function completeEnvelope(envId, req) {
  const ts = now();
  // Atomic idempotency guard: prevent duplicate completion events/emails on concurrent retries
  const claim = db.prepare("UPDATE envelopes SET status = 'completed', completed_at = ?, updated_at = ? WHERE id = ? AND status != 'completed'").run(ts, ts, envId);
  if (!claim.changes) return { alreadyCompleted: true };

  const env = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(envId);
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(env.owner_id);
  const s = JSON.parse(owner?.settings || '{}');
  logEvent(envId, 'completed', 'system', 'All recipients have completed the bundle');
  await regenerateFinal(envId);
  const fresh = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(envId);
  const recs = db.prepare('SELECT * FROM recipients WHERE envelope_id = ?').all(envId);
  const signedName = formatSignedName(env.title, s.signed_filename_format);
  const mailAttachments = s.attach_signed_pdf && fresh.completed_path && fs.existsSync(fresh.completed_path) && fs.statSync(fresh.completed_path).size <= 8 * 1024 * 1024
    ? [{ filename: signedName, path: fresh.completed_path }]
    : undefined;
  for (const r of recs) {
    if (!r.token) continue;
    if (r.role === 'cc' && r.status === 'pending') db.prepare("UPDATE recipients SET status = 'sent', sent_at = ? WHERE id = ?").run(ts, r.id);
    sendMail({
      ownerId: env.owner_id, envelopeId: envId, recipientId: r.id,
      idempotencyKey: `completed:${envId}:${r.id}`,
      to: r.email,
      subject: `Completed: ${env.title}`, heading: 'All signatures completed',
      body: `All recipients have completed "${env.title}".${mailAttachments ? ' Your signed PDF with its Certificate of Completion is attached to this email.' : ' Download your signed PDF with its Certificate of Completion below.'}`,
      details: [
        { label: 'Document', value: env.title },
        { label: 'Status', value: 'Completed' },
      ],
      link: signLink(req, r.token), cta: 'Download Signed PDF', attachments: mailAttachments,
    });
  }
  const ownerDest = s.central_finalisation_email?.trim() || owner.email;
  if (s.notify_owner !== false) {
    sendMail({
      ownerId: owner.id, envelopeId: env.id,
      idempotencyKey: `completed_owner:${envId}`,
      to: ownerDest,
      subject: `Completed: ${env.title}`, heading: 'Document completed',
      body: `All recipients have signed "${env.title}".`,
      details: [
        { label: 'Document', value: env.title },
        { label: 'Status', value: 'Completed' },
      ],
      link: `${baseUrl(req)}/documents/${env.id}`, cta: 'View Document', attachments: mailAttachments,
    });
  }
  // Auto-file completed signed PDF & Certificate into SharePoint if linked
  if (s.sharepoint_auto_file !== false) {
    fileCompletedEnvelopeToSharePoint({ ownerId: env.owner_id, envelopeId: envId, logEventFn: logEvent })
      .catch((e) => console.error('[sharepoint:auto-file] error:', e.message));
  }
  return { alreadyCompleted: false };
}

function cloneEnvelope(src, ownerId, { asTemplate = false, title, keepValues = false } = {}) {
  const id = nid();
  const file = path.join(UPLOAD_DIR, `${id}.pdf`);
  fs.copyFileSync(src.file_path, file);
  const ts = now();
  db.prepare(`INSERT INTO envelopes (id, owner_id, entity_id, title, message, category, status, file_path, original_name, page_count, signing_order, signing_mode, rejection_mode, reminder_mode, overdue_mode, tags, sig_modes, auto_initials, sharepoint_folder, financial_year, is_template, template_description, allow_reassign, reminder_days, created_at, updated_at)
    VALUES (?,?,?,?,?,?, 'draft', ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
    .run(
      id, ownerId, src.entity_id || null, title || src.title, src.message || '', src.category || 'General',
      file, src.original_name, src.page_count, src.signing_order,
      src.signing_mode || 'placeholders', src.rejection_mode || 'entire_bundle',
      src.reminder_mode || 'day_before', src.overdue_mode || 'weekly',
      src.tags || '', src.sig_modes || 'type,draw,upload', src.auto_initials || 'none',
      src.sharepoint_folder || '', src.financial_year || '',
      asTemplate ? 1 : 0, src.template_description || '', src.allow_reassign ?? 1, src.reminder_days || 0, ts, ts
    );
  for (const d of db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(src.id)) {
    const did = nid();
    const df = path.join(UPLOAD_DIR, `${id}_${did}.pdf`);
    if (fs.existsSync(d.file_path)) fs.copyFileSync(d.file_path, df);
    db.prepare('INSERT INTO envelope_documents (id, envelope_id, title, original_name, file_path, page_count, start_page, action_type, order_index, doc_hash) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(did, id, d.title, d.original_name, df, d.page_count, d.start_page, d.action_type, d.order_index, d.doc_hash);
  }
  const map = {};
  for (const r of db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(src.id)) {
    const rid = nid(); map[r.id] = rid;
    db.prepare('INSERT INTO recipients (id, envelope_id, name, email, phone, role, role_name, order_index, color, auth_method, access_code, doc_permissions) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(rid, id, r.name, r.email, r.phone || '', r.role, r.role_name || '', r.order_index, r.color, r.auth_method || 'none', r.access_code, r.doc_permissions || '{}');
  }
  for (const f of db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(src.id)) {
    db.prepare('INSERT INTO fields (id, envelope_id, recipient_id, type, page, x, y, w, h, required, label, options, value) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)')
      .run(nid(), id, map[f.recipient_id] || null, f.type, f.page, f.x, f.y, f.w, f.h, f.required, f.label, f.options, keepValues ? f.value : null);
  }
  return { id, map };
}

async function sendEnvelope(env, req, { emailSelf = false, actorName } = {}) {
  if (env.status !== 'draft') throw new HttpError(400, 'Only drafts can be sent');
  if (env.is_template) throw new HttpError(400, 'Templates cannot be sent directly');
  const recs = db.prepare('SELECT * FROM recipients WHERE envelope_id = ?').all(env.id);
  const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(env.id);
  if (!recs.some((r) => ACTION_ROLES.includes(r.role))) throw new HttpError(400, 'Add at least one signer, approver or viewer');
  for (const r of recs) {
    if (!r.name?.trim() || !/^\S+@\S+\.\S+$/.test(r.email || '')) throw new HttpError(400, `Recipient "${r.name || r.role_name || 'unnamed'}" needs a valid name and email`);
    if (env.signing_mode !== 'whole' && r.role === 'signer' && !fields.some((f) => f.recipient_id === r.id)) {
      throw new HttpError(400, `${r.name} has no fields. Place at least one field, or switch to "Sign entire document" mode.`);
    }
  }
  const buf = fs.readFileSync(env.file_path);
  const ts = now();
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(env.owner_id);
  tx(() => {
    for (const r of recs) db.prepare("UPDATE recipients SET token = ?, status = 'pending', sent_at = NULL, viewed_at = NULL, signed_at = NULL WHERE id = ?").run(tokenId(), r.id);
    db.prepare("UPDATE envelopes SET status = 'sent', sent_at = ?, updated_at = ?, doc_hash = ? WHERE id = ?").run(ts, ts, sha256(buf), env.id);
    for (const r of recs) {
      const exists = db.prepare('SELECT 1 FROM contacts WHERE owner_id = ? AND lower(email) = lower(?)').get(env.owner_id, r.email);
      if (!exists && r.email.toLowerCase() !== owner.email.toLowerCase()) {
        db.prepare('INSERT INTO contacts (id, owner_id, entity_id, name, email, phone, created_at) VALUES (?,?,?,?,?,?,?)')
          .run(nid(), env.owner_id, env.entity_id || null, r.name, r.email, r.phone || '', ts);
      }
    }
  });
  logEvent(env.id, 'envelope_sent', actorName || owner.name, `Bundle sent by ${actorName || owner.name} <${owner.email}>`, req ? ipOf(req) : null);
  const fresh = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(env.id);
  fresh._emailSelf = emailSelf;
  activateNext(fresh, req);
  const mine = db.prepare("SELECT token FROM recipients WHERE envelope_id = ? AND lower(email) = lower(?) AND status IN ('sent','viewed')").get(env.id, owner.email);
  return { signUrl: mine ? `/sign/${mine.token}` : null };
}

// ---------------------------------------------------------------- auth
app.post('/api/auth/register', wrap(async (req, res) => {
  const { name, email, password, company } = req.body || {};
  if (!name?.trim() || !/^\S+@\S+\.\S+$/.test(email || '')) throw new HttpError(400, 'Name and a valid email are required');
  if (!password || password.length < 8) throw new HttpError(400, 'Password must be at least 8 characters');
  if (db.prepare('SELECT 1 FROM users WHERE lower(email) = lower(?)').get(email)) throw new HttpError(409, 'An account with this email already exists');
  const id = nid();
  db.prepare('INSERT INTO users (id, name, email, password_hash, company, settings, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, name.trim(), email.trim().toLowerCase(), await bcrypt.hash(password, 10), company?.trim() || 'Pink Accounting', JSON.stringify({ notify_owner: true, default_reminder_days: 3, default_expiry_days: 30, theme: 'dark' }), now());
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  setSession(res, u, req);
  res.json({ user: userPublic(u) });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const { email, password, mfa_code } = req.body || {};
  if (!email?.trim() || !password) throw new HttpError(400, 'Enter your email and password');
  const u = db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(email.trim());
  if (!u || !(await bcrypt.compare(password, u.password_hash))) throw new HttpError(401, 'Invalid email or password');

  if (u.mfa_enabled === 1) {
    const method = u.mfa_method || 'email';
    if (mfa_code) {
      let ok = false;
      if (method === 'totp') ok = verifyTotp(u.mfa_secret, mfa_code);
      else ok = Boolean(u.mfa_code && u.mfa_code_expires_at && new Date(u.mfa_code_expires_at) > new Date() && String(mfa_code).trim() === u.mfa_code);
      if (!ok) throw new HttpError(401, 'Invalid or expired 6-digit security code');
      if (method === 'email') db.prepare('UPDATE users SET mfa_code = NULL, mfa_code_expires_at = NULL WHERE id = ?').run(u.id);
    } else {
      const mfaToken = jwt.sign({ sub: u.id, purpose: 'staff_mfa' }, JWT_SECRET, { expiresIn: '10m' });
      if (method === 'email') {
        const code = String(crypto.randomInt(100000, 999999));
        const exp = new Date(Date.now() + 10 * 60 * 1000).toISOString();
        db.prepare('UPDATE users SET mfa_code = ?, mfa_code_expires_at = ? WHERE id = ?').run(code, exp, u.id);
        await sendMail({
          ownerId: u.id, to: u.email,
          subject: `Pink Accounting sign-in code: ${code}`,
          heading: `Your sign-in verification code`,
          body: `Use this 6-digit security code to finish signing in to your Pink Accounting staff portal.\n\nCode: ${code}\nThis code expires in 10 minutes.`,
        });
      }
      return res.json({
        mfaRequired: true,
        mfaMethod: method,
        mfaToken,
        maskedEmail: u.email.replace(/(.{2}).*(@.*)/, '$1***$2'),
      });
    }
  }

  setSession(res, u, req);
  res.json({ user: userPublic(u) });
}));

app.post('/api/auth/mfa/verify', wrap(async (req, res) => {
  const { mfaToken, code } = req.body || {};
  if (!mfaToken || !code) throw new HttpError(400, 'Verification code is required');
  let payload;
  try {
    payload = jwt.verify(String(mfaToken), JWT_SECRET);
  } catch {
    throw new HttpError(401, 'Sign-in challenge expired. Please enter your password again.');
  }
  if (payload.purpose !== 'staff_mfa') throw new HttpError(401, 'Invalid MFA challenge');
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(payload.sub);
  if (!u) throw new HttpError(401, 'Account not found');
  const method = u.mfa_method || 'email';
  let ok = false;
  if (method === 'totp') ok = verifyTotp(u.mfa_secret, code);
  else ok = Boolean(u.mfa_code && u.mfa_code_expires_at && new Date(u.mfa_code_expires_at) > new Date() && String(code).trim() === u.mfa_code);
  if (!ok) throw new HttpError(401, 'Invalid or expired 6-digit verification code');
  if (method === 'email') db.prepare('UPDATE users SET mfa_code = NULL, mfa_code_expires_at = NULL WHERE id = ?').run(u.id);
  setSession(res, u, req);
  res.json({ user: userPublic(u) });
}));

app.post('/api/me/mfa/setup', auth, wrap(async (req, res) => {
  const method = req.body?.method === 'totp' ? 'totp' : 'email';
  if (method === 'totp') {
    const secret = generateTotpSecret();
    db.prepare('UPDATE users SET mfa_secret = ? WHERE id = ?').run(secret, req.user.id);
    const otpauthUrl = buildOtpAuthUri({ secret, email: req.user.email, issuer: 'Pink Accounting' });
    return res.json({ method: 'totp', secret, otpauthUrl });
  }
  const code = String(crypto.randomInt(100000, 999999));
  const exp = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  db.prepare('UPDATE users SET mfa_code = ?, mfa_code_expires_at = ? WHERE id = ?').run(code, exp, req.user.id);
  await sendMail({
    ownerId: req.user.id, to: req.user.email,
    subject: `Confirm MFA setup: ${code}`,
    heading: 'Confirm two-factor authentication',
    body: `Enter this 6-digit code in Settings → Security to enable staff MFA on your account.\n\nCode: ${code}`,
  });
  res.json({ method: 'email', maskedEmail: req.user.email.replace(/(.{2}).*(@.*)/, '$1***$2') });
}));

app.post('/api/me/mfa/enable', auth, (req, res) => {
  const method = req.body?.method === 'totp' ? 'totp' : 'email';
  const code = String(req.body?.code || '').trim();
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
  let ok = false;
  if (method === 'totp') ok = verifyTotp(u.mfa_secret, code);
  else ok = Boolean(u.mfa_code && u.mfa_code_expires_at && new Date(u.mfa_code_expires_at) > new Date() && code === u.mfa_code);
  if (!ok) throw new HttpError(400, 'Invalid or expired 6-digit verification code');
  db.prepare('UPDATE users SET mfa_enabled = 1, mfa_method = ?, mfa_code = NULL, mfa_code_expires_at = NULL WHERE id = ?').run(method, u.id);
  res.json({ user: userPublic(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) });
});

app.post('/api/me/mfa/disable', auth, wrap(async (req, res) => {
  const { password } = req.body || {};
  if (!password || !(await bcrypt.compare(password, req.user.password_hash))) {
    throw new HttpError(400, 'Enter your current password to disable MFA');
  }
  db.prepare("UPDATE users SET mfa_enabled = 0, mfa_secret = NULL, mfa_code = NULL, mfa_code_expires_at = NULL WHERE id = ?").run(req.user.id);
  res.json({ user: userPublic(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id)) });
}));

app.post('/api/auth/logout', (_req, res) => { res.clearCookie('ink_token'); res.json({ ok: true }); });
app.get('/api/auth/me', auth, (req, res) => res.json({ user: userPublic(req.user), mail: mailConfigured(req.user.id), mailStatus: mailStatus(req.user.id) }));

app.put('/api/me', auth, wrap(async (req, res) => {
  const u = req.user;
  const b = req.body || {};
  const settings = { ...JSON.parse(u.settings || '{}'), ...(b.settings || {}) };
  db.prepare('UPDATE users SET name = ?, company = ?, job_title = ?, signature = ?, initials = ?, settings = ? WHERE id = ?').run(
    b.name ?? u.name, b.company ?? u.company, b.job_title ?? u.job_title,
    b.signature !== undefined ? b.signature : u.signature, b.initials !== undefined ? b.initials : u.initials,
    JSON.stringify(settings), u.id);
  if (b.new_password) {
    if (!(await bcrypt.compare(b.current_password || '', u.password_hash))) throw new HttpError(400, 'Current password is incorrect');
    if (b.new_password.length < 8) throw new HttpError(400, 'New password must be at least 8 characters');
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await bcrypt.hash(b.new_password, 10), u.id);
  }
  res.json({ user: userPublic(db.prepare('SELECT * FROM users WHERE id = ?').get(u.id)) });
}));

app.delete('/api/me', auth, (req, res) => {
  for (const e of db.prepare('SELECT file_path, completed_path FROM envelopes WHERE owner_id = ?').all(req.user.id)) {
    for (const p of [e.file_path, e.completed_path]) if (p && fs.existsSync(p)) fs.unlinkSync(p);
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(req.user.id);
  res.clearCookie('ink_token');
  res.json({ ok: true });
});

// ---------------------------------------------------------------- dashboard & analytics
function inboxFor(user) {
  return db.prepare(`SELECT r.token, r.role, r.status AS recipient_status, r.sent_at AS received_at, e.id, e.title, e.category, e.status, e.expires_at, e.page_count, u.name AS sender_name, u.email AS sender_email, u.company AS sender_company
    FROM recipients r JOIN envelopes e ON e.id = r.envelope_id JOIN users u ON u.id = e.owner_id
    WHERE lower(r.email) = lower(?) AND r.status IN ('sent','viewed') AND e.status IN ('sent','in_progress') ORDER BY r.sent_at DESC`).all(user.email);
}
app.get('/api/inbox', auth, (req, res) => res.json(inboxFor(req.user)));

// Staff Action-Needed Queue: surfaces bounces/failed emails, overdue bundles, missing approvals, and failed SharePoint filings
app.get('/api/attention', auth, (req, res) => {
  const uid = req.user.id;
  const nowIso = now();
  const soonIso = new Date(Date.now() + 4 * 864e5).toISOString();

  const failedEmails = db.prepare(`
    SELECT o.id, o.envelope_id, o.recipient_id, o.to_email, o.subject, o.status, o.error, o.bounce_reason, o.created_at, e.title AS envelope_title
    FROM outbox o LEFT JOIN envelopes e ON e.id = o.envelope_id
    WHERE o.owner_id = ? AND o.status IN ('bounced','failed')
    ORDER BY o.id DESC LIMIT 20
  `).all(uid);

  const overdueBundles = db.prepare(`
    SELECT e.id, e.title, e.due_at, e.status, e.category, ce.name AS entity_name
    FROM envelopes e LEFT JOIN client_entities ce ON ce.id = e.entity_id
    WHERE e.owner_id = ? AND e.is_template = 0 AND e.archived_at IS NULL
      AND e.status IN ('sent','in_progress') AND e.due_at IS NOT NULL AND e.due_at < ?
    ORDER BY e.due_at ASC LIMIT 20
  `).all(uid, nowIso);

  const pendingApprovals = db.prepare(`
    SELECT e.id, e.title, r.name AS approver_name, r.email AS approver_email, r.sent_at
    FROM recipients r JOIN envelopes e ON e.id = r.envelope_id
    WHERE e.owner_id = ? AND e.is_template = 0 AND e.archived_at IS NULL
      AND e.status IN ('sent','in_progress') AND r.role = 'approver' AND r.status IN ('sent','viewed')
    ORDER BY r.sent_at ASC LIMIT 20
  `).all(uid);

  const failedFilings = db.prepare(`
    SELECT e.id, e.title, e.sharepoint_folder, e.sharepoint_error, e.completed_at
    FROM envelopes e
    WHERE e.owner_id = ? AND e.status = 'completed' AND e.sharepoint_status = 'failed'
    ORDER BY e.completed_at DESC LIMIT 20
  `).all(uid);

  const expiringSoon = db.prepare(`
    SELECT e.id, e.title, e.expires_at
    FROM envelopes e
    WHERE e.owner_id = ? AND e.is_template = 0 AND e.archived_at IS NULL
      AND e.status IN ('sent','in_progress') AND e.expires_at IS NOT NULL AND e.expires_at < ?
    ORDER BY e.expires_at ASC LIMIT 10
  `).all(uid, soonIso);

  res.json({
    total: failedEmails.length + overdueBundles.length + pendingApprovals.length + failedFilings.length,
    failedEmails,
    overdueBundles,
    pendingApprovals,
    failedFilings,
    expiringSoon,
  });
});

app.get('/api/stats', auth, (req, res) => {
  const uid = req.user.id;
  const c = (sql, ...p) => db.prepare(sql).get(...p).n;
  const soon = new Date(Date.now() + 7 * 864e5).toISOString();
  const inbox = inboxFor(req.user);
  const nowIso = now();
  const stats = {
    action_required: inbox.length,
    waiting: c("SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND archived_at IS NULL AND status IN ('sent','in_progress')", uid),
    overdue: c("SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND archived_at IS NULL AND status IN ('sent','in_progress') AND due_at IS NOT NULL AND due_at < ?", uid, nowIso),
    completed: c("SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND status = 'completed'", uid),
    drafts: c("SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND archived_at IS NULL AND status = 'draft'", uid),
    declined: c("SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND status IN ('declined','voided','expired')", uid),
    expiring: c("SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND archived_at IS NULL AND status IN ('sent','in_progress') AND expires_at IS NOT NULL AND expires_at < ?", uid, soon),
    templates: c('SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 1', uid),
    entities: c('SELECT count(*) n FROM client_entities WHERE owner_id = ?', uid),
    contacts: c('SELECT count(*) n FROM contacts WHERE owner_id = ?', uid),
    powerforms: c('SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 1 AND powerform_slug IS NOT NULL', uid),
    total: c('SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND archived_at IS NULL', uid),
  };
  const days = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10);
    days.push({
      date: d,
      sent: c('SELECT count(*) n FROM envelopes WHERE owner_id = ? AND substr(sent_at,1,10) = ?', uid, d),
      completed: c('SELECT count(*) n FROM envelopes WHERE owner_id = ? AND substr(completed_at,1,10) = ?', uid, d),
    });
  }
  const completedRows = db.prepare("SELECT sent_at, completed_at FROM envelopes WHERE owner_id = ? AND status = 'completed' AND sent_at IS NOT NULL").all(uid);
  const avgHours = completedRows.length ? completedRows.reduce((a, r) => a + (new Date(r.completed_at) - new Date(r.sent_at)), 0) / completedRows.length / 36e5 : null;
  const activity = db.prepare('SELECT ev.*, e.title FROM events ev JOIN envelopes e ON e.id = ev.envelope_id WHERE e.owner_id = ? AND e.is_template = 0 ORDER BY ev.id DESC LIMIT 12').all(uid);
  const recent = db.prepare('SELECT id, title, category, status, updated_at, created_at, page_count, entity_id FROM envelopes WHERE owner_id = ? AND is_template = 0 ORDER BY updated_at DESC LIMIT 8').all(uid)
    .map((e) => ({
      ...e,
      doc_count: db.prepare('SELECT count(*) n FROM envelope_documents WHERE envelope_id = ?').get(e.id).n || 1,
      entity_name: e.entity_id ? db.prepare('SELECT name FROM client_entities WHERE id = ?').get(e.entity_id)?.name : null,
      recipients: db.prepare('SELECT name, email, role, status, color FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(e.id),
    }));
  res.json({ stats, days, avgHours, activity, recent, inbox: inbox.slice(0, 5), mail: mailConfigured(req.user.id) });
});

app.get('/api/analytics', auth, (req, res) => {
  const uid = req.user.id;
  const range = req.query.range === '24h' ? 1 : req.query.range === '7d' ? 7 : 30;
  const since = new Date(Date.now() - range * 864e5).toISOString();
  const c = (sql, ...p) => db.prepare(sql).get(...p).n;
  const sent = c('SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND sent_at >= ?', uid, since);
  const completed = c("SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND status = 'completed' AND completed_at >= ?", uid, since);
  const declined = c("SELECT count(*) n FROM envelopes WHERE owner_id = ? AND is_template = 0 AND status = 'declined' AND updated_at >= ?", uid, since);
  const pages = db.prepare('SELECT coalesce(sum(page_count),0) s FROM envelopes WHERE owner_id = ? AND is_template = 0').get(uid).s;
  const attachments = db.prepare('SELECT count(*) n, coalesce(sum(a.size_bytes),0) bytes FROM attachments a JOIN envelopes e ON e.id = a.envelope_id WHERE e.owner_id = ?').get(uid);
  const byCategory = db.prepare("SELECT coalesce(category,'General') AS category, count(*) AS total, sum(case when status='completed' then 1 else 0 end) AS completed FROM envelopes WHERE owner_id = ? AND is_template = 0 GROUP BY category ORDER BY total DESC").all(uid);
  const byEntity = db.prepare("SELECT ce.id, ce.name, ce.entity_type, count(e.id) AS total, sum(case when e.status='completed' then 1 else 0 end) AS completed FROM client_entities ce LEFT JOIN envelopes e ON e.entity_id = ce.id AND e.is_template = 0 WHERE ce.owner_id = ? GROUP BY ce.id ORDER BY total DESC LIMIT 10").all(uid);
  const completedRows = db.prepare("SELECT sent_at, completed_at FROM envelopes WHERE owner_id = ? AND status = 'completed' AND sent_at IS NOT NULL AND completed_at >= ?").all(uid, since);
  const avgHours = completedRows.length ? completedRows.reduce((a, r) => a + (new Date(r.completed_at) - new Date(r.sent_at)), 0) / completedRows.length / 36e5 : null;
  res.json({ range, sent, completed, declined, completionRate: sent ? Math.round((completed / sent) * 100) : 0, avgHours, pages, attachments, byCategory, byEntity });
});

app.get('/api/envelopes/export.csv', auth, (req, res) => {
  const rows = db.prepare('SELECT e.id, e.title, e.category, e.status, e.page_count, e.created_at, e.sent_at, e.completed_at, ce.name AS entity FROM envelopes e LEFT JOIN client_entities ce ON ce.id = e.entity_id WHERE e.owner_id = ? AND e.is_template = 0 ORDER BY e.created_at DESC').all(req.user.id);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['ID,Title,Client Entity,Category,Status,Pages,Created,Sent,Completed', ...rows.map((r) => [r.id, r.title, r.entity || '', r.category, r.status, r.page_count, r.created_at, r.sent_at || '', r.completed_at || ''].map(esc).join(','))];
  res.setHeader('Content-Disposition', 'attachment; filename="pic-accounting-esign-report.csv"');
  res.type('text/csv').send(lines.join('\n'));
});

// ---------------------------------------------------------------- client entities (FuseSign accounting groups)
app.get('/api/entities', auth, (req, res) => {
  const q = `%${req.query.q || ''}%`;
  const rows = db.prepare('SELECT * FROM client_entities WHERE owner_id = ? AND (name LIKE ? OR abn_acn LIKE ? OR entity_type LIKE ?) ORDER BY name COLLATE NOCASE').all(req.user.id, q, q, q)
    .map((ce) => ({
      ...ce,
      contacts: db.prepare('SELECT id, name, email, role_title, phone FROM contacts WHERE owner_id = ? AND entity_id = ? ORDER BY name').all(req.user.id, ce.id),
      envelopes_count: db.prepare('SELECT count(*) n FROM envelopes WHERE owner_id = ? AND entity_id = ? AND is_template = 0').get(req.user.id, ce.id).n,
    }));
  res.json(rows);
});
app.post('/api/entities', auth, (req, res) => {
  const { name, entity_type = 'Company', abn_acn = '', tax_ref = '', notes = '', sharepoint_folder = '' } = req.body || {};
  if (!name?.trim()) throw new HttpError(400, 'Entity name is required');
  const id = nid();
  db.prepare('INSERT INTO client_entities (id, owner_id, name, entity_type, abn_acn, tax_ref, notes, sharepoint_folder, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, req.user.id, name.trim(), entity_type, abn_acn.trim(), tax_ref.trim(), notes, String(sharepoint_folder || '').trim(), now());
  res.json(db.prepare('SELECT * FROM client_entities WHERE id = ?').get(id));
});
app.put('/api/entities/:id', auth, (req, res) => {
  const ce = db.prepare('SELECT * FROM client_entities WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
  if (!ce) throw new HttpError(404, 'Entity not found');
  const b = req.body || {};
  db.prepare('UPDATE client_entities SET name = ?, entity_type = ?, abn_acn = ?, tax_ref = ?, notes = ?, sharepoint_folder = ? WHERE id = ?')
    .run(b.name ?? ce.name, b.entity_type ?? ce.entity_type, b.abn_acn ?? ce.abn_acn, b.tax_ref ?? ce.tax_ref, b.notes ?? ce.notes, b.sharepoint_folder !== undefined ? String(b.sharepoint_folder || '').trim() : (ce.sharepoint_folder || ''), ce.id);
  res.json(db.prepare('SELECT * FROM client_entities WHERE id = ?').get(ce.id));
});
app.delete('/api/entities/:id', auth, (req, res) => {
  db.prepare('DELETE FROM client_entities WHERE id = ? AND owner_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- envelopes & multi-doc bundles
app.get('/api/envelopes', auth, (req, res) => {
  const { status = 'all', q = '', template = '0', sort = 'updated', category = '', entity_id = '', tag = '' } = req.query;
  let sql = 'SELECT * FROM envelopes WHERE owner_id = ? AND is_template = ?';
  const p = [req.user.id, template === '1' ? 1 : 0];
  if (status === 'archived') {
    sql += ' AND archived_at IS NOT NULL';
  } else {
    sql += ' AND archived_at IS NULL';
    const map = { waiting: "('sent','in_progress')", completed: "('completed')", draft: "('draft')", declined: "('declined')", voided: "('voided')", expired: "('expired')", inactive: "('declined','voided','expired')" };
    if (status === 'overdue') { sql += " AND status IN ('sent','in_progress') AND due_at IS NOT NULL AND due_at < ?"; p.push(now()); }
    else if (status === 'expiring') { sql += " AND status IN ('sent','in_progress') AND expires_at IS NOT NULL AND expires_at < ?"; p.push(new Date(Date.now() + 7 * 864e5).toISOString()); }
    else if (map[status]) sql += ` AND status IN ${map[status]}`;
  }
  if (category && category !== 'all') { sql += ' AND category = ?'; p.push(category); }
  if (entity_id) { sql += ' AND entity_id = ?'; p.push(entity_id); }
  if (tag) { sql += ' AND lower(coalesce(tags,\'\')) LIKE lower(?)'; p.push(`%${tag}%`); }
  if (q) { sql += ' AND (title LIKE ? OR coalesce(tags,\'\') LIKE ? OR id IN (SELECT envelope_id FROM recipients WHERE name LIKE ? OR email LIKE ?))'; p.push(`%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`); }
  sql += sort === 'title' ? ' ORDER BY title COLLATE NOCASE' : sort === 'created' ? ' ORDER BY created_at DESC' : ' ORDER BY updated_at DESC';
  const rows = db.prepare(sql).all(...p).map((e) => ({
    ...e, is_template: !!e.is_template,
    doc_count: db.prepare('SELECT count(*) n FROM envelope_documents WHERE envelope_id = ?').get(e.id).n || 1,
    entity_name: e.entity_id ? db.prepare('SELECT name FROM client_entities WHERE id = ?').get(e.entity_id)?.name : null,
    recipients: db.prepare('SELECT id, name, email, role, role_name, status, color, order_index, signed_at, auth_method FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(e.id),
    field_count: db.prepare('SELECT count(*) n FROM fields WHERE envelope_id = ?').get(e.id).n,
  }));
  res.json(rows);
});

app.post('/api/envelopes', auth, upload.any(), wrap(async (req, res) => {
  const files = (req.files || []).filter((f) => ['file', 'files'].includes(f.fieldname));
  if (!files.length) throw new HttpError(400, 'Please upload at least one PDF or image');
  const id = nid();
  const ts = now();
  const s = JSON.parse(req.user.settings || '{}');
  const isTemplate = req.body.is_template === '1' ? 1 : 0;
  const category = (req.body.category || 'General').slice(0, 60);
  const entityId = req.body.entity_id || null;
  const title = (req.body.title || (files.length > 1 ? `${files[0].originalname.replace(/\.[^.]+$/, '')} + ${files.length - 1} more` : files[0].originalname.replace(/\.[^.]+$/, ''))).slice(0, 200);
  const expires = !isTemplate && s.default_expiry_days ? new Date(Date.now() + s.default_expiry_days * 864e5).toISOString() : null;

  const docs = [];
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const { buf, pages } = await normalizePdfBuffer(f);
    const did = nid();
    const fp = path.join(UPLOAD_DIR, `${id}_${did}.pdf`);
    fs.writeFileSync(fp, buf);
    docs.push({ did, title: f.originalname.replace(/\.[^.]+$/, '').slice(0, 140), original: f.originalname, fp, pages, hash: sha256(buf) });
  }
  const combinedPath = path.join(UPLOAD_DIR, `${id}.pdf`);
  let totalPages = docs[0].pages;
  let offsets = [{ startPage: 1, pageCount: docs[0].pages }];
  if (docs.length === 1) fs.copyFileSync(docs[0].fp, combinedPath);
  else {
    const merged = await mergePdfs(docs.map((d) => d.fp));
    fs.writeFileSync(combinedPath, merged.buffer);
    totalPages = merged.totalPages;
    offsets = merged.offsets;
  }

  const dueDays = s.default_due_days ?? 7;
  const dueAt = !isTemplate && dueDays ? new Date(Date.now() + dueDays * 864e5).toISOString() : null;
  tx(() => {
    db.prepare(`INSERT INTO envelopes (id, owner_id, entity_id, title, message, category, file_path, original_name, page_count, is_template, signing_mode, due_at, reminder_mode, overdue_mode, auto_initials, expires_at, reminder_days, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .run(
        id, req.user.id, entityId, title, s.default_cover_message || '', category, combinedPath, files.map((f) => f.originalname).join(', '), totalPages, isTemplate,
        s.default_signing_mode || 'placeholders', dueAt, s.default_reminder_mode || 'day_before', s.default_overdue_mode || 'weekly', s.auto_initials || 'none',
        expires, s.default_reminder_days ?? 0, ts, ts
      );
    docs.forEach((d, i) => {
      db.prepare('INSERT INTO envelope_documents (id, envelope_id, title, original_name, file_path, page_count, start_page, action_type, order_index, doc_hash) VALUES (?,?,?,?,?,?,?,?,?,?)')
        .run(d.did, id, d.title, d.original, d.fp, offsets[i].pageCount, offsets[i].startPage, 'sign', i + 1, d.hash);
    });
    if (req.body.self === '1') {
      db.prepare("INSERT INTO recipients (id, envelope_id, name, email, role, order_index, color) VALUES (?,?,?,?, 'signer', 1, ?)").run(nid(), id, req.user.name, req.user.email, COLORS[0]);
    }
  });
  if (!isTemplate) logEvent(id, 'created', req.user.name, `Bundle "${title}" uploaded (${docs.length} doc${docs.length > 1 ? 's' : ''}, ${totalPages} page${totalPages > 1 ? 's' : ''})`, ipOf(req));
  res.json(fullEnvelope(id));
}));

// Add document(s) to an existing draft bundle (FuseSign multi-doc packs)
app.post('/api/envelopes/:id/documents', auth, upload.any(), wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  if (env.status !== 'draft') throw new HttpError(400, 'Documents can only be added to drafts');
  const files = (req.files || []).filter((f) => ['file', 'files'].includes(f.fieldname));
  if (!files.length) throw new HttpError(400, 'Upload at least one PDF or image');
  const existing = db.prepare('SELECT count(*) n FROM envelope_documents WHERE envelope_id = ?').get(env.id).n;
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const { buf, pages } = await normalizePdfBuffer(f);
    const did = nid();
    const fp = path.join(UPLOAD_DIR, `${env.id}_${did}.pdf`);
    fs.writeFileSync(fp, buf);
    db.prepare('INSERT INTO envelope_documents (id, envelope_id, title, original_name, file_path, page_count, start_page, action_type, order_index, doc_hash) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(did, env.id, f.originalname.replace(/\.[^.]+$/, '').slice(0, 140), f.originalname, fp, pages, 1, req.body.action_type || 'sign', existing + i + 1, sha256(buf));
  }
  await rebuildBundle(env.id);
  res.json(fullEnvelope(env.id, { withTokens: true }));
}));

app.put('/api/envelopes/:id/documents/:docId', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const d = db.prepare('SELECT * FROM envelope_documents WHERE id = ? AND envelope_id = ?').get(req.params.docId, env.id);
  if (!d) throw new HttpError(404, 'Document not found');
  const { title = d.title, action_type = d.action_type } = req.body || {};
  db.prepare('UPDATE envelope_documents SET title = ?, action_type = ? WHERE id = ?')
    .run(String(title).slice(0, 140), ['sign', 'view', 'approve'].includes(action_type) ? action_type : d.action_type, d.id);
  res.json(fullEnvelope(env.id, { withTokens: true }));
});

app.delete('/api/envelopes/:id/documents/:docId', auth, wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  if (env.status !== 'draft') throw new HttpError(400, 'Only drafts can be edited');
  const docs = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ?').all(env.id);
  if (docs.length <= 1) throw new HttpError(400, 'A bundle must contain at least one document');
  const target = docs.find((d) => d.id === req.params.docId);
  if (!target) throw new HttpError(404, 'Document not found');
  if (fs.existsSync(target.file_path)) fs.unlinkSync(target.file_path);
  db.prepare('DELETE FROM envelope_documents WHERE id = ?').run(target.id);
  await rebuildBundle(env.id);
  res.json(fullEnvelope(env.id, { withTokens: true }));
}));

app.get('/api/envelopes/:id', auth, (req, res) => { ownedEnvelope(req); res.json(fullEnvelope(req.params.id, { withTokens: true })); });

app.put('/api/envelopes/:id', auth, wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  const b = req.body || {};
  const editable = env.status === 'draft';
  tx(() => {
    db.prepare('UPDATE envelopes SET title = ?, message = ?, category = ?, entity_id = ?, signing_order = ?, signing_mode = ?, rejection_mode = ?, due_at = ?, reminder_mode = ?, overdue_mode = ?, tags = ?, sig_modes = ?, auto_initials = ?, allow_reassign = ?, expires_at = ?, reminder_days = ?, template_description = ?, sharepoint_folder = ?, financial_year = ?, updated_at = ? WHERE id = ?').run(
      (b.title ?? env.title).slice(0, 200), b.message ?? env.message, b.category ?? env.category ?? 'General',
      b.entity_id !== undefined ? (b.entity_id || null) : env.entity_id,
      editable ? (b.signing_order ?? env.signing_order) : env.signing_order,
      editable ? (b.signing_mode ?? env.signing_mode ?? 'placeholders') : (env.signing_mode ?? 'placeholders'),
      b.rejection_mode ?? env.rejection_mode ?? 'entire_bundle',
      b.due_at !== undefined ? b.due_at : env.due_at,
      b.reminder_mode ?? env.reminder_mode ?? 'none',
      b.overdue_mode ?? env.overdue_mode ?? 'none',
      b.tags !== undefined ? String(b.tags).slice(0, 300) : (env.tags || ''),
      b.sig_modes ?? env.sig_modes ?? 'type,draw,upload',
      b.auto_initials ?? env.auto_initials ?? 'none',
      b.allow_reassign !== undefined ? (b.allow_reassign ? 1 : 0) : (env.allow_reassign ?? 1),
      b.expires_at !== undefined ? b.expires_at : env.expires_at, b.reminder_days ?? env.reminder_days, b.template_description ?? env.template_description,
      b.sharepoint_folder !== undefined ? String(b.sharepoint_folder || '').trim() : (env.sharepoint_folder || ''),
      b.financial_year !== undefined ? String(b.financial_year || '').trim() : (env.financial_year || ''),
      now(), env.id);
    if (!editable) return;
    if (Array.isArray(b.recipients)) {
      db.prepare('DELETE FROM fields WHERE envelope_id = ?').run(env.id);
      db.prepare('DELETE FROM recipients WHERE envelope_id = ?').run(env.id);
      const ids = new Map();
      const free = (table, id) => /^[\w-]{6,40}$/.test(id || '') && !db.prepare(`SELECT 1 FROM ${table} WHERE id = ?`).get(id);
      b.recipients.forEach((r, i) => {
        const rid = free('recipients', r.id) ? r.id : nid();
        ids.set(r.id, rid);
        const authMethod = ['none', 'access_code', 'otp_email'].includes(r.auth_method) ? r.auth_method : (r.access_code ? 'access_code' : 'none');
        const cleanPerms = {};
        if (r.doc_permissions && typeof r.doc_permissions === 'object') {
          for (const [dk, dv] of Object.entries(r.doc_permissions)) {
            if (['sign', 'view', 'no_access'].includes(dv)) cleanPerms[dk] = dv;
          }
        }
        db.prepare('INSERT INTO recipients (id, envelope_id, name, email, phone, role, role_name, order_index, color, auth_method, access_code, doc_permissions) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(
          rid, env.id, (r.name || '').slice(0, 120), (r.email || '').trim().slice(0, 200), (r.phone || '').slice(0, 40),
          ['signer', 'approver', 'viewer', 'cc'].includes(r.role) ? r.role : 'signer',
          (r.role_name || '').slice(0, 80), Number(r.order_index) || i + 1, r.color || COLORS[i % COLORS.length],
          authMethod, authMethod === 'access_code' ? (r.access_code || null) : null, JSON.stringify(cleanPerms));
      });
      for (const f of b.fields || []) {
        if (!FIELD_TYPES.includes(f.type)) continue;
        db.prepare('INSERT INTO fields (id, envelope_id, recipient_id, type, page, x, y, w, h, required, label, options, value) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)').run(
          free('fields', f.id) ? f.id : nid(), env.id, ids.get(f.recipient_id) || null, f.type,
          Math.max(1, Math.min(env.page_count, Number(f.page) || 1)), clamp(f.x), clamp(f.y), clamp(f.w), clamp(f.h), f.required === false ? 0 : 1,
          (f.label || '').slice(0, 120), (f.options || '').slice(0, 1000), f.type === 'stamp' ? (f.value || 'APPROVED') : null);
      }
    }
  });
  res.json(fullEnvelope(env.id, { withTokens: true }));
}));

app.delete('/api/envelopes/:id', auth, (req, res) => {
  const env = ownedEnvelope(req);
  if (['sent', 'in_progress'].includes(env.status)) throw new HttpError(400, 'Void the document before deleting it');
  for (const d of db.prepare('SELECT file_path FROM envelope_documents WHERE envelope_id = ?').all(env.id)) {
    if (d.file_path && fs.existsSync(d.file_path)) fs.unlinkSync(d.file_path);
  }
  for (const p of [env.file_path, env.completed_path]) if (p && fs.existsSync(p)) fs.unlinkSync(p);
  db.prepare('DELETE FROM envelopes WHERE id = ?').run(env.id);
  res.json({ ok: true });
});

app.get('/api/envelopes/:id/file', auth, (req, res) => {
  const env = ownedEnvelope(req);
  res.type('application/pdf').sendFile(env.file_path, SENDOPTS);
});

app.get('/api/envelopes/:id/attachments/:attId', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const a = db.prepare('SELECT * FROM attachments WHERE id = ? AND envelope_id = ?').get(req.params.attId, env.id);
  if (!a || !fs.existsSync(a.file_path)) throw new HttpError(404, 'Attachment not found');
  res.download(a.file_path, a.original_name, SENDOPTS);
});

app.get('/api/envelopes/:id/download', auth, wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  const s = JSON.parse(req.user.settings || '{}');
  const name = env.status === 'completed'
    ? formatSignedName(env.title, s.signed_filename_format)
    : `${env.title.replace(/[^\w\- ]+/g, '').trim() || 'document'}.pdf`;
  if (env.status === 'completed' && env.completed_path && fs.existsSync(env.completed_path)) {
    logEvent(env.id, 'downloaded', req.user.name, 'Signed bundle downloaded by sender', ipOf(req));
    return res.download(env.completed_path, name, SENDOPTS);
  }
  const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(env.id);
  const recipients = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const events = db.prepare('SELECT * FROM events WHERE envelope_id = ? ORDER BY id').all(env.id);
  const documents = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const buf = await buildFinalPdf({ filePath: env.file_path, fields, certificate: env.status === 'draft' ? null : { envelope: env, documents, recipients, events, docHash: env.doc_hash, ownerName: req.user.name, ownerEmail: req.user.email, firmName: req.user.company } });
  res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
  res.type('application/pdf').send(buf);
}));

app.post('/api/envelopes/:id/send', auth, wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  const r = await sendEnvelope(env, req, { emailSelf: !!req.body?.emailSelf, actorName: req.user.name });
  res.json({ ...fullEnvelope(env.id, { withTokens: true }), ...r });
}));

app.get('/api/envelopes/:id/documents/:docId/file', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const d = db.prepare('SELECT * FROM envelope_documents WHERE id = ? AND envelope_id = ?').get(req.params.docId, env.id);
  if (!d || !fs.existsSync(d.file_path)) throw new HttpError(404, 'Document file not found');
  res.setHeader('Content-Disposition', `inline; filename="${d.original_name}"`);
  res.type('application/pdf').sendFile(d.file_path, SENDOPTS);
});

app.get('/api/envelopes/:id/audit-verify', auth, (req, res) => {
  const env = ownedEnvelope(req);
  res.json(verifyAuditChain(env.id));
});

// Controlled post-dispatch document amendment with mandatory audit reason
app.post('/api/envelopes/:id/amend-document', auth, upload.single('file'), wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  if (!['sent', 'in_progress'].includes(env.status)) throw new HttpError(400, 'Only in-flight bundles can be amended');
  const reason = String(req.body?.reason || '').trim();
  if (!reason) throw new HttpError(400, 'An amendment reason is required for the audit record');
  if (!req.file) throw new HttpError(400, 'Upload the replacement PDF');
  const docId = req.body?.doc_id;
  const docs = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const target = docId ? docs.find((d) => d.id === docId) : docs[0];
  if (!target) throw new HttpError(404, 'Target document not found');

  const { buf, pages } = await normalizePdfBuffer(req.file);
  const oldHash = env.doc_hash;
  fs.writeFileSync(target.file_path, buf);
  db.prepare('UPDATE envelope_documents SET original_name = ?, page_count = ?, doc_hash = ?, rejected_reason = NULL WHERE id = ?')
    .run(req.file.originalname, pages, sha256(buf), target.id);
  await rebuildBundle(env.id);
  const newBuf = fs.readFileSync(env.file_path);
  const newHash = sha256(newBuf);
  const ts = now();
  db.prepare('UPDATE envelopes SET doc_hash = ?, updated_at = ? WHERE id = ?').run(newHash, ts, env.id);

  // Reset any already-signed recipients so they re-review the amended document cleanly
  const signedBefore = db.prepare("SELECT * FROM recipients WHERE envelope_id = ? AND status = 'signed'").all(env.id);
  if (signedBefore.length) {
    db.prepare("UPDATE recipients SET status = 'sent', signed_at = NULL, viewed_at = NULL, signature_data = NULL, sent_at = ? WHERE envelope_id = ? AND status = 'signed'").run(ts, env.id);
    db.prepare('UPDATE fields SET value = NULL WHERE envelope_id = ?').run(env.id);
  }
  logEvent(env.id, 'document_amended', req.user.name, `Document "${target.title}" amended (${reason}). Prior hash ${String(oldHash || '').slice(0, 10)} -> ${newHash.slice(0, 10)}`, ipOf(req));

  const fresh = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(env.id);
  for (const r of db.prepare("SELECT * FROM recipients WHERE envelope_id = ? AND status IN ('sent','viewed')").all(env.id)) {
    inviteRecipient(fresh, r, req, { reminder: false, idempotencyKey: `amend:${env.id}:${r.id}:${newHash.slice(0, 10)}` });
  }
  res.json(fullEnvelope(env.id, { withTokens: true }));
}));

// Trigger or retry SharePoint auto-filing for a completed envelope
app.post('/api/envelopes/:id/file-sharepoint', auth, wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  const forceFolder = req.body?.sharepoint_folder ? String(req.body.sharepoint_folder).trim() : undefined;
  const result = await fileCompletedEnvelopeToSharePoint({
    ownerId: req.user.id,
    envelopeId: env.id,
    forceFolder,
    logEventFn: logEvent,
  });
  res.json({ ...result, envelope: fullEnvelope(env.id, { withTokens: true }) });
}));

app.get('/api/envelopes/:id/audit.pdf', auth, wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  const documents = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const recipients = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(env.id);
  const events = db.prepare('SELECT * FROM events WHERE envelope_id = ? ORDER BY id').all(env.id);
  const attachments = db.prepare('SELECT * FROM attachments WHERE envelope_id = ? ORDER BY created_at').all(env.id);
  const buf = await buildAuditReportPdf({ envelope: env, documents, recipients, fields, events, attachments, docHash: env.doc_hash, ownerName: req.user.name, ownerEmail: req.user.email, firmName: req.user.company });
  res.setHeader('Content-Disposition', `attachment; filename="${env.title.replace(/[^\w\- ]+/g, '').trim() || 'bundle'} - Audit Report.pdf"`);
  res.type('application/pdf').send(buf);
}));

app.post('/api/envelopes/:id/recipients/:rid/verification', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const r = db.prepare('SELECT * FROM recipients WHERE id = ? AND envelope_id = ?').get(req.params.rid, env.id);
  if (!r) throw new HttpError(404, 'Recipient not found');
  const method = ['none', 'otp_email', 'access_code'].includes(req.body?.auth_method) ? req.body.auth_method : 'none';
  const code = method === 'access_code' ? (req.body?.access_code || null) : null;
  db.prepare('UPDATE recipients SET auth_method = ?, access_code = ? WHERE id = ?').run(method, code, r.id);
  logEvent(env.id, 'verification_changed', req.user.name, `Verification for ${r.name} changed to ${method}`, ipOf(req));
  res.json(fullEnvelope(env.id, { withTokens: true }));
});

app.post('/api/envelopes/:id/recipients/:rid/cancel', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const r = db.prepare('SELECT * FROM recipients WHERE id = ? AND envelope_id = ?').get(req.params.rid, env.id);
  if (!r) throw new HttpError(404, 'Recipient not found');
  if (r.status === 'signed') throw new HttpError(400, 'Recipient has already signed');
  db.prepare('DELETE FROM recipients WHERE id = ?').run(r.id);
  logEvent(env.id, 'recipient_cancelled', req.user.name, `Cancelled signing action for ${r.name} <${r.email}>`, ipOf(req));
  res.json(fullEnvelope(env.id, { withTokens: true }));
});

app.post('/api/envelopes/:id/archive', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const archivedAt = req.body?.archive === false ? null : now();
  db.prepare('UPDATE envelopes SET archived_at = ?, updated_at = ? WHERE id = ?').run(archivedAt, now(), env.id);
  logEvent(env.id, archivedAt ? 'archived' : 'restored', req.user.name, archivedAt ? 'Bundle archived' : 'Bundle restored from archive', ipOf(req));
  res.json(fullEnvelope(env.id, { withTokens: true }));
});

app.post('/api/envelopes/:id/void', auth, (req, res) => {
  const env = ownedEnvelope(req);
  if (!['sent', 'in_progress'].includes(env.status)) throw new HttpError(400, 'Only in-flight documents can be voided');
  const reason = (req.body?.reason || '').trim() || 'No reason provided';
  db.prepare("UPDATE envelopes SET status = 'voided', void_reason = ?, updated_at = ? WHERE id = ?").run(reason, now(), env.id);
  logEvent(env.id, 'voided', req.user.name, `Voided: ${reason}`, ipOf(req));
  for (const r of db.prepare("SELECT * FROM recipients WHERE envelope_id = ? AND status IN ('sent','viewed','signed')").all(env.id)) {
    sendMail({ ownerId: env.owner_id, envelopeId: env.id, to: r.email, subject: `Voided: "${env.title}"`, heading: 'This bundle was voided', body: `${req.user.name} voided "${env.title}".\nReason: ${reason}` });
  }
  res.json(fullEnvelope(env.id, { withTokens: true }));
});

app.post('/api/envelopes/:id/remind', auth, (req, res) => {
  const env = ownedEnvelope(req);
  if (!['sent', 'in_progress'].includes(env.status)) throw new HttpError(400, 'Nothing to remind');
  const list = db.prepare("SELECT * FROM recipients WHERE envelope_id = ? AND status IN ('sent','viewed')").all(env.id)
    .filter((r) => !req.body?.recipient_id || r.id === req.body.recipient_id);
  for (const r of list) inviteRecipient(env, r, req, { reminder: true });
  db.prepare('UPDATE envelopes SET last_reminder_at = ? WHERE id = ?').run(now(), env.id);
  logEvent(env.id, 'reminder_sent', req.user.name, `Reminder sent to ${list.map((r) => r.email).join(', ') || 'nobody'}`, ipOf(req));
  res.json({ count: list.length });
});

app.post('/api/envelopes/:id/recipients/:rid', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const r = db.prepare('SELECT * FROM recipients WHERE id = ? AND envelope_id = ?').get(req.params.rid, env.id);
  if (!r) throw new HttpError(404, 'Recipient not found');
  if (['signed', 'declined'].includes(r.status)) throw new HttpError(400, 'This recipient has already acted');
  const { name = r.name, email = r.email } = req.body || {};
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Invalid email');
  const token = email.toLowerCase() !== r.email.toLowerCase() ? tokenId() : r.token;
  db.prepare('UPDATE recipients SET name = ?, email = ?, token = ? WHERE id = ?').run(name, email, token, r.id);
  logEvent(env.id, 'recipient_updated', req.user.name, `Recipient corrected: ${r.email} -> ${email}`, ipOf(req));
  if (['sent', 'viewed'].includes(r.status) && env.status !== 'draft') inviteRecipient(env, { ...r, name, email, token }, req);
  res.json(fullEnvelope(env.id, { withTokens: true }));
});

app.post('/api/envelopes/:id/duplicate', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const { id } = cloneEnvelope(env, req.user.id, { asTemplate: !!env.is_template, title: `${env.title} (copy)` });
  if (!env.is_template) logEvent(id, 'created', req.user.name, `Duplicated from ${env.id}`, ipOf(req));
  res.json(fullEnvelope(id));
});

app.post('/api/envelopes/:id/save-as-template', auth, (req, res) => {
  const env = ownedEnvelope(req);
  const { id } = cloneEnvelope(env, req.user.id, { asTemplate: true, title: req.body?.title || env.title });
  db.prepare("UPDATE recipients SET role_name = CASE WHEN role_name = '' THEN 'Signer ' || order_index ELSE role_name END WHERE envelope_id = ?").run(id);
  if (!req.body?.keepPeople) db.prepare("UPDATE recipients SET name = '', email = '' WHERE envelope_id = ?").run(id);
  res.json(fullEnvelope(id));
});

// ---------------------------------------------------------------- templates + PowerForms + Bulk Send
function instantiate(tpl, ownerId, req, people, { title, entityId } = {}) {
  const { id, map } = cloneEnvelope(tpl, ownerId, { title: title || tpl.title });
  const owner = db.prepare('SELECT * FROM users WHERE id = ?').get(ownerId);
  const s = JSON.parse(owner?.settings || '{}');
  if (s.default_expiry_days) db.prepare('UPDATE envelopes SET expires_at = ? WHERE id = ?').run(new Date(Date.now() + s.default_expiry_days * 864e5).toISOString(), id);
  if (entityId) db.prepare('UPDATE envelopes SET entity_id = ? WHERE id = ?').run(entityId, id);
  for (const p of people || []) {
    const rid = map[p.id];
    if (!rid) continue;
    db.prepare("UPDATE recipients SET name = COALESCE(NULLIF(?, ''), name), email = COALESCE(NULLIF(?, ''), email) WHERE id = ?").run(p.name || '', p.email || '', rid);
  }
  logEvent(id, 'created', req?.user?.name || 'PowerForm', `Created from template "${tpl.title}"`, req ? ipOf(req) : null);
  return { id, map };
}

app.post('/api/templates/:id/use', auth, wrap(async (req, res) => {
  const tpl = ownedEnvelope(req);
  if (!tpl.is_template) throw new HttpError(400, 'Not a template');
  const { id } = instantiate(tpl, req.user.id, req, req.body?.recipients, { title: req.body?.title, entityId: req.body?.entity_id });
  if (req.body?.message) db.prepare('UPDATE envelopes SET message = ? WHERE id = ?').run(req.body.message, id);
  let extra = {};
  if (req.body?.send) extra = await sendEnvelope(db.prepare('SELECT * FROM envelopes WHERE id = ?').get(id), req, { actorName: req.user.name });
  res.json({ ...fullEnvelope(id, { withTokens: true }), ...extra });
}));

app.post('/api/templates/:id/powerform', auth, (req, res) => {
  const tpl = ownedEnvelope(req);
  if (!tpl.is_template) throw new HttpError(400, 'Not a template');
  const slug = req.body?.enabled === false ? null : (tpl.powerform_slug || slugId());
  db.prepare('UPDATE envelopes SET powerform_slug = ?, updated_at = ? WHERE id = ?').run(slug, now(), tpl.id);
  res.json(fullEnvelope(tpl.id, { withTokens: true }));
});

// Public PowerForm endpoints (DocuSign PowerForms — self-service signing link!)
app.get('/api/forms/:slug', (req, res) => {
  const tpl = db.prepare('SELECT * FROM envelopes WHERE powerform_slug = ? AND is_template = 1').get(req.params.slug);
  if (!tpl) throw new HttpError(404, 'Signing form not found or disabled');
  const owner = db.prepare('SELECT name, company FROM users WHERE id = ?').get(tpl.owner_id);
  const roles = db.prepare('SELECT id, role, role_name, order_index FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(tpl.id);
  res.json({ id: tpl.id, title: tpl.title, description: tpl.template_description, category: tpl.category, page_count: tpl.page_count, firm: owner.company || owner.name, roles });
});

app.post('/api/forms/:slug/start', wrap(async (req, res) => {
  const tpl = db.prepare('SELECT * FROM envelopes WHERE powerform_slug = ? AND is_template = 1').get(req.params.slug);
  if (!tpl) throw new HttpError(404, 'Signing form not found');
  const people = req.body?.recipients || [];
  if (!people.length || !people[0].name?.trim() || !/^\S+@\S+\.\S+$/.test(people[0].email || '')) {
    throw new HttpError(400, 'Please enter a valid name and email address');
  }
  const { id } = instantiate(tpl, tpl.owner_id, req, people, { title: `${tpl.title} — ${people[0].name.trim()}` });
  await sendEnvelope(db.prepare('SELECT * FROM envelopes WHERE id = ?').get(id), req, { actorName: `${people[0].name} (PowerForm)` });
  const first = db.prepare('SELECT token FROM recipients WHERE envelope_id = ? ORDER BY order_index LIMIT 1').get(id);
  res.json({ id, signUrl: `/sign/${first.token}` });
}));

// Fixed Bulk Send: validates EVERY row BEFORE creating any draft so invalid rows NEVER leave orphaned drafts
app.post('/api/templates/:id/bulk', auth, wrap(async (req, res) => {
  const tpl = ownedEnvelope(req);
  if (!tpl.is_template) throw new HttpError(400, 'Not a template');
  const rows = req.body?.rows || [];
  if (!rows.length) throw new HttpError(400, 'No rows to send');
  if (rows.length > 500) throw new HttpError(400, 'Bulk send is limited to 500 rows');

  const tplRecipients = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(tpl.id);
  const tplFields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(tpl.id);
  if (!tplRecipients.some((r) => ACTION_ROLES.includes(r.role))) {
    throw new HttpError(400, 'Template has no signer, approver, or viewer roles configured');
  }

  const results = [];
  for (const [i, row] of rows.entries()) {
    const incoming = Array.isArray(row?.recipients) ? row.recipients : [];
    const byId = new Map(incoming.map((p) => [p.id, p]));
    const errors = [];

    if (!incoming.length) {
      errors.push('Row has no recipients');
    } else {
      for (const tr of tplRecipients) {
        const supplied = byId.get(tr.id) || incoming[tplRecipients.indexOf(tr)];
        const finalName = String(supplied?.name || tr.name || '').trim();
        const finalEmail = String(supplied?.email || tr.email || '').trim();
        if (!finalName || !/^\S+@\S+\.\S+$/.test(finalEmail)) {
          errors.push(`Recipient "${tr.role_name || tr.role}" requires a valid name and email`);
        }
        if (tpl.signing_mode !== 'whole' && tr.role === 'signer' && !tplFields.some((f) => f.recipient_id === tr.id)) {
          errors.push(`Template role "${tr.role_name || tr.role}" has no fields placed`);
        }
      }
    }

    if (errors.length) {
      results.push({ row: i + 1, ok: false, error: errors.join('; ') });
      continue;
    }

    // Validated cleanly — instantiate & dispatch (cleaning up if send unexpectedly fails)
    let createdId = null;
    try {
      const normalizedPeople = tplRecipients.map((tr, idx) => {
        const supplied = byId.get(tr.id) || incoming[idx] || {};
        return { id: tr.id, name: String(supplied.name || tr.name || '').trim(), email: String(supplied.email || tr.email || '').trim() };
      });
      const { id } = instantiate(tpl, req.user.id, req, normalizedPeople, {
        title: row.title || `${tpl.title} — ${normalizedPeople[0]?.name || i + 1}`,
      });
      createdId = id;
      await sendEnvelope(db.prepare('SELECT * FROM envelopes WHERE id = ?').get(id), req, { actorName: req.user.name });
      results.push({ row: i + 1, ok: true, id, title: row.title || `${tpl.title} — ${normalizedPeople[0]?.name || i + 1}` });
    } catch (e) {
      if (createdId) {
        const envRow = db.prepare('SELECT file_path FROM envelopes WHERE id = ?').get(createdId);
        if (envRow?.file_path && fs.existsSync(envRow.file_path)) {
          try { fs.unlinkSync(envRow.file_path); } catch {}
        }
        db.prepare('DELETE FROM envelopes WHERE id = ?').run(createdId);
      }
      results.push({ row: i + 1, ok: false, error: e.message });
    }
  }
  res.json({ results, sent: results.filter((r) => r.ok).length, failed: results.filter((r) => !r.ok).length });
}));

// ---------------------------------------------------------------- contacts
// All 9 pre-existing Pink Accounting & Tax Solutions FuseSign email templates
function ensureDefaultBundleTemplates(ownerId) {
  const n = db.prepare('SELECT count(*) n FROM bundle_templates WHERE owner_id = ?').get(ownerId).n;
  if (n > 0) return;
  const ts = now();
  const seeds = [
    ['Approval process - English', 'Documents Ready for Approval & Signature', 'Please review the attached accounting documents and provide your approval and electronic signature so we can proceed.', '#Approval', 'General'],
    ['ASIC Agent Nomination', 'ASIC Registered Agent Nomination — Signature Required', 'Please review and sign the ASIC Registered Agent Nomination form so Pink Accounting & Tax Solutions can manage your corporate compliance.', '#ASIC', 'ASIC / Corporate'],
    ['ASIC Annual Documents', 'ASIC Annual Company Statement & Solvency Resolution', 'Your annual ASIC review documents and Directors Solvency Resolution are ready for review and signing prior to the ASIC due date.', '#ASIC, #Annual', 'ASIC / Corporate'],
    ['ATO Notice of Assessment', 'ATO Notice of Assessment — For Your Review', 'Please find your ATO Notice of Assessment ready for your review and acknowledgement.', '#ATO, #TaxReturn', 'ATO / IRS Declaration'],
    ['Company Setup Document Pack', 'New Company Registration Documents — Ready to Sign', 'Please review and sign your company incorporation consents, register, and engagement documents so we can finalise registration.', '#CompanySetup', 'ASIC / Corporate'],
    ['Confidential Documents', 'Confidential Documents — Secure Access Required', 'Confidential accounting documents have been shared with you for secure review and electronic signature.', '#Confidential', 'General'],
    ['Employment Contract', 'Employment Agreement — Ready for Signature', 'Please review and electronically sign the attached Employment Contract at your earliest convenience.', '#HR', 'General'],
    ['Letter of Engagement', 'Pink Accounting & Tax Solutions — Letter of Engagement', 'Welcome to Pink Accounting & Tax Solutions. Please review and sign our Terms of Engagement so we can commence work on your affairs.', '#Engagement', 'Engagement Letter'],
    ['Quarterly BAS', 'Quarterly BAS Lodgement Authority — Ready to Sign', 'Your Business Activity Statement is prepared and ready for review and signing prior to the ATO lodgement due date.', '#Quarterly, #BAS', 'BAS / IAS'],
  ];
  for (const [name, subject, body, tags, category] of seeds) {
    db.prepare('INSERT INTO bundle_templates (id, owner_id, name, subject, body, tags, category, created_at) VALUES (?,?,?,?,?,?,?,?)')
      .run(nid(), ownerId, name, subject, body, tags, category, ts);
  }
}
app.get('/api/bundle-templates', auth, (req, res) => {
  ensureDefaultBundleTemplates(req.user.id);
  res.json(db.prepare('SELECT * FROM bundle_templates WHERE owner_id = ? ORDER BY name COLLATE NOCASE').all(req.user.id));
});
app.post('/api/bundle-templates', auth, (req, res) => {
  const { name, subject = '', body = '', tags = '', category = 'General' } = req.body || {};
  if (!name?.trim()) throw new HttpError(400, 'Template name is required');
  const id = nid();
  db.prepare('INSERT INTO bundle_templates (id, owner_id, name, subject, body, tags, category, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, req.user.id, name.trim(), subject, body, tags, category, now());
  res.json(db.prepare('SELECT * FROM bundle_templates WHERE id = ?').get(id));
});
app.put('/api/bundle-templates/:id', auth, (req, res) => {
  const row = db.prepare('SELECT * FROM bundle_templates WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
  if (!row) throw new HttpError(404, 'Not found');
  const b = req.body || {};
  db.prepare('UPDATE bundle_templates SET name = ?, subject = ?, body = ?, tags = ?, category = ? WHERE id = ?')
    .run(b.name ?? row.name, b.subject ?? row.subject, b.body ?? row.body, b.tags ?? row.tags, b.category ?? row.category, row.id);
  res.json(db.prepare('SELECT * FROM bundle_templates WHERE id = ?').get(row.id));
});
app.delete('/api/bundle-templates/:id', auth, (req, res) => {
  db.prepare('DELETE FROM bundle_templates WHERE id = ? AND owner_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// Bundle Tags Manager (FuseSign /settings/bundle_tags)
function ensureDefaultTags(ownerId) {
  const n = db.prepare('SELECT count(*) n FROM bundle_tags WHERE owner_id = ?').get(ownerId).n;
  if (n > 0) return;
  const ts = now();
  for (const tag of ['#FY26', '#Quarterly', '#BAS', '#TaxReturn', '#Confidential', '#Urgent']) {
    db.prepare('INSERT INTO bundle_tags (id, owner_id, name, created_at) VALUES (?,?,?,?)').run(nid(), ownerId, tag, ts);
  }
}
app.get('/api/tags', auth, (req, res) => {
  ensureDefaultTags(req.user.id);
  res.json(db.prepare('SELECT * FROM bundle_tags WHERE owner_id = ? ORDER BY name COLLATE NOCASE').all(req.user.id));
});
app.post('/api/tags', auth, (req, res) => {
  let name = String(req.body?.name || '').trim();
  if (!name) throw new HttpError(400, 'Tag name is required');
  if (!name.startsWith('#')) name = `#${name}`;
  if (db.prepare('SELECT 1 FROM bundle_tags WHERE owner_id = ? AND lower(name) = lower(?)').get(req.user.id, name)) {
    throw new HttpError(409, 'Tag already exists');
  }
  const id = nid();
  db.prepare('INSERT INTO bundle_tags (id, owner_id, name, created_at) VALUES (?,?,?,?)').run(id, req.user.id, name, now());
  res.json(db.prepare('SELECT * FROM bundle_tags WHERE id = ?').get(id));
});
app.delete('/api/tags/:id', auth, (req, res) => {
  db.prepare('DELETE FROM bundle_tags WHERE id = ? AND owner_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// Team / Internal Staff Management (Partner/Admin role enforced server-side)
app.get('/api/team', auth, (req, res) => {
  res.json(db.prepare('SELECT id, name, email, company, job_title, firm_role, is_champion, mfa_enabled, mfa_method, created_at FROM users ORDER BY created_at').all().map((u) => ({ ...u, is_champion: u.is_champion !== 0, mfa_enabled: !!u.mfa_enabled })));
});
app.post('/api/team', auth, requireAdmin, wrap(async (req, res) => {
  const { name, email, job_title = 'Accountant', firm_role = 'accountant', is_champion = false, password } = req.body || {};
  if (!name?.trim() || !/^\S+@\S+\.\S+$/.test(email || '')) throw new HttpError(400, 'Name and valid email are required');
  if (db.prepare('SELECT 1 FROM users WHERE lower(email) = lower(?)').get(email)) throw new HttpError(409, 'A staff account with this email already exists');
  const tempPw = password && password.length >= 8 ? password : `Pinky${Math.random().toString(36).slice(2, 8)}!`;
  const id = nid();
  db.prepare('INSERT INTO users (id, name, email, password_hash, company, job_title, firm_role, is_champion, settings, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id, name.trim(), email.trim().toLowerCase(), await bcrypt.hash(tempPw, 10), req.user.company || 'Pink Accounting', job_title, firm_role, is_champion ? 1 : 0, req.user.settings || '{}', now());
  const mailResult = await sendMail({
    ownerId: req.user.id,
    to: email.trim(),
    subject: `You have been invited to Pink Accounting`,
    heading: `Welcome to the team, ${name.trim().split(/\s+/)[0]}`,
    body: `${req.user.name} has created your internal staff account for ${req.user.company || 'Pink Accounting'}. Use the credentials below to sign in and update your password from Settings.`,
    details: [
      { label: 'Work Email', value: email.trim().toLowerCase() },
      { label: 'Temporary Password', value: tempPw },
      { label: 'Role', value: job_title || firm_role },
    ],
    link: `${baseUrl(req)}/login`,
    cta: 'Sign In',
  });
  res.json({
    id,
    name: name.trim(),
    email: email.trim().toLowerCase(),
    tempPassword: tempPw,
    emailDelivered: !!mailResult?.delivered,
    emailError: mailResult?.error || null,
  });
}));
app.put('/api/team/:id', auth, requireAdmin, (req, res) => {
  const u = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!u) throw new HttpError(404, 'Staff member not found');
  const b = req.body || {};
  db.prepare('UPDATE users SET job_title = ?, firm_role = ?, is_champion = ? WHERE id = ?')
    .run(b.job_title ?? u.job_title, b.firm_role ?? u.firm_role, b.is_champion !== undefined ? (b.is_champion ? 1 : 0) : u.is_champion, u.id);
  res.json({ ok: true });
});
app.delete('/api/team/:id', auth, requireAdmin, (req, res) => {
  if (req.params.id === req.user.id) throw new HttpError(400, 'Cannot remove your own active account here');
  db.prepare('DELETE FROM users WHERE id = ?').run(req.params.id);
  res.json({ ok: true });
});

// SharePoint Integration (Pink Practice System -> Clients drive)
app.get('/api/integrations/sharepoint', auth, wrap(async (req, res) => {
  res.json(await getSharePointStatus(req.user.id));
}));

app.get('/api/integrations/sharepoint/folders', auth, wrap(async (req, res) => {
  const folders = await listSharePointFolders(req.user.id, String(req.query.path || ''));
  res.json(folders);
}));

// Xero & XPM Integration (Clients, Contacts, Preferred Names & Xero Files push-back)
app.get('/api/integrations/xero', auth, wrap(async (req, res) => {
  res.json(await getXeroStatus(req.user.id));
}));

app.post('/api/integrations/xero/sync', auth, wrap(async (req, res) => {
  const { tenantId, syncPreferredNames } = req.body || {};
  const r = await syncFromXeroAndXpm(req.user.id, { tenantId, syncPreferredNames });
  res.json({ ok: true, ...r });
}));

app.post('/api/contacts/sync-xero', auth, wrap(async (req, res) => {
  const { tenantId, syncPreferredNames } = req.body || {};
  const r = await syncFromXeroAndXpm(req.user.id, { tenantId, syncPreferredNames });
  res.json({ ok: true, added: r.contactsAdded, updated: r.contactsUpdated, ...r });
}));

app.post('/api/envelopes/:id/push-xero', auth, wrap(async (req, res) => {
  const env = ownedEnvelope(req);
  const { tenantId } = req.body || {};
  if (!tenantId) throw new HttpError(400, 'Select a Xero organisation');
  const s = JSON.parse(req.user.settings || '{}');
  const filePath = env.status === 'completed' && env.completed_path && fs.existsSync(env.completed_path) ? env.completed_path : env.file_path;
  const fileName = env.status === 'completed'
    ? formatSignedName(env.title, s.signed_filename_format)
    : `${env.title.replace(/[^\w\- ]+/g, '').trim() || 'document'}.pdf`;
  const r = await pushSignedPdfToXero({ tenantId, filePath, fileName });
  logEvent(env.id, 'xero_pushed', req.user.name, `Uploaded "${fileName}" to Xero Files`, ipOf(req));
  res.json({ ok: true, fileId: r.id, fileName: r.name || fileName });
}));

app.get('/api/contacts', auth, (req, res) => {
  const q = `%${req.query.q || ''}%`;
  const rows = db.prepare('SELECT c.*, ce.name AS entity_name FROM contacts c LEFT JOIN client_entities ce ON ce.id = c.entity_id WHERE c.owner_id = ? AND (c.name LIKE ? OR c.email LIKE ? OR c.company LIKE ? OR coalesce(ce.name,\'\') LIKE ?) ORDER BY c.name COLLATE NOCASE').all(req.user.id, q, q, q, q)
    .map((c) => ({ ...c, documents: db.prepare('SELECT count(DISTINCT r.envelope_id) n FROM recipients r JOIN envelopes e ON e.id = r.envelope_id WHERE e.owner_id = ? AND lower(r.email) = lower(?) AND e.is_template = 0').get(req.user.id, c.email).n }));
  res.json(rows);
});
app.get('/api/contacts/export.csv', auth, (req, res) => {
  const rows = db.prepare('SELECT c.name, c.preferred_name, c.email, c.phone, c.company, c.role_title, ce.name AS entity FROM contacts c LEFT JOIN client_entities ce ON ce.id = c.entity_id WHERE c.owner_id = ? ORDER BY c.name COLLATE NOCASE').all(req.user.id);
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = ['Name,Preferred Name,Email,Mobile,Company,Role,Client Entity', ...rows.map((r) => [r.name, r.preferred_name, r.email, r.phone, r.company, r.role_title, r.entity].map(esc).join(','))].join('\n');
  res.setHeader('Content-Disposition', 'attachment; filename="pinkysign-contacts.csv"');
  res.type('text/csv').send(csv);
});

app.post('/api/contacts/import', auth, (req, res) => {
  const list = Array.isArray(req.body?.contacts) ? req.body.contacts : [];
  if (!list.length) throw new HttpError(400, 'No contacts to import');
  let added = 0, skipped = 0;
  const ts = now();
  for (const c of list.slice(0, 1000)) {
    const name = String(c.name || '').trim();
    const email = String(c.email || '').trim();
    if (!name || !/^\S+@\S+\.\S+$/.test(email)) { skipped++; continue; }
    if (db.prepare('SELECT 1 FROM contacts WHERE owner_id = ? AND lower(email) = lower(?)').get(req.user.id, email)) { skipped++; continue; }
    db.prepare('INSERT INTO contacts (id, owner_id, name, preferred_name, email, company, role_title, phone, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
      .run(nid(), req.user.id, name, String(c.preferred_name || '').trim(), email, String(c.company || '').trim(), String(c.role_title || '').trim(), String(c.phone || '').trim(), ts);
    added++;
  }
  res.json({ added, skipped });
});

app.post('/api/contacts', auth, (req, res) => {
  const { name, email, company = '', phone = '', role_title = '', entity_id = null } = req.body || {};
  if (!name?.trim() || !/^\S+@\S+\.\S+$/.test(email || '')) throw new HttpError(400, 'Name and valid email required');
  if (db.prepare('SELECT 1 FROM contacts WHERE owner_id = ? AND lower(email) = lower(?)').get(req.user.id, email)) throw new HttpError(409, 'Contact already exists');
  const id = nid();
  db.prepare('INSERT INTO contacts (id, owner_id, entity_id, name, email, company, role_title, phone, created_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, req.user.id, entity_id || null, name.trim(), email.trim(), company, role_title, phone, now());
  res.json(db.prepare('SELECT * FROM contacts WHERE id = ?').get(id));
});
app.put('/api/contacts/:id', auth, (req, res) => {
  const c = db.prepare('SELECT * FROM contacts WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
  if (!c) throw new HttpError(404, 'Not found');
  const b = req.body || {};
  db.prepare('UPDATE contacts SET name = ?, email = ?, company = ?, role_title = ?, phone = ?, entity_id = ? WHERE id = ?')
    .run(b.name ?? c.name, b.email ?? c.email, b.company ?? c.company, b.role_title ?? c.role_title, b.phone ?? c.phone, b.entity_id !== undefined ? (b.entity_id || null) : c.entity_id, c.id);
  res.json(db.prepare('SELECT * FROM contacts WHERE id = ?').get(c.id));
});
app.delete('/api/contacts/:id', auth, (req, res) => {
  db.prepare('DELETE FROM contacts WHERE id = ? AND owner_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- api keys / outbox / verify
app.get('/api/keys', auth, (req, res) => res.json(db.prepare('SELECT id, name, prefix, created_at, last_used_at FROM api_keys WHERE owner_id = ? ORDER BY created_at DESC').all(req.user.id)));
app.post('/api/keys', auth, (req, res) => {
  const raw = `pic_live_${crypto.randomBytes(24).toString('hex')}`;
  const id = nid();
  db.prepare('INSERT INTO api_keys (id, owner_id, name, key_hash, prefix, created_at) VALUES (?,?,?,?,?,?)').run(id, req.user.id, (req.body?.name || 'API key').slice(0, 60), sha256(raw), raw.slice(0, 16), now());
  res.json({ id, key: raw });
});
app.delete('/api/keys/:id', auth, (req, res) => { db.prepare('DELETE FROM api_keys WHERE id = ? AND owner_id = ?').run(req.params.id, req.user.id); res.json({ ok: true }); });
app.get('/api/outbox', auth, (req, res) => res.json(db.prepare('SELECT * FROM outbox WHERE owner_id = ? ORDER BY id DESC LIMIT 100').all(req.user.id)));

app.post('/api/outbox/check-bounces', auth, wrap(async (req, res) => {
  res.json(await pollGraphBounces(req.user.id, logEvent));
}));

app.post('/api/outbox/:id/resend', auth, wrap(async (req, res) => {
  const row = db.prepare('SELECT * FROM outbox WHERE id = ? AND owner_id = ?').get(Number(req.params.id), req.user.id);
  if (!row) throw new HttpError(404, 'Outbox entry not found');
  const newEmail = String(req.body?.email || row.to_email).trim();
  if (!/^\S+@\S+\.\S+$/.test(newEmail)) throw new HttpError(400, 'Enter a valid email address');
  if (row.envelope_id && row.recipient_id) {
    const env = db.prepare('SELECT * FROM envelopes WHERE id = ? AND owner_id = ?').get(row.envelope_id, req.user.id);
    const rec = db.prepare('SELECT * FROM recipients WHERE id = ? AND envelope_id = ?').get(row.recipient_id, row.envelope_id);
    if (env && rec) {
      const tok = newEmail.toLowerCase() !== rec.email.toLowerCase() ? tokenId() : rec.token;
      db.prepare('UPDATE recipients SET email = ?, token = ? WHERE id = ?').run(newEmail, tok, rec.id);
      const r = await inviteRecipient(env, { ...rec, email: newEmail, token: tok }, req, { reminder: false });
      db.prepare("UPDATE outbox SET retry_count = retry_count + 1, status = CASE WHEN status IN ('bounced','failed') THEN 'superseded' ELSE status END, updated_at = ? WHERE id = ?").run(now(), row.id);
      logEvent(env.id, 'email_resent', req.user.name, `Resent signing email to ${newEmail}`, ipOf(req));
      return res.json({ ok: true, result: r });
    }
  }
  const r = await sendMail({ ownerId: req.user.id, envelopeId: row.envelope_id, to: newEmail, subject: row.subject, heading: row.subject, body: row.body, link: row.link });
  db.prepare("UPDATE outbox SET retry_count = retry_count + 1, status = 'superseded', updated_at = ? WHERE id = ?").run(now(), row.id);
  res.json({ ok: true, result: r });
}));

// Digital Signing Certificate Info & Public .cer Download
app.get('/api/signing-certificate', (_req, res) => res.json(getSigningCertificateInfo()));
app.get('/api/signing-certificate.cer', (_req, res) => {
  res.setHeader('Content-Disposition', 'attachment; filename="pink-accounting-signing-cert.cer"');
  res.type('application/x-x509-ca-cert').send(getPublicCertPem());
});

// Admin Backup & Restore (Partner/Admin only)
app.get('/api/admin/backups', auth, requireAdmin, (_req, res) => res.json({ backups: listBackups() }));
app.post('/api/admin/backups', auth, requireAdmin, (req, res) => {
  const snap = createBackupSnapshot({ saveToDisk: true, label: 'manual' });
  if (req.query.download === '1') {
    res.setHeader('Content-Disposition', `attachment; filename="${snap.filename}"`);
    return res.type('application/gzip').send(snap.buffer);
  }
  res.json({ filename: snap.filename, size_bytes: snap.sizeBytes, manifestSha256: snap.manifestSha256, counts: snap.counts, fileCount: snap.fileCount, created_at: snap.created_at });
});
app.get('/api/admin/backups/:filename', auth, requireAdmin, (req, res) => {
  const name = path.basename(req.params.filename);
  if (!name.endsWith('.pinkbackup.gz')) throw new HttpError(400, 'Invalid backup filename');
  const fp = path.join(BACKUP_DIR, name);
  if (!fs.existsSync(fp)) throw new HttpError(404, 'Backup not found');
  res.download(fp, name, SENDOPTS);
});
app.post('/api/admin/restore', auth, requireAdmin, upload.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'Upload a .pinkbackup.gz archive');
  const dryRun = req.body?.dry_run === '1' || req.query.dry_run === '1';
  const result = restoreBackupSnapshot(req.file.buffer, { dryRun });
  res.json(result);
});
app.post('/api/admin/sweep', auth, requireAdmin, wrap(async (req, res) => {
  const summary = await sweep({ checkBounces: req.body?.check_bounces !== false });
  res.json({ ok: true, ...summary });
}));

app.post('/api/verify', upload.single('file'), (req, res) => {
  if (!req.file) throw new HttpError(400, 'Upload a PDF to verify');
  const h = sha256(req.file.buffer);
  const embedded = verifyEmbeddedPdfSignature(req.file.buffer);
  const e = db.prepare('SELECT * FROM envelopes WHERE completed_hash = ? OR doc_hash = ?').get(h, h);
  if (!e) {
    return res.json({
      match: false,
      hash: h,
      embeddedSignature: embedded,
      independentlyVerified: embedded.present && embedded.valid,
    });
  }
  const owner = db.prepare('SELECT name, company FROM users WHERE id = ?').get(e.owner_id);
  const auditChain = verifyAuditChain(e.id);
  res.json({
    match: e.completed_hash === h ? 'signed' : 'original',
    hash: h,
    id: e.id,
    title: e.title,
    status: e.status,
    sent_at: e.sent_at,
    completed_at: e.completed_at,
    sender: owner?.name,
    company: owner?.company,
    embeddedSignature: embedded,
    independentlyVerified: embedded.present && embedded.valid,
    auditChain,
    signers: db.prepare("SELECT name, role, status, signed_at FROM recipients WHERE envelope_id = ? AND role != 'cc' ORDER BY order_index").all(e.id),
  });
});

// ---------------------------------------------------------------- public signing (with Access Code + 2FA OTP + Reassign + Attachments)
function recipientByToken(req, { skipAuth = false } = {}) {
  const r = db.prepare('SELECT * FROM recipients WHERE token = ?').get(req.params.token);
  if (!r) throw new HttpError(404, 'This signing link is invalid or has been replaced');
  const env = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(r.envelope_id);
  if (!skipAuth) {
    if (r.auth_method === 'otp_email') {
      const otpJwt = req.headers['x-otp-token'] || req.query.otp || '';
      let ok = false;
      try { const p = jwt.verify(String(otpJwt), JWT_SECRET); ok = p.rid === r.id; } catch {}
      if (!ok) { const err = new HttpError(403, '2FA verification required'); err.code = 'OTP_REQUIRED'; throw err; }
    } else if (r.access_code && (req.headers['x-access-code'] || req.query.code || '') !== r.access_code) {
      const err = new HttpError(403, 'Access code required'); err.code = 'ACCESS_CODE'; throw err;
    }
  }
  return { r, env };
}

app.post('/api/sign/:token/otp/send', (req, res) => {
  const { r, env } = recipientByToken(req, { skipAuth: true });
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const exp = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  db.prepare('UPDATE recipients SET otp_code = ?, otp_expires_at = ? WHERE id = ?').run(code, exp, r.id);
  sendMail({
    ownerId: env.owner_id, envelopeId: env.id, to: r.email,
    subject: `Your verification code: ${code}`,
    heading: `Verification code: ${code}`,
    body: `Enter this 6-digit security code to unlock "${env.title}".\n\nCode: ${code}\nExpires in 10 minutes.`,
  });
  logEvent(env.id, 'otp_sent', r.name, `2FA verification code sent to ${r.email}`, ipOf(req));
  res.json({ ok: true, maskedEmail: r.email.replace(/(.{2}).*(@.*)/, '$1***$2') });
});

app.post('/api/sign/:token/otp/verify', (req, res) => {
  const { r, env } = recipientByToken(req, { skipAuth: true });
  const submitted = String(req.body?.code || '').trim();
  if (!r.otp_code || !r.otp_expires_at || new Date(r.otp_expires_at) < new Date() || submitted !== r.otp_code) {
    throw new HttpError(400, 'Invalid or expired verification code');
  }
  db.prepare('UPDATE recipients SET otp_code = NULL, otp_expires_at = NULL WHERE id = ?').run(r.id);
  const otpToken = jwt.sign({ rid: r.id }, JWT_SECRET, { expiresIn: '6h' });
  logEvent(env.id, 'otp_verified', r.name, `2FA identity verified for ${r.email}`, ipOf(req));
  res.json({ otpToken });
});

app.get('/api/sign/:token', (req, res) => {
  let ctx;
  try { ctx = recipientByToken(req); } catch (e) {
    if (e.code === 'ACCESS_CODE' || e.code === 'OTP_REQUIRED') {
      const r = db.prepare('SELECT envelope_id, email FROM recipients WHERE token = ?').get(req.params.token);
      const env = db.prepare('SELECT title, owner_id FROM envelopes WHERE id = ?').get(r.envelope_id);
      const owner = db.prepare('SELECT name, company FROM users WHERE id = ?').get(env.owner_id);
      return res.status(403).json({
        error: e.message,
        needsCode: e.code === 'ACCESS_CODE',
        needsOtp: e.code === 'OTP_REQUIRED',
        maskedEmail: r.email.replace(/(.{2}).*(@.*)/, '$1***$2'),
        title: env.title,
        sender: owner.company || owner.name,
      });
    }
    throw e;
  }
  const { r, env } = ctx;
  const owner = db.prepare('SELECT name, email, company, settings FROM users WHERE id = ?').get(env.owner_id);
  const ownerSettings = JSON.parse(owner?.settings || '{}');
  const allDocuments = db.prepare('SELECT id, title, original_name, page_count, start_page, action_type, order_index, rejected_reason FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const access = recipientDocAccess(r, allDocuments);
  const documents = access.allowedDocs;
  const recipients = db.prepare('SELECT id, name, email, role, status, color, order_index, signed_at FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const signedIds = new Set(recipients.filter((x) => x.status === 'signed').map((x) => x.id));
  const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(env.id)
    .filter((f) => !access.restricted || access.pageMap.has(f.page))
    .map((f) => ({
      ...f,
      page: access.restricted ? access.pageMap.get(f.page) : f.page,
      required: !!f.required,
      mine: f.recipient_id === r.id,
      value: f.recipient_id === r.id || signedIds.has(f.recipient_id) ? f.value : null,
    }));
  const attachments = db.prepare('SELECT id, field_id, label, original_name, size_bytes, created_at FROM attachments WHERE envelope_id = ? AND recipient_id = ?').all(env.id, r.id);
  const expired = env.expires_at && new Date(env.expires_at) < new Date();
  const visiblePageCount = access.restricted ? access.allowedPages.length : env.page_count;
  res.json({
    envelope: { id: env.id, title: env.title, category: env.category, message: env.message, status: env.status, page_count: visiblePageCount, signing_order: env.signing_order, signing_mode: env.signing_mode || 'placeholders', rejection_mode: env.rejection_mode || 'entire_bundle', sig_modes: env.sig_modes || 'type,draw,upload', due_at: env.due_at, allow_reassign: env.allow_reassign !== 0, expires_at: env.expires_at, void_reason: env.void_reason, completed_at: env.completed_at, restricted_view: access.restricted },
    recipient: { id: r.id, name: r.name, email: r.email, role: r.role, status: r.status, color: r.color, signed_at: r.signed_at },
    canAct: ['sent', 'viewed'].includes(r.status) && ['sent', 'in_progress'].includes(env.status) && !expired,
    branding: { logo: ownerSettings.brand_logo || '', bannerColor: ownerSettings.brand_banner_color || '', buttonColor: ownerSettings.brand_button_color || '', helpText: ownerSettings.help_text || '', helpEmail: ownerSettings.help_email || 'admin@pinktax.com.au' },
    owner: { name: owner.name, email: owner.email, company: owner.company }, documents, recipients, fields, attachments,
  });
});

app.get('/api/sign/:token/file', wrap(async (req, res) => {
  const { r, env } = recipientByToken(req);
  const allDocs = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const access = recipientDocAccess(r, allDocs);
  if (access.restricted) {
    if (!access.allowedPages.length) throw new HttpError(403, 'You do not have access to any documents in this bundle');
    const filteredBuf = await extractPagesPdf(env.file_path, access.allowedPages);
    return res.type('application/pdf').send(filteredBuf);
  }
  res.type('application/pdf').sendFile(env.file_path, SENDOPTS);
}));

app.get('/api/sign/:token/original', wrap(async (req, res) => {
  const { r, env } = recipientByToken(req);
  const allDocs = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const access = recipientDocAccess(r, allDocs);
  const fname = `${env.title.replace(/[^\w\- ]+/g, '').trim() || 'document'}.pdf`;
  if (access.restricted) {
    if (!access.allowedPages.length) throw new HttpError(403, 'You do not have access to any documents in this bundle');
    const filteredBuf = await extractPagesPdf(env.file_path, access.allowedPages);
    res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
    return res.type('application/pdf').send(filteredBuf);
  }
  res.download(env.file_path, fname, SENDOPTS);
}));

app.get('/api/sign/:token/download', wrap(async (req, res) => {
  const { r, env } = recipientByToken(req);
  if (env.status !== 'completed' || !env.completed_path) throw new HttpError(400, 'The bundle is not complete yet');
  const allDocs = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const access = recipientDocAccess(r, allDocs);
  logEvent(env.id, 'downloaded', r.name, `Signed bundle downloaded by ${r.email}`, ipOf(req));
  const fname = `${env.title.replace(/[^\w\- ]+/g, '').trim() || 'document'} (signed).pdf`;
  if (access.restricted) {
    // Build a recipient-scoped signed PDF containing ONLY their permitted documents + certificate
    const tmpFiltered = path.join(OUTPUT_DIR, `.tmp_${env.id}_${r.id}.pdf`);
    try {
      const filteredSrc = await extractPagesPdf(env.file_path, access.allowedPages);
      fs.writeFileSync(tmpFiltered, filteredSrc);
      const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(env.id)
        .filter((f) => access.pageMap.has(f.page))
        .map((f) => ({ ...f, page: access.pageMap.get(f.page) }));
      const owner = db.prepare('SELECT name, email, company FROM users WHERE id = ?').get(env.owner_id);
      const recipients = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(env.id);
      const events = db.prepare('SELECT * FROM events WHERE envelope_id = ? ORDER BY id').all(env.id);
      const buf = await buildFinalPdf({
        filePath: tmpFiltered,
        fields,
        certificate: { envelope: { ...env, page_count: access.allowedPages.length }, documents: access.allowedDocs, recipients, events, docHash: env.doc_hash, ownerName: owner.name, ownerEmail: owner.email, firmName: owner.company },
      });
      res.setHeader('Content-Disposition', `attachment; filename="${fname}"`);
      return res.type('application/pdf').send(buf);
    } finally {
      if (fs.existsSync(tmpFiltered)) fs.unlinkSync(tmpFiltered);
    }
  }
  res.download(env.completed_path, fname, SENDOPTS);
}));

app.get('/api/sign/:token/certificate', wrap(async (req, res) => {
  const { env } = recipientByToken(req);
  const owner = db.prepare('SELECT name, email, company FROM users WHERE id = ?').get(env.owner_id);
  const documents = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const recipients = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(env.id);
  const events = db.prepare('SELECT * FROM events WHERE envelope_id = ? ORDER BY id').all(env.id);
  const attachments = db.prepare('SELECT * FROM attachments WHERE envelope_id = ?').all(env.id);
  const buf = await buildAuditReportPdf({
    envelope: env, documents, recipients, fields, events, attachments,
    docHash: env.doc_hash, ownerName: owner.name, ownerEmail: owner.email, firmName: owner.company,
  });
  res.setHeader('Content-Disposition', `attachment; filename="${(env.title.replace(/[^\w\- ]+/g, '').trim() || 'document')} - Certificate of Completion.pdf"`);
  res.type('application/pdf').send(buf);
}));

app.post('/api/sign/:token/view', (req, res) => {
  const { r, env } = recipientByToken(req);
  if (r.status === 'sent') {
    db.prepare("UPDATE recipients SET status = 'viewed', viewed_at = ? WHERE id = ?").run(now(), r.id);
    logEvent(env.id, 'viewed', r.name, `Viewed by ${r.name} <${r.email}> via ${formatUserAgent(req.headers['user-agent'])}`, ipOf(req));
  }
  res.json({ ok: true });
});

app.post('/api/sign/:token/attachments', upload.single('file'), (req, res) => {
  const { r, env } = recipientByToken(req);
  if (!req.file) throw new HttpError(400, 'Choose a file to attach');
  const aid = nid();
  const safeExt = path.extname(req.file.originalname || '').slice(0, 10);
  const fp = path.join(ATTACH_DIR, `${env.id}_${aid}${safeExt}`);
  fs.writeFileSync(fp, req.file.buffer);
  db.prepare('INSERT INTO attachments (id, envelope_id, recipient_id, field_id, label, original_name, mime_type, file_path, size_bytes, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(aid, env.id, r.id, req.body.field_id || null, req.body.label || 'Supporting document', req.file.originalname, req.file.mimetype || 'application/octet-stream', fp, req.file.size, now());
  logEvent(env.id, 'attachment_uploaded', r.name, `${r.name} uploaded attachment "${req.file.originalname}"`, ipOf(req));
  res.json({ id: aid, original_name: req.file.originalname, size_bytes: req.file.size, field_id: req.body.field_id || null });
});

// DocuSign "Assign to Someone Else" / Reassign signer
app.post('/api/sign/:token/reassign', (req, res) => {
  const { r, env } = recipientByToken(req);
  if (env.allow_reassign === 0) throw new HttpError(400, 'Reassignment is disabled on this bundle');
  if (!['sent', 'viewed'].includes(r.status) || !['sent', 'in_progress'].includes(env.status)) throw new HttpError(400, 'Cannot reassign at this stage');
  const { name, email, reason = '' } = req.body || {};
  if (!name?.trim() || !/^\S+@\S+\.\S+$/.test(email || '')) throw new HttpError(400, 'Enter the new signer’s full name and valid email');
  const newTok = tokenId();
  const prev = `${r.name} <${r.email}>`;
  db.prepare("UPDATE recipients SET name = ?, email = ?, token = ?, status = 'sent', sent_at = ?, viewed_at = NULL WHERE id = ?")
    .run(name.trim(), email.trim(), newTok, now(), r.id);
  logEvent(env.id, 'reassigned', r.name, `Reassigned from ${prev} to ${name.trim()} <${email.trim()}>${reason ? `: ${reason}` : ''}`, ipOf(req));
  inviteRecipient(env, { ...r, name: name.trim(), email: email.trim(), token: newTok }, req);
  notifyOwner(env, `Reassigned: "${env.title}"`, 'Signer reassigned', `${prev} delegated signing to ${name.trim()} (${email.trim()}).`, req);
  res.json({ ok: true });
});

app.post('/api/sign/:token/complete', wrap(async (req, res) => {
  const { r, env } = recipientByToken(req);
  if (!['sent', 'viewed'].includes(r.status)) throw new HttpError(400, r.status === 'signed' ? 'You have already completed this bundle' : 'It is not your turn to sign yet');
  if (!['sent', 'in_progress'].includes(env.status)) throw new HttpError(400, `This bundle is ${env.status}`);
  if (env.expires_at && new Date(env.expires_at) < new Date()) throw new HttpError(400, 'This signing request has expired');
  if (!req.body?.consent) throw new HttpError(400, 'You must agree to use electronic records and signatures');
  const values = req.body?.values || {};
  const allDocs = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
  const access = recipientDocAccess(r, allDocs);
  const mine = db.prepare('SELECT * FROM fields WHERE envelope_id = ? AND recipient_id = ?').all(env.id, r.id)
    .filter((f) => !access.restricted || access.pageMap.has(f.page));
  if (env.signing_mode === 'whole' && r.role === 'signer' && !req.body?.signature && !mine.some((f) => f.type === 'signature' && values[f.id])) {
    throw new HttpError(400, 'Please adopt your signature to sign this document bundle');
  }
  for (const f of mine) {
    const v = values[f.id];
    if (f.type === 'attachment') {
      const hasAtt = db.prepare('SELECT 1 FROM attachments WHERE envelope_id = ? AND field_id = ?').get(env.id, f.id);
      if (f.required && !hasAtt) throw new HttpError(400, `Please upload the required attachment${f.label ? ` "${f.label}"` : ''}`);
      continue;
    }
    const empty = v == null || v === '';
    if (f.required && empty && f.type !== 'checkbox') throw new HttpError(400, `Please complete the required ${f.label || f.type} field`);
    if (f.required && f.type === 'checkbox' && v !== 'true') throw new HttpError(400, `Please tick the required checkbox${f.label ? ` "${f.label}"` : ''}`);
    if ((f.type === 'signature' || f.type === 'initials') && v && !/^data:image\/(png|jpeg);base64,/.test(v)) throw new HttpError(400, 'Invalid signature image');
  }
  const ts = now();
  const ip = ipOf(req);
  const sig = mine.find((f) => f.type === 'signature' && values[f.id])?.id;
  tx(() => {
    for (const f of mine) {
      if (f.type === 'attachment') continue;
      db.prepare('UPDATE fields SET value = ? WHERE id = ?').run(values[f.id] == null ? null : String(values[f.id]).slice(0, 400000), f.id);
    }
    db.prepare("UPDATE recipients SET status = 'signed', signed_at = ?, ip = ?, user_agent = ?, signature_data = ? WHERE id = ?")
      .run(ts, ip, formatUserAgent(req.headers['user-agent']), sig ? values[sig] : (req.body.signature || null), r.id);
    if (env.status === 'sent') db.prepare("UPDATE envelopes SET status = 'in_progress', updated_at = ? WHERE id = ?").run(ts, env.id);
    else db.prepare('UPDATE envelopes SET updated_at = ? WHERE id = ?').run(ts, env.id);
  });
  const verb = r.role === 'approver' ? 'approved' : r.role === 'viewer' ? 'acknowledged' : 'signed';
  logEvent(env.id, verb === 'signed' ? 'signed' : verb, r.name, `${r.name} <${r.email}> ${verb} the bundle (consented to electronic signature)`, ip);
  notifyOwner(env, `${r.name} ${verb} "${env.title}"`, `${r.name} ${verb}`, `${r.name} (${r.email}) ${verb} "${env.title}".`, req);

  const remaining = db.prepare("SELECT count(*) n FROM recipients WHERE envelope_id = ? AND role IN ('signer','approver','viewer') AND status != 'signed'").get(env.id).n;
  if (remaining === 0) await completeEnvelope(env.id, req);
  else activateNext(db.prepare('SELECT * FROM envelopes WHERE id = ?').get(env.id), req);
  res.json({ ok: true, completed: remaining === 0 });
}));

app.post('/api/sign/:token/reject-document', (req, res) => {
  const { r, env } = recipientByToken(req);
  if ((env.rejection_mode || 'entire_bundle') !== 'by_document') throw new HttpError(400, 'This bundle requires declining the entire pack');
  const { doc_id, reason = '' } = req.body || {};
  if (!doc_id || !reason.trim()) throw new HttpError(400, 'Select a document and give a reason');
  const doc = db.prepare('SELECT * FROM envelope_documents WHERE id = ? AND envelope_id = ?').get(doc_id, env.id);
  if (!doc) throw new HttpError(404, 'Document not found');
  db.prepare('UPDATE envelope_documents SET rejected_reason = ? WHERE id = ?').run(reason.trim(), doc.id);
  logEvent(env.id, 'document_rejected', r.name, `${r.name} rejected "${doc.title}": ${reason.trim()}`, ipOf(req));
  notifyOwner(env, `Document rejected in "${env.title}"`, `${r.name} flagged "${doc.title}"`, `${r.name} rejected "${doc.title}" in "${env.title}".\nReason: ${reason.trim()}`, req);
  res.json({ ok: true });
});

app.post('/api/sign/:token/decline', (req, res) => {
  const { r, env } = recipientByToken(req);
  if (!['sent', 'viewed'].includes(r.status) || !['sent', 'in_progress'].includes(env.status)) throw new HttpError(400, 'You cannot decline this bundle');
  const reason = (req.body?.reason || '').trim();
  if (!reason) throw new HttpError(400, 'Please give a reason for declining');
  const ts = now();
  db.prepare("UPDATE recipients SET status = 'declined', declined_reason = ?, signed_at = ?, ip = ? WHERE id = ?").run(reason, ts, ipOf(req), r.id);
  db.prepare("UPDATE envelopes SET status = 'declined', updated_at = ? WHERE id = ?").run(ts, env.id);
  logEvent(env.id, 'declined', r.name, `${r.name} <${r.email}> declined: ${reason}`, ipOf(req));
  notifyOwner(env, `Declined: "${env.title}"`, `${r.name} declined to sign`, `${r.name} (${r.email}) declined "${env.title}".\nReason: ${reason}`, req);
  res.json({ ok: true });
});

// ---------------------------------------------------------------- public REST API v1
const v1 = express.Router();
v1.use(apiKeyAuth);
v1.get('/envelopes', (req, res) => res.json(db.prepare('SELECT id, title, category, status, created_at, sent_at, completed_at FROM envelopes WHERE owner_id = ? AND is_template = 0 ORDER BY created_at DESC LIMIT 200').all(req.user.id)));
v1.get('/envelopes/:id', (req, res) => {
  const e = fullEnvelope(req.params.id);
  if (!e || e.owner_id !== req.user.id) throw new HttpError(404, 'Not found');
  const { fields, file_path, completed_path, ...rest } = e;
  res.json(rest);
});
v1.get('/envelopes/:id/document', (req, res) => {
  const e = db.prepare('SELECT * FROM envelopes WHERE id = ? AND owner_id = ?').get(req.params.id, req.user.id);
  if (!e) throw new HttpError(404, 'Not found');
  res.type('application/pdf').sendFile(e.completed_path && fs.existsSync(e.completed_path) ? e.completed_path : e.file_path, SENDOPTS);
});
v1.get('/templates', (req, res) => res.json(db.prepare('SELECT id, title, template_description, powerform_slug, created_at FROM envelopes WHERE owner_id = ? AND is_template = 1').all(req.user.id)
  .map((t) => ({ ...t, roles: db.prepare('SELECT id, role, role_name, order_index FROM recipients WHERE envelope_id = ?').all(t.id) }))));
v1.post('/templates/:id/send', wrap(async (req, res) => {
  const tpl = db.prepare('SELECT * FROM envelopes WHERE id = ? AND owner_id = ? AND is_template = 1').get(req.params.id, req.user.id);
  if (!tpl) throw new HttpError(404, 'Template not found');
  const { id } = instantiate(tpl, req.user.id, req, req.body?.recipients, { title: req.body?.title });
  await sendEnvelope(db.prepare('SELECT * FROM envelopes WHERE id = ?').get(id), req, { actorName: req.user.name });
  res.json({ id, status: 'sent' });
}));
app.use('/api/v1', v1);

app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));
app.use((err, _req, res, _next) => {
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  if (status >= 500) console.error(err);
  res.status(status).json({ error: status === 413 ? 'File is too large (max 25 MB)' : err.message || 'Server error' });
});

const dist = path.join(__dirname, '..', 'client', 'dist');
if (fs.existsSync(dist)) {
  app.use(express.static(dist));
  app.get('/{*splat}', (_req, res) => res.sendFile(path.join(dist, 'index.html'), SENDOPTS));
}

let lastAutoBackupDate = '';

async function sweep({ checkBounces = true } = {}) {
  const ts = now();
  const todayBris = brisbaneDateKey(new Date());
  let expiredCount = 0;
  let remindersSent = 0;

  // 1. Automatic Expiry (only affects active sent/in_progress bundles)
  for (const e of db.prepare("SELECT * FROM envelopes WHERE status IN ('sent','in_progress') AND expires_at IS NOT NULL AND expires_at < ?").all(ts)) {
    const upd = db.prepare("UPDATE envelopes SET status = 'expired', updated_at = ? WHERE id = ? AND status IN ('sent','in_progress')").run(ts, e.id);
    if (!upd.changes) continue;
    expiredCount++;
    logEvent(e.id, 'expired', 'system', 'Signing request expired automatically');
    notifyOwner(e, `Expired: "${e.title}"`, 'A bundle expired', `"${e.title}" expired before all recipients completed it.`);
  }

  // 2. Hardened Brisbane-Time Scheduled Reminders with idempotent reminder_log deduplication
  // Completed, declined, voided, expired, and archived bundles are strictly excluded.
  for (const e of db.prepare("SELECT * FROM envelopes WHERE status IN ('sent','in_progress') AND archived_at IS NULL AND is_template = 0").all()) {
    const lastTs = new Date(e.last_reminder_at || e.sent_at || e.created_at).getTime();
    const hoursSinceLast = (Date.now() - lastTs) / 36e5;
    let shouldRemind = false;
    let reason = 'Automatic reminder';
    let reasonKey = 'periodic';

    if (e.due_at) {
      const dueDate = new Date(e.due_at);
      const dueBris = brisbaneDateKey(dueDate);
      const diffHours = (dueDate.getTime() - Date.now()) / 36e5;
      const dayBeforeBris = brisbaneDateKey(new Date(dueDate.getTime() - 864e5));

      if (diffHours < 0 && e.overdue_mode === 'weekly' && hoursSinceLast >= 24 * 7) {
        shouldRemind = true; reason = 'Weekly overdue reminder'; reasonKey = 'overdue_weekly';
      } else if ((todayBris === dayBeforeBris || (diffHours > 0 && diffHours <= 24)) && e.reminder_mode === 'day_before' && hoursSinceLast >= 18) {
        shouldRemind = true; reason = 'Day-before-due reminder'; reasonKey = 'day_before';
      } else if ((todayBris === dueBris || (diffHours >= -12 && diffHours <= 4)) && e.reminder_mode === 'on_due' && hoursSinceLast >= 18) {
        shouldRemind = true; reason = 'Due-date reminder'; reasonKey = 'on_due';
      }
    }
    if (!shouldRemind && e.reminder_days > 0 && hoursSinceLast >= e.reminder_days * 24) {
      shouldRemind = true; reason = `Scheduled ${e.reminder_days}-day reminder`; reasonKey = `every_${e.reminder_days}d`;
    }
    if (!shouldRemind) continue;

    const list = db.prepare("SELECT * FROM recipients WHERE envelope_id = ? AND status IN ('sent','viewed')").all(e.id);
    const sentTo = [];
    for (const r of list) {
      const remKey = `${e.id}:${r.id}:${reasonKey}:${todayBris}`;
      const already = db.prepare('SELECT 1 FROM reminder_log WHERE reminder_key = ?').get(remKey);
      if (already) continue;
      db.prepare('INSERT INTO reminder_log (envelope_id, recipient_id, reminder_key, reason, sent_at) VALUES (?,?,?,?,?)')
        .run(e.id, r.id, remKey, reason, ts);
      await inviteRecipient(e, r, null, { reminder: true, idempotencyKey: `rem:${remKey}` });
      sentTo.push(r.email);
      remindersSent++;
    }
    if (sentTo.length) {
      db.prepare('UPDATE envelopes SET last_reminder_at = ? WHERE id = ?').run(ts, e.id);
      logEvent(e.id, 'reminder_sent', 'system', `${reason} sent to ${sentTo.join(', ')}`);
    }
  }

  // 3. Exchange Bounce/NDR Detection via Microsoft Graph
  let bounceResult = { checked: false, bouncesFound: 0 };
  if (checkBounces) {
    const primary = db.prepare('SELECT id FROM users ORDER BY created_at ASC LIMIT 1').get();
    if (primary) bounceResult = await pollGraphBounces(primary.id, logEvent);
  }

  // 4. Daily Automated Backup Snapshot (Brisbane date boundary)
  if (lastAutoBackupDate !== todayBris && db.prepare('SELECT count(*) n FROM users').get().n > 0) {
    try {
      createBackupSnapshot({ saveToDisk: true, label: `daily-${todayBris}` });
      lastAutoBackupDate = todayBris;
    } catch (err) {
      console.error('[backup:daily] failed:', err.message);
    }
  }

  return { brisbaneDate: todayBris, expiredCount, remindersSent, bounces: bounceResult };
}
setInterval(() => { sweep().catch((e) => console.error('[sweep]', e.message)); }, 10 * 60 * 1000);
setTimeout(() => { sweep().catch((e) => console.error('[sweep]', e.message)); }, 5000);

// Auto-bootstrap Emmanuel's production admin account + Xero sync on fresh cloud deploy
async function bootstrapIfEmpty() {
  const count = db.prepare('SELECT count(*) n FROM users').get().n;
  if (count > 0) return;
  const adminEmail = (process.env.ADMIN_EMAIL || 'emmanuel@pinktax.com.au').trim().toLowerCase();
  const adminName = (process.env.ADMIN_NAME || 'Emmanuel Oyebimpe').trim();
  const adminCompany = (process.env.ADMIN_COMPANY || 'Pink Accounting & Tax Solutions Pty Ltd').trim();
  const adminPw = process.env.ADMIN_PASSWORD || 'PinkTax2026!';
  const uid = nid();
  const defaults = {
    notify_owner: true,
    default_due_days: 7,
    default_expiry_days: 30,
    default_signing_mode: 'placeholders',
    default_reminder_mode: 'day_before',
    default_overdue_mode: 'weekly',
    auto_initials: 'bottom_left',
    signed_filename_format: 'suffix_parens',
    attach_signed_pdf: true,
    central_finalisation_email: 'admin@pinktax.com.au',
    enforce_2fa: true,
    firm_stamp: 'APPROVED - PINK ACCOUNTING',
    mail_provider: 'graph',
    graph_sender: 'admin@pinktax.com.au',
    brand_banner_color: '#ffffff',
    brand_button_color: '#a342a0',
    email_greeting: 'Hi {First Name},',
    help_email: 'admin@pinktax.com.au',
    help_text: '',
    theme: 'dark',
  };
  db.prepare(`INSERT INTO users (id, name, email, password_hash, company, job_title, firm_role, is_champion, settings, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(
    uid, adminName, adminEmail, await bcrypt.hash(adminPw, 10), adminCompany, 'Accountant', 'partner', 1, JSON.stringify(defaults), now()
  );
  ensureDefaultBundleTemplates(uid);
  ensureDefaultTags(uid);
  console.log(`[bootstrap] Initialised production workspace for ${adminName} <${adminEmail}>`);
  syncFromXeroAndXpm(uid)
    .then((r) => console.log(`[bootstrap] Synced ${r.entitiesAdded} clients & ${r.contactsAdded} contacts from ${r.source}`))
    .catch((e) => console.warn('[bootstrap] Initial Xero sync skipped:', e.message));
}

await bootstrapIfEmpty().catch((e) => console.error('[bootstrap] error:', e));

app.listen(PORT, '0.0.0.0', () => console.log(`Pink Accounting E-Sign API running on http://0.0.0.0:${PORT}`));
