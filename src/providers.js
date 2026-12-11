// Provider Adapter: kết nối thật tới từng AI qua phương thức chính thức.
//  - CLI (Local Bridge): Claude Code, Codex (ChatGPT), Gemini CLI — đăng nhập bằng tài khoản gói thuê bao, không cần API key.
//  - API (tùy chọn): Anthropic, OpenAI, Gemini — dùng API key người dùng nhập, có tính chi phí.
//  - Manual (bán tự động): ví dụ Antigravity — Hub tạo phiếu bàn giao, người dùng thực hiện trong công cụ rồi dán kết quả.
// Không bao giờ giả lập phản hồi khi không có kết nối thật.
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Anthropic from '@anthropic-ai/sdk';
import { readSecrets, DATA_DIR, WORKSPACES_DIR, WORKTREES_DIR } from './config.js';

// Windows: tiến trình Hub có thể kế thừa PATH cũ (mở từ ứng dụng đã chạy trước khi cài Python/CLI).
// Bổ sung các mục PATH hiện hành của User + Machine trong registry để CLI con thấy python, npm...
function readRegistryPath(key) {
  try {
    const out = execFileSync('reg', ['query', key, '/v', 'Path'], { encoding: 'utf8', windowsHide: true, timeout: 5000 });
    const m = /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*)$/im.exec(out);
    if (!m) return [];
    return m[1].split(';').map((p) => p.trim().replace(/%([^%]+)%/g, (s, v) => process.env[v] ?? s)).filter(Boolean);
  } catch { return []; }
}
if (process.platform === 'win32') {
  const cur = process.env.Path || process.env.PATH || '';
  const norm = (p) => p.toLowerCase().replace(/[\\/]+$/, '');
  const have = new Set(cur.split(';').filter(Boolean).map(norm));
  const extra = [
    ...readRegistryPath('HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'),
    ...readRegistryPath('HKCU\\Environment'),
    ...(process.env.APPDATA ? [path.join(process.env.APPDATA, 'npm')] : []),
  ].filter((p) => { const k = norm(p); if (have.has(k)) return false; have.add(k); return true; });
  if (extra.length) process.env.Path = [cur, ...extra].filter(Boolean).join(';');
}

