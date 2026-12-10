import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.AIHUB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-tools-'));
await import('../src/chat.js');
const TOOLS = await import('../src/tools-suite.js');
const SCHED = await import('../src/schedules.js');
const MEM = await import('../src/memory.js');

test('extractYoutubeId và parseYoutubeCaptionXml tách đúng ID video và phụ đề', () => {
  assert.equal(TOOLS.extractYoutubeId('Tóm tắt giúp mình https://www.youtube.com/watch?v=dQw4w9WgXcQ nhé'), 'dQw4w9WgXcQ');
  assert.equal(TOOLS.extractYoutubeId('https://youtu.be/abcDEF12345'), 'abcDEF12345');
  assert.equal(TOOLS.extractYoutubeId('https://youtube.com/shorts/xyz98765432'), 'xyz98765432');
  assert.equal(TOOLS.extractYoutubeId('không có link'), null);

  const xml = '<transcript><text start="0">Xin ch&agrave;o</text><text start="2">AI Hub &amp; b&#7841;n</text></transcript>';
  const parsed = TOOLS.parseYoutubeCaptionXml(xml);
  assert.ok(parsed.includes('AI Hub & bạn'));
});

test('parsePriceThreshold hiểu chuẩn 1.250.000đ, 1,5 triệu, 250k', () => {
  assert.equal(TOOLS.parsePriceThreshold('1.250.000đ'), 1250000);
  assert.equal(TOOLS.parsePriceThreshold('1,5 triệu'), 1500000);
  assert.equal(TOOLS.parsePriceThreshold('250k'), 250000);
  assert.equal(TOOLS.parsePriceThreshold('2 tỷ'), 2000000000);
});

test('getToolToggles / setToolToggle bật tắt từng công cụ', () => {
  const before = TOOLS.getToolToggles();
  assert.ok(before.some((t) => t.key === 'youtube' && t.enabled === true));
  TOOLS.setToolToggle('youtube', false);
  assert.equal(TOOLS.isToolEnabled('youtube'), false);
  TOOLS.setToolToggle('youtube', true);
  assert.equal(TOOLS.isToolEnabled('youtube'), true);
});

test('web_watchers CRUD thêm và xóa trang theo dõi', () => {
  const w = TOOLS.addWatcher({ title: 'Thuế VN', url: 'https://gdt.gov.vn', keyword: 'Thông tư', maxPrice: '1,5 triệu', intervalMin: 30 });
  assert.ok(w.id.startsWith('ww_'));
  assert.equal(w.max_price, 1500000);
  assert.ok(TOOLS.listWatchers().some((x) => x.id === w.id));
  TOOLS.deleteWatcher(w.id);
  assert.ok(!TOOLS.listWatchers().some((x) => x.id === w.id));
});

test('tryCreateScheduleFromChat tạo lịch hàng ngày và nhắc một lần từ câu tiếng Việt', () => {
  const r1 = TOOLS.tryCreateScheduleFromChat('đặt lịch 17:00 hàng ngày báo cáo công nợ');
  assert.ok(r1 && r1.ok && r1.id);
  const r2 = TOOLS.tryCreateScheduleFromChat('nhắc 8h30 sáng mai nộp tờ khai thuế');
  assert.ok(r2 && r2.ok && r2.id);
  SCHED.deleteSchedule(r1.id);
  SCHED.deleteSchedule(r2.id);
});

test('tryMemoryCommandFromChat xem và xóa trí nhớ bằng lời trong Chat', () => {
  const saved = MEM.add('Khách hàng AMC luôn xuất hóa đơn vào ngày 25', { origin: 'user', status: 'active' });
  const view = TOOLS.tryMemoryCommandFromChat('xem ghi nhớ');
  assert.ok(view && view.ok && view.message.includes('Khách hàng AMC'));
  const del = TOOLS.tryMemoryCommandFromChat('quên ghi nhớ về Khách hàng AMC');
  assert.ok(del && del.ok && del.message.includes('Đã xóa'));
  assert.ok(!MEM.list({ status: 'active' }).some((m) => m.id === saved.id));
});
