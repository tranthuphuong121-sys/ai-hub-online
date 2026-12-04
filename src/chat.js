// Chat chung, chat riêng với từng AI và Hội đồng AI — đều là lời gọi thật tới AI đã kết nối.
// AI chưa kết nối không bao giờ "trả lời"; hệ thống ghi rõ lý do.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { all, run, now, J, emit, audit } from './db.js';
import { PROVIDERS } from './providers.js';
import { getAgent, listAgents, isUsable, rankAgents, markFailure } from './registry.js';
import { extractJson } from './prompts.js';
import * as LIVE from './live.js';
import { onHandoffResolved } from './orchestrator.js';

const CHAT_DIR = path.join(DATA_DIR, 'chat');
fs.mkdirSync(CHAT_DIR, { recursive: true });
const TIMEOUT = 8 * 60000;

export function post(channel, author, content, meta = {}) {
  const r = run('INSERT INTO chats (channel, author, content, meta, created_at) VALUES (?,?,?,?,?)', channel, author, content, JSON.stringify(meta), now());
  emit('chat', { channel, author });
  return Number(r.lastInsertRowid);
}
export const history = (channel, limit = 200) =>
  all('SELECT * FROM (SELECT * FROM chats WHERE channel = ? ORDER BY id DESC LIMIT ?) ORDER BY id', channel, limit).map((m) => ({ ...m, meta: J(m.meta, {}) }));

export function channels() {
  return all('SELECT channel, COUNT(*) n, MAX(created_at) last FROM chats GROUP BY channel');
}

const nameOf = (id) => (id === 'user' ? 'Người dùng' : getAgent(id)?.name || id);
function transcript(channel, n = 14) {
  return history(channel, n).map((m) => `${nameOf(m.author)}: ${m.content}`).join('\n\n');
}
function teamContext() {
  const projects = all("SELECT title, status FROM projects WHERE status NOT IN ('cancelled') ORDER BY updated_at DESC LIMIT 6");
  return projects.length ? `Dự án hiện có trong Hub: ${projects.map((p) => `${p.title} (${p.status})`).join('; ')}.` : 'Hub chưa có dự án.';
}

async function ask(agent, prompt, role, channel) {
  if (agent.kind === 'manual') {
    run('INSERT INTO handoffs (project_id, task_id, agent_id, role, workdir, prompt, created_at) VALUES (?,?,?,?,?,?,?)', null, null, agent.id, `chat:${channel}`, CHAT_DIR, prompt, now());
    emit('handoff', {});
    post(channel, 'system', `${agent.name} chạy bán tự động — đã tạo phiếu bàn giao ở mục Phê duyệt. Câu trả lời sẽ xuất hiện ở đây khi bạn dán kết quả.`);
    return null;
  }
  const token = LIVE.begin(agent.id, { role, channel });
  const started = now();
  let res;
  try { res = await PROVIDERS[agent.provider].run(agent, { prompt, cwd: CHAT_DIR, mode: 'read', timeoutMs: TIMEOUT }); } catch (e) { res = { ok: false, error: e.message, errorKind: 'other' }; } finally { LIVE.end(agent.id, token); }
  run(`INSERT INTO runs (project_id, task_id, agent_id, role, ok, error, input_tokens, output_tokens, cost_usd, duration_ms, started_at, ended_at)
       VALUES (NULL, NULL, ?,?,?,?,?,?,?,?,?,?)`, agent.id, role, res.ok ? 1 : 0, res.error ?? null, res.usage?.input ?? null, res.usage?.output ?? null, res.costUsd ?? null, now() - started, started, now());
  if (!res.ok) markFailure(agent.id, res.errorKind, res.error);
  return res;
}

onHandoffResolved((h, text) => {
  if (h.role?.startsWith('chat:')) post(h.role.slice(5), h.agent_id, text, { via: 'handoff' });
});

// Chat riêng: agent:<id>
async function privateChat(agentId, text) {
  const agent = getAgent(agentId);
  const channel = `agent:${agentId}`;
  if (!agent) throw new Error('Không có AI này');
  if (!isUsable(agent)) { post(channel, 'system', `${agent.name} chưa kết nối (${agent.status_reason || agent.status}). Không có câu trả lời nào được tạo.`); return; }
  const prompt = `Bạn là ${agent.name}, một thành viên của đội AI trong AI Hub. Đây là cuộc trò chuyện riêng với người dùng (giám đốc). ${teamContext()}
Trả lời ngắn gọn, bằng tiếng Việt, trung thực; nếu không chắc thì nói rõ.

Lịch sử gần đây:
${transcript(channel)}`;
  const res = await ask(agent, prompt, 'chat', channel);
  if (res) post(channel, res.ok ? agent.id : 'system', res.ok ? res.text.trim() : `${agent.name} không trả lời được: ${res.error}`);
}

