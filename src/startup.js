import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const STARTUP_FILE = 'AI-Hub-Online.vbs';

export function defaultStartupDir(env = process.env) {
  if (!env.APPDATA) return '';
  return path.join(env.APPDATA, 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup');
}

function vbsEsc(s) {
  return String(s ?? '').replace(/"/g, '""');
}

export function buildLauncherVbs({ rootDir = ROOT_DIR, nodePath = process.execPath } = {}) {
  const cmd = `"${nodePath}" --no-warnings=ExperimentalWarning src/start.js`;
  return [
    "' AI Hub Online — Khoi dong ngam cung Windows (UTF-16 LE)",
    'Set sh = CreateObject("WScript.Shell")',
    `sh.CurrentDirectory = "${vbsEsc(rootDir)}"`,
    'Set env = sh.Environment("Process")',
    'env("PYTHONUTF8") = "1"',
    'env("PYTHONIOENCODING") = "utf-8"',
    'env("LANG") = "C.UTF-8"',
    `sh.Run "${vbsEsc(cmd)}", 0, False`,
    '',
  ].join('\r\n');
}

export function getStartupStatus({ dir = defaultStartupDir(), platform = process.platform } = {}) {
  const supported = platform === 'win32' && Boolean(dir);
  const filePath = supported ? path.join(dir, STARTUP_FILE) : '';
  const enabled = supported ? fs.existsSync(filePath) : false;
  return { supported, enabled, filePath, dir };
}

export function setStartupEnabled(enabled, { dir = defaultStartupDir(), rootDir = ROOT_DIR, nodePath = process.execPath, platform = process.platform } = {}) {
  if (platform !== 'win32' || !dir) {
    throw new Error('Tính năng khởi động cùng Windows chỉ hỗ trợ trên hệ điều hành Windows.');
  }
  const filePath = path.join(dir, STARTUP_FILE);
  if (enabled) {
    fs.mkdirSync(dir, { recursive: true });
    const vbs = buildLauncherVbs({ rootDir, nodePath });
    // UTF-16 LE với BOM để Windows Script Host đọc chính xác đường dẫn tiếng Việt có dấu
    fs.writeFileSync(filePath, Buffer.from('\uFEFF' + vbs, 'utf16le'));
  } else if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  return getStartupStatus({ dir, platform });
}
