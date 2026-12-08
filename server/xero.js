import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { customAlphabet } from 'nanoid';
import { db, now } from './db.js';
import { loadLocalEnv } from './mail.js';

const nid = customAlphabet('0123456789abcdefghijklmnopqrstuvwxyz', 14);

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function inferEntityType(name = '') {
  const n = name.toLowerCase();
  if (/\bsmsf\b|superannuation|super fund/.test(n)) return 'SMSF';
  if (/\btrust\b|atf\b|family trust|unit trust/.test(n)) return 'Trust';
  if (/\bpty\b|\bltd\b|\blimited\b|\binc\b|\bcorp\b|holdings|group|trading/.test(n)) return 'Company';
  if (/\bpartnership\b|& partners/.test(n)) return 'Partnership';
  return 'Individual';
}

function xmlTag(xml, tag) {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return m ? m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim() : '';
}

function xmlBlocks(xml, tag) {
  const out = [];
  const re = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)</${tag}>`, 'gi');
  let m;
  while ((m = re.exec(xml))) out.push(m[1]);
  return out;
}

export async function getXeroToken() {
  const env = loadLocalEnv();
  let token = null;
  let scopes = [];
  if (env.XERO_TOKEN_URL) {
    const r = await fetch(env.XERO_TOKEN_URL);
    if (r.ok) {
      const d = await r.json();
      const item = Array.isArray(d) ? d[0] : d;
      token = item?.accesstoken || item?.access_token || item?.token?.access_token || null;
    }
  }
  if (!token) {
    const localTokenPath = path.resolve(__dirname, '../../xero_token_full.json');
    if (fs.existsSync(localTokenPath)) {
      const td = JSON.parse(fs.readFileSync(localTokenPath, 'utf8'));
      token = td.accesstoken || td.access_token || td.token?.access_token || null;
    }
  }
  if (token && token.split('.').length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
      if (Array.isArray(payload.scope)) scopes = payload.scope;
    } catch {}
  }
  return { token, scopes };
}

export async function getXeroStatus(ownerId) {
  const u = ownerId ? db.prepare('SELECT settings FROM users WHERE id = ?').get(ownerId) : null;
  const s = JSON.parse(u?.settings || '{}');
  try {
    const { token, scopes } = await getXeroToken();
    if (!token) {
      return {
        connected: false,
        xpmConnected: false,
        practiceOrg: null,
        organisations: [],
        lastSyncedAt: s.xero_last_synced_at || null,
        syncPreferredNames: !!s.xpm_sync_preferred_names,
      };
    }
    const res = await fetch('https://api.xero.com/connections', { headers: { authorization: `Bearer ${token}` } });
    const conns = res.ok ? await res.json() : [];
    const list = Array.isArray(conns) ? conns : [];
    const xpmTenant = list.find((c) => c.tenantType === 'PRACTICEMANAGER') || null;
    const orgs = list.filter((c) => c.tenantType === 'ORGANISATION');
    const practiceOrg =
      orgs.find((c) => c.tenantId === s.xero_practice_tenant_id) ||
      orgs.find((c) => /pink\s+accounting/i.test(c.tenantName)) ||
      orgs[0] ||
      null;
    const hasXpmScope = scopes.some((sc) => /practicemanager/i.test(sc));
    const hasFilesScope = scopes.includes('files');
    return {
      connected: list.length > 0,
      xpmConnected: !!xpmTenant && hasXpmScope,
      xpmTenantName: xpmTenant?.tenantName || null,
      hasFilesScope,
      practiceOrg: practiceOrg ? { tenantId: practiceOrg.tenantId, tenantName: practiceOrg.tenantName } : null,
      organisations: orgs.map((o) => ({ tenantId: o.tenantId, tenantName: o.tenantName })),
      lastSyncedAt: s.xero_last_synced_at || null,
      syncPreferredNames: !!s.xpm_sync_preferred_names,
    };
  } catch (e) {
    return {
      connected: false,
      xpmConnected: false,
      error: String(e.message || e),
      practiceOrg: null,
      organisations: [],
      lastSyncedAt: s.xero_last_synced_at || null,
      syncPreferredNames: !!s.xpm_sync_preferred_names,
    };
  }
}

function upsertEntity(ownerId, { name, entity_type, abn_acn = '', tax_ref = '', notes = '' }) {
  const cleanName = String(name || '').trim();
  if (!cleanName) return null;
  const existing = db.prepare('SELECT * FROM client_entities WHERE owner_id = ? AND lower(name) = lower(?)').get(ownerId, cleanName);
  if (existing) {
    db.prepare("UPDATE client_entities SET entity_type = ?, abn_acn = COALESCE(NULLIF(?, ''), abn_acn), tax_ref = COALESCE(NULLIF(?, ''), tax_ref) WHERE id = ?")
      .run(entity_type || existing.entity_type, abn_acn, tax_ref, existing.id);
    return { id: existing.id, created: false };
  }
  const id = nid();
  db.prepare('INSERT INTO client_entities (id, owner_id, name, entity_type, abn_acn, tax_ref, notes, created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, ownerId, cleanName, entity_type || inferEntityType(cleanName), abn_acn, tax_ref, notes, now());
  return { id, created: true };
}

function upsertContact(ownerId, { entity_id = null, name, preferred_name = '', email, company = '', role_title = '', phone = '' }) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || !/^\S+@\S+\.\S+$/.test(cleanEmail)) return null;
  const cleanName = String(name || preferred_name || company || cleanEmail.split('@')[0]).trim();
  const existing = db.prepare('SELECT * FROM contacts WHERE owner_id = ? AND lower(email) = lower(?)').get(ownerId, cleanEmail);
  if (existing) {
    db.prepare("UPDATE contacts SET name = ?, preferred_name = COALESCE(NULLIF(?, ''), preferred_name), company = COALESCE(NULLIF(?, ''), company), role_title = COALESCE(NULLIF(?, ''), role_title), phone = COALESCE(NULLIF(?, ''), phone), entity_id = COALESCE(?, entity_id) WHERE id = ?")
      .run(cleanName, preferred_name, company, role_title, phone, entity_id, existing.id);
    return { id: existing.id, created: false };
  }
  const id = nid();
  db.prepare('INSERT INTO contacts (id, owner_id, entity_id, name, preferred_name, email, company, role_title, phone, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run(id, ownerId, entity_id, cleanName, preferred_name, cleanEmail, company, role_title, phone, now());
  return { id, created: true };
}

/**
 * Sync real clients & contacts from XPM (if PRACTICEMANAGER tenant is connected)
 * AND from Pink Tax Accounting's Xero Practice Organisation (all IsCustomer pages).
 */
export async function syncFromXeroAndXpm(ownerId, { tenantId: overrideTenantId, syncPreferredNames } = {}) {
  const { token, scopes } = await getXeroToken();
  if (!token) throw new Error('No active Xero connection found');

  const connRes = await fetch('https://api.xero.com/connections', { headers: { authorization: `Bearer ${token}` } });
  if (!connRes.ok) throw new Error('Could not reach Xero connections API');
  const conns = await connRes.json();
  if (!Array.isArray(conns) || !conns.length) throw new Error('No Xero organisations connected');

  const u = db.prepare('SELECT settings FROM users WHERE id = ?').get(ownerId);
  const settings = JSON.parse(u?.settings || '{}');
  const usePreferred = syncPreferredNames !== undefined ? !!syncPreferredNames : !!settings.xpm_sync_preferred_names;

  let entitiesAdded = 0, entitiesUpdated = 0;
  let contactsAdded = 0, contactsUpdated = 0;
  let source = '';

  // 1. Xero Practice Manager (XPM v3.1) — runs natively whenever PRACTICEMANAGER tenant + scope exist
  const xpmTenant = conns.find((c) => c.tenantType === 'PRACTICEMANAGER');
  if (xpmTenant && scopes.some((sc) => /practicemanager/i.test(sc))) {
    const pmRes = await fetch('https://api.xero.com/practicemanager/3.1/client.api/list?detailed=true', {
      headers: { authorization: `Bearer ${token}`, 'xero-tenant-id': xpmTenant.tenantId },
    });
    if (pmRes.ok) {
      const xml = await pmRes.text();
      for (const blk of xmlBlocks(xml, 'Client')) {
        const clientName = xmlTag(blk, 'Name');
        const email = xmlTag(blk, 'Email');
        const abn = xmlTag(blk, 'TaxNumber') || xmlTag(blk, 'BusinessNumber');
        const phone = xmlTag(blk, 'Phone') || xmlTag(blk, 'Mobile');
        const busStruct = xmlTag(blk, 'BusinessStructure');
        const entityType = busStruct && ['Company', 'Trust', 'Individual', 'SMSF', 'Partnership'].includes(busStruct) ? busStruct : inferEntityType(clientName);
        const ent = upsertEntity(ownerId, { name: clientName, entity_type: entityType, abn_acn: abn, notes: 'Synced from XPM' });
        if (ent) { if (ent.created) entitiesAdded++; else entitiesUpdated++; }

        if (email) {
          const c = upsertContact(ownerId, { entity_id: ent?.id || null, name: clientName, email, company: clientName, phone });
          if (c) { if (c.created) contactsAdded++; else contactsUpdated++; }
        }
        for (const cblk of xmlBlocks(blk, 'Contact')) {
          const cname = xmlTag(cblk, 'Name');
          const cemail = xmlTag(cblk, 'Email');
          const cpos = xmlTag(cblk, 'Position');
          const cmob = xmlTag(cblk, 'Mobile') || xmlTag(cblk, 'Phone');
          const cpref = usePreferred ? xmlTag(cblk, 'PreferredName') : '';
          if (cemail) {
            const c = upsertContact(ownerId, { entity_id: ent?.id || null, name: cpref || cname, preferred_name: cpref, email: cemail, company: clientName, role_title: cpos, phone: cmob });
            if (c) { if (c.created) contactsAdded++; else contactsUpdated++; }
          }
        }
      }
      source = `XPM (${xpmTenant.tenantName})`;
    }
  }

  // 2. Xero Practice Organisation (Pink Accounting & Tax Solutions Pty Ltd) — ALL IsCustomer pages
  const orgs = conns.filter((c) => c.tenantType === 'ORGANISATION');
  const practiceOrg =
    orgs.find((c) => c.tenantId === (overrideTenantId || settings.xero_practice_tenant_id)) ||
    orgs.find((c) => /pink\s+accounting/i.test(c.tenantName)) ||
    orgs[0];

  if (practiceOrg) {
    let page = 1;
    while (page <= 20) {
      const res = await fetch(`https://api.xero.com/api.xro/2.0/Contacts?where=IsCustomer%3D%3Dtrue&page=${page}`, {
        headers: { authorization: `Bearer ${token}`, 'xero-tenant-id': practiceOrg.tenantId, accept: 'application/json' },
      });
      if (!res.ok) break;
      const data = await res.json();
      const list = data.Contacts || [];
      for (const xc of list) {
        if (xc.ContactStatus === 'ARCHIVED') continue;
        const orgName = String(xc.Name || '').trim();
        if (!orgName) continue;
        const abn = String(xc.TaxNumber || '').trim();
        const phones = xc.Phones || [];
        const mobile = phones.find((p) => p.PhoneType === 'MOBILE' && p.PhoneNumber)?.PhoneNumber || phones.find((p) => p.PhoneNumber)?.PhoneNumber || '';
        const entType = inferEntityType(orgName);

        const ent = upsertEntity(ownerId, { name: orgName, entity_type: entType, abn_acn: abn, notes: `Synced from Xero (${practiceOrg.tenantName})` });
        if (ent) { if (ent.created) entitiesAdded++; else entitiesUpdated++; }

        const primaryName = [xc.FirstName, xc.LastName].filter(Boolean).join(' ').trim() || orgName;
        if (xc.EmailAddress && xc.EmailAddress.includes('@')) {
          const c = upsertContact(ownerId, {
            entity_id: ent?.id || null,
            name: primaryName,
            preferred_name: usePreferred ? (xc.FirstName || '') : '',
            email: xc.EmailAddress,
            company: orgName,
            role_title: entType === 'Company' ? 'Director' : entType === 'Trust' ? 'Trustee' : '',
            phone: mobile,
          });
          if (c) { if (c.created) contactsAdded++; else contactsUpdated++; }
        }
        for (const cp of xc.ContactPersons || []) {
          if (!cp.EmailAddress || !cp.EmailAddress.includes('@')) continue;
          const cpName = [cp.FirstName, cp.LastName].filter(Boolean).join(' ').trim() || orgName;
          const c = upsertContact(ownerId, {
            entity_id: ent?.id || null,
            name: cpName,
            preferred_name: usePreferred ? (cp.FirstName || '') : '',
            email: cp.EmailAddress,
            company: orgName,
            phone: mobile,
          });
          if (c) { if (c.created) contactsAdded++; else contactsUpdated++; }
        }
      }
      if (list.length < 100) break;
      page++;
    }
    source = source ? `${source} + ${practiceOrg.tenantName}` : practiceOrg.tenantName;
  }

  const syncedAt = now();
  settings.xero_last_synced_at = syncedAt;
  if (overrideTenantId) settings.xero_practice_tenant_id = overrideTenantId;
  if (syncPreferredNames !== undefined) settings.xpm_sync_preferred_names = !!syncPreferredNames;
  db.prepare('UPDATE users SET settings = ? WHERE id = ?').run(JSON.stringify(settings), ownerId);

  return {
    source,
    entitiesAdded,
    entitiesUpdated,
    contactsAdded,
    contactsUpdated,
    syncedAt,
  };
}

/** Upload a completed signed PDF directly to a client's Xero Files inbox. */
export async function pushSignedPdfToXero({ tenantId, filePath, fileName }) {
  const { token, scopes } = await getXeroToken();
  if (!token) throw new Error('No active Xero connection found');
  if (!scopes.includes('files')) throw new Error('Xero token does not include Files scope');
  if (!filePath || !fs.existsSync(filePath)) throw new Error('Signed PDF not found');

  const form = new FormData();
  const bytes = fs.readFileSync(filePath);
  form.append('file', new Blob([bytes], { type: 'application/pdf' }), fileName);

  const res = await fetch('https://api.xero.com/files.xro/1.0/Files', {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'xero-tenant-id': tenantId },
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.Message || `Xero Files upload failed (${res.status})`);
  return { id: data.Id, name: data.Name };
}
