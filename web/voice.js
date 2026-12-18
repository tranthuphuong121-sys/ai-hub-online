// Giọng nói tiếng Việt bằng Web Speech API của trình duyệt (không gửi âm thanh tới máy chủ AI Hub).
// - Đọc phát biểu theo HÀNG ĐỢI: một AI nói xong mới tới AI khác; tạm dừng / tiếp tục / bỏ qua / dừng; nghe lại.
// - Phụ đề: thanh dưới màn hình hiện người đang nói và câu đang đọc.
// - Nhân vật văn phòng chỉ "đang nói" khi trình duyệt THẬT SỰ đang phát câu của AI đó (sự kiện start/end của giọng đọc).
// - Micro: nhận dạng giọng nói tiếng Việt (vi-VN) để nhập vào ô chat.
(function (root) {
  const KEY = 'aihub_voice';
  const AUTHORS_KEY = 'aihub_voice_authors';
  const DEFAULTS = { auto: false, voiceURI: '', authorVoices: {}, rate: 1, volume: 1, pitch: 1 };
  const PRIORITY_AUTHORS = ['chatgpt', 'codex-2'];
  const MAX_CHUNK = 220; // Chrome hay cắt câu đọc quá dài → chia nhỏ theo câu

  // ---------------------------------------------------------- Xử lý văn bản (thuần, có kiểm thử)
  function cleanText(raw) {
    return String(raw ?? '')
      .replace(/\r\n/g, '\n')
      .replace(/```json[\s\S]*?```/gi, ' ')
      .replace(/```[\s\S]*?```/g, ' (đoạn mã, xem trên màn hình) ')
      .replace(/^\s*\|?\s*:?-{3,}.*$/gm, ' ') // dòng kẻ của bảng Markdown
      .replace(/\|/g, ', ')
      .replace(/https?:\/\/\S+/g, ' (đường dẫn) ')
      .replace(/`([^`]*)`/g, '$1')
      .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/^\s{0,3}#{1,6}\s*/gm, '')
      .replace(/^\s*[-*+•]\s+/gm, '')
      .replace(/[*_~>#]+/g, ' ')
      .replace(/\s*(→|=>)\s*/g, ', rồi ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\s*\n\s*/g, '\n')
      .replace(/(,\s*){2,}/g, ', ')
      .trim();
  }
  function splitChunks(text, max = MAX_CHUNK) {
    const out = [];
    for (const para of cleanText(text).split('\n')) {
      const sentences = para.match(/[^.!?;:…]+[.!?;:…]*\s*/g) || [];
      let cur = '';
      for (let s of sentences) {
        s = s.trim();
        if (!s) continue;
        while (s.length > max) { // câu quá dài: cắt ở dấu phẩy / khoảng trắng gần nhất
          let cut = s.lastIndexOf(',', max); if (cut < max / 2) cut = s.lastIndexOf(' ', max); if (cut < max / 2) cut = max;
          if (cur) { out.push(cur); cur = ''; }
          out.push(s.slice(0, cut + 1).trim()); s = s.slice(cut + 1).trim();
        }
        if ((cur + ' ' + s).trim().length > max) { if (cur) out.push(cur); cur = s; }
        else cur = (cur ? cur + ' ' : '') + s;
      }
      if (cur) out.push(cur);
    }
    return out.filter((c) => /[\p{L}\p{N}]/u.test(c));
  }

  // ---------------------------------------------------------- Trạng thái
  const synth = root.speechSynthesis || null;
  const Recognition = root.SpeechRecognition || root.webkitSpeechRecognition || null;
  let prefs = { ...DEFAULTS };
  try { prefs = { ...DEFAULTS, ...JSON.parse(root.localStorage?.getItem(KEY) || '{}') }; } catch { /* giữ mặc định */ }
  let authors = [];
  try {
    const stored = JSON.parse(root.localStorage?.getItem(AUTHORS_KEY) || '[]');
    if (Array.isArray(stored)) authors = [...new Set(stored.filter((id) => typeof id === 'string' && id))];
  } catch { /* cấp lại giọng nếu kho lưu cục bộ không đọc được */ }
  const queue = []; // { id, author, name, chunks, i }
  let current = null; // mục đang đọc
  let speakingText = '';
  let paused = false;
  let gen = 0; // tăng khi dừng/bỏ qua → bỏ các sự kiện end cũ
  const listeners = new Set();
  const state = () => ({ supported: !!synth, micSupported: !!Recognition, speaking: !!current, paused, current: current && { id: current.id, author: current.author, name: current.name, text: speakingText, part: current.i, parts: current.chunks.length }, queued: queue.length, prefs: { ...prefs } });
  function notify() {
    const s = state();
    for (const fn of listeners) { try { fn(s); } catch (e) { console.error(e); } }
    root.Office?.setSpeaking?.(current && !paused ? current.author : null);
  }

  function voices() { return synth ? synth.getVoices() : []; }
  function viVoices() { return voices().filter((v) => /^vi\b|^vi[-_]/i.test(v.lang)); }
  function setAuthors(ids) {
    const added = ids.filter((id) => id && !['system', 'user'].includes(id) && !authors.includes(id));
    if (!added.length) return;
    authors = [...new Set([...authors, ...added])];
    try { root.localStorage?.setItem(AUTHORS_KEY, JSON.stringify(authors)); } catch { /* dùng giọng trong phiên này */ }
  }

  function voiceProfile(author) {
    setAuthors([author]);
    const priority = PRIORITY_AUTHORS.indexOf(author);
    const slot = priority >= 0 ? priority : authors.includes(author)
      ? PRIORITY_AUTHORS.length + authors.filter((id) => !PRIORITY_AUTHORS.includes(id)).indexOf(author) : 0;
    const all = voices();
    const selected = all.find((v) => v.voiceURI === prefs.voiceURI);
    const choices = [...new Map([selected, ...viVoices().sort((a, b) => a.voiceURI.localeCompare(b.voiceURI))]
      .filter(Boolean).map((voice) => [voice.voiceURI, voice])).values()];
    const assigned = prefs.authorVoices?.[author];
    const voice = all.find((v) => assigned && v.voiceURI === assigned) || (choices.length ? choices[slot % choices.length] : null);
    // Hai tài khoản ChatGPT có nhịp đối lập ngay cả với bộ đọc bỏ qua cao độ.
    const pitches = [-.28, .36, 0, -.17, .2, -.38, .4, -.08, .09, -.32, .28];
    const rates = [.76, 1.25, 1, .89, 1.12, .82, 1.34, .96, 1.19, .93, 1.06];
    const pitch = Math.max(.5, Math.min(1.5, Number(prefs.pitch) || 1));
    return {
      voice,
      pitch: pitch + pitches[(slot + Math.floor(slot / rates.length)) % pitches.length]
        + .03 * (1 - 1 / (1 + Math.floor(slot / (pitches.length * rates.length)))),
      rate: (Number(prefs.rate) || 1) * rates[slot % rates.length],
    };
  }
  function setPrefs(p) {
    prefs = { ...prefs, ...p };
    try { root.localStorage?.setItem(KEY, JSON.stringify(prefs)); } catch { /* bỏ qua */ }
    notify();
  }
  function setAuthorVoice(author, voiceURI) {
    if (!author) return;
    const authorVoices = { ...prefs.authorVoices };
    if (voiceURI) authorVoices[author] = voiceURI;
    else delete authorVoices[author];
    setPrefs({ authorVoices });
  }

  function speakNext() {
    if (!synth || paused) return;
    if (current && current.i >= current.chunks.length) current = null;
    if (!current) { current = queue.shift() || null; if (!current) { speakingText = ''; notify(); return; } }
    const text = current.chunks[current.i];
    const u = new root.SpeechSynthesisUtterance(text);
    const { voice: v, rate, pitch } = voiceProfile(current.author);
    if (v) u.voice = v;
    u.lang = v?.lang || 'vi-VN';
    u.rate = rate; u.volume = Number(prefs.volume); u.pitch = pitch;
    const my = gen;
    const done = () => { if (my !== gen) return; current && current.i++; speakNext(); };
    u.onend = done;
    u.onerror = (e) => { if (my !== gen) return; if (e?.error && !['interrupted', 'canceled'].includes(e.error)) console.warn('Giọng đọc lỗi:', e.error); done(); };
    speakingText = text;
    synth.speak(u);
    notify();
  }

  // Thêm một phát biểu vào hàng đợi. item: { id, author, name, text }
  function enqueue(item) {
    if (!synth || !item?.text) return false;
    if ((current && current.id === item.id) || queue.some((q) => q.id === item.id)) return false;
    const chunks = splitChunks(item.text);
    if (!chunks.length) return false;
    queue.push({ id: item.id, author: item.author, name: item.name || item.author, chunks, i: 0 });
    if (!current && !paused) speakNext(); else notify();
    return true;
  }
  // Nghe lại ngay một phát biểu: ngắt câu đang đọc, giữ hàng đợi phía sau.
  function replay(item) {
    if (!synth) return false;
    gen++; synth.cancel(); current = null; paused = false;
    const i = queue.findIndex((q) => q.id === item.id); if (i >= 0) queue.splice(i, 1);
    const chunks = splitChunks(item.text);
    if (!chunks.length) { speakNext(); return false; }
    queue.unshift({ id: item.id, author: item.author, name: item.name || item.author, chunks, i: 0 });
    speakNext();
    return true;
  }
  function pause() { if (!synth || !current) return; paused = true; synth.pause(); notify(); }
  function resume() {
    if (!synth) return;
    paused = false;
    if (synth.paused) synth.resume();
    if (!synth.speaking) { gen++; speakNext(); } else notify();
  }
  function skip() { if (!synth) return; gen++; synth.cancel(); current = null; paused = false; speakNext(); }
  function stop() { if (!synth) return; gen++; queue.length = 0; current = null; paused = false; speakingText = ''; synth.cancel(); notify(); }
  function onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); }

  // ---------------------------------------------------------- Micro (nhận dạng giọng nói)
  let rec = null;
  let wantListen = false;
  function listen({ onText, onState } = {}) {
    if (!Recognition) throw new Error('Trình duyệt này không hỗ trợ nhập bằng giọng nói (dùng Chrome hoặc Edge, mở qua localhost hoặc https).');
    if (rec) { wantListen = false; rec.stop(); return null; }
    wantListen = true;
    let finalText = '';
    const boot = () => {
      rec = new Recognition();
      rec.lang = 'vi-VN'; rec.interimResults = true; rec.continuous = true;
      rec.onresult = (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const r = e.results[i];
          if (r.isFinal) finalText += r[0].transcript; else interim += r[0].transcript;
        }
        onText?.(finalText, interim);
      };
      rec.onerror = (e) => {
        if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
          wantListen = false;
          onState?.('error', 'Chưa cho phép dùng micro — bấm biểu tượng ổ khóa trên thanh địa chỉ để cho phép.');
          return;
        }
        if (e.error !== 'no-speech' && e.error !== 'aborted') onState?.('error', `Micro lỗi: ${e.error}`);
      };
      rec.onend = () => {
        if (wantListen) { try { boot(); return; } catch {} }
        rec = null;
        onState?.('stop');
      };
      rec.start();
    };
    boot();
    onState?.('start');
    return rec;
  }
  const listening = () => !!rec;

  // ---------------------------------------------------------- Thanh phụ đề
  function mountBar(doc = root.document) {
    if (!doc || doc.getElementById('voice-bar')) return;
    const bar = doc.createElement('div');
    bar.id = 'voice-bar'; bar.hidden = true; bar.setAttribute('role', 'status'); bar.setAttribute('aria-live', 'polite');
    bar.innerHTML = `<div class="vb-text" style="cursor:pointer" title="Bấm để nhảy tới chỗ AI đang nói"><b class="vb-who"></b> <span class="vb-line"></span><span class="vb-q small muted"></span></div>
      <div class="vb-btns"><button type="button" data-v="toggle">Tạm dừng</button><button type="button" data-v="skip">Bỏ qua</button><button type="button" data-v="stop">Dừng</button></div>`;
    doc.body.appendChild(bar);
    bar.addEventListener('click', (e) => {
      const b = e.target.closest('[data-v]');
      if (b) {
        if (b.dataset.v === 'toggle') (paused ? resume : pause)();
        else if (b.dataset.v === 'skip') skip();
        else stop();
        return;
      }
      if (e.target.closest('.vb-text') && current) {
        root.dispatchEvent(new CustomEvent('aihub:voice-locate', {
          detail: { id: current.id, author: current.author, text: current.text },
        }));
      }
    });
    onChange((s) => {
      bar.hidden = !s.current;
      if (!s.current) return;
      bar.querySelector('.vb-who').textContent = `${s.current.name}${s.paused ? ' (tạm dừng)' : ''}:`;
      bar.querySelector('.vb-line').textContent = s.current.text;
      bar.querySelector('.vb-q').textContent = s.queued ? ` · còn ${s.queued} lượt chờ` : '';
      bar.querySelector('[data-v="toggle"]').textContent = s.paused ? 'Tiếp tục' : 'Tạm dừng';
    });
  }

  if (synth && typeof synth.addEventListener === 'function') synth.addEventListener('voiceschanged', notify);
  root.Voice = { cleanText, splitChunks, enqueue, replay, pause, resume, skip, stop, onChange, state, voices, viVoices, setPrefs, setAuthors, setAuthorVoice, voiceProfile, get prefs() { return { ...prefs }; }, listen, listening, mountBar };
})(typeof window !== 'undefined' ? window : globalThis);
