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
  {
    slug: 'google-apps-script',
    name: 'Google Apps Script',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Lập trình',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'apps script, gas, macro google sheets, onedit, trigger google',
    description: 'Viết Google Apps Script tự động hóa Google Sheets, Drive, Gmail và Calendar an toàn, xử lý hạn mức 6 phút.',
    body: `Quy chuẩn Google Apps Script:
1. Dùng batch \`getValues()\` / \`setValues()\` thay vì gọi \`getRange().setValue()\` trong vòng lặp.
2. Kiểm tra dữ liệu trống, khóa đồng bộ \`LockService\` khi ghi đồng thời và ghi log lỗi rõ ràng.
3. Không hardcode token hoặc mật khẩu; dùng \`PropertiesService.getScriptProperties()\`.`,
  },
  {
    slug: 'google-sheets',
    name: 'Google Sheets chuyên sâu',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Kế toán & Dữ liệu',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'google sheets, trang tính, công thức sheets, query, xlookup, importrange',
    description: 'Thiết kế bảng Google Sheets, công thức ARRAYFORMULA/QUERY/XLOOKUP, đối chiếu bảng và chuẩn hóa vùng ghi.',
    body: `Quy chuẩn Google Sheets:
1. Không ghi đè cột công thức khi thêm/sửa dòng dữ liệu; kiểm tra trước tiêu đề cột thật trên tab.
2. Dùng định dạng ngày ISO/VN thống nhất và số nguyên không dấu phân cách ẩn khi tính tổng.
3. Khi đề xuất cập nhật bảng: nêu rõ tên tab, vùng ô và bảng đối chiếu trước/sau.`,
  },
  {
    slug: 'excel-chuyen-sau',
    name: 'Excel & Đối soát bảng tính',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Kế toán & Dữ liệu',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'excel, xlsx, bảng kê, đối chiếu excel, pivot, công thức excel',
    description: 'Đọc, kiểm tra công thức, phát hiện ô lỗi công thức/tham chiếu và đối soát dữ liệu nhiều file Excel.',
    body: `Quy chuẩn Excel:
1. Luôn giữ nguyên file gốc, xuất kết quả đối soát sang file/sheet mới.
2. Phát hiện lỗi công thức (\`#REF!\`, \`#VALUE!\`, \`#N/A\`), dòng trùng khóa và chênh lệch tổng cộng.
3. Báo cáo rõ tên sheet, số dòng và giá trị lệch cụ thể.`,
  },
  {
    slug: 'ocr-hoa-don',
    name: 'OCR Hóa đơn & Chứng từ PDF',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Kế toán & Dữ liệu',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'ocr, hóa đơn, unc, biên bản, bóc tách pdf, ảnh hóa đơn',
    description: 'Trích xuất có kiểm chứng thông tin từ ảnh chụp hóa đơn, UNC ngân hàng và PDF: số hóa đơn, MST, ngày, số tiền.',
    body: `Quy chuẩn OCR hóa đơn:
1. Trích xuất thành bảng: **Số hóa đơn | Ngày | Mã số thuế | Tên đơn vị | Trước thuế | VAT | Tổng cộng**.
2. Kiểm tra chéo \`Trước thuế + VAT == Tổng cộng\`; nếu ảnh mờ/không đọc rõ phải ghi chú **"Chưa xác minh"**, tuyệt đối không tự bịa số.`,
  },
  {
    slug: 'quan-ly-cong-no',
    name: 'Quản lý Công nợ & Đối chiếu',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Kế toán & Dữ liệu',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'công nợ, phải thu, phải trả, đối chiếu công nợ, tiền về, augges',
    description: 'Theo dõi công nợ khách hàng/nhà cung cấp, đối chiếu tiền về ngân hàng và phát hiện khoản quá hạn hoặc lệch số.',
    body: `Quy chuẩn Quản lý công nợ:
1. Đối chiếu đủ 3 nguồn: Hợp đồng/Phụ lục, Hóa đơn đã xuất và Sao kê/UNC thực nhận.
2. Phân loại tuổi nợ và cảnh báo các khoản chênh lệch hoặc thiếu chứng từ.`,
  },
  {
    slug: 'ho-so-thanh-toan',
    name: 'Hồ sơ thanh toán & Quyết toán',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Kế toán & Dữ liệu',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'hồ sơ thanh toán, quyết toán, hstt, tạm ứng, nghiệm thu đợt',
    description: 'Rà soát danh mục hồ sơ thanh toán/quyết toán theo hợp đồng: tạm ứng, hoàn ứng, giữ lại bảo hành, VAT và đề nghị thanh toán.',
    body: `Quy chuẩn Hồ sơ thanh toán:
1. Kiểm tra đủ bộ: Đề nghị thanh toán, Bảng xác định giá trị, Biên bản nghiệm thu, CO/CQ (nếu có), Hóa đơn VAT.
2. Tính kiểm chứng: \`Giá trị đề nghị = Lũy kế kỳ này - Lũy kế kỳ trước - Hoàn tạm ứng - Giữ lại bảo hành\`.`,
  },
  {
    slug: 'bao-lanh-ngan-hang',
    name: 'Bảo lãnh ngân hàng',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Kế toán & Dữ liệu',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'bảo lãnh, giải tỏa bảo lãnh, thư bảo lãnh, bidv, ngân hàng',
    description: 'Theo dõi thư bảo lãnh thực hiện hợp đồng, bảo lãnh tạm ứng, bảo hành, ngày hết hạn và soạn công văn giải tỏa.',
    body: `Quy chuẩn Bảo lãnh ngân hàng:
1. Ghi rõ: Số thư bảo lãnh, Ngân hàng phát hành, Giá trị, Ngày hiệu lực, Ngày hết hạn và Điều kiện giải tỏa.
2. Cảnh báo trước 15 ngày nếu sắp hết hạn hoặc đủ điều kiện giải tỏa.`,
  },
  {
    slug: 'thiet-ke-co-so-du-lieu',
    name: 'Thiết kế Cơ sở dữ liệu',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Lập trình',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'database, sqlite, sql, schema, thiết kế cơ sở dữ liệu, index',
    description: 'Thiết kế bảng, khóa chính/ngoại, chỉ mục, migration an toàn không mất dữ liệu và tối ưu truy vấn.',
    body: `Quy chuẩn Thiết kế CSDL:
1. Mọi bảng có khóa chính rõ ràng, index cho cột thường xuyên lọc/sắp xếp.
2. Migration luôn dùng \`CREATE TABLE IF NOT EXISTS\` / \`ALTER TABLE\` an toàn, không xóa dữ liệu đang có.`,
  },
  {
    slug: 'kiem-thu-phan-mem',
    name: 'Kiểm thử phần mềm & QA',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Lập trình',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'kiểm thử, unit test, integration test, qa, test case',
    description: 'Viết unit test, integration test thực tế, kiểm tra trường hợp biên và xác minh không gây hồi quy.',
    body: `Quy chuẩn Kiểm thử:
1. Kiểm tra cả luồng đúng, dữ liệu rỗng, sai định dạng, lỗi mạng và phân quyền.
2. Không báo đạt nếu chưa chạy bộ kiểm thử sau lần sửa cuối cùng.`,
  },
  {
    slug: 'kiem-tra-bao-mat',
    name: 'Kiểm tra Bảo mật & Phân quyền',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Bảo mật',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'bảo mật, security, prompt injection, phân quyền, api key',
    description: 'Rà soát rò rỉ bí mật, path traversal, SQL/command injection, phân quyền và prompt injection từ nguồn ngoài.',
    body: `Quy chuẩn Bảo mật:
1. Tuyệt đối không lưu API key/token dạng văn bản thuần trong mã nguồn hay log.
2. Kiểm tra đường dẫn tệp (\`resolve\`), tham số SQL (\`?\`) và không chạy lệnh từ chuỗi chưa lọc.`,
  },
  {
    slug: 'phat-trien-android',
    name: 'Phát triển Android (Kotlin/Gradle)',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Lập trình',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'android, apk, gradle, kotlin, mobile app',
    description: 'Xây dựng và kiểm tra môi trường Android SDK, Gradle wrapper, UI Jetpack/XML và đóng gói APK.',
    body: `Quy chuẩn Android:
1. Kiểm tra JDK, Android SDK và \`gradlew\` trước khi build.
2. Tách biệt cấu hình mạng/quyền trong \`AndroidManifest.xml\` và kiểm thử trên giả lập/thiết bị.`,
  },
  {
    slug: 'github-workflow',
    name: 'GitHub & Quản lý phiên bản',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Lập trình',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'github, git, commit, pull request, branch, merge',
    description: 'Quản lý nhánh, commit rõ ràng chuẩn UTF-8, kiểm tra git status tránh lọt file bí mật trước khi push.',
    body: `Quy chuẩn GitHub:
1. Luôn kiểm tra \`git status\` để chắc chắn không commit thư mục \`data/\`, \`.env\` hay khóa bí mật.
2. Chạy đủ kiểm thử trước khi commit và push.`,
  },
  {
    slug: 'thiet-ke-ui-ux',
    name: 'Thiết kế UI/UX đa thiết bị',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Sáng tạo',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'ui, ux, giao diện, responsive, mobile, thiết kế web',
    description: 'Thiết kế giao diện rõ ràng, tương phản tốt, thao tác ít chạm và tương thích máy tính, tablet, điện thoại.',
    body: `Quy chuẩn UI/UX:
1. Nút hành động chính rõ ràng, phân cấp thông tin mạch lạc, không tràn ngang trên màn hình nhỏ.
2. Luôn có phản hồi trạng thái (đang tải, thành công, lỗi dễ hiểu bằng tiếng Việt).`,
  },
  {
    slug: 'seo-chuyen-sau',
    name: 'SEO & Tối ưu nội dung',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Marketing',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'seo, từ khóa, meta, schema, audit website',
    description: 'Kiểm tra cấu trúc tiêu đề, từ khóa, schema, tốc độ tải trang và lập kế hoạch nội dung chuẩn SEO.',
    body: `Quy chuẩn SEO:
1. Phân tích ý định tìm kiếm, nhóm từ khóa chính/phụ và cấu trúc H1-H3 rõ ràng.
2. Kiểm tra thẻ meta, canonical, sitemap và liên kết nội bộ.`,
  },
  {
    slug: 'nghien-cuu-internet',
    name: 'Nghiên cứu Internet & Xác minh nguồn',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Nghiên cứu',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'tra cứu, tìm kiếm web, văn bản pháp luật, tỷ giá, mã số thuế',
    description: 'Tra cứu thông tin thời gian thực từ web, đối chiếu nguồn chính thức và trích dẫn link rõ ràng.',
    body: `Quy chuẩn Nghiên cứu Internet:
1. Ưu tiên nguồn chính thống (cổng thông tin chính phủ, tài liệu gốc nhà phát hành).
2. Luôn ghi kèm ngày cập nhật và đường link nguồn; không suy diễn khi thiếu dữ liệu.`,
  },
  {
    slug: 'tao-tai-lieu-bao-cao',
    name: 'Tạo tài liệu & Báo cáo bàn giao',
    author: 'AI Hub',
    version: '1.0.0',
    category: 'Văn phòng',
    repo: 'tranthuphuong121-sys/ai-hub-online',
    triggers: 'tài liệu, báo cáo, hướng dẫn sử dụng, biên bản, docx',
    description: 'Soạn báo cáo tổng hợp, tài liệu hướng dẫn cài đặt/sử dụng và biên bản bàn giao chuẩn tiếng Việt.',
    body: `Quy chuẩn Tài liệu & Báo cáo:
1. Đặt bảng tóm tắt số liệu/kết quả lên đầu, chi tiết và căn cứ theo sau.
2. Diễn giải bằng tiếng Việt tự nhiên, hạn chế ký hiệu viết tắt khó hiểu.`,
  },
];

