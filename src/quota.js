// Đọc hạn mức còn lại thực tế của từng tài khoản AI — không bao giờ ước đoán hay bịa % giả.
//  - ChatGPT (Codex CLI): đọc trực tiếp rate_limits (chu kỳ 5 giờ & chu kỳ tuần) từ phiên Codex gần nhất của từng hồ sơ.
//  - API providers: ghi nhận trực tiếp HTTP headers x-ratelimit-* / anthropic-ratelimit-* sau mỗi lượt gọi thật.
//  - Mọi tài khoản: bổ sung thống kê lượt gọi, token, chi phí trong 5 giờ qua & hôm nay từ bảng runs của SQLite.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { get, now } from './db.js';
import { profileDir, getApiRateHeaders } from './providers.js';

const API_LIMITS = new Map();

function pickHeader(headers, ...names) {
  if (!headers) return null;
  for (const n of names) {
    const v = typeof headers.get === 'function' ? headers.get(n) : headers[n] ?? headers[n.toLowerCase()];
    if (v != null && String(v).trim() !== '') return String(v).trim();
  }
  return null;
}

export function parseApiRateLimitHeaders(headers) {
  const reqRem = Number(pickHeader(headers, 'x-ratelimit-remaining-requests', 'anthropic-ratelimit-requests-remaining'));
  const reqLim = Number(pickHeader(headers, 'x-ratelimit-limit-requests', 'anthropic-ratelimit-requests-limit'));
  const reqReset = pickHeader(headers, 'x-ratelimit-reset-requests', 'anthropic-ratelimit-requests-reset');
  const tokRem = Number(pickHeader(headers, 'x-ratelimit-remaining-tokens', 'anthropic-ratelimit-tokens-remaining'));
  const tokLim = Number(pickHeader(headers, 'x-ratelimit-limit-tokens', 'anthropic-ratelimit-tokens-limit'));
  const tokReset = pickHeader(headers, 'x-ratelimit-reset-tokens', 'anthropic-ratelimit-tokens-reset');
  const windows = [];
  if (Number.isFinite(reqRem) && Number.isFinite(reqLim) && reqLim > 0) {
    windows.push({
      id: 'requests',
      label: 'Lượt gọi API',
      remaining: reqRem,
      limit: reqLim,
      remainingPercent: Math.max(0, Math.min(100, Math.round((reqRem / reqLim) * 1000) / 10)),
      resetText: reqReset || null,
    });
  }
  if (Number.isFinite(tokRem) && Number.isFinite(tokLim) && tokLim > 0) {
    windows.push({
      id: 'tokens',
      label: 'Token API',
      remaining: tokRem,
      limit: tokLim,
      remainingPercent: Math.max(0, Math.min(100, Math.round((tokRem / tokLim) * 1000) / 10)),
      resetText: tokReset || null,
    });
  }
  return windows.length ? { source: 'api-headers', observedAt: now(), windows } : null;
}

export function recordApiRateLimits(agentId, headers) {
  if (!agentId || !headers) return;
  const parsed = parseApiRateLimitHeaders(headers);
  if (parsed) API_LIMITS.set(agentId, parsed);
}

function collectJsonlFiles(dir, out = []) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) collectJsonlFiles(full, out);
    else if (e.isFile() && e.name.endsWith('.jsonl')) {
      try { out.push({ full, mtime: fs.statSync(full).mtimeMs }); } catch {}
    }
  }
  return out;
}

function windowLabel(minutes, fallback) {
  if (!minutes) return fallback;
  if (minutes <= 360) return `Chu kỳ ${Math.round(minutes / 60)} giờ`;
  if (minutes <= 1440) return 'Chu kỳ ngày';
  if (minutes <= 10080) return 'Chu kỳ tuần';
  return `Chu kỳ ${Math.round(minutes / 1440)} ngày`;
}

function normalizeCodexWindow(w, id, fallbackLabel, currentMs) {
  if (!w || w.used_percent == null) return null;
  const resetsAt = w.resets_at ? Number(w.resets_at) * 1000 : null;
  const resetPassed = Boolean(resetsAt && currentMs >= resetsAt);
  const usedPercent = resetPassed ? 0 : Math.max(0, Math.min(100, Number(w.used_percent)));
  const remainingPercent = Math.round((100 - usedPercent) * 10) / 10;
  return {
    id,
    label: windowLabel(w.window_minutes, fallbackLabel),
    windowMinutes: w.window_minutes || null,
    usedPercent,
    remainingPercent,
    resetsAt,
    resetPassed,
  };
}

