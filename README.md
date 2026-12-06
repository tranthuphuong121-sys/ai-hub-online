# AI Hub Online — Hệ thống đa AI tự quản lý

Người dùng giao **mục tiêu**; đội AI (ChatGPT, Claude, Gemini, Antigravity và các AI bổ sung sau này) tự phân tích, tự bầu trưởng nhóm và giám sát, tự chia việc, thực hiện song song, kiểm tra chéo, phản biện có trọng tài, tự sửa lỗi trong giới hạn, nghiệm thu và bàn giao báo cáo.

## Kết nối AI — chỉ dùng phương thức chính thức

| Thành viên | Phương thức | Tài khoản | Chi phí |
|---|---|---|---|
| ChatGPT | Codex CLI (`codex exec`) | Đăng nhập tài khoản ChatGPT | Theo gói thuê bao |
| Claude | Claude Code CLI (`claude -p`) | Đăng nhập tài khoản Claude Pro/Max | Theo gói thuê bao |
| Gemini | Gemini CLI (`gemini -p`) | Đăng nhập tài khoản Google | Theo gói/miễn phí |
| Antigravity | **Bán tự động**: chưa có giao diện tự động hóa chính thức. Hub tạo phiếu bàn giao, bạn giao cho Antigravity, rồi dán kết quả | — | — |
| Claude / OpenAI / Gemini API | API (tùy chọn) | API key | Có tính phí, chỉ dùng khi dự án có ngân sách API > 0 |

- Các CLI chạy với biến môi trường API key bị loại bỏ, nên **không tự phát sinh chi phí API**.
- Hub **không giả lập** AI. AI nào chưa đăng nhập sẽ hiện "Lỗi kết nối" kèm hướng dẫn, và nhiệm vụ được chuyển cho AI khác hoặc sang chế độ bán tự động.
- Hub không tự động hóa giao diện web chat của các hãng (việc đó vi phạm điều khoản sử dụng).

## Cài đặt và chạy

Yêu cầu: Node.js ≥ 22.13, Git.

```powershell
npm install
npm install -g @anthropic-ai/claude-code @openai/codex @google/gemini-cli
```

Đăng nhập từng CLI một lần (bạn tự nhập thông tin đăng nhập):

```powershell
claude        # gõ /login
codex login
gemini        # chọn "Login with Google"
```

Chạy Hub:

```powershell
npm start
```

Mở `http://localhost:4321` và nhập **mã truy cập** in ra màn hình (lưu ở `data/access-token.txt`). Vào **Đội AI** → bấm **Kiểm tra kết nối** cho từng AI.

Truy cập từ điện thoại trong cùng mạng LAN:

```powershell
$env:HOST = '0.0.0.0'; npm start
```

## Giao diện Cozy Cartoon 2D

Giao diện được vẽ tay bằng SVG và CSS: giấy kem, gỗ, cây xanh. Không dùng 3D, pixel art hay emoji.

- **Văn phòng AI** (trang chủ) là một tòa nhà nhiều phòng: Giám đốc, Họp, Lập trình, Sáng tạo, Nghiên cứu, Kiểm thử, Thư viện tri thức, Phòng nghỉ. Khi bạn thêm AI, văn phòng tự mở rộng chỗ ngồi.
  - Vị trí và tư thế nhân vật lấy từ **lời gọi AI đang thật sự chạy**:
    - lập kế hoạch → phòng giám đốc
    - phản biện, phân xử, hội đồng → phòng họp
    - thực hiện → phòng theo kỹ năng chính của nhiệm vụ
    - kiểm tra → phòng kiểm thử
    - rảnh → phòng nghỉ
    - hết hạn mức → ngủ ở phòng nghỉ
    - chờ bạn bàn giao → cầm phiếu đứng chờ
  - AI chưa kết nối không xuất hiện trong phòng. Tên của AI đó được ghi ở bảng "Vắng mặt".
  - Đèn bàn chỉ sáng khi có AI đang làm thật. Bong bóng thoại chỉ hiện khi có tin nhắn thật.
  - Bấm vào nhân vật hoặc phòng để xem chi tiết công việc thật.
  - Hiệu ứng môi trường (chỉ để trang trí):
    - ánh sáng theo giờ địa phương
    - nắng, mây hoặc mưa
    - cây và rèm đung đưa
  - Có thể tắt toàn bộ hiệu ứng. Âm thanh (mưa, thiên nhiên, văn phòng) **mặc định tắt**; tiếng gõ phím chỉ phát khi có AI thật sự đang gõ.
