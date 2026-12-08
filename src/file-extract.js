// Trích xuất nội dung văn bản / bảng từ tệp đính kèm (.xlsx, .docx, .csv, .txt, .md, .json…) bằng Node thuần (không cần cài thêm thư viện).
import path from 'node:path';
import zlib from 'node:zlib';

function decodeXmlEntities(s) {
  return String(s || '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)));
}

// Đọc các mục trong tệp ZIP (.xlsx, .docx) từ End-of-Central-Directory (hỗ trợ cả Data Descriptor bit 3).
export function unzipEntries(buf) {
  const entries = new Map();
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Tệp nén không hợp lệ');
  const cdCount = buf.readUInt16LE(eocd + 10);
  let pos = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < cdCount && pos + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) break;
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localOff = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');
    pos += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/') || localOff + 30 > buf.length) continue;
    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const dataStart = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(dataStart, dataStart + compSize);
    try {
      const data = method === 0 ? raw : method === 8 ? zlib.inflateRawSync(raw) : null;
      if (data) entries.set(name, data);
    } catch {}
  }
  return entries;
}

function extractXlsx(buf) {
  const zip = unzipEntries(buf);
  const shared = [];
  const ssXml = zip.get('xl/sharedStrings.xml')?.toString('utf8') || '';
  if (ssXml) {
    for (const m of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
      const text = Array.from(m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (t) => decodeXmlEntities(t[1])).join('');
      shared.push(text);
    }
  }
  const sheetNames = [];
  const wbXml = zip.get('xl/workbook.xml')?.toString('utf8') || '';
  for (const m of wbXml.matchAll(/<sheet\b[^>]*name="([^"]+)"/g)) sheetNames.push(decodeXmlEntities(m[1]));

  const sheetFiles = Array.from(zip.keys())
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))
    .slice(0, 4);

  const blocks = [];
  for (let si = 0; si < sheetFiles.length; si++) {
    const xml = zip.get(sheetFiles[si]).toString('utf8');
    const title = sheetNames[si] || `Sheet${si + 1}`;
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*r="(\d+)"[^>]*>([\s\S]*?)<\/row>/g)) {
      const rNum = rm[1];
      const cells = [];
      for (const cm of rm[2].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cm[1];
        const body = cm[2];
        const type = /\bt="([^"]+)"/.exec(attrs)?.[1] || '';
        let val = '';
        if (type === 's') {
          const idx = Number(/<v>(\d+)<\/v>/.exec(body)?.[1]);
          val = Number.isFinite(idx) ? (shared[idx] ?? '') : '';
        } else if (type === 'inlineStr') {
          val = Array.from(body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (t) => decodeXmlEntities(t[1])).join('');
        } else {
          val = decodeXmlEntities(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] || '');
        }
        cells.push(val.replace(/\s+/g, ' ').trim());
      }
      if (cells.some(Boolean)) rows.push(`R${rNum}: ${cells.slice(0, 26).join(' | ').replace(/(\s*\|\s*)+$/, '')}`);
      if (rows.length >= 120) break;
    }
    blocks.push(`### Sheet "${title}" (${rows.length} dòng)\n${rows.join('\n')}`);
  }
  return blocks.join('\n\n') || '(Tệp Excel trống)';
}

function extractDocx(buf) {
  const zip = unzipEntries(buf);
  const xml = zip.get('word/document.xml')?.toString('utf8') || '';
  if (!xml) throw new Error('Không tìm thấy nội dung trong tệp Word');
  const paras = [];
  for (const pm of xml.matchAll(/<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g)) {
    const line = Array.from(pm[1].matchAll(/<w:t\b[^>]*>([\s\S]*?)<\/w:t>/g), (t) => decodeXmlEntities(t[1])).join('').trim();
    if (line) paras.push(line);
  }
  return paras.join('\n') || '(Tệp Word trống)';
}

const TEXT_EXTS = new Set(['.txt', '.md', '.csv', '.tsv', '.json', '.log', '.xml', '.html', '.htm', '.js', '.ts', '.py', '.sql', '.css', '.yml', '.yaml']);
const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);

function extractPdfBasic(buf) {
  // Trích xuất nhanh chuỗi văn bản trong stream PDF thuần (không cần thư viện ngoài).
  const latin = buf.toString('latin1');
  const chunks = [];
  for (const m of latin.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let raw = Buffer.from(m[1], 'latin1');
    try { raw = zlib.inflateSync(raw); } catch {}
    const s = raw.toString('utf8');
    for (const tm of s.matchAll(/\(([^()\\]{2,300})\)\s*Tj/g)) chunks.push(tm[1]);
  }
  const joined = chunks.join(' ').replace(/\s+/g, ' ').trim();
  return joined || '';
}

