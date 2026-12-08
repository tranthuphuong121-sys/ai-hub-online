import { db, run, all, now } from './db.js';

db.exec('CREATE TABLE IF NOT EXISTS chat_topics (message_id INTEGER NOT NULL, topic TEXT NOT NULL, PRIMARY KEY(message_id, topic))');

// Lĩnh vực phân loại hội thoại & tranh luận. Mỗi tin của người dùng được xếp vào một hoặc nhiều lĩnh vực cụ thể
// (không bao giờ rơi vào mục "Khác").
const topics = [
  ['accounting', 'Kế toán', /kế toán|công nợ|hoá đơn|hóa đơn|thanh toán|quyết toán|tạm ứng|hoàn ứng|chứng từ|sổ sách|thuế|\bvat\b|ngân sách|đối chiếu|phải thu|phải trả|lương|chi phí|chuyển khoản|ngân hàng|báo tiền|số dư|thu chi|tài chính|tiền về|tiền mặt|bhxh|bảo hiểm/iu],
  ['business', 'Nghiệp vụ', /nghiệp vụ|kinh doanh|doanh thu|quy trình|khách hàng|hợp đồng|báo giá|dự toán|chào thầu|nhà cung cấp|đơn hàng|chuyển phát nhanh|giao hàng|tiến độ|kế hoạch|kiểm soát|tổng kết|lịch hẹn|lịch họp|công việc|dự án|bàn giao|đối tác|nhân sự|vận hành/iu],
  ['documentation', 'Tài liệu', /tài liệu|soạn thảo|hướng dẫn|báo cáo|\breadme\b|văn bản|công văn|biên bản|tờ trình|hồ sơ|thủ tục|hành chính|phòng 1 cửa|một cửa|ubnd|xã|phường|giấy tờ|chứng nhận|đăng ký|pháp lý|nghị định|thông tư|luật/iu],
  ['life', 'Đời sống', /gia đình|con cái|sinh con|mấy con|bé gái|bé trai|\bcon\b.*\btuổi\b|đồ uống|ăn uống|món ăn|nấu ăn|sức khỏe|du lịch|mua sắm|nhà cửa|học tập|giáo dục|trường học|nuôi dạy|tâm lý|hôn nhân|thời tiết|giải trí|thể thao|phim|nhạc/iu],
  ['coding', 'Lập trình', /lập trình|mã nguồn|javascript|python|\bcode\b|\bapi\b|\bsql\b|phần mềm|ứng dụng|\bhub\b|\bscript\b|hệ thống|tài khoản|cài đặt|tích hợp|tự động|webhook|telegram|ollama|google sheet|excel|zalo|gmail|máy tính|điện thoại|\bapp\b|\bweb\b/iu],
  ['testing', 'Kiểm thử', /kiểm thử|kiểm tra lỗi|\btest\b|\bdebug\b|\bbug\b|sửa lỗi|khắc phục|lỗi hệ thống|không hoạt động|bị lỗi/iu],
  ['research', 'Nghiên cứu', /nghiên cứu|tìm hiểu|tìm kiếm|tra cứu|nguồn dẫn|so sánh|phân tích|đánh giá|tư vấn|lựa chọn|nên chọn|nên dùng|nên làm|tại sao|như thế nào|kinh nghiệm|gợi ý|đề xuất/iu],
  ['creative', 'Sáng tạo', /sáng tạo|thiết kế|giao diện|hình ảnh|ý tưởng|(?:^|\s)vẽ(?=$|[\s,.!?:])|bức (?:ảnh|tranh|hình)|tấm (?:ảnh|hình)|tạo ảnh|\blogo\b|poster|banner|video|viết bài|quảng cáo|màu sắc/iu],
];
export const OTHER = 'other';
export const TOPIC_LIST = topics.map(([key, label]) => ({ key, label }));
const KEYS = new Set(TOPIC_LIST.map((t) => t.key));
export const isTopic = (key) => KEYS.has(key);

// Các lĩnh vực khớp từ khóa của một đoạn chữ.
export const topicsOf = (text) => topics.filter(([, , re]) => re.test(String(text || ''))).map(([key]) => key);

// Lĩnh vực cho một tin mới: luôn trả về ít nhất 1 lĩnh vực cụ thể (không bao giờ trả về "Khác").
export function pickTopics(text, current) {
  const s = String(text || '');
  const found = topicsOf(s);
  if (found.length) return found;
  if (current && isTopic(current)) return [current];
  if (/\?|nên|chọn|hỏi|là gì|bao nhiêu|ở đâu|khi nào/iu.test(s)) return ['research'];
  if (/làm|gửi|xem|kiểm|lịch|ngày|tuần|tháng|nhóm/iu.test(s)) return ['business'];
  return ['life'];
}