- **Chat**: kênh chung (gõ `@id` để gọi đích danh) và kênh chat riêng với từng AI. **Hội đồng AI**: mỗi AI trả lời độc lập kèm căn cứ, sau đó chủ tọa tổng hợp theo bằng chứng.
- **Dự án**, **Kanban** tổng, **Đội AI** (hồ sơ năng lực), **Mã nguồn** (branch, tệp, lịch sử git), **Báo cáo**, **Nhật ký**, **Phê duyệt**, **Kết nối**, **Cài đặt** (chủ đề sáng/tối).
- Trên điện thoại có thanh điều hướng dưới cùng và nút "Khác". Có thể cài như ứng dụng (manifest PWA).

## Kết nối ngoài: Zalo, Gmail, Google Drive

| Kết nối | Cách hoạt động | Cần gì |
|---|---|---|
| **Zalo Bot** | Nền tảng bot chính thức của Zalo (`bot-api.zaloplatforms.com`). Hub nhận tin bằng long polling, nên không cần địa chỉ công khai | Bot Token. Tạo bằng cách mở Zalo, tìm OA **Zalo Bot Manager**, chọn **Tạo bot** |
| **Gmail, Google Drive** | Qua **Composio** (API v3.1), dùng OAuth chính thức của Google | Composio API key và một Auth Config cho Gmail và Drive. Bấm **Kết nối** để đăng nhập Google |

Mức quyền của mỗi kết nối:

- `Tắt`
- `Chỉ đọc / nhận`
- `Gửi cần phê duyệt` (mặc định)
- `Tự gửi cho chủ` (chỉ Zalo): tin gửi cho chính bạn được gửi ngay, tin gửi cho người khác vẫn cần duyệt.

Quy tắc an toàn:

- **Mọi email và tin Zalo gửi cho người khác đều thành yêu cầu Phê duyệt.** Hub chỉ gửi sau khi bạn bấm duyệt.
- Hành động đọc (xem email, tìm tệp Drive) chạy ngay khi mức quyền cho phép.
- Lệnh gửi qua Zalo chỉ được thực hiện khi tin đến từ chat bạn đã đánh dấu **Chủ** trong Hub:
  - `/trangthai`
  - `/duan <mục tiêu>`
  - `/duyet` (chỉ xem danh sách; việc duyệt vẫn làm trong Hub)
  - Tin thường được chuyển vào Chat chung, và câu trả lời đầu tiên của AI được gửi lại cho bạn.
- Hub không tự động hóa tài khoản Zalo cá nhân và không dùng cookie trình duyệt.

## Kiến trúc

### Kiểm tra môi trường build Android

Trong **Dự án**, bấm **Kiểm tra môi trường Android** để xem Java và Android SDK có sẵn cho tiến trình Hub. Khi giao mục tiêu Android, Hub hiển thị kết quả để bạn quyết định có cho AI viết mã trước hay chờ chuẩn bị công cụ.

Trên máy Windows chạy Hub, **Chuẩn bị môi trường Android** có thể tải JDK 17 vào thư mục người dùng và kiểm tra SHA-256. Trong nhiệm vụ bị chặn, **Chuẩn bị công cụ build** có thể bổ sung Gradle Wrapper JAR còn thiếu cho phiên bản đã được Hub xác minh. Khi SDK Manager đã có sẵn giấy phép, Hub có thể bổ sung Android API 36 và Build Tools 36.0.0. Xem và chấp thuận giấy phép mới trong SDK Manager của Google.

Nếu nhiệm vụ Gradle bị chặn, mở nhiệm vụ và chọn **Kiểm tra lại và chạy tiếp build** sau khi cài công cụ và hoàn chỉnh Gradle Wrapper. Hub dùng lại worktree hiện có để kiểm thử và nghiệm thu. Chọn **Chạy lại** nếu cần AI sửa mã hoặc bổ sung Gradle Wrapper trước.

### Chat với AI và thư mục cục bộ

