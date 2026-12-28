/* PEAKZONE Tournament module – server-backed tournaments, registration, groups, knockout, results and album. */
(function () {
  'use strict';
  if (window.__PZ_TOURNAMENTS_V1__) return;
  window.__PZ_TOURNAMENTS_V1__ = true;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = value => Number(value || 0).toLocaleString('vi-VN') + 'đ';
  const date = value => value ? new Date(value + (String(value).length === 10 ? 'T00:00:00' : '')).toLocaleDateString('vi-VN') : 'Chưa công bố';
  const dateTime = value => value ? new Date(value).toLocaleString('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}) : 'Chưa xếp lịch';
  const labels = {mens_singles:'Đơn nam',womens_singles:'Đơn nữ',mens_doubles:'Đôi nam',womens_doubles:'Đôi nữ',mixed_doubles:'Đôi nam nữ'};
  const statusLabels = {draft:'Bản nháp',registration_open:'Đang mở đăng ký',registration_closed:'Đã đóng đăng ký',in_progress:'Đang thi đấu',completed:'Đã kết thúc',cancelled:'Đã hủy'};
  const root = () => $('pztModalRoot');
  const ownerMode = () => window.session?.role === 'admin';
  const ownerToken = () => window.PZOwner?.token?.() || null;
  const guestContext = () => window.PZLobbyCommunityContext?.() || null;
  const sb = () => typeof sbClient !== 'undefined' ? sbClient : window.sbClient;
  const supabaseUrl = () => typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : (window.SUPABASE_URL || '');
  const anonKey = () => typeof SUPABASE_KEY !== 'undefined' ? SUPABASE_KEY : (window.SUPABASE_KEY || '');
  let current = null, currentId = '', partnerRows = [], isOpen = false, activePublicTab = 'overview', activeAdminTab = 'overview', refreshInFlight = false;
  const guestDashboardTabs = Object.create(null);
  let dashboardDetailsCache = [], dashboardProfileCache = null;
  let publicListCache = null, publicListCacheAt = 0, adminListCache = null, adminListCacheAt = 0;
  let tournamentRealtimeChannel = null, tournamentRealtimeTimer = null, tournamentApiPending = 0;
  const say = (message, type='info') => { try { toast(message, type); } catch (_) { alert(message); } };
  function scheduleTournamentRealtimeRefresh() {
    if (tournamentRealtimeTimer) clearTimeout(tournamentRealtimeTimer);
    publicListCacheAt=0;adminListCacheAt=0;dashboardCacheAt=0;
    tournamentRealtimeTimer = setTimeout(() => {
      tournamentRealtimeTimer = null;
      if (document.visibilityState === 'hidden') return;
      const tab = $('tab-tournaments');
      if (isOpen && currentId && !refreshInFlight) { refreshCurrent(true); return; }
      if (isOpen && !currentId) { openPublic(true); return; }
      if (!tab || tab.classList.contains('hidden')) return;
      if (ownerMode()) { if (currentId) refreshCurrent(true); else loadAdminList(true); }
      else { renderGuestRegistrationSection(true); renderGuestTournamentSection(true); }
    }, 120);
  }
  function bindTournamentRealtime() {
    if (tournamentRealtimeChannel) return true;
    const client = sb();
    if (!client || typeof client.channel !== 'function') return false;
    try {
      const channelName = `pz-tournament-sync-${Date.now()}-${Math.random().toString(36).slice(2,8)}`;
      let channel = client.channel(channelName);
      // RLS on the existing tournament tables controls which row changes each
      // device can observe. The 45s polling loop remains as offline/reconnect fallback.
      for (const table of ['pz_tournaments','pz_tournament_categories','pz_tournament_registrations','pz_tournament_groups','pz_tournament_group_entries','pz_tournament_matches','pz_tournament_dupr_events','pz_tournament_summaries','pz_tournament_gallery']) {
        channel = channel.on('postgres_changes', { event: '*', schema: 'public', table }, scheduleTournamentRealtimeRefresh);
      }
      tournamentRealtimeChannel = channel.subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('[PEAKZONE tournaments] Realtime unavailable; 45s polling fallback remains active.');
        }
      });
      return true;
    } catch (error) {
      console.warn('[PEAKZONE tournaments] Could not subscribe to Realtime; polling fallback remains active.', error);
      return false;
    }
  }
  function loggedInGuestIdentity() {
    const live = window.session || null;
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem('pz_guest_session_persistent_v2') || 'null'); } catch (_) {}
    const hasSaved = !!(saved?.sessionId && saved?.phone && saved?.courtCode);
    const hasLive = !!(live?.role === 'guest' && live.sessionId && live.phone && live.courtCode);
    if (hasLive && hasSaved) {
      const digits = value => String(value || '').replace(/\D/g, '');
      const sameIdentity = digits(live.phone) === digits(saved.phone)
        && String(live.courtCode).toUpperCase() === String(saved.courtCode).toUpperCase();
      // On the same signed-in identity, the persisted record is the latest login
      // record; it prevents an older in-memory session ID from shadowing a newer one.
      if (sameIdentity) return { ...saved, role: 'guest' };
      return live;
    }
    if (hasLive) return live;
    if (hasSaved) return { ...saved, role: 'guest' };
    return null;
  }
  async function auth() {
    if (ownerMode()) {
      let token = ownerToken();
      if (!token) token = await window.PZOwner?.login?.();
      if (!token || token === 'absent') throw new Error('Không lấy được phiên chủ sân. Hãy đăng nhập chủ sân trước.');
      return { p_owner: token };
    }
    // A valid PEAKZONE login is sufficient. Do not require lobby presence,
    // pz_lobby_members, last_seen heartbeat, or a short-lived lobby token.
    const s = loggedInGuestIdentity();
    if (s?.role === 'guest' && s.sessionId && s.phone && s.courtCode) {
      return {
        p_session_id: String(s.sessionId),
        p_phone: String(s.phone),
        p_court_code: String(s.courtCode),
        p_display_name: String(s.name || '')
      };
    }
    throw new Error('Bạn cần đăng nhập tài khoản PEAKZONE còn hiệu lực trước khi xem hoặc đăng ký giải. Không cần vào Sảnh chờ hoặc Trà đá.');
  }
  async function api(action, extra={}) {
    const credentials = await auth();
    const url = supabaseUrl();
    const key = anonKey();
    if (!url || !key) throw new Error('PEAKZONE chưa nạp cấu hình Supabase. Hãy kiểm tra SUPABASE_URL và SUPABASE_KEY trong bản website đang chạy.');
    const endpoint = url.replace(/\/$/,'') + '/functions/v1/pz-tournaments';
    let response;
    tournamentApiPending++;
    const syncStatus=$('pztSyncStatus');
    if(syncStatus){syncStatus.textContent='Đang đồng bộ với máy chủ…';syncStatus.classList.remove('hidden');}
    try {
      response = await fetch(endpoint, {
        method:'POST',
        mode:'cors',
        headers:{'Content-Type':'application/json', apikey:key, Authorization:'Bearer '+key},
        body:JSON.stringify({action,...credentials,...extra})
      });
    } catch (networkError) {
      const origin = (() => { try { return location.origin; } catch (_) { return 'không xác định'; } })();
      throw new Error(`Không kết nối được máy chủ giải đấu (Failed to fetch). Địa chỉ trang hiện tại: ${origin}. Hãy kiểm tra mạng, trạng thái deploy Edge Function pz-tournaments và cấu hình CORS cho domain này trong Supabase (PZ_ALLOWED_ORIGINS).`);
    } finally {
      tournamentApiPending=Math.max(0,tournamentApiPending-1);
      if(syncStatus){if(tournamentApiPending)syncStatus.textContent='Đang đồng bộ với máy chủ…';else{syncStatus.textContent='Đã nhận phản hồi máy chủ';setTimeout(()=>syncStatus.classList.add('hidden'),650);}}
    }
    const raw = await response.text().catch(()=>''), data = (()=>{try{return raw?JSON.parse(raw):{};}catch(_){return {};}})();
    if (!response.ok || !data.ok) {
      if (response.status === 404) throw new Error('Không tìm thấy Edge Function pz-tournaments. Hãy deploy: supabase functions deploy pz-tournaments.');
      if (response.status === 401 || response.status === 403) throw new Error(data.error || 'Phiên đăng nhập không có quyền truy cập giải đấu. Chủ sân cần kiểm tra phiên PZOwner; khách cần đăng nhập lại PEAKZONE.');
      throw new Error(data.error || (raw ? raw.slice(0,300) : `Lỗi máy chủ (${response.status}).`));
    }
    return data;
  }
  function ensureStyles() {
    if ($('pztStyles')) return;
    const style=document.createElement('style'); style.id='pztStyles';
    style.textContent=`
      #pztModalRoot{position:fixed;inset:0;z-index:10070;background:#06111feF;display:none;align-items:center;justify-content:center;padding:calc(12px + env(safe-area-inset-top,0px)) 10px calc(12px + env(safe-area-inset-bottom,0px));}
      #pztModalRoot.open{display:flex}.pzt-shell{width:min(1120px,100%);height:min(92svh,900px);overflow:auto;background:#0d1b2c;border:1px solid #40536b;border-radius:18px;box-shadow:0 24px 70px #000b;color:#eaf2fb;overscroll-behavior:contain}.pzt-head{position:sticky;top:0;z-index:4;background:#102238;border-bottom:1px solid #344b64;padding:13px 16px;display:flex;justify-content:space-between;align-items:center;gap:12px}.pzt-head h2{font-size:19px;font-weight:900}.pzt-body{padding:14px;display:grid;gap:13px}.pzt-card{border:1px solid #344a62;background:#14263a;border-radius:14px;padding:13px;min-width:0}.pzt-muted{font-size:12px;color:#9db0c6}.pzt-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(230px,1fr));gap:10px}.pzt-field{display:grid;gap:5px;font-size:12px;color:#bfd0e1}.pzt-field input,.pzt-field select,.pzt-field textarea,.pzt-select{width:100%;background:#081625;border:1px solid #52677e;border-radius:9px;padding:10px;color:#fff;font:inherit;font-size:16px;min-width:0}.pzt-btn{border:0;border-radius:9px;padding:9px 12px;font-weight:800;font-size:12px;background:#b7f34b;color:#10200c}.pzt-btn.alt{background:#334b65;color:#f2f7fc}.pzt-btn.warn{background:#7c2d12;color:#fff}.pzt-btn:disabled{opacity:.45}.pzt-chips{display:flex;gap:7px;flex-wrap:wrap}.pzt-chip{border:1px solid #496078;background:#1a3148;color:#cfe2f5;padding:7px 10px;border-radius:999px;font-size:12px;font-weight:800}.pzt-chip.active{background:#b7f34b;color:#13210b;border-color:#b7f34b}.pzt-row{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.pzt-list{display:grid;gap:9px}.pzt-team{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:8px;padding:10px;background:#0b1a2a;border:1px solid #31475d;border-radius:10px}.pzt-team small{display:block;color:#9db0c6;margin-top:3px}.pzt-tablewrap{overflow:auto;max-width:100%}.pzt-table{width:100%;border-collapse:collapse;font-size:12px;min-width:480px}.pzt-table th,.pzt-table td{padding:8px;border-bottom:1px solid #334a61;text-align:left;white-space:nowrap}.pzt-table th{color:#9bd2f6}.pzt-rounds{display:flex;gap:12px;overflow:auto;padding:8px 2px 14px;align-items:flex-start}.pzt-round{min-width:220px;display:grid;gap:10px}.pzt-match{background:#0b1929;border:1px solid #344a62;border-radius:10px;padding:10px}.pzt-match .pzt-side{display:flex;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px solid #263a4f}.pzt-match .pzt-side:last-child{border-bottom:0}.pzt-winner{color:#c6f77b;font-weight:900}.pzt-poster{width:100%;max-width:440px;border:1px solid #41566c;border-radius:12px}.pzt-empty{padding:18px;border:1px dashed #50657b;border-radius:12px;text-align:center;color:#a9bbce;font-size:13px}.pzt-gallery{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:9px}.pzt-gallery img,.pzt-gallery video{width:100%;height:140px;object-fit:cover;border-radius:9px;background:#071321}.pzt-hide{display:none!important}.pzt-register-now{background:#b7f34b!important;color:#10200c!important;font-size:13px!important;padding:11px 16px!important;box-shadow:0 4px 14px #0004}.pzt-register-hero{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;margin-top:12px;padding:13px;border:1px solid #8cb94e;background:linear-gradient(110deg,#203e2e,#1c3440);border-radius:12px}.pzt-register-hero b{display:block;color:#d5ff94;font-size:14px}.pzt-register-hero small{display:block;color:#d5e3d2;margin-top:3px}.pzt-register-note{padding:11px;border:1px solid #6b7b49;background:#293724;color:#e7f6c8;border-radius:10px;font-size:12px}.pzt-register-state{padding:11px;border:1px solid #5e7f47;background:#1c3828;color:#d9ffb8;border-radius:10px;font-size:13px}.pzt-submit-register{width:100%;min-height:44px;font-size:14px!important}.pzt-progress{display:grid;gap:8px}.pzt-progress-step{display:flex;gap:9px;align-items:flex-start;color:#91a4b9;font-size:12px}.pzt-progress-step>span{display:grid;place-items:center;flex:0 0 22px;height:22px;border-radius:50%;background:#26394f;color:#c9d7e6;font-weight:900}.pzt-progress-step.is-done{color:#e6f5d2}.pzt-progress-step.is-done>span{background:#355522;color:#d7ff9c}.pzt-progress-step small{display:block;color:#9db0c6;margin-top:2px}
      @media(max-width:640px){#pztModalRoot{padding-left:0;padding-right:0}.pzt-shell{height:calc(100svh - env(safe-area-inset-top,0px) - env(safe-area-inset-bottom,0px));border-radius:14px 14px 0 0}.pzt-head h2{font-size:16px}.pzt-body{padding:10px}.pzt-card{padding:10px}.pzt-grid{grid-template-columns:1fr}}
    `; document.head.appendChild(style);
    style.textContent += `
      .pzt-stage-tabs{display:flex;gap:7px;overflow-x:auto;padding:2px 1px 8px;scrollbar-width:thin;-webkit-overflow-scrolling:touch}
      .pzt-stage-tabs .pzt-chip{flex:0 0 auto;white-space:nowrap;border:1px solid #40536b;background:#142238;color:#cbd5e1}
      .pzt-stage-tabs .pzt-chip.active{background:#c5f477;color:#0b1724;border-color:#c5f477;font-weight:900}
      .pzt-dupr-applied{color:#c5f477;border-color:#6b9c3e;background:#273a20}
      .pzt-dupr-skipped{color:#fbbf24;border-color:#946b2d;background:#392d18}
      .pzt-dupr-reversed{color:#cbd5e1;border-color:#64748b;background:#1e293b}
      .pzt-match-actions{display:flex;flex-wrap:wrap;gap:7px}
    `;
  }
  function ensureDom() {
    ensureStyles();
    // Tournament content now lives in the existing guest navigation tab. Remove
    // the legacy floating green launcher left by an older cached page.
    $('pzt-launcher')?.remove();
    if (!root()) { const r=document.createElement('div');r.id='pztModalRoot';r.innerHTML=`<div class="pzt-shell" role="dialog" aria-modal="true" aria-label="Giải đấu PEAKZONE"><header class="pzt-head"><div><div class="text-[10px] uppercase tracking-[.2em] text-lime-300 font-bold">PEAKZONE TOURNAMENTS</div><h2 id="pztTitle">Giải đấu Pickleball</h2><small id="pztSyncStatus" class="hidden text-[10px] text-sky-200">Đang đồng bộ…</small></div><button class="pzt-btn alt" type="button" data-pzt-close>Đóng ✕</button></header><div id="pztBody" class="pzt-body"><div class="pzt-empty">Đang tải giải đấu...</div></div></div>`;document.body.appendChild(r);r.addEventListener('click',e=>{if(e.target===r||e.target.closest('[data-pzt-close]'))close();});r.addEventListener('click',handleClick);r.addEventListener('change',handleChange);r.addEventListener('submit',handleSubmit); }
  }
  function open() { ensureDom(); isOpen=true;root().classList.add('open');document.body.style.overflow='hidden'; }
  function close() { if(!root())return;isOpen=false;root().classList.remove('open');document.body.style.overflow='';current=null;currentId=''; }
  function setBody(html,title='Giải đấu Pickleball'){ $('pztTitle').textContent=title;$('pztBody').innerHTML=html; }
  function tournamentCard(t) {
    const categories=(t.categories||[]).filter(c=>!c.registration_locked);
    const canRegister=t.status==='registration_open'&&categories.length>0;
    return `<article class="pzt-card pzt-list"><div class="pzt-row"><div><div class="font-extrabold text-base">${esc(t.name)}</div><div class="pzt-muted">${date(t.starts_at)} · ${esc(t.venue||'Chưa công bố địa điểm')}</div></div><span class="pzt-chip">${esc(statusLabels[t.status]||t.status)}</span></div><div class="pzt-muted">${esc(t.description||'')} </div><div class="pzt-row"><span class="text-xs text-slate-300">${(t.categories||[]).map(c=>esc(c.label)).join(' · ')}</span><span class="text-xs text-lime-300 font-bold">${fmt(t.fee)} · ${Number(t.capacity||0)} suất</span></div><div class="pzt-row"><button class="pzt-btn alt" data-pzt-detail="${esc(t.id)}">Xem giải đấu</button>${canRegister?`<button class="pzt-btn pzt-register-now" data-pzt-register-now="${esc(t.id)}">${ownerMode()?'Xem mục đăng ký':'✍ Đăng ký ngay'}</button>`:`<span class="pzt-muted">${t.status==='registration_open'?'Danh sách nội dung đã khóa':'Chưa mở đăng ký'}</span>`}</div></article>`;
  }
  function renderPublicList(list) {
    const openCount=list.filter(t=>t.status==='registration_open'&&(t.categories||[]).some(c=>!c.registration_locked)).length;
    const empty=list.length?list.map(tournamentCard).join(''):'<div class="pzt-empty">Chưa có giải đấu công khai. Chủ sân cần tạo giải, sau đó bấm <b>Mở đăng ký</b> thì người chơi mới nhìn thấy nút đăng ký.</div>';
    const statusNote=list.length&&!openCount?'<div class="pzt-register-note">Hiện chưa có giải nào mở đăng ký. Hãy chờ chủ sân mở đăng ký cho một giải.</div>':'';
    setBody(`<div class="pzt-row"><div><h3 class="font-extrabold text-lg">Giải đấu tại Vân Trì</h3><p class="pzt-muted">Chỉ cần đăng nhập PEAKZONE. Không cần vào Sảnh chờ hoặc Trà đá Vân Trì.</p></div><button class="pzt-btn alt" data-pzt-refresh>↻ Làm mới</button></div>${statusNote}${empty}`);
  }
  function guestTournamentCard(t) {
    const cats=(t.categories||[]).map(c=>esc(c.label)).join(' · ')||'Nội dung đang cập nhật';
    const canRegister=t.status==='registration_open'&&(t.categories||[]).some(c=>!c.registration_locked);
    return `<article class="pzt-card pzt-list"><div class="pzt-row"><h3 class="font-extrabold text-base">${esc(t.name)}</h3><span class="pzt-chip">${esc(statusLabels[t.status]||t.status)}</span></div>${t.cover_url?`<img src="${esc(t.cover_url)}" alt="Ảnh bìa ${esc(t.name)}" class="w-full max-h-48 object-cover rounded-lg">`:''}<p class="pzt-muted">${esc(t.description||'Chưa có mô tả giải đấu.')}</p><div class="pzt-grid"><div><div class="pzt-muted">Ngày thi đấu</div><b>${date(t.starts_at)}</b></div><div><div class="pzt-muted">Địa điểm</div><b>${esc(t.venue||'Chưa công bố')}</b></div><div><div class="pzt-muted">Hạn đăng ký</div><b>${date(t.registration_deadline)}</b></div><div><div class="pzt-muted">Lệ phí</div><b>${fmt(t.fee)}</b></div><div><div class="pzt-muted">Sức chứa</div><b>${Number(t.capacity||0)} VĐV/đội</b></div><div><div class="pzt-muted">Giải thưởng</div><b>${esc(t.prize||'Chưa công bố')}</b></div></div><div class="pzt-muted">Nội dung: ${cats}</div><div class="pzt-row"><button class="pzt-btn alt" type="button" data-pzt-detail="${esc(t.id)}">Xem thông tin & thể lệ</button>${canRegister?`<button class="pzt-btn pzt-register-now" type="button" data-pzt-register-now="${esc(t.id)}">✍ Đăng ký ngay</button>`:`<span class="pzt-muted">${t.status==='registration_open'?'Danh sách nội dung đã khóa':'Chưa mở đăng ký'}</span>`}</div></article>`;
  }
  function bindGuestHost(host) {
    if(host && !host.dataset.pztBound){host.addEventListener('click',handleClick);host.dataset.pztBound='1';}
  }
  function renderGuestRegistrationCards(list) {
    const host=$('pztGuestRegistrationList');
    if(!host)return;
    const available=list.filter(t=>t.status==='registration_open' && (t.categories||[]).some(c=>!c.registration_locked));
    const other=list.filter(t=>!available.includes(t));
    const empty='<div class="pzt-empty">Chưa có giải nào được mở đăng ký. Chủ sân cần mở đăng ký trong phần Quản lý giải đấu.</div>';
    host.innerHTML=available.length
      ? available.map(guestTournamentCard).join('') + (other.length?`<details class="pzt-card"><summary class="font-bold cursor-pointer">Giải đã đóng đăng ký / đang thi đấu (${other.length})</summary><div class="pzt-list mt-3">${other.map(guestTournamentCard).join('')}</div></details>`:'')
      : (other.length?`<div class="pzt-register-note">Hiện không có giải đang mở đăng ký.</div>${other.map(guestTournamentCard).join('')}`:empty);
  }
  async function renderGuestRegistrationSection(force=false) {
    const host=$('pztGuestRegistrationList');
    if(!host || ownerMode()) return;
    bindGuestHost(host);
    if(!force && publicListCache && Date.now()-publicListCacheAt<3000){renderGuestRegistrationCards(publicListCache);return;}
    host.innerHTML='<div class="pzt-empty">Đang tải các giải mở đăng ký...</div>';
    try { const list=await fetchPublicList(); if(host.isConnected)renderGuestRegistrationCards(list); }
    catch(e){host.innerHTML=`<div class="pzt-empty">${esc(e.message)}</div><button type="button" class="pzt-btn alt" data-pzt-guest-refresh>↻ Thử lại</button>`;}
  }
  function guestAthleteProfileMarkup(result,details=[]) {
    if(!result?.ok || !result.profile){
      const message=result?.error||'Chưa tải được hồ sơ vận động viên.';
      return `<section class="pzt-card"><div class="pzt-row"><b>👤 Hồ sơ VĐV của tôi</b><span class="pzt-chip">PEAKZONE</span></div><p class="pzt-muted mt-2">${esc(message)}</p></section>`;
    }
    const p=result.profile;
    const fmtRating=v=>v===null||v===undefined||v===''||!Number.isFinite(Number(v))?'Chưa có':Number(v).toFixed(2);
    const ownRegs=details.flatMap(d=>(d.registrations||[]).filter(r=>r.is_mine).map(r=>({tournament:d.tournament,category:(d.categories||[]).find(c=>c.id===r.category_id),registration:r,detail:d})));
    const pending=ownRegs.filter(x=>x.registration.status==='pending').length;
    const approved=ownRegs.filter(x=>x.registration.status==='approved').length;
    const rejected=ownRegs.filter(x=>x.registration.status==='rejected').length;
    const cancelled=ownRegs.filter(x=>x.registration.status==='cancelled').length;
    const ownIds=new Set(ownRegs.map(x=>x.registration.id));
    let played=0,wins=0,losses=0;
    details.forEach(d=>(d.matches||[]).forEach(m=>{
      if(!['completed','forfeit'].includes(m.status)||!m.winner_registration_id)return;
      const mine=ownIds.has(m.team_a_registration_id)?m.team_a_registration_id:(ownIds.has(m.team_b_registration_id)?m.team_b_registration_id:null);
      if(!mine)return;
      played++;if(m.winner_registration_id===mine)wins++;else losses++;
    }));
    const score=(value,label,useGenderDefault=false)=>{const fallback=useGenderDefault&&value==null?p.default_rating:null;const actual=value!==null&&value!==undefined&&value!=='';return `<div class="pzt-card"><small class="pzt-muted">${label}</small><b class="block text-xl text-lime-200 mt-1">${actual?fmtRating(value):(fallback!=null?Number(fallback).toFixed(2)+'*':'Chưa có')}</b></div>`;};
    const avatar=p.avatar_url?`<img src="${esc(p.avatar_url)}" alt="Ảnh đại diện ${esc(p.display_name)}" style="width:58px;height:58px;object-fit:cover;border-radius:50%;border:2px solid #9acb54">`:`<span style="width:58px;height:58px;display:grid;place-items:center;border-radius:50%;background:#263b51;color:#d5ff94;font-size:22px;font-weight:900">${esc(String(p.display_name||'V').trim().slice(0,1).toUpperCase())}</span>`;
    const defaultNote=(p.dupr_general==null&&p.dupr_singles==null&&p.dupr_doubles==null&&p.default_rating!=null)?`<p class="pzt-muted mt-2">Hồ sơ chưa có điểm DUPR thực tế. Dấu * là mốc tham khảo theo giới tính (${Number(p.default_rating).toFixed(2)}), không phải điểm DUPR đã xác minh.</p>`:'';
    const ratingNote=(p.dupr_general!=null||p.dupr_singles!=null||p.dupr_doubles!=null)?'<p class="pzt-muted mt-2">Điểm được lấy từ hồ sơ PEAKZONE đã đồng bộ. PEAKZONE không kết nối trực tiếp để xác minh tài khoản DUPR.</p>':'';
    const registrations=ownRegs.length?`<details class="mt-3"><summary class="font-bold cursor-pointer">Lịch sử đăng ký giải (${ownRegs.length})</summary><div class="pzt-list mt-2">${ownRegs.map(x=>`<div class="pzt-team"><div><b>${esc(x.tournament?.name||'Giải đấu')}</b><small>${esc(x.category?.label||'Nội dung thi đấu')} · ${esc({pending:'Chờ chủ sân duyệt',approved:'Đã xác nhận',rejected:'Đã từ chối',cancelled:'Đã hủy'}[x.registration.status]||x.registration.status)}</small></div><span class="pzt-chip">${esc(statusLabels[x.tournament?.status]||x.tournament?.status||'')}</span></div>`).join('')}</div></details>`:'<p class="pzt-muted mt-3">Bạn chưa đăng ký nội dung thi đấu nào trong các giải công khai.</p>';
    const claimCandidates=result.claim_candidates||[];
    const linkedProfiles=result.linked_manual_profiles||[];
    const claimPanel=claimCandidates.length?`<section class="pzt-card space-y-2"><b>Hồ sơ giải đấu có thể thuộc về bạn</b><p class="pzt-muted">Các hồ sơ khớp với số điện thoại đã xác thực trong tài khoản PEAKZONE. Chỉ nhận hồ sơ nếu đúng là của bạn.</p>${claimCandidates.map(a=>`<div class="pzt-team"><div><b>${esc(a.display_name)}</b><small>DUPR đơn ${Number(a.dupr_singles||2).toFixed(2)} · DUPR đôi ${Number(a.dupr_doubles||2).toFixed(2)}</small></div><button type="button" class="pzt-btn" data-pzt-claim-athlete="${esc(a.id)}" data-pzt-claim-name="${esc(a.display_name)}">Nhận lịch sử</button></div>`).join('')}</section>`:'';
    const linkedPanel=linkedProfiles.length?`<details class="pzt-card mt-3"><summary class="font-bold cursor-pointer">Hồ sơ giải đấu đã liên kết (${linkedProfiles.length})</summary><div class="pzt-list mt-2">${linkedProfiles.map(a=>`<div class="pzt-team"><div><b>${esc(a.display_name)}</b><small>Đơn ${Number(a.dupr_singles||2).toFixed(2)} · Đôi ${Number(a.dupr_doubles||2).toFixed(2)} · ${Number(a.dupr_singles_matches||0)+Number(a.dupr_doubles_matches||0)} lượt tính điểm</small></div><span class="pzt-chip">Đã liên kết</span></div>`).join('')}</div><p class="pzt-muted mt-2">Lịch sử cũ được giữ nguyên; điểm hiện tại của tài khoản không bị ghi đè tự động.</p></details>`:'';
    return `<section class="pzt-card space-y-3"><div class="pzt-row"><div><h3 class="font-extrabold text-lg">👤 Hồ sơ VĐV của tôi</h3><p class="pzt-muted">Thông tin cá nhân và thành tích tại các giải đấu PEAKZONE.</p></div><span class="pzt-chip">Hồ sơ của bạn</span></div><div class="pzt-row" style="justify-content:flex-start">${avatar}<div><b class="text-base">${window.PZVerifiedPhoneHtml({name:p.display_name||'Vận động viên',profile_id:p.id})}</b><p class="pzt-muted">${esc(p.gender_label||'Chưa cập nhật giới tính')} · Mã hồ sơ ${esc(String(p.id||'').slice(0,8).toUpperCase())}</p></div></div><div class="pzt-grid">${score(p.dupr_general,'DUPR tổng quát')}${score(p.dupr_singles,'DUPR đơn',true)}${score(p.dupr_doubles,'DUPR đôi',true)}</div>${defaultNote}${ratingNote}<div class="pzt-grid"><div class="pzt-card"><small class="pzt-muted">Nội dung đã đăng ký</small><b class="block text-lg mt-1">${ownRegs.length}</b></div><div class="pzt-card"><small class="pzt-muted">Chờ duyệt / Đã duyệt</small><b class="block text-lg mt-1">${pending} / ${approved}</b></div><div class="pzt-card"><small class="pzt-muted">Trận đã đấu</small><b class="block text-lg mt-1">${played}</b></div><div class="pzt-card"><small class="pzt-muted">Thắng / Thua</small><b class="block text-lg mt-1">${wins} / ${losses}</b></div></div>${rejected||cancelled?`<p class="pzt-muted">Đã từ chối: ${rejected} · Đã hủy: ${cancelled}</p>`:''}${registrations}${claimPanel}${linkedPanel}</section>`;
  }
  function guestTournamentDashboardCard(detail) {
    const t=detail.tournament;
    const tab=guestDashboardTabs[t.id]||'overview';
    const categories=(detail.categories||[]);
    let content='';
    if(tab==='overview'){
      const approved=(detail.registrations||[]).filter(r=>r.status==='approved').length;
      const played=(detail.matches||[]).filter(m=>['completed','forfeit'].includes(m.status)).length;
      content=`<section class="pzt-card space-y-2">${t.cover_url?`<img src="${esc(t.cover_url)}" alt="Ảnh bìa ${esc(t.name)}" class="w-full max-h-56 object-cover rounded-xl">`:''}<div class="pzt-row"><b>${esc(t.name)}</b><span class="pzt-chip">${esc(statusLabels[t.status]||t.status)}</span></div><p class="pzt-muted">${date(t.starts_at)} · ${esc(t.venue||'Chưa công bố địa điểm')}</p><p class="text-sm text-slate-300 whitespace-pre-line">${esc(t.description||'')}</p><div class="pzt-grid"><div class="pzt-card"><small class="pzt-muted">Nội dung</small><b class="text-xl">${categories.length}</b></div><div class="pzt-card"><small class="pzt-muted">VĐV/đội đã duyệt</small><b class="text-xl">${approved}</b></div><div class="pzt-card"><small class="pzt-muted">Trận đã có kết quả</small><b class="text-xl">${played}</b></div></div><div class="pzt-muted">Các bảng, lịch, kết quả và sơ đồ được đồng bộ tự động từ máy chủ.</div></section>`;
    }
    if(tab==='athletes')content=categories.map(cat=>`<section class="pzt-card"><h4 class="font-bold">${esc(cat.label)}</h4>${athleteProfileMarkup(detail,cat)}<div class="pzt-list mt-3">${(detail.registrations||[]).filter(r=>r.category_id===cat.id&&r.status==='approved').map(registrationCard).join('')||'<p class="pzt-muted">Chưa có vận động viên được xác nhận.</p>'}</div></section>`).join('');
    if(tab==='groups')content=categories.map(cat=>`<section class="pzt-card"><h4 class="font-bold mb-2">${esc(cat.label)}</h4>${groupMarkup(detail,cat)}</section>`).join('');
    if(tab==='schedule')content=categories.map(cat=>`<section class="pzt-card"><h4 class="font-bold mb-2">${esc(cat.label)}</h4><div class="pzt-list">${matchesMarkup(detail,cat,false,'schedule')}</div></section>`).join('');
    if(tab==='results')content=categories.map(cat=>`<section class="pzt-card"><h4 class="font-bold mb-2">${esc(cat.label)}</h4><div class="pzt-list">${matchesMarkup(detail,cat,false,'results')}</div></section>`).join('');
    if(tab==='bracket')content=categories.map(cat=>`<section class="pzt-card"><h4 class="font-bold mb-2">${esc(cat.label)}</h4>${knockoutMarkup(detail,cat,false)}</section>`).join('');
    const tabs=[['overview','Tổng quan'],['athletes','Vận động viên'],['groups','Bảng đấu'],['schedule','Lịch thi đấu'],['results','Kết quả'],['bracket','Sơ đồ đấu']];
    return `<article class="pzt-card space-y-3"><div class="pzt-row"><div><h3 class="font-extrabold text-lg">${esc(t.name)}</h3><p class="pzt-muted">${date(t.starts_at)} · ${esc(t.venue||'Vân Trì')}</p></div><span class="pzt-chip">${esc(statusLabels[t.status]||t.status)}</span></div><nav class="pzt-stage-tabs">${tabs.map(([key,label])=>`<button type="button" class="pzt-chip ${tab===key?'active':''}" data-pzt-guest-dashboard-tab="${esc(t.id)}" data-pzt-guest-dashboard-value="${key}">${label}</button>`).join('')}</nav>${content}<div class="pzt-row"><button class="pzt-btn alt" type="button" data-pzt-detail="${esc(t.id)}">Mở trang giải đầy đủ</button><span class="pzt-muted">Tự đồng bộ khi mở mục Giải đấu</span></div></article>`;
  }
  function renderGuestDashboardCards(host) {
    if(!host)return;
    const validDetails=dashboardDetailsCache.filter(d=>!d.error);
    host.innerHTML=guestAthleteProfileMarkup(dashboardProfileCache,validDetails)+dashboardDetailsCache.map(d=>d.error?`<article class="pzt-card"><b>${esc(d.tournament?.name||'Giải đấu')}</b><p class="pzt-muted">Không tải được dữ liệu thi đấu: ${esc(d.error)}</p></article>`:guestTournamentDashboardCard(d)).join('');
    dashboardCache=host.innerHTML;dashboardCacheAt=Date.now();
  }
  let dashboardCache=null, dashboardCacheAt=0, dashboardLoadToken=0;
  async function renderGuestTournamentSection(force=false) {
    const host=$('pztGuestTournamentDashboard');
    if(!host || ownerMode()) return;
    bindGuestHost(host);
    if(!force && dashboardCache && Date.now()-dashboardCacheAt<3000){host.innerHTML=dashboardCache;return;}
    host.innerHTML='<div class="pzt-empty">Đang đồng bộ giải đấu, bảng, lịch và kết quả...</div>';
    const token=++dashboardLoadToken;
    try {
      const [list,profileResult]=await Promise.all([fetchPublicList(),api('my_profile').catch(e=>({ok:false,error:e.message}))]);
      if(!host.isConnected || token!==dashboardLoadToken)return;
      dashboardProfileCache=profileResult;
      if(!list.length){dashboardDetailsCache=[];host.innerHTML=guestAthleteProfileMarkup(profileResult,[])+'<div class="pzt-empty">Chưa có giải đấu được công khai. Khi chủ sân mở đăng ký, thông tin giải sẽ tự hiển thị tại đây.</div>';dashboardCache=host.innerHTML;dashboardCacheAt=Date.now();return;}
      const details=await Promise.all(list.map(async t=>{try{const r=await api('detail',{tournament_id:t.id});return r.detail;}catch(e){return {tournament:t,categories:t.categories||[],error:e.message};}}));
      if(!host.isConnected || token!==dashboardLoadToken)return;
      dashboardDetailsCache=details;
      renderGuestDashboardCards(host);
    } catch(e){if(host.isConnected)host.innerHTML=`<div class="pzt-empty">${esc(e.message)}</div><button type="button" class="pzt-btn alt" data-pzt-dashboard-refresh>↻ Thử lại</button>`;}
  }
  async function fetchPublicList() {
    const res=await api('list'); publicListCache=res.tournaments||[]; publicListCacheAt=Date.now();
    if(isOpen && !currentId)renderPublicList(publicListCache);
    return publicListCache;
  }
  async function openPublic(force=false) {
    open();
    // Show the last known list instantly, but always fetch a fresh server snapshot
    // whenever the tournament entry point is opened. A live tournament must not
    // require the guest to press a separate refresh button to see owner changes.
    if(publicListCache) renderPublicList(publicListCache);
    else setBody('<div class="pzt-empty">Đang tải giải đấu...</div>');
    try {
      const fresh=await fetchPublicList();
      if(isOpen && !currentId) renderPublicList(fresh);
    } catch(e) {
      if(!publicListCache) setBody(`<div class="pzt-empty">${esc(e.message)}</div><button type="button" class="pzt-btn alt" data-pzt-refresh>↻ Thử kết nối lại</button>`);
      else console.warn('[PEAKZONE tournaments refresh; cached list retained]',e);
    }
  }
  function teamName(r) { return r?.team_name || r?.player_one?.display_name || r?.manual_player_one_name || 'Chưa xác định'; }
  function playerDisplayName(reg,slot='player_one') {
    const manual=slot==='player_one'?reg?.manual_player_one_name:reg?.manual_player_two_name;
    return reg?.[slot]?.display_name || manual || '';
  }
  function playerRating(reg,slot='player_one') {
    const key=slot==='player_one'?'manual_player_one_dupr':'manual_player_two_dupr';
    const snap=reg?.dupr_snapshot?.[slot] || reg?.dupr_at_registration?.[slot] || {};
    const manual=reg?.[key];
    const profile=reg?.[slot]||{};
    const singles=profile.dupr_singles!==undefined&&profile.dupr_singles!==null?Number(profile.dupr_singles):(snap.singles==null?null:Number(snap.singles));
    const doubles=profile.dupr_doubles!==undefined&&profile.dupr_doubles!==null?Number(profile.dupr_doubles):(snap.doubles==null?null:Number(snap.doubles));
    const modeValue=reg?.dupr_mode==='singles'?singles:doubles;
    const selected=modeValue!==null&&modeValue!==undefined?modeValue:(snap.selected!==undefined&&snap.selected!==null?snap.selected:(manual!==undefined&&manual!==null?manual:null));
    const source=reg?.registration_source==='manual'
      ? (reg?.dupr_mode==='singles'?profile.dupr_singles_source:profile.dupr_doubles_source) || snap.source || 'manual_import'
      : snap.source || 'peakzone_profile';
    return {selected:selected==null?null:Number(selected),singles,doubles,gender:profile.gender||snap.gender||reg?.[slot==='player_one'?'manual_player_one_gender':'manual_player_two_gender']||'',source,defaultApplied:source==='baseline_2.000'||!!snap.default_applied};
  }
  function duprText(reg) {
    const ratings=[playerRating(reg,'player_one'),playerRating(reg,'player_two')].filter((x,i)=>i===0||playerDisplayName(reg,'player_two'));
    return ratings.map(x=>x.selected==null?'':(x.defaultApplied?`Nền ${x.selected.toFixed(2)}`:`DUPR ${x.selected.toFixed(2)}`)).filter(Boolean).join(' · ')||'Chưa có DUPR trong hồ sơ';
  }
  function athleteProfileMarkup(detail,cat) {
    const regs=(detail.registrations||[]).filter(r=>r.category_id===cat.id&&r.status==='approved');
    if(!regs.length)return '<div class="pzt-empty">Chưa có hồ sơ vận động viên được xác nhận.</div>';
    const athletes=regs.flatMap(r=>['player_one','player_two'].filter(slot=>slot==='player_one'||r.player_two||r.manual_player_two_name).map(slot=>({reg:r,slot,name:playerDisplayName(r,slot),rating:playerRating(r,slot)}))).filter(x=>x.name);
    const rated=athletes.filter(x=>x.rating.selected!==null&&!x.rating.defaultApplied&&x.rating.source!=='not_found').map(x=>x.rating.selected).filter(Number.isFinite);
    const avg=rated.length?(rated.reduce((a,b)=>a+b,0)/rated.length):null;
    const min=rated.length?Math.min(...rated):null,max=rated.length?Math.max(...rated):null;
    const athleteCard=(reg,slot)=>{
      const profile=reg?.[slot]||{},name=playerDisplayName(reg,slot);if(!name)return '';
      const rating=playerRating(reg,slot),ratingLabel=rating.selected==null?'Chưa có DUPR':(rating.defaultApplied?`Điểm nền ${rating.selected.toFixed(2)}`:`DUPR ${rating.selected.toFixed(2)}`);
      const formatRatings=[rating.singles==null?'':`Đơn ${rating.singles.toFixed(2)}`,rating.doubles==null?'':`Đôi ${rating.doubles.toFixed(2)}`].filter(Boolean).join(' · ');
      const groupEntry=(detail.group_entries||[]).find(entry=>entry.registration_id===reg.id),group=(detail.groups||[]).find(item=>item.id===groupEntry?.group_id);
      const source=rating.source==='organizer_entered'?'Điểm do chủ sân nhập (chưa xác minh)':rating.source==='peakzone_engine'?'Hồ sơ giải đấu · PEAKZONE DUPR':rating.source==='manual_import'?(rating.selected==null?'Chưa nhập DUPR':'Điểm do chủ sân nhập (chưa xác minh)'):(rating.defaultApplied?'Điểm nền PEAKZONE 2.000':(rating.source==='not_found'?'Chưa có điểm trong hồ sơ':(profile.is_tournament_only?'Hồ sơ giải đấu':'Hồ sơ PEAKZONE')));
      return `<div class="pzt-team"><div class="flex items-center gap-3">${profile.avatar_url?`<img src="${esc(profile.avatar_url)}" alt="" style="width:42px;height:42px;object-fit:cover;border-radius:50%;border:1px solid #52677e">`:`<span style="width:42px;height:42px;display:grid;place-items:center;border-radius:50%;background:#263b51;color:#c9f38c;font-weight:900">${esc(name.slice(0,1).toUpperCase())}</span>`}<div><b>${window.PZVerifiedPhoneHtml({name,profile_id:profile.id})}</b><small>${esc(reg.team_name||'Vận động viên')} · ${slot==='player_one'?'VĐV 1':'VĐV 2'}</small><small class="text-lime-200">${ratingLabel}${formatRatings?` · ${esc(formatRatings)}`:''}</small><small>${esc(source)}${rating.gender?` · ${esc(rating.gender)}`:''}${group?` · Bảng ${esc(group.label)}`:''}</small></div></div></div>`;
    };
    const ratingSummary=rated.length?`<div class="pzt-grid mt-3"><div class="pzt-card"><small class="pzt-muted">DUPR trung bình</small><b class="text-lime-200 text-lg">${avg.toFixed(2)}</b></div><div class="pzt-card"><small class="pzt-muted">Khoảng điểm</small><b class="text-lg">${min.toFixed(2)} – ${max.toFixed(2)}</b></div><div class="pzt-card"><small class="pzt-muted">Có điểm DUPR</small><b class="text-lg">${rated.length}/${athletes.length} VĐV</b></div></div>`:'<div class="pzt-empty mt-3">Chưa có điểm DUPR để thống kê. Chủ sân có thể nhập điểm trong danh sách hoặc chờ hồ sơ PEAKZONE được cập nhật.</div>';
    return `<details class="pzt-card" open><summary class="font-bold cursor-pointer">👤 Hồ sơ vận động viên & điểm DUPR (${athletes.length} VĐV)</summary><p class="pzt-muted mt-2">Điểm hiển thị theo snapshot của giải. Điểm chủ sân nhập là dữ liệu khai báo, chưa được xác minh từ DUPR; mốc tham khảo theo giới tính không được tính vào thống kê DUPR trung bình.</p>${ratingSummary}<div class="pzt-list mt-3">${regs.map(r=>`${athleteCard(r,'player_one')}${r.player_two||r.manual_player_two_name?athleteCard(r,'player_two'):''}`).join('')}</div></details>`;
  }
  function standingsFor(detail, group) {
    const regs=new Map((detail.registrations||[]).map(r=>[r.id,r]));
    const entries=(detail.group_entries||[]).filter(e=>e.group_id===group.id);
    const rows=entries.map(e=>({id:e.registration_id,seed:e.seed_no,r:regs.get(e.registration_id),played:0,wins:0,losses:0,points:0,for:0,against:0,diff:0}));
    const map=new Map(rows.map(r=>[r.id,r]));
    (detail.matches||[]).filter(m=>m.stage==='group'&&m.group_id===group.id&&['completed','forfeit'].includes(m.status)&&m.winner_registration_id).forEach(m=>{const a=map.get(m.team_a_registration_id),b=map.get(m.team_b_registration_id);if(!a||!b)return;a.played++;b.played++;a.for+=Number(m.score_a||0);a.against+=Number(m.score_b||0);b.for+=Number(m.score_b||0);b.against+=Number(m.score_a||0);if(m.winner_registration_id===a.id){a.wins++;b.losses++;a.points+=2;}else{b.wins++;a.losses++;b.points+=2;}});
    rows.forEach(x=>x.diff=x.for-x.against);rows.sort((a,b)=>b.points-a.points||b.wins-a.wins||b.diff-a.diff||b.for-a.for||a.seed-b.seed);return rows;
  }
  function registrationActions(detail, cat) {
    const ownRegistration=(detail.registrations||[]).find(r=>r.category_id===cat.id&&r.is_mine);
    if(ownerMode())return '<div class="pzt-register-note">Bạn đang dùng tài khoản Chủ sân. Để đăng ký với tư cách vận động viên, hãy đăng nhập bằng tài khoản người chơi PEAKZONE.</div>';
    if(ownRegistration&&['pending','approved'].includes(ownRegistration.status))return `<div class="pzt-register-state"><b>Đăng ký của bạn: ${esc({pending:'Chờ chủ sân duyệt',approved:'Đã xác nhận'}[ownRegistration.status])}</b>${ownRegistration.status==='pending'&&!cat.registration_locked?` <button class="pzt-btn warn" data-pzt-cancel-reg="${esc(ownRegistration.id)}">Hủy đăng ký</button>`:''}</div>`;
    if(detail.tournament.status!=='registration_open'||cat.registration_locked)return `<div class="pzt-muted">${ownRegistration?`Đăng ký trước: ${esc({rejected:'Đã bị từ chối',cancelled:'Đã hủy'}[ownRegistration.status]||ownRegistration.status)} · `:''}Đăng ký hiện chưa mở hoặc đã khóa.</div>`;
    const isDouble=cat.code.endsWith('_doubles');
    const previous=ownRegistration?`<div class="pzt-muted">Đăng ký trước của bạn: ${esc({rejected:'Đã bị từ chối',cancelled:'Đã hủy'}[ownRegistration.status]||ownRegistration.status)}. Bạn có thể đăng ký lại.</div>`:'';
    const noPartners=isDouble&&!partnerRows.length;
    return `${previous}<form class="pzt-register-form pzt-card" data-pzt-register="${esc(cat.id)}"><div class="pzt-row"><b class="text-base">Đăng ký ${esc(cat.label)}</b><span class="pzt-chip">ĐANG MỞ</span></div>${isDouble?`<label class="pzt-field">Chọn đồng đội<select name="partner_profile_id" required ${noPartners?'disabled':''}><option value="">${noPartners?'Chưa có thành viên để chọn':'Chọn thành viên PEAKZONE'}</option>${partnerRows.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('')}</select></label>${noPartners?'<p class="pzt-muted">Chưa có hồ sơ người chơi khác trong sân để ghép đôi. Hãy mời đồng đội đăng nhập PEAKZONE trước.</p>':''}`:''}<label class="pzt-field">${isDouble?'Tên đội (không bắt buộc)':'Tên vận động viên/đội (không bắt buộc)'}<input name="team_name" maxlength="120" placeholder="Tên đội hoặc tên người chơi"></label><button class="pzt-btn pzt-submit-register" type="submit" ${noPartners?'disabled':''}>✓ GỬI ĐĂNG KÝ</button></form>`;
  }
  function rosterImportMarkup(cat) {
    const doubles=String(cat.code||'').endsWith('_doubles');
    const format=doubles?'Tên VĐV 1 | DUPR 1 | Tên VĐV 2 | DUPR 2 | Bảng (tùy chọn)':'Tên VĐV | DUPR | Bảng (tùy chọn)';
    const example=doubles?'Nguyễn Văn A | 4.25 | Trần Văn B | 4.10 | A':'Nguyễn Văn A | 4.25 | A';
    const live=!!current?.tournament&&['registration_open','in_progress'].includes(current.tournament.status);
    const lateNote=live?'<p class="pzt-muted">Giải đang mở/đang thi đấu: dùng <b>Thêm người vào giải đang mở</b>. Nếu nhánh Knock-out đã khóa, VĐV mới vẫn được lưu vào danh sách bổ sung nhưng không làm thay đổi nhánh và kết quả cũ.</p>':'';
    return `<details class="pzt-card pzt-roster-import"><summary class="font-bold cursor-pointer">📋 Nhập / bổ sung danh sách vận động viên ${doubles?'(đôi)':'(đơn)'}</summary><div class="grid gap-2 mt-3"><p class="pzt-muted">Dán danh sách, chọn file .txt/.csv hoặc xuất Excel thành CSV UTF-8 rồi tải lên. Dùng dấu <b>|</b>, tab, dấu phẩy hoặc chấm phẩy để phân cột. Nếu đã có bảng sẵn, ghi tên bảng (A, B, C...) ở cột cuối; có thể ghi “Bảng A”. Nếu chưa có bảng, để trống cột cuối.</p><p class="pzt-muted">Định dạng: <b>${format}</b><br>Ví dụ: <code>${esc(example)}</code><br>Điểm DUPR có thể để trống. Hệ thống tự tạo hồ sơ vận động viên giải đấu cho người chưa có tài khoản PEAKZONE và khởi tạo điểm nền 2.000 riêng cho đơn/đôi. Hồ sơ này không tạo tài khoản đăng nhập. Điểm chủ sân nhập được ghi rõ nguồn, chưa xác minh từ DUPR.</p>${lateNote}<div class="pzt-row"><button type="button" class="pzt-btn alt" data-pzt-roster-template="${esc(cat.id)}">⬇ Tải file mẫu CSV</button><span class="pzt-muted">Tối đa 256 đội/VĐV mỗi lần bổ sung.</span></div><label class="pzt-field">Chọn file danh sách<input type="file" accept=".txt,.csv,text/plain,text/csv" data-pzt-roster-file="${esc(cat.id)}"></label><label class="pzt-field">Danh sách VĐV<textarea rows="6" spellcheck="false" data-pzt-roster-text="${esc(cat.id)}" placeholder="${esc(example)}"></textarea></label><div class="pzt-row"><span class="pzt-muted">Danh sách nhập ban đầu dùng khi chưa có lịch/kết quả. Bổ sung người trong giải đang mở sẽ giữ nguyên các trận và kết quả đã có.</span><div class="pzt-match-actions"><button type="button" class="pzt-btn" data-pzt-import-roster="${esc(cat.id)}">＋ Nhập ban đầu</button>${live?`<button type="button" class="pzt-btn alt" data-pzt-append-roster="${esc(cat.id)}">＋ Thêm người vào giải đang mở</button>`:''}</div></div></div></details>`;
  }
  function parseRosterText(text, categoryCode) {
    const doubles=String(categoryCode||'').endsWith('_doubles');
    const rows=[];
    const lines=String(text||'').replace(/^\uFEFF/,'').split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
    for(let i=0;i<lines.length;i++){
      const line=lines[i];
      const delimiter=line.includes('|')?'|':(line.includes('\t')?'\t':(line.includes(';')?';':','));
      const cells=line.split(delimiter).map(x=>x.trim().replace(/^\"|\"$/g,''));
      if(i===0 && /^(vđv(?:\s*\d+)?|vận động viên(?:\s*\d+)?|van dong vien(?:\s*\d+)?|tên vđv(?:\s*\d+)?|ten vdv(?:\s*\d+)?|họ và tên|ho va ten|họ tên|ho ten|tên|ten|player(?:\s*\d+)?|name(?:\s*\d+)?|athlete(?:\s*\d+)?|dupr|bảng|bang)$/i.test(cells[0]||''))continue;
      let item;
      if(doubles){
        if(cells.length<3)throw new Error(`Dòng ${i+1}: nội dung đôi cần tên hai VĐV; định dạng: tên 1 | DUPR 1 | tên 2 | DUPR 2 | bảng.`);
        const fourth=cells[3]||'';
        const groupInFourth=cells.length===4&&fourth&&!/^\d+(?:[.,]\d+)?$/.test(fourth);
        item={name:cells[0],dupr:cells[1]||null,partner_name:cells[2],partner_dupr:groupInFourth?null:(fourth||null),group_label:groupInFourth?fourth:(cells[4]||'')};
      }else{
        if(cells.length<1)continue;
        const second=cells[1]||'';
        const groupInSecond=cells.length===2&&second&&!/^\d+(?:[.,]\d+)?$/.test(second);
        item={name:cells[0],dupr:groupInSecond?null:(second||null),group_label:groupInSecond?second:(cells[2]||'')};
      }
      const cleanRating=v=>{if(v==null||v==='')return null;const n=Number(String(v).replace(',','.'));if(!Number.isFinite(n)||n<2||n>8)throw new Error(`Dòng ${i+1}: DUPR phải nằm trong khoảng 2.00–8.00.`);return Number(n.toFixed(2));};
      item.dupr=cleanRating(item.dupr);if(doubles)item.partner_dupr=cleanRating(item.partner_dupr);
      item.group_label=String(item.group_label||'').replace(/^bảng\s*/i,'').trim().toUpperCase();
      if(!item.name)throw new Error(`Dòng ${i+1}: thiếu tên vận động viên.`);
      if(doubles&&!item.partner_name)throw new Error(`Dòng ${i+1}: thiếu tên VĐV thứ hai.`);
      rows.push(item);
    }
    if(!rows.length)throw new Error('Chưa có dòng vận động viên hợp lệ để nhập.');
    if(rows.length>512)throw new Error('Tối đa 512 đội/VĐV mỗi lần nhập.');
    return rows;
  }
  function downloadRosterTemplate(category) {
    const doubles=String(category?.code||'').endsWith('_doubles');
    const rows=doubles?[
      ['Tên VĐV 1','DUPR 1','Tên VĐV 2','DUPR 2','Bảng'],
      ['Nguyễn Văn A','4.25','Trần Văn B','4.10','A'],
      ['Lê Văn C','','Phạm Văn D','','B']
    ]:[
      ['Tên VĐV','DUPR','Bảng'],
      ['Nguyễn Văn A','4.25','A'],
      ['Trần Thị B','','B']
    ];
    const csv='\uFEFF'+rows.map(row=>row.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`mau-danh-sach-vdv-${category?.code||'giai-dau'}.csv`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function registrationCard(reg) {
    const playerNames=[playerDisplayName(reg,'player_one'),playerDisplayName(reg,'player_two')].filter(Boolean).join(' · ');
    const source=reg.registration_source==='manual'?'Hồ sơ VĐV giải đấu (không cần tài khoản PEAKZONE)':'Đăng ký tài khoản PEAKZONE';
    const phoneControls=ownerMode()?['player_one','player_two'].map(slot=>{
      const p=reg[slot];
      if(!p?.is_tournament_only||!p.id)return '';
      return `<div class="pzt-row mt-1"><small>${slot==='player_one'?'VĐV 1':'VĐV 2'} · ${p.phone_on_file?'Đã lưu số điện thoại':'Chưa có số điện thoại'}</small><button type="button" class="pzt-btn alt" data-pzt-athlete-phone="${esc(p.id)}" data-pzt-athlete-name="${esc(p.display_name||'VĐV')}">${p.phone_on_file?'Cập nhật SĐT':'Bổ sung SĐT'}</button></div>`;
    }).join(''):'';
    return `<div class="pzt-team"><div><b>${esc(teamName(reg))}</b><small>${esc(playerNames)}</small><small>${esc(duprText(reg))}</small><small>${esc(source)} · Trạng thái: ${esc({pending:'Chờ duyệt',approved:'Đã xác nhận',rejected:'Từ chối',cancelled:'Đã hủy'}[reg.status]||reg.status)}</small>${phoneControls}</div>${ownerMode()&&reg.status==='pending'?`<div class="grid gap-1"><button class="pzt-btn" data-pzt-decision="approved" data-pzt-reg="${esc(reg.id)}">Duyệt</button><button class="pzt-btn warn" data-pzt-decision="rejected" data-pzt-reg="${esc(reg.id)}">Từ chối</button></div>`:''}</div>`;
  }
  function participantProgressMarkup(detail) {
    if(ownerMode()) return '';
    const mine=(detail.registrations||[]).filter(r=>r.is_mine && ['pending','approved'].includes(r.status));
    if(!mine.length) return '';
    return `<section class="pzt-card space-y-3"><div><h3 class="font-extrabold text-base">📌 Trạng thái đăng ký & tiến độ giải</h3><p class="pzt-muted">Thông tin được cập nhật khi chủ sân duyệt đăng ký, khóa danh sách và công bố bảng đấu.</p></div>${mine.map(reg=>{
      const cat=(detail.categories||[]).find(c=>c.id===reg.category_id)||{};
      const groups=(detail.groups||[]).filter(g=>g.category_id===reg.category_id);
      const groupMatches=(detail.matches||[]).filter(m=>m.category_id===reg.category_id&&m.stage==='group');
      const koMatches=(detail.matches||[]).filter(m=>m.category_id===reg.category_id&&m.stage==='knockout');
      const approved=reg.status==='approved';
      const step=(ok,label,sub)=>`<div class="pzt-progress-step ${ok?'is-done':''}"><span>${ok?'✓':'•'}</span><div><b>${label}</b><small>${sub}</small></div></div>`;
      return `<div class="pzt-card space-y-2"><b>${esc(cat.label||'Nội dung thi đấu')}</b><div class="pzt-chip">${approved?'Đã xác nhận tham gia':'Chờ chủ sân duyệt'}</div><div class="pzt-progress">${step(true,'Đã gửi đăng ký',`Mã đăng ký ${esc(String(reg.id).slice(0,8))}`)}${step(approved,'Chủ sân xác nhận',approved?'Đăng ký đã được duyệt':'Đang chờ chủ sân xét duyệt')}${step(groups.length>0,'Chia bảng',groups.length?`${groups.length} bảng đã được tạo`:'Chủ sân sẽ khóa danh sách và chia bảng')}${step(groupMatches.length>0,'Lịch vòng bảng',groupMatches.length?`${groupMatches.length} trận đã được tạo`:'Lịch sẽ hiển thị sau khi chia bảng')}${step(koMatches.length>0,'Knock-out',koMatches.length?`${koMatches.length} trận trong sơ đồ Knock-out`:'Sơ đồ xuất hiện khi chủ sân tạo vòng loại trực tiếp')}</div>${groups.length||groupMatches.length||koMatches.length?'<p class="pzt-muted">Bảng đấu, lịch trận và nhánh Knock-out được xem trong mục <b>Giải đấu</b> ở thanh điều hướng.</p>':''}</div>`;
    }).join('')}</section>`;
  }
  function groupMarkup(detail, cat) { const groups=(detail.groups||[]).filter(g=>g.category_id===cat.id);if(!groups.length)return '<div class="pzt-empty">Chưa chia bảng.</div>';return groups.map(g=>{const rows=standingsFor(detail,g);const adv=Number(cat.advancers_per_group)||0;return `<div class="pzt-card"><div class="pzt-row"><b>Bảng ${esc(g.label)}</b><span class="pzt-muted">${rows.filter(x=>x.played).length}/${rows.length} đội đã thi đấu</span></div><div class="pzt-tablewrap"><table class="pzt-table"><thead><tr><th>Hạng</th><th>Đội</th><th>Trận</th><th>Thắng</th><th>Thua</th><th>Điểm</th><th>Hiệu số</th><th>DUPR</th></tr></thead><tbody>${rows.map((x,i)=>`<tr class="${adv&&i<adv?'text-lime-200 font-bold':''}"><td>${i+1}${adv&&i<adv?' ↑':''}</td><td>${esc(teamName(x.r))}</td><td>${x.played}</td><td>${x.wins}</td><td>${x.losses}</td><td>${x.points}</td><td>${x.diff>0?'+':''}${x.diff}</td><td>${esc(duprText(x.r))}</td></tr>`).join('')}</tbody></table></div></div>`;}).join(''); }
  function groupAssignmentMarkup(detail, cat) {
    const groups=(detail.groups||[]).filter(g=>g.category_id===cat.id).slice().sort((a,b)=>Number(a.order_no)-Number(b.order_no));
    if(!groups.length)return '<div class="pzt-empty">Chưa có bảng. Chủ sân có thể chọn <b>Bốc thăm tự động</b> để hệ thống chia ngẫu nhiên hoặc theo DUPR, hoặc chọn <b>Nhập bảng thủ công</b> để tự xếp từng đội vào bảng A, B, C…</div>';
    const approved=(detail.registrations||[]).filter(r=>r.category_id===cat.id&&r.status==='approved');
    if(!approved.length)return '<div class="pzt-empty">Chưa có vận động viên/đội được duyệt để đưa vào bảng.</div>';
    const entries=(detail.group_entries||[]).filter(e=>groups.some(g=>g.id===e.group_id));
    const groupByReg=new Map(entries.map(e=>[String(e.registration_id),String(e.group_id)]));
    const hasResults=(detail.matches||[]).some(m=>m.category_id===cat.id&&((m.stage==='group'&&['completed','forfeit'].includes(m.status))||(m.stage==='knockout'&&!m.is_bye&&['completed','forfeit'].includes(m.status))||m.score_a!==null&&m.score_a!==undefined||m.score_b!==null&&m.score_b!==undefined));
    const locked=!cat.registration_locked||!!cat.bracket_locked||hasResults;
    const rows=approved.map((r,i)=>{
      const current=groupByReg.get(String(r.id))||'';
      const players=[playerDisplayName(r,'player_one'),playerDisplayName(r,'player_two')].filter(Boolean).join(' · ');
      return `<label class="pzt-team pzt-group-assignment-row"><span><b>${esc(teamName(r))}</b><small>${esc(players||duprText(r))}</small></span><select data-pzt-assignment-reg="${esc(r.id)}" aria-label="Chọn bảng cho ${esc(teamName(r))}" ${locked?'disabled':''}><option value="">Chọn bảng</option>${groups.map(g=>`<option value="${esc(g.id)}" ${current===String(g.id)?'selected':''}>Bảng ${esc(g.label)}</option>`).join('')}</select></label>`;
    }).join('');
    return `<section class="pzt-card space-y-2" data-pzt-assignment-panel="${esc(cat.id)}"><div class="pzt-row"><b>📝 Nhập / điều chỉnh danh sách bảng</b><span class="pzt-muted">${entries.length}/${approved.length} đội đã xếp</span></div><p class="pzt-muted">Chọn bảng cho từng đội đã được chủ sân duyệt. Sau khi lưu, lịch vòng bảng sẽ được tạo lại theo danh sách mới; nếu đã có tỷ số hoặc đã khóa nhánh Knock-out thì không thể đổi để tránh sai kết quả.</p><div class="pzt-list">${rows}</div>${locked?`<p class="pzt-muted">${cat.bracket_locked||hasResults?'🔒 Danh sách đang khóa vì đã có kết quả hoặc sơ đồ Knock-out đã khóa.':'🔐 Hãy khóa danh sách trước khi lưu phân bảng và tạo lịch.'}</p>`:`<button type="button" class="pzt-btn" data-pzt-save-group-assignments="${esc(cat.id)}">💾 Lưu danh sách bảng & tạo lịch</button>`}</section>`;
  }
  const roundLabel = (detail, round) => {
    const count=(detail.matches||[]).filter(m=>m.stage==='knockout'&&m.round_no===round).length;
    if(count===1)return 'Chung kết';
    if(count===2)return 'Bán kết';
    if(count===4)return 'Tứ kết';
    if(count>4)return `Vòng 1/${count}`;
    return `Vòng ${count*2} đội`;
  };
  function knockoutPreviewLabel(qualifiers) {
    const n=Math.max(0,Number(qualifiers)||0);
    if(n<2)return 'Cần ít nhất 2 đội đủ điều kiện';
    let size=1;while(size<n)size*=2;
    const matches=size/2;
    const label=matches===1?'Chung kết':matches===2?'Bán kết':matches===4?'Tứ kết':`Vòng 1/${matches}`;
    const byes=size-n;
    return `${n} đội vào Knock-out · bắt đầu từ ${label}${byes?` · ${byes} suất BYE`:''}`;
  }
  function expectedQualifiers(detail, cat, format='groups') {
    const approved=(detail.registrations||[]).filter(r=>r.category_id===cat.id&&r.status==='approved').length;
    if(format==='knockout')return approved;
    const groups=(detail.groups||[]).filter(g=>g.category_id===cat.id);
    const adv=Math.max(1,Number(cat.advancers_per_group)||1);
    if(!groups.length)return Math.min(approved,Math.max(1,Number(cat.group_count)||1)*adv);
    const counts=new Map();
    for(const entry of detail.group_entries||[])counts.set(entry.group_id,(counts.get(entry.group_id)||0)+1);
    return groups.reduce((sum,g)=>sum+Math.min(adv,counts.get(g.id)||0),0);
  }
  function knockoutMarkup(detail, cat, owner=false) {
    const ms=(detail.matches||[]).filter(m=>m.category_id===cat.id&&m.stage==='knockout');
    if(!ms.length)return '<div class="pzt-empty">Chưa tạo sơ đồ Knock-out.</div>';
    const rounds=[...new Set(ms.map(m=>m.round_no))].sort((a,b)=>a-b), firstRound=rounds[0];
    const firstMatches=ms.filter(m=>m.round_no===firstRound).sort((a,b)=>a.match_no-b.match_no);
    return `<div class="pzt-rounds">${rounds.map(r=>`<div class="pzt-round"><b class="text-sm text-sky-200">${roundLabel(detail,r)}</b>${ms.filter(m=>m.round_no===r).sort((a,b)=>a.match_no-b.match_no).map(m=>{
      const swap=owner&&!cat.bracket_locked&&r===firstRound&&firstMatches.length>1
        ? `<div class="pzt-swap-panel pzt-grid mt-2" data-pzt-swap-panel><label class="pzt-field">Đổi với trận<select data-pzt-swap-target>${firstMatches.filter(x=>x.id!==m.id).map(x=>`<option value="${esc(x.id)}">Trận ${x.match_no}</option>`).join('')}</select></label><label class="pzt-field">Vị trí ở trận này<select data-pzt-swap-own-slot><option value="a">Đội 1</option><option value="b">Đội 2</option></select></label><label class="pzt-field">Vị trí ở trận kia<select data-pzt-swap-other-slot><option value="a">Đội 1</option><option value="b">Đội 2</option></select></label><button class="pzt-btn alt" type="button" data-pzt-swap="${esc(m.id)}" data-pzt-swap-cat="${esc(cat.id)}">↔ Đổi vị trí</button></div>` : '';
      return `<article class="pzt-match"><div class="pzt-muted mb-1">Trận ${m.match_no} · ${m.court_label?esc(m.court_label):'Chưa xếp sân'} · ${dateTime(m.scheduled_at)}</div><div class="pzt-side ${m.winner_registration_id===m.team_a_registration_id?'pzt-winner':''}"><span>${esc(teamName(m.team_a))}</span><b>${m.score_a??'—'}</b></div><div class="pzt-side ${m.winner_registration_id===m.team_b_registration_id?'pzt-winner':''}"><span>${esc(teamName(m.team_b))}</span><b>${m.score_b??'—'}</b></div><div class="pzt-muted mt-1">${esc(m.status==='completed'?'Đã xác nhận':m.status==='forfeit'?'Bỏ cuộc':m.status==='postponed'?'Hoãn':m.status==='cancelled'?'Đã hủy':'Chưa đấu')}</div>${swap}</article>`;
    }).join('')}</div>`).join('')}</div>`;
  }
  function participantDprLine(reg) {
    if(!reg)return '<span class="pzt-muted">Chưa có VĐV</span>';
    return ['player_one','player_two'].filter(slot=>slot==='player_one'||reg.player_two||reg.manual_player_two_name).map(slot=>{
      const name=playerDisplayName(reg,slot);if(!name)return '';
      const rating=playerRating(reg,slot);
      const value=rating.selected==null?'Chưa có điểm':`${rating.defaultApplied?'Nền':'DUPR'} ${rating.selected.toFixed(2)}`;
      return `<span class="pzt-chip">${window.PZVerifiedPhoneHtml({name,profile_id:reg[slot]?.id})} · ${esc(value)}</span>`;
    }).filter(Boolean).join(' ');
  }
  function duprEventMarkup(match) {
    const event=match.dupr_event;
    if(!event)return '<span class="pzt-chip pzt-dupr-skipped">DUPR chưa xử lý</span>';
    if(event.status==='applied')return `<span class="pzt-chip pzt-dupr-applied">✓ DUPR đã cập nhật · ${esc(event.mode==='singles'?'Đơn':'Đôi')}</span>`;
    if(event.status==='skipped_unlinked')return `<span class="pzt-chip pzt-dupr-skipped">DUPR chưa tính: ${esc(event.skip_reason||'Thiếu hồ sơ liên kết')}</span>`;
    return '<span class="pzt-chip pzt-dupr-reversed">DUPR đã hoàn tác</span>';
  }
  function matchesMarkup(detail, cat, owner, view='all') {
    let ms=(detail.matches||[]).filter(m=>m.category_id===cat.id);
    if(view==='results'&&!owner)ms=ms.filter(m=>['completed','forfeit'].includes(m.status));
    if(view==='schedule')ms=ms.filter(m=>!['completed','forfeit'].includes(m.status));
    if(!ms.length)return `<div class="pzt-empty">${view==='results'?'Chưa có kết quả trận đã xác nhận.':view==='schedule'?'Chưa có trận sắp đấu. Hãy chia bảng để tạo lịch vòng bảng.':'Chưa có lịch trận. Hãy chia bảng để tự tạo lịch vòng bảng.'}</div>`;
    return ms.map(m=>{
      const stageLabel=m.stage==='group'?`Vòng bảng · ${esc((detail.groups||[]).find(g=>g.id===m.group_id)?.label||'')}`:`Knock-out · ${roundLabel(detail,m.round_no)}`;
      const statusLabel=m._optimistic?'Đang đồng bộ…':m.status==='completed'?'Đã xác nhận':m.status==='forfeit'?'Bỏ cuộc':m.status==='postponed'?'Hoãn':m.status==='cancelled'?'Đã hủy':'Chưa đấu';
      const base=`<article class="pzt-card"><div class="pzt-row"><div><b>${stageLabel}</b><div class="pzt-muted">Trận ${m.match_no} · ${dateTime(m.scheduled_at)} · ${esc(m.court_label||'Chưa xếp sân')}</div></div><span class="pzt-chip">${statusLabel}</span></div><div class="pzt-row"><b>${esc(teamName(m.team_a))} <span class="text-slate-400">vs</span> ${esc(teamName(m.team_b))}</b><b class="text-lime-200">${m.score_a??'—'} : ${m.score_b??'—'}</b></div><div class="grid gap-1 mt-2"><div class="pzt-chips">${participantDprLine(m.team_a)}</div><div class="pzt-chips">${participantDprLine(m.team_b)}</div></div>`;
      if(!owner){
        const eventLine=['completed','forfeit'].includes(m.status)?`<div class="mt-2">${duprEventMarkup(m)}</div>`:'';
        return `${base}${eventLine}</article>`;
      }
      if(view==='schedule'){
        const disabled=['completed','forfeit'].includes(m.status);
        return `${base}<form class="pzt-grid mt-2" data-pzt-schedule="${esc(m.id)}"><label class="pzt-field">Sân thi đấu<input name="court_label" value="${esc(m.court_label||'')}" placeholder="Sân 1" ${disabled?'disabled':''}></label><label class="pzt-field">Giờ thi đấu<input name="scheduled_at" type="datetime-local" value="${m.scheduled_at?esc(new Date(m.scheduled_at).toISOString().slice(0,16)):''}" ${disabled?'disabled':''}></label>${disabled?'<p class="pzt-muted">Trận đã có kết quả; lịch thi đấu được khóa.</p>':'<button class="pzt-btn" type="submit">Lưu lịch trận</button>'}</form><div class="pzt-match-actions mt-2"><button class="pzt-btn alt" type="button" data-pzt-match-status="postponed" data-pzt-match-id="${esc(m.id)}" ${disabled?'disabled':''}>Hoãn trận</button><button class="pzt-btn warn" type="button" data-pzt-match-status="cancelled" data-pzt-match-id="${esc(m.id)}" ${disabled?'disabled':''}>Hủy trận</button></div></article>`;
      }
      const resultForm=!['completed','forfeit'].includes(m.status)?`<form class="pzt-grid mt-2" data-pzt-match-result="${esc(m.id)}"><label class="pzt-field">Tỷ số đội 1<input name="score_a" type="number" min="0" max="99" required></label><label class="pzt-field">Tỷ số đội 2<input name="score_b" type="number" min="0" max="99" required></label><label class="pzt-field" style="grid-column:1/-1">Ghi chú kết quả<input name="note" maxlength="500" placeholder="Tùy chọn"></label><button class="pzt-btn" type="submit">✓ Xác nhận kết quả & cập nhật DUPR</button></form>`:'';
      const revert=(m.dupr_event&&m.dupr_event.status!=='reversed')||m.status==='forfeit'?`<button class="pzt-btn warn" type="button" data-pzt-revert-result="${esc(m.id)}">↶ Hoàn tác kết quả${m.status==='forfeit'?'':' & DUPR'}</button>`:'';
      const forfeits=!['completed','forfeit'].includes(m.status)?`<div class="pzt-match-actions mt-2"><button class="pzt-btn alt" type="button" data-pzt-forfeit="a" data-pzt-match-id="${esc(m.id)}">Đội 2 bỏ cuộc</button><button class="pzt-btn alt" type="button" data-pzt-forfeit="b" data-pzt-match-id="${esc(m.id)}">Đội 1 bỏ cuộc</button></div>`:'';
      const eventLine=['completed','forfeit'].includes(m.status)?`<div class="mt-2">${m.status==='forfeit'?'<span class="pzt-chip pzt-dupr-skipped">Bỏ cuộc · Không tính DUPR do không có tỷ số</span>':duprEventMarkup(m)}</div>`:'';
      const retryDupr=owner&&m.status==='completed'&&m.dupr_event?.status==='skipped_unlinked'?`<button class="pzt-btn alt mt-2" type="button" data-pzt-retry-dupr="${esc(m.id)}" data-pzt-retry-score-a="${esc(m.score_a)}" data-pzt-retry-score-b="${esc(m.score_b)}">↻ Tạo hồ sơ / tính lại DUPR</button>`:'';
      const historicNote=m.status==='completed'&&!m.dupr_event?'<p class="pzt-muted mt-2">Kết quả này chưa có sự kiện DUPR. Kết quả cũ được giữ nguyên, không tự tính lại.</p>':'';
      return `${base}${eventLine}${retryDupr}${historicNote}${resultForm}${revert}${forfeits}</article>`;
    }).join('');
  }
  function visibleTournamentGallery(items) {
    // Older category posters were once appended to the gallery. The current design
    // keeps exactly one official poster in pz_tournament_summaries.poster_path.
    return (items || []).filter(item => {
      const caption=String(item?.caption||'').trim();
      const kind=String(item?.kind||'').toLowerCase();
      const mediaPath=String(item?.media_path||item?.path||item?.url||'').split('?')[0];
      const legacyPosterName=`${caption} ${mediaPath}`;
      const isLegacyPoster=/^(poster|ảnh poster|poster kết quả)(?:\s*[·•:-]|$)/i.test(caption)
        || /(?:^|[\\/_. -])poster(?:[\\/_. -]|$)/i.test(legacyPosterName)
        || /poster[-_ ]?(?:ketqua|result|tongket)/i.test(legacyPosterName);
      return kind!=='poster' && !isLegacyPoster;
    });
  }
  function summaryMarkup(detail, hideSavedPoster=false) {
    if(!detail.summary)return '<div class="pzt-empty">Chưa có tổng kết chính thức.</div>';
    const s=detail.summary.summary||{};
    const poster=(!hideSavedPoster && detail.summary.poster_url)
      ? `<img class="pzt-poster pzt-summary-poster mt-3" src="${esc(detail.summary.poster_url)}" alt="Poster tổng kết giải hiện tại">`
      : '';
    return `<div class="pzt-card"><h3 class="font-extrabold">🏆 Tổng kết giải</h3>${(s.categories||[]).map(c=>`<div class="mt-3"><b>${esc(c.label)}</b><p class="text-lime-200">🥇 ${esc(teamName(c.champion))}</p><p>🥈 ${esc(teamName(c.runner_up))}</p><p class="pzt-muted">Chung kết: ${c.final_score?.a??'—'} : ${c.final_score?.b??'—'}</p></div>`).join('')}${poster}</div>`;
  }
  async function openDetail(id, tab='overview') {
    clearPosterPreviewForSwitch(id);currentId=id;activePublicTab=tab;setBody('<div class="pzt-empty">Đang tải chi tiết...</div>');
    try {
      const requests=[api('detail',{tournament_id:id})];
      if(!ownerMode())requests.push(api('partner_options'));
      const results=await Promise.all(requests); current=results[0].detail;
      if(!ownerMode())partnerRows=results[1]?.partners||[];
      renderDetail();
    } catch(e){setBody(`<div class="pzt-empty">${esc(e.message)}</div>`);}
  }
  function renderDetail() {
    if(!current)return;
    const d=current,t=d.tournament,owner=ownerMode();
    const tabs=[['overview','Thông tin giải'],['athletes','Vận động viên'],['groups','Bảng đấu'],['schedule','Lịch thi đấu'],['results','Kết quả'],['bracket','Sơ đồ đấu']];
    let content='';
    if(activePublicTab==='overview'){
      const counts={approved:(d.registrations||[]).filter(r=>r.status==='approved').length,played:(d.matches||[]).filter(m=>['completed','forfeit'].includes(m.status)).length};
      content=`${participantProgressMarkup(d)}<div class="pzt-card space-y-2">${t.cover_url?`<img src="${esc(t.cover_url)}" alt="Ảnh bìa giải" class="w-full max-h-64 object-cover rounded-xl">`:''}<div class="pzt-row"><h3 class="text-xl font-black">${esc(t.name)}</h3><span class="pzt-chip">${esc(statusLabels[t.status]||t.status)}</span></div><p class="text-sm text-slate-300 whitespace-pre-line">${esc(t.description||'')}</p><div class="pzt-grid"><div><div class="pzt-muted">Ngày tổ chức</div><b>${date(t.starts_at)}</b></div><div><div class="pzt-muted">Địa điểm</div><b>${esc(t.venue||'Chưa công bố')}</b></div><div><div class="pzt-muted">Hạn đăng ký</div><b>${date(t.registration_deadline)}</b></div><div><div class="pzt-muted">Lệ phí</div><b>${fmt(t.fee)}</b></div><div><div class="pzt-muted">Đã duyệt</div><b>${counts.approved}</b></div><div><div class="pzt-muted">Trận có kết quả</div><b>${counts.played}</b></div><div><div class="pzt-muted">Sức chứa</div><b>${t.capacity}</b></div><div><div class="pzt-muted">Giải thưởng</div><b>${esc(t.prize||'Chưa công bố')}</b></div></div>${t.status==='registration_open'&&!owner?'<div class="pzt-register-hero"><div><b>ĐĂNG KÝ THAM GIA GIẢI</b><small>Chọn nội dung thi đấu ở tab Vận động viên để gửi đăng ký.</small></div><button class="pzt-btn pzt-register-now" data-pzt-tab="athletes">✍ Đăng ký ngay</button></div>':''}</div><div class="pzt-grid">${(d.categories||[]).map(c=>`<div class="pzt-card"><b>${esc(c.label)}</b><p class="pzt-muted">${(d.registrations||[]).filter(r=>r.category_id===c.id&&r.status==='approved').length} VĐV/đội đã duyệt</p></div>`).join('')}</div>`;
    }
    if(activePublicTab==='athletes')content=(d.categories||[]).map(c=>`<section class="pzt-card space-y-2"><h3 class="font-extrabold">${esc(c.label)}</h3><div class="pzt-muted">${(d.registrations||[]).filter(r=>r.category_id===c.id).length} đăng ký · ${c.registration_locked?'Đã khóa danh sách':'Đang nhận đăng ký'}</div>${registrationActions(d,c)}${athleteProfileMarkup(d,c)}<div class="pzt-list mt-3">${(d.registrations||[]).filter(r=>r.category_id===c.id).map(registrationCard).join('')||'<p class="pzt-muted">Chưa có đăng ký.</p>'}</div></section>`).join('');
    if(activePublicTab==='groups')content=(d.categories||[]).map(c=>`<section class="pzt-card"><h3 class="font-extrabold mb-2">${esc(c.label)}</h3>${groupMarkup(d,c)}</section>`).join('');
    if(activePublicTab==='schedule')content=(d.categories||[]).map(c=>`<section class="pzt-card"><h3 class="font-extrabold mb-2">${esc(c.label)}</h3><div class="pzt-list">${matchesMarkup(d,c,false,'schedule')}</div></section>`).join('');
    if(activePublicTab==='results')content=(d.categories||[]).map(c=>`<section class="pzt-card"><h3 class="font-extrabold mb-2">${esc(c.label)}</h3><div class="pzt-list">${matchesMarkup(d,c,false,'results')}</div></section>`).join('')+summaryMarkup(d);
    if(activePublicTab==='bracket')content=(d.categories||[]).map(c=>`<section class="pzt-card"><h3 class="font-extrabold mb-2">${esc(c.label)}</h3>${knockoutMarkup(d,c,false)}</section>`).join('')+`<section class="pzt-card"><b>Album ảnh giải đấu</b><div class="pzt-gallery mt-3">${visibleTournamentGallery(d.gallery).map(g=>String(g.mime).startsWith('video/')?`<video src="${esc(g.url)}" controls></video>`:`<a href="${esc(g.url)}" target="_blank" rel="noopener"><img src="${esc(g.url)}" alt="${esc(g.caption||'Ảnh giải đấu')}"></a>`).join('')||'<p class="pzt-muted">Chưa có ảnh trong album.</p>'}</div></section>`;
    const ownerActions=owner?`<section class="pzt-card space-y-2"><b>Quản trị nhanh</b><button type="button" class="pzt-btn warn" data-pzt-delete-current>🗑 Xóa giải</button><form class="pzt-grid" data-pzt-update-tournament><label class="pzt-field">Tên giải<input name="name" required value="${esc(t.name)}"></label><label class="pzt-field">Ngày thi đấu<input name="starts_at" type="date" required value="${esc(t.starts_at)}"></label><label class="pzt-field">Địa điểm<input name="venue" value="${esc(t.venue||'')}"></label><label class="pzt-field">Hạn đăng ký<input name="registration_deadline" type="date" value="${esc(t.registration_deadline||'')}"></label><label class="pzt-field">Lệ phí<input name="fee" type="number" min="0" value="${Number(t.fee||0)}"></label><label class="pzt-field">Sức chứa<input name="capacity" type="number" min="2" max="512" value="${Number(t.capacity||64)}"></label><label class="pzt-field">Giải thưởng<input name="prize" value="${esc(t.prize||'')}"></label><label class="pzt-field" style="grid-column:1/-1">Mô tả<textarea name="description" rows="2">${esc(t.description||'')}</textarea></label><button class="pzt-btn" type="submit">Lưu thông tin giải</button></form><div class="pzt-match-actions"><button class="pzt-btn" data-pzt-status="registration_open">Mở đăng ký</button><button class="pzt-btn alt" data-pzt-status="registration_closed">Đóng đăng ký</button><button class="pzt-btn alt" data-pzt-status="in_progress">Bắt đầu giải</button><button class="pzt-btn warn" data-pzt-status="cancelled">Hủy giải</button></div></section>`:'';
    setBody(`<div class="pzt-row"><button class="pzt-btn alt" data-pzt-back>← Danh sách giải</button><span class="pzt-muted">${esc(statusLabels[t.status]||t.status)}</span></div><nav class="pzt-stage-tabs">${tabs.map(([key,label])=>`<button class="pzt-chip ${key===activePublicTab?'active':''}" data-pzt-tab="${key}">${label}</button>`).join('')}</nav>${content}${ownerActions}`,t.name);
  }
  function renderAdminShell(forceLoad=false) {
    const section=$('tab-tournaments');if(!section)return;
    section.innerHTML=`<div class="pzt-card space-y-3"><div class="pzt-row"><div><h2 class="text-xl font-black text-white">🏆 Quản lý giải đấu PEAKZONE</h2><p class="pzt-muted">Giải đấu mới lưu trên Supabase (pz_tournaments). Sau khi tạo, giải ở trạng thái Bản nháp nên khách chưa thấy; hãy mở Quản lý và bấm “Mở đăng ký” để công khai. Khi khách đăng ký, chủ sân duyệt, khóa danh sách và chia bảng thì vòng bảng, lịch trận và Knock-out mới có dữ liệu để hiển thị ở tab Giải đấu của khách.</p></div><button class="pzt-btn" data-pzt-admin-refresh>↻ Tải danh sách</button></div><form id="pztCreateForm" class="pzt-grid"><label class="pzt-field">Tên giải<input name="name" required maxlength="120" placeholder="Vân Trì Open 2027"></label><label class="pzt-field">Ngày tổ chức<input name="starts_at" type="date" required></label><label class="pzt-field">Hạn đăng ký<input name="registration_deadline" type="date"></label><label class="pzt-field">Địa điểm<input name="venue" value="Sân Pickleball Vân Trì"></label><label class="pzt-field">Lệ phí (đ)<input name="fee" type="number" min="0" step="1000" value="0"></label><label class="pzt-field">Sức chứa (đội/VĐV)<input name="capacity" type="number" min="2" max="512" value="64"></label><label class="pzt-field">Thể thức<select name="format"><option value="groups_knockout">Vòng bảng + Knock-out</option><option value="round_robin">Vòng tròn</option><option value="knockout">Loại trực tiếp</option></select></label><label class="pzt-field">Giải thưởng<input name="prize" maxlength="1500" placeholder="Cúp, huy chương, tiền thưởng..."></label><label class="pzt-field" style="grid-column:1/-1">Mô tả / điều lệ<textarea name="description" rows="3" maxlength="3000" placeholder="Điều lệ và thông tin giải đấu..."></textarea></label><div style="grid-column:1/-1"><b class="text-sm">Chọn nội dung thi đấu</b><div class="grid grid-cols-2 sm:grid-cols-3 gap-2 mt-2 text-xs">${Object.entries(labels).map(([k,v])=>`<label class="flex gap-2 items-center"><input type="checkbox" name="category" value="${k}"> ${v}</label>`).join('')}</div></div><div style="grid-column:1/-1" class="pzt-row"><label class="pzt-field">Số bảng mặc định<input name="group_count" type="number" min="1" max="64" value="4"></label><label class="pzt-field">Đội đi tiếp mỗi bảng<input name="advancers_per_group" type="number" min="1" max="32" value="2"></label><label class="pzt-field">Lượt vòng bảng<select name="group_rounds"><option value="single">Một lượt</option><option value="double">Hai lượt</option></select></label><label class="flex items-center gap-2 text-xs mt-5"><input type="checkbox" name="seeded_by_dupr"> Xếp hạt giống theo DUPR</label><button class="pzt-btn" type="submit">+ Tạo giải & nội dung</button></div></form></div><div class="pzt-card space-y-3"><div class="pzt-row"><b>Danh sách giải</b><span id="pztAdminCount" class="pzt-muted"></span></div><div id="pztAdminList" class="pzt-list"><div class="pzt-empty">Đang tải...</div></div></div><div id="pztAdminDetail"></div>`;
    if(!section.dataset.pztBound){section.addEventListener('submit',handleSubmit);section.addEventListener('click',handleClick);section.addEventListener('change',handleChange);section.dataset.pztBound='1';}
    loadAdminList(forceLoad).catch(e=>{const el=$('pztAdminList');if(el)el.innerHTML=`<div class="pzt-empty">${esc(e.message)}</div>`;});
  }
  function renderAdminList(rows) {
    const el=$('pztAdminList'); if(!el)return;
    const count=$('pztAdminCount'); if(count)count.textContent=rows.length+' giải';
    el.innerHTML=rows.length?rows.map(t=>`<article class="pzt-card"><div class="pzt-row"><div><b>${esc(t.name)}</b><div class="pzt-muted">${date(t.starts_at)} · ${(t.categories||[]).map(c=>esc(c.label)).join(' · ')}</div></div><span class="pzt-chip">${esc(statusLabels[t.status]||t.status)}</span><div class="pzt-chips"><button class="pzt-btn" data-pzt-admin-detail="${esc(t.id)}">Quản lý</button><button class="pzt-btn warn" data-pzt-admin-delete="${esc(t.id)}">🗑 Xóa</button></div></div></article>`).join(''):'<div class="pzt-empty">Chưa có giải. Tạo giải đầu tiên ở biểu mẫu phía trên.</div>';
  }
  async function loadAdminList(force=false) {
    const el=$('pztAdminList'); if(!el)return;
    if(adminListCache && !force){renderAdminList(adminListCache);if(Date.now()-adminListCacheAt<20000)return;}
    else if(!adminListCache)el.innerHTML='<div class="pzt-empty">Đang tải danh sách giải...</div>';
    try{const res=await api('list');adminListCache=res.tournaments||[];adminListCacheAt=Date.now();renderAdminList(adminListCache);}
    catch(e){
      console.error('[PEAKZONE owner tournament list]',e);
      const notice=`<div class="pzt-empty" data-pzt-list-error>${esc(e.message)}<div class="mt-3"><button type="button" class="pzt-btn alt" data-pzt-admin-refresh>↻ Thử kết nối lại</button></div></div>`;
      if(!adminListCache) el.innerHTML=notice;
      else if(!el.querySelector('[data-pzt-list-error]')) el.insertAdjacentHTML('afterbegin',notice);
    }
  }
  async function showAdminDetail(id) { clearPosterPreviewForSwitch(id);currentId=id;activeAdminTab='overview';try{const res=await api('detail',{tournament_id:id});current=res.detail;activePublicTab='overview';renderAdminDetail();}catch(e){say(e.message,'error');} }
  function renderAdminDetail() {
    const el=$('pztAdminDetail');if(!el||!current)return;
    const d=current,t=d.tournament;
    const hasPendingPoster=!!(pendingPoster&&pendingPoster.tournamentId===currentId);
    const adminTabs=[['overview','Tổng quan'],['athletes','Vận động viên'],['groups','Chia bảng'],['schedule','Lịch đấu'],['results','Kết quả'],['bracket','Sơ đồ']];
    const categoryCards=(renderer)=>(d.categories||[]).map(c=>`<section class="pzt-card space-y-3"><div class="pzt-row"><b>${esc(c.label)}</b><span class="pzt-chip">${(d.registrations||[]).filter(r=>r.category_id===c.id&&r.status==='approved').length} đã duyệt</span></div>${renderer(c)}</section>`).join('');
    let content='';
    if(activeAdminTab==='overview'){
      const approved=(d.registrations||[]).filter(r=>r.status==='approved').length;
      const pending=(d.registrations||[]).filter(r=>r.status==='pending').length;
      const matches=d.matches||[],done=matches.filter(m=>['completed','forfeit'].includes(m.status)).length;
      content=`<section class="pzt-card space-y-3"><div class="pzt-row"><h3 class="font-black text-lg">Tổng quan giải</h3><span class="pzt-chip">${esc(statusLabels[t.status]||t.status)}</span></div><div class="pzt-grid"><div class="pzt-card"><small class="pzt-muted">Nội dung</small><b class="text-2xl">${d.categories.length}</b></div><div class="pzt-card"><small class="pzt-muted">Đã duyệt</small><b class="text-2xl">${approved}</b></div><div class="pzt-card"><small class="pzt-muted">Chờ duyệt</small><b class="text-2xl">${pending}</b></div><div class="pzt-card"><small class="pzt-muted">Trận đã có kết quả</small><b class="text-2xl">${done}/${matches.length}</b></div></div><form class="pzt-grid pzt-card" data-pzt-update-tournament><label class="pzt-field">Tên giải<input name="name" required value="${esc(t.name)}"></label><label class="pzt-field">Ngày tổ chức<input name="starts_at" type="date" required value="${esc(t.starts_at)}"></label><label class="pzt-field">Địa điểm<input name="venue" value="${esc(t.venue||'')}"></label><label class="pzt-field">Hạn đăng ký<input name="registration_deadline" type="date" value="${esc(t.registration_deadline||'')}"></label><label class="pzt-field">Lệ phí<input name="fee" type="number" min="0" value="${Number(t.fee||0)}"></label><label class="pzt-field">Sức chứa<input name="capacity" type="number" min="2" max="512" value="${Number(t.capacity||64)}"></label><label class="pzt-field">Giải thưởng<input name="prize" value="${esc(t.prize||'')}"></label><label class="pzt-field" style="grid-column:1/-1">Mô tả<textarea name="description" rows="3">${esc(t.description||'')}</textarea></label><button class="pzt-btn" type="submit">Lưu thông tin giải</button><label class="pzt-field">Ảnh bìa<input type="file" accept="image/*" data-pzt-cover-file></label></form><div class="pzt-match-actions"><button class="pzt-btn" data-pzt-status="registration_open">Mở đăng ký</button><button class="pzt-btn alt" data-pzt-status="registration_closed">Đóng đăng ký</button><button class="pzt-btn alt" data-pzt-status="in_progress">Bắt đầu giải</button><button class="pzt-btn warn" data-pzt-status="cancelled">Hủy giải</button><button class="pzt-btn warn" data-pzt-delete-current>🗑 Xóa giải</button></div></section><section class="pzt-card space-y-2"><div class="pzt-row"><b>Tổng kết và truyền thông</b><button class="pzt-btn" data-pzt-finish>🏆 Kết thúc giải</button></div>${summaryMarkup(d,hasPendingPoster)}<div class="pzt-match-actions"><label class="pzt-field">Nội dung poster<select data-pzt-poster-category>${d.categories.map((c,i)=>`<option value="${esc(c.id)}" ${i===0?'selected':''}>${esc(c.label)}</option>`).join('')}</select></label><button class="pzt-btn alt" data-pzt-poster>🎨 Tạo / xem trước poster</button><label class="pzt-field">Loại ảnh/video<select data-pzt-gallery-kind><option value="opening">Khai mạc</option><option value="match">Thi đấu</option><option value="award">Trao giải</option><option value="team">Tập thể</option><option value="behind_scenes">Hậu trường</option><option value="moment">Khoảnh khắc</option><option value="video">Video tổng kết</option></select></label><label class="pzt-btn alt">+ Ảnh/video album<input class="pzt-hide" type="file" accept="image/*,video/mp4,video/webm,video/quicktime" data-pzt-gallery-file></label></div><div id="pztPosterPreview" class="pzt-card pzt-hide"></div><div class="pzt-gallery">${visibleTournamentGallery(d.gallery).map(g=>String(g.mime).startsWith('video/')?`<video src="${esc(g.url)}" controls></video>`:`<a href="${esc(g.url)}" target="_blank" rel="noopener"><img src="${esc(g.url)}" alt="${esc(g.caption||'Ảnh giải đấu')}"></a>`).join('')||'<p class="pzt-muted">Chưa có ảnh trong album.</p>'}</div></section>`;
    }
    if(activeAdminTab==='athletes')content=categoryCards(c=>`${rosterImportMarkup(c)}<h4 class="font-bold">Hồ sơ VĐV & điểm DUPR snapshot</h4>${athleteProfileMarkup(d,c)}<h4 class="font-bold">Đăng ký và danh sách VĐV</h4><div class="pzt-list">${(d.registrations||[]).filter(r=>r.category_id===c.id).map(registrationCard).join('')||'<p class="pzt-muted">Chưa có đăng ký.</p>'}</div>`);
    if(activeAdminTab==='groups')content=categoryCards(c=>{
      const approvedCount=(d.registrations||[]).filter(r=>r.category_id===c.id&&r.status==='approved').length;
      const previewCount=expectedQualifiers(d,c,t.format==='knockout'?'knockout':'groups');
      const existingGroupIds=(d.groups||[]).filter(g=>g.category_id===c.id).map(g=>g.id);
      const hasAssigned=(d.group_entries||[]).some(e=>existingGroupIds.includes(e.group_id));
      const groupSetup=`<div class="pzt-grid"><label class="pzt-field">Số bảng<input data-pzt-groups="${esc(c.id)}" type="number" min="1" max="64" value="${c.group_count||4}"></label><label class="pzt-field">Đội đi tiếp mỗi bảng<input data-pzt-adv="${esc(c.id)}" type="number" min="1" max="32" value="${c.advancers_per_group||2}"></label><label class="flex items-center gap-2 text-xs mt-5"><input data-pzt-seeded="${esc(c.id)}" type="checkbox" ${c.seeded_by_dupr?'checked':''}> Ưu tiên hạt giống theo DUPR snapshot khi bốc thăm</label></div>`;
      const lockControl=c.registration_locked?'<span class="pzt-chip">Danh sách đã khóa · snapshot DUPR đã lưu</span>':`<button class="pzt-btn alt" data-pzt-lock="${esc(c.id)}">🔒 Khóa danh sách + snapshot DUPR</button>`;
      const groupActions=t.format!=='knockout'?(c.registration_locked?`<div class="pzt-grid"><section class="pzt-card space-y-2"><b>🎲 1. Bốc thăm tự động</b><p class="pzt-muted">PeakZone tự chia đều đội vào các bảng. Có thể bốc ngẫu nhiên hoặc ưu tiên hạt giống theo DUPR.</p><button class="pzt-btn" data-pzt-draw="${esc(c.id)}">🎲 Bốc thăm & tạo lịch vòng bảng</button></section><section class="pzt-card space-y-2"><b>📝 2. Nhập bảng thủ công</b><p class="pzt-muted">Tạo khung bảng A, B, C… trống, sau đó chủ sân chọn bảng cho từng đội và lưu để tạo lịch.</p><button class="pzt-btn alt" data-pzt-prepare-manual="${esc(c.id)}">＋ Tạo bảng để tự nhập đội</button></section></div>`:'<p class="pzt-muted">Hãy khóa danh sách đăng ký trước khi chọn phương thức chia bảng.</p>'):'';
      const preview= t.format==='knockout'?'Nội dung đấu loại trực tiếp: các đội vào nhánh Knock-out ngay sau khi khóa danh sách.':`${knockoutPreviewLabel(previewCount)} (ước tính theo số đội đã duyệt và cấu hình hiện tại).`;
      return `${groupSetup}<div class="pzt-match-actions">${lockControl}</div>${groupActions}<p class="pzt-muted">${esc(preview)}</p>${groupAssignmentMarkup(d,c)}<h4 class="font-bold">Bảng xếp hạng</h4>${groupMarkup(d,c)}`;
    });
    if(activeAdminTab==='schedule')content=categoryCards(c=>`<div class="pzt-list">${matchesMarkup(d,c,true,'schedule')}</div>`);
    if(activeAdminTab==='results')content=categoryCards(c=>`<p class="pzt-muted">Mọi trận vòng bảng, tứ kết, bán kết, chung kết và trận phân hạng đều cập nhật DUPR sau khi xác nhận tỷ số hợp lệ. Trận bỏ cuộc không tính DUPR vì không có tỷ số.</p><div class="pzt-list">${matchesMarkup(d,c,true,'results')}</div>`);
    if(activeAdminTab==='bracket')content=categoryCards(c=>{
      const qualifierCount=expectedQualifiers(d,c,t.format==='knockout'?'knockout':'groups');
      const preview=t.format==='round_robin'?'Nội dung vòng tròn không sử dụng sơ đồ Knock-out.':knockoutPreviewLabel(qualifierCount);
      return `${t.format!=='round_robin'?`<p class="pzt-muted">${esc(preview)}. PeakZone tự chọn vòng đầu, tạo BYE khi cần và chuyển đội thắng sang vòng tiếp theo.</p><div class="pzt-match-actions"><button class="pzt-btn" data-pzt-ko="${esc(c.id)}">${c.bracket_locked?'Sơ đồ đã khóa':'⚡ Tạo Knock-out tự động'}</button>${c.bracket_locked?'<span class="pzt-muted">Sơ đồ đã khóa, các cặp đấu được bảo toàn.</span>':`<button class="pzt-btn alt" data-pzt-lock-bracket="${esc(c.id)}">Khóa sơ đồ</button>`}</div>`:`<p class="pzt-muted">${esc(preview)}</p>`}${knockoutMarkup(d,c,true)}`;
    });
    el.innerHTML=`<div class="pzt-card space-y-3"><div class="pzt-row"><h3 class="font-black text-lg">${esc(t.name)}</h3><button class="pzt-btn alt" data-pzt-admin-refresh-detail>↻ Đồng bộ ngay</button></div><nav class="pzt-stage-tabs">${adminTabs.map(([key,label])=>`<button class="pzt-chip ${activeAdminTab===key?'active':''}" data-pzt-admin-tab="${key}">${label}</button>`).join('')}</nav>${content||'<div class="pzt-empty">Chưa có dữ liệu.</div>'}</div>`;
  }
  function renderCurrentView(){if(!current)return;if(ownerMode())renderAdminDetail();else renderDetail();}
  async function optimisticTournamentMutation(action,payload,apply){
    const before=current?JSON.parse(JSON.stringify(current)):null;
    if(current&&typeof apply==='function'){apply(current);renderCurrentView();}
    try{const result=await api(action,payload);void refreshCurrent(true);return result;}
    catch(error){if(before){current=before;renderCurrentView();}throw error;}
  }
  async function refreshCurrent(silent=false) { if(!currentId||refreshInFlight)return;refreshInFlight=true;const shell=root()?.querySelector('.pzt-shell'),scrollTop=shell?.scrollTop||0;try{const res=await api('detail',{tournament_id:currentId});current=res.detail;if(ownerMode())renderAdminDetail();else renderDetail();if(shell)shell.scrollTop=scrollTop;}catch(e){if(!silent)throw e;}finally{refreshInFlight=false;} }
  async function createTournament(form) {
    const fd=new FormData(form),chosen=fd.getAll('category');
    if(!chosen.length)throw new Error('Chọn ít nhất một nội dung thi đấu.');
    const common={name:fd.get('name'),starts_at:fd.get('starts_at'),registration_deadline:fd.get('registration_deadline')||null,venue:fd.get('venue'),fee:Number(fd.get('fee')||0),capacity:Number(fd.get('capacity')||64),format:fd.get('format'),prize:fd.get('prize'),description:fd.get('description'),status:'draft'};
    const groupCount=Number(fd.get('group_count')||4),adv=Number(fd.get('advancers_per_group')||2);
    const categories=chosen.map(code=>({code,capacity:common.capacity,group_count:common.format==='knockout'?0:(common.format==='round_robin'?1:groupCount),advancers_per_group:common.format==='knockout'?0:(common.format==='round_robin'?1:adv),seeded_by_dupr:fd.has('seeded_by_dupr'),group_rounds:fd.get('group_rounds')||'single'}));
    const result=await api('create',{tournament:common,categories});
    const created=result.tournament;
    if(created?.id){
      const local={...created,categories:categories.map(c=>({ ...c, label:labels[c.code]||c.code }))};
      adminListCache=[local,...(adminListCache||[]).filter(x=>x.id!==created.id)];adminListCacheAt=Date.now();
    }
    form.reset();say('Đã tạo giải và các nội dung thi đấu. Mở đăng ký khi sẵn sàng.','success');
    renderAdminList(adminListCache||[]);
    // A background refresh confirms server-computed fields without delaying the success state.
    void loadAdminList(true);
  }
  async function posterImage(url) {
    if (!url) return null;
    return await new Promise(resolve => {
      const img = new Image(); img.crossOrigin='anonymous'; img.onload=()=>resolve(img); img.onerror=()=>resolve(null); img.src=url;
    });
  }
  let pendingPoster=null;
  function clearPosterPreviewForSwitch(nextTournamentId) {
    if(String(currentId||'')===String(nextTournamentId||''))return;
    if(pendingPoster?.url)URL.revokeObjectURL(pendingPoster.url);
    pendingPoster=null;
    const preview=$('pztPosterPreview');
    if(preview){preview.innerHTML='';preview.classList.add('pzt-hide');}
  }
  async function makePoster(categoryId) {
    if(!current?.summary?.summary) throw new Error('Hãy kết thúc giải và tạo dữ liệu tổng kết trước.');
    const summaryCategories=current.summary.summary.categories||[];
    const category=summaryCategories.find(c=>String(c.category_id)===String(categoryId));
    if(!category) throw new Error('Hãy chọn một nội dung thi đấu đã có kết quả chính thức.');
    if(!category.champion||!category.runner_up) throw new Error('Nội dung này chưa có đủ Vô địch và Á quân.');

    // The supplied image is a visual reference only. Never draw the flattened sample
    // poster: it contains baked-in title, names, initials and score which caused ghosts.
    // Build every pixel from clean court photography + editable vector/text layers.
    const width=1122,height=1402,canvas=document.createElement('canvas');
    canvas.width=width;canvas.height=height;
    const ctx=canvas.getContext('2d');
    if(!ctx) throw new Error('Trình duyệt không hỗ trợ tạo poster.');
    const [courtPhoto,logo]=await Promise.all([
      posterImage(new URL('/assets/images/vantri-poster-court-background.webp',location.origin).href),
      posterImage(new URL('/assets/icons/peakzone-v3-transparent-192.png',location.origin).href)
    ]);
    if(!courtPhoto) throw new Error('Không tải được ảnh nền sân Vân Trì. Kiểm tra assets/images/vantri-poster-court-background.webp.');
    if(!logo) throw new Error('Không tải được logo Vân Trì. Kiểm tra assets/icons/peakzone-v3-transparent-192.png.');

    const roundPath=(x,y,w,h,r)=>{
      ctx.beginPath();
      if(ctx.roundRect) ctx.roundRect(x,y,w,h,r);
      else { ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath(); }
    };
    const fillRound=(x,y,w,h,r,fill)=>{roundPath(x,y,w,h,r);ctx.fillStyle=fill;ctx.fill();};
    const strokeRound=(x,y,w,h,r,color,line=3)=>{roundPath(x,y,w,h,r);ctx.strokeStyle=color;ctx.lineWidth=line;ctx.stroke();};
    const fitText=(value,x,y,maxWidth,maxSize,minSize,weight,color,align='left',family='Arial')=>{
      const text=String(value??'').replace(/\s+/g,' ').trim()||'—';
      let size=maxSize;ctx.textAlign=align;ctx.textBaseline='alphabetic';
      while(size>minSize){ctx.font=`${weight} ${size}px ${family}`;if(ctx.measureText(text).width<=maxWidth)break;size-=2;}
      ctx.font=`${weight} ${size}px ${family}`;ctx.fillStyle=color;
      let out=text;
      while(ctx.measureText(out).width>maxWidth&&out.length>2)out=out.slice(0,-2)+'…';
      ctx.fillText(out,x,y);ctx.textAlign='left';
      return size;
    };
    const wrapLines=(value,maxWidth,font,maxLines=2)=>{
      const words=String(value??'').trim().split(/\s+/).filter(Boolean);const lines=[];let line='';
      ctx.font=font;
      for(const word of words){const next=line?`${line} ${word}`:word;if(line&&ctx.measureText(next).width>maxWidth){lines.push(line);line=word;}else line=next;}
      if(line)lines.push(line);
      if(lines.length>maxLines){const kept=lines.slice(0,maxLines);let tail=lines.slice(maxLines-1).join(' ');while(ctx.measureText(tail+'…').width>maxWidth&&tail.length>3)tail=tail.slice(0,-2);kept[maxLines-1]=tail+'…';return kept;}
      return lines;
    };
    const gradient=(x1,y1,x2,y2,stops)=>{const g=ctx.createLinearGradient(x1,y1,x2,y2);for(const [p,c] of stops)g.addColorStop(p,c);return g;};
    const textShadow=()=>{ctx.shadowColor='rgba(0,0,0,.32)';ctx.shadowBlur=8;ctx.shadowOffsetY=2;};
    const clearShadow=()=>{ctx.shadowColor='transparent';ctx.shadowBlur=0;ctx.shadowOffsetY=0;};

    // Background: clean court image is used only as photography, never as a pre-printed poster.
    ctx.fillStyle='#071a31';ctx.fillRect(0,0,width,height);
    ctx.drawImage(courtPhoto,620,0,502,450);
    ctx.fillStyle=gradient(0,0,1122,0,[[0,'#071a31'],[.48,'rgba(7,26,49,.98)'],[.78,'rgba(7,26,49,.28)'],[1,'rgba(7,26,49,.12)']]);
    ctx.fillRect(0,0,width,450);
    ctx.fillStyle=gradient(0,330,0,620,[[0,'rgba(7,26,49,0)'],[1,'#0b294b']]);ctx.fillRect(0,330,width,300);
    ctx.fillStyle=gradient(0,610,1122,1402,[[0,'#0b2a4c'],[.55,'#123b68'],[1,'#071a31']]);ctx.fillRect(0,610,width,792);
    // Decorative yellow/cyan court lines.
    ctx.save();ctx.globalAlpha=.32;ctx.strokeStyle='#48b8d4';ctx.lineWidth=3;
    ctx.beginPath();ctx.moveTo(0,1250);ctx.lineTo(1122,1035);ctx.moveTo(0,1320);ctx.lineTo(1122,1105);ctx.stroke();ctx.restore();
    ctx.fillStyle='#f2c33c';ctx.fillRect(0,0,250,14);ctx.fillRect(0,14,14,105);

    // Brand lockup.
    ctx.drawImage(logo,48,38,166,166);
    ctx.fillStyle='#c9d9ef';ctx.font='700 25px Arial';ctx.fillText('SÂN PICKLEBALL',242,91);
    fitText('VÂN TRÌ',240,158,810,72,48,900,'#85b9ff');
    ctx.fillStyle='#9eb7d4';ctx.font='600 18px Arial';ctx.fillText('PICKLEBALL · KẾT NỐI ĐAM MÊ',244,194);

    // Tournament title adapts to short and long names.
    const title=String(current.tournament?.name||'GIẢI ĐẤU PICKLEBALL').trim();
    let titleSize=76,titleFont=`900 ${titleSize}px Arial`,titleLines=wrapLines(title,990,titleFont,2);
    while(titleLines.length>1&&titleSize>48){titleSize-=2;titleFont=`900 ${titleSize}px Arial`;titleLines=wrapLines(title,990,titleFont,2);}
    ctx.font=titleFont;ctx.fillStyle='#ffffff';textShadow();
    const titleStart=titleLines.length>1?272:318;
    titleLines.forEach((line,i)=>ctx.fillText(line,62,titleStart+i*(titleSize+5)));
    clearShadow();
    ctx.strokeStyle='#f3c328';ctx.lineWidth=8;ctx.lineCap='round';ctx.beginPath();
    ctx.moveTo(64,Math.min(357,titleStart+titleLines.length*(titleSize+2)-2));
    ctx.quadraticCurveTo(300,Math.min(378,titleStart+titleLines.length*(titleSize+2)+18),690,Math.min(355,titleStart+titleLines.length*(titleSize+2)-5));ctx.stroke();

    // Date / venue strip. Every label is generated from the selected tournament record.
    fillRound(60,380,1002,56,18,'rgba(224,239,255,.96)');
    ctx.fillStyle='#163a62';ctx.font='900 26px Arial';ctx.fillText('▦',80,417);
    fitText(date(current.tournament?.starts_at),123,417,235,27,19,850,'#102d52');
    ctx.beginPath();ctx.arc(384,408,11,0,Math.PI*2);ctx.fillStyle='#173c65';ctx.fill();
    ctx.beginPath();ctx.arc(384,404,4,0,Math.PI*2);ctx.fillStyle='#dcecff';ctx.fill();
    fitText(current.tournament?.venue||'Sân Pickleball Vân Trì',410,417,620,26,17,800,'#102d52');

    // Official-result badge.
    fillRound(62,458,468,62,31,'#09294e');strokeRound(62,458,468,62,31,'#f4c431',3);
    ctx.beginPath();ctx.arc(101,489,20,0,Math.PI*2);ctx.fillStyle='#ffce32';ctx.fill();
    ctx.strokeStyle='#08264b';ctx.lineWidth=5;ctx.lineCap='round';ctx.beginPath();ctx.moveTo(91,489);ctx.lineTo(98,496);ctx.lineTo(112,479);ctx.stroke();
    fitText('KẾT QUẢ CHÍNH THỨC',139,499,365,29,21,900,'#ffffff');

    // Category banner adapts to each selected category; the frame style is deterministic
    // per tournament + category, so different competitions do not reuse an identical card frame.
    const seedText=`${current.tournament?.id||currentId}|${categoryId}|${category.code||category.label||''}`;
    const seed=[...seedText].reduce((n,ch)=>(n*31+ch.charCodeAt(0))>>>0,7);
    const knownTournaments=[...(adminListCache||[]),...(publicListCache||[])];
    const uniqueTournamentIds=[...new Set(knownTournaments.map(t=>String(t.id)))];
    const tournamentIndex=uniqueTournamentIds.indexOf(String(current.tournament?.id||currentId));
    const categoryIndex=(current.categories||[]).findIndex(c=>String(c.id)===String(categoryId));
    // In the visible tournament list, the first three events receive three distinct
    // frame geometries. Category index also varies frames inside one event.
    const frameVariant=((tournamentIndex>=0?tournamentIndex:seed)+(categoryIndex>=0?categoryIndex:0))%3;
    const accents=['#f4c532','#63d4de','#9cbcff'];
    const accent=accents[frameVariant];
    const categoryLabel=String(category.label||category.code||'NỘI DUNG THI ĐẤU').toLocaleUpperCase('vi-VN');
    ctx.save();
    if(frameVariant===1){ctx.beginPath();ctx.moveTo(60,540);ctx.lineTo(1030,540);ctx.lineTo(1062,604);ctx.lineTo(88,604);ctx.closePath();}
    else {roundPath(60,540,1002,64,18);}
    ctx.fillStyle=gradient(60,540,1062,604,[[0,'#f9cf39'],[1,'#dba51d']]);ctx.fill();ctx.restore();
    // Trophy pictogram.
    ctx.save();ctx.translate(111,550);ctx.fillStyle='#0a2b51';ctx.strokeStyle='#0a2b51';ctx.lineWidth=8;
    ctx.beginPath();ctx.moveTo(20,8);ctx.lineTo(86,8);ctx.lineTo(80,49);ctx.quadraticCurveTo(53,83,26,49);ctx.closePath();ctx.fill();
    ctx.beginPath();ctx.moveTo(20,17);ctx.bezierCurveTo(-12,6,-8,54,27,55);ctx.moveTo(86,17);ctx.bezierCurveTo(118,6,114,54,79,55);ctx.stroke();
    ctx.fillRect(49,66,10,18);ctx.fillRect(32,83,44,8);
    ctx.restore();
    fitText(categoryLabel,250,587,760,43,24,950,'#09254a');
    // Variant identity mark.
    ctx.fillStyle='#0b2b50';ctx.globalAlpha=.18;ctx.fillRect(1010,548,7,48);ctx.globalAlpha=1;
    ctx.fillStyle=accent;ctx.fillRect(1030,548,8,48);

    const teamPlayers=team=>{
      const one=String(team?.player_one?.display_name||team?.manual_player_one_name||team?.team_name||team?.name||'').trim();
      const two=String(team?.player_two?.display_name||team?.manual_player_two_name||'').trim();
      return [one,two].filter(Boolean);
    };
    const teamDisplayName=team=>teamPlayers(team).join(' / ')||String(team?.team_name||team?.name||'Chưa xác định');
    const teamRating=team=>{
      const snap=team?.dupr_snapshot||{};
      const values=[snap.player_one?.selected,snap.player_two?.selected]
        .filter(v=>v!==null&&v!==undefined&&v!=='').map(Number).filter(Number.isFinite).map(v=>v.toFixed(2));
      return values.length?values.join(' / '):'—';
    };
    const initialsFor=team=>{
      const names=teamPlayers(team);const letters=names.map(n=>Array.from(n.trim())[0]||'');
      return (letters.join('')||Array.from(teamDisplayName(team).trim())[0]||'?').toLocaleUpperCase('vi-VN').slice(0,2);
    };
    const drawTrophy=(x,y,metal)=>{
      const g=gradient(x,y,x+90,y+112,metal==='gold'?[[0,'#fff0a2'],[.45,'#f1bd32'],[1,'#a86b0b']]:[[0,'#ffffff'],[.48,'#c8d5e7'],[1,'#71839b']]);
      ctx.save();ctx.translate(x,y);ctx.fillStyle=g;ctx.strokeStyle=metal==='gold'?'#fff0a2':'#eef5ff';ctx.lineWidth=6;
      ctx.beginPath();ctx.moveTo(24,8);ctx.lineTo(76,8);ctx.lineTo(70,45);ctx.quadraticCurveTo(50,72,30,45);ctx.closePath();ctx.fill();ctx.stroke();
      ctx.beginPath();ctx.arc(19,30,18,-Math.PI/2,Math.PI/2);ctx.stroke();ctx.beginPath();ctx.arc(81,30,18,Math.PI/2,Math.PI*1.5);ctx.stroke();
      ctx.fillRect(44,69,12,17);ctx.fillRect(28,88,44,8);ctx.restore();
    };
    const drawCard=(team,y,isChampion)=>{
      const x=42,w=1038,h=232,metal=isChampion?'gold':'silver';
      const border=isChampion?'#f7cb48':'#c4d5e9';
      const base=gradient(x,y,x+w,y+h,isChampion?[[0,'#173f70'],[.5,'#0b2c54'],[1,'#071d3a']]:[[0,'#244a78'],[.5,'#12345e'],[1,'#0a2344']]);
      // Different generated frame geometry for separate tournament/category posters.
      ctx.save();ctx.shadowColor='rgba(0,0,0,.42)';ctx.shadowBlur=20;ctx.shadowOffsetY=8;
      if(frameVariant===1){ctx.beginPath();ctx.moveTo(x+28,y);ctx.lineTo(x+w-44,y);ctx.lineTo(x+w,y+30);ctx.lineTo(x+w-22,y+h);ctx.lineTo(x+18,y+h);ctx.lineTo(x,y+h-28);ctx.closePath();}
      else if(frameVariant===2){ctx.beginPath();ctx.moveTo(x+26,y);ctx.lineTo(x+w-26,y);ctx.quadraticCurveTo(x+w,y,x+w,y+28);ctx.lineTo(x+w,y+h-28);ctx.quadraticCurveTo(x+w,y+h,x+w-26,y+h);ctx.lineTo(x+26,y+h);ctx.quadraticCurveTo(x,y+h,x,y+h-28);ctx.lineTo(x,y+28);ctx.quadraticCurveTo(x,y,x+26,y);ctx.closePath();}
      else roundPath(x,y,w,h,34);
      ctx.fillStyle=base;ctx.fill();ctx.restore();
      ctx.save();
      if(frameVariant===0){strokeRound(x+2,y+2,w-4,h-4,32,border,6);strokeRound(x+12,y+12,w-24,h-24,26,'rgba(255,255,255,.24)',2);}
      else if(frameVariant===1){ctx.beginPath();ctx.moveTo(x+28,y+4);ctx.lineTo(x+w-46,y+4);ctx.lineTo(x+w-5,y+31);ctx.lineTo(x+w-26,y+h-5);ctx.lineTo(x+20,y+h-5);ctx.lineTo(x+5,y+h-30);ctx.closePath();ctx.strokeStyle=border;ctx.lineWidth=6;ctx.stroke();ctx.fillStyle=border;ctx.fillRect(x+24,y+15,8,42);}
      else {strokeRound(x+3,y+3,w-6,h-6,30,border,5);strokeRound(x+15,y+15,w-30,h-30,23,'rgba(255,255,255,.28)',2);ctx.fillStyle=border;ctx.fillRect(x+20,y+25,7,h-50);}
      ctx.restore();
      // Subtle top accent slash varies per poster frame.
      ctx.save();ctx.strokeStyle=accent;ctx.lineWidth=7;ctx.globalAlpha=.88;ctx.beginPath();
      if(frameVariant===1){ctx.moveTo(x+w-215,y+20);ctx.lineTo(x+w-165,y+20);ctx.moveTo(x+w-145,y+20);ctx.lineTo(x+w-95,y+20);}
      else {ctx.moveTo(x+w-205,y+24);ctx.lineTo(x+w-155,y+24);ctx.moveTo(x+w-130,y+24);ctx.lineTo(x+w-80,y+24);}
      ctx.stroke();ctx.restore();

      drawTrophy(x+78,y+39,metal);
      // Ribbon and award label.
      fillRound(x+52,y+145,190,54,12,isChampion?'#f2c13a':'#ccd8e8');
      ctx.fillStyle=isChampion?'#17365e':'#223b5e';ctx.font='900 24px Arial';ctx.textAlign='center';ctx.fillText(isChampion?'VÔ ĐỊCH':'Á QUÂN',x+147,y+180);ctx.textAlign='left';
      // Dynamic player name(s), with line wrapping for doubles and long names.
      const names=teamPlayers(team);const display=teamDisplayName(team);
      if(names.length>1){
        fitText(names[0],x+300,y+83,555,43,22,900,'#ffffff');
        fitText(names[1],x+300,y+128,555,37,20,850,'#e7f0fc');
      }else{
        const full=display;let size=48;
        while(size>27){ctx.font=`900 ${size}px Arial`;if(ctx.measureText(full).width<=555)break;size-=2;}
        fitText(full,x+300,y+105,555,size,27,900,'#ffffff');
      }
      // Snapshot is part of the selected team, not a fixed sample value.
      const ratingText=`DUPR SNAPSHOT: ${teamRating(team)}`;
      fillRound(x+296,y+163,555,43,22,'#082447');strokeRound(x+296,y+163,555,43,22,border,3);
      fitText(ratingText,x+573,y+192,520,21,15,900,'#ffd45a','center');
      // Initial medallion is drawn from this team's actual player names.
      const cx=x+936,cy=y+112,r=57;const med=ctx.createRadialGradient(cx-15,cy-18,4,cx,cy,r);
      med.addColorStop(0,isChampion?'#3f78b0':'#8b9eb9');med.addColorStop(1,isChampion?'#123a69':'#304f77');
      ctx.beginPath();ctx.arc(cx,cy,r,0,Math.PI*2);ctx.fillStyle=med;ctx.fill();ctx.strokeStyle=border;ctx.lineWidth=7;ctx.stroke();
      const initials=initialsFor(team);ctx.font=`900 ${initials.length>1?38:48}px Arial`;ctx.fillStyle='#fff';ctx.textAlign='center';ctx.fillText(initials,cx,cy+16);ctx.textAlign='left';
      // Small crown on the champion medallion.
      if(isChampion){ctx.fillStyle='#f7cb48';ctx.beginPath();ctx.moveTo(cx-42,cy-r-8);ctx.lineTo(cx-32,cy-r-34);ctx.lineTo(cx-8,cy-r-17);ctx.lineTo(cx+7,cy-r-42);ctx.lineTo(cx+23,cy-r-17);ctx.lineTo(cx+42,cy-r-30);ctx.lineTo(cx+38,cy-r+1);ctx.closePath();ctx.fill();}
    };

    drawCard(category.champion,624,true);
    drawCard(category.runner_up,876,false);

    // Final score panel.
    const scoreA=category.final_score?.a??'—',scoreB=category.final_score?.b??'—';
    fillRound(155,1140,812,92,34,'#09294e');strokeRound(155,1140,812,92,34,accent,4);
    // Tiny score bars emblem.
    ctx.fillStyle='#f3c53d';ctx.fillRect(196,1190,12,22);ctx.fillRect(216,1176,12,36);ctx.fillRect(236,1162,12,50);
    fitText('CHUNG KẾT',280,1198,220,28,20,900,'#ffffff');
    fitText(`${scoreA}  –  ${scoreB}`,590,1205,320,52,42,950,'#ffd24b','center');

    // Venue slogan / footer.
    ctx.fillStyle='#cde2f8';ctx.font='italic 700 31px Georgia';ctx.fillText('Pickleball Vân Trì',65,1310);
    ctx.fillStyle='#f2c33d';ctx.font='italic 700 27px Georgia';ctx.fillText('Kết nối đam mê!',65,1350);
    ctx.fillStyle='#8ca9c8';ctx.font='600 15px Arial';ctx.textAlign='right';ctx.fillText('PEAKZONE · KẾT QUẢ ĐÃ XÁC NHẬN',1060,1360);ctx.textAlign='left';

    return await new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(new Error('Không tạo được ảnh poster.')),'image/png',.96));
  }
  async function generatePosterPreview(){
    const categoryId=document.querySelector('[data-pzt-poster-category]')?.value||String(current?.categories?.[0]?.id||'');
    const blob=await makePoster(categoryId),preview=$('pztPosterPreview');
    if(!preview)throw new Error('Không tìm thấy vùng xem trước poster.');
    if(pendingPoster?.url)URL.revokeObjectURL(pendingPoster.url);
    const url=URL.createObjectURL(blob);
    const categoryLabel=(current.categories||[]).find(c=>String(c.id)===String(categoryId))?.label||'Nội dung';
    pendingPoster={blob,url,categoryId,categoryLabel,tournamentId:currentId};
    document.querySelectorAll('#pztAdminDetail img.pzt-summary-poster').forEach(img=>img.remove());
    preview.classList.remove('pzt-hide');
    preview.innerHTML=`<div class="pzt-row"><b>Xem trước · ${esc(current.tournament?.name||'Giải đấu')} · ${esc(categoryLabel)}</b><span class="pzt-chip">01 poster đang chọn</span></div><img class="pzt-poster mt-2" src="${url}" alt="Poster ${esc(current.tournament?.name||'giải đấu')} · ${esc(categoryLabel)}"><div class="pzt-match-actions mt-3"><button type="button" class="pzt-btn alt" data-pzt-poster-download>Tải PNG</button><button type="button" class="pzt-btn" data-pzt-poster-publish>Công bố poster</button></div>`;
    say('Đã dựng poster mới theo dữ liệu giải và nội dung đang chọn. Poster cũ đã được thay khỏi vùng xem trước.','success');
  }
  async function publishPendingPoster(){
    if(!pendingPoster||pendingPoster.tournamentId!==currentId)throw new Error('Không còn poster xem trước của giải này.');
    const uploaded=await uploadBlob(currentId,pendingPoster.blob,'image/png','posts');
    await api('summary_publish',{tournament_id:currentId,poster_path:uploaded.path,poster_category_id:pendingPoster.categoryId,poster_category_label:pendingPoster.categoryLabel});
    say('Đã thay poster kết quả hiện tại. Hệ thống chỉ hiển thị một poster mới nhất, không thêm poster vào album cũ.','success');
    URL.revokeObjectURL(pendingPoster.url);pendingPoster=null;
    void refreshCurrent(true);
  }
  function wrapText(ctx,text,x,y,maxWidth,lineHeight){const words=String(text||'').split(/\s+/);let line='';for(const word of words){const test=line?line+' '+word:word;if(ctx.measureText(test).width>maxWidth&&line){ctx.fillText(line,x,y);line=word;y+=lineHeight;}else line=test;}if(line)ctx.fillText(line,x,y);}
  async function generateAndPublishPoster(){return generatePosterPreview();}
  async function uploadBlob(tournamentId,blob,mime,folder){const targetFolder=folder||(String(mime||'').startsWith('video/')?'videos':'posts');const signed=await api('upload_sign',{tournament_id:tournamentId,mime,size:blob.size,folder:targetFolder});if(signed.backend==='r2'){const response=await fetch(signed.upload_url,{method:'PUT',headers:signed.upload_headers||{'Content-Type':mime},body:blob});if(!response.ok)throw new Error(`Cloudflare R2 không nhận được tệp (HTTP ${response.status}). Hãy kiểm tra CORS của bucket.`);}else{const client=sb();if(!client)throw new Error('Supabase client chưa sẵn sàng để tải tệp.');const {error}=await client.storage.from('pz-tournaments').uploadToSignedUrl(signed.path,signed.token,blob,{contentType:mime,upsert:false});if(error)throw error;}return {path:signed.path,url:signed.url};}
  async function uploadGallery(file){if(!file||!currentId)return;if(file.size>50*1024*1024)throw new Error('Tệp tối đa 50 MB.');const uploaded=await uploadBlob(currentId,file,file.type,file.type.startsWith('video/')?'videos':'posts');await api('gallery_add',{tournament_id:currentId,media_path:uploaded.path,mime:file.type,kind:file.type.startsWith('video/')?'video':(document.querySelector('[data-pzt-gallery-kind]')?.value||'moment'),caption:file.name});await refreshCurrent();say('Đã thêm vào album giải đấu.','success');}
  async function handleSubmit(e) { const form=e.target.closest('form');if(!form)return;if(form.id==='pztCreateForm'){e.preventDefault();try{await createTournament(form);}catch(err){say(err.message,'error');}return;}
    if(form.hasAttribute('data-pzt-update-tournament')){e.preventDefault();try{const fd=new FormData(form),tournament={};['name','starts_at','venue','registration_deadline','fee','capacity','prize','description'].forEach(k=>{tournament[k]=fd.get(k);});await optimisticTournamentMutation('update',{tournament_id:currentId,tournament},d=>{Object.assign(d.tournament,tournament);});say('Đã lưu thông tin giải.','success');}catch(err){say(err.message,'error');}return;}const reg=form.dataset.pztRegister;if(reg){e.preventDefault();try{const fd=new FormData(form);await api('register',{category_id:reg,partner_profile_id:fd.get('partner_profile_id')||'',team_name:fd.get('team_name')||''});say('Đã gửi đăng ký thành công. Trạng thái hiện tại: chờ chủ sân duyệt. Bảng đấu và lịch sẽ hiển thị sau khi chủ sân khóa danh sách và chia bảng.','success');activePublicTab='overview';void refreshCurrent(true);}catch(err){say(err.message,'error');}return;}const scheduleId=form.dataset.pztSchedule;if(scheduleId){e.preventDefault();try{const fd=new FormData(form),scheduled=fd.get('scheduled_at')?new Date(fd.get('scheduled_at')).toISOString():null,courtLabel=fd.get('court_label')||'';await optimisticTournamentMutation('schedule_match',{match_id:scheduleId,scheduled_at:scheduled,court_label:courtLabel},d=>{const m=(d.matches||[]).find(x=>x.id===scheduleId);if(m){m.scheduled_at=scheduled;m.court_label=courtLabel;m._optimistic=true;}});say('Đã lưu lịch thi đấu.','success');}catch(err){say(err.message,'error');}return;}const resultMatchId=form.dataset.pztMatchResult;if(resultMatchId){e.preventDefault();try{const fd=new FormData(form),a=Number(fd.get('score_a')),b=Number(fd.get('score_b'));if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>99||b>99||a===b)throw new Error('Tỷ số phải là hai số nguyên từ 0 đến 99 và không được hòa.');const result=await optimisticTournamentMutation('record_result',{match_id:resultMatchId,score_a:a,score_b:b,note:fd.get('note')||''},d=>{const m=(d.matches||[]).find(x=>x.id===resultMatchId);if(m){m.score_a=a;m.score_b=b;m.status='completed';m.winner_registration_id=a>b?m.team_a_registration_id:m.team_b_registration_id;m.result_note=fd.get('note')||'';m._optimistic=true;}});const msg=result.dupr_status==='applied'?'Đã xác nhận kết quả và cập nhật DUPR cho từng VĐV.':`Đã lưu kết quả. DUPR chưa tính: ${result.skip_reason||'Thiếu hồ sơ liên kết.'}`;say(msg,'success');}catch(err){say(err.message,'error');}return;} }
  async function handleChange(e) {
    const rosterFile=e.target.closest('[data-pzt-roster-file]');
    if(rosterFile&&rosterFile.files?.[0]){try{const file=rosterFile.files[0];if(file.size>2*1024*1024)throw new Error('File danh sách tối đa 2 MB.');const text=await file.text();const target=document.querySelector(`[data-pzt-roster-text="${rosterFile.dataset.pztRosterFile}"]`);if(target)target.value=text;say('Đã đọc file danh sách. Kiểm tra nội dung rồi bấm Nhập danh sách.','success');}catch(err){say(err.message,'error');}return;}
    const cover=e.target.closest('[data-pzt-cover-file]');if(cover&&cover.files?.[0]){try{const f=cover.files[0];if(!f.type.startsWith('image/'))throw new Error('Ảnh bìa phải là tệp hình ảnh.');if(f.size>50*1024*1024)throw new Error('Ảnh bìa tối đa 50 MB.');const uploaded=await uploadBlob(currentId,f,f.type,'covers');await api('update',{tournament_id:currentId,tournament:{cover_path:uploaded.path}});say('Đã cập nhật ảnh bìa.','success');void refreshCurrent(true);}catch(err){say(err.message,'error');}cover.value='';}
    const input=e.target.closest('[data-pzt-gallery-file]');if(input&&input.files?.[0]){try{await uploadGallery(input.files[0]);}catch(err){say(err.message,'error');}input.value='';}
  }
  async function deleteTournament(id) {
    if(!ownerMode())throw new Error('Chỉ chủ sân mới được xóa giải.');
    const item=(adminListCache||[]).find(t=>String(t.id)===String(id))||current?.tournament;
    const name=item?.name||current?.tournament?.name||'giải đấu này';
    if(!confirm(`Xóa giải “${name}” khỏi danh sách đang hoạt động? Giải sẽ được ẩn khỏi khách và chủ sân; đăng ký, trận đấu, kết quả và lịch sử DUPR vẫn được bảo toàn để tra cứu.`))return;
    await api('delete',{tournament_id:id});
    adminListCache=(adminListCache||[]).filter(t=>String(t.id)!==String(id));
    if(publicListCache)publicListCache=publicListCache.filter(t=>String(t.id)!==String(id));
    if(String(currentId)===String(id)){current=null;currentId='';const detail=$('pztAdminDetail');if(detail)detail.innerHTML='';}
    renderAdminList(adminListCache);
    if(isOpen&&!currentId&&ownerMode())renderPublicList(adminListCache);
    say(`Đã ẩn giải “${name}” khỏi danh sách. Lịch sử thi đấu và DUPR vẫn được giữ.`, 'success');
    await loadAdminList(true);
  }
  async function handleClick(e) { const b=e.target.closest('button');if(!b)return;try{
    if(b.dataset.pztAthletePhone){
      const entered=window.prompt(`Nhập số điện thoại cho ${b.dataset.pztAthleteName||'VĐV'}. Để trống nếu muốn xóa số đã lưu.`);
      if(entered===null)return;
      const phone=String(entered).replace(/\D/g,'');
      if(phone&&(phone.length<9||phone.length>15))throw new Error('Số điện thoại cần có từ 9 đến 15 chữ số.');
      b.disabled=true;b.textContent='ĐANG LƯU...';
      try{await api('set_manual_athlete_phone',{athlete_profile_id:b.dataset.pztAthletePhone,phone});say(phone?'Đã cập nhật số điện thoại trên hồ sơ VĐV cũ.':'Đã xóa số điện thoại khỏi hồ sơ VĐV.','success');void refreshCurrent(true);}
      finally{b.disabled=false;}
      return;
    }
    if(b.dataset.pztClaimAthlete){
      const athleteId=b.dataset.pztClaimAthlete;
      if(!confirm(`Xác nhận nhận hồ sơ thi đấu của ${b.dataset.pztClaimName||'VĐV'}? Chỉ xác nhận nếu đây đúng là hồ sơ của bạn.`))return;
      b.disabled=true;b.textContent='ĐANG LIÊN KẾT...';
      try{await api('claim_manual_athlete_profiles',{athlete_profile_ids:[athleteId]});say('Đã liên kết hồ sơ thi đấu cũ. Đang đồng bộ lịch sử giải đấu...','success');dashboardCacheAt=0;void renderGuestTournamentSection(true);}
      finally{b.disabled=false;}
      return;
    }
    if(b.hasAttribute('data-pzt-poster-download')){
      if(!pendingPoster)throw new Error('Chưa có poster xem trước.');
      const a=document.createElement('a');a.href=pendingPoster.url;a.download=`poster-${(current?.tournament?.name||'peakzone').replace(/[^a-z0-9_-]+/gi,'-')}-${pendingPoster.categoryId}.png`;document.body.appendChild(a);a.click();a.remove();return;
    }
    if(b.hasAttribute('data-pzt-poster-publish')){b.disabled=true;b.textContent='ĐANG CÔNG BỐ...';try{await publishPendingPoster();}finally{b.disabled=false;}return;}
    if(b.hasAttribute('data-pzt-refresh'))return openPublic(true);
    if(b.hasAttribute('data-pzt-guest-refresh'))return renderGuestRegistrationSection(true);
    if(b.hasAttribute('data-pzt-dashboard-refresh'))return renderGuestTournamentSection(true);
    if(b.hasAttribute('data-pzt-guest-dashboard-tab')){const id=b.dataset.pztGuestDashboardTab;guestDashboardTabs[id]=b.dataset.pztGuestDashboardValue||'overview';return renderGuestDashboardCards($('pztGuestTournamentDashboard'));}
    if(b.hasAttribute('data-pzt-register-now')){open();return openDetail(b.dataset.pztRegisterNow,'registrations');}
    if(b.hasAttribute('data-pzt-detail')){open();return openDetail(b.dataset.pztDetail);}
    if(b.hasAttribute('data-pzt-back'))return openPublic();
    if(b.hasAttribute('data-pzt-tab')){activePublicTab=b.dataset.pztTab;return renderDetail();}
    if(b.hasAttribute('data-pzt-admin-tab')){activeAdminTab=b.dataset.pztAdminTab||'overview';return renderAdminDetail();}
    if(b.hasAttribute('data-pzt-admin-refresh'))return loadAdminList(true);
    if(b.hasAttribute('data-pzt-admin-detail')){await showAdminDetail(b.dataset.pztAdminDetail);return;}
    if(b.hasAttribute('data-pzt-admin-delete')){await deleteTournament(b.dataset.pztAdminDelete);return;}
    if(b.hasAttribute('data-pzt-delete-current')){await deleteTournament(currentId);return;}
    if(b.hasAttribute('data-pzt-admin-refresh-detail')){await refreshCurrent();return;}
    if(b.dataset.pztDecision){const regId=b.dataset.pztReg,next=b.dataset.pztDecision;await optimisticTournamentMutation('registration_decision',{registration_id:regId,status:next},d=>{const r=(d.registrations||[]).find(x=>x.id===regId);if(r)r.status=next;});say('Đã cập nhật trạng thái đăng ký.','success');return;}
    if(b.dataset.pztCancelReg){const regId=b.dataset.pztCancelReg;await optimisticTournamentMutation('cancel_registration',{registration_id:regId},d=>{const r=(d.registrations||[]).find(x=>x.id===regId);if(r)r.status='cancelled';});say('Đã hủy đăng ký.','success');return;}
    if(b.dataset.pztStatus){const next=b.dataset.pztStatus;await optimisticTournamentMutation('status',{tournament_id:currentId,status:next},d=>{d.tournament.status=next;});void loadAdminList(true);say('Đã cập nhật trạng thái giải.','success');return;}
    if(b.dataset.pztRosterTemplate){
      const category=(current?.categories||[]).find(c=>String(c.id)===String(b.dataset.pztRosterTemplate));
      if(!category)throw new Error('Không tìm thấy nội dung thi đấu để tạo file mẫu.');
      downloadRosterTemplate(category);return;
    }
    if(b.dataset.pztImportRoster){
      const categoryId=b.dataset.pztImportRoster;
      const category=(current?.categories||[]).find(c=>String(c.id)===String(categoryId));
      if(!category)throw new Error('Không tìm thấy nội dung thi đấu cần nhập danh sách.');
      const textarea=document.querySelector(`[data-pzt-roster-text="${categoryId}"]`);
      const players=parseRosterText(textarea?.value||'',category.code);
      const preview=players.slice(0,5).map(p=>p.partner_name?`${p.name} / ${p.partner_name}`:p.name).join('\n');
      if(!confirm(`Nhập ${players.length} ${String(category.code).endsWith('_doubles')?'đội đôi':'vận động viên'} vào ${category.label}?\n\n${preview}${players.length>5?'\n…':''}\n\nCác dòng sẽ được thêm ở trạng thái Đã xác nhận. Nếu đã nhập tên bảng, hệ thống tạo sẵn bảng và gán đội. Lịch chưa có tỷ số có thể được tạo lại sau khi khóa danh sách. Tiếp tục nhập?`))return;
      b.disabled=true;b.textContent='ĐANG NHẬP...';
      try{const result=await api('import_roster',{category_id:categoryId,players});say(`Đã nhập ${result.imported||players.length} đội/VĐV. ${result.assigned_to_existing_groups||0} đã được gán bảng. Hãy khóa danh sách rồi lưu phân bảng để tạo lịch.`, 'success');void refreshCurrent(true);}
      finally{b.disabled=false;}
      return;
    }
    if(b.dataset.pztAppendRoster){
      const categoryId=b.dataset.pztAppendRoster;
      const category=(current?.categories||[]).find(c=>String(c.id)===String(categoryId));
      if(!category)throw new Error('Không tìm thấy nội dung thi đấu để bổ sung.');
      const textarea=document.querySelector(`[data-pzt-roster-text="${categoryId}"]`);
      const players=parseRosterText(textarea?.value||'',category.code);
      const preview=players.slice(0,5).map(p=>p.partner_name?`${p.name} / ${p.partner_name}`:p.name).join('\\n');
      if(!confirm(`Thêm ${players.length} ${String(category.code).endsWith('_doubles')?'đội đôi':'vận động viên'} vào giải đang mở?\\n\\n${preview}${players.length>5?'\\n…':''}\\n\\nLịch và kết quả cũ được giữ nguyên. Nếu sơ đồ Knock-out đã khóa, người mới sẽ nằm trong danh sách bổ sung và không bị chèn vào nhánh đang thi đấu. Tiếp tục?`))return;
      b.disabled=true;b.textContent='ĐANG BỔ SUNG...';
      try{const result=await api('append_roster',{category_id:categoryId,players});const tail=result.pending_group_assignment?' Người mới được lưu trong danh sách bổ sung; sơ đồ Knock-out hiện tại không thay đổi.':` Đã tạo ${result.new_group_fixtures||0} trận vòng bảng mới.`;say(`Đã thêm ${result.appended||players.length} đội/VĐV.${tail}`,'success');if(textarea)textarea.value='';void refreshCurrent(true);}
      finally{b.disabled=false;}
      return;
    }
    if(b.dataset.pztLock){await api('lock_registrations',{category_id:b.dataset.pztLock});say('Đã khóa danh sách và lưu snapshot DUPR hiện tại.','success');void refreshCurrent(true);return;}
    if(b.dataset.pztDraw){const id=b.dataset.pztDraw,count=Number(document.querySelector(`[data-pzt-groups="${id}"]`)?.value||4),adv=Number(document.querySelector(`[data-pzt-adv="${id}"]`)?.value||2),seed=!!document.querySelector(`[data-pzt-seeded="${id}"]`)?.checked;const existingGroupIds=(current?.groups||[]).filter(g=>g.category_id===id).map(g=>g.id);const hasAssigned=(current?.group_entries||[]).some(e=>existingGroupIds.includes(e.group_id));if(hasAssigned&&!confirm('Bốc thăm tự động sẽ xóa phân bảng đã nhập sẵn và tạo lại bảng theo số lượng bạn chọn. Bạn có chắc muốn tiếp tục?'))return;await api('draw_groups',{category_id:id,group_count:count,advancers_per_group:adv,seeded_by_dupr:seed});say('Đã chia bảng và tạo lịch vòng bảng.','success');void refreshCurrent(true);return;}
    if(b.dataset.pztPrepareManual){
      const categoryId=b.dataset.pztPrepareManual;
      const count=Number(document.querySelector(`[data-pzt-groups="${categoryId}"]`)?.value||4);
      const adv=Number(document.querySelector(`[data-pzt-adv="${categoryId}"]`)?.value||2);
      const groups=(current?.groups||[]).filter(g=>g.category_id===categoryId);
      const entries=(current?.group_entries||[]).filter(e=>groups.some(g=>g.id===e.group_id));
      if(entries.length&&!confirm('Tạo lại khung bảng thủ công sẽ xóa cách phân bảng hiện tại và lịch vòng bảng chưa có kết quả. Bạn có chắc muốn tiếp tục?'))return;
      if((current?.matches||[]).some(m=>m.category_id===categoryId&&(['completed','forfeit'].includes(m.status)||m.score_a!==null&&m.score_a!==undefined||m.score_b!==null&&m.score_b!==undefined)))throw new Error('Đã có tỷ số/kết quả. Không thể tạo lại bảng để tránh làm sai lịch sử.');
      b.disabled=true;b.textContent='ĐANG TẠO BẢNG...';
      try{
        const result=await api('prepare_manual_groups',{category_id:categoryId,group_count:count,advancers_per_group:adv});
        say(`Đã tạo ${result.groups||count} bảng trống. Hãy chọn bảng cho từng đội rồi bấm “Lưu danh sách bảng & tạo lịch”.`,'success');
        void refreshCurrent(true);
      }finally{b.disabled=false;b.textContent='＋ Tạo bảng để tự nhập đội';}
      return;
    }
    if(b.dataset.pztSaveGroupAssignments){
      const categoryId=b.dataset.pztSaveGroupAssignments;
      const panel=document.querySelector(`[data-pzt-assignment-panel="${categoryId}"]`);
      const controls=[...(panel?.querySelectorAll('[data-pzt-assignment-reg]')||[])];
      if(!controls.length)throw new Error('Không tìm thấy danh sách đội để phân bảng.');
      const assignments=controls.map(el=>({registration_id:el.dataset.pztAssignmentReg,group_id:el.value}));
      if(assignments.some(x=>!x.group_id))throw new Error('Hãy chọn bảng cho tất cả đội đã được duyệt.');
      b.disabled=true;b.textContent='ĐANG LƯU...';
      try{await api('save_group_assignments',{category_id:categoryId,assignments});say('Đã lưu danh sách bảng và cập nhật lại lịch vòng bảng.','success');void refreshCurrent(true);}
      finally{b.disabled=false;}
      return;
    }
    if(b.dataset.pztKo){await api('make_knockout',{category_id:b.dataset.pztKo});say('Đã tạo sơ đồ Knock-out. Xem trước rồi khóa sơ đồ khi đã đúng.','success');void refreshCurrent(true);return;}
    if(b.dataset.pztSwap){const panel=b.closest('[data-pzt-swap-panel]'),target=panel?.querySelector('[data-pzt-swap-target]')?.value;if(!target)throw new Error('Chọn trận cần đổi vị trí.');await api('swap_bracket_slots',{category_id:b.dataset.pztSwapCat,match_a_id:b.dataset.pztSwap,slot_a:panel.querySelector('[data-pzt-swap-own-slot]')?.value||'a',match_b_id:target,slot_b:panel.querySelector('[data-pzt-swap-other-slot]')?.value||'a'});say('Đã đổi vị trí đội trong sơ đồ.','success');void refreshCurrent(true);return;}
    if(b.dataset.pztLockBracket){if(!confirm('Khóa sơ đồ Knock-out? Sau khi khóa, không thể bốc thăm lại.'))return;await api('lock_bracket',{category_id:b.dataset.pztLockBracket});say('Đã khóa sơ đồ Knock-out.','success');void refreshCurrent(true);return;}
    if(b.dataset.pztRetryDupr){
      const matchId=b.dataset.pztRetryDupr,scoreA=Number(b.dataset.pztRetryScoreA),scoreB=Number(b.dataset.pztRetryScoreB);
      if(!Number.isInteger(scoreA)||!Number.isInteger(scoreB)||scoreA===scoreB)throw new Error('Không tìm thấy tỷ số hợp lệ để tính lại DUPR.');
      if(!confirm('Tạo/khôi phục hồ sơ vận động viên giải đấu và tính DUPR cho kết quả đã lưu này? Hệ thống sẽ chống tính trùng theo mã trận.'))return;
      b.disabled=true;b.textContent='ĐANG TÍNH...';
      try{const result=await api('record_result',{match_id:matchId,score_a:scoreA,score_b:scoreB,note:'Tính lại DUPR sau khi tạo hồ sơ VĐV giải đấu'});say(result.dupr_status==='applied'?'Đã tạo/khôi phục hồ sơ và cập nhật DUPR cho trận.':`Chưa cập nhật DUPR: ${result.skip_reason||'Thiếu dữ liệu hồ sơ.'}`,'success');void refreshCurrent(true);}
      finally{b.disabled=false;}
      return;
    }
    if(b.dataset.pztRevertResult){
      const matchId=b.dataset.pztRevertResult;
      if(!confirm('Hoàn tác kết quả và DUPR của trận này? Lịch sử sẽ được giữ trong audit log. Nếu VĐV đã có trận DUPR mới hơn, hệ thống sẽ yêu cầu hoàn tác các trận mới hơn trước.'))return;
      const result=await api('revert_result',{match_id:matchId,reason:'Chủ sân hoàn tác kết quả từ giao diện PEAKZONE'});
      say(result.dupr_reversed?'Đã hoàn tác điểm DUPR và kết quả trận.':'Đã hoàn tác kết quả trận; không có điểm DUPR cần khôi phục.','success');
      void refreshCurrent(true);return;
    }
    if(b.dataset.pztForfeit){if(!confirm('Xác nhận đội đối thủ bỏ cuộc và ghi nhận đội còn lại thắng?'))return;await api('forfeit_match',{match_id:b.dataset.pztMatchId,winner_slot:b.dataset.pztForfeit});say('Đã ghi nhận bỏ cuộc và cập nhật đội đi tiếp.','success');void refreshCurrent(true);return;}
    if(b.dataset.pztMatchStatus){await api('match_status',{match_id:b.dataset.pztMatchId,status:b.dataset.pztMatchStatus});say('Đã cập nhật trận đấu.','success');void refreshCurrent(true);return;}
    if(b.hasAttribute('data-pzt-finish')){
      if(!confirm('Xác nhận kết thúc giải và chốt thành tích?'))return;
      const oldLabel=b.textContent;b.disabled=true;b.textContent='ĐANG TỔNG KẾT...';
      try{
        await api('finish',{tournament_id:currentId});
        await refreshCurrent();
        say('Đã tổng hợp kết quả chính thức. Đang tạo poster xem trước.','success');
        try{await generatePosterPreview();}catch(posterError){say(`Đã kết thúc giải. Bạn có thể tạo poster sau: ${posterError.message}`,'info');}
      }finally{b.disabled=false;b.textContent=oldLabel;}
      return;
    }
    if(b.hasAttribute('data-pzt-poster')){b.disabled=true;b.textContent='ĐANG TẠO...';try{await generateAndPublishPoster();}finally{b.disabled=false;b.textContent='🎨 Tạo / xem trước poster';}return;}
  }catch(err){say(err.message,'error');} }
  function boot() { ensureDom(); bindTournamentRealtime(); $('pzt-launcher')?.remove(); if(ownerMode())renderAdminShell(); else { renderGuestRegistrationSection(); renderGuestTournamentSection(); } }
  document.addEventListener('DOMContentLoaded',()=>setTimeout(boot,500));
  window.setInterval(()=>{if(document.visibilityState==='hidden')return;const active=document.activeElement;if(active&&root()?.contains(active)&&/^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))return;if(isOpen&&currentId&&!refreshInFlight){refreshCurrent(true);return;}const tab=$('tab-tournaments');if(!ownerMode()&&tab&&!tab.classList.contains('hidden'))renderGuestTournamentSection(true);if(ownerMode()&&tab&&!tab.classList.contains('hidden')){if(currentId)refreshCurrent(true);else loadAdminList(true);}},45000);
  if(typeof pzAfter==='function'){pzAfter('switchTab',tab=>{if(tab==='tournaments')setTimeout(()=>{if(ownerMode())renderAdminShell(true);else{renderGuestRegistrationSection(true);renderGuestTournamentSection(true);}},0);});pzAfter('renderAll',()=>{if(ownerMode()&&$('tab-tournaments')&&!$('tab-tournaments').classList.contains('hidden')&&!$('pztCreateForm'))renderAdminShell();else if(!ownerMode())setTimeout(()=>{renderGuestRegistrationSection();renderGuestTournamentSection();},0);});}
  window.PZTournament={open:openPublic,openRegistration:()=>openPublic(true),refresh:refreshCurrent,refreshGuest:()=>renderGuestTournamentSection(true),refreshRegistration:()=>renderGuestRegistrationSection(true)};
})();
