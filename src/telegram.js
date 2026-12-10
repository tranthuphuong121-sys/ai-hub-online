// Telegram Bot 2 chiều (Node thuần, không cần thư viện ngoài):
// - Tự động gửi báo cáo Lịch hẹn (08:00 / 13:30) và thông báo Phê duyệt mới thẳng vào Telegram trên điện thoại.
// - Chủ nhân nhắn trên Telegram -> AI Hub ở máy tính tự xử lý và trả lời ngược lại Telegram.
import { readSecrets, writeSecret } from './config.js';
import { get, run, J, events, audit, emit } from './db.js';
import * as CHAT from './chat.js';
import * as R from './registry.js';
import * as SCHED from './schedules.js';
import * as O from './orchestrator.js';

const DEF = { enabled: true, ownerChatId: '', notifySchedules: true, notifyApprovals: true };
const state = { bot: null, polling: false, lastError: null, offset: 0, contacts: new Map(), ctrl: null };
const pendingReplies = new Map(); // sourceId -> tgChatId

export function config() {
  return { ...DEF, ...J(get('SELECT value FROM settings WHERE key = ?', 'connector:telegram')?.value, {}) };
}

export function saveConfig({ secret, config: patch } = {}) {
  if (secret !== undefined) writeSecret('TELEGRAM_BOT_TOKEN', String(secret || '').trim());
  if (patch && typeof patch === 'object') {
    const cur = config();
    const next = {
      enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
      ownerChatId: patch.ownerChatId !== undefined ? String(patch.ownerChatId || '').trim() : cur.ownerChatId,
      notifySchedules: patch.notifySchedules !== undefined ? Boolean(patch.notifySchedules) : cur.notifySchedules,
      notifyApprovals: patch.notifyApprovals !== undefined ? Boolean(patch.notifyApprovals) : cur.notifyApprovals,
    };
    run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'connector:telegram', JSON.stringify(next));
  }
  audit(null, null, 'user', 'telegram.configure', {});
  restart().catch(() => {});
  return status();
}

async function tgCall(method, body = null, timeoutMs = 15000) {
  const token = readSecrets().TELEGRAM_BOT_TOKEN;
  if (!token) throw new Error('Chưa nhập TELEGRAM_BOT_TOKEN');
  const r = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/${method}`, {
    method: body ? 'POST' : 'GET',
    headers: body ? { 'content-type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.description || `Telegram HTTP ${r.status}`);
  return j.result;
}

export async function sendMessage(chatId, text, replyMarkup = null) {
  const cid = String(chatId || '').trim();
  if (!cid) return;
  const full = String(text || '').trim();
  if (!full) return;
  // Telegram giới hạn 4096 ký tự mỗi tin -> tự chia đoạn gọn nếu báo cáo dài; đính kèm nút bấm ở đoạn cuối.
  for (let i = 0; i < full.length; i += 3800) {
    const isLast = i + 3800 >= full.length;
    const payload = { chat_id: cid, text: full.slice(i, i + 3800) };
    if (isLast && replyMarkup) payload.reply_markup = replyMarkup;
    await tgCall('sendMessage', payload);
  }
}

async function handleCallbackQuery(cq) {
  const chatId = String(cq?.message?.chat?.id || cq?.from?.id || '');
  const data = String(cq?.data || '');
  const c = config();
  if (!c.ownerChatId || c.ownerChatId !== chatId) {
    await tgCall('answerCallbackQuery', { callback_query_id: cq.id, text: 'Không có quyền thực hiện' }).catch(() => {});
    return;
  }
  const m = /^ap:(approve|reject):(\d+)$/.exec(data);
  if (m) {
    const [, decision, idStr] = m;
    const id = Number(idStr);
    try {
      await O.decideApproval(id, decision, 'Xác nhận qua nút bấm Telegram');
      const lbl = decision === 'approve' ? `✅ Đã phê duyệt mục #${id}` : `❌ Đã từ chối mục #${id}`;
      await tgCall('answerCallbackQuery', { callback_query_id: cq.id, text: lbl }).catch(() => {});
      await sendMessage(chatId, `${lbl} ngay từ Telegram!`).catch(() => {});
    } catch (e) {
      await tgCall('answerCallbackQuery', { callback_query_id: cq.id, text: `Lỗi: ${e.message}` }).catch(() => {});
      await sendMessage(chatId, `Không thể xử lý mục #${id}: ${e.message}`).catch(() => {});
    }
  }
}

export async function notifyOwner(text) {
  const c = config();
  if (!c.enabled || !c.ownerChatId || !readSecrets().TELEGRAM_BOT_TOKEN) return false;
  try { await sendMessage(c.ownerChatId, text); return true; } catch { return false; }
}

