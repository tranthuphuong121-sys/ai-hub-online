// Máy chủ AI Hub: REST API + luồng sự kiện thời gian thực (SSE) + giao diện web.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { ROOT, DATA_DIR, PORT, HOST, SKILLS, accessToken, maskedSecrets, writeSecret } from './config.js';
import { all, get, run, J, events, audit, getSettings, saveSettings, uid, update } from './db.js';
import { PROVIDERS, supportsProfiles, startLogin, loginStatus, cancelLogin, sendLoginCode } from './providers.js';
import * as R from './registry.js';
import * as O from './orchestrator.js';
import * as W from './workspace.js';
import { checkAndroidBuild, isGradleCommand, isAndroidBuild, prepareAndroidBuild, prepareGradleWrapper } from './android-build.js';
import * as CHAT from './chat.js';
import * as CW from './chat-workspace.js';
import { stats as chatStats, listTopicDefs, addCustomTopic, deleteCustomTopic, setMessageTopic } from './chat-topics.js';
import { snapshot as officeSnapshot } from './office.js';
import * as INT from './integrations.js';
import * as ZP from './zalo-personal.js';
import * as ZPOLL from './zalo-polls.js';
import * as DAILY_SHEETS from './daily-sheets.js';
import * as SK from './skills.js';
import * as DEPT from './departments.js';
import * as ROUTER from './model-router.js';
import * as CEO from './ceo.js';
import * as SCHED from './schedules.js';
import * as STARTUP from './startup.js';
import * as QUOTA from './quota.js';
import * as BACKUP from './backup.js';
import * as TG from './telegram.js';
import * as WH from './webhook.js';
import * as FW from './folder-watch.js';
import * as OLLAMA from './ollama-tools.js';
import * as REMOTE from './remote.js';
import * as TOOL_REG from './tool-registry.js';
import * as SEC from './security.js';
import * as QA from './qa.js';
import * as WF from './workflow-engine.js';
import * as AUGGES from './augges.js';
import * as TOOLS from './tools-suite.js';
import * as DNOTIFY from './desktop-notify.js';
import * as WEBSEARCH from './web-search.js';
import { extractTextFromBuffer } from './file-extract.js';
import * as DEBATE from './debate.js';
import * as LIVE from './live.js';
import * as MEM from './memory.js';

const TOKEN = accessToken();
const WEB = path.join(ROOT, 'web');
const IMG_MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };

function send(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
async function readBody(req) {
  let s = '';
  for await (const c of req) { s += c; if (s.length > 8_000_000) throw new Error('Body quá lớn'); }
  return s ? JSON.parse(s) : {};
}
function authorized(req, url) {
  const h = req.headers.authorization || '';
  const t = h.startsWith('Bearer ') ? h.slice(7) : url.searchParams.get('token') || '';
  const a = Buffer.from(t), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const runCmd = (cmd, args, timeout = 15000) => new Promise((resolve, reject) => {
  execFile(cmd, args, { cwd: ROOT, timeout, maxBuffer: 2 * 1024 * 1024, windowsHide: true, encoding: 'utf8' }, (err, stdout, stderr) => {
    if (err) return reject(new Error((stderr || err.message || `Lỗi ${cmd}`).trim()));
    resolve(String(stdout || ''));
  });
});
const parseLog = (out) => out.trim().split('\n').filter(Boolean).map((line) => {
  const [hash, date, ...rest] = line.split('\x1f');
  return { hash, date, subject: rest.join('\x1f') };
});
async function systemUpdates(doFetch = true) {
  let fetchError = null;
  if (doFetch) {
    try { await runCmd('git', ['fetch', 'origin', 'main'], 15000); } catch (e) { fetchError = e.message; }
  }
  const [branch, curOut, recentOut, statusOut, countOut] = await Promise.all([
    runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD']).then((s) => s.trim()).catch(() => 'main'),
    runCmd('git', ['log', '-1', '--format=%h%x1f%ci%x1f%s', 'HEAD']).catch(() => ''),
    runCmd('git', ['log', '-n', '10', '--format=%h%x1f%ci%x1f%s', 'HEAD']).catch(() => ''),
    runCmd('git', ['status', '--porcelain']).catch(() => ''),
    runCmd('git', ['rev-list', '--count', 'HEAD']).then((s) => Number(s.trim()) || 0).catch(() => 0),
  ]);
  const incomingOut = await runCmd('git', ['log', 'HEAD..origin/main', '-n', '15', '--format=%h%x1f%ci%x1f%s']).catch(() => '');
  const incoming = parseLog(incomingOut);
  const recent = parseLog(recentOut);
  const current = parseLog(curOut)[0] || null;
  const dirty = statusOut.trim().split('\n').filter(Boolean).length;
  let baseVer = '0.2.0';
  try { baseVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || baseVer; } catch {}
  const [maj = '0', min = '2'] = baseVer.split('.');
  const version = countOut ? `${maj}.${min}.${countOut}` : baseVer;
  return { version, branch, current, behind: incoming.length, incoming, recent, dirty, fetchError };
}
async function currentAppVersion() {
  const count = await runCmd('git', ['rev-list', '--count', 'HEAD']).then((s) => Number(s.trim()) || 0).catch(() => 0);
  let baseVer = '0.2.0';
  try { baseVer = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version || baseVer; } catch {}
  const [maj = '0', min = '2'] = baseVer.split('.');
  return count ? `${maj}.${min}.${count}` : baseVer;
}
let dashCalCache = { at: 0, data: null };
async function dashboardCalendar() {
  if (dashCalCache.data && Date.now() - dashCalCache.at < 180000) return dashCalCache.data;
  let data = { connected: false, events: [], error: null };
  try {
    const accs = await INT.composioAccounts();
    if (accs.some((a) => a.toolkit === 'googlecalendar' && a.status === 'ACTIVE')) {
      data.connected = true;
      const start = new Date(); start.setHours(0, 0, 0, 0);
      const timeMin = start.toISOString();
      const timeMax = new Date(start.getTime() + 48 * 3600000).toISOString();
      const r = await INT.composioExecute('GOOGLECALENDAR_EVENTS_LIST', { calendarId: 'primary', timeMin, timeMax, singleEvents: true, orderBy: 'startTime', maxResults: 15 });
      data.events = (r.data?.items || []).map((ev) => ({
        summary: ev.summary || '(Không tiêu đề)',
        start: ev.start?.dateTime || ev.start?.date || '',
        end: ev.end?.dateTime || ev.end?.date || '',
        location: ev.location || '',
        url: ev.htmlLink || ev.display_url || '',
      }));
    }
  } catch (e) { data.error = e.message; }
  dashCalCache = { at: Date.now(), data };
  return data;
}
function lanAddresses() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const ni of (list || [])) {
      if (ni.family === 'IPv4' && !ni.internal) out.push(`http://${ni.address}:${PORT}`);
    }
  }
  return out;
}
async function systemUpdatePull() {
  const before = (await runCmd('git', ['rev-parse', '--short', 'HEAD'])).trim();
  const dirty = (await runCmd('git', ['status', '--porcelain'])).trim();
  if (dirty) throw new Error('Thư mục hiện có tệp chưa lưu (chưa commit). Hãy commit hoặc cất tạm trước khi cập nhật.');
  await runCmd('git', ['fetch', 'origin', 'main'], 20000);
  const pullOut = await runCmd('git', ['pull', '--ff-only', 'origin', 'main'], 30000);
  const after = (await runCmd('git', ['rev-parse', '--short', 'HEAD'])).trim();
  const changed = before !== after
    ? (await runCmd('git', ['diff', '--name-only', `${before}..${after}`]).catch(() => '')).trim().split('\n').filter(Boolean)
    : [];
  if (changed.includes('package.json') || changed.includes('package-lock.json')) {
    await runCmd(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['install'], 120000);
  }
  const needsRestart = changed.some((f) => f.startsWith('src/') || f === 'package.json');
  audit(null, null, 'user', 'system.update', { before, after, changedCount: changed.length });
  return { ok: true, updated: before !== after, before, after, needsRestart, log: pullOut.trim(), updates: await systemUpdates(false) };
}

