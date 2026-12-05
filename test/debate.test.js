import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-debate-'));
process.env.AIHUB_DATA = path.join(fixture, 'data');
const { db, get, all, run, saveSettings } = await import('../src/db.js');
const { seedAgents, getAgent } = await import('../src/registry.js');
const { PROVIDERS } = await import('../src/providers.js');
const CHAT = await import('../src/chat.js');
const DEBATE = await import('../src/debate.js');
const O = await import('../src/orchestrator.js');

seedAgents();
const only = (...ids) => {
  run("UPDATE agents SET status = 'missing', cooldown_until = NULL");
  for (const id of ids) run("UPDATE agents SET status = 'connected', enabled = 1 WHERE id = ?", id);
};

const originals = Object.fromEntries(['codex-cli', 'claude-cli', 'gemini-api'].map((p) => [p, PROVIDERS[p].run]));
const calls = [];
let gate = null; // khi đặt: các lượt vòng 1 chờ tới khi mở cổng
const roundOf = (prompt) => Number(/VÒNG (\d)/.exec(prompt)?.[1] || 0);
const fakeRun = async (agent, options) => {
  const round = roundOf(options.prompt);
  calls.push({ agent: agent.id, round, prompt: options.prompt });
  if (round === 1 && gate) await gate.promise;
  if (round === 5) {
    return { ok: true, text: `Điểm đồng thuận: dùng SQLite.\nPhương án ưu tiên: A.\n\`\`\`json
{"recommended":"Phương án A","consensus":["dùng SQLite"],"disagreements":[],"unresolved":[],"actions":[{"title":"Viết module","goal":"Viết module A","acceptance":["test đạt"]}]}
\`\`\`` };
  }
  return { ok: true, text: `Ý kiến vòng ${round} của ${agent.id}` };
};
for (const p of Object.keys(originals)) PROVIDERS[p].run = fakeRun;

after(() => {
  for (const [p, fn] of Object.entries(originals)) PROVIDERS[p].run = fn;
  db.close();
  fs.rmSync(fixture, { recursive: true, force: true });
});

const waitStatus = async (id, statuses, ms = 3000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const d = DEBATE.view(id);
    if (statuses.includes(d.status)) return d;
    await delay(10);
  }
  throw new Error(`Hết giờ chờ trạng thái ${statuses} (đang ${DEBATE.view(id).status})`);
};
const council = () => CHAT.history('council');

test('hai tài khoản cùng mô hình không đủ để tranh luận', () => {
  only('chatgpt', 'codex-2');
  const r = CHAT.send('council', 'Chọn cơ sở dữ liệu nào?');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'need_two_models');
  assert.match(council().at(-1).content, /ít nhất 2 MÔ HÌNH/);
  assert.equal(DEBATE.active(), null);
});

test('mỗi mô hình một ghế; AI dạng API chỉ tham gia khi được bật', () => {
  only('chatgpt', 'codex-2', 'claude', 'gemini-api');
  const fams = DEBATE.pickMembers().map((a) => DEBATE.modelFamily(a));
  assert.deepEqual([...fams].sort(), ['Anthropic Claude', 'OpenAI GPT']);
  assert.equal(new Set(fams).size, fams.length);
  const withApi = DEBATE.pickMembers({ allowApi: true }).map((a) => DEBATE.modelFamily(a));
  assert.ok(withApi.includes('Google Gemini'));
});

