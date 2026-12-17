// Bộ định tuyến AI thông minh (Model Router): chọn mô hình/AI tối ưu dựa trên chuyên môn, chất lượng thực tế,
// tốc độ, chi phí, hạn mức còn lại, mức độ bảo mật dữ liệu và ưu tiên nhà cung cấp.
import { getSettings } from './db.js';
import { getAgent, isUsable, listAgents, rankAgents } from './registry.js';
import { getAgentQuota } from './quota.js';

export function estimateAgentScore(agent, requiredSkills = {}, opts = {}) {
  const settings = getSettings();
  const priority = Array.isArray(settings.providerPriority) ? settings.providerPriority : [];
  const ranked = rankAgents(requiredSkills, opts).find((r) => r.agent.id === agent.id);
  let score = ranked ? ranked.fit : 50;

  // 1) Hạn mức còn lại (nếu có dữ liệu quota)
  const q = getAgentQuota(agent);
  const minPct = Number(q?.minRemainingPct ?? q?.fiveHour?.remainingPct ?? 100);
  if (Number.isFinite(minPct) && minPct < 15) score -= (15 - minPct) * 1.5;

  // 2) Tốc độ & tỷ lệ hoàn thành thực tế
  const m = agent.metrics || {};
  if (m.runs >= 3 && m.avgMinutes > 10) score -= Math.min(10, (m.avgMinutes - 10) * 0.5);

  // 3) Chi phí API (nếu không phải CLI miễn phí theo gói)
  const priceIn = Number(agent.config?.priceIn || 0);
  if (priceIn > 0) score -= Math.min(12, priceIn * 0.8);

  // 4) Bảo mật dữ liệu: ưu tiên chạy cục bộ (Ollama) khi có cờ preferLocal
  if (opts.preferLocal && agent.provider === 'ollama') score += 500;

  // 5) Thứ tự ưu tiên do người dùng thiết lập
  const pIdx = priority.indexOf(agent.provider);
  if (pIdx >= 0) score += Math.max(0, (priority.length - pIdx) * 3);

  return Math.round(score * 10) / 10;
}

export function routeAgent({ requiredSkills = {}, preferredAgentId = '', exclude = [], allowApi = true, allowManual = false, preferLocal = false } = {}) {
  if (preferredAgentId && !exclude.includes(preferredAgentId)) {
    const pref = getAgent(preferredAgentId);
    if (pref && isUsable(pref) && (allowApi || pref.kind !== 'api') && (allowManual || pref.kind !== 'manual')) {
      return { agent: pref, reason: 'Theo AI chỉ định của nhân sự', score: estimateAgentScore(pref, requiredSkills, { preferLocal, allowApi, allowManual }) };
    }
  }
  const candidates = listAgents()
    .filter((a) => isUsable(a) && !exclude.includes(a.id))
    .filter((a) => (allowApi || a.kind !== 'api') && (allowManual || a.kind !== 'manual'))
    .map((a) => ({ agent: a, score: estimateAgentScore(a, requiredSkills, { preferLocal, allowApi, allowManual }) }))
    .sort((a, b) => b.score - a.score);

  if (!candidates.length) return { agent: null, reason: 'Chưa có AI khả dụng phù hợp', score: 0, candidates: [] };
  const top = candidates[0];
  return {
    agent: top.agent,
    score: top.score,
    reason: preferLocal && top.agent.provider === 'ollama'
      ? 'Ưu tiên mô hình cục bộ để bảo mật dữ liệu'
      : 'Chọn theo điểm năng lực, hạn mức và hiệu suất thực tế',
    candidates: candidates.slice(0, 5).map((c) => ({ id: c.agent.id, name: c.agent.name, provider: c.agent.provider, score: c.score })),
  };
}

export function pickFallbackAgent(failedAgentId, requiredSkills = {}, opts = {}) {
  const exclude = [...(opts.exclude || []), failedAgentId].filter(Boolean);
  return routeAgent({ ...opts, requiredSkills, exclude });
}
