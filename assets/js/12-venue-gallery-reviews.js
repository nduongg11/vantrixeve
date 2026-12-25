(function(){
  'use strict';
  const $=id=>document.getElementById(id);
  const escx=v=>typeof esc==='function'?esc(String(v??'')):String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  function init(){
    // `state` is a top-level lexical variable in the main app script, not window.state.
    if(typeof state==='undefined'||!state)return;
    state.settings ||= {};
    if(!Array.isArray(state.settings.venuePhotos))state.settings.venuePhotos=[];
    if(!Array.isArray(state.venueReviews))state.venueReviews=[];
  }
  function persist(){if(typeof saveState==='function')saveState();if(typeof pushNow==='function')Promise.resolve(pushNow()).catch(e=>console.warn('[PZ reviews sync]',e));}
  function isGuestNow(){return window.session?.role==='guest'||(typeof isGuest==='function'&&isGuest());}
  function photoHtml(){
    init();const photos=state.settings.venuePhotos||[];
    if(!photos.length)return '<p class="text-xs text-slate-500">Chủ sân chưa đăng ảnh. Hình ảnh sân sẽ hiển thị tại đây.</p>';
    return `<div class="grid grid-cols-2 sm:grid-cols-3 gap-2">${photos.map((src,i)=>`<button type="button" class="block overflow-hidden rounded-xl border border-slate-700" onclick="pzOpenVenuePhoto(${i})"><img src="${src}" alt="Ảnh sân ${i+1}" class="w-full h-32 sm:h-40 object-cover"></button>`).join('')}</div>`;
  }
  window.pzOpenVenuePhoto=function(i){init();const src=(state.settings.venuePhotos||[])[i];if(!src)return;let m=$('pzVenuePhotoModal');if(!m){m=document.createElement('div');m.id='pzVenuePhotoModal';m.className='fixed inset-0 z-[9999] bg-black/90 p-4 flex items-center justify-center';m.onclick=()=>m.remove();document.body.appendChild(m);}m.innerHTML=`<img src="${src}" alt="Ảnh sân" class="max-w-full max-h-full object-contain rounded-xl">`;};
  function reviewsHtml(){
    init();const all=(state.venueReviews||[]).filter(r=>r.status!=='hidden');
    const avg=all.length?all.reduce((a,r)=>a+(Number(r.rating)||0),0)/all.length:0;
    return `<section id="pzVenueReviews" class="rounded-2xl border border-amber-400/25 bg-slate-900/90 p-4 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2"><div><div class="text-[11px] uppercase tracking-wider text-amber-300 font-bold">Trải nghiệm khách hàng</div><h3 class="text-lg font-extrabold text-white">⭐ Đánh giá & nhận xét</h3></div><div class="text-right"><div class="text-2xl font-black text-amber-300">${all.length?avg.toFixed(1):'—'} ★</div><div class="text-[10px] text-slate-400">${all.length} đánh giá</div></div></div>
      ${isGuestNow()?`<div class="rounded-xl bg-slate-950 border border-slate-700 p-3 space-y-2"><div class="text-xs font-bold text-white">Chia sẻ trải nghiệm của bạn</div><label class="block text-xs text-slate-300">Số sao<select id="pzReviewRating" class="mt-1 w-full rounded-lg bg-slate-900 border border-slate-700 p-2 text-sm text-white"><option value="5">5 sao – Rất hài lòng</option><option value="4">4 sao – Hài lòng</option><option value="3">3 sao – Bình thường</option><option value="2">2 sao – Chưa hài lòng</option><option value="1">1 sao – Không hài lòng</option></select></label><textarea id="pzReviewText" rows="3" maxlength="600" class="w-full rounded-lg bg-slate-900 border border-slate-700 p-2 text-sm text-white" placeholder="Viết nhận xét về mặt sân, không gian, dịch vụ..."></textarea><button type="button" onclick="window.pzSubmitVenueReview()" class="pz-btn-lime rounded-lg px-4 py-2 text-xs font-bold">Gửi đánh giá</button><p id="pzReviewFeedback" class="text-xs text-slate-300" aria-live="polite"></p></div>`:'<p class="text-xs text-slate-500">Đăng nhập bằng tài khoản khách để gửi đánh giá.</p>'}
      <div class="space-y-2">${all.slice(0,30).map(r=>`<article class="rounded-xl border border-slate-800 bg-slate-950/70 p-3"><div class="flex items-center justify-between gap-2"><b class="text-sm text-white">${escx(r.name||'Khách')}</b><span class="text-amber-300 text-xs">${'★'.repeat(Math.max(1,Math.min(5,Number(r.rating)||0)))}${'☆'.repeat(5-Math.max(1,Math.min(5,Number(r.rating)||0)))}</span></div><p class="text-sm text-slate-300 mt-1 whitespace-pre-line">${escx(r.text||'')}</p><div class="flex items-center justify-between mt-2"><span class="text-[10px] text-slate-500">${r.createdAt?new Date(r.createdAt).toLocaleDateString('vi-VN'):''}</span>${window.session?.role==='admin'?`<button type="button" onclick="pzHideVenueReview('${escx(r.id)}')" class="text-[10px] text-rose-300">Ẩn đánh giá</button>`:''}</div></article>`).join('')||'<p class="text-xs text-slate-500">Chưa có đánh giá nào. Hãy là người đầu tiên chia sẻ trải nghiệm!</p>'}</div>
    </section>`;
  }
  window.pzSubmitVenueReview=async function(){
    const feedback=$('pzReviewFeedback');
    try{
      if(!isGuestNow()){const msg='Chỉ tài khoản khách mới gửi được đánh giá.';if(feedback)feedback.textContent=msg;if(typeof toast==='function')toast(msg,'error');return;}
      init();
      const text=($('pzReviewText')?.value||'').trim();
      if(text.length<5){const msg='Bạn hãy viết nhận xét ít nhất 5 ký tự.';if(feedback)feedback.textContent=msg;if(typeof toast==='function')toast(msg,'error');return;}
      const ss=window.session||{};const digits=String(ss.phone||'').replace(/\D/g,'');const pl=(state.players||[]).find(x=>String(x.phone||'').replace(/\D/g,'')===digits);
      state.venueReviews.unshift({id:'vr_'+Date.now()+'_'+Math.random().toString(36).slice(2,6),phone:ss.phone||'',name:pl?.name||ss.name||'Khách',rating:Math.max(1,Math.min(5,Number($('pzReviewRating')?.value)||5)),text,createdAt:Date.now(),status:'visible'});
      state.venueReviews=state.venueReviews.slice(0,300);persist();
      const msg='Cảm ơn bạn đã gửi đánh giá!';if(feedback)feedback.textContent=msg;if(typeof toast==='function')toast(msg,'success');
      render();
    }catch(err){console.error('[PZ submit review]',err);const msg='Chưa gửi được đánh giá. Vui lòng tải lại trang và thử lại.';if(feedback)feedback.textContent=msg;if(typeof toast==='function')toast(msg,'error');}
  };
  window.pzHideVenueReview=function(id){if(window.session?.role!=='admin')return;init();const r=state.venueReviews.find(x=>x.id===id);if(r)r.status='hidden';persist();render();};
  function render(){
    if(typeof state==='undefined'||!state||!isGuestNow())return;init();const box=$('guestHomeCard');if(!box)return;
    let gallery=$('pzVenueGallery');if(!gallery){gallery=document.createElement('section');gallery.id='pzVenueGallery';gallery.className='rounded-2xl border border-cyan-400/25 bg-slate-900/90 p-4 space-y-3';const info=$('pzVenuePublicInfo');if(info)info.insertAdjacentElement('afterend',gallery);else box.appendChild(gallery);}
    gallery.innerHTML='<div><div class="text-[11px] uppercase tracking-wider text-cyan-300 font-bold">Không gian & cơ sở vật chất</div><h3 class="text-lg font-extrabold text-white">📸 Hình ảnh sân</h3></div>'+photoHtml();
    let rev=$('pzVenueReviews');if(rev)rev.remove();const plans=$('pzPublicMembership');if(plans)plans.insertAdjacentHTML('afterend',reviewsHtml());else box.insertAdjacentHTML('beforeend',reviewsHtml());
  }
  function compressImage(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=reject;reader.onload=()=>{const img=new Image();img.onerror=reject;img.onload=()=>{const scale=Math.min(1,1400/Math.max(img.width,img.height));const c=document.createElement('canvas');c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);c.getContext('2d').drawImage(img,0,0,c.width,c.height);resolve(c.toDataURL('image/jpeg',.76));};img.src=reader.result;};reader.readAsDataURL(file);});}
  window.pzUploadVenuePhotos=async function(input){
    if(window.session?.role!=='admin'||(typeof guardAdmin==='function'&&guardAdmin()))return;init();const files=Array.from(input?.files||[]);if(!files.length)return;
    if((state.settings.venuePhotos||[]).length+files.length>8){toast('Mỗi sân được đăng tối đa 8 ảnh.','error');input.value='';return;}
    try{for(const f of files){if(!f.type.startsWith('image/'))continue;if(f.size>12*1024*1024){toast('Mỗi ảnh cần nhỏ hơn 12 MB.','error');continue;}state.settings.venuePhotos.push(await compressImage(f));}persist();renderOwnerPhotoPreview();toast('Đã cập nhật hình ảnh sân.','success');}catch(e){toast('Không đọc được ảnh. Vui lòng thử lại.','error');}input.value='';
  };
  window.pzRemoveVenuePhoto=function(i){if(window.session?.role!=='admin')return;init();state.settings.venuePhotos.splice(i,1);persist();renderOwnerPhotoPreview();};
  function renderOwnerPhotoPreview(){const box=$('pzOwnerVenuePhotosPreview');if(!box)return;init();box.innerHTML=(state.settings.venuePhotos||[]).map((src,i)=>`<div class="relative"><img src="${src}" class="w-full h-24 object-cover rounded-lg border border-slate-700"><button type="button" onclick="pzRemoveVenuePhoto(${i})" class="absolute top-1 right-1 rounded-full bg-rose-600 text-white w-6 h-6">×</button></div>`).join('')||'<p class="text-xs text-slate-500">Chưa có ảnh nào được tải lên.</p>';}
  function injectOwnerPhotoControls(){if(window.session?.role!=='admin')return;init();const card=$('pzVenueSettings');if(!card||$('pzOwnerPhotoControls'))return;const wrap=document.createElement('div');wrap.id='pzOwnerPhotoControls';wrap.className='border-t border-slate-700 pt-3 space-y-2';wrap.innerHTML=`<div><h4 class="text-sm font-bold text-white">📸 Hình ảnh sân (tối đa 8 ảnh)</h4><p class="text-[11px] text-slate-400">Ảnh được tự động nén để giảm dung lượng đồng bộ.</p></div><input type="file" accept="image/*" multiple onchange="pzUploadVenuePhotos(this)" class="block w-full text-xs text-slate-300"><div id="pzOwnerVenuePhotosPreview" class="grid grid-cols-2 sm:grid-cols-4 gap-2"></div>`;const desc=$('pzSetVenueDesc')?.parentElement; if(desc)desc.insertAdjacentElement('afterend',wrap);else card.appendChild(wrap);renderOwnerPhotoPreview();}
  const oldGuest=window.renderGuestHomeCard;if(typeof oldGuest==='function')window.renderGuestHomeCard=function(){const r=oldGuest.apply(this,arguments);setTimeout(render,0);return r;};
  pzAfter('renderAll',function(){if(isGuestNow())setTimeout(render,0);if(window.session?.role==='admin')setTimeout(injectOwnerPhotoControls,0);});
  pzAfter('switchTab',function(tab){if(tab==='settings')setTimeout(injectOwnerPhotoControls,0);if(isGuestNow())setTimeout(render,0);});
  document.addEventListener('DOMContentLoaded',()=>setTimeout(()=>{try{if(isGuestNow())render();if(window.session?.role==='admin')injectOwnerPhotoControls();}catch(e){}},400));
  // Re-attach the public gallery/reviews if another guest-page renderer replaces its card.
  const guestCardObserver=new MutationObserver(()=>{const box=$('guestHomeCard');if(box&&isGuestNow()&&!box.querySelector('#pzVenueReviews')){try{render();}catch(e){console.warn('[PZ reviews restore]',e);}}});
  guestCardObserver.observe(document.documentElement,{childList:true,subtree:true});
})();
