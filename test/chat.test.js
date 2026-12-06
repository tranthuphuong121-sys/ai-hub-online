import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { after, test } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-test-'));
process.env.AIHUB_DATA = path.join(fixture, 'data');
const { db, get, run, saveSettings } = await import('../src/db.js');
const { writeSecret } = await import('../src/config.js');
const { seedAgents, getAgent } = await import('../src/registry.js');
const { PROVIDERS } = await import('../src/providers.js');
const CHAT = await import('../src/chat.js');
const CW = await import('../src/chat-workspace.js');
const { stats } = await import('../src/chat-topics.js');
const { onUpdate, setOwner } = await import('../src/integrations.js');
const O = await import('../src/orchestrator.js');

test('nghiệm thu riêng đầu ra giữ lệnh kiểm thử riêng và chỉ bỏ lệnh kế thừa', () => {
  const project = { test_command: 'gradlew.bat assembleDebug' };
  assert.equal(O.taskTestCommand(project, { test_command: '', result: {} }), project.test_command);
  assert.equal(O.taskTestCommand(project, { test_command: '', result: { testPolicy: 'review_only' } }), '');
  assert.equal(O.taskTestCommand(project, { test_command: 'npm test', result: { testPolicy: 'review_only' } }), 'npm test');
});

seedAgents();
run("UPDATE agents SET status = 'connected' WHERE id IN ('chatgpt','claude')");
const originalCodex = PROVIDERS['codex-cli'].run;
const originalClaude = PROVIDERS['claude-cli'].run;
const originalFetch = globalThis.fetch;
const calls = [];
const outgoing = [];
let pending = new Map();
const fakeRun = (agent, options) => {
  calls.push({ agent, ...options });
  const key = ['zalo-first', 'zalo-second', 'web-third'].find((text) => options.prompt.includes(text));
  if (key) return new Promise((resolve) => { pending.set(key, resolve); });
  return Promise.resolve({ ok: true, text: `Đã trả lời bằng ${agent.id}` });
};
PROVIDERS['codex-cli'].run = fakeRun;
PROVIDERS['claude-cli'].run = fakeRun;

after(() => {
  globalThis.fetch = originalFetch;
  PROVIDERS['codex-cli'].run = originalCodex;
  PROVIDERS['claude-cli'].run = originalClaude;
  db.close();
  fs.rmSync(fixture, { recursive: true, force: true });
});

test('chọn AI và model theo lượt, thống kê một câu hỏi ở nhiều lĩnh vực', async () => {
  const oldModel = getAgent('chatgpt').model;
  const sent = CHAT.send('general', '@claude Lập trình và kiểm thử', {}, { agentId: 'chatgpt', model: 'fixture-model-v1' });
  await delay(10);
  assert.equal(calls.at(-1).agent.id, 'chatgpt');
  assert.equal(calls.at(-1).agent.model, 'fixture-model-v1');
  assert.equal(getAgent('chatgpt').model, oldModel);
  assert.ok(CHAT.history('general').some((m) => m.meta.sourceId === sent.id && m.author === 'chatgpt'));
  assert.throws(() => CHAT.send('general', 'x', {}, { agentId: 'chatgpt', model: 'x&whoami' }), /Model/);
  const result = stats('general', 7, 'coding');
  assert.equal(result.total, 1);
  assert.equal(result.classified, 1);
  assert.equal(result.topics.find((topic) => topic.key === 'testing').percent, 100);
  assert.equal(result.messages[0].id, sent.id);
});

