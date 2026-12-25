# SÂN PICKLEBALL VÂN TRÌ — BẢN GỘP CHỨC NĂNG & SỬA LỖI ĐIỆN THOẠI

Bản này là gói mã nguồn đầy đủ để triển khai Netlify. Thư mục gốc của gói có `index.html` và `netlify.toml` ở cùng cấp, tránh lỗi 404 do chọn nhầm thư mục publish.

## Những yêu cầu đã được gộp

### Chốt tiền, gọi đồ, QR và tài chính
- Đơn gọi đồ của khách được liệt kê ở khu chốt tiền, kể cả đơn không gắn hồ sơ xé vé.
- Đơn gắn với hồ sơ khách được tính vào công nợ/hóa đơn của người đó; đơn không gắn hồ sơ được cộng riêng vào KPI tài chính để không tính trùng.
- Có QR thanh toán cho đơn gọi đồ và QR cho khoản phải nộp cá nhân.
- Danh sách đơn hiển thị tên món, số lượng, khách, phòng, thời điểm, ghi chú, trạng thái thu tiền.
- Khi khách thoát phòng, ứng dụng mở ảnh tổng kết. Bản này bổ sung gom `summaryOrders` theo đúng hồ sơ/phiên khách; đơn chưa gắn hồ sơ được cộng vào số còn phải thanh toán đúng một lần.

### Chat
- Phòng Trà đá Vân Trì và chat riêng 1–1.
- Thanh nhập có icon dễ nhận biết; ảnh, tin thoại, emoji, gửi tin; menu Khác có gọi thoại, gọi video, gửi video, nhãn dán và tạo bình chọn.
- Bình chọn 2–8 phương án, chọn một/nhiều và đóng bình chọn.
- Chủ sân có thể KHÓA MÕM/MỞ KHÓA khách; khi bị khóa, khách không gửi chat và micro/camera bị tắt theo cơ chế hiện tại.
- Tin nhắn riêng được phân luồng theo người nhận.

### Sửa gửi tin thoại trên điện thoại
- Chuẩn hóa MIME từ dạng `audio/webm;codecs=opus` hoặc `audio/mp4;codecs=...` về MIME chuẩn mà SQL42 chấp nhận.
- Giữ nguyên bytes âm thanh khi đóng gói Blob với MIME chuẩn.
- Nới ràng buộc lấy micro để tránh một số điện thoại từ chối constraint `channelCount`.
- Nếu `MediaRecorder.start()` lỗi, chuyển sang bộ ghi PCM/WAV dự phòng.
- Giới hạn ghi tối đa 2 phút và cho nghe lại trước khi gửi.

### Sửa cuộc gọi thoại/video trên điện thoại
- Sửa nhánh nhận cuộc gọi trong phòng chung: người nhận gửi `call-accept` về đúng người gọi và dùng quy tắc UUID nhất quán để chọn bên tạo offer. Tránh trường hợp hai bên chờ nhau ở một nửa thứ tự UUID.
- Bố cục cuộc gọi 1–1 trên điện thoại dọc: camera người bên kia chiếm phần chính, camera của mình ở góc nhỏ (picture-in-picture). Cuộc gọi nhóm vẫn dùng lưới 2 cột.
- Không ẩn avatar cho đến khi video thực sự có frame đã giải mã (`readyState` và `videoWidth` hợp lệ).
- Có watchdog báo rõ khi chưa nhận được hình; có nút Thử kết nối lại, làm mới ICE configuration và thử ICE restart.
- Phát âm thanh riêng với video để tương thích autoplay trên điện thoại; nếu trình duyệt chặn âm thanh sẽ hiện nút chạm để bật tiếng.
- Phần chat vẫn giữ nút gửi video; giới hạn video 2,5 MB, 20 giây và chia đoạn theo kích thước RPC cho phép.

### Giao diện và PWA
- Tên ứng dụng hiển thị: **Sân Pickleball Vân Trì**.
- Giữ logo PNG nền trong suốt đã chọn, manifest, icon Android/iPhone và favicon.
- Giữ căn chỉnh safe-area cho điện thoại, bong bóng chat, nút bật/tắt và thao tác chạm ngoài.

## Cài mã nguồn lên Netlify

1. Sao lưu website đang chạy.
2. Giải nén ZIP này. `index.html` nằm ngay ở thư mục gốc của gói.
3. Trong Netlify, mở đúng site `xevesanvantri` → Deploys.
4. Tải bản deploy từ nội dung thư mục gốc này (không tải thư mục cha chứa nó). Với Git-based deploy, kiểm tra Publish directory là `.`; `netlify.toml` trong gói cũng đặt `publish = "."`.
5. Xác nhận Production deploy có `index.html`, `manifest.json`, `assets/` ngay tại thư mục gốc.
6. Đóng/mở lại PWA trên điện thoại sau deploy. Nếu icon/tên cũ còn cache, gỡ shortcut cũ và thêm lại từ website.

