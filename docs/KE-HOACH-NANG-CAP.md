# Kế hoạch nâng cấp AI Hub Online – Autonomous Multi-Agent Workspace

Ngày lập: 05/12/2026. Cơ sở: mã nguồn tại commit `79a0413` và đặc tả "Nâng cấp AI Hub Online – Autonomous Multi-Agent Workspace" (26 mục).
Nguồn AI Debate Room đối chiếu: repo `tranthuphuong121-sys/ai-debate-room` (v2.0: hội đồng nhiều vòng, can thiệp, gợi ý lượt phản biện, lưu/mở lại, xuất TXT, đọc tiếng Việt và micro bằng API trình duyệt, ghế Notebook nhập tay).

Nguyên tắc: nâng cấp trên nền hiện có, không viết lại; mỗi module có kiểm thử tự động; chỉ ghi "đã có" khi có mã chạy thật.

## 1. Kiểm kê và phân loại

Ký hiệu: ✅ đã có · 🟡 có nhưng cần cải thiện · ⬜ chưa có · ⛔ chưa khả thi (giới hạn nhà cung cấp).

| Mục đặc tả | Trạng thái | Hiện có trong mã | Việc cần làm |
|---|---|---|---|
| 2. Hồ sơ AI (tên, avatar, provider, model, trạng thái, nhiệm vụ, lịch sử, đánh giá, chi phí) | 🟡 | `registry.js`, trang Đội AI, `metrics()` | Thêm "công cụ được dùng", "giới hạn sử dụng", "quyền truy cập" hiển thị rõ |
| 2. Nhiều tài khoản cùng loại, không giả danh | ✅ | `data/profiles`, cảnh báo trùng email | — |
| 3A. Tài khoản chính thức (CLI) | ✅ | Claude Code, Codex, Gemini CLI | Gemini CLI bị Google chặn tài khoản cá nhân → hướng dẫn dùng Gemini API |
| 3B. API (OpenAI, Gemini, Anthropic, DeepSeek, Groq, OpenRouter, tương thích OpenAI) | ✅ | `providers.js` | Kiểm tra kết nối thật từng loại khi có key |
| 3C. Thủ công (gói nhiệm vụ, sao chép, dán kết quả) | 🟡 | Phiếu bàn giao (`handoffs`) | Nút mở ứng dụng AI chính thức; nhận tệp tải lên |
| 3D. Ollama cục bộ | 🟡 | `ollamaLocal` | Kiểm thử khi máy có Ollama |
| 4. Capability Registry 23 nhóm, điểm từ dữ liệu thật | 🟡 | `SKILLS`, `learn()`, điểm khởi đầu 50 | Hiển thị rõ "điểm ban đầu" và "điểm có dữ liệu" (số mẫu) |
| 5. Orchestrator (phân tích, chia việc, phụ thuộc, chọn AI, trưởng nhóm, theo dõi, chuyển việc khi lỗi, tổng hợp) | ✅ | `orchestrator.js` | Phát hiện việc đình trệ theo thời gian; tranh luận tự động khi bất đồng (gắn với mục 7) |
| 6. Workspace dự án (git worktree, nhiệm vụ đủ trường) | ✅ | `workspace.js`, bảng `tasks` | Lịch sử thay đổi nhiệm vụ hiển thị theo dòng thời gian |
| 7. Phòng tranh luận 5 vòng | 🟡 | Hội đồng 1 vòng + chủ tọa (`chat.js council`) | **Ưu tiên 1**: 5 vòng, can thiệp, ≥2 mô hình khác nhau, kết luận → nhiệm vụ |
| 8. Chủ tọa động, công khai model | 🟡 | Chọn theo năng lực, có chuyển khi hết hạn mức | Công khai model; không tính là thành viên độc lập nếu trùng model |
| 9. Người dùng can thiệp (tạm dừng, tiếp tục, đổi người làm, hỏi AI, tổng kết ngay) | 🟡 | Dự án: tạm dừng/tiếp tục/giao lại | Can thiệp giữa cuộc họp; nhập bằng micro |
| 10. QC: người kiểm tra khác người làm, sửa → kiểm lại, chỉ ghi đã test khi chạy thật | ✅ | `independentReview`, `runTaskTests`, `bugs` | Ghi rõ "đánh giá tĩnh" khi không có lệnh test |
| 11. Thư viện nghiên cứu, NotebookLM thủ công, nguồn gốc thông tin | ⬜ | NotebookLM thủ công đã có provider | Thư viện tài liệu dùng chung có nhãn nguồn gốc |
| 12. Kho tri thức có phiên bản, khôi phục | 🟡 | Bảng `memory` (quyết định, bài học) | Trang Thư viện tri thức: sửa, lịch sử phiên bản, khôi phục; chặn lưu bí mật |
| 13. Dashboard, Kanban, danh sách, timeline, sơ đồ phụ thuộc | 🟡 | Dashboard, Kanban, danh sách | Timeline và sơ đồ phụ thuộc |
| 13. Đủ 13 trạng thái nhiệm vụ | 🟡 | ~10 trạng thái | Bổ sung "Chờ dữ liệu", "Chờ AI khác", "Đang tranh luận" |
| 14–15. Văn phòng Cozy Cartoon, 8 phòng, nhân vật theo trạng thái thật | ✅ | `web/office.js`, `office.js`, `live.js` | Giơ tay phát biểu / cử động miệng khi đang đọc (gắn mục 16) |
| 16. Giọng nói tiếng Việt (TTS, micro, hàng đợi, phụ đề) | ⬜ | `sound.js` chỉ có âm thanh môi trường | **Ưu tiên 2**: Web Speech API, hàng đợi, đồng bộ nhân vật |
| 17. Biên bản, tìm kiếm, lọc, xuất TXT/MD/PDF/Word/Excel | 🟡 | Nhật ký, tìm trong Chat | Xuất biên bản TXT/Markdown (PDF qua in trình duyệt); Word/Excel sau |
| 18. Connection Manager, kiểm tra thật, không gán cứng model | ✅ | Kiểm tra kết nối thật, trạng thái lỗi/hạn mức | Hiện "hết tín dụng", "model không khả dụng" riêng |
| 18. Tranh luận cần ≥2 mô hình khác nhau | ⬜ | Hội đồng chỉ cần ≥2 thành viên | Kiểm tra khác **model/hãng**, không chỉ khác tài khoản |
| 19. Kiểm soát chi phí (giới hạn lượt, vòng, thời gian, ngân sách, song song) | ✅ | `checkBudget`, `DEFAULT_SETTINGS` | Giới hạn số vòng tranh luận |
| 20. Tự đánh giá sau dự án | 🟡 | Ghi bài học, cập nhật điểm | Báo cáo hồi cứu sau dự án |
| 21. Bảo mật, API key ở backend, phê duyệt hành động rủi ro | ✅ | `secrets.json`, Phê duyệt | — |
| 22. Responsive, Office Mode / Focus Mode, tắt hoạt ảnh | 🟡 | Thanh dưới cho điện thoại, tắt hiệu ứng | Nút Focus Mode rõ ràng |
| Antigravity tự động | ⛔ | Bán tự động | `agentapi` chỉ chạy bên trong Antigravity (CSRF); Interactions API cần môi trường từ xa |
| NotebookLM tự động | ⛔ | Thủ công | Không có API cá nhân chính thức |
| Điều khiển ChatGPT/Gemini/Claude bản web | ⛔ | — | Vi phạm điều khoản; chỉ dùng CLI/API chính thức |

