// Mây CEO – AI điều phối trung tâm: tiếp nhận yêu cầu, phân tích độ phức tạp, chọn phòng ban & nhân sự phù hợp,
// định tuyến AI qua Model Router (không huy động thừa cho việc đơn giản), ước tính chi phí và tổng hợp kết quả.
import { all, audit, emit, get, getSettings, J, now, run, uid } from './db.js';
import * as DEPT from './departments.js';
import { pickFallbackAgent, routeAgent } from './model-router.js';
import { PROVIDERS } from './providers.js';
import { getAgent, isUsable } from './registry.js';
import { getSkill, listSkills } from './skills.js';
import { executeTool } from './tool-registry.js';
import * as SEC from './security.js';
import * as QA from './qa.js';

const normVi = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();

const COMPLEX_HINTS = /\b(xay dung|phat trien|he thong|ung dung|kien truc|da phong ban|nhieu buoc|toan bo|tu dau den cuoi|roadmap|du an|android|apk)\b/i;
const ROLE_MATCHERS = [
  { roleId: 'role_acc', re: /\b(ke toan|so sach|bao cao tai chinh|augges|hach toan)\b/i },
  { roleId: 'role_debt', re: /\b(cong no|phai thu|phai tra|tien ve)\b/i },
  { roleId: 'role_pay', re: /\b(ho so thanh toan|quyet toan|tam ung|nghiem thu dot|hstt)\b/i },
  { roleId: 'role_bank', re: /\b(bao lanh|giai toa|ngan hang|bidv)\b/i },
  { roleId: 'role_ocr', re: /\b(ocr|hoa don|unc|pdf|anh chup)\b/i },
  { roleId: 'role_sheets', re: /\b(google sheet|sheets|excel|xlsx|bang ke)\b/i },
  { roleId: 'role_gas', re: /\b(apps script|gas|macro google)\b/i },
  { roleId: 'role_android', re: /\b(android|apk|gradle|kotlin)\b/i },
  { roleId: 'role_fe', re: /\b(giao dien|frontend|web|css|html|ui|ux|responsive)\b/i },
  { roleId: 'role_be', re: /\b(backend|api|server|database|sqlite|sql)\b/i },
  { roleId: 'role_qa', re: /\b(kiem thu|test|qa|loi|bug)\b/i },
  { roleId: 'role_sec', re: /\b(bao mat|security|phan quyen|token)\b/i },
  { roleId: 'role_research', re: /\b(tra cuu|tim kiem|nghien cuu|seo|luat|thue)\b/i },
  { roleId: 'role_docs', re: /\b(tai lieu|huong dan|bien ban|bao cao|docx)\b/i },
];

