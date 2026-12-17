// Ánh xạ trạng thái công việc THẬT -> vị trí và tư thế của nhân vật trong văn phòng hoạt hình.
import { all, get, J, now } from './db.js';
import { listAgents, isUsable } from './registry.js';
import * as LIVE from './live.js';
import { lastMessages } from './chat.js';
import * as DEPT from './departments.js';
import * as SEC from './security.js';
import * as QA from './qa.js';

export const ROOMS = {
  director: 'Phòng giám đốc', meeting: 'Phòng họp', debate: 'Phòng tranh luận', coding: 'Phòng lập trình', creative: 'Phòng sáng tạo',
  research: 'Phòng nghiên cứu', testing: 'Phòng kiểm thử', library: 'Thư viện tri thức', lounge: 'Phòng nghỉ',
};

function workRoom(skills) {
  const e = Object.entries(skills || {}).sort((a, b) => b[1] - a[1]);
  const top = e[0]?.[0];
  if (['ui_design', 'image'].includes(top)) return 'creative';
  if (['research', 'data_analysis', 'business_analysis'].includes(top)) return 'research';
  if (top === 'documentation') return 'library';
  if (top === 'testing') return 'testing';
  return 'coding';
}

function fromRole(role, skills) {
  switch (role) {
    case 'analysis': return { room: 'research', pose: 'reading', verb: 'Đang phân tích mục tiêu' };
    case 'plan': return { room: 'director', pose: 'typing', verb: 'Đang lập kế hoạch (trưởng nhóm)' };
    case 'report': return { room: 'director', pose: 'typing', verb: 'Đang viết báo cáo bàn giao' };
    case 'plan_review': return { room: 'meeting', pose: 'presenting', verb: 'Đang phản biện kế hoạch' };
    case 'arbitrate': return { room: 'meeting', pose: 'presenting', verb: 'Đang làm trọng tài phân xử' };
    case 'council': return { room: 'debate', pose: 'presenting', verb: 'Đang tranh luận trong Hội đồng AI' };
    case 'execute': return { room: workRoom(skills), pose: 'typing', verb: 'Đang thực hiện' };
    case 'fix': return { room: workRoom(skills), pose: 'typing', verb: 'Đang sửa lỗi' };
    case 'review': return { room: 'testing', pose: 'inspecting', verb: 'Đang kiểm tra độc lập' };
    case 'final_review': return { room: 'testing', pose: 'inspecting', verb: 'Đang nghiệm thu cuối' };
    case 'request_help': return { room: 'coding', pose: 'typing', verb: 'Đang hỗ trợ đồng đội' };
    case 'request_explain': case 'request_docs': return { room: 'library', pose: 'reading', verb: 'Đang tra cứu, giải thích' };
    case 'request_critique': case 'request_review': return { room: 'meeting', pose: 'presenting', verb: 'Đang phản biện' };
    case 'chat': return { room: 'director', pose: 'talking', verb: 'Đang trò chuyện với bạn' };
    default: return { room: 'coding', pose: 'typing', verb: 'Đang làm việc' };
  }
}

