# PEAKZONE – Fix bàn cờ và đăng ký giải đấu

## Những điểm đã sửa

1. **Cờ vua**: dùng bảng màu xanh lá/kem theo ảnh tham chiếu (#769656 và #eeeed2); tăng kích thước glyph quân cờ, căn giữa và giảm ảnh hưởng CSS chung của website.
2. **Cờ tướng**: điểm bấm được giữ vuông theo `aspect-ratio: 1/1`, quân cờ là đĩa tròn thật, không kéo méo theo tỷ lệ bàn cờ 8:9; tăng độ rõ chữ Hán và màu gỗ sáng hơn.
3. **Đăng ký giải đấu**: thêm nút “Đăng ký ngay” trên thẻ giải đang mở đăng ký; nút mở thẳng tab Đăng ký; thêm lời nhắc rõ ràng ở trang chi tiết và trạng thái; cho phép đăng ký lại nếu đăng ký trước bị từ chối hoặc đã hủy (theo quy tắc đăng ký hiện có).
4. **Chế độ chủ sân**: nút “Xem mục đăng ký” cho phép xem trước trang công khai; giao diện nhắc chủ sân phải dùng tài khoản người chơi PEAKZONE để tự đăng ký với tư cách vận động viên.
5. Khi chưa có giải công khai hoặc chưa có giải mở đăng ký, trang nói rõ chủ sân cần tạo giải và bật “Mở đăng ký”.

## Triển khai

- Không cần chạy SQL mới.
- Không cần thay Edge Function hoặc Secrets cho các chỉnh sửa giao diện này.
- Khuyến nghị giải nén và deploy toàn bộ thư mục `xevesanvantri-main` lên đúng site Netlify đang dùng.
- Nếu thay từng file, phải giữ nguyên đường dẫn: `assets/js/23-peakzone-public-boardrooms.js`, `assets/js/27-peakzone-tournaments.js`, `index.html` và `23-peakzone-public-boardrooms.js` ở thư mục gốc (bản đồng bộ phụ).
- `index.html` đã bump query version để trình duyệt tải JavaScript mới.

## Cách đăng ký đúng

1. Chủ sân tạo giải và nội dung thi đấu.
2. Chủ sân mở chi tiết giải rồi bấm **Mở đăng ký**.
3. Người chơi đăng nhập tài khoản PEAKZONE (không cần đang ở Sảnh chờ/Trà đá).
4. Vào Giải đấu → bấm **Đăng ký ngay** trên thẻ giải hoặc tab **Đăng ký** trong chi tiết.
5. Nội dung đôi yêu cầu chọn đồng đội đã có hồ sơ PEAKZONE.

## Kiểm thử trong gói

Đã chạy qua các test có sẵn: board rules, community/native smoke, DM push/performance, mobile media, session recovery, stable identity, tournament login-only/registration CTA và knockout bracket/BYE. Các bài kiểm tra là smoke tests tự động; chưa thay thế kiểm thử hiển thị trên thiết bị thật hoặc Deploy production.
