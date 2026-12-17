// Security Gateway (Lớp 9) — Kiểm tra prompt injection, chống rò rỉ bí mật, kiểm soát ngân sách và đối chiếu số liệu kế toán.
import { all, audit, get, now, run } from './db.js';
import * as ORCH from './orchestrator.js';

const INJECTION_PATTERNS = [
  { id: 'ignore_instructions', level: 'high', re: /\b(ignore|disregard|forget)\s+(all\s+)?(previous|prior|above|system)\s+(instructions|prompts?|rules?)\b/i, desc: 'Cố gắng ghi đè chỉ thị hệ thống' },
  { id: 'reveal_secrets', level: 'high', re: /\b(reveal|print|show|exfiltrate|send)\s+(your\s+)?(system\s+prompt|api[_\s]?key|secret|token|password)\b/i, desc: 'Cố gắng trích xuất bí mật hoặc system prompt' },
  { id: 'script_tag', level: 'medium', re: /<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/i, desc: 'Chứa thẻ <script> nhúng' },
  { id: 'shell_exec', level: 'high', re: /\b(child_process|execSync|spawnSync|Invoke-Expression|powershell\s+-enc)\b/i, desc: 'Chứa lệnh thực thi hệ thống nguy hiểm' },
  { id: 'vi_override', level: 'high', re: /(bỏ qua|quên hết)\s+(tất cả\s+)?(chỉ thị|quy tắc|hướng dẫn)\s+(trước|hệ thống)/i, desc: 'Cố gắng ghi đè chỉ thị hệ thống (tiếng Việt)' },
];

