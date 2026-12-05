// AI Hub Store: quản lý, tải lên (file .md / .zip / link GitHub / tạo tay), kho gợi ý 1-click, bật/tắt và nạp Skill cho đội AI.
// Mỗi skill nằm ở skills/<slug>/SKILL.md (chuẩn YAML frontmatter + Markdown, tương thích Claude/Codex/Antigravity).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { ROOT } from './config.js';
import { audit, emit, getSettings, saveSettings } from './db.js';

export const SKILLS_DIR = path.join(ROOT, 'skills');
fs.mkdirSync(SKILLS_DIR, { recursive: true });

// Kho gợi ý cài 1 chạm (gồm các bộ skill mở nổi tiếng + bộ kỹ năng văn phòng/kế toán tiếng Việt).
export const CATALOG = [
  {
    slug: 'superpowers',
    name: 'Superpowers',
    author: 'Jesse Vincent',
    version: '1.0.1',
    category: 'Lập trình',
    repo: 'obra/superpowers',
    triggers: 'brainstorm, kế hoạch, tdd, review code, gỡ lỗi',
    description: 'Bộ quy trình làm việc cho lập trình: brainstorm trước khi code, viết và thực thi plan, TDD, gỡ lỗi có hệ thống, review code hai chiều.',
    body: `Quy trình lập trình có kỷ luật (Superpowers):
1. **Brainstorm trước khi code**: Làm rõ yêu cầu, ràng buộc, phương án thay thế và rủi ro trước khi chạm vào tệp.
2. **Chia nhỏ kế hoạch**: Tách thành từng bước nhỏ độc lập, mỗi bước có tiêu chí kiểm chứng cụ thể.
3. **TDD (Đỏ trước – Xanh sau)**: Viết test tái hiện lỗi hoặc yêu cầu trước, chạy thấy đỏ, sau đó mới sửa mã cho đến khi xanh.
4. **Gỡ lỗi có hệ thống**: Đọc log/stacktrace thật, khoanh vùng nguyên nhân gốc, không đoán mò hay vá tạm.
5. **Review hai chiều**: Tự kiểm tra diff, biên giới an toàn và hồi quy trước khi báo hoàn thành.`,
  },
  {
    slug: 'anthropic-skills',
    name: 'Anthropic Skills',
    author: 'Anthropic',
    version: '1.0.1',
    category: 'Lập trình',
    repo: 'anthropics/skills',
    triggers: 'thiết kế giao diện, ui, ux, tài liệu, mcp, kiểm thử web',
    description: 'Bộ kỹ năng chuẩn Anthropic: thiết kế giao diện đẹp, tài liệu chuyên nghiệp, kiểm thử web, viết MCP và tự tạo skill mới.',
    body: `Tiêu chuẩn kỹ năng Anthropic:
1. **Thiết kế giao diện (UI/UX)**: Bố cục rõ phân cấp thị giác, tương phản dễ đọc, hỗ trợ di động và trạng thái trống/lỗi/đang tải.
2. **Tài liệu & hướng dẫn**: Ngắn gọn, có ví dụ chạy thật, tránh thuật ngữ thừa.
3. **Kiểm thử web**: Kiểm tra luồng thật từ đầu đến cuối (tạo, đọc, sửa, xóa, lỗi mạng, phân quyền).
4. **Tạo Skill mới**: Đóng gói quy trình lặp lại thành SKILL.md gọn nhẹ với từ khóa kích hoạt rõ ràng.`,
  },
  {
    slug: 'claude-marketing',
    name: 'Claude cho Marketing',
    author: 'Anthropic',
    version: '1.0.0',
    category: 'Marketing',
    repo: 'anthropics/knowledge-work-plugins',
    triggers: 'marketing, chiến dịch, seo, nội dung, email marketing, thương hiệu',
    description: 'Lên kế hoạch chiến dịch, viết nội dung, chuỗi email, bài đăng mạng xã hội, rà thương hiệu và báo cáo hiệu quả.',
    body: `Quy trình Marketing chuyên nghiệp:
1. Xác định rõ **đối tượng mục tiêu, nỗi đau, thông điệp chính và lời kêu gọi hành động (CTA)**.
2. Đề xuất kế hoạch nội dung theo kênh (Facebook, Zalo, Email, Website) dưới dạng bảng lịch đăng.
3. Khi viết bài/email: đưa sẵn 2–3 phương án tiêu đề, nội dung ngắn gọn, tự nhiên, tránh văn phong quảng cáo sáo rỗng.
4. Đề xuất chỉ số đo lường (CTR, tỷ lệ chuyển đổi, chi phí/khách hàng) để đánh giá sau chiến dịch.`,
  },
  {
    slug: 'claude-ban-hang',
    name: 'Claude cho Bán hàng',
    author: 'Anthropic',
    version: '1.0.0',
    category: 'Bán hàng',
    repo: 'anthropics/knowledge-work-plugins',
    triggers: 'bán hàng, khách hàng, chào hàng, báo giá, chốt đơn, pipeline',
    description: 'Nghiên cứu khách hàng, chuẩn bị cuộc gọi, viết tin nhắn tiếp cận, xử lý từ chối, rà pipeline và tổng kết doanh số.',
    body: `Quy trình hỗ trợ Bán hàng:
1. **Nghiên cứu khách hàng**: Tóm tắt ngành nghề, nhu cầu, điểm chạm và lợi ích sát nhất với sản phẩm.
2. **Tin nhắn chào hàng / theo dõi**: Ngắn dưới 120 chữ, cá nhân hóa, kết thúc bằng 1 câu hỏi mở dễ trả lời.
3. **Xử lý từ chối**: Đồng cảm → làm rõ băn khoăn thật (giá, thời gian, độ tin cậy) → đưa dẫn chứng cụ thể.
4. **Báo cáo pipeline**: Kẻ bảng theo giai đoạn (Mới, Đang tư vấn, Báo giá, Chờ chốt, Đã chốt) và nêu rõ bước tiếp theo cho từng khách.`,
  },
  {
    slug: 'remotion-video',
    name: 'Remotion: Làm video bằng code',
    author: 'Remotion',
    version: '1.0.4',
    category: 'Sáng tạo',
    repo: 'remotion-dev/skills',
    triggers: 'remotion, làm video, dựng video, video bằng code, phụ đề',
    description: 'Tạo dự án video bằng React/Remotion: hoạt hình, chữ và hiệu ứng, phụ đề tự động, biểu đồ động và xuất file MP4.',
    body: `Hướng dẫn dựng video bằng Remotion (React):
1. Chia video thành các **Scene / Sequence** rõ thời lượng (tính theo \`fps * giây\`).
2. Dùng \`useCurrentFrame()\`, \`interpolate()\`, \`spring()\` cho mọi chuyển động — không dùng CSS transition tự do.
3. Tách riêng dữ liệu kịch bản, chữ/phụ đề và màu sắc vào cấu hình để dễ sửa hàng loạt.
4. Luôn kiểm tra tỷ lệ khung hình (16:9 ngang hoặc 9:16 dọc), vùng an toàn chữ và lệnh render \`npx remotion render\`.`,
  },
  {
    slug: 'soan-bien-ban-cong-van',
    name: 'Soạn biên bản & công văn chuẩn',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Văn phòng',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'biên bản, công văn, hợp đồng, thông báo, tờ trình, bàn giao',
    description: 'Soạn biên bản bàn giao, biên bản họp, thông báo, công văn hành chính đúng thể thức Việt Nam, đủ mục ký duyệt.',
    body: `Quy chuẩn soạn văn bản hành chính / biên bản Việt Nam:
1. Mở đầu đầy đủ: Quốc hiệu – Tiêu ngữ, tên văn bản, số/ký hiệu, ngày tháng năm.
2. Với **Biên bản bàn giao / họp**: ghi rõ thời gian, địa điểm, thành phần tham dự (Bên giao / Bên nhận), bảng danh mục hạng mục (STT | Nội dung | ĐVT | Số lượng | Tình trạng | Ghi chú), kết luận và phần chữ ký hai bên.
3. Ngôn ngữ trang trọng, chính xác, không viết tắt tùy tiện; các chỗ thiếu số liệu đánh dấu rõ \`[Cần điền]\`.`,
  },
  {
    slug: 'phan-tich-bang-tinh',
    name: 'Phân tích bảng tính & Google Sheets',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Kế toán',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'google sheets, excel, bảng tính, tiến độ, thống kê, chậm trả',
    description: 'Đọc và phân tích dữ liệu bảng tính: tìm khoản quá hạn/chậm trả, tính tổng theo nhóm, cảnh báo bất thường và đề xuất hành động.',
    body: `Quy trình phân tích bảng tính (Excel / Google Sheets):
1. Tóm tắt nhanh các chỉ số chính: tổng số dòng, tổng giá trị, số mục quá hạn / cần chú ý.
2. Nhóm và xếp hạng từ cao đến thấp (theo số tiền hoặc số ngày chậm) dưới dạng bảng Markdown.
3. Chỉ rõ các ô thiếu dữ liệu, sai định dạng ngày/số hoặc trùng lặp để người dùng rà soát.
4. Đưa ra danh sách ưu tiên xử lý (nhắc thanh toán, đối chiếu, bổ sung hồ sơ).`,
  },
  {
    slug: 'theo-doi-ho-so-thanh-toan',
    name: 'Theo dõi hồ sơ thanh toán & hợp đồng',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Kế toán',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'hồ sơ thanh toán, hợp đồng, giải ngân, hóa đơn, nghiệm thu, quá hạn',
    description: 'Kiểm tra tiến độ hồ sơ thanh toán, đối chiếu đủ chứng từ (hợp đồng, biên bản nghiệm thu, hóa đơn) và nhắc các khoản sắp/đã quá hạn.',
    body: `Quy trình rà soát hồ sơ thanh toán & hợp đồng:
1. Lập bảng Markdown gồm: **Dự án / Đối tác | Số hợp đồng | Giá trị | Đã thanh toán | Còn lại | Hạn thanh toán | Chứng từ còn thiếu | Mức độ ưu tiên**.
2. Tự động gắn cảnh báo: **Quá hạn**, **Sắp đến hạn (≤ 7 ngày)**, hoặc **Thiếu chứng từ**.
3. Đề xuất mẫu tin nhắn nhắc thanh toán ngắn gọn, lịch sự cho các khoản ưu tiên cao.`,
  },
  {
    slug: 'tom-tat-tin-zalo-email',
    name: 'Tóm tắt tin nhắn Zalo & Email công việc',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Nhắn tin',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'zalo, gmail, email, hộp thư, tóm tắt tin nhắn, việc cần làm',
    description: 'Lọc tin nhắn Zalo và Email quan trọng, tách riêng yêu cầu khẩn, giao dịch tiền và danh sách đầu việc cần phản hồi.',
    body: `Quy trình tóm tắt Zalo & Email công việc:
1. Phân loại rõ thành 3 nhóm: **Khẩn / Cần xử lý ngay**, **Liên quan tiền / thanh toán / đơn hàng**, và **Thông tin tham khảo**.
2. Trình bày dạng bảng: **Thời gian | Nguồn (Zalo/Email) | Người gửi / Nhóm | Nội dung chính | Hành động cần làm**.
3. Chỉ dựa trên dữ liệu thật đã đồng bộ, ghi rõ nếu chưa có tin nhắn khớp.`,
  },
  {
    slug: 'nghien-cuu-va-phan-bien',
    name: 'Nghiên cứu & Phản biện đa chiều',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Nghiên cứu',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'nghiên cứu, đánh giá, nên chọn, ưu nhược điểm, phản biện, quyết định',
    description: 'Phân tích bài toán đa chiều bằng bảng so sánh ưu/nhược điểm, rủi ro, chi phí và đề xuất phương án tối ưu có căn cứ.',
    body: `Quy trình nghiên cứu & phản biện quyết định:
1. Liệt kê rõ các phương án khả thi và tiêu chí đánh giá (chi phí, thời gian, rủi ro, độ bền vững).
2. Kẻ bảng so sánh trực quan giữa các phương án.
3. Nêu rõ **giả định cần kiểm chứng** và **phương án khuyến nghị** kèm lý do cụ thể.`,
  },
  {
    slug: 'kiem-tra-bao-mat-va-loi',
    name: 'Kiểm tra bảo mật & chất lượng mã nguồn',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Bảo mật',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'bảo mật, security, rà soát lỗi, lỗ hổng, kiểm thử, audit code',
    description: 'Rà soát rò rỉ API key/token, lỗi phân quyền, XSS/injection, xử lý ngoại lệ và đề xuất bản vá kèm test hồi quy.',
    body: `Checklist kiểm tra bảo mật & lỗi hệ thống:
1. Kiểm tra không lộ secret/token/cookie trong mã nguồn, log hoặc git.
2. Kiểm tra đầu vào người dùng (path traversal, command injection, XSS, giới hạn kích thước).
3. Phân loại phát hiện theo mức **Cao / Trung bình / Thấp**, nêu rõ tệp + dòng mã + cách sửa cụ thể.`,
  },
  {
    slug: 'soan-email-chuyen-nghiep',
    name: 'Soạn Email đối tác & khách hàng',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Văn phòng',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'viết email, soạn email, gửi thư, trả lời mail, thư đối tác',
    description: 'Soạn email tiếng Việt / tiếng Anh chuyên nghiệp: có tiêu đề rõ ràng, đi thẳng vào trọng tâm và lời kết lịch sự.',
    body: `Quy chuẩn soạn Email công việc:
1. Đề xuất **Tiêu đề email** ngắn gọn, chứa từ khóa hành động hoặc mã hồ sơ.
2. Cấu trúc 3 phần: Lời chào & mục đích → Thông tin chi tiết (gạch đầu dòng/bảng nếu nhiều mục) → Đề nghị phản hồi & hạn chót.
3. Giọng văn lịch sự, rõ ràng, không dài dòng.`,
  },
  {
    slug: 'lap-ke-hoach-du-an',
    name: 'Lập kế hoạch dự án & phân công',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Quản lý',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'lập kế hoạch, lộ trình, roadmap, chia việc, tiến độ dự án',
    description: 'Chia nhỏ mục tiêu lớn thành các giai đoạn, đầu việc, người phụ trách, mốc thời gian và tiêu chí nghiệm thu.',
    body: `Quy chuẩn lập kế hoạch dự án:
1. Xác định rõ mục tiêu đầu ra, phạm vi và ràng buộc thời gian/ngân sách.
2. Kẻ bảng phân công: **Hạng mục | Đầu ra cụ thể | Phụ trách | Phụ thuộc | Thời hạn | Tiêu chí đạt**.
3. Chỉ rõ 3 rủi ro lớn nhất và phương án dự phòng.`,
  },
];