const IS_WIN = process.platform === 'win32';
const q = (a) => (IS_WIN && /[\s"&|<>^()%!,]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a);

// Ngăn CLI dùng API key (để không tự phát sinh chi phí API) — CLI chạy bằng tài khoản đăng nhập.
function cliEnv(agent) {
  const env = { ...process.env };
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'OPENAI_API_KEY', 'CODEX_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_API_KEY', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME']) delete env[k];
  delete env.FORCE_COLOR;
  env.NO_COLOR = '1';
  env.PYTHONUTF8 = '1';
  env.PYTHONIOENCODING = 'utf-8';
  if (!env.LANG) env.LANG = 'C.UTF-8';
  if (!env.LC_ALL) env.LC_ALL = 'C.UTF-8';
  const dir = profileDir(agent);
  if (dir) {
    fs.mkdirSync(dir, { recursive: true });
    env[PROFILE_ENV[agent.provider]] = dir;
    if (agent.provider === 'codex-cli') seedCodexProfileConfig(dir);
  }
  return env;
}

// Hồ sơ Codex mới không có config.toml → thiếu chế độ sandbox Windows của tài khoản mặc định, Codex chặn mọi lệnh shell.
// Chép đúng cài đặt [windows] sandbox từ ~/.codex/config.toml (không chép gì khác).
function seedCodexProfileConfig(dir) {
  const file = path.join(dir, 'config.toml');
  if (fs.existsSync(file)) return;
  let mode = 'elevated';
  try {
    const m = /^\[windows\][^[]*?^\s*sandbox\s*=\s*"([^"]+)"/m.exec(fs.readFileSync(path.join(os.homedir(), '.codex', 'config.toml'), 'utf8'));
    if (m) mode = m[1];
  } catch {}
  fs.writeFileSync(file, `[windows]\nsandbox = "${mode}"\n`);
}

// ---------- Nhiều tài khoản cho cùng một CLI ----------
// AI có config.profile = true dùng thư mục cấu hình CLI riêng (data/profiles/<id>), nên đăng nhập tài khoản khác
// mà không đụng tới tài khoản mặc định trong thư mục người dùng. Token nằm trong data/ (không commit).
export const PROFILES_DIR = path.join(DATA_DIR, 'profiles');
const PROFILE_ENV = { 'claude-cli': 'CLAUDE_CONFIG_DIR', 'codex-cli': 'CODEX_HOME' };
export const supportsProfiles = (provider) => !!PROFILE_ENV[provider];
export function profileDir(agent) {
  if (!agent?.config?.profile || !PROFILE_ENV[agent.provider]) return null;
  return path.join(PROFILES_DIR, String(agent.id).replace(/[^\w-]/g, ''));
}

// Đăng nhập cho một hồ sơ: chạy lệnh đăng nhập chính thức của CLI; CLI tự mở trình duyệt, Hub chỉ hiện đường link.
const LOGIN_CMD = { 'claude-cli': ['claude', ['auth', 'login', '--claudeai']], 'codex-cli': ['codex', ['login']] };
const LOGINS = new Map();
export function loginStatus(agentId) { const l = LOGINS.get(agentId); return l ? { status: l.status, url: l.url, output: l.output.slice(-1500), startedAt: l.startedAt } : { status: 'idle' }; }
export function startLogin(agent, onDone) {
  const spec = LOGIN_CMD[agent.provider];
  if (!spec) throw new Error('Loại AI này không hỗ trợ đăng nhập từ Hub');
  const prev = LOGINS.get(agent.id);
  if (prev?.status === 'running') return loginStatus(agent.id);
  const l = { status: 'running', url: '', output: '', startedAt: Date.now(), child: null };
  LOGINS.set(agent.id, l);
  const child = spawn([spec[0], ...spec[1]].join(' '), [], { env: cliEnv(agent), shell: true, windowsHide: true, cwd: os.homedir() });
  l.child = child;
  const onData = (d) => {
    l.output += d.toString('utf8');
    const m = /https:\/\/[^\s"'<>]+/.exec(l.output.replace(/\x1b\[[0-9;]*m/g, ''));
    if (m && !l.url) l.url = m[0];
  };
  child.stdout.on('data', onData); child.stderr.on('data', onData);
  const timer = setTimeout(() => { if (l.status === 'running') { l.status = 'failed'; l.output += '\n[Hết 10 phút chờ đăng nhập]'; spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }); } }, 10 * 60000);
  child.on('close', (code) => {
    clearTimeout(timer);
    if (l.status === 'running') l.status = code === 0 ? 'done' : 'failed';
    Promise.resolve().then(() => onDone?.(l.status)).catch(() => {});
  });
  child.stdin.on('error', () => {});
  return loginStatus(agent.id);
}
// Một số luồng đăng nhập hiện mã trên trang web và yêu cầu dán vào CLI.
export function sendLoginCode(agentId, code) {
  const l = LOGINS.get(agentId);
  if (l?.status !== 'running' || !l.child) throw new Error('Không có phiên đăng nhập đang chờ');
  const c = String(code || '').trim();
  if (!c || c.length > 2000 || /[\r\n]/.test(c)) throw new Error('Mã không hợp lệ');
  l.child.stdin.write(`${c}\n`);
  return loginStatus(agentId);
}
export function cancelLogin(agentId) {
  const l = LOGINS.get(agentId);
  if (l?.status === 'running' && l.child) { l.status = 'cancelled'; spawn('taskkill', ['/pid', String(l.child.pid), '/T', '/F'], { windowsHide: true }); }
  return loginStatus(agentId);
}

// Gemini CLI tự hạ quyền về "default" (không sửa tệp) trong thư mục chưa được tin cậy.
// Chỉ đánh dấu tin cậy đúng 2 thư mục sandbox của Hub (workspaces, worktrees) — không đụng thư mục khác.
function trustHubFoldersForGemini() {
  const file = path.join(os.homedir(), '.gemini', 'trustedFolders.json');
  let cfg = {};
  try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch {}
  let changed = false;
  for (const dir of [WORKSPACES_DIR, WORKTREES_DIR]) if (cfg[dir] !== 'TRUST_FOLDER') { cfg[dir] = 'TRUST_FOLDER'; changed = true; }
  if (changed) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg, null, 2)); }
}

