/* Trang chủ mobile theo ảnh mẫu. Chỉ đọc dữ liệu thật; thao tác gọi lại nút sẵn có. */
(() => {
  let view = 'home';
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const ava = p => {
    const u = window.PZCommunityProfileForMember?.(p.id)?.avatar_url;
    return `<i class="vt-ava" data-user="${esc(p.id)}">${u ? `<img src="${esc(u)}" alt="" loading="lazy">` : esc(String(p.name || '?').trim().split(' ').pop()[0])}</i>`;
  };
  function profile(id) {
    const me = window.__vtMe;
    const p = (window.__vtList || []).find(x => String(x.id) === String(id)) || (String(me?.id) === String(id) ? me : null);
    if (!p) return;
    const mine = String(me?.id) === String(p.id);
    $('vtProfile')?.remove();
    const d = document.createElement('div');
    d.id = 'vtProfile'; d.setAttribute('role', 'dialog'); d.setAttribute('aria-label', 'Hồ sơ thành viên');
    d.innerHTML = `<button type="button" data-close>‹ Quay lại</button><div class="vt-cover"></div>${ava(p)}<h2>${esc(p.name)}</h2><p>${mine || p.online ? 'Đang online' : 'Offline'}</p>
<p>Khung giờ: ${esc((p.time_slots || []).join(', ') || 'chưa đăng ký')}</p>${mine ? `${$('pzlCheckinEdit') && !$('pzlCheckinEdit').disabled ? '<button type="button" data-slots>Sửa giờ chơi</button>' : ''}<button type="button" data-edit>Đổi ảnh đại diện trong Cộng đồng</button>` : `<button type="button" data-msg="${esc(p.id)}">💬 Nhắn tin</button>`}<div class="vt-post">${window.PZCommunityPostsBy?.(p.id) || '<p>Chưa tải được bài viết nào của thành viên này.</p>'}</div>`;
    d.addEventListener('click', e => {
      if (e.target.closest('[data-close]')) d.remove();
      if (e.target.closest('[data-slots]')) { d.remove(); $('pzlCheckinEdit')?.click(); }
      const to = e.target.closest('[data-msg]')?.dataset.msg;
      if (to) {
        d.remove(); view = 'home';
        $('pzlTab-chat')?.click();
        setTimeout(() => [...document.querySelectorAll('#pzl [data-chat-peer]')].find(b => b.dataset.chatPeer === to)?.click(), 300);
      }
      if (e.target.closest('[data-edit]')) { d.remove(); window.PZOpenCommunity?.(); }
    });
    $('pzl').append(d);
  }
  function html() {
    const me = window.__vtMe, list = window.__vtList || [];
    const start = $('pzlStart'), edit = $('pzlCheckinEdit');
    const wait = (me && window.PZLobbyDisplayWaitingPlayers?.(me.room)) || [];
    const waiting = !!start?.classList.contains('on');
    const off = !start || start.disabled || start.hidden;
    const retry = start?.dataset.do === 'retry';
    let matches = [];
    try {
      const room = (state.rooms || []).find(r => String(r.code).toUpperCase() === String(me?.room).toUpperCase());
      matches = (state.matches || []).filter(m => room && m.roomId === room.id);
    } catch (e) {}
    const online = list.filter(p => p.online);
    const own = me?.isOwnerLounge === true;
    let myRoom, courts = [], since = 0;
    try {
      myRoom = (state.rooms || []).find(r => String(r.code).toUpperCase() === String(me?.room).toUpperCase());
      courts = myRoom ? courtsOfRoom(myRoom) : [];
      const pid = (state.players || []).find(p => p.roomId === myRoom?.id && String(p.lobbyMemberId) === String(me?.id))?.id;
      if (pid) since = Math.max(0, ...(state.logs || []).filter(l => l.kind === 'match' && [...(l.winIds || []), ...(l.loseIds || [])].includes(pid)).map(l => +new Date(l.ts) || 0));
    } catch (e) {}
    const photo = n => { const u = state?.settings?.courtImages?.[n]; return /^data:image\/jpeg;base64,[\w+\/=]+$/.test(u) ? ` style="background:url(${u}) center/cover"` : ''; };
    const shown = own ? courts : matches.map(m => m.courtName);
    const btn = `<button type="button" class="vt-main${waiting ? ' pause' : ' go'}" data-vt="pzlStart" ${!retry && off ? 'disabled' : ''}>${retry ? 'Thử kết nối lại' : off ? esc(start?.textContent || 'Xé vé tạm khóa') : waiting ? '⏸ Tạm dừng xé vé' : '▶ Bắt đầu xé vé'}</button>`;
    const clock = waiting ? `<p class="vt-time">${since ? `<b data-since="${since}"></b> từ trận cuối` : 'Chưa có trận nào để tính giờ chờ'}</p>` : '';
    if (view === 'wait') return `<div class="vt-head"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì"><div><b>Phòng chờ</b><small>Phòng ${esc(me?.room)}${myRoom?.name ? ', ' + esc(myRoom.name) : ''}</small></div></div>
<div class="vt-card"><p><strong>${wait.length}</strong> người đang chờ</p>${clock}</div>
<div class="vt-card"><h3>Sân</h3>${courts.map(n => `<p class="vt-row"><span>${esc(n)}</span><span>${matches.some(m => m.courtName === n) ? 'Đang thi đấu' : 'Sân trống'}</span></p>`).join('') || '<p>Chưa có thông tin sân.</p>'}</div>
<div class="vt-card"><h3>Thành viên chờ</h3>${wait.map(p => `<p class="vt-mem" data-user="${esc(p.id)}">${ava(p)}<span>${esc(p.name)}${p.id === me?.id ? ' (bạn)' : ''}<small>${esc((p.time_slots || []).join(', '))}</small></span></p>`).join('') || '<p>Chưa có ai đang chờ.</p>'}</div>
<div class="vt-bar">${btn}</div>`;
    return `<div class="vt-head"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì"><div><b>Sảnh Trà Đá</b><small>Cùng chơi - Cùng vui - Cùng phát triển</small></div>
<button type="button" data-vt="members" aria-label="Tìm kiếm">🔍</button><button type="button" data-vt="bell" aria-label="Thông báo">🔔</button><button type="button" data-vt="community" aria-label="Cá nhân">${ava(me || {})}</button></div>
<div class="vt-links"><button type="button" data-vt="pzlTab-chat">💬 Phòng Chat Vân Trì</button><button type="button" data-vt="hide">Thu nhỏ</button></div>
<div class="vt-checkin"><div><b>ĐIỂM DANH XÉ VÉ</b><small>${esc($('pzlCheckinSlots')?.textContent)}</small></div>
<button type="button" data-vt="pzlCheckinEdit" ${!edit || edit.disabled ? 'disabled' : ''}>${esc(edit?.textContent || 'Điểm danh')}</button></div>
<div class="vt-card"><h3>Đang chờ ghép trận</h3><div class="vt-avas">${wait.slice(0, 4).map(ava).join('')}${wait.length > 4 ? `<i class="vt-ava">+${wait.length - 4}</i>` : ''}</div>
<p><strong>${wait.length}</strong> người đang chờ</p>
${clock}
${btn}</div>
<div class="vt-card"><h3>Trận đấu đang diễn ra</h3><div class="vt-two">${shown.map(n => { const m = matches.find(x => x.courtName === n); return `<div class="vt-court"><div${photo(n)}><span>${esc(n)}</span></div><p>${m ? `${[...(m.teamA || []), ...(m.teamB || [])].length} người, đang thi đấu` : 'Sân trống'}</p>${own ? `<label>Đổi ảnh<input type="file" accept="image/*" data-court="${esc(n)}" hidden></label>` : ''}</div>`; }).join('') || '<p>Chưa có trận nào đang đấu.</p>'}</div></div>
<div class="vt-grid"><div class="vt-card"><h3>Bảng tin cộng đồng</h3><button type="button" class="vt-all" data-vt="community">Xem tất cả ›</button><div class="vt-post">${window.PZCommunityLatestHtml?.() || '<p>Bấm Xem tất cả để tải bài viết mới.</p>'}</div></div>
<div class="vt-card"><h3>Online (${online.length})</h3><button type="button" data-vt="members">Xem thêm</button>${online.slice(0, 5).map(p => `<p class="vt-mem" data-user="${esc(p.id)}">${ava(p)}${esc(p.name)}</p>`).join('') || '<p>Chưa có ai.</p>'}</div></div>`;
  }
  window.VTProfile = profile;
  function members() {
    $('vtProfile')?.remove();
    const d = document.createElement('div');
    d.id = 'vtProfile';
    d.innerHTML = `<button type="button" data-close>‹ Quay lại</button><h2>Thành viên và tìm kiếm</h2><input type="search" placeholder="Tìm tên hoặc bài viết" aria-label="Tìm kiếm" style="width:100%;min-height:44px;border-radius:12px;padding:8px 12px;color:#0f172a;background:#fff">
<div class="vt-two"><button type="button" data-f="all">Tất cả</button><button type="button" data-f="online">Online</button></div>
<div>${(window.__vtList || []).map(p => `<p class="vt-mem" data-user="${esc(p.id)}" data-name="${esc(String(p.name).toLowerCase())}" data-on="${p.online ? 1 : ''}">${ava(p)}<span>${esc(p.name)}<small> ${p.online ? 'Online' : 'Offline'}</small></span></p>`).join('')}</div><div class="vt-post"></div>`;
    let only = false;
    const filter = () => {
      const q = d.querySelector('input').value.trim().toLowerCase();
      d.querySelectorAll('[data-name]').forEach(r => { r.style.display = r.dataset.name.includes(q) && (!only || r.dataset.on) ? '' : 'none'; });
      d.querySelector('.vt-post').innerHTML = q ? window.PZCommunitySearch?.(q) || '<p>Không thấy bài viết phù hợp trong số đã tải.</p>' : '';
    };
    d.addEventListener('input', filter);
    d.addEventListener('click', e => {
      if (e.target.closest('[data-close]')) return d.remove();
      const f = e.target.closest('[data-f]');
      if (f) { only = f.dataset.f === 'online'; return filter(); }
      const u = e.target.closest('[data-user]');
      if (u) profile(u.dataset.user);
    });
    $('pzl').append(d);
  }
  // Chat: bấm avatar trong danh sách hội thoại để xem hồ sơ (bấm tên vẫn mở chat).
  document.addEventListener('click', e => {
    const a = e.target.closest('#pzl .pzl-conv-avatar');
    const id = a?.closest('[data-chat-peer]')?.dataset.chatPeer;
    if (!id || id === 'group') return;
    e.preventDefault(); e.stopPropagation(); profile(id);
  }, true);
  let last = '';
  setInterval(() => {
    const pane = $('pzlPane-list');
    if (!pane || pane.hidden || document.hidden) return;
    let box = $('vtHome');
    if (!box) {
      box = document.createElement('div'); box.id = 'vtHome'; last = '';
      box.addEventListener('click', e => {
        const u = e.target.closest('[data-user]');
        if (u) return profile(u.dataset.user);
        const t = e.target.closest('[data-vt]');
        if (!t) return;
        const k = t.dataset.vt;
        if (k === 'members') members();
        else if (k === 'community') window.PZOpenCommunity?.();
        else if (k === 'bell') window.pzEnablePush?.();
        else if (k === 'hide') document.querySelector('#pzl [data-do="hide"]')?.click();
        else $(k)?.click();
      });
      box.addEventListener('change', async e => {
        const f = e.target.files?.[0], n = e.target.dataset.court;
        if (!f || !n || !window.__vtMe?.isOwnerLounge) return;
        const img = await createImageBitmap(f), cv = document.createElement('canvas');
        cv.width = 480; cv.height = 270;
        const k = Math.max(480 / img.width, 270 / img.height);
        cv.getContext('2d').drawImage(img, (480 - img.width * k) / 2, (270 - img.height * k) / 2, img.width * k, img.height * k);
        (state.settings.courtImages ||= {})[n] = cv.toDataURL('image/jpeg', .7);
        saveState();
      });
      pane.prepend(box);
      if (!$('vtNav')) {
        const nav = document.createElement('nav'); nav.id = 'vtNav';
        nav.innerHTML = [['home', '🏠', 'Trang chủ'], ['wait', '👥', 'Phòng chờ'], ['new', '+', ''], ['game', '🎮', 'Trò chơi'], ['me', '👤', 'Cá nhân']].map(([k, i, l]) => `<button type="button" data-nav="${k}" aria-label="${l || 'Tạo bài viết'}"><i>${i}</i>${l}</button>`).join('');
        nav.addEventListener('click', e => {
          const k = e.target.closest('[data-nav]')?.dataset.nav;
          if (!k) return;
          if (k !== 'new' && k !== 'me') {
            view = k === 'wait' ? 'wait' : 'home';
            nav.querySelectorAll('button').forEach(b => b.classList.toggle('sel', b.dataset.nav === k));
          }
          if (k === 'me') return profile(window.__vtMe?.id);
          if (k === 'new') return window.PZOpenCommunity?.();
          $(k === 'game' ? 'pzlTab-boardrooms' : 'pzlTab-list')?.click();
          const main = document.querySelector('#pzl main');
          if (main) main.scrollTop = 0;
        });
        $('pzl').append(nav);
      }
    }
    pane.classList.toggle('vt-wait', view === 'wait');
    const next = html();
    if (next !== last) box.innerHTML = last = next;
    const t = box.querySelector('[data-since]');
    if (t) { const d = Math.max(0, (Date.now() - t.dataset.since) / 1000 | 0); t.textContent = [d / 3600, d / 60 % 60, d % 60].map(x => String(x | 0).padStart(2, '0')).join(':'); }
  }, 800);
})();
