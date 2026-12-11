// Bộ công cụ mở rộng cho AI Hub:
// 1. Đọc phụ đề & tóm tắt video YouTube (0 API key)
// 2. Theo dõi trang web tự động theo lịch (0 token — báo khi đổi hoặc khớp từ khóa/giá)
// 3. Đặt lịch hẹn & nhắc việc trực tiếp bằng lời trong Chat (0 token)
// 4. Điều khiển ứng dụng Windows an toàn theo danh sách trắng từ Chat
// 5. Xem / xóa trí nhớ trực tiếp bằng lời trong Chat (0 token)
// 6. Bật/tắt từng công cụ tích hợp + cài Skill từ tệp .zip (đường dẫn ngắn an toàn trên Windows)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ROOT } from './config.js';
import { db, all, get, run, now, audit, emit } from './db.js';
import { unzipEntries } from './file-extract.js';
import * as SCHED from './schedules.js';
import * as MEM from './memory.js';
import * as TG from './telegram.js';

const execFileAsync = promisify(execFile);

db.exec(`
CREATE TABLE IF NOT EXISTS web_watchers (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  url TEXT NOT NULL,
  keyword TEXT NOT NULL DEFAULT '',
  max_price REAL,
  interval_min INTEGER NOT NULL DEFAULT 60,
  enabled INTEGER NOT NULL DEFAULT 1,
  last_hash TEXT NOT NULL DEFAULT '',
  last_check_at INTEGER,
  last_change_at INTEGER,
  last_status TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
`);

export const TOOL_DEFS = [
  { key: 'youtube', label: 'Đọc video YouTube', desc: 'Dán link YouTube vào Chat → AI tự lấy phụ đề & tóm tắt (không cần API key).', mode: 'Chỉ đọc' },
  { key: 'web_watcher', label: 'Theo dõi trang web (0 token)', desc: 'Canh trang web theo lịch, báo chuông & Telegram khi nội dung đổi hoặc khớp từ khóa/giá.', mode: 'Chỉ đọc' },
  { key: 'chat_schedule', label: 'Đặt lịch hẹn & nhắc việc trong Chat', desc: 'Gõ "nhắc 8h30 sáng mai..." hoặc "đặt lịch 17h hàng ngày..." để tạo lịch ngay.', mode: 'Ghi dữ liệu' },
  { key: 'app_control', label: 'Điều khiển ứng dụng Windows', desc: 'Gõ "mở Excel", "mở Augges", "mở Zalo", "đang mở app nào" theo danh sách trắng an toàn.', mode: 'Ứng dụng máy' },
  { key: 'chat_memory', label: 'Quản lý Trí nhớ qua Chat', desc: 'Gõ "xem ghi nhớ" hoặc "quên ghi nhớ về ..." ngay trong khung Chat (0 token).', mode: 'Ghi dữ liệu' },
  { key: 'web_search', label: 'Tìm kiếm Web thời gian thực', desc: 'Tự tra cứu văn bản luật, tỷ giá, thông tin doanh nghiệp trực tuyến.', mode: 'Chỉ đọc' },
  { key: 'local_folders', label: 'Đọc thư mục Excel / Hồ sơ', desc: 'Tự đọc các tệp .xlsx mới cập nhật trong thư mục làm việc trên máy Windows.', mode: 'Chỉ đọc' },
  { key: 'augges', label: 'Phần mềm kế toán Augges 2026', desc: 'Bơm số liệu kế toán Augges mới nhất vào câu trả lời khi hỏi về công nợ/sổ sách.', mode: 'Chỉ đọc' },
  { key: 'sheets_write', label: 'Đề xuất ghi Google Sheets', desc: 'Cho phép AI tạo phiếu xem trước & ghi dòng mới vào Google Sheets qua Phê duyệt.', mode: 'Phê duyệt' },
];

export function getToolToggles() {
  const row = get('SELECT value FROM settings WHERE key = ?', 'tool_toggles');
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch {}
  return TOOL_DEFS.map((t) => ({ ...t, enabled: saved[t.key] !== false }));
}