const agentView = (a) => ({ ...a, providerLabel: PROVIDERS[a.provider]?.label, usable: R.isUsable(a), metrics: R.metrics(a.id), account: PROVIDERS[a.provider]?.account?.(a) ?? null, quota: QUOTA.getAgentQuota(a), multiAccount: supportsProfiles(a.provider), login: loginStatus(a.id) });
const listAgentViews = () => {
  const list = R.listAgents().map(agentView);
  // Hai AI cùng loại đăng nhập cùng một email thì thực chất chung hạn mức — cảnh báo để người dùng đăng nhập tài khoản khác.
  for (const a of list) {
    const e = a.account?.email?.toLowerCase();
    if (e && list.some((b) => b !== a && b.provider === a.provider && b.account?.email?.toLowerCase() === e)) a.account.duplicate = true;
  }
  return list;
};

async function projectDetail(id) {
  const p = O.loadProject(id);
  if (!p) return null;
  const tasks = all('SELECT id FROM tasks WHERE project_id = ? ORDER BY created_at', id).map((r) => O.loadTask(r.id));
  let log = [], files = [], branches = [];
  try {
    log = await W.gitLog(p.workspace); files = await W.listFiles(p.workspace);
    branches = (await W.git(p.workspace, ['branch', '--format=%(refname:short)%09%(objectname:short)%09%(committerdate:iso)%09%(subject)'], { allowFail: true })).stdout
      .split('\n').filter(Boolean).map((l) => { const [name, hash, date, subject] = l.split('\t'); return { name, hash, date, subject }; });
  } catch {}
  return {
    project: p, tasks, usage: O.usage(id),
    messages: all('SELECT * FROM messages WHERE project_id = ? ORDER BY id DESC LIMIT 400', id).reverse(),
    reviews: all('SELECT * FROM reviews WHERE project_id = ? ORDER BY id DESC', id).map((r) => ({ ...r, issues: J(r.issues, []) })),
    tests: all('SELECT id, task_id, command, exit_code, passed, substr(output, -4000) output, duration_ms, created_at FROM tests WHERE project_id = ? ORDER BY id DESC', id),
    bugs: all('SELECT * FROM bugs WHERE project_id = ? ORDER BY id DESC', id),
    approvals: all('SELECT * FROM approvals WHERE project_id = ? ORDER BY id DESC', id),
    handoffs: all('SELECT * FROM handoffs WHERE project_id = ? ORDER BY id DESC', id),
    runs: all('SELECT * FROM runs WHERE project_id = ? ORDER BY id DESC LIMIT 200', id),
    log, files, branches,
  };
}

