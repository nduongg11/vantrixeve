# PEAKZONE – Nhập danh sách VĐV, nhập bảng có sẵn và hồ sơ DUPR

Bản cập nhật này bổ sung công cụ cho chủ sân nhập danh sách vận động viên/đội vào từng nội dung giải, gán bảng có sẵn, và hiển thị hồ sơ VĐV cùng điểm DUPR trong mục Giải đấu.

## 1. File thay đổi

- `index.html` – tăng cache version để trình duyệt tải module giải đấu mới và giữ các phiên bản module Push đã có.
- `assets/js/27-peakzone-tournaments.js` – giao diện nhập roster, đọc CSV/TXT, tạo CSV mẫu, phân bảng, tab hồ sơ VĐV và thống kê DUPR.
- `supabase/functions/pz-tournaments/index.ts` – action `import_roster`, trả tên VĐV nhập thủ công trong chi tiết giải, không ghi đè DUPR nhập tay khi khóa danh sách.
- `database/55_peakzone_tournament_manual_roster.sql` – migration bổ sung cột danh sách nhập thủ công và RPC service-role-only.

## 2. Cách chủ sân nhập danh sách

1. Mở **Giải đấu → Quản lý** một giải.
2. Mở nội dung thi đấu cần nhập (Đơn nam, Đôi nam, Đôi nam nữ, ...).
3. Mở khung **Nhập danh sách vận động viên**.
4. Chọn **Tải file mẫu CSV**, điền dữ liệu, hoặc dán trực tiếp vào ô danh sách.
5. Có thể tải file `.csv`/`.txt` tối đa 2 MB. Nếu làm bằng Excel, hãy dùng **Save As → CSV UTF-8** trước khi tải. Không tải trực tiếp `.xlsx`.
6. Bấm **Nhập danh sách** và xác nhận số lượng.

Danh sách nhập được ghi nhận là đã xác nhận tham gia. Nếu nội dung đã có lịch nhưng chưa có kết quả, lịch chưa đấu có thể được tạo lại sau khi chủ sân lưu phân bảng. Nếu đã có tỷ số/kết quả hoặc nhánh Knock-out đã khóa, hệ thống từ chối nhập để bảo vệ dữ liệu.

## 3. Định dạng dữ liệu

### Nội dung đơn

Mỗi dòng:

`Tên VĐV | DUPR | Bảng (không bắt buộc)`

Ví dụ:

```text
Nguyễn Văn A | 4.25 | A
Trần Thị B |  | B
Lê Văn C | 3.80 | Bảng A
```

Có thể bỏ DUPR và chỉ ghi bảng:

```text
Phạm Văn D | A
```

### Nội dung đôi

Mỗi dòng:

`Tên VĐV 1 | DUPR 1 | Tên VĐV 2 | DUPR 2 | Bảng (không bắt buộc)`

Ví dụ:

```text
Nguyễn Văn A | 4.25 | Trần Văn B | 4.10 | A
Lê Văn C |  | Phạm Văn D | 3.75 | Bảng B
```

Nếu không nhập DUPR VĐV 2 nhưng có bảng, để trống cột DUPR 2:

```text
Lê Văn C | 4.00 | Phạm Văn D | | B
```

Các cột có thể phân tách bằng `|`, tab, dấu phẩy hoặc dấu chấm phẩy. Tên bảng như `A`, `B`, `C`, `Bảng A` được chuẩn hóa về nhãn `A`, `B`, `C`.

## 4. Cách nhập bảng đã bốc thăm sẵn

- Ghi tên bảng ở cột cuối của từng dòng, ví dụ `A`, `B`, `C`.
- Khi nhập, hệ thống tìm bảng đã có cùng nhãn; nếu chưa có thì tạo bảng mới.
- Sau khi nhập, bấm **Khóa danh sách + snapshot DUPR**.
- Mở phần **Danh sách bảng**. Những VĐV đã có bảng được chọn sẵn; các VĐV chưa có bảng cần được gán.
- Bấm **Lưu danh sách bảng & tạo lịch** để lưu danh sách và tạo lại lịch vòng bảng.