export function classify(id, text, keys = pickTopics(text)) {
  const valid = (Array.isArray(keys) ? keys : []).filter((k) => isTopic(k));
  const finalKeys = valid.length ? valid : pickTopics(text);
  for (const key of finalKeys) run('INSERT OR IGNORE INTO chat_topics VALUES (?,?)', id, key);
  return finalKeys;
}

// Chọn 1 lĩnh vực chính duy nhất cho mỗi câu hỏi (đếm số từ khóa khớp nhiều nhất, không bao giờ "Khác").
export function primaryTopic(text, current) {
  const s = String(text || '');
  let bestKey = '';
  let bestScore = 0;
  for (const [key, , re] of topics) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    const matches = s.match(g);
    const score = matches ? matches.length : 0;
    if (score > bestScore) { bestScore = score; bestKey = key; }
  }
  if (bestKey) return bestKey;
  return pickTopics(s, current)[0];
}

// Tự động phân loại lại toàn bộ tin cũ chưa có lĩnh vực hoặc từng bị xếp vào "other" (Khác).
export function reclassifyOther() {
  const legacy = all(`SELECT DISTINCT c.id, c.content, c.meta FROM chats c
    LEFT JOIN chat_topics t ON t.message_id = c.id
    WHERE c.author = 'user' AND (t.message_id IS NULL OR t.topic = 'other')`);
  for (const row of legacy) {
    const keys = pickTopics(row.content);
    run("DELETE FROM chat_topics WHERE message_id = ? AND topic = 'other'", row.id);
    for (const k of keys) run('INSERT OR IGNORE INTO chat_topics VALUES (?,?)', row.id, k);
    try {
      const m = JSON.parse(row.meta || '{}');
      if (Array.isArray(m.topics) && m.topics.includes('other')) {
        m.topics = [...new Set([...m.topics.filter((x) => isTopic(x)), ...keys])];
        run('UPDATE chats SET meta = ? WHERE id = ?', JSON.stringify(m), row.id);
      }
    } catch {}
  }
  return legacy.length;
}
try { reclassifyOther(); } catch {}

export function stats(channel, days, topic) {
  if (![0, 7, 30].includes(days)) throw new Error('Khoảng thời gian không hợp lệ');
  const cutoff = days ? now() - days * 86400000 : 0;
  const allChannels = channel === 'all';
  if (allChannels) {
    // Trên Tổng quan: mỗi lượt hỏi xếp vào ĐÚNG 1 lĩnh vực chính để tổng cột Lượt luôn bằng tổng lượt hỏi (100%).
    const msgs = all(`SELECT id, channel, content, created_at FROM chats
      WHERE author = 'user' AND created_at >= ? ORDER BY id DESC`, cutoff);
    const counts = new Map(topics.map(([key]) => [key, 0]));
    const matched = [];
    for (const m of msgs) {
      const p = primaryTopic(m.content);
      counts.set(p, (counts.get(p) || 0) + 1);
      if (topic && p === topic && matched.length < 100) matched.push(m);
    }
    const total = msgs.length;
    return {
      total,
      classified: total,
      primaryOnly: true,
      topics: topics.map(([key, label]) => {
        const count = counts.get(key) || 0;
        return { key, label, count, percent: total ? (count / total) * 100 : 0 };
      }),
      messages: matched,
    };
  }
  const rows = all(`SELECT c.id, t.topic FROM chats c LEFT JOIN chat_topics t ON c.id = t.message_id
    WHERE c.channel = ? AND c.author = 'user' AND c.created_at >= ?`, channel, cutoff);
  const total = new Set(rows.map((row) => row.id)).size;
  const named = rows.filter((row) => row.topic && row.topic !== OTHER);
  const classified = new Set(named.map((row) => row.id)).size;
  const messages = topic ? all(`SELECT c.id,c.channel,c.content,c.created_at FROM chats c JOIN chat_topics t ON c.id = t.message_id
    WHERE c.channel = ? AND c.author = 'user' AND c.created_at >= ? AND t.topic = ? ORDER BY c.id DESC LIMIT 100`,
  channel, cutoff, topic) : [];
  return {
    total, classified, topics: topics.map(([key, label]) => {
      const count = named.filter((row) => row.topic === key).length;
      return { key, label, count, percent: classified ? count / classified * 100 : 0 };
    }),
    messages,
  };
}
