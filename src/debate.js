// Phòng tranh luận AI (tích hợp từ AI Debate Room) — 5 vòng: độc lập → phản biện → kiểm chứng → hoàn thiện → tổng kết.
// Nguyên tắc:
//  - Chỉ gọi AI THẬT đang kết nối. Mỗi MÔ HÌNH (hãng/dòng model) chỉ có một ghế: hai tài khoản ChatGPT là cùng một mô hình.
//  - Cần ít nhất 2 mô hình khác nhau mới gọi là tranh luận; thiếu thì nói rõ, không giả lập.
//  - Chủ tọa được công khai tên + mô hình; nếu trùng mô hình với một thành viên thì ghi rõ là không tính là thành viên độc lập.
//  - Giám đốc can thiệp giữa các vòng (ý kiến được đưa vào vòng kế tiếp), tạm dừng / tiếp tục / tổng kết ngay / dừng.
//  - Kết luận có "việc cần làm" → tạo yêu cầu Phê duyệt; chỉ khi duyệt mới tạo dự án thực hiện.
//  - Không tự dùng AI dạng API (có thể tính phí) trừ khi người dùng bật trong cài đặt tranh luận.
import { PROVIDERS } from './providers.js';
import { db, all, get, run, now, J, emit, audit, uid, getSettings } from './db.js';
import { listAgents, isUsable, rankAgents, markFailure } from './registry.js';
import { extractJson } from './prompts.js';
import * as LIVE from './live.js';
import * as O from './orchestrator.js';
import * as MEM from './memory.js';
import { pickTopics } from './chat-topics.js';

db.exec(`
CREATE TABLE IF NOT EXISTS debates (
  id TEXT PRIMARY KEY, topic TEXT NOT NULL, mode TEXT NOT NULL, status TEXT NOT NULL, round INTEGER NOT NULL DEFAULT 0,
  members TEXT NOT NULL, chair TEXT, verdict TEXT, approval_id INTEGER, project_id TEXT, error TEXT,
  created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS debate_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT, debate_id TEXT NOT NULL, round INTEGER NOT NULL, author TEXT NOT NULL,
  kind TEXT NOT NULL, content TEXT NOT NULL, created_at INTEGER NOT NULL);
`);

export const ROUNDS = {
  1: { key: 'independent', name: 'Quan điểm độc lập' },
  2: { key: 'critique', name: 'Phản biện' },
  3: { key: 'verify', name: 'Kiểm chứng' },
  4: { key: 'refine', name: 'Hoàn thiện phương án' },
  5: { key: 'summary', name: 'Tổng kết của Chủ tọa' },
};
// Chế độ nhanh bỏ vòng kiểm chứng và hoàn thiện (cho câu hỏi đơn giản).
export const MODES = { full: [1, 2, 3, 4, 5], quick: [1, 2, 5] };
const TIMEOUT = 8 * 60000;
const CHANNEL = 'council';

let postFn = () => {};
export function init({ post }) { postFn = post; }
const say = (author, content, meta = {}) => postFn(CHANNEL, author, content, meta);

// ---------------------------------------------------------------- Mô hình (để biết ai là mô hình khác nhau)
const FAMILY_BY_PROVIDER = {
  'claude-cli': 'Anthropic Claude', 'anthropic-api': 'Anthropic Claude',
  'codex-cli': 'OpenAI GPT', 'openai-api': 'OpenAI GPT',
  'gemini-cli': 'Google Gemini', 'gemini-api': 'Google Gemini',
  'deepseek-api': 'DeepSeek',
};
const FAMILY_BY_MODEL = [[/claude/i, 'Anthropic Claude'], [/gpt|o\d|codex/i, 'OpenAI GPT'], [/gemini|gemma/i, 'Google Gemini'],
  [/deepseek/i, 'DeepSeek'], [/llama/i, 'Meta Llama'], [/qwen/i, 'Alibaba Qwen'], [/mistral|mixtral/i, 'Mistral'], [/grok/i, 'xAI Grok']];
