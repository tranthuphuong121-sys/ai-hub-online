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
  settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  more: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
  pin: '<path d="M9 3h6l-1 6 3 3H7l3-3z"/><path d="M12 12v9"/>',
};
const icon = (k) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[k] || ''}</svg>`;
const NAV_MAIN = [['office', 'Văn phòng'], ['chat', 'Chat'], ['projects', 'Dự án'], ['inbox', 'Phê duyệt']];
const NAV_EXTRA = [['council', 'Hội đồng AI'], ['kanban', 'Kanban'], ['agents', 'Đội AI'], ['code', 'Mã nguồn'], ['reports', 'Báo cáo'], ['audit', 'Nhật ký'], ['connectors', 'Kết nối'], ['settings', 'Cài đặt']];
const BRAND = `<svg viewBox="0 0 32 32" aria-hidden="true"><path d="M5 14 16 5l11 9v13H5z" fill="#fff4df" stroke="#5a3d26" stroke-width="2" stroke-linejoin="round"/><rect x="13" y="18" width="6" height="9" rx="1" fill="#c0643c"/><circle cx="24" cy="9" r="4" fill="#7fb06c"/></svg>`;

function buildNav() {
  const link = ([k, t]) => `<a href="#/${k === 'chat' ? 'chat/general' : k}" data-nav="${k}">${icon(k)}<span>${t}</span>${k === 'inbox' ? '<i id="badge" hidden></i>' : ''}</a>`;
  $('#nav').innerHTML = `<div class="brand">${BRAND}<span>AI Hub</span></div>${NAV_MAIN.map(link).join('')}
    <a href="#" class="more" data-more>${icon('more')}<span>Khác</span></a><div class="sep"></div>
    <div class="extras">${NAV_EXTRA.map(link).join('')}</div><div class="live" id="live">Đang kết nối…</div>`;
  $('#nav').onclick = (e) => {
    if (e.target.closest('[data-more]')) { e.preventDefault(); $('#nav').classList.toggle('open'); return; }
    if (e.target.closest('a')) $('#nav').classList.remove('open');
  };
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

async function api(method, path, body) {
  const r = await fetch(path, { method, headers: { 'content-type': 'application/json', authorization: `Bearer ${TOKEN}` }, body: body ? JSON.stringify(body) : undefined });
  const data = await r.json().catch(() => ({}));
  if (r.status === 401) { showLogin(); throw new Error('Cần mã truy cập'); }
  if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`);
  return data;
}
async function act(btn, fn, okMsg, rerender = true) {
  if (btn) btn.disabled = true;
  try { const out = await fn(); if (okMsg) toast(typeof okMsg === 'function' ? okMsg(out) : okMsg); if (rerender) await render(); return out; } catch (e) { toast(`Lỗi: ${e.message}`); } finally { if (btn) btn.disabled = false; }
}

function showLogin() {
  $('#nav').hidden = true;
  $('#main').innerHTML = `<div class="card login leafy"><h1>AI Hub</h1><p class="sub">Nhập mã truy cập (in ra khi khởi động máy chủ, lưu tại <span class="mono">data/access-token.txt</span>).</p>
    <form id="lf"><input id="tk" type="password" autocomplete="current-password" placeholder="Mã truy cập"><div class="row" style="margin-top:12px"><button class="primary">Vào văn phòng</button></div></form></div>`;
  $('#lf').onsubmit = async (e) => { e.preventDefault(); TOKEN = $('#tk').value.trim(); store.set('aihub_token', TOKEN); $('#nav').hidden = false; await boot(); };
}

// ---------- thời gian thực ----------
let es = null;
function connectEvents() {
  if (es) es.close();
  es = new EventSource(`/api/events?token=${encodeURIComponent(TOKEN)}`);
  es.onopen = () => { const l = $('#live'); if (l) { l.classList.add('on'); l.textContent = 'Đang kết nối thời gian thực'; } };
  es.onerror = () => { const l = $('#live'); if (l) { l.classList.remove('on'); l.textContent = 'Mất kết nối — đang thử lại'; } };
  es.onmessage = (m) => {
    let ev = {}; try { ev = JSON.parse(m.data); } catch {}
    const v = VIEWS[route[0]];
    if (v?.live) { clearTimeout(liveTimer); liveTimer = setTimeout(() => v.live(ev), 350); refreshBadge(); return; }
    if (ev.type === 'audit') return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => { if (!document.querySelector('dialog[open]') && !isTyping()) render(); }, 700);
  };
}
const isTyping = () => ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName);

async function refreshBadge() {
  try {
    const [ap, ho] = await Promise.all([api('GET', '/api/approvals'), api('GET', '/api/handoffs')]);
    const b = $('#badge'); const n = ap.length + ho.length; if (b) { b.hidden = !n; b.textContent = n; }
    return [ap, ho];
  } catch { return [[], []]; }
}

async function boot() {
  try { META = await api('GET', '/api/meta'); } catch { return; }
  buildNav();
  connectEvents();
  window.onhashchange = render;
  if (!location.hash || location.hash === '#/') location.hash = '#/office';
  render();
}

async function render() {
  route = location.hash.slice(2).split('/').map(decodeURIComponent);
  $('#nav').classList.remove('open');
  const navKey = route[0] === 'project' ? 'projects' : route[0];
  document.querySelectorAll('#nav a[data-nav]').forEach((a) => a.classList.toggle('on', a.dataset.nav === navKey));
  const v = VIEWS[route[0]] || VIEWS.office;
  try {
    AGENTS = await api('GET', '/api/agents');
    const [ap, ho] = await refreshBadge();
    const scroll = window.scrollY;
    $('#main').innerHTML = await v.html({ ap, ho });
    window.scrollTo(0, scroll);
    v.after?.();
    bindCommon();
  } catch (e) { if (!/mã truy cập/.test(e.message)) $('#main').innerHTML = `<div class="card">Lỗi: ${esc(e.message)}</div>`; }
}