Nếu không có bảng sẵn, để trống cột cuối, khóa danh sách, sau đó bấm **Chia bảng & tạo lịch** để hệ thống chia tự động. Nếu bấm bốc thăm tự động trong khi đã có phân bảng nhập tay, giao diện sẽ hỏi xác nhận vì thao tác đó sẽ thay thế bảng đã nhập.

Mọi đội/VĐV đã được duyệt (kể cả người đăng ký trực tuyến) phải được xếp vào đúng một bảng trước khi lưu phân bảng.

## 5. Hồ sơ VĐV và DUPR

- Mục **Giải đấu → Hồ sơ VĐV & DUPR** hiển thị những VĐV/đội đã được xác nhận.
- Hồ sơ PEAKZONE lấy điểm từ snapshot người chơi hiện có khi chủ sân khóa danh sách.
- VĐV chủ sân nhập thủ công được gắn nhãn nguồn rõ ràng; điểm này là dữ liệu do chủ sân khai báo, không được khẳng định là đã xác minh với DUPR.
- Hệ thống hiển thị điểm theo nội dung Đơn/Đôi, điểm trung bình và khoảng điểm của nhóm có điểm thực tế/được khai báo.
- Mốc mặc định theo giới tính (nếu hồ sơ chưa có DUPR) chỉ được hiển thị là **mốc tham khảo**, không bị tính vào thống kê DUPR trung bình.

Bản cập nhật này không kết nối trực tiếp tới tài khoản/API DUPR. Nó sử dụng dữ liệu DUPR đã có trong PEAKZONE hoặc điểm do chủ sân nhập và đánh dấu nguồn tương ứng.

## 6. Triển khai

### Bước 1 – Backup

Tải bản ZIP hiện tại hoặc tạo một bản sao trước khi thay thế.

### Bước 2 – Supabase SQL Editor

Chạy toàn bộ file:

`database/55_peakzone_tournament_manual_roster.sql`

Chạy sau SQL45 và SQL54. Migration chỉ thêm cột, index, constraint và RPC; không xóa các đăng ký hay hồ sơ đã có.

### Bước 3 – Thay frontend

Thay:

- `index.html`
- `assets/js/27-peakzone-tournaments.js`

Sau đó publish frontend lên Netlify.

### Bước 4 – Deploy Edge Function

Thay:

`supabase/functions/pz-tournaments/index.ts`

Tại thư mục gốc dự án, chạy PowerShell:

```powershell
supabase functions deploy pz-tournaments --project-ref wufzdljxbwgcmslzimre --no-verify-jwt
```

`--no-verify-jwt` được giữ theo cấu hình hiện tại của dự án; Edge Function vẫn xác thực bằng session PEAKZONE hoặc token chủ sân bên trong.

### Bước 5 – Tải mới website

Mở website rồi nhấn `Ctrl + Shift + R` để tránh cache cũ.

Không cần chạy SQL khác ngoài SQL55 cho chức năng nhập danh sách. Không cần deploy lại `pz-community` hoặc `pz-send-push` chỉ vì tính năng này.

## 7. Kiểm tra đã thực hiện

- JavaScript module giải đấu: `node --check`.
- Edge Function TypeScript: transpile syntax check.
- 13 file smoke/regression tests: đạt.
- Kiểm tra tĩnh migration: cột mới, nullable profile ID cho manual roster, duplicate prevention, giới hạn DUPR, group-label normalization, RPC chỉ cấp quyền thực thi cho `service_role`.
- Kiểm tra gói ZIP: sẽ được thực hiện trước khi bàn giao.

Chưa chạy migration trên Supabase thật hoặc kiểm thử ghi dữ liệu trên tài khoản sân thật. Sau triển khai, chủ sân nên thử một nội dung đơn và một nội dung đôi với một danh sách CSV nhỏ trước khi nhập roster giải chính thức.