export function isToolEnabled(key) {
  const row = get('SELECT value FROM settings WHERE key = ?', 'tool_toggles');
  if (!row) return true;
  try { const saved = JSON.parse(row.value); return saved[key] !== false; } catch { return true; }
}

export function setToolToggle(key, enabled) {
  if (!TOOL_DEFS.some((t) => t.key === key)) throw new Error('Không tìm thấy công cụ');
  const row = get('SELECT value FROM settings WHERE key = ?', 'tool_toggles');
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch {}
  saved[key] = Boolean(enabled);
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'tool_toggles', JSON.stringify(saved));
  audit(null, null, 'user', 'tool.toggle', { key, enabled: saved[key] });
  return getToolToggles();
}

// =====================================================================================
// 1. ĐỌC PHỤ ĐỀ VIDEO YOUTUBE (0 API key)
// =====================================================================================
export function extractYoutubeId(text = '') {
  const m = /(?:https?:\/\/)?(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?[^\s]*v=|shorts\/|embed\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/i.exec(String(text || ''));
  return m ? m[1] : null;
}

export function parseYoutubeCaptionXml(xml = '') {
  const decode = (s) => String(s || '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const lines = [];
  for (const m of String(xml || '').matchAll(/<text\b[^>]*>([\s\S]*?)<\/text>/gi)) {
    const t = decode(m[1]);
    if (t) lines.push(t);
  }
  return lines.join(' ').replace(/\s+/g, ' ').trim();
}

export async function youtubeContext(text = '') {
  if (!isToolEnabled('youtube')) return '';
  const vid = extractYoutubeId(text);
  if (!vid) return '';
  try {
    const r = await fetch(`https://www.youtube.com/watch?v=${vid}`, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36', 'Accept-Language': 'vi-VN,vi;q=0.9,en;q=0.8' },
      signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) return '';
    const html = await r.text();
    const titleMatch = /<title>([^<]+)<\/title>/i.exec(html);
    const title = (titleMatch ? titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, '') : `Video ${vid}`).trim();
    const tracksMatch = /"captionTracks":(\[[\s\S]*?\])/.exec(html);
    let transcript = '';
    if (tracksMatch) {
      const tracks = JSON.parse(tracksMatch[1]);
      const picked = tracks.find((t) => /^vi\b/i.test(t.languageCode))
        || tracks.find((t) => /^en\b/i.test(t.languageCode))
        || tracks[0];
      if (picked?.baseUrl) {
        const cr = await fetch(picked.baseUrl, { signal: AbortSignal.timeout(10000) });
        if (cr.ok) transcript = parseYoutubeCaptionXml(await cr.text());
      }
    }
    if (!transcript) {
      const descM = /"shortDescription":"((?:[^"\\]|\\.)*)"/.exec(html);
      const desc = descM ? JSON.parse(`"${descM[1]}"`) : '';
      return `\n\n[VIDEO YOUTUBE: ${title} (https://youtu.be/${vid})]\nKhông tìm thấy phụ đề tự động cho video này.${desc ? `\nMô tả video:\n${desc.slice(0, 2000)}` : ''}\n`;
    }
    return `\n\n[PHỤ ĐỀ VIDEO YOUTUBE: ${title} (https://youtu.be/${vid})]\n${transcript.slice(0, 10000)}\n`;
  } catch {
    return '';
  }
}

// =====================================================================================
// 2. THEO DÕI TRANG WEB TỰ ĐỘNG (0 TOKEN)
// =====================================================================================
export function parsePriceThreshold(text = '') {
  const s = String(text || '').toLowerCase().trim();
  if (!s) return null;
  const m = /(\d+(?:[.,]\d+)?)\s*(tỷ|ty|triệu|trieu|tr|nghìn|nghin|ngàn|k)(?=$|[\s.,đd])/iu.exec(s);
  if (m) {
    const n = Number(m[1].replace(',', '.'));
    const u = m[2].toLowerCase();
    if (/tỷ|ty/.test(u)) return Math.round(n * 1_000_000_000);
    if (/triệu|trieu|tr/.test(u)) return Math.round(n * 1_000_000);
    return Math.round(n * 1_000);
  }
  const raw = s.replace(/[^\d]/g, '');
  return raw ? Number(raw) : null;
}

