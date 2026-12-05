// Ghi nhớ dài hạn của AI Hub: những điều Giám đốc muốn mọi AI nhớ qua các cuộc trò chuyện.
// Nguồn ghi nhớ:
//  - Người dùng bấm "Ghi nhớ" trên một tin, hoặc tự thêm ở trang Ghi nhớ;
//  - Người dùng nói rõ "hãy nhớ …", "từ nay …" trong Chat;
//  - AI đang trả lời ĐỀ XUẤT (khối ```ghi-nho``` cuối câu trả lời — không tốn thêm lượt gọi).
// Chế độ (Cài đặt → memoryMode): 'ask' = đề xuất chờ bạn chọn Nhớ / Bỏ qua (mặc định); 'auto' = tự lưu; 'off' = AI không đề xuất.
// Không lưu bí mật (API key, mật khẩu, số thẻ…). Chỉ điều ĐANG BẬT mới được đưa vào lời nhắc của AI.
import { db, all, get, run, now, emit, audit, getSettings } from './db.js';

db.exec(`
CREATE TABLE IF NOT EXISTS memories (
  id INTEGER PRIMARY KEY AUTOINCREMENT, content TEXT NOT NULL, status TEXT NOT NULL, origin TEXT NOT NULL,
  agent_id TEXT, source_channel TEXT, source_message_id INTEGER, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS memories_status ON memories(status, updated_at);
`);

export const MODES = ['ask', 'auto', 'off'];
export const STATUSES = ['pending', 'active', 'disabled', 'dismissed'];
const MAX_LEN = 300;
const CONTEXT_ITEMS = 30;
const CONTEXT_CHARS = 2500;

export const mode = () => (MODES.includes(getSettings().memoryMode) ? getSettings().memoryMode : 'ask');

const SECRET_RE = [
  /\b(sk|pk|rk)-[A-Za-z0-9_-]{12,}/, /\bAIza[0-9A-Za-z_-]{20,}/, /\bgh[pousr]_[A-Za-z0-9]{20,}/, /\bxox[abpr]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/, /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\./,
  /\b(password|passwd|pwd|mật khẩu|mat khau|pass|otp|mã otp|token|api[ _-]?key|secret)\b\s*(là|:|=)\s*\S{4,}/i,
  /\b(?:\d[ -]?){13,19}\b/, // số thẻ / tài khoản dài
];
export const looksSecret = (t) => SECRET_RE.some((re) => re.test(String(t || '')));

const norm = (t) => String(t || '').toLowerCase().normalize('NFC').replace(/[\s.!?;:,]+/g, ' ').trim();
function clean(content) {
  const t = String(content ?? '').replace(/\s+/g, ' ').replace(/^[-*•]\s*/, '').trim();
  if (!t) throw new Error('Nội dung ghi nhớ trống');
  if (t.length > MAX_LEN) throw new Error(`Ghi nhớ tối đa ${MAX_LEN} ký tự — hãy viết gọn lại`);
  if (looksSecret(t)) throw new Error('Không lưu bí mật (mật khẩu, API key, mã OTP, số thẻ…) vào ghi nhớ');
  return t;
}
const findSame = (t) => all("SELECT * FROM memories WHERE status IN ('pending','active','disabled')").find((m) => norm(m.content) === norm(t));

export function list({ status = '', q = '' } = {}) {
  const rows = status ? all('SELECT * FROM memories WHERE status = ? ORDER BY updated_at DESC', status)
    : all("SELECT * FROM memories WHERE status != 'dismissed' ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END, updated_at DESC");
  const k = norm(q);
  return k ? rows.filter((m) => norm(m.content).includes(k)) : rows;
}
export const counts = () => Object.fromEntries(STATUSES.map((s) => [s, get('SELECT COUNT(*) AS n FROM memories WHERE status = ?', s).n]));

// Thêm một ghi nhớ. Trùng nội dung thì trả về bản đã có (và bật lại nếu người dùng tự thêm).
export function add(content, { origin = 'user', status = 'active', agentId = null, sourceChannel = null, sourceMessageId = null } = {}) {
  const t = clean(content);
  if (!STATUSES.includes(status)) throw new Error('Trạng thái không hợp lệ');
  const same = findSame(t);
  if (same) {
    if (origin === 'user' && same.status !== 'active') { run("UPDATE memories SET status = 'active', updated_at = ? WHERE id = ?", now(), same.id); emit('memory', {}); }
    return get('SELECT * FROM memories WHERE id = ?', same.id);
  }
  const r = run(`INSERT INTO memories (content, status, origin, agent_id, source_channel, source_message_id, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?)`, t, status, origin, agentId, sourceChannel, sourceMessageId, now(), now());
  audit(null, null, origin === 'ai' ? agentId || 'ai' : 'user', 'memory.add', { id: Number(r.lastInsertRowid), status });
  emit('memory', {});
  return get('SELECT * FROM memories WHERE id = ?', Number(r.lastInsertRowid));
}

