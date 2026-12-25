(function () {
  const OUTBOX_KEY = 'pz_guest_outbox_v13';
  const digits = v => String(v || '').replace(/\D+/g, '');
  const gReqList = () => { ensureGroupCState(state); return state.guestRequests; };

  // ---------- Snapshot + thông báo thay đổi ----------
  window.snapGuestReqs = function () {
    const m = new Map();
    (state.guestRequests || []).forEach(r => m.set(r.id, r.status));
    return m;
  };
  function reqLabel(r) {
    const who = esc(r.name || r.phone || 'Khách');
    return r.type === 'court'
      ? `${who} đặt ${esc(r.courtName || 'sân')} ${esc(r.date)} ${esc(r.start)}–${esc(r.end)}`
      : `${who} xin vào phòng ${esc(r.roomCode || '')}`;
  }
  window.notifyGuestRequestChanges = function (prev) {
    if (!session || !session.role) return;
    const list = state.guestRequests || [];
    if (!isGuest() && session.role === 'admin') {
      const fresh = list.filter(r => r.status === 'new' && !prev.has(r.id));
      if (fresh.length) {
        try { playBeep(); } catch (e) {}
        fresh.slice(0, 3).forEach(r => toast('🔔 Khách mới yêu cầu: ' + reqLabel(r).replace(/&amp;/g, '&'), 'success'));
        if (fresh.length > 3) toast(`🔔 Và ${fresh.length - 3} yêu cầu khác từ khách`, 'success');
      }
    } else if (isGuest()) {
      const me = digits(session.phone);
      list.filter(r => digits(r.phone) === me && prev.has(r.id) && prev.get(r.id) === 'new' && r.status !== 'new').forEach(r => {
        toast(r.status === 'approved' ? '✅ Chủ sân đã xác nhận yêu cầu của bạn!' : '❌ Chủ sân đã từ chối yêu cầu của bạn.', r.status === 'approved' ? 'success' : 'error');
      });
    }
  };
  window.announcePendingGuestRequests = function () {
    const n = (state.guestRequests || []).filter(r => r.status === 'new').length;
    if (n) { try { playBeep(); } catch (e) {} toast(`🔔 Có ${n} yêu cầu từ khách đang chờ bạn xử lý (mục Đặt sân).`, 'success'); }
  };

  // ---------- Hàng đợi gửi (không mất yêu cầu nếu gửi lỗi) ----------
  const readOutbox = () => { try { return JSON.parse(localStorage.getItem(OUTBOX_KEY) || '[]'); } catch (e) { return []; } };
  const writeOutbox = a => { try { localStorage.setItem(OUTBOX_KEY, JSON.stringify(a.slice(0, 20))); } catch (e) {} };
  window.flushGuestOutbox = function () {
    if (!isGuest()) return;
    const box = readOutbox(); if (!box.length) return;
    const list = gReqList(); const have = new Set(list.map(r => r.id));
    let changed = false;
    const keep = [];
    box.forEach(r => {
      if (have.has(r.id)) { if (dirty || !remoteReady) keep.push(r); /* đã lên máy chủ -> bỏ khỏi hàng đợi */ }
      else { list.unshift(r); changed = true; keep.push(r); }
    });
    writeOutbox(keep);
    if (changed) saveState();
  };

  // ---------- Khách gửi yêu cầu ----------
  window.submitGuestRequest = async function (type) {
    if (window.__gReqBusy) return;
    if (!isGuest()) { toast('Chỉ khách mới gửi được yêu cầu này.', 'error'); return; }
    const s = window.session || session || {};
    const $ = id => (document.getElementById(id)?.value || '').trim();
    ensureGroupCState(state);
    const me = digits(s.phone);
    const player = (state.players || []).find(p => digits(p.phone) === me);
    const req = { id: uid('gr'), type, phone: s.phone || '', name: player ? player.name : '', status: 'new', createdAt: Date.now(),
                  roomCode: String(s.roomCode || '').toUpperCase(), courtName: '', date: '', start: '', end: '', note: '' };
    if (type === 'court') {
      req.courtName = $('gBookCourtName'); req.date = $('gBookCourtDate'); req.start = $('gBookCourtStart'); req.end = $('gBookCourtEnd'); req.note = $('gBookCourtNote');
      if (!req.date || !req.start || !req.end) { toast('Vui lòng chọn ngày, giờ bắt đầu và giờ kết thúc.', 'error'); return; }
      if (req.date < dayKeyOf(Date.now())) { toast('Ngày đặt không được ở quá khứ.', 'error'); return; }
      if (parseMins(req.end) <= parseMins(req.start)) { toast('Giờ kết thúc phải sau giờ bắt đầu.', 'error'); return; }
    } else {
      req.roomCode = $('gBookRoomCode').toUpperCase(); req.note = $('gBookRoomNote');
      if (!req.roomCode) { toast('Vui lòng nhập mã phòng.', 'error'); return; }
    }
    window.__gReqBusy = true;
    const btn = document.getElementById(type === 'court' ? 'gBtnBookCourt' : null);
    if (btn) { btn.disabled = true; btn.textContent = 'Đang gửi...'; }
    try {
      await refreshBeforeGuestWrite();
      ensureGroupCState(state);
      if (type === 'court') {
        const clash = state.bookings.some(b => b.status !== 'cancelled' && b.date === req.date && (!req.courtName || b.courtName === req.courtName) && parseMins(req.start) < parseMins(b.end) && parseMins(req.end) > parseMins(b.start));
        if (clash) { toast('Khung giờ này đã có người đặt. Vui lòng chọn giờ hoặc sân khác.', 'error'); return; }
        // Sân tự vận hành: xác nhận và tạo lịch ngay, không đưa vào hàng chờ chủ sân duyệt.
        const fid = state.settings.facilities?.[0]?.id || 'fac_main';
        const { hours, gross } = calcPriceForSlot(fid, req.date, req.start, req.end);
        const booking = { id: uid('bk'), facilityId: fid, courtName: req.courtName, date: req.date, start: req.start, end: req.end, hours,
          customerName: req.name || req.phone, customerPhone: req.phone, grossAmount: gross, discountAmount: 0, promoCode: '',
          netAmount: gross, paidAmount: 0, status: 'confirmed', staffName: 'Tự động', createdAt: Date.now(), source: 'guest_auto' };
        state.bookings.unshift(booking); req.bookingId = booking.id;
        req.status = 'approved'; req.handledAt = Date.now();
      } else if (!(state.rooms || []).some(r => String(r.code || '').toUpperCase() === req.roomCode)) {
        toast('Mã phòng không tồn tại.', 'error'); return;
      }
      let autoJoined = false;
      if (type === 'room') {
        const room = state.rooms.find(r => String(r.code || '').toUpperCase() === req.roomCode);
        const inRoom = state.players.filter(p => p.roomId === room.id);
        const existing = inRoom.find(p => digits(p.phone) === me);
        if (existing) { existing.approved = true; autoJoined = true; }
        else if (room.locked) { toast('Phòng đã khóa, không nhận thêm khách.', 'error'); return; }
        else if (inRoom.length >= room.maxSlots) { toast('Phòng đã đủ slot.', 'error'); return; }
        else {
          const nm = (player && player.name) || ('Khách ' + String(s.phone || '').slice(-4));
          state.players.push({ id: uid('p'), roomId: room.id, name: nm, phone: s.phone || '', level: (player && player.level) || 'Trung Bình', group: '', gender: (player && player.gender) || 'U',
            won: 0, lost: 0, redeemed: 0, playedCount: 0, approved: true, ticketPaid: false, ticketPaidAmt: 0, lostPaid: 0, waterPaidAmt: 0, redeemHistory: [], lastFinishedAt: 0 });
          autoJoined = true;
        }
        if (autoJoined) { req.status = 'approved'; req.handledAt = Date.now(); req.name = req.name || ((player && player.name) || ''); }
      }
      state.guestRequests.unshift(req);
      writeOutbox([req, ...readOutbox()]);
      clearTimeout(pushTimer); saveState();
      await pushNow();
      if (!dirty) toast(type === 'court' ? '✅ Đặt sân thành công! Lịch đã được xác nhận tự động.' : '✅ Đã vào phòng thành công!', 'success');
      else toast('⚠️ Chưa gửi được tới chủ sân (mất mạng hoặc thiếu quyền). Ứng dụng sẽ tự thử lại, đừng đóng trang.', 'error');
      ['gBookCourtNote', 'gBookRoomNote'].forEach(id => { const e = document.getElementById(id); if (e) e.value = ''; });
      renderGuestMyRequests();
    } finally {
      window.__gReqBusy = false;
      if (btn) { btn.disabled = false; btn.textContent = 'Gửi yêu cầu đặt sân'; }
    }
  };

  // Khách không được tự tạo phòng; chỉ được tham gia phòng do chủ sân mở.
  window.pzGuestMakeRoom = function () {
    toast('Chỉ chủ sân mới được tạo phòng. Vui lòng chọn phòng có sẵn.', 'error');
    return null;
  };
  window.guestCreateRoom = async function () {
    toast('Khách không có quyền tạo phòng. Vui lòng chọn phòng do chủ sân mở.', 'error');
  };
  window.__gLoginMode = 'join';
  window.pzGuestLoginMode = function () {
    window.__gLoginMode = 'join';
    const $ = id => document.getElementById(id);
    $('loginCreateBox')?.classList.add('hidden');
    $('loginRoomCodeWrap')?.classList.remove('hidden');
    $('loginQuickRoomWrap')?.classList.remove('hidden');
    const rc = $('loginRoomCode'); if (rc) rc.required = true;
    const b = $('guestLoginSubmitBtn'); if (b) b.textContent = 'Vào Phòng Xé Vé →';
  };

  const STATUS = {
    new: ['⏳ Chờ chủ sân', 'bg-amber-500/15 text-amber-300 border-amber-500/30'],
    approved: ['✅ Đã xác nhận', 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'],
    rejected: ['❌ Từ chối', 'bg-rose-500/15 text-rose-300 border-rose-500/30']
  };
  window.renderGuestMyRequests = function () {
    const box = document.getElementById('gMyRequests'); if (!box || !isGuest()) return;
    const me = digits((window.session || session).phone);
    const mine = (state.guestRequests || []).filter(r => digits(r.phone) === me).slice(0, 6);
    box.innerHTML = mine.length ? mine.map(r => {
      const st = STATUS[r.status] || STATUS.new;
      return `<div class="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-900/60 border border-slate-700 text-xs"><span class="text-slate-200">${r.type === 'court' ? '🎾 ' + esc(r.courtName || 'Sân') + ' • ' + esc(r.date) + ' ' + esc(r.start) + '–' + esc(r.end) : '🚪 Phòng ' + esc(r.roomCode)}</span><span class="px-2 py-0.5 rounded-full border ${st[1]} whitespace-nowrap">${st[0]}</span></div>`;
    }).join('') : '<div class="text-xs text-slate-500">Chưa có yêu cầu nào.</div>';
  };

  // ---------- Chủ sân xử lý ----------
  window.approveGuestRequest = function (id) {
    if (guardAdmin()) return;
    const r = gReqList().find(x => x.id === id); if (!r || r.status !== 'new') return;
    if (r.type === 'court') {
      const fid = state.settings.facilities?.[0]?.id || 'fac_main';
      const clash = state.bookings.some(b => b.status !== 'cancelled' && b.date === r.date && b.courtName === r.courtName && parseMins(r.start) < parseMins(b.end) && parseMins(r.end) > parseMins(b.start));
      if (clash && !confirm(`${r.courtName} đã có lịch trùng ${r.start}–${r.end} ngày ${r.date}. Vẫn xác nhận?`)) return;
      const { hours, gross } = calcPriceForSlot(fid, r.date, r.start, r.end);
      const bk = { id: uid('bk'), facilityId: fid, courtName: r.courtName, date: r.date, start: r.start, end: r.end, hours,
        customerName: r.name || r.phone, customerPhone: r.phone, grossAmount: gross, discountAmount: 0, promoCode: '',
        netAmount: gross, paidAmount: 0, status: 'confirmed', staffName: session.email || 'Chủ sân', createdAt: Date.now(), source: 'guest' };
      state.bookings.unshift(bk); r.bookingId = bk.id;
      addAuditLog(`Xác nhận khách đặt ${r.courtName} (${r.date} ${r.start}-${r.end}) - ${r.name || r.phone}`);
    } else addAuditLog(`Đã xử lý yêu cầu vào phòng ${r.roomCode} của ${r.name || r.phone}`);
    r.status = 'approved'; r.handledAt = Date.now();
    saveState(); renderAll(); toast('Đã xác nhận yêu cầu của khách' + (r.type === 'court' ? ' và tạo lịch đặt sân.' : '.'), 'success');
  };
  window.rejectGuestRequest = function (id) {
    if (guardAdmin()) return;
    const r = gReqList().find(x => x.id === id); if (!r || r.status !== 'new') return;
    r.status = 'rejected'; r.handledAt = Date.now();
    addAuditLog(`Từ chối yêu cầu của ${r.name || r.phone}`);
    saveState(); renderAll(); toast('Đã từ chối yêu cầu.', 'info');
  };
  window.renderGuestRequestsPanel = function () {
    const nb = document.getElementById('badge-guestreq');
    const list = (state.guestRequests || []);
    const pend = list.filter(r => r.status === 'new');
    if (nb) { nb.textContent = pend.length; nb.classList.toggle('hidden', !pend.length || isGuest() || isSpectator()); }
    const box = document.getElementById('guestReqPanel'); if (!box || isGuest() || isSpectator()) return;
    if (!list.length) { box.innerHTML = ''; return; }
    const ago = t => { const m = Math.max(0, Math.round((Date.now() - t) / 60000)); return m < 1 ? 'vừa xong' : m < 60 ? m + ' phút trước' : Math.round(m / 60) + ' giờ trước'; };
    const card = r => `<div class="p-3 rounded-xl bg-[#142238] border border-amber-500/30 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div class="min-w-0"><div class="font-bold text-white">${r.type === 'court' ? '🎾 ' + esc(r.courtName || 'Sân') + ' • ' + esc(r.date) + ' • ' + esc(r.start) + '–' + esc(r.end) : '🚪 Xin vào phòng ' + esc(r.roomCode)}</div>
        <div class="text-slate-400 mt-0.5">${esc(r.name || 'Khách')} • <a class="text-[#22d3ee]" href="tel:${esc(digits(r.phone))}">${esc(r.phone)}</a> • ${ago(r.createdAt)}${r.note ? ' • ' + esc(r.note) : ''}</div></div>
        <div class="flex gap-2"><button type="button" onclick="approveGuestRequest('${esc(r.id)}')" class="pz-btn-lime px-3 py-1.5 rounded-lg text-xs">✅ Xác nhận</button><button type="button" onclick="rejectGuestRequest('${esc(r.id)}')" class="pz-btn-sub px-3 py-1.5 rounded-lg text-xs text-rose-300">Từ chối</button></div></div>`;
    const done = list.filter(r => r.status !== 'new').slice(0, 4).map(r => `<div class="text-[11px] text-slate-500">${(STATUS[r.status] || STATUS.new)[0]} • ${esc(r.name || r.phone)} • ${r.type === 'court' ? esc(r.courtName) + ' ' + esc(r.date) + ' ' + esc(r.start) + '–' + esc(r.end) : 'phòng ' + esc(r.roomCode)}</div>`).join('');
    box.innerHTML = `<div class="pz-card p-4 sm:p-5 space-y-3 border-t-2 border-t-amber-400/70"><h3 class="font-display font-bold text-base text-white">🔔 Yêu cầu từ khách (${pend.length} chờ xử lý)</h3>${pend.length ? pend.map(card).join('') : '<div class="text-xs text-slate-500">Không có yêu cầu nào đang chờ.</div>'}${done ? '<div class="pt-2 border-t border-[#40516a] space-y-1">' + done + '</div>' : ''}</div>`;
  };

  // ---------- Móc vào vòng render ----------
  pzAfter('renderAll', function () {
    try {
      if (isGuest()) {
        flushGuestOutbox();
        const card = document.getElementById('guestHomeCard');
        // Chỉ hoãn khi khách đang gõ; những gì đã nhập/chọn được giữ lại sau khi vẽ lại
        const el = document.activeElement;
        const typing = card && card.contains(el) && /INPUT|SELECT|TEXTAREA/.test(el.tagName) && !/checkbox|radio|button/.test(el.type);
        if (card && !typing && typeof renderGuestHomeCard === 'function') {
          const key = i => i.id || (i.name || i.className) + '|' + i.value;
          const isBox = i => /checkbox|radio/.test(i.type);
          const kept = [...card.querySelectorAll('[data-pz-typed]')].map(i => [isBox(i) ? key(i) : i.id, isBox(i), isBox(i) ? i.checked : i.value]);
          const open = [...card.querySelectorAll('details[open] > summary')].map(x => x.textContent);
          renderGuestHomeCard();
          const all = [...card.querySelectorAll('input,select,textarea')];
          kept.forEach(([k, box, v]) => {
            const i = all.find(x => (box ? key(x) : x.id) === k);
            if (!k || !i) return;
            if (box) i.checked = v; else i.value = v;
            i.dataset.pzTyped = '1';
          });
          card.querySelectorAll('details > summary').forEach(x => { if (open.includes(x.textContent)) x.parentElement.open = true; });
          if (typeof filterGuestRankTable === 'function' && document.getElementById('gRankSearch')?.value) filterGuestRankTable();
        } else renderGuestMyRequests();
      } else renderGuestRequestsPanel();
    } catch (e) { console.warn('[PeakZone] guest requests render', e); }
  });
  const _rgh = renderGuestHomeCard;
  renderGuestHomeCard = function () { _rgh(); renderGuestMyRequests(); };
})();

['input', 'change'].forEach(t => document.addEventListener(t, e => { if (e.target.closest?.('#guestHomeCard')) e.target.dataset.pzTyped = '1'; }, true));

// Điện thoại: bấm nút không tự bỏ con trỏ khỏi ô nhập, nên bỏ thủ công
document.addEventListener('click', e => {
  if (!e.target.closest?.('button')) return;
  const el = document.activeElement;
  if (el && /INPUT|SELECT|TEXTAREA/.test(el.tagName)) el.blur();
}, true);
