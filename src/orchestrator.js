// Multi-Agent Orchestrator: tự bầu trưởng nhóm, lập kế hoạch, phân công, thực hiện song song,
// kiểm tra chéo độc lập, phản biện có trọng tài, tự sửa lỗi có giới hạn, nghiệm thu cuối và báo cáo.
// Gồm: Task Scheduler, Agent Communication Bus, Independent Review Engine, Error Recovery Engine,
// Permission & Approval Engine, Budget & Usage Controller.
import path from 'node:path';
import { grantRead, applyApprovedEdit } from './chat-workspace.js';
import { all, get, run, update, now, uid, J, audit, emit, getSettings } from './db.js';
import { PROVIDERS } from './providers.js';
import { getAgent, listAgents, pickAgent, isUsable, markFailure, learn } from './registry.js';
import * as P from './prompts.js';
import * as W from './workspace.js';
import * as LIVE from './live.js';
import { isGradleCommand, isAndroidBuild, checkAndroidBuild, buildBlockReason } from './android-build.js';

const ACTIVE = new Set(); // task id đang chạy trong tiến trình này
const waiters = new Map(); // 'approval:<id>' | 'handoff:<id>' -> {resolve, reject, taskId}
const mainLocks = new Map();
class Cancelled extends Error {}
class Blocked extends Error {}
class BuildEnvironmentBlocked extends Blocked {}
class BudgetStop extends Error {}

// ---------- tiện ích ----------
export function loadProject(id) {
  const p = get('SELECT * FROM projects WHERE id = ?', id);
  if (!p) return null;
  p.analysis = J(p.analysis, {}); p.plan = J(p.plan, null); p.budget = J(p.budget, {});
  return p;
}
export function loadTask(id) {
  const t = get('SELECT * FROM tasks WHERE id = ?', id);
  if (!t) return null;
  t.acceptance = J(t.acceptance, []); t.depends = J(t.depends, []); t.skills = J(t.skills, {}); t.result = J(t.result, {});
  t.testCommand = t.test_command;
  return t;
}
const name = (id) => (id ? getAgent(id)?.name || id : 'Orchestrator');
function withMainLock(projectId, fn) {
  const prev = mainLocks.get(projectId) || Promise.resolve();
  const next = prev.then(fn, fn);
  mainLocks.set(projectId, next.catch(() => {}));
  return next;
}
function setTask(id, fields) { update('tasks', id, fields); emit('task', { taskId: id }); }
function setProject(id, fields) { update('projects', id, fields); emit('project', { projectId: id }); }

// ---------- Agent Communication Bus ----------
const SEVERITY_LABEL = { critical: 'Nghiêm trọng', major: 'Quan trọng', minor: 'Nhẹ' };
const REPORT_STATUS_LABEL = { done: 'Hoàn thành', need_help: 'Cần hỗ trợ', reassign: 'Đề nghị chuyển việc', blocked: 'Đang bị chặn' };
const severityLabel = (s) => SEVERITY_LABEL[s] || s || 'Ghi chú';
const reportStatusLabel = (s) => REPORT_STATUS_LABEL[s] || s || 'Báo cáo';

export function message(projectId, taskId, from, to, type, content) {
  run('INSERT INTO messages (project_id, task_id, from_agent, to_agent, type, content, created_at) VALUES (?,?,?,?,?,?,?)',
    projectId, taskId, from, to, type, typeof content === 'string' ? content : JSON.stringify(content), now());
  emit('message', { projectId, taskId });
}

// ---------- Permission & Approval Engine ----------
export function requestApproval(projectId, taskId, kind, title, detail) {
  const r = run('INSERT INTO approvals (project_id, task_id, kind, title, detail, created_at) VALUES (?,?,?,?,?,?)',
    projectId, taskId, kind, title, typeof detail === 'string' ? detail : JSON.stringify(detail, null, 2), now());
  audit(projectId, taskId, 'system', 'approval.request', { kind, title });
  emit('approval', { projectId });
  const id = Number(r.lastInsertRowid);
  fireApprovalHooks('requested', get('SELECT * FROM approvals WHERE id = ?', id));
  return id;
}
// Mô-đun khác (kết nối Zalo/Gmail...) đăng ký để được báo khi có yêu cầu mới hoặc khi người dùng quyết định.
const approvalHooks = [];
export const onApproval = (fn) => approvalHooks.push(fn);
function fireApprovalHooks(phase, row) {
  for (const fn of approvalHooks) Promise.resolve().then(() => fn(phase, row)).catch((e) => console.error('approval hook:', e.message));
}
function waitFor(key, taskId) {
  return new Promise((resolve, reject) => waiters.set(key, { resolve, reject, taskId }));
}
async function approvalGate(projectId, taskId, kind, title, detail) {
  const id = requestApproval(projectId, taskId, kind, title, detail);
  if (taskId) setTask(taskId, { status: 'waiting_approval' });
  const decision = await waitFor(`approval:${id}`, taskId);
  return decision;
}

export async function decideApproval(id, decision, note = '') {
  const a = get('SELECT * FROM approvals WHERE id = ?', id);
  if (!a || a.status !== 'pending') throw new Error('Yêu cầu phê duyệt không tồn tại hoặc đã xử lý');
  const status = decision === 'approve' ? 'approved' : 'rejected';
  if (a.kind === 'workspace_read' && status === 'approved') {
    const { workspaceId, channel, agentId, once, file } = JSON.parse(a.detail);
    grantRead(workspaceId, channel, agentId, once, file);
  }
  if (a.kind === 'workspace_edit' && status === 'approved') applyApprovedEdit(JSON.parse(a.detail));
  update('approvals', id, { status, note, decided_at: now() });
  audit(a.project_id, a.task_id, 'user', 'approval.decide', { id, kind: a.kind, status, note });
  emit('approval', { projectId: a.project_id });
  const w = waiters.get(`approval:${id}`);
  if (w) { waiters.delete(`approval:${id}`); w.resolve({ approved: status === 'approved', note }); }
  // Các phê duyệt dựa trên trạng thái (an toàn khi khởi động lại máy chủ).
  if (a.kind === 'plan') {
    if (status === 'approved') await activatePlan(a.project_id);
    else setProject(a.project_id, { status: 'needs_attention', report: `Kế hoạch bị từ chối: ${note}` });
  }
  if (a.kind === 'budget' && status === 'approved') {
    const p = loadProject(a.project_id);
    const b = p.budget;
    setProject(p.id, { budget: { ...b, maxAgentRuns: Math.ceil((b.maxAgentRuns || 0) * 1.5) || 40, maxMinutes: Math.ceil((b.maxMinutes || 0) * 1.5) || 120 }, status: 'running' });
  }
  if (a.kind === 'final' && !w) {
    const p = loadProject(a.project_id);
    if (p.status === 'awaiting_final_approval') {
      if (status === 'approved') await completeProject(p); else await reopenAfterFinal(p, [{ severity: 'major', title: 'Người dùng từ chối nghiệm thu', description: note || '(không ghi chú)' }]);
    }
  }
  if (a.kind !== 'workspace_read' && a.kind !== 'workspace_edit') tick();
  const decided = get('SELECT * FROM approvals WHERE id = ?', id);
  fireApprovalHooks('decided', decided);
  return decided;
}

