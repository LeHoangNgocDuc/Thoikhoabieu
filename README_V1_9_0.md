# Smart TKB 1.9.0 — Tự động tuần thực tế, PPCT thông minh, Nghỉ dạy & Dạy thêm độc lập

Nâng cấp trực tiếp từ **Smart TKB 1.8.4** lên **1.9.0**. Toàn bộ tính năng của V1.8 (nhập 3 file Excel nhận diện giáo viên Đức, phân bổ Toán ĐS/HH 2Đ–2H & 3Đ–1H, lưới 7 ngày Sáng/Chiều/Tối, Mobile Zero-Scroll 8×13, Sidebar Drawer, quản lý mốc PPCT theo tuần `baseline_revisions`, Dạy thêm 21 lớp 6A–12C) được kế thừa nguyên vẹn.

## Danh sách thay đổi từ V1.8.4 → V1.9.0

1. **Tự động hiển thị tuần học thực tế (`Asia/Ho_Chi_Minh`)**:
   - `vietnamDate`, `currentSchoolWeekMonday`, `resolveStartupWeek` trong [core.js](src/core.js) và [main.js](src/main.js) xác định đúng ngày/tuần thực tế theo múi giờ Việt Nam (`Asia/Ho_Chi_Minh`) ngay khi mở website hoặc nhấn F5.
   - Không còn mặc định mở tuần 10 (`2026-11-09`) hay đọc tuần từ `localStorage`.
   - Hỗ trợ bảng lịch tuần học riêng của nhà trường (`school_weeks`) khi có cấu hình.
   - Tự nhận diện khi sang `00:00` Thứ Hai tuần mới (`checkWeekRollover`); nếu giáo viên đang mở hộp thoại chỉnh sửa hoặc bản nháp Excel, hệ thống không tự chuyển trang làm mất dữ liệu mà hiện thanh thông báo chuyển tuần an toàn.

2. **Quản lý PPCT tự động & mốc không hồi tố**:
   - Màn hình **PPCT & tiến độ → Thiết lập bài đang dạy** có bộ lọc nhanh lớp/phân môn (`#baseline-filter`), nhãn nút rõ ràng `Lưu mốc PPCT – Áp dụng từ tuần X` và thẻ lịch sử các mốc đã lưu trong `baseline_revisions`.
   - Chọn tiết PPCT chỉ cập nhật phần xem trước chỉ đọc; chỉ ghi Google Sheets khi nhấn Lưu và xác nhận. Các tuần trước mốc mới luôn giữ nguyên.

3. **Bottom Sheet thao tác nhanh & Nghỉ dạy không tiêu thụ PPCT**:
   - Khi chạm vào tiết chính khóa, hộp thoại `officialModal` hiển thị thẻ tóm tắt bài học và các thao tác nhanh: **✓ Xác nhận đã dạy**, **⏸ Nghỉ dạy** (có nhập lý do), **↩ Hủy nghỉ dạy**, **⇄ Thay tiết**, **✎ Đổi tiết**, **＋ Tăng vượt / Bù**, và **🕘 Xem lịch sử**.
   - Tiết **Nghỉ dạy (`OFF`)** chỉ ghi cho đúng ngày/tiết đó, không cộng vào số tiết đã dạy, không tự lặp thành nghỉ cho tuần sau, và tự động chuyển bài chưa dạy sang tiết hợp lệ tiếp theo của đúng lớp/phân môn.
   - Khi hủy trạng thái nghỉ (`CLEAR`), `project()` trong [core.js](src/core.js) tính lại chuỗi PPCT chưa xác nhận đồng thời bảo vệ các tiết đã xác nhận `DONE` trước đó.

4. **Tăng vượt / Dạy bù & chống xác nhận trùng**:
   - `suggestNextPpct` trong [core.js](src/core.js) tự đề xuất tiết PPCT chưa thực hiện tiếp theo khi thêm tiết Tăng vượt / Dạy bù (`ADD`).
   - Backend [Code.gs](gas/Code.gs) (`saveOfficialChange_`) kiểm tra đọc lại sau ghi (`verified: true`) và từ chối xác nhận trùng một bài PPCT đã hoàn thành hai lần.

