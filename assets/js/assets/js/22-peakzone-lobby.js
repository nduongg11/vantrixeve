/* PeakZone: phòng điểm danh + hàng chờ tự động + cờ / chat / mic / video.
   Giữ slot nằm ở máy chủ (database/peakzone_lobby.sql). Ghép trận do máy chủ sân (đang mở trang) thực hiện. */
(function () {
  'use strict';
  const STORE = 'pz_lobby_v1';
  const ICE = [{ urls: 'stun:stun.l.google.com:19302' }];   // thêm máy chủ TURN tại đây nếu cần
  const dg = v => String(v || '').replace(/\D/g, '');
  const h = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = id => document.getElementById(id);
  const G = window.PZGames;
  const cache = {};                 // MÃ PHÒNG -> danh sách điểm danh
  const ownerCacheLoaded = new Set(); // các phòng đã tải danh sách bằng token chủ sân
  let ownerHubOpen = false;
  let me = null;                    // { court, room, phone, sessionId, token, id, ready }
  let channel = null, tab = 'list', joining = false, blockedSession = '';
  let memberView = 'all', ownerView = 'all';
  let cursor = null, pulling = false, noServer = false;
  let chatSending = false, voiceRecorder = null, voiceChunks = [], voiceStream = null;
  let voiceDraftBlob = null, voiceDraftParts = [], voiceDraftUrl = '', voiceMime = 'audio/webm';
  let voiceTimer = null, voiceStartedAt = 0;
  const voiceAssemblies = new Map(), voiceObjectUrls = new Set();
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
  function renderMemberRows(list, room, view) {
    const row = e => `<div class="row"><span>${h(e.name)}${e.id === me?.id ? ' (bạn)' : ''}${muted.has(e.id) ? ' 🔇 Đã khóa' : ''}</span>${room ? statusText(e, room) : ''}</div>`;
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
        modal.style.cssText = 'position:fixed;inset:0;z-index:10060;background:#020617eF;display:flex;align-items:center;justify-content:center;padding:16px';
        document.body.appendChild(modal);
      }
      const selected = new Set((Array.isArray(initial) ? initial : []).filter(x => slots.includes(x)));
      modal.innerHTML = `<div style="width:min(100%,440px);max-height:85vh;overflow:auto;background:#142238;border:1px solid #475569;border-radius:16px;padding:18px;color:#fff"><h3 style="font-weight:800;font-size:18px">🕒 Chọn khung giờ điểm danh</h3><p style="color:#cbd5e1;font-size:13px;margin:8px 0 12px">Bạn có thể tích một hoặc nhiều khung giờ trước khi xác nhận.</p><div id="pzlTimeChoices">${slots.map((s,i)=>`<label style="display:flex;gap:10px;align-items:center;padding:11px;border:1px solid #475569;border-radius:10px;margin:7px 0"><input type="checkbox" data-time-index="${i}" ${selected.has(s)?'checked':''} style="width:18px;height:18px;accent-color:#22d3ee"><b>${h(s)}</b></label>`).join('')}</div><p id="pzlTimeError" style="color:#fca5a5;font-size:12px;display:none">Vui lòng chọn ít nhất một khung giờ.</p><div style="display:flex;gap:8px;margin-top:14px"><button type="button" data-time-confirm style="flex:1;background:#0e7490">XÁC NHẬN ĐIỂM DANH</button></div></div>`;
      modal.onclick = ev => {
        if (ev.target === modal || ev.target.closest('[data-time-cancel]')) return;
        if (ev.target.closest('[data-time-confirm]')) {
          const picked = [...modal.querySelectorAll('input[data-time-index]:checked')].map(x => slots[Number(x.dataset.timeIndex)]);
          if (!picked.length) { modal.querySelector('#pzlTimeError').style.display = 'block'; return; }
          modal.remove(); resolve(picked);
        }
      };
    });
  }

  const rpc = async (fn, args) => {
    const { data, error } = await sbClient.rpc(fn, args);
    if (error) throw error;
    return data;
  };
  let warned = false, problem = '';
  const reason = e => /pz_lobby|could not find|does not exist|schema cache/i.test(String(e?.message || ''))
    ? 'Máy chủ chưa có đủ RPC cho sảnh và điểm danh theo giờ. Cần SQL26 và database/27_peakzone_multi_time_checkin.sql.'
    : 'Chưa kết nối được sảnh chờ: ' + String(e?.message || 'lỗi mạng');
  const fail = e => {
    problem = reason(e);
    console.warn('[PeakZone lobby]', e);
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
    cache[String(code).toUpperCase()] = Array.isArray(rows) ? rows : [];
    if (auth?.kind === 'owner') ownerCacheLoaded.add(String(code).toUpperCase());
    const mine = cache[String(code).toUpperCase()].find(e => e.id === me?.id);
    if (mine && Array.isArray(mine.time_slots)) { me.timeSlots = mine.time_slots; keep(); }
    problem = ''; warned = false;
    // Trang khách phải lấy hàng chờ từ cùng danh sách lobby trên Supabase,
    // không phụ thuộc state.players cục bộ của từng điện thoại.
    if (session?.role === 'guest' && String(session.roomCode || '').toUpperCase() === String(code).toUpperCase()) {
      try { if (typeof window.renderGuestHomeCard === 'function') window.renderGuestHomeCard(); } catch (e) { console.warn('[PeakZone lobby] refresh guest queue view', e); }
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
    // Đồng nhất điều kiện với eligible() và ownerTick(): chỉ thành viên
    // đã bấm BẮT ĐẦU XÉ VÉ và đang online mới thuộc hàng chờ ghép trận.
    // Không dùng e.queued làm điều kiện thay thế vì trường này có thể khác
    // giữa payload Lobby của phiên chủ sân và phiên thành viên.
    return (cache[code] || []).filter(e => e && e.id && e.ready && e.online)
      .map(e => {
        const phone = dg(e.phone); // available only to this member or the owner
        const existing = (state.players || []).find(p => p.roomId === rid && !p.left &&
          (String(p.lobbyMemberId || '') === String(e.id) || (phone && dg(p.phone) === phone)));
        if (existing) {
          if (!existing.lobbyMemberId) existing.lobbyMemberId = String(e.id);
          const startedAt = Number(existing.ticketStartedAt);
          return Object.assign({}, existing, {
            name: e.name || existing.name,
            lobbyMemberId: String(e.id),
            ticketStartedAt: Number.isFinite(startedAt) && startedAt > 0 ? startedAt : Date.now()
          });
        }
        return {
          id: 'p_lbm_' + rid + '_' + String(e.id), lobbyMemberId: String(e.id),
          roomId: rid, name: e.name || 'Khách', phone,
          approved: true, viaLobby: true, left: false, playedCount: 0,
          ticketStartedAt: Date.now(),
          lastFinishedAt: 0
        };
      }).filter(p => !busy.has(p.id));
  };

  // Read-only display snapshot for the customer page. Some member-token
  // pz_lobby_list payloads omit `online` or expose the queue flag as `queued`;
  // normalize those presentation fields here without changing getSmartQueue,
  // ownerTick, or the server's matching eligibility/algorithm.
  window.PZLobbyDisplayWaitingPlayers = function (roomCode) {
    const code = String(roomCode || '').toUpperCase();
    const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === code);
    const rid = room ? room.id : code;
    const truthy = v => v === true || v === 1 || v === '1' || String(v).toLowerCase() === 'true' || v === 't';
    const toTime = v => {
      if (Number.isFinite(Number(v)) && Number(v) > 0) return Number(v);
      const parsed = Date.parse(v || '');
      return Number.isFinite(parsed) ? parsed : 0;
    };
    const busy = typeof busyPlayerIds === 'function' ? busyPlayerIds() : new Set();
    const seen = new Set();
    const rows = (cache[code] || []).filter(e => {
      if (!e || !e.id) return false;
      // `ready` is the canonical action. `queued` is accepted only for this
      // read-only guest display because member RPC responses can differ.
      const ready = truthy(e.ready) || truthy(e.queued);
      const online = e.online == null ? true : truthy(e.online);
      return ready && online;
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
      p.ticketStartedAt = toTime(p.ticketStartedAt) || toTime(e.ticketStartedAt) ||
        toTime(e.readyAt) || toTime(e.ready_at) || toTime(e.joinedAt) ||
        toTime(e.joined_at) || toTime(e.createdAt) || toTime(e.created_at);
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
  const entryOf = p => {
    const r = getRoom(p.roomId);
    if (!r) return null;
    const rows = cache[String(r.code).toUpperCase()] || [];
    if (p.lobbyMemberId) return rows.find(e => String(e.id) === String(p.lobbyMemberId)) || null;
    const phone = dg(p.phone);
    return phone ? rows.find(e => dg(e.phone) === phone) || null : null;
  };

  /* ---------- Hàng chờ: chỉ người đã bấm BẮT ĐẦU XÉ VÉ ---------- */
  const eligible = p => { const e = entryOf(p); return e ? !!(e.ready && e.online) : !!(p.manualReady && !p.viaLobby); };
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
        p = { id: 'p_lbm_' + room.id + '_' + memberId, lobbyMemberId: memberId, roomId: room.id, name: e.name || 'Khách', phone, level: old.level || 'Trung Bình', group: old.group || '', gender: old.gender || 'U', ticketStartedAt: Date.now(),
          won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true, ticketPaid: false, ticketPaidAmt: 0, lostPaid: 0, waterPaidAmt: 0, redeemHistory: [], lastFinishedAt: 0, viaLobby: true };
        if (old.dupr !== undefined) p.dupr = old.dupr;
        state.players.push(p); changed = true;
      } else {
        if (String(p.lobbyMemberId || '') !== memberId) { p.lobbyMemberId = memberId; changed = true; }
        if (!p.viaLobby || p.left) { p.viaLobby = true; p.left = false; delete p.manualReady; changed = true; }
        if (e.name && p.name !== e.name) { p.name = e.name; changed = true; }
        // Bổ sung mốc bắt đầu cho hồ sơ cũ thiếu trường; không ghi đè
        // timestamp hợp lệ để không làm mới thời gian chờ mỗi vòng đồng bộ.
        if (!Number.isFinite(Number(p.ticketStartedAt)) || Number(p.ticketStartedAt) <= 0) {
          p.ticketStartedAt = Date.now(); changed = true;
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
      const readyNow = list.filter(e => e.ready && e.online);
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
    const phones = new Set(list.map(e => dg(e.phone)));
    const walkIns = state.players.filter(p => p.roomId === r.id && !p.left && p.approved !== false && !p.viaLobby && !phones.has(dg(p.phone)));
    const om = ownerMute.code === String(r.code).toUpperCase() ? ownerMute : { muted: new Set(), log: [] };
    const displayQueue = typeof window.PZLobbyDisplayWaitingPlayers === 'function'
      ? window.PZLobbyDisplayWaitingPlayers(r.code)
      : getSmartQueue(r);
    const queueMarkup = `<section class="pzl-queue-section"><div class="pzl-queue-title"><b>⏳ Danh sách chờ ghép trận</b><b>${displayQueue.length} người</b></div>${displayQueue.map((p,i)=>`<div class="pzl-queue-item"><span class="pzl-queue-number">${i+1}</span><span class="pzl-queue-name">${h(p.name || 'Khách')}<small>Đang chờ ghép trận</small></span></div>`).join('') || '<p class="pzl-queue-empty">Chưa có khách nào bấm BẮT ĐẦU XÉ VÉ và đang trực tuyến.</p>'}</section>`;
    const ownerRows = entries => entries.map(e => `<div class="flex justify-between py-1 text-slate-200"><span>${h(e.name)}${om.muted.has(e.id) ? ' <b style="color:#f87171">🔇 Đã khóa mõm</b>' : ''}</span><span>${statusText(e, r)} <button type="button" data-mute="${h(e.id)}" data-on="${om.muted.has(e.id) ? '' : '1'}" class="px-2 py-1 rounded font-bold ${om.muted.has(e.id) ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300'}">${om.muted.has(e.id) ? 'MỞ KHÓA' : 'KHÓA MÕM'}</button></span></div>`).join('');
    let ownerDirectory = ownerRows(list);
    if (ownerView === 'time') {
      const groups = new Map(); list.forEach(e => (Array.isArray(e.time_slots) ? e.time_slots : []).forEach(slot => { if (!groups.has(slot)) groups.set(slot, []); groups.get(slot).push(e); }));
      const configuredSlots = roomTimeSlots(r);
      ownerDirectory = configuredSlots.map(slot => `<section class="pzl-time-group"><h4>${h(slot)} <small>(${(groups.get(slot)||[]).length} người)</small></h4>${ownerRows(groups.get(slot)||[]) || '<p>Chưa có người đăng ký.</p>'}</section>`).join('') + [...groups.keys()].filter(slot => !configuredSlots.includes(slot)).map(slot => `<section class="pzl-time-group"><h4>${h(slot)} <small>(${groups.get(slot).length} người)</small></h4>${ownerRows(groups.get(slot))}</section>`).join('');
    }
    box.innerHTML = RULES + (problem ? `<p class="mb-2 font-bold" style="color:#fbbf24">${h(problem)}</p>` : '') + `<p class="font-bold text-sm text-white mb-2">⏳ Sảnh chờ: ${list.length + walkIns.length}/${h(r.maxSlots)} • ${displayQueue.length} trong hàng chờ</p>` + queueMarkup + `<div class="pzl-view"><button type="button" data-owner-view="all" class="${ownerView==='all'?'on':''}">👥 Tất cả</button><button type="button" data-owner-view="time" class="${ownerView==='time'?'on':''}">🕒 Theo khung giờ</button></div>`
      + ownerDirectory
      + walkIns.map(p => `<div class="flex justify-between items-center py-1 text-slate-200"><span>${h(p.name)} <span class="text-slate-500">(thêm tay)</span></span><button type="button" data-walk="${h(p.id)}" class="px-2 py-1 rounded font-bold ${p.manualReady ? 'bg-emerald-500/20 text-emerald-300' : 'pz-btn-sub'}">${p.manualReady ? '✓ Đang chờ ghép' : 'Sẵn sàng hộ'}</button></div>`).join('')
      + `<button type="button" data-log="1" class="mt-2 px-2 py-1 rounded font-bold pz-btn-sub">Lịch sử khóa mõm</button>`
      + (showLog ? om.log.map(l => `<div class="py-1 text-slate-300">${h(new Date(l.at).toLocaleString('vi-VN'))} • ${l.action === 'khoa' ? 'KHÓA' : 'MỞ KHÓA'} • ${h(l.name)} (${h(l.phone)})</div>`).join('') || '<p class="text-slate-400">Chưa có dữ liệu (cần nhập mã quản lý).</p>' : '');
    box.onclick = ev => {
      const d = ev.target.dataset;
      if (d.ownerView) { ownerView = d.ownerView; return renderOwner(); }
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
  async function toggleLog(code) {
    if (!showLog && !(await window.PZOwner.login())) return;
    showLog = !showLog;
    try { await loadMutes(code); } catch (e) { fail(e); }
    renderOwner();
  }
  function statusText(e, room) {
    const playing = state.players.some(p => p.roomId === room.id && dg(p.phone) === dg(e.phone) && busyPlayerIds().has(p.id));
    const [t, c] = !e.online ? ['Mất kết nối, đang giữ slot', '#fbbf24'] : playing ? ['Đang đánh', '#38bdf8'] : e.ready ? ['Trong hàng chờ', '#4ade80'] : ['Đã điểm danh', '#94a3b8'];
    return `<span style="color:${c};font-weight:700">${t}</span>`;
  }
  const baseDetail = renderRoomDetail;
  renderRoomDetail = function () { const out = baseDetail.apply(this, arguments); renderOwner(); return out; };

  // Sổ đăng ký thủ công: không tính người đã thoát, nhưng tính người đang điểm danh.
  window.pzLobbyUsed = function (roomId) {
    const r = getRoom(roomId); if (!r) return 0;
    const list = cache[String(r.code).toUpperCase()] || [];
    const phones = new Set(list.map(e => dg(e.phone)));
    return list.length + state.players.filter(p => p.roomId === roomId && !p.left && !p.viaLobby && !phones.has(dg(p.phone))).length;
  };

  /* ---------- Khách: vào phòng = điểm danh ---------- */
  const saved = () => { try { return JSON.parse(localStorage.getItem(STORE) || 'null'); } catch (e) { return null; } };
  const keep = () => { try { me ? localStorage.setItem(STORE, JSON.stringify(me)) : localStorage.removeItem(STORE); } catch (e) {} };
  function pzVietnamTime() {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', { timeZone:'Asia/Ho_Chi_Minh', hour:'2-digit', minute:'2-digit', hourCycle:'h23' }).formatToParts(new Date());
      const v = {}; parts.forEach(p => { if (p.type === 'hour' || p.type === 'minute') v[p.type] = Number(p.value); });
      return v;
    } catch (_) { const d = new Date(); return { hour:d.getHours(), minute:d.getMinutes() }; }
  }
  function pzSocialMode() { return pzVietnamTime().hour >= 21; }
  function pzSocialOnlySession() { return pzSocialMode(); }
  window.PZIsXeveSocialMode = pzSocialMode;
  const isMine = (m, s) => m && !!s?.sessionId && m.sessionId === s.sessionId && m.court === s.courtCode && m.room === s.roomCode && m.phone === dg(s.phone);
  const REFUSED = { full: 'Phòng đã đủ slot, chưa thể điểm danh.', locked: 'Phòng đang khóa, không nhận thêm khách.', kicked: 'Bạn đã bị chủ sân mời ra khỏi phòng này.', no_room: 'Không tìm thấy phòng.', bad_phone: 'Số điện thoại không hợp lệ.' };

  async function join() {
    const s = session;
    if (joining || s.role !== 'guest' || !s.roomCode || !s.courtCode || !sbClient) return;
    const key = s.sessionId + '|' + s.roomCode;
    if (blockedSession === key) return;
    joining = true;
    try {
      const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === String(s.roomCode).toUpperCase());
      if (!room) { toast('Không tìm thấy cấu hình khung giờ của phòng.', 'error'); return; }
      const old = saved();
      if (isMine(old, s)) {
        const p = await rpc('pz_lobby_ping', { p_token: old.token });
        if (p.status === 'ok') {
          const allowed = roomTimeSlots(room);
          // Phiên đã điểm danh còn hiệu lực: mở lại sảnh, không bắt điểm danh/chọn giờ lần nữa.
          // Khách muốn đổi lịch sẽ dùng nút "Sửa giờ của tôi" bên trong sảnh.
          const selected = pzSocialMode() ? [] : (Array.isArray(old.timeSlots) ? old.timeSlots.filter(x => allowed.includes(x)) : []);
          me = Object.assign(old, { ready: pzSocialMode() ? false : !!p.ready, timeSlots: selected, social: pzSocialMode() || !!p.social }); keep(); return await enter();
        }
      }
      const selected = pzSocialMode() ? [] : await chooseTimeSlots(room, old?.timeSlots);
      if (!selected) return;
      const res = await rpc('pz_lobby_join', { p_court: s.courtCode, p_room: s.roomCode, p_phone: dg(s.phone), p_name: s.name || '', p_session_id: s.sessionId, p_time_slots: selected });
      if (res.status !== 'ok') {
        blockedSession = key; toast(REFUSED[res.status] || 'Không điểm danh được.', 'error');
        clearPersistentGuestSession(); logout(true); return;
      }
      me = { court: s.courtCode, room: s.roomCode, phone: dg(s.phone), sessionId: s.sessionId, token: res.token, id: res.id, ready: pzSocialMode() ? false : !!res.ready, timeSlots: selected, social: pzSocialMode() || !!res.social };
      keep(); await enter();
    } catch (e) { fail(e); } finally { joining = false; }
  }
  async function enter() {
    build(); $('pzl').hidden = false;
    cursor = null;
    connect();
    await refresh();
    await pull();
  }
  async function refresh() {
    if (!me) return;
    await fetchList(me.court, me.room, { kind: 'member', token: me.token });
    renderPanel();
  }
  function drop(tellServer) {
    if (!me) return;
    const token = me.token;
    try { const pending = window.PZBoardRooms?.leaveActive?.({ silent: true, reason: 'lobby-exit' }); if (pending?.catch) pending.catch(() => {}); } catch (_) {}
    if(voiceRecorder?.state==='recording'){try{voiceRecorder.stop();}catch(_){}}
    if(voiceTimer){clearInterval(voiceTimer);voiceTimer=null;}
    voiceStream?.getTracks().forEach(t=>t.stop());voiceStream=null;voiceRecorder=null;voiceChunks=[];
    if(voiceDraftUrl){URL.revokeObjectURL(voiceDraftUrl);voiceDraftUrl='';}voiceDraftBlob=null;voiceDraftParts=[];
    for(const url of voiceObjectUrls){URL.revokeObjectURL(url);}voiceObjectUrls.clear();voiceAssemblies.clear();
    hangUp();
    if (tellServer) rpc('pz_lobby_leave', { p_token: token }).catch(fail);
    if (channel) { sbClient.removeChannel(channel); channel = null; }
    me = null; keep(); chats.length = 0; cursor = null; muted = new Set(); game = null; invite = null; if($('pzlVoicePreview')){$('pzlVoicePreview').hidden=true;$('pzlVoicePreview').innerHTML='';}
    if ($('pzl')) $('pzl').hidden = true;
  }
  async function guestTick() {
    if (!me) return join();
    if (!isMine(me, session)) return drop(true);
    const p = await rpc('pz_lobby_ping', { p_token: me.token });
    if (p.status === 'kicked') { drop(false); toast(REFUSED.kicked, 'error'); clearPersistentGuestSession(); logout(true); return; }
    if (p.status === 'gone') {      // hết hạn giữ slot, hoặc SĐT này vừa vào từ thiết bị khác
      const other = (await fetchList(me.court, me.room, { kind: 'member', token: me.token })).some(e => dg(e.phone) === me.phone && e.online);
      drop(false);
      if (other) { toast('SĐT này đang điểm danh trên thiết bị khác.', 'error'); clearPersistentGuestSession(); logout(true); }
      return;
    }
    me.ready = pzSocialOnlySession() || p.social ? false : !!p.ready;
    me.social = !!(pzSocialMode() || p.social);
    keep();
    await refresh();
  }
  async function editMyTimeSlots() {
    if (pzSocialOnlySession()) { toast('Phiên này đang ở chế độ giao lưu; không thể sửa khung giờ điểm danh.', 'info'); return; }
    if (!me) return;
    const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === me.room);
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
  async function setReady(on) {
    if (pzSocialOnlySession()) { me.ready = false; me.social = true; keep(); await refresh().catch(fail); toast('Phiên này đang ở chế độ giao lưu; không thể vào hàng chờ xé vé.', 'info'); return; }
    try {
      const r = await rpc('pz_lobby_ready', { p_token: me.token, p_ready: on });
      if (r.status === 'closed' || r.social) { me.ready = false; me.social = true; keep(); await refresh(); toast('Sảnh đã chuyển sang chế độ giao lưu.', 'info'); }
      else if (r.status === 'ok') { me.ready = on; keep(); if (on) ensurePlayer(); await refresh(); } else await guestTick();
    } catch (e) { fail(e); }
  }
  // Guest-page control: pause/resume only this member in the existing Lobby queue.
  // It deliberately does not change room.autoDispatch or other members' ready state.
  window.PZLobbyGuestStatus = function () {
    if (!me || session?.role !== 'guest') return { active: false, ready: false, roomCode: '' };
    return { active: true, ready: pzSocialMode() ? false : !!me.ready, social: pzSocialOnlySession(), roomCode: String(me.room || '').toUpperCase() };
  };
  window.PZLobbySetReady = async function (on) {
    if (pzSocialOnlySession()) { if (me) { me.ready = false; me.social = true; keep(); } return false; }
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
    if (!me || session?.role !== 'guest') return null;
    return { court: String(me.court || '').toUpperCase(), token: me.token, memberId: me.id,
      name: (cache[me.room] || []).find(e => e.id === me.id)?.name || session.name || 'Khách' };
  };
  async function leave() {
    await refreshBeforeGuestWrite();         // lấy trạng thái trận mới nhất trước khi cho thoát
    const room = state.rooms.find(r => String(r.code).toUpperCase() === me.room);
    const p = room && state.players.find(x => x.roomId === room.id && !x.left && dg(x.phone) === me.phone);
    if (p) { $('pzl').hidden = true; return window.vtLeave(); }   // có vé/nợ: dùng luồng thoát phòng sẵn có
    if (!confirm('Thoát phòng và nhường slot?')) return;
    drop(true); clearPersistentGuestSession(); logout(true);
  }
  const baseLeave = window.vtLeave;
  if (baseLeave) {
    window.vtLeave = async function () {
      await baseLeave.apply(this, arguments);
      if (me && state.players.some(p => p.left && dg(p.phone) === me.phone)) {
        blockedSession = session.sessionId + '|' + session.roomCode;   // đừng tự điểm danh lại khi bảng tổng kết còn mở
        drop(true);
      }
    };
    finishMyXeveSession = window.vtLeave;
  }
  const baseLogout = logout;
  logout = function () { drop(true); blockedSession = ''; return baseLogout.apply(this, arguments); };

  /* ---------- Kênh trực tiếp của phòng ---------- */
  function connect() {
    if (channel) sbClient.removeChannel(channel);
    channel = sbClient.channel(`pz-room:${me.court}:${me.room}`, { config: { broadcast: { self: false } } })
      .on('broadcast', { event: 'g' }, ({ payload }) => onGame(payload))
      .subscribe(status => { if (status === 'SUBSCRIBED' && game) send('g', { type: 'sync', to: game.foe, gid: game.gid, kind: game.kind, moves: game.moves, foeWhite: !game.white }); });
  }
  const myName = () => (cache[me.room] || []).find(e => e.id === me.id)?.name || session.name || 'Khách';
  const send = (event, payload) => channel && channel.send({ type: 'broadcast', event, payload: Object.assign({ from: me.id, name: myName() }, payload) });
  async function post(event, payload) {
    const res = await rpc('pz_room_send', { p_token: me.token, p_event: event, p_payload: payload });
    if (res.status === 'muted') { toast('Bạn đang bị KHÓA MÕM, không gửi được tin nhắn.', 'error'); await pull(); }
    return res.status === 'ok';
  }
  const signal = payload => (me ? post('rtc', payload).catch(fail) : Promise.resolve());
  async function pull() {
    if (!me || pulling || noServer) return;
    pulling = true;
    const mine = me.token;
    try {
      const res = await rpc('pz_room_pull', { p_token: mine, p_after: cursor });
      if (!me || me.token !== mine || res.status !== 'ok') return;
      const history = cursor === null;
      cursor = res.cursor;
      applyMuted(res.muted);          // áp khóa trước khi xử lý tín hiệu video
      if (history) {
        chats.splice(0,chats.length); voiceAssemblies.clear();
        for(const url of voiceObjectUrls){URL.revokeObjectURL(url);} voiceObjectUrls.clear();
      }
      for (const ev of res.events) {
        if (ev.event === 'chat') addChat(ev.payload);
        else await onRtc(ev.payload).catch(e => console.warn('[PeakZone call]', e));
      }
      if (history) renderChat();
    } catch (e) {
      if (/could not find|does not exist|schema cache/i.test(String(e?.message || ''))) { noServer = true; toast('Chưa cài đủ RPC lobby/chat: chủ sân cần kiểm tra SQL21, SQL26 và SQL27.', 'error'); }
      else console.warn('[PeakZone lobby]', e);
    } finally { pulling = false; }
  }
  const imMuted = () => !!me && muted.has(me.id);
  function applyMuted(ids) {
    const was = imMuted();
    muted = new Set(ids);
    const now = imMuted();
    if (was !== now) {
      stream?.getVideoTracks().forEach(t => { t.enabled = !now; });
      toast(now ? 'Chủ sân đã KHÓA MÕM bạn: tạm khóa chat và video.' : 'Bạn đã được mở khóa chat và video.', now ? 'error' : 'success');
      renderCall();
    }
    const input = $('pzlText'), btn = $('pzlSend');
    if (input) { input.disabled = btn.disabled = now; input.placeholder = now ? '🔇 Bạn đang bị khóa chat' : 'Nhắn cả phòng…'; }
    document.querySelectorAll('#pzlVideos figure').forEach(paint);
  }
  // Máy người xem tự bỏ hình của người bị khóa (giữ tiếng), kể cả khi máy người đó vẫn gửi.
  function paint(el) {
    const id = el.id.slice('pzlVid-'.length), v = el.querySelector('video'), blocked = muted.has(id === 'me' ? me?.id : id);
    const src = !el.media ? null : blocked ? (el.media.getAudioTracks().length ? new MediaStream(el.media.getAudioTracks()) : null) : el.media;
    if (el.shown !== blocked || el.source !== el.media) {
      el.shown = blocked; el.source = el.media; v.srcObject = src;
      if (src) v.play().catch(() => { v.controls = true; });
    }
    el.querySelector('figcaption').textContent = el.label + (blocked ? ' • 🔇 video đã khóa' : '');
  }
  const member = id => me && (cache[me.room] || []).find(e => e.id === id);

  /* ---------- Chat ---------- */
  const chats = [];
  function voiceAssemblyKey(m) { return String(m.from || '') + ':' + String(m.voiceId || ''); }
  function dataUrlBlob(dataUrl, mime) {
    const comma=String(dataUrl||'').indexOf(','); if(comma<0)throw new Error('Invalid audio chunk');
    const raw=atob(String(dataUrl).slice(comma+1)); const bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    return new Blob([bytes],{type:mime||String(dataUrl).slice(5,String(dataUrl).indexOf(';'))||'audio/webm'});
  }
  function addCompletedVoice(a) {
    if(!a || !a.done || !Number.isFinite(a.total) || a.total<1) return;
    if(a.parts.length!==a.total || a.parts.some(x=>!x)) return;
    try {
      const parts=a.parts.map(x=>dataUrlBlob(x,a.mime));
      const blob=new Blob(parts,{type:a.mime||'audio/webm'});
      const url=URL.createObjectURL(blob); voiceObjectUrls.add(url);
      chats.push({messageId:a.messageId || '',sentAt:a.sentAt || Date.now(),name:a.name,text:'',audioUrl:url,from:a.from,voice:true,recalled:false});
      voiceAssemblies.delete(a.key);
      if(chats.length>200) { const old=chats.shift(); if(old.audioUrl){URL.revokeObjectURL(old.audioUrl);voiceObjectUrls.delete(old.audioUrl);} }
      renderChat(); if(tab!=='chat')$('pzlTab-chat')?.classList.add('new');
    } catch(e) { console.warn('[PeakZone voice assembly]',e); }
  }
  const recalledChatIds = new Set();
  function chatMillis(v) { const n = Number(v); if (Number.isFinite(n) && n > 0) return n; const p = Date.parse(v || ''); return Number.isFinite(p) ? p : Date.now(); }
  function chatDateKey(v) { return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(chatMillis(v))); }
  function chatDateLabel(v) {
    const d = new Date(chatMillis(v)), now = new Date();
    const key = chatDateKey(v), today = chatDateKey(Date.now()), yesterday = chatDateKey(Date.now()-86400000);
    if (key === today) return 'Hôm nay'; if (key === yesterday) return 'Hôm qua';
    return new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',day:'2-digit',month:'2-digit',year:'numeric'}).format(d);
  }
  function chatTimeLabel(v) { return new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(chatMillis(v))); }
  function chatInitial(name) { return String(name || 'K').trim().split(/\s+/).slice(-2).map(x=>x[0]||'').join('').toUpperCase() || 'K'; }
  function addChat(m) {
    if (m.kind === 'recall') {
      const target = String(m.targetMessageId || ''); if (!target) return;
      recalledChatIds.add(target);
      const old = chats.find(x => x.messageId === target);
      if (old) { old.recalled = true; old.text = ''; old.audio = ''; old.imageData = ''; if (old.audioUrl) { URL.revokeObjectURL(old.audioUrl); voiceObjectUrls.delete(old.audioUrl); old.audioUrl = ''; } }
      renderChat(); return;
    }
    if(m.kind==='voice_chunk') {
      const key=voiceAssemblyKey(m), total=Number(m.total), index=Number(m.index);
      if(!m.voiceId || !Number.isInteger(total)||total<1||total>50000||!Number.isInteger(index)||index<0||index>=total||typeof m.audio!=='string'||!m.audio.startsWith('data:audio/'))return;
      let a=voiceAssemblies.get(key); if(!a){a={key,from:m.from,name:String(m.name||'Khách'),total,mime:m.mime||'audio/webm',parts:new Array(total),done:false};voiceAssemblies.set(key,a);}
      if(a.total!==total)return; a.parts[index]=m.audio; addCompletedVoice(a); return;
    }
    if(m.kind==='voice_done') {
      const key=voiceAssemblyKey(m); let a=voiceAssemblies.get(key);
      if(!a){a={key,from:m.from,name:String(m.name||'Khách'),total:Number(m.total),mime:m.mime||'audio/webm',parts:new Array(Number(m.total)),done:true};voiceAssemblies.set(key,a);}
      a.messageId=m.messageId || a.messageId || ''; a.sentAt=m.sentAt || a.sentAt || Date.now();
      a.done=true; a.total=Number(m.total)||a.total; addCompletedVoice(a); return;
    }
    const audio = typeof m.audio === 'string' && m.audio.startsWith('data:audio/') && m.audio.length <= 500000 ? m.audio : '';
    const imageData = typeof m.imageData === 'string' && /^data:image\/(?:webp|jpeg|png);base64,/i.test(m.imageData) && m.imageData.length <= 380000 ? m.imageData : '';
    const messageId = String(m.messageId || '');
    chats.push({ messageId, sentAt: m.sentAt || Date.now(), name: String(m.name || 'Khách').slice(0, 60), text: String(m.text || '').slice(0, 500), audio, imageData, from: m.from, recalled: recalledChatIds.has(messageId) });
    if (chats.length > 200) { const old=chats.shift(); if(old.audioUrl){URL.revokeObjectURL(old.audioUrl);voiceObjectUrls.delete(old.audioUrl);} }
    renderChat();
    if (tab !== 'chat') $('pzlTab-chat')?.classList.add('new');
  }
  function renderChat() {
    const box = $('pzlLog'); if (!box || !me) return;
    const live = $('pzlChatLive'), subtitle = $('pzlChatSubtitle');
    const onlineCount = (cache[me.room] || []).filter(e => e && (e.online === true || e.online === 1 || e.online === 'true' || e.online === 't')).length;
    if (live) live.textContent = onlineCount ? `${onlineCount} đang online` : 'Đang kết nối';
    if (subtitle) subtitle.textContent = onlineCount ? `${onlineCount} thành viên đang hoạt động trong sảnh` : 'Trò chuyện cùng thành viên trong sảnh';
    let lastDay = '';
    box.innerHTML = chats.map(m => {
      const day = chatDateKey(m.sentAt); let divider = '';
      if (day !== lastDay) { divider = `<div class="pzl-chat-day"><span>${h(chatDateLabel(m.sentAt))}</span></div>`; lastDay = day; }
      const mine = m.from === me.id, ownClass = mine ? ' mine' : '';
      const body = m.recalled ? '<div class="pzl-chat-recalled">↶ Tin nhắn đã thu hồi</div>'
        : (m.imageData ? `<img class="pzl-chat-image" src="${h(m.imageData)}" alt="Ảnh được gửi trong chat" loading="lazy">`
        : m.audioUrl ? `<audio controls preload="metadata" src="${m.audioUrl}"></audio>`
        : m.audio ? `<audio controls preload="none" src="${m.audio}"></audio>`
        : `<div class="pzl-chat-text">${h(m.text)}</div>`);
      const canRecall = mine && !!m.messageId && !m.recalled;
      return `${divider}<article class="pzl-chat-row${ownClass}">${!mine ? `<div class="pzl-chat-avatar" aria-hidden="true">${h(chatInitial(m.name))}</div>` : ''}<div class="pzl-chat-body">${!mine ? `<div class="pzl-chat-sender">${h(m.name)}</div>` : ''}<div class="pzl-chat-bubble">${body}<div class="pzl-chat-time">${h(chatTimeLabel(m.sentAt))}</div></div>${canRecall ? `<button class="pzl-chat-recall" type="button" data-chat-recall="${h(m.messageId)}">Thu hồi</button>` : ''}</div></article>`;
    }).join('') || '<div class="pzl-chat-empty"><span>👋</span><b>Chưa có tin nhắn</b><small>Hãy gửi lời chào đầu tiên trong sảnh.</small></div>';
    box.scrollTop = box.scrollHeight;
  }
  async function recallChatMessage(messageId) {
    const msg = chats.find(x => x.messageId === messageId);
    if (!msg || msg.from !== me?.id || msg.recalled) return;
    if (!confirm('Thu hồi tin nhắn này với tất cả thành viên trong sảnh?')) return;
    try {
      const result = await rpc('pz_room_send', { p_token: me.token, p_event: 'chat', p_payload: { kind:'recall', targetMessageId:messageId } });
      if (result?.status === 'ok') { await pull(); toast('Đã thu hồi tin nhắn.', 'success'); }
      else toast(result?.status === 'recall_denied' ? 'Không thể thu hồi tin nhắn này.' : 'Chưa thu hồi được tin nhắn.', 'error');
    } catch (e) { toast('Không thu hồi được tin nhắn: ' + (e?.message || 'lỗi kết nối'), 'error'); }
  }
  function renderVoicePreview() {
    const box=$('pzlVoicePreview'); if(!box)return;
    if(!voiceDraftBlob){box.hidden=true;box.innerHTML='';return;}
    if(!voiceDraftUrl)voiceDraftUrl=URL.createObjectURL(voiceDraftBlob);
    box.hidden=false;
    box.innerHTML=`<div class="pzl-voice-preview-card"><b>🎧 Nghe lại tin thoại trước khi gửi</b><audio controls preload="metadata" src="${voiceDraftUrl}"></audio><div><button type="button" data-voice-send class="go">Gửi tin thoại</button><button type="button" data-voice-retake>Ghi lại</button><button type="button" data-voice-cancel class="bad">Hủy</button></div><small>Tin thoại chỉ được gửi sau khi bạn bấm “Gửi tin thoại”.</small></div>`;
  }
  function clearVoiceDraft(){if(voiceDraftUrl){URL.revokeObjectURL(voiceDraftUrl);voiceDraftUrl='';}voiceDraftBlob=null;voiceDraftParts=[];renderVoicePreview();}
  function blobToDataUrl(blob){return new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(String(r.result||''));r.onerror=reject;r.readAsDataURL(blob);});}
  async function sendVoiceDraft(){
    if(!me||!voiceDraftParts.length||chatSending||imMuted())return;
    const parts=voiceDraftParts.filter(x=>x&&x.size>0);if(!parts.length)return toast('Không có dữ liệu ghi âm.','error');
    const voiceId=(window.crypto?.randomUUID?.()||('voice_'+Date.now()+'_'+Math.random().toString(36).slice(2,10)));
    chatSending=true;const btn=$('pzlVoice');if(btn)btn.disabled=true;
    const preview=$('pzlVoicePreview'); if(preview)preview.querySelectorAll('button').forEach(b=>b.disabled=true);
    try{
      for(let i=0;i<parts.length;i++){
        const audio=await blobToDataUrl(parts[i]);
        if(audio.length>450000)throw new Error('Một đoạn ghi âm quá lớn. Hãy ghi lại ở môi trường yên tĩnh hoặc giảm thời lượng mỗi lần.');
        const ok=await post('chat',{kind:'voice_chunk',voiceId,index:i,total:parts.length,mime:voiceMime,audio});
        if(!ok)throw new Error('Máy chủ từ chối một đoạn ghi âm.');
        if(preview){const status=preview.querySelector('small');if(status)status.textContent=`Đang gửi đoạn ${i+1}/${parts.length}…`;}
      }
      const done=await post('chat',{kind:'voice_done',voiceId,total:parts.length,mime:voiceMime});
      if(!done)throw new Error('Không xác nhận được tin thoại hoàn chỉnh.');
      clearVoiceDraft();await pull();toast('Đã gửi tin thoại.','success');
    }catch(e){console.warn('[PeakZone voice send]',e);toast(e?.message||'Không gửi được tin thoại.','error');if(preview)preview.querySelectorAll('button').forEach(b=>b.disabled=false);}
    finally{chatSending=false;if(btn)btn.disabled=imMuted();if(btn)btn.textContent='🎤 Ghi voice';}
  }
  function finishVoiceRecording(){
    if(voiceTimer){clearInterval(voiceTimer);voiceTimer=null;}
    const rec=voiceRecorder; if(!rec)return;
    if(rec.state==='recording')rec.stop();
  }
  async function startVoiceMessage() {
    if (!me || chatSending || imMuted() || voiceRecorder?.state==='recording') return;
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('Trình duyệt này chưa hỗ trợ ghi âm.', 'error');
    clearVoiceDraft();
    try {
      voiceStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceChunks = [];
      voiceRecorder = new MediaRecorder(voiceStream);
      voiceMime=voiceRecorder.mimeType||'audio/webm';
      voiceRecorder.ondataavailable = e => { if (e.data?.size) voiceChunks.push(e.data); };
      voiceRecorder.onerror=()=>toast('Có lỗi trong lúc ghi âm. Hãy thử lại.','error');
      voiceRecorder.onstop = () => {
        try {
          const parts=voiceChunks.filter(x=>x&&x.size>0);
          const blob = new Blob(parts, { type: voiceMime || 'audio/webm' });
          if (!blob.size) {toast('Không thu được âm thanh.','error');return;}
          voiceDraftParts=parts.slice(); voiceDraftBlob=blob; renderVoicePreview();
          if($('pzlVoice'))$('pzlVoice').textContent='🎤 Ghi lại';
        } catch (e) { toast('Không tạo được bản nghe thử.','error'); }
        finally { voiceStream?.getTracks().forEach(t => t.stop()); voiceStream = null; voiceRecorder = null; voiceChunks = []; }
      };
      voiceRecorder.start(2000); // chia thành đoạn nhỏ để gửi; không tự dừng sau 10 giây
      voiceStartedAt=Date.now();
      const btn=$('pzlVoice'); if(btn)btn.textContent='⏹ Dừng ghi âm';
      if(voiceTimer)clearInterval(voiceTimer);
      voiceTimer=setInterval(()=>{const b=$('pzlVoice');if(b&&voiceRecorder?.state==='recording'){const sec=Math.floor((Date.now()-voiceStartedAt)/1000);b.textContent=`⏹ Dừng (${String(Math.floor(sec/60)).padStart(2,'0')}:${String(sec%60).padStart(2,'0')})`; }},500);
    } catch (e) { voiceStream?.getTracks().forEach(t => t.stop()); voiceStream = null; toast('Không mở được micro. Hãy cấp quyền cho trang.', 'error'); }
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
  async function sendChatImage(file) {
    if (!me || chatSending || imMuted()) return;
    const pick = $('pzlImagePick'); if (pick) pick.disabled = true;
    try {
      const payload = await prepareChatImage(file);
      const ok = await sendChatPayload(payload);
      if (ok) toast('Đã gửi ảnh vào Trà đá Vân Trì.', 'success');
      else toast('Chưa gửi được ảnh. Hãy thử lại.', 'error');
    } catch (e) { toast(e?.message || 'Không gửi được ảnh.', 'error'); }
    finally { if (pick) pick.disabled = imMuted(); const input = $('pzlImageFile'); if (input) input.value = ''; }
  }

  async function sendChatPayload(payload) {
    if (chatSending || !me || imMuted()) return false;
    chatSending = true;
    const sendBtn = $('pzlSend'), voiceBtn = $('pzlVoice'), imageBtn = $('pzlImagePick');
    if (sendBtn) sendBtn.disabled = true;
    if (voiceBtn) voiceBtn.disabled = true;
    if (imageBtn) imageBtn.disabled = true;
    try {
      const ok = await post('chat', payload);
      if (ok) await pull();
      return ok;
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
    if (!me) return;
    const inv = $('pzlInvite');
    inv.innerHTML = invite ? `<div class="bar">${h(invite.name)} mời bạn chơi ${KIND[invite.kind]} <button data-answer="yes" class="go">Chơi</button><button data-answer="no">Từ chối</button></div>` : '';
    if (tab !== 'chess' && tab !== 'xiangqi') return;
    const box = $('pzlPane-game');
    if (!game || game.kind !== tab) {
      const foes = (cache[me.room] || []).filter(e => e.id !== me.id && e.online);
      box.innerHTML = `<button type="button" class="pzl-board-back" data-board-menu="1">← Danh mục Phòng cờ</button>` + (game && !game.over ? `<p>Bạn đang có ván ${KIND[game.kind]}. Kết thúc ván đó trước.</p>`
        : `<p>Chọn người để mời chơi ${KIND[tab]}:</p>` + (foes.map(e => `<div class="row"><span>${h(e.name)}</span><button data-invite="${h(e.id)}">Mời</button></div>`).join('') || '<p>Chưa có ai khác trong phòng.</p>'));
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
        cells += `<button type="button" data-sq="${sq}" class="pz-xq-point ${selected ? 'sel' : ''} ${targets.has(sq) ? 'to' : ''}" style="left:${(5.625 + x*11.09375).toFixed(4)}%;top:${(5 + y*10).toFixed(4)}%" ${game.waiting || game.over || game.s.turn !== mine ? 'disabled' : ''} aria-label="Cột ${x+1}, hàng ${y+1}">${glyph ? `<i class="${g.side(p)}">${glyph}</i>` : ''}</button>`;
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
        cells += `<button type="button" data-sq="${sq}" class="${dark ? 'dk' : ''}${sq === pick ? ' sel' : ''}${targets.has(sq) ? ' to' : ''}" ${game.waiting || game.over || game.s.turn !== mine ? 'disabled' : ''}>${glyph ? `<i class="${g.side(p)}">${glyph}</i>` : ''}</button>`;
      }
      boardMarkup = `<div class="board chess">${cells}</div>`;
    }
    const status = game.over ? `${game.over.why}: ${!game.over.winner ? 'hòa' : game.over.winner === mine ? 'bạn thắng 🎉' : 'bạn thua'}`
      : game.waiting ? `Đang chờ ${game.foeName} nhận lời…` : game.s.turn === mine ? (g.inCheck(game.s, mine) ? 'Bạn đang bị chiếu!' : 'Đến lượt bạn') : `Lượt của ${game.foeName}`;
    const turnLabel = game.over ? 'Ván đấu đã kết thúc' : game.s.turn === mine ? 'Lượt của bạn' : `Lượt của ${h(game.foeName)}`;
    box.innerHTML = `<div class="pz-game-head"><div><button type="button" class="pzl-board-back" data-board-menu="1">← Phòng cờ</button><span class="pz-game-kicker">VÂN TRÌ • PHÒNG CỜ</span><h3>${KIND[tab]}</h3><p>Đối thủ: <b>${h(game.foeName)}</b></p></div><button class="pz-game-exit" data-quit="1">${game.over ? 'Ván mới' : 'Xin thua'}</button></div><div class="pz-game-status"><span class="pz-live-dot"></span><b>${h(status)}</b><small>${h(turnLabel)}</small></div><div class="pz-board-frame"><div class="pz-board-caption"><span>Bạn · ${game.white ? 'Quân Trắng/Đỏ' : 'Quân Đen'}</span><span>${h(game.foeName)} · ${game.white ? 'Quân Đen' : 'Quân Trắng/Đỏ'}</span></div>${boardMarkup}</div><p class="pz-game-help">Chạm quân cờ để chọn, sau đó chạm giao điểm muốn đi. Nước đi không hợp lệ sẽ không được chấp nhận.</p>`;
  }

  /* ---------- Gọi mic / video (WebRTC, nối trực tiếp giữa các máy) ---------- */
  let stream = null, connectingCall = false;
  const peers = new Map();   // id -> { pc, ice: [] }
  async function callUp(video) {
    if (stream || connectingCall) return;
    connectingCall = true;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: video ? { facingMode: 'user', width: { ideal: 480 } } : false });
      if (!me) return s.getTracks().forEach(t => t.stop());
      stream = s; if (imMuted()) s.getVideoTracks().forEach(t => { t.enabled = false; }); tile('me', 'Bạn', stream); await signal({ type: 'hello' });
    } catch (e) { toast('Không mở được mic/camera. Hãy cấp quyền cho trang.', 'error'); }
    finally { connectingCall = false; renderCall(); }
  }
  function hangUp() {
    if (stream) { signal({ type: 'bye' }); stream.getTracks().forEach(t => t.stop()); stream = null; }
    [...peers.keys()].forEach(closePeer);
    $('pzlVid-me')?.remove(); renderCall();
  }
  function closePeer(id) { peers.get(id)?.pc.close(); peers.delete(id); $('pzlVid-' + id)?.remove(); }
  function tile(id, name, media) {
    let el = $('pzlVid-' + id);
    if (!el) {
      el = document.createElement('figure'); el.id = 'pzlVid-' + id;
      el.innerHTML = `<video autoplay playsinline></video><figcaption></figcaption>`;
      $('pzlVideos').appendChild(el);
    }
    el.querySelector('video').muted = id === 'me'; el.media = media; el.label = name;
    paint(el);
  }
  function makePeer(id, name) {
    // Reuse peer đang tồn tại để không làm mất signaling state / ICE queue.
    const current = peers.get(id);
    if (current && current.pc.signalingState !== 'closed') return current;

    const pc = new RTCPeerConnection({ iceServers: ICE });
    const peer = { pc, ice: [], offerSent: false };

    pc.onicecandidate = e => {
      if (e.candidate) {
        signal({ type: 'ice', to: id, data: e.candidate.toJSON() });
      }
    };
    pc.ontrack = e => tile(id, name, e.streams[0] || new MediaStream([e.track]));
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed') {
        toast(`Không nối được cuộc gọi với ${name}.`, 'error');
        closePeer(id);
      }
    };

    peers.set(id, peer);
    return peer;
  }

  async function onRtc(m) {
    if (!me || !m || !m.from) return;

    const id = String(m.from).replace(/[^\w-]/g, '');
    if (!id || id === me.id) return; // Bỏ tín hiệu do chính mình gửi.
    if (m.to && m.to !== me.id) return;

    if (m.type === 'bye') return closePeer(id);
    if (!stream) return;

    let peer = peers.get(id);

    if (m.type === 'hello') {
      // Chỉ máy có ID nhỏ hơn chủ động tạo offer.
      if (me.id > id) return;

      peer = peer || makePeer(id, m.name);
      if (peer.offerSent) return;

      const pc = peer.pc;
      stream.getTracks().forEach(t => {
        if (!pc.getSenders().some(sender => sender.track?.kind === t.kind)) {
          pc.addTrack(t, stream);
        }
      });
      ['audio', 'video'].forEach(kind => {
        if (!stream.getTracks().some(t => t.kind === kind) &&
            !pc.getTransceivers().some(t => t.receiver.track.kind === kind)) {
          pc.addTransceiver(kind, { direction: 'recvonly' });
        }
      });

      peer.offerSent = true;
      await pc.setLocalDescription(await pc.createOffer());
      return signal({ type: 'offer', to: id, data: pc.localDescription.toJSON() });
    }

    if (m.type === 'offer') {
      // Máy ID nhỏ hơn giữ vai trò offerer; máy ID lớn hơn trả lời.
      if (me.id < id) return;

      peer = peer || makePeer(id, m.name);
      const pc = peer.pc;
      if (pc.signalingState !== 'stable') return;

      await pc.setRemoteDescription(m.data);
      stream.getTracks().forEach(t => {
        if (!pc.getSenders().some(sender => sender.track?.kind === t.kind)) {
          pc.addTrack(t, stream);
        }
      });
      ['audio', 'video'].forEach(kind => {
        if (!stream.getTracks().some(t => t.kind === kind) &&
            !pc.getTransceivers().some(t => t.receiver.track.kind === kind)) {
          pc.addTransceiver(kind, { direction: 'recvonly' });
        }
      });

      await pc.setLocalDescription(await pc.createAnswer());
      await signal({ type: 'answer', to: id, data: pc.localDescription.toJSON() });
    } else if (m.type === 'answer' && peer) {
      if (peer.pc.signalingState === 'have-local-offer') {
        await peer.pc.setRemoteDescription(m.data);
      }
    } else if (m.type === 'ice') {
      peer = peer || makePeer(id, m.name);
      if (peer.pc.remoteDescription) await peer.pc.addIceCandidate(m.data);
      else peer.ice.push(m.data);
      return;
    }

    // Áp dụng ICE đã đến trước offer/answer sau khi có remote description.
    if (peer?.pc.remoteDescription) {
      for (const candidate of peer.ice.splice(0)) {
        await peer.pc.addIceCandidate(candidate);
      }
    }
  }
  function renderCall() {
    const bar = $('pzlCallBar'); if (!bar) return;
    bar.innerHTML = !stream ? `<button data-call="mic" class="go">🎙️ Gọi mic</button><button data-call="video" class="go">📹 Gọi video</button>`
      : stream.getTracks().map(t => t.kind === 'video' && imMuted() ? '<button disabled>📷 Camera: đã khóa</button>' : `<button data-track="${t.kind}">${t.kind === 'audio' ? '🎙️ Mic' : '📷 Camera'}: ${t.enabled ? 'bật' : 'tắt'}</button>`).join('') + `<button data-call="end" class="bad">Rời cuộc gọi</button>`;
  }

  /* ---------- Màn hình phòng ---------- */
  function show(t) {
    tab = t; pick = -1;
    const isGame = t === 'chess' || t === 'xiangqi';
    const pane = isGame ? 'game' : t;
    const navTab = isGame ? 'boardrooms' : t;
    ['list', 'game', 'chat', 'call', 'boardrooms'].forEach(p => { const el=$('pzlPane-' + p); if(el) el.hidden = p !== pane; });
    document.querySelectorAll('#pzl nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === navTab));
    $('pzlTab-' + navTab)?.classList.remove('new');
    if (t === 'boardrooms') {
      if ($('pzlBoardHub')) $('pzlBoardHub').hidden = false;
      if ($('pzlPublicBoards')) $('pzlPublicBoards').hidden = true;
    }
    renderGames();
  }
  function renderPanel() {
    if (!me || !$('pzl')) return;
    const room = state.rooms.find(r => String(r.code).toUpperCase() === me.room);
    const list = cache[me.room] || [];
    const socialMode = pzSocialOnlySession();
    $('pzlTitle').textContent = socialMode
      ? `🍵 Trà đá Vân Trì · Phòng ${me.room}`
      : `Phòng ${me.room} • ${list.length}/${room?.maxSlots ?? '?'} người`;
    const start = $('pzlStart');
    start.disabled = socialMode;
    start.textContent = socialMode ? '🌙 SẢNH GIAO LƯU · ĐÃ DỪNG XÉ VÉ' : (me.ready ? '⏸ Tạm dừng, rời hàng chờ' : '🎾 BẮT ĐẦU XÉ VÉ');
    start.className = me.ready && !socialMode ? 'start on' : 'start';
    $('pzlHint').textContent = socialMode
      ? '🌙 Đã qua 21:00. Trà đá Vân Trì vẫn mở để chat, voice, gọi mic/video và chơi cờ; điểm danh và ghép trận mới đã dừng.'
      : (me.ready ? 'Bạn đang trong hàng chờ. Hệ thống sẽ tự ghép trận.' : 'Bạn đã điểm danh và có slot. Chưa bấm bắt đầu thì không bị ghép trận.');
    const checkinState = $('pzlCheckinState');
    const checkinSlots = $('pzlCheckinSlots');
    const checkinEdit = $('pzlCheckinEdit');
    if (checkinState) {
      checkinState.textContent = socialMode ? 'ĐÃ ĐÓNG ĐIỂM DANH · SẢNH GIAO LƯU ĐANG MỞ' : 'ĐÃ ĐIỂM DANH THÀNH CÔNG';
      checkinState.className = socialMode ? 'pzl-checkin-state social' : 'pzl-checkin-state';
    }
    if (checkinSlots) checkinSlots.textContent = socialMode ? 'Không nhận lượt điểm danh mới sau 21:00.' : (Array.isArray(me.timeSlots) && me.timeSlots.length ? 'Khung giờ đã chọn: ' + me.timeSlots.join(' · ') : 'Phiên đã điểm danh. Bạn không cần điểm danh lại.');
    if (checkinEdit) { checkinEdit.disabled = socialMode; checkinEdit.textContent = socialMode ? 'Đã đóng sửa giờ' : 'Sửa khung giờ'; }
    const court = room && state.matches.find(m => m.roomId === room.id && [...m.teamA, ...m.teamB].some(id => dg(getPlayer(id)?.phone) === me.phone));
    if (court) $('pzlHint').textContent = `Đến lượt bạn: ra ${court.courtName}!`;
    $('pzlMembers').innerHTML = `<div class="pzl-view"><button type="button" data-member-view="all" class="${memberView === 'all' ? 'on' : ''}">👥 Tất cả</button><button type="button" data-member-view="time" class="${memberView === 'time' ? 'on' : ''}">🕒 Theo khung giờ</button><button type="button" data-member-edit="1">Sửa giờ của tôi</button></div>` + renderMemberRows(list, room, memberView);
    renderGames();
  }
  function build() {
    if ($('pzl')) return;
    const css = document.createElement('style');
    css.textContent = `#pzl{position:fixed;inset:0;z-index:10001;background:#0f172a;color:#e2e8f0;display:flex;flex-direction:column;font-size:14px}#pzl[hidden],#pzl [hidden]{display:none!important}
#pzl>*{width:100%;max-width:560px;margin-inline:auto;box-sizing:border-box;padding-inline:12px}#pzl button{background:#263449;color:#fff;border-radius:10px;padding:8px 12px;font-weight:700;min-height:36px}#pzl button.go{background:#0e7490}#pzl button.bad{background:#be123c}
#pzl .pzl-view{display:flex;gap:8px;margin:8px 0}#pzl .pzl-view button.on{background:#0e7490}#pzl .pzl-time-group{border:1px solid #334155;border-radius:12px;padding:10px;margin:10px 0}#pzl .pzl-time-group h4{font-weight:800;color:#67e8f9;margin-bottom:6px}#pzl .pzl-time-group h4 small{color:#94a3b8;font-weight:500}#pzl .row{justify-content:space-between;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #263449}#pzl .bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;background:#713f12;padding:8px;border-radius:10px;margin:6px 0}#pzl p{margin:6px 0;color:#94a3b8}
#pzl .start{width:100%;background:#65a30d;font-size:18px;padding:14px}#pzl .start.on{background:#475569;font-size:14px}#pzl nav{display:grid;grid-template-columns:repeat(6,1fr);gap:4px;padding-block:6px}#pzl nav button{padding:6px 2px;font-size:11px;line-height:1.3}#pzl nav button.on{background:#0891b2}#pzl nav button.new::after{content:' •';color:#f87171}
#pzl main{flex:1;overflow:auto;padding-bottom:16px}#pzl .board{display:grid;width:min(100%,62vh);margin:8px auto;gap:1px;background:#92400e}#pzl .board.chess{grid-template-columns:repeat(8,1fr)}#pzl .board.xiangqi{grid-template-columns:repeat(9,1fr);width:min(100%,56vh)}
#pzl .board button{aspect-ratio:1;padding:0;min-height:0;min-width:0;border-radius:0;background:#f0d9b5;display:flex;align-items:center;justify-content:center;font-size:min(8vw,36px);line-height:1}#pzl .board button.dk{background:#b58863}#pzl .board.xiangqi button.river{background:#e6c79b}#pzl .board button.sel{background:#facc15}#pzl .board button.to{box-shadow:inset 0 0 0 4px #16a34a}
#pzl .board i{font-style:normal}#pzl .chess i.w{color:#fff;text-shadow:0 0 2px #000,0 0 2px #000}#pzl .chess i.b{color:#111}#pzl .xiangqi i{width:88%;aspect-ratio:1;border-radius:50%;background:#fff7ed;border:2px solid currentColor;display:flex;align-items:center;justify-content:center;font-size:min(6vw,24px);font-weight:700}#pzl .xiangqi i.w{color:#b91c1c}#pzl .xiangqi i.b{color:#111}
#pzlLog{height:45vh;overflow:auto;overflow-wrap:anywhere}#pzlLog p{color:#e2e8f0}#pzlLog audio{display:block;max-width:100%;width:260px;margin-top:6px}#pzlLog p.mine b{color:#67e8f9}#pzl form{display:flex;gap:6px;flex-wrap:wrap}#pzl input{flex:1 1 100%;min-width:0;background:#142238;color:#fff;border:1px solid #475569;border-radius:10px;padding:8px}
#pzlVideos{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin-top:8px}#pzlVideos figure{margin:0;background:#000;border-radius:10px;overflow:hidden}#pzlVideos video{width:100%;aspect-ratio:4/3;object-fit:cover}#pzlVideos figcaption{padding:4px 8px;font-size:12px}#pzlCallBar{display:flex;gap:6px;flex-wrap:wrap}
#toastContainer{z-index:10050!important}
/* Giao diện sảnh chờ sáng theo mẫu Vân Trì */
#pzl{background:linear-gradient(135deg,#eef8f4 0%,#f7f8fb 52%,#fff8ed 100%);color:#172033;font-family:Inter,system-ui,-apple-system,'Segoe UI',sans-serif;font-size:15px}
#pzl>*{max-width:1000px;padding-inline:18px}
#pzl header{min-height:76px;border-bottom:1px solid rgba(100,116,139,.18);display:flex;justify-content:space-between;align-items:center;gap:12px}
#pzl header #pzlTitle{font-size:21px;font-weight:850;color:#172033}
#pzl header button{background:#e7edf7;color:#334155;border:1px solid #d9e1ee;border-radius:13px;padding:10px 16px}
#pzl header button.bad{background:#ef4058;color:white;border:0;box-shadow:0 5px 12px #ef405833}
#pzl #pzlHint{margin:14px 0 12px;padding:12px 14px;border:1px solid #dbe4ec;border-radius:15px;background:rgba(255,255,255,.82);color:#425466;font-size:16px}
#pzl .start{background:linear-gradient(100deg,#5148e5,#5687ee);color:#fff;border:0;border-radius:15px;min-height:60px;padding:15px 20px;font-size:18px;box-shadow:0 7px 16px #536de533}
#pzl .start.on{background:linear-gradient(100deg,#5148e5,#5687ee);font-size:17px;color:#fff}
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
 #pzl header{align-items:flex-start;flex-wrap:wrap;padding-top:calc(12px + env(safe-area-inset-top,0px));padding-bottom:12px}
 #pzl header #pzlTitle{font-size:20px;max-width:100%}
 #pzl header span{display:flex;gap:7px;width:100%}
 #pzl header span button{flex:1}
 #pzl #pzlHint{font-size:15px;padding:12px}
 #pzl .start{font-size:17px;min-height:58px}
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
#pzlVoicePreview{padding:10px 0}#pzlVoicePreview .pzl-voice-preview-card{display:grid;gap:9px;padding:12px;border:1px solid #0e7490;border-radius:12px;background:#0f2438;color:#fff}
#pzlVoicePreview audio{width:100%;max-width:100%}#pzlVoicePreview .pzl-voice-preview-card>div{display:flex;gap:8px;flex-wrap:wrap}
#pzlVoicePreview button{padding:9px 12px;border-radius:9px;font-weight:700}#pzlVoicePreview small{color:#cbd5e1}
/* PEAKZONE chat: familiar messenger layout, clear bubbles and timestamps */
#pzl .pzl-checkin-card{margin:12px 0;padding:15px;background:#fff;border:1px solid #cfe1e8;border-radius:16px;box-shadow:0 5px 18px #164e6310;color:#153247}
#pzl .pzl-checkin-top{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}
#pzl .pzl-checkin-top>b{color:#173d58;font-size:14px;font-weight:900;letter-spacing:.02em}
#pzl .pzl-checkin-guide{margin-top:7px;color:#526577;font-size:12px;line-height:1.5}
#pzl .pzl-chat-group-avatar{background:linear-gradient(135deg,#d9efff,#e8e2ff);color:#1e4f7a;border:1px solid #c8dced}
#pzl .pzl-chat-header-title{min-width:0}
#pzl .pzl-chat-live{padding:5px 8px;border-radius:999px;background:#e2f7ed}
#pzl .pzl-checkin-state{display:inline-flex;align-items:center;border-radius:999px;padding:5px 10px;background:#d9f7e9;color:#08734d;font-size:10px;font-weight:900}
#pzl .pzl-checkin-state.social{background:#e1eaff;color:#244c93}
#pzl .pzl-checkin-slots{margin-top:9px;color:#475569;font-size:13px;line-height:1.55;font-weight:650}
#pzl .pzl-checkin-edit{margin-top:10px;background:#e8f2ff!important;color:#17436f!important;border:1px solid #c6dcf6!important;border-radius:10px!important;padding:8px 12px!important;font-size:12px}
#pzl .pzl-checkin-edit:disabled{opacity:.55;cursor:not-allowed}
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
#pzl .pzl-chat-body{max-width:min(82%,560px);min-width:0;display:flex;flex-direction:column;align-items:flex-start}
#pzl .pzl-chat-row.mine .pzl-chat-body{align-items:flex-end}
#pzl .pzl-chat-sender{margin:0 0 3px 8px;color:#51677d;font-size:10px;font-weight:900}
#pzl .pzl-chat-bubble{max-width:100%;padding:8px 10px 5px;border-radius:14px 14px 14px 4px;background:#fff;color:#1c2d3d;box-shadow:0 1px 2px #20384b16;border:1px solid #e0e8ef;overflow-wrap:anywhere}
#pzl .pzl-chat-row.mine .pzl-chat-bubble{background:#d9fdd3;border-color:#c5edbd;border-radius:14px 14px 4px 14px}
#pzl .pzl-chat-text{white-space:pre-wrap;font-size:13px;line-height:1.45;color:#172b3b}
#pzl .pzl-chat-time{margin-top:4px;text-align:right;color:#76899a;font-size:9px;font-weight:650}
#pzl .pzl-chat-bubble audio{display:block;width:min(260px,68vw);max-width:100%;margin:1px 0 3px}
#pzl .pzl-chat-image{display:block;width:auto;max-width:min(100%,340px);max-height:340px;object-fit:contain;border-radius:10px;margin:2px 0 4px;background:#e5edf3}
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
@media(max-width:640px){#pzl #pzlPane-chat{border-radius:12px}#pzlLog{padding:10px 8px}#pzl .pzl-chat-body{max-width:86%}#pzl .pzl-chat-header{padding:9px 10px}}
#toastContainer{z-index:10050!important}`;
    document.head.appendChild(css);
    const el = document.createElement('div'); el.id = 'pzl';
    el.innerHTML = `<header class="row" style="padding-top:calc(8px + env(safe-area-inset-top,0px))"><b id="pzlTitle"></b><span><button type="button" data-do="hide">Thu nhỏ</button> <button type="button" data-do="leave" class="bad">Thoát phòng</button></span></header>
<div><p id="pzlHint"></p><button type="button" id="pzlStart" data-do="start" class="start"></button><div id="pzlInvite"></div></div>
<nav>${[['list', '🎟️ Điểm danh'], ['boardrooms', '♟ Phòng cờ'], ['chat', '💬 Chat'], ['call', '📹 Mic/Video']].map(([k, l]) => `<button type="button" id="pzlTab-${k}" data-tab="${k}">${l}</button>`).join('')}</nav>
<main><section id="pzlPane-list">${RULES}<div class="pzl-checkin-card"><div class="pzl-checkin-top"><b>🎟️ ĐIỂM DANH · SẢNH CHỜ XÉ VÉ</b><span id="pzlCheckinState" class="pzl-checkin-state">ĐANG KIỂM TRA…</span></div><div class="pzl-checkin-guide">Điểm danh một lần để vào sảnh chờ. Nếu cần thay đổi giờ chơi, chọn “Sửa khung giờ của tôi” bên dưới.</div><div id="pzlCheckinSlots" class="pzl-checkin-slots">Đang tải trạng thái điểm danh…</div><button type="button" id="pzlCheckinEdit" data-member-edit="1" class="pzl-checkin-edit">Sửa khung giờ của tôi</button></div><div id="pzlMembers"></div></section><section id="pzlPane-boardrooms" hidden>
<div id="pzlBoardHub" class="pzl-board-hub">
<button type="button" class="pzl-board-option primary" data-board-open="chess"><strong>♟ Cờ vua</strong><small>Chơi cờ vua với thành viên trong sảnh</small></button>
<button type="button" class="pzl-board-option primary" data-board-open="xiangqi"><strong>帥 Cờ tướng</strong><small>Chơi cờ tướng với thành viên trong sảnh</small></button>
<button type="button" class="pzl-board-option" data-board-open="public"><strong>🌐 Phòng cờ công khai</strong><small>Tạo phòng, nhập mã và xin vào phòng</small></button>
</div>
<div id="pzlPublicBoards" hidden><button type="button" class="pzl-board-back" data-board-back="hub">← Danh mục Phòng cờ</button><div id="pzlPublicBoardsMount"></div></div>
</section><section id="pzlPane-game" hidden></section><section id="pzlPane-chat" hidden><div class="pzl-chat-header"><div class="pzl-chat-header-icon pzl-chat-group-avatar">👥</div><div class="pzl-chat-header-title"><b>🍵 Trà đá Vân Trì</b><small id="pzlChatSubtitle">Trò chuyện cùng thành viên · Phòng ${h(me?.room || '')}</small></div><span class="pzl-chat-live" id="pzlChatLive">Đang kết nối</span></div><div id="pzlLog" aria-live="polite"></div><div id="pzlVoicePreview" hidden></div><form id="pzlForm"><button id="pzlImagePick" class="pzl-chat-tool" type="button" data-chat-image-pick aria-label="Gửi ảnh" title="Gửi ảnh">🖼</button><input id="pzlImageFile" type="file" accept="image/*" hidden><button id="pzlVoice" class="pzl-chat-tool" type="button" aria-label="Ghi tin nhắn thoại">🎙</button><input id="pzlText" maxlength="500" placeholder="Nhập tin nhắn…" autocomplete="off"><button id="pzlSend" class="pzl-chat-send" type="submit" aria-label="Gửi tin nhắn">➤</button></form></section>
<section id="pzlPane-call" hidden><div id="pzlCallBar"></div><div id="pzlVideos"></div><p>Cuộc gọi chung cả phòng, nên dùng cho tối đa khoảng 6 người.</p></section></main>`;
    document.body.appendChild(el);
    el.addEventListener('click', ev => {
      const b = ev.target.closest('button'); if (!b || !me) return;
      const d = b.dataset;
      if (d.tab) show(d.tab);
      else if (d.chatImagePick !== undefined) $('pzlImageFile')?.click();
      else if (b.dataset.voiceSend!==undefined) sendVoiceDraft();
      else if (b.dataset.voiceRetake!==undefined) { clearVoiceDraft(); startVoiceMessage(); }
      else if (b.dataset.voiceCancel!==undefined) { clearVoiceDraft(); if($('pzlVoice'))$('pzlVoice').textContent='🎙'; }
      else if (d.chatRecall) recallChatMessage(d.chatRecall);
      else if (d.boardOpen === 'chess' || d.boardOpen === 'xiangqi') show(d.boardOpen);
      else if (d.boardOpen === 'public') {
        $('pzlBoardHub').hidden = true; $('pzlPublicBoards').hidden = false;
        try { window.PZBoardRooms?.mount?.($('pzlPublicBoardsMount')); } catch (e) { console.warn('[PeakZone board rooms]', e); }
      }
      else if (d.boardBack || d.boardMenu) show('boardrooms');
      else if (d.memberView) { memberView = d.memberView; renderPanel(); }
      else if (d.memberEdit) editMyTimeSlots();
      else if (d.ownerView) { ownerView = d.ownerView; renderOwner(); }
      else if (d.do === 'hide') el.hidden = true;
      else if (d.do === 'leave') leave();
      else if (d.do === 'start') setReady(!me.ready);
      else if (d.call === 'end') hangUp();
      else if (d.call) callUp(d.call === 'video');
      else if (d.track) { stream.getTracks().filter(t => t.kind === d.track).forEach(t => { t.enabled = !t.enabled; }); renderCall(); }
      else gameClick(b);
    });
    $('pzlForm').addEventListener('submit', async ev => {
      ev.preventDefault();
      const input = $('pzlText'), text = input.value.trim(); if (!text || !me || chatSending) return;
      try { if (await sendChatPayload({ kind: 'text', text })) input.value = ''; }
      catch (e) { toast('Chưa gửi được tin nhắn.', 'error'); fail(e); }
    });
    $('pzlImageFile').addEventListener('change', async ev => {
      const file = ev.target.files?.[0]; if (file) await sendChatImage(file);
    });
    $('pzlVoice').addEventListener('click', () => {
      if (voiceRecorder?.state === 'recording') finishVoiceRecording();
      else if (!voiceDraftBlob) startVoiceMessage();
    });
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
      #pzlOwnerLobbyHub .pzol-open{background:#0f766e;color:#fff;border:1px solid #5eead4;border-radius:10px;padding:10px 13px;font-weight:900;font-size:12px}
      #pzlOwnerLobbyHub .pzol-open:hover{background:#0d9488}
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
      const online = list.filter(e => e.online === true || e.online === 1 || e.online === 'true' || e.online === 't');
      const waiting = list.filter(e => (e.ready === true || e.ready === 1 || e.ready === 'true' || e.ready === 't') &&
        (e.online === true || e.online === 1 || e.online === 'true' || e.online === 't'));
      const queue = typeof window.PZLobbyDisplayWaitingPlayers === 'function'
        ? window.PZLobbyDisplayWaitingPlayers(code) : [];
      const matches = (state.matches || []).filter(m => String(m.roomId || '') === String(r.id));
      const loaded = ownerCacheLoaded.has(code);
      return { r, code, list, online, waiting, queue, matches, loaded };
    });
    const totalMembers = summaries.reduce((n, x) => n + x.list.length, 0);
    const totalOnline = summaries.reduce((n, x) => n + x.online.length, 0);
    const totalWaiting = summaries.reduce((n, x) => n + x.queue.length, 0);
    const totalMatches = summaries.reduce((n, x) => n + x.matches.length, 0);
    const cards = summaries.map(x => {
      const r = x.r;
      const queueRows = x.queue.slice(0, 7).map((p, i) => `<div class="pzol-person"><span class="pzol-num">${i+1}</span><span>${h(p.name || 'Khách')}</span><b style="margin-left:auto;color:#86efac;font-size:10px">ĐANG CHỜ</b></div>`).join('');
      const loadedNote = x.loaded ? '' : '<p class="pzol-empty">Đang đồng bộ dữ liệu sảnh từ máy chủ…</p>';
      const emptyNote = x.loaded && !x.queue.length ? '<p class="pzol-empty">Chưa có khách trong hàng chờ ghép trận.</p>' : '';
      const venue = Array.isArray(r.courts) && r.courts.length ? r.courts.join(', ') : (r.courtName || 'Chưa gán sân');
      return `<article class="pzol-room"><div class="pzol-room-top"><div><h3>${h(r.name || 'Phòng xé vé')}</h3><span class="pzol-code">${h(x.code || 'CHƯA CÓ MÃ')}</span></div><span class="pzol-state ${r.locked ? 'locked' : ''}">${r.locked ? 'ĐANG KHÓA' : 'ĐANG MỞ'}</span></div><p style="color:#c2d1df;font-size:11px;margin-top:8px">🎾 ${h(venue)} · ${x.list.length}/${h(r.maxSlots ?? '—')} khách đã đăng ký</p><div class="pzol-metrics"><div class="pzol-metric"><b>${x.online.length}</b><span>Trực tuyến</span></div><div class="pzol-metric"><b>${x.queue.length}</b><span>Chờ ghép trận</span></div><div class="pzol-metric"><b>${x.matches.length}</b><span>Trận đang đấu</span></div></div><div class="pzol-queue"><div class="pzol-queue-title">⏳ HÀNG CHỜ GHÉP TRẬN</div>${queueRows || emptyNote || loadedNote}</div><div class="pzol-foot"><span style="color:#b8c9d8;font-size:10px">${x.loaded ? 'Đã đồng bộ trực tiếp' : 'Chưa tải dữ liệu'}</span><button type="button" class="pzol-open" data-owner-hub-room="${h(r.id)}">MỞ SẢNH PHÒNG NÀY →</button></div></article>`;
    }).join('');
    modal.innerHTML = `<div class="pzol-shell"><header class="pzol-head"><div><div class="pzol-title">⏳ SẢNH CHỜ – TẤT CẢ PHÒNG</div><div class="pzol-sub">Theo dõi hàng chờ và hoạt động từng phòng trên cùng một màn hình.</div></div><div style="display:flex;gap:7px;align-items:center"><button type="button" class="pzol-refresh" data-owner-hub-refresh>↻ Làm mới</button><button type="button" class="pzol-close" data-owner-hub-close>Đóng ✕</button></div></header><section class="pzol-summary"><div class="pzol-kpi"><b>${rooms.length}</b><span>Phòng xé vé</span></div><div class="pzol-kpi"><b>${totalMembers}</b><span>Đã điểm danh</span></div><div class="pzol-kpi"><b>${totalOnline}</b><span>Đang trực tuyến</span></div><div class="pzol-kpi"><b>${totalWaiting}</b><span>Đang chờ ghép trận</span></div></section><section class="pzol-grid">${cards || '<div class="pzol-empty">Chưa có phòng xé vé. Hãy tạo phòng trước khi sử dụng sảnh chờ.</div>'}</section><p class="pzol-note">Dữ liệu từng phòng được lấy từ cùng danh sách sảnh Supabase hiện tại. Chọn “Mở sảnh phòng này” để đi vào màn hình hàng chờ và điều phối chi tiết của phòng.</p></div>`;
    modal.onclick = async ev => {
      const button = ev.target.closest('button');
      if (!button) { if (ev.target === modal) closeOwnerLobbyDashboard(); return; }
      if (button.hasAttribute('data-owner-hub-close')) return closeOwnerLobbyDashboard();
      if (button.hasAttribute('data-owner-hub-room')) return openOwnerRoom(button.getAttribute('data-owner-hub-room'));
      if (button.hasAttribute('data-owner-hub-refresh')) {
        button.disabled = true; button.textContent = 'Đang tải…';
        try { await refreshOwnerLobbyDashboard(); } catch (e) { fail(e); }
        if (ownerHubOpen) renderOwnerLobbyDashboard();
      }
    };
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
    if (session?.role === 'admin') return openOwnerLobbyDashboard();
    if (session?.role !== 'guest') return false;
    if (!me) { blockedSession = ''; await join(); }
    if (me && $('pzl')) { $('pzl').hidden = false; return true; }
    toast(problem || 'Chưa vào được sảnh chờ. Hãy kiểm tra lại phiên đăng nhập và mã phòng.', 'error');
    return false;
  }
  window.PZLobbyOpen = openLobby;
  fab.onclick = openLobby;
  document.body.appendChild(fab);
  setInterval(() => { fab.hidden = session?.role !== 'admin' || !!($('pzl') && !$('pzl').hidden); }, 500);

  /* ---------- Nhịp ---------- */
  let n = 0, running = false;
  window.addEventListener('beforeunload', () => { ownerHubOpen = false; });
  setInterval(async () => {
    n++;
    if (running || !sbClient || document.body.classList.contains('pz-no-lobby')) return;
    running = true;
    try {
      if (session?.role === 'guest') { if (!me || n % 3 === 0) await guestTick(); }
      else { if (me) drop(false); if (n % 3 === 0) await ownerTick(); }
    } catch (e) { fail(e); } finally { running = false; }
  }, 1500);
  setInterval(() => { if (me && sbClient) pull(); }, 1000);
  // Mở lại màn hình / có mạng lại: cập nhật ngay, không đợi vòng lặp.
  const wake = () => { if (!document.hidden && me && sbClient && session?.role === 'guest') guestTick().catch(fail); };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('online', wake);
  window.addEventListener('pagehide', hangUp);   // đóng trang: rời cuộc gọi, slot vẫn được giữ
})();
