import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

test('SQLite configures the busy timeout, WAL and foreign keys', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-db-'));
  const previousDataDir = process.env.AIHUB_DATA;
  process.env.AIHUB_DATA = dataDir;
  t.after(() => {
    if (previousDataDir === undefined) {
      delete process.env.AIHUB_DATA;
    } else {
      process.env.AIHUB_DATA = previousDataDir;
    }
    fs.rmSync(dataDir, { recursive: true, force: true });
  });

  const { db, BUSY_TIMEOUT_MS } = await import('../src/db.js');
  try {
    const { timeout } = db.prepare('PRAGMA busy_timeout').get();
    assert.equal(timeout, BUSY_TIMEOUT_MS);
    assert.ok(timeout >= 5000);
    assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'wal');
    assert.equal(db.prepare('PRAGMA foreign_keys').get().foreign_keys, 1);
  } finally {
    db.close();
  }
});
