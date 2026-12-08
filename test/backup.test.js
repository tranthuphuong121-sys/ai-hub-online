import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportBackup, saveLocalBackup, listLocalBackups, importBackup } from '../src/backup.js';

test('exportBackup và saveLocalBackup xuất JSON hợp lệ không chứa bí mật', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-bk-'));
  try {
    const data = exportBackup();
    assert.equal(data.format, 'aihub-backup-v1');
    assert.ok(data.data && Array.isArray(data.data.schedules));
    assert.equal(data.secrets, undefined);

    const saved = saveLocalBackup(tmpDir, 'test');
    assert.equal(saved.ok, true);
    const list = listLocalBackups(tmpDir);
    assert.equal(list.length, 1);
    assert.equal(list[0].name, saved.file);

    assert.throws(() => importBackup({ format: 'wrong' }), /không đúng định dạng/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
