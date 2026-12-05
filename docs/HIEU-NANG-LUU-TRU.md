# Hiệu năng lưu trữ lịch sử chat

Đã đo trên DB đang dùng của AI Hub lúc 17:11:47 ngày 05/12/2026 (UTC+7). Máy đo chạy Windows x64 (build 19045), Intel Core i5-12400 (12 luồng), RAM 15,8 GiB và Node v26.13.0.

| Chỉ số | Kết quả |
| --- | ---: |
| Kích thước `aihub.db` | 819.200 byte |
| Kích thước `aihub.db-wal` | 4.124.152 byte |
| Tổng số tin trong DB | 88 |
| Số tin theo kênh | `general` 56, `council` 31, `connectors` 1 |
| Lịch sử `general`, tối đa 200 tin, p50 | 0,166 ms |
| Lịch sử `general`, tối đa 200 tin, p95 | 0,320 ms |
| Lịch sử `general`, tối đa 200 tin, cao nhất | 7,659 ms |
| Tìm kiếm `general`, trang tối đa 20 tin, p50 | 0,058 ms |
| Tìm kiếm `general`, trang tối đa 20 tin, p95 | 0,067 ms |

Mỗi truy vấn chạy khởi động 3 lần rồi đo 50 lần trên kết nối chỉ đọc. Thời gian gồm chuẩn bị câu SQL và đọc kết quả, trước bước xử lý metadata và gửi HTTP. Truy vấn lịch sử có `LEFT JOIN chat_work_orders` và trả về 56 tin ở lần đo này. Truy vấn tìm kiếm dùng từ khóa kiểm thử cố định trong phạm vi không gắn thư mục. SQL lấy tối đa 21 dòng để xác định trang tiếp theo của trang 20 tin.

Chạy từ thư mục mã nguồn. Thay đường dẫn trong lệnh bằng DB đang dùng trên máy đo.

```powershell
node --no-warnings=ExperimentalWarning scripts/bench-history.js --db data/aihub.db --runs 50 --channel general
```

Khi bỏ `--db`, script lấy `aihub.db` trong `AIHUB_DATA` hoặc thư mục `data` của mã nguồn. Khi bỏ `--channel`, script đo kênh có nhiều tin nhất.

Giữ SQLite. Ngưỡng đề xuất để xem lại hiệu năng là p95 truy vấn trang lịch sử vượt 50 ms trong các lần đo lặp lại trên DB đang dùng.
