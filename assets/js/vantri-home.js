/* Vân Trì Pickleball – premium community shell.
 * UI only: all actions delegate to the existing lobby/community APIs.
 * No database writes, API contracts, matching rules or 21:00/00:00 rules are changed here.
 */
(() => {
  'use strict';
  if (window.__VT_HOME_REDESIGN__) return;
  window.__VT_HOME_REDESIGN__ = true;

  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));

  function ensureProfileImageToolStyles() {
    if ($('pzProfileImageToolStyles')) return;
    const style = document.createElement('style');
    style.id = 'pzProfileImageToolStyles';
    style.textContent = `
      .pz-profile-image-overlay{position:fixed;inset:0;z-index:150000;display:flex;align-items:center;justify-content:center;padding:18px;background:rgba(1,8,20,.94);backdrop-filter:blur(8px)}
      .pz-profile-image-overlay[hidden]{display:none!important}
      .pz-profile-image-viewer{position:relative;display:grid;place-items:center;width:100%;height:100%;}
      .pz-profile-image-viewer img{display:block;max-width:min(96vw,1100px);max-height:88dvh;object-fit:contain;border-radius:12px;box-shadow:0 14px 50px #0009}
      .pz-profile-image-title{position:absolute;top:12px;left:50%;transform:translateX(-50%);max-width:70vw;color:#fff;font-size:13px;font-weight:850;text-align:center;text-shadow:0 2px 8px #000}
      .pz-profile-image-close{position:absolute;top:8px;right:8px;display:grid;place-items:center;width:44px;height:44px;border:1px solid #ffffff55;border-radius:50%;background:#112b4f;color:#fff;font-size:27px;line-height:1}
      .pz-profile-crop-card{width:min(100%,440px);max-height:94dvh;overflow:auto;padding:16px;border:1px solid #31567e;border-radius:20px;background:linear-gradient(160deg,#112d51,#07182f);color:#f4f8ff;box-shadow:0 24px 70px #000b}
      .pz-profile-crop-card h3{margin:0 44px 5px 0;font-size:18px;font-weight:950}
      .pz-profile-crop-card p{margin:0 0 12px;color:#b9cde4;font-size:12px;line-height:1.4}
      .pz-profile-crop-stage{display:grid;place-items:center;width:100%;padding:8px;border:1px solid #31577d;border-radius:14px;background:#020a16}
      .pz-profile-crop-canvas{display:block;width:min(100%,360px);height:auto;max-height:54dvh;object-fit:contain;touch-action:none;cursor:grab;border-radius:8px}
      .pz-profile-crop-canvas:active{cursor:grabbing}
      .pz-profile-crop-zoom{display:grid;gap:6px;margin:14px 0;color:#d8e8fb;font-size:12px;font-weight:800}
      .pz-profile-crop-zoom input{width:100%;accent-color:#48a8ff}
      .pz-profile-crop-actions{display:flex;justify-content:flex-end;gap:9px;margin-top:12px}
      .pz-profile-crop-actions button{min-height:42px;padding:9px 16px;border:1px solid #46688d;border-radius:11px;background:#17375c;color:#fff;font-size:12px;font-weight:900}
      .pz-profile-crop-actions [data-crop-confirm]{border-color:#1686ea;background:linear-gradient(110deg,#168bfa,#075fca)}
      .vt-personal-avatar-wrap{position:relative;flex:0 0 132px;width:132px;height:132px}
      #pzl #vtProfile .vt-personal-avatar-wrap .vt-personal-avatar{width:132px!important;height:132px!important;min-height:132px!important;flex-basis:132px!important;cursor:zoom-in!important}
      #pzl #vtProfile .vt-personal-avatar-wrap .vt-avatar-camera-button{position:absolute;right:0;bottom:1px;z-index:7;display:grid;place-items:center;width:40px;height:40px;min-width:40px;min-height:40px;padding:0;border:3px solid #07172f;border-radius:50%;background:#164d83;color:#fff;font-size:18px;box-shadow:0 3px 10px #0008}
      #pzl #vtProfile .vt-personal-avatar-wrap .vt-personal-avatar .vt-avatar-camera{display:none!important}
      #pzl #vtProfile .vt-personal-cover[data-profile-cover-view],#pzl #vtProfile .vt-public-cover[data-profile-cover-view]{cursor:zoom-in}
      #pzl #vtProfile .vt-public-avatar[data-profile-image-view]{padding:0;border:0;background:transparent;cursor:zoom-in}
      #pzl #vtProfile .vt-public-cover[data-profile-cover-view]{padding:0;text-align:left;border:0}
      #pzl #vtProfile .vt-public-bio{margin:10px 14px;padding:11px 13px;border:1px solid #28517d;border-radius:13px;background:#0c2748;color:#dcecff;font-size:12px;line-height:1.5;white-space:pre-wrap;overflow-wrap:anywhere}
      #pzl #vtProfile .vt-public-bio.is-empty{color:#9db6d4;font-style:italic}
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function showProfileImageViewer(src, title='Ảnh hồ sơ') {
    const url = String(src || '').trim();
    if (!/^https?:\/\//i.test(url)) return false;
    ensureProfileImageToolStyles();
    document.querySelector('.pz-profile-image-overlay[data-viewer]')?.remove();
    const overlay = document.createElement('div');
    overlay.className = 'pz-profile-image-overlay';
    overlay.dataset.viewer = '1';
    overlay.innerHTML = `<div class="pz-profile-image-viewer" role="dialog" aria-modal="true" aria-label="${esc(title)}"><div class="pz-profile-image-title">${esc(title)}</div><button type="button" class="pz-profile-image-close" aria-label="Đóng">×</button><img alt="${esc(title)}"></div>`;
    overlay.querySelector('img').src = url;
    const close = () => { document.removeEventListener('keydown', onKey); overlay.remove(); };
    const onKey = event => { if (event.key === 'Escape') close(); };
    overlay.addEventListener('click', event => { if (event.target === overlay || event.target.closest('.pz-profile-image-close')) close(); });
    document.addEventListener('keydown', onKey);
    document.body.append(overlay);
    return true;
  }

  function cropProfileImage(file, kind='avatar') {
    return new Promise((resolve, reject) => {
      if (!(file instanceof File)) return resolve(null);
      ensureProfileImageToolStyles();
      const aspect = kind === 'cover' ? 16/9 : 1;
      const frameW = 320, frameH = Math.round(frameW/aspect);
      const outW = kind === 'cover' ? 1600 : 1024, outH = Math.round(outW/aspect);
      const objectUrl = URL.createObjectURL(file);
      const image = new Image();
      let overlay, finished = false, baseScale = 1, scale = 1, zoom = 1, x = 0, y = 0, drag = null;
      const cleanup = result => {
        if (finished) return;
        finished = true;
        try { overlay?.remove(); } catch (_) {}
        try { URL.revokeObjectURL(objectUrl); } catch (_) {}
        resolve(result || null);
      };
      image.onerror = () => { try { URL.revokeObjectURL(objectUrl); } catch (_) {} reject(new Error('Không đọc được ảnh đã chọn.')); };
      image.onload = () => {
        overlay = document.createElement('div');
        overlay.className = 'pz-profile-image-overlay';
        const title = kind === 'cover' ? 'Cắt ảnh bìa (16:9)' : 'Cắt ảnh đại diện (1:1)';
        overlay.innerHTML = `<section class="pz-profile-crop-card" role="dialog" aria-modal="true" aria-label="${title}"><button type="button" class="pz-profile-image-close" data-crop-cancel aria-label="Đóng">×</button><h3>${title}</h3><p>Kéo ảnh để căn chỉnh, dùng thanh phóng to để chọn khung hình.</p><div class="pz-profile-crop-stage"><canvas class="pz-profile-crop-canvas" width="${frameW}" height="${frameH}"></canvas></div><label class="pz-profile-crop-zoom">Thu phóng <input type="range" min="1" max="3" step="0.01" value="1" data-crop-zoom></label><div class="pz-profile-crop-actions"><button type="button" data-crop-cancel>Hủy</button><button type="button" data-crop-confirm>DÙNG ẢNH NÀY</button></div></section>`;
        document.body.append(overlay);
        const canvas = overlay.querySelector('canvas'), ctx = canvas.getContext('2d');
        const slider = overlay.querySelector('[data-crop-zoom]');
        baseScale = Math.max(frameW/image.width, frameH/image.height);
        scale = baseScale;
        x = (frameW-image.width*scale)/2; y = (frameH-image.height*scale)/2;
        const clamp = () => { const w=image.width*scale, h=image.height*scale; x=Math.min(0,Math.max(frameW-w,x)); y=Math.min(0,Math.max(frameH-h,y)); };
        const draw = () => { ctx.clearRect(0,0,frameW,frameH); ctx.fillStyle='#020a16'; ctx.fillRect(0,0,frameW,frameH); ctx.drawImage(image,x,y,image.width*scale,image.height*scale); };
        const closeOnEscape = event => { if(event.key==='Escape'){document.removeEventListener('keydown',closeOnEscape);cleanup(null);} };
        document.addEventListener('keydown',closeOnEscape);
        overlay.addEventListener('click', event => { if(event.target===overlay || event.target.closest('[data-crop-cancel]')){document.removeEventListener('keydown',closeOnEscape);cleanup(null);} });
        canvas.addEventListener('pointerdown', event => { drag={pointerId:event.pointerId,startX:event.clientX,startY:event.clientY,originX:x,originY:y};canvas.setPointerCapture?.(event.pointerId); });
        canvas.addEventListener('pointermove', event => { if(!drag || drag.pointerId!==event.pointerId)return; const rect=canvas.getBoundingClientRect(); const factor=frameW/rect.width; x=drag.originX+(event.clientX-drag.startX)*factor; y=drag.originY+(event.clientY-drag.startY)*factor; clamp(); draw(); });
        const endDrag = () => { drag=null; };
        canvas.addEventListener('pointerup',endDrag); canvas.addEventListener('pointercancel',endDrag);
        slider.addEventListener('input', () => { const oldScale=scale, cx=(frameW/2-x)/oldScale, cy=(frameH/2-y)/oldScale; zoom=Number(slider.value)||1; scale=baseScale*zoom; x=frameW/2-cx*scale; y=frameH/2-cy*scale; clamp(); draw(); });
        overlay.querySelector('[data-crop-confirm]').addEventListener('click', () => {
          const output=document.createElement('canvas'); output.width=outW; output.height=outH;
          const out=output.getContext('2d'); const factor=outW/frameW;
          out.fillStyle='#fff';out.fillRect(0,0,outW,outH);out.drawImage(image,x*factor,y*factor,image.width*scale*factor,image.height*scale*factor);
          output.toBlob(blob => {
            if(!blob){document.removeEventListener('keydown',closeOnEscape);cleanup(null);reject(new Error('Không tạo được ảnh đã cắt.'));return;}
            const baseName=String(file.name||'profile-image').replace(/\.[^.]+$/,'');
            const cropped=new File([blob],`${baseName}-${kind}.webp`,{type:'image/webp',lastModified:Date.now()});
            document.removeEventListener('keydown',closeOnEscape);cleanup(cropped);
          },'image/webp',0.9);
        });
        draw();
      };
      image.src = objectUrl;
    });
  }

  // The guest lounge redesign and the PeakZone main home share #tab-rooms.
  // Keep two explicit presentation modes so the Home action can return to the
  // real PeakZone guest dashboard (Live / Registration / Tournaments), rather
  // than simply re-showing the Sảnh Trà Đá landing screen.
  const PEAKZONE_MAIN_HOME_CLASS = 'pz-peakzone-main-home';
  function installWaitExitStyles() {
    if ($('vtWaitExitStyles')) return;
    const style = document.createElement('style');
    style.id = 'vtWaitExitStyles';
    style.textContent = `
      /* Không đặt nút đăng xuất trong Sảnh Trà Đá/Phòng chờ. Nút thoát chỉ ở
         header trang chủ PeakZone chính. */
      #pzl #vtHome .vt-exit-button,
      #pzl #vtHome .vt-wait-exit { display:none!important; }
      #pzl #pzlPane-list > #vtHome ~ .pzl-rules,
      #pzl #pzlPane-list > #vtHome ~ #pzlCheckinCard,
      #pzl #pzlPane-list > #vtHome ~ #pzlMembers {display:none!important;}
      html body #pzl #vtHome .vt-wait-topbar {
        grid-template-columns:28px 40px minmax(0,1fr) 34px 34px!important;
        gap:5px!important;
      }
      html body #pzl #vtHome .vt-wait-topbar>.vt-wait-bell {grid-column:4!important;}
      html body #pzl #vtHome .vt-wait-topbar>.vt-wait-own-avatar {grid-column:5!important;}
      @media(max-width:380px){
        html body #pzl #vtHome .vt-wait-topbar {grid-template-columns:25px 36px minmax(0,1fr) 30px 30px!important;gap:4px!important;}
        html body #pzl #vtHome .vt-wait-topbar>.vt-wait-bell {width:30px!important;height:30px!important;min-width:30px!important;min-height:30px!important;}
        html body #pzl #vtHome .vt-wait-topbar>.vt-wait-own-avatar {width:30px!important;height:30px!important;min-width:30px!important;min-height:30px!important;}
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }
  function installPeakZoneMainHomeStyles() {
    if ($('pzPeakZoneMainHomeStyles')) return;
    const style = document.createElement('style');
    style.id = 'pzPeakZoneMainHomeStyles';
    style.textContent = `
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard #pzLoungeHomeHeader,
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard #pzHomeAttendance,
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard #pzHomeQueue,
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard #pzHomeFeed,
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard #pzHomeOnline,
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard #pzHomeUtilities,
      body.pz-guest-mode.pz-peakzone-main-home #pzGuestStickyTicket,
      body.pz-guest-mode.pz-peakzone-main-home #pzHomeBottomNav { display:none!important; }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-home-legacy-welcome { display:block!important; }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-guest-bottom-nav,
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-home-legacy-nav {
        position:fixed!important; z-index:10020!important; left:50%!important; right:auto!important;
        bottom:calc(7px + env(safe-area-inset-bottom,0px))!important;
        display:flex!important; visibility:visible!important; opacity:1!important; pointer-events:auto!important;
        width:min(620px,calc(100% - 18px))!important; max-width:620px!important;
        min-height:68px!important; margin:0!important; padding:7px 6px!important;
        transform:translateX(-50%)!important; gap:3px!important;
        border:1px solid rgba(121,171,227,.5)!important; border-radius:19px!important;
        background:rgba(7,22,45,.98)!important; box-shadow:0 12px 32px rgba(0,0,0,.46)!important;
        backdrop-filter:blur(14px)!important;
      }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-guest-bottom-nav button {
        display:flex!important; flex:1 1 0!important; flex-direction:column!important;
        align-items:center!important; justify-content:center!important; gap:3px!important;
        min-width:0!important; min-height:52px!important; padding:4px 2px!important;
        border:1px solid transparent!important; border-radius:11px!important;
        background:transparent!important; color:#c6d5e8!important;
      }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-guest-bottom-nav button span { font-size:19px!important; line-height:1!important; }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-guest-bottom-nav button small { display:block!important; color:inherit!important; font-size:9px!important; line-height:1.1!important; font-weight:800!important; white-space:nowrap!important; }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-guest-bottom-nav button.pz-tab-on,
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-guest-bottom-nav button.is-active { color:#ffbf2e!important; background:rgba(255,191,46,.08)!important; }
      body.pz-guest-mode.pz-peakzone-main-home #mainApp main { padding-bottom:calc(112px + env(safe-area-inset-bottom,0px))!important; }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard { display:block!important; max-width:760px!important; padding-bottom:calc(112px + env(safe-area-inset-bottom,0px))!important; }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard #gSecLive #gGuestLobbyQueue.pz-home-legacy-queue { display:block!important; }
      /* Main PeakZone page: keep all header content below the device safe area. */
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-guest-topbar {
        position:sticky!important;top:0!important;z-index:35!important;
        display:flex!important;align-items:center!important;justify-content:space-between!important;gap:10px!important;
        padding-top:calc(12px + env(safe-area-inset-top,0px))!important;
      }
      /* The single red exit button sits beside the greeting, not beside the brand bar. */
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-main-home-greeting-row {
        display:flex!important;align-items:center!important;justify-content:space-between!important;
        gap:10px!important;width:100%!important;min-width:0!important;margin-top:8px!important;
      }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-main-home-greeting-row > h2 {
        flex:1 1 auto!important;min-width:0!important;margin:0!important;line-height:1.2!important;
      }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-main-home-greeting-row > .pz-guest-logout {
        display:inline-flex!important;align-items:center!important;justify-content:center!important;
        flex:0 0 auto!important;align-self:center!important;margin:0 0 0 auto!important;
        min-height:38px!important;padding:8px 15px!important;white-space:nowrap!important;
        border:1px solid rgba(254,205,211,.72)!important;border-radius:999px!important;
        background:linear-gradient(120deg,#be123c,#e11d48)!important;color:#fff!important;
        font-size:12px!important;font-weight:950!important;line-height:1!important;
        box-shadow:0 5px 14px rgba(190,18,60,.32)!important;
      }
      body.pz-guest-mode.pz-peakzone-main-home #guestHomeCard .pz-main-home-greeting-row > .pz-guest-logout:disabled {opacity:.65!important;cursor:wait!important;}
      #guestHomeCard #pzMainHomeLogoutBar {display:none!important;}
      html body.vt-profile-open.vt-profile-own #pzl #vtProfile.vt-personal-profile-screen {
        display:block!important; visibility:visible!important; opacity:1!important; pointer-events:auto!important;
        position:fixed!important; inset:0!important; z-index:10080!important; overflow-x:hidden!important; overflow-y:auto!important;
      }
      html body.vt-profile-open.vt-profile-own #pzl #vtProfile .vt-personal-bottom-nav {
        display:flex!important; visibility:visible!important; opacity:1!important; pointer-events:auto!important;
        position:fixed!important; left:50%!important; right:auto!important;
        bottom:calc(5px + env(safe-area-inset-bottom,0px))!important; z-index:10100!important;
        transform:translateX(-50%)!important;
      }
      html body.vt-profile-open.vt-profile-own #pzl>.vt-chat-bottom-nav { display:none!important; visibility:hidden!important; pointer-events:none!important; }
      /* The Vân Trì member profile is a separate full-screen route. Do not let
         the lobby's game/chat split panes remain visible behind or beside it. */
      html body.vt-profile-open.vt-profile-own #pzl.vt-profile-mode {
        position:fixed!important; inset:0!important; z-index:12000!important;
        display:block!important; width:100vw!important; max-width:none!important;
        height:100dvh!important; min-height:0!important; max-height:100dvh!important;
        padding:0!important; margin:0!important; overflow:hidden!important;
        grid-template-columns:none!important; grid-template-rows:none!important;
        transform:none!important; contain:none!important;
      }
      html body.vt-profile-open.vt-profile-own #pzl.vt-profile-mode > :not(#vtProfile) {
        display:none!important; visibility:hidden!important; pointer-events:none!important;
      }
      html body.vt-profile-open.vt-profile-own #pzl.vt-profile-mode > #vtProfile.vt-personal-profile-screen {
        display:block!important; position:absolute!important; inset:0!important;
        width:100%!important; height:100%!important; min-height:0!important;
        max-width:none!important; max-height:none!important; margin:0!important;
        overflow-x:hidden!important; overflow-y:auto!important; z-index:12001!important;
      }
      html body.vt-profile-open.vt-profile-own #pzl.vt-profile-mode #vtProfile .vt-personal-bottom-nav {
        position:fixed!important; left:50%!important; right:auto!important;
        bottom:calc(5px + env(safe-area-inset-bottom,0px))!important;
        z-index:12003!important; display:flex!important; visibility:visible!important;
        opacity:1!important; pointer-events:auto!important; transform:translateX(-50%)!important;
      }
      /* Public member profiles use the same isolated route layer. Their own
         five-item dock is styled by vantri-mobile.css, matching the normal lounge dock. */
      html body.vt-profile-open.vt-profile-public #pzl.vt-profile-mode {
        position:fixed!important; inset:0!important; z-index:12000!important;
        display:block!important; width:100vw!important; max-width:none!important;
        height:100dvh!important; min-height:0!important; max-height:100dvh!important;
        padding:0!important; margin:0!important; overflow:hidden!important;
        grid-template-columns:none!important; grid-template-rows:none!important;
        transform:none!important; contain:none!important;
      }
      html body.vt-profile-open.vt-profile-public #pzl.vt-profile-mode > :not(#vtProfile) {
        display:none!important; visibility:hidden!important; pointer-events:none!important;
      }
      html body.vt-profile-open.vt-profile-public #pzl.vt-profile-mode > #vtProfile.vt-public-member-profile {
        display:block!important; position:absolute!important; inset:0!important;
        width:100%!important; height:100%!important; min-height:0!important;
        max-width:none!important; max-height:none!important; margin:0!important;
        overflow-x:hidden!important; overflow-y:auto!important; z-index:12001!important;
      }
      html body.vt-profile-open.vt-profile-public #pzl #vtProfile .vt-public-bottom-nav {
        position:fixed!important; left:50%!important; right:auto!important;
        bottom:calc(5px + env(safe-area-inset-bottom,0px))!important;
        z-index:12003!important; display:grid!important; visibility:visible!important;
        opacity:1!important; pointer-events:auto!important; transform:translateX(-50%)!important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }
  function restorePeakZoneGuestQuickActions() {
    const box = $('guestHomeCard');
    const live = box?.querySelector('#gSecLive');
    if (!box || !live) return;
    const utilities = $('pzHomeUtilities');
    const quick = box.querySelector('.pz-guest-main-actions');
    if (quick && utilities?.contains(quick)) box.insertBefore(quick, live);
    const lounge = $('pzLounge');
    if (lounge && utilities?.contains(lounge)) box.insertBefore(lounge, live);
  }

  // Use the real logout button already rendered in the PeakZone main-home
  // header. Remove the old duplicate that used to sit beside the match section.
  // The original button calls pzGuestLogoutWithSummary(), which presents the
  // session-ending image before clearing the guest session.
  function ensurePeakZoneMainHomeLogout() {
    const box = $('guestHomeCard');
    if (!box) return false;
    box.querySelector('#pzMainHomeLogoutBar')?.remove();
    const header = box.querySelector('.pz-guest-topbar');
    const welcome = box.querySelector('.pz-guest-welcome');
    const title = welcome?.querySelector('h2');
    const button = box.querySelector('#pzMainHomeLogout') || header?.querySelector('.pz-guest-logout') || box.querySelector('.pz-guest-logout');
    if (!button || !welcome || !title) return false;

    let row = welcome.querySelector('.pz-main-home-greeting-row');
    if (!row) {
      row = document.createElement('div');
      row.className = 'pz-main-home-greeting-row';
      title.parentNode.insertBefore(row, title);
    }
    if (title.parentElement !== row) row.prepend(title);
    if (button.parentElement !== row) row.append(button);

    button.id = 'pzMainHomeLogout';
    button.type = 'button';
    button.setAttribute('aria-label', 'Thoát tài khoản PeakZone');
    button.setAttribute('title', 'Thoát và xem ảnh kết thúc phiên');
    button.classList.add('pz-main-home-exit');
    return true;
  }

  function refreshPeakZoneMainHomeLogout() {
    if (!document.body.classList.contains(PEAKZONE_MAIN_HOME_CLASS)) return;
    ensurePeakZoneMainHomeLogout();
  }

  function isElementActuallyVisible(element) {
    if (!element || element.hidden || element.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle ? window.getComputedStyle(element) : null;
    return !style || (style.display !== 'none' && style.visibility !== 'hidden');
  }

  // Also initialize on a direct post-login visit to PeakZone. Previously the
  // exit control was only created after returning from the Vân Trì lounge, so
  // guests who opened the main Live tab first never received the button.
  function syncPeakZoneMainHomeMode() {
    const guest = window.session?.role === 'guest' || document.body.classList.contains('pz-guest-mode');
    const mainVisible = isElementActuallyVisible($('mainApp'));
    const loungeVisible = isElementActuallyVisible($('pzl'));
    if (guest && mainVisible && !loungeVisible) {
      document.body.classList.add(PEAKZONE_MAIN_HOME_CLASS);
      ensurePeakZoneMainHomeLogout();
    } else if (!guest || loungeVisible || !mainVisible) {
      document.body.classList.remove(PEAKZONE_MAIN_HOME_CLASS);
    }
  }

  function activatePeakZoneMainHome() {
    if (!(window.session?.role === 'guest' || document.body.classList.contains('pz-guest-mode'))) return;
    installPeakZoneMainHomeStyles();
    document.body.classList.add(PEAKZONE_MAIN_HOME_CLASS);
    restorePeakZoneGuestQuickActions();
    window.pzApplyGuestTabs?.();
    // Select the live section first (which also updates the original 5-tab nav),
    // then return the viewport to the top of the true PeakZone home.
    window.scrollGuestSection?.('gSecLive');
    const personalTab = document.querySelector('#guestHomeCard .pz-guest-bottom-nav button[onclick*="gSecProfile"] small');
    if (personalTab) personalTab.textContent = 'Cá nhân';
    ensurePeakZoneMainHomeLogout();
    window.scrollTo?.({ top: 0, behavior: 'auto' });
  }
  function leavePeakZoneMainHome() {
    document.body.classList.remove(PEAKZONE_MAIN_HOME_CLASS);
  }
  installPeakZoneMainHomeStyles();
  installWaitExitStyles();

  // PeakZone's own profile remains the native guest profile section (#gSecProfile).
  // It must never be redirected into the separate Vân Trì/Sảnh Trà Đá member profile.
  document.addEventListener('click', event => {
    const button = event.target?.closest?.('#mainApp #guestHomeCard .pz-guest-bottom-nav button[onclick*="gSecProfile"]');
    if (!button) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    const shell = $('pzl');
    if (shell) { shell.hidden = true; shell.setAttribute('aria-hidden', 'true'); }
    document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open', 'vt-chat-screen-active', 'vt-profile-open', 'vt-profile-own');
    $('mainApp')?.classList.remove('hidden');
    window.pzApplyGuestTabs?.();
    window.requestAnimationFrame?.(() => window.scrollGuestSection?.('gSecProfile', button));
  }, true);

  // renderGuestHomeCard replaces the contents of the Live section. Keep the
  // PeakZone-only logout control attached after subsequent data refreshes too.
  const basePeakZoneGuestRender = window.renderGuestHomeCard;
  if (typeof basePeakZoneGuestRender === 'function' && !basePeakZoneGuestRender.__pzMainHomeLogoutWrapped) {
    const renderWithPeakZoneLogout = function (...args) {
      const result = basePeakZoneGuestRender.apply(this, args);
      const attach = () => {
        syncPeakZoneMainHomeMode();
        refreshPeakZoneMainHomeLogout();
      };
      if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(attach);
      else window.setTimeout(attach, 0);
      return result;
    };
    renderWithPeakZoneLogout.__pzMainHomeLogoutWrapped = true;
    window.renderGuestHomeCard = renderWithPeakZoneLogout;
  }
  if (typeof window.pzAfter === 'function') {
    window.pzAfter('renderAll', refreshPeakZoneMainHomeLogout);
    window.pzAfter('renderAll', syncPeakZoneMainHomeMode);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', syncPeakZoneMainHomeMode, { once: true });
  } else {
    window.setTimeout(syncPeakZoneMainHomeMode, 0);
  }
  window.addEventListener('pz-lobby-ready', () => window.setTimeout(syncPeakZoneMainHomeMode, 0));
  window.addEventListener('pageshow', syncPeakZoneMainHomeMode);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncPeakZoneMainHomeMode(); });

  // If a lounge/chat overlay is opened again from the main home, restore the
  // Sảnh mode. The Home action will re-enter this mode on the next return.
  document.addEventListener('click', event => {
    if (event.target?.closest?.('#guestHomeCard [onclick*="PZLobbyOpen"], #guestHomeCard [data-home-lobby], #guestHomeCard [data-home-checkin]')) {
      leavePeakZoneMainHome();
    }
  }, true);
  const ICONS = Object.freeze({
    bell: '<path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"',
    chat: '<path d="M20 11.5a7.5 7.5 0 0 1-8 7.5 8.7 8.7 0 0 1-3.7-.8L4 20l1.2-3.7A7.2 7.2 0 0 1 4 12c0-4.1 3.6-7.5 8-7.5s8 3.4 8 7.5Z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>',
    ticket: '<path d="M4 7.5A2.5 2.5 0 0 0 6.5 5h11A2.5 2.5 0 0 0 20 7.5v1a2.5 2.5 0 0 0 0 5v1a2.5 2.5 0 0 0-2.5 2.5h-11A2.5 2.5 0 0 0 4 14.5v-1a2.5 2.5 0 0 0 0-5Z"/><path d="m8.5 12 2.2 2.2 4.8-5"/><path d="M8 8.5v.01M8 16v.01"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0Z"/><path d="M7 6H4v2a4 4 0 0 0 4 4M17 6h3v2a4 4 0 0 1-4 4"/>',
    message: '<path d="M21 11.5a8.4 8.4 0 0 1-9 8.2 9.7 9.7 0 0 1-4.2-.9L3 20l1.3-4.1A7.9 7.9 0 0 1 3 11.5a8.4 8.4 0 0 1 9-8.2 8.4 8.4 0 0 1 9 8.2Z"/>',
    home: '<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1Z"/>',
    users: '<path d="M16 21v-2a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v2M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z"/><path d="M17 11a4 4 0 0 0 0-8M21 21v-2a4 4 0 0 0-3-3.9"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    gamepad: '<path d="M6 9h12a4 4 0 0 1 3.8 5l-1 3.5a2.5 2.5 0 0 1-4.2 1.1L14 16h-4l-2.6 2.6a2.5 2.5 0 0 1-4.2-1.1l-1-3.5A4 4 0 0 1 6 9Z"/><path d="M7 12v4M5 14h4M16.5 13.5h.01M18.5 15.5h.01"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
    logout: '<path d="M10 17l5-5-5-5M15 12H3"/><path d="M12 3h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6"/>',
    chevron: '<path d="m9 18 6-6-6-6"/>',
    back: '<path d="m15 18-6-6 6-6"/>',
    play: '<path d="m8 5 11 7-11 7Z" fill="currentColor" stroke="none"/>',
    pause: '<path d="M8 5h3v14H8zM15 5h3v14h-3z" fill="currentColor" stroke="none"/>',
    court: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16M3 12h18M7 4v16M17 4v16"/>',
    search: '<circle cx="10.8" cy="10.8" r="6.3"/><path d="m16 16 4.5 4.5"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    sparkle: '<path d="m12 3 1.6 6.4L20 11l-6.4 1.6L12 19l-1.6-6.4L4 11l6.4-1.6Z"/>',
    heart: '<path d="M20.8 8.7c0 5.1-8.8 11-8.8 11s-8.8-5.9-8.8-11A4.7 4.7 0 0 1 12 6.2a4.7 4.7 0 0 1 8.8 2.5Z"/>',
    thumb: '<path d="M7 10v10H4a2 2 0 0 1-2-2v-6a2 2 0 0 1 2-2Zm0 0 4-7a3 3 0 0 1 2 3v3h5.2a2.8 2.8 0 0 1 2.7 3.5l-1.5 6A3.2 3.2 0 0 1 16.3 21H7"/>',
    share: '<path d="M12 16V4m0 0L7 9m5-5 5 5"/><path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>',
    ball: '<circle cx="12" cy="12" r="9"/><path d="M8 5.5c2 2 2 4.5 0 6.5M16 5.5c-2 2-2 4.5 0 6.5M8 18.5c2-2 2-4.5 0-6.5M16 18.5c-2-2-2-4.5 0-6.5"/>'
  });
  const iconSvg = (name, extra = '') => `<svg class="vt-icon ${extra}" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ICONS.sparkle}</svg>`;
  window.VTIconSvg = iconSvg;
  const cleanId = value => String(value ?? '').trim();
  let view = 'home';
  let lastMarkup = '';
  let actionBusy = false;
  let homeWarmAt = 0;
  let sharedMatchRefreshAt = 0;
  let sharedMatchRefreshBusy = false;
  let previousScrollTop = 0;
  let profileReturnScroll = 0;
  let notificationUnreadCount = 0;
  let notificationReturnView = 'home';
  let notificationLastFetchAt = 0;
  let notificationFetchBusy = false;
  const isUuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(value || ''));

  const phoneDigits = value => String(value || '').replace(/\D/g, '');
  const getMembers = () => {
    // Prefer the live lobby closure over the last rendered public cache.
    const liveRows = window.PZGetCurrentLobbyMembers?.();
    if (Array.isArray(liveRows) && liveRows.length) return liveRows;
    return Array.isArray(window.__vtList) ? window.__vtList : [];
  };
  const getMe = () => {
    // The lobby closure owns the authoritative identity. __vtMe can be stale
    // after switching rooms or restoring a guest session, so it is secondary.
    const live = window.PZGetCurrentLobbyMember?.();
    if (live?.id) { window.__vtMe = live; return live; }
    const currentPhone = phoneDigits(window.session?.phone);
    if (currentPhone) {
      const rosterMatch = getMembers().find(person => phoneDigits(person?.phone) === currentPhone && person?.id);
      if (rosterMatch) return rosterMatch;
    }
    const cached = window.__vtMe;
    if (!cached?.id) return null;
    const cachedPhone = phoneDigits(cached.phone);
    if (!currentPhone || !cachedPhone || cachedPhone === currentPhone) return cached;
    return null;
  };
  // The main app state is a top-level lexical `let state`, not a window property.
  const appState = () => { try { return typeof state !== 'undefined' && state && typeof state === 'object' ? state : null; } catch (_) { return null; } };
  const communityProfile = id => id ? (window.PZCommunityProfileForMember?.(String(id)) || null) : null;
  const communityProfileForPerson = p => {
    // Waiting-list rows use a synthetic display id (p_lbm_...), while the profile
    // directory is indexed by the stable Supabase lobby member UUID. Prefer that UUID.
    for (const id of [p?.lobbyMemberId, p?.member_id, p?.id]) {
      const found = communityProfile(id);
      if (found) return found;
    }
    return null;
  };
  const memberById = id => getMembers().find(p => String(p.id) === String(id)) || null;
  const getName = p => communityProfileForPerson(p)?.display_name || p?.display_name || p?.name || 'Thành viên';
  const getAvatar = p => communityProfileForPerson(p)?.avatar_url || p?.avatar_url || p?.avatarUrl || '';
  const initials = value => String(value || 'VT').trim().split(/\s+/).slice(-2).map(x => x[0] || '').join('').toUpperCase() || 'VT';
  const avatar = (person, extra = '') => {
    const id = cleanId(person?.id);
    const name = getName(person);
    const src = getAvatar(person);
    return `<button type="button" class="vt-avatar ${extra}" data-user="${esc(id)}" aria-label="Xem hồ sơ ${esc(name)}">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(initials(name))}</span>`}</button>`;
  };
  const avatarStatic = (person, extra = '') => {
    const name = getName(person), src = getAvatar(person);
    return `<span class="vt-avatar ${extra}" aria-hidden="true">${src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async">` : `<span>${esc(initials(name))}</span>`}</span>`;
  };
  const asArray = value => Array.isArray(value) ? value : [];
  const isOnline = p => p?.online === true || p?.online === 1 || p?.online === '1' || p?.online === 'true' || p?.online === 't' || p?.lobbyOnline === true;
  const safeRoom = () => {
    const me = getMe();
    try { return (appState()?.rooms || []).find(r => String(r.code || '').toUpperCase() === String(me?.room || '').toUpperCase()) || null; }
    catch (_) { return null; }
  };
  const roomMatches = () => {
    const room = safeRoom();
    try { return asArray(appState()?.matches).filter(m => room && String(m.roomId) === String(room.id)); }
    catch (_) { return []; }
  };
  // Match records are owned by the shared PeakZone state and are synced through
  // peakzone_state (Realtime + pull fallback). Resolve a guest match by both the
  // durable player id and the stable Lobby member id, because the guest page may
  // have the Lobby row before its local players projection has materialized.
  const findMyActiveMatch = (matches, app, room, me) => {
    if (!me?.id || !room?.id) return null;
    const memberId = String(me.id);
    const phone = phoneDigits(me.phone);
    const roomPlayers = asArray(app?.players).filter(p => !p?.left && String(p?.roomId) === String(room.id));
    const ownPlayers = roomPlayers.filter(p =>
      String(p?.lobbyMemberId || '') === memberId || (phone && phoneDigits(p?.phone) === phone)
    );
    const ownIds = new Set(ownPlayers.map(p => String(p.id)));
    ownIds.add(`p_lbm_${room.id}_${memberId}`);
    // Some legacy match rows stored the Lobby member UUID itself as the team id.
    ownIds.add(memberId);
    const playerById = new Map(roomPlayers.map(p => [String(p.id), p]));
    return asArray(matches).find(match => {
      const ids = [...asArray(match?.teamA), ...asArray(match?.teamB)].map(String);
      return ids.some(id => {
        if (ownIds.has(id)) return true;
        const player = playerById.get(id);
        return !!player && (String(player.lobbyMemberId || '') === memberId || (phone && phoneDigits(player.phone) === phone));
      });
    }) || null;
  };
  const matchPlayerLabel = (ids, app) => asArray(ids).map(id => {
    const p = asArray(app?.players).find(row => String(row.id) === String(id))
      || getMembers().find(row => String(row.id) === String(id));
    return p ? getName(p) : 'Thành viên';
  }).join(' & ') || 'Chưa có dữ liệu';
  const roomCourts = () => {
    const room = safeRoom();
    try { return room && typeof courtsOfRoom === 'function' ? asArray(courtsOfRoom(room)) : []; }
    catch (_) { return []; }
  };
  const waitingPlayers = () => {
    const me = getMe();
    try { return me ? asArray(window.PZLobbyDisplayWaitingPlayers?.(me.room)) : []; }
    catch (_) { return []; }
  };
  const actionState = () => {
    const me = getMe();
    const original = $('pzlStart');
    const status = window.PZLobbyGuestStatus?.() || {};
    const retry = original?.dataset.do === 'retry';
    const owner = me?.isOwnerLounge === true;
    const blocked = owner || !!me?.socialOnly || !!me?.dailyResetRequired || !!status.social;
    const ready = status.ready ?? !!me?.ready;
    const paused = status.queueStatus === 'paused' || me?.queueStatus === 'paused';
    const disabled = !retry && (!me || blocked || !original || original.disabled || original.hidden);
    return {
      retry, owner, blocked, ready,
      label: retry ? 'THỬ KẾT NỐI LẠI SẢNH' : blocked ? 'XÉ VÉ ĐANG TẠM KHÓA' : ready ? 'TẠM DỪNG XÉ VÉ' : paused ? 'TIẾP TỤC XÉ VÉ' : 'BẮT ĐẦU XÉ VÉ',
      icon: ready ? 'pause' : 'play',
      sub: retry ? 'Khôi phục kết nối sảnh chờ' : blocked ? 'Sảnh giao lưu vẫn mở' : ready ? 'Bạn đang trong danh sách chờ ghép trận.' : paused ? 'Bạn đã tạm dừng ghép trận.' : 'Chủ động bắt đầu xé vé khi sẵn sàng.',
      paused,
      disabled: disabled || actionBusy
    };
  };
  const sinceLastMatch = () => {
    const me = getMe(), room = safeRoom();
    if (!me || !room) return 0;
    try {
      const player = asArray(appState()?.players).find(p => p.roomId === room.id && String(p.lobbyMemberId) === String(me.id));
      if (!player) return 0;
      return Math.max(0, ...asArray(appState()?.logs)
        .filter(log => log.kind === 'match' && [...asArray(log.winIds), ...asArray(log.loseIds)].includes(player.id))
        .map(log => Number(new Date(log.ts)) || 0));
    } catch (_) { return 0; }
  };
  const courtImage = name => {
    try {
      const settings = appState()?.settings || {};
      const pathOrUrl = String(settings.courtImagePaths?.[name] || '');
      const base = String(window.SUPABASE_URL || (typeof SUPABASE_URL !== 'undefined' ? SUPABASE_URL : '')).replace(/\/$/,'');
      if (base && pathOrUrl.startsWith(base + '/storage/v1/object/public/pz-community/') && /^https:\/\//i.test(pathOrUrl)) return pathOrUrl;
      const legacy = settings.courtImages?.[name];
      return /^data:image\/(?:jpeg|png|webp);base64,[\w+/=]+$/.test(String(legacy || '')) ? legacy : '';
    } catch (_) { return ''; }
  };
  const playerName = id => {
    try { return asArray(appState()?.players).find(p => String(p.id) === String(id))?.name || 'Thành viên'; }
    catch (_) { return 'Thành viên'; }
  };
  const matchCard = (court, matches, canEdit) => {
    const match = matches.find(m => String(m.courtName) === String(court));
    const image = courtImage(court);
    const names = match ? [...asArray(match.teamA), ...asArray(match.teamB)].map(playerName) : [];
    const people = names.length ? `${names.length} người` : 'Chưa có trận đấu';
    const photoStyle = image ? ` style="background-image:url('${esc(image)}')"` : '';
    return `<article class="vt-court-card ${match ? 'is-live' : 'is-empty'}">
      <div class="vt-court-photo ${image ? 'has-photo' : 'vt-court-art'}"${photoStyle} aria-label="${esc(court)}">
        <span class="vt-live-pill ${match ? 'is-live' : ''}">${match ? `<i></i> ĐANG THI ĐẤU` : 'SÂN TRỐNG'}</span>
        <b>${esc(court)}</b>
      </div>
      <div class="vt-court-meta"><span>${esc(people)}</span>${match ? `<small>${esc(names.slice(0,4).join(' · '))}</small>` : '<small>Sẵn sàng cho lượt tiếp theo</small>'}</div>
      ${canEdit ? `<label class="vt-photo-edit">${image ? 'Đổi ảnh sân' : 'Thêm ảnh sân'}<input type="file" accept="image/jpeg,image/png,image/webp" data-court="${esc(court)}" hidden></label>` : ''}
    </article>`;
  };

  const communityPreview = () => {
    const html = window.PZCommunityHomePreview?.();
    if (html) return html;
    return '<div class="vt-empty"><span>✦</span><b>Khoảnh khắc Vân Trì</b><small>Bảng tin sẽ hiển thị khi tải được bài viết cộng đồng.</small><button type="button" data-vt="community">Mở Cộng đồng</button></div>';
  };

  function openProfile(id, fallback = null, forceOwn = false) {
    const rawId = cleanId(id);
    const member = memberById(rawId) || (String(getMe()?.id) === rawId ? getMe() : null) || fallback;
    if (!member) return false;
    const me = getMe();
    const memberId = cleanId(member.id || rawId);
    const own = forceOwn === true || String(me?.id) === memberId;
    const mapped = communityProfile(memberId) || {};
    const profileId = cleanId(mapped.profile_id || fallback?.profile_id || (isUuid(rawId) ? rawId : ''));
    const slots = asArray(member.time_slots || member.timeSlots);
    const before = document.querySelector('#pzl main')?.scrollTop || 0;
    profileReturnScroll = before;
    const profileHost = $('pzl');
    if (profileHost) {
      profileHost.hidden = false;
      profileHost.removeAttribute('aria-hidden');
      profileHost.style.removeProperty('display');
      // A personal Vân Trì profile is a standalone screen, not a pane inside
      // the split games/chat layout. Reset all previous overlay/floating modes.
      profileHost.classList.remove(
        'pzl-board-home-focus', 'pzl-game-page-focus', 'pzl-private-game-focus',
        'pzl-chat-floating-shell', 'pzl-chat-floating-list'
      );
      // Both own and other-member profiles are independent full-screen views.
      // Keep the active profile kind explicit so each view gets its own controls.
      profileHost.classList.add('vt-profile-mode');
    }
    if (own) document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open', 'vt-chat-screen-active');
    $('vtProfile')?.remove();
    const dialog = document.createElement('section');
    dialog.id = 'vtProfile';
    dialog.className = 'vt-profile-screen';
    document.body.classList.add('vt-profile-open');
    document.body.classList.toggle('vt-profile-own', own);
    document.body.classList.toggle('vt-profile-public', !own);
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-label', `Hồ sơ ${getName(member)}`);
    let loadedProfileItems = [];

    const renderProfile = (remote = null) => {
      const data = remote?.profile || remote || {};
      if (Array.isArray(remote?.items)) loadedProfileItems = remote.items;
      const name = data.display_name || mapped.display_name || member.display_name || member.name || 'Thành viên';
      const avatarUrl = data.avatar_url || mapped.avatar_url || member.avatar_url || '';
      const coverUrl = data.cover_url || mapped.cover_url || '';
      const bio = String(data.bio ?? mapped.bio ?? '').slice(0,320);
      const posts = loadedProfileItems;
      const postMarkup = posts.length ? posts.map(post => {
        const media = asArray(post.media).map(item => {
          const url = String(item.url || '');
          if (!/^https:\/\//i.test(url)) return '';
          return String(item.mime || '').startsWith('video/')
            ? `<video controls playsinline preload="metadata" src="${esc(url)}"></video>`
            : `<img src="${esc(url)}" alt="Ảnh bài viết" loading="lazy" decoding="async">`;
        }).join('');
        const stamp = post.created_at ? new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(post.created_at)) : '';
        return `<article class="vt-profile-post"><small>${esc(stamp)}</small><p>${esc(post.content || '')}</p>${media}</article>`;
      }).join('') : (window.PZCommunityPostsBy?.(memberId) || '<div class="vt-empty"><span>✦</span><b>Chưa có bài viết</b><small>Chưa có bài viết công khai được tải cho thành viên này.</small></div>');
      const avatarMarkup = avatarUrl
        ? `<img src="${esc(avatarUrl)}" alt="Ảnh đại diện ${esc(name)}" loading="lazy" decoding="async">`
        : `<span>${esc(initials(name))}</span>`;
      // An uploaded cover is displayed as the actual image, with no club/racket overlay.
      const coverStyle = /^https:\/\//i.test(coverUrl) ? ` style="background-image:url('${esc(coverUrl)}')"` : '';
      dialog.setAttribute('aria-label', `Hồ sơ ${name}`);

      if (own) {
        const app = appState() || {};
        const phoneDigits = String(member.phone || me?.phone || '').replace(/\D/g,'');
        const player = asArray(app.players).find(p => String(p.lobbyMemberId || '') === memberId)
          || (phoneDigits ? asArray(app.players).find(p => String(p.phone || '').replace(/\D/g,'') === phoneDigits) : null)
          || null;
        const playerId = player?.id;
        const history = playerId ? asArray(app.logs)
          .filter(log => log.kind === 'match' && !log.undone && !log.cancelled
            && [...asArray(log.winIds), ...asArray(log.loseIds)].some(id => String(id) === String(playerId)))
          .sort((a,b) => (Number(b.ts) || Date.parse(b.ts || '') || 0) - (Number(a.ts) || Date.parse(a.ts || '') || 0)) : [];
        const wins = playerId ? history.filter(log => asArray(log.winIds).some(id => String(id) === String(playerId))).length : 0;
        const winRate = history.length ? Math.round(wins / history.length * 100) : 0;
        const rawDupr = player?.duprDoubles ?? player?.dupr ?? player?.duprSingles;
        const dupr = Number.isFinite(Number(rawDupr)) && rawDupr !== null && rawDupr !== '' ? Number(rawDupr).toFixed(2) : '—';
        const fmtDate = value => {
          if (!value) return 'Chưa có dữ liệu ngày';
          const date = new Date(Number(value) || value);
          return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric'}).format(date);
        };
        const historyMarkup = history.length ? history.slice(0,6).map(log => {
          const won = asArray(log.winIds).some(id => String(id) === String(playerId));
          const opponentNames = won ? asArray(log.loseNames) : asArray(log.winNames);
          const opponent = opponentNames.length ? opponentNames.join(' & ') : 'Đối thủ';
          return `<article class="vt-personal-history-row"><span class="vt-history-result ${won ? 'is-win' : 'is-loss'}">${won ? 'W' : 'L'}</span><span><b>${won ? 'Chiến thắng' : 'Đã tham gia trận'}</b><small>Đối thủ: ${esc(opponent)}</small></span><time>${esc(fmtDate(log.ts || log.day))}</time></article>`;
        }).join('') : '<div class="vt-personal-empty">Chưa có lịch sử trận đấu được đồng bộ cho hồ sơ này.</div>';
        const slotsText = slots.length ? slots.join(' · ') : 'Chưa cập nhật khung giờ chơi.';
        const socialCount = value => Number.isFinite(Number(value)) ? new Intl.NumberFormat('vi-VN').format(Number(value)) : '—';
        const postCount = Number(data.post_count ?? mapped.post_count ?? member.post_count ?? posts.length) || 0;
        // The label is rendered in the profile footer; derive it from the same
        // live profile count instead of referencing an undeclared variable.
        const postCountLabel = `${socialCount(postCount)} bài viết`;
        const followersCount = data.followers_count ?? data.follower_count ?? mapped.followers_count ?? mapped.follower_count;
        const followingCount = data.following_count ?? mapped.following_count;
        const usernameSource = data.username || data.handle || mapped.username || mapped.handle || member.username || member.handle || '';
        const username = usernameSource
          ? '@' + String(usernameSource).replace(/^@+/, '')
          : '@' + String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '').slice(0,24);
        const isVerified = data.is_verified === true || data.verified === true || mapped.is_verified === true || mapped.verified === true || member.is_verified === true || member.verified === true;
        const maskedPhone = phoneDigits.length >= 4 ? `${'•'.repeat(Math.max(0, phoneDigits.length - 3))}${phoneDigits.slice(-3)}` : 'Chưa liên kết số điện thoại';
        dialog.classList.add('vt-personal-profile-screen');
        dialog.innerHTML = `
          <header class="vt-profile-top vt-personal-top">
            <button type="button" class="vt-personal-back" data-profile-back-lounge aria-label="Quay về sảnh Trà đá" title="Quay về sảnh Trà đá">${iconSvg('back')}</button>
            <div class="vt-personal-top-brand"><b>Hồ sơ cá nhân</b></div>
            <button type="button" class="vt-personal-settings" data-profile-settings aria-label="Cài đặt thông báo" title="Cài đặt">⚙</button>
          </header>
          <section class="vt-personal-hero">
            <div class="vt-personal-cover${coverUrl ? ' has-cover' : ' is-default-cover'}"${coverStyle}${coverUrl ? ` data-profile-cover-view data-image-src="${esc(coverUrl)}" role="button" tabindex="0" aria-label="Xem ảnh bìa"` : ''}>
              ${coverUrl ? '' : `<div class="vt-personal-cover-default"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt=""><span><b>VÂN TRÌ</b><small>PICKLEBALL CLUB</small><em>Kết nối · Giao lưu · Cùng chơi vui!</em></span><i aria-hidden="true">●</i></div>`}
              <button type="button" class="vt-personal-cover-edit" data-profile-cover aria-label="Đổi ảnh bìa" title="Tải ảnh bìa lên">▧</button>
            </div>
            <div class="vt-personal-identity">
              <div class="vt-personal-avatar-wrap"><button type="button" class="vt-personal-avatar" data-profile-image-view data-image-src="${esc(avatarUrl)}" aria-label="Xem ảnh đại diện">${avatarMarkup}</button><button type="button" class="vt-avatar-camera-button" data-profile-avatar aria-label="Đổi ảnh đại diện" title="Đổi ảnh đại diện">📷</button></div>
              <div class="vt-personal-name">
                <h2>${esc(name)}${isVerified ? '<span class="vt-profile-verified" aria-label="Tài khoản đã xác minh">✓</span>' : ''}</h2>
                <small class="vt-personal-handle">${esc(username)}</small>
                <span class="vt-online ${isOnline(member) || own ? 'is-online' : ''}"><i></i>${isOnline(member) || own ? 'Đang online' : 'Thành viên Vân Trì'}</span>
              </div>
            </div>
          </section>
          <section class="vt-personal-stats vt-personal-social-stats" aria-label="Thống kê cộng đồng">
            <div><b>${socialCount(postCount)}</b><small>Bài viết</small></div>
            <div><b>${socialCount(followersCount)}</b><small>Người theo dõi</small></div>
            <div><b>${socialCount(followingCount)}</b><small>Đang theo dõi</small></div>
          </section>
          <section class="vt-public-bio${bio ? '' : ' is-empty'}">${bio ? esc(bio) : 'Bạn chưa thêm phần giới thiệu.'}</section>
          <section class="vt-personal-highlights">
            <div class="vt-personal-section-head"><b>🏆 Thành tích nổi bật</b><button type="button" data-profile-history-open>Xem thêm <i>›</i></button></div>
            <div class="vt-personal-highlight-grid">
              <div><span>🏆</span><b>Pickleball</b><small>Star · DUPR ${esc(dupr)}</small></div>
              <div><span>🥇</span><b>Chăm chỉ</b><small>${history.length} trận đã chơi</small></div>
              <div><span>🌟</span><b>Thành viên</b><small>${postCount} bài viết</small></div>
            </div>
          </section>
          <section class="vt-personal-menu" aria-label="Cài đặt hồ sơ">
            <button type="button" data-profile-edit-open><span class="vt-personal-menu-icon">♙</span><span><b>Thông tin cá nhân</b><small>Ảnh đại diện, ảnh bìa và giới thiệu</small></span><i>›</i></button>
            <button type="button" data-profile-slots-open><span class="vt-personal-menu-icon">▦</span><span><b>Khung giờ chơi</b><small>${esc(slotsText)}</small></span><i>›</i></button>
            <button type="button" data-profile-history-open><span class="vt-personal-menu-icon">▤</span><span><b>Lịch sử tham gia</b><small>${history.length ? `${history.length} trận đã ghi nhận` : 'Xem các trận đã đồng bộ'}</small></span><i>›</i></button>
            <button type="button" data-profile-notifications><span class="vt-personal-menu-icon">${iconSvg('bell')}</span><span><b>Cài đặt thông báo</b><small>Thông báo hoạt động trong cộng đồng</small></span><i>›</i></button>
            <button type="button" data-profile-security><span class="vt-personal-menu-icon">♙</span><span><b>Bảo mật tài khoản</b><small>Thông tin đăng nhập và bảo vệ tài khoản</small></span><i>›</i></button>
            <button type="button" data-profile-chat><span class="vt-personal-menu-icon">ⓘ</span><span><b>Trợ giúp &amp; Hỗ trợ</b><small>Mở phòng chat Vân Trì</small></span><i>›</i></button>
          </section>
          <section class="vt-personal-security-panel" data-profile-security-panel hidden>
            <b>Bảo mật tài khoản</b>
            <p>Số điện thoại liên kết: <strong>${esc(maskedPhone)}</strong></p>
            <small>Không chia sẻ mã đăng nhập hoặc mã xác thực với người khác.</small>
          </section>
          <details class="vt-personal-editor" id="vtProfileEditPanel"><summary>Chỉnh sửa thông tin cá nhân</summary><div class="vt-profile-edit-inner"><label for="vtProfileBio">Giới thiệu về bạn</label><textarea id="vtProfileBio" maxlength="320" data-profile-bio placeholder="Chia sẻ đôi điều về bạn, phong cách chơi hoặc sở thích…">${esc(bio)}</textarea><div class="vt-profile-edit-foot"><small>Tối đa 320 ký tự</small><button type="button" data-profile-save>LƯU THAY ĐỔI</button></div></div></details>
          <details class="vt-personal-slots" id="vtProfileSlots"><summary>Khung giờ chơi đã đăng ký</summary><p>${esc(slotsText)}</p></details>
          <section class="vt-personal-history" id="vtProfileHistory"><div class="vt-personal-section-head"><b>🗓 Lịch sử tham gia</b><small>${history.length} trận</small></div>${historyMarkup}</section>
          <section class="vt-profile-posts vt-personal-posts"><div class="vt-section-heading"><h3>Bài viết cộng đồng</h3><small>${esc(postCountLabel)}</small></div>${postMarkup}</section>
          <nav class="vt-personal-bottom-nav" aria-label="Điều hướng Sảnh Trà Đá">
            <button type="button" data-profile-nav="home"><span>${iconSvg('home')}</span><small>Trang chủ</small></button>
            <button type="button" data-profile-nav="wait"><span>${iconSvg('users')}</span><small>Phòng chờ</small></button>
            <button type="button" class="is-plus" data-profile-nav="create" aria-label="Tạo mới">＋</button>
            <button type="button" data-profile-nav="game"><span>${iconSvg('gamepad')}</span><small>Trò chơi</small></button>
            <button type="button" class="is-active" data-profile-nav="me" aria-current="page"><span>${iconSvg('user')}</span><small>Cá nhân</small></button>
          </nav>
          <input type="file" accept="image/jpeg,image/png,image/webp" data-profile-avatar-file hidden><input type="file" accept="image/jpeg,image/png,image/webp" data-profile-cover-file hidden>`;
      } else {
        const app = appState() || {};
        const memberPhone = phoneDigits(member.phone || member.mobile || '');
        const player = asArray(app.players).find(p => String(p.lobbyMemberId || '') === memberId)
          || (memberPhone ? asArray(app.players).find(p => phoneDigits(p.phone) === memberPhone) : null)
          || null;
        let matchHistory = [];
        if (player?.id) {
          try {
            matchHistory = window.PeakZoneProfileDashboard?.buildMatchHistory?.(
              player.id, asArray(app.logs), asArray(app.players), 'all', asArray(player.duprHistory), player.name || name
            ) || [];
          } catch (error) { console.warn('[Vân Trì public profile] match history', error); }
          if (!matchHistory.length) {
            matchHistory = asArray(app.logs)
              .filter(log => log?.kind === 'match' && !log.undone && !log.cancelled && log.status !== 'cancelled'
                && [...asArray(log.winIds), ...asArray(log.loseIds)].some(value => String(value) === String(player.id)))
              .map(log => {
                const won = asArray(log.winIds).some(value => String(value) === String(player.id));
                const opponent = won ? asArray(log.loseNames) : asArray(log.winNames);
                return {
                  isWin:won,
                  result:won ? 'THẮNG' : 'THUA',
                  opponentNames:opponent,
                  score:log.score && Number.isFinite(Number(log.score.a)) && Number.isFinite(Number(log.score.b)) ? `${Number(log.score.a)}–${Number(log.score.b)}` : 'Chưa có tỷ số',
                  court:log.courtName || 'Sân',
                  timestamp:Number(log.ts) || Date.parse(`${log.day || ''} ${log.time || ''}`) || 0,
                  day:log.day || '', time:log.time || ''
                };
              }).sort((a,b) => b.timestamp-a.timestamp);
          }
        }
        const played = player ? (matchHistory.length || Number(player.matchesPlayed || player.matches || 0)) : null;
        const wins = player ? matchHistory.filter(item => item.isWin).length : null;
        const rawSingles = player?.duprSingles;
        const rawDoubles = player?.duprDoubles ?? player?.dupr;
        const formatRating = value => value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 2 && Number(value) <= 8 ? Number(value).toFixed(2) : '—';
        const singleRating = formatRating(rawSingles);
        const doubleRating = formatRating(rawDoubles);
        const formatCount = value => Number.isFinite(Number(value)) ? new Intl.NumberFormat('vi-VN').format(Number(value)) : '—';
        const verified = data.is_verified === true || data.verified === true || mapped.is_verified === true || mapped.verified === true || member.is_verified === true || member.verified === true;
        const usernameSource = data.username || data.handle || mapped.username || mapped.handle || member.username || member.handle || '';
        const handle = usernameSource
          ? '@' + String(usernameSource).replace(/^@+/, '')
          : '@' + String(name).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '').slice(0,24);
        const side = player?.position || player?.playPosition || player?.preferredPosition || member.position || member.playPosition || 'Chưa cập nhật';
        const court = player?.homeCourt || player?.favoriteCourt || player?.courtName || matchHistory[0]?.court || 'Chưa cập nhật';
        const activities = matchHistory.slice(0, 2).map(item => {
          const opponent = asArray(item.opponentNames).filter(Boolean).join(' - ') || 'Đối thủ';
          const dateValue = item.timestamp ? new Date(item.timestamp) : (item.day ? new Date(`${item.day} ${item.time || ''}`) : null);
          const dateText = dateValue && !Number.isNaN(dateValue.getTime())
            ? new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit'}).format(dateValue) : '';
          return `<article class="vt-public-activity-row"><span class="vt-public-activity-icon">${iconSvg('court')}</span><span class="vt-public-activity-copy"><b>${esc(opponent)}</b><small>${esc(item.mode === 'singles' ? 'Đơn' : item.mode === 'doubles' ? 'Đôi' : 'Pickleball')}${dateText ? ` · ${esc(dateText)}` : ''}</small></span><span class="vt-public-result ${item.isWin ? 'is-win' : 'is-loss'}">${item.isWin ? 'Thắng' : 'Thua'}</span><b class="vt-public-score">${esc(item.score || '—')}</b></article>`;
        }).join('') || '<div class="vt-public-empty">Chưa có hoạt động thi đấu được đồng bộ.</div>';
        const coverImage = /^https:\/\//i.test(coverUrl) ? coverUrl : '/assets/images/vantri-games-hero.webp';
        const postCountLabel = posts.length ? `${posts.length}${posts.length >= 10 ? '+' : ''} bài công khai` : 'Chưa có bài viết công khai';
        const targetProfileId = cleanId(data.id || data.profile_id || mapped.profile_id || fallback?.profile_id || (isUuid(rawId) ? rawId : ''));
        const isFollowing = data.is_following === true || mapped.is_following === true;
        const followersCount = data.followers_count ?? mapped.followers_count;
        const followingCount = data.following_count ?? mapped.following_count;
        const socialCountLabel = value => Number.isFinite(Number(value)) ? new Intl.NumberFormat('vi-VN').format(Number(value)) : '—';
        dialog.classList.add('vt-public-member-profile');
        dialog.innerHTML = `
          <header class="vt-public-profile-header">
            <button type="button" data-close aria-label="Quay lại" title="Quay lại">${iconSvg('back')}</button>
            <img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì Pickleball Club" loading="eager">
            <b>Hồ sơ thành viên</b>
          </header>
          <section class="vt-public-profile-hero">
            <button type="button" class="vt-public-cover" data-profile-cover-view data-image-src="${esc(coverUrl)}" style="background-image:linear-gradient(90deg,rgba(3,18,47,.14),rgba(3,18,47,.08)),url('${esc(coverImage)}')" aria-label="Xem ảnh bìa"></button>
            <div class="vt-public-identity">
              <button type="button" class="vt-public-avatar" data-profile-image-view data-image-src="${esc(avatarUrl)}" aria-label="Xem ảnh đại diện">${avatarMarkup}</button>
              <div class="vt-public-name-wrap">
                <h2>${esc(name)}${verified ? '<span class="vt-profile-verified" aria-label="Tài khoản đã xác minh">✓</span>' : ''}</h2>
                <small>${esc(handle)}</small>
                <span class="vt-online ${isOnline(member) ? 'is-online' : ''}"><i></i>${isOnline(member) ? 'Đang online' : 'Thành viên Vân Trì'}</span>
              </div>
            </div>
          </section>
          <section class="vt-public-stats" aria-label="Thành tích thi đấu">
            <div><span>🏆</span><b>${played === null ? '—' : formatCount(played)}</b><small>Trận đấu</small></div>
            <div><span>⭐</span><b>${wins === null ? '—' : formatCount(wins)}</b><small>Chiến thắng</small></div>
            <div><span>▥</span><b>${esc(doubleRating)}</b><small>DUPR Đôi</small></div>
          </section>
          <section class="vt-public-actions">
            <button type="button" class="vt-public-follow ${isFollowing ? 'is-following' : ''}" data-public-profile-follow="${esc(targetProfileId)}" aria-pressed="${isFollowing ? 'true' : 'false'}" ${isUuid(targetProfileId) ? '' : 'disabled'}>${isFollowing ? '✓ Đang theo dõi' : '+ Theo dõi'}</button>
            <button type="button" class="vt-public-message" data-public-profile-message>${iconSvg('message')} Nhắn tin</button>
            <button type="button" class="vt-public-invite" data-public-profile-invite>🤝 Mời giao lưu</button>
          </section>
          <div class="vt-public-social-counts"><span><b data-public-followers>${socialCountLabel(followersCount)}</b> Người theo dõi</span><span><b>${socialCountLabel(followingCount)}</b> Đang theo dõi</span></div>
          <section class="vt-public-bio${bio ? '' : ' is-empty'}">${bio ? esc(bio) : 'Thành viên chưa thêm phần giới thiệu.'}</section>
          <section class="vt-public-panel vt-public-highlights">
            <div class="vt-public-panel-head"><b>⭐ Thành tích nổi bật</b><span>${matchHistory.length ? `${matchHistory.length} trận đã ghi nhận` : 'Dữ liệu thực tế'}</span></div>
            <div class="vt-public-badges">
              <div><span>🏅</span><b>Thi đấu</b><small>${played === null ? 'Chưa có dữ liệu' : `${formatCount(played)} trận`}</small></div>
              <div><span>🏆</span><b>Chiến thắng</b><small>${wins === null ? 'Chưa có dữ liệu' : `${formatCount(wins)} trận thắng`}</small></div>
              <div><span>🌟</span><b>Thành viên</b><small>Cộng đồng Vân Trì</small></div>
            </div>
          </section>
          <section class="vt-public-panel vt-public-match-info">
            <div class="vt-public-panel-head"><b>▥ Thông tin thi đấu</b></div>
            <div class="vt-public-info-row"><span>🏃 DUPR đơn</span><b>${esc(singleRating)}</b></div>
            <div class="vt-public-info-row"><span>👥 DUPR đôi</span><b>${esc(doubleRating)}</b></div>
            <div class="vt-public-info-row"><span>♟ Vị trí chơi</span><b>${esc(side)}</b></div>
            <div class="vt-public-info-row"><span>⌂ Sân thường chơi</span><b>${esc(court)}</b></div>
          </section>
          <section class="vt-public-panel vt-public-activity">
            <div class="vt-public-panel-head"><b>▦ Hoạt động gần đây</b><span>${matchHistory.length ? `${matchHistory.length} trận` : 'Chưa có dữ liệu'}</span></div>
            ${activities}
          </section>
          <section class="vt-profile-posts vt-public-posts">
            <div class="vt-section-heading"><h3>Bài viết cộng đồng</h3><small>${esc(postCountLabel)}</small></div>
            ${postMarkup}
          </section>
          <nav class="vt-public-bottom-nav" aria-label="Điều hướng Sảnh Trà Đá">
            <button type="button" data-public-nav="home"><span>${iconSvg('home')}</span><small>Trang chủ</small></button>
            <button type="button" data-public-nav="wait"><span>${iconSvg('users')}</span><small>Phòng chờ</small></button>
            <button type="button" class="is-plus" data-public-nav="create" aria-label="Tạo mới">＋</button>
            <button type="button" data-public-nav="game"><span>${iconSvg('gamepad')}</span><small>Trò chơi</small></button>
            <button type="button" data-public-nav="me"><span>${iconSvg('user')}</span><small>Cá nhân</small></button>
          </nav>`;
      }
    };
    try {
      renderProfile(mapped);
    } catch (error) {
      // A rendering error must never strand the user in a hidden-navigation
      // state. Clean up the temporary route and leave the lounge available.
      console.error('[Vân Trì profile] render failed', error);
      dialog.remove();
      profileHost?.classList.remove('vt-profile-mode');
      document.body.classList.remove('vt-profile-open', 'vt-profile-own', 'vt-profile-public');
      return false;
    }
    dialog.addEventListener('click', async event => {
      if (event.target.closest('[data-profile-back-lounge]')) return returnToLoungeHome();
      if (event.target.closest('[data-close]')) return closeProfile();
      const profileNav = event.target.closest('[data-profile-nav]');
      if (profileNav) {
        const destination = profileNav.dataset.profileNav;
        if (destination === 'home') return returnToLoungeHome();
        if (destination === 'wait') {
          closeProfile();
          if ($('pzl')) { $('pzl').hidden = false; $('pzl').removeAttribute('aria-hidden'); $('pzl').style.removeProperty('display'); }
          document.body.classList.remove('vt-chat-screen-active');
          view = 'wait'; lastMarkup = '';
          $('pzlTab-list')?.click(); render();
          return;
        }
        if (destination === 'create') {
          closeProfile();
          window.PZOpenCommunity?.();
          window.setTimeout(() => document.querySelector('#pzCommunityRoot [data-pzc-nav="compose"]')?.click(), 300);
          return;
        }
        if (destination === 'game') {
          closeProfile();
          window.PZOpenGamesHub?.();
          return;
        }
        if (destination === 'me') { dialog.scrollTo({ top:0, behavior:'smooth' }); return; }
      }
      if (event.target.closest('[data-profile-security]')) {
        const panel = dialog.querySelector('[data-profile-security-panel]');
        if (panel) { panel.hidden = !panel.hidden; if (!panel.hidden) panel.scrollIntoView({ behavior:'smooth', block:'nearest' }); }
        return;
      }
      const publicFollow = event.target.closest('[data-public-profile-follow]');
      if (publicFollow && !own) {
        const targetId = String(publicFollow.dataset.publicProfileFollow || '');
        if (!isUuid(targetId) || typeof window.PZCommunityToggleFollow !== 'function') {
          if (typeof toast === 'function') toast('Chưa kết nối được chức năng theo dõi. Hãy cập nhật SQL82 và Edge Function pz-community.', 'error');
          return;
        }
        if (publicFollow.disabled) return;
        publicFollow.disabled = true;
        const oldLabel = publicFollow.textContent;
        publicFollow.textContent = 'ĐANG CẬP NHẬT…';
        try {
          const result = await window.PZCommunityToggleFollow(targetId);
          const active = result.is_following === true;
          publicFollow.classList.toggle('is-following', active);
          publicFollow.setAttribute('aria-pressed', active ? 'true' : 'false');
          publicFollow.textContent = active ? '✓ Đang theo dõi' : '+ Theo dõi';
          const count = dialog.querySelector('[data-public-followers]');
          if (count) count.textContent = new Intl.NumberFormat('vi-VN').format(Number(result.followers_count || 0));
          Object.assign(mapped, { is_following:active, followers_count:Number(result.followers_count || 0), following_count:Number(result.following_count || 0), profile_id:targetId });
          if (typeof toast === 'function') toast(active ? `Bạn đang theo dõi ${name}.` : `Đã bỏ theo dõi ${name}.`, 'success');
        } catch (error) {
          publicFollow.textContent = oldLabel;
          if (typeof toast === 'function') toast(error?.message || 'Không cập nhật được theo dõi.', 'error');
        } finally { publicFollow.disabled = false; }
        return;
      }
      const publicMessage = event.target.closest('[data-public-profile-message], [data-msg]');
      if (publicMessage && !own) {
        closeProfile();
        try {
          const opened = await window.PZOpenPrivateChat?.(memberId);
          if (!opened && typeof toast === 'function') toast('Không mở được cuộc trò chuyện. Hãy kiểm tra bạn còn ở Sảnh Trà Đá không.', 'error');
        } catch (error) { if (typeof toast === 'function') toast(error?.message || 'Không mở được tin nhắn riêng.', 'error'); }
        return;
      }
      const publicInvite = event.target.closest('[data-public-profile-invite]');
      if (publicInvite && !own) {
        closeProfile();
        try {
          const invitation = `Chào ${name}, mình muốn mời bạn giao lưu một trận Pickleball tại Vân Trì. Bạn có muốn chơi cùng không?`;
          const sent = await window.PZOpenPrivateChat?.(memberId, invitation);
          if (!sent && typeof toast === 'function') toast('Chưa gửi được lời mời. Hãy kiểm tra kết nối Sảnh Trà Đá.', 'error');
          else if (typeof toast === 'function') toast(`Đã gửi lời mời giao lưu cho ${name}.`, 'success');
        } catch (error) { if (typeof toast === 'function') toast(error?.message || 'Không gửi được lời mời giao lưu.', 'error'); }
        return;
      }
      const publicNav = event.target.closest('[data-public-nav]');
      if (publicNav && !own) {
        const destination = publicNav.dataset.publicNav;
        if (destination === 'home') return returnToLoungeHome();
        if (destination === 'wait') {
          closeProfile();
          if ($('pzl')) { $('pzl').hidden = false; $('pzl').removeAttribute('aria-hidden'); $('pzl').style.removeProperty('display'); }
          document.body.classList.remove('vt-chat-screen-active');
          view = 'wait'; lastMarkup = '';
          $('pzlTab-list')?.click(); render();
          return;
        }
        if (destination === 'create') {
          closeProfile(); window.PZOpenCommunity?.();
          window.setTimeout(() => document.querySelector('#pzCommunityRoot [data-pzc-nav="compose"]')?.click(), 300);
          return;
        }
        if (destination === 'game') { closeProfile(); window.PZOpenGamesHub?.(); return; }
        if (destination === 'me') { closeProfile(); openMyProfile(); return; }
      }
      if (event.target.closest('[data-profile-settings]') || event.target.closest('[data-profile-notifications]')) return openNotifications();
      if (event.target.closest('[data-profile-edit-open]')) {
        const panel = dialog.querySelector('#vtProfileEditPanel');
        if (panel) { panel.open = true; panel.scrollIntoView({ behavior:'smooth', block:'center' }); }
        return;
      }
      if (event.target.closest('[data-profile-slots-open]')) {
        const panel = dialog.querySelector('#vtProfileSlots');
        if (panel) { panel.open = true; panel.scrollIntoView({ behavior:'smooth', block:'center' }); }
        return;
      }
      if (event.target.closest('[data-profile-history-open]')) { dialog.querySelector('#vtProfileHistory')?.scrollIntoView({ behavior:'smooth', block:'start' }); return; }
      if (event.target.closest('[data-profile-chat]')) {
        closeProfile();
        if ($('pzl')) $('pzl').hidden = false;
        $('pzlTab-chat')?.click();
        return;
      }
      if (event.target.closest('[data-profile-avatar]')) { dialog.querySelector('[data-profile-avatar-file]')?.click(); return; }
      if (event.target.closest('[data-profile-cover]')) { dialog.querySelector('[data-profile-cover-file]')?.click(); return; }
      const imageView = event.target.closest('[data-profile-image-view], [data-profile-cover-view]');
      if (imageView) {
        const imageUrl = imageView.dataset.imageSrc || imageView.querySelector('img')?.currentSrc || '';
        if (imageUrl) showProfileImageViewer(imageUrl, imageView.hasAttribute('data-profile-cover-view') ? 'Ảnh bìa' : 'Ảnh đại diện');
        return;
      }
      if (event.target.closest('[data-profile-save]')) {
        const button = event.target.closest('[data-profile-save]');
        const bioInput = dialog.querySelector('[data-profile-bio]');
        if (!own || !bioInput || button.disabled) return;
        button.disabled = true; button.textContent = 'ĐANG LƯU…';
        try {
          const bioValue = String(bioInput.value || '').trim().slice(0,320);
          const updated = await window.PZCommunityUpdateCurrentProfile?.({ bio:bioValue });
          if (!updated || typeof updated.bio !== 'string') throw new Error('Máy chủ chưa xác nhận đã lưu tiểu sử. Hãy kiểm tra Edge Function pz-community và migration SQL75.');
          Object.assign(mapped, { bio:updated.bio, avatar_url:updated.avatar_url ?? mapped.avatar_url ?? '', cover_url:updated.cover_url ?? mapped.cover_url ?? '', display_name:updated.display_name || mapped.display_name, profile_id:updated.id || profileId });
          renderProfile({ profile:updated, items:loadedProfileItems });
          if (typeof toast === 'function') toast('Đã lưu phần giới thiệu.', 'success'); else alert('Đã lưu phần giới thiệu.');
        } catch (error) { if (typeof toast === 'function') toast(error?.message || 'Chưa lưu được hồ sơ.', 'error'); else alert(error?.message || 'Chưa lưu được hồ sơ.'); button.disabled = false; button.textContent = 'LƯU THAY ĐỔI'; }
        return;
      }
      const person = event.target.closest('[data-user]');
      if (person && String(person.dataset.user) !== memberId) openProfile(person.dataset.user);
    });
    dialog.addEventListener('change', async event => {
      const input = event.target;
      const file = input.files?.[0];
      if (!file || !own || !['image/jpeg','image/png','image/webp'].includes(file.type)) { if (file) toast('Chọn ảnh JPG, PNG hoặc WebP.', 'error'); if (input.type === 'file') input.value=''; return; }
      if (file.size > 8 * 1024 * 1024) { toast('Ảnh hồ sơ tối đa 8 MB.', 'error'); input.value=''; return; }
      input.disabled = true;
      try {
        const field = input.matches('[data-profile-cover-file]') ? 'cover_path' : 'avatar_path';
        const kind = field === 'cover_path' ? 'cover' : 'avatar';
        const croppedFile = await cropProfileImage(file, kind);
        if (!croppedFile) return;
        const upload = await window.PZCommunityUploadProfileAsset?.(croppedFile, field === 'cover_path' ? 'covers' : 'avatars');
        if (!upload?.path) throw new Error('Storage chưa trả đường dẫn ảnh.');
        const updated = await window.PZCommunityUpdateCurrentProfile?.({
          [field]:upload.path,
          profile_asset_kind:kind,
          profile_asset_mime:croppedFile.type
        });
        if (!updated) throw new Error('API cập nhật hồ sơ chưa sẵn sàng.');
        Object.assign(mapped, { bio:updated.bio ?? '', avatar_url:updated.avatar_url ?? mapped.avatar_url ?? '', cover_url:updated.cover_url ?? mapped.cover_url ?? '', display_name:updated.display_name || mapped.display_name, profile_id:updated.id || profileId });
        if (updated.profile_post_created && updated.profile_post) loadedProfileItems = [updated.profile_post, ...loadedProfileItems].slice(0,10);
        renderProfile({ profile:updated, items:loadedProfileItems });
        const label = field === 'cover_path' ? 'ảnh bìa' : 'ảnh đại diện';
        if (updated.profile_post_created) toast(`Đã cập nhật ${label} và đăng bài lên Cộng đồng.`, 'success');
        else if (updated.profile_post_error) toast(`Đã đổi ${label}, nhưng chưa tạo được bài đăng: ${updated.profile_post_error}`, 'error');
        else toast(`Đã cập nhật ${label}.`, 'success');
      } catch (error) { toast(error?.message || 'Chưa cập nhật được ảnh hồ sơ.', 'error'); }
      finally { input.disabled = false; input.value=''; }
    });
    $('pzl')?.append(dialog);
    dialog.querySelector('[data-close]')?.focus();
    if (profileId && typeof window.PZCommunityFetchProfileById === 'function') {
      window.PZCommunityFetchProfileById(profileId).then(data => {
        if (dialog.isConnected) { renderProfile(data); const live = communityProfile(memberId); if (live) Object.assign(live, { profile_id:profileId, display_name:data.profile?.display_name, bio:data.profile?.bio, avatar_url:data.profile?.avatar_url, cover_url:data.profile?.cover_url }); }
      }).catch(error => console.warn('[Vân Trì profile]', error));
    } else if (isUuid(memberId) && typeof window.PZCommunityFetchProfileByMemberId === 'function') {
      window.PZCommunityFetchProfileByMemberId(memberId).then(data => {
        if (!dialog.isConnected || !data.profile) return;
        const live = communityProfile(memberId) || {};
        Object.assign(live, { profile_id:data.profile.id, display_name:data.profile.display_name, bio:data.profile.bio, avatar_url:data.profile.avatar_url, cover_url:data.profile.cover_url });
        renderProfile(data);
      }).catch(error => console.warn('[Vân Trì member profile]', error));
    }
    return true;
  }
  function closeProfile() {
    $('vtProfile')?.remove();
    $('pzl')?.classList.remove('vt-profile-mode');
    document.body.classList.remove('vt-profile-open', 'vt-profile-own', 'vt-profile-public');
    const main = document.querySelector('#pzl main');
    if (main) main.scrollTop = profileReturnScroll;
  }
  function returnToLoungeHome() {
    closeProfile();
    if ($('pzl')) {
      $('pzl').hidden = false;
      $('pzl').removeAttribute('aria-hidden');
      $('pzl').classList.remove('pzl-game-page-focus', 'pzl-private-game-focus', 'pzl-board-home-focus');
    }
    document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open', 'vt-chat-screen-active');
    view = 'home';
    lastMarkup = '';
    $('pzlTab-list')?.click();
    render();
    window.requestAnimationFrame?.(() => {
      const main = document.querySelector('#pzl main');
      if (main) main.scrollTop = 0;
    });
  }
  function returnToMainInterface() {
    // This action always leaves the Vân Trì lounge/chat shell and returns to
    // PeakZone's actual main application. It must never route back to the
    // lounge list (#pzlTab-list) because the user explicitly chose Trang chủ.
    closeProfile();
    leavePeakZoneMainHome();
    document.body.classList.remove(
      'pz-board-ui', 'pz-games-overlay-open', 'vt-chat-screen-active',
      'vt-profile-open', 'vt-profile-own'
    );

    const shell = $('pzl');
    if (shell) {
      shell.classList.remove(
        'pzl-board-home-focus', 'pzl-game-page-focus', 'pzl-private-game-focus',
        'pzl-chat-floating-shell', 'pzl-chat-floating-list', 'chat-mobile-mode',
        'pzl-call-mode', 'pzl-direct-call-mode'
      );
      shell.hidden = true;
      shell.setAttribute('aria-hidden', 'true');
    }

    // Re-open the real PeakZone application instead of only scrolling the
    // background page. #tab-rooms is the main home container for guest users;
    // its guest tabs contain Trực tiếp, Đăng ký and Giải đấu.
    const mainApp = $('mainApp');
    if (mainApp) {
      mainApp.hidden = false;
      mainApp.removeAttribute('aria-hidden');
      mainApp.style.removeProperty('display');
      mainApp.classList.remove('hidden');
    }
    $('loginGate')?.classList.add('hidden');

    const isGuestMain = document.body.classList.contains('pz-guest-mode')
      || window.session?.role === 'guest'
      || !!$('guestHomeCard');
    const targetTab = isGuestMain ? 'rooms' : 'dashboard';
    let switched = false;
    try {
      if (typeof window.PZSwitchMainTab === 'function') switched = window.PZSwitchMainTab(targetTab) === true;
    } catch (error) { console.warn('[PeakZone main navigation] switch tab failed', error); }
    if (!switched) {
      // Use the real main-app navigation button when the bridge is not present;
      // its existing inline handler calls switchTab() and re-renders the page.
      const mainNavButton = $(isGuestMain ? 'nav-rooms' : 'nav-dashboard');
      if (mainNavButton) {
        try { mainNavButton.click(); switched = true; } catch (error) { console.warn('[PeakZone main navigation] nav click failed', error); }
      }
    }
    // A final visibility guard covers older builds without the bridge.
    if (!switched) {
      $('tab-rooms')?.classList.toggle('hidden', !isGuestMain);
      $('tab-dashboard')?.classList.toggle('hidden', isGuestMain);
    }

    // Wait for renderGuestHomeCard / guest tabs to finish, then explicitly
    // select the main-page "Trực tiếp" tab and its bottom-nav item.
    const finishMainNavigation = () => {
      if (mainApp) mainApp.classList.remove('hidden');
      if (isGuestMain) {
        activatePeakZoneMainHome();
      } else {
        leavePeakZoneMainHome();
        window.scrollTo?.({ top: 0, behavior: 'auto' });
      }
    };
    if (typeof window.requestAnimationFrame === 'function') window.requestAnimationFrame(finishMainNavigation);
    else window.setTimeout(finishMainNavigation, 0);
  }
  // Explicit navigation target: the actual PeakZone main application, not
  // the Sảnh Trà Đá list or the Phòng Chat shell.
  window.PZReturnToMainInterface = returnToMainInterface;

  function openConversation(id) {
    $('pzlTab-chat')?.click();
    const tryOpen = () => {
      const item = [...document.querySelectorAll('#pzl [data-chat-peer]')].find(button => String(button.dataset.chatPeer) === String(id));
      if (item) item.click();
    };
    setTimeout(tryOpen, 220);
    setTimeout(tryOpen, 700);
  }
  window.VTProfile = openProfile;
  window.VTCloseMyProfile = closeProfile;
  function openMyProfile() {
    const session = window.session || {};
    let me = getMe();
    const phone = phoneDigits(session.phone);

    if (!me?.id && phone) {
      const match = getMembers().find(person => phoneDigits(person?.phone) === phone && person?.id);
      if (match) me = match;
    }

    // Open the profile immediately. Do not await PZLobbyOpen(): on slow or
    // interrupted connections that promise can remain pending, leaving the
    // user with a vanished navigation dock and no visible profile screen.
    const displayName = String(session.name || session.displayName || me?.name || me?.display_name || 'Khách').trim() || 'Khách';
    const profileMember = me?.id ? me : {
      id: `self-${phone || 'guest'}`,
      name: displayName,
      display_name: displayName,
      phone: String(session.phone || ''),
      avatar_url: String(session.avatar_url || '')
    };

    const profileHost = $('pzl');
    if (!profileHost) {
      if (typeof window.toast === 'function') window.toast('Chưa tải được khung Sảnh Trà Đá. Vui lòng mở lại sảnh rồi thử Hồ sơ cá nhân.', 'info');
      return false;
    }
    profileHost.hidden = false;
    profileHost.removeAttribute('aria-hidden');
    profileHost.style.removeProperty('display');
    // Profile mode has its own full-screen layout. Do not force the chat
    // mobile layout here: on tablet/desktop that layout leaves the game pane
    // beside the chat pane and can make the profile appear to be missing.
    profileHost.classList.remove('chat-mobile-mode', 'pzl-chat-floating-shell', 'pzl-chat-floating-list');
    profileHost.classList.add('vt-profile-mode');
    document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open', 'vt-chat-screen-active');

    if (me?.id) window.__vtMe = me;
    let opened = false;
    try {
      opened = openProfile(profileMember.id, profileMember, true);
    } catch (error) {
      console.error('[Vân Trì profile] open failed', error);
      $('vtProfile')?.remove();
      profileHost.classList.remove('vt-profile-mode');
      document.body.classList.remove('vt-profile-open', 'vt-profile-own', 'vt-profile-public');
      if (typeof window.toast === 'function') window.toast('Hồ sơ chưa mở được. Thanh điều hướng đã được khôi phục.', 'error');
      return false;
    }
    if (!opened) {
      // Last-resort visual recovery: preserve the current dock and report the
      // actual error rather than hiding navigation without changing screens.
      document.body.classList.remove('vt-profile-open', 'vt-profile-own', 'vt-profile-public');
      if (typeof window.toast === 'function') window.toast('Chưa mở được hồ sơ cá nhân. Thanh điều hướng vẫn được giữ nguyên.', 'error');
      return false;
    }

    // Restore the live lobby identity in the background. When it becomes
    // available, replace the temporary session-backed shell with real member
    // data without blocking the first paint or the bottom navigation.
    if (!me?.id && session.role === 'guest' && typeof window.PZLobbyOpen === 'function') {
      Promise.resolve().then(() => window.PZLobbyOpen()).then(() => {
        const live = window.PZGetCurrentLobbyMember?.() || getMe();
        if (!live?.id) return;
        window.__vtMe = live;
        const currentProfile = $('vtProfile');
        if (currentProfile?.isConnected && document.body.classList.contains('vt-profile-open')) {
          openProfile(live.id, live, true);
        }
      }).catch(error => console.warn('[Vân Trì profile] background member restore', error));
    }
    return true;
  }
  window.VTOpenMyProfile = openMyProfile;

  // Capture these high-level destinations before legacy lounge listeners can
  // route them back to the Sảnh list or an unrelated guest statistics section.
  if (!window.__PZ_MAIN_HOME_PROFILE_CAPTURE_BOUND__) {
    window.__PZ_MAIN_HOME_PROFILE_CAPTURE_BOUND__ = true;
    document.addEventListener('click', event => {
      const target = event.target?.closest?.('[data-vt-chat-nav="home"], [data-home-main], #pzHomeBottomNav [data-home-tab="home"]');
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      returnToMainInterface();
    }, true);
    document.addEventListener('click', event => {
      const target = event.target?.closest?.('[data-vt-chat-nav="profile"], #pzHomeBottomNav [data-home-tab="me"], [data-home-profile]');
      if (!target) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      Promise.resolve().then(() => openMyProfile()).catch(error => {
        console.error('[Vân Trì profile navigation]', error);
        $('vtProfile')?.remove();
        $('pzl')?.classList.remove('vt-profile-mode');
        document.body.classList.remove('vt-profile-open', 'vt-profile-own', 'vt-profile-public');
      });
    }, true);
  }
  window.VTCommunityProfile = (person) => {
    if (!person) return;
    const found = getMembers().find(p => String(communityProfile(p.id)?.profile_id || '') === String(person.id || ''));
    const memberId = found?.id || person.member_id || person.id;
    openProfile(memberId, found || { id:memberId, profile_id:person.id, name:person.display_name || person.name, avatar_url:person.avatar_url });
  };

  function notificationTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return new Intl.DateTimeFormat('vi-VN',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'}).format(date);
  }
  function updateNotificationBadge() {
    const bell = document.querySelector('#vtHome [data-vt="bell"]');
    if (!bell) return;
    bell.innerHTML = `${iconSvg('bell')} ${notificationUnreadCount ? `<span class="vt-notif-badge">${notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}</span>` : ''}`;
    bell.setAttribute('aria-label', notificationUnreadCount ? `${notificationUnreadCount} thông báo chưa đọc` : 'Thông báo');
  }
  async function refreshNotificationCount(force = false) {
    const openDialog = document.getElementById('vtNotificationsScreen');
    const dialogIsOpen = !!openDialog?.classList.contains('vt-notifications-screen');
    const refreshEvery = dialogIsOpen ? 25000 : 60000;
    if (notificationFetchBusy || (!force && Date.now() - notificationLastFetchAt < refreshEvery)) return;
    if (!getMe()) return;
    notificationFetchBusy = true;
    try {
      const result = await window.PZCommunityListNotifications?.(1);
      if (result) {
        notificationUnreadCount = Number(result.unread_count || 0);
        notificationLastFetchAt = Date.now();
        updateNotificationBadge();
        // Keep an open notification centre fresh without a realtime policy that
        // would expose recipient-only notification rows to anon clients.
        if (dialogIsOpen && openDialog.isConnected) await loadNotificationRows(openDialog);
      }
    } catch (error) { console.warn('[Vân Trì notifications]', error); }
    finally { notificationFetchBusy = false; }
  }
  function closeNotifications() {
    const dialog = $('vtNotificationsScreen');
    if (!dialog?.classList.contains('vt-notifications-screen')) return false;
    dialog.remove();
    document.body.classList.remove('vt-notifications-open');
    view = notificationReturnView || view;
    lastMarkup = '';
    render();
    syncBottomNav();
    return true;
  }
  async function syncNotificationPushAction(dialog) {
    const button = dialog?.querySelector('[data-notif-push]');
    if (!button) return;
    let enabled = false;
    try { enabled = !!(await window.pzIsPushEnabled?.('guest')); } catch (_) {}
    if (!dialog.isConnected) return;
    button.hidden = enabled;
    button.setAttribute('aria-hidden', enabled ? 'true' : 'false');
    const toolbar = button.closest('.vt-notif-toolbar');
    if (toolbar) toolbar.classList.toggle('is-push-enabled', enabled);
  }
  async function openNotifications() {
    notificationReturnView = view;
    $('vtNotificationsScreen')?.remove();
    $('vtProfile')?.remove();
    $('pzl')?.classList.remove('vt-profile-mode', 'vt-notifications-mode');
    document.body.classList.remove('vt-profile-open', 'vt-profile-own', 'vt-profile-public');
    const host = document.body;
    if (!host) { if (typeof toast === 'function') toast('Chưa mở được khu vực thông báo. Hãy tải lại trang.', 'error'); return false; }
    document.body.classList.add('vt-notifications-open');
    const dialog = document.createElement('section');
    dialog.id = 'vtNotificationsScreen'; dialog.className = 'vt-notifications-screen';
    dialog.setAttribute('role','dialog'); dialog.setAttribute('aria-modal','true');
    dialog.setAttribute('aria-label', 'Thông báo Vân Trì');
    dialog.innerHTML = `<header class="vt-profile-top"><button type="button" data-close aria-label="Quay lại">‹</button><b>THÔNG BÁO</b><button type="button" data-notif-all class="vt-notif-mark-all">Đọc tất cả</button></header><div class="vt-notif-toolbar"><span>Hoạt động trong cộng đồng Vân Trì</span><button type="button" data-notif-push>${iconSvg('bell')}<span>Bật thông báo đẩy</span></button></div><div class="vt-notif-list"><div class="vt-empty"><b>Đang tải thông báo…</b></div></div>`;
    dialog.addEventListener('click', async event => {
      if (event.target.closest('[data-close]')) return closeNotifications();
      if (event.target.closest('[data-notif-push]')) {
        try { await window.pzEnablePush?.(); await syncNotificationPushAction(dialog); }
        catch (error) { toast(error?.message || 'Chưa bật được thông báo đẩy.', 'error'); }
        return;
      }
      if (event.target.closest('[data-notif-all]')) {
        const button = event.target.closest('[data-notif-all]'); button.disabled = true;
        try { const result = await window.PZCommunityMarkNotificationRead?.('', true); notificationUnreadCount = Number(result?.unread_count || 0); await loadNotificationRows(dialog); updateNotificationBadge(); }
        catch (error) { toast(error?.message || 'Chưa cập nhật được thông báo.', 'error'); }
        finally { button.disabled = false; }
        return;
      }
      const row = event.target.closest('[data-notif-id]');
      if (row) {
        const id = row.dataset.notifId;
        try { const result = await window.PZCommunityMarkNotificationRead?.(id, false); notificationUnreadCount = Number(result?.unread_count || 0); row.classList.remove('unread'); updateNotificationBadge(); }
        catch (error) { toast(error?.message || 'Chưa đánh dấu đã đọc.', 'error'); }
        if (row.dataset.postId) { closeNotifications(); window.PZOpenCommunity?.(); }
      }
    });
    host.append(dialog);
    dialog.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); closeNotifications(); } });
    dialog.scrollTop = 0;
    dialog.querySelector('[data-close]')?.focus({ preventScroll:true });
    await loadNotificationRows(dialog);
    await syncNotificationPushAction(dialog);
    dialog.scrollTop = 0;
    return true;
  }
  async function loadNotificationRows(dialog) {
    const list = dialog.querySelector('.vt-notif-list');
    if (!list) return;
    list.innerHTML = '<div class="vt-empty"><b>Đang tải thông báo…</b></div>';
    try {
      const result = await window.PZCommunityListNotifications?.(40);
      if (!result) throw new Error('API thông báo chưa được tải.');
      notificationUnreadCount = Number(result.unread_count || 0); notificationLastFetchAt = Date.now(); updateNotificationBadge();
      const rows = asArray(result.items);
      list.innerHTML = rows.length ? rows.map(item => {
        const actor = item.actor || {}; const name = actor.display_name || 'Thành viên';
        const face = actor.avatar_url ? `<img src="${esc(actor.avatar_url)}" alt="" loading="lazy">` : `<span>${esc(initials(name))}</span>`;
        return `<button type="button" class="vt-notif-row ${item.read_at ? '' : 'unread'}" data-notif-id="${esc(item.id)}" data-post-id="${esc(item.post_id || '')}"><span class="vt-notif-avatar">${face}</span><span class="vt-notif-copy"><b>${esc(name)}</b><span>${esc(item.message || 'Có hoạt động mới trong cộng đồng.')}</span><small>${esc(notificationTime(item.created_at))}</small></span><i></i></button>`;
      }).join('') : '<div class="vt-empty"><span>♧</span><b>Chưa có thông báo</b><small>Khi có người bình luận hoặc tương tác với bài viết của bạn, thông báo sẽ xuất hiện ở đây.</small></div>';
    } catch (error) {
      list.innerHTML = `<div class="vt-empty"><b>Chưa tải được thông báo</b><small>${esc(error?.message || 'Kiểm tra migration 75 và Edge Function pz-community.')}</small></div>`;
    }
  }

  function actionMarkup(extraClass = '', statusOverride = null) {
    const status = statusOverride || actionState();
    const icon = status.blocked ? 'ticket' : status.icon;
    return `<div class="vt-action-dock ${extraClass}"><button type="button" class="vt-main-action ${status.ready ? 'is-paused' : ''} ${status.blocked ? 'is-locked' : ''}" data-vt-action ${status.disabled ? 'disabled' : ''} aria-busy="${actionBusy ? 'true' : 'false'}">${actionBusy ? '<span class="vt-spinner"></span>' : iconSvg(icon)}<span>${actionBusy ? 'ĐANG XỬ LÝ…' : esc(status.label)}</span></button></div>`;
  }

  function renderMembersSearch() {
    const members = getMembers();
    $('vtProfile')?.remove();
    const dialog = document.createElement('section');
    dialog.id = 'vtProfile'; dialog.className = 'vt-members-screen';
    dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = `<header class="vt-profile-top"><button type="button" data-close>‹</button><b>THÀNH VIÊN VÂN TRÌ</b><span></span></header>
      <div class="vt-members-intro"><h2>Khám phá thành viên</h2><p>Tìm kiếm trong danh sách thành viên của phòng hiện tại.</p></div>
      <label class="vt-search-box"><span>⌕</span><input type="search" placeholder="Tìm theo tên thành viên…" aria-label="Tìm thành viên"></label>
      <div class="vt-filter-row"><button type="button" class="active" data-filter="all">Tất cả</button><button type="button" data-filter="online">Đang online</button><button type="button" data-filter="time">Có khung giờ</button></div>
      <div class="vt-member-results">${members.map(p => memberRow(p)).join('') || '<div class="vt-empty"><b>Chưa có dữ liệu thành viên</b><small>Danh sách sẽ hiện khi sảnh đồng bộ thành công.</small></div>'}</div>
      <div class="vt-community-search-results"></div>`;
    let filter = 'all';
    const apply = () => {
      const q = dialog.querySelector('input').value.trim().toLocaleLowerCase('vi');
      dialog.querySelectorAll('[data-member-row]').forEach(row => {
        const okName = row.dataset.search.includes(q);
        const okFilter = filter === 'all' || (filter === 'online' ? row.dataset.online === '1' : row.dataset.slots === '1');
        row.hidden = !(okName && okFilter);
      });
      const posts = dialog.querySelector('.vt-community-search-results');
      if (posts) posts.innerHTML = q ? (window.PZCommunitySearch?.(q) || '') : '';
    };
    dialog.addEventListener('input', apply);
    dialog.addEventListener('click', event => {
      if (event.target.closest('[data-close]')) return closeProfile();
      const tab = event.target.closest('[data-filter]');
      if (tab) {
        filter = tab.dataset.filter;
        dialog.querySelectorAll('[data-filter]').forEach(button => button.classList.toggle('active', button === tab));
        apply(); return;
      }
      const person = event.target.closest('[data-user]');
      if (person) openProfile(person.dataset.user);
    });
    $('pzl')?.append(dialog);
    dialog.querySelector('input')?.focus();
  }
  const memberRow = p => {
    const name = getName(p);
    const slots = asArray(p.time_slots || p.timeSlots);
    const online = isOnline(p);
    return `<button type="button" class="vt-member-row" data-user="${esc(p.id)}" data-member-row data-search="${esc(name.toLocaleLowerCase('vi'))}" data-online="${online ? '1' : '0'}" data-slots="${slots.length ? '1' : '0'}">
      ${avatarStatic(p)}<span><b>${esc(name)}</b><small>${esc(slots.join(' · ') || (online ? 'Đang hoạt động' : 'Thành viên phòng'))}</small></span><i class="vt-online-dot ${online ? 'on' : ''}"></i><span class="vt-row-chevron">›</span></button>`;
  };

  const parseLiveTimestamp = value => {
    const numeric = Number(value);
    if (Number.isFinite(numeric) && numeric > 0) return numeric < 1e12 ? numeric * 1000 : numeric;
    const parsed = Date.parse(value || '');
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  const ownLobbyRow = () => {
    const me = getMe();
    if (!me?.id) return null;
    const rows = getMembers();
    return rows.find(person => String(person?.id || '') === String(me.id))
      || rows.find(person => phoneDigits(person?.phone) && phoneDigits(person.phone) === phoneDigits(me.phone))
      || null;
  };
  const meQueueStatusFallback = () => String(getMe()?.queueStatus || '').toLowerCase();
  const isOwnQueueInMatch = () => {
    const row = ownLobbyRow();
    const status = String(row?.queue_status || row?.queueStatus || meQueueStatusFallback() || '').toLowerCase();
    return status === 'in_match';
  };
  const currentQueueStart = () => {
    const me = getMe();
    if (!me?.id || isOwnQueueInMatch() || !actionState().ready) return 0;
    // Use the authoritative queue_started_at returned by pz_lobby_list.
    // Never substitute last-match time or ticket billing time: those values
    // are not the start of the current waiting turn.
    return parseLiveTimestamp(ownLobbyRow()?.queue_started_at);
  };
  const queueClockMarkup = () => {
    const start = currentQueueStart();
    return start ? `<span data-since="${start}">00:00:00</span>` : (actionState().ready ? 'Đang chờ' : 'Chưa bắt đầu');
  };
  const waitingAvatarMarkup = (list, limit = 4) => {
    const shown = list.slice(0, limit).map(p => avatar(p)).join('');
    const more = list.length > limit ? `<span class="vt-avatar-more">+${list.length - limit}</span>` : '';
    return shown + more;
  };

  function homeMarkup() {
    const me = getMe();
    const members = getMembers();
    const waiting = waitingPlayers();
    const matches = roomMatches();
    const courts = roomCourts();
    const ownMatch = findMyActiveMatch(matches, appState(), safeRoom(), me);
    const mePhone = phoneDigits(me?.phone);
    const ownQueueRow = members.find(person => String(person?.id || '') === String(me?.id || ''))
      || (mePhone ? members.find(person => phoneDigits(person?.phone) === mePhone) : null);
    const ownQueueStatus = String(ownQueueRow?.queue_status || me?.queueStatus || '').toLowerCase();
    const isOwnMatch = !!ownMatch || ownQueueStatus === 'in_match';
    const online = members.filter(isOnline);
    const owner = me?.isOwnerLounge === true;
    const checkin = $('pzlCheckinState')?.textContent || 'Đang đồng bộ điểm danh';
    const slots = $('pzlCheckinSlots')?.textContent || 'Chưa có thông tin khung giờ';
    const checkinButton = $('pzlCheckinEdit');
    const checkinLocked = !checkinButton || checkinButton.disabled || checkinButton.hidden;
    const courtNames = courts.length ? courts : [...new Set(matches.map(match => match.courtName).filter(Boolean))];
    const liveCount = matches.length;
    const queueStatus = actionState();
    const waitingStarted = isOwnMatch ? 0 : currentQueueStart();
    const checkinLabel = checkinLocked ? 'ĐIỂM DANH TẠM KHÓA' : (String(checkin).includes('ĐÃ ĐIỂM DANH') ? (String(slots).includes('Khung giờ đã chọn') ? 'SỬA KHUNG GIỜ' : 'CHỌN KHUNG GIỜ') : 'ĐIỂM DANH HÔM NAY');
    const homeActionStatus = isOwnMatch ? { ...queueStatus, ready:false, disabled:true, label:'ĐANG THI ĐẤU', icon:'ball' } : queueStatus;
    const queueTitle = isOwnMatch ? 'Đang thi đấu' : 'Đang chờ ghép trận';
    const queueSubtitle = isOwnMatch ? `Bạn đang thi đấu${ownMatch?.courtName ? ' tại ' + ownMatch.courtName : ''}.` : (queueStatus.ready ? 'Bạn đang trong danh sách chờ ghép trận…' : 'Chủ động bắt đầu xé vé khi sẵn sàng.');
    const queuePeople = waiting.length
      ? `<div class="vt-queue-avatars">${waitingAvatarMarkup(waiting, 4)}</div><b class="vt-queue-count-text">${waiting.length} người đang chờ</b>`
      : `<div class="vt-queue-empty">Chưa có thành viên trong hàng chờ.</div>`;
    return `
      <header class="vt-topbar">
        <div class="vt-brand vt-brand-main" aria-label="Vân Trì Pickleball Club">
          <img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì Pickleball Club" width="64" height="64">
        </div>
        <div class="vt-top-title"><b>Sảnh Trà Đá</b><small>Cùng chơi · Cùng vui · Cùng phát triển</small></div>
        <div class="vt-top-actions">
          <button type="button" data-vt="main-interface" aria-label="Về giao diện trang chủ chính" title="Trang chủ chính · Trực tiếp, Đăng ký, Giải đấu">${iconSvg('home')}</button>
          <button type="button" data-vt="bell" aria-label="Thông báo" title="Thông báo">${iconSvg('bell')}</button>
          ${avatar(me || {}, 'vt-header-avatar')}
        </div>
      </header>
      <div class="vt-home-content">
        <section class="vt-checkin-banner" aria-label="Điểm danh xé vé">
          <div class="vt-checkin-symbol">${iconSvg('ticket')}</div>
          <div class="vt-checkin-copy"><b>ĐIỂM DANH XÉ VÉ</b><span>${esc(checkin)}</span><small>${esc(slots)}</small></div>
          <button type="button" data-vt="pzlCheckinEdit" ${checkinLocked ? 'disabled' : ''}>${checkinLabel}</button>
        </section>
        <div class="vt-home-columns">
          <div class="vt-home-main">
            <section class="vt-panel vt-queue-panel">
              <div class="vt-queue-heading">
                <div class="vt-queue-title"><i class="vt-status-dot ${ownMatch || queueStatus.ready ? 'is-on' : ''}"></i><div><h2>${queueTitle}</h2><small>${esc(queueSubtitle)}</small></div></div>
                <button type="button" class="vt-detail-button" data-vt="wait">Xem tất cả ${iconSvg('chevron')}</button>
              </div>
              <div class="vt-queue-main">
                <div class="vt-queue-members">${queuePeople}</div>
                <div class="vt-queue-time"><span class="vt-clock-icon">${iconSvg('clock')}</span><b>${isOwnMatch ? 'Đang thi đấu' : waitingStarted ? `<span data-since="${waitingStarted}">00:00:00</span>` : (queueStatus.ready ? 'Đang chờ' : 'Chưa bắt đầu')}</b><small>${isOwnMatch ? 'Đang thi đấu' : 'Thời gian chờ'}</small></div>
              </div>
              ${actionMarkup('vt-home-action', homeActionStatus)}
            </section>
            <section class="vt-panel vt-matches-panel">
              <div class="vt-panel-heading"><div class="vt-title-with-icon">${iconSvg('trophy')}<h2>Trận đấu đang diễn ra</h2></div>${liveCount ? '<span class="vt-live-label">LIVE</span>' : '<span class="vt-panel-count">0 trận</span>'}</div>
              <div class="vt-court-grid">${courtNames.map(name => matchCard(name, matches, owner)).join('') || `<div class="vt-empty"><span>${iconSvg('court')}</span><b>Chưa có sân được tải</b><small>Thông tin sân sẽ xuất hiện khi dữ liệu phòng được đồng bộ.</small></div>`}</div>
            </section>
            <section class="vt-panel vt-feed-panel">
              <div class="vt-panel-heading"><div class="vt-title-with-icon">${iconSvg('message')}<h2>Bảng tin cộng đồng</h2></div><button type="button" class="vt-see-all" data-vt="community">XEM TẤT CẢ ${iconSvg('chevron')}</button></div>
              <div class="vt-home-feed">${communityPreview()}</div>
            </section>
          </div>
          <aside class="vt-home-aside">
            <section class="vt-panel vt-online-panel"><div class="vt-panel-heading"><div class="vt-title-with-icon"><i class="vt-online-heading-dot"></i><h2>Thành viên online</h2></div><span class="vt-online-total">${online.length}</span></div>
              <div class="vt-online-list">${online.slice(0,5).map(p => `<button type="button" class="vt-online-person" data-user="${esc(p.id)}">${avatarStatic(p)}<span><b>${esc(getName(p))}</b></span><i class="vt-online-person-dot"></i></button>`).join('') || '<div class="vt-empty compact"><small>Chưa có trạng thái online được đồng bộ.</small></div>'}</div>
              <button type="button" class="vt-outline-wide" data-vt="members">Xem thêm ${iconSvg('chevron')}</button>
            </section>
            <section class="vt-panel vt-room-info"><span class="vt-eyebrow">THÔNG TIN SẢNH</span><h2>${esc(me?.room ? `Phòng ${me.room}` : 'Trà đá Vân Trì')}</h2><p>${esc(safeRoom()?.name || 'Kết nối và giao lưu cùng cộng đồng Vân Trì.')}</p><div class="vt-info-line"><span>Thành viên phòng</span><b>${members.length}</b></div><div class="vt-info-line"><span>Sân trong phòng</span><b>${courts.length}</b></div><button type="button" data-vt="wait">Mở phòng chờ ${iconSvg('chevron')}</button></section>
          </aside>
        </div>
      </div>`;
  }

  function waitingMarkup() {
    const me = getMe();
    const waiting = waitingPlayers();
    const courts = roomCourts();
    const matches = roomMatches();
    const status = actionState();
    const room = safeRoom() || {};
    const app = appState() || {};
    const myPhone = phoneDigits(me?.phone);
    const ownPlayer = asArray(app.players).find(player => !player.left
      && String(player.roomId) === String(room.id)
      && ((me?.id && String(player.lobbyMemberId || '') === String(me.id))
        || (myPhone && phoneDigits(player.phone) === myPhone))) || null;
    const myMatch = findMyActiveMatch(matches, app, room, me);
    const ownQueueRow = ownLobbyRow();
    const queueStatus = String(ownQueueRow?.queue_status || ownQueueRow?.queueStatus || me?.queueStatus || '').toLowerCase();
    const isOwnMatch = !!myMatch || queueStatus === 'in_match';
    // If the server says the player is in a match but the shared match row is
    // still arriving, do not display another player's match as their own.
    const firstMatch = myMatch || (!isOwnMatch ? (matches[0] || null) : null);
    const courtNames = [...new Set([...courts, ...matches.map(match => String(match.courtName || '').trim()).filter(Boolean)])];
    const busyCourts = new Set(matches.map(match => String(match.courtName || '')));
    const nextCourt = courtNames.find(name => name && !busyCourts.has(name)) || null;
    const selectedCourt = firstMatch?.courtName || (!isOwnMatch ? nextCourt : null) || null;
    const rawMatchType = String(firstMatch?.matchType
      || (selectedCourt && room.courtMatchTypes && room.courtMatchTypes[selectedCourt])
      || room.defaultMatchType || '').trim().toUpperCase();
    const matchLabels = {
      OPEN:'Đôi tự do', OD:'Đôi tự do', S:'Đơn tự do', MS:'Đơn nam', WS:'Đơn nữ',
      MD:'Đôi nam', WD:'Đôi nữ', XD:'Đôi nam nữ'
    };
    const matchTypeLabel = matchLabels[rawMatchType] || '';
    const knownSingles = ['S','MS','WS'].includes(rawMatchType);
    const knownDoubles = ['OPEN','OD','MD','WD','XD'].includes(rawMatchType);
    const matchPlayerIds = firstMatch ? [...asArray(firstMatch.teamA), ...asArray(firstMatch.teamB)] : [];
    const peoplePerMatch = firstMatch
      ? new Set(matchPlayerIds.map(id => String(id))).size
      : (knownSingles ? 2 : knownDoubles ? 4 : null);
    const courtName = firstMatch?.courtName || (isOwnMatch ? 'Đang cập nhật sân thi đấu' : nextCourt)
      || (courtNames.length ? 'Tất cả sân đang bận' : 'Chưa cấu hình sân');
    const courtCaption = isOwnMatch && !myMatch
      ? 'Máy chủ xác nhận bạn đang thi đấu · đang đồng bộ chi tiết trận'
      : firstMatch
        ? `${myMatch ? 'Trận của bạn' : 'Đang có trận'}${matchTypeLabel ? ' · ' + matchTypeLabel : ''}`
        : nextCourt
          ? `Sân còn trống${matchTypeLabel ? ' · ' + matchTypeLabel : ''}`
          : (matches.length ? `${matches.length} trận đang diễn ra` : 'Chưa có trận đang diễn ra');
    const queueStart = isOwnMatch ? 0 : currentQueueStart();
    const waitActionStatus = isOwnMatch ? { ...status, ready:false, disabled:true, label:'ĐANG THI ĐẤU', icon:'ball' } : status;
    const waitValue = isOwnMatch
      ? 'Đang thi đấu'
      : status.ready && queueStart
        ? `<span data-since="${queueStart}">00:00:00</span>`
        : status.ready
          ? 'Đang chờ'
          : queueStatus === 'paused'
            ? 'Đã tạm dừng'
            : status.blocked
              ? 'Tạm khóa'
              : 'Chưa bắt đầu';
    const waitCaption = isOwnMatch
      ? 'Đang thi đấu'
      : status.ready && queueStart
        ? 'Thời gian chờ'
        : status.ready
          ? 'Máy chủ chưa trả mốc bắt đầu hàng chờ'
          : queueStatus === 'paused'
            ? 'Bạn đã tạm dừng ghép trận'
            : status.blocked
              ? 'Không tham gia hàng chờ ở trạng thái hiện tại'
              : 'Bắt đầu xé vé để vào hàng chờ';
    const waitStart = queueStart;
    const members = getMembers();
    const onlineCount = members.filter(isOnline).length;
    const checkedInCount = members.filter(person => !person?.is_owner && !person?.is_social_only).length;
    const capacity = Number(room.maxSlots);
    const currentCourtType = matchTypeLabel || (rawMatchType ? rawMatchType : 'Chưa cấu hình');
    const teamCaption = firstMatch
      ? 'Số người thực tế trong trận'
      : isOwnMatch
        ? 'Đang đồng bộ đội hình trận từ máy chủ'
        : nextCourt
          ? (matchTypeLabel ? `Số người cần cho ${currentCourtType}` : 'Chưa cấu hình chế độ đánh ở sân này')
          : 'Chưa xác định nội dung ghép';
    const waitingMembers = waiting.length ? waiting.map(person => {
      const online = isOnline(person) || person.lobbyOnline === true;
      return `<button type="button" class="vt-wait-member" data-user="${esc(person.id)}" aria-label="Xem hồ sơ ${esc(getName(person))}"><span class="vt-wait-member-face">${avatarStatic(person)}${online ? '<i class="vt-wait-online-dot" aria-label="Đang online"></i>' : ''}</span><b>${esc(getName(person))}${String(person.id) === String(me?.id) ? ' · Bạn' : ''}</b></button>`;
    }).join('') : `<div class="vt-wait-empty"><span>${iconSvg('users')}</span><b>Chưa có thành viên trong hàng chờ</b><small>Người chơi sẽ xuất hiện ở đây khi bắt đầu xé vé.</small></div>`;
    return `<div class="vt-wait-screen">
      <header class="vt-wait-topbar">
        <button type="button" class="vt-back-button" data-vt="home" aria-label="Về trang chủ">${iconSvg('back')}</button>
        <img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì Pickleball Club" width="48" height="48">
        <div><b>Vân Trì Pickleball</b><small>Phòng chờ ghép trận</small></div>
        <button type="button" class="vt-wait-bell" data-vt="bell" aria-label="Thông báo">${iconSvg('bell')}</button>
        ${avatar(me || {}, 'vt-wait-own-avatar')}
      </header>
      <section class="vt-wait-hero">
        <div class="vt-wait-hero-head"><div><div class="vt-wait-status-title"><i class="vt-status-dot ${isOwnMatch || status.ready ? 'is-on' : ''}"></i><b>${isOwnMatch ? 'Đang thi đấu' : status.ready ? 'Đang chờ ghép trận' : (status.blocked ? 'Sảnh giao lưu đang mở' : 'Sẵn sàng ghép trận')}</b></div><small>${isOwnMatch ? `Bạn đang thi đấu tại ${esc(myMatch?.courtName || 'sân đã ghép')}.` : status.ready ? 'Cùng tìm đồng đội, tạo trận đấu vui vẻ!' : status.blocked ? 'Điểm danh, xé vé và gọi đồ mới đang tạm khóa.' : 'Bắt đầu xé vé khi bạn đã sẵn sàng.'}</small></div><span class="vt-wait-count">${iconSvg('users')}<b>${waiting.length}</b><small>người</small></span></div>
        <div class="vt-wait-avatar-strip">${waiting.length ? `${waitingAvatarMarkup(waiting, 5)}${waiting.length > 5 ? `<span class="vt-avatar-more">+${waiting.length - 5}</span>` : ''}` : '<span class="vt-wait-avatar-empty">Chưa có người trong hàng chờ</span>'}</div>
        ${actionMarkup('vt-wait-action', waitActionStatus)}
        <small class="vt-wait-action-note">${esc(status.sub)}</small>
      </section>
      <section class="vt-wait-current">
        <div class="vt-wait-section-head"><h2>${iconSvg('trophy')} Thông tin hiện tại</h2><button type="button" data-vt="toggle-wait-info" aria-expanded="false">Xem chi tiết ${iconSvg('chevron')}</button></div>
        <div class="vt-wait-info-grid">
          <div class="vt-wait-info-card is-court"><span>${iconSvg('court')}</span><b>${esc(courtName)}</b><small>${esc(courtCaption)}</small></div>
          <div class="vt-wait-info-card is-team"><span>${iconSvg('users')}</span><b>${peoplePerMatch == null ? '—' : `${peoplePerMatch} người`}</b><small>${esc(teamCaption)}</small></div>
          <div class="vt-wait-info-card is-time"><span>${iconSvg('clock')}</span><b>${waitValue}</b><small>${esc(waitCaption)}</small></div>
        </div>
        <div class="vt-wait-more-info" hidden>
          <div><span>Mã phòng</span><b>${esc(me?.room || room.code || 'Chưa có')}</b></div>
          <div><span>Tên sảnh</span><b>${esc(room.name || 'Chưa có dữ liệu')}</b></div>
          <div><span>Nội dung sân/trận</span><b>${esc(currentCourtType)}</b></div>
          <div><span>Sân đã cấu hình</span><b>${courtNames.length}</b></div>
          <div><span>Trận đang diễn ra</span><b>${matches.length}</b></div>
          <div><span>Người đang chờ</span><b>${waiting.length}</b></div>
          <div><span>Thành viên online</span><b>${onlineCount}</b></div>
          <div><span>Slot điểm danh</span><b>${Number.isFinite(capacity) && capacity > 0 ? `${checkedInCount}/${capacity}` : 'Chưa cấu hình'}</b></div>
          ${asArray(ownQueueRow?.time_slots || me?.timeSlots).length ? `<div><span>Khung giờ của bạn</span><b>${esc(asArray(ownQueueRow?.time_slots || me?.timeSlots).join(' · '))}</b></div>` : ''}
          ${myMatch ? `<div><span>Sân bạn đang thi đấu</span><b>${esc(myMatch.courtName || 'Chưa phân sân')}</b></div><div><span>Đội hình trận hiện tại</span><b>${esc(matchPlayerLabel(myMatch.teamA, app))} vs ${esc(matchPlayerLabel(myMatch.teamB, app))}</b></div><div><span>Bắt đầu trận</span><b>${myMatch.startedAt ? esc(new Date(Number(myMatch.startedAt)).toLocaleString('vi-VN')) : 'Đang cập nhật'}</b></div>` : ''}
          ${!isOwnMatch && waitStart ? `<div><span>Bắt đầu chờ theo máy chủ</span><b>${esc(new Date(waitStart).toLocaleString('vi-VN'))}</b></div>` : ''}
        </div>
      </section>
      <section class="vt-wait-members-panel">
        <div class="vt-wait-section-head"><h2>${iconSvg('users')} Thành viên chờ (${waiting.length})</h2><button type="button" data-vt="members">Xem tất cả ${iconSvg('chevron')}</button></div>
        <div class="vt-wait-member-grid">${waitingMembers}</div>
      </section>
      <aside class="vt-wait-tip"><span>💡</span><div><b>Mẹo nhỏ:</b><small>Hãy giữ kết nối để không bỏ lỡ cơ hội ghép trận nhé!</small></div></aside>
    </div>`;
  }

  function render() {
    const pane = $('pzlPane-list');
    if (!pane || pane.hidden || document.hidden) return;
    let root = $('vtHome');
    if (!root) {
      root = document.createElement('div'); root.id = 'vtHome';
      root.addEventListener('click', onHomeClick);
      root.addEventListener('change', onHomeChange);
      pane.prepend(root);
    }
    pane.classList.toggle('vt-wait', view === 'wait');
    const markup = view === 'wait' ? waitingMarkup() : homeMarkup();
    if (markup !== lastMarkup) { root.innerHTML = markup; lastMarkup = markup; }
    updateClocks(root);
    syncBottomNav();
    updateNotificationBadge();
  }
  function updateClocks(root) {
    const now = Date.now();
    root.querySelectorAll('[data-since]').forEach(el => {
      const start = Number(el.dataset.since);
      const seconds = Math.max(0, Math.floor((now - start) / 1000));
      el.textContent = [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n=>String(n).padStart(2,'0')).join(':');
    });
  }
  function syncBottomNav() {
    const nav = $('vtNav');
    if (!nav) return;
    nav.querySelectorAll('[data-nav]').forEach(button => {
      const key = button.dataset.nav;
      button.classList.toggle('sel', key === (view === 'wait' ? 'wait' : 'home'));
      button.setAttribute('aria-current', key === (view === 'wait' ? 'wait' : 'home') ? 'page' : 'false');
    });
  }
  async function doPrimaryAction(button) {
    if (actionBusy) return;
    const status = actionState();
    if (status.disabled) return;
    actionBusy = true; lastMarkup = ''; render();
    try {
      if (status.retry) {
        const retry = $('pzlStart');
        if (retry) retry.click();
        return;
      }
      if (typeof window.PZLobbySetReady !== 'function') throw new Error('Chức năng xé vé chưa được tải. Vui lòng tải lại trang.');
      const result = await window.PZLobbySetReady(!status.ready);
      if (result !== true) throw new Error('Máy chủ chưa xác nhận thao tác. Vui lòng kiểm tra trạng thái sảnh.');
    } catch (error) {
      console.warn('[Vân Trì action]', error);
      if (typeof toast === 'function') toast(error?.message || 'Chưa thực hiện được thao tác.', 'error');
    } finally {
      window.setTimeout(() => { actionBusy = false; lastMarkup = ''; render(); }, 650);
    }
  }
  function onHomeClick(event) {
    const boardBell = event.target.closest('#pzl .pz-board-bell');
    if (boardBell) { event.preventDefault(); openNotifications(); return; }
    const profileButton = event.target.closest('[data-user]');
    if (profileButton) { event.preventDefault(); openProfile(profileButton.dataset.user); return; }
    const action = event.target.closest('[data-vt-action]');
    if (action) { event.preventDefault(); doPrimaryAction(action); return; }
    const target = event.target.closest('[data-vt]');
    if (target) {
      const key = target.dataset.vt;
      if (key === 'main-interface' || key === 'home') { returnToMainInterface(); }
      else if (key === 'wait') { view='wait'; lastMarkup=''; $('pzlTab-list')?.click(); render(); }
      else if (key === 'members') renderMembersSearch();
      else if (key === 'community') window.PZOpenCommunity?.();
      else if (key === 'bell') openNotifications()
      else if (key === 'chat') $('pzlTab-chat')?.click();
      else if (key === 'video') $('pzlTab-call')?.click();
      else if (key === 'game') $('pzlTab-boardrooms')?.click();
      else if (key === 'toggle-wait-info') {
        const panel = document.querySelector('#vtHome .vt-wait-more-info');
        if (panel) { panel.hidden = !panel.hidden; target.setAttribute('aria-expanded', panel.hidden ? 'false' : 'true'); }
      }
      else if (key === 'pzlCheckinEdit') $('pzlCheckinEdit')?.click();
      return;
    }
  }
  async function onHomeChange(event) {
    const file = event.target.files?.[0];
    const name = event.target.dataset.court;
    if (!file || !name || getMe()?.isOwnerLounge !== true) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) { (typeof toast === 'function' ? toast('Chọn ảnh JPG, PNG hoặc WebP.', 'error') : null); event.target.value=''; return; }
    if (file.size > 8 * 1024 * 1024) { (typeof toast === 'function' ? toast('Ảnh sân tối đa 8 MB trước khi nén.', 'error') : null); event.target.value=''; return; }
    try {
      const upload = await window.PZCommunityUploadCourtImage?.(file);
      if (!upload?.url || !upload?.path) throw new Error('Storage/API ảnh sân chưa sẵn sàng. Hãy deploy pz-community phiên bản mới và SQL75 trước.');
      const app = appState();
      if (!app?.settings) throw new Error('Trạng thái sân chưa sẵn sàng.');
      (app.settings.courtImagePaths ||= {})[name] = upload.url;
      if (app.settings.courtImages) delete app.settings.courtImages[name];
      if (typeof saveState === 'function') await saveState();
      (typeof toast === 'function' ? toast('Đã tải ảnh sân lên Storage và đồng bộ đường dẫn.', 'success') : null);
      lastMarkup=''; render();
    } catch (error) { console.warn('[Vân Trì court image]',error); (typeof toast === 'function' ? toast(error?.message || 'Chưa lưu được ảnh sân.', 'error') : null); }
    finally { event.target.value=''; }
  }

  function createNavigation() {
    if ($('vtNav') || !$('pzl')) return;
    const nav = document.createElement('nav'); nav.id='vtNav'; nav.setAttribute('aria-label','Điều hướng chính');
    const items = [
      ['home','home','Trang chủ'],['wait','users','Phòng chờ'],['new','plus','Tạo mới'],['game','gamepad','Trò chơi'],['me','user','Cá nhân']
    ];
    nav.innerHTML = items.map(([key, icon, label]) => `<button type="button" data-nav="${key}" aria-label="${label}" ${key==='home'?'aria-current="page"':''}><i>${iconSvg(icon)}</i><span>${label}</span></button>`).join('');
    nav.addEventListener('click', event => {
      const button = event.target.closest('[data-nav]'); if (!button) return;
      const key = button.dataset.nav;
      if (key==='me') return openMyProfile();
      if (key==='new') return window.PZOpenCommunity?.();
      if (key==='game') { window.PZOpenGamesHub?.(); return; }
      view = key==='wait' ? 'wait' : 'home'; lastMarkup='';
      $('pzlTab-list')?.click(); render();
    });
    $('pzl').append(nav);
  }

  document.addEventListener('click', event => {
    const bell = event.target.closest('#pzl .pz-board-bell');
    if (!bell) return;
    event.preventDefault();
    openNotifications();
  }, true);

  // Profiles are accessible from names and avatars in the conversation list, message thread and call tiles.
  document.addEventListener('click', event => {
    const row = event.target.closest('#pzl .pzl-conversation[data-chat-peer]');
    const peerId = row?.dataset.chatPeer;
    const inProfileTarget = event.target.closest('.pzl-conv-avatar,.pzl-conv-copy b');
    if (peerId && peerId !== 'group' && inProfileTarget) {
      event.preventDefault(); event.stopImmediatePropagation(); openProfile(peerId); return;
    }
    const headerTarget = event.target.closest('[data-vt-profile-peer]');
    if (headerTarget) {
      const id = headerTarget.dataset.vtProfilePeer;
      if (id && id !== 'group') { event.preventDefault(); event.stopImmediatePropagation(); openProfile(id); return; }
    }
    const messageTarget = event.target.closest('#pzlLog [data-vt-profile-peer]');
    if (messageTarget) { event.preventDefault(); event.stopImmediatePropagation(); openProfile(messageTarget.dataset.vtProfilePeer); }
  }, true);

  let mountedShell = null;
  let shellObserver = null;
  let homeTickerStarted = false;
  let runtimeEventsBound = false;

  function warmHomeData(force = false) {
    const me = getMe();
    if (!me || (!force && Date.now() - homeWarmAt <= 60000)) return;
    homeWarmAt = Date.now();
    window.PZCommunityWarmHome?.().then(() => { lastMarkup = ''; render(); }).catch(() => {});
    void refreshNotificationCount(true);
  }

  function start() {
    const shell = $('pzl');
    const pane = $('pzlPane-list');
    // The lobby shell is created only after authentication. Do not give up when
    // DOMContentLoaded fires before the user opens the lounge.
    if (!shell || !pane) return false;

    createNavigation();
    if (mountedShell !== shell) {
      mountedShell = shell;
      lastMarkup = '';
      warmHomeData(true);
    }
    render();
    return true;
  }

  function onLobbyReady() {
    start();
    lastMarkup = '';
    createNavigation();
    render();
    warmHomeData(false);
  }

  function bindRuntimeEvents() {
    if (runtimeEventsBound) return;
    runtimeEventsBound = true;
    window.addEventListener('pz-lobby-ready', onLobbyReady);
    window.addEventListener('pz-community-profiles-updated', () => { lastMarkup = ''; render(); });
    window.addEventListener('resize', () => {
      if (window.matchMedia('(min-width:768px)').matches) document.querySelector('#pzl main')?.style.removeProperty('padding-bottom');
    }, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) { start(); lastMarkup = ''; render(); void refreshSharedMatchState(); }
    });
  }

  async function refreshSharedMatchState() {
    if (document.hidden || sharedMatchRefreshBusy || typeof window.PZRefreshSharedState !== 'function') return;
    if (!['home','wait'].includes(view)) return;
    const now = Date.now();
    if (now - sharedMatchRefreshAt < 5000) return;
    sharedMatchRefreshAt = now;
    sharedMatchRefreshBusy = true;
    try {
      const result = await window.PZRefreshSharedState();
      if (result === 'ok' && ['home','wait'].includes(view)) { lastMarkup = ''; render(); }
    } catch (error) { console.warn('[Vân Trì shared match refresh]', error); }
    finally { sharedMatchRefreshBusy = false; }
  }
  window.addEventListener('pz-shared-state-updated', () => {
    if (!['home','wait'].includes(view)) return;
    lastMarkup = ''; render();
  });

  function startTicker() {
    if (homeTickerStarted) return;
    homeTickerStarted = true;
    window.setInterval(() => {
      if (document.hidden || !$('pzl') || $('pzl').hidden) return;
      const listPane = $('pzlPane-list');
      if (!listPane || listPane.hidden) return;
      // Re-render only when the serialized UI state changes; clocks update in place.
      render();
      void refreshSharedMatchState();
      void refreshNotificationCount(false);
    }, 2200);
  }

  window.PZCropProfileImage = cropProfileImage;
  window.PZShowProfileImageViewer = showProfileImageViewer;

  function bootWhenLobbyExists() {
    bindRuntimeEvents();
    startTicker();
    if (start()) return;
    if (shellObserver || !('MutationObserver' in window)) return;
    shellObserver = new MutationObserver(() => {
      if (!start()) return;
      shellObserver?.disconnect();
      shellObserver = null;
    });
    shellObserver.observe(document.documentElement || document.body, { childList: true, subtree: true });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootWhenLobbyExists, { once: true });
  else bootWhenLobbyExists();
})();
