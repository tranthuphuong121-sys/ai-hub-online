// Quét trực tiếp các thư mục Excel / Hồ sơ trên máy Windows để AI tự đọc file .xlsx / .csv / .docx mới nhất.
import fs from 'node:fs';
import path from 'node:path';
import { get, run, J, uid, audit } from './db.js';
import { extractTextFromBuffer } from './file-extract.js';

const KV_KEY = 'local_excel_folders';
const WATCH_EXTS = new Set(['.xlsx', '.csv', '.docx']);

export function listFolders() {
  const arr = J(get('SELECT value FROM settings WHERE key = ?', KV_KEY)?.value, []);
  return Array.isArray(arr) ? arr : [];
}

function saveFolders(list) {
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', KV_KEY, JSON.stringify(list));
}

export function addFolder({ label, folderPath }) {
  const p = path.resolve(String(folderPath || '').trim());
  if (!p || !fs.existsSync(p) || !fs.statSync(p).isDirectory()) {
    throw new Error('Đường dẫn thư mục không tồn tại trên máy chủ Windows');
  }
  const list = listFolders();
  if (list.some((x) => x.path.toLowerCase() === p.toLowerCase())) {
    throw new Error('Thư mục này đã có trong danh sách theo dõi');
  }
  const item = { id: uid('fld_'), label: String(label || path.basename(p)).trim().slice(0, 80), path: p, enabled: true };
  list.push(item);
  saveFolders(list);
  audit(null, null, 'user', 'folder_watch.add', { path: p });
  return item;
}

export function removeFolder(id) {
  const list = listFolders().filter((x) => x.id !== id);
  saveFolders(list);
  audit(null, null, 'user', 'folder_watch.remove', { id });
  return { ok: true, id };
}

function walkRecentFiles(rootDir, maxDepth = 2) {
  const found = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (e.name.startsWith('~$') || e.name.startsWith('.')) continue;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.isFile() && WATCH_EXTS.has(path.extname(e.name).toLowerCase())) {
        try {
          const st = fs.statSync(full);
          if (st.size > 0 && st.size <= 5_000_000) {
            found.push({ name: e.name, fullPath: full, relPath: path.relative(rootDir, full), size: st.size, mtime: st.mtimeMs });
          }
        } catch {}
      }
    }
  };
  walk(rootDir, 0);
  return found.sort((a, b) => b.mtime - a.mtime);
}

export function scanAllFolders(limitPerFolder = 6) {
  return listFolders().map((f) => ({
    ...f,
    exists: fs.existsSync(f.path),
    files: f.enabled && fs.existsSync(f.path) ? walkRecentFiles(f.path).slice(0, limitPerFolder) : [],
  }));
}

export function needsLocalFoldersContext(text) {
  const t = String(text || '');
  return /\b(excel|xlsx|thư mục|hồ sơ trên máy|file trên máy|tệp trên máy|bảng kê|đối chiếu file)\b/i.test(t);
}

export function localFoldersContext(text) {
  if (!needsLocalFoldersContext(text)) return '';
  const scanned = scanAllFolders(5).filter((f) => f.enabled && f.files.length);
  if (!scanned.length) return '';
  const allFiles = scanned.flatMap((f) => f.files.map((fi) => ({ ...fi, folderLabel: f.label }))).sort((a, b) => b.mtime - a.mtime);
  const blocks = [];
  for (const fi of allFiles.slice(0, 2)) {
    try {
      const buf = fs.readFileSync(fi.fullPath);
      const ex = extractTextFromBuffer(fi.name, buf, 4500);
      const when = new Date(fi.mtime).toLocaleString('vi-VN');
      blocks.push(`### [${fi.folderLabel}] ${fi.relPath} (cập nhật ${when})\n${ex.text}`);
    } catch {}
  }
  const index = allFiles.slice(0, 8).map((fi) => `- ${fi.folderLabel}/${fi.relPath} (${new Date(fi.mtime).toLocaleString('vi-VN')})`).join('\n');
  if (!blocks.length && !index) return '';
  return `\n\n[Dữ liệu từ Thư mục Excel / Hồ sơ Windows đang theo dõi]:\nTệp mới cập nhật gần nhất:\n${index}\n\n${blocks.join('\n\n')}`;
}