export function spawnCapture(cmd, args, { cwd, stdin, timeoutMs = 600000, env, shell = false } = {}) {
  return new Promise((resolve) => {
    const started = Date.now();
    let child;
    const useShell = IS_WIN || shell;
    try {
      child = spawn(useShell ? [cmd, ...args.map(q)].join(' ') : cmd, useShell ? [] : args, {
        cwd, env: env || process.env, shell: useShell, windowsHide: true,
      });
    } catch (e) {
      return resolve({ code: -1, stdout: '', stderr: String(e.message), timedOut: false, ms: 0 });
    }
    let stdout = '', stderr = '', timedOut = false;
    const cap = (s, d) => (s.length > 4_000_000 ? s : s + d);
    child.stdout.on('data', (d) => { stdout = cap(stdout, d.toString('utf8')); });
    child.stderr.on('data', (d) => { stderr = cap(stderr, d.toString('utf8')); });
    const timer = setTimeout(() => {
      timedOut = true;
      if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      else child.kill('SIGKILL');
    }, timeoutMs);
    child.on('error', (e) => { stderr += e.message; });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({ code: timedOut ? -2 : code, stdout, stderr, timedOut, ms: Date.now() - started });
    });
    if (stdin != null) child.stdin.end(stdin, 'utf8'); else child.stdin.end();
  });
}

function classify(text) {
  if (/usage limit|rate.?limit|quota|exhausted|429|too many requests|limit reached|hit your .*limit|\b\d+-hour limit\b|weekly limit|daily limit|resets\s+\d|overloaded/i.test(text)) return 'quota';
  if (/not logged in|login|log in|unauthori[sz]ed|401|authenticat|credential|api key/i.test(text)) return 'auth';
  return 'other';
}

function failure(res, label) {
  if (res.timedOut) return { ok: false, error: `${label}: quá thời gian cho phép`, errorKind: 'timeout' };
  const msg = (res.stderr || res.stdout || `exit ${res.code}`).trim().slice(-1500);
  return { ok: false, error: `${label}: ${msg}`, errorKind: classify(msg) };
}

async function detectCli(cmd) {
  const r = await spawnCapture(cmd, ['--version'], { timeoutMs: 30000, env: cliEnv() });
  if (r.code === 0) return { status: 'installed', reason: `Đã cài ${r.stdout.trim().split('\n')[0]} — bấm "Kiểm tra kết nối" để xác minh đăng nhập` };
  return { status: 'not_installed', reason: `Chưa cài hoặc không chạy được "${cmd}"` };
}

// ---------- Tài khoản đang đăng nhập của từng CLI ----------
// Chỉ đọc thông tin nhận dạng (email, gói) từ tệp cấu hình của chính CLI; KHÔNG BAO GIỜ đọc ra/gửi đi token.
// CLI ghi đè tệp cấu hình liên tục; nếu đọc trúng lúc tệp đang ghi dở (JSON hỏng) thì dùng lại lần đọc tốt gần nhất.
const LAST_GOOD = new Map();
const readJsonAt = (file) => {
  try { const j = JSON.parse(fs.readFileSync(file, 'utf8')); LAST_GOOD.set(file, j); return j; }
  catch (e) { return e.code === 'ENOENT' ? (LAST_GOOD.delete(file), null) : LAST_GOOD.get(file) ?? null; }
};
const readJson = (...p) => readJsonAt(path.join(os.homedir(), ...p));
// Chỉ kiểm tra có mục token hay không, không đọc giá trị token.
const hasClaudeToken = (configDir) => !!readJsonAt(path.join(configDir, '.credentials.json'))?.claudeAiOauth;
const ACCOUNTS = {
  claude(agent) {
    const dir = profileDir(agent);
    const a = (dir ? readJsonAt(path.join(dir, '.claude.json')) : readJson('.claude.json'))?.oauthAccount;
    if (dir && a?.emailAddress && !hasClaudeToken(dir)) return { loggedIn: false, profile: true, note: 'Hồ sơ riêng chưa đăng nhập (chưa có phiên đăng nhập) — bấm "Đăng nhập tài khoản này"' };
    if (!a?.emailAddress) return { loggedIn: false, profile: !!dir, note: dir ? 'Hồ sơ riêng chưa đăng nhập — bấm "Đăng nhập tài khoản này"' : 'Chưa thấy tài khoản Claude đăng nhập (chạy "claude.cmd" rồi gõ /login)' };
    return { loggedIn: true, email: a.emailAddress, name: a.displayName || a.fullName || '', plan: [a.organizationType, a.seatTier, a.billingType].filter(Boolean).join(' · '), org: a.organizationName || '' };
  },
  codex(agent) {
    const dir = profileDir(agent);
    const j = dir ? readJsonAt(path.join(dir, 'auth.json')) : readJson('.codex', 'auth.json');
    if (!j) return { loggedIn: false, profile: !!dir, note: dir ? 'Hồ sơ riêng chưa đăng nhập — bấm "Đăng nhập tài khoản này"' : 'Chưa đăng nhập ChatGPT (chạy "codex.cmd login")' };
    if (j.OPENAI_API_KEY && !j.tokens) return { loggedIn: true, apiKey: true, note: 'Codex đang dùng API key (có tính phí) — nên đăng nhập bằng tài khoản ChatGPT' };
    let c = {};
    try { c = JSON.parse(Buffer.from(j.tokens.id_token.split('.')[1], 'base64url').toString('utf8')); } catch {}
    const plan = c['https://api.openai.com/auth']?.chatgpt_plan_type;
    return { loggedIn: !!j.tokens, email: c.email || '', plan: plan ? `ChatGPT ${plan[0].toUpperCase()}${plan.slice(1)}` : '' };
  },
  gemini() {
    const g = readJson('.gemini', 'google_accounts.json');
    const creds = fs.existsSync(path.join(os.homedir(), '.gemini', 'oauth_creds.json'));
    if (!g?.active && !creds) return { loggedIn: false, note: 'Chưa đăng nhập Google (chạy "gemini.cmd" và chọn Login with Google)' };
    return { loggedIn: true, email: g?.active || '', plan: 'Google' };
  },
};

