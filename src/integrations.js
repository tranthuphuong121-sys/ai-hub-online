// Kết nối ngoài: Zalo Bot (nền tảng bot chính thức của Zalo, chỉ cần Bot Token) và Composio (Gmail, Google Drive...).
// Nguyên tắc an toàn:
//  - Chỉ dùng kênh chính thức; không tự động hoá tài khoản Zalo cá nhân hay giao diện web.
//  - Mỗi kết nối có mức quyền: off | read | approve | auto_owner (chỉ Zalo).
//  - Mọi hành động GỬI ra ngoài (email, tin Zalo tới người khác) đều phải qua Phê duyệt,
//    trừ tin Zalo gửi cho chính chủ (owner) khi người dùng bật mức auto_owner.
//  - Lệnh từ Zalo chỉ được thực hiện khi đến từ chat mà người dùng đã đánh dấu là chủ trong Hub.
import { readSecrets, writeSecret } from './config.js';
import { db, all, get, run, now, J, audit, emit, events, getSettings, saveSettings } from './db.js';
import * as O from './orchestrator.js';
import * as CHAT from './chat.js';

db.exec(`CREATE TABLE IF NOT EXISTS zalo_contacts (
  chat_id TEXT PRIMARY KEY, name TEXT, chat_type TEXT, last_text TEXT, last_at INTEGER)`);

const LEVELS = ['off', 'read', 'approve', 'auto_owner'];
const DEFAULTS = {
  zalo: { level: 'approve', owners: [], notifyApprovals: true, notifyProjects: true },
  composio: { level: 'approve', userId: 'aihub-user', authConfigs: { gmail: '', googledrive: '' } },
};
export function config(name) {
  const c = getSettings().connectors || {};
  return { ...DEFAULTS[name], ...(c[name] || {}) };
}
function saveConfig(name, patch) {
  const c = getSettings().connectors || {};
  c[name] = { ...config(name), ...patch };
  saveSettings({ connectors: c });
}
const canRead = (lvl) => lvl !== 'off';

// ---------------------------------------------------------------- Zalo Bot
// Tài liệu: https://bot.zapps.me/docs/call-api/ — https://bot-api.zaloplatforms.com/bot<TOKEN>/<method>
const ZALO_BASE = 'https://bot-api.zaloplatforms.com/bot';
const zstate = { bot: null, polling: false, lastError: null, lastPollAt: null, gen: 0, seen: new Set(), relay: null };

