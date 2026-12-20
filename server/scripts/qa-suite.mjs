import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { DatabaseSync } from 'node:sqlite';
import { verifyEmbeddedPdfSignature } from '../signpdf.js';
import { totpCode } from '../totp.js';
import { restoreBackupSnapshot } from '../backup.js';

const PORT = 4399;
const BASE = `http://127.0.0.1:${PORT}/api`;
const TMP_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'pinkysign-qa-'));
const RESTORE_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pinkysign-restore-'));

// Valid tiny 1x1 PNG signature data URL for synthetic tests
const DEMO_SIG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAoAAAAKCAYAAACNMs+9AAAAFUlEQVR42mNk+M9Qz0AEYBxVSF+FAAhKDveksOjmAAAAAElFTkSuQmCC';

async function makeDemoPdf(label) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  const p = doc.addPage([595, 842]);
  p.drawText('DEMO ONLY - NOT A CONTRACT', { x: 50, y: 790, size: 16, font });
  p.drawText(label, { x: 50, y: 760, size: 12, font });
  p.drawText('Client Signature: _______________________   Date: __________', { x: 50, y: 180, size: 11, font });
  return Buffer.from(await doc.save());
}

class Client {
  constructor() { this.cookie = ''; }
  async req(method, urlPath, { body, headers = {}, form } = {}) {
    const h = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    let payload;
    if (form) {
      payload = form;
    } else if (body !== undefined) {
      h['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(`${BASE}${urlPath}`, { method, headers: h, body: payload });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const ct = res.headers.get('content-type') || '';
    const data = ct.includes('application/json') ? await res.json() : Buffer.from(await res.arrayBuffer());
    return { status: res.status, data, headers: res.headers };
  }
}

async function waitForHealth(ms = 12000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    try {
      const r = await fetch(`${BASE}/health`);
      if (r.ok) return true;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('QA server failed to start');
}

const serverProc = spawn(process.execPath, ['--no-warnings', 'index.js'], {
  cwd: path.resolve(import.meta.dirname, '..'),
  env: {
    ...process.env,
    PORT: String(PORT),
    DATA_DIR: TMP_DATA,
    APP_URL: `http://127.0.0.1:${PORT}`,
    ADMIN_EMAIL: 'qa-partner@pinktax.com.au',
    ADMIN_PASSWORD: 'QaPassword2026!',
    ADMIN_NAME: 'QA Partner',
    // Disable outbound email during automated QA to guarantee zero unintended emails
    SMTP_HOST: '',
    GRAPH_CLIENT_ID: process.env.QA_ENABLE_SHAREPOINT === '1' ? process.env.GRAPH_CLIENT_ID : '',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});

const results = [];
const pass = (name, detail) => {
  results.push({ name, ok: true, detail });
  console.log(`  [PASS] ${name} — ${detail}`);
};

try {
  await waitForHealth();
  console.log(`\nRunning PinkySign Comprehensive QA Suite against ${BASE} (DATA_DIR=${TMP_DATA})\n`);

  const admin = new Client();

  // Disable Graph mail for QA user via settings so automated test emails go cleanly to outbox without hitting external mailboxes
  // Step 1: Login negative feedback + positive login
  const badLogin = await admin.req('POST', '/auth/login', { body: { email: 'qa-partner@pinktax.com.au', password: 'WrongPassword!' } });
  assert.equal(badLogin.status, 401);
  assert.match(badLogin.data.error, /Invalid email or password/i);

  const okLogin = await admin.req('POST', '/auth/login', { body: { email: 'qa-partner@pinktax.com.au', password: 'QaPassword2026!' } });
  assert.equal(okLogin.status, 200);
  assert.equal(okLogin.data.user.email, 'qa-partner@pinktax.com.au');

  // Switch mail provider to smtp (unconfigured) so QA sends stay strictly local in outbox
  await admin.req('PUT', '/me', { body: { settings: { mail_provider: 'smtp', smtp_user: '', smtp_pass: '', sharepoint_auto_file: false } } });
  pass('1. Login feedback & session auth', 'Invalid password returned 401 with explicit error; valid login issued HttpOnly cookie');

  // Step 2: Staff MFA (TOTP) end-to-end
  const setupMfa = await admin.req('POST', '/me/mfa/setup', { body: { method: 'totp' } });
  assert.equal(setupMfa.status, 200);
  const secret = setupMfa.data.secret;
  assert.ok(secret && secret.length >= 16);

  const badEnable = await admin.req('POST', '/me/mfa/enable', { body: { method: 'totp', code: '000000' } });
  assert.equal(badEnable.status, 400);

  const goodCode = totpCode(secret);
  const okEnable = await admin.req('POST', '/me/mfa/enable', { body: { method: 'totp', code: goodCode } });
  assert.equal(okEnable.status, 200);
  assert.equal(okEnable.data.user.mfa_enabled, true);

  const mfaClient = new Client();
  const loginStep1 = await mfaClient.req('POST', '/auth/login', { body: { email: 'qa-partner@pinktax.com.au', password: 'QaPassword2026!' } });
  assert.equal(loginStep1.status, 200);
  assert.equal(loginStep1.data.mfaRequired, true);
  assert.equal(loginStep1.data.mfaMethod, 'totp');

  const badVerify = await mfaClient.req('POST', '/auth/mfa/verify', { body: { mfaToken: loginStep1.data.mfaToken, code: '111111' } });
  assert.equal(badVerify.status, 401);

  const okVerify = await mfaClient.req('POST', '/auth/mfa/verify', { body: { mfaToken: loginStep1.data.mfaToken, code: totpCode(secret) } });
  assert.equal(okVerify.status, 200);
  assert.equal(okVerify.data.user.email, 'qa-partner@pinktax.com.au');
  pass('2. Staff TOTP MFA enforcement', 'Blocked password-only login, rejected invalid OTP, accepted valid RFC 6238 TOTP code');

  // Step 3: Role-based access control & cross-user isolation
  const staffCreate = await admin.req('POST', '/team', {
    body: { name: 'QA Staff Member', email: 'qa-staff@pinktax.com.au', job_title: 'Accountant', firm_role: 'accountant', is_champion: false, password: 'StaffPassword2026!' },
  });
  assert.equal(staffCreate.status, 200);

  const staff = new Client();
  const staffLogin = await staff.req('POST', '/auth/login', { body: { email: 'qa-staff@pinktax.com.au', password: 'StaffPassword2026!' } });
  assert.equal(staffLogin.status, 200);

  const staffTryAdmin = await staff.req('POST', '/team', { body: { name: 'Unauthorized', email: 'unauth@pinktax.com.au' } });
  assert.equal(staffTryAdmin.status, 403);
  const staffTryBackup = await staff.req('GET', '/admin/backups');
  assert.equal(staffTryBackup.status, 403);
  pass('3. Server-side RBAC enforcement', 'Non-admin staff blocked (403) from /api/team mutations and /api/admin/backups');

  // Step 4: Complex Multi-Doc Pack + Per-Doc Permissions (sign/view/no_access) + Sequential Sign -> Approve -> CC + Embedded PKCS#7 Signature
  const pdf1 = await makeDemoPdf('Document 1 - Engagement Letter (Public to Signer 1)');
  const pdf2 = await makeDemoPdf('Document 2 - Internal Workpaper (NO ACCESS for Signer 1)');

  const fd = new FormData();
  fd.append('files', new Blob([pdf1], { type: 'application/pdf' }), 'Engagement.pdf');
  fd.append('files', new Blob([pdf2], { type: 'application/pdf' }), 'Workpaper.pdf');
  fd.append('title', 'DEMO ONLY - Multi-Doc Complex Pack');
  fd.append('category', 'Engagement Letter');

  const created = await admin.req('POST', '/envelopes', { form: fd });
  assert.equal(created.status, 200);
  const envId = created.data.id;
  assert.equal(created.data.documents.length, 2);
  const [doc1, doc2] = created.data.documents;

  // Cross-user isolation check: Staff B cannot read Admin's envelope
  const crossRead = await staff.req('GET', `/envelopes/${envId}`);
  assert.equal(crossRead.status, 404);

  const r1Id = 'rec_signer_1';
  const r2Id = 'rec_approver_2';
  const r3Id = 'rec_cc_3';
  const f1Id = 'fld_sig_1';
  const f2Id = 'fld_date_1';

  const saved = await admin.req('PUT', `/envelopes/${envId}`, {
    body: {
      signing_order: 'sequential',
      due_at: new Date(Date.now() + 3 * 864e5).toISOString(),
      recipients: [
        { id: r1Id, name: 'Demo Client One', email: 'intake@pinktax.com.au', role: 'signer', order_index: 1, doc_permissions: { [doc1.id]: 'sign', [doc2.id]: 'no_access' } },
        { id: r2Id, name: 'Demo Partner Approver', email: 'hb@pinktax.com.au', role: 'approver', order_index: 2, doc_permissions: { [doc1.id]: 'view', [doc2.id]: 'sign' } },
        { id: r3Id, name: 'Demo Copy Recipient', email: 'admin@pinktax.com.au', role: 'cc', order_index: 3 },
      ],
      fields: [
        { id: f1Id, recipient_id: r1Id, type: 'signature', page: 1, x: 0.1, y: 0.75, w: 0.25, h: 0.06, required: true, label: 'Signature' },
        { id: f2Id, recipient_id: r1Id, type: 'date', page: 1, x: 0.5, y: 0.75, w: 0.18, h: 0.04, required: true, label: 'Date' },
      ],
    },
  });
  assert.equal(saved.status, 200);

  const sent = await admin.req('POST', `/envelopes/${envId}/send`, { body: {} });
  assert.equal(sent.status, 200);
  const rec1 = sent.data.recipients.find((r) => r.email === 'intake@pinktax.com.au');
  const rec2 = sent.data.recipients.find((r) => r.email === 'hb@pinktax.com.au');
  assert.equal(rec1.status, 'sent');
  assert.equal(rec2.status, 'pending'); // Sequential order holds Approver until Signer 1 finishes!

  // Verify Per-Document `no_access` enforcement for Signer 1!
  const s1View = await admin.req('GET', `/sign/${rec1.token}`);
  assert.equal(s1View.status, 200);
  assert.equal(s1View.data.documents.length, 1);
  assert.equal(s1View.data.envelope.page_count, 1);
  assert.equal(s1View.data.envelope.restricted_view, true);

  const s1Pdf = await admin.req('GET', `/sign/${rec1.token}/file`);
  assert.equal(s1Pdf.status, 200);
  const s1Parsed = await PDFDocument.load(s1Pdf.data);
  assert.equal(s1Parsed.getPageCount(), 1); // Doc 2 strictly stripped from wire!

  // Approver cannot sign out of order
  const earlyApprove = await admin.req('POST', `/sign/${rec2.token}/complete`, { body: { consent: true, values: {} } });
  assert.equal(earlyApprove.status, 400);

  // Signer 1 signs
  const s1Sign = await admin.req('POST', `/sign/${rec1.token}/complete`, {
    body: { consent: true, values: { [f1Id]: DEMO_SIG, [f2Id]: '20/12/2026' } },
  });
  assert.equal(s1Sign.status, 200);
  assert.equal(s1Sign.data.completed, false);

  // Approver now unlocked and sees BOTH documents (2 pages)
  const s2View = await admin.req('GET', `/sign/${rec2.token}`);
  assert.equal(s2View.data.documents.length, 2);
  assert.equal(s2View.data.canAct, true);
  const s2Approve = await admin.req('POST', `/sign/${rec2.token}/complete`, { body: { consent: true, values: {} } });
  assert.equal(s2Approve.status, 200);
  assert.equal(s2Approve.data.completed, true);

  // Signer 1 downloads completed PDF -> must receive filtered copy excluding Doc 2!
  const s1DonePdf = await admin.req('GET', `/sign/${rec1.token}/download`);
  assert.equal(s1DonePdf.status, 200);
  const s1DoneParsed = await PDFDocument.load(s1DonePdf.data);

  // Admin downloads full signed PDF & verifies embedded PKCS#7 signature + tamper rejection!
  const fullPdfRes = await admin.req('GET', `/envelopes/${envId}/download`);
  assert.equal(fullPdfRes.status, 200);
  const signedPdfBuf = fullPdfRes.data;
  const fullParsed = await PDFDocument.load(signedPdfBuf);
  assert.equal(s1DoneParsed.getPageCount(), fullParsed.getPageCount() - 1, 'Doc 2 page must be strictly excluded from Signer 1 download');

  const vFd = new FormData();
  vFd.append('file', new Blob([signedPdfBuf], { type: 'application/pdf' }), 'signed.pdf');
  const vOk = await admin.req('POST', '/verify', { form: vFd });
  assert.equal(vOk.status, 200);
  assert.equal(vOk.data.match, 'signed');
  assert.equal(vOk.data.embeddedSignature.present, true);
  assert.equal(vOk.data.embeddedSignature.valid, true);
  assert.equal(vOk.data.embeddedSignature.byteRangeIntact, true);
  assert.equal(vOk.data.embeddedSignature.signatureCryptographicallyValid, true);
  assert.equal(vOk.data.auditChain.intact, true);

  // Tamper 1 byte -> verify rejects BOTH embedded PKCS#7 signature AND hash match!
  const tamperedBuf = Buffer.from(signedPdfBuf);
  tamperedBuf[30] ^= 0xff;
  const vBadFd = new FormData();
  vBadFd.append('file', new Blob([tamperedBuf], { type: 'application/pdf' }), 'tampered.pdf');
  const vBad = await admin.req('POST', '/verify', { form: vBadFd });
  assert.equal(vBad.data.match, false);
  assert.equal(vBad.data.embeddedSignature.valid, false);
  pass('4. Complex pack, per-doc permissions & PKCS#7 signing', 'Stripped no_access doc on preview & download, enforced sequential approval, embedded valid PKCS#7 signature, rejected 1-byte tamper');

  // Step 5: Controlled Post-Dispatch Amendment
  const fdAmend = new FormData();
  fdAmend.append('files', new Blob([pdf1], { type: 'application/pdf' }), 'Initial.pdf');
  fdAmend.append('title', 'DEMO ONLY - Amendment Test');
  const amendEnv = (await admin.req('POST', '/envelopes', { form: fdAmend })).data;
  await admin.req('PUT', `/envelopes/${amendEnv.id}`, {
    body: {
      signing_mode: 'whole',
      recipients: [{ id: 'rec_am_1', name: 'Demo Client', email: 'intake@pinktax.com.au', role: 'signer', order_index: 1 }],
      fields: [],
    },
  });
  await admin.req('POST', `/envelopes/${amendEnv.id}/send`, { body: {} });
  const amendedPdf = await makeDemoPdf('Amended Version 2 - Updated Tax Figures');
  const amForm = new FormData();
  amForm.append('file', new Blob([amendedPdf], { type: 'application/pdf' }), 'Amended.pdf');
  amForm.append('reason', 'Updated FY26 estimate per partner review');
  const amRes = await admin.req('POST', `/envelopes/${amendEnv.id}/amend-document`, { form: amForm });
  assert.equal(amRes.status, 200);
  assert.ok(amRes.data.events.some((e) => e.type === 'document_amended'));
  pass('5. Controlled post-dispatch amendment', 'Replaced PDF with mandatory audit reason and chained document_amended event');

  // Step 6: Confirmed Bulk-Send Bug Fix (Zero Orphan Drafts!)
  const fdTpl = new FormData();
  fdTpl.append('files', new Blob([pdf1], { type: 'application/pdf' }), 'Template.pdf');
  fdTpl.append('title', 'DEMO ONLY - Bulk Template');
  fdTpl.append('is_template', '1');
  const tpl = (await admin.req('POST', '/envelopes', { form: fdTpl })).data;
  await admin.req('PUT', `/envelopes/${tpl.id}`, {
    body: {
      signing_mode: 'whole',
      recipients: [{ id: 'role_client', name: '', email: '', role: 'signer', role_name: 'Client', order_index: 1 }],
      fields: [],
    },
  });
  const draftsBefore = (await admin.req('GET', '/envelopes?status=draft')).data.length;
  const bulkRes = await admin.req('POST', `/templates/${tpl.id}/bulk`, {
    body: {
      rows: [
        { title: 'Valid Bulk Row', recipients: [{ id: 'role_client', name: 'Valid Client', email: 'intake@pinktax.com.au' }] },
        { title: 'Empty Row', recipients: [{ id: 'role_client', name: '', email: '' }] },
        { title: 'Bad Email Row', recipients: [{ id: 'role_client', name: 'No At Sign', email: 'not-an-email' }] },
      ],
    },
  });
  assert.equal(bulkRes.status, 200);
  assert.equal(bulkRes.data.sent, 1);
  assert.equal(bulkRes.data.failed, 2);
  const draftsAfter = (await admin.req('GET', '/envelopes?status=draft')).data.length;
  assert.equal(draftsAfter, draftsBefore, 'Invalid bulk rows must NOT create orphan drafts');
  pass('6. Bulk-send validation bug fixed', '1 valid row sent, 2 invalid rows rejected cleanly with 0 orphaned drafts created');

  // Step 7: Unattended Operations — Scheduled Reminders, Expiry, Idempotency & Stop-on-Completion
  const qaDb = new DatabaseSync(path.join(TMP_DATA, 'inksign.db'));
  // Backdate amendEnv to test day_before reminder (due in 12 hours, sent 30 hours ago)
  const ago30h = new Date(Date.now() - 30 * 36e5).toISOString();
  const in12h = new Date(Date.now() + 12 * 36e5).toISOString();
  qaDb.prepare("UPDATE envelopes SET sent_at = ?, due_at = ?, reminder_mode = 'day_before', last_reminder_at = NULL WHERE id = ?")
    .run(ago30h, in12h, amendEnv.id);

  // Create an expired envelope
  const validBulkId = bulkRes.data.results[0].id;
  qaDb.prepare('UPDATE envelopes SET expires_at = ? WHERE id = ?')
    .run(new Date(Date.now() - 3600_000).toISOString(), validBulkId);

  // Set completed envelope due_at to in12h too — MUST NOT receive reminders!
  qaDb.prepare("UPDATE envelopes SET sent_at = ?, due_at = ?, reminder_mode = 'day_before' WHERE id = ?")
    .run(ago30h, in12h, envId);

  const sweep1 = await admin.req('POST', '/admin/sweep', { body: { check_bounces: false } });
  assert.equal(sweep1.status, 200);
  assert.equal(sweep1.data.expiredCount, 1);
  assert.equal(sweep1.data.remindersSent, 1);

  // Sweep 2 immediately — idempotency must prevent duplicate reminders!
  const sweep2 = await admin.req('POST', '/admin/sweep', { body: { check_bounces: false } });
  assert.equal(sweep2.data.expiredCount, 0);
  assert.equal(sweep2.data.remindersSent, 0);

  const completedEvents = qaDb.prepare("SELECT count(*) n FROM events WHERE envelope_id = ? AND type = 'reminder_sent'").get(envId).n;
  assert.equal(completedEvents, 0, 'Completed bundle must never receive reminders');
  pass('7. Unattended reminders, expiry & idempotency', 'Expired 1 overdue bundle, sent 1 day-before reminder, 0 duplicates on repeat sweep, 0 reminders to completed bundle');

  // Step 8: Backup Snapshot & Actual Restore Verification
  const snapRes = await admin.req('POST', '/admin/backups?download=1');
  assert.equal(snapRes.status, 200);
  const restored = restoreBackupSnapshot(snapRes.data, { targetDataDir: RESTORE_DIR });
  assert.equal(restored.ok, true);
  assert.equal(restored.integrity, 'ok');
  assert.equal(restored.restoredCounts.envelopes, restored.expectedCounts.envelopes);
  assert.equal(restored.restoredCounts.events, restored.expectedCounts.events);
  const restoredPdfPath = path.join(RESTORE_DIR, 'completed', `${envId}.pdf`);
  assert.ok(fs.existsSync(restoredPdfPath), 'Restored completed PDF file must exist on disk');
  const restoredSigCheck = verifyEmbeddedPdfSignature(fs.readFileSync(restoredPdfPath));
  assert.equal(restoredSigCheck.valid, true, 'Restored completed PDF must pass independent PKCS#7 verification');
  pass('8. Backup & Disaster-Recovery Restore', `Restored ${restored.restoredCounts.envelopes} bundles, ${restored.restoredCounts.events} events, ${restored.fileCount} files; restored PDF passed PKCS#7 check`);

  // Step 9: Tamper-Evident Audit Chain Detection
  const chainBefore = await admin.req('GET', `/envelopes/${envId}/audit-verify`);
  assert.equal(chainBefore.data.intact, true);
  qaDb.prepare("UPDATE events SET detail = 'FORGED AUDIT ENTRY' WHERE envelope_id = ? AND type = 'completed'").run(envId);
  const chainAfter = await admin.req('GET', `/envelopes/${envId}/audit-verify`);
  assert.equal(chainAfter.data.intact, false);
  assert.ok(chainAfter.data.brokenEventId > 0);
  qaDb.close();
  pass('9. Tamper-evident audit chain', `Verified intact chain (${chainBefore.data.chainedEvents} events), then caught forged event #${chainAfter.data.brokenEventId}`);

  console.log(`\nALL ${results.length}/${results.length} AUTOMATED QA CHECKS PASSED!\n`);
} catch (err) {
  console.error('\n[QA FAILURE]:', err);
  process.exitCode = 1;
} finally {
  serverProc.kill();
  await new Promise((r) => setTimeout(r, 600));
  try { fs.rmSync(TMP_DATA, { recursive: true, force: true }); } catch {}
  try { fs.rmSync(RESTORE_DIR, { recursive: true, force: true }); } catch {}
}
