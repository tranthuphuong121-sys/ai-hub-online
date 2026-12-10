import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.AIHUB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-topics-'));
const { pickTopics, classify, stats, addCustomTopic, deleteCustomTopic, listTopicDefs, setMessageTopic } = await import('../src/chat-topics.js');
const { run, now } = await import('../src/db.js');

test('xếp tin vào lĩnh vực cụ thể theo từ khoá (bao gồm Đời sống)', () => {
  assert.deepEqual(pickTopics('tổng hợp công nợ phải thu tháng 11'), ['accounting']);
  assert.deepEqual(pickTopics('ai vẽ đẹp nhất hãy vẽ cho tôi 1 bức ảnh 12 con giáp'), ['creative']);
  assert.ok(pickTopics('soạn biên bản đối chiếu công nợ').includes('documentation'));
  assert.ok(pickTopics('gia đình nên sinh mấy con').includes('life'));
  assert.deepEqual(pickTopics('kỷ niệm 10 năm ngày cưới và chồng làm đứt nhẫn cưới'), ['life']);
  assert.ok(!listTopicDefs().some((t) => t.key === 'business'));
  assert.ok(pickTopics('hợp đồng khách hàng và báo giá thanh toán').includes('accounting'));
});

test('không bao giờ phân loại vào mục Khác (other) mà luôn có lĩnh vực cụ thể', () => {
  const t1 = pickTopics('xin chào');
  assert.ok(t1.length >= 1 && !t1.includes('other'));
  assert.deepEqual(pickTopics('xin chào', 'accounting'), ['accounting']);
  const t2 = pickTopics('hôm nay nên ăn gì?', 'khong-co');
  assert.ok(t2.length >= 1 && !t2.includes('other'));
});

test('stats("all", 30) tổng hợp sơ đồ mạng nhện với tổng cột Lượt bằng đúng tổng lượt hỏi', () => {
  const ts = now();
  const r1 = run('INSERT INTO chats (channel, author, content, created_at) VALUES (?,?,?,?)', 'general', 'user', 'kiểm tra công nợ hóa đơn thuế tháng 12', ts);
  classify(Number(r1.lastInsertRowid), 'kiểm tra công nợ hóa đơn thuế tháng 12');
  const r2 = run('INSERT INTO chats (channel, author, content, created_at) VALUES (?,?,?,?)', 'thread:sched_demo', 'user', 'soạn biên bản báo cáo văn bản hành chính', ts);
  classify(Number(r2.lastInsertRowid), 'soạn biên bản báo cáo văn bản hành chính');

  const allStats = stats('all', 30);
  const sumCounts = allStats.topics.reduce((s, t) => s + t.count, 0);
  assert.equal(allStats.primaryOnly, true);
  assert.equal(allStats.classified, allStats.total);
  assert.equal(sumCounts, allStats.total);
  const acc = allStats.topics.find((t) => t.key === 'accounting');
  const doc = allStats.topics.find((t) => t.key === 'documentation');
  assert.ok(acc && acc.count >= 1);
  assert.ok(doc && doc.count >= 1);
});

test('tự mở rộng nhóm lĩnh vực mới và cho phép thêm/xóa lĩnh vực tùy chỉnh', () => {
  // Nội dung liên quan Giáo dục / Du lịch tự động mở rộng nhóm mới
  const edu = pickTopics('Lịch học Tiếng Anh Ocean Edu và Robotics tuần này');
  assert.ok(edu.includes('education'));
  assert.ok(listTopicDefs().some((t) => t.key === 'education'));

  // Người dùng tự thêm lĩnh vực tùy chỉnh
  const added = addCustomTopic({ label: 'Vận tải', keywords: 'xe tải, container, cảng biển' });
  assert.ok(added.key.startsWith('custom_'));
  assert.ok(pickTopics('Kiểm tra lịch container ra cảng biển').includes(added.key));

  // Xóa lĩnh vực tùy chỉnh
  deleteCustomTopic(added.key);
  assert.ok(!listTopicDefs().some((t) => t.key === added.key));
});

test('setMessageTopic sửa hoặc tạo lĩnh vực mới trực tiếp trên từng tin nhắn và đồng bộ Tổng quan', () => {
  const ts = now();
  const r = run('INSERT INTO chats (channel, author, content, meta, created_at) VALUES (?,?,?,?,?)',
    'general', 'user', 'Kiểm tra tiến độ công trình Sóc Sơn', '{}', ts);
  const mid = Number(r.lastInsertRowid);

  // Tạo lĩnh vực mới trực tiếp trên tin nhắn
  const res = setMessageTopic(mid, { newLabel: 'Xây dựng', keywords: 'công trình, xây dựng' });
  assert.ok(res.topic.startsWith('custom_'));
  const st = stats('all', 30);
  const xd = st.topics.find((t) => t.key === res.topic);
  assert.ok(xd && xd.count >= 1);

  // Đổi sang lĩnh vực có sẵn
  const res2 = setMessageTopic(mid, { topicKey: 'accounting' });
  assert.equal(res2.topic, 'accounting');
  deleteCustomTopic(res.topic);
});