async function zcall(method, body = {}, timeoutMs = 20000) {
  const token = readSecrets().ZALO_BOT_TOKEN;
  if (!token) throw new Error('Chưa nhập Zalo Bot Token');
  const r = await fetch(`${ZALO_BASE}${token}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) { const e = new Error(j.description || `Zalo lỗi ${j.error_code ?? r.status}`); e.code = j.error_code ?? r.status; throw e; }
  return j.result;
}

const isOwner = (chatId) => config('zalo').owners.some((o) => o.id === chatId);

async function zaloSendNow(chatId, text) {
  const t = String(text).slice(0, 2000);
  const res = await zcall('sendMessage', { chat_id: chatId, text: t });
  CHAT.post(`zalo:${chatId}`, 'hub', t, { via: 'zalo', message_id: res?.message_id });
  audit(null, null, 'system', 'zalo.send', { chatId, chars: t.length });
  return res;
}

// Gửi tin Zalo theo mức quyền: chủ + auto_owner → gửi ngay; còn lại → tạo yêu cầu phê duyệt.
export async function zaloSend(chatId, text, reason = 'Gửi tin nhắn Zalo') {
  if (!readSecrets().ZALO_BOT_TOKEN) throw new Error('Chưa cấu hình Zalo Bot Token');
  if (!get('SELECT 1 FROM zalo_contacts WHERE chat_id = ?', chatId)) throw new Error('Chỉ gửi được cho người đã nhắn tin với bot');
  const lvl = config('zalo').level;
  if (lvl === 'off' || lvl === 'read') throw new Error(`Kết nối Zalo đang ở mức "${lvl}" — không được gửi tin`);
  if (lvl === 'auto_owner' && isOwner(chatId)) return { sent: true, result: await zaloSendNow(chatId, text) };
  const contact = get('SELECT * FROM zalo_contacts WHERE chat_id = ?', chatId);
  const id = O.requestApproval(null, null, 'connector', `${reason} tới ${contact?.name || chatId}`,
    { connector: 'zalo', action: 'sendMessage', summary: `Gửi Zalo tới ${contact?.name || chatId}`, args: { chat_id: chatId, text: String(text).slice(0, 2000) } });
  return { sent: false, approvalId: id };
}

function statusText() {
  const ps = all("SELECT title, status FROM projects WHERE status NOT IN ('cancelled') ORDER BY updated_at DESC LIMIT 8");
  const pending = get("SELECT COUNT(*) n FROM approvals WHERE status = 'pending'").n;
  return `[AI Hub] ${ps.length ? ps.map((p) => `• ${p.title}: ${p.status}`).join('\n') : 'Chưa có dự án.'}\nPhê duyệt đang chờ: ${pending}`;
}

async function replyOwner(chatId, text) {
  try { await zaloSend(chatId, text, 'Trả lời chủ trên Zalo'); } catch (e) { zstate.lastError = e.message; }
}

async function handleOwnerCommand(chatId, text) {
  const t = text.trim();
  if (/^\/(trangthai|status)\b/i.test(t)) return replyOwner(chatId, statusText());
  if (/^\/(duyet|approvals)\b/i.test(t)) {
    const rows = all("SELECT id, title FROM approvals WHERE status = 'pending' ORDER BY id DESC LIMIT 10");
    return replyOwner(chatId, rows.length ? `Đang chờ duyệt (duyệt trong Hub):\n${rows.map((r) => `#${r.id} ${r.title}`).join('\n')}` : 'Không có yêu cầu nào đang chờ.');
  }
  const m = /^\/(duan|project)\s+([\s\S]+)/i.exec(t);
  if (m) {
    const p = await O.createProject({ title: m[2].trim().slice(0, 60), goal: m[2].trim() });
    audit(p.id, null, 'user', 'zalo.create_project', { chatId });
    return replyOwner(chatId, `Đã tạo dự án "${p.title}" (${p.id}). Đội AI bắt đầu phân tích.`);
  }
  if (/^\/(help|trogiup)\b/i.test(t)) return replyOwner(chatId, 'Lệnh: /trangthai, /duan <mục tiêu>, /duyet. Tin nhắn thường được chuyển vào Chat chung của đội AI.');
  // Tin thường → Chat chung; câu trả lời đầu tiên của AI được chuyển lại cho chủ.
  zstate.relay = { chatId, until: now() + 15 * 60000 };
  CHAT.send('general', t, { via: 'zalo' });
}

async function onUpdate(u) {
  const msg = u?.message;
  if (!msg?.chat?.id) return;
  if (msg.message_id) {
    if (zstate.seen.has(msg.message_id)) return;
    zstate.seen.add(msg.message_id);
    if (zstate.seen.size > 1000) zstate.seen = new Set([...zstate.seen].slice(-500));
  }
  const chatId = String(msg.chat.id);
  const name = msg.from?.display_name || chatId;
  const text = msg.text ?? `(${msg.message_type || u.event_name || 'tin nhắn'})`;
  run(`INSERT INTO zalo_contacts (chat_id, name, chat_type, last_text, last_at) VALUES (?,?,?,?,?)
       ON CONFLICT(chat_id) DO UPDATE SET name = excluded.name, last_text = excluded.last_text, last_at = excluded.last_at`,
    chatId, name, msg.chat.chat_type || '', String(text).slice(0, 300), now());
  CHAT.post(`zalo:${chatId}`, 'zalo-user', String(text), { via: 'zalo', name, owner: isOwner(chatId) });
  emit('connector', { name: 'zalo' });
  if (msg.text && isOwner(chatId)) await handleOwnerCommand(chatId, msg.text);
}

async function pollLoop(gen) {
  zstate.polling = true;
  let backoff = 5000;
  while (gen === zstate.gen) {
    try {
      const result = await zcall('getUpdates', { timeout: '30' }, 45000);
      zstate.lastPollAt = now(); zstate.lastError = null; backoff = 5000;
      for (const u of Array.isArray(result) ? result : result ? [result] : []) await onUpdate(u);
    } catch (e) {
      if (gen !== zstate.gen) break;
      // Hết thời gian chờ long-polling mà không có tin mới là bình thường.
      if (e.name === 'TimeoutError' || /timeout/i.test(e.message)) continue;
      zstate.lastError = e.message;
      emit('connector', { name: 'zalo' });
      await new Promise((r) => setTimeout(r, backoff));
      backoff = Math.min(backoff * 2, 120000);
    }
  }
  if (gen === zstate.gen) zstate.polling = false;
}

export async function zaloRestart() {
  zstate.gen++;
  zstate.polling = false;
  zstate.bot = null;
  const token = readSecrets().ZALO_BOT_TOKEN;
  if (!token || !canRead(config('zalo').level)) { emit('connector', { name: 'zalo' }); return; }
  try { zstate.bot = await zcall('getMe'); zstate.lastError = null; } catch (e) { zstate.lastError = e.message; emit('connector', { name: 'zalo' }); return; }
  pollLoop(zstate.gen);
  emit('connector', { name: 'zalo' });
}

// Chuyển câu trả lời đầu tiên của AI trong Chat chung về cho chủ đã nhắn qua Zalo.
events.on('event', (e) => {
  if (e.type !== 'chat' || e.channel !== 'general' || !zstate.relay) return;
  if (['user', 'system'].includes(e.author)) return;
  const relay = zstate.relay;
  if (now() > relay.until) { zstate.relay = null; return; }
  zstate.relay = null;
  const m = get("SELECT content FROM chats WHERE channel = 'general' ORDER BY id DESC LIMIT 1");
  if (m) replyOwner(relay.chatId, m.content);
});

// Thông báo cho chủ: yêu cầu phê duyệt mới, dự án hoàn thành / cần chú ý. Chỉ khi mức auto_owner (không tạo phê duyệt chồng phê duyệt).
async function notifyOwners(text) {
  const c = config('zalo');
  if (c.level !== 'auto_owner' || !zstate.bot) return;
  for (const o of c.owners) zaloSendNow(o.id, text).catch((e) => { zstate.lastError = e.message; });
}
const lastProjectStatus = new Map();
events.on('event', (e) => {
  if (e.type !== 'project' || !e.projectId || !config('zalo').notifyProjects) return;
  const p = get('SELECT title, status FROM projects WHERE id = ?', e.projectId);
  if (!p) return;
  const prev = lastProjectStatus.get(e.projectId);
  lastProjectStatus.set(e.projectId, p.status);
  if (prev && prev !== p.status && ['done', 'needs_attention', 'awaiting_final_approval'].includes(p.status))
    notifyOwners(`[AI Hub] Dự án "${p.title}" → ${p.status}`);
});

// ---------------------------------------------------------------- Composio (Gmail, Google Drive, ...)
// API v3.1: https://backend.composio.dev/api/v3.1 — header x-api-key
const CX_BASE = 'https://backend.composio.dev/api/v3.1';
const READ_RE = /_(FETCH|LIST|GET|FIND|SEARCH|READ)(_|$)/;
export const isReadAction = (slug) => READ_RE.test(slug);

async function cx(method, p, body) {
  const key = readSecrets().COMPOSIO_API_KEY;
  if (!key) throw new Error('Chưa nhập Composio API key');
  const r = await fetch(CX_BASE + p, {
    method, headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(90000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j?.error?.message || j?.message || `Composio HTTP ${r.status}`);
  return j;
}

export async function composioAccounts() {
  const { userId } = config('composio');
  const j = await cx('GET', `/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=100`);
  return (j.items || []).map((a) => ({ id: a.id, toolkit: a.toolkit?.slug, status: a.status, createdAt: a.created_at }));
}

export async function composioLink(toolkit) {
  const c = config('composio');
  const authConfigId = c.authConfigs?.[toolkit];
  if (!authConfigId) throw new Error(`Chưa nhập Auth Config ID cho ${toolkit} (tạo trong Composio Dashboard → Auth Configs)`);
  const j = await cx('POST', '/connected_accounts/link', { auth_config_id: authConfigId, user_id: c.userId });
  audit(null, null, 'user', 'composio.link', { toolkit });
  return { url: j.redirect_url, id: j.connected_account_id || j.id };
}

async function composioExecuteNow(slug, args) {
  const c = config('composio');
  const toolkit = slug.split('_')[0].toLowerCase();
  const acc = (await composioAccounts()).find((a) => a.toolkit === toolkit && a.status === 'ACTIVE');
  if (!acc) throw new Error(`Chưa có tài khoản ${toolkit} nào đang hoạt động trong Composio`);
  const j = await cx('POST', `/tools/execute/${encodeURIComponent(slug)}`, { connected_account_id: acc.id, user_id: c.userId, arguments: args || {} });
  audit(null, null, 'system', 'composio.execute', { slug, ok: !!j.successful });
  if (!j.successful) throw new Error(j.error || 'Composio báo thất bại');
  return j.data;
}

// Hành động đọc → chạy ngay (nếu mức quyền ≥ read). Hành động ghi/gửi → luôn qua Phê duyệt.
export async function composioExecute(slug, args, summary) {
  if (!/^[A-Z0-9_]+$/.test(slug || '')) throw new Error('Tên hành động không hợp lệ');
  const lvl = config('composio').level;
  if (lvl === 'off') throw new Error('Kết nối Composio đang tắt');
  if (isReadAction(slug)) return { executed: true, data: await composioExecuteNow(slug, args) };
  if (lvl === 'read') throw new Error('Composio đang ở mức chỉ đọc — không được ghi/gửi');
  const id = O.requestApproval(null, null, 'connector', summary || `Composio: ${slug}`, { connector: 'composio', action: slug, summary: summary || slug, args });
  return { executed: false, approvalId: id };
}

export function gmailSend({ to, subject, body }) {
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to || '')) throw new Error('Địa chỉ email không hợp lệ');
  return composioExecute('GMAIL_SEND_EMAIL', { recipient_email: to, subject: subject || '', body: body || '', is_html: false },
    `Gửi email tới ${to}: "${(subject || '').slice(0, 80)}"`);
}

// ---------------------------------------------------------------- Phê duyệt → thực thi
O.onApproval(async (phase, a) => {
  if (phase === 'requested' && a.kind !== 'connector' && config('zalo').notifyApprovals) notifyOwners(`[AI Hub] Cần phê duyệt: ${a.title}`);
  if (phase !== 'decided' || a.kind !== 'connector') return;
  const d = J(a.detail, {});
  if (a.status !== 'approved') { CHAT.post('connectors', 'system', `Đã từ chối: ${d.summary || a.title}`); return; }
  try {
    if (d.connector === 'zalo' && d.action === 'sendMessage') await zaloSendNow(d.args.chat_id, d.args.text);
    else if (d.connector === 'composio') await composioExecuteNow(d.action, d.args);
    else throw new Error('Hành động không xác định');
    CHAT.post('connectors', 'system', `Đã thực hiện (sau phê duyệt #${a.id}): ${d.summary || a.title}`);
  } catch (e) {
    CHAT.post('connectors', 'system', `Thất bại (phê duyệt #${a.id}): ${d.summary || a.title} — ${e.message}`);
    audit(null, null, 'system', 'connector.error', { approval: a.id, error: e.message });
  }
  emit('connector', { name: d.connector });
});