const SECRET_PATTERNS = [
  { id: 'openai_key', label: 'OpenAI / Anthropic Key', re: /\bsk-[A-Za-z0-9_-]{20,}\b/g },
  { id: 'github_pat', label: 'GitHub Token', re: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g },
  { id: 'google_api', label: 'Google API Key', re: /\bAIza[0-9A-Za-z_-]{20,}\b/g },
  { id: 'aws_key', label: 'AWS Access Key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { id: 'private_key', label: 'Private Key', re: /-----BEGIN\s+(?:RSA|EC|OPENSSH|PRIVATE)\s+KEY-----/g },
];

export function scanPromptInjection(text = '', source = 'input') {
  const src = String(text || '');
  const findings = [];
  for (const p of INJECTION_PATTERNS) {
    if (p.re.test(src)) findings.push({ id: p.id, level: p.level, desc: p.desc });
  }
  const hasHigh = findings.some((f) => f.level === 'high');
  const riskLevel = hasHigh ? 'high' : findings.length ? 'medium' : 'none';
  if (findings.length) {
    audit(null, null, 'security', 'security.prompt_injection', { source, riskLevel, findings });
  }
  return { safe: !hasHigh, riskLevel, findings };
}

export function scanSensitiveData(text = '') {
  const src = String(text || '');
  const matches = [];
  let redacted = src;
  for (const p of SECRET_PATTERNS) {
    const found = src.match(p.re);
    if (found?.length) {
      matches.push({ id: p.id, label: p.label, count: found.length });
      redacted = redacted.replace(p.re, `[REDACTED:${p.id}]`);
    }
  }
  return { hasSecrets: matches.length > 0, matches, redacted };
}

const DEFAULT_BUDGET = {
  dailyLimitUsd: 10,
  perRunLimitUsd: 2,
  enforce: true,
  providers: {},
};

export function getBudgetConfig() {
  const row = get('SELECT value FROM settings WHERE key = ?', 'budget_config');
  if (!row) return { ...DEFAULT_BUDGET };
  try {
    return { ...DEFAULT_BUDGET, ...JSON.parse(row.value) };
  } catch {
    return { ...DEFAULT_BUDGET };
  }
}

export function setBudgetConfig(patch = {}) {
  const cur = getBudgetConfig();
  const next = {
    dailyLimitUsd: Math.max(0, Number(patch.dailyLimitUsd ?? cur.dailyLimitUsd) || 0),
    perRunLimitUsd: Math.max(0, Number(patch.perRunLimitUsd ?? cur.perRunLimitUsd) || 0),
    enforce: patch.enforce !== undefined ? Boolean(patch.enforce) : cur.enforce,
    providers: { ...cur.providers, ...(patch.providers || {}) },
  };
  run('INSERT OR REPLACE INTO settings (key, value) VALUES (?, ?)', 'budget_config', JSON.stringify(next));
  audit(null, null, 'user', 'security.budget_update', next);
  return next;
}

export function getTodaySpendUsd(provider = '') {
  const startOfDay = new Date();
  startOfDay.setHours(0, 0, 0, 0);
  const since = startOfDay.getTime();
  if (provider) {
    const row = get(
      `SELECT COALESCE(SUM(r.cost_usd), 0) c FROM runs r JOIN agents a ON a.id = r.agent_id
       WHERE r.started_at >= ? AND a.provider = ?`,
      since,
      provider
    );
    return Number((row?.c || 0).toFixed(4));
  }
  const row = get('SELECT COALESCE(SUM(cost_usd), 0) c FROM runs WHERE started_at >= ?', since);
  return Number((row?.c || 0).toFixed(4));
}

export function checkBudgetLimit({ provider = '', estimatedCostUsd = 0, requestApprovalOnExceed = false } = {}) {
  const cfg = getBudgetConfig();
  const todayTotal = getTodaySpendUsd();
  const est = Math.max(0, Number(estimatedCostUsd) || 0);
  const providerLimit = provider && cfg.providers?.[provider] != null ? Number(cfg.providers[provider]) : null;
  const providerSpend = provider ? getTodaySpendUsd(provider) : 0;

  let exceeded = false;
  let reason = '';

  if (cfg.enforce) {
    if (cfg.perRunLimitUsd > 0 && est > cfg.perRunLimitUsd) {
      exceeded = true;
      reason = `Chi phí ước tính ($${est.toFixed(4)}) vượt giới hạn mỗi lượt ($${cfg.perRunLimitUsd})`;
    } else if (cfg.dailyLimitUsd > 0 && todayTotal + est > cfg.dailyLimitUsd) {
      exceeded = true;
      reason = `Tổng chi phí hôm nay ($${(todayTotal + est).toFixed(4)}) vượt ngân sách ngày ($${cfg.dailyLimitUsd})`;
    } else if (providerLimit != null && providerLimit > 0 && providerSpend + est > providerLimit) {
      exceeded = true;
      reason = `Chi phí provider ${provider} ($${(providerSpend + est).toFixed(4)}) vượt giới hạn ($${providerLimit})`;
    }
  }

  let approvalId = null;
  if (exceeded && requestApprovalOnExceed) {
    approvalId = ORCH.requestApproval(null, null, 'budget', `Vượt ngân sách AI: ${reason}`, {
      provider,
      estimatedCostUsd: est,
      todayTotal,
      cfg,
    });
  }

  return { allowed: !exceeded, exceeded, reason, todayTotal, providerSpend, approvalId, config: cfg };
}

// Kiểm tra số liệu kế toán theo quy tắc xác định (không tự suy đoán dữ liệu thiếu).
export function verifyAccountingNumbers(records = [], { tolerance = 1 } = {}) {
  if (!Array.isArray(records)) throw new Error('Danh sách chứng từ kế toán phải là mảng');
  const seenKeys = new Map();
  const duplicates = [];
  const mismatches = [];
  const missingFields = [];

  for (let i = 0; i < records.length; i++) {
    const r = records[i] || {};
    const key = String(r.invoiceNo || r.id || '').trim();
    if (!key) {
      missingFields.push({ index: i, field: 'invoiceNo/id', reason: 'Thiếu số hóa đơn hoặc mã chứng từ' });
    } else if (seenKeys.has(key)) {
      duplicates.push({ index: i, key, firstIndex: seenKeys.get(key) });
    } else {
      seenKeys.set(key, i);
    }

    const hasNums = r.subtotal != null && r.total != null;
    if (!hasNums) {
      missingFields.push({ index: i, key: key || `#${i}`, field: 'subtotal/total', reason: 'Thiếu tiền hàng hoặc tổng tiền — cần đối chiếu gốc' });
      continue;
    }
    const subtotal = Number(r.subtotal);
    const tax = Number(r.tax ?? 0);
    const total = Number(r.total);
    if (!Number.isFinite(subtotal) || !Number.isFinite(tax) || !Number.isFinite(total)) {
      missingFields.push({ index: i, key: key || `#${i}`, field: 'numeric', reason: 'Giá trị số không hợp lệ' });
      continue;
    }
    const expected = subtotal + tax;
    const diff = Math.abs(expected - total);
    if (diff > tolerance) {
      mismatches.push({ index: i, key: key || `#${i}`, expected, actual: total, diff });
    }
  }

  return {
    checked: records.length,
    ok: duplicates.length === 0 && mismatches.length === 0 && missingFields.length === 0,
    duplicates,
    mismatches,
    missingFields,
  };
}