export function readCodexQuotaFromDir(codexHome, currentMs = Date.now()) {
  const sessionsDir = path.join(codexHome, 'sessions');
  const files = collectJsonlFiles(sessionsDir).sort((a, b) => b.mtime - a.mtime).slice(0, 5);
  for (const f of files) {
    let raw;
    try { raw = fs.readFileSync(f.full, 'utf8'); } catch { continue; }
    const lines = raw.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i];
      if (!line || !line.includes('"rate_limits"')) continue;
      let obj;
      try { obj = JSON.parse(line); } catch { continue; }
      const rl = obj?.payload?.rate_limits;
      if (!rl || (!rl.primary && !rl.secondary)) continue;
      const windows = [
        normalizeCodexWindow(rl.primary, 'primary', 'Chu kỳ 5 giờ', currentMs),
        normalizeCodexWindow(rl.secondary, 'secondary', 'Chu kỳ tuần', currentMs),
      ].filter(Boolean);
      if (!windows.length) continue;
      return {
        source: 'codex-session',
        planType: rl.plan_type || null,
        observedAt: obj.timestamp ? Date.parse(obj.timestamp) || f.mtime : f.mtime,
        windows,
        credits: rl.credits?.has_credits ? rl.credits : null,
      };
    }
  }
  return null;
}

function localUsage(agentId) {
  const tNow = now();
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const h5 = get(
    'SELECT COUNT(*) runs, COALESCE(SUM(input_tokens),0) + COALESCE(SUM(output_tokens),0) tokens, COALESCE(SUM(cost_usd),0) cost FROM runs WHERE agent_id = ? AND started_at >= ?',
    agentId, tNow - 5 * 3600000,
  );
  const today = get(
    'SELECT COUNT(*) runs, COALESCE(SUM(input_tokens),0) + COALESCE(SUM(output_tokens),0) tokens, COALESCE(SUM(cost_usd),0) cost FROM runs WHERE agent_id = ? AND started_at >= ?',
    agentId, dayStart.getTime(),
  );
  return {
    last5h: { runs: h5?.runs || 0, tokens: h5?.tokens || 0, costUsd: h5?.cost || 0 },
    today: { runs: today?.runs || 0, tokens: today?.tokens || 0, costUsd: today?.cost || 0 },
  };
}

export function getAgentQuota(agent) {
  if (!agent) return null;
  const usage = localUsage(agent.id);
  const cooldownUntil = agent.cooldown_until && agent.cooldown_until > now() ? agent.cooldown_until : 0;

  if (agent.provider === 'codex-cli') {
    const dir = profileDir(agent) || path.join(os.homedir(), '.codex');
    const codex = readCodexQuotaFromDir(dir);
    if (codex) return { ...codex, cooldownUntil, usage };
    return { source: 'local-only', windows: [], cooldownUntil, usage, note: 'Chưa có phiên Codex gần đây để đọc % còn lại.' };
  }

  if (agent.kind === 'api') {
    const rawH = getApiRateHeaders(agent.id);
    const apiLim = API_LIMITS.get(agent.id) || (rawH ? { ...parseApiRateLimitHeaders(rawH.headers), observedAt: rawH.observedAt } : null);
    if (apiLim && apiLim.windows?.length) return { ...apiLim, cooldownUntil, usage };
    return { source: 'local-only', windows: [], cooldownUntil, usage, note: 'Chưa có dữ liệu rate-limit từ API (sẽ hiện sau lượt gọi đầu tiên).' };
  }

  if (agent.provider === 'ollama') {
    return { source: 'unlimited', windows: [], cooldownUntil, usage, note: 'Chạy cục bộ trên máy — không giới hạn hạn mức.' };
  }

  if (agent.kind === 'manual') {
    return { source: 'manual', windows: [], cooldownUntil, usage, note: 'Thủ công — dùng hạn mức trực tiếp trên ứng dụng gốc.' };
  }

  return {
    source: 'local-only',
    windows: [],
    cooldownUntil,
    usage,
    note: 'Gói thuê bao — CLI không công bố % còn lại (hiển thị lượt & token đã dùng trên AI Hub).',
  };
}
