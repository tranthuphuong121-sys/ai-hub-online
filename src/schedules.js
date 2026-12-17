// Tác vụ định kỳ / Lịch hẹn (Schedules): tự động chạy công việc hàng ngày, hàng tuần, mỗi giờ hoặc theo ngày giờ hẹn.
import { db, all, get, J, run, now, uid, audit, emit } from './db.js';
import * as CHAT from './chat.js';
import * as O from './orchestrator.js';
import * as ZPOLL from './zalo-polls.js';
import * as DAILY_SHEETS from './daily-sheets.js';

db.exec(`CREATE TABLE IF NOT EXISTS chat_threads (id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  prompt TEXT NOT NULL,
  target TEXT DEFAULT 'chat',
  channel TEXT DEFAULT '',
  agent_id TEXT DEFAULT '',
  frequency TEXT NOT NULL,
  time_hm TEXT DEFAULT '08:00',
  days_of_week TEXT DEFAULT '1,2,3,4,5,6,0',
  run_date TEXT DEFAULT '',
  enabled INTEGER DEFAULT 1,
  next_run_at INTEGER,
  last_run_at INTEGER,
  last_status TEXT,
  last_note TEXT,
  run_count INTEGER DEFAULT 0,
  created_at INTEGER,
  updated_at INTEGER
)`);

const VALID_FREQ = new Set(['daily', 'weekly', 'hourly', 'once']);
const VALID_TARGET = new Set(['chat', 'project', 'zalo_poll', 'zalo_sheets_weekly', 'daily_messages_sheets']);

function parseHm(hm) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hm || '08:00').trim());
  const h = m ? Math.min(23, Math.max(0, Number(m[1]))) : 8;
  const min = m ? Math.min(59, Math.max(0, Number(m[2]))) : 0;
  return { h, min, text: `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}` };
}

function parseDays(raw) {
  const arr = (Array.isArray(raw) ? raw : String(raw || '1,2,3,4,5,6,0').split(','))
    .map((x) => Number(String(x).trim()))
    .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
  return [...new Set(arr.length ? arr : [1, 2, 3, 4, 5, 6, 0])];
}

export function computeNextRun(s, fromMs = Date.now()) {
  if (!s.enabled) return null;
  const freq = s.frequency || 'daily';
  if (freq === 'hourly') {
    const d = new Date(fromMs + 60000);
    d.setMinutes(0, 0, 0);
    if (d.getTime() <= fromMs) d.setHours(d.getHours() + 1);
    return d.getTime();
  }
  const { h, min } = parseHm(s.time_hm);
  if (freq === 'once') {
    const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s.run_date || '').trim());
    if (!dm) return null;
    const d = new Date(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]), h, min, 0, 0);
    return d.getTime() > fromMs ? d.getTime() : null;
  }
  if (freq === 'weekly') {
    const days = new Set(parseDays(s.days_of_week));
    for (let offset = 0; offset <= 7; offset++) {
      const d = new Date(fromMs);
      d.setDate(d.getDate() + offset);
      d.setHours(h, min, 0, 0);
      if (d.getTime() > fromMs && days.has(d.getDay())) return d.getTime();
    }
    return null;
  }
  // daily
  const d = new Date(fromMs);
  d.setHours(h, min, 0, 0);
  if (d.getTime() <= fromMs) d.setDate(d.getDate() + 1);
  return d.getTime();
}

export function listSchedules() {
  return all('SELECT * FROM schedules ORDER BY enabled DESC, next_run_at IS NULL, next_run_at ASC, created_at DESC')
    .map((r) => ({ ...r, enabled: !!r.enabled, days: parseDays(r.days_of_week) }));
}

export function getSchedule(id) {
  const r = get('SELECT * FROM schedules WHERE id = ?', id);
  return r ? { ...r, enabled: !!r.enabled, days: parseDays(r.days_of_week) } : null;
}

function normTitle(t) {
  return String(t || '').replace(/^\[Lịch hẹn\]\s*/i, '').trim().replace(/\s+/g, ' ').toLowerCase();
}