// ---------- Bán tự động (manual handoff) ----------
async function manualHandoff(project, task, agent, role, prompt, cwd) {
  const r = run('INSERT INTO handoffs (project_id, task_id, agent_id, role, workdir, prompt, created_at) VALUES (?,?,?,?,?,?,?)',
    project.id, task?.id ?? null, agent.id, role, cwd, prompt, now());
  const id = Number(r.lastInsertRowid);
  if (task) setTask(task.id, { status: 'waiting_manual' });
  audit(project.id, task?.id, 'system', 'handoff.create', { agent: agent.id, role });
  emit('handoff', { projectId: project.id });
  const response = await waitFor(`handoff:${id}`, task?.id);
  if (task) setTask(task.id, { status: role === 'review' ? 'reviewing' : 'running' });
  return response;
}
// Rút phiếu bàn giao: nhiệm vụ quay lại vòng chọn AI và được giao cho AI khác (không tính là lỗi của AI bán tự động).
export function withdrawHandoff(id, reason = 'Người dùng chuyển phiếu sang AI khác') {
  const h = get('SELECT * FROM handoffs WHERE id = ?', id);
  if (!h || h.status !== 'pending') throw new Error('Phiếu bàn giao không tồn tại hoặc đã xử lý');
  update('handoffs', id, { status: 'cancelled', response: reason, resolved_at: now() });
  if (h.task_id) {
    const t = loadTask(h.task_id);
    if (t && t.executor_id === h.agent_id && t.pinned_executor) setTask(h.task_id, { pinned_executor: 0 });
    if (t && t.reviewer_id === h.agent_id && t.pinned_reviewer) setTask(h.task_id, { pinned_reviewer: 0 });
  }
  audit(h.project_id, h.task_id, 'user', 'handoff.withdraw', { id, agent: h.agent_id });
  emit('handoff', { projectId: h.project_id });
  const w = waiters.get(`handoff:${id}`);
  if (w) { waiters.delete(`handoff:${id}`); w.resolve({ withdrawn: true, reason: `${name(h.agent_id)}: ${reason}` }); }
  else if (h.task_id) { const t = loadTask(h.task_id); if (t && t.status === 'waiting_manual') setTask(h.task_id, { status: 'queued', executor_id: null, note: reason }); }
  tick();
  return get('SELECT * FROM handoffs WHERE id = ?', id);
}
export function resolveHandoff(id, responseText) {
  const h = get('SELECT * FROM handoffs WHERE id = ?', id);
  if (!h || h.status !== 'pending') throw new Error('Phiếu bàn giao không tồn tại hoặc đã xử lý');
  update('handoffs', id, { status: 'done', response: responseText, resolved_at: now() });
  audit(h.project_id, h.task_id, 'user', 'handoff.resolve', { id });
  emit('handoff', { projectId: h.project_id });
  const w = waiters.get(`handoff:${id}`);
  if (w) { waiters.delete(`handoff:${id}`); w.resolve(responseText); }
  for (const fn of handoffHooks) fn(h, responseText);
}
const handoffHooks = [];
export const onHandoffResolved = (fn) => handoffHooks.push(fn);

// ---------- Budget & Usage Controller ----------
export function usage(projectId) {
  const r = get('SELECT COUNT(*) runs, COALESCE(SUM(cost_usd),0) cost FROM runs WHERE project_id = ?', projectId);
  const p = get('SELECT started_at FROM projects WHERE id = ?', projectId);
  return { runs: r.runs, costUsd: r.cost, minutes: p?.started_at ? (now() - p.started_at) / 60000 : 0 };
}
function checkBudget(project, agent) {
  const b = project.budget || {};
  const u = usage(project.id);
  if (b.maxAgentRuns && u.runs >= b.maxAgentRuns) return `Đã dùng ${u.runs}/${b.maxAgentRuns} lượt gọi AI`;
  if (b.maxMinutes && u.minutes >= b.maxMinutes) return `Đã chạy ${Math.round(u.minutes)}/${b.maxMinutes} phút`;
  if (agent.kind === 'api') {
    if (!b.maxApiCostUsd) return 'Ngân sách API của dự án là 0 — không được tự phát sinh chi phí API';
    if (u.costUsd >= b.maxApiCostUsd) return `Chi phí API $${u.costUsd.toFixed(2)} đã chạm ngân sách $${b.maxApiCostUsd}`;
  }
  return null;
}
const allowApi = (project) => (project.budget?.maxApiCostUsd || 0) > 0;

// ---------- Gọi AI (có failover, ghi nhật ký, kiểm soát ngân sách) ----------
async function invoke({ project, task, agent, role, prompt, mode, cwd }) {
  const over = checkBudget(project, agent);
  if (over) {
    if (agent.kind === 'api' && allowApi(project) === false) return { ok: false, error: over, errorKind: 'budget' };
    setProject(project.id, { status: 'paused' });
    requestApproval(project.id, task?.id, 'budget', 'Vượt ngân sách — cho phép tiếp tục?', `${over}. Phê duyệt để nới ngân sách thêm 50% và tiếp tục.`);
    throw new BudgetStop(over);
  }
  if (agent.kind === 'manual') {
    const text = await manualHandoff(project, task, agent, role, prompt, cwd);
    if (text && typeof text === 'object' && text.withdrawn) return { ok: false, error: text.reason, errorKind: 'withdrawn' };
    run('INSERT INTO runs (project_id, task_id, agent_id, role, ok, cost_usd, duration_ms, started_at, ended_at) VALUES (?,?,?,?,1,0,0,?,?)', project.id, task?.id ?? null, agent.id, role, now(), now());
    return { ok: true, text };
  }
  const s = getSettings();
  const timeoutMs = Math.max(2, task?.time_limit_min || s.agentTimeoutMin) * 60000;
  const started = now();
  audit(project.id, task?.id, agent.id, `agent.run.${role}`, { mode });
  let res;
  const liveToken = LIVE.begin(agent.id, { role, projectId: project.id, taskId: task?.id ?? null, skills: task?.skills || null });
  try { res = await PROVIDERS[agent.provider].run(agent, { prompt, cwd, mode, timeoutMs }); } catch (e) { res = { ok: false, error: e.message, errorKind: 'other' }; } finally { LIVE.end(agent.id, liveToken); }
  run(`INSERT INTO runs (project_id, task_id, agent_id, role, ok, error, input_tokens, output_tokens, cost_usd, duration_ms, started_at, ended_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, project.id, task?.id ?? null, agent.id, role, res.ok ? 1 : 0, res.error ?? null,
  res.usage?.input ?? null, res.usage?.output ?? null, res.costUsd ?? null, now() - started, started, now());
  emit('run', { projectId: project.id });
  if (!res.ok) {
    markFailure(agent.id, res.errorKind, res.error);
    audit(project.id, task?.id, agent.id, 'agent.run.failed', { role, error: res.error, kind: res.errorKind });
    if (res.errorKind === 'quota') learn(agent.id, { cost_efficiency: 1 }, 20, 'hết hạn mức', project.id, task?.id);
  } else {
    const min = (now() - started) / 60000;
    learn(agent.id, { speed: 1 }, Math.max(10, Math.min(100, 100 - min * 4)), `thời gian ${min.toFixed(1)} phút`, project.id, task?.id);
  }
  return res;
}

// Gọi một AI cho vai trò không ghi tệp; nếu lỗi kết nối thì chuyển sang AI khác đủ năng lực.
async function invokeWithFailover({ project, task, weights, exclude = [], preferred, role, buildPrompt, cwd, mode = 'read', allowManual = true }) {
  const tried = [...exclude];
  let agent = preferred && isUsable(getAgent(preferred)) && !tried.includes(preferred) ? getAgent(preferred) : null;
  for (let i = 0; i < 6; i++) {
    agent = agent || pickAgent(weights, { exclude: tried, allowManual, allowApi: allowApi(project) });
    if (!agent) return { agent: null, res: null };
    const kind = agent.kind;
    const res = await invoke({ project, task, agent, role, prompt: await buildPrompt(kind), mode, cwd });
    if (res.ok) return { agent, res };
    tried.push(agent.id);
    message(project.id, task?.id, 'orchestrator', null, 'system', `${agent.name} không thực hiện được vai trò ${role} (${res.error}). Chuyển sang AI khác.`);
    agent = null;
  }
  return { agent: null, res: null };
}

// ---------- Shared Project Memory ----------
function memoryText(project) {
  const parts = [`Yêu cầu đã thống nhất: ${project.goal}`];
  if (project.analysis?.summary) parts.push(`Phân tích: ${project.analysis.summary}`);
  const decisions = all("SELECT content FROM memory WHERE project_id = ? AND kind = 'decision' ORDER BY id", project.id).map((r) => `- ${r.content}`);
  if (decisions.length) parts.push(`Quyết định kỹ thuật:\n${decisions.join('\n')}`);
  const done = all("SELECT key, title, result FROM tasks WHERE project_id = ? AND status = 'done' ORDER BY finished_at", project.id)
    .map((t) => `- ${t.key} ${t.title}: ${(J(t.result, {}).summary || '').slice(0, 300)}`);
  if (done.length) parts.push(`Nhiệm vụ đã hoàn thành:\n${done.join('\n')}`);
  const lessons = all("SELECT title, content FROM memory WHERE kind = 'lesson' ORDER BY id DESC LIMIT 8").map((r) => `- ${r.title}: ${r.content.slice(0, 300)}`);
  if (lessons.length) parts.push(`Kinh nghiệm từ các nhiệm vụ trước:\n${lessons.join('\n')}`);
  return parts.join('\n\n').slice(0, 9000);
}
function remember(projectId, kind, title, content) {
  run('INSERT INTO memory (project_id, kind, title, content, created_at) VALUES (?,?,?,?,?)', projectId, kind, title, content, now());
}
async function syncMemoryFiles(project) {
  const decisions = all("SELECT content FROM memory WHERE project_id = ? AND kind = 'decision' ORDER BY id", project.id);
  const lessons = all("SELECT title, content FROM memory WHERE kind = 'lesson' ORDER BY id DESC LIMIT 30");
  await withMainLock(project.id, async () => {
    W.writeMemoryFile(project.workspace, 'DECISIONS.md', `# Quyết định kỹ thuật\n\n${decisions.map((d) => `- ${d.content}`).join('\n')}\n`);
    W.writeMemoryFile(project.workspace, 'LESSONS.md', `# Kinh nghiệm\n\n${lessons.map((l) => `- **${l.title}**: ${l.content}`).join('\n')}\n`);
    await W.commitMain(project.workspace, 'Cập nhật bộ nhớ dự án');
  });
}

