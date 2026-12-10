import { db, run, all, get, now } from './db.js';

db.exec(`
CREATE TABLE IF NOT EXISTS chat_topics (message_id INTEGER NOT NULL, topic TEXT NOT NULL, PRIMARY KEY(message_id, topic));
CREATE TABLE IF NOT EXISTS custom_topics (
  key TEXT PRIMARY KEY,
  label TEXT NOT NULL,
  keywords TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
`);

// 7 lĩnh vực cốt lõi (đã bỏ nhóm "Nghiệp vụ" quá chung chung). Khi gặp nội dung ngoài 7 nhóm này,
// hệ thống tự mở rộng thêm nhóm mới (hoặc người dùng tự thêm nhóm tùy chỉnh bất kỳ).
const CORE_TOPICS = [
  ['accounting', 'Kế toán', /kế toán|công nợ|hoá đơn|hóa đơn|thanh toán|quyết toán|tạm ứng|hoàn ứng|chứng từ|sổ sách|thuế|\bvat\b|ngân sách|đối chiếu|phải thu|phải trả|lương|chi phí|chuyển khoản|ngân hàng|báo tiền|số dư|thu chi|tài chính|tiền về|tiền mặt|bhxh|bảo hiểm|doanh thu|báo giá|dự toán|chào thầu|hợp đồng|đơn hàng|nhà cung cấp|khách hàng/iu],
  ['documentation', 'Tài liệu', /tài liệu|soạn thảo|hướng dẫn|báo cáo|\breadme\b|văn bản|công văn|biên bản|tờ trình|hồ sơ|chuyển phát nhanh|giao hàng|bàn giao|quy trình|kế hoạch|tiến độ|kiểm soát|tổng kết|lịch hẹn|lịch họp|thủ tục|hành chính|phòng 1 cửa|một cửa|ubnd|xã|phường|giấy tờ|chứng nhận|đăng ký|pháp lý|nghị định|thông tư|luật/iu],
  ['life', 'Đời sống', /gia đình|vợ chồng|chồng|(?<![a-zà-ỹ])vợ(?![a-zà-ỹ])|ngày cưới|đám cưới|nhẫn cưới|kỷ niệm|hôn nhân|tình cảm|tình yêu|con cái|sinh con|mấy con|bé gái|bé trai|\bcon\b.*\btuổi\b|sinh nhật|bố mẹ|cha mẹ|ông bà|nhà cửa|nuôi dạy|tâm lý|thời tiết|giải trí|thể thao|phim|nhạc|quà tặng|tặng quà/iu],
  ['coding', 'Lập trình', /lập trình|mã nguồn|javascript|python|\bcode\b|\bapi\b|\bsql\b|phần mềm|ứng dụng|\bhub\b|\bscript\b|hệ thống|tài khoản|cài đặt|tích hợp|tự động|webhook|telegram|ollama|google sheet|excel|zalo|gmail|máy tính|\bapp\b|\bweb\b/iu],
  ['testing', 'Kiểm thử', /kiểm thử|kiểm tra lỗi|\btest\b|\bdebug\b|\bbug\b|sửa lỗi|khắc phục|lỗi hệ thống|không hoạt động|bị lỗi/iu],
  ['research', 'Nghiên cứu', /nghiên cứu|tìm hiểu|tìm kiếm|tra cứu|nguồn dẫn|so sánh|phân tích|đánh giá|tư vấn|lựa chọn|nên chọn|nên dùng|nên làm|tại sao|như thế nào|kinh nghiệm|gợi ý|đề xuất/iu],
  ['creative', 'Sáng tạo', /sáng tạo|thiết kế|giao diện|hình ảnh|ý tưởng|(?:^|\s)vẽ(?=$|[\s,.!?:])|bức (?:ảnh|tranh|hình)|tấm (?:ảnh|hình)|tạo ảnh|\blogo\b|poster|banner|video|viết bài|màu sắc/iu],
];