test('chỉ cấp đúng tệp, AI, thư mục và kênh, sau đó tiêu thụ hoặc thu hồi quyền', async (t) => {
  const root = path.join(fixture, 'Thư mục kiểm thử');
  const other = path.join(fixture, 'Thư mục khác');
  fs.mkdirSync(root);
  fs.mkdirSync(other);
  fs.writeFileSync(path.join(root, 'a.txt'), 'nội dung kiểm thử');
  fs.writeFileSync(path.join(root, 'b.txt'), 'tệp khác');
  fs.writeFileSync(path.join(other, 'a.txt'), 'ngoài phạm vi');
  const w = CW.registerWorkspace(root);
  const w2 = CW.registerWorkspace(other);
  assert.throws(() => CW.resolveFile(w, '../Thư mục khác/a.txt'), /ngoài/);
  const id = O.requestApproval(null, null, 'workspace_read', 'Đọc thử', {
    workspaceId: w.id, channel: 'general', agentId: 'chatgpt', once: true, file: 'a.txt',
  });
  await O.decideApproval(id, 'approve');
  const opts = { workspaceId: w.id, agentId: 'chatgpt', file: 'a.txt' };
  assert.throws(() => CHAT.send('general', 'đọc', {}, { ...opts, workspaceId: w2.id }), /Cần cấp quyền/);
  assert.throws(() => CHAT.send('general', 'đọc', {}, { ...opts, file: 'b.txt' }), /Cần cấp quyền/);
  assert.throws(() => CHAT.send('general', 'đọc', {}, { ...opts, agentId: 'claude' }), /Cần cấp quyền/);
  CHAT.send('general', 'đọc', {}, opts);
  assert.match(calls.at(-1).prompt, /nội dung kiểm thử/);
  assert.notEqual(calls.at(-1).cwd, root);
  assert.throws(() => CHAT.send('general', 'đọc', {}, opts), /Cần cấp quyền/);
  const grant = CW.grantRead(w.id, 'general', 'chatgpt', false, 'a.txt');
  CW.revokeGrant(grant.id);
  assert.throws(() => CHAT.send('general', 'đọc', {}, opts), /Cần cấp quyền/);
  const expiring = CW.grantRead(w.id, 'general', 'chatgpt', false, 'a.txt');
  run('UPDATE chat_workspace_grants SET expires_at = 0 WHERE id = ?', expiring.id);
  assert.throws(() => CHAT.send('general', 'đọc', {}, opts), /Cần cấp quyền/);
  await t.test('chặn liên kết trỏ ra thư mục khác', (linkTest) => {
    const link = path.join(root, 'linked');
    try {
      fs.symlinkSync(other, link, process.platform === 'win32' ? 'junction' : 'dir');
    } catch (error) {
      if (error.code === 'EPERM') return linkTest.skip('Môi trường không cấp quyền tạo liên kết');
      throw error;
    }
    assert.throws(() => CW.resolveFile(w, 'linked/a.txt'), /ngoài/);
  });
  CHAT.send('general', 'đọc thư mục mới', {}, { workspaceId: w2.id, agentId: 'chatgpt' });
  assert.doesNotMatch(calls.at(-1).prompt, /nội dung kiểm thử|@claude Lập trình/);
  await delay(10);
});

test('hai lượt Zalo và một lượt web đồng thời có địa chỉ trả lời độc lập', async () => {
  const update = (id, text, messageId, type = 'PRIVATE') => ({
    message: { message_id: messageId, text, chat: { id, chat_type: type } },
  });
  await onUpdate(update('u1', 'hello', 'seed'));
  await onUpdate(update('u2', 'hello', 'seed'));
  await onUpdate(update('group', 'hello', 'seed', 'group'));
  assert.throws(() => setOwner('group', true), /chat riêng/);
  setOwner('u1', true);
  setOwner('u2', true);
  const { config } = await import('../src/integrations.js');
  saveSettings({ connectors: { zalo: { ...config('zalo'), level: 'auto_owner' } } });
  writeSecret('ZALO_BOT_TOKEN', 'fixture-token');
  globalThis.fetch = async (_url, options) => {
    outgoing.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ ok: true, result: { message_id: 'sent' } }));
  };
  const first = update('u1', '@chatgpt zalo-first', 'msg');
  await onUpdate(first);
  await onUpdate(first);
  await onUpdate(update('u2', '@claude zalo-second', 'msg'));
  CHAT.send('general', 'web-third', {}, { agentId: 'chatgpt' });
  assert.equal(calls.filter((c) => c.prompt.includes('zalo-first')).length, 1);
  assert.equal(get("SELECT COUNT(*) n FROM chats WHERE channel = 'zalo:u1' AND content LIKE '%zalo-first%'").n, 1);
  for (const key of ['web-third', 'zalo-second', 'zalo-first']) pending.get(key)({ ok: true, text: key });
  await delay(15);
  assert.deepEqual(outgoing, [
    { chat_id: 'u2', text: 'zalo-second' },
    { chat_id: 'u1', text: 'zalo-first' },
  ]);
  pending = new Map();
});