// ---------- Khởi tạo dự án: phân tích -> bầu trưởng nhóm & giám sát -> lập kế hoạch -> phản biện ----------
export async function createProject({ title, goal, level, testCommand, budget, chatOrder, workspaceDir }) {
  const s = getSettings();
  const id = uid('p_');
  const workspace = await W.initWorkspace(id, { title, goal, input: chatOrder?.input, customDir: workspaceDir });
  run(`INSERT INTO projects (id, title, goal, level, status, test_command, workspace, budget, created_at, updated_at, started_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`, id, title, goal, Number(level || s.defaultLevel), 'planning', testCommand || '', workspace,
  JSON.stringify({ ...s.defaultBudget, ...(budget || {}) }), now(), now(), now());
  audit(id, null, 'user', 'project.create', { title, level });
  if (chatOrder) {
    run('INSERT INTO chat_work_orders (message_id, project_id) VALUES (?,?)', chatOrder.messageId, id);
    const project = loadProject(id);
    createTask(project, {
      key: 'T1', title, goal, inputs: chatOrder.input ? '.aihub/INPUT.md' : '.aihub/REQUIREMENTS.md',
      outputs: 'Báo cáo Markdown trong workspace dự án', acceptance: chatOrder.acceptance,
      skills: chatOrder.skills, executorId: chatOrder.agentId, depends: [],
    });
    setProject(id, { status: 'running' });
    tick();
    emit('project', { projectId: id });
    return loadProject(id);
  }
  emit('project', { projectId: id });
  planProject(id).catch((e) => {
    setProject(id, { status: 'needs_attention', report: `Lỗi khi lập kế hoạch: ${e.message}` });
    audit(id, null, 'system', 'project.plan_failed', { error: e.message });
  });
  return loadProject(id);
}

const teamSummary = () => listAgents().filter(isUsable)
  .map((a) => `- ${a.name} [${a.kind}] — điểm cao nhất: ${Object.entries(a.scores).sort((x, y) => y[1].score - x[1].score).slice(0, 4).map(([k, v]) => `${k} ${Math.round(v.score)}`).join(', ')}`).join('\n');

async function planProject(projectId) {
  let project = loadProject(projectId);
  const cwd = project.workspace;
  // 1-4. Phân tích mục tiêu, loại dự án, độ phức tạp, năng lực cần thiết.
  const an = await invokeWithFailover({ project, role: 'analysis', weights: { business_analysis: 3, logic: 2, research: 1 }, allowManual: false,
    buildPrompt: () => P.analysisPrompt(project.goal, memoryText(project)), cwd });
  if (!an.agent) throw new Blocked('Không có AI nào đang kết nối để phân tích mục tiêu. Hãy kiểm tra kết nối ở trang "Đội AI".');
  const analysis = P.extractJson(an.res.text) || { summary: an.res.text.slice(0, 2000), requiredSkills: { coding: 3, architecture: 2 } };
  message(projectId, null, an.agent.id, null, 'analysis', analysis.summary || '');
  setProject(projectId, { analysis, test_command: project.test_command || analysis.suggestedTestCommand || '' });
  project = loadProject(projectId);

  // 5-6. Bầu trưởng nhóm (ưu tiên Claude làm quản lý khi khả dụng) và AI giám sát độc lập.
  const req = analysis.requiredSkills || {};
  const leaderW = { architecture: 3, business_analysis: 2, logic: 2, documentation: 1, ...Object.fromEntries(Object.entries(req).map(([k, v]) => [k, Number(v) || 1])) };
  const apiOk = allowApi(project);
  const preferredManager = listAgents().find((a) => /claude|anthropic/.test(a.provider) && isUsable(a) && (apiOk || a.kind !== 'api'));
  const leader = preferredManager || pickAgent(leaderW, { allowManual: false, allowApi: apiOk });
  if (!leader) throw new Blocked('Không có AI đủ điều kiện làm trưởng nhóm.');
  const supervisor = pickAgent({ testing: 3, security: 2, logic: 2, accuracy: 3 }, { exclude: [leader.id], allowManual: false, allowApi: apiOk });
  setProject(projectId, { leader_id: leader.id, supervisor_id: supervisor?.id || null });
  message(projectId, null, 'orchestrator', null, 'team', `Trưởng nhóm: ${leader.name}. Giám sát độc lập: ${supervisor ? supervisor.name : 'KHÔNG CÓ AI THỨ HAI — người dùng sẽ kiểm tra thay'}.`);
  audit(projectId, null, 'orchestrator', 'team.elected', { leader: leader.id, supervisor: supervisor?.id, leaderWeights: leaderW });

  // 7. Trưởng nhóm lập kế hoạch; giám sát phản biện; tối đa 1 lần lập lại.
  let plan = null, critique = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    const lp = await invokeWithFailover({ project, role: 'plan', preferred: leader.id, weights: leaderW, allowManual: false,
      buildPrompt: () => P.planPrompt({ goal: project.goal, analysis, team: teamSummary(), mem: memoryText(project), critique }), cwd });
    if (!lp.agent) throw new Blocked('Trưởng nhóm và các AI dự phòng không lập được kế hoạch.');
    if (lp.agent.id !== leader.id) setProject(projectId, { leader_id: lp.agent.id });
    plan = P.extractJson(lp.res.text);
    if (!plan?.tasks?.length) throw new Blocked(`Kế hoạch không hợp lệ (không có danh sách nhiệm vụ JSON). Phản hồi: ${lp.res.text.slice(0, 500)}`);
    message(projectId, null, lp.agent.id, 'all', 'plan', `${plan.summary || ''}\n${plan.tasks.map((t, idx) => `• Bước ${idx + 1}: ${t.title}`).join('\n')}`);
    if (!supervisor || attempt === 1) break;
    const rv = await invokeWithFailover({ project, role: 'plan_review', preferred: supervisor.id, exclude: [lp.agent.id], weights: { logic: 3, architecture: 2, testing: 2 }, allowManual: false,
      buildPrompt: () => P.planReviewPrompt({ goal: project.goal, plan }), cwd });
    if (!rv.agent) break;
    const verdict = P.extractJson(rv.res.text) || { verdict: 'accept', issues: [] };
    const blocking = (verdict.issues || []).filter((i) => ['critical', 'major'].includes(i.severity));
    message(projectId, null, rv.agent.id, lp.agent.id, 'critique', `${verdict.verdict === 'reject' ? 'Yêu cầu sửa kế hoạch' : 'Chấp thuận kế hoạch'}: ${verdict.summary || ''}\n${(verdict.issues || []).map((i) => `- [${severityLabel(i.severity)}] ${i.title}: ${i.description}`).join('\n')}`);
    if (verdict.verdict !== 'reject' || !blocking.length) break;
    critique = blocking.map((i) => `- [${i.severity}] ${i.title}: ${i.description} (căn cứ: ${i.evidence || ''})`).join('\n');
  }
  for (const d of plan.decisions || []) remember(projectId, 'decision', 'Kế hoạch', d);
  setProject(projectId, { plan, test_command: project.test_command || plan.projectTestCommand || '' });
  project = loadProject(projectId);
  await syncMemoryFiles(project);

  if (project.level <= 2) {
    setProject(projectId, { status: 'awaiting_plan_approval' });
    requestApproval(projectId, null, 'plan', 'Phê duyệt kế hoạch dự án', plan);
  } else {
    await activatePlan(projectId);
  }
}

