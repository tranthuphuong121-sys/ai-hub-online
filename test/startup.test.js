import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildLauncherVbs, getStartupStatus, setStartupEnabled, STARTUP_FILE } from '../src/startup.js';

test('buildLauncherVbs tạo script chạy ngầm đúng thư mục Unicode và biến UTF-8', () => {
  const vbs = buildLauncherVbs({ rootDir: 'd:\\SETUP\\PHẦN MỀM AI HUB', nodePath: 'C:\\Program Files\\nodejs\\node.exe' });
  assert.match(vbs, /sh\.CurrentDirectory = "d:\\SETUP\\PHẦN MỀM AI HUB"/);
  assert.match(vbs, /env\("PYTHONUTF8"\) = "1"/);
  assert.match(vbs, /src\/start\.js"", 0, False|src\/start\.js", 0, False/);
});

test('setStartupEnabled bật/tắt ghi tệp UTF-16 LE BOM và xóa sạch khi tắt', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-startup-'));
  try {
    const s0 = getStartupStatus({ dir: tmpDir, platform: 'win32' });
    assert.equal(s0.supported, true);
    assert.equal(s0.enabled, false);

    const s1 = setStartupEnabled(true, { dir: tmpDir, rootDir: 'd:\\SETUP\\PHẦN MỀM AI HUB', nodePath: 'C:\\nodejs\\node.exe', platform: 'win32' });
    assert.equal(s1.enabled, true);
    const expectedPath = path.join(tmpDir, STARTUP_FILE);
    assert.equal(s1.filePath, expectedPath);
    const raw = fs.readFileSync(expectedPath);
    assert.equal(raw[0], 0xff);
    assert.equal(raw[1], 0xfe);
    const decoded = raw.subarray(2).toString('utf16le');
    assert.ok(decoded.includes('PHẦN MỀM AI HUB'));

    const s2 = setStartupEnabled(false, { dir: tmpDir, platform: 'win32' });
    assert.equal(s2.enabled, false);
    assert.equal(fs.existsSync(expectedPath), false);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('nền tảng không phải Windows báo không hỗ trợ', () => {
  const s = getStartupStatus({ dir: '/tmp', platform: 'linux' });
  assert.equal(s.supported, false);
  assert.equal(s.enabled, false);
  assert.throws(() => setStartupEnabled(true, { dir: '/tmp', platform: 'linux' }), /Windows/);
});
