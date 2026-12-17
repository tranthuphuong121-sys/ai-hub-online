// Kết nối ngoài: Zalo Bot (nền tảng bot chính thức của Zalo, chỉ cần Bot Token) và Composio (Gmail, Google Drive...).
// Nguyên tắc an toàn:
//  - Zalo Bot, Composio, GitHub: kênh chính thức. Zalo cá nhân (tài khoản phụ, không chính thức) nằm riêng ở zalo-personal.js.
//  - Mỗi kết nối có mức quyền: off | read | approve | auto_owner (chỉ Zalo).
//  - Mọi hành động GỬI ra ngoài (email, tin Zalo tới người khác) đều phải qua Phê duyệt,
//    trừ tin Zalo gửi cho chính chủ (owner) khi người dùng bật mức auto_owner.
//  - Lệnh từ Zalo chỉ được thực hiện khi đến từ chat mà người dùng đã đánh dấu là chủ trong Hub.
import { execFile } from 'node:child_process';
import { readSecrets, writeSecret } from './config.js';
import { db, all, get, run, now, J, audit, emit, events, getSettings, saveSettings } from './db.js';
import * as O from './orchestrator.js';
import * as CHAT from './chat.js';
import * as ZP from './zalo-personal.js';
import * as ZPOLL from './zalo-polls.js';

db.exec(`CREATE TABLE IF NOT EXISTS zalo_contacts (
  chat_id TEXT PRIMARY KEY, name TEXT, chat_type TEXT, last_text TEXT, last_at INTEGER)`);