// ---------- CLI adapters ----------
const CLAUDE_TEST_CMDS = [
  'python --version', 'python -m unittest', 'python -m pytest', 'python -m py_compile',
  'py -m unittest', 'py -m pytest', 'py -m py_compile', 'node --test', 'npm test',
].flatMap((c) => [`Bash(${c}:*)`, `PowerShell(${c}:*)`]); // Claude Code trên Windows dùng công cụ PowerShell
const claudeCli = {
  kind: 'cli', label: 'Claude Code CLI (tài khoản Claude)',
  detect: () => detectCli('claude'),
  account: ACCOUNTS.claude,
  async run(agent, { prompt, cwd, mode, timeoutMs, fast = false }) {
    const args = ['-p', '--output-format', 'json'];
    // Chế độ ghi: cho phép thêm đúng các lệnh tự kiểm tra (chạy test/biên dịch thử), không mở Bash tùy ý.
    if (mode === 'write') {
      args.push('--permission-mode', 'acceptEdits', '--allowedTools', ['Read', 'Glob', 'Grep', 'Edit', 'Write', ...CLAUDE_TEST_CMDS].join(','));
    } else {
      // Bỏ nạp MCP servers & slash commands ngoài khi Chat hỏi đáp để tăng tốc và giảm mạnh token đầu vào.
      args.push('--permission-mode', 'dontAsk', '--strict-mcp-config', '--disable-slash-commands');
      if (fast) args.push('--tools', '', '--effort', 'low');
      else args.push('--allowedTools', 'Read,Glob,Grep');
    }
    if (agent.model) args.push('--model', agent.model);
    const res = await spawnCapture('claude', args, { cwd, stdin: prompt, timeoutMs, env: cliEnv(agent) });
    let parsed = null;
    try { parsed = JSON.parse(res.stdout.trim().split('\n').filter(Boolean).pop()); } catch {}
    if (!parsed) return failure(res, 'Claude CLI');
    if (parsed.is_error) {
      const m = String(parsed.result || parsed.subtype);
      const hint = /not logged in/i.test(m) ? 'Chưa đăng nhập — chạy "claude" trong terminal rồi gõ /login. ' : '';
      return { ok: false, error: `Claude CLI: ${hint}${m}`, errorKind: classify(m) };
    }
    return {
      ok: true, text: String(parsed.result ?? ''),
      usage: { input: parsed.usage?.input_tokens ?? null, output: parsed.usage?.output_tokens ?? null },
      // Gói thuê bao: không phát sinh chi phí API; con số "tương đương" chỉ để tham khảo.
      costUsd: 0, note: parsed.total_cost_usd ? `tương đương API ~$${parsed.total_cost_usd.toFixed(3)} (gói thuê bao, không tính phí)` : undefined,
    };
  },
};