export function listWatchers() {
  return all('SELECT * FROM web_watchers ORDER BY created_at DESC');
}

export function addWatcher({ title = '', url = '', keyword = '', maxPrice = '', intervalMin = 60 } = {}) {
  const u = String(url || '').trim();
  if (!/^https?:\/\/.+/i.test(u)) throw new Error('URL theo dõi phải bắt đầu bằng http:// hoặc https://');
  const id = `ww_${crypto.randomBytes(5).toString('hex')}`;
  const cleanTitle = String(title || '').trim().slice(0, 120) || new URL(u).hostname;
  const kw = String(keyword || '').trim().slice(0, 120);
  const price = typeof maxPrice === 'number' ? maxPrice : parsePriceThreshold(maxPrice);
  const iv = Math.max(5, Math.min(1440, Number(intervalMin) || 60));
  run(`INSERT INTO web_watchers (id, title, url, keyword, max_price, interval_min, enabled, created_at)
       VALUES (?,?,?,?,?,?,1,?)`, id, cleanTitle, u, kw, price, iv, now());
  audit(null, null, 'user', 'web_watcher.add', { id, url: u });
  return get('SELECT * FROM web_watchers WHERE id = ?', id);
}

export function deleteWatcher(id) {
  run('DELETE FROM web_watchers WHERE id = ?', id);
  return { ok: true, id };
}

