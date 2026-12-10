// AI Capability Registry + Dynamic AI Team Builder + cơ chế học hỏi từ kết quả.
// Điểm khởi đầu của mọi AI đều trung tính (50) — không mặc định AI nào giỏi nhất.
// Điểm chỉ thay đổi theo kết quả thực tế (nghiệm thu, kiểm thử, phản biện), không theo tự đánh giá của AI.
import { SKILLS } from './config.js';
import { all, get, run, update, now, J, audit, emit, getSettings } from './db.js';
import { PROVIDERS } from './providers.js';
import { getAgentQuota } from './quota.js';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const SEED = [
  { id: 'claude', name: 'Claude (Claude Code CLI)', provider: 'claude-cli', model: '' },
  { id: 'chatgpt', name: 'ChatGPT (Codex CLI)', provider: 'codex-cli', model: '' },
  { id: 'gemini', name: 'Gemini (Gemini CLI)', provider: 'gemini-cli', model: '' },
  { id: 'antigravity', name: 'Antigravity (bán tự động)', provider: 'manual', model: '' },
  { id: 'notebooklm', name: 'NotebookLM (nghiên cứu thủ công)', provider: 'manual', model: '', enabled: 0 },
  { id: 'deepseek', name: 'DeepSeek API', provider: 'deepseek-api', model: 'deepseek-chat', enabled: 0 },
  { id: 'groq-llama', name: 'Llama (Groq API miễn phí)', provider: 'groq-api', model: 'llama-3.3-70b-versatile', enabled: 0 },
  { id: 'ollama-llama', name: 'Llama (Ollama cục bộ)', provider: 'ollama', model: 'llama3.2', enabled: 0 },
  { id: 'ollama-qwen', name: 'Qwen (Ollama cục bộ)', provider: 'ollama', model: 'qwen2.5', enabled: 0 },
  { id: 'claude-api', name: 'Claude API', provider: 'anthropic-api', model: 'claude-opus-5-5', enabled: 0, config: { priceIn: 4, priceOut: 20, effort: 'high' } },
  { id: 'openai-api', name: 'OpenAI API', provider: 'openai-api', model: '', enabled: 0 },
  { id: 'gemini-api', name: 'Gemini API', provider: 'gemini-api', model: '', enabled: 0 },
];

export function seedAgents() {
  for (const a of SEED) {
    if (!get('SELECT id FROM agents WHERE id = ?', a.id)) addAgent(a);
  }
  // Bảo đảm mọi AI cũ đều có đủ các tiêu chí năng lực mới mở rộng (điểm khởi đầu trung tính 50, 0 mẫu).
  for (const { id } of all('SELECT id FROM agents')) {
    for (const s of Object.keys(SKILLS)) run('INSERT OR IGNORE INTO capabilities (agent_id, skill) VALUES (?, ?)', id, s);
  }
}

export function addAgent({ id, name, provider, model = '', enabled = 1, config = {} }) {
  if (!PROVIDERS[provider]) throw new Error(`Provider không hỗ trợ: ${provider}`);
  run('INSERT INTO agents (id, name, provider, model, enabled, config, created_at) VALUES (?,?,?,?,?,?,?)',
    id, name, provider, model, enabled, JSON.stringify(config), now());
  for (const s of Object.keys(SKILLS)) run('INSERT OR IGNORE INTO capabilities (agent_id, skill) VALUES (?, ?)', id, s);
  return getAgent(id);
}

export function getAgent(id) {
  const a = get('SELECT * FROM agents WHERE id = ?', id);
  if (!a) return null;
  a.config = J(a.config, {});
  a.kind = PROVIDERS[a.provider]?.kind;
  a.scores = Object.fromEntries(all('SELECT skill, score, samples FROM capabilities WHERE agent_id = ?', id).map((r) => [r.skill, { score: r.score, samples: r.samples }]));
  return a;
}
export const listAgents = () => all('SELECT id FROM agents ORDER BY created_at').map((r) => getAgent(r.id));

const CORE_AGENT_IDS = new Set(['claude', 'chatgpt', 'gemini']);
export function deleteAgent(id) {
  const a = get('SELECT id, name FROM agents WHERE id = ?', id);
  if (!a) throw new Error('Không tìm thấy AI');
  if (CORE_AGENT_IDS.has(id)) throw new Error('Không thể xóa tài khoản AI mặc định cốt lõi (bạn có thể tắt "Tham gia")');
  run('DELETE FROM capabilities WHERE agent_id = ?', id);
  run('DELETE FROM agents WHERE id = ?', id);
  audit(null, null, 'user', 'agent.delete', { id, name: a.name });
  emit('agents');
  return { ok: true, id };
}

export async function detectAgent(id) {
  const a = getAgent(id);
  const r = await PROVIDERS[a.provider].detect(a);
  // Không ghi đè kết quả kiểm tra thật ("connected"/"error") bằng kết quả phát hiện cài đặt ("installed").
  // Sau khi đăng nhập, người dùng bấm "Kiểm tra kết nối" để xác minh lại.
  // Ngoại lệ: lỗi cũ do "không tìm thấy lệnh" thì nay đã tìm thấy → cập nhật lại.
  const staleNotFound = a.status === 'error' && /not recognized|not found|ENOENT|Chưa cài/i.test(a.status_reason || '');
  if (staleNotFound || !(['connected', 'error'].includes(a.status) && r.status === 'installed')) update('agents', id, { status: r.status, status_reason: r.reason });
  emit('agents');
  return getAgent(id);
}

