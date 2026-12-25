# PEAKZONE – sửa lỗi phiên khách bị thu hồi nhầm

## Nguyên nhân

Phiên đăng nhập khách mới được tạo có thể bị `revoke_guest_session_self` đánh dấu `revoked` nếu bước lấy snapshot phòng lỗi. Migration SQL48 trước đây chặn mọi bản ghi `revoked`, không phân biệt `revoked_by='self'` với thu hồi của chủ sân. Vì vậy lần đăng nhập kế tiếp báo: “Phiên của số điện thoại này đã bị thu hồi”.

## Những gì đã sửa

- `database/50_peakzone_restore_self_revoked_identity.sql`: thay RPC `create_guest_session`.
- Nếu bản ghi mới nhất bị thu hồi bởi chính ứng dụng (`revoked_by='self'`), RPC phục hồi chính hàng đó, giữ nguyên `session_id` và `user_id`.
- Nếu chủ sân/quản trị viên thu hồi, hoặc nguồn thu hồi không xác định, vẫn giữ chặn để không bỏ qua lệnh thu hồi có chủ ý.
- `index.html`: khi tải snapshot phòng thất bại, không tự gọi `revoke_guest_session_self` nữa; giữ phiên để người chơi có thể thử lại.
- Không xóa `guest_sessions`, hồ sơ, tin nhắn, lịch sử trận hoặc dữ liệu cũ.

## Cách triển khai

1. Sao lưu Supabase như quy trình PEAKZONE hiện tại.
2. Supabase Dashboard → SQL Editor → chạy một lần `database/50_peakzone_restore_self_revoked_identity.sql`.
3. Deploy nguyên thư mục `xevesanvantri-main` lên đúng site Netlify `https://xevesanvantri.netlify.app` để cập nhật `index.html`.
4. Không chạy lại SQL23–SQL49. Không sửa hoặc xóa Secrets.
5. Thử đăng nhập lại bằng cùng mã sân, mã phòng và số điện thoại đã dùng trước đó. RPC sẽ tái sử dụng ID cũ nếu bản ghi bị thu hồi bởi `self`.

## Giới hạn

Không có quyền truy cập Supabase production trong quá trình tạo bản vá này; migration chưa được chạy trên dự án thật. Nếu `revoked_by` của bản ghi hiện tại là `admin` hoặc NULL, SQL50 chủ ý không tự mở khóa. Khi đó chủ sân cần xem lại quyết định thu hồi trong dữ liệu quản trị; không nên xóa hoặc sửa trực tiếp lịch sử.
