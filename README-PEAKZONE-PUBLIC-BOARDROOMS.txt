PEAKZONE PRO — PHÒNG CỜ CÔNG KHAI (CỜ VUA + CỜ TƯỚNG)
=====================================================

GÓI NÀY BỔ SUNG
- Nhiều phòng cờ công khai đồng thời, mã/tên riêng; danh sách và thành viên được lưu trên Supabase.
- Hai loại bàn: cờ vua và cờ tướng, mỗi phòng chỉ có một ván đang hoạt động.
- Người tạo giữ ghế Trắng/Đỏ; người vào sau ban đầu là người xem và gửi yêu cầu xin chơi.
- Chủ phòng hoặc một người đang giữ ghế có thể duyệt yêu cầu; chỉ một người được giữ mỗi ghế.
- Lưu trạng thái bàn, lịch sử nước đi, lượt đi, kết quả và revision trên Supabase.
- Mic theo phòng cờ qua WebRTC + Supabase Realtime Presence/Broadcast; khi rời phòng sẽ tắt mic, đóng peer và rời channel.
- TURN qua Cloudflare Realtime TURN, cấp credential ngắn hạn ở Supabase Edge Function. Nếu chưa cấu hình TURN, trình duyệt vẫn thử STUN (nhưng có thể không kết nối được ở mạng NAT khó).

CẤU TRÚC FILE CẦN DEPLOY
- index.html
- assets/ (toàn bộ thư mục)
- supabase/functions/pz-board-turn-credentials/index.ts
- supabase/config.toml
- database/32_peakzone_public_board_rooms.sql

CÀI ĐẶT DATABASE
1. Sao lưu database trước khi chạy migration.
2. SQL32 dùng phiên khách và sảnh chờ hiện có. Trước khi cài, xác nhận dự án đã áp dụng các migration nền đúng với phiên bản website đang chạy: SQL22, SQL23, SQL21, SQL25, SQL26 và SQL31. SQL26 tạo public.pz_lobby_members cùng các RPC sảnh; guest_sessions được tạo ở nền tảng trước đó và được gia hạn bởi SQL22.
3. Chỉ chạy database/32_peakzone_public_board_rooms.sql một lần trong Supabase SQL Editor. Không chạy lại SQL21–SQL31 chỉ để cài tính năng phòng cờ; không chạy SQL24 trong đợt này nếu dự án vẫn đang theo hướng dẫn bảo mật hiện hành của gói nguồn.
4. Nếu thiếu pz_lobby_members, guest_sessions hoặc bộ RPC sảnh chờ khớp phiên bản, dừng lại và đối chiếu migration hiện đang áp dụng trước khi chạy SQL32.
5. SQL32 tạo 4 bảng mới: pz_board_rooms, pz_board_room_members,
   pz_board_join_requests, pz_board_games; không sửa bảng/logic ghép trận xé vé.
6. Quyền đọc/ghi trực tiếp các bảng phòng cờ bị thu hồi cho anon/authenticated.
   Màn hình chỉ đọc/ghi qua RPC có kiểm tra token phiên khách và mã cơ sở.

DEPLOY FRONTEND
- Deploy nguyên thư mục gói này lên nơi đang host website.
- Không chỉ thay index.html: cần cả assets/js/21-peakzone-games.js,
  assets/js/22-peakzone-lobby.js và assets/js/23-peakzone-public-boardrooms.js.
- Hard refresh trình duyệt sau deploy (Ctrl+F5 hoặc xóa cache website nếu PWA giữ bản cũ).

DEPLOY TURN EDGE FUNCTION
1. Trong Supabase CLI, từ thư mục dự án có supabase/config.toml:
   supabase functions deploy pz-board-turn-credentials --no-verify-jwt
2. Trên Cloudflare Dashboard, mở Realtime > TURN Server và tạo một TURN key.
3. Lưu TURN key ID và secret (secret chỉ hiện lúc tạo key).
4. Vào Supabase Dashboard > Edge Functions > Secrets, thêm:
   TURN_KEY_ID = UID của TURN key
   TURN_KEY_API_TOKEN = SECRET của TURN key (đây là TURN key secret, không phải token API Cloudflare tổng quát)
