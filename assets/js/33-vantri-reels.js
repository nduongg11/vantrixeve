/* Vân Trì Reels – opens only from the Cộng đồng Vân Trì bottom navigation. */
(() => {
  'use strict';
  if (window.__VT_REELS_MODULE__) return;
  window.__VT_REELS_MODULE__ = true;

  const VIDEO_LIBRARY = [
    { id:'TOZ3peU8Sho', title:'Luật Pickleball dành cho người mới', creator:'Pickleball Daily', category:'beginner', caption:'Nắm nhanh luật giao bóng, tính điểm, khu vực kitchen và các nguyên tắc cơ bản.', url:'https://www.youtube.com/watch?v=TOZ3peU8Sho' },
    { id:'33oV4R38eBw', title:'Làm chủ những cú đánh Pickleball cơ bản', creator:'Playo', category:'beginner', caption:'Hướng dẫn giao bóng, forehand, backhand, slice, dink và third-shot drop.', url:'https://www.youtube.com/watch?v=33oV4R38eBw' },
    { id:'JMwKyO4-WYU', title:'Hướng dẫn chơi Pickleball từ cơ bản', creator:'Pickleball learning', category:'beginner', caption:'Làm quen cách chơi, vị trí trên sân và cách duy trì pha bóng.', url:'https://www.youtube.com/watch?v=JMwKyO4-WYU' },
    { id:'x5ceh-7DI1Y', title:'Chiến thuật đánh đôi', creator:'SLO Pickleball', category:'strategy', caption:'Cách phối hợp vị trí và xây dựng điểm số khi chơi đôi.', url:'https://www.youtube.com/watch?v=x5ceh-7DI1Y' },
    { id:'ib5AJCtyodQ', title:'Chiến thuật đánh đôi – phần 2', creator:'SLO Pickleball', category:'strategy', caption:'Một số cách đọc tình huống và phối hợp cùng đồng đội.', url:'https://www.youtube.com/watch?v=ib5AJCtyodQ' },
    { id:'qH-I9P24Dco', title:'Stacking trong Pickleball', creator:'SLO Pickleball', category:'strategy', caption:'Tìm hiểu cách đổi vị trí và giữ bên đánh thuận tay.', url:'https://www.youtube.com/watch?v=qH-I9P24Dco' },
    { id:'LIW5GUhqdjk', title:'Kỹ thuật giao bóng', creator:'SLO Pickleball', category:'skills', caption:'Luyện cú giao bóng ổn định và có chủ đích.', url:'https://www.youtube.com/watch?v=LIW5GUhqdjk' },
    { id:'TlcfSiCGshg', title:'Chiến thuật xử lý bóng nhanh', creator:'SLO Pickleball', category:'skills', caption:'Luyện phản xạ và lựa chọn cú đánh trong những pha bóng tốc độ.', url:'https://www.youtube.com/watch?v=TlcfSiCGshg' },
    { id:'oBpHOf05ux8', title:'Kỹ thuật Dink', creator:'SLO Pickleball', category:'skills', caption:'Tập kiểm soát lực và đưa bóng nhẹ vào khu vực kitchen.', url:'https://www.youtube.com/watch?v=oBpHOf05ux8' }
  ];

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  let root = null;
  let observer = null;
  let activeFilter = 'all';
  let activeCard = null;
  let returnFocus = null;

  function ensureStyles() {
    if (document.getElementById('vtReelsStyles')) return;
    const style = document.createElement('style');
    style.id = 'vtReelsStyles';
    style.textContent = `
      #vtReelsRoot{position:fixed;inset:0;z-index:130000;background:#020916;color:#f8fbff;display:flex;flex-direction:column;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);font-family:inherit}
      #vtReelsRoot[hidden]{display:none!important}
      #vtReelsRoot .vtr-head{height:54px;flex:0 0 54px;display:flex;align-items:center;gap:12px;padding:0 14px;border-bottom:1px solid #1e3858;background:#071a34}
      #vtReelsRoot .vtr-back{width:38px;height:38px;border:1px solid #31577e;border-radius:50%;background:#102b4d;color:#fff;font-size:25px;line-height:1}
      #vtReelsRoot .vtr-title{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}
      #vtReelsRoot .vtr-title b{font-size:16px;font-weight:900}#vtReelsRoot .vtr-title small{font-size:10px;color:#9bb4d2}
      #vtReelsRoot .vtr-filters{display:flex;gap:7px;overflow-x:auto;padding:10px 12px;background:#071a34;scrollbar-width:none;flex:0 0 auto}
      #vtReelsRoot .vtr-filter{white-space:nowrap;border:1px solid #365a7f;border-radius:999px;padding:8px 13px;background:#102a49;color:#cfdef0;font-size:11px;font-weight:800}
      #vtReelsRoot .vtr-filter.is-active{background:#ffc02d;border-color:#ffc02d;color:#13213a}
      #vtReelsRoot .vtr-feed{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scroll-snap-type:y mandatory;background:#000; -webkit-overflow-scrolling:touch}
      #vtReelsRoot .vtr-card{position:relative;height:100%;min-height:420px;scroll-snap-align:start;scroll-snap-stop:always;overflow:hidden;background:radial-gradient(ellipse at 50% 45%,#10294a,#02050b 72%)}
      #vtReelsRoot .vtr-player{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#000}
      #vtReelsRoot .vtr-player iframe{width:100%;height:100%;border:0;background:#000}
      #vtReelsRoot .vtr-load{position:absolute;inset:auto 16px 50% 16px;transform:translateY(50%);text-align:center;color:#d5e3f5;font-size:13px;pointer-events:none}
      #vtReelsRoot .vtr-overlay{position:absolute;inset:auto 0 0;display:flex;align-items:flex-end;justify-content:space-between;gap:10px;padding:70px 14px 22px;background:linear-gradient(transparent,rgba(0,0,0,.83));pointer-events:none}
      #vtReelsRoot .vtr-copy{max-width:calc(100% - 74px);pointer-events:auto;text-shadow:0 2px 8px #000}
      #vtReelsRoot .vtr-source{display:inline-flex;align-items:center;gap:6px;margin-bottom:8px;color:#fff;font-size:11px;font-weight:900}
      #vtReelsRoot .vtr-source i{width:7px;height:7px;border-radius:50%;background:#ffc02d}
      #vtReelsRoot .vtr-copy h3{font-size:16px;line-height:1.25;font-weight:950;margin:0 0 7px}
      #vtReelsRoot .vtr-copy p{font-size:12px;line-height:1.45;color:#e4edf8;margin:0 0 8px}
      #vtReelsRoot .vtr-copy small{color:#adc2dc;font-size:10px}
      #vtReelsRoot .vtr-actions{display:flex;flex-direction:column;align-items:center;gap:13px;pointer-events:auto;padding-bottom:5px}
      #vtReelsRoot .vtr-actions button{width:48px;min-height:44px;border:0;background:rgba(6,20,39,.72);border-radius:14px;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:10px;font-weight:800;backdrop-filter:blur(8px)}
      #vtReelsRoot .vtr-actions button span{font-size:21px;line-height:1}
      #vtReelsRoot .vtr-actions button:active,#vtReelsRoot .vtr-filter:active{transform:scale(.97)}
      #vtReelsRoot .vtr-empty{padding:32px 20px;text-align:center;color:#cbd9eb}
      #vtReelsRoot .vtr-community-nav{display:grid;grid-template-columns:1fr 1fr 1.15fr 1fr 1fr;align-items:center;gap:2px;flex:0 0 auto;min-height:72px;padding:6px 10px calc(6px + env(safe-area-inset-bottom,0px));border-top:1px solid #1b426d;background:linear-gradient(180deg,#0a2850,#061b3b);box-shadow:0 -8px 22px #00112f55}
      #vtReelsRoot .vtr-community-nav button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:0;min-height:52px;padding:3px 1px;border:0;border-radius:11px;background:transparent;color:#d1e3f8;font-size:10px;font-weight:800;white-space:nowrap}
      #vtReelsRoot .vtr-community-nav button svg{width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      #vtReelsRoot .vtr-community-nav button.is-active{color:#ffbf24}
      #vtReelsRoot .vtr-community-nav button.vtr-nav-plus{width:58px;height:58px;min-height:58px;justify-self:center;border-radius:50%;background:linear-gradient(145deg,#ffb62c,#ee7b08);color:#fff;font-size:30px;font-weight:500;box-shadow:0 5px 15px #f08b1570}
      #vtReelsRoot .vtr-community-nav button:active{transform:scale(.96)}
      @media(min-width:768px){#vtReelsRoot .vtr-feed{display:flex;flex-direction:column;align-items:center;background:#020916}#vtReelsRoot .vtr-card{width:min(520px,100%);border-inline:1px solid #183657}}
    `;
    document.head.appendChild(style);
  }

  function visibleVideos() {
    if (activeFilter === 'all') return VIDEO_LIBRARY;
    if (activeFilter === 'beginner') return VIDEO_LIBRARY.filter(v => v.category === 'beginner');
    if (activeFilter === 'skills') return VIDEO_LIBRARY.filter(v => v.category === 'skills');
    if (activeFilter === 'strategy') return VIDEO_LIBRARY.filter(v => v.category === 'strategy');
    return VIDEO_LIBRARY;
  }

  function renderCards() {
    const videos = visibleVideos();
    if (!videos.length) return '<div class="vtr-empty">Chưa có video trong danh mục này.</div>';
    return videos.map((video, index) => `
      <article class="vtr-card" data-vtr-card data-video-id="${esc(video.id)}">
        <div class="vtr-player"><div class="vtr-load">Đang chuẩn bị video…</div><iframe title="${esc(video.title)}" data-vtr-frame data-src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?autoplay=1&amp;mute=1&amp;playsinline=1&amp;controls=1&amp;rel=0&amp;modestbranding=1" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen loading="lazy"></iframe></div>
        <div class="vtr-overlay"><div class="vtr-copy"><span class="vtr-source"><i></i>${esc(video.creator)} · Pickleball</span><h3>${esc(video.title)}</h3><p>${esc(video.caption)}</p><small>Video nhúng từ YouTube · ${index+1}/${videos.length}</small></div><div class="vtr-actions"><button type="button" data-vtr-share="${esc(video.id)}"><span>↗</span>Chia sẻ</button><button type="button" data-vtr-source="${esc(video.id)}"><span>▶</span>YouTube</button></div></div>
      </article>`).join('');
  }

  function build() {
    if (root?.isConnected) return root;
    ensureStyles();
    root = document.createElement('section');
    root.id = 'vtReelsRoot'; root.hidden = true; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','Video Vân Trì');
    root.innerHTML = `
      <header class="vtr-head"><button type="button" class="vtr-back" data-vtr-close aria-label="Quay lại">‹</button><div class="vtr-title"><b>Video Vân Trì</b><small>Vuốt lên để xem video tiếp theo</small></div><button type="button" class="vtr-back" data-vtr-close aria-label="Đóng video">×</button></header>
      <nav class="vtr-filters" aria-label="Danh mục video">
        <button type="button" class="vtr-filter is-active" data-vtr-filter="all">Dành cho bạn</button>
        <button type="button" class="vtr-filter" data-vtr-filter="beginner">Người mới</button>
        <button type="button" class="vtr-filter" data-vtr-filter="skills">Kỹ thuật</button>
        <button type="button" class="vtr-filter" data-vtr-filter="strategy">Chiến thuật</button>
      </nav>
      <div class="vtr-feed" data-vtr-feed>${renderCards()}</div>
      <nav class="vtr-community-nav" aria-label="Điều hướng cộng đồng">
        <button type="button" data-vtr-nav="home"><svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"></path></svg><span>Trang chủ</span></button>
        <button type="button" data-vtr-nav="chat"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.5A2.5 2.5 0 0 1 4 13z"></path></svg><span>Phòng chat</span></button>
        <button type="button" class="vtr-nav-plus" data-vtr-nav="compose" aria-label="Tạo bài viết">＋</button>
        <button type="button" class="is-active" data-vtr-nav="video"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="m10 9 5 3-5 3z"></path><path d="m7 3 2 2M13 3l2 2M19 3l2 2"></path></svg><span>Video</span></button>
        <button type="button" data-vtr-nav="profile"><svg viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="3.5"></circle><path d="M4.5 21v-1.8A5.2 5.2 0 0 1 9.7 14h4.6a5.2 5.2 0 0 1 5.2 5.2V21z"></path></svg><span>Cá nhân</span></button>
      </nav>`;
    root.addEventListener('click', onClick);
    document.body.appendChild(root);
    root.querySelector('[data-vtr-feed]')?.addEventListener('scroll', () => {}, { passive:true });
    observeCards();
    return root;
  }

  function observeCards() {
    observer?.disconnect();
    const feed = root?.querySelector('[data-vtr-feed]');
    if (!feed) return;
    const cards = [...feed.querySelectorAll('[data-vtr-card]')];
    if (!('IntersectionObserver' in window)) {
      activateCard(cards[0]);
      return;
    }
    observer = new IntersectionObserver(entries => {
      const best = entries.filter(e => e.isIntersecting).sort((a,b) => b.intersectionRatio-a.intersectionRatio)[0];
      if (best && best.intersectionRatio >= .6) activateCard(best.target);
    }, { root:feed, threshold:[.25,.6,.85] });
    cards.forEach(card => observer.observe(card));
  }

  function activateCard(card) {
    if (!card || activeCard === card) return;
    activeCard = card;
    root?.querySelectorAll('[data-vtr-frame]').forEach(frame => {
      const owner = frame.closest('[data-vtr-card]');
      if (owner === card) {
        const src = frame.dataset.src;
        if (src && frame.src !== src.replaceAll('&amp;','&')) frame.src = src.replaceAll('&amp;','&');
        const loading = owner.querySelector('.vtr-load'); if (loading) loading.style.display='none';
      } else if (frame.src && frame.src !== 'about:blank') {
        frame.src = 'about:blank';
        const loading = owner.querySelector('.vtr-load'); if (loading) loading.style.display='block';
      }
    });
  }

  function open() {
    const host = build();
    returnFocus = document.activeElement;
    host.hidden = false;
    document.body.style.overflow = 'hidden';
    document.body.classList.add('vt-reels-open');
    const feed = host.querySelector('[data-vtr-feed]');
    if (feed) feed.scrollTop = 0;
    activeCard = null;
    observeCards();
    const first = host.querySelector('[data-vtr-card]');
    if (first) activateCard(first);
    host.querySelector('[data-vtr-close]')?.focus();
    document.querySelectorAll('#pzCommunityRoot [data-pzc-nav]').forEach(button => button.classList.toggle('active', button.dataset.pzcNav === 'video'));
  }

  function close() {
    if (!root || root.hidden) return;
    observer?.disconnect(); observer = null; activeCard = null;
    root.querySelectorAll('[data-vtr-frame]').forEach(frame => { frame.src = 'about:blank'; });
    root.hidden = true;
    document.body.style.removeProperty('overflow');
    document.body.classList.remove('vt-reels-open');
    document.querySelectorAll('#pzCommunityRoot [data-pzc-nav]').forEach(button => button.classList.toggle('active', button.dataset.pzcNav === 'home'));
    if (returnFocus?.focus) returnFocus.focus();
  }

  async function shareVideo(videoId) {
    const item = VIDEO_LIBRARY.find(v => v.id === videoId);
    if (!item) return;
    const shareData = { title:item.title, text:`${item.title} – Video Vân Trì`, url:item.url };
    try {
      if (navigator.share) await navigator.share(shareData);
      else if (navigator.clipboard?.writeText) { await navigator.clipboard.writeText(item.url); if (typeof window.toast === 'function') window.toast('Đã sao chép liên kết video.', 'success'); }
      else window.open(item.url, '_blank', 'noopener,noreferrer');
    } catch (error) { if (error?.name !== 'AbortError') console.warn('[Vân Trì Reels share]', error); }
  }

  function onClick(event) {
    const navButton = event.target.closest('[data-vtr-nav]');
    if (navButton) {
      const destination = navButton.dataset.vtrNav;
      if (destination === 'video') return;
      close();
      if (destination === 'home') return;
      const communityButton = document.querySelector(`#pzCommunityRoot [data-pzc-nav="${destination}"]`);
      if (communityButton) communityButton.click();
      return;
    }
    const closeButton = event.target.closest('[data-vtr-close]');
    if (closeButton) { close(); return; }
    const filter = event.target.closest('[data-vtr-filter]');
    if (filter) {
      activeFilter = filter.dataset.vtrFilter || 'all';
      root.querySelectorAll('[data-vtr-filter]').forEach(button => button.classList.toggle('is-active', button === filter));
      const feed = root.querySelector('[data-vtr-feed]');
      if (feed) { feed.innerHTML = renderCards(); feed.scrollTop = 0; }
      activeCard = null; observeCards();
      const first = root.querySelector('[data-vtr-card]'); if (first) activateCard(first);
      return;
    }
    const share = event.target.closest('[data-vtr-share]');
    if (share) { void shareVideo(share.dataset.vtrShare); return; }
    const source = event.target.closest('[data-vtr-source]');
    if (source) {
      const item = VIDEO_LIBRARY.find(v => v.id === source.dataset.vtrSource);
      if (item) window.open(item.url, '_blank', 'noopener,noreferrer');
    }
  }

  window.VTReelsOpen = open;
  window.VTReelsClose = close;
  window.addEventListener('keydown', event => { if (event.key === 'Escape' && root && !root.hidden) close(); });
  if (window.__VT_REELS_PENDING_OPEN__) { window.__VT_REELS_PENDING_OPEN__ = false; open(); }
})();
