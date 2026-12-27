/* Vân Trì Pickleball – premium community shell.
 * UI only: all actions delegate to the existing lobby/community APIs.
 * No database writes, API contracts, matching rules or 21:00/00:00 rules are changed here.
 */
(() => {
  'use strict';
  if (window.__VT_HOME_REDESIGN__) return;
  window.__VT_HOME_REDESIGN__ = true;

  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const cleanId = value => String(value ?? '').trim();
  let view = 'home';
  let lastMarkup = '';
  let actionBusy = false;
  let homeWarmAt = 0;
  let previousScrollTop = 0;
  let profileReturnScroll = 0;

  const getMe = () => window.__vtMe || null;
  // The main app state is a top-level lexical `let state`, not a window property.
  const appState = () => { try { return typeof state !== 'undefined' && state && typeof state === 'object' ? state : null; } catch (_) { return null; } };
  const getMembers = () => Array.isArray(window.__vtList) ? window.__vtList : [];
  const communityProfile = id => window.PZCommunityProfileForMember?.(String(id)) || null;
  const memberById = id => getMembers().find(p => String(p.id) === String(id)) || null;
  const getName = p => communityProfile(p?.id)?.display_name || p?.display_name || p?.name || 'Thành viên';
  const getAvatar = p => communityProfile(p?.id)?.avatar_url || p?.avatar_url || '';
  const initials = value => String(value || 'VT').trim().split(/\s+/).slice(-2).map(x => x[0] || '').join('').toUpperCase() || 'VT';
  const avatar = (person, extra = '') => {
    const id = cleanId(person?.id);
    const name = getName(person);
    const src = getAvatar(person);
    return `<button type="button" class="vt-avatar ${extra}" data-user="${esc(id)}" aria-label="Xem hồ sơ ${esc(name)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(initials(name))}</span>`}</button>`;
  };
  const avatarStatic = (person, extra = '') => {
    const name = getName(person), src = getAvatar(person);
    return `<span class="vt-avatar ${extra}" aria-hidden="true">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(initials(name))}</span>`}</span>`;
  };
  const asArray = value => Array.isArray(value) ? value : [];
  const isOnline = p => p?.online === true || p?.online === 1 || p?.online === '1' || p?.online === 'true' || p?.online === 't' || p?.lobbyOnline === true;
  const safeRoom = () => {
    const me = getMe();
    try { return (appState()?.rooms || []).find(r => String(r.code || '').toUpperCase() === String(me?.room || '').toUpperCase()) || null; }
    catch (_) { return null; }
  };
  const roomMatches = () => {
    const room = safeRoom();
    try { return asArray(appState()?.matches).filter(m => room && String(m.roomId) === String(room.id)); }
    catch (_) { return []; }
  };
  const roomCourts = () => {
    const room = safeRoom();
    try { return room && typeof courtsOfRoom === 'function' ? asArray(courtsOfRoom(room)) : []; }
    catch (_) { return []; }
  };
  const waitingPlayers = () => {
    const me = getMe();
    try { return me ? asArray(window.PZLobbyDisplayWaitingPlayers?.(me.room)) : []; }
    catch (_) { return []; }
  };
  const actionState = () => {
    const me = getMe();
    const original = $('pzlStart');
    const status = window.PZLobbyGuestStatus?.() || {};
    const retry = original?.dataset.do === 'retry';
    const owner = me?.isOwnerLounge === true;
    const blocked = owner || !!me?.socialOnly || !!me?.dailyResetRequired || !!status.social;
    const ready = status.ready ?? !!me?.ready;
    const paused = status.queueStatus === 'paused' || me?.queueStatus === 'paused';
    const disabled = !retry && (!me || blocked || !original || original.disabled || original.hidden);
    return {
      retry, owner, blocked, ready,
      label: retry ? 'Thử kết nối lại sảnh' : blocked ? 'Xé vé đang tạm khóa' : ready ? 'Ⅱ  TẠM DỪNG XÉ VÉ' : paused ? '▶  TIẾP TỤC XÉ VÉ' : '▶  BẮT ĐẦU XÉ VÉ',
      sub: retry ? 'Khôi phục kết nối sảnh chờ' : blocked ? 'Sảnh giao lưu vẫn mở' : ready ? 'Đang tham gia hàng chờ' : paused ? 'Bạn đã tạm dừng' : 'Chủ động bắt đầu khi sẵn sàng',
      disabled: disabled || actionBusy
    };
  };
  const sinceLastMatch = () => {
    const me = getMe(), room = safeRoom();
    if (!me || !room) return 0;
    try {
      const player = asArray(appState()?.players).find(p => p.roomId === room.id && String(p.lobbyMemberId) === String(me.id));
      if (!player) return 0;
      return Math.max(0, ...asArray(appState()?.logs)
        .filter(log => log.kind === 'match' && [...asArray(log.winIds), ...asArray(log.loseIds)].includes(player.id))
        .map(log => Number(new Date(log.ts)) || 0));
    } catch (_) { return 0; }
  };
  const courtImage = name => {
    try {
      const value = appState()?.settings?.courtImages?.[name];
      return /^data:image\/(?:jpeg|png|webp);base64,[\w+/=]+$/.test(String(value || '')) ? value : '';
    } catch (_) { return ''; }
  };
  const playerName = id => {
    try { return asArray(appState()?.players).find(p => String(p.id) === String(id))?.name || 'Thành viên'; }
    catch (_) { return 'Thành viên'; }
  };
  const matchCard = (court, matches, canEdit) => {
    const match = matches.find(m => String(m.courtName) === String(court));
    const image = courtImage(court);
    const names = match ? [...asArray(match.teamA), ...asArray(match.teamB)].map(playerName) : [];
    return `<article class="vt-court-card">
      <div class="vt-court-photo ${image ? 'has-photo' : ''}" ${image ? `style="background-image:url('${image}')"` : ''} aria-label="${esc(court)}">
        <span class="vt-live-pill">${match ? '<i></i> ĐANG ĐẤU' : 'SÂN TRỐNG'}</span>
        <b>${esc(court)}</b>
      </div>
      <div class="vt-court-meta"><span>${match ? `${names.length} thành viên` : 'Chưa có trận đấu'}</span>${match ? `<small>${esc(names.slice(0,4).join(' · '))}</small>` : '<small>Sẵn sàng cho lượt tiếp theo</small>'}</div>
      ${canEdit ? `<label class="vt-photo-edit">Đổi ảnh sân<input type="file" accept="image/jpeg,image/png,image/webp" data-court="${esc(court)}" hidden></label>` : ''}
    </article>`;
  };
  const communityPreview = () => {
    const html = window.PZCommunityHomePreview?.();
    if (html) return html;
    return '<div class="vt-empty"><span>✦</span><b>Khoảnh khắc Vân Trì</b><small>Bảng tin sẽ hiển thị khi tải được bài viết cộng đồng.</small><button type="button" data-vt="community">Mở Cộng đồng</button></div>';
  };

  function openProfile(id, fallback = null) {
    const member = memberById(id) || (String(getMe()?.id) === String(id) ? getMe() : null) || fallback;
    if (!member) return;
    const me = getMe();
    const own = String(me?.id) === String(member.id);
    const profileData = communityProfile(member.id) || {};
    const name = profileData.display_name || member.display_name || member.name || 'Thành viên';
    const slots = asArray(member.time_slots || member.timeSlots);
    const posts = window.PZCommunityPostsBy?.(member.id) || '';
    const before = document.querySelector('#pzl main')?.scrollTop || 0;
    profileReturnScroll = before;
    $('vtProfile')?.remove();
    const dialog = document.createElement('section');
    dialog.id = 'vtProfile';
    dialog.className = 'vt-profile-screen';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', `Hồ sơ ${name}`);
    const avatarHtml = avatar({ ...member, display_name: name, avatar_url: profileData.avatar_url || member.avatar_url }, 'vt-profile-avatar');
    dialog.innerHTML = `
      <header class="vt-profile-top"><button type="button" data-close aria-label="Quay lại">‹</button><b>HỒ SƠ THÀNH VIÊN</b><span></span></header>
      <div class="vt-profile-cover"><span>VÂN TRÌ</span><small>PICKLEBALL CLUB</small></div>
      <div class="vt-profile-summary">${avatarHtml}<div class="vt-profile-name"><h2>${esc(name)}</h2><span class="vt-online ${isOnline(member) || own ? 'is-online' : ''}"><i></i>${own || isOnline(member) ? 'Đang hoạt động' : 'Không hoạt động'}</span></div></div>
      <div class="vt-profile-actions">${own
        ? `<button type="button" data-slots ${$('pzlCheckinEdit')?.disabled ? 'disabled' : ''}>🕒 Sửa khung giờ</button><button type="button" data-avatar>📷 Đổi ảnh đại diện</button>`
        : memberById(member.id) ? `<button type="button" class="primary" data-msg="${esc(member.id)}">💬 Nhắn tin</button>` : `<span class="vt-profile-readonly">Hồ sơ công khai</span>`}</div>
      <div class="vt-profile-facts">${slots.length ? `<div><small>KHUNG GIỜ ĐÃ ĐĂNG KÝ</small><b>${esc(slots.join(' · '))}</b></div>` : ''}<div><small>THÀNH VIÊN</small><b>${own ? 'Hồ sơ của bạn' : 'Cộng đồng Vân Trì'}</b></div></div>
      <section class="vt-profile-posts"><div class="vt-section-heading"><h3>Bài viết</h3><small>Bài đã tải từ Cộng đồng</small></div>${posts || '<div class="vt-empty"><span>✦</span><b>Chưa có bài viết đã tải</b><small>Không có nội dung nào để hiển thị ở thời điểm này.</small></div>'}</section>`;
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-close]')) return closeProfile();
      if (event.target.closest('[data-slots]')) { closeProfile(); $('pzlCheckinEdit')?.click(); return; }
      if (event.target.closest('[data-avatar]')) { closeProfile(); window.PZOpenCommunity?.(); return; }
      const message = event.target.closest('[data-msg]')?.dataset.msg;
      if (message) { closeProfile(); openConversation(message); }
      const person = event.target.closest('[data-user]');
      if (person && String(person.dataset.user) !== String(member.id)) openProfile(person.dataset.user);
    });
    $('pzl')?.append(dialog);
    dialog.querySelector('[data-close]')?.focus();
  }
  function closeProfile() {
    $('vtProfile')?.remove();
    const main = document.querySelector('#pzl main');
    if (main) main.scrollTop = profileReturnScroll;
  }
  function openConversation(id) {
    $('pzlTab-chat')?.click();
    const tryOpen = () => {
      const item = [...document.querySelectorAll('#pzl [data-chat-peer]')].find(button => String(button.dataset.chatPeer) === String(id));
      if (item) item.click();
    };
    setTimeout(tryOpen, 220);
    setTimeout(tryOpen, 700);
  }
  window.VTProfile = openProfile;
  window.VTCommunityProfile = (person) => {
    if (!person) return;
    const found = getMembers().find(p => String(communityProfile(p.id)?.profile_id || '') === String(person.id || ''));
    openProfile(found?.id || person.member_id || person.id, found || { id: person.member_id || person.id, name: person.display_name || person.name, avatar_url: person.avatar_url });
  };

  function actionMarkup() {
    const status = actionState();
    return `<div class="vt-action-dock"><div><span class="vt-action-dot ${status.ready ? 'on' : ''}"></span><b>${esc(status.sub)}</b><small>${status.blocked ? 'Bạn vẫn có thể trò chuyện và giao lưu.' : 'Trạng thái được xác nhận từ sảnh.'}</small></div><button type="button" class="vt-main-action ${status.ready ? 'is-paused' : ''}" data-vt-action ${status.disabled ? 'disabled' : ''} aria-busy="${actionBusy ? 'true' : 'false'}">${actionBusy ? '<span class="vt-spinner"></span> ĐANG XỬ LÝ…' : esc(status.label)}</button></div>`;
  }
  function renderMembersSearch() {
    const members = getMembers();
    $('vtProfile')?.remove();
    const dialog = document.createElement('section');
    dialog.id = 'vtProfile'; dialog.className = 'vt-members-screen';
    dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = `<header class="vt-profile-top"><button type="button" data-close>‹</button><b>THÀNH VIÊN VÂN TRÌ</b><span></span></header>
      <div class="vt-members-intro"><h2>Khám phá thành viên</h2><p>Tìm kiếm trong danh sách thành viên của phòng hiện tại.</p></div>
      <label class="vt-search-box"><span>⌕</span><input type="search" placeholder="Tìm theo tên thành viên…" aria-label="Tìm thành viên"></label>
      <div class="vt-filter-row"><button type="button" class="active" data-filter="all">Tất cả</button><button type="button" data-filter="online">Đang online</button><button type="button" data-filter="time">Có khung giờ</button></div>
      <div class="vt-member-results">${members.map(p => memberRow(p)).join('') || '<div class="vt-empty"><b>Chưa có dữ liệu thành viên</b><small>Danh sách sẽ hiện khi sảnh đồng bộ thành công.</small></div>'}</div>
      <div class="vt-community-search-results"></div>`;
    let filter = 'all';
    const apply = () => {
      const q = dialog.querySelector('input').value.trim().toLocaleLowerCase('vi');
      dialog.querySelectorAll('[data-member-row]').forEach(row => {
        const okName = row.dataset.search.includes(q);
        const okFilter = filter === 'all' || (filter === 'online' ? row.dataset.online === '1' : row.dataset.slots === '1');
        row.hidden = !(okName && okFilter);
      });
      const posts = dialog.querySelector('.vt-community-search-results');
      if (posts) posts.innerHTML = q ? (window.PZCommunitySearch?.(q) || '') : '';
    };
    dialog.addEventListener('input', apply);
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-close]')) return closeProfile();
      const tab = event.target.closest('[data-filter]');
      if (tab) {
        filter = tab.dataset.filter;
        dialog.querySelectorAll('[data-filter]').forEach(button => button.classList.toggle('active', button === tab));
        apply(); return;
      }
      const person = event.target.closest('[data-user]');
      if (person) openProfile(person.dataset.user);
    });
    $('pzl')?.append(dialog);
    dialog.querySelector('input')?.focus();
  }
  const memberRow = p => {
    const name = getName(p);
    const slots = asArray(p.time_slots || p.timeSlots);
    const online = isOnline(p);
    return `<button type="button" class="vt-member-row" data-user="${esc(p.id)}" data-member-row data-search="${esc(name.toLocaleLowerCase('vi'))}" data-online="${online ? '1' : '0'}" data-slots="${slots.length ? '1' : '0'}">
      ${avatarStatic(p)}<span><b>${esc(name)}</b><small>${esc(slots.join(' · ') || (online ? 'Đang hoạt động' : 'Thành viên phòng'))}</small></span><i class="vt-online-dot ${online ? 'on' : ''}"></i><span class="vt-row-chevron">›</span></button>`;
  };

  function homeMarkup() {
    const me = getMe();
    const members = getMembers();
    const waiting = waitingPlayers();
    const matches = roomMatches();
    const courts = roomCourts();
    const online = members.filter(isOnline);
    const owner = me?.isOwnerLounge === true;
    const room = safeRoom();
    const start = $('pzlStart');
    const checkin = $('pzlCheckinState')?.textContent || 'Đang đồng bộ điểm danh';
    const slots = $('pzlCheckinSlots')?.textContent || 'Chưa có thông tin khung giờ';
    const lastMatch = sinceLastMatch();
    const clock = lastMatch ? `<span data-since="${lastMatch}">00:00:00</span>` : '';
    const names = courts.length ? courts : [...new Set(matches.map(match => match.courtName).filter(Boolean))];
    const queueStatus = actionState();
    return `
      <div class="vt-topbar">
        <div class="vt-brand"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì Pickleball Club" width="52" height="52"><span><b>VÂN TRÌ</b><small>PICKLEBALL CLUB</small></span></div>
        <div class="vt-top-title"><b>Sảnh Trà Đá</b><small>Kết nối · Giao lưu · Cùng phát triển</small></div>
        <div class="vt-top-actions"><button type="button" data-vt="members" aria-label="Tìm thành viên">⌕</button><button type="button" data-vt="bell" aria-label="Bật thông báo">♧</button>${avatar(me || {}, 'vt-header-avatar')}</div>
      </div>
      <div class="vt-home-content">
        <section class="vt-checkin-banner">
          <div class="vt-checkin-symbol">✓</div><div class="vt-checkin-copy"><b>ĐIỂM DANH XÉ VÉ</b><span>${esc(checkin)}</span><small>${esc(slots)}</small></div>
          <button type="button" data-vt="pzlCheckinEdit" ${!$('pzlCheckinEdit') || $('pzlCheckinEdit').disabled ? 'disabled' : ''}>${esc($('pzlCheckinEdit')?.textContent || 'Điểm danh')}</button>
        </section>
        <div class="vt-quick-links"><button type="button" data-vt="chat"><span>▤</span>Phòng Chat Vân Trì</button><button type="button" data-vt="video"><span>◉</span>Phòng Video</button><button type="button" data-vt="members"><span>♙</span>Thành viên</button></div>
        <div class="vt-home-columns">
          <div class="vt-home-main">
            <section class="vt-panel vt-queue-panel">
              <div class="vt-panel-heading"><div><span class="vt-eyebrow">HÀNG CHỜ TRỰC TUYẾN</span><h2>Đang chờ ghép trận</h2><small>${queueStatus.ready ? 'Bạn đang tham gia hàng chờ ghép trận.' : 'Chủ động bắt đầu xé vé khi sẵn sàng.'}</small></div><span class="vt-count-pill"><i></i>${waiting.length} người</span></div>
              <div class="vt-queue-people">${waiting.slice(0,7).map(p => avatar(p)).join('')}${waiting.length > 7 ? `<span class="vt-avatar-more">+${waiting.length - 7}</span>` : ''}${!waiting.length ? '<span class="vt-no-queue">Chưa có thành viên trong hàng chờ.</span>' : ''}</div>
              <div class="vt-queue-foot"><div><small>THỜI GIAN CHỜ</small><b>${clock || (queueStatus.ready ? 'Đang chờ' : 'Chưa bắt đầu')}</b></div><button type="button" data-vt="wait">Xem phòng chờ ›</button></div>
              <div class="vt-action-inline">${actionMarkup()}</div>
            </section>
            <section class="vt-panel">
              <div class="vt-panel-heading"><div><span class="vt-eyebrow">SÂN VÀ TRẬN ĐẤU</span><h2>Trận đấu đang diễn ra</h2></div><span class="vt-panel-count">${matches.length} trận</span></div>
              <div class="vt-court-grid">${names.map(name => matchCard(name, matches, owner)).join('') || '<div class="vt-empty"><span>🏓</span><b>Chưa có trận đấu đang diễn ra</b><small>Danh sách được lấy từ trạng thái trận hiện tại.</small></div>'}</div>
            </section>
            <section class="vt-panel vt-feed-panel">
              <div class="vt-panel-heading"><div><span class="vt-eyebrow">KẾT NỐI CỘNG ĐỒNG</span><h2>Bảng tin cộng đồng</h2></div><button type="button" class="vt-see-all" data-vt="community">XEM TẤT CẢ ›</button></div>
              <div class="vt-home-feed">${communityPreview()}</div>
            </section>
          </div>
          <aside class="vt-home-aside">
            <section class="vt-panel vt-online-panel"><div class="vt-panel-heading"><div><span class="vt-eyebrow">ĐANG HOẠT ĐỘNG</span><h2>Thành viên online</h2></div><span class="vt-online-total">${online.length}</span></div>
              <div class="vt-online-list">${online.slice(0,9).map(p => `<button type="button" class="vt-online-person" data-user="${esc(p.id)}">${avatarStatic(p)}<span><b>${esc(getName(p))}</b><small><i></i>Đang online</small></span></button>`).join('') || '<div class="vt-empty compact"><small>Chưa có trạng thái online được đồng bộ.</small></div>'}</div>
              <button type="button" class="vt-outline-wide" data-vt="members">Xem tất cả thành viên</button>
            </section>
            <section class="vt-panel vt-room-info"><span class="vt-eyebrow">THÔNG TIN SẢNH</span><h2>${esc(me?.room ? `Phòng ${me.room}` : 'Trà đá Vân Trì')}</h2><p>${esc(room?.name || 'Kết nối và giao lưu cùng cộng đồng Vân Trì.')}</p><div class="vt-info-line"><span>Thành viên phòng</span><b>${members.length}</b></div><div class="vt-info-line"><span>Sân trong phòng</span><b>${courts.length}</b></div><button type="button" data-vt="wait">Mở phòng chờ ›</button></section>
          </aside>
        </div>
        ${actionMarkup()}
      </div>`;
  }

  function waitingMarkup() {
    const me = getMe();
    const waiting = waitingPlayers();
    const courts = roomCourts();
    const matches = roomMatches();
    const since = sinceLastMatch();
    return `<div class="vt-wait-head"><button type="button" data-vt="home" aria-label="Về trang chủ">‹</button><div><span class="vt-eyebrow">VÂN TRÌ PICKLEBALL CLUB</span><h1>Phòng chờ ghép trận</h1><small>Phòng ${esc(me?.room || '')} · ${esc(safeRoom()?.name || 'Sảnh chờ')}</small></div></div>
      <section class="vt-panel vt-wait-summary"><div class="vt-wait-status"><i></i><div><b>${actionState().ready ? 'Bạn đang chờ ghép trận' : 'Theo dõi lượt chờ'}</b><small>Danh sách người chơi lấy trực tiếp từ sảnh hiện tại.</small></div></div><div class="vt-wait-stats"><div><b>${waiting.length}</b><small>Người đang chờ</small></div><div><b>${matches.length}</b><small>Trận đang đấu</small></div><div><b>${since ? `<span data-since="${since}">00:00:00</span>` : '—'}</b><small>Từ trận cuối của bạn</small></div></div></section>
      <section class="vt-panel"><div class="vt-panel-heading"><div><span class="vt-eyebrow">NGƯỜI CHƠI</span><h2>Thành viên đang chờ</h2></div><span class="vt-count-pill">${waiting.length} người</span></div><div class="vt-wait-list">${waiting.map((p,i) => `<div class="vt-wait-row"><span class="vt-wait-number">${i+1}</span>${avatar(p)}<span><b>${esc(getName(p))}${String(p.id)===String(me?.id)?' · Bạn':''}</b><small>${esc(asArray(p.time_slots || p.timeSlots).join(' · ') || 'Đã vào hàng chờ')}</small></span><span class="vt-wait-live">ĐANG CHỜ</span></div>`).join('') || '<div class="vt-empty"><span>⌛</span><b>Chưa có ai trong hàng chờ</b><small>Khi thành viên bắt đầu xé vé, họ sẽ xuất hiện tại đây.</small></div>'}</div></section>
      <section class="vt-panel"><div class="vt-panel-heading"><div><span class="vt-eyebrow">ĐIỀU PHỐI SÂN</span><h2>Tình trạng các sân</h2></div></div><div class="vt-court-grid">${courts.map(name => matchCard(name,matches,me?.isOwnerLounge === true)).join('') || '<div class="vt-empty"><small>Chưa có thông tin sân được tải.</small></div>'}</div></section>
      ${actionMarkup()}`;
  }

  function render() {
    const pane = $('pzlPane-list');
    if (!pane || pane.hidden || document.hidden) return;
    let root = $('vtHome');
    if (!root) {
      root = document.createElement('div'); root.id = 'vtHome';
      root.addEventListener('click', onHomeClick);
      root.addEventListener('change', onHomeChange);
      pane.prepend(root);
    }
    pane.classList.toggle('vt-wait', view === 'wait');
    const markup = view === 'wait' ? waitingMarkup() : homeMarkup();
    if (markup !== lastMarkup) { root.innerHTML = markup; lastMarkup = markup; }
    updateClocks(root);
    syncBottomNav();
  }
  function updateClocks(root) {
    const now = Date.now();
    root.querySelectorAll('[data-since]').forEach(el => {
      const start = Number(el.dataset.since);
      const seconds = Math.max(0, Math.floor((now - start) / 1000));
      el.textContent = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
    });
  }
  function syncBottomNav() {
    const nav = $('vtNav');
    if (!nav) return;
    nav.querySelectorAll('[data-nav]').forEach(button => {
      const key = button.dataset.nav;
      button.classList.toggle('sel', key === (view === 'wait' ? 'wait' : 'home'));
      button.setAttribute('aria-current', key === (view === 'wait' ? 'wait' : 'home') ? 'page' : 'false');
    });
  }
  async function doPrimaryAction(button) {
    if (actionBusy) return;
    const status = actionState();
    if (status.disabled) return;
    actionBusy = true; lastMarkup = ''; render();
    try {
      if (status.retry) {
        const retry = $('pzlStart');
        if (retry) retry.click();
        return;
      }
      if (typeof window.PZLobbySetReady !== 'function') throw new Error('Chức năng xé vé chưa được tải. Vui lòng tải lại trang.');
      const result = await window.PZLobbySetReady(!status.ready);
      if (result !== true) throw new Error('Máy chủ chưa xác nhận thao tác. Vui lòng kiểm tra trạng thái sảnh.');
    } catch (error) {
      console.warn('[Vân Trì action]', error);
      if (typeof toast === 'function') toast(error?.message || 'Chưa thực hiện được thao tác.', 'error');
    } finally {
      window.setTimeout(() => { actionBusy = false; lastMarkup = ''; render(); }, 650);
    }
  }
  function onHomeClick(event) {
    const profileButton = event.target.closest('[data-user]');
    if (profileButton) { event.preventDefault(); openProfile(profileButton.dataset.user); return; }
    const action = event.target.closest('[data-vt-action]');
    if (action) { event.preventDefault(); doPrimaryAction(action); return; }
    const target = event.target.closest('[data-vt]');
    if (target) {
      const key = target.dataset.vt;
      if (key === 'home') { view='home'; lastMarkup=''; $('pzlTab-list')?.click(); render(); }
      else if (key === 'wait') { view='wait'; lastMarkup=''; $('pzlTab-list')?.click(); render(); }
      else if (key === 'members') renderMembersSearch();
      else if (key === 'community') window.PZOpenCommunity?.();
      else if (key === 'bell') {
        window.pzEnablePush?.();
        target.setAttribute('aria-label','Yêu cầu bật thông báo đã được gửi');
      }
      else if (key === 'chat') $('pzlTab-chat')?.click();
      else if (key === 'video') $('pzlTab-call')?.click();
      else if (key === 'game') $('pzlTab-boardrooms')?.click();
      else if (key === 'pzlCheckinEdit') $('pzlCheckinEdit')?.click();
      return;
    }
  }
  async function onHomeChange(event) {
    const file = event.target.files?.[0];
    const name = event.target.dataset.court;
    if (!file || !name || getMe()?.isOwnerLounge !== true) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) { (typeof toast === 'function' ? toast('Chọn ảnh JPG, PNG hoặc WebP.', 'error') : null); event.target.value=''; return; }
    if (file.size > 8 * 1024 * 1024) { (typeof toast === 'function' ? toast('Ảnh sân tối đa 8 MB trước khi nén.', 'error') : null); event.target.value=''; return; }
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement('canvas'); canvas.width=640; canvas.height=360;
      const scale=Math.max(640/bitmap.width,360/bitmap.height);
      canvas.getContext('2d',{alpha:false}).drawImage(bitmap,(640-bitmap.width*scale)/2,(360-bitmap.height*scale)/2,bitmap.width*scale,bitmap.height*scale);
      const dataUrl=canvas.toDataURL('image/jpeg',.68);
      bitmap.close?.();
      const app = appState();
      if (!app?.settings) throw new Error('Trạng thái sân chưa sẵn sàng.');
      (app.settings.courtImages ||= {})[name]=dataUrl;
      if (typeof saveState === 'function') await saveState();
      (typeof toast === 'function' ? toast('Đã lưu ảnh sân.', 'success') : null);
      lastMarkup=''; render();
    } catch (error) { console.warn('[Vân Trì court image]',error); (typeof toast === 'function' ? toast('Chưa lưu được ảnh sân.', 'error') : null); }
    finally { event.target.value=''; }
  }

  function createNavigation() {
    if ($('vtNav') || !$('pzl')) return;
    const nav = document.createElement('nav'); nav.id='vtNav'; nav.setAttribute('aria-label','Điều hướng chính');
    nav.innerHTML = [
      ['home','⌂','Trang chủ'],['wait','♧','Phòng chờ'],['new','＋','Tạo mới'],['game','♟','Trò chơi'],['me','◉','Cá nhân']
    ].map(([key,icon,label])=>`<button type="button" data-nav="${key}" aria-label="${label}" ${key==='home'?'aria-current="page"':''}><i>${icon}</i><span>${label}</span></button>`).join('');
    nav.addEventListener('click', event => {
      const button = event.target.closest('[data-nav]'); if (!button) return;
      const key = button.dataset.nav;
      if (key==='me') return openProfile(getMe()?.id);
      if (key==='new') return window.PZOpenCommunity?.();
      if (key==='game') { $('pzlTab-boardrooms')?.click(); return; }
      view = key==='wait' ? 'wait' : 'home'; lastMarkup='';
      $('pzlTab-list')?.click(); render();
    });
    $('pzl').append(nav);
  }

  // Profiles are accessible from names and avatars in the conversation list, message thread and call tiles.
  document.addEventListener('click', event => {
    const row = event.target.closest('#pzl .pzl-conversation[data-chat-peer]');
    const peerId = row?.dataset.chatPeer;
    const inProfileTarget = event.target.closest('.pzl-conv-avatar,.pzl-conv-copy b');
    if (peerId && peerId !== 'group' && inProfileTarget) {
      event.preventDefault(); event.stopImmediatePropagation(); openProfile(peerId); return;
    }
    const headerTarget = event.target.closest('[data-vt-profile-peer]');
    if (headerTarget) {
      const id = headerTarget.dataset.vtProfilePeer;
      if (id && id !== 'group') { event.preventDefault(); event.stopImmediatePropagation(); openProfile(id); return; }
    }
    const messageTarget = event.target.closest('#pzlLog [data-vt-profile-peer]');
    if (messageTarget) { event.preventDefault(); event.stopImmediatePropagation(); openProfile(messageTarget.dataset.vtProfilePeer); }
  }, true);

  function start() {
    const pane=$('pzlPane-list'); if (!pane || !$('pzl')) return;
    createNavigation();
    render();
    window.addEventListener('pz-lobby-ready', () => {
      lastMarkup=''; createNavigation(); render();
      const me=getMe();
      if (me && Date.now()-homeWarmAt>60000) {
        homeWarmAt=Date.now();
        window.PZCommunityWarmHome?.().then(()=>{lastMarkup='';render();}).catch(()=>{});
      }
    });
    window.addEventListener('pz-community-profiles-updated',()=>{lastMarkup='';render();});
    window.addEventListener('resize',()=>{ if (window.matchMedia('(min-width:768px)').matches) document.querySelector('#pzl main')?.style.removeProperty('padding-bottom'); },{passive:true});
    if (getMe()) window.PZCommunityWarmHome?.().then(()=>{lastMarkup='';render();}).catch(()=>{});
    window.setInterval(() => {
      if (document.hidden || !$('pzl') || $('pzl').hidden) return;
      const listPane=$('pzlPane-list');
      if (!listPane || listPane.hidden) return;
      // The lobby refreshes data from Supabase. Re-render only if its serialized UI state changed;
      // otherwise update the clock text without replacing DOM nodes or disturbing scroll/input state.
      render();
    }, 2200);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded',start,{once:true});
  else start();
})();
