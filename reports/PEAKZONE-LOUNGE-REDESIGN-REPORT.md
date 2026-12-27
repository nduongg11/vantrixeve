# PEAKZONE / VÂN TRÌ PICKLEBALL – SẢNH TRÀ ĐÁ HOMEPAGE REDESIGN

**Ngày cập nhật:** 27/12/2026  
**Mẫu tham chiếu:** Ảnh giao diện điện thoại do người dùng cung cấp trong lượt cập nhật này.  
**Phạm vi:** Trang chủ khách Sảnh Trà Đá, UI/UX mobile-first, responsive và tương tác frontend.  
**Nguyên tắc:** Giữ nguyên backend, database, RPC/API và nghiệp vụ hàng chờ/ghép trận.

## 1. Phạm vi sửa đúng theo ảnh tham chiếu

Lần cập nhật này tập trung vào **trang chủ Sảnh Trà Đá (`guestHomeCard`)**, không lấy cửa sổ phòng chờ riêng `#pzl` làm màn hình trang chủ. Bố cục được tổ chức theo mẫu điện thoại đã gửi:

1. Header thương hiệu Vân Trì và tên Sảnh Trà Đá.
2. Banner điểm danh xé vé và thông tin khung giờ.
3. Thẻ phòng chờ ghép trận, số người trong hàng chờ, avatar có dữ liệu và bộ đếm thời gian.
4. Khu vực trận đấu đang diễn ra sử dụng section trận đấu hiện có.
5. Bảng tin cộng đồng và danh sách thành viên online.
6. Các tiện ích cũ được gom vào nhóm thu gọn, không xóa khỏi trang.
7. Bottom navigation năm mục, có nút cộng đồng ở giữa.
8. Thanh hành động xé vé ghim phía trên Bottom Navigation, hiển thị theo trạng thái hiện có.

Mobile dùng một cột. Ở màn hình từ 900px trở lên, trận đấu nằm ở cột nội dung chính và bảng tin/thành viên online nằm ở cột phụ.

## 2. Đối chiếu nghiệp vụ

| Luồng/chức năng | Cách xử lý sau redesign |
|---|---|
| Điểm danh | Nút trên banner mở đúng luồng Lobby hiện tại (`PZLobbyOpen`); không thay thế bằng trạng thái giả. |
| Chọn/chỉnh khung giờ | Tiếp tục dùng giao diện chọn giờ hiện hữu; khung giờ trên banner đọc từ trạng thái Lobby/phòng đang chọn. |
| Bắt đầu xé vé | Thanh ghim gọi `PZLobbySetReady(true)` thông qua trạng thái thực tế; không tạo RPC hay hàng chờ mới. |
| Tạm dừng xé vé | Cùng một nút gọi `PZLobbySetReady(false)` khi trạng thái đang ready. |
| Tiếp tục xé vé | Cùng một nút đổi về BẮT ĐẦU XÉ VÉ khi trạng thái đã được xác nhận là chưa ready. |
| Loading/chống bấm lặp | Có busy guard và disabled state trong thời gian chờ thao tác. Giao diện đọc lại trạng thái sau khi xử lý; không tự nhận thành công. |
| Thành viên chờ/online | Đọc snapshot cache Lobby hiện có qua getter chỉ đọc; không thêm dữ liệu thành viên giả. |
| Thời gian chờ | Đọc timestamp queue/ticket hiện có; nếu không có mốc thời gian thì hiển thị placeholder. |
| Trận đấu | Dùng khu vực `#gSecLive` và dữ liệu trận đấu đang có. |
| Bảng tin | Dùng bản xem trước của bài viết thật đã được module Cộng đồng tải trong phiên; không tạo bài viết hoặc tác giả giả. Nếu chưa có cache, hiển thị trạng thái chờ tải và nút mở Cộng đồng. |
| Hồ sơ, bảng xếp hạng, đăng ký, giải đấu, điều phối, gọi đồ, phòng cờ/chat/gọi | Giữ nguyên module/điểm vào cũ và đưa các lối tắt trang chủ vào nhóm tiện ích thu gọn khi phù hợp. |

## 3. Thay đổi mã nguồn

