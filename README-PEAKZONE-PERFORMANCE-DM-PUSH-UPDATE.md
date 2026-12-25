# PEAKZONE – Tối ưu tốc độ Khoảnh khắc/Giải đấu và Push tin nhắn riêng

Bản cập nhật này được tích hợp trên mã nguồn PEAKZONE hiện có. Không tạo dự án mới và không xóa dữ liệu đang có.

## 1. Nội dung thay đổi

### Khoảnh khắc Vân Trì
- Mở bảng tin bằng dữ liệu đã tải gần đây (cache ngắn 45 giây, gắn với mã sân và số điện thoại của phiên hiện tại).
- Khi cache còn hợp lệ, hiển thị ngay và làm mới dữ liệu ở nền.
- Tách tải danh sách thành viên/avatar khỏi luồng mở bảng tin; không chờ tác vụ này mới hiển thị bài viết.
- Tải thống kê bình luận/cảm xúc bằng một RPC tổng hợp có giới hạn; chỉ gửi trước hai bình luận mới nhất cho mỗi bài. Danh sách đầy đủ vẫn lấy khi người dùng mở bình luận.
- Tải danh mục sticker theo yêu cầu khi người dùng mở bộ chọn sticker, không tải trước ở mỗi lần mở Khoảnh khắc.

### Giải đấu
- Cache danh sách công khai và danh sách quản trị trong thời gian ngắn.
- Sau khi tạo giải, hiển thị giải vừa tạo ngay từ dữ liệu trả về; danh sách máy chủ được làm mới ở nền.
- Tải chi tiết giải và danh sách đồng đội có thể chọn song song.
- Giảm chu kỳ tự làm mới chi tiết giải từ 12 giây xuống 45 giây; không làm mới khi tab bị ẩn hoặc người dùng đang nhập liệu.

### Tin nhắn riêng – Web Push
- Sau khi máy chủ đã lưu một tin nhắn riêng hợp lệ, PEAKZONE gọi `pz-send-push` để gửi push đến các thiết bị khách đã đăng ký của đúng số điện thoại người nhận.
- Áp dụng cho tin nhắn chữ, sticker, ảnh, tin thoại đã hoàn tất và video đã hoàn tất; không gửi lặp cho từng chunk media.
- Máy chủ xác minh token người gửi, event đã lưu, `directTo`, cùng sân/phòng, danh tính người nhận và subscription. Không nhận endpoint hoặc số điện thoại do client tự chỉ định.
- Push không chứa nội dung riêng tư của tin nhắn; nội dung thông báo chung là “Bạn có tin nhắn riêng mới trên PEAKZONE.”
- Có bảng chống gửi lặp theo event. Service Worker nhận push kể cả khi trang không ở foreground, và khi bấm thông báo sẽ mở PEAKZONE rồi chuyển sang tab Chat sau khi phiên sảnh được khôi phục.
- Nếu người nhận đang mở PEAKZONE và cửa sổ đang được focus, Service Worker không hiển thị thêm thông báo hệ thống để tránh trùng với chat realtime.

## 2. Migration mới

Chạy duy nhất file:

`database/49_peakzone_performance_and_dm_push.sql`

Thứ tự: chạy sau các migration PEAKZONE đã áp dụng trước đó (bao gồm SQL48 nếu đang dùng bản giữ ID ổn định). Không chạy lại SQL43 hoặc SQL44–48 chỉ vì có bản cập nhật này.

SQL49 là migration bổ sung: tạo index, RPC `pz_community_feed_stats`, bảng nhật ký `pz_chat_push_deliveries` và cập nhật `pz_room_send` để trả về event ID/payload đã lưu. Migration không có lệnh xóa bảng, xóa dữ liệu hoặc truncate.

## 3. Triển khai Supabase Dashboard

Sau khi SQL49 chạy thành công, deploy mã mới của hai Edge Functions từ thư mục dự án:

- `supabase/functions/pz-community/index.ts`
- `supabase/functions/pz-send-push/index.ts`

Không tạo function mới. Cập nhật đúng hai function đang dùng. Giữ nguyên các secrets hiện có; không xoay VAPID key và không dán giá trị secrets vào chat. `pz-send-push` cần các cấu hình hiện có: `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `PUSH_SESSION_SECRET`, cùng `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` do môi trường Edge Function cung cấp.

`supabase/config.toml` là cấu hình Supabase CLI/TOML, không phải SQL. Không dán nội dung file này vào SQL Editor.

## 4. Triển khai Netlify

Deploy toàn bộ thư mục `xevesanvantri-main` lên site hiện tại:

`https://xevesanvantri.netlify.app`

Không chỉ tải riêng các file JS. Bản cập nhật thay đổi `index.html`, các JS, `service-worker.js`, Edge Function và migration.

Sau khi Netlify deploy xong, mở website và tải lại cứng (`Ctrl + F5`) để nhận script/service worker mới.

## 5. Điều kiện nhận Web Push

Để nhận push khi app đóng, thiết bị người nhận phải:
- Đã bật quyền thông báo cho PEAKZONE.
- Đã đăng ký Web Push trên chính thiết bị đó khi đang đăng nhập bằng số điện thoại tương ứng.
- Chưa bị thu hồi/xóa subscription và trình duyệt/hệ điều hành vẫn cho phép Web Push.

Trên iPhone/iPad, Web Push cần PWA được thêm vào Màn hình chính và người dùng cấp quyền thông báo từ PWA đó. Chính sách chạy nền của iOS/Android và cài đặt pin/quyền riêng tư vẫn có thể ảnh hưởng khả năng giao thông báo. Web Push không bảo đảm khi người dùng force-stop trình duyệt/app, tắt quyền thông báo hoặc hệ điều hành vô hiệu hóa ứng dụng nền.

Push là thông báo tin nhắn, không phải cuộc gọi native và không bảo đảm chuông kéo dài.

## 6. Kiểm tra đã thực hiện

- `node --check`: các file JS thay đổi và Service Worker.
- Smoke tests: board rules, community/native, mobile media, stable identity, DM push/performance.
- Tournament bracket test: vòng đầu, BYE, số đội không trùng/bỏ sót.
- Kiểm tra migration tĩnh: có BEGIN/COMMIT, không có DROP TABLE/TRUNCATE/DELETE FROM.

Môi trường dựng mã không có Deno runtime/Supabase production credentials nên chưa chạy Edge Functions trên dự án thật và chưa gửi Web Push đến thiết bị thật. Cần kiểm thử sau khi deploy Supabase/Netlify.
