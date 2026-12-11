// Thông báo đẩy Windows ở góc dưới bên phải màn hình — hoạt động cả khi đã đóng trình duyệt AI Hub.
import { spawn } from 'node:child_process';
import { get, run, events, audit } from './db.js';

const CFG_KEY = 'desktop_notify_config';
const RECENT = new Map(); // key -> timestamp
let lastSentAt = 0;

export function getDesktopNotifyConfig() {
  const row = get('SELECT value FROM settings WHERE key = ?', CFG_KEY);
  let saved = {};
  try { saved = row ? JSON.parse(row.value) : {}; } catch {}
  return {
    supported: process.platform === 'win32',
    enabled: saved.enabled !== false,
  };
}

export function setDesktopNotifyConfig({ enabled } = {}) {
  const next = { enabled: Boolean(enabled) };
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', CFG_KEY, JSON.stringify(next));
  audit(null, null, 'user', 'system.desktop_notify', next);
  return getDesktopNotifyConfig();
}

export function sendDesktopNotification(title, body = '', { force = false } = {}) {
  if (process.platform !== 'win32') return { ok: false, reason: 'not_windows' };
  const cfg = getDesktopNotifyConfig();
  if (!cfg.enabled && !force) return { ok: false, reason: 'disabled' };
  const cleanTitle = String(title || 'AI Hub Online').replace(/[\r\n]+/g, ' ').trim().slice(0, 80);
  const cleanBody = String(body || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 240) || 'Bạn có thông báo mới từ AI Hub.';
  const nowMs = Date.now();
  const dedupKey = `${cleanTitle}|${cleanBody}`;
  if (!force) {
    if (nowMs - lastSentAt < 1500) return { ok: false, reason: 'throttled' };
    if (nowMs - (RECENT.get(dedupKey) || 0) < 15000) return { ok: false, reason: 'duplicate' };
  }
  lastSentAt = nowMs;
  RECENT.set(dedupKey, nowMs);
  if (RECENT.size > 40) {
    for (const [k, t] of RECENT) { if (nowMs - t > 60000) RECENT.delete(k); }
  }

  const ps = [
    'Add-Type -AssemblyName System.Windows.Forms',
    'Add-Type -AssemblyName System.Drawing',
    '$n = New-Object System.Windows.Forms.NotifyIcon',
    '$n.Icon = [System.Drawing.SystemIcons]::Information',
    '$n.BalloonTipIcon = [System.Windows.Forms.ToolTipIcon]::Info',
    '$n.BalloonTipTitle = $env:AIHUB_NOTIF_TITLE',
    '$n.BalloonTipText = $env:AIHUB_NOTIF_BODY',
    '$n.Visible = $true',
    '$n.ShowBalloonTip(8000)',
    'Start-Sleep -Milliseconds 8500',
    '$n.Dispose()',
  ].join('; ');

  try {
    const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', ps], {
      env: { ...process.env, AIHUB_NOTIF_TITLE: cleanTitle, AIHUB_NOTIF_BODY: cleanBody },
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });
    child.unref();
    return { ok: true, title: cleanTitle, body: cleanBody };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

let started = false;
export function startDesktopNotifier() {
  if (started || process.platform !== 'win32') return;
  started = true;
  events.on('event', (ev) => {
    try {
      if (!getDesktopNotifyConfig().enabled) return;
      if (ev.type === 'notification' && ev.title) {
        sendDesktopNotification(ev.title, ev.body || '');
        return;
      }
      if (ev.type === 'approval' && !ev.decided) {
        const ap = ev.id
          ? get("SELECT id, title FROM approvals WHERE id = ? AND status = 'pending'", ev.id)
          : get("SELECT id, title FROM approvals WHERE status = 'pending' ORDER BY id DESC LIMIT 1");
        if (ap) sendDesktopNotification('AI Hub — Có mục chờ phê duyệt', `#${ap.id}: ${ap.title}`);
        return;
      }
      if (ev.type === 'chat' && ev.id && ev.author && ev.author !== 'user' && ev.author !== 'system') {
        const ch = String(ev.channel || '');
        if (ch.startsWith('thread:sched_') || ch.startsWith('thread:wh_')) {
          const row = get('SELECT content FROM chats WHERE id = ?', ev.id);
          const th = get('SELECT title FROM chat_threads WHERE id = ?', ch.slice(7));
          const preview = String(row?.content || '').replace(/[#*`>\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
          if (preview) sendDesktopNotification(th?.title || 'AI Hub — Báo cáo mới', preview);
        }
      }
    } catch {}
  });
}
