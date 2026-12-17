// Shared Project Memory + lưu trữ trạng thái (SQLite tích hợp sẵn trong Node).
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR, DEFAULT_SETTINGS } from './config.js';

export const BUSY_TIMEOUT_MS = 5000;
export const db = new DatabaseSync(path.join(DATA_DIR, 'aihub.db'));
db.exec(`
  PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS};
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
`);

db.exec(`
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS agents (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, provider TEXT NOT NULL, model TEXT,
  enabled INTEGER DEFAULT 1, status TEXT DEFAULT 'unknown', status_reason TEXT,
  cooldown_until INTEGER DEFAULT 0, config TEXT DEFAULT '{}', created_at INTEGER);
CREATE TABLE IF NOT EXISTS capabilities (
  agent_id TEXT, skill TEXT, score REAL DEFAULT 50, samples INTEGER DEFAULT 0,
  PRIMARY KEY (agent_id, skill));
CREATE TABLE IF NOT EXISTS projects (
  id TEXT PRIMARY KEY, title TEXT, goal TEXT, level INTEGER, status TEXT,
  leader_id TEXT, supervisor_id TEXT, analysis TEXT, plan TEXT, test_command TEXT,
  workspace TEXT, budget TEXT, final_round INTEGER DEFAULT 0, report TEXT,
  created_at INTEGER, updated_at INTEGER, started_at INTEGER);
CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY, project_id TEXT, key TEXT, kind TEXT DEFAULT 'work', parent_id TEXT,
  title TEXT, goal TEXT, inputs TEXT, outputs TEXT, acceptance TEXT, priority INTEGER DEFAULT 3,
  depends TEXT DEFAULT '[]', skills TEXT DEFAULT '{}', test_command TEXT, time_limit_min INTEGER,
  executor_id TEXT, reviewer_id TEXT, pinned_executor INTEGER DEFAULT 0, pinned_reviewer INTEGER DEFAULT 0,
  status TEXT DEFAULT 'queued', round INTEGER DEFAULT 0, branch TEXT, worktree TEXT,
  result TEXT, note TEXT, created_at INTEGER, updated_at INTEGER, started_at INTEGER, finished_at INTEGER);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, task_id TEXT, from_agent TEXT, to_agent TEXT,
  type TEXT, content TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, task_id TEXT, reviewer_id TEXT, round INTEGER,
  verdict TEXT, issues TEXT, summary TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS tests (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, task_id TEXT, command TEXT, exit_code INTEGER,
  passed INTEGER, output TEXT, duration_ms INTEGER, created_at INTEGER);
CREATE TABLE IF NOT EXISTS bugs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, task_id TEXT, severity TEXT, title TEXT,
  description TEXT, status TEXT DEFAULT 'open', found_by TEXT, caused_by TEXT, fixed_by TEXT,
  created_at INTEGER, updated_at INTEGER);
CREATE TABLE IF NOT EXISTS approvals (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, task_id TEXT, kind TEXT, title TEXT, detail TEXT,
  status TEXT DEFAULT 'pending', note TEXT, created_at INTEGER, decided_at INTEGER);
CREATE TABLE IF NOT EXISTS handoffs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, task_id TEXT, agent_id TEXT, role TEXT,
  workdir TEXT, prompt TEXT, status TEXT DEFAULT 'pending', response TEXT, created_at INTEGER, resolved_at INTEGER);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, task_id TEXT, agent_id TEXT, role TEXT,
  ok INTEGER, error TEXT, input_tokens INTEGER, output_tokens INTEGER, cost_usd REAL,
  duration_ms INTEGER, started_at INTEGER, ended_at INTEGER);
CREATE TABLE IF NOT EXISTS memory (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, kind TEXT, title TEXT, content TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT, task_id TEXT, actor TEXT, action TEXT,
  detail TEXT, created_at INTEGER);
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT, channel TEXT, author TEXT, content TEXT, meta TEXT, created_at INTEGER);
CREATE INDEX IF NOT EXISTS ix_chats_channel ON chats(channel);
CREATE INDEX IF NOT EXISTS ix_tasks_project ON tasks(project_id);
CREATE INDEX IF NOT EXISTS ix_msg_project ON messages(project_id);
CREATE INDEX IF NOT EXISTS ix_audit_project ON audit(project_id);
CREATE TABLE IF NOT EXISTS sheet_snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  spreadsheet_id TEXT NOT NULL,
  tab_name TEXT NOT NULL,
  rows_json TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_sheet_snap ON sheet_snapshots(spreadsheet_id, tab_name, created_at);
CREATE TABLE IF NOT EXISTS prompt_templates (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS zalo_poll_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  thread_id TEXT,
  group_name TEXT,
  question TEXT NOT NULL,
  options_json TEXT NOT NULL,
  allow_multi INTEGER DEFAULT 0,
  is_anonymous INTEGER DEFAULT 0,
  allow_add_option INTEGER DEFAULT 0,
  note TEXT,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS zalo_polls (
  id TEXT PRIMARY KEY,
  template_id TEXT,
  project_name TEXT,
  week_label TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  group_name TEXT,
  question TEXT NOT NULL,
  options_json TEXT NOT NULL,
  allow_multi INTEGER DEFAULT 0,
  is_anonymous INTEGER DEFAULT 0,
  allow_add_option INTEGER DEFAULT 0,
  note TEXT,
  approval_id INTEGER,
  poll_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending',
  result_json TEXT,
  total_votes INTEGER DEFAULT 0,
  last_synced_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_zalo_polls_proj ON zalo_polls(project_name, created_at);
CREATE INDEX IF NOT EXISTS ix_zalo_polls_app ON zalo_polls(approval_id);
CREATE TABLE IF NOT EXISTS zalo_poll_snapshots (
  id TEXT PRIMARY KEY,
  zalo_poll_id TEXT NOT NULL,
  project_name TEXT,
  group_name TEXT,
  week_label TEXT NOT NULL,
  total_votes INTEGER DEFAULT 0,
  result_json TEXT,
  synced_at INTEGER NOT NULL,
  UNIQUE(zalo_poll_id, week_label)
);
CREATE TABLE IF NOT EXISTS departments (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  icon TEXT DEFAULT '🏢',
  sort_order INTEGER DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS company_roles (
  id TEXT PRIMARY KEY,
  department_id TEXT NOT NULL,
  name TEXT NOT NULL,
  title TEXT NOT NULL,
  personality TEXT DEFAULT '',
  specialties_json TEXT DEFAULT '{}',
  permissions_json TEXT DEFAULT '["read"]',
  agent_id TEXT DEFAULT '',
  skills_json TEXT DEFAULT '[]',
  enabled INTEGER DEFAULT 1,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_roles_dept ON company_roles(department_id);
CREATE TABLE IF NOT EXISTS ceo_runs (
  id TEXT PRIMARY KEY,
  goal TEXT NOT NULL,
  complexity TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'running',
  plan_json TEXT NOT NULL,
  summary TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS task_checkpoints (
  id TEXT PRIMARY KEY,
  run_id TEXT NOT NULL,
  step INTEGER NOT NULL,
  role_id TEXT NOT NULL,
  role_name TEXT NOT NULL,
  agent_id TEXT DEFAULT '',
  mode TEXT DEFAULT 'single',
  status TEXT NOT NULL DEFAULT 'pending',
  input_context TEXT DEFAULT '',
  output_text TEXT DEFAULT '',
  error TEXT DEFAULT '',
  fallback_from TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_ckpt_run ON task_checkpoints(run_id, step);
CREATE TABLE IF NOT EXISTS tool_executions (
  id TEXT PRIMARY KEY,
  tool_id TEXT NOT NULL,
  category TEXT NOT NULL,
  agent_id TEXT DEFAULT '',
  run_id TEXT DEFAULT '',
  args TEXT NOT NULL DEFAULT '{}',
  status TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT '{}',
  error TEXT NOT NULL DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_tool_exec_time ON tool_executions(created_at DESC);
CREATE TABLE IF NOT EXISTS workflows (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  trigger_type TEXT NOT NULL DEFAULT 'manual',
  trigger_config TEXT NOT NULL DEFAULT '{}',
  steps_json TEXT NOT NULL DEFAULT '[]',
  enabled INTEGER NOT NULL DEFAULT 1,
  run_count INTEGER NOT NULL DEFAULT 0,
  last_run_at INTEGER,
  last_status TEXT DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS workflow_runs (
  id TEXT PRIMARY KEY,
  workflow_id TEXT NOT NULL,
  trigger_source TEXT NOT NULL DEFAULT 'manual',
  status TEXT NOT NULL DEFAULT 'running',
  context_json TEXT NOT NULL DEFAULT '{}',
  steps_result_json TEXT NOT NULL DEFAULT '[]',
  error TEXT DEFAULT '',
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_wf_runs ON workflow_runs(workflow_id, created_at DESC);
`);