test('tranh luận 5 vòng thật: can thiệp giữa vòng, chủ tọa công khai, kết luận → phê duyệt → không duyệt', async () => {
  only('chatgpt', 'claude');
  calls.length = 0;
  let open; gate = { promise: new Promise((r) => { open = r; }) };
  const r = CHAT.send('council', 'Nên dùng SQLite hay Postgres cho Hub?');
  assert.equal(r.ok, true);
  const id = r.debateId;
  await delay(20);
  assert.equal(DEBATE.view(id).round, 1);
  // Đang họp: tin nhắn mới là ý kiến Giám đốc, không mở cuộc họp mới
  const iv = CHAT.send('council', 'Ưu tiên chạy offline trên Windows');
  assert.equal(iv.intervention, true);
  assert.throws(() => DEBATE.start('Cuộc khác'), /Đang có một cuộc họp/);
  gate = null; open();
  const d = await waitStatus(id, ['completed', 'failed']);
  assert.equal(d.status, 'completed', d.error);
  // đủ 4 vòng thành viên × 2 + 1 lượt chủ tọa
  for (const round of [1, 2, 3, 4]) assert.equal(calls.filter((c) => c.round === round).length, 2, `vòng ${round}`);
  assert.equal(calls.filter((c) => c.round === 5).length, 1);
  // vòng 1 độc lập: không thấy ý kiến người khác; vòng 2 thấy ý kiến vòng 1 của người kia, và ý kiến Giám đốc
  const r1 = calls.find((c) => c.round === 1 && c.agent === 'claude');
  assert.doesNotMatch(r1.prompt, /Ý kiến vòng 1 của chatgpt/);
  const r2 = calls.find((c) => c.round === 2 && c.agent === 'claude');
  assert.match(r2.prompt, /Ý kiến vòng 1 của chatgpt/);
  assert.doesNotMatch(r2.prompt, /--- Claude[^\n]*:\nÝ kiến vòng 1 của claude/);
  assert.match(r2.prompt, /Ưu tiên chạy offline trên Windows/);
  // chủ tọa được công khai, kèm mô hình
  assert.ok(council().some((m) => m.author === 'system' && /^Chủ tọa: .+\[(Anthropic Claude|OpenAI GPT)/.test(m.content)));
  assert.ok(council().some((m) => m.meta.phase === 'verdict'));
  // kết luận có việc → phê duyệt debate_plan
  assert.ok(d.approval_id);
  const ap = get('SELECT * FROM approvals WHERE id = ?', d.approval_id);
  assert.equal(ap.kind, 'debate_plan');
  assert.equal(JSON.parse(ap.detail).actions[0].title, 'Viết module');
  await O.decideApproval(d.approval_id, 'reject');
  await delay(30);
  assert.match(council().at(-1).content, /không duyệt/);
  assert.equal(DEBATE.view(id).project_id, null);
  // biên bản
  const md = DEBATE.minutes(id, 'md');
  assert.match(md.filename, /\.md$/);
  for (const name of ['Quan điểm độc lập', 'Phản biện', 'Kiểm chứng', 'Hoàn thiện phương án', 'Tổng kết']) assert.match(md.content, new RegExp(name));
  assert.match(md.content, /Ưu tiên chạy offline/);
  assert.match(md.content, /Viết module/);
  const txt = DEBATE.minutes(id, 'txt');
  assert.match(txt.filename, /\.txt$/);
  assert.doesNotMatch(txt.content, /^#/m);
});

test('chế độ nhanh 3 vòng; tạm dừng, tổng kết ngay, dừng', async () => {
  only('chatgpt', 'claude');
  calls.length = 0;
  let open; gate = { promise: new Promise((r) => { open = r; }) };
  const { id } = DEBATE.start('Câu hỏi nhanh', { mode: 'quick' });
  await delay(20);
  DEBATE.control(id, 'pause');
  assert.equal(DEBATE.view(id).status, 'paused');
  gate = null; open();
  await delay(50);
  assert.equal(calls.filter((c) => c.round === 2).length, 0, 'tạm dừng: không sang vòng 2');
  DEBATE.control(id, 'summarize');
  const d = await waitStatus(id, ['completed', 'failed']);
  assert.equal(d.status, 'completed');
  assert.equal(calls.filter((c) => c.round === 2).length, 0, 'tổng kết ngay: bỏ vòng còn lại');
  assert.deepEqual(d.rounds.map((r) => r.n), [1, 2, 5]);

  const s = DEBATE.start('Cuộc họp bị dừng', { mode: 'full' });
  DEBATE.control(s.id, 'stop');
  await delay(50);
  assert.equal(DEBATE.view(s.id).status, 'stopped');
  assert.equal(calls.filter((c) => c.round === 5).length, 1, 'dừng: không tổng kết');
});

test('máy chủ khởi động lại: cuộc họp dang dở thành bị gián đoạn', () => {
  run(`INSERT INTO debates (id, topic, mode, status, round, members, created_at, updated_at) VALUES ('d_x','t','full','running',2,'[]',1,1)`);
  DEBATE.recover();
  assert.equal(DEBATE.view('d_x').status, 'interrupted');
  assert.equal(DEBATE.active(), null);
});

test('mỗi cuộc họp một mục: danh sách có số phát biểu, tin cũ tách riêng, xóa cuộc đã kết thúc', () => {
  const list = DEBATE.list();
  const done = list.find((d) => d.status === 'completed' && d.mode === 'full');
  assert.ok(done.entries >= 9, `số phát biểu ${done.entries}`);
  assert.equal(done.recommended, 'Phương án A');
  // tin trong kênh council đều gắn debateId, trừ thông báo không đủ mô hình
  const own = CHAT.history('council').filter((m) => m.meta.debateId === done.id);
  assert.ok(own.some((m) => m.meta.phase === 'topic'));
  assert.equal(DEBATE.legacyCount(), CHAT.history('council').filter((m) => !m.meta.debateId).length);
  // đang họp thì không xóa được
  run("INSERT INTO debates (id, topic, mode, status, round, members, created_at, updated_at) VALUES ('d_live','t','full','paused',1,'[]',1,1)");
  assert.throws(() => DEBATE.remove('d_live'), /đang diễn ra/);
  run("DELETE FROM debates WHERE id = 'd_live'");
  DEBATE.remove(done.id);
  assert.equal(DEBATE.view(done.id), null);
  assert.equal(CHAT.history('council').filter((m) => m.meta.debateId === done.id).length, 0);
  assert.equal(all('SELECT * FROM debate_entries WHERE debate_id = ?', done.id).length, 0);
});

test('không đủ mô hình: trả về lời giải thích để giao diện hiện', () => {
  only('chatgpt');
  const r = CHAT.send('council', 'Thử');
  assert.equal(r.ok, false);
  assert.match(r.message, /ít nhất 2 MÔ HÌNH/);
});
