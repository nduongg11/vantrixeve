/* Thêm "Toàn màn hình" và "Chọn loa" vào thanh nút gọi. Máy nào không hỗ trợ thì không hiện. */
(() => {
  let sink = '';
  setInterval(async () => {
    if (document.hidden || !document.getElementById('pzl')) return;
    const end = document.querySelector('#pzl [data-call="end"]');
    document.querySelectorAll('#pzlVideos .pzl-meet-tile').forEach(tile => {
      const id = tile.id.replace('pzlVid-', '');
      if (tile.querySelector('.vt-who') || !(window.__vtList || []).some(m => String(m.id) === id)) return;
      const who = document.createElement('button');
      who.type = 'button'; who.className = 'vt-who'; who.textContent = 'Hồ sơ';
      who.style.cssText = 'position:absolute;top:6px;right:6px;z-index:3;min-height:36px;padding:4px 10px';
      who.onclick = e => { e.stopPropagation(); window.VTProfile?.(id); };
      tile.append(who);
    });
    if (sink) document.querySelectorAll('#pzl audio, #pzl video').forEach(m => {
      if (m.setSinkId && m.sinkId !== sink) m.setSinkId(sink).catch(() => {});
    });
    const bar = end?.parentElement, root = document.getElementById('pzl');
    if (!bar || bar.dataset.vtExtra) return;
    bar.dataset.vtExtra = '1';
    if (root.requestFullscreen) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = '⛶ Toàn màn hình';
      b.onclick = () => (document.fullscreenElement ? document.exitFullscreen() : root.requestFullscreen()).catch(() => {});
      bar.insertBefore(b, end);
    }
    if (!('setSinkId' in HTMLMediaElement.prototype) || !navigator.mediaDevices?.enumerateDevices) return;
    const outs = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(d => d.kind === 'audiooutput' && d.deviceId);
    if (outs.length < 2 || !end.isConnected) return;
    const s = document.createElement('select');
    s.setAttribute('aria-label', 'Chọn loa'); s.style.cssText = 'min-height:44px;max-width:130px';
    outs.forEach((d, i) => s.add(new Option(d.label || `Loa ${i + 1}`, d.deviceId)));
    if (sink) s.value = sink;
    s.onchange = () => { sink = s.value; };
    bar.insertBefore(s, end);
  }, 1000);
})();
/* Phòng Chat Vân Trì: một lối vào cho chat, gọi thoại, gọi video. Gọi lại đúng nút cũ. */
setInterval(() => {
  if (document.hidden || !document.getElementById('pzl')) return;
  const head = document.querySelector('#pzl .pzl-conversations .pzl-conv-head');
  if (!head || document.getElementById('vtModes')) return;
  const bar = document.createElement('div');
  bar.id = 'vtModes';
  bar.innerHTML = '<button type="button" class="sel" aria-current="true">Chat</button><button type="button" data-mode="mic">Gọi thoại</button><button type="button" data-mode="video">Gọi video</button>';
  bar.addEventListener('click', e => {
    const mode = e.target.closest('[data-mode]')?.dataset.mode;
    if (!mode) return;
    document.getElementById('pzlTab-call')?.click();
    setTimeout(() => document.querySelector(`#pzl [data-call="${mode}"]`)?.click(), 300);
  });
  head.after(bar);
}, 1000);
