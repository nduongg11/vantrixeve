# Cập nhật chat riêng, sảnh chờ cuộc gọi và biểu tượng ứng dụng

## Nội dung đã chỉnh

1. **Danh sách chat riêng:** danh sách hội thoại 1–1 đã có tin nhắn hiển thị ngay bên dưới phòng chung trên cả điện thoại và laptop. Các hội thoại được sắp xếp theo tin nhắn mới nhất; ô tìm kiếm vẫn tìm được mọi thành viên để bắt đầu chat mới.
2. **Chat trên điện thoại:** đặt cỡ chữ trường nhập tối thiểu 16px để Safari iPhone không tự phóng to khi chạm vào ô nhập; giữ vùng danh sách và vùng tin nhắn cuộn độc lập, hạn chế nhảy bố cục.
3. **Sảnh chờ trong cuộc gọi:** có nút “Sảnh chờ” ngay trên thanh cuộc gọi. Nút này đưa giao diện về sảnh chờ nhưng không tự ngắt cuộc gọi; có thể quay lại thẻ Cuộc gọi để tiếp tục.
4. **Khôi phục giao diện sau cuộc gọi:** khi bấm rời cuộc gọi, kết nối bị ngắt hoặc cuộc gọi không kết nối được, ứng dụng trở về sảnh chờ và hiện lại thanh điều hướng.
5. **Cuộc gọi đến:** thay hộp thoại xác nhận mặc định bằng cửa sổ cuộc gọi đến riêng, có nút nhận/từ chối và nhạc chuông hai âm luân phiên khi trang đang mở.
6. **Biểu tượng app:** tạo bộ icon nền đen, dùng đúng logo Vân Trì Pickleball đã có trong dự án; đồng bộ icon PWA, maskable, favicon và Apple Touch Icon. Tên ứng dụng vẫn là “Sân Pickleball Vân Trì”.

## Cài đặt

1. Sao lưu website đang chạy.
2. Giải nén gói cập nhật vào thư mục gốc website, nơi có `index.html`.
3. Cho phép ghi đè `index.html`, `manifest.json`, `assets/js/22-peakzone-lobby.js` và các tệp trong `assets/icons/`.
4. Deploy lại website lên Netlify.
5. Trên điện thoại, đóng hẳn ứng dụng/PWA rồi mở lại. Nếu biểu tượng cũ vẫn còn, xóa shortcut/PWA cũ và cài lại từ website.

## Kiểm tra sau khi deploy

- Mở Trò chuyện trên điện thoại: phòng chung và các cuộc chat riêng đã có tin nhắn phải cùng xuất hiện trong danh sách.
- Chạm ô tìm kiếm và ô nhập tin nhắn: giao diện không tự phóng to.
- Đang gọi video, bấm “Sảnh chờ”: về sảnh nhưng cuộc gọi vẫn kết nối; chọn thẻ Cuộc gọi để quay lại.
- Bấm “Rời cuộc gọi”: sảnh chờ và thanh điều hướng xuất hiện lại.
- Dùng tài khoản khác gọi đến khi trang đang mở: cửa sổ cuộc gọi đến và nhạc chuông xuất hiện; thử cả nhận và từ chối.
- Cài lại PWA và kiểm tra icon nền đen với logo Vân Trì Pickleball.

## Giới hạn cần biết

- Nhạc chuông trong trang hoạt động khi website đang mở và trình duyệt cho phép phát âm thanh. Khi ứng dụng đã đóng hoặc chạy nền hoàn toàn, muốn nhận cuộc gọi đến như ứng dụng điện thoại cần thêm luồng push signaling phía máy chủ/Edge Function và kiểm tra quyền thông báo trên từng hệ điều hành; gói này không thay đổi Supabase SQL, Secrets hay Edge Functions.
- Chưa kiểm thử trực tiếp trên thiết bị iPhone/Android thật hoặc phiên Netlify Production. Các kiểm tra cú pháp và smoke tests trong dự án đã chạy thành công.
