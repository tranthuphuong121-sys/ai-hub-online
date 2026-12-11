// Thông báo đẩy Windows ở góc dưới bên phải màn hình — hoạt động cả khi đã đóng trình duyệt AI Hub.
// Dùng WinForms Toast không cướp focus (Application.Run + Timer tự đóng) nên luôn hiển thị rõ ràng,
// không bị Focus Assist hay Windows Action Center nuốt mất như BalloonTip cũ.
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
  sendDesktopNotification(
    'AI Hub Online',
    next.enabled ? 'Đã bật thông báo đẩy góc dưới bên phải màn hình.' : 'Đã tắt thông báo đẩy góc dưới bên phải màn hình.',
    { force: true },
  );
  return getDesktopNotifyConfig();
}

const TOAST_PS = `
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
$code = @"
using System;
using System.Windows.Forms;
public class ToastForm : Form {
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams {
    get {
      CreateParams cp = base.CreateParams;
      cp.ExStyle |= 0x08000000 | 0x00000008 | 0x00000080; // WS_EX_NOACTIVATE | WS_EX_TOPMOST | WS_EX_TOOLWINDOW
      return cp;
    }
  }
}
"@
Add-Type -TypeDefinition $code -ReferencedAssemblies System.Windows.Forms

$f = New-Object ToastForm
$f.FormBorderStyle = 'None'
$f.StartPosition = 'Manual'
$f.ShowInTaskbar = $false
$f.TopMost = $true
$f.Width = 370
$f.Height = 108
$f.BackColor = [System.Drawing.Color]::FromArgb(255, 250, 244)
$wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$f.Location = New-Object System.Drawing.Point(($wa.Right - $f.Width - 16), ($wa.Bottom - $f.Height - 16))

$bar = New-Object System.Windows.Forms.Panel
$bar.Dock = 'Left'
$bar.Width = 6
$bar.BackColor = [System.Drawing.Color]::FromArgb(192, 100, 60)

$border = New-Object System.Windows.Forms.Panel
$border.Dock = 'Fill'
$border.Padding = New-Object System.Windows.Forms.Padding(12, 10, 12, 10)

$hdr = New-Object System.Windows.Forms.Label
$hdr.Text = $env:AIHUB_NOTIF_TITLE
$hdr.Font = New-Object System.Drawing.Font('Segoe UI', 10, [System.Drawing.FontStyle]::Bold)
$hdr.ForeColor = [System.Drawing.Color]::FromArgb(52, 37, 25)
$hdr.AutoSize = $false
$hdr.Width = 315
$hdr.Height = 22
$hdr.Location = New-Object System.Drawing.Point(16, 10)

$cls = New-Object System.Windows.Forms.Label
$cls.Text = '×'
$cls.Font = New-Object System.Drawing.Font('Segoe UI', 12, [System.Drawing.FontStyle]::Bold)
$cls.ForeColor = [System.Drawing.Color]::FromArgb(130, 110, 95)
$cls.TextAlign = 'MiddleCenter'
$cls.Width = 24
$cls.Height = 22
$cls.Location = New-Object System.Drawing.Point(338, 6)
$cls.Cursor = [System.Windows.Forms.Cursors]::Hand
$cls.Add_Click({ $f.Close() })

$txt = New-Object System.Windows.Forms.Label
$txt.Text = $env:AIHUB_NOTIF_BODY
$txt.Font = New-Object System.Drawing.Font('Segoe UI', 9.2)
$txt.ForeColor = [System.Drawing.Color]::FromArgb(75, 62, 50)
$txt.AutoSize = $false
$txt.Width = 338
$txt.Height = 58
$txt.Location = New-Object System.Drawing.Point(16, 36)

$openHub = {
  if ($env:AIHUB_NOTIF_URL) { Start-Process $env:AIHUB_NOTIF_URL | Out-Null }
  $f.Close()
}
$f.Add_Click($openHub)
$hdr.Add_Click($openHub)
$txt.Add_Click($openHub)
$f.Add_Paint({
  param($s, $e)
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(215, 195, 175), 1)
  $e.Graphics.DrawRectangle($pen, 0, 0, $f.Width - 1, $f.Height - 1)
  $pen.Dispose()
})

$f.Controls.Add($cls)
$f.Controls.Add($hdr)
$f.Controls.Add($txt)
$f.Controls.Add($bar)

$t = New-Object System.Windows.Forms.Timer
$t.Interval = 8000
$t.Add_Tick({ $t.Stop(); $f.Close() })
$t.Start()

[System.Windows.Forms.Application]::Run($f)
`;
const TOAST_B64 = Buffer.from(TOAST_PS, 'utf16le').toString('base64');

export function sendDesktopNotification(title, body = '', { force = false, url = 'http://127.0.0.1:4321' } = {}) {
  if (process.platform !== 'win32') return { ok: false, reason: 'not_windows' };
  const cfg = getDesktopNotifyConfig();
  if (!cfg.enabled && !force) return { ok: false, reason: 'disabled' };
  const cleanTitle = String(title || 'AI Hub Online').replace(/[\r\n]+/g, ' ').trim().slice(0, 70);
  const cleanBody = String(body || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 200) || 'Bạn có thông báo mới từ AI Hub.';
  const nowMs = Date.now();
  const dedupKey = `${cleanTitle}|${cleanBody}`;
  if (!force) {
    if (nowMs - lastSentAt < 1200) return { ok: false, reason: 'throttled' };
    if (nowMs - (RECENT.get(dedupKey) || 0) < 15000) return { ok: false, reason: 'duplicate' };
  }
  lastSentAt = nowMs;
  RECENT.set(dedupKey, nowMs);
  if (RECENT.size > 40) {
    for (const [k, t] of RECENT) { if (nowMs - t > 60000) RECENT.delete(k); }
  }

  try {
    const child = spawn('powershell.exe', ['-NoProfile', '-STA', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', TOAST_B64], {
      env: {
        ...process.env,
        AIHUB_NOTIF_TITLE: cleanTitle,
        AIHUB_NOTIF_BODY: cleanBody,
        AIHUB_NOTIF_URL: url || '',
      },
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