export function modelFamily(agent) {
  if (FAMILY_BY_PROVIDER[agent.provider]) return FAMILY_BY_PROVIDER[agent.provider];
  const hit = FAMILY_BY_MODEL.find(([re]) => re.test(agent.model || ''));
  return hit ? hit[1] : `${agent.provider}:${agent.model || '?'}`;
}

// Mỗi mô hình một ghế — chọn tài khoản có năng lực tranh luận tốt nhất trong cùng mô hình.
export function pickMembers({ allowApi = false } = {}) {
  const ranked = rankAgents({ logic: 3, critique: 3, research: 2, accuracy: 2 }, { allowManual: false, allowApi })
    .map((r) => r.agent).filter((a) => isUsable(a) && a.kind !== 'manual');
  const seen = new Map();
  for (const a of ranked) { const f = modelFamily(a); if (!seen.has(f)) seen.set(f, a); }
  return [...seen.values()];
}

// ---------------------------------------------------------------- Gọi AI thật
async function call(agent, prompt) {
  const token = LIVE.begin(agent.id, { role: 'council', channel: CHANNEL });
  const started = now();
  let res;
  try { res = await PROVIDERS[agent.provider].run(agent, { prompt, cwd: process.cwd(), mode: 'read', timeoutMs: TIMEOUT }); }
  catch (e) { res = { ok: false, error: e.message, errorKind: 'other' }; }
  finally { LIVE.end(agent.id, token); }
  run(`INSERT INTO runs (project_id, task_id, agent_id, role, ok, error, input_tokens, output_tokens, cost_usd, duration_ms, started_at, ended_at)
       VALUES (NULL, NULL, ?,?,?,?,?,?,?,?,?,?)`, agent.id, 'debate', res.ok ? 1 : 0, res.error ?? null, res.usage?.input ?? null,
  res.usage?.output ?? null, res.costUsd ?? null, now() - started, started, now());
  if (!res.ok) markFailure(agent.id, res.errorKind, res.error);
  return res;
}

// ---------------------------------------------------------------- Trạng thái
const controls = new Map(); // debateId -> { pause, stop, summarize, wake }
const load = (id) => { const d = get('SELECT * FROM debates WHERE id = ?', id); return d && { ...d, members: J(d.members, []), verdict: J(d.verdict, null) }; };
const setDebate = (id, fields) => {
  const keys = Object.keys(fields);
  run(`UPDATE debates SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = ? WHERE id = ?`,
    ...keys.map((k) => (typeof fields[k] === 'object' && fields[k] !== null ? JSON.stringify(fields[k]) : fields[k])), now(), id);
  emit('debate', { id });
};
const entries = (id, round) => all('SELECT * FROM debate_entries WHERE debate_id = ? AND round = ? ORDER BY id', id, round);
const addEntry = (id, round, author, kind, content) =>
  run('INSERT INTO debate_entries (debate_id, round, author, kind, content, created_at) VALUES (?,?,?,?,?,?)', id, round, author, kind, content, now());

export function active() {
  const d = get("SELECT id FROM debates WHERE status IN ('running','paused') ORDER BY created_at DESC LIMIT 1");
  return d ? view(d.id) : null;
}
export function view(id) {
  const d = load(id);
  if (!d) return null;
  return { ...d, topics: pickTopics(d.topic), rounds: MODES[d.mode].map((r) => ({ n: r, ...ROUNDS[r] })),
    interventions: all("SELECT content, round, created_at FROM debate_entries WHERE debate_id = ? AND kind = 'director' ORDER BY id", id) };
}
export const list = () => all(`SELECT d.id, d.topic, d.mode, d.status, d.round, d.created_at, d.updated_at, d.project_id, d.approval_id,
    json_extract(d.verdict, '$.recommended') AS recommended,
    (SELECT COUNT(*) FROM debate_entries e WHERE e.debate_id = d.id AND e.kind IN ('answer','verdict')) AS entries
  FROM debates d ORDER BY d.created_at DESC LIMIT 200`)
  .map((d) => ({ ...d, topics: pickTopics(d.topic) }));
