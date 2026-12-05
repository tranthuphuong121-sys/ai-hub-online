import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.AIHUB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-img-'));
const { isImageRequest } = await import('../src/chat.js');

test('nhận ra yêu cầu tạo ảnh', () => {
  for (const t of ['ai vẽ đẹp nhất hãy vẽ cho tôi 1 bức ảnh 12 con giáp nối đuôi nhau', 'vẽ con mèo', 'Tạo ảnh bìa cho bài viết',
    'tạo cho tôi một tấm hình hoa sen', 'thiết kế logo công ty', 'draw a cat']) assert.ok(isImageRequest(t), t);
});

test('không nhầm câu hỏi thường', () => {
  for (const t of ['tổng hợp công nợ tháng 11', 'kiểm tra file excel giúp tôi', 'hướng dẫn cài đặt', 'vẻ đẹp của Hà Nội'])
    assert.equal(isImageRequest(t), false, t);
});