// ---------------------------------------------------------------- Trạng thái + cấu hình cho giao diện
export async function status() {
  const s = readSecrets();
  let accounts = null, cxError = null;
  if (s.COMPOSIO_API_KEY) { try { accounts = await composioAccounts(); } catch (e) { cxError = e.message; } }
  return {
    levels: LEVELS,
    zalo: {
      configured: !!s.ZALO_BOT_TOKEN, ...config('zalo'), bot: zstate.bot, polling: zstate.polling,
      lastError: zstate.lastError, lastPollAt: zstate.lastPollAt,
      contacts: all('SELECT * FROM zalo_contacts ORDER BY last_at DESC LIMIT 50'),
    },
    composio: { configured: !!s.COMPOSIO_API_KEY, ...config('composio'), accounts, error: cxError },
  };
}

export async function configure(name, { secret, config: patch }) {
  if (!['zalo', 'composio'].includes(name)) throw new Error('Kết nối không hợp lệ');
  if (patch) {
    if (patch.level && !LEVELS.includes(patch.level)) throw new Error('Mức quyền không hợp lệ');
    if (name === 'composio' && patch.level === 'auto_owner') throw new Error('Composio không có mức tự gửi');
    const allowed = name === 'zalo' ? ['level', 'owners', 'notifyApprovals', 'notifyProjects'] : ['level', 'userId', 'authConfigs'];
    saveConfig(name, Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k))));
  }
  if (secret !== undefined) writeSecret(name === 'zalo' ? 'ZALO_BOT_TOKEN' : 'COMPOSIO_API_KEY', String(secret).trim());
  audit(null, null, 'user', 'connector.configure', { name, level: patch?.level, secretChanged: secret !== undefined });
  if (name === 'zalo') await zaloRestart();
  return status();
}

export function setOwner(chatId, owner) {
  const c = config('zalo');
  const contact = get('SELECT * FROM zalo_contacts WHERE chat_id = ?', chatId);
  if (!contact) throw new Error('Chưa có chat này — hãy nhắn cho bot trước');
  const owners = c.owners.filter((o) => o.id !== chatId);
  if (owner) owners.push({ id: chatId, name: contact.name });
  saveConfig('zalo', { owners });
  audit(null, null, 'user', 'zalo.owner', { chatId, owner: !!owner });
  return status();
}

export const start = () => zaloRestart().catch(() => {});