async function activatePlan(projectId) {
  const project = loadProject(projectId);
  if (get('SELECT COUNT(*) n FROM tasks WHERE project_id = ?', projectId).n) { setProject(projectId, { status: 'running' }); return; }
  const keyToId = {};
  for (const t of project.plan.tasks) keyToId[t.key] = uid('t_');
  for (const t of project.plan.tasks) {
    const skills = t.skills && Object.keys(t.skills).length ? t.skills : { coding: 3 };
    createTask(project, {
      id: keyToId[t.key], key: t.key, title: t.title, goal: t.goal, inputs: t.inputs, outputs: t.outputs,
      acceptance: t.acceptance || [], priority: t.priority || 3, depends: (t.dependsOn || []).map((k) => keyToId[k]).filter(Boolean),
      skills, test_command: t.testCommand || '', time_limit_min: t.timeLimitMin || null,
    });
  }
  setProject(projectId, { status: 'running' });
  audit(projectId, null, 'orchestrator', 'plan.activated', { tasks: project.plan.tasks.length });
  tick();
}

function pickExecutorFor(project, skills, extraExclude = []) {
  const leaderExclude = getSettings().leaderPlansOnly !== false && project.leader_id ? [project.leader_id] : [];
  const ex = [...new Set([...extraExclude, ...leaderExclude])];
  return pickAgent(skills, { exclude: ex, allowApi: allowApi(project) })
    || pickAgent(skills, { exclude: extraExclude, allowApi: allowApi(project) });
}

