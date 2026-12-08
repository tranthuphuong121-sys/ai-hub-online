import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { extractTextFromBuffer } from '../src/file-extract.js';
import { diffSheetRows, extractSheetWrites } from '../src/integrations.js';

function makeZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBuf = Buffer.from(name, 'utf8');
    const raw = Buffer.from(content, 'utf8');
    const comp = zlib.deflateRawSync(raw);
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    locals.push(local, comp);

    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    centrals.push(central);
    offset += local.length + comp.length;
  }
  const cdBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(Object.keys(files).length, 8);
  eocd.writeUInt16LE(Object.keys(files).length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

test('diffSheetRows phát hiện chính xác dòng mới và dòng thay đổi', () => {
  const prev = [{ rowNum: 1, text: 'Tên | Số tiền' }, { rowNum: 2, text: 'Khách A | 100' }];
  const cur = [
    { rowNum: 1, text: 'Tên | Số tiền' },
    { rowNum: 2, text: 'Khách A | 150' },
    { rowNum: 3, text: 'Khách B | 200' },
  ];
  const d = diffSheetRows(prev, cur);
  assert.equal(d.added.length, 1);
  assert.equal(d.added[0].rowNum, 3);
  assert.equal(d.changed.length, 1);
  assert.equal(d.changed[0].rowNum, 2);
});

test('extractTextFromBuffer đọc chuẩn .xlsx, .docx và .csv tiếng Việt', () => {
  const csv = extractTextFromBuffer('bao-cao.csv', Buffer.from('Dự án,Số tiền\nĐông Á,500000', 'utf8'));
  assert.ok(csv.text.includes('Đông Á'));

  const docxZip = makeZip({
    'word/document.xml': '<w:document><w:body><w:p><w:r><w:t>Báo cáo công nợ tháng 12</w:t></w:r></w:p></w:body></w:document>',
  });
  const docx = extractTextFromBuffer('cong-no.docx', docxZip);
  assert.equal(docx.text, 'Báo cáo công nợ tháng 12');

  const xlsxZip = makeZip({
    'xl/workbook.xml': '<workbook><sheets><sheet name="Thanh toán 2026" sheetId="1"/></sheets></workbook>',
    'xl/sharedStrings.xml': '<sst><si><t>Khách hàng</t></si><si><t>Công ty Đông Á</t></si></sst>',
    'xl/worksheets/sheet1.xml': '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2"><v>250000</v></c></row></sheetData></worksheet>',
  });
  const xlsx = extractTextFromBuffer('thanh-toan.xlsx', xlsxZip);
  assert.ok(xlsx.text.includes('Thanh toán 2026'));
  assert.ok(xlsx.text.includes('Công ty Đông Á | 250000'));
  assert.equal(xlsx.sheetName, 'Thanh toán 2026');
  assert.deepEqual(xlsx.rows, [['Khách hàng'], ['Công ty Đông Á', '250000']]);
  assert.deepEqual(csv.rows, [['Dự án', 'Số tiền'], ['Đông Á', '500000']]);

  assert.throws(() => extractTextFromBuffer('file.exe', Buffer.from('MZ')), /chưa hỗ trợ/);
});

test('listWorkspaceFiles quét tệp trong thư mục và bỏ qua thư mục ẩn / node_modules', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const { registerWorkspace, listWorkspaceFiles } = await import('../src/chat-workspace.js');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-wsfiles-'));
  try {
    fs.writeFileSync(path.join(dir, 'README.md'), '# Demo', 'utf8');
    fs.mkdirSync(path.join(dir, 'docs'));
    fs.writeFileSync(path.join(dir, 'docs', 'ke-hoach.txt'), 'Nội dung', 'utf8');
    fs.mkdirSync(path.join(dir, 'node_modules'));
    fs.writeFileSync(path.join(dir, 'node_modules', 'pkg.js'), 'x', 'utf8');
    fs.mkdirSync(path.join(dir, '.git'));
    fs.writeFileSync(path.join(dir, '.git', 'HEAD'), 'ref', 'utf8');
    const ws = registerWorkspace(dir);
    const files = listWorkspaceFiles(ws.id);
    assert.deepEqual(files, ['docs/ke-hoach.txt', 'README.md']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('extractSheetWrites tách khối sheets-ghi khỏi nội dung trả lời AI', () => {
  const raw = 'Đã tổng hợp hồ sơ gửi đi.\n```sheets-ghi\n[{"action":"append","spreadsheetId":"1V-Q1zViMPYaP4wZhiBDeSaxhMz85XmBP0P7XXpbrC0Q","range":"\'HỒ SƠ ĐI\'!A:H","summary":"Thêm hồ sơ AMC","values":[["AMC","Hồ sơ thanh toán","08/12/2026"]]}]\n```';
  const r = extractSheetWrites(raw);
  assert.equal(r.text, 'Đã tổng hợp hồ sơ gửi đi.');
  assert.equal(r.proposals.length, 1);
  assert.equal(r.proposals[0].action, 'append');
  assert.equal(r.proposals[0].values[0][0], 'AMC');
});
