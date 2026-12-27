(function(){
  'use strict';
  const PZ_VAPID_PUBLIC_KEY='BGAPrzbZ_KNppibMxGsbp73Qs2TxiYDUfitY1qsFHJAIpBsIGogxh6BYFDtOUFCXRvGkDn7ZHhZ2ofR3yJphtFU';
  const PZ_PUSH_FUNCTION='pz-send-push';
  const $=id=>document.getElementById(id);
  const b64ToBytes=value=>{const pad='='.repeat((4-value.length%4)%4);const raw=atob((value+pad).replace(/-/g,'+').replace(/_/g,'/'));return Uint8Array.from(raw,c=>c.charCodeAt(0));};
  const isGuest=()=>typeof session!=='undefined'&&session&&session.role==='guest';
  const isAdmin=()=>typeof session!=='undefined'&&session&&session.role==='admin';
  const courtCode=()=>typeof courtKey==='function'?courtKey():'PZ-HN01';
  const phone=()=>typeof session!=='undefined'&&session?String(session.phone||''):'';
  const ownerToken=()=>sessionStorage.getItem('pz_push_owner_session')||'';
  const PUSH_PERMISSION_PROMPT_KEY='pz_push_permission_prompted_v1';
  const readLocalFlag=(key)=>{try{return localStorage.getItem(key)||'';}catch(_){return '';}};
  async function hasBrowserPushSubscription(){
    if(!('Notification'in window)||Notification.permission!=='granted'||!('serviceWorker'in navigator)||!('PushManager'in window))return false;
    try{
      const registration=await navigator.serviceWorker.getRegistration('/');
      if(!registration?.pushManager)return false;
      const subscription=await registration.pushManager.getSubscription();
      return !!(subscription&&subscription.endpoint);
    }catch(_){return false;}
  }
  window.pzIsPushEnabled=async function(role){
    if(role==='guest'){
      const native=!!(window.Capacitor&&(window.Capacitor.isNativePlatform?.()||['ios','android'].includes(window.Capacitor.getPlatform?.())));
      if(native)return readLocalFlag('pz_native_call_notifications_enabled')==='1'||readLocalFlag('pz_native_call_notifications_permission')==='1';
      if(!phone()||readLocalFlag('pz_push_on')!==phone())return false;
    }else if(role==='admin'){
      if(readLocalFlag('pz_push_admin_on')!=='1')return false;
    }else return false;
    return hasBrowserPushSubscription();
  };
  let permissionRequestInFlight=null;
  async function requestNotificationPermissionOnce(){
    if(Notification.permission==='granted')return 'granted';
    if(Notification.permission==='denied')throw new Error('Quyền thông báo đã bị chặn. Hãy bật lại trong cài đặt trang của trình duyệt.');
    let alreadyAsked=false;
    try{alreadyAsked=localStorage.getItem(PUSH_PERMISSION_PROMPT_KEY)==='1';}catch(e){}
    if(alreadyAsked)throw new Error('PEAKZONE đã hỏi quyền thông báo một lần. Để bật, hãy cho phép thông báo trong cài đặt trình duyệt.');
    if(permissionRequestInFlight)return permissionRequestInFlight;
    try{localStorage.setItem(PUSH_PERMISSION_PROMPT_KEY,'1');}catch(e){}
    permissionRequestInFlight=Notification.requestPermission();
    try{return await permissionRequestInFlight;}finally{permissionRequestInFlight=null;}
  }
  async function api(payload,auth=ownerToken()){
    const code=String(payload?.court_code||courtCode()||'').trim().toUpperCase();
    const response=await fetch(SUPABASE_URL+'/functions/v1/'+PZ_PUSH_FUNCTION,{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+(auth||SUPABASE_KEY)},body:JSON.stringify({...payload,court_code:code})});
    const result=await response.json().catch(()=>({}));if(!response.ok)throw new Error(result.error||result.message||('HTTP '+response.status));return result;
  }
  const communityContext=()=>{try{return typeof window.PZLobbyCommunityContext==='function'?window.PZLobbyCommunityContext():null;}catch(_){return null;}};
  let memberLinkInFlight=null, lastMemberLinkKey='', lastMemberLinkAt=0;
  async function linkCurrentMemberSubscription(options={}){
    const ctx=communityContext();
    const memberId=String(ctx?.memberId||ctx?.id||'');
    if(!ctx?.token||!ctx?.court||!memberId)return {ok:false,skipped:'lobby_not_ready'};
    if(!('serviceWorker'in navigator)||!('PushManager'in window))return {ok:false,skipped:'push_not_supported'};
    if(memberLinkInFlight)return memberLinkInFlight;
    const task=(async()=>{
      const registration=await navigator.serviceWorker.getRegistration('/')||await navigator.serviceWorker.ready;
      const subscription=await registration?.pushManager?.getSubscription();
      if(!subscription)return {ok:false,skipped:'no_push_subscription'};
      const j=subscription.toJSON();
      if(!j.endpoint||!j.keys?.p256dh||!j.keys?.auth)throw new Error('Thiết bị chưa có Push Subscription hợp lệ.');
      const linkKey=[String(ctx.court).toUpperCase(),memberId,String(ctx.token),j.endpoint].join('|');
      if(!options.force&&linkKey===lastMemberLinkKey&&Date.now()-lastMemberLinkAt<60000)return {ok:true,linked:true,cached:true};
      const result=await api({
        action:'link_member_subscription',court_code:ctx.court,p_token:String(ctx.token),
        endpoint:j.endpoint,p256dh:j.keys.p256dh,auth:j.keys.auth
      },SUPABASE_KEY);
      if(!result?.ok)throw new Error(result?.error||'Máy chủ chưa liên kết thiết bị với thành viên trong sảnh.');
      lastMemberLinkKey=linkKey;lastMemberLinkAt=Date.now();
      return {...result,linked:true};
    })();
    memberLinkInFlight=task;
    try{return await task;}finally{if(memberLinkInFlight===task)memberLinkInFlight=null;}
  }
  window.pzLinkCurrentPushMember=linkCurrentMemberSubscription;
  window.addEventListener('pz-lobby-ready',()=>{
    linkCurrentMemberSubscription().then(result=>{
      if(result?.linked)console.info('[PeakZone Push] Thiết bị đã liên kết với member_id trong sảnh.');
    }).catch(error=>console.warn('[PeakZone Push member link]',error));
  });

  async function subscribeForRole(role){
    if(!['guest','admin'].includes(role))throw new Error('Không xác định được quyền thiết bị.');
    if(role==='guest'&&!isGuest())throw new Error('Chỉ phiên khách mới được đăng ký thiết bị khách.');
    if(role==='admin'&&(!isAdmin()||!ownerToken()))throw new Error('Cần phiên chủ sân đã xác minh để đăng ký thiết bị quản trị.');
    if(!('serviceWorker'in navigator)||!('PushManager'in window)||!('Notification'in window))throw new Error('Thiết bị/trình duyệt chưa hỗ trợ thông báo đẩy.');
    if(!window.isSecureContext)throw new Error('Thông báo đẩy cần website HTTPS.');
    if(typeof sbClient==='undefined'||!sbClient)throw new Error('App chưa kết nối Supabase.');
    const permission=await requestNotificationPermissionOnce();
    if(permission!=='granted')throw new Error('Bạn chưa cấp quyền thông báo cho website.');
    const registration=await navigator.serviceWorker.register('/service-worker.js',{scope:'/'});
    await navigator.serviceWorker.ready;
    let sub=await registration.pushManager.getSubscription();
    if(!sub)sub=await registration.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64ToBytes(PZ_VAPID_PUBLIC_KEY)});
    const j=sub.toJSON();
    const payload={action:role==='admin'?'register_admin_subscription':'save_subscription',endpoint:j.endpoint,p256dh:j.keys&&j.keys.p256dh,auth:j.keys&&j.keys.auth,player_phone:role==='guest'?phone():''};
    const saved=await api(payload,role==='admin'?ownerToken():SUPABASE_KEY);
    if(!saved||!saved.ok)throw new Error('Máy chủ chưa xác nhận lưu đăng ký thông báo.');
    try{localStorage.setItem(role==='guest'?'pz_push_on':'pz_push_admin_on',role==='guest'?phone():'1');}catch(e){}
    const linked=await linkCurrentMemberSubscription({force:true});
    if(communityContext()?.token&&communityContext()?.id&&!linked?.linked){
      throw new Error('Thiết bị đã được cấp quyền nhưng chưa liên kết với thành viên trong sảnh. Hãy vào lại Sảnh chờ và thử bật thông báo lần nữa.');
    }
    return registration;
  }
  async function pzEnablePush(){
    try{
      const native=!!(window.Capacitor&&(window.Capacitor.isNativePlatform?.()||['ios','android'].includes(window.Capacitor.getPlatform?.())));
      if(native){
        if(typeof window.pzRequestNativeCallNotifications!=='function')throw new Error('Chưa tải được module thông báo cuộc gọi native.');
        const permission=await window.pzRequestNativeCallNotifications();
        const linked=!!permission?.registration?.registered;
        if(linked){try{localStorage.setItem('pz_native_call_notifications_enabled','1');}catch(_){}}
        $('pzGuestPushCard')?.classList.add('hidden');
        const status=$('pzPushGuestStatus');if(status)status.textContent=linked?'✅ Thiết bị đã liên kết nhận cuộc gọi PEAKZONE.':'✅ Đã cấp quyền. Vào Sảnh chờ hoặc Trà đá Vân Trì một lần để liên kết thiết bị nhận cuộc gọi.';
        alert(linked?'Đã bật và liên kết thông báo cuộc gọi PEAKZONE!':'Đã cấp quyền thông báo. Hãy vào Sảnh chờ hoặc Trà đá Vân Trì để hoàn tất liên kết thiết bị.');
      }else{
        await subscribeForRole('guest');
        $('pzGuestPushCard')?.classList.add('hidden');
        const status=$('pzPushGuestStatus');if(status)status.textContent='✅ Điện thoại này đã đăng ký nhận lời mời ra sân và cuộc gọi.';
        alert('Đã bật thông báo PEAKZONE trên thiết bị này!');
      }
      refreshPushControls();
    }catch(e){console.error('[PeakZone Push guest]',e);alert('Chưa đăng ký được: '+(e.message||e));refreshPushControls();}
  }
  async function pzEnableAdminPush(){
    try{
      await subscribeForRole('admin');
      alert('Đã đăng ký thiết bị chủ sân nhận thông báo đơn gọi món.');
      window.dispatchEvent(new Event('pz-admin-push-enabled'));
      refreshPushControls();
      return true;
    } catch(e){console.error('[PeakZone Push admin]',e);alert('Chưa đăng ký được: '+(e.message||e));refreshPushControls();return false;}
  }
  window.pzEnablePush=pzEnablePush;window.registerPushNotifications=pzEnablePush;window.pzEnableAdminPush=pzEnableAdminPush;
  window.pzNotifyOrderPersisted=async function(orderId){
    if(!orderId)return;
    const payload={action:'order_created',order_id:String(orderId)};
    for(let attempt=0;attempt<3;attempt++){
      try{await api(payload,SUPABASE_KEY);return;}
      catch(e){console.warn('[PeakZone Push order notification]',e);if(attempt<2)await new Promise(r=>setTimeout(r,[2500,7000][attempt]));}
    }
  };
  // Send a generic Web Push for a persisted one-to-one message. The Edge Function
  // resolves both participants and the destination phone from trusted database rows.
  window.pzSendPrivateChatPush=async function(message){
    const ctx=window.PZLobbyCommunityContext?.();
    if(!ctx?.token||!ctx?.court||!message?.eventId||!message?.targetMemberId)return {ok:false,skipped:true};
    const endpoint=String(SUPABASE_URL||'').replace(/\/$/,'')+'/functions/v1/'+PZ_PUSH_FUNCTION;
    const response=await fetch(endpoint,{
      method:'POST',
      headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+SUPABASE_KEY},
      body:JSON.stringify({action:'chat_push',court_code:ctx.court,p_token:ctx.token,event_id:String(message.eventId),target_member_id:String(message.targetMemberId)}),
      keepalive:true
    });
    const result=await response.json().catch(()=>({}));
    if(!response.ok)throw new Error(result.error||('HTTP '+response.status));
    if(result?.skipped||Number(result?.sent||0)===0)console.info('[PeakZone private chat push result]',result);
    return result;
  };
  // Web Push fallback for direct calls when the recipient is not recently online.
  // The Edge Function validates the caller lobby token and resolves the recipient itself.
  window.pzSendCallPush=async function(call){
    const ctx=window.PZLobbyCommunityContext?.();
    if(!ctx?.token||!call?.toMemberId||!call?.callId)return {ok:false,skipped:true};
    return api({action:'call_invite',court_code:ctx.court,p_token:ctx.token,target_member_id:String(call.toMemberId),call_id:String(call.callId),video:!!call.video,force_web:true},SUPABASE_KEY);
  };
  window.pzCancelCallPush=async function(call){
    const ctx=window.PZLobbyCommunityContext?.();
    if(!ctx?.token||!call?.toMemberId||!call?.callId)return {ok:false,skipped:true};
    return api({action:'call_cancel',court_code:ctx.court,p_token:ctx.token,target_member_id:String(call.toMemberId),call_id:String(call.callId)},SUPABASE_KEY);
  };
  // Persist the recipient's decision and poll the same invitation from the caller.
  window.pzUpdateCallStatus=async function(call,status){
    const ctx=window.PZLobbyCommunityContext?.();
    if(!ctx?.token||!call?.callId)return {ok:false,skipped:true};
    const durationSeconds=Math.max(0,Math.min(86400,Math.floor(Number(call.durationSeconds)||0)));
    return api({action:'call_update',p_token:ctx.token,call_id:String(call.callId),status:String(status),duration_seconds:durationSeconds},SUPABASE_KEY);
  };
  window.pzGetCallStatus=async function(callId){
    const ctx=window.PZLobbyCommunityContext?.();
    if(!ctx?.token||!callId)return null;
    return api({action:'call_status',p_token:ctx.token,call_id:String(callId)},SUPABASE_KEY);
  };
  let guestPushUiSeq=0,adminPushUiSeq=0;
  function ensureGuestPushCard(){
    if(!isGuest()){$('pzGuestPushCard')?.remove();return null;}
    const home=$('guestHomeCard');if(!home)return null;
    let card=$('pzGuestPushCard');
    if(!card){
      card=document.createElement('section');card.id='pzGuestPushCard';
      card.className='rounded-2xl border border-cyan-400/30 bg-slate-900/90 p-4 space-y-2 hidden';
      card.innerHTML='<div class="pz-push-card-title font-extrabold text-white"><svg class="pz-push-bell-icon" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"></path><path d="M10 21h4"></path></svg><span>Nhận cuộc gọi và lời mời ra sân</span></div><p class="text-xs text-slate-300">Bật một lần để nhận cuộc gọi khi offline, lời mời chơi và thông báo từ sân.</p><button id="pzGuestPushEnableBtn" type="button" onclick="pzEnablePush()" class="pz-btn-lime px-4 py-2 rounded-xl text-sm font-bold">BẬT THÔNG BÁO</button><p id="pzPushGuestStatus" class="text-xs text-slate-400">Bạn cần cho phép thông báo khi trình duyệt hỏi.</p><p class="text-[11px] text-slate-400">iPhone/iPad: thêm website vào Màn hình chính và mở từ biểu tượng app trước khi bật.</p>';
      home.insertBefore(card,home.firstChild);
    }
    return card;
  }
  async function syncGuestPushButton(){
    const seq=++guestPushUiSeq,card=ensureGuestPushCard();if(!card)return;
    let enabled=false;try{enabled=await window.pzIsPushEnabled('guest');}catch(_){}
    if(seq!==guestPushUiSeq||!card.isConnected||!isGuest())return;
    const button=$('pzGuestPushEnableBtn'),status=$('pzPushGuestStatus');
    // Hide the entire onboarding panel after the device is enabled, not only
    // its button. Keep this state through renderGuestHomeCard() refreshes.
    card.hidden=!!enabled;
    card.classList.toggle('hidden',!!enabled);
    if(button)button.hidden=!!enabled;
    if(status)status.textContent=enabled?'✅ Thiết bị này đã bật thông báo.':'Bạn chưa bật thông báo trên thiết bị này. Hãy bấm BẬT THÔNG BÁO.';
  }
  function injectGuest(){if(isGuest())void syncGuestPushButton();else $('pzGuestPushCard')?.remove();}
  async function syncAdminPushButton(){
    const seq=++adminPushUiSeq,button=$('pzAdminPushEnableBtn'),status=$('pzAdminPushStatus');if(!button)return;
    let enabled=false;try{enabled=await window.pzIsPushEnabled('admin');}catch(_){}
    if(seq!==adminPushUiSeq||!button.isConnected)return;
    button.hidden=enabled;
    const deviceCard=button.closest('[data-pz-push-device-card]');if(deviceCard){deviceCard.hidden=enabled;deviceCard.classList.toggle('hidden',enabled);}
    if(status)status.textContent=enabled?'✅ Thiết bị chủ sân đã bật thông báo.':'Thiết bị này chưa bật thông báo chủ sân.';
  }
  async function pzCreatePushSession(email,pin){const r=await fetch(SUPABASE_URL+'/functions/v1/'+PZ_PUSH_FUNCTION,{method:'POST',headers:{'Content-Type':'application/json','apikey':SUPABASE_KEY,'Authorization':'Bearer '+SUPABASE_KEY},body:JSON.stringify({action:'issue_session',court_code:courtCode(),email,pin})});const d=await r.json().catch(()=>({}));if(!r.ok||!d.token)throw new Error(d.error||'Không xác minh được phiên chủ sân.');sessionStorage.setItem('pz_push_owner_session',d.token);return true;}
  window.pzCreatePushSession=pzCreatePushSession;
  // Used by owner-only features (e.g. guest session management). The Edge Function
  // verifies the signed token, expiry, court, email and current PIN hash.
  window.pzOwnerApi=async function(payload){if(!isAdmin()||!ownerToken())throw new Error('Phiên chủ sân chưa được xác minh. Vui lòng đăng nhập lại.');return api(payload,ownerToken());};
  // Remove the bearer token on logout; it must not survive the owner UI session.
  if(typeof logout==='function'){const baseLogout=logout;logout=function(){try{sessionStorage.removeItem('pz_push_owner_session');}catch(e){}return baseLogout.apply(this,arguments);};}
  async function pzSendBroadcast(){if(!isAdmin()){alert('Chỉ chủ sân mới được gửi.');return;}const title=($('pzPushTitle')?.value||'').trim(),body=($('pzPushBody')?.value||'').trim();if(!title||!body){alert('Nhập tiêu đề và nội dung.');return;}if(!ownerToken()){alert('Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.');return;}const btn=$('pzPushSendBtn');if(btn){btn.disabled=true;btn.textContent='ĐANG GỬI...';}try{const r=await api({action:'send',title,body,url:'/'});alert(`Đã xử lý: ${r.sent||0}/${r.total||0} thành công; lỗi ${r.failed||0}.`);if($('pzPushBody'))$('pzPushBody').value='';}catch(e){alert('Gửi chưa thành công: '+e.message);}finally{if(btn){btn.disabled=false;btn.textContent='📢 GỬI THÔNG BÁO NGAY';}}}
  window.pzSendBroadcast=pzSendBroadcast;
  async function loadSchedules(){const box=$('pzScheduleList');if(!box)return;box.innerHTML='<p class="text-xs text-slate-400">Đang tải lịch...</p>';try{const r=await api({action:'schedule_list'});if(!r.schedules?.length){box.innerHTML='<p class="text-xs text-slate-400">Chưa có lịch tự động.</p>';return;}box.innerHTML=r.schedules.map(s=>`<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-950/60 p-3"><div class="min-w-0"><div class="text-sm font-bold text-white">${escapeHtml(s.title)} · ${String(s.send_time).slice(0,5)}</div><div class="text-xs text-slate-400">${s.audience==='selected'?'Khách được chọn':'Tất cả khách đã bật thông báo'} · ${s.enabled?'Đang bật':'Đang tắt'}</div><div class="text-[11px] text-slate-500">${escapeHtml(s.body)}</div></div><div class="flex gap-2"><button class="px-3 py-1 rounded-lg border border-slate-600 text-xs text-white" onclick="pzToggleSchedule('${s.id}',${!s.enabled})">${s.enabled?'Tắt':'Bật'}</button><button class="px-3 py-1 rounded-lg border border-rose-700 text-xs text-rose-300" onclick="pzDeleteSchedule('${s.id}')">Xóa</button></div></div>`).join('');}catch(e){box.innerHTML='<p class="text-xs text-rose-300">'+escapeHtml(e.message)+'</p>';}}
  const escapeHtml=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  async function saveSchedule(){const title=$('pzAutoTitle').value.trim(),body=$('pzAutoBody').value.trim(),time=$('pzAutoTime').value,audience=$('pzAutoAudience').value,phones=$('pzAutoPhones').value.split(/[\n,;]+/).map(x=>x.trim()).filter(Boolean);if(!title||!body||!time){alert('Vui lòng nhập tiêu đề, nội dung và giờ gửi.');return;}if(audience==='selected'&&!phones.length){alert('Nhập ít nhất một số điện thoại khách.');return;}const btn=$('pzAutoSave');btn.disabled=true;try{await api({action:'schedule_create',title,body,send_time:time,audience,selected_phones:phones,days_of_week:[0,1,2,3,4,5,6],url:'/'});$('pzAutoTitle').value='';$('pzAutoBody').value='';alert('Đã lưu lịch gửi tự động hằng ngày.');await loadSchedules();}catch(e){alert('Không lưu được lịch: '+e.message);}finally{btn.disabled=false;}}
  window.pzToggleSchedule=async(id,enabled)=>{try{await api({action:'schedule_toggle',schedule_id:id,enabled});await loadSchedules();}catch(e){alert(e.message);}};
  window.pzDeleteSchedule=async id=>{if(!confirm('Xóa lịch gửi tự động này?'))return;try{await api({action:'schedule_delete',schedule_id:id});await loadSchedules();}catch(e){alert(e.message);}};
  function injectAdmin(){if(!isAdmin())return;const tab=$('tab-settings'),old=$('pzPushAdminPanel');if(!tab)return;if(old?.dataset.v==='3'){void syncAdminPushButton();return;}old?.remove();const panel=document.createElement('section');panel.id='pzPushAdminPanel';panel.dataset.v='3';panel.className='pz-card p-4 sm:p-5 space-y-4 max-w-3xl';panel.innerHTML=`<div><h3 class="font-display font-bold text-white">📢 Thông báo & lời mời ra sân</h3><p class="text-xs text-slate-400 mt-1">Gửi ngay hoặc cài lịch tự động. Chủ sân không phải nhập mã xác minh riêng khi gửi; hệ thống dùng phiên đăng nhập chủ sân.</p></div>
      <div data-pz-push-device-card class="rounded-xl border border-emerald-500/30 p-3 space-y-2"><div class="pz-push-card-title font-bold text-sm text-white"><svg class="pz-push-bell-icon" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"></path><path d="M10 21h4"></path></svg><span>Thiết bị chủ sân</span></div><p class="text-xs text-slate-400">Đăng ký riêng thiết bị quản trị để nhận thông báo khi khách gọi món.</p><button id="pzAdminPushEnableBtn" type="button" onclick="pzEnableAdminPush()" class="pz-btn-lime px-4 py-2 rounded-lg text-xs font-bold">BẬT PUSH CHỦ SÂN</button><p id="pzAdminPushStatus" class="text-[11px] text-slate-400"></p></div><div class="rounded-xl border border-slate-700 p-3 space-y-2"><div class="font-bold text-sm text-white">Gửi thông báo ngay</div><label class="block text-xs text-slate-300">Tiêu đề<input id="pzPushTitle" maxlength="60" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white" value="🏸 Rủ bạn ra sân thôi!"></label><label class="block text-xs text-slate-300">Nội dung<textarea id="pzPushBody" maxlength="240" rows="2" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white">Hôm nay sân đang chờ bạn! Rủ đồng đội ra sân chơi Pickleball nhé.</textarea></label><button id="pzPushSendBtn" type="button" onclick="pzSendBroadcast()" class="pz-btn-lime px-4 py-2 rounded-lg text-xs font-bold">📢 GỬI THÔNG BÁO NGAY</button></div>
      <div class="rounded-xl border border-cyan-500/30 p-3 space-y-2"><div class="font-bold text-sm text-white">⏰ Lên lịch mời khách tự động</div><p class="text-xs text-slate-400">Hệ thống tự gửi theo giờ mỗi ngày, kể cả khi chủ sân không mở website.</p><label class="block text-xs text-slate-300">Tiêu đề<input id="pzAutoTitle" maxlength="60" value="🏸 Rủ bạn ra sân thôi!" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white"></label><label class="block text-xs text-slate-300">Nội dung<textarea id="pzAutoBody" maxlength="240" rows="2" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white">Sân đang có không khí rất vui! Bạn ra sân giao lưu Pickleball cùng mọi người nhé.</textarea></label><div class="grid grid-cols-1 sm:grid-cols-2 gap-2"><label class="block text-xs text-slate-300">Giờ gửi<input id="pzAutoTime" type="time" value="07:00" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white"></label><label class="block text-xs text-slate-300">Nhóm khách<select id="pzAutoAudience" onchange="document.getElementById('pzAutoPhonesWrap').classList.toggle('hidden',this.value!=='selected')" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white"><option value="all">Tất cả khách đã bật thông báo</option><option value="selected">Chọn khách theo số điện thoại</option></select></label></div><label id="pzAutoPhonesWrap" class="hidden block text-xs text-slate-300">Số điện thoại khách (mỗi dòng hoặc cách nhau bằng dấu phẩy)<textarea id="pzAutoPhones" rows="3" placeholder="0912345678" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white"></textarea></label><button id="pzAutoSave" type="button" class="pz-btn-lime px-4 py-2 rounded-lg text-xs font-bold">＋ LƯU LỊCH TỰ ĐỘNG</button><p class="text-[11px] text-slate-500">Múi giờ: Việt Nam (Asia/Ho_Chi_Minh). Chỉ thiết bị đã bật nhận thông báo mới nhận được.</p></div><div class="space-y-2"><div class="font-bold text-sm text-white">Lịch gửi đã cài</div><div id="pzScheduleList" class="space-y-2"></div></div>`;
    tab.insertBefore(panel,tab.firstChild);$('pzAutoSave').addEventListener('click',saveSchedule);loadSchedules();void syncAdminPushButton();}
  function refreshPushControls(){try{injectGuest();injectAdmin();if(isAdmin())void syncAdminPushButton();}catch(e){console.warn('[Pickleball Vân Trì Push UI]',e);}}
  function refresh(){refreshPushControls();}
  document.addEventListener('DOMContentLoaded',refresh);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
  window.addEventListener('focus',refresh);
  window.addEventListener('pz-admin-push-enabled',refresh);
  try{navigator.permissions?.query?.({name:'notifications'}).then(p=>p.addEventListener('change',refresh)).catch(()=>{});}catch(_){}
  if(typeof pzAfter==='function'){pzAfter('switchTab',refresh);pzAfter('renderAll',refresh);}
})();
