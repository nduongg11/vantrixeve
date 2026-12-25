# PEAKZONE PRO – Hướng dẫn nghiệm thu, deploy và rollback cuối cùng

**Bản nguồn:** Stage 2–6 + bộ kiểm thử nghiệm thu cuối  
**Supabase project ref đã cấu hình trong tài liệu:** `wufzdljxbwgcmslzimre`  
**Mốc lập gói:** 25/12/2026

## 1. Trạng thái bàn giao

Gói này bao gồm mã nguồn website, CSS/JS, engine DUPR, bridge kết quả xé vé, dashboard DUPR, module giải đấu, Edge Functions, các migration SQL và tests.

Các thay đổi quan trọng trong lượt nghiệm thu cuối:

- Sửa `database/60_production_preflight_stage4_5.sql`: phần foreign-key inspection dùng `ORDER BY conrelid::regclass::text, conname`, tránh lỗi `42703: column "table_name" does not exist` đã gặp.
- Thêm `tests/peakzone-final-release-acceptance.test.cjs` để khóa các điều kiện: preflight chỉ đọc, backup đúng phạm vi, migration một transaction, dispatcher có lease chung, xác nhận DUPR có row lock + UNIQUE `match_id`, giữ dữ liệu cũ, khôi phục queue đa thiết bị, RLS/audit và engine dùng chung.
- Chạy lại toàn bộ test suite sau khi thêm regression test.

## 2. Kết quả kiểm tra trong môi trường đóng gói

Chạy từ thư mục dự án:

```bash
node --test tests/*.test.cjs tests/*.test.js
```

Kết quả tại lượt nghiệm thu: **97 tests, 97 passed, 0 failed**.

Các kiểm tra cú pháp bổ sung:

- Tất cả file JavaScript trong dự án: `node --check` đạt.
- 26 khối JavaScript inline trong `index.html`: `node --check` đạt.
- 8 file TypeScript Edge Functions: `typescript.transpileModule` không có lỗi cú pháp/transpile diagnostics.
- 3 file JSON trong dự án: parse hợp lệ.
- SQL60 được xác nhận là script chỉ đọc và đã sửa ORDER BY.
- SQL62 có đúng một cặp `BEGIN`/`COMMIT` ở cấp migration; cấu trúc SQL và các hợp đồng source được test.

**Giới hạn:** TypeScript ở đây được transpile kiểm tra cú pháp, không phải type-check đầy đủ theo Deno/Supabase runtime. Không có PostgreSQL server/psql kết nối đến project production trong môi trường đóng gói; vì vậy SQL chưa được thực thi trên production. Các test concurrency kiểm tra hợp đồng khóa/transaction trong source và migration, không phải load test trên database thật. Chưa chạy kiểm thử trên điện thoại vật lý hoặc trình duyệt của người dùng.

## 3. Những gì phải bảo toàn

- Không tự tính lại các trận cũ đã hoàn tất.
- Không reset DUPR cũ về 2.500.
- `dupr` legacy chỉ là fallback cho DUPR đôi; không dùng làm DUPR đơn.
- Không xóa lịch sử trận, lịch sử điểm, thanh toán hoặc hồ sơ người chơi.
- Offline là trạng thái kết nối; không tự chuyển sang paused/left và không tự loại khỏi hàng chờ.
- Chỉ thao tác TẠM DỪNG XÉ VÉ làm `ready=false` để không ghép trận mới.
- Thanh toán là trạng thái riêng, không quyết định một trận có được cập nhật DUPR hay không.
- Mỗi trận giải đấu được chống áp dụng lặp bằng UNIQUE `match_id` và xử lý transaction/row lock.
- Audit DUPR là append-only; hoàn tác ghi event/audit mới, không xóa dấu vết cũ.

## 4. Quy trình deploy một lần

### A. Sao lưu toàn bộ trước khi migration

1. Vào đúng Supabase project `wufzdljxbwgcmslzimre`.
2. Tạo **full database backup/PITR hoặc `pg_dump` độc lập** và xác nhận có thể tải/khôi phục. Đây là lớp backup bắt buộc.
3. `database/60A_backup_before_stage4_5.sql` chỉ tạo snapshot mục tiêu trong schema `pz_backups`; không thay thế full backup, không backup Storage/Secrets/Edge Function secrets.

### B. Preflight và snapshot mục tiêu

