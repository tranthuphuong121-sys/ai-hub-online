// Tự động gom tin nhắn Zalo cá nhân & Chat AI Hub theo ngày và đẩy thẳng lên Google Sheets trên Drive (mỗi ngày 1 tab hoặc 1 file mới).
import { all, audit, get, J, now, run } from './db.js';
import * as INT from './integrations.js';
import * as ZP from './zalo-personal.js';

const HEADER_ROW = ['Nguồn', 'Thời gian', 'Nhóm / Hội thoại', 'Người gửi', 'Nội dung'];

export function formatDayInfo(dateInput = new Date()) {
  const d = typeof dateInput === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateInput.trim())
    ? new Date(`${dateInput.trim()}T00:00:00`)
    : new Date(dateInput);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const start = new Date(y, d.getMonth(), d.getDate(), 0, 0, 0, 0).getTime();
  const end = new Date(y, d.getMonth(), d.getDate(), 23, 59, 59, 999).getTime();
  return {
    isoDate: `${y}-${m}-${day}`,
    tabName: `${day}-${m}-${y}`,
    startMs: start,
    endMs: end,
  };
}

function fmtHm(ts) {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export async function collectDailyMessages({
  date,
  sources = ['zalo', 'chat'],
  zaloSinceMs = 0,
  chatSinceMs = 0,
  threadNames = null,
} = {}) {
  const info = formatDayInfo(date);
  const wantZalo = sources.includes('zalo');
  const wantChat = sources.includes('chat');
  const items = [];

  if (wantZalo) {
    const minTs = Math.max(info.startMs, Number(zaloSinceMs) || 0);
    const zRows = all(
      'SELECT msg_id, thread_id, thread_type, sender_name, content, ts FROM zalo_personal_msgs WHERE ts >= ? AND ts <= ? ORDER BY ts ASC',
      minTs,
      info.endMs,
    );
    let nameMap = threadNames instanceof Map ? threadNames : null;
    if (!nameMap && zRows.length) {
      const thList = await ZP.threads().catch(() => []);
      nameMap = new Map(thList.map((t) => [t.id, t.name]));
    }
    for (const r of zRows) {
      const text = String(r.content || '').trim();
      if (!text) continue;
      const room = nameMap?.get(r.thread_id) || (r.thread_type === 1 ? `Nhóm ${r.thread_id}` : r.sender_name || r.thread_id || 'Zalo');
      items.push({
        source: 'Zalo cá nhân',
        ts: Number(r.ts),
        room,
        sender: String(r.sender_name || '').trim() || 'Thành viên',
        content: text.slice(0, 4000),
      });
    }
  }

  if (wantChat) {
    const minTs = Math.max(info.startMs, Number(chatSinceMs) || 0);
    const cRows = all(
      "SELECT id, channel, author, content, created_at FROM chats WHERE created_at >= ? AND created_at <= ? AND channel != 'connectors' AND author != 'system' ORDER BY created_at ASC",
      minTs,
      info.endMs,
    );
    const threadTitles = new Map(
      all('SELECT id, title FROM chat_threads').map((t) => [`thread:${t.id}`, t.title]),
    );
    for (const r of cRows) {
      const text = String(r.content || '').trim();
      if (!text) continue;
      const ch = String(r.channel || '');
      const room = ch === 'general'
        ? 'Chat chung'
        : ch === 'council'
          ? 'Phòng tranh luận'
          : (threadTitles.get(ch) || (ch.startsWith('agent:') ? `Chat riêng (${ch.slice(6)})` : ch));
      const sender = r.author === 'user' ? 'Bạn' : String(r.author || 'AI');
      items.push({
        source: 'Chat AI Hub',
        ts: Number(r.created_at),
        room,
        sender,
        content: text.slice(0, 4000),
      });
    }
  }

  items.sort((a, b) => a.ts - b.ts);
  const rows = items.map((x) => [x.source, fmtHm(x.ts), x.room, x.sender, x.content]);
  return {
    ...info,
    rows,
    zaloMaxTs: items.filter((x) => x.source === 'Zalo cá nhân').reduce((m, x) => Math.max(m, x.ts), 0),
    chatMaxTs: items.filter((x) => x.source === 'Chat AI Hub').reduce((m, x) => Math.max(m, x.ts), 0),
  };
}

function extractSpreadsheetId(raw) {
  const s = String(raw || '').trim();
  const m = /\/spreadsheets\/d\/([a-zA-Z0-9_-]{10,})/.exec(s);
  return m ? m[1] : (/^[a-zA-Z0-9_-]{10,}$/.test(s) ? s : '');
}

function getSyncState() {
  return J(get("SELECT value FROM settings WHERE key = 'daily_sheets_state'")?.value, {});
}
function saveSyncState(st) {
  run(
    "INSERT INTO settings (key, value) VALUES ('daily_sheets_state', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
    JSON.stringify(st),
  );
}

async function createNewSpreadsheet(title, execNow) {
  const res = await execNow('GOOGLESHEETS_CREATE_GOOGLE_SHEET1', { title });
  const sid = res?.spreadsheetId || res?.spreadsheet_id || res?.data?.spreadsheetId || res?.data?.spreadsheet_id || res?.id || '';
  if (!sid) throw new Error('Không lấy được mã file Google Sheets vừa tạo');
  return sid;
}

async function ensureTabExists(spreadsheetId, tabName, execRead, execNow) {
  const info = await execRead('GOOGLESHEETS_GET_SHEET_NAMES', { spreadsheet_id: spreadsheetId });
  const names = info?.data?.sheet_names || info?.data?.sheets || [];
  if (Array.isArray(names) && names.includes(tabName)) return { created: false };
  try {
    await execNow('GOOGLESHEETS_ADD_SHEET', { spreadsheet_id: spreadsheetId, title: tabName });
  } catch {
    await execNow('GOOGLESHEETS_BATCH_UPDATE', {
      spreadsheet_id: spreadsheetId,
      requests: [{ addSheet: { properties: { title: tabName } } }],
    });
  }
  return { created: true };
}

export async function pushDailyMessagesToSheets(options = {}, deps = {}) {
  const execRead = deps.execRead || INT.composioExecute;
  const execNow = deps.execNow || INT.composioExecuteNow;
  const mode = options.mode === 'file_per_day' ? 'file_per_day' : 'tab_per_day';
  const sources = Array.isArray(options.sources) && options.sources.length ? options.sources : ['zalo', 'chat'];
  const day = formatDayInfo(options.date);
  const state = getSyncState();
  const dayKey = `${day.isoDate}:${mode}`;
  const prevDay = state.days?.[dayKey] || {};

  const collected = await collectDailyMessages({
    date: day.isoDate,
    sources,
    zaloSinceMs: options.forceAll ? 0 : (prevDay.zaloMaxTs ? prevDay.zaloMaxTs + 1 : 0),
    chatSinceMs: options.forceAll ? 0 : (prevDay.chatMaxTs ? prevDay.chatMaxTs + 1 : 0),
    threadNames: deps.threadNames,
  });

  if (!collected.rows.length) {
    return {
      ok: true,
      skipped: true,
      count: 0,
      date: day.isoDate,
      tabName: day.tabName,
      message: `Không có tin nhắn mới trong ngày ${day.tabName}`,
    };
  }

  let sid = extractSpreadsheetId(options.urlOrId || options.spreadsheetId);
  let tabName = day.tabName;
  let needHeader = false;

  if (mode === 'file_per_day') {
    sid = prevDay.spreadsheetId || sid;
    if (!sid) {
      const fileTitle = `${String(options.fileTitle || 'AI Hub - Tin nhắn ngày').trim()} ${day.tabName}`;
      sid = await createNewSpreadsheet(fileTitle, execNow);
      needHeader = true;
    }
    const info = await execRead('GOOGLESHEETS_GET_SHEET_NAMES', { spreadsheet_id: sid }).catch(() => null);
    const names = info?.data?.sheet_names || info?.data?.sheets || [];
    tabName = (Array.isArray(names) && names[0]) || 'Sheet1';
  } else {
    if (!sid) sid = state.defaultSpreadsheetId || '';
    if (!sid) {
      sid = await createNewSpreadsheet(String(options.fileTitle || 'AI Hub - Nhật ký tin nhắn').trim(), execNow);
      state.defaultSpreadsheetId = sid;
    }
    const tabRes = await ensureTabExists(sid, tabName, execRead, execNow);
    needHeader = tabRes.created || !prevDay.headerWritten;
  }

  const values = needHeader ? [HEADER_ROW, ...collected.rows] : collected.rows;
  for (let i = 0; i < values.length; i += 200) {
    await execNow('GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND', {
      spreadsheetId: sid,
      range: `'${tabName}'!A:E`,
      valueInputOption: 'USER_ENTERED',
      values: values.slice(i, i + 200),
    });
  }

  state.days = {
    ...(state.days || {}),
    [dayKey]: {
      spreadsheetId: sid,
      tabName,
      headerWritten: true,
      zaloMaxTs: Math.max(prevDay.zaloMaxTs || 0, collected.zaloMaxTs || 0),
      chatMaxTs: Math.max(prevDay.chatMaxTs || 0, collected.chatMaxTs || 0),
      lastSyncAt: now(),
      totalRows: (prevDay.totalRows || 0) + collected.rows.length,
    },
  };
  saveSyncState(state);
  audit(null, null, 'system', 'daily_sheets.push', {
    date: day.isoDate,
    spreadsheetId: sid,
    tabName,
    rows: collected.rows.length,
  });

  return {
    ok: true,
    count: collected.rows.length,
    date: day.isoDate,
    spreadsheetId: sid,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${sid}`,
    tabName,
  };
}

export function dailySheetsStatus() {
  const state = getSyncState();
  const days = Object.entries(state.days || {})
    .map(([k, v]) => ({ key: k, ...v }))
    .sort((a, b) => (b.lastSyncAt || 0) - (a.lastSyncAt || 0))
    .slice(0, 10);
  return {
    defaultSpreadsheetId: state.defaultSpreadsheetId || '',
    defaultSpreadsheetUrl: state.defaultSpreadsheetId ? `https://docs.google.com/spreadsheets/d/${state.defaultSpreadsheetId}` : '',
    recent: days,
  };
}
