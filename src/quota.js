// Đọc hạn mức còn lại thực tế của từng tài khoản AI — không bao giờ ước đoán hay bịa % giả.
//  - ChatGPT (Codex CLI): đọc trực tiếp rate_limits (chu kỳ 5 giờ & chu kỳ tuần) từ phiên Codex gần nhất của từng hồ sơ.
//  - API providers: ghi nhận trực tiếp HTTP headers x-ratelimit-* / anthropic-ratelimit-* sau mỗi lượt gọi thật.
//  - Mọi tài khoản: bổ sung thống kê lượt gọi, token, chi phí trong 5 giờ qua & hôm nay từ bảng runs của SQLite.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { db, all, get, run, now, emit } from './db.js';
import { profileDir, getApiRateHeaders } from './providers.js';

db.exec(`
CREATE TABLE IF NOT EXISTS quota_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  agent_id TEXT NOT NULL,
  window_id TEXT NOT NULL,
  remaining_pct REAL NOT NULL,
  used_pct REAL NOT NULL,
  hub_runs INTEGER NOT NULL DEFAULT 0,
  hub_tokens INTEGER NOT NULL DEFAULT 0,
  recorded_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS ix_qh_agent_time ON quota_history(agent_id, window_id, recorded_at);
`);

const API_LIMITS = new Map();
const ALERTED_DROP = new Map(); // `${agentId}:${windowId}` -> ts
const RECENT_DROPS = new Map(); // agentId -> { ... }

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
  const d7 = get(
    'SELECT COUNT(*) runs, COALESCE(SUM(input_tokens),0) + COALESCE(SUM(output_tokens),0) tokens, COALESCE(SUM(cost_usd),0) cost FROM runs WHERE agent_id = ? AND started_at >= ?',
    agentId, tNow - 7 * 86400000,
  );
  return {
    last5h: { runs: h5?.runs || 0, tokens: h5?.tokens || 0, costUsd: h5?.cost || 0 },
    today: { runs: today?.runs || 0, tokens: today?.tokens || 0, costUsd: today?.cost || 0 },
    last7d: { runs: d7?.runs || 0, tokens: d7?.tokens || 0, costUsd: d7?.cost || 0 },
  };
}

// Tính phần AI Hub đã dùng vs ứng dụng khác dùng trong tổng % đã tiêu hao, đồng thời lưu lịch sử & phát hiện tụt nhanh.
export function enrichAndTrackWindows(agent, windows = [], usage = {}) {
  if (!agent?.id || !Array.isArray(windows) || !windows.length) return { windows, rapidDrop: RECENT_DROPS.get(agent?.id) || null };
  const ts = now();
  let rapidDrop = RECENT_DROPS.get(agent.id) || null;
  if (rapidDrop && ts - rapidDrop.detectedAt > 30 * 60000) {
    RECENT_DROPS.delete(agent.id);
    rapidDrop = null;
  }

  const enriched = windows.map((w) => {
    const isWeekly = w.id === 'secondary' || (w.windowMinutes && w.windowMinutes > 1440);
    const u = isWeekly ? (usage.last7d || { runs: 0, tokens: 0 }) : (usage.last5h || { runs: 0, tokens: 0 });
    const usedPct = Math.max(0, Math.min(100, Math.round((100 - (w.remainingPercent ?? 100)) * 10) / 10));
    const remPct = Math.round((w.remainingPercent ?? 100) * 10) / 10;

    // Lưu lịch sử hạn mức nếu % thay đổi hoặc quá 5 phút từ lần ghi gần nhất
    const lastRec = get('SELECT remaining_pct, hub_runs, recorded_at FROM quota_history WHERE agent_id = ? AND window_id = ? ORDER BY recorded_at DESC LIMIT 1', agent.id, w.id);
    if (!lastRec || Math.abs(lastRec.remaining_pct - remPct) >= 0.5 || ts - lastRec.recorded_at >= 5 * 60000) {
      run('INSERT INTO quota_history (agent_id, window_id, remaining_pct, used_pct, hub_runs, hub_tokens, recorded_at) VALUES (?,?,?,?,?,?,?)',
        agent.id, w.id, remPct, usedPct, u.runs || 0, u.tokens || 0, ts);
    }

    // Tách phần AI Hub dùng vs Ứng dụng khác dùng
    let hubUsedPercent = 0;
    let otherUsedPercent = usedPct;
    if (usedPct > 0 && (u.runs || 0) > 0) {
      const spanMs = isWeekly ? 7 * 86400000 : 5 * 3600000;
      const pts = all('SELECT remaining_pct, hub_runs FROM quota_history WHERE agent_id = ? AND window_id = ? AND recorded_at >= ? ORDER BY recorded_at ASC',
        agent.id, w.id, ts - spanMs);
      let hubDrop = 0;
      let otherDrop = 0;
      for (let i = 1; i < pts.length; i++) {
        const drop = pts[i - 1].remaining_pct - pts[i].remaining_pct;
        if (drop > 0) {
          if (pts[i].hub_runs > pts[i - 1].hub_runs) hubDrop += drop;
          else otherDrop += drop;
        }
      }
      if (hubDrop + otherDrop > 0) {
        const scale = usedPct / (hubDrop + otherDrop);
        hubUsedPercent = Math.min(usedPct, Math.round(hubDrop * scale * 10) / 10);
        otherUsedPercent = Math.max(0, Math.round((usedPct - hubUsedPercent) * 10) / 10);
      } else {
        hubUsedPercent = usedPct;
        otherUsedPercent = 0;
      }
    }

    // Phát hiện tụt nhanh trong 30 phút gần nhất (tụt >= 20% trong <= 30 phút)
    const peak30 = get('SELECT remaining_pct, recorded_at FROM quota_history WHERE agent_id = ? AND window_id = ? AND recorded_at >= ? ORDER BY remaining_pct DESC LIMIT 1',
      agent.id, w.id, ts - 30 * 60000);
    if (peak30 && peak30.remaining_pct - remPct >= 20) {
      const dropPct = Math.round((peak30.remaining_pct - remPct) * 10) / 10;
      const mins = Math.max(1, Math.round((ts - peak30.recorded_at) / 60000));
      const info = {
        windowId: w.id,
        label: w.label,
        fromPct: Math.round(peak30.remaining_pct),
        toPct: Math.round(remPct),
        dropPct: Math.round(dropPct),
        minutes: mins,
        hubRuns: u.runs || 0,
        hubTokens: u.tokens || 0,
        likelyOtherApp: (u.runs || 0) === 0,
        detectedAt: ts,
      };
      RECENT_DROPS.set(agent.id, info);
      rapidDrop = info;
      const alertKey = `${agent.id}:${w.id}`;
      if (ts - (ALERTED_DROP.get(alertKey) || 0) >= 30 * 60000) {
        ALERTED_DROP.set(alertKey, ts);
        const body = `${w.label} tụt từ ${info.fromPct}% → ${info.toPct}% (-${info.dropPct}% trong ${mins} phút). AI Hub dùng ${info.hubRuns} lượt${info.likelyOtherApp ? ' — khả năng ứng dụng khác đang dùng chung tài khoản!' : '.'}`;
        emit('notification', { title: `⚠️ Hạn mức ${agent.name} tụt nhanh!`, body, href: '#/agents', telegram: true });
      }
    }

    return { ...w, usedPercent: usedPct, hubRuns: u.runs || 0, hubTokens: u.tokens || 0, hubUsedPercent, otherUsedPercent };
  });

  return { windows: enriched, rapidDrop };
}