export function analyzeRequest(goal, opts = {}) {
  const text = String(goal || '').trim();
  if (!text) throw new Error('Cần nội dung yêu cầu cho Mây CEO');
  const norm = normVi(text);
  const allRoles = DEPT.listRoles().filter((r) => r.enabled);
  const roleMap = new Map(allRoles.map((r) => [r.id, r]));

  const matchedRoles = [];
  for (const m of ROLE_MATCHERS) {
    if (m.re.test(norm) && roleMap.has(m.roleId)) {
      matchedRoles.push(roleMap.get(m.roleId));
    }
  }
  if (!matchedRoles.length) {
    matchedRoles.push(roleMap.get('role_ba') || roleMap.get('role_ceo') || allRoles[0]);
  }

  const wordCount = text.split(/\s+/).filter(Boolean).length;
  const isComplex = COMPLEX_HINTS.test(norm) || matchedRoles.length >= 3 || wordCount > 45;
  const complexity = isComplex ? 'complex' : (matchedRoles.length === 2 ? 'medium' : 'simple');

  // Việc đơn giản: chỉ chọn 1 nhân sự phù hợp nhất để tiết kiệm token và tăng tốc độ.
  const selectedRoles = complexity === 'simple'
    ? [matchedRoles[0]]
    : matchedRoles.slice(0, 4);

  const tasks = selectedRoles.map((role, idx) => {
    const routed = routeAgent({
      requiredSkills: role.specialties || {},
      preferredAgentId: role.agentId,
      allowApi: opts.allowApi !== false,
      allowManual: false,
      preferLocal: opts.preferLocal || false,
    });
    return {
      step: idx + 1,
      roleId: role.id,
      roleName: role.name,
      roleTitle: role.title,
      departmentId: role.departmentId,
      mode: complexity === 'complex' && idx > 0 ? 'parallel' : 'single',
      agentId: routed.agent?.id || '',
      agentName: routed.agent?.name || '(chưa có AI kết nối)',
      routeReason: routed.reason,
      estimatedCostUsd: routed.agent?.kind === 'api' ? 0.02 : 0,
    };
  });

  // Nếu là việc phức tạp, bổ sung bước kiểm soát chất lượng độc lập (QA / Phản biện) bằng AI khác
  if (complexity === 'complex' && tasks.length >= 1) {
    const qaRole = roleMap.get('role_qa') || roleMap.get('role_critic');
    if (qaRole) {
      const qaRoute = routeAgent({
        requiredSkills: qaRole.specialties || { testing: 5, logic: 4 },
        preferredAgentId: qaRole.agentId,
        exclude: tasks[0].agentId ? [tasks[0].agentId] : [],
        allowApi: opts.allowApi !== false,
        allowManual: false,
      });
      tasks.push({
        step: tasks.length + 1,
        roleId: qaRole.id,
        roleName: qaRole.name,
        roleTitle: qaRole.title,
        departmentId: qaRole.departmentId,
        mode: 'review',
        dependsOn: tasks.map((t) => t.step),
        agentId: qaRoute.agent?.id || '',
        agentName: qaRoute.agent?.name || '(người dùng kiểm tra)',
        routeReason: 'Kiểm tra chéo độc lập (khác AI thực hiện)',
        estimatedCostUsd: qaRoute.agent?.kind === 'api' ? 0.01 : 0,
      });
    }
  }

  const qLower = text.toLowerCase();
  const matchedSkills = listSkills()
    .filter((s) => s.enabled && (s.triggers.some((t) => qLower.includes(t.toLowerCase())) || qLower.includes(s.name.toLowerCase())))
    .slice(0, 5)
    .map((s) => ({ slug: s.slug, name: s.name }));
  const totalEstimatedCostUsd = Math.round(tasks.reduce((s, t) => s + t.estimatedCostUsd, 0) * 1000) / 1000;
  const strategy = complexity === 'simple'
    ? `Việc đơn giản — chỉ điều động 1 chuyên gia (${tasks[0]?.roleName}) qua ${tasks[0]?.agentName}, tiết kiệm token.`
    : `Việc ${complexity === 'complex' ? 'phức tạp' : 'trung bình'} — phân công ${tasks.length} bước có kiểm tra chéo độc lập.`;

  audit(null, null, 'ceo', 'ceo.analyze', { complexity, steps: tasks.length, matchedSkills: matchedSkills.map((s) => s.slug) });
  return {
    ceo: 'Mây CEO',
    goal: text,
    complexity,
    strategy,
    matchedSkills,
    tasks,
    totalEstimatedCostUsd,
    budgetCapUsd: Number(getSettings().defaultMaxCostUsd || 0),
  };
}