function createTask(project, t) {
  const executor = t.executorId ? getAgent(t.executorId) : pickExecutorFor(project, t.skills);
  const preferLeaderReview = getSettings().leaderPlansOnly !== false && project.leader_id && project.leader_id !== executor?.id && isUsable(getAgent(project.leader_id));
  const reviewer = preferLeaderReview
    ? getAgent(project.leader_id)
    : pickAgent({ ...t.skills, testing: 3, accuracy: 2 }, { exclude: executor ? [executor.id] : [], allowApi: allowApi(project) });
  const id = t.id || uid('t_');
  run(`INSERT INTO tasks (id, project_id, key, kind, parent_id, title, goal, inputs, outputs, acceptance, priority, depends, skills, test_command,
       time_limit_min, executor_id, reviewer_id, status, branch, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  id, project.id, t.key, t.kind || 'work', t.parent_id || null, t.title, t.goal || '', t.inputs || '', t.outputs || '',
  JSON.stringify(t.acceptance || []), t.priority || 3, JSON.stringify(t.depends || []), JSON.stringify(t.skills), t.test_command || '',
  t.time_limit_min || null, executor?.id || null, reviewer?.id || null, 'queued', `task/${t.key.replace(/[^\w.-]/g, '_')}-${id.slice(-4)}`, now(), now());
  if (t.executorId) setTask(id, { pinned_executor: 1 });
  message(project.id, id, project.leader_id || 'orchestrator', executor?.id, 'assign',
    `Giao nhiệm vụ "${t.title}". Thực hiện: ${executor?.name || '(chưa có AI khả dụng)'}; kiểm tra độc lập: ${reviewer?.name || '(chưa có — người dùng kiểm tra)'}.`);
  emit('task', { taskId: id });
  return id;
}

// ---------- Task Scheduler ----------
let tickTimer = null;
export function tick() {
  clearTimeout(tickTimer);
  tickTimer = setTimeout(schedule, 50);
}
function schedule() {
  const s = getSettings();
  for (const p of all("SELECT id FROM projects WHERE status = 'running'")) {
    const project = loadProject(p.id);
    const tasks = all('SELECT id FROM tasks WHERE project_id = ?', p.id).map((r) => loadTask(r.id));
    const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
    const activeCount = tasks.filter((t) => ACTIVE.has(t.id)).length;
    let slots = s.maxParallel - activeCount;
    const depDone = (t) => t.depends.every((d) => ['done', 'cancelled'].includes(byId[d]?.status));
    const ready = tasks.filter((t) => t.status === 'queued' && !ACTIVE.has(t.id) && depDone(t))
      .sort((a, b) => a.priority - b.priority);
    for (const t of ready) {
      if (slots <= 0) break;
      let ex = t.executor_id ? getAgent(t.executor_id) : null;
      const exBusy = ex && ex.kind !== 'manual' && tasks.some((o) => o.id !== t.id && ACTIVE.has(o.id) && o.executor_id === ex.id);
      if (!t.pinned_executor && (!isUsable(ex) || exBusy)) {
        const alt = pickExecutorFor(project, t.skills, exBusy && ex ? [ex.id] : []);
        const altBusy = alt && alt.kind !== 'manual' && tasks.some((o) => ACTIVE.has(o.id) && o.executor_id === alt.id);
        if (alt && !altBusy) { setTask(t.id, { executor_id: alt.id }); t.executor_id = alt.id; ex = alt; } else if (exBusy || !alt) continue;
      }
      if (!ex) continue;
      if (exBusy && t.pinned_executor) continue;
      slots--;
      ACTIVE.add(t.id);
      runTask(t.id).finally(() => { ACTIVE.delete(t.id); tick(); });
    }
    const fresh = all('SELECT status FROM tasks WHERE project_id = ?', p.id).map((r) => r.status);
    const nothingActive = !tasks.some((t) => ACTIVE.has(t.id));
    if (nothingActive && fresh.length && fresh.every((st) => ['done', 'cancelled'].includes(st)) && fresh.includes('done')) {
      finalizeProject(p.id).catch((e) => setProject(p.id, { status: 'needs_attention', report: `Lỗi nghiệm thu cuối: ${e.message}` }));
    } else if (nothingActive && ready.length === 0 && fresh.some((st) => st === 'blocked')) {
      const queued = fresh.filter((st) => st === 'queued').length;
      if (!tasks.some((t) => t.status === 'queued' && depDone(t))) {
        setProject(p.id, { status: 'needs_attention' });
        audit(p.id, null, 'orchestrator', 'project.stalled', { queued });
      }
    }
  }
}
setInterval(schedule, 5000).unref();

function alive(taskId) {
  const t = loadTask(taskId);
  if (!t || t.status === 'cancelled') throw new Cancelled('Nhiệm vụ đã bị hủy');
  return t;
}

// ---------- Thực hiện một nhiệm vụ ----------
async function runTask(taskId) {
  let task = loadTask(taskId);
  let project = loadProject(task.project_id);
  const s = getSettings();
  try {
    setTask(taskId, { status: 'running', started_at: task.started_at || now() });
    if (project.level === 1 && !task.result.startApproved) {
      const d = await approvalGate(project.id, taskId, 'task_start', `Bắt đầu nhiệm vụ ${task.key}: ${task.title}?`, { executor: name(task.executor_id), goal: task.goal, acceptance: task.acceptance });
      if (!d.approved) { setTask(taskId, { status: 'cancelled', note: `Người dùng không duyệt: ${d.note}` }); return; }
      setTask(taskId, { result: { ...task.result, startApproved: true }, status: 'running' });
    }
    const wt = await W.createWorktree(project.workspace, project.id, taskId, task.branch);
    setTask(taskId, { worktree: wt });
    task = alive(taskId);

    let fix = null;
    let firstPass = true;
    const invalidIssues = new Set();
    let lastReviewerFoundBlocking = null;
    for (let round = task.round || 0; ; round++) {
      task = alive(taskId);
      project = loadProject(task.project_id);
      setTask(taskId, { round, status: fix ? 'fixing' : 'running' });

      // 1) Thực hiện (có failover và đề nghị chuyển việc).
      const resumeExisting = task.result.resumeBuild === true || task.result.resumeReview === true;
      const executorBeforeRetry = resumeExisting ? getAgent(task.executor_id) : null;
      if (resumeExisting && !executorBeforeRetry) throw new Blocked('Chưa xác định được AI phụ trách lần trước');
      const { agent: executor, report } = resumeExisting
        ? { agent: executorBeforeRetry, report: { status: 'done', summary: task.result.summary || 'Nghiệm thu bản đã có trong worktree', files: task.result.files || [] } }
        : await executeWithFailover(project, task, wt, fix);
      task = alive(taskId);
      message(project.id, taskId, executor.id, task.reviewer_id, 'report', `${reportStatusLabel(report.status)}: ${report.summary || ''}`);

      // 2) Yêu cầu giữa các AI (hỗ trợ, giải thích, tài liệu, phê duyệt).
      await handleRequests(project, task, executor, report, wt);

      // 3) Phản biện lỗi: trọng tài độc lập phân xử dựa trên bằng chứng.
      if (fix && report.disputes?.length) {
        await arbitrate(project, task, executor, fix, report.disputes, wt, invalidIssues);
      }

      // 4) Commit, đồng bộ main, kiểm thử tự động.
      await W.commitWorktree(wt, executor.name, `${task.key}: ${report.summary?.slice(0, 120) || task.title} (vòng ${round})`);
      const { conflicts } = await W.syncWithMain(wt);
      const markers = conflicts.length ? conflicts : await W.hasConflictMarkers(wt);
      setTask(taskId, { status: 'testing' });
      const tests = await runTaskTests(project, task, wt);

      // 5) Kiểm tra độc lập (không bao giờ là người thực hiện).
      setTask(taskId, { status: 'reviewing' });
      const review = await independentReview(project, task, executor, wt, tests);
      task = alive(taskId);
      const issues = (review.issues || []).filter((i) => !invalidIssues.has(i.title));
      const blocking = issues.filter((i) => ['critical', 'major'].includes(i.severity));
      for (const i of blocking) {
        run('INSERT INTO bugs (project_id, task_id, severity, title, description, found_by, caused_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)',
          project.id, taskId, i.severity, i.title, `${i.description}${i.evidence ? `\nCăn cứ: ${i.evidence}` : ''}`, review.reviewerId || 'user', executor.id, now(), now());
      }
      if (blocking.length) emit('bug', { projectId: project.id });

      // Đánh giá người kiểm tra theo kết quả thực tế.
      if (review.reviewerId) {
        if (review.verdict === 'accept' && tests && !tests.passed) learn(review.reviewerId, { testing: 3, accuracy: 2 }, 30, 'chấp thuận nhưng kiểm thử thất bại', project.id, taskId);
        if (blocking.length) lastReviewerFoundBlocking = review.reviewerId;
      }

      const testsOk = !tests || tests.passed;
      if (review.verdict === 'accept' && testsOk && !blocking.length && !markers.length) {
        // 6) Phê duyệt hợp nhất ở cấp 1, rồi hợp nhất vào main.
        if (project.level === 1) {
          const d = await approvalGate(project.id, taskId, 'merge', `Hợp nhất nhiệm vụ ${task.key} vào main?`, { summary: report.summary, review: review.summary });
          if (!d.approved && resumeExisting) throw new Blocked(`Bạn yêu cầu sửa trước khi hợp nhất. ${d.note || ''}`);
          if (!d.approved) { fix = { round: round + 1, reviewer: 'Người dùng', issues: [{ severity: 'major', title: 'Người dùng yêu cầu sửa', description: d.note || '' }] }; firstPass = false; continue; }
        }
        const merged = await withMainLock(project.id, () => W.mergeToMain(project.workspace, task.branch, `Hợp nhất ${task.key}: ${task.title}`));
        if (!merged.ok) {
          if (resumeExisting) throw new Blocked(`Không hợp nhất được bản đã nghiệm thu: ${merged.error}`);
          fix = { round: round + 1, reviewer: 'Orchestrator', issues: [{ severity: 'major', title: 'Không hợp nhất được vào main', description: merged.error }] };
          firstPass = false;
          if (round + 1 > s.maxFixRounds) throw new Blocked(`Không hợp nhất được vào main: ${merged.error}`);
          continue;
        }
        run("UPDATE bugs SET status = 'fixed', fixed_by = ?, updated_at = ? WHERE task_id = ? AND status = 'open'", executor.id, now(), taskId);
        setTask(taskId, { status: 'done', finished_at: now(), result: { ...loadTask(taskId).result, firstPass, rounds: round, summary: report.summary, files: report.files } });
        message(project.id, taskId, review.reviewerId || 'user', executor.id, 'accept', `Nghiệm thu "${task.title}": ${review.summary || 'đạt'}`);
        learn(executor.id, task.skills, firstPass ? 100 : Math.max(40, 100 - 20 * round), firstPass ? 'đạt nghiệm thu lần đầu' : `đạt sau ${round} vòng sửa`, project.id, taskId);
        if (lastReviewerFoundBlocking) learn(lastReviewerFoundBlocking, { testing: 3, logic: 2, accuracy: 2 }, 90, 'phát hiện lỗi thật, đã được sửa', project.id, taskId);
        else if (review.reviewerId) learn(review.reviewerId, { testing: 1, accuracy: 1 }, 70, 'nghiệm thu đúng, kiểm thử đạt', project.id, taskId);
        if (round >= 2) remember(null, 'lesson', `${task.title} cần ${round} vòng sửa`, all('SELECT title FROM bugs WHERE task_id = ?', taskId).map((b) => b.title).join('; '));
        await W.removeWorktree(project.workspace, wt);
        audit(project.id, taskId, 'orchestrator', 'task.done', { rounds: round, firstPass });
        return;
      }

      // 7) Chưa đạt -> vòng sửa lỗi kế tiếp (giới hạn số vòng).
      firstPass = false;
      const problems = [...blocking];
      if (!testsOk) problems.push({ severity: 'critical', title: 'Kiểm thử tự động thất bại', description: `Lệnh "${tests.command}" trả về exit ${tests.exitCode}`, evidence: tests.output.slice(-1500) });
      if (markers.length) problems.push({ severity: 'critical', title: 'Còn xung đột Git', description: `Tệp: ${markers.join(', ')}` });
      if (!problems.length) problems.push(...issues.map((i) => ({ ...i, severity: 'major' })), ...(issues.length ? [] : [{ severity: 'major', title: 'Chưa được nghiệm thu', description: review.summary || 'Người kiểm tra từ chối mà không nêu chi tiết' }]));
      if (resumeExisting) throw new Blocked(`Bản hiện tại chưa đạt: ${problems.map((p) => p.description).join('; ')}`);
      if (round + 1 > s.maxFixRounds) {
        throw new Blocked(`Vượt giới hạn ${s.maxFixRounds} vòng sửa lỗi. Vấn đề còn lại: ${problems.map((p) => p.title).join('; ')}`);
      }
      fix = { round: round + 1, reviewer: name(review.reviewerId), issues: problems, tests, conflicts: markers };
      message(project.id, taskId, review.reviewerId || 'orchestrator', executor.id, 'fix_request', problems.map((p) => `- [${severityLabel(p.severity)}] ${p.title}: ${p.description}`).join('\n'));
    }
  } catch (e) {
    const t = loadTask(taskId);
    if (e instanceof Cancelled || t?.status === 'cancelled') { setTask(taskId, { status: 'cancelled' }); return; }
    if (e instanceof BudgetStop) { setTask(taskId, { status: 'queued', note: e.message }); return; }
    const reason = e instanceof Blocked ? e.message : `Lỗi hệ thống: ${e.message}`;
    setTask(taskId, { status: 'blocked', note: reason });
    if (t?.executor_id && !(e instanceof BuildEnvironmentBlocked)) learn(t.executor_id, t.skills, 15, 'không hoàn thành nhiệm vụ', t.project_id, taskId);
    remember(null, 'lesson', `Nhiệm vụ bị chặn: ${t?.title}`, reason);
    requestApproval(t.project_id, taskId, 'help', `Nhiệm vụ ${t.key} cần hỗ trợ`, `${reason}\n\nBạn có thể: đổi AI phụ trách rồi chạy lại, chạy lại với cùng AI, hoặc hủy nhiệm vụ.`);
    message(t.project_id, taskId, 'orchestrator', 'user', 'escalate', reason);
    audit(t.project_id, taskId, 'orchestrator', 'task.blocked', { reason });
  }
}

async function executeWithFailover(project, task, wt, fix) {
  const tried = [];
  let reassigned = false;
  for (let i = 0; i < 6; i++) {
    task = alive(task.id);
    let agent = task.executor_id ? getAgent(task.executor_id) : null;
    if (!isUsable(agent) || tried.includes(agent?.id)) {
      if (task.pinned_executor && agent && !tried.includes(agent.id)) throw new Blocked(`AI được chỉ định (${agent.name}) hiện không khả dụng: ${agent.status_reason || ''}`);
      agent = pickExecutorFor(project, task.skills, [...tried, task.reviewer_id].filter(Boolean))
        || pickExecutorFor(project, task.skills, tried);
      if (!agent) throw new Blocked('Không còn AI khả dụng để thực hiện nhiệm vụ (mất kết nối, hết hạn mức hoặc ngoài ngân sách).');
      setTask(task.id, { executor_id: agent.id });
      message(project.id, task.id, 'orchestrator', agent.id, 'assign', `Chuyển nhiệm vụ "${task.title}" cho ${agent.name}.`);
    }
    const snapshot = agent.kind === 'api' ? (await W.snapshotFiles(wt)).text : null;
    const prompt = P.executePrompt({ task, mem: memoryText(project), kind: agent.kind, snapshot, fix });
    const res = await invoke({ project, task, agent, role: fix ? 'fix' : 'execute', prompt, mode: 'write', cwd: wt });
    if (!res.ok) { tried.push(agent.id); message(project.id, task.id, 'orchestrator', null, 'system', `${agent.name} lỗi: ${res.error}`); continue; }
    const report = P.extractJson(res.text) || { status: 'done', summary: res.text.slice(-1500), unparsed: true };
    if (agent.kind === 'api' || (agent.kind === 'manual' && Array.isArray(report.files))) {
      const applied = W.applyFileChanges(wt, report.files || []);
      report.files = applied;
    }
    if (report.status === 'reassign' && !reassigned && !task.pinned_executor) {
      reassigned = true; tried.push(agent.id);
      message(project.id, task.id, agent.id, 'orchestrator', 'reassign_request', report.summary || 'Đề nghị chuyển nhiệm vụ');
      setTask(task.id, { executor_id: null });
      continue;
    }
    if (report.status === 'blocked') throw new Blocked(`${agent.name} báo không thể hoàn thành: ${report.summary || ''}`);
    return { agent, report };
  }
  throw new Blocked('Đã thử nhiều AI nhưng không AI nào thực hiện được nhiệm vụ.');
}

async function handleRequests(project, task, from, report, wt) {
  const reqs = (report.requests || []).slice(0, 3);
  if (report.status === 'need_help' && !reqs.some((r) => r.type === 'help')) reqs.push({ type: 'help', skill: 'coding', content: report.summary || 'Cần hỗ trợ hoàn thành nhiệm vụ' });
  for (const r of reqs) {
    message(project.id, task.id, from.id, null, `request_${r.type}`, r.content || '');
    if (r.type === 'approval') { requestApproval(project.id, task.id, 'agent_request', `${from.name} đề nghị một hành động cần phê duyệt`, r.content); continue; }
    const weights = { [r.skill && r.skill in from.scores ? r.skill : 'coding']: 3, accuracy: 1 };
    const mode = r.type === 'help' ? 'write' : 'read';
    const out = await invokeWithFailover({ project, task, role: `request_${r.type}`, weights, exclude: [from.id], mode, cwd: wt,
      buildPrompt: async (kind) => (kind === 'api' && mode === 'write'
        ? P.executePrompt({ task: { ...task, goal: `${task.goal}\n\nYÊU CẦU HỖ TRỢ TỪ ${from.name}: ${r.content}` }, mem: memoryText(project), kind, snapshot: (await W.snapshotFiles(wt)).text })
        : P.helpPrompt({ task, request: r, from: from.name })) });
    if (!out.agent) { message(project.id, task.id, 'orchestrator', from.id, 'system', `Không có AI nào khác đáp ứng yêu cầu "${r.type}".`); continue; }
    const rep = P.extractJson(out.res.text);
    if (out.agent.kind === 'api' && mode === 'write' && rep?.files) W.applyFileChanges(wt, rep.files);
    message(project.id, task.id, out.agent.id, from.id, `reply_${r.type}`, (rep?.summary || out.res.text).slice(0, 4000));
  }
}

async function arbitrate(project, task, executor, fix, disputes, wt, invalidIssues) {
  const out = await invokeWithFailover({ project, task, role: 'arbitrate', weights: { logic: 3, accuracy: 3, research: 1 },
    exclude: [executor.id, task.reviewer_id].filter(Boolean), allowManual: false, cwd: wt,
    buildPrompt: () => P.arbitratePrompt({ task, issues: fix.issues, disputes, tests: fix.tests }) });
  if (!out.agent) { message(project.id, task.id, 'orchestrator', null, 'system', 'Không có AI thứ ba làm trọng tài; giữ nguyên ý kiến người kiểm tra.'); return; }
  const rulings = P.extractJson(out.res.text)?.rulings || [];
  for (const r of rulings) {
    const issue = fix.issues[r.issue - 1];
    if (!issue) continue;
    message(project.id, task.id, out.agent.id, null, 'ruling', `Lỗi #${r.issue} "${issue.title}": ${r.valid ? 'HỢP LỆ' : 'KHÔNG HỢP LỆ'} — ${r.reason}`);
    if (!r.valid) {
      invalidIssues.add(issue.title);
      run("UPDATE bugs SET status = 'rejected', updated_at = ? WHERE task_id = ? AND title = ?", now(), task.id, issue.title);
      const rid = get('SELECT reviewer_id FROM tasks WHERE id = ?', task.id).reviewer_id;
      if (rid) learn(rid, { testing: 2, accuracy: 3 }, 25, 'nêu lỗi bị trọng tài bác bỏ', project.id, task.id);
    }
  }
}

