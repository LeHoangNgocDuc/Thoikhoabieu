# Báo cáo kiểm thử nâng cấp Smart TKB V1.9.0

- **Ngày kiểm thử:** 05/12/2026
- **Phạm vi:** Kế thừa đầy đủ V1.8.4 + toàn bộ yêu cầu nâng cấp V1.9.0 (`src/core.js`, `src/main.js`, `src/style.css`, `api/_auth.js`, `api/tkb.js`, `gas/Code.gs`, `Code.gs`).
- **Lệnh kiểm thử:** `node --test tests/*.test.js`
- **Lệnh build:** `node scripts/build.mjs`

---

## 1. Kết quả chạy kiểm thử tự động

- **Tổng số ca kiểm thử:** 129
- **Đạt (Pass):** 129
- **Thất bại (Fail):** 0
- **Bị bỏ qua (Skipped):** 0
- **Build Production (`dist/`):** Thành công (`Smart TKB 1.9.0: built dist/ without external bundler. Files are ready for Vercel.`)
- **Kiểm tra đồng bộ `Code.gs` và `gas/Code.gs`:** SHA-256 trùng khớp tuyệt đối (`86F927366669E4F2BAC5D406A9E7FF2357B998EC45920BB64F28151332A41985`).

---

## 2. Kết quả chi tiết theo 8 nhóm nghiệm thu bắt buộc

| Nhóm | Nội dung kiểm thử | Kết quả | Tệp kiểm thử |
|---|---|---|---|
| **Nhóm 1 – Tuần thực tế** | Ngày `05/12/2026` → Tuần 13; `07/12/2026` (kể cả `2026-12-06T17:30:00Z` tức `00:30` thứ Hai giờ VN) → Tuần 14; khởi động không gán cứng tuần 10; ưu tiên `school_weeks` nếu có | **Đạt** | `tests/v190-acceptance.test.js` |
| **Nhóm 2 – PPCT tự động** | Thiết lập mốc từ Tuần 13 (Tiết 31 Toán 9/1 ĐS): Tuần 13 nhận 31–32, Tuần 14 tự tăng 33–35, Tuần 12 giữ nguyên; đặt tiếp mốc Tuần 16 giữ nguyên Tuần 13–15; chỉ xem trước khi chọn, chỉ ghi khi nhấn Lưu | **Đạt** | `tests/v190-acceptance.test.js`, `tests/v184-week-scope-baseline.test.js` |
| **Nhóm 3 – Nghỉ dạy** | Đánh dấu `OFF` không tiêu thụ PPCT, bài chưa dạy chuyển sang tiết hợp lệ kế tiếp của đúng lớp/mạch, không cộng vào số tiết đã dạy, không tự lặp thành nghỉ tuần sau; hủy `OFF` tính lại chuỗi nhưng bảo vệ tiết đã xác nhận `DONE` | **Đạt** | `tests/v190-acceptance.test.js`, `tests/core.test.js`, `tests/v15-progress.test.js` |
| **Nhóm 4 – Tăng vượt & Dạy bù** | `suggestNextPpct` đề xuất đúng bài PPCT chưa dạy tiếp theo; xác nhận dạy bù tăng tiến độ đúng +1; máy chủ GAS chặn xác nhận trùng cùng 1 bài PPCT hai lần; dạy thêm không ảnh hưởng PPCT | **Đạt** | `tests/v190-acceptance.test.js`, `tests/v162-statistics.test.js` |
| **Nhóm 5 – Cảnh báo thiếu tiết** | Xóa 1 tiết Toán 9/1 lập tức hiện cảnh báo `Tuần 13 thiếu 1 tiết Toán lớp 9/1.` kèm vị trí thiếu; bổ sung lại tiết thì cảnh báo biến mất; phân biệt Thiếu tiết TKB vs Nghỉ dạy vs Chậm PPCT; kiểm tra thiếu tiết ngay trên bản nháp nhập Excel | **Đạt** | `tests/v190-acceptance.test.js` |
| **Nhóm 6 – Dạy thêm độc lập** | Tạo lịch lặp 1 lần tự hiển thị cho các tuần sau; chuyển lớp `9A_NC` từ Thứ Bảy sang Chủ Nhật từ Tuần 15 giữ nguyên Tuần 13–14 và chỉ áp dụng Chủ Nhật từ Tuần 15+; tiến độ PPCT chính khóa giữ nguyên | **Đạt** | `tests/v190-acceptance.test.js`, `tests/v16-extra.test.js`, `tests/recurrence-v14.test.js` |
| **Nhóm 7 – Mobile & Bottom Sheet** | Lưới 8×13 (`28px repeat(7, minmax(0, 1fr))` × `26px repeat(12, minmax(0, 1fr))`), zero-scroll, hai ca tối T1/T2 độc lập, quy tắc hiển thị theo trạng thái (`NGHỈ`, `✓`, `Bù`), Bottom Sheet có đủ nút xác nhận đã dạy, nghỉ dạy, thay tiết, đổi tiết, tăng vượt/bù, lịch sử | **Đạt** | `tests/v190-acceptance.test.js`, `tests/v181-mobile.test.js`, `tests/v182-mobile-grid.test.js` |
| **Nhóm 8 – Độ tin cậy lưu dữ liệu** | Kiểm tra đọc lại sau ghi (`verified: true`) ở cả GAS và Vercel API (`saveOfficialChange`, `replaceSlot`/`mutateMainSchedule`, `mutateExtra`, `saveBaselineRevision`); retry cùng `requestId` không tạo bản ghi trùng; thay tiết nối tiếp trên tiết đã thay 1 tuần hoạt động sạch; chặn ghi đè khi dữ liệu cũ đã đổi ở phiên khác | **Đạt** | `tests/v190-acceptance.test.js`, `tests/v15-gas.test.js`, `tests/v170-main-mutations.test.js`, `tests/v180-acceptance.test.js` |

