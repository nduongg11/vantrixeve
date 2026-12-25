# PEAKZONE – DUPR theo hồ sơ + bàn cờ đồng nhất điện thoại/máy tính

## Nội dung cập nhật

### DUPR cho giải đấu
- Edge Function `supabase/functions/pz-tournaments/index.ts` tra hồ sơ người chơi PEAKZONE hiện có trong `peakzone_state.players`, đối chiếu bằng SHA-256 của số điện thoại đã chuẩn hóa với `pz_community_profiles.phone_hash`.
- Giữ điểm đã có trong hồ sơ: `duprSingles` cho đơn, `duprDoubles` cho đôi; dùng `dupr` chung nếu hồ sơ chưa có điểm riêng theo thể thức.
- Chỉ khi hồ sơ không có điểm hợp lệ cho thể thức đang đăng ký mới dùng mặc định: nữ `2.00`, nam `2.50`.
- Giới tính được đọc từ `gender` (hỗ trợ `M/F`, `male/female`, `nam/nữ` và một số giá trị tương đương). Với nội dung đơn/đôi cùng giới, mã nội dung có thể làm dự phòng nếu hồ sơ thiếu trường giới tính. Nội dung đôi nam nữ cần trường giới tính trong hồ sơ PEAKZONE để chọn đúng mức mặc định cho từng người; không tự đoán giới tính.
- Snapshot DUPR được lưu lúc đăng ký và được chụp lại khi chủ sân khóa danh sách.
- Không tạo bảng DUPR mới, không ghi đè điểm trong hồ sơ PEAKZONE.

### Bàn cờ điện thoại giống máy tính
- Giữ nguyên 8×8 ô cờ vua, màu xanh lá/kem, màu quân và thứ tự bàn cờ như giao diện desktop.
- Bàn cờ co theo chiều rộng thiết bị, giữ tỷ lệ vuông và cỡ quân theo tỷ lệ ô cờ.
- Bàn cờ tướng giữ đúng tỷ lệ 8:9, quân cờ là hình tròn thực sự (width/height cố định theo phần trăm nút), không bị kéo dẹt trên màn hình nhỏ.
- Cập nhật query version của hai script để trình duyệt tải CSS/JS mới.

## Triển khai

### 1. Supabase
- Vào Supabase Dashboard → Edge Functions → `pz-tournaments` → Edit.
- Thay toàn bộ `index.ts` bằng file `PEAKZONE-pz-tournaments-index-DUPR-GENDER.ts` hoặc lấy tại `supabase/functions/pz-tournaments/index.ts` trong ZIP.
- Deploy function.
- Giữ nguyên cấu hình `Verify JWT` hiện tại của function (trong thiết lập đã dùng cho PEAKZONE, function này chạy Verify JWT OFF và tự xác thực phiên PEAKZONE).
- Không cần SQL migration mới.

### 2. Netlify
- Giải nén ZIP.
- Deploy toàn bộ thư mục `xevesanvantri-main` (thư mục có `index.html`) lên site `xevesanvantri.netlify.app`.
- Sau khi deploy, tải lại cứng bằng Ctrl+Shift+R trên desktop; trên điện thoại đóng PWA/tab rồi mở lại để nhận script mới.

## Kiểm thử đã chạy
- Node syntax check cho hai file JavaScript liên quan.
- Bộ test guest tournament, tournament login-only, board rules, cộng đồng/Push, session recovery, DM Push/performance và bracket/BYE.
- Test mới xác nhận rule DUPR từ hồ sơ PEAKZONE, fallback nữ 2.00/nam 2.50 và CSS giữ tỷ lệ bàn cờ trên mobile.

## Giới hạn kiểm thử
- Chưa deploy vào Supabase/Netlify production.
- Chưa chạy visual test trên điện thoại vật lý. CSS được kiểm tra tĩnh và qua test nội bộ; cần xem thực tế sau deploy trên iPhone/Android để xác nhận từng trình duyệt render font quân cờ nhất quán.
