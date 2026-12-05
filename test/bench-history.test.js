import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { benchmarkHistory } from '../scripts/bench-history.js';

test('đo thời gian truy vấn trên DB tạm có 300 tin', (t) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'aihub-bench-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const dbPath = path.join(dir, 'aihub.db');
  const db = new DatabaseSync(dbPath);
  try {
    db.exec(`
      CREATE TABLE chats (id INTEGER PRIMARY KEY, channel TEXT, author TEXT, content TEXT, meta TEXT, created_at INTEGER);
      CREATE INDEX ix_chats_channel ON chats(channel);
      WITH RECURSIVE ids(id) AS (SELECT 1 UNION ALL SELECT id + 1 FROM ids WHERE id < 300)
      INSERT INTO chats SELECT id, 'general', 'user', 'Tin kiểm thử', '{}', id FROM ids;
    `);
    const result = benchmarkHistory({ dbPath, runs: 5 });
    assert.equal(result.totalChats, 300);
    assert.deepEqual(result.chatsPerChannel, [{ channel: 'general', count: 300 }]);
    assert.equal(result.channel, 'general');
    assert.ok(Number.isFinite(result.historyPage200.p50Ms) && result.historyPage200.p50Ms >= 0);
    assert.ok(Number.isFinite(result.searchPage20.p95Ms) && result.searchPage20.p95Ms >= 0);
    assert.match(result.note, /bỏ JOIN/);

    db.exec('CREATE TABLE chat_work_orders (message_id INTEGER PRIMARY KEY, project_id TEXT)');
    const withOrders = benchmarkHistory({ dbPath, runs: 5 });
    assert.equal(withOrders.totalChats, 300);
    assert.ok(Number.isFinite(withOrders.historyPage200.p50Ms) && withOrders.historyPage200.p50Ms >= 0);
    assert.equal(withOrders.note, undefined);
  } finally {
    db.close();
  }
});
