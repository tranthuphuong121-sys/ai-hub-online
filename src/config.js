// Cấu hình chung: thư mục dữ liệu, token truy cập, bí mật (API key).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = path.resolve(process.env.AIHUB_DATA || path.join(ROOT, 'data'));
export const WORKSPACES_DIR = path.join(DATA_DIR, 'workspaces');
export const WORKTREES_DIR = path.join(DATA_DIR, 'worktrees');
export const PORT = Number(process.env.PORT || 4321);
// Mặc định chỉ nghe trên máy này. Đặt HOST=0.0.0.0 để mở cho điện thoại trong mạng LAN.
export const HOST = process.env.HOST || '127.0.0.1';

for (const d of [DATA_DIR, WORKSPACES_DIR, WORKTREES_DIR]) fs.mkdirSync(d, { recursive: true });

const TOKEN_FILE = path.join(DATA_DIR, 'access-token.txt');
export function accessToken() {
  if (process.env.AIHUB_TOKEN) return process.env.AIHUB_TOKEN;
  if (!fs.existsSync(TOKEN_FILE)) fs.writeFileSync(TOKEN_FILE, crypto.randomBytes(18).toString('base64url'));
  return fs.readFileSync(TOKEN_FILE, 'utf8').trim();
}

// API key lưu riêng trong data/secrets.json (không nằm trong DB, không gửi nguyên văn ra giao diện).
const SECRETS_FILE = path.join(DATA_DIR, 'secrets.json');
export function readSecrets() {
  try { return JSON.parse(fs.readFileSync(SECRETS_FILE, 'utf8')); } catch { return {}; }
}
export function writeSecret(name, value) {
  const s = readSecrets();
  if (value) s[name] = value; else delete s[name];
  fs.writeFileSync(SECRETS_FILE, JSON.stringify(s, null, 2));
}
export function maskedSecrets() {
  const s = readSecrets();
  return Object.fromEntries(Object.entries(s).map(([k, v]) => [k, v ? `${v.slice(0, 4)}…${v.slice(-4)}` : '']));
}

// 23 tiêu chí năng lực theo đặc tả (17 gốc + 6 mở rộng).
export const SKILLS = {
  business_analysis: 'Phân tích nghiệp vụ',
  logic: 'Tư duy logic',
  architecture: 'Thiết kế kiến trúc',
  coding: 'Lập trình',
  debugging: 'Sửa lỗi',
  ui_design: 'Thiết kế giao diện',
  testing: 'Kiểm thử phần mềm',
  research: 'Nghiên cứu tài liệu',
  data_analysis: 'Phân tích dữ liệu',
  accounting: 'Kế toán & tài chính',
  google_apps_script: 'Google Apps Script',
  ocr: 'OCR & nhận diện tài liệu',
  content_creation: 'Sáng tạo nội dung',
  image: 'Xử lý hình ảnh',
  security: 'Bảo mật',
  performance: 'Tối ưu hiệu năng',
  documentation: 'Viết tài liệu',
  critique: 'Phản biện',
  project_management: 'Quản lý dự án',
  tool_use: 'Khả năng sử dụng công cụ',
  speed: 'Tốc độ xử lý',
  accuracy: 'Độ chính xác',
  cost_efficiency: 'Chi phí và hạn mức',
};

export const DEFAULT_SETTINGS = {
  defaultLevel: 3,
  maxParallel: 3,
  maxFixRounds: 3,
  maxFinalRounds: 2,
  agentTimeoutMin: 20,
  testTimeoutMin: 10,
  cooldownMin: 15,
  leaderPlansOnly: true,
  debateAllowApi: false, // cho AI dạng API (có thể tính phí) tham gia Phòng tranh luận
  memoryMode: 'ask', // Ghi nhớ: ask = AI đề xuất, bạn chọn Nhớ/Bỏ qua; auto = tự lưu; off = AI không đề xuất
  defaultBudget: { maxAgentRuns: 80, maxApiCostUsd: 0, maxMinutes: 240 },
};