5. SUPABASE_URL và SUPABASE_ANON_KEY (hoặc SUPABASE_PUBLISHABLE_KEYS) là biến môi trường Supabase Edge Function.
6. Không đưa TURN_KEY_API_TOKEN hoặc service_role/secret key vào index.html hay gửi trong chat.

TURN / CHI PHÍ
- STUN chỉ hỗ trợ khám phá địa chỉ; không relay media.
- TURN relay âm thanh khi hai thiết bị không thể kết nối trực tiếp.
- Cloudflare cấp ICE servers với credential TTL 3600 giây. Danh sách ICE bao gồm các đường UDP/TCP/TLS, kể cả phương án qua cổng 443/80.
- Cloudflare Realtime TURN có mức giá công bố $0.05/GB egress và gói miễn phí 1,000 GB/tháng; kiểm tra giá hiện tại trong dashboard trước khi dùng thực tế.
- Bật mic mới phát sinh lưu lượng âm thanh; người chỉ xem/nghe không bật mic vẫn nhận được âm thanh từ người đang nói.

KIỂM THỬ SAU CÀI
1. Hai trình duyệt/điện thoại khác nhau đăng nhập khách vào cùng mã sân.
2. Khách A tạo phòng CO_VUA01, chọn Cờ vua; khách B thấy phòng trong danh sách.
3. B vào xem và xin ghế Đen; A duyệt; kiểm tra không có người thứ ba chiếm ghế đó.
4. A bắt đầu ván, đi một nước; B thấy bàn và lịch sử đổi trên thiết bị còn lại. Tải lại trình duyệt, mở lại phòng và kiểm tra trạng thái vẫn còn.
5. Lặp tương tự với phòng Cờ tướng.
6. Một người bật mic, một người để mic tắt: người nghe vẫn phải nghe được. Rời phòng phải biến mất trạng thái mic và ngắt track.
7. Thử trên Wi-Fi và mạng di động khác nhau; xem log Edge Function nếu TURN không cấp được.
8. Thử đóng hẳn tab hoặc mất mạng: thành viên/ghế được dọn sau khoảng 90 giây không heartbeat.

GIỚI HẠN CẦN BIẾT
- Trình duyệt kiểm tra nước đi hợp lệ bằng PZGames; RPC máy chủ kiểm tra phiên, ghế, lượt đi và revision chống ghi đè đồng thời. RPC hiện chưa chạy engine luật cờ độc lập phía server để xác minh lại toàn bộ nước đi; người có kỹ năng có thể sửa client và gọi RPC trực tiếp để gửi trạng thái bàn giả. Không dùng cho thi đấu có giải thưởng hoặc yêu cầu chống gian lận cho tới khi bổ sung xác minh nước đi phía máy chủ.
- Cờ vua hỗ trợ nhập thành, bắt tốt qua đường, phong cấp, chiếu/chiếu hết, hết nước đi, luật hòa 50/75 nước, lặp vị trí 3/5 lần và thiếu lực lượng.
- Cờ tướng hỗ trợ luật đi quân, cung, sông, cản mắt tượng/chân mã, pháo, hai tướng đối mặt, chiếu bí/hết nước đi và phát hiện chu kỳ lặp chiếu. Các trường hợp lặp đuổi phức tạp theo điều lệ giải đấu chính thức vẫn cần trọng tài/logic adjudication chuyên sâu.
- Chưa thể xác nhận vận hành thực tế trên Supabase của tài khoản này từ môi trường sửa mã. Cần chạy SQL32, deploy Edge Function, thêm TURN secrets và thử trên hai thiết bị trước khi mở công khai. Cú pháp SQL đã được rà soát cấu trúc, nhưng chưa được thực thi trên một PostgreSQL/Supabase database thật.


CAP NHAT MOI NHAT - TRA DA VAN TRI
- Dung database/36_peakzone_trada_vantri_21h_chat_images.sql de ap dung moc giao luu 21:00 va gui anh chat.
- Deploy lai pz-auto-dispatch va quick-pz-auto-dispatch.
- Xem HUONG_DAN_CAP_NHAT_TRADA_VAN_TRI_21H.txt.