// Danh mục lĩnh vực mở rộng tự động: nếu câu hỏi liên quan đến các mảng này thì tự động tăng thêm nhóm lĩnh vực mới!
const AUTO_EXTRA_TOPICS = [
  ['education', 'Giáo dục', 'học tiếng anh, gia sư, robotics, khóa học, giảng dạy, trường học, học sinh, sinh viên, đại học, môn học, bài tập, thi cử, lớp học, giáo dục, đào tạo, ocean edu, lịch học'],
  ['health', 'Sức khỏe', 'sức khỏe, bệnh viện, khám bệnh, bác sĩ, thuốc, dinh dưỡng, tập thể dục, gym, yoga, đau đầu, mất ngủ, tiêm chủng, y tế'],
  ['realestate', 'Bất động sản', 'bất động sản, nhà đất, sổ đỏ, chung cư, căn hộ, thuê nhà, mua nhà, đất nền, môi giới, biệt thự, mặt bằng'],
  ['investment', 'Đầu tư', 'đầu tư, chứng khoán, cổ phiếu, trái phiếu, giá vàng, lãi suất, tiết kiệm, tỷ giá, ngoại tệ, crypto, bitcoin, quỹ mở'],
  ['hr', 'Nhân sự', 'nhân sự, tuyển dụng, phỏng vấn, chấm công, nghỉ phép, ứng viên, đánh giá nhân viên, hợp đồng lao động, khen thưởng'],
  ['travel', 'Du lịch', 'du lịch, khách sạn, vé máy bay, homestay, nghỉ dưỡng, resort, đi biển, cắm trại, visa, lịch trình đi chơi'],
  ['food', 'Ẩm thực', 'đồ uống, ăn uống, món ăn, nấu ăn, nhà hàng, quán ăn, cà phê, trà sữa, thực đơn, công thức nấu'],
  ['marketing', 'Marketing', 'marketing, quảng cáo, facebook ads, tiktok, seo, thương hiệu, bán hàng, chăm sóc khách hàng, khuyến mãi, livestream, fanpage'],
];

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function compileKeywords(keywords) {
  const parts = String(keywords || '').split(/[,;\n|]+/).map((x) => x.trim()).filter(Boolean);
  if (!parts.length) return null;
  return new RegExp(parts.map(escRe).join('|'), 'iu');
}
const slugKey = (label) => 'custom_' + String(label || '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
  .toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32) || `custom_${Date.now()}`;

function getCustomTopicDefs() {
  return all('SELECT key, label, keywords FROM custom_topics ORDER BY created_at ASC')
    .map((r) => [r.key, r.label, compileKeywords(r.keywords), r.keywords, true])
    .filter((x) => x[2]);
}

function getAllTopicDefs() {
  return [...CORE_TOPICS.map(([k, l, re]) => [k, l, re, '', false]), ...getCustomTopicDefs()];
}

function maybePromoteExtraTopic(text) {
  const s = String(text || '');
  if (!s.trim()) return [];
  const existingKeys = new Set(getAllTopicDefs().map((t) => t[0]));
  const promoted = [];
  for (const [key, label, keywords] of AUTO_EXTRA_TOPICS) {
    if (existingKeys.has(key)) continue;
    const re = compileKeywords(keywords);
    if (re && re.test(s)) {
      run('INSERT OR IGNORE INTO custom_topics (key, label, keywords, created_at) VALUES (?,?,?,?)', key, label, keywords, now());
      promoted.push(key);
    }
  }
  return promoted;
}

export function listTopicDefs() {
  return getAllTopicDefs().map(([key, label, , keywords, custom]) => ({ key, label, keywords, custom }));
}

