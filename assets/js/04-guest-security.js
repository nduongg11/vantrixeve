// ==================== GUEST CHECK-IN & SECURITY MODULE ====================

function sanitizeUrlSecrets() {
    if (location.search.includes('phone') || location.search.includes('otp')) {
        history.replaceState({}, document.title, location.pathname);
    }
}

function getCurrentCourtCode() {
    return (typeof state !== 'undefined' && state?.settings?.courtCode)
        ? String(state.settings.courtCode).trim().toUpperCase()
        : (document.getElementById('loginCourtCode')?.value || '').trim().toUpperCase();
}

// 1. Nạp cấu hình Guest Check-in cho Chủ sân
async function loadGuestConfigUI() {
    if (typeof sbClient === 'undefined' || !sbClient) return;
    const cc = getCurrentCourtCode();
    if (!cc) return;

    const { data, error } = await sbClient
        .from('guest_configs')
        .select('*')
        .eq('court_code', cc)
        .maybeSingle();

    if (error) return;
    const cfg = data || {
        enable_guest_checkin: true,
        enable_new_athlete_reg: true,
        enable_match_reg: false,
        enable_public_rank: false,
        enable_public_nh: false,
        session_ttl_minutes: 180
    };

    const setChecked = (id, val) => { const el = document.getElementById(id); if (el) el.checked = !!val; };
    setChecked('setGuestCheckinEnabled', cfg.enable_guest_checkin);
    setChecked('setGuestNewAthleteEnabled', cfg.enable_new_athlete_reg);
    setChecked('setGuestMatchRegEnabled', cfg.enable_match_reg);
    setChecked('setGuestPublicRankEnabled', cfg.enable_public_rank);
    setChecked('setGuestPublicNhEnabled', cfg.enable_public_nh);

    const ttlEl = document.getElementById('setGuestSessionTtl');
    if (ttlEl) ttlEl.value = cfg.session_ttl_minutes || 180;
}

// 2. Lưu cấu hình Guest Check-in lên Supabase
async function saveGuestConfig() {
    if (typeof sbClient === 'undefined' || !sbClient) {
        if (typeof toast === 'function') toast('Chưa kết nối Supabase!', 'error');
        return;
    }
    const cc = getCurrentCourtCode();
    if (!cc) {
        if (typeof toast === 'function') toast('Không xác định được mã sân!', 'error');
        return;
    }

    const payload = {
        court_code: cc,
        enable_guest_checkin: !!document.getElementById('setGuestCheckinEnabled')?.checked,
        enable_new_athlete_reg: !!document.getElementById('setGuestNewAthleteEnabled')?.checked,
        enable_match_reg: !!document.getElementById('setGuestMatchRegEnabled')?.checked,
        enable_public_rank: !!document.getElementById('setGuestPublicRankEnabled')?.checked,
        enable_public_nh: !!document.getElementById('setGuestPublicNhEnabled')?.checked,
        session_ttl_minutes: Math.max(15, Math.min(1440, parseInt(document.getElementById('setGuestSessionTtl')?.value || '180', 10))),
        updated_at: new Date().toISOString()
    };

    const { error } = await sbClient
        .from('guest_configs')
        .upsert(payload, { onConflict: 'court_code' });

    if (error) {
        if (typeof toast === 'function') toast('Lưu cấu hình thất bại: ' + error.message, 'error');
    } else {
        if (typeof toast === 'function') toast('Đã lưu cấu hình Guest Check-in!', 'success');
    }
}

// 3. Tải danh sách phiên khách đang hoạt động
async function loadActiveGuestSessions() {
    const box = document.getElementById('activeGuestSessionsList');
    if (!box) return;
    if (typeof sbClient === 'undefined' || !sbClient) {
        box.textContent = 'Chưa kết nối Supabase.';
        return;
    }

    if (typeof window.pzOwnerApi !== 'function') {
        box.textContent = 'Chưa tải được xác thực chủ sân. Vui lòng tải lại trang.';
        return;
    }
    try {
        const result = await window.pzOwnerApi({ action: 'guest_sessions_list' });
        const data = result.sessions || [];
        if (!data.length) {
            box.textContent = 'Chưa có phiên khách nào đang hoạt động.';
            return;
        }
        const safe = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
        const expiryLabel = value => !value ? 'Không xác định' : String(value).toLowerCase() === 'infinity' ? 'Không giới hạn (đang giữ lượt)' : new Date(value).toLocaleString('vi-VN');
        box.innerHTML = data.map(s => `
            <div class="flex items-center justify-between gap-2 bg-[#0f172a] px-2.5 py-1.5 rounded-lg border border-[#40516a]">
                <div>
                    <div class="text-slate-200 font-medium">Phòng: ${safe(s.room_code)}</div>
                    <div class="text-[10px] text-slate-400">Hết hạn: ${safe(expiryLabel(s.expires_at))} • Tạo lúc: ${new Date(s.created_at).toLocaleString('vi-VN')}</div>
                </div>
                <button type="button" onclick="revokeGuestSession('${safe(s.id)}')" class="px-2 py-1 rounded bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 text-[10px]">Thu hồi</button>
            </div>
        `).join('');
    } catch (error) {
        box.textContent = 'Không thể tải danh sách phiên: ' + (error?.message || error);
    }
}

// 4. Thu hồi phiên khách ngay lập tức qua Edge Function có xác minh token chủ sân.
async function revokeGuestSession(sessionId) {
    if (typeof window.pzOwnerApi !== 'function') return;
    try {
        const result = await window.pzOwnerApi({ action: 'guest_session_revoke', session_id: sessionId });
        if (typeof toast === 'function') toast(result.revoked ? 'Đã thu hồi phiên khách.' : 'Phiên không còn hoạt động hoặc không tồn tại.', result.revoked ? 'success' : 'info');
        await loadActiveGuestSessions();
    } catch (error) {
        if (typeof toast === 'function') toast('Thu hồi thất bại: ' + (error?.message || error), 'error');
    }
}

// 5. Áp dụng quyền hạn chặt chẽ cho Guest
function applyGuestPermissions(cfg) {
    if (typeof isGuest === 'function' && !isGuest()) return;
    document.body.classList.add('pz-guest-mode');
    ['nav-dashboard', 'nav-courts', 'nav-athletes', 'nav-inventory', 'nav-bizGroup', 'navSystemGroup', 'nav-billing', 'nav-settlement', 'guestConfigSection'].forEach(id => {
        document.getElementById(id)?.classList.add('hidden');
    });
    document.getElementById('nav-rank')?.classList.toggle('hidden', !cfg?.enable_public_rank);
    document.getElementById('nav-water')?.classList.toggle('hidden', !cfg?.enable_public_nh);
    document.getElementById('nav-rooms')?.classList.remove('hidden');
    renderGuestHomeCard();
    if (typeof renderPeakZoneMobileDock === 'function') renderPeakZoneMobileDock();
    document.getElementById('guestConfigSection')?.classList.add('hidden');
    document.querySelectorAll('section, div, details, fieldset').forEach(el => {
        if (el.children.length < 15 && el.textContent && el.textContent.includes('Quản trị cấu hình Guest Check-in')) {
            el.style.display = 'none';
            el.setAttribute('data-pz-guest-hidden', '1');
        }
    });
}

