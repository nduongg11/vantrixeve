# PEAKZONE – Gói tích hợp Cộng đồng, Avatar và cuộc gọi offline

## Phạm vi của gói

Gói này bổ sung các module riêng vào website PEAKZONE hiện có:

- **Cộng đồng / Khoảnh khắc Vân Trì** nằm bên trong cả Sảnh chờ ban ngày và Trà đá Vân Trì sau 21:00. Hai nơi dùng chung một bảng tin theo sân; không tạo mục điều hướng chính mới.
- Đăng bài tự do bằng văn bản, tối đa 10 ảnh hoặc một video tối đa 60 giây; tải thêm bài cũ theo trang; bài mới nhận qua Supabase Realtime.
- Check-in xác thực được tính từ bản ghi check-in hiện có phía máy chủ tại bất kỳ phòng sân vật lý nào của cùng sân; hoạt động từ Sảnh chờ hoặc Trà đá vẫn dùng chung feed. Người dùng không tự gắn được huy hiệu.
- Avatar duy nhất theo hồ sơ người chơi, dùng chung trong Cộng đồng và được ánh xạ vào danh sách/chat/cuộc gọi; hồ sơ được đồng bộ Realtime ngay cả khi đang đóng cửa sổ Cộng đồng.
- Thích, bình luận, chỉnh sửa/xóa bài của chính mình, báo cáo bài viết.
- Web Push cho cuộc gọi khi PWA không hoạt động, có xác minh lời mời còn hiệu lực khi chạm thông báo; và bộ khung Capacitor để tích hợp PushKit/CallKit trên iOS, FCM/CallStyle trên Android.
- Lệnh hủy cuộc gọi được gửi đồng thời qua APNs/FCM và Web Push để đóng thông báo trên các thiết bị còn lại; cuộc gọi có hạn dùng và được kiểm tra hết hạn phía thiết bị. Android Activity native lặp âm chuông hệ thống khi toàn màn hình được cấp phép.

**Các vùng Sảnh chờ và Trà đá Vân Trì hiện có được giữ nguyên.** Chỉ có lối vào Cộng đồng nhỏ gọn được chèn thêm; dữ liệu chat, điểm danh, đặt sân và doanh thu không được sửa bởi migration Cộng đồng.

## Các file chính đã thêm/cập nhật

### Website

- `index.html` – nạp module Cộng đồng và cầu nối cuộc gọi native.
- `assets/js/25-peakzone-community.js` – giao diện bảng tin, hồ sơ/avatar, bài viết và tương tác.
- `assets/js/26-peakzone-native-calls.js` – đăng ký thiết bị native và nhận hành động nghe/từ chối.
- `assets/js/17-push-notifications.js` – bật Web Push hoặc quyền thông báo native (không hỏi lặp lại khi đã ghi nhận).
- `assets/js/22-peakzone-lobby.js` – cung cấp ngữ cảnh phiên Sảnh giao lưu, đồng bộ avatar và điều phối cuộc gọi native.
- `service-worker.js` – thông báo Web Push cuộc gọi, mở deep-link và đóng thông báo khi cuộc gọi bị hủy.

### Supabase

- `database/43_peakzone_community_and_native_calls.sql` – migration bổ sung bảng Community và đăng ký thiết bị gọi native. Không DROP/TRUNCATE và không cập nhật bảng dữ liệu cũ.
- `supabase/functions/pz-community/index.ts` – API Cộng đồng, avatar và xác minh check-in phía máy chủ.
- `supabase/functions/pz-send-push/index.ts` – Web Push cuộc gọi dự phòng, kèm hủy thông báo.
- `supabase/functions/pz-send-native-call/index.ts` – đăng ký APNs VoIP/FCM, gửi và hủy lời mời gọi native.

### Native scaffold

- `native/` – Capacitor shell và mã nguồn mẫu cho PushKit/CallKit (iOS), FCM/CallStyle/IncomingCallActivity (Android).
- Đây là **mã nguồn tích hợp**, không phải APK/AAB/IPA đã ký. Cần tạo project native, bổ sung cấu hình nền tảng, khóa/chứng chỉ và build bằng máy Mac/Xcode hoặc Android Studio.

## Triển khai website và Supabase

### 1. Sao lưu

Sao lưu toàn bộ website Netlify hiện tại và export/snapshot Supabase trước khi cập nhật.

### 2. Chạy migration

