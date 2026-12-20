import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { db, DATA_DIR, UPLOAD_DIR, OUTPUT_DIR, ATTACH_DIR, now } from './db.js';

export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const sha256Hex = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function collectDirFiles(baseDir, relPrefix) {
  const files = [];
  if (!fs.existsSync(baseDir)) return files;
  for (const name of fs.readdirSync(baseDir)) {
    const full = path.join(baseDir, name);
    const st = fs.statSync(full);
    if (!st.isFile()) continue;
    const data = fs.readFileSync(full);
    files.push({
      path: `${relPrefix}/${name}`,
      size: data.length,
      sha256: sha256Hex(data),
      data_b64: data.toString('base64'),
    });
  }
  return files;
}

/**
 * Creates a hot, consistent, integrity-verified snapshot of the entire PinkySign
 * practice state: SQLite DB (via atomic VACUUM INTO), uploads, completed signed PDFs,
 * attachments, and signing certificates. Compressed as .pinkbackup.gz.
 */
export function createBackupSnapshot({ saveToDisk = true, label = 'manual' } = {}) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const tmpDb = path.join(BACKUP_DIR, `.tmp-${stamp}-${crypto.randomBytes(4).toString('hex')}.db`);

  try {
    // Atomic consistent snapshot safe under WAL mode
    db.exec(`VACUUM INTO '${tmpDb.replace(/'/g, "''")}'`);
    const dbBuf = fs.readFileSync(tmpDb);

    const counts = {
      users: db.prepare('SELECT count(*) n FROM users').get().n,
      client_entities: db.prepare('SELECT count(*) n FROM client_entities').get().n,
      envelopes: db.prepare('SELECT count(*) n FROM envelopes').get().n,
      envelope_documents: db.prepare('SELECT count(*) n FROM envelope_documents').get().n,
      recipients: db.prepare('SELECT count(*) n FROM recipients').get().n,
      fields: db.prepare('SELECT count(*) n FROM fields').get().n,
      events: db.prepare('SELECT count(*) n FROM events').get().n,
      attachments: db.prepare('SELECT count(*) n FROM attachments').get().n,
      contacts: db.prepare('SELECT count(*) n FROM contacts').get().n,
      outbox: db.prepare('SELECT count(*) n FROM outbox').get().n,
    };

    const files = [
      ...collectDirFiles(UPLOAD_DIR, 'uploads'),
      ...collectDirFiles(OUTPUT_DIR, 'completed'),
      ...collectDirFiles(ATTACH_DIR, 'attachments'),
      ...collectDirFiles(path.join(DATA_DIR, 'certs'), 'certs'),
    ];

    const payload = {
      format: 'pinkysign-backup-v1',
      created_at: now(),
      label,
      counts,
      database: {
        filename: 'inksign.db',
        size: dbBuf.length,
        sha256: sha256Hex(dbBuf),
        data_b64: dbBuf.toString('base64'),
      },
      files,
    };

    const jsonBuf = Buffer.from(JSON.stringify(payload), 'utf8');
    const manifestSha = sha256Hex(jsonBuf);
    const gzBuf = zlib.gzipSync(jsonBuf, { level: 6 });

    const filename = `pinkysign-backup-${stamp}-${label}.pinkbackup.gz`;
    let savedPath = null;
    if (saveToDisk) {
      savedPath = path.join(BACKUP_DIR, filename);
      fs.writeFileSync(savedPath, gzBuf, { mode: 0o600 });
      pruneOldBackups(14);
    }

    return {
      filename,
      savedPath,
      sizeBytes: gzBuf.length,
      manifestSha256: manifestSha,
      counts,
      fileCount: files.length,
      created_at: payload.created_at,
      buffer: gzBuf,
    };
  } finally {
    if (fs.existsSync(tmpDb)) fs.unlinkSync(tmpDb);
  }
}