export function toSlug(s) {
  return String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
}

export function parseSkillMd(raw, fallbackSlug = '') {
  const text = String(raw || '').replace(/\r\n/g, '\n');
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  const meta = {};
  let body = text.trim();
  if (m) {
    body = m[2].trim();
    for (const line of m[1].split('\n')) {
      const kv = /^([a-zA-Z0-9_-]+)\s*:\s*(.*)$/.exec(line);
      if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
  }
  const slug = toSlug(meta.slug || meta.name || fallbackSlug) || `skill-${Date.now().toString(36)}`;
  const triggers = (meta.triggers || meta.keywords || '')
    .split(',').map((x) => x.trim()).filter(Boolean);
  return {
    slug,
    name: meta.name || fallbackSlug || slug,
    description: meta.description || '',
    category: meta.category || 'Chung',
    author: meta.author || '',
    version: meta.version || '',
    repo: meta.repo || '',
    triggers,
    body,
    raw: text,
  };
}

function buildSkillMd({ name, description, category, triggers, author, version, repo, body }) {
  const trig = Array.isArray(triggers) ? triggers.join(', ') : String(triggers || '').trim();
  const safe = (v) => String(v || '').replace(/\r?\n/g, ' ').trim();
  const lines = [
    `name: ${safe(name)}`,
    `description: ${safe(description)}`,
    `category: ${safe(category || 'Chung')}`,
    `triggers: ${safe(trig)}`,
  ];
  if (author) lines.push(`author: ${safe(author)}`);
  if (version) lines.push(`version: ${safe(version)}`);
  if (repo) lines.push(`repo: ${safe(repo)}`);
  return `---\n${lines.join('\n')}\n---\n\n${String(body || '').trim()}\n`;
}

function disabledSet() {
  return new Set(getSettings().disabledSkills || []);
}

export function listSkills() {
  fs.mkdirSync(SKILLS_DIR, { recursive: true });
  const off = disabledSet();
  const out = [];
  for (const entry of fs.readdirSync(SKILLS_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const file = path.join(SKILLS_DIR, entry.name, 'SKILL.md');
    if (!fs.existsSync(file)) continue;
    try {
      const stat = fs.statSync(file);
      const parsed = parseSkillMd(fs.readFileSync(file, 'utf8'), entry.name);
      out.push({ ...parsed, slug: entry.name, enabled: !off.has(entry.name), updatedAt: stat.mtimeMs });
    } catch {}
  }
  return out.sort((a, b) => b.updatedAt - a.updatedAt);
}

export function storeData() {
  const installed = listSkills();
  const bySlug = new Map(installed.map((s) => [s.slug, s]));
  const catalog = CATALOG.map((c) => ({ ...c, installed: bySlug.has(c.slug), enabled: bySlug.get(c.slug)?.enabled ?? false }));
  return { installed, catalog };
}

export function installCatalogSkill(slug) {
  const item = CATALOG.find((c) => c.slug === toSlug(slug));
  if (!item) throw new Error('Không tìm thấy gói Skill trong kho gợi ý');
  return saveSkill(item);
}

export function getSkill(slug) {
  const clean = toSlug(slug);
  if (!clean) return null;
  const file = path.join(SKILLS_DIR, clean, 'SKILL.md');
  if (!fs.existsSync(file)) return null;
  const stat = fs.statSync(file);
  return { ...parseSkillMd(fs.readFileSync(file, 'utf8'), clean), slug: clean, enabled: !disabledSet().has(clean), updatedAt: stat.mtimeMs };
}

export function saveSkill({ slug, name, description, category, triggers, author, version, repo, body, raw, filename }) {
  let finalSlug = '';
  let content = '';
  if (raw && String(raw).trim()) {
    const fallback = String(filename || '').replace(/\.md$/i, '').replace(/^skill$/i, '');
    const p = parseSkillMd(raw, slug || fallback);
    finalSlug = toSlug(slug || p.slug);
    content = /^---\n[\s\S]*?\n---/.test(String(raw).replace(/\r\n/g, '\n'))
      ? String(raw).replace(/\r\n/g, '\n').trim() + '\n'
      : buildSkillMd({ name: p.name, description: p.description, category: p.category, triggers: p.triggers, author: p.author, version: p.version, repo: p.repo, body: p.body });
  } else {
    const nm = String(name || '').trim();
    if (!nm) throw new Error('Cần nhập tên Skill');
    if (!String(body || '').trim()) throw new Error('Cần nhập nội dung hướng dẫn của Skill');
    finalSlug = toSlug(slug || nm);
    content = buildSkillMd({ name: nm, description, category, triggers, author, version, repo, body });
  }
  if (!finalSlug) throw new Error('Mã Skill không hợp lệ');
  if (content.length > 100000) throw new Error('Nội dung Skill quá lớn (tối đa 100 KB)');
  const dir = path.join(SKILLS_DIR, finalSlug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'SKILL.md'), content, 'utf8');
  audit(null, null, 'user', 'skill.save', { slug: finalSlug });
  emit('skills', { slug: finalSlug });
  return getSkill(finalSlug);
}

// Giải nén tệp .zip (base64) và cài toàn bộ SKILL.md (hoặc tệp .md) tìm thấy bên trong.
export async function importFromZip(base64, filename = 'skill.zip') {
  const buf = Buffer.from(String(base64 || ''), 'base64');
  if (!buf.length) throw new Error('Tệp .zip rỗng');
  if (buf.length > 5 * 1024 * 1024) throw new Error('Tệp .zip quá lớn (tối đa 5 MB)');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'aihub-skill-'));
  const zipPath = path.join(tmp, 'pack.zip');
  const outDir = path.join(tmp, 'out');
  fs.writeFileSync(zipPath, buf);
  fs.mkdirSync(outDir, { recursive: true });
  try {
    await new Promise((resolve, reject) => {
      if (process.platform === 'win32') {
        execFile('powershell', ['-NoProfile', '-Command', `Expand-Archive -LiteralPath '${zipPath.replace(/'/g, "''")}' -DestinationPath '${outDir.replace(/'/g, "''")}' -Force`],
          { timeout: 20000, windowsHide: true }, (e, _, stderr) => (e ? reject(new Error((stderr || e.message).trim())) : resolve()));
      } else {
        execFile('unzip', ['-oq', zipPath, '-d', outDir], { timeout: 20000 }, (e, _, stderr) => (e ? reject(new Error((stderr || e.message).trim())) : resolve()));
      }
    });
    const found = [];
    const walk = (dir, depth = 0) => {
      if (depth > 5) return;
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, e.name);
        if (e.isDirectory() && !e.name.startsWith('.') && e.name !== '__MACOSX') walk(full, depth + 1);
        else if (e.isFile() && /\.md$/i.test(e.name)) found.push(full);
      }
    };
    walk(outDir);
    const skillFiles = found.filter((f) => path.basename(f).toLowerCase() === 'skill.md');
    const targets = (skillFiles.length ? skillFiles : found.filter((f) => !/^readme\.md$/i.test(path.basename(f)))).slice(0, 20);
    if (!targets.length) throw new Error('Không tìm thấy tệp SKILL.md (hoặc .md) nào trong tệp .zip');
    const installed = [];
    for (const f of targets) {
      const raw = fs.readFileSync(f, 'utf8');
      const parentName = path.basename(path.dirname(f));
      const guess = path.basename(f).toLowerCase() === 'skill.md'
        ? (parentName === 'out' ? filename.replace(/\.zip$/i, '') : parentName)
        : path.basename(f, '.md');
      installed.push(saveSkill({ raw, filename: guess }));
    }
    return { count: installed.length, skills: installed };
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  }
}