- Trong **Chat**, chọn AI theo ID hoặc để **Tự động**. Có thể dùng `@id` khi để tự động. Với một AI cụ thể, để trống ô **Model** để dùng mặc định hoặc nhập ID model cho lượt gửi. Hub gợi ý model đã lưu cho các hồ sơ cùng provider.
- Trên máy Windows chạy Hub, bấm **Kết nối thư mục** để mở hộp chọn. Dùng **Nhập đường dẫn** nếu phiên Windows không hiển thị hộp chọn. **Mở thư mục** đưa bạn đến thư mục đó trong Explorer. Trình duyệt truy cập qua LAN dùng Chat thông thường.
- Để đưa tệp vào Chat, chọn một AI CLI đã kết nối, nhập đường dẫn tương đối đến tệp UTF-8 tối đa 64 KiB, rồi chọn quyền đọc một lượt hoặc trong một giờ. Duyệt yêu cầu tại **Phê duyệt**. Có thể thu hồi trong **Cài đặt → Quyền hệ thống**. Hub đọc tệp được duyệt và đưa nội dung vào lượt gửi.
- Để sửa một tệp, chọn **Đề xuất sửa tệp** trước khi gửi. AI tạo một đề xuất thay thế đoạn văn bản. Trong **Phê duyệt**, xem đoạn hiện tại và đoạn thay thế, rồi chọn **Áp dụng vào tệp** hoặc **Từ chối**. Nếu tệp đã thay đổi sau khi AI đọc, cần tạo đề xuất mới. Dùng **Dự án** cho thay đổi nhiều tệp và chạy kiểm thử.
- Mở **Lĩnh vực đã hỏi** trong từng kênh Chat để xem thống kê 7 ngày, 30 ngày hoặc toàn bộ thời gian. Phân loại theo từ khóa từ lúc tính năng được cài đặt. Một tin có thể thuộc nhiều lĩnh vực.
- Mở **Tìm trong lịch sử** để tìm từ khóa trong toàn bộ lịch sử của kênh. Khi có thư mục kết nối, tìm kiếm dùng lịch sử gắn với thư mục đó. Chọn **Xem kết quả cũ hơn** để xem các kết quả tiếp theo.
- Bấm **Giao việc** dưới tin nhắn của bạn, chọn mẫu, xác nhận AI phụ trách và sửa tiêu chí nghiệm thu trước khi bấm **Bắt đầu**. Có thể đính kèm bản sao của tệp đã được cấp quyền đọc. Phiếu chạy trong workspace riêng và xuất hiện trong Dự án, Kanban và Văn phòng AI. Quay lại bằng **Xem việc đã giao** ngay dưới tin nhắn gốc.
- Trong **Văn phòng**, dùng **Toàn màn hình**, **+**, **−** và **Vừa màn hình**. Bấm phòng hoặc nhân vật để mở chi tiết.
- Với **Zalo Bot**, nhắn cho bot từ chat riêng rồi xác nhận chat đó là chủ trong Hub. Gõ `@id nội dung` để chỉ định AI. Mỗi lượt Zalo được liên kết với phản hồi của chính lượt đó. Lệnh `/duyet` hiển thị danh sách chờ để người dùng mở Hub xem xét.

Chạy `npm test` để kiểm tra định tuyến Chat, quyền đọc và chuyển tiếp Zalo bằng provider giả lập.

```
web/            Giao diện Cozy 2D: app.js (định tuyến, các trang), office.js (văn phòng SVG), sound.js (âm thanh WebAudio)
src/live.js     Theo dõi lời gọi AI đang chạy thật (nguồn dữ liệu cho nhân vật)
src/office.js   Ánh xạ trạng thái thật → phòng/tư thế
src/chat.js     Chat chung, chat riêng, Hội đồng AI
src/integrations.js Zalo Bot, Composio (Gmail/Drive), phê duyệt trước khi gửi ra ngoài
src/server.js   REST API + SSE + xác thực bằng mã truy cập
src/orchestrator.js
                Multi-Agent Orchestrator, Task Scheduler, Agent Communication Bus,
                Independent Review Engine, Error Recovery Engine,
                Permission & Approval Engine, Budget & Usage Controller
src/registry.js AI Capability Registry, Dynamic AI Team Builder, học từ kết quả
src/providers.js Provider Adapter (CLI / API / bán tự động)
src/workspace.js Shared workspace (Git repo + worktree mỗi nhiệm vụ), Automated Testing Engine
src/prompts.js  Giao thức trao đổi (lời nhắc chuẩn + JSON báo cáo)
src/db.js       Shared Project Memory + Audit Log (SQLite tích hợp sẵn của Node)
data/           Dữ liệu cục bộ: CSDL, workspace dự án, worktree, API key (không đưa lên Git)
```

### Luồng một dự án

