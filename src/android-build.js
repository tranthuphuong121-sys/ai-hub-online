import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const runFile = promisify(execFile);
const jdkFolder = 'jdk-17.0.21.1+2';
const jdkUrl = 'https://aka.ms/download-jdk/microsoft-jdk-17.0.21.1-1-windows-x64.zip';
const wrappers = new Map([['9.6.0', '497c8c2a7e5031f6aa847f88104aa80a93532ec32ee17bdb8d1d2f67a194a9c7']]);
let preparation;

export const isGradleCommand = (command = '') => /(?:^|[\s/\\])gradle(?:w)?(?:\.bat|\.cmd)?(?=$|\s)/i.test(command);
export const isAndroidBuild = (command = '', goal = '') =>
  /\b(?:android|apk|assembleDebug|testDebugUnitTest|bundleRelease)\b/i.test(command + ' ' + goal);

function exists(file, directory = false) {
  try {
    const stat = fs.statSync(file);
    return directory ? stat.isDirectory() : stat.isFile();
  } catch { return false; }
}

const toolsRoot = (env) => env.LOCALAPPDATA ? path.join(env.LOCALAPPDATA, 'AIHub-Android') : '';

export function androidBuildEnv(base = process.env) {
  if (process.platform !== 'win32' || !toolsRoot(base)) return base;
  const root = toolsRoot(base);
  const env = { ...base };
  const java = path.join(root, jdkFolder);
  if ((!env.JAVA_HOME || !exists(path.join(env.JAVA_HOME, 'bin/java.exe'))) && exists(path.join(java, 'bin/java.dll'))) {
    env.JAVA_HOME = java;
    env.GRADLE_USER_HOME ||= path.join(root, 'gradle-home');
    env.JAVA_TOOL_OPTIONS ||= '-Djavax.net.ssl.trustStoreType=Windows-ROOT -Djavax.net.ssl.trustStore=NONE';
  }
  if (!env.ANDROID_HOME && !env.ANDROID_SDK_ROOT) {
    env.ANDROID_HOME = [path.join(root, 'sdk'), path.join(base.LOCALAPPDATA, 'Android', 'Sdk')]
      .find((sdk) => exists(path.join(sdk, 'platforms'), true) && exists(path.join(sdk, 'build-tools'), true)) || '';
  }
  return env;
}

export function checkAndroidBuild({ cwd, command = '', env = androidBuildEnv() } = {}) {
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

async function download(url, file, timeout) {
  await runFile('curl.exe', ['--fail', '--location', '--silent', '--show-error', '--max-time', String(timeout), '--output', file, url],
    { windowsHide: true, timeout: (timeout + 5) * 1000 });
}

async function installSdk36IfLicensed() {
  const env = androidBuildEnv();
  const root = [env.ANDROID_HOME, env.ANDROID_SDK_ROOT, path.join(toolsRoot(env), 'sdk'),
    path.join(env.LOCALAPPDATA, 'Android', 'Sdk')].filter(Boolean)
    .find((dir) => exists(path.join(dir, 'cmdline-tools/latest/bin/sdkmanager.bat')));
  if (!root || !exists(path.join(root, 'licenses/android-sdk-license'))) return;
  if (exists(path.join(root, 'platforms/android-36/android.jar')) && exists(path.join(root, 'build-tools/36.0.0'), true)) return;
  // Let sdkmanager enforce licenses. EOF never answers an acceptance prompt.
  await new Promise((resolve, reject) => {
    const child = execFile('cmd.exe', ['/d', '/s', '/c',
      '""%AIHUB_SDKMANAGER%" --sdk_root="%AIHUB_SDKROOT%" "platforms;android-36" "build-tools;36.0.0""'],
    { windowsHide: true, windowsVerbatimArguments: true, timeout: 180000, env: { ...env, AIHUB_SDKROOT: root,
      AIHUB_SDKMANAGER: path.join(root, 'cmdline-tools/latest/bin/sdkmanager.bat') } },
    (error) => error ? reject(new Error('SDK Manager chưa cài được API 36 và Build Tools 36.0.0. Hãy kiểm tra giấy phép trong SDK Manager.')) : resolve());
    child.stdin.end();
  });
}

function verify(file, expected) {
  const actual = createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (!expected || actual !== expected.toLowerCase()) throw new Error('SHA-256 không khớp với bản phát hành chính thức');
}

export function prepareAndroidBuild() {
  if (!preparation) {
    preparation = (async () => {
      const root = toolsRoot(process.env);
      if (process.platform !== 'win32' || !root) throw new Error('Chuẩn bị tự động hiện hỗ trợ Windows');
      if (!checkAndroidBuild().checks.find((item) => item.key === 'java').ok) {
        fs.mkdirSync(root, { recursive: true });
        const zip = path.join(root, 'jdk17.zip');
        const sum = path.join(root, 'jdk17.sha256');
        await download(jdkUrl + '.sha256sum.txt', sum, 30);
        await download(jdkUrl, zip, 150);
        verify(zip, fs.readFileSync(sum, 'utf8').match(/[a-f0-9]{64}/i)?.[0]);
        await runFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
          'Expand-Archive -LiteralPath $env:AIHUB_JDK_ZIP -DestinationPath $env:AIHUB_JDK_DIR -Force -ErrorAction Stop'],
          { windowsHide: true, env: { ...process.env, AIHUB_JDK_ZIP: zip, AIHUB_JDK_DIR: root }, timeout: 120000 });
        await runFile(path.join(root, jdkFolder, 'bin/java.exe'), ['-version'], { windowsHide: true, timeout: 10000 });
      }
      await installSdk36IfLicensed();
      return checkAndroidBuild();
    })().finally(() => { preparation = null; });
  }
  return preparation;
}

export async function prepareGradleWrapper(cwd) {
  const dir = path.join(cwd, 'gradle', 'wrapper');
  const properties = path.join(dir, 'gradle-wrapper.properties');
  const target = path.join(dir, 'gradle-wrapper.jar');
  if (exists(target)) return false;
  if (!exists(properties)) throw new Error('Thiếu gradle-wrapper.properties để xác định phiên bản');
  const version = /^distributionUrl=https\\?:\/\/services\.gradle\.org\/distributions\/gradle-(\d+\.\d+\.\d+)-(?:bin|all)\.zip\s*$/m
    .exec(fs.readFileSync(properties, 'utf8'))?.[1];
  if (!wrappers.has(version)) throw new Error('Hub chưa có checksum kiểm chứng cho phiên bản Gradle Wrapper này');
  if (fs.realpathSync.native(dir) !== path.join(fs.realpathSync.native(cwd), 'gradle', 'wrapper'))
    throw new Error('Không thể tải Wrapper vào thư mục liên kết');
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-wrapper-'));
  const temp = path.join(scratch, 'wrapper.jar');
  try {
    await download(`https://raw.githubusercontent.com/gradle/gradle/v${version}/gradle/wrapper/gradle-wrapper.jar`, temp, 35);
    verify(temp, wrappers.get(version));
    if (fs.realpathSync.native(dir) !== path.join(fs.realpathSync.native(cwd), 'gradle', 'wrapper'))
      throw new Error('Thư mục Wrapper đã thay đổi');
    fs.copyFileSync(temp, target, fs.constants.COPYFILE_EXCL);
  } finally {
    if (exists(temp)) fs.unlinkSync(temp);
    fs.rmdirSync(scratch);
  }
  return true;
}
