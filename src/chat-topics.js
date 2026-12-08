import { db, run, all, now } from './db.js';

db.exec('CREATE TABLE IF NOT EXISTS chat_topics (message_id INTEGER NOT NULL, topic TEXT NOT NULL, PRIMARY KEY(message_id, topic))');

// Lĩnh vực của Chat chung. Mỗi tin của người dùng được xếp vào một hoặc nhiều lĩnh vực theo từ khoá;
// câu trả lời của AI đi theo lĩnh vực của tin gốc. Không khớp lĩnh vực nào → "Khác".
const topics = [
  ['accounting', 'Kế toán', /kế toán|công nợ|hoá đơn|hóa đơn|thanh toán|quyết toán|tạm ứng|hoàn ứng|chứng từ|sổ sách|thuế|\bvat\b|ngân sách|đối chiếu|phải thu|phải trả|lương|chi phí/iu],
  ['business', 'Nghiệp vụ', /nghiệp vụ|kinh doanh|doanh thu|quy trình|khách hàng|hợp đồng|báo giá|dự toán|chào thầu|nhà cung cấp|đơn hàng/iu],
  ['coding', 'Lập trình', /lập trình|mã nguồn|javascript|python|\bcode\b|\bapi\b|\bsql\b|phần mềm|\bhub\b|\bscript\b/iu],
  ['testing', 'Kiểm thử', /kiểm thử|kiểm tra lỗi|\btest\b|\bdebug\b|\bbug\b|sửa lỗi/iu],
  ['research', 'Nghiên cứu', /nghiên cứu|tìm hiểu|tìm kiếm|tra cứu|nguồn dẫn|so sánh/iu],
  ['documentation', 'Tài liệu', /tài liệu|soạn thảo|hướng dẫn|báo cáo|\breadme\b|văn bản|công văn|biên bản|tờ trình/iu],
  ['creative', 'Sáng tạo', /sáng tạo|thiết kế|giao diện|hình ảnh|ý tưởng|(?:^|\s)vẽ(?=$|[\s,.!?:])|bức (?:ảnh|tranh|hình)|tấm (?:ảnh|hình)|tạo ảnh|\blogo\b|poster|banner/iu],
];
export const OTHER = 'other';
export const TOPIC_LIST = [...topics.map(([key, label]) => ({ key, label })), { key: OTHER, label: 'Khác' }];
const KEYS = new Set(TOPIC_LIST.map((t) => t.key));
export const isTopic = (key) => KEYS.has(key);

// Các lĩnh vực của một đoạn chữ (không gồm "Khác").
export const topicsOf = (text) => topics.filter(([, , re]) => re.test(String(text || ''))).map(([key]) => key);

// Lĩnh vực cho một tin mới: theo từ khoá; không khớp thì lấy mục người dùng đang đứng, cuối cùng là "Khác".
export function pickTopics(text, current) {
  const found = topicsOf(text);
  if (found.length) return found;
  return [current && isTopic(current) ? current : OTHER];
}

export function classify(id, text, keys = pickTopics(text)) {
  for (const key of keys) run('INSERT OR IGNORE INTO chat_topics VALUES (?,?)', id, key);
  return keys;
}

export function stats(channel, days, topic) {
  if (![0, 7, 30].includes(days)) throw new Error('Khoảng thời gian không hợp lệ');
  const cutoff = days ? now() - days * 86400000 : 0;
  const allChannels = channel === 'all';
  const rows = allChannels
    ? all(`SELECT c.id, t.topic FROM chats c LEFT JOIN chat_topics t ON c.id = t.message_id
        WHERE c.author = 'user' AND c.created_at >= ?`, cutoff)
    : all(`SELECT c.id, t.topic FROM chats c LEFT JOIN chat_topics t ON c.id = t.message_id
        WHERE c.channel = ? AND c.author = 'user' AND c.created_at >= ?`, channel, cutoff);
  const total = new Set(rows.map((row) => row.id)).size;
  const named = rows.filter((row) => row.topic && row.topic !== OTHER);
  const classified = new Set(named.map((row) => row.id)).size;
  const messages = !topic ? [] : (allChannels
    ? all(`SELECT c.id,c.channel,c.content,c.created_at FROM chats c JOIN chat_topics t ON c.id = t.message_id
        WHERE c.author = 'user' AND c.created_at >= ? AND t.topic = ? ORDER BY c.id DESC LIMIT 100`, cutoff, topic)
    : all(`SELECT c.id,c.channel,c.content,c.created_at FROM chats c JOIN chat_topics t ON c.id = t.message_id
        WHERE c.channel = ? AND c.author = 'user' AND c.created_at >= ? AND t.topic = ? ORDER BY c.id DESC LIMIT 100`,
      channel, cutoff, topic));
  return {
    total, classified, topics: topics.map(([key, label]) => {
      const count = named.filter((row) => row.topic === key).length;
      return { key, label, count, percent: classified ? count / classified * 100 : 0 };
    }),
    messages,
  };
}
