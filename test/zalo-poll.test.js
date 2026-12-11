import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-zpoll-'));
process.env.AIHUB_DATA = path.join(fixture, 'data');
const { db, run, now } = await import('../src/db.js');
const ZP = await import('../src/zalo-personal.js');
const ZPOLL = await import('../src/zalo-polls.js');
const SCHED = await import('../src/schedules.js');

after(() => {
  db.close();
  fs.rmSync(fixture, { recursive: true, force: true });
});

test('extractZaloPollProposals tách khối zalo-poll và giữ nguyên phần lời nói', () => {
  const raw = `Đã chuẩn bị bình chọn cho nhóm Kỹ sư.
\`\`\`zalo-poll
{"group":"Kỹ sư công trường","question":"Chốt phương án thi công tầng 2?","options":["Phương án A","Phương án B"],"allowMultiChoices":true,"note":"Mời anh em bình chọn trước 16h"}
\`\`\`
Bạn vào Phê duyệt để bấm đăng nhé.`;
  const res = ZP.extractZaloPollProposals(raw);
  assert.equal(res.proposals.length, 1);
  assert.equal(res.proposals[0].group, 'Kỹ sư công trường');
  assert.deepEqual(res.proposals[0].options, ['Phương án A', 'Phương án B']);
  assert.ok(!res.text.includes('zalo-poll'));
  assert.ok(res.text.includes('Đã chuẩn bị bình chọn'));
  assert.ok(res.text.includes('Bạn vào Phê duyệt để bấm đăng nhé.'));
});

test('findGroupThread tìm đúng nhóm Zalo (bỏ qua chat cá nhân) theo tên tiếng Việt hoặc ID', () => {
  const list = [
    { id: '100001', type: 0, name: 'Kỹ sư công trường' },
    { id: '200001', type: 1, name: 'Nhóm Kỹ sư công trường' },
    { id: '200002', type: 1, name: 'Nhóm Báo tiền' },
  ];
  assert.equal(ZP.findGroupThread('200002', list)?.id, '200002');
  assert.equal(ZP.findGroupThread('kỹ sư công trường', list)?.id, '200001');
  assert.equal(ZP.findGroupThread('Báo tiền', list)?.id, '200002');
  assert.equal(ZP.findGroupThread('100001', list), null);
});

