// Workflow Engine (Lớp 6) — Tạo, lưu, kích hoạt theo sự kiện/lịch/thủ công và chạy quy trình đa bước.
import { all, audit, emit, get, J, now, run, uid } from './db.js';
import * as TOOL_REG from './tool-registry.js';
import * as CEO from './ceo.js';
import * as CHAT from './chat.js';

const STARTER_WORKFLOWS = [
  {
    id: 'wf_system_health',
    name: 'Kiểm tra sức khỏe dự án',
    description: 'Liệt kê tệp mã nguồn và chạy kiểm thử tự động.',
    trigger_type: 'manual',
    trigger_config: {},
    steps: [
      { id: 's1', type: 'tool', title: 'Liệt kê tệp src/', toolId: 'files.list', args: { dir: 'src', limit: 30 } },
      { id: 's2', type: 'tool', title: 'Chạy test công ty AI', toolId: 'tests.run', args: { command: 'node --no-warnings=ExperimentalWarning --test test/company.test.js' } },
    ],
  },
  {
    id: 'wf_webhook_triage',
    name: 'Tiếp nhận sự kiện Webhook bằng Mây CEO',
    description: 'Tự động phân tích và xử lý khi có sự kiện webhook từ phần mềm ngoài.',
    trigger_type: 'event',
    trigger_config: { eventName: 'webhook.inbound' },
    steps: [
      { id: 's1', type: 'notify', title: 'Báo tin vào Chat', channel: 'general', message: 'Đã nhận sự kiện Webhook: {{payload.event}}' },
    ],
  },
];

