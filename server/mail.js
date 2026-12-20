import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { db, now } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Load .env key/values from server/.env or sibling pink-auto-recon/.env without logging secrets. */
export function loadLocalEnv() {
  const out = { ...process.env };
  const candidates = [
    path.resolve(__dirname, '../../pink-auto-recon/.env'),
    path.resolve(__dirname, '../.env'),
    path.resolve(__dirname, '.env'),
  ];
  for (const fp of candidates) {
    if (!fs.existsSync(fp)) continue;
    for (const line of fs.readFileSync(fp, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#') || !t.includes('=')) continue;
      const idx = t.indexOf('=');
      const k = t.slice(0, idx).trim();
      const v = t.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
      if (k && v && !out[k]) out[k] = v;
    }
  }
  return out;
}

const ENV = loadLocalEnv();
let cachedGraphToken = { token: null, exp: 0 };

export async function getGraphAccessToken(cfg) {
  if (cachedGraphToken.token && Date.now() < cachedGraphToken.exp - 60_000) return cachedGraphToken.token;
  const body = new URLSearchParams({
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
    scope: 'https://graph.microsoft.com/.default',
    grant_type: 'client_credentials',
  });
  const res = await fetch(`https://login.microsoftonline.com/${cfg.tenantId}/oauth2/v2.0/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body,
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(data.error_description || data.error || 'Microsoft Graph auth failed');
  cachedGraphToken = { token: data.access_token, exp: Date.now() + Number(data.expires_in || 3599) * 1000 };
  return data.access_token;
}
const getGraphToken = getGraphAccessToken;

export function getGraphConfig(ownerId) {
  const mbs = (ENV.MAILBOXES || 'admin@pinktax.com.au').split(',').map((s) => s.trim()).filter(Boolean);
  let sender = mbs.includes('admin@pinktax.com.au') ? 'admin@pinktax.com.au' : (ENV.REPORT_SENDER_MAILBOX || mbs[0] || 'admin@pinktax.com.au');
  let tenantId = ENV.GRAPH_TENANT_ID || '';
  let clientId = ENV.GRAPH_CLIENT_ID || '';
  let clientSecret = ENV.GRAPH_CLIENT_SECRET || '';
  let firm = 'Pink Accounting';
  let ownerName = '';
  let ownerTitle = '';
  let ownerEmail = 'admin@pinktax.com.au';
  let branding = {};
  if (ownerId) {
    const u = db.prepare('SELECT name, email, job_title, settings, company FROM users WHERE id = ?').get(ownerId);
    if (u) {
      const s = JSON.parse(u.settings || '{}');
      if (s.graph_sender) sender = s.graph_sender.trim();
      if (s.graph_tenant_id) tenantId = s.graph_tenant_id.trim();
      if (s.graph_client_id) clientId = s.graph_client_id.trim();
      if (s.graph_client_secret) clientSecret = s.graph_client_secret.trim();
      if (s.mail_provider === 'smtp') return null;
      firm = u.company || firm;
      ownerName = u.name || '';
      ownerTitle = u.job_title || '';
      ownerEmail = u.email || ownerEmail;
      branding = s;
    }
  }
  if (!tenantId || !clientId || !clientSecret) return null;
  return { tenantId, clientId, clientSecret, sender, firm, ownerName, ownerTitle, ownerEmail, branding };
}

function getSmtpConfig(ownerId) {
  if (process.env.SMTP_HOST) {
    return {
      host: process.env.SMTP_HOST,
      port: Number(process.env.SMTP_PORT || 587),
      secure: process.env.SMTP_SECURE === 'true',
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
      fromName: 'Pink Accounting',
      ownerName: '',
      ownerTitle: '',
      ownerEmail: process.env.SMTP_USER || 'admin@pinktax.com.au',
      branding: {},
    };
  }
  if (!ownerId) return null;
  const u = db.prepare('SELECT name, email, job_title, settings, company FROM users WHERE id = ?').get(ownerId);
  if (!u) return null;
  const s = JSON.parse(u.settings || '{}');
  if (!s.smtp_user || !s.smtp_pass) return null;
  return {
    host: s.smtp_host || 'smtp.gmail.com',
    port: Number(s.smtp_port || 465),
    secure: s.smtp_secure !== false && Number(s.smtp_port || 465) === 465,
    user: s.smtp_user.trim(),
    pass: s.smtp_pass.replace(/\s+/g, ''),
    fromName: s.smtp_from_name || u.company || 'Pink Accounting',
    ownerName: u.name || '',
    ownerTitle: u.job_title || '',
    ownerEmail: u.email || 'admin@pinktax.com.au',
    branding: s,
  };
}

function escHtml(v = '') {
  return String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function getLogoBuffer(branding = {}) {
  if (branding.brand_logo && branding.brand_logo.startsWith('data:image/')) {
    const m = branding.brand_logo.match(/^data:(image\/[a-z+]+);base64,(.+)$/i);
    if (m) return { contentType: m[1], buffer: Buffer.from(m[2], 'base64'), name: 'firm-logo.png' };
  }
  const candidates = [
    path.resolve(__dirname, '../client/public/pink-logo.png'),
    path.resolve(__dirname, '../client/dist/pink-logo.png'),
    path.resolve(__dirname, './assets/pink-logo.png'),
  ];
  for (const fp of candidates) {
    if (fs.existsSync(fp)) {
      return { contentType: 'image/png', buffer: fs.readFileSync(fp), name: 'pink-logo.png' };
    }
  }
  return null;
}

/**
 * Clean, thoughtful purple-themed editorial email template matching Pink Accounting's portal:
 * - Pure white 580px card on soft lavender-gray canvas (#f7f4f8)
 * - Crisp top purple brand bar (#a342a0 -> #ff63f9) + CID Pink Accounting logo
 * - Soft purple-tinted structured detail table + site-purple (#a342a0) CTA button
 * - Compact single closing line so Microsoft 365 Exchange's automatic Pink Accounting
 *   corporate signature sits cleanly underneath with ZERO double sign-off and ZERO Gmail clipping
 */
function buildHtml({ heading, body, details = [], link, cta, firm, senderName, branding = {}, hasCidLogo = false }) {
  const accent = branding.brand_button_color && branding.brand_button_color !== '#e91e63' ? branding.brand_button_color : '#a342a0';
  const signoffName = senderName || firm || 'Pink Accounting';

  const detailRows = (details || [])
    .filter((d) => d && d.label && d.value)
    .map(
      (d) => `<tr>
        <td style="padding:7px 14px 7px 0;font-size:13px;color:#6b5b73;white-space:nowrap;vertical-align:top">${escHtml(d.label)}</td>
        <td style="padding:7px 0;font-size:13px;color:#18121e;font-weight:600;vertical-align:top">${escHtml(d.value)}</td>
      </tr>`
    )
    .join('');

  const bodyParagraphs = String(body || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;font-size:14.5px;line-height:1.68;color:#37323e;white-space:pre-line">${escHtml(p)}</p>`)
    .join('');

  return `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f7f4f8;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif;color:#18121e;-webkit-font-smoothing:antialiased">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f7f4f8;padding:28px 14px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background-color:#ffffff;border:1px solid #eadcf0;border-radius:12px;overflow:hidden">
          <!-- Purple Portal Accent Bar -->
          <tr>
            <td style="height:4px;background-color:${accent};background-image:linear-gradient(90deg,${accent} 0%,#c84ec5 55%,#ff63f9 100%);font-size:0;line-height:0">&nbsp;</td>
          </tr>

          <!-- Top Brand Header -->
          <tr>
            <td style="padding:24px 34px 18px;border-bottom:1px solid #f2ebf6">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle">
                    ${
                      hasCidLogo
                        ? `<img src="cid:pink-logo" alt="${escHtml(firm)}" height="32" style="display:block;height:32px;width:auto;border:0" />`
                        : `<div style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#18121e">${escHtml(firm)}</div>`
                    }
                  </td>
                  <td align="right" style="vertical-align:middle">
                    <span style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:#f5eaf8;color:#7e2c7c;font-size:11px;font-weight:600;letter-spacing:0.01em">Document Portal</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:28px 34px 26px">
              <h1 style="margin:0 0 16px;font-size:19.5px;font-weight:700;line-height:1.35;letter-spacing:-0.02em;color:#18121e">${escHtml(heading)}</h1>
              ${bodyParagraphs}

              ${
                detailRows
                  ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 22px;padding:12px 16px;background-color:#faf7fb;border:1px solid #eadcf0;border-radius:8px">
                      ${detailRows}
                    </table>`
                  : ''
              }

              ${
                link
                  ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 6px">
                      <tr>
                        <td style="border-radius:8px;background-color:${accent}">
                          <a href="${escHtml(link)}" style="display:inline-block;padding:12px 26px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">${escHtml(cta || 'Review & Sign')}</a>
                        </td>
                      </tr>
                    </table>`
                  : ''
              }

              <!-- Single clean closing line (Exchange appends official firm signature below) -->
              <p style="margin:24px 0 0;font-size:13.5px;line-height:1.6;color:#52495a">
                Kind regards,<br />
                <strong style="color:#18121e">${escHtml(signoffName)}</strong>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendViaGraph(cfg, { to, subject, htmlContent, attachments, logo, outboxId }) {
  const token = await getGraphToken(cfg);
  const message = {
    subject,
    body: { contentType: 'HTML', content: htmlContent },
    toRecipients: [{ emailAddress: { address: to } }],
    internetMessageHeaders: [
      { name: 'X-Pink-Portal', value: '1' },
      ...(outboxId ? [{ name: 'X-Pink-Outbox-Id', value: String(outboxId) }] : []),
    ],
  };
  const graphAttachments = [];
  if (logo) {
    graphAttachments.push({
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: logo.name,
      contentType: logo.contentType,
      contentBytes: logo.buffer.toString('base64'),
      isInline: true,
      contentId: 'pink-logo',
    });
  }
  if (attachments?.length) {
    for (const a of attachments) {
      if (a.path && fs.existsSync(a.path)) {
        graphAttachments.push({
          '@odata.type': '#microsoft.graph.fileAttachment',
          name: a.filename,
          contentType: 'application/pdf',
          contentBytes: fs.readFileSync(a.path).toString('base64'),
        });
      }
    }
  }
  if (graphAttachments.length) message.attachments = graphAttachments;

  const res = await fetch(`https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cfg.sender)}/sendMail`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message, saveToSentItems: true }),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Graph sendMail ${res.status}: ${errText.slice(0, 260)}`);
  }
  return { delivered: true, status: 'submitted', provider: 'graph', sender: cfg.sender };
}

export async function sendMail({ ownerId, envelopeId, recipientId, idempotencyKey, to, subject, heading, body, details, link, cta, attachments }) {
  // Idempotency guard: prevent duplicate sends during retries / double-clicks
  if (idempotencyKey) {
    const existing = db.prepare('SELECT id, status, delivered FROM outbox WHERE idempotency_key = ?').get(idempotencyKey);
    if (existing && ['submitted', 'delivered'].includes(existing.status)) {
      return { delivered: true, status: existing.status, duplicateSkipped: true, outboxId: existing.id };
    }
  }

  const ts = now();
  const info = db
    .prepare('INSERT INTO outbox (owner_id, envelope_id, recipient_id, idempotency_key, to_email, subject, body, link, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)')
    .run(ownerId || null, envelopeId || null, recipientId || null, idempotencyKey || null, to, subject, body, link || null, 'queued', ts, ts);
  const id = info.lastInsertRowid;

  const graphCfg = getGraphConfig(ownerId);
  const smtpCfg = getSmtpConfig(ownerId);
  const active = graphCfg || smtpCfg;
  const branding = active?.branding || {};
  const firm = active?.firm || 'Pink Accounting';
  const logo = getLogoBuffer(branding);
  const htmlContent = buildHtml({
    heading,
    body,
    details,
    link,
    cta,
    firm,
    senderName: active?.ownerName,
    senderTitle: active?.ownerTitle,
    senderEmail: graphCfg?.sender || active?.ownerEmail,
    branding,
    hasCidLogo: !!logo,
  });

  if (graphCfg) {
    try {
      const r = await sendViaGraph(graphCfg, { to, subject, htmlContent, attachments, logo, outboxId: id });
      // Microsoft Graph accepts mail into Exchange transport ('submitted'); NDR poller flips to 'bounced' if rejected
      db.prepare("UPDATE outbox SET delivered = 1, status = 'submitted', error = NULL, updated_at = ? WHERE id = ?").run(now(), id);
      return { ...r, outboxId: id };
    } catch (e) {
      db.prepare("UPDATE outbox SET delivered = 0, status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(String(e.message || e), now(), id);
      console.error('[mail:graph] failed:', e.message);
      if (!smtpCfg) return { delivered: false, status: 'failed', provider: 'graph', error: String(e.message || e), outboxId: id };
    }
  }

  if (smtpCfg) {
    try {
      const transporter = nodemailer.createTransport({
        host: smtpCfg.host, port: smtpCfg.port, secure: smtpCfg.secure,
        auth: smtpCfg.user ? { user: smtpCfg.user, pass: smtpCfg.pass } : undefined,
      });
      const smtpAttachments = [...(attachments || [])];
      if (logo) smtpAttachments.push({ filename: logo.name, content: logo.buffer, cid: 'pink-logo', contentType: logo.contentType });
      const res = await transporter.sendMail({
        from: `${smtpCfg.fromName} <${smtpCfg.user}>`,
        to, subject, html: htmlContent, text: `${body}\n\n${link || ''}`,
        attachments: smtpAttachments.length ? smtpAttachments : undefined,
      });
      db.prepare("UPDATE outbox SET delivered = 1, status = 'delivered', internet_message_id = ?, error = NULL, updated_at = ? WHERE id = ?")
        .run(res.messageId || null, now(), id);
      return { delivered: true, status: 'delivered', provider: 'smtp', sender: smtpCfg.user, outboxId: id };
    } catch (e) {
      db.prepare("UPDATE outbox SET delivered = 0, status = 'failed', error = ?, updated_at = ? WHERE id = ?").run(String(e.message || e), now(), id);
      console.error('[mail:smtp] failed:', e.message);
      return { delivered: false, status: 'failed', provider: 'smtp', error: String(e.message || e), outboxId: id };
    }
  }

  db.prepare("UPDATE outbox SET status = 'queued', updated_at = ? WHERE id = ?").run(now(), id);
  console.log(`\n[mail:outbox] To: ${to}\n  Subject: ${subject}\n  Link: ${link || '-'}`);
  return { delivered: false, status: 'queued', provider: 'outbox', outboxId: id };
}

/**
 * Polls Exchange (via Microsoft Graph Mail.ReadWrite) for Non-Delivery Reports (bounces)
 * in the sender mailbox and surfaces them on matching outbox records & envelopes.
 * Also promotes unbounced 'submitted' messages older than 15 minutes to 'delivered'.
 */
export async function pollGraphBounces(ownerId, logEventFn) {
  // Promote submitted emails > 15 min without NDR to 'delivered'
  const cutoff = new Date(Date.now() - 15 * 60 * 1000).toISOString();
  db.prepare("UPDATE outbox SET status = 'delivered', updated_at = ? WHERE status = 'submitted' AND created_at < ?").run(now(), cutoff);

  const cfg = getGraphConfig(ownerId);
  if (!cfg) return { checked: false, bouncesFound: 0 };
  try {
    const token = await getGraphToken(cfg);
    const since = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
    const url = `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(cfg.sender)}/mailFolders/inbox/messages?$top=25&$select=id,subject,receivedDateTime,from,bodyPreview&$filter=receivedDateTime ge ${since}&$orderby=receivedDateTime desc`;
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) return { checked: false, bouncesFound: 0, error: `HTTP ${res.status}` };
    const data = await res.json();
    const msgs = data.value || [];
    let bouncesFound = 0;

    for (const m of msgs) {
      const subj = String(m.subject || '');
      const fromAddr = String(m.from?.emailAddress?.address || '').toLowerCase();
      const isNdr =
        /undeliverable|delivery has failed|mail delivery failed|returned mail|failure notice/i.test(subj) ||
        /postmaster|mailer-daemon|microsoftexchange/i.test(fromAddr);
      if (!isNdr) continue;

      const text = `${subj} ${m.bodyPreview || ''}`;
      const emails = [...new Set((text.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g) || []).map((e) => e.toLowerCase()))]
        .filter((e) => e !== cfg.sender.toLowerCase() && !e.startsWith('postmaster@') && !e.startsWith('mailer-daemon@'));

      for (const badEmail of emails) {
        const candidates = db.prepare(
          "SELECT * FROM outbox WHERE lower(to_email) = ? AND status IN ('submitted','delivered') AND created_at >= ? ORDER BY id DESC LIMIT 3"
        ).all(badEmail, since);
        for (const row of candidates) {
          if (new Date(m.receivedDateTime).getTime() + 60_000 < new Date(row.created_at).getTime()) continue;
          const reason = `${subj}: ${(m.bodyPreview || '').slice(0, 180)}`.trim();
          db.prepare("UPDATE outbox SET status = 'bounced', delivered = 0, bounce_reason = ?, bounced_at = ?, updated_at = ? WHERE id = ?")
            .run(reason, m.receivedDateTime || now(), now(), row.id);
          bouncesFound++;
          if (row.envelope_id && logEventFn) {
            logEventFn(row.envelope_id, 'email_bounced', 'system', `Delivery to ${badEmail} bounced: ${subj.slice(0, 120)}`);
          }
        }
      }
    }
    return { checked: true, bouncesFound };
  } catch (e) {
    return { checked: false, bouncesFound: 0, error: String(e.message || e) };
  }
}

export function mailStatus(ownerId) {
  const g = getGraphConfig(ownerId);
  if (g) return { configured: true, provider: 'graph', sender: g.sender, mailboxes: (ENV.MAILBOXES || g.sender).split(',').map((s) => s.trim()).filter(Boolean) };
  const s = getSmtpConfig(ownerId);
  if (s) return { configured: true, provider: 'smtp', sender: s.user, mailboxes: [s.user] };
  return { configured: false, provider: 'outbox', sender: 'admin@pinktax.com.au', mailboxes: ['admin@pinktax.com.au', 'intake@pinktax.com.au', 'hb@pinktax.com.au'] };
}

export const mailConfigured = (ownerId) => mailStatus(ownerId).configured;