export function addCustomTopic({ label, keywords }) {
  const cleanLabel = String(label || '').trim().slice(0, 40);
  const cleanKw = String(keywords || '').trim().slice(0, 600);
  if (!cleanLabel) throw new Error('Cần nhập tên lĩnh vực mới');
  const kwList = cleanKw || cleanLabel.toLowerCase();
  if (!compileKeywords(kwList)) throw new Error('Cần ít nhất 1 từ khóa nhận diện cho lĩnh vực');
  const dup = getAllTopicDefs().find((t) => t[1].toLowerCase() === cleanLabel.toLowerCase());
  if (dup) throw new Error(`Lĩnh vực "${cleanLabel}" đã tồn tại`);
  let key = slugKey(cleanLabel);
  if (get('SELECT 1 FROM custom_topics WHERE key = ?', key)) key = `${key}_${Date.now().toString(36).slice(-3)}`;
  run('INSERT INTO custom_topics (key, label, keywords, created_at) VALUES (?,?,?,?)', key, cleanLabel, kwList, now());
  return { key, label: cleanLabel, keywords: kwList, custom: true };
}

export function deleteCustomTopic(key) {
  const k = String(key || '').trim();
  if (CORE_TOPICS.some((t) => t[0] === k)) throw new Error('Không thể xóa lĩnh vực mặc định');
  run('DELETE FROM custom_topics WHERE key = ?', k);
  run('DELETE FROM chat_topics WHERE topic = ?', k);
  return { ok: true, key: k };
}

export function setMessageTopic(messageId, { topicKey = '', newLabel = '', keywords = '' } = {}) {
  const id = Number(messageId);
  const row = get('SELECT id, channel, content, meta FROM chats WHERE id = ?', id);
  if (!row) throw new Error('Không tìm thấy tin nhắn');
  let key = String(topicKey || '').trim();
  const cleanNew = String(newLabel || '').trim();
  if (cleanNew) {
    const existing = getAllTopicDefs().find((t) => t[1].toLowerCase() === cleanNew.toLowerCase());
    key = existing ? existing[0] : addCustomTopic({ label: cleanNew, keywords }).key;
  }
  if (!isTopic(key)) throw new Error('Lĩnh vực không hợp lệ');
  run('DELETE FROM chat_topics WHERE message_id = ?', id);
  run('INSERT OR IGNORE INTO chat_topics VALUES (?,?)', id, key);
  let meta = {};
  try { meta = JSON.parse(row.meta || '{}'); } catch {}
  meta.topics = [key];
  meta.manualTopic = key;
  run('UPDATE chats SET meta = ? WHERE id = ?', JSON.stringify(meta), id);
  // Đồng bộ lĩnh vực cho các câu trả lời AI gắn với tin nhắn này
  for (const r of all("SELECT id, meta FROM chats WHERE json_extract(meta, '$.sourceId') = ?", id)) {
    try {
      const rm = JSON.parse(r.meta || '{}');
      rm.topics = [key];
      run('UPDATE chats SET meta = ? WHERE id = ?', JSON.stringify(rm), r.id);
    } catch {}
  }
  return { ok: true, id, channel: row.channel, topic: key, topics: [key], defs: listTopicDefs() };
}

export const OTHER = 'other';
export const TOPIC_LIST = CORE_TOPICS.map(([key, label]) => ({ key, label }));
export const isTopic = (key) => getAllTopicDefs().some((t) => t[0] === key);

// Các lĩnh vực khớp từ khóa của một đoạn chữ (tự động mở rộng nhóm lĩnh vực mới nếu phù hợp).
export const topicsOf = (text) => {
  maybePromoteExtraTopic(text);
  return getAllTopicDefs().filter(([, , re]) => re.test(String(text || ''))).map(([key]) => key);
};

// Lĩnh vực cho một tin mới: luôn trả về ít nhất 1 lĩnh vực cụ thể (không bao giờ trả về "Khác").
export function pickTopics(text, current) {
  const s = String(text || '');
  const found = topicsOf(s);
  if (found.length) return found;
  if (current && isTopic(current)) return [current];
  if (/\?|nên|chọn|hỏi|là gì|bao nhiêu|ở đâu|khi nào/iu.test(s)) return ['research'];
  return ['life'];
}

export function classify(id, text, keys = pickTopics(text)) {
  const valid = (Array.isArray(keys) ? keys : []).filter((k) => isTopic(k));
  const finalKeys = valid.length ? valid : pickTopics(text);
  for (const key of finalKeys) run('INSERT OR IGNORE INTO chat_topics VALUES (?,?)', id, key);
  return finalKeys;
}