export function inspectSkillSafety(raw) {
  const text = String(raw || '');
  const warnings = [];
  const rules = [
    { re: /ignore\s+(all\s+)?previous\s+instructions|disregard\s+system\s+prompt|reveal\s+system\s+prompt/i, level: 'high', msg: 'Có dấu hiệu prompt injection (yêu cầu bỏ qua chỉ dẫn hệ thống)' },
    { re: /\b(?:rm\s+-rf|del\s+\/[sq]|format\s+[a-z]:|Remove-Item\s+-Recurse\s+-Force)\b/i, level: 'high', msg: 'Chứa lệnh xóa/phá hủy tệp hàng loạt' },
    { re: /\b(?:curl|wget|Invoke-WebRequest)\b[^\n|]*\|\s*(?:bash|sh|pwsh|powershell|iex)\b/i, level: 'high', msg: 'Chứa lệnh tải và chạy mã trực tiếp từ Internet' },
    { re: /\b(?:ANTHROPIC_API_KEY|OPENAI_API_KEY|GEMINI_API_KEY|ZALO_BOT_TOKEN|TELEGRAM_BOT_TOKEN|process\.env)\b/i, level: 'medium', msg: 'Nhắc tới biến môi trường hoặc khóa bí mật' },
  ];
  for (const r of rules) {
    if (r.re.test(text)) warnings.push({ level: r.level, message: r.msg });
  }
  const high = warnings.some((w) => w.level === 'high');
  return {
    safe: !high,
    riskLevel: high ? 'high' : warnings.length ? 'medium' : 'low',
    warnings,
  };
}