function parseCsvLine(line, sep = ',') {
  const out = [];
  let cur = '';
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQ) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') inQ = false;
      else cur += ch;
    } else if (ch === '"') {
      inQ = true;
    } else if (ch === sep) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export function extractRowsFromBuffer(filename, buf, maxRows = 200) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  if (ext === '.csv' || ext === '.tsv') {
    const sep = ext === '.tsv' ? '\t' : ',';
    const text = buf.toString('utf8').replace(/^\uFEFF/, '');
    const rows = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, maxRows).map((l) => parseCsvLine(l, sep));
    return { sheetName: path.basename(filename, ext), rows };
  }
  if (ext === '.xlsx') {
    const zip = unzipEntries(buf);
    const shared = [];
    const ssXml = zip.get('xl/sharedStrings.xml')?.toString('utf8') || '';
    if (ssXml) {
      for (const m of ssXml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/g)) {
        shared.push(Array.from(m[1].matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (t) => decodeXmlEntities(t[1])).join(''));
      }
    }
    const wbXml = zip.get('xl/workbook.xml')?.toString('utf8') || '';
    const sheetName = decodeXmlEntities(/<sheet\b[^>]*name="([^"]+)"/.exec(wbXml)?.[1] || 'Sheet1');
    const firstSheet = Array.from(zip.keys())
      .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
      .sort((a, b) => Number(a.match(/\d+/)[0]) - Number(b.match(/\d+/)[0]))[0];
    if (!firstSheet) return { sheetName, rows: [] };
    const xml = zip.get(firstSheet).toString('utf8');
    const rows = [];
    for (const rm of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells = [];
      for (const cm of rm[1].matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>/g)) {
        const attrs = cm[1];
        const body = cm[2];
        const type = /\bt="([^"]+)"/.exec(attrs)?.[1] || '';
        let val = '';
        if (type === 's') {
          const idx = Number(/<v>(\d+)<\/v>/.exec(body)?.[1]);
          val = Number.isFinite(idx) ? (shared[idx] ?? '') : '';
        } else if (type === 'inlineStr') {
          val = Array.from(body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g), (t) => decodeXmlEntities(t[1])).join('');
        } else {
          val = decodeXmlEntities(/<v>([\s\S]*?)<\/v>/.exec(body)?.[1] || '');
        }
        cells.push(val.replace(/\s+/g, ' ').trim());
      }
      if (cells.some(Boolean)) rows.push(cells.slice(0, 26));
      if (rows.length >= maxRows) break;
    }
    return { sheetName, rows };
  }
  return { sheetName: '', rows: [] };
}

export function extractTextFromBuffer(filename, buf, maxChars = 12000, savedPath = '') {
  const ext = path.extname(String(filename || '')).toLowerCase();
  const base = path.basename(String(filename || 'tep'));
  if (IMAGE_EXTS.has(ext)) {
    return {
      filename: base,
      size: buf.length,
      kind: 'image',
      savedPath,
      text: savedPath
        ? `[Ảnh đính kèm đã lưu tại đường dẫn: ${savedPath} — hãy dùng công cụ Read để xem trực tiếp ảnh này, đọc OCR toàn bộ chữ/số (hóa đơn, UNC ngân hàng, biên bản giao hàng…) và tổng hợp thành bảng rõ ràng nếu người dùng yêu cầu.]`
        : `[Ảnh đính kèm: ${base}]`,
      truncated: false,
    };
  }
  if (ext === '.pdf') {
    const basic = extractPdfBasic(buf);
    const hint = savedPath ? `\n[Tệp PDF gốc đã lưu tại: ${savedPath} — nếu văn bản trích xuất bên dưới còn thiếu hoặc là PDF scan ảnh, hãy dùng công cụ Read để đọc trực tiếp tệp PDF này.]` : '';
    const body = basic ? basic.slice(0, maxChars) : '(PDF dạng scan/ảnh hoặc mã hóa phông — AI có thể đọc trực tiếp từ tệp đã lưu)';
    return {
      filename: base,
      size: buf.length,
      kind: 'pdf',
      savedPath,
      text: `${body}${hint}`,
      truncated: basic.length > maxChars,
    };
  }
  let full = '';
  if (ext === '.xlsx') full = extractXlsx(buf);
  else if (ext === '.docx') full = extractDocx(buf);
  else if (TEXT_EXTS.has(ext) || !ext) full = buf.toString('utf8');
  else throw new Error(`Định dạng ${ext} chưa hỗ trợ đọc trực tiếp — hãy dùng .xlsx, .docx, .pdf, .png, .jpg, .csv, .txt, .md hoặc .json`);

  const clean = full.replace(/\u0000/g, '').trim();
  const truncated = clean.length > maxChars;
  const tableData = ['.xlsx', '.csv', '.tsv'].includes(ext) ? extractRowsFromBuffer(base, buf, 200) : null;
  return {
    filename: base,
    size: buf.length,
    kind: ext.replace(/^\./, '') || 'text',
    savedPath,
    text: truncated ? `${clean.slice(0, maxChars)}\n… [đã rút gọn phần sau vì vượt ${maxChars} ký tự]` : clean,
    truncated,
    ...(tableData?.rows?.length ? { sheetName: tableData.sheetName, rows: tableData.rows } : {}),
  };
}
