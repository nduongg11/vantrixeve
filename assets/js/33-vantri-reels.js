/* Vân Trì Reels – curated YouTube + member-uploaded community videos. */
(() => {
  'use strict';
  if (window.__VT_REELS_MODULE__) return;
  window.__VT_REELS_MODULE__ = true;

  const CURATED = [
    { id:'curated-TOZ3peU8Sho', youtubeId:'TOZ3peU8Sho', title:'Luật Pickleball dành cho người mới', creator:'Pickleball Daily', category:'beginner', caption:'Nắm nhanh luật giao bóng, tính điểm, khu vực kitchen và các nguyên tắc cơ bản.', sourceUrl:'https://www.youtube.com/watch?v=TOZ3peU8Sho' },
    { id:'curated-33oV4R38eBw', youtubeId:'33oV4R38eBw', title:'Làm chủ những cú đánh Pickleball cơ bản', creator:'Playo', category:'beginner', caption:'Hướng dẫn giao bóng, forehand, backhand, slice, dink và third-shot drop.', sourceUrl:'https://www.youtube.com/watch?v=33oV4R38eBw' },
    { id:'curated-JMwKyO4-WYU', youtubeId:'JMwKyO4-WYU', title:'Hướng dẫn chơi Pickleball từ cơ bản', creator:'Pickleball learning', category:'beginner', caption:'Làm quen cách chơi, vị trí trên sân và cách duy trì pha bóng.', sourceUrl:'https://www.youtube.com/watch?v=JMwKyO4-WYU' },
    { id:'curated-x5ceh-7DI1Y', youtubeId:'x5ceh-7DI1Y', title:'Chiến thuật đánh đôi', creator:'SLO Pickleball', category:'strategy', caption:'Cách phối hợp vị trí và xây dựng điểm số khi chơi đôi.', sourceUrl:'https://www.youtube.com/watch?v=x5ceh-7DI1Y' },
    { id:'curated-ib5AJCtyodQ', youtubeId:'ib5AJCtyodQ', title:'Chiến thuật đánh đôi – phần 2', creator:'SLO Pickleball', category:'strategy', caption:'Đọc tình huống và phối hợp cùng đồng đội.', sourceUrl:'https://www.youtube.com/watch?v=ib5AJCtyodQ' },
    { id:'curated-qH-I9P24Dco', youtubeId:'qH-I9P24Dco', title:'Stacking trong Pickleball', creator:'SLO Pickleball', category:'strategy', caption:'Tìm hiểu cách đổi vị trí và giữ bên đánh thuận tay.', sourceUrl:'https://www.youtube.com/watch?v=qH-I9P24Dco' },
    { id:'curated-LIW5GUhqdjk', youtubeId:'LIW5GUhqdjk', title:'Kỹ thuật giao bóng', creator:'SLO Pickleball', category:'skills', caption:'Luyện cú giao bóng ổn định và có chủ đích.', sourceUrl:'https://www.youtube.com/watch?v=LIW5GUhqdjk' },
    { id:'curated-TlcfSiCGshg', youtubeId:'TlcfSiCGshg', title:'Chiến thuật xử lý bóng nhanh', creator:'SLO Pickleball', category:'skills', caption:'Luyện phản xạ và lựa chọn cú đánh trong những pha bóng tốc độ.', sourceUrl:'https://www.youtube.com/watch?v=TlcfSiCGshg' },
    { id:'curated-oBpHOf05ux8', youtubeId:'oBpHOf05ux8', title:'Kỹ thuật Dink', creator:'Pickleball', category:'skills', caption:'Tập kiểm soát lực và đưa bóng nhẹ vào khu vực kitchen.', sourceUrl:'https://www.youtube.com/watch?v=oBpHOf05ux8' }
  ].map(item => ({ ...item, kind:'youtube', curated:true, postId:null, likeCount:0, commentCount:0, authorId:null, reacted:false }));

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const api = () => window.PZCommunityVideoAPI || null;
  const safeStore = {
    get(key, fallback='') { try { const value=localStorage.getItem(key); return value == null ? fallback : value; } catch (_) { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, String(value)); } catch (_) {} }
  };
  const state = {
    root:null, observer:null, activeCard:null, videos:[...CURATED], nextBefore:null, hasMore:false,
    loading:false, filter:'all', returnFocus:null, returnContext:null, commentsPost:null,
    soundEnabled:safeStore.get('vtReelsSound','0') === '1', playbackRate:Number(safeStore.get('vtReelsRate','1')) || 1,
    ytPlayers:new Map(), progressTimer:0, editPostId:null, settingsVideoId:null, seeking:false
  };
  let ytApiPromise = null;

  function styles() {
    if (document.getElementById('vtReelsStyles')) return;
    const style = document.createElement('style');
    style.id = 'vtReelsStyles';
    style.textContent = `
      #vtReelsRoot{position:fixed;inset:0;z-index:130000;display:flex;flex-direction:column;background:#020916;color:#f8fbff;padding-top:env(safe-area-inset-top,0px);padding-bottom:0;font-family:inherit;isolation:isolate}
      #vtReelsRoot[hidden]{display:none!important}#vtReelsRoot *{box-sizing:border-box}
      #vtReelsRoot .vtr-head{height:54px;flex:0 0 54px;display:flex;align-items:center;gap:10px;padding:0 12px;border-bottom:1px solid #1e3858;background:#071a34}
      #vtReelsRoot .vtr-back,#vtReelsRoot .vtr-add{height:38px;border:1px solid #31577e;border-radius:12px;background:#102b4d;color:#fff;font-weight:850}
      #vtReelsRoot .vtr-back{width:38px;font-size:24px;line-height:1}#vtReelsRoot .vtr-add{padding:0 12px;background:linear-gradient(110deg,#e9820b,#ffb52a);border:0;font-size:12px}
      #vtReelsRoot .vtr-title{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}#vtReelsRoot .vtr-title b{font-size:16px;font-weight:950}#vtReelsRoot .vtr-title small{font-size:10px;color:#9bb4d2}
      #vtReelsRoot .vtr-filters{display:flex;gap:7px;overflow-x:auto;padding:9px 12px;background:#071a34;scrollbar-width:none;flex:0 0 auto}
      #vtReelsRoot .vtr-filter{white-space:nowrap;border:1px solid #365a7f;border-radius:999px;padding:8px 13px;background:#102a49;color:#cfdef0;font-size:11px;font-weight:850}
      #vtReelsRoot .vtr-filter.is-active{background:#ffc02d;border-color:#ffc02d;color:#13213a}
      #vtReelsRoot .vtr-status{flex:0 0 auto;padding:4px 12px;background:#071a34;color:#8faecf;font-size:10px;min-height:18px}
      #vtReelsRoot .vtr-feed{flex:1;min-height:0;overflow-y:auto;overscroll-behavior:contain;scroll-snap-type:y mandatory;background:#000;-webkit-overflow-scrolling:touch}
      #vtReelsRoot .vtr-card{position:relative;height:100%;min-height:0;scroll-snap-align:start;scroll-snap-stop:always;overflow:hidden;background:#02050b;isolation:isolate}
      #vtReelsRoot .vtr-player{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:#000;overflow:hidden}
      #vtReelsRoot .vtr-poster{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.92;transition:opacity .2s;background:#06162b}
      #vtReelsRoot .vtr-yt-host{position:absolute;inset:0;width:100%;height:100%;z-index:1}
      #vtReelsRoot .vtr-yt-host iframe{width:100%;height:100%;border:0}
      #vtReelsRoot .vtr-player video{position:absolute;inset:0;z-index:1;width:100%;height:100%;object-fit:contain}
      #vtReelsRoot .vtr-player iframe{width:100%;height:100%;border:0;background:#000}
      #vtReelsRoot .vtr-load{position:absolute;inset:auto 16px 50% 16px;transform:translateY(50%);text-align:center;color:#d5e3f5;font-size:13px;pointer-events:none}
      #vtReelsRoot .vtr-overlay{position:absolute;z-index:4;inset:auto 0 24px;display:flex;align-items:flex-end;justify-content:space-between;gap:9px;padding:74px 12px 18px;background:linear-gradient(transparent,rgba(0,0,0,.84));pointer-events:none}
      #vtReelsRoot .vtr-copy{max-width:calc(100% - 62px);min-width:0;pointer-events:auto;text-shadow:0 2px 8px #000}
      #vtReelsRoot .vtr-source{display:flex;align-items:center;gap:7px;margin-bottom:7px;color:#fff;font-size:11px;font-weight:900}.vtr-avatar{width:28px;height:28px;flex:0 0 28px;border-radius:50%;object-fit:cover;border:1px solid #fff8;background:#173a5e}
      #vtReelsRoot .vtr-source i{width:7px;height:7px;border-radius:50%;background:#ffc02d}
      #vtReelsRoot .vtr-copy h3{font-size:15px;line-height:1.25;font-weight:950;margin:0 0 6px}#vtReelsRoot .vtr-copy p{font-size:12px;line-height:1.42;color:#e4edf8;margin:0 0 7px;white-space:pre-wrap;overflow-wrap:anywhere}
      #vtReelsRoot .vtr-copy small{color:#adc2dc;font-size:10px}
      #vtReelsRoot .vtr-actions{display:flex;flex-direction:column;align-items:center;gap:9px;pointer-events:auto;padding-bottom:6px;flex:0 0 48px;z-index:5}
      #vtReelsRoot .vtr-actions button{width:46px;min-height:44px;border:0;background:rgba(6,20,39,.78);border-radius:14px;color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;font-size:9px;font-weight:850;backdrop-filter:blur(8px)}
      #vtReelsRoot .vtr-actions button span{font-size:21px;line-height:1}#vtReelsRoot .vtr-actions button.is-liked{color:#ff6d91}#vtReelsRoot .vtr-actions button:disabled{opacity:.45}
      #vtReelsRoot .vtr-community-nav{display:grid;grid-template-columns:1fr 1fr 1.15fr 1fr 1fr;align-items:center;gap:2px;flex:0 0 auto;height:calc(62px + env(safe-area-inset-bottom,0px));min-height:62px;padding:3px 10px calc(3px + env(safe-area-inset-bottom,0px));border-top:1px solid #1b426d;background:linear-gradient(180deg,#0a2850,#061b3b);box-shadow:0 -8px 22px #00112f55}
      #vtReelsRoot .vtr-community-nav button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;min-width:0;min-height:46px;padding:2px 1px;border:0;border-radius:11px;background:transparent;color:#d1e3f8;font-size:10px;font-weight:800;white-space:nowrap}
      #vtReelsRoot .vtr-community-nav button svg{width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}#vtReelsRoot .vtr-community-nav button.is-active{color:#ffbf24}
      #vtReelsRoot .vtr-community-nav button.vtr-nav-plus{width:50px;height:50px;min-height:50px;justify-self:center;border-radius:50%;background:linear-gradient(145deg,#ffb62c,#ee7b08);color:#fff;font-size:28px;font-weight:500;box-shadow:0 5px 15px #f08b1570}
      #vtReelsRoot .vtr-modal{position:absolute;inset:0;z-index:1000;display:flex;align-items:flex-end;justify-content:center;background:rgba(0,0,0,.72);padding:12px 12px calc(12px + env(safe-area-inset-bottom,0px));isolation:isolate}
      #vtReelsRoot .vtr-modal[data-vtr-settings-modal],#vtReelsRoot .vtr-modal[data-vtr-manage-modal]{z-index:1200}
      #vtReelsRoot .vtr-modal[hidden]{display:none!important}#vtReelsRoot .vtr-sheet{position:relative;z-index:1201;width:min(100%,560px);max-height:min(78dvh,620px);overflow:auto;border:1px solid #54789c;border-radius:20px;background:#0b203a;padding:16px;box-shadow:0 20px 60px #000e;overscroll-behavior:contain}
      #vtReelsRoot .vtr-sheet h3{margin:0 0 12px;font-size:17px}#vtReelsRoot .vtr-sheet label{display:block;margin:10px 0 6px;font-size:12px;font-weight:850;color:#d6e7f9}
      #vtReelsRoot .vtr-sheet input,#vtReelsRoot .vtr-sheet textarea{display:block;width:100%;min-height:44px;border:1px solid #3e6388;border-radius:11px;padding:10px;background:#06172c;color:#fff;font:inherit;font-size:14px}
      #vtReelsRoot .vtr-sheet textarea{min-height:76px;resize:vertical}#vtReelsRoot .vtr-sheet .vtr-hint{color:#9db7d2;font-size:11px;line-height:1.4;margin:7px 0}
      #vtReelsRoot .vtr-sheet-actions{display:flex;gap:8px;margin-top:12px}#vtReelsRoot .vtr-sheet-actions button{flex:1;min-height:44px;border:1px solid #3b5f81;border-radius:11px;background:#173653;color:#fff;font-weight:850}
      #vtReelsRoot .vtr-sheet-actions button[type=submit]{background:linear-gradient(110deg,#e9820b,#ffb52a);color:#fff;border:0}#vtReelsRoot .vtr-sheet-actions button:disabled{opacity:.55}
      #vtReelsRoot .vtr-player-tools{position:absolute;z-index:8;top:12px;right:12px;display:flex;gap:8px}
      #vtReelsRoot .vtr-player-tools button{width:40px;height:40px;border:1px solid #ffffff55;border-radius:50%;background:#06172dbb;color:#fff;font-size:19px;display:grid;place-items:center;backdrop-filter:blur(8px)}
      #vtReelsRoot .vtr-player-tools button:active{transform:scale(.96)}
      #vtReelsRoot .vtr-play-center{position:absolute;z-index:7;left:50%;top:50%;transform:translate(-50%,-50%);width:58px;height:58px;border:1px solid #ffffff88;border-radius:50%;background:#06172d88;color:#fff;font-size:24px;display:grid;place-items:center;opacity:0;transition:opacity .16s;pointer-events:none}
      #vtReelsRoot .vtr-card.is-paused .vtr-play-center{opacity:1;pointer-events:auto}
      #vtReelsRoot .vtr-controlbar{position:absolute;z-index:10;left:10px;right:68px;bottom:2px;display:flex;align-items:center;gap:6px;height:27px;padding:2px 4px;border-radius:9px;background:linear-gradient(90deg,#06172dbb,#06172d66);color:#fff}
      #vtReelsRoot .vtr-controlbar button{width:24px;height:24px;flex:0 0 24px;border:0;background:transparent;color:#fff;font-size:14px;padding:0}
      #vtReelsRoot .vtr-controlbar time{font-size:9px;font-variant-numeric:tabular-nums;color:#fff;min-width:29px;text-align:center}
      #vtReelsRoot .vtr-seek{width:100%;min-width:0;height:20px;accent-color:#ffc02d;touch-action:pan-x;cursor:pointer}
      #vtReelsRoot .vtr-owner-menu{margin-left:auto;width:30px;height:30px;border:1px solid #ffffff55;border-radius:50%;background:#06172dbb;color:#fff;font-size:20px;line-height:1}
      #vtReelsRoot .vtr-settings-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:12px 0;border-bottom:1px solid #294866;color:#eaf3fc;font-size:13px}
      #vtReelsRoot .vtr-settings-row select{min-width:130px;max-width:55%;min-height:38px;border:1px solid #41658a;border-radius:9px;background:#06172c;color:#fff;padding:7px}
      #vtReelsRoot .vtr-sheet-action{min-height:36px;padding:0 12px;border:1px solid #41658a;border-radius:9px;background:#173653;color:#fff;font-weight:800}
      #vtReelsRoot .vtr-sheet .vtr-danger{background:#792b3b!important;border-color:#aa485a!important;color:#fff!important}
      #vtReelsRoot .vtr-poster{object-position:center center}
      @media(max-height:720px){#vtReelsRoot .vtr-head{height:48px;flex-basis:48px}#vtReelsRoot .vtr-filters{padding-top:6px;padding-bottom:6px}#vtReelsRoot .vtr-status{min-height:15px;padding-top:2px;padding-bottom:2px}#vtReelsRoot .vtr-community-nav{height:calc(56px + env(safe-area-inset-bottom,0px));min-height:56px}#vtReelsRoot .vtr-community-nav button.vtr-nav-plus{width:46px;height:46px;min-height:46px}}
      #vtReelsRoot .vtr-comments-list{display:grid;gap:9px;margin:10px 0;max-height:38vh;overflow:auto}#vtReelsRoot .vtr-comment{padding:9px 10px;border-radius:11px;background:#122e4c;color:#e6f1ff;font-size:12px;line-height:1.45;overflow-wrap:anywhere}#vtReelsRoot .vtr-comment b{display:block;margin-bottom:3px;color:#fff}
      #vtReelsRoot .vtr-empty{padding:30px 18px;text-align:center;color:#d0deee;font-size:13px;line-height:1.6}
      @media(min-width:768px){#vtReelsRoot .vtr-feed{display:flex;flex-direction:column;align-items:center;background:#020916}#vtReelsRoot .vtr-card{width:min(520px,100%);border-inline:1px solid #183657}}
    `;
    document.head.appendChild(style);
  }

  function normalizePost(post) {
    const media = Array.isArray(post.media) ? post.media.find(item => String(item?.mime || '').startsWith('video/')) : null;
    if (!media) return null;
    const youtube = media.mime === 'video/youtube';
    if (youtube && !/^[A-Za-z0-9_-]{11}$/.test(String(media.video_id || ''))) return null;
    if (!youtube && !/^https:\/\//i.test(String(media.url || ''))) return null;
    return {
      id:`post-${post.id}`, postId:post.id, kind:youtube ? 'youtube' : 'file', youtubeId:youtube ? media.video_id : '',
      url:youtube ? '' : media.url, sourceUrl:youtube ? (media.source_url || `https://www.youtube.com/watch?v=${media.video_id}`) : media.url,
      title:String(post.content || '').trim().slice(0,100) || (youtube ? 'Video YouTube từ cộng đồng' : 'Video thành viên Vân Trì'),
      caption:String(post.content || '').trim(), creator:String(post.author?.display_name || 'Thành viên Vân Trì'),
      avatarUrl:String(post.author?.avatar_url || ''), authorId:String(post.author?.id || ''),
      category:'community', createdAt:post.created_at || '', curated:false,
      likeCount:Number(post.reaction_count || 0), commentCount:Number(post.comment_count || 0), reacted:!!post.my_reaction,
      isMine:!!(post.author_profile_id && api()?.currentProfileId?.() && post.author_profile_id === api().currentProfileId()),
    };
  }

  function filteredVideos() {
    let rows = [...state.videos];
    if (state.filter === 'beginner') rows = rows.filter(v => v.category === 'beginner');
    else if (state.filter === 'skills') rows = rows.filter(v => v.category === 'skills');
    else if (state.filter === 'strategy') rows = rows.filter(v => v.category === 'strategy');
    else if (state.filter === 'latest') rows.sort((a,b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
    return rows;
  }

  function renderCards() {
    const videos = filteredVideos();
    if (!videos.length) return '<div class="vtr-empty">Chưa có video trong danh mục này. Hãy đăng video đầu tiên cho Cộng đồng Vân Trì!</div>';
    return videos.map((video,index) => {
      const safeId = String(video.id).replace(/[^a-zA-Z0-9_-]/g,'-');
      const poster = video.kind === 'youtube' ? `https://i.ytimg.com/vi/${encodeURIComponent(video.youtubeId)}/hqdefault.jpg` : '';
      const player = video.kind === 'youtube'
        ? `<img class="vtr-poster" data-vtr-poster src="${esc(poster)}" alt="" loading="lazy" decoding="async"><div class="vtr-yt-host" id="vtr-yt-${esc(safeId)}" data-vtr-yt-host data-video-id="${esc(video.youtubeId)}"></div>`
        : `<video data-vtr-video data-src="${esc(video.url)}" playsinline loop preload="none" disablepictureinpicture></video>`;
      const avatar = video.avatarUrl ? `<img class="vtr-avatar" src="${esc(video.avatarUrl)}" alt="" loading="lazy" decoding="async">` : '<span class="vtr-avatar">VT</span>';
      const creatorLine = video.curated ? `${esc(video.creator)} · Video tuyển chọn` : `${avatar}<span>${esc(video.creator)}</span>`;
      const likeButton = video.postId
        ? `<button type="button" data-vtr-like="${esc(video.postId)}" class="${video.reacted?'is-liked':''}"><span>♥</span>${video.likeCount}</button>`
        : `<button type="button" data-vtr-repost="${esc(video.id)}"><span>＋</span>Đăng lại</button>`;
      const commentButton = video.postId
        ? `<button type="button" data-vtr-comments="${esc(video.postId)}"><span>▢</span>${video.commentCount}</button>`
        : `<button type="button" data-vtr-source="${esc(video.id)}"><span>▶</span>Nguồn</button>`;
      return `<article class="vtr-card" data-vtr-card data-video-id="${esc(video.id)}">
        <div class="vtr-player">
          ${player}
          <div class="vtr-load">Đang chuẩn bị video…</div>
          <div class="vtr-player-tools"><button type="button" data-vtr-sound aria-label="Bật/tắt âm thanh">${state.soundEnabled?'🔊':'🔇'}</button><button type="button" data-vtr-settings="${esc(video.id)}" aria-label="Cài đặt video">⚙</button></div>
          <button type="button" class="vtr-play-center" data-vtr-play aria-label="Phát hoặc tạm dừng">▶</button>
          <div class="vtr-controlbar"><button type="button" data-vtr-play aria-label="Phát hoặc tạm dừng">▶</button><time data-vtr-current>0:00</time><input class="vtr-seek" data-vtr-seek type="range" min="0" max="1000" step="1" value="0" aria-label="Tua video"><time data-vtr-duration>0:00</time></div>
        </div>
        <div class="vtr-overlay"><div class="vtr-copy"><span class="vtr-source"><i></i>${creatorLine}${video.isMine?`<button class="vtr-owner-menu" type="button" data-vtr-manage="${esc(video.postId)}" aria-label="Quản lý video">⋯</button>`:''}</span><h3>${esc(video.title)}</h3><p>${esc(video.caption)}</p><small>${video.curated?'Video tuyển chọn Pickleball':'Video Cộng đồng Vân Trì'} · ${index+1}/${videos.length}</small></div>
          <div class="vtr-actions">${likeButton}${commentButton}<button type="button" data-vtr-share="${esc(video.id)}"><span>↗</span>Chia sẻ</button>${video.authorId?`<button type="button" data-vtr-follow="${esc(video.authorId)}"><span>＋</span>Theo dõi</button>`:''}</div></div>
      </article>`;
    }).join('');
  }

  function build() {
    if (state.root?.isConnected) return state.root;
    styles();
    const root = document.createElement('section');
    root.id='vtReelsRoot'; root.hidden=true; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','Video Vân Trì');
    root.innerHTML = `
      <header class="vtr-head"><button type="button" class="vtr-back" data-vtr-close aria-label="Quay lại">‹</button><div class="vtr-title"><b>Video Vân Trì</b><small>Vuốt lên để xem video tiếp theo</small></div><button type="button" class="vtr-add" data-vtr-compose>＋ Đăng video</button></header>
      <nav class="vtr-filters" aria-label="Lọc video"><button type="button" class="vtr-filter is-active" data-vtr-filter="all">Dành cho bạn</button><button type="button" class="vtr-filter" data-vtr-filter="latest">Mới nhất</button><button type="button" class="vtr-filter" data-vtr-filter="beginner">Người mới</button><button type="button" class="vtr-filter" data-vtr-filter="skills">Kỹ thuật</button><button type="button" class="vtr-filter" data-vtr-filter="strategy">Chiến thuật</button></nav>
      <div class="vtr-status" data-vtr-status>Video tuyển chọn Pickleball · Đang tải video cộng đồng…</div>
      <div class="vtr-feed" data-vtr-feed>${renderCards()}</div>
      <nav class="vtr-community-nav" aria-label="Điều hướng cộng đồng">
        <button type="button" data-vtr-nav="home"><svg viewBox="0 0 24 24"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"></path></svg><span>Trang chủ</span></button>
        <button type="button" data-vtr-nav="chat"><svg viewBox="0 0 24 24"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.5A2.5 2.5 0 0 1 4 13z"></path></svg><span>Phòng chat</span></button>
        <button type="button" class="vtr-nav-plus" data-vtr-nav="compose" aria-label="Tạo bài viết">＋</button>
        <button type="button" class="is-active" data-vtr-nav="video"><svg viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="m10 9 5 3-5 3z"></path></svg><span>Video</span></button>
        <button type="button" data-vtr-nav="profile"><svg viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="3.5"></circle><path d="M4.5 21v-1.8A5.2 5.2 0 0 1 9.7 14h4.6a5.2 5.2 0 0 1 5.2 5.2V21z"></path></svg><span>Cá nhân</span></button>
      </nav>
      <div class="vtr-modal" data-vtr-publish-modal hidden><form class="vtr-sheet" data-vtr-publish-form><h3>Đăng video vào Cộng đồng</h3><label for="vtrCaption">Mô tả video</label><textarea id="vtrCaption" name="content" maxlength="2200" placeholder="Chia sẻ khoảnh khắc Pickleball của bạn…"></textarea><label for="vtrFile">Tải video từ điện thoại</label><input id="vtrFile" name="file" type="file" accept="video/mp4,video/webm,video/quicktime"><p class="vtr-hint">MP4, WebM hoặc MOV · tối đa 25 MB · tối đa 60 giây.</p><label for="vtrYoutube">Hoặc dán link YouTube</label><input id="vtrYoutube" name="url" type="url" inputmode="url" placeholder="https://youtu.be/... hoặc youtube.com/watch?v=..."><p class="vtr-hint">Chỉ chọn một cách: tải video hoặc dán link. Video YouTube cần cho phép nhúng để phát trong PeakZone.</p><div class="vtr-sheet-actions"><button type="button" data-vtr-publish-cancel>Hủy</button><button type="submit">ĐĂNG VIDEO</button></div></form></div>
      <div class="vtr-modal" data-vtr-comments-modal hidden><div class="vtr-sheet"><h3>Bình luận video</h3><div class="vtr-comments-list" data-vtr-comments-list>Đang tải bình luận…</div><form data-vtr-comment-form><label for="vtrCommentInput">Viết bình luận</label><input id="vtrCommentInput" name="content" maxlength="1200" required placeholder="Nhập bình luận…"><div class="vtr-sheet-actions"><button type="button" data-vtr-comments-close>Đóng</button><button type="submit">GỬI</button></div></form></div></div>
      <div class="vtr-modal" data-vtr-settings-modal hidden><section class="vtr-sheet" role="dialog" aria-modal="true" aria-label="Cài đặt video"><h3>Cài đặt video</h3><div class="vtr-settings-row"><span>Chất lượng</span><select data-vtr-quality><option value="auto">Tự động</option></select></div><div class="vtr-settings-row"><span>Tốc độ phát</span><select data-vtr-rate><option value="0.5">0,5×</option><option value="0.75">0,75×</option><option value="1">Bình thường</option><option value="1.25">1,25×</option><option value="1.5">1,5×</option><option value="2">2×</option></select></div><div class="vtr-settings-row"><span>Âm thanh cho video tiếp theo</span><button type="button" data-vtr-global-sound class="vtr-sheet-action">${state.soundEnabled?'Đang bật':'Đang tắt'}</button></div><div class="vtr-sheet-actions"><button type="button" data-vtr-settings-close>Đóng</button></div></section></div>
      <div class="vtr-modal" data-vtr-manage-modal hidden><form class="vtr-sheet" data-vtr-edit-form><h3>Quản lý video của bạn</h3><label for="vtrEditCaption">Mô tả video</label><textarea id="vtrEditCaption" name="content" maxlength="2200" required></textarea><div class="vtr-sheet-actions"><button type="button" data-vtr-manage-close>Hủy</button><button type="submit">Lưu chỉnh sửa</button></div><div class="vtr-sheet-actions"><button type="button" class="vtr-danger" data-vtr-delete>🗑 Xóa video đã đăng</button></div></form></div>`;
    root.addEventListener('click', onClick);
    root.addEventListener('submit', onSubmit);
    root.addEventListener('change', onChange);
    root.addEventListener('input', onInput);
    document.body.appendChild(root);
    state.root=root;
    observeCards();
    return root;
  }

  function observeCards() {
    state.observer?.disconnect(); state.observer=null;
    const feed=state.root?.querySelector('[data-vtr-feed]');
    if (!feed) return;
    const cards=[...feed.querySelectorAll('[data-vtr-card]')];
    if (!('IntersectionObserver' in window)) { if(cards[0])activateCard(cards[0]); return; }
    const last=cards[cards.length-1];
    state.observer=new IntersectionObserver(entries=>{
      const best=entries.filter(e=>e.isIntersecting).sort((a,b)=>b.intersectionRatio-a.intersectionRatio)[0];
      if(best&&best.intersectionRatio>=.6) activateCard(best.target);
      if(last&&entries.some(e=>e.target===last&&e.isIntersecting)&&state.hasMore)void loadMore();
    },{root:feed,threshold:[.25,.6,.85]});
    cards.forEach(card=>state.observer.observe(card));
  }

  function stopProgressTimer(){if(state.progressTimer){clearInterval(state.progressTimer);state.progressTimer=0;}}
  function currentPlayer(){
    const card=state.activeCard;if(!card)return null;
    const id=card.dataset.videoId;
    const yt=state.ytPlayers.get(id);if(yt)return {kind:'youtube',player:yt,card};
    const video=card.querySelector('[data-vtr-video]');if(video?.src)return {kind:'file',player:video,card};
    return null;
  }
  function formatTime(seconds){if(!Number.isFinite(seconds)||seconds<0)return '0:00';const n=Math.floor(seconds);return `${Math.floor(n/60)}:${String(n%60).padStart(2,'0')}`;}
  function updateProgress(){
    const active=currentPlayer();if(!active)return;
    let current=0,duration=0,playing=false;
    try{
      if(active.kind==='youtube'){current=Number(active.player.getCurrentTime?.()||0);duration=Number(active.player.getDuration?.()||0);playing=active.player.getPlayerState?.()===1;}
      else{current=Number(active.player.currentTime||0);duration=Number(active.player.duration||0);playing=!active.player.paused;}
    }catch(_){return;}
    const card=active.card,seek=card.querySelector('[data-vtr-seek]');
    if(seek&&!state.seeking&&duration>0)seek.value=String(Math.round(current/duration*1000));
    const currentLabel=card.querySelector('[data-vtr-current]'),durationLabel=card.querySelector('[data-vtr-duration]');
    if(currentLabel)currentLabel.textContent=formatTime(current);if(durationLabel)durationLabel.textContent=formatTime(duration);
    card.classList.toggle('is-paused',!playing);
    card.querySelectorAll('[data-vtr-play]').forEach(button=>{button.textContent=playing?'Ⅱ':'▶';});
  }
  function startProgressTimer(){stopProgressTimer();updateProgress();state.progressTimer=setInterval(updateProgress,350);}
  function setGlobalSound(enabled){
    state.soundEnabled=!!enabled;safeStore.set('vtReelsSound',state.soundEnabled?'1':'0');
    state.root?.querySelectorAll('[data-vtr-sound]').forEach(button=>{button.textContent=state.soundEnabled?'🔊':'🔇';});
    state.root?.querySelectorAll('[data-vtr-global-sound]').forEach(button=>{button.textContent=state.soundEnabled?'Đang bật':'Đang tắt';});
    for(const player of state.ytPlayers.values()){try{if(state.soundEnabled)player.unMute();else player.mute();}catch(_){}}
    state.root?.querySelectorAll('[data-vtr-video]').forEach(video=>{video.muted=!state.soundEnabled;});
  }
  function loadYouTubeApi(){
    if(window.YT?.Player)return Promise.resolve(window.YT);
    if(ytApiPromise)return ytApiPromise;
    ytApiPromise=new Promise((resolve,reject)=>{
      const previous=window.onYouTubeIframeAPIReady;
      let settled=false;
      const done=()=>{if(settled)return;settled=true;clearTimeout(timer);try{if(typeof previous==='function')previous();}catch(_){}resolve(window.YT);};
      window.onYouTubeIframeAPIReady=done;
      const existing=document.querySelector('script[src*="youtube.com/iframe_api"]');
      if(!existing){const script=document.createElement('script');script.src='https://www.youtube.com/iframe_api';script.async=true;script.onerror=()=>{if(!settled){settled=true;reject(new Error('Không tải được trình phát YouTube.'));}};document.head.appendChild(script);}
      const timer=setTimeout(()=>{if(!settled){settled=true;reject(new Error('YouTube tải quá lâu. Hãy thử lại.'));}},15000);
      const poll=setInterval(()=>{if(window.YT?.Player){clearInterval(poll);done();}},100);
      setTimeout(()=>clearInterval(poll),16000);
    }).catch(error=>{ytApiPromise=null;throw error;});
    return ytApiPromise;
  }
  function destroyPlayerForCard(card){
    if(!card)return;const id=card.dataset.videoId;const player=state.ytPlayers.get(id);
    if(player){try{player.pauseVideo?.();player.destroy?.();}catch(_){}state.ytPlayers.delete(id);}
  }
  async function createYouTubePlayer(card){
    let host=card.querySelector('[data-vtr-yt-host]');const video=videoById(card.dataset.videoId);if(!host&&video?.youtubeId){host=document.createElement('div');host.className='vtr-yt-host';host.dataset.vtrYtHost='';host.dataset.videoId=video.youtubeId;host.id='vtr-yt-'+String(card.dataset.videoId).replace(/[^a-zA-Z0-9_-]/g,'-');card.querySelector('.vtr-player')?.appendChild(host);}
    if(!host||host.dataset.created==='1'||host.dataset.loading==='1')return;
    host.dataset.loading='1';const videoId=host.dataset.videoId;
    try{
      await loadYouTubeApi();
      if(!card.isConnected||state.activeCard!==card){host.dataset.loading='0';return;}
      host.dataset.loading='0';host.dataset.created='1';
      const player=new window.YT.Player(host,{width:'100%',height:'100%',videoId,host:'https://www.youtube-nocookie.com',playerVars:{autoplay:1,controls:0,disablekb:1,fs:0,iv_load_policy:3,modestbranding:1,playsinline:1,rel:0,enablejsapi:1,origin:location.origin},events:{
        onReady:event=>{state.ytPlayers.set(card.dataset.videoId,event.target);if(card!==state.activeCard){try{event.target.pauseVideo();}catch(_){}return;}try{if(state.soundEnabled)event.target.unMute();else event.target.mute();event.target.setPlaybackRate(state.playbackRate);event.target.playVideo();}catch(_){}const loader=card.querySelector('.vtr-load');if(loader)loader.style.display='none';startProgressTimer();},
        onStateChange:event=>{if(card===state.activeCard)updateProgress();},
        onError:event=>{const loader=card.querySelector('.vtr-load');if(loader){loader.textContent='Video không cho phép nhúng hoặc không khả dụng.';loader.style.display='block';}}
      }});
      state.ytPlayers.set(card.dataset.videoId,player);
    }catch(error){host.dataset.created='0';host.dataset.loading='0';const loader=card.querySelector('.vtr-load');if(loader)loader.textContent=error.message||'Không tải được video.';}
  }
  function warmNextPoster(card){
    const feed=state.root?.querySelector('[data-vtr-feed]');if(!feed)return;
    const cards=[...feed.querySelectorAll('[data-vtr-card]')],index=cards.indexOf(card),next=cards[index+1];
    const img=next?.querySelector('[data-vtr-poster]');if(img?.dataset.warmed!=='1'&&img){img.dataset.warmed='1';const preloader=new Image();preloader.src=img.src;}
  }
  function activateCard(card) {
    if (!card || state.activeCard===card) return;
    const previous=state.activeCard;
    stopProgressTimer();
    if(previous){destroyPlayerForCard(previous);previous.querySelectorAll('[data-vtr-video]').forEach(video=>{try{video.pause();}catch(_){};});}
    state.activeCard=card;
    state.root?.querySelectorAll('[data-vtr-card]').forEach(other=>{
      if(other===card)return;
      other.querySelectorAll('[data-vtr-video]').forEach(video=>{try{video.pause();}catch(_){};});
      destroyPlayerForCard(other);
    });
    const youtubeHost=card.querySelector('[data-vtr-yt-host]');
    if(youtubeHost){void createYouTubePlayer(card);}
    const video=card.querySelector('[data-vtr-video]');
    if(video){
      if(!video.src){video.src=video.dataset.src||'';video.load();}
      video.muted=!state.soundEnabled;video.playbackRate=state.playbackRate;
      video.play().then(()=>{const loading=card.querySelector('.vtr-load');if(loading)loading.style.display='none';}).catch(()=>{card.classList.add('is-paused');});
      startProgressTimer();
    }
    warmNextPoster(card);
  }

  function paintFeed(preserveScroll = false) {
    const feed=state.root?.querySelector('[data-vtr-feed]'); if(!feed)return;
    const previousTop=feed.scrollTop;
    const previousId=state.activeCard?.dataset.videoId || '';
    stopProgressTimer();
    state.ytPlayers.forEach((player)=>{try{player.pauseVideo?.();player.destroy?.();}catch(_){}});state.ytPlayers.clear();
    feed.innerHTML=renderCards();
    feed.scrollTop=preserveScroll?previousTop:0;
    state.activeCard=null; observeCards();
    const cards=[...feed.querySelectorAll('[data-vtr-card]')];
    const current=preserveScroll&&previousId?cards.find(card=>card.dataset.videoId===previousId):null;
    if(current)activateCard(current);else if(cards[0])activateCard(cards[0]);
  }

  async function refreshVideos() {
    const status=state.root?.querySelector('[data-vtr-status]');
    const service=api();
    if(!service?.list){if(status)status.textContent='Chỉ hiển thị video tuyển chọn. Hãy cập nhật module Cộng đồng để tải video thành viên.';return;}
    try{
      const result=await service.list({limit:24});
      const community=(result.items||[]).map(normalizePost).filter(Boolean);
      const seen=new Set(community.filter(v=>v.kind==='youtube').map(v=>v.youtubeId));
      const curated=CURATED.filter(v=>!seen.has(v.youtubeId));
      state.videos=[...community,...curated];
      state.nextBefore=result.next_before; state.hasMore=!!result.has_more;
      if(status)status.textContent=`${community.length} video từ thành viên · ${curated.length} video tuyển chọn`;
    }catch(error){
      state.videos=[...CURATED];
      if(status)status.textContent='Chưa tải được video thành viên: '+String(error.message||error).slice(0,120);
    }
    paintFeed();
  }

  async function loadMore() {
    if(state.loading||!state.hasMore||!state.nextBefore)return;
    const service=api(); if(!service?.list)return;
    state.loading=true;
    try{
      const result=await service.list({limit:24,before:state.nextBefore});
      const more=(result.items||[]).map(normalizePost).filter(Boolean);
      const existing=new Set(state.videos.map(v=>v.id));
      state.videos.push(...more.filter(v=>!existing.has(v.id)));
      state.nextBefore=result.next_before;state.hasMore=!!result.has_more;
      paintFeed(true);
    }catch(error){console.warn('[Vân Trì Reels load more]',error);}
    finally{state.loading=false;}
  }

  function captureReturnContext() {
    const communityRoot=document.getElementById('pzCommunityRoot');
    const communityBody=communityRoot?.querySelector('.pzc-body') || null;
    const navButtons=communityRoot ? [...communityRoot.querySelectorAll('[data-pzc-nav]')] : [];
    return {
      returnFocus: document.activeElement,
      communityRoot,
      communityWasOpen: !!communityRoot?.classList.contains('open'),
      communityScrollTop: communityBody?.scrollTop || 0,
      communityNav: navButtons.map(button=>({button, active:button.classList.contains('active')})),
      bodyOverflow: document.body.style.overflow || '',
      hadReelsBodyClass: document.body.classList.contains('vt-reels-open')
    };
  }

  function restoreReturnContext(context) {
    if (!context) return;
    const root=context.communityRoot;
    if (root?.isConnected) {
      // Reels is an overlay: reveal the exact community view that opened it.
      if (context.communityWasOpen) root.classList.add('open');
      context.communityNav.forEach(({button,active})=>{
        if (button?.isConnected) button.classList.toggle('active', active);
      });
      const body=root.querySelector('.pzc-body');
      if (body) body.scrollTop=context.communityScrollTop;
    }
    if (context.bodyOverflow) document.body.style.overflow=context.bodyOverflow;
    else document.body.style.removeProperty('overflow');
    document.body.classList.toggle('vt-reels-open', context.hadReelsBodyClass);
    if (context.returnFocus?.isConnected && typeof context.returnFocus.focus==='function') {
      try { context.returnFocus.focus({preventScroll:true}); } catch (_) { context.returnFocus.focus(); }
    }
  }

  function open() {
    const host=build();
    state.returnContext=captureReturnContext();
    state.returnFocus=state.returnContext.returnFocus;
    host.hidden=false;
    document.body.style.overflow='hidden';document.body.classList.add('vt-reels-open');
    const feed=host.querySelector('[data-vtr-feed]');if(feed)feed.scrollTop=0;
    state.activeCard=null;observeCards();
    const first=host.querySelector('[data-vtr-card]');if(first)activateCard(first);
    host.querySelector('[data-vtr-close]')?.focus();
    document.querySelectorAll('#pzCommunityRoot [data-pzc-nav]').forEach(button=>button.classList.toggle('active',button.dataset.pzcNav==='video'));
    void refreshVideos();
  }

  function close() {
    if(!state.root||state.root.hidden)return;
    state.observer?.disconnect();state.observer=null;stopProgressTimer();
    state.ytPlayers.forEach(player=>{try{player.pauseVideo?.();player.destroy?.();}catch(_){}});state.ytPlayers.clear();state.activeCard=null;
    state.root.querySelectorAll('[data-vtr-video]').forEach(video=>{try{video.pause();}catch(_){}});
    state.root.hidden=true;
    const previous=state.returnContext;
    state.returnContext=null;
    restoreReturnContext(previous);
  }

  function videoById(id){return state.videos.find(item=>item.id===id)||null;}
  async function shareVideo(id){
    const item=videoById(id);if(!item)return;
    const url=item.sourceUrl||item.url||location.href;
    try{if(navigator.share)await navigator.share({title:item.title,text:`${item.title} – Video Vân Trì`,url});else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(url);if(window.toast)window.toast('Đã sao chép liên kết video.','success');else alert('Đã sao chép liên kết video.');}else window.open(url,'_blank','noopener,noreferrer');}
    catch(error){if(error?.name!=='AbortError')console.warn('[Vân Trì Reels share]',error);}
  }

  function activeVideoItem(){return state.activeCard?videoById(state.activeCard.dataset.videoId):null;}
  function openSettings(videoId){
    const item=videoById(videoId);if(!item)return;state.settingsVideoId=videoId;
    const modal=state.root.querySelector('[data-vtr-settings-modal]');const quality=modal.querySelector('[data-vtr-quality]');const rate=modal.querySelector('[data-vtr-rate]');
    quality.innerHTML='<option value="auto">Tự động</option>';
    const player=state.ytPlayers.get(videoId);
    if(player){try{let levels=player.getAvailableQualityLevels?.()||[];if(!levels.length)levels=['hd1080','hd720','large','medium','small'];for(const level of levels){if(!level)continue;const option=document.createElement('option');option.value=level;option.textContent=({hd2160:'2160p',hd1440:'1440p',hd1080:'1080p',hd720:'720p',large:'480p',medium:'360p',small:'240p',tiny:'144p'})[level]||level;quality.appendChild(option);}const selected=player.getPlaybackQuality?.();if(selected&&[...quality.options].some(option=>option.value===selected))quality.value=selected;}catch(_){}}
    else if(item.kind==='file'){const opt=document.createElement('option');opt.value='source';opt.textContent='Chất lượng gốc';quality.appendChild(opt);}
    rate.value=String(state.playbackRate||1);setGlobalSound(state.soundEnabled);modal.hidden=false;
  }
  function seekActive(value){
    const active=currentPlayer();if(!active)return;let duration=0;
    try{duration=active.kind==='youtube'?Number(active.player.getDuration?.()||0):Number(active.player.duration||0);const time=Math.max(0,Math.min(duration,duration*(Number(value)/1000)));if(active.kind==='youtube')active.player.seekTo(time,true);else active.player.currentTime=time;}catch(_){}
  }
  function togglePlay(){
    const active=currentPlayer();if(!active)return;
    try{if(active.kind==='youtube'){const playing=active.player.getPlayerState?.()===1;if(playing)active.player.pauseVideo();else active.player.playVideo();}else if(active.player.paused)active.player.play().catch(()=>{});else active.player.pause();}catch(_){}
    setTimeout(updateProgress,80);
  }
  function setPlaybackRate(rate){
    const value=Math.max(.25,Math.min(2,Number(rate)||1));state.playbackRate=value;safeStore.set('vtReelsRate',value);
    const active=currentPlayer();if(active){try{if(active.kind==='youtube')active.player.setPlaybackRate(value);else active.player.playbackRate=value;}catch(_){}}
  }
  function setQuality(quality){
    const active=currentPlayer();if(!active||active.kind!=='youtube')return;
    try{if(quality==='auto')active.player.setPlaybackQuality('default');else active.player.setPlaybackQuality(quality);}catch(_){}
  }
  function openManage(postId){
    const item=state.videos.find(v=>v.postId===postId);if(!item||!item.isMine){alert('Bạn chỉ có thể sửa hoặc xóa video do mình đăng.');return;}
    state.editPostId=postId;state.root.querySelector('#vtrEditCaption').value=item.caption||'';state.root.querySelector('[data-vtr-manage-modal]').hidden=false;
  }
  async function deleteManagedVideo(){
    const postId=state.editPostId;if(!postId)return;
    if(!confirm('Xóa video này khỏi Cộng đồng Vân Trì?'))return;
    const button=state.root.querySelector('[data-vtr-delete]');button.disabled=true;
    try{await api().delete(postId);state.videos=state.videos.filter(v=>v.postId!==postId);state.root.querySelector('[data-vtr-manage-modal]').hidden=true;state.editPostId=null;paintFeed();}
    catch(error){alert('Không xóa được video: '+error.message);}
    finally{button.disabled=false;}
  }

  async function showComments(postId){
    const service=api();if(!service?.comments)return;
    state.commentsPost=postId;
    const modal=state.root.querySelector('[data-vtr-comments-modal]');const list=modal.querySelector('[data-vtr-comments-list]');
    modal.hidden=false;list.textContent='Đang tải bình luận…';
    try{const comments=await service.comments(postId);list.innerHTML=comments.length?comments.map(c=>`<div class="vtr-comment"><b>${esc(c.author_name||'Thành viên')}</b>${esc(c.content)}</div>`).join(''):'<div class="vtr-empty">Chưa có bình luận. Hãy là người đầu tiên!</div>';}
    catch(error){list.textContent='Không tải được bình luận: '+error.message;}
  }

  async function onClick(event) {
    const nav=event.target.closest('[data-vtr-nav]');
    if(nav){const destination=nav.dataset.vtrNav;if(destination==='video')return;close();if(destination==='home')return;const button=document.querySelector(`#pzCommunityRoot [data-pzc-nav="${destination}"]`);if(button)button.click();return;}
    if(event.target.closest('[data-vtr-close]')){close();return;}
    if(event.target.closest('[data-vtr-compose]')){state.root.querySelector('[data-vtr-publish-modal]').hidden=false;return;}
    if(event.target.closest('[data-vtr-publish-cancel]')){state.root.querySelector('[data-vtr-publish-modal]').hidden=true;return;}
    if(event.target.closest('[data-vtr-comments-close]')){state.root.querySelector('[data-vtr-comments-modal]').hidden=true;return;}
    if(event.target.closest('[data-vtr-settings-close]')){state.root.querySelector('[data-vtr-settings-modal]').hidden=true;return;}
    if(event.target.closest('[data-vtr-manage-close]')){state.root.querySelector('[data-vtr-manage-modal]').hidden=true;state.editPostId=null;return;}
    if(event.target.closest('[data-vtr-delete]')){await deleteManagedVideo();return;}
    if(event.target.closest('[data-vtr-play]')){togglePlay();return;}
    if(event.target.closest('[data-vtr-sound]')){setGlobalSound(!state.soundEnabled);const active=currentPlayer();if(active?.kind==='youtube'){try{if(state.soundEnabled){active.player.unMute();active.player.setVolume(100);}else active.player.mute();}catch(_){}}else if(active?.kind==='file'){active.player.muted=!state.soundEnabled;}return;}
    if(event.target.closest('[data-vtr-global-sound]')){setGlobalSound(!state.soundEnabled);return;}
    const settings=event.target.closest('[data-vtr-settings]');if(settings){openSettings(settings.dataset.vtrSettings);return;}
    const manage=event.target.closest('[data-vtr-manage]');if(manage){openManage(manage.dataset.vtrManage);return;}
    const modalBg=event.target.closest('.vtr-modal');if(modalBg&&event.target===modalBg){modalBg.hidden=true;return;}
    const filter=event.target.closest('[data-vtr-filter]');
    if(filter){state.filter=filter.dataset.vtrFilter||'all';state.root.querySelectorAll('[data-vtr-filter]').forEach(button=>button.classList.toggle('is-active',button===filter));paintFeed();return;}
    if(event.target.matches('[data-vtr-rate]')){setPlaybackRate(event.target.value);return;}
    if(event.target.matches('[data-vtr-quality]')){setQuality(event.target.value);return;}
    const like=event.target.closest('[data-vtr-like]');
    if(like){const service=api();if(!service?.react)return;like.disabled=true;try{const result=await service.react(like.dataset.vtrLike);const item=state.videos.find(v=>v.postId===like.dataset.vtrLike);if(item){const wasReacted=!!item.reacted;const isReacted=!!result.reacted;if(!wasReacted&&isReacted)item.likeCount++;if(wasReacted&&!isReacted)item.likeCount=Math.max(0,item.likeCount-1);item.reacted=isReacted;like.classList.toggle('is-liked',isReacted);like.innerHTML=`<span>♥</span>${item.likeCount}`;}}catch(error){alert('Không thích được video: '+error.message);}finally{like.disabled=false;}return;}
    const comments=event.target.closest('[data-vtr-comments]');if(comments){void showComments(comments.dataset.vtrComments);return;}
    const repost=event.target.closest('[data-vtr-repost]');if(repost){const item=videoById(repost.dataset.vtrRepost);if(!item)return;repost.disabled=true;try{await api().publishYouTube(item.sourceUrl,item.caption);await refreshVideos();const status=state.root.querySelector('[data-vtr-status]');if(status)status.textContent='Đã chia sẻ video tuyển chọn vào Cộng đồng. Giờ thành viên có thể thích và bình luận.';}catch(error){alert('Không đăng lại được video: '+error.message);}finally{repost.disabled=false;}return;}
    const share=event.target.closest('[data-vtr-share]');if(share){void shareVideo(share.dataset.vtrShare);return;}
    const source=event.target.closest('[data-vtr-source]');if(source){const item=videoById(source.dataset.vtrSource);if(item?.sourceUrl)window.open(item.sourceUrl,'_blank','noopener,noreferrer');return;}
    const follow=event.target.closest('[data-vtr-follow]');if(follow){try{const result=await window.PZCommunityToggleFollow?.(follow.dataset.vtrFollow);alert(result?.following?'Đã theo dõi thành viên.':'Đã cập nhật theo dõi.');}catch(error){alert('Không theo dõi được: '+error.message);}return;}
    const more=event.target.closest('[data-vtr-card]');
    if(more){const feed=state.root.querySelector('[data-vtr-feed]');const cards=[...feed.querySelectorAll('[data-vtr-card]')];if(cards.indexOf(more)>=cards.length-2)void loadMore();}
  }

  async function onSubmit(event){
    if(event.target.matches('[data-vtr-publish-form]')){
      event.preventDefault();const form=event.target;const file=form.elements.file.files?.[0]||null;const url=form.elements.url.value.trim();const content=form.elements.content.value.trim();
      if((file&&url)||(!file&&!url)){alert('Hãy chọn một video để tải lên hoặc dán một link YouTube.');return;}
      const button=form.querySelector('[type=submit]');button.disabled=true;button.textContent='ĐANG ĐĂNG…';
      try{
        const service=api();if(!service)throw new Error('Kết nối Cộng đồng chưa sẵn sàng.');
        if(file)await service.publishFile(file,content);else await service.publishYouTube(url,content);
        form.reset();state.root.querySelector('[data-vtr-publish-modal]').hidden=true;state.filter='all';state.root.querySelectorAll('[data-vtr-filter]').forEach(b=>b.classList.toggle('is-active',b.dataset.vtrFilter==='all'));await refreshVideos();
        const status=state.root.querySelector('[data-vtr-status]');if(status)status.textContent='Đã đăng video vào Cộng đồng Vân Trì.';
      }catch(error){alert('Không đăng được video: '+error.message);}
      finally{button.disabled=false;button.textContent='ĐĂNG VIDEO';}
      return;
    }
    if(event.target.matches('[data-vtr-edit-form]')){
      event.preventDefault();const form=event.target;const postId=state.editPostId;const content=form.elements.content.value.trim();if(!postId||!content){alert('Vui lòng nhập mô tả video.');return;}
      const button=form.querySelector('[type=submit]');button.disabled=true;button.textContent='ĐANG LƯU…';
      try{await api().update(postId,content);const item=state.videos.find(v=>v.postId===postId);if(item){item.caption=content;item.title=content.slice(0,100)||'Video thành viên Vân Trì';}state.root.querySelector('[data-vtr-manage-modal]').hidden=true;state.editPostId=null;paintFeed(true);}
      catch(error){alert('Không sửa được video: '+error.message);}
      finally{button.disabled=false;button.textContent='Lưu chỉnh sửa';}
      return;
    }
    if(event.target.matches('[data-vtr-comment-form]')){
      event.preventDefault();const form=event.target;const content=form.elements.content.value.trim();if(!content||!state.commentsPost)return;
      const button=form.querySelector('[type=submit]');button.disabled=true;
      try{await api().comment(state.commentsPost,content);form.reset();await showComments(state.commentsPost);const item=state.videos.find(v=>v.postId===state.commentsPost);if(item){item.commentCount++;const button=state.root.querySelector(`[data-vtr-comments="${CSS.escape(state.commentsPost)}"]`);if(button)button.innerHTML=`<span>▢</span>${item.commentCount}`;}}
      catch(error){alert('Không gửi được bình luận: '+error.message);}finally{button.disabled=false;}
    }
  }

  function onInput(event){
    if(event.target.matches('[data-vtr-seek]')){state.seeking=true;seekActive(event.target.value);state.seeking=false;updateProgress();}
  }

  function onChange(event){
    if(event.target.matches('[data-vtr-rate]'))setPlaybackRate(event.target.value);
    if(event.target.matches('[data-vtr-quality]'))setQuality(event.target.value);
    if(event.target.matches('#vtrFile')){
      const file=event.target.files?.[0];if(file&&file.size>25*1024*1024){alert('Video tối đa 25 MB.');event.target.value='';}
    }
  }

  window.VTReelsOpen=open;
  window.VTReelsClose=close;
  window.addEventListener('keydown',event=>{if(event.key==='Escape'&&state.root&&!state.root.hidden)close();});
  if(window.__VT_REELS_PENDING_OPEN__){window.__VT_REELS_PENDING_OPEN__=false;open();}
})();