// =====================================================================================
// VĂN PHÒNG
// =====================================================================================
const OFF = { snap: null, sel: null, poll: 0, prefs: store.get('aihub_office', { effects: !matchMedia('(prefers-reduced-motion: reduce)').matches, weather: 'sun' }), sound: 'off' };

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
  <div class="office-top"><div><h1>Văn phòng AI</h1><p class="sub" id="ophase" style="margin:0">Đang tải…</p></div>
    <div class="office-tools">
      <label class="small" style="margin:0">Thời tiết <select id="o-weather">${[['sun', 'Nắng'], ['cloud', 'Mây'], ['rain', 'Mưa']].map(([k, t]) => `<option value="${k}" ${OFF.prefs.weather === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="small" style="margin:0">Ánh sáng <select id="o-light">${[['auto', 'Theo giờ'], ['day', 'Luôn sáng']].map(([k, t]) => `<option value="${k}" ${(OFF.prefs.light || 'auto') === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="small" style="margin:0">Âm thanh <select id="o-sound">${[['off', 'Tắt'], ['rain', 'Mưa'], ['nature', 'Thiên nhiên'], ['office', 'Văn phòng']].map(([k, t]) => `<option value="${k}" ${OFF.sound === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="small" style="margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" id="o-effects" style="width:auto" ${OFF.prefs.effects ? 'checked' : ''}> Hiệu ứng</label>
    </div></div>
  <div class="office-layout"><div class="scene" id="scene"></div>
    <div class="side">
      <div class="card detail" id="odetail"></div>
      <div class="card"><h2>Đội AI</h2><div id="roster"></div></div>
      <div class="card"><h2>Trao đổi thật gần đây</h2><div class="feed" id="feed"></div></div>
    </div></div>`;

function officeAfter() {
  Office.mount($('#scene'), {
    onAgent: (id) => { OFF.sel = { type: 'agent', id }; drawSide(); },
    onRoom: (id) => { OFF.sel = { type: 'room', id }; drawSide(); },
    onMessage: (m) => { OFF.sel = { type: 'msg', m }; drawSide(); },
  });
  Office.setPrefs(OFF.prefs);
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
}

function drawSide() {
  const s = OFF.snap; if (!s || !$('#roster')) return;
  const order = { working: 0, waiting_user: 1, idle: 2, resting: 3, offline: 4 };
  $('#roster').innerHTML = [...s.agents].sort((a, b) => order[a.state] - order[b.state]).map((a) => `<div class="roster-item" data-agent="${esc(a.id)}">
    ${av(a.id, 34)}<div style="min-width:0"><div class="nm"><span class="dot ${a.state}"></span> ${esc(a.name)}</div><div class="lb">${esc(a.label)}</div>
    ${a.project ? `<div class="lb">Dự án: <a href="#/project/${a.project.id}">${esc(a.project.title)}</a></div>` : ''}</div></div>`).join('');
  $('#feed').innerHTML = s.messages.length ? s.messages.map((m, i) => `<div class="f" data-msg="${i}"><b>${esc(agentName(m.from))}</b>${m.to ? ` → ${esc(agentName(m.to === 'general' ? 'all' : m.to))}` : ''} <span class="muted">${fmtShort(m.at)}${m.task ? ` · ${esc(m.task)}` : ''}</span><div>${esc(String(m.content).slice(0, 160))}${String(m.content).length > 160 ? '…' : ''}</div></div>`).join('')
    : '<div class="muted small">Chưa có trao đổi nào trong 10 phút qua.</div>';
  $('#roster').onclick = (e) => { const r = e.target.closest('[data-agent]'); if (r && !e.target.closest('a')) { OFF.sel = { type: 'agent', id: r.dataset.agent }; drawSide(); } };
  $('#feed').onclick = (e) => { const r = e.target.closest('[data-msg]'); if (r) { OFF.sel = { type: 'msg', m: s.messages[r.dataset.msg] }; drawSide(); } };
  $('#odetail').innerHTML = detailHtml();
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
    return `<h2>${av(a.id, 40)} ${esc(a.name)}</h2><div class="row">${pill(a.state)}${pill(a.status)}</div>${full ? accountLine(full) : ''}
      <p class="small" style="margin:8px 0">${esc(a.label)}${a.since ? ` · từ ${fmtShort(a.since)}` : ''}</p>
      ${a.task ? `<div class="small">Nhiệm vụ: <b>${esc(a.task.key)}</b> ${esc(a.task.title)}</div>` : ''}${a.project ? `<div class="small">Dự án: <a href="#/project/${a.project.id}">${esc(a.project.title)}</a></div>` : ''}
      ${m ? `<div class="kpis" style="grid-template-columns:repeat(3,1fr);margin-top:10px"><div class="kpi"><span>Hoàn thành</span><b>${pct(m.completionRate)}</b></div><div class="kpi"><span>Đạt lần đầu</span><b>${pct(m.firstPassRate)}</b></div><div class="kpi"><span>Lượt gọi</span><b>${m.runs}</b></div></div>` : ''}
      ${tasks.length ? `<h3 style="margin-top:10px">Việc được giao</h3>${tasks.map((t) => `<div class="small">${esc(t.key)} ${esc(t.title)} ${pill(t.status)} <span class="muted">(${t.executor_id === a.id ? 'thực hiện' : 'kiểm tra'})</span></div>`).join('')}` : ''}
      <div class="row" style="margin-top:12px">${a.usable ? `<a class="btn" href="#/chat/agent:${esc(a.id)}">Chat riêng</a>` : ''}<a class="btn" href="#/agents">Hồ sơ năng lực</a><button class="ghost" data-act="unsel">Đóng</button></div>`;
  }
  // phòng
  const room = sel.id, name = s.rooms[room] || room;
  const here = s.agents.filter((a) => a.room === room);
  let extra = '';
  if (room === 'testing') extra = `<h3 style="margin-top:10px">Kiểm thử gần nhất</h3>${s.quality.tests.map((t) => `<div class="small">${t.passed ? pill('done', 'ĐẠT') : pill('blocked', 'KHÔNG ĐẠT')} <span class="mono">${esc(t.command)}</span> · ${esc(t.task_key || t.project || '')}</div>`).join('') || '<div class="small muted">Chưa có.</div>'}
    <h3 style="margin-top:10px">Kiểm tra độc lập</h3>${s.quality.reviews.map((r) => `<div class="small">${who(r.reviewer_id)} ${pill(r.verdict === 'accept' ? 'approved' : 'rejected')} ${esc(r.task_key || '')} — ${esc(String(r.summary).slice(0, 120))}</div>`).join('') || '<div class="small muted">Chưa có.</div>'}`;
  else if (room === 'library') extra = `<h3 style="margin-top:10px">Bài học & quyết định đã ghi nhớ</h3>${s.lessons.map((l) => `<div class="small"><b>${esc(l.title)}</b> — ${esc(String(l.content).slice(0, 140))}</div>`).join('') || '<div class="small muted">Chưa có bài học nào.</div>'}`;
  else if (room === 'director') extra = `<h3 style="margin-top:10px">Dự án đang mở</h3>${s.projects.map((p) => `<div class="small row spread"><span>${esc(p.title)} · trưởng nhóm ${esc(agentName(p.leader_id))}</span>${pill(p.status)}</div>`).join('') || '<div class="small muted">Không có.</div>'}`;
  else if (room === 'meeting') extra = `<h3 style="margin-top:10px">Phản biện / phân xử gần đây</h3>${s.messages.filter((m) => ['critique', 'ruling', 'council', 'plan_review'].includes(m.type)).map((m) => `<div class="small"><b>${esc(agentName(m.from))}</b>: ${esc(String(m.content).slice(0, 140))}</div>`).join('') || '<div class="small muted">Không có cuộc họp nào trong 10 phút qua.</div>'}<a class="small" href="#/council">Mở Hội đồng AI →</a>`;
  else if (room === 'lounge') extra = '<div class="small muted" style="margin-top:8px">Phòng nghỉ: AI rảnh hoặc đang tạm nghỉ do hết hạn mức.</div>';
  else extra = `<h3 style="margin-top:10px">Việc đang làm ở đây</h3>${here.filter((a) => a.task).map((a) => `<div class="small">${who(a.id)} ${esc(a.task.key)} ${esc(a.task.title)}</div>`).join('') || '<div class="small muted">Không có ai đang làm việc ở phòng này.</div>'}`;
  return `<h2>${esc(name)}</h2><div class="small muted">${here.length ? `${here.length} AI đang ở đây` : 'Phòng trống'}</div>
    ${here.map((a) => `<div class="small" style="margin-top:6px">${who(a.id)} — ${esc(a.label)}</div>`).join('')}${extra}
    <div class="row" style="margin-top:12px"><button class="ghost" data-act="unsel">Đóng</button></div>`;
}

// =====================================================================================
// CHAT + HỘI ĐỒNG
// =====================================================================================
function chatLogHtml(msgs, channel) {
  if (!msgs.length) return `<div class="empty">${channel === 'council' ? 'Đặt một câu hỏi quan trọng — mỗi AI trả lời độc lập kèm căn cứ, rồi chủ tọa tổng hợp theo bằng chứng.' : 'Chưa có tin nhắn.'}</div>`;
  const out = msgs.map((m) => {
    if (m.author === 'user') return `<div class="bubble me">${m.meta?.via === 'zalo' ? '<div class="by">Bạn (qua Zalo)</div>' : ''}${esc(m.content)}<div class="small muted" style="text-align:right">${fmtShort(m.created_at)}</div></div>`;
    if (m.author === 'system') return `<div class="bubble sys">${esc(m.content)}</div>`;
    const verdict = m.meta?.phase === 'verdict';
    return `<div class="bubble ${verdict ? 'verdict' : ''}"><div class="by">${av(m.author, 22)} ${esc(agentName(m.author))}${verdict ? ' · Kết luận của chủ tọa' : m.meta?.via === 'handoff' ? ' · bán tự động' : ''} <span style="margin-left:auto">${fmtShort(m.created_at)}</span></div>${esc(m.content)}</div>`;
  });
  const last = msgs[msgs.length - 1];
  if (last.author === 'user' && Date.now() - last.created_at < 10 * 60000) out.push('<div class="bubble sys">Đang chờ AI trả lời <span class="typing-dots"><span></span><span></span><span></span></span></div>');
  return out.join('');
}

async function chatHtml(channel) {
  const msgs = await api('GET', `/api/chat/${encodeURIComponent(channel)}`);
  const isCouncil = channel === 'council';
  const agentId = channel.startsWith('agent:') ? channel.slice(6) : null;
  const a = agentId && AGENTS.find((x) => x.id === agentId);
  const chans = [['general', 'Chat chung', true], ...AGENTS.filter((x) => x.enabled && x.kind !== 'api').map((x) => [`agent:${x.id}`, x.name, x.usable])];
  const title = isCouncil ? 'Hội đồng AI' : agentId ? `Chat riêng với ${a?.name || agentId}` : 'Chat chung của đội';
  const hint = isCouncil ? 'Mỗi AI đã kết nối trả lời độc lập; quyết định dựa trên bằng chứng, không theo số đông.'
    : agentId ? (a?.usable ? `${esc(a.providerLabel)} · trả lời bằng lời gọi thật` : `${esc(a?.name || agentId)} chưa kết nối — sẽ không có câu trả lời.`)
      : 'Gõ @id (vd @claude, @chatgpt) để gọi đích danh; không thì bộ điều phối chọn AI phù hợp nhất.';
  return `<h1>${isCouncil ? 'Hội đồng AI' : 'Chat'}</h1><p class="sub">${isCouncil ? 'Dùng cho quyết định quan trọng: kiến trúc, lựa chọn công nghệ, tranh chấp.' : 'Trò chuyện thật với đội AI. Mọi câu trả lời đều đến từ AI đã kết nối.'}</p>
  <div class="chatwrap" ${isCouncil ? 'style="grid-template-columns:1fr"' : ''}>
    ${isCouncil ? '' : `<div class="card chanlist">${chans.map(([c, n, on]) => `<a href="#/chat/${encodeURIComponent(c)}" class="${c === channel ? 'on' : ''}">${c === 'general' ? icon('chat') : av(c.slice(6), 26)}<span>${esc(n)}</span><span class="st ${on ? 'on' : ''}"></span></a>`).join('')}
      <a href="#/council">${icon('council')}<span>Hội đồng AI</span></a></div>`}
    <div class="card chatbox"><header><b>${esc(title)}</b><div class="small muted">${hint}</div></header>
      <div class="chatlog" id="chatlog" data-channel="${esc(channel)}">${chatLogHtml(msgs, channel)}</div>
      <form class="chatform" id="chatf"><textarea id="chatin" placeholder="${isCouncil ? 'Câu hỏi cho hội đồng…' : 'Nhập tin nhắn… (Enter để gửi, Shift+Enter xuống dòng)'}"></textarea><button class="primary">Gửi</button></form></div></div>`;
}
function chatAfter() {
  const log = $('#chatlog'); log.scrollTop = log.scrollHeight;
  const send = () => {
    const text = $('#chatin').value.trim(); if (!text) return;
    $('#chatin').value = '';
    act(null, () => api('POST', '/api/chat', { channel: log.dataset.channel, text }), null, false).then(() => chatLive({ type: 'chat', channel: log.dataset.channel }));
  };
  $('#chatf').onsubmit = (e) => { e.preventDefault(); send(); };
  $('#chatin').onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } };
}
async function chatLive(ev) {
  const log = $('#chatlog'); if (!log) return;
  if (ev.type && ev.type !== 'chat' && ev.type !== 'handoff') return;
  const ch = log.dataset.channel;
  if (ev.channel && ev.channel !== ch) return;
  const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 80;
  log.innerHTML = chatLogHtml(await api('GET', `/api/chat/${encodeURIComponent(ch)}`), ch);
  if (atBottom) log.scrollTop = log.scrollHeight;
}

// =====================================================================================
// DỰ ÁN
// =====================================================================================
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
      <div class="row" style="margin-top:12px"><button class="primary">Giao cho đội AI</button><span class="small muted">Cấp 3 chạy tự động trong môi trường thử nghiệm (git worktree cục bộ); hành động rủi ro luôn cần phê duyệt.</span></div>
    </form></div>
  <div class="grid" style="margin-top:14px">${ps.map((p) => {
    const total = Object.values(p.counts).reduce((a, b) => a + b, 0); const done = p.counts.done || 0;
    return `<a class="card" href="#/project/${p.id}" style="color:inherit"><div class="row spread"><b>${esc(p.title)}</b>${pill(p.status)}</div>
      <div class="who" style="margin:6px 0">Trưởng nhóm: ${who(p.leader_id)} · Giám sát: ${who(p.supervisor_id)}</div>
      <div class="progress"><div style="width:${total ? (done / total) * 100 : 0}%"></div></div>
      <div class="row spread small muted" style="margin-top:6px"><span>${done}/${total} nhiệm vụ · cấp ${p.level} · ${p.usage.runs} lượt AI</span>${p.pendingApprovals ? `<span class="pill warn">${p.pendingApprovals} chờ duyệt</span>` : ''}</div></a>`;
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
      ${!['completed', 'cancelled'].includes(p.status) ? `<button class="danger" data-act="proj" data-a="cancel">Hủy dự án</button>` : ''}</div></div>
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
    <div class="card"><h2>Đang làm</h2>${working.map((t) => `<div style="margin-bottom:8px"><b>${esc(t.key)}</b> ${esc(t.title)} ${pill(t.status)}<div class="who">${t.status === 'reviewing' ? `Kiểm tra: ${who(t.reviewer_id)}` : `Thực hiện: ${who(t.executor_id)}`}${t.round ? ` · vòng sửa ${t.round}` : ''}</div></div>`).join('') || '<div class="muted">Không có AI nào đang làm.</div>'}</div>
    <div class="card"><h2>Mục tiêu</h2><div style="white-space:pre-wrap">${esc(p.goal)}</div>
      ${a.summary ? `<h3 style="margin-top:12px">Phân tích</h3><div class="small">${esc(a.summary)}</div><div class="small muted">Loại: ${esc(a.projectType || '')} · Độ phức tạp: ${esc(a.complexity || '')}</div>` : ''}
      <div class="small muted" style="margin-top:8px">Cấp ${p.level} · Lệnh kiểm thử: <span class="mono">${esc(p.test_command || '(không)')}</span><br>Thư mục: <span class="mono">${esc(p.workspace)}</span></div></div>
  </div>
  ${p.report ? `<div class="card"><h2>${p.status === 'completed' ? 'Báo cáo bàn giao' : 'Ghi chú'}</h2><pre>${esc(p.report)}</pre></div>` : ''}`;
}

const COLS = [['Chờ', ['queued', 'waiting_approval']], ['Đang thực hiện', ['running', 'fixing', 'waiting_manual']], ['Kiểm thử & kiểm tra', ['testing', 'reviewing']], ['Hoàn thành', ['done']], ['Bị chặn / hủy', ['blocked', 'cancelled']]];
const taskCard = (t, withProject) => `<div class="task" data-act="task" data-id="${t.id}" data-pid="${t.project_id}">
  ${withProject ? `<div class="proj">${esc(t.project_title)}</div>` : ''}<div class="row spread"><span class="mono">${esc(t.key)}</span>${pill(t.status)}</div><div class="t">${esc(t.title)}</div>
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
  return `<div class="row spread"><h2>${esc(t.key)} · ${esc(t.title)}</h2>${pill(t.status)}</div>
    <div style="white-space:pre-wrap">${esc(t.goal)}</div>
    <div class="small muted" style="margin-top:6px">Đầu vào: ${esc(t.inputs || '—')}<br>Đầu ra: ${esc(t.outputs || '—')}<br>Phụ thuộc: ${esc(deps || '—')} · Ưu tiên: ${t.priority} · Kỹ năng: ${esc(Object.entries(t.skills).map(([k, v]) => `${META.skills[k] || k} ${v}`).join(', '))}<br>Branch: <span class="mono">${esc(t.branch)}</span> · Kiểm thử: <span class="mono">${esc(t.test_command || '(theo dự án)')}</span></div>
    <h3 style="margin-top:10px">Tiêu chí nghiệm thu</h3><ol>${t.acceptance.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>
    ${t.result?.summary ? `<h3>Kết quả</h3><div class="small" style="white-space:pre-wrap">${esc(t.result.summary)}</div>` : ''}
    ${t.note ? `<h3>Ghi chú</h3><div class="small">${esc(t.note)}</div>` : ''}
    <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px">
      <div><label>AI thực hiện</label><select id="rx">${opts(t.pinned_executor ? t.executor_id : '', t.reviewer_id)}</select></div>
      <div><label>AI kiểm tra</label><select id="rr">${opts(t.pinned_reviewer ? t.reviewer_id : '', t.executor_id)}</select></div></div>
    <div class="row" style="margin-top:14px"><button data-act="reassign" data-id="${t.id}">Lưu phân công</button>
      ${['blocked', 'cancelled'].includes(t.status) ? `<button class="primary" data-act="retry" data-id="${t.id}">Chạy lại</button>` : ''}
      ${t.status !== 'done' && t.status !== 'cancelled' ? `<button class="danger" data-act="canceltask" data-id="${t.id}">Hủy nhiệm vụ</button>` : ''}
      <a class="btn" href="#/project/${t.project_id}/tasks">Mở dự án</a><button data-act="close">Đóng</button></div>
    ${active ? '<p class="small muted">Đổi phân công áp dụng cho lượt kế tiếp (lượt đang chạy không bị ngắt).</p>' : ''}`;
}

function projChat(d) {
  return `<div class="card"><p class="small muted">Nội dung trao đổi thật giữa các AI qua bộ điều phối (giao việc, báo cáo, yêu cầu sửa, phản biện, phân xử). Không hiển thị suy nghĩ nội bộ.</p>
  <div class="msgs">${d.messages.map((m) => `<div class="msg t-${esc(m.type)}"><div class="h">${who(m.from_agent)}${m.to_agent ? ` → ${esc(agentName(m.to_agent))}` : ''} · <span class="pill">${esc(m.type)}</span>${m.task_id ? ` · ${esc(d.tasks.find((t) => t.id === m.task_id)?.key || '')}` : ''} · ${fmtTime(m.created_at)}</div><div class="b">${esc(m.content)}</div></div>`).join('') || '<div class="empty">Chưa có trao đổi.</div>'}</div></div>`;
}
function projBugs(d) {
  return `<div class="card tablewrap"><table><tr><th>#</th><th>Mức độ</th><th>Lỗi</th><th>Nhiệm vụ</th><th>Phát hiện</th><th>Gây ra</th><th>Trạng thái</th></tr>
  ${d.bugs.map((b) => `<tr><td>${b.id}</td><td><span class="pill ${b.severity === 'critical' ? 'bad' : 'warn'}">${esc(b.severity)}</span></td><td><b>${esc(b.title)}</b><div class="small muted" style="white-space:pre-wrap">${esc(b.description).slice(0, 600)}</div></td>
    <td class="mono">${esc(d.tasks.find((t) => t.id === b.task_id)?.key || 'cuối')}</td><td>${esc(agentName(b.found_by))}</td><td>${esc(agentName(b.caused_by))}</td><td>${pill(b.status)}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Chưa phát hiện lỗi.</td></tr>'}</table></div>`;
}
function projReviews(d) {
  return `<div class="grid" style="grid-template-columns:1fr">
  <div class="card"><h2>Kết quả phản biện / kiểm tra độc lập</h2>${d.reviews.map((r) => `<div class="msg ${r.verdict === 'accept' ? 't-accept' : 't-fix_request'}"><div class="h">${who(r.reviewer_id)} · ${esc(d.tasks.find((t) => t.id === r.task_id)?.key || 'Dự án')} · vòng ${r.round} · ${pill(r.verdict === 'accept' ? 'approved' : 'rejected')} · ${fmtTime(r.created_at)}</div>
    <div class="b">${esc(r.summary)}</div>${r.issues.map((i) => `<div class="small">• [${esc(i.severity)}] <b>${esc(i.title)}</b>: ${esc(i.description)}</div>`).join('')}</div>`).join('') || '<div class="muted">Chưa có.</div>'}</div>
  <div class="card"><h2>Kết quả kiểm thử tự động</h2>${d.tests.map((t) => `<details><summary>${t.passed ? pill('done', 'ĐẠT') : pill('blocked', 'KHÔNG ĐẠT')} <span class="mono">${esc(t.command)}</span> · ${esc(d.tasks.find((x) => x.id === t.task_id)?.key || 'toàn dự án')} · exit ${t.exit_code} · ${fmtTime(t.created_at)}</summary><pre>${esc(t.output)}</pre></details>`).join('') || '<div class="muted">Chưa chạy kiểm thử (dự án chưa có lệnh kiểm thử).</div>'}</div>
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

function approvalItem(a) {
  return `<div class="card" style="box-shadow:none"><div class="row spread"><b>${esc(a.title)}</b><span class="pill warn">${esc(a.kind === 'connector' ? 'gửi ra ngoài' : a.kind)}</span></div>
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
  ${ap.map(approvalItem).join('')}${ho.map(handoffItem).join('')}${ap.length + ho.length ? '' : '<div class="card empty">Không có việc nào chờ bạn.</div>'}`;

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
async function viewReports() {
  const ps = await api('GET', '/api/projects');
  const tot = ps.reduce((s, p) => ({ runs: s.runs + p.usage.runs, cost: s.cost + p.usage.costUsd, tests: s.tests + p.tests.n, passed: s.passed + p.tests.passed, bugs: s.bugs + p.openBugs }), { runs: 0, cost: 0, tests: 0, passed: 0, bugs: 0 });
  return `<h1>Báo cáo tiến độ</h1><p class="sub">Số liệu thật từ nhật ký chạy: tiến độ, kiểm thử, lỗi, chi phí và hiệu suất từng AI.</p>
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
  if (!a.config?.profile) return `<button data-act="add-account" data-id="${a.id}" title="Thêm một tài khoản ${esc(a.name)} khác để chạy song song và dự phòng khi hết hạn mức">+ Thêm tài khoản</button>`;
  const l = a.login || {};
  if (l.status === 'running') return `<div class="card" style="margin-top:8px;padding:10px;width:100%"><b class="small">Đang chờ bạn đăng nhập…</b>
    <ol class="small" style="margin:6px 0 6px 18px;padding:0"><li>Trình duyệt sẽ tự mở trang đăng nhập. Nếu nó tự vào <b>tài khoản cũ</b>: chép đường link dưới đây, mở <b>cửa sổ ẩn danh</b> (Ctrl+Shift+N) rồi dán vào.</li><li>Đăng nhập bằng <b>tài khoản khác</b> và bấm cho phép (Authorize/Continue).</li><li>Xong thì quay lại đây — Hub tự kiểm tra kết nối.</li></ol>
    ${l.url ? `<div class="row" style="flex-wrap:nowrap"><input class="mono" readonly value="${esc(l.url)}" style="flex:1"><button data-act="copy-login" data-url="${esc(l.url)}">Chép link</button></div>` : '<div class="small muted">Đang lấy đường link…</div>'}
    <div class="row" style="margin-top:6px;flex-wrap:nowrap"><input data-code="${a.id}" placeholder="Nếu trang web hiện mã, dán mã vào đây" style="flex:1"><button data-act="login-code" data-id="${a.id}">Gửi mã</button></div>
    <div class="row" style="margin-top:6px"><button data-act="cancel-login" data-id="${a.id}">Hủy</button></div></div>`;
  const msg = l.status === 'failed' ? '<span class="small" style="color:var(--warn)">Lần đăng nhập trước không thành công.</span>' : l.status === 'done' ? '<span class="small">Đã đăng nhập xong.</span>' : '';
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
function viewAgents() {
  if (AGENTS.some((a) => a.login?.status === 'running')) setTimeout(watchLogins, 0);
  const skills = Object.entries(META.skills);
  const color = (s) => `background:hsla(${Math.round((s / 100) * 130)},55%,48%,${0.12 + Math.abs(s - 50) / 130})`;
  return `<h1>Đội AI</h1><p class="sub">Hồ sơ năng lực theo từng mô hình/công cụ. Điểm khởi đầu trung tính (50) và chỉ thay đổi theo kết quả thực tế: nghiệm thu, kiểm thử, phản biện.</p>
  <div class="grid">${AGENTS.map((a) => { const m = a.metrics; return `<div class="card"><div class="row spread"><div class="row" style="flex-wrap:nowrap">${av(a.id, 44)}<div><b>${esc(a.name)}</b><div class="small muted">${esc(a.providerLabel)}${a.model ? ` · <span class="mono">${esc(a.model)}</span>` : ''}</div></div></div>${pill(a.status)}</div>
    ${accountLine(a)}
    <div class="small" style="margin:6px 0;min-height:36px">${esc(a.status_reason || '')}${a.cooldown_until > Date.now() ? `<br><span class="pill warn">Tạm nghỉ đến ${fmtTime(a.cooldown_until)}</span>` : ''}</div>
    <div class="kpis" style="grid-template-columns:repeat(3,1fr)"><div class="kpi"><span>Hoàn thành</span><b>${pct(m.completionRate)}</b></div><div class="kpi"><span>Đạt lần đầu</span><b>${pct(m.firstPassRate)}</b></div><div class="kpi"><span>Kiểm thử đạt</span><b>${pct(m.testPassRate)}</b></div>
      <div class="kpi"><span>Lỗi gây ra</span><b>${m.bugsCaused}</b></div><div class="kpi"><span>Lỗi phát hiện</span><b>${m.bugsFound}</b></div><div class="kpi"><span>Chi phí</span><b>$${m.costUsd.toFixed(2)}</b></div></div>
    <div class="small muted" style="margin-top:6px">${m.tasks} nhiệm vụ · ${m.runs} lượt gọi (${m.failedRuns} lỗi)${m.avgMinutes ? ` · TB ${m.avgMinutes.toFixed(1)} phút` : ''}</div>
    <div class="row" style="margin-top:10px"><label style="margin:0;display:flex;gap:6px;align-items:center;color:var(--text)"><input type="checkbox" style="width:auto" data-act="enable" data-id="${a.id}" ${a.enabled ? 'checked' : ''}> Tham gia</label>
      ${a.kind !== 'manual' ? `<button data-act="test" data-id="${a.id}">Kiểm tra kết nối</button>` : ''}<button data-act="model" data-id="${a.id}">Model</button>
      ${a.usable && a.kind !== 'api' ? `<a class="btn" href="#/chat/agent:${esc(a.id)}">Chat</a>` : ''}
      ${a.cooldown_until > Date.now() ? `<button data-act="uncool" data-id="${a.id}">Bỏ tạm nghỉ</button>` : ''}${accountTools(a)}</div></div>`; }).join('')}</div>
  <div class="card tablewrap" style="margin-top:14px"><h2>Điểm năng lực theo lĩnh vực</h2><p class="small muted">Bấm vào ô để chỉnh tay (được ghi nhật ký). Số nhỏ = số mẫu thực tế.</p>
    <table class="heat"><tr><th>Năng lực</th>${AGENTS.map((a) => `<th>${esc(a.name)}</th>`).join('')}</tr>
    ${skills.map(([k, label]) => `<tr><td>${esc(label)}</td>${AGENTS.map((a) => { const c = a.scores[k] || { score: 50, samples: 0 }; return `<td class="s" style="${color(c.score)}" data-act="score" data-id="${a.id}" data-skill="${k}">${Math.round(c.score)}<sub class="muted"> ${c.samples}</sub></td>`; }).join('')}</tr>`).join('')}</table></div>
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
// KẾT NỐI: Zalo Bot, Composio (Gmail, Google Drive)
// =====================================================================================
const LEVEL_TEXT = {
  off: 'Tắt', read: 'Chỉ đọc / nhận', approve: 'Gửi cần phê duyệt', auto_owner: 'Tự gửi cho chủ, người khác cần duyệt',
};
async function viewConnectors() {
  const s = await api('GET', '/api/connectors');
  const z = s.zalo, c = s.composio;
  const zchat = route[1] || '';
  const zmsgs = zchat ? await api('GET', `/api/chat/${encodeURIComponent(`zalo:${zchat}`)}`) : [];
  const log = await api('GET', '/api/chat/connectors');
  const lv = (name, cur, levels) => `<select name="level">${levels.map((l) => `<option value="${l}" ${cur === l ? 'selected' : ''}>${LEVEL_TEXT[l]}</option>`).join('')}</select>`;
  const accs = c.accounts || [];
  const accOf = (tk) => accs.find((a) => a.toolkit === tk);
  return `<h1>Kết nối</h1><p class="sub">Chỉ dùng kênh chính thức. Mọi hành động gửi ra ngoài đều đi qua <a href="#/inbox">Phê duyệt</a> (trừ tin Zalo gửi cho chính bạn khi bạn cho phép). Khóa bí mật chỉ lưu trên máy chủ.</p>
  <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(360px,1fr))">
  <div class="card leafy"><div class="row spread"><h2 style="margin:0">Zalo Bot</h2>${z.bot ? pill('connected') : z.configured ? pill('error', z.lastError ? 'Lỗi' : 'Đang kiểm tra') : pill('unknown', 'Chưa cấu hình')}</div>
    <p class="small muted">Nền tảng bot chính thức của Zalo — chỉ cần Bot Token, không cần đăng ký ứng dụng hay OA. Tạo bot: mở Zalo → tìm OA <b>Zalo Bot Manager</b> → <b>Tạo bot</b>; token được gửi qua tin nhắn Zalo cho bạn.</p>
    ${z.bot ? `<div class="small">Bot: <b>${esc(z.bot.account_name || z.bot.id)}</b> · ${z.polling ? 'đang nhận tin (long polling)' : 'không nhận tin'}${z.lastPollAt ? ` · lần cuối ${fmtShort(z.lastPollAt)}` : ''}</div>` : ''}
    ${z.lastError ? `<div class="small" style="color:var(--bad)">Lỗi: ${esc(z.lastError)}</div>` : ''}
    <form id="zform"><label>Bot Token ${z.configured ? '<span class="pill ok">đã lưu</span>' : ''}</label><input name="secret" type="password" autocomplete="off" placeholder="${z.configured ? 'Đã lưu — nhập để thay, để trống giữ nguyên' : '123456789:abc...'}">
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

  <div class="card leafy"><div class="row spread"><h2 style="margin:0">Composio — Gmail & Google Drive</h2>${c.configured ? (c.error ? pill('error') : pill('connected')) : pill('unknown', 'Chưa cấu hình')}</div>
    <p class="small muted">Composio quản lý đăng nhập OAuth chính thức của Google. Tạo API key và Auth Config (Gmail, Google Drive) trong Composio Dashboard, rồi bấm Kết nối để đăng nhập Google trong trình duyệt.</p>
    ${c.error ? `<div class="small" style="color:var(--bad)">Lỗi: ${esc(c.error)}</div>` : ''}
    <form id="cform"><label>Composio API key ${c.configured ? '<span class="pill ok">đã lưu</span>' : ''}</label><input name="secret" type="password" autocomplete="off" placeholder="${c.configured ? 'Đã lưu — nhập để thay' : 'ak_...'}">
      <div class="grid" style="grid-template-columns:1fr 1fr;gap:10px"><div><label>User ID trong Composio</label><input name="userId" value="${esc(c.userId)}"></div><div><label>Mức quyền</label>${lv('composio', c.level, ['off', 'read', 'approve'])}</div>
      <div><label>Auth Config ID — Gmail</label><input name="ac_gmail" value="${esc(c.authConfigs?.gmail || '')}" placeholder="ac_..."></div><div><label>Auth Config ID — Drive</label><input name="ac_googledrive" value="${esc(c.authConfigs?.googledrive || '')}" placeholder="ac_..."></div></div>
      <div class="row" style="margin-top:10px"><button class="primary">Lưu</button>${c.configured ? '<button type="button" data-act="cdel">Xóa key</button>' : ''}</div></form>
    <h3 style="margin-top:12px">Tài khoản đã kết nối</h3>
    <div class="row">${['gmail', 'googledrive'].map((tk) => { const a = accOf(tk); return `<span class="pill ${a?.status === 'ACTIVE' ? 'ok' : ''}">${tk === 'gmail' ? 'Gmail' : 'Google Drive'}: ${esc(a?.status || 'chưa kết nối')}</span>${c.configured ? `<button data-act="clink" data-id="${tk}">${a ? 'Kết nối lại' : 'Kết nối'}</button>` : ''}`; }).join('')}</div>
    ${accOf('gmail')?.status === 'ACTIVE' ? `<h3 style="margin-top:14px">Gmail</h3>
      <form id="gfetch" class="row" style="flex-wrap:nowrap"><input name="q" placeholder="Truy vấn Gmail, vd is:unread newer_than:2d"><button>Xem email</button></form><div id="gout"></div>
      <details style="margin-top:8px"><summary><b>Soạn email</b> (luôn cần phê duyệt trước khi gửi)</summary><form id="gsend"><label>Tới</label><input name="to" type="email" required><label>Tiêu đề</label><input name="subject"><label>Nội dung</label><textarea name="body"></textarea><div class="row" style="margin-top:8px"><button class="primary">Tạo yêu cầu gửi</button></div></form></details>` : ''}
    ${accOf('googledrive')?.status === 'ACTIVE' ? `<h3 style="margin-top:14px">Google Drive</h3>
      <form id="dfind" class="row" style="flex-wrap:nowrap"><input name="q" placeholder="Tên tệp, vd: báo cáo"><button>Tìm tệp</button></form><div id="dout"></div>` : ''}
  </div></div>
  <div class="card"><h2>Nhật ký kết nối</h2>${log.length ? log.slice(-30).reverse().map((m) => `<div class="small">${fmtTime(m.created_at)} — ${esc(m.content)}</div>`).join('') : '<div class="muted small">Chưa có hành động nào.</div>'}</div>`;
}
function connectorsAfter() {
  const sub = (id, fn) => { const f = $(id); if (f) f.onsubmit = (e) => { e.preventDefault(); fn(new FormData(f), e.submitter); }; };
  sub('#zform', (f, b) => {
    const body = { config: { level: f.get('level'), notifyApprovals: !!f.get('notifyApprovals'), notifyProjects: !!f.get('notifyProjects') } };
    if (f.get('secret')) body.secret = f.get('secret');
    act(b, () => api('PUT', '/api/connectors/zalo', body), 'Đã lưu cấu hình Zalo');
  });
  sub('#cform', (f, b) => {
    const body = { config: { level: f.get('level'), userId: f.get('userId').trim() || 'aihub-user', authConfigs: { gmail: f.get('ac_gmail').trim(), googledrive: f.get('ac_googledrive').trim() } } };
    if (f.get('secret')) body.secret = f.get('secret');
    act(b, () => api('PUT', '/api/connectors/composio', body), 'Đã lưu cấu hình Composio');
  });
  sub('#zsend', (f, b) => act(b, () => api('POST', '/api/connectors/zalo/send', { chatId: route[1], text: f.get('text') }),
    (r) => (r.sent ? 'Đã gửi' : `Đã tạo yêu cầu phê duyệt #${r.approvalId}`)));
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

// ---------- Cài đặt ----------
async function viewSettings() {
  const { settings: s, secrets } = await api('GET', '/api/settings');
  const f = (k, label, v) => `<div><label>${label}</label><input name="${k}" type="number" value="${esc(v)}"></div>`;
  const theme = store.get('aihub_theme', 'auto');
  return `<h1>Cài đặt</h1><p class="sub">Giới hạn tự động hóa, ngân sách mặc định, giao diện và API key (tùy chọn).</p>
  <div class="card"><h2>Giao diện</h2><div class="row"><label style="margin:0">Chủ đề</label><select id="theme" style="width:auto">${[['auto', 'Theo hệ thống'], ['light', 'Sáng'], ['dark', 'Tối']].map(([k, t]) => `<option value="${k}" ${theme === k ? 'selected' : ''}>${t}</option>`).join('')}</select>
    <span class="small muted">Thời tiết, hiệu ứng và âm thanh văn phòng chỉnh ngay trên trang Văn phòng (âm thanh mặc định tắt).</span></div></div>
  <form id="setf"><div class="card"><h2>Điều phối</h2><div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px">
    <div><label>Cấp tự động hóa mặc định</label><select name="defaultLevel">${[3, 2, 1].map((l) => `<option ${s.defaultLevel == l ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
    ${f('maxParallel', 'Số nhiệm vụ song song tối đa', s.maxParallel)}${f('maxFixRounds', 'Số vòng sửa lỗi tối đa', s.maxFixRounds)}${f('maxFinalRounds', 'Số vòng nghiệm thu cuối tối đa', s.maxFinalRounds)}
    ${f('agentTimeoutMin', 'Thời gian tối đa mỗi lượt AI (phút)', s.agentTimeoutMin)}${f('testTimeoutMin', 'Thời gian tối đa kiểm thử (phút)', s.testTimeoutMin)}${f('cooldownMin', 'Tạm nghỉ khi hết hạn mức (phút)', s.cooldownMin)}
    ${f('b_runs', 'Ngân sách mặc định: lượt gọi AI', s.defaultBudget.maxAgentRuns)}${f('b_min', 'Ngân sách mặc định: phút', s.defaultBudget.maxMinutes)}${f('b_api', 'Ngân sách mặc định: USD API', s.defaultBudget.maxApiCostUsd)}</div></div>
  <div class="card"><h2>API key (tùy chọn)</h2><p class="small muted">Lưu trong <span class="mono">data/secrets.json</span> trên máy chủ, không gửi lại giao diện. Để trống = giữ nguyên. CLI luôn chạy bằng tài khoản đăng nhập và không dùng các key này.</p>
    ${['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY'].map((k) => `<label>${k} ${secrets[k] ? `<span class="pill ok">${esc(secrets[k])}</span>` : ''}</label><div class="row" style="flex-wrap:nowrap"><input name="${k}" type="password" autocomplete="off" placeholder="${secrets[k] ? 'Đã lưu — nhập để thay' : 'Chưa có'}">${secrets[k] ? `<button type="button" data-act="delkey" data-k="${k}">Xóa</button>` : ''}</div>`).join('')}</div>
  <div class="row" style="margin-top:14px"><button class="primary">Lưu cài đặt</button><button type="button" data-act="logout">Đăng xuất</button></div></form>`;
}
function applyTheme() { const t = store.get('aihub_theme', 'auto'); if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t; }

// =====================================================================================
// Bảng định tuyến
// =====================================================================================
const VIEWS = {
  office: { html: officeHtml, after: officeAfter, live: () => officeLive() },
  chat: { html: () => chatHtml(route[1] || 'general'), after: chatAfter, live: chatLive },
  council: { html: () => chatHtml('council'), after: chatAfter, live: chatLive },
  projects: { html: viewProjects },
  project: { html: viewProject },
  inbox: { html: viewInbox },
  kanban: { html: viewKanban },
  agents: { html: viewAgents },
  code: { html: viewCode },
  reports: { html: viewReports },
  audit: { html: viewAudit },
  connectors: { html: viewConnectors, after: connectorsAfter },
  settings: { html: viewSettings },
};

// ---------- sự kiện chung ----------
function bindCommon() {
  const main = $('#main');
  $('#newp')?.addEventListener('submit', (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    act(e.submitter, async () => {
      const p = await api('POST', '/api/projects', { goal: f.get('goal'), title: f.get('title'), level: Number(f.get('level')), testCommand: f.get('testCommand'), budget: { maxApiCostUsd: Number(f.get('api')) || 0, maxAgentRuns: Number(f.get('runs')) || 80 } });
      location.hash = `#/project/${p.id}`;
    }, 'Đã giao việc — đội AI đang phân tích mục tiêu', false);
  });
  $('#adda')?.addEventListener('submit', (e) => {
    e.preventDefault(); const f = new FormData(e.target);
    const config = {}; if (f.get('priceIn')) config.priceIn = Number(f.get('priceIn')); if (f.get('priceOut')) config.priceOut = Number(f.get('priceOut'));
    act(e.submitter, () => api('POST', '/api/agents', { name: f.get('name'), provider: f.get('provider'), model: f.get('model'), config }), 'Đã thêm AI');
  });
  $('#setf')?.addEventListener('submit', (e) => {
    e.preventDefault(); const f = new FormData(e.target); const n = (k) => Number(f.get(k));
    const secrets = {}; for (const k of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'GEMINI_API_KEY']) if (f.get(k)) secrets[k] = f.get(k);
    act(e.submitter, () => api('PUT', '/api/settings', { secrets, settings: { defaultLevel: n('defaultLevel'), maxParallel: n('maxParallel'), maxFixRounds: n('maxFixRounds'), maxFinalRounds: n('maxFinalRounds'), agentTimeoutMin: n('agentTimeoutMin'), testTimeoutMin: n('testTimeoutMin'), cooldownMin: n('cooldownMin'), defaultBudget: { maxAgentRuns: n('b_runs'), maxMinutes: n('b_min'), maxApiCostUsd: n('b_api') } } }), 'Đã lưu');
  });
  $('#theme')?.addEventListener('change', (e) => { store.set('aihub_theme', e.target.value); applyTheme(); });
  $('#kproj')?.addEventListener('change', (e) => { location.hash = `#/kanban${e.target.value ? `/${e.target.value}` : ''}`; });
  $('#cproj')?.addEventListener('change', (e) => { location.hash = `#/code/${e.target.value}`; });
  if ($('#plog')) api('GET', `/api/audit?project=${route[1]}`).then((rows) => { $('#plog').outerHTML = auditTable(rows); });

  main.onclick = async (e) => {
    const el = e.target.closest('[data-act]'); if (!el) return;
    const { act: a, id } = el.dataset;
    if (['file', 'copy'].includes(a) || el.tagName === 'A') e.preventDefault();
    const pid = el.dataset.pid || route[1];
    if (a === 'unsel') { OFF.sel = null; drawSide(); }
    if (a === 'proj') { if (el.dataset.a === 'cancel' && !confirm('Hủy toàn bộ dự án? Các nhiệm vụ đang chạy sẽ dừng ở lượt kế tiếp.')) return; act(el, () => api('POST', `/api/projects/${pid}/${el.dataset.a}`)); }
    if (a === 'replan') act(el, () => api('POST', `/api/projects/${pid}/replan`), 'Đang lập lại kế hoạch');
    if (a === 'task') { const d = await api('GET', `/api/projects/${pid}`); const dlg = $('#taskdlg'); dlg.innerHTML = taskDialog(d.tasks.find((t) => t.id === id), d); dlg.showModal(); dlg.onclick = main.onclick; }
    if (a === 'close') el.closest('dialog').close();
    if (a === 'reassign') act(el, () => api('POST', `/api/tasks/${id}/reassign`, { executorId: $('#rx').value || null, reviewerId: $('#rr').value || null }).then(() => el.closest('dialog').close()), 'Đã đổi phân công');
    if (a === 'retry') act(el, () => api('POST', `/api/tasks/${id}/retry`).then(() => el.closest('dialog').close()), 'Đã xếp hàng chạy lại');
    if (a === 'canceltask') { if (!confirm('Hủy nhiệm vụ này?')) return; act(el, () => api('POST', `/api/tasks/${id}/cancel`).then(() => el.closest('dialog').close())); }
    if (a === 'approve' || a === 'reject') act(el, () => api('POST', `/api/approvals/${id}`, { decision: a, note: $(`[data-note="${id}"]`)?.value || '' }), a === 'approve' ? 'Đã phê duyệt' : 'Đã từ chối');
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
    if (a === 'zowner') act(el, () => api('POST', '/api/connectors/zalo/owner', { chatId: id, owner: !!el.dataset.v }), 'Đã cập nhật');
    if (a === 'clink') act(el, async () => { const r = await api('POST', '/api/connectors/composio/link', { toolkit: id }); if (r.url) window.open(r.url, '_blank', 'noopener'); }, 'Đã mở trang đăng nhập Google của Composio — quay lại và tải lại trang sau khi xong', false);
    if (a === 'logout') { store.set('aihub_token', ''); location.reload(); }
  };
}

applyTheme();
if (TOKEN) boot(); else showLogin();
