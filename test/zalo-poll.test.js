import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-zpoll-'));
process.env.AIHUB_DATA = path.join(fixture, 'data');
const { db } = await import('../src/db.js');
const ZP = await import('../src/zalo-personal.js');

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