export function taskTestCommand(project, task) {
  return task.test_command || (task.result?.testPolicy === 'review_only' ? '' : project.test_command);
}

async function runTaskTests(project, task, wt) {
  const cmd = taskTestCommand(project, task);
  if (isGradleCommand(cmd) && isAndroidBuild(cmd, project.goal)) {
    const report = checkAndroidBuild({ cwd: wt, command: cmd });
    if (!report.ready) throw new BuildEnvironmentBlocked(`Chờ môi trường Android. ${buildBlockReason(report)} Bản làm việc được giữ lại.`);
  }
  if (!cmd) return null;
  const s = getSettings();
  const r = await W.runTests(wt, cmd, s.testTimeoutMin * 60000);
  run('INSERT INTO tests (project_id, task_id, command, exit_code, passed, output, duration_ms, created_at) VALUES (?,?,?,?,?,?,?,?)',
    project.id, task.id, cmd, r.exitCode, r.passed ? 1 : 0, r.output, r.ms, now());
  emit('test', { projectId: project.id });
  return r;
}

async function independentReview(project, task, executor, wt, tests) {
  const diff = await W.diffAgainstMain(wt);
  const weights = { ...task.skills, testing: 3, accuracy: 2, security: 1 };
  let preferred = task.reviewer_id && task.reviewer_id !== executor.id ? task.reviewer_id : null;
  const out = await invokeWithFailover({ project, task, role: 'review', weights, preferred, exclude: [executor.id], cwd: wt,
    buildPrompt: async (kind) => P.reviewPrompt({ task, diff, tests, kind, snapshot: kind === 'api' ? (await W.snapshotFiles(wt)).text : null }) });
  if (out.agent) {
    if (out.agent.id !== task.reviewer_id) setTask(task.id, { reviewer_id: out.agent.id });
    const v = P.extractJson(out.res.text) || { verdict: 'reject', issues: [{ severity: 'major', title: 'Phản hồi kiểm tra không đúng định dạng', description: out.res.text.slice(0, 800) }] };
    const round = loadTask(task.id).round;
    run('INSERT INTO reviews (project_id, task_id, reviewer_id, round, verdict, issues, summary, created_at) VALUES (?,?,?,?,?,?,?,?)',
      project.id, task.id, out.agent.id, round, v.verdict, JSON.stringify(v.issues || []), v.summary || '', now());
    emit('review', { projectId: project.id });
    return { ...v, reviewerId: out.agent.id };
  }
  // Không có AI độc lập: người dùng kiểm tra thay — không tự nghiệm thu.
  const d = await approvalGate(project.id, task.id, 'human_review', `Cần người kiểm tra nhiệm vụ ${task.key} (không có AI độc lập khả dụng)`,
    `Thực hiện: ${executor.name}\nThư mục: ${wt}\nKiểm thử: ${tests ? `${tests.command} -> exit ${tests.exitCode}` : 'không có'}\n\n${diff.stat}`);
  run('INSERT INTO reviews (project_id, task_id, reviewer_id, round, verdict, issues, summary, created_at) VALUES (?,?,?,?,?,?,?,?)',
    project.id, task.id, 'user', loadTask(task.id).round, d.approved ? 'accept' : 'reject', '[]', d.note || '', now());
  setTask(task.id, { status: 'reviewing' });
  return { verdict: d.approved ? 'accept' : 'reject', issues: d.approved ? [] : [{ severity: 'major', title: 'Người dùng yêu cầu sửa', description: d.note || '' }], summary: d.note, reviewerId: null };
}