export function resolveScheduleChannel(title, fallbackId, currentChannel = '') {
  if (/^thread:[\w-]+$/.test(String(currentChannel || ''))) return currentChannel;
  const key = normTitle(title);
  if (key) {
    // 1. Tái sử dụng hội thoại của lịch hẹn khác có cùng nội dung/tên
    const sameSched = all("SELECT title, channel FROM schedules WHERE target = 'chat' AND channel LIKE 'thread:%' ORDER BY updated_at DESC")
      .find((r) => normTitle(r.title) === key && /^thread:[\w-]+$/.test(r.channel));
    if (sameSched) return sameSched.channel;
    // 2. Tái sử dụng hội thoại đã tồn tại trong chat_threads có cùng tên (kể cả khi tạo lại lịch hẹn)
    const sameThread = all('SELECT id, title FROM chat_threads ORDER BY updated_at DESC')
      .find((r) => normTitle(r.title) === key);
    if (sameThread) return `thread:${sameThread.id}`;
  }
  return `thread:sched_${fallbackId}`;
}

export function createSchedule(input = {}) {
  const title = String(input.title || '').trim().slice(0, 120);
  const prompt = String(input.prompt || '').trim().slice(0, 8000);
  if (!title) throw new Error('Cần nhập tên tác vụ');
  if (!prompt) throw new Error('Cần nhập nội dung yêu cầu cho AI');
  const frequency = VALID_FREQ.has(input.frequency) ? input.frequency : 'daily';
  const target = VALID_TARGET.has(input.target) ? input.target : 'chat';
  const { text: timeHm } = parseHm(input.time_hm || input.timeHm);
  const days = parseDays(input.days_of_week ?? input.days).join(',');
  const runDate = String(input.run_date || input.runDate || '').trim();
  if (frequency === 'once' && !/^\d{4}-\d{2}-\d{2}$/.test(runDate)) throw new Error('Chọn ngày chạy hợp lệ (YYYY-MM-DD)');
  const agentId = String(input.agent_id || input.agentId || '').trim();
  const id = uid('sc_');
  const channel = target === 'chat' ? resolveScheduleChannel(title, id) : '';
  const enabled = input.enabled === false ? 0 : 1;
  const ts = now();
  const nextRun = computeNextRun({ frequency, time_hm: timeHm, days_of_week: days, run_date: runDate, enabled }, ts);
  if (frequency === 'once' && enabled && !nextRun) throw new Error('Thời điểm hẹn đã ở trong quá khứ — hãy chọn giờ lớn hơn hiện tại');
  run(`INSERT INTO schedules (id, title, prompt, target, channel, agent_id, frequency, time_hm, days_of_week, run_date, enabled, next_run_at, created_at, updated_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, title, prompt, target, channel, agentId, frequency, timeHm, days, runDate, enabled, nextRun, ts, ts);
  audit(null, null, 'user', 'schedule.create', { id, title, frequency, timeHm });
  emit('schedules', { id });
  return getSchedule(id);
}

export function updateSchedule(id, patch = {}) {
  const cur = get('SELECT * FROM schedules WHERE id = ?', id);
  if (!cur) throw new Error('Không tìm thấy tác vụ định kỳ');
  const title = patch.title !== undefined ? String(patch.title).trim().slice(0, 120) : cur.title;
  const prompt = patch.prompt !== undefined ? String(patch.prompt).trim().slice(0, 8000) : cur.prompt;
  if (!title || !prompt) throw new Error('Tên và nội dung yêu cầu không được trống');
  const frequency = patch.frequency !== undefined && VALID_FREQ.has(patch.frequency) ? patch.frequency : cur.frequency;
  const target = patch.target !== undefined && VALID_TARGET.has(patch.target) ? patch.target : cur.target;
  const { text: timeHm } = parseHm(patch.time_hm ?? patch.timeHm ?? cur.time_hm);
  const days = patch.days_of_week !== undefined || patch.days !== undefined
    ? parseDays(patch.days_of_week ?? patch.days).join(',')
    : cur.days_of_week;
  const runDate = patch.run_date !== undefined || patch.runDate !== undefined ? String(patch.run_date ?? patch.runDate ?? '').trim() : cur.run_date;
  const agentId = patch.agent_id !== undefined || patch.agentId !== undefined ? String(patch.agent_id ?? patch.agentId ?? '').trim() : cur.agent_id;
  const enabled = patch.enabled !== undefined ? (patch.enabled ? 1 : 0) : cur.enabled;
  const channel = target === 'chat' ? resolveScheduleChannel(title, id, cur.channel) : '';
  const ts = now();
  const nextRun = computeNextRun({ frequency, time_hm: timeHm, days_of_week: days, run_date: runDate, enabled }, ts);
  run(`UPDATE schedules SET title=?, prompt=?, target=?, channel=?, agent_id=?, frequency=?, time_hm=?, days_of_week=?, run_date=?, enabled=?, next_run_at=?, updated_at=? WHERE id=?`,
    title, prompt, target, channel, agentId, frequency, timeHm, days, runDate, enabled, nextRun, ts, id);
  if (target === 'chat' && channel.startsWith('thread:') && title !== cur.title) {
    const tid = channel.slice(7);
    run('UPDATE chat_threads SET title = ?, updated_at = ? WHERE id = ?', `[Lịch hẹn] ${title}`, ts, tid);
  }
  audit(null, null, 'user', 'schedule.update', { id, enabled: !!enabled, frequency, timeHm });
  emit('schedules', { id });
  return getSchedule(id);
}

export function deleteSchedule(id) {
  if (!get('SELECT 1 FROM schedules WHERE id = ?', id)) throw new Error('Không tìm thấy tác vụ định kỳ');
  run('DELETE FROM schedules WHERE id = ?', id);
  audit(null, null, 'user', 'schedule.delete', { id });
  emit('schedules', { id });
  return { ok: true, id };
}

// Đổi AI phụ trách cho lịch hẹn ngay trong khung Chat (vd: "chuyển lịch lập kế hoạch sang @chatgpt" hoặc "trả lịch tổng kết về tự động")
export function reassignScheduleFromChat(text, agents = []) {
  const s = String(text || '').trim();
  const m = /^(?:chuyển|đổi|giao|trả)\s+(?:các\s+)?lịch(?:\s+hẹn)?\s+(.+?)\s+(?:sang|cho|về)\s+(.+)$/iu.exec(s);
  if (!m) return null;
  const targetQuery = m[1].trim().replace(/^["'“”]+|["'“”]+$/g, '').toLowerCase();
  const agentQuery = m[2].trim().replace(/^@/, '').replace(/[.!?]+$/, '').trim().toLowerCase();
  const scheds = listSchedules();
  const matched = targetQuery === 'này' || targetQuery === 'tất cả'
    ? (targetQuery === 'tất cả' ? scheds : [])
    : scheds.filter((x) => x.title.toLowerCase().includes(targetQuery));
  if (!matched.length) return { ok: false, message: `Không tìm thấy lịch hẹn nào khớp với "${m[1].trim()}".` };
  const isAuto = /^(tự động|auto|mặc định|ai hub)$/i.test(agentQuery);
  let chosen = null;
  if (!isAuto) {
    const hits = agents.filter((a) => a.id.toLowerCase() === agentQuery || a.name.toLowerCase().includes(agentQuery));
    if (hits.length === 0) return { ok: false, message: `Không tìm thấy AI "${m[2].trim()}" trong Đội AI.` };
    if (hits.length > 1) return { ok: false, message: `Có nhiều AI khớp "${m[2].trim()}": ${hits.map((a) => `${a.name} (@${a.id})`).join(', ')}. Hãy ghi rõ @id.` };
    chosen = hits[0];
  }
  for (const sc of matched) updateSchedule(sc.id, { agent_id: chosen ? chosen.id : '' });
  const names = matched.map((x) => `"${x.title}"`).join(', ');
  return {
    ok: true,
    updated: matched.map((x) => x.id),
    agentId: chosen ? chosen.id : '',
    message: chosen
      ? `Đã chuyển lịch hẹn ${names} sang ${chosen.name} (@${chosen.id}). Từ lần chạy tới sẽ dùng AI này.`
      : `Đã chuyển lịch hẹn ${names} về chế độ Tự động chọn AI.`,
  };
}

const RUNNING = new Set();
const LAST_TRIGGERED = new Map();
export async function runSchedule(id, manual = false) {
  const s = get('SELECT * FROM schedules WHERE id = ?', id);
  if (!s) throw new Error('Không tìm thấy tác vụ định kỳ');
  const ts = now();
  if (RUNNING.has(id) || (ts - (LAST_TRIGGERED.get(id) || 0) < 10000)) return getSchedule(id);
  RUNNING.add(id);
  LAST_TRIGGERED.set(id, ts);
  const nextEnabled = s.frequency === 'once' && !manual ? 0 : s.enabled;
  const nextRun = nextEnabled ? computeNextRun({ ...s, enabled: nextEnabled }, ts + 1000) : null;
  run('UPDATE schedules SET enabled = ?, next_run_at = ?, last_run_at = ?, updated_at = ? WHERE id = ?', nextEnabled, nextRun, ts, ts, id);
  try {
    let note = '';
    if (s.target === 'project') {
      const p = await O.createProject({ title: `${s.title} (${new Date(ts).toLocaleDateString('vi-VN')})`, goal: s.prompt });
      note = `Đã tạo dự án ${p.id}`;
    } else if (s.target === 'zalo_poll') {
      const payload = J(s.prompt, {});
      const r = await ZPOLL.runScheduledPollJob(payload);
      note = r.autoSent
        ? `Đã đăng thẳng ${r.created.length} bình chọn Zalo${r.errors.length ? ` (${r.errors.length} lỗi)` : ''}`
        : `Đã tạo ${r.created.length} phiếu bình chọn chờ Phê duyệt${r.errors.length ? ` (${r.errors.length} lỗi)` : ''}`;
    } else if (s.target === 'zalo_sheets_weekly') {
      const payload = J(s.prompt, {});
      const r = await ZPOLL.runWeeklyReportToSheetsJob(payload);
      note = r.autoWritten
        ? `Đã ghi thẳng ${r.rows} dòng tiến độ lên Google Sheets`
        : `Đã tạo phiếu ghi ${r.rows} dòng tiến độ lên Google Sheets (#${r.approvalId})`;
    } else if (s.target === 'daily_messages_sheets') {
      const payload = J(s.prompt, {});
      const r = await DAILY_SHEETS.pushDailyMessagesToSheets(payload);
      note = r.skipped
        ? r.message
        : `Đã ghi ${r.count} tin nhắn vào tab "${r.tabName}" (${r.spreadsheetId})`;
    } else {
      const channel = resolveScheduleChannel(s.title, s.id, s.channel);
      const threadId = channel.slice(7);
      if (s.channel !== channel) run('UPDATE schedules SET channel = ? WHERE id = ?', channel, id);
      const exists = get('SELECT 1 FROM chat_threads WHERE id = ?', threadId);
      if (!exists) run('INSERT INTO chat_threads (id, title, created_at, updated_at) VALUES (?,?,?,?)', threadId, `[Lịch hẹn] ${s.title}`, ts, ts);
      else run('UPDATE chat_threads SET updated_at = ? WHERE id = ?', ts, threadId);
      CHAT.send(channel, s.prompt, { via: 'schedule', scheduleId: s.id, scheduleTitle: s.title }, { agentId: s.agent_id || undefined });
      note = `Đã gửi vào hội thoại ${channel}`;
    }
    run("UPDATE schedules SET last_status = 'ok', last_note = ?, run_count = run_count + 1, updated_at = ? WHERE id = ?", note, now(), id);
    audit(null, null, manual ? 'user' : 'system', 'schedule.run', { id, title: s.title, manual, note });
  } catch (e) {
    run("UPDATE schedules SET last_status = 'error', last_note = ?, updated_at = ? WHERE id = ?", String(e.message || e).slice(0, 300), now(), id);
    audit(null, null, manual ? 'user' : 'system', 'schedule.error', { id, error: e.message });
    if (manual) throw e;
  } finally {
    RUNNING.delete(id);
    emit('schedules', { id });
  }
  return getSchedule(id);
}

let timer = null;
export function tick() {
  const ts = now();
  const due = all('SELECT id FROM schedules WHERE enabled = 1 AND next_run_at IS NOT NULL AND next_run_at <= ?', ts);
  for (const row of due) runSchedule(row.id, false).catch(() => {});
}

export function start() {
  if (timer) return;
  // Tính lại next_run_at nếu bản ghi cũ bị thiếu.
  const ts = now();
  for (const s of all('SELECT * FROM schedules WHERE enabled = 1 AND next_run_at IS NULL')) {
    const next = computeNextRun(s, ts);
    if (next) run('UPDATE schedules SET next_run_at = ? WHERE id = ?', next, s.id);
  }
  timer = setInterval(tick, 30000);
  timer.unref?.();
}