export function update(id, { content, status } = {}) {
  const m = get('SELECT * FROM memories WHERE id = ?', id);
  if (!m) throw new Error('Không tìm thấy ghi nhớ');
  if (status != null && !STATUSES.includes(status)) throw new Error('Trạng thái không hợp lệ');
  const t = content != null ? clean(content) : m.content;
  run('UPDATE memories SET content = ?, status = ?, updated_at = ? WHERE id = ?', t, status ?? m.status, now(), id);
  audit(null, null, 'user', 'memory.update', { id, status: status ?? m.status });
  emit('memory', {});
  return get('SELECT * FROM memories WHERE id = ?', id);
}
export function remove(id) {
  if (!get('SELECT id FROM memories WHERE id = ?', id)) throw new Error('Không tìm thấy ghi nhớ');
  run('DELETE FROM memories WHERE id = ?', id);
  audit(null, null, 'user', 'memory.delete', { id });
  emit('memory', {});
  return { ok: true };
}

// ---------------------------------------------------------- Học từ trò chuyện
// Người dùng nói rõ muốn AI nhớ: "hãy nhớ…", "ghi nhớ…", "nhớ giúp…", "từ nay/từ giờ (về sau)…", "luôn luôn…", "đừng bao giờ…".
const EXPLICIT = /(?:^|[\s,.;!?])(?:hãy\s+|làm ơn\s+|bạn\s+)?(?:ghi nhớ|nhớ giúp(?: tôi| mình)?|nhớ rằng|nhớ là|hãy nhớ)\s*(?:rằng|là|:)?\s*(.{4,})$/i;
const STANDING = /^(?:từ nay(?: về sau)?|từ giờ(?: trở đi)?|từ bây giờ|luôn luôn|lúc nào cũng|đừng bao giờ|không bao giờ được)\b[\s,:]*(.{4,})$/i;
export function detectExplicit(text) {
  const t = String(text || '').trim();
  if (t.length > 600 || t.includes('```')) return [];
  const out = [];
  for (const sentence of t.split(/(?<=[.!?\n])\s+/)) {
    const s = sentence.trim();
    const m = EXPLICIT.exec(s);
    if (m) { out.push(m[1].replace(/[.!\s]+$/, '')); continue; }
    if (STANDING.test(s)) out.push(s.replace(/[.!\s]+$/, ''));
  }
  return out.filter((x) => x.length >= 4 && x.length <= MAX_LEN && !looksSecret(x));
}

// Câu trả lời của AI có thể kèm khối ```ghi-nho``` liệt kê điều đáng nhớ → tách ra, phần còn lại hiển thị cho người dùng.
const BLOCK = /\n*```(?:ghi-nho|ghi_nho|ghinho|memory)\s*\n([\s\S]*?)```\s*$/i;
export function extract(text) {
  const raw = String(text ?? '');
  const m = BLOCK.exec(raw);
  if (!m) return { text: raw.trim(), items: [] };
  const items = m[1].split('\n').map((l) => l.replace(/^\s*[-*•\d.)]+\s*/, '').trim())
    .filter((l) => l && !/^(không có|none|\(trống\))/i.test(l) && l.length <= MAX_LEN && !looksSecret(l)).slice(0, 3);
  return { text: raw.replace(BLOCK, '').trim(), items };
}

// AI đề xuất → chờ duyệt (ask) hoặc lưu ngay (auto). Trả về id các ghi nhớ mới/đang chờ.
export function propose(items, { agentId = null, sourceChannel = null, sourceMessageId = null } = {}) {
  const m = mode();
  if (m === 'off') return [];
  const ids = [];
  for (const it of items) {
    try {
      const before = findSame(it);
      const row = add(it, { origin: 'ai', status: m === 'auto' ? 'active' : 'pending', agentId, sourceChannel, sourceMessageId });
      if (!before) ids.push(row.id);
    } catch { /* bỏ mục không hợp lệ */ }
  }
  return ids;
}
// Người dùng tự nói "hãy nhớ…" → lưu ngay (đó là lựa chọn của người dùng), kể cả khi tắt AI đề xuất.
export function rememberExplicit(text, { sourceChannel = null, sourceMessageId = null } = {}) {
  const ids = [];
  for (const it of detectExplicit(text)) {
    try { ids.push(add(it, { origin: 'user', status: 'active', sourceChannel, sourceMessageId }).id); } catch { /* bỏ qua */ }
  }
  return ids;
}

// ---------------------------------------------------------- Đưa vào lời nhắc
export function context() {
  const rows = all("SELECT content FROM memories WHERE status = 'active' ORDER BY updated_at DESC LIMIT ?", CONTEXT_ITEMS);
  if (!rows.length) return '';
  let out = ''; for (const r of rows) { const line = `- ${r.content}\n`; if (out.length + line.length > CONTEXT_CHARS) break; out += line; }
  return `\nĐIỀU GIÁM ĐỐC MUỐN CẢ ĐỘI GHI NHỚ (áp dụng khi liên quan; tin nhắn mới nhất được ưu tiên nếu mâu thuẫn):\n${out}`;
}
export function instruction() {
  if (mode() === 'off') return '';
  return `\nNếu tin nhắn của người dùng có thông tin LÂU DÀI đáng ghi nhớ cho các lần sau (sở thích, quy tắc làm việc, thông tin về công ty/dự án, quyết định đã chốt) mà chưa có trong danh sách ghi nhớ, thêm ở CUỐI câu trả lời một khối:
\`\`\`ghi-nho
- điều cần nhớ, một câu ngắn, tối đa 3 dòng
\`\`\`
Không ghi chuyện tạm thời, câu hỏi một lần, hay bí mật (mật khẩu, API key, số tài khoản). Không có gì đáng nhớ thì KHÔNG thêm khối này.`;
}