async function handleMessage(msg) {
  const chatId = String(msg?.chat?.id || '');
  const text = String(msg?.text || '').trim();
  if (!chatId || !text) return;
  const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || chatId;
  state.contacts.set(chatId, { chatId, name, username: msg.from?.username || '', lastAt: Date.now() });
  emit('connector', { name: 'telegram' });

  const c = config();
  if (text.startsWith('/start')) {
    await sendMessage(chatId, `Xin chào ${name}! Đây là bot AI Hub Online.\nMã Chat ID của bạn là: ${chatId}\n${c.ownerChatId === chatId ? 'Tài khoản này đã được đặt làm Chủ nhân — bạn có thể nhắn trực tiếp để ra lệnh cho đội AI.' : 'Hãy vào mục Kết nối → Telegram Bot trên AI Hub để chọn bạn làm Chủ nhân.'}`).catch(() => {});
    return;
  }
  if (!c.ownerChatId || c.ownerChatId !== chatId) {
    await sendMessage(chatId, `AI Hub chưa cấp quyền cho Chat ID ${chatId}. Hãy đặt làm Chủ nhân trong Kết nối → Telegram Bot.`).catch(() => {});
    return;
  }
  if (text === '/trangthai') {
    const ready = R.listAgents().filter((a) => R.isUsable(a) && a.kind !== 'manual').map((a) => a.name);
    const scheds = SCHED.listSchedules().filter((s) => s.enabled).length;
    const pend = get("SELECT COUNT(*) n FROM approvals WHERE status = 'pending'")?.n || 0;
    await sendMessage(chatId, `Trạng thái AI Hub:\n- AI sẵn sàng (${ready.length}): ${ready.join(', ') || 'chưa có'}\n- Lịch hẹn đang bật: ${scheds}\n- Mục chờ phê duyệt: ${pend}`).catch(() => {});
    return;
  }
  try {
    const res = CHAT.send('general', text, { via: 'telegram', tgChatId: chatId });
    if (res?.id) pendingReplies.set(res.id, chatId);
  } catch (e) {
    await sendMessage(chatId, `Lỗi xử lý yêu cầu: ${e.message}`).catch(() => {});
  }
}

async function pollLoop(ctrl) {
  state.polling = true;
  emit('connector', { name: 'telegram' });
  while (!ctrl.signal.aborted) {
    try {
      const token = readSecrets().TELEGRAM_BOT_TOKEN;
      if (!token || !config().enabled) break;
      const r = await fetch(`https://api.telegram.org/bot${encodeURIComponent(token)}/getUpdates?timeout=25&offset=${state.offset}`, { signal: ctrl.signal });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.description || `HTTP ${r.status}`);
      state.lastError = null;
      for (const u of (j.result || [])) {
        state.offset = Math.max(state.offset, (u.update_id || 0) + 1);
        if (u.message) await handleMessage(u.message);
        if (u.callback_query) await handleCallbackQuery(u.callback_query);
      }
    } catch (e) {
      if (ctrl.signal.aborted) break;
      state.lastError = e.message;
      emit('connector', { name: 'telegram' });
      await new Promise((res) => setTimeout(res, 5000));
    }
  }
  state.polling = false;
  emit('connector', { name: 'telegram' });
}

export function stop() {
  try { state.ctrl?.abort(); } catch {}
  state.ctrl = null;
  state.polling = false;
}

export async function restart() {
  stop();
  state.bot = null;
  state.lastError = null;
  const token = readSecrets().TELEGRAM_BOT_TOKEN;
  if (!token || !config().enabled) { emit('connector', { name: 'telegram' }); return; }
  try {
    state.bot = await tgCall('getMe', null, 10000);
    state.ctrl = new AbortController();
    pollLoop(state.ctrl).catch(() => {});
  } catch (e) {
    state.lastError = e.message;
  }
  emit('connector', { name: 'telegram' });
}

let hooked = false;
export function start() {
  if (!hooked) {
    hooked = true;
    events.on('event', (ev) => {
      const c = config();
      if (!c.enabled || !c.ownerChatId || !readSecrets().TELEGRAM_BOT_TOKEN) return;
      if (ev.type === 'chat' && ev.id && ev.author && ev.author !== 'user' && ev.author !== 'system') {
        const row = get('SELECT id, channel, author, content, meta FROM chats WHERE id = ?', ev.id);
        if (!row) return;
        const meta = J(row.meta, {});
        const replyChatId = meta.tgChatId || pendingReplies.get(meta.sourceId);
        if (replyChatId) {
          pendingReplies.delete(meta.sourceId);
          sendMessage(replyChatId, `[${R.getAgent(row.author)?.name || row.author}]\n${row.content}`).catch(() => {});
        } else if (c.notifySchedules && String(row.channel || '').startsWith('thread:sched_')) {
          const title = meta.scheduleTitle || 'Báo cáo Lịch hẹn';
          sendMessage(c.ownerChatId, `📅 [${title}]\n${row.content}`).catch(() => {});
        }
      }
      if (ev.type === 'notification' && ev.telegram && ev.title) {
        sendMessage(c.ownerChatId, `${ev.title}\n${ev.body || ''}`).catch(() => {});
      }
      if (ev.type === 'approval' && c.notifyApprovals && !ev.decided) {
        const ap = ev.id
          ? get("SELECT id, title FROM approvals WHERE id = ? AND status = 'pending'", ev.id)
          : get("SELECT id, title FROM approvals WHERE status = 'pending' ORDER BY id DESC LIMIT 1");
        if (ap) {
          sendMessage(c.ownerChatId, `🔔 AI Hub có mục chờ phê duyệt #${ap.id}:\n${ap.title}`, {
            inline_keyboard: [[
              { text: '✅ Phê duyệt', callback_data: `ap:approve:${ap.id}` },
              { text: '❌ Từ chối', callback_data: `ap:reject:${ap.id}` },
            ]],
          }).catch(() => {});
        }
      }
    });
  }
  restart().catch(() => {});
}

export function status() {
  const c = config();
  return {
    ...c,
    configured: Boolean(readSecrets().TELEGRAM_BOT_TOKEN),
    bot: state.bot ? { id: state.bot.id, username: state.bot.username, name: state.bot.first_name } : null,
    polling: state.polling,
    lastError: state.lastError,
    contacts: [...state.contacts.values()].sort((a, b) => b.lastAt - a.lastAt).slice(0, 15),
  };
}
