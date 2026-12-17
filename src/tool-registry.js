// Tool Registry (Lớp 5) — Quản lý và thực thi công cụ thực tế có nhật ký & kiểm soát an toàn.
// 6 nhóm công cụ Giai đoạn 3: GitHub, Terminal an toàn, Quản lý tệp, Google Sheets, Google Apps Script, Kiểm thử tự động.
import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT } from './config.js';
import { all, get, run, now, uid, J, audit, emit } from './db.js';
import * as WORKSPACE from './workspace.js';
import * as INTEGRATIONS from './integrations.js';
import * as ORCH from './orchestrator.js';
import { isToolEnabled } from './tools-suite.js';

const execFileAsync = promisify(execFile);
const REGISTRY = new Map();

const UTF8_ENV = {
  ...process.env,
  PYTHONUTF8: '1',
  PYTHONIOENCODING: 'utf-8',
  LANG: 'C.UTF-8',
};

export function registerTool(def) {
  if (!def || !def.id || typeof def.handler !== 'function') {
    throw new Error('Định nghĩa công cụ không hợp lệ');
  }
  REGISTRY.set(def.id, {
    id: def.id,
    name: def.name || def.id,
    category: def.category || 'Chung',
    mode: def.mode || 'read', // 'read' | 'write' | 'approval'
    description: def.description || '',
    toggleKey: def.toggleKey || '',
    handler: def.handler,
  });
}

export function getTool(id) {
  return REGISTRY.get(id) || null;
}

export function listTools() {
  return [...REGISTRY.values()].map(({ handler, ...meta }) => ({
    ...meta,
    enabled: meta.toggleKey ? isToolEnabled(meta.toggleKey) : true,
  }));
}

export function listToolExecutions(limit = 30) {
  return all('SELECT * FROM tool_executions ORDER BY created_at DESC LIMIT ?', Math.min(Number(limit) || 30, 200))
    .map((r) => ({ ...r, args: J(r.args, {}), result: J(r.result, {}) }));
}

function safeJson(v, maxLen = 16000) {
  try {
    const s = JSON.stringify(v ?? {});
    return s.length > maxLen ? s.slice(0, maxLen) : s;
  } catch {
    return '{}';
  }
}

export async function executeTool(toolId, args = {}, ctx = {}) {
  const tool = REGISTRY.get(toolId);
  if (!tool) throw new Error(`Không tìm thấy công cụ: ${toolId}`);
  if (tool.toggleKey && !isToolEnabled(tool.toggleKey)) {
    throw new Error(`Công cụ "${tool.name}" đang bị tắt trong Cài đặt`);
  }

  const execId = uid('tex_');
  const startedAt = now();
  let status = 'ok';
  let result = {};
  let error = '';

  try {
    result = await tool.handler(args || {}, ctx || {});
    if (result && result.approvalRequired) status = 'approval_required';
    if (result && result.blocked) status = 'blocked';
  } catch (e) {
    status = 'error';
    error = e?.message || String(e);
  }

  const durationMs = Math.max(0, now() - startedAt);
  run(
    'INSERT INTO tool_executions (id, tool_id, category, agent_id, run_id, args, status, result, error, duration_ms, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    execId,
    tool.id,
    tool.category,
    ctx.agentId || '',
    ctx.runId || '',
    safeJson(args, 4000),
    status,
    safeJson(result, 16000),
    error.slice(0, 2000),
    durationMs,
    startedAt
  );
  audit(null, null, ctx.agentId || 'system', `tool.${tool.id}`, { execId, status, durationMs, error: error || undefined });
  emit('tools', { execId, toolId: tool.id, status });

  return {
    ok: status === 'ok',
    id: execId,
    toolId: tool.id,
    category: tool.category,
    status,
    result,
    error,
    durationMs,
  };
}

// -----------------------------------------------------------------------------
// Helpers: Bảo mật đường dẫn & Terminal an toàn
// -----------------------------------------------------------------------------
const FORBIDDEN_PATH_RE = /(^|[\\/])(\.git|\.env|secrets\.json|data[\\/])([\\/]|$)/i;