Mở Supabase → SQL Editor và chạy **một lần** file:

`database/43_peakzone_community_and_native_calls.sql`

Không chạy lại các migration chat trước đó chỉ vì gói này được cài. Migration 43 chỉ thêm bảng/Storage bucket/policy/publication cho Community và bảng đăng ký thiết bị native.

### 3. Deploy Edge Functions

Deploy các function sau bằng Supabase CLI hoặc công cụ deploy hiện tại của dự án:

- `pz-community`
- `pz-send-push`
- `pz-send-native-call`

Các function dùng biến hệ thống Supabase `SUPABASE_URL` và `SUPABASE_SERVICE_ROLE_KEY` trong môi trường Edge Functions.

Giữ cấu hình VAPID hiện có cho `pz-send-push`:

- `VAPID_PUBLIC_KEY`
- `VAPID_PRIVATE_KEY`
- `PUSH_SESSION_SECRET`

Khóa VAPID public trong `assets/js/17-push-notifications.js` phải khớp với `VAPID_PUBLIC_KEY` trên server. Không tạo khóa mới nếu chưa đồng bộ cả client và server.

### 4. Domain / CORS

Gói hiện cấu hình origin chính là:

`https://xevesanvantri.netlify.app`

Ba Edge Functions cũng cho phép các origin WebView Capacitor `capacitor://localhost`, `http://localhost` và `https://localhost` để lớp native gọi được backend. Nếu triển khai trên domain web khác, cập nhật allowlist trong cả ba Edge Functions rồi deploy lại.

### 5. Deploy website

Deploy **toàn bộ nội dung thư mục `xevevantri-main`** lên Netlify, không chỉ chép riêng JavaScript. Đảm bảo `service-worker.js`, `manifest.json`, `assets/` và `index.html` cùng origin.

Sau deploy, mở cửa sổ riêng tư/ẩn danh hoặc xóa cache website để kiểm tra phiên bản script mới.

## Thiết lập Web Push cho PWA

- Android: mở PEAKZONE bằng trình duyệt hỗ trợ Push, cấp quyền thông báo khi người dùng bấm nút bật.
- iPhone/iPad: cần thêm PEAKZONE vào Màn hình chính, mở bằng biểu tượng PWA, rồi mới bật thông báo. Web Push trên iOS/iPadOS yêu cầu phiên bản hỗ trợ Home Screen web app (iOS/iPadOS 16.4 trở lên).
- Quyền được hỏi theo thao tác chủ động; trang không tự hiện hộp thoại quyền khi người dùng mở chat.
- Web Push có thể báo cuộc gọi trên hệ thống nhưng không thể đảm bảo màn hình CallKit/Telecom toàn màn hình như ứng dụng native.

## Build ứng dụng native (khi đã sẵn sàng phát hành)

### Chuẩn bị chung

Cài Node.js 24 trở lên (Capacitor 9 yêu cầu Node 24 trở lên), Android Studio cho Android, và máy Mac có Xcode phù hợp để build iOS.

Trong `native/`:

```bash
npm install
npm run copy:web
npx cap add android   # chỉ chạy một lần nếu project android chưa tồn tại
npx cap add ios       # chỉ chạy trên macOS và chỉ chạy một lần
npx cap sync
```

Sau khi tạo platform project, mỗi lần cập nhật website chạy `npm run cap:sync` rồi mở project bằng Android Studio/Xcode.

### Android

1. Thêm `native/src/android/java/.../calls/` vào source set của app.
2. Hợp nhất `native/src/android/AndroidManifest.additions.xml` vào `android/app/src/main/AndroidManifest.xml`.
3. Thêm dependency trong `native/src/android/DEPENDENCIES.gradle.txt` và cấu hình Google Services plugin.
4. Đặt `google-services.json` của Firebase đúng package `com.vantri.peakzone` vào `android/app/`.
5. Hợp nhất `MainActivity.call-integration.kt` vào MainActivity do Capacitor tạo (không tạo thêm một MainActivity trùng tên).
6. Bật thông báo Android 13+. Android 14+ có thể yêu cầu người dùng cho phép Full-screen Intent; Google Play chỉ cho phép full-screen intent cho các trường hợp đủ điều kiện, gồm cuộc gọi/báo thức.
7. Tạo signing keystore và build APK/AAB theo quy trình Android Studio/Google Play.

### iOS

