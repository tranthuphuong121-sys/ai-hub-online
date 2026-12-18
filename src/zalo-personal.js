// Zalo cá nhân độc lập của AI Hub (dùng trực tiếp thư viện zca-js, đăng nhập bằng mã QR).
// Phiên đăng nhập lưu riêng tại data/zalo-personal/session.json (không phụ thuộc ứng dụng bên ngoài).
// Tin nhắn đồng bộ vào bảng zalo_personal_msgs để AI đọc khi bạn hỏi về Zalo trong Chat.
// Mọi hành động GỬI tin đều đi qua Phê duyệt trong Hub.
import fs from 'node:fs';
import path from 'node:path';
import { Zalo, LoginQRCallbackEventType, ThreadType } from 'zca-js';
import { DATA_DIR } from './config.js';
import { db, all, run, audit, emit } from './db.js';
import * as O from './orchestrator.js';

db.exec(`CREATE TABLE IF NOT EXISTS zalo_personal_msgs (
  msg_id TEXT PRIMARY KEY,
  thread_id TEXT,
  thread_type INTEGER,
  sender_id TEXT,
  sender_name TEXT,
  content TEXT,
  ts INTEGER
);
CREATE INDEX IF NOT EXISTS idx_zpm_ts ON zalo_personal_msgs(ts DESC);`);

const DIR = path.join(DATA_DIR, 'zalo-personal');
const SESSION_FILE = path.join(DIR, 'session.json');
const LOGIN_TIMEOUT = 180000;

let api = null;
let listening = false;
let threadCache = { at: 0, data: [] };