const codexCli = {
  kind: 'cli', label: 'Codex CLI (tài khoản ChatGPT)',
  detect: () => detectCli('codex'),
  account: ACCOUNTS.codex,
  async run(agent, { prompt, cwd, mode, timeoutMs }) {
    const out = path.join(os.tmpdir(), `aihub-codex-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.txt`);
    const args = ['exec', '--skip-git-repo-check', '--color', 'never', '-s', mode === 'write' ? 'workspace-write' : 'read-only', '-o', out];
    if (IS_WIN) args.unshift('-c', 'features.prefer_mxc=true');
    if (agent.model) args.push('-m', agent.model);
    args.push('-');
    const res = await spawnCapture('codex', args, { cwd, stdin: prompt, timeoutMs, env: cliEnv(agent) });
    let text = '';
    try { text = fs.readFileSync(out, 'utf8'); fs.unlinkSync(out); } catch {}
    if (/Failed to create unified exec process: app runtime provisioning service is unavailable/i.test(res.stderr + res.stdout))
      return { ok: false, error: 'Codex CLI đã phản hồi nhưng dịch vụ sandbox Windows không khởi tạo được lệnh. Hãy kiểm tra kết nối trong Đội AI trước khi chạy lại nhiệm vụ.', errorKind: 'other' };
    if (res.code !== 0 || !text.trim()) return failure(res, 'Codex CLI');
    const m = /tokens used[:\s]+([\d,]+)/i.exec(res.stderr + res.stdout);
    return { ok: true, text, usage: { input: null, output: m ? Number(m[1].replace(/,/g, '')) : null }, costUsd: 0 };
  },
};

const geminiCli = {
  kind: 'cli', label: 'Gemini CLI (tài khoản Google)',
  detect: () => detectCli('gemini'),
  account: ACCOUNTS.gemini,
  async run(agent, { prompt, cwd, mode, timeoutMs }) {
    const args = ['-p', 'Follow the instructions given on stdin.', '-o', 'json', '--approval-mode', mode === 'write' ? 'auto_edit' : 'plan'];
    if (agent.model) args.push('-m', agent.model);
    try { trustHubFoldersForGemini(); } catch {}
    // Hub chỉ chạy Gemini trong thư mục của chính nó (data/...), nên đánh dấu tin cậy cho phiên chạy này.
    const res = await spawnCapture('gemini', args, { cwd, stdin: prompt, timeoutMs, env: { ...cliEnv(), GEMINI_CLI_TRUST_WORKSPACE: 'true' } });
    const parseFrom = (s) => { const i = s.indexOf('{\n') >= 0 ? s.indexOf('{\n') : s.indexOf('{'); if (i < 0) return null; try { return JSON.parse(s.slice(i)); } catch { return null; } };
    const parsed = parseFrom(res.stdout) || parseFrom(res.stderr);
    if (res.code !== 0 || !parsed || parsed.error) {
      if (parsed?.error) {
        const m = String(parsed.error.message || JSON.stringify(parsed.error));
        const authHint = /auth method|GEMINI_API_KEY/i.test(m) ? 'Chưa đăng nhập — chạy "gemini" trong terminal và chọn Login with Google. ' : '';
        return { ok: false, error: `Gemini CLI: ${authHint}${m}`, errorKind: authHint ? 'auth' : classify(m) };
      }
      const all = `${res.stderr}\n${res.stdout}`;
      if (/no longer supported for Gemini Code Assist for individuals/i.test(all))
        return { ok: false, error: 'Gemini CLI: Google đã ngừng cho tài khoản cá nhân đăng nhập Google dùng Gemini CLI (Google yêu cầu chuyển sang Antigravity). Dùng Gemini qua API key (Cài đặt → GEMINI_API_KEY) hoặc dùng Antigravity bán tự động.', errorKind: 'auth' };
      if (/Authentication cancelled/i.test(all))
        return { ok: false, error: 'Gemini CLI: chưa có phiên đăng nhập Google hợp lệ.', errorKind: 'auth' };
      return failure(res, 'Gemini CLI');
    }
    let input = 0, output = 0;
    for (const m of Object.values(parsed.stats?.models || {})) { input += m.tokens?.prompt || 0; output += m.tokens?.candidates || 0; }
    return { ok: true, text: String(parsed.response ?? ''), usage: { input, output }, costUsd: 0 };
  },
};

