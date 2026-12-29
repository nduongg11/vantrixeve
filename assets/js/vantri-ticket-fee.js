/* Normal court-entry ticket fees only. Independent from the combined bill. */
(function () {
  'use strict';
  const id = 'vtTicketFeeCard';
  const money = v => new Intl.NumberFormat('vi-VN').format(v) + 'đ';
  const validMoney = v => v !== null && v !== '' && v !== undefined && Number.isSafeInteger(Number(v)) && Number(v) >= 0;
  let generation = 0, identity = '', busy = false, lastFetch = 0, snapshot = null, errorText = '';
  let mounted = null, signature = '';

  function current() {
    const role = window.session?.role;
    if (role === 'guest') {
      const ctx = window.PZLobbyCommunityContext?.();
      if (ctx?.isOwnerLounge) return null;
      const host = document.getElementById('guestHomeCard');
      return host ? { role, host, token: ctx?.token || '', key: 'guest:' + (ctx?.token || String(window.session?.sessionId || '')) } : null;
    }
    if (role === 'admin') {
      const host = document.getElementById('tab-dashboard');
      const token = window.PZOwner?.token?.() || '';
      return host ? { role, host, token, key: 'admin:' + token + ':' + String(window.session?.email || '') } : null;
    }
    return null;
  }
  function element(tag, value, cls) {
    const e = document.createElement(tag);
    if (value !== undefined) e.textContent = String(value);
    if (cls) e.className = cls;
    return e;
  }
  function button(label, fn) {
    const e = element('button', label, 'pz-btn-sub px-3 py-2 rounded-lg text-xs font-bold');
    e.type = 'button';
    e.addEventListener('click', fn);
    return e;
  }
  function field(label, value) {
    const row = element('div', undefined, 'flex justify-between gap-3');
    row.append(element('span', label), element('strong', money(value)));
    return row;
  }
  function attach(ctx) {
    let card = document.getElementById(id);
    if (card && card.parentElement !== ctx.host) { card.remove(); card = null; }
    if (!card) {
      card = element('section', undefined, 'pz-card p-4 space-y-2');
      card.id = id;
      card.style.cssText = 'background:#eef7ff;color:#123452;border:1px solid #bed9ec;margin:12px 0;border-radius:14px;';
      ctx.host.prepend(card);
    }
    if (mounted !== card) { mounted = card; signature = ''; }
    return card;
  }
  function draw(ctx) {
    if (!ctx) return;
    const card = attach(ctx);
    const nextSignature = JSON.stringify([ctx.role, Boolean(ctx.token), errorText, busy, snapshot]);
    if (signature === nextSignature) return;
    signature = nextSignature;
    const head = element('div', undefined, 'flex justify-between items-center gap-2');
    head.append(element('strong', 'Tiền vé vào sân · Sổ riêng'));
    const refresh = button(ctx.token ? 'Làm mới' : ctx.role === 'admin' ? 'Xác thực' : 'Kết nối sảnh', async () => {
      if (ctx.role === 'admin' && !ctx.token) {
        try { await window.PZOwner?.login?.(); } catch (_) {}
      }
      tick(true);
    });
    refresh.disabled = busy || (ctx.role === 'guest' && !ctx.token);
    head.append(refresh);
    const content = [head];
    if (errorText) content.push(element('p', errorText, 'text-xs'));
    else if (!snapshot) content.push(element('p', ctx.token ? 'Đang đọc số dư phí vé…' : 'Chưa xác thực phiên. Chưa thể đọc số dư.', 'text-xs'));
    else if (ctx.role === 'guest') {
      content.push(field('Nợ vé từ những ngày trước', snapshot.previous_due));
      content.push(field('Nợ vé hôm nay', snapshot.today_due));
      content.push(field('Tổng nợ tiền vé', snapshot.total_due));
      content.push(element('p', snapshot.today_started ? 'Đã bắt đầu xé vé hôm nay.' : 'Chưa bắt đầu xé vé hôm nay.', 'text-xs'));
    } else {
      const rows = snapshot.rows;
      const total = rows.reduce((sum, r) => sum + Number(r.due), 0);
      content.push(field('Tổng phí vé chưa thu', total));
      const list = element('div', undefined, 'space-y-1');
      list.style.cssText = 'max-height:270px;overflow:auto;';
      if (!rows.length) list.append(element('p', 'Chưa có dòng phí vé đã ghi nhận.', 'text-xs'));
      for (const r of rows) {
        const row = element('div', undefined, 'flex justify-between gap-2 text-xs');
        const name = r.name || ('Khách ' + (r.phone_last4 || ''));
        const label = element('span');
        if (typeof window.PZVerifiedPhoneHtml === 'function') label.innerHTML = window.PZVerifiedPhoneHtml({name,member_id:r.member_id});
        else label.textContent = name;
        label.append(document.createTextNode(' · ' + r.day + ' · ' + r.room + (r.phone_last4 ? ' · ••••' + r.phone_last4 : '')));
        row.append(label, element('strong', money(r.due)));
        list.append(row);
      }
      content.push(list);
      content.push(element('p', 'Sổ đối soát phí vé riêng; không cộng lần nữa vào hóa đơn hiện tại.', 'text-xs'));
    }
    card.replaceChildren(...content);
  }
  function reset(key) {
    generation++;
    identity = key;
    busy = false;
    lastFetch = 0;
    snapshot = null;
    errorText = '';
    signature = '';
  }
  function normalize(role, data) {
    if (!data || data.status !== 'ok') throw new Error('unauthorized');
    if (role === 'guest') {
      if (![data.previous_due, data.today_due, data.total_due].every(validMoney)
        || Number(data.previous_due) + Number(data.today_due) !== Number(data.total_due)) throw new Error('invalid balance');
      return {previous_due:Number(data.previous_due), today_due:Number(data.today_due),
        total_due:Number(data.total_due), today_started:data.today_started === true, day:data.day};
    }
    if (!Array.isArray(data.rows) || !data.rows.every(r => [r.amount,r.paid,r.due].every(validMoney)
      && Number(r.amount)-Number(r.paid)===Number(r.due))) throw new Error('invalid report');
    // Only the display values are retained in this component.
    return {rows:data.rows.map(r => ({name:String(r.name || '').slice(0,80), member_id:String(r.member_id || ''), phone_last4:String(r.phone_last4 || '').slice(-4),
      day:String(r.day || ''), room:String(r.room || ''), due:Number(r.due)}))};
  }
  async function tick(force = false) {
    const ctx = current();
    if (!ctx) {
      if (identity) reset('');
      document.getElementById(id)?.remove();
      mounted = null;
      return;
    }
    if (identity !== ctx.key) reset(ctx.key);
    if (document.hidden || ctx.host.getClientRects().length === 0) return;
    if (!ctx.token || busy || (!force && Date.now() - lastFetch < 15000)) { draw(ctx); return; }
    const g = generation;
    busy = true;
    lastFetch = Date.now();
    draw(ctx);
    try {
      const {data,error} = await sbClient.rpc(ctx.role === 'guest' ? 'vt_my_ticket_fee_balance' : 'vt_owner_ticket_fees',
        ctx.role === 'guest' ? {p_token:ctx.token} : {p_owner:ctx.token});
      if (error) throw error;
      if (generation !== g || current()?.key !== ctx.key) return;
      snapshot = normalize(ctx.role,data);
      errorText = '';
    } catch (_) {
      if (generation !== g || current()?.key !== ctx.key) return;
      snapshot = null;
      errorText = 'Chưa đọc được sổ tiền vé. Hãy xác thực hoặc thử lại.';
    } finally {
      if (generation === g && current()?.key === ctx.key) {
        busy = false;
        draw(current());
      }
    }
  }
  setInterval(() => tick(), 2000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(true); });
  window.addEventListener('vt-owner-ready', () => tick(true));
  // Observe the existing guest action without changing its underlying behavior.
  const start = window.PZLobbySetReady;
  if (typeof start === 'function') {
    window.PZLobbySetReady = async function (...args) {
      try { return await start.apply(this,args); }
      finally { tick(true); }
    };
  }
  tick();
})();
