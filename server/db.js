import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');
export const OUTPUT_DIR = path.join(DATA_DIR, 'completed');
export const ATTACH_DIR = path.join(DATA_DIR, 'attachments');
for (const d of [DATA_DIR, UPLOAD_DIR, OUTPUT_DIR, ATTACH_DIR]) fs.mkdirSync(d, { recursive: true });

export const db = new DatabaseSync(path.join(DATA_DIR, 'inksign.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  company TEXT DEFAULT 'Pink Accounting & Tax Solutions Pty Ltd',
  job_title TEXT DEFAULT '',
  signature TEXT,
  initials TEXT,
  settings TEXT DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS client_entities (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  entity_type TEXT NOT NULL DEFAULT 'Company',
  abn_acn TEXT DEFAULT '',
  tax_ref TEXT DEFAULT '',
  notes TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS envelopes (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_id TEXT REFERENCES client_entities(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  message TEXT DEFAULT '',
  category TEXT DEFAULT 'General',
  status TEXT NOT NULL DEFAULT 'draft',
  file_path TEXT NOT NULL,
  original_name TEXT,
  page_count INTEGER DEFAULT 1,
  signing_order TEXT DEFAULT 'parallel',
  is_template INTEGER DEFAULT 0,
  template_description TEXT DEFAULT '',
  powerform_slug TEXT UNIQUE,
  allow_reassign INTEGER DEFAULT 1,
  expires_at TEXT,
  reminder_days INTEGER DEFAULT 0,
  last_reminder_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  sent_at TEXT,
  completed_at TEXT,
  void_reason TEXT,
  doc_hash TEXT,
  completed_path TEXT,
  completed_hash TEXT
);
CREATE TABLE IF NOT EXISTS envelope_documents (
  id TEXT PRIMARY KEY,
  envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  original_name TEXT NOT NULL,
  file_path TEXT NOT NULL,
  page_count INTEGER NOT NULL DEFAULT 1,
  start_page INTEGER NOT NULL DEFAULT 1,
  action_type TEXT NOT NULL DEFAULT 'sign',
  order_index INTEGER NOT NULL DEFAULT 1,
  doc_hash TEXT
);
CREATE TABLE IF NOT EXISTS recipients (
  id TEXT PRIMARY KEY,
  envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
  name TEXT DEFAULT '',
  email TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'signer',
  role_name TEXT DEFAULT '',
  order_index INTEGER DEFAULT 1,
  color TEXT,
  token TEXT UNIQUE,
  auth_method TEXT DEFAULT 'none',
  access_code TEXT,
  otp_code TEXT,
  otp_expires_at TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  sent_at TEXT,
  viewed_at TEXT,
  signed_at TEXT,
  declined_reason TEXT,
  ip TEXT,
  user_agent TEXT,
  signature_data TEXT
);
CREATE TABLE IF NOT EXISTS fields (
  id TEXT PRIMARY KEY,
  envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
  recipient_id TEXT REFERENCES recipients(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  page INTEGER NOT NULL,
  x REAL NOT NULL, y REAL NOT NULL, w REAL NOT NULL, h REAL NOT NULL,
  required INTEGER DEFAULT 1,
  label TEXT DEFAULT '',
  options TEXT DEFAULT '',
  value TEXT
);
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY,
  envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
  recipient_id TEXT REFERENCES recipients(id) ON DELETE SET NULL,
  field_id TEXT,
  label TEXT DEFAULT '',
  original_name TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  file_path TEXT NOT NULL,
  size_bytes INTEGER DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  actor TEXT,
  detail TEXT,
  ip TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS contacts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  entity_id TEXT REFERENCES client_entities(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  company TEXT DEFAULT '',
  role_title TEXT DEFAULT '',
  phone TEXT DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS api_keys (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  key_hash TEXT NOT NULL,
  prefix TEXT NOT NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT
);
CREATE TABLE IF NOT EXISTS outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id TEXT,
  envelope_id TEXT,
  to_email TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  delivered INTEGER DEFAULT 0,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bundle_templates (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL DEFAULT '',
  tags TEXT DEFAULT '',
  category TEXT DEFAULT 'General',
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS bundle_tags (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_env_owner ON envelopes(owner_id);
CREATE INDEX IF NOT EXISTS idx_env_docs ON envelope_documents(envelope_id);
CREATE INDEX IF NOT EXISTS idx_rec_env ON recipients(envelope_id);
CREATE INDEX IF NOT EXISTS idx_rec_email ON recipients(email);
CREATE INDEX IF NOT EXISTS idx_fields_env ON fields(envelope_id);
CREATE INDEX IF NOT EXISTS idx_events_env ON events(envelope_id);
CREATE INDEX IF NOT EXISTS idx_entities_owner ON client_entities(owner_id);
CREATE INDEX IF NOT EXISTS idx_attach_env ON attachments(envelope_id);
`);

// Safe migrations for existing databases
function addCol(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addCol('users', 'firm_role', "TEXT DEFAULT 'admin'");
addCol('users', 'is_champion', 'INTEGER DEFAULT 1');
addCol('users', 'mfa_enabled', 'INTEGER DEFAULT 0');
addCol('users', 'mfa_method', "TEXT DEFAULT 'email'");
addCol('users', 'mfa_secret', 'TEXT');
addCol('users', 'mfa_code', 'TEXT');
addCol('users', 'mfa_code_expires_at', 'TEXT');
addCol('client_entities', 'sharepoint_folder', "TEXT DEFAULT ''");
addCol('envelopes', 'entity_id', 'TEXT');
addCol('envelopes', 'category', "TEXT DEFAULT 'General'");
addCol('envelopes', 'powerform_slug', 'TEXT');
addCol('envelopes', 'allow_reassign', 'INTEGER DEFAULT 1');
addCol('envelopes', 'signing_mode', "TEXT DEFAULT 'placeholders'");
addCol('envelopes', 'rejection_mode', "TEXT DEFAULT 'entire_bundle'");
addCol('envelopes', 'due_at', 'TEXT');
addCol('envelopes', 'reminder_mode', "TEXT DEFAULT 'none'");
addCol('envelopes', 'overdue_mode', "TEXT DEFAULT 'none'");
addCol('envelopes', 'tags', "TEXT DEFAULT ''");
addCol('envelopes', 'archived_at', 'TEXT');
addCol('envelopes', 'sig_modes', "TEXT DEFAULT 'type,draw,upload'");
addCol('envelopes', 'auto_initials', "TEXT DEFAULT 'none'");
addCol('envelopes', 'sharepoint_folder', "TEXT DEFAULT ''");
addCol('envelopes', 'sharepoint_status', "TEXT DEFAULT ''");
addCol('envelopes', 'sharepoint_url', "TEXT DEFAULT ''");
addCol('envelopes', 'sharepoint_path', "TEXT DEFAULT ''");
addCol('envelopes', 'sharepoint_filed_at', 'TEXT');
addCol('envelopes', 'sharepoint_error', "TEXT DEFAULT ''");
addCol('envelopes', 'financial_year', "TEXT DEFAULT ''");
addCol('envelope_documents', 'rejected_reason', 'TEXT');
addCol('recipients', 'phone', "TEXT DEFAULT ''");
addCol('recipients', 'auth_method', "TEXT DEFAULT 'none'");
addCol('recipients', 'otp_code', 'TEXT');
addCol('recipients', 'otp_expires_at', 'TEXT');
addCol('recipients', 'doc_permissions', "TEXT DEFAULT '{}'");
addCol('contacts', 'entity_id', 'TEXT');
addCol('contacts', 'role_title', "TEXT DEFAULT ''");
addCol('contacts', 'preferred_name', "TEXT DEFAULT ''");
addCol('events', 'prev_hash', 'TEXT');
addCol('events', 'event_hash', 'TEXT');
addCol('outbox', 'status', "TEXT DEFAULT 'queued'");
addCol('outbox', 'recipient_id', 'TEXT');
addCol('outbox', 'idempotency_key', 'TEXT');
addCol('outbox', 'internet_message_id', 'TEXT');
addCol('outbox', 'bounce_reason', 'TEXT');
addCol('outbox', 'bounced_at', 'TEXT');
addCol('outbox', 'retry_count', 'INTEGER DEFAULT 0');
addCol('outbox', 'updated_at', 'TEXT');

db.exec(`
CREATE TABLE IF NOT EXISTS reminder_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  envelope_id TEXT NOT NULL REFERENCES envelopes(id) ON DELETE CASCADE,
  recipient_id TEXT NOT NULL,
  reminder_key TEXT NOT NULL UNIQUE,
  reason TEXT,
  sent_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_outbox_idempotency ON outbox(idempotency_key) WHERE idempotency_key IS NOT NULL;
`);

// Backfill legacy outbox statuses cleanly
db.exec("UPDATE outbox SET status = CASE WHEN delivered = 1 THEN 'delivered' WHEN error IS NOT NULL AND error != '' THEN 'failed' ELSE 'queued' END WHERE status IS NULL OR status = '' OR (status = 'queued' AND (delivered = 1 OR (error IS NOT NULL AND error != '')))");

export const now = () => new Date().toISOString();

export function tx(fn) {
  db.exec('BEGIN');
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
}
