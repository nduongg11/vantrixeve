(function(){
  'use strict';
  const $ = id => document.getElementById(id);
  const escv = v => typeof esc === 'function' ? esc(String(v ?? '')) : String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const money = v => (Number(v)||0).toLocaleString('vi-VN')+'đ';
  const today = () => new Date().toISOString().slice(0,10);
  function ensure(){
    if(!window.state) return;
    state.settings ||= {};
    const s=state.settings;
    if(s.venueDescription===undefined)s.venueDescription='';
    if(s.venueAddress===undefined)s.venueAddress='';
    if(s.venuePhone===undefined)s.venuePhone='';
    if(!Array.isArray(s.venueAmenities))s.venueAmenities=[];
    if(!Array.isArray(state.memberRequests))state.memberRequests=[];
    if(!Array.isArray(state.memberPlans))state.memberPlans=[];
  }
  function save(){ if(typeof saveState==='function')saveState(); }
  function isOwner(){return !!(window.session && session.role==='admin');}
  function guest(){return typeof isGuest==='function' && isGuest();}
  function getPlan(id){return (state.memberPlans||[]).find(p=>String(p.id)===String(id));}
  function requestCard(r){
    const p=getPlan(r.planId);
    return `<div class="p-3 rounded-xl bg-slate-900 border border-slate-700 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div class="min-w-0"><div class="font-bold text-white">${escv(r.customerName||'Khách')} · ${escv(r.phone||'')}</div>
      <div class="text-xs text-slate-300 mt-1">${escv(r.planName||p?.name||'Gói thành viên')} · ${money(r.price??p?.price)} · ${escv(r.createdAt?new Date(r.createdAt).toLocaleString('vi-VN'):'')}</div>
      ${r.note?`<div class="text-xs text-slate-400 mt-1">Ghi chú: ${escv(r.note)}</div>`:''}</div>
      ${r.status==='new'?`<div class="flex gap-2 shrink-0"><button class="pz-btn-lime px-3 py-2 rounded-lg text-xs font-bold" onclick="pzApproveMemberRequest('${escv(r.id)}')">Tạo thẻ</button><button class="pz-btn-sub px-3 py-2 rounded-lg text-xs" onclick="pzRejectMemberRequest('${escv(r.id)}')">Từ chối</button></div>`:`<span class="text-xs ${r.status==='approved'?'text-emerald-300':'text-rose-300'}">${r.status==='approved'?'Đã tạo thẻ':'Đã từ chối'}</span>`}
    </div>`;
  }
  window.pzSubmitMemberRequest=async function(planId){
    if(!guest()){toast('Chức năng này dành cho tài khoản khách.','error');return;}
    ensure(); const plan=getPlan(planId); if(!plan){toast('Gói thành viên không còn khả dụng.','error');return;}
    const s=window.session||session||{}; const phone=String(s.phone||'').trim();
    const digits=phone.replace(/\D/g,'');
    const pl=(state.players||[]).find(x=>String(x.phone||'').replace(/\D/g,'')===digits);
    const name=pl?.name||s.name||('Khách '+digits.slice(-4));
    if((state.memberRequests||[]).some(x=>String(x.phone||'').replace(/\D/g,'')===digits&&x.status==='new')){toast('Bạn đã có yêu cầu đang chờ chủ sân duyệt.','info');return;}
    const req={id:'mr_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),type:'membership',phone,name,customerName:name,planId:plan.id,planName:plan.name,price:Number(plan.price)||0,durationDays:Number(plan.durationDays)||30,discountPct:Number(plan.discountPct)||0,freeHours:Number(plan.freeHours)||0,note:($('pzMemberNote')?.value||'').trim(),status:'new',createdAt:Date.now(),courtCode:s.courtCode||state.settings.courtCode||''};
    try{
      if(typeof refreshBeforeGuestWrite==='function')await refreshBeforeGuestWrite();
      ensure(); state.memberRequests.unshift(req); state.memberRequests=state.memberRequests.slice(0,300); save();
      if(typeof pushNow==='function')await pushNow();
      toast('Đã gửi yêu cầu đăng ký. Chủ sân sẽ liên hệ xác nhận.','success');
      const note=$('pzMemberNote');if(note)note.value='';
      renderGuestPublic();
    }catch(e){toast('Chưa gửi được yêu cầu. Vui lòng thử lại khi có mạng.','error');}
  };
  window.pzApproveMemberRequest=function(id){
    if(!isOwner()|| (typeof guardAdmin==='function'&&guardAdmin()))return;
    ensure();const r=state.memberRequests.find(x=>x.id===id&&x.status==='new');if(!r)return;
    const plan=getPlan(r.planId)||r;const start=today();const d=new Date(start+'T12:00:00');d.setDate(d.getDate()+Math.max(1,Number(r.durationDays||plan.durationDays||30))-1);
    const end=d.toISOString().slice(0,10);
    const m={id:typeof uid==='function'?uid('mem'):'mem_'+Date.now(),customerName:r.customerName||r.name||'Khách',customerPhone:r.phone||'',planId:r.planId,planName:r.planName||plan.name||'Gói thành viên',startDate:start,endDate:end,remainingFreeHours:Number(r.freeHours??plan.freeHours)||0,paidAmount:Number(r.price??plan.price)||0,status:'active',discountPct:Number(r.discountPct??plan.discountPct)||0,createdAt:Date.now(),source:'guest_request'};
    if(!Array.isArray(state.memberships))state.memberships=[];state.memberships.unshift(m);r.status='approved';r.handledAt=Date.now();r.membershipId=m.id;
    if(typeof addAuditLog==='function')addAuditLog('Tạo thẻ thành viên từ yêu cầu của '+m.customerName);
    save();if(typeof renderAll==='function')renderAll();if(typeof renderCrmTab==='function')renderCrmTab();toast('Đã tạo thẻ thành viên cho '+m.customerName,'success');
  };
  window.pzRejectMemberRequest=function(id){if(!isOwner()||(typeof guardAdmin==='function'&&guardAdmin()))return;ensure();const r=state.memberRequests.find(x=>x.id===id&&x.status==='new');if(!r)return;r.status='rejected';r.handledAt=Date.now();save();if(typeof renderCrmTab==='function')renderCrmTab();toast('Đã từ chối yêu cầu đăng ký.','info');};
  function publicInfoHtml(){
    const s=state.settings||{};const amenities=Array.isArray(s.venueAmenities)?s.venueAmenities:[];
    return `<section id="pzVenuePublicInfo" class="rounded-2xl border border-cyan-400/30 bg-slate-900/90 p-4 space-y-3">
      <div class="flex items-center justify-between gap-2"><div><div class="text-[11px] uppercase tracking-wider text-cyan-300 font-bold">Thông tin địa điểm</div><h3 class="text-lg font-extrabold text-white">${escv(s.venueName||'Sân Pickleball')}</h3></div><span class="text-xl">🏟️</span></div>
      ${s.venueDescription?`<p class="text-sm text-slate-300 whitespace-pre-line">${escv(s.venueDescription)}</p>`:'<p class="text-xs text-slate-500">Chủ sân chưa cập nhật phần giới thiệu.</p>'}
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-300"><div>📍 ${escv(s.venueAddress||'Chưa cập nhật địa chỉ')}</div><div>☎️ ${s.venuePhone?`<a class="text-cyan-300 underline" href="tel:${escv(s.venuePhone)}">${escv(s.venuePhone)}</a>`:'Chưa cập nhật số điện thoại'}</div></div>
      ${amenities.length?`<div class="flex flex-wrap gap-1.5">${amenities.map(a=>`<span class="px-2 py-1 rounded-full bg-slate-800 border border-slate-700 text-[11px] text-slate-300">${escv(a)}</span>`).join('')}</div>`:''}
    </section>`;
  }
  function publicPlansHtml(){
    const plans=(state.memberPlans||[]).filter(p=>p.active!==false);
    const reqs=(state.memberRequests||[]).filter(r=>String(r.phone||'').replace(/\D/g,'')===String((session||{}).phone||'').replace(/\D/g,'')).slice(0,4);
    return `<section id="pzPublicMembership" class="rounded-2xl border border-lime-400/30 bg-slate-900/90 p-4 space-y-3"><div><div class="text-[11px] uppercase tracking-wider text-lime-300 font-bold">PeakZone Membership</div><h3 class="text-lg font-extrabold text-white">Thẻ thành viên & ưu đãi</h3><p class="text-xs text-slate-400">Chọn gói phù hợp và gửi yêu cầu đăng ký tới chủ sân.</p></div>
      ${plans.length?`<div class="grid grid-cols-1 sm:grid-cols-2 gap-2">${plans.map(p=>`<div class="rounded-xl border border-slate-700 bg-slate-950/70 p-3 space-y-2"><div class="font-bold text-white">${escv(p.name)}</div><div class="text-xl font-extrabold text-lime-300">${money(p.price)}</div><div class="text-xs text-slate-400">${Number(p.durationDays)||30} ngày · Giảm ${Number(p.discountPct)||0}% đặt sân · Tặng ${Number(p.freeHours)||0} giờ</div><button onclick="pzSubmitMemberRequest('${escv(p.id)}')" class="w-full pz-btn-lime rounded-lg py-2 text-xs font-bold">Đăng ký gói này</button></div>`).join('')}</div>`:'<p class="text-xs text-slate-500">Hiện chưa có gói thành viên được công khai.</p>'}
      <textarea id="pzMemberNote" rows="2" placeholder="Ghi chú cho chủ sân (không bắt buộc)" class="w-full rounded-lg bg-slate-950 border border-slate-700 text-white text-xs p-2"></textarea>
      ${reqs.length?`<div class="border-t border-slate-700 pt-2 space-y-2"><div class="text-xs font-bold text-slate-300">Yêu cầu đăng ký của bạn</div>${reqs.map(r=>`<div class="text-xs flex justify-between gap-2"><span class="text-slate-300">${escv(r.planName)}</span><span class="${r.status==='approved'?'text-emerald-300':r.status==='rejected'?'text-rose-300':'text-amber-300'}">${r.status==='approved'?'Đã tạo thẻ':r.status==='rejected'?'Đã từ chối':'Đang chờ duyệt'}</span></div>`).join('')}</div>`:''}
    </section>`;
  }
  function renderGuestPublic(){
    if(!guest())return;ensure();const box=$('guestHomeCard');if(!box)return;
    $('pzVenuePublicInfo')?.remove();$('pzPublicMembership')?.remove();
    const nav=box.querySelector('.pz-guest-bottom-nav');
    const target=box.querySelector('#gSecRegister')||box.querySelector('#gSecMyReq')||box.lastElementChild;
    
    
    let payments=$('pzGuestPayments');
    if(!payments){payments=document.createElement('section');payments.id='pzGuestPayments';payments.className='rounded-2xl border border-emerald-400/25 bg-slate-900/80 p-4 space-y-3';payments.innerHTML='<div><h3 class="text-sm font-extrabold text-white">💳 Thanh toán & hóa đơn của tôi</h3><p class="text-xs text-slate-400 mt-1">Theo dõi tiền vé và đặt sân. Chọn Thanh toán QR để chuyển khoản; trạng thái sẽ cập nhật khi hệ thống xác nhận giao dịch.</p></div><div id="pzGuestPaymentResult" class="grid grid-cols-1 gap-2"></div>';const anchor=$('pzPublicMembership')||$('pzVenuePublicInfo')||target;anchor?.insertAdjacentElement('afterend',payments);}
    try{if(typeof renderGuestBilling==='function')renderGuestBilling();}catch(e){console.warn('[PZ guest payments]',e);}
  }
  const origGuest=window.renderGuestHomeCard;
  if(typeof origGuest==='function')window.renderGuestHomeCard=function(){origGuest.apply(this,arguments);try{renderGuestPublic();}catch(e){console.warn('[PZ public venue]',e);}};
  function injectOwnerSettings(){
    if(!isOwner())return;ensure();const tab=$('tab-settings');if(!tab||$('pzVenueSettings'))return;
    const s=state.settings;const card=document.createElement('section');card.id='pzVenueSettings';card.className='pz-card p-4 sm:p-5 space-y-3 max-w-3xl';
    card.innerHTML=`<div><h3 class="font-display font-bold text-white">🏟️ Thông tin sân</h3><p class="text-xs text-slate-400 mt-1">Thông tin này hiển thị trong tài khoản khách.</p></div>
      <label class="block text-xs text-slate-300">Mô tả sân<textarea id="pzSetVenueDesc" rows="3" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white" placeholder="Giới thiệu sân, không gian, dịch vụ...">${escv(s.venueDescription||'')}</textarea></label>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3"><label class="text-xs text-slate-300">Địa chỉ<input id="pzSetVenueAddress" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white" value="${escv(s.venueAddress||'')}" placeholder="Số nhà, đường, phường/xã, tỉnh"></label><label class="text-xs text-slate-300">Số điện thoại<input id="pzSetVenuePhone" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white" value="${escv(s.venuePhone||'')}" placeholder="Số liên hệ của sân"></label></div>
      <label class="block text-xs text-slate-300">Tiện ích (phân cách bằng dấu phẩy)<input id="pzSetVenueAmenities" class="mt-1 w-full rounded-lg bg-slate-950 border border-slate-700 p-2 text-sm text-white" value="${escv((s.venueAmenities||[]).join(', '))}" placeholder="Bãi đỗ xe, nhà vệ sinh, phòng tắm, căn tin..."></label>
      <button type="button" onclick="pzSaveVenueSettings()" class="pz-btn-lime px-4 py-2 rounded-lg text-xs font-bold">Lưu thông tin</button>`;
    tab.insertBefore(card,tab.firstChild);renderOwnerPlans();
  }
  function renderOwnerPlans(){const box=$('pzOwnerPlans');if(!box)return;ensure();box.innerHTML=(state.memberPlans||[]).map((p,i)=>`<div class="grid grid-cols-1 sm:grid-cols-5 gap-2 p-2 rounded-lg bg-slate-950 border border-slate-700"><input data-plan="${i}" data-field="name" class="rounded bg-slate-900 border border-slate-700 p-2 text-xs text-white" value="${escv(p.name)}" placeholder="Tên gói"><input data-plan="${i}" data-field="price" type="number" min="0" class="rounded bg-slate-900 border border-slate-700 p-2 text-xs text-white" value="${Number(p.price)||0}" placeholder="Giá"><input data-plan="${i}" data-field="durationDays" type="number" min="1" class="rounded bg-slate-900 border border-slate-700 p-2 text-xs text-white" value="${Number(p.durationDays)||30}" placeholder="Số ngày"><input data-plan="${i}" data-field="discountPct" type="number" min="0" max="100" class="rounded bg-slate-900 border border-slate-700 p-2 text-xs text-white" value="${Number(p.discountPct)||0}" placeholder="Giảm %"><div class="flex gap-1"><input data-plan="${i}" data-field="freeHours" type="number" min="0" class="w-full min-w-0 rounded bg-slate-900 border border-slate-700 p-2 text-xs text-white" value="${Number(p.freeHours)||0}" placeholder="Giờ tặng"><button type="button" onclick="pzRemovePublicPlan(${i})" class="px-2 rounded bg-rose-500/15 text-rose-300">×</button></div></div>`).join('')||'<p class="text-xs text-slate-500">Chưa có gói. Hãy thêm gói mới.</p>';}
  window.pzAddPublicPlan=function(){ensure();state.memberPlans.push({id:'mp_'+Date.now(),name:'Gói mới',durationDays:30,price:0,discountPct:0,freeHours:0,active:true});renderOwnerPlans();};
  window.pzRemovePublicPlan=function(i){if(!isOwner())return;ensure();state.memberPlans.splice(i,1);renderOwnerPlans();};
  window.pzSaveVenueSettings=function(){if(!isOwner()||(typeof guardAdmin==='function'&&guardAdmin()))return;ensure();const s=state.settings;s.venueDescription=$('pzSetVenueDesc')?.value.trim()||'';s.venueAddress=$('pzSetVenueAddress')?.value.trim()||'';s.venuePhone=$('pzSetVenuePhone')?.value.trim()||'';s.venueAmenities=($('pzSetVenueAmenities')?.value||'').split(',').map(x=>x.trim()).filter(Boolean);$('pzOwnerPlans')?.querySelectorAll('[data-plan]').forEach(el=>{const p=state.memberPlans[Number(el.dataset.plan)];if(!p)return;const f=el.dataset.field;p[f]=f==='name'?el.value.trim():Math.max(0,Number(el.value)||0);});state.memberPlans.forEach(p=>{if(!p.id)p.id='mp_'+Date.now()+Math.random().toString(36).slice(2,5);if(!p.durationDays)p.durationDays=30;});if(typeof addAuditLog==='function')addAuditLog('Cập nhật giới thiệu sân và gói thành viên công khai');save();renderOwnerPlans();if(typeof renderAll==='function')renderAll();toast('Đã lưu thông tin sân và gói thành viên.','success');};
pzAfter('switchTab',function(tab){if(tab==='settings')setTimeout(injectOwnerSettings,0);if(tab==='crm'&&typeof renderCrmTab==='function')renderCrmTab();if(guest()&&tab==='rooms')setTimeout(renderGuestPublic,0);});
  document.addEventListener('DOMContentLoaded',()=>{setTimeout(()=>{try{if(isOwner()&&window.currentTab==='settings')injectOwnerSettings();if(guest())renderGuestPublic();}catch(e){}},250);});
  // Keep public area current after the app's own re-render replaces guestHomeCard contents.
pzAfter('renderAll',function(){if(guest())setTimeout(renderGuestPublic,0);if(isOwner()&&window.currentTab==='settings')setTimeout(injectOwnerSettings,0);});
  // Restore venue intro and membership cards after any other module redraws the guest home.
  const guestPublicObserver=new MutationObserver(()=>{const box=$('guestHomeCard');if(guest()&&box&&!box.querySelector('#pzGuestPayments')){try{renderGuestPublic();}catch(e){console.warn('[PZ public venue restore]',e);}}});
  guestPublicObserver.observe(document.documentElement,{childList:true,subtree:true});
})();
