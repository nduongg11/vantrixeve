(() => {
  const notice = document.createElement('div');
  notice.id = 'vt-network';
  notice.setAttribute('role','status');
  document.body.append(notice);
  let timer;
  function update() {
    clearTimeout(timer);
    notice.textContent = navigator.onLine ? 'Đã kết nối lại' : 'Đang ngoại tuyến';
    timer = setTimeout(() => { notice.textContent = ''; }, 3600);
  }
  if (!navigator.onLine) update();
  window.addEventListener('offline',update);
  window.addEventListener('online',update);

  const fallback = '/assets/icons/peakzone-v3-transparent-192.png';
  document.addEventListener('error', event => {
    const img = event.target;
    if (!(img instanceof HTMLImageElement) || !img.closest('.pzc-post,.pzl-conv-avatar,#vtHome') ||
        img.hasAttribute('data-vt-fallback') || !img.getAttribute('src')) return;
    img.dataset.vtFallback = '1';
    img.removeAttribute('srcset');
    img.alt = 'Không tải được ảnh';
    img.src = fallback;
  },true);
})();