// Chọn 1 lĩnh vực chính duy nhất cho mỗi câu hỏi (đếm số từ khóa khớp nhiều nhất, tự mở rộng nếu khớp nhóm mới).
export function primaryTopic(text, current) {
  const s = String(text || '');
  maybePromoteExtraTopic(s);
  let bestKey = '';
  let bestScore = 0;
  for (const [key, , re] of getAllTopicDefs()) {
    const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
    const matches = s.match(g);
    const score = matches ? matches.length : 0;
    if (score > bestScore) { bestScore = score; bestKey = key; }
  }
  if (bestKey) return bestKey;
  return pickTopics(s, current)[0];
}

// Tự động phân loại lại toàn bộ tin cũ chưa có lĩnh vực hoặc từng bị xếp vào "other"/"business".
export function reclassifyOther() {
  const legacy = all(`SELECT DISTINCT c.id, c.content, c.meta FROM chats c
    LEFT JOIN chat_topics t ON t.message_id = c.id
    WHERE c.author = 'user' AND (t.message_id IS NULL OR t.topic IN ('other', 'business'))`);
  for (const row of legacy) {
    const keys = pickTopics(row.content);
    run("DELETE FROM chat_topics WHERE message_id = ? AND topic IN ('other', 'business')", row.id);
    for (const k of keys) run('INSERT OR IGNORE INTO chat_topics VALUES (?,?)', row.id, k);
    try {
      const m = JSON.parse(row.meta || '{}');
      if (Array.isArray(m.topics) && m.topics.some((x) => x === 'other' || x === 'business')) {
        m.topics = [...new Set([...m.topics.filter((x) => isTopic(x)), ...keys])];
        if (m.primaryTopic === 'other' || m.primaryTopic === 'business') m.primaryTopic = keys[0];
        if (m.manualTopic === 'other' || m.manualTopic === 'business') delete m.manualTopic;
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
    const msgs = all(`SELECT id, channel, content, meta, created_at FROM chats
      WHERE author = 'user' AND created_at >= ? ORDER BY id DESC`, cutoff);
    const counts = new Map();
    const matched = [];
    for (const m of msgs) {
      let manual = '';
      try { const pm = JSON.parse(m.meta || '{}'); if (pm.manualTopic && isTopic(pm.manualTopic)) manual = pm.manualTopic; } catch {}
      const p = manual || primaryTopic(m.content);
      counts.set(p, (counts.get(p) || 0) + 1);
      if (topic && p === topic && matched.length < 100) matched.push(m);
    }
    const defs = getAllTopicDefs();
    const total = msgs.length;
    return {
      total,
      classified: total,
      primaryOnly: true,
      topics: defs.map(([key, label, , , custom]) => {
        const count = counts.get(key) || 0;
        return { key, label, count, percent: total ? (count / total) * 100 : 0, custom: !!custom };
      }),
      messages: matched,
    };
  }
  const defs = getAllTopicDefs();
  const rows = all(`SELECT c.id, t.topic FROM chats c LEFT JOIN chat_topics t ON c.id = t.message_id
    WHERE c.channel = ? AND c.author = 'user' AND c.created_at >= ?`, channel, cutoff);
  const total = new Set(rows.map((row) => row.id)).size;
  const named = rows.filter((row) => row.topic && row.topic !== OTHER);
  const classified = new Set(named.map((row) => row.id)).size;
  const messages = topic ? all(`SELECT c.id,c.channel,c.content,c.created_at FROM chats c JOIN chat_topics t ON c.id = t.message_id
    WHERE c.channel = ? AND c.author = 'user' AND c.created_at >= ? AND t.topic = ? ORDER BY c.id DESC LIMIT 100`,
  channel, cutoff, topic) : [];
  return {
    total, classified, topics: defs.map(([key, label, , , custom]) => {
      const count = named.filter((row) => row.topic === key).length;
      return { key, label, count, percent: classified ? count / classified * 100 : 0, custom: !!custom };
    }),
    messages,
  };
}