// Kiểm tra kết nối thật bằng một lời gọi nhỏ.
export async function testAgent(id) {
  const a = getAgent(id);
  const p = PROVIDERS[a.provider];
  if (p.kind === 'manual') return detectAgent(id);
  const probe = a.provider === 'codex-cli' ? fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-check-')) : null;
  const expected = probe ? randomUUID() : 'PONG';
  let res;
  try {
    if (probe) fs.writeFileSync(path.join(probe, 'probe.txt'), expected);
    res = await p.run(a, {
      prompt: probe ? 'Use your shell to read probe.txt in the current directory. Reply only with its exact content. Do not modify files.' : 'Reply with exactly the word: PONG',
      cwd: probe || process.cwd(), mode: 'read', timeoutMs: 180000,
    });
  } finally {
    if (probe) {
      try { fs.unlinkSync(path.join(probe, 'probe.txt')); } catch {}
      try { fs.rmdirSync(probe); } catch {}
    }
  }
  const verified = res.ok && (probe ? res.text.trim() === expected : /PONG/i.test(res.text));
  if (verified) update('agents', id, { status: 'connected', status_reason: `${probe ? 'Đã xác minh Codex đọc được tệp trong sandbox' : 'Kết nối thật thành công'} lúc ${new Date().toLocaleString('vi-VN')}`, cooldown_until: 0 });
  else update('agents', id, { status: 'error', status_reason: res.ok ? `Phản hồi bất thường: ${res.text.slice(0, 200)}` : res.error });
  audit(null, null, 'system', 'agent.test', { agent: id, ok: verified, error: res.error });
  emit('agents');
  return getAgent(id);
}

export function isUsable(a) {
  if (!a || !a.enabled) return false;
  if (a.status === 'suspended') return false;
  if (a.cooldown_until && a.cooldown_until > now()) return false;
  if (a.kind === 'manual') return true;
  // Tài khoản thêm (hồ sơ đăng nhập riêng) chỉ được giao việc sau khi kiểm tra kết nối thật thành công.
  if (a.config?.profile) return a.status === 'connected';
  return ['connected', 'installed'].includes(a.status);
}

const SUSPENDED_RE = /account[_\s-]?suspended|disabled in this account|violation of terms of service|account deactivated|permanently banned|organization has been disabled/i;
export function markFailure(agentId, errorKind, error) {
  const s = getSettings();
  const msg = String(error || '');
  if (SUSPENDED_RE.test(msg)) {
    const cur = getAgent(agentId);
    const already = cur?.status === 'suspended';
    update('agents', agentId, {
      status: 'suspended',
      status_reason: `Bị khóa — đã tự ngắt cầu dao: ${msg.slice(0, 420)}`,
      cooldown_until: 0,
    });
    audit(null, null, 'system', 'agent.suspended', { agent: agentId, error: msg.slice(0, 300) });
    if (!already) {
      emit('notification', {
        title: `Đã ngắt cầu dao ${cur?.name || agentId}`,
        body: 'Nhà cung cấp báo tài khoản bị khóa. AI Hub đã chuyển việc sang tài khoản khác; vào Đội AI để kiểm tra hoặc mở lại.',
        href: '#/agents',
      });
    }
    emit('agents');
    return;
  }
  const fields = { status_reason: msg.slice(0, 500) };
  if (errorKind === 'quota' || errorKind === 'timeout') fields.cooldown_until = now() + s.cooldownMin * 60000;
  if (errorKind === 'auth') fields.status = 'error';
  if (errorKind === 'other') fields.cooldown_until = now() + 2 * 60000;
  update('agents', agentId, fields);
  emit('agents');
}

const busy = (agentId) => get("SELECT COUNT(*) n FROM tasks WHERE executor_id = ? AND status IN ('running','fixing')", agentId).n;
const queued = (agentId) => get("SELECT COUNT(*) n FROM tasks WHERE executor_id = ? AND status = 'queued'", agentId).n;
const recentRuns = (agentId) => get('SELECT COUNT(*) n FROM runs WHERE agent_id = ? AND started_at > ?', agentId, now() - 6 * 3600000).n;

