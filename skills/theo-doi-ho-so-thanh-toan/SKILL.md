---
name: Theo dõi hồ sơ thanh toán & hợp đồng
description: Kiểm tra tiến độ hồ sơ thanh toán, đối chiếu đủ chứng từ (hợp đồng, biên bản nghiệm thu, hóa đơn) và nhắc các khoản sắp/đã quá hạn.
category: Kế toán
triggers: hồ sơ thanh toán, hợp đồng, giải ngân, hóa đơn, nghiệm thu, quá hạn
author: AI Hub
version: 1.0.0
repo: tranthuphuong121-sys/ai-hub-online
---

Quy trình rà soát hồ sơ thanh toán & hợp đồng:
1. Lập bảng Markdown gồm: **Dự án / Đối tác | Số hợp đồng | Giá trị | Đã thanh toán | Còn lại | Hạn thanh toán | Chứng từ còn thiếu | Mức độ ưu tiên**.
2. Tự động gắn cảnh báo: **Quá hạn**, **Sắp đến hạn (≤ 7 ngày)**, hoặc **Thiếu chứng từ**.
3. Đề xuất mẫu tin nhắn nhắc thanh toán ngắn gọn, lịch sự cho các khoản ưu tiên cao.
