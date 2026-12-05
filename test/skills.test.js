import test from 'node:test';
import assert from 'node:assert/strict';
import { saveSkill, listSkills, toggleSkill, deleteSkill, contextFor } from '../src/skills.js';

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
