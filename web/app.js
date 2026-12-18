// AI Hub — Cozy Cartoon 2D. Mọi thứ hiển thị đều lấy từ dữ liệu thật của máy chủ; không giả lập AI chưa kết nối.
const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtTime = (t) => (t ? new Date(t).toLocaleString('vi-VN', { hour12: false }) : '');
const fmtShort = (t) => (t ? new Date(t).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) : '');
const pct = (v) => (v == null ? '—' : `${Math.round(v * 100)}%`);
const store = { get: (k, d) => { let v = null; try { v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return v ?? d; } }, set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} } };
let TOKEN = store.get('aihub_token', '') || '';
let META = null, AGENTS = [], route = [], refreshTimer = null, liveTimer = null;

// ---------- biểu tượng SVG vẽ tay (không dùng emoji) ----------
const ICONS = {
  office: '<path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/><path d="M10 20v-5h4v5"/><path d="M16 6V3.5h2.5V8"/>',
  chat: '<path d="M4 5h16v10H9l-4 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
  projects: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  inbox: '<path d="M4 13 6 5h12l2 8v6H4z"/><path d="M4 13h5l1 2h4l1-2h5"/>',
  council: '<circle cx="12" cy="13" r="4"/><circle cx="5" cy="8" r="2"/><circle cx="19" cy="8" r="2"/><circle cx="12" cy="4" r="1.6"/><path d="M3 20c1-2 3-3 5-3M21 20c-1-2-3-3-5-3"/>',
  kanban: '<rect x="3" y="4" width="5" height="16" rx="1.5"/><rect x="10" y="4" width="5" height="10" rx="1.5"/><rect x="17" y="4" width="4" height="13" rx="1.5"/>',
  agents: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c.5-3.5 3-5.5 6-5.5s5.5 2 6 5.5"/><path d="M16 5.5a3 3 0 0 1 0 5.6M18 14.5c1.7.7 2.7 2.6 3 5"/>',
  code: '<path d="m8 7-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/>',
  reports: '<path d="M5 3h10l4 4v14H5z"/><path d="M14 3v5h5"/><path d="M8 17v-3M12 17v-6M16 17v-4"/>',
  audit: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  connectors: '<path d="M9 7V3M15 7V3"/><path d="M7 7h10v4a5 5 0 0 1-10 0z"/><path d="M12 16v5"/>',
  store: '<path d="M4 9 6 4h12l2 5"/><path d="M4 9a2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 5 0 2.5 2.5 0 0 0 6 0"/><path d="M5 11v9h14v-9"/><path d="M10 20v-5h4v5"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  pin: '<path d="M9 3h6l-1 6 3 3H7l3-3z"/><path d="M12 12v9"/>',
  memory: '<path d="M6 3h12v18l-6-4-6 4z"/><path d="M9.5 9.5l1.8 1.8 3.4-3.6"/>',
  schedules: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/><path d="M12 13v3l2 1.5"/>',
  dashboard: '<rect x="3" y="3" width="8" height="8" rx="1.5"/><rect x="13" y="3" width="8" height="5" rx="1.5"/><rect x="13" y="10" width="8" height="11" rx="1.5"/><rect x="3" y="13" width="8" height="8" rx="1.5"/>',
  bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/>',
  guide: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.8-3.8"/><path d="M11 8v3m0 3h.01"/>',
};
const icon = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ''}</svg>`;
const NAV_MAIN = [['dashboard', 'Tổng quan'], ['office', 'Văn phòng'], ['chat', 'Chat'], ['projects', 'Dự án'], ['inbox', 'Phê duyệt']];
const NAV_EXTRA = [['council', 'Phòng tranh luận'], ['schedules', 'Lịch hẹn'], ['memory', 'Ghi nhớ'], ['kanban', 'Kanban'], ['agents', 'Đội AI'], ['code', 'Mã nguồn'], ['reports', 'Báo cáo'], ['audit', 'Nhật ký'], ['connectors', 'Kết nối'], ['store', 'AI Hub Store'], ['guide', 'Tìm & Hướng dẫn'], ['settings', 'Cài đặt']];
const BRAND = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 14 16 5l11 9v13H5z" fill="#fff4df" stroke="#5a3d26" stroke-width="2" stroke-linejoin="round"/><rect x="13" y="18" width="6" height="9" rx="1" fill="#c0643c"/><circle cx="24" cy="9" r="4" fill="#7fb06c"/></svg>`;

function buildNav() {
  const link = ([k, t]) => `<a href="#/${k === 'chat' ? 'chat/general' : k}" data-nav="${k}">${icon(k)}<span>${t}</span>${k === 'inbox' ? '<i id="badge" hidden></i>' : ''}</a>`;
  $('#nav').innerHTML = `<div class="brand">${BRAND}<div class="brand-txt"><span>AI Hub</span>${META?.version ? `<small class="brand-ver" title="Xem cập nhật phiên bản">v${esc(META.version)}</small>` : ''}</div><button type="button" class="notif-btn" id="notif-btn" title="Thông báo">${icon('bell')}<i id="notif-badge" hidden></i></button></div>${NAV_MAIN.map(link).join('')}
    <a href="#" class="more" data-more>${icon('more')}<span>Khác</span></a><div class="sep"></div>
    <div class="extras">${NAV_EXTRA.map(link).join('')}</div><div class="live" id="live">Đang kết nối…</div>`;
  $('#nav').onclick = (e) => {
    if (e.target.closest('#notif-btn')) { e.stopPropagation(); NOTIF.togglePanel(); return; }
    if (e.target.closest('.brand-ver')) { location.hash = '#/settings'; return; }
    if (e.target.closest('[data-more]')) { e.preventDefault(); $('#nav').classList.toggle('open'); return; }
    if (e.target.closest('a')) $('#nav').classList.remove('open');
  };
  NOTIF.syncChrome();
}

// ---------- Thanh lệnh nhanh Ctrl + K ----------
let TEMPLATES = [];
const CMDK = {
  open: false,
  idx: 0,
  items: [],
  ensure() {
    if ($('#cmdk-back')) return;
    const back = document.createElement('div');
    back.id = 'cmdk-back';
    back.hidden = true;
    back.innerHTML = `<div id="cmdk-box"><input id="cmdk-in" placeholder="Tìm nhanh trang, hội thoại, lịch hẹn, AI hoặc lệnh… (Esc để đóng)"><div id="cmdk-list"></div></div>`;
    document.body.appendChild(back);
    back.onclick = (e) => { if (e.target === back) this.close(); };
    const inp = $('#cmdk-in');
    inp.oninput = () => { this.idx = 0; this.render(); };
    inp.onkeydown = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); this.close(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); this.idx = (this.idx + 1) % Math.max(1, this.items.length); this.render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); this.idx = (this.idx - 1 + Math.max(1, this.items.length)) % Math.max(1, this.items.length); this.render(); }
      else if (e.key === 'Enter' && this.items[this.idx]) { e.preventDefault(); const fn = this.items[this.idx].run; this.close(); fn(); }
    };
    $('#cmdk-list').onclick = (e) => {
      const el = e.target.closest('[data-ci]');
      if (!el) return;
      const it = this.items[Number(el.dataset.ci)];
      if (it) { this.close(); it.run(); }
    };
  },
  async show() {
    if (!TOKEN) return;
    this.ensure();
    this.open = true;
    this.idx = 0;
    const [threads, scheds] = await Promise.all([
      api('GET', '/api/chat-threads').catch(() => []),
      api('GET', '/api/schedules').catch(() => []),
    ]);
    this.allItems = [
      ...[...NAV_MAIN, ...NAV_EXTRA].map(([k, t]) => ({ group: 'Trang', label: t, hint: `#/${k}`, run: () => { location.hash = `#/${k === 'chat' ? 'chat/general' : k}`; } })),
      ...GUIDE_FEATURES.map((g) => ({ group: `Hướng dẫn · ${g.cat}`, label: g.title, hint: g.keywords, run: () => { location.hash = g.route; } })),
      { group: 'Thao tác nhanh', label: '+ Tạo hội thoại Chat mới', hint: 'Chat', run: async () => { const t = await api('POST', '/api/chat-threads', {}); location.hash = `#/chat/thread:${t.id}`; } },
      { group: 'Thao tác nhanh', label: 'Tải bản sao lưu dữ liệu AI Hub (.json)', hint: 'Backup', run: () => downloadHubBackup() },
      { group: 'Thao tác nhanh', label: 'Bật / tắt âm báo thông báo', hint: 'Âm thanh', run: () => { NOTIF.sound = !NOTIF.sound; store.set('aihub_notif_sound', NOTIF.sound); toast(NOTIF.sound ? 'Đã bật âm báo' : 'Đã tắt âm báo'); } },
      ...(threads || []).slice(0, 15).map((th) => ({ group: 'Hội thoại', label: th.title || 'Hội thoại', hint: 'Chat', run: () => { location.hash = `#/chat/thread:${th.id}`; } })),
      ...(scheds || []).map((s) => ({ group: 'Lịch hẹn', label: s.title, hint: s.time_hm || '', run: () => { location.hash = '#/schedules'; } })),
      ...AGENTS.filter((a) => a.enabled && a.kind !== 'manual' && (a.kind !== 'api' || a.usable)).map((a) => ({ group: 'Chat riêng AI', label: a.name, hint: `@${a.id}`, run: () => { location.hash = `#/chat/agent:${a.id}`; } })),
    ];
    $('#cmdk-back').hidden = false;
    $('#cmdk-in').value = '';
    this.render();
    setTimeout(() => $('#cmdk-in')?.focus(), 10);
  },
  close() { this.open = false; const b = $('#cmdk-back'); if (b) b.hidden = true; },
  render() {
    const q = ($('#cmdk-in')?.value || '').trim().toLowerCase();
    this.items = (this.allItems || []).filter((x) => !q || x.label.toLowerCase().includes(q) || x.group.toLowerCase().includes(q) || (x.hint || '').toLowerCase().includes(q)).slice(0, 16);
    const list = $('#cmdk-list');
    if (!list) return;
    list.innerHTML = this.items.length
      ? this.items.map((x, i) => `<div class="cmdk-item ${i === this.idx ? 'on' : ''}" data-ci="${i}"><span><span class="small muted">${esc(x.group)} · </span><b>${esc(x.label)}</b></span><span class="mono small muted">${esc(x.hint || '')}</span></div>`).join('')
      : '<div class="empty" style="padding:18px">Không tìm thấy kết quả phù hợp.</div>';
    list.querySelector('.cmdk-item.on')?.scrollIntoView({ block: 'nearest' });
  },
};
document.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); CMDK.open ? CMDK.close() : CMDK.show(); }
});
async function downloadHubBackup() {
  try {
    const data = await api('GET', '/api/system/backup?download=1');
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json;charset=utf-8' }));
    const d = new Date().toISOString().slice(0, 10);
    Object.assign(document.createElement('a'), { href: url, download: `aihub-backup-${d}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Đã tải bản sao lưu AI Hub (.json)');
  } catch (e) { toast(`Lỗi sao lưu: ${e.message}`); }
}

const STATUS = {
  planning: ['Đang lập kế hoạch', 'info'], awaiting_plan_approval: ['Chờ duyệt kế hoạch', 'warn'], running: ['Đang chạy', 'info'],
  paused: ['Tạm dừng', 'warn'], final_review: ['Nghiệm thu cuối', 'acc'], awaiting_final_approval: ['Chờ duyệt nghiệm thu', 'warn'],
  completed: ['Hoàn thành', 'ok'], needs_attention: ['Cần can thiệp', 'bad'], cancelled: ['Đã hủy', ''],
  queued: ['Chờ', ''], fixing: ['Đang sửa lỗi', 'warn'], testing: ['Đang kiểm thử', 'info'], reviewing: ['Đang kiểm tra', 'acc'],
  waiting_manual: ['Chờ bàn giao thủ công', 'warn'], waiting_approval: ['Chờ phê duyệt', 'warn'], done: ['Hoàn thành', 'ok'], blocked: ['Bị chặn', 'bad'],
  connected: ['Đã kết nối', 'ok'], installed: ['Đã cài — chưa xác minh', 'info'], not_installed: ['Chưa cài', 'bad'], missing_key: ['Thiếu API key', 'warn'],
  error: ['Lỗi kết nối', 'bad'], manual: ['Bán tự động', 'warn'], unknown: ['Chưa kiểm tra', ''],
  pending: ['Chờ', 'warn'], approved: ['Đã duyệt', 'ok'], rejected: ['Từ chối', 'bad'], expired: ['Hết hiệu lực', ''], open: ['Đang mở', 'bad'], fixed: ['Đã sửa', 'ok'],
  working: ['Đang làm việc', 'acc'], idle: ['Rảnh', 'ok'], resting: ['Tạm nghỉ', 'warn'], waiting_user: ['Chờ bạn', 'warn'], offline: ['Vắng mặt', ''],
};
const pill = (s, text) => { const [t, c] = STATUS[s] || [s, '']; return `<span class="pill ${c}">${esc(text || t)}</span>`; };
const agentName = (id) => (id === 'user' ? 'Bạn' : id === 'orchestrator' ? 'Bộ điều phối' : id === 'all' ? 'Cả đội' : id === 'system' ? 'Hệ thống' : AGENTS.find((a) => a.id === id)?.name || id || '—');
const av = (id, size = 22) => { const a = AGENTS.find((x) => x.id === id); return a && window.Office ? `<span class="av" style="width:${size}px;height:${size}px">${Office.portrait(a, size)}</span>` : ''; };
const who = (id) => `${av(id)}<b>${esc(agentName(id))}</b>`;

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => { t.hidden = true; }, 4000); }

// ---------- thông báo thời gian thực ----------
const NOTIF = {
  items: [],
  sound: store.get('aihub_notif_sound', true),
  seenApprovals: new Set(),
  seenHandoffs: new Set(),
  seenSchedules: new Map(),
  seenMemories: new Set(),
  lastKey: new Map(),
  seeded: false,

  ensureDom() {
    if (!$('#notif-stack')) {
      const s = document.createElement('div');
      s.id = 'notif-stack';
      document.body.appendChild(s);
    }
    if (!$('#notif-panel')) {
      const p = document.createElement('div');
      p.id = 'notif-panel';
      p.hidden = true;
      document.body.appendChild(p);
      document.addEventListener('click', (e) => {
        if (!p.hidden && !e.target.closest('#notif-panel') && !e.target.closest('#notif-btn')) p.hidden = true;
      });
    }
  },

  async seed() {
    this.ensureDom();
    if (this.seeded) return;
    this.seeded = true;
    try {
      const [ap, ho, sc, mm] = await Promise.all([
        api('GET', '/api/approvals').catch(() => []),
        api('GET', '/api/handoffs').catch(() => []),
        api('GET', '/api/schedules').catch(() => []),
        api('GET', '/api/memory?status=proposed').catch(() => []),
      ]);
      ap.forEach((x) => this.seenApprovals.add(x.id));
      ho.forEach((x) => this.seenHandoffs.add(x.id));
      sc.forEach((x) => this.seenSchedules.set(x.id, x.last_run_at || ''));
      (Array.isArray(mm) ? mm : []).forEach((x) => this.seenMemories.add(x.id));
    } catch {}
  },

  unreadCount() { return this.items.filter((x) => !x.read).length; },

  syncChrome() {
    const n = this.unreadCount();
    const b = $('#notif-badge');
    if (b) { b.hidden = !n; b.textContent = n > 99 ? '99+' : String(n); }
    document.title = n ? `(${n}) AI Hub — Văn phòng AI` : 'AI Hub — Văn phòng AI';
  },

  markRead(id) {
    const it = this.items.find((x) => x.id === id);
    if (it && !it.read) { it.read = true; this.syncChrome(); if (!$('#notif-panel')?.hidden) this.renderPanel(); }
  },

  markAllRead() {
    this.items.forEach((x) => { x.read = true; });
    this.syncChrome();
    if (!$('#notif-panel')?.hidden) this.renderPanel();
  },

  push({ key, title, body = '', href = '#/office', kind = 'info' }) {
    this.ensureDom();
    const nowMs = Date.now();
    if (key && nowMs - (this.lastKey.get(key) || 0) < 5000) return;
    if (key) this.lastKey.set(key, nowMs);

    const item = { id: `${nowMs}-${Math.random().toString(36).slice(2, 6)}`, title, body, href, kind, at: new Date().toISOString(), read: false };
    this.items.unshift(item);
    if (this.items.length > 25) this.items.length = 25;
    this.syncChrome();
    if (!$('#notif-panel')?.hidden) this.renderPanel();
    if (this.sound) window.Ambience?.ping?.();

    const stack = $('#notif-stack');
    if (stack) {
      while (stack.children.length >= 4) stack.lastElementChild?.remove();
      const card = document.createElement('div');
      card.className = 'notif-card';
      if (kind === 'bad') card.style.borderColor = 'var(--bad)';
      else if (kind === 'warn') card.style.borderColor = 'var(--warn)';
      else if (kind === 'ok') card.style.borderColor = 'var(--ok)';
      card.innerHTML = `<div class="nh"><span>${esc(title)}</span><span class="small muted" style="margin-left:auto">${fmtShort(item.at)}</span></div>
        ${body ? `<div class="nb">${esc(body)}</div>` : ''}
        <div class="row"><button type="button" class="primary small" data-open>Mở</button><button type="button" class="small" data-dismiss>Đóng</button></div>`;
      const remove = () => { clearTimeout(timer); card.remove(); };
      let timer = setTimeout(remove, 8000);
      card.onmouseenter = () => clearTimeout(timer);
      card.onmouseleave = () => { timer = setTimeout(remove, 4000); };
      card.querySelector('[data-open]').onclick = () => { this.markRead(item.id); remove(); if (item.href) location.hash = item.href; };
      card.querySelector('[data-dismiss]').onclick = remove;
      stack.prepend(card);
    }

    if (document.hidden && 'Notification' in window && Notification.permission === 'granted') {
      try {
        const n = new Notification(title, { body });
        n.onclick = () => { window.focus(); this.markRead(item.id); if (item.href) location.hash = item.href; n.close(); };
      } catch {}
    }
  },

  togglePanel() {
    this.ensureDom();
    const p = $('#notif-panel');
    p.hidden = !p.hidden;
    if (!p.hidden) this.renderPanel();
  },

  renderPanel() {
    this.ensureDom();
    const p = $('#notif-panel');
    const perm = 'Notification' in window ? Notification.permission : 'unsupported';
    const deskBtn = perm === 'default'
      ? '<button type="button" class="small" id="notif-desk">Bật thông báo Windows</button>'
      : perm === 'granted' ? '<span class="pill ok">Windows: Đã bật</span>'
      : perm === 'denied' ? '<span class="pill">Windows: Đã chặn</span>' : '';
    p.innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:8px">
        <b style="font-size:15px">Thông báo ${this.unreadCount() ? `(${this.unreadCount()})` : ''}</b>
        <div class="row" style="gap:6px">
          ${this.items.length ? '<button type="button" class="small" id="notif-readall">Đã đọc hết</button><button type="button" class="small danger" id="notif-clear">Xóa hết</button>' : ''}
          <button type="button" class="small" id="notif-test">Thử</button>
          <button type="button" class="small" id="notif-close">×</button>
        </div>
      </div>
      <div class="row" style="gap:10px;margin-bottom:10px;padding-bottom:8px;border-bottom:1px solid var(--line)">
        <label class="small" style="display:flex;align-items:center;gap:5px;cursor:pointer"><input type="checkbox" id="notif-sound" ${this.sound ? 'checked' : ''} style="width:auto"> Âm báo</label>
        ${deskBtn}
      </div>
      ${this.items.length ? this.items.map((it) => `<div class="notif-item ${it.read ? '' : 'unread'}" data-nid="${esc(it.id)}">
        <div class="row" style="justify-content:space-between;gap:6px"><b style="font-size:13px">${esc(it.title)}</b><span class="row" style="gap:4px"><span class="small muted">${fmtShort(it.at)}</span><button type="button" class="linkbtn" data-ndel="${esc(it.id)}" title="Xóa thông báo">×</button></span></div>
        ${it.body ? `<div class="small muted" style="margin-top:2px">${esc(it.body)}</div>` : ''}
      </div>`).join('') : '<div class="empty" style="padding:18px 8px">Chưa có thông báo mới.</div>'}`;

    p.querySelector('#notif-close').onclick = () => { p.hidden = true; };
    p.querySelector('#notif-readall')?.addEventListener('click', () => this.markAllRead());
    p.querySelector('#notif-clear')?.addEventListener('click', () => { this.items = []; this.syncChrome(); this.renderPanel(); });
    p.querySelector('#notif-test').onclick = () => this.push({ title: 'Thông báo thử từ AI Hub', body: 'Khi có tin nhắn AI, lịch hẹn chạy xong hoặc mục chờ duyệt mới, thẻ sẽ hiện ở góc phải này.', href: location.hash || '#/office', kind: 'ok' });
    p.querySelector('#notif-sound').onchange = (e) => { this.sound = e.target.checked; store.set('aihub_notif_sound', this.sound); };
    p.querySelector('#notif-desk')?.addEventListener('click', async () => {
      try {
        const res = await Notification.requestPermission();
        toast(res === 'granted' ? 'Đã bật thông báo Windows khi chuyển tab khác' : 'Trình duyệt chưa cấp quyền thông báo');
        this.renderPanel();
      } catch {}
    });
    p.querySelectorAll('.notif-item').forEach((el) => {
      el.onclick = (e) => {
        const del = e.target.closest('[data-ndel]');
        if (del) { e.stopPropagation(); this.items = this.items.filter((x) => x.id !== del.dataset.ndel); this.syncChrome(); this.renderPanel(); return; }
        const it = this.items.find((x) => x.id === el.dataset.nid);
        if (!it) return;
        this.markRead(it.id);
        p.hidden = true;
        if (it.href) location.hash = it.href;
      };
    });
  },

  async handleEvent(ev) {
    if (!ev?.type || ev.type === 'audit' || ev.type === 'live') return;
    if (ev.type === 'chat' && ev.author && ev.author !== 'user' && ev.author !== 'system') {
      const ch = ev.channel || 'general';
      const onSame = !document.hidden && route[0] === 'chat' && (route[1] || 'general') === ch;
      if (onSame) return;
      const where = ch === 'general' ? 'Kênh chung' : ch.startsWith('dm:') ? 'Tin nhắn riêng' : 'Hội thoại';
      this.push({ key: `chat:${ch}:${ev.author}`, title: `Tin nhắn mới từ ${agentName(ev.author)}`, body: `Trong ${where}`, href: `#/chat/${encodeURIComponent(ch)}` });
      return;
    }
    if (ev.type === 'approval' || ev.type === 'handoff') {
      const [ap, ho] = await refreshBadge();
      for (const a of ap) {
        if (!this.seenApprovals.has(a.id)) {
          this.seenApprovals.add(a.id);
          this.push({ key: `ap:${a.id}`, title: 'Cần phê duyệt mới', body: a.title || 'Có mục mới chờ bạn duyệt', href: '#/inbox', kind: 'warn' });
        }
      }
      for (const h of ho) {
        if (!this.seenHandoffs.has(h.id)) {
          this.seenHandoffs.add(h.id);
          this.push({ key: `ho:${h.id}`, title: 'Cần bàn giao thủ công', body: h.title || 'Có gói việc chờ gửi cho AI', href: '#/inbox', kind: 'warn' });
        }
      }
      return;
    }
    if (ev.type === 'schedules') {
      const list = await api('GET', '/api/schedules').catch(() => []);
      for (const s of list) {
        const prev = this.seenSchedules.get(s.id);
        if (s.last_run_at && s.last_run_at !== prev) {
          this.seenSchedules.set(s.id, s.last_run_at);
          this.push({
            key: `sched:${s.id}:${s.last_run_at}`,
            title: `Lịch hẹn đã chạy: ${s.title}`,
            body: `${s.last_status === 'error' ? 'Có lỗi khi chạy' : 'Đã hoàn thành'} · ${fmtShort(s.last_run_at)}`,
            href: '#/schedules',
            kind: s.last_status === 'error' ? 'bad' : 'ok',
          });
        } else if (prev === undefined) {
          this.seenSchedules.set(s.id, s.last_run_at || '');
        }
      }
      return;
    }
    if (ev.type === 'debate') {
      if (!document.hidden && route[0] === 'council') return;
      this.push({ key: `debate:${ev.id || ''}`, title: 'Cập nhật Phòng tranh luận', body: 'Hội đồng AI vừa cập nhật phiên thảo luận.', href: '#/council' });
      return;
    }
    if (ev.type === 'project') {
      if (!document.hidden && route[0] === 'project' && route[1] === ev.projectId) return;
      this.push({ key: `proj:${ev.projectId || ''}`, title: 'Cập nhật dự án', body: 'Dự án vừa có tiến triển mới.', href: ev.projectId ? `#/project/${ev.projectId}` : '#/projects' });
      return;
    }
    if (ev.type === 'bug') {
      this.push({ key: `bug:${ev.projectId || ''}`, title: 'Phát hiện lỗi mới trong dự án', body: 'Đội AI vừa ghi nhận lỗi cần kiểm tra.', href: ev.projectId ? `#/project/${ev.projectId}` : '#/projects', kind: 'bad' });
      return;
    }
    if (ev.type === 'memory') {
      const mm = await api('GET', '/api/memory?status=proposed').catch(() => []);
      for (const m of (Array.isArray(mm) ? mm : [])) {
        if (!this.seenMemories.has(m.id)) {
          this.seenMemories.add(m.id);
          this.push({ key: `mem:${m.id}`, title: 'Đề xuất ghi nhớ mới', body: (m.content || '').slice(0, 90) || 'AI đề xuất lưu ghi nhớ mới.', href: '#/memory' });
        }
      }
    }
  },
};

class HubConnectionError extends Error {
  constructor(cause) {
    super('Không kết nối được với máy chủ AI Hub.', { cause });
  }
}

async function api(method, path, body) {
  let r, raw;
  try {
    r = await fetch(path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: body ? JSON.stringify(body) : undefined });
    raw = await r.text();
  } catch (error) { throw new HubConnectionError(error); }
  let data;
  try { data = JSON.parse(raw); } catch {
    if (r.ok) throw new HubConnectionError(new Error('Máy chủ trả về dữ liệu không hợp lệ'));
    data = {};
  }
  if (r.status === 401) { showLogin(); throw new Error('Cần mã truy cập'); }
  if (!r.ok) throw Object.assign(new Error(data?.error || `HTTP ${r.status}`), { status: r.status });
  return data;
}
async function act(btn, fn, okMsg, rerender = true) {
  if (btn) btn.disabled = true;
  try { const out = await fn(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(out) : okMsg); if (rerender) await render(); return out; } catch (e) { toast(`Lỗi: ${e.message}`); } finally { if (btn) btn.disabled = false; }
}

function showLogin() {
  es?.close();
  es = null;
  pageDisconnected = false;
  clearTimeout(bootRetry);
  $('#nav').hidden = true;
  $('#main').innerHTML = `<div class="card login leafy"><h1>AI Hub</h1><p class="sub">Nhập mã truy cập (in ra khi khởi động máy chủ, lưu tại <span class="mono">data/access-token.txt</span>).</p>
    <form id="lf"><input id="tk" type="password" autocomplete="current-password" placeholder="Mã truy cập"><div class="row" style="margin-top:12px"><button class="primary">Vào văn phòng</button></div></form></div>`;
  $('#lf').onsubmit = async (e) => { e.preventDefault(); TOKEN = $('#tk').value.trim(); store.set('aihub_token', TOKEN); $('#nav').hidden = false; await boot(); };
}

// ---------- thời gian thực ----------
let es = null;
let pageDisconnected = false;
let bootRetry;
let renderVersion = 0;
function showPageError(error, retry) {
  pageDisconnected = error instanceof HubConnectionError;
  $('#main').innerHTML = `<div class="card" role="status"><p>${esc(error.message)}</p>
    ${pageDisconnected ? '<p class="small muted">Kiểm tra cửa sổ đang chạy AI Hub trên máy chủ. Nếu cửa sổ đã đóng, mở lại Mo-AI-Hub.cmd.</p>' : ''}
    <button id="retry-page">Thử lại</button></div>`;
  $('#retry-page').onclick = retry;
}

function connectEvents() {
  if (es) es.close();
  es = new EventSource(`/api/events?token=${encodeURIComponent(TOKEN)}`);
  es.onopen = () => {
    const l = $('#live');
    if (l) { l.classList.add('on'); l.textContent = 'Đang kết nối thời gian thực'; }
    refreshActivity();
    if (pageDisconnected) render();
  };
  es.onerror = () => { const l = $('#live'); if (l) { l.classList.remove('on'); l.textContent = 'Mất kết nối — đang thử lại'; } };
  es.onmessage = (m) => {
    let ev = {}; try { ev = JSON.parse(m.data); } catch {}
    if (ev.type !== 'audit') { scheduleActivity(); NOTIF.handleEvent(ev); }
    const v = VIEWS[route[0]];
    if (v?.live) { clearTimeout(liveTimer); liveTimer = setTimeout(() => v.live(ev), 350); refreshBadge(); return; }
    if (ev.type === 'audit') return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { if (!document.querySelector('dialog[open]') && !isTyping()) render(); }, 700);
  };
}
const isTyping = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

// Menu trái: mục nào đang có việc THẬT (AI đang chạy, dự án đang chạy, việc chờ duyệt) thì sáng lên.
let activityTimer = null;
async function refreshActivity() {
  if (!TOKEN || $('#nav')?.hidden) return;
  const act = await api('GET', '/api/activity').catch(() => null);
  if (!act) return;
  let extra = false;
  document.querySelectorAll('#nav a[data-nav]').forEach((a) => {
    const t = act[a.dataset.nav] || '';
    a.classList.toggle('act', !!t);
    a.title = t;
    if (t && a.closest('.extras')) extra = true;
  });
  $('#nav [data-more]')?.classList.toggle('act', extra);
}
function scheduleActivity() { clearTimeout(activityTimer); activityTimer = setTimeout(refreshActivity, 500); }

async function refreshBadge() {
  try {
    const [ap, ho] = await Promise.all([api('GET', '/api/approvals'), api('GET', '/api/handoffs')]);
    const b = $('#badge'); const n = ap.length + ho.length; if (b) { b.hidden = !n; b.textContent = n; }
    return [ap, ho];
  } catch { return [[], []]; }
}

async function boot() {
  clearTimeout(bootRetry);
  try { META = await api('GET', '/api/meta'); } catch (error) {
    if (error.message !== 'Cần mã truy cập') {
      showPageError(error, boot);
      if (error instanceof HubConnectionError) bootRetry = setTimeout(boot, 3000);
    }
    return;
  }
  pageDisconnected = false;
  buildNav();
  NOTIF.seed();
  connectEvents();
  window.onhashchange = render;
  if (!location.hash || location.hash === '#/') location.hash = '#/office';
  render();
}

async function render() {
  const version = ++renderVersion;
  route = location.hash.slice(2).split('/').map(decodeURIComponent);
  $('#nav').classList.remove('open');
  const navKey = route[0] === 'project' ? 'projects' : route[0];
  document.querySelectorAll('#nav a[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === navKey));
  const v = VIEWS[route[0]] || VIEWS.office;
  try {
    const agents = await api('GET', '/api/agents');
    if (version !== renderVersion) return;
    AGENTS = agents;
    const [ap, ho] = await refreshBadge();
    if (version !== renderVersion) return;
    const scroll = window.scrollY;
    const html = await v.html({ ap, ho });
    if (version !== renderVersion || $('#nav').hidden) return;
    pageDisconnected = false;
    $('#main').innerHTML = html;
    window.scrollTo(0, scroll);
    v.after?.();
    bindCommon();
  } catch (e) {
    if (version === renderVersion && e.message !== 'Cần mã truy cập' && !$('#nav').hidden) showPageError(e, render);
  }
}

// =====================================================================================
// VĂN PHÒNG
// =====================================================================================
const OFF = { snap: null, sel: null, poll: 0, prefs: store.get('aihub_office', { effects: !matchMedia('(prefers-reduced-motion: reduce)').matches, weather: 'sun' }), sound: 'off' };
const OFFICE_ART = [['chibi', 'Chibi Cartoon'], ['anime', 'Anime 2D'], ['isometric', 'Isometric 3D · Cartoon & Gamification']];
if (!OFFICE_ART.some(([id]) => id === OFF.prefs.style)) OFF.prefs.style = 'chibi';

function setupCard() {
  const ready = AGENTS.filter((a) => a.usable && a.kind !== 'manual');
  if (ready.length) return '';
  return `<div class="card leafy" style="border-color:var(--warn);margin-bottom:14px"><h2>Bắt đầu: mời đội AI vào văn phòng</h2>
    <ol class="small" style="margin:0;padding-left:18px">
      <li>Đăng nhập CLI bằng tài khoản của bạn (không cần API key): chạy <span class="mono">codex</span>, <span class="mono">claude</span> (rồi gõ <span class="mono">/login</span>), <span class="mono">gemini</span> (chọn Login with Google) trong terminal.</li>
      <li>Vào <a href="#/agents">Đội AI</a> → bấm <b>Kiểm tra kết nối</b>. Chỉ AI đã xác minh mới xuất hiện trong văn phòng.</li>
      <li>Vào <a href="#/projects">Dự án</a> để giao mục tiêu đầu tiên, hoặc trò chuyện ở <a href="#/chat/general">Chat</a>.</li></ol></div>`;
}

const officeHtml = async () => `${setupCard()}
  <section id="office-space"><div class="office-top"><div><h1>Văn phòng AI</h1><p class="sub" id="ophase" style="margin:0">Đang tải…</p></div>
    <div class="office-tools">
      <div class="tabs" style="margin:0">
        <a href="#" id="o-mode-cartoon" class="${OFF.prefs.viewMode !== 'board' ? 'on' : ''}">Hoạt hình 2D</a>
        <a href="#" id="o-mode-board" class="${OFF.prefs.viewMode === 'board' ? 'on' : ''}">Bảng quản trị</a>
      </div>
      <label class="small office-art-label">Phong cách <select id="o-art">${OFFICE_ART.map(([id, label]) => `<option value="${id}" ${OFF.prefs.style === id ? 'selected' : ''}>${label}</option>`).join('')}</select></label>
      <label class="small" style="margin:0">Thời tiết <select id="o-weather">${[['sun', 'Nắng'], ['cloud', 'Mây'], ['rain', 'Mưa']].map(([k, t]) => `<option value="${k}" ${OFF.prefs.weather === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="small" style="margin:0">Ánh sáng <select id="o-light">${[['auto', 'Theo giờ'], ['day', 'Luôn sáng']].map(([k, t]) => `<option value="${k}" ${(OFF.prefs.light || 'auto') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="small" style="margin:0">Âm thanh <select id="o-sound">${[['off', 'Tắt'], ['rain', 'Mưa'], ['nature', 'Thiên nhiên'], ['office', 'Văn phòng']].map(([k, t]) => `<option value="${k}" ${OFF.sound === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="small" style="margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" id="o-effects" style="width:auto" ${OFF.prefs.effects ? 'checked' : ''}> Hiệu ứng</label>
      <button id="o-full">Toàn màn hình</button><button id="o-minus" aria-label="Thu nhỏ">−</button><button id="o-plus" aria-label="Phóng to">+</button><button id="o-fit">Vừa màn hình</button>
    </div></div>
  <div id="office-board" ${OFF.prefs.viewMode === 'board' ? '' : 'hidden'}></div>
  <div class="office-layout" id="office-cartoon-wrap" ${OFF.prefs.viewMode === 'board' ? 'hidden' : ''}><div id="scene-scroll" tabindex="0" aria-label="Sơ đồ văn phòng"><div class="scene" id="scene"></div></div>
    <div class="side">
      <div class="card detail" id="odetail" hidden></div>
      <div class="card"><h2>Đội AI</h2><div id="roster"></div></div>
      <div class="card"><h2>Trao đổi thật gần đây</h2><div class="feed" id="feed"></div></div>
    </div></div></section>`;

function officeAfter() {
  const space = $('#office-space');
  const scroller = $('#scene-scroll');
  const setZoom = (zoom) => {
    OFF.zoom = Math.min(3, Math.max(1, zoom));
    $('#scene').style.width = `${OFF.zoom * 100}%`;
    scroller.classList.toggle('zoomed', OFF.zoom > 1);
  };
  setZoom(OFF.zoom || 1);
  $('#o-plus').onclick = () => setZoom(OFF.zoom + 0.25);
  $('#o-minus').onclick = () => setZoom(OFF.zoom - 0.25);
  $('#o-fit').onclick = () => { setZoom(1); scroller.scrollTo(0, 0); };
  $('#o-full').onclick = async () => {
    if (document.fullscreenElement === space) return document.exitFullscreen();
    if (space.classList.contains('office-expanded')) return space.classList.remove('office-expanded');
    try { await space.requestFullscreen(); } catch { space.classList.add('office-expanded'); }
    space.focus();
  };
  space.tabIndex = -1;
  space.onkeydown = (event) => {
    if (event.key === 'Escape') space.classList.remove('office-expanded');
  };
  let pan;
  scroller.onpointerdown = (event) => {
    if (OFF.zoom <= 1 || event.pointerType !== 'mouse' || event.button !== 0) return;
    pan = { x: event.clientX, y: event.clientY, left: scroller.scrollLeft, top: scroller.scrollTop };
  };
  scroller.onpointermove = (event) => {
    if (!pan || !event.buttons) return;
    const dx = event.clientX - pan.x, dy = event.clientY - pan.y;
    if (Math.hypot(dx, dy) < 5) return;
    scroller.setPointerCapture(event.pointerId);
    scroller.scrollTo(pan.left - dx, pan.top - dy);
  };
  scroller.onpointerup = scroller.onpointercancel = () => { pan = null; };
  Office.mount($('#scene'), {
    onAgent: (id) => { OFF.sel = { type: 'agent', id }; drawSide(); },
    onRoom: (id) => { if (id === 'debate') { location.hash = '#/council'; return; } OFF.sel = { type: 'room', id }; drawSide(); },
    onMessage: (m) => { OFF.sel = { type: 'msg', m }; drawSide(); },
  });
  Office.setPrefs(OFF.prefs);
  const applyOfficeMode = (mode) => {
    OFF.prefs.viewMode = mode === 'board' ? 'board' : 'cartoon';
    store.set('aihub_office', OFF.prefs);
    $('#o-mode-cartoon')?.classList.toggle('on', OFF.prefs.viewMode !== 'board');
    $('#o-mode-board')?.classList.toggle('on', OFF.prefs.viewMode === 'board');
    const cw = $('#office-cartoon-wrap'), bw = $('#office-board');
    if (cw) cw.hidden = OFF.prefs.viewMode === 'board';
    if (bw) bw.hidden = OFF.prefs.viewMode !== 'board';
    if (OFF.prefs.viewMode === 'board') drawOfficeBoard();
    else Office.relayout();
  };
  $('#o-mode-cartoon')?.addEventListener('click', (e) => { e.preventDefault(); applyOfficeMode('cartoon'); });
  $('#o-mode-board')?.addEventListener('click', (e) => { e.preventDefault(); applyOfficeMode('board'); });
  $('#o-art').onchange = (event) => {
    OFF.prefs.style = event.target.value;
    store.set('aihub_office', OFF.prefs);
    Office.setPrefs(OFF.prefs);
  };
  $('#o-weather').onchange = (e) => { OFF.prefs.weather = e.target.value; store.set('aihub_office', OFF.prefs); Office.setPrefs(OFF.prefs); };
  $('#o-light').onchange = (e) => { OFF.prefs.light = e.target.value; store.set('aihub_office', OFF.prefs); Office.setPrefs(OFF.prefs); officeLive(); };
  $('#o-effects').onchange = (e) => { OFF.prefs.effects = e.target.checked; store.set('aihub_office', OFF.prefs); Office.setPrefs(OFF.prefs); };
  $('#o-sound').onchange = (e) => { OFF.sound = e.target.value; Ambience.set(OFF.sound, 0.45); };
  window.onresize = () => { clearTimeout(window.onresize.t); window.onresize.t = setTimeout(() => route[0] === 'office' || !route[0] ? Office.relayout() : null, 250); };
  officeLive();
  clearInterval(OFF.poll);
  OFF.poll = setInterval(() => { if ((route[0] || 'office') === 'office') officeLive(); else clearInterval(OFF.poll); }, 20000);
}

async function officeLive() {
  if (!$('#scene')) return;
  try { OFF.snap = await api('GET', '/api/office'); } catch { return; }
  const s = OFF.snap;
  Office.update(s);
  const working = s.agents.filter((a) => a.state === 'working');
  Ambience.setTyping(working.some((a) => a.pose === 'typing'));
  const present = s.agents.filter((a) => a.room).length;
  $('#ophase').textContent = `${Office.phase()} · ${present} AI có mặt · ${working.length} đang làm việc thật${s.pending.approvals + s.pending.handoffs ? ` · ${s.pending.approvals + s.pending.handoffs} việc chờ bạn` : ''}`;
  drawSide();
  if (OFF.prefs.viewMode === 'board') drawOfficeBoard();
}

function drawOfficeBoard() {
  const s = OFF.snap, el = $('#office-board');
  if (!s || !el) return;
  const st = s.stats || {};
  const depts = s.departments || [];
  const runs = s.ceoRuns || [];
  const execs = s.toolExecutions || [];
  const tasks = s.activeTasks || [];
  const tests = s.quality?.tests || [];

  el.innerHTML = `
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:10px;margin-bottom:14px">
      <div class="card" style="padding:10px"><div class="small muted">Đang làm việc</div><div style="font-size:20px;font-weight:700">${st.workingAgents ?? 0}/${st.presentAgents ?? 0} AI</div></div>
      <div class="card" style="padding:10px"><div class="small muted">Dự án hoạt động</div><div style="font-size:20px;font-weight:700">${st.activeProjects ?? 0}</div></div>
      <div class="card" style="padding:10px"><div class="small muted">Nhiệm vụ</div><div style="font-size:15px;font-weight:700">${st.doneTasks ?? 0} xong · ${st.pendingTasks ?? 0} chờ · ${st.failedTasks ?? 0} lỗi</div></div>
      <div class="card" style="padding:10px"><div class="small muted">Chờ phê duyệt / Lỗi</div><div style="font-size:15px;font-weight:700">${s.pending?.approvals ?? 0} duyệt · ${s.quality?.openBugs ?? 0} bug</div></div>
      <div class="card" style="padding:10px"><div class="small muted">Tổng chi phí API</div><div style="font-size:20px;font-weight:700">$${Number(st.totalCostUsd || 0).toFixed(4)}</div></div>
    </div>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:12px">
      <div class="card">
        <h2 style="margin-top:0">Phòng ban chuyên môn (${depts.length})</h2>
        ${depts.map((d) => `<div style="padding:6px 0;border-bottom:1px dashed var(--line)">
          <b>${esc(d.name)}</b> <span class="pill">${(d.roles || []).filter((r) => r.enabled).length} vai trò</span>
          <div class="small muted">${(d.roles || []).filter((r) => r.enabled).map((r) => esc(r.name)).join(' · ')}</div>
        </div>`).join('') || '<div class="small muted">Chưa có phòng ban.</div>'}
      </div>
      <div class="card">
        <h2 style="margin-top:0">Điều phối Mây CEO (${runs.length})</h2>
        ${runs.map((r) => `<div style="padding:6px 0;border-bottom:1px dashed var(--line)">
          <div class="row spread"><b>${esc(r.goal.slice(0, 60))}${r.goal.length > 60 ? '…' : ''}</b><span class="pill ${r.status === 'done' ? 'ok' : r.status === 'partial' ? 'err' : ''}">${esc(r.status)}</span></div>
          <div class="small muted">Tiến độ thật: ${r.doneSteps}/${r.totalSteps} bước · ${esc(r.complexity)} · ${fmtTime(r.updated_at)}</div>
        </div>`).join('') || '<div class="small muted">Chưa có phiên Mây CEO nào.</div>'}
      </div>
      <div class="card">
        <h2 style="margin-top:0">Nhiệm vụ đang xử lý (${tasks.length})</h2>
        ${tasks.slice(0, 8).map((t) => `<div style="padding:6px 0;border-bottom:1px dashed var(--line)">
          <div class="row spread"><span class="mono">${esc(t.key)}</span><span class="pill">${esc(t.status)}</span></div>
          <div class="small">${esc(t.title)}</div>
          <div class="small muted">${esc(t.project)}${t.executor_id ? ` · ${esc(agentName(t.executor_id))}` : ''}</div>
        </div>`).join('') || '<div class="small muted">Không có nhiệm vụ đang mở.</div>'}
      </div>
      <div class="card">
        <h2 style="margin-top:0">Kiểm thử &amp; Công cụ gần đây</h2>
        ${tests.slice(0, 4).map((t) => `<div class="small" style="padding:4px 0;border-bottom:1px dashed var(--line)">
          <span class="pill ${t.passed ? 'ok' : 'err'}">${t.passed ? 'ĐẠT' : 'LỖI'}</span> <span class="mono">${esc(t.command)}</span>
        </div>`).join('')}
        ${execs.slice(0, 5).map((ex) => `<div class="small" style="padding:4px 0;border-bottom:1px dashed var(--line)">
          <span class="pill ${ex.status === 'ok' ? 'ok' : 'err'}">${esc(ex.status)}</span> <span class="mono">${esc(ex.tool_id)}</span> · ${ex.duration_ms}ms
        </div>`).join('')}
        ${!tests.length && !execs.length ? '<div class="small muted">Chưa có lượt kiểm thử hoặc chạy công cụ nào.</div>' : ''}
      </div>
      <div class="card">
        <h2 style="margin-top:0">Ngân sách, Bảo mật &amp; Rollback</h2>
        <div class="small" style="margin-bottom:8px">
          Chi tiêu hôm nay: <b>$${Number(s.security?.todaySpendUsd || 0).toFixed(4)}</b> / Giới hạn ngày: <b>$${s.security?.budget?.dailyLimitUsd ?? 10}</b> · Mỗi lượt: <b>$${s.security?.budget?.perRunLimitUsd ?? 2}</b>
        </div>
        <form id="sec-budget-form" class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
          <input name="dailyLimitUsd" type="number" step="0.5" min="0" value="${s.security?.budget?.dailyLimitUsd ?? 10}" style="width:90px" title="Giới hạn ngày ($)">
          <input name="perRunLimitUsd" type="number" step="0.5" min="0" value="${s.security?.budget?.perRunLimitUsd ?? 2}" style="width:90px" title="Giới hạn mỗi lượt ($)">
          <button type="submit" class="primary small">Lưu ngân sách</button>
          <button type="button" id="sec-snap-btn" class="ghost small">+ Tạo Snapshot</button>
        </form>
        <div class="small muted">Bản khôi phục gần đây (${(s.security?.snapshots || []).length}):</div>
        ${(s.security?.snapshots || []).map((sn) => `<div class="row spread small" style="padding:4px 0;border-bottom:1px dashed var(--line)">
          <span class="mono">${esc(sn.name)}</span>
          <button type="button" class="ghost small" data-sec-rollback="${esc(sn.name)}">Khôi phục</button>
        </div>`).join('') || '<div class="small muted">Chưa có snapshot nào.</div>'}
      </div>
    </div>`;
  $('#sec-budget-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    await api('PUT', '/api/security/budget', { dailyLimitUsd: Number(fd.get('dailyLimitUsd')), perRunLimitUsd: Number(fd.get('perRunLimitUsd')) });
    toast('Đã cập nhật giới hạn ngân sách');
    officeLive();
  });
  $('#sec-snap-btn')?.addEventListener('click', async () => {
    const r = await api('POST', '/api/security/snapshots', { label: 'office' });
    toast(`Đã tạo snapshot: ${r.file}`);
    officeLive();
  });
  el.querySelectorAll('[data-sec-rollback]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm(`Khôi phục dữ liệu từ ${btn.dataset.secRollback}?`)) return;
      await api('POST', '/api/security/rollback', { file: btn.dataset.secRollback });
      toast('Đã khôi phục dữ liệu từ snapshot');
      officeLive();
    });
  });
}

function drawSide() {
  const s = OFF.snap; if (!s || !$('#roster')) return;
  const connected = s.agents.filter((a) => a.enabled && a.status === 'connected');
  connected.sort((a, b) => Number(b.state === 'working') - Number(a.state === 'working'));
  $('#roster').innerHTML = connected.map((a) => {
    const full = AGENTS.find((x) => x.id === a.id);
    const qb = quotaShort(full?.quota);
    return `<div class="roster-item" data-agent="${esc(a.id)}">
    ${av(a.id, 34)}<div style="min-width:0"><div class="nm"><span class="dot ${a.state}"></span> ${esc(a.name)}</div><div class="lb">${esc(a.label)}</div>
    ${qb ? `<div class="lb">${qb}</div>` : ''}
    ${a.project ? `<div class="lb">Dự án: <a href="#/project/${a.project.id}">${esc(a.project.title)}</a></div>` : ''}</div></div>`;
  }).join('')
    || '<div class="small muted">Chưa có AI nào kết nối thành công.</div>';
  $('#feed').innerHTML = s.messages.length ? s.messages.map((m, i) => `<div class="f" data-msg="${i}"><b>${esc(agentName(m.from))}</b>${m.to ? ` → ${esc(agentName(m.to === 'general' ? 'all' : m.to))}` : ''} <span class="muted">${fmtShort(m.at)}${m.task ? ` · ${esc(m.task)}` : ''}</span><div>${esc(String(m.content).slice(0, 160))}${String(m.content).length > 160 ? '…' : ''}</div></div>`).join('')
    : '<div class="muted small">Chưa có trao đổi nào trong 10 phút qua.</div>';
  $('#roster').onclick = (e) => { const r = e.target.closest('[data-agent]'); if (r && !e.target.closest('a')) { OFF.sel = { type: 'agent', id: r.dataset.agent }; drawSide(); } };
  $('#feed').onclick = (e) => { const r = e.target.closest('[data-msg]'); if (r) { OFF.sel = { type: 'msg', m: s.messages[r.dataset.msg] }; drawSide(); } };
  $('#odetail').hidden = !OFF.sel;
  $('#odetail').innerHTML = OFF.sel ? `<button class="ghost office-detail-close" data-act="unsel" aria-label="Đóng chi tiết">Đóng</button>${detailHtml()}` : '';
  $('#office-quick-chat')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const aid = e.currentTarget.dataset.aid;
    const inp = e.currentTarget.querySelector('input[name="text"]');
    const text = (inp?.value || '').trim();
    if (!text) return;
    await act(e.submitter, async () => {
      await api('POST', '/api/chat', { channel: `agent:${aid}`, text, agentId: aid });
      inp.value = '';
    }, `Đã gửi tin tới ${agentName(aid)} — mở Chat riêng để xem phản hồi`, false);
  });
}

function detailHtml() {
  const s = OFF.snap, sel = OFF.sel;
  if (!sel) {
    const projects = s.projects;
    return `<h2>Tổng quan hôm nay</h2><div class="small muted">Bấm vào nhân vật hoặc phòng để xem chi tiết công việc thật.</div>
      <div class="kpis" style="grid-template-columns:repeat(3,1fr);margin-top:10px"><div class="kpi"><span>Dự án mở</span><b>${projects.length}</b></div><div class="kpi"><span>Chờ bạn</span><b>${s.pending.approvals + s.pending.handoffs}</b></div><div class="kpi"><span>Lỗi mở</span><b>${s.quality.openBugs}</b></div></div>
      ${projects.slice(0, 5).map((p) => `<div class="row spread small" style="margin-top:8px"><a href="#/project/${p.id}">${esc(p.title)}</a>${pill(p.status)}</div>`).join('')}`;
  }
  if (sel.type === 'msg') {
    const m = sel.m;
    return `<h2>${av(m.from, 30)} ${esc(agentName(m.from))}</h2><div class="small muted">${m.to ? `Gửi ${esc(agentName(m.to === 'general' ? 'all' : m.to))} · ` : ''}${esc(m.type)} · ${fmtTime(m.at)}${m.task ? ` · ${esc(m.task)}` : ''}</div>
      <pre>${esc(m.content)}</pre>${m.projectId ? `<a class="small" href="#/project/${m.projectId}/chat">Xem toàn bộ trao đổi của dự án →</a>` : m.channel ? `<a class="small" href="#/${m.channel === 'council' ? 'council' : `chat/${m.channel}`}">Mở kênh chat →</a>` : ''}`;
  }
  if (sel.type === 'agent') {
    const a = s.agents.find((x) => x.id === sel.id); const full = AGENTS.find((x) => x.id === sel.id);
    if (!a) return '';
    const m = full?.metrics;
    const tasks = s.activeTasks.filter((t) => t.executor_id === a.id || t.reviewer_id === a.id);
    return `<h2>${av(a.id, 40)} ${esc(a.name)}</h2><div class="row">${pill(a.state)}${pill(a.status)}</div>${full ? accountLine(full) : ''}${full ? quotaBox(full) : ''}
      <p class="small" style="margin:8px 0">${esc(a.label)}${a.since ? ` · từ ${fmtShort(a.since)}` : ''}</p>
      ${a.task ? `<div class="small">Nhiệm vụ: <b>${esc(a.task.key)}</b> ${esc(a.task.title)}</div>` : ''}${a.project ? `<div class="small">Dự án: <a href="#/project/${a.project.id}">${esc(a.project.title)}</a></div>` : ''}
      ${m ? `<div class="kpis" style="grid-template-columns:repeat(3,1fr);margin-top:10px"><div class="kpi"><span>Hoàn thành</span><b>${pct(m.completionRate)}</b></div><div class="kpi"><span>Đạt lần đầu</span><b>${pct(m.firstPassRate)}</b></div><div class="kpi"><span>Lượt gọi</span><b>${m.runs}</b></div></div>` : ''}
      ${tasks.length ? `<h3 style="margin-top:10px">Việc được giao</h3>${tasks.map((t) => `<div class="small"><a href="#/project/${esc(t.projectId)}/tasks">${esc(t.key)} ${esc(t.title)}</a> ${pill(t.status)} <span class="muted">(${t.executor_id === a.id ? 'thực hiện' : 'kiểm tra'})</span></div>`).join('')}` : ''}
      ${a.usable && full?.kind !== 'manual' ? `<form id="office-quick-chat" data-aid="${esc(a.id)}" class="row" style="margin-top:10px;flex-wrap:nowrap"><input name="text" placeholder="Nhắn nhanh cho ${esc(a.name)}…" required><button class="primary">Gửi</button></form>` : ''}
      <div class="row" style="margin-top:12px">${a.usable ? `<a class="btn" href="#/chat/agent:${esc(a.id)}">Chat riêng</a>` : ''}${full?.kind !== 'manual' ? `<button type="button" data-act="test" data-id="${esc(a.id)}">Kiểm tra kết nối</button>` : ''}<a class="btn" href="#/agents">Hồ sơ năng lực</a><button class="ghost" data-act="unsel">Đóng</button></div>`;
  }
  // phòng
  const room = sel.id, name = s.rooms[room] || room;
  const here = s.agents.filter((a) => a.room === room);
  let extra = '';
  if (room === 'testing') extra = `<h3 style="margin-top:10px">Kiểm thử gần nhất</h3>${s.quality.tests.map((t) => `<div class="small">${t.passed ? pill('done', 'ĐẠT') : pill('blocked', 'KHÔNG ĐẠT')} <span class="mono">${esc(t.command)}</span> · ${esc(t.task_key || t.project || '')}</div>`).join('') || '<div class="small muted">Chưa có.</div>'}
    <h3 style="margin-top:10px">Kiểm tra độc lập</h3>${s.quality.reviews.map((r) => `<div class="small">${who(r.reviewer_id)} ${pill(r.verdict === 'accept' ? 'approved' : 'rejected')} ${esc(r.task_key || '')} — ${esc(String(r.summary).slice(0, 120))}</div>`).join('') || '<div class="small muted">Chưa có.</div>'}`;
  else if (room === 'library') extra = `<h3 style="margin-top:10px">Bài học & quyết định đã ghi nhớ</h3>${s.lessons.map((l) => `<div class="small"><b>${esc(l.title)}</b> — ${esc(String(l.content).slice(0, 140))}</div>`).join('') || '<div class="small muted">Chưa có bài học nào.</div>'}`;
  else if (room === 'director') extra = `<h3 style="margin-top:10px">Dự án đang mở</h3>${s.projects.map((p) => `<div class="small row spread"><span>${esc(p.title)} · trưởng nhóm ${esc(agentName(p.leader_id))}</span>${pill(p.status)}</div>`).join('') || '<div class="small muted">Không có.</div>'}`;
  else if (room === 'meeting') extra = `<h3 style="margin-top:10px">Phản biện / phân xử gần đây</h3>${s.messages.filter((m) => ['critique', 'ruling', 'plan_review'].includes(m.type)).map((m) => `<div class="small"><b>${esc(agentName(m.from))}</b>: ${esc(String(m.content).slice(0, 140))}</div>`).join('') || '<div class="small muted">Không có cuộc họp nào trong 10 phút qua.</div>'}`;
  else if (room === 'lounge') extra = '<div class="small muted" style="margin-top:8px">Phòng nghỉ: AI rảnh hoặc đang tạm nghỉ do hết hạn mức.</div>';
  else extra = `<h3 style="margin-top:10px">Việc đang làm ở đây</h3>${here.filter((a) => a.task).map((a) => `<div class="small">${who(a.id)} ${esc(a.task.key)} ${esc(a.task.title)}</div>`).join('') || '<div class="small muted">Không có ai đang làm việc ở phòng này.</div>'}`;
  return `<h2>${esc(name)}</h2><div class="small muted">${here.length ? `${here.length} AI đang ở đây` : 'Phòng trống'}</div>
    ${here.map((a) => `<div class="small" style="margin-top:6px">${who(a.id)} — ${esc(a.label)}</div>`).join('')}${extra}
    <div class="row" style="margin-top:12px"><button class="ghost" data-act="unsel">Đóng</button></div>`;
}

// =====================================================================================
// CHAT + HỘI ĐỒNG
// =====================================================================================
let CHAT_TOPICS = [['accounting', 'Kế toán'], ['documentation', 'Tài liệu'], ['life', 'Đời sống'],
  ['coding', 'Lập trình'], ['testing', 'Kiểm thử'], ['research', 'Nghiên cứu'], ['creative', 'Sáng tạo']];
function syncTopicsMeta(list) {
  if (!Array.isArray(list) || !list.length) return;
  CHAT_TOPICS = list.map((t) => [t.key, t.label]);
}
api('GET', '/api/chat-topics-meta').then(syncTopicsMeta).catch(() => {});

async function openMessageTopicPicker(msgId, channel) {
  try { syncTopicsMeta(await api('GET', '/api/chat-topics-meta')); } catch {}
  const msg = CHAT_MSGS.get(msgId);
  const currentKeys = new Set(msg?.meta?.topics || []);
  let dlg = $('#topic-picker-dlg');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'topic-picker-dlg';
    document.body.appendChild(dlg);
  }
  const snippet = String(msg?.content || '').replace(/\s+/g, ' ').slice(0, 110);
  dlg.innerHTML = `<div style="min-width:min(420px,86vw);max-width:500px">
    <div class="row spread" style="margin-bottom:8px"><h3 style="margin:0">Phân loại lĩnh vực cho tin nhắn</h3><button type="button" class="ghost small" id="tp-close">×</button></div>
    ${snippet ? `<div class="small muted" style="margin-bottom:10px;padding:6px 8px;border-radius:8px;background:var(--panel2)">"${esc(snippet)}${(msg?.content?.length || 0) > 110 ? '…' : ''}"</div>` : ''}
    <div class="small" style="font-weight:700;margin-bottom:6px">Chọn lĩnh vực có sẵn (bấm để lưu ngay):</div>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:12px" id="tp-existing">
      ${CHAT_TOPICS.map(([k, lb]) => `<button type="button" class="${currentKeys.has(k) ? 'primary' : 'ghost'} small" data-pick-topic="${esc(k)}">${esc(lb)}</button>`).join('')}
    </div>
    <div style="border-top:1px dashed var(--line);padding-top:10px">
      <div class="small" style="font-weight:700;margin-bottom:6px">Hoặc tạo nhóm lĩnh vực mới &amp; gắn ngay:</div>
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <input id="tp-new-label" placeholder="Tên lĩnh vực mới (vd: Vận tải, Xây dựng…)" style="flex:1;min-width:170px">
        <input id="tp-new-kw" placeholder="Từ khóa (tùy chọn, ngăn dấu phẩy)" style="flex:1;min-width:170px">
        <button type="button" class="primary small" id="tp-create-btn">Tạo &amp; gắn</button>
      </div>
    </div>
  </div>`;
  const apply = async (payload) => {
    try {
      const res = await api('PATCH', `/api/chat-messages/${msgId}/topic`, payload);
      if (res?.defs) syncTopicsMeta(res.defs);
      dlg.close();
      toast(`Đã gắn lĩnh vực: ${topicLabel(res.topic)}`);
      if (channel?.startsWith('thread:')) {
        CHAT_THREADS = await api('GET', '/api/chat-threads').catch(() => CHAT_THREADS);
        const tl = $('#thread-list');
        if (tl) tl.innerHTML = renderThreadList(CHAT_THREADS, channel, $('#thread-search')?.value || '');
      }
      await chatLive({ type: 'chat', channel });
    } catch (e) { toast(`Lỗi: ${e.message}`); }
  };
  dlg.querySelector('#tp-close').onclick = () => dlg.close();
  dlg.querySelector('#tp-existing').onclick = (e) => {
    const b = e.target.closest('[data-pick-topic]');
    if (b) apply({ topicKey: b.dataset.pickTopic });
  };
  dlg.querySelector('#tp-create-btn').onclick = () => {
    const newLabel = dlg.querySelector('#tp-new-label').value.trim();
    const keywords = dlg.querySelector('#tp-new-kw').value.trim();
    if (!newLabel) { toast('Hãy nhập tên lĩnh vực mới'); return; }
    apply({ newLabel, keywords });
  };
  dlg.showModal();
}
const topicLabel = (k) => CHAT_TOPICS.find(([key]) => key === k)?.[1] || k;
const inTopic = (m, topic) => !topic || (m.meta?.topics || []).includes(topic);
function topicTagsHtml(topics = [], prefix = '') {
  const list = [...new Set((Array.isArray(topics) ? topics : []).filter((k) => k && k !== 'other'))];
  if (!list.length) return '';
  return `<span class="topic-tags">${prefix ? `<span class="muted">${prefix}</span>` : ''}${list.map((k) => `<span class="topic-tag" data-t="${esc(k)}">${esc(topicLabel(k))}</span>`).join('')}</span>`;
}
async function proposeUploadToSheets(rows, defaultLabel = 'Dữ liệu bảng') {
  if (!Array.isArray(rows) || !rows.length) { toast('Không có dòng dữ liệu để đẩy lên Google Sheets'); return; }
  // Tự gợi ý link Google Sheets gần nhất trong cuộc hội thoại hiện tại (hoặc lần đẩy gần nhất)
  let guessedUrl = store.get('last-sheets-url', '');
  for (const m of [...CHAT_MSGS.values()].reverse()) {
    const hit = /https:\/\/docs\.google\.com\/spreadsheets\/d\/[a-zA-Z0-9_-]{10,}[^\s)"]*/.exec(m.content || '');
    if (hit) { guessedUrl = hit[0]; break; }
  }
  const urlOrId = prompt(`Đẩy ${rows.length} dòng (${defaultLabel}) lên Google Sheets.\nDán link Google Sheets (hoặc mã spreadsheetId):`, guessedUrl);
  if (!urlOrId || !urlOrId.trim()) return;
  store.set('last-sheets-url', urlOrId.trim());
  const sheetName = prompt('Tên tab (sheet) cần ghi (ví dụ: Sheet1, Thanh toán 2026):', store.get('last-sheets-tab', 'Sheet1'));
  if (!sheetName || !sheetName.trim()) return;
  store.set('last-sheets-tab', sheetName.trim());
  try {
    await api('POST', '/api/integrations/sheets-upload', {
      urlOrId: urlOrId.trim(),
      sheetName: sheetName.trim(),
      mode: 'append',
      values: rows,
      summary: `Đẩy ${rows.length} dòng từ "${defaultLabel}" lên tab "${sheetName.trim()}"`,
    });
    toast(`Đã tạo phiếu xem trước (${rows.length} dòng) trong mục Phê duyệt! Mở Phê duyệt để kiểm tra & ghi lên Google Sheets.`);
  } catch (e) {
    toast(`Lỗi đẩy lên Google Sheets: ${e.message}`);
  }
}
const dayKey = (t) => { const d = new Date(t); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
function dayLabel(t) {
  const d = new Date(t), today = new Date();
  const diff = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()) - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000);
  if (diff === 0) return 'Hôm nay';
  if (diff === 1) return 'Hôm qua';
  return d.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
}
// Hội đồng: chỉ hiện tin của cuộc họp đang chọn ('legacy' = tin cũ không thuộc cuộc họp nào).
const inDebate = (m, sel) => (sel === 'legacy' ? !m.meta?.debateId : !!sel && m.meta?.debateId === sel);
let CHAT_MSGS = new Map();
function chatLogHtml(msgs, channel) {
  CHAT_MSGS = new Map(msgs.map((m) => [m.id, m]));
  if (!msgs.length) return `<div class="empty">${channel === 'council' ? 'Đặt một chủ đề cần quyết định — các AI thuộc mô hình khác nhau tranh luận qua 5 vòng, chủ tọa tổng kết; kết luận có việc cần làm sẽ chờ bạn duyệt để thành dự án.' : 'Chưa có tin nhắn.'}</div>`;
  let prevDay = '';
  const out = msgs.map((m) => {
    const dk = dayKey(m.created_at);
    const sep = dk !== prevDay ? `<div class="daysep"><span>${esc(dayLabel(m.created_at))}</span></div>` : '';
    prevDay = dk;
    return sep + bubbleHtml(m, channel);
  });
  const last = msgs[msgs.length - 1];
  if (last.author === 'user' && Date.now() - last.created_at < 10 * 60000) out.push('<div class="bubble sys">Đang chờ AI trả lời <span class="typing-dots"><span></span><span></span><span></span></span></div>');
  return out.join('');
}
function linkifyEscaped(escaped) {
  // Chỉ chuyển URL trần nằm ngoài thẻ HTML đã có (<a ...>...</a>, <code ...>...</code>).
  return escaped.replace(/(<a\b[^>]*>[\s\S]*?<\/a>|<code\b[^>]*>[\s\S]*?<\/code>)|(https?:\/\/[^\s<>"']+)/gi, (all, tag, url) => {
    if (tag) return tag;
    let clean = url, trail = '';
    while (/[.,;:!?)\]]$/.test(clean)) { trail = clean.slice(-1) + trail; clean = clean.slice(0, -1); }
    if (!/^https?:\/\/\S+/.test(clean)) return all;
    return `<a href="${clean}" target="_blank" rel="noopener noreferrer" class="chat-link">${clean}</a>${trail}`;
  });
}
const linkifyText = (raw) => linkifyEscaped(esc(raw));
function formatInlineMd(s) {
  const md = esc(s)
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" class="chat-link">$1</a>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<b>$1</b>')
    .replace(/`([^`\n]+)`/g, '<code class="mono">$1</code>');
  return linkifyEscaped(md);
}
function formatChatText(raw, isCouncil = false) {
  let text = String(raw ?? '').replace(/\r\n/g, '\n');
  if (isCouncil) text = text.replace(/\n*```json[\s\S]*?```\s*$/i, '').trim();
  const blocks = [];
  const stash = (html) => { const i = blocks.length; blocks.push(html); return `\u0000B${i}\u0000`; };
  text = text.replace(/```[\w-]*\n([\s\S]*?)```/g, (_, code) => stash(`<pre>${esc(code.trimEnd())}</pre>`));
  // Chuyển bảng Markdown (| a | b | + |---|---|) thành bảng HTML có kẻ khung rõ ràng.
  const lines = text.split('\n');
  const out = [];
  const splitRow = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
  const isSep = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)+\|?\s*$/.test(line);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].includes('|') && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = splitRow(lines[i]);
      const rows = [];
      i += 2;
      while (i < lines.length && lines[i].includes('|') && lines[i].trim()) { rows.push(splitRow(lines[i])); i++; }
      i--;
      out.push(stash(`<div class="tablewrap"><table class="md-table"><thead><tr>${head.map((c) => `<th>${formatInlineMd(c)}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${head.map((_, idx) => `<td>${formatInlineMd(r[idx] ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`));
    } else {
      out.push(lines[i]);
    }
  }
  const html = out.join('\n')
    .split('\n')
    .map((line) => (/^\u0000B\d+\u0000$/.test(line) ? line : formatInlineMd(line).replace(/^#{1,3}\s+(.+)$/, '<b>$1</b>')))
    .join('\n');
  return html.replace(/\u0000B(\d+)\u0000/g, (_, i) => blocks[Number(i)] || '');
}
function msgUsageHtml(m) {
  const u = m.meta?.usage;
  const q = m.meta?.quota;
  if (!u && !q) return '';
  const parts = [];
  if (u) {
    if (u.input != null && u.output != null) {
      parts.push(`Token: <b>${fmtTok(u.input)}</b> vào · <b>${fmtTok(u.output)}</b> ra (tổng ${fmtTok(u.total || (u.input + u.output))})`);
    } else if (u.output != null) {
      parts.push(`Token: <b>${fmtTok(u.output)}</b>`);
    } else if (u.input != null) {
      parts.push(`Token vào: <b>${fmtTok(u.input)}</b>`);
    }
  }
  if (m.meta?.costUsd) parts.push(`$${Number(m.meta.costUsd).toFixed(4)}`);
  if (q?.windows?.length) {
    const ws = q.windows.map((w) => {
      const p = Math.round(w.remainingPercent ?? 0);
      const color = p < 20 ? 'var(--bad)' : p < 50 ? 'var(--warn)' : 'var(--ok)';
      const tag = w.id === 'primary' ? '5h' : w.id === 'secondary' ? 'Tuần' : w.label;
      return `${esc(tag)} <b style="color:${color}">${w.resetPassed ? '100%' : `${p}%`}</b>`;
    }).join(' · ');
    parts.push(`Hạn mức còn lại: ${ws}`);
  } else if (q?.last5h?.runs) {
    parts.push(`5h qua: <b>${q.last5h.runs}</b> lượt${q.last5h.tokens ? ` (${fmtTok(q.last5h.tokens)})` : ''}`);
  }
  if (!parts.length) return '';
  return `<div class="small muted" style="margin-top:6px;padding-top:5px;border-top:1px dashed var(--line)">${parts.join(' · ')}</div>`;
}

function bubbleHtml(m, channel) {
  {
    if (m.author === 'user') {
      const rq = m.meta?.replyTo;
      const quoteHtml = rq ? `<div class="reply-quote" data-jump-msg="${esc(rq.id)}" title="Bấm để xem tin nhắn gốc"><b>↩ ${esc(rq.name || agentName(rq.author))}</b>: ${esc(rq.snippet || '')}</div>` : '';
      const mainTopic = m.meta?.manualTopic || m.meta?.primaryTopic || (m.meta?.topics || []).find((k) => k && k !== 'other');
      const msgTopics = mainTopic ? topicTagsHtml([mainTopic], 'Lĩnh vực: ') : '<span class="muted">Lĩnh vực:</span>';
      return `<div class="bubble me" data-mid="${m.id}">${m.meta?.via === 'zalo' ? '<div class="by">Bạn (qua Zalo)</div>' : m.meta?.phase === 'director' ? '<div class="by">Giám đốc can thiệp · đưa vào vòng kế tiếp</div>' : m.meta?.phase === 'topic' ? '<div class="by">Chủ đề tranh luận</div>' : ''}${quoteHtml}<span data-order-text>${linkifyText(m.content)}</span>${m.meta?.workspaceName ? `<div class="small">${m.meta.workspaceMode === 'propose' ? 'Đề xuất sửa' : 'Chỉ đọc'} · ${esc(m.meta.workspaceName)}</div>` : ''}<div class="msg-topic-note">${msgTopics} <button type="button" class="linkbtn" data-edit-topic="${m.id}" title="Đổi lĩnh vực hoặc tạo lĩnh vực mới cho tin nhắn này" style="margin-left:4px">✎ Sửa</button></div>${memoryNoteHtml(m.meta?.userMemoryIds, true)}<div class="small muted" style="text-align:right">${m.meta?.model ? `${esc(m.meta.model)} · ` : ''}${fmtShort(m.created_at)} · <button type="button" class="linkbtn" data-remember="${m.id}" title="Lưu thành điều cả đội AI ghi nhớ">Ghi nhớ</button> · <button type="button" class="linkbtn" data-act="del-msg" data-id="${m.id}" title="Xóa tin nhắn này">Xóa</button></div>
      ${channel === 'council' ? '' : m.projectId ? `<a href="#/project/${esc(m.projectId)}/tasks">Xem việc đã giao</a>` : `<button type="button" class="ghost small" data-work-order="${m.id}" data-order-agent="${esc(m.meta?.agentId || '')}">Giao việc</button>`}</div>`;
    }
    if (m.author === 'system') return m.meta?.phase === 'round' ? `<div class="daysep debate-round"><span>${esc(m.content)}</span></div>` : `<div class="bubble sys">${esc(m.content)} <button type="button" class="linkbtn" data-act="del-msg" data-id="${m.id}" title="Xóa dòng này" style="margin-left:6px">×</button></div>`;
    const verdict = m.meta?.phase === 'verdict';
    const conf = m.meta?.confidence ? ` · tin cậy: ${{ high: 'cao', medium: 'trung bình', low: 'thấp' }[m.meta.confidence] || m.meta.confidence}` : '';
    return `<div class="bubble ${verdict ? 'verdict' : ''} ${m.meta?.compareWinner ? 'cmp-win' : ''}" data-mid="${m.id}"><div class="by">${av(m.author, 22)} ${esc(agentName(m.author))}${m.meta?.compareWinner ? ' · <span class="pill ok">Câu trả lời tốt hơn</span>' : ''}${verdict ? ' · Kết luận của chủ tọa' : m.meta?.round ? ` · Vòng ${m.meta.round}${DEBATE_ROUND_NAMES[m.meta.round] ? ` – ${DEBATE_ROUND_NAMES[m.meta.round]}` : ''}` : m.meta?.via === 'handoff' ? ' · bán tự động' : ''}${m.meta?.family ? ` · ${esc(m.meta.family)}` : ''}${esc(conf)} <span style="margin-left:auto">${fmtShort(m.created_at)}</span></div>${formatChatText(m.content, channel === 'council')}${(m.meta?.images || []).map((n) => { const u = `/api/chat-images/${encodeURIComponent(n)}?token=${encodeURIComponent(TOKEN)}`; return `<div style="margin-top:8px"><a href="${u}" target="_blank" rel="noopener"><img src="${u}" alt="Ảnh do AI tạo" loading="lazy" style="max-width:100%;max-height:420px;border-radius:12px;display:block"></a><a class="small" href="${u}" download="anh-ai-hub${esc(n.slice(n.lastIndexOf('.')))}">Tải ảnh</a></div>`; }).join('')}${m.meta?.approvalId ? '<div><a href="#/inbox">Xem đề xuất trong Phê duyệt</a></div>' : ''}${(m.meta?.sheetApprovalIds || []).length ? `<div class="small" style="margin-top:6px;padding:6px 9px;border-radius:8px;background:var(--accent-soft)"><b>Đề xuất ghi Google Sheets đã sẵn sàng:</b> ${m.meta.sheetApprovalIds.map((id) => `<a href="#/inbox">Phê duyệt #${id}</a>`).join(' · ')}</div>` : ''}${(m.meta?.zaloPollApprovalIds || []).length ? `<div class="small" style="margin-top:6px;padding:6px 9px;border-radius:8px;background:var(--accent-soft)"><b>Đề xuất tạo bình chọn nhóm Zalo đã sẵn sàng:</b> ${m.meta.zaloPollApprovalIds.map((id) => `<a href="#/inbox">Phê duyệt #${id}</a>`).join(' · ')}</div>` : ''}${memoryNoteHtml(m.meta?.memoryIds, false)}${msgUsageHtml(m)}<div class="row bubble-tools">${channel !== 'council' ? `<button type="button" class="ghost small" data-reply-msg="${m.id}" title="Trả lời trực tiếp tin nhắn này của ${esc(agentName(m.author))}">Trả lời</button>` : ''}${window.Voice?.state().supported ? `<button type="button" class="ghost small speak-btn" data-speak="${m.id}" title="Đọc to phát biểu này">Nghe</button>` : ''}${m.meta?.compareId && !m.meta?.compareWinner ? `<button type="button" class="ghost small" data-act="cmp-vote" data-id="${m.id}" title="Chọn câu trả lời này tốt hơn (tự cộng điểm năng lực cho AI)">Chọn tốt hơn</button>` : ''}<button type="button" class="ghost small" data-remember="${m.id}" title="Lưu thành điều cả đội AI ghi nhớ">Ghi nhớ</button>${window.Docx ? `<button type="button" class="ghost small" data-act="export-docx" data-id="${m.id}" title="Tải câu trả lời này thành tệp Word (.docx)">Tải Word</button>` : ''}${/\|.+\|\s*\n\s*\|?\s*:?-{2,}/.test(m.content || '') ? `<button type="button" class="ghost small" data-act="export-csv" data-id="${m.id}" title="Xuất bảng trong tin nhắn này ra Excel (.csv)">Tải Excel</button><button type="button" class="ghost small" data-act="push-sheets" data-id="${m.id}" title="Đẩy bảng trong tin nhắn này lên Google Sheets (qua Phê duyệt)">+ Google Sheets</button>` : ''}<button type="button" class="ghost small" data-act="add-cal" data-id="${m.id}" title="Tạo sự kiện Google Calendar từ tin nhắn này">+ Lịch</button><button type="button" class="ghost small" data-act="del-msg" data-id="${m.id}" title="Xóa tin nhắn này">Xóa</button></div></div>`;
  }
}

let CHAT_THREADS = [];
function renderThreadList(threads, activeChannel, q = '') {
  const s = q.trim().toLowerCase();
  const list = s ? threads.filter((t) => t.title.toLowerCase().includes(s)) : threads;
  if (!list.length) return s ? '<div class="small muted" style="padding:6px 4px">Không tìm thấy hội thoại.</div>' : '';
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const t0 = startToday.getTime(), t7 = t0 - 6 * 86400000;
  const groups = [
    ['Hôm nay', list.filter((x) => x.updated_at >= t0)],
    ['7 ngày qua', list.filter((x) => x.updated_at < t0 && x.updated_at >= t7)],
    ['Cũ hơn', list.filter((x) => x.updated_at < t7)],
  ].filter(([, arr]) => arr.length);
  const fmtDm = (ts) => new Date(ts).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  return groups.map(([label, arr]) => `<div class="thread-grp">${esc(label)}</div>${arr.map((t) => {
    const ch = `thread:${t.id}`;
    return `<div class="thread-row ${ch === activeChannel ? 'on' : ''}">
      <a href="#/chat/${encodeURIComponent(ch)}" class="thread-link"><span class="thread-title">${esc(t.title)}</span><span class="small muted">${fmtDm(t.updated_at)} · ${t.count || 0} tin</span>${topicTagsHtml(t.topics)}</a>
      <button type="button" class="ghost thread-btn" data-th-ren="${esc(t.id)}" title="Đổi tên">✎</button>
      <button type="button" class="ghost thread-btn" data-th-del="${esc(t.id)}" title="Xóa">×</button>
    </div>`;
  }).join('')}`).join('');
}

const DEBATE_ROUND_NAMES = { 1: 'Quan điểm độc lập', 2: 'Phản biện', 3: 'Kiểm chứng', 4: 'Hoàn thiện phương án', 5: 'Tổng kết' };
const DEBATE_STATUS = { running: ['Đang họp', 'ok'], paused: ['Tạm dừng', 'warn'], interrupted: ['Bị gián đoạn', 'warn'], completed: ['Đã tổng kết', 'ok'], stopped: ['Đã dừng', ''], failed: ['Lỗi', 'bad'] };
let DEBATES = null;
const COUNCIL_SEL = () => $('#chatlog')?.dataset.debate || '';
// Danh sách cuộc họp bên trái: mỗi cuộc tranh luận một mục để xem lại riêng.
function renderDebateList(st, sel, q = '') {
  const k = q.trim().toLowerCase();
  const list = (st?.list || []).filter((d) => !k || d.topic.toLowerCase().includes(k) || (d.recommended || '').toLowerCase().includes(k));
  const startToday = new Date(); startToday.setHours(0, 0, 0, 0);
  const t0 = startToday.getTime(), t7 = t0 - 6 * 86400000;
  const groups = [['Hôm nay', list.filter((x) => x.created_at >= t0)], ['7 ngày qua', list.filter((x) => x.created_at < t0 && x.created_at >= t7)], ['Cũ hơn', list.filter((x) => x.created_at < t7)]].filter(([, a]) => a.length);
  const fmtDm = (ts) => new Date(ts).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  const rows = groups.map(([label, arr]) => `<div class="thread-grp">${esc(label)}</div>${arr.map((d) => {
    const [stLabel, cls] = DEBATE_STATUS[d.status] || [d.status, ''];
    const live = ['running', 'paused'].includes(d.status);
    return `<div class="thread-row ${d.id === sel ? 'on' : ''}">
      <a href="#/council/${esc(d.id)}" class="thread-link" title="${esc(d.topic)}${d.recommended ? `\nKết luận: ${esc(d.recommended)}` : ''}"><span class="thread-title">${esc(d.topic)}</span>
        <span class="small muted"><span class="pill ${cls}" style="font-size:10.5px;padding:0 6px">${esc(stLabel)}</span> ${fmtDm(d.created_at)} · ${d.mode === 'quick' ? '3' : '5'} vòng · ${d.entries || 0} phát biểu</span>${topicTagsHtml(d.topics)}</a>
      ${live ? '' : `<button type="button" class="ghost thread-btn" data-debate-del="${esc(d.id)}" title="Xóa cuộc họp">×</button>`}</div>`;
  }).join('')}`).join('');
  return (rows || (k ? '<div class="small muted" style="padding:6px 4px">Không tìm thấy cuộc họp.</div>' : '<div class="small muted" style="padding:6px 4px">Chưa có cuộc họp nào.</div>'))
    + (st?.legacy && !k ? `<div class="thread-grp">Trước khi có phòng tranh luận</div><div class="thread-row ${sel === 'legacy' ? 'on' : ''}"><a href="#/council/legacy" class="thread-link"><span class="thread-title">Hội đồng cũ (1 vòng)</span><span class="small muted">${st.legacy} tin</span></a></div>` : '');
}
async function refreshCouncilSide() {
  DEBATES = await api('GET', '/api/debates').catch(() => DEBATES);
  const el = $('#debate-list'); if (el) el.innerHTML = renderDebateList(DEBATES, COUNCIL_SEL(), $('#debate-search')?.value || '');
}
const MIC_SVG = '<svg class="debate-mic" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M8 21h8"/></svg>';
function speakerDockHtml(channel, msgs = [], debate = null) {
  const isCouncil = channel === 'council';
  const voiceSt = window.Voice?.state();
  const voiceCur = voiceSt?.current && !voiceSt.paused ? voiceSt.current : null;
  const speakingAuthor = voiceCur?.author || null;
  const lastByMember = new Map();
  let lastSpeakerId = null;
  for (const m of msgs) {
    if (m.author && m.author !== 'user' && m.author !== 'system') {
      lastByMember.set(m.author, m);
      lastSpeakerId = m.author;
    }
  }
  let members = [];
  if (isCouncil && debate?.members?.length) {
    members = debate.members.map((m) => ({ id: m.id, name: m.name, family: m.family, isChair: debate.chair === m.id }));
  } else if (channel.startsWith('agent:')) {
    const id = channel.slice(6);
    const a = AGENTS.find((x) => x.id === id);
    if (a) members = [{ id: a.id, name: a.name, family: a.providerLabel || '' }];
  } else {
    // Chat chung / Hội thoại / Hội đồng mới: hiện các AI đang hoạt động (ưu tiên AI vừa trả lời lên đầu).
    const pool = AGENTS.filter((a) => a.enabled && a.kind !== 'manual' && (a.kind !== 'api' || a.usable));
    const seen = new Set();
    const ordered = [];
    if (lastSpeakerId) {
      const lastA = pool.find((x) => x.id === lastSpeakerId);
      if (lastA) { ordered.push(lastA); seen.add(lastA.id); }
    }
    for (const a of pool) {
      if (!seen.has(a.id) && (lastByMember.has(a.id) || a.usable)) { ordered.push(a); seen.add(a.id); }
    }
    members = ordered.slice(0, 4).map((a) => ({ id: a.id, name: a.name, family: a.model || a.providerLabel || '' }));
  }
  const waiting = msgs.length && msgs[msgs.length - 1]?.author === 'user' && Date.now() - msgs[msgs.length - 1].created_at < 10 * 60000;
  const cards = members.map((mem) => {
    const full = AGENTS.find((x) => x.id === mem.id);
    const isSpeaking = speakingAuthor === mem.id;
    const lastMsg = lastByMember.get(mem.id);
    const isLatest = !speakingAuthor && lastSpeakerId === mem.id;
    const isThinking = waiting && (isLatest || members.length === 1);
    const stateCls = isSpeaking ? 'speaking' : isThinking ? 'thinking active' : isLatest ? 'active' : '';
    let bubbleTxt = '';
    if (isSpeaking && voiceCur?.text) {
      bubbleTxt = `"${esc(String(voiceCur.text).slice(0, 100))}${voiceCur.text.length > 100 ? '…' : ''}"`;
    } else if (isThinking) {
      bubbleTxt = '<span class="muted">Đang suy nghĩ &amp; chuẩn bị trả lời <span class="typing-dots"><span></span><span></span><span></span></span></span>';
    } else if (lastMsg) {
      const clean = String(lastMsg.content || '').replace(/```[\s\S]*?```/g, '').replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim();
      bubbleTxt = `"${esc(clean.slice(0, 95))}${clean.length > 95 ? '…' : ''}"`;
    } else if (isCouncil) {
      bubbleTxt = '<span class="muted">Sẵn sàng phát biểu khi cuộc họp bắt đầu</span>';
    } else {
      bubbleTxt = '<span class="muted">Sẵn sàng trò chuyện — gõ @' + esc(mem.id) + ' để gọi</span>';
    }
    const statusTag = isSpeaking
      ? '<span class="eq-bars" aria-label="Đang nói"><i></i><i></i><i></i></span>'
      : isLatest ? '<span class="pill acc" style="font-size:10px;padding:1px 6px">Đang phát biểu</span>' : '';
    const qLine = quotaShort(full?.quota);
    const fig = full && window.Office?.speakerAvatar ? window.Office.speakerAvatar(full, 128, 104) : av(mem.id, 54);
    return `<div class="debate-seat ${stateCls}" data-stage-agent="${esc(mem.id)}" title="Bấm để nghe lại phát biểu gần nhất của ${esc(mem.name)}">
      <div class="debate-speech" data-stage-bubble="${esc(mem.id)}">${bubbleTxt}</div>
      <div class="spk-stage-fig">${fig}</div>
      <div class="debate-podium">${MIC_SVG}<span>${esc(mem.name)}</span>${statusTag}</div>
      <div class="small muted">${mem.isChair ? '<span class="pill warn" style="font-size:10px;padding:1px 6px">Chủ tọa</span> ' : ''}${qLine || esc(mem.family || '')}</div>
    </div>`;
  }).join('');
  return `<div class="row spread" style="margin-bottom:2px"><b style="font-size:13.5px">${isCouncil ? 'Bàn phát biểu Hội đồng' : 'Nhân vật đang trao đổi'}</b><span class="small muted">${members.length} AI</span></div>
    <div class="debate-stage-grid" id="debate-stage">${cards || '<div class="small muted">Chưa có AI nào sẵn sàng.</div>'}</div>`;
}

async function debatePanelHtml(sel = COUNCIL_SEL(), msgs = null) {
  const st = DEBATES || await api('GET', '/api/debates').catch(() => null);
  if (!st) return '';
  const d = sel && !['new', 'legacy'].includes(sel) ? await api('GET', `/api/debates/${encodeURIComponent(sel)}`).catch(() => null) : null;
  const usable = AGENTS.filter((a) => a.usable && a.kind !== 'manual' && (st.allowApi || a.kind !== 'api'));
  const intro = `<div class="small muted">Mỗi <b>mô hình</b> một ghế (2 tài khoản ChatGPT = 1 mô hình), cần ít nhất 2 mô hình khác nhau. AI dạng API ${st.allowApi ? 'được phép tham gia' : 'không tham gia (bật trong Cài đặt)'}. Đang khả dụng: ${usable.map((a) => esc(a.name)).join(', ') || 'chưa có'}.</div>`;
  if (sel === 'legacy') return `<div class="card debate-panel"><div class="small muted">Các câu hỏi Hội đồng 1 vòng trước khi có phòng tranh luận — chỉ để xem lại.</div></div>`;
  if (!d) return `<div class="card debate-panel">${st.active ? `<div class="small">Đang có cuộc họp: <a href="#/council/${esc(st.active.id)}">${esc(st.active.topic.slice(0, 100))}</a> — chờ xong hoặc kết thúc rồi mới mở cuộc mới.</div>` : '<div><b>Cuộc họp mới</b> — gõ chủ đề cần quyết định ở ô dưới.</div>'}${intro}</div>`;
  const [label, cls] = DEBATE_STATUS[d.status] || [d.status, ''];
  const total = d.rounds.length;
  const idx = d.rounds.findIndex((r) => r.n === d.round) + 1;
  const live = ['running', 'paused'].includes(d.status);
  const btn = (a, t, primary) => `<button type="button" class="${primary ? 'primary ' : ''}small" data-debate-act="${a}" data-debate-id="${esc(d.id)}">${t}</button>`;
  const stageMsgs = msgs || [...CHAT_MSGS.values()].filter((m) => m.meta?.debateId === d.id);
  return `<div class="card debate-panel" data-debate="${esc(d.id)}">
    <div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><span class="pill ${cls}">${label}</span><b style="flex:1">${esc(d.topic.length > 120 ? d.topic.slice(0, 120) + '…' : d.topic)}</b>${topicTagsHtml(d.topics, 'Lĩnh vực: ')}
      <span class="small muted">${d.round ? `Vòng ${Math.max(idx, 1)}/${total}${DEBATE_ROUND_NAMES[d.round] ? ` – ${DEBATE_ROUND_NAMES[d.round]}` : ''}` : 'Chuẩn bị'}</span></div>
    <div class="debate-steps">${d.rounds.map((r) => `<span class="${r.n < d.round || d.status === 'completed' ? 'done' : r.n === d.round && live ? 'on' : ''}">${r.n}. ${esc(r.name)}</span>`).join('')}</div>
    <div class="small">Thành viên: ${d.members.map((m) => `${esc(m.name)} <span class="muted">[${esc(m.family)}${m.model ? ` · ${esc(m.model)}` : ''}]</span>`).join(', ')}${d.chair ? ` · Chủ tọa: <b>${esc(agentName(d.chair))}</b>` : ''}</div>
    ${d.error && d.status !== 'completed' ? `<div class="small" style="color:var(--warn)">${esc(d.error)}</div>` : ''}
    ${d.approval_id ? `<div class="small">Kết luận có việc cần làm → <a href="#/inbox">Phê duyệt #${d.approval_id}</a>${d.project_id ? ` · <a href="#/project/${esc(d.project_id)}">Mở dự án</a>` : ''}</div>` : ''}
    <div class="row" style="gap:6px;margin-top:6px">
      ${d.status === 'running' ? btn('pause', 'Tạm dừng') : ''}${['paused', 'interrupted'].includes(d.status) ? btn('resume', 'Tiếp tục', true) : ''}
      ${live ? btn('summarize', 'Tổng kết ngay') + btn('stop', 'Kết thúc') : ''}
      ${btn('export-md', 'Xuất biên bản .md')}${btn('export-txt', 'Xuất .txt')}</div>
    ${live ? '<div class="small muted">Đang họp: tin nhắn bạn gửi là ý kiến của Giám đốc, được đưa vào vòng kế tiếp.</div>' : intro}</div>`;
}
function setupDebatePanel() {
  $('#new-debate')?.addEventListener('click', () => { location.hash = '#/council/new'; });
  $('#debate-search')?.addEventListener('input', (e) => { const el = $('#debate-list'); if (el) el.innerHTML = renderDebateList(DEBATES, COUNCIL_SEL(), e.target.value); });
  $('#debate-list')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-debate-del]'); if (!b) return;
    if (!confirm('Xóa cuộc họp này cùng toàn bộ phát biểu? Không khôi phục được.')) return;
    const id = b.dataset.debateDel;
    act(b, async () => { await api('DELETE', `/api/debates/${encodeURIComponent(id)}`); if (COUNCIL_SEL() === id) location.hash = '#/council/new'; else refreshCouncilSide(); }, 'Đã xóa cuộc họp', false);
  });
  $('#debate-panel')?.addEventListener('click', (e) => {
    const seat = e.target.closest('[data-stage-agent]');
    if (seat) {
      const aid = seat.dataset.stageAgent;
      const last = [...CHAT_MSGS.values()].filter((m) => m.author === aid).pop();
      if (last && window.Voice?.state().supported) Voice.replay(speakItem(last));
      else if (last) toast(`${agentName(aid)}: ${String(last.content).slice(0, 90)}…`);
      return;
    }
    const b = e.target.closest('[data-debate-act]'); if (!b) return;
    const id = b.dataset.debateId; const a = b.dataset.debateAct;
    if (a.startsWith('export-')) {
      act(b, async () => {
        const r = await api('GET', `/api/debates/${encodeURIComponent(id)}/export?format=${a.slice(7)}`);
        const url = URL.createObjectURL(new Blob([r.content], { type: 'text/plain;charset=utf-8' }));
        const link = Object.assign(document.createElement('a'), { href: url, download: r.filename }); link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, null, false);
      return;
    }
    if (a === 'stop' && !confirm('Kết thúc cuộc họp mà không tổng kết?')) return;
    act(b, () => api('POST', `/api/debates/${encodeURIComponent(id)}/${a}`), null, false);
  });
}
async function refreshDebatePanel() { await refreshCouncilSide(); const el = $('#debate-panel'); if (el) el.innerHTML = await debatePanelHtml(); }

// ---------- Giọng nói (web/voice.js) ----------
const SPOKEN = { channel: '', last: 0 };
let voiceListListener;
const speakItem = (m) => ({ id: m.id, author: m.author, name: agentName(m.author), text: m.content });
// Chỉ đọc phát biểu MỚI của AI sau khi mở kênh — không đọc lại cả lịch sử.
function autoSpeak(msgs, channel) {
  const maxId = msgs.reduce((x, m) => Math.max(x, m.id), 0);
  if (SPOKEN.channel !== channel) { SPOKEN.channel = channel; SPOKEN.last = maxId; return; }
  const fresh = msgs.filter((m) => m.id > SPOKEN.last && m.author !== 'user' && m.author !== 'system');
  SPOKEN.last = Math.max(SPOKEN.last, maxId);
  if (window.Voice?.prefs.auto) for (const m of fresh) Voice.enqueue(speakItem(m));
}
function voiceSettingsHtml() {
  if (!window.Voice) return '';
  const st = Voice.state();
  if (!st.supported) return '<details id="voice-settings"><summary>Giọng đọc</summary><div class="small muted">Trình duyệt này không hỗ trợ đọc to. Dùng Chrome hoặc Edge.</div></details>';
  const vi = Voice.viVoices(); const p = st.prefs;
  const opts = (vi.length ? vi : Voice.voices()).map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === p.voiceURI ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('');
  return `<details id="voice-settings"><summary>Giọng đọc${p.auto ? ' · tự đọc' : ''}</summary>
    <div class="voice-form">
      <label class="row" style="gap:6px"><input type="checkbox" id="v-auto" style="width:auto" ${p.auto ? 'checked' : ''}> Tự đọc phát biểu mới của AI (lần lượt từng AI)</label>
      <label>Giọng ưu tiên <select id="v-voice"><option value="">Tự phân giọng tiếng Việt cho từng AI</option>${opts}</select></label>
      ${vi.length ? '' : '<div class="small" style="color:var(--warn)">Máy chưa có giọng tiếng Việt — Windows: Cài đặt → Thời gian và ngôn ngữ → Giọng nói → Thêm giọng (Tiếng Việt). Edge có sẵn giọng tiếng Việt trực tuyến.</div>'}
      <label>Tốc độ <input type="range" id="v-rate" min="0.6" max="1.8" step="0.1" value="${p.rate}"></label>
      <label>Âm lượng <input type="range" id="v-volume" min="0" max="1" step="0.1" value="${p.volume}"></label>
      <label>AI nghe thử <select id="v-preview-agent">${AGENTS.filter((a) => a.enabled).map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}</select></label>
      <label>Giọng riêng cho AI đang chọn <select id="v-agent-voice"></select></label>
      <div class="small muted" id="v-agent-profile"></div>
      <div class="row" style="gap:6px"><button type="button" id="v-test">Nghe thử</button>
        ${['chatgpt','codex-2'].every((id) => AGENTS.some((a) => a.id === id && a.enabled)) ? '<button type="button" id="v-compare">So sánh hai ChatGPT</button>' : ''}
        <button type="button" id="v-stop">Dừng đọc</button></div>
      <div class="small muted">Đọc bằng giọng có sẵn của trình duyệt, không gửi âm thanh ra ngoài. Điện thoại cần chạm một lần để mở âm thanh.</div>
    </div></details>`;
}
let voiceStageUnsub = null;
function setupVoice(log, input) {
  if (!window.Voice) return;
  voiceStageUnsub?.();
  voiceStageUnsub = Voice.onChange((s) => {
    const stage = $('#debate-stage');
    if (!stage) return;
    const cur = s.current && !s.paused ? s.current : null;
    stage.querySelectorAll('.debate-seat').forEach((el) => {
      const isSpk = cur && el.dataset.stageAgent === cur.author;
      el.classList.toggle('speaking', !!isSpk);
      const pod = el.querySelector('.debate-podium');
      const oldEq = pod?.querySelector('.eq-bars');
      if (isSpk && pod && !oldEq) pod.insertAdjacentHTML('beforeend', '<span class="eq-bars" aria-label="Đang nói"><i></i><i></i><i></i></span>');
      if (!isSpk && oldEq) oldEq.remove();
      if (isSpk && cur.text) {
        const b = el.querySelector('[data-stage-bubble]');
        if (b) {
          b.textContent = `"${cur.text.slice(0, 95)}${cur.text.length > 95 ? '…' : ''}"`;
          b.dataset.speakMid = cur.id ? String(cur.id) : '';
          b.style.cursor = 'pointer';
          b.title = 'Bấm để nhảy tới chỗ AI đang nói';
        }
      }
    });
  });
  const jumpToVoiceMsg = (id) => {
    if (!id) return;
    const target = log.querySelector(`[data-mid="${CSS.escape(String(id))}"]`);
    if (!target) { toast('Không tìm thấy tin nhắn đang đọc trong cuộc trò chuyện hiện tại'); return; }
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const prevOutline = target.style.outline;
    const prevShadow = target.style.boxShadow;
    target.style.outline = '2px solid var(--acc)';
    target.style.boxShadow = '0 0 0 4px rgba(192, 100, 60, 0.18)';
    setTimeout(() => { target.style.outline = prevOutline; target.style.boxShadow = prevShadow; }, 2200);
  };
  if (window._aihubVoiceLocateHandler) window.removeEventListener('aihub:voice-locate', window._aihubVoiceLocateHandler);
  window._aihubVoiceLocateHandler = (ev) => jumpToVoiceMsg(ev?.detail?.id);
  window.addEventListener('aihub:voice-locate', window._aihubVoiceLocateHandler);
  $('#debate-stage')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-stage-bubble]');
    if (b?.dataset?.speakMid) jumpToVoiceMsg(b.dataset.speakMid);
  });
  Voice.setAuthors(AGENTS.map((a) => a.id));
  Voice.mountBar();
  SPOKEN.channel = ''; autoSpeak([...CHAT_MSGS.values()], log.dataset.channel);
  log.addEventListener('click', (e) => {
    const b = e.target.closest('[data-speak]'); if (!b) return;
    const m = CHAT_MSGS.get(Number(b.dataset.speak)); if (m) Voice.replay(speakItem(m));
  });
  $('#v-auto')?.addEventListener('change', (e) => Voice.setPrefs({ auto: e.target.checked }));
  const refreshProfile = () => {
    const author = $('#v-preview-agent')?.value;
    const select = $('#v-agent-voice');
    if (!select) return;
    const profile = Voice.voiceProfile(author);
    const current = Voice.prefs.authorVoices?.[author] || '';
    const preferred = Voice.viVoices();
    const choices = preferred.length ? preferred : Voice.voices();
    select.innerHTML = '<option value="">Tự phân giọng</option>' + choices.map((v) =>
      `<option value="${esc(v.voiceURI)}" ${v.voiceURI === current ? 'selected' : ''}>${esc(v.name)} (${esc(v.lang)})</option>`).join('');
    $('#v-agent-profile').textContent = `${profile.voice?.name || 'Giọng mặc định của trình duyệt'} · tốc độ ${profile.rate.toFixed(2)}×`;
  };
  refreshProfile();
  voiceListListener?.abort();
  voiceListListener = new AbortController();
  window.speechSynthesis?.addEventListener('voiceschanged', refreshProfile, { signal: voiceListListener.signal });
  $('#v-preview-agent')?.addEventListener('change', refreshProfile);
  $('#v-agent-voice')?.addEventListener('change', (e) => {
    Voice.setAuthorVoice($('#v-preview-agent').value, e.target.value);
    refreshProfile();
  });
  $('#v-voice')?.addEventListener('change', (e) => { Voice.setPrefs({ voiceURI: e.target.value }); refreshProfile(); });
  $('#v-rate')?.addEventListener('change', (e) => { Voice.setPrefs({ rate: Number(e.target.value) }); refreshProfile(); });
  $('#v-volume')?.addEventListener('change', (e) => Voice.setPrefs({ volume: Number(e.target.value) }));
  $('#v-test')?.addEventListener('click', () => {
    const author = $('#v-preview-agent').value || 'system';
    Voice.replay({ id: 'test', author, name: agentName(author), text: 'Xin chào. Đây là giọng đọc tiếng Việt của AI Hub.' });
  });
  $('#v-compare')?.addEventListener('click', () => {
    const sample = 'Xin chào. Tôi đang đọc cùng một câu để bạn so sánh hai giọng.';
    const comparison = (author) => ({ id: `compare:${author}`, author, name: agentName(author), text: sample });
    Voice.stop();
    Voice.enqueue(comparison('chatgpt'));
    Voice.enqueue(comparison('codex-2'));
  });
  $('#v-stop')?.addEventListener('click', () => Voice.stop());
  const mic = $('#mic-btn');
  if (mic) {
    let base = '';
    mic.onclick = () => {
      try {
        base = input.value ? input.value.replace(/\s*$/, ' ') : '';
        Voice.listen({
          onText: (fin, interim) => { input.value = base + fin + interim; input.oninput?.(); },
          onState: (s, msg) => { mic.setAttribute('aria-pressed', String(s === 'start')); mic.textContent = s === 'start' ? 'Đang nghe… (bấm để dừng)' : 'Micro'; if (msg) toast(msg); },
        });
      } catch (e) { toast(e.message); }
    };
  }
}

// =====================================================================================
// GHI NHỚ: điều cả đội AI nhớ qua các cuộc trò chuyện (AI đề xuất, bạn chọn có nhớ hay không)
// =====================================================================================
let MEMS = new Map();
let MEMORY_STATE = null;
async function loadMemories() {
  MEMORY_STATE = await api('GET', '/api/memories').catch(() => MEMORY_STATE);
  MEMS = new Map((MEMORY_STATE?.items || []).map((x) => [x.id, x]));
  return MEMORY_STATE;
}
// Thẻ dưới tin nhắn: AI đề xuất (chờ chọn) hoặc đã ghi nhớ.
function memoryNoteHtml(ids, mine) {
  const rows = (ids || []).map((id) => MEMS.get(id)).filter((x) => x && x.status !== 'dismissed');
  if (!rows.length) return '';
  return `<div class="memnote ${mine ? 'me' : ''}">${rows.map((x) => x.status === 'pending'
    ? `<div class="memrow"><span>${icon('memory')} <b>Đề xuất ghi nhớ:</b> ${esc(x.content)}</span><span class="row" style="gap:4px"><button type="button" class="small primary" data-mem="${x.id}" data-mem-set="active">Nhớ</button><button type="button" class="small" data-mem="${x.id}" data-mem-set="dismissed">Bỏ qua</button></span></div>`
    : `<div class="memrow done">${icon('memory')} ${x.status === 'active' ? 'Đã ghi nhớ' : 'Ghi nhớ (đang tắt)'}: ${esc(x.content)}</div>`).join('')}</div>`;
}
// Bấm "Ghi nhớ" / "Nhớ" / "Bỏ qua" ở bất kỳ đâu.
function setupMemoryClicks(rootEl) {
  rootEl?.addEventListener('click', (e) => {
    const set = e.target.closest('[data-mem-set]');
    if (set) { act(set, () => api('PATCH', `/api/memories/${set.dataset.mem}`, { status: set.dataset.memSet }), set.dataset.memSet === 'active' ? 'Đã ghi nhớ' : 'Đã bỏ qua', false); return; }
    const b = e.target.closest('[data-remember]'); if (!b) return;
    const m = CHAT_MSGS.get(Number(b.dataset.remember));
    const draft = (m?.content || '').replace(/\n*```[\s\S]*?```/g, ' ').replace(/[*#>`]/g, '').replace(/\s+/g, ' ').trim().slice(0, 300);
    const text = prompt('Điều cả đội AI cần ghi nhớ (sửa cho gọn, tối đa 300 ký tự):', draft);
    if (!text || !text.trim()) return;
    act(b, () => api('POST', '/api/memories', { content: text.trim(), sourceChannel: $('#chatlog')?.dataset.channel || null, sourceMessageId: m?.id || null }), 'Đã ghi nhớ — các AI sẽ dùng điều này từ lượt sau', false);
  });
}
const MEM_MODES = [['ask', 'Hỏi tôi trước', 'AI đề xuất điều đáng nhớ, bạn chọn Nhớ hoặc Bỏ qua'], ['auto', 'Tự ghi nhớ', 'AI tự lưu điều đáng nhớ; bạn xem, sửa, tắt hoặc xóa ở đây'], ['off', 'Không tự ghi nhớ', 'AI không đề xuất; chỉ lưu khi bạn bấm Ghi nhớ hoặc nói “hãy nhớ…”']];
const MEM_ORIGIN = { user: 'Bạn lưu', ai: 'AI đề xuất' };
async function viewMemory() {
  const st = await loadMemories();
  const q = MEMORY_Q;
  const items = (st.items || []).filter((x) => !q || x.content.toLowerCase().includes(q.toLowerCase()));
  const group = (status) => items.filter((x) => x.status === status);
  const row = (x) => `<div class="memitem ${x.status}" data-id="${x.id}">
      <div class="memtext" data-mem-text="${x.id}">${esc(x.content)}</div>
      <div class="small muted">${MEM_ORIGIN[x.origin] || x.origin}${x.agent_id ? ` (${esc(agentName(x.agent_id))})` : ''} · ${fmtShort(x.updated_at)}${x.source_channel ? ` · <a href="#/${x.source_channel === 'council' ? 'council' : `chat/${encodeURIComponent(x.source_channel)}`}">từ cuộc trò chuyện</a>` : ''}</div>
      <div class="row" style="gap:6px;margin-top:6px">
        ${x.status === 'pending' ? `<button class="primary small" data-mem="${x.id}" data-mem-set="active">Nhớ</button><button class="small" data-mem="${x.id}" data-mem-set="dismissed">Bỏ qua</button>` : ''}
        ${x.status === 'active' ? `<button class="small" data-mem="${x.id}" data-mem-set="disabled" title="Giữ lại nhưng AI không dùng">Tắt</button>` : ''}
        ${x.status === 'disabled' ? `<button class="small" data-mem="${x.id}" data-mem-set="active">Bật lại</button>` : ''}
        <button class="small" data-mem-edit="${x.id}">Sửa</button><button class="small danger" data-mem-del="${x.id}">Xóa</button></div></div>`;
  const section = (title, list, hint, extraBtn = '') => list.length ? `<div class="card"><div class="row spread" style="gap:8px;flex-wrap:wrap"><h2 style="margin:0">${title} <span class="small muted">(${list.length})</span></h2>${extraBtn}</div>${hint ? `<p class="small muted">${hint}</p>` : ''}<div class="memlist">${list.map(row).join('')}</div></div>` : '';
  return `<h1>Ghi nhớ</h1><p class="sub">Những điều cả đội AI nhớ qua các cuộc trò chuyện — đưa vào Chat và Hội đồng AI ở mọi lượt sau. Không lưu mật khẩu, API key hay số tài khoản.</p>
  <div class="card"><h2>Cách ghi nhớ</h2><div class="memmodes">${MEM_MODES.map(([k, t, d]) => `<label class="memmode ${st.mode === k ? 'on' : ''}"><input type="radio" name="memmode" value="${k}" ${st.mode === k ? 'checked' : ''}><b>${t}</b><span class="small muted">${d}</span></label>`).join('')}</div>
    <p class="small muted" style="margin-top:8px">Trong Chat, nói “hãy nhớ …”, “từ nay …” hoặc bấm <b>Ghi nhớ</b> dưới một tin để lưu ngay.</p></div>
  <div class="card"><h2>Thêm ghi nhớ</h2><form id="memadd" class="row" style="gap:8px;flex-wrap:nowrap"><input name="content" maxlength="300" required placeholder="Vd: Báo cáo gửi tôi luôn viết tiếng Việt, có bảng tổng hợp ở đầu"><button class="primary">Lưu</button></form>
    <input type="search" id="memq" value="${esc(q)}" placeholder="Tìm trong ghi nhớ…" style="margin-top:10px"></div>
  ${section('AI đề xuất — chờ bạn chọn', group('pending'), 'Chọn Nhớ để cả đội dùng từ lượt sau, hoặc Bỏ qua.', `<button type="button" class="small danger" data-act="mem-clear-pending">Xóa tất cả đề xuất (${group('pending').length})</button>`)}
  ${section('Đang ghi nhớ', group('active'), `Đang đưa ${group('active').length} điều vào lời nhắc của AI (tối đa 30 điều mới nhất).`)}
  ${section('Đã tắt', group('disabled'), 'Giữ lại để xem, AI không dùng.')}
  ${items.length ? '' : `<div class="card empty">${q ? 'Không tìm thấy ghi nhớ.' : 'Chưa có ghi nhớ nào. Trò chuyện trong Chat — AI sẽ đề xuất điều đáng nhớ, hoặc bạn tự thêm ở trên.'}</div>`}`;
}
let MEMORY_Q = '';
function memoryAfter() {
  const main = $('#main');
  setupMemoryClicks(main);
  main.querySelectorAll('input[name="memmode"]').forEach((r) => r.addEventListener('change', () => act(r, () => api('PUT', '/api/memory-mode', { mode: r.value }), 'Đã đổi cách ghi nhớ')));
  $('#memadd')?.addEventListener('submit', (e) => { e.preventDefault(); const c = new FormData(e.target).get('content'); act(e.submitter, () => api('POST', '/api/memories', { content: c }), 'Đã ghi nhớ'); });
  $('#memq')?.addEventListener('input', (e) => { MEMORY_Q = e.target.value; clearTimeout(memoryAfter.t); memoryAfter.t = setTimeout(async () => { await render(); const i = $('#memq'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 300); });
  if (!main._memBound) {
    main._memBound = true;
    main.addEventListener('click', (e) => {
      const ed = e.target.closest('[data-mem-edit]');
      if (ed) { const x = MEMS.get(Number(ed.dataset.memEdit)); const t = prompt('Sửa ghi nhớ:', x?.content || ''); if (t && t.trim()) act(ed, () => api('PATCH', `/api/memories/${ed.dataset.memEdit}`, { content: t.trim() }), 'Đã sửa'); return; }
      const del = e.target.closest('[data-mem-del]');
      if (del && confirm('Xóa hẳn ghi nhớ này? Không khôi phục được.')) act(del, () => api('DELETE', `/api/memories/${del.dataset.memDel}`), 'Đã xóa');
    });
  }
}
async function memoryLive(ev) { if (ev.type === 'memory' && !isTyping()) render(); }

async function chatHtml(channel, topic = '', debateSel = '') {
  await loadMemories();
  if (channel !== 'general') topic = '';
  const isCouncil = channel === 'council';
  if (isCouncil) {
    DEBATES = await api('GET', '/api/debates').catch(() => null);
    if (!debateSel) debateSel = DEBATES?.active?.id || 'new';
  }
  const [all, threads, tpls] = await Promise.all([
    api('GET', `/api/chat/${encodeURIComponent(channel)}`),
    isCouncil ? Promise.resolve([]) : api('GET', '/api/chat-threads').catch(() => []),
    isCouncil ? Promise.resolve([]) : api('GET', '/api/templates').catch(() => []),
  ]);
  CHAT_THREADS = threads || [];
  TEMPLATES = tpls || [];
  const msgs = isCouncil ? all.filter((m) => inDebate(m, debateSel)) : all.filter((m) => inTopic(m, topic));
  // Mục lĩnh vực của Chat chung: số câu hỏi + lần gần nhất, mục có tin mới nhất lên trên.
  const sections = channel === 'general' ? CHAT_TOPICS.map(([key, label]) => {
    const asks = all.filter((m) => m.author === 'user' && inTopic(m, key));
    return { key, label, n: asks.length, last: asks.at(-1)?.created_at || 0 };
  }).filter((x) => x.n).sort((a, b) => b.last - a.last) : [];
  const agentId = channel.startsWith('agent:') ? channel.slice(6) : null;
  const threadId = channel.startsWith('thread:') ? channel.slice(7) : null;
  const curThread = threadId && CHAT_THREADS.find((x) => x.id === threadId);
  const a = agentId && AGENTS.find((x) => x.id === agentId);
  const canChatAgent = (a) => !!(a && a.enabled && a.kind !== 'manual' && (a.kind !== 'api' || a.usable));
const chans = [['general', 'Chat chung', true], ...AGENTS.filter(canChatAgent).map((x) => [`agent:${x.id}`, x.name, x.usable])];
  const curDebate = isCouncil && DEBATES?.list.find((d) => d.id === debateSel);
  const title = isCouncil ? (curDebate ? curDebate.topic.slice(0, 140) : debateSel === 'legacy' ? 'Hội đồng cũ' : 'Cuộc họp mới') : curThread ? curThread.title : threadId ? 'Hội thoại mới' : agentId ? `Chat riêng với ${a?.name || agentId}` : topic ? `Chat chung · ${topicLabel(topic)}` : 'Chat chung của đội';
  const hint = isCouncil ? 'Phòng tranh luận 5 vòng: độc lập → phản biện → kiểm chứng → hoàn thiện → chủ tọa tổng kết theo bằng chứng, không theo số đông.'
    : threadId ? 'Hội thoại riêng theo chủ đề này — lịch sử tách biệt với các hội thoại khác. Gõ @id để gọi AI đích danh.'
    : agentId ? (a?.usable ? `${esc(a.providerLabel)} · trả lời bằng lời gọi thật` : `${esc(a?.name || agentId)} chưa kết nối — sẽ không có câu trả lời.`)
      : `${topic ? `Chỉ hiện tin thuộc mục ${esc(topicLabel(topic))}; AI chỉ đọc lịch sử của mục này. ` : 'Tin nhắn tự xếp vào các mục lĩnh vực bên trái. '}Gõ @id (vd @claude, @chatgpt) để gọi đích danh; không thì bộ điều phối chọn AI phù hợp nhất.`;
  return `<h1>${isCouncil ? 'Hội đồng AI' : 'Chat'}</h1><p class="sub">${isCouncil ? 'Dùng cho quyết định quan trọng: kiến trúc, lựa chọn công nghệ, tranh chấp.' : 'Chia hội thoại theo từng nội dung riêng biệt, tự đặt tên theo câu hỏi đầu tiên.'}</p>
  <div class="chatwrap">
    ${isCouncil ? `<div class="card chanlist">
      <button type="button" class="primary" id="new-debate" style="width:100%;justify-content:center;margin-bottom:8px">+ Cuộc họp mới</button>
      <input type="search" id="debate-search" placeholder="Tìm cuộc họp…" style="padding:5px 9px;font-size:12.5px;margin-bottom:8px">
      <div id="debate-list">${renderDebateList(DEBATES, debateSel)}</div>
      <div style="height:1px;background:var(--line);margin:8px 0"></div>
      <a href="#/chat/general">${icon('chat')}<span>Về Chat chung</span></a></div>` : `<div class="card chanlist">
      <button type="button" class="primary" id="new-thread" style="width:100%;justify-content:center;margin-bottom:8px">+ Hội thoại mới</button>
      <input type="search" id="thread-search" placeholder="Tìm hội thoại…" style="padding:5px 9px;font-size:12.5px;margin-bottom:8px">
      <div id="thread-list">${renderThreadList(CHAT_THREADS, channel)}</div>
      <div style="height:1px;background:var(--line);margin:8px 0"></div>
      ${chans.map(([c, n, on]) => `<a href="#/chat/${encodeURIComponent(c)}" class="${c === channel && !topic ? 'on' : ''}">${c === 'general' ? icon('chat') : av(c.slice(6), 26)}<span>${esc(n)}${c === 'general' && channel === 'general' ? ' <span class="small muted">(tất cả)</span>' : ''}</span><span class="st ${on ? 'on' : ''}"></span></a>${c === 'general' && sections.length ? `<div class="topiclist">${sections.map((x) => `<a href="#/chat/general/${x.key}" class="${x.key === topic ? 'on' : ''}"><span>${esc(x.label)}</span><span class="small muted">${x.n} · ${esc(dayLabel(x.last))}</span></a>`).join('')}</div>` : ''}`).join('')}
      <a href="#/council">${icon('council')}<span>Hội đồng AI</span></a></div>`}
    <div class="card chatbox"><header><div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><b id="chat-title">${esc(title)}</b>${topicTagsHtml(isCouncil ? curDebate?.topics : (curThread?.topics || (topic ? [topic] : [])), 'Lĩnh vực: ')}</div><div class="small muted">${hint}</div>
      <details id="chat-search"><summary>Tìm trong lịch sử</summary>
        <form id="chat-search-form" class="row"><label>Từ khóa <input name="query" required maxlength="200" type="search"></label><button>Tìm</button></form>
        <div id="chat-search-result" aria-live="polite"></div></details>
      <details id="chat-export"><summary>Xuất file</summary>
        <div class="row" style="gap:6px;padding:6px 0;flex-wrap:wrap">
          <button type="button" data-export="docx" class="primary">Word (.docx)</button><button type="button" data-export="md">Markdown (.md)</button><button type="button" data-export="txt">Văn bản (.txt)</button>
          <button type="button" data-export="json">Dữ liệu (.json)</button><button type="button" data-export="pdf">In / Lưu PDF</button></div>
        <div class="small muted">Xuất đúng những tin đang hiện trong khung này${topic ? ' (chỉ mục đang chọn)' : ''}. Tệp tạo ngay trên máy bạn, không gửi đi đâu.
          Cần cả lịch sử cũ hơn 200 tin gần nhất? <a href="/api/chat/${encodeURIComponent(channel)}/export?token=${encodeURIComponent(TOKEN)}" download>Tải toàn bộ lịch sử kênh (.json)</a></div></details>
      ${voiceSettingsHtml()}
      <details id="chat-topics"><summary>Lĩnh vực đã hỏi</summary>
        <label>Khoảng thời gian <select id="topic-days"><option value="7">7 ngày</option><option value="30" selected>30 ngày</option><option value="0">Tất cả</option></select></label>
        <div id="topic-results"></div></details></header>
      ${isCouncil ? `<div id="debate-panel">${await debatePanelHtml(debateSel, msgs)}</div>` : ''}
      <div class="chatlog" id="chatlog" data-channel="${esc(channel)}" data-topic="${esc(topic)}" data-debate="${esc(isCouncil ? debateSel : '')}">${chatLogHtml(msgs, channel)}</div>
      ${isCouncil ? '' : `<div id="chat-controls" class="chat-controls">
        ${agentId ? `<span>AI: ${esc(a?.name || agentId)}</span>` : `<label>Chọn AI <input id="chat-agent" list="chat-agents" placeholder="Tự động" autocomplete="off"></label>
        <datalist id="chat-agents">${AGENTS.filter((x) => x.kind !== 'manual' && (x.kind !== 'api' || (x.enabled && x.usable))).map((x) => `<option value="${esc(x.id)}">${esc(x.name)} · ${x.usable ? 'Khả dụng' : 'Chưa kết nối'}</option>`).join('')}</datalist>`}
        <label>Model <input id="chat-model" list="chat-models" placeholder="Mặc định của AI" autocomplete="off"></label><datalist id="chat-models"></datalist>
        ${agentId ? '' : '<label class="small" style="display:flex;align-items:center;gap:5px;cursor:pointer;margin:0" title="Gửi song song cho 2 AI khác nhau để so sánh"><input type="checkbox" id="chat-compare" style="width:auto"> So sánh 2 AI</label>'}
        <label class="small" style="display:flex;align-items:center;gap:5px;cursor:pointer;margin:0" title="Bỏ qua tải MCP/công cụ nặng khi hỏi đáp thường để trả lời nhanh & tiết kiệm token"><input type="checkbox" id="chat-fast" checked style="width:auto"> ⚡ Nhanh (ít token)</label>
        <button type="button" class="ghost small" id="tpl-manage-btn" title="Quản lý mẫu lệnh nhanh (gõ / trong ô Chat)">Mẫu lệnh /</button>
        <span id="chat-target" class="small muted"></span>
        <div id="chat-workspace" class="row"></div></div>`}
      <div id="chat-reply-bar" hidden></div>
      <div id="chat-attach-bar" class="attach-tray" hidden></div>
      <form class="chatform" id="chatf"><div id="mention-pop" class="mention-pop" hidden></div>${isCouncil ? '<select id="debate-mode" title="Chế độ tranh luận" style="width:auto"><option value="full">5 vòng</option><option value="quick">Nhanh (3 vòng)</option></select>' : ''}<button type="button" id="chat-attach-btn" class="ghost" title="Đính kèm nhiều tệp Excel (.xlsx), Word (.docx), PDF, ảnh (.png/.jpg), CSV, TXT… (hoặc kéo thả / dán ảnh Ctrl+V)">Đính kèm</button><input type="file" id="chat-upload-input" multiple accept=".xlsx,.docx,.pdf,.png,.jpg,.jpeg,.webp,.csv,.tsv,.txt,.md,.json,.log,.xml,.html,.js,.ts,.py,.sql" hidden>${window.Voice?.state().micSupported ? '<button type="button" id="mic-btn" class="ghost" title="Nói để nhập (tiếng Việt)" aria-pressed="false">Micro</button>' : ''}<textarea id="chatin" placeholder="${isCouncil ? (DEBATES?.active ? (DEBATES.active.id === debateSel ? 'Ý kiến của Giám đốc (có thể Ctrl+V dán ảnh hoặc kéo thả file)…' : 'Đang có cuộc họp khác — tin nhắn sẽ là ý kiến cho cuộc họp đang diễn ra…') : 'Chủ đề cho cuộc họp mới (có thể Ctrl+V dán ảnh hoặc kéo thả file)…') : 'Nhập tin nhắn… (gõ @ chọn AI, kéo thả file, Ctrl+V dán ảnh chụp màn hình, Enter để gửi)'}"></textarea><button class="primary">Gửi</button></form></div>
    <aside class="card speaker-dock" id="speaker-dock">${speakerDockHtml(channel, msgs, isCouncil && debateSel && !['new', 'legacy'].includes(debateSel) ? (DEBATES?.list || []).find((x) => x.id === debateSel) || DEBATES?.active : null)}</aside>
  </div><dialog id="work-order-dialog"></dialog>`;
}
function chatAfter() {
  const log = $('#chatlog'); log.scrollTop = log.scrollHeight;
  const channel = log.dataset.channel;
  const input = $('#chatin');
  const form = $('#chatf');
  const prefs = setupChatControls(channel);
  setupWorkOrder(log, channel, prefs);
  setupChatSearch(channel, prefs);
  setupChatTopics(channel);
  if (channel === 'council') setupDebatePanel();
  setupVoice(log, input);
  setupChatExport(channel);
  setupMemoryClicks(log);
  $('#speaker-dock')?.addEventListener('click', (e) => {
    const seat = e.target.closest('[data-stage-agent]');
    if (!seat) return;
    const aid = seat.dataset.stageAgent;
    const last = [...CHAT_MSGS.values()].filter((m) => m.author === aid).pop();
    if (last && window.Voice?.state().supported) Voice.replay(speakItem(last));
    else if (last) toast(`${agentName(aid)}: ${String(last.content).slice(0, 90)}…`);
    else if (channel !== 'council' && input) { input.value = `@${aid} ${input.value}`; input.focus(); input.oninput?.(); }
  });
  $('#new-thread')?.addEventListener('click', (e) => act(e.currentTarget, async () => {
    const t = await api('POST', '/api/chat-threads', {});
    location.hash = `#/chat/thread:${t.id}`;
  }, null, false));
  $('#thread-search')?.addEventListener('input', (e) => {
    const el = $('#thread-list');
    if (el) el.innerHTML = renderThreadList(CHAT_THREADS, channel, e.target.value);
  });
  $('#thread-list')?.addEventListener('click', (e) => {
    const ren = e.target.closest('[data-th-ren]');
    if (ren) {
      const id = ren.dataset.thRen;
      const cur = CHAT_THREADS.find((x) => x.id === id);
      const next = prompt('Tên mới cho hội thoại:', cur?.title || '');
      if (next && next.trim()) act(ren, () => api('PATCH', `/api/chat-threads/${encodeURIComponent(id)}`, { title: next.trim() }), 'Đã đổi tên');
      return;
    }
    const del = e.target.closest('[data-th-del]');
    if (del && confirm('Xóa toàn bộ hội thoại này?')) {
      const id = del.dataset.thDel;
      act(del, async () => {
        await api('DELETE', `/api/chat-threads/${encodeURIComponent(id)}`);
        if (channel === `thread:${id}`) location.hash = '#/chat/general';
      }, 'Đã xóa hội thoại');
    }
  });
  input.value = store.get(`chat-draft:${channel}`, '');
  const mentionKey = setupMentionPicker(input, $('#mention-pop'));
  input.oninput = () => { store.set(`chat-draft:${channel}`, input.value); mentionKey.refresh(); };
  let attachments = [];
  let replyTo = null;
  const replyBar = $('#chat-reply-bar');
  const renderReplyBar = () => {
    if (!replyBar) return;
    replyBar.hidden = !replyTo;
    replyBar.innerHTML = replyTo
      ? `<span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap"><b>↩ Trả lời ${esc(replyTo.name)}</b>: ${esc(replyTo.snippet)}</span><button type="button" class="linkbtn" id="chat-reply-rm" title="Hủy trả lời">×</button>`
      : '';
    $('#chat-reply-rm')?.addEventListener('click', () => { replyTo = null; renderReplyBar(); });
  };
  log.addEventListener('click', (e) => {
    const et = e.target.closest('[data-edit-topic]');
    if (et) {
      openMessageTopicPicker(Number(et.dataset.editTopic), channel);
      return;
    }
    const rb = e.target.closest('[data-reply-msg]');
    if (rb) {
      const m = CHAT_MSGS.get(Number(rb.dataset.replyMsg));
      if (!m) return;
      const clean = String(m.content || '').replace(/```[\s\S]*?```/g, '').replace(/[#*_`>]/g, '').replace(/\s+/g, ' ').trim();
      replyTo = { id: m.id, author: m.author, name: agentName(m.author), snippet: clean.slice(0, 140) + (clean.length > 140 ? '…' : '') };
      renderReplyBar();
      input.focus();
      return;
    }
    const jb = e.target.closest('[data-jump-msg]');
    if (jb) {
      const target = log.querySelector(`[data-mid="${jb.dataset.jumpMsg}"]`);
      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
        target.classList.add('flash-hi');
        setTimeout(() => target.classList.remove('flash-hi'), 1200);
      }
    }
  });
  const attachBar = $('#chat-attach-bar');
  const renderAttach = () => {
    if (!attachBar) return;
    attachBar.hidden = !attachments.length;
    attachBar.innerHTML = attachments.map((att, idx) => `<div class="attach-chip">
      ${att.previewUrl ? `<img class="attach-thumb" src="${att.previewUrl}" alt="">` : `<span class="attach-ico">${att.kind === 'xlsx' || att.kind === 'csv' ? '📊' : att.kind === 'pdf' ? '📄' : att.kind === 'docx' ? '📝' : '📎'}</span>`}
      <div class="attach-meta"><b>${esc(att.filename)}</b><span class="small muted">${Math.max(1, Math.round(att.size / 1024))} KB${att.rows?.length ? ` · ${att.rows.length} dòng` : ''}${att.truncated ? ' · rút gọn' : ''}</span></div>
      ${att.rows?.length ? `<button type="button" class="ghost small" data-att-sheets="${idx}" title="Đẩy bảng trong tệp này lên Google Sheets">+ Sheets</button>` : ''}
      <button type="button" class="linkbtn" data-att-rm="${idx}" title="Bỏ tệp này">×</button>
    </div>`).join('');
  };
  attachBar?.addEventListener('click', (e) => {
    const rm = e.target.closest('[data-att-rm]');
    if (rm) {
      const i = Number(rm.dataset.attRm);
      if (attachments[i]?.previewUrl) URL.revokeObjectURL(attachments[i].previewUrl);
      attachments.splice(i, 1);
      renderAttach();
      return;
    }
    const sh = e.target.closest('[data-att-sheets]');
    if (sh) {
      const att = attachments[Number(sh.dataset.attSheets)];
      if (att?.rows?.length) proposeUploadToSheets(att.rows, att.sheetName || att.filename);
    }
  });
  const uploadFiles = async (fileList) => {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    for (const file of files) {
      if (attachments.length >= 5) { toast('Tối đa 5 tệp đính kèm mỗi lượt gửi'); break; }
      if (file.size > 5_000_000) { toast(`Tệp ${file.name} vượt quá 5MB`); continue; }
      try {
        toast(`Đang đọc tệp ${file.name}…`);
        const buf = await file.arrayBuffer();
        let bin = '';
        const bytes = new Uint8Array(buf);
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        const res = await api('POST', '/api/chat-upload', { filename: file.name, base64: btoa(bin) });
        if (file.type?.startsWith('image/')) res.previewUrl = URL.createObjectURL(file);
        attachments.push(res);
        renderAttach();
        toast(`Đã đính kèm ${res.filename}`);
      } catch (e) { toast(`Lỗi đọc tệp ${file.name}: ${e.message}`); }
    }
  };
  $('#chat-attach-btn')?.addEventListener('click', () => $('#chat-upload-input')?.click());
  $('#chat-upload-input')?.addEventListener('change', (e) => { uploadFiles(e.target.files); e.target.value = ''; });
  // Kéo thả nhiều file & dán ảnh Ctrl+V vào khung Chat và Phòng tranh luận
  const chatBox = $('.chatbox');
  if (chatBox) {
    let dragDepth = 0;
    chatBox.addEventListener('dragenter', (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); dragDepth++; chatBox.classList.add('drag-over'); } });
    chatBox.addEventListener('dragover', (e) => { if (e.dataTransfer?.types?.includes('Files')) e.preventDefault(); });
    chatBox.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) chatBox.classList.remove('drag-over'); });
    chatBox.addEventListener('drop', (e) => {
      dragDepth = 0; chatBox.classList.remove('drag-over');
      if (e.dataTransfer?.files?.length) { e.preventDefault(); uploadFiles(e.dataTransfer.files); }
    });
    // Dán ảnh chụp màn hình trực tiếp bằng Ctrl+V
    input.addEventListener('paste', (e) => {
      const imgs = Array.from(e.clipboardData?.items || [])
        .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
        .map((it) => it.getAsFile()).filter(Boolean);
      if (imgs.length) {
        e.preventDefault();
        const named = imgs.map((f, idx) => new File([f], f.name && f.name !== 'image.png' ? f.name : `anh-dan-${Date.now()}${idx ? `-${idx}` : ''}.png`, { type: f.type }));
        uploadFiles(named);
      }
    });
  }
  const sendBtn = form.querySelector('button.primary');
  const send = async () => {
    const draft = input.value;
    let text = draft.trim();
    if (attachments.length) {
      const names = attachments.map((x) => x.filename).join(', ');
      const body = attachments.map((x) => `[Nội dung tệp đính kèm: ${x.filename}]\n${x.text}`).join('\n\n');
      text = `${text || `Hãy phân tích các tệp đính kèm: ${names}`}\n\n${body}`;
    }
    if (!text || sendBtn?.disabled) return;
    const options = prefs();
    if (options.workspaceMode === 'propose' && (!options.workspaceId || !options.file || !options.agentId)) {
      const missing = [];
      if (!options.workspaceId) missing.push('thư mục');
      if (!options.file) missing.push('tên tệp văn bản');
      if (!options.agentId) missing.push('AI cụ thể (không để Tự động)');
      $('#chat-workspace-help')?.focus();
      toast(`Chế độ Đề xuất sửa tệp đang thiếu: ${missing.join(', ')}. Hoặc chuyển sang "Chat chỉ đọc" để trò chuyện bình thường.`);
      return;
    }
    const topic = log.dataset.topic || undefined;
    const compare = !!(channel !== 'council' && !channel.startsWith('agent:') && $('#chat-compare')?.checked);
    const fast = $('#chat-fast') ? $('#chat-fast').checked : true;
    const replyAgent = replyTo && !options.agentId && !compare && !/(?:^|\s)@[\w-]+/.test(text) && AGENTS.some((x) => x.id === replyTo.author && x.usable && x.kind !== 'manual') ? replyTo.author : undefined;
    const result = await act(sendBtn, () => api('POST', '/api/chat', { channel, text, ...options, fast, ...(replyAgent ? { agentId: replyAgent } : {}), ...(replyTo ? { replyTo } : {}), compare, topic, ...(channel === 'council' ? { mode: $('#debate-mode')?.value || 'full' } : {}) }), null, false);
    if (!result) return;
    if (channel === 'council' && result.message) { toast(result.message); return; }
    if (input.value === draft) { input.value = ''; input.oninput(); }
    if (attachments.length) { attachments.forEach((x) => x.previewUrl && URL.revokeObjectURL(x.previewUrl)); attachments = []; renderAttach(); }
    if (replyTo) { replyTo = null; renderReplyBar(); }
    if (channel === 'council' && result.debateId && result.debateId !== log.dataset.debate) { location.hash = `#/council/${result.debateId}`; return; }
    if (channel.startsWith('thread:')) {
      CHAT_THREADS = await api('GET', '/api/chat-threads').catch(() => CHAT_THREADS);
      const tl = $('#thread-list');
      if (tl) tl.innerHTML = renderThreadList(CHAT_THREADS, channel, $('#thread-search')?.value || '');
      const cur = CHAT_THREADS.find((x) => `thread:${x.id}` === channel);
      if (cur) { const hb = $('.chatbox header b'); if (hb) hb.textContent = cur.title; }
    }
    chatLive({ type: 'chat', channel });
  };
  $('#tpl-manage-btn')?.addEventListener('click', () => openTemplateManager());
  $('#chatf').onsubmit = (e) => { e.preventDefault(); send(); };
  input.onkeydown = (e) => {
    if (mentionKey.onKey(e)) return;
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); send(); }
  };
}

function openTemplateManager() {
  const dlg = $('#work-order-dialog');
  if (!dlg) return;
  const draw = () => {
    dlg.innerHTML = `<div class="row spread"><h2 style="margin:0">Mẫu lệnh nhanh (gõ <span class="mono">/</span> trong ô Chat)</h2><button type="button" id="tpl-x">Đóng</button></div>
      <form id="tpl-form" style="margin-top:10px">
        <div class="grid" style="grid-template-columns:160px 1fr;gap:8px">
          <div><label>Mã lệnh (không dấu)</label><input name="slug" required placeholder="vd: baotien"></div>
          <div><label>Tên gợi nhớ</label><input name="title" required placeholder="vd: Kiểm tra tiền về hôm nay"></div>
        </div>
        <label>Nội dung mẫu tự động chèn</label><textarea name="content" required placeholder="Nội dung yêu cầu đầy đủ…"></textarea>
        <div class="row" style="margin-top:8px"><button class="primary">Lưu mẫu lệnh</button></div>
      </form>
      <div style="margin-top:12px;max-height:240px;overflow:auto">${TEMPLATES.map((t) => `<div class="row spread small" style="padding:6px 0;border-bottom:1px dashed var(--line)">
        <div style="min-width:0"><b class="mono">/${esc(t.slug)}</b> · <b>${esc(t.title)}</b><div class="muted">${esc(String(t.content).slice(0, 120))}${t.content.length > 120 ? '…' : ''}</div></div>
        <button type="button" class="danger small" data-tpl-del="${esc(t.id)}">Xóa</button></div>`).join('') || '<div class="small muted">Chưa có mẫu lệnh nào.</div>'}</div>`;
    dlg.querySelector('#tpl-x').onclick = () => dlg.close();
    dlg.querySelector('#tpl-form').onsubmit = async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      try {
        TEMPLATES = await api('POST', '/api/templates', { slug: f.get('slug'), title: f.get('title'), content: f.get('content') });
        toast('Đã lưu mẫu lệnh');
        draw();
      } catch (err) { toast(`Lỗi: ${err.message}`); }
    };
    dlg.querySelectorAll('[data-tpl-del]').forEach((b) => {
      b.onclick = async () => {
        await api('DELETE', `/api/templates/${encodeURIComponent(b.dataset.tplDel)}`);
        TEMPLATES = TEMPLATES.filter((x) => x.id !== b.dataset.tplDel);
        toast('Đã xóa mẫu lệnh');
        draw();
      };
    });
  };
  draw();
  dlg.showModal();
}

function setupMentionPicker(input, pop) {
  let mode = '', items = [], idx = 0, matchStart = -1, matchEnd = -1;
  const hide = () => { if (pop) pop.hidden = true; mode = ''; items = []; idx = 0; matchStart = -1; };
  const renderPop = () => {
    if (!pop || !items.length) { hide(); return; }
    if (mode === '/') {
      pop.innerHTML = items.map((t, i) => `<div class="mention-item ${i === idx ? 'on' : ''}" data-mi="${i}">
        <div style="min-width:0"><div style="font-weight:700;font-size:13px"><span class="mono">/${esc(t.slug)}</span> · ${esc(t.title)}</div>
        <div class="small muted">${esc(String(t.content).slice(0, 90))}${t.content.length > 90 ? '…' : ''}</div></div></div>`).join('');
    } else {
      pop.innerHTML = items.map((a, i) => {
        const q = quotaShort(a.quota);
        return `<div class="mention-item ${i === idx ? 'on' : ''}" data-mi="${i}">
          ${av(a.id, 26)}<div style="min-width:0"><div style="font-weight:700;font-size:13px">${esc(a.name)}</div>
          <div class="mono small muted">@${esc(a.id)}</div></div>
          <div class="mr">${q || (a.usable ? '<span style="color:var(--ok)">Sẵn sàng</span>' : 'Chưa sẵn sàng')}</div></div>`;
      }).join('');
    }
    pop.hidden = false;
    pop.querySelector('.mention-item.on')?.scrollIntoView({ block: 'nearest' });
  };
  const pick = (i) => {
    const it = items[i];
    if (!it || matchStart < 0) return;
    const before = input.value.slice(0, matchStart);
    const after = input.value.slice(matchEnd);
    const insert = mode === '/' ? it.content : `@${it.id} `;
    input.value = before + insert + after;
    const pos = before.length + insert.length;
    input.setSelectionRange(pos, pos);
    hide();
    input.focus();
    input.oninput?.();
  };
  const refresh = () => {
    if (!pop) return;
    const pos = input.selectionStart ?? input.value.length;
    const before = input.value.slice(0, pos);
    const ms = /(?:^|\s)\/([\w-]*)$/.exec(before);
    if (ms && TEMPLATES.length) {
      mode = '/';
      const q = ms[1].toLowerCase();
      matchStart = pos - ms[1].length - 1;
      matchEnd = pos;
      items = TEMPLATES.filter((t) => !q || t.slug.toLowerCase().includes(q) || t.title.toLowerCase().includes(q));
      idx = Math.min(idx, Math.max(0, items.length - 1));
      renderPop();
      return;
    }
    const m = /(?:^|\s)@([\w-]*)$/.exec(before);
    if (!m) { hide(); return; }
    mode = '@';
    const q = m[1].toLowerCase();
    matchStart = pos - m[1].length - 1;
    matchEnd = pos;
    items = AGENTS
      .filter((a) => a.enabled && a.kind !== 'manual' && (a.kind !== 'api' || a.usable))
      .filter((a) => !q || a.id.toLowerCase().includes(q) || a.name.toLowerCase().includes(q))
      .sort((a, b) => Number(b.usable) - Number(a.usable));
    idx = Math.min(idx, Math.max(0, items.length - 1));
    renderPop();
  };
  pop?.addEventListener('mousedown', (e) => {
    const el = e.target.closest('[data-mi]');
    if (!el) return;
    e.preventDefault();
    pick(Number(el.dataset.mi));
  });
  input.addEventListener('click', refresh);
  input.addEventListener('blur', hide);
  return {
    refresh,
    onKey(e) {
      if (!pop || pop.hidden || !items.length) return false;
      if (e.key === 'ArrowDown') { e.preventDefault(); idx = (idx + 1) % items.length; renderPop(); return true; }
      if (e.key === 'ArrowUp') { e.preventDefault(); idx = (idx - 1 + items.length) % items.length; renderPop(); return true; }
      if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(idx); return true; }
      if (e.key === 'Escape') { e.preventDefault(); hide(); return true; }
      return false;
    },
  };
}

function setupWorkOrder(log, channel, prefs) {
  const dialog = $('#work-order-dialog');
  log.onclick = (event) => {
    const trigger = event.target.closest('[data-work-order]');
    if (!trigger) return;
    const text = trigger.closest('.bubble').querySelector('[data-order-text]').textContent;
    const selection = prefs();
    const preferred = trigger.dataset.orderAgent || selection.agentId;
    const agents = AGENTS.filter((a) => a.kind === 'cli' && a.usable);
    dialog.innerHTML = `<form id="work-order-form"><h2>Giao việc từ Chat</h2>
      <label>Mẫu việc<select name="template"><option value="review">Kiểm tra và đề xuất sửa</option><option value="report">Đọc đầu vào và lập báo cáo</option></select></label>
      <label>Tên phiếu<input name="title" required maxlength="150" value="${esc(text.trim().slice(0, 100))}"></label>
      <label>Mục tiêu<textarea name="goal" required maxlength="12000">${esc(text.slice(0, 12000))}</textarea></label>
      <label>AI phụ trách<select name="agentId" required><option value="">Chọn AI</option>${agents.map((a) => `<option value="${esc(a.id)}" ${a.id === preferred ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}</select></label>
      <label>Tiêu chí nghiệm thu, mỗi dòng một mục<textarea name="acceptance" required></textarea></label>
      ${selection.workspaceId && selection.file ? `<label><input type="checkbox" name="includeFile" style="width:auto"> Đính kèm bản sao tệp ${esc(selection.file)} vào dự án</label><p class="small muted">Tệp cần quyền đọc còn hiệu lực. AI thực hiện và AI kiểm tra dự án có thể xem bản sao.</p>` : ''}
      <p class="small muted">Việc chạy trong workspace riêng của Hub. Bạn duyệt kết quả tại mục Phê duyệt.</p>
      <div class="row"><button class="primary" ${agents.length ? '' : 'disabled'}>Bắt đầu</button><button type="button" id="work-order-close">Đóng</button></div></form>`;
    const form = $('#work-order-form');
    const criteria = () => {
      form.elements.acceptance.value = form.elements.template.value === 'review'
        ? 'Nêu phát hiện kèm bằng chứng.\nLiệt kê đề xuất sửa theo mức ưu tiên.'
        : 'Tóm tắt nội dung chính.\nNêu kết luận, căn cứ và dữ liệu còn thiếu.';
    };
    criteria();
    form.elements.template.onchange = () => {
      if (!form.elements.acceptance.dataset.edited) criteria();
    };
    form.elements.acceptance.oninput = () => { form.elements.acceptance.dataset.edited = 'true'; };
    $('#work-order-close').onclick = () => dialog.close();
    form.onsubmit = async (submit) => {
      submit.preventDefault();
      const body = Object.fromEntries(new FormData(form));
      if (body.includeFile) Object.assign(body, { workspaceId: selection.workspaceId, file: selection.file });
      const project = await act(submit.submitter, () => api('POST',
        `/api/chat/${encodeURIComponent(channel)}/${trigger.dataset.workOrder}/work-order`, body), null, false);
      if (project?.id) { dialog.close(); location.hash = `#/project/${project.id}/tasks`; }
    };
    dialog.showModal();
  };
}

// ---------- Xuất cuộc trò chuyện ra tệp (tạo trên trình duyệt từ đúng các tin đang hiện) ----------
const stripJson = (t) => String(t || '').replace(/\n*```json[\s\S]*?```\s*$/i, '').trim(); // khối JSON máy đọc của chủ tọa
const authorLabel = (a) => (a === 'user' ? 'Bạn' : a === 'system' ? 'Hệ thống' : agentName(a));
const exportTime = (ts) => new Date(ts).toLocaleString('vi-VN', { hour12: false });
const slugify = (t) => String(t || 'cuoc-tro-chuyen').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D')
  .replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase().slice(0, 60) || 'cuoc-tro-chuyen';
function chatExport(format, msgs, title) {
  const stamp = new Date().toISOString().slice(0, 10);
  const base = `${slugify(title)}-${stamp}`;
  const extra = (m) => [m.meta?.round ? `Vòng ${m.meta.round}${DEBATE_ROUND_NAMES[m.meta.round] ? ' – ' + DEBATE_ROUND_NAMES[m.meta.round] : ''}` : '', m.meta?.phase === 'verdict' ? 'Kết luận của chủ tọa' : '', m.meta?.phase === 'director' ? 'Giám đốc can thiệp' : '', m.meta?.model || '']
    .filter(Boolean).join(' · ');
  const imgs = (m) => (m.meta?.images || []).map((n) => `[Ảnh: ${n}]`).join(' ');
  if (format === 'docx') {
    const blocks = [{ type: 'title', text: title }, { type: 'meta', text: `Xuất từ AI Hub lúc ${exportTime(Date.now())} · ${msgs.length} tin` }];
    let day = '';
    for (const m of msgs) {
      const d = dayLabel(m.created_at);
      if (d !== day) { blocks.push({ type: 'heading', text: d }); day = d; }
      if (m.author === 'system') { blocks.push({ type: 'system', text: `${m.content} (${exportTime(m.created_at)})` }); continue; }
      blocks.push({ type: 'author', text: `${authorLabel(m.author)} — ${exportTime(m.created_at)}`, note: extra(m), me: m.author === 'user' });
      blocks.push({ type: 'text', text: stripJson(m.content) + (imgs(m) ? `\n${imgs(m)}` : '') });
    }
    return { filename: `${base}.docx`, type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: Docx.build(blocks) };
  }
  if (format === 'json') {
    const data = { title, exportedAt: new Date().toISOString(), count: msgs.length,
      messages: msgs.map((m) => ({ id: m.id, time: new Date(m.created_at).toISOString(), author: m.author, name: authorLabel(m.author), content: m.content,
        ...(extra(m) ? { note: extra(m) } : {}), ...(m.meta?.images?.length ? { images: m.meta.images } : {}) })) };
    return { filename: `${base}.json`, type: 'application/json', content: JSON.stringify(data, null, 2) };
  }
  if (format === 'md') {
    const lines = [`# ${title}`, '', `Xuất lúc ${exportTime(Date.now())} · ${msgs.length} tin`, ''];
    let day = '';
    for (const m of msgs) {
      const d = dayLabel(m.created_at);
      if (d !== day) { lines.push(`## ${d}`, ''); day = d; }
      if (m.author === 'system') { lines.push(`> _${m.content.replace(/\n/g, ' ')}_ (${exportTime(m.created_at)})`, ''); continue; }
      lines.push(`### ${authorLabel(m.author)} — ${exportTime(m.created_at)}${extra(m) ? ` · ${extra(m)}` : ''}`, '', stripJson(m.content), ...(imgs(m) ? ['', imgs(m)] : []), '');
    }
    return { filename: `${base}.md`, type: 'text/markdown', content: lines.join('\n') };
  }
  const lines = [title, '='.repeat(Math.min(70, title.length)), `Xuất lúc ${exportTime(Date.now())} · ${msgs.length} tin`, ''];
  for (const m of msgs) {
    lines.push(`[${exportTime(m.created_at)}] ${authorLabel(m.author)}${extra(m) ? ` (${extra(m)})` : ''}:`, stripJson(m.content), ...(imgs(m) ? [imgs(m)] : []), '');
  }
  return { filename: `${base}.txt`, type: 'text/plain', content: lines.join('\r\n') };
}
function downloadText({ filename, type, content, bytes }) {
  const url = URL.createObjectURL(bytes ? new Blob([bytes], { type }) : new Blob(['\ufeff' + content], { type: `${type};charset=utf-8` }));
  const a = Object.assign(document.createElement('a'), { href: url, download: filename });
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function printChat(msgs, title, channel) {
  const w = window.open('', '_blank');
  if (!w) { toast('Trình duyệt chặn cửa sổ in — cho phép cửa sổ bật lên rồi thử lại'); return; }
  w.document.write(`<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title><style>
    body{font:14px/1.55 "Segoe UI",Arial,sans-serif;color:#222;margin:28px}h1{font-size:20px;margin:0 0 4px}.meta{color:#777;font-size:12px;margin-bottom:18px}
    .m{border-left:3px solid #c9b79a;padding:4px 12px;margin:10px 0;page-break-inside:avoid}.m.me{border-color:#5f8f4f;background:#f4f8f1}.m.sys{border-color:#ddd;color:#777;font-style:italic}
    .by{font-weight:700;font-size:12.5px;margin-bottom:3px}.by span{font-weight:400;color:#888}pre{white-space:pre-wrap;background:#f6f6f6;padding:8px;border-radius:6px}
    table{border-collapse:collapse}td,th{border:1px solid #ccc;padding:3px 7px}.day{margin:18px 0 6px;color:#888;font-size:12px;text-transform:uppercase;letter-spacing:.05em}
  </style></head><body><h1>${esc(title)}</h1><div class="meta">Xuất lúc ${esc(exportTime(Date.now()))} · ${msgs.length} tin</div>${(() => {
    let day = '';
    return msgs.map((m) => {
      const d = dayLabel(m.created_at); const sep = d !== day ? `<div class="day">${esc(d)}</div>` : ''; day = d;
      const cls = m.author === 'user' ? 'me' : m.author === 'system' ? 'sys' : '';
      return `${sep}<div class="m ${cls}"><div class="by">${esc(authorLabel(m.author))} <span>${esc(exportTime(m.created_at))}${m.meta?.round ? ' · Vòng ' + m.meta.round : ''}</span></div>${m.author === 'user' || m.author === 'system' ? esc(m.content) : formatChatText(m.content, channel === 'council')}</div>`;
    }).join('');
  })()}</body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}
function setupChatExport(channel) {
  $('#chat-export')?.addEventListener('click', (e) => {
    const b = e.target.closest('[data-export]'); if (!b) return;
    const msgs = [...CHAT_MSGS.values()].sort((x, y) => x.id - y.id);
    if (!msgs.length) { toast('Chưa có tin nhắn để xuất'); return; }
    const title = $('#chat-title')?.textContent.trim() || 'Cuộc trò chuyện';
    if (b.dataset.export === 'pdf') { printChat(msgs, title, channel); return; }
    const file = chatExport(b.dataset.export, msgs, title);
    downloadText(file);
    toast(`Đã xuất ${msgs.length} tin → ${file.filename}`);
  });
}

function setupChatSearch(channel, prefs) {
  const form = $('#chat-search-form');
  const result = $('#chat-search-result');
  let version = 0;
  $('#chat-workspace')?.addEventListener('workspace-change', () => {
    version++;
    result.textContent = '';
  });
  async function search(query, workspaceId, before) {
    const id = ++version;
    const params = new URLSearchParams({ q: query });
    if (workspaceId) params.set('workspaceId', workspaceId);
    if (before) params.set('before', before);
    if (!before) result.textContent = 'Đang tìm…';
    try {
      const data = await api('GET', `/api/chat/${encodeURIComponent(channel)}/search?${params}`);
      if (id !== version) return;
      result.querySelector('[data-search-more]')?.remove();
      if (!before) result.innerHTML = '';
      if (!data.messages.length) { result.textContent = 'Không tìm thấy tin nhắn trong phạm vi này.'; return; }
      result.insertAdjacentHTML('beforeend', data.messages.map((m) => `<article class="chat-search-item">
        <div class="small muted">${esc(m.author === 'user' ? 'Bạn' : agentName(m.author))} · ${fmtTime(m.created_at)}</div>
        <div>${esc(m.content)}</div></article>`).join(''));
      if (data.before) {
        const more = document.createElement('button');
        more.dataset.searchMore = 'true';
        more.textContent = 'Xem kết quả cũ hơn';
        more.onclick = () => { more.disabled = true; search(query, workspaceId, data.before); };
        result.append(more);
      }
    } catch (error) {
      if (id === version) result.textContent = error.message;
    }
  }
  form.onsubmit = (event) => {
    event.preventDefault();
    const query = new FormData(form).get('query').trim();
    if (query) search(query, prefs().workspaceId);
  };
}

function setupChatControls(channel) {
  const panel = $('#chat-workspace');
  if (!panel) return () => ({});
  const fixed = channel.startsWith('agent:') ? channel.slice(6) : '';
  const choice = $('#chat-agent');
  const model = $('#chat-model');
  const key = `chat-workspace:${channel}`;
  const fileKey = `chat-file:${channel}`;
  const modeKey = `chat-workspace-mode:${channel}`;
  const selected = () => fixed || choice?.value.trim();
  let current = store.get(key, null);
  let mode = store.get(modeKey, 'read') === 'propose' ? 'propose' : 'read';
  let local = false;
  const syncAgent = () => {
    const agent = AGENTS.find((item) => item.id === selected());
    model.disabled = !agent || agent.kind === 'manual';
    model.placeholder = agent?.model || 'Mặc định của AI';
    const known = [...new Set(AGENTS.filter((item) => item.provider === agent?.provider && item.model).map((item) => item.model))];
    $('#chat-models').innerHTML = known.map((id) => `<option value="${esc(id)}"></option>`).join('');
    $('#chat-target').textContent = agent ? `Lượt gửi đến ${agent.name}` : 'Tự động hoặc dùng @id';
  };
  syncAgent();
  if (choice) choice.oninput = () => { model.value = ''; syncAgent(); };
  const draw = () => {
    if (!local) {
      panel.textContent = 'Kết nối thư mục trên máy chạy Hub.';
      return;
    }
    panel.innerHTML = current ? `<b>${esc(current.name)}</b>
      <button data-work="open">Mở thư mục</button><button data-work="pick">Đổi thư mục</button><button data-work="disconnect">Ngắt kết nối</button>
      <label>Tệp trong thư mục <input id="chat-ws-file" list="chat-ws-files" placeholder="Chọn hoặc gõ tên tệp…" autocomplete="off"></label><datalist id="chat-ws-files"></datalist>
      <button data-work="once">Xin đọc một lượt</button><button data-work="session">Xin đọc trong 1 giờ</button>
      <a href="#/inbox">Phê duyệt</a>` : '<button data-work="pick">Kết nối thư mục</button>';
    panel.insertAdjacentHTML('beforeend', `${current ? '' : '<button data-work="path">Nhập đường dẫn</button>'}
      <div class="chat-file-actions" role="group" aria-label="Chế độ Chat">
        <button type="button" data-work="read" aria-pressed="${mode === 'read'}">Chat chỉ đọc</button>
        <button type="button" data-work="propose" aria-pressed="${mode === 'propose'}">Đề xuất sửa tệp</button>
      </div>
      <p id="chat-workspace-help" class="small muted" tabindex="-1">${mode === 'propose'
        ? (current ? 'Chọn AI, chọn tệp trong danh sách và xin quyền đọc nếu chưa có. AI sẽ tạo bản so sánh Diff màu trong Phê duyệt để bạn duyệt trước khi ghi vào máy.'
          : 'Bắt đầu bằng Kết nối thư mục hoặc Nhập đường dẫn. Sau đó chọn AI và tệp cần sửa.')
        : 'Muốn chỉnh tệp? Chọn Đề xuất sửa tệp ở trên.'}</p>`);
    const file = $('#chat-ws-file');
    if (file) {
      file.value = store.get(fileKey, '');
      file.oninput = () => store.set(fileKey, file.value);
      if (current?.id) {
        api('GET', `/api/chat-workspaces/${encodeURIComponent(current.id)}/files`).then((res) => {
          const dl = $('#chat-ws-files');
          if (dl && Array.isArray(res?.files)) dl.innerHTML = res.files.map((f) => `<option value="${esc(f)}"></option>`).join('');
        }).catch(() => {});
      }
    }
  };
  const checkLocal = async () => {
    try {
      await api('GET', '/api/chat-workspaces/local');
      local = true;
      draw();
    } catch (error) {
      if (error.status === 400) return draw();
      const reason = error.status === 404
        ? 'Máy chủ chưa có chức năng kết nối thư mục. Hãy khởi động lại AI Hub để nạp bản mới.'
        : error.message;
      panel.innerHTML = `<span class="small muted">${esc(reason)}</span><button>Thử lại</button>`;
      panel.querySelector('button').onclick = checkLocal;
    }
  };
  checkLocal();
  panel.onclick = async (event) => {
    const button = event.target.closest('[data-work]');
    if (!button) return;
    const action = button.dataset.work;
    if (action === 'propose' || action === 'read') {
      mode = action;
      store.set(modeKey, mode);
      draw();
      (mode === 'propose' ? $('#chat-ws-file') || panel.querySelector('[data-work="pick"]')
        : panel.querySelector('[data-work="read"]'))?.focus();
      return;
    }
    if (action === 'disconnect') {
      current = null; store.set(key, null); store.set(fileKey, ''); draw();
      panel.dispatchEvent(new Event('workspace-change'));
      return;
    }
    if (action === 'open') return act(button, () => api('POST', `/api/chat-workspaces/${current.id}/open`, {}), null, false);
    if (action === 'once' || action === 'session') return act(button, () => api('POST', `/api/chat-workspaces/${current.id}/request`,
      { channel, agentId: selected(), once: action === 'once', file: $('#chat-ws-file')?.value.trim() }), 'Đã gửi yêu cầu vào Phê duyệt', false);
    const path = action === 'path' ? prompt('Đường dẫn tuyệt đối trên máy chạy Hub') : null;
    if (action === 'path' && !path) return;
    const folder = await act(button, () => api('POST', '/api/chat-workspaces', path ? { path } : { pick: true }), null, false);
    if (folder?.id) {
      const changed = folder.id !== current?.id;
      if (changed) store.set(fileKey, '');
      current = folder; store.set(key, folder); draw();
      if (changed) panel.dispatchEvent(new Event('workspace-change'));
    }
  };
  return () => ({ agentId: selected() || undefined, model: model.disabled ? undefined : model.value.trim(),
    ...(local ? { workspaceMode: mode } : {}),
    ...(local && current ? { workspaceId: current.id, file: $('#chat-ws-file')?.value.trim() } : {}) });
}

function renderTopicRadarHtml(data, selectedKey = '') {
  if (Array.isArray(data?.topics) && data.topics.length) syncTopicsMeta(data.topics);
  const shown = (data.topics || []).filter((r) => (r.count || 0) > 0);
  const cx = 180, cy = 140, maxR = 95, lblR = 118;
  const maxPct = Math.max(...shown.map((r) => r.percent || 0), 0);
  const radPct = (row) => (maxPct > 0 ? ((row.percent || 0) / maxPct) * 100 : 0);
  const point = (index, percent) => {
    const angle = index * Math.PI * 2 / Math.max(shown.length, 1) - Math.PI / 2;
    const r = (percent / 100) * maxR;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  };
  const labelPt = (index) => {
    const angle = index * Math.PI * 2 / Math.max(shown.length, 1) - Math.PI / 2;
    return [cx + Math.cos(angle) * lblR, cy + Math.sin(angle) * lblR];
  };
  const axes = shown.map((row, index) => {
    const [x, y] = point(index, 100);
    return `<line x1="${cx}" y1="${cy}" x2="${x}" y2="${y}" stroke="currentColor" opacity=".25"/>`;
  }).join('');
  const rings = shown.length >= 3
    ? [25, 50, 75, 100].map((r) => `<polygon points="${shown.map((_, i) => point(i, r).join(',')).join(' ')}" fill="none" stroke="currentColor" opacity=".2"/>`).join('')
    : [25, 50, 75, 100].map((r) => `<circle cx="${cx}" cy="${cy}" r="${(r / 100) * maxR}" fill="none" stroke="currentColor" opacity=".2"/>`).join('');
  const dots = shown.map((row, index) => {
    const [x, y] = point(index, radPct(row));
    const [lx, ly] = labelPt(index);
    return `<circle cx="${x}" cy="${y}" r="4.5" fill="var(--accent, currentColor)"><title>${esc(row.label)} · ${row.count} lượt · ${Math.round(row.percent)}%</title></circle>
      <text x="${lx}" y="${ly}" text-anchor="middle" dominant-baseline="middle" fill="currentColor" font-size="11">${esc(row.label)}</text>`;
  }).join('');
  const summaryLine = data.primaryOnly
    ? `${data.total} lượt hỏi · ${data.classified} đã phân loại (100% · ${shown.length} lĩnh vực có phát sinh)`
    : `${data.total} lượt hỏi · ${data.classified} đã phân loại${data.total - data.classified > 0 ? ` · ${data.total - data.classified} chưa phân loại` : ''}`;
  const noteLine = data.primaryOnly
    ? 'Chỉ hiện các lĩnh vực có phát sinh; nhóm nhiều nhất chạm vòng ngoài cùng. Bấm tên lĩnh vực để xem câu hỏi gần đây.'
    : 'Một câu hỏi có thể thuộc nhiều lĩnh vực. Bấm tên lĩnh vực để xem câu hỏi gần đây.';
  return `<p class="small muted" style="margin:4px 0 8px">${summaryLine}</p>`
    + (data.classified && shown.length ? `<div class="radar-wrap">
      <div>
        <svg class="topic-radar" viewBox="0 0 360 280" role="img" aria-label="Sơ đồ mạng nhện theo lĩnh vực">
          ${rings}
          ${axes}<polygon points="${shown.map((row, i) => point(i, radPct(row)).join(',')).join(' ')}" fill="var(--accent, currentColor)" fill-opacity=".22" stroke="var(--accent, currentColor)" stroke-width="2"/>${dots}</svg>
        <p class="small muted">${noteLine}</p>
      </div>
      <div class="radar-table-col">
        <table><thead><tr><th>Lĩnh vực</th><th>Lượt</th><th>Tỷ lệ</th></tr></thead><tbody>${shown.map((row) =>
          `<tr class="${selectedKey === row.key ? 'active-row' : ''}"><th><button class="ghost" data-topic="${row.key}">${esc(row.label)}</button>${row.custom ? ` <button type="button" class="linkbtn muted" data-del-topic="${esc(row.key)}" title="Xóa nhóm lĩnh vực tùy chỉnh này">×</button>` : ''}</th><td>${row.count}</td><td>${Math.round(row.percent)}%</td></tr>`).join('')}</tbody></table>
        ${selectedKey ? `<div class="radar-msgs"><div class="small muted" style="margin:8px 0 4px"><b>Câu hỏi thuộc lĩnh vực đã chọn (${data.messages.length}):</b></div><ul>${data.messages.slice(0, 15).map((m) => `<li class="small">${esc(String(m.content || '').slice(0, 220))}${m.channel ? ` <a href="#/chat/${encodeURIComponent(m.channel)}" class="muted">[mở]</a>` : ''}</li>`).join('') || '<li class="small muted">Không có câu hỏi.</li>'}</ul></div>` : ''}
      </div>
    </div>` :
    '<p class="small muted">Chưa có câu hỏi được phân loại trong khoảng thời gian này.</p>');
}

function setupChatTopics(channel) {
  const details = $('#chat-topics');
  const days = $('#topic-days');
  const output = $('#topic-results');
  let request = 0;
  const load = async (key = '') => {
    const id = ++request;
    try {
      const data = await api('GET', `/api/chat-topics/${encodeURIComponent(channel)}?days=${days.value}&topic=${encodeURIComponent(key)}`);
      if (id !== request) return;
      output.innerHTML = renderTopicRadarHtml(data, key);
    } catch (error) { if (id === request) output.textContent = error.message; }
  };
  details.ontoggle = () => { if (details.open) load(); };
  days.onchange = () => load();
  output.onclick = (event) => { const key = event.target.closest('[data-topic]')?.dataset.topic; if (key) load(key); };
}
async function chatLive(ev) {
  const log = $('#chatlog'); if (!log) return;
  const ch = log.dataset.channel;
  if (ev.type === 'debate' || ev.type === 'approval') { if (ch === 'council') refreshDebatePanel(); return; }
  if (ev.type === 'chat') await loadMemories();
  if (ch === 'council' && ev.type === 'chat') refreshCouncilSide();
  if (ev.type === 'memory') { await loadMemories(); log.innerHTML = chatLogHtml([...CHAT_MSGS.values()].sort((a, b) => a.id - b.id), ch); return; }
  if (ev.type && ev.type !== 'chat' && ev.type !== 'handoff') return;
  if (ev.channel && ev.channel !== ch) return;
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  const topic = log.dataset.topic || '';
  const sel = log.dataset.debate || '';
  const fresh = (await api('GET', `/api/chat/${encodeURIComponent(ch)}`)).filter((m) => (ch === 'council' ? inDebate(m, sel) : inTopic(m, topic)));
  log.innerHTML = chatLogHtml(fresh, ch);
  const dock = $('#speaker-dock');
  if (dock) {
    const deb = ch === 'council' && sel && !['new', 'legacy'].includes(sel) ? (DEBATES?.list || []).find((x) => x.id === sel) || DEBATES?.active : null;
    dock.innerHTML = speakerDockHtml(ch, fresh, deb);
  }
  autoSpeak(fresh, ch);
  if (atBottom) log.scrollTop = log.scrollHeight;
}

// =====================================================================================
// DỰ ÁN
// =====================================================================================
function openFolderBrowser(initialDir, onPick) {
  let dlg = $('#folder-picker-dlg');
  if (!dlg) {
    dlg = document.createElement('dialog');
    dlg.id = 'folder-picker-dlg';
    document.body.appendChild(dlg);
  }
  let curDir = initialDir || '';
  const renderDir = async (targetDir) => {
    try {
      const data = await api('GET', `/api/fs/browse?dir=${encodeURIComponent(targetDir || '')}`);
      curDir = data.current || '';
      dlg.innerHTML = `<div style="min-width:min(520px,90vw);max-width:620px">
        <div class="row spread" style="margin-bottom:8px"><h3 style="margin:0">Chọn thư mục trên máy</h3><button type="button" class="ghost small" id="fp-close">×</button></div>
        <div class="row" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">
          <button type="button" class="ghost small" id="fp-drives">Ổ đĩa</button>
          ${curDir ? `<button type="button" class="ghost small" id="fp-up">⬆ Lên 1 cấp</button><button type="button" class="ghost small" id="fp-mkdir">+ Thư mục mới</button>` : ''}
          <span class="small mono muted" style="flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(curDir)}">${curDir ? esc(curDir) : 'Chọn ổ đĩa…'}</span>
        </div>
        <div id="fp-list" style="max-height:320px;overflow:auto;border:1px solid var(--line);border-radius:10px;padding:4px">
          ${data.dirs.length ? data.dirs.map((d) => `<button type="button" class="ghost" data-fp-go="${esc(d.path)}" style="width:100%;justify-content:flex-start;text-align:left;padding:6px 10px;border:0;border-bottom:1px dashed var(--line);border-radius:6px">📁 ${esc(d.name)}</button>`).join('') : '<div class="small muted" style="padding:12px">Thư mục này chưa có thư mục con nào.</div>'}
        </div>
        <div class="row spread" style="margin-top:10px;gap:8px">
          <span class="small muted">${curDir ? 'Bấm thư mục để mở, hoặc bấm nút bên phải để chọn.' : 'Chọn một ổ đĩa để mở.'}</span>
          <div class="row" style="gap:6px">
            <button type="button" class="ghost small" id="fp-cancel">Hủy</button>
            <button type="button" class="primary small" id="fp-select" ${curDir ? '' : 'disabled'}>Chọn thư mục này</button>
          </div>
        </div>
      </div>`;
      dlg.querySelector('#fp-close').onclick = () => dlg.close();
      dlg.querySelector('#fp-cancel').onclick = () => dlg.close();
      dlg.querySelector('#fp-drives').onclick = () => renderDir('');
      const upBtn = dlg.querySelector('#fp-up');
      if (upBtn) upBtn.onclick = () => renderDir(data.parent || '');
      const mkBtn = dlg.querySelector('#fp-mkdir');
      if (mkBtn) mkBtn.onclick = async () => {
        const nm = prompt('Tên thư mục mới:');
        if (!nm || !nm.trim()) return;
        try {
          const r = await api('POST', '/api/fs/mkdir', { parent: curDir, name: nm.trim() });
          if (r?.path) renderDir(r.path);
        } catch (e) { toast(`Lỗi tạo thư mục: ${e.message}`); }
      };
      dlg.querySelector('#fp-select').onclick = () => {
        if (!curDir) return;
        dlg.close();
        onPick?.(curDir);
      };
      dlg.querySelector('#fp-list').onclick = (e) => {
        const b = e.target.closest('[data-fp-go]');
        if (b) renderDir(b.dataset.fpGo);
      };
    } catch (e) {
      if (targetDir) renderDir('');
      else toast(`Lỗi duyệt thư mục: ${e.message}`);
    }
  };
  if (!dlg.open) dlg.showModal();
  renderDir(curDir);
}

async function viewProjects() {
  const ps = await api('GET', '/api/projects');
  const connected = AGENTS.filter((a) => a.usable && a.kind !== 'manual').length;
  return `<h1>Dự án</h1><p class="sub">Giao mục tiêu như giao việc cho một công ty phần mềm — đội AI tự tổ chức thực hiện.</p>
  ${connected ? '' : `<div class="card" style="border-color:var(--warn)"><b>Chưa có AI nào sẵn sàng.</b> Vào <a href="#/agents">Đội AI</a> để kiểm tra kết nối (đăng nhập CLI hoặc nhập API key).</div>`}
  <div class="card leafy"><h2>Giao việc mới</h2>
    <form id="newp">
      <label>Mục tiêu / yêu cầu</label><textarea name="goal" required placeholder="Ví dụ: Viết công cụ dòng lệnh Python đọc file Excel bảng kê hàng xuất và tổng hợp khối lượng theo mã hàng, có kiểm thử tự động."></textarea>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px">
        <div><label>Tên dự án (tùy chọn)</label><input name="title"></div>
        <div><label>Cấp tự động hóa</label><select name="level"><option value="3">Cấp 3 – Tự quản lý</option><option value="2">Cấp 2 – Đội nhóm (duyệt mốc)</option><option value="1">Cấp 1 – Trợ lý (duyệt từng bước)</option></select></div>
        <div><label>Lệnh kiểm thử (tùy chọn)</label><input name="testCommand" placeholder="vd: npm test / pytest"></div>
        <div><label>Ngân sách API (USD, 0 = không dùng API)</label><input name="api" type="number" min="0" step="0.5" value="0"></div>
        <div><label>Tối đa lượt gọi AI</label><input name="runs" type="number" min="1" value="80"></div>
      </div>
      <div style="margin-top:10px">
        <label>Thư mục dự án trên máy (tùy chọn — chọn đích danh thư mục sẵn có, để trống sẽ tạo thư mục riêng trong AI Hub)</label>
        <div class="row" style="gap:8px;flex-wrap:nowrap">
          <input name="workspaceDir" id="newp-dir" placeholder="Ví dụ: D:\DuAn\WebBanHang" style="flex:1">
          <button type="button" data-act="pick-proj-dir">Chọn thư mục trên máy…</button>
        </div>
      </div>
      <div class="row" style="margin-top:12px"><button class="primary">Giao cho đội AI</button><button type="button" data-act="android-check">Kiểm tra môi trường Android</button>
        <button type="button" data-act="android-prepare">Chuẩn bị môi trường Android</button></div>
      <div id="android-check-result" class="small muted" aria-live="polite"></div>
    </form></div>
  <div class="grid" style="margin-top:14px">${ps.map((p) => {
    const total = Object.values(p.counts).reduce((a, b) => a + b, 0); const done = p.counts.done || 0;
    return `<div class="card"><div class="row spread"><a href="#/project/${p.id}" style="color:inherit;font-weight:700">${esc(p.title)}</a><span class="row" style="gap:6px">${pill(p.status)}<button type="button" class="danger small" data-act="del-proj" data-id="${p.id}" title="Xóa dự án">Xóa</button></span></div>
      <div class="who" style="margin:6px 0">Trưởng nhóm: ${who(p.leader_id)} · Giám sát: ${who(p.supervisor_id)}</div>
      ${p.workspace && !/[\\/]data[\\/]workspaces[\\/]/i.test(p.workspace) ? `<div class="small muted mono" style="margin-bottom:6px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${esc(p.workspace)}">📁 ${esc(p.workspace)}</div>` : ''}
      <div class="progress"><div style="width:${total ? (done / total) * 100 : 0}%"></div></div>
      <div class="row spread small muted" style="margin-top:6px"><span>${done}/${total} nhiệm vụ · cấp ${p.level} · ${p.usage.runs} lượt AI</span><span class="row" style="gap:6px">${p.pendingApprovals ? `<span class="pill warn">${p.pendingApprovals} chờ duyệt</span>` : ''}<a href="#/project/${p.id}">Mở →</a></span></div></div>`;
  }).join('') || '<div class="empty">Chưa có dự án.</div>'}</div>`;
}

async function viewProject() {
  const id = route[1], tab = route[2] || 'overview';
  const d = await api('GET', `/api/projects/${id}`);
  const p = d.project;
  const total = d.tasks.length, done = d.tasks.filter((t) => t.status === 'done').length;
  const tabs = [['overview', 'Tổng quan'], ['tasks', 'Nhiệm vụ'], ['chat', 'Trao đổi'], ['bugs', `Lỗi (${d.bugs.filter((b) => b.status === 'open').length})`], ['reviews', 'Phản biện & kiểm thử'], ['files', 'Tệp & phiên bản'], ['log', 'Nhật ký']];
  const canPause = ['running', 'planning'].includes(p.status), canResume = ['paused', 'needs_attention'].includes(p.status);
  const body = { overview: projOverview, tasks: projTasks, chat: projChat, bugs: projBugs, reviews: projReviews, files: projFiles, log: projLog }[tab](d);
  return `<div class="row spread"><div><a href="#/projects" class="small">← Dự án</a><h1>${esc(p.title)}</h1></div>
    <div class="row">${pill(p.status)}
      ${canPause ? `<button data-act="proj" data-a="pause">Tạm dừng</button>` : ''}${canResume ? `<button data-act="proj" data-a="resume">Tiếp tục</button>` : ''}
      ${p.status === 'needs_attention' && !total ? `<button data-act="replan">Lập lại kế hoạch</button>` : ''}
      ${!['completed', 'cancelled'].includes(p.status) ? `<button class="danger" data-act="proj" data-a="cancel">Hủy dự án</button>` : ''}
      <button type="button" class="danger" data-act="del-proj" data-id="${p.id}">Xóa dự án</button></div></div>
    <div class="progress" style="margin-top:10px"><div style="width:${total ? (done / total) * 100 : 0}%"></div></div>
    <nav class="tabs">${tabs.map(([k, t]) => `<a href="#/project/${id}/${k}" class="${k === tab ? 'on' : ''}">${t}</a>`).join('')}</nav>${body}`;
}

function projOverview(d) {
  const p = d.project, a = p.analysis || {};
  const pend = d.approvals.filter((x) => x.status === 'pending'), hos = d.handoffs.filter((h) => h.status === 'pending');
  const working = d.tasks.filter((t) => ['running', 'fixing', 'testing', 'reviewing', 'waiting_manual'].includes(t.status));
  return `<div class="kpis">
    <div class="kpi"><span>Trưởng nhóm</span><b>${esc(agentName(p.leader_id))}</b></div>
    <div class="kpi"><span>Giám sát độc lập</span><b>${esc(agentName(p.supervisor_id))}</b></div>
    <div class="kpi"><span>Nhiệm vụ</span><b>${d.tasks.filter((t) => t.status === 'done').length}/${d.tasks.length}</b></div>
    <div class="kpi"><span>Lượt gọi AI</span><b>${d.usage.runs}${p.budget.maxAgentRuns ? ` / ${p.budget.maxAgentRuns}` : ''}</b></div>
    <div class="kpi"><span>Chi phí API</span><b>$${d.usage.costUsd.toFixed(2)}${p.budget.maxApiCostUsd ? ` / ${p.budget.maxApiCostUsd}` : ''}</b></div>
    <div class="kpi"><span>Phiên bản hiện tại</span><b class="mono">${esc(d.log[0]?.hash || '—')}</b></div></div>
  ${pend.length || hos.length ? `<div class="card" style="border-color:var(--warn);margin-top:14px"><h2>Cần bạn xử lý</h2>${pend.map(approvalItem).join('')}${hos.map(handoffItem).join('')}</div>` : ''}
  <div class="grid" style="margin-top:14px">
    <div class="card"><h2>Đang làm</h2>${working.map((t) => `<div style="margin-bottom:8px"><b>${esc(t.title)}</b> ${pill(t.status)}<div class="who">${t.status === 'reviewing' ? `Kiểm tra: ${who(t.reviewer_id)}` : `Thực hiện: ${who(t.executor_id)}`}${t.round ? ` · vòng sửa ${t.round}` : ''}</div></div>`).join('') || '<div class="muted">Không có AI nào đang làm.</div>'}</div>
    <div class="card"><h2>Mục tiêu</h2><div style="white-space:pre-wrap">${esc(p.goal)}</div>
      ${a.summary ? `<h3 style="margin-top:12px">Phân tích</h3><div class="small">${esc(a.summary)}</div><div class="small muted">Loại: ${esc(a.projectType || '')} · Độ phức tạp: ${esc(a.complexity || '')}</div>` : ''}
      <div class="small muted" style="margin-top:8px">Cấp ${p.level} · Lệnh kiểm thử: <span class="mono">${esc(p.test_command || '(không)')}</span><br>Thư mục: <span class="mono">${esc(p.workspace)}</span></div></div>
  </div>
  ${p.report ? `<div class="card"><h2>${p.status === 'completed' ? 'Báo cáo bàn giao' : 'Ghi chú'}</h2><pre>${esc(p.report)}</pre></div>` : ''}`;
}

const COLS = [['Chờ', ['queued', 'waiting_approval']], ['Đang thực hiện', ['running', 'fixing', 'waiting_manual']], ['Kiểm thử & kiểm tra', ['testing', 'reviewing']], ['Hoàn thành', ['done']], ['Bị chặn / hủy', ['blocked', 'cancelled']]];
const taskCard = (t, withProject) => `<div class="task" data-act="task" data-id="${t.id}" data-pid="${t.project_id}">
  ${withProject ? `<div class="proj">${esc(t.project_title)}</div>` : ''}<div class="row spread"><span class="small muted">Nhiệm vụ</span>${pill(t.status)}</div><div class="t">${esc(t.title)}</div>
  <div class="who">Thực hiện: ${who(t.executor_id)}${t.pinned_executor ? ` <span title="Ghim bởi người dùng">${icon('pin')}</span>` : ''}</div><div class="who">Kiểm tra: ${who(t.reviewer_id)}</div>
  ${t.round ? `<div class="who">Vòng sửa: ${t.round}</div>` : ''}${t.note ? `<div class="small" style="color:var(--bad);margin-top:4px">${esc(t.note.slice(0, 160))}</div>` : ''}</div>`;
const kanbanHtml = (tasks, withProject) => `<div class="kanban">${COLS.map(([title, sts]) => {
  const ts = tasks.filter((t) => sts.includes(t.status));
  return `<div class="col"><h3><span>${title}</span><span>${ts.length}</span></h3>${ts.map((t) => taskCard(t, withProject)).join('')}</div>`;
}).join('')}</div><dialog id="taskdlg"></dialog>`;
const projTasks = (d) => kanbanHtml(d.tasks, false);

function taskDialog(t, d) {
  const opts = (sel, excl) => `<option value="">(tự động theo năng lực)</option>${AGENTS.filter((a) => a.enabled).map((a) => `<option value="${a.id}" ${a.id === sel ? 'selected' : ''} ${a.id === excl ? 'disabled' : ''}>${esc(a.name)}${a.usable ? '' : ' — không khả dụng'}</option>`).join('')}`;
  const deps = t.depends.map((x) => d.tasks.find((o) => o.id === x)?.key || x).join(', ');
  const active = ['running', 'fixing', 'testing', 'reviewing', 'waiting_manual', 'waiting_approval'].includes(t.status);
  const reviewOnly = t.result?.testPolicy === 'review_only';
  const testCommand = t.test_command || (reviewOnly ? 'Chỉ nghiệm thu đầu ra' : '(theo dự án)');
  return `<div class="row spread"><h2>${esc(t.key)} · ${esc(t.title)}</h2>${pill(t.status)}</div>
    <div style="white-space:pre-wrap">${esc(t.goal)}</div>
    <div class="small muted" style="margin-top:6px">Đầu vào: ${esc(t.inputs || '—')}<br>Đầu ra: ${esc(t.outputs || '—')}<br>Phụ thuộc: ${esc(deps || '—')} · Ưu tiên: ${t.priority} · Kỹ năng: ${esc(Object.entries(t.skills).map(([k, v]) => `${META.skills[k] || k} ${v}`).join(', '))}<br>Branch: <span class="mono">${esc(t.branch)}</span> · Kiểm thử: <span class="mono">${esc(testCommand)}</span></div>
    <h3 style="margin-top:10px">Tiêu chí nghiệm thu</h3><ol>${t.acceptance.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    ${t.result?.summary ? `<h3>Kết quả</h3><div class="small" style="white-space:pre-wrap">${esc(t.result.summary)}</div>` : ''}
    ${t.note ? `<h3>Ghi chú</h3><div class="small">${esc(t.note)}</div>` : ''}
    <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px">
      <div><label>AI thực hiện</label><select id="rx">${opts(t.pinned_executor ? t.executor_id : '', t.reviewer_id)}</select></div>
      <div><label>AI kiểm tra</label><select id="rr">${opts(t.pinned_reviewer ? t.reviewer_id : '', t.executor_id)}</select></div></div>
    <div class="row" style="margin-top:14px"><button data-act="reassign" data-id="${t.id}">Lưu phân công</button>
      ${['blocked', 'cancelled'].includes(t.status) ? `<button class="primary" data-act="retry" data-id="${t.id}">Chạy lại</button>` : ''}
      ${t.status === 'blocked' && t.worktree && !t.test_command && t.acceptance.length ? `<button data-act="retry-review" data-id="${t.id}">Chỉ nghiệm thu đầu ra</button>` : ''}
      ${t.status === 'blocked' && t.worktree && !reviewOnly && /gradle/i.test(t.test_command || d.project?.test_command || '') &&
        /\b(?:android|apk|assembleDebug|testDebugUnitTest|bundleRelease)\b/i.test((t.test_command || '') + ' ' + (d.project?.goal || ''))
        ? `<button data-act="android-prepare-task" data-id="${t.id}">Chuẩn bị công cụ build</button>
          <button data-act="retry-build" data-id="${t.id}">Kiểm tra lại và chạy tiếp build</button>` : ''}
      ${t.status !== 'done' && t.status !== 'cancelled' ? `<button class="danger" data-act="canceltask" data-id="${t.id}">Hủy nhiệm vụ</button>` : ''}
      <a class="btn" href="#/project/${t.project_id}/tasks">Mở dự án</a><button data-act="close">Đóng</button></div>
    <div class="small muted" data-task-android-check aria-live="polite"></div>
    ${active ? '<p class="small muted">Đổi phân công áp dụng cho lượt kế tiếp (lượt đang chạy không bị ngắt).</p>' : ''}`;
}

const PROJ_MSG_LABEL = {
  analysis: 'Phân tích',
  team: 'Phân vai',
  plan: 'Lập kế hoạch',
  critique: 'Phản biện kế hoạch',
  assign: 'Giao việc',
  report: 'Báo cáo',
  accept: 'Nghiệm thu đạt',
  fix_request: 'Yêu cầu sửa',
  final_review: 'Nghiệm thu cuối',
  escalate: 'Cần bạn xử lý',
  ruling: 'Trọng tài',
  reassign_request: 'Đề nghị chuyển việc',
  system: 'Hệ thống',
};
const PROJ_SEV_LABEL = { critical: 'Nghiêm trọng', major: 'Quan trọng', minor: 'Nhẹ' };
const projMsgLabel = (type) => {
  if (PROJ_MSG_LABEL[type]) return PROJ_MSG_LABEL[type];
  if (String(type || '').startsWith('request_')) return 'Yêu cầu hỗ trợ';
  if (String(type || '').startsWith('reply_')) return 'Phản hồi hỗ trợ';
  return type || 'Ghi chú';
};
const projTaskTitle = (tasks, taskId, fallback = '') => {
  const t = (tasks || []).find((x) => x.id === taskId);
  return t ? (t.title || t.key || fallback) : fallback;
};

function projChat(d) {
  return `<div class="card"><p class="small muted">Nội dung trao đổi thật giữa các AI qua bộ điều phối (giao việc, báo cáo, yêu cầu sửa, phản biện, phân xử). Không hiển thị suy nghĩ nội bộ.</p>
  <div class="msgs">${d.messages.map((m) => {
    const taskName = m.task_id ? projTaskTitle(d.tasks, m.task_id) : '';
    return `<div class="msg t-${esc(m.type)}"><div class="h">${who(m.from_agent)}${m.to_agent ? ` → ${esc(agentName(m.to_agent))}` : ''} · <span class="pill">${esc(projMsgLabel(m.type))}</span>${taskName ? ` · ${esc(taskName)}` : ''} · ${fmtTime(m.created_at)}</div><div class="b">${esc(m.content)}</div></div>`;
  }).join('') || '<div class="empty">Chưa có trao đổi.</div>'}</div></div>`;
}
function projBugs(d) {
  return `<div class="card tablewrap"><table><tr><th>#</th><th>Mức độ</th><th>Lỗi</th><th>Nhiệm vụ</th><th>Phát hiện</th><th>Gây ra</th><th>Trạng thái</th></tr>
  ${d.bugs.map((b) => `<tr><td>${b.id}</td><td><span class="pill ${b.severity === 'critical' ? 'bad' : 'warn'}">${esc(PROJ_SEV_LABEL[b.severity] || b.severity)}</span></td><td><b>${esc(b.title)}</b><div class="small muted" style="white-space:pre-wrap">${esc(b.description).slice(0, 600)}</div></td>
    <td>${esc(projTaskTitle(d.tasks, b.task_id, 'Nghiệm thu cuối'))}</td><td>${esc(agentName(b.found_by))}</td><td>${esc(agentName(b.caused_by))}</td><td>${pill(b.status)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Chưa phát hiện lỗi.</td></tr>'}</table></div>`;
}
function projReviews(d) {
  return `<div class="grid" style="grid-template-columns:1fr">
  <div class="card"><h2>Kết quả phản biện / kiểm tra độc lập</h2>${d.reviews.map((r) => `<div class="msg ${r.verdict === 'accept' ? 't-accept' : 't-fix_request'}"><div class="h">${who(r.reviewer_id)} · ${esc(projTaskTitle(d.tasks, r.task_id, 'Dự án'))} · vòng ${r.round} · ${pill(r.verdict === 'accept' ? 'approved' : 'rejected')} · ${fmtTime(r.created_at)}</div>
    <div class="b">${esc(r.summary)}</div>${r.issues.map((i) => `<div class="small">• [${esc(PROJ_SEV_LABEL[i.severity] || i.severity)}] <b>${esc(i.title)}</b>: ${esc(i.description)}</div>`).join('')}</div>`).join('') || '<div class="muted">Chưa có.</div>'}</div>
  <div class="card"><h2>Kết quả kiểm thử tự động</h2>${d.tests.map((t) => `<details><summary>${t.passed ? pill('done', 'ĐẠT') : pill('blocked', 'KHÔNG ĐẠT')} <span class="mono">${esc(t.command)}</span> · ${esc(projTaskTitle(d.tasks, t.task_id, 'toàn dự án'))} · exit ${t.exit_code} · ${fmtTime(t.created_at)}</summary><pre>${esc(t.output)}</pre></details>`).join('') || '<div class="muted">Chưa chạy kiểm thử (dự án chưa có lệnh kiểm thử).</div>'}</div>
  <div class="card tablewrap"><h2>Lượt gọi AI</h2><table><tr><th>Thời gian</th><th>AI</th><th>Vai trò</th><th>Kết quả</th><th>Token vào/ra</th><th>Chi phí</th><th>Thời lượng</th></tr>
    ${d.runs.map((r) => `<tr><td class="small">${fmtTime(r.started_at)}</td><td>${esc(agentName(r.agent_id))}</td><td>${esc(r.role)}</td><td>${r.ok ? pill('done', 'OK') : `<span class="pill bad" title="${esc(r.error)}">Lỗi</span>`}</td><td class="mono">${r.input_tokens ?? '—'} / ${r.output_tokens ?? '—'}</td><td>${r.cost_usd == null ? '—' : `$${r.cost_usd.toFixed(3)}`}</td><td>${r.duration_ms ? `${(r.duration_ms / 1000).toFixed(0)}s` : '—'}</td></tr>`).join('')}</table></div></div>`;
}
function filesHtml(d) {
  return `<div class="split"><div class="card files"><h2>Tệp (${d.files.length})</h2>${d.files.map((f) => `<a href="#" data-act="file" data-pid="${d.project.id}" data-path="${esc(f)}">${esc(f)}</a>`).join('') || '<div class="muted small">Chưa có tệp.</div>'}</div>
  <div><div class="card"><h2 id="fname">Chọn một tệp</h2><pre id="fview">—</pre></div>
  <div class="card tablewrap"><h2>Lịch sử phiên bản (git)</h2><table><tr><th>Commit</th><th>Tác giả</th><th>Thời gian</th><th>Nội dung</th></tr>${d.log.map((l) => `<tr><td class="mono">${esc(l.hash)}</td><td>${esc(l.author)}</td><td class="small">${esc(l.date)}</td><td>${esc(l.subject)}</td></tr>`).join('')}</table></div></div></div>`;
}
const projFiles = filesHtml;
const projLog = () => '<div class="card" id="plog">Đang tải…</div>';

const fmtWait = (ts) => {
  if (!ts) return '';
  const mins = Math.max(0, Math.round((Date.now() - Number(ts)) / 60000));
  if (mins < 1) return 'vừa tạo';
  if (mins < 60) return `đã chờ ${mins} phút`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `đã chờ ${hrs} giờ`;
  return `đã chờ ${Math.floor(hrs / 24)} ngày`;
};
function approvalItem(a) {
  const waitTag = a.created_at ? `<span class="small muted"> · ${fmtWait(a.created_at)}</span>` : '';
  if (a.kind === 'help' && a.task_id && a.project_id) {
    return `<article class="card" style="box-shadow:none"><h2>${esc(a.title)}</h2>
      <pre>${esc(a.detail)}</pre>
      <div class="row" style="margin-top:8px"><a class="btn" href="#/project/${esc(a.project_id)}/tasks">Mở nhiệm vụ</a>
        <button data-act="approve" data-id="${a.id}">Đã xem</button></div></article>`;
  }
  if (a.kind === 'workspace_edit') {
    let edit;
    try { edit = JSON.parse(a.detail); } catch { edit = {}; }
    const delLines = String(edit.before || '').split('\n').map((l) => `<div class="diff-del">- ${esc(l)}</div>`).join('');
    const addLines = String(edit.after || '').split('\n').map((l) => `<div class="diff-add">+ ${esc(l)}</div>`).join('');
    return `<article class="card" style="box-shadow:none">
      <div class="row spread"><h2 style="margin:0">${esc(a.title)}</h2><span class="pill warn">Đề xuất sửa tệp</span></div>
      ${edit.file ? `<div class="small muted" style="margin:4px 0">Tệp: <span class="mono">${esc(edit.file)}</span>${edit.summary ? ` · ${esc(edit.summary)}` : ''}</div>` : `<p class="small">${esc(edit.summary || '')}</p>`}
      <div class="diff-view">${delLines}${addLines || '<div class="diff-add muted">(Xóa đoạn trên)</div>'}</div>
      <div class="row" style="margin-top:8px"><button class="primary" data-act="approve" data-id="${a.id}">Áp dụng vào tệp</button>
      <button class="danger" data-act="reject" data-id="${a.id}">Từ chối</button></div></article>`;
  }
  if (a.kind === 'debate_plan') {
    let d;
    try { d = JSON.parse(a.detail); } catch { d = {}; }
    const tasks = Array.isArray(d.actions) ? d.actions : (Array.isArray(d.tasks) ? d.tasks : (Array.isArray(d.plan) ? d.plan : []));
    const rec = d.recommended || d.summary || d.recommendation || '';
    return `<div class="card" style="box-shadow:none"><div class="row spread"><b>${esc(a.title)}</b><span class="pill warn">Đề xuất tạo dự án từ Hội đồng AI</span></div>
      <p class="small muted" style="margin:6px 0">Sau khi kết thúc cuộc họp trong <b>Phòng tranh luận</b>, Chủ tọa đề xuất chuyển kết luận thành một dự án thực tế gồm các bước dưới đây. Nếu bạn chỉ hỏi tham khảo (không cần đội AI lập dự án chạy tiếp) thì bấm <b>Từ chối</b> để đóng mục này.</p>
      ${d.topic ? `<div class="small" style="margin:4px 0"><b>Chủ đề:</b> ${esc(d.topic)}</div>` : ''}
      ${rec ? `<div class="small" style="margin:6px 0;padding:8px 10px;border-radius:8px;background:var(--panel2)"><b>Kết luận đề xuất:</b> ${esc(rec)}</div>` : ''}
      ${tasks.length ? `<div style="margin:8px 0"><b class="small">Các bước dự kiến (${tasks.length}):</b><ol class="small" style="margin:4px 0 0;padding-left:20px">${tasks.map((t) => `<li style="margin-bottom:6px"><b>${esc(t.title || t.name || 'Bước')}</b>${t.goal ? ` — ${esc(t.goal)}` : ''}${Array.isArray(t.acceptance) && t.acceptance.length ? `<div class="muted">Tiêu chí: ${t.acceptance.map((x) => esc(x)).join('; ')}</div>` : ''}</li>`).join('')}</ol></div>` : `<pre>${esc(a.detail)}</pre>`}
      <label>Ghi chú (tùy chọn)</label><input data-note="${a.id}" placeholder="vd: Không cần tạo dự án, chỉ tham khảo">
      <div class="row" style="margin-top:8px"><button class="primary" data-act="approve" data-id="${a.id}">Phê duyệt tạo dự án</button><button class="danger" data-act="reject" data-id="${a.id}">Từ chối (bỏ qua)</button></div></div>`;
  }
  if (a.kind === 'connector') {
    let d;
    try { d = JSON.parse(a.detail); } catch { d = {}; }
    if (d.connector === 'composio' && ['GOOGLESHEETS_SPREADSHEETS_VALUES_APPEND', 'GOOGLESHEETS_SPREADSHEETS_VALUES_UPDATE'].includes(d.action)) {
      const vals = Array.isArray(d.args?.values) ? d.args.values : [];
      const isUpd = d.action === 'GOOGLESHEETS_SPREADSHEETS_VALUES_UPDATE';
      const rng = String(d.args?.range || '');
      const colMatch = /!?([A-Z]+)\d*(?::([A-Z]+)\d*)?$/i.exec(rng);
      const colToNum = (s) => s.toUpperCase().split('').reduce((n, ch) => n * 26 + (ch.charCodeAt(0) - 64), 0);
      const numToCol = (n) => { let s = ''; while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); } return s; };
      const startCol = colMatch ? colToNum(colMatch[1]) : 1;
      const colCount = Math.max(1, ...vals.map((r) => (Array.isArray(r) ? r.length : 1)), Array.isArray(a.sheet_headers) ? Math.min(a.sheet_headers.length, 16) : 0);
      const headers = Array.from({ length: colCount }, (_, i) => {
        const letter = numToCol(startCol + i);
        const real = Array.isArray(a.sheet_headers) ? a.sheet_headers[startCol - 1 + i] : '';
        return real ? `${letter} · ${real}` : `Cột ${letter}`;
      });
      const normRows = vals.map((row) => {
        const arr = Array.isArray(row) ? row : [row];
        return Array.from({ length: colCount }, (_, i) => String(arr[i] ?? ''));
      });
      return `<div class="card" style="box-shadow:none" data-sheet-card="${a.id}"><div class="row spread"><span><b>${esc(a.title)}</b>${waitTag}</span><span class="pill warn">${isUpd ? 'Cập nhật Google Sheets' : 'Thêm dòng Google Sheets'}</span></div>
        <div class="small muted" style="margin:4px 0">Vùng ghi: <span class="mono">${esc(rng)}</span> · Mã file: <span class="mono">${esc(d.args?.spreadsheetId || '')}</span></div>
        <div class="tablewrap" style="margin:8px 0" data-sheet-view="${a.id}"><table class="md-table">
          <thead><tr><th style="width:32px">#</th>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
          <tbody>${normRows.map((row, ri) => `<tr><td class="muted">${ri + 1}</td>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody>
        </table></div>
        <div data-sheet-editor="${a.id}" hidden style="margin:8px 0">
          <div class="row" style="gap:8px;margin-bottom:8px;flex-wrap:wrap">
            <label style="flex:2;min-width:220px">Tiêu đề<input data-se-title="${a.id}" value="${esc(a.title)}"></label>
            <label style="flex:1;min-width:180px">Vùng ghi (Range)<input data-se-range="${a.id}" value="${esc(rng)}" class="mono"></label>
          </div>
          <div class="tablewrap"><table class="md-table" data-se-table="${a.id}">
            <thead><tr><th style="width:32px">#</th>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}<th style="width:36px"></th></tr></thead>
            <tbody>${normRows.map((row, ri) => `<tr><td class="muted">${ri + 1}</td>${row.map((c) => `<td style="padding:3px"><input value="${esc(c)}" style="width:100%;min-width:85px;padding:4px 6px;font-size:12.5px"></td>`).join('')}<td><button type="button" class="linkbtn" data-act="se-del-row" title="Xóa dòng này">×</button></td></tr>`).join('')}</tbody>
          </table></div>
          <div class="row" style="gap:6px;margin-top:8px;flex-wrap:wrap">
            <button type="button" class="ghost small" data-act="se-add-row" data-id="${a.id}" data-cols="${colCount}">+ Thêm dòng</button>
            <button type="button" class="primary small" data-act="se-save" data-id="${a.id}">Lưu thay đổi</button>
            <button type="button" class="ghost small" data-act="se-cancel" data-id="${a.id}">Hủy</button>
          </div>
        </div>
        <label>Ghi chú (tùy chọn)</label><input data-note="${a.id}">
        <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap">
          <button class="primary" data-act="approve" data-id="${a.id}">Phê duyệt &amp; ghi lên Sheets</button>
          <button type="button" class="ghost" data-act="se-open" data-id="${a.id}">✎ Sửa dữ liệu</button>
          <button class="danger" data-act="reject" data-id="${a.id}">Từ chối</button>
        </div></div>`;
    }
    if (d.connector === 'zalo-personal' && d.action === 'createPoll') {
      const p = d.args || {};
      const opts = Array.isArray(p.options) ? p.options : [];
      const flags = [
        p.allowMultiChoices ? 'Chọn nhiều phương án' : 'Chọn 1 phương án',
        p.isAnonymous ? 'Ẩn danh' : 'Hiện tên người chọn',
        p.allowAddNewOption ? 'Cho thêm lựa chọn' : null,
      ].filter(Boolean).join(' · ');
      return `<div class="card" style="box-shadow:none" data-zpoll-card="${a.id}"><div class="row spread"><span><b>${esc(a.title)}</b>${waitTag}</span><span class="pill warn">Bình chọn nhóm Zalo</span></div>
        <div class="small muted" style="margin:4px 0">Nhóm nhận: <b>${esc(p.groupName || p.threadId || '')}</b> · ${esc(flags)}</div>
        <div data-zpoll-view="${a.id}" style="margin:8px 0;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg2)">
          <div><b>Câu hỏi:</b> ${esc(p.question || '')}</div>
          <ol class="small" style="margin:6px 0 0;padding-left:20px">${opts.map((o) => `<li>${esc(o)}</li>`).join('')}</ol>
          ${p.note ? `<div class="small muted" style="margin-top:6px">Tin nhắn nhắc kèm theo: "${esc(p.note)}"</div>` : ''}
        </div>
        <div data-zpoll-editor="${a.id}" hidden style="margin:8px 0;padding:10px 12px;border-radius:10px;border:1px solid var(--line);background:var(--bg2)">
          <label>Câu hỏi bình chọn</label><input data-zpe-q="${a.id}" value="${esc(p.question || '')}" maxlength="500">
          <label>Các phương án (mỗi dòng 1 phương án)</label><textarea data-zpe-opts="${a.id}" rows="${Math.min(12, Math.max(4, opts.length))}">${esc(opts.join('\n'))}</textarea>
          <div class="row" style="gap:14px;margin:6px 0;flex-wrap:wrap">
            <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" data-zpe-multi="${a.id}" ${p.allowMultiChoices ? 'checked' : ''} style="width:auto"> Cho chọn nhiều phương án</label>
            <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" data-zpe-anon="${a.id}" ${p.isAnonymous ? 'checked' : ''} style="width:auto"> Bình chọn ẩn danh</label>
          </div>
          <label>Tin nhắn nhắc kèm theo (tùy chọn)</label><input data-zpe-note="${a.id}" value="${esc(p.note || '')}" maxlength="1000">
          <div class="row" style="gap:6px;margin-top:8px">
            <button type="button" class="primary small" data-act="zpe-save" data-id="${a.id}">Lưu thay đổi</button>
            <button type="button" class="ghost small" data-act="zpe-cancel" data-id="${a.id}">Hủy</button>
          </div>
        </div>
        <label>Ghi chú (tùy chọn)</label><input data-note="${a.id}">
        <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap">
          <button class="primary" data-act="approve" data-id="${a.id}">Phê duyệt &amp; tạo bình chọn</button>
          <button type="button" class="ghost" data-act="zpe-open" data-id="${a.id}">✎ Sửa nội dung</button>
          <button class="danger" data-act="reject" data-id="${a.id}">Từ chối</button>
        </div></div>`;
    }
  }
  const kindLabel = { connector: 'Gửi ra ngoài', plan: 'Duyệt kế hoạch', final: 'Nghiệm thu cuối', task_start: 'Bắt đầu nhiệm vụ', merge: 'Gộp mã nguồn' }[a.kind] || a.kind;
  return `<div class="card" style="box-shadow:none"><div class="row spread"><b>${esc(a.title)}</b><span class="pill warn">${esc(kindLabel)}</span></div>
  ${a.project_title ? `<div class="small muted">Dự án: <a href="#/project/${a.project_id}">${esc(a.project_title)}</a></div>` : ''}
  ${a.kind === 'connector' ? '<div class="small" style="color:var(--warn)">Hành động này sẽ gửi nội dung ra ngoài (email/Zalo) bằng tài khoản đã kết nối của bạn. Kiểm tra kỹ người nhận và nội dung.</div>' : ''}
  <pre>${esc(a.detail)}</pre><label>Ghi chú (lý do / yêu cầu sửa)</label><input data-note="${a.id}">
  <div class="row" style="margin-top:8px"><button class="primary" data-act="approve" data-id="${a.id}">Phê duyệt</button><button class="danger" data-act="reject" data-id="${a.id}">Từ chối</button></div></div>`;
}
function handoffItem(h) {
  return `<div class="card" style="box-shadow:none"><div class="row spread"><b>Bàn giao thủ công cho ${esc(agentName(h.agent_id))} — vai trò ${esc(h.role)}</b><span class="pill warn">bán tự động</span></div>
  ${h.project_title ? `<div class="small muted">Dự án: <a href="#/project/${h.project_id}">${esc(h.project_title)}</a></div>` : ''}
  <ol class="small"><li>Mở thư mục làm việc trong ${esc(agentName(h.agent_id))}: <span class="mono">${esc(h.workdir)}</span></li><li>Sao chép yêu cầu bên dưới và giao cho AI đó; để AI sửa tệp trực tiếp trong thư mục trên.</li><li>Dán câu trả lời cuối (gồm khối JSON báo cáo nếu có) vào ô kết quả rồi gửi.</li></ol>
  <pre id="hp${h.id}">${esc(h.prompt)}</pre><div class="row" style="margin:6px 0"><button data-act="copy" data-id="${h.id}">Sao chép yêu cầu</button></div>
  <label>Kết quả từ AI</label><textarea data-resp="${h.id}"></textarea><div class="row" style="margin-top:8px"><button class="primary" data-act="handoff" data-id="${h.id}">Gửi kết quả</button><button data-act="handoff-withdraw" data-id="${h.id}" title="Rút phiếu; hệ thống tự giao cho AI đang kết nối (Claude/ChatGPT…)">Giao cho AI khác</button></div></div>`;
}
const viewInbox = ({ ap, ho }) => `<h1>Phê duyệt & bàn giao</h1><p class="sub">Mốc quan trọng, hành động rủi ro, gửi ra ngoài (email/Zalo) và việc của AI bán tự động. Không có gì được tự động duyệt thay bạn.</p>
  ${ap.length ? `<div class="card" style="padding:10px 12px;margin-bottom:10px"><div class="row spread" style="gap:8px;flex-wrap:wrap">
    <label style="display:flex;align-items:center;gap:6px;margin:0;cursor:pointer"><input type="checkbox" id="inbox-pick-all" style="width:auto"> <b>Chọn tất cả (${ap.length})</b></label>
    <div class="row" style="gap:6px;flex-wrap:wrap">
      <button type="button" class="small" data-act="inbox-bulk-reject">Xóa đã chọn</button>
      <button type="button" class="small danger" data-act="inbox-clear-all">Xóa tất cả (${ap.length})</button>
    </div>
  </div></div>` : ''}
  ${ap.map((a) => `<div class="row" style="align-items:flex-start;gap:8px"><input type="checkbox" class="inbox-pick" value="${a.id}" style="width:auto;margin-top:16px;flex:none"><div style="flex:1;min-width:0">${approvalItem(a)}</div></div>`).join('')}${ho.map(handoffItem).join('')}${ap.length + ho.length ? '' : '<div class="card empty">Không có việc nào chờ bạn.</div>'}`;

// ---------- Kanban tổng ----------
async function viewKanban() {
  const tasks = await api('GET', '/api/tasks');
  const projects = [...new Map(tasks.map((t) => [t.project_id, t.project_title])).entries()];
  const sel = route[1] || '';
  const shown = sel ? tasks.filter((t) => t.project_id === sel) : tasks;
  return `<div class="row spread"><div><h1>Kanban</h1><p class="sub">Tất cả nhiệm vụ của mọi dự án — ai thực hiện, ai kiểm tra, đang ở bước nào.</p></div>
    <select id="kproj" style="width:auto"><option value="">Tất cả dự án (${tasks.length})</option>${projects.map(([id, t]) => `<option value="${id}" ${id === sel ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>
    ${kanbanHtml(shown, true)}`;
}

// ---------- Mã nguồn ----------
async function viewCode() {
  const ps = await api('GET', '/api/projects');
  if (!ps.length) return '<h1>Mã nguồn</h1><div class="card empty">Chưa có dự án nào.</div>';
  const pid = route[1] || ps[0].id;
  const d = await api('GET', `/api/projects/${pid}`);
  return `<div class="row spread"><div><h1>Mã nguồn</h1><p class="sub">Mỗi dự án là một kho git; mỗi nhiệm vụ làm trên branch/worktree riêng nên các AI không ghi đè lên nhau.</p></div>
    <select id="cproj" style="width:auto">${ps.map((p) => `<option value="${p.id}" ${p.id === pid ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select></div>
    <div class="card tablewrap"><h2>Branch (${d.branches.length})</h2><table><tr><th>Branch</th><th>Commit</th><th>Thời gian</th><th>Nội dung</th><th>Nhiệm vụ</th></tr>
      ${d.branches.map((b) => { const t = d.tasks.find((x) => x.branch === b.name); return `<tr><td class="mono">${esc(b.name)}</td><td class="mono">${esc(b.hash)}</td><td class="small">${esc(b.date)}</td><td>${esc(b.subject)}</td><td>${t ? `${esc(t.key)} ${pill(t.status)}<div class="who">${who(t.executor_id)}</div>` : '<span class="muted">nhánh chính</span>'}</td></tr>`; }).join('')}</table></div>
    <div style="margin-top:16px">${filesHtml(d)}</div>`;
}

// ---------- Báo cáo ----------
let LAST_AUGGES = null;
const fmtVnd = (n) => (Number(n) ? `${Math.round(Number(n)).toLocaleString('vi-VN')} đ` : '—');
async function viewReports() {
  const [ps, aug] = await Promise.all([
    api('GET', '/api/projects'),
    api('GET', '/api/augges').catch(() => ({ config: {}, snapshot: null })),
  ]);
  LAST_AUGGES = aug;
  const cfg = aug.config || {};
  const snap = aug.snapshot;
  const k = snap?.kpis || {};
  const reps = snap?.reports || [];
  const tot = ps.reduce((s, p) => ({ runs: s.runs + p.usage.runs, cost: s.cost + p.usage.costUsd, tests: s.tests + p.tests.n, passed: s.passed + p.tests.passed, bugs: s.bugs + p.openBugs }), { runs: 0, cost: 0, tests: 0, passed: 0, bugs: 0 });
  return `<h1>Báo cáo Kế toán &amp; Tiến độ</h1><p class="sub">Dữ liệu đồng bộ từ phần mềm kế toán <b>Augges 2026</b> (SQL Server chỉ đọc hoặc tệp Excel) và số liệu hoạt động đội AI.</p>
  <div class="card leafy" style="margin-bottom:16px">
    <div class="row spread" style="gap:8px;flex-wrap:wrap">
      <div>
        <h2 style="margin:0">Phần mềm kế toán Augges 2026</h2>
        <div class="small muted">${snap
          ? `Đồng bộ gần nhất: <b>${fmtTime(snap.syncedAt)}</b> · Nguồn: ${snap.source === 'sql' ? 'SQL Server Augges' : snap.folder ? `Thư mục Excel (${esc(snap.folder)})` : 'Tải lên Excel'}`
          : `Chưa có dữ liệu Augges. Bấm <b>Tải lên Excel từ Augges</b> hoặc cấu hình SQL Server / Thư mục xuất Excel bên dưới.`}</div>
      </div>
      <div class="row" style="gap:6px;flex-wrap:wrap">
        <button type="button" class="primary small" id="aug-upload-btn">Tải lên Excel từ Augges</button>
        <input type="file" id="aug-upload-input" accept=".xlsx,.csv,.tsv" hidden>
        <button type="button" class="ghost small" id="aug-scan-btn">Quét thư mục Excel</button>
        <button type="button" class="ghost small" id="aug-sync-sql-btn">Đồng bộ SQL Augges</button>
      </div>
    </div>
    ${snap ? `<div class="kpis" style="margin-top:12px">
      <div class="kpi"><span>Doanh thu (TK 511)</span><b>${fmtVnd(k.revenue)}</b></div>
      <div class="kpi"><span>Chi phí (632/641/642)</span><b>${fmtVnd(k.expense)}</b></div>
      <div class="kpi"><span>Phải thu (TK 131)</span><b>${fmtVnd(k.receivable)}</b></div>
      <div class="kpi"><span>Phải trả (TK 331)</span><b>${fmtVnd(k.payable)}</b></div>
      <div class="kpi"><span>Tiền mặt &amp; NH (111/112)</span><b>${fmtVnd(k.cashBank)}</b></div>
      <div class="kpi"><span>Bảng / Dòng dữ liệu</span><b>${reps.length} / ${k.totalRows || 0}</b></div>
    </div>` : ''}
    ${reps.length ? `<div style="margin-top:12px">${reps.map((r, idx) => `<details ${idx === 0 ? 'open' : ''} style="margin-bottom:8px;border:1px solid var(--line);border-radius:10px;padding:8px 10px;background:var(--panel)">
      <summary class="row spread" style="cursor:pointer;gap:8px;flex-wrap:wrap">
        <span><b>${esc(r.filename)}</b> <span class="small muted">(${esc(r.sheetName || 'Sheet1')} · ${r.rowCount || 0} dòng${r.fileTotal ? ` · Tổng: ${fmtVnd(r.fileTotal)}` : ''})</span></span>
        <button type="button" class="ghost small" data-aug-sheets="${idx}" title="Đẩy bảng kế toán này lên Google Sheets (qua Phê duyệt)">+ Google Sheets</button>
      </summary>
      <div class="tablewrap" style="margin-top:8px;max-height:300px;overflow:auto"><table class="md-table">
        ${r.headers?.length ? `<thead><tr>${r.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>` : ''}
        <tbody>${(r.preview || []).map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('') || '<tr><td class="muted">Không có dòng dữ liệu.</td></tr>'}</tbody>
      </table></div>
    </details>`).join('')}</div>` : ''}
    ${snap?.sqlTables?.length ? `<details style="margin-top:8px"><summary class="small muted">Danh sách bảng trong SQL Server Augges (${snap.sqlTables.length} bảng có dữ liệu)</summary>
      <div class="row" style="gap:6px;flex-wrap:wrap;margin-top:6px">${snap.sqlTables.map((t) => `<span class="pill">${esc(t.name)}: ${t.rows} dòng</span>`).join('')}</div></details>` : ''}
    <details style="margin-top:10px" ${!snap ? 'open' : ''}><summary class="small" style="cursor:pointer"><b>Cấu hình kết nối Augges 2026 (SQL Server chỉ đọc &amp; Thư mục Excel)</b></summary>
      <form id="aug-cfg-form" style="margin-top:8px;display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:8px">
        <label>Thư mục cài đặt Augges<input name="appDir" value="${esc(cfg.appDir || 'F:\\SETUP\\Augges 2026\\Augges2026\\Augges2026')}"></label>
        <label>Thư mục xuất báo cáo Excel của Augges<input name="exportDir" value="${esc(cfg.exportDir || '')}" placeholder="Ví dụ: D:\\BaoCaoAugges"></label>
        <label>Máy chủ SQL Server (IP hoặc IP\\SQLEXPRESS)<input name="sqlServer" value="${esc(cfg.sqlServer || '')}" placeholder="Ví dụ: 192.168.1.10\\SQLEXPRESS"></label>
        <label>Tên Database Augges<input name="database" value="${esc(cfg.database || 'Augges2026')}" placeholder="Augges2026"></label>
        <label>Tài khoản SQL (bỏ trống nếu dùng Windows Auth)<input name="username" value="${esc(cfg.username || '')}" placeholder="sa hoặc user chỉ đọc"></label>
        <label>Mật khẩu SQL ${cfg.hasPassword ? '<span class="muted">(đã lưu — để trống nếu giữ nguyên)</span>' : ''}<input type="password" name="password" placeholder="${cfg.hasPassword ? '••••••••' : 'Nhập mật khẩu'}"></label>
        <div class="row" style="grid-column:1 / -1;gap:8px;margin-top:4px;flex-wrap:wrap">
          <button type="submit" class="primary small">Lưu cấu hình Augges</button>
          <button type="button" class="ghost small" id="aug-test-sql-btn">Kiểm tra kết nối SQL</button>
        </div>
      </form>
    </details>
  </div>
  <h2 style="margin-top:18px">Báo cáo tiến độ đội AI</h2>
  <div class="kpis"><div class="kpi"><span>Dự án</span><b>${ps.length}</b></div><div class="kpi"><span>Hoàn thành</span><b>${ps.filter((p) => p.status === 'completed').length}</b></div>
    <div class="kpi"><span>Lượt gọi AI (dự án)</span><b>${tot.runs}</b></div><div class="kpi"><span>Chi phí API</span><b>$${tot.cost.toFixed(2)}</b></div>
    <div class="kpi"><span>Kiểm thử đạt</span><b>${tot.passed}/${tot.tests}</b></div><div class="kpi"><span>Lỗi đang mở</span><b>${tot.bugs}</b></div></div>
  <div class="card tablewrap" style="margin-top:16px"><h2>Theo dự án</h2><table><tr><th>Dự án</th><th>Trạng thái</th><th>Tiến độ</th><th>Kiểm thử</th><th>Lỗi mở</th><th>Lượt AI</th><th>Chi phí</th><th>Cập nhật</th></tr>
    ${ps.map((p) => { const total = Object.values(p.counts).reduce((a, b) => a + b, 0); const done = p.counts.done || 0; return `<tr><td><a href="#/project/${p.id}">${esc(p.title)}</a></td><td>${pill(p.status)}</td>
      <td style="min-width:120px"><div class="progress"><div style="width:${total ? (done / total) * 100 : 0}%"></div></div><span class="small muted">${done}/${total}</span></td>
      <td>${p.tests.passed}/${p.tests.n}</td><td>${p.openBugs}</td><td>${p.usage.runs}</td><td>$${p.usage.costUsd.toFixed(2)}</td><td class="small">${fmtTime(p.updated_at)}</td></tr>`; }).join('') || '<tr><td colspan="8" class="empty">Chưa có dự án.</td></tr>'}</table></div>
  <div class="card tablewrap"><h2>Hiệu suất đội AI</h2><table><tr><th>AI</th><th>Nhiệm vụ</th><th>Hoàn thành</th><th>Đạt lần đầu</th><th>Kiểm thử đạt</th><th>Lỗi gây ra</th><th>Lỗi phát hiện</th><th>Lượt gọi (lỗi)</th><th>Chi phí</th></tr>
    ${AGENTS.map((a) => { const m = a.metrics; return `<tr><td><span class="who">${who(a.id)}</span></td><td>${m.tasks}</td><td>${pct(m.completionRate)}</td><td>${pct(m.firstPassRate)}</td><td>${pct(m.testPassRate)}</td><td>${m.bugsCaused}</td><td>${m.bugsFound}</td><td>${m.runs} (${m.failedRuns})</td><td>$${m.costUsd.toFixed(2)}</td></tr>`; }).join('')}</table></div>`;
}
function reportsAfter() {
  $('#aug-cfg-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    act(e.currentTarget.querySelector('button[type="submit"]'), () => api('PUT', '/api/augges/config', Object.fromEntries(fd)), 'Đã lưu cấu hình Augges 2026');
  });
  $('#aug-test-sql-btn')?.addEventListener('click', (e) => act(e.currentTarget, async () => {
    const r = await api('POST', '/api/augges/test-sql', {});
    toast(`Kết nối SQL thành công! Database: ${r.db} (${r.tables} bảng)`);
  }, null, false));
  $('#aug-sync-sql-btn')?.addEventListener('click', (e) => act(e.currentTarget, () => api('POST', '/api/augges/sync-sql', {}), 'Đã đồng bộ dữ liệu từ SQL Server Augges 2026'));
  $('#aug-scan-btn')?.addEventListener('click', (e) => act(e.currentTarget, () => api('POST', '/api/augges/scan-folder', {}), 'Đã quét thư mục Excel của Augges'));
  $('#aug-upload-btn')?.addEventListener('click', () => $('#aug-upload-input')?.click());
  $('#aug-upload-input')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      toast(`Đang nạp tệp kế toán ${file.name}…`);
      const buf = await file.arrayBuffer();
      let bin = '';
      const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      await api('POST', '/api/augges/upload', { filename: file.name, base64: btoa(bin) });
      toast(`Đã đẩy ${file.name} lên Báo cáo kế toán!`);
      render();
    } catch (err) { toast(`Lỗi nạp tệp: ${err.message}`); }
  });
  main.querySelectorAll('[data-aug-sheets]').forEach((btn) => {
    btn.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      const rep = LAST_AUGGES?.snapshot?.reports?.[Number(btn.dataset.augSheets)];
      if (!rep) return;
      const rows = [...(rep.headers?.length ? [rep.headers] : []), ...(rep.preview || [])];
      proposeUploadToSheets(rows, rep.filename);
    };
  });
}

// ---------- Đội AI ----------
// Tài khoản đang đăng nhập (đọc từ cấu hình của CLI trên máy chủ; chỉ email/gói, không có token).
function accountLine(a) {
  const ac = a.account;
  if (!ac) return a.kind === 'api' ? '<div class="small muted">Tài khoản: API key trong Cài đặt</div>' : a.kind === 'manual' ? '<div class="small muted">Tài khoản: bạn tự đăng nhập trong công cụ</div>' : '';
  if (!ac.loggedIn) return `<div class="small" style="color:var(--warn);margin-top:6px">Tài khoản: ${esc(ac.note || 'chưa đăng nhập')}</div>`;
  // Hồ sơ tài khoản còn lưu trên máy nhưng lời gọi thật báo chưa đăng nhập → phiên đã hết hạn, không coi là đã kết nối.
  if (a.status === 'error' && /đăng nhập|log ?in|authenticat/i.test(a.status_reason || ''))
    return `<div class="small" style="color:var(--warn);margin-top:6px">Tài khoản lưu trên máy: <b>${esc(ac.email || '?')}</b> — nhưng phiên đăng nhập không còn hiệu lực. Chạy lại đăng nhập rồi bấm Kiểm tra kết nối.</div>`;
  return `<div class="small" style="margin-top:6px">Tài khoản: <b>${esc(ac.email || '(không rõ email)')}</b>${ac.plan ? ` · ${esc(ac.plan)}` : ''}${ac.org && ac.org !== ac.email ? ` · ${esc(ac.org)}` : ''}${a.config?.profile ? ' · <span class="muted">hồ sơ riêng</span>' : ''}</div>${ac.note ? `<div class="small" style="color:var(--warn)">${esc(ac.note)}</div>` : ''}
    ${ac.duplicate ? '<div class="small" style="color:var(--warn)">Trùng email với một AI khác cùng loại — hai AI này dùng chung hạn mức. Hãy đăng nhập lại bằng tài khoản khác.</div>' : ''}`;
}
// Nhiều tài khoản: nút thêm tài khoản (trên AI mặc định) và khung đăng nhập (trên tài khoản thêm).
function accountTools(a) {
  if (!a.multiAccount) return '';
  const isProfile = !!a.config?.profile;
  const l = a.login || {};
  if (l.status === 'running') return `<div class="card" style="margin-top:8px;padding:10px;width:100%"><b class="small">Đang chờ bạn đăng nhập…</b>
    <ol class="small" style="margin:6px 0 6px 18px;padding:0">${isProfile
      ? '<li>Trình duyệt sẽ tự mở trang đăng nhập. Nếu nó tự vào <b>tài khoản cũ</b>: chép đường link dưới đây, mở <b>cửa sổ ẩn danh</b> (Ctrl+Shift+N) rồi dán vào.</li><li>Đăng nhập bằng <b>tài khoản khác</b> và bấm cho phép (Authorize/Continue).</li>'
      : '<li>Trình duyệt sẽ tự mở trang đăng nhập (hoặc bấm <b>Chép link</b> bên dưới để mở thủ công).</li><li>Đăng nhập tài khoản của bạn và bấm cho phép (Authorize/Continue).</li>'}<li>Xong thì quay lại đây — Hub tự kiểm tra kết nối.</li></ol>
    ${l.url ? `<div class="row" style="flex-wrap:nowrap"><input class="mono" readonly value="${esc(l.url)}" style="flex:1"><button data-act="copy-login" data-url="${esc(l.url)}">Chép link</button></div>` : '<div class="small muted">Đang lấy đường link…</div>'}
    <div class="row" style="margin-top:6px;flex-wrap:nowrap"><input data-code="${a.id}" placeholder="Nếu trang web hiện mã, dán mã vào đây" style="flex:1"><button data-act="login-code" data-id="${a.id}">Gửi mã</button></div>
    <div class="row" style="margin-top:6px"><button data-act="cancel-login" data-id="${a.id}">Hủy</button></div></div>`;
  const msg = l.status === 'failed' ? '<span class="small" style="color:var(--warn)">Lần đăng nhập trước không thành công.</span>' : l.status === 'done' ? '<span class="small">Đã đăng nhập xong.</span>' : '';
  if (!isProfile) {
    const needRelogin = !a.usable || a.status === 'error' || a.status === 'installed' || !a.account?.loggedIn;
    return `${needRelogin ? `<button class="primary" data-act="login" data-id="${a.id}">Đăng nhập lại</button>` : `<button data-act="login" data-id="${a.id}">Đăng nhập lại</button>`}<button data-act="add-account" data-id="${a.id}" title="Thêm một tài khoản ${esc(a.name)} khác để chạy song song và dự phòng khi hết hạn mức">+ Thêm tài khoản</button>${msg}`;
  }
  return `<button data-act="login" data-id="${a.id}">${a.account?.loggedIn ? 'Đăng nhập lại' : 'Đăng nhập tài khoản này'}</button>${msg}`;
}
let loginPoll = null;
function watchLogins() {
  clearInterval(loginPoll);
  loginPoll = setInterval(async () => {
    if (!AGENTS.some((a) => a.login?.status === 'running')) { clearInterval(loginPoll); return; }
    const list = await api('GET', '/api/agents').catch(() => null);
    if (!list) return;
    const changed = list.some((a) => (AGENTS.find((b) => b.id === a.id)?.login?.status !== a.login?.status) || (a.login?.url && !AGENTS.find((b) => b.id === a.id)?.login?.url));
    if (changed && location.hash.startsWith('#/agents')) render();
  }, 3000);
}
function fmtTok(n) {
  if (!n) return '';
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)}M tok`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1)}k tok`;
  return `${n} tok`;
}
function quotaShort(q) {
  if (!q) return '';
  if (q.cooldownUntil > Date.now()) {
    const mins = Math.max(1, Math.ceil((q.cooldownUntil - Date.now()) / 60000));
    return `<span style="color:var(--warn)">Tạm nghỉ (${mins}p nữa mở lại)</span>`;
  }
  if (q.windows?.length) {
    return q.windows.map((w) => {
      const cls = w.remainingPercent < 20 ? 'var(--bad)' : w.remainingPercent < 50 ? 'var(--warn)' : 'var(--ok)';
      const tag = w.id === 'primary' ? '5h' : w.id === 'secondary' ? 'Tuần' : w.label;
      return `${esc(tag)}: <b style="color:${cls}">${w.resetPassed ? '100%' : `${Math.round(w.remainingPercent)}%`}</b>`;
    }).join(' · ');
  }
  if (q.usage?.last5h?.runs) return `5h qua: ${q.usage.last5h.runs} lượt${q.usage.last5h.tokens ? ` · ${fmtTok(q.usage.last5h.tokens)}` : ''}`;
  return '';
}
function quotaBox(a) {
  const q = a.quota;
  if (!q) return '';
  const bars = (q.windows || []).map((w) => {
    const p = Math.max(0, Math.min(100, Number(w.remainingPercent ?? 0)));
    const used = Math.max(0, Math.min(100, Number(w.usedPercent ?? (100 - p))));
    const hubP = Math.max(0, Math.min(used, Number(w.hubUsedPercent ?? 0)));
    const otherP = Math.max(0, Math.min(used, Number(w.otherUsedPercent ?? Math.max(0, used - hubP))));
    const cls = p < 20 ? 'bad' : p < 50 ? 'warn' : '';
    const right = w.resetPassed
      ? `<b>100%</b> <span class="muted">(đã đặt lại)</span>`
      : w.limit != null
        ? `<b>${esc(w.remaining)}/${esc(w.limit)}</b> (${Math.round(p)}%)${w.resetText ? ` · <span class="muted">${esc(w.resetText)}</span>` : ''}`
        : `<b>còn ${Math.round(p)}%</b>${w.resetsAt ? ` · <span class="muted">đặt lại ${fmtTime(w.resetsAt)}</span>` : ''}`;
    const splitLine = !w.resetPassed && used > 0
      ? `<div class="small muted" style="font-size:11px;margin-top:2px">Đã dùng <b>${Math.round(used)}%</b>: <span style="color:#1565c0">AI Hub <b>${Math.round(hubP)}%</b></span> (${w.hubRuns || 0} lượt${w.hubTokens ? `, ${fmtTok(w.hubTokens)}` : ''}) · <span style="color:#e65100">App khác ~<b>${Math.round(otherP)}%</b></span></div>`
      : '';
    return `<div class="qrow"><div class="row spread small"><span>${esc(w.label)}</span><span>${right}</span></div>
      <div class="qbar qbar-stack" title="Còn lại ${Math.round(p)}% | AI Hub dùng ${Math.round(hubP)}% | Ứng dụng khác dùng ~${Math.round(otherP)}%">
        <i class="${cls}" style="width:${p}%"></i><i class="q-hub" style="width:${hubP}%"></i><i class="q-other" style="width:${otherP}%"></i>
      </div>${splitLine}</div>`;
  }).join('');
  const u5 = q.usage?.last5h;
  const ud = q.usage?.today;
  const usageLine = u5 || ud
    ? `<div class="small muted" style="margin-top:${bars ? 6 : 2}px">Trên AI Hub · 5h qua: <b>${u5?.runs || 0}</b> lượt${u5?.tokens ? ` (${fmtTok(u5.tokens)})` : ''} · Hôm nay: <b>${ud?.runs || 0}</b> lượt${ud?.tokens ? ` (${fmtTok(ud.tokens)})` : ''}${ud?.costUsd ? ` · $${ud.costUsd.toFixed(3)}` : ''}</div>`
    : '';
  const obs = q.observedAt ? `<span class="small muted">cập nhật ${fmtShort(q.observedAt)}</span>` : '';
  const lowWarn = (q.windows || []).some((w) => !w.resetPassed && Number(w.remainingPercent ?? 100) < 15);
  const rd = q.rapidDrop;
  const dropWarn = rd ? `<div class="small" style="margin-top:5px;padding:5px 8px;border-radius:8px;background:#ffebee;color:#b71c1c"><b>⚠️ Tụt nhanh:</b> ${esc(rd.label)} giảm từ <b>${rd.fromPct}% → ${rd.toPct}%</b> (-${rd.dropPct}% trong ${rd.minutes} phút).${rd.likelyOtherApp ? ' AI Hub chưa gọi lượt nào — có thể ứng dụng khác đang dùng chung tài khoản!' : ''}</div>` : '';
  return `<div class="qbox"><div class="row spread small" style="margin-bottom:4px"><b>Hạn mức còn lại ${rd ? `<span class="pill bad">Tụt nhanh -${rd.dropPct}%</span>` : lowWarn ? '<span class="pill bad">Sắp hết (&lt;15%)</span>' : ''}</b>${obs}</div>
    ${bars || `<div class="small muted">${esc(q.note || 'Chưa có dữ liệu hạn mức.')}</div>`}
    ${dropWarn}${usageLine}</div>`;
}

function quotaOverviewChartHtml(ov) {
  const items = ov?.items || [];
  if (!items.length) return '';
  const series = ov?.series || [];
  const palette = ['#1976d2', '#2e7d32', '#ef6c00', '#6a1b9a', '#00838f', '#c62828'];
  const barRows = items.map((it) => {
    if (!it.hasPct) {
      return `<div style="margin-bottom:8px"><div class="row spread small"><b>${esc(it.name)}</b><span class="muted">AI Hub 5h: ${it.last5h.runs} lượt${it.last5h.tokens ? ` (${fmtTok(it.last5h.tokens)})` : ''} · Hôm nay: ${it.today.runs} lượt</span></div>
        <div class="qbar"><i class="q-hub" style="width:${Math.min(100, (it.last5h.runs || 0) * 10)}%"></i></div></div>`;
    }
    const p = Math.round(it.remainingPercent ?? 0);
    const hub = Math.round(it.hubUsedPercent ?? 0);
    const oth = Math.round(it.otherUsedPercent ?? 0);
    const cls = p < 20 ? 'bad' : p < 50 ? 'warn' : '';
    return `<div style="margin-bottom:8px"><div class="row spread small"><span><b>${esc(it.name)}</b>${it.rapidDrop ? ` <span class="pill bad" style="font-size:10px">Tụt nhanh -${it.rapidDrop.dropPct}%</span>` : ''}</span>
        <span>Còn <b>${p}%</b> · <span style="color:#1565c0">Hub ${hub}%</span> · <span style="color:#e65100">Khác ~${oth}%</span></span></div>
      <div class="qbar qbar-stack"><i class="${cls}" style="width:${p}%"></i><i class="q-hub" style="width:${hub}%"></i><i class="q-other" style="width:${oth}%"></i></div></div>`;
  }).join('');

  // SVG biểu đồ đường diễn biến % còn lại trong 24h
  let lineSvg = '<div class="small muted" style="padding:18px 0">Biểu đồ diễn biến 24h sẽ tự vẽ đầy đủ khi có từ 2 mốc ghi nhận trở lên (hệ thống tự lưu mỗi 2 phút).</div>';
  const validSeries = series.filter((s) => s.points?.length >= 1);
  if (validSeries.length) {
    const allPts = validSeries.flatMap((s) => s.points);
    const minT = Math.min(...allPts.map((p) => p.recorded_at));
    const maxT = Math.max(...allPts.map((p) => p.recorded_at), minT + 60000);
    const W = 420, H = 160, padL = 34, padR = 12, padT = 12, padB = 22;
    const xOf = (t) => padL + ((t - minT) / Math.max(1, maxT - minT)) * (W - padL - padR);
    const yOf = (pct) => padT + ((100 - Math.max(0, Math.min(100, pct))) / 100) * (H - padT - padB);
    const grid = [0, 25, 50, 75, 100].map((v) => `<line x1="${padL}" y1="${yOf(v)}" x2="${W - padR}" y2="${yOf(v)}" stroke="currentColor" opacity=".12"/><text x="${padL - 4}" y="${yOf(v) + 3}" text-anchor="end" font-size="9.5" fill="currentColor" opacity=".6">${v}%</text>`).join('');
    const warnLine = `<line x1="${padL}" y1="${yOf(15)}" x2="${W - padR}" y2="${yOf(15)}" stroke="#d32f2f" stroke-dasharray="4 3" opacity=".6"/>`;
    const lines = validSeries.map((s, idx) => {
      const col = palette[idx % palette.length];
      const ptsStr = s.points.map((p) => `${xOf(p.recorded_at).toFixed(1)},${yOf(p.remaining_pct).toFixed(1)}`).join(' ');
      const last = s.points[s.points.length - 1];
      return `${s.points.length > 1 ? `<polyline fill="none" stroke="${col}" stroke-width="2.2" points="${ptsStr}"/>` : ''}<circle cx="${xOf(last.recorded_at).toFixed(1)}" cy="${yOf(last.remaining_pct).toFixed(1)}" r="4" fill="${col}"><title>${esc(s.name)}: ${Math.round(last.remaining_pct)}%</title></circle>`;
    }).join('');
    const legend = validSeries.map((s, idx) => `<span class="small" style="display:inline-flex;align-items:center;gap:4px"><i style="width:10px;height:10px;border-radius:50%;background:${palette[idx % palette.length]};display:inline-block"></i>${esc(s.name)}</span>`).join(' ');
    lineSvg = `<svg viewBox="0 0 ${W} ${H}" style="width:100%;max-height:185px;display:block" role="img" aria-label="Biểu đồ diễn biến hạn mức 24h">${grid}${warnLine}${lines}
      <text x="${padL}" y="${H - 4}" font-size="9.5" fill="currentColor" opacity=".6">${fmtShort(minT)}</text>
      <text x="${W - padR}" y="${H - 4}" text-anchor="end" font-size="9.5" fill="currentColor" opacity=".6">${fmtShort(maxT)}</text></svg>
      <div class="row" style="gap:10px;flex-wrap:wrap;margin-top:4px">${legend}</div>`;
  }
  return `<div class="card" style="margin-bottom:14px">
    <div class="row spread" style="margin-bottom:8px;flex-wrap:wrap;gap:6px">
      <h2 style="margin:0">Biểu đồ Tổng quan Hạn mức &amp; Cảnh báo tụt nhanh</h2>
      <div class="row small muted" style="gap:10px">
        <span><i class="q-leg" style="background:var(--ok)"></i> Còn lại</span>
        <span><i class="q-leg" style="background:#1976d2"></i> AI Hub đã dùng</span>
        <span><i class="q-leg" style="background:#ef6c00"></i> Ứng dụng khác dùng</span>
      </div>
    </div>
    <div class="radar-wrap" style="grid-template-columns:repeat(auto-fit,minmax(300px,1fr))">
      <div>${barRows}</div>
      <div><div class="small muted" style="margin-bottom:4px"><b>Diễn biến % hạn mức còn lại (24 giờ qua)</b> — tự cảnh báo chuông &amp; Telegram nếu tụt ≥20% trong 30 phút</div>${lineSvg}</div>
    </div>
  </div>`;
}

async function viewAgents() {
  if (AGENTS.some((a) => a.login?.status === 'running')) setTimeout(watchLogins, 0);
  const [ov, comp] = await Promise.all([
    api('GET', '/api/quota/overview').catch(() => null),
    api('GET', '/api/company/departments').catch(() => ({ departments: [] })),
  ]);
  const depts = comp?.departments || [];
  const skills = Object.entries(META.skills);
  const color = (s) => `background:hsla(${Math.round((s / 100) * 130)},55%,48%,${0.12 + Math.abs(s - 50) / 130})`;
  const rankAgent = (a) => (a.status === 'connected' ? 0 : a.kind === 'manual' ? 1 : a.status === 'installed' ? 2 : 3);
  const orderedAgents = [...AGENTS].sort((a, b) => rankAgent(a) - rankAgent(b) || (Number(b.enabled) - Number(a.enabled)));
  return `<h1>Đội AI</h1><p class="sub">Hồ sơ năng lực theo từng mô hình/công cụ, theo dõi hạn mức thực tế (tách rõ phần AI Hub dùng vs ứng dụng khác) và cảnh báo khi tụt nhanh.</p>
  ${quotaOverviewChartHtml(ov)}
  <div class="grid">${orderedAgents.map((a) => { const m = a.metrics; return `<div class="card"><div class="row spread"><div class="row" style="flex-wrap:nowrap">${av(a.id, 44)}<div><b>${esc(a.name)}</b><div class="small muted">${esc(a.providerLabel)}${a.model ? ` · <span class="mono">${esc(a.model)}</span>` : ''}</div></div></div>${pill(a.status)}</div>
    ${accountLine(a)}
    ${quotaBox(a)}
    <div class="small" style="margin:6px 0;min-height:36px">${esc(a.status_reason || '')}${a.cooldown_until > Date.now() ? `<br><span class="pill warn">Tạm nghỉ đến ${fmtTime(a.cooldown_until)}</span>` : ''}</div>
    <div class="kpis" style="grid-template-columns:repeat(3,1fr)"><div class="kpi"><span>Hoàn thành</span><b>${pct(m.completionRate)}</b></div><div class="kpi"><span>Đạt lần đầu</span><b>${pct(m.firstPassRate)}</b></div><div class="kpi"><span>Kiểm thử đạt</span><b>${pct(m.testPassRate)}</b></div>
      <div class="kpi"><span>Lỗi gây ra</span><b>${m.bugsCaused}</b></div><div class="kpi"><span>Lỗi phát hiện</span><b>${m.bugsFound}</b></div><div class="kpi"><span>Chi phí</span><b>$${m.costUsd.toFixed(2)}</b></div></div>
    <div class="small muted" style="margin-top:6px">${m.tasks} nhiệm vụ · ${m.runs} lượt gọi (${m.failedRuns} lỗi)${m.avgMinutes ? ` · TB ${m.avgMinutes.toFixed(1)} phút` : ''}</div>
    <div class="row" style="margin-top:10px"><label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" style="width:auto" data-act="enable" data-id="${a.id}" ${a.enabled ? 'checked' : ''}> Tham gia</label>
      ${a.kind !== 'manual' ? `<button data-act="test" data-id="${a.id}">Kiểm tra kết nối</button>` : ''}<button data-act="model" data-id="${a.id}">Model</button>
      ${a.usable && a.kind !== 'manual' ? `<a class="btn" href="#/chat/agent:${esc(a.id)}">Chat</a>` : ''}
      ${a.cooldown_until > Date.now() ? `<button data-act="uncool" data-id="${a.id}">Bỏ tạm nghỉ</button>` : ''}${accountTools(a)}${!['claude', 'chatgpt', 'gemini'].includes(a.id) ? `<button type="button" class="danger" data-act="del-agent" data-id="${a.id}">Xóa</button>` : ''}</div></div>`; }).join('')}</div>
  <div class="card tablewrap" style="margin-top:14px"><h2>Điểm năng lực theo lĩnh vực</h2><p class="small muted">Bấm vào ô để chỉnh tay (được ghi nhật ký). Số nhỏ = số mẫu thực tế.</p>
    <table class="heat"><tr><th>Năng lực</th>${orderedAgents.map((a) => `<th>${esc(a.name)}</th>`).join('')}</tr>
    ${skills.map(([k, label]) => `<tr><td>${esc(label)}</td>${orderedAgents.map((a) => { const c = a.scores[k] || { score: 50, samples: 0 }; return `<td class="s" style="${color(c.score)}" data-act="score" data-id="${a.id}" data-skill="${k}">${Math.round(c.score)}<sub class="muted"> ${c.samples}</sub></td>`; }).join('')}</tr>`).join('')}</table></div>
  <div class="card" style="margin-top:14px">
    <div class="row spread" style="gap:8px;flex-wrap:wrap">
      <div><h2 style="margin:0">Công ty AI – Mây CEO &amp; Phòng ban chuyên môn</h2><p class="small muted" style="margin:4px 0">Tổ chức nhân sự theo 5 phòng ban. Mây CEO tự phân tích yêu cầu: việc đơn giản chỉ giao 1 người, việc phức tạp mới phối hợp nhiều phòng ban và kiểm tra chéo.</p></div>
      <div class="row" style="gap:6px"><button type="button" class="small" data-act="dept-add">+ Phòng ban</button><button type="button" class="small primary" data-act="ceo-test">👑 Hỏi Mây CEO phân công</button></div>
    </div>
    <div id="ceo-plan-box" style="margin:8px 0"></div>
    <div style="display:grid;gap:10px;margin-top:8px">${depts.map((d) => `<details open style="border:1px solid var(--line);border-radius:10px;padding:10px">
      <summary class="row spread" style="cursor:pointer;gap:8px">
        <span><b>${esc(d.icon)} ${esc(d.name)}</b> <span class="small muted">(${d.roles.length} nhân sự) — ${esc(d.description)}</span></span>
        <span class="row" style="gap:6px"><button type="button" class="small" data-act="role-add" data-dept="${esc(d.id)}">+ Nhân sự</button>${d.id !== 'dept_exec' ? `<button type="button" class="small danger" data-act="dept-del" data-id="${esc(d.id)}">Xóa</button>` : ''}</span>
      </summary>
      <div class="grid" style="margin-top:8px;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px">${d.roles.map((r) => {
        const linked = AGENTS.find((a) => a.id === r.agentId);
        return `<div style="padding:8px 10px;border:1px solid var(--line);border-radius:8px;background:var(--bg2)">
          <div class="row spread"><b>${esc(r.name)}</b><span class="small muted">${esc(r.title)}</span></div>
          <div class="small muted" style="margin:4px 0">${esc(r.personality)}</div>
          <div class="small">AI phụ trách: <b>${esc(linked ? linked.name : 'Tự động theo Model Router')}</b></div>
          ${r.skills?.length ? `<div class="row" style="gap:4px;flex-wrap:wrap;margin-top:4px">${r.skills.map((s) => `<span class="pill info">${esc(s)}</span>`).join('')}</div>` : ''}
          <div class="row" style="gap:6px;margin-top:6px"><button type="button" class="small" data-act="role-assign" data-id="${esc(r.id)}" data-dept="${esc(d.id)}" data-agent="${esc(r.agentId)}">Đổi AI phụ trách</button>${r.id !== 'role_ceo' ? `<button type="button" class="small danger" data-act="role-del" data-id="${esc(r.id)}">Xóa</button>` : ''}</div>
        </div>`;
      }).join('')}</div>
    </details>`).join('')}</div>
  </div>
  <div class="card"><h2>Thêm AI mới</h2><p class="small muted">Văn phòng tự mở rộng chỗ ngồi khi có thêm AI.</p><form id="adda" class="grid" style="grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;align-items:end">
    <div><label>Tên hiển thị</label><input name="name" required></div>
    <div><label>Phương thức kết nối</label><select name="provider">${Object.entries(META.providers).map(([k, v]) => `<option value="${k}">${esc(v.label)}</option>`).join('')}</select></div>
    <div><label>Model (tùy chọn)</label><input name="model"></div>
    <div><label>Giá API $/1M token vào</label><input name="priceIn" type="number" step="0.01"></div>
    <div><label>Giá API $/1M token ra</label><input name="priceOut" type="number" step="0.01"></div>
    <div><button class="primary">Thêm</button></div></form></div>`;
}

// ---------- Nhật ký ----------
async function viewAudit() {
  const rows = await api('GET', '/api/audit');
  return `<h1>Nhật ký hệ thống</h1><p class="sub">Audit Log: mọi hành động của AI, bộ điều phối, kết nối ngoài và người dùng.</p>${auditTable(rows)}`;
}
const auditTable = (rows) => `<div class="card tablewrap"><table><tr><th>Thời gian</th><th>Tác nhân</th><th>Hành động</th><th>Chi tiết</th></tr>
  ${rows.map((r) => `<tr><td class="small">${fmtTime(r.created_at)}</td><td>${esc(agentName(r.actor))}</td><td class="mono">${esc(r.action)}</td><td class="mono small" style="word-break:break-all">${esc(r.detail).slice(0, 400)}</td></tr>`).join('')}</table></div>`;

// =====================================================================================
// KẾT NỐI: GitHub, Zalo Bot, Composio (Gmail, Google Drive, 500+ app)
// =====================================================================================
const LEVEL_TEXT = {
  off: 'Tắt', read: 'Chỉ đọc / nhận', approve: 'Gửi cần phê duyệt', auto_owner: 'Tự gửi cho chủ, người khác cần duyệt',
};
async function viewConnectors() {
  const [s, zp, ex] = await Promise.all([
    api('GET', '/api/connectors'),
    api('GET', '/api/connectors/zalo-personal').catch((e) => ({ error: e.message, accounts: [], login: {} })),
    api('GET', '/api/connectors/extras').catch(() => ({ telegram: {}, webhook: {}, folders: [], ollama: {}, remote: {} })),
  ]);
  const tg = ex.telegram || {}, wh = ex.webhook || {}, folders = ex.folders || [], oll = ex.ollama || {}, rem = ex.remote || {}, dsh = ex.dailySheets || {};
  const z = s.zalo, c = s.composio, g = s.github || { level: 'approve', repos: [] };
  const [zpThreads, zpollData] = zp.loggedIn && route[1] === 'zp'
    ? await Promise.all([
      api('GET', '/api/connectors/zalo-personal/threads').catch((e) => ({ error: e.message })),
      api('GET', '/api/zalo-polls').catch(() => ({ currentWeek: '', templates: [], polls: [], compare: { projects: [] } })),
    ])
    : [null, null];
  window.LAST_ZPOLL_DATA = zpollData;
  const zchat = route[1] || '';
  const zpPickerHtml = (id, items, placeholder, initialItems = []) => {
    const list = items || [];
    const initIds = new Set((initialItems || []).map((x) => String(x.threadId || x.id || '')));
    return `<div class="zp-picker" data-zp-picker="${esc(id)}" style="position:relative">
      <input type="text" id="${esc(id)}-search" autocomplete="off" placeholder="${esc(placeholder)}">
      <input type="hidden" name="threadId" id="${esc(id)}" value="">
      <div id="${esc(id)}-tags" class="row" style="gap:4px;flex-wrap:wrap;margin-top:4px;max-height:110px;overflow:auto"></div>
      <div class="card" id="${esc(id)}-menu" hidden style="position:absolute;left:0;right:0;top:38px;z-index:40;max-height:270px;overflow:auto;padding:6px;box-shadow:0 8px 24px rgba(0,0,0,.18)">
        <div class="row spread" style="gap:6px;padding-bottom:6px;margin-bottom:4px;border-bottom:1px solid var(--line);position:sticky;top:0;background:var(--card)">
          <button type="button" class="small primary" data-zp-all="${esc(id)}">Chọn tất cả đang khớp (<span id="${esc(id)}-match-count">${list.length}</span>)</button>
          <div class="row" style="gap:4px">
            <button type="button" class="small ghost" data-zp-clear="${esc(id)}">Bỏ chọn</button>
            <button type="button" class="small ghost" data-zp-done="${esc(id)}">Xong</button>
          </div>
        </div>
        ${list.map((t) => `<label data-zp-pick="${esc(id)}" data-val="${esc(t.id)}" data-label="${esc(t.name)}" style="display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:6px;cursor:pointer;margin:0;font-weight:normal"><input type="checkbox" value="${esc(t.id)}" ${initIds.has(String(t.id)) ? 'checked' : ''} style="width:auto;margin:0"> <span class="small">${t.type === 1 ? '👥 ' : '👤 '}${esc(t.name)}</span></label>`).join('') || '<div class="small muted" style="padding:6px 8px">Không có dữ liệu</div>'}
      </div>
    </div>`;
  };
  const zmsgs = zchat ? await api('GET', `/api/chat/${encodeURIComponent(`zalo:${zchat}`)}`) : [];
  const log = await api('GET', '/api/chat/connectors');
  const lv = (name, cur, levels) => `<select name="level">${levels.map((l) => `<option value="${l}" ${cur === l ? 'selected' : ''}>${LEVEL_TEXT[l]}</option>`).join('')}</select>`;
  const accs = c.accounts || [];
  const accOf = (tk) => accs.find((a) => a.toolkit === tk);
  const extraAccs = accs.filter((a) => !['gmail', 'googledrive'].includes(a.toolkit));
  const ghRepos = g.repos || [];
  const ghSelected = g.defaultRepo || ghRepos[0]?.fullName || '';
  return `<h1>Kết nối</h1><p class="sub">Ưu tiên kênh chính thức (Zalo cá nhân là ngoại lệ, chỉ dùng tài khoản phụ). Mọi hành động gửi/ghi ra ngoài đều đi qua <a href="#/inbox">Phê duyệt</a> (trừ tin Zalo gửi cho chính bạn khi bạn cho phép). Khóa bí mật chỉ lưu trên máy chủ.</p>
  <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(360px,1fr))">
  <div class="card leafy"><div class="row spread"><h2 style="margin:0">GitHub</h2>${g.user ? pill('connected') : g.error ? pill('error', 'Lỗi') : pill('unknown', 'Chưa cấu hình')}</div>
    <p class="small muted">Kết nối qua <b>GitHub CLI (<span class="mono">gh</span>)</b> đã đăng nhập trên máy hoặc Personal Access Token. Xem kho mã nguồn, Issue, PR và tạo Issue có phê duyệt.</p>
    ${g.user ? `<div class="small">Tài khoản: <a href="${esc(g.user.url)}" target="_blank" rel="noopener"><b>@${esc(g.user.login)}</b></a> · nguồn: <span class="pill ok">${g.source === 'token' ? 'Token' : 'gh CLI'}</span> · ${ghRepos.length} repo gần đây</div>` : ''}
    ${g.error ? `<div class="small" style="color:var(--bad)">Lỗi: ${esc(g.error)}</div>` : ''}
    <form id="ghform">
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px">
        <div><label>Mức quyền</label>${lv('github', g.level, ['off', 'read', 'approve'])}</div>
        <div><label>Repository mặc định</label>${ghRepos.length
          ? `<select name="defaultRepo"><option value="">(Chọn repo)</option>${ghRepos.map((r) => `<option value="${esc(r.fullName)}" ${r.fullName === ghSelected ? 'selected' : ''}>${esc(r.fullName)}${r.private ? ' 🔒' : ''}</option>`).join('')}</select>`
          : `<input name="defaultRepo" value="${esc(g.defaultRepo || '')}" placeholder="owner/repo">`}</div>
      </div>
      <label>GitHub Token (tùy chọn — để trống sẽ dùng <span class="mono">gh</span> CLI) ${g.source === 'token' ? '<span class="pill ok">đã lưu</span>' : ''}</label>
      <input name="secret" type="password" autocomplete="new-password" placeholder="${g.source === 'token' ? 'Đã lưu — nhập để thay' : 'ghp_... (không bắt buộc nếu gh đã đăng nhập)'}">
      <div class="row" style="margin-top:10px"><button class="primary">Lưu & kiểm tra</button>${g.source === 'token' ? '<button type="button" data-act="ghdel">Xóa token</button>' : ''}</div>
    </form>
    ${g.user ? `<h3 style="margin-top:12px">Kiểm tra nhanh Repository</h3>
      <form id="ghcheck" class="row" style="flex-wrap:nowrap"><input name="repo" value="${esc(ghSelected)}" placeholder="owner/repo"><button>Xem PR & Issue</button></form><div id="ghout"></div>
      <details style="margin-top:8px"><summary><b>Tạo GitHub Issue</b> (luôn cần phê duyệt)</summary><form id="ghissue"><label>Repository</label><input name="repo" value="${esc(ghSelected)}" required placeholder="owner/repo"><label>Tiêu đề</label><input name="title" required><label>Nội dung</label><textarea name="body"></textarea><div class="row" style="margin-top:8px"><button class="primary">Tạo yêu cầu</button></div></form></details>` : ''}
  </div>

  <div class="card leafy"><div class="row spread"><h2 style="margin:0">Zalo Bot</h2>${z.bot ? pill('connected') : z.configured ? pill('error', z.lastError ? 'Lỗi' : 'Đang kiểm tra') : pill('unknown', 'Chưa cấu hình')}</div>
    <p class="small muted">Nền tảng bot chính thức của Zalo — chỉ cần Bot Token, không cần đăng ký ứng dụng hay OA. Tạo bot: mở Zalo → tìm OA <b>Zalo Bot Manager</b> → <b>Tạo bot</b>; token được gửi qua tin nhắn Zalo cho bạn.</p>
    ${z.bot ? `<div class="small">Bot: <b>${esc(z.bot.account_name || z.bot.id)}</b> · ${z.polling ? 'đang nhận tin' : 'không nhận tin'}${z.lastReceivedAt ? ` · tin gần nhất ${fmtShort(z.lastReceivedAt)}` : ''}</div>` : ''}
    ${z.lastError ? `<div class="small" style="color:var(--bad)">Lỗi: ${esc(z.lastError)}</div>` : ''}
    <form id="zform"><label>Bot Token ${z.configured ? '<span class="pill ok">đã lưu</span>' : ''}</label><input name="secret" type="password" autocomplete="new-password" placeholder="${z.configured ? 'Đã lưu — nhập để thay, để trống giữ nguyên' : '123456789:abc...'}">
      <label>Mức quyền</label>${lv('zalo', z.level, s.levels)}
      <label style="display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" name="notifyApprovals" style="width:auto" ${z.notifyApprovals ? 'checked' : ''}> Báo cho chủ khi có yêu cầu phê duyệt mới</label>
      <label style="display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" name="notifyProjects" style="width:auto" ${z.notifyProjects ? 'checked' : ''}> Báo khi dự án hoàn thành / cần can thiệp</label>
      <div class="row" style="margin-top:10px"><button class="primary">Lưu & kết nối lại</button>${z.configured ? '<button type="button" data-act="zdel">Xóa token</button>' : ''}</div></form>
    <p class="small muted">Lệnh chỉ được thực hiện khi tin đến từ chat bạn đánh dấu <b>Chủ</b>: <span class="mono">/trangthai</span>, <span class="mono">/duan &lt;mục tiêu&gt;</span>, <span class="mono">/duyet</span> (chỉ xem; duyệt trong Hub). Tin thường được chuyển vào Chat chung. Thông báo tự động chỉ gửi ở mức "Tự gửi cho chủ".</p>
    <h3>Người đã nhắn cho bot</h3>
    ${z.contacts.length ? `<div class="tablewrap"><table><tr><th>Tên</th><th>Tin cuối</th><th></th></tr>${z.contacts.map((ct) => { const own = z.owners.some((o) => o.id === ct.chat_id); return `<tr><td><b>${esc(ct.name)}</b>${own ? ' <span class="pill acc">Chủ</span>' : ''}<div class="mono small muted">${esc(ct.chat_id)}</div></td><td class="small">${esc(ct.last_text)}<div class="muted">${fmtTime(ct.last_at)}</div></td>
      <td><div class="row"><a class="btn" href="#/connectors/${encodeURIComponent(ct.chat_id)}">Hội thoại</a><button data-act="zowner" data-id="${esc(ct.chat_id)}" data-v="${own ? '' : '1'}">${own ? 'Bỏ chủ' : 'Đặt làm chủ'}</button></div></td></tr>`; }).join('')}</table></div>` : '<div class="small muted">Chưa có ai nhắn. Hãy mở bot trên Zalo và gửi một tin bất kỳ.</div>'}
    ${zchat ? `<h3 style="margin-top:12px">Hội thoại với ${esc(z.contacts.find((x) => x.chat_id === zchat)?.name || zchat)}</h3>
      <div class="chatlog" style="max-height:300px;border:1px dashed var(--line2);border-radius:12px">${zmsgs.map((m) => `<div class="bubble ${m.author === 'hub' ? 'me' : ''}">${m.author === 'hub' ? '<div class="by">AI Hub</div>' : `<div class="by">${esc(m.meta?.name || 'Zalo')}</div>`}${esc(m.content)}<div class="small muted">${fmtShort(m.created_at)}</div></div>`).join('') || '<div class="muted small">Chưa có tin.</div>'}</div>
      <form id="zsend" class="chatform" style="border:0;background:none;padding:8px 0"><textarea name="text" maxlength="2000" placeholder="Nội dung (tối đa 2000 ký tự) — sẽ tạo yêu cầu phê duyệt nếu cần"></textarea><button class="primary">Gửi</button></form>` : ''}
  </div>

  <div class="card leafy"><div class="row spread"><h2 style="margin:0">Zalo cá nhân</h2>${zp.loggedIn ? pill('connected') : zp.login?.status === 'waiting' ? '<span class="pill warn">Chờ quét QR</span>' : pill('unknown', 'Chưa đăng nhập')}</div>
    <p class="small muted">Đăng nhập Zalo cá nhân độc lập trực tiếp trong AI Hub bằng mã QR. Phiên đăng nhập lưu riêng trong thư mục của Hub; mọi hành động gửi tin đều đi qua <a href="#/inbox">Phê duyệt</a>.</p>
    ${zp.error ? `<div class="small" style="color:var(--bad)">Lỗi: ${esc(zp.error)}</div>` : ''}
    ${zp.login?.error ? `<div class="small" style="color:var(--bad)">${esc(zp.login.error)}</div>` : ''}
    ${zp.accounts?.length ? `<div class="small">Tài khoản: ${zp.accounts.map((a) => `<b>${esc(a.name || a.id)}</b>${a.id ? ` <span class="mono muted">${esc(a.id)}</span>` : ''}`).join(', ')}${zp.syncedMessages != null ? ` · <span class="muted">đã đồng bộ ${zp.syncedMessages} tin nhắn${zp.lastMessageAt ? ` (mới nhất: ${fmtTime(zp.lastMessageAt)})` : ''}</span>` : ''}${zp.loggedIn && !zp.listening ? ' · <span style="color:var(--bad)">Đang tạm ngắt lắng nghe</span>' : ''}</div>` : ''}
    ${zp.login?.status === 'waiting' && zp.login.qr ? `<div style="text-align:center;margin:10px 0"><img src="${esc(zp.login.qr)}" alt="Mã QR Zalo" style="width:220px;height:220px;background:#fff;padding:8px;border-radius:12px"><div class="small">Mở app Zalo trên điện thoại → Quét mã QR để đăng nhập. Mã hết hạn sau khoảng 3 phút.</div></div>` : ''}
    ${zp.login?.status === 'starting' ? '<div class="small muted">Đang tạo mã QR…</div>' : ''}
    <div class="row" style="margin-top:10px">
      ${['starting', 'waiting'].includes(zp.login?.status) ? '<button data-act="zpcancel">Huỷ</button>' : `<button class="primary" data-act="zplogin">${zp.loggedIn ? 'Đăng nhập lại (QR)' : 'Hiện mã QR'}</button>`}
      ${zp.loggedIn ? `<button type="button" data-act="zpsync" title="Kéo lại tin nhắn 7 ngày qua (cần bấm xác nhận trên điện thoại Zalo)">Đồng bộ tin cũ (xác nhận trên ĐT)</button><a class="btn" href="#/connectors/zp">Cuộc chat gần đây</a><a class="btn" href="#/connectors/zp">Bình chọn nhóm Zalo</a><button data-act="zplogout">Đăng xuất</button>` : ''}
    </div>
    ${zpThreads ? (zpThreads.error ? `<div class="small" style="color:var(--bad);margin-top:8px">Lỗi: ${esc(zpThreads.error)}</div>` : `<h3 style="margin-top:12px">Cuộc chat gần đây</h3>
      <form id="zpsend"><label>Gửi tới (gõ tên để tìm và chọn)</label>${zpPickerHtml('zp-send-thread', zpThreads, 'Gõ tên nhóm hoặc người nhận để lọc…')}
      <label>Nội dung</label><textarea name="text" maxlength="2000" required placeholder="Tối đa 2000 ký tự — sẽ tạo yêu cầu phê duyệt"></textarea>
      <div class="row" style="margin-top:8px"><button class="primary">Tạo yêu cầu gửi</button></div></form>
      <details style="margin-top:10px" open><summary><b>Quản lý bình chọn nhóm Zalo (Mẫu, Nhân bản, Hàng loạt, So sánh tuần)</b></summary>
        ${(() => {
          const groups = zpThreads.filter((t) => t.type === 1);
          const tpls = zpollData?.templates || [];
          const cmpProjects = zpollData?.compare?.projects || [];
          const curWeek = zpollData?.currentWeek || '';
          const statusLabel = { pending: 'Chờ duyệt', active: 'Đang mở', rejected: 'Đã từ chối', locked: 'Đã khóa' };
          return `<div style="margin-top:10px;display:grid;gap:12px">
            <form id="zppoll" class="card" style="box-shadow:none;margin:0;padding:12px">
              <div class="row spread" style="margin-bottom:6px;gap:8px;flex-wrap:wrap"><b>Tạo bình chọn mới / Lưu làm mẫu</b><button type="button" class="small" data-act="zppoll-preset-progress">📋 Nạp mẫu: Tiến độ dự án (4 nhóm I–IV)</button></div>
              <div class="small muted" style="margin-bottom:6px">Hỗ trợ biến: <span class="mono">{du_an}</span>, <span class="mono">{tuan}</span>, <span class="mono">{ngay}</span>, <span class="mono">{nhom}</span></div>
              <label>Nhóm Zalo (gõ để tìm và chọn nhiều nhóm)</label>${zpPickerHtml('zp-poll-thread', groups, 'Gõ tên nhóm Zalo…')}
              <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">
                <div><label>Tuần báo cáo</label><input name="weekLabel" id="zp-poll-week" value="${esc(curWeek)}" placeholder="vd: Tuần 50/2026"></div>
                <div><label>Tên mẫu (nếu muốn lưu dùng lại)</label><input name="templateName" id="zp-poll-tplname" placeholder="vd: Báo cáo tiến độ tuần"></div>
              </div>
              <label>Câu hỏi bình chọn</label><input name="question" id="zp-poll-q" maxlength="500" required placeholder="vd: Tiến độ {tuan} hiện đang ở mức nào?">
              <label>Các phương án (mỗi dòng 1 phương án, ít nhất 2 dòng)</label><textarea name="options" id="zp-poll-opts" rows="3" required placeholder="Đạt tiến độ&#10;Chậm nhẹ (1-2 ngày)&#10;Cần hỗ trợ gấp"></textarea>
              <div class="row" style="gap:14px;margin:6px 0;flex-wrap:wrap">
                <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" name="allowMultiChoices" id="zp-poll-multi" style="width:auto"> Cho chọn nhiều phương án</label>
                <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" name="allowAddNewOption" id="zp-poll-addopt" checked style="width:auto"> Cho thành viên thêm phương án</label>
                <label style="display:flex;gap:6px;align-items:center;margin:0"><input type="checkbox" name="isAnonymous" id="zp-poll-anon" style="width:auto"> Bình chọn ẩn danh</label>
              </div>
              <label>Tin nhắn nhắc kèm theo (tùy chọn)</label><input name="note" id="zp-poll-note" maxlength="1000" placeholder="vd: Mời anh em kỹ sư vào bình chọn {tuan}">
              <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">
                <button class="primary">Tạo yêu cầu bình chọn</button>
                <button type="button" data-act="zptpl-save">Lưu thành mẫu dùng nhiều lần</button>
              </div>
            </form>

            ${tpls.length ? `<div class="card" style="box-shadow:none;margin:0;padding:12px">
              <b>Mẫu bình chọn đã lưu (${tpls.length})</b>
              <div style="margin-top:6px;display:grid;gap:6px">${tpls.map((t) => `<div class="row spread" style="padding:6px 8px;border:1px solid var(--line);border-radius:8px;gap:8px">
                <div class="small"><b>${esc(t.name)}</b>${t.groupName ? ` · <span class="muted">${esc(t.groupName)}</span>` : ''}<div class="muted">${esc(t.question)} (${t.options.length} phương án)</div></div>
                <div class="row" style="gap:6px;flex:none"><button type="button" class="small" data-act="zptpl-use" data-id="${esc(t.id)}">Dùng mẫu</button><button type="button" class="small danger" data-act="zptpl-del" data-id="${esc(t.id)}">Xóa</button></div>
              </div>`).join('')}</div>
            </div>` : ''}

            <details class="card" style="box-shadow:none;margin:0;padding:12px"><summary><b>Tạo hàng loạt cho nhiều dự án</b></summary>
              <form id="zppoll-batch" style="margin-top:8px">
                <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
                  <div><label>Chọn mẫu bình chọn</label><select name="templateId" required>${tpls.map((t) => `<option value="${esc(t.id)}">${esc(t.name)}</option>`).join('') || '<option value="">(Hãy lưu ít nhất 1 mẫu ở trên)</option>'}</select></div>
                  <div><label>Tuần áp dụng</label><input name="weekLabel" value="${esc(curWeek)}" required></div>
                </div>
                <label>Danh sách dự án &amp; nhóm Zalo (mỗi dòng: <span class="mono">Tên dự án | Tên nhóm Zalo</span>)</label>
                <textarea name="items" rows="4" required placeholder="SLP Tiến Du | Nhóm Kỹ sư Tiến Du&#10;Mascot Gia Lai | Nhóm Kỹ sư MGL"></textarea>
                <div class="row" style="margin-top:8px"><button class="primary" ${tpls.length ? '' : 'disabled'}>Tạo hàng loạt phiếu Phê duyệt</button></div>
              </form>
            </details>

            <div class="card" style="box-shadow:none;margin:0;padding:12px">
              <b>📅 Đặt lịch tự động gửi bình chọn hàng tuần</b>
              <div class="small muted" style="margin:4px 0 8px">Dùng chính danh sách nhóm, câu hỏi &amp; phương án bạn đang chọn ở trên để tự chạy mỗi tuần (tự đổi sang tuần mới).</div>
              <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
                <div><label>Thứ gửi hàng tuần</label><select id="zp-sched-day">
                  <option value="1">Thứ Hai</option><option value="2">Thứ Ba</option><option value="3">Thứ Tư</option>
                  <option value="4">Thứ Năm</option><option value="5">Thứ Sáu</option><option value="6">Thứ Bảy</option><option value="0">Chủ Nhật</option>
                </select></div>
                <div><label>Giờ gửi</label><input id="zp-sched-time" type="time" value="08:00"></div>
              </div>
              <label style="display:flex;gap:6px;align-items:center;margin:8px 0 6px"><input type="checkbox" id="zp-sched-autosend" style="width:auto"> Tự động đăng thẳng lên nhóm Zalo (không cần chờ Phê duyệt)</label>
              <div class="row" style="gap:8px;margin-bottom:8px"><button type="button" class="primary small" data-act="zpoll-sched-create">Đặt lịch hàng tuần</button></div>
              ${(() => {
                const scheds = zpollData?.schedules || [];
                const dayName = { 1: 'Thứ 2', 2: 'Thứ 3', 3: 'Thứ 4', 4: 'Thứ 5', 5: 'Thứ 6', 6: 'Thứ 7', 0: 'Chủ nhật' };
                return scheds.length ? `<div style="display:grid;gap:6px">${scheds.map((sc) => {
                  let pl = {};
                  try { pl = JSON.parse(sc.prompt || '{}'); } catch {}
                  const dTxt = (sc.days || []).map((d) => dayName[d] || d).join(', ');
                  if (sc.target === 'zalo_sheets_weekly') {
                    return `<div style="padding:6px 8px;border:1px solid var(--line);border-radius:8px;display:grid;gap:6px">
                      <div class="row spread" style="gap:8px;flex-wrap:wrap">
                        <div class="small"><b>📊 ${esc(sc.title)}</b> · ${esc(dTxt)} lúc <b>${esc(sc.time_hm)}</b> · Tab <b>${esc(pl.sheetName || 'Tiến độ dự án')}</b> · ${pl.autoWrite ? '<span class="pill ok">Ghi thẳng Sheets</span>' : '<span class="pill warn">Qua Phê duyệt</span>'}
                          <div class="muted">${sc.enabled ? (sc.next_run_at ? `Chạy kế tiếp: ${fmtTime(sc.next_run_at)}` : 'Đang bật') : 'Đang tạm tắt'}${sc.last_note ? ` · ${esc(sc.last_note)}` : ''}</div>
                        </div>
                        <div class="row" style="gap:4px;flex:none">
                          <button type="button" class="small" data-act="zpoll-sched-run" data-id="${esc(sc.id)}">Chạy ngay</button>
                          <button type="button" class="small" data-act="zpoll-sched-toggle" data-id="${esc(sc.id)}" data-enabled="${sc.enabled ? '1' : '0'}">${sc.enabled ? 'Tạm tắt' : 'Bật'}</button>
                          <button type="button" class="small danger" data-act="zpoll-sched-del" data-id="${esc(sc.id)}">Xóa</button>
                        </div>
                      </div>
                    </div>`;
                  }
                  return `<div style="padding:6px 8px;border:1px solid var(--line);border-radius:8px;display:grid;gap:8px">
                    <div class="row spread" style="gap:8px;flex-wrap:wrap">
                      <div class="small"><b>${esc(sc.title)}</b> · ${esc(dTxt)} lúc <b>${esc(sc.time_hm)}</b> · ${pl.items?.length || 0} nhóm · ${pl.autoSend ? '<span class="pill ok">Đăng thẳng</span>' : '<span class="pill warn">Qua Phê duyệt</span>'}
                        <div class="muted">${sc.enabled ? (sc.next_run_at ? `Chạy kế tiếp: ${fmtTime(sc.next_run_at)}` : 'Đang bật') : 'Đang tạm tắt'}${sc.last_note ? ` · ${esc(sc.last_note)}` : ''}</div>
                      </div>
                      <div class="row" style="gap:4px;flex:none">
                        <button type="button" class="small" data-act="zpoll-sched-edit" data-id="${esc(sc.id)}">✎ Sửa</button>
                        <button type="button" class="small" data-act="zpoll-sched-run" data-id="${esc(sc.id)}">Chạy ngay</button>
                        <button type="button" class="small" data-act="zpoll-sched-toggle" data-id="${esc(sc.id)}" data-enabled="${sc.enabled ? '1' : '0'}">${sc.enabled ? 'Tạm tắt' : 'Bật'}</button>
                        <button type="button" class="small danger" data-act="zpoll-sched-del" data-id="${esc(sc.id)}">Xóa</button>
                      </div>
                    </div>
                    <div id="zp-sched-edit-${esc(sc.id)}" hidden style="padding-top:8px;border-top:1px dashed var(--line)">
                      <label>Danh sách nhóm Zalo nhận bình chọn (gõ để thêm/bớt nhóm)</label>
                      ${zpPickerHtml(`zp-sched-grp-${sc.id}`, groups, 'Gõ tên nhóm để tìm & chọn…', pl.items || [])}
                      <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:6px">
                        <div><label>Thứ gửi hàng tuần</label><select id="zp-se-day-${esc(sc.id)}">${[1, 2, 3, 4, 5, 6, 0].map((d) => `<option value="${d}" ${(sc.days || [])[0] === d ? 'selected' : ''}>${dayName[d]}</option>`).join('')}</select></div>
                        <div><label>Giờ gửi</label><input id="zp-se-time-${esc(sc.id)}" type="time" value="${esc(sc.time_hm || '08:00')}"></div>
                      </div>
                      <label>Câu hỏi bình chọn</label><input id="zp-se-q-${esc(sc.id)}" value="${esc(pl.question || '')}" maxlength="500">
                      <label>Các phương án (mỗi dòng 1 phương án)</label><textarea id="zp-se-opts-${esc(sc.id)}" rows="4">${esc((pl.options || []).join('\n'))}</textarea>
                      <label>Tin nhắn nhắc kèm theo</label><input id="zp-se-note-${esc(sc.id)}" value="${esc(pl.note || '')}" maxlength="1000">
                      <label style="display:flex;gap:6px;align-items:center;margin:6px 0"><input type="checkbox" id="zp-se-auto-${esc(sc.id)}" ${pl.autoSend ? 'checked' : ''} style="width:auto"> Tự động đăng thẳng lên nhóm Zalo</label>
                      <div class="row" style="gap:6px;margin-top:6px">
                        <button type="button" class="small primary" data-act="zpoll-sched-save" data-id="${esc(sc.id)}">Lưu thay đổi</button>
                        <button type="button" class="small ghost" data-act="zpoll-sched-cancel" data-id="${esc(sc.id)}">Hủy</button>
                      </div>
                    </div>
                  </div>`;
                }).join('')}</div>` : '<div class="small muted">Chưa có lịch gửi bình chọn hàng tuần nào.</div>';
              })()}
            </div>

            <div class="card" style="box-shadow:none;margin:0;padding:12px">
              <div class="row spread" style="margin-bottom:8px;gap:8px;flex-wrap:wrap"><b>Lịch sử &amp; So sánh tiến độ theo tuần</b><button type="button" class="small" data-act="zpoll-sync-all">Cập nhật kết quả từ Zalo</button></div>
              <div class="row" style="gap:6px;margin-bottom:8px;flex-wrap:wrap">
                <input id="zp-sheets-url" value="${esc(localStorage.getItem('aihub_zp_sheets_url') || '')}" placeholder="Dán link Google Sheets (https://docs.google.com/spreadsheets/d/...)" style="flex:2;min-width:220px">
                <input id="zp-sheets-tab" value="${esc(localStorage.getItem('aihub_zp_sheets_tab') === 'Tiến độ Zalo' || !localStorage.getItem('aihub_zp_sheets_tab') ? 'Tiến độ dự án' : localStorage.getItem('aihub_zp_sheets_tab'))}" placeholder="Tên tab" style="flex:1;min-width:110px">
                <button type="button" class="small primary" data-act="zpoll-push-sheets">📊 Đẩy lên Google Sheets</button>
              </div>
              <details style="margin-bottom:10px;padding:8px 10px;border:1px dashed var(--line);border-radius:8px"><summary class="small"><b>📅 Đặt lịch hàng tuần tự đồng bộ bình chọn &amp; đẩy lên Google Sheets</b> (dùng 1 bình chọn cố định cho cả dự án)</summary>
                <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px;margin-top:8px">
                  <div><label>Thứ đẩy hàng tuần</label><select id="zp-sh-day">
                    <option value="5">Thứ Sáu</option><option value="6">Thứ Bảy</option><option value="1">Thứ Hai</option>
                    <option value="2">Thứ Ba</option><option value="3">Thứ Tư</option><option value="4">Thứ Năm</option><option value="0">Chủ Nhật</option>
                  </select></div>
                  <div><label>Giờ đẩy</label><input id="zp-sh-time" type="time" value="17:00"></div>
                </div>
                <label style="display:flex;gap:6px;align-items:center;margin:6px 0"><input type="checkbox" id="zp-sh-autowrite" style="width:auto"> Tự động ghi thẳng lên Google Sheets (không cần chờ Phê duyệt)</label>
                <div class="row" style="gap:8px"><button type="button" class="small primary" data-act="zpoll-sheets-sched">Đặt lịch đẩy Google Sheets hàng tuần</button></div>
              </details>
              ${cmpProjects.length ? cmpProjects.map((pr) => `<div style="margin-bottom:10px;padding:8px;border:1px solid var(--line);border-radius:8px">
                <div class="small" style="font-weight:600;margin-bottom:6px">${esc(pr.projectName)}</div>
                <div style="display:grid;gap:6px">${pr.weeks.map((w) => {
                  const delta = w.deltaVotes == null ? '' : (w.deltaVotes > 0 ? ` <span style="color:var(--ok)">(+${w.deltaVotes})</span>` : (w.deltaVotes < 0 ? ` <span style="color:var(--bad)">(${w.deltaVotes})</span>` : ''));
                  const voted = (w.options || []).filter((o) => o.votes > 0);
                  const votedTxt = voted.length
                    ? voted.map((o) => `<span class="pill ok">${esc(o.content)}: <b>${o.votes}</b></span>`).join(' ')
                    : '<span class="muted">Chưa có phiếu</span>';
                  return `<div class="small" style="padding:6px 8px;background:var(--bg2);border-radius:6px">
                    <div class="row spread" style="gap:6px;flex-wrap:wrap">
                      <span><b>${esc(w.weekLabel)}</b> · ${esc(statusLabel[w.status] || w.status)}</span>
                      <span>Tổng: <b>${w.totalVotes}</b>${delta}</span>
                    </div>
                    <div class="muted" style="margin:3px 0">${esc(w.question)}</div>
                    <div class="row" style="gap:4px;flex-wrap:wrap;margin:4px 0">${votedTxt}</div>
                    ${(w.options || []).length ? `<details style="margin:2px 0 4px"><summary class="muted" style="cursor:pointer">Xem đủ ${(w.options || []).length} mức</summary><div class="muted" style="margin-top:4px">${(w.options || []).map((o) => `${esc(o.content)}: <b>${o.votes}</b>`).join(' · ')}</div></details>` : ''}
                    <div class="row" style="gap:4px;flex-wrap:wrap;margin-top:4px">
                      ${w.status === 'active' ? `<button type="button" class="small" data-act="zpoll-sync" data-id="${esc(w.id)}">Cập nhật</button><button type="button" class="small" data-act="zpoll-add-opt" data-id="${esc(w.id)}">+ Phương án</button>` : ''}
                      <button type="button" class="small" data-act="zpoll-clone" data-id="${esc(w.id)}">Nhân bản</button>
                      <button type="button" class="small" data-act="zpoll-recreate" data-id="${esc(w.id)}">✎ Sửa &amp; tạo lại</button>
                    </div>
                  </div>`;
                }).join('')}</div>
              </div>`).join('') : '<div class="small muted">Chưa có bình chọn nào được tạo.</div>'}
            </div>
          </div>`;
        })()}
      </details>`) : ''}
  </div>

  <div class="card leafy"><div class="row spread"><h2 style="margin:0">Composio — 500+ Ứng dụng</h2>${c.configured ? (c.error ? pill('error') : pill('connected')) : pill('unknown', 'Chưa cấu hình')}</div>
    <p class="small muted">Cổng đa ứng dụng Composio (Gmail, Google Drive, Google Sheets, Notion, GitHub, Slack…). Dán API key (<span class="mono">ck_…</span> hoặc <span class="mono">ak_…</span>) từ Composio Dashboard rồi lưu.</p>
    ${c.error ? `<div class="small" style="color:var(--bad)">Lỗi: ${esc(c.error)}</div>` : ''}
    <form id="cform"><label>Composio API key ${c.configured ? '<span class="pill ok">đã lưu</span>' : ''}</label><input name="secret" type="password" autocomplete="new-password" placeholder="${c.configured ? 'Đã lưu — nhập để thay' : 'ak_... hoặc ck_...'}">
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px"><div><label>User ID trong Composio</label><input name="userId" value="${esc(c.userId)}"></div><div><label>Mức quyền</label>${lv('composio', c.level, ['off', 'read', 'approve'])}</div>
      <div><label>Auth Config ID — Gmail</label><input name="ac_gmail" value="${esc(c.authConfigs?.gmail || '')}" placeholder="ac_..."></div><div><label>Auth Config ID — Drive</label><input name="ac_googledrive" value="${esc(c.authConfigs?.googledrive || '')}" placeholder="ac_..."></div></div>
      <div class="row" style="margin-top:10px"><button class="primary">Lưu</button>${c.configured ? '<button type="button" data-act="cdel">Xóa key</button>' : ''}</div></form>
    <h3 style="margin-top:12px">Tài khoản đã kết nối</h3>
    <div class="row">${[['gmail', 'Gmail'], ['googledrive', 'Google Drive'], ['googlesheets', 'Google Sheets'], ['googlecalendar', 'Google Calendar']].map(([tk, lb]) => { const a = accOf(tk); return `<span class="pill ${a?.status === 'ACTIVE' ? 'ok' : ''}">${lb}: ${esc(a?.status || 'chưa kết nối')}</span>${c.configured ? `<button data-act="clink" data-id="${tk}">${a ? 'Kết nối lại' : 'Kết nối'}</button>` : ''}`; }).join('')}
      ${extraAccs.filter((a) => !['googlesheets', 'googlecalendar'].includes(a.toolkit)).map((a) => `<span class="pill ${a.status === 'ACTIVE' ? 'ok' : ''}">${esc(a.toolkit || 'app')}: ${esc(a.status || '')}</span>`).join('')}</div>
    ${accOf('gmail')?.status === 'ACTIVE' ? `<h3 style="margin-top:14px">Gmail</h3>
      <form id="gfetch" class="row" style="flex-wrap:nowrap"><input name="q" placeholder="Truy vấn Gmail, vd is:unread newer_than:2d"><button>Xem email</button></form><div id="gout"></div>
      <details style="margin-top:8px"><summary><b>Soạn email</b> (luôn cần phê duyệt trước khi gửi)</summary><form id="gsend"><label>Tới</label><input name="to" type="email" required><label>Tiêu đề</label><input name="subject"><label>Nội dung</label><textarea name="body"></textarea><div class="row" style="margin-top:8px"><button class="primary">Tạo yêu cầu gửi</button></div></form></details>` : ''}
    ${accOf('googledrive')?.status === 'ACTIVE' ? `<h3 style="margin-top:14px">Google Drive</h3>
      <form id="dfind" class="row" style="flex-wrap:nowrap"><input name="q" placeholder="Tên tệp, vd: báo cáo"><button>Tìm tệp</button></form><div id="dout"></div>` : ''}
  </div>

  <div class="card leafy"><div class="row spread"><h2 style="margin:0">Telegram Bot (2 chiều)</h2>${tg.bot ? pill('connected') : tg.lastError ? pill('error', 'Lỗi') : pill('unknown', 'Chưa cấu hình')}</div>
    <p class="small muted">Tự gửi báo cáo <b>Lịch hẹn (08:00 / 13:30)</b> và cảnh báo <b>Phê duyệt</b> về điện thoại; nhắn trên Telegram là AI Hub tự làm và trả lời ngược lại.</p>
    ${tg.bot ? `<div class="small">Bot: <b>@${esc(tg.bot.username)}</b> · ${tg.polling ? 'đang nhận tin' : 'tạm dừng'}</div>` : ''}
    ${tg.lastError ? `<div class="small" style="color:var(--bad)">Lỗi: ${esc(tg.lastError)}</div>` : ''}
    <form id="tgform">
      <label>Bot Token (tạo qua @BotFather) ${tg.configured ? '<span class="pill ok">đã lưu</span>' : ''}</label>
      <input name="secret" type="password" autocomplete="new-password" placeholder="${tg.configured ? 'Đã lưu — nhập để thay' : '123456:ABC-DEF...'}">
      <label>Chat ID Chủ nhân (nhắn <span class="mono">/start</span> cho bot để lấy)</label>
      <input name="ownerChatId" value="${esc(tg.ownerChatId || '')}" placeholder="vd: 123456789">
      <label style="display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" name="notifySchedules" style="width:auto" ${tg.notifySchedules !== false ? 'checked' : ''}> Tự gửi báo cáo Lịch hẹn về Telegram</label>
      <label style="display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" name="notifyApprovals" style="width:auto" ${tg.notifyApprovals !== false ? 'checked' : ''}> Báo khi có mục Phê duyệt mới</label>
      <div class="row" style="margin-top:10px"><button class="primary">Lưu &amp; kết nối</button>${tg.configured && tg.ownerChatId ? '<button type="button" data-act="tg-test">Gửi tin thử</button>' : ''}</div>
    </form>
    ${(tg.contacts || []).length ? `<div class="small" style="margin-top:8px"><b>Người vừa nhắn bot:</b> ${tg.contacts.map((ct) => `<button type="button" class="small" data-act="tg-owner" data-id="${esc(ct.chatId)}">Đặt ${esc(ct.name)} (${esc(ct.chatId)}) làm Chủ</button>`).join(' ')}</div>` : ''}
  </div>

  <div class="card leafy"><div class="row spread"><h2 style="margin:0">Đẩy tin nhắn hàng ngày lên Google Sheets</h2><span class="pill ${(dsh.schedules || []).some((x) => x.enabled) ? 'ok' : 'info'}">${(dsh.schedules || []).some((x) => x.enabled) ? 'Đang bật tự động' : 'Thủ công / Chưa hẹn'}</span></div>
    <p class="small muted">Tự động gom tin nhắn trong ngày (Zalo cá nhân &amp; Chat AI Hub), tự tạo tab mới (hoặc file mới) theo ngày trên Google Drive và ghi thẳng vào giờ hẹn hàng ngày.</p>
    <form id="dshform">
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
        <div><label>Nguồn tin nhắn</label><select name="sources">
          <option value="zalo,chat">Cả hai (Zalo cá nhân &amp; Chat AI Hub)</option>
          <option value="zalo">Chỉ Zalo cá nhân</option>
          <option value="chat">Chỉ Chat AI Hub</option>
        </select></div>
        <div><label>Cách lưu trên Google Drive</label><select name="mode">
          <option value="tab_per_day">Mỗi ngày 1 tab mới (DD-MM-YYYY)</option>
          <option value="file_per_day">Mỗi ngày 1 file Google Sheets mới</option>
        </select></div>
      </div>
      <label>Link hoặc mã Google Sheets có sẵn (để trống nếu muốn tự tạo file mới trên Drive)</label>
      <input name="urlOrId" id="dsh-url" value="${esc(dsh.defaultSpreadsheetUrl || localStorage.getItem('aihub_dsh_url') || '')}" placeholder="https://docs.google.com/spreadsheets/d/... (có thể để trống)">
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
        <div><label>Tên file (nếu tự tạo mới)</label><input name="fileTitle" value="AI Hub - Nhật ký tin nhắn"></div>
        <div><label>Giờ tự động ghi hàng ngày</label><input name="time_hm" type="time" value="18:00"></div>
      </div>
      <div class="row" style="margin-top:8px;gap:8px;flex-wrap:wrap">
        <button class="primary">Đặt lịch tự động hàng ngày</button>
        <button type="button" data-act="dsh-run-now">Đẩy ngay tin nhắn hôm nay</button>
      </div>
    </form>
    ${(dsh.schedules || []).length ? `<div style="margin-top:10px;display:grid;gap:6px">${dsh.schedules.map((sc) => {
      let pl = {};
      try { pl = JSON.parse(sc.prompt || '{}'); } catch {}
      return `<div class="row spread" style="padding:6px 8px;border:1px solid var(--line);border-radius:8px;gap:8px;flex-wrap:wrap">
        <div class="small"><b>${esc(sc.title)}</b> · Hàng ngày lúc <b>${esc(sc.time_hm)}</b> · ${pl.mode === 'file_per_day' ? 'File mới mỗi ngày' : 'Tab mới mỗi ngày'}
          <div class="muted">${sc.enabled ? (sc.next_run_at ? `Chạy kế tiếp: ${fmtTime(sc.next_run_at)}` : 'Đang bật') : 'Đang tạm tắt'}${sc.last_note ? ` · ${esc(sc.last_note)}` : ''}</div>
        </div>
        <div class="row" style="gap:4px;flex:none">
          <button type="button" class="small" data-act="zpoll-sched-run" data-id="${esc(sc.id)}">Chạy ngay</button>
          <button type="button" class="small" data-act="zpoll-sched-toggle" data-id="${esc(sc.id)}" data-enabled="${sc.enabled ? '1' : '0'}">${sc.enabled ? 'Tạm tắt' : 'Bật'}</button>
          <button type="button" class="small danger" data-act="zpoll-sched-del" data-id="${esc(sc.id)}">Xóa</button>
        </div>
      </div>`;
    }).join('')}</div>` : ''}
    ${(dsh.recent || []).length ? `<div class="small muted" style="margin-top:8px">Gần nhất: ${dsh.recent.slice(0, 3).map((r) => `<a href="https://docs.google.com/spreadsheets/d/${esc(r.spreadsheetId)}" target="_blank" rel="noopener">${esc(r.tabName)} (${r.totalRows} dòng)</a>`).join(' · ')}</div>` : ''}
  </div>

  <div class="card"><div class="row spread"><h2 style="margin:0">Webhook phần mềm nội bộ</h2><span class="pill ok">Sẵn sàng</span></div>
    <p class="small muted">Cho phép phần mềm nội bộ (Đông Á Hồ sơ, ERP, n8n, Make…) bắn thông báo thẳng vào AI Hub để đội AI tự xử lý và báo về Telegram.</p>
    <div class="small"><b>URL nhận (POST):</b> <span class="mono">${esc(wh.url || '')}</span></div>
    <div class="small" style="margin:4px 0"><b>Header <span class="mono">x-webhook-secret</span>:</b> <span class="mono">${esc(wh.secret || '')}</span></div>
    <pre class="small" style="margin:6px 0">{"source":"dong-a","title":"Hồ sơ mới","message":"Nội dung cần AI xử lý","autoAsk":true}</pre>
    <div class="row" style="gap:6px;flex-wrap:wrap"><button type="button" class="small" data-act="wh-copy" data-v="${esc(wh.secret || '')}">Chép secret</button><button type="button" class="small" data-act="wh-rotate">Đổi mã mới</button><button type="button" class="primary small" data-act="wh-test" title="Gửi thử sự kiện mẫu vào Chat không tốn token AI">Gửi thử mẫu (0 token)</button></div>
  </div>

  <div class="card"><div class="row spread"><h2 style="margin:0">Thư mục Excel / Hồ sơ Windows</h2><span class="pill info">${folders.length} thư mục</span></div>
    <p class="small muted">Tự quét các file <span class="mono">.xlsx / .csv / .docx</span> mới cập nhật trong thư mục trên máy Windows để AI đọc đối chiếu khi bạn hỏi trong Chat.</p>
    <form id="fldform" class="row" style="gap:6px;margin:8px 0">
      <input name="label" placeholder="Tên gợi nhớ (vd: Hồ sơ 2026)" style="flex:1;min-width:120px">
      <input name="folderPath" required placeholder="Đường dẫn (vd: D:\\HO SO 2026)" style="flex:2;min-width:180px">
      <button class="primary">Thêm</button>
    </form>
    ${folders.length ? folders.map((f) => `<div class="small" style="padding:6px 0;border-bottom:1px dashed var(--line)">
      <div class="row spread"><span><b>${esc(f.label)}</b> · <span class="mono muted">${esc(f.path)}</span></span><button type="button" class="danger small" data-act="fld-del" data-id="${esc(f.id)}">Xóa</button></div>
      <div class="muted">${f.exists ? (f.files?.length ? `Mới nhất: ${f.files.slice(0, 3).map((x) => esc(x.name)).join(', ')}` : 'Chưa thấy tệp .xlsx/.csv/.docx') : 'Không tìm thấy thư mục'}</div>
    </div>`).join('') : '<div class="small muted">Chưa thêm thư mục nào.</div>'}
  </div>

  <div class="card"><div class="row spread"><h2 style="margin:0">AI cục bộ miễn phí (Ollama)</h2>${oll.running ? pill('connected', 'Đang chạy') : oll.installed ? pill('warn', 'Chưa mở') : pill('unknown', 'Chưa cài')}</div>
    <p class="small muted">Chạy <b>Qwen 2.5 / Llama 3.2</b> ngay trên máy tính hoàn toàn miễn phí — tóm tắt, lọc tin rác không tốn 1 token nào của Claude hay ChatGPT.</p>
    ${oll.error ? `<div class="small" style="color:var(--warn)">${esc(oll.error)}</div>` : ''}
    ${oll.models?.length ? `<div class="small">Model đã tải: ${oll.models.map((m) => `<span class="pill ok">${esc(m.name)}${m.sizeGb ? ` (${m.sizeGb}GB)` : ''}</span>`).join(' ')}</div>` : '<div class="small muted">Chưa có model cục bộ nào. Tải Ollama miễn phí tại <a href="https://ollama.com" target="_blank" rel="noopener">ollama.com</a>.</div>'}
    ${oll.pulling?.running ? `<div class="small" style="color:var(--accent);margin-top:6px">${esc(oll.pulling.log)}</div>` : ''}
    ${oll.running ? `<div class="row" style="margin-top:8px"><button type="button" class="small" data-act="oll-pull" data-id="qwen2.5:3b">Tải Qwen 2.5 (3B nhẹ)</button><button type="button" class="small" data-act="oll-pull" data-id="llama3.2">Tải Llama 3.2</button></div>` : ''}
  </div>

  <div class="card"><div class="row spread"><h2 style="margin:0">Truy cập từ xa an toàn (Điện thoại)</h2>${rem.cloudflare?.running ? pill('connected', 'Cloudflare Đang bật') : rem.tailscale?.connected ? pill('connected', 'Tailscale Đang bật') : pill('unknown', 'Chỉ nội bộ')}</div>
    <p class="small muted">Mở AI Hub trên điện thoại ngay cả khi ra ngoài (vẫn bảo vệ bằng mã truy cập AI Hub).</p>
    ${rem.cloudflare?.url ? `<div class="small" style="margin:6px 0"><b>Link HTTPS từ xa:</b> <a href="${esc(rem.cloudflare.url)}" target="_blank" rel="noopener" class="chat-link">${esc(rem.cloudflare.url)}</a></div>` : ''}
    ${rem.cloudflare?.error ? `<div class="small" style="color:var(--warn)">${esc(rem.cloudflare.error)}</div>` : ''}
    ${rem.tailscale?.connected ? `<div class="small"><b>Tailscale IP riêng tư:</b> <span class="mono">${esc(rem.tailscale.url)}</span></div>` : ''}
    <div class="row" style="margin-top:8px">
      ${rem.cloudflare?.running ? '<button type="button" class="danger" data-act="rem-stop">Tắt đường hầm Cloudflare</button>' : '<button type="button" class="primary" data-act="rem-start">Bật link HTTPS (Cloudflare)</button>'}
    </div>
  </div>
  </div>
  <div class="card"><h2>Nhật ký kết nối</h2>${log.length ? log.slice(-30).reverse().map((m) => `<div class="small">${fmtTime(m.created_at)} — ${esc(m.content)}</div>`).join('') : '<div class="muted small">Chưa có hành động nào.</div>'}</div>`;
}
function connectorsAfter() {
  const sub = (id, fn) => { const f = $(id); if (f) f.onsubmit = (e) => { e.preventDefault(); fn(new FormData(f), e.submitter); }; };
  sub('#ghform', (f, b) => {
    const body = { config: { level: f.get('level'), defaultRepo: String(f.get('defaultRepo') || '').trim() } };
    if (f.get('secret')) body.secret = f.get('secret');
    act(b, () => api('PUT', '/api/connectors/github', body), 'Đã lưu cấu hình GitHub');
  });
  sub('#ghcheck', (f, b) => act(b, async () => {
    const r = await api('GET', `/api/connectors/github/repo?repo=${encodeURIComponent(String(f.get('repo') || '').trim())}`);
    $('#ghout').innerHTML = `<div class="small" style="margin-top:6px"><a href="${esc(r.url)}" target="_blank" rel="noopener"><b>${esc(r.fullName)}</b></a> · nhánh <span class="mono">${esc(r.defaultBranch)}</span> · ★ ${r.stars}</div>
      <div class="small" style="margin-top:4px"><b>PR đang mở (${r.openPrs.length}):</b> ${r.openPrs.length ? r.openPrs.map((p) => `<div><a href="${esc(p.url)}" target="_blank" rel="noopener">#${p.number} ${esc(p.title)}</a> <span class="muted">(${esc(p.branch || '')})</span></div>`).join('') : '<span class="muted">không có</span>'}</div>
      <div class="small" style="margin-top:4px"><b>Issue đang mở (${r.openIssues.length}):</b> ${r.openIssues.length ? r.openIssues.map((i) => `<div><a href="${esc(i.url)}" target="_blank" rel="noopener">#${i.number} ${esc(i.title)}</a></div>`).join('') : '<span class="muted">không có</span>'}</div>`;
  }, null, false));
  sub('#ghissue', (f, b) => act(b, () => api('POST', '/api/connectors/github/issue', { repo: f.get('repo'), title: f.get('title'), body: f.get('body') }),
    (r) => `Đã tạo yêu cầu phê duyệt #${r.approvalId} — vào Phê duyệt để tạo Issue`));
  sub('#zform', (f, b) => {
    const body = { config: { level: f.get('level'), notifyApprovals: !!f.get('notifyApprovals'), notifyProjects: !!f.get('notifyProjects') } };
    if (f.get('secret')) body.secret = f.get('secret');
    act(b, () => api('PUT', '/api/connectors/zalo', body), 'Đã lưu cấu hình Zalo');
  });
  sub('#tgform', (f, b) => {
    const body = { config: { enabled: true, ownerChatId: String(f.get('ownerChatId') || '').trim(), notifySchedules: !!f.get('notifySchedules'), notifyApprovals: !!f.get('notifyApprovals') } };
    if (f.get('secret')) body.secret = f.get('secret');
    act(b, () => api('PUT', '/api/connectors/telegram', body), 'Đã lưu & kết nối lại Telegram Bot');
  });
  sub('#dshform', (f, b) => {
    const urlOrId = String(f.get('urlOrId') || '').trim();
    if (urlOrId) localStorage.setItem('aihub_dsh_url', urlOrId);
    const sources = String(f.get('sources') || 'zalo,chat').split(',').filter(Boolean);
    const mode = String(f.get('mode') || 'tab_per_day');
    const fileTitle = String(f.get('fileTitle') || 'AI Hub - Nhật ký tin nhắn').trim();
    const timeHm = String(f.get('time_hm') || '18:00');
    act(b, () => api('POST', '/api/schedules', {
      title: `Đẩy tin nhắn lên Google Sheets (${sources.join(' + ')})`,
      target: 'daily_messages_sheets',
      frequency: 'daily',
      time_hm: timeHm,
      prompt: JSON.stringify({ urlOrId, mode, sources, fileTitle }),
    }), 'Đã đặt lịch tự động đẩy tin nhắn hàng ngày lên Google Sheets');
  });
  sub('#fldform', (f, b) => act(b, () => api('POST', '/api/connectors/local-folders', { label: f.get('label'), folderPath: f.get('folderPath') }), 'Đã thêm thư mục Excel Windows'));
  sub('#cform', (f, b) => {
    const body = { config: { level: f.get('level'), userId: f.get('userId').trim() || 'aihub-user', authConfigs: { gmail: f.get('ac_gmail').trim(), googledrive: f.get('ac_googledrive').trim() } } };
    if (f.get('secret')) body.secret = f.get('secret');
    act(b, () => api('PUT', '/api/connectors/composio', body), 'Đã lưu cấu hình Composio');
  });
  sub('#zsend', (f, b) => act(b, () => api('POST', '/api/connectors/zalo/send', { chatId: route[1], text: f.get('text') }),
    (r) => (r.sent ? 'Đã gửi' : `Đã tạo yêu cầu phê duyệt #${r.approvalId}`)));
  const normPicker = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase().trim();
  const getZpSelected = (pid) => Array.from($(`#${pid}-menu`)?.querySelectorAll(`[data-zp-pick="${pid}"]`) || [])
    .filter((row) => row.querySelector('input[type="checkbox"]')?.checked)
    .map((row) => ({ id: row.dataset.val, name: row.dataset.label }));
  const syncZpPickerUi = (pid) => {
    const wrap = $(`[data-zp-picker="${pid}"]`);
    if (!wrap) return;
    const hid = $(`#${pid}`);
    const tags = $(`#${pid}-tags`);
    const menu = $(`#${pid}-menu`);
    const selected = [];
    menu?.querySelectorAll(`[data-zp-pick="${pid}"]`).forEach((row) => {
      const cb = row.querySelector('input[type="checkbox"]');
      if (cb?.checked) selected.push({ id: row.dataset.val, name: row.dataset.label });
    });
    if (hid) hid.value = selected.map((x) => x.id).join(',');
    if (tags) {
      tags.innerHTML = selected.map((x) => `<span class="pill acc" style="display:inline-flex;align-items:center;gap:4px">${esc(x.name)} <button type="button" class="linkbtn" data-zp-untag="${esc(pid)}" data-val="${esc(x.id)}" style="font-size:13px;line-height:1">×</button></span>`).join('');
    }
  };
  document.querySelectorAll('[data-zp-picker]').forEach((wrap) => {
    const pid = wrap.dataset.zpPicker;
    const inp = $(`#${pid}-search`);
    const menu = $(`#${pid}-menu`);
    const countEl = $(`#${pid}-match-count`);
    if (!inp || !menu) return;
    const filterMenu = (showAll = false) => {
      const q = showAll ? '' : normPicker(inp.value);
      let visible = 0;
      menu.querySelectorAll(`[data-zp-pick="${pid}"]`).forEach((row) => {
        const txt = normPicker(row.dataset.label);
        const hide = q.length > 0 && !txt.includes(q);
        row.style.display = hide ? 'none' : 'flex';
        if (!hide) visible += 1;
      });
      if (countEl) countEl.textContent = String(visible);
      menu.hidden = false;
    };
    inp.addEventListener('focus', () => filterMenu(!inp.value.trim()));
    inp.addEventListener('input', () => filterMenu(false));
    menu.addEventListener('change', (ev) => {
      if (ev.target.matches('input[type="checkbox"]')) syncZpPickerUi(pid);
    });
    menu.addEventListener('click', (ev) => {
      if (ev.target.closest(`[data-zp-all="${pid}"]`)) {
        menu.querySelectorAll(`[data-zp-pick="${pid}"]`).forEach((row) => {
          if (row.style.display !== 'none') { const cb = row.querySelector('input[type="checkbox"]'); if (cb) cb.checked = true; }
        });
        syncZpPickerUi(pid);
      } else if (ev.target.closest(`[data-zp-clear="${pid}"]`)) {
        menu.querySelectorAll(`[data-zp-pick="${pid}"] input[type="checkbox"]`).forEach((cb) => { cb.checked = false; });
        syncZpPickerUi(pid);
      } else if (ev.target.closest(`[data-zp-done="${pid}"]`)) {
        menu.hidden = true;
      }
    });
    wrap.addEventListener('click', (ev) => {
      const un = ev.target.closest(`[data-zp-untag="${pid}"]`);
      if (!un) return;
      const row = menu.querySelector(`[data-zp-pick="${pid}"][data-val="${CSS.escape(un.dataset.val)}"] input[type="checkbox"]`);
      if (row) row.checked = false;
      syncZpPickerUi(pid);
    });
    document.addEventListener('click', (ev) => {
      if (!wrap.contains(ev.target)) menu.hidden = true;
    });
    syncZpPickerUi(pid);
  });

  sub('#zpsend', (f, b) => {
    const selected = getZpSelected('zp-send-thread');
    if (!selected.length) { toast('Vui lòng chọn ít nhất 1 nhóm hoặc người nhận từ danh sách'); return; }
    const text = f.get('text');
    if (selected.length === 1) {
      return act(b, () => api('POST', '/api/connectors/zalo-personal/send', { threadId: selected[0].id, text }),
        (r) => `Đã tạo yêu cầu phê duyệt #${r.approvalId} — vào Phê duyệt để gửi`);
    }
    return act(b, async () => {
      let ok = 0;
      for (const s of selected) {
        await api('POST', '/api/connectors/zalo-personal/send', { threadId: s.id, text });
        ok += 1;
      }
      return { count: ok };
    }, (r) => `Đã tạo ${r.count} yêu cầu phê duyệt gửi tới ${r.count} nhóm/người — vào Phê duyệt để gửi`);
  });
  sub('#zppoll', (f, b) => {
    const selected = getZpSelected('zp-poll-thread');
    if (!selected.length) { toast('Vui lòng chọn ít nhất 1 nhóm Zalo từ danh sách'); return; }
    const opts = String(f.get('options') || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    const common = {
      weekLabel: f.get('weekLabel'),
      question: f.get('question'),
      options: opts,
      allowMultiChoices: f.get('allowMultiChoices') === 'on',
      allowAddNewOption: f.get('allowAddNewOption') === 'on',
      isAnonymous: f.get('isAnonymous') === 'on',
      note: f.get('note'),
    };
    if (selected.length === 1) {
      return act(b, () => api('POST', '/api/zalo-polls', { ...common, threadId: selected[0].id, projectName: selected[0].name }),
        (r) => `Đã tạo yêu cầu bình chọn #${r.approvalId} cho nhóm ${r.groupName} — vào Phê duyệt để đăng`);
    }
    return act(b, () => api('POST', '/api/zalo-polls/batch', {
      ...common,
      items: selected.map((s) => ({ threadId: s.id, groupName: s.name, projectName: s.name })),
    }), (r) => `Đã tạo ${r.created.length} phiếu bình chọn cho ${r.created.length} nhóm${r.errors.length ? ` (${r.errors.length} lỗi)` : ''} — vào Phê duyệt để đăng`);
  });
  sub('#zppoll-batch', (f, b) => {
    const items = String(f.get('items') || '').split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
      const [projectName, group] = line.split('|').map((s) => s.trim());
      return { projectName, group };
    });
    return act(b, () => api('POST', '/api/zalo-polls/batch', {
      templateId: f.get('templateId'),
      weekLabel: f.get('weekLabel'),
      items,
    }), (r) => `Đã tạo ${r.created.length} phiếu bình chọn${r.errors.length ? ` (${r.errors.length} dòng lỗi)` : ''} — vào Phê duyệt để đăng`);
  });
  sub('#gsend', (f, b) => act(b, () => api('POST', '/api/connectors/gmail/send', { to: f.get('to'), subject: f.get('subject'), body: f.get('body') }),
    (r) => `Đã tạo yêu cầu phê duyệt #${r.approvalId} — vào Phê duyệt để gửi`));
  sub('#gfetch', (f, b) => act(b, async () => {
    const r = await api('POST', '/api/connectors/composio/execute', { slug: 'GMAIL_FETCH_EMAILS', args: { query: f.get('q') || undefined, max_results: 10, verbose: false, include_payload: false } });
    const list = r.data?.messages || [];
    $('#gout').innerHTML = list.length ? list.map((m) => `<div class="small" style="border-bottom:1px dashed var(--line);padding:4px 0"><b>${esc(m.subject || '(không tiêu đề)')}</b><div class="muted">${esc(m.sender || m.from || '')} · ${esc(m.messageTimestamp || m.date || '')}</div>${m.preview?.body || m.snippet ? `<div>${esc(String(m.preview?.body || m.snippet).slice(0, 200))}</div>` : ''}</div>`).join('') : `<pre>${esc(JSON.stringify(r.data, null, 2).slice(0, 4000))}</pre>`;
  }, null, false));
  sub('#dfind', (f, b) => act(b, async () => {
    const q = f.get('q').trim();
    const r = await api('POST', '/api/connectors/composio/execute', { slug: 'GOOGLEDRIVE_FIND_FILE', args: { q: q ? `name contains '${q.replace(/'/g, "\\'")}' and trashed = false` : 'trashed = false', pageSize: 20, orderBy: 'modifiedTime desc' } });
    const files = r.data?.files || [];
    $('#dout').innerHTML = files.length ? files.map((x) => `<div class="small" style="padding:3px 0">${x.webViewLink ? `<a href="${esc(x.webViewLink)}" target="_blank" rel="noopener">${esc(x.name)}</a>` : esc(x.name)} <span class="muted">· ${esc(x.mimeType || '')} · ${esc(x.modifiedTime || '')}</span></div>`).join('') : '<div class="small muted">Không tìm thấy tệp.</div>';
  }, null, false));
}

// =====================================================================================
// AI HUB STORE — Kho gợi ý, cài từ .zip/.md/GitHub, tự tạo và bật/tắt Skill cho đội AI
// =====================================================================================
let STORE = { installed: [], catalog: [], tab: 'all', cat: 'Tất cả', q: '', selected: new Set() };
async function viewStore() {
  const [data, toolsData, regData] = await Promise.all([
    api('GET', '/api/skills/store'),
    api('GET', '/api/tools').catch(() => ({ toggles: [], watchers: [] })),
    api('GET', '/api/tool-registry').catch(() => ({ tools: [], executions: [] })),
  ]);
  const toggles = toolsData.toggles || [];
  const watchers = toolsData.watchers || [];
  const regTools = regData.tools || [];
  const regExecs = regData.executions || [];
  STORE.installed = data.installed || [];
  STORE.catalog = data.catalog || [];
  const installedSlugs = new Set(STORE.installed.map((s) => s.slug));
  const combined = [
    ...STORE.installed.map((s) => ({ ...s, installed: true })),
    ...STORE.catalog.filter((c) => !installedSlugs.has(c.slug)).map((c) => ({ ...c, installed: false })),
  ];
  const cats = ['Tất cả', ...new Set(combined.map((x) => x.category || 'Chung'))];
  return `<h1>AI Hub Store &amp; Công cụ</h1><p class="sub">Bật/tắt các công cụ tích hợp, theo dõi trang web tự động (0 token), và cài thêm Skill (<span class="mono">.zip</span>, <span class="mono">SKILL.md</span>, link GitHub).</p>
  <div class="card" style="margin-bottom:14px">
    <div class="row spread" style="margin-bottom:8px"><h2 style="margin:0">Trung tâm Công cụ tích hợp (${toggles.filter((t) => t.enabled).length}/${toggles.length} đang bật)</h2><span class="small muted">Gạt công tắc để bật/tắt ngay</span></div>
    <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:8px" id="tools-grid">
      ${toggles.map((t) => `<label style="display:flex;align-items:flex-start;justify-content:space-between;gap:10px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--panel);cursor:pointer;margin:0">
        <div><div><b>${esc(t.label)}</b> <span class="pill" style="font-size:10.5px">${esc(t.mode)}</span></div><div class="small muted" style="margin-top:2px">${esc(t.desc)}</div></div>
        <input type="checkbox" data-tool-toggle="${esc(t.key)}" ${t.enabled ? 'checked' : ''} style="width:18px;height:18px;flex:none;margin-top:2px">
      </label>`).join('')}
    </div>
  </div>
  <div class="card" style="margin-bottom:14px">
    <div class="row spread" style="margin-bottom:8px">
      <h2 style="margin:0">Bộ công cụ thực thi (Tool Registry · ${regTools.length} công cụ)</h2>
      <span class="small muted">GitHub · Terminal · Tệp · Google Sheets · Apps Script · Kiểm thử</span>
    </div>
    <form id="tr-run-form" class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
      <select name="toolId" id="tr-tool-select" style="flex:1;min-width:220px">
        ${regTools.map((t) => `<option value="${esc(t.id)}">[${esc(t.category)}] ${esc(t.name)} (${esc(t.mode)})</option>`).join('')}
      </select>
      <input name="argsJson" id="tr-args-input" placeholder='Tham số JSON, vd: {"dir":"src"}' style="flex:2;min-width:240px">
      <button type="submit" class="primary small">▶ Chạy công cụ</button>
    </form>
    <div class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
      <button type="button" class="ghost small" data-tr-preset="files.list" data-tr-args='{"dir":"src","limit":30}'>Liệt kê tệp src/</button>
      <button type="button" class="ghost small" data-tr-preset="apps_script.scaffold" data-tr-args='{"kind":"sheets_sync","sheetName":"BaoCao"}'>Tạo mẫu Apps Script</button>
      <button type="button" class="ghost small" data-tr-preset="github.branches" data-tr-args='{}'>Xem nhánh Git</button>
      <button type="button" class="ghost small" data-tr-preset="tests.run" data-tr-args='{"command":"node --no-warnings=ExperimentalWarning --test test/company.test.js"}'>Chạy test Giai đoạn 1–3</button>
    </div>
    <pre id="tr-output" class="mono small" style="display:none;max-height:220px;overflow:auto;padding:8px;border:1px solid var(--line);border-radius:8px;background:var(--panel);margin:0 0 8px 0"></pre>
    <div class="small muted">Nhật ký thực thi gần đây (${regExecs.length}):</div>
    <div id="tr-exec-list" style="max-height:160px;overflow:auto;margin-top:4px">
      ${regExecs.length ? regExecs.slice(0, 10).map((ex) => `<div class="row spread small" style="padding:4px 0;border-bottom:1px dashed var(--line);gap:8px">
        <div><span class="mono">${esc(ex.tool_id)}</span> · <span class="pill ${ex.status === 'ok' ? 'ok' : ex.status === 'error' || ex.status === 'blocked' ? 'err' : ''}">${esc(ex.status)}</span>${ex.error ? ` <span class="muted">${esc(ex.error.slice(0, 80))}</span>` : ''}</div>
        <span class="muted">${ex.duration_ms}ms · ${fmtTime(ex.created_at)}</span>
      </div>`).join('') : '<div class="small muted">Chưa có lượt thực thi công cụ nào.</div>'}
    </div>
  </div>
  <div class="card leafy" style="margin-bottom:14px">
    <div class="row spread" style="margin-bottom:6px"><h2 style="margin:0">Theo dõi trang web tự động (0 token)</h2><span class="small muted">Tự canh thay đổi &amp; báo chuông/Telegram</span></div>
    <form id="ww-form" class="row" style="gap:6px;flex-wrap:wrap;margin-bottom:8px">
      <input name="title" placeholder="Tên (vd: Tỷ giá Vietcombank)" style="flex:1;min-width:150px">
      <input name="url" type="url" required placeholder="https://..." style="flex:2;min-width:220px">
      <input name="keyword" placeholder="Từ khóa cần báo (tùy chọn)" style="flex:1;min-width:150px">
      <input name="intervalMin" type="number" min="5" max="1440" value="60" title="Chu kỳ kiểm tra (phút)" style="width:82px">
      <button type="submit" class="primary small">+ Theo dõi</button>
    </form>
    <div id="ww-list">${watchers.length ? watchers.map((w) => `<div class="row spread small" style="padding:6px 0;border-bottom:1px dashed var(--line);gap:8px;flex-wrap:wrap">
      <div><b>${esc(w.title)}</b> · <a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.url.slice(0, 55))}</a>${w.keyword ? ` · Từ khóa: <span class="pill">${esc(w.keyword)}</span>` : ''}<div class="muted">${w.last_status ? esc(w.last_status) : 'Chưa kiểm tra'}${w.last_check_at ? ` · ${fmtTime(w.last_check_at)}` : ''} · mỗi ${w.interval_min || 60} phút</div></div>
      <div class="row" style="gap:6px"><button type="button" class="ghost small" data-ww-check="${esc(w.id)}">Kiểm tra ngay</button><button type="button" class="danger small" data-ww-del="${esc(w.id)}">Xóa</button></div>
    </div>`).join('') : '<div class="small muted">Chưa có trang web nào đang theo dõi.</div>'}</div>
  </div>
  <div class="row spread" style="margin-bottom:12px">
    <div class="tabs" style="margin:0">
      <a href="#" data-st-tab="all" class="${STORE.tab === 'all' ? 'on' : ''}">Tất cả <span class="pill">${combined.length}</span></a>
      <a href="#" data-st-tab="installed" class="${STORE.tab === 'installed' ? 'on' : ''}">Đã cài <span class="pill ok">${STORE.installed.length}</span></a>
      <a href="#" data-st-tab="catalog" class="${STORE.tab === 'catalog' ? 'on' : ''}">Kho gợi ý <span class="pill acc">${STORE.catalog.length}</span></a>
      <a href="#" data-st-tab="create" class="${STORE.tab === 'create' ? 'on' : ''}">Tự tạo / Cài từ link</a>
    </div>
    <div class="row">
      <button type="button" id="sk-refresh">Làm mới</button>
      <button type="button" class="primary" id="sk-pick-file">Cài từ tệp .zip / .md</button>
      <input type="file" id="sk-file" accept=".zip,.md,.txt" hidden>
    </div>
  </div>
  <div id="sk-create-wrap" ${STORE.tab === 'create' ? '' : 'hidden'}>
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(340px,1fr));margin-bottom:16px">
      <div class="card leafy"><h2>Cài từ link GitHub / HTTPS</h2>
        <p class="small muted">Dán đường dẫn repository GitHub (vd: <span class="mono">https://github.com/obra/superpowers</span>) hoặc tệp <span class="mono">SKILL.md</span> bất kỳ để cài ngay 1 chạm.</p>
        <form id="sk-url-form" class="row" style="flex-wrap:nowrap"><input name="url" type="url" required placeholder="https://github.com/owner/repo hoặc .../SKILL.md"><button class="primary">Cài từ link</button></form>
      </div>
      <div class="card leafy"><h2>Tạo hoặc sửa Skill</h2>
        <form id="sk-form">
          <input type="hidden" name="slug">
          <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
            <div><label>Tên Skill</label><input name="name" required placeholder="vd: Báo cáo công nợ"></div>
            <div><label>Danh mục</label><input name="category" placeholder="Kế toán, Văn phòng, Lập trình…"></div>
          </div>
          <label>Từ khóa kích hoạt (cách nhau bằng dấu phẩy)</label>
          <input name="triggers" placeholder="vd: công nợ, chuyển tiền, đối chiếu">
          <label>Mô tả ngắn</label>
          <input name="description" placeholder="Khi nào AI nên dùng kỹ năng này">
          <label>Nội dung hướng dẫn (Markdown)</label>
          <textarea name="body" required placeholder="Các bước và quy chuẩn AI cần làm theo…"></textarea>
          <div class="row" style="margin-top:10px"><button class="primary">Lưu Skill</button><button type="button" id="sk-reset">Làm trống</button></div>
        </form>
      </div>
    </div>
  </div>
  <div id="sk-browse-wrap" ${STORE.tab === 'create' ? 'hidden' : ''}>
    <div class="row spread" style="margin-bottom:10px">
      <input id="sk-search" type="search" value="${esc(STORE.q)}" placeholder="Tìm trong AI Hub Store…" style="max-width:340px">
      <div class="row">${cats.map((c) => `<button type="button" class="${STORE.cat === c ? 'primary' : ''}" data-st-cat="${esc(c)}">${esc(c)}</button>`).join('')}</div>
    </div>
    <div id="sk-bulk-bar" class="row spread small" style="margin-bottom:10px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--panel)">
      <div class="row" style="gap:10px">
        <label style="margin:0;display:flex;gap:6px;align-items:center;cursor:pointer"><input type="checkbox" id="sk-select-all" style="width:auto"> Chọn tất cả đang hiện</label>
        <span id="sk-sel-count" class="muted">Đã chọn ${STORE.selected.size} Skill</span>
      </div>
      <div class="row" style="gap:6px">
        <button type="button" id="sk-clear-sel" class="ghost small" ${STORE.selected.size ? '' : 'disabled'}>Bỏ chọn</button>
        <button type="button" id="sk-del-bulk" class="danger small" ${STORE.selected.size ? '' : 'disabled'}>Xóa đã chọn (${STORE.selected.size})</button>
      </div>
    </div>
    <div id="sk-list" class="grid" style="grid-template-columns:repeat(auto-fill,minmax(310px,1fr))">${renderStoreCards()}</div>
  </div>`;
}
function renderStoreCards() {
  const installedSlugs = new Set(STORE.installed.map((s) => s.slug));
  let items = STORE.tab === 'installed'
    ? STORE.installed.map((s) => ({ ...s, installed: true }))
    : STORE.tab === 'catalog'
      ? STORE.catalog.map((c) => ({ ...c, installed: installedSlugs.has(c.slug), enabled: STORE.installed.find((x) => x.slug === c.slug)?.enabled ?? false }))
      : [...STORE.installed.map((s) => ({ ...s, installed: true })), ...STORE.catalog.filter((c) => !installedSlugs.has(c.slug)).map((c) => ({ ...c, installed: false }))];
  if (STORE.cat && STORE.cat !== 'Tất cả') items = items.filter((s) => (s.category || 'Chung') === STORE.cat);
  const q = STORE.q.trim().toLowerCase();
  if (q) items = items.filter((s) => `${s.name} ${s.category} ${s.description} ${s.repo || ''} ${(Array.isArray(s.triggers) ? s.triggers.join(' ') : s.triggers || '')}`.toLowerCase().includes(q));
  if (!items.length) return '<div class="card empty" style="grid-column:1/-1">Không có Skill nào khớp bộ lọc.</div>';
  return items.map((s) => {
    const trigs = Array.isArray(s.triggers) ? s.triggers : String(s.triggers || '').split(',').map((x) => x.trim()).filter(Boolean);
    return `<div class="card" style="margin:0;display:flex;flex-direction:column;gap:8px">
      <div class="row spread">
        <div class="row" style="gap:8px;min-width:0">
          ${s.installed ? `<input type="checkbox" data-sk-pick="${esc(s.slug)}" ${STORE.selected.has(s.slug) ? 'checked' : ''} title="Chọn để xóa hàng loạt" style="width:16px;height:16px;flex:none;margin:0">` : ''}
          <b style="font-size:15.5px">${esc(s.name)}</b>
        </div>
        <span class="pill ${s.installed ? 'ok' : 'info'}">${esc(s.category || 'Chung')}</span>
      </div>
      ${s.description ? `<div class="small muted">${esc(s.description)}</div>` : ''}
      ${s.author || s.version || s.repo ? `<div class="small muted">${[s.slug, s.version ? `v${s.version}` : '', s.author].filter(Boolean).map(esc).join(' · ')}${s.repo ? (() => { const href = /^https?:\/\//i.test(s.repo) ? s.repo : `https://github.com/${s.repo}`; const label = s.repo.replace(/^https?:\/\/(www\.)?github\.com\//i, ''); return `<div>Nguồn: <a href="${esc(href)}" target="_blank" rel="noopener">${esc(label)}</a></div>`; })() : ''}</div>` : ''}
      ${trigs.length ? `<div class="small">${trigs.slice(0, 5).map((t) => `<span class="pill" style="margin:0 4px 4px 0">${esc(t)}</span>`).join('')}</div>` : ''}
      <details><summary class="small muted">Xem hướng dẫn</summary><pre>${esc(s.body || '')}</pre></details>
      <div style="margin-top:auto;padding-top:6px">
        ${s.installed ? `<div class="row spread">
          <label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" style="width:auto" data-sk-toggle="${esc(s.slug)}" ${s.enabled ? 'checked' : ''}> <b>${s.enabled ? 'Đang bật' : 'Đang tắt'}</b></label>
          <div class="row"><button type="button" data-sk-edit="${esc(s.slug)}">Sửa</button><button type="button" data-sk-dl="${esc(s.slug)}">Tải .md</button><button type="button" class="danger" data-sk-del="${esc(s.slug)}">Gỡ</button></div>
        </div>` : `<button type="button" class="primary" style="width:100%;justify-content:center" data-sk-install="${esc(s.slug)}">Cài đặt</button>`}
      </div>
    </div>`;
  }).join('');
}
function storeAfter() {
  const form = $('#sk-form');
  const syncBulkBar = () => {
    const installedSet = new Set(STORE.installed.map((x) => x.slug));
    for (const s of [...STORE.selected]) if (!installedSet.has(s)) STORE.selected.delete(s);
    const n = STORE.selected.size;
    if ($('#sk-sel-count')) $('#sk-sel-count').textContent = `Đã chọn ${n} Skill`;
    if ($('#sk-clear-sel')) $('#sk-clear-sel').disabled = n === 0;
    if ($('#sk-del-bulk')) { $('#sk-del-bulk').disabled = n === 0; $('#sk-del-bulk').textContent = `Xóa đã chọn (${n})`; }
    const picks = [...document.querySelectorAll('#sk-list [data-sk-pick]')];
    if ($('#sk-select-all')) $('#sk-select-all').checked = picks.length > 0 && picks.every((p) => p.checked);
  };
  const redraw = () => { const el = $('#sk-list'); if (el) el.innerHTML = renderStoreCards(); syncBulkBar(); };
  syncBulkBar();
  $('#sk-select-all')?.addEventListener('change', (e) => {
    document.querySelectorAll('#sk-list [data-sk-pick]').forEach((cb) => {
      cb.checked = e.target.checked;
      if (e.target.checked) STORE.selected.add(cb.dataset.skPick);
      else STORE.selected.delete(cb.dataset.skPick);
    });
    syncBulkBar();
  });
  $('#sk-clear-sel')?.addEventListener('click', () => { STORE.selected.clear(); redraw(); });
  $('#sk-del-bulk')?.addEventListener('click', () => {
    const slugs = [...STORE.selected];
    if (!slugs.length) return;
    if (!confirm(`Xóa ${slugs.length} Skill đã chọn khỏi AI Hub Store?`)) return;
    act($('#sk-del-bulk'), async () => {
      const r = await api('POST', '/api/skills/bulk-delete', { slugs });
      STORE.selected.clear();
      toast(`Đã xóa ${r.count} Skill`);
    }, null);
  });
  $('#sk-refresh')?.addEventListener('click', () => render());
  $('#sk-pick-file')?.addEventListener('click', () => $('#sk-file')?.click());
  $('#sk-file')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (/\.zip$/i.test(file.name)) {
      const buf = await file.arrayBuffer();
      let bin = ''; const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
      await act($('#sk-pick-file'), () => api('POST', '/api/skills/import-zip', { base64: btoa(bin), filename: file.name }), (r) => `Đã cài ${r.count} Skill từ ${file.name}`);
    } else {
      const raw = await file.text();
      await act($('#sk-pick-file'), () => api('POST', '/api/skills', { raw, filename: file.name }), `Đã tải lên Skill "${file.name}"`);
    }
    e.target.value = '';
  });
  document.querySelectorAll('[data-st-tab]').forEach((a) => {
    a.onclick = (e) => { e.preventDefault(); STORE.tab = a.dataset.stTab; render(); };
  });
  document.querySelectorAll('[data-st-cat]').forEach((b) => {
    b.onclick = () => { STORE.cat = b.dataset.stCat; render(); };
  });
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(form);
    act(e.submitter, async () => {
      await api('POST', '/api/skills', {
        slug: String(f.get('slug') || '').trim() || undefined,
        name: String(f.get('name') || '').trim(),
        category: String(f.get('category') || '').trim() || 'Chung',
        triggers: String(f.get('triggers') || '').trim(),
        description: String(f.get('description') || '').trim(),
        body: String(f.get('body') || '').trim(),
      });
      STORE.tab = 'installed';
    }, 'Đã lưu Skill vào AI Hub Store');
  };
  $('#sk-reset')?.addEventListener('click', () => { form?.reset(); if (form) form.elements.slug.value = ''; });
  $('#sk-url-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const url = new FormData(e.target).get('url');
    act(e.submitter, async () => {
      const r = await api('POST', '/api/skills/import-url', { url });
      STORE.tab = 'installed';
      toast(r?.count ? `Đã cài ${r.count} Skill từ repository` : 'Đã cài Skill từ link');
    }, null);
  });
  $('#sk-search')?.addEventListener('input', (e) => { STORE.q = e.target.value; redraw(); });
  $('#sk-list')?.addEventListener('change', (e) => {
    const pick = e.target.closest('[data-sk-pick]');
    if (pick) {
      if (pick.checked) STORE.selected.add(pick.dataset.skPick);
      else STORE.selected.delete(pick.dataset.skPick);
      syncBulkBar();
      return;
    }
    const slug = e.target.dataset?.skToggle;
    if (slug) act(null, () => api('PATCH', `/api/skills/${encodeURIComponent(slug)}`, { enabled: e.target.checked }), e.target.checked ? 'Đã bật Skill' : 'Đã tắt Skill');
  });
  $('#sk-list')?.addEventListener('click', (e) => {
    const instBtn = e.target.closest('[data-sk-install]');
    if (instBtn) return act(instBtn, () => api('POST', `/api/skills/catalog/${encodeURIComponent(instBtn.dataset.skInstall)}`), 'Đã cài đặt Skill');
    const editBtn = e.target.closest('[data-sk-edit]');
    if (editBtn) {
      const s = STORE.installed.find((x) => x.slug === editBtn.dataset.skEdit);
      if (!s) return;
      STORE.tab = 'create';
      render().then(() => {
        const f = $('#sk-form');
        if (!f) return;
        f.elements.slug.value = s.slug; f.elements.name.value = s.name; f.elements.category.value = s.category || '';
        f.elements.triggers.value = (s.triggers || []).join(', '); f.elements.description.value = s.description || ''; f.elements.body.value = s.body || '';
        f.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      return;
    }
    const dlBtn = e.target.closest('[data-sk-dl]');
    if (dlBtn) {
      const s = STORE.installed.find((x) => x.slug === dlBtn.dataset.skDl);
      if (!s) return;
      const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([s.raw || s.body], { type: 'text/markdown' })), download: `${s.slug}-SKILL.md` });
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      return;
    }
    const delBtn = e.target.closest('[data-sk-del]');
    if (delBtn && confirm(`Gỡ Skill "${delBtn.dataset.skDel}" khỏi AI Hub Store?`)) {
      act(delBtn, () => api('DELETE', `/api/skills/${encodeURIComponent(delBtn.dataset.skDel)}`), 'Đã gỡ Skill');
    }
  });
  $('#tools-grid')?.addEventListener('change', (e) => {
    const chk = e.target.closest('[data-tool-toggle]');
    if (!chk) return;
    api('PUT', '/api/tools/toggle', { key: chk.dataset.toolToggle, enabled: chk.checked })
      .then(() => toast(`${chk.checked ? 'Đã bật' : 'Đã tắt'} công cụ`))
      .catch((err) => { chk.checked = !chk.checked; toast(`Lỗi: ${err.message}`); });
  });
  $('#ww-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    act(e.currentTarget.querySelector('button[type="submit"]'), () => api('POST', '/api/tools/watchers', Object.fromEntries(fd)), 'Đã thêm trang web vào danh sách theo dõi');
  });
  $('#ww-list')?.addEventListener('click', (e) => {
    const chk = e.target.closest('[data-ww-check]');
    if (chk) {
      act(chk, async () => {
        const r = await api('POST', `/api/tools/watchers/${encodeURIComponent(chk.dataset.wwCheck)}/check`, {});
        toast(`Kết quả: ${r.status}`);
      }, null);
      return;
    }
    const del = e.target.closest('[data-ww-del]');
    if (del && confirm('Bỏ theo dõi trang web này?')) {
      act(del, () => api('DELETE', `/api/tools/watchers/${encodeURIComponent(del.dataset.wwDel)}`), 'Đã xóa khỏi danh sách theo dõi');
    }
  });
  document.querySelectorAll('[data-tr-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const sel = $('#tr-tool-select');
      const inp = $('#tr-args-input');
      if (sel) sel.value = btn.dataset.trPreset;
      if (inp) inp.value = btn.dataset.trArgs || '{}';
      $('#tr-run-form')?.requestSubmit();
    });
  });
  $('#tr-run-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.currentTarget.querySelector('button[type="submit"]');
    const toolId = $('#tr-tool-select')?.value || '';
    const rawArgs = ($('#tr-args-input')?.value || '').trim();
    let args = {};
    if (rawArgs) {
      try { args = JSON.parse(rawArgs); } catch { toast('Tham số JSON không hợp lệ'); return; }
    }
    const out = $('#tr-output');
    if (btn) btn.disabled = true;
    try {
      const res = await api('POST', '/api/tool-registry/execute', { toolId, args });
      if (out) {
        out.style.display = 'block';
        out.textContent = JSON.stringify(res, null, 2);
      }
      toast(res.ok ? `Đã chạy ${toolId} (${res.durationMs}ms)` : `Kết quả ${toolId}: ${res.status}`);
    } catch (err) {
      if (out) { out.style.display = 'block'; out.textContent = `Lỗi: ${err.message}`; }
      toast(`Lỗi: ${err.message}`);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
}

// =====================================================================================
// LỊCH HẸN — Tác vụ tự động hàng ngày / hàng tuần / theo giờ hẹn
// =====================================================================================
let SCHEDULES = [];
const FREQ_LABEL = { daily: 'Hàng ngày', weekly: 'Hàng tuần', hourly: 'Mỗi giờ', once: 'Một lần' };
const DAY_NAMES = [[1, 'T2'], [2, 'T3'], [3, 'T4'], [4, 'T5'], [5, 'T6'], [6, 'T7'], [0, 'CN']];
function schedSummary(s) {
  if (s.frequency === 'hourly') return 'Mỗi giờ (đầu giờ)';
  if (s.frequency === 'once') return `Một lần vào ${s.run_date || '?'} lúc ${s.time_hm}`;
  if (s.frequency === 'weekly') {
    const ds = (s.days || []).map((d) => DAY_NAMES.find(([n]) => n === d)?.[1]).filter(Boolean).join(', ');
    return `Hàng tuần (${ds || 'T2–CN'}) lúc ${s.time_hm}`;
  }
  return `Hàng ngày lúc ${s.time_hm}`;
}
async function viewSchedules() {
  const [scheds, wfData] = await Promise.all([
    api('GET', '/api/schedules'),
    api('GET', '/api/workflows').catch(() => ({ workflows: [], runs: [] })),
  ]);
  SCHEDULES = scheds;
  const workflows = wfData.workflows || [];
  const wfRuns = wfData.runs || [];
  const todayIso = new Date().toISOString().slice(0, 10);
  const cliAgents = AGENTS.filter((a) => a.enabled && a.kind !== 'api' && a.kind !== 'manual');
  const activeCount = SCHEDULES.filter((s) => s.enabled).length;
  return `<h1>Tác vụ định kỳ & Lịch hẹn</h1><p class="sub">Tự động chạy các việc lặp lại hàng ngày, hàng tuần hoặc theo giờ hẹn (kiểm tra Zalo, tổng hợp công nợ, rà soát email, tạo dự án…). Máy chủ AI Hub cần đang mở khi tới giờ hẹn.</p>
  <div class="grid" style="grid-template-columns:minmax(320px,430px) 1fr;align-items:start">
    <div class="card leafy"><h2 id="sc-form-title">Tạo lịch hẹn mới</h2>
      <form id="sc-form">
        <input type="hidden" name="id">
        <label>Tên tác vụ</label>
        <input name="title" required maxlength="120" placeholder="vd: Kiểm tra tin chuyển tiền Zalo buổi sáng">
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
          <div><label>Tần suất</label><select name="frequency" id="sc-freq">
            <option value="daily">Hàng ngày</option><option value="weekly">Hàng tuần</option>
            <option value="hourly">Mỗi giờ</option><option value="once">Một lần theo ngày giờ</option>
          </select></div>
          <div id="sc-time-wrap"><label>Giờ chạy</label><input name="time_hm" type="time" value="07:45"></div>
        </div>
        <div id="sc-date-wrap" hidden><label>Ngày chạy</label><input name="run_date" type="date" value="${todayIso}"></div>
        <div id="sc-days-wrap" hidden><label>Chọn các thứ trong tuần</label><div class="row" style="gap:8px">${DAY_NAMES.map(([n, lb]) => `<label style="margin:0;display:flex;gap:4px;align-items:center;color:var(--text)"><input type="checkbox" name="days" value="${n}" style="width:auto" ${n >= 1 && n <= 5 ? 'checked' : ''}> ${lb}</label>`).join('')}</div></div>
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
          <div><label>Hình thức thực hiện</label><select name="target">
            <option value="chat">Hội thoại Chat riêng</option><option value="project">Tạo Dự án mới</option>
          </select></div>
          <div><label>AI phụ trách</label><select name="agent_id">
            <option value="">Tự động (chia đều)</option>
            ${cliAgents.map((a) => `<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')}
          </select></div>
        </div>
        <label>Nội dung yêu cầu AI thực hiện</label>
        <textarea name="prompt" required placeholder="vd: Truy cập Zalo báo các tin chuyển tiền gần đây và tổng hợp thành bảng."></textarea>
        <div class="row" style="margin-top:10px"><button class="primary">Lưu lịch hẹn</button><button type="button" id="sc-reset">Làm trống</button></div>
      </form>
    </div>
    <div class="card" id="sc-list"><div class="row spread"><h2 style="margin:0">Danh sách lịch hẹn (${activeCount}/${SCHEDULES.length} đang bật)</h2></div>
      ${SCHEDULES.length ? `<div style="display:flex;flex-direction:column;gap:10px;margin-top:10px">${SCHEDULES.map((s) => `<div class="card" style="margin:0;padding:12px 14px">
        <div class="row spread">
          <div><b>${esc(s.title)}</b> <span class="pill ${s.enabled ? 'ok' : ''}">${esc(schedSummary(s))}</span> <span class="pill info">${s.target === 'project' ? 'Dự án' : 'Chat'}</span></div>
          <label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" style="width:auto" data-sc-toggle="${esc(s.id)}" ${s.enabled ? 'checked' : ''}> ${s.enabled ? 'Đang bật' : 'Tạm tắt'}</label>
        </div>
        <div class="small" style="margin:6px 0;white-space:pre-wrap">${linkifyText(s.prompt)}</div>
        <div class="small muted">
          ${s.next_run_at ? `Lần chạy tới: <b>${fmtTime(s.next_run_at)}</b>` : 'Chưa có lịch chạy tiếp theo'}
          ${s.last_run_at ? ` · Gần nhất: ${fmtTime(s.last_run_at)} (${s.run_count || 0} lần)` : ''}
          ${s.agent_id ? ` · AI: ${esc(agentName(s.agent_id))}` : ' · AI: Tự động'}
        </div>
        ${s.last_note ? `<div class="small" style="color:${s.last_status === 'error' ? 'var(--bad)' : 'var(--ok)'};margin-top:3px">${esc(s.last_note)}</div>` : ''}
        <div class="row" style="margin-top:8px">
          <button type="button" class="primary" data-sc-run="${esc(s.id)}">Chạy ngay</button>
          ${s.channel ? `<a class="btn" href="#/chat/${encodeURIComponent(s.channel)}">Mở kết quả</a>` : ''}
          <button type="button" data-sc-edit="${esc(s.id)}">Sửa</button>
          <button type="button" class="danger" data-sc-del="${esc(s.id)}">Xóa</button>
        </div>
      </div>`).join('')}</div>` : '<div class="empty">Chưa có tác vụ định kỳ nào. Hãy tạo lịch hẹn đầu tiên ở khung bên trái!</div>'}
    </div>
  </div>
  <div class="card" style="margin-top:16px" id="wf-section">
    <div class="row spread" style="margin-bottom:8px">
      <div><h2 style="margin:0">Workflow Builder &amp; Tự động hóa (${workflows.length} quy trình)</h2><div class="small muted">Thiết kế chuỗi bước tự động (Công cụ → Mây CEO → Thông báo), kích hoạt thủ công hoặc qua sự kiện Webhook.</div></div>
    </div>
    <div class="grid" style="grid-template-columns:minmax(320px,430px) 1fr;align-items:start;gap:12px">
      <form id="wf-form" class="card leafy" style="margin:0">
        <input type="hidden" name="id">
        <label>Tên quy trình (Workflow)</label>
        <input name="name" required placeholder="vd: Kiểm tra định kỳ &amp; báo cáo">
        <div class="grid" style="grid-template-columns:1fr 1fr;gap:8px">
          <div><label>Kích hoạt</label><select name="triggerType">
            <option value="manual">Thủ công</option>
            <option value="event">Sự kiện / Webhook</option>
            <option value="schedule">Theo lịch</option>
          </select></div>
          <div><label>Tên sự kiện (nếu chọn Sự kiện)</label><input name="eventName" placeholder="webhook.inbound hoặc *"></div>
        </div>
        <label>Các bước thực thi (JSON hoặc thêm nhanh bên dưới)</label>
        <textarea name="stepsJson" id="wf-steps-json" rows="4" class="mono small">[{"id":"s1","type":"tool","title":"Liệt kê tệp src/","toolId":"files.list","args":{"dir":"src","limit":20}}]</textarea>
        <div class="row" style="gap:6px;flex-wrap:wrap;margin:6px 0">
          <button type="button" class="ghost small" data-wf-add="tool">+ Bước Công cụ</button>
          <button type="button" class="ghost small" data-wf-add="ceo">+ Bước Mây CEO</button>
          <button type="button" class="ghost small" data-wf-add="notify">+ Bước Thông báo</button>
        </div>
        <div class="row"><button type="submit" class="primary small">Lưu Workflow</button><button type="button" id="wf-reset" class="ghost small">Làm mới</button></div>
      </form>
      <div>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${workflows.map((w) => `<div class="card" style="margin:0;padding:10px 12px">
            <div class="row spread">
              <div><b>${esc(w.name)}</b> <span class="pill">${esc(w.trigger_type)}</span>${w.triggerConfig?.eventName ? ` <span class="pill info">${esc(w.triggerConfig.eventName)}</span>` : ''}</div>
              <span class="small muted">${(w.steps || []).length} bước · ${w.run_count || 0} lần chạy</span>
            </div>
            ${w.description ? `<div class="small muted" style="margin-top:3px">${esc(w.description)}</div>` : ''}
            <div class="small mono" style="margin-top:4px">${(w.steps || []).map((st, idx) => `${idx + 1}. [${esc(st.type)}] ${esc(st.title || st.toolId || st.goal || '')}`).join(' → ')}</div>
            <div class="row" style="margin-top:6px;gap:6px">
              <button type="button" class="primary small" data-wf-run="${esc(w.id)}">▶ Chạy ngay</button>
              <button type="button" class="danger small" data-wf-del="${esc(w.id)}">Xóa</button>
            </div>
          </div>`).join('') || '<div class="small muted">Chưa có Workflow nào.</div>'}
        </div>
        <div class="small muted" style="margin-top:10px">Lịch sử chạy Workflow gần đây (${wfRuns.length}):</div>
        <div style="max-height:140px;overflow:auto;margin-top:4px">
          ${wfRuns.slice(0, 8).map((r) => `<div class="row spread small" style="padding:4px 0;border-bottom:1px dashed var(--line)">
            <div><span class="mono">${esc(r.workflow_id)}</span> · <span class="pill ${r.status === 'done' ? 'ok' : 'err'}">${esc(r.status)}</span> (${esc(r.trigger_source)})</div>
            <span class="muted">${r.duration_ms}ms · ${fmtTime(r.created_at)}</span>
          </div>`).join('') || '<div class="small muted">Chưa có lượt chạy nào.</div>'}
        </div>
      </div>
    </div>
  </div>`;
}
function schedulesAfter() {
  const form = $('#sc-form');
  const freq = $('#sc-freq');
  const syncFreq = () => {
    const v = freq?.value || 'daily';
    if ($('#sc-time-wrap')) $('#sc-time-wrap').hidden = v === 'hourly';
    if ($('#sc-date-wrap')) $('#sc-date-wrap').hidden = v !== 'once';
    if ($('#sc-days-wrap')) $('#sc-days-wrap').hidden = v !== 'weekly';
  };
  freq?.addEventListener('change', syncFreq);
  syncFreq();
  if (form) form.onsubmit = (e) => {
    e.preventDefault();
    const f = new FormData(form);
    const id = String(f.get('id') || '').trim();
    const body = {
      title: String(f.get('title') || '').trim(),
      prompt: String(f.get('prompt') || '').trim(),
      frequency: String(f.get('frequency') || 'daily'),
      time_hm: String(f.get('time_hm') || '08:00'),
      run_date: String(f.get('run_date') || ''),
      days: f.getAll('days').map(Number),
      target: String(f.get('target') || 'chat'),
      agent_id: String(f.get('agent_id') || ''),
    };
    act(e.submitter, () => api(id ? 'PATCH' : 'POST', id ? `/api/schedules/${encodeURIComponent(id)}` : '/api/schedules', body),
      id ? 'Đã cập nhật lịch hẹn' : 'Đã tạo lịch hẹn mới');
  };
  $('#sc-reset')?.addEventListener('click', () => {
    form?.reset();
    if (form) form.elements.id.value = '';
    if ($('#sc-form-title')) $('#sc-form-title').textContent = 'Tạo lịch hẹn mới';
    syncFreq();
  });
  const listEl = $('#sc-list');
  listEl?.addEventListener('change', (e) => {
    const id = e.target.dataset?.scToggle;
    if (id) act(null, () => api('PATCH', `/api/schedules/${encodeURIComponent(id)}`, { enabled: e.target.checked }), e.target.checked ? 'Đã bật lịch hẹn' : 'Đã tắt lịch hẹn');
  });
  listEl?.addEventListener('click', (e) => {
    const runBtn = e.target.closest('[data-sc-run]');
    if (runBtn) return act(runBtn, () => api('POST', `/api/schedules/${encodeURIComponent(runBtn.dataset.scRun)}/run`, {}), 'Đã chạy tác vụ — bấm "Mở kết quả" để xem AI trả lời');
    const editBtn = e.target.closest('[data-sc-edit]');
    if (editBtn && form) {
      const s = SCHEDULES.find((x) => x.id === editBtn.dataset.scEdit);
      if (!s) return;
      form.elements.id.value = s.id;
      form.elements.title.value = s.title;
      form.elements.prompt.value = s.prompt;
      form.elements.frequency.value = s.frequency;
      form.elements.time_hm.value = s.time_hm || '08:00';
      if (s.run_date) form.elements.run_date.value = s.run_date;
      form.elements.target.value = s.target || 'chat';
      form.elements.agent_id.value = s.agent_id || '';
      const ds = new Set(s.days || []);
      form.querySelectorAll('input[name="days"]').forEach((cb) => { cb.checked = ds.has(Number(cb.value)); });
      if ($('#sc-form-title')) $('#sc-form-title').textContent = 'Sửa lịch hẹn';
      syncFreq();
      form.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const delBtn = e.target.closest('[data-sc-del]');
    if (delBtn && confirm('Xóa lịch hẹn này?')) {
      act(delBtn, () => api('DELETE', `/api/schedules/${encodeURIComponent(delBtn.dataset.scDel)}`), 'Đã xóa lịch hẹn');
    }
  });
  const wfForm = $('#wf-form');
  wfForm?.querySelectorAll('[data-wf-add]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ta = $('#wf-steps-json');
      if (!ta) return;
      let arr = [];
      try { arr = JSON.parse(ta.value || '[]'); } catch { arr = []; }
      const kind = btn.dataset.wfAdd;
      const idx = arr.length + 1;
      if (kind === 'tool') arr.push({ id: `s${idx}`, type: 'tool', title: 'Chạy công cụ', toolId: 'files.list', args: { dir: 'src', limit: 20 } });
      else if (kind === 'ceo') arr.push({ id: `s${idx}`, type: 'ceo', title: 'Giao Mây CEO', goal: 'Phân tích dữ liệu: {{prev}}' });
      else arr.push({ id: `s${idx}`, type: 'notify', title: 'Báo tin Chat', channel: 'general', message: 'Hoàn tất bước trước: {{prev}}' });
      ta.value = JSON.stringify(arr, null, 2);
    });
  });
  wfForm?.addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(wfForm);
    let steps = [];
    try { steps = JSON.parse(String(fd.get('stepsJson') || '[]')); } catch { toast('JSON các bước không hợp lệ'); return; }
    const triggerType = String(fd.get('triggerType') || 'manual');
    const eventName = String(fd.get('eventName') || '').trim();
    act(e.submitter, () => api('POST', '/api/workflows', {
      id: String(fd.get('id') || '').trim() || undefined,
      name: String(fd.get('name') || '').trim(),
      triggerType,
      triggerConfig: eventName ? { eventName } : {},
      steps,
    }), 'Đã lưu Workflow');
  });
  $('#wf-reset')?.addEventListener('click', () => wfForm?.reset());
  $('#wf-section')?.addEventListener('click', (e) => {
    const runBtn = e.target.closest('[data-wf-run]');
    if (runBtn) return act(runBtn, () => api('POST', `/api/workflows/${encodeURIComponent(runBtn.dataset.wfRun)}/run`, {}), 'Đã chạy Workflow');
    const delBtn = e.target.closest('[data-wf-del]');
    if (delBtn && confirm('Xóa Workflow này?')) {
      act(delBtn, () => api('DELETE', `/api/workflows/${encodeURIComponent(delBtn.dataset.wfDel)}`), 'Đã xóa Workflow');
    }
  });
}

// ---------- Cài đặt ----------
const APPEARANCE_STYLES = [
  { id: 'retro', label: 'Hoài cổ', swatches: ['#a7744c', '#fbf5ea', '#c0643c'] },
  { id: 'modern', label: 'Hiện đại', swatches: ['#152641', '#f5f8fd', '#245bc1'] },
  { id: 'bold', label: 'Cá tính', swatches: ['#291847', '#f6efff', '#7126a9'] },
  { id: 'elegant', label: 'Nhã nhặn', swatches: ['#25453e', '#f7f7ef', '#416e61'] },
];

function currentAppearance() {
  return APPEARANCE_STYLES.find(({ id }) => id === store.get('aihub_style', 'retro')) || APPEARANCE_STYLES[0];
}

function renderUpdateCard(u) {
  if (!u) return '<div class="card leafy" id="sys-updates"><h2>Cập nhật phiên bản</h2><p class="small muted">Không thể kiểm tra GitHub từ máy chủ.</p></div>';
  const fmtIso = (d) => { const t = Date.parse(d); return Number.isFinite(t) ? fmtTime(t) : esc(d || ''); };
  const row = (c) => `<div class="small" style="padding:5px 0;border-bottom:1px dashed var(--line)"><span class="mono pill">${esc(c.hash)}</span> <b>${esc(c.subject)}</b> <span class="muted">· ${fmtIso(c.date)}</span></div>`;
  const badge = u.behind > 0
    ? `<span class="pill acc">Có ${u.behind} bản cập nhật mới</span>`
    : u.fetchError ? `<span class="pill warn">Chưa kết nối GitHub</span>` : '<span class="pill ok">Đã là bản mới nhất</span>';
  return `<div class="card leafy" id="sys-updates"><div class="row spread"><h2 style="margin:0">Cập nhật phiên bản (GitHub)</h2>${badge}</div>
    <p class="small muted">Phiên bản hiện tại: <b>v${esc(u.version)}</b> · nhánh <span class="mono">${esc(u.branch)}</span>${u.current ? ` · commit <span class="mono">${esc(u.current.hash)}</span> (${fmtIso(u.current.date)})` : ''}</p>
    ${u.fetchError ? `<div class="small" style="color:var(--warn)">Không kiểm tra được bản mới trên GitHub: ${esc(u.fetchError)}</div>` : ''}
    ${u.dirty ? `<div class="small" style="color:var(--warn)">Thư mục hiện có ${u.dirty} tệp chưa commit — cần lưu/commit trước khi cập nhật tự động.</div>` : ''}
    <div class="row" style="margin:10px 0">
      <button type="button" class="primary" data-act="sys-update">Cập nhật phiên bản mới nhất</button>
      <button type="button" data-act="sys-check">Kiểm tra cập nhật</button>
    </div>
    ${u.incoming?.length ? `<h3>Nội dung bản cập nhật mới chưa tải về (${u.incoming.length})</h3><div style="margin-bottom:10px">${u.incoming.map(row).join('')}</div>` : ''}
    <h3>Các bản cập nhật gần nhất</h3>
    <div>${u.recent?.length ? u.recent.map(row).join('') : '<div class="small muted">Chưa có lịch sử cập nhật.</div>'}</div>
  </div>`;
}

function renderStartupCard(st, dn) {
  if (!st || !st.supported) return '<div class="card" id="sys-startup"><h2>Khởi động cùng Windows</h2><p class="small muted">Chỉ khả dụng khi máy chủ chạy trên Windows.</p></div>';
  const badge = st.enabled ? '<span class="pill ok">Đang bật</span>' : '<span class="pill">Đang tắt</span>';
  const dnEnabled = dn?.enabled !== false;
  const dnBlock = dn?.supported ? `<div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--line)" class="row spread">
    <div><b>Thông báo đẩy góc dưới bên phải màn hình Windows</b><div class="small muted">Hiện thông báo trực tiếp ở góc phải màn hình ngay cả khi đã đóng trình duyệt AI Hub (báo cáo lịch hẹn, phê duyệt, cảnh báo hạn mức).</div></div>
    <div class="row" style="gap:6px">
      <button type="button" class="ghost small" data-act="sys-dnotify-test">Gửi thông báo thử</button>
      <button type="button" class="${dnEnabled ? '' : 'primary'} small" data-act="sys-dnotify" data-enable="${dnEnabled ? '0' : '1'}">${dnEnabled ? 'Tắt thông báo đẩy' : 'Bật thông báo đẩy'}</button>
    </div>
  </div>` : '';
  return `<div class="card" id="sys-startup"><div class="row spread"><h2 style="margin:0">Khởi động cùng Windows &amp; Thông báo đẩy</h2>${badge}</div>
    <p class="small muted">Tự động chạy ngầm máy chủ AI Hub mỗi khi mở máy Windows (không hiện cửa sổ đen), giúp <b>Lịch hẹn hàng ngày</b> và <span class="mono">http://localhost:4321</span> luôn sẵn sàng.</p>
    <div class="row" style="margin:10px 0">
      <button type="button" class="${st.enabled ? '' : 'primary'}" data-act="sys-startup" data-enabled="${st.enabled ? '0' : '1'}">${st.enabled ? 'Tắt khởi động cùng Windows' : 'Bật khởi động cùng Windows'}</button>
    </div>
    ${st.filePath ? `<div class="small muted">Tệp khởi động: <span class="mono">${esc(st.filePath)}</span></div>` : ''}
    ${dnBlock}
  </div>`;
}

function renderBackupCard(bk) {
  const list = bk?.backups || [];
  const dr = bk?.drive || { enabled: true, folderName: 'AI-Hub-Backups' };
  return `<div class="card" id="sys-backup"><div class="row spread"><h2 style="margin:0">Sao lưu &amp; Khôi phục dữ liệu</h2><span class="pill ok">Tự sao lưu mỗi ngày</span></div>
    <p class="small muted">Sao lưu toàn bộ hội thoại, lịch hẹn, ghi nhớ, mẫu lệnh và dự án (tự loại bỏ API key/token bí mật). Bản tự động lưu tại <span class="mono">data/backups/</span> (giữ 14 ngày gần nhất) và tự đồng bộ lên <b>Google Drive</b>.</p>
    <div class="row" style="margin:10px 0;gap:6px;flex-wrap:wrap">
      <button type="button" class="primary" data-act="sys-backup-drive-now">Sao lưu lên Google Drive ngay</button>
      <button type="button" data-act="sys-backup-dl">Tải bản sao lưu (.json)</button>
      <button type="button" data-act="sys-backup-now">Sao lưu vào máy ngay</button>
      <button type="button" data-act="sys-backup-restore">Khôi phục từ tệp (.json)</button>
      <input type="file" id="backup-restore-file" accept=".json" hidden>
    </div>
    <div style="margin:8px 0;padding:8px 10px;border-radius:10px;background:var(--panel2)">
      <label class="row" style="gap:8px;margin:0;cursor:pointer">
        <input type="checkbox" style="width:auto" data-act="sys-backup-drive-toggle" ${dr.enabled ? 'checked' : ''}>
        <span><b>Tự động sao lưu mỗi ngày lên Google Drive</b> (thư mục <span class="mono">${esc(dr.folderName || 'AI-Hub-Backups')}</span>)</span>
      </label>
      <div class="small muted" style="margin-top:4px">${dr.lastUploadAt ? `Lần đồng bộ Drive gần nhất: <b>${fmtTime(dr.lastUploadAt)}</b> (<span class="mono">${esc(dr.lastFile || '')}</span>)` : 'Chưa có bản đẩy lên Google Drive hôm nay — bấm "Sao lưu lên Google Drive ngay" hoặc chờ lịch tự động.'}${dr.lastError ? `<div style="color:var(--bad);margin-top:2px">Lỗi gần nhất: ${esc(dr.lastError)}</div>` : ''}</div>
    </div>
    ${list.length ? `<div class="small muted">Bản sao lưu trên máy gần nhất: ${list.slice(0, 4).map((b) => `<span class="mono">${esc(b.name)}</span> (${Math.max(1, Math.round(b.size / 1024))} KB)`).join(' · ')}</div>` : ''}
  </div>`;
}

async function viewSettings() {
  const [{ settings: s, secrets }, grants, updates, startup, dnotify, backup] = await Promise.all([
    api('GET', '/api/settings'),
    api('GET', '/api/workspace-grants').catch(() => null),
    api('GET', '/api/system/updates').catch(() => null),
    api('GET', '/api/system/startup').catch(() => null),
    api('GET', '/api/system/desktop-notify').catch(() => null),
    api('GET', '/api/system/backup').catch(() => null),
  ]);
  const f = (k, label, v) => `<div><label>${label}</label><input name="${k}" type="number" value="${esc(v)}"></div>`;
  const theme = store.get('aihub_theme', 'auto');
  return `<h1>Cài đặt</h1><p class="sub">Cập nhật phiên bản, khởi động cùng Windows, thông báo đẩy, sao lưu dữ liệu, giới hạn tự động hóa, giao diện và API key (tùy chọn).</p>
  ${renderUpdateCard(updates)}
  ${renderStartupCard(startup, dnotify)}
  ${renderBackupCard(backup)}
  <div class="card"><h2>Quyền hệ thống</h2><p class="small muted">Quyền đọc theo tệp được yêu cầu từ Chat và xem xét tại <a href="#/inbox">Phê duyệt</a>.</p>
    ${grants ? grants.map((g) => `<div class="row spread"><span>${esc(agentName(g.agent_id))} · ${esc(g.name)} / ${esc(g.file)} · ${esc(g.channel)} · ${g.remaining ? 'Một lượt' : 'Đến ' + fmtTime(g.expires_at)}</span>
    <button data-act="revoke-grant" data-id="${g.id}">Thu hồi</button></div>`).join('') || '<p class="small">Chưa có quyền đang hoạt động.</p>' : '<p class="small">Mở trên máy chạy Hub để quản lý quyền.</p>'}</div>
  <div class="card"><h2>Giao diện</h2>
    <fieldset id="appearance-styles"><legend>Phong cách</legend><div class="appearance-options">${APPEARANCE_STYLES.map(({ id, label, swatches }) =>
      `<label class="appearance-option"><input type="radio" name="appearanceStyle" value="${id}" ${id === currentAppearance().id ? 'checked' : ''}>
        <span class="appearance-preview" aria-hidden="true" style="--sample-nav:${swatches[0]};--sample-bg:${swatches[1]};--sample-accent:${swatches[2]}"></span>
        <span>${label}</span></label>`).join('')}</div></fieldset>
    <div class="row"><label for="theme" style="margin:0">Chế độ màu</label><select id="theme" style="width:auto">${[['auto', 'Theo hệ thống'], ['light', 'Sáng'], ['dark', 'Tối']].map(([k, t]) => `<option value="${k}" ${theme === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <span class="small muted">Thời tiết, hiệu ứng và âm thanh văn phòng chỉnh ngay trên trang Văn phòng (âm thanh mặc định tắt).</span></div></div>
  <form id="setf"><div class="card"><h2>Điều phối</h2><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px">
    <div><label>Cấp tự động hóa mặc định</label><select name="defaultLevel">${[3, 2, 1].map((l) => `<option ${s.defaultLevel == l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    ${f('maxParallel', 'Số nhiệm vụ song song tối đa', s.maxParallel)}${f('maxFixRounds', 'Số vòng sửa lỗi tối đa', s.maxFixRounds)}${f('maxFinalRounds', 'Số vòng nghiệm thu cuối tối đa', s.maxFinalRounds)}
    ${f('agentTimeoutMin', 'Thời gian tối đa mỗi lượt AI (phút)', s.agentTimeoutMin)}${f('testTimeoutMin', 'Thời gian tối đa kiểm thử (phút)', s.testTimeoutMin)}${f('cooldownMin', 'Tạm nghỉ khi hết hạn mức (phút)', s.cooldownMin)}
    ${f('b_runs', 'Ngân sách mặc định: lượt gọi AI', s.defaultBudget.maxAgentRuns)}${f('b_min', 'Ngân sách mặc định: phút', s.defaultBudget.maxMinutes)}${f('b_api', 'Ngân sách mặc định: USD API', s.defaultBudget.maxApiCostUsd)}</div>
    <label class="row" style="margin-top:10px;gap:8px"><input type="checkbox" name="debateAllowApi" style="width:auto" ${s.debateAllowApi ? 'checked' : ''}> Cho phép AI dạng API (có thể tính phí) tham gia Phòng tranh luận</label></div>
  <div class="card"><h2>API key (tùy chọn)</h2><p class="small muted">Lưu trong <span class="mono">data/secrets.json</span> trên máy chủ, không gửi lại giao diện. Để trống = giữ nguyên. CLI và Ollama cục bộ không cần API key.</p>
    ${['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'CUSTOM_OPENAI_API_KEY'].map((k) => `<label>${k} ${secrets[k] ? `<span class="pill ok">${esc(secrets[k])}</span>` : ''}</label><div class="row" style="flex-wrap:nowrap"><input name="${k}" type="password" autocomplete="new-password" placeholder="${secrets[k] ? 'Đã lưu — nhập để thay' : 'Chưa có'}">${secrets[k] ? `<button type="button" data-act="delkey" data-k="${k}">Xóa</button>` : ''}</div>`).join('')}</div>
  <div class="row" style="margin-top:14px"><button class="primary">Lưu cài đặt</button><button type="button" data-act="logout">Đăng xuất</button></div></form>`;
}
function applyTheme() {
  const root = document.documentElement;
  const theme = store.get('aihub_theme', 'auto');
  if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
  else delete root.dataset.theme;
  root.dataset.style = currentAppearance().id;
}

// =====================================================================================
// Bảng định tuyến
// =====================================================================================
async function viewDashboard() {
  const d = await api('GET', '/api/dashboard');
  const enabledAgents = AGENTS.filter((a) => a.enabled && a.kind !== 'manual');
  const readyAgents = enabledAgents.filter((a) => a.usable);
  const activeSched = (d.schedules || []).filter((s) => s.enabled);
  const pendingCount = (d.approvals?.length || 0) + (d.handoffs?.length || 0);
  const calEvents = d.calendar?.events || [];
  return `<h1>Tổng quan Giám đốc</h1><p class="sub">Toàn cảnh công việc hôm nay — sơ đồ mạng nhện lĩnh vực, lịch họp, báo cáo tự động, phê duyệt và hạn mức đội AI.</p>
  <div class="card dash-radar-card" style="margin-bottom:14px">
    <div class="row spread" style="gap:8px;flex-wrap:wrap">
      <h2 style="margin:0">Sơ đồ mạng nhện — Lĩnh vực công việc</h2>
      <div class="row" style="gap:6px">
        <button type="button" class="ghost small" id="dash-radar-add" title="Thêm nhóm lĩnh vực mới kèm từ khóa nhận diện">+ Thêm lĩnh vực</button>
        <select id="dash-radar-days" style="width:auto;padding:4px 8px;font-size:12.5px">
          <option value="7">7 ngày qua</option>
          <option value="30" selected>30 ngày qua</option>
          <option value="0">Tất cả thời gian</option>
        </select>
      </div>
    </div>
    <div id="dash-radar-body"><p class="small muted">Đang tải sơ đồ…</p></div>
  </div>
  <div class="kpis">
    <div class="kpi"><span>Lịch họp (48h)</span><b>${calEvents.length}</b></div>
    <div class="kpi"><span>Chờ phê duyệt</span><b style="color:${pendingCount ? 'var(--warn)' : 'inherit'}">${pendingCount}</b></div>
    <div class="kpi"><span>Lịch hẹn đang bật</span><b>${activeSched.length}/${d.schedules?.length || 0}</b></div>
    <div class="kpi"><span>AI sẵn sàng</span><b>${readyAgents.length}/${enabledAgents.length}</b></div>
  </div>
  <div class="grid" style="margin-top:14px">
    <div class="card leafy"><div class="row spread"><h2 style="margin:0">Lịch họp hôm nay &amp; ngày mai</h2><a class="small" href="#/connectors">Google Calendar</a></div>
      ${d.calendar?.connected
        ? (calEvents.length ? calEvents.map((ev) => `<div class="small" style="padding:7px 0;border-bottom:1px dashed var(--line)">
            <div><b>${esc(ev.summary)}</b>${ev.url ? ` · <a href="${esc(ev.url)}" target="_blank" rel="noopener">Mở</a>` : ''}</div>
            <div class="muted">${ev.start ? fmtTime(ev.start) : ''}${ev.location ? ` · ${esc(ev.location)}` : ''}</div></div>`).join('')
          : '<div class="small muted" style="margin-top:8px">Không có sự kiện nào trong 48 giờ tới.</div>')
        : '<div class="small muted" style="margin-top:8px">Chưa kết nối Google Calendar. Vào <a href="#/connectors">Kết nối → Composio</a> để liên kết.</div>'}
      ${d.calendar?.error ? `<div class="small" style="color:var(--bad);margin-top:6px">Lỗi đọc lịch: ${esc(d.calendar.error)}</div>` : ''}
    </div>
    <div class="card"><div class="row spread"><h2 style="margin:0">Hạn mức đội AI</h2><a class="small" href="#/agents">Chi tiết →</a></div>
      ${enabledAgents.length ? enabledAgents.map((a) => `<div style="padding:7px 0;border-bottom:1px dashed var(--line)">
        <div class="row spread"><span class="row" style="gap:6px">${av(a.id, 24)}<b>${esc(a.name)}</b></span>${pill(a.status)}</div>
        <div class="small muted" style="margin-top:3px">${quotaShort(a.quota) || esc(a.quota?.note || 'Chưa có lượt gọi')}</div></div>`).join('')
        : '<div class="small muted">Chưa bật AI nào.</div>'}
    </div>
    <div class="card"><div class="row spread"><h2 style="margin:0">Báo cáo Lịch hẹn gần nhất</h2><a class="small" href="#/schedules">Quản lý lịch →</a></div>
      ${d.recentReports?.length ? d.recentReports.map((r) => `<div class="small" style="padding:7px 0;border-bottom:1px dashed var(--line)">
        <div class="row spread"><b>${esc(r.thread_title || 'Lịch hẹn')}</b><span class="muted">${fmtTime(r.created_at)}</span></div>
        <div class="muted" style="margin:3px 0">${esc(String(r.preview || '').replace(/\s+/g, ' ').slice(0, 180))}…</div>
        <a href="#/chat/${encodeURIComponent(r.channel)}">Xem toàn bộ →</a></div>`).join('')
        : '<div class="small muted" style="margin-top:8px">Chưa có báo cáo tự động nào. Tạo lịch tại <a href="#/schedules">Lịch hẹn</a>.</div>'}
    </div>
    <div class="card"><div class="row spread"><h2 style="margin:0">Chờ bạn duyệt &amp; Dự án mở</h2><a class="small" href="#/inbox">Phê duyệt →</a></div>
      ${pendingCount ? d.approvals.map((a) => `<div class="row spread small" style="padding:6px 0;border-bottom:1px dashed var(--line)"><span>${esc(a.title)}</span><a href="#/inbox">Duyệt</a></div>`).join('')
        : '<div class="small muted" style="margin-top:6px">Không có mục nào chờ duyệt.</div>'}
      ${d.projects?.length ? `<h3 style="margin-top:10px">Dự án đang mở</h3>${d.projects.map((p) => `<div class="row spread small" style="padding:4px 0"><a href="#/project/${p.id}">${esc(p.title)}</a>${pill(p.status)}</div>`).join('')}` : ''}
      ${d.lanUrls?.length ? `<div class="small muted" style="margin-top:12px;padding-top:8px;border-top:1px dashed var(--line)"><b>Mở trên điện thoại (cùng Wi-Fi):</b><br>${d.lanUrls.map((u) => `<span class="mono">${esc(u)}</span>`).join(' · ')}<br>Mở bằng Safari/Chrome rồi chọn <i>Thêm vào màn hình chính</i> để dùng như ứng dụng.</div>` : ''}
    </div>
  </div>`;
}

function dashboardAfter() {
  const days = $('#dash-radar-days');
  const body = $('#dash-radar-body');
  if (!days || !body) return;
  let reqId = 0;
  let activeKey = '';
  const load = async (key = '') => {
    activeKey = key === activeKey ? '' : key;
    const id = ++reqId;
    try {
      const data = await api('GET', `/api/chat-topics/all?days=${days.value}&topic=${encodeURIComponent(activeKey)}`);
      if (id !== reqId) return;
      body.innerHTML = renderTopicRadarHtml(data, activeKey);
    } catch (e) { if (id === reqId) body.textContent = e.message; }
  };
  days.onchange = () => { activeKey = ''; load(''); };
  $('#dash-radar-add')?.addEventListener('click', async () => {
    const label = prompt('Tên nhóm lĩnh vực mới (ví dụ: Bất động sản, Xây dựng, Vận tải, Giáo dục):');
    if (!label || !label.trim()) return;
    const keywords = prompt(`Các từ khóa nhận diện cho "${label.trim()}" (phân cách bằng dấu phẩy):`, label.trim().toLowerCase());
    if (keywords === null) return;
    try {
      await api('POST', '/api/chat-topics/custom', { label: label.trim(), keywords });
      toast(`Đã thêm lĩnh vực "${label.trim()}"`);
      activeKey = '';
      load('');
    } catch (e) { toast(`Lỗi: ${e.message}`); }
  });
  body.onclick = async (e) => {
    const del = e.target.closest('[data-del-topic]');
    if (del) {
      if (!confirm('Xóa nhóm lĩnh vực tùy chỉnh này?')) return;
      try {
        await api('DELETE', `/api/chat-topics/custom/${encodeURIComponent(del.dataset.delTopic)}`);
        toast('Đã xóa nhóm lĩnh vực');
        activeKey = '';
        load('');
      } catch (err) { toast(`Lỗi: ${err.message}`); }
      return;
    }
    const key = e.target.closest('[data-topic]')?.dataset.topic;
    if (key) load(key);
  };
  load('');
}

const GUIDE_FEATURES = [
  {
    id: 'may-ceo',
    cat: 'Mây CEO & Đội AI',
    title: 'Mây CEO — Điều phối đa AI & Checkpoint',
    route: '#/agents',
    keywords: '@ceo phan tich song song checkpoint du phong failover',
    summary: 'Tự động phân tích độ phức tạp, chia việc cho đúng phòng ban (không huy động thừa), chạy song song và tự chuyển AI dự phòng khi gặp lỗi hoặc hết hạn mức.',
    steps: [
      'Cách 1 (Trong Chat): Gõ "@ceo <yêu cầu>" để Mây CEO tự lập kế hoạch, thực thi và tổng hợp kết quả.',
      'Cách 2 (Trong Đội AI): Nhập yêu cầu vào khung Mây CEO → bấm "Phân tích kế hoạch" hoặc "▶ Giao Mây CEO thực thi ngay".',
      'Nếu một bước bị gián đoạn, bấm "▶ Chạy tiếp từ checkpoint" để làm tiếp từ bước lỗi mà không mất công làm lại từ đầu.',
    ],
  },
  {
    id: 'office-modes',
    cat: 'Mây CEO & Đội AI',
    title: 'Văn phòng AI (Hoạt hình 2D & Bảng quản trị)',
    route: '#/office',
    keywords: 'van phong hoat hinh bang quan tri kpi phong ban',
    summary: 'Theo dõi đội AI làm việc theo thời gian thực qua 2 chế độ: Văn phòng hoạt hình 2D (Chibi/Anime/Isometric) và Bảng quản trị KPI chuyên nghiệp.',
    steps: [
      'Vào mục "Văn phòng" ở thanh bên trái.',
      'Dùng nút chuyển "Hoạt hình 2D" / "Bảng quản trị" ở góc trên bên phải để xem phòng ban, tiến độ Mây CEO và chi phí thật.',
    ],
  },
  {
    id: 'departments-roles',
    cat: 'Mây CEO & Đội AI',
    title: 'Phòng ban & Nhân sự chuyên môn',
    route: '#/agents',
    keywords: 'phong ban nhan su ke toan cong nghe sang tao kiem thu',
    summary: 'Quản lý 5 phòng ban mặc định (Ban điều hành, Công nghệ, Kế toán & Tài chính, Sáng tạo, Kiểm soát chất lượng) hoặc tự thêm phòng ban & vai trò mới.',
    steps: [
      'Vào "Đội AI", kéo xuống phần "Phòng ban & Nhân sự chuyên môn".',
      'Bấm "+ Thêm phòng ban" hoặc "+ Thêm nhân sự", chọn mô hình AI và kỹ năng gắn kèm.',
    ],
  },
  {
    id: 'tool-registry',
    cat: 'Công cụ & Kết nối',
    title: 'Bộ công cụ thực thi (GitHub, Terminal, Tệp, Sheets, Apps Script, Test)',
    route: '#/store',
    keywords: 'cong cu github terminal file apps script google sheets kiem thu',
    summary: 'Thực thi công cụ thật có nhật ký kiểm soát an toàn: đọc/ghi tệp trong thư mục dự án, sinh & kiểm tra mã Google Apps Script, chạy kiểm thử tự động, tạo PR/Issue GitHub.',
    steps: [
      'Vào "AI Hub Store" → phần "Bộ công cụ thực thi (Tool Registry)".',
      'Chọn công cụ hoặc bấm nút chạy nhanh (Liệt kê tệp src/, Tạo mẫu Apps Script, Chạy test...) để xem kết quả và nhật ký thực thi.',
    ],
  },
  {
    id: 'skills-store',
    cat: 'Công cụ & Kết nối',
    title: 'Quản lý & Cài đặt Kỹ năng (Skills)',
    route: '#/store',
    keywords: 'skill ky nang zip md github an toan',
    summary: 'Cài thêm kỹ năng từ tệp .zip, SKILL.md, link GitHub hoặc tự tạo Skill bằng ngôn ngữ tự nhiên; tự động quét an toàn trước khi kích hoạt.',
    steps: [
      'Vào "AI Hub Store", chọn tab "Kho gợi ý" hoặc "Tự tạo / Cài từ link".',
      'Bật/tắt từng Skill hoặc kiểm tra điểm hiệu quả thực tế sau khi giao việc.',
    ],
  },
  {
    id: 'zalo-polls-sheets',
    cat: 'Công cụ & Kết nối',
    title: 'Zalo cá nhân, Bình chọn tiến độ & Đồng bộ Google Sheets',
    route: '#/connectors',
    keywords: 'zalo binh chon poll google sheets drive augges gmail',
    summary: 'Gửi tin nhắn, tạo bình chọn tiến độ hàng loạt cho nhiều nhóm dự án Zalo, tự thu thập kết quả và đẩy lên Google Sheets hàng ngày/hàng tuần.',
    steps: [
      'Vào "Kết nối" → đăng nhập Zalo cá nhân (QR) và dán API Key Composio để bật Google Sheets / Drive / Gmail.',
      'Mở mục "Bình chọn nhóm Zalo" để chọn nhiều nhóm theo từ khóa, tạo bình chọn và bấm "Đẩy lên Google Sheets".',
    ],
  },
  {
    id: 'chat-shortcuts',
    cat: 'Cơ bản & Chat',
    title: 'Phím tắt & Lệnh nhanh trong Chat (0 token)',
    route: '#/chat/general',
    keywords: 'chat ocr pdf excel web search ghi nho dat lich giong noi',
    summary: 'Hỗ trợ đính kèm ảnh/PDF/Excel (OCR tự động), tìm kiếm Web thời gian thực, đặt lịch hẹn bằng lời tự nhiên, đọc giọng nói tiếng Việt và ghi nhớ dài hạn.',
    steps: [
      'Nhấn "Ctrl + K" ở bất kỳ trang nào để mở thanh tìm kiếm & nhảy nhanh tới trang, hội thoại hoặc hướng dẫn.',
      'Gõ "nhắc 8h30 sáng mai..." để đặt lịch ngay, hoặc "hãy nhớ ..." để lưu vào Trí nhớ dài hạn (0 token).',
    ],
  },
  {
    id: 'workflows-schedules',
    cat: 'Tự động hóa & Lịch',
    title: 'Workflow Builder & Lịch hẹn tự động',
    route: '#/schedules',
    keywords: 'workflow tu dong hoa webhook su kien lich hen',
    summary: 'Tạo quy trình nhiều bước (Công cụ → Mây CEO → Thông báo), tự động chạy theo lịch hẹn hoặc khi có sự kiện Webhook từ phần mềm nội bộ.',
    steps: [
      'Vào "Lịch hẹn" → kéo xuống phần "Workflow Builder & Tự động hóa".',
      'Bấm "+ Bước Công cụ / + Bước Mây CEO / + Bước Thông báo", chọn loại kích hoạt rồi bấm "Lưu Workflow" và "▶ Chạy ngay".',
    ],
  },
  {
    id: 'security-qa',
    cat: 'Bảo mật & Quản trị',
    title: 'Kiểm soát ngân sách, Bảo mật & Khôi phục (Rollback)',
    route: '#/office',
    keywords: 'bao mat ngan sach budget prompt injection rollback snapshot sao luu',
    summary: 'Chặn prompt injection, đặt giới hạn chi phí theo ngày/lượt, đối chiếu số liệu kế toán xác định và tạo bản chụp (Snapshot) để khôi phục dữ liệu bất kỳ lúc nào.',
    steps: [
      'Vào "Văn phòng" → chuyển sang chế độ "Bảng quản trị" → thẻ "Ngân sách, Bảo mật & Rollback".',
      'Nhập giới hạn chi tiêu ($/ngày, $/lượt) và bấm "+ Tạo Snapshot" trước khi thực hiện thay đổi lớn.',
    ],
  },
];

let GUIDE_STATE = { q: '', cat: 'Tất cả' };
async function viewGuide() {
  const [wfData, trData, scData, skData, deptData] = await Promise.all([
    api('GET', '/api/workflows').catch(() => ({ workflows: [] })),
    api('GET', '/api/tool-registry').catch(() => ({ tools: [] })),
    api('GET', '/api/schedules').catch(() => []),
    api('GET', '/api/skills/store').catch(() => ({ installed: [] })),
    api('GET', '/api/company/departments').catch(() => ({ departments: [] })),
  ]);
  GUIDE_STATE.live = {
    workflows: wfData.workflows || [],
    tools: trData.tools || [],
    schedules: Array.isArray(scData) ? scData : [],
    skills: skData.installed || [],
    departments: deptData.departments || [],
  };
  const cats = ['Tất cả', ...new Set(GUIDE_FEATURES.map((g) => g.cat))];
  return `<h1>Tìm kiếm &amp; Hướng dẫn tính năng</h1>
  <p class="sub">Tra cứu nhanh mọi tính năng, câu lệnh và hướng dẫn sử dụng AI Hub (không tốn token). Mẹo: nhấn <span class="mono">Ctrl + K</span> ở mọi nơi để tìm nhanh.</p>
  <div class="card" style="margin-bottom:14px">
    <div class="row" style="gap:8px;flex-wrap:wrap;margin-bottom:10px">
      <input id="guide-search" value="${esc(GUIDE_STATE.q)}" placeholder="Gõ từ khóa muốn tìm (vd: @ceo, zalo, google sheets, apps script, workflow, rollback, lịch hẹn...)" style="flex:1;min-width:260px">
      <button type="button" id="guide-clear" class="ghost small">Xóa lọc</button>
    </div>
    <div class="row" id="guide-cats" style="gap:6px;flex-wrap:wrap">
      ${cats.map((c) => `<button type="button" class="${GUIDE_STATE.cat === c ? 'primary' : 'ghost'} small" data-guide-cat="${esc(c)}">${esc(c)}</button>`).join('')}
    </div>
  </div>
  <div id="guide-results"></div>`;
}

function renderGuideResults() {
  const el = $('#guide-results');
  if (!el) return;
  const q = GUIDE_STATE.q.trim().toLowerCase();
  const norm = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
  const nq = norm(q);

  const matchedGuides = GUIDE_FEATURES.filter((g) => {
    if (GUIDE_STATE.cat !== 'Tất cả' && g.cat !== GUIDE_STATE.cat) return false;
    if (!nq) return true;
    return norm(`${g.title} ${g.cat} ${g.keywords} ${g.summary} ${g.steps.join(' ')}`).includes(nq);
  });

  const live = GUIDE_STATE.live || {};
  const liveHits = [];
  if (nq) {
    for (const t of (live.tools || [])) {
      if (norm(`${t.name} ${t.category} ${t.id} ${t.description}`).includes(nq)) {
        liveHits.push({ type: 'Công cụ', name: t.name, detail: `${t.category} · ${t.id}`, route: '#/store' });
      }
    }
    for (const w of (live.workflows || [])) {
      if (norm(`${w.name} ${w.description} ${w.trigger_type}`).includes(nq)) {
        liveHits.push({ type: 'Workflow', name: w.name, detail: `${w.trigger_type} · ${(w.steps || []).length} bước`, route: '#/schedules' });
      }
    }
    for (const s of (live.skills || [])) {
      if (norm(`${s.name} ${s.category} ${s.description}`).includes(nq)) {
        liveHits.push({ type: 'Skill', name: s.name, detail: s.category || 'Skill', route: '#/store' });
      }
    }
    for (const sc of (live.schedules || [])) {
      if (norm(`${sc.title} ${sc.prompt}`).includes(nq)) {
        liveHits.push({ type: 'Lịch hẹn', name: sc.title, detail: schedSummary(sc), route: '#/schedules' });
      }
    }
    for (const d of (live.departments || [])) {
      if (norm(`${d.name} ${(d.roles || []).map((r) => r.name).join(' ')}`).includes(nq)) {
        liveHits.push({ type: 'Phòng ban', name: d.name, detail: `${(d.roles || []).length} vai trò`, route: '#/agents' });
      }
    }
  }

  el.innerHTML = `
    ${liveHits.length ? `<div class="card leafy" style="margin-bottom:14px">
      <h2 style="margin-top:0">Kết quả dữ liệu trong hệ thống (${liveHits.length})</h2>
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px">
        ${liveHits.slice(0, 12).map((h) => `<a href="${esc(h.route)}" class="card" style="margin:0;padding:8px 10px;text-decoration:none;color:inherit">
          <div><span class="pill info">${esc(h.type)}</span> <b>${esc(h.name)}</b></div>
          <div class="small muted" style="margin-top:3px">${esc(h.detail)}</div>
        </a>`).join('')}
      </div>
    </div>` : ''}
    <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(340px,1fr));gap:12px">
      ${matchedGuides.map((g) => `<div class="card" style="margin:0;display:flex;flex-direction:column;justify-content:space-between;gap:8px">
        <div>
          <div class="row spread" style="margin-bottom:4px">
            <span class="pill">${esc(g.cat)}</span>
            <a href="${esc(g.route)}" class="small">Mở ngay →</a>
          </div>
          <h2 style="margin:4px 0 6px 0">${esc(g.title)}</h2>
          <p class="small muted" style="margin:0 0 8px 0">${esc(g.summary)}</p>
          <ol class="small" style="margin:0;padding-left:18px;display:flex;flex-direction:column;gap:4px">
            ${g.steps.map((st) => `<li>${esc(st)}</li>`).join('')}
          </ol>
        </div>
      </div>`).join('') || '<div class="empty">Không tìm thấy hướng dẫn phù hợp với từ khóa này.</div>'}
    </div>`;
}

function guideAfter() {
  renderGuideResults();
  $('#guide-search')?.addEventListener('input', (e) => {
    GUIDE_STATE.q = e.target.value;
    renderGuideResults();
  });
  $('#guide-clear')?.addEventListener('click', () => {
    GUIDE_STATE.q = '';
    GUIDE_STATE.cat = 'Tất cả';
    const inp = $('#guide-search');
    if (inp) inp.value = '';
    document.querySelectorAll('[data-guide-cat]').forEach((b) => {
      b.className = `${b.dataset.guideCat === 'Tất cả' ? 'primary' : 'ghost'} small`;
    });
    renderGuideResults();
  });
  $('#guide-cats')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-guide-cat]');
    if (!btn) return;
    GUIDE_STATE.cat = btn.dataset.guideCat;
    document.querySelectorAll('[data-guide-cat]').forEach((b) => {
      b.className = `${b.dataset.guideCat === GUIDE_STATE.cat ? 'primary' : 'ghost'} small`;
    });
    renderGuideResults();
  });
}

const VIEWS = {
  dashboard: { html: viewDashboard, after: dashboardAfter },
  office: { html: officeHtml, after: officeAfter, live: () => officeLive() },
  chat: { html: () => chatHtml(route[1] || 'general', route[2] || ''), after: chatAfter, live: chatLive },
  council: { html: () => chatHtml('council', '', route[1] || ''), after: chatAfter, live: chatLive },
  projects: { html: viewProjects },
  project: { html: viewProject },
  inbox: { html: viewInbox },
  kanban: { html: viewKanban },
  agents: { html: viewAgents },
  code: { html: viewCode },
  reports: { html: viewReports, after: reportsAfter },
  audit: { html: viewAudit },
  memory: { html: viewMemory, after: memoryAfter, live: memoryLive },
  schedules: { html: viewSchedules, after: schedulesAfter },
  connectors: { html: viewConnectors, after: connectorsAfter },
  store: { html: viewStore, after: storeAfter },
  guide: { html: viewGuide, after: guideAfter },
  settings: { html: viewSettings },
};

function showAndroidCheck(result, box = $('#android-check-result')) {
  if (!box) return;
  box.innerHTML = result.checks.map(({ label, ok, hint }) =>
    `<div><b>${esc(label)}</b> · ${ok ? 'Có sẵn' : esc(hint)}</div>`).join('')
    + (result.checks.some((check) => check.key === 'sdk' && !check.ok)
      ? '<a href="https://developer.android.com/studio" target="_blank" rel="noopener">Mở trang Android SDK và xem giấy phép</a>' : '');
}

// ---------- sự kiện chung ----------
function bindCommon() {
  const main = $('#main');
  $('#newp')?.addEventListener('submit', (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    act(e.submitter, async () => {
      if (/\b(?:android|apk|assembleDebug|testDebugUnitTest|bundleRelease)\b/i.test(f.get('goal') + ' ' + f.get('testCommand'))) {
        const result = await api('GET', '/api/system/android-build');
        showAndroidCheck(result);
        if (!result.ready && !confirm('Máy chưa sẵn sàng build Android. Bạn muốn giao cho AI viết mã trước và kiểm thử sau?')) return;
      }
      const p = await api('POST', '/api/projects', { goal: f.get('goal'), title: f.get('title'), level: Number(f.get('level')), testCommand: f.get('testCommand'), workspaceDir: String(f.get('workspaceDir') || '').trim(), budget: { maxApiCostUsd: Number(f.get('api')) || 0, maxAgentRuns: Number(f.get('runs')) || 80 } });
      toast('Đã giao việc — đội AI đang phân tích mục tiêu');
      location.hash = `#/project/${p.id}`;
    }, null, false);
  });
  $('#adda')?.addEventListener('submit', (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const config = {}; if (f.get('priceIn')) config.priceIn = Number(f.get('priceIn')); if (f.get('priceOut')) config.priceOut = Number(f.get('priceOut'));
    act(e.submitter, () => api('POST', '/api/agents', { name: f.get('name'), provider: f.get('provider'), model: f.get('model'), config }), 'Đã thêm AI');
  });
  $('#setf')?.addEventListener('submit', (e) => {
    e.preventDefault(); const f = new FormData(e.target); const n = (k) => Number(f.get(k));
    const secrets = {}; for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY', 'DEEPSEEK_API_KEY', 'GROQ_API_KEY', 'OPENROUTER_API_KEY', 'CUSTOM_OPENAI_API_KEY']) if (f.get(k)) secrets[k] = f.get(k);
    act(e.submitter, () => api('PUT', '/api/settings', { secrets, settings: { defaultLevel: n('defaultLevel'), maxParallel: n('maxParallel'), maxFixRounds: n('maxFixRounds'), maxFinalRounds: n('maxFinalRounds'), agentTimeoutMin: n('agentTimeoutMin'), testTimeoutMin: n('testTimeoutMin'), cooldownMin: n('cooldownMin'), debateAllowApi: f.get('debateAllowApi') === 'on', defaultBudget: { maxAgentRuns: n('b_runs'), maxMinutes: n('b_min'), maxApiCostUsd: n('b_api') } } }), 'Đã lưu');
  });
  $('#theme')?.addEventListener('change', (e) => { store.set('aihub_theme', e.target.value); applyTheme(); });
  $('#appearance-styles')?.addEventListener('change', (event) => {
    if (event.target.name !== 'appearanceStyle') return;
    store.set('aihub_style', event.target.value);
    applyTheme();
  });
  $('#kproj')?.addEventListener('change', (e) => { location.hash = `#/kanban${e.target.value ? `/${e.target.value}` : ''}`; });
  $('#cproj')?.addEventListener('change', (e) => { location.hash = `#/code/${e.target.value}`; });
  if ($('#plog')) api('GET', `/api/audit?project=${route[1]}`).then((rows) => { $('#plog').outerHTML = auditTable(rows); });

  main.onclick = async (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const { act: a, id } = el.dataset;
    if (['file', 'copy'].includes(a) || el.tagName === 'A') e.preventDefault();
    const pid = el.dataset.pid || route[1];
    if (a === 'unsel') { OFF.sel = null; drawSide(); }
    if (a === 'revoke-grant') act(el, () => api('DELETE', `/api/workspace-grants/${id}`), 'Đã thu hồi quyền');
    if (a === 'sys-check') act(el, async () => {
      const u = await api('GET', '/api/system/updates?fetch=1');
      $('#sys-updates')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: renderUpdateCard(u) }).firstElementChild);
      toast(u.behind > 0 ? `Có ${u.behind} bản cập nhật mới trên GitHub` : 'Bạn đang dùng phiên bản mới nhất');
    }, null, false);
    if (a === 'sys-update') act(el, async () => {
      const r = await api('POST', '/api/system/update', {});
      if (r.updates) $('#sys-updates')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: renderUpdateCard(r.updates) }).firstElementChild);
      toast(r.updated ? (r.needsRestart ? `Đã cập nhật lên ${r.after} — hãy khởi động lại Mo-AI-Hub.cmd để áp dụng toàn bộ thay đổi` : `Đã cập nhật lên ${r.after} — bấm Ctrl+F5 để nạp giao diện mới`) : 'Đã là phiên bản mới nhất');
    }, null, false);
    if (a === 'sys-startup') act(el, async () => {
      const enabled = el.dataset.enabled === '1';
      const r = await api('POST', '/api/system/startup', { enabled });
      $('#sys-startup')?.replaceWith(Object.assign(document.createElement('div'), { innerHTML: renderStartupCard(r) }).firstElementChild);
      toast(r.enabled ? 'Đã bật tự khởi động AI Hub cùng Windows' : 'Đã tắt khởi động cùng Windows');
    }, null, false);
    if (a === 'sys-dnotify') act(el, () => api('PUT', '/api/system/desktop-notify', { enabled: el.dataset.enable === '1' }), el.dataset.enable === '1' ? 'Đã bật thông báo đẩy Windows' : 'Đã tắt thông báo đẩy Windows');
    if (a === 'sys-dnotify-test') act(el, () => api('POST', '/api/system/desktop-notify/test', {}), 'Đã gửi thông báo đẩy ra góc dưới bên phải màn hình!', false);
    if (a === 'sys-backup-dl') downloadHubBackup();
    if (a === 'sys-backup-now') act(el, () => api('POST', '/api/system/backup', {}), (r) => `Đã lưu bản sao lưu ${r.file}`);
    if (a === 'sys-backup-drive-now') act(el, () => api('POST', '/api/system/backup/drive', {}), (r) => `Đã sao lưu ${r.file} lên Google Drive (${r.folderName})!`);
    if (a === 'sys-backup-drive-toggle') act(el, () => api('PUT', '/api/system/backup/drive', { enabled: el.checked }), el.checked ? 'Đã bật tự động sao lưu Google Drive mỗi ngày' : 'Đã tắt tự động sao lưu Google Drive');
    if (a === 'sys-backup-restore') {
      const inp = $('#backup-restore-file');
      if (inp) {
        inp.onchange = async () => {
          const f = inp.files?.[0];
          inp.value = '';
          if (!f || !confirm(`Khôi phục dữ liệu (bổ sung mục chưa có) từ tệp "${f.name}"?`)) return;
          try {
            const payload = JSON.parse(await f.text());
            const r = await api('POST', '/api/system/backup/restore', payload);
            toast(`Đã khôi phục: ${r.restored.schedules} lịch hẹn, ${r.restored.memories} ghi nhớ, ${r.restored.templates} mẫu lệnh, ${r.restored.threads} hội thoại`);
          } catch (e) { toast(`Lỗi khôi phục: ${e.message}`); }
        };
        inp.click();
      }
    }
    if (a === 'cmp-vote') act(el, () => api('POST', '/api/chat-compare-vote', { messageId: Number(id) }), 'Đã ghi nhận câu trả lời tốt hơn và cộng điểm năng lực cho AI!');
    if (a === 'add-cal') {
      const m = CHAT_MSGS.get(Number(id));
      const dlg = $('#work-order-dialog');
      if (m && dlg) {
        const defDate = new Date(Date.now() + 3600000);
        const pad = (n) => String(n).padStart(2, '0');
        const defLocal = `${defDate.getFullYear()}-${pad(defDate.getMonth() + 1)}-${pad(defDate.getDate())}T${pad(defDate.getHours())}:00`;
        const firstLine = String(m.content || '').split('\n').find((l) => l.trim())?.replace(/^#+\s*/, '').slice(0, 90) || 'Sự kiện từ AI Hub';
        dlg.innerHTML = `<div class="row spread"><h2 style="margin:0">Thêm sự kiện Google Calendar</h2><button type="button" id="cal-x">Đóng</button></div>
          <p class="small muted">Sự kiện sẽ được gửi sang mục <b>Phê duyệt</b> để bạn xác nhận trước khi ghi lên Google Calendar.</p>
          <form id="cal-form">
            <label>Tiêu đề sự kiện</label><input name="summary" required value="${esc(firstLine)}">
            <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px">
              <div><label>Bắt đầu</label><input name="start" type="datetime-local" required value="${defLocal}"></div>
              <div><label>Thời lượng (phút)</label><input name="mins" type="number" min="15" max="480" value="60"></div>
            </div>
            <label>Địa điểm (tùy chọn)</label><input name="location" placeholder="vd: Văn phòng / Google Meet">
            <label>Ghi chú</label><textarea name="description">${esc(String(m.content || '').slice(0, 800))}</textarea>
            <div class="row" style="margin-top:10px"><button class="primary">Tạo yêu cầu thêm lịch</button></div>
          </form>`;
        dlg.querySelector('#cal-x').onclick = () => dlg.close();
        dlg.querySelector('#cal-form').onsubmit = async (e) => {
          e.preventDefault();
          const f = new FormData(e.target);
          const startDate = new Date(String(f.get('start')));
          const endDate = new Date(startDate.getTime() + Number(f.get('mins') || 60) * 60000);
          await act(e.submitter, async () => {
            await api('POST', '/api/connectors/calendar/create', {
              summary: f.get('summary'), start: startDate.toISOString(), end: endDate.toISOString(),
              location: f.get('location'), description: f.get('description'),
            });
            dlg.close();
          }, 'Đã tạo phiếu thêm Google Calendar — vào Phê duyệt để xác nhận!', false);
        };
        dlg.showModal();
      }
    }
    if (a === 'proj') { if (el.dataset.a === 'cancel' && !confirm('Hủy toàn bộ dự án? Các nhiệm vụ đang chạy sẽ dừng ở lượt kế tiếp.')) return; act(el, () => api('POST', `/api/projects/${pid}/${el.dataset.a}`)); }
    if (a === 'del-proj') { if (!confirm('Xóa hẳn dự án này và toàn bộ lịch sử nhiệm vụ của nó?')) return; act(el, async () => { await api('DELETE', `/api/projects/${id}`); if (route[0] === 'project' && route[1] === id) location.hash = '#/projects'; else await render(); }, 'Đã xóa dự án', false); }
    if (a === 'del-msg') { if (!confirm('Xóa tin nhắn này?')) return; act(el, async () => { await api('DELETE', `/api/chat-messages/${id}`); el.closest('.bubble')?.remove(); }, 'Đã xóa tin nhắn', false); }
    if (a === 'export-docx') {
      const m = CHAT_MSGS.get(Number(id));
      if (m && window.Docx) {
        const bytes = window.Docx.build({
          title: `Báo cáo từ ${agentName(m.author)}`,
          subtitle: `Xuất lúc ${fmtTime(Date.now())}`,
          blocks: [{ type: 'author', text: `${agentName(m.author)} — ${fmtTime(m.created_at)}`, me: false }, ...String(m.content || '').split('\n').map((l) => ({ type: 'text', text: l }))],
        });
        const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
        Object.assign(document.createElement('a'), { href: url, download: `bao-cao-ai-hub-${id}.docx` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('Đã tải báo cáo Word (.docx)');
      }
    }
    if (a === 'export-csv') {
      const m = CHAT_MSGS.get(Number(id));
      if (m) {
        const lines = String(m.content || '').split('\n').filter((l) => l.includes('|') && !/^\s*\|?\s*:?-{2,}/.test(l));
        const csv = '\uFEFF' + lines.map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => `"${c.trim().replace(/"/g, '""')}"`).join(',')).join('\r\n');
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        Object.assign(document.createElement('a'), { href: url, download: `bang-ai-hub-${id}.csv` }).click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast('Đã tải bảng Excel (.csv chuẩn UTF-8)');
      }
    }
    if (a === 'push-sheets') {
      const m = CHAT_MSGS.get(Number(id));
      if (m) {
        const rows = String(m.content || '').split('\n')
          .filter((l) => l.includes('|') && !/^\s*\|?\s*:?-{2,}/.test(l))
          .map((l) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim()));
        if (!rows.length) { toast('Không tìm thấy bảng dữ liệu trong tin nhắn này'); return; }
        proposeUploadToSheets(rows, `Bảng từ tin nhắn #${id}`);
      }
    }
    if (a === 'tg-test') act(el, () => api('POST', '/api/connectors/telegram/test', {}), 'Đã gửi tin thử tới Telegram của bạn!', false);
    if (a === 'tg-owner') act(el, () => api('PUT', '/api/connectors/telegram', { config: { ownerChatId: id } }), 'Đã đặt Chủ nhân Telegram');
    if (a === 'wh-copy') navigator.clipboard?.writeText(el.dataset.v || '').then(() => toast('Đã sao chép mã webhook secret'));
    if (a === 'wh-rotate') act(el, () => api('POST', '/api/connectors/webhook/rotate', {}), 'Đã đổi mã webhook secret mới');
    if (a === 'wh-test') act(el, () => api('POST', '/api/connectors/webhook/test', { autoAsk: false }), 'Đã gửi thử sự kiện mẫu vào [Webhook] thu-nghiem (0 token AI)!');
    if (a === 'fld-del') act(el, () => api('DELETE', `/api/connectors/local-folders/${encodeURIComponent(id)}`), 'Đã bỏ theo dõi thư mục');
    if (a === 'oll-pull') act(el, () => api('POST', '/api/connectors/ollama/pull', { model: id }), `Đang tải model ${id} trong nền…`);
    if (a === 'rem-start') act(el, () => api('POST', '/api/connectors/remote/start', {}), 'Đang mở đường hầm HTTPS Cloudflare…');
    if (a === 'rem-stop') act(el, () => api('POST', '/api/connectors/remote/stop', {}), 'Đã tắt đường hầm Cloudflare');
    if (a === 'del-agent') { if (!confirm('Xóa tài khoản AI này khỏi danh sách?')) return; act(el, () => api('DELETE', `/api/agents/${id}`), 'Đã xóa AI'); }
    if (a === 'replan') act(el, () => api('POST', `/api/projects/${pid}/replan`), 'Đang lập lại kế hoạch');
    if (a === 'task') { const d = await api('GET', `/api/projects/${pid}`); const dlg = $('#taskdlg'); dlg.innerHTML = taskDialog(d.tasks.find((t) => t.id === id), d); dlg.showModal(); dlg.onclick = main.onclick; }
    if (a === 'close') el.closest('dialog').close();
    if (a === 'reassign') act(el, () => api('POST', `/api/tasks/${id}/reassign`, { executorId: $('#rx').value || null, reviewerId: $('#rr').value || null }).then(() => el.closest('dialog').close()), 'Đã đổi phân công');
    if (a === 'retry') act(el, () => api('POST', `/api/tasks/${id}/retry`).then(() => el.closest('dialog').close()), 'Đã xếp hàng chạy lại');
    if (a === 'retry-build') act(el, () => api('POST', `/api/tasks/${id}/retry`, { buildOnly: true }).then(() => el.closest('dialog').close()), 'Đã xếp hàng kiểm thử bản hiện tại');
    if (a === 'retry-review' && confirm('Nghiệm thu bản làm việc hiện tại theo tiêu chí nhiệm vụ, không chạy lệnh build chung của dự án?')) {
      act(el, () => api('POST', `/api/tasks/${id}/retry`, { reviewOnly: true }).then(() => el.closest('dialog').close()), 'Đã xếp hàng nghiệm thu đầu ra');
    }
    if (a === 'android-check') act(el, async () => showAndroidCheck(await api('GET', '/api/system/android-build')), null, false);
    if (a === 'pick-proj-dir') openFolderBrowser($('#newp-dir')?.value.trim() || '', (picked) => {
      const inp = $('#newp-dir');
      if (inp) inp.value = picked;
      toast(`Đã chọn thư mục: ${picked}`);
    });
    if (a === 'android-prepare') act(el, async () => {
      $('#android-check-result').textContent = 'Đang chuẩn bị JDK. Có thể mất vài phút…';
      try { showAndroidCheck(await api('POST', '/api/system/android-build/prepare', {})); }
      catch (error) { $('#android-check-result').textContent = error.message; throw error; }
    }, null, false);
    if (a === 'android-prepare-task') act(el, async () => {
      const box = el.closest('dialog').querySelector('[data-task-android-check]');
      box.textContent = 'Đang kiểm tra và bổ sung công cụ…';
      try { showAndroidCheck(await api('POST', `/api/tasks/${id}/prepare-android`, {}), box); }
      catch (error) { box.textContent = error.message; throw error; }
    }, null, false);
    if (a === 'canceltask') { if (!confirm('Hủy nhiệm vụ này?')) return; act(el, () => api('POST', `/api/tasks/${id}/cancel`).then(() => el.closest('dialog').close())); }
    if (a === 'approve' || a === 'reject') act(el, () => api('POST', `/api/approvals/${id}`, { decision: a, note: $(`[data-note="${id}"]`)?.value || '' }), a === 'approve' ? 'Đã phê duyệt' : 'Đã từ chối');
    if (a === 'inbox-bulk-reject') {
      const ids = Array.from(document.querySelectorAll('.inbox-pick:checked')).map((cb) => Number(cb.value)).filter(Boolean);
      if (!ids.length) { toast('Hãy tick chọn ít nhất 1 đề xuất cần xóa'); return; }
      if (confirm(`Xóa ${ids.length} đề xuất đã chọn?`)) act(el, () => api('POST', '/api/approvals/bulk-reject', { ids }), (r) => `Đã xóa ${r.count} đề xuất`);
    }
    if (a === 'inbox-clear-all') {
      if (confirm('Xóa toàn bộ các đề xuất đang chờ?')) act(el, () => api('POST', '/api/approvals/bulk-reject', { all: true }), (r) => `Đã xóa ${r.count} đề xuất`);
    }
    if (a === 'mem-clear-pending') {
      if (confirm('Xóa toàn bộ các đề xuất ghi nhớ đang chờ?')) act(el, () => api('POST', '/api/memories/clear-pending', {}), (r) => `Đã xóa ${r.count} đề xuất ghi nhớ`);
    }
    if (a === 'zpe-open') {
      $(`[data-zpoll-view="${id}"]`).hidden = true;
      $(`[data-zpoll-editor="${id}"]`).hidden = false;
    }
    if (a === 'zpe-cancel') {
      $(`[data-zpoll-editor="${id}"]`).hidden = true;
      $(`[data-zpoll-view="${id}"]`).hidden = false;
    }
    if (a === 'zpe-save') {
      act(el, () => api('PATCH', `/api/approvals/${id}`, {
        question: $(`[data-zpe-q="${id}"]`)?.value.trim() || '',
        options: $(`[data-zpe-opts="${id}"]`)?.value || '',
        allowMultiChoices: Boolean($(`[data-zpe-multi="${id}"]`)?.checked),
        isAnonymous: Boolean($(`[data-zpe-anon="${id}"]`)?.checked),
        note: $(`[data-zpe-note="${id}"]`)?.value || '',
      }), 'Đã lưu chỉnh sửa bình chọn');
    }
    if (a === 'se-open') {
      const v = $(`[data-sheet-view="${id}"]`), ed = $(`[data-sheet-editor="${id}"]`);
      if (v && ed) { v.hidden = true; ed.hidden = false; }
    }
    if (a === 'se-cancel') {
      const v = $(`[data-sheet-view="${id}"]`), ed = $(`[data-sheet-editor="${id}"]`);
      if (v && ed) { ed.hidden = true; v.hidden = false; }
    }
    if (a === 'se-del-row') {
      const tr = el.closest('tr');
      const tb = tr?.parentElement;
      if (tb && tb.children.length > 1) tr.remove();
      else toast('Cần giữ lại ít nhất 1 dòng');
    }
    if (a === 'se-add-row') {
      const tb = $(`[data-se-table="${id}"] tbody`);
      const cols = Number(el.dataset.cols || 1);
      if (tb) {
        const idx = tb.children.length + 1;
        tb.insertAdjacentHTML('beforeend', `<tr><td class="muted">${idx}</td>${Array.from({ length: cols }, () => '<td style="padding:3px"><input value="" style="width:100%;min-width:85px;padding:4px 6px;font-size:12.5px"></td>').join('')}<td><button type="button" class="linkbtn" data-act="se-del-row" title="Xóa dòng này">×</button></td></tr>`);
      }
    }
    if (a === 'se-save') {
      const tb = $(`[data-se-table="${id}"] tbody`);
      const title = $(`[data-se-title="${id}"]`)?.value.trim() || '';
      const range = $(`[data-se-range="${id}"]`)?.value.trim() || '';
      const values = tb ? Array.from(tb.querySelectorAll('tr')).map((tr) => Array.from(tr.querySelectorAll('input')).map((inp) => inp.value)) : [];
      act(el, () => api('PATCH', `/api/approvals/${id}`, { title, range, values }), 'Đã lưu chỉnh sửa bảng Google Sheets');
    }
    if (a === 'copy') { await navigator.clipboard.writeText($(`#hp${id}`).textContent); toast('Đã sao chép'); }
    if (a === 'handoff-withdraw') act(el, () => api('POST', `/api/handoffs/${id}/withdraw`, {}), 'Đã chuyển sang AI khác');
    if (a === 'handoff') act(el, () => api('POST', `/api/handoffs/${id}`, { response: $(`[data-resp="${id}"]`).value }), 'Đã gửi kết quả');
    if (a === 'test') { toast('Đang gửi một lời gọi thử thật tới AI…'); act(el, () => api('POST', `/api/agents/${id}/test`)); }
    if (a === 'add-account') act(el, () => api('POST', `/api/agents/${id}/add-account`), 'Đã thêm chỗ cho tài khoản mới — bấm "Đăng nhập tài khoản này"');
    if (a === 'login') act(el, async () => { await api('POST', `/api/agents/${id}/login`); setTimeout(watchLogins, 500); }, 'Đang mở trang đăng nhập…');
    if (a === 'login-code') act(el, () => api('POST', `/api/agents/${id}/login/code`, { code: $(`[data-code="${id}"]`).value }), 'Đã gửi mã — chờ xác nhận…');
    if (a === 'cancel-login') act(el, () => api('DELETE', `/api/agents/${id}/login`), 'Đã hủy đăng nhập');
    if (a === 'copy-login') navigator.clipboard?.writeText(el.dataset.url).then(() => toast('Đã chép link — dán vào cửa sổ ẩn danh'), () => toast('Không chép được, hãy bôi đen và chép tay'));
    if (a === 'enable') act(null, () => api('PATCH', `/api/agents/${id}`, { enabled: el.checked }));
    if (a === 'uncool') act(el, () => api('PATCH', `/api/agents/${id}`, { clearCooldown: true }));
    if (a === 'model') { const ag = AGENTS.find((x) => x.id === id); const m = prompt('Tên model (để trống = mặc định của công cụ):', ag.model || ''); if (m !== null) act(null, () => api('PATCH', `/api/agents/${id}`, { model: m.trim() })); }
    if (a === 'score') { const v = prompt(`Điểm ${META.skills[el.dataset.skill]} (0-100):`, el.firstChild.textContent); if (v !== null && v !== '') act(null, () => api('PUT', `/api/agents/${id}/scores`, { scores: { [el.dataset.skill]: Number(v) } })); }
    if (a === 'file') { const r = await api('GET', `/api/projects/${pid}/file?path=${encodeURIComponent(el.dataset.path)}`); $('#fname').textContent = r.path; $('#fview').textContent = r.content; }
    if (a === 'delkey') act(el, () => api('PUT', '/api/settings', { secrets: { [el.dataset.k]: '' } }), 'Đã xóa key');
    if (a === 'zdel') { if (confirm('Xóa Zalo Bot Token khỏi máy chủ?')) act(el, () => api('PUT', '/api/connectors/zalo', { secret: '' }), 'Đã xóa token'); }
    if (a === 'cdel') { if (confirm('Xóa Composio API key khỏi máy chủ?')) act(el, () => api('PUT', '/api/connectors/composio', { secret: '' }), 'Đã xóa key'); }
    if (a === 'ghdel') { if (confirm('Xóa GitHub Token khỏi máy chủ? (Sẽ quay về dùng gh CLI nếu đã đăng nhập)')) act(el, () => api('PUT', '/api/connectors/github', { secret: '' }), 'Đã xóa token'); }
    if (a === 'zplogin') act(el, () => api('POST', '/api/connectors/zalo-personal/login'), 'Đang tạo mã QR…');
    if (a === 'zpsync') act(el, async () => { const r = await api('POST', '/api/connectors/zalo-personal/sync', { days: 7 }); toast(`Đã đồng bộ thêm ${r.count} tin nhắn Zalo`); }, null);
    if (a === 'zpcancel') act(el, () => api('DELETE', '/api/connectors/zalo-personal/login'), 'Đã huỷ');
    if (a === 'zplogout') { if (confirm('Đăng xuất Zalo cá nhân khỏi AI Hub?')) act(el, () => api('POST', '/api/connectors/zalo-personal/logout'), 'Đã đăng xuất'); }
    if (a === 'zptpl-save') {
      const firstId = ($('#zp-poll-thread')?.value || '').split(',').filter(Boolean)[0] || '';
      const firstRow = firstId ? $(`#zp-poll-thread-menu [data-zp-pick="zp-poll-thread"][data-val="${CSS.escape(firstId)}"]`) : null;
      const groupName = firstRow?.dataset?.label || $('#zp-poll-thread-search')?.value.trim() || '';
      const name = $('#zp-poll-tplname')?.value.trim() || prompt('Đặt tên cho mẫu bình chọn này:', $('#zp-poll-q')?.value.trim().slice(0, 40) || '');
      if (name) {
        act(el, () => api('POST', '/api/zalo-polls/templates', {
          name,
          threadId: firstId,
          groupName,
          question: $('#zp-poll-q')?.value || '',
          options: $('#zp-poll-opts')?.value || '',
          allowMultiChoices: Boolean($('#zp-poll-multi')?.checked),
          allowAddNewOption: Boolean($('#zp-poll-addopt')?.checked),
          isAnonymous: Boolean($('#zp-poll-anon')?.checked),
          note: $('#zp-poll-note')?.value || '',
        }), 'Đã lưu mẫu bình chọn');
      }
    }
    if (a === 'zptpl-use') {
      const t = (window.LAST_ZPOLL_DATA?.templates || []).find((x) => x.id === id);
      if (t) {
        const menu = $('#zp-poll-thread-menu');
        if (menu) {
          menu.querySelectorAll('input[type="checkbox"]').forEach((cb) => { cb.checked = t.threadId ? cb.value === t.threadId : false; });
          const tags = $('#zp-poll-thread-tags');
          if (t.threadId && $('#zp-poll-thread')) $('#zp-poll-thread').value = t.threadId;
          if (tags && t.threadId && t.groupName) {
            tags.innerHTML = `<span class="pill acc" style="display:inline-flex;align-items:center;gap:4px">${esc(t.groupName)} <button type="button" class="linkbtn" data-zp-untag="zp-poll-thread" data-val="${esc(t.threadId)}" style="font-size:13px;line-height:1">×</button></span>`;
          }
        }
        if ($('#zp-poll-q')) $('#zp-poll-q').value = t.question || '';
        if ($('#zp-poll-opts')) $('#zp-poll-opts').value = (t.options || []).join('\n');
        if ($('#zp-poll-multi')) $('#zp-poll-multi').checked = Boolean(t.allowMultiChoices);
        if ($('#zp-poll-addopt')) $('#zp-poll-addopt').checked = Boolean(t.allowAddNewOption);
        if ($('#zp-poll-anon')) $('#zp-poll-anon').checked = Boolean(t.isAnonymous);
        if ($('#zp-poll-note')) $('#zp-poll-note').value = t.note || '';
        if ($('#zp-poll-tplname')) $('#zp-poll-tplname').value = t.name || '';
        toast(`Đã nạp mẫu "${t.name}"`);
      }
    }
    if (a === 'zptpl-del') { if (confirm('Xóa mẫu bình chọn này?')) act(el, () => api('DELETE', `/api/zalo-polls/templates/${id}`), 'Đã xóa mẫu'); }
    if (a === 'zppoll-preset-progress') {
      if ($('#zp-poll-q')) $('#zp-poll-q').value = 'Tiến độ {du_an} hiện đang ở mức nào?';
      if ($('#zp-poll-opts')) {
        $('#zp-poll-opts').value = [
          'Chưa triển khai',
          'Đang chuẩn bị, tập kết vật tư',
          'Thi công dưới 25%',
          'Thi công 25–49%',
          'Thi công 50–74%',
          'Thi công 75–99%',
          'Hoàn thành thi công 100%',
          'Đang nghiệm thu',
          'Đã nghiệm thu',
          'Đã bàn giao',
          'Đang lập hồ sơ thanh toán',
          'Đã gửi hồ sơ – Chờ duyệt',
          'Đã duyệt hồ sơ thanh toán',
          'Đã xuất hóa đơn',
          'Chờ thanh toán',
          'Đã thanh toán một phần',
          'Đã thanh toán đủ (chưa gồm giữ lại)',
          'Đang quyết toán / Bảo hành',
          'Hoàn tất toàn bộ dự án',
          'Có vướng mắc / Chậm tiến độ',
        ].join('\n');
        $('#zp-poll-opts').rows = 10;
      }
      if ($('#zp-poll-multi')) $('#zp-poll-multi').checked = true;
      if ($('#zp-poll-addopt')) $('#zp-poll-addopt').checked = true;
      if ($('#zp-poll-note')) $('#zp-poll-note').value = 'Mời các anh em kỹ sư cập nhật tiến độ {du_an} trên bình chọn này nhé.';
      if ($('#zp-poll-tplname') && !$('#zp-poll-tplname').value) $('#zp-poll-tplname').value = 'Tiến độ dự án (20 mức)';
      toast('Đã nạp mẫu 20 mức tiến độ dự án');
    }
    if (a === 'zpoll-clone') act(el, () => api('POST', `/api/zalo-polls/${id}/clone`, {}), (r) => `Đã nhân bản sang ${r.record?.weekLabel || 'tuần mới'} — vào Phê duyệt #${r.approvalId}`);
    if (a === 'zpoll-add-opt') {
      const opt = prompt('Nhập phương án mới cần thêm vào bình chọn đang mở trên Zalo (mỗi dòng hoặc cách nhau bằng dấu phẩy):');
      if (opt && opt.trim()) {
        const list = opt.split(/\r?\n|,/).map((s) => s.trim()).filter(Boolean);
        act(el, () => api('POST', `/api/zalo-polls/${id}/add-options`, { options: list }), 'Đã thêm phương án mới vào bình chọn trên Zalo');
      }
    }
    if (a === 'zpoll-recreate') {
      const w = (window.LAST_ZPOLL_DATA?.polls || []).find((x) => x.id === id);
      if (!w) return;
      const q = prompt('Sửa câu hỏi bình chọn (Zalo không cho sửa trực tiếp bình chọn đã đăng — hệ thống sẽ khóa bình chọn cũ và tạo phiếu mới):', w.question || '');
      if (q === null || !q.trim()) return;
      const opts = prompt('Sửa danh sách phương án (ngăn cách bằng dấu | ):', (w.options || []).join(' | '));
      if (opts === null) return;
      const optList = opts.split('|').map((s) => s.trim()).filter(Boolean);
      if (optList.length < 2) { toast('Cần ít nhất 2 phương án'); return; }
      act(el, () => api('POST', `/api/zalo-polls/${id}/recreate`, { question: q.trim(), options: optList, lockOld: true }),
        (r) => `Đã khóa bình chọn cũ & tạo phiếu mới #${r.approvalId} — vào Phê duyệt để đăng`);
    }
    if (a === 'zpoll-sync') act(el, () => api('POST', `/api/zalo-polls/${id}/sync`, {}), 'Đã cập nhật kết quả bình chọn');
    if (a === 'zpoll-sync-all') act(el, () => api('POST', '/api/zalo-polls/sync-all', {}), (r) => `Đã cập nhật ${r.synced?.length || 0} bình chọn`);
    if (a === 'zpoll-push-sheets') {
      const urlOrId = $('#zp-sheets-url')?.value.trim() || '';
      const sheetName = $('#zp-sheets-tab')?.value.trim() || 'Tiến độ dự án';
      if (!urlOrId) { toast('Hãy dán link hoặc mã Google Sheets trước'); return; }
      localStorage.setItem('aihub_zp_sheets_url', urlOrId);
      localStorage.setItem('aihub_zp_sheets_tab', sheetName);
      act(el, () => api('POST', '/api/zalo-polls/push-sheets', { urlOrId, sheetName }),
        (r) => `Đã tạo phiếu ghi Google Sheets #${r.approvalId} — vào Phê duyệt để xem bảng & ghi lên file`);
    }
    if (a === 'zpoll-sheets-sched') {
      const urlOrId = $('#zp-sheets-url')?.value.trim() || '';
      const sheetName = $('#zp-sheets-tab')?.value.trim() || 'Tiến độ dự án';
      if (!urlOrId) { toast('Hãy dán link hoặc mã Google Sheets ở ô phía trên trước'); return; }
      localStorage.setItem('aihub_zp_sheets_url', urlOrId);
      localStorage.setItem('aihub_zp_sheets_tab', sheetName);
      const day = Number($('#zp-sh-day')?.value ?? 5);
      const timeHm = $('#zp-sh-time')?.value || '17:00';
      const autoWrite = Boolean($('#zp-sh-autowrite')?.checked);
      act(el, () => api('POST', '/api/schedules', {
        title: `Đẩy tiến độ Zalo → Google Sheets (${sheetName})`,
        target: 'zalo_sheets_weekly',
        frequency: 'weekly',
        days: [day],
        time_hm: timeHm,
        prompt: JSON.stringify({ urlOrId, sheetName, autoWrite }),
      }), 'Đã đặt lịch hàng tuần đồng bộ bình chọn & đẩy Google Sheets');
    }
    if (a === 'zpoll-sched-create') {
      const selected = Array.from($('#zp-poll-thread-menu')?.querySelectorAll('[data-zp-pick="zp-poll-thread"]') || [])
        .filter((row) => row.querySelector('input[type="checkbox"]')?.checked)
        .map((row) => ({ threadId: row.dataset.val, groupName: row.dataset.label }));
      const question = $('#zp-poll-q')?.value.trim() || '';
      const options = String($('#zp-poll-opts')?.value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (!selected.length) { toast('Hãy chọn ít nhất 1 nhóm Zalo ở form trên'); return; }
      if (!question || options.length < 2) { toast('Hãy nhập câu hỏi và ít nhất 2 phương án ở form trên'); return; }
      const day = Number($('#zp-sched-day')?.value ?? 1);
      const timeHm = $('#zp-sched-time')?.value || '08:00';
      const autoSend = Boolean($('#zp-sched-autosend')?.checked);
      const payload = {
        question,
        options,
        allowMultiChoices: Boolean($('#zp-poll-multi')?.checked),
        allowAddNewOption: Boolean($('#zp-poll-addopt')?.checked),
        isAnonymous: Boolean($('#zp-poll-anon')?.checked),
        note: $('#zp-poll-note')?.value.trim() || '',
        autoSend,
        items: selected,
      };
      act(el, () => api('POST', '/api/schedules', {
        title: `Bình chọn Zalo (${selected.length} nhóm)`,
        target: 'zalo_poll',
        frequency: 'weekly',
        days: [day],
        time_hm: timeHm,
        prompt: JSON.stringify(payload),
      }), 'Đã đặt lịch gửi bình chọn hàng tuần');
    }
    if (a === 'zpoll-sched-edit') { const box = $(`#zp-sched-edit-${id}`); if (box) box.hidden = !box.hidden; }
    if (a === 'zpoll-sched-cancel') { const box = $(`#zp-sched-edit-${id}`); if (box) box.hidden = true; }
    if (a === 'zpoll-sched-save') {
      const sc = (window.LAST_ZPOLL_DATA?.schedules || []).find((x) => x.id === id);
      let oldPl = {};
      try { oldPl = JSON.parse(sc?.prompt || '{}'); } catch {}
      const items = Array.from($(`#zp-sched-grp-${id}-menu`)?.querySelectorAll(`[data-zp-pick="zp-sched-grp-${id}"]`) || [])
        .filter((row) => row.querySelector('input[type="checkbox"]')?.checked)
        .map((row) => ({ threadId: row.dataset.val, groupName: row.dataset.label }));
      const question = $(`#zp-se-q-${id}`)?.value.trim() || '';
      const options = String($(`#zp-se-opts-${id}`)?.value || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      if (!items.length) { toast('Hãy chọn ít nhất 1 nhóm Zalo'); return; }
      if (!question || options.length < 2) { toast('Cần câu hỏi và ít nhất 2 phương án'); return; }
      const nextPayload = {
        ...oldPl,
        question,
        options,
        note: $(`#zp-se-note-${id}`)?.value.trim() || '',
        autoSend: Boolean($(`#zp-se-auto-${id}`)?.checked),
        items,
      };
      act(el, () => api('PATCH', `/api/schedules/${id}`, {
        title: `Bình chọn Zalo (${items.length} nhóm)`,
        days: [Number($(`#zp-se-day-${id}`)?.value ?? 1)],
        time_hm: $(`#zp-se-time-${id}`)?.value || '08:00',
        prompt: JSON.stringify(nextPayload),
      }), 'Đã cập nhật lịch bình chọn Zalo');
    }
    if (a === 'dsh-run-now') {
      const f = $('#dshform');
      if (!f) return;
      const fd = new FormData(f);
      const urlOrId = String(fd.get('urlOrId') || '').trim();
      if (urlOrId) localStorage.setItem('aihub_dsh_url', urlOrId);
      act(el, () => api('POST', '/api/daily-sheets/run', {
        urlOrId,
        mode: String(fd.get('mode') || 'tab_per_day'),
        sources: String(fd.get('sources') || 'zalo,chat').split(',').filter(Boolean),
        fileTitle: String(fd.get('fileTitle') || 'AI Hub - Nhật ký tin nhắn').trim(),
      }), (r) => (r.skipped ? r.message : `Đã ghi ${r.count} tin nhắn vào tab "${r.tabName}" trên Google Sheets`));
    }
    if (a === 'zpoll-sched-run') act(el, () => api('POST', `/api/schedules/${id}/run`, {}), 'Đã chạy lịch bình chọn');
    if (a === 'zpoll-sched-toggle') act(el, () => api('PATCH', `/api/schedules/${id}`, { enabled: el.dataset.enabled !== '1' }), 'Đã cập nhật trạng thái lịch');
    if (a === 'zpoll-sched-del') { if (confirm('Xóa lịch gửi bình chọn hàng tuần này?')) act(el, () => api('DELETE', `/api/schedules/${id}`), 'Đã xóa lịch'); }
    if (a === 'zowner') act(el, () => api('POST', '/api/connectors/zalo/owner', { chatId: id, owner: !!el.dataset.v }), 'Đã cập nhật');
    if (a === 'clink') act(el, async () => { const r = await api('POST', '/api/connectors/composio/link', { toolkit: id }); if (r.url) window.open(r.url, '_blank', 'noopener'); }, 'Đã mở trang đăng nhập Google của Composio — quay lại và tải lại trang sau khi xong', false);
    if (a === 'logout') { store.set('aihub_token', ''); location.reload(); }
    if (a === 'dept-add') {
      const name = prompt('Tên phòng ban mới (vd: Phòng Pháp chế):');
      if (name && name.trim()) {
        const description = prompt('Mô tả chức năng phòng ban:', '') || '';
        act(el, () => api('POST', '/api/company/departments', { name: name.trim(), description }), 'Đã thêm phòng ban mới');
      }
    }
    if (a === 'dept-del') { if (confirm('Xóa phòng ban này và toàn bộ nhân sự bên trong?')) act(el, () => api('DELETE', `/api/company/departments/${id}`), 'Đã xóa phòng ban'); }
    if (a === 'role-add') {
      const name = prompt('Tên nhân sự mới:');
      if (name && name.trim()) {
        const title = prompt('Chức danh:', name.trim()) || name.trim();
        const personality = prompt('Tính cách & nguyên tắc làm việc:', '') || '';
        act(el, () => api('POST', '/api/company/roles', { departmentId: el.dataset.dept, name: name.trim(), title, personality }), 'Đã thêm nhân sự mới');
      }
    }
    if (a === 'role-del') { if (confirm('Xóa nhân sự này?')) act(el, () => api('DELETE', `/api/company/roles/${id}`), 'Đã xóa nhân sự'); }
    if (a === 'role-assign') {
      const listTxt = AGENTS.map((ag) => `${ag.id}: ${ag.name}`).join('\n');
      const agentId = prompt(`Nhập mã AI phụ trách (để trống = Tự động theo Model Router):\n${listTxt}`, el.dataset.agent || '');
      if (agentId !== null) {
        const cur = await api('GET', '/api/company/departments').then((r) => r.departments.flatMap((d) => d.roles).find((x) => x.id === id));
        if (cur) act(el, () => api('POST', '/api/company/roles', { ...cur, agentId: agentId.trim() }), 'Đã cập nhật AI phụ trách');
      }
    }
    if (a === 'ceo-test') {
      const goal = prompt('Nhập yêu cầu để Mây CEO phân tích và phân công phòng ban:');
      if (goal && goal.trim()) {
        window.LAST_CEO_GOAL = goal.trim();
        const plan = await api('POST', '/api/ceo/analyze', { goal: goal.trim() });
        const box = $('#ceo-plan-box');
        if (box) {
          box.innerHTML = `<div class="card" style="box-shadow:none;background:var(--bg2)">
            <div class="row spread" style="gap:8px;flex-wrap:wrap">
              <b>👑 Mây CEO đánh giá (${esc(plan.complexity)}): ${esc(plan.strategy)}</b>
              <button type="button" class="small primary" data-act="ceo-exec">▶ Giao Mây CEO thực thi ngay</button>
            </div>
            <div class="small muted" style="margin:4px 0">Ước tính chi phí API: $${plan.totalEstimatedCostUsd.toFixed(3)}${plan.matchedSkills.length ? ` · Kỹ năng kích hoạt: ${plan.matchedSkills.map((s) => esc(s.name)).join(', ')}` : ''}</div>
            <ol class="small" style="margin:6px 0 0;padding-left:20px">${plan.tasks.map((t) => `<li><b>${esc(t.roleName)}</b> (${esc(t.roleTitle)}) → AI: <b>${esc(t.agentName)}</b> <span class="muted">[${esc(t.mode)}] · ${esc(t.routeReason)}</span></li>`).join('')}</ol>
          </div>`;
        }
      }
    }
    if (a === 'ceo-exec' && window.LAST_CEO_GOAL) {
      const box = $('#ceo-plan-box');
      if (box) box.innerHTML = '<div class="card" style="box-shadow:none">⏳ Mây CEO đang điều phối các phòng ban thực hiện (tuần tự / song song + lưu checkpoint)…</div>';
      try {
        const res = await api('POST', '/api/ceo/execute', { goal: window.LAST_CEO_GOAL });
        if (box) {
          box.innerHTML = `<div class="card" style="box-shadow:none;background:var(--bg2)">
            <div class="row spread"><b>👑 Kết quả Mây CEO (${esc(res.status === 'done' ? 'Hoàn thành' : 'Còn bước lỗi')})</b>${res.status !== 'done' ? `<button type="button" class="small primary" data-act="ceo-resume" data-id="${esc(res.id)}">▶ Chạy tiếp từ checkpoint</button>` : ''}</div>
            <div style="margin-top:6px;display:grid;gap:6px">${(res.checkpoints || []).map((c) => `<div class="small" style="padding:6px 8px;border:1px solid var(--line);border-radius:6px">
              <b>Bước ${c.step} · ${esc(c.roleName)}</b> · ${c.status === 'done' ? '<span class="pill ok">Đạt</span>' : '<span class="pill bad">Lỗi</span>'}${c.fallbackFrom ? ` · <span class="muted">Dự phòng từ ${esc(c.fallbackFrom)}</span>` : ''}
              <div style="white-space:pre-wrap;margin-top:4px">${esc(c.status === 'done' ? c.outputText : c.error)}</div>
            </div>`).join('')}</div>
          </div>`;
        }
      } catch (e) { toast(`Lỗi thực thi: ${e.message}`); }
    }
    if (a === 'ceo-resume') {
      act(el, async () => {
        const res = await api('POST', `/api/ceo/runs/${id}/resume`, {});
        toast(`Đã chạy tiếp xong (${res.status === 'done' ? 'Hoàn thành' : 'Còn bước lỗi'})`);
      });
    }
  };
  document.addEventListener('change', (e) => {
    if (e.target?.id === 'inbox-pick-all') {
      document.querySelectorAll('.inbox-pick').forEach((cb) => { cb.checked = e.target.checked; });
    }
  });
}

applyTheme();
if (TOKEN) boot(); else showLogin();