// ---------- Nghiệm thu cuối (giám sát độc lập, không phải trưởng nhóm) ----------
const finalizing = new Set();
async function finalizeProject(projectId) {
  if (finalizing.has(projectId)) return;
  finalizing.add(projectId);
  try {
    let project = loadProject(projectId);
    if (project.status !== 'running') return;
    setProject(projectId, { status: 'final_review' });
    const cwd = project.workspace;
    let tests = null;
    if (project.test_command) {
      const s = getSettings();
      const r = await W.runTests(cwd, project.test_command, s.testTimeoutMin * 60000);
      run('INSERT INTO tests (project_id, task_id, command, exit_code, passed, output, duration_ms, created_at) VALUES (?,?,?,?,?,?,?,?)', projectId, null, r.command, r.exitCode, r.passed ? 1 : 0, r.output, r.ms, now());
      tests = r;
    }
    const root = (await W.git(cwd, ['rev-list', '--max-parents=0', 'HEAD'])).stdout.trim().split('\n')[0];
    const stat = (await W.git(cwd, ['diff', '--stat', root, 'HEAD'])).stdout;
    let diff = (await W.git(cwd, ['diff', root, 'HEAD', '--', '.', ':(exclude).aihub'])).stdout;
    if (diff.length > 90000) diff = diff.slice(0, 90000) + '\n[... cắt bớt; đọc trực tiếp tệp ...]';
    const out = await invokeWithFailover({ project, role: 'final_review', preferred: project.supervisor_id, exclude: [project.leader_id], allowManual: false,
      weights: { testing: 3, accuracy: 3, security: 2, logic: 2 }, cwd,
      buildPrompt: async (kind) => P.reviewPrompt({ final: true, goal: project.goal, diff: { stat, diff }, tests, kind, snapshot: kind === 'api' ? (await W.snapshotFiles(cwd)).text : null }) });
    let verdict;
    if (out.agent) {
      verdict = P.extractJson(out.res.text) || { verdict: 'reject', issues: [{ severity: 'major', title: 'Phản hồi nghiệm thu không đúng định dạng', description: out.res.text.slice(0, 800) }] };
      run('INSERT INTO reviews (project_id, task_id, reviewer_id, round, verdict, issues, summary, created_at) VALUES (?,?,?,?,?,?,?,?)',
        projectId, null, out.agent.id, project.final_round, verdict.verdict, JSON.stringify(verdict.issues || []), `[NGHIỆM THU CUỐI] ${verdict.summary || ''}`, now());
      message(projectId, null, out.agent.id, 'all', 'final_review', `${verdict.verdict === 'accept' ? 'Nghiệm thu đạt' : 'Chưa đạt'}: ${verdict.summary || ''}`);
    }
    const blocking = (verdict?.issues || []).filter((i) => ['critical', 'major'].includes(i.severity));
    if (tests && !tests.passed) blocking.push({ severity: 'critical', title: 'Kiểm thử toàn dự án thất bại', description: `exit ${tests.exitCode}`, evidence: tests.output.slice(-1500) });
    if (out.agent && verdict.verdict === 'accept' && !blocking.length) {
      if (project.level <= 2) {
        setProject(projectId, { status: 'awaiting_final_approval' });
        requestApproval(projectId, null, 'final', 'Phê duyệt nghiệm thu cuối dự án', `${verdict.summary || ''}\nKiểm thử: ${tests ? `exit ${tests.exitCode}` : 'không có'}`);
        return;
      }
      await completeProject(loadProject(projectId));
    } else if (!out.agent && !blocking.length) {
      setProject(projectId, { status: 'awaiting_final_approval' });
      requestApproval(projectId, null, 'final', 'Không có AI giám sát độc lập — cần người dùng nghiệm thu cuối', `Kiểm thử: ${tests ? `exit ${tests.exitCode}` : 'không có'}\n${stat}`);
    } else {
      await reopenAfterFinal(loadProject(projectId), blocking.length ? blocking : [{ severity: 'major', title: 'Chưa đạt nghiệm thu cuối', description: verdict?.summary || '' }]);
    }
  } finally { finalizing.delete(projectId); }
}

async function reopenAfterFinal(project, issues) {
  const s = getSettings();
  const round = (project.final_round || 0) + 1;
  if (round > s.maxFinalRounds) {
    setProject(project.id, { status: 'needs_attention', final_round: round, report: `Không đạt nghiệm thu cuối sau ${s.maxFinalRounds} vòng: ${issues.map((i) => i.title).join('; ')}` });
    requestApproval(project.id, null, 'help', 'Dự án chưa đạt nghiệm thu cuối', issues.map((i) => `- [${i.severity}] ${i.title}: ${i.description}`).join('\n'));
    return;
  }
  setProject(project.id, { final_round: round, status: 'running' });
  for (const i of issues) {
    run('INSERT INTO bugs (project_id, task_id, severity, title, description, found_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
      project.id, null, i.severity, i.title, `${i.description}${i.evidence ? `\nCăn cứ: ${i.evidence}` : ''}`, project.supervisor_id || 'user', now(), now());
  }
  createTask(project, {
    key: `FIX-F${round}`, kind: 'fix', title: `Sửa lỗi sau nghiệm thu cuối (vòng ${round})`,
    goal: `Khắc phục các vấn đề do giám sát độc lập phát hiện:\n${issues.map((i) => `- [${i.severity}] ${i.title}: ${i.description}`).join('\n')}`,
    acceptance: issues.map((i) => `Đã khắc phục: ${i.title}`), priority: 1, skills: { debugging: 4, coding: 3, testing: 2 },
  });
  tick();
}