function readSession() {
  try { return JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8')); } catch { return null; }
}
function saveSession(data) {
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(SESSION_FILE, JSON.stringify(data, null, 2));
}
function clearSession() {
  try { api?.listener?.stop?.(); } catch {}
  api = null;
  listening = false;
  threadCache = { at: 0, data: [] };
  try { fs.rmSync(SESSION_FILE, { force: true }); } catch {}
}

function extractText(content) {
  if (typeof content === 'string') return content.trim();
  if (content && typeof content === 'object') {
    const parts = [content.title, content.description, content.text, content.href].filter((x) => typeof x === 'string' && x.trim());
    if (parts.length) return parts.join(' — ').trim();
  }
  return '';
}

function saveIncoming(msg, fallbackType = 0) {
  const d = msg?.data || msg;
  if (!d) return;
  const text = extractText(d.content);
  if (!text) return;
  const msgId = String(d.msgId || d.cliMsgId || `${d.ts || Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const threadId = String(msg.threadId || d.idTo || d.uidFrom || '');
  const threadType = msg.type === ThreadType.Group || fallbackType === ThreadType.Group ? 1 : 0;
  const senderId = String(d.uidFrom || '');
  const senderName = String(d.dName || d.senderName || '');
  const ts = Number(d.ts) || Date.now();
  try {
    run(`INSERT OR REPLACE INTO zalo_personal_msgs (msg_id, thread_id, thread_type, sender_id, sender_name, content, ts)
         VALUES (?,?,?,?,?,?,?)`, msgId, threadId, threadType, senderId, senderName, text.slice(0, 4000), ts);
  } catch {}
}

function attachListener(loggedApi) {
  if (listening || !loggedApi?.listener) return;
  listening = true;
  const L = loggedApi.listener;
  L.on('message', (msg) => saveIncoming(msg));
  L.on('old_messages', (msgs, type) => {
    for (const m of Array.isArray(msgs) ? msgs : []) saveIncoming(m, type);
  });
  L.on('connected', () => {
    const lastUser = all('SELECT msg_id FROM zalo_personal_msgs WHERE thread_type = 0 ORDER BY ts DESC LIMIT 1')[0]?.msg_id || null;
    const lastGroup = all('SELECT msg_id FROM zalo_personal_msgs WHERE thread_type = 1 ORDER BY ts DESC LIMIT 1')[0]?.msg_id || null;
    try { L.requestOldMessages(ThreadType.User, lastUser); } catch {}
    try { L.requestOldMessages(ThreadType.Group, lastGroup); } catch {}
  });
  L.on('closed', () => { listening = false; });
  L.on('error', () => {});
  try { L.start({ retryOnClose: true }); } catch { listening = false; }
}

async function ensureApi() {
  if (api) { attachListener(api); return api; }
  const s = readSession();
  if (!s?.cookie || !s?.imei || !s?.userAgent) throw new Error('Chưa đăng nhập Zalo cá nhân');
  const zalo = new Zalo({ selfListen: true, logging: false });
  api = await zalo.login({ cookie: s.cookie, imei: s.imei, userAgent: s.userAgent });
  attachListener(api);
  return api;
}

let watchdogTimer = null;
export function start() {
  if (readSession()) {
    ensureApi().then(() => threads(true).catch(() => {})).catch(() => {});
  }
  if (!watchdogTimer) {
    watchdogTimer = setInterval(() => {
      if (readSession() && !listening) {
        ensureApi().catch(() => {});
      }
    }, 3 * 60000);
    watchdogTimer.unref?.();
  }
}

// ---------------------------------------------------------------- Đăng nhập QR
const login = { status: 'idle', qr: '', error: '', startedAt: 0, abort: null };
export function loginState() {
  return { status: login.status, qr: login.status === 'waiting' ? login.qr : '', error: login.error, startedAt: login.startedAt };
}

export function startLogin() {
  if (login.status === 'starting' || login.status === 'waiting') return loginState();
  Object.assign(login, { status: 'starting', qr: '', error: '', startedAt: Date.now(), abort: null });
  const zalo = new Zalo({ selfListen: true, logging: false });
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
    attachListener(loggedApi);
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
    threads(true).catch(() => {});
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

// ---------------------------------------------------------------- Danh sách chat, đồng bộ ngữ cảnh & gửi tin
export async function threads(force = false) {
  if (!readSession()) throw new Error('Chưa đăng nhập Zalo cá nhân');
  if (!force && threadCache.data.length && Date.now() - threadCache.at < 60000) return threadCache.data;
  const a = await ensureApi();
  const list = [];
  // Ưu tiên nạp danh sách Nhóm trước (theo từng lô 40) để không bao giờ bị danh sách bạn bè cắt mất tên nhóm.
  try {
    const groups = await a.getAllGroups();
    const allGids = Object.keys(groups?.gridVerMap || {}).slice(0, 200);
    for (let i = 0; i < allGids.length; i += 40) {
      const batch = allGids.slice(i, i + 40);
      try {
        const info = await a.getGroupInfo(batch);
        const map = info?.gridInfoMap || {};
        for (const gid of batch) {
          const g = map[gid];
          list.push({ id: String(gid), name: g?.name || `Nhóm ${gid}`, type: 1 });
        }
      } catch {}
    }
  } catch {}
  try {
    const friends = await a.getAllFriends();
    for (const f of (Array.isArray(friends) ? friends : []).slice(0, 300)) {
      const id = String(f.userId || f.uid || '');
      if (id) list.push({ id, name: f.displayName || f.zaloName || id, type: 0 });
    }
  } catch {}
  threadCache = { at: Date.now(), data: list };
  return threadCache.data;
}

const normVi = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase().trim();
const isNoiseMsg = (content) => {
  const c = String(content || '').trim();
  if (!c) return true;
  if (/^https?:\/\/\S+\.(?:jpg|jpeg|png|webp|gif)(?:\?\S*)?$/i.test(c)) return true;
  if (/s\.shopee\.vn|shp\.ee|lazada\.vn\/s\./i.test(c)) return true;
  return false;
};

export async function chatContext(query = '') {
  const s = readSession();
  if (!s) return '';
  try { await ensureApi(); } catch {}
  const thList = await threads().catch(() => []);
  const nameById = new Map(thList.map((t) => [t.id, t.name]));
  const total = all('SELECT COUNT(*) n FROM zalo_personal_msgs')[0]?.n || 0;
  const qNorm = normVi(query);
  const since48h = Date.now() - 48 * 3600000;

  const picked = [];
  const seen = new Set();
  const addRows = (arr, maxAdd = 25, allowNoise = false) => {
    let n = 0;
    for (const r of arr || []) {
      if (seen.has(r.msg_id)) continue;
      if (!allowNoise && isNoiseMsg(r.content)) continue;
      seen.add(r.msg_id);
      picked.push(r);
      if (++n >= maxAdd) break;
    }
  };

  // 1. Ưu tiên cao nhất: các nhóm được nhắc tên trong câu hỏi (vd: "nhóm Báo tiền" -> "NHÓM BÁO TIỀN").
  const matchedGroups = thList.filter((t) => {
    if (t.type !== 1) return false;
    const gNorm = normVi(t.name);
    if (gNorm.length < 3) return false;
    const stripped = gNorm.replace(/^nhom\s+/, '');
    return qNorm.includes(gNorm) || (stripped.length >= 4 && qNorm.includes(stripped));
  });
  for (const g of matchedGroups.slice(0, 5)) {
    const gRows = all('SELECT * FROM zalo_personal_msgs WHERE thread_id = ? ORDER BY ts DESC LIMIT 25', g.id);
    addRows(gRows, 20, false);
  }

  // 2. Nếu câu hỏi liên quan tiền / thanh toán / công nợ / chuyển phát hồ sơ: luôn kéo các tin liên quan 48h qua.
  if (/tien|thanh toan|cong no|chuyen khoan|hoa don|bao tien|thu chi|ngan hang/i.test(qNorm)) {
    const bankRows = all(
      `SELECT * FROM zalo_personal_msgs WHERE ts >= ? AND (
        content LIKE '%VND%' OR content LIKE '%GD:%' OR content LIKE '%SDC:%'
        OR LOWER(content) LIKE '%vietinbank%' OR LOWER(content) LIKE '%vietcombank%'
        OR LOWER(content) LIKE '%bidv%' OR LOWER(content) LIKE '%techcombank%'
        OR LOWER(content) LIKE '%mbbank%' OR LOWER(content) LIKE '%chuyển khoản%'
        OR LOWER(content) LIKE '%báo tiền%' OR LOWER(content) LIKE '%chuyển tiền%'
      ) ORDER BY ts DESC LIMIT 30`,
      since48h,
    );
    addRows(bankRows, 20, false);
  }
  if (/chuyen phat|ho so|ban cung|gui ho so|nhan ho so|buu dien|viettel post|ghtk/i.test(qNorm)) {
    const shipRows = all(
      `SELECT * FROM zalo_personal_msgs WHERE ts >= ? AND (
        LOWER(content) LIKE '%chuyển phát%' OR LOWER(content) LIKE '%bản cứng%'
        OR LOWER(content) LIKE '%gửi hồ sơ%' OR LOWER(content) LIKE '%nhận hồ sơ%'
        OR LOWER(content) LIKE '%hồ sơ đi%' OR LOWER(content) LIKE '%hồ sơ đến%'
        OR LOWER(content) LIKE '%co-cq%' OR LOWER(content) LIKE '%vận đơn%'
      ) ORDER BY ts DESC LIMIT 30`,
      since48h,
    );
    addRows(shipRows, 20, false);
  }

  // 3. Tin nhắn chữ gần nhất (đã lọc bỏ link ảnh trần và tin rác Shopee để không trôi tin công việc).
  const recent = all('SELECT * FROM zalo_personal_msgs ORDER BY ts DESC LIMIT 200');
  addRows(recent, Math.max(25, 65 - picked.length), false);

  picked.sort((a, b) => b.ts - a.ts);
  const fmtTs = (ts) => new Date(ts).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const lines = picked.slice(0, 65).map((r) => {
    const where = nameById.get(r.thread_id) || (r.thread_type ? `Nhóm ${r.thread_id}` : r.sender_name || r.thread_id);
    const who = r.sender_name ? `${r.sender_name}: ` : '';
    return `- [${fmtTs(r.ts)}] [${where}] ${who}${r.content.slice(0, 320)}`;
  });
  const groupList = thList.filter((t) => t.type === 1).slice(0, 20).map((g) => g.name).join(', ');
  const pollHint = /\b(binh chon|poll|bau chon|vote)\b/i.test(qNorm)
    ? `\nNếu người dùng yêu cầu tạo bình chọn trong nhóm Zalo, hãy trả kèm khối \`\`\`zalo-poll với JSON: {"group":"<tên nhóm đúng trong danh sách>","question":"<câu hỏi>","options":["Phương án 1","Phương án 2"],"allowMultiChoices":false,"note":"<tin nhắn nhắc kỹ sư vào bình chọn (tùy chọn)>"}. Hệ thống sẽ đưa vào Phê duyệt trước khi đăng lên nhóm.`
    : '';
  return `\n## Dữ liệu Zalo cá nhân đang kết nối (tài khoản: ${s.name || s.ownId || 'Zalo'})
Đã đồng bộ ${total} tin nhắn trong bộ đệm AI Hub (${thList.filter((t) => t.type === 1).length} nhóm${groupList ? `: ${groupList}` : ''}; ${thList.filter((t) => t.type === 0).length} liên hệ).${matchedGroups.length ? ` Nhóm khớp yêu cầu: ${matchedGroups.map((g) => g.name).join(', ')}.` : ''}
${lines.length ? `Các tin nhắn quan trọng / gần nhất (đã lọc bỏ link ảnh trần & quảng cáo Shopee):\n${lines.join('\n')}` : 'Chưa có tin nhắn nào được đồng bộ từ Zalo về bộ đệm.'}
Lưu ý: Chỉ tổng hợp dựa trên các tin nhắn có thật ở trên, tuyệt đối không bịa thêm tin nhắn.${pollHint}`;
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

export function extractZaloPollProposals(text) {
  const proposals = [];
  const cleaned = String(text || '').replace(/```zalo-poll\s*([\s\S]*?)```/gi, (full, body) => {
    try {
      const obj = JSON.parse(String(body || '').trim());
      if (obj && typeof obj === 'object' && obj.question && (Array.isArray(obj.options) || typeof obj.options === 'string')) {
        proposals.push(obj);
        return '';
      }
    } catch {}
    return full;
  }).trim();
  return { text: cleaned, proposals };
}

export function findGroupThread(groupOrId, list = []) {
  const raw = String(groupOrId || '').trim();
  const groups = (list || []).filter((t) => t && t.type === 1);
  if (!groups.length) return null;
  if (/^\d{3,30}$/.test(raw)) return groups.find((g) => g.id === raw) || null;
  const q = normVi(raw).replace(/^nhom\s+/, '').trim();
  if (!q) return groups.length === 1 ? groups[0] : null;
  return groups.find((g) => normVi(g.name) === q)
    || groups.find((g) => normVi(g.name).includes(q))
    || groups.find((g) => q.includes(normVi(g.name).replace(/^nhom\s+/, '')))
    || null;
}

export async function requestCreatePoll(input = {}, reason = 'Tạo bình chọn nhóm Zalo') {
  if (!readSession()) throw new Error('Chưa đăng nhập Zalo cá nhân');
  const q = String(input.question || '').trim();
  if (!q || q.length > 500) throw new Error('Câu hỏi bình chọn trống hoặc quá dài (tối đa 500 ký tự)');
  const rawOpts = Array.isArray(input.options)
    ? input.options
    : String(input.options || '').split(/\r?\n/).map((s) => s.replace(/^[-•*\d.)\s]+/, '').trim());
  const cleanOpts = [...new Set(rawOpts.map((s) => String(s || '').trim()).filter(Boolean))].slice(0, 30);
  if (cleanOpts.length < 2) throw new Error('Bình chọn cần ít nhất 2 phương án khác nhau');
  const list = await threads().catch(() => []);
  const th = findGroupThread(input.threadId || input.group, list);
  if (!th) throw new Error('Không tìm thấy nhóm Zalo phù hợp trong danh sách nhóm của bạn');
  const args = {
    threadId: th.id,
    groupName: th.name,
    question: q,
    options: cleanOpts,
    allowMultiChoices: Boolean(input.allowMultiChoices),
    allowAddNewOption: Boolean(input.allowAddNewOption),
    isAnonymous: Boolean(input.isAnonymous),
    hideVotePreview: Boolean(input.hideVotePreview),
    expiredTime: Number(input.expiredTime) > 0 ? Number(input.expiredTime) : 0,
    note: String(input.note || '').trim().slice(0, 1000),
  };
  const id = O.requestApproval(null, null, 'connector', `${reason}: nhóm ${th.name}`, {
    connector: 'zalo-personal',
    action: 'createPoll',
    summary: `Tạo bình chọn trong nhóm ${th.name}: "${q}"`,
    args,
  });
  return { created: false, approvalId: id, groupName: th.name, args };
}

export async function createPollNow(args = {}) {
  const a = await ensureApi();
  const threadId = String(args.threadId || '').trim();
  if (!/^\d{3,30}$/.test(threadId)) throw new Error('Mã nhóm Zalo không hợp lệ');
  const opts = Array.isArray(args.options) ? args.options.map((x) => String(x).trim()).filter(Boolean) : [];
  if (!String(args.question || '').trim() || opts.length < 2) throw new Error('Thiếu câu hỏi hoặc phương án bình chọn');
  const basePayload = {
    question: String(args.question).trim(),
    expiredTime: Number(args.expiredTime) > 0 ? Number(args.expiredTime) : 0,
    allowMultiChoices: Boolean(args.allowMultiChoices),
    allowAddNewOption: Boolean(args.allowAddNewOption),
    hideVotePreview: Boolean(args.hideVotePreview),
    isAnonymous: Boolean(args.isAnonymous),
  };
  let poll;
  try {
    poll = await a.createPoll({ ...basePayload, options: opts }, threadId);
  } catch (err) {
    if (opts.length <= 10 || typeof a.addPollOptions !== 'function') throw err;
    poll = await a.createPoll({ ...basePayload, options: opts.slice(0, 10) }, threadId);
  }
  const createdCount = Array.isArray(poll?.options) ? poll.options.length : opts.length;
  const pollId = poll?.poll_id || poll?.id;
  if (pollId && createdCount < opts.length && typeof a.addPollOptions === 'function') {
    const rest = opts.slice(createdCount);
    for (let i = 0; i < rest.length; i += 10) {
      try {
        poll = await a.addPollOptions({ pollId: Number(pollId) || pollId, options: rest.slice(i, i + 10) });
      } catch {}
    }
  }
  if (args.note && String(args.note).trim()) {
    await a.sendMessage(String(args.note).trim(), threadId, ThreadType.Group);
  }
  audit(null, null, 'system', 'zalo_personal.create_poll', {
    threadId,
    pollId: poll?.poll_id || poll?.id || null,
    options: opts.length,
  });
  return poll;
}

export async function getPollDetail(pollId) {
  const a = await ensureApi();
  return a.getPollDetail(Number(pollId) || String(pollId));
}

export async function addPollOptionsNow(pollId, options = []) {
  const a = await ensureApi();
  const opts = Array.isArray(options) ? options.map((x) => String(x).trim()).filter(Boolean) : [];
  if (!opts.length) throw new Error('Cần ít nhất 1 phương án mới');
  return a.addPollOptions({ pollId: Number(pollId) || pollId, options: opts });
}

export async function lockPollNow(pollId) {
  const a = await ensureApi();
  return a.lockPoll(Number(pollId) || pollId);
}

// ---------------------------------------------------------------- Đồng bộ tin cũ & Trạng thái
export async function syncRecentMessages(days = 7) {
  const a = await ensureApi();
  if (!listening) throw new Error('Zalo chưa sẵn sàng lắng nghe, vui lòng thử lại sau vài giây');
  const from = Date.now() - Math.min(Math.max(Number(days) || 7, 1), 30) * 86400000;
  let res;
  try {
    res = await a.syncMessages({ from });
  } catch (e) {
    const msg = e?.message || String(e);
    if (/not confirmed on the phone/i.test(msg)) {
      throw new Error('Bạn chưa bấm "Xác nhận đồng bộ" trên điện thoại Zalo kịp thời (hãy mở Zalo trên điện thoại và bấm đồng ý khi yêu cầu hiện lên)');
    }
    throw e;
  }
  let count = 0;
  for (const m of (res?.userMsgs || [])) { saveIncoming(m, ThreadType.User); count++; }
  for (const m of (res?.groupMsgs || [])) { saveIncoming(m, ThreadType.Group); count++; }
  emit('connector', { name: 'zalo-personal', synced: count });
  return { ok: true, count };
}

export function status() {
  const s = readSession();
  const accounts = s ? [{ id: String(s.ownId || ''), name: s.name || 'Zalo cá nhân' }] : [];
  const agg = s ? all('SELECT COUNT(*) n, MAX(ts) maxTs FROM zalo_personal_msgs')[0] : null;
  return {
    loggedIn: accounts.length > 0,
    accounts,
    listening,
    syncedMessages: agg?.n || 0,
    lastMessageAt: agg?.maxTs || 0,
    login: loginState(),
  };
}