export function safeResolve(baseDir, relPath = '.') {
  const root = path.resolve(baseDir || ROOT);
  const target = path.resolve(root, String(relPath || '.'));
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`Đường dẫn vượt ra ngoài thư mục cho phép: ${relPath}`);
  }
  const rel = path.relative(root, target);
  if (rel && FORBIDDEN_PATH_RE.test(rel)) {
    throw new Error(`Không được phép truy cập vùng bảo mật: ${rel}`);
  }
  return { root, target, rel: rel || '.' };
}

const DANGEROUS_CMD_RE = [
  /\brm\s+-[a-z]*r[a-z]*f\b/i,
  /\bdel\s+\/[sq]/i,
  /\brd\s+\/s/i,
  /\bformat\s+[a-z]:/i,
  /\bmkfs\b/i,
  /\bshutdown\b/i,
  /\breg\s+delete\b/i,
  /powershell\s+.*-enc/i,
  /\|\s*(bash|sh|pwsh|powershell|iex)\b/i,
  /\b(Invoke-Expression|iex)\b/i,
];

const SAFE_READ_TEST_CMD_RE = /^(node\s+(--no-warnings[^\s]*\s+)?--test|npm\s+test|git\s+(status|log|diff|branch|show)|gh\s+(repo|issue|pr|auth\s+status)|dir\b|ls\b|Get-ChildItem\b|python\s+--version|node\s+--version)/i;

export function validateTerminalCommand(command, { allowWrite = false, approved = false } = {}) {
  const cmd = String(command || '').trim();
  if (!cmd) throw new Error('Thiếu câu lệnh Terminal');
  if (cmd.length > 1000) throw new Error('Câu lệnh quá dài (tối đa 1000 ký tự)');
  for (const re of DANGEROUS_CMD_RE) {
    if (re.test(cmd)) {
      return { allowed: false, blocked: true, reason: `Lệnh bị chặn vì có rủi ro phá hủy hệ thống: ${cmd}` };
    }
  }
  if (!allowWrite && !approved && !SAFE_READ_TEST_CMD_RE.test(cmd)) {
    return {
      allowed: false,
      approvalRequired: true,
      reason: 'Lệnh ngoài danh sách chỉ đọc/kiểm thử cần được phê duyệt trước khi chạy',
    };
  }
  return { allowed: true };
}

// -----------------------------------------------------------------------------
// 1. Nhóm GitHub
// -----------------------------------------------------------------------------
registerTool({
  id: 'github.overview',
  name: 'Xem tổng quan Repo GitHub',
  category: 'GitHub',
  mode: 'read',
  description: 'Đọc thông tin repo, issue đang mở và pull request qua kết nối GitHub.',
  handler: async ({ repo } = {}) => INTEGRATIONS.githubRepoOverview(repo),
});

registerTool({
  id: 'github.branches',
  name: 'Liệt kê nhánh Git',
  category: 'GitHub',
  mode: 'read',
  description: 'Liệt kê các nhánh hiện có trong kho mã nguồn cục bộ hoặc từ xa.',
  handler: async ({ cwd } = {}) => {
    const dir = path.resolve(cwd || ROOT);
    const r = await WORKSPACE.git(dir, ['branch', '-a'], { allowFail: true });
    const branches = r.stdout.split('\n').map((s) => s.trim()).filter(Boolean);
    return { cwd: dir, branches };
  },
});

registerTool({
  id: 'github.create_issue',
  name: 'Đề xuất tạo GitHub Issue',
  category: 'GitHub',
  mode: 'approval',
  description: 'Tạo yêu cầu phê duyệt để mở Issue mới trên GitHub.',
  handler: async ({ repo, title, body } = {}) => INTEGRATIONS.githubCreateIssue({ repo, title, body }),
});

registerTool({
  id: 'github.create_pr',
  name: 'Đề xuất tạo Pull Request',
  category: 'GitHub',
  mode: 'approval',
  description: 'Tạo yêu cầu phê duyệt để mở Pull Request trên GitHub qua gh CLI.',
  handler: async ({ repo, title, body = '', base = 'main', head } = {}) => {
    if (!String(title || '').trim()) throw new Error('Cần tiêu đề Pull Request');
    const approvalId = ORCH.requestApproval(
      null,
      null,
      'connector',
      `Tạo Pull Request${repo ? ` trên ${repo}` : ''}: "${String(title).trim().slice(0, 80)}"`,
      { connector: 'github', action: 'createPr', args: { repo, title: String(title).trim(), body, base, head } }
    );
    return { approvalRequired: true, approvalId };
  },
});

