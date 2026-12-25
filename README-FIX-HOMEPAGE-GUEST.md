PEAKZONE — BẢN SỬA LỖI TRANG CHỦ / TRANG KHÁCH

Nguyên nhân: UI cài đặt PWA và thẻ đóng </script> đã bị đặt nhầm bên trong template HTML của chức năng in báo cáo chốt ca. Trình duyệt hiểu </script> đó là kết thúc script trang, làm phần JavaScript còn lại bị hiển thị thành văn bản và khiến các màn hình dùng chung mã nguồn bị ảnh hưởng.

Đã sửa:
- Giữ nguyên bản mã nguồn ổn định chat/cuộc gọi làm nền.
- Chuyển CSS PWA vào phần head.
- Chuyển giao diện hướng dẫn cài PWA và controller ra cuối body, bên ngoài mọi script và template in/Excel.
- Không thay đổi schema, bảng dữ liệu, thông tin Supabase hoặc luồng đăng nhập/đặt sân/check-in.

Triển khai:
1. Sao lưu site đang chạy trên Netlify.
2. Giải nén ZIP.
3. Deploy toàn bộ nội dung thư mục xevevantri-main lên Netlify.
4. Sau deploy, mở site bằng cửa sổ riêng tư hoặc xóa cache/site data; kiểm tra trang chủ sân, trang khách, quản trị và chức năng in báo cáo.

Lưu ý: Đây là kiểm tra và sửa mã nguồn tĩnh. Chưa deploy lên Netlify và chưa xác minh bằng tài khoản production.