const routes = [
  ['GET', /^\/api\/meta$/, async () => ({ version: await currentAppVersion(), skills: SKILLS, providers: Object.fromEntries(Object.entries(PROVIDERS).map(([k, v]) => [k, { label: v.label, kind: v.kind, secret: v.secret }])) })],
  ['GET', /^\/api\/agents$/, () => listAgentViews()],
  // Thêm tài khoản thứ 2, 3… cho cùng một CLI: tạo AI mới dùng hồ sơ đăng nhập riêng.
  ['POST', /^\/api\/agents\/([\w-]+)\/add-account$/, async (req, m) => {
    const base = R.getAgent(m[1]);
    if (!base || !supportsProfiles(base.provider)) throw new Error('Chỉ Claude CLI và Codex CLI (ChatGPT) hỗ trợ nhiều tài khoản');
    const same = R.listAgents().filter((a) => a.provider === base.provider);
    const n = same.length + 1;
    const root = base.name.replace(/(\s*\([^)]*\))+\s*$/, '') || base.name;
    let id = `${base.provider.replace(/-cli$/, '')}-${n}`;
    while (R.getAgent(id)) id += 'x';
    const a = R.addAgent({ id, name: `${root} (tài khoản ${n})`, provider: base.provider, model: base.model || '', config: { profile: true } });
    update('agents', a.id, { status: 'installed', status_reason: 'Hồ sơ đăng nhập riêng — chưa đăng nhập. Bấm "Đăng nhập tài khoản này".' });
    audit(null, null, 'user', 'agent.add_account', { id: a.id, provider: base.provider });
    return agentView(R.getAgent(a.id));
  }],
  ['POST', /^\/api\/agents\/([\w-]+)\/login$/, (req, m) => {
    const a = R.getAgent(m[1]);
    if (!a) throw new Error('Không tìm thấy AI này');
    audit(null, null, 'user', 'agent.login', { id: a.id, profile: !!a.config?.profile });
    return startLogin(a, async (status) => { if (status === 'done') { await R.detectAgent(a.id); await R.testAgent(a.id); } });
  }],
  ['GET', /^\/api\/agents\/([\w-]+)\/login$/, (req, m) => loginStatus(m[1])],
  ['POST', /^\/api\/agents\/([\w-]+)\/login\/code$/, (req, m, body) => sendLoginCode(m[1], body.code)],
  ['DELETE', /^\/api\/agents\/([\w-]+)\/login$/, (req, m) => cancelLogin(m[1])],
  ['DELETE', /^\/api\/agents\/([\w-]+)$/, (req, m) => R.deleteAgent(m[1])],
  ['POST', /^\/api\/agents$/, async (req, m, body) => {
    const id = (body.id || uid('a_')).replace(/[^\w-]/g, '');
    const a = R.addAgent({ id, name: body.name || id, provider: body.provider, model: body.model || '', config: body.config || {} });
    audit(null, null, 'user', 'agent.add', { id, provider: body.provider });
    return agentView(await R.detectAgent(a.id));
  }],
  ['PATCH', /^\/api\/agents\/([\w-]+)$/, async (req, m, body) => {
    const f = {};
    for (const k of ['name', 'model', 'enabled']) if (body[k] !== undefined) f[k] = k === 'enabled' ? (body[k] ? 1 : 0) : body[k];
    if (body.config) f.config = { ...R.getAgent(m[1]).config, ...body.config };
    if (body.clearCooldown) f.cooldown_until = 0;
    update('agents', m[1], f);
    audit(null, null, 'user', 'agent.update', { id: m[1], ...f });
    return agentView(R.getAgent(m[1]));
  }],
  ['POST', /^\/api\/agents\/([\w-]+)\/detect$/, async (req, m) => agentView(await R.detectAgent(m[1]))],
  ['GET', /^\/api\/company\/departments$/, () => ({ departments: DEPT.listDepartments() })],
  ['POST', /^\/api\/company\/departments$/, (req, m, body) => DEPT.saveDepartment(body || {})],
  ['DELETE', /^\/api\/company\/departments\/([^/]+)$/, (req, m) => DEPT.deleteDepartment(m[1])],
  ['POST', /^\/api\/company\/roles$/, (req, m, body) => DEPT.saveRole(body || {})],
  ['DELETE', /^\/api\/company\/roles\/([^/]+)$/, (req, m) => DEPT.deleteRole(m[1])],
  ['POST', /^\/api\/ceo\/analyze$/, (req, m, body) => CEO.analyzeRequest(body?.goal, body || {})],
  ['POST', /^\/api\/ceo\/execute$/, (req, m, body) => CEO.executeByCeo(body?.goal, body || {})],
  ['GET', /^\/api\/ceo\/runs$/, () => CEO.listCeoRuns(20)],
  ['POST', /^\/api\/ceo\/runs\/([^/]+)\/resume$/, (req, m, body) => CEO.resumeCeoRun(m[1], body || {})],
  ['POST', /^\/api\/ceo\/route$/, (req, m, body) => ROUTER.routeAgent(body || {})],
  ['GET', /^\/api\/tool-registry$/, () => ({ tools: TOOL_REG.listTools(), executions: TOOL_REG.listToolExecutions(30) })],
  ['POST', /^\/api\/tool-registry\/execute$/, (req, m, body) => TOOL_REG.executeTool(body?.toolId, body?.args || {}, { agentId: body?.agentId || 'user', runId: body?.runId || '' })],
  ['GET', /^\/api\/security\/status$/, () => ({
    budget: SEC.getBudgetConfig(),
    todaySpendUsd: SEC.getTodaySpendUsd(),
    snapshots: QA.listSnapshots(),
    events: QA.getRecentQaEvents(20),
  })],
  ['PUT', /^\/api\/security\/budget$/, (req, m, body) => SEC.setBudgetConfig(body || {})],
  ['POST', /^\/api\/security\/scan$/, (req, m, body) => ({
    injection: SEC.scanPromptInjection(body?.text || '', body?.source || 'api'),
    secrets: SEC.scanSensitiveData(body?.text || ''),
  })],
  ['POST', /^\/api\/qa\/accounting-check$/, (req, m, body) => SEC.verifyAccountingNumbers(body?.records || [], body || {})],
  ['POST', /^\/api\/security\/snapshots$/, (req, m, body) => QA.createSnapshot(body?.label || 'manual')],
  ['POST', /^\/api\/security\/rollback$/, (req, m, body) => QA.rollbackSnapshot(body?.file)],
  ['GET', /^\/api\/workflows$/, () => ({ workflows: WF.listWorkflows(), runs: WF.listWorkflowRuns('', 20) })],
  ['POST', /^\/api\/workflows$/, (req, m, body) => WF.saveWorkflow(body || {})],
  ['DELETE', /^\/api\/workflows\/([^/]+)$/, (req, m) => WF.deleteWorkflow(m[1])],
  ['POST', /^\/api\/workflows\/([^/]+)\/run$/, (req, m, body) => WF.runWorkflow(m[1], body?.payload || {}, { triggerSource: 'manual' })],
  ['POST', /^\/api\/workflows\/trigger$/, (req, m, body) => WF.triggerEvent(body?.eventName || 'webhook.inbound', body?.payload || {})],
  ['POST', /^\/api\/skills\/inspect$/, (req, m, body) => SK.inspectSkillSafety(body?.content || '')],
  ['POST', /^\/api\/agents\/([\w-]+)\/test$/, async (req, m) => agentView(await R.testAgent(m[1]))],
  ['PUT', /^\/api\/agents\/([\w-]+)\/scores$/, (req, m, body) => { R.setScores(m[1], body.scores || {}); return agentView(R.getAgent(m[1])); }],

  ['DELETE', /^\/api\/projects\/([\w-]+)$/, (req, m) => O.deleteProject(m[1])],
  ['GET', /^\/api\/projects$/, () => all('SELECT id, title, status, level, workspace, leader_id, supervisor_id, created_at, updated_at FROM projects ORDER BY created_at DESC').map((p) => ({
    ...p, counts: Object.fromEntries(all('SELECT status, COUNT(*) n FROM tasks WHERE project_id = ? GROUP BY status', p.id).map((r) => [r.status, r.n])),
    pendingApprovals: get("SELECT COUNT(*) n FROM approvals WHERE project_id = ? AND status = 'pending'", p.id).n,
    openBugs: get("SELECT COUNT(*) n FROM bugs WHERE project_id = ? AND status = 'open'", p.id).n,
    tests: get('SELECT COUNT(*) n, COALESCE(SUM(passed),0) passed FROM tests WHERE project_id = ?', p.id),
    usage: O.usage(p.id),
  }))],
  ['GET', /^\/api\/tasks$/, () => all(`SELECT t.id FROM tasks t JOIN projects p ON p.id = t.project_id WHERE p.status != 'cancelled' ORDER BY t.created_at`)
    .map((r) => { const t = O.loadTask(r.id); t.project_title = get('SELECT title FROM projects WHERE id = ?', t.project_id).title; return t; })],
  ['GET', /^\/api\/office$/, () => officeSnapshot()],
  ['GET', /^\/api\/dashboard$/, async () => {
    const calendar = await dashboardCalendar();
    const schedules = SCHED.listSchedules();
    const approvals = all("SELECT a.*, p.title project_title FROM approvals a LEFT JOIN projects p ON p.id=a.project_id WHERE a.status='pending' ORDER BY a.created_at DESC LIMIT 8");
    const handoffs = all("SELECT h.*, p.title project_title FROM handoffs h LEFT JOIN projects p ON p.id=h.project_id WHERE h.status='pending' ORDER BY h.created_at DESC LIMIT 8");
    const projects = all("SELECT id, title, status, level, updated_at FROM projects WHERE status NOT IN ('completed','cancelled') ORDER BY updated_at DESC LIMIT 6");
    const recentReports = all("SELECT c.id, c.channel, c.author, substr(c.content, 1, 320) preview, c.created_at, t.title thread_title FROM chats c LEFT JOIN chat_threads t ON 'thread:' || t.id = c.channel WHERE c.channel LIKE 'thread:sched_%' AND c.author NOT IN ('user','system') ORDER BY c.id DESC LIMIT 4");
    return { calendar, schedules, approvals, handoffs, projects, recentReports, lanUrls: lanAddresses(), generatedAt: Date.now() };
  }],
  ['GET', /^\/api\/activity$/, () => activity()],
  ['GET', /^\/api\/memories$/, (req, m, body, url) => ({ mode: MEM.mode(), counts: MEM.counts(), items: MEM.list({ status: url.searchParams.get('status') || '', q: url.searchParams.get('q') || '' }) })],
  ['POST', /^\/api\/memories$/, (req, m, body) => MEM.add(body.content, { origin: 'user', status: 'active', sourceChannel: body.sourceChannel || null, sourceMessageId: Number(body.sourceMessageId) || null })],
  ['PATCH', /^\/api\/memories\/(\d+)$/, (req, m, body) => MEM.update(Number(m[1]), { content: body.content, status: body.status })],
  ['DELETE', /^\/api\/memories\/(\d+)$/, (req, m) => MEM.remove(Number(m[1]))],
  ['POST', /^\/api\/memories\/clear-pending$/, () => {
    const list = MEM.list({ status: 'pending' });
    for (const x of list) MEM.remove(x.id);
    return { ok: true, count: list.length };
  }],
  ['PUT', /^\/api\/memory-mode$/, (req, m, body) => { if (!MEM.MODES.includes(body.mode)) throw new Error('Chế độ ghi nhớ không hợp lệ'); saveSettings({ memoryMode: body.mode }); audit(null, null, 'user', 'memory.mode', { mode: body.mode }); return { mode: MEM.mode() }; }],
  ['GET', /^\/api\/chat$/, () => CHAT.channels()],
  ['POST', /^\/api\/chat\/([\w:-]+)\/(\d+)\/work-order$/, (req, m, body) => {
    if (body.workspaceId || body.file) CW.localOnly(req);
    return CHAT.createWorkOrder(m[1], Number(m[2]), body);
  }],
  ['GET', /^\/api\/chat\/([\w:-]+)\/search$/, (req, m, body, url) => {
    const workspaceId = url.searchParams.get('workspaceId') || '';
    if (workspaceId) {
      CW.localOnly(req);
      CW.workspace(workspaceId);
    }
    const before = url.searchParams.get('before');
    return CHAT.searchHistory(m[1], url.searchParams.get('q'), { workspaceId, before: before === null ? undefined : Number(before) });
  }],
  ['GET', /^\/api\/debates$/, () => ({ active: DEBATE.active(), list: DEBATE.list(), legacy: DEBATE.legacyCount(), allowApi: !!getSettings().debateAllowApi })],
  ['DELETE', /^\/api\/debates\/([\w-]+)$/, (req, m) => DEBATE.remove(m[1])],
  ['GET', /^\/api\/debates\/([\w-]+)$/, (req, m) => { const d = DEBATE.view(m[1]); if (!d) throw new Error('Không tìm thấy cuộc họp'); return d; }],
  ['POST', /^\/api\/debates\/([\w-]+)\/(pause|resume|stop|summarize)$/, (req, m) => DEBATE.control(m[1], m[2])],
  ['GET', /^\/api\/debates\/([\w-]+)\/export$/, (req, m, body, url) => DEBATE.minutes(m[1], url.searchParams.get('format') === 'txt' ? 'txt' : 'md')],
  ['GET', /^\/api\/chat-threads$/, () => CHAT.listThreads()],
  ['POST', /^\/api\/chat-threads$/, (req, m, body) => CHAT.createThread(body?.title)],
  ['PATCH', /^\/api\/chat-threads\/([\w-]+)$/, (req, m, body) => CHAT.renameThread(m[1], body?.title)],
  ['DELETE', /^\/api\/chat-threads\/([\w-]+)$/, (req, m) => CHAT.deleteThread(m[1])],
  ['DELETE', /^\/api\/chat-messages\/(\d+)$/, (req, m) => CHAT.deleteMessage(Number(m[1]))],
  ['POST', /^\/api\/chat-compare-vote$/, (req, m, body) => CHAT.voteCompareWinner(Number(body?.messageId))],
  ['GET', /^\/api\/templates$/, () => all('SELECT * FROM prompt_templates ORDER BY slug')],
  ['POST', /^\/api\/templates$/, (req, m, body) => {
    const slug = String(body?.slug || '').trim().toLowerCase().replace(/^\/+/, '').replace(/[^a-z0-9_-]/g, '');
    const title = String(body?.title || slug).trim();
    const content = String(body?.content || '').trim();
    if (!slug || !content) throw new Error('Cần mã lệnh (vd: baotien) và nội dung mẫu');
    const ex = get('SELECT id FROM prompt_templates WHERE slug = ?', slug);
    if (ex) run('UPDATE prompt_templates SET title = ?, content = ? WHERE id = ?', title, content, ex.id);
    else run('INSERT INTO prompt_templates (id, slug, title, content, created_at) VALUES (?,?,?,?,?)', uid('tpl_'), slug, title, content, Date.now());
    return all('SELECT * FROM prompt_templates ORDER BY slug');
  }],
  ['DELETE', /^\/api\/templates\/([\w-]+)$/, (req, m) => { run('DELETE FROM prompt_templates WHERE id = ?', m[1]); return { ok: true }; }],
  ['POST', /^\/api\/connectors\/calendar\/create$/, (req, m, body) => INT.calendarCreateEvent(body || {})],
  ['GET', /^\/api\/system\/desktop-notify$/, () => DNOTIFY.getDesktopNotifyConfig()],
  ['PUT', /^\/api\/system\/desktop-notify$/, (req, m, body) => { CW.localOnly(req); return DNOTIFY.setDesktopNotifyConfig(body || {}); }],
  ['POST', /^\/api\/system\/desktop-notify\/test$/, (req) => { CW.localOnly(req); return DNOTIFY.sendDesktopNotification('AI Hub Online', 'Thông báo đẩy góc phải màn hình đang hoạt động (kể cả khi đóng trình duyệt)!', { force: true }); }],
  ['GET', /^\/api\/system\/backup$/, (req, m, body, url) => (url.searchParams.get('download') === '1' ? BACKUP.exportBackup() : { backups: BACKUP.listLocalBackups(), drive: BACKUP.getDriveBackupStatus() })],
  ['POST', /^\/api\/system\/backup$/, (req) => { CW.localOnly(req); return BACKUP.saveLocalBackup(undefined, 'manual'); }],
  ['PUT', /^\/api\/system\/backup\/drive$/, (req, m, body) => { CW.localOnly(req); return BACKUP.setDriveBackupConfig(body || {}); }],
  ['POST', /^\/api\/system\/backup\/drive$/, (req) => { CW.localOnly(req); return BACKUP.backupToGoogleDrive(INT.driveUploadBackupFile); }],
  ['POST', /^\/api\/system\/backup\/restore$/, (req, m, body) => { CW.localOnly(req); return BACKUP.importBackup(body); }],
  ['POST', /^\/api\/chat-upload$/, (req, m, body) => {
    const name = String(body?.filename || '').trim();
    const b64 = String(body?.base64 || '');
    if (!name || !b64) throw new Error('Thiếu tên tệp hoặc nội dung tải lên');
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > 5_000_000) throw new Error('Tệp vượt quá giới hạn 5MB');
    const ext = path.extname(name).toLowerCase();
    let savedPath = '';
    if (['.pdf', '.png', '.jpg', '.jpeg', '.webp'].includes(ext)) {
      const upDir = path.join(DATA_DIR, 'chat', 'uploads');
      fs.mkdirSync(upDir, { recursive: true });
      const safe = `${Date.now()}-${path.basename(name).replace(/[^\w.\-\u00C0-\u024F\u1E00-\u1EFF]/g, '_')}`;
      savedPath = path.join(upDir, safe);
      fs.writeFileSync(savedPath, buf);
    }
    return { ok: true, ...extractTextFromBuffer(name, buf, 12000, savedPath) };
  }],
  ['GET', /^\/api\/chat\/([\w:-]+)$/, (req, m) => CHAT.history(m[1])],
  ['POST', /^\/api\/chat$/, (req, m, body) => {
    if (body.workspaceId || body.file) CW.localOnly(req);
    return CHAT.send(body.channel, body.text, {}, body);
  }],
  ['GET', /^\/api\/chat-topics-meta$/, () => listTopicDefs()],
  ['POST', /^\/api\/chat-topics\/custom$/, (req, m, body) => addCustomTopic(body || {})],
  ['DELETE', /^\/api\/chat-topics\/custom\/([\w-]+)$/, (req, m) => deleteCustomTopic(m[1])],
  ['PATCH', /^\/api\/chat-messages\/(\d+)\/topic$/, (req, m, body) => setMessageTopic(Number(m[1]), body || {})],
  ['GET', /^\/api\/chat-topics\/([\w:-]+)$/, (req, m, body, url) =>
    chatStats(m[1], Number(url.searchParams.get('days') ?? 30), url.searchParams.get('topic'))],
  ['GET', /^\/api\/chat-workspaces\/local$/, (req) => { CW.localOnly(req); return { local: true }; }],
  ['POST', /^\/api\/chat-workspaces$/, (req, m, body) => {
    CW.localOnly(req);
    return body.pick ? CW.pickWorkspace() : CW.registerWorkspace(body.path);
  }],
  ['GET', /^\/api\/chat-workspaces\/([\w-]+)\/files$/, (req, m) => {
    CW.localOnly(req);
    return { files: CW.listWorkspaceFiles(m[1]) };
  }],
  ['POST', /^\/api\/chat-workspaces\/([\w-]+)\/open$/, (req, m) => {
    CW.localOnly(req);
    return CW.openWorkspace(m[1]);
  }],
  ['POST', /^\/api\/integrations\/sheets-upload$/, (req, m, body) => {
    const rawUrl = String(body?.urlOrId || body?.spreadsheetId || '').trim();
    const idMatch = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})/.exec(rawUrl);
    const spreadsheetId = idMatch ? idMatch[1] : rawUrl;
    const sheetName = String(body?.sheetName || 'Sheet1').trim().replace(/^'+|'+$/g, '');
    const mode = body?.mode === 'update' ? 'update' : 'append';
    const range = String(body?.range || (mode === 'update' ? `'${sheetName}'!A1` : `'${sheetName}'!A:Z`)).trim();
    const values = Array.isArray(body?.values) ? body.values : [];
    const summary = String(body?.summary || `Đẩy ${values.length} dòng lên Google Sheets (${sheetName})`).trim();
    const res = INT.sheetsProposeWrite({ action: mode, spreadsheetId, range, values, summary });
    return { ok: true, ...res };
  }],
  ['POST', /^\/api\/chat-workspaces\/([\w-]+)\/request$/, (req, m, body) => {
    CW.localOnly(req);
    const w = CW.workspace(m[1]);
    const a = R.getAgent(String(body.agentId || ''));
    if (!a || a.kind !== 'cli' || !R.isUsable(a)) throw new Error('Chọn AI CLI đã kết nối');
    if (!['general', `agent:${a.id}`].includes(body.channel) && !/^thread:[\w-]+$/.test(String(body.channel || ''))) throw new Error('Kênh không hợp lệ');
    const { relative: file } = CW.resolveFile(w, body.file);
    const once = body.once !== false;
    const detail = { workspaceId: w.id, channel: body.channel, agentId: a.id, root: w.root, operation: 'read', once, file };
    return { approvalId: O.requestApproval(null, null, 'workspace_read', `Cho ${a.name} đọc ${file} ${once ? 'một lượt' : 'trong 1 giờ'}?`, detail) };
  }],
  ['GET', /^\/api\/workspace-grants$/, (req) => { CW.localOnly(req); return CW.listGrants(); }],
  ['DELETE', /^\/api\/workspace-grants\/(\d+)$/, (req, m) => { CW.localOnly(req); return CW.revokeGrant(Number(m[1])); }],
  ['GET', /^\/api\/fs\/browse$/, (req, m, body, url) => { CW.localOnly(req); return CW.browseLocalDirs(url.searchParams.get('dir') || ''); }],
  ['POST', /^\/api\/fs\/mkdir$/, (req, m, body) => { CW.localOnly(req); return CW.createLocalDir(body?.parent, body?.name); }],
  ['POST', /^\/api\/projects\/pick-folder$/, (req) => { CW.localOnly(req); return CW.pickFolderDialog('AI Hub - Chọn thư mục dự án trên máy'); }],
  ['POST', /^\/api\/projects$/, async (req, m, body) => {
    if (!body.goal?.trim()) throw new Error('Cần nhập mục tiêu');
    const workspaceDir = String(body.workspaceDir || '').trim();
    if (workspaceDir) CW.localOnly(req);
    return O.createProject({ title: body.title?.trim() || body.goal.trim().slice(0, 60), goal: body.goal.trim(), level: body.level, testCommand: body.testCommand, budget: body.budget, workspaceDir });
  }],
  ['GET', /^\/api\/projects\/([\w-]+)$/, (req, m) => projectDetail(m[1])],
  ['POST', /^\/api\/projects\/([\w-]+)\/(pause|resume|cancel)$/, (req, m) => { O.setProjectState(m[1], m[2]); return { ok: true }; }],
  ['POST', /^\/api\/projects\/([\w-]+)\/replan$/, (req, m) => { O.replan(m[1]); return { ok: true }; }],
  ['GET', /^\/api\/projects\/([\w-]+)\/file$/, (req, m, body, url) => {
    const full = O.workspacePath(m[1], url.searchParams.get('path') || '');
    const st = fs.statSync(full);
    if (st.size > 500000) return { path: url.searchParams.get('path'), content: `(Tệp lớn ${st.size} bytes — mở trực tiếp: ${full})` };
    return { path: url.searchParams.get('path'), content: fs.readFileSync(full, 'utf8') };
  }],
  ['POST', /^\/api\/tasks\/([\w-]+)\/cancel$/, (req, m) => { O.cancelTask(m[1]); return { ok: true }; }],
  ['GET', /^\/api\/system\/android-build$/, () => checkAndroidBuild()],
  ['POST', /^\/api\/system\/android-build\/prepare$/, (req) => {
    CW.localOnly(req);
    return prepareAndroidBuild();
  }],
  ['POST', /^\/api\/tasks\/([\w-]+)\/prepare-android$/, async (req, m) => {
    CW.localOnly(req);
    const task = O.loadTask(m[1]);
    if (task?.status !== 'blocked' || !task.worktree || !fs.existsSync(task.worktree))
      throw new Error('Chọn nhiệm vụ Android đang chờ, có thư mục làm việc');
    const project = O.loadProject(task.project_id);
    const command = O.taskTestCommand(project, task);
    if (!isGradleCommand(command) || !isAndroidBuild(command, project.goal)) throw new Error('Nhiệm vụ này không dùng build Android');
    const cwd = await W.createWorktree(project.workspace, project.id, task.id, task.branch);
    if (O.loadTask(task.id)?.status !== 'blocked') throw new Error('Nhiệm vụ đã đổi trạng thái');
    await prepareGradleWrapper(cwd);
    await prepareAndroidBuild();
    return checkAndroidBuild({ cwd, command });
  }],
  ['POST', /^\/api\/tasks\/([\w-]+)\/retry$/, (req, m, body) => {
    O.retryTask(m[1], { buildOnly: body.buildOnly === true, reviewOnly: body.reviewOnly === true });
    return { ok: true };
  }],
  ['POST', /^\/api\/tasks\/([\w-]+)\/reassign$/, (req, m, body) => { O.reassignTask(m[1], body); return { ok: true }; }],
  ['GET', /^\/api\/approvals$/, () => {
    const rows = all("SELECT a.*, p.title project_title FROM approvals a LEFT JOIN projects p ON p.id = a.project_id WHERE a.status = 'pending' ORDER BY a.id DESC");
    return rows.map((a) => {
      if (a.kind !== 'connector') return a;
      try {
        const d = JSON.parse(a.detail || '{}');
        if (d.connector === 'composio' && ['GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND', 'GOOGLESHEETS_SPREADSHEETS_VALUES_UPDATE'].includes(d.action)) {
          const sid = String(d.args?.spreadsheetId || '');
          const rng = String(d.args?.range || '');
          const tab = rng.includes('!') ? rng.split('!')[0].replace(/^'+|'+$/g, '').trim() : '';
          if (sid && tab) {
            const snap = get('SELECT rows_json FROM sheet_snapshots WHERE spreadsheet_id = ? AND lower(tab_name) = lower(?) ORDER BY created_at DESC LIMIT 1', sid, tab);
            if (snap) {
              const srows = JSON.parse(snap.rows_json || '[]');
              const first = srows.find((r) => r && Number(r.rowNum) === 1) || srows[0];
              if (first?.text) return { ...a, sheet_headers: String(first.text).split(' | ').map((x) => x.trim()) };
            }
          }
        }
      } catch {}
      return a;
    });
  }],
  ['PATCH', /^\/api\/approvals\/(\d+)$/, (req, m, body) => {
    const id = Number(m[1]);
    const a = get('SELECT * FROM approvals WHERE id = ?', id);
    if (!a) throw new Error('Không tìm thấy mục phê duyệt');
    if (a.status !== 'pending') throw new Error('Mục phê duyệt này đã được xử lý');
    if (a.kind !== 'connector') throw new Error('Chỉ hỗ trợ chỉnh sửa trực tiếp đề xuất dữ liệu bảng');
    const d = JSON.parse(a.detail || '{}');
    if (d.connector === 'zalo-personal' && d.action === 'createPoll') {
      const q = String(body?.question ?? d.args?.question ?? '').trim();
      const opts = ZPOLL.normalizeOptions(body?.options ?? d.args?.options ?? []);
      if (!q || q.length > 500) throw new Error('Câu hỏi bình chọn trống hoặc quá dài');
      if (opts.length < 2) throw new Error('Cần ít nhất 2 phương án');
      const allowMultiChoices = body?.allowMultiChoices !== undefined ? Boolean(body.allowMultiChoices) : Boolean(d.args?.allowMultiChoices);
      const isAnonymous = body?.isAnonymous !== undefined ? Boolean(body.isAnonymous) : Boolean(d.args?.isAnonymous);
      const note = body?.note !== undefined ? String(body.note).trim().slice(0, 1000) : String(d.args?.note || '');
      d.summary = `Tạo bình chọn trong nhóm ${d.args?.groupName || ''}: "${q}"`;
      d.args = { ...(d.args || {}), question: q, options: opts, allowMultiChoices, isAnonymous, note };
      run('UPDATE approvals SET detail = ? WHERE id = ?', JSON.stringify(d), id);
      run('UPDATE zalo_polls SET question=?, options_json=?, allow_multi=?, is_anonymous=?, note=? WHERE approval_id=?',
        q, JSON.stringify(opts), allowMultiChoices, isAnonymous, note, id);
      audit(a.project_id || null, a.task_id || null, 'user', 'approval.edit', { id, kind: 'zalo_poll', options: opts.length });
      emit('approval', { id });
      return { ok: true, id };
    }
    if (d.connector !== 'composio' || !['GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND', 'GOOGLESHEETS_SPREADSHEETS_VALUES_UPDATE'].includes(d.action)) {
      throw new Error('Chỉ hỗ trợ chỉnh sửa đề xuất ghi Google Sheets hoặc bình chọn Zalo');
    }
    const nextTitle = body?.title !== undefined ? String(body.title).trim().slice(0, 200) || a.title : a.title;
    const nextRange = body?.range !== undefined ? String(body.range).trim() : (d.args?.range || '');
    const nextValues = Array.isArray(body?.values)
      ? body.values.filter((r) => Array.isArray(r) && r.some((c) => String(c ?? '').trim() !== ''))
        .map((r) => r.map((c) => String(c ?? '')))
      : (d.args?.values || []);
    if (!nextRange) throw new Error('Vùng ghi Google Sheets không được để trống');
    if (!nextValues.length) throw new Error('Cần ít nhất 1 dòng dữ liệu');
    d.args = { ...(d.args || {}), range: nextRange, values: nextValues };
    run('UPDATE approvals SET title = ?, detail = ? WHERE id = ?', nextTitle, JSON.stringify(d), id);
    audit(a.project_id || null, a.task_id || null, 'user', 'approval.edit', { id, rows: nextValues.length, range: nextRange });
    emit('approval', { id });
    return { ok: true, id };
  }],
  ['POST', /^\/api\/approvals\/bulk-reject$/, (req, m, body) => {
    const ids = body?.all
      ? all("SELECT id, kind FROM approvals WHERE status = 'pending'")
      : (Array.isArray(body?.ids) ? body.ids : []).map((id) => get('SELECT id, kind FROM approvals WHERE id = ? AND status = ?', Number(id), 'pending')).filter(Boolean);
    if (!ids.length) return { ok: true, count: 0 };
    if (ids.some((a) => ['workspace_read', 'workspace_edit'].includes(a.kind))) CW.localOnly(req);
    const note = String(body?.note || 'Xóa hàng loạt').trim();
    let count = 0;
    for (const a of ids) {
      O.decideApproval(a.id, 'rejected', note);
      count += 1;
    }
    return { ok: true, count };
  }],
  ['POST', /^\/api\/approvals\/(\d+)$/, (req, m, body) => {
    const a = get('SELECT kind FROM approvals WHERE id = ?', Number(m[1]));
    if (['workspace_read', 'workspace_edit'].includes(a?.kind)) CW.localOnly(req);
    return O.decideApproval(Number(m[1]), body.decision, body.note);
  }],
  ['GET', /^\/api\/handoffs$/, () => all("SELECT h.*, p.title project_title FROM handoffs h LEFT JOIN projects p ON p.id = h.project_id WHERE h.status = 'pending' ORDER BY h.id DESC")],
  ['POST', /^\/api\/handoffs\/(\d+)\/withdraw$/, (req, m, body) => O.withdrawHandoff(Number(m[1]), body.reason || undefined)],
  ['POST', /^\/api\/handoffs\/(\d+)$/, (req, m, body) => { if (!body.response?.trim()) throw new Error('Cần dán kết quả'); O.resolveHandoff(Number(m[1]), body.response); return { ok: true }; }],
  ['GET', /^\/api\/audit$/, (req, m, body, url) => {
    const p = url.searchParams.get('project');
    return p ? all('SELECT * FROM audit WHERE project_id = ? ORDER BY id DESC LIMIT 500', p) : all('SELECT * FROM audit ORDER BY id DESC LIMIT 500');
  }],
  ['GET', /^\/api\/connectors$/, () => INT.status()],
  ['PUT', /^\/api\/connectors\/(zalo|composio|github)$/, (req, m, body) => INT.configure(m[1], body)],
  ['POST', /^\/api\/connectors\/zalo\/owner$/, (req, m, body) => INT.setOwner(String(body.chatId), !!body.owner)],
  ['POST', /^\/api\/connectors\/zalo\/send$/, (req, m, body) => {
    if (!body.chatId || !String(body.text || '').trim()) throw new Error('Cần chatId và nội dung');
    return INT.zaloSend(String(body.chatId), String(body.text).trim(), 'Người dùng gửi Zalo');
  }],
  ['GET', /^\/api\/connectors\/zalo-personal$/, () => ZP.status()],
  ['POST', /^\/api\/connectors\/zalo-personal\/login$/, () => ZP.startLogin()],
  ['DELETE', /^\/api\/connectors\/zalo-personal\/login$/, () => ZP.cancelLogin()],
  ['POST', /^\/api\/connectors\/zalo-personal\/logout$/, () => ZP.logout()],
  ['POST', /^\/api\/connectors\/zalo-personal\/sync$/, (req, m, body) => ZP.syncRecentMessages(body?.days || 7)],
  ['GET', /^\/api\/connectors\/zalo-personal\/threads$/, (req, m, body, url) => ZP.threads(url.searchParams.get('refresh') === '1')],
  ['POST', /^\/api\/connectors\/zalo-personal\/send$/, (req, m, body) => ZP.requestSend(String(body.threadId || ''), body.text, 'Người dùng gửi Zalo')],
  ['POST', /^\/api\/connectors\/zalo-personal\/poll$/, (req, m, body) => ZPOLL.createPollRequest(body || {}, 'Người dùng tạo bình chọn Zalo')],
  ['GET', /^\/api\/zalo-polls\/templates$/, () => ZPOLL.listTemplates()],
  ['POST', /^\/api\/zalo-polls\/templates$/, (req, m, body) => ZPOLL.saveTemplate(body || {})],
  ['DELETE', /^\/api\/zalo-polls\/templates\/([^/]+)$/, (req, m) => ZPOLL.deleteTemplate(m[1])],
  ['GET', /^\/api\/zalo-polls$/, (req, m, body, url) => ({
    currentWeek: ZPOLL.currentWeekLabel(),
    templates: ZPOLL.listTemplates(),
    polls: ZPOLL.listPolls({ projectName: url.searchParams.get('project') || '', weekLabel: url.searchParams.get('week') || '' }),
    compare: ZPOLL.compareWeeklyProgress(url.searchParams.get('project') || ''),
    schedules: SCHED.listSchedules().filter((s) => ['zalo_poll', 'zalo_sheets_weekly'].includes(s.target)),
  })],
  ['POST', /^\/api\/zalo-polls$/, (req, m, body) => ZPOLL.createPollRequest(body || {}, 'Tạo bình chọn nhóm Zalo')],
  ['POST', /^\/api\/zalo-polls\/batch$/, (req, m, body) => ZPOLL.createBatchPolls(body || {})],
  ['POST', /^\/api\/zalo-polls\/sync-all$/, () => ZPOLL.syncAllActivePolls()],
  ['POST', /^\/api\/zalo-polls\/push-sheets$/, (req, m, body) => ZPOLL.pushWeeklyProgressToSheets(body || {})],
  ['POST', /^\/api\/zalo-polls\/([^/]+)\/clone$/, (req, m, body) => ZPOLL.clonePoll(m[1], body || {})],
  ['POST', /^\/api\/zalo-polls\/([^/]+)\/sync$/, (req, m) => ZPOLL.syncPollResult(m[1])],
  ['POST', /^\/api\/zalo-polls\/([^/]+)\/add-options$/, (req, m, body) => ZPOLL.addOptionsToPoll(m[1], body?.options)],
  ['POST', /^\/api\/zalo-polls\/([^/]+)\/recreate$/, (req, m, body) => ZPOLL.recreatePollWithEdit(m[1], body || {})],
  ['GET', /^\/api\/daily-sheets$/, () => ({
    ...DAILY_SHEETS.dailySheetsStatus(),
    schedules: SCHED.listSchedules().filter((s) => s.target === 'daily_messages_sheets'),
  })],
  ['POST', /^\/api\/daily-sheets\/run$/, (req, m, body) => DAILY_SHEETS.pushDailyMessagesToSheets(body || {})],
  ['POST', /^\/api\/connectors\/composio\/link$/, (req, m, body) => INT.composioLink(String(body.toolkit || ''))],
  ['POST', /^\/api\/connectors\/composio\/execute$/, (req, m, body) => INT.composioExecute(String(body.slug || ''), body.args || {}, body.summary)],
  ['POST', /^\/api\/connectors\/gmail\/send$/, (req, m, body) => INT.gmailSend(body)],
  ['GET', /^\/api\/connectors\/github\/repo$/, (req, m, body, url) => INT.githubRepoOverview(url.searchParams.get('repo') || '')],
  ['POST', /^\/api\/connectors\/github\/issue$/, (req, m, body) => INT.githubCreateIssue(body)],
  ['GET', /^\/api\/connectors\/extras$/, async () => ({
    telegram: TG.status(),
    webhook: { secret: WH.getOrCreateSecret(), url: `http://127.0.0.1:${PORT}/api/webhooks/inbound` },
    folders: FW.scanAllFolders(),
    ollama: await OLLAMA.ollamaStatus(),
    remote: await REMOTE.remoteStatus(),
    dailySheets: {
      ...DAILY_SHEETS.dailySheetsStatus(),
      schedules: SCHED.listSchedules().filter((s) => s.target === 'daily_messages_sheets'),
    },
  })],
  ['PUT', /^\/api\/connectors\/telegram$/, (req, m, body) => TG.saveConfig(body || {})],
  ['POST', /^\/api\/connectors\/telegram\/test$/, async () => {
    const ok = await TG.notifyOwner('✅ Kiểm tra kết nối Telegram từ AI Hub Online thành công!');
    if (!ok) throw new Error('Chưa cấu hình Bot Token hoặc chưa đặt Chủ nhân (Chat ID)');
    return { ok: true };
  }],
  ['POST', /^\/api\/connectors\/webhook\/rotate$/, (req) => { CW.localOnly(req); return { secret: WH.rotateSecret() }; }],
  ['POST', /^\/api\/connectors\/webhook\/test$/, (req, m, body) => {
    CW.localOnly(req);
    return WH.handleInbound({
      source: 'thu-nghiem',
      title: 'Sự kiện thử nghiệm từ AI Hub',
      message: body?.message || 'Kiểm tra đường nhận Webhook chạy thẳng không tốn token AI.',
      autoAsk: body?.autoAsk === true,
    });
  }],
  ['POST', /^\/api\/connectors\/local-folders$/, (req, m, body) => { CW.localOnly(req); return FW.addFolder(body || {}); }],
  ['DELETE', /^\/api\/connectors\/local-folders\/([\w-]+)$/, (req, m) => { CW.localOnly(req); return FW.removeFolder(m[1]); }],
  ['POST', /^\/api\/connectors\/ollama\/pull$/, (req, m, body) => { CW.localOnly(req); return OLLAMA.pullModel(body?.model); }],
  ['POST', /^\/api\/connectors\/remote\/start$/, (req) => { CW.localOnly(req); return REMOTE.startCloudflareTunnel(); }],
  ['POST', /^\/api\/connectors\/remote\/stop$/, (req) => { CW.localOnly(req); return REMOTE.stopCloudflareTunnel(); }],
  // Phần mềm kế toán Augges 2026 (SQL Server chỉ đọc + quét/tải tệp Excel)
  ['GET', /^\/api\/augges$/, () => ({ config: AUGGES.getConfig(true), snapshot: AUGGES.getSnapshot() })],
  ['PUT', /^\/api\/augges\/config$/, (req, m, body) => { CW.localOnly(req); return AUGGES.saveConfig(body || {}); }],
  ['POST', /^\/api\/augges\/test-sql$/, (req) => { CW.localOnly(req); return AUGGES.testSqlConnection(); }],
  ['POST', /^\/api\/augges\/sync-sql$/, (req) => { CW.localOnly(req); return AUGGES.syncFromSql(); }],
  ['POST', /^\/api\/augges\/scan-folder$/, (req, m, body) => { CW.localOnly(req); return AUGGES.scanExcelFolder(body?.dir || ''); }],
  ['POST', /^\/api\/augges\/upload$/, (req, m, body) => { CW.localOnly(req); return AUGGES.uploadExcelReport(body?.filename, body?.base64); }],
  ['GET', /^\/api\/tools\/web-search$/, (req, m, body, url) => WEBSEARCH.searchWeb(url.searchParams.get('q') || '')],
  ['GET', /^\/api\/skills$/, () => SK.listSkills()],
  ['POST', /^\/api\/skills\/import-zip$/, (req, m, body) => { CW.localOnly(req); return TOOLS.installSkillZip(body?.filename, body?.base64); }],
  ['GET', /^\/api\/tools$/, () => ({ toggles: TOOLS.getToolToggles(), watchers: TOOLS.listWatchers() })],
  ['GET', /^\/api\/quota\/overview$/, () => QUOTA.getQuotaOverview(R.listAgents())],
  ['PUT', /^\/api\/tools\/toggle$/, (req, m, body) => ({ toggles: TOOLS.setToolToggle(body?.key, body?.enabled) })],
  ['POST', /^\/api\/tools\/watchers$/, (req, m, body) => TOOLS.addWatcher(body || {})],
  ['POST', /^\/api\/tools\/watchers\/([\w-]+)\/check$/, (req, m) => TOOLS.checkWatcher(m[1])],
  ['DELETE', /^\/api\/tools\/watchers\/([\w-]+)$/, (req, m) => TOOLS.deleteWatcher(m[1])],
  ['GET', /^\/api\/skills\/store$/, () => SK.storeData()],
  ['POST', /^\/api\/skills$/, (req, m, body) => SK.saveSkill(body || {})],
  ['POST', /^\/api\/skills\/catalog\/([^/]+)$/, (req, m) => SK.installCatalogSkill(decodeURIComponent(m[1]))],
  ['POST', /^\/api\/skills\/import-zip$/, (req, m, body) => SK.importFromZip(body?.base64, body?.filename)],
  ['POST', /^\/api\/skills\/import-url$/, (req, m, body) => SK.importFromUrl(body?.url)],
  ['PATCH', /^\/api\/skills\/([^/]+)$/, (req, m, body) => SK.toggleSkill(decodeURIComponent(m[1]), !!body?.enabled)],
  ['POST', /^\/api\/skills\/bulk-delete$/, (req, m, body) => SK.deleteSkillsBulk(body?.slugs || [])],
  ['DELETE', /^\/api\/skills\/([^/]+)$/, (req, m) => SK.deleteSkill(decodeURIComponent(m[1]))],
  ['GET', /^\/api\/schedules$/, () => SCHED.listSchedules()],
  ['POST', /^\/api\/schedules$/, (req, m, body) => SCHED.createSchedule(body || {})],
  ['PATCH', /^\/api\/schedules\/([\w-]+)$/, (req, m, body) => SCHED.updateSchedule(m[1], body || {})],
  ['POST', /^\/api\/schedules\/([\w-]+)\/run$/, (req, m) => SCHED.runSchedule(m[1], true)],
  ['DELETE', /^\/api\/schedules\/([\w-]+)$/, (req, m) => SCHED.deleteSchedule(m[1])],
  ['GET', /^\/api\/system\/updates$/, (req, m, body, url) => systemUpdates(url.searchParams.get('fetch') !== '0')],
  ['POST', /^\/api\/system\/update$/, (req) => { CW.localOnly(req); return systemUpdatePull(); }],
  ['GET', /^\/api\/system\/startup$/, () => STARTUP.getStartupStatus()],
  ['POST', /^\/api\/system\/startup$/, (req, m, body) => {
    CW.localOnly(req);
    const r = STARTUP.setStartupEnabled(Boolean(body?.enabled));
    audit(null, null, 'user', 'system.startup', { enabled: r.enabled });
    return r;
  }],
  ['GET', /^\/api\/memory$/, () => all('SELECT * FROM memory ORDER BY id DESC LIMIT 200')],
  ['GET', /^\/api\/settings$/, () => ({ settings: getSettings(), secrets: maskedSecrets() })],
  ['PUT', /^\/api\/settings$/, (req, m, body) => {
    if (body.settings) saveSettings(body.settings);
    const allowedSecrets = ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'CUSTOM_OPENAI_API_KEY'];
    for (const [k, v] of Object.entries(body.secrets || {})) if (allowedSecrets.includes(k)) writeSecret(k, v);
    audit(null, null, 'user', 'settings.update', { settings: body.settings, secretsChanged: Object.keys(body.secrets || {}) });
    return { settings: getSettings(), secrets: maskedSecrets() };
  }],
];

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/webhooks/inbound' && req.method === 'POST') {
        const sec = req.headers['x-webhook-secret'] || url.searchParams.get('secret') || '';
        if (!WH.verifySecret(sec)) return send(res, 401, { error: 'Sai hoặc thiếu x-webhook-secret' });
        const body = await readBody(req);
        return send(res, 200, WH.handleInbound(body));
      }
      if (!authorized(req, url)) return send(res, 401, { error: 'Sai hoặc thiếu mã truy cập' });
      if (url.pathname === '/api/events') {
        res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'keep-alive' });
        res.write('retry: 3000\n\n');
        const fn = (e) => res.write(`data: ${JSON.stringify(e)}\n\n`);
        events.on('event', fn);
        const ping = setInterval(() => res.write(': ping\n\n'), 20000);
        req.on('close', () => { events.off('event', fn); clearInterval(ping); });
        return;
      }
      const img = /^\/api\/chat-images\/([0-9a-f-]{36}\.(?:png|jpe?g|webp))$/.exec(url.pathname);
      if (img && req.method === 'GET') {
        const file = path.join(CHAT.IMAGE_DIR, img[1]);
        if (!fs.existsSync(file)) { res.writeHead(404); return res.end('Not found'); }
        res.writeHead(200, { 'content-type': IMG_MIME[path.extname(file)], 'cache-control': 'private, max-age=86400' });
        return fs.createReadStream(file).pipe(res);
      }
      let decodedPath = url.pathname;
      try { decodedPath = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'URL không hợp lệ' }); }
      const chatExport = /^\/api\/chat\/([\w:-]+)\/export$/.exec(decodedPath);
      if (chatExport && req.method === 'GET') {
        const channel = chatExport[1];
        const history = CHAT.exportHistory(channel);
        const timestamp = history.exportedAt.slice(0, 19).replace(/[-:]/g, '').replace('T', '-');
        const filename = 'chat-' + channel.replaceAll(':', '_') + '-' + timestamp + '.json';
        const body = JSON.stringify(history, null, 2);
        res.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'content-disposition': 'attachment; filename="' + filename + '"',
          'cache-control': 'no-store',
        });
        return res.end(body, 'utf8');
      }
      for (const [method, re, fn] of routes) {
        const m = re.exec(decodedPath);
        if (m && req.method === method) {
          const body = ['POST', 'PUT', 'PATCH'].includes(method) ? await readBody(req) : {};
          const out = await fn(req, m, body, url);
          return send(res, out == null ? 404 : 200, out ?? { error: 'Không tìm thấy' });
        }
      }
      return send(res, 404, { error: 'Không tìm thấy' });
    }
    const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
    const file = path.resolve(WEB, rel);
    if (!file.startsWith(WEB) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    fs.createReadStream(file).pipe(res);
  } catch (e) {
    send(res, 400, { error: e.message });
  }
});

