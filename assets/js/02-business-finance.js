        // =====================================================================
        //  NHÓM C — QUẢN LÝ KINH DOANH CHO CHỦ SÂN (PEAKZONE PRO)
        //  Đặt sân • Bảng giá cao/thấp điểm • Thành viên • Khuyến mãi
        //  Chi phí • Lợi nhuận ước tính • Lịch sử thanh toán • Hiệu suất từng sân
        // =====================================================================
        const EXP_CATS = {
            electric: '⚡ Tiền điện',
            water: '💧 Tiền nước',
            staff: '👥 Nhân sự',
            rent: '🏠 Thuê mặt bằng',
            maintenance: '🛠️ Bảo trì',
            other: '📌 Khác'
        };
        const PAY_TYPES = {
            ticket: 'Vé xé vé',
            water: 'Nước giao lưu',
            mixed: 'Vé + nước',
            booking: 'Đặt sân trước',
            membership: 'Gói thành viên',
            refund: 'Hoàn tiền'
        };

        function ensureGroupCState(st) {
            if (!st) return;
            if (!Array.isArray(st.pricingRules) || !st.pricingRules.length) {
                const fid = st.settings?.facilities?.[0]?.id || 'fac_main';
                st.pricingRules = [
                    { id: 'pr_off', facilityId: fid, name: 'Giờ thấp điểm sáng/chiều', dayType: 'all', start: '06:00', end: '17:00', pricePerHour: 120000 },
                    { id: 'pr_peak', facilityId: fid, name: 'Giờ vàng cao điểm tối', dayType: 'all', start: '17:00', end: '22:00', pricePerHour: 220000 }
                ];
            }
            if (!Array.isArray(st.bookings)) st.bookings = [];
            if (!Array.isArray(st.guestRequests)) st.guestRequests = [];
            if (st.guestRequests.length > 300) st.guestRequests.length = 300;
            if (!Array.isArray(st.memberPlans) || !st.memberPlans.length) {
                st.memberPlans = [
                    { id: 'mp_std', name: 'Gói Tháng Tiêu Chuẩn', durationDays: 30, price: 600000, discountPct: 10, freeHours: 1 },
                    { id: 'mp_vip', name: 'Gói Tháng VIP', durationDays: 30, price: 1200000, discountPct: 20, freeHours: 3 }
                ];
            }
            if (!Array.isArray(st.memberships)) st.memberships = [];
            if (!Array.isArray(st.expenses)) st.expenses = [];
            if (!Array.isArray(st.promotions)) st.promotions = [];
            if (!Array.isArray(st.paymentHistory)) st.paymentHistory = [];
        }

        function recordPayment(entry) {
            ensureGroupCState(state);
            const rec = {
                id: uid('pay'),
                ts: Date.now(),
                date: dayKeyOf(Date.now()),
                time: nowTime(),
                type: entry.type || 'ticket',
                customerName: String(entry.customerName || 'Khách').slice(0, 60),
                roomId: entry.roomId || '',
                courtName: entry.courtName || '',
                amount: num(entry.amount, 0),
                method: entry.method || 'cash',
                staffName: session.email || 'Chủ sân',
                note: String(entry.note || '').slice(0, 100)
            };
            state.paymentHistory.unshift(rec);
            if (state.paymentHistory.length > 2000) state.paymentHistory.length = 2000;
        }

        // Hook into existing billing actions to log paymentHistory
        const _origToggleTicketPaid = toggleTicketPaid;
        toggleTicketPaid = function (id) {
            const p = getPlayer(id);
            const day = dayKeyOf(Date.now());
            const wasPaidToday = !!p && !!p.ticketPaid && String(p.ticketPaidDate || '') === day;
            const ticketAmt = p ? billOf(p).ticket : 0;
            _origToggleTicketPaid(id);
            const isPaidToday = !!p && !!p.ticketPaid && String(p.ticketPaidDate || '') === day;
            if (p && isPaidToday !== wasPaidToday) {
                recordPayment({
                    type: isPaidToday ? 'ticket' : 'refund',
                    customerName: p.name,
                    roomId: p.roomId,
                    courtName: getRoom(p.roomId)?.courtName || '',
                    amount: isPaidToday ? ticketAmt : -ticketAmt,
                    note: isPaidToday ? 'Thu tiền vé xé vé' : 'Hoàn tiền vé xé vé'
                });
                saveState();
            }
        };

        const _origPayWater = payWater;
        payWater = function (id) {
            const p = getPlayer(id);
            const b = p ? billOf(p) : null;
            _origPayWater(id);
            if (p && b && b.waterDue > 0) {
                recordPayment({
                    type: 'water',
                    customerName: p.name,
                    roomId: p.roomId,
                    courtName: getRoom(p.roomId)?.courtName || '',
                    amount: b.waterDue,
                    note: `Thu tiền nước (${b.debtQty} chai)`
                });
                saveState();
            }
        };

        const _origPayAll = payAll;
        payAll = function (id) {
            const p = getPlayer(id);
            const b = p ? billOf(p) : null;
            const unpaidOrders = p ? (state.settings?.orders || []).filter(o => o.pid === p.id && !o.paid) : [];
            const orderDue = unpaidOrders.reduce((sum, o) => sum + Math.max(0, num(o.amount)), 0);
            _origPayAll(id);
            const paidAt = Date.now();
            unpaidOrders.forEach(o => { if (o.paid && !o.paidAt) o.paidAt = paidAt; });
            // Đơn gọi đồ được thống kê riêng theo đơn; không ghi lặp số tiền đó vào paymentHistory.
            const baseDue = b ? Math.max(0, num(b.due) - orderDue) : 0;
            if (p && b && baseDue > 0) {
                const hasTicket = num(b.ticketDue) > 0;
                const hasWater = num(b.waterDue) > 0;
                recordPayment({
                    type: hasTicket && hasWater ? 'mixed' : (hasTicket ? 'ticket' : 'water'),
                    customerName: p.name,
                    roomId: p.roomId,
                    courtName: getRoom(p.roomId)?.courtName || '',
                    amount: baseDue,
                    method: 'cash',
                    note: `Thu phần vé/nước; đơn gọi đồ ghi nhận riêng`
                });
                saveState();
            } else if (unpaidOrders.length) {
                saveState();
            }
        };

        // Wrap switchTab, applyRoleUI, renderAll, normalizeState
        const _origNormalizeState = normalizeState;
        normalizeState = function (raw) {
            const st = _origNormalizeState(raw);
            ensureGroupCState(st);
            return st;
        };

        const _origApplyRoleUI = applyRoleUI;
        applyRoleUI = function () {
            if (!isGuest()) resetGuestUI();
            _origApplyRoleUI();
            const ro = isGuest() || isSpectator();
            document.getElementById('navBizGroup')?.classList.toggle('hidden', ro);
        };

        function renderAll() {
            ensureGroupCState(state);
            renderAllCore();
            const bb = document.getElementById('badge-bookings');
            if (bb) bb.textContent = (state.bookings || []).filter(b => b.status !== 'cancelled').length;
            if (currentTab === 'bookings') renderBookingsTab();
            if (currentTab === 'crm') renderCrmTab();
            if (currentTab === 'finance') renderFinanceTab();
            if (currentTab === 'courtPerf') renderCourtPerfTab();
            pzRunHooks('renderAll', this, arguments);
        }

        // ---------------- 1. PRICING & BOOKINGS ----------------
        function parseMins(hhmm) {
            const [h, m] = String(hhmm || '00:00').split(':').map(Number);
            return (h || 0) * 60 + (m || 0);
        }
        function calcPriceForSlot(facilityId, dateStr, startStr, endStr) {
            ensureGroupCState(state);
            const sMin = parseMins(startStr), eMin = parseMins(endStr);
            if (eMin <= sMin) return { hours: 0, gross: 0, breakdown: [] };
            const d = dateStr ? new Date(dateStr + 'T12:00:00') : new Date();
            const isWeekend = d.getDay() === 0 || d.getDay() === 6;
            const rules = (state.pricingRules || []).filter(r => (!r.facilityId || r.facilityId === facilityId) && (r.dayType === 'all' || (r.dayType === 'weekend' ? isWeekend : !isWeekend)));
            let gross = 0;
            for (let t = sMin; t < eMin; t += 30) {
                const match = rules.find(r => t >= parseMins(r.start) && t < parseMins(r.end));
                gross += (match ? num(match.pricePerHour, 150000) : 150000) / 2;
            }
            return { hours: (eMin - sMin) / 60, gross: Math.round(gross) };
        }
        function applyPromoCode(code, gross) {
            if (!code) return { discount: 0, promo: null };
            const today = dayKeyOf(Date.now());
            const p = (state.promotions || []).find(x => x.active && String(x.code).toUpperCase() === String(code).toUpperCase());
            if (!p) return { discount: 0, promo: null, err: 'Mã không tồn tại hoặc đã tắt' };
            if (p.endDate && today > p.endDate) return { discount: 0, promo: null, err: 'Mã đã hết hạn' };
            if (p.usedCount >= p.maxUses) return { discount: 0, promo: null, err: 'Mã đã hết lượt dùng' };
            if (gross < num(p.minOrder)) return { discount: 0, promo: null, err: `Đơn tối thiểu ${fmtMoney(p.minOrder)}` };
            const disc = p.type === 'percent' ? Math.round(gross * Math.min(100, num(p.value)) / 100) : Math.min(gross, num(p.value));
            return { discount: disc, promo: p };
        }

        function openPricingModal() {
            if (guardAdmin()) return;
            const facSel = document.getElementById('prFac');
            if (facSel) facSel.innerHTML = (state.settings.facilities || []).map(f => `<option value="${esc(f.id)}">${esc(f.code)} • ${esc(f.name)}</option>`).join('');
            document.getElementById('pricingModal').classList.remove('hidden');
        }
        function handleSavePricing(e) {
            if (guardAdmin(e)) return;
            state.pricingRules.push({
                id: uid('pr'),
                facilityId: document.getElementById('prFac').value,
                name: document.getElementById('prName').value.trim(),
                dayType: document.getElementById('prDayType').value,
                start: document.getElementById('prStart').value,
                end: document.getElementById('prEnd').value,
                pricePerHour: Math.max(0, num(document.getElementById('prPrice').value, 150000))
            });
            addAuditLog('Thêm khung giá: ' + document.getElementById('prName').value.trim());
            saveState(); closeModal('pricingModal'); renderBookingsTab(); toast('Đã lưu khung giá!', 'success');
        }
        function deletePricingRule(id) {
            if (guardAdmin()) return;
            state.pricingRules = state.pricingRules.filter(x => x.id !== id);
            saveState(); renderBookingsTab();
        }

        function openBookingModal() {
            if (guardAdmin()) return;
            const facSel = document.getElementById('bkFac');
            if (facSel) facSel.innerHTML = (state.settings.facilities || []).map(f => `<option value="${esc(f.id)}">${esc(f.code)} • ${esc(f.name)}</option>`).join('');
            const cSel = document.getElementById('bkCourt');
            if (cSel) cSel.innerHTML = (state.courts || []).map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
            document.getElementById('bkDate').value = dayKeyOf(Date.now());
            document.getElementById('bkCustName').value = '';
            document.getElementById('bkCustPhone').value = '';
            document.getElementById('bkPromo').value = '';
            document.getElementById('bkPaid').value = '0';
            calcBookingPreview();
            document.getElementById('bookingModal').classList.remove('hidden');
        }
        function calcBookingPreview() {
            const box = document.getElementById('bkPricePreview'); if (!box) return;
            const fid = document.getElementById('bkFac').value;
            const date = document.getElementById('bkDate').value;
            const st = document.getElementById('bkStart').value;
            const en = document.getElementById('bkEnd').value;
            const code = document.getElementById('bkPromo').value.trim().toUpperCase();
            const { hours, gross } = calcPriceForSlot(fid, date, st, en);
            const { discount, err } = applyPromoCode(code, gross);
            const net = Math.max(0, gross - discount);
            box.innerHTML = `<div class="flex justify-between"><span>Thời lượng: <b class="text-white">${hours} giờ</b></span><span>Tạm tính: <b>${fmtMoney(gross)}</b></span></div>` +
                (code ? `<div class="flex justify-between mt-1 ${err ? 'text-rose-400' : 'text-[#2dd4bf]'}"><span>Mã ${esc(code)}:</span><span>${err ? esc(err) : '-' + fmtMoney(discount)}</span></div>` : '') +
                `<div class="flex justify-between mt-1.5 pt-1.5 border-t border-[#40516a] font-bold text-sm"><span>Tổng thanh toán:</span><span class="text-[#2dd4bf] font-mono">${fmtMoney(net)}</span></div>`;
        }
        function handleSaveBooking(e) {
            if (guardAdmin(e)) return;
            const fid = document.getElementById('bkFac').value;
            const courtName = document.getElementById('bkCourt').value;
            const date = document.getElementById('bkDate').value;
            const start = document.getElementById('bkStart').value;
            const end = document.getElementById('bkEnd').value;
            if (parseMins(end) <= parseMins(start)) { toast('Giờ kết thúc phải lớn hơn giờ bắt đầu!', 'error'); return; }
            const conflict = state.bookings.some(b => b.status !== 'cancelled' && b.date === date && b.courtName === courtName && parseMins(start) < parseMins(b.end) && parseMins(end) > parseMins(b.start));
            if (conflict && !confirm(`${courtName} đã có lịch đặt trùng khung giờ ${start}–${end} ngày ${date}. Vẫn lưu?`)) return;
            const { hours, gross } = calcPriceForSlot(fid, date, start, end);
            const code = document.getElementById('bkPromo').value.trim().toUpperCase();
            const { discount, promo } = applyPromoCode(code, gross);
            const netAmount = Math.max(0, gross - discount);
            const paidAmount = Math.min(netAmount, Math.max(0, num(document.getElementById('bkPaid').value, 0)));
            const custName = document.getElementById('bkCustName').value.trim();
            const custPhone = document.getElementById('bkCustPhone').value.trim();
            const bk = {
                id: uid('bk'), facilityId: fid, courtName, date, start, end, hours,
                customerName: custName, customerPhone: custPhone,
                grossAmount: gross, discountAmount: discount, promoCode: promo ? promo.code : '',
                netAmount, paidAmount, status: 'confirmed', staffName: session.email || 'Chủ sân', createdAt: Date.now()
            };
            if (promo) promo.usedCount = (promo.usedCount || 0) + 1;
            state.bookings.unshift(bk);
            if (paidAmount > 0) recordPayment({ type: 'booking', customerName: custName, courtName, amount: paidAmount, note: `Đặt sân ${date} ${start}-${end}` });
            addAuditLog(`Đặt sân ${courtName} (${date} ${start}-${end}) cho ${custName}`);
            saveState(); closeModal('bookingModal'); renderBookingsTab(); toast('Đã đặt sân thành công!', 'success');
        }
        function payBookingRest(id) {
            if (guardAdmin()) return;
            const b = state.bookings.find(x => x.id === id); if (!b) return;
            const due = Math.max(0, b.netAmount - b.paidAmount); if (due <= 0) return;
            b.paidAmount = b.netAmount;
            recordPayment({ type: 'booking', customerName: b.customerName, courtName: b.courtName, amount: due, note: `Thu đủ đặt sân ${b.date} ${b.start}-${b.end}` });
            addAuditLog(`Thu đủ đặt sân ${fmtMoney(due)}: ${b.customerName}`);
            saveState(); renderBookingsTab(); toast('Đã thu đủ tiền đặt sân!', 'success');
        }
        function setBookingStatus(id, st) {
            if (guardAdmin()) return;
            const b = state.bookings.find(x => x.id === id); if (!b) return;
            b.status = st;
            saveState(); renderBookingsTab();
        }

        function renderBookingsTab() {
            ensureGroupCState(state);
            const facF = document.getElementById('bkFacFilter');
            if (facF && !facF.options.length) {
                facF.innerHTML = `<option value="">Tất cả cơ sở</option>` + (state.settings.facilities || []).map(f => `<option value="${esc(f.id)}">${esc(f.code)} • ${esc(f.name)}</option>`).join('');
            }
            const fid = facF?.value || '';
            const dFilter = document.getElementById('bkDateFilter')?.value || '';
            const sFilter = document.getElementById('bkStatusFilter')?.value || '';
            const today = dayKeyOf(Date.now());
            const list = state.bookings.filter(b => (!fid || b.facilityId === fid) && (!dFilter || b.date === dFilter) && (!sFilter || b.status === sFilter));

            document.getElementById('bkKpiToday').textContent = state.bookings.filter(b => b.date === today && b.status !== 'cancelled').length;
            document.getElementById('bkKpiTotal').textContent = state.bookings.filter(b => b.status !== 'cancelled').length;
            document.getElementById('bkKpiPaid').textContent = fmtMoney(state.bookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + num(b.paidAmount), 0));
            document.getElementById('bkKpiDue').textContent = fmtMoney(state.bookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + Math.max(0, num(b.netAmount) - num(b.paidAmount)), 0));

            const dayLbl = { all: 'T2–CN', weekday: 'T2–T6', weekend: 'T7–CN' };
            document.getElementById('pricingRulesGrid').innerHTML = state.pricingRules.filter(r => !fid || r.facilityId === fid).map(r => `
                <div class="p-3.5 rounded-xl bg-[#142238] border border-[#40516a] flex items-center justify-between gap-2">
                    <div>
                        <p class="font-bold text-white text-sm">${esc(r.name)}</p>
                        <p class="text-[11px] text-slate-400">${dayLbl[r.dayType] || 'T2–CN'} • ${esc(r.start)} – ${esc(r.end)}</p>
                    </div>
                    <div class="text-right">
                        <p class="font-mono font-extrabold text-[#2dd4bf] text-sm">${fmtMoney(r.pricePerHour)}/h</p>
                        <button type="button" onclick="deletePricingRule('${esc(r.id)}')" class="text-[10px] text-rose-400 hover:underline">Xóa</button>
                    </div>
                </div>`).join('') || '<p class="text-xs text-slate-500">Chưa có khung giá.</p>';

            const stMap = {
                confirmed: '<span class="px-2 py-0.5 rounded bg-cyan-500/15 text-cyan-300 font-bold">Đã đặt</span>',
                checked_in: '<span class="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-bold">Đang dùng</span>',
                completed: '<span class="px-2 py-0.5 rounded bg-[#2dd4bf]/15 text-[#2dd4bf] font-bold">Hoàn tất</span>',
                cancelled: '<span class="px-2 py-0.5 rounded bg-rose-500/15 text-rose-300 font-bold">Đã hủy</span>'
            };
            document.getElementById('bookingsTableBody').innerHTML = list.map(b => {
                const due = Math.max(0, b.netAmount - b.paidAmount);
                const fac = (state.settings.facilities || []).find(f => f.id === b.facilityId)?.code || 'CS1';
                return `<tr>
                    <td class="py-2 px-3 font-mono text-white">${esc(b.date)}<div class="text-[10px] text-[#22d3ee]">${esc(b.start)} – ${esc(b.end)} (${b.hours}h)</div></td>
                    <td class="py-2 px-3"><b class="text-white">${esc(b.courtName)}</b><div class="text-[10px] text-slate-500">${esc(fac)}</div></td>
                    <td class="py-2 px-3 text-white font-semibold">${esc(b.customerName)}<div class="text-[10px] text-slate-400 font-normal">${esc(b.customerPhone || '')}</div></td>
                    <td class="py-2 px-3 text-right font-mono">${fmtMoney(b.netAmount)}${b.promoCode ? `<div class="text-[10px] text-[#2dd4bf]">Mã ${esc(b.promoCode)} (-${fmtMoney(b.discountAmount)})</div>` : ''}</td>
                    <td class="py-2 px-3 text-right font-mono"><span class="text-emerald-400">${fmtMoney(b.paidAmount)}</span>${due > 0 ? `<div class="text-[10px] text-amber-300">Nợ ${fmtMoney(due)}</div>` : ''}${b.paymentStatus === 'partial' ? '<div class="text-[10px] text-amber-300">Chuyển khoản 1 phần</div>' : b.paymentStatus === 'paid' ? '<div class="text-[10px] text-emerald-300">Đã chuyển khoản</div>' : ''}</td>
                    <td class="py-2 px-3 text-center">${stMap[b.status] || b.status}</td>
                    <td class="py-2 px-3 text-right space-x-1 whitespace-nowrap">
                        ${due > 0 && b.status !== 'cancelled' ? `<button onclick="openBookingQrModal('${esc(b.id)}')" class="px-2 py-1 rounded bg-cyan-500/20 text-cyan-300 font-bold">QR SePay</button><button onclick="payBookingRest('${esc(b.id)}')" class="px-2 py-1 rounded bg-[#2dd4bf]/20 text-[#2dd4bf] font-bold">Thu đủ</button>` : ''}
                        ${b.status === 'confirmed' ? `<button onclick="setBookingStatus('${esc(b.id)}','checked_in')" class="px-2 py-1 rounded bg-emerald-500/20 text-emerald-300 font-bold">Nhận sân</button>` : ''}
                        ${b.status === 'checked_in' ? `<button onclick="setBookingStatus('${esc(b.id)}','completed')" class="px-2 py-1 rounded bg-cyan-500/20 text-cyan-300 font-bold">Hoàn tất</button>` : ''}
                        ${b.status !== 'cancelled' && b.status !== 'completed' ? `<button onclick="setBookingStatus('${esc(b.id)}','cancelled')" class="px-2 py-1 rounded bg-rose-500/15 text-rose-300 font-bold">Hủy</button>` : ''}
                    </td>
                </tr>`;
            }).join('') || '<tr><td colspan="7" class="py-6 text-center text-slate-500">Chưa có lịch đặt sân nào.</td></tr>';
        }

        // ---------------- 2. CRM: MEMBERS, PLANS, PROMOS ----------------
        function openPlanModal() { if (guardAdmin()) return; document.getElementById('planModal').classList.remove('hidden'); }
        function handleSavePlan(e) {
            if (guardAdmin(e)) return;
            state.memberPlans.push({
                id: uid('mp'),
                name: document.getElementById('plName').value.trim(),
                price: Math.max(0, num(document.getElementById('plPrice').value)),
                durationDays: Math.max(1, num(document.getElementById('plDays').value, 30)),
                discountPct: Math.min(100, Math.max(0, num(document.getElementById('plDiscount').value))),
                freeHours: Math.max(0, num(document.getElementById('plFreeHours').value))
            });
            saveState(); closeModal('planModal'); renderCrmTab(); toast('Đã thêm gói thành viên!', 'success');
        }
        function openMembershipModal() {
            if (guardAdmin()) return;
            document.getElementById('msPlan').innerHTML = state.memberPlans.map(p => `<option value="${esc(p.id)}">${esc(p.name)} — ${fmtMoney(p.price)}</option>`).join('');
            document.getElementById('msStart').value = dayKeyOf(Date.now());
            document.getElementById('membershipModal').classList.remove('hidden');
        }
        function handleSaveMembership(e) {
            if (guardAdmin(e)) return;
            const plan = state.memberPlans.find(p => p.id === document.getElementById('msPlan').value);
            if (!plan) return;
            const startDate = document.getElementById('msStart').value;
            const endDate = dayAdd(startDate, plan.durationDays);
            const name = document.getElementById('msName').value.trim();
            const phone = document.getElementById('msPhone').value.trim();
            state.memberships.unshift({
                id: uid('ms'), customerName: name, customerPhone: phone,
                planId: plan.id, planName: plan.name, startDate, endDate,
                remainingFreeHours: plan.freeHours, paidAmount: plan.price, status: 'active'
            });
            recordPayment({ type: 'membership', customerName: name, amount: plan.price, note: `Đăng ký ${plan.name}` });
            addAuditLog(`Đăng ký thành viên ${name} — ${plan.name}`);
            saveState(); closeModal('membershipModal'); renderCrmTab(); toast('Đã kích hoạt thành viên!', 'success');
        }
        function openPromoModal() {
            if (guardAdmin()) return;
            document.getElementById('pmEnd').value = dayAdd(dayKeyOf(Date.now()), 30);
            document.getElementById('promoModal').classList.remove('hidden');
        }
        function handleSavePromo(e) {
            if (guardAdmin(e)) return;
            const code = document.getElementById('pmCode').value.trim().toUpperCase();
            if (state.promotions.some(x => x.code === code)) { toast('Mã giảm giá đã tồn tại!', 'error'); return; }
            state.promotions.unshift({
                id: uid('pm'), code,
                type: document.getElementById('pmType').value,
                value: Math.max(1, num(document.getElementById('pmValue').value)),
                minOrder: Math.max(0, num(document.getElementById('pmMin').value)),
                maxUses: Math.max(1, num(document.getElementById('pmMax').value, 50)),
                usedCount: 0, endDate: document.getElementById('pmEnd').value, active: true
            });
            saveState(); closeModal('promoModal'); renderCrmTab(); toast('Đã tạo mã giảm giá!', 'success');
        }
        function togglePromoActive(id) {
            if (guardAdmin()) return;
            const p = state.promotions.find(x => x.id === id); if (!p) return;
            p.active = !p.active; saveState(); renderCrmTab();
        }
        /* PZ hook registry: one definition per render function, ordered post-hooks. */
        window.PZ_HOOKS = window.PZ_HOOKS || {};
        function pzAfter(name, fn) { (window.PZ_HOOKS[name] = window.PZ_HOOKS[name] || []).push(fn); }
        function pzRunHooks(name, ctx, args) {
            (window.PZ_HOOKS[name] || []).forEach(fn => { try { fn.apply(ctx, args); } catch (e) { console.warn('[PZ hook ' + name + ']', e); } });
        }

        function renderCrmTab() {
            ensureGroupCState(state);
            const today = dayKeyOf(Date.now());
            const activeMs = state.memberships.filter(m => m.endDate >= today);
            const memberPhones = new Set(activeMs.map(m => digitsOf(m.customerPhone)).filter(Boolean));

            // Build repeat customers map from players + bookings
            const cust = {};
            const touch = (name, phone, spent, dateStr) => {
                const k = digitsOf(phone) || nameKey(name);
                const c = cust[k] = cust[k] || { name, phone: phone || '', visits: 0, spent: 0, lastDate: '' };
                c.visits++; c.spent += spent;
                if (dateStr && dateStr > c.lastDate) c.lastDate = dateStr;
            };
            state.players.filter(p => p.approved !== false).forEach(p => touch(p.name, p.phone, billOf(p).paid, today));
            state.bookings.filter(b => b.status !== 'cancelled').forEach(b => touch(b.customerName, b.customerPhone, num(b.paidAmount), b.date));
            const custArr = Object.values(cust).sort((a, b) => b.visits - a.visits || b.spent - a.spent);
            const repeatCount = custArr.filter(c => c.visits >= 2).length;
            const retPct = custArr.length ? Math.round((repeatCount / custArr.length) * 100) : 0;

            (document.getElementById('crmKpiMembers')||{}).textContent = activeMs.length;
            document.getElementById('crmKpiRepeat').textContent = repeatCount;
            document.getElementById('crmKpiRetention').textContent = retPct + '%';
            document.getElementById('crmKpiPromos').textContent = state.promotions.filter(p => p.active && (!p.endDate || p.endDate >= today)).length;

            (document.getElementById('memberPlansGrid')||{}).innerHTML = state.memberPlans.map(p => `
                <div class="p-4 rounded-xl bg-[#142238] border border-[#40516a] space-y-1">
                    <p class="font-display font-bold text-white">${esc(p.name)}</p>
                    <p class="font-mono font-extrabold text-xl text-[#2dd4bf]">${fmtMoney(p.price)} <span class="text-[11px] font-normal text-slate-400">/ ${p.durationDays} ngày</span></p>
                    <p class="text-[11px] text-[#22d3ee]">Giảm ${p.discountPct}% đặt sân • Tặng ${p.freeHours}h chơi</p>
                </div>`).join('');

            (document.getElementById('membershipsTableBody')||{}).innerHTML = state.memberships.map(m => {
                const ok = m.endDate >= today;
                return `<tr>
                    <td class="py-2 px-3 font-semibold text-white">${esc(m.customerName)}<div class="text-[10px] text-slate-400">${esc(m.customerPhone)}</div></td>
                    <td class="py-2 px-3">${esc(m.planName)}</td>
                    <td class="py-2 px-3 text-center font-mono">${esc(m.startDate)} → ${esc(m.endDate)}</td>
                    <td class="py-2 px-3 text-center font-mono text-[#22d3ee]">${m.remainingFreeHours}h</td>
                    <td class="py-2 px-3 text-right font-mono text-emerald-400">${fmtMoney(m.paidAmount)}${Math.max(0, num(m.totalAmount, num(state.memberPlans.find(x => x.id === m.planId)?.price, num(m.paidAmount))) - num(m.paidAmount)) > 0 ? `<div class="text-[10px] text-amber-300">Còn nợ ${fmtMoney(Math.max(0, num(m.totalAmount, num(state.memberPlans.find(x => x.id === m.planId)?.price, num(m.paidAmount))) - num(m.paidAmount)))}</div>` : ''}</td>
                    <td class="py-2 px-3 text-center">${ok ? '<span class="text-emerald-400 font-bold">Còn hạn</span>' : '<span class="text-rose-400 font-bold">Hết hạn</span>'}</td>
                    <td class="py-2 px-3 text-right">${Math.max(0, num(m.totalAmount, num(state.memberPlans.find(x => x.id === m.planId)?.price, num(m.paidAmount))) - num(m.paidAmount)) > 0 ? `<button onclick="openMembershipQrModal('${esc(m.id)}')" class="px-2 py-1 rounded bg-cyan-500/20 text-cyan-300 font-bold">QR SePay</button>` : ''} ${m.remainingFreeHours > 0 ? `<button onclick="useMemberFreeHour('${esc(m.id)}')" class="px-2 py-1 rounded bg-[#22d3ee]/20 text-[#22d3ee] font-bold">Trừ 1h</button>` : '—'}</td>
                </tr>`;
            }).join('') || '<tr><td colspan="7" class="py-5 text-center text-slate-500">Chưa có khách đăng ký gói thành viên.</td></tr>';

            document.getElementById('repeatCustomersBody').innerHTML = custArr.slice(0, 30).map(c => {
                const isMem = memberPhones.has(digitsOf(c.phone));
                return `<tr>
                    <td class="py-2 px-3 font-semibold text-white">${esc(c.name)}<div class="text-[10px] text-slate-400">${esc(c.phone || '—')}</div></td>
                    <td class="py-2 px-3 text-center">${isMem ? '<span class="px-2 py-0.5 rounded bg-[#2dd4bf]/15 text-[#2dd4bf] font-bold">💎 Thành viên</span>' : '<span class="px-2 py-0.5 rounded bg-slate-800 text-slate-300">Vãng lai</span>'}</td>
                    <td class="py-2 px-3 text-center font-mono font-bold text-[#22d3ee]">${c.visits} lần</td>
                    <td class="py-2 px-3 text-center font-mono text-slate-400">${esc(c.lastDate || '—')}</td>
                    <td class="py-2 px-3 text-right font-mono text-emerald-400">${fmtMoney(c.spent)}</td>
                </tr>`;
            }).join('') || '<tr><td colspan="5" class="py-5 text-center text-slate-500">Chưa có dữ liệu khách hàng.</td></tr>';

            document.getElementById('promosTableBody').innerHTML = state.promotions.map(p => `<tr>
                <td class="py-2 px-3 font-mono font-bold text-[#2dd4bf]">${esc(p.code)}</td>
                <td class="py-2 px-3">${p.type === 'percent' ? p.value + '%' : fmtMoney(p.value)}</td>
                <td class="py-2 px-3 text-right font-mono">${fmtMoney(p.minOrder)}</td>
                <td class="py-2 px-3 text-center font-mono">${p.usedCount}/${p.maxUses}</td>
                <td class="py-2 px-3 text-center font-mono">${esc(p.endDate || '—')}</td>
                <td class="py-2 px-3 text-center">${p.active ? '<span class="text-emerald-400 font-bold">Đang bật</span>' : '<span class="text-slate-500">Đã tắt</span>'}</td>
                <td class="py-2 px-3 text-right"><button onclick="togglePromoActive('${esc(p.id)}')" class="px-2 py-1 rounded pz-btn-sub font-bold">${p.active ? 'Tắt' : 'Bật'}</button></td>
            </tr>`).join('') || '<tr><td colspan="7" class="py-5 text-center text-slate-500">Chưa có mã giảm giá nào.</td></tr>';
            pzRunHooks('renderCrmTab', this, arguments);
        }
        function useMemberFreeHour(id) {
            if (guardAdmin()) return;
            const m = state.memberships.find(x => x.id === id);
            if (!m || m.remainingFreeHours < 1) return;
            m.remainingFreeHours -= 1;
            saveState(); renderCrmTab(); toast(`Đã trừ 1 giờ tặng của ${m.customerName}.`, 'info');
        }

        // ---------------- 3. FINANCE & PROFIT ----------------
        function openExpenseModal() {
            if (guardAdmin()) return;
            document.getElementById('exDate').value = dayKeyOf(Date.now());
            document.getElementById('exFac').innerHTML = (state.settings.facilities || []).map(f => `<option value="${esc(f.id)}">${esc(f.code)} • ${esc(f.name)}</option>`).join('');
            document.getElementById('exTitle').value = '';
            document.getElementById('exAmount').value = '';
            document.getElementById('expenseModal').classList.remove('hidden');
        }
        function handleSaveExpense(e) {
            if (guardAdmin(e)) return;
            state.expenses.unshift({
                id: uid('ex'),
                date: document.getElementById('exDate').value,
                category: document.getElementById('exCat').value,
                facilityId: document.getElementById('exFac').value,
                title: document.getElementById('exTitle').value.trim(),
                amount: Math.max(0, num(document.getElementById('exAmount').value)),
                staffName: session.email || 'Chủ sân'
            });
            addAuditLog('Ghi nhận chi phí: ' + document.getElementById('exTitle').value.trim());
            saveState(); closeModal('expenseModal'); renderFinanceTab(); toast('Đã ghi nhận chi phí!', 'success');
        }
        function deleteExpense(id) {
            if (guardAdmin()) return;
            state.expenses = state.expenses.filter(x => x.id !== id);
            saveState(); renderFinanceTab();
        }
        function finModeChanged() {
            const mode = document.getElementById('finMode')?.value || 'month';
            const show = (id, on) => document.getElementById(id)?.classList.toggle('hidden', !on);
            show('finDayFilter', mode === 'day'); show('finMonthFilter', mode === 'month'); show('finYearFilter', mode === 'year');
            renderFinanceTab();
        }
        function renderFinanceTab() {
            ensureGroupCState(state);
            const today = dayKeyOf(Date.now());
            const mode = document.getElementById('finMode')?.value || 'month';
            const df = document.getElementById('finDayFilter'), mf = document.getElementById('finMonthFilter'), yf = document.getElementById('finYearFilter');
            if (df && !df.value) df.value = today;
            if (mf && !mf.value) mf.value = today.slice(0, 7);
            if (yf && !yf.value) yf.value = today.slice(0, 4);
            // tiền tố ngày để lọc: YYYY-MM-DD / YYYY-MM / YYYY / '' (tất cả)
            const month = mode === 'day' ? (df?.value || '') : mode === 'month' ? (mf?.value || '') : mode === 'year' ? String(yf?.value || '') : '';
            const periodLabel = mode === 'day' ? 'ngày này' : mode === 'month' ? 'tháng này' : mode === 'year' ? 'năm này' : 'kỳ này';

            const payInMonth = state.paymentHistory.filter(p => !month || String(p.date || '').startsWith(month));
            const expInMonth = state.expenses.filter(e => !month || String(e.date || '').startsWith(month));

            // Fallback live revenue from players + bookings if paymentHistory empty
            let rev = payInMonth.reduce((s, p) => s + num(p.amount), 0);
            if (!state.paymentHistory.length) {
                rev = state.players.filter(p => p.approved !== false).reduce((s, p) => s + billOf(p).paid, 0)
                    + state.bookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + num(b.paidAmount), 0)
                    + state.memberships.reduce((s, m) => s + num(m.paidAmount), 0);
            }
            const exp = expInMonth.reduce((s, e) => s + num(e.amount), 0);
            const profit = rev - exp;
            const debt = state.players.filter(p => p.approved !== false).reduce((s, p) => s + billOf(p).due, 0)
                + state.bookings.filter(b => b.status !== 'cancelled').reduce((s, b) => s + Math.max(0, num(b.netAmount) - num(b.paidAmount)), 0);

            document.getElementById('finKpiRev').textContent = fmtMoney(rev);
            document.getElementById('finKpiExp').textContent = fmtMoney(exp);
            const pEl = document.getElementById('finKpiProfit');
            pEl.textContent = fmtMoney(profit);
            pEl.className = 'font-display font-extrabold text-2xl mt-1 ' + (profit >= 0 ? 'text-[#2dd4bf]' : 'text-rose-400');
            document.getElementById('finKpiDebt').textContent = fmtMoney(debt);

            const byCourt = {}, byRoom = {}, byStaff = {};
            const addMap = (m, k, v) => { k = k || 'Chưa phân loại'; m[k] = (m[k] || 0) + num(v); };
            payInMonth.forEach(p => {
                addMap(byCourt, p.courtName || 'Khác', p.amount);
                addMap(byRoom, p.roomId ? (getRoom(p.roomId)?.code || p.roomId) : 'Đặt sân / TV', p.amount);
                addMap(byStaff, p.staffName || 'Chủ sân', p.amount);
            });
            const renderKv = (elId, obj) => {
                const entries = Object.entries(obj).sort((a, b) => b[1] - a[1]);
                document.getElementById(elId).innerHTML = entries.length
                    ? entries.map(([k, v]) => `<div class="flex justify-between p-2 rounded bg-[#142238] border border-[#40516a]"><span class="text-slate-200 truncate">${esc(k)}</span><b class="font-mono text-[#2dd4bf]">${fmtMoney(v)}</b></div>`).join('')
                    : '<p class="text-slate-500">Chưa có giao dịch trong kỳ.</p>';
            };
            renderKv('finRevByCourt', byCourt);
            renderKv('finRevByRoom', byRoom);
            renderKv('finRevByStaff', byStaff);

            const catSum = {};
            expInMonth.forEach(e => catSum[e.category] = (catSum[e.category] || 0) + num(e.amount));
            document.getElementById('finExpBreakdown').textContent = Object.entries(catSum).map(([k, v]) => `${EXP_CATS[k] || k}: ${fmtMoney(v)}`).join(' • ');

            document.getElementById('expensesTableBody').innerHTML = expInMonth.map(e => {
                const fac = (state.settings.facilities || []).find(f => f.id === e.facilityId)?.code || 'CS1';
                return `<tr>
                    <td class="py-2 px-3 font-mono">${esc(e.date)}</td>
                    <td class="py-2 px-3">${EXP_CATS[e.category] || esc(e.category)}</td>
                    <td class="py-2 px-3 text-white font-semibold">${esc(e.title)}</td>
                    <td class="py-2 px-3 text-slate-400">${esc(fac)}</td>
                    <td class="py-2 px-3 text-right font-mono text-rose-300 font-bold">${fmtMoney(e.amount)}</td>
                    <td class="py-2 px-3 text-right"><button onclick="deleteExpense('${esc(e.id)}')" class="text-rose-400 hover:underline font-bold">Xóa</button></td>
                </tr>`;
            }).join('') || `<tr><td colspan="6" class="py-5 text-center text-slate-500">Chưa có khoản chi phí nào trong ${periodLabel}.</td></tr>`;

            const typeF = document.getElementById('payHistTypeFilter')?.value || '';
            const pRows = payInMonth.filter(p => !typeF || p.type === typeF).slice(0, 300);
            document.getElementById('paymentHistoryBody').innerHTML = pRows.map(p => `<tr>
                <td class="py-2 px-3 font-mono text-slate-400">${esc(p.date)} ${esc(p.time)}</td>
                <td class="py-2 px-3">${PAY_TYPES[p.type] || esc(p.type)}</td>
                <td class="py-2 px-3 text-white font-semibold">${esc(p.customerName)}</td>
                <td class="py-2 px-3 text-slate-300">${esc(p.courtName || (p.roomId ? (getRoom(p.roomId)?.code || '') : '—'))}</td>
                <td class="py-2 px-3 text-slate-400">${esc(p.staffName)}</td>
                <td class="py-2 px-3 text-right font-mono font-bold ${p.amount >= 0 ? 'text-emerald-400' : 'text-rose-400'}">${fmtMoney(p.amount)}</td>
                <td class="py-2 px-3 text-right"><button onclick="deletePaymentRecord('${esc(p.id)}')" class="text-rose-400 hover:underline font-bold">Xóa</button></td>
            </tr>`).join('') || '<tr><td colspan="7" class="py-5 text-center text-slate-500">Chưa có lịch sử thanh toán.</td></tr>';
        }

        // ---------------- 4. COURT PERFORMANCE REPORT ----------------
        function renderCourtPerfTab() {
            ensureGroupCState(state);
            const rangeVal = document.getElementById('cpRangeFilter')?.value || '30';
            const days = rangeVal === 'all' ? 30 : Math.max(1, parseInt(rangeVal, 10));
            const cutoff = rangeVal === 'all' ? '0000-00-00' : dayAdd(dayKeyOf(Date.now()), -(days - 1));
            const openHoursPerDay = 16; // 06:00 - 22:00

            const courtMap = {};
            const ensureC = name => {
                const k = String(name || 'Sân 1').trim();
                if (!courtMap[k]) courtMap[k] = { name: k, count: 0, hours: 0, revenue: 0 };
                return courtMap[k];
            };
            (state.courts || []).forEach(c => ensureC(c.name));

            const hourly = {};
            for (let h = 6; h < 22; h++) hourly[h] = { hour: h, count: 0, revenue: 0 };

            // From bookings
            state.bookings.filter(b => b.status !== 'cancelled' && b.date >= cutoff).forEach(b => {
                const c = ensureC(b.courtName);
                c.count++; c.hours += num(b.hours, 1); c.revenue += num(b.netAmount, 0);
                const [startH, startM] = String(b.start || '18:00').split(':').map(Number);
                const [endH, endM] = String(b.end || '').split(':').map(Number);
                const startMin = (Number(startH) || 0) * 60 + (Number(startM) || 0);
                const endMin = (Number(endH) || 0) * 60 + (Number(endM) || 0);
                const duration = Math.max(0, endMin - startMin);
                const gross = num(b.netAmount, 0);
                if (duration > 0) {
                    const firstHour = Math.floor(startMin / 60);
                    if (hourly[firstHour]) hourly[firstHour].count++;
                    for (let hour = Math.floor(startMin / 60); hour <= Math.floor((endMin - 1) / 60); hour++) {
                        const overlap = Math.max(0, Math.min(endMin, (hour + 1) * 60) - Math.max(startMin, hour * 60));
                        if (hourly[hour] && overlap) hourly[hour].revenue += gross * overlap / duration;
                    }
                }
            });

            // Không quy đổi trận Xé Vé thành doanh thu ước tính. Doanh thu/giờ cao điểm
            // chỉ lấy từ booking có số tiền thực tế; trận đấu chỉ là hoạt động thể thao,
            // không phải một giao dịch thuê sân riêng.

            const rows = Object.values(courtMap).map(c => {
                c.util = Math.min(100, Math.round((c.hours / Math.max(1, openHoursPerDay * days)) * 100));
                c.revPerHr = c.hours > 0 ? Math.round(c.revenue / c.hours) : 0;
                return c;
            }).sort((a, b) => b.revenue - a.revenue || b.hours - a.hours);

            const hot = rows[0];
            const cold = [...rows].sort((a, b) => a.hours - b.hours)[0];
            const peakHr = Object.values(hourly).sort((a, b) => b.revenue - a.revenue)[0];

            document.getElementById('cpHighlightsGrid').innerHTML = `
                <div class="pz-card p-4 border-l-4 border-l-[#2dd4bf]"><p class="text-[11px] text-[#2dd4bf] font-bold uppercase">🔥 Sân có thời lượng đặt nhiều nhất</p><p class="font-display font-extrabold text-xl text-white mt-1">${hot ? esc(hot.name) : '—'}</p><p class="text-xs text-slate-400 mt-0.5">${hot ? `${hot.hours.toFixed(1)}h • Doanh thu ${fmtMoney(hot.revenue)}` : ''}</p></div>
                <div class="pz-card p-4 border-l-4 border-l-amber-400"><p class="text-[11px] text-amber-300 font-bold uppercase">⚠️ Sân có thời lượng đặt ít nhất</p><p class="font-display font-extrabold text-xl text-white mt-1">${cold ? esc(cold.name) : '—'}</p><p class="text-xs text-slate-400 mt-0.5">${cold ? `Đặt ${cold.hours.toFixed(1)}h (${cold.util}% công suất đặt)` : ''}</p></div>
                <div class="pz-card p-4 border-l-4 border-l-[#22d3ee]"><p class="text-[11px] text-[#22d3ee] font-bold uppercase">💰 Khung giờ doanh thu đặt sân cao nhất</p><p class="font-display font-extrabold text-xl text-white mt-1">${peakHr && peakHr.revenue > 0 ? `${String(peakHr.hour).padStart(2,'0')}:00 – ${String(peakHr.hour+1).padStart(2,'0')}:00` : 'Chưa có dữ liệu'}</p><p class="text-xs text-slate-400 mt-0.5">${peakHr && peakHr.revenue > 0 ? `${fmtMoney(peakHr.revenue)} (${peakHr.count} lượt)` : ''}</p></div>`;

            document.getElementById('cpCourtTableBody').innerHTML = rows.map(c => {
                const tag = c.util >= 60 ? '<span class="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-bold">Sân hot</span>'
                    : c.util >= 25 ? '<span class="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-bold">Ổn định</span>'
                    : '<span class="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 font-bold">Cần đẩy khuyến mãi</span>';
                return `<tr>
                    <td class="py-2.5 px-3 font-bold text-white">${esc(c.name)}</td>
                    <td class="py-2.5 px-3 text-center font-mono">${c.count}</td>
                    <td class="py-2.5 px-3 text-center font-mono text-[#22d3ee]">${c.hours.toFixed(1)}h</td>
                    <td class="py-2.5 px-3 text-center font-mono font-bold">${c.util}%</td>
                    <td class="py-2.5 px-3 text-right font-mono text-[#2dd4bf] font-bold">${fmtMoney(c.revenue)}</td>
                    <td class="py-2.5 px-3 text-right font-mono">${fmtMoney(c.revPerHr)}/h</td>
                    <td class="py-2.5 px-3 text-center">${tag}</td>
                </tr>`;
            }).join('');

            const maxRev = Math.max(1, ...Object.values(hourly).map(h => h.revenue));
            document.getElementById('cpHourlyBars').innerHTML = Object.values(hourly).map(h => {
                const pct = h.revenue > 0 ? Math.max(4, Math.round((h.revenue / maxRev) * 100)) : 0;
                return `<div class="space-y-0.5">
                    <div class="flex justify-between"><span>${String(h.hour).padStart(2,'0')}:00 – ${String(h.hour+1).padStart(2,'0')}:00</span><span class="font-mono"><b class="text-[#2dd4bf]">${fmtMoney(h.revenue)}</b> <span class="text-slate-500">(${h.count} lượt)</span></span></div>
                    <div class="h-2 rounded-full bg-[#142238] border border-[#40516a] overflow-hidden"><div class="h-full rounded-full pz-progress-bar" style="width:${pct}%"></div></div>
                </div>`;
            }).join('');
        }
    