// -----------------------------------------------------------------------------
// 2. Nhóm Terminal an toàn
// -----------------------------------------------------------------------------
registerTool({
  id: 'terminal.exec',
  name: 'Chạy lệnh Terminal an toàn',
  category: 'Terminal',
  mode: 'read',
  description: 'Thực thi lệnh kiểm tra/kiểm thử trong thư mục dự án với bộ lọc chống lệnh nguy hiểm.',
  handler: async ({ command, cwd, timeoutMs = 30000, allowWrite = false, approved = false } = {}) => {
    const check = validateTerminalCommand(command, { allowWrite, approved });
    if (!check.allowed) {
      if (check.blocked) return { blocked: true, reason: check.reason };
      const approvalId = ORCH.requestApproval(null, null, 'terminal', `Chạy lệnh Terminal: ${String(command).slice(0, 100)}`, { command, cwd });
      return { approvalRequired: true, approvalId, reason: check.reason };
    }
    const workDir = cwd ? safeResolve(ROOT, path.relative(ROOT, path.resolve(cwd)) || '.').target : ROOT;
    const boundedTimeout = Math.min(Math.max(Number(timeoutMs) || 30000, 1000), 120000);
    const r = await execFileAsync(process.platform === 'win32' ? 'powershell.exe' : 'sh', process.platform === 'win32' ? ['-NoProfile', '-Command', command] : ['-lc', command], {
      cwd: workDir,
      timeout: boundedTimeout,
      env: UTF8_ENV,
      maxBuffer: 1024 * 1024,
    }).catch((err) => ({
      stdout: err.stdout || '',
      stderr: err.stderr || err.message || '',
      exitCode: typeof err.code === 'number' ? err.code : 1,
    }));
    const exitCode = r.exitCode ?? 0;
    return {
      cwd: workDir,
      command,
      exitCode,
      passed: exitCode === 0,
      stdout: String(r.stdout || '').slice(0, 12000),
      stderr: String(r.stderr || '').slice(0, 4000),
    };
  },
});

// -----------------------------------------------------------------------------
// 3. Nhóm Quản lý tệp
// -----------------------------------------------------------------------------
registerTool({
  id: 'files.list',
  name: 'Liệt kê tệp trong dự án',
  category: 'Quản lý tệp',
  mode: 'read',
  description: 'Liệt kê danh sách tệp trong thư mục làm việc (bỏ qua node_modules, .git, data).',
  handler: async ({ dir = '.', baseDir = ROOT, limit = 100 } = {}) => {
    const { root, target } = safeResolve(baseDir, dir);
    const results = [];
    const walk = (cur) => {
      if (results.length >= limit) return;
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        if (results.length >= limit) break;
        if (['node_modules', '.git', 'data'].includes(entry.name)) continue;
        const full = path.join(cur, entry.name);
        const rel = path.relative(root, full).replace(/\\/g, '/');
        if (entry.isDirectory()) walk(full);
        else results.push(rel);
      }
    };
    walk(target);
    return { baseDir: root, count: results.length, files: results };
  },
});

registerTool({
  id: 'files.read',
  name: 'Đọc nội dung tệp',
  category: 'Quản lý tệp',
  mode: 'read',
  description: 'Đọc nội dung tệp văn bản theo khoảng dòng trong phạm vi thư mục cho phép.',
  handler: async ({ filePath, baseDir = ROOT, startLine = 1, endLine = 200 } = {}) => {
    if (!filePath) throw new Error('Thiếu đường dẫn tệp (filePath)');
    const { target, rel } = safeResolve(baseDir, filePath);
    if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) throw new Error(`Không tìm thấy tệp: ${rel}`);
    const lines = fs.readFileSync(target, 'utf8').split(/\r?\n/);
    const s = Math.max(1, Number(startLine) || 1);
    const e = Math.min(lines.length, Math.max(s, Number(endLine) || s + 199));
    return {
      path: rel.replace(/\\/g, '/'),
      totalLines: lines.length,
      startLine: s,
      endLine: e,
      content: lines.slice(s - 1, e).join('\n'),
    };
  },
});

