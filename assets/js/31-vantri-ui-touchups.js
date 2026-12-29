/* PeakZone / Vân Trì mobile UI touch-ups — 2026-12-28
   Scoped presentation and navigation recovery. Existing data/call/message APIs are preserved. */
(() => {
  'use strict';
  if (window.__PZ_VT_UI_TOUCHUPS_20261228__) return;
  window.__PZ_VT_UI_TOUCHUPS_20261228__ = true;

  const style = document.createElement('style');
  style.id = 'pz-vt-ui-touchups-20261228';
  style.textContent = String.raw`
/* 1) Community feed: avatars stay fixed-size circles; media remains independent. */
html body #pzCommunityRoot .pzc-post-head{
  display:flex!important;align-items:center!important;gap:10px!important;min-width:0!important;flex-wrap:nowrap!important;
}
html body #pzCommunityRoot .pzc-post-head>img,
html body #pzCommunityRoot .pzc-post-head>.pzc-avatar-fallback{
  display:block!important;box-sizing:border-box!important;
  width:54px!important;height:54px!important;min-width:54px!important;min-height:54px!important;
  max-width:54px!important;max-height:54px!important;flex:0 0 54px!important;
  aspect-ratio:1/1!important;object-fit:cover!important;object-position:center!important;
  border:2px solid #62b9ff!important;border-radius:50%!important;overflow:hidden!important;
  padding:0!important;margin:0!important;transform:none!important;
}
html body #pzCommunityRoot .pzc-post-head>.pzc-avatar-fallback{display:grid!important;background:#174879!important;color:#fff!important;}
html body #pzCommunityRoot .pzc-post-author{display:block!important;flex:1 1 auto!important;min-width:0!important;overflow:hidden!important;}
html body #pzCommunityRoot .pzc-post-author b{font-size:17px!important;line-height:1.25!important;overflow-wrap:anywhere!important;}
html body #pzCommunityRoot .pzc-post-author small{font-size:12px!important;line-height:1.35!important;white-space:normal!important;}
html body #pzCommunityRoot .pzc-post-menu{flex:0 0 32px!important;width:32px!important;min-width:32px!important;margin-left:auto!important;}
html body #pzCommunityRoot .pzc-comment>img,
html body #pzCommunityRoot .pzc-comment>.pzc-avatar-fallback{
  display:block!important;box-sizing:border-box!important;width:30px!important;height:30px!important;
  min-width:30px!important;min-height:30px!important;max-width:30px!important;max-height:30px!important;
  flex:0 0 30px!important;aspect-ratio:1/1!important;object-fit:cover!important;
  border-radius:50%!important;overflow:hidden!important;padding:0!important;margin:0!important;
}
html body #pzCommunityRoot .pzc-top-avatar,
html body #pzCommunityRoot .pzc-compose-avatar{
  box-sizing:border-box!important;aspect-ratio:1/1!important;border-radius:50%!important;overflow:hidden!important;flex:0 0 auto!important;
}
html body #pzCommunityRoot .pzc-top-avatar{width:44px!important;height:44px!important;min-width:44px!important;min-height:44px!important;}
html body #pzCommunityRoot .pzc-compose-avatar{width:48px!important;height:48px!important;min-width:48px!important;min-height:48px!important;}
html body #pzCommunityRoot .pzc-top-avatar img,
html body #pzCommunityRoot .pzc-compose-avatar img{
  display:block!important;width:100%!important;height:100%!important;max-width:100%!important;max-height:100%!important;
  object-fit:cover!important;object-position:center!important;border-radius:50%!important;
}
html body #pzCommunityRoot .pzc-post-head>img{display:block!important;width:54px!important;height:54px!important;max-width:54px!important;max-height:54px!important;}
html body #pzCommunityRoot .pzc-comment>img{display:block!important;width:30px!important;height:30px!important;max-width:30px!important;max-height:30px!important;}
html body #pzCommunityRoot .pzc-comment>.pzc-avatar-fallback{display:grid!important;place-items:center!important;}
html body #pzCommunityRoot .pzc-post p{font-size:16px!important;line-height:1.55!important;}
html body #pzCommunityRoot .pzc-post-actions button{font-size:14px!important;min-height:40px!important;}
html body #pzCommunityRoot .pzc-filter button{font-size:14px!important;min-height:44px!important;}
html body #pzCommunityRoot .pzc-top h2{font-size:clamp(18px,4.4vw,22px)!important;}
html body #pzCommunityRoot .pzc-top small{font-size:12px!important;}

/* 2) Fixed the lounge + Create button being clipped by its own overflow:hidden. */
html body #pzl>#vtNav{overflow:visible!important;isolation:isolate!important;}
html body #pzl>#vtNav>[data-nav="new"]{
  position:relative!important;z-index:5!important;overflow:visible!important;
  align-self:stretch!important;transform:none!important;
}
html body #pzl>#vtNav>[data-nav="new"]>i{
  position:relative!important;z-index:6!important;display:grid!important;place-items:center!important;
  width:50px!important;height:50px!important;min-width:50px!important;min-height:50px!important;
  margin-top:-16px!important;overflow:visible!important;transform:none!important;
  border:3px solid #07172f!important;border-radius:50%!important;
  background:linear-gradient(135deg,#ffc52d,#f28a08)!important;color:#fff!important;
  box-shadow:0 5px 16px #0008!important;
}
html body #pzl>#vtNav>[data-nav="new"]>i .vt-icon{width:32px!important;height:32px!important;}
html body #pzl>#vtNav>[data-nav="new"]>span{position:relative!important;z-index:6!important;margin-top:-1px!important;overflow:visible!important;}

/* 3) Chess / Xiangqi header: logo, heading and description use a real flex layout. */
html body #pzl.pzl-game-page-focus #pzlPane-game .pz-game-head,
html body #pzl #pzlPane-game .pz-game-head{
  display:flex!important;align-items:center!important;justify-content:space-between!important;
  gap:10px!important;width:100%!important;min-width:0!important;box-sizing:border-box!important;
  padding:12px!important;overflow:visible!important;
}
html body #pzl #pzlPane-game .pz-game-brand-block{
  display:flex!important;align-items:center!important;gap:9px!important;
  flex:1 1 auto!important;min-width:0!important;width:auto!important;
}
html body #pzl #pzlPane-game .pz-game-brand-block>.pzl-board-back{
  display:grid!important;place-items:center!important;flex:0 0 40px!important;
  width:40px!important;min-width:40px!important;height:40px!important;min-height:40px!important;
  padding:0!important;font-size:30px!important;line-height:1!important;white-space:nowrap!important;
}
html body #pzl #pzlPane-game .pz-game-brand{
  display:flex!important;align-items:center!important;gap:10px!important;
  flex:1 1 auto!important;min-width:0!important;width:auto!important;
}
html body #pzl #pzlPane-game .pz-game-brand>img{
  display:block!important;flex:0 0 46px!important;width:46px!important;height:46px!important;
  min-width:46px!important;max-width:46px!important;object-fit:contain!important;
}
html body #pzl #pzlPane-game .pz-game-brand>span{
  display:grid!important;grid-template-columns:minmax(0,1fr)!important;gap:3px!important;
  flex:1 1 auto!important;min-width:0!important;width:auto!important;overflow:visible!important;
}
html body #pzl #pzlPane-game .pz-game-brand small{
  display:block!important;font-size:11px!important;line-height:1.25!important;letter-spacing:.07em!important;
  white-space:normal!important;overflow-wrap:anywhere!important;
}
html body #pzl #pzlPane-game .pz-game-brand b{
  display:block!important;font-size:clamp(18px,5vw,23px)!important;line-height:1.12!important;
  white-space:normal!important;overflow-wrap:anywhere!important;
}
html body #pzl #pzlPane-game .pz-game-brand em{
  display:block!important;font-style:normal!important;font-size:13px!important;line-height:1.3!important;
  max-width:none!important;white-space:normal!important;overflow:visible!important;text-overflow:clip!important;
  overflow-wrap:anywhere!important;
}
html body #pzl #pzlPane-game .pz-game-exit{flex:0 0 auto!important;white-space:nowrap!important;font-size:13px!important;}
html body #pzl #pzlPane-game .pz-game-select-banner{gap:13px!important;padding:17px!important;}
html body #pzl #pzlPane-game .pz-game-select-banner b{font-size:clamp(21px,5.6vw,26px)!important;line-height:1.15!important;}
html body #pzl #pzlPane-game .pz-game-select-banner small{font-size:14px!important;line-height:1.4!important;}
html body #pzl #pzlPane-game .pz-opponent-heading{align-items:center!important;flex-direction:row!important;flex-wrap:wrap!important;gap:6px 12px!important;}
html body #pzl #pzlPane-game .pz-opponent-heading b{font-size:18px!important;}
html body #pzl #pzlPane-game .pz-opponent-heading small{font-size:13px!important;}
html body #pzl #pzlPane-game .pz-opponent-meta b{font-size:15px!important;}
html body #pzl #pzlPane-game .pz-opponent-meta small{font-size:12px!important;line-height:1.35!important;}
html body #pzl #pzlPane-game .pz-opponent-empty b{font-size:17px!important;}
html body #pzl #pzlPane-game .pz-opponent-empty small{font-size:14px!important;line-height:1.5!important;}
html body #pzl #pzlPane-game .pz-game-select-note b{font-size:16px!important;}
html body #pzl #pzlPane-game .pz-game-select-note small{font-size:14px!important;line-height:1.4!important;}
@media(max-width:420px){
  html body #pzl #pzlPane-game .pz-game-head{gap:7px!important;padding:10px!important;}
  html body #pzl #pzlPane-game .pz-game-brand-block{gap:7px!important;}
  html body #pzl #pzlPane-game .pz-game-brand-block>.pzl-board-back{flex-basis:36px!important;width:36px!important;min-width:36px!important;height:38px!important;min-height:38px!important;}
  html body #pzl #pzlPane-game .pz-game-brand>img{flex-basis:40px!important;width:40px!important;height:40px!important;min-width:40px!important;max-width:40px!important;}
  html body #pzl #pzlPane-game .pz-game-brand{gap:7px!important;}
  html body #pzl #pzlPane-game .pz-game-brand small{font-size:10px!important;letter-spacing:.04em!important;}
  html body #pzl #pzlPane-game .pz-game-brand b{font-size:19px!important;}
  html body #pzl #pzlPane-game .pz-game-brand em{font-size:12px!important;}
  html body #pzl #pzlPane-game .pz-game-exit{min-height:36px!important;padding:7px 8px!important;font-size:12px!important;}
}

/* 4) Chat message colours + readable contrast and text sizes. */
html body #pzl #pzlLog .pzl-chat-row:not(.mine) .pzl-chat-bubble{
  background:linear-gradient(145deg,#e7edf3,#d6e0e9)!important;
  border:1px solid #b9c8d7!important;border-radius:17px 17px 17px 5px!important;
  color:#182b3d!important;box-shadow:0 2px 6px #0002!important;
}
html body #pzl #pzlLog .pzl-chat-row:not(.mine) .pzl-chat-text{color:#172a3d!important;}
html body #pzl #pzlLog .pzl-chat-row:not(.mine) .pzl-chat-time{color:#526477!important;}
html body #pzl #pzlLog .pzl-chat-row.mine .pzl-chat-bubble{
  background:linear-gradient(135deg,#087ef4,#0759d4)!important;
  border:1px solid #3197ff!important;border-radius:17px 17px 5px 17px!important;color:#fff!important;
}
html body #pzl #pzlLog .pzl-chat-row.mine .pzl-chat-text{color:#fff!important;}
html body #pzl #pzlLog .pzl-chat-row.mine .pzl-chat-time{color:#dcecff!important;}
html body #pzl #pzlLog .pzl-chat-text{font-size:15px!important;line-height:1.52!important;font-weight:500!important;}
html body #pzl #pzlLog .pzl-chat-bubble{padding:10px 13px 8px!important;max-width:100%!important;}
html body #pzl #pzlLog .pzl-chat-sender{font-size:13px!important;color:#9fd0ff!important;line-height:1.3!important;}
html body #pzl #pzlLog .pzl-chat-time{font-size:11px!important;line-height:1.3!important;}
html body #pzl #pzlLog .pzl-chat-day span{font-size:12px!important;}
html body #pzl .pzl-chat-back{display:inline-grid!important;place-items:center!important;flex:0 0 40px!important;width:40px!important;min-width:40px!important;height:40px!important;min-height:40px!important;border:1px solid #3d6d9a!important;border-radius:50%!important;background:#12375f!important;color:#fff!important;font-size:30px!important;line-height:1!important;}
/* Remove duplicated Chat / Voice / Video mode strip and lower quick-action strip.
   The header controls, message composer and native action menu remain available. */
html body #pzl #pzlPane-chat .vt-chat-thread-modes,
html body #pzl #pzlPane-chat .vt-chat-quick-actions{display:none!important;visibility:hidden!important;}

/* 5) Back from the conversation list to the Vân Trì lounge home. */
html body #pzl .vt-chat-list-header{gap:8px!important;min-height:88px!important;padding:calc(8px + env(safe-area-inset-top,0px)) 10px 10px!important;}
html body #pzl .vt-chat-list-header .vt-chat-list-back{
  display:grid!important;place-items:center!important;flex:0 0 34px!important;
  width:34px!important;min-width:34px!important;height:40px!important;min-height:40px!important;
  padding:0!important;border:1px solid #37648e!important;border-radius:50%!important;
  background:#12385f!important;color:#fff!important;font-size:28px!important;line-height:1!important;
}
html body #pzl .vt-chat-list-logo{width:46px!important;height:54px!important;flex:0 0 46px!important;}
html body #pzl .vt-chat-list-brand{gap:4px!important;flex:1 1 80px!important;min-width:70px!important;}
html body #pzl .vt-chat-list-brand b{font-size:17px!important;line-height:1.15!important;white-space:normal!important;}
html body #pzl .vt-chat-list-brand small{font-size:12px!important;line-height:1.25!important;white-space:normal!important;}
html body #pzl .vt-chat-list-actions{gap:4px!important;}
html body #pzl .vt-chat-list-actions button{width:35px!important;height:35px!important;min-width:35px!important;min-height:35px!important;}
html body #pzl .vt-chat-list-actions button svg{width:18px!important;height:18px!important;}
@media(max-width:365px){
  html body #pzl .vt-chat-list-header{gap:5px!important;padding-left:7px!important;padding-right:7px!important;}
  html body #pzl .vt-chat-list-logo{width:39px!important;height:48px!important;flex-basis:39px!important;}
  html body #pzl .vt-chat-list-brand{min-width:60px!important;}
  html body #pzl .vt-chat-list-actions button{width:31px!important;height:31px!important;min-width:31px!important;min-height:31px!important;}
}

/* Media messages have no colored chat-bubble card behind the image/video.
   Text messages keep their existing incoming-grey / outgoing-blue bubbles. */
html body #pzl #pzlLog .pzl-chat-row .pzl-chat-bubble.pzl-chat-bubble-media,
html body #pzl #pzlLog .pzl-chat-row.mine .pzl-chat-bubble.pzl-chat-bubble-media{
  display:block!important;padding:0!important;max-width:100%!important;
  background:transparent!important;border:0!important;border-color:transparent!important;
  border-radius:0!important;box-shadow:none!important;color:inherit!important;overflow:visible!important;
}
html body #pzl #pzlLog .pzl-chat-bubble-media .pzl-chat-image,
html body #pzl #pzlLog .pzl-chat-bubble-media .pzl-chat-video,
html body #pzl #pzlLog .pzl-chat-bubble-media .pzl-chat-sticker-image img{
  display:block!important;border:0!important;box-shadow:none!important;
  background:transparent!important;outline:0!important;
}
html body #pzl #pzlLog .pzl-chat-bubble-media .pzl-chat-image,
html body #pzl #pzlLog .pzl-chat-bubble-media .pzl-chat-sticker-image img{
  border-radius:12px!important;object-fit:contain!important;
}
html body #pzl #pzlLog .pzl-chat-bubble-media .pzl-chat-video{
  border-radius:12px!important;object-fit:contain!important;background:#050b14!important;
}
html body #pzl #pzlLog .pzl-chat-bubble-media .pzl-chat-time{padding:3px 2px 0!important;background:transparent!important;}
/* New media messages are rendered outside .pzl-chat-bubble entirely. */
html body #pzl #pzlLog .pzl-chat-row .pzl-chat-media-message{
  display:flex!important;flex-direction:column!important;align-items:inherit!important;gap:4px!important;
  width:fit-content!important;max-width:100%!important;min-width:0!important;
  padding:0!important;margin:0!important;background:transparent!important;
  border:0!important;border-radius:0!important;box-shadow:none!important;overflow:visible!important;
  color:inherit!important;
}
html body #pzl #pzlLog .pzl-chat-media-message .pzl-chat-image,
html body #pzl #pzlLog .pzl-chat-media-message .pzl-chat-video,
html body #pzl #pzlLog .pzl-chat-media-message .pzl-chat-sticker-image img{
  display:block!important;max-width:100%!important;border:0!important;outline:0!important;
  box-shadow:none!important;background:transparent!important;
}
html body #pzl #pzlLog .pzl-chat-media-message .pzl-chat-image,
html body #pzl #pzlLog .pzl-chat-media-message .pzl-chat-sticker-image img{
  width:auto!important;max-height:360px!important;object-fit:contain!important;border-radius:12px!important;
}
html body #pzl #pzlLog .pzl-chat-media-message .pzl-chat-video{
  width:min(100%,360px)!important;max-height:360px!important;aspect-ratio:16/9!important;
  object-fit:contain!important;background:#050b14!important;border-radius:12px!important;
}
html body #pzl #pzlLog .pzl-chat-media-message .pzl-chat-time{
  padding:2px 2px 0!important;margin:0!important;background:transparent!important;
  border:0!important;box-shadow:none!important;text-align:inherit!important;
}
/* Call history is an event card, not a sent/received text bubble. */
html body #pzl #pzlLog .pzl-chat-row[data-message-kind="call_log"] .pzl-chat-bubble{
 background:#e7ecf2!important;color:#243648!important;border:0!important;
 box-shadow:none!important;border-radius:12px!important;padding:10px 12px!important;
}
html body #pzl #pzlLog .pzl-chat-row[data-message-kind="call_log"] .pzl-chat-call-card{
 display:flex;align-items:center;gap:8px;max-width:100%;overflow-wrap:anywhere;
 color:#243648;font-size:14px;font-weight:650;line-height:1.4;
}
html body #pzl #pzlLog .pzl-chat-call-card .pzl-chat-call-icon{flex:0 0 22px;width:22px;text-align:center;color:#526477;font-size:19px;}
html body #pzl #pzlLog .pzl-chat-call-card.is-missed .pzl-chat-call-icon{color:#b91c1c;}
html body #pzl #pzlLog .pzl-chat-row[data-message-kind="call_log"] .pzl-chat-bubble .pzl-chat-time{color:#526477!important;}
@media(prefers-color-scheme:dark){
 html body #pzl #pzlLog .pzl-chat-row[data-message-kind="call_log"] .pzl-chat-bubble{background:#303943!important;color:#f0f4f8!important;}
 html body #pzl #pzlLog .pzl-chat-row[data-message-kind="call_log"] .pzl-chat-call-card{color:#f0f4f8;}
 html body #pzl #pzlLog .pzl-chat-call-card .pzl-chat-call-icon{color:#c0cbd7;}
 html body #pzl #pzlLog .pzl-chat-call-card.is-missed .pzl-chat-call-icon{color:#ff8989;}
}
`;
  // Body-level style is deliberately after the app's dynamically appended head styles.
  (document.body || document.documentElement).appendChild(style);

  function returnToLoungeHome() {
    const clickHome = () => {
      const home = document.querySelector('#pzl #vtNav [data-nav="home"]') || document.querySelector('#vtNav [data-nav="home"]');
      if (home) { home.click(); return true; }
      const listTab = document.getElementById('pzlTab-list');
      if (listTab) { listTab.click(); return true; }
      return false;
    };
    if (clickHome()) return;
    try {
      const opened = window.PZLobbyOpen?.();
      Promise.resolve(opened).finally(() => requestAnimationFrame(() => { if (!clickHome()) console.warn('[PZ UI touchups] Could not find lounge home navigation.'); }));
    } catch (error) {
      console.warn('[PZ UI touchups] Returning to lounge home failed:', error);
    }
  }

  function ensureChatListBack() {
    const header = document.querySelector('#pzl .vt-chat-list-header');
    if (!header || header.querySelector('[data-vt-chat-lounge-back]')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'vt-chat-list-back';
    button.dataset.vtChatLoungeBack = '1';
    button.setAttribute('aria-label', 'Quay về Sảnh Trà Đá');
    button.title = 'Quay về Sảnh Trà Đá';
    button.textContent = '‹';
    header.insertBefore(button, header.firstChild);
  }

  document.addEventListener('click', event => {
    const communityBack = event.target.closest('#pzCommunityRoot [data-pzc-close]');
    if (communityBack) {
      event.preventDefault();
      event.stopImmediatePropagation();
      try { window.PZCloseCommunity?.(); } catch (error) { console.warn('[PZ UI touchups] Community close failed:', error); }
      returnToLoungeHome();
      return;
    }
    const chatBack = event.target.closest('#pzl [data-vt-chat-lounge-back]');
    if (chatBack) {
      event.preventDefault();
      event.stopImmediatePropagation();
      const root = chatBack.closest('#pzl');
      if (root?.classList.contains('pzl-chat-floating-shell')) {
        root.querySelector('[data-chat-float-close]')?.click();
      } else returnToLoungeHome();
    }
  }, true);

  const observer = new MutationObserver(() => ensureChatListBack());
  function start() {
    ensureChatListBack();
    if (document.body) observer.observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
})();
