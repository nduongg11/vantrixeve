# Bản cập nhật Sân Pickleball Vân Trì – bong bóng chat và safe-area

## Tệp trong PATCH

Giải nén và ghi đè/bổ sung đúng các đường dẫn sau vào thư mục gốc website:

- `index.html`
- `manifest.json`
- `assets/js/22-peakzone-lobby.js`

PATCH không thay thế bộ icon PNG nền trong suốt đã có ở bản logo trước. Giữ nguyên thư mục `assets/icons/` hiện tại để tiếp tục dùng logo đó.

## Thay đổi

1. **Bong bóng chat:** bỏ điều kiện ẩn launcher khi người dùng đang ở thẻ Chat toàn màn hình. Nút “Hiện bong bóng chat” giờ xóa trạng thái ẩn đã lưu và hiển thị lại biểu tượng. Trạng thái ẩn do người dùng chủ động vẫn được giữ.
2. **Vị trí bong bóng:** căn góc dưới theo `safe-area-inset-bottom` và mép phải theo `safe-area-inset-right`; trên điện thoại giữ biểu tượng 44px và độ mờ nhẹ để hạn chế che nội dung.
3. **Safe-area:** căn vùng đăng nhập, thanh trên của khách, đầu/cuối thanh bên, thông báo, thanh tải và cửa sổ chat nổi theo vùng an toàn trên/dưới của điện thoại.
4. **Tên ứng dụng:** tên hiển thị trong tiêu đề trình duyệt, màn hình đăng nhập, thanh bên, PWA Manifest và tên ứng dụng iOS đổi thành **Sân Pickleball Vân Trì**.
5. Tên file tải xuống do website tạo được đổi sang tiền tố `san-pickleball-van-tri`.

## Cài đặt Netlify

1. Sao lưu thư mục website đang triển khai.
2. Giải nén ZIP vào đúng thư mục gốc có `index.html`.
3. Cho phép ghi đè `index.html`, `manifest.json` và `assets/js/22-peakzone-lobby.js`.
4. Giữ nguyên `assets/icons/` từ bản logo nền trong suốt trước đó.
5. Deploy lại Netlify.
6. Trên điện thoại, đóng hẳn ứng dụng/web rồi mở lại. Nếu tên ứng dụng trên màn hình chính vẫn là tên cũ, xóa shortcut/PWA cũ và thêm lại từ website mới.

## Kiểm tra sau deploy

- Đăng nhập tài khoản khách có quyền vào sảnh.
- Mở Chat, bấm **Hiện bong bóng chat**; biểu tượng trà đá phải xuất hiện ở góc dưới màn hình, kể cả khi đang ở thẻ Chat.
- Chuyển về trang chính; biểu tượng vẫn còn nếu chưa chủ động ẩn.
- Kéo biểu tượng vào vùng ẩn để tắt, sau đó vào Chat và bật lại để xác nhận hoạt động hai chiều.
- Kiểm tra trên điện thoại có tai thỏ / Dynamic Island và vùng home indicator.
- Cài lại PWA để xác nhận tên **Sân Pickleball Vân Trì**.

## Kiểm tra đã thực hiện trong môi trường tạo PATCH

- 24 khối JavaScript inline trong `index.html`: kiểm tra cú pháp Node.js thành công.
- `assets/js/22-peakzone-lobby.js`: kiểm tra cú pháp Node.js thành công.
- `manifest.json`: JSON hợp lệ; các đường dẫn icon được khai báo đều tồn tại trong bộ PWA hiện tại.
- Kiểm tra tĩnh xác nhận điều kiện ẩn launcher không còn phụ thuộc vào `tab === 'chat'`.

Chưa kiểm thử tương tác trên điện thoại thật, trình duyệt standalone, hoặc phiên Supabase đang triển khai. Cần chạy các bước kiểm tra sau deploy ở trên trước khi đưa cho toàn bộ khách sử dụng.

## Lưu ý tương thích

Các tên kỹ thuật như bảng/ RPC Supabase, khóa lưu cục bộ, tên thư mục/file JavaScript và đường dẫn icon chứa chuỗi `peakzone` được giữ nguyên để không phá vỡ tích hợp đang hoạt động. Tên thương hiệu người dùng nhìn thấy đã đổi sang **Sân Pickleball Vân Trì**.