4. Chạy `database/60_production_preflight_stage4_5.sql` trong Supabase SQL Editor. File này chỉ `SELECT`, không thay đổi dữ liệu.
5. Kiểm tra mọi nhóm cột bắt buộc đều `all_present = true`, các bảng/RLS/policy/index/FK/RPC/Realtime phù hợp. Nếu thiếu bảng/cột hoặc schema khác, dừng và đối chiếu trước khi migration.
6. Sau khi full backup đã xác nhận, chạy `database/60A_backup_before_stage4_5.sql`.
7. Lưu lại `snapshot_id` và toàn bộ kết quả `snapshot_manifest` trả về.

### C. Migration duy nhất

8. Chạy **duy nhất** `database/62_peakzone_pro_stage3_4_5_one_time_migration.sql`.
   - SQL62 gồm SQL59 (queue/dispatch) và SQL61 (tournament DUPR/audit/RLS/Realtime) trong một transaction.
   - Không chạy SQL59 hoặc SQL61 riêng nếu đã chạy SQL62.
   - SQL50–SQL58 là các migration nền đã được xử lý ở các bước trước; không chạy lại chúng.
   - Nếu SQL62 báo lỗi, transaction phải rollback; không deploy frontend/functions mới. Ghi lại toàn bộ lỗi để xử lý trước.

### D. Xác minh database

9. Chạy `database/63_post_migration_verify_stage3_4_5.sql`.
10. Xác nhận RPC bắt buộc có mặt; `UNIQUE_MATCH_GUARD` trả về đúng unique index; trigger audit tồn tại; các bảng Realtime có trong publication; snapshot manifest có dữ liệu.
11. Đối chiếu các quyền trong `DUPR_TABLE_SECURITY`: browser role không có quyền ghi event/audit; RPC nhạy cảm chỉ gọi qua service role/Edge Function đã xác thực chủ sân.

### E. Deploy Edge Functions

Liên kết đúng project ref trước khi deploy:

```bash
supabase link --project-ref wufzdljxbwgcmslzimre
supabase functions deploy pz-tournaments --project-ref wufzdljxbwgcmslzimre
supabase functions deploy pz-auto-dispatch --project-ref wufzdljxbwgcmslzimre
supabase functions deploy quick-pz-auto-dispatch --project-ref wufzdljxbwgcmslzimre
```

Không đưa `service_role` key hoặc secrets vào frontend. Giữ nguyên secrets đang cấu hình trong Supabase.

### F. Deploy website

- Nếu Netlify liên kết GitHub: commit/push **toàn bộ nội dung thư mục dự án** của gói này lên đúng repository/branch đang deploy.
- Nếu deploy thủ công: giải nén ZIP và publish toàn bộ thư mục `xevesanvantri-main` (thư mục chứa `index.html`, `assets/`, `database/`, `supabase/`, `netlify.toml`).
- Không chỉ chép vài file JS; các module, engine, bridge, CSS và cache-buster phải đi cùng nhau.
- Sau deploy, tải cứng trình duyệt (`Ctrl + Shift + R`) hoặc xóa cache site/PWA nếu đang giữ service worker cũ.

## 5. Checklist nghiệm thu sau deploy

### Xé vé / hàng chờ

- [ ] Điểm danh bằng một tài khoản khách đã có.
- [ ] Bấm BẮT ĐẦU XÉ VÉ; người chơi sang `active`.
- [ ] Tắt mạng/đóng trình duyệt ở thiết bị A; thiết bị B vẫn nhìn thấy lượt chờ và không loại người chơi do offline.
- [ ] Bấm TẠM DỪNG ở A hoặc B; thiết bị còn lại nhận `paused` và người chơi không được ghép trận mới.
- [ ] Bấm TIẾP TỤC; lượt chờ cũ được khôi phục, không tạo hàng chờ thứ hai.
- [ ] Hai dispatcher cùng chạy cho một sân: chỉ một lease hợp lệ; không tạo hai trận từ cùng một snapshot.
- [ ] Người đã `in_match` không bị ghép trận khác; sau kết thúc trận chỉ người còn `ready=true` trở lại hàng chờ.
- [ ] Đóng ứng dụng/mất mạng/đổi thiết bị không tự kết thúc phiên.

### DUPR xé vé

- [ ] Trận đơn cập nhật `duprSingles` và số trận đơn.
- [ ] Trận đôi cập nhật `duprDoubles` và số trận đôi; từng người có K riêng.
- [ ] Không có tỷ số hợp lệ thì không tính M/không cập nhật DUPR.
- [ ] Xác nhận lại cùng `match_id` không cập nhật lần hai.
- [ ] Điểm đơn không bị thay đổi bởi trận đôi và ngược lại.