// Chat chung: @id để gọi đích danh, nếu không thì bộ điều phối chọn AI phù hợp nhất.
async function generalChat(text) {
  const channel = 'general';
  const mentioned = listAgents().filter((a) => new RegExp(`@${a.id}\\b`, 'i').test(text));
  let targets = mentioned.filter(isUsable);
  for (const m of mentioned.filter((a) => !isUsable(a))) post(channel, 'system', `${m.name} chưa kết nối — không thể trả lời.`);
  if (!mentioned.length) {
    const best = rankAgents({ business_analysis: 2, logic: 2, documentation: 1 }, { allowApi: false, allowManual: false })[0]?.agent;
    if (!best) { post(channel, 'system', 'Chưa có AI nào kết nối để trả lời.'); return; }
    targets = [best];
    post(channel, 'system', `Bộ điều phối chọn ${best.name} trả lời (năng lực phù hợp nhất hiện tại). Gõ @id để gọi AI khác.`);
  }
  await Promise.all(targets.map(async (agent) => {
    const prompt = `Bạn là ${agent.name} trong kênh chat chung của đội AI (AI Hub). ${teamContext()}
Trả lời tin nhắn mới nhất, ngắn gọn, tiếng Việt, trung thực.

Lịch sử kênh:
${transcript(channel)}`;
    const res = await ask(agent, prompt, 'chat', channel);
    if (res) post(channel, res.ok ? agent.id : 'system', res.ok ? res.text.trim() : `${agent.name} không trả lời được: ${res.error}`);
  }));
}

// Hội đồng AI: mỗi AI trả lời độc lập kèm căn cứ; chủ tọa tổng hợp theo bằng chứng, không theo số đông.
async function council(question) {
  const channel = 'council';
  const members = listAgents().filter((a) => isUsable(a) && a.kind === 'cli');
  if (!members.length) { post(channel, 'system', 'Chưa có AI nào kết nối để họp hội đồng.'); return; }
  post(channel, 'system', `Hội đồng gồm: ${members.map((m) => m.name).join(', ')}. Mỗi thành viên trả lời độc lập.`, { phase: 'open' });
  const answers = [];
  await Promise.all(members.map(async (agent) => {
    const prompt = `Bạn là ${agent.name}, thành viên HỘI ĐỒNG AI. Trả lời câu hỏi sau một cách độc lập (bạn không thấy câu trả lời của thành viên khác).
Câu hỏi: ${question}
Kết thúc bằng khối \`\`\`json {"answer": "kết luận ngắn", "evidence": ["căn cứ cụ thể: tài liệu chính thức, kết quả kiểm chứng..."], "confidence": "low|medium|high", "uncertainties": ["..."]}`;
    const res = await ask(agent, prompt, 'council', channel);
    if (!res) return;
    if (!res.ok) { post(channel, 'system', `${agent.name} không tham gia được: ${res.error}`); return; }
    answers.push({ agent, text: res.text.trim(), json: extractJson(res.text) });
    post(channel, agent.id, res.text.trim(), { phase: 'answer' });
  }));
  if (answers.length < 2) { post(channel, 'system', 'Chỉ có một ý kiến — không đủ để đối chiếu hội đồng.', { phase: 'close' }); return; }
  const chair = rankAgents({ logic: 3, accuracy: 3, research: 1 }, { allowApi: false, allowManual: false })[0]?.agent;
  const prompt = `Bạn là CHỦ TỌA hội đồng AI. Đối chiếu các ý kiến độc lập dưới đây cho câu hỏi: "${question}".
Quy tắc: quyết định dựa trên chất lượng bằng chứng (tài liệu chính thức, kiểm chứng thực tế), KHÔNG dựa trên số đông hay mức độ tự tin. Nêu rõ điểm đồng thuận, điểm bất đồng, phương án được chọn và lý do; nếu bằng chứng chưa đủ, nói rõ cần kiểm chứng gì.
${answers.map((a, i) => `--- Ý kiến ${i + 1} (${a.agent.name}):\n${a.text.slice(0, 6000)}`).join('\n\n')}`;
  const res = await ask(chair, prompt, 'council', channel);
  if (res?.ok) post(channel, chair.id, res.text.trim(), { phase: 'verdict' });
  else if (res) post(channel, 'system', `Chủ tọa ${chair.name} không tổng hợp được: ${res.error}`, { phase: 'close' });
}

export function send(channel, text, meta = {}) {
  const t = String(text || '').trim();
  if (!t) throw new Error('Tin nhắn trống');
  post(channel, 'user', t, meta);
  audit(null, null, 'user', 'chat.send', { channel });
  const job = channel === 'general' ? generalChat(t) : channel === 'council' ? council(t)
    : channel.startsWith('agent:') ? privateChat(channel.slice(6), t) : Promise.reject(new Error('Kênh không hợp lệ'));
  job.catch((e) => post(channel, 'system', `Lỗi: ${e.message}`));
  return { ok: true };
}

export const lastMessages = (sinceMs) => all('SELECT * FROM chats WHERE created_at >= ? ORDER BY id DESC LIMIT 30', sinceMs);
