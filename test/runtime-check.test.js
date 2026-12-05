import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkRuntime, SUPPORTED_RANGE } from '../src/runtime-check.js';

test('reports the Node version and installation guidance when SQLite is missing', async () => {
  const version = '20.19.0';
  const result = await checkRuntime({
    version,
    loadSqlite: async () => {
      throw Object.assign(new Error('Unknown builtin module'), { code: 'ERR_UNKNOWN_BUILTIN_MODULE' });
    },
  });

  assert.equal(result.ok, false);
  assert.ok(result.message.includes(`Không thể nạp node:sqlite trên Node.js ${version}`));
  assert.ok(result.message.includes(`Hãy cài Node.js trong khoảng ${SUPPORTED_RANGE}`));
});

test('warns at the upper bound and allows startup when SQLite loads', async () => {
  const version = `${SUPPORTED_RANGE.split('<')[1]}.0.0`;
  const result = await checkRuntime({ version, loadSqlite: async () => {} });

  assert.equal(result.ok, true);
  assert.ok(result.warning.includes(version));
  assert.ok(result.warning.includes(SUPPORTED_RANGE));
});

test('accepts the current Node runtime without a warning', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(manifest.engines.node, SUPPORTED_RANGE);
  assert.ok(process.versions.node.localeCompare('22.13.0', 'en', { numeric: true }) >= 0);
  assert.deepEqual(await checkRuntime({
    version: process.versions.node,
    loadSqlite: () => import('node:sqlite'),
  }), { ok: true });
});

test('startup exits with a UTF-8 message and no stack trace when SQLite is missing', () => {
  const startPath = fileURLToPath(new URL('../src/start.js', import.meta.url));
  const result = spawnSync(process.execPath, [startPath], {
    env: { ...process.env, AIHUB_SIMULATE_NO_SQLITE: '1' },
    encoding: 'utf8',
    timeout: 10_000,
  });

  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Không thể nạp node:sqlite trên Node\.js/);
  assert.ok(result.stderr.includes(process.versions.node));
  assert.ok(result.stderr.includes(SUPPORTED_RANGE));
  assert.doesNotMatch(result.stderr, /^\s+at /m);
});