---

## 3. Lỗi đã phát hiện và khắc phục trong quá trình nâng cấp

1. **Lỗi thay thế/nghỉ dạy trên tiết vừa được thay 1 tuần (`MAIN_REPLACE_ONCE`):**
   - *Nguyên nhân cũ:* `saveOfficialChange_` kiểm tra trùng ô trên toàn bộ bảng `changes` (bao gồm cả dòng cấu trúc `MAIN_REPLACE_ONCE`), khiến việc đánh dấu `OFF`/`DONE` trên tiết vừa thay bị từ chối hoặc `find` trên frontend bám nhầm vào dòng `MAIN_REPLACE_ONCE`. Ngoài ra, `mutateMainOnce_` khi retry `REPLACE` kiểm tra `prev.shift/period` (tọa độ cũ) thay vì `moveShift/movePeriod` (tọa độ mới).
   - *Khắc phục:* Tách biệt `isStructuralMainAction` / `findTeachingChange` ở cả frontend và Apps Script; sửa `mutateMainOnce_` hỗ trợ thay nối tiếp và kiểm tra idempotency theo tọa độ đích; thêm đọc lại xác minh ở cả `saveOfficialChange_` và Vercel API `/api/tkb`.
2. **Lỗi hủy `OFF` có thể gán đè lên bài PPCT đã xác nhận ở tiết sau:**
   - *Khắc phục:* `project()` trong `src/core.js` bỏ qua các mã PPCT đã có xác nhận `completed: true` trong cùng phạm vi mốc đang hiệu lực khi phân bổ cho các tiết chưa dạy.
3. **Lỗi đổi ngày/thứ/buổi ca Dạy thêm lặp:**
   - *Khắc phục:* `extraModal` bổ sung chọn ngày/buổi/tiết đích; `mutateExtra_` hỗ trợ `EDIT_ONCE` (tạo ngoại lệ `CANCEL` ngày cũ + 1 suất ở ngày mới) và `EDIT_FUTURE` (cắt `toDate` chuỗi cũ + tạo chuỗi mới ở thứ/buổi/tiết mới).

---

## 4. Lưu ý và giới hạn khi triển khai Production

- Toàn bộ 129 ca kiểm thử được thực thi trong môi trường Node.js với Google Apps Script chạy qua `vm` giả lập bảng tính và Vercel API giả lập `fetch` (không kết nối tới Google Sheets Production thật từ môi trường offline/local).
- Việc hiển thị thực tế trên trình duyệt di động (320px, 360px, 390px, 430px) và ghi/đọc trên Google Sheets Production cần được giáo viên xác minh một lần cuối sau khi triển khai theo `HUONG_DAN_NANG_CAP_1_9_0.md` (mở trang **Cấu hình & dữ liệu → Xác minh phiên bản Web / API / GAS**).