export function pruneOldBackups(keep = 14) {
  if (!fs.existsSync(BACKUP_DIR)) return;
  const items = fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.pinkbackup.gz'))
    .map((f) => ({ name: f, full: path.join(BACKUP_DIR, f), mtime: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
    .sort((a, b) => b.mtime - a.mtime);
  for (const old of items.slice(keep)) {
    try { fs.unlinkSync(old.full); } catch {}
  }
}

export function listBackups() {
  if (!fs.existsSync(BACKUP_DIR)) return [];
  return fs.readdirSync(BACKUP_DIR)
    .filter((f) => f.endsWith('.pinkbackup.gz'))
    .map((f) => {
      const full = path.join(BACKUP_DIR, f);
      const st = fs.statSync(full);
      return { filename: f, size_bytes: st.size, created_at: st.mtime.toISOString() };
    })
    .sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

/**
 * Verifies a .pinkbackup.gz archive's cryptographic checksums WITHOUT mutating live data,
 * OR restores it cleanly into a targetDataDir (defaults to DATA_DIR for live restore, or a
 * staging directory for automated disaster-recovery verification tests!).
 */
export function restoreBackupSnapshot(gzBuf, { targetDataDir = DATA_DIR, dryRun = false } = {}) {
  const jsonBuf = zlib.gunzipSync(gzBuf);
  const payload = JSON.parse(jsonBuf.toString('utf8'));
  if (payload.format !== 'pinkysign-backup-v1' || !payload.database?.data_b64) {
    throw new Error('Invalid backup archive format');
  }

  // 1. Verify database checksum before touching disk
  const dbBuf = Buffer.from(payload.database.data_b64, 'base64');
  if (sha256Hex(dbBuf) !== payload.database.sha256) {
    throw new Error('Backup database checksum verification failed');
  }

  // 2. Verify every single file checksum before touching disk
  const verifiedFiles = [];
  for (const f of payload.files || []) {
    if (f.path.includes('..') || path.isAbsolute(f.path)) throw new Error(`Unsafe path in backup: ${f.path}`);
    const data = Buffer.from(f.data_b64, 'base64');
    if (sha256Hex(data) !== f.sha256) throw new Error(`Checksum mismatch on file ${f.path}`);
    verifiedFiles.push({ relPath: f.path, data, sha256: f.sha256 });
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      created_at: payload.created_at,
      counts: payload.counts,
      fileCount: verifiedFiles.length,
    };
  }

  // 3. Write restored files & SQLite DB cleanly into targetDataDir
  const dirs = ['uploads', 'completed', 'attachments', 'certs'];
  for (const d of dirs) fs.mkdirSync(path.join(targetDataDir, d), { recursive: true });

  // Restore files
  for (const vf of verifiedFiles) {
    const dest = path.join(targetDataDir, ...vf.relPath.split('/'));
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, vf.data);
  }

  const destDbPath = path.join(targetDataDir, 'inksign.db');
  const stagingDbPath = path.join(targetDataDir, `.restore-${Date.now()}.db`);
  fs.writeFileSync(stagingDbPath, dbBuf);

  // Validate restored SQLite integrity & row counts on staging DB before swapping
  const checkDb = new DatabaseSync(stagingDbPath);
  const integrity = checkDb.prepare('PRAGMA integrity_check').get()?.integrity_check;
  const restoredCounts = {
    users: checkDb.prepare('SELECT count(*) n FROM users').get().n,
    client_entities: checkDb.prepare('SELECT count(*) n FROM client_entities').get().n,
    envelopes: checkDb.prepare('SELECT count(*) n FROM envelopes').get().n,
    envelope_documents: checkDb.prepare('SELECT count(*) n FROM envelope_documents').get().n,
    recipients: checkDb.prepare('SELECT count(*) n FROM recipients').get().n,
    fields: checkDb.prepare('SELECT count(*) n FROM fields').get().n,
    events: checkDb.prepare('SELECT count(*) n FROM events').get().n,
    attachments: checkDb.prepare('SELECT count(*) n FROM attachments').get().n,
    contacts: checkDb.prepare('SELECT count(*) n FROM contacts').get().n,
    outbox: checkDb.prepare('SELECT count(*) n FROM outbox').get().n,
  };
  checkDb.close();

  if (integrity !== 'ok') {
    fs.unlinkSync(stagingDbPath);
    throw new Error(`SQLite integrity_check failed: ${integrity}`);
  }

  if (path.resolve(targetDataDir) === path.resolve(DATA_DIR)) {
    // Live in-process restore: copy all tables atomically from stagingDb into open DB
    const esc = stagingDbPath.replace(/'/g, "''");
    db.exec('PRAGMA foreign_keys = OFF;');
    try {
      db.exec(`ATTACH DATABASE '${esc}' AS restored_src;`);
      db.exec('BEGIN;');
      const tables = [
        'users', 'client_entities', 'envelopes', 'envelope_documents',
        'recipients', 'fields', 'attachments', 'events',
        'contacts', 'api_keys', 'outbox', 'bundle_templates', 'bundle_tags', 'reminder_log',
      ];
      for (const tbl of tables) {
        const exists = db.prepare("SELECT 1 FROM restored_src.sqlite_master WHERE type='table' AND name=?").get(tbl);
        if (!exists) continue;
        const srcCols = db.prepare(`PRAGMA restored_src.table_info(${tbl})`).all().map((c) => c.name);
        const dstCols = db.prepare(`PRAGMA main.table_info(${tbl})`).all().map((c) => c.name);
        const common = srcCols.filter((c) => dstCols.includes(c));
        if (!common.length) continue;
        db.exec(`DELETE FROM main.${tbl};`);
        const colList = common.map((c) => `"${c}"`).join(', ');
        db.exec(`INSERT INTO main.${tbl} (${colList}) SELECT ${colList} FROM restored_src.${tbl};`);
      }
      db.exec('COMMIT;');
      db.exec('DETACH DATABASE restored_src;');
    } catch (e) {
      try { db.exec('ROLLBACK;'); } catch {}
      try { db.exec('DETACH DATABASE restored_src;'); } catch {}
      throw e;
    } finally {
      db.exec('PRAGMA foreign_keys = ON;');
      if (fs.existsSync(stagingDbPath)) fs.unlinkSync(stagingDbPath);
    }
  } else {
    fs.renameSync(stagingDbPath, destDbPath);
  }

  // Rewrite file_path / completed_path if restored into a different directory
  if (path.resolve(targetDataDir) !== path.resolve(DATA_DIR)) {
    const rdb = new DatabaseSync(destDbPath);
    const updDir = path.join(targetDataDir, 'uploads');
    const outDir = path.join(targetDataDir, 'completed');
    const attDir = path.join(targetDataDir, 'attachments');
    for (const e of rdb.prepare('SELECT id, file_path, completed_path FROM envelopes').all()) {
      const nf = e.file_path ? path.join(updDir, path.basename(e.file_path)) : e.file_path;
      const nc = e.completed_path ? path.join(outDir, path.basename(e.completed_path)) : e.completed_path;
      rdb.prepare('UPDATE envelopes SET file_path = ?, completed_path = ? WHERE id = ?').run(nf, nc, e.id);
    }
    for (const d of rdb.prepare('SELECT id, file_path FROM envelope_documents').all()) {
      rdb.prepare('UPDATE envelope_documents SET file_path = ? WHERE id = ?').run(path.join(updDir, path.basename(d.file_path)), d.id);
    }
    for (const a of rdb.prepare('SELECT id, file_path FROM attachments').all()) {
      rdb.prepare('UPDATE attachments SET file_path = ? WHERE id = ?').run(path.join(attDir, path.basename(a.file_path)), a.id);
    }
    rdb.close();
  }

  return {
    ok: true,
    integrity,
    created_at: payload.created_at,
    expectedCounts: payload.counts,
    restoredCounts,
    fileCount: verifiedFiles.length,
    targetDataDir,
  };
}
