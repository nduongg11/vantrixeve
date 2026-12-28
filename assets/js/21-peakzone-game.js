/* PeakZone 21: phiên quản lý của chủ sân do máy chủ cấp (database/21_khoa_mom_va_quyen_phong.sql). */
(function () {
  'use strict';
  const KEY = 'pz_owner_token_v1';
  const read = () => { try { return JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { return null; } };
  let mem = read();
  const missing = e => /could not find|does not exist|schema cache/i.test(String(e?.message || ''));
  const token = () => (mem && mem.court === courtKey() ? mem.token : null);
  const forget = () => { mem = null; try { sessionStorage.removeItem(KEY); } catch (e) {} };
  const call = async (fn, args) => {
    const { data, error } = await sbClient.rpc(fn, args);
    if (error) throw error;
    if (data?.status === 'unauthorized') forget();
    return data;
  };
  // Trả về token; 'absent' nếu máy chủ chưa cài SQL 21; null nếu chưa xác thực được.
  async function login() {
    if (session?.role !== 'admin') return null;
    if (token()) return token();
    const code = prompt('Nhập mật khẩu chủ sân:');
    if (!code) return null;
    try {
      const r = await call('pz_owner_login', { p_court: courtKey(), p_code: code });
      if (r.status === 'ok') {
        mem = { court: courtKey(), token: r.token };
        try { sessionStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) {}
        window.dispatchEvent(new Event('vt-owner-ready'));
        return r.token;
      }
      toast({ not_set: 'Chưa đặt mã quản lý. Xem lệnh ở cuối file SQL 21.', blocked: 'Máy chủ vẫn đang áp dụng giới hạn đăng nhập cũ. Hãy chạy SQL29 trong Supabase.' }[r.status] || 'Sai mã quản lý.', 'error');
    } catch (e) {
      if (missing(e)) return 'absent';
      toast('Không xác thực được với máy chủ, thử lại.', 'error');
    }
    return null;
  }
  window.PZOwner = { token, login, call };

  const keep = t => { mem = { court: courtKey(), token: t }; try { sessionStorage.setItem(KEY, JSON.stringify(mem)); } catch (e) {} };
  const fail = st => toast({ blocked: 'Máy chủ vẫn đang áp dụng giới hạn đăng nhập cũ. Hãy chạy SQL29 trong Supabase.', not_set: 'Chưa đặt mật khẩu chủ sân trong Supabase.' }[st] || 'Email hoặc mật khẩu không đúng.', 'error');
  window.pzOwnerAuth = async function (email, password) {
    try {
      const r = await call('pz_owner_auth', { p_court: courtKey(), p_email: email, p_code: password });
      if (r.status !== 'ok') { fail(r.status); return false; }
      keep(r.token); return true;
    } catch (e) { toast('Không xác thực được với máy chủ, thử lại.', 'error'); return false; }
  };
  window.pzOwnerChange = async function (email, password) {
    const current = prompt('Nhập mật khẩu HIỆN TẠI để xác nhận:');
    if (!current) return false;
    try {
      const r = await call('pz_owner_change', { p_owner: token(), p_current: current.trim(), p_email: email, p_new: password });
      if (r.status !== 'ok') { toast('Không đổi được: kiểm tra mật khẩu hiện tại hoặc đăng nhập lại.', 'error'); return false; }
      keep(r.token); return true;
    } catch (e) { toast('Không kết nối được máy chủ.', 'error'); return false; }
  };

  const baseCreate = handleCreateRoom;
  handleCreateRoom = async function (e) {
    e.preventDefault();
    if (guardAdmin()) return;
    const auth = await login();
    if (auth && auth !== 'absent') baseCreate(e);
    else if (auth === 'absent') toast('Máy chủ chưa cài SQL quản lý phòng. Chưa thể tạo phòng an toàn; hãy cài SQL 21 trước.', 'error');
  };

  // Trước mỗi lần đồng bộ: xin giấy phép cho các phòng chưa có trên máy chủ.
  const basePush = pushNow;
  pushNow = async function () {
    if (session?.role === 'admin') {
      const known = new Set((lastSyncedState?.rooms || []).map(r => r.id + '|' + r.code));
      const fresh = (state.rooms || []).filter(r => !known.has(r.id + '|' + r.code)).map(r => ({ id: r.id, code: String(r.code) }));
      if (fresh.length) {
        if (!token()) {
          toast('Cần xác thực chủ sân trước khi đồng bộ phòng mới.', 'error');
          return;
        }
        try {
          const permit = await call('pz_room_permit_add', { p_owner: token(), p_rooms: fresh });
          if (permit?.status !== 'ok') {
            toast('Không cấp được quyền tạo phòng. Hãy đăng nhập lại mã quản lý.', 'error');
            return;
          }
        } catch (err) {
          if (missing(err)) toast('Máy chủ chưa cài SQL 21 bảo vệ tạo phòng. Chưa đồng bộ phòng mới.', 'error');
          else { pushTimer = setTimeout(pushNow, 5000); return; } // lỗi mạng: giữ nguyên dữ liệu chờ thử lại
          return;
        }
      }
    }
    return basePush.apply(this, arguments);
  };

  // Máy khách xác nhận tỉ số không được tự ghép trận (trước đây hiện lỗi "Chỉ chủ sân...").
  const basePair = autoPairMatch;
  autoPairMatch = function () { if (isGuest() && !window.pzGuestPairing) return; return basePair.apply(this, arguments); };

  const baseLogout = logout;
  logout = function () { forget(); return baseLogout.apply(this, arguments); };
})();
