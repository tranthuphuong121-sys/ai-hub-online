import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';

process.env.AIHUB_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-topics-'));
const { pickTopics, classify, stats, addCustomTopic, deleteCustomTopic, listTopicDefs } = await import('../src/chat-topics.js');
const { run, now } = await import('../src/db.js');

test('xếp tin vào lĩnh vực cụ thể theo từ khoá (bao gồm Đời sống)', () => {
  assert.deepEqual(pickTopics('tổng hợp công nợ phải thu tháng 11'), ['accounting']);
  assert.deepEqual(pickTopics('ai vẽ đẹp nhất hãy vẽ cho tôi 1 bức ảnh 12 con giáp'), ['creative']);
  assert.ok(pickTopics('soạn biên bản đối chiếu công nợ').includes('documentation'));
  assert.ok(pickTopics('gia đình nên sinh mấy con').includes('life'));
  assert.ok(pickTopics('phòng 1 cửa của xã Phúc Thịnh').includes('documentation'));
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
