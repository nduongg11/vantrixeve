(function() {
  const STORE_KEY = 'pz_nhom_d_v1';
  const defaultState = {
    items: [
      { id: 'nuoc', name: 'Nước', unit: 'chai', price: 10000, inQty: 0, outQty: 0, damagedQty: 0, lostQty: 0 },
      { id: 'banhbao', name: 'Bánh bao', unit: 'cái', price: 15000, inQty: 0, outQty: 0, damagedQty: 0, lostQty: 0 },
      { id: 'ca', name: 'Cá', unit: 'phần', price: 25000, inQty: 0, outQty: 0, damagedQty: 0, lostQty: 0 },
      { id: 'khac', name: 'Vật phẩm khác', unit: 'phần', price: 10000, inQty: 0, outQty: 0, damagedQty: 0, lostQty: 0 }
    ],
    rules: [
      { id: 'gl2', name: 'Giao lưu (2 phần cho đội thắng)', mode: 'fixed_team', qty: 2, payer: 'losers_even' },
      { id: 'pw1', name: 'Mỗi người thắng 1 phần', mode: 'per_winner', qty: 1, payer: 'losers_even' },
      { id: 'pl1', name: 'Mỗi người thua nộp 1 phần', mode: 'per_loser', qty: 1, payer: 'losers_even' }
    ],
    matches: [],
    stockLogs: [],
    outsideTx: [],
    closings: [],
    audit: []
  };

  let state = load();
  function load() {
    try {
      const raw = localStorage.getItem(STORE_KEY);
      return raw ? Object.assign({}, defaultState, JSON.parse(raw)) : JSON.parse(JSON.stringify(defaultState));
    } catch { return JSON.parse(JSON.stringify(defaultState)); }
  }
  function save() { localStorage.setItem(STORE_KEY, JSON.stringify(state)); }
  const uid = () => 'D' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const nowStr = () => new Date().toLocaleString('vi-VN');
  const parseNames = s => s.split(',').map(x => x.trim()).filter(Boolean);
  const fmt = n => Number(n || 0).toLocaleString('vi-VN');
  const itemById = id => state.items.find(i => i.id === id);
  const ruleById = id => state.rules.find(r => r.id === id);
  const stockRemain = it => +(it.inQty - it.outQty - it.damagedQty - it.lostQty).toFixed(2);

  function calcAllocation(rule, winners, losers) {
    let total = 0;
    if (rule.mode === 'fixed_team') total = rule.qty;
    else if (rule.mode === 'per_winner') total = rule.qty * winners.length;
    else if (rule.mode === 'per_loser') total = rule.qty * losers.length;
    const perWinner = winners.length ? +(total / winners.length).toFixed(2) : 0;
    const perLoser = (rule.payer === 'losers_even' && losers.length) ? +(total / losers.length).toFixed(2) : 0;
    return { total: +total.toFixed(2), perWinner, perLoser };
  }

  function pushAudit(action, detail, undoType, payload) {
    state.audit.unshift({ id: uid(), time: nowStr(), action, detail, undoType, payload, undone: false });
  }

  function undoEntry(auditId) {
    const entry = state.audit.find(a => a.id === auditId);
    if (!entry || entry.undone) return;
    if (entry.undoType === 'match') {
      const m = state.matches.find(x => x.id === entry.payload.id);
      if (m) {
        const it = itemById(m.itemId);
        if (it) it.outQty = +(it.outQty - m.totalQty).toFixed(2);
        state.matches = state.matches.filter(x => x.id !== m.id);
      }
    } else if (entry.undoType === 'stock') {
      const l = state.stockLogs.find(x => x.id === entry.payload.id);
      if (l) {
        const it = itemById(l.itemId);
        if (it) {
          if (l.type === 'in') it.inQty -= l.qty;
          else if (l.type === 'out') it.outQty -= l.qty;
          else if (l.type === 'damaged') it.damagedQty -= l.qty;
          else if (l.type === 'lost') it.lostQty -= l.qty;
        }
        state.stockLogs = state.stockLogs.filter(x => x.id !== l.id);
      }
    } else if (entry.undoType === 'outside') {
      const o = state.outsideTx.find(x => x.id === entry.payload.id);
      if (o) {
        const it = itemById(o.itemId);
        if (it) {
          if (o.kind === 'receive') it.outQty -= o.qty;
          else it.inQty -= o.qty;
        }
        state.outsideTx = state.outsideTx.filter(x => x.id !== o.id);
      }
    }
    entry.undone = true;
    save(); renderAll();
  }

  function updatePreview() {
    const rule = ruleById(document.getElementById('pzd-m-rule').value);
    const it = itemById(document.getElementById('pzd-m-item').value);
    const winners = parseNames(document.getElementById('pzd-m-winners').value);
    const losers = parseNames(document.getElementById('pzd-m-losers').value);
    const el = document.getElementById('pzd-m-preview');
    if (!rule || !it || !winners.length) {
      el.textContent = 'Nhập đội thắng/thua để xem trước mức phân bổ chính xác cho từng thành viên.';
      return;
    }
    const a = calcAllocation(rule, winners, losers);
    el.innerHTML = `Tổng: <b>${a.total} ${it.unit} ${it.name}</b> — Mỗi người thắng (<b>${winners.join(', ')}</b>) nhận <b>${a.perWinner} ${it.unit}</b>` +
      (rule.payer === 'losers_even' && losers.length ? `; mỗi người thua (<b>${losers.join(', ')}</b>) nộp <b>${a.perLoser} ${it.unit}</b>.` : `; nguồn: <b>Quỹ sân</b>.`);
  }

  function renderSelects() {
    const itemOpts = state.items.map(i => `<option value="${i.id}">${i.name} (tồn: ${stockRemain(i)} ${i.unit})</option>`).join('');
    ['pzd-m-item', 'pzd-s-item', 'pzd-o-item'].forEach(id => {
      const el = document.getElementById(id);
      const cur = el.value;
      el.innerHTML = itemOpts;
      if (cur && itemById(cur)) el.value = cur;
    });
    const rEl = document.getElementById('pzd-m-rule');
    const rCur = rEl.value;
    rEl.innerHTML = state.rules.map(r => `<option value="${r.id}">${r.name}</option>`).join('');
    if (rCur && ruleById(rCur)) rEl.value = rCur;
  }

  function renderAll() {
    renderSelects();
    updatePreview();

    document.getElementById('pzd-m-table').innerHTML =
      `<thead><tr><th>Thời gian</th><th>Trận</th><th>Vật phẩm</th><th>Đội thắng (+nhận)</th><th>Đội thua (-nộp)</th><th>Ca / NV</th></tr></thead><tbody>` +
      (state.matches.map(m => {
        const it = itemById(m.itemId) || { name: '?', unit: '' };
        return `<tr><td>${m.time}</td><td><b>${m.code}</b><div class="pzd-muted">${m.ruleName}</div></td>
          <td>${m.totalQty} ${it.unit} ${it.name}</td>
          <td>${m.winners.map(w => `${w} (+${m.perWinner})`).join(', ')}</td>
          <td>${m.payer === 'losers_even' ? m.losers.map(l => `${l} (-${m.perLoser})`).join(', ') : 'Quỹ sân'}</td>
          <td>${m.shift} / ${m.staff}</td></tr>`;
      }).join('') || `<tr><td colspan="6" class="pzd-muted">Chưa có giao dịch trận đấu nào.</td></tr>`) + `</tbody>`;

    document.getElementById('pzd-r-table').innerHTML =
      `<thead><tr><th>Tên quy tắc</th><th>Cách tính</th><th>Số phần</th><th>Ai nộp</th><th></th></tr></thead><tbody>` +
      state.rules.map(r => `<tr><td><b>${r.name}</b></td><td>${r.mode === 'fixed_team' ? 'Cố định đội thắng' : r.mode === 'per_winner' ? 'Theo đầu người thắng' : 'Theo đầu người thua'}</td>
        <td>${r.qty}</td><td>${r.payer === 'losers_even' ? 'Chia đều đội thua' : 'Quỹ sân'}</td>
        <td><button class="pzd-btn del" data-del-rule="${r.id}" type="button">Xóa</button></td></tr>`).join('') + `</tbody>`;

    const totalVal = state.items.reduce((s, i) => s + stockRemain(i) * i.price, 0);
    const totalDmg = state.items.reduce((s, i) => s + i.damagedQty + i.lostQty, 0);
    document.getElementById('pzd-inv-kpis').innerHTML = `
      <div class="pzd-card"><h3>Tổng loại vật phẩm</h3><div class="pzd-kpi">${state.items.length}</div></div>
      <div class="pzd-card"><h3>Giá trị tồn kho ước tính</h3><div class="pzd-kpi">${fmt(totalVal)} đ</div></div>
      <div class="pzd-card"><h3>Tổng hỏng / thất thoát</h3><div class="pzd-kpi">${fmt(totalDmg)}</div></div>`;
    document.getElementById('pzd-inv-table').innerHTML =
      `<thead><tr><th>Vật phẩm</th><th>ĐVT</th><th>Nhập</th><th>Xuất</th><th>Hỏng</th><th>Thất thoát</th><th>Tồn kho</th><th>Đơn giá</th></tr></thead><tbody>` +
      state.items.map(i => `<tr><td><b>${i.name}</b></td><td>${i.unit}</td><td>${i.inQty}</td><td>${i.outQty}</td>
        <td><span class="pzd-badge warn">${i.damagedQty}</span></td><td><span class="pzd-badge bad">${i.lostQty}</span></td>
        <td><b>${stockRemain(i)}</b></td><td>${fmt(i.price)} đ</td></tr>`).join('') + `</tbody>`;

    document.getElementById('pzd-o-table').innerHTML =
      `<thead><tr><th>Thời gian</th><th>Người chơi</th><th>Loại</th><th>Vật phẩm</th><th>SL</th><th>NV / Ghi chú</th></tr></thead><tbody>` +
      (state.outsideTx.map(o => {
        const it = itemById(o.itemId) || { name: '?', unit: '' };
        return `<tr><td>${o.time}</td><td><b>${o.player}</b></td>
          <td><span class="pzd-badge ${o.kind === 'receive' ? 'out' : 'in'}">${o.kind === 'receive' ? 'Húp ngoài sân' : 'Nộp ngoài sân'}</span></td>
          <td>${it.name}</td><td>${o.qty} ${it.unit}</td><td>${o.staff} — ${o.note || ''}</td></tr>`;
      }).join('') || `<tr><td colspan="6" class="pzd-muted">Chưa có giao dịch ngoài sân.</td></tr>`) + `</tbody>`;

    const staffMap = {};
    const ensureStaff = n => staffMap[n] || (staffMap[n] = { inQty: 0, matchOut: 0, stockOut: 0, dmg: 0, lost: 0, outside: 0 });
    state.matches.forEach(m => { ensureStaff(m.staff || 'Chưa rõ').matchOut += m.totalQty; });
    state.stockLogs.forEach(l => {
      const s = ensureStaff(l.staff || 'Chưa rõ');
      if (l.type === 'in') s.inQty += l.qty;
      else if (l.type === 'out') s.stockOut += l.qty;
      else if (l.type === 'damaged') s.dmg += l.qty;
      else if (l.type === 'lost') s.lost += l.qty;
    });
    state.outsideTx.forEach(o => { ensureStaff(o.staff || 'Chưa rõ').outside += o.qty; });
    document.getElementById('pzd-staff-table').innerHTML =
      `<thead><tr><th>Nhân viên</th><th>Nhập kho</th><th>Xuất trận</th><th>Xuất khác</th><th>Hỏng</th><th>Thất thoát</th><th>Ngoài sân</th></tr></thead><tbody>` +
      (Object.entries(staffMap).map(([n, v]) => `<tr><td><b>${n}</b></td><td>${v.inQty}</td><td>${v.matchOut}</td><td>${v.stockOut}</td><td>${v.dmg}</td><td>${v.lost}</td><td>${v.outside}</td></tr>`).join('') ||
      `<tr><td colspan="7" class="pzd-muted">Chưa có dữ liệu đối soát nhân viên.</td></tr>`) + `</tbody>`;

    const winMap = {}, payMap = {};
    state.matches.forEach(m => {
      m.winners.forEach(w => winMap[w] = +( (winMap[w] || 0) + m.perWinner ).toFixed(2));
      if (m.payer === 'losers_even') m.losers.forEach(l => payMap[l] = +( (payMap[l] || 0) + m.perLoser ).toFixed(2));
    });
    state.outsideTx.forEach(o => {
      if (o.kind === 'receive') winMap[o.player] = +( (winMap[o.player] || 0) + o.qty ).toFixed(2);
      else payMap[o.player] = +( (payMap[o.player] || 0) + o.qty ).toFixed(2);
    });
    const renderRank = map => `<thead><tr><th>#</th><th>Tên</th><th>Tổng phần</th></tr></thead><tbody>` +
      (Object.entries(map).sort((a, b) => b[1] - a[1]).map(([k, v], i) => `<tr><td>${i + 1}</td><td><b>${k}</b></td><td>${v}</td></tr>`).join('') ||
      `<tr><td colspan="3" class="pzd-muted">Chưa có dữ liệu.</td></tr>`) + `</tbody>`;
    document.getElementById('pzd-rank-win').innerHTML = renderRank(winMap);
    document.getElementById('pzd-rank-pay').innerHTML = renderRank(payMap);

    document.getElementById('pzd-c-table').innerHTML =
      `<thead><tr><th>Thời gian chốt</th><th>Kỳ</th><th>Nhãn</th><th>Người chốt</th><th>Số trận</th><th>Giá trị tồn</th></tr></thead><tbody>` +
      (state.closings.map(c => `<tr><td>${c.time}</td><td>${c.period === 'day' ? 'Ngày' : c.period === 'shift' ? 'Ca' : 'Tháng'}</td>
        <td><b>${c.label}</b></td><td>${c.by}</td><td>${c.matchCount}</td><td>${fmt(c.stockValue)} đ</td></tr>`).join('') ||
      `<tr><td colspan="6" class="pzd-muted">Chưa có bản chốt sổ nào.</td></tr>`) + `</tbody>`;

    document.getElementById('pzd-audit-table').innerHTML =
      `<thead><tr><th>Thời gian</th><th>Hành động</th><th>Chi tiết</th><th>Hoàn tác</th></tr></thead><tbody>` +
      (state.audit.map(a => `<tr><td>${a.time}</td><td><b>${a.action}</b></td><td>${a.detail}</td>
        <td>${a.undone ? '<span class="pzd-muted">Đã hoàn tác</span>' : (a.undoType ? `<button class="pzd-btn ghost" data-undo="${a.id}" type="button">↩ Hoàn tác</button>` : '—')}</td></tr>`).join('') ||
      `<tr><td colspan="4" class="pzd-muted">Chưa có lịch sử điều chỉnh.</td></tr>`) + `</tbody>`;
  }

  document.getElementById('pzd-launcher').onclick = () => { document.getElementById('pzd-overlay').classList.add('open'); renderAll(); };
  document.getElementById('pzd-close-btn').onclick = () => document.getElementById('pzd-overlay').classList.remove('open');
  document.getElementById('pzd-tabs').onclick = e => {
    const btn = e.target.closest('.pzd-tab');
    if (!btn) return;
    document.querySelectorAll('.pzd-tab').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('.pzd-pane').forEach(p => p.classList.remove('active'));
    btn.classList.add('active');
    document.getElementById('pzd-pane-' + btn.dataset.tab).classList.add('active');
  };
  ['pzd-m-rule', 'pzd-m-item', 'pzd-m-winners', 'pzd-m-losers'].forEach(id =>
    document.getElementById(id).addEventListener('input', updatePreview)
  );

  document.getElementById('pzd-m-submit').onclick = () => {
    const rule = ruleById(document.getElementById('pzd-m-rule').value);
    const it = itemById(document.getElementById('pzd-m-item').value);
    const winners = parseNames(document.getElementById('pzd-m-winners').value);
    const losers = parseNames(document.getElementById('pzd-m-losers').value);
    if (!rule || !it || !winners.length) return alert('Vui lòng nhập ít nhất đội thắng!');
    const a = calcAllocation(rule, winners, losers);
    const rec = {
      id: uid(), time: nowStr(),
      code: document.getElementById('pzd-m-code').value.trim() || ('Trận #' + (state.matches.length + 1)),
      ruleName: rule.name, payer: rule.payer, itemId: it.id,
      winners, losers, totalQty: a.total, perWinner: a.perWinner, perLoser: a.perLoser,
      staff: document.getElementById('pzd-m-staff').value.trim() || 'Admin',
      shift: document.getElementById('pzd-m-shift').value
    };
    it.outQty = +(it.outQty + rec.totalQty).toFixed(2);
    state.matches.unshift(rec);
    pushAudit('Giao dịch trận đấu', `${rec.code}: ${rec.totalQty} ${it.unit} ${it.name} (Thắng: ${winners.join(', ')})`, 'match', { id: rec.id });
    save(); renderAll();
  };

  document.getElementById('pzd-r-add').onclick = () => {
    const name = document.getElementById('pzd-r-name').value.trim();
    const qty = parseFloat(document.getElementById('pzd-r-qty').value);
    if (!name || isNaN(qty)) return alert('Nhập tên quy tắc và số phần hợp lệ!');
    const r = { id: uid(), name, mode: document.getElementById('pzd-r-mode').value, qty, payer: document.getElementById('pzd-r-payer').value };
    state.rules.push(r);
    pushAudit('Thêm quy tắc', `${r.name} (${r.qty} phần)`, null, null);
    document.getElementById('pzd-r-name').value = '';
    save(); renderAll();
  };

  document.getElementById('pzd-r-table').onclick = e => {
    const id = e.target.dataset.delRule;
    if (!id) return;
    if (state.rules.length <= 1) return alert('Cần giữ lại ít nhất 1 quy tắc!');
    state.rules = state.rules.filter(r => r.id !== id);
    save(); renderAll();
  };

  document.getElementById('pzd-i-add').onclick = () => {
    const name = document.getElementById('pzd-i-name').value.trim();
    const unit = document.getElementById('pzd-i-unit').value.trim() || 'phần';
    const price = parseFloat(document.getElementById('pzd-i-price').value) || 0;
    if (!name) return alert('Nhập tên vật phẩm!');
    state.items.push({ id: uid(), name, unit, price, inQty: 0, outQty: 0, damagedQty: 0, lostQty: 0 });
    pushAudit('Thêm vật phẩm', `${name} (${unit}, ${fmt(price)}đ)`, null, null);
    document.getElementById('pzd-i-name').value = '';
    save(); renderAll();
  };

  document.getElementById('pzd-s-submit').onclick = () => {
    const it = itemById(document.getElementById('pzd-s-item').value);
    const type = document.getElementById('pzd-s-type').value;
    const qty = parseFloat(document.getElementById('pzd-s-qty').value);
    if (!it || isNaN(qty) || qty <= 0) return alert('Số lượng phải > 0!');
    if (type === 'in') it.inQty += qty;
    else if (type === 'out') it.outQty += qty;
    else if (type === 'damaged') it.damagedQty += qty;
    else if (type === 'lost') it.lostQty += qty;
    const log = {
      id: uid(), time: nowStr(), itemId: it.id, type, qty,
      staff: document.getElementById('pzd-s-staff').value.trim() || 'Admin',
      note: document.getElementById('pzd-s-note').value.trim()
    };
    state.stockLogs.unshift(log);
    const label = { in: 'Nhập kho', out: 'Xuất kho', damaged: 'Hỏng', lost: 'Thất thoát' }[type];
    pushAudit(label, `${qty} ${it.unit} ${it.name} (${log.staff})`, 'stock', { id: log.id });
    save(); renderAll();
  };

  document.getElementById('pzd-o-submit').onclick = () => {
    const player = document.getElementById('pzd-o-player').value.trim();
    const it = itemById(document.getElementById('pzd-o-item').value);
    const kind = document.getElementById('pzd-o-kind').value;
    const qty = parseFloat(document.getElementById('pzd-o-qty').value);
    if (!player || !it || isNaN(qty) || qty <= 0) return alert('Vui lòng nhập đầy đủ thông tin!');
    if (kind === 'receive') it.outQty += qty; else it.inQty += qty;
    const rec = {
      id: uid(), time: nowStr(), player, kind, itemId: it.id, qty,
      staff: document.getElementById('pzd-o-staff').value.trim() || 'Admin',
      note: document.getElementById('pzd-o-note').value.trim()
    };
    state.outsideTx.unshift(rec);
    pushAudit('Giao dịch ngoài sân', `${player}: ${kind === 'receive' ? 'Húp' : 'Nộp'} ${qty} ${it.unit} ${it.name}`, 'outside', { id: rec.id });
    document.getElementById('pzd-o-player').value = '';
    save(); renderAll();
  };

  document.getElementById('pzd-c-submit').onclick = () => {
    const period = document.getElementById('pzd-c-period').value;
    const label = document.getElementById('pzd-c-label').value.trim() || `${period.toUpperCase()} — ${new Date().toLocaleDateString('vi-VN')}`;
    const by = document.getElementById('pzd-c-by').value.trim() || 'Chủ sân';
    const stockValue = state.items.reduce((s, i) => s + stockRemain(i) * i.price, 0);
    state.closings.unshift({ id: uid(), time: nowStr(), period, label, by, matchCount: state.matches.length, stockValue });
    pushAudit('Chốt sổ', `${label} (Tồn: ${fmt(stockValue)}đ)`, null, null);
    save(); renderAll();
  };

  document.getElementById('pzd-audit-table').onclick = e => {
    const id = e.target.dataset.undo;
    if (id && confirm('Hoàn tác thao tác này và khôi phục tồn kho?')) undoEntry(id);
  };
})();
