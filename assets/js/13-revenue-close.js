/* PeakZone — Chốt doanh thu v2: gộp nguồn thu, đối soát tiền mặt, khóa ca + PIN, trừ chi phí, in/Excel */
(function () {
  'use strict';
  const money = n => fmtMoney(Math.round(num(n)));
  const parseMoney = v => { const n = Math.round(Number(String(v ?? '').replace(/[^\d.-]/g, ''))); return Number.isFinite(n) ? n : 0; };
  const lastShift = () => (state.shifts || []).reduce((a, s) => (!a || num(s.ts) > num(a.ts)) ? s : a, null);

  async function verifyPin(why) {
    if (guardAdmin()) return false;
    const st = state.settings || {};
    if (!st.adminPinHash && !st.adminPin) return confirm(why + '\n\n(Chưa đặt PIN quản trị — nên đặt PIN trong Thiết lập để khóa ca an toàn.) Tiếp tục?');
    const pin = prompt(why + '\n\nNhập mã PIN quản trị:');
    if (pin === null) return false;
    const ok = st.adminPinHash ? (await hashPin(pin)) === st.adminPinHash : pin === st.adminPin;
    if (!ok) toast('Sai mã PIN!', 'error');
    return ok;
  }

  // ---------- Tính toán ----------
  function calc() {
    const now = shiftNow(), last = lastShift(), startTs = last ? num(last.ts) : 0;
    const snap = last && last.snap ? last.snap : null;
    const bks = (state.bookings || []).filter(b => b.status !== 'cancelled');
    const mems = state.memberships || [];
    const bookingNow = bks.reduce((s, b) => s + num(b.paidAmount), 0);
    const memberNow = mems.reduce((s, m) => s + num(m.paidAmount), 0);
    const bookingRevenueNow = bks.reduce((s, b) => s + num(b.netAmount, num(b.paidAmount)), 0);
    const membershipRevenueNow = mems.reduce((s, m) => s + num(m.totalAmount, num(state.memberPlans.find(x => x.id === m.planId)?.price, num(m.paidAmount))), 0);
    const startDay = startTs ? dayKeyOf(startTs) : '';
    const bookingBase = snap ? num(snap.bookingRevenue ?? snap.booking) : bks.filter(b => num(b.createdAt) && num(b.createdAt) < startTs).reduce((s, b) => s + num(b.netAmount, num(b.paidAmount)), 0);
    const memberBase = snap ? num(snap.membershipRevenue ?? snap.membership) : (startTs ? mems.filter(m => String(m.startDate || '') < startDay).reduce((s, m) => s + num(m.totalAmount, num(state.memberPlans.find(x => x.id === m.planId)?.price, num(m.paidAmount))), 0) : 0);
    const booking = bookingRevenueNow - bookingBase, membership = membershipRevenueNow - memberBase;
    const bookingCollected = bookingNow - (snap ? num(snap.bookingCollected ?? snap.booking) : bks.filter(b => num(b.createdAt) && num(b.createdAt) < startTs).reduce((s, b) => s + num(b.paidAmount), 0));
    const membershipCollected = memberNow - (snap ? num(snap.membershipCollected ?? snap.membership) : (startTs ? mems.filter(m => String(m.startDate || '') < startDay).reduce((s, m) => s + num(m.paidAmount), 0) : 0));
    const bookingDue = bks.reduce((s, b) => s + Math.max(0, num(b.netAmount) - num(b.paidAmount)), 0);
    const membershipDue = mems.reduce((s, m) => s + Math.max(0, num(m.totalAmount, num(state.memberPlans.find(x => x.id === m.planId)?.price, num(m.paidAmount))) - num(m.paidAmount)), 0);
    // chuyển khoản của khách trong phòng (webhook đã xác nhận)
    const prevOnline = (last && last.onlineMap) || {};
    const onlineMap = {};
    let roomOnline = 0;
    state.players.filter(p => p.approved !== false).forEach(p => {
      const o = Math.max(0, num(p.onlinePaidAmt)); onlineMap[p.id] = o;
      roomOnline += Math.max(0, o - num(prevOnline[p.id]));
    });
    roomOnline = Math.min(roomOnline, Math.max(0, now.collected));
    // chi phí chưa được ca nào tính
    const used = new Set(); let legacyDay = '';
    (state.shifts || []).forEach(s => { if (Array.isArray(s.expIds)) s.expIds.forEach(i => used.add(i)); else if (s.ts) { const d = dayKeyOf(s.ts); if (d > legacyDay) legacyDay = d; } });
    const exps = (state.expenses || []).filter(e => !used.has(e.id) && !(legacyDay && String(e.date || '') <= legacyDay));
    const expenses = exps.reduce((s, e) => s + num(e.amount), 0);
    const revenue = now.revenue + booking + membership;
    const collected = now.collected + bookingCollected + membershipCollected;
    const due = now.due + bookingDue + membershipDue;
    return { now, last, startTs, booking, membership, bookingCollected, membershipCollected, bookingNow, memberNow, bookingRevenueNow, membershipRevenueNow, onlineMap, roomOnline, exps, expenses, revenue, collected, due,
      roomRevenue: now.revenue, roomCollected: now.collected, opening: last ? num(last.cashKept) : 0 };
  }

  // ---------- Modal chốt ca ----------
  function ensureModal() {
    let m = document.getElementById('pzCloseModal'); if (m) return m;
    m = document.createElement('div'); m.id = 'pzCloseModal';
    m.style.cssText = 'position:fixed;inset:0;z-index:90;background:rgba(0,0,0,.7);display:none;overflow:auto;padding:16px';
    document.body.appendChild(m); return m;
  }
  function row(l, v, cls) { return `<div class="flex justify-between py-1 text-sm"><span class="text-slate-400">${l}</span><b class="font-mono ${cls || 'text-white'}">${v}</b></div>`; }
  function inp(id, label, val, hint) { return `<label class="block text-xs text-slate-400">${label}<input id="${id}" type="text" inputmode="numeric" value="${val}" class="mt-1 w-full px-3 py-2 rounded-lg bg-[#142238] border border-[#40516a] text-white text-sm outline-none font-mono">${hint ? `<span class="text-[10px] text-slate-500">${hint}</span>` : ''}</label>`; }

  let cur = null;
  function recompute() {
    if (!cur) return;
    const g = id => parseMoney(document.getElementById(id)?.value);
    const bkT = Math.min(Math.max(0, g('pzcBkTransfer')), Math.max(0, cur.bookingCollected));
    const msT = Math.min(Math.max(0, g('pzcMsTransfer')), Math.max(0, cur.membershipCollected));
    const transfer = cur.roomOnline + bkT + msT;
    const cashIn = cur.collected - transfer;
    const opening = g('pzcOpening');
    const cashExpected = opening + cashIn - cur.expenses;
    const countedStr = document.getElementById('pzcCounted').value.trim();
    const counted = g('pzcCounted');
    const diff = counted - cashExpected;
    cur.calc = { bkT, msT, transfer, cashIn, opening, cashExpected, counted, diff, hasCount: countedStr !== '' };
    const _tt = document.getElementById('pzTopTransfer'), _tc = document.getElementById('pzTopCash');
    if (_tt) _tt.textContent = money(transfer); if (_tc) _tc.textContent = money(cashIn);
    document.getElementById('pzCashBox').innerHTML =
      row('Thu qua chuyển khoản / QR', money(transfer), 'text-[#22d3ee]') +
      row('Thu tiền mặt trong ca', money(cashIn), 'text-emerald-400') +
      row('+ Quỹ đầu ca', money(opening)) + row('− Chi phí trong ca', money(cur.expenses), 'text-rose-300') +
      row('Tiền mặt hệ thống tính', money(cashExpected), 'text-[#2dd4bf]') +
      (cur.calc.hasCount ? row('Chênh lệch (kiểm đếm − hệ thống)', (diff > 0 ? '+' : '') + money(diff), diff === 0 ? 'text-emerald-400' : diff > 0 ? 'text-amber-300' : 'text-rose-400') + `<p class="text-[11px] ${diff === 0 ? 'text-emerald-400' : 'text-amber-300'}">${diff === 0 ? '✓ Khớp tiền' : diff > 0 ? 'Thừa tiền so với hệ thống' : 'Thiếu tiền so với hệ thống'}</p>` : '<p class="text-[11px] text-slate-500">Nhập tiền mặt đếm được để đối soát.</p>');
  }
  window.pzCloseRecompute = recompute;

  window.closeShift = function () {
    if (guardAdmin()) return;
    const c = cur = calc(); const m = ensureModal();
    const warn = (c.now.owed ? `<p class="text-xs text-amber-300">⚠️ Còn ${c.now.owed} chai thắng chưa phát.</p>` : '') + (c.due ? `<p class="text-xs text-amber-300">⚠️ Còn ${money(c.due)} chưa thu (chuyển sang ca sau, không tính lại doanh thu).</p>` : '');
    const expList = c.exps.map(e => `<div class="flex justify-between text-[11px] text-slate-400"><span>${esc(e.date || '')} • ${esc(e.title || e.category || '')}</span><span class="font-mono">${money(e.amount)}</span></div>`).join('');
    m.innerHTML = `<div class="pz-card p-5 max-w-lg mx-auto space-y-3" style="background:#0f172a;border:1px solid #40516a;border-radius:16px">
      <div class="flex justify-between items-center"><h3 class="font-bold text-white text-lg">✅ Chốt ca & đối soát tiền mặt</h3><button onclick="pzCloseCancel()" class="text-slate-400 text-xl px-2">✕</button></div>
      <div class="rounded-lg border border-[#40516a] p-3">
        ${row('Vé + nước (phòng chơi)', money(c.roomRevenue))}${row('Đặt sân (giá trị phát sinh)', money(c.booking))}${row('Gói thành viên (giá trị phát sinh)', money(c.membership))}
        <div class="border-t border-[#40516a] my-1"></div>
        ${row('Tổng doanh thu ca', money(c.revenue), 'text-[#2dd4bf]')}${row('Đã thu thực tế', money(c.collected), 'text-emerald-400')}
        <div class="flex justify-between py-1 text-sm"><span class="text-slate-400">↳ Chuyển khoản / QR</span><b id="pzTopTransfer" class="font-mono text-[#22d3ee]">${money(c.roomOnline)}</b></div>
        <div class="flex justify-between py-1 text-sm"><span class="text-slate-400">↳ Tiền mặt</span><b id="pzTopCash" class="font-mono text-slate-200">${money(c.collected - c.roomOnline)}</b></div>
        ${row('Chi phí trong ca', '− ' + money(c.expenses), 'text-rose-300')}${row('Doanh thu thuần (đã thu − chi phí)', money(c.collected - c.expenses), 'text-[#2dd4bf]')}
        ${expList ? '<div class="mt-1">' + expList + '</div>' : ''}
      </div>
      <div class="grid grid-cols-2 gap-2">
        ${inp('pzcBkTransfer', 'Đặt sân: trong đó chuyển khoản', 0, 'Phần còn lại tính tiền mặt')}
        ${inp('pzcMsTransfer', 'Thành viên: trong đó chuyển khoản', 0, '')}
        ${inp('pzcOpening', 'Quỹ tiền mặt đầu ca', c.opening, 'Mặc định = tiền để lại ca trước')}
        ${inp('pzcCounted', 'Tiền mặt đếm được trong két', '', 'Để trống nếu chưa kiểm đếm')}
        ${inp('pzcKept', 'Tiền để lại két cho ca sau', 0, '')}
        <label class="block text-xs text-slate-400">Ghi chú / lý do chênh lệch<input id="pzcNote" type="text" maxlength="200" class="mt-1 w-full px-3 py-2 rounded-lg bg-[#142238] border border-[#40516a] text-white text-sm outline-none"></label>
      </div>
      <div id="pzCashBox" class="rounded-lg border border-[#40516a] p-3"></div>${warn}
      <p class="text-[11px] text-slate-500">Ca sau khi chốt sẽ bị <b>khóa</b>: muốn sửa/xóa/mở lại phải nhập PIN và được ghi vào Audit Log. Tồn kho cuối ca chuyển thành tồn đầu ca mới.</p>
      <div class="flex gap-2 justify-end"><button onclick="pzCloseCancel()" class="pz-btn-sub px-4 py-2 rounded-lg text-xs font-bold">Hủy</button><button onclick="pzCloseConfirm()" class="pz-btn-lime px-4 py-2 rounded-lg text-xs">Chốt ca & in phiếu</button></div></div>`;
    m.style.display = 'block';
    m.querySelectorAll('input').forEach(i => i.addEventListener('input', recompute));
    recompute();
  };
  window.pzCloseCancel = () => { const m = document.getElementById('pzCloseModal'); if (m) m.style.display = 'none'; cur = null; };

  window.pzCloseConfirm = function () {
    if (guardAdmin() || !cur) return; recompute();
    const c = cur, k = c.calc;
    if (k.hasCount && k.diff !== 0 && !document.getElementById('pzcNote').value.trim() && !confirm(`Tiền mặt ${k.diff > 0 ? 'thừa' : 'thiếu'} ${money(Math.abs(k.diff))}. Chốt mà không ghi lý do?`)) return;
    const kept = Math.max(0, parseMoney(document.getElementById('pzcKept').value));
    const note = document.getElementById('pzcNote').value.trim().slice(0, 200);
    try { exportCsv(); } catch (e) {}
    const now = c.now, ts = Date.now();
    const shift = {
      id: uid('sh'), time: new Date(ts).toLocaleString('vi-VN'), ts, revenue: c.revenue, collected: c.collected, due: c.due,
      bottlesLost: now.lost, bottlesOwed: now.owed, players: now.players,
      byRoom: Object.entries(now.byRoom).map(([id, v]) => ({ id, code: v.code, revenue: v.revenue, collected: v.collected })),
      stock: state.waterProducts.map(w => ({ name: w.name, qty: stockOf(w) })), archived: 0,
      src: { room: c.roomRevenue, roomCollected: c.roomCollected, booking: c.booking, membership: c.membership },
      transfer: k.transfer, cashIn: k.cashIn, expenses: c.expenses, net: c.collected - c.expenses,
      expList: c.exps.map(e => ({ date: String(e.date || ''), title: String(e.title || e.category || '').slice(0, 60), amount: num(e.amount) })),
      expIds: c.exps.map(e => e.id),
      cashOpening: k.opening, cashExpected: k.cashExpected, cashCounted: k.hasCount ? k.counted : null, cashDiff: k.hasCount ? k.diff : null, cashKept: kept,
      note, locked: true, closedBy: session.email || 'Chủ sân', history: [],
      snap: { booking: c.bookingNow, membership: c.memberNow, bookingRevenue: c.bookingRevenueNow, membershipRevenue: c.membershipRevenueNow, bookingCollected: c.bookingNow, membershipCollected: c.memberNow }, onlineMap: c.onlineMap
    };
    state.players.filter(p => p.approved !== false).forEach(p => { const b = billOf(p); p.rep = { total: b.total, paid: b.paid, lost: p.lost }; });
    state.shiftCarry = { revenue: 0, collected: 0, lost: 0, byRoom: {} };
    state.waterProducts.forEach(w => { w.opening = stockOf(w); w.inQty = 0; w.outQty = 0; w.adjQty = 0; });
    const busy = busyPlayerIds();
    const settled = state.players.filter(p => p.approved !== false && !busy.has(p.id) && billOf(p).due <= 0 && owedBottles(p) === 0);
    if (settled.length && confirm(`Dọn ${settled.length} VĐV đã thu đủ & đã phát hết nước để bắt đầu buổi mới?\n(Số liệu đã nằm trong file CSV vừa xuất.)`)) {
      const ids = new Set(settled.map(p => p.id));
      state.players = state.players.filter(p => !ids.has(p.id)); shift.archived = settled.length;
    }
    state.shifts.unshift(shift); if (state.shifts.length > 400) state.shifts.length = 400;
    addAuditLog(`Chốt ca (khóa): doanh thu ${money(c.revenue)}, đã thu ${money(c.collected)}, chi phí ${money(c.expenses)}, thuần ${money(shift.net)}` + (k.hasCount ? `, kiểm đếm ${money(k.counted)} (chênh ${k.diff > 0 ? '+' : ''}${money(k.diff)})` : ', chưa kiểm đếm tiền mặt'));
    saveState(); pzCloseCancel(); renderAll(); toast('Đã chốt & khóa ca!', 'success');
    pzPrintShift(shift.id);
  };

  // ---------- Sửa / xóa / mở khóa (PIN + audit) ----------
  window.editShift = async function (id) {
    if (guardAdmin()) return;
    const sh = state.shifts.find(x => x.id === id); if (!sh) return;
    if (sh.locked && !(await verifyPin(`Ca ${sh.time} đang KHÓA. Xác thực để sửa số liệu.`))) return;
    const ask = (label, curV) => { const v = prompt(`${label}\n(hiện tại: ${curV})`, curV); if (v === null) return null; const n = parseMoney(v); return Math.max(0, n); };
    const rev = ask(`Ca ${sh.time} — Doanh thu (đ):`, sh.revenue); if (rev === null) return;
    const col = ask('Đã thu trong ca (đ):', sh.collected); if (col === null) return;
    const lost = ask('Tổng vật phẩm nộp trong ca:', sh.bottlesLost); if (lost === null) return;
    const reason = (prompt('Lý do sửa (bắt buộc ghi lại):', '') || '').trim(); if (!reason) { toast('Cần nhập lý do sửa ca.', 'error'); return; }
    const old = `${sh.revenue}/${sh.collected}/${sh.bottlesLost}`;
    sh.history = Array.isArray(sh.history) ? sh.history : [];
    sh.history.push({ t: new Date().toLocaleString('vi-VN'), act: 'edit', from: old, to: `${rev}/${col}/${lost}`, reason });
    sh.revenue = rev; sh.collected = col; sh.bottlesLost = lost; sh.edited = true;
    if (sh.net !== undefined) sh.net = col - num(sh.expenses);
    addAuditLog(`Sửa ca ${sh.time}: doanh thu/đã thu/chai ${old} → ${rev}/${col}/${lost}. Lý do: ${reason}`);
    saveState(); renderAll(); toast('Đã sửa ca.', 'success');
  };
  window.deleteShift = async function (id) {
    if (guardAdmin()) return;
    const sh = state.shifts.find(x => x.id === id); if (!sh) return;
    if (sh.locked && !(await verifyPin(`Ca ${sh.time} đang KHÓA. Xác thực để xóa.`))) return;
    if (!confirm(`Xóa ca ${sh.time}? (doanh thu ${money(sh.revenue)} sẽ không còn trong báo cáo tuần/tháng)`)) return;
    const reason = (prompt('Lý do xóa:', '') || '').trim(); if (!reason) { toast('Cần nhập lý do xóa ca.', 'error'); return; }
    state.shifts = state.shifts.filter(x => x.id !== id);
    addAuditLog(`Xóa ca ${sh.time} (doanh thu ${money(sh.revenue)}). Lý do: ${reason}`); saveState(); renderAll();
  };
  window.pzToggleLock = async function (id) {
    if (guardAdmin()) return;
    const sh = state.shifts.find(x => x.id === id); if (!sh) return;
    if (sh.locked) {
      if (!(await verifyPin(`Mở khóa ca ${sh.time}?`))) return;
      const reason = (prompt('Lý do mở khóa:', '') || '').trim(); if (!reason) { toast('Cần nhập lý do.', 'error'); return; }
      sh.locked = false; (sh.history = sh.history || []).push({ t: new Date().toLocaleString('vi-VN'), act: 'reopen', reason });
      addAuditLog(`Mở khóa ca ${sh.time}. Lý do: ${reason}`);
    } else {
      sh.locked = true; (sh.history = sh.history || []).push({ t: new Date().toLocaleString('vi-VN'), act: 'lock', reason: '' });
      addAuditLog(`Khóa lại ca ${sh.time}`);
    }
    saveState(); renderAll();
  };

  // ---------- In phiếu & Excel ----------
  function shiftRows(s) {
    const src = s.src || { room: s.revenue, roomCollected: s.collected, booking: 0, membership: 0 };
    const rows = [
      ['PHIẾU CHỐT CA', state.settings.venueName || 'PeakZone'], ['Thời điểm chốt', s.time], ['Người chốt', s.closedBy || ''], ['Trạng thái', s.locked ? 'Đã khóa' : 'Đang mở'], [],
      ['DOANH THU THEO NGUỒN', 'Số tiền (đ)'], ['Vé + nước (phòng chơi)', src.room], ['Đặt sân (giá trị phát sinh)', src.booking], ['Gói thành viên (giá trị phát sinh)', src.membership],
      ['Tổng doanh thu ca', s.revenue], ['Đã thu thực tế', s.collected], ['Chưa thu (chuyển ca sau)', s.due], [],
      ['PHƯƠNG THỨC THU', ''], ['Chuyển khoản / QR', s.transfer ?? ''], ['Tiền mặt', s.cashIn ?? ''], [],
      ['CHI PHÍ', ''], ...((s.expList || []).map(e => [(e.date ? e.date + ' - ' : '') + e.title, e.amount])), ['Tổng chi phí', s.expenses ?? 0],
      ['DOANH THU THUẦN (thu − chi)', s.net ?? (s.collected - num(s.expenses))], [],
      ['ĐỐI SOÁT TIỀN MẶT', ''], ['Quỹ đầu ca', s.cashOpening ?? ''], ['Tiền mặt hệ thống tính', s.cashExpected ?? ''], ['Tiền mặt đếm được', s.cashCounted ?? 'Chưa kiểm đếm'],
      ['Chênh lệch', s.cashDiff ?? ''], ['Để lại két', s.cashKept ?? ''], ['Ghi chú', s.note || '']
    ];
    return rows;
  }
  window.pzPrintShift = function (id) {
    const s = state.shifts.find(x => x.id === id); if (!s) return;
    const body = shiftRows(s).map(r => r.length === 0 ? '<tr><td colspan="2">&nbsp;</td></tr>' : r.length === 2 && (r[1] === '' || (typeof r[1] === 'string' && r[1] === 'Số tiền (đ)')) ? `<tr><th colspan="2" style="text-align:left;background:#eee">${esc(r[0])}</th></tr>` : `<tr><td>${esc(r[0])}</td><td style="text-align:right;font-family:monospace">${typeof r[1] === 'number' ? money(r[1]) : esc(r[1])}</td></tr>`).join('');
    const w = window.open('', '_blank', 'width=520,height=760');
    if (!w) { toast('Trình duyệt chặn cửa sổ in. Hãy cho phép pop-up.', 'error'); return; }
    w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Phiếu chốt ca</title><style>body{font:13px Arial;margin:20px;color:#000}table{width:100%;border-collapse:collapse}td,th{padding:4px 6px;border-bottom:1px solid #ddd}.sig{display:flex;justify-content:space-between;margin-top:40px;text-align:center}</style></head><body><table>${body}</table><div class="sig"><div>Người chốt ca<br><br><br>.....................</div><div>Chủ sân / Kế toán<br><br><br>.....................</div></div>
</body></html>`);
    w.document.close(); w.onload = () => { try { w.focus(); w.print(); } catch (e) {} };
  };
  function downloadXls(html, name) {
    const blob = new Blob(['\uFEFF' + html], { type: 'application/vnd.ms-excel;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  window.pzExportShiftXls = function (id) {
    const s = state.shifts.find(x => x.id === id); if (!s) return;
    const t = shiftRows(s).map(r => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('');
    downloadXls(`<html><head><meta charset="utf-8"></head><body><table border="1">${t}</table>
</body></html>`, 'chot-ca-' + dayKeyOf(s.ts || Date.now()) + '.xls');
  };
  window.pzExportAllShiftsXls = function () {
    if (guardAdmin()) return;
    const head = ['Thời điểm', 'Doanh thu', 'Vé+nước', 'Đặt sân', 'Thành viên', 'Đã thu', 'Chuyển khoản', 'Tiền mặt', 'Chi phí', 'Doanh thu thuần', 'Tiền mặt hệ thống', 'Kiểm đếm', 'Chênh lệch', 'Khóa', 'Ghi chú'];
    const rows = state.shifts.map(s => { const x = s.src || {}; return [s.time, s.revenue, x.room ?? s.revenue, x.booking ?? 0, x.membership ?? 0, s.collected, s.transfer ?? '', s.cashIn ?? '', s.expenses ?? 0, s.net ?? '', s.cashExpected ?? '', s.cashCounted ?? '', s.cashDiff ?? '', s.locked ? 'Khóa' : '', s.note || '']; });
    const t = [head, ...rows].map((r, i) => `<tr>${r.map(v => i ? `<td>${esc(v)}</td>` : `<th>${esc(v)}</th>`).join('')}</tr>`).join('');
    downloadXls(`<html><head><meta charset="utf-8"></head><body><table border="1">${t}</table>
</body></html>`, 'lich-su-chot-ca-' + dayKeyOf(Date.now()) + '.xls');
  };

  // ---------- Báo cáo ----------
  const _origRenderReports = renderReports;
  renderReports = function () {
    _origRenderReports();
    if (isGuest()) return;
    const box = document.getElementById('reportCards'); if (!box) return;
    // thay bảng lịch sử chốt ca bằng bản nâng cấp
    const cards = [...box.querySelectorAll('h3')].filter(h => h.textContent.trim() === 'Lịch sử chốt ca');
    const c = calc();
    const th = t => `<th class="py-1.5 px-2 text-right">${t}</th>`;
    const rows = state.shifts.map(s => {
      const lock = s.locked ? '🔒' : '🔓';
      const diff = s.cashDiff;
      return `<tr><td class="py-1.5 px-2 whitespace-nowrap">${lock} ${esc(s.time)}${s.edited ? ' <span class="text-[10px] text-amber-300">(đã sửa)</span>' : ''}</td>
        <td class="py-1.5 px-2 text-right font-mono">${money(s.revenue)}</td><td class="py-1.5 px-2 text-right font-mono text-emerald-400">${money(s.collected)}</td>
        <td class="py-1.5 px-2 text-right font-mono text-[#22d3ee]">${s.transfer != null ? money(s.transfer) : '—'}</td>
        <td class="py-1.5 px-2 text-right font-mono text-slate-200">${s.cashIn != null ? money(s.cashIn) : '—'}</td>
        <td class="py-1.5 px-2 text-right font-mono text-rose-300">${s.expenses != null ? money(s.expenses) : '—'}</td>
        <td class="py-1.5 px-2 text-right font-mono text-[#2dd4bf]">${s.net != null ? money(s.net) : '—'}</td>
        <td class="py-1.5 px-2 text-right font-mono ${diff == null ? 'text-slate-500' : diff === 0 ? 'text-emerald-400' : 'text-amber-300'}">${diff == null ? '—' : (diff > 0 ? '+' : '') + money(diff)}</td>
        <td class="py-1.5 px-2 text-center whitespace-nowrap">
          <button onclick="pzPrintShift('${esc(s.id)}')" class="px-2 py-0.5 rounded bg-slate-700/60 text-slate-200 text-[10px] font-bold">In</button>
          <button onclick="pzExportShiftXls('${esc(s.id)}')" class="px-2 py-0.5 rounded bg-slate-700/60 text-slate-200 text-[10px] font-bold">Excel</button>
          <button onclick="pzToggleLock('${esc(s.id)}')" class="px-2 py-0.5 rounded bg-slate-700/60 text-slate-200 text-[10px] font-bold">${s.locked ? 'Mở khóa' : 'Khóa'}</button>
          <button onclick="editShift('${esc(s.id)}')" class="px-2 py-0.5 rounded bg-slate-700/60 text-slate-200 text-[10px] font-bold">Sửa</button>
          <button onclick="deleteShift('${esc(s.id)}')" class="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold">Xóa</button></td></tr>`;
    }).join('');
    const html = `<div class="pz-card p-4 md:col-span-3 overflow-x-auto"><div class="flex justify-between items-center mb-2 flex-wrap gap-2"><h3 class="font-bold text-white text-sm">Lịch sử chốt ca (khóa, đối soát, chi phí)</h3><button onclick="pzExportAllShiftsXls()" class="pz-btn-sub px-3 py-1.5 rounded-lg text-xs font-bold">📊 Xuất Excel</button></div>
      ${rows ? `<table class="w-full text-xs text-left min-w-[900px]"><thead class="text-slate-400 border-b border-[#40516a]"><tr><th class="py-1.5 px-2">Thời điểm</th>${th('Doanh thu')}${th('Đã thu')}${th('Chuyển khoản')}${th('Tiền mặt')}${th('Chi phí')}${th('Thuần')}${th('Chênh tiền mặt')}<th class="py-1.5 px-2 text-center">Thao tác</th></tr></thead><tbody class="divide-y divide-[#40516a]/60">${rows}</tbody></table>` : '<p class="text-xs text-slate-500">Chưa có ca nào được chốt.</p>'}</div>`;
    const sum = `<div class="pz-card p-4 md:col-span-3"><h3 class="font-bold text-white text-sm mb-2">Ca đang mở — tổng hợp mọi nguồn thu</h3><div class="grid grid-cols-2 md:grid-cols-6 gap-3 text-xs">
      <div><p class="text-slate-400">Vé + nước</p><b class="text-white">${money(c.roomRevenue)}</b></div><div><p class="text-slate-400">Đặt sân (phát sinh)</p><b class="text-white">${money(c.booking)}</b></div>
      <div><p class="text-slate-400">Thành viên (thu mới)</p><b class="text-white">${money(c.membership)}</b></div><div><p class="text-slate-400">Chi phí</p><b class="text-rose-300">${money(c.expenses)}</b></div>
      <div><p class="text-slate-400">Thuần (thu − chi)</p><b class="text-[#2dd4bf]">${money(c.collected - c.expenses)}</b></div>
      <div><p class="text-slate-400">Chuyển khoản vé/nước (tạm tính)</p><b class="text-[#22d3ee]">${money(c.roomOnline)}</b></div></div>
      <p class="text-[10px] text-slate-500 mt-2">Số chuyển khoản gồm cả đặt sân/thành viên được chốt chính xác khi bấm "Chốt ca".</p></div>`;
    if (cards[0]) cards[0].closest('.pz-card').outerHTML = html; else box.insertAdjacentHTML('beforeend', html);
    box.insertAdjacentHTML('afterbegin', sum);
  };

  // ---------- Giữ nguyên các trường mới khi chuẩn hóa ----------
  const _origNorm = normalizeState;
  normalizeState = function (raw) {
    const st = _origNorm(raw);
    (st.shifts || []).forEach(sh => {
      ['transfer', 'cashIn', 'expenses', 'net', 'cashOpening', 'cashExpected', 'cashKept'].forEach(k => { if (sh[k] != null) sh[k] = num(sh[k]); });
      ['cashCounted', 'cashDiff'].forEach(k => { if (sh[k] != null) sh[k] = num(sh[k]); });
      sh.locked = !!sh.locked; sh.note = String(sh.note || '').slice(0, 200);
      if (!Array.isArray(sh.history)) sh.history = []; else sh.history = sh.history.slice(-30);
    });
    return st;
  };

  // Nút xuất Excel cạnh nút Chốt ca
  document.addEventListener('DOMContentLoaded', () => {});
})();
