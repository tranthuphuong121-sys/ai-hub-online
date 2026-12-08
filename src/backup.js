// Sao lưu & khôi phục 1 chạm toàn bộ dữ liệu AI Hub (tự loại trừ API key/token bí mật).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { all, get, run, now, audit } from './db.js';

export const BACKUPS_DIR = path.join(DATA_DIR, 'backups');

function safeAll(sql) {
  try { return all(sql); } catch { return []; }
}

export function exportBackup() {
  return {
    format: 'aihub-backup-v1',
    exportedAt: new Date().toISOString(),
    data: {
      chat_threads: safeAll('SELECT * FROM chat_threads'),
      chats: safeAll('SELECT * FROM chats ORDER BY id DESC LIMIT 2000'),
      schedules: safeAll('SELECT * FROM schedules'),
      memories: safeAll('SELECT * FROM memories'),
      prompt_templates: safeAll('SELECT * FROM prompt_templates'),
      projects: safeAll('SELECT * FROM projects'),
      tasks: safeAll('SELECT * FROM tasks'),
      capabilities: safeAll('SELECT * FROM capabilities'),
    },
  };
}

export function listLocalBackups(dir = BACKUPS_DIR) {
  try {
    return fs.readdirSync(dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const st = fs.statSync(path.join(dir, f));
        return { name: f, size: st.size, mtime: st.mtimeMs };
      })
      .sort((a, b) => b.mtime - a.mtime)
      .slice(0, 14);
  } catch { return []; }
}

export function saveLocalBackup(dir = BACKUPS_DIR, tag = '') {
  fs.mkdirSync(dir, { recursive: true });
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const file = `aihub-backup-${stamp}${tag ? `-${tag}` : ''}.json`;
  const full = path.join(dir, file);
  const payload = exportBackup();
  fs.writeFileSync(full, JSON.stringify(payload, null, 2), 'utf8');
  // Giữ tối đa 14 bản sao lưu gần nhất.
  const files = listLocalBackups(dir);
  for (const old of files.slice(14)) {
    try { fs.unlinkSync(path.join(dir, old.name)); } catch {}
  }
  return { ok: true, file, size: fs.statSync(full).size, createdAt: now() };
}

export function ensureDailyBackup(dir = BACKUPS_DIR) {
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const todayFile = path.join(dir, `aihub-backup-${stamp}.json`);
  if (!fs.existsSync(todayFile)) {
    try { saveLocalBackup(dir); } catch {}
  }
}

export function importBackup(payload) {
  if (!payload || payload.format !== 'aihub-backup-v1' || !payload.data) {
    throw new Error('Tệp sao lưu không đúng định dạng AI Hub (aihub-backup-v1).');
  }
  const d = payload.data;
  const counts = { templates: 0, schedules: 0, memories: 0, threads: 0 };
  for (const t of (d.prompt_templates || [])) {
    if (!t?.slug || !t?.content) continue;
    run('INSERT OR IGNORE INTO prompt_templates (id, slug, title, content, created_at) VALUES (?,?,?,?,?)',
      t.id || `tpl_${t.slug}`, t.slug, t.title || t.slug, t.content, t.created_at || now());
    counts.templates++;
  }
  for (const s of (d.schedules || [])) {
    if (!s?.id || !s?.title) continue;
    if (!get('SELECT 1 FROM schedules WHERE id = ?', s.id)) {
      run(`INSERT INTO schedules (id, title, prompt, target, channel, agent_id, frequency, time_hm, days_of_week, run_date, enabled, next_run_at, last_run_at, last_status, last_note, run_count, created_at, updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        s.id, s.title, s.prompt || '', s.target || 'chat', s.channel || '', s.agent_id || '', s.frequency || 'daily',
        s.time_hm || '08:00', s.days_of_week || '1,2,3,4,5', s.run_date || '', s.enabled ?? 1, s.next_run_at ?? null,
        s.last_run_at ?? null, s.last_status ?? null, s.last_note ?? null, s.run_count || 0, s.created_at || now(), s.updated_at || now());
      counts.schedules++;
    }
  }
  for (const m of (d.memories || [])) {
    if (!m?.content) continue;
    if (!get('SELECT 1 FROM memories WHERE content = ?', m.content)) {
      run('INSERT INTO memories (content, status, origin, agent_id, source_channel, source_message_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)',
        m.content, m.status || 'active', m.origin || 'user', m.agent_id || null, m.source_channel || null, m.source_message_id || null, m.created_at || now(), m.updated_at || now());
      counts.memories++;
    }
  }
  for (const th of (d.chat_threads || [])) {
    if (!th?.id) continue;
    if (!get('SELECT 1 FROM chat_threads WHERE id = ?', th.id)) {
      run('INSERT INTO chat_threads (id, title, created_at, updated_at) VALUES (?,?,?,?)',
        th.id, th.title || 'Hội thoại', th.created_at || now(), th.updated_at || now());
      counts.threads++;
    }
  }
  audit(null, null, 'user', 'system.backup.restore', counts);
  return { ok: true, restored: counts };
}