// Mục nào trên menu đang có việc THẬT (lượt gọi AI đang chạy, dự án đang chạy, việc chờ duyệt) → menu sáng mục đó.
export function activity() {
  const live = LIVE.entries();
  const agents = (pred) => new Set(live.filter(pred).map((x) => x.agentId)).size;
  const chatting = agents((x) => /^(general|agent:|thread:)/.test(x.channel || ''));
  const council = agents((x) => x.channel === 'council') || (DEBATE.active() ? 1 : 0);
  const projects = get("SELECT COUNT(*) AS n FROM projects WHERE status IN ('running','planning','final_review')").n;
  const projectWork = agents((x) => !!x.projectId);
  const pending = get("SELECT COUNT(*) AS n FROM approvals WHERE status = 'pending'").n + get("SELECT COUNT(*) AS n FROM handoffs WHERE status = 'pending'").n;
  const working = new Set(live.map((x) => x.agentId)).size;
  return {
    office: working ? `${working} AI đang làm việc` : '',
    agents: working ? `${working} AI đang làm việc` : '',
    chat: chatting ? `${chatting} AI đang trả lời Chat` : '',
    council: council ? 'Đang họp hội đồng' : '',
    projects: projects ? `${projects} dự án đang chạy${projectWork ? ` · ${projectWork} AI đang làm` : ''}` : '',
    kanban: projectWork ? `${projectWork} AI đang làm nhiệm vụ` : '',
    inbox: pending ? `${pending} việc chờ bạn duyệt` : '',
    memory: MEM.counts().pending ? `${MEM.counts().pending} điều AI đề xuất ghi nhớ — chờ bạn chọn` : '',
  };
}

