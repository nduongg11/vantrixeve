PEAKZONE PATCH – FIX FAILED TO FETCH DANH SACH GIAI (CHU SAN + KHACH)

CHI CO 3 FILE CAN THAY:
1) index.html
   -> thay file index.html o thu muc goc du an.

2) assets/js/27-peakzone-tournaments.js
   -> thay file cung ten trong assets/js/.

3) supabase/functions/pz-tournaments/index.ts
   -> thay file index.ts trong Edge Function pz-tournaments.

TRIEN KHAI:
A. Deploy Edge Function tu Terminal (KHONG dan lenh nay vao SQL Editor):
   supabase functions deploy pz-tournaments

B. Neu dung domain mac dinh xevesanvantri.netlify.app:
   Khong can them PZ_ALLOWED_ORIGINS neu domain thuc te dung la domain nay.

C. Neu dung domain rieng:
   Them Secret PZ_ALLOWED_ORIGINS trong Supabase Dashboard > Edge Functions > Secrets.
   Gia tri la origin that, vi du https://ten-mien-cua-ban.vn (khong co duong dan /app).
   Neu dung CLI thi chay trong Terminal, khong chay trong SQL Editor:
   supabase secrets set PZ_ALLOWED_ORIGINS="https://ten-mien-cua-ban.vn"
   Sau do deploy lai Edge Function.

D. Publish index.html va assets/js/27-peakzone-tournaments.js len Netlify.

KHONG CO FILE SQL TRONG PATCH NAY. Khong can chay SQL migration cho loi Failed to fetch nay.

Sau khi deploy, kiem tra ca tai khoan Chu san va Khach:
- Chu san > Giai dau > tai lai danh sach.
- Khach > Dang ky > Cap nhat danh sach giai.
