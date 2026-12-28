# PATCH VÂN TRÌ — PHÒNG CỜ + SÂM LỐC + PHỎM + XU ẢO

Đây là patch cập nhật cho dự án Vân Trì hiện có, không phải bản website độc lập. Patch giữ phần Cờ vua/Cờ tướng và hệ thống phòng công khai hiện tại, đồng thời bổ sung hai trò chơi bài và hệ thống xu cược ảo.

## 1. Nội dung cập nhật

### Giao diện và phòng chơi

- Giao diện phòng trò chơi theo bộ mẫu Vân Trì: xanh navy, xanh dương và vàng cam; tối ưu bố cục điện thoại.
- Danh mục và form tạo phòng có đủ **Cờ vua, Cờ tướng, Sâm lốc, Phỏm**.
- Cờ vua/Cờ tướng: 2 ghế. Sâm lốc/Phỏm: 2–4 ghế.
- Giữ luồng phòng công khai: tạo mã/tên phòng, vào xem, xin ghế, duyệt người chơi, bắt đầu ván, làm mới và xóa phòng.
- Không cho xin/duyệt ghế mới khi ván đang diễn ra. Không cho xóa phòng khi ván còn chạy; người chơi phải kết thúc hoặc xin thua trước.

### Luật Sâm lốc — bộ luật mặc định trong patch

- Chia 10 lá mỗi người; người có **3 bích** mở lượt đầu và phải đánh ra 3 bích trong bộ đầu tiên.
- Nhận diện bài đơn, đôi, bộ ba, tứ quý và sảnh liên tiếp từ 3 đến A; sảnh không chứa 2.
- Chặn theo cùng loại và số lượng lá; chất phân định khi bài đơn/đôi cùng hạng. Tứ quý chặt một lá 2 và tứ quý lớn hơn chặt tứ quý nhỏ hơn.
- Có bỏ lượt; khi tất cả người còn lại bỏ lượt, người đánh cuối mở vòng mới.
- Không được kết thúc ván bằng một lá 2 đơn.
- Có **Báo Sâm**; nếu người báo bị chặn, kết quả ghi nhận người chặn và phạt 20 điểm theo bộ luật mặc định.
- Kiểm tra tới trắng ở mọi ghế: tứ quý 2, năm đôi, sảnh rồng 10 lá hoặc 10 lá đồng màu.
- Khi kết thúc, hiển thị người thắng và điểm bài còn của các đối thủ.

### Luật Phỏm — bộ luật mặc định trong patch

- Chia 10 lá cho người đi đầu, 9 lá cho các người còn lại; đi đầu đánh bỏ trước, các lượt sau rút nọc hoặc ăn lá rác hợp lệ rồi đánh bỏ.
- Phỏm gồm bộ cùng hạng (3–4 lá) hoặc dây cùng chất từ 3 lá trở lên. Dây hỗ trợ A-2-3 và Q-K-A; không nối vòng K-A-2.
- Chỉ được ăn lá rác khi lá đó ghép được thành phỏm. Có kiểm tra Ù sau khi rút/ăn và sau khi đánh bỏ.
- Hết vòng, từng người **hạ phỏm**; hệ thống chọn cách ghép phỏm hợp lệ để giảm bài rác. Sau đó có thể **gửi bài** rác vào phỏm của người khác nếu nối hợp lệ.
- Có chốt: ăn lá rác ở lượt chốt làm người đánh lá đó chịu thêm 5 điểm. Ù khi ăn chốt được đánh dấu là trường hợp đền ăn chốt trong kết quả.
- Tính điểm bài rác: A=1, 2=2, J=11, Q=12, K=13; lá 3–10 tính theo số. Người không có phỏm bị đánh dấu **Móm** và xếp cuối; điểm số thấp nhất thắng, đồng điểm thì chia pot.

*Lưu ý về biến thể:* Sâm lốc và Phỏm có nhiều luật bàn/địa phương. Patch chọn một bộ luật mặc định để các phòng chơi thống nhất. Phạt 20 điểm khi Báo Sâm bị chặn và +5 điểm chốt là điểm trò chơi; chúng không tự động trừ/thưởng thêm xu ngoài pot cược cơ bản. “Đền ăn chốt” được ghi nhận trong kết quả nhưng không nhân thêm một pot phụ.

### Xu ảo và cược trong phòng

- Ví của mỗi tài khoản được khởi tạo **1.000 xu** khi tạo ví lần đầu; có thể nhận **100 xu miễn phí mỗi ngày** theo ngày Việt Nam.
- Khi tạo phòng, chủ phòng chọn mức cược mỗi người: **Miễn phí, 10, 50, 100, 500 hoặc 1.000 xu**.
- Xu chỉ bị trừ khi chủ phòng bắt đầu ván. Máy chủ khóa xu cược của tất cả ghế đang chơi trong một giao dịch database; nếu một người không đủ xu thì ván không bắt đầu và chưa ai bị trừ.
- Người thắng nhận pot; nếu nhiều người đồng hạng thì chia đều, phần dư được phân bổ lần lượt theo ghế. Ván hòa/không có người thắng sẽ hoàn lại tiền cược.
- Người xin thua hoặc mất kết nối: người chơi còn lại được kết toán theo trạng thái phòng; nếu không còn đối thủ trực tuyến thì hoàn cược.
- Có sổ lịch sử giao dịch xu; số dư không được sửa trực tiếp từ trình duyệt. Xu không mua bán, không nạp/rút và không quy đổi thành tiền thật.

