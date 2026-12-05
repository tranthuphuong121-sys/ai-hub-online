// Zalo cá nhân (tài khoản phụ) qua CLI javis-zalo — đăng nhập bằng QR.
// CẢNH BÁO: javis-zalo dùng API Zalo KHÔNG chính thức (zca-js). Zalo có thể hạn chế/khoá tài khoản → chỉ dùng tài khoản phụ.
// Nguyên tắc an toàn:
//  - Phiên đăng nhập nằm trong data/zalo-personal/home (HOME riêng), không đụng phiên của Javis OS.
//  - Mỗi tài khoản Zalo chỉ giữ được một phiên: quét trùng tài khoản đang dùng trong Javis thì Hub đăng xuất ngay và báo lỗi.
//  - Đọc (danh sách chat) chạy ngay. GỬI tin luôn qua Phê duyệt. Không gửi hàng loạt, không duyệt thành viên nhóm.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { audit, emit } from './db.js';
import * as O from './orchestrator.js';

const IS_WIN = process.platform === 'win32';
const HOME = path.join(DATA_DIR, 'zalo-personal', 'home');
const SESSION_DIR = path.join(HOME, '.zalo-agent-cli');
const CLI_PACKAGE = 'https://git.javisos.com/javis-zalo/archive/v1.15.0.tar.gz'; // cùng bản Javis OS đang dùng
const JAVIS_ROOT = process.env.JAVIS_OS_DIR || 'D:\\SETUP\\Javis OS\\javis-os-main\\javis-os-main';
const LOGIN_TIMEOUT = 180000; // QR Zalo sống ngắn

const verNum = (v) => String(v || '0').split('.').reduce((n, x) => n * 1000 + (Number(x) || 0), 0);

// Dùng lại bản javis-zalo đã có trong bộ nhớ đệm của Javis OS (bản mới nhất); không có thì chạy qua npx như Javis.
function cliCommand() {
  const cache = path.join(JAVIS_ROOT, '.venv', 'npm-cache', '_npx');
  let best = null;
  try {
    for (const d of fs.readdirSync(cache)) {
      const dir = path.join(cache, d, 'node_modules', 'javis-zalo');
      try {
        const v = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
        if (!best || verNum(v) > verNum(best.v)) best = { v, entry: path.join(dir, 'src', 'index.js') };
      } catch {}
    }
  } catch {}
  if (best) return { cmd: process.execPath, pre: [best.entry], version: best.v };
  return { cmd: IS_WIN ? 'npx.cmd' : 'npx', pre: ['-y', '--prefer-offline', CLI_PACKAGE], version: 'npx', shell: IS_WIN };
}

function cliEnv() {
  fs.mkdirSync(HOME, { recursive: true });
  return { ...process.env, HOME, USERPROFILE: HOME, ZALO_JSON_MODE: '1', NO_COLOR: '1' };
}

function runCli(args, timeoutMs = 90000) {
  const c = cliCommand();
  return new Promise((resolve, reject) => {
    const child = spawn(c.cmd, [...c.pre, '--json', ...args], { env: cliEnv(), cwd: HOME, windowsHide: true, shell: !!c.shell });
    let out = '', err = '';
    const timer = setTimeout(() => { killTree(child); reject(new Error('javis-zalo quá thời gian')); }, timeoutMs);
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', (e) => { clearTimeout(timer); reject(e); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const json = lastJson(out);
      if (code === 0) return resolve(json ?? out.trim());
      reject(new Error(json?.message || json?.error || stripAnsi(err || out).trim().slice(-400) || `javis-zalo thoát mã ${code}`));
    });
  });
}

const stripAnsi = (s) => String(s).replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
function lastJson(text) {
  const t = stripAnsi(text).trim();
  try { return JSON.parse(t); } catch {}
  const lines = t.split(/\r?\n/).reverse();
  for (const l of lines) { try { return JSON.parse(l); } catch {} }
  return null;
}
function killTree(child) {
  if (!child?.pid) return;
  if (IS_WIN) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
  else child.kill('SIGKILL');
}

// ---------------------------------------------------------------- Tài khoản trong một thư mục phiên
function accountIds(sessionDir) {
  const ids = new Set();
  try {
    const j = JSON.parse(fs.readFileSync(path.join(sessionDir, 'accounts.json'), 'utf8'));
    for (const a of Array.isArray(j) ? j : j?.accounts || []) if (a?.ownId) ids.add(String(a.ownId));
  } catch {}
  try { for (const f of fs.readdirSync(path.join(sessionDir, 'credentials'))) { const m = /^cred_(.+)\.json$/.exec(f); if (m) ids.add(m[1]); } } catch {}
  return ids;
}
function readAccounts() {
  try { const j = JSON.parse(fs.readFileSync(path.join(SESSION_DIR, 'accounts.json'), 'utf8')); return Array.isArray(j) ? j : j?.accounts || []; } catch { return []; }
}
// Tài khoản Zalo mà Javis OS đang giữ phiên (để chặn quét trùng).
function javisAccountIds() {
  const ids = new Set();
  const base = path.join(JAVIS_ROOT, 'server', 'connector-home');
  try { for (const d of fs.readdirSync(base)) for (const id of accountIds(path.join(base, d, '.zalo-agent-cli'))) ids.add(id); } catch {}
  return ids;
}

// ---------------------------------------------------------------- Đăng nhập QR
const login = { status: 'idle', qr: '', error: '', startedAt: 0, child: null };
export function loginState() { return { status: login.status, qr: login.status === 'waiting' ? login.qr : '', error: login.error, startedAt: login.startedAt }; }

