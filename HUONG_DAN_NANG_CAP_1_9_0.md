# Hướng dẫn nâng cấp Smart TKB V1.8 → V1.9.0 (Không mất dữ liệu)

Phiên bản **1.9.0** giữ nguyên hoàn toàn cấu trúc 13 tab Google Sheets hiện tại (`classes`, `versions`, `slots`, `ppct`, `baselines`, `baseline_revisions`, `lesson_edits`, `changes`, `extra_sessions`, `extra_patterns`, `extra_requests`, `ppct_overrides`, `audit_log`). Không xóa bảng, không ghi đè dữ liệu lịch sử hay PPCT.

---

## Phần 1: Chuẩn bị & Sao lưu an toàn

1. Đăng nhập Smart TKB bản 1.8 hiện tại → vào **Cấu hình & dữ liệu → ↓ Tải bản sao JSON** để lưu một bản sao cục bộ.
2. Mở file Google Sheets đang gắn với ứng dụng → chọn **Tệp → Tạo bản sao** để sao lưu toàn bộ dữ liệu gốc trước khi cập nhật Apps Script.

---

## Phần 2: Cập nhật Google Apps Script (GAS)

1. Mở dự án Google Apps Script gắn với Google Sheets hiện tại.
2. Mở tệp `Code.gs` trong dự án Apps Script, xóa nội dung cũ và dán toàn bộ nội dung từ tệp `Code.gs` (hoặc `gas/Code.gs`) của phiên bản **1.9.0** (hai tệp này giống nhau 100%).
3. Nhấn **Lưu** (Ctrl+S).
4. Chọn **Triển khai → Quản lý tùy chọn triển khai**.
5. Nhấn biểu tượng **bút chì (Chỉnh sửa)** trên deployment đang dùng với Vercel → mục **Phiên bản** chọn **Phiên bản mới** → ghi chú `Smart TKB 1.9.0` → nhấn **Triển khai**.
   - **Lưu ý:** Dùng nút bút chì để giữ nguyên URL `/exec` (`GAS_URL` trên Vercel không cần đổi).
   - Không thay đổi giá trị `SMART_TKB_API_KEY` trong **Cài đặt dự án → Thuộc tính tập lệnh**.

---

## Phần 3: Cập nhật Web & Vercel API

1. Chạy kiểm thử và build cục bộ (nếu triển khai từ máy cá nhân):
   ```powershell
   node --test tests/*.test.js
   node scripts/build.mjs
   ```
2. Đẩy toàn bộ mã nguồn mới (`index.html`, `src/`, `public/`, `api/`, `package.json`, `vercel.json`, `scripts/`) lên repository GitHub đang kết nối với Vercel.
3. Chờ Vercel build hoàn tất (Vercel dùng `npm run build` tạo thư mục `dist/` và triển khai `api/login.js`, `api/tkb.js`).
4. Mở `<ten-mien-vercel>/release.json` để xác nhận `"version": "1.9.0"`.
5. Mở ứng dụng → đăng nhập nếu được yêu cầu → vào **Cấu hình & dữ liệu → Xác minh phiên bản Web / API / GAS**. Kết quả chuẩn phải hiển thị đồng bộ `Web 1.9.0 / API 1.9.0 / GAS 1.9.0`.

---

## Phần 4: Kiểm tra nhanh sau nâng cấp

1. Nhấn **F5** tải lại trang: hệ thống tự mở đúng tuần học thực tế hiện tại theo giờ Việt Nam (`Asia/Ho_Chi_Minh`).
2. Vào **PPCT & tiến độ**: kiểm tra các mốc cũ vẫn nguyên vẹn; thử đổi tuần áp dụng để xác nhận nút Lưu hiển thị đúng tuần.
3. Mở **Danh sách dạy thêm**: kiểm tra các ca dạy thêm lặp hàng tuần từ V1.8 vẫn hiển thị đầy đủ.

---

## Phần 5: Hướng dẫn khôi phục phiên bản cũ nếu gặp sự cố

Nếu quá trình nâng cấp trên Production phát sinh lỗi ngoài ý muốn:

1. **Khôi phục Web & Vercel API:**
   - Trong Vercel Dashboard → **Deployments** → chọn bản triển khai **1.8.4** ổn định trước đó → nhấn **Promote to Production** (hoặc `git revert` commit 1.9.0 trên GitHub).
2. **Khôi phục Google Apps Script:**
   - Trong Apps Script → **Triển khai → Quản lý tùy chọn triển khai → biểu tượng bút chì** → ở mục **Phiên bản**, chọn lại phiên bản **1.8.4** trước đó → nhấn **Triển khai** (không cần sửa code hay đổi URL).
3. **Khôi phục dữ liệu (chỉ khi cần thiết):**
   - Do V1.9.0 không thay đổi cấu trúc cột Google Sheets, dữ liệu hiện có vẫn tương thích ngược với V1.8.4. Nếu cần hoàn nguyên một dòng chỉnh sửa, có thể dùng chức năng **Hoàn tác** hoặc mở bản sao Google Sheets đã tạo ở Phần 1.
4. **Xóa cache trình duyệt (nếu trình duyệt còn giữ bản cũ):**
   - Trong **Cấu hình & dữ liệu**, nhấn **Xóa cache trên thiết bị (bảo lưu PPCT trên Sheets)** rồi nhấn **Ctrl+F5**.