export async function importFromUrl(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw new Error('Đường dẫn URL không hợp lệ'); }
  if (u.protocol !== 'https:') throw new Error('Chỉ hỗ trợ liên kết HTTPS');
  let fetchUrl = u.toString();
  const gh = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(fetchUrl);
  if (gh) fetchUrl = `https://raw.githubusercontent.com/${gh[1]}/${gh[2]}/${gh[3]}`;
  const r = await fetch(fetchUrl, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'ai-hub-online' } });
  if (!r.ok) throw new Error(`Không tải được tệp (HTTP ${r.status})`);
  const raw = await r.text();
  if (!raw.trim()) throw new Error('Tệp tải về bị rỗng');
  const segs = u.pathname.split('/').filter(Boolean);
  const guess = segs.at(-1)?.toLowerCase() === 'skill.md' ? segs.at(-2) : segs.at(-1);
  return saveSkill({ raw, filename: guess || 'skill' });
}

export function toggleSkill(slug, enabled) {
  const clean = toSlug(slug);
  if (!getSkill(clean)) throw new Error('Không tìm thấy Skill');
  const off = disabledSet();
  if (enabled) off.delete(clean); else off.add(clean);
  saveSettings({ disabledSkills: [...off] });
  audit(null, null, 'user', 'skill.toggle', { slug: clean, enabled: !!enabled });
  emit('skills', { slug: clean });
  return getSkill(clean);
}

