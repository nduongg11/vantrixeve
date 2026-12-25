(function(){
 'use strict';
 const $=id=>document.getElementById(id);
 const escT=v=>typeof esc==='function'?esc(String(v??'')):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function initT(){if(typeof state==='undefined'||!state)return; if(!Array.isArray(state.tournaments))state.tournaments=[];if(!Array.isArray(state.venueReviews))state.venueReviews=[];}
 function saveT(){if(typeof saveState==='function')saveState();if(typeof pushNow==='function')Promise.resolve(pushNow()).catch(e=>console.warn('[PZ tournament sync]',e));}
 function owner(){return window.session?.role==='admin';}
 function renderTournaments(){
  initT();const list=$('pzTournamentList');if(!list)return;
  const items=state.tournaments||[];$('pzTournamentCount').textContent=items.length+' giải';
  list.innerHTML=items.length?items.slice().sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).map(t=>`<article class="rounded-xl border border-slate-700 bg-slate-950/70 p-3 space-y-2"><div class="flex flex-wrap justify-between gap-2"><div><h4 class="font-bold text-white text-sm">${escT(t.name)}</h4><p class="text-[11px] text-slate-400">${t.date?new Date(t.date+'T00:00:00').toLocaleDateString('vi-VN'):'Chưa đặt ngày'} · ${t.mode==='singles'?'Đơn 1 vs 1':'Đôi 2 vs 2'} · ${t.format==='knockout'?'Loại trực tiếp':t.format==='round_robin'?'Vòng tròn':'Vòng bảng + loại trực tiếp'}</p></div><span class="text-xs font-bold ${t.status==='cancelled'?'text-rose-300':'text-emerald-300'}">${t.status==='cancelled'?'Đã hủy':'Đang mở'}</span></div><div class="text-xs text-slate-300">Tối đa ${Number(t.capacity)||0} VĐV · Phí ${Number(t.fee||0).toLocaleString('vi-VN')}đ${t.mode==='doubles'?' · '+Math.floor((Number(t.capacity)||0)/2)+' đội tối đa':''}</div>${t.notes?`<p class="text-xs text-slate-400 whitespace-pre-line">${escT(t.notes)}</p>`:''}<div class="flex justify-end gap-2"><button type="button" onclick="pzToggleTournament('${escT(t.id)}')" class="pz-btn-sub rounded-lg px-3 py-1.5 text-xs">${t.status==='cancelled'?'Mở lại':'Đóng đăng ký'}</button><button type="button" onclick="pzDeleteTournament('${escT(t.id)}')" class="rounded-lg border border-rose-500/30 px-3 py-1.5 text-xs text-rose-300">Xóa</button></div></article>`).join(''):'<p class="text-xs text-slate-500">Chưa có giải đấu nào. Tạo giải Đơn hoặc Đôi ở phía trên.</p>';
 }
 window.pzCreateTournament=function(e){
  e?.preventDefault();if(!owner()){toast('Chỉ chủ sân mới được tạo giải đấu.','error');return;}initT();
  const name=$('pzTournamentName')?.value.trim(),date=$('pzTournamentDate')?.value,mode=$('pzTournamentMode')?.value||'doubles',format=$('pzTournamentFormat')?.value||'knockout',capacity=Math.max(2,Math.min(256,Number($('pzTournamentCapacity')?.value)||2)),fee=Math.max(0,Number($('pzTournamentFee')?.value)||0),notes=$('pzTournamentNotes')?.value.trim()||'';
  if(!name||!date){toast('Vui lòng nhập tên giải và ngày thi đấu.','error');return;}
  if(mode==='doubles'&&capacity%2!==0){toast('Giải Đôi cần số lượng VĐV tối đa là số chẵn.','error');return;}
  state.tournaments.unshift({id:'tour_'+Date.now()+'_'+Math.random().toString(36).slice(2,7),name,date,mode,format,capacity,fee,notes,status:'open',createdAt:Date.now()});
  saveT();$('pzTournamentForm')?.reset();$('pzTournamentCapacity').value=32;$('pzTournamentFee').value=0;renderTournaments();toast('Đã tạo giải đấu '+(mode==='singles'?'Đơn':'Đôi')+'.','success');
 };
 window.pzToggleTournament=function(id){if(!owner())return;initT();const t=state.tournaments.find(x=>x.id===id);if(!t)return;t.status=t.status==='cancelled'?'open':'cancelled';saveT();renderTournaments();toast(t.status==='open'?'Đã mở lại giải đấu.':'Đã đóng đăng ký giải đấu.','success');};
 window.pzDeleteTournament=function(id){if(!owner()||!confirm('Bạn có chắc muốn xóa giải đấu này?'))return;initT();state.tournaments=state.tournaments.filter(x=>x.id!==id);saveT();renderTournaments();};
 function renderOwnerReviews(){
  if(!owner())return;initT();const settings=$('tab-settings');if(!settings)return;
  let box=$('pzOwnerReviewsPanel');if(!box){box=document.createElement('section');box.id='pzOwnerReviewsPanel';box.className='pz-card p-4 sm:p-5 space-y-3';settings.appendChild(box);}
  const all=state.venueReviews.filter(r=>r.status!=='hidden'),hidden=state.venueReviews.filter(r=>r.status==='hidden');
  const avg=all.length?all.reduce((sum,r)=>sum+(Number(r.rating)||0),0)/all.length:0;
  box.innerHTML=`<div class="flex flex-wrap items-center justify-between gap-3"><div><h3 class="font-display font-bold text-base text-white">⭐ Đánh giá của khách hàng</h3><p class="text-xs text-slate-400 mt-1">Các nhận xét khách gửi từ trang giới thiệu sân.</p></div><div class="text-right"><div class="text-2xl font-black text-amber-300">${all.length?avg.toFixed(1):'—'} ★</div><div class="text-[10px] text-slate-400">${all.length} đánh giá hiển thị · ${hidden.length} đã ẩn</div></div></div>
   <div class="space-y-2">${state.venueReviews.slice().sort((a,b)=>(b.createdAt||0)-(a.createdAt||0)).map(r=>`<article class="rounded-xl border border-slate-700 bg-slate-950/70 p-3"><div class="flex flex-wrap items-center justify-between gap-2"><b class="text-sm text-white">${escT(r.name||'Khách')}</b><span class="text-amber-300 text-xs">${'★'.repeat(Math.max(1,Math.min(5,Number(r.rating)||0)))}${'☆'.repeat(5-Math.max(1,Math.min(5,Number(r.rating)||0)))}</span></div><p class="text-sm text-slate-300 mt-1 whitespace-pre-line">${escT(r.text||'')}</p><div class="flex items-center justify-between mt-2 gap-2"><span class="text-[10px] text-slate-500">${r.createdAt?new Date(r.createdAt).toLocaleString('vi-VN'):''} ${r.status==='hidden'?'· Đã ẩn':''}</span><button type="button" onclick="pzOwnerToggleReview('${escT(r.id)}')" class="text-[10px] ${r.status==='hidden'?'text-emerald-300':'text-rose-300'}">${r.status==='hidden'?'Hiện lại':'Ẩn đánh giá'}</button></div></article>`).join('')||'<p class="text-xs text-slate-500">Chưa có khách nào gửi đánh giá.</p>'}</div>`;
 }
 window.pzOwnerToggleReview=function(id){if(!owner())return;initT();const r=state.venueReviews.find(x=>x.id===id);if(!r)return;r.status=r.status==='hidden'?'visible':'hidden';saveT();renderOwnerReviews();};
 function wire(){
  if(!owner())return;
  const mode=$('pzTournamentMode'),cap=$('pzTournamentCapacity'),hint=$('pzTournamentCapacityHint');
  if(mode&&!mode.dataset.pzBound){mode.dataset.pzBound='1';mode.addEventListener('change',()=>{if(hint)hint.textContent=mode.value==='doubles'?'Đôi: số VĐV, cần số chẵn.':'Đơn: số lượng VĐV tham gia.';});}
  renderTournaments();renderOwnerReviews();
 }
pzAfter('switchTab',function(tab){if(tab==='tournaments'||tab==='settings')setTimeout(wire,0);});
pzAfter('renderAll',function(){if(owner())setTimeout(()=>{if(document.getElementById('tab-tournaments')&&!document.getElementById('tab-tournaments').classList.contains('hidden'))renderTournaments();if(document.getElementById('tab-settings')&&!document.getElementById('tab-settings').classList.contains('hidden'))renderOwnerReviews();},0);});
 document.addEventListener('DOMContentLoaded',()=>setTimeout(wire,500));
})();
