# PEAKZONE – Bản nâng cấp Khoảnh khắc, nhắn tin riêng và Giải đấu

## 1. Phạm vi bản mã nguồn

Bản này được tích hợp vào mã nguồn PEAKZONE hiện tại, không tạo dự án mới. Website mục tiêu: `https://xevesanvantri.netlify.app`.

Đã cập nhật trong mã nguồn:

- Khoảnh khắc Vân Trì: bốn cảm xúc (tim, haha, buồn, phẫn nộ), sticker trong bình luận, tăng kích thước chữ, khóa cuộn nền, cố định lớp giao diện trong vùng Safe Area và đặt cỡ chữ ô nhập tối thiểu 16px để giảm việc Safari tự phóng to.
- Chat: hiện thành viên đã rời phòng trong danh sách người có thể nhắn riêng; hỗ trợ gửi DM tới mã thành viên cũ; bộ lọc máy chủ chỉ trả nội dung riêng cho hai bên; nhận diện ID cũ theo số điện thoại đã xác thực khi người đó vào lại cùng phòng.
- Giải đấu: quản lý giải và nội dung đơn/đôi, đăng ký, duyệt, khóa danh sách, snapshot DUPR từ hồ sơ PEAKZONE hiện tại, chia bảng, lịch vòng tròn, bảng xếp hạng, sơ đồ Knock-out có BYE, đổi vị trí cặp trước khi khóa, tỷ số, hoãn/hủy/bỏ cuộc, audit chỉnh sửa kết quả, tổng kết, poster mặc định và album ảnh/video.
- Edge Function giải đấu: `supabase/functions/pz-tournaments/index.ts`.

## 2. Trình tự triển khai Supabase

> Người vận hành đã xác nhận migration 43 đã chạy. **Không chạy lại migration 43** và không chạy lại các migration chat cũ.

1. Mở Supabase Dashboard → SQL Editor. Chạy toàn bộ `database/44_peakzone_dm_past_members_and_community_reactions.sql`.
2. Chạy toàn bộ `database/45_peakzone_tournaments.sql`.
3. Vào Edge Functions và cập nhật function `pz-community` bằng file `supabase/functions/pz-community/index.ts` trong ZIP này.
4. Tạo function mới tên `pz-tournaments`, dán toàn bộ `supabase/functions/pz-tournaments/index.ts` và Deploy.
5. Tắt tùy chọn **Verify JWT** cho `pz-tournaments` nếu tạo bằng Dashboard Editor. Function tự xác thực owner token/guest token PEAKZONE; nếu bật JWT mặc định, publishable key của website có thể bị từ chối trước khi vào mã xác thực.
6. Kiểm tra Edge Function Secrets có `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` do Supabase cấp cho đúng project. Không gửi Service Role Key cho bất kỳ ai và không dán khóa vào mã website.

`supabase/config.toml` đã có `verify_jwt = false` cho `pz-tournaments` khi triển khai bằng Supabase CLI.

## 3. Triển khai Netlify

- Giải nén ZIP.
- Upload **toàn bộ nội dung thư mục `xevesanvantri-main`** lên đúng site Netlify hiện tại; không upload riêng file JS và không tạo site mới.
- Không thay đổi domain production.
- Sau deploy, tải lại website bằng Ctrl+F5.

## 4. Kiểm thử sau triển khai

### Chat và Khoảnh khắc

- Mở Sảnh chờ; nhắn riêng cho một thành viên đang trong phòng.
- Để thành viên đó rời phòng; thử gửi tin riêng tới tên họ trong nhóm “Đã rời phòng”. Nội dung DM chỉ hai người xem được.
- Cho thành viên quay lại bằng đúng tài khoản/số điện thoại; xác nhận hội thoại cũ hiển thị lại.
- Thử bốn cảm xúc, bình luận chữ, sticker bình luận và trả lời bình luận.
- Trên iPhone/Android, mở ô nhập, bật bàn phím và xác nhận giao diện không bị tự zoom/nhảy; việc này vẫn cần kiểm thử thiết bị thật.

### Giải đấu

- Chủ sân tạo giải nháp và chọn một hoặc nhiều nội dung.
- Mở đăng ký; thử đăng ký cá nhân, đăng ký đôi, đăng ký trùng và vượt sức chứa.
- Duyệt/từ chối hết đăng ký đang chờ, khóa danh sách và kiểm tra snapshot DUPR.
- Chia bảng; kiểm tra lịch, điểm, hiệu số và thứ hạng.
- Tạo Knock-out, kiểm tra các số đội lẻ cần BYE, đổi vị trí cặp trước khi khóa và sau đó khóa sơ đồ.
- Xếp lịch trận, nhập tỷ số, sửa tỷ số, hoãn/hủy/bỏ cuộc.
- Kết thúc giải, tạo poster và thêm ảnh/video album.

## 5. Kiểm tra đã chạy trên gói mã nguồn

Các kiểm tra tĩnh đã chạy trong bản làm việc:

- `node --check` cho `22-peakzone-lobby.js`, `25-peakzone-community.js`, `26-peakzone-native-calls.js`, `27-peakzone-tournaments.js`.
- TypeScript transpile check cho `pz-community/index.ts` và `pz-tournaments/index.ts` không có chẩn đoán cú pháp.
- `tests/verify-pz-tournament-bracket.mjs`: kiểm tra các cỡ nhánh 2–32 đội, số BYE, không mất/trùng đội và nhãn bảng A, Z, AA, AZ.
- Ba smoke test sẵn có: `tests/peakzone-board-rules.test.cjs`, `tests/peakzone-community-native-smoke.test.cjs`, `tests/peakzone-mobile-media-smoke.test.cjs` đều chạy thành công.

Đây là kiểm tra mã nguồn cục bộ, **không phải kiểm thử production**. Chưa có quyền chạy migration hoặc gọi dữ liệu thật trên Supabase trong phiên làm việc này; chưa thể xác nhận các luồng đã chạy trên website trực tiếp.

## 6. Phần còn giới hạn/chưa hoàn chỉnh

Để tránh tuyên bố quá mức:

- DUPR được đọc từ dữ liệu điểm sẵn có ở `peakzone_state.data.players` bằng số điện thoại đã băm và lưu snapshot. Nếu hồ sơ không có điểm phù hợp, để trống; không tạo điểm giả.
- Kết quả giải hiện được lưu trong bảng giải đấu và có audit. **Chưa tự ghi một trận giải vào lịch sử trận đấu hằng ngày hoặc kích hoạt tính lại DUPR hiện có**, vì chưa xác định được một đường ghi trận chuẩn phía máy chủ có thể gọi an toàn mà không tạo bản ghi trùng/ghi đè dữ liệu. Không tự sửa điểm DUPR.
- Bảng xếp hạng dùng quy tắc mặc định: thắng 2 điểm, sau đó đối đầu, số trận thắng, hiệu số, điểm ghi được và DUPR/seed. Chưa có màn hình tùy chỉnh quy tắc tính điểm/tiêu chí xếp hạng.
- Chia bảng tự động và xếp hạt giống theo DUPR được hỗ trợ; chưa có trình kéo-thả xếp đội thủ công vào từng bảng. Có thể đổi vị trí các đội ở vòng Knock-out đầu tiên trước khi khóa sơ đồ.
- Poster có một mẫu thiết kế mặc định, gồm thành tích, avatar, tên thành viên và DUPR snapshot. Chưa có bộ chọn nhiều template/ảnh nền hoặc trình chỉnh bố cục tự do.
- Trang giải tự làm mới theo chu kỳ 12 giây khi đang mở; chưa bật subscription Supabase Realtime trực tiếp ở giao diện.
- Chưa kiểm thử trình duyệt thực, camera/ảnh CORS, tải video lớn, phân quyền RLS sau migration, cũng như thiết bị iPhone/Android thật.
- Native Call scaffold trong dự án không phải IPA/AAB đã ký; bản nâng cấp này không thể biến PWA thành ứng dụng native ngay sau deploy.

## 7. Các file chính đã thêm/sửa

- `assets/js/22-peakzone-lobby.js`
- `assets/js/25-peakzone-community.js`
- `assets/js/27-peakzone-tournaments.js` (mới)
- `supabase/functions/pz-community/index.ts`
- `supabase/functions/pz-tournaments/index.ts` (mới)
- `database/44_peakzone_dm_past_members_and_community_reactions.sql` (mới)
- `database/45_peakzone_tournaments.sql` (mới)
- `supabase/config.toml`
- `index.html`
- `tests/verify-pz-tournament-bracket.mjs`


## 8. Bản vá đăng ký giải không cần đang ở Sảnh chờ + giao diện cờ

- Người chơi PEAKZONE đã đăng nhập được xác thực bằng `guest_sessions.id` + số điện thoại đã băm + `court_code`; không còn yêu cầu `pz_lobby_members.last_seen` trong 3 phút hoặc `left_at IS NULL` để xem/đăng ký giải. Phiên đăng nhập phải còn hạn và đang active.
- Không cần migration mới cho thay đổi này; cần Deploy lại `supabase/functions/pz-tournaments/index.ts` và cập nhật `assets/js/27-peakzone-tournaments.js`.
- `index.html` đã tăng phiên bản cache của các script giải đấu và bàn cờ.
- Giao diện cờ tướng dùng nền gỗ, quân gỗ có chữ Hán truyền thống và sông 楚河 / 漢界; giao diện cờ vua dùng ô xanh-kem, quân lớn tương phản, ký hiệu tọa độ và thẻ tên/trạng thái hai người chơi.
- Bộ đếm thời gian ván cờ chưa được triển khai trong backend hiện tại; không hiển thị số phút giả. Muốn có đồng hồ đếm ngược như hình mẫu phải bổ sung lựa chọn thời gian và lưu đồng hồ phía máy chủ.
- Yêu cầu này vẫn cần phiên đăng nhập PEAKZONE hợp lệ; không mở đăng ký nặc danh. Phiên khách được xác thực bằng UUID phiên và số điện thoại, nhưng hệ thống hiện chưa có OTP để chứng minh chủ sở hữu số điện thoại.