export function startLogin() {
  if (login.status === 'starting' || login.status === 'waiting') return loginState();
  const c = cliCommand();
  Object.assign(login, { status: 'starting', qr: '', error: '', startedAt: Date.now() });
  const child = spawn(c.cmd, [...c.pre, '--json', 'login', '--qr-port', '18937'], { env: cliEnv(), cwd: HOME, windowsHide: true, shell: !!c.shell });
  login.child = child;
  let buf = '';
  const timer = setTimeout(() => { if (['starting', 'waiting'].includes(login.status)) { finish('failed', 'Mã QR đã hết hạn (3 phút) — bấm lại "Hiện mã QR"'); killTree(child); } }, LOGIN_TIMEOUT);
  const finish = (status, error = '') => { clearTimeout(timer); Object.assign(login, { status, error, qr: '', child: null }); emit('connector', { name: 'zalo-personal' }); };
  child.stdout.on('data', (d) => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      let ev; try { ev = JSON.parse(line); } catch { continue; }
      if (ev.event === 'qr' && ev.dataUrl) { login.status = 'waiting'; login.qr = ev.dataUrl; emit('connector', { name: 'zalo-personal' }); }
      else if (ev.event === 'login_success') {
        const id = String(ev.ownId || '');
        if (id && javisAccountIds().has(id)) {
          finish('failed', 'Tài khoản này đang được Javis OS dùng — hai nơi sẽ tranh phiên và mất tin. Hub đã đăng xuất; hãy quét bằng tài khoản Zalo PHỤ.');
          removeAccount(id);
          audit(null, null, 'system', 'zalo_personal.duplicate', { ownId: id });
          return;
        }
        audit(null, null, 'user', 'zalo_personal.login', { ownId: id, name: ev.name });
        finish('done');
      } else if (ev.event === 'login_error') finish('failed', ev.message || 'Đăng nhập thất bại');
    }
  });
  child.on('error', (e) => finish('failed', e.message));
  child.on('close', (code) => { if (['starting', 'waiting'].includes(login.status)) finish(code === 0 ? 'done' : 'failed', code === 0 ? '' : 'javis-zalo dừng trước khi đăng nhập xong'); });
  return loginState();
}
export function cancelLogin() {
  if (login.child) killTree(login.child);
  Object.assign(login, { status: 'cancelled', qr: '', child: null });
  return loginState();
}

// Xoá phiên của một tài khoản khỏi thư mục Hub (không đụng Javis).
function removeAccount(id) {
  try { fs.rmSync(path.join(SESSION_DIR, 'credentials', `cred_${id}.json`), { force: true }); } catch {}
  try {
    const file = path.join(SESSION_DIR, 'accounts.json');
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    const keep = (a) => String(a?.ownId) !== String(id);
    fs.writeFileSync(file, JSON.stringify(Array.isArray(j) ? j.filter(keep) : { ...j, accounts: (j.accounts || []).filter(keep) }, null, 2));
  } catch {}
}
export async function logout() {
  for (const a of readAccounts()) removeAccount(a.ownId);
  try { fs.rmSync(path.join(SESSION_DIR, 'credentials.json'), { force: true }); } catch {}
  audit(null, null, 'user', 'zalo_personal.logout', {});
  emit('connector', { name: 'zalo-personal' });
  return status();
}

// ---------------------------------------------------------------- Đọc / gửi
let threadCache = { at: 0, data: [] };
export async function threads(force = false) {
  if (!readAccounts().length) throw new Error('Chưa đăng nhập Zalo cá nhân');
  if (!force && Date.now() - threadCache.at < 60000) return threadCache.data;
  const r = await runCli(['conv', 'recent', '-n', '30']);
  const list = Array.isArray(r) ? r : r?.conversations || r?.data || [];
  threadCache = { at: Date.now(), data: list.map((t) => ({ id: String(t.threadId), name: t.name, type: t.typeFlag === 1 || t.type === 'Group' ? 1 : 0, lastActive: t.lastActive || '' })) };
  return threadCache.data;
}

export async function requestSend(threadId, text, reason = 'Gửi Zalo (tài khoản phụ)') {
  const t = String(text || '').trim();
  if (!/^\d{3,30}$/.test(String(threadId || ''))) throw new Error('Mã cuộc chat không hợp lệ');
  if (!t || t.length > 2000) throw new Error('Nội dung trống hoặc quá dài (tối đa 2000 ký tự)');
  if (!readAccounts().length) throw new Error('Chưa đăng nhập Zalo cá nhân');
  const th = (await threads().catch(() => [])).find((x) => x.id === String(threadId));
  if (!th) throw new Error('Chỉ gửi được tới cuộc chat có trong danh sách gần đây');
  const id = O.requestApproval(null, null, 'connector', `${reason}: tới ${th.name}`,
    { connector: 'zalo-personal', action: 'sendMessage', summary: `Gửi Zalo (tài khoản phụ) tới ${th.name}`, args: { threadId: th.id, type: th.type, name: th.name, text: t } });
  return { sent: false, approvalId: id };
}

// Chỉ gọi sau khi đã được phê duyệt.
export async function sendNow({ threadId, type, text }) {
  if (!readAccounts().length) throw new Error('Zalo cá nhân đã đăng xuất');
  await runCli(['msg', 'send', String(threadId), String(text), '-t', String(type === 1 ? 1 : 0)]);
  audit(null, null, 'system', 'zalo_personal.send', { threadId, chars: String(text).length });
}

// ---------------------------------------------------------------- Trạng thái
export function status() {
  const accounts = readAccounts().map((a) => ({ id: String(a.ownId), name: a.name || a.displayName || '' }));
  const javis = javisAccountIds();
  return {
    cli: cliCommand().version,
    loggedIn: accounts.length > 0,
    accounts: accounts.map((a) => ({ ...a, sharedWithJavis: javis.has(a.id) })),
    login: loginState(),
  };
}
