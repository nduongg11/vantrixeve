# PEAKZONE – bản sửa ổn định Chat / Gọi riêng / Tin nhắn thoại

## Các thay đổi trong bản này

1. **Khung chat dài:** cố định thanh tiêu đề người đang chat và thanh soạn tin; chỉ vùng danh sách tin nhắn cuộn. Căn giữa biểu tượng máy bay giấy trong nút gửi.
2. **Đồng bộ chat:** giảm vòng polling dự phòng từ 1 giây xuống 3,5 giây; giữ cửa sổ đọc chồng lấp 12 sự kiện để hạn chế tải lại nhiều payload media cũ. Tín hiệu gọi RTC được phát ngay qua Supabase Realtime, còn cơ sở dữ liệu vẫn là đường dự phòng bền vững.
3. **Tin thoại/video:** chống xử lý lặp theo eventId, tránh ghép lại blob nhiều lần; phần tử audio dùng `preload="none"`; thao tác gửi media có timeout để giao diện không chờ vô hạn.
4. **Gọi riêng:** giao diện cuộc gọi 1-1 có nền và thanh điều khiển riêng, tiêu đề hiển thị tên người đang gọi; chỉ hiển thị/nhận track của người được mời. Người phát chỉ cấp quyền subscribe track cho đúng người nhận.
5. **Quyền micro/camera:** cuộc gọi video dùng `enableCameraAndMicrophone()` của LiveKit 2.26.3 để trình duyệt có thể hiện một hộp thoại cấp quyền cho cả camera và micro. Cuộc gọi thoại chỉ yêu cầu micro. Chat không tự xin quyền.
6. **Thông báo:** nếu người dùng đã cấp quyền thông báo, có thể hiển thị thông báo hệ thống cho tin nhắn/cuộc gọi khi trang hoặc PWA còn chạy. Tính năng đăng ký Push chỉ thử hỏi quyền một lần; nếu người dùng đã từ chối hoặc đóng hộp thoại, họ cần tự bật lại trong cài đặt trình duyệt.
7. **Chất lượng video:** ưu tiên capture 1080p (nếu thiết bị hỗ trợ), fallback 720p, simulcast, giới hạn publish tối đa khoảng 2,8 Mbps / 30 fps và yêu cầu lớp video chất lượng cao khi khả dụng.

## Triển khai

- Deploy toàn bộ thư mục `xevevantri-main` lên Netlify như một bản website mới.
- Không cần chạy migration SQL mới cho các thay đổi frontend này; không thay đổi bảng dữ liệu hoặc RPC chat hiện tại.
- Sau khi deploy, hard-refresh trình duyệt hoặc đóng/mở lại PWA để tải JavaScript có query version mới.

## Hai phần backend cần xác nhận riêng

### 1. Bắt buộc giới hạn phòng gọi riêng còn đúng 2 thành viên

Mã nguồn Edge Function `pz-lobby-livekit-token` không nằm trong ZIP website được bàn giao. Frontend đã giới hạn track subscription để người được mời là người duy nhất có thể nghe/xem track của người phát, đồng thời ẩn và unsubscribe track của participant ngoài cuộc gọi. Tuy nhiên, để cấm hẳn người thứ ba tham gia phòng, Edge Function cần tạo/phân biệt room cho từng cặp gọi riêng, xác thực cặp caller/receiver và đặt `maxParticipants: 2` ở LiveKit RoomService khi tạo phòng. Không thể bảo đảm điều này chỉ bằng JavaScript phía trình duyệt.

### 2. Thông báo khi PWA/website đã đóng hẳn

Service Worker hiện có thể hiển thị Web Push và mở lại website khi người dùng bấm thông báo. Nhưng mã nguồn Edge Function `pz-send-push` không nằm trong ZIP và bản hiện tại của website chưa chứng minh máy chủ đang gửi push cho sự kiện chat/call. Muốn thông báo cuộc gọi/tin nhắn đến khi app đã đóng hoàn toàn, cần bổ sung xử lý gửi Web Push từ backend cho `chat` và `call-invite`, gửi tới subscription của đúng người nhận. Khi tab/PWA còn chạy, frontend đã hiển thị notification nếu quyền đã được cấp.

## Kiểm tra đã thực hiện trong gói mã nguồn

- `node --check assets/js/22-peakzone-lobby.js` – PASS.
- `node --check assets/js/17-push-notifications.js` – PASS.
- `node tests/peakzone-mobile-media-smoke.test.cjs` – PASS.
- `node tests/peakzone-board-rules.test.cjs` – PASS.

Chưa deploy lên Netlify, chưa kết nối môi trường Supabase production và chưa kiểm thử cuộc gọi trên thiết bị iPhone/Android thật. Chất lượng hình thực tế còn phụ thuộc camera, ánh sáng, uplink/downlink, mạng di động/Wi-Fi và cấu hình LiveKit server; 1080p/2,8 Mbps là mức yêu cầu publish tối đa chứ không phải cam kết luôn đạt được.