registerTool({
  id: 'files.write',
  name: 'Tạo / Ghi tệp an toàn',
  category: 'Quản lý tệp',
  mode: 'write',
  description: 'Tạo mới hoặc ghi đè tệp trong phạm vi thư mục dự án (chặn vùng bảo mật).',
  handler: async ({ filePath, content = '', baseDir = ROOT } = {}) => {
    if (!filePath) throw new Error('Thiếu đường dẫn tệp (filePath)');
    const { target, rel } = safeResolve(baseDir, filePath);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, String(content), 'utf8');
    return { path: rel.replace(/\\/g, '/'), bytes: Buffer.byteLength(String(content), 'utf8') };
  },
});

registerTool({
  id: 'files.search',
  name: 'Tìm kiếm nội dung trong mã nguồn',
  category: 'Quản lý tệp',
  mode: 'read',
  description: 'Tìm kiếm chuỗi hoặc từ khóa trong các tệp văn bản của dự án.',
  handler: async ({ query, dir = '.', baseDir = ROOT, maxMatches = 30 } = {}) => {
    const q = String(query || '').trim();
    if (!q) throw new Error('Thiếu từ khóa tìm kiếm (query)');
    const { root, target } = safeResolve(baseDir, dir);
    const matches = [];
    const walk = (cur) => {
      if (matches.length >= maxMatches) return;
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        if (matches.length >= maxMatches) break;
        if (['node_modules', '.git', 'data'].includes(entry.name)) continue;
        const full = path.join(cur, entry.name);
        if (entry.isDirectory()) { walk(full); continue; }
        if (!/\.(js|mjs|cjs|json|md|html|css|gs|txt)$/i.test(entry.name)) continue;
        try {
          const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
          for (let i = 0; i < lines.length; i++) {
            if (lines[i].includes(q)) {
              matches.push({ file: path.relative(root, full).replace(/\\/g, '/'), line: i + 1, text: lines[i].trim().slice(0, 180) });
              if (matches.length >= maxMatches) break;
            }
          }
        } catch {}
      }
    };
    walk(target);
    return { query: q, count: matches.length, matches };
  },
});

// -----------------------------------------------------------------------------
// 4. Nhóm Google Sheets
// -----------------------------------------------------------------------------
registerTool({
  id: 'sheets.propose_write',
  name: 'Đề xuất ghi Google Sheets',
  category: 'Google Sheets',
  mode: 'approval',
  toggleKey: 'sheets_write',
  description: 'Tạo phiếu phê duyệt ghi/nối dòng vào Google Sheets qua Composio.',
  handler: async ({ action = 'append', spreadsheetId, range, values, summary = '' } = {}) =>
    INTEGRATIONS.sheetsProposeWrite({ action, spreadsheetId, range, values, summary }),
});

registerTool({
  id: 'sheets.read',
  name: 'Đọc dữ liệu Google Sheets',
  category: 'Google Sheets',
  mode: 'read',
  description: 'Đọc dữ liệu từ bảng tính Google Sheets qua kết nối Composio.',
  handler: async ({ spreadsheetId, ranges } = {}) => {
    if (!spreadsheetId) throw new Error('Thiếu spreadsheetId');
    return INTEGRATIONS.composioExecuteNow('GOOGLESHEETS_BATCH_GET', {
      spreadsheet_id: spreadsheetId,
      ranges: Array.isArray(ranges) ? ranges : [String(ranges || 'A1:Z50')],
    });
  },
});