// ---------- API adapters (tùy chọn, có chi phí) ----------
function apiCost(agent, input, output) {
  const c = agent.config || {};
  if (c.priceIn == null || c.priceOut == null) return null; // chưa đặt giá -> không ước tính được
  return ((input || 0) * c.priceIn + (output || 0) * c.priceOut) / 1e6;
}

const SYSTEM_API = 'You are a member of an autonomous AI software team. You cannot run tools; answer exactly in the requested output format.';

const anthropicApi = {
  kind: 'api', label: 'Anthropic API (API key)', secret: 'ANTHROPIC_API_KEY',
  detect: () => (readSecrets().ANTHROPIC_API_KEY ? { status: 'installed', reason: 'Đã có API key' } : { status: 'missing_key', reason: 'Chưa nhập ANTHROPIC_API_KEY trong Cài đặt' }),
  async run(agent, { prompt, timeoutMs }) {
    const key = readSecrets().ANTHROPIC_API_KEY;
    if (!key) return { ok: false, error: 'Chưa có ANTHROPIC_API_KEY', errorKind: 'auth' };
    const client = new Anthropic({ apiKey: key, timeout: timeoutMs, maxRetries: 2 });
    try {
      const stream = client.beta.messages.stream({
        model: agent.model || 'claude-opus-5-5',
        max_tokens: 64000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: agent.config?.effort || 'high' },
        system: SYSTEM_API,
        messages: [{ role: 'user', content: prompt }],
      });
      const msg = await stream.finalMessage();
      if (msg.stop_reason === 'refusal') return { ok: false, error: `Anthropic API từ chối: ${msg.stop_details?.category || ''}`, errorKind: 'other' };
      const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n');
      const u = msg.usage || {};
      const input = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      return { ok: true, text, usage: { input, output: u.output_tokens }, costUsd: apiCost(agent, input, u.output_tokens) };
    } catch (e) {
      if (e instanceof Anthropic.AuthenticationError) return { ok: false, error: 'Anthropic API: API key không hợp lệ', errorKind: 'auth' };
      if (e instanceof Anthropic.RateLimitError) return { ok: false, error: 'Anthropic API: vượt hạn mức', errorKind: 'quota' };
      if (e instanceof Anthropic.APIError) return { ok: false, error: `Anthropic API ${e.status}: ${e.message}`, errorKind: 'other' };
      return { ok: false, error: `Anthropic API: ${e.message}`, errorKind: 'other' };
    }
  },
};

const API_RATE_HEADERS = new Map();
export const getApiRateHeaders = (agentId) => API_RATE_HEADERS.get(agentId) || null;
function saveRateHeaders(agentId, headers) {
  if (!agentId || !headers) return;
  const out = {};
  let found = false;
  for (const k of [
    'x-ratelimit-remaining-requests', 'x-ratelimit-limit-requests', 'x-ratelimit-reset-requests',
    'x-ratelimit-remaining-tokens', 'x-ratelimit-limit-tokens', 'x-ratelimit-reset-tokens',
    'anthropic-ratelimit-requests-remaining', 'anthropic-ratelimit-requests-limit', 'anthropic-ratelimit-requests-reset',
    'anthropic-ratelimit-tokens-remaining', 'anthropic-ratelimit-tokens-limit', 'anthropic-ratelimit-tokens-reset',
  ]) {
    const v = typeof headers.get === 'function' ? headers.get(k) : headers[k];
    if (v != null && String(v).trim() !== '') { out[k] = String(v).trim(); found = true; }
  }
  if (found) API_RATE_HEADERS.set(agentId, { headers: out, observedAt: Date.now() });
}

async function httpJson(url, headers, body, timeoutMs, agentId = null) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body), signal: ctrl.signal });
    if (agentId) saveRateHeaders(agentId, r.headers);
    const data = await r.json().catch(() => ({}));
    return { status: r.status, data };
  } finally { clearTimeout(t); }
}
const httpKind = (s) => (s === 401 || s === 403 ? 'auth' : s === 429 ? 'quota' : 'other');

