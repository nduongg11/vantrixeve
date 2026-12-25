# Sân Pickleball Vân Trì – gói triển khai Production cho Netlify

## Vì sao có gói này?
Trong gói nguồn được cung cấp, `index.html` nằm trong `xevevantri-main/PEAKZONE_PUBLIC_BOARDROOMS/` thay vì ở cấp gốc. Nếu Netlify xuất bản thư mục cha, site có thể deploy thành công nhưng URL Production trả về 404.

Gói này đã được làm phẳng: `index.html`, `assets/`, `manifest.json`, `service-worker.js` và `netlify.toml` nằm ngay ở cấp gốc của thư mục triển khai.

## Cách cập nhật đúng site Production đang có
1. Giải nén ZIP này trên máy. Mở thư mục `PEAKZONE_NETLIFY_PRODUCTION_ROOT` và kiểm tra thấy ngay `index.html`, `assets/`, `manifest.json`, `netlify.toml`.
2. Vào Netlify Dashboard → mở đúng site `xevesanvantri` → **Deploys**.
3. Ở trang Deploys của đúng site đó, dùng vùng **Deploy manually / drag and drop** ở cuối trang (hoặc khu vực tải deploy thủ công được Netlify hiển thị).
4. Kéo **cả thư mục `PEAKZONE_NETLIFY_PRODUCTION_ROOT` đã giải nén** vào vùng deploy của site đang mở. Không kéo ZIP patch trước đây; không tải lên thư mục `xevevantri-main` hoặc thư mục cha chứa `PEAKZONE_PUBLIC_BOARDROOMS`.
5. Sau khi Netlify báo Published/Production, mở `https://xevesanvantri.netlify.app/` bằng tab ẩn danh.

Quan trọng: Không dùng `app.netlify.com/drop` nếu mục tiêu là cập nhật domain Production hiện có; Netlify Drop có thể tạo site mới. Hãy thao tác trong trang Deploys của site hiện tại.

## Kiểm tra ngay sau deploy
Trong Netlify → Deploys → mở deploy Production mới nhất → Deploy File Explorer. Ở cấp gốc phải thấy:
- `index.html`
- `netlify.toml`
- `manifest.json`
- `service-worker.js`
- `assets/`

Nếu `index.html` không nằm ngay cấp gốc trong Deploy File Explorer, deploy vẫn chọn sai thư mục.

## Lưu ý
- Gói này giữ nguyên code frontend, assets, module chat và cấu hình Supabase hiện có; không tự động thay đổi cấu hình database.
- `database/41_peakzone_chat_polls.sql` được kèm để tham chiếu. Chỉ chạy migration này nếu chưa chạy trước đó; không chạy lặp lại nếu đã áp dụng thành công.
- Không chia sẻ khóa Supabase/service-role hoặc biến môi trường bí mật trong ảnh chụp màn hình.
- Nếu bản deploy thủ công ở site hiện tại vẫn không hoạt động, cần ảnh chụp Deploy File Explorer của Production deploy và Deploy summary/log để kiểm tra chính xác deploy ID, publish directory và lỗi publish.