// Điểm phù hợp của 1 AI với bộ kỹ năng có trọng số + thưởng khám phá + tự động chia đều tải & tiết kiệm hạn mức.
export function fitScore(agent, weights) {
  const entries = Object.entries(weights || {}).filter(([k]) => SKILLS[k]);
  if (!entries.length) entries.push(['coding', 1], ['accuracy', 1]);
  let sum = 0, wsum = 0, samples = 0;
  for (const [k, w] of entries) { const c = agent.scores[k] || { score: 50, samples: 0 }; sum += c.score * w; wsum += w; samples += c.samples; }
  const base = sum / wsum;
  const explore = 8 / Math.sqrt(1 + samples / entries.length);
  const manualPenalty = agent.kind === 'manual' ? 25 : 0; // cần người dùng thao tác -> ưu tiên thấp
  const apiPenalty = agent.kind === 'api' ? 5 : 0; // phát sinh chi phí
  const loadPenalty = busy(agent.id) * 12 + queued(agent.id) * 6 + Math.min(recentRuns(agent.id), 12) * 2.5;
  let quotaPenalty = 0;
  try {
    const q = getAgentQuota(agent);
    if (q?.windows?.length) {
      const minPct = Math.min(...q.windows.map((w) => (w.resetPassed ? 100 : Number(w.remainingPercent ?? 100))));
      if (minPct < 15) quotaPenalty += 35;
      else if (minPct < 35) quotaPenalty += 15;
      else quotaPenalty += (100 - minPct) * 0.12;
    } else if (agent.provider === 'claude-cli' && (q?.usage?.last5h?.runs || 0) >= 8) {
      // Bảo vệ hạn mức 5 giờ của Claude Pro: tự nhường bớt lượt cho ChatGPT khi Claude đã chạy nhiều lượt gần đây.
      quotaPenalty += Math.min(30, (q.usage.last5h.runs - 7) * 3);
    }
  } catch {}
  return base + explore - manualPenalty - apiPenalty - loadPenalty - quotaPenalty;
}

export function rankAgents(weights, { exclude = [], allowManual = true, allowApi = true } = {}) {
  return listAgents()
    .filter((a) => isUsable(a) && !exclude.includes(a.id) && (allowManual || a.kind !== 'manual') && (allowApi || a.kind !== 'api'))
    .map((a) => ({ agent: a, fit: fitScore(a, weights) }))
    .sort((x, y) => y.fit - x.fit);
}
export const pickAgent = (weights, opts) => rankAgents(weights, opts)[0]?.agent || null;

// Học từ kết quả: trung bình trượt có trọng số theo số mẫu.
export function learn(agentId, weights, outcome, reason, projectId = null, taskId = null) {
  const entries = Object.entries(weights || {}).filter(([k]) => SKILLS[k]);
  if (!entries.length) return;
  const max = Math.max(...entries.map(([, w]) => w));
  for (const [skill, w] of entries) {
    const c = get('SELECT score, samples FROM capabilities WHERE agent_id = ? AND skill = ?', agentId, skill);
    if (!c) continue;
    const alpha = Math.max(0.1, 1 / (c.samples + 2)) * (w / max);
    const score = Math.round((c.score + alpha * (outcome - c.score)) * 10) / 10;
    run('UPDATE capabilities SET score = ?, samples = samples + 1 WHERE agent_id = ? AND skill = ?', score, agentId, skill);
  }
  audit(projectId, taskId, 'system', 'registry.learn', { agent: agentId, outcome, reason, skills: Object.keys(weights) });
  emit('agents');
}

export function setScores(agentId, scores) {
  for (const [skill, score] of Object.entries(scores)) {
    if (!SKILLS[skill]) continue;
    run('UPDATE capabilities SET score = ? WHERE agent_id = ? AND skill = ?', Math.max(0, Math.min(100, Number(score))), agentId, skill);
  }
  audit(null, null, 'user', 'registry.manual_edit', { agent: agentId, scores });
  emit('agents');
}

// Chỉ số hiệu quả làm việc tính từ dữ liệu thực tế.
export function metrics(agentId) {
  const t = get(`SELECT COUNT(*) total,
      SUM(status = 'done') done, SUM(status = 'blocked') blocked,
      SUM(status = 'done' AND json_extract(result, '$.firstPass') = 1) first_pass,
      AVG(CASE WHEN status = 'done' THEN finished_at - started_at END) avg_ms
    FROM tasks WHERE executor_id = ? AND kind != 'final'`, agentId);
  const r = get('SELECT COUNT(*) runs, SUM(ok = 0) failed, SUM(cost_usd) cost FROM runs WHERE agent_id = ?', agentId);
  const caused = get('SELECT COUNT(*) n FROM bugs WHERE caused_by = ?', agentId).n;
  const found = get("SELECT COUNT(*) n FROM bugs WHERE found_by = ? AND status != 'rejected'", agentId).n;
  const tests = get(`SELECT COUNT(*) n, SUM(passed) p FROM tests WHERE task_id IN (SELECT id FROM tasks WHERE executor_id = ?)`, agentId);
  const finished = (t.done || 0) + (t.blocked || 0);
  return {
    tasks: t.total, done: t.done || 0, blocked: t.blocked || 0,
    completionRate: finished ? (t.done || 0) / finished : null,
    firstPassRate: t.done ? (t.first_pass || 0) / t.done : null,
    bugsCaused: caused, bugsFound: found,
    testPassRate: tests.n ? (tests.p || 0) / tests.n : null,
    avgMinutes: t.avg_ms ? t.avg_ms / 60000 : null,
    runs: r.runs, failedRuns: r.failed || 0, costUsd: r.cost || 0,
  };
}
