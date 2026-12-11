// Không gian làm việc chung: mỗi dự án là một Git repo; mỗi nhiệm vụ chạy trên Git Worktree + branch riêng
// để các AI không ghi đè công việc của nhau. Automated Testing Engine cũng nằm ở đây.
import fs from 'node:fs';
import path from 'node:path';
import { spawnCapture } from './providers.js';
import { WORKSPACES_DIR, WORKTREES_DIR } from './config.js';
import { androidBuildEnv, isGradleCommand } from './android-build.js';

export async function git(cwd, args, opts = {}) {
  const r = await spawnCapture('git', ['-c', 'core.quotepath=false', ...args], { cwd, timeoutMs: opts.timeoutMs || 120000 });
  if (r.code !== 0 && !opts.allowFail) throw new Error(`git ${args.join(' ')} thất bại: ${(r.stderr || r.stdout).trim().slice(0, 800)}`);
  return r;
}

export async function initWorkspace(projectId, { title, goal, input, customDir = '' }) {
  let dir = path.join(WORKSPACES_DIR, projectId);
  const isCustom = Boolean(String(customDir || '').trim());
  if (isCustom) {
    const raw = String(customDir).trim();
    if (!path.isAbsolute(raw)) throw new Error('Đường dẫn thư mục dự án phải là đường dẫn tuyệt đối (vd: D:\\DuAn\\TenDuAn)');
    if (process.platform === 'win32' && !/^[a-z]:[\\/]/i.test(raw)) throw new Error('Chọn thư mục trên ổ đĩa cục bộ của máy');
    if (!fs.existsSync(raw)) throw new Error(`Không tìm thấy thư mục: ${raw}`);
    const real = fs.realpathSync.native(raw);
    if (!fs.statSync(real).isDirectory()) throw new Error('Đường dẫn đã chọn phải là một thư mục');
    dir = real;
  }
  fs.mkdirSync(path.join(dir, '.aihub'), { recursive: true });
  const hasGit = fs.existsSync(path.join(dir, '.git'));
  if (!hasGit) {
    await git(dir, ['init', '-b', 'main']);
    await git(dir, ['config', 'user.name', 'AI Hub Orchestrator']);
    await git(dir, ['config', 'user.email', 'orchestrator@aihub.local']);
    if (!fs.existsSync(path.join(dir, '.gitignore'))) {
      fs.writeFileSync(path.join(dir, '.gitignore'), ['__pycache__/', '*.pyc', 'node_modules/', '.venv/', 'venv/', 'dist/', 'build/', '.pytest_cache/', '.env', ''].join('\n'));
    }
  } else {
    const nm = await git(dir, ['config', 'user.name'], { allowFail: true });
    if (!nm.stdout.trim()) await git(dir, ['config', 'user.name', 'AI Hub Orchestrator']);
    const em = await git(dir, ['config', 'user.email'], { allowFail: true });
    if (!em.stdout.trim()) await git(dir, ['config', 'user.email', 'orchestrator@aihub.local']);
  }
  fs.writeFileSync(path.join(dir, '.aihub', 'REQUIREMENTS.md'), `# ${title}\n\n## Mục tiêu đã thống nhất\n\n${goal}\n`);
  if (input) fs.writeFileSync(path.join(dir, '.aihub', 'INPUT.md'), input);
  fs.writeFileSync(path.join(dir, '.aihub', 'RULES.md'), [
    '# Quy tắc dự án (bắt buộc với mọi AI)',
    '- Đọc REQUIREMENTS.md, DECISIONS.md và LESSONS.md trước khi làm việc.',
    '- Không tự ý thay đổi yêu cầu đã thống nhất.',
    '- Chỉ chỉnh sửa tệp trong thư mục làm việc của nhiệm vụ.',
    '- Không ghi đè hoặc xóa công việc của AI khác ngoài phạm vi nhiệm vụ.',
    '- Không tuyên bố hoàn thành khi chưa có kết quả thực tế.', '',
  ].join('\n'));
  const hasHead = (await git(dir, ['rev-parse', '--verify', 'HEAD'], { allowFail: true })).code === 0;
  if (!hasHead) {
    await git(dir, ['add', '-A']);
    const st = await git(dir, ['status', '--porcelain']);
    if (st.stdout.trim()) await git(dir, ['commit', '-m', 'Khởi tạo dự án']);
  } else {
    await git(dir, ['add', '.aihub']);
    const st = await git(dir, ['diff', '--cached', '--name-only']);
    if (st.stdout.trim()) await git(dir, ['commit', '-m', 'AI Hub: Khởi tạo yêu cầu dự án']);
  }
  return dir;
}