function maskPhonePartial(phone) {
    const d = String(phone || '').replace(/\D/g, '');
    if (d.length < 7) return phone || 'Chưa cập nhật';
    return d.slice(0, 3) + '****' + d.slice(-3);
}

// Bộ lọc thời gian của BXH trang khách (mặc định: hôm nay)
window.gRankTime = window.gRankTime || { mode: 'day', value: '' };
function gRankRange() {
    const t = window.gRankTime, today = dayKeyOf(Date.now());
    if (t.mode === 'all') return { all: true, from: '0000-00-00', to: '9999-99-99' };
    const len = { day: 10, month: 7, year: 4 }[t.mode];
    const v = t.value || today.slice(0, len);
    if (t.mode === 'day') return { from: v, to: v, value: v };
    if (t.mode === 'month') return { from: v + '-01', to: v + '-31', month: v, value: v };
    return { from: v + '-01-01', to: v + '-12-31', value: v };
}
function setGuestRankTime(mode, value) {
    window.gRankTime = { mode, value: value || '' };
    // giữ lại các bộ lọc khác khi vẽ lại
    const ids = ['gRankSearch', 'gRankMetric', 'gRankMinMatches', 'gRankMinWinRate', 'gRankMinWins'];
    const kept = ids.map(id => document.getElementById(id)?.value);
    const active = !!document.getElementById('gRankOnlyActive')?.checked;
    window.renderGuestHomeCard();
    ids.forEach((id, i) => { const el = document.getElementById(id); if (el && kept[i] != null) el.value = kept[i]; });
    const box = document.getElementById('gRankOnlyActive'); if (box) box.checked = active;
    filterGuestRankTable();
}