test('quản lý mẫu bình chọn, tự điền biến dự án/tuần và so sánh kết quả theo tuần', async () => {
  const tpl = ZPOLL.saveTemplate({
    name: 'Tiến độ tuần',
    threadId: '200001',
    groupName: 'Nhóm Kỹ sư',
    question: 'Tiến độ {du_an} ({tuan}) ngày {ngay}?',
    options: ['Đạt tiến độ', 'Chậm nhẹ', 'Cần hỗ trợ'],
    allowMultiChoices: true,
    note: 'Mời anh em {du_an} vào bình chọn {tuan}',
  });
  assert.ok(tpl.id);
  assert.equal(ZPOLL.listTemplates().length, 1);

  const filled = ZPOLL.fillPollPlaceholders(tpl.question, {
    projectName: 'SLP Tiến Du',
    weekLabel: 'Tuần 50/2026',
    dateLabel: '11/12/2026',
  });
  assert.equal(filled, 'Tiến độ SLP Tiến Du (Tuần 50/2026) ngày 11/12/2026?');
  assert.equal(ZPOLL.extractProjectFromGroupName('NỘI BỘ ĐA _ DINCO QUYẾT TOÁN'), 'DINCO');
  assert.equal(ZPOLL.extractProjectFromGroupName('NỘI BỘ ĐA _ NEWTECCONS BW YÊN PHONG QUYẾT TOÁN'), 'NEWTECCONS BW YÊN PHONG');
  assert.equal(
    ZPOLL.fillPollPlaceholders('Tiến độ {du_an} - {tuan}', { groupName: 'NỘI BỘ ĐA _ DINCO QUYẾT TOÁN', weekLabel: 'Tuần 50/2026' }),
    'Tiến độ DINCO - Tuần 50/2026',
  );

  // Giả lập 2 bình chọn của cùng 1 dự án ở Tuần 49 và Tuần 50 để kiểm tra đồng bộ & so sánh tuần
  const t0 = now() - 7 * 86400000;
  run(`INSERT INTO zalo_polls (id, template_id, project_name, week_label, thread_id, group_name, question, options_json, approval_id, poll_id, status, result_json, total_votes, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  'zp_w49', tpl.id, 'SLP Tiến Du', 'Tuần 49/2026', '200001', 'Nhóm Kỹ sư', 'Tiến độ SLP Tiến Du (Tuần 49/2026)?',
  JSON.stringify(['Đạt tiến độ', 'Chậm nhẹ']), 901, 'poll_49', 'active',
  JSON.stringify({ options: [{ content: 'Đạt tiến độ', votes: 3, voters: [] }, { content: 'Chậm nhẹ', votes: 1, voters: [] }], totalVotes: 4 }), 4, t0);

  run(`INSERT INTO zalo_polls (id, template_id, project_name, week_label, thread_id, group_name, question, options_json, approval_id, status, created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
  'zp_w50', tpl.id, 'SLP Tiến Du', 'Tuần 50/2026', '200001', 'Nhóm Kỹ sư', 'Tiến độ SLP Tiến Du (Tuần 50/2026)?',
  JSON.stringify(['Đạt tiến độ', 'Chậm nhẹ']), 902, 'pending', now());

  ZPOLL.onPollApprovalDecided(902, 'approved', { poll_id: 50050, options: [] });
  await ZPOLL.syncPollResult('zp_w50', async (pollId) => {
    assert.equal(pollId, '50050');
    return {
      options: [
        { content: 'Đạt tiến độ', votes: 6, voters: [{ dName: 'Nam' }] },
        { content: 'Chậm nhẹ', votes: 1, voters: [{ dName: 'Hùng' }] },
      ],
    };
  }, 'Tuần 50/2026');
  await ZPOLL.syncPollResult('zp_w50', async () => ({
    options: [
      { content: 'Đạt tiến độ', votes: 8, voters: [{ dName: 'Nam' }] },
      { content: 'Chậm nhẹ', votes: 1, voters: [{ dName: 'Hùng' }] },
    ],
  }), 'Tuần 51/2026');

  const cmp = ZPOLL.compareWeeklyProgress('SLP Tiến Du');
  assert.equal(cmp.projects.length, 1);
  assert.equal(cmp.projects[0].weeks.length, 3);
  assert.equal(cmp.projects[0].weeks[0].totalVotes, 4);
  assert.equal(cmp.projects[0].weeks[1].totalVotes, 7);
  assert.equal(cmp.projects[0].weeks[1].deltaVotes, 3);
  assert.equal(cmp.projects[0].weeks[2].totalVotes, 9);
  assert.equal(cmp.projects[0].weeks[2].deltaVotes, 2);

  const sheetRows = ZPOLL.exportWeeklyProgressRows('SLP Tiến Du', 'Tuần 51/2026');
  assert.equal(sheetRows.length, 2);
  assert.equal(sheetRows[0][0], 'Dự án');
  assert.equal(sheetRows[1][2], 'Tuần 51/2026');
  assert.equal(sheetRows[1][4], '9');
  assert.ok(sheetRows[1][6].includes('Đạt tiến độ: 8'));

  ZPOLL.deleteTemplate(tpl.id);
  assert.equal(ZPOLL.listTemplates().length, 0);

  const sc = SCHED.createSchedule({
    title: 'Bình chọn tiến độ tuần',
    target: 'zalo_poll',
    frequency: 'weekly',
    days: [1],
    time_hm: '08:00',
    prompt: JSON.stringify({
      question: 'Tiến độ {du_an} ({tuan})?',
      options: ['Đạt', 'Chậm'],
      items: [{ threadId: '200001', groupName: 'NỘI BỘ ĐA _ DINCO QUYẾT TOÁN' }],
    }),
  });
  assert.equal(sc.target, 'zalo_poll');
  assert.equal(sc.frequency, 'weekly');
  SCHED.deleteSchedule(sc.id);
});