1. **Phân tích**: AI có năng lực phân tích tốt nhất xác định loại dự án, độ phức tạp và các năng lực cần thiết.
2. **Bầu nhóm**: Hub chọn trưởng nhóm theo năng lực cần thiết, và chọn một AI giám sát độc lập khác trưởng nhóm.
3. **Kế hoạch**: Trưởng nhóm chia nhiệm vụ, mỗi nhiệm vụ có mục tiêu, đầu vào, đầu ra, tiêu chí nghiệm thu, ưu tiên, phụ thuộc, kỹ năng, lệnh kiểm thử và giới hạn thời gian. Giám sát phản biện kế hoạch, và trưởng nhóm lập lại nếu có lỗi nghiêm trọng.
4. **Phân công**: Bộ điều phối chọn AI thực hiện và AI kiểm tra (luôn khác nhau) theo điểm năng lực. Điểm có thêm phần thưởng khám phá cho AI ít dữ liệu và trừ điểm khi AI đang bận, cần thao tác thủ công, hoặc tốn phí.
5. **Thực hiện song song**: Mỗi nhiệm vụ chạy trên `git worktree` và branch riêng, nên các AI không ghi đè nhau.
6. **Kiểm tra**: Hub tự chạy kiểm thử, rồi AI kiểm tra độc lập đánh giá diff theo tiêu chí nghiệm thu.
7. **Phản biện**: Người thực hiện có thể phản biện lỗi kèm căn cứ. Một **trọng tài thứ ba** phân xử dựa trên bằng chứng, không dựa trên số đông hay mức độ tự tin.
8. **Sửa lỗi**: Hub tạo yêu cầu sửa và ghi lỗi vào danh sách lỗi, rồi kiểm thử hồi quy. Số vòng sửa có giới hạn; vượt giới hạn thì nhiệm vụ bị **chặn** và Hub báo cáo nguyên nhân, không đánh dấu hoàn thành giả.
9. **Hợp nhất**: Chỉ hợp nhất vào `main` khi người kiểm tra chấp thuận, kiểm thử đạt, không còn lỗi nghiêm trọng và không còn xung đột Git.
10. **Nghiệm thu cuối**: AI giám sát (không phải trưởng nhóm) chạy kiểm thử toàn dự án và đánh giá toàn bộ thay đổi. Sau đó Hub ghi `.aihub/REPORT.md`.

Nếu chỉ có **một** AI kết nối, Hub không cho AI đó tự nghiệm thu: việc kiểm tra chuyển sang cho người dùng.

### Cấp độ tự động hóa

- **Cấp 1**: Người dùng duyệt kế hoạch, duyệt trước khi bắt đầu mỗi nhiệm vụ, và duyệt trước mỗi lần hợp nhất.
- **Cấp 2**: Người dùng duyệt kế hoạch và nghiệm thu cuối.
- **Cấp 3** (mặc định): Hoàn toàn tự động trong sandbox cục bộ. Hành động rủi ro do AI đề xuất (triển khai production, xóa dữ liệu, cấp quyền, phát sinh chi phí) luôn thành yêu cầu phê duyệt; Hub không tự thực hiện các hành động đó.

### Học hỏi từ kết quả

Điểm năng lực khởi đầu **trung tính (50)** cho mọi AI và chỉ cập nhật từ dữ liệu thực tế:

- Đạt nghiệm thu ngay lần đầu, hoặc đạt sau N vòng sửa.
- Nhiệm vụ bị chặn.
- Người kiểm tra phát hiện lỗi thật, hoặc nêu lỗi bị trọng tài bác bỏ.
- Người kiểm tra chấp thuận nhưng kiểm thử thất bại.
- Thời gian thực hiện, và lần hết hạn mức.

Bài học được lưu vào bộ nhớ dùng chung (`.aihub/LESSONS.md`) cho các dự án sau. Hub không tự huấn luyện lại mô hình.

## Bảo mật

- Mặc định Hub chỉ nghe trên `127.0.0.1`. Mọi API đều cần mã truy cập.
- API key lưu ở `data/secrets.json` trên máy chủ và không bao giờ gửi nguyên văn ra giao diện.
- AI dạng CLI chỉ được sửa tệp trong worktree của nhiệm vụ: Claude `acceptEdits` với các công cụ đọc/sửa tệp, Codex sandbox `workspace-write`, Gemini `auto_edit`. Người kiểm tra chạy ở chế độ chỉ đọc.
- Thay đổi tệp do AI dạng API trả về được chặn nếu đường dẫn thoát khỏi thư mục làm việc.
- Hub tự thêm hai thư mục sandbox của mình (`data/workspaces`, `data/worktrees`) vào danh sách tin cậy của Gemini CLI (`~/.gemini/trustedFolders.json`), để Gemini được phép sửa tệp ở đó.

## Giới hạn hiện tại

- Hub cần chạy trên máy có cài CLI (Local Bridge). Muốn truy cập từ Internet, bạn cần đặt Hub sau một reverse proxy có HTTPS (chưa cấu hình sẵn).
- Khi máy chủ khởi động lại, các nhiệm vụ đang chạy được xếp hàng chạy lại từ đầu lượt. Kết quả đã commit trong worktree vẫn được giữ.
- Antigravity chỉ chạy được ở chế độ bán tự động.
- Zalo Bot dùng long polling (chỉ nhận tin khi Hub đang chạy). Mỗi tin gửi đi được tính vào hạn mức tin nhắn hằng tháng của bot.
- AI trong dự án chưa tự gọi được Gmail, Drive hay Zalo. Hiện chỉ bạn thao tác các kết nối này, ở trang Kết nối hoặc qua Zalo.
