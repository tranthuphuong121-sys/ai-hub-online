// Tìm kiếm Web thời gian thực (miễn phí qua DuckDuckGo HTML, không cần API key; tự rút gọn kết quả sạch UTF-8 cho AI).
export function needsWebSearch(text) {
  const t = String(text || '');
  return /\b(tìm web|tra cứu|tìm trên mạng|tỷ giá|giá vàng|mã số thuế|mst\b|thông tư|nghị định|luật thuế|luật lao động|web search|google tìm)\b/i.test(t);
}

function stripTags(html) {
  return String(html || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseDuckDuckGoHtml(html, limit = 6) {
  const out = [];
  const raw = String(html || '');
  const blocks = raw.split(/class="result\b/);
  for (let i = 1; i < blocks.length && out.length < limit; i++) {
    const b = blocks[i];
    const linkM = /class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i.exec(b);
    if (!linkM) continue;
    let url = stripTags(linkM[1]);
    const uddg = /[?&]uddg=([^&]+)/.exec(url);
    if (uddg) { try { url = decodeURIComponent(uddg[1]); } catch {} }
    const title = stripTags(linkM[2]);
    const snipM = /class="result__snippet"[^>]*>([\s\S]*?)<\/(?:a|div|span)>/i.exec(b);
    const snippet = snipM ? stripTags(snipM[1]) : '';
    if (title && /^https?:\/\//i.test(url)) out.push({ title, url, snippet });
  }
  return out;
}

export async function searchWeb(query, limit = 6) {
  const q = String(query || '').trim().slice(0, 260);
  if (!q) return [];
  const r = await fetch(`https://html.duckduckgo.com/html/?q=${encodeURIComponent(q)}&kl=vn-vi`, {
    headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    signal: AbortSignal.timeout(10000),
  });
  if (!r.ok) throw new Error(`Tìm kiếm Web HTTP ${r.status}`);
  const html = await r.text();
  return parseDuckDuckGoHtml(html, limit);
}

export async function webSearchContext(text) {
  if (!needsWebSearch(text)) return '';
  // Rút gọn câu truy vấn tìm kiếm sạch (bỏ link và các câu chỉ dẫn dài).
  const cleanQ = String(text || '')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^(?:hãy\s+)?(?:tìm web|tra cứu|tìm trên mạng|google tìm)\s*[:,-]?\s*/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 140);
  if (cleanQ.length < 4) return '';
  try {
    const items = await searchWeb(cleanQ, 6);
    if (!items.length) return '';
    const lines = items.map((it, idx) => `${idx + 1}. **${it.title}** (${it.url})\n   ${it.snippet}`);
    return `\n\n[Kết quả Tìm kiếm Web thời gian thực cho "${cleanQ}" lúc ${new Date().toLocaleTimeString('vi-VN')}]:\n${lines.join('\n')}\n(Hãy trích dẫn nguồn URL khi sử dụng thông tin trên.)`;
  } catch {
    return '';
  }
}
