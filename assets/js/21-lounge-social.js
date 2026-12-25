/* PEAKZONE 21 - PHÒNG ĐIỂM DANH, HÀNG CHỜ, CHAT, GAME VÀ GỌI 1:1
 * Dữ liệu lưu trong peakzone_state qua saveState() hiện có; không tạo bảng hay sửa RPC.
 * WebRTC dùng STUN công cộng; TURN riêng sẽ cần cấu hình nếu mạng NAT chặn kết nối.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const digits = v => String(v || '').replace(/\D/g, '');
  const esc = v => String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const meSession = () => window.session || (typeof session !== 'undefined' ? session : {});
  const guest = () => meSession().role === 'guest';
  const roomId = () => String(meSession().roomId || '');
  const myPlayer = () => {
    if (!guest()) return null;
    const s = meSession(), d = digits(s.phone);
    return (state.players || []).find(p => p.roomId === roomId() && digits(p.phone) === d && !p.left) || null;
  };
  const activePlayers = () => (state.players || []).filter(p => p.roomId === roomId() && !p.left && p.approved !== false);
  const save = () => { try { saveState(); renderAll(); } catch (e) { console.error('[PZ lounge] save', e); } };
  const toastSafe = (m, t) => { try { toast(m, t || 'info'); } catch (_) {} };
  const ensureCollections = () => {
    if (!Array.isArray(state.lobbyMessages)) state.lobbyMessages = [];
    if (!Array.isArray(state.lobbyCalls)) state.lobbyCalls = [];
    if (!Array.isArray(state.lobbyGames)) state.lobbyGames = [];
    const cutoff = Date.now() - 24*60*60*1000;
    state.lobbyCalls = state.lobbyCalls.filter(c => c.status !== 'ended' || Number(c.endedAt || c.updatedAt || c.createdAt) > cutoff).slice(-200);
    state.lobbyGames = state.lobbyGames.slice(-200);
    state.lobbyMessages = state.lobbyMessages.slice(-1000);
  };

  // Không cho khách tạo phòng ở bất kỳ đường giao diện/hàm JS nào.
  window.pzGuestLoginMode = function () {
    window.__gLoginMode = 'join';
    $('loginCreateBox')?.classList.add('hidden');
    $('loginRoomCodeWrap')?.classList.remove('hidden');
    $('loginQuickRoomWrap')?.classList.remove('hidden');
    const rc = $('loginRoomCode'); if (rc) rc.required = true;
    const btn = $('guestLoginSubmitBtn'); if (btn) btn.textContent = 'Vào Phòng Xé Vé →';
  };
  window.guestCreateRoom = async () => toastSafe('Khách không có quyền tạo phòng. Vui lòng chọn phòng do chủ sân mở.', 'error');
  window.pzGuestMakeRoom = () => { toastSafe('Chỉ chủ sân mới được tạo phòng.', 'error'); return null; };
  try { $('gLoginTabCreate')?.remove(); $('loginCreateBox')?.remove(); } catch (_) {}
  const style = document.createElement('style');
  style.textContent = `#gLoginTabCreate,#loginCreateBox,body.pz-guest-mode #btnHeaderCreateRoom,.pz-guest-create-room{display:none!important}#pzLounge{color:#edf7ff}#pzLounge .pz-lounge-card{background:#1a273a;border:1px solid #34465f;border-radius:15px;padding:13px}#pzLounge button{cursor:pointer}#pzLounge input,#pzLounge textarea,#pzLounge select{background:#202f44;color:#f2f7fc;border:1px solid #40516a;border-radius:9px;padding:8px;width:100%}#pzLounge .pz-primary{background:#10a987;color:white;border:0;border-radius:9px;padding:9px 12px;font-weight:800}#pzLounge .pz-muted{color:#a8b7c9}#pzLounge .pz-chat-log{max-height:230px;overflow:auto;display:flex;flex-direction:column;gap:7px}#pzLounge .pz-msg{background:#202f44;border:1px solid #34465f;border-radius:10px;padding:7px 9px;font-size:12px}#pzLounge .pz-board{display:grid;gap:2px;max-width:440px;margin:auto;grid-template-columns:repeat(8,minmax(0,1fr))}#pzLounge .pz-square{aspect-ratio:1;border-radius:2px;font-size:clamp(18px,4vw,30px);display:grid;place-items:center;padding:0}#pzLounge .pz-light{background:#d8e4d2;color:#152638}#pzLounge .pz-dark{background:#66836f;color:#fff}#pzLounge video{width:100%;max-height:220px;background:#07111f;border-radius:10px}#pzLounge .pz-ready{color:#b8f34b;font-weight:800}`;
  document.head.appendChild(style);

  function ensureCheckin() {
    if (!guest() || !roomId()) return;
    ensureCollections();
    const p = myPlayer();
    if (!p) return;
    if (!p.checkedInAt) { p.checkedInAt = Date.now(); p.queueReady = false; p.queueReadyAt = 0; save(); }
  }
  window.pzStartXeveQueue = async function () {
    if (!guest()) return toastSafe('Chức năng này dành cho khách trong phòng.', 'error');
    if (typeof refreshBeforeGuestWrite === 'function') await refreshBeforeGuestWrite();
    const p = myPlayer();
    if (!p) return toastSafe('Không tìm thấy lượt điểm danh của bạn. Hãy vào lại phòng.', 'error');
    const r = (state.rooms || []).find(x => x.id === roomId());
    const slots = activePlayers().length;
    if (r && slots > Number(r.maxSlots || 999)) return toastSafe('Phòng đã vượt số slot. Hãy liên hệ chủ sân.', 'error');
    p.checkedInAt = p.checkedInAt || Date.now(); p.queueReady = true; p.queueReadyAt = Date.now(); p.left = false;
    save(); toastSafe('Bạn đã vào hàng chờ xé vé. Hệ thống chỉ ghép những người đã sẵn sàng.', 'success');
  };
  window.pzStopXeveQueue = async function () {
    if (!guest()) return;
    if (typeof refreshBeforeGuestWrite === 'function') await refreshBeforeGuestWrite();
    const p = myPlayer(); if (!p) return;
    if (typeof busyPlayerIds === 'function' && busyPlayerIds().has(p.id)) return toastSafe('Bạn đang trong trận, chưa thể rời hàng chờ.', 'error');
    p.queueReady = false; p.queueReadyAt = 0; save(); toastSafe('Đã tạm dừng tham gia hàng chờ.', 'info');
  };

  function renderLounge() {
    if (!guest()) return;
    let home = $('guestHomeCard');
    // Đảm bảo container sảnh khách đã được tạo trước khi gắn sảnh chờ.
    // Một số luồng đăng nhập gọi render lounge trước renderGuestHomeCard.
    if (!home) {
      try { if (typeof renderGuestHomeCard === 'function') renderGuestHomeCard(); } catch (e) { console.warn('[PZ lounge] tạo guest home', e); }
      home = $('guestHomeCard');
    }
    if (!home) {
      const main = document.querySelector('#mainApp main') || document.querySelector('#mainApp') || document.querySelector('main');
      if (!main) return;
      home = document.createElement('div');
      home.id = 'guestHomeCard';
      home.className = 'pz-guest-app text-slate-200 space-y-4';
      main.prepend(home);
    }
    ensureCollections();
    const previousInput = $('pzLoungeChatInput');
    const previousValue = previousInput ? previousInput.value : '';
    const keepFocus = previousInput && document.activeElement === previousInput;
    const openGameId = $('pzBoardGame')?.dataset.game || '';
    let panel = $('pzLounge');
    if (!panel) { panel = document.createElement('section'); panel.id = 'pzLounge'; panel.className = 'space-y-3'; const nav = home.querySelector('.pz-guest-bottom-nav'); if (nav) home.insertBefore(panel, nav); else home.appendChild(panel); }
    const s = meSession(), p = myPlayer(), r = (state.rooms || []).find(x => x.id === roomId());
    if (!p || !r) { panel.innerHTML = '<div class="pz-lounge-card text-sm">Đang tải phòng điểm danh…</div>'; return; }
    const players = activePlayers().sort((a,b)=>(a.checkedInAt||0)-(b.checkedInAt||0));
    const ready = players.filter(x => x.queueReady).length;
    const cap = Math.max(1, Number(r.maxSlots) || 12);
    const mine = p.queueReady;
    const msgs = (state.lobbyMessages || []).filter(x => x.roomId === roomId()).slice(-60);
    const calls = (state.lobbyCalls || []).filter(x => x.roomId === roomId() && x.status !== 'ended');
    const incoming = calls.find(x => x.toPlayerId === p.id && x.status === 'ringing');
    const activeCall = calls.find(x => [x.fromPlayerId,x.toPlayerId].includes(p.id) && ['ringing','accepted'].includes(x.status));
    panel.innerHTML = `
      <div class="pz-lounge-card space-y-2">
        <div class="flex items-center justify-between gap-2"><b class="text-sm">🟢 PHÒNG ĐIỂM DANH • ${esc(r.code)}</b><span class="text-xs pz-muted">${players.length}/${cap} slot</span></div>
        <p class="text-xs pz-muted">Vào phòng là tự động điểm danh và giữ chỗ. Mất kết nối tạm thời không tự giải phóng slot.</p>
        <div class="rounded-lg border border-amber-400/40 bg-amber-400/10 p-3 space-y-1">
          <b class="text-xs text-amber-200">📢 QUY ĐỊNH PHÒNG ĐIỂM DANH</b>
          <p class="text-xs">Đề nghị anh chị em tham gia vui lòng tuân thủ các quy định sau:</p>
          <ul class="list-disc pl-5 text-xs space-y-1">
            <li>Không tổ chức, tham gia hoặc lôi kéo cá cược, cá độ dưới mọi hình thức.</li>
            <li>Không sử dụng tiền hoặc lợi ích vật chất để đặt cược vào kết quả trận đấu.</li>
            <li>Tôn trọng mọi người chơi, giữ thái độ văn minh và giao lưu lành mạnh.</li>
            <li>Không có hành vi gây mất trật tự, xúc phạm hoặc làm ảnh hưởng đến trải nghiệm của người khác.</li>
          </ul>
          <p class="text-xs font-semibold">Mong anh chị em cùng xây dựng cộng đồng PeakZone văn minh, lành mạnh và đoàn kết. Trân trọng!</p>
        </div>
        <div class="flex items-center justify-between gap-2"><span class="text-xs">Đã sẵn sàng xé vé: <b class="pz-ready">${ready}</b>/${players.length}</span>
          ${mine ? '<button class="px-3 py-2 rounded-lg bg-amber-500/20 text-amber-200 text-xs font-bold" onclick="pzStopXeveQueue()">TẠM DỪNG</button>' : '<button class="pz-primary" onclick="pzStartXeveQueue()">▶ BẮT ĐẦU XÉ VÉ</button>'}
        </div>
        <div class="space-y-1"><b class="text-xs">Danh sách người đang điểm danh</b>
          ${players.map((x,i)=>`<div class="flex items-center justify-between gap-2 text-xs rounded-lg bg-[#202f44] px-2.5 py-2"><span>${i+1}. ${esc(x.name)} <span class="pz-muted">• DUPR ${esc(Number(x.duprDoubles ?? x.dupr ?? 2.0).toFixed(3))}</span></span><span class="${x.queueReady?'pz-ready':'pz-muted'}">${x.queueReady?'✓ Sẵn sàng':'Đang chờ'}</span></div>`).join('')}
        </div>
      </div>
      <div class="pz-lounge-card space-y-2">
        <div class="flex items-center justify-between"><b class="text-sm">💬 Trò chuyện phòng</b><span class="text-[10px] pz-muted">Tin nhắn hiển thị cho người trong phòng</span></div>
        <div id="pzLoungeChatLog" class="pz-chat-log">${msgs.map(m=>`<div class="pz-msg"><div class="flex justify-between gap-2"><b>${esc(m.name)}</b><span class="pz-muted">${new Date(m.at).toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit'})}</span></div><div class="whitespace-pre-wrap break-words">${esc(m.text)}</div></div>`).join('') || '<p class="text-xs pz-muted">Chưa có tin nhắn. Hãy bắt đầu trò chuyện!</p>'}</div>
        <form id="pzLoungeChatForm" class="flex gap-2"><input id="pzLoungeChatInput" maxlength="500" placeholder="Nhập tin nhắn…" autocomplete="off"><button class="pz-primary" type="submit">Gửi</button></form>
      </div>
      <div class="pz-lounge-card space-y-2">
        <b class="text-sm">🎮 Góc giải trí</b>
        <div class="grid grid-cols-2 gap-2"><button class="pz-primary" type="button" onclick="pzOpenBoardGame('chess')">♟️ Cờ vua</button><button class="pz-primary" type="button" onclick="pzOpenBoardGame('xiangqi')">🀄 Cờ tướng</button></div>
        <p class="text-[10px] pz-muted">Tạo bàn chơi và mời người trong cùng phòng. Bản bàn cờ lượt đi sẽ được đồng bộ trong phòng.</p>
      </div>
      <div class="pz-lounge-card space-y-2">
        <b class="text-sm">📞 Gọi thoại / video trong phòng</b>
        <select id="pzCallTarget"><option value="">Chọn người để gọi…</option>${players.filter(x=>x.id!==p.id).map(x=>`<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('')}</select>
        <div class="grid grid-cols-2 gap-2"><button type="button" class="pz-primary" onclick="pzStartCall('audio')">📞 Gọi thoại</button><button type="button" class="pz-primary" onclick="pzStartCall('video')">🎥 Gọi video</button></div>
        ${incoming ? `<div class="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-2 text-xs">${esc((state.players||[]).find(x=>x.id===incoming.fromPlayerId)?.name||'Khách')} đang gọi ${incoming.type==='video'?'video':'thoại'} <button class="pz-primary mt-2 w-full" onclick="pzAcceptCall('${esc(incoming.id)}')">NHẬN CUỘC GỌI</button></div>`:''}
        ${activeCall ? `<button type="button" class="w-full rounded-lg bg-rose-600 text-white p-2 text-xs font-bold" onclick="pzHangupCall('${esc(activeCall.id)}')">KẾT THÚC CUỘC GỌI</button>`:''}
        <div id="pzCallMedia" class="grid grid-cols-2 gap-2"></div>
        <p class="text-[10px] pz-muted">Trình duyệt sẽ hỏi quyền micro/camera khi bạn bắt đầu hoặc nhận cuộc gọi. Cần HTTPS. Một số mạng cần máy chủ TURN để kết nối ổn định.</p>
      </div>
      <div class="space-y-1">${(state.lobbyGames||[]).filter(g=>g.roomId===roomId()).map(g=>`<div class="flex items-center justify-between gap-2 text-xs rounded-lg bg-[#202f44] p-2"><span>${g.type==='chess'?'♟️ Cờ vua':'🀄 Cờ tướng'} • ${esc(playerById(g.playerA)?.name||'')} vs ${esc(playerById(g.playerB)?.name||'')}</span>${g.status==='invited'&&g.playerB===p.id?`<button class="pz-primary" onclick="pzAcceptGame('${esc(g.id)}')">Nhận lời</button>`:g.status==='playing'?`<button class="pz-primary" onclick="pzShowGame('${esc(g.id)}')">Mở bàn</button>`:`<span class="pz-muted">${g.status==='ended'?'Đã kết thúc':'Chờ đối thủ'}</span>`}</div>`).join('')}</div>
      <div id="pzBoardGame" class="pz-lounge-card hidden space-y-2"></div>`;
    $('pzLoungeChatForm')?.addEventListener('submit', sendChat);
    const inputNow = $('pzLoungeChatInput'); if (inputNow) { inputNow.value = previousValue; if (keepFocus) inputNow.focus(); }
    const log = $('pzLoungeChatLog'); if (log) log.scrollTop = log.scrollHeight;
    if (openGameId) renderBoard(openGameId);
    if (incoming) showIncomingCall(incoming);
    if (localStream) attachLocal(); if (remoteStream) attachRemote(remoteStream);
    if (activeCall) ensureCallMedia(activeCall);
  }
  async function sendChat(e) {
    e.preventDefault(); if (!guest()) return;
    const input = $('pzLoungeChatInput'), text = String(input?.value || '').trim().slice(0,500); if (!text) return;
    if (typeof refreshBeforeGuestWrite === 'function') await refreshBeforeGuestWrite();
    const p = myPlayer(); if (!p) return;
    ensureCollections(); state.lobbyMessages.push({id:'lm_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),roomId:roomId(),playerId:p.id,name:p.name,text,at:Date.now()});
    state.lobbyMessages = state.lobbyMessages.slice(-1000); if (input) input.value=''; save();
  }

  // WebRTC 1:1; SDP được trao đổi qua state dùng chung của phòng. Không lưu media stream.
  let peer = null, localStream = null, remoteStream = null, activeCallId = null;
  const rtcConfig = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }] };
  const waitIce = pc => new Promise(resolve => {
    if (pc.iceGatheringState === 'complete') return resolve();
    const timer = setTimeout(resolve, 9000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); } });
  });
  async function getMedia(type) {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Trình duyệt không hỗ trợ micro/camera hoặc trang chưa dùng HTTPS.');
    return navigator.mediaDevices.getUserMedia({audio:true,video:type==='video'});
  }
  function playerById(id) { return (state.players||[]).find(x=>x.id===id); }
  window.pzStartCall = async function(type) {
    if (!guest()) return;
    const p=myPlayer(), target=$('pzCallTarget')?.value;
    if (!p || !target || target===p.id) return toastSafe('Hãy chọn người cần gọi.', 'error');
    if (typeof refreshBeforeGuestWrite==='function') await refreshBeforeGuestWrite();
    ensureCollections();
    if ((state.lobbyCalls||[]).some(c=>c.roomId===roomId()&&c.status!=='ended'&&[c.fromPlayerId,c.toPlayerId].includes(p.id))) return toastSafe('Bạn đang có cuộc gọi chưa kết thúc.', 'error');
    try {
      localStream=await getMedia(type); peer=new RTCPeerConnection(rtcConfig); activeCallId='call_'+Date.now()+'_'+Math.random().toString(36).slice(2,7);
      localStream.getTracks().forEach(t=>peer.addTrack(t,localStream));
      peer.ontrack=e=>attachRemote(e.streams[0]);
      peer.onconnectionstatechange=()=>{if(peer&&['failed','disconnected','closed'].includes(peer.connectionState)) toastSafe('Kết nối cuộc gọi bị gián đoạn.', 'error');};
      const offer=await peer.createOffer(); await peer.setLocalDescription(offer); await waitIce(peer);
      state.lobbyCalls.push({id:activeCallId,roomId:roomId(),fromPlayerId:p.id,toPlayerId:target,type,status:'ringing',offer:peer.localDescription.sdp,createdAt:Date.now(),updatedAt:Date.now()});
      save(); attachLocal(); toastSafe('Đã gửi lời mời gọi. Đang chờ người kia nhận…','success');
    } catch(e) { cleanupMedia(); toastSafe(e.message||'Không thể bắt đầu cuộc gọi.','error'); }
  };
  window.pzAcceptCall = async function(id) {
    if (!guest()) return;
    if (typeof refreshBeforeGuestWrite==='function') await refreshBeforeGuestWrite();
    const p=myPlayer(), c=(state.lobbyCalls||[]).find(x=>x.id===id&&x.toPlayerId===p?.id&&x.status==='ringing');
    if (!c) return toastSafe('Lời mời gọi đã hết hạn.','error');
    try {
      localStream=await getMedia(c.type); peer=new RTCPeerConnection(rtcConfig); activeCallId=id;
      localStream.getTracks().forEach(t=>peer.addTrack(t,localStream)); peer.ontrack=e=>attachRemote(e.streams[0]);
      await peer.setRemoteDescription({type:'offer',sdp:c.offer});
      const answer=await peer.createAnswer(); await peer.setLocalDescription(answer); await waitIce(peer);
      c.answer=peer.localDescription.sdp; c.status='accepted'; c.acceptedAt=Date.now(); c.updatedAt=Date.now(); save(); attachLocal(); toastSafe('Đã nhận cuộc gọi.','success');
    } catch(e) { cleanupMedia(); toastSafe(e.message||'Không thể nhận cuộc gọi.','error'); }
  };
  window.pzHangupCall = async function(id) {
    if (typeof refreshBeforeGuestWrite==='function') await refreshBeforeGuestWrite();
    const p=myPlayer(), c=(state.lobbyCalls||[]).find(x=>x.id===id&&[x.fromPlayerId,x.toPlayerId].includes(p?.id));
    if (c) { c.status='ended'; c.endedAt=Date.now(); c.updatedAt=Date.now(); save(); }
    cleanupMedia(); toastSafe('Đã kết thúc cuộc gọi.','info');
  };
  function cleanupMedia() { try { peer?.close(); } catch(_){} peer=null; try { localStream?.getTracks().forEach(t=>t.stop()); } catch(_){} localStream=null; remoteStream=null; activeCallId=null; const box=$('pzCallMedia'); if(box)box.innerHTML=''; }
  function attachLocal() {
    const box=$('pzCallMedia'); if(!box||!localStream)return;
    let v=$('pzLocalVideo'); if(!v){v=document.createElement('video');v.id='pzLocalVideo';v.autoplay=true;v.muted=true;v.playsInline=true;box.appendChild(v);} v.srcObject=localStream;
  }
  function attachRemote(stream) {
    remoteStream=stream; const box=$('pzCallMedia'); if(!box)return;
    let v=$('pzRemoteVideo'); if(!v){v=document.createElement('video');v.id='pzRemoteVideo';v.autoplay=true;v.playsInline=true;box.appendChild(v);} v.srcObject=stream;
  }
  function showIncomingCall(c) { if (c.id===activeCallId) return; }
  async function ensureCallMedia(c) {
    if (!guest() || !peer || activeCallId!==c.id || !c.answer || peer.currentRemoteDescription) return;
    if (c.fromPlayerId===myPlayer()?.id) {
      try { await peer.setRemoteDescription({type:'answer',sdp:c.answer}); } catch(e) { console.warn('[PZ call answer]',e); }
    }
  }
  function pollCalls() {
    if (!guest()) return;
    if (activeCallId) { const live=(state.lobbyCalls||[]).find(x=>x.id===activeCallId); if(!live||live.status==='ended') cleanupMedia(); }
    const p=myPlayer(); if(!p)return;
    ensureCollections();
    const c=(state.lobbyCalls||[]).find(x=>x.roomId===roomId()&&x.fromPlayerId===p.id&&x.status==='accepted'&&x.answer);
    if(c) ensureCallMedia(c);
    const ringing=(state.lobbyCalls||[]).find(x=>x.roomId===roomId()&&x.toPlayerId===p.id&&x.status==='ringing');
    if(ringing&&!$('pzIncomingCallToast')) {
      const b=document.createElement('div');b.id='pzIncomingCallToast';b.style.cssText='position:fixed;z-index:99999;bottom:90px;left:12px;right:12px;background:#123b36;border:1px solid #10a987;border-radius:14px;padding:12px;color:white;box-shadow:0 8px 28px #0008';
      b.innerHTML=`<b>📞 ${esc(playerById(ringing.fromPlayerId)?.name||'Khách')} đang gọi ${ringing.type==='video'?'video':'thoại'}</b><div class="flex gap-2 mt-2"><button id="pzCallAcceptQuick" style="background:#10a987;padding:8px;border-radius:8px;flex:1">Nhận</button><button id="pzCallDismissQuick" style="background:#475569;padding:8px;border-radius:8px;flex:1">Để sau</button></div>`;
      document.body.appendChild(b); $('pzCallAcceptQuick').onclick=()=>{b.remove();window.pzAcceptCall(ringing.id);}; $('pzCallDismissQuick').onclick=()=>b.remove();
    }
  }

  // Bàn cờ lượt đi dùng dữ liệu state; hỗ trợ các nước đi cơ bản, không phải engine thi đấu chuẩn FIDE.
  const chessStart = () => ['rnbqkbnr','pppppppp','........','........','........','........','PPPPPPPP','RNBQKBNR'].map(x=>x.split(''));
  const chessGlyph = {K:'♔',Q:'♕',R:'♖',B:'♗',N:'♘',P:'♙',k:'♚',q:'♛',r:'♜',b:'♝',n:'♞',p:'♟'};
  const xiangStart = () => {
    const b=Array.from({length:10},()=>Array(9).fill('.'));
    const top=['車','馬','象','士','將','士','象','馬','車'],bot=['俥','傌','相','仕','帥','仕','相','傌','俥'];
    top.forEach((x,i)=>{b[0][i]=x;b[9][i]=bot[i];}); b[2][1]='砲';b[2][7]='砲';b[7][1]='炮';b[7][7]='炮';[0,2,4,6,8].forEach(i=>{b[3][i]='卒';b[6][i]='兵';});return b;
  };
  function gameMoveAllowed(g,fr,fc,tr,tc) {
    const b=g.board, piece=b[fr]?.[fc]; if(!piece||piece==='.'||b[tr]?.[tc]===undefined)return false;
    if(g.type==='chess'){
      const white=piece===piece.toUpperCase(), target=b[tr][tc]; if(target!=='.'&&(target===target.toUpperCase())===white)return false;
      const dr=tr-fr,dc=tc-fc,ad=Math.abs(dc),ar=Math.abs(dr),kind=piece.toUpperCase();
      const clear=(sr,sc)=>{let y=fr+sr,x=fc+sc;while(y!==tr||x!==tc){if(b[y][x]!=='.')return false;y+=sr;x+=sc;}return true;};
      if(kind==='P'){const dir=white?-1:1,start=white?6:1;if(dc===0&&target==='.'&&dr===dir)return true;if(dc===0&&target==='.'&&fr===start&&dr===2*dir&&b[fr+dir][fc]==='.')return true;return ad===1&&dr===dir&&target!=='.';}
      if(kind==='N')return (ar===2&&ad===1)||(ar===1&&ad===2);
      if(kind==='K')return Math.max(ar,ad)===1;
      if(kind==='R'&&(dr===0||dc===0))return clear(Math.sign(dr),Math.sign(dc));
      if(kind==='B'&&ar===ad)return clear(Math.sign(dr),Math.sign(dc));
      if(kind==='Q'&&(dr===0||dc===0||ar===ad))return clear(Math.sign(dr),Math.sign(dc));
      return false;
    }
    // Xiangqi movement basics: 車/俥, 馬/傌, 象/相, 士/仕, 將/帥, 炮/砲, 卒/兵.
    const red='俥傌相仕帥炮兵'.includes(piece), target=b[tr][tc];
    if(target!=='.'&&('俥傌相仕帥炮兵'.includes(target)===red))return false;
    const dr=tr-fr,dc=tc-fc,ar=Math.abs(dr),ac=Math.abs(dc),path=(sr,sc)=>{let y=fr+sr,x=fc+sc,n=0;while(y!==tr||x!==tc){if(b[y][x]!=='.')n++;y+=sr;x+=sc;}return n;};
    if('車俥'.includes(piece))return (dr===0||dc===0)&&path(Math.sign(dr),Math.sign(dc))===0;
    if('馬傌'.includes(piece))return (ar===2&&ac===1&&b[fr+Math.sign(dr)][fc]==='.')||(ar===1&&ac===2&&b[fr][fc+Math.sign(dc)]==='.');
    if('象相'.includes(piece))return ar===2&&ac===2&&b[fr+dr/2][fc+dc/2]==='.'&&(red?tr>=5:tr<=4);
    if('士仕'.includes(piece))return ar===1&&ac===1&&tc>=3&&tc<=5&&(red?tr>=7:tr<=2);
    if('將帥'.includes(piece))return ar+ac===1&&tc>=3&&tc<=5&&(red?tr>=7:tr<=2);
    if('炮砲'.includes(piece))return (dr===0||dc===0)&&(target==='.'?path(Math.sign(dr),Math.sign(dc))===0:path(Math.sign(dr),Math.sign(dc))===1);
    if('卒兵'.includes(piece)){const forward=red?-1:1, crossed=red?fr<=4:fr>=5;return (dr===forward&&dc===0)||(crossed&&dr===0&&ac===1);}
    return false;
  }
  window.pzOpenBoardGame = function(type) {
    if(!guest())return;
    const p=myPlayer(); if(!p)return;
    ensureCollections();
    const opponents=activePlayers().filter(x=>x.id!==p.id);
    if(!opponents.length)return toastSafe('Cần có người khác trong phòng để tạo bàn chơi.','error');
    const choice=prompt('Nhập số thứ tự người muốn mời:\n'+opponents.map((x,i)=>(i+1)+'. '+x.name).join('\n'));
    if(choice===null)return; const opponent=opponents[Number(choice)-1]; if(!opponent)return toastSafe('Lựa chọn không hợp lệ.','error');
    const g={id:'game_'+Date.now(),roomId:roomId(),type,playerA:p.id,playerB:opponent.id,turn:'A',board:type==='chess'?chessStart():xiangStart(),status:'invited',moves:[],createdAt:Date.now()};
    state.lobbyGames.push(g); save(); toastSafe('Đã gửi lời mời chơi. Đối phương cần chấp nhận trước khi bắt đầu.','success');
  };
  window.pzAcceptGame = async function(id){if(typeof refreshBeforeGuestWrite==='function')await refreshBeforeGuestWrite();const p=myPlayer(),g=(state.lobbyGames||[]).find(x=>x.id===id&&x.playerB===p?.id&&x.status==='invited');if(!g)return toastSafe('Lời mời không còn hiệu lực.','error');g.status='playing';g.acceptedAt=Date.now();save();renderBoard(id);};
  window.pzShowGame = function(id){const g=(state.lobbyGames||[]).find(x=>x.id===id&&x.roomId===roomId()&&x.status==='playing');if(g)renderBoard(id);};
  function renderBoard(id) {
    const box=$('pzBoardGame'); if(!box)return;
    const g=(state.lobbyGames||[]).find(x=>x.id===id); if(!g)return;
    const p=myPlayer(), mine=p?.id===g.playerA?'A':p?.id===g.playerB?'B':'';
    const isChess=g.type==='chess', rows=g.board.length, cols=g.board[0].length;
    const cells=g.board.map((row,y)=>row.map((piece,x)=>`<button type="button" class="pz-square ${(y+x)%2?'pz-dark':'pz-light'}" data-y="${y}" data-x="${x}" aria-label="${y+1},${x+1}">${piece==='.'?'':isChess?(chessGlyph[piece]||piece):piece}</button>`).join('')).join('');
    box.classList.remove('hidden'); box.dataset.game=id; box.innerHTML=`<div class="flex items-center justify-between"><b>${isChess?'♟️ Cờ vua':'🀄 Cờ tướng'}</b><button type="button" onclick="document.getElementById('pzBoardGame').classList.add('hidden')" class="text-xs">Đóng</button></div><p class="text-xs pz-muted">${esc(playerById(g.playerA)?.name)} vs ${esc(playerById(g.playerB)?.name)} • Lượt ${g.turn==='A'?'A':'B'} ${mine===g.turn?'(đến lượt bạn)':''}</p><div class="pz-board" style="grid-template-columns:repeat(${cols},minmax(0,1fr))">${cells}</div><p class="text-[10px] pz-muted">Bản thử nghiệm: hỗ trợ nước đi cơ bản; chưa xử lý đầy đủ chiếu, chiếu bí, nhập thành, bắt tốt qua đường và luật thi đấu nâng cao.</p>`;
    box.querySelectorAll('.pz-square').forEach(btn=>btn.addEventListener('click',()=>selectGameSquare(g.id,Number(btn.dataset.y),Number(btn.dataset.x))));
  }
  let selectedSquare=null;
  async function selectGameSquare(id,y,x) {
    if(typeof refreshBeforeGuestWrite==='function')await refreshBeforeGuestWrite();
    const g=(state.lobbyGames||[]).find(z=>z.id===id),p=myPlayer(); if(!g||!p)return;
    const side=p.id===g.playerA?'A':p.id===g.playerB?'B':''; if(side!==g.turn||g.status!=='playing')return toastSafe('Chưa đến lượt của bạn.','error');
    if(!selectedSquare){const piece=g.board[y][x];if(piece==='.')return;const own=g.type==='chess'?(side==='A'?piece===piece.toUpperCase():piece===piece.toLowerCase()):(side==='A'?'俥傌相仕帥炮兵':'車馬象士將砲卒').includes(piece);if(!own)return;selectedSquare=[y,x];renderBoard(id);const box=$('pzBoardGame');box.querySelectorAll('.pz-square')[y*g.board[0].length+x].style.outline='3px solid #facc15';return;}
    const [fy,fx]=selectedSquare; selectedSquare=null;
    if(gameMoveAllowed(g,fy,fx,y,x)){const piece=g.board[fy][fx];g.board[y][x]=piece;g.board[fy][fx]='.';if(g.type==='chess'&&piece.toUpperCase()==='P'&&(y===0||y===7))g.board[y][x]=piece===piece.toUpperCase()?'Q':'q';g.moves.push({from:[fy,fx],to:[y,x],by:p.id,at:Date.now()});g.turn=side==='A'?'B':'A';g.updatedAt=Date.now();save();renderBoard(id);}else renderBoard(id);
  }

  // Khi ghép trận, người đã vào sân rời hàng chờ; phải tự bấm sẵn sàng cho lượt tiếp theo.
  const oldAutoPair = autoPairMatch;
  autoPairMatch = function(roomIdArg,silent) {
    const rid=typeof roomIdArg==='string'?roomIdArg:(selectedRoomId||roomId());
    if(typeof refreshBeforeGuestWrite==='function'&&guest()) { /* caller handles refresh */ }
    const before=new Set((state.matches||[]).map(m=>m.id));
    const result=oldAutoPair.apply(this,arguments);
    const created=(state.matches||[]).filter(m=>!before.has(m.id)&&m.roomId===rid);
    created.forEach(m=>[...(m.teamA||[]),...(m.teamB||[])].forEach(id=>{const x=(state.players||[]).find(z=>z.id===id);if(x){x.queueReady=false;x.queueReadyAt=0;x.lastQueuedMatchAt=Date.now();}}));
    if(created.length)saveState();
    return result;
  };
  // Pool thông minh và ghép tự động chỉ nhận người đã tự bấm BẮT ĐẦU XÉ VÉ.
  const oldSmartQueue = getSmartQueue;
  getSmartQueue = function(r) { return oldSmartQueue(r).filter(p=>!p.left&&p.queueReady===true); };
  // Các phòng đã có từ trước không tự vào hàng chờ; khách chủ động bấm nút.
  const oldGuestPair = guestPairMatch;
  guestPairMatch = async function(){ const p=myPlayer(); if(!p?.queueReady)return toastSafe('Hãy bấm BẮT ĐẦU XÉ VÉ trước khi vào hàng chờ.','error'); return oldGuestPair.apply(this,arguments); };

  // Check-in khi đăng nhập; tạm ngắt mạng không tự giải phóng slot.
  const oldLogin = handleGuestLogin;
  handleGuestLogin = async function(e) {
    window.__gLoginMode='join';
    const result=await oldLogin.apply(this,arguments);
    setTimeout(()=>{try{ensureCheckin();renderLounge();}catch(err){console.warn('[PZ checkin]',err);}},250);
    return result;
  };
  const oldRenderGuest = renderGuestHomeCard;
  renderGuestHomeCard = function(){ const result=oldRenderGuest.apply(this,arguments); try{renderLounge();}catch(e){console.warn('[PZ lounge render]',e);} return result; };
  const oldLogout = logout;
  logout = function(){ cleanupMedia(); return oldLogout.apply(this,arguments); };
  if (typeof window.vtLeave === 'function') {
    const oldLeave = window.vtLeave;
    window.vtLeave = async function(){ const p=myPlayer(), pid=p?.id; const result=await oldLeave.apply(this,arguments); if(pid){const left=(state.players||[]).find(x=>x.id===pid);if(left){left.queueReady=false;left.queueReadyAt=0;saveState();}} return result; };
  }

  // Rerender social state when Realtime updates the shared state.
  setInterval(()=>{try{if(guest()){ensureCollections();renderLounge();pollCalls();}}catch(e){}},2500);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&guest()){try{refreshBeforeGuestWrite().then(()=>{ensureCheckin();renderLounge();pollCalls();});}catch(e){}}});
  document.addEventListener('DOMContentLoaded',()=>{if(guest())setTimeout(()=>{ensureCheckin();renderLounge();},300);});
  // Render again after the main app becomes visible; supports restored guest sessions.
  const pzRenderRetry = () => { if (guest() && !$('pzLounge')) { try { ensureCheckin(); renderLounge(); } catch (e) { console.warn('[PZ lounge retry]', e); } } };
  setTimeout(pzRenderRetry, 800);
  setTimeout(pzRenderRetry, 1800);
})();
