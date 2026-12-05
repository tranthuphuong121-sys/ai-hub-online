// Zalo cá nhân độc lập của AI Hub (dùng trực tiếp thư viện zca-js, đăng nhập bằng mã QR).
// Phiên đăng nhập lưu riêng tại data/zalo-personal/session.json (không phụ thuộc ứng dụng bên ngoài).
// Mọi hành động GỬI tin đều đi qua Phê duyệt trong Hub.
import fs from 'node:fs';
import path from 'node:path';
import { Zalo, LoginQRCallbackEventType, ThreadType } from 'zca-js';
import { DATA_DIR } from './config.js';
import { audit, emit } from './db.js';
import * as O from './orchestrator.js';

const DIR = path.join(DATA_DIR, 'zalo-personal');
const SESSION_FILE = path.join(DIR, 'session.json');
const LOGIN_TIMEOUT = 180000;

let api = null;
let threadCache = { at: 0, data: [] };

function readSession() {
  try { return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')); } catch { return null; }
}
function saveSession(data) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(SESSION_FILE, JSON.stringify(data, null, 2));
}
function clearSession() {
  api = null;
  threadCache = { at: 0, data: [] };
  try { fs.rmSync(SESSION_FILE, { force: true }); } catch {}
}

async function ensureApi() {
  if (api) return api;
  const s = readSession();
  if (!s?.cookie || !s?.imei || !s?.userAgent) throw new Error('Chưa đăng nhập Zalo cá nhân');
  const zalo = new Zalo({ selfListen: false, logging: false });
  api = await zalo.login({ cookie: s.cookie, imei: s.imei, userAgent: s.userAgent });
  return api;
}

// ---------------------------------------------------------------- Đăng nhập QR
const login = { status: 'idle', qr: '', error: '', startedAt: 0, abort: null };
export function loginState() {
  return { status: login.status, qr: login.status === 'waiting' ? login.qr : '', error: login.error, startedAt: login.startedAt };
}

export function startLogin() {
  if (login.status === 'starting' || login.status === 'waiting') return loginState();
  Object.assign(login, { status: 'starting', qr: '', error: '', startedAt: Date.now(), abort: null });
  const zalo = new Zalo({ selfListen: false, logging: false });
  let creds = null;
  let scannedName = '';
  const finish = (status, error = '') => {
    clearTimeout(timer);
    Object.assign(login, { status, error, qr: '', abort: null });
    emit('connector', { name: 'zalo-personal' });
  };
  const timer = setTimeout(() => {
    if (['starting', 'waiting'].includes(login.status)) {
      try { login.abort?.(); } catch {}
      finish('failed', 'Mã QR đã hết hạn (3 phút) — bấm lại "Hiện mã QR"');
    }
  }, LOGIN_TIMEOUT);

  zalo.loginQR({}, (event) => {
    if (event.type === LoginQRCallbackEventType.QRCodeGenerated) {
      const img = event.data?.image || '';
      login.qr = img.startsWith('data:') ? img : `data:image/png;base64,${img}`;
      login.status = 'waiting';
      login.abort = event.actions?.abort || null;
      emit('connector', { name: 'zalo-personal' });
    } else if (event.type === LoginQRCallbackEventType.QRCodeScanned) {
      scannedName = event.data?.display_name || '';
      login.abort = event.actions?.abort || login.abort;
    } else if (event.type === LoginQRCallbackEventType.QRCodeExpired) {
      finish('failed', 'Mã QR đã hết hạn — bấm lại "Hiện mã QR"');
    } else if (event.type === LoginQRCallbackEventType.QRCodeDeclined) {
      finish('failed', 'Bạn đã từ chối đăng nhập trên điện thoại');
    } else if (event.type === LoginQRCallbackEventType.GotLoginInfo) {
      creds = event.data;
    }
  }).then(async (loggedApi) => {
    api = loggedApi;
    let ownId = '';
    let name = scannedName;
    try { ownId = String(loggedApi.getOwnId?.() || ''); } catch {}
    try {
      const info = await loggedApi.fetchAccountInfo?.();
      name = info?.profile?.displayName || info?.profile?.zaloName || name;
      ownId = ownId || String(info?.profile?.userId || '');
    } catch {}
    if (creds) saveSession({ ...creds, ownId, name, savedAt: Date.now() });
    threadCache = { at: 0, data: [] };
    audit(null, null, 'user', 'zalo_personal.login', { ownId, name });
    finish('done');
  }).catch((e) => {
    if (['starting', 'waiting'].includes(login.status)) {
      finish('failed', e?.message || 'Đăng nhập Zalo thất bại');
    }
  });

  return loginState();
}

