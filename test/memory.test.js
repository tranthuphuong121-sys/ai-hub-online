import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-memory-'));
process.env.AIHUB_DATA = path.join(fixture, 'data');
const { db, run, saveSettings } = await import('../src/db.js');
const { seedAgents } = await import('../src/registry.js');
const { PROVIDERS } = await import('../src/providers.js');
const CHAT = await import('../src/chat.js');
const MEM = await import('../src/memory.js');

seedAgents();
run("UPDATE agents SET status = 'missing'");
run("UPDATE agents SET status = 'connected' WHERE id = 'chatgpt'");
const original = PROVIDERS['codex-cli'].run;
const prompts = [];
let reply = 'Được.';
PROVIDERS['codex-cli'].run = async (agent, o) => { prompts.push(o.prompt); return { ok: true, text: reply }; };
after(() => { PROVIDERS['codex-cli'].run = original; db.close(); fs.rmSync(fixture, { recursive: true, force: true }); });
const waitFor = async (fn, ms = 2000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = fn(); if (v) return v; await delay(10); } throw new Error('hết giờ chờ'); };

test('nhận ra lời "hãy nhớ / từ nay", bỏ qua câu thường', () => {
  assert.deepEqual(MEM.detectExplicit('Hãy nhớ là công ty tôi tên Đông Á.'), ['công ty tôi tên Đông Á']);
  assert.deepEqual(MEM.detectExplicit('Ghi nhớ: báo cáo luôn có bảng tổng hợp'), ['báo cáo luôn có bảng tổng hợp']);
  assert.deepEqual(MEM.detectExplicit('Từ nay trả lời ngắn gọn bằng tiếng Việt'), ['Từ nay trả lời ngắn gọn bằng tiếng Việt']);
  assert.deepEqual(MEM.detectExplicit('Bạn có nhớ hôm qua mình nói gì không?'), []);
  assert.deepEqual(MEM.detectExplicit('Viết hàm tính tổng'), []);
  assert.deepEqual(MEM.detectExplicit('Hãy nhớ mật khẩu: abc12345'), [], 'không nhớ bí mật');
});

test('chặn bí mật, trùng lặp, quá dài', () => {
  for (const s of ['API key là sk-abcdefghijklmnop1234', 'mật khẩu: hunter22', 'thẻ 4111 1111 1111 1111', 'AIzaSyD-abcdefghijklmnopqrstuvwx'])
    assert.throws(() => MEM.add(s), /bí mật/, s);
  const a = MEM.add('Gửi báo cáo vào sáng thứ Hai');
  const b = MEM.add('gửi báo cáo vào sáng thứ hai.');
  assert.equal(a.id, b.id);
  assert.throws(() => MEM.add('x'.repeat(301)), /tối đa 300/);
  MEM.remove(a.id);
});

test('tách khối ghi-nho khỏi câu trả lời AI', () => {
  const r = MEM.extract('Đã hiểu.\n\n```ghi-nho\n- Công ty dùng Excel 2019\n- mật khẩu: 123456\n```');
  assert.equal(r.text, 'Đã hiểu.');
  assert.deepEqual(r.items, ['Công ty dùng Excel 2019']);
  assert.deepEqual(MEM.extract('Không có gì').items, []);
});

test('Chat: AI đề xuất → chờ chọn; "hãy nhớ" → nhớ ngay; điều đã nhớ vào lời nhắc lượt sau', async () => {
  saveSettings({ memoryMode: 'ask' });
  reply = 'Vâng, tôi sẽ dùng Excel.\n```ghi-nho\n- Phòng kế toán dùng Excel 2019\n```';
  const s1 = CHAT.send('general', 'Phòng kế toán bên mình dùng Excel 2019 nhé', {}, { agentId: 'chatgpt' });
  const ans = await waitFor(() => CHAT.history('general').find((m) => m.meta.sourceId === s1.id && m.author === 'chatgpt'));
  assert.equal(ans.content, 'Vâng, tôi sẽ dùng Excel.', 'khối ghi-nho không hiện ra cho người dùng');
  assert.match(prompts.at(-1), /```ghi-nho/, 'AI được hướng dẫn đề xuất ghi nhớ');
  const [pid] = ans.meta.memoryIds;
  assert.equal(MEM.list({ status: 'pending' })[0].id, pid);
  assert.doesNotMatch(MEM.context(), /Excel 2019/, 'chưa chọn Nhớ thì AI chưa dùng');

  reply = 'Đã ghi nhận.';
  const s2 = CHAT.send('general', 'Hãy nhớ là tôi tên Trang, làm kế toán.', {}, { agentId: 'chatgpt' });
  const userMsg = CHAT.history('general').find((m) => m.id === s2.id);
  assert.equal(userMsg.meta.userMemoryIds.length, 1);
  assert.equal(MEM.list({ status: 'active' })[0].content, 'tôi tên Trang, làm kế toán');

  MEM.update(pid, { status: 'active' });
  await waitFor(() => CHAT.history('general').find((m) => m.meta.sourceId === s2.id && m.author === 'chatgpt'));
  CHAT.send('general', 'Lập báo cáo tháng', {}, { agentId: 'chatgpt' });
  await waitFor(() => prompts.at(-1)?.includes('Lập báo cáo tháng'));
  assert.match(prompts.at(-1), /ĐIỀU GIÁM ĐỐC MUỐN CẢ ĐỘI GHI NHỚ[\s\S]*tôi tên Trang[\s\S]*Excel 2019|ĐIỀU GIÁM ĐỐC MUỐN CẢ ĐỘI GHI NHỚ[\s\S]*Excel 2019[\s\S]*tôi tên Trang/);

  MEM.update(pid, { status: 'disabled' });
  assert.doesNotMatch(MEM.context(), /Excel 2019/, 'tắt thì AI không dùng');
});

test('chế độ tự động lưu và tắt', async () => {
  saveSettings({ memoryMode: 'auto' });
  assert.equal(MEM.propose(['Họp giao ban 8 giờ thứ Hai']).length, 1);
  assert.match(MEM.context(), /Họp giao ban/);
  saveSettings({ memoryMode: 'off' });
  assert.equal(MEM.instruction(), '');
  assert.deepEqual(MEM.propose(['Điều mới']), []);
  assert.equal(MEM.rememberExplicit('Hãy nhớ: hạn nộp thuế ngày 20').length, 1, 'người dùng nói rõ thì vẫn nhớ');
  saveSettings({ memoryMode: 'ask' });
});