test('tìm lịch sử theo kênh, thư mục và từ khóa nguyên văn, có phân trang', () => {
  const query = 'mức 100%_đã';
  for (let i = 0; i < 21; i++) CHAT.post('general', 'user', `${query} ${i}`);
  CHAT.post('general', 'user', 'mức 100xyđã');
  const workspaceMessage = CHAT.post('general', 'user', query, { workspaceId: 'fixture-workspace' });
  CHAT.post('agent:claude', 'user', query);
  CHAT.post('general', 'system', query);
  const first = CHAT.searchHistory('general', query);
  const next = CHAT.searchHistory('general', query, { before: first.before });
  assert.equal(first.messages.length, 20);
  assert.equal(next.messages.length, 1);
  assert.equal(next.before, null);
  assert.ok(first.messages.at(-1).id > next.messages[0].id);
  assert.deepEqual(CHAT.searchHistory('general', query, { workspaceId: 'fixture-workspace' }).messages.map((m) => m.id), [workspaceMessage]);
});

test('chuyển tin Chat thành một phiếu có AI, tiêu chí nghiệm thu và liên kết trở lại', async () => {
  const message = CHAT.post('general', 'user', 'Rà soát tài liệu dự án');
  const form = { title: 'Rà soát tài liệu', goal: 'Tóm tắt các điểm cần làm rõ',
    acceptance: 'Có căn cứ\nCó danh sách đề xuất', template: 'review', agentId: 'chatgpt' };
  assert.throws(() => CHAT.createWorkOrder('agent:claude', message, form), /tin nhắn/);
  const [project, duplicate] = await Promise.all([
    CHAT.createWorkOrder('general', message, form), CHAT.createWorkOrder('general', message, form),
  ]);
  O.setProjectState(project.id, 'pause');
  assert.equal(project.id, duplicate.id);
  assert.equal(project.level, 2);
  const task = O.loadTask(get('SELECT id FROM tasks WHERE project_id = ?', project.id).id);
  assert.equal(task.executor_id, 'chatgpt');
  assert.equal(task.pinned_executor, 1);
  assert.deepEqual(task.acceptance, ['Có căn cứ', 'Có danh sách đề xuất']);
  assert.equal(CHAT.history('general').find((row) => row.id === message).projectId, project.id);
  assert.equal(CHAT.createWorkOrder('general', message, form).id, project.id);
  await delay(70);
});

test('Chat đề xuất sửa một tệp, chỉ ghi khi duyệt và phát hiện bản tệp đã đổi', async () => {
  const root = path.join(fixture, 'Tệp đề xuất');
  fs.mkdirSync(root);
  const file = path.join(root, 'note.txt');
  fs.writeFileSync(file, 'Dòng đầu\r\nNội dung cũ\r\nDòng cuối');
  const w = CW.registerWorkspace(root);
  CW.grantRead(w.id, 'agent:chatgpt', 'chatgpt', false, 'note.txt');
  const options = { workspaceId: w.id, workspaceMode: 'propose', file: 'note.txt' };
  const propose = async (before, after) => {
    PROVIDERS['codex-cli'].run = async (_agent, call) => {
      assert.equal(call.mode, 'read');
      return { ok: true, text: JSON.stringify({ before, after, summary: 'Đổi một đoạn' }) };
    };
    CHAT.send('agent:chatgpt', 'Sửa đoạn đã chọn', {}, options);
    await delay(10);
    return get("SELECT id FROM approvals WHERE kind = 'workspace_edit' ORDER BY id DESC LIMIT 1").id;
  };
  try {
    const first = await propose('Nội dung cũ', 'Nội dung mới');
    assert.match(fs.readFileSync(file, 'utf8'), /Nội dung cũ/);
    await O.decideApproval(first, 'approve');
    assert.equal(fs.readFileSync(file, 'utf8'), 'Dòng đầu\r\nNội dung mới\r\nDòng cuối');
    const second = await propose('Nội dung mới', 'Bản do AI đề xuất');
    fs.appendFileSync(file, '\r\nSửa ngoài Hub');
    await assert.rejects(O.decideApproval(second, 'approve'), /Tệp đã thay đổi/);
    assert.match(fs.readFileSync(file, 'utf8'), /Sửa ngoài Hub/);
    await O.decideApproval(second, 'reject');
    assert.doesNotMatch(fs.readFileSync(file, 'utf8'), /Bản do AI đề xuất/);
  } finally {
    PROVIDERS['codex-cli'].run = fakeRun;
  }
});