export async function checkWatcher(id) {
  const w = get('SELECT * FROM web_watchers WHERE id = ?', id);
  if (!w) throw new Error('Không tìm thấy mục theo dõi web');
  const ts = now();
  try {
    const r = await fetch(w.url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(15000),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const html = await r.text();
    const text = html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const hash = crypto.createHash('sha256').update(text.slice(0, 50000)).digest('hex').slice(0, 16);
    const changed = Boolean(w.last_hash && w.last_hash !== hash);
    const kwHit = w.keyword ? text.toLowerCase().includes(w.keyword.toLowerCase()) : false;
    let status = changed ? 'Có thay đổi nội dung' : 'Không đổi';
    if (kwHit) status += ` · Khớp "${w.keyword}"`;

    run('UPDATE web_watchers SET last_hash = ?, last_check_at = ?, last_change_at = ?, last_status = ? WHERE id = ?',
      hash, ts, changed ? ts : w.last_change_at, status, id);

    if (changed || (kwHit && !w.last_check_at)) {
      const msg = `🌐 [Theo dõi web] ${w.title}: ${status}\n${w.url}`;
      emit('notification', { title: `Trang web thay đổi: ${w.title}`, body: status, href: '#/skills' });
      TG.notifyOwner(msg).catch(() => {});
    }
    return { ok: true, id, changed, kwHit, status };
  } catch (e) {
    run('UPDATE web_watchers SET last_check_at = ?, last_status = ? WHERE id = ?', ts, `Lỗi: ${e.message}`, id);
    throw e;
  }
}

let watchTimer = null;
export function startWatchers() {
  if (watchTimer) return;
  watchTimer = setInterval(() => {
    if (!isToolEnabled('web_watcher')) return;
    const ts = now();
    for (const w of all('SELECT * FROM web_watchers WHERE enabled = 1')) {
      if (!w.last_check_at || ts - w.last_check_at >= (w.interval_min || 60) * 60000) {
        checkWatcher(w.id).catch(() => {});
      }
    }
  }, 60000);
  watchTimer.unref?.();
}

// =====================================================================================
// 3. ĐẶT LỊCH HẸN & NHẮC VIỆC NGAY TRONG CHAT (0 TOKEN)
// =====================================================================================
export function tryCreateScheduleFromChat(text = '') {
  if (!isToolEnabled('chat_schedule')) return null;
  const s = String(text || '').trim();
  // Ví dụ: "đặt lịch 17:00 hàng ngày báo cáo công nợ" hoặc "nhắc 8h30 sáng mai nộp tờ khai"
  const dailyM = /^(?:đặt lịch|tạo lịch|hẹn lịch|nhắc)\s+(?:lúc\s+)?(\d{1,2})(?:[:h](\d{2}))?\s*(?:sáng|chiều|tối)?\s*(?:hàng ngày|mỗi ngày)\s+(.+)$/iu.exec(s);
  if (dailyM) {
    let hh = Number(dailyM[1]);
    const mm = Number(dailyM[2] || 0);
    if (/chiều|tối/i.test(s) && hh < 12) hh += 12;
    const hm = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    const body = dailyM[3].trim();
    const sc = SCHED.createSchedule({ title: body.slice(0, 60), prompt: body, frequency: 'daily', time_hm: hm, target: 'chat' });
    return { ok: true, id: sc.id, message: `Đã tạo lịch hẹn hàng ngày lúc **${hm}**: "${sc.title}" (xem tại mục Lịch hẹn).` };
  }
  const onceM = /^(?:nhắc|hẹn|đặt lịch)\s+(?:lúc\s+)?(\d{1,2})(?:[:h](\d{2}))?\s*(sáng|chiều|tối)?\s*(hôm nay|ngày mai|mai)\s+(.+)$/iu.exec(s);
  if (onceM) {
    let hh = Number(onceM[1]);
    const mm = Number(onceM[2] || 0);
    if (/chiều|tối/i.test(onceM[3] || '') && hh < 12) hh += 12;
    const hm = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    const d = new Date();
    if (/mai/i.test(onceM[4])) d.setDate(d.getDate() + 1);
    const runDate = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const body = onceM[5].trim();
    const sc = SCHED.createSchedule({ title: body.slice(0, 60), prompt: body, frequency: 'once', run_date: runDate, time_hm: hm, target: 'chat' });
    return { ok: true, id: sc.id, message: `Đã tạo nhắc hẹn một lần vào **${hm} ngày ${runDate}**: "${sc.title}".` };
  }
  return null;
}

// =====================================================================================
// 4. ĐIỀU KHIỂN ỨNG DỤNG WINDOWS AN TOÀN TỪ CHAT
// =====================================================================================
const SAFE_WIN_APPS = {
  excel: { label: 'Microsoft Excel', cmd: 'excel.exe' },
  word: { label: 'Microsoft Word', cmd: 'winword.exe' },
  notepad: { label: 'Notepad', cmd: 'notepad.exe' },
  'máy tính': { label: 'Máy tính (Calculator)', cmd: 'calc.exe' },
  calc: { label: 'Calculator', cmd: 'calc.exe' },
  chrome: { label: 'Google Chrome', cmd: 'chrome.exe' },
  edge: { label: 'Microsoft Edge', cmd: 'msedge.exe' },
  explorer: { label: 'File Explorer', cmd: 'explorer.exe' },
  augges: { label: 'Phần mềm kế toán Augges 2026', cmd: 'F:\\SETUP\\Augges 2026\\Augges2026\\Augges2026\\Augges.exe' },
};

export async function tryAppControlFromChat(text = '') {
  if (!isToolEnabled('app_control') || process.platform !== 'win32') return null;
  const s = String(text || '').trim();
  if (/^(?:đang mở (?:những )?(?:app|ứng dụng|phần mềm) nào|liệt kê (?:app|ứng dụng) đang mở)\??$/iu.test(s)) {
    try {
      const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-Command',
        "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-Process | Where-Object { $_.MainWindowTitle } | Select-Object -First 20 ProcessName, MainWindowTitle | ForEach-Object { \"$($_.ProcessName): $($_.MainWindowTitle)\" }"],
      { timeout: 8000, windowsHide: true });
      const list = String(stdout || '').trim();
      return { ok: true, message: list ? `Các ứng dụng đang mở trên máy:\n${list.split(/\r?\n/).map((l) => `- ${l}`).join('\n')}` : 'Không thấy cửa sổ ứng dụng nào đang mở.' };
    } catch (e) {
      return { ok: false, message: `Không đọc được danh sách ứng dụng: ${e.message}` };
    }
  }
  const openM = /^mở\s+(?:phần mềm\s+|ứng dụng\s+|app\s+)?(excel|word|notepad|máy tính|calc|chrome|edge|explorer|augges)$/iu.exec(s);
  if (openM) {
    const key = openM[1].toLowerCase();
    const app = SAFE_WIN_APPS[key];
    if (!app) return null;
    try {
      const child = spawn('cmd.exe', ['/c', 'start', '', app.cmd], { detached: true, stdio: 'ignore', windowsHide: true });
      child.unref();
      audit(null, null, 'user', 'app.open', { app: key });
      emit('notification', { title: `Đã mở ${app.label}`, body: 'Ứng dụng được khởi chạy từ AI Hub.' });
      return { ok: true, message: `Đã mở **${app.label}** trên máy tính của bạn.` };
    } catch (e) {
      return { ok: false, message: `Không mở được ${app.label}: ${e.message}` };
    }
  }
  return null;
}