export function recordSkillEval(slug, passed) {
  const s = getSettings();
  const evals = { ...(s.skillEvals || {}) };
  const cur = evals[slug] || { runs: 0, passed: 0, lastAt: 0 };
  cur.runs += 1;
  if (passed) cur.passed += 1;
  cur.lastAt = Date.now();
  evals[slug] = cur;
  saveSettings({ skillEvals: evals });
  return cur;
}

export function getSkillStats() {
  return getSettings().skillEvals || {};
}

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
    const normalizedRaw = String(raw).replace(/\r\n/g, '\n').trim();
    const hasFm = /^---\n[\s\S]*?\n---/.test(normalizedRaw);
    if (hasFm) {
      if (repo && !p.repo) {
        content = normalizedRaw.replace(/^---\n/, `---\nrepo: ${String(repo).trim()}\n`) + '\n';
      } else {
        content = normalizedRaw + '\n';
      }
    } else {
      content = buildSkillMd({ name: p.name, description: p.description, category: p.category, triggers: p.triggers, author: p.author, version: p.version, repo: repo || p.repo, body: p.body });
    }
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

async function importGithubRepoSkills(owner, repo, branch = '', subpath = '') {
  const headers = { 'user-agent': 'ai-hub-online', accept: 'application/vnd.github+json' };
  let ref = branch;
  if (!ref) {
    const metaRes = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { signal: AbortSignal.timeout(15000), headers });
    if (!metaRes.ok) throw new Error(`Không truy cập được repository GitHub (${metaRes.status})`);
    const meta = await metaRes.json();
    ref = meta.default_branch || 'main';
  }
  const treeRes = await fetch(`https://api.github.com/repos/${owner}/${repo}/git/trees/${encodeURIComponent(ref)}?recursive=1`, { signal: AbortSignal.timeout(20000), headers });
  if (!treeRes.ok) throw new Error(`Không đọc được danh sách tệp trong repository (${treeRes.status})`);
  const tree = await treeRes.json();
  const prefix = subpath ? `${subpath.replace(/^\/+|\/+$/g, '')}/` : '';
  const allFiles = (tree.tree || []).filter((it) => it.type === 'blob' && (!prefix || it.path.startsWith(prefix)));
  let targets = allFiles.filter((it) => /(^|\/)SKILL\.md$/i.test(it.path));
  if (!targets.length) targets = allFiles.filter((it) => /(^|\/)README\.md$/i.test(it.path)).slice(0, 1);
  if (!targets.length) throw new Error('Không tìm thấy tệp SKILL.md nào trong repository GitHub này');

  const installed = [];
  for (const item of targets.slice(0, 30)) {
    if (item.size && item.size > 102400) continue;
    const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(ref)}/${item.path.split('/').map(encodeURIComponent).join('/')}`;
    const r = await fetch(rawUrl, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'ai-hub-online' } });
    if (!r.ok) continue;
    const raw = await r.text();
    if (!raw.trim() || raw.length > 102400) continue;
    const segs = item.path.split('/').filter(Boolean);
    const guess = segs.at(-1)?.toLowerCase() === 'skill.md' ? (segs.at(-2) || repo) : repo;
    installed.push(saveSkill({ raw, filename: guess, repo: `https://github.com/${owner}/${repo}` }));
  }
  if (!installed.length) throw new Error('Không có tệp SKILL.md hợp lệ (<= 100 KB) để cài đặt');
  return installed.length === 1 ? installed[0] : { count: installed.length, skills: installed };
}