### Riêng tư và kiểm tra máy chủ

- Chia bài bằng Edge Function phía máy chủ; mỗi lượt bài đều được kiểm tra trước khi ghi vào Supabase.
- Danh sách phòng chỉ trả bài trên tay của chính người gọi; ẩn bài đối thủ, nọc Phỏm và lá bài rút riêng trong lịch sử lượt đi.
- Mức cược được giữ trong escrow ở database; kết toán được thực hiện tại RPC phía máy chủ để tránh tự sửa số dư bằng JavaScript trình duyệt.
- Cờ vua/Cờ tướng vẫn đi qua kiểm tra nước đi ở Edge Function hiện hữu.

## 2. Cài patch

**Bước 1 — Sao lưu**

Sao lưu thư mục website và database Supabase trước khi thay file/chạy SQL.

**Bước 2 — Chép file**

Giải nén ZIP, chép các thư mục/file trong ZIP vào đúng thư mục gốc dự án (nơi có `index.html`, `assets/` và `supabase/`), giữ nguyên cấu trúc thư mục và cho phép ghi đè file trùng tên. Không xóa các file khác của website.

**Bước 3 — Kiểm tra migration nền**

Patch giả định dự án đã có nền phòng công khai từ `database/32_peakzone_public_board_rooms.sql` và `database/74_peakzone_board_server_moves.sql`.

- Nếu dự án **chưa chạy SQL32 hoặc SQL74**, cần áp dụng các migration nền này trước theo đúng thứ tự.
- Nếu đã cài patch trò chơi trước đó và **SQL78 đã chạy thành công**, không cần chạy lại SQL78.
- Nếu SQL78 chưa chạy, chạy `database/78_peakzone_samloc_phom_rooms.sql` trước.

**Bước 4 — Tạo hệ thống xu cược**

Mở Supabase → SQL Editor, chạy toàn bộ file sau **một lần**:

`database/79_peakzone_board_game_coins.sql`

Đây là migration bắt buộc cho ví xu, thưởng hằng ngày, escrow cược, hoàn cược và chia pot. Không chạy migration này khi SQL32/SQL74/SQL78 chưa sẵn sàng.

**Bước 5 — Deploy Edge Function**

Từ thư mục dự án có `supabase/config.toml`, chạy:

```bash
supabase functions deploy pz-board-move --no-verify-jwt
```

Function cần giữ cấu hình Supabase `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` mặc định của Supabase Edge Functions. Không đưa service-role key vào file HTML/JavaScript.

**Bước 6 — Deploy website**

Deploy bản website đã chép patch lên hosting/Netlify đang dùng. Sau khi deploy, tải lại mạnh bằng Ctrl+F5; trên iPhone/PWA cần đóng hẳn ứng dụng rồi mở lại để bỏ cache cũ.

## 3. Kiểm tra sau cập nhật

1. Đăng nhập hai tài khoản, tạo lần lượt phòng Cờ vua và Cờ tướng; xin/duyệt ghế, bắt đầu ván, đi thử vài nước và xác nhận đồng bộ.
2. Tạo phòng Sâm lốc với 2, 3 và 4 người; kiểm tra 3 bích, đơn/đôi/sám/tứ quý/sảnh, bỏ lượt, báo Sâm và kết thúc ván.
3. Tạo phòng Phỏm với 2–4 người; kiểm tra chia bài, rút nọc, ăn rác hợp lệ/không hợp lệ, đánh bỏ, Ù, hạ phỏm, gửi bài, chốt và tính điểm cuối vòng.
4. Tạo phòng cược 10 hoặc 50 xu bằng tài khoản thử nghiệm; xác nhận trừ xu khi bắt đầu, người thắng nhận pot, hòa được hoàn xu và số dư được cập nhật trên thiết bị khác.
5. Vào xem bằng tài khoản thứ ba; xác nhận không nhìn thấy bài đối thủ hoặc bài trong nọc.

## 4. Kiểm thử và giới hạn xác minh

- Đã chạy kiểm tra cú pháp các module JavaScript và **14/14 kiểm thử cục bộ** cho engine bài, khởi tạo/chia bài, lượt chơi, một số tình huống luật, luồng Edge Function mô phỏng và đồng bộ file.
- Các kiểm thử này không thay thế kiểm thử trên Supabase thật. Migration SQL **chưa được chạy trên project Supabase của bạn**, Edge Function và website cũng **chưa được deploy từ phiên làm việc này**.
- Sau khi chạy SQL79 và deploy, cần thử bằng ít nhất hai tài khoản trên website thật. Nếu SQL Editor báo lỗi, dừng tại đó và gửi nguyên thông báo lỗi; không chạy tiếp các bước sau.