5. **Cảnh báo ngay khi thiếu tiết trên TKB**:
   - `detectMissingLessons` và `detectMissingLessonsForDraft` trong [core.js](src/core.js) phân biệt rạch ròi 3 trạng thái: **Thiếu tiết trên TKB**, **Nghỉ dạy (`OFF`)**, và **Chậm PPCT**.
   - Hiển thị cảnh báo rõ lớp/môn/số tiết thiếu kèm 4 thao tác: **Xem vị trí thiếu**, **＋ Thêm tiết**, **Xem lịch sử**, và **Xác nhận hủy theo kế hoạch** (`ACK_MISSING`).

6. **Sửa triệt để lỗi thay tiết & lưu dữ liệu an toàn**:
   - Sửa `findTeachingChange` và `scheduleForDate` để tách bạch bản ghi thay đổi cấu trúc (`MAIN_REPLACE_ONCE`, `MAIN_ADD_ONCE`, `MOVE`, `ACK_MISSING`) với bản ghi trạng thái giảng dạy (`DONE`, `OFF`, `EDIT`).
   - Sửa `mutateMainOnce_` trong [Code.gs](gas/Code.gs) cho phép ghi đè/thay thế nối tiếp trên tiết đã thay 1 tuần, kiểm tra idempotency đúng tọa độ mới (`moveDate`, `moveShift`, `movePeriod`) và đọc lại đầy đủ sau khi ghi.
   - Vercel API [tkb.js](api/tkb.js) và [\_auth.js](api/_auth.js) nâng lên `1.9.0`, bổ sung kiểm tra `verified === true` cho `saveOfficialChange`.

7. **Dạy thêm độc lập — hỗ trợ đổi thứ/buổi/tiết**:
   - `extraModal` trong [main.js](src/main.js) cho phép chọn ngày, buổi, tiết/ca đích khi sửa ca dạy thêm, áp dụng **Chỉ tuần này** (`EDIT_ONCE`) hoặc **Từ tuần này đến khi thay đổi mới** (`EDIT_FUTURE`).
   - `mutateExtra_` trong [Code.gs](gas/Code.gs) hỗ trợ tách lịch lặp sang thứ/buổi/tiết mới (ví dụ chuyển `9A_NC` từ Thứ Bảy sang Chủ Nhật từ tuần 15) mà vẫn giữ nguyên các tuần trước và không ảnh hưởng PPCT chính khóa.
   - Trang **Danh sách dạy thêm** hiển thị đủ số liệu **Đã dạy**, **Chưa dạy**, **Nghỉ**, **Dạy bù** và có bộ lọc trạng thái.

8. **Thống kê & Mobile Zero-Scroll**:
   - Trang **Thống kê tiến độ** hiển thị chuẩn `+X tiết (nhanh)`, `-X tiết (chậm)`, `Đúng tiến độ (0 tiết)`, tách rõ số tiết nghỉ/chưa dạy trên cả bảng desktop và bảng 5 cột trên điện thoại.
   - Lưới Mobile 8×13 giữ nguyên bố cục zero-scroll (`28px repeat(7, minmax(0, 1fr))` × `26px repeat(12, minmax(0, 1fr))`), bổ sung trạng thái trực quan `NGHỈ`, `✓`, `Bù` và huy hiệu cảnh báo thiếu tiết trên nút menu `☰`.

## Cấu trúc tệp chính

- Frontend: `index.html`, `src/core.js`, `src/main.js`, `src/mobileDisplay.js`, `src/importExcel.js`, `src/cache.js`, `src/style.css`, `public/release.json`, `public/seed.json`
- Vercel API: `api/_auth.js`, `api/login.js`, `api/tkb.js`, `vercel.json`
- Google Apps Script (2 bản giống hệt nhau): `Code.gs`, `gas/Code.gs`
- Kiểm thử & Build: `tests/*.test.js`, `scripts/build.mjs`, `dist/`
