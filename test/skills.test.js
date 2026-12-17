import test from 'node:test';
import assert from 'node:assert/strict';
import { saveSkill, listSkills, toggleSkill, deleteSkill, deleteSkillsBulk, contextFor, importFromUrl } from '../src/skills.js';

test('AI Hub Store: lưu, nạp theo từ khóa, bật/tắt và xóa Skill', () => {
  const slug = `test-skill-${Date.now()}`;
  try {
    const saved = saveSkill({
      slug,
      name: 'Kỹ năng kiểm thử tạm',
      category: 'Kiểm thử',
      triggers: 'tu-khoa-test-rieng',
      description: 'Mô tả ngắn',
      body: 'Luôn trả lời kèm mã TEST-OK.',
    });
    assert.equal(saved.slug, slug);
    assert.equal(saved.enabled, true);
    assert.ok(listSkills().some((s) => s.slug === slug));
    assert.match(contextFor('hãy dùng tu-khoa-test-rieng ngay'), /TEST-OK/);

    toggleSkill(slug, false);
    assert.equal(contextFor('hãy dùng tu-khoa-test-rieng ngay').includes('TEST-OK'), false);
  } finally {
    try { deleteSkill(slug); } catch {}
  }
});

test('importFromUrl tự quét SKILL.md từ link repository GitHub và chặn trang HTML', async () => {
  const origFetch = globalThis.fetch;
  const createdSlugs = [];
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u === 'https://api.github.com/repos/demo/superpowers') {
      return new Response(JSON.stringify({ default_branch: 'main' }), { status: 200 });
    }
    if (u.startsWith('https://api.github.com/repos/demo/superpowers/git/trees/')) {
      return new Response(JSON.stringify({
        tree: [
          { type: 'blob', path: 'skills/tdd/SKILL.md', size: 120 },
          { type: 'blob', path: 'skills/debug/SKILL.md', size: 120 },
        ],
      }), { status: 200 });
    }
    if (u.endsWith('/skills/tdd/SKILL.md')) {
      return new Response('---\nname: Demo TDD\n---\nViết test trước.', { status: 200 });
    }
    if (u.endsWith('/skills/debug/SKILL.md')) {
      return new Response('---\nname: Demo Debug\n---\nTìm nguyên nhân gốc.', { status: 200 });
    }
    if (u === 'https://example.com/page') {
      return new Response('<!DOCTYPE html><html><body>Not a skill</body></html>', { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  };
  try {
    const res = await importFromUrl('https://github.com/demo/superpowers?tab=readme-ov-file');
    assert.equal(res.count, 2);
    assert.equal(res.skills[0].repo, 'https://github.com/demo/superpowers');
    for (const s of res.skills) createdSlugs.push(s.slug);
    await assert.rejects(() => importFromUrl('https://example.com/page'), /HTML/);

    const bulkDel = deleteSkillsBulk(createdSlugs);
    assert.equal(bulkDel.ok, true);
    assert.equal(bulkDel.count, 2);
    createdSlugs.length = 0;
  } finally {
    globalThis.fetch = origFetch;
    for (const s of createdSlugs) {
      try { deleteSkill(s); } catch {}
    }
  }
});
