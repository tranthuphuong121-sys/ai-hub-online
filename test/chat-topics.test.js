import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.AIHUB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-topics-'));
const { pickTopics } = await import('../src/chat-topics.js');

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