// -----------------------------------------------------------------------------
// 5. Nhóm Google Apps Script
// -----------------------------------------------------------------------------
export function validateAppsScript(code = '') {
  const src = String(code || '');
  if (!src.trim()) throw new Error('Mã Google Apps Script trống');

  const pairs = { '{': '}', '(': ')', '[': ']' };
  const closeToOpen = { '}': '{', ')': '(', ']': '[' };
  const stack = [];
  let inSingle = false, inDouble = false, inBacktick = false, inLineComment = false, inBlockComment = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i], next = src[i + 1], prev = src[i - 1];
    if (inLineComment) { if (c === '\n') inLineComment = false; continue; }
    if (inBlockComment) { if (prev === '*' && c === '/') inBlockComment = false; continue; }
    if (!inSingle && !inDouble && !inBacktick) {
      if (c === '/' && next === '/') { inLineComment = true; i++; continue; }
      if (c === '/' && next === '*') { inBlockComment = true; i++; continue; }
    }
    if (c === "'" && !inDouble && !inBacktick && prev !== '\\') { inSingle = !inSingle; continue; }
    if (c === '"' && !inSingle && !inBacktick && prev !== '\\') { inDouble = !inDouble; continue; }
    if (c === '`' && !inSingle && !inDouble && prev !== '\\') { inBacktick = !inBacktick; continue; }
    if (inSingle || inDouble || inBacktick) continue;
    if (pairs[c]) stack.push(c);
    else if (closeToOpen[c]) {
      const top = stack.pop();
      if (top !== closeToOpen[c]) {
        return { valid: false, errors: [`Dấu ngoặc không khớp "${c}" tại ký tự ${i + 1}`], warnings: [], entryPoints: [], services: [] };
      }
    }
  }
  const errors = [];
  if (stack.length) errors.push(`Còn ${stack.length} dấu ngoặc chưa đóng (${stack.join(' ')})`);
  if (inSingle || inDouble || inBacktick) errors.push('Chuỗi ký tự chưa được đóng dấu nháy');

  const warnings = [];
  if (/\beval\s*\(/.test(src)) warnings.push('Tránh dùng eval() vì rủi ro bảo mật');
  if (/(AIza[0-9A-Za-z_-]{20,}|sk-[A-Za-z0-9]{20,}|ghp_[A-Za-z0-9]{20,})/.test(src)) {
    warnings.push('Phát hiện khóa bí mật/token viết cứng trong mã — hãy dùng PropertiesService.getScriptProperties()');
  }

  const entryPoints = ['onOpen', 'onEdit', 'doGet', 'doPost'].filter((fn) =>
    new RegExp(`\\bfunction\\s+${fn}\\s*\\(`).test(src)
  );
  const services = ['SpreadsheetApp', 'DriveApp', 'GmailApp', 'UrlFetchApp', 'PropertiesService', 'ScriptApp', 'HtmlService', 'Logger']
    .filter((svc) => src.includes(svc));

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    entryPoints,
    services,
    lines: src.split(/\r?\n/).length,
  };
}

