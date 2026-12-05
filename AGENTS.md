# Quy tắc dự án AI Hub Online

## 1. Tự động kiểm thử và đẩy lên GitHub sau mỗi thay đổi
- Sau bất kỳ thay đổi mã nguồn nào trong dự án:
  1. Chạy bộ kiểm thử bằng Node trực tiếp (không dùng `npm test` vì PowerShell chặn script):
     `node --no-warnings=ExperimentalWarning --test test/*.test.js`
  2. Kiểm tra `git status` để chắc chắn không có tệp bí mật, token, hay dữ liệu trong `data/` bị đưa vào commit.
  3. Khi toàn bộ bài test đạt, **tự động `git add -A`, `git commit` (ghi rõ nội dung sửa bằng tiếng Việt có dấu, chuẩn UTF-8 để hiển thị đẹp ở mục Cập nhật phiên bản), và `git push origin main`** lên GitHub mà không cần hỏi lại.

## 2. Nguyên tắc điều phối đội AI & tiết kiệm token
- **Claude giữ vai trò Quản lý / Trưởng nhóm**: ưu tiên Claude lập kế hoạch, phân công và kiểm tra/nghiệm thu; hạn chế giao phần thực thi nặng cho Claude.
- **Chia đều việc tự động**: phân bổ đều tác vụ thực thi cho các tài khoản **ChatGPT (Codex CLI)** và **Gemini** đang khả dụng (có tính tải hiện tại và lịch sử dùng gần đây) để tiết kiệm token.
- **Tự chuyển tài khoản khi chạm limit**: nếu bất kỳ tài khoản AI nào gặp giới hạn (`quota` / `5-hour limit` / `rate limit`), đưa tài khoản đó vào tạm nghỉ (`cooldown`) và chuyển ngay sang tài khoản khả dụng khác; các tài khoản còn lại vẫn hoạt động bình thường.

## 3. Lưu ý môi trường Windows
- Luôn đảm bảo biến môi trường UTF-8 (`PYTHONUTF8=1`, `PYTHONIOENCODING=utf-8`, `LANG=C.UTF-8`) khi gọi CLI con để tránh lỗi dấu tiếng Việt thành `?` trên bảng mã Windows `CP437`.
- Không tự ý đọc hoặc trích xuất API key/token từ ứng dụng bên thứ ba trên máy (như Javis OS).
