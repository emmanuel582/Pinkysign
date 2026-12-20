import fs from 'node:fs';
import { db, now } from './db.js';
import { getGraphConfig, getGraphAccessToken, loadLocalEnv } from './mail.js';
import { buildAuditReportPdf } from './pdf.js';

const ENV = loadLocalEnv();
const DEFAULT_DRIVE_ID =
  ENV.SHAREPOINT_DRIVE_ID ||
  process.env.SHAREPOINT_DRIVE_ID ||
  'b!SEH--XthFkO1oRcHC3_LxjnLoX1iEJtAu6QQnLnVraGw3Fn2o412SK3buXV5xcw0';

export function getSharePointConfig(ownerId) {
  const graphCfg = getGraphConfig(ownerId);
  if (!graphCfg) return null;
  let driveId = DEFAULT_DRIVE_ID;
  let autoFile = true;
  if (ownerId) {
    const u = db.prepare('SELECT settings FROM users WHERE id = ?').get(ownerId);
    const s = JSON.parse(u?.settings || '{}');
    if (s.sharepoint_drive_id?.trim()) driveId = s.sharepoint_drive_id.trim();
    if (s.sharepoint_auto_file === false) autoFile = false;
  }
  return { ...graphCfg, driveId, autoFile };
}

function encodeGraphPath(relPath) {
  return relPath
    .split('/')
    .map((seg) => seg.trim())
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function currentAusFinancialYear(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-AU', {
    timeZone: 'Australia/Brisbane',
    year: 'numeric',
    month: 'numeric',
  }).formatToParts(date);
  const year = Number(parts.find((p) => p.type === 'year')?.value || date.getFullYear());
  const month = Number(parts.find((p) => p.type === 'month')?.value || date.getMonth() + 1);
  // Australian FY runs 1 Jul - 30 Jun (Jul 2026 -> FY 2027)
  return String(month >= 7 ? year + 1 : year);
}

function categorySubfolder(category = '', financialYear = '') {
  const fy = financialYear || currentAusFinancialYear();
  const c = String(category || '').toLowerCase();
  if (c.includes('tax') || c.includes('bas') || c.includes('ias') || c.includes('ato')) {
    return `Financial Years/${fy}/Taxation`;
  }
  if (c.includes('engagement') || c.includes('asic') || c.includes('corporate') || c.includes('compliance')) {
    return `Financial Years/${fy}/Compliance`;
  }
  if (c.includes('financial') || c.includes('account')) {
    return `Financial Years/${fy}/Accounting`;
  }
  if (c.includes('bookkeep')) {
    return `Financial Years/${fy}/Bookkeeping`;
  }
  return 'Correspondence';
}

