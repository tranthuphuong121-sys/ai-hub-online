import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-dsheets-'));
process.env.AIHUB_DATA = path.join(fixture, 'data');
const { db, run } = await import('../src/db.js');
await import('../src/zalo-personal.js');
const DAILY = await import('../src/daily-sheets.js');

after(() => {
  db.close();
  fs.rmSync(fixture, { recursive: true, force: true });
});

test('pushDailyMessagesToSheets gom cả Zalo + Chat, tự tạo file/tab mới và chống ghi trùng trong ngày', async () => {
  const day = DAILY.formatDayInfo('2026-12-17');
  const t1 = day.startMs + 8 * 3600000;
  const t2 = day.startMs + 9 * 3600000;

  run('INSERT INTO zalo_personal_msgs (msg_id, thread_id, thread_type, sender_id, sender_name, content, ts) VALUES (?,?,?,?,?,?,?)',
    'm1', 'g1', 1, 'u1', 'Kỹ sư A', 'Đã tập kết xong thép đợt 2', t1);
  run('INSERT INTO chats (channel, author, content, created_at) VALUES (?,?,?,?)',
    'general', 'user', 'Tổng hợp báo cáo sáng nay', t2);
  run('INSERT INTO chats (channel, author, content, created_at) VALUES (?,?,?,?)',
    'connectors', 'system', 'Log nội bộ không được đẩy', t2 + 1000);

  const calls = [];
  const sheets = ['Sheet1'];
  const execRead = async () => ({ data: { sheet_names: [...sheets] } });
  const execNow = async (slug, args) => {
    calls.push({ slug, args });
    if (slug === 'GOOGLESHEETS_CREATE_GOOGLE_SHEET1') return { spreadsheetId: 'sheet_new_123456' };
    if (slug === 'GOOGLESHEETS_ADD_SHEET' && args?.title) sheets.push(args.title);
    return { ok: true };
  };

  const r1 = await DAILY.pushDailyMessagesToSheets(
    { date: '2026-12-17', mode: 'tab_per_day', sources: ['zalo', 'chat'] },
    { execRead, execNow, threadNames: new Map([['g1', 'Nhóm Kỹ sư']]) },
  );
  assert.equal(r1.count, 2);
  assert.equal(r1.tabName, '17-12-2026');
  assert.equal(r1.spreadsheetId, 'sheet_new_123456');
  assert.equal(calls[0].slug, 'GOOGLESHEETS_CREATE_GOOGLE_SHEET1');
  assert.equal(calls[1].slug, 'GOOGLESHEETS_ADD_SHEET');
  assert.equal(calls[2].slug, 'GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND');
  assert.equal(calls[2].args.values.length, 3); // 1 header + 2 rows
  assert.equal(calls[2].args.values[1][0], 'Zalo cá nhân');
  assert.equal(calls[2].args.values[2][0], 'Chat AI Hub');

  // Chạy lại cùng ngày khi chưa có tin mới -> bỏ qua, không ghi trùng
  const r2 = await DAILY.pushDailyMessagesToSheets(
    { date: '2026-12-17', mode: 'tab_per_day', sources: ['zalo', 'chat'] },
    { execRead, execNow, threadNames: new Map([['g1', 'Nhóm Kỹ sư']]) },
  );
  assert.equal(r2.skipped, true);
  assert.equal(r2.count, 0);

  // Có thêm 1 tin mới -> chỉ ghi nối tiếp đúng 1 dòng (không lặp header)
  run('INSERT INTO zalo_personal_msgs (msg_id, thread_id, thread_type, sender_id, sender_name, content, ts) VALUES (?,?,?,?,?,?,?)',
    'm2', 'g1', 1, 'u2', 'Kỹ sư B', 'Chiều nay nghiệm thu móng', t2 + 3600000);
  const r3 = await DAILY.pushDailyMessagesToSheets(
    { date: '2026-12-17', mode: 'tab_per_day', sources: ['zalo', 'chat'] },
    { execRead, execNow, threadNames: new Map([['g1', 'Nhóm Kỹ sư']]) },
  );
  assert.equal(r3.count, 1);
  const lastAppend = calls.at(-1);
  assert.equal(lastAppend.args.values.length, 1);
  assert.equal(lastAppend.args.values[0][4], 'Chiều nay nghiệm thu móng');
});
