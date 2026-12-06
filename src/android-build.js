import fs from 'node:fs';
import path from 'node:path';

export const isGradleCommand = (command = '') => /(?:^|[\s/\\])gradle(?:w)?(?:\.bat|\.cmd)?(?=$|\s)/i.test(command);
export const isAndroidBuild = (command = '', goal = '') =>
  /\b(?:android|apk|assembleDebug|testDebugUnitTest|bundleRelease)\b/i.test(command + ' ' + goal);

function exists(file, directory = false) {
  try {
    const stat = fs.statSync(file);
    return directory ? stat.isDirectory() : stat.isFile();
  } catch { return false; }
}

export function checkAndroidBuild({ cwd, command = '', env = process.env } = {}) {
  const binaries = process.platform === 'win32' ? ['java.exe'] : ['java'];
  const paths = env.JAVA_HOME ? [path.join(env.JAVA_HOME, 'bin')] : (env.Path || env.PATH || '').split(path.delimiter).filter(Boolean);
  const java = paths.some((dir) => binaries.some((name) => exists(path.join(dir, name))));
  const sdk = [env.ANDROID_HOME || env.ANDROID_SDK_ROOT].filter(Boolean)
    .some((dir) => exists(path.join(dir, 'platforms'), true) && exists(path.join(dir, 'build-tools'), true));
  const checks = [
    { key: 'java', label: 'Java', ok: java, hint: 'Cài JDK phù hợp với Android Gradle Plugin và cấu hình JAVA_HOME hoặc PATH.' },
    { key: 'sdk', label: 'Android SDK', ok: sdk, hint: 'Cài Android SDK Platform và Build Tools bằng SDK Manager rồi cấu hình ANDROID_HOME.' },
  ];
  if (cwd && /(?:^|[\s/\\])gradlew(?:\.bat)?(?=$|\s)/i.test(command)) {
    const wrapper = ['gradle/wrapper/gradle-wrapper.jar', 'gradle/wrapper/gradle-wrapper.properties',
      process.platform === 'win32' ? 'gradlew.bat' : 'gradlew'];
    const missing = wrapper.filter((file) => !exists(path.join(cwd, file)));
    checks.push({ key: 'wrapper', label: 'Gradle Wrapper', ok: !missing.length,
      hint: missing.length ? `Thiếu ${missing.join(', ')}. Tạo đầy đủ Gradle Wrapper trong thư mục dự án.` : '' });
  }
  return { ready: checks.every((check) => check.ok), checks };
}

export const buildBlockReason = ({ checks }) => checks.filter((check) => !check.ok).map((check) => check.hint).join(' ');
