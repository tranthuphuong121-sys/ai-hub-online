// Tạo tệp Word .docx thật ngay trên trình duyệt (không thư viện ngoài, không gửi dữ liệu đi đâu).
// Docx.build(blocks) → Uint8Array. blocks: [{ type: 'title'|'meta'|'heading'|'author'|'text'|'system', text }]
(function (root) {
  const enc = new TextEncoder();
  const xmlEsc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, ''); // ký tự điều khiển làm hỏng XML

  // ---------- ZIP (phương thức lưu, không nén) ----------
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (b) => { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  function zip(files) {
    const parts = []; const central = []; let offset = 0;
    for (const { name, data } of files) {
      const nm = enc.encode(name); const crc = crc32(data);
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, 0, true); h.setUint16(12, 0x21, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true);
      h.setUint32(22, data.length, true); h.setUint16(26, nm.length, true); h.setUint16(28, 0, true);
      parts.push(new Uint8Array(h.buffer), nm, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
      c.setUint16(10, 0, true); c.setUint16(12, 0, true); c.setUint16(14, 0x21, true); c.setUint32(16, crc, true);
      c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, nm.length, true);
      c.setUint32(42, offset, true);
      central.push(new Uint8Array(c.buffer), nm);
      offset += 30 + nm.length + data.length;
    }
    const cdSize = central.reduce((n, p) => n + p.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, cdSize, true); e.setUint32(16, offset, true);
    const all = [...parts, ...central, new Uint8Array(e.buffer)];
    const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
    let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
    return out;
  }

  // ---------- WordprocessingML ----------
  const FONT = '<w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial" w:eastAsia="Arial"/>';
  const MONO = '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>';
  function run(text, { b, i, sz, color, mono } = {}) {
    return `<w:r><w:rPr>${mono ? MONO : FONT}${b ? '<w:b/>' : ''}${i ? '<w:i/>' : ''}${color ? `<w:color w:val="${color}"/>` : ''}${sz ? `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` : ''}</w:rPr><w:t xml:space="preserve">${xmlEsc(text)}</w:t></w:r>`;
  }
  // **đậm** trong một dòng → run đậm
  const inline = (line, base = {}) => line.split(/(\*\*[^*]+\*\*)/g).filter(Boolean)
    .map((p) => (/^\*\*[^*]+\*\*$/.test(p) ? run(p.slice(2, -2), { ...base, b: true }) : run(p.replace(/`/g, ''), base))).join('');
  const para = (runs, { before = 0, after = 80, shade, indent, keepNext, border } = {}) =>
    `<w:p><w:pPr>${keepNext ? '<w:keepNext/>' : ''}${border ? `<w:pBdr><w:left w:val="single" w:sz="18" w:space="8" w:color="${border}"/></w:pBdr>` : ''}${shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${shade}"/>` : ''}<w:spacing w:before="${before}" w:after="${after}"/>${indent ? `<w:ind w:left="${indent}"/>` : ''}</w:pPr>${runs}</w:p>`;

  function textParas(text) {
    const out = []; let code = false;
    for (const raw of String(text ?? '').replace(/\r\n/g, '\n').split('\n')) {
      if (/^\s*```/.test(raw)) { code = !code; continue; }
      if (code) { out.push(para(run(raw || ' ', { mono: true, sz: 18 }), { after: 0, shade: 'F3F3F3', indent: 200 })); continue; }
      if (/^\s*\|?\s*:?-{3,}/.test(raw)) continue; // dòng kẻ bảng Markdown
      let line = raw; const h = /^\s{0,3}(#{1,6})\s+(.*)$/.exec(line);
      if (h) { out.push(para(inline(h[2], { b: true, sz: 24 }), { before: 80, after: 40, keepNext: true })); continue; }
      const bullet = /^\s*([-*+•]|\d+[.)])\s+(.*)$/.exec(line);
      if (bullet) { out.push(para(run(/^\d/.test(bullet[1]) ? `${bullet[1]} ` : '• ') + inline(bullet[2]), { after: 40, indent: 360 })); continue; }
      if (line.includes('|')) line = line.replace(/^\s*\|/, '').replace(/\|\s*$/, '').split('|').map((c) => c.trim()).join('   |   ');
      out.push(line.trim() ? para(inline(line), { after: 60 }) : para('', { after: 0 }));
    }
    return out.join('');
  }

  function documentXml(blocks) {
    const body = blocks.map((bk) => {
      switch (bk.type) {
        case 'title': return para(run(bk.text, { b: true, sz: 36, color: '3B2A1A' }), { after: 60 });
        case 'meta': return para(run(bk.text, { i: true, sz: 18, color: '777777' }), { after: 240 });
        case 'heading': return para(run(bk.text, { b: true, sz: 22, color: '8C5E3A' }), { before: 240, after: 80, keepNext: true });
        case 'author': return para(run(bk.text, { b: true, sz: 21, color: bk.me ? '3F6B34' : '1F3A5F' }) + (bk.note ? run(`   ${bk.note}`, { sz: 18, color: '888888' }) : ''), { before: 160, after: 40, keepNext: true, border: bk.me ? '5F8F4F' : 'C9B79A' });
        case 'system': return para(run(bk.text, { i: true, sz: 18, color: '888888' }), { after: 60 });
        default: return textParas(bk.text);
      }
    }).join('');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  }

  function build(blocks) {
    const files = [
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`],
      ['_rels/.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`],
      ['word/document.xml', documentXml(blocks)],
    ];
    return zip(files.map(([name, text]) => ({ name, data: enc.encode(text) })));
  }

  root.Docx = { build, documentXml, crc32 };
})(typeof window !== 'undefined' ? window : globalThis);
