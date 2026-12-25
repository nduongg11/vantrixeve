# PEAKZONE – lớp ứng dụng native cho cuộc gọi

Gói này giữ website/PWA hiện tại làm giao diện chính và chuẩn bị vỏ Capacitor cùng mã nguồn tích hợp cuộc gọi native. Nó **không phải file APK/AAB/IPA đã ký**; cần máy Mac/Xcode, Android Studio, chứng chỉ Apple Push Notifications và Firebase để build/phát hành.

## Kiến trúc

- PEAKZONE web: đặt sân, Sảnh chờ, Trà đá Vân Trì, chat, Community, hồ sơ/avatar.
- iOS: PushKit VoIP → CallKit hiển thị màn hình nhận cuộc gọi → WebView mở PEAKZONE và tiếp tục kết nối LiveKit.
- Android: FCM data push → CallStyle/full-screen notification + Activity nhận cuộc gọi → WebView mở PEAKZONE và tiếp tục kết nối LiveKit. Trên Android 13+, người dùng cần cho phép thông báo; Android 14+ còn có quyền Full-screen Intent do hệ thống/Google Play quản lý.
- Tài khoản, hồ sơ, tin nhắn, check-in và dữ liệu vẫn dùng backend hiện tại.

## Chuẩn bị build

1. Cài Node.js 24 trở lên (Capacitor 9 yêu cầu Node 24 trở lên), Xcode phù hợp trên macOS và Android Studio hiện hành.
2. Mở thư mục `native/`, chạy `npm install`.
3. Chạy `npm run copy:web` để chép website hiện tại vào `native/www/`.
4. Chạy `npx cap add ios` và `npx cap add android` (mỗi lệnh một lần), sau đó `npm run cap:sync`.
5. Thêm mã nguồn plugin iOS trong `src/ios/` vào target Runner của Xcode; áp dụng `src/ios/Info.plist.additions` và capability Push Notifications + Background Modes / Voice over IP.
6. Áp dụng mã Kotlin và `AndroidManifest.additions.xml` trong dự án Android được tạo; thêm Firebase Messaging và AndroidX Core dependency, đặt `google-services.json` vào `android/app/`. Đăng ký `PeakZoneCallPlugin` trong `MainActivity` như snippet; bật quyền thông báo và quyền Full-screen Intent nếu thiết bị/Google Play cho phép.
7. Cấu hình Supabase Edge Function secrets theo mục dưới đây, deploy 3 Edge Functions và SQL migration 43.

## Secrets cho Supabase Edge Function `pz-send-native-call`

- `APNS_KEY_ID`, `APNS_TEAM_ID`, `APNS_PRIVATE_KEY` (private key .p8), `APNS_BUNDLE_ID=com.vantri.peakzone`.
- `FCM_PROJECT_ID`, `FCM_CLIENT_EMAIL`, `FCM_PRIVATE_KEY` (service account của Firebase).
- Các biến chung Supabase `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` do Supabase cung cấp.

Không đưa các private key vào website, Git công khai hoặc ZIP phát hành cho người dùng.

## PWA Web Push dự phòng

- Giữ VAPID key hiện tại trong `assets/js/17-push-notifications.js` và cấu hình tương ứng `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` cho `pz-send-push`.
- Android: người dùng cấp quyền thông báo trong trình duyệt/PWA.
- iPhone: người dùng cần thêm PEAKZONE vào Màn hình chính, mở từ biểu tượng và cấp quyền thông báo (iOS/iPadOS 16.4+).
- Web Push hiển thị thông báo hệ thống; không thể bảo đảm cuộc gọi toàn màn hình như native.

## Đăng ký thiết bị

Plugin native phải phát event `voipToken` (iOS) hoặc `fcmToken` (Android). `assets/js/26-peakzone-native-calls.js` nhận token và gọi Edge Function `pz-send-native-call` với token phiên Sảnh giao lưu hiện tại.

## Kiểm thử bắt buộc trước phát hành

- iOS thật: PushKit sandbox và production, app foreground/background/terminated, CallKit answer/decline, cuộc gọi hết hạn, quyền microphone/camera.
- Android thật: FCM high priority, Android 13 notification permission, Android 14+ USE_FULL_SCREEN_INTENT eligibility và mục “Full-screen notifications” trong Settings, lock screen, answer/decline, app force-stop.
- Hai nền tảng: người gọi hủy, người nhận bận, mạng yếu, token hết hạn, không gửi push trùng.
- Kiểm thử backend đảm bảo cuộc gọi native chỉ gửi lời mời, media vẫn do LiveKit hiện tại quản lý.

## Giới hạn hiện tại

Mã plugin trong `src/` là bộ khung tích hợp cần được thêm vào project native do Capacitor sinh ra và kiểm thử trên thiết bị thật. Chưa có chứng chỉ, Firebase project, APNs key, Android keystore hoặc tài khoản phát hành trong phiên làm việc này; do đó chưa thể tạo bản `.ipa`/`.aab` đã ký hoặc khẳng định CallKit/FCM đang hoạt động production.
