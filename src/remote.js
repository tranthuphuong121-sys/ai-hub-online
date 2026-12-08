// Truy cập AI Hub từ xa an toàn trên điện thoại qua Cloudflare Quick Tunnel (HTTPS) hoặc Tailscale.
import { execFile, spawn } from 'node:child_process';
import { PORT } from './config.js';
import { audit, emit } from './db.js';

const cf = { running: false, url: '', error: null, child: null, startedAt: 0 };

function execOut(cmd, args, timeout = 4000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout, encoding: 'utf8' }, (err, stdout) => {
      resolve(err ? '' : String(stdout || '').trim());
    });
  });
}

export async function remoteStatus() {
  const [hasCf, tsOut] = await Promise.all([
    execOut(process.platform === 'win32' ? 'where' : 'which', ['cloudflared']).then(Boolean),
    execOut('tailscale', ['ip', '-4']),
  ]);
  const tailscaleIp = /^\d+\.\d+\.\d+\.\d+$/.test(tsOut.split('\n')[0]?.trim() || '') ? tsOut.split('\n')[0].trim() : '';
  return {
    cloudflare: { installed: hasCf, running: cf.running, url: cf.url, error: cf.error, startedAt: cf.startedAt },
    tailscale: { connected: Boolean(tailscaleIp), ip: tailscaleIp, url: tailscaleIp ? `http://${tailscaleIp}:${PORT}` : '' },
  };
}

export async function startCloudflareTunnel() {
  if (cf.running && cf.child) return remoteStatus();
  cf.error = null;
  cf.url = '';
  cf.running = true;
  cf.startedAt = Date.now();
  const child = spawn('cloudflared', ['tunnel', '--url', `http://127.0.0.1:${PORT}`], { windowsHide: true });
  cf.child = child;
  const onData = (d) => {
    const s = d.toString('utf8');
    const m = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/i.exec(s);
    if (m && !cf.url) {
      cf.url = m[0];
      audit(null, null, 'user', 'remote.cloudflare.start', { url: cf.url });
      emit('connector', { name: 'remote' });
    }
  };
  child.stdout.on('data', onData);
  child.stderr.on('data', onData);
  child.on('error', (e) => {
    cf.running = false;
    cf.child = null;
    cf.error = /ENOENT/i.test(e.message)
      ? 'Chưa cài cloudflared trên máy Windows (cài nhanh: winget install Cloudflare.cloudflared).'
      : e.message;
    emit('connector', { name: 'remote' });
  });
  child.on('close', () => {
    cf.running = false;
    cf.child = null;
    emit('connector', { name: 'remote' });
  });
  // Chờ tối đa 4 giây để lấy ngay URL nếu cloudflared khởi tạo nhanh.
  for (let i = 0; i < 16 && cf.running && !cf.url; i++) await new Promise((r) => setTimeout(r, 250));
  return remoteStatus();
}

export function stopCloudflareTunnel() {
  if (cf.child) {
    try { cf.child.kill(); } catch {}
    cf.child = null;
  }
  cf.running = false;
  cf.url = '';
  cf.error = null;
  audit(null, null, 'user', 'remote.cloudflare.stop', {});
  emit('connector', { name: 'remote' });
  return remoteStatus();
}
