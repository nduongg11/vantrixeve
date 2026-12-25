# PEAKZONE – Bản nâng cấp PWA

## Đã tích hợp
- Hoàn thiện `manifest.json`: tên ứng dụng Sân Pickleball Vân Trì, chế độ `standalone`, màu thương hiệu và icon 192/512/maskable.
- Giữ nguyên Service Worker hiện có để không ảnh hưởng luồng push notification; đăng ký tại `/service-worker.js`.
- Android: lắng nghe `beforeinstallprompt`, chỉ hiện nút **CÀI ĐẶT APP SÂN PICKLEBALL VÂN TRÌ** khi trình duyệt phát sự kiện cài đặt; gọi prompt hệ thống khi người dùng nhấn nút.
- iPhone/iPad: nhận diện iOS, hiện hướng dẫn 4 bước (Safari → Chia sẻ → Thêm vào màn hình chính → Thêm), có nút đóng và nút mở lại.
- Tạo QR dùng chung trỏ trực tiếp tới https://xeve-sanvantri.netlify.app/ tại `assets/peakzone-install-qr.png`.
- Không thêm cache cho HTML/API/dữ liệu động; không sửa đăng nhập, chat, gọi video, check-in hoặc cấu hình Supabase.

## Triển khai Netlify
1. Sao lưu bản production hiện tại.
2. Giải nén và deploy toàn bộ thư mục `xevevantri-main` (thư mục chứa `index.html`) lên Netlify, ghi đè đúng phiên bản website.
3. Xác nhận các đường dẫn sau trả về HTTP 200:
   - `/manifest.json`
   - `/service-worker.js`
   - `/assets/icons/peakzone-v3-transparent-192.png`
   - `/assets/icons/peakzone-v3-transparent-512.png`
   - `/assets/icons/peakzone-v3-transparent-512-maskable.png`
   - `/assets/icons/peakzone-v3-transparent-apple-touch-icon.png`
   - `/assets/peakzone-install-qr.png`
4. Dùng ảnh QR `assets/peakzone-install-qr.png` để in/dán tại sân. QR dùng chung cho iPhone và Android.

## Kiểm thử thiết bị sau deploy
- Android Chrome: quét QR → mở website → chờ nút cài đặt xuất hiện → nhấn nút → xác nhận hộp thoại hệ thống → mở app từ màn hình chính.
- iPhone Safari: quét QR → mở website → xem hướng dẫn → Chia sẻ → Thêm vào màn hình chính → Thêm. Đóng hướng dẫn rồi thử mở lại bằng nút “Cài app Vân Trì”.
- Mở app từ màn hình chính: xác nhận chạy dạng standalone, không có thanh địa chỉ trình duyệt.
- Đăng nhập, chat, phòng video, check-in và các luồng dữ liệu hiện tại: chạy smoke test theo quy trình vận hành hiện có.

## Giới hạn kiểm thử
Đã kiểm tra cấu trúc gói, JSON manifest, sự tồn tại/kích thước icon và cú pháp JavaScript của phần bổ sung. Không thể xác nhận thao tác cài đặt trên Safari iPhone/Chrome Android thật hoặc production Netlify chỉ từ môi trường đóng gói. iOS không hỗ trợ cài tự động: người dùng phải xác nhận “Thêm vào màn hình chính”. Android chỉ hiện nút cài đặt khi trình duyệt phát `beforeinstallprompt` (thường là Chrome/Chromium tương thích).