export function writeMemoryFile(workspace, name, content) {
  fs.mkdirSync(path.join(workspace, '.aihub'), { recursive: true });
  fs.writeFileSync(path.join(workspace, '.aihub', name), content);
}

export async function commitMain(workspace, message) {
  await git(workspace, ['add', '-A']);
  const st = await git(workspace, ['status', '--porcelain']);
  if (st.stdout.trim()) await git(workspace, ['commit', '-m', message]);
}

export async function createWorktree(workspace, projectId, taskId, branch) {
  const wt = path.join(WORKTREES_DIR, projectId, taskId);
  if (fs.existsSync(wt)) {
    const branchInfo = await git(wt, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { allowFail: true });
    const common = await git(wt, ['rev-parse', '--path-format=absolute', '--git-common-dir'], { allowFail: true });
    const rootCommon = await git(workspace, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
    if (branchInfo.code === 0 && branchInfo.stdout.trim() === branch && common.code === 0 &&
        fs.realpathSync.native(common.stdout.trim()) === fs.realpathSync.native(rootCommon.stdout.trim())) return wt;
    throw new Error('Thư mục làm việc cũ không thuộc nhánh của nhiệm vụ này');
  }
  if (fs.existsSync(wt)) return wt;
  fs.mkdirSync(path.dirname(wt), { recursive: true });
  const exists = (await git(workspace, ['rev-parse', '--verify', '--quiet', branch], { allowFail: true })).code === 0;
  await git(workspace, exists ? ['worktree', 'add', wt, branch] : ['worktree', 'add', '-b', branch, wt, 'HEAD']);
  return wt;
}

export async function removeWorktree(workspace, wt) {
  if (wt && fs.existsSync(wt)) await git(workspace, ['worktree', 'remove', '--force', wt], { allowFail: true });
  await git(workspace, ['worktree', 'prune'], { allowFail: true });
}

export async function commitWorktree(wt, author, message) {
  await git(wt, ['add', '-A']);
  const st = await git(wt, ['status', '--porcelain']);
  if (!st.stdout.trim()) return false;
  await git(wt, ['-c', `user.name=${author}`, '-c', `user.email=${author.replace(/\W+/g, '-').toLowerCase()}@aihub.local`, 'commit', '-m', message]);
  return true;
}

// Đưa thay đổi mới nhất của main vào branch nhiệm vụ. Nếu xung đột: giữ dấu xung đột trong tệp và commit,
// để AI thực hiện xử lý trong vòng sửa lỗi kế tiếp (AI chỉ cần quyền sửa tệp).
export async function syncWithMain(wt) {
  const r = await git(wt, ['merge', '--no-edit', 'main'], { allowFail: true });
  if (r.code === 0) return { conflicts: [] };
  const files = (await git(wt, ['diff', '--name-only', '--diff-filter=U'], { allowFail: true })).stdout.trim().split('\n').filter(Boolean);
  if (!files.length) { await git(wt, ['merge', '--abort'], { allowFail: true }); throw new Error(`Không thể đồng bộ với main: ${r.stderr.slice(0, 400)}`); }
  await git(wt, ['add', '-A']);
  await git(wt, ['-c', 'user.name=AI Hub Orchestrator', '-c', 'user.email=orchestrator@aihub.local', 'commit', '--no-edit', '-m', 'Đồng bộ main (còn xung đột cần xử lý)']);
  return { conflicts: files };
}

export async function hasConflictMarkers(wt) {
  const r = await git(wt, ['grep', '-l', '-E', '^(<<<<<<< |>>>>>>> )'], { allowFail: true });
  return r.stdout.trim().split('\n').filter(Boolean);
}

export async function diffAgainstMain(wt, maxChars = 90000) {
  const stat = (await git(wt, ['diff', '--stat', 'main...HEAD'], { allowFail: true })).stdout;
  let diff = (await git(wt, ['diff', 'main...HEAD'], { allowFail: true })).stdout;
  if (diff.length > maxChars) diff = diff.slice(0, maxChars) + `\n\n[... diff bị cắt, tổng ${diff.length} ký tự; hãy đọc trực tiếp tệp trong thư mục làm việc ...]`;
  return { stat, diff };
}

export async function mergeToMain(workspace, branch, message) {
  const r = await git(workspace, ['merge', '--no-ff', '-m', message, branch], { allowFail: true });
  if (r.code !== 0) { await git(workspace, ['merge', '--abort'], { allowFail: true }); return { ok: false, error: (r.stderr || r.stdout).slice(0, 800) }; }
  return { ok: true };
}

export async function gitLog(workspace, n = 40) {
  const r = await git(workspace, ['log', `-${n}`, '--date=iso', '--pretty=format:%h%x09%an%x09%ad%x09%s'], { allowFail: true });
  return r.stdout.split('\n').filter(Boolean).map((l) => { const [hash, author, date, subject] = l.split('\t'); return { hash, author, date, subject }; });
}

export async function listFiles(dir) {
  const r = await git(dir, ['ls-files'], { allowFail: true });
  return r.stdout.split('\n').filter(Boolean);
}

// Gửi nội dung tệp cho AI dạng API (không tự đọc được đĩa).
export async function snapshotFiles(dir, maxChars = 120000) {
  const files = await listFiles(dir);
  let out = '', used = 0;
  for (const f of files) {
    const full = path.join(dir, f);
    let content;
    try { const st = fs.statSync(full); if (st.size > 60000) { out += `\n--- ${f} (bỏ qua: ${st.size} bytes)\n`; continue; } content = fs.readFileSync(full, 'utf8'); } catch { continue; }
    if (/\u0000/.test(content)) continue;
    if (used + content.length > maxChars) { out += `\n--- ${f} (bỏ qua: vượt giới hạn ngữ cảnh)\n`; continue; }
    out += `\n--- FILE: ${f}\n${content}\n`;
    used += content.length;
  }
  return { files, text: out };
}

// Áp dụng thay đổi tệp do AI dạng API trả về — chặn mọi đường dẫn thoát khỏi thư mục làm việc.
export function applyFileChanges(dir, files = []) {
  const applied = [];
  const root = path.resolve(dir);
  for (const f of files) {
    if (!f || typeof f.path !== 'string') continue;
    const target = path.resolve(root, f.path);
    if (!target.startsWith(root + path.sep) || /(^|[\\/])\.git([\\/]|$)/.test(f.path)) continue;
    if (f.delete) { try { fs.unlinkSync(target); applied.push(`-${f.path}`); } catch {} continue; }
    if (typeof f.content !== 'string') continue;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, f.content);
    applied.push(f.path);
  }
  return applied;
}

export async function runTests(cwd, command, timeoutMs) {
  const env = isGradleCommand(command) ? androidBuildEnv() : process.env;
  const r = await spawnCapture(command, [], { cwd, timeoutMs, shell: true, env: { ...env, CI: '1' } });
  let output = (r.stdout + (r.stderr ? `\n[stderr]\n${r.stderr}` : '')).trim();
  if (output.length > 20000) output = '…' + output.slice(-20000);
  return { command, exitCode: r.code, passed: r.code === 0, output: r.timedOut ? `${output}\n[QUÁ THỜI GIAN]` : output, ms: r.ms };
}
