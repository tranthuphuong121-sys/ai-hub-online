// Quản lý AI cục bộ miễn phí Ollama (Qwen / Llama) ngay trong AI Hub.
import { execFile, spawn } from 'node:child_process';
import { emit, audit } from './db.js';

const BASE = 'http://127.0.0.1:11434';
const pullState = { running: false, model: '', log: '', error: null };

function hasBinary(cmd) {
  return new Promise((resolve) => {
    execFile(process.platform === 'win32' ? 'where' : 'which', [cmd], { windowsHide: true, timeout: 4000 }, (err) => resolve(!err));
  });
}

export async function ollamaStatus() {
  const installed = await hasBinary('ollama');
  let running = false;
  let models = [];
  let error = null;
  try {
    const r = await fetch(`${BASE}/api/tags`, { signal: AbortSignal.timeout(2500) });
    if (r.ok) {
      running = true;
      const j = await r.json().catch(() => ({}));
      models = (j.models || []).map((m) => ({ name: m.name, sizeGb: m.size ? Math.round((m.size / 1e9) * 10) / 10 : null }));
    }
  } catch (e) {
    if (installed) error = 'Đã cài Ollama nhưng dịch vụ chưa chạy (mở ứng dụng Ollama trên Windows).';
  }
  return { installed, running, models, error, pulling: { ...pullState } };
}

export function pullModel(modelName) {
  const m = String(modelName || '').trim();
  if (!/^[a-zA-Z0-9._:/-]{2,64}$/.test(m)) throw new Error('Tên model Ollama không hợp lệ (vd: qwen2.5, llama3.2)');
  if (pullState.running) return { ...pullState };
  Object.assign(pullState, { running: true, model: m, log: `Đang tải ${m}…`, error: null });
  const child = spawn('ollama', ['pull', m], { windowsHide: true });
  const onData = (d) => {
    const s = d.toString('utf8').replace(/\x1b\[[0-9;]*[a-zA-Z]/g, '').trim();
    if (s) pullState.log = s.slice(-200);
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (e) => {
    Object.assign(pullState, { running: false, error: e.message });
    emit('connector', { name: 'ollama' });
  });
  child.on('close', (code) => {
    Object.assign(pullState, { running: false, error: code === 0 ? null : (pullState.log || `Mã lỗi ${code}`), log: code === 0 ? `Đã tải xong ${m}` : pullState.log });
    audit(null, null, 'user', 'ollama.pull', { model: m, ok: code === 0 });
    emit('connector', { name: 'ollama' });
  });
  return { ...pullState };
}
