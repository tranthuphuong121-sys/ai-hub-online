import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { needsWebSearch, parseDuckDuckGoHtml } from '../src/web-search.js';
import { extractTextFromBuffer } from '../src/file-extract.js';
import { needsLocalFoldersContext } from '../src/folder-watch.js';

test('needsWebSearch và parseDuckDuckGoHtml nhận diện truy vấn & phân tích kết quả tìm kiếm', () => {
  assert.equal(needsWebSearch('tra cứu tỷ giá USD hôm nay'), true);
  assert.equal(needsWebSearch('tìm web thông tư thuế mới nhất'), true);
  assert.equal(needsWebSearch('chào buổi sáng'), false);

  const html = `<div class="result"><a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fthuvienphapluat.vn%2Fvan-ban">Thông tư 99/2026 về thuế</a><a class="result__snippet">Hướng dẫn mới nhất về hóa đơn điện tử.</a></div>`;
  const items = parseDuckDuckGoHtml(html, 5);
  assert.equal(items.length, 1);
  assert.equal(items[0].url, 'https://thuvienphapluat.vn/van-ban');
  assert.ok(items[0].title.includes('Thông tư 99/2026'));
});

test('extractTextFromBuffer hỗ trợ ảnh OCR và tệp PDF với đường dẫn lưu trữ', () => {
  const img = extractTextFromBuffer('unc-vietinbank.jpg', Buffer.from([0xff, 0xd8, 0xff]), 12000, 'D:\\uploads\\unc.jpg');
  assert.equal(img.kind, 'image');
  assert.ok(img.text.includes('D:\\uploads\\unc.jpg'));

  const pdf = extractTextFromBuffer('hoa-don.pdf', Buffer.from('%PDF-1.4\nstream\n(Hoa don so 12345) Tj\nendstream'), 12000, 'D:\\uploads\\hd.pdf');
  assert.equal(pdf.kind, 'pdf');
  assert.ok(pdf.text.includes('Hoa don so 12345'));
});

test('needsLocalFoldersContext nhận diện yêu cầu đọc Excel/hồ sơ trên máy', () => {
  assert.equal(needsLocalFoldersContext('đối chiếu file excel trong thư mục hồ sơ trên máy'), true);
  assert.equal(needsLocalFoldersContext('kể chuyện cười đi'), false);
});
