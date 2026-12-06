import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { test } from 'node:test';

const source = fs.readFileSync(new URL('../web/voice.js', import.meta.url), 'utf8');

// Trình duyệt giả: speechSynthesis đọc tức thì khi gọi finish(), ghi lại câu đã nói.
function fakeBrowser({ voices = [{ name: 'Microsoft An', lang: 'vi-VN', voiceURI: 'an' }, { name: 'Zira', lang: 'en-US', voiceURI: 'zira' }] } = {}) {
  const spoken = [];
  const synth = {
    speaking: false, paused: false, current: null,
    getVoices: () => voices,
    speak(u) { this.speaking = true; this.current = u; spoken.push(u); },
    cancel() { const u = this.current; this.current = null; this.speaking = false; this.paused = false; u?.onerror?.({ error: 'interrupted' }); },
    pause() { this.paused = true; },
    resume() { this.paused = false; },
    finish() { const u = this.current; this.current = null; this.speaking = false; u?.onend?.(); },
    addEventListener() {},
  };
  const speakingLog = [];
  const store = new Map();
  const win = {
    speechSynthesis: synth,
    SpeechSynthesisUtterance: function (text) { this.text = text; },
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    Office: { setSpeaking: (id) => speakingLog.push(id) },
    console,
  };
  vm.runInNewContext(source, { window: win, console });
  return { V: win.Voice, synth, spoken, speakingLog, store };
}