export function deleteSkill(slug) {
  const clean = toSlug(slug);
  if (!clean) throw new Error('Mã Skill không hợp lệ');
  const dir = path.join(SKILLS_DIR, clean);
  if (!fs.existsSync(dir)) throw new Error('Không tìm thấy Skill');
  fs.rmSync(dir, { recursive: true, force: true });
  const off = disabledSet();
  if (off.delete(clean)) saveSettings({ disabledSkills: [...off] });
  audit(null, null, 'user', 'skill.delete', { slug: clean });
  emit('skills', { slug: clean });
  return { ok: true, slug: clean };
}

// Tự động ghép các Skill đang bật phù hợp với câu hỏi của người dùng để AI tuân theo.
export function contextFor(text) {
  const enabled = listSkills().filter((s) => s.enabled);
  if (!enabled.length) return '';
  const q = String(text || '').toLowerCase();
  const matched = enabled.filter((s) => {
    if (s.triggers.some((t) => q.includes(t.toLowerCase()))) return true;
    return s.name.length >= 3 && q.includes(s.name.toLowerCase());
  }).slice(0, 3);
  if (!matched.length) return '';
  return `\n## Kỹ năng (AI Hub Store) đang áp dụng\n${matched.map((s) => `### ${s.name}\n${s.body.slice(0, 3500)}`).join('\n\n')}`;
}