const LEVELS = ['off', 'read', 'approve', 'auto_owner'];
const DEFAULTS = {
  zalo: { level: 'approve', owners: [], notifyApprovals: true, notifyProjects: true },
  composio: { level: 'approve', userId: 'aihub-user', authConfigs: { gmail: '', googledrive: '' } },
  github: { level: 'approve', defaultRepo: '' },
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
const zstate = { bot: null, polling: false, lastError: null, lastPollAt: null, lastReceivedAt: null, gen: 0 };
db.exec(`
CREATE TABLE IF NOT EXISTS zalo_seen (bot TEXT, chat_id TEXT, message_id TEXT, PRIMARY KEY(bot, chat_id, message_id));
CREATE TABLE IF NOT EXISTS zalo_replies (source_id INTEGER PRIMARY KEY);
`);

async function zcall(method, body = {}, timeoutMs = 20000) {
  const token = readSecrets().ZALO_BOT_TOKEN;
  if (!token) throw new Error('Chưa nhập Zalo Bot Token');
  const r = await fetch(`${ZALO_BASE}${token}/${method}`, {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json().catch(() => ({}));
  if (!j.ok) { const e = new Error(`Zalo lỗi ${j.error_code ?? r.status}`); e.code = j.error_code ?? r.status; throw e; }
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
  CHAT.send('general', t, { via: 'zalo', zaloChatId: chatId });
}

export async function onUpdate(u) {
  const msg = u?.message;
  if (!msg?.chat?.id) return;
  const chatId = String(msg.chat.id);
  const messageId = msg.message_id ?? u.update_id;
  const botId = String(zstate.bot?.id ?? zstate.bot?.username ?? 'default');
  if (messageId != null && !run('INSERT OR IGNORE INTO zalo_seen VALUES (?,?,?)', botId, chatId, String(messageId)).changes) return;
  zstate.lastReceivedAt = now();
  const name = msg.from?.display_name || chatId;
  const chatType = String(msg.chat.chat_type || '').toLowerCase();
  const text = msg.text ?? `(${msg.message_type || u.event_name || 'tin nhắn'})`;
  run(`INSERT INTO zalo_contacts (chat_id, name, chat_type, last_text, last_at) VALUES (?,?,?,?,?)
       ON CONFLICT(chat_id) DO UPDATE SET name = excluded.name, last_text = excluded.last_text, last_at = excluded.last_at`,
    chatId, name, chatType, String(text).slice(0, 300), now());
  CHAT.post(`zalo:${chatId}`, 'zalo-user', String(text), { via: 'zalo', name, owner: isOwner(chatId) });
  emit('connector', { name: 'zalo' });
  if (msg.text && chatType === 'private' && msg.from?.is_bot !== true && isOwner(chatId)) await handleOwnerCommand(chatId, msg.text);
}

async function pollLoop(gen) {
  zstate.polling = true;
  let backoff = 5000;
  while (gen === zstate.gen) {
    try {
      const result = await zcall('getUpdates', { timeout: '30' }, 45000);
      if (gen !== zstate.gen) break;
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
  if (e.type !== 'chat' || e.channel !== 'general' || !e.id) return;
  if (['user', 'system'].includes(e.author)) return;
  const m = get("SELECT content, meta FROM chats WHERE id = ?", e.id);
  const { sourceId, zaloChatId } = JSON.parse(m?.meta || '{}');
  if (!sourceId || !zaloChatId || !isOwner(zaloChatId)) return;
  if (run('INSERT OR IGNORE INTO zalo_replies VALUES (?)', sourceId).changes) replyOwner(zaloChatId, m.content);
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

// ---------------------------------------------------------------- Composio (Gmail, Google Drive, 500+ app)
// Hỗ trợ cả 2 loại key:
//  - Key dự án (ak_...): API v3.1 (https://backend.composio.dev/api/v3.1, header x-api-key)
//  - Consumer API Key (ck_...): Composio Connect MCP (https://connect.composio.dev/mcp, header x-consumer-api-key)
const CX_BASE = 'https://backend.composio.dev/api/v3.1';
const CX_MCP = 'https://connect.composio.dev/mcp';
const READ_RE = /_(FETCH|LIST|GET|FIND|SEARCH|READ)(_|$)/;
export const isReadAction = (slug) => READ_RE.test(slug);
const isConsumerKey = (key) => /^ck_/i.test(String(key || '').trim());

async function cxMcp(method, params = {}) {
  const key = readSecrets().COMPOSIO_API_KEY;
  if (!key) throw new Error('Chưa nhập Composio API key');
  const r = await fetch(CX_MCP, {
    method: 'POST',
    headers: { 'x-consumer-api-key': key, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: Date.now(), method, params }),
    signal: AbortSignal.timeout(45000),
  });
  const text = await r.text();
  if (!r.ok) throw new Error(`Composio MCP HTTP ${r.status}: ${text.slice(0, 200)}`);
  let msg = null;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith('data: ')) { try { msg = JSON.parse(line.slice(6)); } catch {} }
  }
  if (!msg) { try { msg = JSON.parse(text); } catch {} }
  if (!msg) throw new Error('Phản hồi Composio MCP không hợp lệ');
  if (msg.error) throw new Error(msg.error.message || JSON.stringify(msg.error));
  return msg.result;
}

async function cxMcpTool(name, args = {}) {
  const res = await cxMcp('tools/call', { name, arguments: args });
  const raw = res?.content?.find((c) => c.type === 'text')?.text || '';
  if (res?.isError) throw new Error(raw || `Composio tool ${name} báo lỗi`);
  try { return JSON.parse(raw); } catch { return raw; }
}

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

let cxMcpCache = { at: 0, accounts: null };
export async function composioAccounts() {
  const key = readSecrets().COMPOSIO_API_KEY;
  if (isConsumerKey(key)) {
    if (cxMcpCache.accounts && Date.now() - cxMcpCache.at < 60000) return cxMcpCache.accounts;
    const res = await cxMcpTool('COMPOSIO_MANAGE_CONNECTIONS', { action: 'list', toolkits: ['gmail', 'googledrive', 'googlesheets', 'googlecalendar', 'notion', 'slack'] });
    const results = res?.data?.results || {};
    const accs = [];
    for (const [tk, info] of Object.entries(results)) {
      const list = Array.isArray(info?.accounts) ? info.accounts : [];
      const active = list.find((a) => String(a.status).toLowerCase() === 'active' && a.is_default)
        || list.find((a) => String(a.status).toLowerCase() === 'active');
      if (active) accs.push({ id: active.id, toolkit: tk, status: 'ACTIVE' });
    }
    if (!accs.length) accs.push({ id: 'composio-mcp', toolkit: 'composio_mcp', status: 'ACTIVE' });
    cxMcpCache = { at: Date.now(), accounts: accs };
    return accs;
  }
  const { userId } = config('composio');
  const j = await cx('GET', `/connected_accounts?user_ids=${encodeURIComponent(userId)}&limit=100`);
  return (j.items || []).map((a) => ({ id: a.id, toolkit: a.toolkit?.slug, status: a.status, createdAt: a.created_at }));
}

export async function composioLink(toolkit) {
  const key = readSecrets().COMPOSIO_API_KEY;
  if (isConsumerKey(key)) {
    cxMcpCache = { at: 0, accounts: null };
    const res = await cxMcpTool('COMPOSIO_MANAGE_CONNECTIONS', { toolkits: [toolkit] });
    const url = res?.data?.results?.[toolkit]?.redirect_url || /https:\/\/[^\s"'<>]+/.exec(typeof res === 'string' ? res : JSON.stringify(res))?.[0] || '';
    audit(null, null, 'user', 'composio.link', { toolkit, via: 'mcp' });
    return { url, id: toolkit };
  }
  const c = config('composio');
  const authConfigId = c.authConfigs?.[toolkit];
  if (!authConfigId) throw new Error(`Chưa nhập Auth Config ID cho ${toolkit} (tạo trong Composio Dashboard → Auth Configs)`);
  const j = await cx('POST', '/connected_accounts/link', { auth_config_id: authConfigId, user_id: c.userId });
  audit(null, null, 'user', 'composio.link', { toolkit });
  return { url: j.redirect_url, id: j.connected_account_id || j.id };
}

export async function composioExecuteNow(slug, args) {
  const key = readSecrets().COMPOSIO_API_KEY;
  if (isConsumerKey(key)) {
    const toolkit = slug.split('_')[0].toLowerCase();
    const acc = (await composioAccounts()).find((a) => a.toolkit === toolkit && a.status === 'ACTIVE');
    const tool = { tool_slug: slug, arguments: args || {}, ...(acc?.id ? { account: acc.id } : {}) };
    const res = await cxMcpTool('COMPOSIO_MULTI_EXECUTE_TOOL', { tools: [tool] });
    const item = res?.data?.results?.[0] || res?.results?.[0];
    const ok = res?.successful !== false && !item?.error;
    audit(null, null, 'system', 'composio.execute', { slug, ok, via: 'mcp' });
    if (!ok) throw new Error(item?.error || res?.error || 'Composio báo thất bại');
    return item?.response?.data ?? item?.response?.data_preview ?? item?.data ?? res;
  }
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

export function calendarCreateEvent({ summary, start, end, description = '', location = '' }) {
  const title = String(summary || '').trim();
  if (!title) throw new Error('Thiếu tiêu đề sự kiện');
  const startIso = String(start || '').trim();
  if (!startIso) throw new Error('Thiếu thời gian bắt đầu');
  const endIso = String(end || '').trim() || new Date(Date.parse(startIso) + 3600000).toISOString();
  return composioExecute(
    'GOOGLECALENDAR_CREATE_EVENT',
    { calendar_id: 'primary', summary: title, start_datetime: startIso, end_datetime: endIso, description, location, timezone: 'Asia/Ho_Chi_Minh' },
    `Thêm lịch Google Calendar: "${title.slice(0, 80)}" (${startIso})`,
  );
}

// Tải bản sao lưu AI Hub (.json — không chứa bí mật) lên Google Drive thông qua Composio đã kết nối.
export async function driveUploadBackupFile({ filename, content, folderName = 'AI-Hub-Backups' }) {
  const accs = await composioAccounts();
  if (!accs.some((a) => a.toolkit === 'googledrive' && a.status === 'ACTIVE')) {
    throw new Error('Google Drive chưa được kết nối trong Composio (vào Kết nối → Composio → Google Drive để liên kết)');
  }
  const safeFolder = String(folderName || 'AI-Hub-Backups').replace(/['\\]/g, '').trim() || 'AI-Hub-Backups';
  let folderId = '';
  try {
    const found = await composioExecuteNow('GOOGLEDRIVE_FIND_FILE', {
      q: `name = '${safeFolder}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`,
      pageSize: 5,
    });
    const list = found?.files || found?.data?.files || [];
    if (Array.isArray(list) && list[0]?.id) folderId = list[0].id;
  } catch {}
  if (!folderId) {
    try {
      const created = await composioExecuteNow('GOOGLEDRIVE_CREATE_FOLDER', { folder_name: safeFolder });
      folderId = created?.id || created?.data?.id || '';
    } catch {}
  }
  const args = {
    file_name: filename,
    text_content: content,
    mime_type: 'application/json',
    ...(folderId ? { parent_id: folderId } : {}),
  };
  const uploaded = await composioExecuteNow('GOOGLEDRIVE_CREATE_FILE_FROM_TEXT', args);
  const fileId = uploaded?.id || uploaded?.data?.id || uploaded?.file?.id || '';
  return { ok: true, file: filename, fileId, folderName: safeFolder, folderId };
}

export function sheetsProposeWrite({ action = 'append', spreadsheetId, range, values, summary = '' }) {
  const sid = String(spreadsheetId || '').trim();
  const rng = String(range || '').trim();
  if (!/^[a-zA-Z0-9_-]{10,}$/.test(sid)) throw new Error('Mã spreadsheetId không hợp lệ');
  if (!rng) throw new Error('Thiếu vùng ghi (range) trên Google Sheets');
  if (!Array.isArray(values) || !values.length || !Array.isArray(values[0])) throw new Error('Dữ liệu values phải là mảng 2 chiều');
  const slug = action === 'update' ? 'GOOGLESHEETS_SPREADSHEETS_VALUES_UPDATE' : 'GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND';
  const label = summary || `${action === 'update' ? 'Cập nhật ô' : 'Thêm dòng'} Google Sheets (${rng})`;
  return composioExecute(slug, { spreadsheetId: sid, range: rng, valueInputOption: 'USER_ENTERED', values }, label);
}

export function extractSheetWrites(raw) {
  const text = String(raw || '');
  const proposals = [];
  const cleaned = text.replace(/```sheets-ghi\s*([\s\S]*?)```/gi, (_, jsonStr) => {
    try {
      const parsed = JSON.parse(jsonStr.trim());
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      for (const p of arr) {
        if (p && p.spreadsheetId && p.range && Array.isArray(p.values) && p.values.length) {
          proposals.push({
            action: p.action === 'update' ? 'update' : 'append',
            spreadsheetId: String(p.spreadsheetId),
            range: String(p.range),
            values: p.values.map((r) => (Array.isArray(r) ? r : [r])),
            summary: String(p.summary || '').slice(0, 140),
          });
        }
      }
    } catch {}
    return '';
  }).trim();
  return { text: cleaned, proposals };
}

function stripHtml(s) {
  return String(s || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function rowsToEntries(values, startRow = 1) {
  const out = [];
  for (let i = 0; i < (values || []).length; i++) {
    const row = values[i];
    if (Array.isArray(row) && row.some((c) => String(c ?? '').trim() !== '')) {
      const cells = row.map((c) => String(c ?? '').trim());
      out.push({ rowNum: startRow + i, text: cells.slice(0, 26).join(' | ').replace(/(\s*\|\s*)+$/, '') });
    }
  }
  return out;
}

export function diffSheetRows(prevRows, curRows) {
  const prevMap = new Map((prevRows || []).map((r) => [r.rowNum, r.text]));
  const added = [];
  const changed = [];
  for (const r of (curRows || [])) {
    if (!prevMap.has(r.rowNum)) added.push(r);
    else if (prevMap.get(r.rowNum) !== r.text) changed.push({ rowNum: r.rowNum, before: prevMap.get(r.rowNum), after: r.text });
  }
  return { added, changed };
}

function saveAndDiffSheetSnapshot(spreadsheetId, tabName, curRows) {
  const prev = get('SELECT rows_json, created_at FROM sheet_snapshots WHERE spreadsheet_id = ? AND tab_name = ? ORDER BY created_at DESC LIMIT 1', spreadsheetId, tabName);
  const ts = now();
  let diffText = '';
  if (prev) {
    const prevRows = J(prev.rows_json, []);
    const { added, changed } = diffSheetRows(prevRows, curRows);
    const when = new Date(prev.created_at).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
    if (!added.length && !changed.length) {
      diffText = `\n  [Đối chiếu mốc ${when}: chưa phát hiện thay đổi ở các dòng đã đọc]`;
    } else {
      const lines = [];
      if (added.length) lines.push(...added.slice(-8).map((r) => `  + Dòng mới R${r.rowNum}: ${r.text}`));
      if (changed.length) lines.push(...changed.slice(-8).map((c) => `  ~ Dòng đổi R${c.rowNum}: ${c.after}`));
      diffText = `\n  [Đối chiếu mốc ${when}: +${added.length} dòng mới, ${changed.length} dòng thay đổi]\n${lines.join('\n')}`;
    }
  }
  // Lưu mốc mới nếu chưa có mốc nào hoặc đã qua ít nhất 10 phút kể từ mốc gần nhất (để giữ mốc sáng 08:00 cho đối chiếu chiều).
  if (!prev || ts - prev.created_at >= 10 * 60000) {
    run('INSERT INTO sheet_snapshots (spreadsheet_id, tab_name, rows_json, created_at) VALUES (?,?,?,?)',
      spreadsheetId, tabName, JSON.stringify(curRows.slice(0, 60)), ts);
    run('DELETE FROM sheet_snapshots WHERE spreadsheet_id = ? AND tab_name = ? AND id NOT IN (SELECT id FROM sheet_snapshots WHERE spreadsheet_id = ? AND tab_name = ? ORDER BY created_at DESC LIMIT 10)',
      spreadsheetId, tabName, spreadsheetId, tabName);
  }
  return diffText;
}

async function readSheetTabDeep(sid, tab, gridRowCount = 0) {
  const escTab = tab.replace(/'/g, "''");
  const headRes = await composioExecute('GOOGLESHEETS_BATCH_GET', { spreadsheet_id: sid, ranges: [`'${escTab}'!A1:Z25`] });
  const headVals = headRes.data?.valueRanges?.[0]?.values || [];
  const headEntries = rowsToEntries(headVals, 1);
  if (!headEntries.length) return `### Tab "${tab}": (trống)`;

  let tailEntries = [];
  const isSummary = /tổng|cong no|công nợ/i.test(tab);
  // Nếu bảng có nhiều hơn 25 dòng (nhật ký 2025, 2026, Thanh toán 2026…), dò nhanh mốc cuối bằng 1 lệnh batch nhỏ rồi đọc 20 dòng cuối.
  if (!isSummary && headVals.length >= 25 && gridRowCount > 30) {
    try {
      const probes = [50, 100, 200, 350, 500, 750, 1000, 1400, 1800, 2200].filter((n) => n <= gridRowCount);
      if (probes.length) {
        const probeRes = await composioExecute('GOOGLESHEETS_BATCH_GET', {
          spreadsheet_id: sid,
          ranges: probes.map((n) => `'${escTab}'!A${n}:F${n}`),
        });
        const vrs = probeRes.data?.valueRanges || [];
        let lastHit = 25;
        for (let i = 0; i < probes.length; i++) {
          const vals = vrs[i]?.values;
          if (Array.isArray(vals) && vals.length && vals[0]?.some((c) => String(c ?? '').trim() !== '')) lastHit = probes[i];
        }
        const tailStart = Math.max(26, lastHit - 5);
        const tailEnd = Math.min(gridRowCount, tailStart + 34);
        const tailRes = await composioExecute('GOOGLESHEETS_BATCH_GET', {
          spreadsheet_id: sid,
          ranges: [`'${escTab}'!A${tailStart}:Z${tailEnd}`],
        });
        tailEntries = rowsToEntries(tailRes.data?.valueRanges?.[0]?.values || [], tailStart).slice(-20);
      }
    } catch {}
  }

  const allEntries = tailEntries.length ? [...headEntries.slice(0, 12), ...tailEntries] : headEntries;
  const diffText = saveAndDiffSheetSnapshot(sid, tab, allEntries);
  const fmt = (r) => `R${r.rowNum}: ${r.text}`;
  if (tailEntries.length) {
    return `### Tab "${tab}" (tiêu đề + ${tailEntries.length} dòng cuối gần nhất đến R${tailEntries.at(-1).rowNum})\n${headEntries.slice(0, 8).map(fmt).join('\n')}\n…\n${tailEntries.map(fmt).join('\n')}${diffText}`;
  }
  return `### Tab "${tab}" (${headEntries.length} dòng có dữ liệu)\n${headEntries.map(fmt).join('\n')}${diffText}`;
}

export function needsComposioContext(text) {
  const t = String(text || '');
  return /\b(gmail|email|mail|hộp thư|thư mới|google\s*sheets?|sheets?|bảng tính|google\s*drive|drive|google\s*calendar|calendar|lịch họp)\b/i.test(t)
    || /docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9-_]+/.test(t);
}

// Tự động đọc dữ liệu thật từ Composio (Gmail, Google Sheets, Google Drive, Google Calendar) để cấp ngữ cảnh cho AI trong Chat.
export async function composioChatContext(text, threadText = '') {
  const t = String(text || '');
  const wantGmail = /\b(gmail|email|mail|hộp thư|thư mới)\b/i.test(t);
  const extractSheetIds = (s) => Array.from(new Set(Array.from(String(s || '').matchAll(/docs\.google\.com\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/g), (m) => m[1])));
  let sheetIds = extractSheetIds(t);
  const wantSheets = sheetIds.length > 0 || /\b(google\s*sheets?|sheets?|bảng tính)\b/i.test(t);
  if (wantSheets && !sheetIds.length && threadText) sheetIds = extractSheetIds(threadText);
  sheetIds = sheetIds.slice(0, 2);
  const wantDrive = /\b(google\s*drive|drive)\b/i.test(t);
  const wantCal = /\b(google\s*calendar|calendar|lịch họp)\b/i.test(t);
  if (!wantGmail && !wantSheets && !wantDrive && !wantCal) return '';
  if (!readSecrets().COMPOSIO_API_KEY || !canRead(config('composio').level)) return '';

  let accs = [];
  try { accs = await composioAccounts(); } catch { return ''; }
  const has = (tk) => accs.some((a) => a.toolkit === tk && a.status === 'ACTIVE');
  const sections = [];

  if (wantGmail && has('gmail')) {
    try {
      const r = await composioExecute('GMAIL_FETCH_EMAILS', { query: 'newer_than:2d', max_results: 10 });
      const rawMsgs = r.data?.messages || r.data?.results?.[0]?.response?.data?.messages || r.data?.results?.[0]?.response?.data_preview?.messages || [];
      const msgs = rawMsgs.filter((m) => m && typeof m === 'object' && (m.sender || m.from || m.subject || m.messageText));
      if (msgs.length) {
        const lines = msgs.slice(0, 10).map((m) => {
          const ts = m.messageTimestamp || m.date || '';
          const from = m.sender || m.from || '(không rõ)';
          const sub = m.subject || '(không tiêu đề)';
          const body = stripHtml(m.preview?.body || m.snippet || m.messageText || '').slice(0, 220);
          return `- [${ts}] Từ: ${from} | Tiêu đề: ${sub}${body ? ` | Trích: ${body}` : ''}`;
        });
        sections.push(`## Gmail (2 ngày gần đây — ${msgs.length} thư)\n${lines.join('\n')}`.slice(0, 4500));
      } else {
        sections.push('## Gmail (2 ngày gần đây)\nKhông có email mới trong 2 ngày qua.');
      }
    } catch (e) {
      sections.push(`## Gmail\nKhông đọc được Gmail qua Composio: ${e.message}`);
    }
  }

  if (wantSheets && has('googlesheets') && sheetIds.length) {
    for (const sid of sheetIds) {
      try {
        const info = await composioExecute('GOOGLESHEETS_GET_SPREADSHEET_INFO', { spreadsheet_id: sid });
        const title = info.data?.properties?.title || sid;
        const sheetsMeta = (info.data?.sheets || []).map((s) => ({ title: s.properties?.title, rows: s.properties?.gridProperties?.rowCount || 0 })).filter((s) => s.title);
        const allTabs = sheetsMeta.map((s) => s.title);
        const low = `${t}\n${threadText}`.toLowerCase();
        const matched = sheetsMeta.filter((s) => {
          const tl = s.title.toLowerCase();
          return low.includes(tl) || (/công nợ tổng/i.test(tl) && /công nợ tổng/i.test(low));
        });
        const pickedTabs = (matched.length ? matched : sheetsMeta).slice(0, 4);
        const tabBlocks = await Promise.all(pickedTabs.map(async (s) => {
          try { return await readSheetTabDeep(sid, s.title, s.rows); }
          catch (e) { return `### Tab "${s.title}": lỗi đọc (${e.message})`; }
        }));
        sections.push(`## Google Sheets: ${title} (ID: ${sid} · tất cả tab: ${allTabs.join(', ')})\n${tabBlocks.join('\n\n')}`.slice(0, 15000));
      } catch (e) {
        sections.push(`## Google Sheets (${sid})\nKhông đọc được bảng tính qua Composio: ${e.message}`);
      }
    }
    if (config('composio').level === 'approve') {
      sections.push(`## Quyền ghi Google Sheets (qua Phê duyệt của Giám đốc)\nBạn CÓ THỂ đề xuất thêm dòng hoặc cập nhật ô trực tiếp vào Google Sheets trên (chỉ khi có dữ liệu rõ ràng cần ghi) bằng cách thêm ở CUỐI câu trả lời một khối:\n\`\`\`sheets-ghi\n[{"action":"append","spreadsheetId":"${sheetIds[0]}","range":"'Tên Tab'!A:Z","summary":"Mô tả ngắn","values":[["Giá trị cột A","Giá trị cột B"]]}]\n\`\`\`\n(Dùng "action":"update" và range cụ thể như "'2026'!S10:U10" nếu sửa ô có sẵn). AI Hub sẽ tự động tách khối này thành phiếu trong mục Phê duyệt để Giám đốc bấm duyệt 1 chạm và ghi thẳng lên Google Sheets — tuyệt đối không ghi nếu chưa đủ dữ liệu chắc chắn.`);
    }
  }

  if (wantDrive && has('googledrive')) {
    try {
      const r = await composioExecute('GOOGLEDRIVE_FIND_FILE', { pageSize: 15 });
      const files = r.data?.files || [];
      if (files.length) {
        sections.push(`## Google Drive (gần đây)\n${files.slice(0, 15).map((f) => `- ${f.name} (${f.mimeType || ''}, sửa ${f.modifiedTime || ''})`).join('\n')}`);
      }
    } catch {}
  }

  if (wantCal) {
    if (has('googlecalendar')) {
      try {
        const timeMin = new Date(Date.now() - 12 * 3600000).toISOString();
        const timeMax = new Date(Date.now() + 48 * 3600000).toISOString();
        const r = await composioExecute('GOOGLECALENDAR_EVENTS_LIST', { calendarId: 'primary', timeMin, timeMax, singleEvents: true, orderBy: 'startTime', maxResults: 20 });
        const items = r.data?.items || [];
        sections.push(`## Google Calendar (hôm nay & ngày mai)\n${items.length ? items.map((ev) => `- [${ev.start?.dateTime || ev.start?.date || ''}] ${ev.summary || '(không tên)'}`).join('\n') : 'Không có sự kiện nào.'}`);
      } catch (e) {
        sections.push(`## Google Calendar\nKhông đọc được lịch qua Composio: ${e.message}`);
      }
    } else {
      sections.push('## Google Calendar\nChưa kết nối tài khoản Google Calendar trong AI Hub (vào Kết nối → Composio → bấm Kết nối Google Calendar).');
    }
  }

  if (!sections.length) return '';
  return `\n\n[Dữ liệu thật đọc trực tiếp từ Composio (Gmail / Google Sheets / Drive / Calendar) do AI Hub vừa lấy lúc ${new Date().toLocaleTimeString('vi-VN')}]:\n${sections.join('\n\n')}`;
}

// ---------------------------------------------------------------- GitHub (gh CLI hoặc Personal Access Token)
let ghCache = { at: 0, data: null };
function execGh(args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile('gh', args, { timeout: 15000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message || 'Lỗi gh CLI').trim()));
      resolve(stdout);
    });
    if (input !== undefined) { child.stdin.write(input); child.stdin.end(); }
  });
}

async function ghApi(endpoint, { method = 'GET', body } = {}) {
  const token = readSecrets().GITHUB_TOKEN;
  if (token) {
    const r = await fetch(`https://api.github.com${endpoint}`, {
      method,
      headers: { authorization: `Bearer ${token}`, accept: 'application/vnd.github+json', 'user-agent': 'ai-hub-online', ...(body ? { 'content-type': 'application/json' } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j?.message || `GitHub HTTP ${r.status}`);
    return j;
  }
  const args = ['api', endpoint, '-X', method];
  if (body) args.push('--input', '-');
  const out = await execGh(args, body ? JSON.stringify(body) : undefined);
  return out.trim() ? JSON.parse(out) : {};
}

async function githubStatus(force = false) {
  const cfg = config('github');
  const hasToken = !!readSecrets().GITHUB_TOKEN;
  if (!canRead(cfg.level)) return { ...cfg, configured: hasToken, source: hasToken ? 'token' : null, user: null, repos: [], error: null };
  if (!force && ghCache.data && Date.now() - ghCache.at < 30000) return { ...cfg, ...ghCache.data };
  try {
    const u = await ghApi('/user');
    const reposRaw = await ghApi('/user/repos?sort=updated&per_page=30&affiliation=owner,collaborator,organization_member');
    const repos = (Array.isArray(reposRaw) ? reposRaw : []).map((r) => ({
      fullName: r.full_name, private: !!r.private, defaultBranch: r.default_branch, url: r.html_url, updatedAt: r.updated_at, description: r.description || '',
    }));
    const data = {
      configured: true,
      source: hasToken ? 'token' : 'gh_cli',
      user: { login: u.login, name: u.name || u.login, url: u.html_url },
      repos,
      error: null,
    };
    ghCache = { at: Date.now(), data };
    return { ...cfg, ...data };
  } catch (e) {
    const msg = /ENOENT|not recognized/i.test(e.message) ? 'Chưa cài gh CLI và chưa nhập GitHub Token' : e.message;
    const data = { configured: hasToken, source: hasToken ? 'token' : null, user: null, repos: [], error: msg };
    ghCache = { at: Date.now(), data };
    return { ...cfg, ...data };
  }
}

export async function githubRepoOverview(repo) {
  const lvl = config('github').level;
  if (!canRead(lvl)) throw new Error('Kết nối GitHub đang tắt');
  const name = String(repo || config('github').defaultRepo || '').trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(name)) throw new Error('Tên repository không hợp lệ (dạng owner/repo)');
  const [info, issues, prs] = await Promise.all([
    ghApi(`/repos/${name}`),
    ghApi(`/repos/${name}/issues?state=open&per_page=10`),
    ghApi(`/repos/${name}/pulls?state=open&per_page=10`),
  ]);
  return {
    fullName: info.full_name,
    url: info.html_url,
    defaultBranch: info.default_branch,
    private: !!info.private,
    stars: info.stargazers_count || 0,
    openIssues: (Array.isArray(issues) ? issues : []).filter((i) => !i.pull_request).map((i) => ({ number: i.number, title: i.title, url: i.html_url, user: i.user?.login })),
    openPrs: (Array.isArray(prs) ? prs : []).map((p) => ({ number: p.number, title: p.title, url: p.html_url, user: p.user?.login, branch: p.head?.ref })),
  };
}

export function githubCreateIssue({ repo, title, body }) {
  const lvl = config('github').level;
  if (lvl === 'off' || lvl === 'read') throw new Error(`GitHub đang ở mức "${lvl}" — không được tạo issue`);
  const name = String(repo || config('github').defaultRepo || '').trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(name)) throw new Error('Tên repository không hợp lệ (dạng owner/repo)');
  if (!String(title || '').trim()) throw new Error('Cần tiêu đề issue');
  const id = O.requestApproval(null, null, 'connector', `Tạo GitHub Issue trên ${name}: "${String(title).trim().slice(0, 80)}"`,
    { connector: 'github', action: 'createIssue', summary: `Tạo GitHub Issue trên ${name}`, args: { repo: name, title: String(title).trim(), body: String(body || '') } });
  return { executed: false, approvalId: id };
}

// ---------------------------------------------------------------- Phê duyệt → thực thi
O.onApproval(async (phase, a) => {
  if (phase === 'requested' && a.kind !== 'connector' && config('zalo').notifyApprovals) notifyOwners(`[AI Hub] Cần phê duyệt: ${a.title}`);
  if (phase !== 'decided' || a.kind !== 'connector') return;
  const d = J(a.detail, {});
  if (a.status !== 'approved') {
    if (d.connector === 'zalo-personal' && d.action === 'createPoll') ZPOLL.onPollApprovalDecided(a.id, 'rejected');
    CHAT.post('connectors', 'system', `Đã từ chối: ${d.summary || a.title}`);
    return;
  }
  try {
    if (d.connector === 'zalo' && d.action === 'sendMessage') {
      if (!['approve', 'auto_owner'].includes(config('zalo').level) ||
        !get('SELECT 1 FROM zalo_contacts WHERE chat_id = ?', d.args.chat_id))
        throw new Error('Quyền gửi Zalo hoặc người nhận đã thay đổi');
      await zaloSendNow(d.args.chat_id, d.args.text);
    }
    else if (d.connector === 'zalo-personal' && d.action === 'sendMessage') await ZP.sendNow(d.args);
    else if (d.connector === 'zalo-personal' && d.action === 'createPoll') {
      const poll = await ZP.createPollNow(d.args);
      ZPOLL.onPollApprovalDecided(a.id, 'approved', poll);
    }
    else if (d.connector === 'composio') await composioExecuteNow(d.action, d.args);
    else if (d.connector === 'github' && d.action === 'createIssue') {
      if (config('github').level !== 'approve') throw new Error('Quyền GitHub đã thay đổi');
      const res = await ghApi(`/repos/${d.args.repo}/issues`, { method: 'POST', body: { title: d.args.title, body: d.args.body || '' } });
      audit(null, null, 'system', 'github.create_issue', { repo: d.args.repo, number: res.number });
    }
    else if (d.connector === 'github' && d.action === 'createPr') {
      if (config('github').level !== 'approve') throw new Error('Quyền GitHub đã thay đổi');
      const res = await ghApi(`/repos/${d.args.repo}/pulls`, {
        method: 'POST',
        body: { title: d.args.title, body: d.args.body || '', head: d.args.head, base: d.args.base || 'main' },
      });
      audit(null, null, 'system', 'github.create_pr', { repo: d.args.repo, number: res.number });
    }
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
  const zcfg = config('zalo');
  const ccfg = config('composio');
  const contacts = all('SELECT * FROM zalo_contacts ORDER BY last_at DESC LIMIT 50');
  let accounts = null, cxError = null;
  if (s.COMPOSIO_API_KEY) { try { accounts = await composioAccounts(); } catch (e) { cxError = e.message; } }
  const github = await githubStatus();
  return {
    levels: LEVELS,
    zalo: {
      configured: !!s.ZALO_BOT_TOKEN, ...zcfg, bot: zstate.bot, polling: zstate.polling, lastReceivedAt: zstate.lastReceivedAt,
      lastError: zstate.lastError, lastPollAt: zstate.lastPollAt,
      contacts,
    },
    composio: { configured: !!s.COMPOSIO_API_KEY, ...ccfg, accounts, error: cxError },
    github,
  };
}

export async function configure(name, { secret, config: patch }) {
  if (!['zalo', 'composio', 'github'].includes(name)) throw new Error('Kết nối không hợp lệ');
  if (patch) {
    if (patch.level && !LEVELS.includes(patch.level)) throw new Error('Mức quyền không hợp lệ');
    if (name !== 'zalo' && patch.level === 'auto_owner') throw new Error(`${name} không có mức tự gửi`);
    const allowed = name === 'zalo'
      ? ['level', 'notifyApprovals', 'notifyProjects']
      : name === 'github'
        ? ['level', 'defaultRepo']
        : ['level', 'userId', 'authConfigs'];
    saveConfig(name, Object.fromEntries(Object.entries(patch).filter(([k]) => allowed.includes(k))));
  }
  if (secret !== undefined) {
    const keyName = name === 'zalo' ? 'ZALO_BOT_TOKEN' : name === 'github' ? 'GITHUB_TOKEN' : 'COMPOSIO_API_KEY';
    writeSecret(keyName, String(secret).trim());
  }
  if (name === 'github') ghCache = { at: 0, data: null };
  if (name === 'composio') cxMcpCache = { at: 0, accounts: null };
  audit(null, null, 'user', 'connector.configure', { name, level: patch?.level, secretChanged: secret !== undefined });
  if (name === 'zalo') await zaloRestart();
  return status();
}

export function setOwner(chatId, owner) {
  const c = config('zalo');
  const contact = get('SELECT * FROM zalo_contacts WHERE chat_id = ?', chatId);
  if (!contact) throw new Error('Chưa có chat này — hãy nhắn cho bot trước');
  if (owner && String(contact.chat_type).toLowerCase() !== 'private') throw new Error('Chỉ chọn chat riêng làm chủ bot');
  const owners = c.owners.filter((o) => o.id !== chatId);
  if (owner) owners.push({ id: chatId, name: contact.name });
  saveConfig('zalo', { owners });
  audit(null, null, 'user', 'zalo.owner', { chatId, owner: !!owner });
  return status();
}

export const start = () => { zaloRestart().catch(() => {}); ZP.start(); };