## Cập nhật Supabase — chỉ chạy migration còn thiếu

Không chạy xóa database, không thay Project URL, không thay khóa Supabase. Các migration dành cho chat/media:

1. `database/36_peakzone_trada_vantri_21h_chat_images.sql` — nền chat hiện tại (nếu project đã áp dụng thì bỏ qua).
2. `database/37_peakzone_lobby_voice_turn_auth.sql` — xác thực token sảnh trước khi cấp TURN credential (chạy nếu chưa có).
3. `database/41_peakzone_chat_polls.sql` — bình chọn trong chat (chạy nếu chưa có).
4. `database/42_peakzone_chat_media_calls.sql` — RPC mới cho voice/video chunks, cuộc gọi và phân luồng chat riêng. Chạy sau 36, 37 và 41.

Các file SQL này có thể mở trong Supabase → SQL Editor. Không cần chạy lại những migration đã áp dụng thành công, trừ khi bạn xác định project đang thiếu đúng function.

### Bắt buộc cấu hình TURN để video hoạt động ổn định qua mạng di động

STUN đơn thuần không đảm bảo hai điện thoại ở các mạng NAT khác nhau nhìn thấy camera của nhau. Gói đã có Edge Function `supabase/functions/pz-lobby-turn-credentials/index.ts` và cấu hình `verify_jwt = false` trong `supabase/config.toml`, nhưng bạn phải có Cloudflare TURN credentials riêng.

Trong Supabase → Edge Functions → Secrets, thêm hai secrets do tài khoản Cloudflare Calls/Realtime TURN cung cấp:

- `TURN_KEY_ID`
- `TURN_KEY_API_TOKEN`

Sau đó deploy Edge Function `pz-lobby-turn-credentials` (qua Supabase CLI hoặc Dashboard). Không đưa API token vào HTML/JavaScript và không gửi token bí mật trong chat.

Nếu chưa cấu hình TURN, website vẫn thử kết nối bằng STUN nhưng cuộc gọi có thể không truyền được hình ở một số mạng 4G/5G/Wi-Fi có NAT chặt. Đây là phụ thuộc hạ tầng, không thể khẳng định camera sẽ hoạt động trên mọi mạng chỉ bằng thay đổi CSS/JavaScript.

## Thứ tự kiểm thử sau deploy

1. Khách A dùng điện thoại Android, khách B dùng iPhone hoặc điện thoại ở mạng khác.
2. A ghi tin thoại ngắn, nghe lại rồi gửi; B mở nghe được.
3. A gọi thoại B; B chấp nhận; hai chiều nghe được.
4. A gọi video B; B chấp nhận; cả hai nhìn thấy camera, không chỉ thấy vòng xoay/avatar.
5. Thử gọi khi một bên dùng 4G/5G và bên kia dùng Wi-Fi; đây là bài test cần TURN.
6. Thử nút Thử kết nối lại sau khi tạm ngắt mạng.
7. Gửi video ngắn MP4; kiểm tra thiết bị nhận phát được.
8. Chủ sân khóa mõm một khách; khách đó không gửi được chat/âm thanh/hình ảnh và được mở khóa lại.
9. Khách gọi đồ, kiểm tra dòng món trong Chốt tiền, QR, KPI Tài chính và ảnh tổng kết khi thoát phòng.
10. Tạo vote trong chat, bình chọn từ tài khoản thứ hai và đóng vote.

## Kiểm tra thực tế đã làm trong môi trường đóng gói

- `assets/js/22-peakzone-lobby.js`: Node syntax check PASS.
- 24 khối JavaScript inline trong `index.html`: Node syntax check PASS.
- `manifest.json`: JSON hợp lệ và tất cả icon được khai báo đều tồn tại.
- Smoke test luật bàn cờ/chess và xiangqi có sẵn: PASS.
- Test tĩnh mới cho chuẩn hóa MIME, fallback, gọi nhóm, watchdog video, retry và đơn tổng kết: PASS.
- ZIP integrity: PASS.

## Chưa thể xác nhận trong môi trường này

- Chưa chạy phiên gọi video/thoại giữa hai điện thoại vật lý.
- Chưa xác nhận Cloudflare TURN secrets đã được cài vào Supabase project của bạn.
- Chưa gửi tin thoại/video qua Supabase Production hoặc xác nhận dữ liệu trong DB Production.
- Chưa đo chất lượng mạng, độ trễ, FCP/LCP/INP.

Vì vậy, đây là bản mã đã sửa và qua kiểm tra tĩnh; cần chạy checklist thiết bị thật sau deploy trước khi thông báo chức năng gọi video đã hoạt động ổn định trên mọi mạng.
