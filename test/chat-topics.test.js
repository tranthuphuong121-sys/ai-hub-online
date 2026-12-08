import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.AIHUB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-topics-'));
const { pickTopics, classify, stats } = await import('../src/chat-topics.js');
const { run, now } = await import('../src/db.js');

test('xếp tin vào lĩnh vực theo từ khoá', () => {
  assert.deepEqual(pickTopics('tổng hợp công nợ phải thu tháng 11'), ['accounting']);
  assert.deepEqual(pickTopics('ai vẽ đẹp nhất hãy vẽ cho tôi 1 bức ảnh 12 con giáp'), ['creative']);
  assert.ok(pickTopics('soạn biên bản đối chiếu công nợ').includes('documentation'));
});

test('không khớp thì theo mục đang đứng, cuối cùng là Khác', () => {
  assert.deepEqual(pickTopics('xin chào'), ['other']);
  assert.deepEqual(pickTopics('xin chào', 'accounting'), ['accounting']);
  assert.deepEqual(pickTopics('xin chào', 'khong-co'), ['other']);
});

test('stats("all", 30) tổng hợp sơ đồ mạng nhện trên toàn bộ các kênh chat', () => {
  const ts = now();
  const r1 = run('INSERT INTO chats (channel, author, content, created_at) VALUES (?,?,?,?)', 'general', 'user', 'kiểm tra công nợ tháng 12', ts);
  classify(Number(r1.lastInsertRowid), 'kiểm tra công nợ tháng 12');
  const r2 = run('INSERT INTO chats (channel, author, content, created_at) VALUES (?,?,?,?)', 'thread:sched_demo', 'user', 'soạn báo cáo hợp đồng khách hàng', ts);
  classify(Number(r2.lastInsertRowid), 'soạn báo cáo hợp đồng khách hàng');

  const allStats = stats('all', 30);
  assert.ok(allStats.total >= 2);
  assert.ok(allStats.classified >= 2);
  const acc = allStats.topics.find((t) => t.key === 'accounting');
  const doc = allStats.topics.find((t) => t.key === 'documentation');
  assert.ok(acc && acc.count >= 1);
  assert.ok(doc && doc.count >= 1);
});