const openaiApi = {
  kind: 'api', label: 'OpenAI API (API key)', secret: 'OPENAI_API_KEY',
  detect: () => (readSecrets().OPENAI_API_KEY ? { status: 'installed', reason: 'Đã có API key' } : { status: 'missing_key', reason: 'Chưa nhập OPENAI_API_KEY trong Cài đặt' }),
  async run(agent, { prompt, timeoutMs }) {
    const key = readSecrets().OPENAI_API_KEY;
    if (!key) return { ok: false, error: 'Chưa có OPENAI_API_KEY', errorKind: 'auth' };
    if (!agent.model) return { ok: false, error: 'Chưa đặt tên model cho OpenAI API', errorKind: 'other' };
    try {
      const { status, data } = await httpJson('https://api.openai.com/v1/responses', { authorization: `Bearer ${key}` },
        { model: agent.model, instructions: SYSTEM_API, input: prompt }, timeoutMs, agent.id);
      if (status >= 400) return { ok: false, error: `OpenAI API ${status}: ${data.error?.message || ''}`, errorKind: httpKind(status) };
      const text = (data.output || []).filter((o) => o.type === 'message').flatMap((o) => o.content || [])
        .filter((c) => c.type === 'output_text').map((c) => c.text).join('\n');
      const u = data.usage || {};
      return { ok: true, text, usage: { input: u.input_tokens, output: u.output_tokens }, costUsd: apiCost(agent, u.input_tokens, u.output_tokens) };
    } catch (e) { return { ok: false, error: `OpenAI API: ${e.message}`, errorKind: e.name === 'AbortError' ? 'timeout' : 'other' }; }
  },
};

