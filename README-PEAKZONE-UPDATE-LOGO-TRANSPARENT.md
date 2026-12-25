# PEAKZONE – PATCH logo trong suốt và cập nhật PWA

## Nội dung

Bản PATCH này dựa trên bản chat/PWA gần nhất và thay toàn bộ biểu tượng ứng dụng nền đen bằng logo PNG trong suốt do người dùng cung cấp.

Các phần chức năng chat/PWA đã có trong bản trước được giữ lại, gồm:
- Chạm bên ngoài cửa sổ chat nổi để đóng cửa sổ.
- Giữ bong bóng chat nhỏ, mờ trên trang khi phù hợp; trạng thái ẩn được lưu.
- Có nút quay lại danh sách hội thoại.
- Trang cài đặt PWA và hướng dẫn cài PEAKZONE trên màn hình chính.
- Bộ xử lý chat và thông báo đã có trong patch trước.

## Tệp cần thay thế / bổ sung

Giải nén ZIP vào thư mục gốc website PEAKZONE, giữ nguyên cấu trúc thư mục và cho phép ghi đè:

- `index.html`
- `manifest.json`
- `assets/js/17-push-notifications.js`
- `assets/js/22-peakzone-lobby.js`
- `assets/icons/peakzone-v3-transparent-192.png`
- `assets/icons/peakzone-v3-transparent-512.png`
- `assets/icons/peakzone-v3-transparent-512-maskable.png`
- `assets/icons/peakzone-v3-transparent-apple-touch-icon.png`
- `assets/icons/peakzone-v3-transparent-32.png`
- `assets/icons/peakzone-v3-transparent-48.png`
- `assets/icons/peakzone-v3-transparent-favicon.ico`
- `assets/icons/peakzone-logo-transparent-source.png` (ảnh master để dùng lại khi cần)

## Cài đặt lên Netlify

1. Sao lưu bản đang chạy.
2. Giải nén toàn bộ ZIP vào đúng thư mục gốc deploy (thư mục đang chứa `index.html`).
3. Ghi đè tệp khi được hỏi.
4. Deploy lại Netlify.
5. Mở website bằng tab ẩn danh hoặc xóa cache website rồi tải lại để kiểm tra logo trình duyệt.

## Cập nhật icon đã cài trên màn hình chính

Trình duyệt và hệ điều hành có thể lưu icon PWA cũ riêng với cache trang web. Nếu biểu tượng ngoài màn hình chính vẫn là hình cũ sau khi deploy:

- Android: gỡ shortcut/ứng dụng PEAKZONE cũ khỏi màn hình chính, mở lại website bằng Chrome và cài lại từ menu Chrome hoặc nút cài đặt trên PEAKZONE.
- iPhone: xóa biểu tượng web app cũ khỏi Màn hình chính, mở website bằng Safari, chọn Chia sẻ → Thêm vào Màn hình chính.

Việc xóa shortcut cũ không xóa dữ liệu tài khoản trên Supabase. Không xóa dữ liệu trang web trong phần cài đặt trình duyệt trừ khi đã cân nhắc các phiên đăng nhập được lưu cục bộ.

## Lưu ý nền tảng

Logo PNG được xuất với alpha trong suốt. Một số launcher có thể tự đặt màu nền cho vùng trong suốt của icon; màu hiển thị vùng trống khi đó do hệ điều hành quyết định, không phải nền đen nằm trong file logo.

Website/PWA chỉ có biểu tượng lối tắt trên màn hình chính. Nó không duy trì bong bóng chat phủ lên các ứng dụng khác khi PEAKZONE đã đóng; tính năng đó cần ứng dụng di động native và quyền hệ thống tương ứng.

## Kiểm tra đã thực hiện cho bản này

- Đã xác nhận các PNG biểu tượng có kênh alpha và pixel góc trong suốt.
- Đã xác nhận manifest JSON hợp lệ và đường dẫn icon có trong gói.
- Đã cập nhật URL cache-busting trong HTML để tránh tiếp tục tham chiếu bộ icon cũ.
- Các kiểm tra cú pháp JavaScript và tính toàn vẹn ZIP được chạy trước khi bàn giao.

Chưa kiểm thử cài đặt/hiển thị icon trên thiết bị Android và iPhone thật trong phiên này.