test('làm sạch Markdown, mã, JSON và đường dẫn trước khi đọc', () => {
  const { V } = fakeBrowser();
  const t = V.cleanText('## Kết luận\n**Chọn A** → nhanh hơn. Xem https://x.vn/a\n```js\nconst a=1;\n```\n```json\n{"a":1}\n```\n| a | b |\n|---|---|\n| 1 | 2 |');
  assert.doesNotMatch(t, /[#*`]|https|const a|"a":1|---/);
  assert.match(t, /Kết luận/);
  assert.match(t, /Chọn A, rồi nhanh hơn/);
  assert.match(t, /đoạn mã/);
});

test('chia câu dài thành đoạn ngắn, không mất chữ', () => {
  const { V } = fakeBrowser();
  const long = Array.from({ length: 30 }, (_, i) => `Câu số ${i} nói về tiến độ dự án`).join(', ') + '.';
  const chunks = V.splitChunks(`Mở đầu ngắn. ${long} Kết thúc!`, 120);
  assert.ok(chunks.length > 3);
  assert.ok(chunks.every((c) => c.length <= 121), chunks.map((c) => c.length).join(','));
  assert.equal(chunks.join(' ').replace(/\s+/g, ''), `Mở đầu ngắn. ${long} Kết thúc!`.replace(/\s+/g, ''));
  assert.equal(V.splitChunks('```json\n{"a":1}\n```').length, 0, 'khối JSON kết luận không đọc');
});

test('hàng đợi: từng AI nói lần lượt, giọng tiếng Việt, nhân vật chỉ nói khi đang phát', () => {
  const { V, synth, spoken, speakingLog } = fakeBrowser();
  assert.equal(V.enqueue({ id: 1, author: 'claude', name: 'Claude', text: 'Tôi đề xuất A. Lý do là nhanh.' }), true);
  assert.equal(V.enqueue({ id: 2, author: 'chatgpt', name: 'ChatGPT', text: 'Tôi phản biện.' }), true);
  assert.equal(V.enqueue({ id: 1, author: 'claude', text: 'trùng' }), false, 'không xếp trùng phát biểu');
  assert.equal(spoken.length, 1, 'chỉ một câu đang phát');
  assert.equal(spoken[0].voice.voiceURI, 'an');
  assert.equal(spoken[0].lang, 'vi-VN');
  assert.equal(V.state().current.author, 'claude');
  assert.equal(speakingLog.at(-1), 'claude');
  synth.finish(); // Claude xong → ChatGPT
  assert.equal(V.state().current.author, 'chatgpt');
  assert.equal(speakingLog.at(-1), 'chatgpt');
  synth.finish();
  assert.equal(V.state().current, null);
  assert.equal(speakingLog.at(-1), null, 'hết hàng đợi: không nhân vật nào nói');
  assert.deepEqual(spoken.map((u) => u.text), ['Tôi đề xuất A. Lý do là nhanh.', 'Tôi phản biện.'].flatMap((x) => V.splitChunks(x)));
});

test('tạm dừng, tiếp tục, bỏ qua, dừng hẳn, nghe lại', () => {
  const { V, synth, spoken, speakingLog } = fakeBrowser();
  V.enqueue({ id: 1, author: 'a', text: 'Một.' });
  V.enqueue({ id: 2, author: 'b', text: 'Hai.' });
  V.enqueue({ id: 3, author: 'c', text: 'Ba.' });
  V.pause();
  assert.equal(V.state().paused, true);
  assert.equal(synth.paused, true);
  assert.equal(speakingLog.at(-1), null, 'tạm dừng: nhân vật ngừng nói');
  V.resume();
  assert.equal(synth.paused, false);
  assert.equal(speakingLog.at(-1), 'a');
  V.skip();
  assert.equal(V.state().current.author, 'b');
  V.replay({ id: 1, author: 'a', text: 'Một.' });
  assert.equal(V.state().current.author, 'a');
  assert.equal(V.state().queued, 1, 'nghe lại không xóa lượt chờ phía sau');
  V.stop();
  assert.equal(V.state().current, null);
  assert.equal(V.state().queued, 0);
  const n = spoken.length;
  synth.finish();
  assert.equal(spoken.length, n, 'sự kiện cũ sau khi dừng không phát tiếp');
});

test('lưu tốc độ/âm lượng; không có giọng tiếng Việt vẫn đọc bằng giọng mặc định', () => {
  const { V, spoken, store } = fakeBrowser({ voices: [{ name: 'Zira', lang: 'en-US', voiceURI: 'zira' }] });
  V.setPrefs({ rate: 1.3, volume: 0.5 });
  assert.equal(JSON.parse(store.get('aihub_voice')).rate, 1.3);
  assert.equal(V.viVoices().length, 0);
  V.enqueue({ id: 9, author: 'x', text: 'Xin chào.' });
  assert.equal(spoken[0].rate, 1.3);
  assert.equal(spoken[0].volume, 0.5);
  assert.equal(spoken[0].voice, undefined);
  assert.equal(spoken[0].lang, 'vi-VN');
});

test('trình duyệt không hỗ trợ: không lỗi, micro báo rõ', () => {
  const win = { localStorage: null, console };
  vm.runInNewContext(source, { window: win, console });
  assert.equal(win.Voice.state().supported, false);
  assert.equal(win.Voice.enqueue({ id: 1, text: 'a' }), false);
  assert.throws(() => win.Voice.listen({}), /không hỗ trợ nhập bằng giọng nói/);
});

test('mỗi hồ sơ AI giữ cao độ và tốc độ riêng khi chỉ có một giọng tiếng Việt', () => {
  const { V, spoken } = fakeBrowser();
  const ids = Array.from({ length: 14 }, (_, i) => `ai-${i}`);
  V.setAuthors(ids);
  const say = (author) => V.replay({ id: author, author, text: 'Xin chào.' });
  const profile = (item) => [item.voice.voiceURI, item.pitch, item.rate].join('/');
  ids.forEach(say);
  const first = spoken.map(profile);
  assert.equal(new Set(first).size, ids.length);
  V.setAuthors([...ids].reverse());
  say(ids[4]);
  assert.equal(profile(spoken.at(-1)), first[4]);
});

test('ưu tiên dùng hai chất giọng tiếng Việt khác nhau nếu có', () => {
  const { V, spoken } = fakeBrowser({ voices: [
    { name: 'An', lang: 'vi-VN', voiceURI: 'an' },
    { name: 'Linh', lang: 'vi-VN', voiceURI: 'linh' },
    { name: 'English', lang: 'en-US', voiceURI: 'en' },
  ] });
  V.setAuthors(['chatgpt', 'codex-2']);
  for (const author of ['chatgpt', 'codex-2']) V.replay({ id: author, author, text: 'Xin chào.' });
  assert.deepEqual(spoken.map((item) => item.voice.voiceURI), ['an', 'linh']);
  V.setAuthorVoice('codex-2', 'an');
  V.replay({ id: 'override', author: 'codex-2', text: 'Xin chào.' });
  assert.equal(spoken.at(-1).voice.voiceURI, 'an');
});

test('hai tài khoản ChatGPT có tốc độ chênh rõ khi trình đọc dùng chung một giọng', () => {
  const { V } = fakeBrowser();
  V.setAuthors(['claude', 'gemini', 'codex-2', 'chatgpt']);
  const first = V.voiceProfile('chatgpt');
  const second = V.voiceProfile('codex-2');
  assert.equal(first.voice.voiceURI, second.voice.voiceURI);
  assert.ok(second.rate - first.rate > 0.4);
});