### Giải đấu

- [ ] Chủ sân thấy đủ 6 tab quản trị; khách thấy 6 khu vực công khai, không thấy công cụ chủ sân.
- [ ] Mở trang giải đấu trên thiết bị mới: danh sách giải tự tải, không cần bấm Cập nhật.
- [ ] Thêm VĐV vào giải Trà Đá Vân Trì khi giải đang mở; danh sách được cập nhật.
- [ ] Nếu nhánh Knock-out đã khóa, VĐV thêm muộn được lưu pending, sơ đồ/kết quả hiện hữu không bị thay đổi.
- [ ] Nhập và xác nhận kết quả trận vòng bảng, tứ kết, bán kết, chung kết và phân hạng; mỗi trận chỉ tạo một event DUPR.
- [ ] Mở cùng một trận ở hai thiết bị và xác nhận gần đồng thời: kiểm tra một event duy nhất và lần gọi còn lại trả already-applied/xung đột được kiểm soát.
- [ ] Hoàn tác kết quả: điểm và kết quả được khôi phục; audit cũ vẫn còn.
- [ ] Thử hoàn tác một trận cũ khi có trận DUPR mới hơn: phải bị chặn cho đến khi hoàn tác theo thứ tự ngược.

### Hồ sơ / thanh toán / thiết bị

- [ ] Hồ sơ hiển thị DUPR đơn và đôi riêng biệt; nhãn cạnh tên trong trận đúng thể thức.
- [ ] Biểu đồ và lịch sử chỉ dùng dữ liệu thực, không sinh biến động giả.
- [ ] Trạng thái phiên và thanh toán hiển thị độc lập; phiên kết thúc vẫn giữ khoản chưa thanh toán.
- [ ] Kiểm tra tối thiểu Android Chrome, iPhone Safari và desktop; thử 4G/5G và Wi-Fi.
- [ ] Realtime cập nhật; khi Realtime ngắt, polling dự phòng vẫn nạp dữ liệu mới.

## 6. Rollback

### Nếu SQL62 lỗi trước COMMIT

- PostgreSQL rollback transaction; không chạy nửa SQL59/SQL61 bằng tay.
- Giữ nguyên source đang chạy; thu thập lỗi SQL và dừng deploy.

### Nếu SQL62 đã COMMIT nhưng website mới lỗi

- Dừng xác nhận kết quả mới nếu lỗi liên quan kết quả/DUPR.
- Rollback website bằng cách redeploy bản Netlify deploy trước đó hoặc revert Git commit.
- Nếu Edge Function mới lỗi, checkout đúng commit Edge Function trước đó rồi deploy lại các function tương ứng.
- Không drop `pz_tournament_dupr_events`, `pz_tournament_dupr_audit`, `pz_dispatch_locks` hoặc xóa audit để cố rollback.
- Giữ migration additive và tương thích ngược; ưu tiên forward-fix sau khi tìm nguyên nhân.

### Nếu đã phát sinh sai lệch dữ liệu production

- Ngừng ghi kết quả mới và lưu log `match_id`, `event_id`, thời điểm, request/action.
- Với một trận riêng, sử dụng chức năng Hoàn tác kết quả của chủ sân/RPC atomic; không sửa điểm trực tiếp trong JSON hoặc xóa event bằng SQL.
- Nếu hỏng dữ liệu diện rộng, dùng full backup/PITR đã xác nhận ở bước A theo quy trình restore của Supabase. SQL60A là snapshot mục tiêu hỗ trợ đối chiếu, không phải bản restore toàn bộ database.
- Sau restore, chạy lại SQL60/SQL63 và nghiệm thu trước khi mở vận hành.

## 7. Những việc chưa được thực hiện từ phiên đóng gói

- Chưa kết nối production Supabase để tạo full backup/PITR.
- Chưa chạy SQL60A, SQL62 hoặc SQL63 trong production.
- Chưa deploy ba Edge Functions lên production.
- Chưa chạy kiểm thử đồng thời thật bằng hai thiết bị đang đăng nhập vào production.
- Chưa xác nhận kết quả trên điện thoại vật lý và trình duyệt của chủ sân.

Do đó, bản ZIP là **bản nguồn đã qua kiểm thử tự động và sẵn sàng cho quy trình triển khai có kiểm soát**, không phải tuyên bố production đã cập nhật thành công.