export function getAgentQuota(agent) {
  if (!agent) return null;
  const usage = localUsage(agent.id);
  const cooldownUntil = agent.cooldown_until && agent.cooldown_until > now() ? agent.cooldown_until : 0;

  if (agent.provider === 'codex-cli') {
    const dir = profileDir(agent) || path.join(os.homedir(), '.codex');
    const codex = readCodexQuotaFromDir(dir);
    if (codex) {
      const { windows, rapidDrop } = enrichAndTrackWindows(agent, codex.windows, usage);
      return { ...codex, windows, rapidDrop, cooldownUntil, usage };
    }
    return { source: 'local-only', windows: [], cooldownUntil, usage, note: 'Chưa có phiên Codex gần đây để đọc % còn lại.' };
  }

  if (agent.kind === 'api') {
    const rawH = getApiRateHeaders(agent.id);
    const apiLim = API_LIMITS.get(agent.id) || (rawH ? { ...parseApiRateLimitHeaders(rawH.headers), observedAt: rawH.observedAt } : null);
    if (apiLim && apiLim.windows?.length) {
      const { windows, rapidDrop } = enrichAndTrackWindows(agent, apiLim.windows, usage);
      return { ...apiLim, windows, rapidDrop, cooldownUntil, usage };
    }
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

export function getQuotaOverview(agents = []) {
  const ts = now();
  const since24h = ts - 24 * 3600000;
  const items = [];
  const series = [];
  for (const a of agents) {
    if (!a.enabled || a.kind === 'manual') continue;
    const q = a.quota || getAgentQuota(a);
    const primary = (q?.windows || []).find((w) => w.id === 'primary') || (q?.windows || [])[0] || null;
    items.push({
      id: a.id,
      name: a.name,
      provider: a.provider,
      hasPct: Boolean(primary),
      remainingPercent: primary ? primary.remainingPercent : null,
      hubUsedPercent: primary ? primary.hubUsedPercent : null,
      otherUsedPercent: primary ? primary.otherUsedPercent : null,
      windowLabel: primary ? primary.label : 'Chu kỳ 5 giờ',
      last5h: q?.usage?.last5h || { runs: 0, tokens: 0 },
      today: q?.usage?.today || { runs: 0, tokens: 0 },
      rapidDrop: q?.rapidDrop || null,
    });
    if (primary) {
      const pts = all('SELECT remaining_pct, hub_runs, recorded_at FROM quota_history WHERE agent_id = ? AND window_id = ? AND recorded_at >= ? ORDER BY recorded_at ASC LIMIT 120',
        a.id, primary.id, since24h);
      if (pts.length) series.push({ id: a.id, name: a.name, points: pts });
    }
  }
  return { items, series, generatedAt: ts };
}

let monitorTimer = null;
export function startQuotaMonitor(listAgentsFn) {
  if (monitorTimer) return;
  const sample = () => {
    try {
      const ts = now();
      run('DELETE FROM quota_history WHERE recorded_at < ?', ts - 7 * 86400000);
      for (const a of listAgentsFn()) {
        if (a.enabled && a.kind !== 'manual') getAgentQuota(a);
      }
    } catch {}
  };
  setTimeout(sample, 10000).unref?.();
  monitorTimer = setInterval(sample, 120000);
  monitorTimer.unref?.();
}
