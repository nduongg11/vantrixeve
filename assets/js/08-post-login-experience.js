(function () {
  const ownerItems = [
    { tab: 'dashboard', icon: '📊', label: 'Tổng quan' },
    { tab: 'rooms', icon: '🏟️', label: 'Phòng' },
    { tab: 'roomDetail', icon: '⚡', label: 'Điều phối' },
    { tab: 'tournaments', icon: '🏆', label: 'Giải đấu' },
    { tab: 'rank', icon: '📈', label: 'Xếp hạng' }
  ];
  function renderPeakZoneMobileDock() {
    const dock = document.getElementById('pzMobileDock');
    if (!dock) return;
    let items = ownerItems;
    try {
      if (typeof isSpectator === 'function' && isSpectator()) {
        items = [{ tab: 'rank', icon: '🏆', label: 'Xếp hạng' }];
      } else if (typeof isGuest === 'function' && isGuest()) {
        const cfg = (window.session && window.session.guestConfig) || {};
        items = [
          { tab: 'rooms', icon: '🏟️', label: 'Phòng' },
          { tab: 'roomDetail', icon: '⚡', label: 'Trận đấu' }
        ];
        if (cfg.enable_public_rank) items.push({ tab: 'rank', icon: '🏆', label: 'Xếp hạng' });
        if (cfg.enable_public_nh) items.push({ tab: 'water', icon: '🥤', label: 'Nộp & Húp' });
      }
    } catch (e) {}
    dock.innerHTML = items.map(item => `<button type="button" data-tab="${item.tab}" aria-label="${item.label}" onclick="switchTab('${item.tab}')"><span class="pz-dock-icon">${item.icon}</span><span>${item.label}</span></button>`).join('');
    dock.querySelectorAll('button').forEach(button => button.classList.toggle('is-active', button.dataset.tab === (window.currentTab || '')));
  }
  window.renderPeakZoneMobileDock = renderPeakZoneMobileDock;
  document.addEventListener('click', function (event) {
    const button = event.target.closest('#pzMobileDock button');
    if (!button) return;
    document.querySelectorAll('#pzMobileDock button').forEach(b => b.classList.toggle('is-active', b === button));
  });
  window.addEventListener('resize', function () {
    if (window.innerWidth > 1023) document.getElementById('pzMobileDock')?.classList.remove('is-open');
  }, { passive: true });
})();
