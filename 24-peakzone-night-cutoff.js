/* PEAKZONE 24 - persistent Trà đá Vân Trì mode and explicit new-day start.
   Bản 24 cũ không kèm migration định nghĩa RPC này; SQL77 hiện bổ sung hai RPC trạng thái/mở ngày.
   The owner may explicitly confirm/start the current xé vé day before 21:00,
   even if the mode row was initialized as social_lounge=false on first load.
   The server RPC remains authoritative and rejects requests at/after 21:00. */
(function () {
  'use strict';
  const modeByCourt = new Map();
  const canReopenByCourt = new Map();
  const statusErrorByCourt = new Map();
  const norm = v => String(v || '').trim().toUpperCase();

  const localTimeCutoff = () => {
    try {
      const p = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23'
      }).formatToParts(new Date());
      const h = Number(p.find(x => x.type === 'hour')?.value || 0);
      return h >= 21;
    } catch (_) {
      return new Date().getHours() >= 21;
    }
  };

  function currentCourt() {
    const s = window.session || {};
    let c = s.courtCode || s.court_code || '';
    try {
      if (!c && typeof state !== 'undefined') {
        c = state?.settings?.courtCode || state?.settings?.court_code || '';
      }
    } catch (_) {}
    return norm(c);
  }

  window.PZServerSocialMode = function (court) {
    const c = norm(court || currentCourt());
    return c && modeByCourt.has(c) ? modeByCourt.get(c) : null;
  };

  const social = () => {
    const c = currentCourt();
    const server = window.PZServerSocialMode(c);
    return typeof server === 'boolean' ? server : localTimeCutoff();
  };

  window.PZRefreshSocialMode = async function () {
    const c = currentCourt();
    if (!c || typeof sbClient === 'undefined' || !sbClient) return null;
    try {
      const { data, error } = await sbClient.rpc('pz_lobby_mode_status', { p_court: c });
      if (error) throw error;
      if (data?.status !== 'ok') throw new Error(data?.status || 'Không đọc được trạng thái sảnh.');
      modeByCourt.set(c, data.social_lounge === true);
      // Use server permission when available. The browser fallback only controls
      // button visibility; the server RPC still performs the real time check.
      canReopenByCourt.set(c, typeof data.can_reopen === 'boolean' ? data.can_reopen : !localTimeCutoff());
      statusErrorByCourt.delete(c);
      renderOwnerControl();
      showBanner();
      return data.social_lounge === true;
    } catch (e) {
      statusErrorByCourt.set(c, String(e?.message || e));
      // Keep the owner able to attempt the explicit action during daytime.
      // If SQL37 is missing, reopenPlay() will show a specific migration error.
      canReopenByCourt.set(c, !localTimeCutoff());
      console.warn('[PeakZone social mode]', e);
      renderOwnerControl();
      return null;
    }
  };

  const deny = () => {
    try {
      window.toast?.('Đã khóa điểm danh và xé vé trong khung giờ này. Gọi đồ cũng tạm khóa; chat, gọi thoại, video chung, cộng đồng và trò chơi vẫn hoạt động.', 'info');
    } catch (_) {}
    return false;
  };

  const guarded = ['autoPairMatch', 'toggleAutoDispatch', 'openManualMatchModal', 'handleManualMatch', 'guestPairMatch', 'pzStartXeveQueue'];
  guarded.forEach(name => {
    const original = window[name];
    if (typeof original !== 'function' || original.__pzSocialGuard) return;
    const wrapped = function (...args) {
      if (social()) {
        if (args[0] && typeof args[0].preventDefault === 'function') args[0].preventDefault();
        return deny();
      }
      return original.apply(this, args);
    };
    wrapped.__pzSocialGuard = true;
    window[name] = wrapped;
  });

  function showBanner() {
    const existing = document.getElementById('pzNightReadOnlyBanner');
    if (!window.session || window.session.role !== 'guest' || !social()) {
      existing?.remove();
      return;
    }
    const home = document.getElementById('guestHomeCard');
    if (!home) return;
    let banner = document.getElementById('pzNightReadOnlyBanner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'pzNightReadOnlyBanner';
      banner.style.cssText = 'margin:10px 0;padding:13px 15px;border:1px solid #4f83c8;border-radius:13px;background:#eaf3ff;color:#173d70;font-weight:800;line-height:1.5';
      home.prepend(banner);
    }
    banner.textContent = '🌙 Trà đá Vân Trì vẫn mở. Chỉ tạm khóa điểm danh, xé vé và gọi đồ. Bạn vẫn có thể chat, gửi ảnh/tin thoại, gọi mic/video chung, tham gia cộng đồng và chơi trò chơi.';
  }

  function renderOwnerControl() {
    if (window.session?.role !== 'admin') return;
    const dash = document.getElementById('tab-dashboard');
    if (!dash) return;
    let panel = document.getElementById('pzOwnerSocialModeControl');
    if (!panel) {
      panel = document.createElement('section');
      panel.id = 'pzOwnerSocialModeControl';
      panel.style.cssText = 'border:1px solid #3d668b;border-radius:16px;padding:15px;background:linear-gradient(120deg,#182f4a,#203b58);color:#f8fafc;margin-bottom:14px;';
      panel.innerHTML = '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px"><div><div style="font-weight:800;font-size:15px">🍵 Trà đá Vân Trì · Chế độ buổi tối</div><div id="pzOwnerSocialModeStatus" style="font-size:12px;color:#cbd5e1;margin-top:5px">Đang tải trạng thái từ máy chủ…</div><div style="font-size:11px;color:#aebed0;margin-top:4px">Sau 21:00 chỉ khóa điểm danh, xé vé và gọi đồ. Chat, gọi thoại, video chung, cộng đồng và trò chơi vẫn mở. Chủ sân mở ngày mới từ 00:00 đến trước 21:00.</div></div><button type="button" id="pzOwnerSocialModeReopen" style="border:0;border-radius:10px;padding:11px 14px;background:#84cc16;color:#142238;font-weight:800;cursor:pointer">🎟️ BẮT ĐẦU XÉ VÉ NGÀY MỚI</button></div>';
      dash.prepend(panel);
      panel.querySelector('#pzOwnerSocialModeReopen')?.addEventListener('click', reopenPlay);
    }

    const status = panel.querySelector('#pzOwnerSocialModeStatus');
    const button = panel.querySelector('#pzOwnerSocialModeReopen');
    const c = currentCourt();
    const active = c && modeByCourt.has(c) ? modeByCourt.get(c) : null;
    const canReopen = c && canReopenByCourt.has(c) ? canReopenByCourt.get(c) : !localTimeCutoff();
    const statusError = c ? statusErrorByCourt.get(c) : '';

    if (status) {
      if (active === true) {
        status.textContent = canReopen
          ? 'Đang ở chế độ giao lưu · Chủ sân có thể bắt đầu ngày xé vé mới.'
          : 'Đang khóa nghiệp vụ thi đấu · Chỉ bắt đầu ngày mới từ 00:00 đến trước 21:00.';
      } else if (active === false) {
        status.textContent = 'Ngày hoạt động hôm nay đã được chủ sân mở · Điểm danh, xé vé và gọi đồ đang hoạt động.';
      } else {
        status.textContent = statusError
          ? 'Chưa đọc được trạng thái máy chủ: ' + statusError
          : 'Chưa đọc được trạng thái máy chủ. Kiểm tra migration SQL77 và kết nối Supabase.';
      }
    }

    // Enable only while the server says social mode is active and the Vietnam
    // local time is before 21:00. Once today's xé vé day is opened, lock the
    // button so it cannot clear the ready queue repeatedly.
    const enabled = active === true && canReopen === true;
    if (button) {
      button.disabled = !enabled;
      button.style.opacity = enabled ? '1' : '.45';
      button.style.cursor = enabled ? 'pointer' : 'not-allowed';
      button.title = enabled
        ? 'Mở ngày mới: cho phép điểm danh, xé vé và gọi đồ trở lại.'
        : active === false
          ? 'Ngày hoạt động hôm nay đã được mở.'
          : 'Nút mở ngày mới chỉ hoạt động từ 00:00 đến trước 21:00.';
    }
  }

  async function reopenPlay() {
    const button = document.getElementById('pzOwnerSocialModeReopen');
    if (button) {
      button.disabled = true;
      button.textContent = 'ĐANG XÁC THỰC…';
    }
    try {
      if (localTimeCutoff()) {
        throw new Error('Đang trong khung giờ Trà đá Vân Trì (21:00–24:00). Hãy bắt đầu ngày xé vé mới sau 00:00.');
      }
      const owner = window.PZOwner;
      if (!owner) throw new Error('Không tải được xác thực chủ sân. Hãy đăng nhập lại rồi thử mở ngày mới.');
      let token = owner.token();
      if (!token) token = await owner.login();
      if (!token || token === 'absent') throw new Error('Không xác thực được chủ sân. Vui lòng đăng nhập lại và kiểm tra SQL quản lý chủ sân.');

      let result;
      try {
        result = await owner.call('pz_lobby_set_social_mode', { p_owner: token, p_social: false });
      } catch (rpcError) {
        const msg = String(rpcError?.message || rpcError || '');
        if (/pz_lobby_set_social_mode|could not find|does not exist|schema cache/i.test(msg)) {
          throw new Error('Supabase chưa có RPC pz_lobby_set_social_mode. Hãy chạy database/77_peakzone_day_open_food_order_lock.sql rồi deploy lại.');
        }
        throw rpcError;
      }

      if (result?.status !== 'ok') {
        if (result?.status === 'unauthorized') throw new Error('Phiên chủ sân đã hết hạn hoặc mã chủ sân không hợp lệ. Vui lòng đăng nhập lại.');
        if (result?.status === 'cutoff_active') throw new Error('Đang trong khung giờ Trà đá Vân Trì (21:00–24:00). Hãy bắt đầu ngày xé vé mới sau 00:00.');
        throw new Error('Máy chủ chưa mở lại được hoạt động: ' + String(result?.status || 'không rõ lỗi'));
      }

      await window.PZRefreshSocialMode();
      try { window.toast?.('Đã mở ngày mới. Điểm danh, xé vé và gọi đồ đã được mở lại.', 'success'); } catch (_) {}
    } catch (e) {
      const message = String(e?.message || e);
      try { window.toast?.(message, 'error'); } catch (_) { alert(message); }
    } finally {
      if (button) button.textContent = '🎟️ BẮT ĐẦU XÉ VÉ NGÀY MỚI';
      renderOwnerControl();
    }
  }

  const render = window.renderGuestHomeCard;
  if (typeof render === 'function' && !render.__pzSocialWrapped) {
    const wrapped = function (...args) {
      const out = render.apply(this, args);
      setTimeout(showBanner, 0);
      return out;
    };
    wrapped.__pzSocialWrapped = true;
    window.renderGuestHomeCard = wrapped;
  }

  function tick() {
    if (window.session?.role === 'guest' || window.session?.role === 'admin') window.PZRefreshSocialMode();
    showBanner();
    renderOwnerControl();
  }

  document.addEventListener('DOMContentLoaded', tick);
  setInterval(tick, 15000);
  setTimeout(tick, 700);
})();
