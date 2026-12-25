/* PEAKZONE 24 - persistent Trà đá Vân Trì mode.
   The database latches social mode at/after 21:00 per court and keeps it on until the owner reopens play. */
(function () {
  'use strict';
  const modeByCourt = new Map();
  const norm = v => String(v || '').trim().toUpperCase();
  const localTimeCutoff = () => {
    try {
      const p = new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',hourCycle:'h23'}).formatToParts(new Date());
      const h = Number(p.find(x=>x.type==='hour')?.value || 0);
      return h >= 21;
    } catch (_) { return new Date().getHours() >= 21; }
  };
  function currentCourt() {
    const s = window.session || {};
    let c = s.courtCode || s.court_code || '';
    try {
      if (!c && typeof state !== 'undefined') c = state?.settings?.courtCode || state?.settings?.court_code || '';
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
      renderOwnerControl();
      showBanner();
      return data.social_lounge === true;
    } catch (e) {
      console.warn('[PeakZone social mode]', e);
      return null;
    }
  };
  const deny = () => {
    try { window.toast?.('Đã qua giờ thi đấu. Trà đá Vân Trì vẫn mở, nhưng không nhận điểm danh hoặc ghép trận mới.', 'info'); } catch (_) {}
    return false;
  };
  const guarded = ['autoPairMatch','toggleAutoDispatch','openManualMatchModal','handleManualMatch','guestPairMatch','pzStartXeveQueue'];
  guarded.forEach(name => {
    const original = window[name];
    if (typeof original !== 'function' || original.__pzSocialGuard) return;
    const wrapped = function (...args) { if (social()) return deny(); return original.apply(this,args); };
    wrapped.__pzSocialGuard = true; window[name] = wrapped;
  });
  function showBanner() {
    const existing = document.getElementById('pzNightReadOnlyBanner');
    if (!window.session || window.session.role !== 'guest' || !social()) { existing?.remove(); return; }
    const home = document.getElementById('guestHomeCard'); if (!home) return;
    let banner = document.getElementById('pzNightReadOnlyBanner');
    if (!banner) { banner=document.createElement('div'); banner.id='pzNightReadOnlyBanner'; banner.style.cssText='margin:10px 0;padding:13px 15px;border:1px solid #4f83c8;border-radius:13px;background:#eaf3ff;color:#173d70;font-weight:800;line-height:1.5'; home.prepend(banner); }
    banner.textContent='🌙 Trà đá Vân Trì đang mở. Bạn vẫn có thể chat, gửi ảnh, gửi tin thoại, gọi mic/video và chơi cờ. Điểm danh, xé vé và ghép trận sân mới đang tạm dừng.';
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
      panel.innerHTML = '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px"><div><div style="font-weight:800;font-size:15px">🍵 Trà đá Vân Trì · Chế độ buổi tối</div><div id="pzOwnerSocialModeStatus" style="font-size:12px;color:#cbd5e1;margin-top:5px">Đang tải trạng thái từ máy chủ…</div><div style="font-size:11px;color:#aebed0;margin-top:4px">Tự chuyển lúc 21:00 và giữ qua 00:00. Chủ sân mở lại hoạt động thi đấu vào sáng hôm sau.</div></div><button type="button" id="pzOwnerSocialModeReopen" style="border:0;border-radius:10px;padding:11px 14px;background:#84cc16;color:#142238;font-weight:800;cursor:pointer">▶ MỞ LẠI HOẠT ĐỘNG THI ĐẤU</button></div>';
      dash.prepend(panel);
      panel.querySelector('#pzOwnerSocialModeReopen')?.addEventListener('click', reopenPlay);
    }
    const status = panel.querySelector('#pzOwnerSocialModeStatus');
    const button = panel.querySelector('#pzOwnerSocialModeReopen');
    const c = currentCourt();
    const active = c && modeByCourt.has(c) ? modeByCourt.get(c) : null;
    if (status) status.textContent = active === true
      ? 'Đang ở chế độ giao lưu · Đã khóa điểm danh và ghép trận mới.'
      : active === false ? 'Đang mở hoạt động thi đấu bình thường.' : 'Chưa đọc được trạng thái máy chủ.';
    if (button) { button.disabled = active !== true; button.style.opacity = active === true ? '1' : '.45'; button.style.cursor = active === true ? 'pointer' : 'not-allowed'; }
  }
  async function reopenPlay() {
    const button = document.getElementById('pzOwnerSocialModeReopen');
    if (button) { button.disabled = true; button.textContent = 'ĐANG XÁC THỰC…'; }
    try {
      const owner = window.PZOwner;
      if (!owner) throw new Error('Không tải được xác thực chủ sân.');
      let token = owner.token();
      if (!token) token = await owner.login();
      if (!token || token === 'absent') throw new Error('Không xác thực được chủ sân. Vui lòng đăng nhập lại.');
      const result = await owner.call('pz_lobby_set_social_mode', { p_owner: token, p_social: false });
      if (result?.status !== 'ok') throw new Error(result?.status === 'unauthorized' ? 'Phiên chủ sân đã hết hạn. Vui lòng đăng nhập lại.' : 'Máy chủ chưa mở lại được hoạt động.');
      await window.PZRefreshSocialMode();
      try { window.toast?.('Đã mở lại hoạt động thi đấu. Trà đá Vân Trì chuyển về trạng thái bình thường.', 'success'); } catch (_) {}
    } catch (e) {
      try { window.toast?.(String(e?.message || e), 'error'); } catch (_) { alert(String(e?.message || e)); }
    } finally {
      if (button) button.textContent = '▶ MỞ LẠI HOẠT ĐỘNG THI ĐẤU';
      renderOwnerControl();
    }
  }
  const render = window.renderGuestHomeCard;
  if (typeof render === 'function' && !render.__pzSocialWrapped) {
    const wrapped = function (...args) { const out=render.apply(this,args); setTimeout(showBanner,0); return out; };
    wrapped.__pzSocialWrapped=true; window.renderGuestHomeCard=wrapped;
  }
  function tick() {
    if (window.session?.role === 'guest' || window.session?.role === 'admin') window.PZRefreshSocialMode();
    showBanner(); renderOwnerControl();
  }
  document.addEventListener('DOMContentLoaded', tick);
  setInterval(tick, 15000);
  setTimeout(tick, 700);
})();
