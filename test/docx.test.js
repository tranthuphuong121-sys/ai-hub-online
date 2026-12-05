import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const ctx = { TextEncoder, Uint8Array, Uint32Array, DataView, ArrayBuffer };
vm.runInNewContext(fs.readFileSync(new URL('../web/docx.js', import.meta.url), 'utf8'), ctx);
const { Docx } = ctx;

// Đọc ZIP (phương thức lưu) qua thư mục trung tâm, kiểm CRC từng tệp.
function unzip(buf) {
  const b = Buffer.from(buf);
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(end > 0, 'thiếu bản ghi kết thúc ZIP');
  const count = b.readUInt16LE(end + 10); let p = b.readUInt32LE(end + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(b.readUInt32LE(p), 0x02014b50);
    const crc = b.readUInt32LE(p + 16), size = b.readUInt32LE(p + 20), nlen = b.readUInt16LE(p + 28), off = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nlen);
    assert.equal(b.readUInt32LE(off), 0x04034b50);
    const lnlen = b.readUInt16LE(off + 26), elen = b.readUInt16LE(off + 28);
    const data = b.subarray(off + 30 + lnlen + elen, off + 30 + lnlen + elen + size);
    assert.equal(Docx.crc32(data), crc, `CRC sai: ${name}`);
    files[name] = data.toString('utf8');
    p += 46 + nlen + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return files;
}

test('tạo .docx hợp lệ: đủ 3 phần, CRC đúng, tiếng Việt giữ nguyên', () => {
  const bytes = Docx.build([
    { type: 'title', text: 'Chat chung · Lập trình' },
    { type: 'meta', text: 'Xuất lúc 17:00' },
    { type: 'heading', text: 'Hôm nay' },
    { type: 'author', text: 'Bạn — 17:00', me: true },
    { type: 'text', text: 'Nên dùng SQLite <hay> "JSON" & gì?' },
    { type: 'author', text: 'Claude — 17:01', note: 'Vòng 5 – Tổng kết' },
    { type: 'text', text: '## Kết luận\n**Giữ SQLite** vì ổn định.\n- Ý một\n1. Bước một\n```js\nconst a = 1;\n```\n| A | B |\n|---|---|\n| 1 | 2 |\nKý tự lạ \u0001 bị bỏ' },
    { type: 'system', text: 'Vòng 1/3' },
  ]);
  const files = unzip(bytes);
  assert.deepEqual(Object.keys(files).sort(), ['[Content_Types].xml', '_rels/.rels', 'word/document.xml']);
  const doc = files['word/document.xml'];
  assert.match(doc, /Chat chung · Lập trình/);
  assert.match(doc, /Nên dùng SQLite &lt;hay&gt; &quot;JSON&quot; &amp; gì\?/);
  assert.match(doc, /<w:b\/>[^]*?Giữ SQLite/);
  assert.match(doc, /• <\/w:t>/);
  assert.match(doc, /Consolas[^]*?const a = 1;/);
  assert.match(doc, /A {3}\| {3}B/);
  assert.doesNotMatch(doc, /\u0001|\*\*|##|```|\|---/);
  // thẻ mở/đóng cân bằng (XML hợp lệ ở mức cấu trúc)
  for (const tag of ['w:p', 'w:r', 'w:t', 'w:body', 'w:document']) {
    const open = (doc.match(new RegExp(`<${tag}[ >]`, 'g')) || []).length;
    const close = (doc.match(new RegExp(`</${tag}>`, 'g')) || []).length;
    assert.equal(open, close, `thẻ ${tag}`);
  }
});