function renderGuestHomeCard() {
    if (typeof isGuest === 'function' && !isGuest()) return;
    const s = window.session || {};
    const cfg = s.guestConfig || {};
    const st = (typeof state !== 'undefined' && state) ? state : {};

    // ===== Dữ liệu THẬT từ state của app (players / matches / logs / lbCompute) =====
    const digitsOf = v => String(v || '').replace(/\D/g, '');
    const rooms = Array.isArray(st.rooms) ? st.rooms : [];
    const currentRoom = rooms.find(r => r.id === s.roomId || r.code === s.roomCode) || {};
    const restrictRoom = (st.settings && st.settings.guestRankScope === 'room') ? (s.roomId || currentRoom.id || '') : '';
    const inScope = rid => !restrictRoom || rid === restrictRoom;
    const allPlayers = Array.isArray(st.players) ? st.players : [];
    const pById = {}; allPlayers.forEach(p => { pById[p.id] = p; });
    const nameOf = id => (pById[id] && pById[id].name) || '?';
    const teamName = ids => esc((ids || []).map(nameOf).join(' & '));
    const athletes = allPlayers.filter(p => p.approved !== false && inScope(p.roomId));

    // Hồ sơ của khách theo SĐT (ưu tiên đúng phòng)
    const phoneDigits = digitsOf(s.phone);
    const myAthlete = allPlayers.find(p => digitsOf(p.phone) === phoneDigits && p.roomId === currentRoom.id)
        || allPlayers.find(p => digitsOf(p.phone) === phoneDigits) || null;
    const myName = esc(myAthlete ? myAthlete.name : (s.name || 'Khách'));
    const myPending = !!(myAthlete && myAthlete.approved === false);

    // Bảng xếp hạng / thống kê: dùng đúng công thức của tab Bảng xếp hạng
    let lbRows = [], lbTitles = [], periodRows = [];
    const rankRange = gRankRange(), rankMode = window.gRankTime.mode;
    try {
        const lb = lbCompute(st, { range: { all: true, from: '0000-00-00', to: '9999-99-99' }, restrictRoomId: restrictRoom });
        lbRows = lb.rows || [];
        const period = lbCompute(st, { range: rankRange, restrictRoomId: restrictRoom });
        periodRows = period.rows || []; lbTitles = period.titles || [];
    } catch (e) { console.warn('[PeakZone] guest lbCompute', e); }
    const rowByKey = {}; lbRows.forEach(r => { rowByKey[r.k] = r; });
    const myRow = myAthlete ? (rowByKey[playerKey(myAthlete)] || null) : null;
    const myStat = myRow
        ? { total: myRow.gm, wins: myRow.gw, losses: myRow.gl, hup: myRow.hupQty, nop: myRow.nopQty, net: myRow.net }
        : { total: 0, wins: 0, losses: 0, hup: 0, nop: 0, net: 0 };

    // Trận đang đánh (state.matches chỉ chứa trận đang diễn ra)
    const busy = new Set();
    (st.matches || []).forEach(m => [...(m.teamA || []), ...(m.teamB || [])].forEach(id => busy.add(id)));
    const scoreStr = sc => (sc && Number.isFinite(Number(sc.a)) && Number.isFinite(Number(sc.b))) ? `${sc.a} - ${sc.b}` : '';
    const liveMatches = (st.matches || []).filter(m => inScope(m.roomId)).map(m => ({
        id: m.id, raw: m, court: esc(m.courtName || '-'), teamA: teamName(m.teamA), teamB: teamName(m.teamB), score: scoreStr(m.score),
        mine: !!(myAthlete && [...(m.teamA || []), ...(m.teamB || [])].includes(myAthlete.id))
    }));
    // Hàng chờ dùng danh sách lobby chung trên Supabase. Không lấy mọi VĐV
    // trong state cục bộ vì mỗi điện thoại có thể chưa nhận bản state của máy kia.
    // Hàng chờ dùng danh sách lobby chung trên Supabase làm nguồn chính.
    const lobbyWaiting = typeof window.PZLobbyWaitingPlayers === 'function'
        ? window.PZLobbyWaitingPlayers(s.roomCode || currentRoom.code || '') : [];
    const waitingByKey = new Map();
    const waitKeyOf = p => {
        const d = digitsOf(p && p.phone);
        return d ? ('phone:' + d) : ('id:' + String(p && p.id));
    };
    // Người được thêm thủ công chỉ vào hàng chờ khi chủ sân đánh dấu sẵn sàng.
  // Lấy toàn bộ VĐV đã duyệt, chưa rời phòng và đã bấm bắt đầu xé vé (hoặc chủ sân bật sẵn sàng)
    athletes.filter(p => !busy.has(p.id) && !p.left && (p.ticketStartedAt > 0 || p.manualReady === true))
        .forEach(p => waitingByKey.set(waitKeyOf(p), p));
    // Ghi đè bằng dữ liệu lobby mới nhất từ Supabase (nếu trùng SĐT/ID)
    lobbyWaiting.filter(p => !busy.has(p.id) && !p.left)
        .forEach(p => waitingByKey.set(waitKeyOf(p), p));
    const waitingPlayers = [...waitingByKey.values()].sort((x, y) => (x.lastFinishedAt || 0) - (y.lastFinishedAt || 0));
    const upcomingMatches = waitingPlayers;

    // Trận đã hoàn thành lấy từ nhật ký (logs kind = match)
    const matchLogs = (st.logs || []).filter(l => l.kind === 'match' && !l.undone && !l.cancelled && inScope(l.roomId))
        .sort((x, y) => (Number(y.ts) || 0) - (Number(x.ts) || 0));
    const todayKey = dayKeyOf(Date.now());
    const logToItem = (l, extra) => {
        const sc = l.score ? (l.winTeam === 'B' ? { a: l.score.b, b: l.score.a } : l.score) : null; // điểm đội thắng đứng trước
        return Object.assign({
            court: '', teamA: esc((l.winNames || []).join(' & ')) + ' 🏆', teamB: esc((l.loseNames || []).join(' & ')),
            score: scoreStr(sc) || (l.time ? esc(l.time) : '')
        }, extra || {});
    };
    const doneMatches = matchLogs.filter(l => (l.day || (l.ts ? dayKeyOf(l.ts) : '')) === todayKey).map(l => logToItem(l));
    const myHistory = myAthlete ? matchLogs.filter(l => (l.winIds || []).includes(myAthlete.id) || (l.loseIds || []).includes(myAthlete.id))
        .map(l => {
            const won = (l.winIds || []).includes(myAthlete.id);
            return logToItem(l, { _badge: won ? 'Thắng' : 'Thua', _cls: won ? 'bg-emerald-500/20 text-emerald-300' : 'bg-rose-500/20 text-rose-300' });
        }) : [];
    const myTodayLogs = myAthlete ? matchLogs.filter(l => (l.day || (l.ts ? dayKeyOf(l.ts) : '')) === todayKey && ((l.winIds || []).includes(myAthlete.id) || (l.loseIds || []).includes(myAthlete.id))) : [];
    const todayWins = myTodayLogs.filter(l => (l.winIds || []).includes(myAthlete.id)).length;
    const todayLosses = myTodayLogs.length - todayWins;
    const todayHup = myTodayLogs.filter(l => (l.winIds || []).includes(myAthlete.id)).reduce((a,l) => a + num(l.qty), 0);
    const todayNop = myTodayLogs.filter(l => (l.loseIds || []).includes(myAthlete.id)).reduce((a,l) => a + num(l.qty), 0);
    let todayRating = { singles: 0, doubles: 0 };
    if (myAthlete) {
        try {
            const g = loadGlobalAthletesStore()[playerKey(myAthlete)] || {};
            (g.duprHistory || []).filter(h => h.day === todayKey).forEach(h => { if (h.mode === 'singles' || h.mode === 'doubles') todayRating[h.mode] += num(h.delta); });
        } catch (e) {}
    }

    // Tạo hoặc lấy container
    let box = document.getElementById('guestHomeCard');
    if (!box) {
        box = document.createElement('div');
        box.id = 'guestHomeCard';
        box.className = 'pz-guest-app text-slate-200 space-y-4';
        const main = document.querySelector('main') || document.body;
        main.prepend(box);
    }

    const todayStr = new Date().toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
    const roomStatus = currentRoom.status || 'Đang hoạt động';
    const allowRank = cfg.enable_public_rank !== false;
    const allowNH = cfg.enable_public_nh !== false;
    const allowMatchReg = cfg.enable_match_reg !== false;

    // 2. Danh sách thẻ chức năng theo quyền hệ thống
    const featureCards = [
        { id: 'matches', icon: '⚡', title: 'Trận đấu hôm nay', show: true, target: 'gSecLive' },
        { id: 'reg', icon: '📝', title: 'Đăng ký thi đấu', show: allowMatchReg, target: 'gSecRegister' },
        { id: 'rank', icon: '🏆', title: 'Bảng xếp hạng', show: allowRank, target: 'gSecRank' },
        { id: 'players', icon: '👥', title: 'Danh sách người chơi', show: athletes.length > 0, target: 'gSecProfile' },
        { id: 'history', icon: '🕘', title: 'Lịch sử thi đấu', show: true, target: 'gSecLive' },
        { id: 'nh', icon: '💰', title: 'Sổ Nộp & Húp', show: allowNH, target: 'gSecRank' },
        { id: 'profile', icon: '📊', title: 'Thống kê cá nhân', show: true, target: 'gSecProfile' }
    ].filter(c => c.show);

    const fmtMoney = v => (Number(v) || 0).toLocaleString('vi-VN') + ' chai'; // đơn vị Nộp/Húp của app là chai (phần nước)

    const renderMatchItem = (m, badgeClass, badgeText) => `
        <div class="p-3 rounded-xl bg-slate-900/80 border border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
                <div class="flex items-center gap-2 text-xs">
                    <span class="px-2 py-0.5 rounded-full font-semibold ${badgeClass}">${badgeText}</span>
                    ${m.court ? `<span class="text-slate-400">Sân: <b class="text-slate-200">${m.court}</b></span>` : ""}
                </div>
                <div class="text-sm font-bold text-white mt-1">${m.teamA || m.playerA || 'Đội A'} <span class="text-slate-500 font-normal">vs</span> ${m.teamB || m.playerB || 'Đội B'}</div>
            </div>
            <div class="text-lg font-extrabold text-cyan-300 tracking-wider">${m.score || ''}</div>
        </div>
    `;

    // Bảng xếp hạng: VĐV có dữ liệu + người chơi đã được duyệt nhưng chưa đánh trận nào
    // Biệt danh vui: ẩn các danh hiệu theo chai nước khi chủ sân tắt Nộp & Húp
    const funTitles = lbTitles.filter(t => allowNH || t.tab !== 'nh');
    const titlesOf = k => funTitles.filter(t => t.holder && t.holder.k === k).map(t => `${t.icon} ${t.label}`);
    const rankRows = periodRows.map(r => ({ titles: titlesOf(r.k), name: esc(r.n), total: r.gm, wins: r.gw, losses: r.gl, hup: r.hupQty, nop: r.nopQty, net: r.net }));
    const rankSeen = new Set(periodRows.map(r => r.k));
    athletes.forEach(p => { if (!rankSeen.has(playerKey(p))) { rankSeen.add(playerKey(p)); rankRows.push({ name: esc(p.name), total: 0, wins: 0, losses: 0, hup: 0, nop: 0, net: 0 }); } });
    rankRows.sort((a, b) => (b.wins - a.wins) || (b.total - a.total) || (a.net - b.net));

    const keptHomeScores = {}; try { box.querySelectorAll('input[id^="sc_"]').forEach(i => { keptHomeScores[i.id] = i.value; }); } catch (e) {}
    box.innerHTML = `
        <!-- KHUNG ỨNG DỤNG RIÊNG CHO KHÁCH -->
        <header class="pz-guest-topbar">
            <div class="flex items-center gap-3 min-w-0">
                <div class="pz-guest-brand"><img src="/assets/icons/peakzone-v3-transparent-48.png?v=20261226-vantri-brand-01" alt="Logo Vân Trì" width="38" height="38" decoding="async"></div>
                <div class="min-w-0">
                    <div class="text-sm font-extrabold text-white tracking-tight">PeakZone <span class="text-lime-300">Pro</span></div>
                    <div class="text-[10px] text-slate-400 truncate">${esc(s.courtName || s.courtCode || 'Sân Pickleball')} · ${esc(currentRoom.name || s.roomCode || 'Phòng chơi')}</div>
                </div>
            </div>
            <button onclick="if(typeof logout==='function') logout()" class="pz-guest-logout">Thoát</button>
        </header>
        <section class="pz-guest-welcome">
            <div class="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                <span class="pz-live-dot"></span> Khu vực người chơi
                <span class="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 normal-case tracking-normal">${esc(roomStatus)}</span>
            </div>
            <h2 class="text-xl sm:text-2xl font-extrabold text-white mt-2">Xin chào, ${myName}!</h2>
            <p class="text-xs sm:text-sm text-slate-400 mt-1">Phòng ${esc(currentRoom.name || s.roomCode || '-')} · ${todayStr}</p>
${currentRoom.id ? `<p class="text-[11px] text-cyan-200 mt-1.5">🎟️ Vé <b>${(Number(currentRoom.ticketPrice) || 0).toLocaleString('vi-VN')}đ</b>/người · 👥 Tối đa ${Number(currentRoom.maxSlots) || '-'} người</p>` : ''}
            <div class="grid grid-cols-3 gap-2 mt-4">
                <div class="pz-guest-mini-stat"><b>${myStat.total}</b><span>Trận đã chơi</span></div>
                <div class="pz-guest-mini-stat"><b class="text-emerald-300">${myStat.wins}</b><span>Trận thắng</span></div>
                <div class="pz-guest-mini-stat"><b class="text-cyan-300">${liveMatches.length}</b><span>Đang trực tiếp</span></div>
            </div>
        </section>
        <!-- THAO TÁC NHANH -->
        <section class="p-4 rounded-2xl border-2 border-lime-400 bg-slate-900">
            ${(() => { const m = liveMatches.find(x => x.mine);
                if (m) return `<div class="text-2xl font-extrabold text-lime-300">🎾 Bạn ra sân: ${m.court}</div><div class="text-base text-white mt-1">${m.teamA} <b>vs</b> ${m.teamB}</div>`;
                if (myAthlete) return `<div class="text-lg font-bold text-white">⏳ Bạn đang chờ ra sân</div><div class="text-sm text-slate-300">${waitingPlayers.length} người đang chờ</div>`;
                return '<div class="text-base text-slate-300">Bạn chưa có trong danh sách chơi của phòng.</div>'; })()}
        </section>
        <section class="space-y-2.5">
            <button type="button" onclick="guestPairMatch()" class="pz-qa-primary">
                <span class="pz-qa-ico">🎲</span>
                <span><b>Ghép trận tự động</b><small>${waitingPlayers.length} người đang chờ ra sân</small></span>
            </button>
            <div class="grid ${allowMatchReg ? 'grid-cols-3' : 'grid-cols-2'} gap-2.5">
                <button type="button" onclick="openManualMatchModal()" class="pz-qa-tile"><span class="pz-qa-ico">👥</span>Chọn người vào sân</button>
                <button type="button" onclick="openGuestPersonalCheckin()" class="pz-qa-tile"><span class="pz-qa-ico">📷</span>Thẻ check-in</button>
                ${allowMatchReg ? `<button type="button" onclick="scrollGuestSection('gSecRegister')" class="pz-qa-tile"><span class="pz-qa-ico">📝</span>Đăng ký / Vào phòng</button>` : ''}
            </div>
        </section>
        ${currentRoom.id && (typeof courtsOfRoom === 'function') ? `<section><details class="pz-fold">
            <summary>🏓 Chế độ đánh từng sân (Đơn / Đôi)</summary>
            <p class="text-[11px] text-slate-400 mb-2">Chọn đơn hoặc đôi cho từng sân; trận ghép mới ở sân đó sẽ theo chế độ này. Các sân khác không đổi.</p>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${courtsOfRoom(currentRoom).map(c => `<label class="block rounded-xl border border-slate-700 bg-slate-800/70 p-2.5"><span class="block text-xs font-bold text-white mb-1">${esc(c)}</span><select aria-label="Chế độ ${esc(c)}" onchange="setCourtMatchType('${esc(currentRoom.id)}','${esc(c)}',this.value)" class="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-600 text-white text-xs font-semibold">${matchTypeOptions(courtMatchType(currentRoom, c))}</select></label>`).join('')}</div>
        </details></section>` : ''}
        <!-- 3. KHU VỰC TRẬN ĐẤU TRỰC TIẾP -->
        <section id="gSecLive" class="p-4 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-3">
            <h3 class="text-sm font-bold text-white">⚡ Trận đấu trực tiếp & Lịch thi đấu</h3>
            <div class="space-y-2">
                                <div class="text-[11px] uppercase font-semibold text-emerald-400">Đang diễn ra (${liveMatches.length})</div>
                ${liveMatches.length ? liveMatches.map(m => `<div class="p-3 rounded-xl bg-slate-900/80 border border-slate-700/80 space-y-2">
                    <div class="flex items-center justify-between gap-2 text-xs"><span class="text-slate-400">Sân: <b class="text-white">${m.court}</b></span><span class="text-emerald-300 font-semibold">Đang đấu</span></div>
                    <div class="text-sm font-bold text-white">${m.teamA} <span class="text-slate-500 font-normal">vs</span> ${m.teamB}</div>
                    <div class="flex items-center justify-between text-xs"><span class="text-slate-400">Tỉ số</span><b class="text-cyan-300">${m.score || 'Chưa gửi'}</b></div>
                    ${matchBetControl(m.raw, true)}${scoreBlock(m.raw)}
                </div>`).join('') : '<div class="text-xs text-slate-500">Chưa có trận đang diễn ra.</div>'}
            </div>
            <div class="space-y-2 pt-2">
                <div class="text-[11px] uppercase font-semibold text-amber-400">Đang chờ ra sân (${waitingPlayers.length})</div>
                ${waitingPlayers.length ? '<div class="flex flex-wrap gap-1.5">' + waitingPlayers.map(p => `<span class="px-2.5 py-1 rounded-full text-xs bg-amber-500/10 border border-amber-500/30 text-amber-200 ${digitsOf(p.phone) === phoneDigits && phoneDigits ? 'font-bold ring-1 ring-amber-400' : ''}">${esc(p.name)}</span>`).join('') + '</div>' : '<div class="text-xs text-slate-500">Không có ai đang chờ.</div>'}
            </div>
            <div class="space-y-2 pt-2">
                <div class="text-[11px] uppercase font-semibold text-slate-400">Đã hoàn thành hôm nay (${doneMatches.length})</div>
                ${doneMatches.length ? doneMatches.slice(0, 10).map(m => renderMatchItem(m, 'bg-slate-700 text-slate-200', 'Hoàn thành')).join('') : '<div class="text-xs text-slate-500">Chưa có kết quả trận đấu.</div>'}
            </div>
        </section>

        <!-- 5. HỒ SƠ CÁ NHÂN -->
        <section id="gSecProfile" class="p-4 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-3">
            <h3 class="text-sm font-bold text-cyan-300">👤 Hồ sơ cá nhân</h3>
            ${!myAthlete ? `<div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">Số điện thoại này chưa có hồ sơ người chơi trong sân nên chưa có số liệu. Hãy vào mục <b>Phòng</b> để check-in; sau khi chủ sân duyệt, trận đấu và Nộp/Húp của bạn sẽ hiện ở đây. <button type="button" onclick="switchTab('rooms')" class="ml-1 underline font-semibold">Mở mục Phòng</button></div>` : (myPending ? '<div class="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">⏳ Yêu cầu check-in của bạn đang chờ chủ sân duyệt.</div>' : '')}
            <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                <div class="p-3 rounded-xl bg-slate-900 border border-slate-800">
                    <div class="text-slate-400">Vận động viên</div>
                    <div class="text-sm font-bold text-white mt-0.5">${myName}</div>
                    <div class="text-slate-400 mt-1">SĐT: ${maskPhonePartial(s.phone)}</div>
                </div>
                <div class="p-3 rounded-xl bg-slate-900 border border-slate-800">
                    <div class="text-slate-400">Số trận đã tham gia</div>
                    <div class="text-lg font-bold text-white mt-0.5">${myStat.total}</div>
                    <div class="text-[11px] text-slate-400">Thắng: <b class="text-emerald-400">${myStat.wins}</b> • Thua: <b class="text-rose-400">${myStat.losses}</b></div>
                </div>
                <div class="p-3 rounded-xl bg-slate-900 border border-slate-800">
                    <div class="text-slate-400">Thành tích</div>
                    <div class="text-lg font-bold text-amber-300 mt-0.5">${myStat.total > 0 ? Math.round((myStat.wins / myStat.total) * 100) : 0}% thắng</div>
                </div>
                ${allowNH ? `
                <div class="p-3 rounded-xl bg-slate-900 border border-slate-800">
                    <div class="text-slate-400">Nộp & Húp cá nhân</div>
                    <div class="text-[11px] mt-1">Húp: <b class="text-cyan-300">${fmtMoney(myStat.hup)}</b></div>
                    <div class="text-[11px]">Nộp: <b class="text-amber-300">${fmtMoney(myStat.nop)}</b></div>
                    <div class="text-xs font-bold mt-0.5 ${myStat.net > 0 ? 'text-rose-400' : (myStat.net < 0 ? 'text-emerald-400' : 'text-slate-300')}">Ròng (Nộp − Húp): ${fmtMoney(myStat.net)}</div>
                </div>` : ''}
            </div>
            <div class="p-3 rounded-xl bg-gradient-to-r from-lime-500/10 to-cyan-500/10 border border-lime-400/20 space-y-2">
                <div class="text-xs font-extrabold text-lime-300">🎟️ TỔNG KẾT XÉ VÉ HÔM NAY</div>
                <div class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                    <div><div class="text-[10px] text-slate-400">Thắng / Thua</div><div class="text-base font-extrabold"><span class="text-emerald-300">${todayWins}</span> / <span class="text-rose-300">${todayLosses}</span></div></div>
                    <div><div class="text-[10px] text-slate-400">Chai Húp</div><div class="text-base font-extrabold text-lime-300">${todayHup}</div></div>
                    <div><div class="text-[10px] text-slate-400">Chai Nộp</div><div class="text-base font-extrabold text-amber-300">${todayNop}</div></div>
                    <div><div class="text-[10px] text-slate-400">Tổng trận</div><div class="text-base font-extrabold text-white">${myTodayLogs.length}</div></div>
                </div>
                <div class="text-[10px] text-slate-400 border-t border-slate-700/70 pt-2">Biến động DUPR hôm nay: Đơn <b class="${todayRating.singles >= 0 ? 'text-emerald-300' : 'text-rose-300'}">${todayRating.singles >= 0 ? '+' : ''}${todayRating.singles.toFixed(3)}</b> · Đôi <b class="${todayRating.doubles >= 0 ? 'text-emerald-300' : 'text-rose-300'}">${todayRating.doubles >= 0 ? '+' : ''}${todayRating.doubles.toFixed(3)}</b></div>
            </div>
            <div class="space-y-1.5 pt-1">
                <div class="text-[11px] uppercase font-semibold text-slate-400">Lịch sử thi đấu của bạn (${myHistory.length})</div>
                ${myHistory.length ? myHistory.slice(0, 5).map(m => renderMatchItem(m, m._cls || 'bg-slate-700 text-slate-200', m._badge || 'Đã đấu')).join('') : '<div class="text-xs text-slate-500">Chưa ghi nhận trận đấu nào cho tài khoản này.</div>'}
            </div>
        </section>

        <!-- 4. BẢNG XẾP HẠNG -->
        ${allowRank ? `
        <section id="gSecRank" class="p-4 rounded-2xl bg-[#0f172a] border border-slate-800 space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <div>
                    <h3 class="text-sm font-bold text-amber-300">🏆 Bảng xếp hạng</h3>
                    <p class="text-[11px] text-slate-400 mt-0.5">Tùy chỉnh cách xếp hạng và lọc thành tích người chơi</p>
                </div>
                <span id="gRankResultCount" class="text-[11px] text-cyan-300 font-semibold"></span>
            </div>

            <div class="grid grid-cols-2 gap-2">
                <label class="text-[11px] text-slate-400 font-semibold">📅 Thời gian
                    <select id="gRankTimeMode" onchange="setGuestRankTime(this.value)" class="mt-1 w-full px-3 py-2.5 text-xs rounded-lg bg-slate-950 border border-slate-700 text-white">
                        ${[['day', 'Theo ngày'], ['month', 'Theo tháng'], ['year', 'Theo năm'], ['all', 'Toàn bộ']].map(([v, t]) => `<option value="${v}" ${v === rankMode ? 'selected' : ''}>${t}</option>`).join('')}
                    </select>
                </label>
                ${rankMode === 'all' ? '' : `<label class="text-[11px] text-slate-400 font-semibold">${{ day: 'Chọn ngày', month: 'Chọn tháng', year: 'Nhập năm' }[rankMode]}
                    <input id="gRankTimeValue" type="${{ day: 'date', month: 'month', year: 'number' }[rankMode]}" value="${esc(rankRange.value)}" onchange="setGuestRankTime('${rankMode}', this.value)" class="mt-1 w-full px-3 py-2 text-xs rounded-lg bg-slate-950 border border-slate-700 text-white">
                </label>`}
            </div>

            <div id="gFunTitles" style="border:3px solid #fbbf24;border-radius:18px;overflow:hidden;background:#2a1f0a;box-shadow:0 0 22px rgba(251,191,36,.55)">
                <div style="background:linear-gradient(90deg,#fde047,#fb923c);color:#111827;text-align:center;font-weight:900;font-size:18px;padding:10px">👑 BẢNG DANH HIỆU 👑</div>
                <div class="grid grid-cols-2 sm:grid-cols-4" style="gap:8px;padding:10px">
                    ${funTitles.map((t, i) => { const c = ['#a3e635', '#22d3ee', '#34d399', '#fbbf24', '#fb923c', '#fde047', '#c084fc', '#38bdf8'][i % 8]; return `<div style="border:2px solid ${c};border-radius:14px;padding:10px 6px;text-align:center;background:#0b1220"><div style="font-size:30px;line-height:1.2">${t.icon}</div><div style="color:${c};font-weight:800;font-size:12px">${esc(t.label)}</div><div style="color:${t.holder ? '#fff' : '#94a3b8'};font-weight:900;font-size:19px;margin:4px 0;overflow-wrap:anywhere">${t.holder ? esc(t.holder.n) : 'Chưa có'}</div><span style="display:inline-block;background:${c};color:#0b1220;font-weight:800;font-size:12px;border-radius:999px;padding:2px 10px">${esc(t.metric)}</span></div>`; }).join('')}
                </div>
            </div>

            <!-- Bộ lọc nâng cao dành riêng cho khách -->
            <label class="block text-[11px] text-slate-400 font-semibold">🔎 Tìm vận động viên
                    <input id="gRankSearch" type="search" placeholder="Nhập tên vận động viên..."
                        oninput="filterGuestRankTable()"
                        class="mt-1 w-full px-3 py-2.5 text-sm rounded-lg bg-slate-950 border border-slate-700 text-white placeholder:text-slate-500">
                </label>
            <details class="pz-fold"><summary>⚙️ Bộ lọc nâng cao</summary>
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <label class="text-[11px] text-slate-400 font-semibold">📊 Xếp hạng theo
                    <select id="gRankMetric" onchange="filterGuestRankTable()"
                        class="mt-1 w-full px-3 py-2.5 text-xs rounded-lg bg-slate-950 border border-slate-700 text-white">
                        <option value="wins">Số trận thắng</option>
                        <option value="winrate">Tỷ lệ thắng</option>
                        <option value="matches">Tổng số trận</option>
                        <option value="losses">Số trận thua</option>
                        ${allowNH ? '<option value="hup">Tổng Húp</option><option value="nop">Tổng Nộp</option><option value="netHigh">Ròng cao nhất</option><option value="netLow">Ròng thấp nhất</option>' : ''}
                    </select>
                </label>
                <label class="text-[11px] text-slate-400 font-semibold">🎯 Số trận tối thiểu
                    <select id="gRankMinMatches" onchange="filterGuestRankTable()"
                        class="mt-1 w-full px-3 py-2.5 text-xs rounded-lg bg-slate-950 border border-slate-700 text-white">
                        <option value="0">Không giới hạn</option>
                        <option value="1">Từ 1 trận</option>
                        <option value="3">Từ 3 trận</option>
                        <option value="5">Từ 5 trận</option>
                        <option value="10">Từ 10 trận</option>
                        <option value="20">Từ 20 trận</option>
                    </select>
                </label>
                <label class="text-[11px] text-slate-400 font-semibold">🏅 Tỷ lệ thắng tối thiểu
                    <select id="gRankMinWinRate" onchange="filterGuestRankTable()"
                        class="mt-1 w-full px-3 py-2.5 text-xs rounded-lg bg-slate-950 border border-slate-700 text-white">
                        <option value="0">Không giới hạn</option>
                        <option value="40">Từ 40%</option>
                        <option value="50">Từ 50%</option>
                        <option value="60">Từ 60%</option>
                        <option value="70">Từ 70%</option>
                        <option value="80">Từ 80%</option>
                    </select>
                </label>
                <label class="text-[11px] text-slate-400 font-semibold">🥇 Số trận thắng tối thiểu
                    <select id="gRankMinWins" onchange="filterGuestRankTable()"
                        class="mt-1 w-full px-3 py-2.5 text-xs rounded-lg bg-slate-950 border border-slate-700 text-white">
                        <option value="0">Không giới hạn</option>
                        <option value="1">Từ 1 trận thắng</option>
                        <option value="3">Từ 3 trận thắng</option>
                        <option value="5">Từ 5 trận thắng</option>
                        <option value="10">Từ 10 trận thắng</option>
                    </select>
                </label>
                <div class="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label class="flex items-center gap-2 text-[11px] text-slate-300">
                        <input id="gRankOnlyActive" type="checkbox" onchange="filterGuestRankTable()" class="accent-lime-400">
                        Chỉ hiện người đã có trận
                    </label>
                    <button type="button" onclick="resetGuestRankFilters()"
                        class="px-3 py-2 rounded-lg text-xs font-semibold border border-slate-600 text-slate-300 hover:text-white">
                        ↺ Xóa bộ lọc
                    </button>
                </div>
            </div></details>
            ${allowNH ? '<p class="text-[10px] text-slate-500">Húp / Nộp / Ròng tính theo số chai.</p>' : ''}
            <div class="overflow-x-auto">
                <table class="gRankTable w-full text-xs text-left border-collapse">
                    <thead>
                        <tr class="text-slate-400 border-b border-slate-700">
                            <th class="py-2 pr-2">#</th>
                            <th class="py-2 pr-2">Vận động viên</th>
                            <th class="py-2 px-2 text-center hidden sm:table-cell">Trận</th>
                            <th class="py-2 px-2 text-center text-emerald-400">Thắng</th>
                            <th class="py-2 px-2 text-center text-rose-400">Thua</th>
                            ${allowNH ? '<th class="py-2 px-2 text-right text-cyan-300">Húp</th><th class="py-2 px-2 text-right text-amber-300">Nộp</th><th class="py-2 pl-2 text-right">Ròng</th>' : ''}
                        </tr>
                    </thead>
                    <tbody id="gRankBody">
                        ${rankRows.map((r, i) => `
                            <tr class="border-b border-slate-800/80 hover:bg-slate-800/40" data-name="${r.name.toLowerCase()}" data-total="${r.total}" data-wins="${r.wins}" data-losses="${r.losses}" data-wr="${r.total ? (r.wins / r.total) * 100 : 0}" data-hup="${r.hup}" data-nop="${r.nop}" data-net="${r.net}">
                                <td class="py-2 pr-2 font-bold text-slate-300">${i + 1}</td>
                                <td class="py-2 pr-2 font-semibold text-white">${r.name}${(r.titles || []).length ? `<div class="flex flex-wrap gap-1 mt-1">${r.titles.map(t => `<span class="px-1.5 py-0.5 rounded-full bg-amber-500/15 text-amber-300 text-[10px] whitespace-nowrap">${esc(t)}</span>`).join('')}</div>` : ''}</td>
                                <td class="py-2 px-2 text-center hidden sm:table-cell">${r.total}</td>
                                <td class="py-2 px-2 text-center text-emerald-400 font-semibold">${r.wins}</td>
                                <td class="py-2 px-2 text-center text-rose-400 font-semibold">${r.losses}</td>
                                ${allowNH ? `
                                    <td class="py-2 px-2 text-right text-cyan-300">${r.hup}</td>
                                    <td class="py-2 px-2 text-right text-amber-300">${r.nop}</td>
                                    <td class="py-2 pl-2 text-right font-bold ${r.net > 0 ? 'text-rose-400' : (r.net < 0 ? 'text-emerald-400' : 'text-slate-300')}">${r.net}</td>
                                ` : ''}
                            </tr>
                        `).join('')}
                    </tbody>
                </table>
            </div>
        </section>` : ''}

        <!-- ĐĂNG KÝ NHANH (NẾU ĐƯỢC BẬT) -->
        ${allowMatchReg ? `
        <section id="gSecRegister" class="grid grid-cols-1 sm:grid-cols-2 gap-3">
<div class="p-3 rounded-xl bg-slate-900/70 border border-slate-700 space-y-2">
<div class="text-sm font-bold text-emerald-400">🎾 Đặt sân</div>
<label class="block"><span class="block text-[11px] font-semibold text-slate-300 mb-0.5">Chọn sân</span><select id="gBookCourtName" class="w-full px-2.5 py-1.5 text-xs rounded bg-slate-800 border border-slate-600 text-white">
${(Array.isArray(st.courts) ? st.courts : []).map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('') || '<option value="">Bất kỳ sân trống</option>'}
</select><span class="block text-[10px] text-slate-400 mt-0.5 leading-snug">Sân bạn muốn đặt</span></label>
<label class="block"><span class="block text-[11px] font-semibold text-slate-300 mb-0.5">Ngày chơi</span><input id="gBookCourtDate" type="date" min="${dayKeyOf(Date.now())}" class="w-full px-2.5 py-1.5 text-xs rounded bg-slate-800 border border-slate-600 text-white"><span class="block text-[10px] text-slate-400 mt-0.5 leading-snug">Chọn ngày muốn đặt</span></label>
<div class="grid grid-cols-2 gap-2">
<label class="block"><span class="block text-[11px] font-semibold text-slate-300 mb-0.5">Giờ bắt đầu</span><input id="gBookCourtStart" type="time" value="18:00" class="w-full px-2.5 py-1.5 text-xs rounded bg-slate-800 border border-slate-600 text-white" title="Giờ bắt đầu"><span class="block text-[10px] text-slate-400 mt-0.5 leading-snug">VD: 18:00</span></label>
<label class="block"><span class="block text-[11px] font-semibold text-slate-300 mb-0.5">Giờ kết thúc</span><input id="gBookCourtEnd" type="time" value="20:00" class="w-full px-2.5 py-1.5 text-xs rounded bg-slate-800 border border-slate-600 text-white" title="Giờ kết thúc"><span class="block text-[10px] text-slate-400 mt-0.5 leading-snug">VD: 20:00</span></label>
</div>
<label class="block"><span class="block text-[11px] font-semibold text-slate-300 mb-0.5">Ghi chú</span><input id="gBookCourtNote" type="text" placeholder="VD: 4 người, cần thuê vợt" class="w-full px-2.5 py-1.5 text-xs rounded bg-slate-800 border border-slate-600 text-white"><span class="block text-[10px] text-slate-400 mt-0.5 leading-snug">VD: 4 người, cần thuê vợt</span></label>
<button id="gBtnBookCourt" onclick="submitGuestRequest('court')" class="w-full py-1.5 text-xs font-semibold rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white">Gửi yêu cầu đặt sân</button>
</div>
<div class="p-3 rounded-xl bg-slate-900/70 border border-slate-700 space-y-2">
<div class="text-sm font-bold text-cyan-400">🚪 Đăng ký thi đấu / Vào phòng</div>
<label class="block"><span class="block text-[11px] font-semibold text-slate-300 mb-0.5">Mã phòng muốn vào</span><input id="gBookRoomCode" type="text" value="${s.roomCode || ''}" placeholder="P01" class="w-full px-2.5 py-1.5 text-xs rounded bg-slate-800 border border-slate-600 text-white uppercase"><span class="block text-[10px] text-slate-400 mt-0.5 leading-snug">Hỏi chủ sân mã phòng. VD: P01</span></label>
<label class="block"><span class="block text-[11px] font-semibold text-slate-300 mb-0.5">Ghi chú</span><input id="gBookRoomNote" type="text" placeholder="VD: trình Trung Bình, đi 2 người" class="w-full px-2.5 py-1.5 text-xs rounded bg-slate-800 border border-slate-600 text-white"><span class="block text-[10px] text-slate-400 mt-0.5 leading-snug">VD: trình Trung Bình, đi 2 người</span></label>
<button onclick="submitGuestRequest('room')" class="w-full py-1.5 text-xs font-semibold rounded-lg bg-cyan-600 hover:bg-cyan-500 text-white">Gửi yêu cầu vào phòng</button>
</div>

</section>` : ''}
        <section id="gSecMyReq" class="space-y-1.5">
            <div class="text-[11px] uppercase font-semibold text-slate-400">Yêu cầu của bạn</div>
            <div id="gMyRequests" class="space-y-1.5"></div>
        </section>
        <nav class="pz-guest-bottom-nav" aria-label="Điều hướng khu vực khách">
            <button type="button" onclick="scrollGuestSection('gSecLive',this)" class="is-active"><span>⚡</span><small>Trực tiếp</small></button>
            <button type="button" onclick="scrollGuestSection('gSecProfile',this)"><span>👤</span><small>Hồ sơ</small></button>
            ${allowRank ? `<button type="button" onclick="scrollGuestSection('gSecRank',this)"><span>🏆</span><small>Xếp hạng</small></button>` : ''}
            ${allowMatchReg ? `<button type="button" onclick="scrollGuestSection('gSecRegister',this)"><span>📝</span><small>Đăng ký</small></button>` : ''}
        </nav>
    `;
    Object.keys(keptHomeScores).forEach(k => { const el = document.getElementById(k); if (el && !el.value) el.value = keptHomeScores[k]; });
    if (typeof filterGuestRankTable === 'function') filterGuestRankTable();
}

function scrollGuestSection(id, btn) {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.querySelectorAll('.pz-guest-bottom-nav button').forEach(b => b.classList.toggle('is-active', b === btn));
}

function filterGuestRankTable() {
    const q = (document.getElementById('gRankSearch')?.value || '').trim().toLowerCase();
    const metric = document.getElementById('gRankMetric')?.value || 'wins';
    const minMatches = Number(document.getElementById('gRankMinMatches')?.value || 0);
    const minWinRate = Number(document.getElementById('gRankMinWinRate')?.value || 0);
    const minWins = Number(document.getElementById('gRankMinWins')?.value || 0);
    const onlyActive = !!document.getElementById('gRankOnlyActive')?.checked;
    const tbody = document.getElementById('gRankBody');
    if (!tbody) return;

    const rows = Array.from(tbody.querySelectorAll('tr'));
    const visible = [];
    rows.forEach(tr => {
        const name = (tr.dataset.name || '').toLowerCase();
        const total = Number(tr.dataset.total || 0);
        const wins = Number(tr.dataset.wins || 0);
        const wr = Number(tr.dataset.wr || 0);
        const pass = (!q || name.includes(q))
            && total >= minMatches
            && wr >= minWinRate
            && wins >= minWins
            && (!onlyActive || total > 0);
        tr.style.display = pass ? '' : 'none';
        if (pass) visible.push(tr);
    });

    const value = (tr, key) => Number(tr.dataset[key] || 0);
    visible.sort((a, b) => {
        const keys = {
            wins: ['wins', 'total'],
            winrate: ['wr', 'wins'],
            matches: ['total', 'wins'],
            losses: ['losses', 'total'],
            hup: ['hup', 'wins'],
            nop: ['nop', 'wins'],
            netHigh: ['net', 'wins'],
            netLow: ['net', 'wins']
        };
        const pair = keys[metric] || keys.wins;
        const sign = metric === 'netLow' ? 1 : -1;
        return sign * (value(a, pair[0]) - value(b, pair[0]))
            || -1 * (value(a, pair[1]) - value(b, pair[1]))
            || (a.dataset.name || '').localeCompare(b.dataset.name || '', 'vi');
    });

    visible.forEach((tr, index) => {
        const rankCell = tr.querySelector('td:first-child');
        if (rankCell) rankCell.textContent = String(index + 1);
        tbody.appendChild(tr);
    });
    rows.filter(tr => !visible.includes(tr)).forEach(tr => tbody.appendChild(tr));

    const count = document.getElementById('gRankResultCount');
    if (count) count.textContent = `Hiển thị ${visible.length}/${rows.length} người chơi`;
}

function resetGuestRankFilters() {
    ['gRankSearch'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    ['gRankMetric', 'gRankMinMatches', 'gRankMinWinRate', 'gRankMinWins'].forEach((id, i) => {
        const el = document.getElementById(id);
        if (el) el.value = ['wins', '0', '0', '0'][i];
    });
    const active = document.getElementById('gRankOnlyActive');
    if (active) active.checked = false;
    filterGuestRankTable();
}
// submitGuestRequest: xem khối script pz-guest-requests-v13 ở cuối trang
// 6. Đăng nhập khách: không OTP, không hết hạn theo thời gian; chủ sân vẫn có thể thu hồi.
async function handleGuestLogin(e) {
    if (e && typeof e.preventDefault === 'function') e.preventDefault();
    sanitizeUrlSecrets();

    const cc = (document.getElementById('loginCourtCode')?.value || '').trim().toUpperCase();
    const rc = (document.getElementById('loginRoomCode')?.value || '').trim().toUpperCase();
    const guestName = (document.getElementById('loginGuestName')?.value || '').trim();
    const phoneRaw = (document.getElementById('loginGuestPhone')?.value || '').trim();
    if (!cc || !rc || !guestName || !phoneRaw) { if (typeof toast === 'function') toast('Vui lòng nhập đủ Mã sân, Mã phòng, Tên khách và SĐT.', 'error'); return; }
    const digits = phoneRaw.replace(/\D/g, '');
    if (digits.length < 9 || digits.length > 11) { if (typeof toast === 'function') toast('Số điện thoại không hợp lệ (9-11 số).', 'error'); return; }
    if (!sbClient) { if (typeof toast === 'function') toast('Cần kết nối Supabase để đăng nhập khách.', 'error'); return; }

    try {
        // Load the actual court state first; the snapshot RPC now requires a live session.
        // Kéo dữ liệu THẬT của đúng sân khách vừa nhập (trước đây dùng dữ liệu cục bộ/sân mặc định)
        dirty = false; clearTimeout(pushTimer);
        const pullSt = await pullWithTimeout(cc);
        if (pullSt === 'missing') { if (typeof toast === 'function') toast('Mã sân không tồn tại!', 'error'); return; }
        if (pullSt !== 'ok') { if (typeof toast === 'function') toast('Không tải được dữ liệu sân từ máy chủ, thử lại!', 'error'); return; }
        const room = (state.rooms || []).find(r => String(r.code || '').toUpperCase() === rc);
        if (!room) { if (typeof toast === 'function') toast('Mã phòng không đúng!', 'error'); return; }
        if (room.kicked && room.kicked[digits]) { if (typeof toast === 'function') toast('Bạn đã bị chủ sân mời ra khỏi phòng này.', 'error'); return; }

        // Tạo phiên ở database; ID và user_id do Supabase sinh, không do trình duyệt tự quyết định.
        const { data: created, error: createErr } = await sbClient.rpc('create_guest_session', {
            p_court_code: cc,
            p_room_code: rc,
            p_phone: digits
        });
        const createdObj = Array.isArray(created) ? created[0] : created;
        if (createErr || !createdObj || createdObj.status !== 'ok' || !createdObj.session_id) {
            console.error('[PeakZone] Cannot create guest session:', createErr || createdObj);
            if (typeof toast === 'function') toast(createErr?.message || createdObj?.message || 'Không thể tạo phiên khách.', 'error');
            return;
        }
        const sessionId = createdObj.session_id;
        const guestUserId = createdObj.user_id || ('guest_' + sessionId);
        const { data: snap, error: snapErr } = await sbClient.rpc('get_guest_room_snapshot', {
            p_court_code: cc, p_room_code: rc, p_session_id: sessionId
        });
        const snapObj = Array.isArray(snap) ? snap[0] : snap;
        if (snapErr || !snapObj || snapObj.status !== 'ok') {
            await sbClient.rpc('revoke_guest_session_self', { p_session_id: sessionId });
            if (typeof toast === 'function') toast(snapErr?.message || snapObj?.message || 'Không xác minh được phiên khách.', 'error');
            return;
        }
        const guestConfig = snapObj?.config || snapObj?.guest_config || {};
        const roomId = snapObj?.room?.id || room?.id || rc;

        window.session = { role: 'guest', name: guestName, roomId, roomCode: rc, courtCode: cc, phone: phoneRaw, userId: guestUserId, sessionId, guestConfig };
        session = window.session;
        if (typeof selectedRoomId !== 'undefined') selectedRoomId = roomId;
        restoreGuestOnLogin(phoneRaw, room || { id: roomId, code: rc }, guestName);
        // Reset the previous room-exit guard and discard a token belonging to an
        // older guest session before this successful login opens the lobby again.
        try { window.PZLobbyOnGuestLogin?.(window.session); } catch (lobbyRestoreError) { console.warn('[PeakZone] lobby re-login restore', lobbyRestoreError); }
        const persisted = savePersistentGuestSession({ sessionId, userId: guestUserId, courtCode: cc, roomCode: rc, roomId, phone: phoneRaw, name: guestName, guestConfig });
        if (!persisted) {
            session = { role: null, roomId: null, email: '', phone: '' }; window.session = session;
            if (typeof toast === 'function') toast('Không lưu được phiên trên thiết bị. Phiên vừa tạo vẫn cần chủ sân thu hồi trong mục quản lý phiên.', 'error');
            return;
        }
        try { sessionStorage.setItem('pz_guest_session', JSON.stringify(window.session)); } catch (err) {}
        if (typeof saveState === 'function') saveState();
        if (typeof enterApp === 'function') enterApp();
        setTimeout(() => applyGuestPermissions(guestConfig), 50);
    } catch (err) {
        console.error('[PeakZone] Guest login failed:', err);
        if (typeof toast === 'function') toast('Đăng nhập khách thất bại: ' + (err?.message || 'Lỗi kết nối.'), 'error');
    }
}

// Không còn bộ đếm 180 phút. Chỉ kiểm tra trạng thái thu hồi của chủ sân.
setInterval(() => { checkCurrentGuestSession().catch(err => console.warn('[PeakZone] Guest session check:', err)); }, 30000);

sanitizeUrlSecrets();