export function seedWorkflows() {
  const ts = now();
  for (const w of STARTER_WORKFLOWS) {
    if (!get('SELECT id FROM workflows WHERE id = ?', w.id)) {
      run(
        `INSERT INTO workflows (id, name, description, trigger_type, trigger_config, steps_json, enabled, created_at, updated_at)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        w.id,
        w.name,
        w.description,
        w.trigger_type,
        JSON.stringify(w.trigger_config || {}),
        JSON.stringify(w.steps || []),
        1,
        ts,
        ts
      );
    }
  }
}

function mapWorkflow(r) {
  if (!r) return null;
  return {
    ...r,
    enabled: Boolean(r.enabled),
    triggerConfig: J(r.trigger_config, {}),
    steps: J(r.steps_json, []),
  };
}

export function listWorkflows() {
  seedWorkflows();
  return all('SELECT * FROM workflows ORDER BY created_at ASC').map(mapWorkflow);
}

export function getWorkflow(id) {
  seedWorkflows();
  return mapWorkflow(get('SELECT * FROM workflows WHERE id = ?', id));
}

export function saveWorkflow(input = {}) {
  const name = String(input.name || '').trim();
  if (!name) throw new Error('Cần tên Workflow');
  const id = String(input.id || '').trim() || uid('wf_');
  const ts = now();
  const triggerType = ['manual', 'schedule', 'event', 'webhook'].includes(input.triggerType || input.trigger_type)
    ? (input.triggerType || input.trigger_type)
    : 'manual';
  const triggerConfig = input.triggerConfig || input.trigger_config || {};
  const steps = Array.isArray(input.steps) ? input.steps : [];
  const enabled = input.enabled === undefined ? 1 : input.enabled ? 1 : 0;
  const existing = get('SELECT id FROM workflows WHERE id = ?', id);

  if (existing) {
    run(
      `UPDATE workflows SET name=?, description=?, trigger_type=?, trigger_config=?, steps_json=?, enabled=?, updated_at=? WHERE id=?`,
      name,
      String(input.description || ''),
      triggerType,
      JSON.stringify(triggerConfig),
      JSON.stringify(steps),
      enabled,
      ts,
      id
    );
  } else {
    run(
      `INSERT INTO workflows (id, name, description, trigger_type, trigger_config, steps_json, enabled, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      id,
      name,
      String(input.description || ''),
      triggerType,
      JSON.stringify(triggerConfig),
      JSON.stringify(steps),
      enabled,
      ts,
      ts
    );
  }
  audit(null, null, 'user', 'workflow.save', { id, name, triggerType, steps: steps.length });
  emit('workflows', { id });
  return getWorkflow(id);
}

export function deleteWorkflow(id) {
  const w = getWorkflow(id);
  if (!w) throw new Error('Không tìm thấy Workflow');
  run('DELETE FROM workflow_runs WHERE workflow_id = ?', id);
  run('DELETE FROM workflows WHERE id = ?', id);
  audit(null, null, 'user', 'workflow.delete', { id, name: w.name });
  emit('workflows', { id, deleted: true });
  return { ok: true, id };
}

export function listWorkflowRuns(workflowId = '', limit = 20) {
  const lim = Math.min(Number(limit) || 20, 100);
  const rows = workflowId
    ? all('SELECT * FROM workflow_runs WHERE workflow_id = ? ORDER BY created_at DESC LIMIT ?', workflowId, lim)
    : all('SELECT * FROM workflow_runs ORDER BY created_at DESC LIMIT ?', lim);
  return rows.map((r) => ({
    ...r,
    context: J(r.context_json, {}),
    stepsResult: J(r.steps_result_json, []),
  }));
}

function interpolate(val, ctx) {
  if (typeof val === 'string') {
    return val.replace(/\{\{\s*([a-zA-Z0-9_.]+)\s*\}\}/g, (_, pathStr) => {
      const parts = pathStr.split('.');
      let cur = ctx;
      for (const p of parts) {
        if (cur == null || typeof cur !== 'object') return '';
        cur = cur[p];
      }
      return cur == null ? '' : typeof cur === 'object' ? JSON.stringify(cur) : String(cur);
    });
  }
  if (Array.isArray(val)) return val.map((v) => interpolate(v, ctx));
  if (val && typeof val === 'object') {
    return Object.fromEntries(Object.entries(val).map(([k, v]) => [k, interpolate(v, ctx)]));
  }
  return val;
}

export async function runWorkflow(id, payload = {}, opts = {}) {
  const wf = getWorkflow(id);
  if (!wf) throw new Error(`Không tìm thấy Workflow: ${id}`);

  const runId = uid('wfr_');
  const startedAt = now();
  const ctx = { payload: payload || {}, prev: {} };
  const stepsResult = [];
  let status = 'done';
  let error = '';

  run(
    `INSERT INTO workflow_runs (id, workflow_id, trigger_source, status, context_json, created_at)
     VALUES (?,?,?,?,?,?)`,
    runId,
    wf.id,
    opts.triggerSource || 'manual',
    'running',
    JSON.stringify(payload || {}),
    startedAt
  );

  try {
    for (let i = 0; i < wf.steps.length; i++) {
      const step = wf.steps[i] || {};
      const stepType = step.type || 'tool';
      let stepOut = null;

      if (stepType === 'tool') {
        const resolvedArgs = interpolate(step.args || {}, ctx);
        const exec = await TOOL_REG.executeTool(step.toolId, resolvedArgs, { agentId: 'workflow', runId });
        stepOut = { index: i + 1, type: 'tool', title: step.title || step.toolId, ok: exec.ok, result: exec.result, error: exec.error };
        if (!exec.ok) throw new Error(exec.error || `Bước ${i + 1} (${step.toolId}) thất bại: ${exec.status}`);
        ctx.prev = exec.result;
      } else if (stepType === 'ceo') {
        const goal = interpolate(step.goal || step.title || '', ctx);
        const ceoRes = await CEO.executeByCeo(goal, opts);
        stepOut = { index: i + 1, type: 'ceo', title: step.title || 'Mây CEO', ok: ceoRes.status === 'done', result: { runId: ceoRes.id, status: ceoRes.status, summary: ceoRes.summary } };
        if (ceoRes.status !== 'done') throw new Error(`Mây CEO hoàn thành một phần (${ceoRes.status})`);
        ctx.prev = { summary: ceoRes.summary, runId: ceoRes.id };
      } else if (stepType === 'notify') {
        const msg = interpolate(step.message || step.title || '', ctx);
        CHAT.post(step.channel || 'general', 'system', msg);
        stepOut = { index: i + 1, type: 'notify', title: step.title || 'Thông báo', ok: true, result: { channel: step.channel || 'general', message: msg } };
        ctx.prev = { message: msg };
      } else {
        throw new Error(`Loại bước không hỗ trợ: ${stepType}`);
      }
      stepsResult.push(stepOut);
    }
  } catch (e) {
    status = 'error';
    error = e?.message || String(e);
  }

  const durationMs = Math.max(0, now() - startedAt);
  run(
    `UPDATE workflow_runs SET status=?, steps_result_json=?, error=?, duration_ms=? WHERE id=?`,
    status,
    JSON.stringify(stepsResult),
    error.slice(0, 2000),
    durationMs,
    runId
  );
  run(
    `UPDATE workflows SET run_count = run_count + 1, last_run_at = ?, last_status = ?, updated_at = ? WHERE id = ?`,
    startedAt,
    status,
    now(),
    wf.id
  );
  audit(null, null, 'workflow', 'workflow.run', { workflowId: wf.id, runId, status, durationMs, error: error || undefined });
  emit('workflows', { workflowId: wf.id, runId, status });

  return { id: runId, workflowId: wf.id, status, stepsResult, error, durationMs };
}

export async function triggerEvent(eventName, payload = {}, opts = {}) {
  const ev = String(eventName || '').trim();
  if (!ev) return { triggered: 0, runs: [] };
  const matching = listWorkflows().filter(
    (w) => w.enabled && ['event', 'webhook'].includes(w.trigger_type) && (w.triggerConfig.eventName === ev || w.triggerConfig.eventName === '*')
  );
  const runs = [];
  for (const w of matching) {
    runs.push(await runWorkflow(w.id, { event: ev, ...payload }, { ...opts, triggerSource: `event:${ev}` }));
  }
  return { triggered: runs.length, runs };
}
