// AI Hub Store: quản lý, tải lên (file .md / nhập tay / link GitHub), bật/tắt và nạp Skill cho đội AI.
// Mỗi skill nằm ở skills/<slug>/SKILL.md (chuẩn YAML frontmatter + Markdown, tương thích Claude/Codex/Antigravity).
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.js';
import { audit, emit, getSettings, saveSettings } from './db.js';

export const SKILLS_DIR = path.join(ROOT, 'skills');
fs.mkdirSync(SKILLS_DIR, { recursive: true });

export function toSlug(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export function parseSkillMd(raw, fallbackSlug = '') {
  const text = String(raw || '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  const meta = {};
  let body = text.trim();
  if (m) {
    body = m[2].trim();
    for (const line of m[1].split('\n')) {
      const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
      if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  const slug = toSlug(meta.slug || meta.name || fallbackSlug) || `skill-${Date.now().toString(36)}`;
  const triggers = (meta.triggers || meta.keywords || '')
    .split(',').map((x) => x.trim()).filter(Boolean);
  return {
    slug,
    name: meta.name || fallbackSlug || slug,
    description: meta.description || '',
    category: meta.category || 'Chung',
    triggers,
    body,
    raw: text,
  };
}

function buildSkillMd({ name, description, category, triggers, body }) {
  const trig = Array.isArray(triggers) ? triggers.join(', ') : String(triggers || '').trim();
  const safe = (v) => String(v || '').replace(/\r?\n/g, ' ').trim();
  return `---
name: ${safe(name)}
description: ${safe(description)}
category: ${safe(category || 'Chung')}
triggers: ${safe(trig)}
---

${String(body || '').trim()}
`;
}

function disabledSet() {
  return new Set(getSettings().disabledSkills || []);
}

export function listSkills() {
  fs.mkdirSync(SKILLS_DIR, { recursive: true });
  const off = disabledSet();
  const out = [];
  for (const entry of fs.readdirSync(SKILLS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(SKILLS_DIR, entry.name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    try {
      const stat = fs.statSync(file);
      const parsed = parseSkillMd(fs.readFileSync(file, 'utf8'), entry.name);
      out.push({ ...parsed, slug: entry.name, enabled: !off.has(entry.name), updatedAt: stat.mtimeMs });
    } catch {}
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function getSkill(slug) {
  const clean = toSlug(slug);
  if (!clean) return null;
  const file = path.join(SKILLS_DIR, clean, 'SKILL.md');
  if (!fs.existsSync(file)) return null;
  const stat = fs.statSync(file);
  return { ...parseSkillMd(fs.readFileSync(file, 'utf8'), clean), slug: clean, enabled: !disabledSet().has(clean), updatedAt: stat.mtimeMs };
}

export function saveSkill({ slug, name, description, category, triggers, body, raw, filename }) {
  let finalSlug = '';
  let content = '';
  if (raw && String(raw).trim()) {
    const fallback = String(filename || '').replace(/\.md$/i, '').replace(/^skill$/i, '');
    const p = parseSkillMd(raw, slug || fallback);
    finalSlug = toSlug(slug || p.slug);
    content = /^---\n[\s\S]*?\n---/.test(String(raw).replace(/\r\n/g, '\n'))
      ? String(raw).replace(/\r\n/g, '\n').trim() + '\n'
      : buildSkillMd({ name: p.name, description: p.description, category: p.category, triggers: p.triggers, body: p.body });
  } else {
    const nm = String(name || '').trim();
    if (!nm) throw new Error('Cần nhập tên Skill');
    if (!String(body || '').trim()) throw new Error('Cần nhập nội dung hướng dẫn của Skill');
    finalSlug = toSlug(slug || nm);
    content = buildSkillMd({ name: nm, description, category, triggers, body });
  }
  if (!finalSlug) throw new Error('Mã Skill không hợp lệ');
  if (content.length > 100000) throw new Error('Nội dung Skill quá lớn (tối đa 100 KB)');
  const dir = path.join(SKILLS_DIR, finalSlug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), content, 'utf8');
  audit(null, null, 'user', 'skill.save', { slug: finalSlug });
  emit('skills', { slug: finalSlug });
  return getSkill(finalSlug);
}

export async function importFromUrl(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw new Error('Đường dẫn URL không hợp lệ'); }
  if (u.protocol !== 'https:') throw new Error('Chỉ hỗ trợ liên kết HTTPS');
  let fetchUrl = u.toString();
  // Tự đổi link GitHub blob → raw.githubusercontent.com
  const gh = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(fetchUrl);
  if (gh) fetchUrl = `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}`;
  const r = await fetch(fetchUrl, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'ai-hub-online' } });
  if (!r.ok) throw new Error(`Không tải được tệp (HTTP ${r.status})`);
  const raw = await r.text();
  if (!raw.trim()) throw new Error('Tệp tải về bị rỗng');
  const segs = u.pathname.split('/').filter(Boolean);
  const guess = segs.at(-1)?.toLowerCase() === 'skill.md' ? segs.at(-2) : segs.at(-1);
  return saveSkill({ raw, filename: guess || 'skill' });
}

export function toggleSkill(slug, enabled) {
  const clean = toSlug(slug);
  if (!getSkill(clean)) throw new Error('Không tìm thấy Skill');
  const off = disabledSet();
  if (enabled) off.delete(clean); else off.add(clean);
  saveSettings({ disabledSkills: [...off] });
  audit(null, null, 'user', 'skill.toggle', { slug: clean, enabled: !!enabled });
  emit('skills', { slug: clean });
  return getSkill(clean);
}

export function deleteSkill(slug) {
  const clean = toSlug(slug);
  if (!clean) throw new Error('Mã Skill không hợp lệ');
  const dir = path.join(SKILLS_DIR, clean);
  if (!fs.existsSync(dir)) throw new Error('Không tìm thấy Skill');
  fs.rmSync(dir, { recursive: true, force: true });
  const off = disabledSet();
  if (off.delete(clean)) saveSettings({ disabledSkills: [...off] });
  audit(null, null, 'user', 'skill.delete', { slug: clean });
  emit('skills', { slug: clean });
  return { ok: true, slug: clean };
}

// Tự động ghép các Skill đang bật phù hợp với câu hỏi của người dùng để AI tuân theo.
export function contextFor(text) {
  const enabled = listSkills().filter((s) => s.enabled);
  if (!enabled.length) return '';
  const q = String(text || '').toLowerCase();
  const matched = enabled.filter((s) => {
    if (s.triggers.some((t) => q.includes(t.toLowerCase()))) return true;
    return s.name.length >= 3 && q.includes(s.name.toLowerCase());
  }).slice(0, 3);
  if (!matched.length) return '';
  return `\n## Kỹ năng (AI Hub Store) đang áp dụng\n${matched.map((s) => `### ${s.name}\n${s.body.slice(0, 3500)}`).join('\n\n')}`;
}
