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

async function getGraphToken(cfg) {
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

export function getGraphConfig(ownerId) {
  const mbs = (ENV.MAILBOXES || 'admin@pinktax.com.au').split(',').map((s) => s.trim()).filter(Boolean);
  let sender = mbs.includes('admin@pinktax.com.au') ? 'admin@pinktax.com.au' : (ENV.REPORT_SENDER_MAILBOX || mbs[0] || 'admin@pinktax.com.au');
  let tenantId = ENV.GRAPH_TENANT_ID || '';
  let clientId = ENV.GRAPH_CLIENT_ID || '';
  let clientSecret = ENV.GRAPH_CLIENT_SECRET || '';
  let firm = 'Pink Strategic Accounting';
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
      fromName: 'Pink Strategic Accounting',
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
    fromName: s.smtp_from_name || u.company || 'Pink Strategic Accounting',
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
 * Clean, crisp white editorial email template inspired by pxxl.app:
 * - Pure white card, zero muddy purple background
 * - Real CID inline Pink Strategic Accounting logo (renders cleanly in Gmail, Outlook & Apple Mail)
 * - Structured detail rows + crisp CTA button
 * - Formal Pink Strategic Accounting email sign-off & footer
 */
function buildHtml({ heading, body, details = [], link, cta, firm, senderName, senderTitle, senderEmail, branding = {}, hasCidLogo = false }) {
  const accent = branding.brand_button_color && branding.brand_button_color !== '#a342a0' ? branding.brand_button_color : '#e91e63';
  const helpEmail = branding.help_email || 'admin@pinktax.com.au';
  const signoffName = senderName || firm || 'Pink Strategic Accounting';
  const signoffTitle = senderTitle ? `${senderTitle} · ${firm || 'Pink Strategic Accounting'}` : (firm || 'Pink Strategic Accounting');
  const year = new Date().getFullYear();

  const detailRows = (details || [])
    .filter((d) => d && d.label && d.value)
    .map(
      (d) => `<tr>
        <td style="padding:7px 14px 7px 0;font-size:13px;color:#6b7280;white-space:nowrap;vertical-align:top">${escHtml(d.label)}</td>
        <td style="padding:7px 0;font-size:13px;color:#111827;font-weight:500;vertical-align:top">${escHtml(d.value)}</td>
      </tr>`
    )
    .join('');

  const bodyParagraphs = String(body || '')
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;font-size:14.5px;line-height:1.68;color:#374151;white-space:pre-line">${escHtml(p)}</p>`)
    .join('');

  return `<!doctype html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background-color:#f4f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,Roboto,Helvetica,Arial,sans-serif;color:#111827;-webkit-font-smoothing:antialiased">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f4f4f6;padding:32px 16px">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background-color:#ffffff;border:1px solid #e5e7eb;border-radius:10px;overflow:hidden">
          <!-- Top Brand Header -->
          <tr>
            <td style="padding:28px 36px 20px;border-bottom:1px solid #f0f0f3">
              ${
                hasCidLogo
                  ? `<img src="cid:pink-logo" alt="${escHtml(firm)}" height="36" style="display:block;height:36px;width:auto;border:0" />`
                  : `<div style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#111827">${escHtml(firm)}</div>`
              }
            </td>
          </tr>

          <!-- Main Body -->
          <tr>
            <td style="padding:28px 36px 26px">
              <h1 style="margin:0 0 18px;font-size:20px;font-weight:600;line-height:1.35;letter-spacing:-0.02em;color:#111827">${escHtml(heading)}</h1>
              ${bodyParagraphs}

              ${
                detailRows
                  ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:18px 0 22px;padding:12px 16px;background-color:#f9fafb;border:1px solid #eceef2;border-radius:8px">
                      ${detailRows}
                    </table>`
                  : ''
              }

              ${
                link
                  ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:24px 0 8px">
                      <tr>
                        <td style="border-radius:8px;background-color:${accent}">
                          <a href="${escHtml(link)}" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px">${escHtml(cta || 'Review & Sign')}</a>
                        </td>
                      </tr>
                    </table>`
                  : ''
              }

              <!-- Structured Pink Strategic Accounting Sign-Off -->
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:28px;padding-top:20px;border-top:1px solid #eceef2">
                <tr>
                  <td style="border-left:3px solid ${accent};padding-left:14px">
                    <p style="margin:0 0 6px;font-size:13px;color:#6b7280">Kind regards,</p>
                    <p style="margin:0;font-size:14.5px;font-weight:600;color:#111827;letter-spacing:-0.01em">${escHtml(signoffName)}</p>
                    <p style="margin:2px 0 0;font-size:12.5px;color:#4b5563">${escHtml(signoffTitle)}</p>
                    <p style="margin:5px 0 0;font-size:12.5px"><a href="mailto:${escHtml(senderEmail || helpEmail)}" style="color:${accent};text-decoration:none;font-weight:500">${escHtml(senderEmail || helpEmail)}</a></p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Subtle Footer Strip -->
          <tr>
            <td style="padding:18px 36px;background-color:#f9fafb;border-top:1px solid #eceef2">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                <tr>
                  <td style="vertical-align:middle">
                    ${
                      hasCidLogo
                        ? `<img src="cid:pink-logo" alt="${escHtml(firm)}" height="20" style="display:block;height:20px;width:auto;border:0;margin-bottom:8px" />`
                        : ''
                    }
                    <p style="margin:0;font-size:11.5px;line-height:1.55;color:#6b7280">
                      ${branding.help_text ? `${escHtml(branding.help_text)} · ` : ''}Need assistance? Contact <a href="mailto:${escHtml(helpEmail)}" style="color:#374151;text-decoration:underline">${escHtml(helpEmail)}</a>
                    </p>
                    <p style="margin:6px 0 0;font-size:11px;color:#9ca3af">&copy; ${year} ${escHtml(firm)}. Electronic Document Signing.</p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendViaGraph(cfg, { to, subject, htmlContent, attachments, logo }) {
  const token = await getGraphToken(cfg);
  const message = {
    subject,
    body: { contentType: 'HTML', content: htmlContent },
    toRecipients: [{ emailAddress: { address: to } }],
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
  return { delivered: true, provider: 'graph', sender: cfg.sender };
}

export async function sendMail({ ownerId, envelopeId, to, subject, heading, body, details, link, cta, attachments }) {
  const info = db
    .prepare('INSERT INTO outbox (owner_id, envelope_id, to_email, subject, body, link, created_at) VALUES (?,?,?,?,?,?,?)')
    .run(ownerId || null, envelopeId || null, to, subject, body, link || null, now());
  const id = info.lastInsertRowid;

  const graphCfg = getGraphConfig(ownerId);
  const smtpCfg = getSmtpConfig(ownerId);
  const active = graphCfg || smtpCfg;
  const branding = active?.branding || {};
  const firm = active?.firm || 'Pink Strategic Accounting';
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
      const r = await sendViaGraph(graphCfg, { to, subject, htmlContent, attachments, logo });
      db.prepare('UPDATE outbox SET delivered = 1 WHERE id = ?').run(id);
      return r;
    } catch (e) {
      db.prepare('UPDATE outbox SET error = ? WHERE id = ?').run(String(e.message || e), id);
      console.error('[mail:graph] failed:', e.message);
      if (!smtpCfg) return { delivered: false, provider: 'graph', error: String(e.message || e) };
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
      await transporter.sendMail({
        from: `${smtpCfg.fromName} <${smtpCfg.user}>`,
        to, subject, html: htmlContent, text: `${body}\n\n${link || ''}`,
        attachments: smtpAttachments.length ? smtpAttachments : undefined,
      });
      db.prepare('UPDATE outbox SET delivered = 1 WHERE id = ?').run(id);
      return { delivered: true, provider: 'smtp', sender: smtpCfg.user };
    } catch (e) {
      db.prepare('UPDATE outbox SET error = ? WHERE id = ?').run(String(e.message || e), id);
      console.error('[mail:smtp] failed:', e.message);
      return { delivered: false, provider: 'smtp', error: String(e.message || e) };
    }
  }

  console.log(`\n[mail:outbox] To: ${to}\n  Subject: ${subject}\n  Link: ${link || '-'}`);
  return { delivered: false, provider: 'outbox' };
}

export function mailStatus(ownerId) {
  const g = getGraphConfig(ownerId);
  if (g) return { configured: true, provider: 'graph', sender: g.sender, mailboxes: (ENV.MAILBOXES || g.sender).split(',').map((s) => s.trim()).filter(Boolean) };
  const s = getSmtpConfig(ownerId);
  if (s) return { configured: true, provider: 'smtp', sender: s.user, mailboxes: [s.user] };
  return { configured: false, provider: 'outbox', sender: 'admin@pinktax.com.au', mailboxes: ['admin@pinktax.com.au', 'intake@pinktax.com.au', 'hb@pinktax.com.au'] };
}

export const mailConfigured = (ownerId) => mailStatus(ownerId).configured;
