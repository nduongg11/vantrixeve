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
  let notificationUnreadCount = 0;
  let notificationLastFetchAt = 0;
  let notificationFetchBusy = false;
  const isUuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));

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
      const settings = appState()?.settings || {};
      const pathOrUrl = String(settings.courtImagePaths?.[name] || '');
      const base = String(window.SUPABASE_URL || (typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : '')).replace(/\/$/,'');
      if (base && pathOrUrl.startsWith(base + '/storage/v1/object/public/pz-community/') && /^https:\/\//i.test(pathOrUrl)) return pathOrUrl;
      const legacy = settings.courtImages?.[name];
      return /^data:image\/(?:jpeg|png|webp);base64,[\w+/=]+$/.test(String(legacy || '')) ? legacy : '';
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
    const rawId = cleanId(id);
    const member = memberById(rawId) || (String(getMe()?.id) === rawId ? getMe() : null) || fallback;
    if (!member) return;
    const me = getMe();
    const memberId = cleanId(member.id || rawId);
    const own = String(me?.id) === memberId;
    const mapped = communityProfile(memberId) || {};
    const profileId = cleanId(mapped.profile_id || fallback?.profile_id || (isUuid(rawId) ? rawId : ''));
    const slots = asArray(member.time_slots || member.timeSlots);
    const before = document.querySelector('#pzl main')?.scrollTop || 0;
    profileReturnScroll = before;
    $('vtProfile')?.remove();
    const dialog = document.createElement('section');
    dialog.id = 'vtProfile';
    dialog.className = 'vt-profile-screen';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', `Hồ sơ ${getName(member)}`);

    const renderProfile = (remote = null) => {
      const data = remote?.profile || remote || {};
      const name = data.display_name || mapped.display_name || member.display_name || member.name || 'Thành viên';
      const avatarUrl = data.avatar_url || mapped.avatar_url || member.avatar_url || '';
      const coverUrl = data.cover_url || mapped.cover_url || '';
      const bio = String(data.bio ?? mapped.bio ?? '').slice(0,320);
      const posts = Array.isArray(remote?.items) ? remote.items : [];
      const postMarkup = posts.length ? posts.map(post => {
        const media = asArray(post.media).map(item => {
          const url = String(item.url || '');
          if (!/^https:\/\//i.test(url)) return '';
          return String(item.mime || '').startsWith('video/')
            ? `<video controls playsinline preload="metadata" src="${esc(url)}"></video>`
            : `<img src="${esc(url)}" alt="Ảnh bài viết" loading="lazy" decoding="async">`;
        }).join('');
        const stamp = post.created_at ? new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(post.created_at)) : '';
        return `<article class="vt-profile-post"><small>${esc(stamp)}</small><p>${esc(post.content || '')}</p>${media}</article>`;
      }).join('') : (window.PZCommunityPostsBy?.(memberId) || '<div class="vt-empty"><span>✦</span><b>Chưa có bài viết</b><small>Chưa có bài viết công khai được tải cho thành viên này.</small></div>');
      const avatarMarkup = avatarUrl
        ? `<img src="${esc(avatarUrl)}" alt="Ảnh đại diện ${esc(name)}" loading="lazy" decoding="async">`
        : `<span>${esc(initials(name))}</span>`;
      const coverStyle = /^https:\/\//i.test(coverUrl) ? ` style="background-image:linear-gradient(180deg,#07162d11,#07162d88),url('${esc(coverUrl)}')"` : '';
      dialog.setAttribute('aria-label', `Hồ sơ ${name}`);
      dialog.innerHTML = `
        <header class="vt-profile-top"><button type="button" data-close aria-label="Quay lại">‹</button><b>HỒ SƠ THÀNH VIÊN</b><span></span></header>
        <div class="vt-profile-cover"${coverStyle}><span>${coverUrl ? '' : 'VÂN TRÌ'}</span><small>${coverUrl ? '' : 'PICKLEBALL CLUB'}</small></div>
        <div class="vt-profile-summary"><div class="vt-profile-avatar">${avatarMarkup}</div><div class="vt-profile-name"><h2>${esc(name)}</h2><span class="vt-online ${isOnline(member) || own ? 'is-online' : ''}"><i></i>${own || isOnline(member) ? 'Đang hoạt động' : 'Thành viên Vân Trì'}</span></div></div>
        ${own ? `<div class="vt-profile-actions"><button type="button" data-profile-avatar>📷 Đổi ảnh đại diện</button><button type="button" data-profile-cover>🖼️ Đổi ảnh bìa</button></div>
          <input type="file" accept="image/jpeg,image/png,image/webp" data-profile-avatar-file hidden>
          <input type="file" accept="image/jpeg,image/png,image/webp" data-profile-cover-file hidden>
          <section class="vt-profile-edit"><label for="vtProfileBio">Giới thiệu về bạn</label><textarea id="vtProfileBio" maxlength="320" data-profile-bio placeholder="Chia sẻ đôi điều về bạn, phong cách chơi hoặc sở thích…">${esc(bio)}</textarea><div class="vt-profile-edit-foot"><small>Tối đa 320 ký tự</small><button type="button" data-profile-save>LƯU THAY ĐỔI</button></div></section>`
          : `<div class="vt-profile-actions">${memberById(memberId) ? `<button type="button" class="primary" data-msg="${esc(memberId)}">💬 Nhắn tin</button>` : '<span class="vt-profile-readonly">Hồ sơ công khai</span>'}</div>`}
        <div class="vt-profile-facts">${slots.length ? `<div><small>KHUNG GIỜ ĐÃ ĐĂNG KÝ</small><b>${esc(slots.join(' · '))}</b></div>` : ''}<div><small>GIỚI THIỆU</small><b>${esc(bio || 'Chưa cập nhật giới thiệu.')}</b></div><div><small>THÀNH VIÊN</small><b>${own ? 'Hồ sơ của bạn' : 'Cộng đồng Vân Trì'}</b></div></div>
        <section class="vt-profile-posts"><div class="vt-section-heading"><h3>Bài viết</h3><small>${posts.length ? `${posts.length} bài mới nhất` : 'Bài công khai đã tải'}</small></div>${postMarkup}</section>`;
    };
    renderProfile(mapped);
    dialog.addEventListener('click', async event => {
      if (event.target.closest('[data-close]')) return closeProfile();
      if (event.target.closest('[data-msg]')) { const message = event.target.closest('[data-msg]').dataset.msg; closeProfile(); openConversation(message); return; }
      if (event.target.closest('[data-profile-avatar]')) { dialog.querySelector('[data-profile-avatar-file]')?.click(); return; }
      if (event.target.closest('[data-profile-cover]')) { dialog.querySelector('[data-profile-cover-file]')?.click(); return; }
      if (event.target.closest('[data-profile-save]')) {
        const button = event.target.closest('[data-profile-save]');
        const bioInput = dialog.querySelector('[data-profile-bio]');
        if (!own || !bioInput || button.disabled) return;
        button.disabled = true; button.textContent = 'ĐANG LƯU…';
        try {
          const updated = await window.PZCommunityUpdateCurrentProfile?.({ bio:bioInput.value.slice(0,320) });
          if (!updated) throw new Error('API cập nhật hồ sơ chưa sẵn sàng.');
          Object.assign(mapped, { bio:updated.bio || '', avatar_url:updated.avatar_url || '', cover_url:updated.cover_url || '', display_name:updated.display_name || mapped.display_name, profile_id:updated.id || profileId });
          renderProfile({ profile:updated, items:[] });
          if (typeof toast === 'function') toast('Đã lưu phần giới thiệu.', 'success');
        } catch (error) { if (typeof toast === 'function') toast(error?.message || 'Chưa lưu được hồ sơ.', 'error'); button.disabled = false; button.textContent = 'LƯU THAY ĐỔI'; }
        return;
      }
      const person = event.target.closest('[data-user]');
      if (person && String(person.dataset.user) !== memberId) openProfile(person.dataset.user);
    });
    dialog.addEventListener('change', async event => {
      const input = event.target;
      const file = input.files?.[0];
      if (!file || !own || !['image/jpeg','image/png','image/webp'].includes(file.type)) { if (file) toast('Chọn ảnh JPG, PNG hoặc WebP.', 'error'); if (input.type === 'file') input.value=''; return; }
      if (file.size > 8 * 1024 * 1024) { toast('Ảnh hồ sơ tối đa 8 MB.', 'error'); input.value=''; return; }
      input.disabled = true;
      try {
        const upload = await window.PZCommunityUploadProfileAsset?.(file);
        if (!upload?.path) throw new Error('Storage chưa trả đường dẫn ảnh.');
        const field = input.matches('[data-profile-cover-file]') ? 'cover_path' : 'avatar_path';
        const updated = await window.PZCommunityUpdateCurrentProfile?.({ [field]:upload.path });
        if (!updated) throw new Error('API cập nhật hồ sơ chưa sẵn sàng.');
        Object.assign(mapped, { bio:updated.bio || '', avatar_url:updated.avatar_url || '', cover_url:updated.cover_url || '', display_name:updated.display_name || mapped.display_name, profile_id:updated.id || profileId });
        renderProfile({ profile:updated, items:[] });
        toast(field === 'cover_path' ? 'Đã cập nhật ảnh bìa.' : 'Đã cập nhật ảnh đại diện.', 'success');
      } catch (error) { toast(error?.message || 'Chưa cập nhật được ảnh hồ sơ.', 'error'); }
      finally { input.disabled = false; input.value=''; }
    });
    $('pzl')?.append(dialog);
    dialog.querySelector('[data-close]')?.focus();
    if (profileId && typeof window.PZCommunityFetchProfileById === 'function') {
      window.PZCommunityFetchProfileById(profileId).then(data => {
        if (dialog.isConnected) { renderProfile(data); const live = communityProfile(memberId); if (live) Object.assign(live, { profile_id:profileId, display_name:data.profile?.display_name, bio:data.profile?.bio, avatar_url:data.profile?.avatar_url, cover_url:data.profile?.cover_url }); }
      }).catch(error => console.warn('[Vân Trì profile]', error));
    } else if (isUuid(memberId) && typeof window.PZCommunityFetchProfileByMemberId === 'function') {
      window.PZCommunityFetchProfileByMemberId(memberId).then(data => {
        if (!dialog.isConnected || !data.profile) return;
        const live = communityProfile(memberId) || {};
        Object.assign(live, { profile_id:data.profile.id, display_name:data.profile.display_name, bio:data.profile.bio, avatar_url:data.profile.avatar_url, cover_url:data.profile.cover_url });
        renderProfile(data);
      }).catch(error => console.warn('[Vân Trì member profile]', error));
    }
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
    const memberId = found?.id || person.member_id || person.id;
    openProfile(memberId, found || { id:memberId, profile_id:person.id, name:person.display_name || person.name, avatar_url:person.avatar_url });
  };

  function notificationTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(date);
  }
  function updateNotificationBadge() {
    const bell = document.querySelector('#vtHome [data-vt="bell"]');
    if (!bell) return;
    bell.innerHTML = `♧${notificationUnreadCount ? `<span class="vt-notif-badge">${notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}</span>` : ''}`;
    bell.setAttribute('aria-label', notificationUnreadCount ? `${notificationUnreadCount} thông báo chưa đọc` : 'Thông báo');
  }
  async function refreshNotificationCount(force = false) {
    const openDialog = document.getElementById('vtProfile');
    const dialogIsOpen = !!openDialog?.classList.contains('vt-notifications-screen');
    const refreshEvery = dialogIsOpen ? 25000 : 60000;
    if (notificationFetchBusy || (!force && Date.now() - notificationLastFetchAt < refreshEvery)) return;
    if (!getMe()) return;
    notificationFetchBusy = true;
    try {
      const result = await window.PZCommunityListNotifications?.(1);
      if (result) {
        notificationUnreadCount = Number(result.unread_count || 0);
        notificationLastFetchAt = Date.now();
        updateNotificationBadge();
        // Keep an open notification centre fresh without a realtime policy that
        // would expose recipient-only notification rows to anon clients.
        if (dialogIsOpen && openDialog.isConnected) await loadNotificationRows(openDialog);
      }
    } catch (error) { console.warn('[Vân Trì notifications]', error); }
    finally { notificationFetchBusy = false; }
  }
  async function openNotifications() {
    $('vtProfile')?.remove();
    const dialog = document.createElement('section');
    dialog.id = 'vtProfile'; dialog.className = 'vt-notifications-screen';
    dialog.setAttribute('role','dialog'); dialog.setAttribute('aria-modal','true');
    dialog.innerHTML = `<header class="vt-profile-top"><button type="button" data-close aria-label="Quay lại">‹</button><b>THÔNG BÁO</b><button type="button" data-notif-all class="vt-notif-mark-all">Đọc tất cả</button></header><div class="vt-notif-toolbar"><span>Hoạt động trong cộng đồng Vân Trì</span><button type="button" data-notif-push>🔔 Bật thông báo đẩy</button></div><div class="vt-notif-list"><div class="vt-empty"><b>Đang tải thông báo…</b></div></div>`;
    dialog.addEventListener('click', async event => {
      if (event.target.closest('[data-close]')) return closeProfile();
      if (event.target.closest('[data-notif-push]')) { try { await window.pzEnablePush?.(); } catch (error) { toast(error?.message || 'Chưa bật được thông báo đẩy.', 'error'); } return; }
      if (event.target.closest('[data-notif-all]')) {
        const button = event.target.closest('[data-notif-all]'); button.disabled = true;
        try { const result = await window.PZCommunityMarkNotificationRead?.('', true); notificationUnreadCount = Number(result?.unread_count || 0); await loadNotificationRows(dialog); updateNotificationBadge(); }
        catch (error) { toast(error?.message || 'Chưa cập nhật được thông báo.', 'error'); }
        finally { button.disabled = false; }
        return;
      }
      const row = event.target.closest('[data-notif-id]');
      if (row) {
        const id = row.dataset.notifId;
        try { const result = await window.PZCommunityMarkNotificationRead?.(id, false); notificationUnreadCount = Number(result?.unread_count || 0); row.classList.remove('unread'); updateNotificationBadge(); }
        catch (error) { toast(error?.message || 'Chưa đánh dấu đã đọc.', 'error'); }
        if (row.dataset.postId) { closeProfile(); window.PZOpenCommunity?.(); }
      }
    });
    $('pzl')?.append(dialog);
    dialog.querySelector('[data-close]')?.focus();
    await loadNotificationRows(dialog);
  }
  async function loadNotificationRows(dialog) {
    const list = dialog.querySelector('.vt-notif-list');
    if (!list) return;
    list.innerHTML = '<div class="vt-empty"><b>Đang tải thông báo…</b></div>';
    try {
      const result = await window.PZCommunityListNotifications?.(40);
      if (!result) throw new Error('API thông báo chưa được tải.');
      notificationUnreadCount = Number(result.unread_count || 0); notificationLastFetchAt = Date.now(); updateNotificationBadge();
      const rows = asArray(result.items);
      list.innerHTML = rows.length ? rows.map(item => {
        const actor = item.actor || {}; const name = actor.display_name || 'Thành viên';
        const face = actor.avatar_url ? `<img src="${esc(actor.avatar_url)}" alt="" loading="lazy">` : `<span>${esc(initials(name))}</span>`;
        return `<button type="button" class="vt-notif-row ${item.read_at ? '' : 'unread'}" data-notif-id="${esc(item.id)}" data-post-id="${esc(item.post_id || '')}"><span class="vt-notif-avatar">${face}</span><span class="vt-notif-copy"><b>${esc(name)}</b><span>${esc(item.message || 'Có hoạt động mới trong cộng đồng.')}</span><small>${esc(notificationTime(item.created_at))}</small></span><i></i></button>`;
      }).join('') : '<div class="vt-empty"><span>♧</span><b>Chưa có thông báo</b><small>Khi có người bình luận hoặc tương tác với bài viết của bạn, thông báo sẽ xuất hiện ở đây.</small></div>';
    } catch (error) {
      list.innerHTML = `<div class="vt-empty"><b>Chưa tải được thông báo</b><small>${esc(error?.message || 'Kiểm tra migration 75 và Edge Function pz-community.')}</small></div>`;
    }
  }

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
        <div class="vt-top-actions"><button type="button" data-vt="members" aria-label="Tìm thành viên" title="Tìm thành viên">⌕</button><button type="button" data-vt="chat" aria-label="Phòng Chat Vân Trì" title="Phòng Chat Vân Trì">✉</button><button type="button" data-vt="bell" aria-label="Thông báo" title="Thông báo">♧</button>${avatar(me || {}, 'vt-header-avatar')}</div>
      </div>
      <div class="vt-home-content">
        <section class="vt-checkin-banner">
          <div class="vt-checkin-symbol">✓</div><div class="vt-checkin-copy"><b>ĐIỂM DANH XÉ VÉ</b><span>${esc(checkin)}</span><small>${esc(slots)}</small></div>
          <button type="button" data-vt="pzlCheckinEdit" ${!$('pzlCheckinEdit') || $('pzlCheckinEdit').disabled ? 'disabled' : ''}>${esc($('pzlCheckinEdit')?.textContent || 'Điểm danh')}</button>
        </section>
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
              <button type="button" class="vt-outline-wide" data-vt="members">Xem thêm ›</button>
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
    updateNotificationBadge();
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
      else if (key === 'bell') openNotifications()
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
      const upload = await window.PZCommunityUploadCourtImage?.(file);
      if (!upload?.url || !upload?.path) throw new Error('Storage/API ảnh sân chưa sẵn sàng. Hãy deploy pz-community phiên bản mới và SQL75 trước.');
      const app = appState();
      if (!app?.settings) throw new Error('Trạng thái sân chưa sẵn sàng.');
      (app.settings.courtImagePaths ||= {})[name] = upload.url;
      if (app.settings.courtImages) delete app.settings.courtImages[name];
      if (typeof saveState === 'function') await saveState();
      (typeof toast === 'function' ? toast('Đã tải ảnh sân lên Storage và đồng bộ đường dẫn.', 'success') : null);
      lastMarkup=''; render();
    } catch (error) { console.warn('[Vân Trì court image]',error); (typeof toast === 'function' ? toast(error?.message || 'Chưa lưu được ảnh sân.', 'error') : null); }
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

  let mountedShell = null;
  let shellObserver = null;
  let homeTickerStarted = false;
  let runtimeEventsBound = false;

  function warmHomeData(force = false) {
    const me = getMe();
    if (!me || (!force && Date.now() - homeWarmAt <= 60000)) return;
    homeWarmAt = Date.now();
    window.PZCommunityWarmHome?.().then(() => { lastMarkup = ''; render(); }).catch(() => {});
    void refreshNotificationCount(true);
  }

  function start() {
    const shell = $('pzl');
    const pane = $('pzlPane-list');
    // The lobby shell is created only after authentication. Do not give up when
    // DOMContentLoaded fires before the user opens the lounge.
    if (!shell || !pane) return false;

    createNavigation();
    if (mountedShell !== shell) {
      mountedShell = shell;
      lastMarkup = '';
      warmHomeData(true);
    }
    render();
    return true;
  }

  function onLobbyReady() {
    start();
    lastMarkup = '';
    createNavigation();
    render();
    warmHomeData(false);
  }

  function bindRuntimeEvents() {
    if (runtimeEventsBound) return;
    runtimeEventsBound = true;
    window.addEventListener('pz-lobby-ready', onLobbyReady);
    window.addEventListener('pz-community-profiles-updated', () => { lastMarkup = ''; render(); });
    window.addEventListener('resize', () => {
      if (window.matchMedia('(min-width:768px)').matches) document.querySelector('#pzl main')?.style.removeProperty('padding-bottom');
    }, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { start(); lastMarkup = ''; render(); }
    });
  }

  function startTicker() {
    if (homeTickerStarted) return;
    homeTickerStarted = true;
    window.setInterval(() => {
      if (document.hidden || !$('pzl') || $('pzl').hidden) return;
      const listPane = $('pzlPane-list');
      if (!listPane || listPane.hidden) return;
      // Re-render only when the serialized UI state changes; clocks update in place.
      render();
      void refreshNotificationCount(false);
    }, 2200);
  }

  function bootWhenLobbyExists() {
    bindRuntimeEvents();
    startTicker();
    if (start()) return;
    if (shellObserver || !('MutationObserver' in window)) return;
    shellObserver = new MutationObserver(() => {
      if (!start()) return;
      shellObserver?.disconnect();
      shellObserver = null;
    });
    shellObserver.observe(document.documentElement || document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootWhenLobbyExists, { once: true });
  else bootWhenLobbyExists();
})();
