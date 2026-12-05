// Văn phòng AI — Cozy Cartoon 2D (SVG + CSS animation).
// Nguyên tắc: vị trí, tư thế, đèn bàn, bong bóng hội thoại của nhân vật CHỈ lấy từ trạng thái công việc thật
// (/api/office). Hiệu ứng trang trí (cây, rèm, mây, mưa, ánh sáng theo giờ) có thể tắt toàn bộ.
window.Office = (() => {
  const NS = 'http://www.w3.org/2000/svg';
  const ORDER = ['director', 'meeting', 'coding', 'creative', 'research', 'testing', 'library', 'lounge'];
  const ROOM_LABEL = { director: 'Phòng giám đốc', meeting: 'Phòng họp', coding: 'Phòng lập trình', creative: 'Phòng sáng tạo', research: 'Phòng nghiên cứu', testing: 'Phòng kiểm thử', library: 'Thư viện tri thức', lounge: 'Phòng nghỉ' };
  const WALL = {
    director: ['#e3ecd3', '#cddcb9'], meeting: ['#f8e2cb', '#efcfae'], coding: ['#dde9f0', '#c6d9e5'], creative: ['#f1dfe9', '#e4c8d8'],
    research: ['#dcede3', '#c3e0cf'], testing: ['#f7eecd', '#ecdca5'], library: ['#eee0cf', '#dfc9ae'], lounge: ['#f8e4cd', '#efcda8'],
  };
  const DESK_ROOMS = ['director', 'coding', 'creative', 'research', 'testing', 'library'];
  const INK = '#6b4b33';
  const E = 64, ROOF = 78, GROUND = 92, RH = 236;
  let root, svg, opts = {}, layout = null, chars = new Map(), seen = new Set(), bubbles = [], data = null;
  let prefs = { effects: true, weather: 'sun', style: 'chibi' };
  let raf = 0, clockTimer = 0, firstSync = true;

  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hash = (s) => { let h = 0; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };

  // ---------------- nhân vật ----------------
  const FAMILY = (a) => (/claude|anthropic/.test(a.provider) ? 'claude' : /codex|openai/.test(a.provider) ? 'chatgpt' : /gemini/.test(a.provider) ? 'gemini' : /antigravity/i.test(a.id + a.name) ? 'antigravity' : 'generic');
  const LOOKS = {
    chatgpt: { skin: '#f4cfae', hair: '#3a2a24', top: '#3f9d8a', top2: '#2f7e6e', pants: '#4b4a63', acc: 'glasses', hairStyle: 'curly' },
    claude: { skin: '#f2c7a5', hair: '#a8552e', top: '#d9774b', top2: '#b95d36', pants: '#5b4636', acc: 'scarf', hairStyle: 'bun' },
    gemini: { skin: '#eac09d', hair: '#2f3b78', top: '#6a7fd8', top2: '#5065bd', pants: '#3b3f5c', acc: 'star', hairStyle: 'twins' },
    antigravity: { skin: '#dcab8a', hair: '#5b3a7a', top: '#8a5cc2', top2: '#6e45a3', pants: '#2f2b3d', acc: 'headphones', hairStyle: 'float' },
  };
  const GENERIC = [['#e07a5f', '#c4634a'], ['#81b29a', '#5f9479'], ['#f2cc8f', '#d9ad66'], ['#5e8bc0', '#476fa0'], ['#c06c84', '#a2526b']];
  function lookFor(a) {
    const fam = FAMILY(a);
    if (LOOKS[fam]) return { ...LOOKS[fam], api: a.kind === 'api' };
    const h = hash(a.id); const [top, top2] = GENERIC[h % GENERIC.length];
    return { skin: ['#f4cfae', '#e3b48f', '#c98f6a'][h % 3], hair: ['#2d2420', '#7a4b2a', '#c9a15a'][h % 3], top, top2, pants: '#4a4458', acc: ['glasses', 'scarf', 'none'][h % 3], hairStyle: ['curly', 'bun', 'float'][h % 3], api: a.kind === 'api' };
  }
  function hairSvg(L) {
    const back = { bun: `<circle cx="0" cy="-82" r="7" fill="${L.hair}"/>`, twins: `<circle cx="-12" cy="-78" r="6" fill="${L.hair}"/><circle cx="12" cy="-78" r="6" fill="${L.hair}"/>`, float: `<path d="M-15 -70 Q-20 -92 -6 -86 Q0 -98 7 -86 Q20 -92 15 -70 Z" fill="${L.hair}"/>`, curly: '' }[L.hairStyle] || '';
    const front = {
      curly: `<path d="M-14 -66 Q-16 -80 -6 -80 Q-2 -85 4 -80 Q14 -82 14 -68 Q10 -72 6 -70 Q2 -74 -2 -70 Q-8 -74 -14 -66Z" fill="${L.hair}"/>`,
      bun: `<path d="M-14 -64 Q-14 -80 0 -80 Q14 -80 14 -64 Q8 -73 -2 -72 Q-10 -71 -14 -64Z" fill="${L.hair}"/>`,
      twins: `<path d="M-14 -63 Q-15 -80 0 -80 Q15 -80 14 -63 Q6 -74 0 -69 Q-6 -74 -14 -63Z" fill="${L.hair}"/><path d="M5 -78 Q9 -74 8 -68" stroke="#9fc3ff" stroke-width="2.4" fill="none"/>`,
      float: `<path d="M-14 -64 Q-15 -79 0 -79 Q15 -79 14 -64 Q4 -71 -14 -64Z" fill="${L.hair}"/>`,
    }[L.hairStyle];
    return { back, front };
  }
  function accSvg(L) {
    switch (L.acc) {
      case 'glasses': return `<g class="acc" fill="none" stroke="#2d2420" stroke-width="1.4"><circle cx="-5.5" cy="-65" r="3.6"/><circle cx="5.5" cy="-65" r="3.6"/><path d="M-1.9 -65h3.8"/></g>`;
      case 'scarf': return `<path d="M-10 -51 Q0 -46 10 -51 L9 -46 Q0 -42 -9 -46Z" fill="#f1d39a" stroke="${INK}" stroke-width=".8"/><path d="M5 -47 l3 10 l-5 0z" fill="#f1d39a"/>`;
      case 'star': return `<path d="M-11 -78 l1.6 3.4 3.7 .4 -2.8 2.5 .8 3.6 -3.3 -1.9 -3.3 1.9 .8 -3.6 -2.8 -2.5 3.7 -.4z" fill="#f5c84b" stroke="#c99a2a" stroke-width=".6"/>`;
      case 'headphones': return `<path d="M-15 -66 Q-15 -86 0 -86 Q15 -86 15 -66" fill="none" stroke="#efe6ff" stroke-width="2.6"/><rect x="-18" y="-70" width="6" height="9" rx="3" fill="#efe6ff" stroke="${INK}" stroke-width=".8"/><rect x="12" y="-70" width="6" height="9" rx="3" fill="#efe6ff" stroke="${INK}" stroke-width=".8"/>`;
      default: return '';
    }
  }
  function charSvg(a, style = prefs.style) {
    const L = lookFor(a);
    const h = hairSvg(L);
    return `<ellipse class="shadow" cx="0" cy="1" rx="15" ry="3.5" fill="rgba(70,45,25,.22)"/>
    <g class="legs"><path class="leg l" d="M-6 -24 L-7 -2" stroke="${L.pants}" stroke-width="6.5" stroke-linecap="round"/><path class="leg r" d="M6 -24 L7 -2" stroke="${L.pants}" stroke-width="6.5" stroke-linecap="round"/>
      <ellipse cx="-8" cy="-1" rx="4.5" ry="2.4" fill="#4a3426"/><ellipse cx="8" cy="-1" rx="4.5" ry="2.4" fill="#4a3426"/></g>
    <g class="upper">
      <g class="arm l"><path d="M-12 -46 Q-17 -36 -15 -27" stroke="${L.top2}" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="-15" cy="-26" r="3.2" fill="${L.skin}"/></g>
      <g class="arm r"><path d="M12 -46 Q17 -36 15 -27" stroke="${L.top2}" stroke-width="6" fill="none" stroke-linecap="round"/><circle cx="15" cy="-26" r="3.2" fill="${L.skin}"/></g>
      <path class="torso" d="M-13 -48 Q-14 -24 -11 -22 L11 -22 Q14 -24 13 -48 Q0 -55 -13 -48Z" fill="${L.top}" stroke="${INK}" stroke-width="1.1"/>
      ${L.api ? `<rect x="-7" y="-41" width="14" height="7" rx="2" fill="#fff4df" stroke="${INK}" stroke-width=".6"/><text x="0" y="-35.6" font-size="5.2" text-anchor="middle" fill="${INK}" font-weight="700">API</text>` : ''}
      <g class="head">${h.back}
        <rect x="-3" y="-53" width="6" height="5" fill="${L.skin}"/>
        <circle cx="0" cy="-65" r="13.5" fill="${L.skin}" stroke="${INK}" stroke-width="1.1"/>
        <circle cx="-13" cy="-64" r="2.6" fill="${L.skin}" stroke="${INK}" stroke-width=".8"/><circle cx="13" cy="-64" r="2.6" fill="${L.skin}" stroke="${INK}" stroke-width=".8"/>
        ${h.front}
        <g class="eyes">${style === 'anime' ? [-5.8, 5.8].map((x) => `<g transform="translate(${x} -64)">
          <path d="M-4 -1 Q0 -5 4 -1 Q3 4 0 4 Q-3 3 -4 -1Z" fill="#fffaf6" stroke="#352435" stroke-width=".8"/>
          <ellipse cy="0" rx="2.3" ry="3.1" fill="${L.top2}"/><ellipse cy="1" rx="1" ry="2" fill="#271d2a"/>
          <circle cx="-.8" cy="-1.1" r=".85" fill="white"/></g>`).join('') :
          '<ellipse class="eye" cx="-5" cy="-64.5" rx="1.5" ry="1.9" fill="#2d2420"/><ellipse class="eye" cx="5" cy="-64.5" rx="1.5" ry="1.9" fill="#2d2420"/>'}</g>
        <g class="closed" stroke="#2d2420" stroke-width="1.3" fill="none"><path d="M-7 -64 q2 1.6 4 0"/><path d="M3 -64 q2 1.6 4 0"/></g>
        <circle cx="-8.5" cy="-60" r="2.3" fill="#f19c8a" opacity=".45"/><circle cx="8.5" cy="-60" r="2.3" fill="#f19c8a" opacity=".45"/>
        <path class="m m-happy" d="M-3.5 -59 q3.5 3 7 0" stroke="#7a3b2a" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <path class="m m-focus" d="M-2.5 -58.5 h5" stroke="#7a3b2a" stroke-width="1.3" stroke-linecap="round"/>
        <path class="m m-worried" d="M-3 -57.5 q3 -2.2 6 0" stroke="#7a3b2a" stroke-width="1.3" fill="none" stroke-linecap="round"/>
        <ellipse class="m m-sleepy" cx="0" cy="-58" rx="1.6" ry="1.2" fill="#7a3b2a"/>
        ${accSvg(L)}
      </g>
      <g class="prop book"><rect x="-11" y="-35" width="22" height="13" rx="1.5" fill="#c0643c" stroke="${INK}"/><path class="page" d="M0 -34 L10 -34 L10 -23 L0 -23Z" fill="#fff8ea" stroke="${INK}" stroke-width=".6"/><path d="M0 -34 L-10 -34 L-10 -23 L0 -23Z" fill="#fff8ea" stroke="${INK}" stroke-width=".6"/></g>
      <g class="prop glass"><circle cx="17" cy="-40" r="6" fill="rgba(200,230,255,.55)" stroke="${INK}" stroke-width="1.6"/><path d="M21 -35 l5 6" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/></g>
      <g class="prop ticket"><rect x="-21" y="-38" width="11" height="14" rx="1.5" fill="#fff8ea" stroke="${INK}" transform="rotate(-10 -15 -31)"/><path d="M-19 -33 h7 M-19 -30 h6" stroke="#c0643c" stroke-width=".9" transform="rotate(-10 -15 -31)"/></g>
      <g class="prop pointer"><path d="M14 -46 L30 -64" stroke="#8c5e3a" stroke-width="2" stroke-linecap="round"/></g>
      <g class="prop mug"><rect x="9" y="-33" width="8" height="9" rx="2" fill="#fff4df" stroke="${INK}"/><path class="steam" d="M12 -36 q-2 -3 0 -6 q2 -3 0 -6" stroke="#bba58f" fill="none" stroke-width="1"/></g>
    </g>
    <g class="prop zzz" fill="#7a6aa8" font-weight="800"><text x="14" y="-80" font-size="9">z</text><text x="20" y="-89" font-size="11">Z</text></g>
    <g class="tag"><rect x="-30" y="-104" width="60" height="13" rx="6.5" fill="rgba(255,250,241,.92)" stroke="${INK}" stroke-width=".7"/><text x="0" y="-94.5" text-anchor="middle" font-size="8.4" font-weight="800" fill="#3b2e25">${esc(shortName(a.name))}</text></g>`;
  }
  const shortName = (n) => String(n).replace(/\s*\(.*\)\s*/, '').slice(0, 14);

  // ---------------- tòa nhà ----------------
  function computeLayout(width, agentCount) {
    const cols = width < 680 ? 2 : 4;
    const rows = ORDER.length / cols;
    const seats = Math.max(2, Math.ceil(agentCount / 2));
    const RW = Math.max(300, 86 * seats + 70);
    const W = E + cols * RW + 16, H = ROOF + rows * RH + GROUND;
    const rooms = {};
    ORDER.forEach((k, i) => { const c = i % cols, r = Math.floor(i / cols); rooms[k] = { key: k, label: ROOM_LABEL[k], x: E + c * RW, y: ROOF + r * RH, w: RW, h: RH, floor: ROOF + r * RH + RH - 16, row: r }; });
    return { cols, rows, seats, RW, W, H, rooms, bottomFloor: ROOF + rows * RH - 16 };
  }
  const seatX = (room, i, n) => { const k = Math.max(layout.seats, n); return room.x + 46 + (room.w - 92) * (i + 0.5) / k; };

  function windowSvg(x, y, w, h, id) {
    return `<g class="win">
      <rect x="${x - 5}" y="${y - 5}" width="${w + 10}" height="${h + 10}" rx="4" fill="#9a6a44" stroke="${INK}" stroke-width="1.5"/>
      <svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" overflow="hidden"><rect width="${w}" height="${h}" fill="url(#skyg)"/>
        <circle class="sun" cx="${w * 0.72}" cy="${h * 0.32}" r="9" fill="#ffd36e"/><g class="moon"><circle cx="${w * 0.7}" cy="${h * 0.3}" r="8" fill="#fff4cf"/><circle cx="${w * 0.7 + 4}" cy="${h * 0.3 - 2}" r="7" fill="url(#skyg)"/></g>
        <g class="stars" fill="#fff8d8"><circle cx="${w * .2}" cy="${h * .2}" r="1"/><circle cx="${w * .45}" cy="${h * .12}" r=".8"/><circle cx="${w * .3}" cy="${h * .45}" r=".9"/></g>
        <g class="clouds"><g class="drift" style="animation-delay:-${(hash(id) % 30)}s"><path d="M-10 ${h * .55} q4 -10 14 -6 q6 -9 15 -2 q10 -2 10 8 z" fill="#fff" opacity=".9"/><path d="M${w * .5} ${h * .3} q3 -7 10 -4 q5 -6 11 -1 q7 -1 7 6 z" fill="#fff" opacity=".8"/></g></g>
        <path d="M0 ${h} L0 ${h * 0.78} Q${w * .25} ${h * .66} ${w * .5} ${h * .76} T${w} ${h * .72} L${w} ${h}Z" fill="#8fbf7a"/>
        <g class="rain" stroke="#a9c6e0" stroke-width="1.2" stroke-linecap="round">${Array.from({ length: 9 }, (_, i) => `<path class="drop" style="animation-delay:-${(i * 0.13).toFixed(2)}s" d="M${(i * w) / 9 + 4} -6 l-3 9"/>`).join('')}</g>
      </svg>
      <path d="M${x + w / 2} ${y} V${y + h} M${x} ${y + h / 2} H${x + w}" stroke="#9a6a44" stroke-width="3"/>
      <g class="curtain l"><path d="M${x - 8} ${y - 9} Q${x + 8} ${y + h * .4} ${x + 2} ${y + h + 10} L${x - 10} ${y + h + 10} Z" fill="#e8b8a0" stroke="${INK}" stroke-width="1"/></g>
      <g class="curtain r"><path d="M${x + w + 8} ${y - 9} Q${x + w - 8} ${y + h * .4} ${x + w - 2} ${y + h + 10} L${x + w + 10} ${y + h + 10} Z" fill="#e8b8a0" stroke="${INK}" stroke-width="1"/></g>
      <rect x="${x - 12}" y="${y - 12}" width="${w + 24}" height="5" rx="2.5" fill="#7a5236"/>
    </g>`;
  }
  function plant(x, y, s = 1, kind = 0) {
    const leaves = kind === 1
      ? `<path d="M0 -16 Q-12 -34 -3 -44 Q2 -30 0 -16Z M0 -16 Q12 -32 6 -46 Q-1 -32 0 -16Z M0 -16 Q-18 -22 -20 -32 Q-6 -28 0 -16Z" fill="#6f9e5c" stroke="#4a6e3b" stroke-width="1"/>`
      : `<ellipse cx="-7" cy="-26" rx="7" ry="12" fill="#6f9e5c" stroke="#4a6e3b" transform="rotate(-25 -7 -26)"/><ellipse cx="7" cy="-28" rx="7" ry="13" fill="#7fae69" stroke="#4a6e3b" transform="rotate(22 7 -28)"/><ellipse cx="0" cy="-34" rx="6" ry="13" fill="#86b872" stroke="#4a6e3b"/>`;
    return `<g transform="translate(${x} ${y}) scale(${s})"><g class="sway" style="animation-delay:-${(x % 7)}s">${leaves}</g><path d="M-9 -16 L9 -16 L7 0 L-7 0Z" fill="#c9764a" stroke="${INK}" stroke-width="1.2"/><rect x="-10" y="-18" width="20" height="4" rx="1.5" fill="#b0613a"/></g>`;
  }
  function lamp(x, y, key) {
    return `<g class="lamp" data-lamp="${key}" transform="translate(${x} ${y})"><ellipse class="glow" cx="6" cy="-12" rx="34" ry="26" fill="url(#lampglow)"/>
      <path d="M0 0 h10 M5 0 V-14 L12 -22" stroke="#5b4636" stroke-width="2" fill="none"/><path class="shade" d="M6 -27 L18 -27 L15 -19 L8 -19Z" fill="#e9c46a" stroke="${INK}" stroke-width="1"/></g>`;
  }
  function deskSvg(room, x, i) {
    const y = room.floor, key = `${room.key}-${i}`;
    const top = y - 44;
    if (room.key === 'library') return `<g><rect x="${x - 34}" y="${top}" width="68" height="7" rx="2" fill="#b07a4c" stroke="${INK}"/><path d="M${x - 28} ${top + 7} V${y} M${x + 28} ${top + 7} V${y}" stroke="#8c5e3a" stroke-width="4"/>${lamp(x + 18, top, key)}</g>`;
    const monitor = room.key === 'testing'
      ? `<g class="tmon" transform="translate(${x + 30} ${top})"><rect x="-13" y="-24" width="26" height="19" rx="2" fill="#3b4a55" stroke="${INK}"/><path class="tick" d="M-6 -15 l4 4 l8 -9" stroke="#8fe08a" stroke-width="2.4" fill="none"/><path class="cross" d="M-5 -19 l10 10 m0 -10 l-10 10" stroke="#ff8f80" stroke-width="2.4"/><rect x="-2" y="-5" width="4" height="5" fill="#5b4636"/></g>`
      : room.key === 'creative'
        ? `<g transform="translate(${x + 30} ${top})"><path d="M-12 0 L-6 -26 L14 -22 L10 0Z" fill="#fff8ea" stroke="${INK}"/><path d="M-4 -18 q6 -6 12 0 q-6 6 -12 0" fill="#e07a5f" opacity=".8"/><path d="M-3 -8 h10" stroke="#81b29a" stroke-width="3"/></g>`
        : room.key === 'research'
          ? `<g transform="translate(${x + 28} ${top})"><rect x="-10" y="-9" width="20" height="9" fill="#fff8ea" stroke="${INK}"/><rect x="-8" y="-15" width="18" height="6" fill="#f2e6cf" stroke="${INK}" transform="rotate(-6)"/></g>`
          : `<g transform="translate(${x + 30} ${top})"><rect x="-14" y="-24" width="28" height="20" rx="2.5" fill="#53657a" stroke="${INK}"/><rect class="screen" x="-11" y="-21" width="22" height="14" rx="1" fill="#bfe3e8"/><path class="code" d="M-8 -18 h9 M-8 -15 h13 M-8 -12 h6" stroke="#3f7f8f" stroke-width="1.3"/><rect x="-2" y="-4" width="4" height="4" fill="#5b4636"/></g>`;
    const wide = room.key === 'director' ? 42 : 36;
    return `<g>
      <rect x="${x - wide}" y="${top}" width="${wide * 2}" height="8" rx="2" fill="#c08a5a" stroke="${INK}" stroke-width="1.3"/>
      <rect x="${x - wide + 4}" y="${top + 8}" width="${wide * 2 - 8}" height="36" fill="#a97446" stroke="${INK}" stroke-width="1.3"/>
      ${room.key === 'director' ? `<path d="M${x - 20} ${top + 18} h40 M${x - 20} ${top + 30} h40" stroke="#8c5e3a" stroke-width="1.2"/>` : `<rect x="${x + 8}" y="${top + 14}" width="${wide - 16}" height="12" rx="2" fill="#b98353" stroke="${INK}"/>`}
      <rect class="kbd" x="${x - 12}" y="${top - 3}" width="22" height="4" rx="1.5" fill="#efe3cf" stroke="${INK}" stroke-width=".8"/>
      ${monitor}${lamp(x - wide + 6, top, key)}</g>`;
  }

  function roomBackground(r) {
    const [c1, c2] = WALL[r.key];
    const { x, y, w } = r; const f = r.floor;
    let deco = '';
    switch (r.key) {
      case 'director':
        deco = `<g><rect x="${x + 16}" y="${y + 40}" width="56" height="${f - y - 40}" fill="#9a6a44" stroke="${INK}" stroke-width="1.4"/>${[0, 1, 2, 3].map((i) => `<path d="M${x + 16} ${y + 76 + i * 34} h56" stroke="${INK}" stroke-width="1.4"/>` + [0, 1, 2, 3, 4].map((j) => `<rect x="${x + 20 + j * 10}" y="${y + 52 + i * 34}" width="7" height="24" fill="${['#c0643c', '#5f8f4f', '#4a7aa3', '#e9c46a', '#a85b8a'][(i + j) % 5]}" stroke="${INK}" stroke-width=".6"/>`).join('')).join('')}</g>
          <rect x="${x + 96}" y="${y + 44}" width="44" height="34" rx="2" fill="#fff8ea" stroke="#9a6a44" stroke-width="4"/><path d="M${x + 102} ${y + 70} l10 -12 l8 8 l6 -6 l8 10" stroke="#5f8f4f" stroke-width="2" fill="none"/>
          <ellipse cx="${x + w / 2}" cy="${f + 4}" rx="${w * .34}" ry="7" fill="#c98a6a" opacity=".5"/>`;
        break;
      case 'meeting':
        deco = `<rect x="${x + 22}" y="${y + 40}" width="${Math.min(150, w - 150)}" height="70" rx="3" fill="#fffdf6" stroke="#8c8c8c" stroke-width="3"/>
          <path d="M${x + 34} ${y + 96} l18 -20 l16 10 l22 -26 l20 14" stroke="#c0643c" stroke-width="2.2" fill="none"/><circle cx="${x + 140}" cy="${y + 62}" r="10" fill="none" stroke="#4a7aa3" stroke-width="2"/><path d="M${x + 140} ${y + 52} v10 h10" stroke="#4a7aa3" stroke-width="2" fill="none"/>`;
        break;
      case 'coding':
        deco = `<rect x="${x + 20}" y="${y + 40}" width="92" height="56" rx="3" fill="#d9b07c" stroke="${INK}" stroke-width="1.4"/>${[['#ffe08a', 0, 0], ['#a8e0c8', 1, 0], ['#ffb4a2', 2, 0], ['#bcd4ff', 0, 1], ['#ffe08a', 1, 1]].map(([c, i, j]) => `<rect x="${x + 28 + i * 28}" y="${y + 47 + j * 24}" width="20" height="18" fill="${c}" transform="rotate(${(i - 1) * 4} ${x + 38 + i * 28} ${y + 56 + j * 24})"/>`).join('')}
          <g transform="translate(${x + w / 2 - 20} ${y + 16})"><path d="M0 0 V18" stroke="#7a5236"/><g class="sway"><ellipse cx="-8" cy="26" rx="6" ry="11" fill="#6f9e5c" transform="rotate(30 -8 26)"/><ellipse cx="8" cy="26" rx="6" ry="11" fill="#86b872" transform="rotate(-30 8 26)"/><ellipse cx="0" cy="32" rx="5" ry="12" fill="#7fae69"/></g><path d="M-9 14 h18 l-3 10 h-12z" fill="#c9764a" stroke="${INK}"/></g>`;
        break;
      case 'creative':
        deco = `<g transform="translate(${x + 40} ${f})"><path d="M-22 0 L0 -96 L22 0 M0 -96 L0 0" stroke="#8c5e3a" stroke-width="3" fill="none"/><rect x="-24" y="-88" width="48" height="40" fill="#fff8ea" stroke="${INK}"/><circle cx="-8" cy="-70" r="8" fill="#e9c46a" opacity=".8"/><path d="M-20 -54 q12 -14 22 -4 q8 -10 18 -2 v4 h-40z" fill="#81b29a" opacity=".85"/></g>
          ${['#e07a5f', '#f2cc8f', '#81b29a', '#5e8bc0', '#c06c84'].map((c, i) => `<rect x="${x + 82 + i * 18}" y="${y + 46}" width="14" height="22" rx="2" fill="${c}" stroke="${INK}" stroke-width=".7"/>`).join('')}`;
        break;
      case 'research':
        deco = `<rect x="${x + 20}" y="${y + 40}" width="110" height="68" rx="3" fill="#d9b07c" stroke="${INK}" stroke-width="1.4"/><rect x="${x + 28}" y="${y + 47}" width="94" height="54" fill="#eef3e6"/>
          <path d="M${x + 34} ${y + 90} q20 -30 40 -10 t40 -24" stroke="#4a7aa3" stroke-width="1.6" fill="none"/><path d="M${x + 44} ${y + 58} L${x + 92} ${y + 84} L${x + 110} ${y + 56}" stroke="#c0643c" stroke-width="1.2" fill="none"/>
          ${[[44, 58], [92, 84], [110, 56]].map(([a, b]) => `<circle cx="${x + a}" cy="${y + b}" r="3" fill="#c0643c"/>`).join('')}
          <g transform="translate(${x + 150} ${y + 74})"><circle r="14" fill="#a9d1e8" stroke="${INK}"/><path d="M-8 -6 q6 4 2 10 q8 2 10 -6" fill="#8fbf7a"/><path d="M0 14 v10 M-8 24 h16" stroke="#8c5e3a" stroke-width="2.5"/></g>`;
        break;
      case 'testing':
        deco = `<rect x="${x + 20}" y="${y + 40}" width="84" height="74" rx="3" fill="#fff8ea" stroke="${INK}" stroke-width="1.4"/><rect x="${x + 50}" y="${y + 35}" width="24" height="9" rx="2" fill="#9a6a44"/>
          ${[0, 1, 2, 3].map((i) => `<rect x="${x + 30}" y="${y + 54 + i * 14}" width="8" height="8" rx="1.5" fill="none" stroke="${INK}"/><path d="M${x + 31} ${y + 58 + i * 14} l3 3 l5 -6" stroke="${i < 3 ? '#4f8a43' : 'transparent'}" stroke-width="1.8" fill="none"/><path d="M${x + 44} ${y + 58 + i * 14} h48" stroke="#bba58f" stroke-width="2"/>`).join('')}
          <g transform="translate(${x + 136} ${y + 60})"><rect x="-14" y="-16" width="28" height="34" rx="6" fill="rgba(210,235,250,.6)" stroke="${INK}"/><rect x="-10" y="-22" width="20" height="7" rx="2" fill="#c0643c"/><ellipse cx="0" cy="6" rx="5" ry="4" fill="#5f8f4f"/><circle cx="0" cy="1" r="2.5" fill="#4a6e3b"/></g>`;
        break;
      case 'library': {
        const shelf = (sx) => `<g><rect x="${sx}" y="${y + 30}" width="70" height="${f - y - 30}" fill="#8c5e3a" stroke="${INK}" stroke-width="1.4"/>${[0, 1, 2, 3, 4].map((i) => `<path d="M${sx} ${y + 62 + i * 30} h70" stroke="${INK}" stroke-width="1.6"/>` + [0, 1, 2, 3, 4, 5].map((j) => `<rect x="${sx + 4 + j * 11}" y="${y + 38 + i * 30 + (j % 3)}" width="9" height="${22 - (j % 3)}" fill="${['#c0643c', '#e9c46a', '#5f8f4f', '#4a7aa3', '#a85b8a', '#e07a5f'][(i * 2 + j) % 6]}" stroke="${INK}" stroke-width=".5"/>`).join('')).join('')}</g>`;
        deco = shelf(x + 14) + shelf(x + w - 84) + `<path d="M${x + 92} ${f} L${x + 110} ${y + 40} M${x + 110} ${f} L${x + 128} ${y + 40}" stroke="#b07a4c" stroke-width="3"/>${[0, 1, 2, 3, 4].map((i) => `<path d="M${x + 107 - i * 3.6 + 18 * (1 - i / 5) * 0} ${f - 26 - i * 30} h18" stroke="#b07a4c" stroke-width="3"/>`).join('')}`;
        break;
      }
      case 'lounge':
        deco = `<g transform="translate(${x + w / 2} ${f})"><rect x="-${w * .34}" y="-56" width="${w * .68}" height="34" rx="14" fill="#d88c6a" stroke="${INK}" stroke-width="1.4"/><rect x="-${w * .36}" y="-30" width="${w * .72}" height="26" rx="10" fill="#e8a07e" stroke="${INK}" stroke-width="1.4"/><rect x="-${w * .38}" y="-44" width="16" height="42" rx="8" fill="#c97b5a" stroke="${INK}"/><rect x="${w * .38 - 16}" y="-44" width="16" height="42" rx="8" fill="#c97b5a" stroke="${INK}"/><path d="M-${w * .3} -4 v4 M${w * .3} -4 v4" stroke="${INK}" stroke-width="3"/></g>
          <ellipse cx="${x + w / 2}" cy="${f + 4}" rx="${w * .4}" ry="7" fill="#e9c46a" opacity=".45"/>
          <g transform="translate(${x + 30} ${f})"><rect x="-14" y="-62" width="28" height="62" rx="3" fill="#7a5236" stroke="${INK}"/><rect x="-9" y="-54" width="18" height="14" rx="2" fill="#3b4a55"/><rect x="-6" y="-30" width="12" height="10" rx="2" fill="#fff4df" stroke="${INK}"/><path class="steam2" d="M-2 -34 q-3 -4 0 -8 q3 -4 0 -8 M3 -34 q-3 -4 0 -8" stroke="#bba58f" fill="none" stroke-width="1.2"/></g>
          <g class="cat" transform="translate(${x + w - 52} ${f - 2})"><ellipse cx="0" cy="-6" rx="13" ry="7" fill="#e8a35c" stroke="${INK}"/><circle cx="11" cy="-10" r="6" fill="#e8a35c" stroke="${INK}"/><path d="M8 -15 l1 -5 l3 4 M13 -15 l2 -5 l2 5" fill="#e8a35c" stroke="${INK}" stroke-width=".8"/><path d="M9 -10 q1.5 1 3 0" stroke="${INK}" fill="none" stroke-width=".8"/><path class="tail" d="M-12 -6 q-10 2 -6 -8" stroke="#e8a35c" stroke-width="4" fill="none" stroke-linecap="round"/></g>`;
        break;
    }
    const winX = r.key === 'library' ? x + w / 2 - 26 : x + w - 112;
    return `<g class="room" data-room="${r.key}">
      <rect class="wall" x="${x}" y="${y}" width="${w}" height="${RH}" fill="url(#wall-${r.key})"/>
      <rect x="${x}" y="${y}" width="${w}" height="${RH}" fill="url(#wash)" opacity=".5"/>
      <path d="M${x} ${f - 34} h${w}" stroke="rgba(110,80,50,.25)" stroke-width="1.5"/>
      <rect x="${x}" y="${f - 34}" width="${w}" height="34" fill="rgba(255,255,255,.18)"/>
      ${windowSvg(winX, y + 34, r.key === 'library' ? 52 : 76, 58, r.key)}
      ${deco}
      <rect x="${x}" y="${f}" width="${w}" height="16" fill="url(#planks)" stroke="${INK}" stroke-width="1"/>
      <g class="sign" transform="translate(${x + 10} ${y + 8})"><rect width="${r.label.length * 7.2 + 20}" height="22" rx="5" fill="#fff4df" stroke="#8c5e3a" stroke-width="2"/><text x="10" y="15.5" font-size="12" font-weight="800" fill="#5a3d26">${esc(r.label)}</text></g>
      <rect class="hit" x="${x}" y="${y}" width="${w}" height="${RH}" fill="transparent"/>
    </g>`;
  }
  function roomForeground(r) {
    let s = '';
    if (DESK_ROOMS.includes(r.key)) {
      for (let i = 0; i < layout.seats; i++) s += deskSvg(r, seatX(r, i, 0), i);
    } else if (r.key === 'meeting') {
      const t = r.floor - 40;
      s = `<rect x="${r.x + 40}" y="${t}" width="${r.w - 80}" height="9" rx="4" fill="#c08a5a" stroke="${INK}" stroke-width="1.3"/><path d="M${r.x + 56} ${t + 9} V${r.floor} M${r.x + r.w - 56} ${t + 9} V${r.floor}" stroke="#8c5e3a" stroke-width="5"/>
        ${Array.from({ length: layout.seats }, (_, i) => `<rect x="${seatX(r, i, 0) + 10}" y="${t - 8}" width="8" height="8" rx="2" fill="#fff4df" stroke="${INK}" stroke-width=".8"/>`).join('')}`;
    }
    if (r.key === 'lounge') s += plant(r.x + r.w - 20, r.floor, 1.1, 1);
    if (r.key === 'director' || r.key === 'research') s += plant(r.x + r.w - 18, r.floor, 0.9, 0);
    if (r.key === 'meeting') s += plant(r.x + 22, r.floor, 0.95, 1);
    return `<g class="fg" data-room="${r.key}">${s}</g>`;
  }

  function buildStatic() {
    const L = layout;
    const grid = Object.values(L.rooms);
    const right = E + L.cols * L.RW;
    const defs = `<defs>
      <linearGradient id="skyg" x1="0" y1="0" x2="0" y2="1"><stop id="sky1" offset="0" stop-color="#9fd0ea"/><stop id="sky2" offset="1" stop-color="#eaf5f4"/></linearGradient>
      <radialGradient id="lampglow"><stop offset="0" stop-color="#ffe7a0" stop-opacity=".85"/><stop offset="1" stop-color="#ffe7a0" stop-opacity="0"/></radialGradient>
      ${ORDER.map((k) => `<linearGradient id="wall-${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${WALL[k][0]}"/><stop offset="1" stop-color="${WALL[k][1]}"/></linearGradient>`).join('')}
      <pattern id="planks" width="60" height="16" patternUnits="userSpaceOnUse"><rect width="60" height="16" fill="#c99a6b"/><path d="M0 8 H60 M20 0 V8 M48 8 V16" stroke="#a97a4c" stroke-width="1.2"/></pattern>
      <pattern id="bricks" width="40" height="20" patternUnits="userSpaceOnUse"><rect width="40" height="20" fill="#d9b48c"/><path d="M0 10 H40 M20 0 V10 M0 10 V20 M40 10 V20" stroke="#c39b72" stroke-width="1.2"/></pattern>
      <filter id="wobble" x="-5%" y="-5%" width="110%" height="110%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="3"/><feDisplacementMap in="SourceGraphic" scale="2.6"/></filter>
      <filter id="paper"><feTurbulence type="fractalNoise" baseFrequency="0.8" numOctaves="3" seed="7"/><feColorMatrix values="0 0 0 0 .45  0 0 0 0 .33  0 0 0 0 .2  0 0 0 .55 0"/></filter>
      <radialGradient id="wash" cx=".3" cy=".25" r=".9"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset=".6" stop-color="#fff" stop-opacity="0"/><stop offset="1" stop-color="#7a5236" stop-opacity=".12"/></radialGradient>
    </defs>`;
    const sky = `<rect class="sky" x="0" y="0" width="${L.W}" height="${L.H}" fill="url(#skyg)"/>
      <circle class="sun" cx="${L.W - 70}" cy="40" r="22" fill="#ffd36e" opacity=".9"/><g class="moon"><circle cx="${L.W - 70}" cy="40" r="18" fill="#fff4cf"/><circle cx="${L.W - 62}" cy="34" r="16" fill="url(#skyg)"/></g>
      <g class="clouds big"><g class="drift slow"><path d="M40 52 q8 -20 28 -12 q12 -18 30 -4 q20 -4 20 16 z" fill="#fff" opacity=".85"/><path d="M${L.W * .55} 36 q6 -14 20 -8 q10 -12 22 -2 q14 -2 14 12 z" fill="#fff" opacity=".75"/></g></g>`;
    const roof = `<path class="roof-shape" d="M${E - 22} ${ROOF + 4} L${E + 30} 22 L${right - 30} 22 L${right + 22} ${ROOF + 4} Z" fill="#b8643f" stroke="${INK}" stroke-width="2"/>
      ${Array.from({ length: Math.floor((right - E) / 26) }, (_, i) => `<path d="M${E + 30 + i * 26} 22 L${E + 10 + i * 26 - 0} ${ROOF + 4}" stroke="rgba(90,40,20,.25)" stroke-width="2"/>`).join('')}
      <g transform="translate(${(E + right) / 2} 48)"><rect x="-86" y="-15" width="172" height="30" rx="8" fill="#fff4df" stroke="#8c5e3a" stroke-width="2.5"/><text y="6" text-anchor="middle" font-size="16" font-weight="900" fill="#5a3d26" letter-spacing="1">AI HUB · VĂN PHÒNG</text></g>
      ${plant(E + 52, ROOF + 2, .8, 1)}${plant(right - 46, ROOF + 2, .8, 0)}`;
    const shaft = `<rect x="6" y="${ROOF}" width="${E - 10}" height="${L.rows * RH}" fill="url(#bricks)" stroke="${INK}" stroke-width="1.5"/>
      <rect x="16" y="${ROOF + 6}" width="${E - 30}" height="${L.rows * RH - 12}" fill="#5b4636" opacity=".85"/>
      <path d="M${E / 2 - 2} ${ROOF + 6} V${ROOF + L.rows * RH - 6}" stroke="#a7744c" stroke-width="2" stroke-dasharray="3 5"/>
      <g id="lift"><rect x="18" y="0" width="${E - 34}" height="${RH - 40}" rx="4" fill="#e9c46a" stroke="${INK}" stroke-width="1.5"/><rect x="22" y="6" width="${E - 42}" height="${RH - 70}" rx="3" fill="#fff4df" opacity=".7"/></g>
      <text x="${E / 2 - 2}" y="${ROOF - 6}" font-size="9" text-anchor="middle" fill="#5a3d26" font-weight="800">THANG</text>`;
    const groundY = ROOF + L.rows * RH;
    const ground = `<rect x="0" y="${groundY}" width="${L.W}" height="${GROUND}" fill="#9cc77f"/><path d="M0 ${groundY} q${L.W / 6} -6 ${L.W / 3} 0 t${L.W / 3} 0 t${L.W / 3} 0" fill="#8bbd6d"/>
      <path d="M${right - 40} ${groundY} L${right - 60} ${L.H} L${right + 20} ${L.H} L${right + 6} ${groundY}Z" fill="#e3cfa8"/>
      ${plant(E + 30, groundY + 30, 1, 0)}${plant(E + 150, groundY + 34, .9, 1)}
      <g class="bush"><ellipse cx="${E + 92}" cy="${groundY + 22}" rx="26" ry="14" fill="#6f9e5c" stroke="#4a6e3b"/><ellipse cx="${right - 120}" cy="${groundY + 24}" rx="30" ry="15" fill="#7fae69" stroke="#4a6e3b"/></g>
      <g id="absent" transform="translate(${E + 210} ${groundY + 10})"></g>`;
    const rain = `<g class="rainfall">${Array.from({ length: 70 }, (_, i) => `<path class="drop" style="animation-delay:-${((i * 37) % 100) / 100}s;animation-duration:${(0.7 + (i % 5) * 0.08).toFixed(2)}s" d="M${(i * 97) % L.W} -20 l-6 16" stroke="#a9c6e0" stroke-width="1.4" stroke-linecap="round" opacity=".7"/>`).join('')}</g>`;
    svg.innerHTML = `${defs}<g class="bg">${sky}</g>
      <g class="building wob">${roof}${shaft}${grid.map(roomBackground).join('')}<rect x="${E}" y="${ROOF}" width="${L.cols * L.RW}" height="${L.rows * RH}" fill="none" stroke="${INK}" stroke-width="2.5"/>${ground}</g>
      <g id="chars"></g>
      <g class="fgwrap wob">${grid.map(roomForeground).join('')}</g>
      <rect id="tint" x="0" y="0" width="${L.W}" height="${L.H}" fill="transparent" pointer-events="none" style="mix-blend-mode:multiply"/>
      ${rain}
      <rect class="paper" x="0" y="0" width="${L.W}" height="${L.H}" filter="url(#paper)" opacity=".10" pointer-events="none"/>
      <g id="bubbles"></g>`;
    svg.setAttribute('viewBox', `0 0 ${L.W} ${L.H}`);
    svg.querySelectorAll('.room .hit').forEach((h) => h.addEventListener('click', () => opts.onRoom?.(h.parentNode.dataset.room)));
    chars.forEach((c) => c.el.remove());
    chars.clear();
    applyPrefs();
    applyClock();
  }

  // ---------------- môi trường ----------------
  const PHASES = {
    morning: { sky: ['#bfe3f0', '#fff1d6'], tint: 'rgba(255,236,200,.18)', label: 'Buổi sáng' },
    afternoon: { sky: ['#9fd0ea', '#eaf5f4'], tint: 'transparent', label: 'Buổi chiều' },
    evening: { sky: ['#f4b27e', '#8d84b8'], tint: 'rgba(255,170,110,.08)', label: 'Buổi tối' },
    // Ban đêm: trời tối nhưng trong nhà vẫn đủ sáng để đọc rõ (chỉ phủ màu rất nhẹ).
    night: { sky: ['#3a4478', '#6a6fa3'], tint: 'rgba(90,100,170,.10)', label: 'Ban đêm' },
  };
  function phaseNow() { if (prefs.light === 'day') return 'afternoon'; const h = new Date().getHours(); return h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 17 ? 'afternoon' : h >= 17 && h < 21 ? 'evening' : 'night'; }
  function applyClock() {
    if (!svg) return;
    const p = phaseNow(), P = PHASES[p];
    svg.querySelector('#sky1')?.setAttribute('stop-color', P.sky[0]);
    svg.querySelector('#sky2')?.setAttribute('stop-color', P.sky[1]);
    svg.querySelector('#tint')?.setAttribute('fill', P.tint);
    svg.classList.remove('t-morning', 't-afternoon', 't-evening', 't-night');
    svg.classList.add(`t-${p}`);
  }
  function applyPrefs() {
    if (!svg) return;
    svg.classList.toggle('still', !prefs.effects);
    svg.classList.remove('w-sun', 'w-cloud', 'w-rain');
    svg.classList.add(`w-${prefs.weather}`);
    svg.dataset.art = prefs.style;
    root.dataset.art = prefs.style;
    applyClock();
  }

  function bindMapTargets() {
    for (const target of svg.querySelectorAll('[data-map-room], [data-map-agent]')) {
      const open = () => target.dataset.mapAgent
        ? opts.onAgent?.(target.dataset.mapAgent) : opts.onRoom?.(target.dataset.mapRoom);
      target.onclick = open;
      target.onkeydown = (event) => {
        if (event.key !== 'Enter' && event.key !== ' ') return;
        event.preventDefault();
        open();
      };
    }
  }

  let mapSignature = '';
  const MAP_NAMES = ['Điều hành', 'Họp nhóm', 'Lập trình', 'Sáng tạo', 'Nghiên cứu', 'Kiểm thử', 'Thư viện', 'Phòng nghỉ'];
  const ROOM_MATERIALS = ['#ebd3af', '#d8c5e6', '#c3ddd3', '#f0caad', '#c9d9e8', '#e7d9a9', '#dbbfa2', '#c6d9b4'];
  function isoBlock(project, x, y, w, d, z, h, palette, className = '') {
    const a = project(x, y, z + h), b = project(x + w, y, z + h);
    const c = project(x + w, y + d, z + h), e = project(x, y + d, z + h);
    const lower = ([px, py]) => [px, py + h];
    const face = (points, fill) => `<polygon points="${points.map((p) => p.join(',')).join(' ')}" fill="${fill}" stroke="#2d4643" stroke-opacity=".52" stroke-width="1.1"/>`;
    return `<g class="${className}">${h ? face([e, c, lower(c), lower(e)], palette[1]) + face([b, c, lower(c), lower(b)], palette[2]) : ''}${face([a, b, c, e], palette[0])}</g>`;
  }

  function isoFurniture(p, room, active) {
    const wood = ['#dcaa79', '#a97258', '#885b4e'];
    const metal = ['#576970', '#394a52', '#2e3e48'];
    const leaf = ['#90b776', '#5f925e', '#46785b'];
    const seat = ['#aac8bf', '#728f88', '#56756e'];
    const block = (x, y, w, d, z, h, palette) => isoBlock(p, x, y, w, d, z, h, palette);
    const plant = block(119, 20, 14, 14, 0, 12, wood) + block(117, 18, 18, 18, 11, 17, leaf);
    if (room === 'library' || room === 'research') {
      return block(22, 21, 76, 17, 0, 44, wood)
        + block(27, 19, 65, 19, 20, 5, metal) + block(27, 19, 65, 19, 33, 5, leaf) + plant;
    }
    if (room === 'lounge') {
      return block(27, 23, 72, 25, 0, 15, seat) + block(27, 23, 72, 8, 15, 15, seat)
        + block(63, 54, 30, 21, 0, 11, wood) + plant;
    }
    if (room === 'meeting' || room === 'director') {
      return block(35, 32, 68, 33, 0, 24, wood) + block(45, 72, 20, 15, 0, 15, seat)
        + block(73, 72, 20, 15, 0, 15, seat) + plant;
    }
    const screen = active ? ['#fde7a6', '#edb863', '#ce9349'] : ['#8aa3a8', '#556c76', '#435764'];
    return block(24, 25, 78, 29, 0, 24, wood) + block(33, 31, 23, 7, 24, 19, screen)
      + block(70, 31, 23, 7, 24, 19, screen) + block(55, 62, 23, 18, 0, 15, seat) + plant;
  }

  function drawIsometric(snapshot) {
    const mobile = (root.parentElement?.clientWidth || root.clientWidth || 1000) < 630;
    const cols = mobile ? 2 : 4;
    const agents = snapshot?.agents || [];
    const pending = (snapshot?.pending?.approvals || 0) + (snapshot?.pending?.handoffs || 0);
    const signature = JSON.stringify(['iso', cols, pending, agents.map(({ id, name, room, state, pose, label }) => [id, name, room, state, pose, label])]);
    if (signature === mapSignature) return;
    mapSignature = signature;
    const rows = ORDER.length / cols;
    const tile = 148, step = 156, depth = rows * step, span = cols * step;
    const width = Math.ceil((span + depth) * .866) + 78;
    const height = 156 + (span + depth) / 2;
    const project = (u, v, z = 0) => [39 + (depth + u - v) * .866, 96 + (u + v) / 2 - z];
    const rooms = ORDER.map((room, i) => ({ room, i, u: i % cols * step, v: Math.floor(i / cols) * step }))
      .sort((a, b) => a.u + a.v - b.u - b.v);
    const active = agents.filter((a) => a.state === 'working').length;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = `<defs><linearGradient id="map-backdrop" x2="0%" y2="100%"><stop stop-color="#dbeae0"/><stop offset="1" stop-color="#a7c8b1"/></linearGradient></defs>
      <rect width="${width}" height="${height}" fill="url(#map-backdrop)"/>
      <ellipse cx="${width / 2}" cy="${height * .65}" rx="${width * .41}" ry="${height * .27}" fill="#476855" opacity=".12"/>
      <g transform="translate(22 20)" font-size="${mobile ? 21 : 16}" font-weight="800">
        <rect width="${mobile ? 205 : 163}" height="39" rx="18" fill="#28483e"/><text x="18" y="26" fill="#fff">${active} AI đang làm</text>
        <g transform="translate(${mobile ? 218 : 175} 0)"><rect width="${mobile ? 215 : 171}" height="39" rx="18" fill="#faf5df"/>
          <text x="17" y="26" fill="#594836">${pending} việc chờ bạn</text></g>
      </g>
      ${isoBlock(project, 0, 0, span, depth, -20, 19, ['#e6dcc8', '#6c8273', '#536d60'])}
      ${rooms.map(({ room, i, u, v }) => {
        const team = agents.filter((a) => a.room === room);
        const at = (a, b, h) => project(u + a, v + b, h);
        const [lx, ly] = at(113, 128);
        const color = ROOM_MATERIALS[i];
        const size = mobile ? 21 : 17;
        const tag = Math.max(96, MAP_NAMES[i].length * size * .61 + 24);
        return `<g>
          <g class="iso-target" tabindex="0" role="button" data-map-room="${room}" aria-label="${esc(ROOM_LABEL[room])}">
            ${isoBlock(at, 0, 0, tile, tile, 0, 0, [color], 'iso-room-hit')}
            ${isoBlock(at, 0, 0, tile, 6, 0, 24, ['#fff7e6', '#f1e9d7', '#c7beaf'])}
            ${isoBlock(at, 0, 6, 6, tile - 6, 0, 24, ['#fff7e6', '#f1e9d7', '#c7beaf'])}
            ${isoFurniture(at, room, team.some((a) => a.state === 'working'))}
            <rect x="${lx - tag / 2}" y="${ly - 14}" width="${tag}" height="29" rx="11" fill="#fff9ed" stroke="#a4967c"/>
            <text x="${lx}" y="${ly + 6}" text-anchor="middle" font-size="${size}" font-weight="800" fill="#2e453c">${MAP_NAMES[i]}</text>
          </g>
          ${team.slice(0, 6).map((a, j) => {
            const [ax, ay] = at(39 + j % 3 * 32, 75 + Math.floor(j / 3) * 24);
            return `<g class="iso-target char pose-${esc(a.pose || 'standing')} st-${esc(a.state)}" role="button" tabindex="0"
            data-map-agent="${esc(a.id)}" aria-label="${esc(a.name + ' · ' + (a.label || ''))}"
            transform="translate(${ax} ${ay}) scale(.56)">
            <rect class="iso-agent-hit" x="-24" y="-106" width="48" height="111" rx="12" fill="transparent"/>
            ${charSvg(a, 'chibi')}<circle cx="18" cy="-79" r="6" stroke="#fff" stroke-width="1.5"
              fill="${a.state === 'working' ? '#267649' : a.state === 'waiting_user' ? '#b16a18' : '#68819b'}"/>
          </g>`;
          }).join('')}
          ${team.length > 6 ? `<text x="${lx}" y="${ly + 29}" fill="#345141" font-size="${size - 2}" text-anchor="middle">+${team.length - 6} AI</text>` : ''}
        </g>`;
      }).join('')}
      <g class="clouds" aria-hidden="true" pointer-events="none"><path d="M${width - 96} 34q8-15 23-8 14-15 26 1 17-2 21 7z" fill="#b8cde6"/></g>
      <g class="rainfall" aria-hidden="true" pointer-events="none">${Array.from({ length: 18 }, (_, i) =>
        `<path class="drop" d="M${(i * 71) % width} ${(i * 93) % height}l-4 11" stroke="#5981b3" opacity=".32"/>`).join('')}</g>
      <rect id="iso-tint" width="${width}" height="${height}" fill="transparent" pointer-events="none"/>`;
    bindMapTargets();
  }

  let animeRoom = null;
  function drawAnime(snapshot) {
    const narrow = (root.parentElement?.clientWidth || root.clientWidth || 1000) < 630;
    const agents = snapshot?.agents || [];
    const room = animeRoom || agents.find((a) => a.state === 'working' && a.room)?.room || 'meeting';
    const team = agents.filter((a) => a.room === room);
    const width = narrow ? 600 : 960;
    const columns = narrow ? 4 : 8;
    const height = narrow ? 440 : 430;
    const signature = JSON.stringify(['anime', width, room, agents.map(({ id, room, state, pose, label }) => [id, room, state, pose, label])]);
    if (signature === mapSignature) return;
    mapSignature = signature;
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.innerHTML = `<defs>
      <linearGradient id="anime-window" x2="0%" y2="100%"><stop id="sky1" stop-color="#aec4ef"/><stop id="sky2" offset="1" stop-color="#ffdfbf"/></linearGradient>
      <linearGradient id="anime-floor" x2="0%" y2="100%"><stop stop-color="#d4b6b2"/><stop offset="1" stop-color="#f1ccad"/></linearGradient>
    </defs>
    <rect width="${width}" height="${height}" fill="#22243e"/>
    <g transform="translate(12 58)">
      <rect width="${width - 24}" height="284" rx="7" fill="#e5dcec"/>
      <path d="M0 193H${width - 24}v91H0Z" fill="url(#anime-floor)"/>
      <rect x="${width * .25}" y="17" width="${width * .52}" height="150" fill="url(#anime-window)" stroke="#494360" stroke-width="7"/>
      <path d="M${width * .26} 159v-28h36v-27h35v14h39v-43h32v52h44v-27h38v59Z" fill="#5e678d" opacity=".57"/>
      <path d="M${width * .41} 18v147m${width * .17} -147v147M${width * .25} 95h${width * .52}" stroke="#554b68" stroke-width="4"/>
      <path d="M${width * .56} 165  ${width * .77} 165  ${width * .91} 281  ${width * .62} 281Z" fill="#ffe6bb" opacity=".37"/>
      <rect x="24" y="32" width="106" height="9" rx="3" fill="#6b5875"/>
      ${[0, 1, 2, 3, 4].map((i) => `<rect x="${29 + i * 19}" y="${12 + i % 2 * 4}" width="14" height="${20 - i % 2 * 4}" rx="2" fill="${ROOM_MATERIALS[i]}"/>`).join('')}
      <path d="M15 194H${width - 39}" stroke="#7c6477" stroke-width="3"/>
      ${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${width * .5 + (i - 2.5) * 68} 194 ${width * .5 + (i - 2.5) * 183} 284" stroke="#a88896" stroke-opacity=".42"/>`).join('')}
      <g transform="translate(${width - 120} 174)"><path d="M-12 3Q-4-35 14-43Q10-20 0 3m-5-2Q-26-30-30-19Q-28-4-8 6" fill="#6d9d91"/>
        <path d="M-18 0H12L8 26H-12Z" fill="#ae6879" stroke="#65495f" stroke-width="2"/></g>
      ${team.slice(0, 6).map((a, index) => {
        const x = 71 + index * (width - 160) / Math.max(1, Math.min(team.length, 6));
        return `<g class="iso-target char" tabindex="0" role="button" data-map-agent="${esc(a.id)}" aria-label="${esc(a.name + ' · ' + a.label)}" transform="translate(${x} 258) scale(1.57)">
          <rect class="iso-agent-hit" x="-28" y="-108" width="56" height="112" rx="9" fill="transparent"/>
          ${charSvg(a, 'anime')}<circle cx="18" cy="-80" r="5" fill="${a.state === 'working' ? '#318366' : '#80708c'}" stroke="#fff"/>
        </g>`;
      }).join('')}
      ${!team.length ? '<text x="25" y="258" fill="#62465e" font-size="20" font-weight="700">Phòng trống</text>' : ''}
      ${team.length > 6 ? `<text x="${width - 135}" y="258" font-size="17" fill="#62465e">+${team.length - 6} AI</text>` : ''}
    </g>
    <rect x="12" y="12" width="${width - 24}" height="39" rx="7" fill="#303450"/>
    <text x="27" y="39" fill="#fff1ed" font-size="22" font-weight="800">${esc(ROOM_LABEL[room])}</text>
    ${ORDER.map((key, index) => {
      const cell = (width - 24) / columns;
      const pos = 12 + cell * (index % columns);
      const row = 354 + Math.floor(index / columns) * 36;
      return `<g class="iso-target" role="button" tabindex="0" data-anime-room="${key}" aria-label="${esc(ROOM_LABEL[key])}" aria-pressed="${key === room}">
        <rect class="iso-room-hit" x="${pos}" y="${row}" width="${cell - 4}" height="32" rx="6" fill="${key === room ? '#eac2d3' : '#454562'}"/>
        <text x="${pos + (cell - 4) / 2}" y="${row + 22}" text-anchor="middle" font-size="${narrow ? 16 : 14}" font-weight="750" fill="${key === room ? '#39253b' : '#fbecf2'}">${MAP_NAMES[index]}</text></g>`;
    }).join('')}`;
    bindMapTargets();
    for (const tab of svg.querySelectorAll('[data-anime-room]')) {
      tab.onclick = () => {
        animeRoom = tab.dataset.animeRoom;
        drawAnime(data);
        applyPrefs();
        svg.querySelector(`[data-anime-room="${animeRoom}"]`)?.focus();
        opts.onRoom?.(animeRoom);
      };
      tab.onkeydown = (event) => {
        if (!['Enter', ' '].includes(event.key)) return;
        event.preventDefault();
        tab.onclick();
      };
    }
  }

  // ---------------- đồng bộ nhân vật theo trạng thái thật ----------------
  function targetsFor(agents) {
    const byRoom = {};
    for (const a of agents) if (a.room) (byRoom[a.room] ||= []).push(a);
    const out = {};
    for (const [room, list] of Object.entries(byRoom)) {
      const R = layout.rooms[room];
      const seated = list.filter((a) => a.pose !== 'waiting').sort((x, y) => x.id.localeCompare(y.id));
      seated.forEach((a, i) => { out[a.id] = { x: seatX(R, i, seated.length), y: R.floor, room, seat: i }; });
      list.filter((a) => a.pose === 'waiting').forEach((a, i) => { out[a.id] = { x: R.x + R.w - 30 - i * 30, y: R.floor, room, seat: -1 }; });
    }
    return out;
  }

  function setPose(c, a) {
    const el = c.el;
    el.setAttribute('class', `char pose-${a.pose || 'standing'} st-${a.state}${c.path.length ? ' walking' : ''}`);
  }

  function ensureChar(a) {
    let c = chars.get(a.id);
    if (c) return c;
    const el = document.createElementNS(NS, 'g');
    el.innerHTML = `<g class="flip"><g class="bob">${charSvg(a)}</g></g>`;
    el.dataset.id = a.id;
    el.style.cursor = 'pointer';
    el.addEventListener('click', (e) => { e.stopPropagation(); opts.onAgent?.(a.id); });
    svg.querySelector('#chars').appendChild(el);
    // Xuất hiện ở cửa ra vào (tầng trệt, bên phải) rồi đi vào.
    const startX = E + layout.cols * layout.RW + 26;
    c = { el, x: startX, y: layout.bottomFloor, path: [], face: -1, a };
    chars.set(a.id, c);
    return c;
  }

  function planPath(c, t) {
    const pts = [];
    if (Math.abs(c.y - t.y) < 1) pts.push({ x: t.x, y: t.y });
    else { const lx = E / 2 - 2; pts.push({ x: lx, y: c.y }, { x: lx, y: t.y, lift: true }, { x: t.x, y: t.y }); }
    return pts;
  }

  function sync(snapshot) {
    data = snapshot;
    const agents = snapshot.agents;
    const present = agents.filter((a) => a.room);
    const T = targetsFor(present);
    const effects = prefs.effects;
    for (const a of present) {
      const c = ensureChar(a);
      c.a = a;
      const t = T[a.id];
      if (!c.target || c.target.x !== t.x || c.target.y !== t.y) {
        c.target = t;
        if (!effects || firstSync) { c.x = t.x; c.y = t.y; c.path = []; }
        else c.path = planPath(c, t);
      }
      setPose(c, a);
      place(c);
    }
    for (const [id, c] of chars) if (!present.find((a) => a.id === id)) { c.el.remove(); chars.delete(id); }
    // Đèn bàn: bật khi người ngồi ở ghế đó đang làm việc thật.
    svg.querySelectorAll('.lamp').forEach((l) => l.classList.remove('on'));
    for (const a of present) {
      const t = T[a.id];
      if (a.state === 'working' && t.seat >= 0) svg.querySelector(`[data-lamp="${t.room}-${t.seat}"]`)?.classList.add('on');
    }
    // Màn hình phòng kiểm thử phản ánh kết quả kiểm thử gần nhất (thật).
    const lastTest = snapshot.quality?.tests?.[0];
    svg.classList.toggle('test-pass', !!lastTest && !!lastTest.passed);
    svg.classList.toggle('test-fail', !!lastTest && !lastTest.passed);
    window.Ambience?.setTyping(present.some((a) => a.pose === 'typing' && a.state === 'working'));
    drawAbsent(agents.filter((a) => !a.room));
    // Bong bóng hội thoại từ tin nhắn thật mới xuất hiện.
    for (const m of [...snapshot.messages].reverse()) {
      if (seen.has(m.id)) continue;
      seen.add(m.id);
      if (firstSync) continue;
      if (chars.has(m.from)) showBubble(m);
    }
    firstSync = false;
    if (!raf) raf = requestAnimationFrame(loop);
  }

  function drawAbsent(list) {
    const g = svg.querySelector('#absent');
    if (!g) return;
    if (!list.length) { g.innerHTML = ''; return; }
    const w = Math.min(420, 150 + list.length * 64);
    g.innerHTML = `<rect x="0" y="0" width="${w}" height="64" rx="6" fill="#d9b07c" stroke="${INK}" stroke-width="1.5"/><rect x="6" y="6" width="${w - 12}" height="52" rx="4" fill="#efe0c2"/>
      <text x="14" y="24" font-size="11" font-weight="900" fill="#5a3d26">VẮNG MẶT</text><text x="14" y="40" font-size="9" fill="#7a5a40">chưa kết nối /</text><text x="14" y="51" font-size="9" fill="#7a5a40">không tham gia</text>
      ${list.map((a, i) => { const L = lookFor(a); return `<g class="absent-item" data-id="${a.id}" transform="translate(${118 + i * 64} 34)" style="cursor:pointer"><circle r="13" fill="${L.skin}" stroke="${INK}" opacity=".55"/><path d="M-13 0 Q-13 -14 0 -14 Q13 -14 13 0 Q6 -8 0 -7 Q-6 -8 -13 0Z" fill="${L.hair}" opacity=".55"/><text y="24" font-size="8" text-anchor="middle" fill="#5a3d26" font-weight="700">${esc(shortName(a.name)).slice(0, 10)}</text></g>`; }).join('')}`;
    g.querySelectorAll('.absent-item').forEach((n) => n.addEventListener('click', () => opts.onAgent?.(n.dataset.id)));
    g.style.display = list.length ? '' : 'none';
  }

  function place(c) {
    c.el.setAttribute('transform', `translate(${c.x.toFixed(1)} ${c.y.toFixed(1)})`);
    c.el.querySelector('.flip').setAttribute('transform', c.face > 0 ? 'scale(-1 1)' : '');
  }

  let last = 0;
  function loop(ts) {
    const dt = Math.min(0.05, (ts - (last || ts)) / 1000); last = ts;
    let moving = false;
    for (const c of chars.values()) {
      if (!c.path.length) continue;
      moving = true;
      const p = c.path[0];
      const sp = p.lift ? 170 : 110;
      const dx = p.x - c.x, dy = p.y - c.y, d = Math.hypot(dx, dy);
      if (Math.abs(dx) > 0.5) c.face = dx > 0 ? 1 : -1;
      if (d <= sp * dt) { c.x = p.x; c.y = p.y; c.path.shift(); } else { c.x += (dx / d) * sp * dt; c.y += (dy / d) * sp * dt; }
      if (p.lift) { const lift = svg.querySelector('#lift'); lift?.setAttribute('transform', `translate(0 ${c.y - (RH - 40) + 2})`); }
      if (!c.path.length) c.face = -1;
      setPose(c, c.a);
      place(c);
    }
    const now = Date.now();
    bubbles = bubbles.filter((b) => { if (now > b.until) { b.el.remove(); return false; } return true; });
    for (const b of bubbles) { const c = chars.get(b.from); if (c) b.el.setAttribute('transform', `translate(${c.x} ${c.y - 112})`); }
    raf = moving || bubbles.length ? requestAnimationFrame(loop) : 0;
  }

  const TYPE_LABEL = { assign: 'Giao việc', report: 'Báo cáo', fix_request: 'Yêu cầu sửa', accept: 'Nghiệm thu', critique: 'Phản biện', ruling: 'Phân xử', plan: 'Kế hoạch', analysis: 'Phân tích', final_review: 'Nghiệm thu cuối', reply_help: 'Hỗ trợ', chat: 'Trò chuyện', council: 'Hội đồng', escalate: 'Cần hỗ trợ' };
  function wrap(text, n = 30, max = 3) {
    const words = String(text).replace(/\s+/g, ' ').trim().split(' ');
    const lines = []; let cur = '';
    for (const w of words) { if ((cur + ' ' + w).trim().length > n) { lines.push(cur.trim()); cur = w; if (lines.length === max) break; } else cur += ' ' + w; }
    if (lines.length < max && cur.trim()) lines.push(cur.trim());
    if (lines.length === max && words.join(' ').length > lines.join(' ').length + 2) lines[max - 1] = lines[max - 1].replace(/.{0,2}$/, '…');
    return lines;
  }
  function showBubble(m) {
    bubbles.filter((b) => b.from === m.from).forEach((b) => { b.el.remove(); b.until = 0; });
    const to = m.to && m.to !== 'all' && data ? data.agents.find((a) => a.id === m.to)?.name : (m.to === 'user' ? 'bạn' : m.to === 'all' ? 'cả đội' : null);
    const head = `${TYPE_LABEL[m.type] || m.type}${to ? ` → ${shortName(to)}` : ''}${m.task ? ` · ${m.task}` : ''}`;
    const lines = wrap(m.content);
    const w = Math.max(head.length * 5.6, ...lines.map((l) => l.length * 5.9)) + 22, h = 22 + lines.length * 12;
    const el = document.createElementNS(NS, 'g');
    el.setAttribute('class', 'bubble');
    el.innerHTML = `<g transform="translate(${-w / 2} ${-h})"><rect width="${w}" height="${h}" rx="10" fill="#fffaf1" stroke="${INK}" stroke-width="1.4"/><path d="M${w / 2 - 6} ${h - 1} l6 9 l6 -9" fill="#fffaf1" stroke="${INK}" stroke-width="1.4"/><path d="M${w / 2 - 5} ${h - 1.5} h10" stroke="#fffaf1" stroke-width="3"/>
      <text x="11" y="15" font-size="9" font-weight="900" fill="#c0643c">${esc(head)}</text>${lines.map((l, i) => `<text x="11" y="${28 + i * 12}" font-size="10" fill="#3b2e25">${esc(l)}</text>`).join('')}</g>`;
    el.style.cursor = 'pointer';
    el.addEventListener('click', () => opts.onMessage?.(m));
    svg.querySelector('#bubbles').appendChild(el);
    bubbles.push({ el, from: m.from, until: Date.now() + 9000 });
    if (!raf) raf = requestAnimationFrame(loop);
  }

  // ---------------- CSS của cảnh ----------------
  const css = `
  .officesvg text{font-family:var(--font)}
  .officesvg .room .hit{cursor:pointer}.officesvg .room:hover .wall{filter:brightness(1.04)}
  .officesvg .wob{filter:url(#wobble)} .officesvg.still .wob{filter:none}
  .officesvg .sway{transform-box:fill-box;transform-origin:50% 100%;animation:sway 5s ease-in-out infinite}
  .officesvg .curtain{transform-box:fill-box;transform-origin:50% 0;animation:curtain 6s ease-in-out infinite}.officesvg .curtain.r{animation-delay:-3s}
  .officesvg .drift{animation:drift 40s linear infinite}.officesvg .drift.slow{animation-duration:120s}
  .officesvg .cat .tail{transform-box:fill-box;transform-origin:100% 100%;animation:sway 3s ease-in-out infinite}
  .officesvg .steam2,.officesvg .steam{animation:steam 2.4s ease-in-out infinite}
  @keyframes sway{0%,100%{transform:rotate(-2.5deg)}50%{transform:rotate(2.5deg)}}
  @keyframes curtain{0%,100%{transform:skewX(0)}50%{transform:skewX(3deg)}}
  @keyframes drift{from{transform:translateX(-40px)}to{transform:translateX(120px)}}
  @keyframes steam{0%,100%{opacity:.2;transform:translateY(0)}50%{opacity:.8;transform:translateY(-3px)}}
  @keyframes fall{from{transform:translateY(-20px)}to{transform:translateY(110%)}}
  @keyframes wfall{from{transform:translateY(-8px)}to{transform:translateY(70px)}}
  .officesvg .rainfall,.officesvg .rain{display:none}.officesvg.w-rain .rainfall,.officesvg.w-rain .rain{display:inline}
  .officesvg .rainfall .drop{animation:fall .8s linear infinite}.officesvg .rain .drop{animation:wfall .7s linear infinite}
  .officesvg .clouds{display:none}.officesvg.w-cloud .clouds,.officesvg.w-rain .clouds{display:inline}
  .officesvg.w-rain .sun,.officesvg.w-cloud .sun{opacity:.35}
  .officesvg .moon,.officesvg .stars{display:none}.officesvg.t-night .moon,.officesvg.t-night .stars,.officesvg.t-evening .moon{display:inline}.officesvg.t-night .sun,.officesvg.t-evening .sun{display:none}
  .officesvg .lamp .glow{opacity:0;transition:opacity .6s}.officesvg .lamp.on .glow{opacity:.65}.officesvg.t-evening .lamp.on .glow,.officesvg.t-night .lamp.on .glow{opacity:1}
  .officesvg .lamp.on .shade{fill:#ffe08a}
  .officesvg .tmon .tick,.officesvg .tmon .cross{display:none}.officesvg.test-pass .tmon .tick{display:inline}.officesvg.test-fail .tmon .cross{display:inline}
  .officesvg.still *{animation:none!important;transition:none!important}
  .officesvg .char .prop,.officesvg .char .closed,.officesvg .char .m{display:none}
  .officesvg .char .m-happy{display:inline}
  .officesvg .char.st-working .m-happy{display:none}.officesvg .char.st-working .m-focus{display:inline}
  .officesvg .char.st-waiting_user .m-happy{display:none}.officesvg .char.st-waiting_user .m-worried{display:inline}
  .officesvg .char.pose-sleeping .m-happy,.officesvg .char.pose-sleeping .eyes{display:none}.officesvg .char.pose-sleeping .m-sleepy,.officesvg .char.pose-sleeping .closed,.officesvg .char.pose-sleeping .zzz{display:inline}
  .officesvg .char.pose-typing .legs,.officesvg .char.pose-reading .legs,.officesvg .char.pose-inspecting .legs,.officesvg .char.pose-talking .legs,.officesvg .char.pose-relaxing .legs,.officesvg .char.pose-sleeping .legs,.officesvg .char.pose-presenting .legs{display:none}
  .officesvg .char.walking .legs{display:inline}.officesvg .char.walking .prop{display:none!important}
  .officesvg .char:not(.walking).pose-typing .upper,.officesvg .char:not(.walking).pose-reading .upper,.officesvg .char:not(.walking).pose-inspecting .upper,.officesvg .char:not(.walking).pose-talking .upper,.officesvg .char:not(.walking).pose-presenting .upper{transform:translateY(6px)}
  .officesvg .char:not(.walking).pose-relaxing .upper,.officesvg .char:not(.walking).pose-sleeping .upper{transform:translateY(-14px)}
  .officesvg .char:not(.walking).pose-relaxing .zzz,.officesvg .char:not(.walking).pose-sleeping .zzz{transform:translateY(-14px)}
  .officesvg .char:not(.walking).pose-relaxing .tag,.officesvg .char:not(.walking).pose-sleeping .tag{transform:translateY(-14px)}
  .officesvg .char:not(.walking).pose-reading .book,.officesvg .char:not(.walking).pose-inspecting .glass,.officesvg .char:not(.walking).pose-waiting .ticket,.officesvg .char:not(.walking).pose-presenting .pointer,.officesvg .char:not(.walking).pose-relaxing .mug{display:inline}
  .officesvg .char .arm{transform-box:fill-box;transform-origin:50% 0}
  .officesvg .char.pose-typing .arm.l{animation:typeL .32s ease-in-out infinite}.officesvg .char.pose-typing .arm.r{animation:typeR .29s ease-in-out infinite}
  @keyframes typeL{0%,100%{transform:rotate(-28deg)}50%{transform:rotate(-38deg)}} @keyframes typeR{0%,100%{transform:rotate(28deg)}50%{transform:rotate(38deg)}}
  .officesvg .char.pose-reading .arm.l{transform:rotate(-30deg)}.officesvg .char.pose-reading .arm.r{transform:rotate(30deg)}
  .officesvg .char.pose-reading .page{transform-box:fill-box;transform-origin:0 50%;animation:flip 3.2s ease-in-out infinite}
  @keyframes flip{0%,70%{transform:scaleX(1)}85%{transform:scaleX(-1)}100%{transform:scaleX(1)}}
  .officesvg .char.pose-inspecting .arm.r{transform:rotate(-40deg)}.officesvg .char.pose-inspecting .glass{animation:scan 2.2s ease-in-out infinite}
  @keyframes scan{0%,100%{transform:translateX(0)}50%{transform:translateX(-14px)}}
  .officesvg .char.pose-presenting .arm.r{transform:rotate(-120deg)}
  .officesvg .char.pose-talking .head{transform-box:fill-box;transform-origin:50% 100%;animation:nod 1.6s ease-in-out infinite}
  @keyframes nod{0%,100%{transform:rotate(0)}50%{transform:rotate(4deg)}}
  .officesvg .char.pose-sleeping .head{transform:rotate(12deg);transform-box:fill-box;transform-origin:50% 100%}
  .officesvg .char.pose-sleeping .zzz{animation:steam 2.6s ease-in-out infinite}
  .officesvg .char.pose-waiting .bob{animation:wait 1.2s ease-in-out infinite}
  @keyframes wait{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
  .officesvg .char.walking .leg.l{animation:legL .45s ease-in-out infinite}.officesvg .char.walking .leg.r{animation:legR .45s ease-in-out infinite}
  .officesvg .char.walking .bob{animation:bob .45s ease-in-out infinite}
  .officesvg .char .leg{transform-box:fill-box;transform-origin:50% 0}
  @keyframes legL{0%,100%{transform:rotate(18deg)}50%{transform:rotate(-18deg)}} @keyframes legR{0%,100%{transform:rotate(-18deg)}50%{transform:rotate(18deg)}}
  @keyframes bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-2px)}}
  .officesvg .char .tag text{pointer-events:none}
  .officesvg .bubble{animation:pop .25s ease-out}@keyframes pop{from{opacity:0}to{opacity:1}}
  .officesvg:is([data-art="chibi"],[data-art="isometric"]) .char .head{transform-origin:0px -53px;transform:scale(1.27)}
  .officesvg[data-art="chibi"] .room .sign rect{rx:11;fill:#fff2db}
  .officesvg[data-art="anime"] .roof-shape{fill:#554779;stroke:#392d50}
  .officesvg[data-art="anime"] .wall{fill:#e2ecfb;stroke:#52486a}
  .officesvg[data-art="anime"] .win{filter:saturate(1.3) hue-rotate(10deg)}
  .officesvg[data-art="anime"] .sign rect{fill:#f3eaff;stroke:#655483;rx:3}
  .officesvg[data-art="anime"] .sign text{fill:#43325d}
  .officesvg[data-art="anime"] .paper{display:none}
  .officesvg[data-art="anime"] .wob{filter:none}
  .officesvg[data-art="anime"] .char .head{transform-origin:0px -53px;transform:scale(.96,1.1)}
  .officesvg .iso-target{cursor:pointer;outline:none}
  .officesvg .iso-target:is(:hover,:focus-visible) :is(.iso-room-hit,.iso-agent-hit){stroke:#285787;stroke-width:2}
  .officesvg[data-art="isometric"].t-night{background:#22314e}
  .officesvg[data-art="isometric"].t-night #iso-tint{fill:#313c80;opacity:.13}
  .officesvg[data-art="isometric"].t-evening #iso-tint{fill:#f08a51;opacity:.08}`;

  function mount(el, o) {
    opts = o || {};
    root = el;
    if (!document.getElementById('office-css')) { const st = document.createElement('style'); st.id = 'office-css'; st.textContent = css; document.head.appendChild(st); }
    svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('class', 'officesvg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', 'Văn phòng AI: vị trí nhân vật phản ánh công việc thực tế');
    root.innerHTML = '';
    root.appendChild(svg);
    firstSync = true; seen = new Set(); bubbles = []; chars = new Map();
    data = null;
    mapSignature = '';
    layout = computeLayout(root.parentElement?.clientWidth || root.clientWidth || 1000, 4);
    if (prefs.style === 'isometric') drawIsometric();
    else if (prefs.style === 'anime') drawAnime();
    else buildStatic();
    applyPrefs();
    clearInterval(clockTimer);
    clockTimer = setInterval(applyClock, 60000);
  }

  function update(snapshot) {
    if (!svg || !svg.isConnected) return;
    if (prefs.style === 'isometric' || prefs.style === 'anime') {
      data = snapshot;
      if (prefs.style === 'isometric') drawIsometric(snapshot);
      else drawAnime(snapshot);
      applyPrefs();
      return;
    }
    const need = computeLayout(root.parentElement?.clientWidth || root.clientWidth || 1000, snapshot.agents.length);
    if (!layout || need.cols !== layout.cols || need.seats !== layout.seats) {
      layout = need;
      buildStatic();
      firstSync = true;
      for (const m of snapshot.messages) seen.add(m.id);
    }
    sync(snapshot);
  }
  function relayout() { if (data) update(data); }
  function setPrefs(p) {
    const previous = prefs.style;
    prefs = { ...prefs, ...p };
    if (svg?.isConnected && previous !== prefs.style) {
      cancelAnimationFrame(raf); raf = 0;
      chars.clear(); bubbles = []; firstSync = true; mapSignature = '';
      if (prefs.style === 'isometric') drawIsometric(data);
      else if (prefs.style === 'anime') drawAnime(data);
      else {
        buildStatic();
        if (data) sync(data);
      }
    }
    applyPrefs();
  }
  function portrait(a, size = 44) {
    return `<svg viewBox="-22 -90 44 44" width="${size}" height="${size}" style="display:block"><g class="officesvg-portrait">${charSvg({ ...a, name: '' }).replace(/<g class="tag">[\s\S]*?<\/g>/, '')}</g></svg>`;
  }
  return { mount, update, setPrefs, relayout, portrait, phase: () => PHASES[phaseNow()].label, lookFor };
})();
