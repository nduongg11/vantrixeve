# PEAKZONE – vá lỗi rời phòng / đăng nhập lại và trạng thái sảnh

## Nội dung
- `database/57_peakzone_rejoin_after_leave.sql`: cho phép khách đã bấm **Thoát phòng** đăng nhập lại bằng đúng số điện thoại và khôi phục cùng hồ sơ sảnh. Khi quay lại, khách ở `checked_in`/chưa sẵn sàng ghép trận; phải bấm **Bắt đầu xé vé** để tham gia hàng chờ mới.
- `assets/js/22-peakzone-lobby.js`: hiển thị trạng thái lỗi cụ thể, không để ô điểm danh chạy mãi; nút lớn đổi thành **Thử kết nối sảnh chờ** và có thể bấm lại khi phiên sảnh chưa khôi phục.
- `index.html`: bump cache version cho đúng file JS đang được tải.
- Các bản sao `22-peakzone-lobby.js` được đồng bộ để tránh lệch mã nguồn trong repo.

## Triển khai an toàn
1. Sao lưu database và thư mục web hiện tại.
2. Thay đúng `index.html` và `assets/js/22-peakzone-lobby.js` trong bản deploy. Nếu quy trình build của bạn lấy nguồn từ các module rời, đồng bộ thêm `assets/js/01-core-app.js` và `assets/js/04-guest-security.js` từ bộ source.
3. Chạy **một lần** `database/57_peakzone_rejoin_after_leave.sql` trên đúng Supabase project hiện tại, sau SQL56. Không chạy lại SQL56 chỉ để vá lỗi này.
4. Deploy site; hai Edge Function không cần deploy lại cho riêng lỗi rejoin này.
5. Mở trang bằng hard refresh (Ctrl+Shift+R) hoặc đóng/mở lại PWA để tải bundle mới.

## Kiểm tra sau triển khai
- Khách vào sảnh, bấm Thoát phòng, đăng xuất.
- Đăng nhập lại đúng mã sân, mã phòng và số điện thoại.
- Sảnh phải khôi phục cùng thành viên ở trạng thái đã điểm danh/chưa bắt đầu xé vé.
- Bấm Bắt đầu xé vé để vào hàng ghép trận.
- Kiểm tra người khác vẫn giữ nguyên trận, điểm, giao dịch và lịch sử.

Migration chỉ cập nhật hàm `pz_lobby_resume`; không xóa hoặc sửa lịch sử trận, thanh toán, chat, vận động viên hay dữ liệu sân.
