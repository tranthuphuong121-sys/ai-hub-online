import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const host = '127.0.0.1';
const token = 'chat-export-test-token';
const channel = 'thread:t1';
const vietnamese = 'Tiếng Việt có dấu: ắ ằ ẳ ẵ ặ ư ơ đ Đ';
const authorization = { Authorization: 'Bearer ' + token };
const root = fileURLToPath(new URL('../', import.meta.url));
let dataDir, child, closed, origin, expectedCount;

async function freePort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, host, resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve, reject) => {
    socket.close((error) => error ? reject(error) : resolve());
  });
  return port;
}

function seed() {
  const db = new DatabaseSync(path.join(dataDir, 'aihub.db'));
  try {
    db.exec('CREATE TABLE chats (id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT, author TEXT, content TEXT, meta TEXT, created_at INTEGER)');
    const insert = db.prepare('INSERT INTO chats (channel, author, content, meta, created_at) VALUES (?, ?, ?, ?, ?)');
    for (let i = 0; i < 250; i++) {
      insert.run(channel, 'user', i === 0 ? vietnamese : 'Tin ' + i, JSON.stringify({ index: i }), 1700000000000 + i);
    }
    insert.run('council', 'user', 'Tin Hội đồng', '{}', 1700000000000);
    insert.run('thread:t2', 'user', 'Tin hội thoại khác', '{}', 1700000000000);
    return db.prepare('SELECT COUNT(*) AS count FROM chats WHERE channel = ?').get(channel).count;
  } finally {
    db.close();
  }
}

before(async () => {
  dataDir = mkdtempSync(path.join(os.tmpdir(), 'aihub-chat-export-'));
  expectedCount = seed();
  const port = await freePort();
  origin = 'http://' + host + ':' + port;
  child = spawn(process.execPath, ['--no-warnings=ExperimentalWarning', 'src/server.js'], {
    cwd: root,
    env: { ...process.env, AIHUB_DATA: dataDir, PORT: String(port), HOST: host, AIHUB_TOKEN: token },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  let spawnError;
  child.stderr.setEncoding('utf8').on('data', (chunk) => { stderr += chunk; });
  child.on('error', (error) => { spawnError = error; });
  closed = new Promise((resolve) => child.once('close', resolve));
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    if (spawnError) throw spawnError;
    if (child.exitCode !== null || child.signalCode !== null) break;
    const response = await fetch(origin + '/api/chat/' + channel, {
      headers: authorization,
      signal: AbortSignal.timeout(500),
    }).catch(() => null);
    if (response?.ok) {
      await response.arrayBuffer();
      return;
    }
    await response?.body?.cancel();
    await delay(50);
  }
  assert.fail('Server không sẵn sàng. ' + stderr);
});

after(async () => {
  try {
    if (child) {
      child.kill();
      await closed;
    }
  } finally {
    if (dataDir) rmSync(dataDir, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('xuất toàn bộ lịch sử hội thoại dưới dạng tệp JSON UTF-8', async () => {
  const response = await fetch(origin + '/api/chat/' + channel + '/export', { headers: authorization });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  assert.match(response.headers.get('content-disposition'), /^attachment; filename="chat-thread_t1-\d{8}-\d{6}\.json"$/);
  const buffer = Buffer.from(await response.arrayBuffer());
  assert.notDeepEqual(buffer.subarray(0, 3), Buffer.from([0xef, 0xbb, 0xbf]));
  const body = JSON.parse(buffer.toString('utf8'));
  assert.equal(body.format, 'aihub-chat-export');
  assert.equal(body.version, 1);
  assert.equal(body.channel, channel);
  assert.equal(new Date(body.exportedAt).toISOString(), body.exportedAt);
  assert.equal(body.count, expectedCount);
  assert.equal(body.messages.length, expectedCount);
  assert.deepEqual(body.messages[0], {
    id: 1, author: 'user', content: vietnamese, meta: { index: 0 }, created_at: 1700000000000,
  });
  assert.deepEqual(body.messages.map((message) => message.id), Array.from({ length: expectedCount }, (_, i) => i + 1));
});

test('API xuất yêu cầu token và từ chối tên kênh không hợp lệ', async () => {
  const unauthorized = await fetch(origin + '/api/chat/' + channel + '/export');
  assert.equal(unauthorized.status, 401);
  await unauthorized.body.cancel();
  const invalid = await fetch(origin + '/api/chat/thread%3At1%21/export', { headers: authorization });
  assert.equal(invalid.status, 404);
  await invalid.body.cancel();
});