// =====================================================================================
// 5. QUẢN LÝ TRÍ NHỚ QUA CHAT (XEM / QUÊN BẰNG LỜI — 0 TOKEN)
// =====================================================================================
export function tryMemoryCommandFromChat(text = '') {
  if (!isToolEnabled('chat_memory')) return null;
  const s = String(text || '').trim();
  if (/^(?:xem (?:danh sách )?(?:ghi nhớ|trí nhớ)|đang nhớ những gì|ai đang nhớ gì)\??$/iu.test(s)) {
    const items = MEM.list({ status: 'active' });
    if (!items.length) return { ok: true, message: 'Hiện tại AI Hub chưa có ghi nhớ cố định nào.' };
    const lines = items.slice(0, 20).map((m, i) => `${i + 1}. **${m.content}** *(mục #${m.id})*`);
    return { ok: true, message: `Danh sách điều đội AI đang ghi nhớ (${items.length}):\n${lines.join('\n')}` };
  }
  const forgetM = /^(?:quên|xóa|xoá)\s+(?:ghi nhớ|trí nhớ|việc nhớ)\s+(?:về\s+)?(.+)$/iu.exec(s);
  if (forgetM) {
    const q = forgetM[1].trim().toLowerCase();
    const items = MEM.list({ status: 'active' }).filter((m) => m.content.toLowerCase().includes(q));
    if (!items.length) return { ok: false, message: `Không tìm thấy ghi nhớ nào chứa "${forgetM[1].trim()}".` };
    for (const m of items) MEM.remove(m.id);
    return { ok: true, message: `Đã xóa ${items.length} ghi nhớ khớp "${forgetM[1].trim()}":\n${items.map((m) => `- ${m.content}`).join('\n')}` };
  }
  return null;
}

// =====================================================================================
// 6. CÀI SKILL TỪ TỆP .ZIP (TRÁNH LỖI ĐƯỜNG DẪN DÀI > 260 KÝ TỰ WINDOWS)
// =====================================================================================
export function installSkillZip(filename, base64) {
  const name = path.basename(String(filename || 'skill.zip'));
  if (!/\.zip$/i.test(name)) throw new Error('Chỉ hỗ trợ tệp nén .zip chứa SKILL.md');
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (!buf.length || buf.length > 10_000_000) throw new Error('Tệp zip rỗng hoặc vượt quá 10MB');
  const entries = unzipEntries(buf);
  const mdKey = Array.from(entries.keys()).find((k) => /(^|\/)SKILL\.md$/i.test(k))
    || Array.from(entries.keys()).find((k) => /\.md$/i.test(k));
  if (!mdKey) throw new Error('Không tìm thấy tệp SKILL.md hoặc .md bên trong tệp zip');
  const rawSlug = path.basename(name, '.zip')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-|-$/g, '').slice(0, 36) || `skill-${Date.now()}`;
  const destDir = path.join(ROOT, 'skills', rawSlug);
  fs.mkdirSync(destDir, { recursive: true });
  const content = entries.get(mdKey).toString('utf8');
  fs.writeFileSync(path.join(destDir, 'SKILL.md'), content, 'utf8');
  audit(null, null, 'user', 'skill.import_zip', { slug: rawSlug, filename: name });
  return { ok: true, slug: rawSlug, path: path.join('skills', rawSlug, 'SKILL.md') };
}