export function snapshot() {
  const t = now();
  const agents = listAgents().map((a) => {
    const base = { id: a.id, name: a.name, provider: a.provider, kind: a.kind, status: a.status, statusReason: a.status_reason, enabled: !!a.enabled, usable: isUsable(a) };
    const live = LIVE.current(a.id);
    if (live) {
      const m = fromRole(live.role, live.skills);
      const task = live.taskId ? get('SELECT key, title FROM tasks WHERE id = ?', live.taskId) : null;
      const project = live.projectId ? get('SELECT id, title FROM projects WHERE id = ?', live.projectId) : null;
      return { ...base, state: 'working', ...m, label: `${m.verb}${task ? ` ${task.key}: ${task.title}` : ''}`, task, project, since: live.since, role: live.role };
    }
    const handoff = get("SELECT id, role, project_id FROM handoffs WHERE agent_id = ? AND status = 'pending' ORDER BY id LIMIT 1", a.id);
    if (handoff && a.enabled) return { ...base, state: 'waiting_user', room: 'director', pose: 'waiting', label: 'Chờ bạn chuyển kết quả (bán tự động)', handoffId: handoff.id };
    if (!a.enabled) return { ...base, state: 'offline', room: null, pose: null, label: 'Không tham gia (đã tắt)' };
    if (a.cooldown_until > t && ['connected', 'installed'].includes(a.status)) return { ...base, state: 'resting', room: 'lounge', pose: 'sleeping', label: `Tạm nghỉ đến ${new Date(a.cooldown_until).toLocaleTimeString('vi-VN')} (${a.status_reason || 'hết hạn mức'})` };
    if (a.kind === 'manual') return { ...base, state: 'idle', room: 'lounge', pose: 'relaxing', label: 'Bán tự động — sẵn sàng nhận phiếu bàn giao' };
    if (isUsable(a)) return { ...base, state: 'idle', room: 'lounge', pose: 'relaxing', label: a.status === 'connected' ? 'Rảnh — sẵn sàng nhận việc' : 'Đã cài, chưa xác minh kết nối' };
    return { ...base, state: 'offline', room: null, pose: null, label: `Vắng mặt — ${a.status_reason || 'chưa kết nối'}` };
  });

  const since = t - 10 * 60000;
  const bus = all(`SELECT m.*, t.key task_key FROM messages m LEFT JOIN tasks t ON t.id = m.task_id
    WHERE m.created_at >= ? AND m.from_agent NOT IN ('orchestrator','user') ORDER BY m.id DESC LIMIT 30`, since)
    .map((m) => ({ id: `m${m.id}`, from: m.from_agent, to: m.to_agent, type: m.type, content: m.content, at: m.created_at, projectId: m.project_id, task: m.task_key }));
  const chats = lastMessages(since).filter((c) => !['user', 'system'].includes(c.author) && (c.channel === 'general' || c.channel === 'council' || c.channel.startsWith('agent:')))
    .map((c) => ({ id: `c${c.id}`, from: c.author, to: c.channel.startsWith('agent:') ? 'user' : c.channel, type: c.channel === 'council' ? 'council' : 'chat', content: c.content, at: c.created_at, channel: c.channel }));

  return {
    now: t, rooms: ROOMS, agents,
    messages: [...bus, ...chats].sort((a, b) => b.at - a.at).slice(0, 30),
    projects: all("SELECT id, title, status, leader_id, supervisor_id FROM projects WHERE status NOT IN ('cancelled','completed') ORDER BY updated_at DESC LIMIT 10"),
    pending: {
      approvals: get("SELECT COUNT(*) n FROM approvals WHERE status = 'pending'").n,
      handoffs: get("SELECT COUNT(*) n FROM handoffs WHERE status = 'pending'").n,
    },
    quality: {
      tests: all('SELECT t.command, t.passed, t.exit_code, t.created_at, k.key task_key, p.title project FROM tests t LEFT JOIN tasks k ON k.id = t.task_id LEFT JOIN projects p ON p.id = t.project_id ORDER BY t.id DESC LIMIT 8'),
      reviews: all('SELECT r.reviewer_id, r.verdict, r.summary, r.created_at, k.key task_key FROM reviews r LEFT JOIN tasks k ON k.id = r.task_id ORDER BY r.id DESC LIMIT 8'),
      openBugs: get("SELECT COUNT(*) n FROM bugs WHERE status = 'open'").n,
    },
    lessons: all("SELECT title, content, created_at FROM memory WHERE kind IN ('lesson','decision') ORDER BY id DESC LIMIT 10"),
    activeTasks: all(`SELECT t.key, t.title, t.status, t.executor_id, t.reviewer_id, t.skills, p.id projectId, p.title project FROM tasks t JOIN projects p ON p.id = t.project_id
      WHERE t.status NOT IN ('done','cancelled') ORDER BY t.updated_at DESC LIMIT 30`).map((x) => ({ ...x, skills: J(x.skills, {}) })),
    departments: DEPT.listDepartments(),
    ceoRuns: all('SELECT id, goal, complexity, status, created_at, updated_at FROM ceo_runs ORDER BY updated_at DESC LIMIT 8').map((r) => {
      const ckpts = all('SELECT status FROM task_checkpoints WHERE run_id = ?', r.id);
      const doneSteps = ckpts.filter((c) => c.status === 'done').length;
      return { ...r, totalSteps: ckpts.length, doneSteps };
    }),
    toolExecutions: all('SELECT id, tool_id, category, agent_id, status, duration_ms, error, created_at FROM tool_executions ORDER BY created_at DESC LIMIT 10'),
    stats: {
      workingAgents: agents.filter((a) => a.state === 'working').length,
      presentAgents: agents.filter((a) => a.room).length,
      totalAgents: agents.length,
      activeProjects: get("SELECT COUNT(*) n FROM projects WHERE status NOT IN ('cancelled','completed')").n,
      doneTasks: get("SELECT COUNT(*) n FROM tasks WHERE status = 'done'").n,
      pendingTasks: get("SELECT COUNT(*) n FROM tasks WHERE status NOT IN ('done','cancelled','failed')").n,
      failedTasks: get("SELECT COUNT(*) n FROM tasks WHERE status = 'failed'").n,
      totalCostUsd: Number((get('SELECT COALESCE(SUM(cost_usd), 0) c FROM runs').c || 0).toFixed(4)),
    },
    security: {
      budget: SEC.getBudgetConfig(),
      todaySpendUsd: SEC.getTodaySpendUsd(),
      snapshots: QA.listSnapshots().slice(0, 5),
    },
  };
}
