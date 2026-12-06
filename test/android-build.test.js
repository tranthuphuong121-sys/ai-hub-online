import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkAndroidBuild, isAndroidBuild, isGradleCommand } from '../src/android-build.js';

test('diagnoses missing Java, Android SDK and Gradle Wrapper separately', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-android-'));
  try {
    const command = process.platform === 'win32' ? '.\\gradlew.bat testDebugUnitTest assembleDebug' : './gradlew assembleDebug';
    assert.ok(isGradleCommand(command));
    assert.ok(isAndroidBuild(command));
    assert.ok(!isGradleCommand('npm test'));
    const java = path.join(dir, 'jdk');
    const sdk = path.join(dir, 'sdk');
    const env = { JAVA_HOME: java, ANDROID_HOME: sdk };
    const check = () => checkAndroidBuild({ cwd: dir, command, env });
    assert.deepEqual(check().checks.map((item) => item.ok), [false, false, false]);
    for (const name of ['jdk/bin', 'sdk/platforms', 'sdk/build-tools', 'gradle/wrapper'])
      fs.mkdirSync(path.join(dir, name), { recursive: true });
    for (const name of ['jdk/bin/' + (process.platform === 'win32' ? 'java.exe' : 'java'),
      'gradle/wrapper/gradle-wrapper.jar', 'gradle/wrapper/gradle-wrapper.properties',
      process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'])
      fs.writeFileSync(path.join(dir, name), '');
    assert.equal(check().ready, true);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('retry reuses the same Git worktree and keeps unfinished files', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-build-retry-'));
  process.env.AIHUB_DATA = dir;
  try {
    const workspace = await import('../src/workspace.js');
    const root = await workspace.initWorkspace('android', { title: 'Android', goal: 'Build APK' });
    const wt = await workspace.createWorktree(root, 'android', 'task1', 'task/android');
    fs.writeFileSync(path.join(wt, 'gradlew.bat'), 'partial content');
    assert.equal(await workspace.createWorktree(root, 'android', 'task1', 'task/android'), wt);
    assert.equal(fs.readFileSync(path.join(wt, 'gradlew.bat'), 'utf8'), 'partial content');
    await assert.rejects(workspace.createWorktree(root, 'android', 'task1', 'task/other'), /không thuộc nhánh/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
    delete process.env.AIHUB_DATA;
  }
});