function buildRolePrompt(goal, task, priorOutputs = []) {
  const role = DEPT.getRole(task.roleId);
  const skillDocs = (role?.skills || [])
    .map((slug) => getSkill(slug))
    .filter((s) => s && s.enabled)
    .slice(0, 2)
    .map((s) => `- ${s.name}: ${s.body.slice(0, 800)}`)
    .join('\n');
  const priorBlock = priorOutputs.length
    ? `\n## Kết quả các bước trước (từ checkpoint)\n${priorOutputs.map((p) => `### Bước ${p.step} (${p.roleName}):\n${String(p.outputText || '').slice(0, 2000)}`).join('\n\n')}\n`
    : '';
  const roleIntro = task.mode === 'review'
    ? `Bạn là ${role?.name || task.roleName} (${role?.title || task.roleTitle}). Nhiệm vụ của bạn là KIỂM TRA CHÉO ĐỘC LẬP kết quả các bước trước: chỉ ra lỗi, điểm thiếu, sai lệch số liệu (nếu có) và đưa ra kết luận đạt/chưa đạt.`
    : `Bạn là ${role?.name || task.roleName} (${role?.title || task.roleTitle}).${role?.personality ? ` Phong cách: ${role.personality}` : ''}`;
  return `${roleIntro}
Trả lời bằng tiếng Việt tự nhiên, rõ ràng, hạn chế mã viết tắt nội bộ.
${skillDocs ? `\n## Hướng dẫn kỹ năng chuyên môn\n${skillDocs}\n` : ''}
## Yêu cầu tổng thể từ Giám đốc
${goal}
${priorBlock}
Hãy thực hiện đúng phần việc chuyên môn của bạn.`;
}

async function invokeAgentWithFailover(goal, ckpt, priorOutputs, opts = {}) {
  const runner = opts.runner || ((agent, prompt) => PROVIDERS[agent.provider].run(agent, { prompt, cwd: opts.cwd || process.cwd(), mode: 'read', fast: true }));
  const role = DEPT.getRole(ckpt.roleId);
  const prompt = buildRolePrompt(goal, ckpt, priorOutputs);
  run("UPDATE task_checkpoints SET status = 'running', input_context = ?, updated_at = ? WHERE id = ?",
    prompt.slice(0, 8000), now(), ckpt.id);

  const tried = [];
  let currentId = ckpt.agentId;
  let fallbackFrom = ckpt.fallbackFrom || '';
  let lastError = '';

  for (let attempt = 0; attempt < 3; attempt++) {
    let agent = currentId ? getAgent(currentId) : null;
    if (!agent || !isUsable(agent) || tried.includes(agent.id)) {
      const fb = pickFallbackAgent(currentId, role?.specialties || {}, {
        exclude: tried,
        allowManual: false,
        allowApi: opts.allowApi !== false,
        preferLocal: opts.preferLocal || false,
      });
      agent = fb.agent;
    }
    if (!agent) break;
    tried.push(agent.id);
    try {
      const res = await runner(agent, prompt, ckpt);
      if (res?.ok && String(res.text || '').trim()) {
        run("UPDATE task_checkpoints SET agent_id = ?, status = 'done', output_text = ?, error = '', fallback_from = ?, updated_at = ? WHERE id = ?",
          agent.id, String(res.text).trim(), fallbackFrom, now(), ckpt.id);
        emit('ceo', { runId: ckpt.runId, step: ckpt.step, status: 'done' });
        return { ok: true, agentId: agent.id, agentName: agent.name, fallbackFrom, outputText: String(res.text).trim() };
      }
      lastError = res?.error || 'AI không trả lời';
    } catch (e) {
      lastError = e.message || 'Lỗi khi gọi AI';
    }
    if (!fallbackFrom) fallbackFrom = agent.id;
    currentId = '';
  }

  run("UPDATE task_checkpoints SET status = 'failed', error = ?, fallback_from = ?, updated_at = ? WHERE id = ?",
    lastError.slice(0, 500), fallbackFrom, now(), ckpt.id);
  emit('ceo', { runId: ckpt.runId, step: ckpt.step, status: 'failed' });
  return { ok: false, error: lastError || 'Không có AI khả dụng' };
}

const mapCheckpoint = (r) => ({
  id: r.id,
  runId: r.run_id,
  step: r.step,
  roleId: r.role_id,
  roleName: r.role_name,
  agentId: r.agent_id,
  mode: r.mode,
  status: r.status,
  outputText: r.output_text || '',
  error: r.error || '',
  fallbackFrom: r.fallback_from || '',
  updatedAt: r.updated_at,
});

export function getCeoRun(runId) {
  const r = get('SELECT * FROM ceo_runs WHERE id = ?', String(runId || ''));
  if (!r) return null;
  const checkpoints = all('SELECT * FROM task_checkpoints WHERE run_id = ? ORDER BY step ASC', r.id).map(mapCheckpoint);
  return {
    id: r.id,
    goal: r.goal,
    complexity: r.complexity,
    status: r.status,
    plan: J(r.plan_json, {}),
    summary: r.summary || '',
    checkpoints,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listCeoRuns(limit = 20) {
  return all('SELECT id FROM ceo_runs ORDER BY created_at DESC LIMIT ?', Number(limit) || 20).map((r) => getCeoRun(r.id));
}

async function runPhases(runId, goal, opts = {}) {
  const checkpoints = all('SELECT * FROM task_checkpoints WHERE run_id = ? ORDER BY step ASC', runId).map(mapCheckpoint);
  const doneOutputs = () => all("SELECT * FROM task_checkpoints WHERE run_id = ? AND status = 'done' ORDER BY step ASC", runId).map(mapCheckpoint);

  const pending = checkpoints.filter((c) => c.status !== 'done');
  const singles = pending.filter((c) => c.mode !== 'parallel' && c.mode !== 'review');
  const parallels = pending.filter((c) => c.mode === 'parallel');
  const reviews = pending.filter((c) => c.mode === 'review');

  for (const ck of singles) {
    await invokeAgentWithFailover(goal, ck, doneOutputs(), opts);
  }
  if (parallels.length) {
    const baseOutputs = doneOutputs();
    await Promise.all(parallels.map((ck) => invokeAgentWithFailover(goal, ck, baseOutputs, opts)));
  }
  for (const ck of reviews) {
    const authorIds = all("SELECT DISTINCT agent_id FROM task_checkpoints WHERE run_id = ? AND mode != 'review' AND agent_id != ''", runId).map((r) => r.agent_id);
    if (authorIds.includes(ck.agentId)) {
      const { agent: ind } = QA.pickIndependentReviewer(authorIds);
      if (ind && ind.id !== ck.agentId) {
        ck.agentId = ind.id;
        run('UPDATE task_checkpoints SET agent_id = ?, updated_at = ? WHERE id = ?', ind.id, now(), ck.id);
      }
    }
    await invokeAgentWithFailover(goal, ck, doneOutputs(), opts);
  }

  const finalCheckpoints = all('SELECT * FROM task_checkpoints WHERE run_id = ? ORDER BY step ASC', runId).map(mapCheckpoint);
  const allDone = finalCheckpoints.every((c) => c.status === 'done');
  const status = allDone ? 'done' : 'partial';
  const summary = finalCheckpoints
    .map((c) => `### Bước ${c.step} · ${c.roleName}${c.fallbackFrom ? ` (dự phòng từ ${c.fallbackFrom})` : ''}\n${c.status === 'done' ? c.outputText : `Lỗi: ${c.error}`}`)
    .join('\n\n');

  run('UPDATE ceo_runs SET status = ?, summary = ?, updated_at = ? WHERE id = ?', status, summary, now(), runId);
  audit(null, null, 'ceo', 'ceo.execute', { runId, status, steps: finalCheckpoints.length });
  emit('ceo', { runId, status });
  return getCeoRun(runId);
}

