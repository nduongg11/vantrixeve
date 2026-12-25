# PEAKZONE – Bỏ toàn bộ nút Thoát phòng

## Đã thay đổi
- Bỏ nút THOÁT PHÒNG ở trang chủ khách.
- Bỏ nút Thoát phòng ở thanh đầu của sảnh chat/lobby.
- Bỏ nút Thoát phòng / Kết thúc xé vé của tôi ở khu vực kết quả thanh toán cá nhân.
- Bỏ nút THOÁT PHÒNG trên ảnh tổng kết; popup tổng kết được đóng bằng cách chạm ra ngoài hoặc nhấn Esc.
- Giữ nguyên các hàm xử lý phiên nội bộ, lịch sử, điểm danh, ghép trận và thanh toán; chỉ gỡ các nút giao diện cho phép khách tự thoát phòng/kết thúc phiên.
- Tăng phiên bản query của `assets/js/22-peakzone-lobby.js` để tránh trình duyệt dùng cache cũ.

## File đã sửa
- `index.html`
- `assets/js/22-peakzone-lobby.js`
- `22-peakzone-lobby.js` (bản sao đồng bộ)
- `assets/js/assets/js/22-peakzone-lobby.js` (bản sao đồng bộ)
- `assets/js/01-core-app.js` (bản module đồng bộ phần thanh toán cá nhân)

## Triển khai
Thay các file tương ứng trong dự án và deploy lại website. Không cần chạy SQL hoặc deploy Edge Function. Sau deploy, tải mới trang (Ctrl+Shift+R) hoặc đóng/mở lại PWA.