async function completeProject(project) {
  const tasks = all('SELECT key, title, status, executor_id, reviewer_id, round, result FROM tasks WHERE project_id = ?', project.id)
    .map((t) => ({ key: t.key, title: t.title, status: t.status, executor: name(t.executor_id), reviewer: name(t.reviewer_id), fixRounds: t.round, summary: J(t.result, {}).summary }));
  const lastTest = get('SELECT command, exit_code exitCode FROM tests WHERE project_id = ? AND task_id IS NULL ORDER BY id DESC LIMIT 1', project.id);
  const out = await invokeWithFailover({ project, role: 'report', preferred: project.leader_id, weights: { documentation: 3, accuracy: 2 }, allowManual: false, cwd: project.workspace,
    buildPrompt: () => P.reportPrompt({ project, tasks, tests: lastTest }) }).catch(() => ({}));
  const facts = [
    `# Báo cáo bàn giao: ${project.title}`, '',
    `- Trưởng nhóm: ${name(project.leader_id)}  `, `- Giám sát độc lập: ${name(project.supervisor_id)}  `,
    `- Kiểm thử cuối: ${lastTest ? `\`${lastTest.command}\` → exit ${lastTest.exitCode}` : 'không có lệnh kiểm thử'}  `,
    `- Lượt gọi AI: ${usage(project.id).runs}, chi phí API: $${usage(project.id).costUsd.toFixed(2)}`, '',
    '| Nhiệm vụ | Trạng thái | Thực hiện | Kiểm tra | Vòng sửa |', '|---|---|---|---|---|',
    ...tasks.map((t) => `| ${t.key} ${t.title} | ${t.status} | ${t.executor} | ${t.reviewer} | ${t.fixRounds} |`), '',
    '## Báo cáo của trưởng nhóm', '', out?.res?.text || '(không tạo được phần tường thuật)',
  ].join('\n');
  await withMainLock(project.id, async () => {
    W.writeMemoryFile(project.workspace, 'REPORT.md', facts);
    await W.commitMain(project.workspace, 'Báo cáo bàn giao');
  });
  setProject(project.id, { status: 'completed', report: facts });
  audit(project.id, null, 'orchestrator', 'project.completed', {});
}

// ---------- Can thiệp của người dùng ----------
function rejectWaiters(taskId, reason) {
  for (const [k, w] of waiters) if (w.taskId === taskId) { waiters.delete(k); w.reject(new Cancelled(reason)); }
  run("UPDATE approvals SET status = 'expired', decided_at = ? WHERE task_id = ? AND status = 'pending'", now(), taskId);
  run("UPDATE handoffs SET status = 'cancelled', resolved_at = ? WHERE task_id = ? AND status = 'pending'", now(), taskId);
}
export function cancelTask(taskId) {
  const t = loadTask(taskId);
  setTask(taskId, { status: 'cancelled', note: 'Người dùng hủy' });
  rejectWaiters(taskId, 'cancelled');
  audit(t.project_id, taskId, 'user', 'task.cancel', {});
  tick();
}
export function retryTask(taskId, { buildOnly = false, reviewOnly = false } = {}) {
  const t = loadTask(taskId);
  if (!t) throw new Error('Không tìm thấy nhiệm vụ');
  if (ACTIVE.has(taskId)) throw new Error('Nhiệm vụ đang chạy');
  const p = loadProject(t.project_id);
  if (buildOnly && reviewOnly) throw new Error('Chọn một cách chạy tiếp');
  if (reviewOnly && (t.status !== 'blocked' || !t.worktree || t.test_command || !t.acceptance.length))
    throw new Error('Chỉ áp dụng cho nhiệm vụ bị chặn có bản đầu ra, tiêu chí nghiệm thu và không có lệnh kiểm thử riêng');
  if (buildOnly) {
    const command = taskTestCommand(p, t);
    if (t.status !== 'blocked' || !t.worktree || !isGradleCommand(command) || !isAndroidBuild(command, p.goal))
      throw new Error('Chỉ có thể chạy tiếp build Android từ nhiệm vụ bị chặn có worktree');
    const report = checkAndroidBuild({ cwd: t.worktree, command });
    if (!report.ready) throw new Error(buildBlockReason(report));
  }
  setTask(taskId, { status: 'queued', round: 0,
    note: reviewOnly ? 'Nghiệm thu đầu ra đã có theo tiêu chí nhiệm vụ' : buildOnly ? 'Chạy tiếp kiểm thử từ bản đã có' : 'Chạy lại theo yêu cầu người dùng',
    result: { ...t.result, resumeBuild: buildOnly, resumeReview: reviewOnly,
      ...(reviewOnly ? { testPolicy: 'review_only' } : {}) } });
  run("UPDATE approvals SET status = 'expired', decided_at = ? WHERE task_id = ? AND status = 'pending'", now(), taskId);
  if (['needs_attention', 'paused'].includes(p.status)) setProject(p.id, { status: 'running' });
  audit(t.project_id, taskId, 'user', 'task.retry', { buildOnly, reviewOnly });
  tick();
}
export function reassignTask(taskId, { executorId, reviewerId }) {
  const t = loadTask(taskId);
  const f = {};
  if (executorId !== undefined) { f.executor_id = executorId || null; f.pinned_executor = executorId ? 1 : 0; }
  if (reviewerId !== undefined) { f.reviewer_id = reviewerId || null; f.pinned_reviewer = reviewerId ? 1 : 0; }
  if (f.executor_id && f.executor_id === (f.reviewer_id ?? t.reviewer_id)) throw new Error('AI thực hiện và AI kiểm tra phải khác nhau');
  setTask(taskId, f);
  message(t.project_id, taskId, 'user', executorId || reviewerId, 'assign', `Người dùng đổi phụ trách: thực hiện ${name(f.executor_id ?? t.executor_id)}, kiểm tra ${name(f.reviewer_id ?? t.reviewer_id)}`);
  audit(t.project_id, taskId, 'user', 'task.reassign', f);
}
export function setProjectState(projectId, action) {
  const p = loadProject(projectId);
  if (action === 'pause' && ['running', 'planning'].includes(p.status)) setProject(projectId, { status: 'paused' });
  if (action === 'resume' && ['paused', 'needs_attention'].includes(p.status)) {
    if (p.plan) {
      // Nếu dự án bị dừng vì có nhiệm vụ 'blocked', bấm Tiếp tục sẽ tự xếp lại nhiệm vụ bị chặn vào hàng chờ.
      run("UPDATE tasks SET status = 'queued', note = 'Người dùng bấm Tiếp tục — chạy lại nhiệm vụ', updated_at = ? WHERE project_id = ? AND status = 'blocked'", now(), projectId);
      setProject(projectId, { status: 'running' });
    } else {
      setProject(projectId, { status: 'needs_attention' });
    }
  }
  if (action === 'cancel') {
    setProject(projectId, { status: 'cancelled' });
    for (const t of all("SELECT id FROM tasks WHERE project_id = ? AND status NOT IN ('done','cancelled')", projectId)) cancelTask(t.id);
  }
  audit(projectId, null, 'user', `project.${action}`, {});
  tick();
}

export function deleteProject(projectId) {
  const p = get('SELECT id, title, status FROM projects WHERE id = ?', projectId);
  if (!p) throw new Error('Không tìm thấy dự án');
  if (!['completed', 'cancelled'].includes(p.status)) {
    for (const t of all("SELECT id FROM tasks WHERE project_id = ? AND status NOT IN ('done','cancelled')", projectId)) cancelTask(t.id);
  }
  for (const tbl of ['tests', 'bugs', 'messages', 'approvals', 'handoffs', 'runs', 'memory', 'audit', 'tasks']) {
    run(`DELETE FROM ${tbl} WHERE project_id = ?`, projectId);
  }
  run('DELETE FROM projects WHERE id = ?', projectId);
  audit(null, null, 'user', 'project.delete', { id: projectId, title: p.title });
  emit('project', { projectId, deleted: true });
  return { ok: true, id: projectId };
}

// Phục hồi sau khi máy chủ khởi động lại: không có tiến trình nào còn chạy thật.
export function recover() {
  const n = run(`UPDATE tasks SET status = 'queued', note = 'Khởi động lại máy chủ — chạy lại nhiệm vụ'
    WHERE status IN ('running','fixing','testing','reviewing','waiting_manual','waiting_approval')`).changes;
  run("UPDATE approvals SET status = 'expired', decided_at = ? WHERE status = 'pending' AND kind IN ('task_start','merge','human_review')", now());
  run("UPDATE handoffs SET status = 'cancelled', resolved_at = ? WHERE status = 'pending'", now());
  run("UPDATE projects SET status = 'needs_attention', report = 'Máy chủ khởi động lại trong lúc lập kế hoạch' WHERE status = 'planning'");
  run("UPDATE projects SET status = 'running' WHERE status = 'final_review'");
  if (n) audit(null, null, 'system', 'recover', { requeued: n });
  tick();
}

export function replan(projectId) {
  const p = loadProject(projectId);
  if (get('SELECT COUNT(*) n FROM tasks WHERE project_id = ?', projectId).n) throw new Error('Dự án đã có nhiệm vụ; hãy chạy lại từng nhiệm vụ');
  setProject(projectId, { status: 'planning', report: null });
  planProject(p.id).catch((e) => setProject(p.id, { status: 'needs_attention', report: `Lỗi khi lập kế hoạch: ${e.message}` }));
}

export function workspacePath(projectId, rel = '') {
  const p = loadProject(projectId);
  const full = path.resolve(p.workspace, rel);
  if (!full.startsWith(path.resolve(p.workspace))) throw new Error('Đường dẫn không hợp lệ');
  return full;
}
