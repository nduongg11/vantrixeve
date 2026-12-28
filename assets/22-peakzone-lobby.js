/* PeakZone: phòng điểm danh + hàng chờ tự động + cờ / chat / mic / video.
   Giữ slot nằm ở máy chủ (database/peakzone_lobby.sql). Ghép trận do máy chủ sân (đang mở trang) thực hiện. */
(function () {
  'use strict';
  // A second copy of this bundle must not create another chat launcher or polling loop.
  if (window.__PZ_LOBBY_RUNTIME_ACTIVE__) return;
  window.__PZ_LOBBY_RUNTIME_ACTIVE__ = true;
  const STORE = 'pz_lobby_v1';
  const BASE_ICE_SERVERS = [
    { urls: 'stun:stun.cloudflare.com:3478' },
    { urls: 'stun:stun.l.google.com:19302' }
  ];
  let callIceServers = BASE_ICE_SERVERS;
  let callIceExpiresAt = 0, turnWarningShown = false;
  const RTC_SIGNAL_TTL_MS = 60_000;
  const rtcSeen = new Map();
  const dg = v => String(v || '').replace(/\D/g, '');
  const truthy = v => v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true' || v === 't';
  const isOwnerEntry = entry => truthy(entry?.is_owner) || ['owner','admin','court_owner'].includes(String(entry?.role || entry?.member_role || '').trim().toLowerCase());
  const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const G = window.PZGames;
  const cache = {};                 // MÃ PHÒNG -> danh sách điểm danh
  const ownerCacheLoaded = new Set(); // các phòng đã tải danh sách bằng token chủ sân
  let ownerHubOpen = false;
  let me = null;                    // { court, room, phone, sessionId, token, id, ready }
  let channel = null, dmChannel = null, tab = 'list', joining = false, blockedSession = '';
  let pendingLobbyLeaveToken = '', pendingLobbyLeave = Promise.resolve({ status: 'ok' });
  let memberView = 'all', ownerView = 'all';
  let cursor = null, pulling = false, pullAgain = false, noServer = false;
  let pendingRealtimeEventFloor = null, pendingRealtimeNeedsOverlap = false;
  let lastLobbyRefreshAt = 0, chatSyncTimer = null;
  let chatSending = false, voiceRecorder = null, voiceChunks = [], voiceStream = null;
  let voiceAudioContext = null, voiceProcessor = null, voiceSource = null, voicePcmBuffers = [], voiceFallbackRecording = false;
  let voiceDraftBlob = null, voiceDraftParts = [], voiceDraftUrl = '', voiceMime = 'audio/webm';
  let voiceTimer = null, voiceStartedAt = 0;
  const voiceAssemblies = new Map(), voiceObjectUrls = new Set();
  const videoAssemblies = new Map(), videoObjectUrls = new Set();
  let muted = new Set();            // id người đang bị KHÓA MÕM trong phòng của tôi
  let ownerMute = { code: '', muted: new Set(), log: [] }, showLog = false;
  const RULES = `<div class="pzl-rules" style="border:1px solid #d9a441;background:#fff4d5;color:#704214;border-radius:16px;padding:14px 16px;margin:12px 0;font-size:14px;line-height:1.55;text-align:left"><b style="color:#a7651d">📢 QUY ĐỊNH PHÒNG ĐIỂM DANH</b><div>Yêu cầu tất cả anh chị em không tổ chức cá cược dưới mọi hình thức trong khuôn viên và các hoạt động của sân.</div></div>`;


  function roomTimeSlots(room) {
    const configured = Array.isArray(room?.timeSlots) ? room.timeSlots.filter(x => typeof x === 'string' && /^\d{2}:\d{2}\s*[-–]\s*\d{2}:\d{2}$/.test(x)).map(x => x.replace(/[–—]/g, '-').replace(/\s*-\s*/, ' - ').trim()) : [];
    if (configured.length) return [...new Set(configured)];
    const raw = String(room?.timeRange || '').trim();
    const m = raw.match(/(\d{1,2}):(\d{2})\s*[-–]\s*(\d{1,2}):(\d{2})/);
    if (!m) return raw ? [raw] : ['Chưa cấu hình khung giờ'];
    const start = Number(m[1]) * 60 + Number(m[2]);
    let end = Number(m[3]) * 60 + Number(m[4]);
    if (end <= start) end += 24 * 60;
    const step = Math.max(30, Math.min(240, Number(room?.slotMinutes) || 120));
    const out = [];
    for (let t = start; t < end; t += step) {
      const e = Math.min(end, t + step);
      const fmt = n => `${String(Math.floor((n % 1440) / 60)).padStart(2,'0')}:${String(n % 60).padStart(2,'0')}`;
      out.push(`${fmt(t)} - ${fmt(e)}`);
    }
    return out.length ? out : [raw];
  }
  function vnDayKey(date = new Date()) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit'
      }).formatToParts(date);
      const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
      return `${values.year}-${values.month}-${values.day}`;
    } catch (_) {
      const d = new Date(date.getTime() + 7 * 60 * 60 * 1000);
      return `${d.getUTCFullYear()}-${String(d.getUTCMonth()+1).padStart(2,'0')}-${String(d.getUTCDate()).padStart(2,'0')}`;
    }
  }
  function chooseAttendanceMode(room) {
    return new Promise(resolve => {
      let modal = $('pzlAttendanceModeModal');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'pzlAttendanceModeModal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10065;background:#020617eF;display:flex;align-items:center;justify-content:center;padding:calc(16px + env(safe-area-inset-top,0px)) 16px calc(16px + env(safe-area-inset-bottom,0px))';
        document.body.appendChild(modal);
      }
      const late = !!pzSocialMode();
      modal.innerHTML = `<div style="width:min(100%,440px);max-height:85dvh;overflow:auto;background:#142238;border:1px solid #475569;border-radius:18px;padding:20px;color:#fff;box-shadow:0 20px 60px #0008"><h3 style="font-weight:900;font-size:20px;margin:0 0 8px">Hôm nay bạn có thi đấu không?</h3><p style="color:#cbd5e1;font-size:14px;margin:0 0 16px">Chọn đúng trạng thái hôm nay. Bạn vẫn có thể vào sảnh giao lưu, chat và xem các hoạt động dù không thi đấu.</p><button type="button" data-attendance-mode="playing" style="display:block;width:100%;padding:14px;margin:8px 0;border-radius:12px;background:#0e7490;color:#fff;font-weight:900" ${late ? 'disabled aria-disabled="true"' : ''}>🎾 CÓ ĐÁNH HÔM NAY · ĐIỂM DANH</button><button type="button" data-attendance-mode="social" style="display:block;width:100%;padding:14px;margin:8px 0;border-radius:12px;background:#334155;color:#fff;font-weight:900">🍵 KHÔNG ĐÁNH · VÀO SẢNH XEM/GIAO LƯU</button><small style="display:block;color:#94a3b8;margin-top:12px;line-height:1.5">Chọn “Không đánh” sẽ không tính lượt điểm danh và không phát sinh tiền vé. Điểm danh tự làm mới lúc 00:00 theo giờ Việt Nam.</small></div>`;
      modal.onclick = ev => {
        if (ev.target === modal) { modal.remove(); resolve(null); return; }
        const button = ev.target.closest('[data-attendance-mode]');
        if (!button || button.disabled) return;
        const mode = button.dataset.attendanceMode;
        modal.remove();
        resolve(mode === 'playing' || mode === 'social' ? { mode } : null);
      };
    });
  }

  function renderMemberRows(list, room, view) {
    const memberName = e => window.PZDuprPlayerNameHtml ? window.PZDuprPlayerNameHtml(e, 'both') : h(e.name);
    const kickButton = e => {
      const digits = dg(e.phone);
      const isSelf = String(e.id || '') === String(me?.id || '');
      const canKick = session?.role === 'admin' && !isSelf && !isOwnerEntry(e) && digits.length >= 9 && digits.length <= 15;
      if (!canKick) return '';
      const inMatch = String(e.queue_status || '') === 'in_match';
      return `<button type="button" data-lobby-kick="${h(e.id)}" ${inMatch ? 'disabled aria-disabled="true" title="Không thể mời ra khi đang thi đấu"' : ''} style="flex:0 0 auto;min-height:32px;padding:6px 10px;border-radius:9px;border:1px solid ${inMatch ? '#64748b' : '#fb7185'};background:${inMatch ? '#334155' : 'rgba(190,18,60,.22)'};color:${inMatch ? '#cbd5e1' : '#fecdd3'};font-size:11px;font-weight:900">${inMatch ? 'ĐANG ĐẤU' : 'MỜI RA'}</button>`;
    };
    const row = e => `<div class="row" style="display:flex;align-items:center;gap:8px"><span style="flex:1;min-width:0">${memberName(e)}${e.id === me?.id ? (me?.isOwnerLounge ? ' (chủ sân)' : ' (bạn)') : (isOwnerEntry(e) ? ' (chủ sân)' : '')}${muted.has(e.id) ? ' 🔇 Đã khóa' : ''}</span><span style="display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap">${room ? statusText(e, room) : ''}${kickButton(e)}</span></div>`;
    if (view === 'all') return list.map(row).join('') || '<p>Chưa có người điểm danh.</p>';
    const groups = new Map();
    list.forEach(e => (Array.isArray(e.time_slots) ? e.time_slots : []).forEach(slot => {
      if (!groups.has(slot)) groups.set(slot, []);
      groups.get(slot).push(e);
    }));
    const slots = roomTimeSlots(room);
    return slots.map(slot => {
      const people = groups.get(slot) || [];
      return `<section class="pzl-time-group"><h4>${h(slot)} <small>(${people.length} người)</small></h4>${people.map(row).join('') || '<p>Chưa có người đăng ký khung giờ này.</p>'}</section>`;
    }).join('') + [...groups.keys()].filter(k => !slots.includes(k)).map(slot => `<section class="pzl-time-group"><h4>${h(slot)} <small>(${groups.get(slot).length} người)</small></h4>${groups.get(slot).map(row).join('')}</section>`).join('');
  }
  function chooseTimeSlots(room, initial) {
    return new Promise(resolve => {
      const slots = roomTimeSlots(room);
      let modal = $('pzlTimeModal');
      if (!modal) {
        modal = document.createElement('div'); modal.id = 'pzlTimeModal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(2,6,23,.86);display:flex;align-items:center;justify-content:center;padding:calc(16px + env(safe-area-inset-top,0px)) 16px calc(16px + env(safe-area-inset-bottom,0px))';
        document.body.appendChild(modal);
      }
      const selected = new Set((Array.isArray(initial) ? initial : []).filter(x => slots.includes(x)));
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'pzlTimeTitle');
      modal.tabIndex = -1;
      modal.innerHTML = `<div style="width:min(100%,440px);max-height:85dvh;overflow:auto;background:linear-gradient(155deg,#142238 0%,#1d3552 100%);border:2px solid #38bdf8;border-radius:18px;padding:18px;color:#fff;box-shadow:0 22px 70px #02061799"><div style="display:flex;align-items:center;justify-content:space-between;gap:12px"><h3 id="pzlTimeTitle" style="font-weight:900;font-size:19px;margin:0">🕒 Chọn khung giờ điểm danh</h3><button type="button" data-time-cancel aria-label="Đóng cửa sổ chọn khung giờ" title="Đóng" style="flex:0 0 42px;width:42px;height:42px;min-height:42px;padding:0;border-radius:12px;background:#fee2e2;color:#9f1239;border:1px solid #fda4af;font-size:25px;line-height:1;font-weight:900">×</button></div><p style="color:#dbeafe;font-size:13px;margin:10px 0 12px">Bạn có thể tích một hoặc nhiều khung giờ trước khi xác nhận.</p><div id="pzlTimeChoices">${slots.map((s,i)=>`<label style="display:flex;gap:10px;align-items:center;padding:13px;border:1px solid #56718d;border-radius:12px;margin:8px 0;background:rgba(255,255,255,.06);min-height:48px"><input type="checkbox" data-time-index="${i}" ${selected.has(s)?'checked':''} style="width:20px;height:20px;accent-color:#22d3ee"><b style="font-size:15px">${h(s)}</b></label>`).join('')}</div><p id="pzlTimeError" style="color:#fecaca;font-size:12px;display:none">Vui lòng chọn ít nhất một khung giờ.</p><div style="display:flex;gap:9px;margin-top:16px"><button type="button" data-time-cancel style="flex:0 0 34%;min-height:48px;background:#334155;color:#fff;border:1px solid #64748b;border-radius:12px;font-weight:900">ĐÓNG</button><button type="button" data-time-confirm style="flex:1;min-height:48px;background:linear-gradient(100deg,#0e7490,#0891b2);border:1px solid #67e8f9;border-radius:12px;color:#fff;font-weight:900">XÁC NHẬN ĐIỂM DANH</button></div></div>`;
      const close = () => {
        if (modal?.isConnected) modal.remove();
        resolve(null);
      };
      modal.onclick = ev => {
        if (ev.target === modal || ev.target.closest('[data-time-cancel]')) { close(); return; }
        if (ev.target.closest('[data-time-confirm]')) {
          const picked = [...modal.querySelectorAll('input[data-time-index]:checked')].map(x => slots[Number(x.dataset.timeIndex)]);
          if (!picked.length) { modal.querySelector('#pzlTimeError').style.display = 'block'; return; }
          modal.remove(); resolve(picked);
        }
      };
      modal.onkeydown = ev => {
        if (ev.key === 'Escape') { ev.preventDefault(); close(); }
      };
      modal.focus();
    });
  }

  const rpc = async (fn, args) => {
    const { data, error } = await sbClient.rpc(fn, args);
    if (error) throw error;
    return data;
  };
  const rpcWithTimeout = async (fn, args, timeoutMs = 15000) => {
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('Máy chủ phản hồi quá lâu. Kiểm tra mạng rồi thử gửi lại.')), timeoutMs);
      });
      return await Promise.race([rpc(fn, args), timeout]);
    } finally { if (timer) clearTimeout(timer); }
  };
  let warned = false, problem = '';
  const reason = e => {
    const msg = String(e?.message || e?.details || e?.hint || e || 'lỗi mạng');
    if (/could not find the function|schema cache|function .* does not exist/i.test(msg))
      return 'Supabase chưa nhận diện đúng RPC sảnh chờ: ' + msg;
    if (/unauthorized|invalid.*token|session.*expired|phiên.*hết hạn/i.test(msg))
      return 'Phiên sảnh chờ không còn hợp lệ. Hãy đăng nhập lại đúng mã sân, mã phòng và số điện thoại.';
    if (/failed to fetch|network|timeout|aborted/i.test(msg))
      return 'Mất kết nối tới Supabase. Lượt điểm danh vẫn được giữ; hãy bấm Thử kết nối lại. (' + msg + ')';
    return 'Chưa kết nối được sảnh chờ: ' + msg;
  };
  function setLobbyConnectionNotice(message) {
    const box = $('pzlConnectionStatus');
    if (!box) return;
    if (!message) {
      box.hidden = true;
      box.textContent = '';
      return;
    }
    box.hidden = false;
    const label = box.querySelector('[data-connection-message]');
    if (label) label.textContent = String(message);
    else box.textContent = String(message);
  }
  function requestLobbyLeave(token) {
    const bearer = String(token || '');
    if (!bearer) return Promise.resolve({ status: 'ok', skipped: true });
    if (pendingLobbyLeaveToken === bearer) return pendingLobbyLeave;
    pendingLobbyLeaveToken = bearer;
    pendingLobbyLeave = rpcWithTimeout('pz_lobby_leave', { p_token: bearer }, 15000)
      .then(result => {
        if (result?.status && result.status !== 'ok') throw new Error('Máy chủ chưa xác nhận rời sảnh: ' + result.status);
        return result || { status: 'ok' };
      })
      .catch(error => {
        console.warn('[PeakZone lobby] explicit leave failed', error);
        fail(error);
        return { status: 'error', message: String(error?.message || error) };
      });
    return pendingLobbyLeave;
  }
  window.PZLobbyWaitForLeave = function () { return pendingLobbyLeave; };
  const fail = e => {
    problem = reason(e);
    console.warn('[PeakZone lobby]', e);
    setLobbyConnectionNotice(problem);
    if (!warned) { warned = true; toast(problem, 'error'); }
  };
  async function fetchList(court, code, auth) {
    // SQL lobby migration requires either a member token or a verified owner token.
    const args = { p_court: court, p_room: code };
    if (auth?.kind === 'member' && auth.token) args.p_token = auth.token;
    else if (auth?.kind === 'owner' && auth.token) args.p_owner = auth.token;
    else throw new Error('Thiếu token xác thực khi đọc danh sách sảnh.');
    const rows = await rpc('pz_lobby_list', args);
    if (rows?.status === 'unauthorized') throw new Error('Phiên đọc danh sách sảnh không hợp lệ hoặc đã hết hạn.');
    if (!Array.isArray(rows)) {
      const serverStatus = rows?.status ? String(rows.status) : 'định dạng phản hồi không hợp lệ';
      throw new Error('RPC pz_lobby_list trả về ' + serverStatus + '. Kiểm tra đúng migration SQL và chữ ký RPC.');
    }
    const key = String(code).toUpperCase();
    const last = cache[key] || [];
    const previousIds = new Set(last.map(row=>row.id));
    cache[key] = rows;
    if (rows.length !== last.length || rows.some(row => !previousIds.has(row.id))) {
      window.dispatchEvent(new Event('vt-roster-changed'));
    }
    if (auth?.kind === 'owner') ownerCacheLoaded.add(String(code).toUpperCase());
    const mine = cache[String(code).toUpperCase()].find(e => e.id === me?.id);
    if (mine) {
      me.socialOnly = !!mine.is_social_only;
      me.dailyResetRequired = !!mine.daily_reset_required;
      me.attendanceDate = mine.attendance_date || null;
      me.ticketStartedAt = mine.ticket_started_at || null;
      me.ready = !!mine.ready && !me.socialOnly && !me.dailyResetRequired;
      if (Array.isArray(mine.time_slots)) me.timeSlots = mine.time_slots;
      if (mine.queue_session_id) me.queueSessionId = mine.queue_session_id;
      me.queueStatus = mine.queue_status || me.queueStatus || (mine.ready ? 'active' : 'checked_in');
      keep();
    }
    problem = ''; warned = false;
    setLobbyConnectionNotice('');
    // Chỉ cập nhật vùng hàng chờ nhỏ trên trang khách. Không gọi
    // renderGuestHomeCard() ở mỗi lần poll vì hàm đó dựng lại toàn bộ trang,
    // làm nhấp nháy giao diện và mất vị trí cuộn.
    if (session?.role === 'guest' && String(session.roomCode || '').toUpperCase() === String(code).toUpperCase()) {
      try { window.PZRefreshGuestLobbyQueueOnly?.(); }
      catch (e) { console.warn('[PeakZone lobby] refresh guest queue fragment', e); }
    }
    return rows || [];
  }
  window.PZLobbyWaitingPlayers = function (roomCode) {
    const code = String(roomCode || '').toUpperCase();
    const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === code);
    const rid = room ? room.id : code; // chưa tải xong state vẫn hiện hàng chờ
    const busy = typeof busyPlayerIds === 'function' ? busyPlayerIds() : new Set();
    // pz_lobby_list deliberately hides other guests' phone numbers. The public
    // lobby UUID is therefore the cross-device identity; never require phone.
    // ready/queue_status quyết định người có được ghép trận hay không.
    // online chỉ là trạng thái kết nối; offline KHÔNG đồng nghĩa tạm dừng.
    return (cache[code] || []).filter(e => {
      if (!e || !e.id || truthy(e.is_social_only) || !truthy(e.ready) || e.queue_status === 'in_match') return false;
      const phone = dg(e.phone);
      return !(phone && room?.kicked?.[phone]);
    })
      .map(e => {
        const phone = dg(e.phone); // available only to this member or the owner
        const existing = (state.players || []).find(p => p.roomId === rid && !p.left &&
          (String(p.lobbyMemberId || '') === String(e.id) || (phone && dg(p.phone) === phone)));
        if (existing) {
          if (!existing.lobbyMemberId) existing.lobbyMemberId = String(e.id);
          const startedAt = Number(existing.ticketStartedAt);
          const persistedQueueStart = e.queue_started_at ? Date.parse(e.queue_started_at) : 0;
          const chargeStartAt = e.ticket_started_at ? Date.parse(e.ticket_started_at) : 0;
          return Object.assign({}, existing, {
            name: e.name || existing.name,
            lobbyMemberId: String(e.id),
            ticketStartedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : (Number.isFinite(persistedQueueStart) && persistedQueueStart > 0 ? persistedQueueStart : 0),
            ticketChargeStartedAt: Number.isFinite(chargeStartAt) && chargeStartAt > 0 ? chargeStartAt : 0,
            ticketStartVerified: Number.isFinite(chargeStartAt) && chargeStartAt > 0,
            ticketChargeProof: Number.isFinite(chargeStartAt) && chargeStartAt > 0 ? 'supabase_ticket_started_at' : '',
            lobbyOnline: e.online == null ? true : truthy(e.online),
            queueStatus: e.queue_status || 'active',
            queueSessionId: e.queue_session_id || existing.queueSessionId || ''
          });
        }
        return {
          id: 'p_lbm_' + rid + '_' + String(e.id), lobbyMemberId: String(e.id),
          roomId: rid, name: e.name || 'Khách', phone,
          approved: true, viaLobby: true, left: false, playedCount: 0,
          ticketStartedAt: Number(e.queue_started_at ? Date.parse(e.queue_started_at) : 0) || 0,
          ticketChargeStartedAt: Number(e.ticket_started_at ? Date.parse(e.ticket_started_at) : 0) || 0,
          ticketStartVerified: !!(e.ticket_started_at && Number.isFinite(Date.parse(e.ticket_started_at))),
          ticketChargeProof: e.ticket_started_at && Number.isFinite(Date.parse(e.ticket_started_at)) ? 'supabase_ticket_started_at' : '',
          lastFinishedAt: 0, lobbyOnline: e.online == null ? true : truthy(e.online),
          queueStatus: e.queue_status || 'active', queueSessionId: e.queue_session_id || ''
        };
      }).filter(p => !busy.has(p.id));
  };

  // Read-only display snapshot for the customer page. Some member-token
  // Queue participation is controlled by the explicit ready/pause action.
  // Connectivity is displayed separately and never changes matching eligibility.
  window.PZLobbyDisplayOnlineMembers = function (roomCode) {
    const code = String(roomCode || '').toUpperCase();
    if (!me || !code || code !== String(me.room).toUpperCase()) return [];
    return (cache[me.room] || []).filter(row => row?.id && [true,1,'true','t'].includes(row.online))
      .map(row => ({lobbyMemberId:row.id, name:row.name || 'Thành viên', online:true}));
  };
  window.PZLobbyDisplayWaitingPlayers = function (roomCode) {
    const code = String(roomCode || '').toUpperCase();
    const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === code);
    const rid = room ? room.id : code;
    const toTime = v => {
      if (Number.isFinite(Number(v)) && Number(v) > 0) return Number(v);
      const parsed = Date.parse(v || '');
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const busy = typeof busyPlayerIds === 'function' ? busyPlayerIds() : new Set();
    const seen = new Set();
    const rows = (cache[code] || []).filter(e => {
      if (!e || !e.id || truthy(e.is_social_only)) return false;
      // `ready` is canonical. `queue_status` only excludes a player already in a match;
      // online/queued presentation flags never make a paused member eligible.
      const ready = truthy(e.ready) && e.queue_status !== 'in_match';
      const phone = dg(e.phone);
      return ready && !(phone && room?.kicked?.[phone]);
    }).map(e => {
      const memberId = String(e.id);
      const phone = dg(e.phone); // other guests' phone numbers remain hidden
      const existing = (state.players || []).find(p => p.roomId === rid && !p.left &&
        (String(p.lobbyMemberId || '') === memberId || (phone && dg(p.phone) === phone)));
      const p = existing ? Object.assign({}, existing) : {
        id: 'p_lbm_' + rid + '_' + memberId,
        roomId: rid, approved: true, viaLobby: true, left: false,
        playedCount: 0, lastFinishedAt: 0
      };
      p.name = e.name || p.name || 'Khách';
      p.phone = phone || p.phone || '';
      p.lobbyMemberId = memberId;
      p.lobbyOnline = e.online == null ? true : truthy(e.online);
      p.queueStatus = e.queue_status || (ready ? 'active' : 'checked_in');
      p.queueSessionId = e.queue_session_id || p.queueSessionId || '';
      // Queue display may use join time for ordering, but ticket billing only uses the explicit server start marker.
      p.ticketStartedAt = toTime(p.ticketStartedAt) || toTime(e.queue_started_at) || toTime(e.ticketStartedAt);
      const explicitChargeStart = toTime(e.ticket_started_at);
      if (explicitChargeStart > 0) { p.ticketChargeStartedAt = explicitChargeStart; p.ticketStartVerified = true; p.ticketChargeProof = 'supabase_ticket_started_at'; }
      else { p.ticketChargeStartedAt = 0; p.ticketStartVerified = false; delete p.ticketChargeProof; }
      const key = 'lobby:' + memberId;
      if (seen.has(key) || busy.has(p.id) || p.left || p.approved === false) return null;
      seen.add(key);
      return p;
    }).filter(Boolean);
    // Keep the same fairness ordering fields used by getSmartQueue; ties keep
    // the Lobby list order returned by Supabase.
    return rows.sort((a, b) => (Number(a.playedCount) || 0) - (Number(b.playedCount) || 0)
      || (Number(a.lastFinishedAt) || 0) - (Number(b.lastFinishedAt) || 0)
      || (Number(a.ticketStartedAt) || 0) - (Number(b.ticketStartedAt) || 0));
  };

  // Cập nhật đúng khu vực hàng chờ trên trang người chơi; giữ nguyên các
  // form, bộ lọc, vị trí cuộn và các ô người dùng đang thao tác.
  function refreshGuestLobbyQueueOnly() {
    const box = document.querySelector('#guestHomeCard #gGuestLobbyQueue');
    if (!box || session?.role !== 'guest') return;
    const s = window.session || {};
    const room = (state.rooms || []).find(r => r.id === s.roomId ||
      String(r.code || '').toUpperCase() === String(s.roomCode || '').toUpperCase());
    if (!room?.id) return;

    const busy = new Set();
    (state.matches || []).forEach(m => [...(m.teamA || []), ...(m.teamB || [])].forEach(id => busy.add(id)));
    const candidates = [];
    const seen = new Set();
    const add = p => {
      if (!p || p.left || String(p.roomId) !== String(room.id) || busy.has(p.id)) return;
      const identity = p.lobbyMemberId ? 'lobby:' + String(p.lobbyMemberId)
        : (dg(p.phone) || String(p.id));
      if (seen.has(identity)) return;
      seen.add(identity); candidates.push(p);
    };
    try {
      if (typeof getSmartQueue === 'function') getSmartQueue(room).forEach(add);
      (window.PZLobbyDisplayWaitingPlayers?.(room.code) || []).forEach(add);
    } catch (e) { console.warn('[PeakZone lobby] queue fragment data', e); }

    candidates.sort((a, b) => (Number(a.playedCount) || 0) - (Number(b.playedCount) || 0)
      || (Number(a.lastFinishedAt) || 0) - (Number(b.lastFinishedAt) || 0)
      || (Number(a.ticketStartedAt) || 0) - (Number(b.ticketStartedAt) || 0));
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({
      '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
    }[c]));
    const ownPhone = dg(s.phone);
    box.innerHTML = `<div class="text-[11px] uppercase font-semibold text-amber-400">Đang chờ ra sân (${candidates.length})</div>` +
      (candidates.length
        ? `<div class="flex flex-wrap gap-1.5">${candidates.map(p => `<span class="px-2.5 py-1 rounded-full text-xs bg-amber-500/10 border border-amber-500/30 text-amber-200 ${ownPhone && dg(p.phone) === ownPhone ? 'font-bold ring-1 ring-amber-400' : ''}">${esc(p.name || 'Khách')}${p.lobbyOnline === false ? ' · Offline, vẫn giữ lượt chờ' : ''}</span>`).join('')}</div>`
        : '<div class="text-xs text-slate-500">Không có ai đang chờ.</div>');
  }
  window.PZRefreshGuestLobbyQueueOnly = refreshGuestLobbyQueueOnly;

  const entryOf = p => {
    const r = getRoom(p.roomId);
    if (!r) return null;
    const rows = cache[String(r.code).toUpperCase()] || [];
    if (p.lobbyMemberId) return rows.find(e => String(e.id) === String(p.lobbyMemberId)) || null;
    const phone = dg(p.phone);
    return phone ? rows.find(e => dg(e.phone) === phone) || null : null;
  };

  /* ---------- Hàng chờ: chỉ người đã bấm BẮT ĐẦU XÉ VÉ ---------- */
  const eligible = p => { const e = entryOf(p); return e ? truthy(e.ready) : !!(p.manualReady && !p.viaLobby); };
  const baseQueue = getSmartQueue;
  getSmartQueue = function (r) {
    if (!r) return [];
    // Merge the live Lobby queue into the matching pool. In server-dispatch
    // mode ownerTick intentionally does not write Lobby members into
    // state.players, so relying on baseQueue alone makes the visible queue 0
    // even while the owner Lobby says a guest is waiting.
    const lobbyQueue = typeof window.PZLobbyWaitingPlayers === 'function'
      ? window.PZLobbyWaitingPlayers(r.code)
      : [];
    const merged = [...baseQueue(r)];
    const known = new Set(merged.map(p => p.lobbyMemberId
      ? 'lobby:' + String(p.lobbyMemberId)
      : (dg(p.phone) || String(p.id))));
    for (const p of lobbyQueue) {
      if (!p || p.left || p.roomId !== r.id) continue;
      const k = p.lobbyMemberId
        ? 'lobby:' + String(p.lobbyMemberId)
        : (dg(p.phone) || String(p.id));
      if (!known.has(k)) { merged.push(p); known.add(k); }
    }
    const seen = new Set();
    return merged.filter(p => {
      const k = p.lobbyMemberId ? 'lobby:' + p.lobbyMemberId : (dg(p.phone) || p.id);
      if (p.left || p.approved === false || !eligible(p) || seen.has(k) || busyPlayerIds().has(p.id)) return false;
      seen.add(k); return true;
    }).sort((a, b) => (a.playedCount || 0) - (b.playedCount || 0)
      || (a.lastFinishedAt || 0) - (b.lastFinishedAt || 0)
      || (a.ticketStartedAt || 0) - (b.ticketStartedAt || 0));
  };

  /* ---------- Đồng bộ hàng chờ; sau SQL30, Supabase điều phối độc lập ---------- */
  const ownerReadySnapshot = new Map();
  function syncRoom(room, list) {
    let changed = false;
    const busy = busyPlayerIds();
    for (const e of list) {
      const memberId = String(e.id || '');
      if (!memberId) continue;
      const phone = dg(e.phone); // blank for other guests by design
      if (!e.ready || (phone && room.kicked && room.kicked[phone])) continue;
      let p = state.players.find(x => x.roomId === room.id && String(x.lobbyMemberId || '') === memberId);
      if (!p && phone) p = state.players.find(x => x.roomId === room.id && dg(x.phone) === phone);
      if (!p) {
        const old = phone ? (state.players.find(x => dg(x.phone) === phone) || {}) : {};
        const persistedQueueStart = e.queue_started_at ? Date.parse(e.queue_started_at) : 0;
        const explicitChargeStart = e.ticket_started_at ? Date.parse(e.ticket_started_at) : 0;
        p = { id: 'p_lbm_' + room.id + '_' + memberId, lobbyMemberId: memberId, roomId: room.id, name: e.name || 'Khách', phone, level: old.level || 'Trung Bình', group: old.group || '', gender: old.gender || 'U', ticketStartedAt: Number(old.ticketStartedAt) || (Number.isFinite(persistedQueueStart) && persistedQueueStart > 0 ? persistedQueueStart : 0),
          ticketChargeStartedAt: Number.isFinite(explicitChargeStart) && explicitChargeStart > 0 ? explicitChargeStart : 0, ticketStartVerified: Number.isFinite(explicitChargeStart) && explicitChargeStart > 0, ticketChargeProof: Number.isFinite(explicitChargeStart) && explicitChargeStart > 0 ? 'supabase_ticket_started_at' : '',
          won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true, ticketPaid: false, ticketPaidAmt: 0, lostPaid: 0, waterPaidAmt: 0, redeemHistory: [], lastFinishedAt: 0, viaLobby: true };
        if (old.dupr !== undefined) p.dupr = old.dupr;
        state.players.push(p); changed = true;
      } else {
        if (String(p.lobbyMemberId || '') !== memberId) { p.lobbyMemberId = memberId; changed = true; }
        if (!p.viaLobby || p.left) { p.viaLobby = true; p.left = false; delete p.manualReady; changed = true; }
        if (e.name && p.name !== e.name) { p.name = e.name; changed = true; }
        // Only server-provided timestamps are authoritative. Never invent a start time during sync.
        const persistedQueueStart = e.queue_started_at ? Date.parse(e.queue_started_at) : 0;
        if (Number.isFinite(persistedQueueStart) && persistedQueueStart > 0 && Number(p.ticketStartedAt) !== persistedQueueStart) {
          p.ticketStartedAt = persistedQueueStart; changed = true;
        }
        const explicitChargeStart = e.ticket_started_at ? Date.parse(e.ticket_started_at) : 0;
        if (Number.isFinite(explicitChargeStart) && explicitChargeStart > 0 && Number(p.ticketChargeStartedAt) !== explicitChargeStart) {
          p.ticketChargeStartedAt = explicitChargeStart; p.ticketStartVerified = true; p.ticketChargeProof = 'supabase_ticket_started_at'; changed = true;
        } else if (p.ticketStartVerified !== false || (Number(p.ticketChargeStartedAt) || 0) !== 0 || p.ticketChargeProof) {
          p.ticketChargeStartedAt = 0; p.ticketStartVerified = false; delete p.ticketChargeProof; changed = true;
        }
      }
    }
    const here = new Set(list.map(e => String(e.id || '')).filter(Boolean));
    state.players.forEach(p => {
      if (p.roomId === room.id && p.viaLobby && !p.left && p.lobbyMemberId && !here.has(String(p.lobbyMemberId)) && !busy.has(p.id)) { p.left = true; changed = true; }
    });
    return changed;
  }
  function autoMatch(room) {
    for (let i = 0; i < 8 && room.autoDispatch; i++) {
      const court = freeCourtFor(room);
      if (!court || getSmartQueue(room).length < (isSinglesType(courtMatchType(room, court)) ? 2 : 4)) return;
      const n = state.matches.length;
      autoPairMatch(room.id, true);
      if (state.matches.length === n) return;
    }
  }
  async function ownerTick() {
    if (session?.role !== 'admin' || !remoteReady) return;
    const court = courtKey();
    const ownerToken = window.PZOwner?.token();
    if (!ownerToken) return; // Không đọc danh sách sảnh nếu chưa có phiên chủ sân hợp lệ.
    for (const code of (state.rooms || []).map(r => String(r.code))) {
      const list = await fetchList(court, code, { kind: 'owner', token: ownerToken });
      const room = state.rooms.find(r => String(r.code) === code);   // state có thể vừa được thay
      if (!room || session?.role !== 'admin') continue;
      const readyNow = list.filter(e => truthy(e.ready));
      const snapshotKey = String(room.code).toUpperCase();
      const prior = ownerReadySnapshot.get(snapshotKey) || new Set();
      const current = new Set(readyNow.map(e => e.id));
      const arrivals = readyNow.filter(e => !prior.has(e.id));
      if (ownerReadySnapshot.has(snapshotKey) && arrivals.length) {
        arrivals.forEach(e => toast(`🔔 ${e.name} đã bắt đầu Xé Vé và đang chờ ghép trận tại phòng ${room.code}.`, 'success'));
        playBeep();
      }
      ownerReadySnapshot.set(snapshotKey, current);
      // Once SQL30 enables the server dispatcher, the Edge Function owns queue
      // synchronization and matching. Keep the owner browser read-only here to
      // prevent duplicate dispatches while it remains open.
      if (state.settings?.serverAutoDispatch === true) continue;
      let changed = syncRoom(room, list);
      if (room.lobbyAuto === undefined) { room.lobbyAuto = true; room.autoDispatch = true; changed = true; }
      if (changed) { saveState(); renderAll(); }
      autoMatch(room);
    }
    const shown = getRoom(selectedRoomId);
    if (shown) await loadMutes(String(shown.code).toUpperCase()).catch(e => console.warn('[PeakZone mute]', e));
    renderOwner();
    if (ownerHubOpen) renderOwnerLobbyDashboard();
  }
  function renderOwner() {
    const anchor = $('rdPlayersList'); if (!anchor) return;
    let box = $('pzlOwner');
    if (!box) { box = document.createElement('div'); box.id = 'pzlOwner'; box.className = 'pz-card p-4 mb-3 text-xs'; anchor.parentElement.before(box); }
    const r = getRoom(selectedRoomId);
    box.style.display = r && session?.role === 'admin' ? '' : 'none';
    if (!r || session?.role !== 'admin') return;
    const list = cache[String(r.code).toUpperCase()] || [];
    const attendanceList = list.filter(e => !isOwnerEntry(e) && !e.is_social_only);
    const loungeGuests = list.filter(e => !isOwnerEntry(e));
    const socialGuests = loungeGuests.filter(e => e.is_social_only);
    const phones = new Set(attendanceList.map(e => dg(e.phone)).filter(Boolean));
    const loungePhones = new Set(loungeGuests.map(e => dg(e.phone)).filter(Boolean));
    const todayKey = vnDayKey();
    const walkIns = state.players.filter(p => p.roomId === r.id && !p.left && p.approved !== false && !p.viaLobby
      && String(p.attendanceDate || '') === todayKey
      && !phones.has(dg(p.phone)) && !loungePhones.has(dg(p.phone)));
    const om = ownerMute.code === String(r.code).toUpperCase() ? ownerMute : { muted: new Set(), log: [] };
    const displayQueue = typeof window.PZLobbyDisplayWaitingPlayers === 'function'
      ? window.PZLobbyDisplayWaitingPlayers(r.code)
      : getSmartQueue(r);
    const queueMarkup = `<section class="pzl-queue-section"><div class="pzl-queue-title"><b>⏳ Danh sách chờ ghép trận</b><b>${displayQueue.length} người</b></div>${displayQueue.map((p,i)=>`<div class="pzl-queue-item"><span class="pzl-queue-number">${i+1}</span><span class="pzl-queue-name">${window.PZDuprPlayerNameHtml ? window.PZDuprPlayerNameHtml(p, 'both') : h(p.name || 'Khách')}<small>${p.lobbyOnline === false ? 'Offline · vẫn giữ lượt chờ ghép trận' : 'Đang chờ ghép trận'}</small></span></div>`).join('') || '<p class="pzl-queue-empty">Chưa có khách nào đang tham gia hàng chờ ghép trận.</p>'}</section>`;
    const ownerRows = entries => entries.map(e => {
      const inMatch = String(e.queue_status || '') === 'in_match';
      const displayName = window.PZVerifiedPhoneHtml ? window.PZVerifiedPhoneHtml(e) : h(e.name);
      // ownerRows only receives the non-owner roster (loungeGuests or
      // attendanceList), so always render the action here. This avoids hiding
      // the button when an API serializes is_owner as the string "false".
      const kickAction = `<button type="button" data-owner-lounge-kick="${h(e.id)}" data-owner-lounge-kick-room="${h(r.code)}" ${inMatch ? 'disabled aria-disabled="true" title="Không thể mời ra khi đang thi đấu"' : ''} class="px-2 py-1 rounded font-bold ${inMatch ? 'bg-slate-600/40 text-slate-300' : 'bg-rose-500/20 text-rose-200'}" style="margin-left:5px">${inMatch ? 'ĐANG ĐẤU' : 'MỜI RA'}</button>`;
      return `<div class="flex justify-between items-center gap-2 py-1 text-slate-200"><span class="min-w-0">${displayName}${om.muted.has(e.id) ? ' <b style="color:#f87171">🔇 Đã khóa mõm</b>' : ''}</span><span class="flex items-center justify-end gap-1 flex-wrap">${statusText(e, r)}${kickAction}<button type="button" data-mute="${h(e.id)}" data-on="${om.muted.has(e.id) ? '' : '1'}" class="px-2 py-1 rounded font-bold ${om.muted.has(e.id) ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}">${om.muted.has(e.id) ? 'MỞ KHÓA' : 'KHÓA MÕM'}</button></span></div>`;
    }).join('');
    let ownerDirectory = ownerRows(loungeGuests);
    if (ownerView === 'time') {
      const groups = new Map(); attendanceList.forEach(e => (Array.isArray(e.time_slots) ? e.time_slots : []).forEach(slot => { if (!groups.has(slot)) groups.set(slot, []); groups.get(slot).push(e); }));
      const configuredSlots = roomTimeSlots(r);
      ownerDirectory = configuredSlots.map(slot => `<section class="pzl-time-group"><h4>${h(slot)} <small>(${(groups.get(slot)||[]).length} người)</small></h4>${ownerRows(groups.get(slot)||[]) || '<p>Chưa có người đăng ký.</p>'}</section>`).join('') + [...groups.keys()].filter(slot => !configuredSlots.includes(slot)).map(slot => `<section class="pzl-time-group"><h4>${h(slot)} <small>(${groups.get(slot).length} người)</small></h4>${ownerRows(groups.get(slot))}</section>`).join('')
        + (socialGuests.length ? `<section class="pzl-time-group"><h4>🍵 Khách Trà đá · không điểm danh (${socialGuests.length})</h4>${ownerRows(socialGuests)}</section>` : '');
    }
    box.innerHTML = RULES + (problem ? `<p class="mb-2 font-bold" style="color:#fbbf24">${h(problem)}</p>` : '') + `<p class="font-bold text-sm text-white mb-2">⏳ Đã điểm danh: ${attendanceList.length + walkIns.length}/${h(r.maxSlots)} • ${socialGuests.length} khách Trà đá • ${displayQueue.length} trong hàng chờ</p>` + queueMarkup + `<div class="pzl-view"><button type="button" data-owner-view="all" class="${ownerView==='all'?'on':''}">👥 Tất cả</button><button type="button" data-owner-view="time" class="${ownerView==='time'?'on':''}">🕒 Theo khung giờ</button></div>`
      + ownerDirectory
      + walkIns.map(p => `<div class="flex justify-between items-center py-1 text-slate-200"><span>${h(p.name)} <span class="text-slate-500">(thêm tay)</span></span><button type="button" data-walk="${h(p.id)}" class="px-2 py-1 rounded font-bold ${p.manualReady ? 'bg-emerald-500/20 text-emerald-300' : 'pz-btn-sub'}">${p.manualReady ? '✓ Đang chờ ghép' : 'Sẵn sàng hộ'}</button></div>`).join('')
      + `<button type="button" data-log="1" class="mt-2 px-2 py-1 rounded font-bold pz-btn-sub">Lịch sử khóa mõm</button>`
      + (showLog ? om.log.map(l => `<div class="py-1 text-slate-300">${h(new Date(l.at).toLocaleString('vi-VN'))} • ${l.action === 'khoa' ? 'KHÓA' : 'MỞ KHÓA'} • ${h(l.name)} (${h(l.phone)})</div>`).join('') || '<p class="text-slate-400">Chưa có dữ liệu (cần nhập mã quản lý).</p>' : '');
    box.onclick = ev => {
      const d = ev.target.dataset;
      if (d.ownerView) { ownerView = d.ownerView; return renderOwner(); }
      if (d.ownerLoungeKick) return kickLoungeMember(String(d.ownerLoungeKickRoom || r.code), d.ownerLoungeKick, ev.target.closest('button'));
      if (d.mute) return setMute(String(r.code).toUpperCase(), d.mute, !!d.on, ev.target);
      if (d.log) return toggleLog(String(r.code).toUpperCase());
      const id = d.walk; if (!id) return;
      const p = getPlayer(id); if (!p) return;
      p.manualReady = !p.manualReady; saveState(); renderAll();
    };
  }
  async function loadMutes(code) {
    const O = window.PZOwner; if (!O?.token()) return;
    const res = await O.call('pz_mute_state', { p_owner: O.token(), p_room: code });
    if (res.status === 'ok') ownerMute = { code, muted: new Set(res.muted), log: res.log };
  }
  async function setMute(code, id, on, button) {
    const O = window.PZOwner, t = await O.login();
    if (t === 'absent') return toast('Máy chủ chưa chạy file SQL 21.', 'error');
    if (!t) return;
    button.disabled = true; button.textContent = 'Đang xử lý…';
    try {
      const res = await O.call('pz_mute_set', { p_owner: t, p_room: code, p_member: id, p_muted: on });
      if (res.status === 'ok') toast(on ? 'Đã khóa chat và video.' : 'Đã mở khóa.', 'success');
      else toast(res.status === 'gone' ? 'Người này đã rời phòng.' : 'Không có quyền, hãy nhập lại mã.', 'error');
      await loadMutes(code);
    } catch (e) { toast('Thao tác thất bại: ' + (e?.message || 'lỗi mạng'), 'error'); }
    renderOwner();
  }
  async function kickLoungeMember(code, memberId, button) {
    // The owner can kick from the owner management roster without first joining
    // the lounge as a participant. The server RPC still verifies the owner token
    // and the room's court, so this UI change does not grant guests kick rights.
    if (session?.role !== 'admin') {
      toast('Chỉ chủ sân đã đăng nhập mới được mời thành viên ra khỏi Sảnh Trà Đá.', 'error');
      return false;
    }
    const roomCode = String(code || me.room || '').toUpperCase();
    const target = (cache[roomCode] || []).find(row => String(row.id) === String(memberId));
    if (!target) {
      toast('Thành viên không còn trong sảnh. Hãy làm mới danh sách.', 'warning');
      await refresh().catch(fail);
      return false;
    }
    if (isOwnerEntry(target) || (me?.id && String(target.id) === String(me.id))) {
      toast('Không thể mời tài khoản chủ sân ra khỏi sảnh.', 'error');
      return false;
    }
    if (String(target.queue_status || '') === 'in_match') {
      toast('Thành viên đang thi đấu. Không thể mời ra giữa trận.', 'warning');
      return false;
    }
    if (dg(target.phone).length < 9) {
      toast('Không xác định được thành viên để mời ra. Hãy tải lại danh sách sảnh.', 'error');
      return false;
    }
    const label = String(target.name || 'thành viên').slice(0, 60);
    if (!window.confirm(`Mời ${label} ra khỏi Sảnh Trà Đá Vân Trì?

Người này sẽ bị chặn tự vào lại phòng bằng tài khoản/số điện thoại hiện tại. Chủ sân có thể cho phép lại bằng thao tác thêm thành viên từ màn hình quản lý.`)) return false;

    const owner = window.PZOwner;
    if (!owner) { toast('Không tải được xác thực chủ sân.', 'error'); return false; }
    const token = await owner.login();
    if (token === 'absent') { toast('Máy chủ chưa có RPC kick thành viên. Hãy chạy SQL83 trước.', 'error'); return false; }
    if (!token) return false;

    if (button) { button.disabled = true; button.textContent = 'ĐANG MỜI…'; }
    try {
      const result = await rpcWithTimeout('pz_lobby_owner_kick', {
        p_owner: token,
        p_room: roomCode,
        p_member: String(memberId)
      }, 12000);
      if (result?.status === 'ok') {
        if (me?.isOwnerLounge && String(me.room || '').toUpperCase() === roomCode) {
          await refresh();
        } else {
          const ownerToken = window.PZOwner?.token?.() || token;
          await fetchList(courtKey(), roomCode, { kind: 'owner', token: ownerToken });
          lastLobbyRefreshAt = Date.now();
          renderOwner();
          if (ownerHubOpen) renderOwnerLobbyDashboard();
        }
        toast(`Đã mời ${label} ra khỏi Sảnh Trà Đá.`, 'success');
        return true;
      }
      if (result?.status === 'in_match') toast('Thành viên đang thi đấu; hãy kết thúc trận trước khi mời ra.', 'warning');
      else if (result?.status === 'gone') toast('Thành viên đã rời sảnh hoặc không còn hoạt động.', 'info');
      else if (result?.status === 'owner_member') toast('Không thể mời tài khoản chủ sân ra khỏi sảnh.', 'error');
      else if (result?.status === 'unauthorized') toast('Phiên chủ sân không hợp lệ. Hãy đăng nhập lại.', 'error');
      else if (result?.status === 'no_room') toast('Không tìm thấy phòng trong dữ liệu máy chủ.', 'error');
      else toast('Chưa mời được thành viên ra khỏi sảnh. Mã trạng thái: ' + String(result?.status || 'unknown'), 'error');
      return false;
    } catch (error) {
      toast('Lỗi khi mời thành viên: ' + String(error?.message || 'lỗi mạng'), 'error');
      return false;
    } finally {
      if (button?.isConnected) { button.disabled = false; renderPanel(); }
    }
  }

  async function toggleLog(code) {
    if (!showLog && !(await window.PZOwner.login())) return;
    showLog = !showLog;
    try { await loadMutes(code); } catch (e) { fail(e); }
    renderOwner();
  }
  function statusText(e, room) {
    const playing = state.players.some(p => p.roomId === room.id && dg(p.phone) === dg(e.phone) && busyPlayerIds().has(p.id));
    const [t, c] = e.is_owner ? ['Chủ sân · Đang giao lưu', '#0f766e']
      : e.is_social_only ? ['Trà đá · Không cần điểm danh', '#0f766e']
      : playing ? [e.online ? 'Đang đánh' : 'Đang đánh · Offline', '#38bdf8']
      : e.queue_status === 'paused' ? [e.online ? 'Đã tạm dừng xé vé' : 'Đã tạm dừng · Offline', '#fbbf24']
      : !e.online ? [e.ready ? 'Offline · vẫn giữ lượt chờ' : 'Offline · đã điểm danh', '#fbbf24']
      : truthy(e.ready) ? ['Đang chờ ghép trận', '#4ade80']
      : ['Đã điểm danh · chờ bắt đầu', '#94a3b8'];
    return `<span style="color:${c};font-weight:700">${t}</span>`;
  }
  const baseDetail = renderRoomDetail;
  renderRoomDetail = function () { const out = baseDetail.apply(this, arguments); renderOwner(); return out; };

  // Sổ đăng ký thủ công: không tính người đã thoát, nhưng tính người đang điểm danh.
  window.pzLobbyUsed = function (roomId) {
    const r = getRoom(roomId); if (!r) return 0;
    const list = cache[String(r.code).toUpperCase()] || [];
    const guestList = list.filter(e => !e.is_owner && !e.is_social_only);
    const phones = new Set(guestList.map(e => dg(e.phone)));
    return guestList.length + state.players.filter(p => p.roomId === roomId && !p.left && !p.viaLobby && !phones.has(dg(p.phone))).length;
  };

  /* ---------- Khách: vào phòng = điểm danh ---------- */
  const saved = () => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; } };
  const keep = () => { try { if (me?.isOwnerLounge) localStorage.removeItem(STORE); else me ? localStorage.setItem(STORE, JSON.stringify(me)) : localStorage.removeItem(STORE); } catch (e) {} };
  function pzVietnamTime() {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Ho_Chi_Minh', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).formatToParts(new Date());
      const v = {}; parts.forEach(p => { if (p.type === 'hour' || p.type === 'minute') v[p.type] = Number(p.value); });
      return v;
    } catch (_) { const d = new Date(); return { hour:d.getHours(), minute:d.getMinutes() }; }
  }
  function pzSocialMode() {
    let serverMode = null;
    try {
      serverMode = typeof window.PZServerSocialMode === 'function'
        ? window.PZServerSocialMode(me?.court || window.session?.courtCode || '') : null;
    } catch (error) {
      console.warn('[PeakZone lobby] social-mode lookup', error);
    }
    // Chốt 21:00 có hiệu lực ngay cả khi lần làm mới trạng thái máy chủ đang chờ.
    if (pzVietnamTime().hour >= 21 || serverMode === true) return true;
    // Nếu mất mạng sau 00:00, giữ khóa theo phiên giao lưu đã lưu trong localStorage.
    if (serverMode === false) return false;
    return !!me?.social;
  }
  function pzSocialOnlySession() { return pzSocialMode(); }
  window.PZIsXeveSocialMode = pzSocialMode;
  const isMine = (m, s) => m && !!s?.sessionId && m.sessionId === s.sessionId && m.court === s.courtCode && m.room === s.roomCode && m.phone === dg(s.phone);
  window.PZLobbyOnGuestLogin = function (nextSession) {
    if (nextSession?.role !== 'guest') return;
    blockedSession = '';
    const current = saved();
    if (current && !isMine(current, nextSession)) {
      try { localStorage.removeItem(STORE); } catch (_) {}
    }
  };
  const REFUSED = { full: 'Phòng đã đủ slot, chưa thể điểm danh.', locked: 'Phòng đang khóa, không nhận thêm khách.', kicked: 'Bạn đã bị chủ sân mời ra khỏi phòng này.', already_checked_in: 'Số điện thoại này đang có lượt điểm danh được giữ. Hãy đăng nhập lại bằng đúng số điện thoại để khôi phục lượt cũ.', no_room: 'Không tìm thấy phòng.', bad_phone: 'Số điện thoại không hợp lệ.', social_hours: 'Sau 21:00 chỉ được vào sảnh giao lưu; điểm danh và xé vé đã khóa.', day_not_open: 'Chủ sân chưa mở ngày xé vé mới. Bạn vẫn có thể vào sảnh giao lưu.' };

  async function join() {
    const s = session || {};
    if (joining || s.role !== 'guest' || !s.roomCode || !s.courtCode) return;
    if (!sbClient) {
      const message = 'Trình duyệt chưa kết nối được Supabase. Hãy tải lại trang và thử kết nối lại sảnh chờ.';
      showJoinFailure(message);
      return;
    }
    const key = s.sessionId + '|' + s.roomCode;
    if (blockedSession === key) return;
    joining = true;
    try {
      // Refresh the persistent owner-open status before deciding whether this is a
      // playing check-in or a social-only lounge entry (important just after 00:00).
      try { await window.PZRefreshSocialMode?.(); } catch (_) {}
      const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === String(s.roomCode).toUpperCase());
      if (!room) {
        const message = 'Không tìm thấy phòng trong dữ liệu sân vừa đồng bộ. Kiểm tra lại mã sân và mã phòng.';
        showJoinFailure(message);
        toast(message, 'error');
        return;
      }
      const old = saved();
      if (isMine(old, s)) {
        const p = await rpc('pz_lobby_ping', { p_token: old.token });
        if (p.status === 'ok') {
          const allowed = roomTimeSlots(room);
          // Ping chỉ xác nhận heartbeat của token. Xác thực thêm token với RPC
          // danh sách sảnh trước khi dùng lại: một số phiên cũ vẫn ping được
          // nhưng token_hash/member binding đã không còn được pz_lobby_list chấp nhận.
          const selected = pzSocialMode() ? [] : (Array.isArray(old.timeSlots) ? old.timeSlots.filter(x => allowed.includes(x)) : []);
          me = Object.assign(old, {
            ready: pzSocialMode() ? false : !!p.ready,
            queueStatus: p.queue_status || (p.ready ? 'active' : old.queueStatus || 'checked_in'),
            queueSessionId: p.queue_session_id || old.queueSessionId || '',
            timeSlots: selected,
            social: pzSocialMode() || !!p.social,
            socialOnly: !!p.is_social_only || !!p.daily_reset_required,
            dailyResetRequired: !!p.daily_reset_required,
            attendanceDate: p.attendance_date || null,
            ticketStartedAt: p.ticket_started_at || null
          });
          keep();
          try {
            await fetchList(me.court, me.room, { kind: 'member', token: me.token });
            return await enter();
          } catch (listError) {
            const listMessage = String(listError?.message || listError?.details || listError || '');
            const staleLobbyToken = /phiên đọc danh sách sảnh không hợp lệ|unauthorized|invalid.*token|member.*token/i.test(listMessage);
            if (!staleLobbyToken) throw listError;
            // Token lobby cũ không còn được list RPC chấp nhận. Không xóa guest
            // session và không tạo lượt mới: để SQL57 khôi phục cùng member row
            // và phát token mới cho đúng guest_sessions.id đang active.
            console.warn('[PeakZone lobby] cached lobby token rejected by list RPC; rotating through pz_lobby_resume', listError);
            me = null;
          }
        }
      }
      // Khi khách đăng nhập lại, token cục bộ có thể đã bị xóa bởi thao tác
      // đăng xuất/thoát phòng. Khôi phục lượt điểm danh theo guest session hiện
      // có trước khi mở hộp thoại chọn khung giờ; không tạo lượt điểm danh mới.
      const resumed = await rpc('pz_lobby_resume', { p_session_id: s.sessionId });
      if (resumed?.status === 'ok' && resumed.token) {
        const social = pzSocialMode() || !!resumed.social;
        const selected = social ? [] : (Array.isArray(resumed.time_slots) ? resumed.time_slots : []);
        me = {
          court: s.courtCode, room: s.roomCode, phone: dg(s.phone), sessionId: s.sessionId,
          token: resumed.token, id: resumed.id, ready: social ? false : !!resumed.ready,
          queueStatus: resumed.queue_status || (resumed.ready ? 'active' : 'checked_in'),
          queueSessionId: resumed.queue_session_id || '',
          timeSlots: selected, social,
          socialOnly: !!resumed.is_social_only || !!resumed.social_only || !!resumed.daily_reset_required,
          dailyResetRequired: !!resumed.daily_reset_required,
          attendanceDate: resumed.attendance_date || null,
          ticketStartedAt: resumed.ticket_started_at || null
        };
        keep();
        return await enter();
      }
      if (resumed?.status === 'kicked') {
        blockedSession = key;
        toast(REFUSED.kicked, 'error');
        clearPersistentGuestSession(); logout(true); return;
      }
      if (resumed?.status !== 'not_checked_in' && resumed?.status !== 'expired') {
        const status = String(resumed?.status || 'không rõ trạng thái');
        throw new Error(REFUSED[status] || ('Không khôi phục được lượt điểm danh (' + status + ').'));
      }
      const modeChoice = pzSocialMode() ? { mode: 'social' } : await chooseAttendanceMode(room);
      if (!modeChoice) return;
      // Điểm danh chỉ ghi nhận một lần/ngày. Khung giờ không bắt buộc ở bước này;
      // người chơi vào Sảnh Trà Đá rồi chọn/sửa khung giờ bằng nút duy nhất trên thẻ điểm danh.
      const selected = [];
      const res = await rpc('pz_lobby_join_daily', {
        p_court: s.courtCode, p_room: s.roomCode, p_phone: dg(s.phone),
        p_name: s.name || '', p_session_id: s.sessionId,
        p_time_slots: selected, p_attendance_mode: modeChoice.mode
      });
      if (res.status !== 'ok') {
        const status = String(res.status || 'unknown');
        if (status === 'kicked' || status === 'revoked') {
          blockedSession = key;
          toast(REFUSED[status] || 'Phiên khách đã bị thu hồi.', 'error');
          clearPersistentGuestSession(); logout(true); return;
        }
        // A capacity conflict or stale check-in is not an authentication failure.
        // Keep the guest session alive so the customer can retry without logging in again.
        if (status === 'already_checked_in') {
          const again = await rpc('pz_lobby_resume', { p_session_id: s.sessionId });
          if (again?.status === 'ok' && again.token) {
            const socialAgain = pzSocialMode() || !!again.social;
            me = { court:s.courtCode, room:s.roomCode, phone:dg(s.phone), sessionId:s.sessionId,
              token:again.token, id:again.id, ready:socialAgain ? false : !!again.ready,
              queueStatus:again.queue_status || (again.ready ? 'active' : 'checked_in'),
              queueSessionId:again.queue_session_id || '',
              timeSlots:socialAgain ? [] : (Array.isArray(again.time_slots) ? again.time_slots : []),
              social:socialAgain, socialOnly:!!again.is_social_only || !!again.social_only || !!again.daily_reset_required,
              dailyResetRequired:!!again.daily_reset_required, attendanceDate:again.attendance_date || null,
              ticketStartedAt:again.ticket_started_at || null };
            keep(); return await enter();
          }
          throw new Error('Số điện thoại này đã có lượt điểm danh trên máy chủ nhưng chưa khôi phục được token. Phiên đăng nhập vẫn được giữ; hãy bấm Thử kết nối lại hoặc nhờ chủ sân kiểm tra lượt cũ.');
        }
        throw new Error(REFUSED[status] || ('Không điểm danh được (mã: ' + status + '). Phiên đăng nhập vẫn được giữ.'));
      }
      me = { court: s.courtCode, room: s.roomCode, phone: dg(s.phone), sessionId: s.sessionId, token: res.token, id: res.id,
        ready: !!res.ready, queueStatus: res.queue_status || (modeChoice.mode === 'social' ? 'completed' : 'checked_in'),
        queueSessionId: res.queue_session_id || '', timeSlots: selected,
        social: pzSocialMode() || !!res.social, socialOnly: !!res.is_social_only,
        attendanceDate: res.attendance_date || null, dailyResetRequired: !!res.daily_reset_required,
        ticketStartedAt: res.ticket_started_at || null };
      keep(); await enter();
    } catch (e) {
      fail(e);
      showJoinFailure(problem || String(e?.message || e));
    } finally { joining = false; }
  }
  function showJoinFailure(message) {
    try {
      build();
      const root = $('pzl'); if (root) root.hidden = false;
      const title = $('pzlTitle'), hint = $('pzlHint'), start = $('pzlStart');
      const checkinState = $('pzlCheckinState'), checkinSlots = $('pzlCheckinSlots');
      if (title) title.textContent = `Sảnh chờ ${String(session?.roomCode || '').toUpperCase()}`;
      if (hint) hint.textContent = 'Chưa khôi phục được lượt điểm danh. Phiên đăng nhập của bạn vẫn được giữ; bấm THỬ KẾT NỐI SẢNH CHỜ để thử lại.';
      if (start) { start.hidden = false; start.disabled = false; start.dataset.do = 'retry'; start.textContent = '↻ THỬ KẾT NỐI SẢNH CHỜ'; }
      if (checkinState) { checkinState.textContent = 'CHƯA KẾT NỐI SẢNH'; checkinState.className = 'pzl-checkin-state'; }
      if (checkinSlots) checkinSlots.textContent = 'Lượt điểm danh chưa khôi phục. Thông tin đăng nhập vẫn được giữ.';
      setLobbyConnectionNotice(message);
    } catch (uiError) { console.warn('[PeakZone lobby] show join failure', uiError); }
  }
  async function enter() {
    try { build(); } catch (buildError) { fail(buildError); showJoinFailure(problem); return; }
    activateLoungeSurface();
    $('pzl').hidden = false;
    cursor = null;
    // Paint the check-in status and START/PAUSE/RESUME control from the
    // restored member session before making the first list RPC. If pz_lobby_list
    // is slow or fails, the old flow left #pzlHint and #pzlStart blank because
    // renderPanel() was only called after refresh() succeeded.
    try { renderPanel(); }
    catch (renderError) { console.warn('[PeakZone lobby] initial panel render', renderError); }
    try { connect(); } catch (connectError) { fail(connectError); }
    try { await refresh(); }
    catch (refreshError) {
      fail(refreshError);
      // Keep the restored session controls usable while list sync is retried.
      // This banner makes the underlying RPC/network failure visible instead of
      // leaving the guest with an apparently empty or frozen waiting room.
      setLobbyConnectionNotice(problem || ('Chưa đồng bộ được sảnh: ' + String(refreshError?.message || refreshError)));
      try { renderPanel(); }
      catch (renderError) { console.warn('[PeakZone lobby] fallback panel render', renderError); }
    }
    // The Realtime SUBSCRIBED callback performs the one initial history load.
    window.dispatchEvent(new CustomEvent('pz-lobby-ready', { detail:{ court:me?.court, memberId:me?.id, isOwnerLounge:!!me?.isOwnerLounge } }));
    // Wait for the current browser PushSubscription to be linked to this exact
    // lobby member before the room is considered ready for direct messages.
    try {
      if (typeof window.pzLinkCurrentPushMember === 'function') {
        const linkResult = await window.pzLinkCurrentPushMember();
        if (linkResult?.skipped && linkResult.skipped !== 'no_push_subscription' && linkResult.skipped !== 'lobby_not_ready') {
          console.warn('[PeakZone push member link skipped]', linkResult);
        }
      }
    } catch (pushLinkError) {
      console.warn('[PeakZone push member link]', pushLinkError);
    }
    try {
      const pushedChat = new URLSearchParams(location.search).get('pz_open_chat') === '1';
      if (pushedChat) {
        show('chat');
        const cleanUrl = new URL(location.href); cleanUrl.searchParams.delete('pz_open_chat');
        history.replaceState(history.state, '', cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
      }
    } catch (deepLinkError) { console.warn('[PEAKZONE chat push deep link]', deepLinkError); }
  }
  async function refresh() {
    if (!me) return;
    if (me.isOwnerLounge) {
      const ownerToken = window.PZOwner?.token?.();
      if (!ownerToken) throw new Error('Phiên chủ sân đã hết hạn khi đồng bộ Trà đá Vân Trì.');
      await fetchList(me.court, me.room, { kind: 'owner', token: ownerToken });
    } else {
      await fetchList(me.court, me.room, { kind: 'member', token: me.token });
    }
    lastLobbyRefreshAt = Date.now();
    const chatIsVisible = !!($('pzl') && !$('pzl').hidden && tab === 'chat' && !$('pzlPane-chat')?.hidden);
    // While the user is reading chat, update only its lightweight headers/conversation list.
    // Do not rebuild the whole lobby panel underneath the open conversation.
    if (chatIsVisible) { renderConversations(); renderChat(); }
    else renderPanel();
  }
  function drop(tellServer) {
    if (!me) return;
    const token = me.token;
    // Stop local board audio/video state without releasing the server-side seat.
    // On an explicit leave request, pz_lobby_leave below releases every board seat
    // and pending request in the same server operation.
    try { const boardAction = window.PZBoardRooms?.suspendActive?.(); if (boardAction?.catch) boardAction.catch(() => {}); } catch (_) {}
    if(voiceRecorder?.state==='recording'){try{voiceRecorder.stop();}catch(_){}}
    voiceFallbackRecording=false;voicePcmBuffers=[];try{voiceProcessor?.disconnect();voiceSource?.disconnect();}catch(_){} voiceProcessor=voiceSource=null; if(voiceAudioContext){try{voiceAudioContext.close();}catch(_){}voiceAudioContext=null;}
    if(voiceTimer){clearInterval(voiceTimer);voiceTimer=null;}
    voiceStream?.getTracks().forEach(t=>t.stop());voiceStream=null;voiceRecorder=null;voiceChunks=[];
    if(voiceDraftUrl){URL.revokeObjectURL(voiceDraftUrl);voiceDraftUrl='';}voiceDraftBlob=null;voiceDraftParts=[];
    for(const url of voiceObjectUrls){URL.revokeObjectURL(url);}voiceObjectUrls.clear();voiceAssemblies.clear();
    for(const url of videoObjectUrls){URL.revokeObjectURL(url);}videoObjectUrls.clear();videoAssemblies.clear();
    hangUp();
    if (tellServer) requestLobbyLeave(token);
    if (channel) { sbClient.removeChannel(channel); channel = null; }
    if (dmChannel) { sbClient.removeChannel(dmChannel); dmChannel = null; }
    me = null; textDrafts.clear();
    if ($('pzlText')) $('pzlText').value = '';
    window.dispatchEvent(new Event('vt-session-ended'));
    keep(); chats.length = 0; cursor = null; rtcSeen.clear(); muted = new Set(); myMemberAliases = new Set(); game = null; invite = null; activeChatPeer='group'; chatSearch=''; messageSearch=''; replyDraft=null; chatReadMarkers.clear(); if($('pzlVoicePreview')){$('pzlVoicePreview').hidden=true;$('pzlVoicePreview').innerHTML='';}
    if ($('pzl')) $('pzl').hidden = true;
  }
  async function guestTick() {
    if (!me) return join();
    // A role/session switch may hide this local lobby UI, but is not an explicit room exit.
    if (!isMine(me, session)) return drop(false);
    const p = await rpc('pz_lobby_ping', { p_token: me.token });
    if (p.status === 'session_expired') { drop(false); clearPersistentGuestSession(); toast('Phiên đăng nhập đã hết hạn. Lượt chờ vẫn được giữ trên máy chủ; hãy đăng nhập lại bằng đúng số điện thoại để khôi phục.', 'warning'); logout(true); return; }
    if (p.status === 'revoked') { drop(false); toast('Phiên khách đã được chủ sân thu hồi.', 'error'); clearPersistentGuestSession(); logout(true); return; }
    if (p.status === 'kicked') { drop(false); toast(REFUSED.kicked, 'error'); clearPersistentGuestSession(); logout(true); return; }
    if (p.status === 'gone') {      // hàng chờ đã được chuyển token, chủ sân xử lý hoặc lượt đã rời phòng
      let other = false;
      try {
        other = (await fetchList(me.court, me.room, { kind: 'member', token: me.token }))
          .some(e => dg(e.phone) === me.phone && e.online);
      } catch (listError) {
        // A newer login may have rebound this same member row and rotated its token.
        // Clear only this device's stale local identity; do not call pz_lobby_leave.
        drop(false); clearPersistentGuestSession();
        toast('Sảnh đã được khôi phục trên thiết bị khác. Hãy tiếp tục bằng thiết bị đang đăng nhập mới.', 'info');
        logout(true); return;
      }
      drop(false);
      if (other) { toast('SĐT này đang điểm danh trên thiết bị khác.', 'error'); clearPersistentGuestSession(); logout(true); }
      return;
    }
    me.dailyResetRequired = !!p.daily_reset_required;
    if (me.dailyResetRequired || p.is_social_only) {
      me.socialOnly = true;
      me.ready = false;
      me.queueStatus = 'completed';
      me.timeSlots = [];
      me.attendanceDate = p.attendance_date || me.attendanceDate || null;
    } else {
      me.socialOnly = false;
      me.ready = pzSocialOnlySession() || p.social ? false : !!p.ready;
      me.queueStatus = p.queue_status || (me.ready ? 'active' : me.queueStatus || 'checked_in');
      me.attendanceDate = p.attendance_date || me.attendanceDate || null;
    }
    me.social = !!(pzSocialMode() || p.social);
    keep();
    // Keep the session heartbeat frequent, but do not rebuild the lobby/chat panel every few seconds.
    if (Date.now() - lastLobbyRefreshAt >= 15000) await refresh();
  }
  async function ownerLoungeTick() {
    if (!me?.isOwnerLounge) return;
    const token = me.token;
    const ownerToken = window.PZOwner?.token?.();
    if (!ownerToken) {
      drop(false);
      toast('Phiên chủ sân đã hết hạn. Đăng nhập lại chủ sân rồi mở Trà đá Vân Trì.', 'warning');
      return;
    }
    // Owner lounge members do not have guest_sessions rows. Use the dedicated
    // owner RPC; pz_lobby_ping is reserved for normal guest sessions.
    const ping = await rpc('pz_lobby_owner_ping', { p_owner: ownerToken, p_token: token });
    if (!me || me.token !== token) return;
    if (ping?.status !== 'ok') {
      drop(false);
      toast('Phiên giao lưu của chủ sân đã hết hạn. Hãy vào lại sảnh từ mục Sảnh chờ.', 'warning');
      return;
    }
    if (Date.now() - lastLobbyRefreshAt >= 15000) await refresh();
  }

  async function startAttendanceToday() {
    try { await window.PZRefreshSocialMode?.(); } catch (_) {}
    if (!me || me.isOwnerLounge || pzSocialMode()) {
      toast('Điểm danh hôm nay đang tạm khóa. Bạn vẫn có thể ở lại sảnh giao lưu.', 'info');
      return;
    }
    const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === me.room);
    if (!room) { toast('Không tìm thấy phòng để điểm danh hôm nay.', 'error'); return; }
    // Không hỏi khung giờ trong hộp thoại điểm danh. Chỉ ghi nhận lượt hôm nay;
    // khung giờ sẽ được chọn sau trong Sảnh Trà Đá.
    const selected = [];
    const button = $('pzlCheckinEdit');
    if (button) { button.disabled = true; button.textContent = 'Đang điểm danh…'; }
    try {
      const res = await rpcWithTimeout('pz_lobby_join_daily', {
        p_court: me.court, p_room: me.room, p_phone: me.phone,
        p_name: session?.name || '', p_session_id: me.sessionId,
        p_time_slots: selected, p_attendance_mode: 'playing'
      });
      if (res?.status !== 'ok' || !res.token) {
        if (res?.status === 'full') throw new Error('Phòng đã đủ số lượt điểm danh hôm nay.');
        const status = String(res?.status || 'unknown');
        throw new Error(REFUSED[status] || ('Không điểm danh được hôm nay (' + status + ').'));
      }
      me.token = res.token;
      me.id = res.id || me.id;
      me.ready = !!res.ready;
      me.queueStatus = res.queue_status || 'checked_in';
      me.queueSessionId = res.queue_session_id || '';
      me.timeSlots = selected;
      me.socialOnly = !!res.is_social_only;
      me.dailyResetRequired = !!res.daily_reset_required;
      me.attendanceDate = res.attendance_date || vnDayKey();
      me.ticketStartedAt = res.ticket_started_at || null;
      keep();
      await refresh();
      toast('Đã điểm danh cho ngày hôm nay. Tiền vé chỉ phát sinh khi bạn bấm BẮT ĐẦU XÉ VÉ.', 'success');
    } catch (error) {
      toast('Không điểm danh được: ' + String(error?.message || error), 'error');
      try { renderPanel(); } catch (_) {}
    } finally {
      if (button?.isConnected) { button.disabled = false; renderPanel(); }
    }
  }
  async function editMyTimeSlots() {
    if (me?.isOwnerLounge) { toast('Tài khoản chủ sân vào sảnh với quyền giao lưu, không cần điểm danh khung giờ.', 'info'); return; }
    if (pzSocialOnlySession()) { toast('Chủ sân đi ngủ rồi. Điểm danh và sửa khung giờ sẽ mở lại khi chủ sân bắt đầu ngày mới.', 'info'); return; }
    if (!me) return;
    const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === me.room);
    if (!room) { toast('Không tìm thấy phòng để chỉnh khung giờ.', 'error'); return; }
    try { await refresh(); } catch (syncError) { console.warn('[PeakZone time slots] refresh before edit', syncError); }
    const selected = await chooseTimeSlots(room, me.timeSlots);
    if (!selected) return;
    try {
      const res = await rpc('pz_lobby_set_time_slots', { p_token: me.token, p_time_slots: selected });
      if (res.status !== 'ok') throw new Error('Không lưu được khung giờ.');
      me.timeSlots = selected; keep(); await refresh();
      toast('Đã cập nhật khung giờ điểm danh.', 'success');
    } catch (e) { toast('Không cập nhật được khung giờ: ' + (e?.message || 'lỗi máy chủ'), 'error'); }
  }
  // Bấm BẮT ĐẦU XÉ VÉ: ghi khách vào phòng ngay, không chờ máy chủ sân
  // Khách KHÔNG ghi đè toàn bộ state của sân. Hàng chờ nằm ở pz_lobby_members;
  // máy chủ điều phối (hoặc máy chủ sân) tạo hồ sơ người chơi từ đó.
  function ensurePlayer() { renderAll(); }
  let readyActionBusy = false;
  async function setReady(on) {
    if (!me || readyActionBusy) return;
    if (me?.isOwnerLounge) { toast('Chủ sân tham gia sảnh với quyền giao lưu, không tham gia hàng chờ xé vé.', 'info'); return; }
    if (me?.socialOnly || me?.dailyResetRequired) { toast('Bạn chưa điểm danh thi đấu hôm nay. Hãy chọn ĐIỂM DANH HÔM NAY hoặc tiếp tục xem và giao lưu trong sảnh.', 'info'); return; }
    if (pzSocialOnlySession()) { me.ready = false; me.social = true; keep(); await refresh().catch(fail); toast('Chủ sân đi ngủ rồi. Sảnh Trà đá Vân Trì vẫn mở để giao lưu; xé vé sẽ mở lại khi chủ sân bắt đầu ngày mới.', 'info'); return; }
    const actor = me;
    readyActionBusy = true;
    if ($('pzlStart')) $('pzlStart').disabled = true;
    try {
      const r = await rpc('pz_lobby_ready', { p_token: me.token, p_ready: on });
      if (me !== actor) return;
      if (r.status === 'closed' || r.social) { me.ready = false; me.social = true; keep(); await refresh(); toast('Sảnh đã chuyển sang chế độ giao lưu.', 'info'); }
      else if (r.status === 'ok') {
        me.ready = on;
        me.queueStatus = r.queue_status || (on ? 'active' : 'paused');
        if (r.queue_session_id) me.queueSessionId = r.queue_session_id;
        keep();
        // Update the button immediately; the display must not depend on the
        // subsequent list RPC completing successfully.
        try { renderPanel(); } catch (renderError) { console.warn('[PeakZone lobby] ready state render', renderError); }
        if (on) ensurePlayer();
        try { await refresh(); }
        catch (refreshError) {
          fail(refreshError);
          try { renderPanel(); } catch (renderError) { console.warn('[PeakZone lobby] ready fallback render', renderError); }
        }
      }
      else if (r.status === 'session_expired') {
        drop(false); clearPersistentGuestSession();
        toast('Phiên đăng nhập đã hết hạn. Lượt chờ vẫn được giữ trên máy chủ; hãy đăng nhập lại bằng đúng số điện thoại để khôi phục.', 'warning');
        logout(true);
      } else if (r.status === 'revoked' || r.status === 'kicked') {
        drop(false); clearPersistentGuestSession();
        toast(r.status === 'kicked' ? REFUSED.kicked : 'Phiên khách đã bị thu hồi.', 'error');
        logout(true);
      } else await guestTick();
    } catch (e) { if (me === actor) fail(e); }
    finally {
      readyActionBusy = false;
      if (me && $('pzlStart')) renderPanel();
    }
  }
  // Guest-page control: pause/resume only this member in the existing Lobby queue.
  // It deliberately does not change room.autoDispatch or other members' ready state.
  window.PZLobbyGuestStatus = function () {
    if (!me || session?.role !== 'guest') return { active: false, ready: false, roomCode: '' };
    return {
      active: true,
      memberId: String(me.id || ''),
      roomId: String(session?.roomId || ''),
      ready: pzSocialMode() ? false : !!me.ready,
      queueStatus: String(me.queueStatus || (me.ready ? 'active' : 'checked_in')),
      social: pzSocialOnlySession(),
      roomCode: String(me.room || '').toUpperCase(),
      queueSessionId: String(me.queueSessionId || ''),
      attendanceDate: me.attendanceDate || null,
      timeSlots: Array.isArray(me.timeSlots) ? [...me.timeSlots] : [],
      connected: true
    };
  };
  window.PZLobbySetReady = async function (on) {
    if (me?.socialOnly || me?.dailyResetRequired) { toast('Bạn chưa điểm danh thi đấu hôm nay. Vẫn có thể xem và giao lưu trong sảnh.', 'info'); return false; }
    if (pzSocialOnlySession()) { if (me) { me.ready = false; me.social = true; keep(); } toast('Chủ sân đi ngủ rồi. Sảnh Trà đá Vân Trì vẫn mở để giao lưu; xé vé sẽ mở lại khi chủ sân bắt đầu ngày mới.', 'info'); return false; }
    if (!me || session?.role !== 'guest') return false;
    const target = !!on;
    if (!!me.ready === target) return true;
    await setReady(target);
    return !!me && !!me.ready === target;
  };
  // Data-only refresh for pull-to-refresh. It fetches the current lobby list but
  // deliberately does not ping/replace the guest token or clear the login session.
  window.PZLobbyRefresh = async function () {
    if (!me || session?.role !== 'guest') return false;
    try { await refresh(); return true; }
    catch (e) { fail(e); return false; }
  };
  // Scoped auth bridge for the independent public board-room module.
  // It exposes only the short-lived lobby token and public member identity; never phone/session secrets.
  window.PZLobbyBoardAuth = function () {
    if (!me || (session?.role !== 'guest' && !me.isOwnerLounge)) return null;
    return { court: String(me.court || '').toUpperCase(), token: me.token, memberId: me.id,
      name: me.isOwnerLounge ? 'Chủ sân' : ((cache[me.room] || []).find(e => e.id === me.id)?.name || session.name || 'Khách') };
  };
  async function leave() {
    if (me?.isOwnerLounge) {
      if (!confirm('Rời sảnh giao lưu Trà đá Vân Trì?')) return;
      drop(true);
      openOwnerLobbyDashboard();
      return;
    }
    await refreshBeforeGuestWrite();         // lấy trạng thái trận mới nhất trước khi cho thoát
    const roomCode = String(me.room || session?.roomCode || '').toUpperCase();
    const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === roomCode);
    const roomId = room?.id || session?.roomId || '';
    const phone = dg(me.phone || session?.phone || '');
    // Match by Lobby UUID first; some Lobby snapshots intentionally hide phone
    // numbers, so phone-only matching can incorrectly skip the result image.
    const inRoom = x => !roomId || String(x.roomId) === String(roomId);
    const p = (state.players || []).find(x => !x.left && inRoom(x)
      && me.id && String(x.lobbyMemberId || '') === String(me.id))
      || (state.players || []).find(x => !x.left && inRoom(x) && phone && dg(x.phone) === phone);
    const allOrders = Array.isArray(state.settings?.orders) ? state.settings.orders : [];
    const sessionOrders = allOrders.filter(o =>
      (o.sessionId && String(o.sessionId) === String(session?.sessionId)) ||
      (!o.sessionId && phone && dg(o.guestPhone || '') === phone && String(o.roomId || '') === String(roomId || ''))
    );
    if (p) {
      // Summary includes this guest's current-session orders and any still-unpaid
      // older order attached to the same player; paid historic orders are not repeated.
      const linked = allOrders.filter(o => String(o.pid || '') === String(p.id)
        && (String(o.sessionId || '') === String(session?.sessionId || '') || !o.paid
          || Number(o.ts || 0) >= Number(p.joinedAt || 0)));
      const linkedIds = new Set(linked.map(o => String(o.id)));
      const extras = sessionOrders.filter(o => String(o.pid || '') !== String(p.id) && !linkedIds.has(String(o.id)));
      p.summaryOrders = [...linked, ...extras];
      const extraDue = extras.filter(o => !o.paid).reduce((sum,o) => sum + Math.max(0, Number(o.amount) || 0), 0);
      $('pzl').hidden = true; return window.vtLeave(p, extraDue);
    }
    // A guest may use the social lobby without taking a check-in slot. They still
    // receive the same end-of-session card, including orders (or a zero-order card).
    if (typeof window.vtLeave === 'function') {
      const synthetic = { id: 'guest-summary-' + String(me.id), name: myName(), roomId, phone: me.phone || session?.phone || '', approved: true, ticketPaid: true, ticketPaidAmt: 0, lost: 0, lostPaid: 0, won: 0, redeemed: 0, waterPaidAmt: 0, playedCount: 0, summaryOrders: sessionOrders };
      const due = sessionOrders.filter(o => !o.paid).reduce((sum,o) => sum + Math.max(0, Number(o.amount) || 0), 0);
      $('pzl').hidden = true; return window.vtLeave(synthetic, due);
    }
    if (!confirm('Thoát phòng và nhường slot?')) return;
    const token = me?.token;
    drop(true);
    const released = await window.PZLobbyWaitForLeave();
    if (released?.status === 'error') toast('Đã đóng giao diện nhưng máy chủ chưa xác nhận rời sảnh. Khi đăng nhập lại, hệ thống sẽ thử khôi phục lượt cũ.', 'warning');
    clearPersistentGuestSession();
    logout(true);
  }
  const baseLeave = window.vtLeave;
  if (baseLeave) {
    window.vtLeave = async function () {
      const tokenBeforeLeave = me?.token || saved()?.token || '';
      const result = await baseLeave.apply(this, arguments);
      const hasLeftPlayer = !!(session?.role === 'guest' && Array.isArray(state?.players) && state.players.some(p => p.left && dg(p.phone) === dg(session.phone)));
      if (result === true && session?.role === 'guest' && (hasLeftPlayer || tokenBeforeLeave)) {
        blockedSession = session.sessionId + '|' + session.roomCode;
        if (me) drop(true);
        else if (tokenBeforeLeave) requestLobbyLeave(tokenBeforeLeave);
        const leaveResult = await window.PZLobbyWaitForLeave();
        if (leaveResult?.status === 'error') toast('Chưa xác nhận được thao tác rời sảnh. Hãy giữ phiên đăng nhập và thử lại khi có mạng.', 'warning');
      }
      return result;
    };
    finishMyXeveSession = window.vtLeave;
  }
  const baseLogout = logout;
  // Generic logout / role switch must not release the lobby slot. Only the
  // explicit leave action (leave()) sends pz_lobby_leave.
  logout = function () { drop(false); blockedSession = ''; return baseLogout.apply(this, arguments); };

  /* ---------- Kênh trực tiếp của phòng ---------- */
  function connect() {
    if (channel) sbClient.removeChannel(channel);
    if (dmChannel) sbClient.removeChannel(dmChannel);
    // A venue-wide ID-only channel wakes clients in other rooms; message content
    // is always fetched through pz_room_pull, which verifies both chat participants.
    dmChannel = sbClient.channel(`pz-dm:${me.court}`, { config: { broadcast: { self:false } } })
      .on('broadcast', { event:'d' }, ({ payload }) => receiveRealtimeChatEvent(payload || {}))
      .subscribe(status => { if (status === 'SUBSCRIBED') pull(); });
    channel = sbClient.channel(`pz-room:${me.court}:${me.room}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'g' }, ({ payload }) => onGame(payload))
      .on('broadcast', { event: 'rtc' }, ({ payload }) => {
        if (shouldProcessRtc(payload || {})) onRtc(payload || {}).catch(e => console.warn('[PeakZone realtime call]', e));
      })
      .on('broadcast', { event: 'chat' }, ({ payload }) => receiveRealtimeChatEvent(payload || {}))
      .subscribe(status => {
        if (status === 'SUBSCRIBED') {
          if (game) send('g', { type: 'sync', to: game.foe, gid: game.gid, kind: game.kind, moves: game.moves, foeWhite: !game.white });
          // One incremental catch-up on first connection/reconnection; no timed message refresh loop.
          pull();
        }
      });
  }
  const myName = () => me?.isOwnerLounge ? 'Chủ sân' : ((cache[me.room] || []).find(e => e.id === me.id)?.name || session.name || 'Khách');
  window.PZLobbyCommunityContext = () => me && ({
    token:me.token, id:me.id, memberId:me.id, room:me.room, court:me.court,
    phone:me.phone, name:myName(), isOwnerLounge:!!me.isOwnerLounge,
    // Trà đá Vân Trì uses an owner lounge-member token, not guest_sessions.
    // The Edge Function validates this owner token independently against the same court.
    ownerToken:me.isOwnerLounge ? (window.PZOwner?.token?.() || null) : null
  });
  const send = (event, payload) => channel && channel.send({ type: 'broadcast', event, payload: Object.assign({ from: me.id, name: myName() }, payload) });
  async function post(event, payload) {
    const outgoing = event === 'rtc'
      ? Object.assign({}, payload, {
          from: me?.id || '', name: myName(), sentAt: new Date().toISOString(),
          clientEventId: payload?.clientEventId || (window.crypto?.randomUUID?.() || `rtc_${Date.now()}_${Math.random().toString(36).slice(2,9)}`)
        })
      : payload;
    const mediaPost = event === 'chat' && /^(voice_chunk|voice_done|video_chunk|video_done)$/.test(String(payload?.kind || ''));
    const res = await rpcWithTimeout('pz_room_send', { p_token: me.token, p_event: event, p_payload: outgoing }, mediaPost ? 30000 : 15000);
    const status = String(res?.status || 'unknown');
    if (status === 'ok') {
      // Chat is persisted first; the server response carries the canonical event ID/payload.
      // Broadcast then updates connected clients without replacing the message list.
      if (event === 'chat') {
        // The server stores the canonical chat row, while the browser owns the
        // optimistic clientMessageId. Attach that ID to this sender's committed
        // response so addChat replaces the pending bubble instead of appending a
        // second copy. The recipient still receives the canonical event normally.
        const committed = outgoing?.clientMessageId && res?.payload
          ? Object.assign({}, res, { payload:Object.assign({}, res.payload, { clientMessageId:String(outgoing.clientMessageId) }) })
          : res;
        publishCommittedChatEvent(committed);
        const kind = String(outgoing?.kind || 'text');
        const pushableKinds = new Set(['text','sticker','image','voice','voice_done','video_done']);
        if (outgoing?.directTo && Number(res?.eventId) > 0 && pushableKinds.has(kind) && typeof window.pzSendPrivateChatPush === 'function') {
          // Persisted DM is already safe. Push is a non-blocking background side effect;
          // never delay the sender's chat UI for an offline notification attempt.
          window.pzSendPrivateChatPush({ eventId:Number(res.eventId), targetMemberId:String(outgoing.directTo) })
            .then(result => { if (result?.skipped || Number(result?.sent || 0) === 0) console.info('[PeakZone private chat push result]', result); })
            .catch(error => console.warn('[PeakZone private chat push]', error));
        }
      }
      if (event === 'rtc' && channel) {
        try { await channel.send({ type: 'broadcast', event: 'rtc', payload: outgoing }); }
        catch (broadcastError) { console.warn('[PeakZone RTC broadcast]', broadcastError); }
      }
      return true;
    }
    const messages = {
      muted: 'Bạn đang bị chủ sân khóa chat nên chưa thể gửi tin nhắn.',
      gone: 'Phiên tham gia sảnh đã hết hạn hoặc không còn hợp lệ. Hãy tải lại sảnh để kết nối lại.',
      invalid: 'Máy chủ không chấp nhận dữ liệu tin nhắn. Hãy tải lại trang và thử lại.',
      invalid_recipient: 'Người nhận tin nhắn không hợp lệ. Hãy mở lại cuộc trò chuyện.',
      recipient_not_found: 'Người nhận không còn trong sảnh. Hãy làm mới danh sách thành viên.',
      empty_message: 'Tin nhắn đang trống.',
      invalid_image: 'Ảnh không đúng định dạng hoặc vượt giới hạn gửi.',
      invalid_voice_chunk: 'Đoạn tin thoại không đúng định dạng hoặc quá lớn. Hãy ghi ngắn hơn.',
      invalid_voice_done: 'Máy chủ không xác nhận được tin thoại. Hãy gửi lại.',
      invalid_video_chunk: 'Đoạn video không đúng định dạng hoặc quá lớn. Hãy chọn video ngắn hơn.',
      invalid_video_done: 'Máy chủ không xác nhận được video. Hãy gửi lại.',
      invalid_rtc: 'Tín hiệu cuộc gọi không hợp lệ. Hãy kết thúc và gọi lại.',
      invalid_reaction: 'Biểu cảm này chưa được hỗ trợ.',
      reaction_denied: 'Không thể thả cảm xúc cho tin nhắn này.',
      invalid_read: 'Không xác nhận được trạng thái đã xem.'
    };
    const message = messages[status] || `Máy chủ chưa lưu tin nhắn (mã: ${status}). Hãy kiểm tra kết nối và SQL42.`;
    if (status === 'muted') { toast(message, 'error'); await pull(); return false; }
    const error = new Error(message);
    error.code = status;
    throw error;
  }
  const signal = async payload => {
    if (!me) return false;
    const isCallInvite = payload?.type === 'call-invite' && payload?.to && payload?.callId;
    const isCallCancel = payload?.type === 'call-cancel' && payload?.to && payload?.callId;
    const callStatus = payload?.type === 'call-accept' ? 'accepted'
      : (payload?.type === 'call-reject' || payload?.type === 'reject') ? 'declined'
      : payload?.type === 'call-cancel' ? 'cancelled' : '';
    if (callStatus && payload?.callId && typeof window.pzUpdateCallStatus === 'function') {
      try { await window.pzUpdateCallStatus({ callId:String(payload.callId) }, callStatus); }
      catch (statusError) { console.warn('[PeakZone call status]', statusError); }
    }

    // Persist the push invite before broadcasting RTC so an immediate accept/reject
    // can always find the matching invitation row.
    if (isCallInvite) {
      const call = { toMemberId:String(payload.to), callId:String(payload.callId), video:payload.video !== false };
      let nativeResult = null, webResult = null;
      try { if (typeof window.pzSendNativeCallPush === 'function') nativeResult = await window.pzSendNativeCallPush(call); }
      catch (nativePushError) { console.warn('[PeakZone native call push]', nativePushError); }
      try { if (typeof window.pzSendCallPush === 'function') webResult = await window.pzSendCallPush(call); }
      catch (webPushError) { console.warn('[PeakZone Web Push]', webPushError); }
      const sent = Number(nativeResult?.sent || 0) + Number(webResult?.sent || 0);
      if (sent > 0) toast('Đã gửi lời mời gọi đến thiết bị của người nhận.', 'success');
      else if (member(payload.to)?.former) toast('Đã tạo lời mời. Thiết bị người nhận cần còn phiên PEAKZONE và đã bật thông báo.', 'warning');
    }

    let rtcResult = false, rtcError = null;
    try { rtcResult = await post('rtc', payload); }
    catch (error) {
      if (!isCallInvite && !isCallCancel) throw error;
      rtcError = error;
      console.info('[PeakZone direct call] RTC relay unavailable; push delivery has been attempted.', error?.code || error?.message || error);
    }
    if (callStatus === 'declined' || callStatus === 'cancelled') pull();

    if (isCallCancel) {
      const call = { toMemberId:String(payload.to), callId:String(payload.callId) };
      try { if (typeof window.pzCancelNativeCallPush === 'function') await window.pzCancelNativeCallPush(call); }
      catch (nativeCancelError) { console.warn('[PeakZone native call cancel]', nativeCancelError); }
      try { if (typeof window.pzCancelCallPush === 'function') await window.pzCancelCallPush(call); }
      catch (webCancelError) { console.warn('[PeakZone Web Push cancel]', webCancelError); }
    }
    if (rtcError && !isCallInvite && !isCallCancel) throw rtcError;
    return rtcResult;
  };
  let pullWarning = '';
  const INLINE_PUBLIC_CHAT_KINDS = new Set(['text','sticker','reaction','edit','pin','recall','poll_create','poll_vote','poll_close']);
  function isSafeInlinePublicChatPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
    const kind = String(payload.kind || 'text');
    if (!INLINE_PUBLIC_CHAT_KINDS.has(kind) || payload.directTo || payload.imageData || payload.audio || payload.data || payload.videoUrl) return false;
    try { return JSON.stringify(payload).length <= 14000; } catch (_) { return false; }
  }
  function publishCommittedChatEvent(result) {
    const eventId = Number(result?.eventId) || 0;
    const raw = result?.payload;
    if (!eventId || !raw || typeof raw !== 'object') {
      console.warn('[PeakZone chat realtime] Missing event payload from Supabase RPC; use the updated SQL migrations.');
      return false;
    }
    const payload = Object.assign({}, raw, { eventId });
    if (cursor !== null) cursor = Math.max(Number(cursor) || 0, eventId);
    addChat(payload);
    const kind = String(payload.kind || 'text');
    const isPartialMedia = kind === 'voice_chunk' || kind === 'video_chunk';
    if (channel && !isPartialMedia) {
      const signal = { eventId };
      // Only small group events are broadcast inline. Private messages and media
      // remain ID-only and are fetched through the authorization-checked RPC.
      if (isSafeInlinePublicChatPayload(payload)) signal.publicPayload = raw;
      if (kind === 'voice_done' || kind === 'video_done') signal.mediaBatch = true;
      channel.send({ type: 'broadcast', event: 'chat', payload: signal })
        .then(result => { if (result && result !== 'ok') console.warn('[PeakZone chat broadcast]', result); })
        .catch(error => console.warn('[PeakZone chat broadcast]', error));
    }
    if (payload.directTo && dmChannel && !isPartialMedia) {
      dmChannel.send({ type:'broadcast', event:'d', payload:{ eventId } })
        .then(result => { if (result && result !== 'ok') console.warn('[PeakZone DM broadcast]', result); })
        .catch(error => console.warn('[PeakZone DM broadcast]', error));
    }
    return true;
  }
  function receiveRealtimeChatEvent(signal) {
    const eventId = Number(signal?.eventId) || 0;
    if (!eventId) return;
    const publicPayload = signal?.publicPayload;
    if (cursor !== null && isSafeInlinePublicChatPayload(publicPayload)) {
      cursor = Math.max(Number(cursor) || 0, eventId);
      addChat(Object.assign({}, publicPayload, { eventId }));
      return;
    }
    pendingRealtimeEventFloor = pendingRealtimeEventFloor === null
      ? eventId : Math.min(Number(pendingRealtimeEventFloor) || eventId, eventId);
    if (signal?.mediaBatch) pendingRealtimeNeedsOverlap = true;
    if (chatSyncTimer) clearTimeout(chatSyncTimer);
    chatSyncTimer = setTimeout(() => { chatSyncTimer = null; pull(); }, 24);
  }
  function shouldProcessRtc(payload) {
    const sentAt = Date.parse(payload?.sentAt || '');
    if (!Number.isFinite(sentAt) || Date.now() - sentAt > RTC_SIGNAL_TTL_MS) return false;
    const key = payload?.clientEventId
      ? `client:${payload.clientEventId}`
      : [payload.from || '', payload.type || '', payload.to || '', payload.sentAt || ''].join('|');
    if (rtcSeen.has(key)) return false;
    rtcSeen.set(key, Date.now());
    if (rtcSeen.size > 1200) {
      const cutoff = Date.now() - RTC_SIGNAL_TTL_MS * 2;
      for (const [k, at] of rtcSeen) if (at < cutoff) rtcSeen.delete(k);
      while (rtcSeen.size > 900) rtcSeen.delete(rtcSeen.keys().next().value);
    }
    return true;
  }
  async function pull() {
    if (!me || noServer) return;
    if (pulling) { pullAgain = true; return; }
    pulling = true;
    const mine = me.token;
    try {
      // Always send a real integer. Re-read a small overlap window to avoid
      // missing sequence IDs that commit out of order under concurrent sends.
      const priorCursor = cursor === null ? 0 : Math.max(0, Number(cursor) || 0);
      const floorAtStart = pendingRealtimeEventFloor;
      const needsOverlapAtStart = pendingRealtimeNeedsOverlap;
      const afterCursor = cursor === null ? 0 : (floorAtStart !== null && !needsOverlapAtStart
        ? Math.max(0, Math.min(priorCursor, Number(floorAtStart) || priorCursor) - 1)
        : Math.max(0, priorCursor - 12));
      const res = await rpc('pz_room_pull', { p_token: mine, p_after: afterCursor });
      if (!me || me.token !== mine) return;
      if (res?.status !== 'ok') {
        if (res?.status === 'gone') {
          if (pullWarning !== 'gone') toast('Phiên chat không còn hợp lệ. Hãy thoát sảnh rồi vào lại để kết nối tin nhắn.', 'error');
          pullWarning = 'gone';
          return;
        }
        throw new Error(`Không tải được tin nhắn (mã: ${String(res?.status || 'unknown')}).`);
      }
      pullWarning = '';
      const history = cursor === null;
      cursor = Math.max(Number(cursor) || priorCursor, Number(res.cursor) || 0);
      myMemberAliases = new Set((Array.isArray(res.myAliases) ? res.myAliases : []).map(String).filter(Boolean));
      applyMuted(res.muted);          // áp khóa trước khi xử lý tín hiệu video
      if (history) {
        chats.splice(0,chats.length); voiceAssemblies.clear(); videoAssemblies.clear(); processedMediaEventIds.clear(); loadingChatHistory = true;
        for(const url of voiceObjectUrls){URL.revokeObjectURL(url);} voiceObjectUrls.clear();
        for(const url of videoObjectUrls){URL.revokeObjectURL(url);} videoObjectUrls.clear();
      }
      try {
        for (const ev of (Array.isArray(res.events) ? res.events : [])) {
          if (ev.event === 'chat') addChat(ev.payload || {});
          else if (ev.event === 'rtc' && shouldProcessRtc(ev.payload || {})) await onRtc(ev.payload || {}).catch(e => console.warn('[PeakZone call]', e));
        }
      } finally {
        if (history) loadingChatHistory = false;
      }
      const fetchedThrough = Number(res.cursor) || 0;
      if (pendingRealtimeEventFloor !== null && Number(pendingRealtimeEventFloor) <= fetchedThrough) {
        pendingRealtimeEventFloor = null;
        pendingRealtimeNeedsOverlap = false;
      }
      if (history) { renderChat(); refreshPastRoomMembers(true); }
    } catch (e) {
      if (/could not find|does not exist|schema cache/i.test(String(e?.message || ''))) {
        noServer = true;
        toast('Thiếu RPC chat trên Supabase. Hãy kiểm tra và chạy lại SQL42 mới nhất.', 'error');
      } else {
        console.warn('[PeakZone chat pull]', e);
        if (pullWarning !== String(e?.message || e)) toast(String(e?.message || 'Không tải được tin nhắn.'), 'error');
        pullWarning = String(e?.message || e);
      }
    } finally {
      pulling = false;
      if (pullAgain && me && !noServer) {
        pullAgain = false;
        Promise.resolve().then(() => pull());
      }
    }
  }
  const imMuted = () => !!me && muted.has(me.id);
  const preMuteTrackStates = new Map();
  function applyMuted(ids) {
    const was = imMuted();
    muted = new Set(ids);
    const now = imMuted();
    if (was !== now) {
      const restoreMic = !now && (stream?.getAudioTracks() || []).some(t => preMuteTrackStates.get(t.id) === true);
      const restoreCamera = !now && (stream?.getVideoTracks() || []).some(t => preMuteTrackStates.get(t.id) === true);
      if (now) {
        [...(stream?.getTracks() || []), ...(screenStream?.getTracks() || [])].forEach(t => { preMuteTrackStates.set(t.id, t.enabled !== false); t.enabled = false; });
      } else {
        [...(stream?.getTracks() || []), ...(screenStream?.getTracks() || [])].forEach(t => { if (preMuteTrackStates.has(t.id)) t.enabled = preMuteTrackStates.get(t.id); });
        preMuteTrackStates.clear();
      }
      try {
        if (liveKitRoom?.localParticipant) {
          const participant = liveKitRoom.localParticipant;
          if (now) Promise.all([participant.setMicrophoneEnabled(false), participant.setCameraEnabled(false)]).catch(e => console.warn('[PeakZone mute tracks]', e));
          else Promise.all([participant.setMicrophoneEnabled(restoreMic), participant.setCameraEnabled(restoreCamera)]).catch(e => console.warn('[PeakZone unmute tracks]', e));
        }
      } catch (_) {}
      try { if (stream) signal(Object.assign({ type: 'media-state' }, selfMediaState())); } catch (_) {}
      toast(now ? 'Chủ sân đã KHÓA MÕM bạn: tạm khóa chat, micro và camera.' : 'Bạn đã được mở khóa chat, micro và camera.', now ? 'error' : 'success');
      renderCall(); refreshLocalTile();
    }
    const input = $('pzlText'), btn = $('pzlSend');
    if (input) { input.disabled = btn.disabled = now; input.placeholder = now ? '🔇 Bạn đang bị khóa chat' : 'Nhắn cả phòng…'; }
    document.querySelectorAll('#pzlVideos figure').forEach(paint);
  }
  // Khi chủ sân khóa mõm, phía người xem ẩn cả hình lẫn tiếng của thành viên đó.
  function paint(el) {
    const id = el.id.slice('pzlVid-'.length);
    const screenTile = id.startsWith('screen-');
    const participantId = screenTile ? id.slice('screen-'.length) : id;
    const v = el.querySelector('video'), audio = el.querySelector('audio'), soundBtn = el.querySelector('[data-meet-audio-enable]'), avatar = el.querySelector('.pzl-meet-avatar'), retryBtn = el.querySelector('[data-peer-retry]');
    const blocked = muted.has(participantId === 'me' ? me?.id : participantId);
    const src = !el.media ? null : blocked ? new MediaStream() : el.media;
    const state = participantId === 'me' ? selfMediaState() : (mediaStates.get(participantId) || { mic: true, camera: true, sharing: false });
    const videoTrack = src?.getVideoTracks?.().find(t => t.readyState === 'live' && t.enabled !== false);
    const hasVideoTrack = !!videoTrack && !blocked && (screenTile || state.camera !== false);
    const sourceChanged = el.shown !== blocked || el.source !== el.media;
    if (sourceChanged) {
      el.shown = blocked; el.source = el.media; el.videoReady = false;
      v.muted = true; v.playsInline = true;
      try { v.srcObject = src; } catch (_) {}
    }
    if (hasVideoTrack && src) {
      v.play().then(() => {
        if (!el.videoReady && v.readyState >= 2 && v.videoWidth > 0) {
          el.videoReady = true;
          const peer = peers.get(id);
          if (peer?.videoFrameTimer) { clearTimeout(peer.videoFrameTimer); peer.videoFrameTimer = null; }
          paint(el);
        }
      }).catch(() => {});
    }
    const frameReady = hasVideoTrack && el.videoReady === true && v.readyState >= 2 && v.videoWidth > 0;
    v.style.opacity = frameReady ? '1' : '0';
    if (avatar) avatar.hidden = frameReady;
    if (retryBtn) retryBtn.hidden = screenTile || !/Chưa nhận được media|Chưa nhận được hình ảnh|Không kết nối|Mất kết nối/.test(String(el.connectionStatus || ''));
    if (audio) {
      const hasAudio = id !== 'me' && !!src?.getAudioTracks?.().some(t => t.readyState === 'live' && t.enabled !== false);
      audio.hidden = !hasAudio; audio.playsInline = true;
      if (audio.srcObject !== (hasAudio ? src : null)) audio.srcObject = hasAudio ? src : null;
      if (hasAudio) audio.play().then(() => { if (soundBtn) soundBtn.hidden = true; }).catch(() => { if (soundBtn) soundBtn.hidden = false; });
      else if (soundBtn) soundBtn.hidden = true;
    }
    const flags = [state.mic === false ? '🎙 Mic tắt' : '🎙', state.sharing ? 'Đang chia sẻ màn hình' : (state.camera === false ? 'Camera tắt' : '')].filter(Boolean).join(' · ');
    const nameNode = el.querySelector('.pzl-meet-name');
    const labelHtml = window.PZVerifiedPhoneHtml({name:el.label,member_id:participantId === 'me' ? me?.id : participantId});
    if (nameNode.dataset.label !== labelHtml) {
      nameNode.dataset.label = labelHtml;
      nameNode.innerHTML = labelHtml;
    }
    el.querySelector('.pzl-meet-badges').textContent = el.connectionStatus || (blocked ? '🔇 Đã bị khóa video' : flags);
    el.classList.toggle('camera-off', !frameReady);
  }
  let pastRoomMembers = [];
  let myMemberAliases = new Set();
  const isMyMemberId = id => !!me && (String(id) === String(me.id) || myMemberAliases.has(String(id)));
  let pastRoomMembersLoadedAt = 0;
  let pastRoomMembersBusy = false;
  function contactGroupForMember(id) {
    const key = String(id || '');
    if (!key) return null;
    return pastRoomMembers.find(e => String(e.id) === key || (Array.isArray(e.memberIds) && e.memberIds.map(String).includes(key))) || null;
  }
  function contactAliasIds(peerId) {
    const key = String(peerId || '');
    const group = contactGroupForMember(key);
    return [...new Set([key, ...(Array.isArray(group?.memberIds) ? group.memberIds.map(String) : [])].filter(Boolean))];
  }
  function canonicalPeerId(peerId) {
    const key = String(peerId || '');
    const group = contactGroupForMember(key);
    return group ? String(group.id) : key;
  }
  const member = id => {
    if (!me) return null;
    const key = String(id || '');
    const group = contactGroupForMember(key);
    const base = (cache[me.room] || []).find(e => String(e.id) === key)
      || (group && (cache[me.room] || []).find(e => (group.memberIds || []).map(String).includes(String(e.id))))
      || group
      || pastRoomMembers.find(e => String(e.id) === key) || null;
    const profile = window.PZCommunityProfileForMember?.(base?.id || key);
    return base && profile ? Object.assign({}, base, { avatar_url:profile.avatar_url, avatarUrl:profile.avatar_url }) : base;
  };

  window.addEventListener('pz-community-profiles-updated', () => {
    if (!me) return;
    try { renderConversations(); renderChat(); renderCall(); updateMeetHeader(); } catch (e) { console.warn('[PeakZone community avatar repaint]', e); }
  });

  /* ---------- Chat ---------- */
  const chats = [];
  const processedMediaEventIds = new Set();
  let loadingChatHistory = false;
  let activeChatPeer = 'group';
  const phoneNotificationSeen = new Set();
  function notifyPhone(title, body, tag, url = '/') {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    const options = {
      body: String(body || '').slice(0, 180),
      icon: '/assets/icons/peakzone-v3-transparent-192.png',
      badge: '/assets/icons/peakzone-v3-transparent-192.png',
      tag: String(tag || `pz-${Date.now()}`),
      renotify: false,
      vibrate: [180, 90, 180],
      data: { url }
    };
    const show = registration => {
      if (registration?.showNotification) return registration.showNotification(String(title || 'PEAKZONE'), options);
      const notification = new Notification(String(title || 'PEAKZONE'), options);
      notification.onclick = () => { try { window.focus(); } catch (_) {} notification.close(); };
    };
    try {
      if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistration().then(show).catch(() => show(null));
      else show(null);
    } catch (error) { console.warn('[PeakZone notification]', error); }
  }
  function notifyIncomingChat(message) {
    if (!message || String(message.from) === String(me?.id)) return;
    const isVisibleThread = tab === 'chat' && !$('pzlPane-chat')?.hidden && chatMessageInActiveThread(message) && !document.hidden;
    if (isVisibleThread) return;
    const id = String(message.eventId || message.messageId || `${message.from}-${message.sentAt || ''}`);
    if (phoneNotificationSeen.has(id)) return;
    phoneNotificationSeen.add(id);
    if (phoneNotificationSeen.size > 300) phoneNotificationSeen.delete(phoneNotificationSeen.values().next().value);
    const body = message.kind === 'voice' || message.kind === 'voice_done' || message.voice || message.audio || message.audioUrl
      ? 'Đã gửi tin nhắn thoại'
      : message.imageData ? 'Đã gửi hình ảnh' : String(message.text || 'Bạn có tin nhắn mới');
    notifyPhone(`Tin nhắn từ ${message.name || 'Thành viên'}`, body, `pz-chat-${message.from}`);
  }
  let chatHeadsTray = null;
  let chatFabElement = null;
  let chatSearch = '';
  // Chỉ mở danh sách hội thoại riêng sau khi người dùng đã vào phòng chung.
  // Lưu theo từng tài khoản/phòng để lần sau không phải lặp lại bước giới thiệu.
  function chatGroupEntrySeenKey() {
    return `pz_chat_group_entry_seen_v1_${me?.court || ''}_${me?.room || ''}_${me?.id || 'guest'}`;
  }
  function hasEnteredGroupChat() {
    try { return localStorage.getItem(chatGroupEntrySeenKey()) === '1'; }
    catch (_) { return false; }
  }
  function markGroupChatEntered() {
    try { localStorage.setItem(chatGroupEntrySeenKey(), '1'); } catch (_) {}
  }
  let messageSearch = '';
  let replyDraft = null;
  // Keep the message action menu open across harmless chat refreshes.
  // The chat is polled/re-rendered as messages arrive; DOM-only toggles
  // used to be lost when renderChat rebuilt the message list.
  let openChatMoreMessage = '';
  const CHAT_STICKERS = ['🥰','😍','😂','🤣','😭','🙏','❤️','💖','🎾','🏓','🍵','👏','🔥','🎉','💪','😎','🐼','🐶'];
  // Sticker ảnh PEAKZONE: marker được lưu trong tin nhắn; ảnh tĩnh được phục vụ từ assets/stickers.
  const CHAT_IMAGE_STICKERS = [{"id":"pickleball-men-01","label":"Pickleball nam 1","category":"pickleball-men","file":"/assets/stickers/pickleball-men-01.webp"},{"id":"pickleball-men-02","label":"Pickleball nam 2","category":"pickleball-men","file":"/assets/stickers/pickleball-men-02.webp"},{"id":"pickleball-men-03","label":"Pickleball nam 3","category":"pickleball-men","file":"/assets/stickers/pickleball-men-03.webp"},{"id":"pickleball-men-04","label":"Pickleball nam 4","category":"pickleball-men","file":"/assets/stickers/pickleball-men-04.webp"},{"id":"pickleball-men-05","label":"Pickleball nam 5","category":"pickleball-men","file":"/assets/stickers/pickleball-men-05.webp"},{"id":"pickleball-men-06","label":"Pickleball nam 6","category":"pickleball-men","file":"/assets/stickers/pickleball-men-06.webp"},{"id":"pickleball-men-07","label":"Pickleball nam 7","category":"pickleball-men","file":"/assets/stickers/pickleball-men-07.webp"},{"id":"pickleball-men-08","label":"Pickleball nam 8","category":"pickleball-men","file":"/assets/stickers/pickleball-men-08.webp"},{"id":"pickleball-men-09","label":"Pickleball nam 9","category":"pickleball-men","file":"/assets/stickers/pickleball-men-09.webp"},{"id":"pickleball-men-10","label":"Pickleball nam 10","category":"pickleball-men","file":"/assets/stickers/pickleball-men-10.webp"},{"id":"tea-life-01","label":"Trà đá & đời thường 1","category":"tea-life","file":"/assets/stickers/tea-life-01.webp"},{"id":"tea-life-02","label":"Trà đá & đời thường 2","category":"tea-life","file":"/assets/stickers/tea-life-02.webp"},{"id":"tea-life-03","label":"Trà đá & đời thường 3","category":"tea-life","file":"/assets/stickers/tea-life-03.webp"},{"id":"tea-life-04","label":"Trà đá & đời thường 4","category":"tea-life","file":"/assets/stickers/tea-life-04.webp"},{"id":"tea-life-05","label":"Trà đá & đời thường 5","category":"tea-life","file":"/assets/stickers/tea-life-05.webp"},{"id":"tea-life-06","label":"Trà đá & đời thường 6","category":"tea-life","file":"/assets/stickers/tea-life-06.webp"},{"id":"tea-life-07","label":"Trà đá & đời thường 7","category":"tea-life","file":"/assets/stickers/tea-life-07.webp"},{"id":"tea-life-08","label":"Trà đá & đời thường 8","category":"tea-life","file":"/assets/stickers/tea-life-08.webp"},{"id":"tea-life-09","label":"Trà đá & đời thường 9","category":"tea-life","file":"/assets/stickers/tea-life-09.webp"},{"id":"tea-life-10","label":"Trà đá & đời thường 10","category":"tea-life","file":"/assets/stickers/tea-life-10.webp"},{"id":"tea-life-11","label":"Trà đá & đời thường 11","category":"tea-life","file":"/assets/stickers/tea-life-11.webp"},{"id":"tea-life-12","label":"Trà đá & đời thường 12","category":"tea-life","file":"/assets/stickers/tea-life-12.webp"},{"id":"cute-animals-01","label":"Thú cưng đáng yêu 1","category":"cute-animals","file":"/assets/stickers/cute-animals-01.webp"},{"id":"cute-animals-02","label":"Thú cưng đáng yêu 2","category":"cute-animals","file":"/assets/stickers/cute-animals-02.webp"},{"id":"cute-animals-03","label":"Thú cưng đáng yêu 3","category":"cute-animals","file":"/assets/stickers/cute-animals-03.webp"},{"id":"cute-animals-04","label":"Thú cưng đáng yêu 4","category":"cute-animals","file":"/assets/stickers/cute-animals-04.webp"},{"id":"cute-animals-05","label":"Thú cưng đáng yêu 5","category":"cute-animals","file":"/assets/stickers/cute-animals-05.webp"},{"id":"cute-animals-06","label":"Thú cưng đáng yêu 6","category":"cute-animals","file":"/assets/stickers/cute-animals-06.webp"},{"id":"cute-animals-07","label":"Thú cưng đáng yêu 7","category":"cute-animals","file":"/assets/stickers/cute-animals-07.webp"},{"id":"cute-animals-08","label":"Thú cưng đáng yêu 8","category":"cute-animals","file":"/assets/stickers/cute-animals-08.webp"},{"id":"cute-animals-09","label":"Thú cưng đáng yêu 9","category":"cute-animals","file":"/assets/stickers/cute-animals-09.webp"},{"id":"cute-animals-10","label":"Thú cưng đáng yêu 10","category":"cute-animals","file":"/assets/stickers/cute-animals-10.webp"},{"id":"cute-animals-11","label":"Thú cưng đáng yêu 11","category":"cute-animals","file":"/assets/stickers/cute-animals-11.webp"},{"id":"cute-animals-12","label":"Thú cưng đáng yêu 12","category":"cute-animals","file":"/assets/stickers/cute-animals-12.webp"},{"id":"cute-animals-13","label":"Thú cưng đáng yêu 13","category":"cute-animals","file":"/assets/stickers/cute-animals-13.webp"},{"id":"cute-animals-14","label":"Thú cưng đáng yêu 14","category":"cute-animals","file":"/assets/stickers/cute-animals-14.webp"},{"id":"cute-animals-15","label":"Thú cưng đáng yêu 15","category":"cute-animals","file":"/assets/stickers/cute-animals-15.webp"},{"id":"cute-animals-16","label":"Thú cưng đáng yêu 16","category":"cute-animals","file":"/assets/stickers/cute-animals-16.webp"},{"id":"cute-animals-17","label":"Thú cưng đáng yêu 17","category":"cute-animals","file":"/assets/stickers/cute-animals-17.webp"},{"id":"cute-animals-18","label":"Thú cưng đáng yêu 18","category":"cute-animals","file":"/assets/stickers/cute-animals-18.webp"},{"id":"pickleball-fun-01","label":"Pickleball vui nhộn 1","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-01.webp"},{"id":"pickleball-fun-02","label":"Pickleball vui nhộn 2","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-02.webp"},{"id":"pickleball-fun-03","label":"Pickleball vui nhộn 3","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-03.webp"},{"id":"pickleball-fun-04","label":"Pickleball vui nhộn 4","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-04.webp"},{"id":"pickleball-fun-05","label":"Pickleball vui nhộn 5","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-05.webp"},{"id":"pickleball-fun-06","label":"Pickleball vui nhộn 6","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-06.webp"},{"id":"pickleball-fun-07","label":"Pickleball vui nhộn 7","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-07.webp"},{"id":"pickleball-fun-08","label":"Pickleball vui nhộn 8","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-08.webp"},{"id":"pickleball-fun-09","label":"Pickleball vui nhộn 9","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-09.webp"},{"id":"pickleball-fun-10","label":"Pickleball vui nhộn 10","category":"pickleball-fun","file":"/assets/stickers/pickleball-fun-10.webp"},{"id":"pickleball-women-01","label":"Pickleball nữ 1","category":"pickleball-women","file":"/assets/stickers/pickleball-women-01.webp"},{"id":"pickleball-women-02","label":"Pickleball nữ 2","category":"pickleball-women","file":"/assets/stickers/pickleball-women-02.webp"},{"id":"pickleball-women-03","label":"Pickleball nữ 3","category":"pickleball-women","file":"/assets/stickers/pickleball-women-03.webp"},{"id":"pickleball-women-04","label":"Pickleball nữ 4","category":"pickleball-women","file":"/assets/stickers/pickleball-women-04.webp"},{"id":"pickleball-women-05","label":"Pickleball nữ 5","category":"pickleball-women","file":"/assets/stickers/pickleball-women-05.webp"},{"id":"pickleball-women-06","label":"Pickleball nữ 6","category":"pickleball-women","file":"/assets/stickers/pickleball-women-06.webp"},{"id":"pickleball-women-07","label":"Pickleball nữ 7","category":"pickleball-women","file":"/assets/stickers/pickleball-women-07.webp"},{"id":"pickleball-women-08","label":"Pickleball nữ 8","category":"pickleball-women","file":"/assets/stickers/pickleball-women-08.webp"},{"id":"pickleball-women-09","label":"Pickleball nữ 9","category":"pickleball-women","file":"/assets/stickers/pickleball-women-09.webp"},{"id":"pickleball-women-10","label":"Pickleball nữ 10","category":"pickleball-women","file":"/assets/stickers/pickleball-women-10.webp"},{"id":"vantri-funny-01","label":"Good Game","category":"vantri-funny","file":"/assets/stickers/vantri-funny-01.webp"},{"id":"vantri-funny-02","label":"Haha","category":"vantri-funny","file":"/assets/stickers/vantri-funny-02.webp"},{"id":"vantri-funny-03","label":"Ngầu lòi","category":"vantri-funny","file":"/assets/stickers/vantri-funny-03.webp"},{"id":"vantri-funny-04","label":"Pickleball đỉnh quá","category":"vantri-funny","file":"/assets/stickers/vantri-funny-04.webp"},{"id":"vantri-funny-05","label":"Thư giãn thôi","category":"vantri-funny","file":"/assets/stickers/vantri-funny-05.webp"},{"id":"vantri-funny-06","label":"Huhu","category":"vantri-funny","file":"/assets/stickers/vantri-funny-06.webp"},{"id":"vantri-funny-07","label":"Thả tim","category":"vantri-funny","file":"/assets/stickers/vantri-funny-07.webp"},{"id":"vantri-funny-08","label":"Cố lên","category":"vantri-funny","file":"/assets/stickers/vantri-funny-08.webp"},{"id":"vantri-funny-09","label":"Dzô","category":"vantri-funny","file":"/assets/stickers/vantri-funny-09.webp"},{"id":"vantri-funny-10","label":"Vào bếp thôi","category":"vantri-funny","file":"/assets/stickers/vantri-funny-10.webp"},{"id":"vantri-funny-11","label":"Chill thôi","category":"vantri-funny","file":"/assets/stickers/vantri-funny-11.webp"},{"id":"vantri-funny-12","label":"Dỗi rồi","category":"vantri-funny","file":"/assets/stickers/vantri-funny-12.webp"},{"id":"vantri-funny-13","label":"Đang suy nghĩ","category":"vantri-funny","file":"/assets/stickers/vantri-funny-13.webp"},{"id":"vantri-funny-14","label":"Cơ bắp","category":"vantri-funny","file":"/assets/stickers/vantri-funny-14.webp"},{"id":"vantri-funny-15","label":"Hi!","category":"vantri-funny","file":"/assets/stickers/vantri-funny-15.webp"},{"id":"vantri-funny-16","label":"Đi xe thôi","category":"vantri-funny","file":"/assets/stickers/vantri-funny-16.webp"},{"id":"vantri-funny-17","label":"Đánh thôi","category":"vantri-funny","file":"/assets/stickers/vantri-funny-17.webp"},{"id":"vantri-funny-18","label":"Yeah!","category":"vantri-funny","file":"/assets/stickers/vantri-funny-18.webp"},{"id":"vantri-funny-19","label":"Ôm tim","category":"vantri-funny","file":"/assets/stickers/vantri-funny-19.webp"},{"id":"vantri-funny-20","label":"Hehe","category":"vantri-funny","file":"/assets/stickers/vantri-funny-20.webp"},{"id":"vantri-meme-01","label":"Good Game","category":"vantri-meme","file":"/assets/stickers/vantri-meme-01.webp"},{"id":"vantri-meme-02","label":"Đánh bóng","category":"vantri-meme","file":"/assets/stickers/vantri-meme-02.webp"},{"id":"vantri-meme-03","label":"Vua Pickleball","category":"vantri-meme","file":"/assets/stickers/vantri-meme-03.webp"},{"id":"vantri-meme-04","label":"Chốt kèo","category":"vantri-meme","file":"/assets/stickers/vantri-meme-04.webp"},{"id":"vantri-meme-05","label":"Ngầu kính đen","category":"vantri-meme","file":"/assets/stickers/vantri-meme-05.webp"},{"id":"vantri-meme-06","label":"Dễ thương","category":"vantri-meme","file":"/assets/stickers/vantri-meme-06.webp"},{"id":"vantri-meme-07","label":"Ngủ thôi","category":"vantri-meme","file":"/assets/stickers/vantri-meme-07.webp"},{"id":"vantri-meme-08","label":"Bực mình","category":"vantri-meme","file":"/assets/stickers/vantri-meme-08.webp"},{"id":"vantri-meme-09","label":"Haha","category":"vantri-meme","file":"/assets/stickers/vantri-meme-09.webp"},{"id":"vantri-meme-10","label":"Ngạc nhiên","category":"vantri-meme","file":"/assets/stickers/vantri-meme-10.webp"},{"id":"vantri-meme-11","label":"Lau mồ hôi","category":"vantri-meme","file":"/assets/stickers/vantri-meme-11.webp"},{"id":"vantri-meme-12","label":"Ôm bóng","category":"vantri-meme","file":"/assets/stickers/vantri-meme-12.webp"},{"id":"vantri-meme-13","label":"Cơ bắp","category":"vantri-meme","file":"/assets/stickers/vantri-meme-13.webp"},{"id":"vantri-meme-14","label":"Trà đá Vân Trì","category":"vantri-meme","file":"/assets/stickers/vantri-meme-14.webp"},{"id":"vantri-meme-15","label":"Nằm chill","category":"vantri-meme","file":"/assets/stickers/vantri-meme-15.webp"},{"id":"vantri-meme-16","label":"Suy tư","category":"vantri-meme","file":"/assets/stickers/vantri-meme-16.webp"},{"id":"vantri-meme-17","label":"Ăn mì","category":"vantri-meme","file":"/assets/stickers/vantri-meme-17.webp"},{"id":"vantri-meme-18","label":"Dzô","category":"vantri-meme","file":"/assets/stickers/vantri-meme-18.webp"},{"id":"vantri-meme-19","label":"Đi xe máy","category":"vantri-meme","file":"/assets/stickers/vantri-meme-19.webp"},{"id":"vantri-meme-20","label":"Đi vệ sinh","category":"vantri-meme","file":"/assets/stickers/vantri-meme-20.webp"},{"id":"vantri-meme-21","label":"Bốc lửa","category":"vantri-meme","file":"/assets/stickers/vantri-meme-21.webp"},{"id":"vantri-meme-22","label":"Trọng tài","category":"vantri-meme","file":"/assets/stickers/vantri-meme-22.webp"},{"id":"vantri-meme-23","label":"Khóc nhè","category":"vantri-meme","file":"/assets/stickers/vantri-meme-23.webp"},{"id":"vantri-meme-24","label":"Nâng ly","category":"vantri-meme","file":"/assets/stickers/vantri-meme-24.webp"}];
  const CHAT_IMAGE_STICKER_MAP = new Map(CHAT_IMAGE_STICKERS.map(item => [item.id, item]));
  function chatLocalKey(kind) { return `pz_chat_${kind}_v1_${me?.court || ''}_${me?.room || ''}_${me?.id || 'guest'}`; }
  function readChatLocal(kind, fallback) {
    try { const value = JSON.parse(localStorage.getItem(chatLocalKey(kind)) || 'null'); return value ?? fallback; }
    catch (_) { return fallback; }
  }
  function writeChatLocal(kind, value) { try { localStorage.setItem(chatLocalKey(kind), JSON.stringify(value)); } catch (_) {} }
  function hiddenChatMessages() { return new Set(readChatLocal('hidden_messages', [])); }
  function hiddenChatMessage(id) { const set = hiddenChatMessages(); set.add(String(id)); writeChatLocal('hidden_messages', [...set]); }
  function isChatMessageHidden(id, hiddenSet = hiddenChatMessages()) { return !!id && hiddenSet.has(String(id)); }
  function favoriteChatMessages() { return new Set(readChatLocal('favorites', [])); }
  function toggleChatFavoriteLocal(id) {
    const set = favoriteChatMessages(); if (set.has(String(id))) set.delete(String(id)); else set.add(String(id));
    writeChatLocal('favorites', [...set]); return set.has(String(id));
  }
  function threadHiddenAt(peer) { const all = readChatLocal('hidden_threads', {}); return Number(all[String(peer)] || 0); }
  function isThreadHidden(peer, latest) { const hiddenAt = threadHiddenAt(peer); return !!hiddenAt && (!latest || chatMillis(latest.sentAt) <= hiddenAt); }
  function hideChatThreadLocal(peer) {
    const all = readChatLocal('hidden_threads', {}); all[String(peer)] = Date.now(); writeChatLocal('hidden_threads', all);
  }
  function restoreChatThreadLocal(peer) {
    const all = readChatLocal('hidden_threads', {}); delete all[String(peer)]; writeChatLocal('hidden_threads', all);
  }
  let voiceDraftRecipient = 'group';
  let voiceDraftReply = null;
  const chatReadMarkers = new Map(); // key: readerId|peerId -> last read event id
  function voiceAssemblyKey(m) { return String(m.from || '') + ':' + String(m.voiceId || ''); }
  function dataUrlBlob(dataUrl, mime) {
    const comma=String(dataUrl||'').indexOf(','); if(comma<0)throw new Error('Invalid audio chunk');
    const raw=atob(String(dataUrl).slice(comma+1)); const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    return new Blob([bytes],{type:mime||String(dataUrl).slice(5,String(dataUrl).indexOf(';'))||'audio/webm'});
  }
  function videoAssemblyKey(m) { return String(m.from || '') + ':' + String(m.videoId || ''); }
  function addCompletedVideo(a) {
    if (!a || !a.done || !Number.isInteger(a.total) || a.total < 1 || a.total > 24) return;
    if (a.parts.length !== a.total || a.parts.some(x => !x)) return;
    if ((a.messageId && chats.some(x => x.messageId === a.messageId))) { videoAssemblies.delete(a.key); return; }
    try {
      const parts = a.parts.map(x => dataUrlBlob(x, a.mime));
      const blob = new Blob(parts, { type: a.mime || 'video/mp4' });
      if (!blob.size || blob.size > 2.6 * 1024 * 1024) throw new Error('Video vượt giới hạn 2,5 MB.');
      const url = URL.createObjectURL(blob); videoObjectUrls.add(url);
      chats.push({ messageId: a.messageId || '', eventId: Number(a.eventId) || 0, sentAt: a.sentAt || Date.now(), name: a.name || 'Khách', text: '', videoUrl: url, videoMime: a.mime, from: a.from, directTo: a.directTo || null, replyTo: a.replyTo || null, kind: 'video', recalled: false, reactions: [] });
      videoAssemblies.delete(a.key);
      if (chats.length > 500) { const old = chats.shift(); if (old.audioUrl) { URL.revokeObjectURL(old.audioUrl); voiceObjectUrls.delete(old.audioUrl); } if (old.videoUrl) { URL.revokeObjectURL(old.videoUrl); videoObjectUrls.delete(old.videoUrl); } }
      appendChatMessage(chats[chats.length - 1]);
      if (!loadingChatHistory) notifyIncomingChat(Object.assign({}, chats[chats.length - 1], { kind: 'video' }));
      if (tab !== 'chat') $('pzlTab-chat')?.classList.add('new');
    } catch (error) { console.warn('[PeakZone video assembly]', error); toast(error?.message || 'Không ghép được video trong chat.', 'error'); }
  }
  function addCompletedVoice(a) {
    if(!a || !a.done || !Number.isFinite(a.total) || a.total<1) return;
    if(a.parts.length!==a.total || a.parts.some(x=>!x)) return;
    if ((a.eventId && chats.some(x => Number(x.eventId) === Number(a.eventId)))
      || (a.messageId && chats.some(x => x.messageId === a.messageId))) { voiceAssemblies.delete(a.key); return; }
    try {
      const parts=a.parts.map(x=>dataUrlBlob(x,a.mime));
      const blob=new Blob(parts,{type:a.mime||'audio/webm'});
      const url=URL.createObjectURL(blob); voiceObjectUrls.add(url);
      chats.push({messageId:a.messageId || '',eventId:Number(a.eventId)||0,sentAt:a.sentAt || Date.now(),name:a.name,text:'',audioUrl:url,from:a.from,directTo:a.directTo||null,replyTo:a.replyTo||null,voice:true,recalled:false,reactions:[]});
      voiceAssemblies.delete(a.key);
      if(chats.length>200) { const old=chats.shift(); if(old.audioUrl){URL.revokeObjectURL(old.audioUrl);voiceObjectUrls.delete(old.audioUrl);} }
      appendChatMessage(chats[chats.length-1]);
      if (!loadingChatHistory) notifyIncomingChat(Object.assign({}, chats[chats.length - 1], { kind: 'voice' }));
      if(tab!=='chat')$('pzlTab-chat')?.classList.add('new');
    } catch(e) { console.warn('[PeakZone voice assembly]',e); }
  }
  const recalledChatIds = new Set();
  function chatMillis(v) { const n = Number(v); if (Number.isFinite(n) && n > 0) return n; const p = Date.parse(v || ''); return Number.isFinite(p) ? p : Date.now(); }
  const chatDateKeyFormatter = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'});
  const chatDateLabelFormatter = new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric'});
  const chatTimeFormatter = new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function chatDateKey(v) { return chatDateKeyFormatter.format(new Date(chatMillis(v))); }
  function chatDateLabel(v) {
    const d = new Date(chatMillis(v));
    const key = chatDateKey(v), today = chatDateKey(Date.now()), yesterday = chatDateKey(Date.now()-86400000);
    if (key === today) return 'Hôm nay'; if (key === yesterday) return 'Hôm qua';
    return chatDateLabelFormatter.format(d);
  }
  function chatTimeLabel(v) { return chatTimeFormatter.format(new Date(chatMillis(v))); }
  // Consecutive messages from the same sender are grouped for 5 minutes.
  // The timestamp is rendered once above the first message in each group.
  function sameChatMessageGroup(previous, current) {
    if (!previous || !current) return false;
    if (String(previous.from || '') !== String(current.from || '')
      || String(previous.directTo || '') !== String(current.directTo || '')
      || chatDateKey(previous.sentAt) !== chatDateKey(current.sentAt)) return false;
    const elapsed = chatMillis(current.sentAt) - chatMillis(previous.sentAt);
    return elapsed >= 0 && elapsed <= 5 * 60 * 1000;
  }
  function chatInitial(name) { return String(name || 'K').trim().split(/\s+/).slice(-2).map(x=>x[0]||'').join('').toUpperCase() || 'K'; }
  function chatPeerName(peerId) {
    const entry = member(peerId);
    if (entry?.name) return String(entry.name);
    const aliases = contactAliasIds(peerId);
    const last = chats.find(x => aliases.includes(String(x.from)) || aliases.includes(String(x.directTo)));
    return last?.name || 'Thành viên';
  }
  function chatPeerOnline(peerId) {
    const entry = member(peerId);
    return !!(entry && (entry.online === true || entry.online === 1 || entry.online === 'true' || entry.online === 't'));
  }
  function chatPeerMessages(peerId) {
    const aliases = contactAliasIds(peerId);
    return chats.filter(m => !['read','reaction','edit','pin'].includes(m.kind)
      && ((isMyMemberId(m.from) && aliases.includes(String(m.directTo)))
        || (aliases.includes(String(m.from)) && isMyMemberId(m.directTo))));
  }
  async function refreshPastRoomMembers(force = false) {
    if (!me || pastRoomMembersBusy || (!force && Date.now() - pastRoomMembersLoadedAt < 30000)) return;
    pastRoomMembersBusy = true;
    const token = me.token;
    try {
      const result = await rpcWithTimeout('pz_lobby_past_members', { p_token: token }, 12000);
      if (!me || me.token !== token || result?.status !== 'ok') return;
      pastRoomMembers = (Array.isArray(result.members) ? result.members : []).filter(x => x?.id).map(x => ({
        id:String(x.id), memberIds:Array.isArray(x.memberIds) ? [...new Set(x.memberIds.map(String).filter(Boolean))] : [String(x.id)],
        name:String(x.name || 'Thành viên'), room_code:String(x.roomCode || ''), online:x.online === true,
        former:x.former !== false, leftAt:x.leftAt || null
      }));
      pastRoomMembersLoadedAt = Date.now();
      renderConversations();
    } catch (e) {
      // SQL44 is additive; old deployments simply keep the active-member behavior.
      if (!/pz_lobby_past_members|does not exist|schema cache/i.test(String(e?.message || ''))) console.warn('[PeakZone former room members]', e);
      pastRoomMembersLoadedAt = Date.now();
    } finally { pastRoomMembersBusy = false; }
  }
  function chatPreview(m) {
    if (!m) return 'Bắt đầu trò chuyện';
    if (m.kind === 'call_log') return m.callStatus === 'missed' ? '📞 Cuộc gọi nhỡ' : (m.callStatus === 'declined' ? '📵 Cuộc gọi bị từ chối' : '📞 Cuộc gọi thoại/video');
    if (m.recalled) return 'Tin nhắn đã thu hồi';
    if (m.poll) return `📊 Bình chọn: ${m.poll.question}`;
    if (m.imageData) return '📷 Hình ảnh';
    if (m.audioUrl || m.audio || m.voice) return '🎙 Tin nhắn thoại';
    const sticker = /^\[\[PZ_STICKER:([^\]]+)\]\]$/.exec(String(m.text || ''));
    if (sticker && CHAT_IMAGE_STICKER_MAP.has(sticker[1])) return `🧩 ${CHAT_IMAGE_STICKER_MAP.get(sticker[1]).label}`;
    if (sticker && CHAT_STICKERS.includes(sticker[1])) return `${sticker[1]} Nhãn dán`;
    return String(m.text || 'Tin nhắn').replace(/\s+/g,' ').slice(0,54);
  }
  function unreadCount(peerId) {
    const canonical = canonicalPeerId(peerId), aliases = contactAliasIds(peerId);
    const marker = Number(chatReadMarkers.get(`${me?.id}|${canonical}`) || chatReadMarkers.get(`${me?.id}|${peerId}`) || 0);
    return chatPeerMessages(peerId).filter(m => aliases.includes(String(m.from)) && isMyMemberId(m.directTo)
      && !['read','reaction','edit','pin'].includes(m.kind) && Number(m.eventId) > marker).length;
  }
  function renderConversations() {
    const box = $('pzlChatConversations');
    if (!box || !me) return;
    const needle = chatSearch.trim().toLocaleLowerCase('vi');
    const hiddenSet = hiddenChatMessages();
    if (!pastRoomMembersLoadedAt || Date.now() - pastRoomMembersLoadedAt > 30000) refreshPastRoomMembers(false);
    const groupMessages = chats.filter(m => !m.directTo && !['read','reaction','edit','pin'].includes(m.kind) && !isChatMessageHidden(m.messageId, hiddenSet));
    const groupEntrySeen = hasEnteredGroupChat();
    const searchBox = $('pzlChatSearch')?.closest('.pzl-conv-search');
    // Danh sách chat riêng luôn hiện ngay dưới phòng chung trên cả điện thoại và laptop.
    // Chỉ liệt kê hội thoại đã có trao đổi; khi tìm kiếm thì cho phép tìm mọi thành viên.
    if (searchBox) searchBox.hidden = false;
    const latestByPeer = peer => chatPeerMessages(peer).filter(m => !['read','reaction','edit','pin'].includes(m.kind) && !isChatMessageHidden(m.messageId, hiddenSet)).slice().sort((a,b)=>chatMillis(b.sentAt)-chatMillis(a.sentAt))[0];
    const peopleById = new Map();
    // One thread per verified contact identity (phone hash), even when the person
    // left/rejoined and received several lobby member UUIDs.
    pastRoomMembers.forEach(group => {
      const aliases = Array.isArray(group.memberIds) ? group.memberIds.map(String) : [String(group.id)];
      const active = (cache[me.room] || []).find(e => aliases.includes(String(e.id)));
      const row = { ...group, ...(active || {}), id:String(active?.id || group.id), memberIds:aliases,
        name:String(active?.name || group.name || 'Thành viên'), room_code:String(active?.room_code || group.room_code || ''),
        online:active ? !!active.online : !!group.online, former:active ? !active.online : !!group.former };
      aliases.forEach(alias => peopleById.delete(alias));
      peopleById.set(row.id, row);
    });
    (cache[me.room] || []).filter(e => e && e.id && !isMyMemberId(e.id)).forEach(e => {
      const canonical = canonicalPeerId(e.id);
      const current = peopleById.get(canonical);
      if (current) { current.online = !!e.online; current.former = !e.online; current.name = e.name || current.name; }
      else peopleById.set(String(e.id), { ...e, memberIds:[String(e.id)] });
    });
    // Keep previous private-message contacts searchable, merging all historic aliases.
    chats.forEach(m => {
      if (!m.directTo) return;
      const rawPeer = isMyMemberId(m.from) ? String(m.directTo) : String(m.from || '');
      if (!rawPeer || isMyMemberId(rawPeer)) return;
      const peerId = canonicalPeerId(rawPeer);
      if (peopleById.has(peerId)) return;
      peopleById.set(peerId, { id:peerId, memberIds:contactAliasIds(rawPeer), name:chatPeerName(rawPeer), online:false, former:true });
    });
    const people = [...peopleById.values()]
      .map(e => ({ ...e, ...(window.PZCommunityProfileForMember?.(e.id) || {}), __last: latestByPeer(e.id) }))
      .filter(e => needle
        ? String(e.name || '').toLocaleLowerCase('vi').includes(needle) || chatPreview(e.__last).toLocaleLowerCase('vi').includes(needle)
        : (!!e.__last || activeChatPeer === e.id || (!e.former && chatPeerOnline(e.id))))
      .sort((a,b) => (b.__last ? chatMillis(b.__last.sentAt) : 0)-(a.__last ? chatMillis(a.__last.sentAt) : 0) || Number(!!b.online)-Number(!!a.online) || String(a.name||'').localeCompare(String(b.name||''),'vi'));
    const groupLast = groupMessages.slice().sort((a,b)=>chatMillis(b.sentAt)-chatMillis(a.sentAt))[0];
    const threadOpen = !!$('pzlMessenger')?.classList.contains('thread-open');
    const groupActive = activeChatPeer === 'group' ? ' active' : '';
    const groupSub = !groupEntrySeen
      ? 'Chạm để vào phòng chung. Quay lại để xem các cuộc trò chuyện khác.'
      : (groupLast ? `${groupLast.name || 'Thành viên'}: ${chatPreview(groupLast)}` : 'Trò chuyện với tất cả thành viên');
    const groupUnread = 0;
    const groupRow = !groupEntrySeen || !isThreadHidden('group', groupLast) || activeChatPeer === 'group'
      ? `<div class="pzl-conversation-line" data-chat-kind="group"><button type="button" class="pzl-conversation${groupActive}" data-chat-peer="group"><span class="pzl-conv-avatar group"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="" loading="lazy"></span><span class="pzl-conv-copy"><b>Nhóm Vân Trì</b><small>${h(groupSub)}</small></span><span class="pzl-conv-meta"><small>${groupLast ? h(chatTimeLabel(groupLast.sentAt)) : ''}</small>${groupUnread ? `<i>${groupUnread}</i>` : ''}</span></button><button type="button" class="pzl-conv-delete" data-chat-delete-thread="group" title="Xóa cuộc trò chuyện" aria-label="Xóa cuộc trò chuyện Trà đá Vân Trì">🗑</button></div>` : '';
    const memberRows = people.map(e => {
      const last = e.__last || latestByPeer(e.id), count = unreadCount(e.id), active = threadOpen && activeChatPeer === e.id ? ' active' : '';
      if (isThreadHidden(e.id, last) && activeChatPeer !== e.id) return '';
      const avatarUrl = chatHeadAvatarUrl(e);
      const avatarMarkup = avatarUrl ? `<img src="${h(avatarUrl)}" alt="" loading="lazy" decoding="async">` : h(chatInitial(e.name));
      return `<div class="pzl-conversation-line" data-chat-kind="${last?.kind === 'call_log' ? 'call' : 'friend'}"><button type="button" class="pzl-conversation${active}" data-chat-peer="${h(e.id)}"><span class="pzl-conv-avatar">${avatarMarkup}<i class="${chatPeerOnline(e.id)?'online':''}"></i></span><span class="pzl-conv-copy"><b>${window.PZVerifiedPhoneHtml(e)}</b><small>${e.former ? 'Đã rời phòng · ' : ''}${h(chatPreview(last))}</small></span><span class="pzl-conv-meta"><small>${last ? h(chatTimeLabel(last.sentAt)) : (chatPeerOnline(e.id)?'Đang online':'')}</small>${count ? `<i>${count>99?'99+':count}</i>` : ''}</span></button><button type="button" class="pzl-conv-delete" data-chat-delete-thread="${h(e.id)}" title="Xóa cuộc trò chuyện" aria-label="Xóa cuộc trò chuyện với ${h(e.name || 'thành viên')}">🗑</button></div>`;
    }).join('');
    const emptyPrivateRow = needle
      ? '<div class="pzl-conv-empty">Không tìm thấy thành viên phù hợp.</div>'
      : '<div class="pzl-conv-empty">Chưa có tin nhắn riêng. Chọn thành viên qua ô tìm kiếm để bắt đầu trò chuyện.</div>';
    const markup = groupRow + (memberRows || emptyPrivateRow);
    if (box.innerHTML !== markup) box.innerHTML = markup;
    renderChatHeads();
  }
  function rememberChatHeadPeer(peerId) {
    const id = String(peerId || '');
    if (!id || id === 'group' || !me) return;
    const old = readChatLocal('head_peers', []);
    const canonical = canonicalPeerId(id);
    const next = [canonical, ...(Array.isArray(old) ? old.map(x => canonicalPeerId(String(x))).filter(x => x !== canonical) : [])].slice(0, 5);
    writeChatLocal('head_peers', next);
    renderChatHeads();
  }
  function chatHeadAvatarUrl(entry) {
    const raw = entry && (entry.avatar_url || entry.avatarUrl || entry.photo_url || entry.photoUrl || entry.image_url || entry.imageUrl || entry.avatar || entry.photo);
    if (typeof raw !== 'string' || !raw.trim()) return '';
    try {
      const url = new URL(raw.trim(), window.location.href);
      return (url.protocol === 'https:' || url.protocol === 'http:') ? url.href : '';
    } catch (_) { return ''; }
  }
  function chatHeadPeerIds() {
    if (!me) return [];
    const stored = readChatLocal('head_peers', []);
    const recent = new Map();
    chats.forEach(m => {
      if (!m || !m.directTo || ['read','reaction','edit','pin'].includes(m.kind)) return;
      const peerId = String(isMyMemberId(m.from) ? m.directTo : m.from || '');
      if (!peerId || isMyMemberId(peerId)) return;
      const stamp = chatMillis(m.sentAt);
      if (!recent.has(peerId) || stamp > recent.get(peerId)) recent.set(peerId, stamp);
    });
    const recentIds = [...recent.entries()].sort((a,b) => b[1]-a[1]).map(x=>x[0]);
    const merged = [...new Set([...(Array.isArray(stored) ? stored.map(String) : []), ...recentIds].map(canonicalPeerId))];
    return merged.filter(id => id !== String(me.id) && !!member(id)).slice(0, 5);
  }
  function positionChatHeadsTray() {
    if (!chatHeadsTray || chatHeadsTray.hidden || !chatFabElement || chatFabElement.hidden) return;
    const anchor = chatFabElement.getBoundingClientRect();
    const width = chatHeadsTray.offsetWidth || 0;
    const height = chatHeadsTray.offsetHeight || 50;
    let left = anchor.left - width - 10;
    let top = anchor.top + (anchor.height - height) / 2;
    if (left < 4) {
      left = anchor.right + 10;
      if (left + width > window.innerWidth - 4) {
        left = Math.max(4, Math.min(window.innerWidth - width - 4, anchor.left));
        top = anchor.top - height - 8;
      }
    }
    chatHeadsTray.style.left = `${Math.max(4, Math.min(window.innerWidth - width - 4, left))}px`;
    chatHeadsTray.style.top = `${Math.max(4, Math.min(window.innerHeight - height - 4, top))}px`;
  }
  function renderChatHeads() {
    if (!chatHeadsTray) return;
    const peers = chatHeadPeerIds();
    const mobileViewport = !!(window.matchMedia && window.matchMedia('(max-width:700px)').matches);
    const root = $('pzl');
    const showingConversationList = !!root?.classList.contains('pzl-chat-floating-list');
    const markup = peers.map(id => {
      const entry = member(id), name = entry?.name || chatPeerName(id), src = chatHeadAvatarUrl(entry), unread = unreadCount(id);
      const avatar = src
        ? `<img src="${h(src)}" alt="" loading="lazy" decoding="async">`
        : `<span>${h(chatInitial(name))}</span>`;
      return `<button type="button" class="pzl-chat-peer-head" data-chat-head-peer="${h(id)}" title="Chat riêng với ${h(name)}" aria-label="Mở trò chuyện với ${h(name)}">${avatar}<i class="${chatPeerOnline(id)?'online':''}"></i>${unread ? `<b>${unread>99?'99+':unread}</b>` : ''}</button>`;
    }).join('');
    if (chatHeadsTray.innerHTML !== markup) chatHeadsTray.innerHTML = markup;
    // Trên điện thoại không đặt avatar nổi chồng lên nội dung; tin nhắn riêng
    // được xem trong danh sách sau khi bấm nút quay lại.
    chatHeadsTray.hidden = !chatFloatingOpen || mobileViewport || showingConversationList
      || chatFabDismissed || !!chatFabElement?.hidden || peers.length === 0;
    positionChatHeadsTray();
  }
  function currentThreadMessages() {
    const hiddenSet = hiddenChatMessages();
    if (activeChatPeer === 'group') return chats.filter(m => !m.directTo && !['read','reaction','edit','pin'].includes(m.kind) && !isChatMessageHidden(m.messageId, hiddenSet));
    return chatPeerMessages(activeChatPeer).filter(m => !['read','reaction','edit','pin'].includes(m.kind) && !isChatMessageHidden(m.messageId, hiddenSet));
  }
  function renderReplyPreview() {
    const box = $('pzlReplyPreview');
    if (!box) return;
    if (!replyDraft) { box.hidden = true; box.innerHTML = ''; return; }
    box.hidden = false;
    box.innerHTML = `<div class="pzl-reply-preview"><span><b>↩ Đang trả lời ${h(replyDraft.name || 'thành viên')}</b><small>${h(chatPreview(replyDraft))}</small></span><button type="button" data-chat-cancel-reply aria-label="Hủy trả lời">✕</button></div>`;
  }
  function markCurrentThreadRead() {
    const messenger = $('pzlMessenger');
    if (!me || activeChatPeer === 'group' || tab !== 'chat' || $('pzlPane-chat')?.hidden || !messenger?.classList.contains('thread-open')) return;
    const peer = activeChatPeer;
    const aliases = contactAliasIds(peer);
    const latest = chatPeerMessages(peer).filter(m => aliases.includes(String(m.from)) && isMyMemberId(m.directTo) && Number(m.eventId)>0)
      .sort((a,b)=>Number(b.eventId)-Number(a.eventId))[0];
    if (!latest) return;
    const canonical = canonicalPeerId(peer);
    const key = `${me.id}|${canonical}`;
    if (Number(chatReadMarkers.get(key)||0) >= Number(latest.eventId)) return;
    chatReadMarkers.set(key, Number(latest.eventId));
    post('chat',{kind:'read',directTo:String(latest.from),readThroughEventId:Number(latest.eventId)})
      .then(ok=>{if(!ok)chatReadMarkers.delete(key);})
      .catch(()=>chatReadMarkers.delete(key));
  }
  const textDrafts = new Map();
  function switchThread(next) {
    const input = $('pzlText');
    if (input && activeChatPeer !== next) {
      if (input.value) textDrafts.set(activeChatPeer, input.value);
      else textDrafts.delete(activeChatPeer);
      input.value = textDrafts.get(next) || '';
    }
    activeChatPeer = next;
  }
  function openChatThread(peerId) {
    if (!me) return;
    if (peerId !== 'group' && !member(peerId) && !chats.some(m => String(m.from) === String(peerId) || String(m.directTo) === String(peerId))) return toast('Không tìm thấy thành viên trong lịch sử phòng.', 'warning');
    switchThread(peerId === 'group' ? 'group' : canonicalPeerId(peerId || ''));
    if (activeChatPeer === 'group') markGroupChatEntered();
    if (activeChatPeer !== 'group') rememberChatHeadPeer(activeChatPeer);
    restoreChatThreadLocal(activeChatPeer);
    replyDraft = null;
    const root = $('pzl');
    root?.classList.remove('pzl-chat-floating-list');
    $('pzlMessenger')?.classList.add('thread-open');
    const search = $('pzlMessageSearch'); if (search) { search.value=''; messageSearch=''; }
    renderChat();
    markCurrentThreadRead();
  }
  function addChat(m) {
    if (!m || !me) return;
    // Private messages (including media, read receipts and edits) are only visible to sender and recipient.
    if (m.directTo && !isMyMemberId(m.directTo) && !isMyMemberId(m.from)) return;
    // Media chunk handlers run before the normal message de-duplication path.
    // Remember their event IDs so the pull overlap cannot repeatedly rebuild audio/video blobs.
    if (/^(voice_chunk|voice_done|video_chunk|video_done)$/.test(String(m.kind || '')) && Number(m.eventId) > 0) {
      const mediaEventId = Number(m.eventId);
      if (processedMediaEventIds.has(mediaEventId)) return;
      processedMediaEventIds.add(mediaEventId);
      if (processedMediaEventIds.size > 4000) {
        const oldest = processedMediaEventIds.values().next().value;
        processedMediaEventIds.delete(oldest);
      }
    }
    if (m.kind === 'poll_vote') { applyPollVoteEvent(m); return; }
    if (m.kind === 'poll_close') { applyPollCloseEvent(m); return; }
    if (m.kind === 'edit') {
      const target = chats.find(x => x.messageId === String(m.targetMessageId || ''));
      if (target && target.from === m.from && !target.recalled) { target.text = String(m.text || '').slice(0,500); target.edited = true; if(!loadingChatHistory)refreshChatMessage(target); }
      return;
    }
    if (m.kind === 'pin') {
      const target = chats.find(x => x.messageId === String(m.targetMessageId || ''));
      if (target) { target.pinned = m.pinned === true || m.pinned === 'true'; if(!loadingChatHistory)refreshChatMessage(target); }
      return;
    }
    if (m.kind === 'recall') {
      const target = String(m.targetMessageId || ''); if (!target) return;
      recalledChatIds.add(target);
      const old = chats.find(x => x.messageId === target);
      if (old) { old.recalled = true; old.text = ''; old.audio = ''; old.imageData = ''; if (old.audioUrl) { URL.revokeObjectURL(old.audioUrl); voiceObjectUrls.delete(old.audioUrl); old.audioUrl = ''; } if(!loadingChatHistory)refreshChatMessage(old); }
      return;
    }
    if (m.kind === 'reaction') {
      const target = chats.find(x => x.messageId === String(m.targetMessageId || ''));
      if (target) {
        target.reactions = Array.isArray(target.reactions) ? target.reactions : [];
        target.reactions = target.reactions.filter(x => x.from !== m.from);
        target.reactions.push({from:m.from,emoji:m.emoji});
        if(!loadingChatHistory)refreshChatMessage(target);
      }
      return;
    }
    if (m.kind === 'read') {
      const key = `${m.from}|${m.directTo}`;
      chatReadMarkers.set(key, Math.max(Number(chatReadMarkers.get(key)||0), Number(m.readThroughEventId)||0));
      if(!loadingChatHistory)refreshChatReadIndicators();
      return;
    }
    if(m.kind==='voice_chunk') {
      const key=voiceAssemblyKey(m), total=Number(m.total), index=Number(m.index);
      if(!m.voiceId || !Number.isInteger(total)||total<1||total>240||!Number.isInteger(index)||index<0||index>=total||typeof m.audio!=='string'||!m.audio.startsWith('data:audio/'))return;
      let a=voiceAssemblies.get(key); if(!a){a={key,from:m.from,name:String(m.name||'Khách'),directTo:m.directTo||null,total,mime:m.mime||'audio/webm',parts:new Array(total),done:false};voiceAssemblies.set(key,a);}
      if(a.total!==total)return; a.parts[index]=m.audio; addCompletedVoice(a); return;
    }
    if(m.kind==='voice_done') {
      const key=voiceAssemblyKey(m); let a=voiceAssemblies.get(key);
      if(!a){a={key,from:m.from,name:String(m.name||'Khách'),directTo:m.directTo||null,total:Number(m.total),mime:m.mime||'audio/webm',parts:new Array(Number(m.total)),done:true};voiceAssemblies.set(key,a);}
      a.messageId=m.messageId || a.messageId || ''; a.eventId=Number(m.eventId)||a.eventId||0; a.sentAt=m.sentAt || a.sentAt || Date.now(); a.directTo=m.directTo||a.directTo||null; a.replyTo=m.replyTo||a.replyTo||null;
      a.done=true; a.total=Number(m.total)||a.total; addCompletedVoice(a); if(!loadingChatHistory)renderConversations(); return;
    }
    if (m.kind === 'video_chunk') {
      const key = videoAssemblyKey(m), total = Number(m.total), index = Number(m.index);
      if (!m.videoId || !Number.isInteger(total) || total < 1 || total > 24 || !Number.isInteger(index) || index < 0 || index >= total || typeof m.data !== 'string' || !/^data:video\/(mp4|webm|quicktime);base64,/i.test(m.data) || m.data.length > 175000) return;
      let a = videoAssemblies.get(key);
      if (!a) { a = { key, from: m.from, name: String(m.name || 'Khách').slice(0,60), directTo: m.directTo || null, total, mime: m.mime || 'video/mp4', parts: new Array(total), done: false }; videoAssemblies.set(key, a); }
      if (a.total !== total || a.mime !== (m.mime || a.mime)) return;
      a.parts[index] = m.data; addCompletedVideo(a); return;
    }
    if (m.kind === 'video_done') {
      const key = videoAssemblyKey(m); let a = videoAssemblies.get(key);
      if (!a) { const total = Number(m.total); if (!Number.isInteger(total) || total < 1 || total > 24) return; a = { key, from: m.from, name: String(m.name || 'Khách').slice(0,60), directTo: m.directTo || null, total, mime: m.mime || 'video/mp4', parts: new Array(total), done: true }; videoAssemblies.set(key, a); }
      a.messageId = m.messageId || a.messageId || ''; a.eventId = Number(m.eventId) || a.eventId || 0; a.sentAt = m.sentAt || a.sentAt || Date.now(); a.directTo = m.directTo || a.directTo || null; a.total = Number(m.total) || a.total; a.done = true; addCompletedVideo(a); return;
    }
    const eventId = Number(m.eventId) || 0;
    const messageId = String(m.messageId || '');
    // Replace an optimistic row in-place when the committed server event arrives.
    // The clientMessageId is attached by post() to the sender's canonical response.
    const clientMessageId = String(m.clientMessageId || '');
    if (clientMessageId) {
      const pending = chats.find(x => x.pending && x.clientMessageId === clientMessageId);
      if (pending) {
        // A pull/realtime overlap can deliver the canonical row before the RPC
        // response that carries clientMessageId. Merge into that row and remove
        // the temporary bubble instead of leaving two copies on the sender.
        const alreadyCommitted = chats.find(x => x !== pending
          && ((messageId && x.messageId === messageId) || (eventId && Number(x.eventId) === eventId)));
        const target = alreadyCommitted || pending;
        const audio = typeof m.audio === 'string' && m.audio.startsWith('data:audio/') && m.audio.length <= 500000 ? m.audio : '';
        const imageData = typeof m.imageData === 'string' && /^data:image\/(?:webp|jpeg|png);base64,/i.test(m.imageData) && m.imageData.length <= 380000 ? m.imageData : '';
        Object.assign(target, {
          messageId, eventId, clientMessageId, sentAt: m.sentAt || target.sentAt,
          name: String(m.name || target.name || 'Khách').slice(0,60),
          text: String(m.text || '').slice(0,500), audio, imageData,
          from: m.from || target.from, directTo: m.directTo || null,
          replyTo: m.replyTo || target.replyTo || null,
          kind: m.kind || target.kind || 'text', pending: false
        });
        if (alreadyCommitted) chats.splice(chats.indexOf(pending), 1);
        refreshChatMessage(target);
        return;
      }
    }
    // Pull re-reads an overlap window; discard an already-rendered event/message.
    if ((eventId && chats.some(x => Number(x.eventId) === eventId))
      || (messageId && chats.some(x => x.messageId === messageId))) return;
    const audio = typeof m.audio === 'string' && m.audio.startsWith('data:audio/') && m.audio.length <= 500000 ? m.audio : '';
    const imageData = typeof m.imageData === 'string' && /^data:image\/(?:webp|jpeg|png);base64,/i.test(m.imageData) && m.imageData.length <= 380000 ? m.imageData : '';
    const poll = m.kind === 'poll_create' && m.pollId && Array.isArray(m.options) && m.options.length >= 2
      ? { id:String(m.pollId), question:String(m.question || '').slice(0,180),
          options:m.options.slice(0,8).map(option => ({ id:String(option.id || ''), text:String(option.text || '').slice(0,80) })).filter(option => option.id && option.text),
          allowMultiple:m.allowMultiple === true || m.allowMultiple === 'true', creatorId:String(m.from || ''),
          creatorName:String(m.name || 'Thành viên').slice(0,60), votes:Object.create(null), closed:false }
      : null;
    chats.push({ messageId, eventId, sentAt:m.sentAt||Date.now(), name:String(m.name||'Khách').slice(0,60),
      text:poll ? poll.question : String(m.text||'').slice(0,500), audio, imageData, from:m.from, directTo:m.directTo||null,
      replyTo:m.replyTo||null, recalled:recalledChatIds.has(messageId), reactions:[],
      kind:poll ? 'poll_create' : (m.kind||'text'), poll,
      callStatus:String(m.callStatus||''), callVideo:m.callVideo===true, callId:String(m.callId||''),
      durationSeconds:Math.max(0, Number(m.durationSeconds)||0) });
    if (chats.length > 500) { const old=chats.shift(); if(old.audioUrl){URL.revokeObjectURL(old.audioUrl);voiceObjectUrls.delete(old.audioUrl);} if(old.videoUrl){URL.revokeObjectURL(old.videoUrl);videoObjectUrls.delete(old.videoUrl);} }
    if(!loadingChatHistory)appendChatMessage(chats[chats.length-1]);
    if (!loadingChatHistory) notifyIncomingChat(chats[chats.length - 1]);
    if (tab !== 'chat') $('pzlTab-chat')?.classList.add('new');
    else markCurrentThreadRead();
  }
  function findChatPoll(pollId) {
    return chats.find(m => m.poll && String(m.poll.id) === String(pollId));
  }
  function pollEventTime(m) {
    const fromEvent = Number(m?.eventId) || 0;
    if (fromEvent > 0) return fromEvent;
    const sentAt = m?.sentAt;
    return typeof sentAt === 'number' ? sentAt : (Date.parse(sentAt || '') || 0);
  }
  function applyPollVoteEvent(m) {
    const parent = findChatPoll(m.pollId);
    if (!parent || !parent.poll || !m.from) return;
    const stamp = pollEventTime(m);
    const prior = parent.poll.votes[m.from];
    if (prior && pollEventTime(prior) > stamp) return;
    const optionIds = Array.isArray(m.optionIds) ? m.optionIds.map(String) : [];
    const allowed = new Set(parent.poll.options.map(option => String(option.id)));
    if (!optionIds.length || optionIds.some(id => !allowed.has(id))) return;
    parent.poll.votes[m.from] = {
      from: String(m.from), name: String(m.name || 'Thành viên').slice(0,60),
      optionIds, sentAt: m.sentAt || Date.now(), eventId: Number(m.eventId) || 0
    };
    if (!loadingChatHistory) {
      if (chatMessageInActiveThread(parent)) refreshChatMessage(parent);
      else renderConversations();
    }
  }
  function applyPollCloseEvent(m) {
    const parent = findChatPoll(m.pollId);
    if (!parent?.poll) return;
    parent.poll.closed = true;
    parent.poll.closedAt = m.sentAt || Date.now();
    if (!loadingChatHistory) {
      if (chatMessageInActiveThread(parent)) refreshChatMessage(parent);
      else renderConversations();
    }
  }
  function pollCardHtml(message) {
    const poll = message.poll;
    const votes = Object.values(poll.votes || {});
    const voterCount = votes.length;
    const totalSelections = votes.reduce((sum, vote) => sum + (vote.optionIds || []).length, 0);
    const mine = poll.votes?.[String(me?.id)]?.optionIds || [];
    const denominator = poll.allowMultiple ? Math.max(1, totalSelections) : Math.max(1, voterCount);
    const options = poll.options.map(option => {
      const count = votes.filter(vote => (vote.optionIds || []).includes(String(option.id))).length;
      const percent = Math.round(count * 100 / denominator);
      const selected = mine.includes(String(option.id));
      return `<button type="button" class="pzl-poll-choice" data-poll-choice="1" data-poll-id="${h(poll.id)}" data-poll-option-id="${h(option.id)}" aria-pressed="${selected ? 'true' : 'false'}" ${poll.closed ? 'disabled' : ''}><span class="pzl-poll-choice-head"><b>${h(option.text)}</b><strong>${count} · ${percent}%</strong></span><span class="pzl-poll-progress"><i style="width:${percent}%"></i></span></button>`;
    }).join('');
    const isOwner = String(poll.creatorId) === String(me?.id);
    const hasVoted = !!poll.votes?.[String(me?.id)];
    const actions = poll.closed
      ? '<span class="pzl-poll-note">🔒 Bình chọn đã đóng</span>'
      : `<button type="button" class="pzl-poll-submit" data-poll-submit="${h(poll.id)}">${hasVoted ? 'Cập nhật lựa chọn' : 'Gửi bình chọn'}</button>${isOwner ? `<button type="button" class="pzl-poll-close" data-poll-close="${h(poll.id)}">Đóng bình chọn</button>` : ''}`;
    const mode = poll.allowMultiple ? 'Có thể chọn nhiều phương án · Mỗi người một lượt bình chọn' : 'Mỗi người chọn một phương án · Có thể đổi lựa chọn';
    return `<section class="pzl-poll-card" data-poll-card="${h(poll.id)}"><div class="pzl-poll-top"><span>📊 BÌNH CHỌN</span><span>${voterCount} người đã vote</span></div><strong class="pzl-poll-question">${h(poll.question)}</strong><div class="pzl-poll-options">${options}</div><div class="pzl-poll-actions">${actions}</div><div class="pzl-poll-note">${mode}${poll.closed ? ` · Đóng bởi ${h(poll.creatorName || 'người tạo')}` : ''}</div></section>`;
  }
  function openPollComposer() {
    if (!me || activeChatPeer !== 'group') return toast('Chỉ có thể tạo bình chọn trong phòng chung Trà đá Vân Trì.', 'info');
    if (imMuted()) return toast('Bạn đang bị chủ sân khóa chat nên chưa thể tạo bình chọn.', 'error');
    if ($('pzlPollComposer')) return;
    const modal = document.createElement('div');
    modal.id = 'pzlPollComposer';
    modal.innerHTML = `<div class="pzl-poll-dialog" role="dialog" aria-modal="true" aria-labelledby="pzlPollTitle"><h3 id="pzlPollTitle">📊 Tạo bình chọn</h3><p>Đặt câu hỏi và thêm từ 2 đến 8 phương án cho phòng chung.</p><form id="pzlPollForm"><label for="pzlPollQuestion">Câu hỏi</label><input id="pzlPollQuestion" type="text" maxlength="180" placeholder="Ví dụ: Hôm nay mọi người chơi lúc mấy giờ?" required><label>Các phương án</label><div id="pzlPollOptionFields"><div class="pzl-poll-option-field"><input type="text" maxlength="80" placeholder="Phương án 1" required></div><div class="pzl-poll-option-field"><input type="text" maxlength="80" placeholder="Phương án 2" required></div></div><button type="button" class="pzl-poll-add" id="pzlPollAddOption">＋ Thêm phương án</button><label class="pzl-poll-multi"><input id="pzlPollMulti" type="checkbox"> Cho phép chọn nhiều phương án</label><div class="pzl-poll-dialog-actions"><button type="button" class="pzl-poll-cancel" id="pzlPollCancel">Hủy</button><button type="submit" class="pzl-poll-create">Tạo bình chọn</button></div></form></div>`;
    document.body.appendChild(modal);
    const fields = modal.querySelector('#pzlPollOptionFields');
    const addButton = modal.querySelector('#pzlPollAddOption');
    const close = () => modal.remove();
    modal.addEventListener('click', event => {
      if (event.target === modal || event.target.closest('#pzlPollCancel')) close();
      const remove = event.target.closest('[data-poll-remove-option]');
      if (remove) { remove.closest('.pzl-poll-option-field')?.remove(); addButton.disabled = fields.children.length >= 8; }
    });
    addButton.addEventListener('click', () => {
      const count = fields.children.length;
      if (count >= 8) return;
      const row = document.createElement('div'); row.className = 'pzl-poll-option-field';
      row.innerHTML = `<input type="text" maxlength="80" placeholder="Phương án ${count + 1}" required><button type="button" class="pzl-poll-option-remove" data-poll-remove-option="1" aria-label="Xóa phương án">×</button>`;
      fields.appendChild(row); addButton.disabled = fields.children.length >= 8;
      row.querySelector('input')?.focus();
    });
    modal.querySelector('#pzlPollForm').addEventListener('submit', async event => {
      event.preventDefault();
      const question = modal.querySelector('#pzlPollQuestion').value.trim();
      const options = [...fields.querySelectorAll('input')].map(input => input.value.trim());
      if (question.length < 3) return toast('Câu hỏi cần ít nhất 3 ký tự.', 'warning');
      if (options.length < 2 || options.some(option => !option)) return toast('Vui lòng nhập đủ ít nhất 2 phương án.', 'warning');
      if (new Set(options.map(option => option.toLocaleLowerCase('vi'))).size !== options.length) return toast('Các phương án không được trùng nhau.', 'warning');
      const submit = modal.querySelector('button[type="submit"]'); submit.disabled = true; submit.textContent = 'Đang tạo…';
      const ok = await createChatPoll(question, options, modal.querySelector('#pzlPollMulti').checked);
      if (ok) close(); else { submit.disabled = false; submit.textContent = 'Tạo bình chọn'; }
    });
    modal.querySelector('#pzlPollQuestion')?.focus();
  }
  let pollBusy = false;
  async function createChatPoll(question, options, allowMultiple) {
    if (pollBusy || !me || activeChatPeer !== 'group' || imMuted()) return false;
    pollBusy = true;
    try {
      const result = await rpc('pz_room_poll_create', { p_token: me.token, p_question: question, p_options: options, p_allow_multiple: !!allowMultiple });
      if (result?.status !== 'ok') {
        const messages = { muted:'Bạn đang bị khóa chat.', gone:'Phiên sảnh đã hết hạn. Hãy vào lại phòng.', invalid_question:'Câu hỏi phải có từ 3 đến 180 ký tự.', invalid_options:'Cần từ 2 đến 8 phương án, mỗi phương án tối đa 80 ký tự.', duplicate_options:'Các phương án không được trùng nhau.' };
        toast(messages[result?.status] || `Chưa tạo được bình chọn (${result?.status || 'lỗi'}).`, 'error'); return false;
      }
      publishCommittedChatEvent(result); toast('Đã tạo bình chọn trong phòng chung.', 'success'); return true;
    } catch (error) { console.warn('[PEAKZONE poll create]', error); toast(error?.message || 'Chưa tạo được bình chọn.', 'error'); return false; }
    finally { pollBusy = false; }
  }
  function togglePollChoice(button) {
    const card = button.closest('[data-poll-card]');
    if (!card || button.disabled) return;
    const poll = findChatPoll(button.dataset.pollId);
    if (!poll?.poll || poll.poll.closed) return;
    const pressed = button.getAttribute('aria-pressed') === 'true';
    if (!poll.poll.allowMultiple && !pressed) {
      card.querySelectorAll('[data-poll-choice]').forEach(choice => choice.setAttribute('aria-pressed', 'false'));
    }
    button.setAttribute('aria-pressed', pressed ? 'false' : 'true');
  }
  async function submitChatPollVote(pollId) {
    const parent = findChatPoll(pollId);
    const card = document.querySelector(`[data-poll-card="${CSS.escape(String(pollId))}"]`);
    if (!parent?.poll || parent.poll.closed || !card || pollBusy || !me || imMuted()) return;
    const optionIds = [...card.querySelectorAll('[data-poll-choice][aria-pressed="true"]')].map(button => button.dataset.pollOptionId).filter(Boolean);
    if (!optionIds.length) return toast('Hãy chọn ít nhất một phương án.', 'warning');
    if (!parent.poll.allowMultiple && optionIds.length !== 1) return toast('Bình chọn này chỉ cho chọn một phương án.', 'warning');
    pollBusy = true;
    const submit = card.querySelector('[data-poll-submit]'); if (submit) { submit.disabled = true; submit.textContent = 'Đang gửi…'; }
    try {
      const result = await rpc('pz_room_poll_vote', { p_token: me.token, p_poll_id: String(pollId), p_option_ids: optionIds });
      if (result?.status !== 'ok') {
        const messages = { muted:'Bạn đang bị khóa chat.', gone:'Phiên sảnh đã hết hạn. Hãy vào lại phòng.', poll_not_found:'Không tìm thấy bình chọn.', poll_closed:'Bình chọn đã đóng.', invalid_vote:'Lựa chọn không hợp lệ.', single_choice_only:'Bình chọn này chỉ cho chọn một phương án.' };
        toast(messages[result?.status] || `Chưa gửi được bình chọn (${result?.status || 'lỗi'}).`, 'error');
      } else { publishCommittedChatEvent(result); toast('Đã ghi nhận bình chọn của bạn.', 'success'); }
    } catch (error) { console.warn('[PEAKZONE poll vote]', error); toast(error?.message || 'Chưa gửi được bình chọn.', 'error'); }
    finally { pollBusy = false; }
  }
  async function closeChatPoll(pollId) {
    const parent = findChatPoll(pollId);
    if (!parent?.poll || String(parent.poll.creatorId) !== String(me?.id) || parent.poll.closed || pollBusy) return;
    if (!confirm('Đóng bình chọn này? Thành viên sẽ không thể thay đổi lựa chọn sau khi đóng.')) return;
    pollBusy = true;
    try {
      const result = await rpc('pz_room_poll_close', { p_token: me.token, p_poll_id: String(pollId) });
      if (result?.status !== 'ok') toast(result?.status === 'not_poll_owner' ? 'Chỉ người tạo mới được đóng bình chọn.' : `Chưa đóng được bình chọn (${result?.status || 'lỗi'}).`, 'error');
      else { publishCommittedChatEvent(result); toast('Đã đóng bình chọn.', 'success'); }
    } catch (error) { console.warn('[PEAKZONE poll close]', error); toast(error?.message || 'Chưa đóng được bình chọn.', 'error'); }
    finally { pollBusy = false; }
  }

  function chatMessageHtml(m, favorites = favoriteChatMessages(), showGroupTime = true) {
    const mine = isMyMemberId(m.from), ownClass = mine ? ' mine' : '';
    const sticker = /^\[\[PZ_STICKER:([^\]]+)\]\]$/.exec(String(m.text || ''));
    const stickerEmoji = sticker && CHAT_STICKERS.includes(sticker[1]) ? sticker[1] : '';
    const stickerImage = sticker ? CHAT_IMAGE_STICKER_MAP.get(sticker[1]) : null;
    const isStickerMessage = !!(stickerEmoji || stickerImage);
    const body = m.kind === 'call_log' ? `<div style="text-align:center;padding:7px 12px;border:1px solid #64748b55;border-radius:999px;background:#0f172a;color:#cbd5e1;font-size:13px;font-weight:700">${h(m.callStatus === 'declined' ? '📵 Người nhận từ chối' : m.callStatus === 'missed' ? '📞 Gọi nhỡ' : m.text || '📞 Cuộc gọi')}</div>`
      : m.recalled ? '<div class="pzl-chat-recalled">↶ Tin nhắn đã thu hồi</div>'
      : m.poll ? pollCardHtml(m)
      : (stickerImage ? `<div class="pzl-chat-sticker-image"><img src="${h(stickerImage.file)}" alt="${h(stickerImage.label)}" title="${h(stickerImage.label)}" loading="lazy" decoding="async"></div>`
      : stickerEmoji ? `<div class="pzl-chat-sticker" aria-label="Nhãn dán">${h(stickerEmoji)}</div>`
      : m.imageData ? `<img class="pzl-chat-image" src="${h(m.imageData)}" alt="Ảnh được gửi trong chat" loading="lazy">`
      : m.audioUrl ? `<audio controls preload="none" src="${m.audioUrl}"></audio>`
      : m.audio ? `<audio controls preload="none" src="${h(m.audio)}"></audio>`
      : m.videoUrl ? `<video class="pzl-chat-video" controls playsinline preload="metadata" src="${h(m.videoUrl)}"></video>`
      : `<div class="pzl-chat-text">${h(m.text)}</div>`);
    const quote = m.replyTo ? `<div class="pzl-chat-quote"><b>${h(m.replyTo.name || 'Tin nhắn được trả lời')}</b><small>${h(m.replyTo.text || 'Tin nhắn')}</small></div>` : '';
    const reactions = (m.reactions||[]).reduce((acc,x)=>{acc[x.emoji]=(acc[x.emoji]||0)+1;return acc;},{});
    const reactionHtml = Object.entries(reactions).map(([emoji,count])=>`<span class="pzl-reaction-chip">${h(emoji)} ${count}</span>`).join('');
    const canRecall = String(m.from) === String(me.id) && !m.pending && !!m.messageId && !m.recalled;
    const canEdit = String(m.from) === String(me.id) && !m.pending && !m.poll && !m.recalled && !m.imageData && !m.audio && !m.audioUrl && !m.videoUrl && !!String(m.text || '').trim() && !isStickerMessage;
    const favorite = favorites.has(String(m.messageId));
    const readKey = `${m.directTo}|${me.id}`;
    const read = mine && m.directTo && Number(chatReadMarkers.get(readKey)||0)>=Number(m.eventId) ? '<span class="pzl-chat-read">Đã xem</span>' : '';
    const menuKey = String(m.messageId || (m.eventId ? `event-${m.eventId}` : ''));
    const messageMenu = m.kind === 'call_log' ? '' : `<div class="pzl-message-actions"><button type="button" data-chat-reply="${h(m.messageId)}" title="Trả lời" aria-label="Trả lời">↩</button><button type="button" data-chat-react-menu="${h(m.messageId)}" title="Thả cảm xúc" aria-label="Thả cảm xúc">☺</button><button type="button" data-chat-more-menu="${h(menuKey)}" title="Thêm thao tác" aria-label="Thêm thao tác">⋯</button></div><div class="pzl-message-more" data-message-more="${h(menuKey)}"${openChatMoreMessage === menuKey ? '' : ' hidden'}>${canEdit?`<button type="button" data-chat-edit="${h(m.messageId)}">✏️ Sửa tin nhắn</button>`:''}<button type="button" data-chat-copy="${h(m.messageId)}">📋 Sao chép</button><button type="button" data-chat-forward="${h(m.messageId)}">↗ Chuyển tiếp</button><button type="button" data-chat-favorite="${h(m.messageId)}">${favorite?'★ Bỏ quan trọng':'☆ Đánh dấu quan trọng'}</button><button type="button" data-chat-pin="${h(m.messageId)}">${m.pinned?'📌 Bỏ ghim':'📌 Ghim tin nhắn'}</button><button type="button" data-chat-delete="${h(m.messageId)}">🗑 Xóa ở phía tôi</button>${canRecall?`<button type="button" class="danger" data-chat-recall="${h(m.messageId)}">↶ Thu hồi với mọi người</button>`:''}</div><div class="pzl-reaction-menu" data-reaction-menu="${h(m.messageId)}" hidden>${['👍','❤️','😂','😮','😢','👏'].map(e=>`<button type="button" data-chat-reaction="${e}" data-message-id="${h(m.messageId)}" aria-label="Thả ${e}">${e}</button>`).join('')}</div>`;
    const markers = `${m.edited ? '<small class="pzl-chat-edited">· đã sửa</small>' : ''}${m.pinned ? '<small class="pzl-chat-pinned">📌 Đã ghim</small>' : ''}${favorite ? '<small class="pzl-chat-favorite">⭐ Quan trọng</small>' : ''}`;
    const sendState = m.pending ? '<span class="pzl-chat-pending">· Đang gửi…</span>' : '';
    const stateText = `${sendState}${sendState && read ? ' ' : ''}${read}`;
    const senderAvatar = !mine ? window.PZCommunityProfileForMember?.(m.from)?.avatar_url : '';
    const mediaMessage = !!(stickerImage || m.imageData || m.videoUrl);
    const messageKind = m.kind || (m.videoUrl ? 'video' : m.audioUrl || m.audio || m.voice ? 'voice' : m.imageData || stickerImage ? 'image' : 'text');
    const groupTime = showGroupTime ? `<div class="pzl-chat-time pzl-chat-group-time">${h(chatTimeLabel(m.sentAt))}</div>` : '';
    const messageContent = mediaMessage
      ? `<div class="pzl-chat-media-message">${quote}${body}${markers}</div>`
      : `<div class="pzl-chat-bubble">${quote}${body}${markers}</div>`;
    const stateMarkup = (stateText || (mine && m.directTo)) ? `<div class="pzl-chat-state">${stateText}</div>` : '';
    return `<article class="pzl-chat-row${ownClass}" data-message-kind="${h(messageKind)}" data-chat-message-id="${h(m.messageId || '')}" data-chat-client-id="${h(m.clientMessageId || '')}">${!mine ? `<div class="pzl-chat-avatar" data-vt-profile-peer="${h(m.from)}" role="button" tabindex="0" aria-label="Xem hồ sơ ${h(m.name || 'thành viên')}">${senderAvatar ? `<img src="${h(senderAvatar)}" alt="" loading="lazy">` : h(chatInitial(m.name))}</div>` : ''}<div class="pzl-chat-body">${!mine ? `<div class="pzl-chat-sender" data-vt-profile-peer="${h(m.from)}" role="button" tabindex="0">${window.PZVerifiedPhoneHtml({name:m.name,member_id:m.from})}</div>` : ''}${groupTime}${messageContent}${stateMarkup}${reactionHtml ? `<div class="pzl-message-reactions">${reactionHtml}</div>` : ''}${messageMenu}</div></article>`;
  }
  function chatMessageInActiveThread(m) {
    if (activeChatPeer === 'group') return !m.directTo;
    const aliases = contactAliasIds(activeChatPeer);
    return (isMyMemberId(m.from) && aliases.includes(String(m.directTo)))
      || (aliases.includes(String(m.from)) && isMyMemberId(m.directTo));
  }
  function appendChatMessage(m) {
    if (loadingChatHistory || !me || !m) return;
    const box = $('pzlLog');
    if (!box) { renderConversations(); return; }
    const needle = (messageSearch || '').trim().toLocaleLowerCase('vi');
    if (!chatMessageInActiveThread(m) || (needle && !`${m.name} ${m.text}`.toLocaleLowerCase('vi').includes(needle))) {
      renderConversations();
      return;
    }
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 64;
    const empty = box.querySelector('.pzl-chat-empty'); if (empty) empty.remove();
    const day = chatDateKey(m.sentAt);
    const dayNodes = box.querySelectorAll('.pzl-chat-day');
    const lastDay = dayNodes.length ? dayNodes[dayNodes.length - 1].dataset.day : '';
    if (lastDay !== day) box.insertAdjacentHTML('beforeend', `<div class="pzl-chat-day" data-day="${h(day)}"><span>${h(chatDateLabel(m.sentAt))}</span></div>`);
    const visibleThread = currentThreadMessages().filter(item => !needle || `${item.name} ${item.text}`.toLocaleLowerCase('vi').includes(needle));
    const previousMessage = visibleThread.length > 1 ? visibleThread[visibleThread.length - 2] : null;
    box.insertAdjacentHTML('beforeend', chatMessageHtml(m, favoriteChatMessages(), !sameChatMessageGroup(previousMessage, m)));
    if (atBottom) box.scrollTop = box.scrollHeight;
    renderReplyPreview();
    renderConversations();
  }
  function refreshChatMessage(m) {
    if (loadingChatHistory || !m) return;
    const box = $('pzlLog');
    if (!box) { renderConversations(); return; }
    if (!chatMessageInActiveThread(m)) { renderChat(); return; }
    const row = [...box.querySelectorAll('.pzl-chat-row[data-chat-message-id]')]
      .find(el => (m.messageId && el.dataset.chatMessageId === String(m.messageId))
        || (m.clientMessageId && el.dataset.chatClientId === String(m.clientMessageId)));
    if (!row) { renderChat(); return; }
    const oldTop = box.scrollTop;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 64;
    const needle = (messageSearch || '').trim().toLocaleLowerCase('vi');
    const visibleThread = currentThreadMessages().filter(item => !needle || `${item.name} ${item.text}`.toLocaleLowerCase('vi').includes(needle));
    const index = visibleThread.findIndex(item => (m.messageId && item.messageId === m.messageId) || (m.clientMessageId && item.clientMessageId === m.clientMessageId));
    const showGroupTime = index <= 0 || !sameChatMessageGroup(visibleThread[index - 1], m);
    const holder = document.createElement('div'); holder.innerHTML = chatMessageHtml(m, favoriteChatMessages(), showGroupTime);
    const replacement = holder.firstElementChild;
    if (replacement) row.replaceWith(replacement);
    if (atBottom) box.scrollTop = box.scrollHeight; else box.scrollTop = oldTop;
    renderConversations();
  }
  function refreshChatReadIndicators() {
    const box = $('pzlLog'); if (!box || !me) return;
    currentThreadMessages().forEach(m => {
      if (m.from !== me.id || !m.directTo || !m.messageId) return;
      const row = [...box.querySelectorAll('.pzl-chat-row[data-chat-message-id]')]
        .find(el => el.dataset.chatMessageId === String(m.messageId));
      const time = row?.querySelector('.pzl-chat-state');
      if (!time) return;
      const readKey = `${m.directTo}|${me.id}`;
      const isRead = Number(chatReadMarkers.get(readKey)||0) >= Number(m.eventId);
      let badge = time.querySelector('.pzl-chat-read');
      if (isRead && !badge) { badge = document.createElement('span'); badge.className = 'pzl-chat-read'; badge.textContent = 'Đã xem'; time.append(' ', badge); }
      else if (!isRead && badge) badge.remove();
    });
  }
  function renderChat() {
    const box = $('pzlLog'); if (!box || !me) return;
    const live = $('pzlChatLive'), subtitle = $('pzlChatSubtitle');
    const onlineCount = (cache[me.room] || []).filter(e => e && (e.online === true || e.online === 1 || e.online === 'true' || e.online === 't')).length;
    const peer = activeChatPeer === 'group' ? null : member(activeChatPeer);
    const title = peer?.name || (activeChatPeer === 'group' ? 'Phòng Chat Vân Trì' : chatPeerName(activeChatPeer));
    const avatar = $('pzlChatHeaderAvatar'); if (avatar) {
      const src = activeChatPeer === 'group' ? '/assets/icons/peakzone-v3-transparent-192.png' : chatHeadAvatarUrl(peer);
      avatar.innerHTML = src ? `<img src="${h(src)}" alt="" style="width:100%;height:100%;object-fit:contain;border-radius:50%" loading="lazy">` : h(chatInitial(title));
      if (activeChatPeer === 'group') { delete avatar.dataset.vtProfilePeer; avatar.removeAttribute('role'); avatar.removeAttribute('tabindex'); }
      else { avatar.dataset.vtProfilePeer = String(activeChatPeer); avatar.setAttribute('role','button'); avatar.tabIndex = 0; avatar.setAttribute('aria-label',`Xem hồ sơ ${title}`); }
    }
    const titleEl = $('pzlChatHeaderTitle'); if (titleEl) {
      titleEl.innerHTML = window.PZVerifiedPhoneHtml({name:title,member_id:peer?.id});
      if (activeChatPeer === 'group') { delete titleEl.dataset.vtProfilePeer; titleEl.removeAttribute('role'); titleEl.removeAttribute('tabindex'); }
      else { titleEl.dataset.vtProfilePeer = String(activeChatPeer); titleEl.setAttribute('role','button'); titleEl.tabIndex = 0; titleEl.setAttribute('aria-label',`Xem hồ sơ ${title}`); }
    }
    const headerCallActions = $('pzlChatHeaderActions');
    if (headerCallActions) {
      const callPeer = activeChatPeer === 'group' ? null : member(activeChatPeer);
      headerCallActions.hidden = activeChatPeer !== 'group' && (!callPeer || (callPeer.room_code && String(callPeer.room_code) !== String(me.room)));
    }
    if (live) live.textContent = activeChatPeer === 'group' ? `${onlineCount} thành viên · Đang hoạt động` : (chatPeerOnline(activeChatPeer) ? 'Đang online' : 'Không hoạt động');
    if (subtitle) subtitle.textContent = activeChatPeer === 'group' ? 'Kết nối · Giao lưu · Cùng chơi vui' : (member(activeChatPeer)?.former ? 'Tin nhắn riêng tư · Thành viên đã rời phòng; họ xem được khi vào lại PEAKZONE' : 'Tin nhắn riêng tư · Chỉ hai người nhìn thấy');
    const composer = $('pzlText'); if (composer) composer.placeholder = activeChatPeer === 'group' ? 'Nhắn tin cho cả sảnh…' : `Nhắn riêng cho ${title}…`;
    const pollCreateButton = $('pzlPollCreate'); if (pollCreateButton) pollCreateButton.hidden = activeChatPeer !== 'group';
    const messenger = $('pzlMessenger'); if (messenger) messenger.classList.toggle('thread-open', !!messenger.classList.contains('thread-open'));
    const needle = (messageSearch || '').trim().toLocaleLowerCase('vi');
    const threadKey = `${activeChatPeer}|${needle}`;
    const isNewThread = box.dataset.pzRenderedThread !== threadKey;
    const oldTop = box.scrollTop;
    const wasAtBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 64;
    const visibleMessages = currentThreadMessages().filter(m => !needle || `${m.name} ${m.text}`.toLocaleLowerCase('vi').includes(needle));
    let lastDay = '';
    const favorites = favoriteChatMessages();
    let previousMessage = null;
    const markup = visibleMessages.map(m => {
      const day = chatDateKey(m.sentAt);
      let divider = '';
      if (day !== lastDay) { divider = `<div class="pzl-chat-day" data-day="${h(day)}"><span>${h(chatDateLabel(m.sentAt))}</span></div>`; lastDay = day; }
      const showGroupTime = !sameChatMessageGroup(previousMessage, m);
      previousMessage = m;
      return divider + chatMessageHtml(m, favorites, showGroupTime);
    }).join('') || `<div class="pzl-chat-empty"><span>👋</span><b>${needle?'Không tìm thấy tin nhắn':'Chưa có tin nhắn'}</b><small>${needle?'Thử từ khóa khác.':'Hãy gửi lời chào đầu tiên trong cuộc trò chuyện.'}</small></div>`;
    if (box.innerHTML !== markup) box.innerHTML = markup;
    box.dataset.pzRenderedThread = threadKey;
    if (isNewThread || wasAtBottom) box.scrollTop = box.scrollHeight;
    else box.scrollTop = oldTop;
    renderReplyPreview();
    renderConversations();
  }
  async function recallChatMessage(messageId) {
    const msg = chats.find(x => x.messageId === messageId);
    if (!msg || msg.from !== me?.id || msg.recalled) return;
    if (!confirm('Thu hồi tin nhắn này trong cuộc trò chuyện?')) return;
    try {
      const result = await rpc('pz_room_send', { p_token: me.token, p_event: 'chat', p_payload: { kind:'recall', targetMessageId:messageId } });
      if (result?.status === 'ok') { publishCommittedChatEvent(result); toast('Đã thu hồi tin nhắn.', 'success'); }
      else toast(result?.status === 'recall_denied' ? 'Không thể thu hồi tin nhắn này.' : 'Chưa thu hồi được tin nhắn.', 'error');
    } catch (e) { toast('Không thu hồi được tin nhắn: ' + (e?.message || 'lỗi kết nối'), 'error'); }
  }
  async function reactToChatMessage(messageId, emoji) {
    const target = chats.find(x => x.messageId === messageId);
    if (!target || !me || imMuted()) return;
    const prior = (target.reactions || []).filter(item => String(item.from) === String(me.id));
    // Optimistic reaction: show the chosen emoji immediately without waiting for RPC.
    target.reactions = (target.reactions || []).filter(item => String(item.from) !== String(me.id));
    target.reactions.push({ from: me.id, emoji });
    refreshChatMessage(target);
    try {
      const result = await post('chat', { kind:'reaction', targetMessageId:messageId, emoji });
      if (!result) throw new Error('Chưa gửi được cảm xúc.');
    } catch (e) {
      target.reactions = (target.reactions || []).filter(item => String(item.from) !== String(me.id));
      target.reactions.push(...prior);
      refreshChatMessage(target);
      toast(e?.message || 'Chưa gửi được cảm xúc.', 'error');
    }
  }
  function setChatReply(messageId) {
    const msg = chats.find(x => x.messageId === messageId);
    if (!msg || msg.recalled) return;
    replyDraft = msg;
    renderReplyPreview();
    $('pzlText')?.focus();
  }
  async function editChatMessage(messageId) {
    const msg = chats.find(x => x.messageId === messageId);
    if (!msg || msg.from !== me?.id || msg.recalled || !msg.text || msg.imageData || msg.audio) return;
    if (/^\[\[PZ_STICKER:([^\]]+)\]\]$/.test(String(msg.text || ''))) return;
    const next = prompt('Chỉnh sửa nội dung tin nhắn:', msg.text);
    if (next === null) return;
    if (!next.trim() || next.length > 500) return toast('Tin nhắn phải có từ 1 đến 500 ký tự.', 'warning');
    try {
      const result = await rpc('pz_room_message_action', { p_token: me.token, p_action: 'edit', p_message_id: messageId, p_value: next.trim() });
      if (result?.status === 'ok') { publishCommittedChatEvent(result); toast('Đã sửa tin nhắn.', 'success'); }
      else toast(`Chưa sửa được tin nhắn (${result?.status || 'lỗi'}).`, 'error');
    } catch (e) { toast(e?.message || 'Không sửa được tin nhắn.', 'error'); }
  }
  async function pinChatMessage(messageId) {
    const msg = chats.find(x => x.messageId === messageId); if (!msg || !me) return;
    try {
      const result = await rpc('pz_room_message_action', { p_token: me.token, p_action: 'pin', p_message_id: messageId, p_value: msg.pinned ? 'false' : 'true' });
      if (result?.status === 'ok') { publishCommittedChatEvent(result); toast(msg.pinned ? 'Đã bỏ ghim.' : 'Đã ghim tin nhắn.', 'success'); }
      else toast(`Chưa ghim được tin nhắn (${result?.status || 'lỗi'}).`, 'error');
    } catch (e) { toast(e?.message || 'Không ghim được tin nhắn.', 'error'); }
  }
  async function copyChatMessage(messageId) {
    const msg = chats.find(x => x.messageId === messageId); if (!msg) return;
    const sticker = /^\[\[PZ_STICKER:([^\]]+)\]\]$/.exec(String(msg.text || ''));
    const stickerImage = sticker ? CHAT_IMAGE_STICKER_MAP.get(sticker[1]) : null;
    const text = (stickerImage ? `Nhãn dán: ${stickerImage.label}` : (sticker && CHAT_STICKERS.includes(sticker[1]) ? sticker[1] : msg.text)) || (msg.imageData ? '[Hình ảnh]' : (msg.audio || msg.audioUrl ? '[Tin nhắn thoại]' : ''));
    try { await navigator.clipboard.writeText(text); toast('Đã sao chép nội dung.', 'success'); }
    catch (_) { prompt('Sao chép nội dung tin nhắn:', text); }
  }
  async function forwardChatMessage(messageId) {
    const msg = chats.find(x => x.messageId === messageId); if (!msg || msg.recalled) return;
    if (msg.imageData || msg.audio || msg.audioUrl) return toast('Chuyển tiếp ảnh và tin thoại sẽ được bổ sung cùng hệ thống lưu tệp. Hiện có thể chuyển tiếp tin nhắn văn bản.', 'info');
    const options = ['Trà đá Vân Trì', ...(cache[me.room] || []).filter(x => x.id && x.id !== me.id).map(x => x.name || x.id)];
    const entered = prompt('Chuyển tiếp đến cuộc trò chuyện nào? Nhập đúng tên:\n' + options.join('\n'));
    if (!entered) return;
    const target = entered.trim() === 'Trà đá Vân Trì' ? 'group' : (cache[me.room] || []).find(x => x.id !== me.id && String(x.name || '').trim() === entered.trim())?.id;
    if (!target) return toast('Không tìm thấy cuộc trò chuyện đích.', 'warning');
    const sticker = /^\[\[PZ_STICKER:([^\]]+)\]\]$/.exec(String(msg.text || ''));
    const isKnownSticker = !!(sticker && (CHAT_STICKERS.includes(sticker[1]) || CHAT_IMAGE_STICKER_MAP.has(sticker[1])));
    const text = isKnownSticker ? msg.text : `↗ Đã chuyển tiếp: ${String(msg.text || '').slice(0,430)}`;
    try { const ok=await sendChatPayload({ text }, target, null); if(ok) toast('Đã chuyển tiếp tin nhắn.', 'success'); else toast('Chưa chuyển tiếp được tin nhắn.','error'); }
    catch (e) { toast(e?.message || 'Không chuyển tiếp được.', 'error'); }
  }
  function deleteChatMessageLocal(messageId) {
    const msg = chats.find(x => x.messageId === messageId); if (!msg) return;
    if (!confirm('Xóa tin nhắn này khỏi cuộc trò chuyện trên thiết bị của bạn? Người khác vẫn có thể nhìn thấy tin nhắn.')) return;
    hiddenChatMessage(messageId); renderChat(); toast('Đã ẩn tin nhắn trên thiết bị này.', 'success');
  }
  function deleteChatThreadLocal(peerId) {
    const label = peerId === 'group' ? 'Trà đá Vân Trì' : chatPeerName(peerId);
    if (!confirm(`Xóa cuộc trò chuyện với ${label} khỏi thiết bị này? Tin nhắn trên máy người khác không bị xóa.`)) return;
    hideChatThreadLocal(peerId);
    if (activeChatPeer === peerId) { switchThread('group'); replyDraft = null; }
    renderChat(); toast('Đã xóa cuộc trò chuyện khỏi danh sách trên thiết bị này.', 'success');
  }
  function sendChatSticker(stickerId) {
    const id = String(stickerId || '');
    if (!CHAT_STICKERS.includes(id) && !CHAT_IMAGE_STICKER_MAP.has(id)) return;
    $('pzlStickerPicker').hidden = true;
    sendChatPayload({ text: `[[PZ_STICKER:${id}]]` }, activeChatPeer, null)
      .then(ok => { if (ok) toast('Đã gửi nhãn dán.', 'success'); })
      .catch(e => toast(e?.message || 'Không gửi được nhãn dán.', 'error'));
  }
  function selectChatStickerCategory(category) {
    const picker = $('pzlStickerPicker');
    if (!picker) return;
    picker.querySelectorAll('[data-chat-sticker-category]').forEach(button => {
      const active = button.dataset.chatStickerCategory === category;
      button.classList.toggle('active', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    const imageGrid = $('pzlStickerImageGrid');
    const emojiGrid = $('pzlStickerEmojiGrid');
    const showEmoji = category === 'emoji';
    if (imageGrid) imageGrid.hidden = showEmoji;
    if (emojiGrid) emojiGrid.hidden = !showEmoji;
    picker.querySelectorAll('.pzl-sticker-item').forEach(button => {
      const itemCategory = button.dataset.stickerCategory || '';
      const visible = category === 'all'
        || (category === 'pickleball' && itemCategory.startsWith('pickleball-'))
        || itemCategory === category;
      button.hidden = !visible;
    });
  }
  function insertChatEmoji(emoji) {
    const input = $('pzlText'); if (!input) return;
    const start = input.selectionStart ?? input.value.length, end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0,start) + emoji + input.value.slice(end);
    input.focus(); input.setSelectionRange(start+emoji.length,start+emoji.length);
    $('pzlEmojiPicker').hidden = true;
  }
  function chatEnvelope(payload, recipient=activeChatPeer, reply=replyDraft) {
    const out = Object.assign({}, payload);
    if (recipient && recipient !== 'group') out.directTo = recipient;
    else delete out.directTo;
    if (reply?.messageId && !out.replyToId) out.replyToId = reply.messageId;
    return out;
  }
  const CHAT_TOOL_SVGS = {
    more: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="5" cy="12" r="1.8" fill="currentColor"/><circle cx="12" cy="12" r="1.8" fill="currentColor"/><circle cx="19" cy="12" r="1.8" fill="currentColor"/></svg>',
    image: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.6"/><path d="m4.5 17 5-5 3.2 3 2.2-2 4.6 4.5"/><path d="M18.5 3v5M16 5.5h5"/></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="2.8" width="6" height="12" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="6" y="6" width="12" height="12" rx="2" fill="currentColor" stroke="none"/></svg>',
    replay: '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M20 7v5h-5M4.8 10a7.5 7.5 0 0 1 13-2L20 12M4 17v-5h5M19.2 14a7.5 7.5 0 0 1-13 2L4 12"/></svg>'
  };
  function setVoiceButtonState(state = 'idle', label = '') {
    const button = $('pzlVoice');
    if (!button) return;
    const icon = state === 'recording' ? CHAT_TOOL_SVGS.stop : state === 'draft' ? CHAT_TOOL_SVGS.replay : CHAT_TOOL_SVGS.mic;
    const text = label || (state === 'recording' ? 'Dừng' : state === 'draft' ? 'Ghi lại' : 'Thoại');
    button.innerHTML = `${icon}<span class="pzl-chat-tool-label">${text}</span>`;
    button.dataset.voiceState = state;
    button.setAttribute('aria-label', state === 'recording' ? 'Dừng ghi âm' : state === 'draft' ? 'Ghi âm lại' : 'Ghi tin nhắn thoại');
    button.title = state === 'recording' ? 'Chạm để dừng ghi âm' : state === 'draft' ? 'Ghi âm lại' : 'Ghi tin nhắn thoại';
    button.setAttribute('aria-pressed', state === 'recording' ? 'true' : 'false');
  }

  function renderVoicePreview() {
    const box=$('pzlVoicePreview'); if(!box)return;
    if(!voiceDraftBlob){box.hidden=true;box.innerHTML='';return;}
    if(!voiceDraftUrl)voiceDraftUrl=URL.createObjectURL(voiceDraftBlob);
    box.hidden=false;
    box.innerHTML=`<div class="pzl-voice-preview-card"><b>🎧 Nghe lại tin thoại trước khi gửi</b><audio controls preload="metadata" src="${voiceDraftUrl}"></audio><div><button type="button" data-voice-send class="go">Gửi tin thoại</button><button type="button" data-voice-retake>Ghi lại</button><button type="button" data-voice-cancel class="bad">Hủy</button></div><small>Tin thoại chỉ được gửi sau khi bạn bấm “Gửi tin thoại”.</small></div>`;
  }
  function clearVoiceDraft(){
    if(voiceDraftUrl){URL.revokeObjectURL(voiceDraftUrl);voiceDraftUrl='';}
    voiceDraftBlob=null;voiceDraftParts=[];voiceDraftRecipient='group';voiceDraftReply=null;
    renderVoicePreview();
  }
  function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=()=>reject(r.error||new Error('Không đọc được dữ liệu ghi âm.'));r.readAsDataURL(blob);});}
  function pickVoiceMimeType() {
    const Recorder = window.MediaRecorder;
    if (typeof Recorder === 'undefined' || typeof Recorder.isTypeSupported !== 'function') return '';
    const ios = /iPad|iPhone|iPod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const candidates = ios
      ? ['audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/webm;codecs=opus','audio/webm']
      : ['audio/webm;codecs=opus','audio/mp4;codecs=mp4a.40.2','audio/mp4','audio/ogg;codecs=opus','audio/webm'];
    return candidates.find(type => { try { return Recorder.isTypeSupported(type); } catch (_) { return false; } }) || '';
  }
  // SQL42 accepts canonical audio MIME types only. Browsers may report codec parameters
  // (for example audio/webm;codecs=opus); keep the Blob bytes but send a normalized type.
  function normalizeVoiceMime(type) {
    const base = String(type || '').split(';', 1)[0].trim().toLowerCase();
    return /^audio\/(webm|mp4|ogg|wav|mpeg|aac|3gpp|x-wav)$/.test(base)
      ? (base === 'audio/x-wav' ? 'audio/wav' : base)
      : 'audio/webm';
  }
  function encodeVoiceWav(buffers, sampleRate, targetRate = 16000) {
    const total = buffers.reduce((n, b) => n + b.length, 0);
    if (!total) throw new Error('Micro chưa thu được âm thanh.');
    const joined = new Float32Array(total); let offset = 0;
    buffers.forEach(buffer => { joined.set(buffer, offset); offset += buffer.length; });
    const ratio = sampleRate / targetRate, outLength = Math.max(1, Math.floor(joined.length / ratio));
    const pcm = new DataView(new ArrayBuffer(44 + outLength * 2));
    const write = (at, text) => { for (let i = 0; i < text.length; i++) pcm.setUint8(at + i, text.charCodeAt(i)); };
    write(0,'RIFF'); pcm.setUint32(4,36 + outLength * 2,true); write(8,'WAVE'); write(12,'fmt ');
    pcm.setUint32(16,16,true); pcm.setUint16(20,1,true); pcm.setUint16(22,1,true);
    pcm.setUint32(24,targetRate,true); pcm.setUint32(28,targetRate*2,true); pcm.setUint16(32,2,true); pcm.setUint16(34,16,true);
    write(36,'data'); pcm.setUint32(40,outLength*2,true);
    for (let i=0;i<outLength;i++) {
      const a=Math.floor(i*ratio), b=Math.min(joined.length,Math.floor((i+1)*ratio)); let sum=0,count=0;
      for(let j=a;j<Math.max(a+1,b);j++){sum+=joined[Math.min(j,joined.length-1)]||0;count++;}
      const sample=Math.max(-1,Math.min(1,sum/Math.max(1,count)));
      pcm.setInt16(44+i*2,sample<0?sample*0x8000:sample*0x7fff,true);
    }
    return new Blob([pcm.buffer],{type:'audio/wav'});
  }
  function voiceRecordingActive() { return voiceFallbackRecording || voiceRecorder?.state === 'recording'; }
  function startPcmVoiceFallback() {
    const Ctx=window.AudioContext||window.webkitAudioContext;
    if(!Ctx) throw new Error('Trình duyệt này chưa hỗ trợ ghi âm. Hãy cập nhật Safari hoặc Chrome.');
    voiceAudioContext=new Ctx();
    if(voiceAudioContext.state==='suspended') voiceAudioContext.resume().catch(()=>{});
    voiceSource=voiceAudioContext.createMediaStreamSource(voiceStream);
    voiceProcessor=voiceAudioContext.createScriptProcessor(4096,1,1);
    const mute=voiceAudioContext.createGain(); mute.gain.value=0;
    voicePcmBuffers=[]; voiceFallbackRecording=true;
    voiceProcessor.onaudioprocess=event=>{
      if(!voiceFallbackRecording)return;
      const input=event.inputBuffer.getChannelData(0);
      voicePcmBuffers.push(new Float32Array(input));
      if((Date.now()-voiceStartedAt)>120000) finishVoiceRecording();
    };
    voiceSource.connect(voiceProcessor); voiceProcessor.connect(mute); mute.connect(voiceAudioContext.destination);
    voiceMime='audio/wav';
  }
  async function finishPcmVoiceRecording() {
    if(!voiceFallbackRecording)return;
    voiceFallbackRecording=false;
    const buffers=voicePcmBuffers.slice(), rate=voiceAudioContext?.sampleRate||44100;
    try{voiceProcessor?.disconnect();voiceSource?.disconnect();}catch(_){}
    voiceProcessor=voiceSource=null;
    voiceStream?.getTracks().forEach(t=>t.stop()); voiceStream=null;
    if(voiceAudioContext){try{await voiceAudioContext.close();}catch(_){}voiceAudioContext=null;}
    voicePcmBuffers=[];
    try {
      const blob=encodeVoiceWav(buffers,rate,16000);
      if(!blob.size)throw new Error('Không thu được âm thanh.');
      voiceMime='audio/wav';voiceDraftBlob=blob;voiceDraftParts=splitVoiceBlob(blob);renderVoicePreview();setVoiceButtonState('draft');
    } catch(e){toast(e?.message||'Không tạo được tin thoại.','error');setVoiceButtonState('idle');}
  }
  function splitVoiceBlob(blob, maxBytes = 180 * 1024) {
    const pieces = [];
    for (let offset = 0; offset < blob.size; offset += maxBytes) {
      pieces.push(blob.slice(offset, Math.min(blob.size, offset + maxBytes), voiceMime || blob.type || 'audio/webm'));
    }
    return pieces;
  }
  async function sendVoiceDraft(){
    if(!me||!voiceDraftParts.length||chatSending||imMuted())return;
    const parts=voiceDraftParts.filter(x=>x&&x.size>0);
    if(!parts.length)return toast('Không có dữ liệu ghi âm. Hãy ghi lại tin thoại.','error');
    const voiceId=(window.crypto?.randomUUID?.()||('voice_'+Date.now()+'_'+Math.random().toString(36).slice(2,10)));
    chatSending=true;const btn=$('pzlVoice');if(btn)btn.disabled=true;
    const preview=$('pzlVoicePreview'); if(preview)preview.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{
      for(let i=0;i<parts.length;i++){
        const audio=await blobToDataUrl(parts[i]);
        if(audio.length>450000)throw new Error('Đoạn ghi âm vượt giới hạn tải lên. Hãy ghi ngắn hơn.');
        const ok=await post('chat',chatEnvelope({kind:'voice_chunk',voiceId,index:i,total:parts.length,mime:voiceMime,audio},voiceDraftRecipient,voiceDraftReply));
        if(!ok)throw new Error('Máy chủ từ chối một đoạn ghi âm.');
        if(preview){const status=preview.querySelector('small');if(status)status.textContent=`Đang gửi đoạn ${i+1}/${parts.length}…`;}
      }
      const done=await post('chat',chatEnvelope({kind:'voice_done',voiceId,total:parts.length,mime:voiceMime},voiceDraftRecipient,voiceDraftReply));
      if(!done)throw new Error('Không xác nhận được tin thoại hoàn chỉnh.');
      if (voiceDraftReply && replyDraft?.messageId===voiceDraftReply.messageId) { replyDraft=null; renderReplyPreview(); }
      clearVoiceDraft();toast('Đã gửi tin thoại.','success');
    }catch(e){
      console.warn('[PeakZone voice send]',e);
      toast(e?.message||'Không gửi được tin thoại. Kiểm tra mạng rồi thử lại.','error');
      if(preview)preview.querySelectorAll('button').forEach(b=>b.disabled=false);
    }
    finally{chatSending=false;if(btn)btn.disabled=imMuted();if(btn)setVoiceButtonState(voiceDraftBlob ? 'draft' : 'idle');}
  }
  function finishVoiceRecording(){
    if(voiceTimer){clearInterval(voiceTimer);voiceTimer=null;}
    if(voiceFallbackRecording){finishPcmVoiceRecording();return;}
    const rec=voiceRecorder; if(!rec)return;
    if(rec.state==='recording')rec.stop();
  }
  function voicePermissionMessage(error) {
    if (!window.isSecureContext) return 'Ghi âm chỉ hoạt động trên HTTPS. Hãy mở website bằng đường dẫn https://.';
    if (error?.name === 'NotAllowedError' || error?.name === 'PermissionDeniedError') return 'Bạn chưa cấp quyền micro cho trình duyệt. Hãy mở cài đặt trang và cho phép Microphone.';
    if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') return 'Điện thoại không tìm thấy micro khả dụng.';
    if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') return 'Micro đang được ứng dụng khác sử dụng. Hãy đóng ứng dụng đó rồi thử lại.';
    return 'Không mở được micro: ' + String(error?.message || 'hãy kiểm tra quyền micro và thử lại.');
  }
  async function startVoiceMessage() {
    if (!me || chatSending || imMuted() || voiceRecordingActive()) return;
    if (!window.isSecureContext) return toast('Ghi âm cần trang HTTPS. Hãy mở website bằng https://.', 'error');
    if (!navigator.mediaDevices?.getUserMedia) return toast('Trình duyệt chưa cấp quyền ghi âm. Hãy cập nhật Chrome hoặc Safari.', 'error');
    clearVoiceDraft();
    voiceDraftRecipient = activeChatPeer; voiceDraftReply = replyDraft;
    try {
      // Request microphone only after the user taps the voice button.
      voiceStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      voiceChunks = [];
      const Recorder=window.MediaRecorder;
      if (typeof Recorder === 'function') {
        const preferredMime = pickVoiceMimeType();
        const recorderOptions = { audioBitsPerSecond: 32000 };
        if (preferredMime) recorderOptions.mimeType = preferredMime;
        try { voiceRecorder = new Recorder(voiceStream, recorderOptions); }
        catch (_) { try { voiceRecorder = new Recorder(voiceStream); } catch (err) { voiceRecorder = null; } }
      }
      voiceStartedAt=Date.now();
      if (voiceRecorder) {
        voiceMime = normalizeVoiceMime(voiceRecorder.mimeType || pickVoiceMimeType() || 'audio/webm');
        voiceRecorder.ondataavailable = e => { if (e.data?.size) voiceChunks.push(e.data); };
        voiceRecorder.onerror = e => {
          console.warn('[PeakZone voice recorder]', e.error || e);
          toast('Ghi âm bị gián đoạn. Hãy thử ghi lại.', 'error');
          try { if (voiceRecorder?.state === 'recording') voiceRecorder.stop(); } catch (_) {}
        };
        voiceRecorder.onstop = () => {
          try {
            const parts=voiceChunks.filter(x=>x&&x.size>0);
            const actualType = voiceRecorder?.mimeType || parts.find(x=>x.type)?.type || voiceMime || 'audio/webm';
            voiceMime = normalizeVoiceMime(actualType);
            // Re-wrap with canonical MIME so FileReader produces data:audio/<type>;base64,
            // which matches the strict, safe validation in database/42_peakzone_chat_media_calls.sql.
            const blob = new Blob(parts, { type: voiceMime });
            if (!blob.size) {toast('Micro không thu được âm thanh. Hãy kiểm tra quyền micro.','error');return;}
            voiceDraftBlob=blob; voiceDraftParts=splitVoiceBlob(blob); renderVoicePreview(); setVoiceButtonState('draft');
          } catch (e) { console.warn('[PeakZone voice finalize]',e); toast('Không tạo được bản nghe thử.','error'); }
          finally {
            voiceStream?.getTracks().forEach(t => t.stop()); voiceStream = null; voiceRecorder = null; voiceChunks = [];
            setVoiceButtonState(voiceDraftBlob ? 'draft' : 'idle');
          }
        };
        try {
          voiceRecorder.start(1000);
        } catch (startError) {
          console.warn('[PeakZone MediaRecorder start; PCM fallback]', startError);
          try { voiceRecorder.ondataavailable = null; } catch (_) {}
          voiceRecorder = null;
          voiceChunks = [];
          startPcmVoiceFallback();
        }
      } else {
        startPcmVoiceFallback();
      }
      const btn=$('pzlVoice'); if(btn)setVoiceButtonState('recording', 'Dừng');
      if(voiceTimer)clearInterval(voiceTimer);
      voiceTimer=setInterval(()=>{if(!voiceRecordingActive())return;const sec=Math.floor((Date.now()-voiceStartedAt)/1000);const b=$('pzlVoice');if(b)setVoiceButtonState('recording', `Dừng ${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')}`);if(sec>=120){finishVoiceRecording();toast('Tin thoại đã đạt giới hạn 2 phút. Bạn có thể nghe lại rồi gửi.','info');}},500);
    } catch (e) {
      voiceStream?.getTracks().forEach(t => t.stop()); voiceStream = null; voiceRecorder = null; voiceChunks = [];
      voiceFallbackRecording=false; setVoiceButtonState('idle');
      toast(voicePermissionMessage(e), 'error');
    }
  }
  async function prepareChatImage(file) {
    if (!file || !String(file.type || '').startsWith('image/')) throw new Error('Chọn một tệp ảnh hợp lệ.');
    if (file.size > 12 * 1024 * 1024) throw new Error('Ảnh gốc quá lớn (tối đa 12 MB).');
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image(); el.onload = () => resolve(el); el.onerror = () => reject(new Error('Trình duyệt không đọc được ảnh này.')); el.src = url;
      });
      let scale = Math.min(1, 1280 / img.naturalWidth, 1280 / img.naturalHeight);
      const canvas = document.createElement('canvas');
      let blob = null;
      for (const attempt of [{max:1280,quality:0.76},{max:1024,quality:0.68},{max:850,quality:0.62}]) {
        scale = Math.min(1, attempt.max / img.naturalWidth, attempt.max / img.naturalHeight);
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d', { alpha:false });
        if (!ctx) throw new Error('Không thể xử lý ảnh trên trình duyệt này.');
        ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', attempt.quality));
        if (!blob) blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', attempt.quality));
        if (blob && blob.size <= 250000) break;
      }
      if (!blob || blob.size > 275000) throw new Error('Ảnh vẫn quá lớn sau khi nén. Hãy chọn ảnh khác.');
      const imageData = await blobToDataUrl(blob);
      if (imageData.length > 380000) throw new Error('Ảnh vượt giới hạn gửi của sảnh. Hãy chọn ảnh nhỏ hơn.');
      const inferredMime = imageData.match(/^data:(image\/(?:webp|jpeg|png));base64,/i)?.[1] || blob.type || 'image/jpeg';
      return { kind:'image', mime:inferredMime, imageData };
    } finally { URL.revokeObjectURL(url); }
  }
  async function sendChatVideo(file) {
    if (!me || chatSending || imMuted()) return;
    if (!file || !String(file.type || '').startsWith('video/')) throw new Error('Chọn một video hợp lệ.');
    if (file.size > 2.5 * 1024 * 1024) throw new Error('Video tối đa 2,5 MB để gửi ổn định trên điện thoại.');
    let mime = String(file.type || '').toLowerCase();
    if (mime === 'video/x-m4v' || mime === 'video/m4v') mime = 'video/mp4';
    if (!['video/mp4','video/webm','video/quicktime'].includes(mime)) throw new Error('Định dạng được hỗ trợ: MP4, WebM hoặc MOV.');
    const previewUrl = URL.createObjectURL(file);
    try {
      const duration = await new Promise((resolve, reject) => {
        const v = document.createElement('video'); v.preload = 'metadata'; v.muted = true;
        v.onloadedmetadata = () => { const d = Number(v.duration); URL.revokeObjectURL(previewUrl); (Number.isFinite(d) && d > 0) ? resolve(d) : reject(new Error('Không đọc được thời lượng video.')); };
        v.onerror = () => { URL.revokeObjectURL(previewUrl); reject(new Error('Điện thoại không đọc được video này.')); };
        v.src = previewUrl;
      });
      if (duration > 20) throw new Error('Video tối đa 20 giây.');
      const videoId = (window.crypto?.randomUUID?.() || ('video_' + Date.now() + '_' + Math.random().toString(36).slice(2,10))).replace(/[^A-Za-z0-9_-]/g,'_');
      const chunkBytes = 110 * 1024, parts = [];
      for (let offset = 0; offset < file.size; offset += chunkBytes) parts.push(file.slice(offset, Math.min(file.size, offset + chunkBytes), mime));
      if (!parts.length || parts.length > 24) throw new Error('Video vượt quá số đoạn cho phép.');
      const recipient = activeChatPeer, reply = replyDraft;
      const pick = $('pzlVideoPick'); if (pick) pick.disabled = true;
      const more = $('pzlMoreToggle'); if (more) more.disabled = true;
      chatSending = true;
      try {
        for (let index = 0; index < parts.length; index++) {
          const data = await blobToDataUrl(parts[index]);
          const ok = await post('chat', chatEnvelope({ kind:'video_chunk', videoId, index, total:parts.length, mime, data }, recipient, reply));
          if (!ok) throw new Error('Máy chủ không nhận được một phần video.');
          toast(`Đang gửi video ${index + 1}/${parts.length}…`, 'info');
        }
        const done = await post('chat', chatEnvelope({ kind:'video_done', videoId, total:parts.length, mime }, recipient, reply));
        if (!done) throw new Error('Máy chủ chưa xác nhận video hoàn chỉnh.');
        if (reply && replyDraft?.messageId === reply.messageId) { replyDraft = null; renderReplyPreview(); }
        toast('Đã gửi video.', 'success');
      } finally { chatSending = false; if (pick) pick.disabled = imMuted(); if (more) more.disabled = false; }
    } finally { if (document.activeElement?.tagName !== 'VIDEO') URL.revokeObjectURL(previewUrl); const input = $('pzlVideoFile'); if (input) input.value = ''; }
  }

  async function sendChatImage(file) {
    if (!me || chatSending || imMuted()) return;
    const recipient = activeChatPeer, reply = replyDraft;
    const pick = $('pzlImagePick'); if (pick) pick.disabled = true;
    try {
      const payload = await prepareChatImage(file);
      const ok = await sendChatPayload(payload, recipient, reply);
      if (ok) toast(recipient === 'group' ? 'Đã gửi ảnh vào Trà đá Vân Trì.' : `Đã gửi ảnh riêng cho ${chatPeerName(recipient)}.`, 'success');
      else toast('Chưa gửi được ảnh. Hãy thử lại.', 'error');
    } catch (e) { toast(e?.message || 'Không gửi được ảnh.', 'error'); }
    finally { if (pick) pick.disabled = imMuted(); const input = $('pzlImageFile'); if (input) input.value = ''; }
  }

  function addOptimisticChatMessage(payload, recipient, reply, clientMessageId) {
    const kind = payload.kind || 'text';
    const hasText = typeof payload.text === 'string' && payload.text.trim();
    const hasImage = typeof payload.imageData === 'string' && payload.imageData.startsWith('data:image/');
    if (!hasText && !hasImage) return null;
    const message = {
      messageId: `pending-${clientMessageId}`, clientMessageId, eventId: 0,
      sentAt: new Date().toISOString(), name: myName(), from: me.id,
      directTo: recipient && recipient !== 'group' ? recipient : null,
      replyTo: reply ? { name: reply.name || 'Tin nhắn được trả lời', text: reply.text || 'Tin nhắn' } : null,
      kind, text: String(payload.text || '').slice(0,500),
      imageData: hasImage ? payload.imageData : '', pending: true, reactions: []
    };
    chats.push(message);
    appendChatMessage(message);
    return message;
  }
  function removeOptimisticChatMessage(clientMessageId) {
    const index = chats.findIndex(m => m.pending && m.clientMessageId === clientMessageId);
    if (index >= 0) chats.splice(index, 1);
    const row = $('pzlLog')?.querySelector(`[data-chat-client-id="${CSS.escape(clientMessageId)}"]`);
    row?.remove();
    if (!$('pzlLog')?.querySelector('.pzl-chat-row')) renderChat();
    renderConversations();
  }
  async function sendChatPayload(payload, recipient=activeChatPeer, reply=replyDraft) {
    if (chatSending || !me || imMuted()) return false;
    chatSending = true;
    const sendBtn = $('pzlSend'), voiceBtn = $('pzlVoice'), imageBtn = $('pzlImagePick');
    if (sendBtn) sendBtn.disabled = true;
    if (voiceBtn) voiceBtn.disabled = true;
    if (imageBtn) imageBtn.disabled = true;
    const clientMessageId = `cm_${window.crypto?.randomUUID?.() || `${Date.now()}_${Math.random().toString(36).slice(2,10)}`}`;
    const outgoing = chatEnvelope(payload, recipient, reply);
    outgoing.clientMessageId = clientMessageId;
    const optimistic = addOptimisticChatMessage(outgoing, recipient, reply, clientMessageId);
    try {
      const ok = await post('chat', outgoing);
      if (!ok && optimistic) removeOptimisticChatMessage(clientMessageId);
      if (ok) { if (reply?.messageId && replyDraft?.messageId===reply.messageId) { replyDraft=null; renderReplyPreview(); } }
      return ok;
    } catch (error) {
      if (optimistic) removeOptimisticChatMessage(clientMessageId);
      throw error;
    } finally {
      chatSending = false;
      if (sendBtn) sendBtn.disabled = imMuted();
      if (voiceBtn) voiceBtn.disabled = imMuted();
      if (imageBtn) imageBtn.disabled = imMuted();
    }
  }

  /* ---------- Cờ vua / cờ tướng ---------- */
  let game = null, invite = null, pick = -1;
  const GLYPH = {
    chess: { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' },
    xiangqi: { K: '帥', A: '仕', E: '相', H: '傌', R: '俥', C: '炮', P: '兵', k: '將', a: '士', e: '象', h: '馬', r: '車', c: '砲', p: '卒' }
  };
  const KIND = { chess: 'Cờ vua', xiangqi: 'Cờ tướng' };
  const newGame = (kind, gid, foe, foeName, white) => {
    const s = G[kind].start();
    const counts = Object.create(null);
    if (kind === 'chess') counts[G.chess.positionKey(s)] = 1;
    return { kind, gid, foe, foeName, white, moves: [], s, over: null, positionCounts: counts };
  };
  function play(mv) {                          // chỉ nhận nước đi hợp lệ
    const g = G[game.kind];
    const m = !game.over && g.legal(game.s).find(x => x.from === mv.from && x.to === mv.to && (x.promo || '') === (mv.promo || ''));
    if (!m) return false;
    game.s = g.apply(game.s, m);
    game.moves.push({ from: m.from, to: m.to, promo: m.promo });
    if (game.kind === 'chess') {
      const key = g.positionKey(game.s);
      game.positionCounts[key] = (game.positionCounts[key] || 0) + 1;
      game.over = g.result(game.s, game.positionCounts);
    } else game.over = g.result(game.s);
    pick = -1; return true;
  }
  function onGame(m) {
    if (!me || m.to !== me.id) return;
    if (m.type === 'invite' && G[m.kind]) {
      if (game && !game.over) return send('g', { type: 'decline', to: m.from, gid: m.gid });
      invite = m; toast(`${m.name} mời bạn chơi ${KIND[m.kind]}`, 'success'); playBeep();
    } else if (m.type === 'accept' && game && game.gid === m.gid) game.waiting = false;
    else if (m.type === 'decline' && game && game.gid === m.gid) { game = null; toast(`${m.name} đang bận hoặc từ chối.`, 'info'); }
    else if (m.type === 'move' && game && game.gid === m.gid && m.from === game.foe) { if (m.n !== game.moves.length || !play(m.move)) send('g', { type: 'sync', to: game.foe, gid: game.gid, kind: game.kind, moves: game.moves, foeWhite: !game.white }); }
    else if (m.type === 'resign' && game && game.gid === m.gid) game.over = { winner: game.white ? 'w' : 'b', why: 'Đối thủ xin thua' };
    else if (m.type === 'sync' && G[m.kind]) {
      if (!game || (game.over && game.gid !== m.gid)) game = newGame(m.kind, m.gid, m.from, m.name, !!m.foeWhite);
      if (game.gid !== m.gid) return;
      game.waiting = false;
      if (m.moves.length > game.moves.length) m.moves.slice(game.moves.length).forEach(play);
      else if (m.moves.length < game.moves.length) send('g', { type: 'sync', to: m.from, gid: game.gid, kind: game.kind, moves: game.moves, foeWhite: !game.white });
    }
    renderGames();
  }
  function gameClick(el) {
    const d = el.dataset;
    if (d.invite) {
      const foe = member(d.invite); if (!foe) return;
      game = newGame(tab, me.id + '-' + Date.now(), foe.id, foe.name, true); game.waiting = true;
      send('g', { type: 'invite', to: foe.id, gid: game.gid, kind: tab });
    } else if (d.answer && invite) {
      if (d.answer === 'yes') {
        game = newGame(invite.kind, invite.gid, invite.from, invite.name, false);
        send('g', { type: 'accept', to: invite.from, gid: invite.gid });
        show(invite.kind);
      } else send('g', { type: 'decline', to: invite.from, gid: invite.gid });
      invite = null;
    } else if (d.quit) {
      if (!game.over && !confirm('Xin thua / hủy ván này?')) return;
      if (!game.over) send('g', { type: 'resign', to: game.foe, gid: game.gid });
      game = null;
    } else if (d.sq !== undefined && game && !game.over && !game.waiting) {
      const sq = +d.sq, mine = game.white ? 'w' : 'b';
      if (game.s.turn !== mine) return;
      if (G[game.kind].side(game.s.b[sq]) === mine) pick = sq;
      else if (pick >= 0) {
        const moves = G[game.kind].legal(game.s).filter(x => x.from === pick && x.to === sq);
        if (!moves.length) return;
        const mv = { from: pick, to: sq };
        if (moves[0].promo) {
          const c = (prompt('Phong cấp: q = Hậu, r = Xe, b = Tượng, n = Mã', 'q') || 'q').toLowerCase();
          mv.promo = 'qrbn'.includes(c[0]) ? c[0] : 'q';
        }
        const n = game.moves.length;
        if (play(mv)) send('g', { type: 'move', to: game.foe, gid: game.gid, n, move: mv });
      }
    }
    renderGames();
  }
  function renderGames() {
    const activeBoardGame = !!((tab === 'chess' || tab === 'xiangqi') && game && game.kind === tab);
    $('pzl')?.classList.toggle('pzl-private-game-focus', activeBoardGame);
    if (!me) return;
    const inv = $('pzlInvite');
    inv.innerHTML = invite ? `<div class="bar">${window.PZVerifiedPhoneHtml({name:invite.name,member_id:invite.from})} mời bạn chơi ${KIND[invite.kind]} <button data-answer="yes" class="go">Chơi</button><button data-answer="no">Từ chối</button></div>` : '';
    if (tab !== 'chess' && tab !== 'xiangqi') return;
    const box = $('pzlPane-game');
    if (!game || game.kind !== tab) {
      const foes = (cache[me.room] || []).filter(e => e.id !== me.id && e.online);
      const kindTitle = KIND[tab];
      const kindIcon = tab === 'chess' ? '♞' : '帥';
      const kindTone = tab === 'chess' ? 'chess' : 'xiangqi';
      const activeNotice = game && !game.over
        ? `<div class="pz-game-alert"><b>Bạn đang có ván ${h(KIND[game.kind])}.</b><span>Hãy kết thúc ván hiện tại trước khi mở trò chơi khác.</span></div>`
        : `<section class="pz-opponent-section"><div class="pz-opponent-heading"><b>Chọn đối thủ</b><small>${foes.length} thành viên đang online</small></div>${foes.length
          ? `<div class="pz-opponent-list">${foes.map(e => {
              const profile = window.PZCommunityProfileForMember?.(e.id) || e;
              const avatar = chatHeadAvatarUrl(profile);
              const initial = h(String(e.name || 'V').trim().slice(0,1).toUpperCase());
              return `<article class="pz-opponent-card"><span class="pz-opponent-avatar">${avatar ? `<img src="${h(avatar)}" alt="" loading="lazy">` : initial}</span><span class="pz-opponent-meta"><b>${window.PZVerifiedPhoneHtml(e)}</b><small>Đang trực tuyến · Có thể mời chơi</small></span><button type="button" data-invite="${h(e.id)}">Mời chơi</button></article>`;
            }).join('')}</div>`
          : `<div class="pz-opponent-empty"><span>♟</span><b>Chưa có thành viên online</b><small>Khi có người vào sảnh, bạn có thể mời họ chơi ${h(kindTitle)} tại đây.</small></div>`}</section>`;
      box.innerHTML = `<div class="pz-game-page-inner"><div class="pz-game-head pz-game-select-head"><div class="pz-game-brand-block"><button type="button" class="pzl-board-back" data-board-menu="1" aria-label="Quay lại danh sách trò chơi">‹</button><div class="pz-game-brand"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Logo Vân Trì Pickleball"><span><small>VÂN TRÌ · TRÒ CHƠI</small><b>${kindTitle}</b><em>Giải trí · Giao lưu · Kết nối</em></span></div></div></div><div class="pz-game-select-banner ${kindTone}"><span class="pz-game-select-icon">${kindIcon}</span><span><b>${kindTitle}</b><small>${tab === 'chess' ? 'Thử thách trí tuệ, rèn luyện tư duy' : 'Đấu trí chiến thuật, kết nối đam mê'}</small></span></div>${activeNotice}<div class="pz-game-select-note"><span>🏆</span><span><b>Sẵn sàng cho một ván đấu?</b><small>Chọn thành viên trong sảnh để gửi lời mời.</small></span></div></div>`;
      return;
    }
    const g = G[game.kind], W = g.W, mine = game.white ? 'w' : 'b';
    const targets = new Set(pick >= 0 ? g.legal(game.s).filter(m => m.from === pick).map(m => m.to) : []);
    let cells = '', boardMarkup = '';
    if (tab === 'xiangqi') {
      for (let i = 0; i < W * g.H; i++) {
        const sq = game.white ? i : W * g.H - 1 - i, p = game.s.b[sq];
        const x = sq % 9, y = Math.floor(sq / 9);
        const selected = sq === pick;
        const glyph = p ? GLYPH.xiangqi[p] || '' : '';
        cells += `<button type="button" data-sq="${sq}" class="pz-xq-point ${selected ? 'sel' : ''} ${targets.has(sq) ? 'to' : ''}" style="left:${(5.625 + x*11.09375).toFixed(4)}%;top:${(5 + y*10).toFixed(4)}%" ${game.waiting || game.over || game.s.turn !== mine ? 'disabled' : ''} aria-label="Cột ${x+1}, hàng ${y+1}">${glyph ? `<i class="${g.side(p)} ${p.toLowerCase() === 'p' ? 'pawn' : ''}">${glyph}</i>` : ''}</button>`;
      }
      boardMarkup = `<div class="board xiangqi pz-xiangqi-lines"><svg class="pz-xq-lines" viewBox="0 0 800 900" preserveAspectRatio="none" aria-hidden="true">
  <rect x="1" y="1" width="798" height="898" fill="#efd5a8" stroke="#85552f" stroke-width="8"/>
  <g transform="translate(45 45) scale(.8875 .9)" fill="none" stroke="#85552f" stroke-width="5" stroke-linecap="square">
    <path d="M0 0H800 M0 100H800 M0 200H800 M0 300H800 M0 400H800 M0 500H800 M0 600H800 M0 700H800 M0 800H800 M0 900H800"/>
    <path d="M0 0V900 M800 0V900 M100 0V400 M100 500V900 M200 0V400 M200 500V900 M300 0V400 M300 500V900 M400 0V400 M400 500V900 M500 0V400 M500 500V900 M600 0V400 M600 500V900 M700 0V400 M700 500V900"/>
    <path d="M300 0L500 200 M500 0L300 200 M300 700L500 900 M500 700L300 900"/>
  </g>
  <rect x="46" y="406" width="708" height="88" fill="#efd5a8"/>
  <g fill="#85552f" font-size="40" font-weight="700" text-anchor="middle">
    <text x="250" y="465">楚河</text><text x="550" y="465">漢界</text>
  </g>
</svg>${cells}</div>`;
    } else {
      for (let i = 0; i < W * g.H; i++) {
        const sq = game.white ? i : W * g.H - 1 - i, p = game.s.b[sq];
        const dark = ((sq % 8) + (sq >> 3)) % 2;
        const glyph = p ? GLYPH.chess[p.toUpperCase()] : '';
        cells += `<button type="button" data-sq="${sq}" class="${dark ? 'dk' : ''}${sq === pick ? ' sel' : ''}${targets.has(sq) ? ' to' : ''}" ${game.waiting || game.over || game.s.turn !== mine ? 'disabled' : ''}>${glyph ? `<i class="${g.side(p)} ${p.toLowerCase() === 'p' ? 'pawn' : ''}">${glyph}</i>` : ''}</button>`;
      }
      boardMarkup = `<div class="board chess">${cells}</div>`;
    }
    const status = game.over ? `${game.over.why}: ${!game.over.winner ? 'hòa' : game.over.winner === mine ? 'bạn thắng 🎉' : 'bạn thua'}`
      : game.waiting ? `Đang chờ ${game.foeName} nhận lời…` : game.s.turn === mine ? (g.inCheck(game.s, mine) ? 'Bạn đang bị chiếu!' : 'Đến lượt bạn') : `Lượt của ${game.foeName}`;
    const turnLabel = game.over ? 'Ván đấu đã kết thúc' : game.s.turn === mine ? 'Lượt của bạn' : `Lượt của ${h(game.foeName)}`;
    box.innerHTML = `<div class="pz-game-page-inner pz-live-game-inner"><div class="pz-game-head"><div class="pz-game-brand-block"><button type="button" class="pzl-board-back" data-board-menu="1" aria-label="Quay lại phòng cờ">‹</button><div class="pz-game-brand"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Logo Vân Trì Pickleball"><span><small>VÂN TRÌ · PHÒNG CỜ</small><b>${KIND[tab]}</b><em>Đối thủ: ${h(game.foeName)}</em></span></div></div><button class="pz-game-exit" data-quit="1">${game.over ? 'Ván mới' : 'Xin thua'}</button></div><div class="pz-game-status"><span class="pz-live-dot"></span><b>${h(status)}</b><small>${h(turnLabel)}</small></div><div class="pz-board-frame"><div class="pz-board-caption"><span>Bạn · ${game.white ? 'Quân Trắng/Đỏ' : 'Quân Đen'}</span><span>${h(game.foeName)} · ${game.white ? 'Quân Đen' : 'Quân Trắng/Đỏ'}</span></div>${boardMarkup}</div></div>`;
  }

  /* ---------- Phòng họp video kiểu Meet, dùng chung cho khách và chủ sân ---------- */
  let stream = null, connectingCall = false, screenStream = null, screenTrack = null;
  const peers = new Map();   // id -> { pc, ice: [], offerSent, needsNegotiation }
  const mediaStates = new Map();
  const incomingCallPrompts = new Set();
  const incomingCallPromptFinish = new Map();
  let pendingDirectCall = null;
  let incomingCallForAccept = null;
  // A private call gets one persistent call-log entry when the caller ends it.
  // The server makes that transition idempotent, so both clients cannot create
  // duplicate history rows for the same invitation.
  let activeDirectCallId = '';
  let activeDirectCallIsCaller = false;
  let activeDirectCallStartedAt = 0;
  const nativeAcceptedCallIds = new Set();
  const nativeEndRequestedCallIds = new Set();
  let activeNativeCallId = '';
  let nativeIncomingCallAccepted = false;
  let incomingToneContext = null, incomingToneOscillator = null, incomingToneGain = null, incomingToneTimer = null;
  function stopIncomingTone() {
    if (incomingToneTimer) clearInterval(incomingToneTimer);
    incomingToneTimer = null;
    try { incomingToneGain?.gain?.setTargetAtTime(0, incomingToneContext.currentTime, .04); } catch (_) {}
    try { incomingToneOscillator?.stop(); } catch (_) {}
    incomingToneOscillator = null; incomingToneGain = null;
    try { incomingToneContext?.close(); } catch (_) {}
    incomingToneContext = null;
  }
  function startIncomingTone() {
    stopIncomingTone();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    try {
      incomingToneContext = new AudioCtx();
      incomingToneOscillator = incomingToneContext.createOscillator();
      incomingToneGain = incomingToneContext.createGain();
      incomingToneOscillator.type = 'sine';
      incomingToneOscillator.frequency.value = 520;
      incomingToneGain.gain.value = .0001;
      incomingToneOscillator.connect(incomingToneGain);
      incomingToneGain.connect(incomingToneContext.destination);
      incomingToneOscillator.start();
      const pulse = () => {
        if (!incomingToneContext || !incomingToneGain || !incomingToneOscillator) return;
        const now = incomingToneContext.currentTime;
        const phase = Date.now() % 1500;
        const active = phase < 420 || (phase > 620 && phase < 1040);
        incomingToneOscillator.frequency.setTargetAtTime(phase < 620 ? 520 : 660, now, .025);
        incomingToneGain.gain.setTargetAtTime(active ? .055 : .0001, now, .035);
      };
      pulse(); incomingToneTimer = setInterval(pulse, 100);
      incomingToneContext.resume?.().catch(() => {});
    } catch (error) { console.warn('[PeakZone incoming tone]', error); stopIncomingTone(); }
  }
  function promptIncomingCall(callerName, video, group = false, callId = '') {
    ensureLiveKitStyles();
    return new Promise(resolve => {
      let modal = $('pzIncomingCallModal');
      if (!modal) {
        modal = document.createElement('div'); modal.id = 'pzIncomingCallModal';
        modal.innerHTML = `<div class="pz-call-incoming-card" role="dialog" aria-modal="true" aria-labelledby="pzIncomingCallTitle"><div class="pz-call-incoming-icon">${video ? '📹' : '☎️'}</div><small class="pz-call-incoming-kicker">CUỘC GỌI ĐẾN</small><b id="pzIncomingCallTitle"></b><span id="pzIncomingCallKind"></span><div class="pz-call-incoming-actions"><button type="button" data-incoming-reject> Từ chối </button><button type="button" data-incoming-accept>Nhận cuộc gọi</button></div></div>`;
        document.body.appendChild(modal);
        modal.addEventListener('click', ev => {
          if (ev.target === modal || ev.target.closest('[data-incoming-reject]')) { modal.__finish?.(false); }
          else if (ev.target.closest('[data-incoming-accept]')) { modal.__finish?.(true); }
        });
      }
      const title = $('pzIncomingCallTitle'), kind = $('pzIncomingCallKind');
      if (title) title.textContent = String(callerName || 'Thành viên');
      if (kind) kind.textContent = `${group ? 'Mời tham gia phòng gọi' : 'Đang gọi riêng'} · ${video ? 'Video' : 'Thoại'}`;
      modal.hidden = false;
      startIncomingTone();
      let settled = false;
      const finish = accepted => {
        if (settled) return; settled = true;
        modal.hidden = true; modal.__finish = null; stopIncomingTone();
        if (callId) incomingCallPromptFinish.delete(String(callId));
        resolve(!!accepted);
      };
      modal.__finish = finish;
      const timer = setTimeout(() => finish(false), 45000);
      const done = finish;
      modal.__finish = accepted => { clearTimeout(timer); done(accepted); };
      if (callId) incomingCallPromptFinish.set(String(callId), modal.__finish);
    });
  }
  async function fetchCallIceServers() {
    if (callIceServers.length > BASE_ICE_SERVERS.length && callIceExpiresAt > Date.now() + 60_000) return callIceServers;
    let timer = null;
    try {
      const controller = new AbortController();
      timer = setTimeout(() => controller.abort(), 6500);
      const response = await fetch(`${SUPABASE_URL}/functions/v1/pz-lobby-turn-credentials`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` },
        body: JSON.stringify({ p_token: me?.token || '' }),
        cache: 'no-store',
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`TURN HTTP ${response.status}`);
      const data = await response.json();
      if (!Array.isArray(data.iceServers) || !data.iceServers.length) throw new Error('TURN không trả về ICE server.');
      callIceServers = [...BASE_ICE_SERVERS, ...data.iceServers];
      callIceExpiresAt = Date.now() + Math.max(5, Number(data.ttl) || 3600) * 1000 - 60_000;
      turnWarningShown = false;
      return callIceServers;
    } catch (error) {
      callIceServers = BASE_ICE_SERVERS; callIceExpiresAt = 0;
      if (!turnWarningShown) {
        turnWarningShown = true;
        console.warn('[PeakZone lobby TURN]', error);
        toast('Chưa lấy được máy chủ TURN. Cuộc gọi vẫn thử kết nối trực tiếp; một số mạng di động có thể không xem được camera.', 'warning');
      }
      return callIceServers;
    } finally { if (timer) clearTimeout(timer); }
  }
  const activeVideoTrack = () => screenTrack || stream?.getVideoTracks().find(t => t.readyState === 'live') || null;
  const localMicTrack = () => stream?.getAudioTracks().find(t => t.readyState === 'live') || null;
  function selfMediaState() {
    const audio = localMicTrack();
    const video = liveKitRoom
      ? stream?.getVideoTracks().find(track => track.readyState === 'live')
      : activeVideoTrack();
    return { mic: !!audio && audio.enabled !== false, camera: !!video && video.enabled !== false, sharing: !!screenTrack };
  }
  function localPreviewStream() {
    // The self camera tile must stay the camera; a screen share gets its own tile.
    const video = liveKitRoom
      ? stream?.getVideoTracks().find(track => track.readyState === 'live')
      : activeVideoTrack();
    return new MediaStream([localMicTrack(), video].filter(Boolean));
  }
  function refreshLocalTile() {
    if (stream) tile('me', me?.isOwnerLounge ? 'Chủ sân (Bạn)' : 'Bạn', localPreviewStream());
    updateMeetHeader();
  }
  function toggleCallSpeaker() {
    callSpeakerEnabled = !callSpeakerEnabled;
    const root = $('pzl'); if (root) root.dataset.vtSpeaker = callSpeakerEnabled ? 'on' : 'off';
    document.querySelectorAll('#pzlVideos audio').forEach(audio => { audio.muted = !callSpeakerEnabled; });
    renderCall();
  }
  function toggleCallMoreMenu() {
    const menu = $('pzlCallMoreMenu'); if (menu) menu.hidden = !menu.hidden;
  }
  async function toggleCallFullscreen() {
    const target = $('pzl');
    try { if (document.fullscreenElement) await document.exitFullscreen(); else await (target?.requestFullscreen?.() || $('pzlPane-call')?.requestFullscreen?.()); }
    catch (_) { toast('Thiết bị chưa hỗ trợ toàn màn hình.', 'info'); }
  }

  function openGroupCallInvitePicker() {
    if (!liveKitRoom || liveKitMode === 'direct') return toast('Chỉ có thể mời thêm người trong cuộc gọi nhóm.', 'info');
    $('pzlGroupCallInvitePicker')?.remove();
    const rows = (cache[me?.room] || []).filter(entry => {
      if (!entry?.id || String(entry.id) === String(me?.id)) return false;
      const online = entry.online === true || entry.online === 1 || entry.online === 'true' || entry.online === 't';
      if (!online) return false;
      return !liveKitRoom.remoteParticipants.has(String(entry.id));
    });
    const dialog = document.createElement('div');
    dialog.id = 'pzlGroupCallInvitePicker';
    dialog.className = 'pz-group-call-invite-picker';
    const rowsHtml = rows.map(entry => {
      const profile = member(entry.id) || entry;
      const name = String(profile.name || 'Thành viên');
      const avatar = profile.avatar_url || profile.avatarUrl || '';
      const initial = name.trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || 'P';
      return `<button type="button" class="pz-group-call-invite-row" data-call-invite-member="${h(entry.id)}"><span class="pz-group-call-invite-avatar">${avatar ? `<img src="${h(avatar)}" alt="" loading="lazy">` : h(initial)}</span><span><b>${window.PZVerifiedPhoneHtml({name,member_id:entry.id})}</b><small>Đang online</small></span><strong>Mời</strong></button>`;
    }).join('');
    dialog.innerHTML = `<div class="pz-group-call-invite-card" role="dialog" aria-modal="true" aria-labelledby="pzGroupCallInviteTitle"><div class="pz-group-call-invite-head"><b id="pzGroupCallInviteTitle">Mời thành viên vào cuộc gọi</b><button type="button" data-call-invite-close aria-label="Đóng">×</button></div><div class="pz-group-call-invite-list">${rowsHtml || '<p class="pz-group-call-invite-empty">Hiện chưa có thành viên online nào có thể mời.</p>'}</div></div>`;
    dialog.addEventListener('click', async event => {
      if (event.target === dialog || event.target.closest('[data-call-invite-close]')) { dialog.remove(); return; }
      const button = event.target.closest('[data-call-invite-member]');
      if (!button) return;
      const targetId = String(button.dataset.callInviteMember || '');
      if (!targetId || button.disabled) return;
      button.disabled = true;
      button.querySelector('strong').textContent = 'Đang gửi…';
      try {
        await signal({ type: 'hello', to: targetId, video: true, camera: true });
        dialog.remove();
        toast('Đã gửi lời mời tham gia cuộc gọi video nhóm.', 'success');
      } catch (error) {
        button.disabled = false;
        button.querySelector('strong').textContent = 'Thử lại';
        toast(error?.message || 'Chưa gửi được lời mời. Hãy thử lại.', 'error');
      }
    });
    $('pzlPane-call')?.appendChild(dialog);
  }

  function syncGroupCallInviteTile(videoGrid) {
    const existing = $('pzlCallInviteTile');
    const visible = !!liveKitRoom && liveKitMode !== 'direct' && activeCallVideo;
    if (!visible || !videoGrid) { existing?.remove(); return; }
    if (existing) return;
    const tile = document.createElement('button');
    tile.type = 'button';
    tile.id = 'pzlCallInviteTile';
    tile.className = 'pz-group-call-invite-tile';
    tile.dataset.call = 'invite-member';
    tile.innerHTML = '<span class="pz-group-call-invite-plus" aria-hidden="true">+</span><b>Mời thêm</b><small>thành viên</small>';
    videoGrid.appendChild(tile);
  }

  function updateMeetHeader() {
    const count = $('pzlMeetCount');
    const videoGrid=$('pzlVideos');
    const tileCount=videoGrid?.querySelectorAll('figure').length || 0;
    if (count) count.textContent = `${tileCount} người trong cuộc gọi`;
    if (videoGrid) { videoGrid.classList.toggle('pzl-meet-one-to-one', tileCount === 2); videoGrid.classList.toggle('pzl-meet-group-call', tileCount > 2); }
    const status = $('pzlMeetStatus');
    if (status) {
      if (connectingCall) status.textContent = 'Đang xin quyền micro/camera và chuẩn bị kết nối…';
      else if (stream) {
        const connected = [...peers.values()].filter(p => p.pc.connectionState === 'connected').length;
        const pending = [...peers.values()].filter(p => !['connected','failed','closed'].includes(p.pc.connectionState)).length;
        status.textContent = connected ? `Đang gọi · ${connected} kết nối` : pending ? `Đang tìm kết nối · ${pending} thiết bị` : 'Đã tham gia · đang chờ thành viên';
      } else status.textContent = 'Chưa tham gia cuộc gọi';
    }
    const empty = $('pzlMeetEmpty');
    if (empty) empty.hidden = !!stream || peers.size > 0;
  }
  function clearPendingDirectCall() {
    if (pendingDirectCall?.timer) clearTimeout(pendingDirectCall.timer);
    pendingDirectCall = null;
  }
  async function callUp(video, targetId = '', acceptFrom = '') {
    if (stream || connectingCall) return;
    if (!window.isSecureContext) return toast('Cuộc gọi cần website HTTPS. Hãy mở bằng https://xevesanvantri.netlify.app.', 'error');
    if (!navigator.mediaDevices?.getUserMedia || !window.RTCPeerConnection) return toast('Trình duyệt chưa hỗ trợ gọi video. Hãy cập nhật Chrome hoặc Safari.', 'error');
    connectingCall = true; renderCall();
    try {
      let mediaRequest = navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user', width: { ideal: 960 }, height: { ideal: 540 }, frameRate: { ideal: 24, max: 30 } } : false });
      await fetchCallIceServers();
      let s;
      try { s = await mediaRequest; }
      catch (e) {
        if (!video) throw e;
        toast('Không mở được camera; đang thử vào cuộc gọi bằng micro.', 'info');
        s = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      }
      if (!me) { s.getTracks().forEach(t => t.stop()); return; }
      stream = s;
      if (imMuted()) stream.getTracks().forEach(t => { preMuteTrackStates.set(t.id, t.enabled !== false); t.enabled = false; });
      refreshLocalTile();
      if (acceptFrom) {
        const peer = makePeer(acceptFrom, member(acceptFrom)?.name || 'Thành viên');
        peer.expectVideo = !!video;
        if (peer.expectVideo) watchPeerVideoFrame(acceptFrom, peer, 18000);
        await signal(Object.assign({ type:'call-accept', to:acceptFrom, video:!!video }, selfMediaState()));
        // Deterministic offerer: the lower UUID creates the offer, so both sides never wait.
        if (String(me.id) < String(acceptFrom)) await createPeerOffer(acceptFrom, peer);
      } else if (targetId) {
        pendingDirectCall = { id:String(targetId), video:!!video, timer:null };
        await signal(Object.assign({ type:'call-invite', to:String(targetId), video:!!video }, selfMediaState()));
        pendingDirectCall.timer = setTimeout(() => {
          if (pendingDirectCall?.id !== String(targetId)) return;
          signal({ type:'call-cancel', to:String(targetId) }); clearPendingDirectCall();
          hangUp(false); show('chat'); toast('Chưa nhận được phản hồi cuộc gọi. Hãy thử gọi lại khi người đó trực tuyến.', 'info');
        }, 35000);
      } else {
        await signal(Object.assign({ type: 'hello', video: !!video }, selfMediaState()));
        await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
      }
    } catch (e) {
      clearPendingDirectCall();
      const denied = e?.name === 'NotAllowedError' || e?.name === 'PermissionDeniedError';
      const message = e?.name === 'NotFoundError' ? 'Không tìm thấy micro/camera trên thiết bị.' : e?.name === 'NotReadableError' ? 'Micro/camera đang được ứng dụng khác sử dụng.' : denied ? 'Bạn chưa cấp quyền micro/camera cho trình duyệt. Hãy mở cài đặt trang và cho phép quyền.' : 'Không mở được micro/camera: ' + String(e?.message || 'hãy kiểm tra thiết bị và quyền truy cập.');
      toast(message, 'error');
      if (stream) hangUp(false);
    } finally { connectingCall = false; renderCall(); updateMeetHeader(); }
  }
  async function addOutgoingTracks(pc) {
    const audio = localMicTrack(), video = activeVideoTrack();
    for (const [kind, track] of [['audio', audio], ['video', video]]) {
      let transceiver = pc.getTransceivers().find(t => t.receiver?.track?.kind === kind);
      if (track) {
        if (transceiver) {
          if (transceiver.sender.track !== track) await transceiver.sender.replaceTrack(track);
          if (transceiver.direction !== 'sendrecv') transceiver.direction = 'sendrecv';
        } else {
          pc.addTrack(track, new MediaStream([track]));
        }
      } else if (!transceiver) {
        pc.addTransceiver(kind, { direction: 'recvonly' });
      }
    }
  }
  async function createPeerOffer(id, peer, iceRestart = false) {
    if (!peer || peer.pc.signalingState !== 'stable') { if (peer) { peer.needsNegotiation = true; peer.iceRestartPending = peer.iceRestartPending || iceRestart; } return; }
    if (me.id > id) { await signal({ type: 'renegotiate', to: id, iceRestart: !!iceRestart }); return; }
    peer.needsNegotiation = false; peer.iceRestartPending = false;
    await addOutgoingTracks(peer.pc);
    const offer = await peer.pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
    await peer.pc.setLocalDescription(offer);
    await signal({ type: 'offer', to: id, data: peer.pc.localDescription.toJSON() });
  }
  async function renegotiateVideo(track) {
    for (const [id, peer] of peers) {
      let transceiver = peer.pc.getTransceivers().find(t => t.receiver?.track?.kind === 'video');
      if (!transceiver) transceiver = peer.pc.addTransceiver('video', { direction: track ? 'sendrecv' : 'recvonly' });
      if (transceiver.sender.track !== (track || null)) await transceiver.sender.replaceTrack(track || null);
      const nextDirection = track ? 'sendrecv' : 'recvonly';
      const changed = transceiver.direction !== nextDirection;
      transceiver.direction = nextDirection;
      if (changed || track) await createPeerOffer(id, peer);
    }
  }
  async function enableCamera() {
    if (!stream || connectingCall || activeVideoTrack()) return;
    connectingCall = true; renderCall();
    try {
      const cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      const track = cam.getVideoTracks()[0];
      if (!track) throw new Error('Không tìm thấy camera.');
      stream.addTrack(track);
      await renegotiateVideo(track);
      refreshLocalTile();
      await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
    } catch (e) { toast('Không bật được camera. Hãy kiểm tra quyền truy cập camera.', 'error'); }
    finally { connectingCall = false; renderCall(); }
  }

  const isNativeCallClientEnabled = () => {
    try { return !!(window.Capacitor && (window.Capacitor.isNativePlatform?.() || ['ios','android'].includes(window.Capacitor.getPlatform?.())) && localStorage.getItem('pz_native_call_notifications_enabled') === '1'); }
    catch (_) { return false; }
  };
  window.addEventListener('pz-native-call-action', event => {
    const detail = event.detail || {};
    const action = String(detail.action || ''), callId = String(detail.callId || ''), callerId = String(detail.callerMemberId || '');
    if (action === 'answer' && callId) {
      nativeAcceptedCallIds.add(callId);
      activeNativeCallId = callId;
      nativeIncomingCallAccepted = true;
      if (callerId) incomingCallPromptFinish.get(callerId)?.(true);
      const resume = async () => {
        if (!me && typeof window.PZLobbyOpen === 'function') await window.PZLobbyOpen();
        if (!me?.token || !callerId) throw new Error('Hãy vào lại Sảnh giao lưu để nhận cuộc gọi.');
        if (liveKitRoom && liveKitMode === 'direct' && directCallPeerId === callerId) return;
        if (liveKitRoom || connectingCall) return;
        directCallPeerName = String(detail.callerName || member(callerId)?.name || 'Thành viên');
        incomingCallForAccept = { id:callerId, callId:String(detail.callId || activeNativeCallId || '') };
        show('call');
        await callUp(detail.video !== false, '', callerId, 'direct');
      };
      resume().catch(error => {
        console.warn('[PEAKZONE native answer resume]', error);
        signal({ type:'call-reject', to:callerId, callId });
        toast(error?.message || 'Không thể kết nối cuộc gọi. Hãy thử gọi lại.', 'error');
      });
    } else if ((action === 'decline' || action === 'dismiss') && callerId) {
      incomingCallPromptFinish.get(callerId)?.(false);
      const reject = () => signal({ type:'call-reject', to:callerId, callId });
      if (!me && typeof window.PZLobbyOpen === 'function') window.PZLobbyOpen().then(reject).catch(error => console.warn('[PEAKZONE native decline resume]', error));
      else reject();
    } else if (action === 'end' && callId) {
      if (nativeEndRequestedCallIds.delete(callId)) return;
      if (activeNativeCallId === callId) {
        activeNativeCallId = ''; nativeIncomingCallAccepted = false;
        if (liveKitRoom && liveKitMode === 'direct') hangUp(true);
        else if (callerId) signal({ type:'call-reject', to:callerId, callId });
      } else if (callerId) {
        incomingCallPromptFinish.get(callerId)?.(false);
        signal({ type:'call-reject', to:callerId, callId });
      }
    }
  });


  async function toggleMic() {
    if (!stream || imMuted()) return;
    const track = localMicTrack(); if (!track) return;
    track.enabled = !track.enabled;
    refreshLocalTile(); renderCall();
    await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
  }
  async function toggleCamera() {
    if (!stream || imMuted()) return;
    const track = stream.getVideoTracks().find(t => t.readyState === 'live');
    if (!track) return enableCamera();
    track.enabled = !track.enabled;
    refreshLocalTile(); renderCall();
    await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
  }
  async function startScreenShare() {
    if (!stream || screenStream) return;
    if (!navigator.mediaDevices?.getDisplayMedia) return toast('Trình duyệt hoặc thiết bị này chưa hỗ trợ chia sẻ màn hình.', 'error');
    try {
      screenStream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 15, max: 30 } }, audio: false });
      screenTrack = screenStream.getVideoTracks()[0] || null;
      if (!screenTrack) throw new Error('Không lấy được luồng màn hình.');
      await renegotiateVideo(screenTrack);
      screenTrack.onended = () => stopScreenShare(true);
      refreshLocalTile(); renderCall();
      await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
    } catch (e) {
      screenStream?.getTracks().forEach(t => t.stop()); screenStream = null; screenTrack = null;
      renderCall();
      if (e?.name !== 'NotAllowedError') toast('Không thể chia sẻ màn hình: ' + (e?.message || 'lỗi thiết bị'), 'error');
    }
  }
  async function stopScreenShare(fromEnded=false) {
    if (!screenStream && !screenTrack) return;
    const old = screenStream; screenStream = null; screenTrack = null;
    if (!fromEnded) old?.getTracks().forEach(t => t.stop());
    const camera = stream?.getVideoTracks().find(t => t.readyState === 'live') || null;
    await renegotiateVideo(camera);
    refreshLocalTile(); renderCall();
    await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
  }
  async function toggleScreenShare() { if (screenStream) await stopScreenShare(); else await startScreenShare(); }
  function hangUp(notify = true) {
    if (pendingDirectCall?.id && notify) signal({ type:'call-cancel', to:pendingDirectCall.id });
    clearPendingDirectCall();
    if (stream) { if (notify) signal({ type: 'bye' }); stream.getTracks().forEach(t => t.stop()); stream = null; }
    if (screenStream) { screenStream.getTracks().forEach(t => t.stop()); screenStream = null; }
    screenTrack = null;
    [...peers.keys()].forEach(closePeer);
    $('pzlVid-me')?.remove(); renderCall(); updateMeetHeader();
  }
  function closePeer(id) { const peer=peers.get(id); if(peer?.trackTimer)clearTimeout(peer.trackTimer); if(peer?.videoFrameTimer)clearTimeout(peer.videoFrameTimer); peer?.pc.close(); peers.delete(id); mediaStates.delete(id); $('pzlVid-' + id)?.remove(); updateMeetHeader(); }
  function tile(id, name, media, connectionStatus = '') {
    let el = $('pzlVid-' + id);
    if (!el) {
      el = document.createElement('figure'); el.id = 'pzlVid-' + id; el.className = 'pzl-meet-tile'; if (String(id).startsWith('screen-')) el.classList.add('pzl-meet-screen-tile');
      const safePeerId = String(id).replace(/[^A-Za-z0-9_-]/g, '');
      el.videoReady = false;
      el.innerHTML = `<video autoplay playsinline muted></video><audio autoplay playsinline hidden></audio><button type="button" class="pzl-meet-audio-enable" data-meet-audio-enable hidden>🔊 Chạm để bật tiếng</button><button type="button" class="pzl-meet-retry" data-peer-retry="${safePeerId}" hidden>↻ Thử kết nối lại</button><div class="pzl-meet-avatar" aria-hidden="true"></div><div class="pzl-meet-overlay"><span class="pzl-meet-name"></span><span class="pzl-meet-badges"></span></div>`;
      const videoElement = el.querySelector('video');
      const markVideoReady = () => {
        if (videoElement.readyState < 2 || videoElement.videoWidth <= 0) return;
        el.videoReady = true;
        const activePeer = peers.get(id);
        if (activePeer?.videoFrameTimer) { clearTimeout(activePeer.videoFrameTimer); activePeer.videoFrameTimer = null; }
        paint(el);
      };
      videoElement.addEventListener('loadeddata', markVideoReady);
      videoElement.addEventListener('playing', markVideoReady);
      videoElement.addEventListener('resize', markVideoReady);
      videoElement.addEventListener('emptied', () => { el.videoReady = false; paint(el); });
      const audioButton = el.querySelector('[data-meet-audio-enable]');
      audioButton.addEventListener('click', () => {
        const audio = el.querySelector('audio');
        if (audio) audio.play().then(() => { audioButton.hidden = true; }).catch(() => toast('Chưa bật được âm thanh. Hãy chạm lại hoặc kiểm tra âm lượng điện thoại.', 'info'));
      });
      $('pzlVideos').appendChild(el);
    }
    const meetAvatar = el.querySelector('.pzl-meet-avatar');
    const profile = window.PZCommunityProfileForMember?.(id);
    const avatarUrl = profile?.avatar_url || '';
    const profileTarget = el.querySelector('.pzl-meet-avatar');
    const nameTarget = el.querySelector('.pzl-meet-name');
    if (profileTarget && String(id) !== 'me' && !String(id).startsWith('screen-')) {
      profileTarget.dataset.vtProfilePeer = String(id); profileTarget.setAttribute('role','button'); profileTarget.setAttribute('tabindex','0'); profileTarget.setAttribute('aria-label',`Xem hồ sơ ${String(name || 'thành viên')}`); profileTarget.removeAttribute('aria-hidden');
      if (nameTarget) { nameTarget.dataset.vtProfilePeer = String(id); nameTarget.setAttribute('role','button'); nameTarget.setAttribute('tabindex','0'); }
    } else if (profileTarget) { profileTarget.setAttribute('aria-hidden','true'); delete profileTarget.dataset.vtProfilePeer; if (nameTarget) delete nameTarget.dataset.vtProfilePeer; }
    meetAvatar.innerHTML = avatarUrl ? `<img src="${h(avatarUrl)}" alt="" loading="lazy" decoding="async">` : h(String(name || 'P').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase() || 'P');
    if (media) el.media = media;
    el.label = name; el.connectionStatus = connectionStatus || el.connectionStatus || '';
    paint(el); updateMeetHeader();
  }
  function watchPeerVideoFrame(id, peer, delay = 15000) {
    if (!peer?.expectVideo) return;
    if (peer.videoFrameTimer) clearTimeout(peer.videoFrameTimer);
    peer.videoFrameTimer = setTimeout(() => {
      if (peers.get(id) !== peer) return;
      peer.videoFrameTimer = null;
      if (mediaStates.get(id)?.camera === false) {
        tile(id, peer.name, peer.remoteStream || new MediaStream(), 'Camera của thành viên đang tắt');
        return;
      }
      const figure = $('pzlVid-' + id), video = figure?.querySelector('video');
      if (!figure?.videoReady || !video || video.readyState < 2 || video.videoWidth <= 0) {
        tile(id, peer.name, peer.remoteStream || new MediaStream(), 'Chưa nhận được hình ảnh · kiểm tra camera/TURN');
      }
    }, delay);
  }
  async function retryPeerFromTile(id) {
    const peer = peers.get(id);
    if (!peer || !peer.pc || peer.pc.connectionState === 'closed') return;
    const figure = $('pzlVid-' + id);
    tile(id, peer.name, peer.remoteStream || new MediaStream(), 'Đang thử kết nối lại camera…');
    peer.retryCount = 0;
    try {
      await fetchCallIceServers();
      try { peer.pc.setConfiguration({ ...peer.pc.getConfiguration(), iceServers: callIceServers }); } catch (e) { console.warn('[PeakZone set ICE config]', e); }
      watchPeerVideoFrame(id, peer, 15000);
      await restartPeerIce(id, peer);
    } catch (e) {
      console.warn('[PeakZone manual video retry]', e);
      if (figure) tile(id, peer.name, peer.remoteStream || new MediaStream(), 'Không kết nối được · kiểm tra mạng và TURN');
    }
  }
  async function restartPeerIce(id, peer) {
    if (!peer || peer.pc.connectionState === 'closed' || peer.iceRestarting) return;
    peer.iceRestarting = true;
    tile(id, peer.name, peer.remoteStream || new MediaStream(), 'Mạng yếu · đang thử kết nối lại…');
    try {
      try { peer.pc.setConfiguration({ ...peer.pc.getConfiguration(), iceServers: callIceServers }); } catch (_) {}
      if (me.id < id) await createPeerOffer(id, peer, true);
      else await signal({ type: 'renegotiate', to: id, iceRestart: true });
    } catch (e) { console.warn('[PeakZone ICE restart]', e); }
    setTimeout(() => { if (peers.get(id) === peer) peer.iceRestarting = false; }, 10_000);
  }
  function makePeer(id, name) {
    const current = peers.get(id);
    if (current && current.pc.signalingState !== 'closed') return current;
    const pc = new RTCPeerConnection({ iceServers: callIceServers, iceCandidatePoolSize: 4 });
    const peer = { pc, ice: [], offerSent: false, needsNegotiation: false, iceRestartPending: false, iceRestarting: false, remoteStream: new MediaStream(), name: name || 'Thành viên', retryCount: 0, expectVideo: false };
    pc.onicecandidate = e => { if (e.candidate) signal({ type: 'ice', to: id, data: e.candidate.toJSON() }); };
    pc.ontrack = e => {
      if (e.streams && e.streams[0]) peer.remoteStream = e.streams[0];
      else if (e.track && !peer.remoteStream.getTracks().some(t => t.id === e.track.id)) peer.remoteStream.addTrack(e.track);
      if (peer.trackTimer) { clearTimeout(peer.trackTimer); peer.trackTimer = null; }
      const track=e.track;
      if (track?.kind === 'video') { peer.expectVideo = true; watchPeerVideoFrame(id, peer, 15000); }
      if (track) {
        track.onunmute=()=>tile(id,peer.name,peer.remoteStream,'Đã nhận luồng media');
        track.onmute=()=>tile(id,peer.name,peer.remoteStream,'Tín hiệu camera tạm dừng…');
      }
      tile(id, peer.name, peer.remoteStream, 'Đã nhận luồng media');
    };
    pc.onconnectionstatechange = () => {
      const state = pc.connectionState;
      if (state === 'connected') {
        peer.retryCount = 0; peer.iceRestarting = false;
        tile(id, peer.name, peer.remoteStream, 'Đã kết nối');
      } else if (state === 'failed') {
        tile(id, peer.name, peer.remoteStream, 'Không kết nối · đang thử lại…');
        if (peer.retryCount < 1) { peer.retryCount++; restartPeerIce(id, peer); }
        else toast('Không kết nối được với ' + peer.name + '. Cần kiểm tra TURN hoặc mạng của hai điện thoại.', 'error');
      } else if (state === 'disconnected') {
        tile(id, peer.name, peer.remoteStream, 'Mất kết nối tạm thời…');
        setTimeout(() => { if (peers.get(id) === peer && pc.connectionState === 'disconnected' && peer.retryCount < 1) { peer.retryCount++; restartPeerIce(id, peer); } }, 3500);
      } else if (state === 'connecting' || state === 'new') {
        tile(id, peer.name, peer.remoteStream, 'Đang kết nối camera…');
      } else if (state === 'closed') closePeer(id);
      updateMeetHeader();
    };
    pc.oniceconnectionstatechange = () => {
      if (pc.iceConnectionState === 'failed' && pc.connectionState !== 'failed' && peer.retryCount < 1) {
        peer.retryCount++; restartPeerIce(id, peer);
      }
    };
    peers.set(id, peer);
    peer.trackTimer=setTimeout(()=>{if(peers.get(id)===peer&&!peer.remoteStream.getTracks().some(t=>t.readyState==='live'))tile(id,peer.name,peer.remoteStream,'Chưa nhận được media · kiểm tra quyền camera/micro và TURN');},18000);
    tile(id, peer.name, peer.remoteStream, 'Đang chờ camera của thành viên…');
    updateMeetHeader();
    return peer;
  }
  async function onRtc(m) {
    if (!me || !m || !m.from) return;
    const id = String(m.from).replace(/[^\w-]/g, '');
    if (!id || id === me.id || (m.to && String(m.to) !== String(me.id))) return;
    if (m.type === 'bye' || m.type === 'call-cancel') {
      const wasPendingDirect = pendingDirectCall?.id === id;
      closePeer(id);
      if (wasPendingDirect) clearPendingDirectCall();
      if (!peers.size && stream && (m.type === 'bye' || m.type === 'call-cancel' || wasPendingDirect)) {
        hangUp(false);
        if (tab === 'call') show('chat');
      }
      return;
    }
    if (m.type === 'media-state' || m.type === 'hello' || m.type === 'call-accept') {
      mediaStates.set(id, { mic: m.mic !== false, camera: m.camera !== false, sharing: m.sharing === true });
      const existingTile = $('pzlVid-' + id); if (existingTile) paint(existingTile);
      if (m.type === 'media-state') return;
    }
    if (m.type === 'call-reject' || m.type === 'reject') {
      if (pendingDirectCall?.id === id) {
        const callId = pendingDirectCall.callId;
        if (callId) signal({ type:'call-cancel', to:id, callId });
        clearPendingDirectCall(); closePeer(id); hangUp(false); if(tab==='call')show('chat');
      } else closePeer(id);
      toast(`${m.name || 'Thành viên'} không nhận cuộc gọi.`, 'info'); return;
    }
    if (m.type === 'call-invite') {
      if (stream || incomingCallPrompts.has(id)) { await signal({ type:'call-reject', to:id }); return; }
      incomingCallPrompts.add(id);
      try {
        const video = m.video !== false;
        const accept = window.confirm(`${m.name || 'Thành viên'} đang gọi ${video ? 'video' : 'thoại'} riêng. Bạn có muốn nhận cuộc gọi không?`);
        if (accept) { show('call'); await callUp(video, '', id); }
        else await signal({ type:'call-reject', to:id });
      } finally { incomingCallPrompts.delete(id); }
      return;
    }
    if (m.type === 'call-accept') {
      if (pendingDirectCall?.id === id) {
        const callId = pendingDirectCall.callId;
        if (callId) signal({ type:'call-cancel', to:id, callId });
        clearPendingDirectCall();
      }
      if (!stream) return;
      let peer=peers.get(id) || makePeer(id,m.name||'Thành viên');
      peer.expectVideo = m.video !== false && (pendingDirectCall?.video !== false);
      if (peer.expectVideo) watchPeerVideoFrame(id, peer, 18000);
      if(String(me.id)<String(id) && peer.pc.signalingState==='stable') await createPeerOffer(id,peer);
      return;
    }
    if (m.type === 'hello' && !stream) {
      if (incomingCallPrompts.has(id)) return;
      incomingCallPrompts.add(id);
      try {
        const mode = m.video === false || m.camera === false ? 'thoại' : 'video';
        const accept = window.confirm(`${m.name || 'Thành viên'} đang gọi ${mode} trong sảnh. Bạn có muốn tham gia không?`);
        if (accept) { show('call'); await callUp(mode === 'video', '', id); }
        else await signal({ type: 'reject', to: id });
      } finally { incomingCallPrompts.delete(id); }
      return;
    }
    if (!stream) return;
    let peer = peers.get(id);
    if (m.type === 'hello') {
      if (String(me.id) > id) return;
      peer = peer || makePeer(id, m.name || 'Thành viên');
      if (peer.offerSent) return;
      await addOutgoingTracks(peer.pc);
      peer.offerSent = true;
      await peer.pc.setLocalDescription(await peer.pc.createOffer());
      return signal({ type: 'offer', to: id, data: peer.pc.localDescription.toJSON() });
    }
    if (m.type === 'renegotiate') {
      if (String(me.id) > id) return;
      peer = peer || makePeer(id, m.name || 'Thành viên');
      const transceiver = peer.pc.getTransceivers().find(t => t.receiver?.track?.kind === 'video');
      if (transceiver && transceiver.direction === 'recvonly') transceiver.direction = 'sendrecv';
      await createPeerOffer(id, peer, m.iceRestart === true);
      return;
    }
    if (m.type === 'offer') {
      if (String(me.id) < id) return;
      peer = peer || makePeer(id, m.name || 'Thành viên');
      const pc = peer.pc;
      if (pc.signalingState !== 'stable') return;
      await pc.setRemoteDescription(m.data);
      await addOutgoingTracks(pc);
      await pc.setLocalDescription(await pc.createAnswer());
      await signal({ type: 'answer', to: id, data: pc.localDescription.toJSON() });
    } else if (m.type === 'answer' && peer) {
      if (peer.pc.signalingState === 'have-local-offer') await peer.pc.setRemoteDescription(m.data);
      if (peer.needsNegotiation) await createPeerOffer(id, peer, peer.iceRestartPending === true);
    } else if (m.type === 'ice') {
      peer = peer || makePeer(id, m.name || 'Thành viên');
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(m.data);
      else peer.ice.push(m.data);
      return;
    }
    if (peer?.pc.remoteDescription) {
      for (const candidate of peer.ice.splice(0)) await peer.pc.addIceCandidate(candidate);
    }
  }
  function renderCall() {
    const bar = $('pzlCallBar'); if (!bar) return;
    const prejoin = $('pzlMeetPrejoin');
    if (!stream) {
      if (prejoin) prejoin.hidden = false;
      bar.innerHTML = '';
      updateMeetHeader();
      return;
    }
    if (prejoin) prejoin.hidden = true;
    const mic = localMicTrack(), camera = stream.getVideoTracks().find(t => t.readyState === 'live');
    const videoActive = !!activeVideoTrack() && activeVideoTrack().enabled !== false;
    const micLabel = mic?.enabled ? 'Tắt mic' : 'Bật mic';
    const cameraLabel = screenStream ? 'Dừng chia sẻ' : (camera ? (camera.enabled ? 'Tắt camera' : 'Bật camera') : 'Bật camera');
    bar.innerHTML = `<div class="pzl-meet-controls"><button type="button" data-call="mic-toggle" class="pzl-meet-control ${mic?.enabled ? '' : 'off'}" aria-label="${micLabel}"><span>${mic?.enabled ? '🎙️' : '🔇'}</span><small>${micLabel}</small></button><button type="button" data-call="camera-toggle" class="pzl-meet-control ${videoActive ? '' : 'off'}" aria-label="${cameraLabel}"><span>${videoActive ? '📹' : '📷'}</span><small>${cameraLabel}</small></button><button type="button" data-call="screen" class="pzl-meet-control ${screenStream ? 'active' : ''}" aria-label="Chia sẻ màn hình"><span>▣</span><small>${screenStream ? 'Dừng chia sẻ' : 'Chia sẻ màn hình'}</small></button><button type="button" data-call="end" class="pzl-meet-end" aria-label="Rời cuộc gọi"><span>☎</span><small>Rời cuộc gọi</small></button></div>`;
    updateMeetHeader();
  }

  /* ---------- LiveKit SFU call layer (replaces peer-to-peer media transport) ---------- */
  let liveKitRoom = null;
  let callEpoch = 0;
  let liveKitMode = 'group';
  let activeCallVideo = true, callSpeakerEnabled = true, callConnectedAt = 0;
  let directCallPeerId = '';
  let directCallPeerName = '';
  let liveKitSdkPromise = null;
  const liveKitRemoteStreams = new Map();
  // Keep screen-share video/audio separate from each participant's camera/microphone stream.
  const liveKitRemoteScreenStreams = new Map();
  const liveKitScreenTileId = id => `screen-${String(id || '').replace(/[^\w-]/g, '')}`;

  function ensureLiveKitStyles() {
    if ($('pzlLiveKitCallStyles')) return;
    const style = document.createElement('style');
    style.id = 'pzlLiveKitCallStyles';
    style.textContent = `
      #pzl #pzlVideos.pzl-meet-group-call{grid-template-columns:repeat(auto-fit,minmax(180px,1fr));align-content:start;}
      #pzl .pzl-meet-tile{min-width:0;min-height:110px;}
      #pzl .pzl-meet-tile video{display:block;}
      /* Call mode hides the lobby chrome and gives the video room the full viewport. */
      #pzl.pzl-call-mode{inset:0!important;width:100vw!important;max-width:none!important;height:100dvh;height:100svh;overflow:hidden;padding:0!important;}
      #pzl.pzl-call-mode>header,#pzl.pzl-call-mode>#pzlLobbyStatus,#pzl.pzl-call-mode>nav{display:none!important;}
      #pzl.pzl-call-mode>main{display:flex;flex:1 1 auto;width:100%!important;max-width:none!important;height:100%;min-height:0;margin:0!important;padding:0!important;overflow:hidden;}
      #pzl.pzl-call-mode #pzlPane-call{width:100%!important;max-width:none!important;height:100%;max-height:100%;min-height:0;border-radius:0!important;}
      #pzl.pzl-call-mode .pzl-meet-head{flex:0 0 auto;padding:calc(7px + env(safe-area-inset-top,0px)) 12px 7px;}
      #pzl .pzl-meet-minimize{width:auto;min-width:92px!important;height:36px;min-height:36px!important;padding:0 10px!important;border-radius:12px!important;font-size:12px!important;line-height:1.1;white-space:nowrap;}
      @media(max-width:520px){#pzl.pzl-call-mode .pzl-meet-head{gap:7px;padding-left:9px;padding-right:9px;}#pzl.pzl-call-mode .pzl-meet-count{font-size:9px;padding:5px 6px;}}
      #pzl.pzl-call-mode .pzl-meet-stage{flex:1 1 0;min-height:0;max-height:none;overflow:auto;align-items:flex-start;overscroll-behavior:contain;}
      #pzl.pzl-call-mode #pzlCallBar{position:sticky;bottom:0;z-index:4;padding-bottom:max(8px,env(safe-area-inset-bottom));background:rgba(8,18,32,.98);}
      #pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px;align-content:start;}
      #pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call .pzl-meet-tile{min-height:clamp(92px,15vh,145px);max-height:none;aspect-ratio:4/3;border-radius:11px;}
      #pzIncomingCallModal{position:fixed;inset:0;z-index:1000000;display:grid;place-items:center;padding:20px;background:rgba(5,12,24,.72);backdrop-filter:blur(12px);}
      #pzIncomingCallModal[hidden]{display:none!important;}
      #pzIncomingCallModal .pz-call-incoming-card{width:min(390px,100%);padding:28px 22px 22px;border:1px solid rgba(255,255,255,.22);border-radius:28px;background:linear-gradient(145deg,#163d58,#101b32 72%);color:#f8fafc;text-align:center;box-shadow:0 24px 80px rgba(0,0,0,.48);display:flex;flex-direction:column;align-items:center;gap:10px;}
      #pzIncomingCallModal .pz-call-incoming-icon{width:76px;height:76px;display:grid;place-items:center;border-radius:24px;background:linear-gradient(135deg,#1fc7b0,#2477d5);font-size:34px;box-shadow:0 0 0 9px rgba(45,212,191,.12);margin-bottom:8px;}
      #pzIncomingCallModal .pz-call-incoming-kicker{font-size:11px;letter-spacing:.18em;font-weight:900;color:#80e9dc;}
      #pzIncomingCallModal #pzIncomingCallTitle{font-size:23px;line-height:1.2;overflow-wrap:anywhere;}
      #pzIncomingCallModal #pzIncomingCallKind{font-size:13px;color:#b8c8d9;}
      #pzIncomingCallModal .pz-call-incoming-actions{display:flex;gap:12px;width:100%;margin-top:18px;}
      #pzIncomingCallModal .pz-call-incoming-actions button{flex:1;min-height:48px;border:0;border-radius:15px;font-weight:850;color:white;background:#c63c54;}
      #pzIncomingCallModal .pz-call-incoming-actions button[data-incoming-accept]{background:#0eaa82;}
      #pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call .pzl-meet-tile video{aspect-ratio:4/3;object-fit:cover;}
      @media(min-width:701px){
        #pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call{grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:12px;align-content:start;}
        #pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call .pzl-meet-tile{min-height:160px;max-height:32vh;}
      }
      /* Screen shares get their own wide tile instead of competing with the camera track. */
      #pzl.pzl-call-mode #pzlVideos .pzl-meet-screen-tile{grid-column:1/-1!important;width:100%;aspect-ratio:16/9;min-height:clamp(180px,32vh,420px);max-height:60vh;background:#050b14;border:1px solid #64748b;}
      #pzl.pzl-call-mode #pzlVideos .pzl-meet-screen-tile video{object-fit:contain!important;background:#050b14;}
      #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one .pzl-meet-screen-tile{position:relative!important;inset:auto!important;height:auto!important;max-height:60vh;min-height:clamp(180px,32vh,420px);}
      #pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call .pzl-meet-screen-tile{grid-column:1/-1!important;}
      @media(max-width:700px){#pzl.pzl-call-mode #pzlVideos .pzl-meet-screen-tile{min-height:clamp(150px,28vh,260px);max-height:42vh;}}
      @media(min-width:701px){#pzl.pzl-call-mode #pzlVideos .pzl-meet-screen-tile{min-height:260px;max-height:62vh;}}
      @media(max-width:700px){
        #pzl.pzl-call-mode .pzl-meet-head{gap:7px;padding-left:10px;padding-right:10px;}
        #pzl.pzl-call-mode .pzl-meet-head b{font-size:12px;}
        #pzl.pzl-call-mode .pzl-meet-count{font-size:10px;padding:5px 8px;}
        #pzl.pzl-call-mode .pzl-meet-stage{padding:7px;}
        #pzl.pzl-call-mode .pzl-meet-controls{gap:6px;}
        #pzl.pzl-call-mode .pzl-meet-control{width:62px;min-width:0;min-height:54px!important;padding:5px 3px!important;}
        #pzl.pzl-call-mode .pzl-meet-end{min-width:66px;min-height:54px!important;padding:5px 4px!important;}
      }
    `;
    document.head.appendChild(style);
  }

  function loadLiveKitClient() {
    if (window.LivekitClient?.Room) return Promise.resolve(window.LivekitClient);
    if (liveKitSdkPromise) return liveKitSdkPromise;
    liveKitSdkPromise = new Promise((resolve, reject) => {
      const existing = document.querySelector('script[data-pz-livekit-sdk="1"]');
      const script = existing || document.createElement('script');
      const timer = setTimeout(() => reject(new Error('Không tải được thư viện gọi video LiveKit. Kiểm tra kết nối mạng rồi thử lại.')), 15000);
      const finish = () => {
        clearTimeout(timer);
        if (window.LivekitClient?.Room) resolve(window.LivekitClient);
        else reject(new Error('Thư viện LiveKit đã tải nhưng không khởi tạo được.'));
      };
      script.addEventListener('load', finish, { once: true });
      script.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Không tải được LiveKit SDK từ CDN.')); }, { once: true });
      if (!existing) {
        script.src = 'https://cdn.jsdelivr.net/npm/livekit-client@2.26.3/dist/livekit-client.umd.min.js';
        script.async = true;
        script.crossOrigin = 'anonymous';
        script.dataset.pzLivekitSdk = '1';
        document.head.appendChild(script);
      }
    }).catch(error => { liveKitSdkPromise = null; throw error; });
    return liveKitSdkPromise;
  }

  async function refreshLiveKitLobbyPresence() {
    if (!me?.token) throw new Error('Phiên phòng chat chưa sẵn sàng. Hãy vào lại Sảnh Trà Đá trước khi gọi.');
    const tokenLength = String(me.token).length;
    if (tokenLength < 40 || tokenLength > 200) throw new Error('Token thành viên không hợp lệ. Hãy tải lại Sảnh Trà Đá để đồng bộ phiên.');

    // pz_lobby_video_auth accepts only a member whose last_seen is recent.
    // Refresh the correct heartbeat immediately before requesting a LiveKit JWT.
    if (me.isOwnerLounge) {
      const ownerToken = String(window.PZOwner?.token?.() || '');
      if (ownerToken.length < 40 || ownerToken.length > 200) {
        throw new Error('Phiên chủ sân chưa sẵn sàng để gọi. Hãy đăng nhập lại chủ sân rồi mở Sảnh Trà Đá.');
      }
      const heartbeat = await rpcWithTimeout('pz_lobby_owner_ping', { p_owner: ownerToken, p_token: me.token }, 10000);
      if (heartbeat?.status !== 'ok') {
        throw new Error(heartbeat?.status === 'gone'
          ? 'Phiên giao lưu của chủ sân không còn trong sảnh. Hãy vào lại Sảnh Trà Đá rồi gọi lại.'
          : 'Không xác thực được phiên chủ sân trước cuộc gọi. Hãy đăng nhập lại chủ sân.');
      }
      return ownerToken;
    }

    let heartbeat = await rpcWithTimeout('pz_lobby_ping', { p_token: me.token }, 10000);
    if (heartbeat?.status === 'gone' && me.sessionId && session?.sessionId === me.sessionId) {
      // A stale local lobby token can be rotated without creating a new attendance.
      const previousId = String(me.id || '');
      const resumed = await rpcWithTimeout('pz_lobby_resume', { p_session_id: me.sessionId }, 12000);
      if (resumed?.status === 'ok' && resumed.token) {
        me = Object.assign({}, me, {
          token: String(resumed.token), id: String(resumed.id || me.id),
          ready: !!resumed.ready,
          queueStatus: resumed.queue_status || me.queueStatus,
          queueSessionId: resumed.queue_session_id || me.queueSessionId,
          timeSlots: Array.isArray(resumed.time_slots) ? resumed.time_slots : (me.timeSlots || []),
          social: !!(resumed.social || me.social),
          socialOnly: !!(resumed.is_social_only || resumed.daily_reset_required || me.socialOnly),
          attendanceDate: resumed.attendance_date || me.attendanceDate || null,
          ticketStartedAt: resumed.ticket_started_at || me.ticketStartedAt || null
        });
        keep();
        if (previousId && previousId !== String(me.id)) connect();
        heartbeat = await rpcWithTimeout('pz_lobby_ping', { p_token: me.token }, 10000);
      }
    }
    if (heartbeat?.status === 'session_expired') throw new Error('Phiên đăng nhập PeakZone đã hết hạn. Hãy đăng nhập lại rồi vào Sảnh Trà Đá để gọi.');
    if (heartbeat?.status !== 'ok') throw new Error('Phiên thành viên không còn hợp lệ (' + String(heartbeat?.status || 'không rõ') + '). Hãy vào lại Sảnh Trà Đá rồi thử gọi lại.');
    return '';
  }

  async function requestLiveKitAccess(targetMemberId = '') {
    if (!me?.token) throw new Error('Phiên phòng chat chưa sẵn sàng. Hãy thoát phòng và vào lại.');
    const ownerToken = await refreshLiveKitLobbyPresence();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/pz-lobby-livekit-token`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: SUPABASE_KEY
        },
        body: JSON.stringify({
          p_token: me.token,
          ...(ownerToken ? { p_owner: ownerToken } : {}),
          ...(targetMemberId ? { p_target_member_id: String(targetMemberId) } : {})
        }),
        cache: 'no-store',
        signal: controller.signal
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const message = String(data.error || `LiveKit token HTTP ${response.status}`);
        if (response.status === 401) {
          if (data.code === 'OWNER_SESSION_INVALID') throw new Error('Phiên chủ sân không được xác thực bởi Supabase. Hãy đăng nhập lại chủ sân rồi mở lại Sảnh Trà Đá.');
          if (data.code === 'MEMBER_NOT_ACTIVE') throw new Error('Phiên thành viên không còn hoạt động trong Sảnh Trà Đá. Hãy vào lại sảnh rồi gọi lại.');
          throw new Error('Supabase từ chối xác thực phiên gọi (401). Hãy kiểm tra SQL76 và triển khai pz-lobby-livekit-token với verify_jwt=false.');
        }
        if (response.status === 403) throw new Error('Người nhận không còn ở phòng hoặc không cùng phòng chat.');
        if (response.status === 503 && data.code === 'MIGRATION_REQUIRED') throw new Error(message);
        if (response.status === 503 && data.code === 'VIDEO_AUTH_RPC_ERROR') throw new Error('RPC xác thực cuộc gọi chưa chạy đúng. Hãy kiểm tra migration SQL76 và quyền service_role.');
        if (response.status === 503) throw new Error('LiveKit chưa được cấu hình đủ LIVEKIT_URL, LIVEKIT_API_KEY và LIVEKIT_API_SECRET trong Supabase Secrets.');
        throw new Error(message);
      }
      if (!data.url || !data.token || !data.roomName) throw new Error('Supabase chưa trả đủ thông tin kết nối LiveKit.');
      if (!/^wss:\/\//i.test(String(data.url))) throw new Error('LIVEKIT_URL phải bắt đầu bằng wss://.');
      return data;
    } finally { clearTimeout(timer); }
  }

  function liveKitLocalTracks() {
    const participant = liveKitRoom?.localParticipant;
    if (!participant) return [];
    return [...participant.trackPublications.values()]
      .map(publication => publication.track?.mediaStreamTrack)
      .filter(track => track && track.readyState === 'live');
  }

  function syncLiveKitLocalMirror() {
    if (!liveKitRoom) return;
    const LK = window.LivekitClient;
    const participant = liveKitRoom.localParticipant;
    const cameraPublication = participant.getTrackPublication?.(LK.Track.Source.Camera);
    const micPublication = participant.getTrackPublication?.(LK.Track.Source.Microphone);
    const cameraTrack = cameraPublication?.track?.mediaStreamTrack || null;
    const micTrack = micPublication?.track?.mediaStreamTrack || null;
    stream = new MediaStream([cameraTrack, micTrack].filter(track => track && track.readyState === 'live'));

    const screenPublication = participant.getTrackPublication?.(LK.Track.Source.ScreenShare);
    screenTrack = screenPublication?.track?.mediaStreamTrack || null;
    screenStream = screenTrack ? new MediaStream([screenTrack]) : null;
    refreshLocalTile();

    const localScreenId = liveKitScreenTileId('me');
    if (screenStream && screenTrack?.readyState === 'live') {
      tile(localScreenId, `${myName()} · Màn hình`, screenStream, 'Bạn đang chia sẻ màn hình');
    } else {
      $("pzlVid-" + localScreenId)?.remove();
    }
    renderCall();
  }

  function liveKitMemberName(participant) {
    const id = String(participant?.identity || '');
    return participant?.name || member(id)?.name || (id === me?.id ? myName() : 'Thành viên');
  }
  function isAllowedLiveKitParticipant(participant) {
    const id = String(participant?.identity || '');
    // Private sessions render only the invited peer plus the local caller.
    // The token service must also set maxParticipants=2 to enforce this server-side.
    return liveKitMode !== 'direct' || !directCallPeerId || id === directCallPeerId;
  }

  function ensureLiveKitParticipantTile(participant, status = 'Đang kết nối…') {
    const id = String(participant?.identity || '').replace(/[^\w-]/g, '');
    if (!id || id === me?.id || !isAllowedLiveKitParticipant(participant)) return;
    const name = liveKitMemberName(participant);
    let remote = liveKitRemoteStreams.get(id);
    if (!remote) { remote = new MediaStream(); liveKitRemoteStreams.set(id, remote); }
    if (!peers.has(id)) peers.set(id, { name, remoteStream: remote, videoFrameTimer: null, liveKit: true });
    const state = mediaStates.get(id) || {
      mic: participant?.isMicrophoneEnabled !== false,
      camera: participant?.isCameraEnabled !== false,
      sharing: participant?.isScreenShareEnabled === true
    };
    mediaStates.set(id, state);
    tile(id, name, remote, status);
  }

  function attachLiveKitRemoteTrack(track, participant, publication = null) {
    const id = String(participant?.identity || '').replace(/[^\w-]/g, '');
    if (!id || id === me?.id || !isAllowedLiveKitParticipant(participant) || !track?.mediaStreamTrack) return;
    const LK = window.LivekitClient;
    const source = publication?.source || track.source || '';
    const isScreenTrack = source === LK.Track.Source.ScreenShare || source === 'screen_share';
    const isScreenAudio = source === LK.Track.Source.ScreenShareAudio || source === 'screen_share_audio';
    const nativeTrack = track.mediaStreamTrack;

    if (isScreenTrack || isScreenAudio) {
      let screen = liveKitRemoteScreenStreams.get(id);
      if (!screen) { screen = new MediaStream(); liveKitRemoteScreenStreams.set(id, screen); }
      if (!screen.getTracks().some(item => item.id === nativeTrack.id)) screen.addTrack(nativeTrack);
      const state = mediaStates.get(id) || { mic: true, camera: true, sharing: true };
      state.sharing = true;
      mediaStates.set(id, state);
      tile(liveKitScreenTileId(id), `${liveKitMemberName(participant)} · Màn hình`, screen, 'Đang chia sẻ màn hình');
      updateMeetHeader();
      return;
    }

    ensureLiveKitParticipantTile(participant, 'Đang nhận media…');
    const remote = liveKitRemoteStreams.get(id);
    if (remote && !remote.getTracks().some(item => item.id === nativeTrack.id)) remote.addTrack(nativeTrack);
    const state = mediaStates.get(id) || { mic: true, camera: true, sharing: false };
    if (source === LK.Track.Source.Camera || (track.kind === 'video' && !source)) state.camera = !track.isMuted;
    if (source === LK.Track.Source.Microphone || (track.kind === 'audio' && !source)) state.mic = !track.isMuted;
    mediaStates.set(id, state);
    tile(id, liveKitMemberName(participant), remote, 'Đã nhận media');
  }

  function detachLiveKitRemoteTrack(track, participant, publication = null) {
    const id = String(participant?.identity || '').replace(/[^\w-]/g, '');
    if (!id || !track?.mediaStreamTrack) return;
    const LK = window.LivekitClient;
    const source = publication?.source || track.source || '';
    const isScreenTrack = source === LK.Track.Source.ScreenShare || source === LK.Track.Source.ScreenShareAudio || source === 'screen_share' || source === 'screen_share_audio';
    const nativeTrack = track.mediaStreamTrack;
    if (isScreenTrack) {
      const screen = liveKitRemoteScreenStreams.get(id);
      if (screen) {
        try { screen.removeTrack(nativeTrack); } catch (_) {}
        if (!screen.getTracks().some(item => item.readyState === 'live')) {
          liveKitRemoteScreenStreams.delete(id);
          $("pzlVid-" + liveKitScreenTileId(id))?.remove();
          const state = mediaStates.get(id) || { mic: true, camera: true, sharing: false };
          state.sharing = false;
          mediaStates.set(id, state);
        } else {
          tile(liveKitScreenTileId(id), `${liveKitMemberName(participant)} · Màn hình`, screen, 'Đang chia sẻ màn hình');
        }
      }
      updateMeetHeader();
      return;
    }
    const remote = liveKitRemoteStreams.get(id);
    if (remote) {
      try { remote.removeTrack(nativeTrack); } catch (_) {}
      tile(id, liveKitMemberName(participant), remote, remote.getTracks().length ? 'Đã nhận media' : 'Đang chờ camera/micro…');
    }
  }

  function requestHighRemoteVideoQuality(participant) {
    const LK = window.LivekitClient;
    const high = LK?.VideoQuality?.HIGH;
    for (const publication of participant?.trackPublications?.values?.() || []) {
      if (publication?.kind !== 'video' && publication?.source !== LK?.Track?.Source?.Camera) continue;
      try { publication.setSubscribed?.(true); } catch (_) {}
      try { if (high !== undefined) publication.setVideoQuality?.(high); } catch (_) {}
    }
  }

  function bindLiveKitEvents(room) {
    const LK = window.LivekitClient;
    const E = LK.RoomEvent;
    if (E.TrackPublished) room.on(E.TrackPublished, (publication, participant) => {
      if (liveKitMode === 'direct' && !isAllowedLiveKitParticipant(participant)) {
        try { publication?.setSubscribed?.(false); } catch (_) {}
      }
    });
    room.on(E.ParticipantConnected, participant => {
      if (!isAllowedLiveKitParticipant(participant)) {
        console.warn('[PeakZone private call] Ignored non-invited participant', participant?.identity);
        toast('Cuộc gọi riêng chỉ hiển thị người được mời.', 'warning');
        for (const publication of participant?.trackPublications?.values?.() || []) {
          try { publication.setSubscribed?.(false); } catch (_) {}
        }
        return;
      }
      ensureLiveKitParticipantTile(participant, 'Đã vào phòng · đang chờ media');
      requestHighRemoteVideoQuality(participant);
      updateMeetHeader();
    });
    room.on(E.ParticipantDisconnected, participant => closePeer(String(participant.identity || '')));
    room.on(E.TrackSubscribed, (track, publication, participant) => attachLiveKitRemoteTrack(track, participant, publication));
    room.on(E.TrackUnsubscribed, (track, publication, participant) => detachLiveKitRemoteTrack(track, participant, publication));
    if (E.LocalTrackPublished) room.on(E.LocalTrackPublished, publication => {
      if (publication?.source === LK.Track.Source.ScreenShare) syncLiveKitLocalMirror();
    });
    if (E.LocalTrackUnpublished) room.on(E.LocalTrackUnpublished, publication => {
      if (publication?.source === LK.Track.Source.ScreenShare) syncLiveKitLocalMirror();
    });
    room.on(E.TrackMuted, (publication, participant) => {
      const id = String(participant?.identity || '');
      if (id && id !== me?.id) {
        mediaStates.set(id, { mic: participant.isMicrophoneEnabled !== false, camera: participant.isCameraEnabled !== false, sharing: participant.isScreenShareEnabled === true });
        const figure = $('pzlVid-' + id); if (figure) paint(figure);
      }
    });
    room.on(E.TrackUnmuted, (publication, participant) => {
      const id = String(participant?.identity || '');
      if (id && id !== me?.id) {
        mediaStates.set(id, { mic: participant.isMicrophoneEnabled !== false, camera: participant.isCameraEnabled !== false, sharing: participant.isScreenShareEnabled === true });
        const figure = $('pzlVid-' + id); if (figure) paint(figure);
      }
    });
    room.on(E.ActiveSpeakersChanged, speakers => {
      document.querySelectorAll('#pzlVideos .pzl-meet-tile').forEach(el => {
        const active = speakers.some(participant => String(participant.identity) === el.id.slice('pzlVid-'.length));
        el.classList.toggle('pzl-speaking', active);
      });
    });
    room.on(E.Reconnecting, () => {
      const status = $('pzlMeetStatus'); if (status) status.textContent = 'Mạng chập chờn · đang kết nối lại…';
    });
    room.on(E.Reconnected, () => {
      const status = $('pzlMeetStatus'); if (status) status.textContent = 'Đã kết nối lại';
      updateMeetHeader();
    });
    room.on(E.Disconnected, () => {
      if (liveKitRoom !== room) return;
      callEpoch++; connectingCall=false;
      const endedDirectCall = takeActiveDirectCall();
      liveKitRoom = null; stream = null; screenStream = null; screenTrack = null;
      peers.clear(); mediaStates.clear(); liveKitRemoteStreams.clear(); liveKitRemoteScreenStreams.clear(); directCallPeerId = ''; directCallPeerName = ''; liveKitMode = 'group'; activeCallVideo = true; callConnectedAt = 0; callSpeakerEnabled = true;
      $('pzl')?.classList.remove('pzl-direct-call-mode');
      document.querySelectorAll('#pzlVideos figure').forEach(el => el.remove());
      renderCall(); updateMeetHeader();
      persistDirectCallHistory(endedDirectCall);
      if (tab === 'call') show('list');
      toast('Cuộc gọi đã ngắt kết nối.', 'info');
    });
    room.on(E.TrackSubscriptionFailed, (trackSid, participant) => {
      const id = String(participant?.identity || '');
      const remote = liveKitRemoteStreams.get(id) || new MediaStream();
      tile(id, liveKitMemberName(participant), remote, 'Chưa nhận được media · chạm thử kết nối lại');
    });
  }

  async function waitForDirectCallDecision(callId, timeoutMs = 45000) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const result = typeof window.pzGetCallStatus === 'function'
        ? await window.pzGetCallStatus(callId).catch(() => null) : null;
      const status = String(result?.status || '');
      if (status === 'accepted' || status === 'declined' || status === 'missed' || status === 'cancelled' || status === 'failed' || status === 'expired') return status;
      await new Promise(resolve => setTimeout(resolve, 1300));
    }
    return 'timeout';
  }

  async function callUp(video, targetId = '', acceptFrom = '', callMode = '') {
    if (liveKitRoom || connectingCall) return toast('Bạn đang ở trong một cuộc gọi.', 'info');
    if (!me?.token) return toast('Hãy vào phòng Trà đá Vân Trì trước khi gọi.', 'error');
    if (!window.isSecureContext) return toast('Cuộc gọi cần website HTTPS.', 'error');
    if (!navigator.mediaDevices?.getUserMedia) return toast('Trình duyệt chưa hỗ trợ micro/camera. Hãy dùng Chrome hoặc Safari mới nhất.', 'error');
    if (imMuted()) return toast('Bạn đang bị chủ sân khóa micro và camera.', 'error');

    const mode = callMode || ((targetId || acceptFrom) ? 'direct' : 'group');
    const target = mode === 'direct' ? String(targetId || acceptFrom || '') : '';
    if (mode === 'direct' && !target) return toast('Không xác định được người nhận cuộc gọi.', 'error');
    let room = null;
    const epoch = ++callEpoch;
    const cancelled = () => epoch !== callEpoch;
    function releaseCancelledRoom() {
      if (!room) return;
      for (const pub of room.localParticipant?.trackPublications?.values?.() || []) {
        try { pub.track?.stop(); } catch {}
      }
      try { Promise.resolve(room.disconnect()).catch(()=>{}); } catch {}
    }
    let outgoingCallId = '';
    let acceptedDirectCallId = '';
    // Capture the incoming invitation ID before connecting. The callee's
    // incomingCallForAccept is cleared after the accept signal is sent, but the
    // ID is also needed later to let the caller persist the completed-call log.
    if (mode === 'direct' && acceptFrom) {
      acceptedDirectCallId = String(incomingCallForAccept?.callId || activeNativeCallId || '');
    }
    connectingCall = true; liveKitMode = mode; activeCallVideo = !!video; callSpeakerEnabled = true; callConnectedAt = 0; directCallPeerId = target;
    directCallPeerName = mode === 'direct' ? (member(target)?.name || chatPeerName(target) || 'Cuộc gọi riêng') : '';
    renderCall(); updateMeetHeader(); ensureLiveKitStyles();
    try {
      // Validate/refresh the caller's lobby session before creating a call invite.
      // This prevents sending a push invitation that can only fail later at LiveKit auth.
      await refreshLiveKitLobbyPresence();
      if (cancelled()) return releaseCancelledRoom();
      if (targetId) {
        // Ring/push first. A former member re-enters with their existing guest session
        // from the notification before the LiveKit token is requested.
        outgoingCallId = window.crypto?.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); });
        acceptedDirectCallId = outgoingCallId;
        pendingDirectCall = { id:target, callId:outgoingCallId, video:!!video, timer:null };
        await signal({ type:'call-invite', to:target, video:!!video, callId:outgoingCallId });
        if (cancelled()) return releaseCancelledRoom();
        if (tab !== 'call') show('call');
        const decision = await waitForDirectCallDecision(outgoingCallId, 45000);
        if (cancelled()) return releaseCancelledRoom();
        if (decision !== 'accepted') {
          pull();
          if (decision === 'timeout' || decision === 'expired' || decision === 'failed' || decision === 'missed') {
            try { await window.pzUpdateCallStatus?.({ callId:outgoingCallId }, 'missed'); } catch (_) {}
            try { await signal({ type:'call-cancel', to:target, callId:outgoingCallId }); } catch (_) {}
            toast('Gọi nhỡ. Người nhận không trả lời hoặc cuộc gọi không kết nối được.', 'info');
          } else if (decision === 'declined') toast('Người nhận từ chối cuộc gọi.', 'info');
          else toast('Cuộc gọi đã được hủy.', 'info');
          clearPendingDirectCall();
          show('chat');
          return;
        }
      }

      const LK = await loadLiveKitClient();
      if (cancelled()) return releaseCancelledRoom();
      const access = await requestLiveKitAccess(target);
      if (cancelled()) return releaseCancelledRoom();
      const cameraResolution = LK.VideoPresets?.h1080?.resolution || LK.VideoPresets?.h720?.resolution || { width: 1280, height: 720, frameRate: 30 };
      const roomOptions = {
        adaptiveStream: true,
        dynacast: true,
        disconnectOnPageLeave: true,
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        videoCaptureDefaults: { resolution: cameraResolution, facingMode: 'user' },
        videoPublishDefaults: { simulcast: true, videoEncoding: { maxBitrate: 2800000, maxFramerate: 30 } }
      };
      room = new LK.Room(roomOptions);
      liveKitRoom = room;
      bindLiveKitEvents(room);
      room.prepareConnection?.(access.url, access.token);
      await room.connect(access.url, access.token);
      if (cancelled()) return releaseCancelledRoom();
      callConnectedAt = Date.now();
      if (mode === 'direct' && acceptedDirectCallId) {
        activeDirectCallId = acceptedDirectCallId;
        activeDirectCallIsCaller = !!targetId;
        activeDirectCallStartedAt = Date.now();
      }
      if (mode === 'direct' && target) {
        try { room.localParticipant.setTrackSubscriptionPermissions(false, [{ participantIdentity:target, allowAll:true }]); }
        catch (permissionError) { console.warn('[PeakZone direct call track permissions]', permissionError); }
      }
      try { await room.localParticipant.setName?.(myName()); } catch (_) {}
      if (cancelled()) return releaseCancelledRoom();
      if (video && typeof room.localParticipant.enableCameraAndMicrophone === 'function') {
        await room.localParticipant.enableCameraAndMicrophone();
      } else {
        await room.localParticipant.setMicrophoneEnabled(true);
      if (cancelled()) return releaseCancelledRoom();
        if (video) {
          try { await room.localParticipant.setCameraEnabled(true, { resolution:cameraResolution, facingMode:'user' }, { simulcast:true, videoEncoding:{maxBitrate:2800000,maxFramerate:30} }); }
          catch (cameraError) { console.warn('[PeakZone LiveKit camera]', cameraError); toast('Chưa bật được camera; bạn vẫn có thể tiếp tục gọi thoại.', 'warning'); }
        }
      }
      if (cancelled()) return releaseCancelledRoom();
      syncLiveKitLocalMirror();
      for (const participant of room.remoteParticipants.values()) {
        if (!isAllowedLiveKitParticipant(participant)) {
          for (const publication of participant?.trackPublications?.values?.() || []) { try { publication.setSubscribed?.(false); } catch (_) {} }
          continue;
        }
        ensureLiveKitParticipantTile(participant, 'Đã vào phòng · đang chờ media');
        requestHighRemoteVideoQuality(participant);
        for (const publication of participant.trackPublications.values()) if (publication.track) attachLiveKitRemoteTrack(publication.track, participant, publication);
      }
      if (targetId) {
        // The caller's accepted invite ID was captured before connecting. Do not
        // leave a ringing-state pendingDirectCall after the call is established.
      } else if (acceptFrom) {
        const acceptedCallId = String(incomingCallForAccept?.callId || activeNativeCallId || '');
        acceptedDirectCallId = acceptedCallId;
        await signal({ type:'call-accept', to:String(acceptFrom), video:!!video, ...(acceptedCallId ? { callId:acceptedCallId } : {}), ...selfMediaState() });
        incomingCallForAccept = null;
      } else if (mode !== 'group') {
        // The venue-wide room is self-service: LiveKit participant events are the
        // source of presence; no invitation/hello broadcast is required.
        await signal({ type:'hello', video:!!video, ...selfMediaState() });
      }
      renderCall(); updateMeetHeader();
      if (cancelled()) return releaseCancelledRoom();
      if (tab !== 'call') show('call');
      toast(mode === 'direct' ? 'Đã kết nối phòng gọi riêng.' : 'Đã tham gia Phòng Video chung Vân Trì.', 'success');
    } catch (error) {
      if (cancelled()) return releaseCancelledRoom();
      console.warn('[PeakZone LiveKit connect]', error);
      if (acceptedDirectCallId && activeDirectCallId === acceptedDirectCallId) takeActiveDirectCall();
      if (outgoingCallId) {
        try { await window.pzUpdateCallStatus?.({ callId:outgoingCallId }, 'missed'); } catch (_) {}
        try { await signal({ type:'call-cancel', to:target, callId:outgoingCallId }); } catch (_) {}
        toast('Gọi nhỡ. Không kết nối được cuộc gọi.', 'warning');
      } else {
        const message = String(error?.message || 'Không kết nối được LiveKit.');
        toast(message, 'error');
      }
      clearPendingDirectCall();
      if (room && liveKitRoom === room) { liveKitRoom = null; try { room.disconnect(); } catch (_) {} }
      stream?.getTracks?.().forEach(track => { try { track.stop(); } catch (_) {} });
      stream = null; screenStream = null; screenTrack = null;
      peers.clear(); mediaStates.clear(); liveKitRemoteStreams.clear(); liveKitRemoteScreenStreams.clear(); directCallPeerId = ''; directCallPeerName = ''; liveKitMode = 'group'; activeCallVideo = true; callConnectedAt = 0; callSpeakerEnabled = true;
      renderCall(); updateMeetHeader();
      if (tab === 'call') show('list');
    } finally {
      if (!cancelled()) { connectingCall = false; renderCall(); updateMeetHeader(); }
    }
  }

  async function onRtc(message) {
    if (!me || !message || !message.from) return;
    const id = String(message.from).replace(/[^\w-]/g, '');
    if (!id || id === me.id || (message.to && String(message.to) !== String(me.id))) return;
    if (message.type === 'media-state') {
      mediaStates.set(id, { mic: message.mic !== false, camera: message.camera !== false, sharing: message.sharing === true });
      const figure = $('pzlVid-' + id); if (figure) paint(figure);
      return;
    }
    if (message.type === 'call-accept') {
      if (pendingDirectCall?.id === id) clearPendingDirectCall();
      return;
    }
    if (message.type === 'call-reject' || message.type === 'reject') {
      if (pendingDirectCall?.id === id) {
        clearPendingDirectCall();
        if (liveKitRoom && liveKitMode === 'direct' && directCallPeerId === id) hangUp(false);
        if (tab === 'call') show('chat');
      }
      pull();
      toast(`${message.name || 'Thành viên'} không nhận cuộc gọi.`, 'info');
      return;
    }
    if (message.type === 'call-cancel' || message.type === 'bye') {
      incomingCallPromptFinish.get(id)?.(false);
      if (liveKitMode === 'direct' && directCallPeerId === id) {
        hangUp(false);
        if (tab === 'call') show('chat');
      }
      return;
    }
    if (message.type === 'call-invite') {
      const callId = String(message.callId || '');
      const acceptedByNative = !!callId && nativeAcceptedCallIds.delete(callId);
      if (acceptedByNative) { activeNativeCallId = callId; nativeIncomingCallAccepted = true; }
      if (isNativeCallClientEnabled() && callId) {
        // PushKit/FCM owns the incoming-call surface on native builds. Do not
        // overlay a second JavaScript prompt; answer from CallKit/CallStyle starts LiveKit.
        if (acceptedByNative && !liveKitRoom && !connectingCall) {
          directCallPeerName = String(message.name || member(id)?.name || 'Thành viên');
          incomingCallForAccept = { id, callId };
          show('call');
          await callUp(message.video !== false, '', id, 'direct');
        }
        return;
      }
      notifyPhone(`${message.name || member(id)?.name || 'Thành viên'} đang gọi bạn`, message.video === false ? 'Cuộc gọi thoại đến' : 'Cuộc gọi video đến', `pz-call-${id}`);
      if (acceptedByNative && !liveKitRoom && !connectingCall) {
        directCallPeerName = String(message.name || member(id)?.name || 'Thành viên');
        incomingCallForAccept = { id, callId };
        show('call');
        await callUp(message.video !== false, '', id, 'direct');
        return;
      }
      if (liveKitRoom && liveKitMode === 'direct' && directCallPeerId === id && activeNativeCallId === callId) return;
      if (liveKitRoom || connectingCall || incomingCallPrompts.has(id)) {
        await signal({ type: 'call-reject', to: id, callId });
        return;
      }
      incomingCallPrompts.add(id);
      try {
        const wantsVideo = message.video !== false;
        incomingCallForAccept = { id, callId };
        const accepted = await promptIncomingCall(message.name || member(id)?.name || 'Thành viên', wantsVideo, false, id);
        if (accepted) { directCallPeerName = String(message.name || member(id)?.name || 'Thành viên'); show('call'); await callUp(wantsVideo, '', id, 'direct'); }
        else { incomingCallForAccept = null; await signal({ type: 'call-reject', to: id, callId }); }
      } finally { incomingCallPrompts.delete(id); }
      return;
    }
    if (message.type === 'hello') {
      if (liveKitRoom || connectingCall || incomingCallPrompts.has(id)) {
        if (liveKitMode === 'direct') await signal({ type: 'reject', to: id });
        return;
      }
      incomingCallPrompts.add(id);
      try {
        const wantsVideo = message.video !== false && message.camera !== false;
        const accepted = await promptIncomingCall(message.name || member(id)?.name || 'Thành viên', wantsVideo, true, id);
        if (accepted) { show('call'); await callUp(wantsVideo, '', id, 'group'); }
        else await signal({ type: 'reject', to: id });
      } finally { incomingCallPrompts.delete(id); }
    }
  }

  async function toggleMic() {
    if (!liveKitRoom) return;
    try {
      const participant = liveKitRoom.localParticipant;
      await participant.setMicrophoneEnabled(!participant.isMicrophoneEnabled);
      syncLiveKitLocalMirror();
      await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
    } catch (error) { toast('Không đổi được micro. Hãy kiểm tra quyền micro của trình duyệt.', 'error'); }
  }

  async function toggleCamera() {
    if (!liveKitRoom || imMuted()) return;
    try {
      const participant = liveKitRoom.localParticipant;
      await participant.setCameraEnabled(!participant.isCameraEnabled);
      syncLiveKitLocalMirror();
      await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
    } catch (error) { toast('Không đổi được camera. Hãy kiểm tra quyền camera của trình duyệt.', 'error'); }
  }

  async function toggleScreenShare() {
    if (!liveKitRoom) return;
    const shareRoom = liveKitRoom;
    const displayMedia = navigator.mediaDevices?.getDisplayMedia;
    if (typeof displayMedia !== 'function') {
      const mobile = !!(window.matchMedia && window.matchMedia('(max-width: 1024px)').matches);
      toast(mobile
        ? 'Trình duyệt trên điện thoại này chưa hỗ trợ chia sẻ màn hình trong website. Hãy thử Safari/iOS hoặc trình duyệt mới có hỗ trợ Screen Capture; một số bản Chrome Android không hỗ trợ tính năng này.'
        : 'Trình duyệt này chưa hỗ trợ chia sẻ màn hình. Hãy cập nhật Chrome, Edge hoặc Firefox và mở website bằng HTTPS.', 'warning');
      return;
    }
    try {
      const participant = liveKitRoom.localParticipant;
      if (typeof participant.setScreenShareEnabled !== 'function') throw new Error('LiveKit SDK chưa hỗ trợ chia sẻ màn hình trên trình duyệt này.');
      const enable = participant.isScreenShareEnabled !== true;
      if (enable) {
        // This method must run directly from the user's button gesture so the browser can show its picker.
        const publication = await participant.setScreenShareEnabled(true, { audio: false, contentHint: 'detail' });
        if (liveKitRoom !== shareRoom) {
          publication?.track?.stop();
          await participant.setScreenShareEnabled(false);
          return;
        }
        if (!participant.isScreenShareEnabled && !publication) throw new Error('Trình duyệt không tạo được luồng màn hình. Hãy kiểm tra quyền chia sẻ màn hình.');
      } else {
        await participant.setScreenShareEnabled(false);
      }
      syncLiveKitLocalMirror();
      await signal(Object.assign({ type: 'media-state' }, selfMediaState()));
    } catch (error) {
      console.warn('[PeakZone screen share]', error?.name || 'Error', error?.message || error);
      if (error?.name === 'NotAllowedError' || error?.name === 'AbortError') {
        toast('Bạn đã hủy hoặc chưa cấp quyền chọn màn hình. Hãy bấm Chia sẻ màn hình và chọn cửa sổ/màn hình muốn chia sẻ.', 'info');
      } else if (error?.name === 'NotReadableError') {
        toast('Không thể đọc màn hình đang chọn. Hãy đóng hộp thoại chia sẻ khác rồi thử lại.', 'error');
      } else {
        toast(error?.message || 'Không chia sẻ được màn hình. Hãy kiểm tra hỗ trợ của trình duyệt và thử lại.', 'error');
      }
    }
  }

  function clearPendingDirectCall() {
    if (pendingDirectCall?.timer) clearTimeout(pendingDirectCall.timer);
    pendingDirectCall = null;
  }

  function takeActiveDirectCall() {
    if (!activeDirectCallId) return null;
    const call = {
      callId:activeDirectCallId,
      isCaller:activeDirectCallIsCaller,
      durationSeconds:activeDirectCallStartedAt ? Math.max(0, Math.round((Date.now()-activeDirectCallStartedAt)/1000)) : 0
    };
    activeDirectCallId = ''; activeDirectCallIsCaller = false; activeDirectCallStartedAt = 0;
    return call;
  }
  function persistDirectCallHistory(call) {
    if (!call?.callId || !me?.token) return;
    // Both participants may request completion. The Edge Function transitions
    // accepted -> completed atomically, so only one request creates the chat log;
    // this also preserves history if one participant drops unexpectedly.
    Promise.resolve(window.pzUpdateCallStatus?.({ callId:String(call.callId), durationSeconds:Number(call.durationSeconds)||0 }, 'completed'))
      .then(async result => {
        if (!result?.ok || result.logged === false) { if (me) await pull(); return; }
        if (me) await pull();
        const eventId = Number(result.event_id) || 0;
        if (eventId && dmChannel) {
          try { await dmChannel.send({ type:'broadcast', event:'d', payload:{ eventId } }); }
          catch (error) { console.warn('[PeakZone direct-call history broadcast]', error); }
        }
      })
      .catch(error => console.warn('[PeakZone direct-call history]', error?.message || error));
  }

  function hangUp(notify = true) {
    callEpoch++; connectingCall = false;
    const room = liveKitRoom;
    const endedDirectCall = takeActiveDirectCall();
    const pendingId = pendingDirectCall?.id || ''; 
    if (nativeIncomingCallAccepted && activeNativeCallId) {
      const endingId = activeNativeCallId;
      nativeEndRequestedCallIds.add(endingId);
      try { const nativePlugin = window.Capacitor?.Plugins?.PeakZoneCallKit || window.Capacitor?.Plugins?.PeakZoneNativeCalls; nativePlugin?.endCall?.({ callId: endingId }).catch?.(() => {}); } catch (_) {}
    }
    activeNativeCallId = ''; nativeIncomingCallAccepted = false;
    if (notify && pendingId) signal({ type: 'call-cancel', to: pendingId, callId: pendingDirectCall?.callId || '' });
    else if (notify && liveKitMode === 'direct' && directCallPeerId) signal({ type: 'bye', to: directCallPeerId });
    clearPendingDirectCall();
    liveKitRoom = null;
    if (room) {
      try {
        for (const publication of room.localParticipant.trackPublications.values()) {
          try { publication.track?.stop(); } catch (_) {}
        }
        room.disconnect();
      } catch (error) { console.warn('[PeakZone LiveKit disconnect]', error); }
    }
    stream?.getTracks?.().forEach(track => { try { track.stop(); } catch (_) {} });
    screenStream?.getTracks?.().forEach(track => { try { track.stop(); } catch (_) {} });
    stream = null; screenStream = null; screenTrack = null;
    peers.clear(); mediaStates.clear(); liveKitRemoteStreams.clear(); liveKitRemoteScreenStreams.clear(); directCallPeerId = ''; directCallPeerName = ''; liveKitMode = 'group'; activeCallVideo = true; callConnectedAt = 0; callSpeakerEnabled = true;
    $('pzl')?.classList.remove('pzl-direct-call-mode');
    document.querySelectorAll('#pzlVideos figure').forEach(el => el.remove());
    $('pzlVid-me')?.remove();
    persistDirectCallHistory(endedDirectCall);
    renderCall(); updateMeetHeader();
    if (tab === 'call') show('list');
  }

  function closePeer(id) {
    const peer = peers.get(id);
    if (peer?.videoFrameTimer) clearTimeout(peer.videoFrameTimer);
    peers.delete(id); mediaStates.delete(id); liveKitRemoteStreams.delete(id); liveKitRemoteScreenStreams.delete(id);
    $('pzlVid-' + String(id).replace(/[^\w-]/g, ''))?.remove();
    $('pzlVid-' + liveKitScreenTileId(id))?.remove();
    updateMeetHeader();
  }

  async function retryPeerFromTile(id) {
    const participant = liveKitRoom?.remoteParticipants.get(String(id));
    if (!participant) return toast('Thành viên đã rời cuộc gọi.', 'info');
    const figure = $('pzlVid-' + id);
    if (figure) tile(id, liveKitMemberName(participant), liveKitRemoteStreams.get(String(id)) || new MediaStream(), 'Đang yêu cầu nhận lại media…');
    let requested = 0;
    for (const publication of participant.trackPublications.values()) {
      if (typeof publication.setSubscribed === 'function') { publication.setSubscribed(true); requested++; }
    }
    if (!requested) toast('Chưa có camera hoặc micro được chia sẻ từ thành viên này.', 'info');
  }

  function updateMeetHeader() {
    const count = $('pzlMeetCount');
    const videoGrid = $('pzlVideos');
    const direct = liveKitMode === 'direct' && !!directCallPeerId;
    const peerName = direct ? (directCallPeerName || member(directCallPeerId)?.name || liveKitRoom?.remoteParticipants?.get(directCallPeerId)?.name || peers.get(directCallPeerId)?.name || chatPeerName(directCallPeerId) || 'Cuộc gọi riêng') : '';
    const callTitle = $('pzlCallTitle');
    if (callTitle) callTitle.textContent = direct ? peerName : 'Nhóm Vân Trì';
    const root = $('pzl');
    root?.classList.toggle('pzl-direct-call-mode', direct);
    root?.classList.toggle('pzl-audio-call-mode', !!liveKitRoom && !activeCallVideo);
    root?.classList.toggle('pzl-video-call-mode', !!liveKitRoom && activeCallVideo);
    root?.classList.toggle('pzl-group-video-mode', !!liveKitRoom && liveKitMode !== 'direct' && activeCallVideo);
    if (root) root.dataset.vtSpeaker = callSpeakerEnabled ? 'on' : 'off';
    if (count) count.hidden = direct;
    const lobbyButton = document.querySelector('#pzlPane-call .pzl-meet-minimize');
    if (lobbyButton) { lobbyButton.textContent = direct ? '⌄ Thu nhỏ' : '⌄ Sảnh chờ'; lobbyButton.setAttribute('aria-label', direct ? 'Thu nhỏ cuộc gọi riêng' : 'Về sảnh chờ'); }
    const tileCount = videoGrid?.querySelectorAll('figure:not(.pzl-meet-screen-tile)').length || 0;
    if (count) count.textContent = `${tileCount} người trong cuộc gọi`;
    if (videoGrid) {
      videoGrid.classList.toggle('pzl-meet-one-to-one', tileCount === 2);
      videoGrid.classList.toggle('pzl-meet-group-call', tileCount > 2);
      syncGroupCallInviteTile(videoGrid);
    }
    const status = $('pzlMeetStatus');
    if (status) {
      if (connectingCall) status.textContent = 'Đang kết nối…';
      else if (liveKitRoom?.state === 'connected') status.textContent = activeCallVideo ? 'Đang gọi video' : 'Đang gọi thoại';
      else if (liveKitRoom) status.textContent = 'Đang kết nối cuộc gọi…';
      else status.textContent = 'Chưa tham gia cuộc gọi';
    }
    let elapsed = $('pzlCallElapsed');
    if (liveKitRoom && !elapsed) { elapsed = document.createElement('span'); elapsed.id = 'pzlCallElapsed'; document.querySelector('#pzlPane-call .pzl-meet-head>div')?.appendChild(elapsed); }
    if (elapsed) { const seconds = callConnectedAt ? Math.max(0, Math.floor((Date.now()-callConnectedAt)/1000)) : 0; elapsed.dataset.startedAt = callConnectedAt ? String(callConnectedAt) : ''; elapsed.textContent = liveKitRoom ? `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}` : ''; elapsed.hidden = !liveKitRoom; }
    const empty = $('pzlMeetEmpty');
    if (empty) empty.hidden = !!liveKitRoom || tileCount > 0;
  }

  async function renderCall() {
    const bar = $('pzlCallBar'); if (!bar) return;
    const prejoin = $('pzlMeetPrejoin');
    if (!liveKitRoom || !stream) {
      if (prejoin) prejoin.hidden = false;
      bar.innerHTML = '';
      updateMeetHeader();
      return;
    }
    if (prejoin) prejoin.hidden = true;
    const participant = liveKitRoom.localParticipant;
    const micOn = participant.isMicrophoneEnabled === true;
    const cameraOn = participant.isCameraEnabled === true;
    const screenOn = participant.isScreenShareEnabled === true;
    const direct = liveKitMode === 'direct' && !!directCallPeerId;
    const micButton = `<button type="button" data-call="mic-toggle" class="pzl-meet-control ${micOn ? '' : 'off'}" aria-label="${micOn ? 'Tắt mic' : 'Bật mic'}"><span>${micOn ? '🎙️' : '🔇'}</span><small>${micOn ? 'Mic' : 'Bật mic'}</small></button>`;
    const endButton = `<button type="button" data-call="end" class="pzl-meet-end" aria-label="Kết thúc cuộc gọi"><span>☎</span><small>${direct ? 'Kết thúc' : 'Rời phòng'}</small></button>`;
    const speakerButton = `<button type="button" data-call="speaker-toggle" class="pzl-meet-control ${callSpeakerEnabled ? 'active' : 'off'}" aria-label="${callSpeakerEnabled ? 'Tắt loa' : 'Bật loa'}"><span>${callSpeakerEnabled ? '🔊' : '🔈'}</span><small>Loa</small></button>`;
    const cameraButton = `<button type="button" data-call="camera-toggle" class="pzl-meet-control ${cameraOn ? '' : 'off'}" aria-label="${cameraOn ? 'Tắt camera' : 'Bật camera'}"><span>${cameraOn ? '📹' : '📷'}</span><small>${cameraOn ? (direct ? 'Camera' : 'Cam') : 'Bật cam'}</small></button>`;
    const moreButton = `<button type="button" data-call="more-toggle" class="pzl-meet-control"><span>•••</span><small>Thêm</small></button>`;
    const moreMenu = `<div id="pzlCallMoreMenu" class="pzl-call-more-menu" hidden><button type="button" data-call="screen">▣ ${screenOn ? 'Dừng chia sẻ màn hình' : 'Chia sẻ màn hình'}</button></div>`;
    const fullscreenButton = `<button type="button" data-call="fullscreen" class="pzl-meet-control"><span>⛶</span><small>Toàn màn</small></button>`;
    bar.innerHTML = `<div class="pzl-meet-controls">${micButton}${activeCallVideo ? cameraButton : speakerButton}${activeCallVideo && direct ? moreButton : (activeCallVideo ? speakerButton : '')}${activeCallVideo && !direct ? fullscreenButton : ''}${endButton}</div>${activeCallVideo ? moreMenu : ''}`;
    updateMeetHeader();
  }

  /* ---------- Màn hình phòng ---------- */
  function syncChatMobileShell() {
    const root = $('pzl');
    if (!root) return;
    const mobile = !!(window.matchMedia && window.matchMedia('(max-width: 1024px)').matches);
    root.classList.toggle('chat-mobile-mode', tab === 'chat' && mobile);
  }
  window.addEventListener('resize', syncChatMobileShell, { passive: true });
  window.addEventListener('orientationchange', syncChatMobileShell, { passive: true });
  function activateLoungeSurface() {
    try {
      document.body.classList.remove('pz-peakzone-main-home');
      document.body.classList.add('pz-lounge-active');
    } catch (_) {}
  }
  function deactivateLoungeSurface() {
    try {
      document.body.classList.remove('pz-lounge-active');
      if (session?.role === 'guest') document.body.classList.add('pz-peakzone-main-home');
    } catch (_) {}
  }

  // In-app navigation history for Sảnh Trà Đá. A back action must restore the
  // exact previous view (including the screen underneath the lounge), never
  // hard-route to the PeakZone main homepage unless the user chooses Home.
  const loungeNavigation = { stack: [], origin: null, restoring: false };
  const LOUNGE_BODY_CLASSES = [
    'pz-lounge-active', 'pz-peakzone-main-home', 'pz-board-ui',
    'pz-games-overlay-open', 'vt-chat-screen-active', 'vt-profile-open',
    'vt-profile-own', 'vt-profile-public'
  ];
  const LOUNGE_ROOT_CLASSES = [
    'pzl-board-home-focus', 'pzl-game-page-focus', 'pzl-private-game-focus',
    'pzl-chat-floating-shell', 'pzl-chat-floating-list', 'chat-mobile-mode',
    'pzl-call-mode', 'vt-profile-mode'
  ];

  function captureLoungeNavigationSnapshot(kind) {
    const root = $('pzl');
    const community = $('pzCommunityRoot');
    const main = $('mainApp');
    const paneScroll = {};
    ['list', 'game', 'chat', 'call', 'boardrooms'].forEach(name => {
      const pane = $('pzlPane-' + name);
      if (pane) paneScroll[name] = pane.scrollTop || 0;
    });
    const navState = [];
    document.querySelectorAll('#vtNav [data-nav], #pzHomeBottomNav [data-home-tab], #pzl nav [data-tab]').forEach(button => {
      navState.push({
        selector: button.matches('#vtNav [data-nav]') ? `#vtNav [data-nav="${button.dataset.nav}"]` :
          button.matches('#pzHomeBottomNav [data-home-tab]') ? `#pzHomeBottomNav [data-home-tab="${button.dataset.homeTab}"]` :
          `#pzl nav [data-tab="${button.dataset.tab}"]`,
        active: button.classList.contains('sel') || button.classList.contains('is-active') || button.classList.contains('on'),
        ariaCurrent: button.getAttribute('aria-current')
      });
    });
    return {
      kind: kind || (root && !root.hidden ? 'lounge' : 'outside'),
      tab,
      rootHidden: root ? !!root.hidden : true,
      rootAriaHidden: root?.getAttribute('aria-hidden'),
      rootDisplay: root?.style.display || '',
      rootClasses: Object.fromEntries(LOUNGE_ROOT_CLASSES.map(name => [name, !!root?.classList.contains(name)])),
      bodyClasses: Object.fromEntries(LOUNGE_BODY_CLASSES.map(name => [name, document.body.classList.contains(name)])),
      htmlPzcModalOpen: document.documentElement.classList.contains('pzc-modal-open'),
      bodyPzcModalOpen: document.body.classList.contains('pzc-modal-open'),
      bodyOverflow: document.body.style.overflow || '',
      mainHidden: main ? !!main.hidden : null,
      mainClassHidden: main?.classList.contains('hidden') || false,
      mainDisplay: main?.style.display || '',
      communityOpen: !!community?.classList.contains('open'),
      communityScrollTop: community?.querySelector('.pzc-body')?.scrollTop || 0,
      ownerHubOpen: !!(ownerHubOpen && session?.role === 'admin'),
      rootScrollTop: root?.querySelector('main')?.scrollTop || 0,
      paneScroll,
      boardHubHidden: $('pzlBoardHub') ? !!$('pzlBoardHub').hidden : true,
      publicBoardsHidden: $('pzlPublicBoards') ? !!$('pzlPublicBoards').hidden : true,
      memberView,
      ownerView,
      activeChatPeer,
      threadOpen: !!$('pzlMessenger')?.classList.contains('thread-open'),
      navState,
      scrollX: window.scrollX || 0,
      scrollY: window.scrollY || 0,
      focusId: document.activeElement?.id || ''
    };
  }

  function captureLoungeOriginIfNeeded() {
    const root = $('pzl');
    if (!root || !root.hidden || loungeNavigation.origin) return;
    loungeNavigation.origin = captureLoungeNavigationSnapshot('outside');
    loungeNavigation.stack.length = 0;
  }

  function pushLoungeNavigationSnapshot() {
    if (loungeNavigation.restoring) return;
    const root = $('pzl');
    if (!root || root.hidden) return;
    const snapshot = captureLoungeNavigationSnapshot('lounge');
    const previous = loungeNavigation.stack[loungeNavigation.stack.length - 1];
    const same = previous && previous.tab === snapshot.tab &&
      previous.boardHubHidden === snapshot.boardHubHidden &&
      previous.publicBoardsHidden === snapshot.publicBoardsHidden &&
      previous.threadOpen === snapshot.threadOpen;
    if (!same) loungeNavigation.stack.push(snapshot);
    if (loungeNavigation.stack.length > 24) loungeNavigation.stack.shift();
  }

  function restoreLoungeNavigationSnapshot(snapshot) {
    if (!snapshot) return false;
    const root = $('pzl');
    loungeNavigation.restoring = true;
    try {
      if (snapshot.kind === 'lounge') {
        if (!root) return false;
        root.hidden = false;
        root.removeAttribute('aria-hidden');
        root.style.removeProperty('display');
        memberView = snapshot.memberView || memberView;
        ownerView = snapshot.ownerView || ownerView;
        if (tab !== snapshot.tab) show(snapshot.tab, { noHistory: true });
        else {
          // Re-render the current pane without pushing a new history entry.
          show(snapshot.tab, { noHistory: true });
        }
        LOUNGE_ROOT_CLASSES.forEach(name => root.classList.toggle(name, !!snapshot.rootClasses?.[name]));
        LOUNGE_BODY_CLASSES.forEach(name => document.body.classList.toggle(name, !!snapshot.bodyClasses?.[name]));
        const boardHub = $('pzlBoardHub'), publicBoards = $('pzlPublicBoards');
        if (boardHub) boardHub.hidden = !!snapshot.boardHubHidden;
        if (publicBoards) publicBoards.hidden = !!snapshot.publicBoardsHidden;
        const mainPane = root.querySelector('main');
        if (mainPane) mainPane.scrollTop = snapshot.rootScrollTop || 0;
        Object.entries(snapshot.paneScroll || {}).forEach(([name, top]) => {
          const pane = $('pzlPane-' + name);
          if (pane) pane.scrollTop = Number(top) || 0;
        });
        if (snapshot.threadOpen) {
          switchThread(snapshot.activeChatPeer || 'group');
          $('pzlMessenger')?.classList.add('thread-open');
          renderChat();
        }
      } else {
        // Restore the screen that was visible before Sảnh Trà Đá was opened.
        if (root) {
          root.hidden = !!snapshot.rootHidden;
          if (snapshot.rootAriaHidden == null) root.removeAttribute('aria-hidden');
          else root.setAttribute('aria-hidden', snapshot.rootAriaHidden);
          if (snapshot.rootDisplay) root.style.display = snapshot.rootDisplay;
          else root.style.removeProperty('display');
          LOUNGE_ROOT_CLASSES.forEach(name => root.classList.toggle(name, !!snapshot.rootClasses?.[name]));
        }
        LOUNGE_BODY_CLASSES.forEach(name => document.body.classList.toggle(name, !!snapshot.bodyClasses?.[name]));
        document.documentElement.classList.toggle('pzc-modal-open', !!snapshot.htmlPzcModalOpen);
        document.body.classList.toggle('pzc-modal-open', !!snapshot.bodyPzcModalOpen);
        document.body.style.overflow = snapshot.bodyOverflow || '';
        const main = $('mainApp');
        if (main && snapshot.mainHidden !== null) main.hidden = !!snapshot.mainHidden;
        if (main) {
          main.classList.toggle('hidden', !!snapshot.mainClassHidden);
          if (snapshot.mainDisplay) main.style.display = snapshot.mainDisplay;
          else main.style.removeProperty('display');
        }
        const community = $('pzCommunityRoot');
        const communityCurrentlyOpen = !!community?.classList.contains('open');
        if (snapshot.communityOpen && !communityCurrentlyOpen) window.PZOpenCommunity?.();
        else if (!snapshot.communityOpen && communityCurrentlyOpen) window.PZCloseCommunity?.();
        if (community && snapshot.communityOpen) {
          const body = community.querySelector('.pzc-body');
          if (body) body.scrollTop = snapshot.communityScrollTop || 0;
        }
        (snapshot.navState || []).forEach(item => {
          const button = document.querySelector(item.selector);
          if (!button) return;
          button.classList.toggle('sel', !!item.active);
          button.classList.toggle('is-active', !!item.active);
          button.classList.toggle('on', !!item.active);
          if (item.ariaCurrent == null) button.removeAttribute('aria-current');
          else button.setAttribute('aria-current', item.ariaCurrent);
        });
        window.scrollTo?.({ left: snapshot.scrollX || 0, top: snapshot.scrollY || 0, behavior: 'auto' });
        if (snapshot.ownerHubOpen && session?.role === 'admin') {
          ownerHubOpen = true;
          renderOwnerLobbyDashboard();
        } else if (ownerHubOpen) {
          ownerHubOpen = false;
          $('pzlOwnerLobbyHub')?.remove();
        }
      }
      if (snapshot.focusId) {
        const focus = $(snapshot.focusId);
        if (focus?.isConnected && typeof focus.focus === 'function') {
          try { focus.focus({ preventScroll: true }); } catch (_) { focus.focus(); }
        }
      }
      return true;
    } finally {
      loungeNavigation.restoring = false;
    }
  }

  function goBackLounge(fallback = 'list') {
    const root = $('pzl');
    if (root?.classList.contains('pzl-chat-floating-shell')) return closeFloatingChatWindow();
    const previous = loungeNavigation.stack.pop();
    if (previous) return restoreLoungeNavigationSnapshot(previous);
    if (loungeNavigation.origin) {
      const origin = loungeNavigation.origin;
      loungeNavigation.origin = null;
      loungeNavigation.stack.length = 0;
      return restoreLoungeNavigationSnapshot(origin);
    }
    // Safe fallback: remain inside the lounge. Never force the PeakZone main
    // homepage just because the entry screen could not be determined.
    if (root && !root.hidden && fallback && tab !== fallback) {
      show(fallback, { noHistory: true });
      root.classList.remove('pzl-board-home-focus', 'pzl-game-page-focus', 'pzl-private-game-focus');
      document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open');
      return true;
    }
    return !!(root && !root.hidden);
  }

  function show(t, options = {}) {
    if (!options.noHistory && !loungeNavigation.restoring && tab !== t) pushLoungeNavigationSnapshot();
    activateLoungeSurface();
    tab = t; pick = -1;
    const shell = $('pzl');
    if (shell) { shell.hidden = false; shell.removeAttribute('aria-hidden'); }
    $('pzl')?.classList.toggle('pzl-list-mode', t === 'list');
    $('pzl')?.classList.toggle('pzl-call-mode', t === 'call');
    if (t === 'call') ensureLiveKitStyles();
    const isGame = t === 'chess' || t === 'xiangqi';
    const isBoardUi = t === 'boardrooms' || isGame;
    if (isBoardUi) window.PZSetLoungeNavActive?.('game');
    const activeBoardGame = !!(isGame && game && game.kind === t);
    $('pzl')?.classList.toggle('pzl-private-game-focus', activeBoardGame);
    $('pzl')?.classList.toggle('pzl-board-home-focus', t === 'boardrooms');
    $('pzl')?.classList.toggle('pzl-game-page-focus', isGame);
    document.body.classList.toggle('pz-board-ui', isBoardUi);
    document.body.classList.toggle('pz-games-overlay-open', isBoardUi);
    if (isBoardUi) {
      window.PZSetLoungeNavActive?.('game');
      const dock = document.getElementById('vtNav');
      if (dock) dock.querySelectorAll('[data-nav]').forEach(button => {
        const active = button.dataset.nav === 'game';
        button.classList.toggle('sel', active);
        if (active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
    }
    const pane = isGame ? 'game' : t;
    const navTab = isGame ? 'boardrooms' : t;
    ['list', 'game', 'chat', 'call', 'boardrooms'].forEach(p => { const el=$('pzlPane-' + p); if(el) el.hidden = p !== pane; });
    document.querySelectorAll('#pzl nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === navTab));
    $('pzlTab-' + navTab)?.classList.remove('new');
    if (t === 'chat') {
      const messenger = $('pzlMessenger');
      // Every entry starts on the conversation list. Never auto-open the group
      // thread; a message pane appears only after the user taps a conversation.
      messenger?.classList.remove('thread-open');
      switchThread('group');
      replyDraft = null;
    } else {
      $('pzlMessenger')?.classList.remove('thread-open');
    }
    syncChatMobileShell();
    if (t === 'boardrooms') {
      if ($('pzlBoardHub')) $('pzlBoardHub').hidden = false;
      if ($('pzlPublicBoards')) $('pzlPublicBoards').hidden = true;
      const avatarNode = $('pzBoardPageAvatar');
      const profile = window.PZCommunityProfileForMember?.(me?.id) || me || {};
      const avatarUrl = chatHeadAvatarUrl(profile);
      const avatarInitials = String(me?.name || me?.displayName || 'VT').trim().split(/\s+/).slice(0,2).map(x=>x[0]||'').join('').toUpperCase() || 'VT';
      if (avatarNode) avatarNode.innerHTML = avatarUrl ? `<img src="${h(avatarUrl)}" alt="Ảnh đại diện" loading="lazy">` : h(avatarInitials);
    }
    renderGames();
    if (t === 'chat') { renderChat(); markCurrentThreadRead(); }
  }

  // Open the games hub independently from the check-in / queue dashboard.
  // The old navigation called PZLobbyOpen() first; for owners that opens the
  // owner queue modal, and for guests with a join already in flight it may
  // return false before the boardroom tab is available. Both cases left the
  // homepage visible underneath its own controls. The board hub is safe to
  // display without a queue membership; membership is only needed to invite
  // another player into a live game.
  let gamesHubJoinPromise = null;
  async function ensureGameLobbyMember() {
    if (me) return true;
    if (session?.role !== 'guest') return false;
    if (gamesHubJoinPromise) return gamesHubJoinPromise;
    gamesHubJoinPromise = (async () => {
      const until = Date.now() + 8000;
      while (joining && !me && Date.now() < until) {
        await new Promise(resolve => setTimeout(resolve, 120));
      }
      if (!me && !joining) {
        blockedSession = '';
        await join();
      }
      return !!me;
    })().finally(() => { gamesHubJoinPromise = null; });
    return gamesHubJoinPromise;
  }

  window.PZOpenGamesHub = function () {
    window.PZSetLoungeNavActive?.('game');
    try { build(); }
    catch (error) { console.warn('[PeakZone games hub] build failed', error); return false; }
    const root = $('pzl');
    if (!root) return false;
    const wasHidden = !!root.hidden;
    if (wasHidden) captureLoungeOriginIfNeeded();
    // Always leave floating-chat mode before opening the full-screen games page.
    // Otherwise a previous chat bubble can keep the shell transparent/small and
    // make the old Sảnh Trà Đá page appear mixed with the board catalog.
    root.classList.remove('pzl-chat-floating-shell', 'pzl-chat-floating-list', 'chat-mobile-mode');
    root.hidden = false;
    root.removeAttribute('aria-hidden');
    root.style.removeProperty('display');
    document.body.classList.add('pz-board-ui', 'pz-games-overlay-open');
    show('boardrooms', { noHistory: wasHidden });
    window.PZSetLoungeNavActive?.('game');
    const gameDockButton = document.querySelector('#vtNav [data-nav="game"]');
    if (gameDockButton) {
      document.querySelectorAll('#vtNav [data-nav]').forEach(button => {
        const active = button === gameDockButton;
        button.classList.toggle('sel', active);
        if (active) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      });
    }
    const boardPane = $('pzlPane-boardrooms');
    if (boardPane) boardPane.hidden = false;
    syncChatFabVisibility();
    // Reconnect a guest session in the background. Do not make opening the
    // games page depend on a successful queue/check-in RPC.
    if (session?.role === 'guest' && !me) {
      ensureGameLobbyMember().then(ready => {
        if (ready && root.isConnected && !root.hidden && tab === 'boardrooms') show('boardrooms');
      }).catch(error => console.warn('[PeakZone games hub] lobby reconnect', error));
    }
    return true;
  };

  if (!window.__PZ_GAMES_NAV_CAPTURE_BOUND__) {
    window.__PZ_GAMES_NAV_CAPTURE_BOUND__ = true;
    document.addEventListener('click', event => {
      const gameButton = event.target.closest('#vtNav [data-nav="game"], #pzHomeBottomNav [data-home-tab="games"]');
      if (!gameButton) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      const opened = window.PZOpenGamesHub?.();
      if (!opened) console.warn('[PeakZone games hub] navigation could not open the isolated games page');
    }, true);
  }

  async function openBoardGame(kind) {
    if (kind !== 'chess' && kind !== 'xiangqi') return false;
    if (!me) {
      if (session?.role === 'admin') {
        toast('Chủ sân hãy chọn một phòng giao lưu trước khi mời đối thủ chơi.', 'info');
        openOwnerLobbyDashboard();
        show('boardrooms');
        return false;
      }
      const ready = await ensureGameLobbyMember();
      if (!ready) {
        show('boardrooms');
        toast('Chưa kết nối được sảnh giao lưu. Bạn vẫn có thể xem danh mục trò chơi; hãy thử lại khi kết nối ổn định.', 'info');
        return false;
      }
    }
    show(kind);
    return true;
  }

  function renderPanel() {
    if (!$('pzl')) return false;
    if (!me && session?.role === 'guest') {
      const cachedMember = saved();
      if (isMine(cachedMember, session) && cachedMember?.token) me = cachedMember;
    }
    if (!me) {
      const title = $('pzlTitle'), hint = $('pzlHint'), start = $('pzlStart');
      const checkinState = $('pzlCheckinState'), checkinSlots = $('pzlCheckinSlots');
      if (title) title.textContent = `Sảnh chờ ${String(session?.roomCode || '').toUpperCase()}`;
      if (hint) hint.textContent = 'Chưa kết nối được lượt điểm danh. Bấm THỬ KẾT NỐI để khôi phục sảnh; phiên đăng nhập của bạn vẫn được giữ.';
      if (start) {
        start.hidden = false; start.disabled = false; start.dataset.do = 'retry';
        start.textContent = '↻ THỬ KẾT NỐI SẢNH CHỜ';
        start.className = 'start';
      }
      if (checkinState) { checkinState.textContent = 'CHƯA KẾT NỐI SẢNH'; checkinState.className = 'pzl-checkin-state'; }
      if (checkinSlots) checkinSlots.textContent = 'Đang giữ thông tin đăng nhập. Kết nối lại để khôi phục lượt điểm danh.';
      return false;
    }
    const rooms = Array.isArray(state?.rooms) ? state.rooms : [];
    const room = rooms.find(r => String(r.code || '').toUpperCase() === String(me.room || '').toUpperCase()) || null;
    const list = Array.isArray(cache[me.room]) ? cache[me.room] : [];
    const ownerLounge = me.isOwnerLounge === true;
    window.__vtMe = me; window.__vtList = list;
    let socialMode = false;
    try { socialMode = !!pzSocialOnlySession(); } catch (error) { console.warn('[PeakZone lobby] render mode fallback', error); socialMode = !!me.social; }
    const attendanceBlocked = !!me.socialOnly || !!me.dailyResetRequired;
    const guestCount = list.filter(e => !e.is_owner && !e.is_social_only).length;
    const loungeCount = list.filter(e => !e.is_owner).length;
    $('pzlTitle').textContent = (socialMode || ownerLounge)
      ? `🍵 Trà đá Vân Trì · ${loungeCount} người`
      : `Phòng ${me.room} • ${guestCount}/${room?.maxSlots ?? '?'} người`;
    const start = $('pzlStart');
    // Always paint the primary action before secondary list rendering.
    if (start) {
      start.hidden = ownerLounge || attendanceBlocked;
      start.disabled = readyActionBusy || ownerLounge || socialMode || attendanceBlocked;
      start.dataset.do = 'start';
      start.setAttribute('aria-disabled', (socialMode || attendanceBlocked || ownerLounge) ? 'true' : 'false');
      start.style.opacity = (socialMode || attendanceBlocked) ? '.62' : '';
      start.style.cursor = (socialMode || attendanceBlocked) ? 'not-allowed' : '';
      start.textContent = socialMode ? '🎟️ XÉ VÉ TẠM KHÓA' : (me.ready ? '⏸ TẠM DỪNG XÉ VÉ' : (me.queueStatus === 'paused' ? '🎾 TIẾP TỤC XÉ VÉ' : '🎾 BẮT ĐẦU XÉ VÉ'));
      start.className = me.ready && !socialMode && !attendanceBlocked ? 'start on' : ((socialMode || attendanceBlocked) ? 'start locked' : 'start');
    }
    const checkinCard = $('pzlCheckinCard');
    if (checkinCard) checkinCard.hidden = ownerLounge;
    const hint = $('pzlHint');
    if (hint) hint.textContent = ownerLounge
      ? '👋 Chủ sân đang tham gia giao lưu cùng thành viên trong phòng. Tài khoản chủ sân không chiếm lượt điểm danh hoặc slot xé vé.'
      : (socialMode
        ? '🍵 Trà đá Vân Trì đang mở xuyên đêm. Sau 21:00 chỉ tạm khóa điểm danh, xé vé và gọi đồ mới; chat, gọi thoại/video, xem và giao lưu vẫn hoạt động.'
        : (attendanceBlocked
          ? (me.dailyResetRequired ? '🌙 Điểm danh hôm qua đã tự kết thúc lúc 00:00. Bạn vẫn có thể ở lại sảnh để xem, chat và giao lưu; muốn chơi hôm nay hãy chọn Điểm danh hôm nay.' : '🍵 Bạn đã chọn KHÔNG ĐÁNH hôm nay. Bạn vẫn vào sảnh để xem, chat, chơi cờ và giao lưu; trạng thái này không tính điểm danh và không phát sinh tiền vé.')
          : (me.queueStatus === 'in_match' ? 'Bạn đang ở trong trận. Tạm dừng lúc này không hủy trận hiện tại; hệ thống chỉ ngừng ghép trận mới sau khi trận đang chơi kết thúc.'
            : (me.ready ? 'Bạn đang trong hàng chờ. Mất mạng hoặc đóng ứng dụng không làm mất lượt; chỉ TẠM DỪNG XÉ VÉ mới ngừng ghép trận mới.'
              : (me.queueStatus === 'paused' ? 'Bạn đã tạm dừng xé vé. Bấm TIẾP TỤC XÉ VÉ để trở lại hàng chờ.' : 'Bạn đã điểm danh hôm nay và có slot. Bấm BẮT ĐẦU XÉ VÉ khi thực sự bắt đầu chơi.')))));
    const checkinState = $('pzlCheckinState');
    const checkinSlots = $('pzlCheckinSlots');
    const checkinEdit = $('pzlCheckinEdit');
    if (checkinState) {
      checkinState.textContent = socialMode ? 'SẢNH GIAO LƯU ĐANG MỞ' : (me.dailyResetRequired ? 'ĐIỂM DANH HÔM QUA ĐÃ HẾT HẠN' : (me.socialOnly ? 'HÔM NAY BẠN CHỌN KHÔNG ĐÁNH' : 'ĐÃ ĐIỂM DANH HÔM NAY'));
      checkinState.className = (socialMode || attendanceBlocked) ? 'pzl-checkin-state social' : 'pzl-checkin-state';
    }
    const hasChosenTimeSlots = Array.isArray(me.timeSlots) && me.timeSlots.length > 0;
    if (checkinSlots) checkinSlots.textContent = socialMode
      ? 'Sảnh giao lưu vẫn mở; điểm danh, xé vé và gọi đồ mới tạm khóa trong khung giờ này.'
      : (attendanceBlocked
        ? 'Chưa có lượt điểm danh thi đấu hôm nay. Bạn vẫn được vào sảnh giao lưu; có thể điểm danh một lần khi sẵn sàng.'
        : (hasChosenTimeSlots
          ? 'Khung giờ đã chọn: ' + me.timeSlots.join(' · ')
          : 'Đã điểm danh hôm nay. Bạn có thể chọn khung giờ sau tại Sảnh Trà Đá.'));
    if (checkinEdit) {
      checkinEdit.disabled = ownerLounge || socialMode;
      checkinEdit.hidden = ownerLounge;
      checkinEdit.dataset.memberEdit = '1';
      checkinEdit.setAttribute('aria-disabled', (socialMode || ownerLounge) ? 'true' : 'false');
      checkinEdit.style.opacity = (socialMode || ownerLounge) ? '.62' : '';
      checkinEdit.style.cursor = (socialMode || ownerLounge) ? 'not-allowed' : 'pointer';
      checkinEdit.textContent = socialMode
        ? 'Điểm danh tạm khóa'
        : (attendanceBlocked
          ? '🎾 ĐIỂM DANH HÔM NAY'
          : (hasChosenTimeSlots ? '🕒 SỬA KHUNG GIỜ CHƠI' : '🕒 CHỌN KHUNG GIỜ CHƠI'));
    }
    const matches = Array.isArray(state?.matches) ? state.matches : [];
    const court = !ownerLounge && room && matches.find(m => m.roomId === room.id && [...(m.teamA || []), ...(m.teamB || [])].some(id => dg(getPlayer(id)?.phone) === me.phone));
    if (court && hint) hint.textContent = `Đến lượt bạn: ra ${court.courtName}!`;
    if (ownerLounge || socialMode || attendanceBlocked) memberView = 'all';
    const memberViewTools = (ownerLounge || socialMode || attendanceBlocked)
      ? '<div class="pzl-view"><b>👥 THÀNH VIÊN · SẢNH GIAO LƯU</b></div>'
      : `<div class="pzl-view"><button type="button" data-member-view="all" class="${memberView === 'all' ? 'on' : ''}">👥 Tất cả</button><button type="button" data-member-view="time" class="${memberView === 'time' ? 'on' : ''}">🕒 Theo khung giờ</button></div>`;
    const membersNode = $('pzlMembers');
    if (membersNode) {
      try { membersNode.innerHTML = memberViewTools + renderMemberRows(list, room, memberView); }
      catch (memberRenderError) { console.warn('[PeakZone lobby] member list render', memberRenderError); membersNode.textContent = 'Chưa tải được danh sách thành viên. Hãy thử kết nối lại.'; }
    }
    if ($('pzlTab-list')) $('pzlTab-list').textContent = (ownerLounge || socialMode || attendanceBlocked) ? '👥 Thành viên' : '🎟️ Điểm danh';
    try { renderGames(); } catch (gameRenderError) { console.warn('[PeakZone lobby] game panel render', gameRenderError); }
    try { renderConversations(); } catch (chatRenderError) { console.warn('[PeakZone lobby] conversation panel render', chatRenderError); }
    return true;
  }
  function build() {
    if ($('pzl')) return;
    const css = document.createElement('style');
    css.textContent = `body.pz-lounge-active #mainApp .pz-guest-bottom-nav,body.pz-lounge-active #mainApp .pz-home-legacy-nav,body.pz-lounge-active #pzMobileDock,body.pz-lounge-active #pzGuestStickyTicket,body.pz-lounge-active #pzGuestStickyTicketButton{display:none!important;visibility:hidden!important;pointer-events:none!important}body.pz-lounge-active #pzl{z-index:10040!important}#pzl{position:fixed;inset:0;z-index:10001;background:#0f172a;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);color:#e2e8f0;display:flex;flex-direction:column;font-size:14px}#pzl[hidden],#pzl [hidden]{display:none!important}
#pzl>*{width:100%;max-width:560px;margin-inline:auto;box-sizing:border-box;padding-inline:12px}#pzl button{background:#263449;color:#fff;border-radius:10px;padding:8px 12px;font-weight:700;min-height:36px}#pzl button.go{background:#0e7490}#pzl button.bad{background:#be123c}
#pzl .pzl-view{display:flex;gap:8px;margin:8px 0}#pzl .pzl-view button.on{background:#0e7490}#pzl .pzl-time-group{border:1px solid #334155;border-radius:12px;padding:10px;margin:10px 0}#pzl .pzl-time-group h4{font-weight:800;color:#67e8f9;margin-bottom:6px}#pzl .pzl-time-group h4 small{color:#94a3b8;font-weight:500}#pzl .row{justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #263449}#pzl .bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#713f12;padding:8px;border-radius:10px;margin:6px 0}#pzl p{margin:6px 0;color:#94a3b8}
#pzl .start{width:100%;background:#65a30d;font-size:18px;padding:14px}#pzl .start.on{background:#475569;font-size:14px}#pzl nav{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;padding-block:6px}#pzl nav button{padding:6px 2px;font-size:11px;line-height:1.3}#pzl nav button.on{background:#0891b2}#pzl nav button.new::after{content:' •';color:#f87171}
#pzl main{flex:1;min-height:0;overflow:auto;padding-bottom:16px}#pzl .board{display:grid;width:min(100%,62vh);margin:8px auto;gap:1px;background:#92400e}#pzl .board.chess{grid-template-columns:repeat(8,1fr)}#pzl .board.xiangqi{grid-template-columns:repeat(9,1fr);width:min(100%,56vh)}
#pzl .board button{aspect-ratio:1;padding:0;min-height:0;min-width:0;border-radius:0;background:#f0d9b5;display:flex;align-items:center;justify-content:center;font-size:min(8vw,36px);line-height:1}#pzl .board button.dk{background:#b58863}#pzl .board.xiangqi button.river{background:#e6c79b}#pzl .board button.sel{background:#facc15}#pzl .board button.to{box-shadow:inset 0 0 0 4px #16a34a}
#pzl .board i{font-style:normal}#pzl .chess i.w{color:#fff;text-shadow:0 0 2px #000,0 0 2px #000}#pzl .chess i.b{color:#111}#pzl .xiangqi i{width:88%;aspect-ratio:1;border-radius:50%;background:#fff7ed;border:2px solid currentColor;display:flex;align-items:center;justify-content:center;font-size:min(6vw,24px);font-weight:700}#pzl .xiangqi i.w{color:#b91c1c}#pzl .xiangqi i.b{color:#111}
#pzlLog{height:45vh;overflow:auto;overflow-wrap:anywhere}#pzlLog p{color:#e2e8f0}#pzlLog audio{display:block;max-width:100%;width:260px;margin-top:6px}#pzlLog p.mine b{color:#67e8f9}#pzl form{display:flex;gap:6px;flex-wrap:wrap}#pzl input{flex:1 1 100%;min-width:0;background:#142238;color:#fff;border:1px solid #475569;border-radius:10px;padding:8px}
#pzlVideos{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:12px;align-content:center;width:100%;min-height:180px}#pzlVideos figure{margin:0;background:#000;border-radius:14px;overflow:hidden}#pzlVideos video{width:100%;aspect-ratio:16/9;object-fit:cover}#pzlVideos figcaption{padding:4px 8px;font-size:12px}#pzlCallBar{display:flex;justify-content:center;gap:6px;flex-wrap:wrap}
/* Mobile 1:1 call: remote camera fills the portrait stage; self camera is picture-in-picture. */
#pzl .pzl-meet-retry{position:absolute;z-index:4;left:50%;bottom:54px;transform:translateX(-50%);min-height:38px!important;padding:7px 13px!important;border:1px solid #7dd3fc!important;border-radius:999px!important;background:#075985!important;color:#fff!important;font-size:12px!important;box-shadow:0 4px 18px #0008}
#pzl .pzl-meet-retry[hidden]{display:none!important}
#pzl .pzl-meet-tile video{z-index:0}
#pzl .pzl-meet-avatar{z-index:1}
#pzl .pzl-meet-overlay{z-index:2}
@media(max-width:640px){
 #pzl.pzl-call-mode .pzl-meet-stage{display:flex;align-items:stretch;overflow:hidden}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one{position:relative;display:block;flex:1 1 auto;width:100%;height:100%;min-height:0;max-width:none;margin:0;overflow:visible}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one figure:not(#pzlVid-me){position:relative;width:100%;height:100%;min-height:0;max-height:none;aspect-ratio:auto;border-radius:14px}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one figure#pzlVid-me{position:absolute;z-index:5;top:10px;right:10px;width:clamp(88px,27vw,126px);height:auto;min-height:0;max-height:25vh;aspect-ratio:3/4;border:2px solid #dbeafe;border-radius:13px;box-shadow:0 6px 22px #0009}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one figure#pzlVid-me video{object-fit:cover}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one figure#pzlVid-me .pzl-meet-overlay{padding:18px 6px 6px}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one figure#pzlVid-me .pzl-meet-name{font-size:10px}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-content:start;align-items:start;gap:8px;overflow:auto}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call figure.pzl-meet-tile{width:100%;height:auto;aspect-ratio:4/3;min-height:clamp(108px,18vh,170px);max-height:none}
}
#toastContainer{z-index:10050!important}
/* Legacy light palette baseline; final premium navy override is applied at the end. */
#pzl{background:linear-gradient(135deg,#eef8f4 0%,#f7f8fb 52%,#fff8ed 100%);color:#172033;font-family:Inter,system-ui,-apple-system,'Segoe UI',sans-serif;font-size:15px}
#pzl>*{max-width:1000px;padding-inline:18px}
#pzl header{min-height:76px;border-bottom:1px solid rgba(100,116,139,.18);display:flex;justify-content:space-between;align-items:center;gap:12px}
#pzl header #pzlTitle{font-size:21px;font-weight:850;color:#172033}
#pzl header button{background:#e7edf7;color:#334155;border:1px solid #d9e1ee;border-radius:13px;padding:10px 16px}
#pzl header button.bad{background:#ef4058;color:white;border:0;box-shadow:0 5px 12px #ef405833}
#pzl #pzlHint{margin:14px 0 12px;padding:12px 14px;border:1px solid #dbe4ec;border-radius:15px;background:rgba(255,255,255,.82);color:#425466;font-size:16px}
#pzl .start{width:100%;background:linear-gradient(105deg,#0f766e 0%,#0891b2 52%,#2563eb 100%);color:#fff;border:2px solid #facc15;border-radius:18px;min-height:76px;padding:18px 20px;font-size:clamp(19px,4.8vw,23px);font-weight:950;letter-spacing:.02em;box-shadow:0 9px 24px #0e749044,inset 0 1px 0 #ffffff55;margin:8px 0 14px}
#pzl .start.on{background:linear-gradient(105deg,#1d4ed8 0%,#0e7490 100%);font-size:clamp(17px,4.5vw,20px);color:#fff;border-color:#7dd3fc}#pzl .start.locked{background:linear-gradient(105deg,#64748b,#94a3b8);border-color:#cbd5e1;opacity:.78;filter:saturate(.6)}
#pzl .bar{background:linear-gradient(110deg,#fff0c6,#ffd5b4);color:#75451c;border:1px solid #e6b875;border-radius:16px;padding:16px 18px;margin:14px 0;box-shadow:0 4px 12px #9a6b2420}
#pzl .bar button{min-width:90px;background:#11aa91;color:#fff;border:0;border-radius:12px}
#pzl .bar button:not(.go){background:#b8a0a0;color:#fff}
#pzl nav{grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;padding:12px 0}
#pzl nav button{background:#e5eafb;color:#172033;border:1px solid #d9e2f3;border-radius:13px;min-height:46px;padding:9px 8px;font-size:14px;line-height:1.25}
#pzl nav button.on{background:#18bda7;color:#fff;border-color:#18bda7}
#pzl main{padding:8px 0 24px}
#pzl .pzl-view{display:flex;gap:9px;flex-wrap:wrap;margin:12px 0 16px}
#pzl .pzl-view button{background:#e7ecfb;color:#172033;border:1px solid #d9e1f2;border-radius:24px;padding:9px 16px;min-height:42px}
#pzl .pzl-view button.on{background:#20bba6;color:#fff;border-color:#20bba6}
#pzl #pzlMembers>.row{display:flex;background:#fff;color:#172033;border:1px solid #e0e5eb;border-radius:12px;padding:13px 14px;margin:7px 0;box-shadow:0 3px 10px #1e293b0b}
#pzl #pzlMembers>.row:last-child{border-bottom:1px solid #e0e5eb}
#pzl .pzl-time-group{background:#fff;border:1px solid #e0e5eb;border-radius:15px;padding:13px;margin:12px 0;box-shadow:0 4px 12px #1e293b0a}
#pzl .pzl-time-group h4{color:#168b79}
#pzl .pzl-time-group h4 small{color:#64748b}
#pzl .pzl-rules{box-shadow:0 3px 10px #9a6b2410}
#pzl p{color:#526174}
#pzl .row{color:#172033;border-color:#e5e9ef}
#pzl .row button{background:#e8eefb;color:#24334a}
#pzl main>section{min-width:0}
#pzl .pzl-board-hub{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:14px 0}
#pzl .pzl-board-option{display:flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:5px;min-height:112px;padding:17px!important;background:#fff!important;color:#17324b!important;border:1px solid #d8e4ef!important;border-radius:16px!important;text-align:left;box-shadow:0 5px 16px #1e3a5f0d}
#pzl .pzl-board-option strong{font-size:16px;font-weight:900;color:#17324b}
#pzl .pzl-board-option small{font-size:12px;font-weight:600;color:#64748b}
#pzl .pzl-board-option.primary{background:linear-gradient(135deg,#e8f6f2,#fff)!important;border-color:#b9e5d9!important}
#pzl .pzl-board-back{display:inline-flex;align-items:center;gap:6px;margin:5px 0 12px;padding:9px 13px!important;background:#e8eff8!important;color:#23415c!important;border:1px solid #d2dfec!important;border-radius:11px!important;font-size:12px}
#pzl #pzlCallBar button{min-height:44px;padding:10px 14px}
@media(max-width:420px){#pzl .pzl-board-hub{grid-template-columns:1fr}#pzl .pzl-board-option{min-height:82px}}
@media(max-width:640px){
 #pzl>*{padding-inline:14px}
 #pzl header{align-items:flex-start;flex-wrap:wrap;padding-top:12px;padding-bottom:12px}
 #pzl header #pzlTitle{font-size:20px;max-width:100%}
 #pzl header span{display:flex;gap:7px;width:100%}
 #pzl header span button{flex:1}
 #pzl #pzlHint{font-size:15px;padding:12px}
 #pzl .start{font-size:19px;min-height:72px;padding:16px 14px;border-radius:17px}
 #pzl .pzl-checkin-card{padding:14px}
 #pzl .pzl-checkin-edit{min-height:60px!important;font-size:15px!important}
 #pzl nav{grid-template-columns:repeat(4,minmax(0,1fr));gap:7px}
 #pzl nav button{font-size:14px;min-height:48px}
 #pzl .pzl-view button{flex:0 0 auto;padding:9px 13px}
 #pzl #pzlMembers>.row{padding:13px 12px}
}
#toastContainer{z-index:10050!important}
/* Khu vực phòng cờ: thiết kế sáng, rõ ràng, tối ưu cảm ứng */
#pzl #pzlPane-game{padding:10px 0 26px}
#pzl .pz-game-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 17px;margin:4px 0 12px;background:linear-gradient(125deg,#ffffff 0%,#f0fbf8 100%);border:1px solid #d9eee8;border-radius:20px;box-shadow:0 8px 24px #0f766e12}
#pzl .pz-game-kicker{display:inline-block;font-size:10px;font-weight:900;letter-spacing:.16em;color:#159783;margin-bottom:5px}
#pzl .pz-game-head h3{margin:0;color:#142d3a;font-size:23px;font-weight:900;line-height:1.15}
#pzl .pz-game-head p{margin:6px 0 0;color:#64748b;font-size:13px}
#pzl .pz-game-head p b{color:#1e3a4a}
#pzl .pz-game-exit{background:#fff1f2!important;color:#be3347!important;border:1px solid #fecdd3!important;border-radius:12px!important;padding:10px 14px!important;white-space:nowrap}
#pzl .pz-game-status{display:flex;align-items:center;gap:9px;flex-wrap:wrap;padding:12px 15px;margin:0 0 13px;background:#e9f8f4;border:1px solid #cceee4;border-radius:14px;color:#126b5d}
#pzl .pz-game-status b{font-size:14px;color:#14594f}
#pzl .pz-game-status small{margin-left:auto;color:#438579;font-size:12px;font-weight:700}
#pzl .pz-live-dot{width:9px;height:9px;border-radius:50%;background:#19b99d;box-shadow:0 0 0 4px #19b99d20}
#pzl .pz-board-frame{padding:12px;background:linear-gradient(145deg,#ffffff,#f4f8f7);border:1px solid #dce8e5;border-radius:20px;box-shadow:0 12px 30px #183b3520}
#pzl .pz-board-caption{display:flex;justify-content:space-between;gap:8px;padding:0 2px 10px;color:#526b70;font-size:11px;font-weight:800}
#pzl .pz-board-caption span:last-child{text-align:right}
#pzl .board{width:min(100%,min(66vh,620px));aspect-ratio:1;margin:0 auto;gap:0;border:5px solid #72513b;border-radius:7px;overflow:hidden;box-shadow:0 5px 15px #3c291d2b}
#pzl .board button{border:0!important;outline:0;transition:filter .12s,box-shadow .12s;font-size:clamp(21px,5.5vw,43px);touch-action:manipulation}
#pzl .board.chess button{background:#f4e8d2;color:#172033}
#pzl .board.chess button.dk{background:#7fa99a}
#pzl .board.chess button i{font-style:normal;filter:drop-shadow(0 1px 1px #0004)}
#pzl .board.chess i.w{color:#fffdf4;text-shadow:0 1px 2px #24332d,0 0 3px #24332d}
#pzl .board.chess i.b{color:#172a28;text-shadow:0 1px 0 #fff8}
#pzl .board button.sel{background:#f6d66b!important;box-shadow:inset 0 0 0 3px #d49b25!important}
#pzl .board button.to{box-shadow:inset 0 0 0 3px #16a085!important;position:relative}
#pzl .board button.to:after{content:'';width:22%;height:22%;border-radius:50%;background:#159b7d88;position:absolute;pointer-events:none}
#pzl .board.xiangqi{width:min(100%,min(72vh,560px));aspect-ratio:9/10;border:0;border-radius:0;background:#b77c42;padding:3px;gap:0;box-shadow:none;overflow:visible}
#pzl .board.xiangqi button{position:relative;background-color:#f2d6a8!important;border:1px solid #bd8750!important;aspect-ratio:1;z-index:0}
#pzl .board.xiangqi button.river{background:#f2d6a8!important}
#pzl .board.xiangqi button.river:after{content:'楚河                 漢界';position:absolute;left:-1px;right:-1px;top:50%;height:100%;transform:translateY(-50%);display:flex;align-items:center;justify-content:center;white-space:pre;color:#985b2d;font-size:clamp(8px,2vw,13px);font-weight:900;letter-spacing:.16em;pointer-events:none;z-index:-1}
#pzl .board.xiangqi i{width:82%;border:2px solid #9b5b2c;background:radial-gradient(circle at 35% 25%,#fffdf3,#e9cda0);box-shadow:0 2px 3px #60381755;font-size:clamp(13px,3.8vw,25px)}
#pzl .board.xiangqi i.w{color:#b42332}
#pzl .board.xiangqi i.b{color:#263238}
#pzl .pz-game-help{text-align:center;color:#718096;font-size:12px;margin:12px 4px 0}
@media(max-width:640px){
 #pzl .pz-game-head{padding:13px;border-radius:16px}
 #pzl .pz-game-head h3{font-size:20px}
 #pzl .pz-game-exit{padding:9px 10px!important;font-size:12px}
 #pzl .pz-board-frame{padding:7px;border-radius:15px}
 #pzl .pz-board-caption{font-size:10px;padding:1px 2px 8px}
 #pzl .board{width:100%;border-width:3px}
 #pzl .board.xiangqi{width:min(100%,52vh)}
 #pzl .pz-game-status{padding:10px 12px}
 #pzl .pz-game-status small{width:100%;margin-left:18px}
}

#pzl .board.xiangqi.pz-xiangqi-lines{position:relative;display:block;width:min(100%,min(72vh,560px));aspect-ratio:8/9;margin:8px auto;border:3px solid #85552f;border-radius:5px;background:#efd5a8;padding:0;gap:0;overflow:visible;box-shadow:none}
#pzl .pz-xiangqi-lines .pz-xq-lines{position:absolute;inset:0;width:100%;height:100%;pointer-events:none}
#pzl .pz-xiangqi-lines button.pz-xq-point{position:absolute;left:0;top:0;width:11.5%;aspect-ratio:1;transform:translate(-50%,-50%);padding:0!important;min-height:0;border:0!important;border-radius:50%!important;background:transparent!important;display:grid;place-items:center;z-index:2}
#pzl .pz-xiangqi-lines button.pz-xq-point i{display:grid;place-items:center;width:78%;height:78%;border:2px solid #85552f;border-radius:50%;background:radial-gradient(circle at 35% 25%,#fffdf4,#e7c99a);box-shadow:0 2px 3px #60381755;font-style:normal;font-weight:900;font-size:clamp(13px,3.8vw,25px);line-height:1}
#pzl .pz-xiangqi-lines button.pz-xq-point i.w{color:#b42332}#pzl .pz-xiangqi-lines button.pz-xq-point i.b{color:#263238}
#pzl .pz-xiangqi-lines button.pz-xq-point.sel i{box-shadow:0 0 0 4px #facc15,0 2px 3px #60381755}
#pzl .pz-xiangqi-lines button.pz-xq-point.to i{box-shadow:0 0 0 4px #16a34a,0 2px 3px #60381755}
#pzl .pz-xiangqi-lines button.pz-xq-point:disabled{opacity:1;cursor:default}
#pzl .pzl-queue-section{margin:12px 0 16px;padding:13px;background:#fff;border:1px solid #dce7e4;border-radius:14px;color:#172033}
#pzl .pzl-queue-title{display:flex;justify-content:space-between;gap:10px;color:#176b60;font-size:14px;margin-bottom:8px}
#pzl .pzl-queue-item{display:flex;align-items:center;gap:10px;padding:8px 4px;border-top:1px solid #e8eeec}
#pzl .pzl-queue-number{width:25px;height:25px;flex:0 0 25px;border-radius:50%;display:grid;place-items:center;background:#e4f5ef;color:#147b68;font-weight:900}
#pzl .pzl-queue-name{font-weight:800;color:#243649}.pzl-queue-name small{display:block;color:#168b79;font-size:11px;font-weight:700}
#pzl .pzl-queue-empty{color:#64748b;font-size:13px;padding:8px 0}
/* Private game focus mode: hide the lobby chrome while a live board is open. */
#pzl.pzl-private-game-focus>header,#pzl.pzl-private-game-focus>#pzlLobbyStatus,#pzl.pzl-private-game-focus>nav{display:none!important}
#pzl.pzl-private-game-focus>main{max-width:none!important;min-height:0;padding:0!important;overflow:auto}
#pzl.pzl-private-game-focus #pzlPane-game{min-height:100%;padding:calc(8px + env(safe-area-inset-top,0px)) clamp(8px,2vw,18px) calc(12px + env(safe-area-inset-bottom,0px));display:flex;flex-direction:column;align-items:center;gap:9px}
#pzl.pzl-private-game-focus .pz-game-head{width:100%;max-width:760px;box-sizing:border-box;margin:0;padding:8px 10px;gap:8px;border-radius:14px;box-shadow:0 3px 12px #0f766e0a}
#pzl.pzl-private-game-focus .pz-game-brand-block{display:flex;align-items:center;gap:10px;min-width:0}
#pzl.pzl-private-game-focus .pz-game-brand{display:flex;align-items:center;gap:7px;min-width:0}
#pzl.pzl-private-game-focus .pz-game-brand img{width:40px;height:40px;object-fit:contain;flex:0 0 40px}
#pzl.pzl-private-game-focus .pz-game-brand span{display:grid;gap:1px;min-width:0}
#pzl.pzl-private-game-focus .pz-game-brand small{font-size:9px;letter-spacing:.1em;font-weight:900;color:#138b77}
#pzl.pzl-private-game-focus .pz-game-brand b{font-size:16px;color:#163a3a;line-height:1.1}
#pzl.pzl-private-game-focus .pz-game-brand em{font-style:normal;font-size:11px;color:#60756f;white-space:nowrap;max-width:44vw;overflow:hidden;text-overflow:ellipsis}
#pzl.pzl-private-game-focus .pzl-board-back{margin:0;white-space:nowrap}
#pzl.pzl-private-game-focus .pz-game-status{width:100%;max-width:760px;box-sizing:border-box;margin:0;padding:8px 11px}
#pzl.pzl-private-game-focus .pz-board-frame{width:100%;max-width:760px;box-sizing:border-box;padding:8px}
#pzl.pzl-private-game-focus .pz-board-caption{font-size:11px}
#pzl.pzl-private-game-focus .board.chess{width:min(100%,min(76vh,700px))}
#pzl.pzl-private-game-focus .board.chess i.w{color:#fff!important;opacity:1!important;-webkit-text-stroke:1.4px #243d34;text-shadow:0 1px 0 #fff,0 2px 1px #20372eaa,0 3px 4px #10251f80;filter:drop-shadow(0 2px 2px #17372d99)}
#pzl.pzl-private-game-focus .board.chess i.b{color:#111a19!important;opacity:1!important;-webkit-text-stroke:.45px #f5f7f1;text-shadow:0 1px 0 #fff8;filter:drop-shadow(0 2px 1px #0009)}
#pzl.pzl-private-game-focus .board.chess i.pawn{font-size:.78em!important;transform:scale(.84)}
#pzl.pzl-private-game-focus .board.xiangqi.pz-xiangqi-lines{width:min(100%,min(72vh,620px));}
#pzl.pzl-private-game-focus .pz-xiangqi-lines button.pz-xq-point i{opacity:1!important;background:radial-gradient(circle at 25% 18%,#fffdf7 0%,#f4e2c1 48%,#d8ad73 100%)!important;border:2.5px solid #4b2d1b!important;box-shadow:0 5px 8px #2f1b13a8,inset 0 0 0 2px #fff9,inset 0 -3px 4px #61391999!important;filter:contrast(1.12) saturate(1.08)}
#pzl.pzl-private-game-focus .pz-xiangqi-lines button.pz-xq-point i.w{color:#9d1024!important;-webkit-text-stroke:.55px #790b1b;text-shadow:0 1px 0 #fff,0 0 2px #fff}
#pzl.pzl-private-game-focus .pz-xiangqi-lines button.pz-xq-point i.b{color:#191817!important;-webkit-text-stroke:.55px #000;text-shadow:0 1px 0 #fff,0 0 2px #fff}
#pzl.pzl-private-game-focus .pz-xiangqi-lines button.pz-xq-point i.pawn{font-size:.78em!important}
@media(max-width:640px){
 #pzl.pzl-private-game-focus #pzlPane-game{gap:7px;padding:calc(6px + env(safe-area-inset-top,0px)) 6px calc(8px + env(safe-area-inset-bottom,0px))}
 #pzl.pzl-private-game-focus .pz-game-head{padding:7px;border-radius:11px}
 #pzl.pzl-private-game-focus .pz-game-brand img{width:33px;height:33px;flex-basis:33px}
 #pzl.pzl-private-game-focus .pz-game-brand small{font-size:8px}
 #pzl.pzl-private-game-focus .pz-game-brand b{font-size:14px}
 #pzl.pzl-private-game-focus .pz-game-brand em{font-size:10px}
 #pzl.pzl-private-game-focus .pzl-board-back{font-size:10px;padding:7px 8px!important}
 #pzl.pzl-private-game-focus .pz-game-exit{font-size:11px;padding:8px 9px!important}
 #pzl.pzl-private-game-focus .pz-board-frame{padding:5px;border-radius:12px}
 #pzl.pzl-private-game-focus .pz-board-caption{font-size:9px;padding-bottom:6px}
 #pzl.pzl-private-game-focus .board{width:100%}
 #pzl.pzl-private-game-focus .board.xiangqi.pz-xiangqi-lines{width:min(100%,min(66vh,620px))}
}
#pzlVoicePreview{padding:10px 0}#pzlVoicePreview .pzl-voice-preview-card{display:grid;gap:9px;padding:12px;border:1px solid #0e7490;border-radius:12px;background:#0f2438;color:#fff}
#pzlVoicePreview audio{width:100%;max-width:100%}#pzlVoicePreview .pzl-voice-preview-card>div{display:flex;gap:8px;flex-wrap:wrap}
#pzlVoicePreview button{padding:9px 12px;border-radius:9px;font-weight:700}#pzlVoicePreview small{color:#cbd5e1}
/* PEAKZONE chat: familiar messenger layout, clear bubbles and timestamps */
#pzl .pzl-checkin-card{margin:14px 0;padding:17px;background:linear-gradient(135deg,#e6fffb 0%,#eff6ff 58%,#fff7ed 100%);border:2px solid #2dd4bf;border-radius:19px;box-shadow:0 8px 24px #0f766e20;color:#153247}
#pzl .pzl-checkin-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
#pzl .pzl-checkin-top>b{font-size:16px!important;letter-spacing:.025em}
#pzl .pzl-checkin-top>b{color:#173d58;font-size:14px;font-weight:900;letter-spacing:.02em}
#pzl .pzl-checkin-guide{margin-top:7px;color:#526577;font-size:12px;line-height:1.5}
#pzl .pzl-chat-group-avatar{background:linear-gradient(135deg,#d9efff,#e8e2ff);color:#1e4f7a;border:1px solid #c8dced}
#pzl .pzl-chat-header-title{min-width:0}
#pzl .pzl-chat-live{padding:5px 8px;border-radius:999px;background:#e2f7ed}
#pzl .pzl-checkin-state{display:inline-flex;align-items:center;border-radius:999px;padding:5px 10px;background:#d9f7e9;color:#08734d;font-size:10px;font-weight:900}
#pzl .pzl-checkin-state.social{background:#e1eaff;color:#244c93}
#pzl .pzl-checkin-slots{margin-top:9px;color:#475569;font-size:13px;line-height:1.55;font-weight:650}
#pzl .pzl-checkin-edit{display:block;width:100%;margin-top:13px;background:linear-gradient(105deg,#0f766e 0%,#0891b2 58%,#2563eb 100%)!important;color:#fff!important;border:2px solid #facc15!important;border-radius:15px!important;padding:14px 16px!important;min-height:58px!important;font-size:15px!important;font-weight:950!important;letter-spacing:.02em;box-shadow:0 7px 18px #0e749033,inset 0 1px 0 #ffffff55}
#pzl .pzl-checkin-edit:disabled{background:linear-gradient(105deg,#64748b,#94a3b8)!important;border-color:#cbd5e1!important;color:#fff!important;opacity:.78;cursor:not-allowed}
#pzl #pzlPane-chat{height:100%;min-height:0;display:flex;flex:1 1 auto;flex-direction:column;gap:0;background:#eaf1f7;border:1px solid #d7e1eb;border-radius:16px;overflow:hidden}
#pzl .pzl-chat-header{display:flex;align-items:center;gap:10px;padding:11px 13px;background:#fff;border-bottom:1px solid #dce5ed;flex:0 0 auto}
#pzl .pzl-chat-header-icon{width:38px;height:38px;border-radius:50%;display:grid;place-items:center;background:#e4f2ff;font-size:19px}
#pzl .pzl-chat-header b{display:block;color:#16324b;font-size:14px;font-weight:900}
#pzl .pzl-chat-header small{display:block;margin-top:2px;color:#6b7d8e;font-size:11px}
#pzl .pzl-chat-live{margin-left:auto;color:#0c8b69;font-size:10px;font-weight:900;white-space:nowrap}
#pzlLog{height:auto;max-height:none;min-height:240px;flex:1 1 auto;overflow:auto;overflow-x:hidden;overflow-wrap:anywhere;padding:14px 11px;background:#eaf1f7;scroll-behavior:smooth}
#pzlLog p{color:#e2e8f0}
#pzl .pzl-chat-day{display:flex;justify-content:center;margin:10px 0 14px}
#pzl .pzl-chat-day span{padding:4px 10px;border-radius:999px;background:#d8e4ee;color:#526577;font-size:10px;font-weight:800}
#pzl .pzl-chat-row{display:flex;align-items:flex-end;gap:7px;margin:9px 0;max-width:100%}
#pzl .pzl-chat-row.mine{justify-content:flex-end}
#pzl .pzl-chat-avatar{width:30px;height:30px;flex:0 0 30px;border-radius:50%;display:grid;place-items:center;background:#d4e5f5;color:#19466d;font-size:10px;font-weight:900;border:1px solid #bdd2e5}
#pzl .pzl-chat-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}
#pzl .pzl-conv-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}
#pzl .pzl-meet-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}
#pzl .pzl-chat-header-icon img{width:100%;height:100%;object-fit:cover;border-radius:50%;display:block}
#pzl .pzl-chat-body{max-width:min(82%,560px);min-width:0;display:flex;flex-direction:column;align-items:flex-start}
#pzl .pzl-chat-row.mine .pzl-chat-body{align-items:flex-end}
#pzl .pzl-chat-sender{margin:0 0 3px 8px;color:#51677d;font-size:10px;font-weight:900}
#pzl .pzl-chat-bubble{max-width:100%;padding:8px 10px 5px;border-radius:14px 14px 14px 4px;background:#fff;color:#1c2d3d;box-shadow:0 1px 2px #20384b16;border:1px solid #e0e8ef;overflow-wrap:anywhere}
#pzl .pzl-chat-row.mine .pzl-chat-bubble{background:#d9fdd3;border-color:#c5edbd;border-radius:14px 14px 4px 14px}
#pzl .pzl-chat-text{white-space:pre-wrap;font-size:13px;line-height:1.45;color:#172b3b}
#pzl .pzl-chat-time{margin-top:4px;text-align:right;color:#76899a;font-size:9px;font-weight:650}
#pzl .pzl-chat-bubble audio{display:block;width:min(260px,68vw);max-width:100%;margin:1px 0 3px}
#pzl .pzl-chat-image{display:block;width:auto;max-width:min(100%,340px);max-height:340px;object-fit:contain;border-radius:10px;margin:2px 0 4px;background:#e5edf3}
#pzl .pzl-chat-video{display:block;width:min(100%,360px);max-height:360px;aspect-ratio:16/9;object-fit:contain;background:#0b1220;border-radius:12px;margin:3px 0}
#pzl .pzl-chat-image{cursor:zoom-in;transition:transform .15s ease}
#pzlChatImageLightbox{position:fixed;inset:0;z-index:10070;background:rgba(5,13,24,.92);display:flex;align-items:center;justify-content:center;padding:24px;backdrop-filter:blur(5px)}
#pzlChatImageLightbox img{display:block;max-width:min(94vw,1200px);max-height:88dvh;object-fit:contain;border-radius:12px;box-shadow:0 20px 70px #0008}
#pzlChatImageLightbox .pzl-chat-lightbox-close{position:absolute;top:max(14px,env(safe-area-inset-top,0px));right:18px;width:44px;min-width:44px;height:44px;min-height:44px;border-radius:50%;background:#fff;color:#18334b;font-size:30px;line-height:1;padding:0}
#pzl .pzl-chat-recalled{color:#6b7b89;font-size:12px;font-style:italic;padding:2px 4px}
#pzl .pzl-chat-recall{margin:3px 7px 0 0;padding:2px 5px!important;min-height:0!important;background:transparent!important;border:0!important;color:#60758a!important;font-size:10px!important;font-weight:700!important;text-decoration:underline}
#pzl .pzl-chat-empty{height:100%;min-height:220px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:7px;color:#607589;text-align:center}
#pzl .pzl-chat-empty span{font-size:27px}
#pzl .pzl-chat-empty b{color:#2c455d;font-size:14px}
#pzl .pzl-chat-empty small{font-size:11px}
#pzl #pzlForm{display:flex;align-items:center;flex-wrap:nowrap;gap:7px;padding:9px;background:#fff;border-top:1px solid #dce5ed;flex:0 0 auto}
#pzl #pzlForm input#pzlText{flex:1 1 auto;width:100%;min-width:0;background:#f3f6f9!important;color:#172b3b!important;border:1px solid #dce5ed!important;border-radius:22px!important;padding:10px 13px!important;font-size:13px}
#pzl #pzlForm input#pzlText::placeholder{color:#78899a}
#pzl .pzl-chat-tool{width:40px;min-width:40px;height:40px;min-height:40px;border-radius:50%!important;padding:0!important;background:#e8f2ff!important;color:#1b5e91!important;font-size:19px}
#pzl .pzl-chat-send{width:40px;min-width:40px;height:40px;min-height:40px;border-radius:50%!important;padding:0!important;background:#1686d9!important;color:#fff!important;font-size:19px}
#pzl .pzl-chat-tool:disabled,#pzl .pzl-chat-send:disabled{opacity:.45}
#pzl .pzl-poll-create-btn{flex:0 0 auto;min-height:34px;padding:6px 10px;background:#e8f2ff;color:#14558a;border:1px solid #c8def4;border-radius:10px;font-size:12px;font-weight:900;white-space:nowrap}
#pzl .pzl-poll-card{width:min(100%,440px);padding:12px;border:1px solid #cbdbe9;border-radius:14px;background:#fff;color:#17334a;box-shadow:0 4px 14px #183b5512}
#pzl .pzl-poll-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;color:#17618b;font-size:11px;font-weight:900}
#pzl .pzl-poll-question{display:block;margin:0 0 10px;color:#15344b;font-size:15px;font-weight:900;line-height:1.4;overflow-wrap:anywhere}
#pzl .pzl-poll-choice{display:block;width:100%;min-height:0;margin:7px 0;padding:9px 10px!important;text-align:left;background:#f6f9fc!important;color:#17334a!important;border:1px solid #dce7f0!important;border-radius:10px!important}
#pzl .pzl-poll-choice[aria-pressed="true"]{background:#e9f6ff!important;border-color:#2086c8!important;box-shadow:inset 0 0 0 1px #2086c8}
#pzl .pzl-poll-choice:disabled{opacity:1;cursor:default}
#pzl .pzl-poll-choice-head{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:12px;line-height:1.35}
#pzl .pzl-poll-choice-head b{font-weight:750;overflow-wrap:anywhere}
#pzl .pzl-poll-choice-head strong{flex:0 0 auto;color:#41617a;font-size:11px}
#pzl .pzl-poll-progress{display:block;height:6px;margin-top:8px;border-radius:99px;background:#e5edf4;overflow:hidden}
#pzl .pzl-poll-progress i{display:block;height:100%;border-radius:99px;background:linear-gradient(90deg,#1597c8,#20b49a)}
#pzl .pzl-poll-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-top:10px}
#pzl .pzl-poll-submit{background:#087fae!important;color:#fff!important;border-radius:9px!important;padding:8px 13px!important;font-size:12px}
#pzl .pzl-poll-close{background:#eef2f6!important;color:#44566a!important;border:1px solid #dbe3ea!important;border-radius:9px!important;padding:8px 11px!important;font-size:11px}
#pzl .pzl-poll-note{margin-top:8px;color:#718397;font-size:10px;line-height:1.4}
#pzlPollComposer{position:fixed;inset:0;z-index:10080;display:flex;align-items:center;justify-content:center;padding:calc(14px + env(safe-area-inset-top,0px)) 14px calc(14px + env(safe-area-inset-bottom,0px));background:#071a2bd9;backdrop-filter:blur(5px)}
#pzlPollComposer .pzl-poll-dialog{width:min(100%,460px);max-height:88dvh;overflow:auto;padding:18px;background:#fff;color:#17334a;border-radius:18px;box-shadow:0 20px 60px #06182b66}
#pzlPollComposer h3{margin:0 0 5px;color:#173c59;font-size:18px;font-weight:900}
#pzlPollComposer p{margin:0 0 13px;color:#667d91;font-size:12px}
#pzlPollComposer label{display:block;margin:10px 0 5px;color:#334e63;font-size:12px;font-weight:800}
#pzlPollComposer input[type="text"]{width:100%;min-height:42px;padding:10px 12px;background:#f6f9fc;color:#17334a;border:1px solid #d8e3ec;border-radius:10px;box-sizing:border-box}
#pzlPollComposer .pzl-poll-option-field{display:flex;gap:7px;align-items:center;margin:7px 0}
#pzlPollComposer .pzl-poll-option-field input{flex:1;min-width:0}
#pzlPollComposer .pzl-poll-option-remove{width:36px;min-width:36px;padding:5px!important;background:#fce8e8!important;color:#9f3030!important}
#pzlPollComposer .pzl-poll-add{margin-top:5px;background:#edf6ff!important;color:#17618b!important;border:1px solid #c8def4!important;font-size:12px}
#pzlPollComposer .pzl-poll-multi{display:flex;align-items:center;gap:8px;margin:12px 0;color:#405970;font-size:12px;font-weight:700}
#pzlPollComposer .pzl-poll-multi input{width:17px;height:17px;accent-color:#087fae}
#pzlPollComposer .pzl-poll-dialog-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:16px}
#pzlPollComposer .pzl-poll-dialog-actions button{min-height:40px;padding:8px 14px!important}
#pzlPollComposer .pzl-poll-cancel{background:#edf1f5!important;color:#42566a!important}
#pzlPollComposer .pzl-poll-create{background:#087fae!important;color:#fff!important}
@media(max-width:640px){#pzl #pzlPane-chat{border-radius:12px}#pzlLog{padding:10px 8px}#pzl .pzl-chat-body{max-width:86%}#pzl .pzl-chat-header{padding:9px 10px}#pzl .pzl-poll-create-btn{padding:6px 8px;font-size:15px}#pzl .pzl-poll-create-btn span{display:none}#pzlPollComposer .pzl-poll-dialog{padding:15px;border-radius:15px}}

/* Stable mobile chat sizing: prevent iOS focus auto-zoom and layout jumps. */
@media(max-width:1024px){
 #pzl.chat-mobile-mode #pzlPane-chat input,
 #pzl.chat-mobile-mode #pzlPane-chat textarea,
 #pzl.chat-mobile-mode #pzlPane-chat select{font-size:16px!important;max-width:100%;}
 #pzl.chat-mobile-mode .pzl-conversations{flex:1 1 100%;width:100%;min-width:0;overflow:hidden;}
 #pzl.chat-mobile-mode .pzl-conv-list{min-height:0;overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;}
 #pzl.chat-mobile-mode #pzlLog{overflow-y:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;overflow-anchor:none;}
 #pzl.chat-mobile-mode .pzl-chat-main{min-width:0;overflow:hidden;contain:layout;}
 #pzl.chat-mobile-mode .pzl-chat-header-call:active,
 #pzl.chat-mobile-mode .pzl-chat-send:active,
 #pzl.chat-mobile-mode .pzl-chat-tool:active{transform:none!important;}
}
/* Meet-style shared video room: identical for guest and owner */
#pzl #pzlPane-call{height:100%;min-height:0;display:flex;flex-direction:column;gap:0;padding:0!important;background:#111827;color:#f8fafc;border-radius:18px;overflow:hidden}
#pzl .pzl-meet-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:13px 16px;background:#182230;border-bottom:1px solid #334155;color:#f8fafc}
#pzl .pzl-meet-head b{font-size:14px;font-weight:900;color:#f8fafc}
#pzl .pzl-meet-head small{display:block;color:#a9b8ca;font-size:11px;margin-top:3px}
#pzl .pzl-meet-count{padding:6px 10px;border-radius:999px;background:#283548;color:#e2e8f0;font-size:11px;font-weight:800;white-space:nowrap}
#pzl .pzl-meet-minimize{width:34px;min-width:34px!important;height:34px;min-height:34px!important;padding:0!important;border:1px solid #475569!important;border-radius:50%!important;background:#26364b!important;color:#e2e8f0!important;font-size:22px!important;line-height:1}
#pzl .pzl-meet-stage{position:relative;display:flex;flex:1 1 auto;min-height:220px;overflow:auto;padding:14px;background:radial-gradient(ellipse at top,#26364b 0%,#111827 68%)}
#pzl #pzlVideos{flex:1 1 auto;grid-template-columns:repeat(auto-fit,minmax(min(100%,280px),1fr));align-content:center;align-items:center;gap:12px;margin:0 auto;max-width:1200px}
#pzl #pzlVideos figure.pzl-meet-tile{position:relative;aspect-ratio:16/9;min-height:180px;max-height:calc(60vh - 30px);background:#263548;border:1px solid #46556a;border-radius:16px;box-shadow:0 8px 24px #0004;overflow:hidden}
#pzl #pzlVideos figure video{position:absolute;inset:0;width:100%;height:100%;aspect-ratio:auto;object-fit:cover;background:#101827}
#pzl .pzl-meet-avatar{position:absolute;inset:0;display:grid;place-items:center;background:radial-gradient(circle at 50% 35%,#435b78,#1b293a 70%);color:#f8fafc;font-size:clamp(42px,7vw,76px);font-weight:850;letter-spacing:.03em}
#pzl .pzl-meet-overlay{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:30px 12px 10px;background:linear-gradient(transparent,#000b);color:#fff;pointer-events:none}
#pzl .pzl-meet-name{font-size:13px;font-weight:850;color:#fff}
#pzl .pzl-meet-badges{font-size:10px;color:#e2e8f0;text-align:right}
#pzl .pzl-meet-empty{margin:auto;max-width:420px;text-align:center;color:#dbe7f5;padding:26px}
#pzl .pzl-meet-empty .symbol{display:grid;place-items:center;width:66px;height:66px;margin:0 auto 13px;border-radius:50%;background:#29394f;font-size:30px}
#pzl .pzl-meet-empty b{display:block;font-size:16px;color:#fff}
#pzl .pzl-meet-empty small{display:block;margin-top:7px;color:#b7c5d6;line-height:1.5}
#pzl .pzl-meet-prejoin{margin:0;padding:16px;background:#172333;border-top:1px solid #35445a;color:#fff;text-align:center}
#pzl .pzl-meet-prejoin[hidden]{display:none!important}
#pzl .pzl-meet-prejoin b{display:block;font-size:14px;color:#fff}
#pzl .pzl-meet-prejoin p{margin:5px auto 12px;color:#b9c7d8;font-size:12px}
#pzl .pzl-meet-join-actions{display:flex;justify-content:center;gap:10px;flex-wrap:wrap}
#pzl .pzl-meet-join{min-width:150px;min-height:44px!important;border:0!important;border-radius:999px!important;background:#2d8bdb!important;color:#fff!important;font-weight:850}
#pzl .pzl-meet-join.secondary{background:#334155!important}
#pzl #pzlCallBar{flex:0 0 auto;padding:12px 10px calc(12px + env(safe-area-inset-bottom,0px));background:#111827;border-top:1px solid #263548}
#pzl .pzl-meet-controls{display:flex;justify-content:center;align-items:center;gap:10px;flex-wrap:wrap}
#pzl .pzl-meet-control{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;width:76px;min-height:62px!important;padding:8px 5px!important;border:1px solid #4b5b70!important;border-radius:16px!important;background:#29384c!important;color:#fff!important}
#pzl .pzl-meet-control span{font-size:20px;line-height:1}
#pzl .pzl-meet-control small{font-size:10px;color:#e2e8f0;font-weight:750;white-space:nowrap}
#pzl .pzl-meet-control.off{background:#4a2932!important;border-color:#824452!important}
#pzl .pzl-meet-control.active{background:#1e5b50!important;border-color:#298675!important}
#pzl .pzl-meet-end{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:4px;min-width:84px;min-height:62px!important;padding:8px 10px!important;border:0!important;border-radius:16px!important;background:#d94355!important;color:#fff!important}
#pzl .pzl-meet-end span{font-size:22px;line-height:1}
#pzl .pzl-meet-end small{font-size:10px;color:#fff;font-weight:850;white-space:nowrap}
#pzl .pzl-meet-audio-enable{position:absolute;z-index:3;right:10px;top:10px;min-height:34px!important;padding:6px 10px!important;border-radius:999px!important;background:#0d638c!important;color:#fff!important;font-size:11px!important;box-shadow:0 2px 10px #0006}
#pzl .pzl-meet-audio-enable[hidden]{display:none!important}
#pzl .pzl-meet-tile audio{display:none}
#pzl.pzl-call-mode main{min-height:0;overflow:hidden;display:flex;flex-direction:column}
#pzl.pzl-call-mode #pzlPane-call{flex:1 1 auto;height:100%;min-height:0;max-height:100%;}
#pzl.pzl-call-mode .pzl-meet-stage{min-height:0;overscroll-behavior:contain}
@media(max-width:640px){
 #pzl.pzl-call-mode{padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}
 #pzl.pzl-call-mode #pzlPane-call{height:100%;min-height:0;max-height:100%;border-radius:0}
 #pzl.pzl-call-mode .pzl-meet-stage{flex:1 1 0;min-height:0;padding:8px;overflow-y:auto;align-items:flex-start}
 #pzl.pzl-call-mode #pzlVideos{grid-template-columns:repeat(2,minmax(0,1fr));align-content:start;align-items:start;gap:8px;min-height:0}
 #pzl.pzl-call-mode #pzlVideos figure.pzl-meet-tile{grid-column:auto;aspect-ratio:4/3;min-height:clamp(112px,22vh,190px);max-height:none}
 #pzl.pzl-call-mode #pzlVideos figure.pzl-meet-tile:only-child{grid-column:1/-1;aspect-ratio:16/9;min-height:min(48vh,360px);max-width:760px;width:100%;justify-self:center}
 #pzl.pzl-call-mode .pzl-meet-head{padding:calc(8px + env(safe-area-inset-top,0px)) 10px 8px}
 #pzl.pzl-call-mode .pzl-meet-prejoin{padding:12px 10px calc(12px + env(safe-area-inset-bottom,0px))}
 #pzl.pzl-call-mode #pzlCallBar{padding:8px 6px calc(8px + env(safe-area-inset-bottom,0px));}
 #pzl.pzl-call-mode .pzl-meet-controls{gap:7px;flex-wrap:nowrap;justify-content:space-around}
 #pzl.pzl-call-mode .pzl-meet-control{width:64px;min-width:0;min-height:56px!important;padding:6px 3px!important}
 #pzl.pzl-call-mode .pzl-meet-end{min-width:68px;min-height:56px!important;padding:6px 5px!important}
 #pzl.pzl-call-mode .pzl-meet-control small,#pzl.pzl-call-mode .pzl-meet-end small{font-size:9px}
}
@media(max-width:640px){
 #pzl #pzlPane-call{border-radius:12px;min-height:0}
 #pzl .pzl-meet-head{padding:10px 12px}
 #pzl .pzl-meet-stage{padding:8px;min-height:180px}
 #pzl #pzlVideos{grid-template-columns:1fr;gap:8px}
 #pzl #pzlVideos figure.pzl-meet-tile{min-height:180px;max-height:none}
 #pzl #pzlCallBar{padding:9px 6px calc(9px + env(safe-area-inset-bottom,0px))}
 #pzl .pzl-meet-controls{gap:6px}
 #pzl .pzl-meet-control{width:68px;min-height:58px!important;border-radius:13px!important}
 #pzl .pzl-meet-control small,#pzl .pzl-meet-end small{font-size:9px}
}
/* Mobile-first stage: remote camera is the main canvas, self camera is picture-in-picture. */
#pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one{position:relative;display:grid;grid-template-columns:minmax(0,1fr);align-content:start;justify-items:stretch;min-height:0;width:100%;}
#pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one figure.pzl-meet-tile:not(#pzlVid-me){grid-column:1/-1;width:100%;aspect-ratio:16/9;min-height:min(48dvh,460px);max-height:none;}
#pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one #pzlVid-me{position:absolute;z-index:6;right:10px;top:10px;width:clamp(104px,28vw,156px);min-height:0;max-height:25dvh;aspect-ratio:3/4;box-shadow:0 8px 28px #0009;border:2px solid #e2e8f0;}
#pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));align-content:start;align-items:stretch;gap:8px;}
#pzl.pzl-call-mode #pzlVideos.pzl-meet-group-call figure.pzl-meet-tile{grid-column:auto;min-width:0;aspect-ratio:4/3;min-height:clamp(112px,22vh,210px);max-height:none;}
@media(min-width:641px){
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one figure.pzl-meet-tile:not(#pzlVid-me){min-height:min(62vh,680px);}
 #pzl.pzl-call-mode #pzlVideos.pzl-meet-one-to-one #pzlVid-me{width:210px;max-height:34vh;right:18px;top:18px;}
}
#toastContainer{z-index:10050!important}
/* Zalo-inspired 1:1 + group messenger */
#pzl #pzlPane-chat{height:min(74dvh,760px);min-height:420px;padding:0!important;overflow:hidden}
#pzl .pzl-messenger{display:flex;width:100%;height:100%;min-height:0;background:#eaf1f7;border:1px solid #d6e1eb;border-radius:16px;overflow:hidden}
/* Before a conversation is selected, show the conversation directory as the full view. */
@media(min-width:1025px){
 #pzl .pzl-messenger:not(.thread-open) .pzl-conversations{width:100%;flex:1 1 100%;border-right:0;}
 #pzl .pzl-messenger:not(.thread-open) .pzl-chat-main{display:none!important;}
}
#pzl .pzl-conversations{width:290px;flex:0 0 290px;min-width:0;background:#fff;border-right:1px solid #dbe4ec;display:flex;flex-direction:column;min-height:0}
#pzl .pzl-conv-head{display:flex;align-items:center;justify-content:space-between;padding:16px 15px 11px;color:#17344d}
#pzl .pzl-conv-head b{display:block;font-size:18px;font-weight:900}
#pzl .pzl-conv-head small{display:block;color:#78899a;font-size:11px;margin-top:2px}
#pzl .pzl-conv-head-icon{width:36px;height:36px;display:grid;place-items:center;border-radius:12px;background:#e9f4ff;color:#1671b5;font-size:20px}
#pzl .pzl-conv-search,#pzl .pzl-message-search{display:flex;align-items:center;gap:8px;margin:0 12px 10px;padding:0 11px;height:38px;border:1px solid #e0e8ef;border-radius:10px;background:#f4f7fa;color:#6b7f91}
#pzl .pzl-conv-search span,#pzl .pzl-message-search span{font-size:22px;line-height:1}
#pzl .pzl-conv-search input,#pzl .pzl-message-search input{min-width:0;border:0!important;outline:0!important;box-shadow:none!important;background:transparent!important;color:#20384b!important;padding:7px 0!important;font-size:12px!important}
#pzl .pzl-conv-list{flex:1;overflow:auto;padding:0 7px 10px}
#pzl .pzl-conversation-line{display:flex;align-items:center;gap:3px;margin:3px 0}
#pzl .pzl-conversation-line .pzl-conversation{flex:1;min-width:0;margin:0}
#pzl .pzl-conv-delete{width:30px;min-width:30px!important;height:30px;min-height:30px!important;padding:0!important;border:0!important;border-radius:9px!important;background:#fff1f2!important;color:#be123c!important;font-size:13px!important;opacity:.78}
#pzl .pzl-conv-delete:hover{opacity:1;background:#ffe4e6!important}
#pzl .pzl-conversation{display:flex;width:100%;align-items:center;gap:10px;padding:10px 8px!important;margin:3px 0;background:#fff!important;color:#20384b!important;border:1px solid transparent!important;border-radius:12px!important;text-align:left;min-height:66px!important}
#pzl .pzl-conversation:hover{background:#f3f8fc!important}
#pzl .pzl-conversation.active{background:#eaf4ff!important;border-color:#cde3f8!important}
#pzl .pzl-conv-avatar{position:relative;width:42px;height:42px;flex:0 0 42px;border-radius:50%;display:grid;place-items:center;background:linear-gradient(135deg,#d7ecff,#e5e5ff);color:#235782;font-size:12px;font-weight:900;border:1px solid #c9dff0}
#pzl .pzl-conv-avatar.group{font-size:19px;background:linear-gradient(135deg,#d9f4e9,#dff0ff)}
#pzl .pzl-conv-avatar i{position:absolute;right:0;bottom:0;width:11px;height:11px;border-radius:50%;background:#aab6c2;border:2px solid #fff}
#pzl .pzl-conv-avatar i.online{background:#16b879}
#pzl .pzl-conv-copy{min-width:0;flex:1;display:block}
#pzl .pzl-conv-copy b{display:block;font-size:12px;color:#18364e;font-weight:850;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pzl .pzl-conv-copy small{display:block;margin-top:4px;font-size:10px;color:#77899a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pzl .pzl-conv-meta{display:flex;flex-direction:column;align-items:flex-end;gap:7px;flex:0 0 auto;color:#91a0ae}
#pzl .pzl-conv-meta small{font-size:9px;white-space:nowrap}
#pzl .pzl-conv-meta i{min-width:18px;height:18px;padding:0 5px;border-radius:20px;background:#1686d9;color:#fff;display:grid;place-items:center;font-size:9px;font-style:normal;font-weight:900}
#pzl .pzl-conv-empty{padding:20px 12px;color:#8292a2;text-align:center;font-size:11px}
#pzl .pzl-chat-main{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;background:#eaf1f7}
#pzl .pzl-chat-header{min-height:65px}
#pzl .pzl-chat-header-icon{flex:0 0 40px;width:40px;height:40px;border-radius:50%;color:#205a84;font-weight:900}
#pzl .pzl-chat-header-title{flex:1;min-width:0}
#pzl .pzl-chat-header-title b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pzl .pzl-chat-header-actions{display:flex;align-items:center;gap:6px;flex:0 0 auto}
#pzl .pzl-chat-header-actions[hidden]{display:none!important}
#pzl .pzl-chat-header-call{display:grid;place-items:center;width:36px;min-width:36px!important;height:36px;min-height:36px!important;padding:0!important;border:1px solid #cfe1ee!important;border-radius:50%!important;background:#edf7ff!important;color:#176da7!important;box-shadow:none!important}
#pzl .pzl-chat-header-call.video{background:#eaf8f2!important;color:#0d8064!important;border-color:#ccebdd!important}
#pzl .pzl-chat-header-call svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
#pzl .pzl-chat-header-call:active{transform:scale(.96)}
#pzl .pzl-chat-back{display:none!important;width:34px;min-width:34px!important;height:34px;min-height:34px!important;padding:0!important;border-radius:50%!important;background:#eef5fb!important;color:#1a557e!important;font-size:26px!important;line-height:1}
#pzl .pzl-message-search{height:32px;margin:7px 12px 0;flex:0 0 auto}
#pzl .pzl-message-search input{font-size:11px!important}
#pzl #pzlLog{flex:1;min-height:0;max-height:none;padding:12px 14px}
#pzl .pzl-chat-row{gap:8px;margin:11px 0}
#pzl .pzl-chat-avatar{width:32px;height:32px;flex-basis:32px;font-size:10px}
#pzl .pzl-chat-bubble{padding:9px 11px 6px;border-radius:16px 16px 16px 5px;max-width:100%}
#pzl .pzl-chat-row.mine .pzl-chat-bubble{border-radius:16px 16px 5px 16px}
#pzl .pzl-chat-text{font-size:13px;line-height:1.5}
#pzl .pzl-chat-quote{padding:7px 9px;margin:0 0 7px;border-left:3px solid #5b9ccf;background:#edf5fc;border-radius:6px;display:grid;gap:3px}
#pzl .pzl-chat-quote b{font-size:10px;color:#275b80}
#pzl .pzl-chat-quote small{font-size:11px;color:#61778a;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:250px}
#pzl .pzl-chat-read{color:#1686d9;font-weight:850;margin-left:4px}
#pzl .pzl-message-actions{position:relative;z-index:9;display:flex;gap:4px;align-items:center;opacity:.92;margin:3px 4px 0}
#pzl .pzl-message-actions button{min-height:25px!important;height:25px;padding:1px 7px!important;border:1px solid #d8e2eb!important;border-radius:14px!important;background:#fff!important;color:#516a80!important;font-size:12px!important;line-height:1}
#pzl .pzl-chat-row.mine .pzl-message-actions{justify-content:flex-end}
#pzl .pzl-message-actions button:hover{background:#e6f3ff!important;color:#176da9!important}
#pzl .pzl-message-more{position:relative;z-index:12;display:flex;flex-wrap:wrap;gap:4px;margin:4px 4px;padding:6px;background:#fff;border:1px solid #dce6ef;border-radius:11px;width:min(310px,78vw);box-shadow:0 8px 24px #173b5a28}
#pzl .pzl-message-more[hidden]{display:none!important}
#pzl .pzl-message-more button{min-height:29px!important;padding:4px 8px!important;background:#f5f8fb!important;color:#29455e!important;border:1px solid #e3eaf0!important;border-radius:8px!important;font-size:10px!important}
#pzl .pzl-message-more button.danger{background:#fff1f2!important;color:#be123c!important}
#pzl .pzl-chat-edited,#pzl .pzl-chat-pinned,#pzl .pzl-chat-favorite{display:inline-block;margin:3px 5px 0 0;color:#71869a;font-size:9px;font-weight:800}
#pzl .pzl-chat-pinned{color:#0b78b8}#pzl .pzl-chat-favorite{color:#b7791f}
#pzl .pzl-chat-sticker{font-size:48px;line-height:1.1;padding:5px 8px;filter:drop-shadow(0 3px 3px #0002);animation:pzlStickerPop .18s ease-out}
#pzl .pzl-chat-sticker-image{display:block;padding:3px 2px;max-width:100%}
#pzl .pzl-chat-sticker-image img{display:block;width:auto;height:auto;max-width:min(190px,48vw);max-height:190px;object-fit:contain;filter:drop-shadow(0 4px 7px #19314b26);cursor:zoom-in}
@keyframes pzlStickerPop{from{transform:scale(.65);opacity:.4}to{transform:scale(1);opacity:1}}
#pzl .pzl-reaction-menu{display:flex;gap:3px;margin:2px 4px;padding:4px;background:#fff;border:1px solid #dce6ef;border-radius:20px;width:max-content;box-shadow:0 3px 12px #173b5a18}
#pzl .pzl-reaction-menu[hidden]{display:none!important}
#pzl .pzl-reaction-menu button{min-height:28px!important;min-width:28px;padding:2px!important;background:transparent!important;color:#273d50!important;font-size:17px!important}
#pzl .pzl-message-reactions{display:flex;gap:4px;flex-wrap:wrap;margin:3px 5px}
#pzl .pzl-reaction-chip{padding:3px 7px;border-radius:14px;background:#fff;border:1px solid #d7e3ed;color:#34516a;font-size:10px}
#pzl #pzlReplyPreview{padding:5px 10px 0;background:#fff}
#pzl .pzl-reply-preview{display:flex;align-items:center;justify-content:space-between;gap:8px;border-left:3px solid #178bd0;background:#eef6fd;border-radius:8px;padding:7px 9px;color:#254d6a}
#pzl .pzl-reply-preview span{display:grid;min-width:0;gap:2px}
#pzl .pzl-reply-preview b{font-size:10px}
#pzl .pzl-reply-preview small{font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#pzl .pzl-reply-preview button{min-height:28px!important;width:28px;padding:0!important;background:transparent!important;color:#64788a!important}
#pzl .pzl-emoji-picker{display:flex;flex-wrap:wrap;gap:4px;padding:7px 10px;background:#fff;border-top:1px solid #e1e9ef}
#pzl .pzl-emoji-picker[hidden]{display:none!important}
#pzl .pzl-emoji-picker button{min-height:34px!important;width:36px;padding:2px!important;background:#f0f6fb!important;color:#24394e!important;font-size:19px!important}
#pzl .pzl-sticker-picker{display:flex;flex-direction:column;gap:8px;padding:8px 10px;background:#fff;border-top:1px solid #e1e9ef;max-height:min(38dvh,340px);min-height:0;overflow:hidden}
#pzl .pzl-sticker-picker[hidden]{display:none!important}
#pzl .pzl-sticker-tabs{display:flex;flex:0 0 auto;gap:6px;overflow-x:auto;overscroll-behavior-x:contain;scrollbar-width:thin;padding:1px 1px 5px}
#pzl .pzl-sticker-tabs button{white-space:nowrap;min-height:32px!important;padding:5px 10px!important;border:1px solid #dce6ef!important;border-radius:18px!important;background:#f4f8fc!important;color:#52697d!important;font-size:10px!important;font-weight:850}
#pzl .pzl-sticker-tabs button.active{background:#e4f3ff!important;border-color:#78b8e8!important;color:#12639d!important}
#pzl .pzl-sticker-image-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;min-height:0;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;align-content:start;padding:0 2px 4px}
#pzl .pzl-sticker-image-grid[hidden],#pzl .pzl-sticker-emoji-grid[hidden]{display:none!important}
#pzl .pzl-sticker-item{aspect-ratio:1;min-width:0;min-height:54px!important;padding:2px!important;display:grid;place-items:center;background:#f7f9fc!important;border:1px solid #e4ebf2!important;border-radius:12px!important;overflow:hidden}
#pzl .pzl-sticker-item[hidden]{display:none!important}
#pzl .pzl-sticker-item img{width:100%;height:100%;object-fit:contain;pointer-events:none}
#pzl .pzl-sticker-emoji-grid{display:flex;flex-wrap:wrap;gap:5px;min-height:0;overflow:auto;padding:2px}
#pzl .pzl-sticker-emoji-grid button{width:42px;min-height:42px!important;padding:3px!important;background:#f4f8fc!important;color:#1f3850!important;border:1px solid #e1e9ef!important;border-radius:12px!important;font-size:25px!important}
#pzl #pzlForm{min-height:60px;gap:7px;padding:9px 10px calc(9px + env(safe-area-inset-bottom,0px))}
#pzl .pzl-chat-tool,#pzl .pzl-chat-send{width:38px;min-width:38px;height:38px;min-height:38px;font-size:18px!important}
@media(max-width:1024px){
 #pzl #pzlPane-chat{height:calc(100dvh - 205px);min-height:360px;border-radius:12px}
 #pzl .pzl-conversations{width:100%;flex:1 1 100%;border-right:0}
 #pzl .pzl-chat-main{width:100%;flex:1 1 100%}
 #pzl .pzl-messenger.thread-open .pzl-conversations{display:none}
 #pzl .pzl-messenger:not(.thread-open) .pzl-chat-main{display:none}
 #pzl .pzl-chat-back{display:inline-grid!important;place-items:center}
 #pzl .pzl-conv-head{padding:12px}
 #pzl .pzl-conversation{min-height:70px!important}
 #pzl #pzlLog{padding:9px 8px}
 #pzl .pzl-chat-body{max-width:86%}
 #pzl .pzl-chat-header{padding:8px;gap:6px}
 #pzl .pzl-chat-live{font-size:9px;padding:4px 6px}
 #pzl .pzl-chat-header-actions{gap:4px}
 #pzl .pzl-chat-header-call{width:32px;min-width:32px!important;height:32px;min-height:32px!important}
 #pzl .pzl-chat-header-call svg{width:16px;height:16px}
 #pzl #pzlForm{gap:5px;padding:7px 6px calc(7px + env(safe-area-inset-bottom,0px))}
 #pzl .pzl-chat-tool,#pzl .pzl-chat-send{width:34px;min-width:34px;height:34px;min-height:34px}
}
/* Zalo-like full-screen mobile chat shell: list first, conversation second. */
#pzl .pzl-chat-exit{display:none;width:38px;min-width:38px!important;height:38px;min-height:38px!important;padding:0!important;border-radius:50%!important;background:#eef5fb!important;color:#175781!important;font-size:27px!important;line-height:1}
#pzl .pzl-conv-heading{min-width:0;flex:1}
@media(max-width:1024px){
 #pzl.chat-mobile-mode{overflow:hidden;height:100dvh;min-height:100dvh;overscroll-behavior:none}
 #pzl.chat-mobile-mode>header,
 #pzl.chat-mobile-mode>#pzlLobbyStatus,
 #pzl.chat-mobile-mode>nav{display:none!important}
 #pzl.chat-mobile-mode>main{display:flex;flex:1 1 auto;min-height:0;height:100%;overflow:hidden;padding:0!important;margin:0!important}
 #pzl.chat-mobile-mode #pzlPane-chat{display:flex!important;flex:1 1 auto;width:100%;height:100%!important;min-height:0!important;max-height:none;border:0;border-radius:0;padding:0!important;margin:0!important;overflow:hidden}
 #pzl.chat-mobile-mode .pzl-messenger{width:100%;height:100%;min-height:0;border:0;border-radius:0;overflow:hidden}
 #pzl.chat-mobile-mode .pzl-conversations,
 #pzl.chat-mobile-mode .pzl-chat-main{min-height:0;height:100%;max-height:none}
 #pzl.chat-mobile-mode .pzl-conv-head{min-height:64px;padding:calc(10px + env(safe-area-inset-top,0px)) 14px 10px;gap:10px;border-bottom:1px solid #e4ebf1}
 #pzl.chat-mobile-mode .pzl-chat-exit{display:grid;place-items:center}
 #pzl.chat-mobile-mode .pzl-conv-head b{font-size:19px}
 #pzl.chat-mobile-mode .pzl-conv-head small{font-size:11px}
 #pzl.chat-mobile-mode .pzl-conv-search{height:42px;margin:10px 12px 8px;border-radius:22px}
 #pzl.chat-mobile-mode .pzl-conv-search input{font-size:14px!important}
 #pzl.chat-mobile-mode .pzl-conv-list{padding:0 8px calc(12px + env(safe-area-inset-bottom,0px));overscroll-behavior:contain;-webkit-overflow-scrolling:touch}
 #pzl.chat-mobile-mode .pzl-conversation-line{gap:5px;margin:2px 0;border-bottom:1px solid #f0f3f6}
 #pzl.chat-mobile-mode .pzl-conversation{min-height:76px!important;padding:10px 7px!important;border-radius:10px!important}
 #pzl.chat-mobile-mode .pzl-conv-avatar{width:50px;height:50px;flex-basis:50px;font-size:14px}
 #pzl.chat-mobile-mode .pzl-conv-copy b{font-size:14px}
 #pzl.chat-mobile-mode .pzl-conv-copy small{font-size:12px;margin-top:5px}
 #pzl.chat-mobile-mode .pzl-conv-meta small{font-size:10px}
 #pzl.chat-mobile-mode .pzl-conv-delete{width:36px;min-width:36px!important;height:36px;min-height:36px!important}
 #pzl.chat-mobile-mode .pzl-chat-header{min-height:62px;padding:calc(7px + env(safe-area-inset-top,0px)) 10px 7px;gap:8px}
 #pzl.chat-mobile-mode .pzl-chat-back{width:40px;min-width:40px!important;height:40px;min-height:40px!important;font-size:30px!important}
 #pzl.chat-mobile-mode .pzl-chat-header-icon{width:42px;height:42px;flex-basis:42px}
 #pzl.chat-mobile-mode .pzl-chat-header-title b{font-size:14px}
 #pzl.chat-mobile-mode .pzl-chat-header-title small{font-size:10px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
 #pzl.chat-mobile-mode .pzl-message-search{height:36px;margin:6px 10px 0;border-radius:18px}
 #pzl.chat-mobile-mode .pzl-message-search input{font-size:13px!important}
 #pzl.chat-mobile-mode #pzlLog{flex:1 1 auto;min-height:0;height:auto;max-height:none;padding:10px 9px calc(12px + env(safe-area-inset-bottom,0px));overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;background:#eaf1f7}
 #pzl.chat-mobile-mode .pzl-chat-row{gap:6px;margin:9px 0}
 #pzl.chat-mobile-mode .pzl-chat-avatar{width:30px;height:30px;flex-basis:30px}
 #pzl.chat-mobile-mode .pzl-chat-body{max-width:84%}
 #pzl.chat-mobile-mode .pzl-chat-bubble{padding:9px 11px 6px;border-radius:17px 17px 17px 5px}
 #pzl.chat-mobile-mode .pzl-chat-row.mine .pzl-chat-bubble{border-radius:17px 17px 5px 17px}
 #pzl.chat-mobile-mode .pzl-chat-text{font-size:14px;line-height:1.48}
 #pzl.chat-mobile-mode .pzl-message-actions{gap:5px;flex-wrap:wrap}
 #pzl.chat-mobile-mode .pzl-message-actions button{min-height:32px!important;height:32px;padding:3px 9px!important;font-size:13px!important}
 #pzl.chat-mobile-mode .pzl-message-more{width:min(320px,90vw);gap:6px;padding:8px}
 #pzl.chat-mobile-mode .pzl-message-more button{min-height:40px!important;font-size:12px!important;padding:7px 10px!important}
 #pzl.chat-mobile-mode #pzlReplyPreview,
 #pzl.chat-mobile-mode #pzlVoicePreview{flex:0 0 auto;max-height:26dvh;overflow:auto}
 #pzl.chat-mobile-mode #pzlForm{position:relative;z-index:4;display:flex;flex-wrap:nowrap;align-items:center;gap:5px;min-height:58px;padding:7px 7px calc(7px + env(safe-area-inset-bottom,0px));border-top:1px solid #dce5ed;background:#fff;flex:0 0 auto}
 #pzl.chat-mobile-mode #pzlForm input#pzlText{flex:1 1 auto;width:0;min-width:0;height:42px;min-height:42px;margin:0;padding:9px 12px!important;font-size:14px!important;border-radius:22px!important}
 #pzl.chat-mobile-mode .pzl-chat-tool,
 #pzl.chat-mobile-mode .pzl-chat-send{width:38px;min-width:38px;height:40px;min-height:40px;flex:0 0 38px;font-size:18px!important}
 #pzl.chat-mobile-mode .pzl-sticker-picker{max-height:34dvh;padding-bottom:calc(7px + env(safe-area-inset-bottom,0px))} #pzl.chat-mobile-mode .pzl-sticker-image-grid{grid-template-columns:repeat(5,minmax(0,1fr));gap:5px} #pzl.chat-mobile-mode .pzl-sticker-item{min-height:58px!important}
 #pzl.chat-mobile-mode .pzl-emoji-picker{max-height:24dvh;overflow:auto;padding-bottom:calc(7px + env(safe-area-inset-bottom,0px))}
 #pzl.chat-mobile-mode #pzlChatImageLightbox{padding:12px}
}
/* Composer layout: quick actions, a compact More menu, and emoji inside the text field. */
#pzl #pzlForm.pzl-chat-composer{position:relative;display:flex;align-items:center;flex-wrap:nowrap;gap:6px;min-width:0}
#pzl .pzl-chat-input-wrap{position:relative;flex:1 1 auto;min-width:0}
#pzl #pzlForm .pzl-chat-input-wrap input#pzlText{display:block;width:100%;min-width:0;height:42px;min-height:42px;box-sizing:border-box;padding:9px 46px 9px 13px!important}
#pzl .pzl-chat-emoji-infield{position:absolute;right:5px;top:50%;transform:translateY(-50%);display:grid;place-items:center;width:34px;min-width:34px;height:34px;min-height:34px;padding:0!important;border:0!important;border-radius:50%!important;background:transparent!important;color:#42627c!important;font-size:20px!important;line-height:1}
#pzl .pzl-chat-emoji-infield:active{background:#eaf3fb!important}
#pzl .pzl-chat-more-toggle{font-size:15px!important;font-weight:950;letter-spacing:1px}
/* Toolbar icons use a consistent line style and short visible labels. */
#pzl #pzlForm .pzl-chat-labeled-tool{width:46px;min-width:46px;height:48px;min-height:48px;flex:0 0 46px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:4px 2px!important;border:1px solid #cbdceb!important;border-radius:12px!important;background:#f1f7fc!important;color:#175b8e!important}
#pzl #pzlForm .pzl-chat-labeled-tool svg{display:block;width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:0 0 auto}
#pzl #pzlForm .pzl-chat-labeled-tool .pzl-chat-tool-label{display:block;max-width:100%;font-size:9px;line-height:1.1;font-weight:850;letter-spacing:0;color:#36536d;white-space:nowrap}
#pzl #pzlForm .pzl-chat-more-toggle{background:#f2f5f8!important;color:#4b6175!important;border-color:#d7e0e8!important}
#pzl #pzlForm .pzl-chat-more-toggle svg circle{fill:currentColor;stroke:none}
#pzl #pzlForm .pzl-chat-image-tool{background:#edf6ff!important;color:#1767a4!important}
#pzl #pzlForm .pzl-chat-voice-tool{background:#eaf8f5!important;color:#137a6b!important;border-color:#c9e8df!important}
#pzl #pzlForm .pzl-chat-voice-tool[data-voice-state="recording"]{background:#fff0ed!important;color:#bd4538!important;border-color:#f4c7bf!important}
#pzl #pzlForm .pzl-chat-voice-tool[data-voice-state="draft"]{background:#fff7e8!important;color:#98620a!important;border-color:#f0dfb8!important}
#pzl #pzlForm .pzl-chat-emoji-infield svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#pzl #pzlForm .pzl-chat-send svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
#pzl #pzlForm .pzl-chat-labeled-tool:focus-visible,#pzl #pzlForm .pzl-chat-emoji-infield:focus-visible,#pzl #pzlForm .pzl-chat-send:focus-visible{outline:3px solid #78b8e8;outline-offset:2px}
#pzl #pzlForm .pzl-chat-labeled-tool:active{transform:translateY(1px)}
#pzl .pzl-composer-more-menu{position:absolute;left:7px;bottom:calc(100% + 8px);z-index:45;display:flex;flex-direction:column;gap:4px;width:min(230px,80vw);padding:8px;background:#fff;border:1px solid #d9e4ed;border-radius:14px;box-shadow:0 12px 34px #17344d30}
#pzl .pzl-composer-more-menu[hidden]{display:none!important}
#pzl .pzl-composer-more-menu button{display:flex;align-items:center;gap:10px;width:100%;min-height:42px;padding:8px 10px!important;border:0!important;border-radius:9px!important;background:#f5f8fb!important;color:#1b3c56!important;text-align:left;font-size:13px!important;font-weight:800}
#pzl .pzl-composer-more-menu button:active{background:#e6f2fb!important}
@media(max-width:1024px){
 #pzl.chat-mobile-mode #pzlForm.pzl-chat-composer{gap:5px;padding:7px 7px calc(7px + env(safe-area-inset-bottom,0px))}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-input-wrap{flex:1 1 auto;width:0;min-width:0}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-input-wrap input#pzlText{width:100%;height:42px;min-height:42px;padding:9px 44px 9px 12px!important;font-size:14px!important}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-tool,#pzl.chat-mobile-mode #pzlForm .pzl-chat-send{width:40px;min-width:40px;height:46px;min-height:46px;flex:0 0 40px;font-size:17px!important}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-labeled-tool{width:40px;min-width:40px;height:46px;min-height:46px;flex:0 0 40px;gap:2px;padding:3px 1px!important}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-labeled-tool svg{width:19px;height:19px}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-labeled-tool .pzl-chat-tool-label{font-size:8px}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-emoji-infield{width:32px;min-width:32px;height:32px;min-height:32px;right:4px;font-size:19px!important}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-send svg{width:19px;height:19px}
 #pzl.chat-mobile-mode .pzl-composer-more-menu{left:5px;bottom:calc(100% + 7px);width:min(230px,82vw)}
}
/* Final stability layer: keep the chat identity and composer fixed while only messages scroll. */
#pzl #pzlPane-chat{min-height:0;overflow:hidden;}
#pzl #pzlPane-chat .pzl-messenger{height:100%;min-height:0;overflow:hidden;}
/* One-pane mobile/tablet chat: never show the directory and a conversation side-by-side. */
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger{display:flex!important;width:100%!important;height:100%!important;min-height:0!important;overflow:hidden!important}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger:not(.thread-open) .pzl-conversations{display:flex!important;width:100%!important;min-width:0!important;flex:1 1 100%!important;border-right:0!important}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger:not(.thread-open) .pzl-chat-main{display:none!important}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger.thread-open .pzl-conversations{display:none!important}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger.thread-open .pzl-chat-main{display:flex!important;width:100%!important;min-width:0!important;flex:1 1 100%!important}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-conversations{min-width:0!important;max-width:none!important}

#pzl #pzlPane-chat .pzl-chat-main{display:flex;flex-direction:column;min-height:0;height:100%;overflow:hidden;}
#pzl #pzlPane-chat .pzl-chat-header{position:relative;z-index:6;flex:0 0 auto;min-height:62px;overflow:hidden;background:#fff;}
#pzl #pzlPane-chat .pzl-message-search{position:relative;z-index:5;flex:0 0 auto;background:#fff;}
#pzl #pzlPane-chat #pzlLog{flex:1 1 auto;min-height:0;height:auto;max-height:none;overflow-y:auto;overflow-x:hidden;overscroll-behavior:contain;overflow-anchor:none;-webkit-overflow-scrolling:touch;}
#pzl #pzlLog .pzl-chat-pending{color:#64748b;font-size:10px;font-style:italic;}
#pzl #pzlLog[data-pz-pull-refreshing='1']::before,#pzl #pzlChatConversations[data-pz-pull-refreshing='1']::before{content:'Đang đồng bộ tin nhắn…';position:sticky;top:0;z-index:2;display:block;width:max-content;max-width:100%;margin:0 auto 8px;padding:5px 12px;border-radius:16px;background:#dbeafe;color:#1d4ed8;font-size:11px;font-weight:700;box-shadow:0 2px 8px #0f172a18;}
#pzl #pzlPane-chat #pzlReplyPreview,#pzl #pzlPane-chat #pzlVoicePreview{flex:0 0 auto;max-height:22dvh;overflow:auto;}
#pzl #pzlPane-chat #pzlForm{position:relative;z-index:7;flex:0 0 auto;display:flex;align-items:center;flex-wrap:nowrap;overflow:visible;background:#fff;}
#pzl #pzlPane-chat #pzlForm .pzl-chat-send{display:grid!important;place-items:center!important;align-content:center!important;justify-content:center!important;box-sizing:border-box!important;padding:0!important;line-height:0!important;flex:0 0 46px!important;}
#pzl #pzlPane-chat #pzlForm .pzl-chat-send svg{display:block!important;width:21px!important;height:21px!important;margin:0!important;transform:none!important;flex:none!important;}
#pzl #pzlPane-chat #pzlForm .pzl-chat-send svg path{vector-effect:non-scaling-stroke;}
@media(max-width:1024px){
 #pzl.chat-mobile-mode #pzlPane-chat{height:100%!important;max-height:100%!important;min-height:0!important;}
 #pzl.chat-mobile-mode #pzlPane-chat .pzl-chat-main{height:100%!important;min-height:0!important;}
 #pzl.chat-mobile-mode #pzlPane-chat .pzl-chat-header{position:sticky;top:0;min-height:62px;}
 #pzl.chat-mobile-mode #pzlPane-chat #pzlLog{min-height:0;height:auto;flex:1 1 auto;}
 #pzl.chat-mobile-mode #pzlPane-chat #pzlForm .pzl-chat-send{flex-basis:40px!important;width:40px!important;min-width:40px!important;height:46px!important;min-height:46px!important;}
}
/* One-to-one call uses a phone-call shell; the shared-room design remains unchanged. */
#pzl.pzl-direct-call-mode #pzlPane-call{background:#07111f!important;color:#fff!important;}
#pzl.pzl-direct-call-mode .pzl-meet-head{background:linear-gradient(110deg,#0d243a,#112d47)!important;border-bottom:1px solid #29445f!important;}
#pzl.pzl-direct-call-mode .pzl-meet-head>div{min-width:0;}
#pzl.pzl-direct-call-mode #pzlCallTitle{display:block;color:#fff;font-size:16px;font-weight:900;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:min(62vw,520px);}
#pzl.pzl-direct-call-mode #pzlMeetCount{display:none!important;}
#pzl.pzl-direct-call-mode .pzl-meet-stage{background:radial-gradient(circle at 50% 30%,#183b57 0%,#0a1827 52%,#050b13 100%);}
#pzl.pzl-direct-call-mode #pzlVideos{max-width:1100px;margin:auto;}
#pzl.pzl-direct-call-mode .pzl-meet-tile{border:1px solid #28445e;box-shadow:0 12px 38px #0006;}
#pzl.pzl-direct-call-mode .pzl-meet-minimize{background:#24425d!important;border:1px solid #54728e!important;color:#fff!important;}
#pzl.pzl-direct-call-mode #pzlCallBar{background:linear-gradient(180deg,#0b1b2d,#081321)!important;border-top:1px solid #22384d!important;}
#pzl.pzl-direct-call-mode .pzl-meet-end{background:#d6384b!important;}
#pzl.pzl-direct-call-mode .pzl-meet-empty{background:transparent!important;color:#dbeafe!important;}

/* FINAL VÂN TRÌ LOUNGE THEME — premium navy like the supplied home-screen concept.
   The older light lounge palette above is intentionally superseded here. */
#pzl{
  width:100vw!important;max-width:100vw!important;min-width:0!important;
  overflow-x:hidden!important;overscroll-behavior:contain;
  background:
    radial-gradient(ellipse at 12% -8%,#123f70 0%,transparent 38%),
    radial-gradient(ellipse at 92% 14%,#0d3158 0%,transparent 34%),
    linear-gradient(160deg,#06152b 0%,#081d38 52%,#061326 100%)!important;
  color:#edf5ff!important;font-family:Inter,system-ui,-apple-system,'Segoe UI',sans-serif!important;
}
#pzl,#pzl *{box-sizing:border-box}
#pzl>*{
  width:min(100%,1320px)!important;max-width:1320px!important;min-width:0!important;
  margin-inline:auto!important;padding-inline:clamp(12px,2vw,24px)!important;
}
#pzl>header{
  flex:0 0 auto;min-height:78px!important;display:flex!important;align-items:center!important;
  justify-content:space-between!important;gap:12px!important;flex-wrap:nowrap!important;
  background:linear-gradient(100deg,#071a33ee,#0d2c50ee)!important;
  border-bottom:1px solid #31577d!important;box-shadow:0 8px 24px #0003;
}
#pzl header #pzlTitle{min-width:0;color:#fff!important;font-size:clamp(18px,2vw,25px)!important;font-weight:900!important;letter-spacing:-.02em;overflow-wrap:anywhere}
#pzl header>span{display:flex!important;align-items:center;gap:8px;width:auto!important;flex:0 0 auto}
#pzl header button{background:#183a60!important;color:#f3f8ff!important;border:1px solid #426487!important;border-radius:13px!important;min-height:42px!important;padding:9px 15px!important}
#pzl header button.bad{background:#d83e51!important;color:#fff!important;border:0!important}
#pzl #pzlLobbyStatus{flex:0 0 auto;min-width:0}
#pzl #pzlHint{
  margin:12px 0 10px!important;padding:13px 16px!important;
  border:1px solid #31577c!important;border-radius:16px!important;
  background:linear-gradient(110deg,#102d4d,#0d2543)!important;
  color:#e4efff!important;font-size:clamp(13px,1.3vw,16px)!important;line-height:1.55;
  white-space:normal!important;overflow-wrap:anywhere;box-shadow:0 5px 18px #0002;
}
#pzl #pzlStart{
  min-height:58px!important;margin:7px 0 12px!important;padding:13px 18px!important;
  border:1px solid #ffd36c!important;border-radius:16px!important;
  background:linear-gradient(100deg,#ff9e0b,#ffbd24)!important;color:#10223b!important;
  font-size:clamp(16px,2vw,20px)!important;font-weight:950!important;
  box-shadow:0 8px 22px #f59e0b38!important;
}
#pzl #pzlStart.on{background:linear-gradient(100deg,#164f89,#2673b8)!important;border-color:#70baff!important;color:#fff!important}
#pzl #pzlStart.locked,#pzl #pzlStart:disabled{background:linear-gradient(100deg,#405671,#627991)!important;border-color:#7088a1!important;color:#e7eff8!important;opacity:.78}
#pzl #pzlConnectionStatus{background:#3a2a16!important;border-color:#d79b3f!important;color:#ffdda2!important}
#pzl #pzlConnectionStatus button{background:#1766a5!important;color:#fff!important}
#pzl nav{
  flex:0 0 auto;display:grid!important;grid-template-columns:repeat(4,minmax(0,1fr))!important;
  gap:9px!important;padding-top:9px!important;padding-bottom:11px!important;
  border-bottom:1px solid #29496b;
}
#pzl nav button{
  width:100%;min-width:0!important;min-height:50px!important;padding:9px 6px!important;
  border-radius:14px!important;border:1px solid #315577!important;
  background:linear-gradient(145deg,#132f50,#102642)!important;color:#dbeafe!important;
  font-size:clamp(11px,1.1vw,14px)!important;line-height:1.25!important;
  white-space:normal!important;overflow-wrap:anywhere;box-shadow:0 4px 12px #0002;
}
#pzl nav button.on{
  background:linear-gradient(110deg,#1767a5,#2384c6)!important;
  border-color:#56b4f0!important;color:#fff!important;box-shadow:0 6px 18px #0879bb44!important;
}
#pzl nav button.new::after{color:#ffb422!important}
#pzl main{
  flex:1 1 auto;min-width:0!important;width:100%!important;max-width:1320px!important;
  overflow-x:hidden!important;overflow-y:auto!important;padding-top:8px!important;
  padding-bottom:max(22px,env(safe-area-inset-bottom,0px))!important;
  overscroll-behavior:contain;-webkit-overflow-scrolling:touch;
}
#pzl main>section{min-width:0!important;width:100%}
#pzl #pzlPane-list{min-width:0!important}
#pzl .pzl-rules{
  background:linear-gradient(110deg,#342a1a,#302719)!important;
  border:1px solid #a87934!important;border-left:4px solid #ffb52d!important;
  border-radius:14px!important;color:#ffe9bf!important;
  box-shadow:0 6px 18px #0003!important;
}
#pzl .pzl-rules>b{color:#ffd27d!important}
#pzl .pzl-checkin-card{
  margin:14px 0!important;padding:clamp(14px,2vw,21px)!important;
  background:linear-gradient(135deg,#102d4d 0%,#102744 58%,#132f50 100%)!important;
  border:1px solid #3277a9!important;border-left:4px solid #21c6b4!important;
  border-radius:19px!important;color:#f1f7ff!important;
  box-shadow:0 12px 30px #0003,inset 0 1px 0 #ffffff0a!important;
}
#pzl .pzl-checkin-top>b{color:#f2f7ff!important;font-size:clamp(14px,1.4vw,17px)!important;font-weight:950!important}
#pzl .pzl-checkin-guide{color:#b9cde2!important;font-size:13px!important;line-height:1.55}
#pzl .pzl-checkin-state{background:#123f4c!important;color:#6ce8d1!important;border:1px solid #237c7a}
#pzl .pzl-checkin-state.social{background:#183e66!important;color:#9ed1ff!important;border:1px solid #3478b3}
#pzl .pzl-checkin-slots{color:#d7e7f8!important;font-size:14px!important;line-height:1.6}
#pzl .pzl-checkin-edit{
  background:linear-gradient(100deg,#ff9d0a,#ffbf2c)!important;color:#14243c!important;
  border:1px solid #ffe09a!important;border-radius:14px!important;
  box-shadow:0 7px 18px #f59e0b2b!important;font-weight:950!important;
}
#pzl .pzl-checkin-edit:disabled{
  background:linear-gradient(100deg,#405671,#627991)!important;border-color:#7088a1!important;
  color:#e7eff8!important;opacity:.8!important;
}
#pzl .pzl-view{display:flex!important;align-items:center;gap:9px!important;flex-wrap:wrap;margin:13px 0!important}
#pzl .pzl-view>b{color:#edf5ff!important;font-weight:900!important}
#pzl .pzl-view button{background:#163657!important;color:#dcecff!important;border:1px solid #315b80!important;border-radius:999px!important}
#pzl .pzl-view button.on{background:#176db0!important;color:#fff!important;border-color:#55b5ef!important}
#pzl #pzlMembers{min-width:0!important}
#pzl #pzlMembers>.row{
  display:flex!important;align-items:center!important;justify-content:space-between!important;gap:12px!important;
  min-width:0!important;margin:8px 0!important;padding:14px 16px!important;
  background:linear-gradient(110deg,#102c4b,#112944)!important;
  color:#f1f7ff!important;border:1px solid #294e72!important;border-radius:14px!important;
  box-shadow:0 5px 15px #0002!important;overflow-wrap:anywhere;
}
#pzl #pzlMembers>.row>span:first-child{min-width:0;color:#edf5ff!important;font-weight:750}
#pzl #pzlMembers>.row>span:last-child{flex:0 1 auto;text-align:right}
#pzl #pzlMembers>.row>span:last-child[style]{color:#6ee7c4!important}
#pzl #pzlMembers>.row:last-child{border-bottom:1px solid #294e72!important}
#pzl .pzl-time-group{
  background:linear-gradient(135deg,#102c4b,#102541)!important;
  border:1px solid #31587c!important;border-radius:15px!important;color:#eaf3ff!important;
  box-shadow:0 6px 18px #0002!important;
}
#pzl .pzl-time-group h4{color:#6ee7d1!important}
#pzl .pzl-time-group h4 small{color:#aac2dd!important}
#pzl .pzl-queue-section{background:#102b49!important;border:1px solid #31587c!important;color:#eaf3ff!important}
#pzl .pzl-queue-title{color:#71e5d3!important}
#pzl .pzl-queue-item{border-top:1px solid #294b6e!important}
#pzl .pzl-queue-name{color:#eff6ff!important}
#pzl .pzl-queue-empty{color:#a9bfd7!important}
#pzl .bar{background:linear-gradient(110deg,#3b2b17,#342819)!important;color:#ffe8c0!important;border:1px solid #926a31!important}
#pzl .bar button{background:#176fae!important;color:#fff!important}
#pzl p{color:#b8cbe0}
@media(max-width:640px){
  #pzl>*{padding-inline:12px!important}
  #pzl>header{min-height:66px!important;padding-top:calc(8px + env(safe-area-inset-top,0px))!important;padding-bottom:8px!important}
  #pzl header #pzlTitle{font-size:18px!important;line-height:1.2}
  #pzl header button{min-height:40px!important;padding:8px 10px!important;font-size:12px!important}
  #pzl #pzlHint{font-size:13px!important;padding:11px 12px!important}
  #pzl nav{gap:6px!important;padding-top:7px!important;padding-bottom:8px!important}
  #pzl nav button{min-height:48px!important;padding:7px 3px!important;font-size:11px!important;border-radius:11px!important}
  #pzl main{padding-top:4px!important}
  #pzl .pzl-checkin-card{padding:13px!important;border-radius:15px!important}
  #pzl #pzlMembers>.row{padding:12px!important;gap:7px!important}
  #pzl #pzlMembers>.row>span:last-child{font-size:11px!important}
}
@media(min-width:641px){
  #pzl #pzlPane-list{max-width:1100px;margin-inline:auto}
}
@media(prefers-reduced-motion:reduce){#pzl *,#pzl *::before,#pzl *::after{scroll-behavior:auto!important;animation:none!important;transition:none!important}}
/* VÂN TRÌ BOARDROOM / GAME UI — navy, electric blue and orange reference palette. */
#pzl.pzl-board-home-focus>header,#pzl.pzl-board-home-focus>#pzlLobbyStatus,#pzl.pzl-board-home-focus>nav,
#pzl.pzl-game-page-focus>header,#pzl.pzl-game-page-focus>#pzlLobbyStatus,#pzl.pzl-game-page-focus>nav{display:none!important}
#pzl.pzl-board-home-focus>main,#pzl.pzl-game-page-focus>main{width:100%!important;max-width:none!important;padding:0 0 112px!important;overflow-x:hidden!important}
#pzl.pzl-board-home-focus #pzlPane-boardrooms,#pzl.pzl-game-page-focus #pzlPane-game{width:100%!important;max-width:none!important;padding:0!important;margin:0!important}
#pzl .pz-board-page,#pzl .pz-game-page-inner{width:min(100%,900px);margin:0 auto;padding:0 clamp(12px,2.8vw,24px) 22px;color:#edf5ff}
#pzl .pz-board-page-header{display:flex;align-items:center;gap:12px;min-height:100px;padding:13px 0 14px;background:linear-gradient(100deg,#061a35,#09284b);border-bottom:1px solid #244f7d}
#pzl .pz-board-page-back{display:grid;place-items:center;flex:0 0 42px;width:42px;height:42px;min-height:42px!important;padding:0!important;border-radius:50%!important;background:#12385f!important;border:1px solid #3d75a7!important;color:#fff!important;font-size:34px!important;line-height:1!important}
#pzl .pz-board-page-brand{display:flex;align-items:center;gap:10px;min-width:0;flex:1}
#pzl .pz-board-page-brand img{width:58px;height:58px;flex:0 0 58px;object-fit:contain}
#pzl .pz-board-page-brand span{display:grid;gap:3px;min-width:0}
#pzl .pz-board-page-brand b{font-size:clamp(20px,4.8vw,27px);font-weight:950;line-height:1.08;color:#fff}
#pzl .pz-board-page-brand small{color:#c2d6ed;font-size:12px;line-height:1.25}
#pzl .pz-board-page-actions{display:flex;align-items:center;gap:10px}
#pzl .pz-board-bell,#pzl .pz-board-page-avatar{display:grid;place-items:center;position:relative;width:48px;height:48px;min-height:48px!important;padding:0!important;border-radius:50%!important;border:2px solid #3980ba!important;background:linear-gradient(145deg,#123e6d,#0b2444)!important;color:#fff!important;font-size:23px!important;font-weight:900}
#pzl .pz-board-page-avatar{border:2px solid #ffbf24!important;background:linear-gradient(135deg,#2677b7,#12345b)!important;font-size:14px!important}
#pzl .pz-board-page-avatar{overflow:hidden}
#pzl .pz-board-page-avatar img{display:block;width:100%;height:100%;border-radius:50%;object-fit:cover}
#pzl .pz-board-hero{display:block;width:100%;aspect-ratio:4.05/1;min-height:112px;max-height:220px;object-fit:cover;margin:14px 0 28px;border:2px solid #1d7bc0;border-radius:23px;box-shadow:0 8px 24px #00102488}
#pzl .pz-board-list-title{display:flex;align-items:center;gap:12px;margin:0 0 16px;color:#f6f9ff;font-size:clamp(18px,4.8vw,24px);font-weight:950;line-height:1.2}
#pzl .pz-board-list-title span{font-size:31px}
#pzl .pz-board-game-list{display:grid;gap:18px}
#pzl .pz-board-section-label{margin:20px 0 -4px;color:#d9e9fb;font-size:clamp(16px,4vw,19px);font-weight:900;letter-spacing:.01em}
#pzl .pz-board-create-list{margin:0 0 4px}
#pzl .pz-board-create-cta{display:flex!important;align-items:center;gap:14px;width:100%;min-height:108px!important;padding:18px 20px!important;border:2px solid #f6b934!important;border-radius:22px!important;background:linear-gradient(120deg,#0f477d,#0c2d55 60%,#102447)!important;color:#f8fbff!important;text-align:left!important;box-shadow:0 10px 25px #0005,inset 0 1px 0 #ffffff20!important}
#pzl .pz-board-create-icon{display:grid;place-items:center;flex:0 0 62px;width:62px;height:62px;border-radius:18px;background:linear-gradient(145deg,#ffbd32,#ed8508);color:#fff;font-size:38px;line-height:1}
#pzl .pz-board-create-copy{display:grid;gap:7px;flex:1;min-width:0}
#pzl .pz-board-create-copy strong{font-size:clamp(20px,5vw,26px);font-weight:950;line-height:1.15}
#pzl .pz-board-create-copy small{font-size:clamp(13px,3.3vw,16px);line-height:1.4;color:#d0e6fc}
#pzl .pz-board-create-arrow{font-size:36px;line-height:1;color:#ffcf62}
#pzl .pz-board-create-cta:active{transform:scale(.99);filter:brightness(1.08)}
#pzl .pz-board-game-card{display:grid!important;grid-template-columns:49% minmax(0,1fr);width:100%;min-width:0;min-height:0!important;aspect-ratio:2.38/1;padding:0!important;overflow:hidden;border:2px solid #1768ad!important;border-radius:24px!important;background:linear-gradient(120deg,#0b3463,#092446 58%,#0a2141)!important;color:#f6f9ff!important;text-align:left!important;box-shadow:0 10px 24px #0005,inset 0 1px 0 #9bd9ff22!important}
#pzl .pz-board-game-art{display:block;position:relative;min-width:0;min-height:0;overflow:hidden;background:#0a3260}
#pzl .pz-board-game-art:after{content:'';position:absolute;inset:0;background:linear-gradient(90deg,transparent 72%,#0a2b54aa 100%);pointer-events:none}
#pzl .pz-board-game-art img{display:block;width:100%;height:100%;object-fit:cover}
#pzl .pz-board-game-info{display:flex;flex-direction:column;justify-content:flex-start;align-items:stretch;gap:0;min-width:0;padding:clamp(10px,2.3vw,22px) clamp(10px,2.5vw,24px) clamp(10px,2.3vw,20px) clamp(8px,1.8vw,15px)}
#pzl .pz-board-game-top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px}
#pzl .pz-board-game-top i{display:grid;place-items:center;width:clamp(48px,11vw,76px);height:clamp(48px,11vw,76px);border-radius:50%;border:2px solid #2b8de3;background:radial-gradient(circle at 30% 20%,#2a9af5,#064281 70%);color:#fff;font-size:clamp(28px,7vw,44px);font-style:normal;font-weight:950;box-shadow:0 4px 12px #00152c88}
#pzl .pz-board-game-card.xiangqi .pz-board-game-top i{border-color:#ff6854;background:radial-gradient(circle at 30% 20%,#ff7863,#b51f25 72%);font-family:serif}
#pzl .pz-board-game-top b{color:#fff;font-size:36px;line-height:1;font-weight:400}
#pzl .pz-board-game-info>strong{color:#fff;font-size:clamp(20px,4.6vw,30px);font-weight:950;line-height:1.1}
#pzl .pz-board-game-info>small{display:block;margin-top:10px;color:#c5d9ef;font-size:clamp(11px,2.7vw,16px);font-weight:550;line-height:1.5}
#pzl .pz-board-game-info>em{display:flex;align-items:center;justify-content:center;min-height:clamp(42px,8.5vw,66px);margin-top:auto;padding:8px 10px;border:2px solid #ffdc65;border-radius:999px;background:linear-gradient(100deg,#ff9d05,#ffb914);color:white;font-size:clamp(13px,3vw,18px);font-style:normal;font-weight:950;text-align:center;white-space:nowrap;box-shadow:0 6px 16px #f59e0b33}
#pzl .pz-board-game-card:active{transform:scale(.99);filter:brightness(1.08)}
#pzl .pz-board-recent{margin:48px 0 0;padding:20px 18px 19px;border:2px solid #1b5288;border-radius:24px;background:linear-gradient(130deg,#102e55,#0c2444);box-shadow:0 8px 22px #0004}
#pzl .pz-board-recent-heading{display:flex;align-items:center;gap:13px;color:#f5f8ff;font-size:clamp(17px,4.3vw,23px)}
#pzl .pz-board-recent-heading span{font-size:32px}
#pzl .pz-board-recent p{display:flex;justify-content:center;align-items:center;gap:12px;margin:20px 0 0;color:#a9c2e0;font-size:clamp(13px,3.2vw,18px);text-align:center}
#pzl .pz-board-recent p span{font-size:25px}
#pzl .pz-board-public-entry{display:flex;align-items:center;gap:12px;width:100%;margin:14px 0 0;padding:13px 15px!important;border:1px solid #285a86!important;border-radius:16px!important;background:#0c2544!important;color:#eaf4ff!important;text-align:left!important}
#pzl .pz-board-public-entry>span:first-child{font-size:24px}
#pzl .pz-board-public-entry>span:nth-child(2){display:grid;gap:3px;flex:1;min-width:0}
#pzl .pz-board-public-entry b{font-size:14px;color:#fff}
#pzl .pz-board-public-entry small{font-size:11px;color:#aac3df}
#pzl .pz-board-public-entry>strong{font-size:25px;color:#d4e8ff}
body.pz-board-ui #pzHomeBottomNav,
body.pz-board-ui #pzMobileDock,
body.pz-board-ui #pzGuestStickyTicket,
body.pz-board-ui #pzGuestStickyTicketButton{display:none!important}
/* A board page is a separate full-screen destination, never a layer mixed with Sảnh Trà Đá. */
body.pz-board-ui #mainApp{visibility:hidden!important;pointer-events:none!important}
body.pz-games-overlay-open #pzl{position:fixed!important;inset:0!important;z-index:10050!important;display:flex!important;visibility:visible!important;pointer-events:auto!important}
body.pz-games-overlay-open #mainApp{visibility:hidden!important;pointer-events:none!important}
/* The invitation and live boards use the same navy shell; traditional board squares remain readable. */
#pzl .pz-game-page-inner{padding-top:10px}
#pzl .pz-game-head{background:linear-gradient(120deg,#0d3157,#0b2443)!important;border:1px solid #28649b!important;border-radius:20px!important;box-shadow:0 10px 24px #0004!important}
#pzl .pz-game-brand{gap:9px}
#pzl .pz-game-brand img{width:44px;height:44px;object-fit:contain}
#pzl .pz-game-brand small{color:#7fc9ff!important;letter-spacing:.12em}
#pzl .pz-game-brand b{color:#fff!important}
#pzl .pz-game-brand em{color:#bfd4ec!important}
#pzl .pzl-board-back{display:grid!important;place-items:center;width:42px;height:42px;min-height:42px!important;padding:0!important;border:1px solid #3c78ab!important;border-radius:50%!important;background:#123d66!important;color:#fff!important;font-size:30px!important;line-height:1!important}
#pzl .pz-game-exit{border:1px solid #ffb6a8!important;border-radius:13px!important;background:linear-gradient(100deg,#a72b38,#d94a50)!important;color:#fff!important;font-weight:900!important}
#pzl .pz-game-status{background:linear-gradient(110deg,#0d3b56,#102b4a)!important;border:1px solid #2679a7!important;color:#e9f7ff!important}
#pzl .pz-game-status b{color:#fff!important}
#pzl .pz-game-status small{color:#a9cce9!important}
#pzl .pz-live-dot{background:#2ce0a2!important;box-shadow:0 0 0 4px #2ce0a222!important}
#pzl .pz-board-frame{background:linear-gradient(145deg,#0e3155,#0a1d37)!important;border:2px solid #2669a3!important;border-radius:20px!important;box-shadow:0 12px 32px #0005!important}
#pzl .pz-board-caption{color:#d7e9fb!important}
#pzl .pz-game-select-head{margin-bottom:12px}
#pzl .pz-game-select-banner{display:flex;align-items:center;gap:14px;margin:10px 0 15px;padding:16px;border:1px solid #2c79b5;border-radius:18px;background:linear-gradient(110deg,#0e3d6d,#0c2446);box-shadow:0 8px 22px #0004}
#pzl .pz-game-select-banner.xiangqi{border-color:#c85654;background:linear-gradient(110deg,#4d1d2b,#0e2c50)}
#pzl .pz-game-select-icon{display:grid;place-items:center;flex:0 0 60px;width:60px;height:60px;border:2px solid #57b8ff;border-radius:50%;background:radial-gradient(circle at 25% 20%,#2b9bf4,#064080);color:#fff;font-size:39px;font-weight:950}
#pzl .pz-game-select-banner.xiangqi .pz-game-select-icon{border-color:#ff806d;background:radial-gradient(circle at 25% 20%,#ff7863,#a31f2b);font-family:serif}
#pzl .pz-game-select-banner>span:last-child{display:grid;gap:5px}
#pzl .pz-game-select-banner b{font-size:23px;color:#fff}
#pzl .pz-game-select-banner small{font-size:13px;color:#c5d9ee}
#pzl .pz-game-alert,#pzl .pz-game-select-note{display:flex;flex-direction:column;gap:5px;margin:12px 0;padding:15px;border:1px solid #315e87;border-radius:16px;background:#102b4c;color:#edf6ff}
#pzl .pz-game-alert span,#pzl .pz-game-select-note small{color:#b3cbe4;font-size:12px}
#pzl .pz-game-select-note{flex-direction:row;align-items:center;gap:12px}
#pzl .pz-game-select-note>span:first-child{font-size:26px}
#pzl .pz-game-select-note>span:last-child{display:grid;gap:4px}
#pzl .pz-opponent-section{margin-top:14px;padding:16px;border:1px solid #2a5e8c;border-radius:18px;background:linear-gradient(135deg,#102e50,#0b203d)}
#pzl .pz-opponent-heading{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:10px;color:#fff}
#pzl .pz-opponent-heading b{font-size:17px}
#pzl .pz-opponent-heading small{color:#a9c7e5;font-size:11px}
#pzl .pz-opponent-list{display:grid;gap:9px}
#pzl .pz-opponent-card{display:flex;align-items:center;gap:10px;min-width:0;padding:10px;border:1px solid #2b4f72;border-radius:14px;background:#0a1f39}
#pzl .pz-opponent-avatar{display:grid;place-items:center;flex:0 0 44px;width:44px;height:44px;overflow:hidden;border:2px solid #4da7e8;border-radius:50%;background:#174b7d;color:#fff;font-size:17px;font-weight:900}
#pzl .pz-opponent-avatar img{width:100%;height:100%;object-fit:cover}
#pzl .pz-opponent-meta{display:grid;gap:3px;flex:1;min-width:0}
#pzl .pz-opponent-meta b{overflow:hidden;color:#fff;font-size:13px;text-overflow:ellipsis;white-space:nowrap}
#pzl .pz-opponent-meta small{color:#9ebbd8;font-size:10px}
#pzl .pz-opponent-card button{flex:0 0 auto;min-height:38px!important;padding:8px 12px!important;border:1px solid #ffdb69!important;border-radius:999px!important;background:linear-gradient(100deg,#ff9f08,#ffbd25)!important;color:#142c49!important;font-size:12px;font-weight:950}
#pzl .pz-opponent-empty{display:grid;justify-items:center;gap:8px;padding:25px 14px;color:#dbeafe;text-align:center}
#pzl .pz-opponent-empty>span{display:grid;place-items:center;width:54px;height:54px;border-radius:50%;background:#143e69;color:#fff;font-size:30px}
#pzl .pz-opponent-empty small{max-width:340px;color:#a9c3df;line-height:1.5}
#pzl.pzl-game-page-focus .board.chess{border-color:#2c6698!important}
#pzl.pzl-game-page-focus .board.chess button{background:#e5edf8!important}
#pzl.pzl-game-page-focus .board.chess button.dk{background:#28547d!important}
#pzl.pzl-game-page-focus .board.chess i.w{color:#fffdf4!important;text-shadow:0 1px 2px #102b4b,0 0 3px #102b4b!important}
#pzl.pzl-game-page-focus .board.chess i.b{color:#101d2c!important;text-shadow:0 1px 0 #fff!important}
#pzl.pzl-game-page-focus .board button.sel{background:#ffcb43!important;box-shadow:inset 0 0 0 3px #c67b0b!important}
#pzl.pzl-game-page-focus .board button.to{box-shadow:inset 0 0 0 3px #20c7a5!important}
@media(max-width:640px){
 #pzl .pz-board-page{padding-inline:11px;padding-bottom:20px}
 #pzl .pz-board-page-header{min-height:86px;gap:8px;padding:9px 0 12px}
 #pzl .pz-board-page-back{width:37px;height:37px;flex-basis:37px;min-height:37px!important;font-size:30px!important}
 #pzl .pz-board-page-brand{gap:7px}
 #pzl .pz-board-page-brand img{width:49px;height:49px;flex-basis:49px}
 #pzl .pz-board-page-brand small{font-size:10px}
 #pzl .pz-board-page-actions{gap:6px}
 #pzl .pz-board-bell,#pzl .pz-board-page-avatar{width:41px;height:41px;min-height:41px!important;font-size:19px!important}
 #pzl .pz-board-hero{margin:12px 0 22px;border-radius:18px;min-height:88px}
 #pzl .pz-board-list-title{margin-bottom:13px}
 #pzl .pz-board-game-list{gap:14px}
 #pzl .pz-board-quick-games{gap:12px}
 #pzl .pz-board-quick-games .pz-board-game-card{aspect-ratio:2.25/1}
 #pzl .pz-board-game-card{aspect-ratio:2.16/1;border-radius:19px!important}
 #pzl .pz-board-game-info{padding:9px 9px 9px 7px}
 #pzl .pz-board-game-top{margin-bottom:6px}
 #pzl .pz-board-game-top i{width:46px;height:46px;font-size:28px}
 #pzl .pz-board-game-top b{font-size:27px}
 #pzl .pz-board-game-info>strong{font-size:21px}
 #pzl .pz-board-game-info>small{margin-top:6px;font-size:11px;line-height:1.35}
 #pzl .pz-board-game-info>em{min-height:39px;margin-top:7px;padding:6px 6px;font-size:12px;border-width:1px}
 #pzl .pz-board-recent{margin-top:32px;padding:16px 14px;border-radius:19px}
 #pzl .pz-board-recent-heading{gap:9px;font-size:17px}
 #pzl .pz-board-recent-heading span{font-size:27px}
 #pzl .pz-board-recent p{margin-top:15px;font-size:13px}
 #pzl .pz-board-create-cta{min-height:94px!important;padding:14px!important;gap:11px}#pzl .pz-board-create-icon{width:54px;height:54px;flex-basis:54px;font-size:32px}
 #pzl .pz-game-page-inner{padding:8px 0 18px}
 #pzl .pz-game-head{gap:7px;padding:9px!important;border-radius:15px!important}
 #pzl .pz-game-brand img{width:36px;height:36px}
 #pzl .pz-game-brand small{font-size:8px}
 #pzl .pz-game-brand b{font-size:14px!important}
 #pzl .pz-game-brand em{font-size:10px;max-width:34vw}
 #pzl .pzl-board-back{width:36px;height:36px;min-height:36px!important;font-size:27px!important}
 #pzl .pz-game-exit{min-height:36px!important;padding:7px 9px!important;font-size:11px!important}
 #pzl .pz-game-status{margin:8px 0;padding:10px 11px!important}
 #pzl .pz-game-status b{font-size:12px!important}
 #pzl .pz-game-status small{font-size:10px!important}
 #pzl .pz-board-frame{padding:6px!important;border-radius:15px!important}
 #pzl .pz-opponent-section{padding:11px;border-radius:15px}
 #pzl .pz-opponent-heading{align-items:flex-start;flex-direction:column;gap:3px}
 #pzl .pz-opponent-card{gap:8px;padding:8px}
 #pzl .pz-opponent-avatar{width:38px;height:38px;flex-basis:38px}
 #pzl .pz-opponent-card button{min-height:35px!important;padding:7px 9px!important;font-size:11px}
}

/* End premium lounge override */

`;
    document.head.appendChild(css);
    const el = document.createElement('div'); el.id = 'pzl'; el.hidden = true;
    el.innerHTML = `<header class="row" style="padding-top:calc(8px + env(safe-area-inset-top,0px))"><b id="pzlTitle"></b><span><button type="button" class="pzl-home-return" data-do="home" aria-label="Về giao diện chính"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m3 10 9-7 9 7M5.5 9v11h13V9M9.5 20v-6h5v6"/></svg><span>Trang chủ</span></button><button type="button" data-do="hide">Thu nhỏ</button></span></header>
<div id="pzlLobbyStatus"><p id="pzlHint">Đang khôi phục trạng thái sảnh chờ…</p><button type="button" id="pzlStart" data-do="start" class="start">🎾 BẮT ĐẦU XÉ VÉ</button><div id="pzlInvite"></div><div id="pzlConnectionStatus" hidden role="status" aria-live="polite" style="margin-top:8px;padding:10px 12px;border:1px solid #f59e0b;border-radius:12px;background:#fffbeb;color:#92400e;font-weight:700"><span data-connection-message></span><button type="button" data-do="retry" style="margin-left:8px;background:#1d4ed8;color:#fff;border-radius:8px;padding:6px 10px">Thử kết nối lại</button></div></div>
<nav aria-label="Điều hướng Sảnh Trà Đá">${[['list', '🎟️ Điểm danh'], ['boardrooms', '♟ Phòng cờ'], ['chat', '💬 Chat'], ['call', '📹 Mic/Video']].map(([k, l]) => `<button type="button" id="pzlTab-${k}" data-tab="${k}">${l}</button>`).join('')}</nav>
<main><section id="pzlPane-list">${RULES}<div id="pzlCheckinCard" class="pzl-checkin-card"><div class="pzl-checkin-top"><b>🎟️ ĐIỂM DANH · SẢNH CHỜ XÉ VÉ</b><span id="pzlCheckinState" class="pzl-checkin-state">ĐANG KHÔI PHỤC…</span></div><div class="pzl-checkin-guide">Điểm danh một lần mỗi ngày. Sau khi vào Sảnh Trà Đá, bạn có thể chọn hoặc thay đổi khung giờ chơi bất cứ lúc nào trong ngày.</div><div id="pzlCheckinSlots" class="pzl-checkin-slots">Đang khôi phục khung giờ điểm danh…</div><button type="button" id="pzlCheckinEdit" data-member-edit="1" class="pzl-checkin-edit">Sửa khung giờ của tôi</button></div><div id="pzlMembers"></div></section><section id="pzlPane-boardrooms" hidden>
<div class="pz-board-page">
  <div class="pz-board-page-header">
    <button type="button" class="pz-board-page-back" data-do="hide" aria-label="Quay lại">‹</button>
    <div class="pz-board-page-brand"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì Pickleball"><span><b>Trò chơi</b><small>Giải trí · Giao lưu · Kết nối</small></span></div>
    <div class="pz-board-page-actions"><button type="button" class="pz-board-bell" aria-label="Thông báo"><svg class="pz-bell-icon" viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg></button><span id="pzBoardPageAvatar" class="pz-board-page-avatar">VT</span></div>
  </div>
  <div id="pzlBoardHub">
    <img class="pz-board-hero" src="/assets/images/vantri-games-hero.webp" alt="Vân Trì – Chơi là vui, kết nối là bạn" loading="eager">
    <h2 class="pz-board-list-title"><span>🎮</span>Danh sách trò chơi</h2>
    <div class="pz-board-game-list pz-board-create-list">
      <button type="button" class="pz-board-create-cta" data-board-open="public">
        <span class="pz-board-create-icon" aria-hidden="true">♟</span>
        <span class="pz-board-create-copy"><strong>Tạo phòng cờ</strong><small>Tạo phòng mới, nhập mã hoặc tham gia phòng cờ công khai</small></span>
        <span class="pz-board-create-arrow" aria-hidden="true">›</span>
      </button>
    </div>
    <h3 class="pz-board-section-label">Chơi cờ trực tiếp</h3>
    <div class="pz-board-game-list pz-board-quick-games">
      <button type="button" class="pz-board-game-card chess" data-board-open="chess">
        <span class="pz-board-game-art"><img src="/assets/images/vantri-chess-card-art.webp" alt="Bàn cờ vua và quân cờ" loading="lazy"></span>
        <span class="pz-board-game-info"><span class="pz-board-game-top"><i>♞</i><b>›</b></span><strong>Cờ Vua</strong><small>Thử thách trí tuệ,<br>rèn luyện tư duy</small><em>▶&nbsp; Chơi ngay</em></span>
      </button>
      <button type="button" class="pz-board-game-card xiangqi" data-board-open="xiangqi">
        <span class="pz-board-game-art"><img src="/assets/images/vantri-xiangqi-card-art.webp" alt="Quân cờ tướng bằng gỗ" loading="lazy"></span>
        <span class="pz-board-game-info"><span class="pz-board-game-top"><i>帥</i><b>›</b></span><strong>Cờ Tướng</strong><small>Đấu trí chiến thuật,<br>kết nối đam mê</small><em>▶&nbsp; Chơi ngay</em></span>
      </button>
    </div>
    <section class="pz-board-recent"><div class="pz-board-recent-heading"><span>🏆</span><b>Tiếp tục chơi gần đây</b></div><p><span>◷</span>Chưa có ván chơi gần đây</p></section>
  </div>
  <div id="pzlPublicBoards" hidden><button type="button" class="pzl-board-back" data-board-back="hub">← Danh mục trò chơi</button><div id="pzlPublicBoardsMount"></div></div>
</div>
</section><section id="pzlPane-game" hidden></section><section id="pzlPane-chat" hidden><div class="pzl-messenger" id="pzlMessenger"><aside class="pzl-conversations"><div class="pzl-conv-head"><button type="button" class="pzl-chat-exit" data-chat-exit aria-label="Trở về sảnh">‹</button><div class="pzl-conv-heading"><b>Trò chuyện</b><small>Nhóm chung và tin nhắn riêng</small></div><button type="button" class="pzl-conv-head-icon" data-pz-install-app title="Đưa Sân Pickleball Vân Trì ra màn hình chính" aria-label="Cài Sân Pickleball Vân Trì ra màn hình chính">⌂</button><button type="button" class="pzl-conv-head-icon" data-chat-bubble-enable title="Hiện bong bóng chat" aria-label="Hiện bong bóng chat">💬</button></div><label class="pzl-conv-search"><span>🔍</span><input id="pzlChatSearch" type="search" placeholder="Tìm thành viên đang hoặc đã rời phòng…" autocomplete="off"></label><div id="pzlChatConversations" class="pzl-conv-list"></div></aside><div class="pzl-chat-main"><div class="pzl-chat-header"><button type="button" class="pzl-chat-back" data-chat-back aria-label="Quay lại danh sách">‹</button><div id="pzlChatHeaderAvatar" class="pzl-chat-header-icon pzl-chat-group-avatar">👥</div><div class="pzl-chat-header-title"><b id="pzlChatHeaderTitle">Trà đá Vân Trì</b><small id="pzlChatSubtitle">Trò chuyện cùng thành viên · Phòng ${h(me?.room || '')}</small></div><span class="pzl-chat-live" id="pzlChatLive">Đang kết nối</span><div id="pzlChatHeaderActions" class="pzl-chat-header-actions" hidden aria-label="Gọi riêng"><button type="button" class="pzl-chat-header-call" data-chat-call="mic" aria-label="Gọi thoại" title="Gọi thoại"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5 8 3l3 4-2 2c1.1 2.2 2.8 3.9 5 5l2-2 4 3-1.5 3c-.4.8-1.3 1.2-2.2 1-6.6-1.5-11.3-6.2-12.8-12.8-.2-.9.2-1.8 1-2.2Z"/></svg></button><button type="button" class="pzl-chat-header-call video" data-chat-call="video" aria-label="Gọi video" title="Gọi video"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg></button></div></div><label class="pzl-message-search"><span>🔍</span><input id="pzlMessageSearch" type="search" placeholder="Tìm trong tin nhắn…" autocomplete="off"></label><div id="pzlLog" aria-live="polite"></div><div id="pzlReplyPreview" hidden></div><div id="pzlVoicePreview" hidden></div><div id="pzlEmojiPicker" class="pzl-emoji-picker" hidden>${['😀','😁','😂','🥰','😍','😘','😎','😭','😮','👍','👏','🙏','❤️','💖','🎉','🔥','🍵'].map(e=>`<button type="button" data-chat-insert-emoji="${e}">${e}</button>`).join('')}</div><div id="pzlStickerPicker" class="pzl-sticker-picker" hidden>
  <div class="pzl-sticker-tabs" role="tablist" aria-label="Danh mục nhãn dán">
    <button type="button" class="active" data-chat-sticker-category="all" aria-pressed="true">✨ Tất cả</button>
    <button type="button" data-chat-sticker-category="vantri-funny" aria-pressed="false">😂 Anh Vân Trì</button>
    <button type="button" data-chat-sticker-category="vantri-meme" aria-pressed="false">🤪 Meme bựa</button>
    <button type="button" data-chat-sticker-category="pickleball" aria-pressed="false">🏓 Pickleball</button>
    <button type="button" data-chat-sticker-category="tea-life" aria-pressed="false">🍵 Trà đá</button>
    <button type="button" data-chat-sticker-category="cute-animals" aria-pressed="false">🐾 Thú cưng</button>
    <button type="button" data-chat-sticker-category="emoji" aria-pressed="false">😊 Emoji</button>
  </div>
  <div id="pzlStickerImageGrid" class="pzl-sticker-image-grid">${CHAT_IMAGE_STICKERS.map(s=>`<button type="button" class="pzl-sticker-item" data-chat-sticker="${s.id}" data-sticker-category="${s.category}" aria-label="Gửi ${s.label}" title="${s.label}"><img src="${s.file}" alt="${s.label}" loading="lazy" decoding="async"></button>`).join('')}</div>
  <div id="pzlStickerEmojiGrid" class="pzl-sticker-emoji-grid" hidden>${CHAT_STICKERS.map(e=>`<button type="button" data-chat-sticker="${e}" aria-label="Gửi nhãn dán ${e}">${e}</button>`).join('')}</div>
</div><form id="pzlForm" class="pzl-chat-composer">
  <div id="pzlChatMoreMenu" class="pzl-composer-more-menu" role="menu" aria-label="Chức năng khác" hidden>
    <button type="button" role="menuitem" data-chat-call="mic">📞 <span>Gọi thoại</span></button>
    <button type="button" role="menuitem" data-chat-call="video">🎥 <span>Gọi video</span></button>
    <button type="button" role="menuitem" data-chat-video-pick="1">🎬 <span>Gửi video</span></button>
    <button type="button" role="menuitem" data-chat-sticker-toggle="1">🧩 <span>Nhãn dán</span></button>
    <button type="button" role="menuitem" data-chat-poll-create="1">📊 <span>Tạo bình chọn</span></button>
  </div>
  <button id="pzlMoreToggle" class="pzl-chat-tool pzl-chat-labeled-tool pzl-chat-more-toggle" type="button" data-chat-more-toggle="1" aria-label="Mở chức năng khác" title="Chức năng khác" aria-expanded="false">${CHAT_TOOL_SVGS.more}<span class="pzl-chat-tool-label">Khác</span></button>
  <button id="pzlImagePick" class="pzl-chat-tool pzl-chat-labeled-tool pzl-chat-image-tool" type="button" data-chat-image-pick="1" aria-label="Gửi hình ảnh" title="Gửi hình ảnh"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9" r="1.6"/><path d="m4.5 17 5-5 3.2 3 2.2-2 4.6 4.5M18.5 3v5M16 5.5h5"/></svg><span class="pzl-chat-tool-label">Ảnh</span></button>
  <input id="pzlImageFile" type="file" accept="image/*" hidden>
  <input id="pzlVideoFile" type="file" accept="video/mp4,video/webm,video/quicktime,.mov,.mp4" hidden>
  <button id="pzlVoice" class="pzl-chat-tool pzl-chat-labeled-tool pzl-chat-voice-tool" type="button" aria-label="Ghi tin nhắn thoại" title="Tin nhắn thoại"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect x="9" y="2.8" width="6" height="12" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3M8.5 21h7"/></svg><span class="pzl-chat-tool-label">Thoại</span></button>
  <div class="pzl-chat-input-wrap">
    <input id="pzlText" maxlength="500" placeholder="Nhập tin nhắn…" autocomplete="off">
    <button id="pzlEmojiToggle" class="pzl-chat-emoji-infield" type="button" data-chat-emoji-toggle="1" aria-label="Chèn biểu tượng cảm xúc" title="Biểu tượng cảm xúc"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M8 14s1.3 2 4 2 4-2 4-2M9 9.5h.01M15 9.5h.01"/></svg></button>
  </div>
  <button id="pzlSend" class="pzl-chat-send" type="submit" aria-label="Gửi tin nhắn" title="Gửi tin nhắn"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m21 3-7.2 18-3.8-7-7-3.8L21 3Z"/><path d="M10 14 21 3"/></svg></button>
</form></div></div></section>
<section id="pzlPane-call" hidden><div class="pzl-meet-head"><div><b id="pzlCallTitle">📹 Trà đá Vân Trì · Phòng gọi chung</b><small id="pzlMeetStatus">Chưa tham gia cuộc gọi</small></div><span class="pzl-meet-count" id="pzlMeetCount">0 người trong cuộc gọi</span><button type="button" class="pzl-meet-minimize" data-call-lobby="1" aria-label="Về sảnh chờ" title="Về sảnh chờ">⌄ Sảnh chờ</button></div><div class="pzl-meet-stage"><div id="pzlMeetEmpty" class="pzl-meet-empty"><span class="symbol">🎥</span><b>Cuộc gọi video và micro</b><small>Tham gia bằng micro hoặc camera. Thành viên và chủ sân cùng sử dụng một giao diện.</small></div><div id="pzlVideos"></div></div><div id="pzlMeetPrejoin" class="pzl-meet-prejoin"><b>Sẵn sàng tham gia?</b><p>Chọn cách vào phòng họp. Bạn có thể bật hoặc tắt micro và camera trong cuộc gọi.</p><div class="pzl-meet-join-actions"><button type="button" class="pzl-meet-join secondary" data-call="mic">🎙 Tham gia bằng mic</button><button type="button" class="pzl-meet-join" data-call="video">📹 Tham gia bằng video</button></div></div><div id="pzlCallBar"></div></section></main>`;
    document.body.appendChild(el);
    const floatingClose = document.createElement('button');
    floatingClose.id = 'pzlChatFloatingClose';
    floatingClose.type = 'button';
    floatingClose.dataset.chatFloatClose = '1';
    floatingClose.className = 'pzl-chat-floating-close';
    floatingClose.textContent = '×';
    floatingClose.setAttribute('aria-label', 'Đóng cửa sổ chat nổi');
    el.querySelector('.pzl-chat-header')?.appendChild(floatingClose);
    el.addEventListener('click', ev => {
      const image = ev.target.closest('#pzlLog .pzl-chat-image, #pzlLog .pzl-chat-sticker-image img');
      if (!image || !me) return;
      ev.preventDefault();
      const overlay = document.createElement('div');
      overlay.id = 'pzlChatImageLightbox';
      overlay.setAttribute('role', 'dialog');
      overlay.setAttribute('aria-modal', 'true');
      overlay.setAttribute('aria-label', 'Xem ảnh trong tin nhắn');
      const closeButton = document.createElement('button');
      closeButton.type = 'button';
      closeButton.className = 'pzl-chat-lightbox-close';
      closeButton.textContent = '×';
      closeButton.setAttribute('aria-label', 'Đóng ảnh');
      const fullImage = document.createElement('img');
      fullImage.src = image.src;
      fullImage.alt = image.alt || 'Ảnh trong cuộc trò chuyện';
      overlay.append(closeButton, fullImage);
      const close = () => { overlay.remove(); document.removeEventListener('keydown', onKey); };
      const onKey = event => { if (event.key === 'Escape') close(); };
      overlay.addEventListener('click', event => { if (event.target === overlay || event.target === closeButton) close(); });
      document.addEventListener('keydown', onKey);
      document.body.appendChild(overlay);
      closeButton.focus();
    });
    el.addEventListener('click', ev => {
      // Close an open message menu only when the user clicks outside it.
      // Clicking inside the menu must not bubble into the dismiss behavior.
      const composerMenu = $('pzlChatMoreMenu');
      const insideComposerMenu = ev.target.closest('#pzlChatMoreMenu, [data-chat-more-toggle]');
      if (composerMenu && !insideComposerMenu && !composerMenu.hidden) {
        composerMenu.hidden = true;
        $('pzlMoreToggle')?.setAttribute('aria-expanded', 'false');
      }
      const insideActionArea = ev.target.closest('.pzl-message-actions, .pzl-message-more');
      const selectedMenuAction = ev.target.closest('.pzl-message-more button');
      if (selectedMenuAction) {
        openChatMoreMessage = '';
        const activeMenu = selectedMenuAction.closest('.pzl-message-more');
        if (activeMenu) activeMenu.hidden = true;
      } else if (!insideActionArea && openChatMoreMessage) {
        openChatMoreMessage = '';
        el.querySelectorAll('.pzl-message-more').forEach(menu => { menu.hidden = true; });
      }
      const b = ev.target.closest('button'); if (!b) return;
      const d = b.dataset;
      if (d.do === 'retry') {
        const retryButton = b;
        retryButton.disabled = true;
        retryButton.textContent = 'Đang kết nối…';
        const retryTask = me ? refresh() : join();
        Promise.resolve(retryTask).then(() => {
          if (me) toast('Đã kết nối lại sảnh chờ.', 'success');
        }).catch(error => { fail(error); showJoinFailure(problem); })
          .finally(() => { if (retryButton.isConnected) { retryButton.disabled = false; retryButton.textContent = 'Thử kết nối lại'; } });
        return;
      }
      // Phòng cờ là một trang độc lập, không cần phiên thành viên trong hàng chờ.
      // Cho phép mở mục này ngay cả khi người dùng chưa điểm danh / chưa kết nối sảnh.
      if (d.tab === 'boardrooms') { window.PZOpenGamesHub?.(); return; }
      if (!me) return;
      else if (d.lobbyKick) {
        ev.preventDefault(); ev.stopPropagation();
        kickLoungeMember(me.room, d.lobbyKick, b).catch(error => {
          console.warn('[PeakZone lobby kick]', error);
          toast('Chưa mời được thành viên ra khỏi sảnh.', 'error');
        });
      }
      else if (d.tab) { show(d.tab); syncChatFabVisibility(); }
      else if (d.chatBubbleEnable !== undefined) { setChatFabDismissed(false); renderChatHeads(); syncChatFabVisibility(); toast('Đã bật bong bóng Trà đá Vân Trì. Biểu tượng sẽ nằm ở góc dưới màn hình.','success'); }
      else if (d.pzInstallApp !== undefined) { ev.preventDefault(); installPeakZonePwa(); }
      else if (d.chatPeer) openChatThread(d.chatPeer);
      else if (d.chatMoreToggle !== undefined) {
        const menu = $('pzlChatMoreMenu');
        if (menu) { menu.hidden = !menu.hidden; b.setAttribute('aria-expanded', menu.hidden ? 'false' : 'true'); }
      }
      else if (d.chatPollCreate !== undefined) { $('pzlChatMoreMenu').hidden = true; $('pzlMoreToggle')?.setAttribute('aria-expanded', 'false'); openPollComposer(); }
      else if (d.chatCall) { $('pzlChatMoreMenu').hidden = true; $('pzlMoreToggle')?.setAttribute('aria-expanded', 'false'); const peer = activeChatPeer === 'group' ? '' : activeChatPeer; show('call'); callUp(d.chatCall === 'video', peer); }
      else if (d.peerRetry) { retryPeerFromTile(String(d.peerRetry)).catch(e => { console.warn('[PeakZone peer retry]', e); toast('Chưa thử kết nối lại được. Hãy kiểm tra mạng và quyền camera.', 'error'); }); }
      else if (d.chatVideoPick !== undefined) { $('pzlChatMoreMenu').hidden = true; $('pzlMoreToggle')?.setAttribute('aria-expanded', 'false'); $('pzlVideoFile')?.click(); }
      else if (d.pollChoice !== undefined) togglePollChoice(b);
      else if (d.pollSubmit !== undefined) submitChatPollVote(d.pollSubmit);
      else if (d.pollClose !== undefined) closeChatPoll(d.pollClose);
      else if (d.chatFloatClose !== undefined) { ev.preventDefault(); ev.stopPropagation(); closeFloatingChatWindow(); }
      else if (d.chatExit !== undefined) {
        if (el.classList.contains('pzl-chat-floating-shell')) closeFloatingChatWindow();
        else goBackLounge('list');
      }
      else if (d.chatDeleteThread !== undefined) { ev.preventDefault(); ev.stopPropagation(); deleteChatThreadLocal(d.chatDeleteThread); }
      else if (d.chatBack !== undefined) {
        if (el.classList.contains('pzl-chat-floating-shell')) showFloatingConversationList();
        else {
          $('pzlMessenger')?.classList.remove('thread-open');
          switchThread('group'); replyDraft = null;
          renderConversations();
        }
      }
      else if (d.chatReply) setChatReply(d.chatReply);
      else if (d.chatMoreMenu !== undefined) {
        ev.preventDefault();
        ev.stopPropagation();
        const key = String(d.chatMoreMenu || '');
        openChatMoreMessage = openChatMoreMessage === key ? '' : key;
        el.querySelectorAll('.pzl-message-more').forEach(menu => {
          menu.hidden = !openChatMoreMessage || menu.dataset.messageMore !== openChatMoreMessage;
        });
      }
      else if (d.chatEdit) { openChatMoreMessage = ''; editChatMessage(d.chatEdit); }
      else if (d.chatCopy) { openChatMoreMessage = ''; copyChatMessage(d.chatCopy); }
      else if (d.chatForward) { openChatMoreMessage = ''; forwardChatMessage(d.chatForward); }
      else if (d.chatFavorite) { openChatMoreMessage = ''; const on=toggleChatFavoriteLocal(d.chatFavorite); renderChat(); toast(on?'Đã đánh dấu tin nhắn quan trọng.':'Đã bỏ đánh dấu quan trọng.','success'); }
      else if (d.chatPin) { openChatMoreMessage = ''; pinChatMessage(d.chatPin); }
      else if (d.chatDelete) { openChatMoreMessage = ''; deleteChatMessageLocal(d.chatDelete); }
      else if (d.chatCancelReply !== undefined) { replyDraft=null; renderReplyPreview(); }
      else if (d.chatReactMenu) { const menu=document.querySelector(`[data-reaction-menu=\"${CSS.escape(d.chatReactMenu)}\"]`); if(menu)menu.hidden=!menu.hidden; }
      else if (d.chatReaction) { const menu=b.closest('.pzl-reaction-menu'); if(menu)menu.hidden=true; reactToChatMessage(d.messageId,d.chatReaction); }
      else if (d.chatInsertEmoji) insertChatEmoji(d.chatInsertEmoji);
      else if (d.chatStickerCategory !== undefined) selectChatStickerCategory(d.chatStickerCategory);
      else if (d.chatSticker) sendChatSticker(d.chatSticker);
      else if (d.chatStickerToggle !== undefined) { $('pzlChatMoreMenu').hidden = true; $('pzlMoreToggle')?.setAttribute('aria-expanded', 'false'); $('pzlStickerPicker').hidden = !$('pzlStickerPicker').hidden; $('pzlEmojiPicker').hidden = true; }
      else if (d.chatEmojiToggle !== undefined) { $('pzlChatMoreMenu').hidden = true; $('pzlMoreToggle')?.setAttribute('aria-expanded', 'false'); $('pzlEmojiPicker').hidden = !$('pzlEmojiPicker').hidden; $('pzlStickerPicker').hidden = true; }
      else if (d.chatImagePick !== undefined) $('pzlImageFile')?.click();
      else if (b.dataset.voiceSend!==undefined) sendVoiceDraft();
      else if (b.dataset.voiceRetake!==undefined) { clearVoiceDraft(); startVoiceMessage(); }
      else if (b.dataset.voiceCancel!==undefined) { clearVoiceDraft(); setVoiceButtonState('idle'); }
      else if (d.chatRecall) { openChatMoreMessage = ''; recallChatMessage(d.chatRecall); }
      else if (d.boardOpen === 'chess' || d.boardOpen === 'xiangqi') openBoardGame(d.boardOpen).catch(error => { console.warn('[PeakZone game entry]', error); show('boardrooms'); });
      else if (d.boardOpen === 'public') {
        pushLoungeNavigationSnapshot();
        const publicView = $('pzlPublicBoards');
        const publicMount = $('pzlPublicBoardsMount');
        if (!publicView || !publicMount || typeof window.PZBoardRooms?.mount !== 'function') {
          toast('Phòng cờ chưa tải đủ thành phần. Hãy tải lại trang rồi thử lại.', 'error');
          console.warn('[PeakZone board rooms] public room module is not ready');
          return;
        }
        $('pzlBoardHub').hidden = true;
        publicView.hidden = false;
        try { window.PZBoardRooms.mount(publicMount); }
        catch (e) {
          console.warn('[PeakZone board rooms]', e);
          publicView.hidden = true;
          $('pzlBoardHub').hidden = false;
          toast('Không mở được Phòng cờ. Vui lòng thử lại.', 'error');
        }
      }
      else if (d.boardBack || d.boardMenu) goBackLounge('boardrooms');
      else if (d.memberView) { memberView = d.memberView; renderPanel(); }
      else if (d.memberEdit) {
        if (me.socialOnly || me.dailyResetRequired) startAttendanceToday();
        else editMyTimeSlots();
      }
      else if (d.ownerView) { ownerView = d.ownerView; renderOwner(); }
      else if (d.do === 'home') {
        if (typeof window.PZReturnToMainInterface === 'function') window.PZReturnToMainInterface();
        else goBackLounge('list');
        syncChatFabVisibility();
      }
      else if (d.do === 'hide') {
        goBackLounge('list');
      }
      else if (d.do === 'leave') leave();
      else if (d.do === 'start') setReady(!me.ready);
      else if (d.callLobby !== undefined) goBackLounge('list');
      else if (d.call === 'end') hangUp();
      else if (d.call === 'invite-member') openGroupCallInvitePicker();
      else if (d.call === 'mic') callUp(false);
      else if (d.call === 'video') callUp(true);
      else if (d.call === 'mic-toggle') toggleMic();
      else if (d.call === 'camera-toggle') toggleCamera();
      else if (d.call === 'screen') { if ($('pzlCallMoreMenu')) $('pzlCallMoreMenu').hidden = true; toggleScreenShare(); }
      else if (d.call === 'speaker-toggle') toggleCallSpeaker();
      else if (d.call === 'more-toggle') toggleCallMoreMenu();
      else if (d.call === 'fullscreen') toggleCallFullscreen();
      else gameClick(b);
    });
    el.addEventListener('keydown', ev => {
      if (ev.key === 'Escape') {
        const composerMenu = $('pzlChatMoreMenu');
        if (composerMenu && !composerMenu.hidden) {
          composerMenu.hidden = true;
          $('pzlMoreToggle')?.setAttribute('aria-expanded', 'false');
          ev.preventDefault();
          ev.stopPropagation();
          return;
        }
        if (openChatMoreMessage) {
          openChatMoreMessage = '';
          el.querySelectorAll('.pzl-message-more').forEach(menu => { menu.hidden = true; });
        }
      }
    });
    document.addEventListener('pointerdown', ev => {
      const composerMenu = $('pzlChatMoreMenu');
      if (composerMenu && !composerMenu.hidden && !ev.target.closest('#pzlChatMoreMenu, [data-chat-more-toggle]')) {
        composerMenu.hidden = true;
        $('pzlMoreToggle')?.setAttribute('aria-expanded', 'false');
      }
      if (!openChatMoreMessage || el.contains(ev.target)) return;
      openChatMoreMessage = '';
      el.querySelectorAll('.pzl-message-more').forEach(menu => { menu.hidden = true; });
    }, true);
    $('pzlChatSearch').addEventListener('input', ev => { chatSearch=ev.target.value||''; renderConversations(); });
    $('pzlMessageSearch').addEventListener('input', ev => { messageSearch=ev.target.value||''; renderChat(); });
    let manualChatPullBusy = false;
    // A deliberate pull-down can sync either the conversation directory or an open thread.
    // Realtime remains the normal live-update path; this is only a manual catch-up gesture.
    for (const pullTarget of [$('pzlChatConversations'), $('pzlLog')]) {
      if (!pullTarget || pullTarget.dataset.pzPullRefreshBound) continue;
      pullTarget.dataset.pzPullRefreshBound = '1';
      let pullStartY = 0, pullArmed = false;
      pullTarget.addEventListener('touchstart', event => {
        if (pullTarget.scrollTop <= 1 && event.touches?.length === 1) {
          pullStartY = event.touches[0].clientY;
          pullArmed = true;
        } else pullArmed = false;
      }, { passive: true });
      pullTarget.addEventListener('touchend', async event => {
        if (!pullArmed || manualChatPullBusy || pullTarget.scrollTop > 1) { pullArmed = false; return; }
        const endY = event.changedTouches?.[0]?.clientY || 0;
        const distance = endY - pullStartY;
        pullArmed = false;
        if (distance < 72 || !me || !sbClient) return;
        manualChatPullBusy = true;
        pullTarget.dataset.pzPullRefreshing = '1';
        try { await pull(); }
        finally { delete pullTarget.dataset.pzPullRefreshing; manualChatPullBusy = false; }
      }, { passive: true });
    }
    $('pzlForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const input = $('pzlText'), text = input.value.trim(); if (!text || !me || chatSending) return;
      const peer = activeChatPeer, raw = input.value, sessionId = me.id;
      try {
        if (await sendChatPayload({ kind: 'text', text }, peer) && me?.id === sessionId) {
          if (peer === activeChatPeer && input.value === raw) input.value = '';
          if (textDrafts.get(peer) === raw) textDrafts.delete(peer);
        }
      }
      catch (e) { toast('Chưa gửi được tin nhắn.', 'error'); fail(e); }
    });
    $('pzlImageFile').addEventListener('change', async ev => {
      const file = ev.target.files?.[0]; if (file) await sendChatImage(file);
    });
    $('pzlVideoFile').addEventListener('change', async ev => {
      const file = ev.target.files?.[0]; if (!file) return;
      try { await sendChatVideo(file); } catch (error) { toast(error?.message || 'Không gửi được video.', 'error'); ev.target.value = ''; }
    });
    $('pzlVoice').addEventListener('click', () => {
      if (voiceRecordingActive()) finishVoiceRecording();
      else if (!voiceDraftBlob) startVoiceMessage();
    });
    window.addEventListener('resize', () => { syncChatMobileShell(); positionChatHeadsTray(); }, { passive: true });
    show('list'); renderCall(); renderChat();
  }

  /* ---------- Chủ sân: tổng hợp sảnh chờ của TẤT CẢ phòng ---------- */
  function ownerHubStyles() {
    if ($('pzlOwnerHubStyles')) return;
    const style = document.createElement('style');
    style.id = 'pzlOwnerHubStyles';
    style.textContent = `
      #pzlOwnerLobbyHub{position:fixed;inset:0;z-index:10040;background:rgba(2,8,23,.78);backdrop-filter:blur(5px);display:flex;align-items:center;justify-content:center;padding:clamp(8px,2vw,22px)}
      #pzlOwnerLobbyHub .pzol-shell{width:min(1120px,100%);max-height:94dvh;overflow:auto;background:#0f1f33;border:1px solid #31506b;border-radius:20px;box-shadow:0 25px 80px #0009;color:#f8fafc}
      #pzlOwnerLobbyHub .pzol-head{position:sticky;top:0;z-index:2;background:linear-gradient(110deg,#123b46,#173d55);border-bottom:1px solid #31506b;padding:16px;display:flex;align-items:center;justify-content:space-between;gap:12px}
      #pzlOwnerLobbyHub .pzol-title{font-size:20px;font-weight:900;color:#fff;letter-spacing:.01em}
      #pzlOwnerLobbyHub .pzol-sub{font-size:12px;color:#d9e8f2;margin-top:3px}
      #pzlOwnerLobbyHub .pzol-close{background:#fff;color:#12263b;border:0;border-radius:10px;padding:8px 12px;font-weight:900}
      #pzlOwnerLobbyHub .pzol-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:9px;padding:14px 16px}
      #pzlOwnerLobbyHub .pzol-kpi{background:#172c43;border:1px solid #36516b;border-radius:13px;padding:11px;min-width:0}
      #pzlOwnerLobbyHub .pzol-kpi b{display:block;color:#fff;font-size:21px;font-weight:900}
      #pzlOwnerLobbyHub .pzol-kpi span{display:block;color:#d5e3ef;font-size:11px;font-weight:700;margin-top:2px}
      #pzlOwnerLobbyHub .pzol-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:0 16px 16px}
      #pzlOwnerLobbyHub .pzol-room{background:#152941;border:1px solid #36516b;border-radius:16px;padding:14px;min-width:0}
      #pzlOwnerLobbyHub .pzol-room-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
      #pzlOwnerLobbyHub .pzol-room h3{color:#fff;font-weight:900;font-size:16px;line-height:1.3;overflow-wrap:anywhere}
      #pzlOwnerLobbyHub .pzol-code{display:inline-block;color:#99f6e4;background:#0f766e33;border:1px solid #2dd4bf77;border-radius:7px;padding:3px 7px;font:800 11px ui-monospace,monospace;margin-top:5px}
      #pzlOwnerLobbyHub .pzol-state{white-space:nowrap;border-radius:999px;padding:4px 8px;font-size:10px;font-weight:900;background:#14532d;color:#dcfce7}
      #pzlOwnerLobbyHub .pzol-state.locked{background:#7f1d1d;color:#fee2e2}
      #pzlOwnerLobbyHub .pzol-metrics{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:12px 0}
      #pzlOwnerLobbyHub .pzol-metric{background:#0d1c2e;border-radius:10px;padding:8px}
      #pzlOwnerLobbyHub .pzol-metric b{display:block;color:#fff;font-size:18px;font-weight:900}
      #pzlOwnerLobbyHub .pzol-metric span{color:#bfd0df;font-size:10px;font-weight:700}
      #pzlOwnerLobbyHub .pzol-queue{border-top:1px solid #36516b;padding-top:9px;margin-top:8px}
      #pzlOwnerLobbyHub .pzol-queue-title{color:#bfdbfe;font-size:12px;font-weight:900;margin-bottom:6px}
      #pzlOwnerLobbyHub .pzol-person{display:flex;align-items:center;gap:7px;padding:5px 0;color:#f1f5f9;font-size:12px;border-bottom:1px solid #ffffff10}
      #pzlOwnerLobbyHub .pzol-person:last-child{border-bottom:0}
      #pzlOwnerLobbyHub .pzol-num{width:22px;height:22px;flex:0 0 22px;display:grid;place-items:center;border-radius:50%;background:#134e4a;color:#99f6e4;font-weight:900}
      #pzlOwnerLobbyHub .pzol-empty{color:#b9c9d8;font-size:12px;padding:7px 0}
      #pzlOwnerLobbyHub .pzol-foot{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:10px}
      #pzlOwnerLobbyHub .pzol-actions{display:flex;gap:7px;flex-wrap:wrap}
      #pzlOwnerLobbyHub .pzol-open{background:#0f766e;color:#fff;border:1px solid #5eead4;border-radius:10px;padding:10px 13px;font-weight:900;font-size:12px}
      #pzlOwnerLobbyHub .pzol-social{background:#315f83;color:#fff;border:1px solid #8db4d4;border-radius:10px;padding:10px 13px;font-weight:900;font-size:12px}
      #pzlOwnerLobbyHub .pzol-open:hover{background:#0d9488}
      #pzlOwnerLobbyHub .pzol-social:hover{background:#3d729a}
      #pzlOwnerLobbyHub .pzol-refresh{background:#e0f2fe;color:#0c344d;border:1px solid #7dd3fc;border-radius:9px;padding:8px 11px;font-weight:900}
      #pzlOwnerLobbyHub .pzol-note{color:#cad8e5;font-size:11px;padding:0 16px 14px}
      @media(max-width:680px){#pzlOwnerLobbyHub{padding:0;align-items:stretch}#pzlOwnerLobbyHub .pzol-shell{max-height:100dvh;border-radius:0;border:0}#pzlOwnerLobbyHub .pzol-summary{grid-template-columns:repeat(2,minmax(0,1fr));padding:10px}#pzlOwnerLobbyHub .pzol-grid{grid-template-columns:1fr;padding:0 10px 12px}#pzlOwnerLobbyHub .pzol-head{padding:13px 12px}#pzlOwnerLobbyHub .pzol-title{font-size:18px}}
    `;
    document.head.appendChild(style);
  }
  function closeOwnerLobbyDashboard() {
    ownerHubOpen = false;
    $('pzlOwnerLobbyHub')?.remove();
  }
  function openOwnerRoom(roomId) {
    const room = getRoom(roomId);
    if (!room) return toast('Không tìm thấy phòng xé vé này.', 'error');
    closeOwnerLobbyDashboard();
    selectedRoomId = room.id;
    switchTab('roomDetail');
    setTimeout(() => {
      const box = $('pzlOwner') || $('rdPlayersList');
      box?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 180);
  }
  function renderOwnerLobbyDashboard() {
    if (!ownerHubOpen || session?.role !== 'admin') return closeOwnerLobbyDashboard();
    ownerHubStyles();
    let modal = $('pzlOwnerLobbyHub');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'pzlOwnerLobbyHub';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      document.body.appendChild(modal);
    }
    const rooms = Array.isArray(state.rooms) ? state.rooms : [];
    const summaries = rooms.map(r => {
      const code = String(r.code || '').toUpperCase();
      const list = cache[code] || [];
      const guests = list.filter(e => !isOwnerEntry(e));
      const checkedIn = guests.filter(e => !e.is_social_only);
      const socialGuests = guests.filter(e => e.is_social_only);
      const online = guests.filter(e => e.online === true || e.online === 1 || e.online === 'true' || e.online === 't');
      const waiting = checkedIn.filter(e => truthy(e.ready));
      const queue = typeof window.PZLobbyDisplayWaitingPlayers === 'function'
        ? window.PZLobbyDisplayWaitingPlayers(code) : [];
      const matches = (state.matches || []).filter(m => String(m.roomId || '') === String(r.id));
      const loaded = ownerCacheLoaded.has(code);
      return { r, code, list: checkedIn, socialGuests, loungeCount: guests.length, online, waiting, queue, matches, loaded };
    });
    const totalMembers = summaries.reduce((n, x) => n + x.list.length, 0);
    const totalOnline = summaries.reduce((n, x) => n + x.online.length, 0);
    const totalWaiting = summaries.reduce((n, x) => n + x.queue.length, 0);
    const totalMatches = summaries.reduce((n, x) => n + x.matches.length, 0);
    const cards = summaries.map(x => {
      const r = x.r;
      const queueRows = x.queue.slice(0, 7).map((p, i) => `<div class="pzol-person"><span class="pzol-num">${i+1}</span><span>${window.PZDuprPlayerNameHtml ? window.PZDuprPlayerNameHtml(p, 'both') : h(p.name || 'Khách')}</span><b style="margin-left:auto;color:${p.lobbyOnline === false ? '#fbbf24' : '#86efac'};font-size:10px">${p.lobbyOnline === false ? 'OFFLINE · GIỮ CHỜ' : 'ĐANG CHỜ'}</b></div>`).join('');
      const loadedNote = x.loaded ? '' : '<p class="pzol-empty">Đang đồng bộ dữ liệu sảnh từ máy chủ…</p>';
      const emptyNote = x.loaded && !x.queue.length ? '<p class="pzol-empty">Chưa có khách trong hàng chờ ghép trận.</p>' : '';
      const venue = Array.isArray(r.courts) && r.courts.length ? r.courts.join(', ') : (r.courtName || 'Chưa gán sân');
      return `<article class="pzol-room"><div class="pzol-room-top"><div><h3>${h(r.name || 'Phòng xé vé')}</h3><span class="pzol-code">${h(x.code || 'CHƯA CÓ MÃ')}</span></div><span class="pzol-state ${r.locked ? 'locked' : ''}">${r.locked ? 'ĐANG KHÓA' : 'ĐANG MỞ'}</span></div><p style="color:#c2d1df;font-size:11px;margin-top:8px">🎾 ${h(venue)} · ${x.list.length}/${h(r.maxSlots ?? '—')} đã điểm danh${x.socialGuests.length ? ` · ${x.socialGuests.length} Trà đá không cần điểm danh` : ''}</p><div class="pzol-metrics"><div class="pzol-metric"><b>${x.online.length}</b><span>Online sảnh</span></div><div class="pzol-metric"><b>${x.queue.length}</b><span>Chờ ghép trận</span></div><div class="pzol-metric"><b>${x.matches.length}</b><span>Trận đang đấu</span></div></div><div class="pzol-queue"><div class="pzol-queue-title">⏳ HÀNG CHỜ GHÉP TRẬN</div>${queueRows || emptyNote || loadedNote}</div><div class="pzol-foot"><span style="color:#b8c9d8;font-size:10px">${x.loaded ? 'Đã đồng bộ trực tiếp' : 'Chưa tải dữ liệu'}</span><div class="pzol-actions"><button type="button" class="pzol-open" data-owner-hub-room="${h(r.id)}">MỞ SẢNH CHỜ</button><button type="button" class="pzol-social" data-owner-hub-social="${h(r.id)}">VÀO TRÀ ĐÁ VÂN TRÌ</button></div></div></article>`;
    }).join('');
    modal.innerHTML = `<div class="pzol-shell"><header class="pzol-head"><div><div class="pzol-title">⏳ SẢNH CHỜ – TẤT CẢ PHÒNG</div><div class="pzol-sub">Theo dõi hàng chờ và hoạt động từng phòng trên cùng một màn hình.</div></div><div style="display:flex;gap:7px;align-items:center"><button type="button" class="pzol-refresh" data-owner-hub-refresh>↻ Làm mới</button><button type="button" class="pzol-close" data-owner-hub-close>Đóng ✕</button></div></header><section class="pzol-summary"><div class="pzol-kpi"><b>${rooms.length}</b><span>Phòng xé vé</span></div><div class="pzol-kpi"><b>${totalMembers}</b><span>Đã điểm danh</span></div><div class="pzol-kpi"><b>${totalOnline}</b><span>Đang trực tuyến</span></div><div class="pzol-kpi"><b>${totalWaiting}</b><span>Đang chờ ghép trận</span></div></section><section class="pzol-grid">${cards || '<div class="pzol-empty">Chưa có phòng xé vé. Hãy tạo phòng trước khi sử dụng sảnh chờ.</div>'}</section><p class="pzol-note">Dữ liệu từng phòng được lấy từ cùng danh sách sảnh Supabase hiện tại. Chọn “Mở sảnh phòng này” để đi vào màn hình hàng chờ và điều phối chi tiết của phòng.</p></div>`;
    modal.onclick = async ev => {
      const button = ev.target.closest('button');
      if (!button) { if (ev.target === modal) closeOwnerLobbyDashboard(); return; }
      if (button.hasAttribute('data-owner-hub-close')) return closeOwnerLobbyDashboard();
      if (button.hasAttribute('data-owner-hub-social')) {
        const roomId = button.getAttribute('data-owner-hub-social');
        button.disabled = true; button.textContent = 'ĐANG VÀO…';
        const joined = await enterOwnerSocialRoom(roomId);
        if (!joined && ownerHubOpen) renderOwnerLobbyDashboard();
        return joined;
      }
      if (button.hasAttribute('data-owner-hub-room')) return openOwnerRoom(button.getAttribute('data-owner-hub-room'));
      if (button.hasAttribute('data-owner-hub-refresh')) {
        button.disabled = true; button.textContent = 'Đang tải…';
        try { await refreshOwnerLobbyDashboard(); } catch (e) { fail(e); }
        if (ownerHubOpen) renderOwnerLobbyDashboard();
      }
    };
  }
  async function enterOwnerSocialRoom(roomId) {
    if (session?.role !== 'admin') return false;
    const room = getRoom(roomId);
    if (!room) { toast('Không tìm thấy phòng để vào giao lưu.', 'error'); return false; }
    if (!sbClient) { toast('Chưa kết nối Supabase.', 'error'); return false; }
    try {
      const owner = window.PZOwner;
      if (!owner) throw new Error('Không tải được xác thực chủ sân.');
      let ownerToken = owner.token();
      if (!ownerToken) ownerToken = await owner.login();
      if (!ownerToken || ownerToken === 'absent') throw new Error('Chưa xác thực được phiên chủ sân.');
      const roomCode = String(room.code || '').toUpperCase();
      const result = await rpc('pz_lobby_owner_join', { p_owner: ownerToken, p_room: roomCode, p_name: 'Chủ sân' });
      if (result?.status !== 'ok' || !result.token || !result.session_id || !result.id) {
        throw new Error(result?.status === 'no_room' ? 'Phòng không còn tồn tại.' : 'Không thể vào sảnh giao lưu: ' + String(result?.status || 'lỗi máy chủ'));
      }
      try {
        build();
        const loungeRoot = $('pzl');
        if (loungeRoot && !document.body.classList.contains('pz-lounge-active')) {
          loungeRoot.hidden = true;
          captureLoungeOriginIfNeeded();
        }
      } catch (buildError) {
        throw new Error('Không chuẩn bị được màn hình Sảnh Trà Đá: ' + String(buildError?.message || buildError));
      }
      ownerHubOpen = false;
      $('pzlOwnerLobbyHub')?.remove();
      me = {
        court: courtKey(), room: roomCode, phone: 'OWNER', sessionId: result.session_id,
        token: result.token, id: result.id, ready: false, timeSlots: [], social: true,
        isOwnerLounge: true, displayName: 'Chủ sân'
      };
      keep();
      try { await window.PZRefreshSocialMode?.(); } catch (_) {}
      await enter();
      return true;
    } catch (e) {
      toast('Không vào được Trà đá Vân Trì: ' + String(e?.message || e), 'error');
      return false;
    }
  }

  async function refreshOwnerLobbyDashboard() {
    if (session?.role !== 'admin') return false;
    const ownerToken = window.PZOwner?.token();
    if (!ownerToken) throw new Error('Chưa có phiên xác thực chủ sân để đọc danh sách sảnh.');
    const court = courtKey();
    const rooms = (state.rooms || []).slice();
    await Promise.all(rooms.map(r => fetchList(court, String(r.code), { kind: 'owner', token: ownerToken })));
    if (ownerHubOpen) renderOwnerLobbyDashboard();
    return true;
  }
  function openOwnerLobbyDashboard() {
    if (session?.role !== 'admin') return false;
    if (!Array.isArray(state.rooms) || !state.rooms.length) {
      toast('Chưa có phòng xé vé để mở sảnh chờ.', 'info');
      switchTab('rooms');
      return false;
    }
    ownerHubOpen = true;
    renderOwnerLobbyDashboard();
    // Chỉ tải snapshot của các phòng; không kích hoạt ghép trận từ nút xem sảnh.
    refreshOwnerLobbyDashboard().catch(e => { fail(e); if (ownerHubOpen) renderOwnerLobbyDashboard(); });
    return true;
  }

  /* ---------- Nút mở sảnh chờ: luôn hiện khi đã đăng nhập ---------- */
  const fab = document.createElement('button');
  fab.id = 'pzlFab'; fab.type = 'button'; fab.textContent = '⏳ Sảnh chờ'; fab.hidden = true;
  fab.style.cssText = 'position:fixed;right:12px;bottom:calc(84px + env(safe-area-inset-bottom,0px));z-index:9999;background:#65a30d;color:#fff;font-weight:700;font-size:12px;line-height:1.2;padding:8px 12px;border-radius:999px;box-shadow:0 4px 14px #0008;white-space:nowrap;min-height:34px';
  async function openLobby() {
    if (session?.role === 'admin') {
      const existingRoot = $('pzl');
      if (me?.isOwnerLounge && existingRoot) {
        if (existingRoot.hidden && !document.body.classList.contains('pz-lounge-active')) {
          captureLoungeOriginIfNeeded();
        }
        activateLoungeSurface();
        existingRoot.hidden = false;
        existingRoot.removeAttribute('aria-hidden');
        syncChatFabVisibility();
        return true;
      }
      const opened = openOwnerLobbyDashboard(); syncChatFabVisibility(); return opened;
    }
    if (session?.role !== 'guest') return false;
    try { build(); }
    catch (buildError) { fail(buildError); return false; }
    const root = $('pzl');
    if (!root) return false;
    const loungeAlreadyActive = !root.hidden && document.body.classList.contains('pz-lounge-active');
    if (!loungeAlreadyActive) {
      // Capture the current screen before join() can call enter() and show the lounge.
      root.hidden = true;
      captureLoungeOriginIfNeeded();
    }
    if (!me) { blockedSession = ''; await join(); }
    if (me && $('pzl')) {
      activateLoungeSurface();
      $('pzl').hidden = false;
      $('pzl').removeAttribute('aria-hidden');
      syncChatFabVisibility();
      return true;
    }
    // If the attendance prompt was cancelled, no lounge view was opened.
    if ($('pzl')?.hidden && !me) {
      loungeNavigation.origin = null;
      loungeNavigation.stack.length = 0;
    }
    toast(problem || 'Chưa vào được sảnh chờ. Hãy kiểm tra lại phiên đăng nhập và mã phòng.', 'error');
    return false;
  }
  window.PZLobbyOpen = openLobby;
  // Read-only identity bridge for the personal-profile screen. The lobby's
  // current member is held in this closure; relying only on window.__vtMe can
  // fail when the lobby was already connected but its panel was not re-rendered.
  window.PZGetCurrentLobbyMember = function () {
    if (!me?.id) return null;
    const {token, sessionId, ownerToken, ...display} = me;
    return display;
  };
  window.PZGetCurrentLobbyMembers = function () {
    const rows = me && me.room ? (cache[me.room] || []) : [];
    return rows.map(row => Object.assign({}, row));
  };
  const pzCallUrlState = (() => { try { const u=new URL(location.href); return { invite:u.searchParams.get('pz_call')||'', decline:u.searchParams.get('pz_call_decline')||'', caller:u.searchParams.get('pz_caller_member')||'' }; } catch (_) { return {invite:'',decline:'',caller:''}; } })();
  const pzCallDeepLink = pzCallUrlState.invite;
  const pzCallDeclineLink = pzCallUrlState.decline;
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pzCallDeclineLink) && /^[0-9a-f-]{36}$/i.test(pzCallUrlState.caller)) {
    let decliningCallLink = false;
    const resumeCallDecline = () => {
      if (session?.role !== 'guest' || decliningCallLink) return;
      const key = 'pz_call_decline_handled_' + pzCallDeclineLink;
      try { if (sessionStorage.getItem(key) === '1') return; } catch (_) {}
      decliningCallLink = true;
      openLobby().then(opened => {
        if (!opened) return;
        return signal({ type:'call-reject', to:pzCallUrlState.caller, callId:pzCallDeclineLink });
      }).then(() => {
        try { sessionStorage.setItem(key,'1'); } catch (_) {}
        try { const clean=new URL(location.href); ['pz_call_decline','pz_caller_member','pz_call','pz_room'].forEach(k=>clean.searchParams.delete(k)); history.replaceState({},'',clean.pathname+clean.search+clean.hash); } catch (_) {}
      }).catch(error=>console.warn('[PEAKZONE call decline deep link]',error)).finally(()=>{decliningCallLink=false;});
    };
    if (typeof pzAfter === 'function') pzAfter('renderAll', resumeCallDecline);
    else document.addEventListener('DOMContentLoaded', resumeCallDecline, {once:true});
  }
  if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(pzCallDeepLink)) {
    let openingCallDeepLink = false;
    const resumeCallInvite = async () => {
      if (session?.role !== 'guest' || openingCallDeepLink) return;
      const key = 'pz_call_link_handled_' + pzCallDeepLink;
      try { if (sessionStorage.getItem(key) === '1') return; } catch (_) {}
      openingCallDeepLink = true;
      try {
        const opened = await openLobby();
        if (!opened || !me?.token) return;
        const response = await fetch(`${SUPABASE_URL}/functions/v1/pz-send-push`, {
          method:'POST', headers:{'Content-Type':'application/json', apikey:SUPABASE_KEY, Authorization:`Bearer ${SUPABASE_KEY}`},
          body:JSON.stringify({action:'call_lookup',court_code:me.court,p_token:me.token,call_id:pzCallDeepLink}), cache:'no-store'
        });
        const result = await response.json().catch(()=>({}));
        if (!response.ok || !result.ok || !result.call) throw new Error(result.error || 'Cuộc gọi đã kết thúc hoặc hết thời gian chờ.');
        const call = result.call;
        if (Date.parse(call.expires_at) <= Date.now()) throw new Error('Cuộc gọi đã hết thời gian chờ.');
        incomingCallForAccept = { id:String(call.caller_member_id), callId:pzCallDeepLink };
        const accepted = await promptIncomingCall(call.caller_name, call.video === true, false, call.caller_member_id);
        if (accepted) {
          directCallPeerName = String(call.caller_name || 'Thành viên');
          show('call');
          await callUp(call.video === true, '', String(call.caller_member_id), 'direct');
        } else {
          incomingCallForAccept = null;
          await signal({type:'call-reject',to:String(call.caller_member_id),callId:pzCallDeepLink});
        }
        try { sessionStorage.setItem(key, '1'); } catch (_) {}
      } catch (error) {
        console.warn('[PEAKZONE call deep link]', error);
        toast(error?.message || 'Không thể mở lời mời cuộc gọi.', 'info');
      } finally {
        try { const clean = new URL(location.href); clean.searchParams.delete('pz_call'); clean.searchParams.delete('pz_room'); history.replaceState({}, '', clean.pathname + clean.search + clean.hash); } catch (_) {}
        openingCallDeepLink = false;
      }
    };
    if (typeof pzAfter === 'function') pzAfter('renderAll', resumeCallInvite);
    else document.addEventListener('DOMContentLoaded', resumeCallInvite, { once:true });
  }
  window.PZLobbyExit = async function () {
    if (session?.role === 'admin' && me?.isOwnerLounge) return leave();
    if (session?.role !== 'guest') return false;
    if (me) return leave();
    const player = (state.players || []).find(p => !p.left && dg(p.phone) === dg(session.phone) && (!session.roomId || p.roomId === session.roomId));
    if (player && typeof window.vtLeave === 'function') return window.vtLeave(player);
    if (!confirm('Bạn muốn thoát phòng và kết thúc phiên hiện tại?')) return false;
    const savedMember = saved();
    if (me) drop(true);
    else if (savedMember?.token) requestLobbyLeave(savedMember.token);
    const released = await window.PZLobbyWaitForLeave();
    if (released?.status === 'error') toast('Máy chủ chưa xác nhận rời sảnh. Bạn vẫn có thể đăng nhập lại để khôi phục lượt cũ.', 'warning');
    try { if (typeof clearPersistentGuestSession === 'function') clearPersistentGuestSession(); } catch (_) {}
    logout(true);
    return true;
  };
  fab.onclick = openLobby;
  document.body.appendChild(fab);

  /* ---------- PEAKZONE PWA install ---------- */
  let deferredPzInstallPrompt = null;
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredPzInstallPrompt = event;
  });
  window.addEventListener('appinstalled', () => {
    deferredPzInstallPrompt = null;
    toast('Sân Pickleball Vân Trì đã được thêm vào màn hình chính.', 'success');
  });
  function installPeakZonePwa() {
    const standalone = window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
    if (standalone) {
      toast('Sân Pickleball Vân Trì đang chạy như ứng dụng trên điện thoại này.', 'info');
      return;
    }
    const promptEvent = deferredPzInstallPrompt;
    if (promptEvent) {
      deferredPzInstallPrompt = null;
      // prompt() is called synchronously from the user's button tap.
      promptEvent.prompt();
      promptEvent.userChoice.then(choice => {
        if (choice?.outcome === 'accepted') toast('Đã thêm Sân Pickleball Vân Trì vào màn hình chính.', 'success');
      }).catch(error => console.warn('[PEAKZONE install prompt]', error));
      return;
    }
    const ua = navigator.userAgent || '';
    if (/iPhone|iPad|iPod/i.test(ua)) {
      toast('Trên iPhone/iPad: mở Sân Pickleball Vân Trì bằng Safari → Chia sẻ → Thêm vào Màn hình chính → bật “Mở dưới dạng ứng dụng” → Thêm.', 'info');
    } else {
      toast('Mở menu ⋮ của Chrome → “Cài đặt ứng dụng” hoặc “Thêm vào màn hình chính” để cài Sân Pickleball Vân Trì.', 'info');
    }
  }

  /* ---------- Bong bóng chat nổi: chạm để mở thẳng Trà đá Vân Trì ---------- */
  let chatFloatingOpen = false;
  let chatFloatingPrevVisible = false;
  let chatFloatingPrevTab = 'list';

  function openFloatingChatWindow(wasVisible, previousTab, mode = 'list', peerId = 'group') {
    const root = $('pzl');
    if (!root) return false;
    if (!chatFloatingOpen) {
      chatFloatingPrevVisible = !!wasVisible;
      chatFloatingPrevTab = previousTab || 'list';
    }
    chatFloatingOpen = true;
    root.hidden = false;
    root.classList.add('pzl-chat-floating-shell');
    root.classList.remove('pzl-chat-floating-list');
    tab = 'chat';
    ['list', 'game', 'call', 'boardrooms'].forEach(p => { const pane = $('pzlPane-' + p); if (pane) pane.hidden = true; });
    if ($('pzlPane-chat')) $('pzlPane-chat').hidden = false;
    syncChatMobileShell();
    if (mode === 'thread' && peerId && (peerId === 'group' || member(peerId))) {
      openChatThread(peerId);
    } else {
      switchThread('group');
      replyDraft = null;
      $('pzlMessenger')?.classList.remove('thread-open');
      root.classList.add('pzl-chat-floating-list');
      renderConversations();
      renderChat();
    }
    renderChatHeads();
    syncChatFabVisibility();
    markCurrentThreadRead();
    return true;
  }

  function showFloatingConversationList() {
    const root = $('pzl');
    if (!root || !chatFloatingOpen) return false;
    switchThread('group');
    replyDraft = null;
    root.classList.add('pzl-chat-floating-list');
    $('pzlMessenger')?.classList.remove('thread-open');
    renderConversations();
    renderChat();
    renderChatHeads();
    syncChatFabVisibility();
    return true;
  }

  async function openFloatingPeerChat(peerId) {
    if (!peerId || peerId === 'group') return showFloatingConversationList();
    if (!member(peerId)) return toast('Thành viên này không còn trong sảnh.', 'warning');
    if (chatFloatingOpen) return openFloatingChatWindow(true, chatFloatingPrevTab, 'thread', peerId);
    const rootBefore = $('pzl');
    const wasVisible = !!(rootBefore && !rootBefore.hidden && !rootBefore.classList.contains('pzl-chat-floating-shell'));
    const previousTab = tab;
    const opened = await openLobby();
    if (!opened || !$('pzl')) return false;
    return openFloatingChatWindow(wasVisible, previousTab, 'thread', peerId);
  }

  // Profile actions must never fall back to the public room.
  window.PZOpenPrivateChat = async function (memberId, message = '') {
    const from = me?.id;
    const peer = canonicalPeerId(memberId);
    if (!from || !peer || peer === 'group' || isMyMemberId(peer) || !member(peer)) return false;
    if (!await openFloatingPeerChat(peer)) return false;
    if (me?.id !== from || activeChatPeer !== peer || !member(peer)) return false;
    const text = String(message).trim();
    if (!text) return true;
    if (text.length > 500) return false;
    return sendChatPayload({ kind:'text', text }, peer, null);
  };

  function closeFloatingChatWindow() {
    const root = $('pzl');
    if (!root || !chatFloatingOpen) return false;
    chatFloatingOpen = false;
    const focused = document.activeElement;
    if (root.querySelector('#pzlPane-chat')?.contains(focused)) focused.blur();
    root.classList.remove('pzl-chat-floating-shell', 'pzl-chat-floating-list', 'chat-mobile-mode');
    if (chatFloatingPrevVisible) {
      root.hidden = false;
      show(chatFloatingPrevTab || 'list', { noHistory: true });
    } else {
      root.hidden = true;
      tab = chatFloatingPrevTab || 'list';
      // Restore the underlying screen captured by openLobby(), including its nav.
      const origin = loungeNavigation.origin;
      loungeNavigation.origin = null;
      loungeNavigation.stack.length = 0;
      if (origin) restoreLoungeNavigationSnapshot(origin);
      else deactivateLoungeSurface();
    }
    chatFloatingPrevVisible = false;
    syncChatFabVisibility();
    return true;
  }

  const chatFab = document.createElement('button');
  chatFabElement = chatFab;
  chatFab.id = 'pzlChatFab';
  chatFab.type = 'button';
  chatFab.hidden = true;
  chatFab.setAttribute('aria-label', 'Mở danh sách cuộc trò chuyện Trà đá Vân Trì');
  chatFab.title = 'Trà đá Vân Trì · Danh sách trò chuyện';
  chatFab.innerHTML = `<span class="pzl-chat-fab-emoji" aria-hidden="true">🍵</span>`;
  chatFab.style.cssText = 'position:fixed;right:max(12px,env(safe-area-inset-right,0px));bottom:calc(14px + env(safe-area-inset-bottom,0px));z-index:10005;width:48px;height:48px;min-width:48px;min-height:48px;padding:0;border:1px solid #ffffff88;border-radius:50%;display:grid;place-items:center;background:linear-gradient(145deg,#1597e5b8,#1766c2b8);color:#fff;opacity:.42;backdrop-filter:blur(3px);-webkit-backdrop-filter:blur(3px);box-shadow:0 3px 10px #0b477433;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none;-webkit-tap-highlight-color:transparent;transition:opacity .18s ease,box-shadow .18s ease,transform .18s ease';
  const chatFabStyle = document.createElement('style');
  chatFabStyle.id = 'pzlChatFabStyle';
  chatFabStyle.textContent = `
    #pzlChatFab[hidden]{display:none!important}
    #pzlChatFab{opacity:.4!important}
    #pzlChatFab:hover,#pzlChatFab:focus-visible,#pzlChatFab:active{opacity:.9!important;box-shadow:0 5px 16px #0b477455!important}
    #pzlChatFab .pzl-chat-fab-emoji{font-size:25px;line-height:1;opacity:.88;filter:drop-shadow(0 1px 1px #06385a44)}
    #pzlChatFab:active{transform:scale(.96)}#pzlChatFab:focus-visible{outline:2px solid #fbbf24;outline-offset:2px}
    #pzlChatFab .pzl-chat-fab-badge[hidden]{display:none!important}
    #pzlChatFab .pzl-chat-fab-badge{position:absolute;right:-2px;top:-3px;min-width:20px;height:20px;padding:0 5px;display:grid;place-items:center;border-radius:20px;background:#ef4444;color:#fff;border:2px solid #fff;font-size:10px;font-weight:900}
    #pzlChatFabTrash{position:fixed;left:50%;bottom:calc(18px + env(safe-area-inset-bottom,0px));transform:translateX(-50%);z-index:10006;min-width:190px;padding:12px 18px;border-radius:999px;background:#be123c;color:#fff;border:2px solid #fff;box-shadow:0 8px 25px #0005;font-size:13px;font-weight:900;text-align:center;pointer-events:none}
    #pzlChatFabTrash[hidden]{display:none!important}
    #pzlChatFloatingClose{display:none;width:34px;min-width:34px;height:34px;min-height:34px;padding:0!important;margin-left:6px;border-radius:50%!important;background:#eef3f8!important;color:#40566b!important;font-size:25px!important;line-height:1!important;place-items:center;flex:0 0 34px}
    #pzlChatHeadsTray{position:fixed;z-index:10004;display:flex;align-items:center;gap:8px;pointer-events:none;max-width:calc(100vw - 16px)}
    #pzlChatHeadsTray[hidden]{display:none!important}
    #pzlChatHeadsTray .pzl-chat-peer-head{position:relative;pointer-events:auto;width:50px;height:50px;min-width:50px!important;min-height:50px!important;padding:0!important;border:2px solid #fff!important;border-radius:50%!important;display:grid;place-items:center;overflow:visible;background:linear-gradient(145deg,#e7f3ff,#d9e4ff)!important;color:#174d78!important;font-size:13px;font-weight:900;box-shadow:0 6px 18px #102a4650;cursor:pointer}
    #pzlChatHeadsTray .pzl-chat-peer-head img{width:100%;height:100%;object-fit:cover;border-radius:50%;pointer-events:none}
    #pzlChatHeadsTray .pzl-chat-peer-head i{position:absolute;right:0;bottom:0;width:12px;height:12px;border-radius:50%;background:#aab6c2;border:2px solid #fff}
    #pzlChatHeadsTray .pzl-chat-peer-head i.online{background:#16b879}
    #pzlChatHeadsTray .pzl-chat-peer-head b{position:absolute;right:-5px;top:-5px;min-width:18px;height:18px;padding:0 4px;border-radius:12px;background:#ef4444;color:#fff;border:1px solid #fff;font-size:9px;display:grid;place-items:center}
    #pzlChatHeadsTray .pzl-chat-peer-head:active{transform:scale(.95)}
    #pzl.pzl-chat-floating-shell{position:fixed!important;inset:0!important;z-index:10001!important;display:block!important;width:auto!important;max-width:none!important;margin:0!important;padding:0!important;background:transparent!important;pointer-events:none!important;overflow:visible!important}
    #pzl.pzl-chat-floating-shell>header,#pzl.pzl-chat-floating-shell>#pzlLobbyStatus,#pzl.pzl-chat-floating-shell>nav{display:none!important}
    #pzl.pzl-chat-floating-shell>main{position:fixed!important;top:auto!important;left:auto!important;right:18px!important;bottom:calc(92px + env(safe-area-inset-bottom,0px))!important;width:min(560px,calc(100vw - 24px))!important;max-width:none!important;height:min(680px,calc(100dvh - 120px))!important;min-height:360px!important;margin:0!important;padding:0!important;display:block!important;overflow:hidden!important;border:1px solid #d6e1eb!important;border-radius:18px!important;background:#eaf1f7!important;box-shadow:0 18px 55px #142b4560!important;pointer-events:auto!important}
    #pzl.pzl-chat-floating-shell>main>section:not(#pzlPane-chat){display:none!important}
    #pzl.pzl-chat-floating-shell #pzlPane-chat{display:flex!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:18px!important;overflow:hidden!important}
    #pzl.pzl-chat-floating-shell .pzl-messenger{width:100%!important;height:100%!important;min-height:0!important;border:0!important;border-radius:18px!important;overflow:hidden!important}
    /* Bong bóng nhóm mở danh sách; avatar riêng mở thẳng hội thoại tương ứng. */
    #pzl.pzl-chat-floating-shell .pzl-conversations{display:none!important}
    #pzl.pzl-chat-floating-shell .pzl-chat-main{display:flex!important;width:100%!important;min-width:0!important;flex:1 1 100%!important}
    #pzl.pzl-chat-floating-shell.pzl-chat-floating-list .pzl-conversations{display:flex!important;width:100%!important;min-width:0!important;flex:1 1 100%!important;border-right:0!important}
    #pzl.pzl-chat-floating-shell.pzl-chat-floating-list .pzl-chat-main{display:none!important}
    #pzl.pzl-chat-floating-shell.pzl-chat-floating-list .pzl-chat-exit{display:grid!important;place-items:center!important}
    #pzl.pzl-chat-floating-shell .pzl-chat-back{display:grid!important;place-items:center!important;flex:0 0 40px!important;width:40px!important;min-width:40px!important;height:40px!important;min-height:40px!important}
    #pzl.pzl-chat-floating-shell.pzl-chat-floating-list .pzl-chat-back{display:none!important}
    #pzl.pzl-chat-floating-shell #pzlChatFloatingClose{display:grid!important}
    #pzl.pzl-chat-floating-shell #pzlLog{min-height:0!important}
    @media(max-width:1024px){
      #pzlChatFab{width:44px!important;height:44px!important;min-width:44px!important;min-height:44px!important;right:max(9px,env(safe-area-inset-right,0px))!important;bottom:calc(10px + env(safe-area-inset-bottom,0px))!important;opacity:.4!important}
      #pzlChatFab:hover,#pzlChatFab:focus-visible,#pzlChatFab:active{opacity:.86!important}
      #pzlChatHeadsTray{display:none!important}
      #pzlChatFab .pzl-chat-fab-emoji{font-size:22px}
      #pzlChatFab svg{width:24px;height:24px}
      #pzl.pzl-chat-floating-shell.chat-mobile-mode{height:100dvh!important;min-height:100dvh!important;overflow:visible!important;background:transparent!important}
      #pzl.pzl-chat-floating-shell.chat-mobile-mode>main{top:auto!important;left:8px!important;right:8px!important;bottom:calc(76px + env(safe-area-inset-bottom,0px))!important;width:auto!important;height:min(78dvh,720px)!important;min-height:min(340px,calc(100dvh - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px) - 100px))!important;max-height:calc(100dvh - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px) - 100px)!important;max-width:none!important;border-radius:18px!important}
      #pzl.pzl-chat-floating-shell.chat-mobile-mode #pzlPane-chat{border-radius:18px!important}
      #pzl.pzl-chat-floating-shell.chat-mobile-mode .pzl-chat-header{padding-top:calc(8px + env(safe-area-inset-top,0px))!important}
    }
    @media(min-width:1025px){#pzl.pzl-chat-floating-shell .pzl-chat-header{padding-right:10px}}
  `;
  document.head.appendChild(chatFabStyle);
  const fabBadge = document.createElement('span'); fabBadge.className = 'pzl-chat-fab-badge'; fabBadge.hidden = true; fabBadge.textContent = '0'; chatFab.appendChild(fabBadge);
  const fabTrash = document.createElement('div'); fabTrash.id = 'pzlChatFabTrash'; fabTrash.textContent = '🗑 Thả vào đây để ẩn bong bóng'; fabTrash.hidden = true; document.body.appendChild(fabTrash);
  let chatFabDragged = false, chatFabDrag = null, chatFabDismissed = false;
  const CHAT_FAB_DISMISSED_KEY = 'pz_chat_fab_dismissed_v2';
  try { chatFabDismissed = localStorage.getItem(CHAT_FAB_DISMISSED_KEY) === '1'; } catch (_) {}
  function setChatFabDismissed(value) {
    chatFabDismissed = !!value;
    try { if (chatFabDismissed) localStorage.setItem(CHAT_FAB_DISMISSED_KEY, '1'); else localStorage.removeItem(CHAT_FAB_DISMISSED_KEY); } catch (_) {}
    syncChatFabVisibility();
  }
  function syncChatFabVisibility() {
    const canUseChat = session?.role === 'guest' || (session?.role === 'admin' && !!me?.isOwnerLounge);
    // Do not hide the launcher just because the full Chat tab is open: the
    // explicit “Hiện bong bóng chat” action lives inside that tab.
    const shouldHide = !canUseChat || chatFabDismissed;
    if (chatFab.hidden !== shouldHide) chatFab.hidden = shouldHide;
    if (chatHeadsTray) {
      const hideHeads = shouldHide || !chatFloatingOpen || chatHeadPeerIds().length === 0;
      if (chatHeadsTray.hidden !== hideHeads) chatHeadsTray.hidden = hideHeads;
    }
  }
  window.addEventListener('storage', event => {
    if (event.key !== CHAT_FAB_DISMISSED_KEY) return;
    chatFabDismissed = event.newValue === '1';
    syncChatFabVisibility();
  });
  try {
    const saved = JSON.parse(localStorage.getItem('pz_chat_fab_position_v1') || 'null');
    if (saved && Number.isFinite(saved.x) && Number.isFinite(saved.y)) {
      const edge = window.matchMedia && window.matchMedia('(max-width:700px)').matches ? 46 : 50;
      const x = Math.max(4, Math.min(window.innerWidth - edge - 4, saved.x));
      const y = Math.max(4, Math.min(window.innerHeight - edge - 4, saved.y));
      chatFab.style.left = `${x}px`; chatFab.style.top = `${y}px`; chatFab.style.right = 'auto'; chatFab.style.bottom = 'auto';
    }
  } catch (_) {}
  function updateChatFabBadge() {
    if (!me) { fabBadge.hidden = true; return; }
    const hiddenSet = hiddenChatMessages();
    const unread = chats.filter(m => isMyMemberId(m.directTo) && !isMyMemberId(m.from) && !['read','reaction','edit','pin'].includes(m.kind) && Number(m.eventId) > Number(chatReadMarkers.get(`${me.id}|${m.from}`)||0) && !isChatMessageHidden(m.messageId, hiddenSet)).length;
    const nextText = unread > 99 ? '99+' : String(unread);
    if (fabBadge.textContent !== nextText) fabBadge.textContent = nextText;
    const nextHidden = unread < 1;
    if (fabBadge.hidden !== nextHidden) fabBadge.hidden = nextHidden;
  }
  chatFab.addEventListener('pointerdown', event => {
    if (event.button !== undefined && event.button !== 0) return;
    const r = chatFab.getBoundingClientRect(); chatFabDragged = false;
    chatFabDrag = { pointerId:event.pointerId, startX:event.clientX, startY:event.clientY, left:r.left, top:r.top, moved:false };
    chatFab.setPointerCapture?.(event.pointerId);
  });
  chatFab.addEventListener('pointermove', event => {
    if (!chatFabDrag || chatFabDrag.pointerId !== event.pointerId) return;
    const dx=event.clientX-chatFabDrag.startX, dy=event.clientY-chatFabDrag.startY;
    if (!chatFabDrag.moved && Math.hypot(dx,dy)<7) return;
    chatFabDrag.moved=true; chatFabDragged=true; fabTrash.hidden=false;
    const r=chatFab.getBoundingClientRect(), w=r.width||60, h=r.height||60;
    const x=Math.max(4,Math.min(window.innerWidth-w-4,chatFabDrag.left+dx));
    const y=Math.max(4,Math.min(window.innerHeight-h-4,chatFabDrag.top+dy));
    chatFab.style.left=`${x}px`; chatFab.style.top=`${y}px`; chatFab.style.right='auto'; chatFab.style.bottom='auto';
    const tr=fabTrash.getBoundingClientRect(); const over=event.clientX>=tr.left&&event.clientX<=tr.right&&event.clientY>=tr.top&&event.clientY<=tr.bottom;
    fabTrash.style.background=over?'#991b1b':'#be123c';
    chatFab.style.transform=over?'scale(.88)':'scale(1)';
    positionChatHeadsTray();
  });
  function finishChatFabDrag(event) {
    if (!chatFabDrag || (event && chatFabDrag.pointerId !== event.pointerId)) return;
    if (chatFabDrag.moved) {
      const tr=fabTrash.getBoundingClientRect(), r=chatFab.getBoundingClientRect();
      const cx=r.left+r.width/2, cy=r.top+r.height/2;
      const over=cx>=tr.left&&cx<=tr.right&&cy>=tr.top&&cy<=tr.bottom;
      if (over) {
        setChatFabDismissed(true);
        chatFab.hidden = true; if (chatHeadsTray) chatHeadsTray.hidden = true; fabBadge.hidden = true;
        toast('Đã ẩn bong bóng chat. Mở Chat và chọn “Hiện bong bóng” để bật lại.','info');
      } else {
        try { localStorage.setItem('pz_chat_fab_position_v1', JSON.stringify({x:r.left,y:r.top})); } catch (_) {}
      }
      positionChatHeadsTray();
      if (event) { event.preventDefault(); event.stopPropagation(); }
      setTimeout(()=>{chatFabDragged=false;},120);
    }
    chatFab.style.transform=''; fabTrash.hidden=true; chatFabDrag=null;
  }
  chatFab.addEventListener('pointerup', finishChatFabDrag);
  chatFab.addEventListener('pointercancel', finishChatFabDrag);
  chatFab.addEventListener('click', async event => {
    if (chatFabDragged) { event.preventDefault(); event.stopPropagation(); return; }
    if (chatFab.dataset.busy === '1') return;
    if (chatFloatingOpen) { showFloatingConversationList(); return; }
    chatFab.dataset.busy = '1';
    chatFab.disabled = true;
    try {
      const rootBefore = $('pzl');
      const wasVisible = !!(rootBefore && !rootBefore.hidden && !rootBefore.classList.contains('pzl-chat-floating-shell'));
      const previousTab = tab;
      const opened = await openLobby();
      if (!opened || !$('pzl')) return;
      openFloatingChatWindow(wasVisible, previousTab, 'list');
    } catch (e) {
      console.warn('[PeakZone chat launcher]', e);
      toast(problem || 'Chưa mở được danh sách trò chuyện. Vui lòng thử lại.', 'error');
    } finally {
      chatFab.disabled = false;
      delete chatFab.dataset.busy;
    }
  });
  document.body.appendChild(chatFab);
  syncChatFabVisibility();
  chatHeadsTray = document.createElement('div');
  chatHeadsTray.id = 'pzlChatHeadsTray';
  chatHeadsTray.hidden = true;
  chatHeadsTray.setAttribute('aria-label', 'Các cuộc trò chuyện riêng gần đây');
  chatHeadsTray.addEventListener('click', async event => {
    const button = event.target.closest('[data-chat-head-peer]');
    if (!button || !me) return;
    event.preventDefault(); event.stopPropagation();
    const peerId = button.dataset.chatHeadPeer;
    try { await openFloatingPeerChat(peerId); }
    catch (error) { console.warn('[PeakZone chat head]', error); toast('Chưa mở được cuộc trò chuyện này.', 'error'); }
  });
  document.body.appendChild(chatHeadsTray);

  // Chạm ngoài cửa sổ chat sẽ đóng cửa sổ, nhưng giữ nút trà đá nhỏ trên trang.
  // Không preventDefault/stopPropagation để thao tác người dùng vừa chạm vẫn tiếp tục.
  document.addEventListener('pointerdown', event => {
    if (!chatFloatingOpen) return;
    const target = event.target;
    const root = $('pzl');
    const panel = root?.querySelector(':scope > main');
    if (panel?.contains(target)) return;
    if (chatFab.contains(target) || chatHeadsTray?.contains(target)) return;
    if (target instanceof Element && target.closest('#pzlChatImageLightbox, #pzlChatFabTrash')) return;
    closeFloatingChatWindow();
  }, true);
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !chatFloatingOpen || openChatMoreMessage) return;
    if (document.getElementById('pzlChatImageLightbox')) return;
    closeFloatingChatWindow();
  });

  renderChatHeads();
  // pzAfter hooks handle the transition from login to the main screen and tab changes.
  // The launcher therefore appears after a guest session is created without polling.
  if (typeof pzAfter === 'function') {
    pzAfter('renderAll', () => { syncChatFabVisibility(); updateChatFabBadge(); });
    pzAfter('switchTab', syncChatFabVisibility);
  }

  // Used by the video floating-window UI to reopen the existing call pane without
  // pushing a duplicate navigation-history entry.
  window.PZOpenCallPane = () => show('call', { noHistory:true });

  setInterval(() => {
    if (document.hidden) return;
    const panelOpen = !!($('pzl') && !$('pzl').hidden);
    const nextFabHidden = session?.role !== 'admin' || panelOpen;
    if (fab.hidden !== nextFabHidden) fab.hidden = nextFabHidden;
    // Chỉ cập nhật số chưa đọc; không liên tục ghi lại trạng thái hiển thị/vị trí
    // của bong bóng vì việc đó có thể gây nhấp nháy trên điện thoại.
    updateChatFabBadge();
  }, 1000);

  /* ---------- Nhịp ---------- */
  let n = 0, running = false;
  window.addEventListener('beforeunload', () => { ownerHubOpen = false; });
  setInterval(async () => {
    n++;
    if (document.hidden || running || !sbClient || document.body.classList.contains('pz-no-lobby')) return;
    running = true;
    try {
      if (session?.role === 'guest') { if (!me || n % 3 === 0) await guestTick(); }
      else if (session?.role === 'admin') {
        if (me?.isOwnerLounge && n % 3 === 0) await ownerLoungeTick();
        else if (me && !me.isOwnerLounge) drop(false);
        if (n % 3 === 0) await ownerTick();
      } else if (me) drop(false);
    } catch (e) { fail(e); } finally { running = false; }
  }, 1500);
  // No timed chat reload: live messages arrive over Supabase Broadcast.
  // One incremental sync runs only when the app becomes visible or network returns.
  // Mở lại màn hình / có mạng lại: cập nhật một lần, không đợi vòng lặp.
  const wake = () => {
    if (document.hidden) return;
    syncChatFabVisibility();
    if (!me || !sbClient) return;
    // Chat catch-up is driven by Realtime resubscription or an intentional pull-down gesture.
    if (session?.role === 'guest') guestTick().catch(fail);
    else if (session?.role === 'admin' && me.isOwnerLounge) ownerLoungeTick().catch(fail);
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('pagehide', hangUp);   // đóng trang: rời cuộc gọi, slot vẫn được giữ
})();
