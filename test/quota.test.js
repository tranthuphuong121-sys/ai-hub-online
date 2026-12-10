import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { readCodexQuotaFromDir, parseApiRateLimitHeaders, enrichAndTrackWindows } from '../src/quota.js';
import { run } from '../src/db.js';

test('readCodexQuotaFromDir đọc đúng % còn lại 5 giờ và tuần từ phiên Codex', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-codex-q-'));
  try {
    const sessDir = path.join(tmp, 'sessions', '2026', '12', '07');
    fs.mkdirSync(sessDir, { recursive: true });
    const nowSec = Math.floor(Date.now() / 1000);
    const line = JSON.stringify({
      timestamp: new Date().toISOString(),
      type: 'event_msg',
      payload: {
        type: 'token_count',
        rate_limits: {
          plan_type: 'plus',
          primary: { used_percent: 41.0, window_minutes: 300, resets_at: nowSec + 3600 },
          secondary: { used_percent: 26.0, window_minutes: 10080, resets_at: nowSec + 86400 * 3 },
        },
      },
    });
    fs.writeFileSync(path.join(sessDir, 'rollout-test.jsonl'), `${line}\n`, 'utf8');

    const q = readCodexQuotaFromDir(tmp, nowSec * 1000);
    assert.equal(q.source, 'codex-session');
    assert.equal(q.planType, 'plus');
    assert.equal(q.windows.length, 2);
    assert.equal(q.windows[0].remainingPercent, 59);
    assert.equal(q.windows[0].resetPassed, false);
    assert.equal(q.windows[1].remainingPercent, 74);

    // Khi đã qua mốc resets_at thì báo đã đặt lại về 100%
    const qAfter = readCodexQuotaFromDir(tmp, (nowSec + 7200) * 1000);
    assert.equal(qAfter.windows[0].resetPassed, true);
    assert.equal(qAfter.windows[0].remainingPercent, 100);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('parseApiRateLimitHeaders đọc chuẩn header rate-limit OpenAI / Anthropic', () => {
  const h = new Map([
    ['x-ratelimit-remaining-requests', '45'],
    ['x-ratelimit-limit-requests', '60'],
    ['x-ratelimit-reset-requests', '15s'],
    ['x-ratelimit-remaining-tokens', '80000'],
    ['x-ratelimit-limit-tokens', '100000'],
  ]);
  const parsed = parseApiRateLimitHeaders(h);
  assert.equal(parsed.source, 'api-headers');
  assert.equal(parsed.windows.length, 2);
  assert.equal(parsed.windows[0].remainingPercent, 75);
  assert.equal(parsed.windows[1].remainingPercent, 80);
});

test('enrichAndTrackWindows tách rõ phần AI Hub dùng vs ứng dụng khác và phát hiện tụt nhanh', () => {
  const agent = { id: 'test_q_drop', name: 'ChatGPT Test' };
  try {
    // Mốc 1: còn 85%, AI Hub 0 lượt
    const r1 = enrichAndTrackWindows(agent, [{ id: 'primary', label: 'Chu kỳ 5 giờ', remainingPercent: 85 }], { last5h: { runs: 0, tokens: 0 } });
    assert.equal(r1.windows[0].hubUsedPercent, 0);
    assert.equal(r1.windows[0].otherUsedPercent, 15);
    assert.equal(r1.rapidDrop, null);

    // Mốc 2: tụt xuống còn 45% (-40%) trong khi AI Hub vẫn 0 lượt -> báo tụt nhanh do ứng dụng khác!
    const r2 = enrichAndTrackWindows(agent, [{ id: 'primary', label: 'Chu kỳ 5 giờ', remainingPercent: 45 }], { last5h: { runs: 0, tokens: 0 } });
    assert.equal(r2.windows[0].hubUsedPercent, 0);
    assert.equal(r2.windows[0].otherUsedPercent, 55);
    assert.ok(r2.rapidDrop);
    assert.equal(r2.rapidDrop.dropPct, 40);
    assert.equal(r2.rapidDrop.likelyOtherApp, true);
  } finally {
    run('DELETE FROM quota_history WHERE agent_id = ?', agent.id);
  }
});
