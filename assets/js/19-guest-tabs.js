/* Màn hình khách chia 4 tab */
(function () {
  const TABS = [['live', '⚡', 'Trực tiếp'], ['reg', '📝', 'Đăng ký'], ['tournament', '🏆', 'Giải đấu'], ['rank', '📊', 'Xếp hạng'], ['me', '👤', 'Tổng kết']];
  const BY_ID = { gSecLive: 'live', gSecRegister: 'reg', gSecTournament: 'tournament', gSecMyReq: 'reg', gSecRank: 'rank', gSecProfile: 'me', pzGuestPayments: 'me', pzVenueReviews: 'me' };
  let active = 'live';
  const opened = new Set();

  // Chỉ "Vào phòng" mở sẵn; đặt sân và tạo phòng bấm mới hiện
  function foldForms(box) {
    const reg = box.querySelector('#gSecRegister');
    if (!reg || reg.dataset.pzFold) return;
    reg.dataset.pzFold = '1';
    for (const card of [...reg.children]) {
      const title = card.firstElementChild?.textContent.trim() || '';
      if (/Vào phòng/.test(title)) { reg.prepend(card); continue; }
      if (!/Đặt sân/.test(title)) continue;
      const d = document.createElement('details');
      d.open = opened.has(title);
      d.innerHTML = '<summary class="p-3 rounded-xl bg-slate-800 text-base font-bold text-white cursor-pointer"></summary>';
      d.firstChild.textContent = title + ' ▾';
      d.addEventListener('toggle', () => { if (d.open) opened.add(title); else opened.delete(title); });
      card.before(d);
      d.appendChild(card);
    }
  }

  function tabOf(el) {
    if (BY_ID[el.id]) return BY_ID[el.id];
    return /Đánh giá/.test(el.querySelector('h3,h4')?.textContent || '') ? 'me' : 'live';
  }
  function apply() {
    const box = document.getElementById('guestHomeCard');
    const live = box?.querySelector('#gSecLive');
    if (!live) return;
    foldForms(box);
    for (const el of live.parentElement.children) {
      if (el.matches('header,nav,.pz-guest-welcome,script,style')) continue;
      el.classList.toggle('pz-tab-off', tabOf(el) !== active);
    }
    const nav = box.querySelector('.pz-guest-bottom-nav');
    if (!nav) return;
    if (!nav.querySelector('[data-tab]')) {
      nav.innerHTML = TABS.map(([k, i, t]) => `<button type="button" data-tab="${k}"><span>${i}</span><small>${t}</small></button>`).join('');
      nav.querySelectorAll('[data-tab]').forEach(b => b.onclick = () => go(b.dataset.tab));
    }
    nav.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('pz-tab-on', b.dataset.tab === active));
    const body = box.querySelector('#gRankBody');
    const table = body?.closest('table');
    if (table && !table.dataset.pzMore && body.rows.length > 5) {
      table.dataset.pzMore = '1';
      table.classList.add('pz-short');
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'w-full py-2 text-sm font-bold text-cyan-300';
      more.textContent = 'Xem thêm ▾';
      more.onclick = () => { more.textContent = table.classList.toggle('pz-short') ? 'Xem thêm ▾' : 'Thu gọn ▴'; };
      table.parentElement.after(more);
      // đang tìm tên thì hiện đủ kết quả
      box.querySelector('#gRankSearch')?.addEventListener('input', () => { table.classList.remove('pz-short'); more.textContent = 'Thu gọn ▴'; });
    }
  }
  function go(tab) { active = tab; apply(); window.scrollTo({ top: 0 }); }

  window.pzApplyGuestTabs = apply;
  const baseRenderGuestHomeCard = window.renderGuestHomeCard;
  if (typeof baseRenderGuestHomeCard === 'function' && !baseRenderGuestHomeCard.__pzGuestTabsWrapped) {
    const renderGuestHomeCardWithTabs = function (...args) {
      const result = baseRenderGuestHomeCard.apply(this, args);
      apply();
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => apply());
      return result;
    };
    renderGuestHomeCardWithTabs.__pzGuestTabsWrapped = true;
    window.renderGuestHomeCard = renderGuestHomeCardWithTabs;
  }

  // nút tắt trên đầu trang: mở đúng tab rồi mới cuộn
  const oldScroll = window.scrollGuestSection;
  window.scrollGuestSection = function (id) {
    if (BY_ID[id]) { active = BY_ID[id]; apply(); }
    if (oldScroll) oldScroll.apply(this, arguments);
  };
  new MutationObserver(apply).observe(document.documentElement, { childList: true, subtree: true });
  apply();
})();
