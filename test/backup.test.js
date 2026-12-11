import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { exportBackup, saveLocalBackup, listLocalBackups, importBackup, setDriveBackupConfig, getDriveBackupStatus, backupToGoogleDrive } from '../src/backup.js';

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

test('backupToGoogleDrive lưu cấu hình và đẩy JSON không chứa bí mật qua hàm upload', async () => {
  const prev = getDriveBackupStatus();
  let uploadedArgs = null;
  try {
    setDriveBackupConfig({ enabled: true, folderName: 'AI-Hub-Backups' });
    const res = await backupToGoogleDrive(async (args) => {
      uploadedArgs = args;
      return { ok: true, file: args.filename, fileId: 'drv_test_123', folderName: args.folderName };
    });
    assert.equal(res.ok, true);
    assert.equal(res.lastFileId, 'drv_test_123');
    assert.ok(uploadedArgs.filename.startsWith('aihub-backup-'));
    const parsed = JSON.parse(uploadedArgs.content);
    assert.equal(parsed.format, 'aihub-backup-v1');
    assert.equal(parsed.secrets, undefined);
  } finally {
    setDriveBackupConfig({ enabled: prev.enabled, folderName: prev.folderName });
  }
});
