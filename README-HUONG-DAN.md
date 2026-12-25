# PEAKZONE – Fix khách không thấy giải đã mở đăng ký

## Nguyên nhân được tìm thấy trong mã nguồn

Có ba điểm có thể khiến giải đã mở đăng ký nhưng khách không thấy:

1. API `list` của khách lọc đồng thời `published = true` và `status <> 'draft'`. Nếu phiên bản Edge Function cũ đã cập nhật `status = 'registration_open'` nhưng cờ `published` vẫn `false`, giải bị loại khỏi danh sách khách dù chủ sân thấy trong danh sách quản lý.
2. Giao diện khách chỉ xếp giải vào danh sách đang mở nếu có ít nhất một nội dung chưa khóa. Nếu tất cả nội dung đã khóa, giải bị đẩy vào nhóm thu gọn “Giải đã đóng đăng ký / đang thi đấu”, khiến khách tưởng giải biến mất.
3. Trước đây API tạo hồ sơ cộng đồng trước cả khi trả danh sách công khai. Một lỗi ở bước tạo hồ sơ có thể làm hỏng cả thao tác đọc danh sách dù phiên PEAKZONE vẫn hợp lệ.

## Cách sửa

- API khách lấy các trạng thái công khai theo `status`: `registration_open`, `registration_closed`, `in_progress`, `completed`, `cancelled`; không dùng cờ `published` cũ làm điều kiện loại giải đã mở.
- Danh sách khách đưa mọi giải `registration_open` lên phần đầu, kể cả khi từng nội dung đã khóa. Nội dung đã khóa vẫn không có nút đăng ký.
- Tác vụ đọc danh sách không cần tạo hồ sơ cộng đồng; hồ sơ chỉ được tạo khi xem chi tiết/đăng ký và các thao tác cần hồ sơ.
- Request bỏ cache trình duyệt/trung gian; thời gian cache danh sách giảm xuống 10 giây và nút cập nhật buộc tải mới.
- Khi chủ sân đổi trạng thái giải, cache danh sách giải công khai và bảng thi đấu được xóa.
- Tăng phiên bản cache của `index.html` cho module giải đấu và module Push.

## File thay trong PATCH

1. `index.html`
2. `assets/js/27-peakzone-tournaments.js`
3. `supabase/functions/pz-tournaments/index.ts`

## Triển khai

1. Giải nén PATCH vào thư mục dự án, giữ nguyên đúng đường dẫn và ghi đè 3 file nêu trên.
2. Deploy Edge Function từ thư mục dự án:

   ```bash
   supabase functions deploy pz-tournaments
   ```

3. Publish frontend lên Netlify.
4. Mở trang khách, đăng nhập PEAKZONE, vào mục **Đăng ký**, nhấn **Cập nhật danh sách giải**.
5. Kiểm tra ở máy chủ sân: giải vẫn có trạng thái **Đang mở đăng ký**. Ở máy khách, giải phải xuất hiện. Nếu tất cả nội dung bị khóa, khách thấy thẻ giải nhưng nút đăng ký không khả dụng.

## Cơ sở dữ liệu

Không cần SQL migration mới. Không xóa hoặc thay đổi dữ liệu hiện có.

## Kiểm tra đã chạy trong môi trường mã nguồn

- `node --check` cho `27-peakzone-tournaments.js`.
- Kiểm tra cú pháp TypeScript bằng TypeScript transpile parser.
- Kiểm tra 26 khối JavaScript nhúng trong `index.html`.
- 12 bài test dự án hiện có.
- Test mới `peakzone-open-registration-visibility.test.cjs`.
- Kiểm tra cấu trúc ZIP.

Chưa chạy được kiểm thử đầu-cuối với Supabase/Netlify đang vận hành vì không có quyền truy cập project thật trong phiên này. Nếu vẫn không thấy sau triển khai, cần so sánh `court_code` của giải với `court_code` của phiên đăng nhập khách; API cố ý không trả giải của sân khác.