R.seedAgents();
O.recover();
DEBATE.recover();
server.listen(PORT, HOST, () => {
  const lan = HOST === '0.0.0.0' ? Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => `http://${i.address}:${PORT}`) : [];
  console.log(`\nAI Hub đang chạy: http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`);
  if (lan.length) console.log(`Truy cập từ điện thoại (cùng mạng): ${lan.join('  ')}`);
  console.log(`Mã truy cập: ${TOKEN}\n`);
  for (const a of R.listAgents()) R.detectAgent(a.id).catch(() => {});
  // Khởi tạo 5 mẫu lệnh nhanh (/lệnh) mặc định nếu chưa có.
  if (!get('SELECT 1 FROM prompt_templates LIMIT 1')) {
    const defaults = [
      ['baotien', 'Kiểm tra tiền về (Zalo & Gmail)', 'Kiểm tra Zalo nhóm Báo tiền và Gmail hôm nay xem có khoản tiền nào mới về không, lập bảng: Khách hàng | Số tiền | Thời gian | Ghi chú.'],
      ['congno', 'Rà soát công nợ & Google Sheets', 'Kiểm tra biến động công nợ mới nhất trên Google Sheets (tab Thanh toán 2026 và Công nợ tổng), nêu rõ dòng mới phát sinh và các khoản chênh lệch cần lưu ý.'],
      ['soanmail', 'Soạn email chuyên nghiệp', 'Hãy soạn giúp tôi một email ngắn gọn, lịch sự, rõ ràng bằng tiếng Việt với nội dung: '],
      ['tomtat', 'Tóm tắt nhanh & rút ra 3 việc ưu tiên', 'Hãy tóm tắt ngắn gọn nội dung sau thành gạch đầu dòng và chốt 3 việc cần làm ngay: '],
      ['kiemtra', 'Kiểm tra tiến độ giữa ngày', 'Rà soát nhanh Zalo, Gmail, Google Calendar và Google Sheets từ sáng đến giờ: việc nào xong, việc nào phát sinh mới, việc nào gấp chiều nay?'],
    ];
    for (const [slug, title, content] of defaults) {
      try { run('INSERT OR IGNORE INTO prompt_templates (id, slug, title, content, created_at) VALUES (?,?,?,?,?)', uid('tpl_'), slug, title, content, Date.now()); } catch {}
    }
  }
  BACKUP.ensureDailyBackup();
  INT.start();
  TG.start();
  SCHED.start();
  TOOLS.startWatchers();
  QUOTA.startQuotaMonitor(R.listAgents);
  BACKUP.startDriveBackupScheduler(INT.driveUploadBackupFile);
  DNOTIFY.startDesktopNotifier();
  DNOTIFY.sendDesktopNotification('AI Hub Online đã bật', `Đang chạy ngầm tại http://127.0.0.1:${PORT} (bấm để mở).`);
});

function shutdownNotify() {
  DNOTIFY.sendDesktopNotification('AI Hub Online đã tắt', 'Máy chủ AI Hub vừa dừng hoạt động.', { url: '' });
  process.exit(0);
}
process.on('SIGINT', shutdownNotify);
process.on('SIGTERM', shutdownNotify);