## 2. Giới hạn tích hợp thực tế

- Gemini CLI: Google ngừng cho tài khoản cá nhân đăng nhập → dùng Gemini API (key miễn phí ở AI Studio).
- Antigravity, NotebookLM: chỉ bán tự động.
- Giọng nói: Web Speech API phụ thuộc trình duyệt; Chrome/Edge trên Windows có giọng tiếng Việt, điện thoại cần chạm để mở âm thanh (giới hạn autoplay).
- Tranh luận thật cần ít nhất hai **mô hình** khác nhau (vd Claude + GPT, hoặc + Gemini API). Hai tài khoản ChatGPT là cùng một mô hình.

## 3. Kế hoạch theo giai đoạn

| Giai đoạn | Module | File chính | Kiểm thử |
|---|---|---|---|
| 2 (làm trước) | **Phòng tranh luận 5 vòng**: độc lập → phản biện → kiểm chứng → hoàn thiện → tổng kết; chủ tọa công khai model; ≥2 mô hình khác nhau; người dùng can thiệp giữa vòng; giới hạn số vòng; kết luận → nhiệm vụ dự án (qua phê duyệt); xuất biên bản | `src/debate.js` (mới), `src/chat.js`, `src/server.js`, `web/app.js` | `test/debate.test.js` với provider giả |
| 4 | **Giọng nói tiếng Việt**: đọc phát biểu theo hàng đợi, chọn giọng/tốc độ/âm lượng, tạm dừng/tiếp tục/dừng, nghe lại, micro nhập liệu, phụ đề, nhân vật "đang nói" chỉ khi thật sự phát | `web/voice.js` (mới), `web/app.js`, `web/office.js` | Kiểm thử hàng đợi thuần JS |
| 1 | Trạng thái nhiệm vụ bổ sung, phát hiện đình trệ, điểm ban đầu/điểm thật | `orchestrator.js`, `registry.js`, `web/app.js` | Bổ sung test |
| 3 | Ghi "đánh giá tĩnh", timeline + sơ đồ phụ thuộc | `orchestrator.js`, `web/app.js` | — |
| 5 | Thư viện tri thức có phiên bản, thư viện nghiên cứu có nguồn gốc, hồi cứu sau dự án | `src/knowledge.js` (mới) | Test phiên bản/khôi phục |

Mỗi module: chạy `node --test`, commit tiếng Việt có dấu, push theo `AGENTS.md`.