export function cancelLogin() {
  try { login.abort?.(); } catch {}
  Object.assign(login, { status: 'cancelled', qr: '', abort: null });
  emit('connector', { name: 'zalo-personal' });
  return loginState();
}

export async function logout() {
  clearSession();
  audit(null, null, 'user', 'zalo_personal.logout', {});
  emit('connector', { name: 'zalo-personal' });
  return status();
}

// ---------------------------------------------------------------- Danh sách chat & gửi tin
export async function threads(force = false) {
  if (!readSession()) throw new Error('Chưa đăng nhập Zalo cá nhân');
  if (!force && threadCache.data.length && Date.now() - threadCache.at < 60000) return threadCache.data;
  const a = await ensureApi();
  const list = [];
  try {
    const friends = await a.getAllFriends();
    for (const f of Array.isArray(friends) ? friends : []) {
      const id = String(f.userId || f.uid || '');
      if (id) list.push({ id, name: f.displayName || f.zaloName || id, type: 0 });
    }
  } catch {}
  try {
    const groups = await a.getAllGroups();
    const gids = Object.keys(groups?.gridVerMap || {}).slice(0, 40);
    if (gids.length) {
      const info = await a.getGroupInfo(gids);
      const map = info?.gridInfoMap || {};
      for (const gid of gids) {
        const g = map[gid];
        list.push({ id: String(gid), name: g?.name || `Nhóm ${gid}`, type: 1 });
      }
    }
  } catch {}
  threadCache = { at: Date.now(), data: list.slice(0, 100) };
  return threadCache.data;
}

export async function requestSend(threadId, text, reason = 'Gửi Zalo cá nhân') {
  const t = String(text || '').trim();
  if (!/^\d{3,30}$/.test(String(threadId || ''))) throw new Error('Mã cuộc chat không hợp lệ');
  if (!t || t.length > 2000) throw new Error('Nội dung trống hoặc quá dài (tối đa 2000 ký tự)');
  if (!readSession()) throw new Error('Chưa đăng nhập Zalo cá nhân');
  const th = (await threads().catch(() => [])).find((x) => x.id === String(threadId));
  if (!th) throw new Error('Chỉ gửi được tới người hoặc nhóm có trong danh sách của bạn');
  const id = O.requestApproval(null, null, 'connector', `${reason}: tới ${th.name}`,
    { connector: 'zalo-personal', action: 'sendMessage', summary: `Gửi Zalo cá nhân tới ${th.name}`, args: { threadId: th.id, type: th.type, name: th.name, text: t } });
  return { sent: false, approvalId: id };
}

export async function sendNow({ threadId, type, text }) {
  const a = await ensureApi();
  await a.sendMessage(String(text), String(threadId), type === 1 ? ThreadType.Group : ThreadType.User);
  audit(null, null, 'system', 'zalo_personal.send', { threadId, chars: String(text).length });
}

// ---------------------------------------------------------------- Trạng thái
export function status() {
  const s = readSession();
  const accounts = s ? [{ id: String(s.ownId || ''), name: s.name || 'Zalo cá nhân' }] : [];
  return {
    loggedIn: accounts.length > 0,
    accounts,
    login: loginState(),
  };
}