1. Tạo project iOS bằng Capacitor rồi thêm `native/src/ios/PeakZoneCallKitPlugin.swift` vào app target.
2. Hợp nhất `native/src/ios/Info.plist.additions` vào Info.plist.
3. Bật Push Notifications và Background Modes phù hợp cho VoIP/Audio/Remote notifications.
4. Đăng ký App ID `com.vantri.peakzone`, tạo APNs Auth Key và kiểm tra quyền/cấu hình provisioning.
5. Đảm bảo plugin được đăng ký với Capacitor Bridge theo phiên bản Capacitor đang dùng.
6. Build và kiểm thử trên iPhone thật; simulator không thay thế được kiểm thử PushKit VoIP.
7. Tạo certificate/profile và archive/sign IPA theo quy trình App Store Connect.

### Secrets cho `pz-send-native-call`

Đặt các secret này trong Supabase Edge Function Secrets; tuyệt đối không nhúng private key vào website hoặc ZIP công khai:

- `APNS_KEY_ID`
- `APNS_TEAM_ID`
- `APNS_PRIVATE_KEY` (nội dung private key `.p8`)
- `APNS_BUNDLE_ID=com.vantri.peakzone`
- `APNS_ENVIRONMENT=sandbox` khi kiểm thử development; `production` khi phát hành
- `FCM_PROJECT_ID`
- `FCM_CLIENT_EMAIL`
- `FCM_PRIVATE_KEY` (private key service account Firebase)

## Kiểm thử nghiệm thu bắt buộc

### Cộng đồng

- Mở Cộng đồng từ Sảnh chờ ban ngày và từ Trà đá Vân Trì sau 21:00; phải thấy cùng bảng tin theo sân.
- Đăng tự do, đăng ảnh, đăng video dưới 60 giây; bài mới lên đầu, bài cũ chỉ tải thêm khi yêu cầu.
- Xác minh check-in thật được cấp huy hiệu; tài khoản chưa check-in không thể tự cấp huy hiệu.
- Đổi avatar; kiểm tra ảnh xuất hiện ở hồ sơ, danh sách/chat và Community.
- Thử thích/bỏ thích, bình luận, sửa/xóa bài của chính mình và báo cáo bài của người khác.
- Kiểm tra quyền RLS và Storage bằng tài khoản chưa đăng nhập/không thuộc phiên.

### PWA Web Push

- Android Chrome/PWA: đăng ký thông báo, khóa màn hình, nhận cuộc gọi, nhấn mở, từ chối, người gọi hủy.
- iPhone: cài PWA lên Home Screen, cấp thông báo, thử cuộc gọi khi app nền/đóng.
- Xác minh cuộc gọi hết hạn không thể được nhận muộn; thông báo bị đóng khi người gọi hủy.

### Native call

- iPhone thật: PushKit sandbox và production, app foreground/background/terminated, CallKit answer/decline/end/cancel.
- Android thật: FCM high priority, Android 13 notification permission, Android 14+ Full-screen Intent, khóa màn hình, answer/decline/end/cancel.
- Thử cả trường hợp người nhận không bật push, token hết hạn, hai thiết bị cùng tài khoản, mạng yếu và người nhận đang bận.
- Xác minh media vẫn do LiveKit hiện tại xử lý sau khi nhận cuộc gọi; push chỉ đánh thức/hiển thị lời mời.

## Giới hạn cần biết trước khi phát hành

- Chưa deploy lên Netlify/Supabase production trong phiên tạo gói này; chưa thể xác nhận CORS, secrets, schema thực tế và thiết bị của bạn.
- Chưa có Apple Developer Team/App ID provisioning, APNs key, Firebase project credentials, Android keystore hay máy Mac/Xcode/Android Studio kết nối ở đây. Vì vậy gói này chưa chứa IPA/AAB đã ký và chưa thể tuyên bố cuộc gọi native chạy production.
- Giao diện iOS CallKit hệ thống hiển thị tên người gọi; iOS không cho ứng dụng tùy ý thay avatar vào màn hình CallKit chuẩn. Avatar có thể hiển thị trong ứng dụng PEAKZONE sau khi mở/nhận cuộc gọi. Android Activity tùy chỉnh trong scaffold hỗ trợ avatar.
- Báo cáo bài viết được ghi nhận; giao diện hàng đợi kiểm duyệt dành cho quản trị viên cần bổ sung theo quy trình vận hành thực tế của sân.