function sanitizeFilename(name) {
  return String(name || 'document')
    .replace(/[<>:"/\\|?*\x00-\x1F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140) || 'document';
}

export async function getSharePointStatus(ownerId) {
  const cfg = getSharePointConfig(ownerId);
  if (!cfg) return { connected: false, reason: 'Microsoft Graph credentials not configured' };
  try {
    const token = await getGraphAccessToken(cfg);
    const res = await fetch(`https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(cfg.driveId)}?$select=id,name,webUrl,driveType`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) {
      const txt = await res.text();
      return { connected: false, driveId: cfg.driveId, reason: `SharePoint HTTP ${res.status}: ${txt.slice(0, 160)}` };
    }
    const drive = await res.json();
    return {
      connected: true,
      autoFile: cfg.autoFile,
      driveId: drive.id,
      driveName: drive.name,
      webUrl: drive.webUrl,
    };
  } catch (e) {
    return { connected: false, driveId: cfg.driveId, reason: String(e.message || e) };
  }
}

export async function listSharePointFolders(ownerId, parentPath = '') {
  const cfg = getSharePointConfig(ownerId);
  if (!cfg) throw new Error('SharePoint is not configured');
  const token = await getGraphAccessToken(cfg);
  const cleanParent = String(parentPath || '').replace(/^\/+|\/+$/g, '');
  const endpoint = cleanParent
    ? `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(cfg.driveId)}/root:/${encodeGraphPath(cleanParent)}:/children?$select=id,name,folder,webUrl&$top=200`
    : `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(cfg.driveId)}/root/children?$select=id,name,folder,webUrl&$top=200`;
  const res = await fetch(endpoint, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error(`SharePoint folder list failed (${res.status})`);
  const data = await res.json();
  return (data.value || [])
    .filter((i) => i.folder)
    .map((i) => ({
      id: i.id,
      name: i.name,
      path: cleanParent ? `${cleanParent}/${i.name}` : i.name,
      webUrl: i.webUrl,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function uploadBufferToSharePoint(cfg, token, relPath, buf, contentType = 'application/pdf') {
  const url = `https://graph.microsoft.com/v1.0/drives/${encodeURIComponent(cfg.driveId)}/root:/${encodeGraphPath(relPath)}:/content`;
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': contentType,
    },
    body: buf,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `SharePoint upload failed (HTTP ${res.status})`);
  }
  return {
    id: data.id,
    name: data.name,
    webUrl: data.webUrl,
    size: data.size,
    path: relPath,
  };
}

/**
 * Files the completed signed PDF AND standalone Certificate of Completion into the client's
 * SharePoint folder under Pink Practice System -> Clients.
 * Only files when an explicit client/bundle SharePoint folder is configured (never guesses into wrong clients).
 */
export async function fileCompletedEnvelopeToSharePoint({ ownerId, envelopeId, forceFolder, logEventFn }) {
  const cfg = getSharePointConfig(ownerId);
  if (!cfg) {
    return { filed: false, skipped: true, reason: 'SharePoint not configured' };
  }

  const env = db.prepare('SELECT * FROM envelopes WHERE id = ?').get(envelopeId);
  if (!env) throw new Error('Envelope not found');
  if (env.status !== 'completed' || !env.completed_path || !fs.existsSync(env.completed_path)) {
    throw new Error('Completed signed PDF not ready for SharePoint filing');
  }

  const entity = env.entity_id
    ? db.prepare('SELECT * FROM client_entities WHERE id = ?').get(env.entity_id)
    : null;

  const baseFolder = (forceFolder || env.sharepoint_folder || entity?.sharepoint_folder || '').replace(/^\/+|\/+$/g, '');
  if (!baseFolder) {
    db.prepare("UPDATE envelopes SET sharepoint_status = 'unmapped', sharepoint_error = '' WHERE id = ?").run(env.id);
    return { filed: false, skipped: true, reason: 'No SharePoint client folder linked to this bundle or client entity' };
  }

  try {
    const token = await getGraphAccessToken(cfg);
    const sub = categorySubfolder(env.category, env.financial_year);
    const targetDir = `${baseFolder}/${sub}/Signed`;
    const cleanTitle = sanitizeFilename(env.title);
    const signedFilename = `${cleanTitle} (SIGNED).pdf`;
    const certFilename = `${cleanTitle} - Certificate of Completion.pdf`;

    const signedBuf = fs.readFileSync(env.completed_path);
    const owner = db.prepare('SELECT name, email, company FROM users WHERE id = ?').get(env.owner_id);
    const documents = db.prepare('SELECT * FROM envelope_documents WHERE envelope_id = ? ORDER BY order_index').all(env.id);
    const recipients = db.prepare('SELECT * FROM recipients WHERE envelope_id = ? ORDER BY order_index').all(env.id);
    const fields = db.prepare('SELECT * FROM fields WHERE envelope_id = ?').all(env.id);
    const events = db.prepare('SELECT * FROM events WHERE envelope_id = ? ORDER BY id').all(env.id);
    const attachments = db.prepare('SELECT * FROM attachments WHERE envelope_id = ? ORDER BY created_at').all(env.id);
    const certBuf = await buildAuditReportPdf({
      envelope: env,
      documents,
      recipients,
      fields,
      events,
      attachments,
      docHash: env.doc_hash,
      ownerName: owner?.name || 'Pink Accounting',
      ownerEmail: owner?.email || 'admin@pinktax.com.au',
      firmName: owner?.company || 'Pink Accounting & Tax Solutions Pty Ltd',
    });

    const signedRes = await uploadBufferToSharePoint(cfg, token, `${targetDir}/${signedFilename}`, signedBuf);
    const certRes = await uploadBufferToSharePoint(cfg, token, `${targetDir}/${certFilename}`, certBuf);

    const ts = now();
    db.prepare(`UPDATE envelopes SET
      sharepoint_folder = ?,
      sharepoint_status = 'filed',
      sharepoint_url = ?,
      sharepoint_path = ?,
      sharepoint_filed_at = ?,
      sharepoint_error = ''
      WHERE id = ?`
    ).run(baseFolder, signedRes.webUrl || '', `${targetDir}/${signedFilename}`, ts, env.id);

    if (logEventFn) {
      logEventFn(env.id, 'sharepoint_filed', 'system', `Filed signed PDF & Certificate to SharePoint: ${targetDir}`);
    }

    return {
      filed: true,
      targetDir,
      signedFile: signedRes,
      certificateFile: certRes,
      filedAt: ts,
    };
  } catch (e) {
    const msg = String(e.message || e).slice(0, 400);
    db.prepare("UPDATE envelopes SET sharepoint_status = 'failed', sharepoint_error = ? WHERE id = ?").run(msg, env.id);
    if (logEventFn) {
      logEventFn(env.id, 'sharepoint_failed', 'system', `SharePoint auto-filing failed: ${msg}`);
    }
    return { filed: false, error: msg };
  }
}