// Số tin cũ của Hội đồng trước khi có phòng tranh luận (không thuộc cuộc họp nào).
export const legacyCount = () => get("SELECT COUNT(*) AS n FROM chats WHERE channel = 'council' AND json_extract(meta, '$.debateId') IS NULL").n;

// Xóa một cuộc họp đã kết thúc cùng toàn bộ phát biểu của nó.
export function remove(id) {
  const d = load(id);
  if (!d) throw new Error('Không tìm thấy cuộc họp');
  if (['running', 'paused'].includes(d.status)) throw new Error('Cuộc họp đang diễn ra — hãy kết thúc trước khi xóa');
  db.exec('BEGIN');
  try {
    run('DELETE FROM debate_entries WHERE debate_id = ?', id);
    run("DELETE FROM chats WHERE channel = 'council' AND json_extract(meta, '$.debateId') = ?", id);
    run('DELETE FROM debates WHERE id = ?', id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  controls.delete(id);
  audit(null, null, 'user', 'debate.delete', { id });
  emit('debate', { id }); emit('chat', { channel: CHANNEL });
  return { ok: true };
}

// ---------------------------------------------------------------- Bắt đầu
export function start(topic, { mode = 'full' } = {}) {
  const t = String(topic || '').trim();
  if (!t) throw new Error('Nhập chủ đề cần tranh luận');
  if (!MODES[mode]) throw new Error('Chế độ tranh luận không hợp lệ');
  if (active()) throw new Error('Đang có một cuộc họp — hãy dừng hoặc chờ tổng kết trước khi mở cuộc mới');
  const allowApi = !!getSettings().debateAllowApi;
  const members = pickMembers({ allowApi });
  if (members.length < 2) {
    const message = `Không đủ điều kiện tranh luận: cần ít nhất 2 MÔ HÌNH khác nhau đang kết nối, hiện chỉ có ${members.length ? `${members[0].name} (${modelFamily(members[0])})` : 'không có AI nào'}. Hai tài khoản cùng hãng (vd 2 tài khoản ChatGPT) là cùng một mô hình. Hãy kết nối thêm Claude, ChatGPT hoặc Gemini API${allowApi ? '' : ' (hoặc bật "Cho phép AI dạng API tham gia tranh luận" trong Cài đặt)'}.`;
    say('system', message, { phase: 'close' });
    return { ok: false, reason: 'need_two_models', message };
  }
  const id = uid('d_');
  run(`INSERT INTO debates (id, topic, mode, status, round, members, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)`,
    id, t, mode, 'running', 0, JSON.stringify(members.map((m) => ({ id: m.id, name: m.name, family: modelFamily(m), model: m.model || '' }))), now(), now());
  audit(null, null, 'user', 'debate.start', { id, mode, members: members.map((m) => m.id) });
  say('user', t, { debateId: id, phase: 'topic' });
  runDebate(id).catch((e) => { setDebate(id, { status: 'failed', error: e.message }); say('system', `Cuộc họp lỗi: ${e.message}`, { debateId: id, phase: 'close' }); });
  return { ok: true, id };
}

// Ý kiến của Giám đốc trong lúc họp → đưa vào vòng kế tiếp.
export function intervene(id, text) {
  const d = load(id);
  if (!d || !['running', 'paused'].includes(d.status)) throw new Error('Cuộc họp đã kết thúc');
  const t = String(text || '').trim();
  if (!t) throw new Error('Nội dung trống');
  addEntry(id, d.round, 'user', 'director', t);
  say('user', t, { debateId: id, phase: 'director', round: d.round });
  audit(null, null, 'user', 'debate.intervene', { id });
  return view(id);
}

export function control(id, action) {
  const d = load(id);
  if (!d) throw new Error('Không tìm thấy cuộc họp');
  const c = controls.get(id) || {};
  if (action === 'pause') { if (d.status !== 'running') throw new Error('Cuộc họp không ở trạng thái đang chạy'); c.pause = true; setDebate(id, { status: 'paused' }); say('system', 'Giám đốc tạm dừng cuộc họp — vòng đang chạy sẽ hoàn tất rồi dừng chờ.', { debateId: id }); }
  else if (action === 'resume') {
    if (d.status === 'paused') { c.pause = false; setDebate(id, { status: 'running' }); c.wake?.(); say('system', 'Tiếp tục cuộc họp.', { debateId: id }); }
    else if (d.status === 'interrupted') { setDebate(id, { status: 'running' }); say('system', `Tiếp tục cuộc họp từ sau vòng ${d.round}.`, { debateId: id }); runDebate(id).catch((e) => setDebate(id, { status: 'failed', error: e.message })); }
    else throw new Error('Cuộc họp không ở trạng thái tạm dừng');
  } else if (action === 'summarize') { c.summarize = true; c.pause = false; if (d.status === 'paused') setDebate(id, { status: 'running' }); c.wake?.(); say('system', 'Giám đốc yêu cầu tổng kết ngay sau vòng hiện tại.', { debateId: id }); }
  else if (action === 'stop') { c.stop = true; c.pause = false; c.wake?.(); setDebate(id, { status: 'stopped' }); say('system', 'Giám đốc kết thúc cuộc họp (không tổng kết).', { debateId: id, phase: 'close' }); }
  else throw new Error('Thao tác không hợp lệ');
  controls.set(id, c);
  audit(null, null, 'user', `debate.${action}`, { id });
  return view(id);
}

// Sau khi máy chủ khởi động lại: cuộc họp dang dở chuyển sang "bị gián đoạn", giữ nguyên các vòng đã xong.
export function recover() {
  for (const d of all("SELECT id FROM debates WHERE status IN ('running','paused')"))
    setDebate(d.id, { status: 'interrupted', error: 'Máy chủ khởi động lại — bấm Tiếp tục để họp tiếp từ vòng kế tiếp' });
}

// ---------------------------------------------------------------- Chạy các vòng
const clip = (s, n = 5000) => (s.length > n ? `${s.slice(0, n)}…` : s);
function directorNotes(id) {
  const notes = all("SELECT content FROM debate_entries WHERE debate_id = ? AND kind = 'director' ORDER BY id", id);
  return notes.length ? `\n\nÝ KIẾN CỦA GIÁM ĐỐC (người dùng) — bắt buộc xem xét:\n${notes.map((n) => `- ${n.content}`).join('\n')}` : '';
}
function roundText(id, round, members, exceptId) {
  return entries(id, round).filter((e) => e.kind === 'answer' && e.author !== exceptId)
    .map((e) => `--- ${members.find((m) => m.id === e.author)?.name || e.author}:\n${clip(e.content)}`).join('\n\n');
}
function ownText(id, round, agentId) { return entries(id, round).find((e) => e.kind === 'answer' && e.author === agentId)?.content || ''; }

function memberPrompt(d, round, agent, members) {
  const head = `Bạn là ${agent.name} (${modelFamily(agent)}), thành viên PHÒNG TRANH LUẬN AI trong AI Hub. Trả lời bằng tiếng Việt, trung thực, có căn cứ; không bịa nguồn; điều chưa chắc phải ghi "chưa xác minh".
Chủ đề: ${d.topic}${directorNotes(d.id)}${MEM.context()}`;
  const prev = (r) => roundText(d.id, r, members, agent.id);
  if (round === 1) return `${head}

VÒNG 1 – QUAN ĐIỂM ĐỘC LẬP (bạn chưa thấy ý kiến của ai). Nêu: phương án đề xuất, lý do, ưu điểm, nhược điểm, giả định, rủi ro. Tối đa ~350 chữ.`;
  if (round === 2) return `${head}

Phương án vòng 1 của bạn:
${clip(ownText(d.id, 1, agent.id))}

Ý kiến vòng 1 của các thành viên khác:
${prev(1)}

VÒNG 2 – PHẢN BIỆN. Với từng thành viên khác: điểm hợp lý, điểm chưa chính xác (kèm lý do), đề xuất cải tiến. Không đồng ý chỉ vì số đông. Tối đa ~350 chữ.`;
  if (round === 3) return `${head}

Phản biện vòng 2 của các thành viên:
${prev(2)}

VÒNG 3 – KIỂM CHỨNG. Liệt kê các khẳng định quan trọng còn tranh cãi (của bạn và người khác). Với mỗi khẳng định ghi: căn cứ kiểm chứng (tài liệu chính thức, dữ liệu, mã nguồn, phép tính cụ thể) và kết luận ĐÚNG / SAI / CHƯA XÁC MINH. Bạn KHÔNG chạy được thử nghiệm trong vòng này — nếu cần chạy thử, ghi rõ "cần kiểm thử: …". Tối đa ~350 chữ.`;
  if (round === 4) return `${head}

Phương án vòng 1 của bạn:
${clip(ownText(d.id, 1, agent.id), 3000)}

Phản biện vòng 2:
${prev(2)}

Kiểm chứng vòng 3:
${roundText(d.id, 3, members)}

VÒNG 4 – HOÀN THIỆN PHƯƠNG ÁN. Điều chỉnh phương án của bạn theo những phản biện CÓ CĂN CỨ; giữ quan điểm ở chỗ bạn vẫn có căn cứ. Nêu rõ đã đổi gì và vì sao. Tối đa ~300 chữ.`;
  return '';
}

function chairPrompt(d, members, chair) {
  const final = (MODES[d.mode].includes(4) ? [1, 4] : [1, 2]).map((r) => `=== ${ROUNDS[r].name} ===\n${roundText(d.id, r, members)}`).join('\n\n');
  const middle = MODES[d.mode].filter((r) => r === 2 || r === 3).map((r) => `=== ${ROUNDS[r].name} ===\n${roundText(d.id, r, members)}`).join('\n\n');
  return `Bạn là ${chair.name} (${modelFamily(chair)}), CHỦ TỌA phòng tranh luận AI. Chủ đề: ${d.topic}${directorNotes(d.id)}${MEM.context()}

${final}

${middle}

VÒNG 5 – TỔNG KẾT. Quy tắc: quyết theo chất lượng bằng chứng, KHÔNG theo số đông hay độ tự tin; không ép đồng thuận khi còn bất đồng có căn cứ; tách rõ điều đã kiểm chứng và điều chưa xác minh.
Viết bản tổng kết tiếng Việt gồm: Điểm đồng thuận; Điểm bất đồng; Các phương án (ưu/nhược); Kết quả kiểm chứng; Rủi ro; Phương án ưu tiên và lý do; Vấn đề chưa giải quyết; Kế hoạch hành động.
Cuối cùng thêm khối \`\`\`json {"recommended":"phương án ưu tiên (1 câu)","consensus":["..."],"disagreements":["..."],"unresolved":["..."],"actions":[{"title":"tên việc ngắn","goal":"mô tả việc cần làm","acceptance":["tiêu chí nghiệm thu đo được"]}]}\`\`\`. "actions" để [] nếu không cần làm gì.`;
}

function waitWhilePaused(id) {
  const c = controls.get(id) || {};
  if (!c.pause) return Promise.resolve();
  return new Promise((resolve) => { c.wake = () => { c.wake = null; resolve(); }; controls.set(id, c); });
}

async function runDebate(id) {
  let d = load(id);
  const all_ = listAgents();
  let members = d.members.map((m) => all_.find((a) => a.id === m.id)).filter(Boolean);
  if (!controls.has(id)) controls.set(id, {});
  const ctl = controls.get(id);
  const rounds = MODES[d.mode];
  if (d.round === 0) {
    say('system', `Mở cuộc họp (${d.mode === 'full' ? '5 vòng' : 'nhanh, 3 vòng'}). Thành viên — mỗi mô hình một ghế: ${members.map((m) => `${m.name} [${modelFamily(m)}${m.model ? ` · ${m.model}` : ''}]`).join(', ')}.`, { debateId: id, phase: 'open' });
  }
  for (const r of rounds.filter((x) => x < 5 && x > d.round)) {
    await waitWhilePaused(id);
    if (ctl.stop) return;
    if (ctl.summarize) break;
    members = members.filter((m) => isUsable(m));
    if (new Set(members.map(modelFamily)).size < 2) {
      say('system', `Chỉ còn ${members.length} mô hình khả dụng — không còn là tranh luận đa AI. Chuyển sang tổng kết những gì đã có.`, { debateId: id });
      break;
    }
    setDebate(id, { round: r });
    say('system', `Vòng ${rounds.indexOf(r) + 1}/${rounds.length} – ${ROUNDS[r].name}`, { debateId: id, phase: 'round', round: r });
    d = load(id);
    await Promise.all(members.map(async (agent) => {
      const res = await call(agent, memberPrompt(d, r, agent, members));
      if (ctl.stop) return;
      if (!res.ok) { say('system', `${agent.name} không tham gia được vòng ${r}: ${res.error}`, { debateId: id, round: r }); return; }
      const text = res.text.trim();
      addEntry(id, r, agent.id, 'answer', text);
      say(agent.id, text, { debateId: id, phase: ROUNDS[r].key, round: r, family: modelFamily(agent) });
    }));
    if (ctl.stop) return;
    if (entries(id, r).filter((e) => e.kind === 'answer').length < 2) {
      say('system', `Vòng ${r} có ít hơn 2 ý kiến — dừng tranh luận, chuyển sang tổng kết.`, { debateId: id });
      break;
    }
  }
  await waitWhilePaused(id);
  if (ctl.stop) return;
  await summarize(id, members);
}

async function summarize(id, members) {
  const d = load(id);
  setDebate(id, { round: 5 });
  say('system', `Vòng ${MODES[d.mode].length}/${MODES[d.mode].length} – Tổng kết của Chủ tọa`, { debateId: id, phase: 'round', round: 5 });
  const tried = [];
  for (let i = 0; i < 4; i++) {
    const chair = rankAgents({ logic: 3, critique: 2, project_management: 2, accuracy: 2 },
      { exclude: tried, allowApi: !!getSettings().debateAllowApi, allowManual: false })[0]?.agent;
    if (!chair) break;
    tried.push(chair.id);
    const same = members.find((m) => modelFamily(m) === modelFamily(chair));
    say('system', `Chủ tọa: ${chair.name} [${modelFamily(chair)}${chair.model ? ` · ${chair.model}` : ''}]${same ? ` — cùng mô hình với thành viên ${same.name}, nên không tính là một mô hình độc lập bổ sung.` : '.'}`, { debateId: id, phase: 'chair' });
    setDebate(id, { chair: chair.id });
    const res = await call(chair, chairPrompt(d, members, chair));
    if (res.ok) {
      const raw = res.text.trim();
      const json = extractJson(raw) || {};
      const visible = raw.replace(/```json[\s\S]*?```\s*$/i, '').trim() || raw;
      addEntry(id, 5, chair.id, 'verdict', raw);
      say(chair.id, visible, { debateId: id, phase: 'verdict', round: 5 });
      const actions = (Array.isArray(json.actions) ? json.actions : []).filter((a) => a && a.title && a.goal).slice(0, 12);
      let approvalId = null;
      if (actions.length) {
        approvalId = O.requestApproval(null, null, 'debate_plan', `Tạo dự án từ kết luận hội đồng: ${clip(d.topic, 80)}`,
          { debateId: id, topic: d.topic, recommended: json.recommended || '', actions });
        say('system', `Kết luận có ${actions.length} việc cần làm. Mở Phê duyệt #${approvalId} để chuyển thành dự án cho đội AI thực hiện.`, { debateId: id, approvalId });
      }
      setDebate(id, { status: 'completed', verdict: { ...json, actions }, approval_id: approvalId });
      return;
    }
    if (['quota', 'auth', 'timeout'].includes(res.errorKind)) { say('system', `Chủ tọa ${chair.name} không phản hồi (${res.errorKind}) — chuyển sang AI khác.`, { debateId: id }); continue; }
    say('system', `Chủ tọa ${chair.name} không tổng kết được: ${res.error}`, { debateId: id, phase: 'close' });
    break;
  }
  setDebate(id, { status: 'failed', error: 'Không có chủ tọa tổng kết được' });
}

// Duyệt kết luận → tạo dự án thật trong AI Workspace.
O.onApproval(async (phase, a) => {
  if (phase !== 'decided' || a.kind !== 'debate_plan') return;
  const det = J(a.detail, {});
  if (a.status !== 'approved') { say('system', 'Giám đốc không duyệt chuyển kết luận thành dự án.', { debateId: det.debateId }); return; }
  const goal = `Thực hiện kết luận của Phòng tranh luận AI.\nChủ đề: ${det.topic}\nPhương án ưu tiên: ${det.recommended || '(xem biên bản)'}\n\nViệc cần làm:\n${det.actions.map((x, i) => `${i + 1}. ${x.title}: ${x.goal}${x.acceptance?.length ? `\n   Nghiệm thu: ${x.acceptance.join('; ')}` : ''}`).join('\n')}`;
  try {
    const p = await O.createProject({ title: `Hội đồng: ${clip(det.topic, 70)}`, goal });
    setDebate(det.debateId, { project_id: p.id });
    say('system', `Đã tạo dự án từ kết luận hội đồng. Xem ở mục Dự án.`, { debateId: det.debateId, projectId: p.id });
  } catch (e) { say('system', `Không tạo được dự án: ${e.message}`, { debateId: det.debateId }); }
});

// ---------------------------------------------------------------- Biên bản
export function minutes(id, format = 'md') {
  const d = load(id);
  if (!d) throw new Error('Không tìm thấy cuộc họp');
  const name = (aid) => (aid === 'user' ? 'Giám đốc' : d.members.find((m) => m.id === aid)?.name || listAgents().find((a) => a.id === aid)?.name || aid);
  const rows = all('SELECT * FROM debate_entries WHERE debate_id = ? ORDER BY id', id);
  const md = format === 'md';
  const h = (lvl, t) => (md ? `${'#'.repeat(lvl)} ${t}` : `${t}\n${(lvl === 1 ? '=' : '-').repeat(Math.min(60, t.length))}`);
  const fmt = (ts) => new Date(ts).toLocaleString('vi-VN');
  const out = [h(1, `Biên bản Phòng tranh luận AI`), '',
    `Chủ đề: ${d.topic}`, `Thời gian: ${fmt(d.created_at)} → ${fmt(d.updated_at)}`, `Chế độ: ${d.mode === 'full' ? '5 vòng' : 'nhanh (3 vòng)'}`,
    `Trạng thái: ${d.status}`, `Thành viên: ${d.members.map((m) => `${m.name} [${m.family}${m.model ? ` · ${m.model}` : ''}]`).join(', ')}`,
    `Chủ tọa: ${d.chair ? name(d.chair) : '(chưa có)'}`, ''];
  for (const r of MODES[d.mode]) {
    const list_ = rows.filter((e) => e.round === r);
    if (!list_.length) continue;
    out.push(h(2, `Vòng ${r} – ${ROUNDS[r].name}`), '');
    for (const e of list_) out.push(md ? `**${name(e.author)}**${e.kind === 'director' ? ' (can thiệp)' : ''} — ${fmt(e.created_at)}` : `[${name(e.author)}${e.kind === 'director' ? ' – can thiệp' : ''}] ${fmt(e.created_at)}`, '', e.content, '');
  }
  const pre = rows.filter((e) => e.round === 0);
  if (pre.length) { out.push(h(2, 'Can thiệp trước vòng 1'), ''); for (const e of pre) out.push(e.content, ''); }
  if (d.verdict?.actions?.length) {
    out.push(h(2, 'Việc cần làm'), '');
    d.verdict.actions.forEach((a, i) => out.push(`${i + 1}. ${a.title}: ${a.goal}${a.acceptance?.length ? ` (Nghiệm thu: ${a.acceptance.join('; ')})` : ''}`));
    out.push('', `Phê duyệt: ${d.approval_id ? `#${d.approval_id}` : '—'} · Dự án: ${d.project_id || 'chưa tạo'}`);
  }
  return { filename: `bien-ban-hoi-dong-${new Date(d.created_at).toISOString().slice(0, 10)}-${d.id}.${md ? 'md' : 'txt'}`, content: out.join('\n') };
}