export function buildAppsScriptTemplate({ kind = 'sheets_sync', title = 'AI Hub Automation', sheetName = 'BaoCao' } = {}) {
  const safeSheet = String(sheetName || 'BaoCao').replace(/'/g, "\\'");
  const templates = {
    sheets_sync: `/**\n * ${title} — Đồng bộ & kiểm tra dữ liệu Google Sheets\n */\nfunction onOpen() {\n  SpreadsheetApp.getUi()\n    .createMenu('AI Hub')\n    .addItem('Tổng hợp dữ liệu', 'tongHopDuLieu')\n    .addToUi();\n}\n\nfunction tongHopDuLieu() {\n  const ss = SpreadsheetApp.getActiveSpreadsheet();\n  const sheet = ss.getSheetByName('${safeSheet}') || ss.getActiveSheet();\n  const rows = sheet.getDataRange().getValues();\n  Logger.log('Đã đọc ' + rows.length + ' dòng từ ' + sheet.getName());\n  return rows.length;\n}\n`,
    webhook_receiver: `/**\n * ${title} — Nhận webhook từ AI Hub vào Google Sheets\n */\nfunction doPost(e) {\n  const payload = JSON.parse((e && e.postData && e.postData.contents) || '{}');\n  const ss = SpreadsheetApp.getActiveSpreadsheet();\n  const sheet = ss.getSheetByName('${safeSheet}') || ss.getSheets()[0];\n  sheet.appendRow([new Date(), payload.source || 'ai-hub', JSON.stringify(payload)]);\n  return ContentService.createTextOutput(JSON.stringify({ ok: true }))\n    .setMimeType(ContentService.MimeType.JSON);\n}\n`,
    daily_report: `/**\n * ${title} — Gửi báo cáo tổng hợp hàng ngày\n */\nfunction guiBaoCaoNgay() {\n  const props = PropertiesService.getScriptProperties();\n  const email = props.getProperty('REPORT_EMAIL');\n  if (!email) throw new Error('Chưa cấu hình REPORT_EMAIL trong Script Properties');\n  const ss = SpreadsheetApp.getActiveSpreadsheet();\n  const sheet = ss.getSheetByName('${safeSheet}') || ss.getSheets()[0];\n  const count = Math.max(0, sheet.getLastRow() - 1);\n  GmailApp.sendEmail(email, '[AI Hub] Báo cáo ' + sheet.getName(), 'Tổng số bản ghi hiện tại: ' + count);\n}\n`,
  };
  const code = templates[kind] || templates.sheets_sync;
  const manifest = JSON.stringify({
    timeZone: 'Asia/Ho_Chi_Minh',
    dependencies: {},
    exceptionLogging: 'STACKDRIVER',
    runtimeVersion: 'V8',
  }, null, 2);
  return { kind, code, manifest };
}

registerTool({
  id: 'apps_script.validate',
  name: 'Kiểm tra mã Google Apps Script',
  category: 'Google Apps Script',
  mode: 'read',
  description: 'Phân tích cú pháp ngoặc, dịch vụ Google sử dụng và cảnh báo bảo mật cho mã .gs.',
  handler: async ({ code } = {}) => validateAppsScript(code),
});

registerTool({
  id: 'apps_script.scaffold',
  name: 'Tạo mẫu dự án Google Apps Script',
  category: 'Google Apps Script',
  mode: 'write',
  description: 'Sinh mã Code.gs + appsscript.json chuẩn V8 (hỗ trợ lưu thẳng vào thư mục dự án).',
  handler: async ({ kind = 'sheets_sync', title = 'AI Hub Automation', sheetName = 'BaoCao', outputDir, baseDir = ROOT } = {}) => {
    const tpl = buildAppsScriptTemplate({ kind, title, sheetName });
    const validation = validateAppsScript(tpl.code);
    let written = [];
    if (outputDir) {
      const { target, rel } = safeResolve(baseDir, outputDir);
      fs.mkdirSync(target, { recursive: true });
      fs.writeFileSync(path.join(target, 'Code.gs'), tpl.code, 'utf8');
      fs.writeFileSync(path.join(target, 'appsscript.json'), tpl.manifest, 'utf8');
      written = [`${rel}/Code.gs`, `${rel}/appsscript.json`].map((p) => p.replace(/\\/g, '/'));
    }
    return { ...tpl, validation, written };
  },
});

// -----------------------------------------------------------------------------
// 6. Nhóm Kiểm thử tự động
// -----------------------------------------------------------------------------
export function parseNodeTestSummary(output = '') {
  const num = (re) => {
    const m = re.exec(output);
    return m ? Number(m[1]) : null;
  };
  return {
    tests: num(/tests\s+(\d+)/i),
    pass: num(/pass\s+(\d+)/i),
    fail: num(/fail\s+(\d+)/i),
    durationMs: num(/duration_ms\s+([\d.]+)/i),
  };
}

registerTool({
  id: 'tests.run',
  name: 'Chạy bộ kiểm thử tự động',
  category: 'Kiểm thử tự động',
  mode: 'read',
  description: 'Chạy unit/integration test thực tế và trả về kết quả pass/fail xác thực.',
  handler: async ({ cwd, command = 'node --no-warnings=ExperimentalWarning --test test/*.test.js', timeoutMs = 60000 } = {}) => {
    const workDir = cwd ? safeResolve(ROOT, path.relative(ROOT, path.resolve(cwd)) || '.').target : ROOT;
    const check = validateTerminalCommand(command, { allowWrite: false });
    if (!check.allowed) throw new Error(check.reason || 'Lệnh kiểm thử không hợp lệ');
    const res = await WORKSPACE.runTests(workDir, command, Math.min(Number(timeoutMs) || 60000, 120000));
    const summary = parseNodeTestSummary(res.output);
    return { ...res, summary };
  },
});