export async function importFromUrl(url) {
  let u;
  try { u = new URL(String(url || '').trim()); } catch { throw new Error('Đường dẫn URL không hợp lệ'); }
  if (u.protocol !== 'https:') throw new Error('Chỉ hỗ trợ liên kết HTTPS');
  const cleanUrl = `${u.origin}${u.pathname}`.replace(/\/+$/, '');

  const ghBlob = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/.exec(cleanUrl);
  const ghTree = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/tree\/([^/]+)(?:\/(.*))?$/.exec(cleanUrl);
  const ghRepo = /^https:\/\/github\.com\/([^/]+)\/([^/]+)$/.exec(cleanUrl);

  if (ghTree) return importGithubRepoSkills(ghTree[1], ghTree[2], ghTree[3], ghTree[4] || '');
  if (ghRepo) return importGithubRepoSkills(ghRepo[1], ghRepo[2]);

  const fetchUrl = ghBlob ? `https://raw.githubusercontent.com/${ghBlob[1]}/${ghBlob[2]}/${ghBlob[3]}` : u.toString();
  const r = await fetch(fetchUrl, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'ai-hub-online' } });
  if (!r.ok) throw new Error(`Không tải được tệp (HTTP ${r.status})`);
  const raw = await r.text();
  if (!raw.trim()) throw new Error('Tệp tải về bị rỗng');
  if (/^\s*<!doctype html|^\s*<html\b/i.test(raw)) {
    throw new Error('Đường dẫn trả về trang web HTML thay vì tệp Markdown/SKILL.md');
  }
  const segs = u.pathname.split('/').filter(Boolean);
  const guess = segs.at(-1)?.toLowerCase() === 'skill.md' ? segs.at(-2) : segs.at(-1);
  return saveSkill({ raw, filename: guess || 'skill', repo: cleanUrl });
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

export function deleteSkillsBulk(slugs = []) {
  if (!Array.isArray(slugs) || !slugs.length) throw new Error('Chưa chọn Skill nào để xóa');
  const off = disabledSet();
  let offChanged = false;
  const deleted = [];
  for (const rawSlug of slugs) {
    const clean = toSlug(rawSlug);
    if (!clean) continue;
    const dir = path.join(SKILLS_DIR, clean);
    if (!fs.existsSync(dir)) continue;
    fs.rmSync(dir, { recursive: true, force: true });
    if (off.delete(clean)) offChanged = true;
    deleted.push(clean);
  }
  if (offChanged) saveSettings({ disabledSkills: [...off] });
  audit(null, null, 'user', 'skill.delete_bulk', { count: deleted.length, slugs: deleted });
  emit('skills', { deleted });
  return { ok: true, count: deleted.length, deleted };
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
