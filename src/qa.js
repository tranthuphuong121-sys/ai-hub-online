// Quality Assurance (Lớp 10) — Phản biện độc lập đa Agent, giới hạn vòng sửa lỗi, snapshot & rollback.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './config.js';
import { all, audit } from './db.js';
import { isUsable, listAgents } from './registry.js';
import { PROVIDERS } from './providers.js';
import * as BACKUP from './backup.js';

const DEFAULT_SNAPSHOT_DIR = path.join(DATA_DIR, 'backups');

// Agent viết mã không được là Agent duy nhất đánh giá mã do mình tạo.
export function pickIndependentReviewer(authorAgentIds = [], candidates = null) {
  const excluded = new Set((Array.isArray(authorAgentIds) ? authorAgentIds : [authorAgentIds]).filter(Boolean));
  const pool = (candidates || listAgents()).filter((a) => a && isUsable(a) && a.kind !== 'manual');
  const independent = pool.find((a) => !excluded.has(a.id));
  if (independent) return { agent: independent, independent: true };
  return { agent: pool[0] || null, independent: false };
}

export function canContinueFixLoop({ attempt = 1, maxLoops = 3, costUsd = 0, maxCostUsd = 2 } = {}) {
  if (attempt > maxLoops) {
    return { allowed: false, reason: `Đã vượt giới hạn ${maxLoops} vòng sửa lỗi — cần người dùng xem xét` };
  }
  if (maxCostUsd > 0 && costUsd > maxCostUsd) {
    return { allowed: false, reason: `Chi phí tích lũy ($${costUsd.toFixed(4)}) vượt giới hạn $${maxCostUsd}` };
  }
  return { allowed: true, reason: '' };
}

export async function runMultiAgentCritique({ topic, proposal, authorAgentId = '', runner = null } = {}) {
  const text = String(proposal || '').trim();
  if (!text) throw new Error('Cần nội dung đề xuất để phản biện');
  const { agent: critic, independent } = pickIndependentReviewer([authorAgentId]);
  if (!critic) {
    return { ok: false, verdict: 'unverified', independent: false, summary: 'Không có AI khả dụng để phản biện độc lập' };
  }
  const prompt = [
    `[Phản biện độc lập] Chủ đề: ${topic || 'Đánh giá phương án'}`,
    `Đề xuất cần phản biện:\n${text.slice(0, 6000)}`,
    'Hãy chỉ ra rủi ro, lỗ hổng logic, thiếu bằng chứng (nếu có) và kết luận rõ: ĐẠT / CẦN SỬA / TỪ CHỐI.',
  ].join('\n\n');

  const execRunner = typeof runner === 'function'
    ? runner
    : async (a, p) => PROVIDERS[a.provider].run(a, { prompt: p, mode: 'read', timeoutMs: 120000 });

  const res = await execRunner(critic, prompt);
  const reply = String(res?.text || res?.error || '').trim();
  const verdict = /TỪ CHỐI|REJECT/i.test(reply)
    ? 'rejected'
    : /CẦN SỬA|REVISE/i.test(reply)
      ? 'revise'
      : res?.ok ? 'approved' : 'error';

  audit(null, null, critic.id, 'qa.critique', { topic, authorAgentId, independent, verdict });
  return { ok: Boolean(res?.ok), verdict, criticId: critic.id, independent, summary: reply };
}

export function createSnapshot(label = 'manual', dir = DEFAULT_SNAPSHOT_DIR) {
  const safeTag = String(label || 'manual').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 32);
  const res = BACKUP.saveLocalBackup(dir, safeTag);
  audit(null, null, 'user', 'qa.snapshot', { file: res.file, size: res.size });
  return res;
}

export function listSnapshots(dir = DEFAULT_SNAPSHOT_DIR) {
  return BACKUP.listLocalBackups(dir);
}

export function rollbackSnapshot(filename, dir = DEFAULT_SNAPSHOT_DIR) {
  const safeName = path.basename(String(filename || ''));
  const full = path.join(dir, safeName);
  if (!safeName || !fs.existsSync(full)) {
    throw new Error(`Không tìm thấy bản snapshot: ${safeName}`);
  }
  const payload = JSON.parse(fs.readFileSync(full, 'utf8'));
  const imported = BACKUP.importBackup(payload);
  audit(null, null, 'user', 'qa.rollback', { file: safeName, imported });
  return { ok: true, file: safeName, imported };
}

export function getRecentQaEvents(limit = 20) {
  return all(
    "SELECT * FROM audit WHERE action LIKE 'qa.%' OR action LIKE 'security.%' ORDER BY id DESC LIMIT ?",
    Math.min(Number(limit) || 20, 100)
  );
}
