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
  const COMMUNITY_BUILD = '2026-12-27-profile-notifications-video-global-07-search';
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
        throw new Error(`${data.error || `Health Check pz-community thất bại (HTTP ${response.status}).`}${details} Kiểm tra migration 43, 49, 66, 67, 75 và 77. Phòng video chung cần migration 76.`);
      }
      throw new Error(`Phiên bản Cộng đồng không đồng bộ: frontend yêu cầu ${COMMUNITY_BUILD}, nhưng máy chủ trả ${data.version || 'không có version'}. Hãy cập nhật đúng assets/js/25-peakzone-community.js và deploy lại Netlify.`);
    }
    return data;
  }
  const state = { open:false, profile:null, profiles:new Map(), posts:[], nextBefore:null, hasMore:false, busy:false, filter:'all', channel:null, profileChannel:null, newItems:0, commentsOpen:new Set(), reactionOpen:new Set(), replyingTo:null, stickers:[], lastLoadedAt:0, cacheKey:'', searchQuery:'', searchResults:[], searchBusy:false, searchError:'', searchTimer:0, searchSequence:0 };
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
    if (!c?.token) throw new Error('Hãy vào Sảnh chờ hoặc Trà đá Vân Trì trước khi sử dụng Cộng đồng.');
    const response = await fetch(baseUrl() + '/functions/v1/pz-community', {
      method:'POST',
      headers:{ 'Content-Type':'application/json', apikey:anonKey(), Authorization:'Bearer ' + anonKey() },
      body:JSON.stringify({ action, p_token:c.token, ...(c.ownerToken ? {p_owner:c.ownerToken} : {}), ...extra })
    });
    const data = await response.json().catch(() => ({}));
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
  function ensureStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style'); style.id = STYLE_ID;
    style.textContent = `
      #${ROOT_ID}{position:fixed;inset:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);z-index:10080;background:#07111feF;display:none;align-items:center;justify-content:center;padding:12px;color:#eaf2fb;overscroll-behavior:contain}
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
    `;
    document.head.appendChild(style);
  }
  function ensureRoot() {
    let root = document.getElementById(ROOT_ID);
    if (root) return root;
    root = document.createElement('div'); root.id = ROOT_ID; root.setAttribute('role','dialog'); root.setAttribute('aria-modal','true'); root.setAttribute('aria-label','Cộng đồng Vân Trì');
    root.innerHTML = `<section class="pzc-shell"><header class="pzc-top"><div class="pzc-top-copy"><h2>🏆 CỘNG ĐỒNG VÂN TRÌ</h2><small>Cộng đồng dùng chung cho Sảnh chờ và Trà đá Vân Trì</small></div><button class="pzc-icon-btn" type="button" data-pzc-close aria-label="Đóng">✕</button></header><div class="pzc-body"><div id="pzcContent"></div></div></section>`;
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
  function currentFeedRows() {
    const searching = state.searchQuery.trim().length >= 2;
    const source = searching ? state.searchResults : state.posts;
    return source.filter(p => state.filter === 'all' || p.category === state.filter);
  }
  function render() {
    const box = document.getElementById('pzcContent'); if (!box) return;
    const filters = [['all','Tất cả'],['checkin','Check-in'],['achievement','Thành tích'],['gathering','Giao lưu'],['moment','Khoảnh khắc']];
    const searching = state.searchQuery.trim().length >= 2;
    const filtered = currentFeedRows();
    const status = state.searchBusy ? 'Đang tìm bài viết…' : state.searchError ? state.searchError : searching ? `${state.searchResults.length} kết quả tìm được` : (state.searchQuery.trim() ? 'Nhập ít nhất 2 ký tự để tìm.' : 'Tìm trong các bài viết của cộng đồng Vân Trì');
    const empty = searching ? 'Không tìm thấy bài viết phù hợp.' : 'Chưa có bài viết. Hãy là người đầu tiên chia sẻ khoảnh khắc tại Vân Trì! 🎾';
    box.innerHTML = `
      <div class="pzc-profile-bar">${avatar(state.profile?.avatar_url,state.profile?.display_name,'48px')}<div class="pzc-profile-meta"><b>${esc(state.profile?.display_name || 'Người chơi Vân Trì')}</b><small>Ảnh đại diện dùng chung trong chat, cuộc gọi và Cộng đồng.</small></div><button class="pzc-icon-btn" type="button" data-pzc-avatar>Đổi avatar</button><input id="pzcAvatarFile" type="file" accept="image/jpeg,image/png,image/webp" hidden></div>
      <form class="pzc-compose" data-pzc-compose><textarea name="content" maxlength="2200" placeholder="Hôm nay bạn có khoảnh khắc nào muốn chia sẻ?" aria-label="Nội dung bài đăng" inputmode="text" autocomplete="off"></textarea><div class="pzc-compose-row"><select name="category" aria-label="Loại bài viết"><option value="moment">Khoảnh khắc</option><option value="checkin">Check-in tại sân</option><option value="achievement">Thành tích</option><option value="gathering">Giao lưu</option></select><label class="pzc-file-label">📷 Ảnh / 🎬 Video<input name="media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm,video/quicktime" multiple hidden></label><span data-pzc-file-note style="font-size:10px;color:#a9bed3">Tối đa 10 ảnh hoặc 1 video (60 giây)</span><button class="pzc-primary" type="submit">ĐĂNG BÀI</button></div></form>
      <div class="pzc-search-row"><span aria-hidden="true">⌕</span><input type="search" data-pzc-search maxlength="80" value="${esc(state.searchQuery)}" placeholder="Tìm kiếm bài viết trong cộng đồng…" aria-label="Tìm kiếm bài viết"><button type="button" data-pzc-search-clear aria-label="Xóa tìm kiếm" ${state.searchQuery ? '' : 'hidden'}>×</button></div>
      <div class="pzc-search-status" id="pzcSearchStatus" role="status" aria-live="polite">${esc(status)}</div>
      <div class="pzc-filter">${filters.map(([id,label])=>`<button type="button" data-pzc-filter="${id}" class="${state.filter===id?'active':''}">${label}</button>`).join('')}</div>
      <div id="pzcNewBanner"></div>
      <div id="pzcPosts">${filtered.map(renderPost).join('') || `<div class="pzc-empty">${esc(empty)}</div>`}</div>
      ${!searching && state.hasMore?'<button type="button" class="pzc-more" data-pzc-more>TẢI THÊM BÀI CŨ</button>':''}
    `;
  }
  function findPost(postId) {
    return state.posts.find(p => String(p.id) === String(postId)) || state.searchResults.find(p => String(p.id) === String(postId)) || null;
  }
  function updateSearchFeed() {
    const feed = document.getElementById('pzcPosts');
    const status = document.getElementById('pzcSearchStatus');
    const input = document.querySelector('#'+ROOT_ID+' [data-pzc-search]');
    const clear = document.querySelector('#'+ROOT_ID+' [data-pzc-search-clear]');
    if (input && input.value !== state.searchQuery) input.value = state.searchQuery;
    if (clear) clear.hidden = !state.searchQuery;
    const searching = state.searchQuery.trim().length >= 2;
    if (status) status.textContent = state.searchBusy ? 'Đang tìm bài viết…' : state.searchError || (searching ? `${state.searchResults.length} kết quả tìm được` : (state.searchQuery.trim() ? 'Nhập ít nhất 2 ký tự để tìm.' : 'Tìm trong các bài viết của cộng đồng Vân Trì'));
    if (feed) {
      const rows = currentFeedRows();
      const empty = searching ? 'Không tìm thấy bài viết phù hợp.' : 'Chưa có bài viết. Hãy là người đầu tiên chia sẻ khoảnh khắc tại Vân Trì! 🎾';
      feed.innerHTML = rows.map(renderPost).join('') || `<div class="pzc-empty">${esc(empty)}</div>`;
    }
    const more = document.querySelector('#'+ROOT_ID+' [data-pzc-more]');
    if (more) more.hidden = searching;
  }
  async function runPostSearch(query, sequence) {
    state.searchBusy = true; state.searchError = ''; updateSearchFeed();
    try {
      const data = await api('search_posts', { query, limit:20 });
      if (sequence !== state.searchSequence || query !== state.searchQuery.trim()) return;
      state.searchResults = Array.isArray(data.items) ? data.items : [];
    } catch (error) {
      if (sequence !== state.searchSequence) return;
      state.searchResults = []; state.searchError = error?.message || 'Chưa tìm được bài viết.';
    } finally {
      if (sequence === state.searchSequence) { state.searchBusy = false; updateSearchFeed(); }
    }
  }
  function onRootInput(event) {
    const input = event.target.closest('[data-pzc-search]'); if (!input) return;
    state.searchQuery = String(input.value || '').slice(0,80);
    state.searchError = ''; state.searchResults = []; state.searchBusy = false;
    state.searchSequence++;
    if (state.searchTimer) window.clearTimeout(state.searchTimer);
    const query = state.searchQuery.trim();
    updateSearchFeed();
    if (query.length >= 2) {
      const sequence = state.searchSequence;
      state.searchTimer = window.setTimeout(() => { void runPostSearch(query, sequence); }, 320);
    }
  }
  function renderPost(p) {
    const author = p.author || {};
    const cat = ({checkin:'📍 Check-in',achievement:'🏆 Thành tích',gathering:'🤝 Giao lưu',moment:'✨ Khoảnh khắc'})[p.category] || '✨ Khoảnh khắc';
    const verified = p.verified_checkin ? '<div><span class="pzc-verified">✓ ĐÃ CHECK-IN TẠI VÂN TRÌ</span></div>' : '';
    // Chỉ hiển thị tối đa 2 bình luận xem trước; mở nút Bình luận mới tải/xem toàn bộ.
    const commentRows = (state.commentsOpen.has(p.id) ? (p.comments_all || p.comments_preview || []) : (p.comments_preview || [])).slice(state.commentsOpen.has(p.id) ? 0 : -2);
    const preview = commentRows.map(c=>`<div class="pzc-comment" style="display:flex;align-items:flex-start;gap:7px;${c.parent_comment_id?'margin-left:30px':''}">${avatar(c.avatar_url,c.author_name,'28px')} <span style="flex:1"><b data-vt-author="${esc(c.profile_id || '')}">${esc(c.author_name)}:</b> ${commentContentHtml(c.content)} <button type="button" data-pzc-reply="${esc(p.id)}" data-pzc-parent="${esc(c.id)}" data-pzc-author="${esc(c.author_name)}" style="border:0;background:transparent;color:#2563eb;font-size:12px;padding:3px">Trả lời</button></span></div>`).join('');
    const media = mediaHtml(p.media);
    const mine = p.author_profile_id === state.profile?.id;
    const reactionTotal = Object.values(p.reaction_counts || {}).reduce((sum, value) => sum + Number(value || 0), 0);
    const selectedReaction = REACTIONS.find(r => r.id === p.my_reaction || (r.id === 'love' && p.my_reaction === 'like'));
    const reactionOpen = state.reactionOpen.has(p.id);
    const reactionButtons = REACTIONS.map(r=>`<button type="button" data-pzc-react="${esc(p.id)}" data-pzc-reaction="${r.id}" class="${selectedReaction?.id===r.id?'active':''}" aria-label="${r.label}" aria-pressed="${selectedReaction?.id===r.id?'true':'false'}">${r.emoji}</button>`).join('');
    return `<article class="pzc-post" data-pzc-post="${esc(p.id)}"><div class="pzc-post-head">${avatar(author.avatar_url,author.display_name,'40px')}<div class="pzc-post-author"><b>${esc(author.display_name || 'Thành viên')}</b><small>${cat} · ${timeLabel(p.created_at)}</small></div>${mine?'<span style="display:flex;gap:8px"><button type="button" data-pzc-edit="'+esc(p.id)+'" style="border:0;background:transparent;color:#2563eb;font-size:12px">Sửa</button><button type="button" data-pzc-delete="'+esc(p.id)+'" style="border:0;background:transparent;color:#64748b;font-size:12px">Xóa</button></span>':'<button type="button" data-pzc-report="'+esc(p.id)+'" style="border:0;background:transparent;color:#64748b;font-size:12px">Báo cáo</button>'}</div>${verified}<p>${esc(p.content)}</p>${media}<div class="pzc-post-actions"><button type="button" data-pzc-comments="${esc(p.id)}">${state.commentsOpen.has(p.id)?'Thu gọn bình luận':'💬 Bình luận · Xem tất cả'} (${Number(p.comment_count)||0})</button><button type="button" data-pzc-share="${esc(p.id)}">↗ Chia sẻ</button>${p.category==='checkin'&&!p.verified_checkin?'<span style="margin-left:auto;color:#64748b;font-size:11px">Chia sẻ tự do · Chưa xác thực</span>':''}</div><div class="pzc-reactions"><button type="button" class="pzc-reaction-trigger ${selectedReaction?'active':''}" data-pzc-reaction-toggle="${esc(p.id)}" aria-expanded="${reactionOpen?'true':'false'}">${selectedReaction?.emoji || '😊'} Cảm xúc · ${reactionTotal}</button><div class="pzc-reaction-picker" data-pzc-reaction-picker="${esc(p.id)}" ${reactionOpen?'':'hidden'}>${reactionButtons}</div></div><div class="pzc-comments" data-pzc-comment-area="${esc(p.id)}"><div>${preview}</div><form class="pzc-comment-form" data-pzc-comment-form="${esc(p.id)}"><input type="hidden" name="parent_comment_id" value="${state.replyingTo?.postId===p.id?esc(state.replyingTo.commentId):''}"><input name="content" maxlength="1200" placeholder="${state.replyingTo?.postId===p.id?'Trả lời '+esc(state.replyingTo.authorName):'Viết bình luận…'}" required><button type="submit" style="border:0;background:#0b78c4;color:#fff;border-radius:999px;padding:0 15px;font-size:13px;font-weight:900">GỬI</button></form><div class="pzc-comment-tools"><button type="button" class="pzc-sticker-toggle" data-pzc-sticker-toggle="${esc(p.id)}">😊 Gửi nhãn dán</button><div class="pzc-sticker-picker" data-pzc-sticker-picker="${esc(p.id)}" hidden>${stickerPickerHtml(p.id)}</div></div></div></article>`;
  }
  async function loadRoomProfiles() {
    try {
      const result = await api('room_profiles');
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
        if(post && String(payload.new?.profile_id)!==String(state.profile?.id)){post.comment_count=(post.comment_count||0)+1; const card=document.querySelector(`[data-pzc-post="${CSS.escape(post.id)}"] [data-pzc-comments]`); if(card)card.textContent=`💬 Bình luận · ${post.comment_count}`;}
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
    const old = state.posts[0]?.created_at;
    const data = await api('bootstrap',{limit:20});
    state.profile=data.profile;
    const incoming = data.items || [];
    const existing = new Set(state.posts.map(p=>p.id));
    const fresh = incoming.filter(p=>!existing.has(p.id));
    if (fresh.length) state.posts = [...fresh,...state.posts];
    else if (!old) state.posts=incoming;
    else {
      const updated = new Map(incoming.map(p=>[p.id,p]));
      state.posts = state.posts.map(p=>updated.get(p.id) || p);
    }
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
      const initials = String(name || 'VT').trim().split(/\s+/).slice(-2).map(part => part[0] || '').join('').toUpperCase() || 'VT';
      const face = `<button type="button" class="vt-feed-avatar" ${memberId ? `data-user="${esc(memberId)}"` : 'disabled'} aria-label="Xem hồ sơ ${esc(name)}">${author.avatar_url ? `<img src="${esc(author.avatar_url)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(initials)}</span>`}</button>`;
      const text = String(post.content || '').trim();
      const media = mediaHtml(post.media);
      const reactions = Object.values(post.reaction_counts || {}).reduce((sum, n) => sum + Number(n || 0), 0);
      const icon = (name, extra = '') => window.VTIconSvg?.(name, extra) || '';
      return `<article class="vt-feed-card"><div class="vt-feed-head">${face}<div><b>${esc(name)}</b><small>${esc(timeLabel(post.created_at))} · ${esc(({checkin:'Check-in',achievement:'Thành tích',gathering:'Giao lưu',moment:'Khoảnh khắc'})[post.category] || 'Khoảnh khắc')}</small></div></div><p>${esc(text.length > 190 ? text.slice(0,187) + '…' : text)}</p>${media}<div class="vt-feed-meta"><span class="vt-feed-reactions"><i>${icon('thumb')}</i><i>${icon('heart')}</i> ${reactions}</span><span>${icon('message')} ${Number(post.comment_count) || 0}</span><button type="button" data-vt="community">Xem bài viết ›</button></div></article>`;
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
      const data=await api('bootstrap',{limit:20});
      state.profile=data.profile; state.posts=data.items||[]; state.nextBefore=data.next_before; state.hasMore=!!data.has_more;
      state.lastLoadedAt=Date.now();
      // Paint the feed immediately. Room avatars and profile subscriptions are
      // background enrichment and must never block opening the feed.
      render();
      subscribeProfileRealtime(); subscribeRealtime();
      void loadRoomProfiles();
    } finally { state.busy=false; }
  }
  function renderLoading() { const box=document.getElementById('pzcContent'); if(box)box.innerHTML='<div class="pzc-empty">Đang tải Cộng đồng…</div>'; }
  async function loadMore() {
    if(state.busy||!state.hasMore||!state.nextBefore)return;
    state.busy=true; const btn=document.querySelector('#'+ROOT_ID+' [data-pzc-more]'); if(btn){btn.disabled=true;btn.textContent='ĐANG TẢI…';}
    try { const data=await api('bootstrap',{limit:20,before:state.nextBefore}); state.posts.push(...(data.items||[]));state.nextBefore=data.next_before;state.hasMore=!!data.has_more;render(); }
    catch(e){alert(e.message);} finally{state.busy=false;}
  }
  async function uploadFile(file) {
    const signed=await api('upload_sign',{mime:file.type,size:file.size});
    const sb=client(); if(!sb?.storage)throw new Error('Storage chưa sẵn sàng.');
    const {error}=await sb.storage.from('pz-community').uploadToSignedUrl(signed.path,signed.token,file,{contentType:file.type,upsert:false});
    if(error)throw error;
    return {path:signed.path,mime:file.type,name:file.name,size:file.size};
  }
  async function uploadCourtImage(file) {
    const signed=await api('court_image_upload_sign',{mime:file.type,size:file.size});
    const sb=client(); if(!sb?.storage)throw new Error('Storage chưa sẵn sàng.');
    const {error}=await sb.storage.from('pz-community').uploadToSignedUrl(signed.path,signed.token,file,{contentType:file.type,upsert:false});
    if(error)throw error;
    return {path:signed.path,url:signed.url};
  }
  async function updateCurrentProfile(fields = {}) {
    const data = await api('profile_update', fields);
    state.profile = data.profile;
    await loadRoomProfiles();
    window.dispatchEvent(new CustomEvent('pz-community-profile-updated', { detail: data.profile }));
    return data.profile;
  }
  async function fetchProfileById(profileId) {
    const id = String(profileId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Mã hồ sơ không hợp lệ.');
    return api('profile_view', { profile_id:id });
  }
  async function fetchProfileByMemberId(memberId) {
    const id = String(memberId || '');
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) throw new Error('Mã thành viên không hợp lệ.');
    const data = await api('member_profile', { member_id:id });
    if (data.profile) {
      state.profiles.set(id, { member_id:id, profile_id:data.profile.id, display_name:data.profile.display_name, bio:data.profile.bio, avatar_url:data.profile.avatar_url, cover_url:data.profile.cover_url });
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
      const media=[]; for(const f of files)media.push(await uploadFile(f));
      const data=await api('post_create',{content,category,media});
      if(!state.posts.some(item=>item.id===data.post.id))state.posts.unshift(data.post); state.filter='all'; state.searchQuery=''; state.searchResults=[]; state.searchError=''; state.searchSequence++; state.newItems=0; render();
      const body=document.querySelector('#'+ROOT_ID+' .pzc-body');if(body)body.scrollTop=0;
    }catch(e){alert('Chưa đăng được bài: '+e.message);}
    finally{state.busy=false;}
  }
  async function changeAvatar(file) {
    if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024)return alert('Avatar dùng JPG, PNG hoặc WebP, tối đa 5 MB.');
    try{
      const media=await uploadFile(file);
      const data=await api('profile_update',{avatar_path:media.path}); state.profile=data.profile;
      render(); await loadRoomProfiles();
    }catch(e){alert('Không đổi được avatar: '+e.message);}
  }
  async function onRootClick(event) {
    const target=event.target.closest('button'); if(!target)return;
    if(target.hasAttribute('data-pzc-close'))return close();
    if(target.hasAttribute('data-pzc-search-clear')){state.searchQuery='';state.searchResults=[];state.searchError='';state.searchBusy=false;state.searchSequence++;if(state.searchTimer)window.clearTimeout(state.searchTimer);render();document.querySelector('#'+ROOT_ID+' [data-pzc-search]')?.focus();return;}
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
  function close(){const root=document.getElementById(ROOT_ID);root?.classList.remove('open');state.open=false;state.searchSequence++;if(state.searchTimer)window.clearTimeout(state.searchTimer);document.documentElement.classList.remove('pzc-modal-open');document.body.classList.remove('pzc-modal-open');if(state.channel){try{client()?.removeChannel(state.channel);}catch(_){}state.channel=null;}if(state.profileChannel){try{client()?.removeChannel(state.profileChannel);}catch(_){}state.profileChannel=null;}}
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
  window.addEventListener('pz-lobby-ready',()=>{loadRoomProfiles();subscribeProfileRealtime();injectEntryButtons();void warmHome(true);});
  window.PZCommunityProfileForMember = id => state.profiles.get(String(id)) || null;
  window.PZCommunityFetchProfileById = fetchProfileById;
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
      window.VTCommunityProfile({ id: author.id, member_id: mapped?.member_id || '', display_name: author.display_name, avatar_url: author.avatar_url });
      return;
    }
    const d = document.createElement('div');
    d.className = 'vt-author';
    d.style.cssText = 'position:fixed;inset:0;z-index:2147483000;overflow:auto;background:#f1f5f9;color:#0f172a;padding:calc(12px + env(safe-area-inset-top,0px)) 12px 30px';
    d.innerHTML = `<button type="button" style="min-height:44px;padding:8px 14px">‹ Quay lại</button><div style="display:flex;flex-direction:column;align-items:center">${avatar(author.avatar_url, author.display_name, '96px')}<h2>${esc(author.display_name)}</h2></div><div style="pointer-events:none">${state.posts.filter(p => p.author_profile_id === author.id).map(renderPost).join('')}</div>`;
    d.querySelector('button').onclick = ev => { ev.stopPropagation(); d.remove(); };
    root.append(d);
  });
  window.PZCommunitySearch = q => state.posts.filter(p => String(p.content || '').toLowerCase().includes(q)).slice(0, 10).map(renderPost).join('');
  window.PZCommunityLatestHtml = () => state.posts[0] ? renderPost(state.posts[0]) : '';
  window.PZOpenCommunity = open;
  window.PZCloseCommunity = close;
})();