const geminiApi = {
  kind: 'api', label: 'Gemini API (API key)', secret: 'GEMINI_API_KEY',
  detect: () => (readSecrets().GEMINI_API_KEY ? { status: 'installed', reason: 'Đã có API key' } : { status: 'missing_key', reason: 'Chưa nhập GEMINI_API_KEY trong Cài đặt' }),
  async run(agent, { prompt, timeoutMs }) {
    const key = readSecrets().GEMINI_API_KEY;
    if (!key) return { ok: false, error: 'Chưa có GEMINI_API_KEY', errorKind: 'auth' };
    if (!agent.model) return { ok: false, error: 'Chưa đặt tên model cho Gemini API', errorKind: 'other' };
    try {
      const { status, data } = await httpJson(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(agent.model)}:generateContent`,
        { 'x-goog-api-key': key },
        { systemInstruction: { parts: [{ text: SYSTEM_API }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }] }, timeoutMs, agent.id);
      if (status >= 400) return { ok: false, error: `Gemini API ${status}: ${data.error?.message || ''}`, errorKind: httpKind(status) };
      const text = (data.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
      const u = data.usageMetadata || {};
      return { ok: true, text, usage: { input: u.promptTokenCount, output: u.candidatesTokenCount }, costUsd: apiCost(agent, u.promptTokenCount, u.candidatesTokenCount) };
    } catch (e) { return { ok: false, error: `Gemini API: ${e.message}`, errorKind: e.name === 'AbortError' ? 'timeout' : 'other' }; }
  },
};

// OpenAI-compatible Chat Completions (DeepSeek, Groq, OpenRouter, custom).
function openAiCompat({ label, secret, defaultBase, defaultModel }) {
  return {
    kind: 'api', label, secret,
    detect: () => (readSecrets()[secret] ? { status: 'installed', reason: 'Đã có API key — bấm Kiểm tra kết nối' } : { status: 'missing_key', reason: `Chưa nhập ${secret} trong Cài đặt` }),
    async run(agent, { prompt, timeoutMs }) {
      const key = readSecrets()[secret];
      if (!key) return { ok: false, error: `Chưa có ${secret}`, errorKind: 'auth' };
      const base = String(agent.config?.baseUrl || defaultBase).replace(/\/+$/, '');
      const model = agent.model || defaultModel;
      if (!model) return { ok: false, error: `Chưa đặt tên model cho ${label}`, errorKind: 'other' };
      try {
        const { status, data } = await httpJson(`${base}/chat/completions`, { authorization: `Bearer ${key}` },
          { model, messages: [{ role: 'system', content: SYSTEM_API }, { role: 'user', content: prompt }] }, timeoutMs, agent.id);
        if (status >= 400) return { ok: false, error: `${label} ${status}: ${data.error?.message || ''}`, errorKind: httpKind(status) };
        const text = String(data.choices?.[0]?.message?.content || '');
        const u = data.usage || {};
        return { ok: true, text, usage: { input: u.prompt_tokens ?? null, output: u.completion_tokens ?? null }, costUsd: apiCost(agent, u.prompt_tokens, u.completion_tokens) };
      } catch (e) { return { ok: false, error: `${label}: ${e.message}`, errorKind: e.name === 'AbortError' ? 'timeout' : 'other' }; }
    },
  };
}

const deepseekApi = openAiCompat({ label: 'DeepSeek API', secret: 'DEEPSEEK_API_KEY', defaultBase: 'https://api.deepseek.com/v1', defaultModel: 'deepseek-chat' });
const groqApi = openAiCompat({ label: 'Groq API (hạn mức miễn phí)', secret: 'GROQ_API_KEY', defaultBase: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile' });
const openrouterApi = openAiCompat({ label: 'OpenRouter API', secret: 'OPENROUTER_API_KEY', defaultBase: 'https://openrouter.ai/api/v1', defaultModel: '' });
const customCompatApi = openAiCompat({ label: 'API tương thích OpenAI', secret: 'CUSTOM_OPENAI_API_KEY', defaultBase: 'http://127.0.0.1:8000/v1', defaultModel: '' });

// Phương thức D: AI chạy cục bộ qua Ollama (miễn phí, dữ liệu không rời máy).
const ollamaLocal = {
  kind: 'local', label: 'Ollama (AI cục bộ trên máy)',
  async detect(agent) {
    const base = String(agent?.config?.baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    try {
      const r = await fetch(`${base}/api/tags`, { signal: AbortSignal.timeout(3000) });
      if (!r.ok) return { status: 'error', reason: `Ollama HTTP ${r.status}` };
      const j = await r.json().catch(() => ({}));
      const names = (j.models || []).map((m) => m.name);
      return { status: 'installed', reason: names.length ? `Ollama đang chạy (${names.slice(0, 4).join(', ')})` : 'Ollama đang chạy — chưa tải model nào (chạy ollama pull)' };
    } catch { return { status: 'not_installed', reason: 'Chưa thấy Ollama chạy tại http://127.0.0.1:11434' }; }
  },
  async run(agent, { prompt, timeoutMs }) {
    const base = String(agent.config?.baseUrl || 'http://127.0.0.1:11434').replace(/\/+$/, '');
    const model = agent.model || 'llama3.2';
    try {
      const { status, data } = await httpJson(`${base}/api/chat`, {},
        { model, stream: false, messages: [{ role: 'system', content: SYSTEM_API }, { role: 'user', content: prompt }] }, timeoutMs);
      if (status >= 400) return { ok: false, error: `Ollama ${status}: ${data.error || ''}`, errorKind: 'other' };
      return { ok: true, text: String(data.message?.content || ''), usage: { input: data.prompt_eval_count ?? null, output: data.eval_count ?? null }, costUsd: 0 };
    } catch (e) { return { ok: false, error: `Ollama: ${e.message}`, errorKind: e.name === 'AbortError' ? 'timeout' : 'other' }; }
  },
};

// Bán tự động: không gọi AI nào cả — orchestrator tạo phiếu bàn giao và chờ người dùng.
const manual = {
  kind: 'manual', label: 'Bán tự động (người dùng chuyển tiếp)',
  detect: () => ({ status: 'manual', reason: 'Không có tích hợp tự động chính thức — chạy bằng phiếu bàn giao' }),
  async run() { throw new Error('manual provider is handled by the orchestrator'); },
};

export const PROVIDERS = {
  'claude-cli': claudeCli, 'codex-cli': codexCli, 'gemini-cli': geminiCli,
  'anthropic-api': anthropicApi, 'openai-api': openaiApi, 'gemini-api': geminiApi,
  'deepseek-api': deepseekApi, 'groq-api': groqApi, 'openrouter-api': openrouterApi, 'openai-compat': customCompatApi,
  ollama: ollamaLocal, manual,
};