export async function executeByCeo(goal, opts = {}) {
  if (!opts.bypassSecurity) {
    const scan = SEC.scanPromptInjection(goal, 'ceo.execute');
    if (!scan.safe) {
      throw new Error(`Yêu cầu bị chặn bởi Security Gateway: ${scan.findings.map((f) => f.desc).join(', ')}`);
    }
  }
  const plan = analyzeRequest(goal, opts);
  if (!opts.bypassBudget) {
    const budget = SEC.checkBudgetLimit({ estimatedCostUsd: plan.estimatedCostUsd, requestApprovalOnExceed: true });
    if (!budget.allowed) {
      throw new Error(`Vượt ngân sách cho phép (${budget.reason}). Đã tạo yêu cầu phê duyệt #${budget.approvalId}.`);
    }
  }
  const runId = uid('ceo_');
  const ts = now();
  run('INSERT INTO ceo_runs (id, goal, complexity, status, plan_json, created_at, updated_at) VALUES (?,?,?,?,?,?,?)',
    runId, plan.goal, plan.complexity, 'running', JSON.stringify(plan), ts, ts);
  for (const t of plan.tasks) {
    run(`INSERT INTO task_checkpoints (id, run_id, step, role_id, role_name, agent_id, mode, status, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
    uid('ck_'), runId, t.step, t.roleId, t.roleName, t.agentId || '', t.mode || 'single', 'pending', ts, ts);
  }
  return runPhases(runId, plan.goal, opts);
}

export async function resumeCeoRun(runId, opts = {}) {
  const cur = getCeoRun(runId);
  if (!cur) throw new Error('Không tìm thấy phiên làm việc của Mây CEO');
  run("UPDATE ceo_runs SET status = 'running', updated_at = ? WHERE id = ?", now(), cur.id);
  return runPhases(cur.id, cur.goal, opts);
}

export async function executeToolForCeo(toolId, args = {}, { runId = '', agentId = 'ceo' } = {}) {
  return executeTool(toolId, args, { runId, agentId });
}