export const now = () => Date.now();
export const uid = (p = '') => p + crypto.randomBytes(5).toString('hex');
export const J = (v, d = null) => { if (v == null || v === '') return d; try { return JSON.parse(v); } catch { return d; } };

const nn = (a) => a.map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
export const all = (sql, ...a) => db.prepare(sql).all(...nn(a));
export const get = (sql, ...a) => db.prepare(sql).get(...nn(a));
export const run = (sql, ...a) => db.prepare(sql).run(...nn(a));

export function update(table, id, fields) {
  const keys = Object.keys(fields);
  if (!keys.length) return;
  const vals = keys.map((k) => {
    const v = fields[k];
    return v !== null && typeof v === 'object' ? JSON.stringify(v) : v;
  });
  if (['projects', 'tasks'].includes(table)) { keys.push('updated_at'); vals.push(now()); }
  run(`UPDATE ${table} SET ${keys.map((k) => `${k} = ?`).join(', ')} WHERE id = ?`, ...vals.map((v) => (v === undefined ? null : v)), id);
}

// Event bus nội bộ -> đẩy ra giao diện qua SSE.
export const events = new EventEmitter();
events.setMaxListeners(100);
export function emit(type, data = {}) { events.emit('event', { type, ...data, at: now() }); }

// Audit Log: mọi hành động đều được ghi.
export function audit(projectId, taskId, actor, action, detail = {}) {
  run('INSERT INTO audit (project_id, task_id, actor, action, detail, created_at) VALUES (?,?,?,?,?,?)',
    projectId, taskId, actor, action, JSON.stringify(detail), now());
  emit('audit', { projectId, taskId, action });
}

export function getSettings() {
  const row = get("SELECT value FROM settings WHERE key = 'main'");
  return { ...DEFAULT_SETTINGS, ...J(row?.value, {}) };
}
export function saveSettings(s) {
  const merged = { ...getSettings(), ...s };
  run("INSERT INTO settings (key, value) VALUES ('main', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(merged));
  return merged;
}
