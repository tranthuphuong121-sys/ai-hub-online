---
name: Phân tích bảng tính & Google Sheets
description: Đọc và phân tích dữ liệu bảng tính: tìm khoản quá hạn/chậm trả, tính tổng theo nhóm, cảnh báo bất thường và đề xuất hành động.
category: Kế toán
triggers: google sheets, excel, bảng tính, tiến độ, thống kê, chậm trả
author: AI Hub
version: 1.0.0
repo: tranthuphuong121-sys/ai-hub-online
---

Quy trình phân tích bảng tính (Excel / Google Sheets):
1. Tóm tắt nhanh các chỉ số chính: tổng số dòng, tổng giá trị, số mục quá hạn / cần chú ý.
2. Nhóm và xếp hạng từ cao đến thấp (theo số tiền hoặc số ngày chậm) dưới dạng bảng Markdown.
3. Chỉ rõ các ô thiếu dữ liệu, sai định dạng ngày/số hoặc trùng lặp để người dùng rà soát.
4. Đưa ra danh sách ưu tiên xử lý (nhắc thanh toán, đối chiếu, bổ sung hồ sơ).