| File | Thay đổi |
|---|---|
| `assets/js/29-peakzone-lounge-home.js` | Bundle mới dựng lại trang chủ khách theo ảnh tham chiếu; mobile-first layout, attendance banner, queue card, feed preview, online roster, sticky CTA, bottom navigation và utility group. |
| `assets/js/22-peakzone-lobby.js` | Bổ sung timestamp hàng chờ vào trạng thái hiển thị và getter online roster chỉ đọc; không đổi RPC/thuật toán ghép trận. |
| `22-peakzone-lobby.js` | Đồng bộ bản mirror ở root. |
| `assets/js/assets/js/22-peakzone-lobby.js` | Đồng bộ bản mirror lồng. |
| `assets/js/25-peakzone-community.js` | Bổ sung accessor chỉ đọc cho một bài viết đã có trong cache; phát event sau khi render để homepage cập nhật. Không phát sinh request tải cộng đồng mới chỉ để làm preview. |
| `index.html` | Nạp bundle homepage sau các script guest/lobby cần thiết. |
| `tests/peakzone-lounge-home-redesign.test.cjs` | Bài test kiểm tra nối module, dùng dữ liệu thực, CTA dùng hàm hiện tại, safe area và không hard-code mẫu người dùng. |

Ba bản sao `22-peakzone-lobby.js` đã được so sánh SHA-256 và giống hệt nhau.

## 4. Kiểm thử

### Kiểm tra mã nguồn và test tự động

- `node --check assets/js/29-peakzone-lounge-home.js`: PASS.
- `node --check assets/js/22-peakzone-lobby.js`: PASS.
- `node --check assets/js/25-peakzone-community.js`: PASS.
- `node tests/peakzone-lounge-home-redesign.test.cjs`: PASS.
- Test suite có thể chạy trong Node hiện tại, loại trừ riêng `tests/peakzone-board-server-move.test.cjs`: **113/113 PASS**.

### Ngoại lệ của một test cũ

Khi chạy toàn bộ test suite, `tests/peakzone-board-server-move.test.cjs` không khởi chạy được do test import trực tiếp Supabase Edge Function TypeScript `supabase/functions/pz-board-move/index.ts` bằng Node hiện tại và phát sinh `ERR_UNKNOWN_FILE_EXTENSION: Unknown file extension ".ts"`. File test/Edge Function này không được sửa trong redesign. Vì vậy không ghi nhận toàn bộ suite là xanh: kết quả là 113 test pass và 1 test không chạy được do loader môi trường.

### Responsive và browser preview

CSS có breakpoint mobile `max-width:420px` và layout hai cột từ `min-width:900px`; bottom navigation và sticky action có dùng `env(safe-area-inset-bottom)`, đồng thời có `prefers-reduced-motion`.

**Chưa xác minh runtime trên trình duyệt ở các viewport thực.** Chromium/Playwright trong môi trường xử lý hiện tại bị chặn khi mở cả `localhost` và `file://` với `ERR_BLOCKED_BY_ADMINISTRATOR`. Vì vậy không tạo ảnh chụp mới và không đưa kết quả đo tràn ngang/chồng lấn như một kết quả runtime. Các ảnh preview cũ từng nhắm nhầm cửa sổ phòng chờ `#pzl` đã được loại khỏi gói để tránh gây hiểu nhầm.

## 5. Những phần chưa nghiệm thu

Chưa có tài khoản phiên hoạt động và Supabase/Realtime thật để chạy end-to-end. Chưa xác nhận trực tiếp:

- Điểm danh, chỉnh giờ, bắt đầu/tạm dừng/tiếp tục và khôi phục hàng chờ giữa nhiều thiết bị.
- Thành viên online/trạng thái hàng chờ cập nhật giữa các phiên thật.
- Bảng tin cộng đồng với bài viết, ảnh/video và Realtime trên tài khoản thật.
- Chat, cuộc gọi thoại/video, bàn phím ảo và Safe Area trên iOS/Android vật lý.
- Các module khác sau khi deploy thực tế.

Lighthouse, LCP, INP, CLS, CPU và memory trên thiết bị thật **chưa được đo**. Không tuyên bố đạt các mục tiêu Core Web Vitals khi chưa có phép đo.

## 6. Bảo toàn phạm vi

Không chỉnh sửa database schema/migration, Edge Function, server logic, thuật toán ghép trận, cấu trúc phiên, RPC hiện có hoặc kênh Realtime. Các thay đổi Lobby và Community chỉ bổ sung dữ liệu đọc ở frontend để hiển thị trên trang chủ; hành động điểm danh/xé vé tiếp tục dùng luồng hiện hữu.

---

**Kết luận:** Mã nguồn đã được cập nhật để redesign đúng trang chủ mobile theo ảnh tham chiếu, thay vì chỉ chỉnh cửa sổ phòng chờ riêng. Bộ test khả thi đạt 113/113; còn giới hạn xác minh browser, backend realtime và thiết bị thật như mô tả ở trên.
