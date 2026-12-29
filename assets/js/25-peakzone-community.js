/* PEAKZONE Community – shared feed shown inside Sảnh chờ and Trà đá Vân Trì.
 * Additive module. It does not replace either existing lounge or chat view.
 */
(function () {
  'use strict';
  if (window.__PZ_COMMUNITY_ACTIVE__) return;
  window.__PZ_COMMUNITY_ACTIVE__ = true;

  const ROOT_ID = 'pzCommunityRoot';
  const STYLE_ID = 'pzCommunityStyles';
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const ctx = () => window.PZLobbyCommunityContext?.() || null;
  const baseUrl = () => (typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : window.SUPABASE_URL || '').replace(/\/$/, '');
  const anonKey = () => typeof SUPABASE_KEY !== 'undefined' ? SUPABASE_KEY : window.SUPABASE_KEY || '';
  const client = () => typeof sbClient !== 'undefined' ? sbClient : window.sbClient;
  const COMMUNITY_BUILD = '2026-12-28-community-r2-profile-crop-post-02';
  async function resolveContext() {
    const base = ctx();
    if (!base?.token) return base;
    if (!base.isOwnerLounge) return base;
    let ownerToken = base.ownerToken || window.PZOwner?.token?.() || null;
    if (!ownerToken) ownerToken = await window.PZOwner?.login?.();
    if (!ownerToken || ownerToken === 'absent') throw new Error('Phiên chủ sân không hợp lệ. Vui lòng đăng nhập lại chủ sân rồi mở Trà đá Vân Trì.');
    return { ...base, ownerToken };
  }
  async function checkCommunityHealth() {
    const response = await fetch(baseUrl() + '/functions/v1/pz-community', {
      method:'POST', headers:{'Content-Type':'application/json', apikey:anonKey(), Authorization:'Bearer ' + anonKey()},
      body:JSON.stringify({action:'health'})
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.ok || data.version !== COMMUNITY_BUILD) {
      const failed = Object.entries(data.checks || {}).filter(([name,ok]) => !ok && name !== 'migration76_lobby_video_auth').map(([name]) => name);
      if (!response.ok || !data.ok) {
        const details = failed.length ? ` Các mục chưa đạt: ${failed.join(', ')}.` : '';
        throw new Error(`${data.error || `Health Check pz-community thất bại (HTTP ${response.status}).`}${details} Kiểm tra migration 43, 49, 66, 67, 75, 77 và SQL82. Phòng video chung cần migration 76.`);
      }
      throw new Error(`Phiên bản Cộng đồng không đồng bộ: frontend yêu cầu ${COMMUNITY_BUILD}, nhưng máy chủ trả ${data.version || 'không có version'}. Hãy cập nhật đúng assets/js/25-peakzone-community.js và deploy lại Netlify.`);
    }
    return data;
  }
  const state = { open:false, profile:null, profiles:new Map(), posts:[], nextBefore:null, hasMore:false, busy:false, filter:'all', channel:null, profileChannel:null, newItems:0, commentsOpen:new Set(), reactionOpen:new Set(), replyingTo:null, stickers:[], lastLoadedAt:0, cacheKey:'', searchQuery:'', searchResults:[], searchBusy:false, searchError:'', searchTimer:0, searchSequence:0, searchOpen:false, composeOpen:false };
  const REACTIONS = [{id:'love',emoji:'❤️',label:'Thả tim'},{id:'haha',emoji:'😂',label:'Haha'},{id:'sad',emoji:'😢',label:'Buồn'},{id:'angry',emoji:'😡',label:'Phẫn nộ'}];
  const stickerById = id => state.stickers.find(x => x.id === id && String(x.file || '').startsWith('/assets/stickers/')) || null;
  const stickerPickerHtml = postId => state.stickers.slice(0,48).map(x=>`<button type="button" data-pzc-sticker="${esc(x.id)}" data-pzc-sticker-post="${esc(postId)}" title="${esc(x.label||'Nhãn dán')}"><img src="${esc(x.file)}" alt="${esc(x.label||'Nhãn dán')}" loading="lazy"></button>`).join('');
  const commentContentHtml = value => {
    const text = String(value || '');
    const match = /^\[\[PZ_COMMUNITY_STICKER:([A-Za-z0-9_-]{1,80})\]\]$/.exec(text);
    if (match) { const sticker = stickerById(match[1]); if (sticker) return `<img class="pzc-comment-sticker" src="${esc(sticker.file)}" alt="${esc(sticker.label || 'Nhãn dán')}" loading="lazy">`; }
    return esc(text).replace(/\n/g,'<br>');
  };
  async function loadStickerCatalog(){
    if (state.stickers.length) return;
    try { const r=await fetch('/assets/stickers/catalog.json',{cache:'force-cache'}); if(!r.ok) return; const rows=await r.json();
      state.stickers=(Array.isArray(rows)?rows:[]).filter(x=>/^[A-Za-z0-9_-]{1,80}$/.test(String(x.id||'')) && String(x.file||'').startsWith('/assets/stickers/') && String(x.file||'').endsWith('.webp')).slice(0,160);
    } catch(e){ console.warn('[PEAKZONE sticker catalog]',e); }
  }
  const api = async (action, extra = {}) => {
    const c = await resolveContext();
    if (!c?.token || c.token !== ctx()?.token) throw new Error('Hãy vào Sảnh chờ hoặc Trà đá Vân Trì trước khi sử dụng Cộng đồng.');
    const response = await fetch(baseUrl() + '/functions/v1/pz-community', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', apikey:anonKey(), Authorization:'Bearer ' + anonKey() },
      body:JSON.stringify({ action, p_token:c.token, ...(c.ownerToken ? {p_owner:c.ownerToken} : {}), ...extra })
    });
    const data = await response.json().catch(() => ({}));
    if (ctx()?.token !== c.token) throw new Error('Phiên đã thay đổi. Hãy mở lại Cộng đồng.');
    if (!response.ok || !data.ok) throw new Error(data.error || `Không kết nối được Cộng đồng (${response.status}).`);
    return data;
  };
  const avatar = (url, name, size='42px') => url
    ? `<img src="${esc(url)}" alt="Ảnh đại diện ${esc(name || '')}" style="width:${size};height:${size};object-fit:cover;border-radius:50%;display:block" loading="lazy">`
    : `<span class="pzc-avatar-fallback" style="width:${size};height:${size}">${esc(String(name || 'K').trim().split(/\s+/).slice(-2).map(x=>x[0]||'').join('').toUpperCase() || 'K')}</span>`;
  const mediaHtml = media => {
    const list = Array.isArray(media) ? media : [];
    if (!list.length) return '';
    return `<div class="pzc-media ${list.length > 1 ? 'multi' : ''}">${list.map(m => {
      const url = String(m.url || '');
      if (!/^https:\/\//i.test(url)) return '';
      if (String(m.mime || '') === 'video/youtube') {
        const videoId = String(m.video_id || '');
        if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) return '';
        return `<iframe title="Video YouTube cộng đồng" src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(videoId)}?playsinline=1&rel=0" allow="accelerometer; autoplay; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen loading="lazy" style="display:block;width:100%;aspect-ratio:16/9;border:0;background:#06172e"></iframe>`;
      }
      return String(m.mime || '').startsWith('video/')
        ? `<video controls playsinline preload="metadata" src="${esc(url)}"></video>`
        : `<img src="${esc(url)}" alt="Ảnh cộng đồng" loading="lazy" decoding="async">`;
    }).join('')}</div>`;
  };
  const timeLabel = value => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(date);
  };
  const ageLabel = value => {
    const time = new Date(value).getTime();
    if (!Number.isFinite(time)) return '';
    const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
    if (minutes < 1) return 'Vừa xong';
    if (minutes < 60) return `${minutes} phút trước`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} giờ trước`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} ngày trước`;
    return timeLabel(value);
  };
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style'); style.id = STYLE_ID;
    style.textContent = `
      #${ROOT_ID}{position:fixed;inset:0;z-index:10080;background:#07111feF;display:none;align-items:center;justify-content:center;padding:12px;color:#eaf2fb;overscroll-behavior:contain}
      #${ROOT_ID}.open{display:flex}#${ROOT_ID} *{box-sizing:border-box}
      #${ROOT_ID} .pzc-shell{width:min(100%,820px);height:min(94vh,940px);height:min(94svh,940px);max-height:100%;display:flex;flex-direction:column;overflow:hidden;background:#101e32;border:1px solid #34465e;border-radius:20px;box-shadow:0 24px 80px #0009;transform:none;zoom:1}
      #${ROOT_ID} .pzc-top{display:flex;align-items:center;gap:12px;padding:14px 16px;background:linear-gradient(120deg,#102747,#183b60);border-bottom:1px solid #34465e;flex:0 0 auto}
      #${ROOT_ID} .pzc-top-copy{flex:1;min-width:0}#${ROOT_ID} .pzc-top h2{margin:0;font-size:18px;font-weight:900;letter-spacing:.02em}#${ROOT_ID} .pzc-top small{display:block;color:#bfd3e8;font-size:11px;margin-top:2px}
      #${ROOT_ID} button{cursor:pointer;touch-action:manipulation}#${ROOT_ID} .pzc-icon-btn{background:#213a59;color:#fff;border:1px solid #416080;border-radius:10px;padding:8px 11px;font-weight:800}
      #${ROOT_ID} .pzc-body{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;-webkit-overflow-scrolling:touch;padding:14px}
      #${ROOT_ID} .pzc-profile-bar{display:flex;align-items:center;gap:10px;padding:11px;border:1px solid #334a65;background:#172a43;border-radius:14px;margin-bottom:12px}
      #${ROOT_ID} .pzc-profile-meta{flex:1;min-width:0}#${ROOT_ID} .pzc-profile-meta b{display:block;font-size:13px}#${ROOT_ID} .pzc-profile-meta small{display:block;color:#a9bed3;font-size:11px;margin-top:2px}
      #${ROOT_ID} .pzc-compose{padding:12px;border:1px solid #39516d;background:#172a43;border-radius:15px;display:grid;gap:9px;margin-bottom:12px}
      #${ROOT_ID} textarea,#${ROOT_ID} select,#${ROOT_ID} input{width:100%;background:#0c192b;color:#f8fafc;border:1px solid #425a75;border-radius:10px;padding:10px;font:inherit;font-size:16px!important;min-height:44px;zoom:1;transform:none}
      #${ROOT_ID} textarea{min-height:82px;resize:vertical}#${ROOT_ID} .pzc-compose-row{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
      #${ROOT_ID} .pzc-file-label{display:inline-flex;align-items:center;gap:6px;padding:8px 10px;border-radius:10px;background:#203a59;color:#dbeafe;font-size:12px;font-weight:800}
      #${ROOT_ID} .pzc-primary{background:#b7ec3d;color:#17240b;border:0;border-radius:10px;padding:10px 16px;font-size:12px;font-weight:950}
      #${ROOT_ID} .pzc-filter{display:flex;gap:7px;overflow:auto;padding:2px 0 12px;scrollbar-width:none}#${ROOT_ID} .pzc-filter button{white-space:nowrap;border:1px solid #405873;background:#172a43;color:#d1deeb;border-radius:999px;padding:7px 12px;font-size:11px;font-weight:800}#${ROOT_ID} .pzc-filter button.active{background:#d9f99d;color:#26340f;border-color:#d9f99d}
      #${ROOT_ID} .pzc-post{padding:13px;margin-bottom:11px;border:1px solid #344b65;background:#f8fafc;color:#162538;border-radius:15px;box-shadow:0 4px 18px #0002}
      #${ROOT_ID} .pzc-post-head{display:flex;align-items:center;gap:9px}.pzc-post-author{flex:1;min-width:0}.pzc-post-author b{display:block;font-size:15px}.pzc-post-author small{display:block;font-size:12px;color:#64748b;margin-top:2px}
      #${ROOT_ID} .pzc-post p{font-size:16px;line-height:1.6;white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0}
      #${ROOT_ID} .pzc-verified{display:inline-flex;align-items:center;gap:4px;padding:5px 8px;background:#dcfce7;color:#166534;border-radius:999px;font-size:10px;font-weight:900;margin:8px 0 2px}
      #${ROOT_ID} .pzc-media{display:grid;gap:5px;margin:8px 0;border-radius:12px;overflow:hidden}.pzc-media img,.pzc-media video{display:block;width:100%;max-height:430px;object-fit:cover;background:#0b1728}.pzc-media.multi{grid-template-columns:repeat(2,minmax(0,1fr))}.pzc-media.multi img{height:180px}
      #${ROOT_ID} .pzc-post-actions{display:flex;gap:8px;align-items:center;border-top:1px solid #e2e8f0;padding-top:9px;margin-top:9px}#${ROOT_ID} .pzc-post-actions button{border:0;background:transparent;color:#475569;font-size:12px;font-weight:800;padding:5px 7px}#${ROOT_ID} .pzc-post-actions button.liked{color:#0b78c4}
      #${ROOT_ID} .pzc-comments{margin-top:9px;padding-top:8px;border-top:1px solid #e2e8f0}#${ROOT_ID} .pzc-comment{font-size:15px;margin:8px 0;color:#334155;line-height:1.5}#${ROOT_ID} .pzc-comment b{margin-right:5px}
      #${ROOT_ID} .pzc-comment-form{display:flex;gap:6px;margin-top:8px}#${ROOT_ID} .pzc-comment-form input{min-width:0;flex:1;border:1px solid #cbd5e1;border-radius:999px;padding:10px 13px;font-size:16px!important;color:#0f172a;background:#fff}
      #${ROOT_ID} .pzc-empty{padding:28px 16px;text-align:center;color:#b7c7d9;border:1px dashed #49617c;border-radius:14px;font-size:13px}
      #${ROOT_ID} .pzc-more{width:100%;margin:8px 0 18px;background:#233c5b;border:1px solid #49617c;color:#dbeafe;border-radius:10px;padding:11px;font-size:12px;font-weight:800}
      #${ROOT_ID} .pzc-new-banner{position:sticky;top:0;z-index:3;width:100%;margin-bottom:9px;background:#0e7490;color:#fff;border:0;border-radius:999px;padding:8px;font-size:11px;font-weight:900}
      #${ROOT_ID} .pzc-avatar-fallback{flex:0 0 auto;display:inline-flex;align-items:center;justify-content:center;border-radius:50%;background:#dbeafe;color:#1e3a5f;font-weight:900;font-size:12px}
      #${ROOT_ID} .pzc-error{padding:12px;border-radius:10px;background:#4c1d22;color:#fecaca;font-size:12px}
      #${ROOT_ID} .pzc-reactions{position:relative;display:flex;align-items:center;gap:7px;padding-top:9px;border-top:1px solid #e2e8f0;margin-top:9px}
      #${ROOT_ID} .pzc-reaction-trigger{border:1px solid #dbe3ed;background:#f1f5f9;color:#334155;border-radius:999px;padding:7px 12px;font-size:14px;font-weight:850}
      #${ROOT_ID} .pzc-reaction-trigger.active{background:#dbeafe;border-color:#60a5fa;color:#1d4ed8}
      #${ROOT_ID} .pzc-reaction-picker{display:flex;gap:5px;position:absolute;left:0;bottom:calc(100% + 7px);z-index:5;padding:7px;background:#fff;border:1px solid #cbd5e1;border-radius:999px;box-shadow:0 8px 24px #0f172a30}
      #${ROOT_ID} .pzc-reaction-picker[hidden]{display:none}
      #${ROOT_ID} .pzc-reaction-picker button{border:0;background:#f1f5f9;border-radius:50%;width:42px;height:42px;font-size:23px;line-height:1}
      #${ROOT_ID} .pzc-reaction-picker button.active{background:#dbeafe;outline:2px solid #60a5fa}
      #${ROOT_ID} .pzc-comment-tools{margin-top:7px}
      #${ROOT_ID} .pzc-sticker-toggle{border:1px solid #cbd5e1;background:#f1f5f9;color:#334155;border-radius:999px;padding:7px 10px;font-size:12px;font-weight:800}
      #${ROOT_ID} .pzc-sticker-picker{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:6px;max-height:180px;overflow:auto;padding:8px;margin:7px 0;background:#e2e8f0;border-radius:12px}
      #${ROOT_ID} .pzc-sticker-picker[hidden]{display:none}
      #${ROOT_ID} .pzc-sticker-picker button{border:1px solid #cbd5e1;background:#fff;border-radius:8px;padding:4px;min-width:0}
      #${ROOT_ID} .pzc-sticker-picker img{width:100%;height:54px;object-fit:contain}
      #${ROOT_ID} .pzc-comment-sticker{display:block;width:112px;max-height:112px;object-fit:contain;margin:3px 0}
      @media(max-width:560px){#${ROOT_ID}{padding:0}#${ROOT_ID} .pzc-shell{width:100%;height:100%;max-height:100%;border:0;border-radius:0}#${ROOT_ID} .pzc-top{padding:calc(10px + env(safe-area-inset-top,0px)) 12px 10px}#${ROOT_ID} .pzc-body{padding:10px 10px calc(12px + env(safe-area-inset-bottom,0px))}#${ROOT_ID} .pzc-media.multi img{height:145px}#${ROOT_ID} .pzc-sticker-picker{grid-template-columns:repeat(5,minmax(0,1fr))}}
    `;
    style.textContent += `\n      html.pzc-modal-open,body.pzc-modal-open{overscroll-behavior:none}\n      body.pzc-modal-open{overflow:hidden}\n    `;
    style.textContent += `
      /* Vân Trì community search and production navy theme */
      #${ROOT_ID} .pzc-search-row{display:flex;align-items:center;gap:8px;margin:0 0 5px;padding:0 10px;border:1px solid #345b80;border-radius:13px;background:#0b203a}
      #${ROOT_ID} .pzc-search-row>span{color:#83c8ff;font-size:23px;line-height:1}
      #${ROOT_ID} .pzc-search-row input{flex:1;min-width:0;height:44px;min-height:44px;padding:7px 2px;border:0!important;outline:0;background:transparent!important;color:#f0f7ff!important;font-size:14px!important}
      #${ROOT_ID} .pzc-search-row input::placeholder{color:#8daecc}
      #${ROOT_ID} .pzc-search-row button{flex:0 0 32px;width:32px;height:32px;min-height:32px;padding:0;border:1px solid #355d82;border-radius:9px;background:#183858;color:#e8f4ff;font-size:20px}
      #${ROOT_ID} .pzc-search-row button[hidden]{display:none}
      #${ROOT_ID} .pzc-search-status{min-height:16px;margin:2px 3px 8px;color:#89aaca;font-size:10px}
      #${ROOT_ID} .pzc-post{border-color:#294d73!important;background:#0b203b!important;color:#e9f2fd!important;box-shadow:0 5px 18px #0003}
      #${ROOT_ID} .pzc-post-author b{color:#f2f7ff!important}
      #${ROOT_ID} .pzc-post-author small{color:#95b2d0!important}
      #${ROOT_ID} .pzc-post p{color:#e4effb!important}
      #${ROOT_ID} .pzc-post-actions,#${ROOT_ID} .pzc-reactions,#${ROOT_ID} .pzc-comments{border-color:#294967!important}
      #${ROOT_ID} .pzc-post-actions button{color:#c4d9ef!important}
      #${ROOT_ID} .pzc-post-actions button.liked{color:#64bdff!important}
      #${ROOT_ID} .pzc-comment{color:#d6e5f5!important}
      #${ROOT_ID} .pzc-comment-form input{border-color:#385d7f!important;background:#071a30!important;color:#f3f8ff!important}
      #${ROOT_ID} .pzc-reaction-trigger,#${ROOT_ID} .pzc-sticker-toggle{border-color:#385c7e!important;background:#173654!important;color:#e5f1ff!important}
      #${ROOT_ID} .pzc-reaction-picker{border-color:#355879;background:#102943}
      #${ROOT_ID} .pzc-reaction-picker button{background:#1b3b5b}
      #${ROOT_ID} .pzc-sticker-picker{background:#102943}
      #${ROOT_ID} .pzc-sticker-picker button{border-color:#345b7e;background:#1a3a59}
      #${ROOT_ID} .pzc-verified{background:#0c493b;color:#83f0c7}
      #${ROOT_ID} .pzc-profile-bar,#${ROOT_ID} .pzc-compose{border-color:#294e75;background:#102943}
      #${ROOT_ID} .pzc-primary{background:linear-gradient(110deg,#c9580b,#f08a17)!important;color:#fff!important}
      #${ROOT_ID} .pzc-filter button.active{background:#1769a8;color:#fff;border-color:#55adf0}
      #${ROOT_ID} .pzc-empty{border-color:#355a7d;color:#b5cae0}
      @media(max-width:560px){#${ROOT_ID} .pzc-search-row{gap:6px}#${ROOT_ID} .pzc-search-row input{font-size:16px!important}#${ROOT_ID} .pzc-compose-row{align-items:stretch}#${ROOT_ID} .pzc-primary{min-height:42px}}
      /* App-like Vân Trì community feed, aligned with the supplied mobile concept. */
      #${ROOT_ID}{padding:0;background:rgba(2,10,25,.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}
      #${ROOT_ID} .pzc-shell{width:min(100%,560px);height:min(96svh,980px);max-height:100%;border:1px solid #315d8a;border-radius:25px;background:#061a38;box-shadow:0 28px 90px #000b;position:relative}
      #${ROOT_ID} .pzc-top{min-height:84px;gap:10px;padding:12px 15px 11px;background:linear-gradient(115deg,#071b3c 0%,#0b2a58 100%);border-bottom:1px solid #1d4775}
      #${ROOT_ID} .pzc-back{width:30px;height:42px;flex:0 0 30px;border:0;background:transparent;color:#eaf4ff;font-size:32px;line-height:1;padding:0}
      #${ROOT_ID} .pzc-brand-mark{width:66px;height:60px;flex:0 0 66px;display:grid;place-items:center;overflow:hidden}
      #${ROOT_ID} .pzc-brand-mark img{width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 2px 5px #00112e)}
      #${ROOT_ID} .pzc-top-copy{flex:1;min-width:0}
      #${ROOT_ID} .pzc-top h2{font-size:clamp(16px,4vw,20px);letter-spacing:-.025em;color:#f5f9ff;line-height:1.2;white-space:nowrap}
      #${ROOT_ID} .pzc-top small{font-size:11px;color:#c1d8f4;margin-top:4px;white-space:nowrap}
      #${ROOT_ID} .pzc-top-actions{display:flex;align-items:center;gap:9px;flex:0 0 auto}
      #${ROOT_ID} .pzc-top-action{position:relative;width:39px;height:42px;display:grid;place-items:center;border:0;border-radius:50%;background:transparent;color:#f0f7ff;font-size:24px;padding:0}
      #${ROOT_ID} .pzc-top-action svg{width:24px;height:24px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
      #${ROOT_ID} .pzc-top-avatar{width:42px;height:42px;padding:2px;border:2px solid #8fcaff;border-radius:50%;background:#173e70;overflow:hidden}
      #${ROOT_ID} .pzc-top-avatar img,#${ROOT_ID} .pzc-top-avatar .pzc-avatar-fallback{width:100%!important;height:100%!important;object-fit:cover;border-radius:50%}
      #${ROOT_ID} .pzc-body{padding:0 12px 12px;background:linear-gradient(180deg,#061a38 0%,#04152f 100%);scrollbar-width:thin;scrollbar-color:#315985 transparent}
      #${ROOT_ID} #pzcContent{max-width:100%;margin:0 auto;padding-bottom:6px}
      #${ROOT_ID} .pzc-filter{display:flex;gap:8px;overflow-x:auto;overflow-y:hidden;padding:13px 0 12px;margin:0 -1px;scrollbar-width:none;scroll-snap-type:x proximity}
      #${ROOT_ID} .pzc-filter::-webkit-scrollbar{display:none}
      #${ROOT_ID} .pzc-filter button{flex:0 0 auto;min-height:43px;padding:0 17px;border:1px solid #1e4775;border-radius:999px;background:#102b53;color:#edf5ff;font-size:13px;font-weight:850;scroll-snap-align:start}
      #${ROOT_ID} .pzc-filter button.active{background:linear-gradient(135deg,#0785f7,#0864df);border-color:#168cf7;color:#fff;box-shadow:0 5px 16px #006be955}
      #${ROOT_ID} .pzc-compose{display:block;padding:0;margin:0 0 13px;border:0;border-radius:0;background:transparent}
      #${ROOT_ID} .pzc-compose-collapsed{display:flex;align-items:center;gap:10px;min-height:66px}
      #${ROOT_ID} .pzc-compose-avatar{width:48px;height:48px;flex:0 0 48px;border-radius:50%;overflow:hidden;border:2px solid #4e9de5;background:#12355f}
      #${ROOT_ID} .pzc-compose-avatar img,#${ROOT_ID} .pzc-compose-avatar .pzc-avatar-fallback{width:100%!important;height:100%!important;object-fit:cover;border-radius:50%}
      #${ROOT_ID} .pzc-compose-open{min-width:0;flex:1;height:58px;text-align:left;padding:0 18px;border:1px solid #315d8e;border-radius:999px;background:#102f5c;color:#d8e8fa;font-size:15px;font-weight:600}
      #${ROOT_ID} .pzc-camera-button{width:58px;height:58px;flex:0 0 58px;border:1px solid #2e5c91;border-radius:50%;background:#102f5b;color:#f1f7ff;font-size:25px;display:grid;place-items:center;padding:0}
      #${ROOT_ID} .pzc-camera-button svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      #${ROOT_ID} .pzc-compose-expanded{display:grid;gap:10px;padding:12px;border:1px solid #2a507e;border-radius:17px;background:#0d2850;margin-top:8px}
      #${ROOT_ID} .pzc-compose-expanded[hidden],#${ROOT_ID} .pzc-search-row[hidden]{display:none!important}
      #${ROOT_ID} .pzc-compose-expanded textarea{min-height:88px;background:#081e3d;border-color:#335b87;color:#f5f9ff;border-radius:13px;padding:12px}
      #${ROOT_ID} .pzc-compose-expanded textarea::placeholder{color:#9cb9d9}
      #${ROOT_ID} .pzc-compose-row{gap:8px;align-items:center}
      #${ROOT_ID} .pzc-compose-row select{flex:1 1 125px;min-width:0;height:42px;min-height:42px;padding:8px 10px;background:#081e3d;border-color:#335b87;border-radius:11px;color:#eaf4ff;font-size:13px!important}
      #${ROOT_ID} .pzc-file-label{min-height:42px;padding:8px 11px;background:#163c6b;border:1px solid #37679b;border-radius:11px;color:#d9ecff;font-size:12px}
      #${ROOT_ID} .pzc-compose-row [data-pzc-file-note]{flex:1 1 100%;font-size:10px!important;color:#95b5d8!important}
      #${ROOT_ID} .pzc-compose-close{border:1px solid #345981;border-radius:11px;background:#17385f;color:#e3f1ff;padding:9px 12px;font-weight:800}
      #${ROOT_ID} .pzc-primary{min-height:42px;padding:9px 18px;border-radius:11px;background:linear-gradient(110deg,#f28a09,#ffad1f)!important;color:#fff!important;font-size:12px;font-weight:950}
      #${ROOT_ID} .pzc-search-row{margin:0 0 9px;border-radius:13px;background:#0b2549;border-color:#244c79}
      #${ROOT_ID} .pzc-search-row input{font-size:14px!important}
      #${ROOT_ID} .pzc-search-status{margin:0 4px 6px;color:#91b2d7;font-size:10px;min-height:0}
      #${ROOT_ID} .pzc-post{padding:13px 13px 10px;margin:0 0 11px;border:1px solid #1f4774!important;border-radius:18px;background:linear-gradient(145deg,#0b2850,#071d3b)!important;color:#e9f3ff!important;box-shadow:0 7px 18px #00112d65!important}
      #${ROOT_ID} .pzc-post-head{gap:10px;position:relative;align-items:center}
      #${ROOT_ID} .pzc-post-head>.pzc-avatar-fallback,#${ROOT_ID} .pzc-post-head>img{width:54px!important;height:54px!important;border:2px solid #4d94d8;box-shadow:0 2px 10px #0005}
      #${ROOT_ID} .pzc-post-author b{font-size:15px;color:#f5f9ff!important;font-weight:850;line-height:1.25}
      #${ROOT_ID} .pzc-post-author small{font-size:11px;color:#a7c1df!important;margin-top:4px}
      #${ROOT_ID} .pzc-post p{font-size:15px;line-height:1.55;color:#ecf4ff!important;margin:10px 0 11px;white-space:pre-wrap;overflow-wrap:anywhere}
      #${ROOT_ID} .pzc-post .pzc-verified-inline{display:inline-grid;place-items:center;width:18px;height:18px;margin-left:4px;border-radius:50%;background:#087df0;color:#fff;font-size:11px;vertical-align:middle}
      #${ROOT_ID} .pzc-post-menu{position:relative;margin-left:auto;align-self:flex-start}
      #${ROOT_ID} .pzc-post-menu>button{width:30px;height:34px;padding:0;border:0;background:transparent;color:#d6e7fa;font-size:22px;line-height:1}
      #${ROOT_ID} .pzc-post-menu-panel{position:absolute;right:0;top:32px;z-index:8;display:grid;min-width:112px;padding:5px;border:1px solid #345b84;border-radius:12px;background:#0b2343;box-shadow:0 12px 30px #0008}
      #${ROOT_ID} .pzc-post-menu-panel[hidden]{display:none}
      #${ROOT_ID} .pzc-post-menu-panel button{padding:9px 10px;border:0;border-radius:8px;background:transparent;color:#e7f1ff;text-align:left;font-size:12px}
      #${ROOT_ID} .pzc-post-menu-panel button:hover{background:#183c67}
      #${ROOT_ID} .pzc-media{margin:10px 0 5px;border-radius:14px;border:1px solid #254f7a;background:#06172e;overflow:hidden}
      #${ROOT_ID} .pzc-media img,#${ROOT_ID} .pzc-media video{width:100%;max-height:420px;object-fit:cover;background:#06172e}
      #${ROOT_ID} .pzc-media.multi{grid-template-columns:repeat(2,minmax(0,1fr))}
      #${ROOT_ID} .pzc-media.multi img{height:170px}
      #${ROOT_ID} .pzc-post-actions{position:relative;display:flex;align-items:center;justify-content:space-between;gap:7px;padding:9px 0 1px;margin-top:8px;border-top:1px solid #21456e!important}
      #${ROOT_ID} .pzc-post-actions button{display:inline-flex;align-items:center;justify-content:center;gap:7px;min-height:36px;padding:5px 8px;border:0;border-radius:9px;background:transparent;color:#d2e5fb!important;font-size:13px;font-weight:700}
      #${ROOT_ID} .pzc-post-actions button .pzc-action-emoji{font-size:20px;letter-spacing:0;padding-right:5px}
      #${ROOT_ID} .pzc-post-actions .pzc-action-icon{width:21px;height:21px;flex:0 0 21px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round}
      #${ROOT_ID} .pzc-post-actions button.liked{color:#63b9ff!important}
      #${ROOT_ID} .pzc-post-actions .pzc-reaction-picker{position:absolute;left:0;bottom:calc(100% + 6px);z-index:9;padding:7px;border:1px solid #345b84;background:#0e2b50;border-radius:999px;box-shadow:0 8px 24px #0008}
      #${ROOT_ID} .pzc-post-actions .pzc-reaction-picker button{width:40px;height:40px;min-height:40px;padding:0;border:0;border-radius:50%;background:#193e68;font-size:22px}
      #${ROOT_ID} .pzc-comments{margin-top:8px;padding-top:8px;border-top:1px solid #21456e!important}
      #${ROOT_ID} .pzc-comment{color:#d8e8fa!important}
      #${ROOT_ID} .pzc-comment-form{gap:7px}
      #${ROOT_ID} .pzc-comment-form input{min-width:0;flex:1;border:1px solid #355d86!important;border-radius:999px;background:#071a35!important;color:#f1f7ff!important}
      #${ROOT_ID} .pzc-comment-form button{border-radius:999px;background:#0876d9!important}
      #${ROOT_ID} .pzc-comment-tools{margin-top:8px}
      #${ROOT_ID} .pzc-sticker-toggle{background:#173b63!important;color:#e4f2ff!important;border-color:#345c84!important}
      #${ROOT_ID} .pzc-bottom-nav{display:grid;grid-template-columns:1fr 1fr 1.15fr 1fr 1fr;align-items:center;gap:2px;flex:0 0 auto;min-height:74px;padding:7px 10px calc(7px + env(safe-area-inset-bottom,0px));border-top:1px solid #1b426d;background:linear-gradient(180deg,#0a2850,#061b3b);box-shadow:0 -8px 22px #00112f55}
      #${ROOT_ID} .pzc-bottom-nav button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-width:0;min-height:52px;padding:3px 1px;border:0;border-radius:11px;background:transparent;color:#d1e3f8;font-size:10px;font-weight:700;white-space:nowrap}
      #${ROOT_ID} .pzc-bottom-nav button .pzc-nav-icon{font-size:22px;line-height:1.1;display:grid;place-items:center}
      #${ROOT_ID} .pzc-bottom-nav .pzc-nav-icon svg{width:23px;height:23px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
      #${ROOT_ID} .pzc-bottom-nav button.active{color:#ffbf24}
      #${ROOT_ID} .pzc-bottom-nav button.pzc-nav-plus{width:60px;height:60px;min-height:60px;justify-self:center;border-radius:50%;background:linear-gradient(145deg,#ffb62c,#ee7b08);color:#fff;box-shadow:0 5px 15px #f08b1570;font-size:29px;font-weight:500}
      #${ROOT_ID} .pzc-bottom-nav button.pzc-nav-plus .pzc-nav-icon{font-size:32px}
      #${ROOT_ID} .pzc-empty{color:#bad0e8;border-color:#345b84;background:#0a2343}
      #${ROOT_ID} .pzc-more{background:#12345c;border-color:#345b84;color:#e4f2ff}
      #${ROOT_ID} .pzc-error{background:#47212c;color:#ffd6dd}
      @media(max-width:560px){
        #${ROOT_ID} .pzc-shell{width:100%;height:100%;max-height:100%;border:0;border-radius:0}
        #${ROOT_ID} .pzc-top{min-height:82px;padding:calc(9px + env(safe-area-inset-top,0px)) 10px 9px;gap:6px}
        #${ROOT_ID} .pzc-back{width:27px;flex-basis:27px}
        #${ROOT_ID} .pzc-brand-mark{width:62px;height:58px;flex-basis:62px}
        #${ROOT_ID} .pzc-top-actions{gap:4px}
        #${ROOT_ID} .pzc-top-action{width:34px;height:40px}
        #${ROOT_ID} .pzc-top-avatar{width:39px;height:39px}
        #${ROOT_ID} .pzc-body{padding:0 10px 10px}
        #${ROOT_ID} .pzc-filter{padding-top:12px;padding-bottom:11px}
        #${ROOT_ID} .pzc-filter button{min-height:42px;padding:0 15px}
        #${ROOT_ID} .pzc-post{padding:12px 11px 9px;border-radius:17px}
        #${ROOT_ID} .pzc-post-head>.pzc-avatar-fallback,#${ROOT_ID} .pzc-post-head>img{width:52px!important;height:52px!important}
        #${ROOT_ID} .pzc-media img,#${ROOT_ID} .pzc-media video{max-height:360px}
        #${ROOT_ID} .pzc-media.multi img{height:145px}
        #${ROOT_ID} .pzc-post-actions button{font-size:12px;padding-inline:5px}
        #${ROOT_ID} .pzc-bottom-nav{min-height:70px;padding-bottom:calc(6px + env(safe-area-inset-bottom,0px))}
      }
      @media(min-width:561px){#${ROOT_ID} .pzc-bottom-nav{border-radius:0 0 24px 24px}}
      /* Compact header: reserve a fixed slot for search, notifications and avatar. */
      #${ROOT_ID} .pzc-top{min-width:0;gap:6px}
      #${ROOT_ID} .pzc-top-copy{flex:1 1 0;min-width:0;overflow:hidden}
      #${ROOT_ID} .pzc-top h2{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #${ROOT_ID} .pzc-top small{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #${ROOT_ID} .pzc-top-actions{gap:3px;flex:0 0 auto}
      #${ROOT_ID} .pzc-top-action{width:32px;min-width:32px;height:38px;flex:0 0 32px}
      #${ROOT_ID} .pzc-top-action svg{width:21px;height:21px}
      #${ROOT_ID} .pzc-top-avatar{width:36px;height:36px;min-width:36px;flex:0 0 36px}
      @media(max-width:390px){
        #${ROOT_ID} .pzc-top{gap:4px;padding-left:7px;padding-right:7px}
        #${ROOT_ID} .pzc-back{width:23px;flex-basis:23px;font-size:28px}
        #${ROOT_ID} .pzc-brand-mark{width:43px;height:48px;flex-basis:43px}
        #${ROOT_ID} .pzc-top h2{font-size:clamp(14px,3.9vw,16px)}
        #${ROOT_ID} .pzc-top small{font-size:9px}
        #${ROOT_ID} .pzc-top-action{width:29px;min-width:29px;flex-basis:29px;height:36px}
        #${ROOT_ID} .pzc-top-avatar{width:33px;height:33px;min-width:33px;flex-basis:33px}
      }
      @media(max-width:340px){#${ROOT_ID} .pzc-top small{display:none}}
      #${ROOT_ID} .pzc-player-search-results{display:grid;gap:7px;margin:0 0 12px}
      #${ROOT_ID} .pzc-player-search-results[hidden]{display:none!important}
      #${ROOT_ID} .pzc-player-result{display:flex;align-items:center;gap:10px;width:100%;min-height:60px;padding:8px 11px;border:1px solid #315d8b;border-radius:13px;background:#0d2a50;color:#eef6ff;text-align:left}
      #${ROOT_ID} .pzc-player-result-avatar{display:grid;place-items:center;flex:0 0 42px;width:42px;height:42px;overflow:hidden;border:2px solid #6cb6f1;border-radius:50%;background:#173e6b;color:#fff;font-size:13px;font-weight:900}
      #${ROOT_ID} .pzc-player-result-avatar img{display:block;width:100%;height:100%;object-fit:cover;border-radius:50%}
      #${ROOT_ID} .pzc-player-result-copy{display:grid;gap:3px;min-width:0;flex:1}
      #${ROOT_ID} .pzc-player-result-copy b{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px}
      #${ROOT_ID} .pzc-player-result-copy small{color:#a9c7e7;font-size:12px}
      #${ROOT_ID} .pzc-player-search-hint{padding:12px 10px;color:#a9c5e3;font-size:13px;line-height:1.45}
      /* Compact community identity: keep the title readable without crowding search/bell/avatar. */
      #${ROOT_ID} .pzc-top{min-height:76px;gap:6px;padding:8px 11px 8px}
      #${ROOT_ID} .pzc-brand-mark{width:54px;height:52px;flex:0 0 54px}
      #${ROOT_ID} .pzc-top-copy{flex:1 1 0;min-width:0;overflow:hidden}
      #${ROOT_ID} .pzc-top h2{font-size:clamp(14px,3.8vw,17px);line-height:1.16;letter-spacing:-.02em;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #${ROOT_ID} .pzc-top small{font-size:10px;line-height:1.2;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      #${ROOT_ID} .pzc-top-actions{gap:3px;flex:0 0 auto}
      #${ROOT_ID} .pzc-top-action{width:32px;min-width:32px;height:36px;flex:0 0 32px}
      #${ROOT_ID} .pzc-top-action svg{width:20px;height:20px}
      #${ROOT_ID} .pzc-top-avatar{width:35px;height:35px;min-width:35px;flex:0 0 35px}
      @media(max-width:560px){
        #${ROOT_ID} .pzc-top{min-height:70px;gap:5px;padding:calc(6px + env(safe-area-inset-top,0px)) 8px 6px}
        #${ROOT_ID} .pzc-back{width:25px;flex:0 0 25px;font-size:27px}
        #${ROOT_ID} .pzc-brand-mark{width:47px;height:46px;flex:0 0 47px}
        #${ROOT_ID} .pzc-top h2{font-size:clamp(14px,3.7vw,16px)}
        #${ROOT_ID} .pzc-top small{font-size:9px}
        #${ROOT_ID} .pzc-top-action{width:30px;min-width:30px;flex-basis:30px;height:34px}
        #${ROOT_ID} .pzc-top-avatar{width:33px;height:33px;min-width:33px;flex-basis:33px}
      }
      @media(max-width:350px){#${ROOT_ID} .pzc-top small{display:none}}
    `;
    style.textContent += `
      /* High-contrast comment and share actions on the navy feed. */
      #${ROOT_ID} .pzc-post-actions>button[data-pzc-comments],
      #${ROOT_ID} .pzc-post-actions>button[data-pzc-share]{
        min-height:39px!important;padding:7px 12px!important;border:1px solid #5b9ed8!important;
        border-radius:10px!important;background:linear-gradient(135deg,#1766a7,#0d4d83)!important;
        color:#fff!important;font-size:13px!important;font-weight:900!important;line-height:1.15!important;
        text-shadow:0 1px 1px #001b36!important;box-shadow:0 3px 10px #00152c66!important;
      }
      #${ROOT_ID} .pzc-post-actions>button[data-pzc-share]{
        border-color:#ffc46c!important;background:linear-gradient(135deg,#ffbd54,#f18a1b)!important;
        color:#192b43!important;text-shadow:none!important;
      }
      #${ROOT_ID} .pzc-post-actions>button[data-pzc-comments]:active,
      #${ROOT_ID} .pzc-post-actions>button[data-pzc-share]:active{transform:translateY(1px);filter:brightness(.96)}
      #${ROOT_ID} .pzc-post-actions>button:focus-visible{outline:3px solid #7dd3fc!important;outline-offset:2px}
    `;
    document.head.appendChild(style);
  }
  function ensureRoot() {
    let root = document.getElementById(ROOT_ID);
    if (root) return root;
    root = document.createElement('div'); root.id = ROOT_ID; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','Cộng đồng Vân Trì');
    root.innerHTML = `<section class="pzc-shell"><header class="pzc-top"><button class="pzc-back" type="button" data-pzc-close aria-label="Quay lại">‹</button><div class="pzc-brand-mark"><img src="/assets/icons/peakzone-v3-transparent-192.png?v=20261227-community-feed-01" alt="Vân Trì Pickleball Club"></div><div class="pzc-top-copy"><h2>Cộng đồng Vân Trì</h2><small>Kết nối · Chia sẻ · Cùng phát triển</small></div><div class="pzc-top-actions"><button class="pzc-top-action" type="button" data-pzc-search-toggle aria-label="Tìm người chơi"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"></circle><path d="m16 16 5 5"></path></svg></button><button class="pzc-top-action" type="button" data-pzc-notifications aria-label="Thông báo"><svg class="pzc-bell-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"></path><path d="M10 21h4"></path></svg></button><button class="pzc-top-avatar" type="button" data-pzc-avatar aria-label="Đổi ảnh đại diện"></button><input id="pzcAvatarFile" type="file" accept="image/jpeg,image/png,image/webp" hidden></div></header><div class="pzc-body"><div id="pzcContent"></div></div><nav class="pzc-bottom-nav" aria-label="Điều hướng cộng đồng"><button type="button" class="active" data-pzc-nav="home"><span class="pzc-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"></path></svg></span><span>Trang chủ</span></button><button type="button" data-pzc-nav="chat"><span class="pzc-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.5A2.5 2.5 0 0 1 4 13z"></path><path d="M8 8h8M8 11h5"></path></svg></span><span>Phòng chat</span></button><button type="button" class="pzc-nav-plus" data-pzc-nav="compose" aria-label="Tạo bài viết"><span class="pzc-nav-icon">＋</span></button><button type="button" data-pzc-nav="video" aria-label="Video"><span class="pzc-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="3"></rect><path d="m10 9 5 3-5 3z"></path><path d="m7 3 2 2M13 3l2 2M19 3l2 2"></path></svg></span><span>Video</span></button><button type="button" data-pzc-nav="profile"><span class="pzc-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="3.5"></circle><path d="M4.5 21v-1.8A5.2 5.2 0 0 1 9.7 14h4.6a5.2 5.2 0 0 1 5.2 5.2V21z"></path></svg></span><span>Cá nhân</span></button></nav></section>`;
    root.addEventListener('click', onRootClick);
    root.addEventListener('input', onRootInput);
    root.addEventListener('submit', onRootSubmit);
    document.body.appendChild(root);
    return root;
  }
  function injectEntryButtons() {
    const listPane = document.getElementById('pzlPane-list');
    if (listPane && !listPane.querySelector('[data-pzc-open="lounge"]')) {
      const b = document.createElement('button'); b.type='button'; b.dataset.pzcOpen='lounge'; b.className='pzc-entry-lounge'; b.textContent='🏆 Khoảnh khắc Vân Trì · Đăng ảnh, video và check-in';
      b.style.cssText='display:flex;width:100%;align-items:center;justify-content:center;gap:8px;margin:10px 0 12px;padding:11px 14px;border:1px solid #4b6d8f;border-radius:12px;background:linear-gradient(105deg,#153554,#1d476b);color:#eaf6ff;font-size:12px;font-weight:900;box-shadow:0 3px 12px #07111f22';
      listPane.prepend(b);
    }
    const title = document.getElementById('pzlChatHeaderTitle');
    const chatHeader = title?.closest('.pzl-chat-header');
    if (chatHeader && title?.textContent?.trim() === 'Trà đá Vân Trì' && !chatHeader.querySelector('[data-pzc-open="tea"]')) {
      const b = document.createElement('button'); b.type='button'; b.dataset.pzcOpen='tea'; b.className='pzc-entry-tea'; b.title='Mở Khoảnh khắc Vân Trì'; b.setAttribute('aria-label','Mở Khoảnh khắc Vân Trì'); b.textContent='🏆';
      b.style.cssText='flex:0 0 auto;width:36px;height:36px;margin:0 4px;border:1px solid #cbd5e1;border-radius:10px;background:#f1f5f9;color:#1e3a5f;font-size:17px';
      const actions = chatHeader.querySelector('#pzlChatHeaderActions');
      if (actions) chatHeader.insertBefore(b, actions); else chatHeader.appendChild(b);
    }
    const stale = document.querySelector('#pzlPane-chat .pzl-chat-header [data-pzc-open="tea"]');
    if (stale && title?.textContent?.trim() !== 'Trà đá Vân Trì') stale.remove();
  }
  let postMatches = [];
  const searchingPosts = () => state.searchOpen && state.searchQuery.trim().length >= 2;
  function currentFeedRows() {
    if (searchingPosts()) return postMatches;
    return state.posts.filter(p => state.filter === 'all' || p.category === state.filter);
  }
  function playerDirectory() {
    const rows = new Map();
    const add = (member, profile = null) => {
      const memberId = String(member?.member_id || member?.lobbyMemberId || member?.id || profile?.member_id || '').trim();
      if (!memberId) return;
      const mapped = profile || state.profiles.get(memberId) || [...state.profiles.values()].find(x => String(x.member_id || '') === memberId) || null;
      const name = String(mapped?.display_name || member?.display_name || member?.name || member?.full_name || '').trim();
      if (!name) return;
      const prior = rows.get(memberId) || {};
      rows.set(memberId, {
        member_id:memberId,
        profile_id:mapped?.profile_id || mapped?.id || member?.profile_id || '',
        display_name:name,
        avatar_url:mapped?.avatar_url || member?.avatar_url || member?.avatarUrl || member?.photo_url || prior.avatar_url || '',
        phone:mapped?.phone || mapped?.mobile || member?.phone || member?.mobile || prior.phone || '',
        online:(member?.online == null && member?.lobbyOnline == null) ? null : member?.online !== false && member?.lobbyOnline !== false
      });
    };
    try {
      const members = window.PZGetCurrentLobbyMembers?.() || [];
      members.forEach(member => add(member));
      const current = window.PZGetCurrentLobbyMember?.();
      if (current) add(current);
    } catch (_) {}
    for (const profile of state.profiles.values()) add(profile, profile);
    return [...rows.values()].sort((a,b) => a.display_name.localeCompare(b.display_name, 'vi'));
  }
  function directoryMemberForProfile(profileId, memberId = '') {
    const pid = String(profileId || ''), mid = String(memberId || '');
    return playerDirectory().find(player => (pid && String(player.profile_id || '') === pid) || (mid && String(player.member_id || '') === mid)) || null;
  }
  function verifiedCommunityName(name, profileId = '', memberId = '') {
    const person = { name: String(name || 'Thành viên'), profile_id:profileId, member_id:memberId };
    return window.PZVerifiedPhoneHtml ? window.PZVerifiedPhoneHtml(person) : esc(person.name);
  }
  function renderPlayerSearchResults() {
    const query = state.searchQuery.trim().toLocaleLowerCase('vi');
    if (query.length < 2) return '<div class="pzc-player-search-hint">Nhập ít nhất 2 ký tự để tìm theo tên người chơi trong sảnh.</div>';
    const matches = playerDirectory().filter(player => player.display_name.toLocaleLowerCase('vi').includes(query)).slice(0,30);
    state.searchResults = matches;
    if (!matches.length) return '<div class="pzc-player-search-hint">Không tìm thấy người chơi phù hợp trong sảnh hiện tại.</div>';
    return matches.map(player => {
      const initials = esc(player.display_name.trim().split(/\s+/).slice(-2).map(part => part[0] || '').join('').toUpperCase() || 'VT');
      const face = player.avatar_url ? `<img src="${esc(player.avatar_url)}" alt="" loading="lazy" decoding="async">` : initials;
      return `<button type="button" class="pzc-player-result" data-pzc-player="${esc(player.member_id)}"><span class="pzc-player-result-avatar">${face}</span><span class="pzc-player-result-copy"><b>${verifiedCommunityName(player.display_name, player.profile_id, player.member_id)}</b><small>${player.online === true ? 'Đang online' : player.online === false ? 'Ngoại tuyến' : 'Thành viên sảnh'}</small></span><span aria-hidden="true">›</span></button>`;
    }).join('');
  }
  function render() {
    const box = document.getElementById('pzcContent'); if (!box) return;
    const filters = [['all','Tất cả'],['achievement','Tin tức'],['moment','Chia sẻ'],['gathering','Hỏi đáp'],['checkin','Khác']];
    const filtered = currentFeedRows();
    const queryReady = state.searchQuery.trim().length >= 2;
    const status = queryReady ? `${playerDirectory().filter(player => player.display_name.toLocaleLowerCase('vi').includes(state.searchQuery.trim().toLocaleLowerCase('vi'))).length} người chơi phù hợp` : (state.searchQuery.trim() ? 'Nhập ít nhất 2 ký tự.' : 'Tìm kiếm theo tên người chơi trong sảnh');
    const empty = searchingPosts() ? searchMessage() : 'Chưa có bài viết. Hãy là người đầu tiên chia sẻ khoảnh khắc tại Vân Trì! 🎾';
    const avatarHtml = avatar(state.profile?.avatar_url,state.profile?.display_name,'44px');
    const topAvatar = document.querySelector('#'+ROOT_ID+' .pzc-top-avatar');
    if (topAvatar) topAvatar.innerHTML = avatarHtml;
    box.innerHTML = `
      <div class="pzc-filter" role="tablist" aria-label="Chủ đề cộng đồng">${filters.map(([id,label])=>`<button type="button" role="tab" aria-selected="${state.filter===id?'true':'false'}" data-pzc-filter="${id}" class="${state.filter===id?'active':''}">${label}</button>`).join('')}</div>
      <form class="pzc-compose" data-pzc-compose>
        <div class="pzc-compose-collapsed"><span class="pzc-compose-avatar">${avatar(state.profile?.avatar_url,state.profile?.display_name,'44px')}</span><button class="pzc-compose-open" type="button" data-pzc-compose-open>Chia sẻ điều gì đó...</button><label class="pzc-camera-button" data-pzc-camera aria-label="Chọn ảnh hoặc video"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5h3l1.4-2h7.2l1.4 2h3A2 2 0 0 1 22 9.5v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-9a2 2 0 0 1 2-2z"></path><circle cx="12" cy="14" r="4"></circle></svg><input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" multiple hidden></label></div>
        <div class="pzc-compose-expanded" ${state.composeOpen?'':'hidden'}><textarea name="content" maxlength="2200" placeholder="Hôm nay bạn có khoảnh khắc nào muốn chia sẻ?" aria-label="Nội dung bài đăng" inputmode="text" autocomplete="off"></textarea><div class="pzc-compose-row"><select name="category" aria-label="Loại bài viết"><option value="moment">Khoảnh khắc</option><option value="checkin">Check-in tại sân</option><option value="achievement">Thành tích</option><option value="gathering">Giao lưu</option></select><button class="pzc-file-label" type="button" data-pzc-media-pick>📷 Chọn ảnh / video</button><span data-pzc-file-note>Tối đa 10 ảnh hoặc 1 video (60 giây)</span><button class="pzc-compose-close" type="button" data-pzc-compose-close>Thu gọn</button><button class="pzc-primary" type="submit">ĐĂNG BÀI</button></div></div>
      </form>
      <div class="pzc-search-row" ${state.searchOpen?'':'hidden'}><span aria-hidden="true">⌕</span><input type="search" data-pzc-search maxlength="80" value="${esc(state.searchQuery)}" placeholder="Tìm người chơi hoặc bài viết…" aria-label="Tìm người chơi hoặc bài viết"><button type="button" data-pzc-search-clear aria-label="Xóa tìm kiếm" ${state.searchQuery ? '' : 'hidden'}>×</button></div>
      <div class="pzc-search-status" id="pzcSearchStatus" role="status" aria-live="polite" ${state.searchOpen?'':'hidden'}>${esc(status)}</div>
      <div class="pzc-player-search-results" id="pzcPlayerSearchResults" ${state.searchOpen?'':'hidden'}>${state.searchOpen ? renderPlayerSearchResults() : ''}</div>
      <div id="pzcNewBanner"></div>
      <div id="pzcPosts">${filtered.map(renderPost).join('') || `<div class="pzc-empty">${esc(empty)}</div>`}</div>
      ${state.hasMore && !searchingPosts()?'<button type="button" class="pzc-more" data-pzc-more>TẢI THÊM BÀI CŨ</button>':''}
    `;
  }
  function findPost(postId) {
    return currentFeedRows().find(p => String(p.id) === String(postId)) || state.posts.find(p => String(p.id) === String(postId)) || null;
  }
  function updateSearchFeed() {
    const status = document.getElementById('pzcSearchStatus');
    const input = document.querySelector('#'+ROOT_ID+' [data-pzc-search]');
    const clear = document.querySelector('#'+ROOT_ID+' [data-pzc-search-clear]');
    const results = document.getElementById('pzcPlayerSearchResults');
    if (input && input.value !== state.searchQuery) input.value = state.searchQuery;
    if (clear) clear.hidden = !state.searchQuery;
    if (status) {
      const query = state.searchQuery.trim().toLocaleLowerCase('vi');
      const count = query.length >= 2 ? playerDirectory().filter(player => player.display_name.toLocaleLowerCase('vi').includes(query)).length : 0;
      status.textContent = query.length >= 2 ? `${count} người chơi phù hợp` : (query ? 'Nhập ít nhất 2 ký tự.' : 'Tìm kiếm theo tên người chơi trong sảnh');
    }
    if (results) results.innerHTML = renderPlayerSearchResults();
  }
  function searchMessage() {
    return state.searchBusy ? 'Đang tìm bài viết…' : state.searchError || 'Không có bài viết phù hợp.';
  }
  function paintSearchPosts() {
    const posts = document.getElementById('pzcPosts');
    if (!posts) return;
    const empty = searchingPosts() ? searchMessage() : 'Chưa có bài viết.';
    posts.innerHTML = currentFeedRows().map(renderPost).join('') || `<div class="pzc-empty">${esc(empty)}</div>`;
    const more = document.querySelector('#'+ROOT_ID+' [data-pzc-more]');
    if (more) more.hidden = searchingPosts() || !state.hasMore;
  }
  async function searchPosts(query, sequence) {
    try {
      const data = await api('search_posts', { query, limit:20 });
      if (sequence !== state.searchSequence) return;
      postMatches = data.items || [];
    } catch {
      if (sequence === state.searchSequence) state.searchError = 'Không tải được bài viết. Hãy thử lại.';
    } finally {
      if (sequence === state.searchSequence && state.open && state.searchOpen) {
        state.searchBusy = false;
        paintSearchPosts();
      }
    }
  }
  function clearSearch() {
    state.searchSequence++;
    window.clearTimeout(state.searchTimer);
    state.searchQuery = ''; state.searchResults = []; state.searchError = '';
    state.searchBusy = false; postMatches = [];
  }
  function onRootInput(event) {
    const input = event.target.closest('[data-pzc-search]'); if (!input) return;
    state.searchQuery = String(input.value || '').slice(0,80);
    state.searchError = ''; state.searchResults = []; state.searchBusy = false;
    state.searchSequence++;
    if (state.searchTimer) window.clearTimeout(state.searchTimer);
    postMatches = [];
    const query = state.searchQuery.trim(), sequence = state.searchSequence;
    state.searchBusy = query.length >= 2;
    if (state.searchBusy) state.searchTimer = window.setTimeout(() => searchPosts(query,sequence),300);
    updateSearchFeed();
    paintSearchPosts();
  }
  function renderPost(p) {
    const author = p.author || {};
    const cat = ({checkin:'📍 Check-in',achievement:'🏆 Thành tích',gathering:'🤝 Giao lưu',moment:'✨ Khoảnh khắc'})[p.category] || '✨ Khoảnh khắc';
    const verified = p.verified_checkin ? '<span class="pzc-verified-inline" title="Đã check-in">✓</span>' : '';
    const commentRows = (state.commentsOpen.has(p.id) ? (p.comments_all || p.comments_preview || []) : (p.comments_preview || [])).slice(state.commentsOpen.has(p.id) ? 0 : -2);
    const preview = commentRows.map(c=>`<div class="pzc-comment" style="display:flex;align-items:flex-start;gap:7px;${c.parent_comment_id?'margin-left:30px':''}">${avatar(c.avatar_url,c.author_name,'28px')} <span style="flex:1"><b data-vt-author="${esc(c.profile_id || '')}">${verifiedCommunityName(c.author_name, c.profile_id)}:</b> ${commentContentHtml(c.content)} <button type="button" data-pzc-reply="${esc(p.id)}" data-pzc-parent="${esc(c.id)}" data-pzc-author="${esc(c.author_name)}" style="border:0;background:transparent;color:#75bdff;font-size:12px;padding:3px">Trả lời</button></span></div>`).join('');
    const media = mediaHtml(p.media);
    const mine = p.author_profile_id === state.profile?.id;
    const reactionTotal = Object.values(p.reaction_counts || {}).reduce((sum, value) => sum + Number(value || 0), 0);
    const selectedReaction = REACTIONS.find(r => r.id === p.my_reaction || (r.id === 'love' && p.my_reaction === 'like'));
    const reactionOpen = state.reactionOpen.has(p.id);
    const reactionButtons = REACTIONS.map(r=>`<button type="button" data-pzc-react="${esc(p.id)}" data-pzc-reaction="${r.id}" class="${selectedReaction?.id===r.id?'active':''}" aria-label="${r.label}" aria-pressed="${selectedReaction?.id===r.id?'true':'false'}">${r.emoji}</button>`).join('');
    const authorName = verifiedCommunityName(author.display_name || 'Thành viên', p.author_profile_id || author.id || author.profile_id || '', p.author_member_id || author.member_id || '');
    return `<article class="pzc-post" data-pzc-post="${esc(p.id)}"><div class="pzc-post-head">${avatar(author.avatar_url,author.display_name,'54px')}<div class="pzc-post-author"><b>${authorName}${verified}</b><small>${ageLabel(p.created_at)} · ${cat}</small></div><div class="pzc-post-menu"><button type="button" data-pzc-post-menu="${esc(p.id)}" aria-label="Tùy chọn bài viết">⋮</button><div class="pzc-post-menu-panel" data-pzc-post-menu-panel="${esc(p.id)}" hidden>${mine?`<button type="button" data-pzc-edit="${esc(p.id)}">Chỉnh sửa</button><button type="button" data-pzc-delete="${esc(p.id)}">Xóa bài</button>`:`<button type="button" data-pzc-report="${esc(p.id)}">Báo cáo</button>`}</div></div></div><p>${esc(p.content)}</p>${media}<div class="pzc-post-actions"><button type="button" class="pzc-reaction-trigger ${selectedReaction?'liked':''}" data-pzc-reaction-toggle="${esc(p.id)}" aria-expanded="${reactionOpen?'true':'false'}"><span class="pzc-action-emoji">👍 ❤️</span><span>${reactionTotal}</span></button><div class="pzc-reaction-picker" data-pzc-reaction-picker="${esc(p.id)}" ${reactionOpen?'':'hidden'}>${reactionButtons}</div><button type="button" data-pzc-comments="${esc(p.id)}"><svg class="pzc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11.5a8 8 0 0 1-8.5 8 9.5 9.5 0 0 1-4-.9L3 20l1.4-4A8.5 8.5 0 1 1 20 11.5Z"></path></svg><span>${Number(p.comment_count)||0}</span></button><button type="button" data-pzc-share="${esc(p.id)}"><svg class="pzc-action-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 5l7 7-7 7"></path><path d="M21 12H9a6 6 0 0 0-6 6"></path></svg><span>Chia sẻ</span></button></div><div class="pzc-comments" data-pzc-comment-area="${esc(p.id)}" ${state.commentsOpen.has(p.id)?'':'hidden'}><div>${preview}</div><form class="pzc-comment-form" data-pzc-comment-form="${esc(p.id)}"><input type="hidden" name="parent_comment_id" value="${state.replyingTo?.postId===p.id?esc(state.replyingTo.commentId):''}"><input name="content" maxlength="1200" placeholder="${state.replyingTo?.postId===p.id?'Trả lời '+esc(state.replyingTo.authorName):'Viết bình luận…'}" required><button type="submit" style="border:0;color:#fff;padding:0 15px;font-size:13px;font-weight:900">GỬI</button></form><div class="pzc-comment-tools"><button type="button" class="pzc-sticker-toggle" data-pzc-sticker-toggle="${esc(p.id)}">😊 Gửi nhãn dán</button><div class="pzc-sticker-picker" data-pzc-sticker-picker="${esc(p.id)}" hidden>${stickerPickerHtml(p.id)}</div></div></div></article>`;
  }
  async function loadRoomProfiles() {
    try {
      const token = ctx()?.token;
      const result = await api('room_profiles');
      if (!token || ctx()?.token !== token) return;
      state.profiles = new Map((result.members || []).map(x => [String(x.member_id), x]));
      window.PZCommunityProfileForMember = id => state.profiles.get(String(id)) || null;
      window.dispatchEvent(new CustomEvent('pz-community-profiles-updated'));
    } catch (e) { console.warn('[PEAKZONE Community profile sync]', e); }
  }
  function subscribeRealtime() {
    const c = ctx(), sb = client(); if (!c || !sb?.channel) return;
    if (state.channel) { try { sb.removeChannel(state.channel); } catch (_) {} state.channel = null; }
    state.channel = sb.channel('pz-community:' + c.court)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'pz_community_posts',filter:'court_code=eq.'+c.court},payload=>{
        if (state.posts.some(x=>x.id===payload.new?.id)) return;
        const scroller=document.querySelector('#'+ROOT_ID+' .pzc-body');
        if (scroller && scroller.scrollTop < 90) refreshTop().catch(console.warn);
        else { state.newItems++; const b=document.getElementById('pzcNewBanner'); if(b)b.innerHTML=`<button type="button" class="pzc-new-banner" data-pzc-new> Có ${state.newItems} bài viết mới · Nhấn để xem </button>`; }
      })
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'pz_community_comments'},payload=>{
        const post=findPost(payload.new?.post_id);
        if(post && String(payload.new?.profile_id)!==String(state.profile?.id)){post.comment_count=(post.comment_count||0)+1; const card=document.querySelector(`[data-pzc-post="${CSS.escape(post.id)}"] [data-pzc-comments]`); const count=card?.querySelector('span'); if(count)count.textContent=String(post.comment_count);}
      })
      .on('postgres_changes',{event:'*',schema:'public',table:'pz_community_reactions'},payload=>{
        const row=payload.new&&Object.keys(payload.new).length?payload.new:payload.old;
        const post=findPost(row?.post_id);
        if(!post || String(row?.profile_id)===String(state.profile?.id))return;
        // Counts per reaction are returned by the trusted feed endpoint; refresh one page to avoid stale counts on UPDATEs.
        refreshTop().catch(e=>console.warn('[PEAKZONE reaction refresh]',e));
      })
      .subscribe();
  }
  function subscribeProfileRealtime() {
    const c=ctx(), sb=client(); if(!c||!sb?.channel)return;
    if(state.profileChannel){try{sb.removeChannel(state.profileChannel);}catch(_){}state.profileChannel=null;}
    state.profileChannel=sb.channel('pz-community-profiles:'+c.court)
      .on('postgres_changes',{event:'*',schema:'public',table:'pz_community_profile_public',filter:'court_code=eq.'+c.court},()=>loadRoomProfiles())
      .subscribe();
  }
  async function refreshTop() {
    const token=ctx()?.token;
    const data = await api('bootstrap',{limit:20});
    if (!state.open || token!==ctx()?.token) return;
    state.profile=data.profile;
    const incoming = data.items || [];
    const updated = new Map(incoming.map(p => [p.id,p]));
    state.posts = [...updated.values(), ...state.posts.filter(p => !updated.has(p.id))];
    state.lastLoadedAt=Date.now(); state.newItems=0; render();
  }
  let homeWarmPromise = null;
  function profileMember(profileId) {
    return [...state.profiles.values()].find(x => String(x.profile_id || '') === String(profileId || '')) || null;
  }
  function homePreview() {
    if (!state.posts.length) return '';
    return state.posts.slice(0, 1).map(post => {
      const author = post.author || {};
      const profile = profileMember(post.author_profile_id || author.id);
      const memberId = profile?.member_id || '';
      const name = author.display_name || 'Thành viên';
      const nameHtml = verifiedCommunityName(name, post.author_profile_id || author.id || '');
      const initials = String(name || 'VT').trim().split(/\s+/).slice(-2).map(part => part[0] || '').join('').toUpperCase() || 'VT';
      const face = `<button type="button" class="vt-feed-avatar" ${memberId ? `data-user="${esc(memberId)}"` : 'disabled'} aria-label="Xem hồ sơ ${esc(name)}">${author.avatar_url ? `<img src="${esc(author.avatar_url)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(initials)}</span>`}</button>`;
      const text = String(post.content || '').trim();
      const media = mediaHtml(post.media);
      const reactions = Object.values(post.reaction_counts || {}).reduce((sum, n) => sum + Number(n || 0), 0);
      const icon = (name, extra = '') => window.VTIconSvg?.(name, extra) || '';
      return `<article class="vt-feed-card"><div class="vt-feed-head">${face}<div><b>${nameHtml}</b><small>${esc(timeLabel(post.created_at))} · ${esc(({checkin:'Check-in',achievement:'Thành tích',gathering:'Giao lưu',moment:'Khoảnh khắc'})[post.category] || 'Khoảnh khắc')}</small></div></div><p>${esc(text.length > 190 ? text.slice(0,187) + '…' : text)}</p>${media}<div class="vt-feed-meta"><span class="vt-feed-reactions"><i>${icon('thumb')}</i><i>${icon('heart')}</i> ${reactions}</span><span>${icon('message')} ${Number(post.comment_count) || 0}</span><button type="button" data-vt="community">Xem bài viết ›</button></div></article>`;
    }).join('');
  }
  async function warmHome(force = false) {
    if (homeWarmPromise) return homeWarmPromise;
    if (!force && state.posts.length && Date.now() - state.lastLoadedAt < 45000) return true;
    homeWarmPromise = (async () => {
      const c = await resolveContext();
      if (!c?.token) return false;
      const identityKey = c.isOwnerLounge ? `owner:${String(c.memberId || c.id || '')}` : String(c.phone || '').replace(/\D/g, '');
      const cacheKey = String(c.court || '') + '|' + identityKey;
      if (state.cacheKey && state.cacheKey !== cacheKey) {
        state.posts = []; state.profile = null; state.nextBefore = null; state.hasMore = false; state.lastLoadedAt = 0;
      }
      state.cacheKey = cacheKey;
      const data = await api('bootstrap', { limit: 6 });
      if (ctx()?.token !== c.token || state.open) return false;
      state.profile = data.profile;
      state.posts = data.items || [];
      state.nextBefore = data.next_before;
      state.hasMore = !!data.has_more;
      state.lastLoadedAt = Date.now();
      await loadRoomProfiles();
      window.dispatchEvent(new CustomEvent('pz-community-home-updated'));
      return true;
    })().catch(error => {
      console.warn('[PEAKZONE Community home preview]', error);
      return false;
    }).finally(() => { homeWarmPromise = null; });
    return homeWarmPromise;
  }
  async function loadFirst() {
    state.busy=true;
    if (!state.posts.length) renderLoading();
    try {
      const token=ctx()?.token;
      const data=await api('bootstrap',{limit:20});
      if (!state.open || token!==ctx()?.token) return;
      state.profile=data.profile; state.posts=data.items||[]; state.nextBefore=data.next_before; state.hasMore=!!data.has_more;
      state.lastLoadedAt=Date.now();
      // Paint the feed immediately. Room avatars and profile subscriptions are
      // background enrichment and must never block opening the feed.
      render();
      if (state.open) { subscribeProfileRealtime(); subscribeRealtime(); }
      void loadRoomProfiles();
    } finally { state.busy=false; }
  }
  function renderLoading() { const box=document.getElementById('pzcContent'); if(box)box.innerHTML='<div class="pzc-empty">Đang tải Cộng đồng…</div>'; }
  async function loadMore() {
    if(state.busy||!state.hasMore||!state.nextBefore)return;
    state.busy=true; const btn=document.querySelector('#'+ROOT_ID+' [data-pzc-more]'); if(btn){btn.disabled=true;btn.textContent='ĐANG TẢI…';}
    try { const data=await api('bootstrap',{limit:20,before:state.nextBefore}); state.posts = [...new Map([...state.posts,...(data.items||[])].map(p=>[p.id,p])).values()];state.nextBefore=data.next_before;state.hasMore=!!data.has_more;render(); }
    catch(e){alert(e.message);} finally{state.busy=false;}
  }
  async function transferSignedUpload(file, signed) {
    if (signed.backend === 'r2') {
      const response = await fetch(signed.upload_url, {
        method:'PUT',
        headers:signed.upload_headers || { 'Content-Type':file.type },
        body:file,
      });
      if (!response.ok) throw new Error(`Cloudflare R2 không nhận được tệp (HTTP ${response.status}). Hãy kiểm tra CORS của bucket và thử lại.`);
      return;
    }
    const sb=client(); if(!sb?.storage)throw new Error('Storage chưa sẵn sàng.');
    const {error}=await sb.storage.from('pz-community').uploadToSignedUrl(signed.path,signed.token,file,{contentType:file.type,upsert:false,cacheControl:'2592000'});
    if(error)throw error;
  }
  async function uploadFile(file, folder) {
    const targetFolder = String(folder || (String(file.type || '').startsWith('video/') ? 'videos' : 'posts'));
    const signed=await api('upload_sign',{mime:file.type,size:file.size,folder:targetFolder});
    await transferSignedUpload(file,signed);
    return {path:signed.path,mime:file.type,name:file.name,size:file.size,url:signed.url};
  }
  async function uploadCourtImage(file) {
    const signed=await api('court_image_upload_sign',{mime:file.type,size:file.size});
    await transferSignedUpload(file,signed);
    return {path:signed.path,url:signed.url};
  }
  async function updateCurrentProfile(fields = {}) {
    const data = await api('profile_update', fields);
    state.profile = data.profile;
    await loadRoomProfiles();
    window.dispatchEvent(new CustomEvent('pz-community-profile-updated', { detail: data.profile }));
    return { ...data.profile, profile_post:data.profile_post || null, profile_post_created:data.profile_post_created === true, ...(data.profile_post_error ? { profile_post_error:String(data.profile_post_error) } : {}) };
  }
  async function fetchProfileById(profileId) {
    const id = String(profileId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Mã hồ sơ không hợp lệ.');
    return api('profile_view', { profile_id:id });
  }
  async function toggleFollow(profileId) {
    const id = String(profileId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Mã hồ sơ cần theo dõi không hợp lệ.');
    return api('follow_toggle', { target_profile_id:id });
  }
  async function fetchProfileByMemberId(memberId) {
    const id = String(memberId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Mã thành viên không hợp lệ.');
    const data = await api('member_profile', { member_id:id });
    if (data.profile) {
      state.profiles.set(id, { member_id:id, profile_id:data.profile.id, display_name:data.profile.display_name, bio:data.profile.bio, avatar_url:data.profile.avatar_url, cover_url:data.profile.cover_url, is_following:data.profile.is_following, followers_count:data.profile.followers_count, following_count:data.profile.following_count });
      window.dispatchEvent(new CustomEvent('pz-community-profiles-updated'));
    }
    return data;
  }
  async function listNotifications(limit = 30) {
    return api('notifications_list', { limit });
  }
  async function markNotificationRead(notificationId = '', all = false) {
    return api('notification_mark_read', { notification_id:notificationId, all:all === true });
  }
  async function submitPost(form) {
    if(state.busy)return;
    const content=form.elements.content.value.trim(),category=form.elements.category.value,files=[...(form.elements.media.files||[])];
    if(!content&&!files.length)return alert('Hãy viết nội dung hoặc chọn ảnh/video.');
    if(files.some(f=>f.type.startsWith('video/'))&&(files.length!==1||!files[0].type.startsWith('video/')))return alert('Mỗi bài chỉ đăng một video hoặc tối đa 10 ảnh.');
    if(files.length>10)return alert('Mỗi bài tối đa 10 ảnh.');
    const video=files.find(f=>f.type.startsWith('video/'));
    if(video){try{const url=URL.createObjectURL(video);const duration=await new Promise(resolve=>{const v=document.createElement('video');v.preload='metadata';v.onloadedmetadata=()=>{URL.revokeObjectURL(url);resolve(v.duration||0);};v.onerror=()=>{URL.revokeObjectURL(url);resolve(0);};v.src=url;});if(duration>60.5)return alert('Video tối đa 60 giây.');}catch(_){} }
    state.busy=true; const button=form.querySelector('[type=submit]'); if(button){button.disabled=true;button.textContent='ĐANG ĐĂNG…';}
    try{
      const media=[]; for(const f of files)media.push(await uploadFile(f, f.type.startsWith('video/') ? 'videos' : 'posts'));
      const data=await api('post_create',{content,category,media});
      if(!state.posts.some(item=>item.id===data.post.id))state.posts.unshift(data.post); state.filter='all'; state.searchQuery=''; state.searchResults=[]; state.searchError=''; state.searchSequence++; state.newItems=0; state.composeOpen=false; render();
      const body=document.querySelector('#'+ROOT_ID+' .pzc-body');if(body)body.scrollTop=0;
    }catch(e){alert('Chưa đăng được bài: '+e.message);}
    finally{state.busy=false;}
  }
  async function changeAvatar(file) {
    if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024)return alert('Avatar dùng JPG, PNG hoặc WebP, tối đa 5 MB.');
    try{
      const cropped = typeof window.PZCropProfileImage === 'function' ? await window.PZCropProfileImage(file,'avatar') : file;
      if(!cropped)return;
      const media=await uploadFile(cropped,'avatars');
      const data=await api('profile_update',{avatar_path:media.path,profile_asset_kind:'avatar',profile_asset_mime:cropped.type});
      state.profile=data.profile;
      if(data.profile_post_created && data.profile_post && !state.posts.some(item=>item.id===data.profile_post.id)){
        state.posts.unshift(data.profile_post);
        state.filter='all'; state.searchQuery=''; state.searchResults=[]; state.searchError=''; state.searchSequence++; state.newItems=0;
      }
      render(); await loadRoomProfiles();
      if(data.profile_post_created) alert('Đã cập nhật ảnh đại diện và đăng bài lên Cộng đồng.');
      else if(data.profile_post_error) alert('Đã đổi ảnh đại diện nhưng chưa tạo được bài đăng: '+data.profile_post_error);
    }catch(e){alert('Không đổi được avatar: '+e.message);}
  }
  async function listReelsVideos(options = {}) {
    const limit = Math.max(1, Math.min(30, Number(options.limit) || 24));
    const data = await api('video_feed', { limit, before: String(options.before || '') });
    return { items: Array.isArray(data.items) ? data.items : [], has_more: !!data.has_more, next_before: data.next_before || null };
  }
  async function publishReelsVideo(file, content = '') {
    if (!(file instanceof File)) throw new Error('Bạn chưa chọn video.');
    if (!['video/mp4','video/webm','video/quicktime'].includes(file.type)) throw new Error('Video chỉ hỗ trợ MP4, WebM hoặc MOV.');
    if (file.size <= 0 || file.size > 25 * 1024 * 1024) throw new Error('Video tối đa 25 MB.');
    const objectUrl = URL.createObjectURL(file);
    try {
      const duration = await new Promise((resolve, reject) => {
        const video = document.createElement('video');
        video.preload = 'metadata';
        video.onloadedmetadata = () => { const value = Number(video.duration || 0); URL.revokeObjectURL(objectUrl); resolve(value); };
        video.onerror = () => { URL.revokeObjectURL(objectUrl); reject(new Error('Không đọc được video.')) };
        video.src = objectUrl;
      });
      if (!Number.isFinite(duration) || duration <= 0) throw new Error('Không xác định được thời lượng video.');
      if (duration > 60.5) throw new Error('Video đăng Reels tối đa 60 giây.');
    } catch (error) {
      try { URL.revokeObjectURL(objectUrl); } catch (_) {}
      throw error;
    }
    const media = await uploadFile(file);
    const data = await api('post_create', { content: String(content || '').trim().slice(0, 2200), category:'moment', media:[media] });
    if (data.post && !state.posts.some(post => post.id === data.post.id)) state.posts.unshift(data.post);
    state.lastLoadedAt = 0;
    return data.post;
  }
  async function publishReelsYouTube(url, content = '') {
    const data = await api('video_link_create', { url: String(url || '').trim(), content: String(content || '').trim().slice(0, 2200) });
    if (data.post && !state.posts.some(post => post.id === data.post.id)) state.posts.unshift(data.post);
    state.lastLoadedAt = 0;
    return data.post;
  }
  async function reactReelsVideo(postId) {
    return api('react_toggle', { post_id:String(postId || ''), reaction:'love' });
  }
  async function listReelsComments(postId) {
    const data = await api('comments_list', { post_id:String(postId || '') });
    return Array.isArray(data.comments) ? data.comments : [];
  }
  async function addReelsComment(postId, content) {
    return api('comment_create', { post_id:String(postId || ''), content:String(content || '').trim().slice(0, 1200) });
  }
  async function updateReelsVideo(postId, content) {
    return api('post_update', { post_id:String(postId || ''), content:String(content || '').trim().slice(0, 2200) });
  }
  async function deleteReelsVideo(postId) {
    return api('post_delete', { post_id:String(postId || '') });
  }
  window.PZCommunityVideoAPI = {
    list:listReelsVideos,
    publishFile:publishReelsVideo,
    publishYouTube:publishReelsYouTube,
    react:reactReelsVideo,
    comments:listReelsComments,
    comment:addReelsComment,
    update:updateReelsVideo,
    delete:deleteReelsVideo,
    currentProfileId:() => String(state.profile?.id || ''),
  };

  function openCommunityReels() {
    const openPlayer = () => {
      if (typeof window.VTReelsOpen !== 'function') throw new Error('Module Video chưa sẵn sàng.');
      window.VTReelsOpen();
    };
    if (typeof window.VTReelsOpen === 'function') { openPlayer(); return; }

    let script = document.getElementById('vtReelsModuleScript');
    if (script?.dataset.loaded === 'true') { openPlayer(); return; }
    if (script?.dataset.loading === 'true') {
      script.addEventListener('load', () => { try { openPlayer(); } catch (e) { alert(e.message); } }, { once:true });
      script.addEventListener('error', () => alert('Chưa tải được mục Video. Vui lòng tải lại trang.'), { once:true });
      return;
    }
    if (!script) {
      script = document.createElement('script');
      script.id = 'vtReelsModuleScript';
      script.src = '/assets/js/33-vantri-reels.js?v=20261228-reels-controls-15&rev=vt2&hash=e26ae2009d36';
      script.async = true;
    }
    script.dataset.loading = 'true';
    script.addEventListener('load', () => {
      script.dataset.loaded = 'true';
      script.dataset.loading = 'false';
      try { openPlayer(); } catch (e) { alert(e.message); }
    }, { once:true });
    script.addEventListener('error', () => {
      script.dataset.loading = 'false';
      script.remove();
      alert('Chưa tải được mục Video. Kiểm tra file assets/js/33-vantri-reels.js rồi tải lại trang.');
    }, { once:true });
    if (!script.isConnected) document.head.appendChild(script);
  }

  async function onRootClick(event) {
    const target=event.target.closest('button, [data-pzc-camera]'); if(!target)return;
    if(target.hasAttribute('data-pzc-close'))return close();
    if(target.dataset.pzcNav){
      const destination=target.dataset.pzcNav;
      if(destination==='compose'){
        state.composeOpen=true;const expanded=document.querySelector('#'+ROOT_ID+' .pzc-compose-expanded');if(expanded)expanded.hidden=false;
        document.querySelector('#'+ROOT_ID+' [data-pzc-compose] textarea')?.focus();
      }else if(destination==='chat'){close();document.getElementById('pzlTab-chat')?.click();}
      else if(destination==='video'){openCommunityReels();}
      else if(destination==='game'){close();const gameNav=document.querySelector('#vtNav [data-nav="game"]');if(gameNav)gameNav.click();else (document.getElementById('pzlTab-game')||document.getElementById('pzlTab-boardrooms'))?.click();}
      else if(destination==='profile'){close();const profileNav=document.querySelector('#vtNav [data-nav="me"]');if(profileNav)profileNav.click();else{const me=window.__vtMe||{};if(me.id&&typeof window.VTProfile==='function')window.VTProfile(me.id);else document.getElementById('pzcAvatarFile')?.click();}}
      else if(destination==='home'){close();const homeNav=document.querySelector('#vtNav [data-nav="home"]');if(homeNav)homeNav.click();else document.getElementById('pzlTab-list')?.click();}
      else close();
      return;
    }
    if(target.hasAttribute('data-pzc-search-toggle')){clearSearch();state.searchOpen=!state.searchOpen;render();if(state.searchOpen){if(!state.profiles.size)void loadRoomProfiles().then(()=>{if(state.open&&state.searchOpen)updateSearchFeed();});document.querySelector('#'+ROOT_ID+' [data-pzc-search]')?.focus();}return;}
    if(target.hasAttribute('data-pzc-player')){const memberId=String(target.dataset.pzcPlayer||'');const player=state.searchResults.find(item=>String(item.member_id)===memberId)||playerDirectory().find(item=>String(item.member_id)===memberId);if(player&&typeof window.VTCommunityProfile==='function'){window.VTCommunityProfile({id:player.profile_id||player.member_id,member_id:player.member_id,display_name:player.display_name,avatar_url:player.avatar_url});}else if(player&&typeof window.VTProfile==='function'){window.VTProfile(player.member_id,player,false);}return;}
    if(target.hasAttribute('data-pzc-notifications')){const bell=document.querySelector('#vtHome [data-vt="bell"]');if(bell){close();bell.click();}else alert('Mục thông báo sẽ xuất hiện tại trang chủ Vân Trì.');return;}
    if(target.hasAttribute('data-pzc-compose-open')){state.composeOpen=true;const expanded=document.querySelector('#'+ROOT_ID+' .pzc-compose-expanded');if(expanded)expanded.hidden=false;document.querySelector('#'+ROOT_ID+' [data-pzc-compose] textarea')?.focus();return;}
    if(target.hasAttribute('data-pzc-compose-close')){state.composeOpen=false;const expanded=document.querySelector('#'+ROOT_ID+' .pzc-compose-expanded');if(expanded)expanded.hidden=true;return;}
    if(target.hasAttribute('data-pzc-media-pick')){document.querySelector('#'+ROOT_ID+' [data-pzc-compose] input[name="media"]')?.click();return;}
    if(target.hasAttribute('data-pzc-camera')){state.composeOpen=true;const expanded=document.querySelector('#'+ROOT_ID+' .pzc-compose-expanded');if(expanded)expanded.hidden=false;return;}
    if(target.hasAttribute('data-pzc-post-menu')){const id=target.dataset.pzcPostMenu;const panel=document.querySelector(`[data-pzc-post-menu-panel="${CSS.escape(id)}"]`);if(panel)panel.hidden=!panel.hidden;return;}
    if(target.hasAttribute('data-pzc-search-clear')){clearSearch();updateSearchFeed();paintSearchPosts();return;}
    if(target.hasAttribute('data-pzc-avatar')){document.getElementById('pzcAvatarFile')?.click();return;}
    if(target.dataset.pzcFilter){state.filter=target.dataset.pzcFilter;render();return;}
    if(target.hasAttribute('data-pzc-more')){await loadMore();return;}
    if(target.hasAttribute('data-pzc-new')){await refreshTop();return;}
    if(target.dataset.pzcReactionToggle){const postId=target.dataset.pzcReactionToggle;if(state.reactionOpen.has(postId))state.reactionOpen.delete(postId);else state.reactionOpen.add(postId);render();return;}
    if(target.dataset.pzcReact){const post=findPost(target.dataset.pzcReact);const reaction=target.dataset.pzcReaction;if(!post||!REACTIONS.some(x=>x.id===reaction))return;try{const r=await api('react_toggle',{post_id:post.id,reaction});const before=post.my_reaction;if(before&&post.reaction_counts)post.reaction_counts[before]=Math.max(0,(post.reaction_counts[before]||0)-1);if(r.reaction){post.reaction_counts=post.reaction_counts||{};post.reaction_counts[r.reaction]=(post.reaction_counts[r.reaction]||0)+1;}post.my_reaction=r.reaction;post.reaction_count=Object.values(post.reaction_counts||{}).reduce((a,b)=>a+Number(b||0),0);state.reactionOpen.delete(post.id);render();}catch(e){alert('Chưa gửi được cảm xúc: '+e.message);}return;}
    if(target.dataset.pzcStickerToggle){
      const postId=target.dataset.pzcStickerToggle;
      const picker=document.querySelector(`[data-pzc-sticker-picker="${CSS.escape(postId)}"]`);
      if(!picker)return;
      const shouldOpen=picker.hidden;
      picker.hidden=!shouldOpen;
      if(shouldOpen&&!state.stickers.length){picker.innerHTML='<span class="pzc-muted">Đang tải nhãn dán…</span>';void loadStickerCatalog().then(()=>{if(state.open&&picker.isConnected){picker.innerHTML=stickerPickerHtml(postId);picker.hidden=false;}});}
      else if(shouldOpen)picker.innerHTML=stickerPickerHtml(postId);
      return;
    }
    if(target.dataset.pzcSticker){const postId=target.dataset.pzcStickerPost;const form=document.querySelector(`[data-pzc-comment-form="${CSS.escape(postId)}"]`);const input=form?.elements.content;if(!input)return;input.value=`[[PZ_COMMUNITY_STICKER:${target.dataset.pzcSticker}]]`;input.focus();const picker=document.querySelector(`[data-pzc-sticker-picker="${CSS.escape(postId)}"]`);if(picker)picker.hidden=true;return;}
    if(target.dataset.pzcEdit){const post=findPost(target.dataset.pzcEdit);if(!post)return;const content=prompt('Chỉnh sửa nội dung bài viết:',post.content||'');if(content===null)return;try{const updated=await api('post_update',{post_id:post.id,content});post.content=updated.post.content;post.updated_at=updated.post.updated_at;render();}catch(e){alert('Chưa sửa được bài viết: '+e.message);}return;}
    if(target.dataset.pzcReport){const postId=target.dataset.pzcReport;const reason=prompt('Lý do báo cáo bài viết? (spam, không phù hợp, thông tin sai, khác)','không phù hợp');if(!reason)return;try{await api('post_report',{post_id:postId,reason:String(reason).slice(0,60)});alert('Đã gửi báo cáo cho quản trị viên.');}catch(e){alert('Chưa gửi được báo cáo: '+e.message);}return;}
    if(target.dataset.pzcReply){state.replyingTo={postId:target.dataset.pzcReply,commentId:target.dataset.pzcParent,authorName:target.dataset.pzcAuthor||'thành viên'};render();const input=document.querySelector(`[data-pzc-comment-form="${CSS.escape(state.replyingTo.postId)}"] input[name="content"]`);input?.focus();return;}
    if(target.dataset.pzcShare){const post=findPost(target.dataset.pzcShare);if(!post)return;const shareUrl=location.origin+location.pathname+'#pz-community-post-'+post.id;try{if(navigator.share)await navigator.share({title:'Khoảnh khắc Vân Trì',text:post.content||'Bài viết PEAKZONE',url:shareUrl});else if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(shareUrl);alert('Đã sao chép liên kết bài viết.');}else alert(shareUrl);}catch(e){if(e?.name!=='AbortError')console.warn(e);}return;}
    if(target.dataset.pzcComments){
      const postId=target.dataset.pzcComments, post=findPost(postId); if(!post)return;
      const body=document.querySelector('#'+ROOT_ID+' .pzc-body'), scrollTop=body?.scrollTop||0;
      if(state.commentsOpen.has(postId)) state.commentsOpen.delete(postId);
      else { try { const data=await api('comments_list',{post_id:postId}); post.comments_all=data.comments||[]; state.commentsOpen.add(postId); }
        catch(e){alert('Chưa tải được bình luận: '+e.message);return;} }
      render(); const nextBody=document.querySelector('#'+ROOT_ID+' .pzc-body'); if(nextBody)nextBody.scrollTop=scrollTop;
      const area=document.querySelector(`[data-pzc-comment-area="${CSS.escape(postId)}"]`); if(area){area.scrollIntoView({block:'nearest',behavior:'smooth'});if(state.commentsOpen.has(postId))area.querySelector('input')?.focus();}
      return;
    }
    if(target.dataset.pzcDelete){const postId=target.dataset.pzcDelete;if(!confirm('Xóa bài viết này?'))return;try{await api('post_delete',{post_id:postId});state.posts=state.posts.filter(p=>p.id!==postId);state.searchResults=state.searchResults.filter(p=>p.id!==postId);render();}catch(e){alert(e.message);}return;}
  }
  async function onRootSubmit(event) {
    const form=event.target.closest('form');if(!form)return;
    if(form.hasAttribute('data-pzc-compose')){event.preventDefault();await submitPost(form);return;}
    if(form.dataset.pzcCommentForm){event.preventDefault();const input=form.elements.content,content=input.value.trim();if(!content)return;const post=findPost(form.dataset.pzcCommentForm);if(!post)return;const button=form.querySelector('button');button.disabled=true;
      try{const parent_comment_id=form.elements.parent_comment_id?.value||'';const result=await api('comment_create',{post_id:post.id,content,parent_comment_id});post.comment_count=(post.comment_count||0)+1;post.comments_preview=[...(post.comments_preview||[]),result.comment].slice(-2);if(state.commentsOpen.has(post.id))post.comments_all=[...(post.comments_all||[]),result.comment];state.replyingTo=null;render();}
      catch(e){alert(e.message);}finally{button.disabled=false;}
    }
  }
  async function open() {
    let c;
    try {
      await checkCommunityHealth();
      c = await resolveContext();
    } catch (error) { alert(error.message || 'Không xác thực được phiên Cộng đồng.'); return; }
    if(!c?.token){alert('Bạn cần vào Sảnh chờ hoặc Trà đá Vân Trì trước.');return;}
    ensureStyles();const root=ensureRoot();root.classList.add('open');state.open=true;document.documentElement.classList.add('pzc-modal-open');document.body.classList.add('pzc-modal-open');state.commentsOpen.clear();state.replyingTo=null;
    const identityKey = c.isOwnerLounge ? `owner:${String(c.memberId || c.id || '')}` : String(c.phone||'').replace(/\D/g,'');
    const cacheKey=String(c.court||'')+'|'+identityKey;
    if(state.cacheKey && state.cacheKey!==cacheKey){state.posts=[];state.profile=null;state.nextBefore=null;state.hasMore=false;state.lastLoadedAt=0;state.searchQuery='';state.searchResults=[];state.searchError='';state.searchSequence++;if(state.searchTimer)window.clearTimeout(state.searchTimer);}
    state.cacheKey=cacheKey;
    if (state.posts.length && Date.now()-state.lastLoadedAt < 45000) {
      render();
      void refreshTop().catch(e=>console.warn('[PEAKZONE Community background refresh]',e));
      if (!state.channel) subscribeRealtime();
      if (!state.profileChannel) subscribeProfileRealtime();
      void loadRoomProfiles();
      return;
    }
    try {
      await loadFirst();
      // Sticker catalog is optional for the first paint; load it after the feed.
    } catch(e) {
      const box=document.getElementById('pzcContent');
      if(box)box.innerHTML=`<div class="pzc-error">${esc(e.message)}<br><br>Hãy kiểm tra migration 43, migration 49 và Edge Function pz-community đã được triển khai.</div>`;
    }
  }
  function close(){clearSearch();state.searchOpen=false;const root=document.getElementById(ROOT_ID);root?.classList.remove('open');state.open=false;document.documentElement.classList.remove('pzc-modal-open');document.body.classList.remove('pzc-modal-open');if(state.channel){try{client()?.removeChannel(state.channel);}catch(_){}state.channel=null;}if(state.profileChannel){try{client()?.removeChannel(state.profileChannel);}catch(_){}state.profileChannel=null;}}
  document.addEventListener('change',event=>{
    if(event.target?.id==='pzcAvatarFile'){changeAvatar(event.target.files?.[0]);event.target.value='';}
    if(event.target?.matches('#'+ROOT_ID+' input[name="media"]')){const files=[...(event.target.files||[])];const note=document.querySelector('#'+ROOT_ID+' [data-pzc-file-note]');if(note)note.textContent=files.length?files.map(f=>f.name).join(', ').slice(0,120):'Tối đa 10 ảnh hoặc 1 video (60 giây)';}
  });
  document.addEventListener('click',event=>{
    const b=event.target.closest('[data-pzc-open]');if(b){event.preventDefault();open();}
  });
  const observer = new MutationObserver(() => { if(!state.open)injectEntryButtons(); });
  const start = () => { injectEntryButtons(); observer.observe(document.body,{childList:true,subtree:true,characterData:true}); };
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
  window.addEventListener('vt-session-ended', () => {
    close();
    state.posts=[]; state.profiles.clear(); state.profile=null; state.cacheKey='';
    state.lastLoadedAt=0; state.nextBefore=null; state.hasMore=false;
    state.commentsOpen.clear(); state.reactionOpen.clear(); state.replyingTo=null;
    document.getElementById('pzcContent')?.replaceChildren();
  });
  window.addEventListener('pz-lobby-ready',()=>{subscribeProfileRealtime();injectEntryButtons();void warmHome(true);});
  window.PZCommunityProfileForMember = id => state.profiles.get(String(id)) || null;
  window.PZCommunityFetchProfileById = fetchProfileById;
  window.PZCommunityToggleFollow = toggleFollow;
  window.PZCommunityFetchProfileByMemberId = fetchProfileByMemberId;
  window.PZCommunityUploadProfileAsset = uploadFile;
  window.PZCommunityUploadCourtImage = uploadCourtImage;
  window.PZCommunityUpdateCurrentProfile = updateCurrentProfile;
  window.PZCommunityListNotifications = listNotifications;
  window.PZCommunityMarkNotificationRead = markNotificationRead;
  window.PZCommunityWarmHome = warmHome;
  window.PZCommunityHomePreview = homePreview;
  window.PZCommunityPostsBy = id => {
    const m = state.profiles.get(String(id)), pid = m?.profile_id || m?.id;
    return pid ? state.posts.filter(p => p.author_profile_id === pid).slice(0, 5).map(renderPost).join('') : '';
  };
  // Bấm tên/avatar người đăng: mở hồ sơ công khai (tên, ảnh, bài đã tải).
  document.addEventListener('click', e => {
    const who = e.target.closest('[data-vt-author]');
    const head = who?.dataset.vtAuthor ? who.closest('[data-pzc-post]') : e.target.closest('.pzc-post-head');
    if (!head || e.target.closest('button,a,.vt-author')) return;
    const post = findPost(head.closest('[data-pzc-post]')?.dataset.pzcPost);
    const root = document.getElementById(ROOT_ID);
    let author = post?.author;
    if (who?.dataset.vtAuthor) {
      const c = (post?.comments_all || []).find(c => c.profile_id === who.dataset.vtAuthor);
      author = c && { id: c.profile_id, display_name: c.author_name, avatar_url: c.avatar_url };
    }
    if (!author?.id || !root?.contains(head)) return;
    const mapped = profileMember(author.id);
    if (typeof window.VTCommunityProfile === 'function') {
      window.VTCommunityProfile({ id: author.id, member_id: mapped?.member_id || '', display_name: author.display_name, phone: directoryMemberForProfile(author.id, mapped?.member_id || '')?.phone || author.phone || '', avatar_url: author.avatar_url });
      return;
    }
    const d = document.createElement('div');
    d.className = 'vt-author';
    d.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#f1f5f9;color:#0f172a;padding:calc(12px + env(safe-area-inset-top,0px)) 12px 30px';
    d.innerHTML = `<button type="button" style="min-height:44px;padding:8px 14px">‹ Quay lại</button><div style="display:flex;flex-direction:column;align-items:center">${avatar(author.avatar_url, author.display_name, '96px')}<h2>${verifiedCommunityName(author.display_name, author.id || '')}</h2></div><div style="pointer-events:none">${state.posts.filter(p => p.author_profile_id === author.id).map(renderPost).join('')}</div>`;
    d.querySelector('button').onclick = ev => { ev.stopPropagation(); d.remove(); };
    root.append(d);
  });
  window.PZCommunitySearch = q => state.posts.filter(p => String(p.content || '').toLowerCase().includes(q)).slice(0, 10).map(renderPost).join('');
  window.PZCommunityLatestHtml = () => state.posts[0] ? renderPost(state.posts[0]) : '';
  window.PZOpenCommunity = open;
  window.PZCloseCommunity = close;
})();
