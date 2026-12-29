/* Vân Trì Chat Redesign — conversation list, messages and call surfaces.
   Presentation-only layer: delegates existing data-chat-* and data-call actions. */
(() => {
  'use strict';
  if (window.__VT_CHAT_REDESIGN_V1__) return;
  window.__VT_CHAT_REDESIGN_V1__ = true;

  const style = document.createElement('style');
  style.id = 'vt-chat-redesign-style';
  style.textContent = String.raw`
/* ---------- Chat shell / navy-blue club identity ---------- */
#pzl #pzlPane-chat{background:#061a36!important;color:#edf5ff!important;border:0!important;border-radius:0!important;}
#pzl #pzlPane-chat .pzl-messenger{background:linear-gradient(155deg,#071d3c,#06152d 72%)!important;border:0!important;border-radius:0!important;}
#pzl #pzlPane-chat .pzl-conversations{position:relative;background:linear-gradient(165deg,#071b39,#081a35 62%,#06142b)!important;border-right:1px solid #173d67!important;}
#pzl .vt-chat-list-header{display:flex;align-items:center;gap:10px;flex:0 0 auto;padding:calc(9px + env(safe-area-inset-top,0px)) 14px 12px;background:linear-gradient(105deg,#061b3c 0%,#092c56 62%,#071a36 100%);border-bottom:1px solid #1d5790;box-shadow:0 6px 18px #0003;color:#fff;}
#pzl .vt-chat-list-back{width:34px;height:42px;min-width:34px!important;min-height:42px!important;padding:0!important;border:0!important;border-radius:50%!important;background:transparent!important;color:#fff!important;font-size:35px!important;line-height:1!important;}
#pzl .vt-chat-list-logo{display:grid;place-items:center;width:62px;height:68px;flex:0 0 62px;overflow:hidden;filter:drop-shadow(0 2px 5px #0007);}
#pzl .vt-chat-list-logo svg{display:block;width:100%;height:100%;overflow:visible;}
#pzl .vt-chat-list-brand{display:grid;gap:3px;flex:1;min-width:0;}
#pzl .vt-chat-list-brand b{color:#fff;font-size:clamp(17px,2.2vw,22px);line-height:1.15;font-weight:950;letter-spacing:-.025em;}
#pzl .vt-chat-list-brand small{color:#b7d0eb;font-size:11px;line-height:1.35;}
#pzl .vt-chat-online{display:flex;align-items:center;gap:6px;color:#d8eaff!important;font-size:11px!important;}
#pzl .vt-chat-online i{width:9px;height:9px;border-radius:50%;background:#16d67b;box-shadow:0 0 0 3px #16d67b24;}
#pzl .vt-chat-list-actions{display:flex;align-items:center;gap:6px;flex:0 0 auto;}
#pzl .vt-chat-list-actions button{display:grid;place-items:center;width:42px;height:42px;min-width:42px!important;min-height:42px!important;padding:0!important;border:1px solid #37628b!important;border-radius:50%!important;background:#102d53!important;color:#fff!important;font-size:20px!important;box-shadow:0 3px 12px #0003;}
#pzl .vt-chat-list-actions button svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;}
#pzl .vt-chat-filter-icon{display:inline-grid;place-items:center;width:18px;height:18px;flex:0 0 18px;}
#pzl .vt-chat-filter-icon svg{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;}
#pzl .vt-chat-search-row .pzl-conv-search>span{display:grid;place-items:center;width:22px;height:22px;font-size:0!important;}
#pzl .vt-chat-search-row .pzl-conv-search>span svg{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;}
#pzl .vt-chat-compose svg{width:27px;height:27px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;}
#pzl .vt-chat-list-more{font-size:23px!important;}
#pzl .vt-chat-more-menu{position:absolute;z-index:30;right:12px;top:74px;display:grid;gap:5px;width:min(250px,80vw);padding:8px;border:1px solid #2d5680;border-radius:14px;background:#0b2342;box-shadow:0 14px 30px #0008;}
#pzl .vt-chat-more-menu[hidden]{display:none!important;}
#pzl .vt-chat-more-menu button{width:100%;min-height:40px!important;padding:8px 10px!important;text-align:left;border:0!important;border-radius:9px!important;background:#15365d!important;color:#eff7ff!important;font-size:12px!important;}
#pzl .vt-chat-community-banner{display:flex;align-items:center;justify-content:space-between;gap:10px;flex:0 0 auto;min-height:82px;margin:12px 13px 10px!important;padding:13px 15px!important;border:1px solid #2388d1!important;border-radius:17px!important;background:radial-gradient(ellipse at 83% 20%,#1a67a9 0%,transparent 42%),linear-gradient(110deg,#10365f,#0c2a51 66%,#07549b)!important;color:#fff!important;text-align:left;box-shadow:inset 0 1px #ffffff22,0 7px 18px #0003;}
#pzl .vt-chat-community-banner span{display:grid;gap:5px;min-width:0;}
#pzl .vt-chat-community-banner b{font-size:17px;font-weight:950;}
#pzl .vt-chat-community-banner small{color:#d8eaff;font-size:12px;line-height:1.35;}
#pzl .vt-chat-community-banner strong{font-size:26px;color:#bde7ff;}
#pzl .vt-chat-filters{display:flex;gap:7px;overflow-x:auto;flex:0 0 auto;padding:3px 13px 11px;scrollbar-width:none;}
#pzl .vt-chat-filters::-webkit-scrollbar{display:none;}
#pzl .vt-chat-filters button{display:flex;align-items:center;justify-content:center;gap:6px;flex:0 0 auto;min-height:40px!important;padding:7px 13px!important;border:1px solid #244a74!important;border-radius:999px!important;background:linear-gradient(145deg,#102c51,#0b2241)!important;color:#d9eaff!important;font-size:12px!important;font-weight:850!important;white-space:nowrap;}
#pzl .vt-chat-filters button[aria-pressed="true"]{background:linear-gradient(100deg,#0874ed,#1268d9)!important;border-color:#348fff!important;color:#fff!important;box-shadow:0 4px 14px #006eff44;}
#pzl .pzl-conv-head{display:none!important;}
#pzl .pzl-conv-search{display:flex!important;align-items:center;gap:9px;flex:0 0 auto;margin:0 13px 9px!important;padding:0 13px!important;min-height:48px!important;border:1px solid #28527e!important;border-radius:999px!important;background:#10294b!important;color:#b6d1ef!important;}
#pzl .pzl-conv-search input{width:100%;min-width:0;height:44px!important;margin:0!important;padding:0!important;border:0!important;outline:0!important;background:transparent!important;color:#fff!important;font-size:14px!important;box-shadow:none!important;}
#pzl .pzl-conv-search input::placeholder{color:#99b5d5!important;}
#pzl #pzlChatConversations{flex:1 1 auto;min-height:0;overflow-y:auto!important;padding:0 11px 86px!important;background:transparent!important;}
#pzl .pzl-conversation-line{display:flex;align-items:center;gap:5px;margin:0!important;padding:8px 2px;border-bottom:1px solid #163859!important;background:transparent!important;}
#pzl .pzl-conversation-line .pzl-conversation{display:flex;align-items:center;gap:12px;min-width:0;min-height:74px!important;padding:8px!important;border:0!important;border-radius:12px!important;background:transparent!important;color:#eff6ff!important;text-align:left;}
#pzl .pzl-conversation-line .pzl-conversation:active{background:#12345b!important;}
#pzl .pzl-conv-avatar{position:relative;display:grid;place-items:center;flex:0 0 54px;width:54px;height:54px;overflow:hidden;border:2px solid #3a8ccc!important;border-radius:50%!important;background:#123b68!important;color:#fff!important;font-size:20px!important;}
#pzl .pzl-conv-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;}
#pzl .pzl-conv-avatar.group img{object-fit:contain;padding:4px;background:#0a2b53;}
#pzl .pzl-conv-avatar i{position:absolute;right:0;bottom:0;width:13px;height:13px;border:2px solid #071a35;border-radius:50%;background:#16d67b;}
#pzl .pzl-conv-copy{display:grid;gap:5px;flex:1;min-width:0;}
#pzl .pzl-conv-copy b{overflow:hidden;color:#f3f8ff!important;font-size:15px!important;font-weight:900!important;text-overflow:ellipsis;white-space:nowrap;}
#pzl .pzl-conv-copy small{display:-webkit-box;overflow:hidden;color:#b5cbe4!important;font-size:12px!important;line-height:1.35;-webkit-line-clamp:2;-webkit-box-orient:vertical;}
#pzl .pzl-conv-meta{display:grid;justify-items:end;gap:7px;flex:0 0 auto;color:#9bb8d9!important;font-size:11px!important;}
#pzl .pzl-conv-meta i{display:grid;place-items:center;min-width:24px;height:24px;padding:0 6px;border-radius:999px;background:#0879f5!important;color:#fff!important;font-style:normal;font-weight:900;}
#pzl .pzl-conv-delete{width:30px;min-width:30px!important;height:34px;min-height:34px!important;padding:0!important;border:0!important;background:transparent!important;color:#7898ba!important;opacity:.55;}
#pzl .pzl-conv-empty{padding:28px 14px!important;text-align:center;color:#aac2df!important;font-size:13px;line-height:1.5;}
#pzl .vt-chat-compose{position:absolute;z-index:12;right:18px;bottom:16px;display:grid;place-items:center;width:58px;height:58px;min-width:58px!important;min-height:58px!important;padding:0!important;border:1px solid #74bcff!important;border-radius:50%!important;background:linear-gradient(145deg,#1387ff,#0759d1)!important;color:#fff!important;font-size:29px!important;box-shadow:0 8px 20px #006eff55;}

/* ---------- Open conversation ---------- */
#pzl #pzlPane-chat .pzl-chat-main{background:linear-gradient(160deg,#061a36,#07172f)!important;}
#pzl #pzlPane-chat .pzl-chat-header{display:flex;align-items:center;gap:9px;min-height:68px;padding:9px 12px!important;background:linear-gradient(105deg,#071d3d,#0b2c54)!important;border-bottom:1px solid #1c5284!important;color:#fff!important;box-shadow:0 5px 16px #0003;}
#pzl .pzl-chat-back{display:inline-grid!important;place-items:center;flex:0 0 35px;width:35px;min-width:35px!important;height:40px;min-height:40px!important;padding:0!important;border:0!important;border-radius:50%!important;background:transparent!important;color:#fff!important;font-size:31px!important;}
#pzl .pzl-chat-header-icon{flex:0 0 43px;width:43px;height:43px;border:1px solid #438bc2!important;border-radius:50%!important;background:#123b69!important;color:#fff!important;overflow:hidden;}
#pzl .pzl-chat-header-icon img{width:100%;height:100%;object-fit:contain;border-radius:50%;}
#pzl .pzl-chat-header-title{display:grid;gap:3px;flex:1;min-width:0;}
#pzl .pzl-chat-header-title b{overflow:hidden;color:#fff!important;font-size:15px!important;font-weight:950!important;text-overflow:ellipsis;white-space:nowrap;}
#pzl .pzl-chat-header-title small{overflow:hidden;color:#b8d3f0!important;font-size:10px!important;text-overflow:ellipsis;white-space:nowrap;}
#pzl .pzl-chat-live{color:#9ed1ff!important;font-size:10px!important;white-space:nowrap;}
#pzl .pzl-chat-header-actions{display:flex;gap:6px;flex:0 0 auto;}
#pzl .pzl-chat-header-actions[hidden]{display:none!important;}
#pzl .pzl-chat-header-call{display:grid;place-items:center;width:39px;height:39px;min-width:39px!important;min-height:39px!important;padding:0!important;border:1px solid #3b6d9d!important;border-radius:50%!important;background:#102f56!important;color:#fff!important;}
#pzl .pzl-chat-header-call svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;}
#pzl .vt-chat-thread-modes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px;flex:0 0 auto;padding:8px 12px;background:#081c38;border-bottom:1px solid #173c64;}
#pzl .vt-chat-thread-modes button{display:flex;align-items:center;justify-content:center;gap:7px;min-width:0;min-height:44px!important;padding:7px 5px!important;border:1px solid #244873!important;border-radius:13px!important;background:#10294a!important;color:#dfedff!important;font-size:12px!important;font-weight:850!important;}
#pzl .vt-chat-thread-modes button.active{background:linear-gradient(100deg,#0877ee,#1269da)!important;border-color:#3295ff!important;color:#fff!important;}
#pzl .vt-chat-announcement{display:flex;align-items:center;gap:10px;flex:0 0 auto;margin:9px 12px!important;padding:10px 12px!important;border:1px solid #2c5784!important;border-radius:13px!important;background:linear-gradient(100deg,#142f54,#102848)!important;color:#f1f7ff!important;font-size:13px!important;font-weight:800!important;}
#pzl .vt-chat-announcement span{flex:1;min-width:0;}
#pzl .vt-chat-announcement button{width:28px;min-width:28px!important;height:28px;min-height:28px!important;padding:0!important;border:0!important;border-radius:50%!important;background:transparent!important;color:#d8eaff!important;font-size:20px!important;}
#pzl .pzl-message-search{display:none!important;}
#pzl #pzlLog{flex:1 1 auto;min-height:0;overflow-y:auto!important;padding:8px 12px 12px!important;background:radial-gradient(ellipse at 85% 10%,#0c2a4b 0%,transparent 37%),linear-gradient(160deg,#061a36,#07152c)!important;color:#eff6ff!important;}
#pzl .pzl-chat-row{gap:8px!important;margin:12px 0!important;align-items:flex-end!important;}
#pzl .pzl-chat-avatar{width:43px!important;height:43px!important;flex:0 0 43px!important;border:2px solid #468ec5!important;border-radius:50%!important;background:#143a63!important;color:#fff!important;overflow:hidden;}
#pzl .pzl-chat-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;}
#pzl .pzl-chat-body{max-width:82%!important;}
#pzl .pzl-chat-sender{margin:0 0 4px 2px!important;color:#78baff!important;font-size:12px!important;font-weight:900!important;}
#pzl .pzl-chat-bubble{padding:10px 13px 7px!important;border:1px solid #2d4e75!important;border-radius:17px 17px 17px 5px!important;background:linear-gradient(145deg,#19385f,#132c4e)!important;color:#f1f7ff!important;box-shadow:0 4px 11px #0002!important;}
#pzl .pzl-chat-row.mine .pzl-chat-bubble{border-color:#1f8dff!important;border-radius:17px 17px 5px 17px!important;background:linear-gradient(135deg,#087ef4,#0759d4)!important;color:#fff!important;}
#pzl .pzl-chat-time{margin-top:5px!important;color:#a9c6e5!important;font-size:10px!important;}
#pzl .pzl-chat-row.mine .pzl-chat-time{color:#d5eaff!important;}
#pzl .pzl-chat-day{color:#9dbbda!important;}
#pzl .pzl-chat-day span{padding:4px 10px!important;border:1px solid #244b73!important;border-radius:999px!important;background:#0d2748!important;color:#b8d1ed!important;}
#pzl .pzl-chat-empty{color:#b5cbe4!important;}
#pzl .pzl-chat-empty b{color:#eff7ff!important;}
#pzl .pzl-message-reactions button,#pzl .pzl-message-actions button{border-color:#31577f!important;background:#102c4e!important;color:#eaf4ff!important;}
#pzl .vt-chat-quick-actions{display:flex;align-items:center;gap:7px;flex:0 0 auto;overflow-x:auto;padding:8px 11px 7px;background:#071a34;border-top:1px solid #173c63;scrollbar-width:none;}
#pzl .vt-chat-quick-actions::-webkit-scrollbar{display:none;}
#pzl .vt-chat-quick-actions button{display:flex;align-items:center;justify-content:center;gap:6px;flex:1 0 auto;min-height:40px!important;padding:7px 11px!important;border:1px solid #244b76!important;border-radius:999px!important;background:linear-gradient(145deg,#112f54,#0d2442)!important;color:#f0f7ff!important;font-size:11px!important;font-weight:850!important;white-space:nowrap;}
#pzl .vt-chat-quick-actions button:active{background:#14549a!important;}
#pzl #pzlForm{gap:7px!important;padding:8px 9px calc(8px + env(safe-area-inset-bottom,0px))!important;background:#07172f!important;border-top:1px solid #173b60!important;}
#pzl #pzlMoreToggle{display:grid!important;place-items:center;flex:0 0 42px!important;width:42px!important;min-width:42px!important;height:42px!important;min-height:42px!important;padding:0!important;border:1px solid #2e5b88!important;border-radius:50%!important;background:#112f54!important;color:#fff!important;}
#pzl #pzlMoreToggle svg,#pzl #pzlMoreToggle .pzl-chat-tool-label{display:none!important;}
#pzl #pzlMoreToggle::before{content:'+';font-size:31px;line-height:1;font-weight:500;}
#pzl #pzlImagePick,#pzl #pzlVoice{display:none!important;}
#pzl #pzlForm .pzl-chat-input-wrap input#pzlText{height:46px!important;min-height:46px!important;padding:10px 45px 10px 14px!important;border:1px solid #2e5580!important;border-radius:999px!important;background:#132b4d!important;color:#fff!important;font-size:14px!important;box-shadow:none!important;}
#pzl #pzlForm .pzl-chat-input-wrap input#pzlText::placeholder{color:#9cb6d6!important;}
#pzl #pzlForm .pzl-chat-emoji-infield{color:#d6eaff!important;}
/* Keep voice recording and emoji selection beside the message input on every screen. */
#pzl #pzlForm #pzlVoice.pzl-chat-voice-adjacent{display:grid!important;place-items:center!important;position:relative!important;flex:0 0 42px!important;width:42px!important;min-width:42px!important;height:42px!important;min-height:42px!important;padding:0!important;border:1px solid #2b8c83!important;border-radius:50%!important;background:linear-gradient(145deg,#e7fbf5,#c9f0e6)!important;color:#087a69!important;box-shadow:0 3px 10px #002c2522!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
#pzl #pzlForm #pzlVoice.pzl-chat-voice-adjacent .pzl-chat-tool-label{display:none!important;}
#pzl #pzlForm #pzlVoice.pzl-chat-voice-adjacent svg{display:block!important;width:21px!important;height:21px!important;fill:none!important;stroke:currentColor!important;stroke-width:1.9!important;stroke-linecap:round!important;stroke-linejoin:round!important;}
#pzl #pzlForm #pzlVoice.pzl-chat-voice-adjacent[data-voice-state="recording"]{background:linear-gradient(145deg,#ffe2df,#ffc9c3)!important;border-color:#e56a5f!important;color:#bd3028!important;box-shadow:0 0 0 4px #ee766622!important;}
#pzl #pzlForm #pzlVoice.pzl-chat-voice-adjacent[data-voice-state="draft"]{background:linear-gradient(145deg,#fff1cf,#ffe2a2)!important;border-color:#d89b30!important;color:#8d5a00!important;}
#pzl #pzlForm #pzlEmojiToggle.pzl-chat-emoji-adjacent{display:grid!important;place-items:center!important;position:relative!important;inset:auto!important;transform:none!important;flex:0 0 42px!important;width:42px!important;min-width:42px!important;height:42px!important;min-height:42px!important;margin:0!important;padding:0!important;border:1px solid #2e5b88!important;border-radius:50%!important;background:#102d50!important;color:#e1efff!important;line-height:1!important;}
#pzl #pzlForm #pzlEmojiToggle.pzl-chat-emoji-adjacent svg{display:block!important;width:22px!important;height:22px!important;fill:none!important;stroke:currentColor!important;stroke-width:1.9!important;stroke-linecap:round!important;stroke-linejoin:round!important;}
#pzl #pzlForm .pzl-chat-input-wrap{flex:1 1 auto!important;min-width:0!important;}
#pzl #pzlForm .pzl-chat-input-wrap input#pzlText{padding-left:14px!important;padding-right:13px!important;}
#pzl #pzlForm .pzl-chat-send{flex:0 0 46px!important;width:46px!important;min-width:46px!important;height:46px!important;min-height:46px!important;border:1px solid #3ca0ff!important;border-radius:50%!important;background:linear-gradient(140deg,#178bff,#075ddc)!important;color:#fff!important;box-shadow:0 4px 12px #006eff45!important;}
#pzl .pzl-composer-more-menu{left:8px!important;bottom:calc(100% + 8px)!important;border-color:#31577e!important;background:#0c2444!important;}
#pzl .pzl-composer-more-menu button{background:#15365c!important;color:#f0f7ff!important;}
#pzl .pzl-sticker-picker,#pzl .pzl-emoji-picker{background:#0b2240!important;border-color:#31577e!important;color:#fff!important;}

/* ---------- Five-destination navigation matching the Vân Trì app reference ---------- */
#pzl.chat-mobile-mode{height:100vh!important;max-height:100vh!important;min-height:0!important;padding-top:env(safe-area-inset-top,0px)!important;padding-bottom:0!important;overflow:hidden!important;gap:0!important;}
#pzl.chat-mobile-mode>header,#pzl.chat-mobile-mode>#pzlLobbyStatus{display:none!important;}
#pzl.chat-mobile-mode>main{order:1!important;display:flex!important;flex:1 1 0!important;width:100%!important;height:0!important;min-height:0!important;max-height:none!important;padding:0!important;margin:0!important;overflow:hidden!important;}
#pzl.chat-mobile-mode>nav:not(.vt-chat-bottom-nav),#pzl.chat-mobile-mode>#vtNav{display:none!important;}
#pzl.chat-mobile-mode>.vt-chat-bottom-nav{position:fixed!important;z-index:95!important;left:0!important;right:0!important;bottom:0!important;display:grid!important;grid-template-columns:repeat(5,minmax(0,1fr))!important;align-items:end!important;gap:3px!important;width:100%!important;max-width:none!important;min-height:88px!important;margin:0!important;padding:9px 9px calc(10px + env(safe-area-inset-bottom,0px))!important;border-top:1px solid #2b5f9d!important;border-bottom:0!important;border-radius:20px 20px 0 0!important;background:linear-gradient(180deg,rgba(8,34,68,.97),rgba(4,17,39,.99))!important;box-shadow:0 -8px 25px #0006!important;backdrop-filter:blur(14px);}
#pzl.chat-mobile-mode>.vt-chat-bottom-nav button{display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:5px!important;min-width:0!important;min-height:59px!important;padding:4px 2px!important;border:0!important;border-radius:12px!important;background:transparent!important;color:#d6e5f8!important;font-size:10px!important;font-weight:750!important;white-space:normal!important;}
#pzl.chat-mobile-mode>.vt-chat-bottom-nav .vt-chat-nav-icon{display:grid;place-items:center;width:27px;height:27px;color:#dcecff;}
#pzl.chat-mobile-mode>.vt-chat-bottom-nav .vt-chat-nav-icon svg{width:26px;height:26px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;}
#pzl.chat-mobile-mode>.vt-chat-bottom-nav button.is-active{color:#ffc32f!important;}
#pzl.chat-mobile-mode>.vt-chat-bottom-nav button[data-vt-chat-nav="chat"]{transform:translateY(-10px);gap:4px;color:#ffbd2c!important;font-size:10px!important;font-weight:950!important;}
#pzl.chat-mobile-mode>.vt-chat-bottom-nav button[data-vt-chat-nav="chat"] .vt-chat-nav-icon{width:58px;height:58px;margin-bottom:-2px;border:4px solid #0e3972;border-radius:50%;background:linear-gradient(145deg,#ffcf45,#f28b05);color:#fff;box-shadow:0 0 0 2px #2e79cc,0 7px 16px #0006;}
#pzl.chat-mobile-mode>.vt-chat-bottom-nav button[data-vt-chat-nav="chat"] .vt-chat-nav-icon svg{width:31px;height:31px;stroke-width:2.1;}
body.vt-chat-screen-active #pzHomeBottomNav{display:none!important;}
/* When the personal profile is open, show its own five-item dock and keep the
   underlying chat dock from competing with it. The profile dock is restored
   automatically when .vt-profile-open is removed by closeProfile(). */
body.vt-profile-open.vt-profile-own #pzl>.vt-chat-bottom-nav{display:none!important;visibility:hidden!important;pointer-events:none!important;}
body.vt-profile-open:not(.vt-profile-own) #pzl>.vt-chat-bottom-nav{display:grid!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;z-index:10090!important;}
body.vt-profile-open #pzl #vtProfile.vt-personal-profile-screen{display:block!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;}
body.vt-profile-open.vt-profile-own #pzl #vtProfile .vt-personal-bottom-nav{position:fixed!important;left:50%!important;right:auto!important;bottom:calc(5px + env(safe-area-inset-bottom,0px))!important;display:flex!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important;z-index:10090!important;}
#pzl.chat-mobile-mode .vt-chat-compose{bottom:calc(102px + env(safe-area-inset-bottom,0px))!important;}
#pzl.chat-mobile-mode #pzlChatConversations{padding-bottom:calc(132px + env(safe-area-inset-bottom,0px))!important;}
#pzl.chat-mobile-mode #pzlPane-chat{display:flex!important;flex:1 1 auto!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;padding:0!important;margin:0!important;border:0!important;overflow:hidden!important;}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger{height:100%!important;min-height:0!important;overflow:hidden!important;}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-conversations{display:flex!important;flex-direction:column!important;min-height:0!important;max-height:none!important;padding:0!important;}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger:not(.thread-open) .pzl-conversations{display:flex!important;flex:1 1 100%!important;width:100%!important;}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger:not(.thread-open) .pzl-chat-main{display:none!important;}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger.thread-open .pzl-conversations{display:none!important;}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger.thread-open .pzl-chat-main{display:flex!important;flex:1 1 100%!important;width:100%!important;min-height:0!important;}
#pzl.chat-mobile-mode #pzlPane-chat .pzl-chat-main{height:100%!important;min-height:0!important;}
#pzl.chat-mobile-mode #pzlPane-chat #pzlLog{flex:1 1 auto!important;min-height:0!important;}
#pzl.chat-mobile-mode .vt-chat-list-header{padding-top:9px;}
#pzl.chat-mobile-mode .vt-chat-compose{bottom:12px;}
@media(min-width:641px){
 #pzl #pzlPane-chat .pzl-conversations{max-width:390px!important;flex:0 0 390px!important;}
 #pzl #pzlPane-chat .pzl-chat-main{flex:1 1 auto!important;}
 #pzl .vt-chat-list-header{padding-top:14px;}
 #pzl .vt-chat-community-banner{min-height:92px;}
}
@media(max-width:640px){
 #pzl.chat-mobile-mode .vt-chat-list-header{min-height:78px;}
 #pzl.chat-mobile-mode .vt-chat-list-logo{width:48px;height:48px;flex-basis:48px;}
 #pzl.chat-mobile-mode .vt-chat-list-brand b{font-size:17px;}
 #pzl.chat-mobile-mode .vt-chat-list-actions button{width:38px;height:38px;min-width:38px!important;min-height:38px!important;}
 #pzl.chat-mobile-mode .vt-chat-community-banner{min-height:72px;margin:9px 10px 8px!important;padding:10px 12px!important;}
 #pzl.chat-mobile-mode .vt-chat-community-banner b{font-size:15px;}
 #pzl.chat-mobile-mode .vt-chat-community-banner small{font-size:11px;}
 #pzl.chat-mobile-mode .vt-chat-filters{gap:6px;padding-inline:10px;padding-bottom:8px;}
 #pzl.chat-mobile-mode .vt-chat-filters button{min-height:37px!important;padding:6px 11px!important;font-size:11px!important;}
 #pzl.chat-mobile-mode .pzl-conv-search{min-height:44px!important;margin:0 10px 5px!important;}
 #pzl.chat-mobile-mode .pzl-conv-search input{height:40px!important;font-size:16px!important;}
 #pzl.chat-mobile-mode #pzlChatConversations{padding:0 9px 78px!important;}
 #pzl.chat-mobile-mode .pzl-conversation-line .pzl-conversation{min-height:68px!important;gap:10px;padding:7px!important;}
 #pzl.chat-mobile-mode .pzl-conv-avatar{width:49px;height:49px;flex-basis:49px;}
 #pzl.chat-mobile-mode .pzl-conv-copy b{font-size:14px!important;}
 #pzl.chat-mobile-mode .pzl-conv-copy small{font-size:11px!important;}
 #pzl.chat-mobile-mode .vt-chat-compose{right:15px;bottom:12px;width:54px;height:54px;min-width:54px!important;min-height:54px!important;}
 #pzl.chat-mobile-mode #pzlPane-chat .pzl-chat-header{min-height:61px;padding:7px 8px!important;}
 #pzl.chat-mobile-mode .pzl-chat-header-icon{width:39px;height:39px;flex-basis:39px;}
 #pzl.chat-mobile-mode .pzl-chat-header-title b{font-size:13px!important;}
 #pzl.chat-mobile-mode .pzl-chat-header-title small{font-size:9px!important;}
 #pzl.chat-mobile-mode .pzl-chat-live{display:none;}
 #pzl.chat-mobile-mode .pzl-chat-header-call{width:36px;height:36px;min-width:36px!important;min-height:36px!important;}
 #pzl.chat-mobile-mode .vt-chat-thread-modes{padding:7px 8px;gap:5px;}
 #pzl.chat-mobile-mode .vt-chat-thread-modes button{min-height:40px!important;font-size:11px!important;}
 #pzl.chat-mobile-mode .vt-chat-announcement{margin:7px 8px!important;padding:8px 10px!important;font-size:11px!important;}
 #pzl.chat-mobile-mode #pzlLog{padding:6px 8px 8px!important;}
 #pzl.chat-mobile-mode .pzl-chat-body{max-width:85%!important;}
 #pzl.chat-mobile-mode .pzl-chat-bubble{font-size:13px!important;}
 #pzl.chat-mobile-mode .vt-chat-quick-actions{gap:6px;padding:7px 8px 6px;}
 #pzl.chat-mobile-mode .vt-chat-quick-actions button{min-height:36px!important;padding:6px 10px!important;font-size:10px!important;}
 #pzl.chat-mobile-mode #pzlForm{padding:7px 8px calc(7px + env(safe-area-inset-bottom,0px))!important;}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-input-wrap input#pzlText{height:43px!important;min-height:43px!important;font-size:16px!important;}
 #pzl.chat-mobile-mode #pzlMoreToggle{width:40px!important;min-width:40px!important;flex-basis:40px!important;height:40px!important;min-height:40px!important;}
 #pzl.chat-mobile-mode #pzlForm .pzl-chat-send{width:40px!important;min-width:40px!important;flex-basis:40px!important;height:42px!important;min-height:42px!important;}
 #pzl.chat-mobile-mode #pzlForm #pzlVoice.pzl-chat-voice-adjacent,
 #pzl.chat-mobile-mode #pzlForm #pzlEmojiToggle.pzl-chat-emoji-adjacent{width:38px!important;min-width:38px!important;flex-basis:38px!important;height:40px!important;min-height:40px!important;}
 #pzl.chat-mobile-mode #pzlForm #pzlVoice.pzl-chat-voice-adjacent svg,
 #pzl.chat-mobile-mode #pzlForm #pzlEmojiToggle.pzl-chat-emoji-adjacent svg{width:20px!important;height:20px!important;}
 #pzl.chat-mobile-mode #pzlForm #pzlMoreToggle{width:36px!important;min-width:36px!important;flex-basis:36px!important;height:40px!important;min-height:40px!important;}
}

/* ---------- Audio / video call layouts ---------- */
#pzl.pzl-call-mode{background:radial-gradient(ellipse at 50% -10%,#123e70,#071a34 50%,#041126)!important;color:#f3f8ff!important;}
#pzl.pzl-call-mode main{width:100%!important;max-width:none!important;padding:0!important;}
#pzl.pzl-call-mode #pzlPane-call{background:linear-gradient(160deg,#071b37,#061329)!important;border:0!important;border-radius:0!important;}
#pzl.pzl-call-mode .pzl-meet-head{position:relative;z-index:4;min-height:72px;padding:calc(10px + env(safe-area-inset-top,0px)) 15px 10px!important;background:linear-gradient(105deg,#071e3e,#0c315b)!important;border-bottom:1px solid #275887!important;}
#pzl.pzl-call-mode .pzl-meet-head b{color:#fff!important;font-size:16px!important;}
#pzl.pzl-call-mode .pzl-meet-head small{color:#b8d3ef!important;font-size:11px!important;}
#pzl.pzl-call-mode #pzlCallElapsed{display:inline-flex;align-items:center;min-width:50px;margin-top:5px;color:#c5ddfa;font-size:12px;font-variant-numeric:tabular-nums;}
#pzl.pzl-call-mode #pzlCallElapsed[hidden]{display:none!important;}
#pzl.pzl-call-mode .pzl-meet-count{background:#12385f!important;border:1px solid #2d679c!important;color:#dcecff!important;}
#pzl.pzl-call-mode .pzl-meet-minimize{background:#14375f!important;border:1px solid #3b74a9!important;color:#fff!important;}
#pzl.pzl-call-mode .pzl-meet-stage{flex:1 1 auto;min-height:0;padding:12px!important;background:radial-gradient(ellipse at 50% 0%,#12335b 0%,#071a34 67%)!important;overflow:auto!important;}
#pzl.pzl-call-mode #pzlVideos{width:100%;max-width:1200px;margin:auto;}
#pzl.pzl-call-mode #pzlCallBar{position:relative;z-index:5;padding:12px 10px calc(14px + env(safe-area-inset-bottom,0px))!important;border-top:1px solid #254a72!important;background:linear-gradient(180deg,#0c2444,#06152b)!important;}
#pzl.pzl-call-mode .pzl-meet-controls{display:flex;align-items:center;justify-content:center;gap:clamp(9px,3vw,24px);flex-wrap:nowrap;}
#pzl.pzl-call-mode .pzl-meet-control,#pzl.pzl-call-mode .pzl-meet-end{display:flex;align-items:center;justify-content:center;flex-direction:column;gap:6px;width:65px;min-width:58px!important;height:72px;min-height:72px!important;padding:8px 4px!important;border:1px solid #37618d!important;border-radius:18px!important;background:linear-gradient(145deg,#183a62,#102948)!important;color:#f4f8ff!important;box-shadow:0 5px 14px #0003;}
#pzl.pzl-call-mode .pzl-meet-control span,#pzl.pzl-call-mode .pzl-meet-end span{font-size:23px;line-height:1;}
#pzl.pzl-call-mode .pzl-meet-control small,#pzl.pzl-call-mode .pzl-meet-end small{color:#d4e6fa!important;font-size:10px!important;font-weight:850;}
#pzl.pzl-call-mode .pzl-meet-control.active{background:linear-gradient(145deg,#145a5a,#10434e)!important;border-color:#23b6a0!important;}
#pzl.pzl-call-mode .pzl-meet-control.off{background:linear-gradient(145deg,#533447,#34273e)!important;border-color:#9c5872!important;}
#pzl.pzl-call-mode .pzl-meet-end{background:linear-gradient(145deg,#f04444,#c91f39)!important;border-color:#ff6d70!important;border-radius:50%!important;width:70px;min-width:64px!important;}
#pzl.pzl-call-mode .pzl-meet-end small{color:#fff!important;}
#pzl .pzl-call-more-menu{position:absolute;z-index:20;left:50%;bottom:calc(100% + 8px);transform:translateX(-50%);padding:8px;border:1px solid #3b6895;border-radius:14px;background:#0b2443;box-shadow:0 12px 28px #0008;}
#pzl .pzl-call-more-menu button{min-height:42px!important;border:0!important;background:#16406c!important;color:#fff!important;white-space:nowrap;}
#pzl .pzl-call-more-menu[hidden]{display:none!important;}
/* One-to-one video uses portrait video as the canvas and self-view as a floating card. */
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-direct-call-mode #pzlVideos.pzl-meet-one-to-one{position:relative!important;display:block!important;width:100%!important;height:100%!important;min-height:0!important;max-width:none!important;}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-direct-call-mode #pzlVideos.pzl-meet-one-to-one figure.pzl-meet-tile:not(#pzlVid-me){position:absolute;inset:0;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;aspect-ratio:auto!important;border:0!important;border-radius:0!important;}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-direct-call-mode #pzlVideos.pzl-meet-one-to-one #pzlVid-me{position:absolute;z-index:8;top:12px;right:12px;width:clamp(96px,27vw,142px)!important;height:auto!important;min-height:0!important;aspect-ratio:3/4!important;border:2px solid #8dcaff!important;border-radius:16px!important;box-shadow:0 8px 22px #0009;}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-direct-call-mode #pzlVideos.pzl-meet-one-to-one #pzlVid-me video{border-radius:14px;}
/* Group video uses compact participant tiles, three columns on phones. */
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-one-to-one{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;align-content:start!important;align-items:stretch!important;gap:8px!important;width:100%!important;max-width:none!important;min-height:0!important;}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-one-to-one figure.pzl-meet-tile{position:relative!important;inset:auto!important;grid-column:auto!important;width:100%!important;height:auto!important;min-width:0!important;min-height:clamp(112px,19vh,170px)!important;max-height:none!important;aspect-ratio:4/5!important;border:1px solid #315b85!important;border-radius:13px!important;}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call{display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;align-content:start!important;align-items:stretch!important;gap:8px!important;width:100%!important;max-width:none!important;min-height:0!important;}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call figure.pzl-meet-tile{width:100%!important;min-width:0!important;min-height:clamp(112px,19vh,170px)!important;max-height:none!important;aspect-ratio:4/5!important;border:1px solid #315b85!important;border-radius:13px!important;background:#0d2b4e!important;}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call .pzl-meet-overlay{padding:24px 6px 7px;background:linear-gradient(transparent,#000c);}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call .pzl-meet-name{font-size:10px!important;}
#pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call .pzl-meet-badges{font-size:8px!important;}
/* Voice calls show the participant avatar and status without a blank video grid. */
#pzl.pzl-call-mode.pzl-audio-call-mode #pzlVideos{display:grid!important;grid-template-columns:repeat(auto-fit,minmax(105px,1fr))!important;align-content:center!important;justify-items:center!important;gap:12px!important;width:100%!important;min-height:0!important;}
#pzl.pzl-call-mode.pzl-audio-call-mode #pzlVideos figure.pzl-meet-tile{width:100%!important;min-width:0!important;min-height:150px!important;max-height:none!important;aspect-ratio:1/1!important;border:1px solid #2f5d89!important;border-radius:18px!important;background:linear-gradient(145deg,#12375f,#0b2342)!important;}
#pzl.pzl-call-mode.pzl-audio-call-mode #pzlVideos figure.pzl-meet-tile video{display:none!important;}
#pzl.pzl-call-mode.pzl-audio-call-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-avatar{inset:16% 16% 27%;border:3px solid #5da6de;border-radius:50%;background:linear-gradient(145deg,#4b7ca8,#17375d);font-size:38px!important;}
#pzl.pzl-call-mode.pzl-audio-call-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-avatar img{width:100%;height:100%;object-fit:cover;border-radius:50%;}
#pzl.pzl-call-mode.pzl-audio-call-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-overlay{padding:12px 8px 9px;background:linear-gradient(transparent,#000b);justify-content:center;}
#pzl.pzl-call-mode.pzl-audio-call-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-name{font-size:13px!important;}
#pzl.pzl-call-mode.pzl-audio-call-mode.pzl-direct-call-mode #pzlVideos{display:flex!important;justify-content:center!important;}
#pzl.pzl-call-mode.pzl-audio-call-mode.pzl-direct-call-mode #pzlVideos #pzlVid-me{display:none!important;}
#pzl.pzl-call-mode.pzl-audio-call-mode.pzl-direct-call-mode #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me){width:min(86vw,390px)!important;min-height:min(48vh,390px)!important;aspect-ratio:1/1!important;}
#pzl.pzl-call-mode.pzl-audio-call-mode.pzl-direct-call-mode #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me) .pzl-meet-avatar{inset:22% 22% 31%;}
#pzl.pzl-call-mode.pzl-audio-call-mode.pzl-direct-call-mode #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me)::after{content:'▁ ▃ ▅ ▇ ▅ ▃ ▁';position:absolute;left:0;right:0;bottom:21%;color:#79c9ff;text-align:center;letter-spacing:5px;font-size:21px;text-shadow:0 0 10px #49a9ff;animation:vt-audio-wave 1.3s ease-in-out infinite;}
@keyframes vt-audio-wave{0%,100%{opacity:.55;transform:scaleX(.85)}50%{opacity:1;transform:scaleX(1)}}
#pzl.pzl-call-mode .pzl-meet-prejoin{background:#0b2442!important;border-top:1px solid #28527e!important;color:#fff!important;}
#pzl.pzl-call-mode .pzl-meet-prejoin p{color:#b7cde6!important;}
#pzl.pzl-call-mode .pzl-meet-join{background:linear-gradient(100deg,#0879f3,#075ed4)!important;border:1px solid #57aaff!important;}
#pzl.pzl-call-mode .pzl-meet-join.secondary{background:#15395f!important;border:1px solid #345f8a!important;}
@media(max-width:640px){
 #pzl.pzl-call-mode .pzl-meet-stage{padding:8px!important;}
 #pzl.pzl-call-mode .pzl-meet-controls{gap:clamp(5px,2vw,12px)!important;}
 #pzl.pzl-call-mode .pzl-meet-control{width:58px;min-width:50px!important;height:66px;min-height:66px!important;border-radius:50%!important;}
 #pzl.pzl-call-mode .pzl-meet-end{width:62px;min-width:56px!important;height:66px;min-height:66px!important;}
 #pzl.pzl-call-mode .pzl-meet-control span,#pzl.pzl-call-mode .pzl-meet-end span{font-size:21px;}
 #pzl.pzl-call-mode .pzl-meet-control small,#pzl.pzl-call-mode .pzl-meet-end small{font-size:9px!important;}
 #pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-one-to-one{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:6px!important;}
 #pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-one-to-one figure.pzl-meet-tile{min-height:clamp(105px,17vh,150px)!important;border-radius:11px!important;}
 #pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call{grid-template-columns:repeat(3,minmax(0,1fr))!important;gap:6px!important;}
 #pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call figure.pzl-meet-tile{min-height:clamp(105px,17vh,150px)!important;border-radius:11px!important;}
 #pzl.pzl-call-mode.pzl-video-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call .pzl-meet-name{font-size:9px!important;}
}
@media(prefers-reduced-motion:reduce){#pzl.pzl-call-mode.pzl-audio-call-mode #pzlVideos figure::after{animation:none!important;}}

/* Final mobile composer safe-area alignment and frameless sent-video rendering. */
#pzl .pzl-chat-row[data-message-kind="video"] .pzl-chat-bubble{
  padding:0!important;border:0!important;border-radius:0!important;background:transparent!important;
  box-shadow:none!important;overflow:visible!important;
}
#pzl .pzl-chat-row[data-message-kind="video"] .pzl-chat-video{
  display:block!important;width:min(100%,360px)!important;max-width:100%!important;max-height:360px!important;
  aspect-ratio:16/9!important;object-fit:contain!important;background:#050d1d!important;
  border:0!important;border-radius:12px!important;outline:0!important;box-shadow:none!important;margin:0!important;
}
#pzl .pzl-chat-row[data-message-kind="video"] .pzl-chat-time{margin-top:5px!important;padding:0 4px!important;text-align:right!important;}
@media(max-width:1024px){
  #pzl.chat-mobile-mode #pzlPane-chat .pzl-chat-main{
    display:flex!important;flex-direction:column!important;width:100%!important;height:100%!important;
    min-height:0!important;max-height:100%!important;overflow:hidden!important;
  }
  #pzl.chat-mobile-mode #pzlPane-chat #pzlLog{
    flex:1 1 0!important;min-height:0!important;overflow-y:auto!important;scroll-padding-bottom:12px!important;
  }
  #pzl.chat-mobile-mode #pzlPane-chat #pzlForm{
    position:relative!important;inset:auto!important;flex:0 0 auto!important;width:100%!important;
    min-height:58px!important;margin:0!important;box-sizing:border-box!important;
    padding:8px 10px calc(8px + env(safe-area-inset-bottom,0px))!important;
    padding-bottom:max(8px,calc(env(safe-area-inset-bottom,0px) + 8px))!important;
  }
}

/* ---------- Conversation list reference layout ---------- */
#pzl .vt-chat-bottom-nav{display:none!important;}
#pzl .vt-chat-list-header{gap:12px;min-height:104px;padding:calc(10px + env(safe-area-inset-top,0px)) 15px 13px;background:linear-gradient(110deg,#041936 0%,#062b56 68%,#041a39 100%);}
#pzl .vt-chat-list-logo{box-sizing:content-box;width:66px;height:76px;flex:0 0 66px;padding-right:13px;border-right:1px solid #4c86c0;}
#pzl .vt-chat-list-logo svg{width:62px;height:72px;}
#pzl .vt-chat-list-brand{padding-left:1px;gap:5px;}
#pzl .vt-chat-list-brand b{font-size:clamp(18px,4.6vw,23px);letter-spacing:-.03em;}
#pzl .vt-chat-list-brand small{font-size:12px;}
#pzl .vt-chat-online{font-size:12px!important;}
#pzl .vt-chat-list-actions{gap:7px;}
#pzl .vt-chat-list-actions button{width:39px;height:39px;min-width:39px!important;min-height:39px!important;border-color:#3b6d9e!important;background:#0c2b53!important;font-size:19px!important;}
#pzl .vt-chat-list-actions button svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;}
#pzl .vt-chat-community-banner{position:relative;overflow:hidden;min-height:76px;margin:12px 12px 11px!important;padding:12px 16px!important;border:1.5px solid #2e98e2!important;border-radius:17px!important;background:linear-gradient(90deg,rgba(5,34,72,.92),rgba(6,42,87,.55)),url('/assets/images/vantri-poster-court-background.webp') center 54%/cover no-repeat!important;}
#pzl .vt-chat-community-banner::after{content:none!important;}
#pzl .vt-chat-community-art{position:absolute;right:46px;bottom:-15px;z-index:1;width:83px;height:83px;pointer-events:none;transform:rotate(-13deg);filter:drop-shadow(0 4px 5px #001a36);}
#pzl .vt-chat-community-art svg{display:block;width:100%;height:100%;}
#pzl .vt-chat-community-banner>strong{display:grid;place-items:center;width:22px;height:30px;font-size:0!important;}
#pzl .vt-chat-community-banner>strong svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round;}
#pzl .vt-chat-community-banner span{position:relative;z-index:1;gap:5px;}
#pzl .vt-chat-community-banner b{font-size:19px;}
#pzl .vt-chat-community-banner small{font-size:13px;}
#pzl .vt-chat-community-banner strong{position:relative;z-index:1;font-size:31px;}
#pzl .vt-chat-filters{gap:7px;padding:3px 12px 11px;}
#pzl .vt-chat-filters button{min-height:42px!important;padding:7px 14px!important;font-size:13px!important;}
#pzl .vt-chat-search-row{display:flex;align-items:stretch;gap:9px;flex:0 0 auto;margin:0 12px 10px;}
#pzl .vt-chat-search-row .pzl-conv-search{flex:1 1 auto;min-width:0;margin:0!important;padding:0 13px!important;}
#pzl .vt-chat-filter-toggle{display:grid;place-items:center;flex:0 0 48px;width:48px;min-width:48px!important;height:48px;min-height:48px!important;padding:0!important;border:1px solid #2b5686!important;border-radius:50%!important;background:linear-gradient(145deg,#112f58,#0b2343)!important;color:#eaf4ff!important;}
#pzl .vt-chat-filter-toggle svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;}
#pzl .vt-chat-thread-modes button svg,#pzl .vt-chat-quick-actions button svg,#pzl .vt-chat-announcement span svg,#pzl [data-vt-trigger-voice] svg{width:17px;height:17px;vertical-align:middle;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;}
#pzl .vt-chat-filters[hidden]{display:none!important;}
#pzl .pzl-conversation-line{padding:7px 2px;border-bottom:1px solid #173859!important;}
#pzl .pzl-conversation-line .pzl-conversation{min-height:79px!important;gap:13px;padding:8px!important;}
#pzl .pzl-conv-avatar{width:58px;height:58px;flex-basis:58px;border:2px solid #45a7df!important;}
#pzl .pzl-conv-avatar.group img{object-fit:cover;padding:0;background:#0a2b53;}
#pzl .pzl-conv-avatar i:not(.online){display:none!important;}
#pzl .pzl-conv-avatar i.online{display:block!important;}
#pzl .pzl-conv-copy{gap:6px;}
#pzl .pzl-conv-copy b{font-size:16px!important;}
#pzl .pzl-conv-copy small{font-size:13px!important;line-height:1.38;}
#pzl .pzl-conv-meta{font-size:12px!important;}
#pzl .pzl-conv-meta i{min-width:26px;height:26px;font-size:13px;}
#pzl .pzl-conv-delete{opacity:0;transition:opacity .15s ease;}
#pzl .pzl-conversation-line:hover .pzl-conv-delete,#pzl .pzl-conversation-line:focus-within .pzl-conv-delete{opacity:.8;}
#pzl .pzl-conversation-line[data-chat-kind="group"]{margin:3px 1px 9px!important;padding:4px!important;border:1px solid #0879ed!important;border-radius:17px!important;background:linear-gradient(100deg,#0c3972,#0b2d5d)!important;box-shadow:inset 0 1px #ffffff16,0 5px 15px #0003;}
#pzl .pzl-conversation-line[data-chat-kind="group"] .pzl-conversation{min-height:78px!important;border-radius:13px!important;}
#pzl .vt-chat-compose{right:22px;bottom:calc(101px + env(safe-area-inset-bottom,0px));width:58px;height:58px;min-width:58px!important;min-height:58px!important;}
@media(max-width:640px){
 #pzl.chat-mobile-mode .vt-chat-list-header{min-height:110px;padding:calc(8px + env(safe-area-inset-top,0px)) 12px 11px;gap:10px;}
 #pzl.chat-mobile-mode .vt-chat-list-logo{width:57px;height:70px;flex-basis:57px;padding-right:10px;}
 #pzl.chat-mobile-mode .vt-chat-list-logo svg{width:54px;height:66px;}
 #pzl.chat-mobile-mode .vt-chat-list-brand b{font-size:18px;}
 #pzl.chat-mobile-mode .vt-chat-list-brand small{font-size:11px;}
 #pzl.chat-mobile-mode .vt-chat-online{font-size:11px!important;}
 #pzl.chat-mobile-mode .vt-chat-list-actions{gap:5px;}
 #pzl.chat-mobile-mode .vt-chat-list-actions button{width:35px;height:35px;min-width:35px!important;min-height:35px!important;}
 #pzl.chat-mobile-mode .vt-chat-community-banner{min-height:76px;margin:10px 10px 9px!important;padding:10px 13px!important;}
 #pzl.chat-mobile-mode .vt-chat-community-banner b{font-size:16px;}
 #pzl.chat-mobile-mode .vt-chat-community-banner small{font-size:11px;}
 #pzl.chat-mobile-mode .vt-chat-community-art{right:37px;width:75px;height:75px;}
 #pzl.chat-mobile-mode .vt-chat-filters{gap:6px;padding:3px 10px 9px;}
 #pzl.chat-mobile-mode .vt-chat-filters button{min-height:38px!important;padding:6px 12px!important;font-size:12px!important;}
 #pzl.chat-mobile-mode .vt-chat-search-row{gap:8px;margin:0 10px 8px;}
 #pzl.chat-mobile-mode .vt-chat-search-row .pzl-conv-search{min-height:44px!important;}
 #pzl.chat-mobile-mode .vt-chat-filter-toggle{flex-basis:44px;width:44px;min-width:44px!important;height:44px;min-height:44px!important;}
 #pzl.chat-mobile-mode #pzlChatConversations{padding:0 8px calc(126px + env(safe-area-inset-bottom,0px))!important;}
 #pzl.chat-mobile-mode .pzl-conversation-line .pzl-conversation{min-height:73px!important;gap:10px;padding:7px!important;}
 #pzl.chat-mobile-mode .pzl-conv-avatar{width:53px;height:53px;flex-basis:53px;}
 #pzl.chat-mobile-mode .pzl-conv-copy b{font-size:14px!important;}
 #pzl.chat-mobile-mode .pzl-conv-copy small{font-size:12px!important;}
 #pzl.chat-mobile-mode>.vt-chat-bottom-nav{min-height:83px!important;padding:7px 6px calc(8px + env(safe-area-inset-bottom,0px))!important;}
 #pzl.chat-mobile-mode>.vt-chat-bottom-nav button{min-height:55px!important;font-size:9px!important;}
 #pzl.chat-mobile-mode>.vt-chat-bottom-nav .vt-chat-nav-icon{width:25px;height:25px;}
 #pzl.chat-mobile-mode>.vt-chat-bottom-nav .vt-chat-nav-icon svg{width:24px;height:24px;}
 #pzl.chat-mobile-mode>.vt-chat-bottom-nav button[data-vt-chat-nav="chat"]{transform:translateY(-9px);font-size:9px!important;}
 #pzl.chat-mobile-mode>.vt-chat-bottom-nav button[data-vt-chat-nav="chat"] .vt-chat-nav-icon{width:53px;height:53px;}
 #pzl.chat-mobile-mode .vt-chat-compose{right:15px;bottom:calc(97px + env(safe-area-inset-bottom,0px));width:54px;height:54px;min-width:54px!important;min-height:54px!important;}
}
/* Final mobile chat-header correction: safe-area is applied by the header only,
   not again by the outer shell. This removes the doubled blank band above it. */
@media(max-width:1024px){
 #pzl.chat-mobile-mode{padding-top:0!important;}
 #pzl.chat-mobile-mode .vt-chat-list-header{
   min-height:0!important;height:auto!important;box-sizing:border-box!important;
   padding:calc(4px + env(safe-area-inset-top,0px)) 10px 7px!important;
   gap:8px!important;align-items:center!important;
 }
 #pzl.chat-mobile-mode .vt-chat-list-logo{
   display:grid!important;place-items:center!important;box-sizing:border-box!important;
   width:52px!important;height:52px!important;flex:0 0 52px!important;
   padding-right:7px!important;border-right:1px solid #4c86c0!important;
 }
 #pzl.chat-mobile-mode .vt-chat-list-logo img{
   display:block!important;width:100%!important;height:100%!important;object-fit:contain!important;
 }
 #pzl.chat-mobile-mode .vt-chat-list-brand{flex:1 1 auto!important;min-width:0!important;gap:3px!important;}
 #pzl.chat-mobile-mode .vt-chat-list-brand b{font-size:clamp(15px,4.2vw,18px)!important;line-height:1.15!important;}
 #pzl.chat-mobile-mode .vt-chat-list-brand small{font-size:10px!important;line-height:1.25!important;}
 #pzl.chat-mobile-mode .vt-chat-online{font-size:10px!important;}
 #pzl.chat-mobile-mode .vt-chat-list-actions{flex:0 0 auto!important;gap:4px!important;}
 #pzl.chat-mobile-mode .vt-chat-list-actions button{width:34px!important;height:34px!important;min-width:34px!important;min-height:34px!important;}
}
/* The conversation header alone receives the top safe-area inset.
   Keep the composer and bottom navigation exactly where they already are. */
@media(max-width:1024px){
 #pzl.chat-mobile-mode #pzlPane-chat .pzl-messenger.thread-open .pzl-chat-header{
   box-sizing:border-box!important;
   min-height:calc(61px + env(safe-area-inset-top,0px))!important;
   padding:calc(7px + env(safe-area-inset-top,0px)) 8px 7px!important;
   flex:0 0 auto!important;
 }
}
#pzl #vtNav [data-nav="game"].sel{
 color:#ffbd42!important;background:rgba(255,189,66,.12)!important;
 border-color:rgba(255,189,66,.22)!important;box-shadow:inset 0 0 0 1px rgba(255,189,66,.08)!important;
}
#pzl #vtNav [data-nav="game"].sel i{filter:drop-shadow(0 0 5px rgba(255,189,66,.32));}
/* Floating chat is a contained window, not the full-screen chat route. */
html body #pzl.pzl-chat-floating-shell>.vt-chat-bottom-nav{display:none!important;}
html body #pzl.pzl-chat-floating-shell #pzlPane-chat .pzl-conversations{max-width:none!important;flex-basis:100%!important;}
html body #pzl.pzl-chat-floating-shell #pzlPane-chat #pzlChatConversations{padding-bottom:82px!important;}
html body #pzl.pzl-chat-floating-shell .vt-chat-compose{bottom:12px!important;}
html body #pzl.pzl-chat-floating-shell #pzlChatFloatingClose{display:grid!important;flex:0 0 34px!important;}
html body #pzl.chat-mobile-mode.vt-keyboard-open:not(.pzl-chat-floating-shell){height:var(--vt-chat-height,100vh)!important;max-height:var(--vt-chat-height,100vh)!important;}
html body #pzl.chat-mobile-mode:not(.pzl-chat-floating-shell){top:var(--vt-chat-top,0px)!important;box-sizing:border-box!important;}
html body #pzl.chat-mobile-mode #pzlForm{flex:0 0 auto!important;}
html body #pzl.chat-mobile-mode #pzlForm .pzl-chat-input-wrap input#pzlText,
html body #pzl.chat-mobile-mode #pzlChatSearch{font-size:16px!important;min-width:0!important;}
html body #pzl.chat-mobile-mode .pzl-chat-header{flex:0 0 auto!important;min-width:0!important;}
html body #pzl.chat-mobile-mode #pzlLog{min-height:0!important;scroll-behavior:auto!important;}
html body #pzl.chat-mobile-mode.vt-keyboard-open>.vt-chat-bottom-nav{display:none!important;}
html body #pzl.chat-mobile-mode.vt-keyboard-open #pzlForm{padding-bottom:8px!important;}
html body #pzl.pzl-chat-floating-shell>main{
 width:560px!important;max-width:calc(100vw - 24px)!important;
 height:680px!important;max-height:calc(100vh - 120px)!important;min-height:0!important;
}
html body #pzl.pzl-chat-floating-shell.chat-mobile-mode>main{
 top:auto!important;left:8px!important;right:8px!important;width:auto!important;
 bottom:calc(76px + env(safe-area-inset-bottom,0px))!important;
 height:78vh!important;max-height:calc(100vh - 100px)!important;min-height:0!important;
}
html body #pzl.pzl-chat-floating-shell.chat-mobile-mode.vt-keyboard-open>main{
 bottom:calc(var(--vt-chat-bottom,0px) + 8px)!important;
 height:calc(var(--vt-chat-height,100vh) - 16px)!important;
 max-height:calc(var(--vt-chat-height,100vh) - 16px)!important;
}
@supports(height:100dvh){
 html body #pzl.chat-mobile-mode{height:var(--vt-chat-height,100dvh)!important;max-height:var(--vt-chat-height,100dvh)!important;}
 html body #pzl.pzl-chat-floating-shell>main{max-height:calc(100dvh - 120px)!important;}
 html body #pzl.pzl-chat-floating-shell.chat-mobile-mode>main{
  bottom:calc(var(--vt-chat-bottom,0px) + 76px + env(safe-area-inset-bottom,0px))!important;
  height:min(78dvh,720px,calc(var(--vt-chat-height,100dvh) - 100px - env(safe-area-inset-top,0px)))!important;
  max-height:calc(var(--vt-chat-height,100dvh) - 100px)!important;
 }
 html body #pzl.pzl-chat-floating-shell.chat-mobile-mode.vt-keyboard-open>main{
  bottom:calc(var(--vt-chat-bottom,0px) + 8px)!important;
  height:min(720px,calc(var(--vt-chat-height,100dvh) - 16px))!important;
  max-height:calc(var(--vt-chat-height,100dvh) - 16px)!important;
 }
}
@media(max-width:420px){
 html body #pzl.pzl-chat-floating-shell .pzl-chat-header{gap:4px!important;padding-left:6px!important;padding-right:6px!important;}
 html body #pzl.pzl-chat-floating-shell .pzl-chat-header-actions{gap:3px!important;}
 html body #pzl.pzl-chat-floating-shell .pzl-chat-header-title{min-width:0!important;}
}
`;
  document.head.appendChild(style);

  let activeFilter = 'all';
  let decoratedRoot = null;
  let listObserver = null;
  let callObserver = null;
  let shellStateObserver = null;
  let lastNavMode = false;
  let viewportRaf = 0;
  // Only adjust the visible chat surface when an editable control opens the
  // software keyboard. Never resize the page or override intentional zoom.
  function syncChatViewport() {
    viewportRaf = 0;
    const root = decoratedRoot;
    if (!root) return;
    const vv = window.visualViewport;
    const editable = document.activeElement?.matches('input:not([type=checkbox],[type=radio],[type=range],[type=button],[type=submit]),textarea,[contenteditable="true"]');
    const focused = editable && root.contains(document.activeElement);
    const layoutHeight = document.documentElement.clientHeight;
    const keyboard = !!(root.classList.contains('chat-mobile-mode') && !root.hidden && focused && vv && Math.abs(vv.scale-1)<.05 && layoutHeight-vv.height>100);
    root.classList.toggle('vt-keyboard-open',keyboard);
    for(const [name,value] of [
      ['--vt-chat-height',keyboard?Math.round(vv.height):null],
      ['--vt-chat-top',keyboard?Math.round(vv.offsetTop):null],
      ['--vt-chat-bottom',keyboard?Math.max(0,Math.round(layoutHeight-vv.height-vv.offsetTop)):null]
    ]) {
      if(value===null)root.style.removeProperty(name);
      else if(root.style.getPropertyValue(name)!==value+'px')root.style.setProperty(name,value+'px');
    }
  }
  function scheduleChatViewport() {
    if(!viewportRaf)viewportRaf=requestAnimationFrame(syncChatViewport);
  }
  window.visualViewport?.addEventListener('resize',scheduleChatViewport,{passive:true});
  window.visualViewport?.addEventListener('scroll',scheduleChatViewport,{passive:true});
  window.addEventListener('resize',scheduleChatViewport,{passive:true});
  document.addEventListener('focusin',scheduleChatViewport);
  document.addEventListener('focusout',scheduleChatViewport);

  const onlineCount = () => {
    const list = Array.isArray(window.__vtList) ? window.__vtList : [];
    return list.filter(member => member && [true, 1, 'true', 't'].includes(member.online)).length;
  };

  function ensureListHeader(root) {
    const aside = root.querySelector('.pzl-conversations');
    if (!aside) return;
    const legacy = aside.querySelector('.pzl-conv-head');
    if (legacy) legacy.hidden = true;
    if (!aside.querySelector('.vt-chat-list-header')) {
      const header = document.createElement('div');
      header.className = 'vt-chat-list-header';
      header.innerHTML = `
        <div class="vt-chat-list-logo"><img src="/assets/icons/peakzone-v3-transparent-192.png?v=20261226-vantri-brand-01" alt="Vân Trì Pickleball Club" width="64" height="64" decoding="async" fetchpriority="high"></div>
        <div class="vt-chat-list-brand"><b>Phòng Chat Vân Trì</b><small>Kết nối · Giao lưu · Cùng chơi vui</small><small class="vt-chat-online"><i></i><span data-vt-online-count>Đang hoạt động</span></small></div>
        <div class="vt-chat-list-actions">
          <button type="button" data-chat-call="mic" aria-label="Gọi thoại" title="Gọi thoại"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5 8 3l3 4-2 2c1.1 2.2 2.8 3.9 5 5l2-2 4 3-1.5 3c-.4.8-1.3 1.2-2.2 1-6.6-1.5-11.3-6.2-12.8-12.8-.2-.9.2-1.8 1-2.2Z"/></svg></button>
          <button type="button" data-chat-call="video" aria-label="Gọi video" title="Gọi video"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg></button>
          <button type="button" class="vt-chat-list-more" data-vt-chat-more aria-label="Thêm lựa chọn"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="5" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1.5" fill="currentColor" stroke="none"/><circle cx="12" cy="19" r="1.5" fill="currentColor" stroke="none"/></svg></button>
        </div>`;
      aside.insertBefore(header, aside.firstChild);
      const menu = document.createElement('div');
      menu.className = 'vt-chat-more-menu'; menu.hidden = true;
      menu.innerHTML = `<button type="button" data-pz-install-app>＋ Đưa ứng dụng ra màn hình chính</button><button type="button" data-chat-bubble-enable>◉ Hiện bong bóng chat</button>`;
      aside.insertBefore(menu, header.nextSibling);
      const banner = document.createElement('button');
      banner.type = 'button'; banner.className = 'vt-chat-community-banner'; banner.dataset.vtChatCommunity = '1';
      banner.innerHTML = `<span><b>Cộng đồng Vân Trì</b><small>Cùng nhau lan tỏa đam mê Pickleball!</small></span><span class="vt-chat-community-art" aria-hidden="true"><svg viewBox="0 0 100 100"><circle cx="51" cy="48" r="39" fill="#ffd52c" stroke="#f3ad00" stroke-width="3"/><g fill="#b77b00"><circle cx="37" cy="32" r="4"/><circle cx="55" cy="25" r="3.6"/><circle cx="68" cy="39" r="4"/><circle cx="44" cy="53" r="3.8"/><circle cx="63" cy="60" r="4"/><circle cx="31" cy="68" r="3.2"/><circle cx="78" cy="58" r="3"/></g></svg></span><strong aria-hidden="true"><svg viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></svg></strong>`;
      aside.insertBefore(banner, menu.nextSibling);
      const filters = document.createElement('div');
      filters.className = 'vt-chat-filters'; filters.setAttribute('role','tablist'); filters.setAttribute('aria-label','Lọc hội thoại');
      filters.innerHTML = `
        <button type="button" data-vt-chat-filter="all" aria-pressed="true"><span class="vt-chat-filter-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.5A2.5 2.5 0 0 1 4 13z"/><path d="M8 8h.01M12 8h.01M16 8h.01"/></svg></span>Tất cả</button>
        <button type="button" data-vt-chat-filter="groups" aria-pressed="false"><span class="vt-chat-filter-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-1.8a4.2 4.2 0 0 0-4.2-4.2H6.2A4.2 4.2 0 0 0 2 19.2V21M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-1.8a4.2 4.2 0 0 0-3.2-4.1M16 3.2a4 4 0 0 1 0 7.6"/></svg></span>Nhóm</button>
        <button type="button" data-vt-chat-filter="friends" aria-pressed="false"><span class="vt-chat-filter-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 21v-1.8A5.2 5.2 0 0 1 9.7 14h4.6a5.2 5.2 0 0 1 5.2 5.2V21z"/></svg></span>Bạn bè</button>
        <button type="button" data-vt-chat-filter="calls" aria-pressed="false"><span class="vt-chat-filter-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5 8 3l3 4-2 2c1.1 2.2 2.8 3.9 5 5l2-2 4 3-1.5 3c-.4.8-1.3 1.2-2.2 1-6.6-1.5-11.3-6.2-12.8-12.8-.2-.9.2-1.8 1-2.2Z"/></svg></span>Cuộc gọi</button>`;
      aside.insertBefore(filters, banner.nextSibling);
      const search = aside.querySelector('.pzl-conv-search');
      if (search) {
        const input = search.querySelector('input');
        if (input) { input.placeholder = 'Tìm kiếm cuộc trò chuyện…'; input.setAttribute('aria-label','Tìm kiếm cuộc trò chuyện'); }
        const searchIcon = search.querySelector('span');
        if (searchIcon) searchIcon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 5 5"/></svg>';
        const searchRow = document.createElement('div'); searchRow.className = 'vt-chat-search-row';
        search.replaceWith(searchRow);
        searchRow.appendChild(search);
        const filterToggle = document.createElement('button');
        filterToggle.type = 'button'; filterToggle.className = 'vt-chat-filter-toggle';
        filterToggle.dataset.vtChatFilterToggle = '1'; filterToggle.setAttribute('aria-label','Ẩn hoặc hiện bộ lọc hội thoại');
        filterToggle.setAttribute('aria-expanded','true');
        filterToggle.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M7 12h10M10 18h4"/></svg>';
        searchRow.appendChild(filterToggle);
        aside.insertBefore(searchRow, filters.nextSibling);
      }
      const compose = document.createElement('button');
      compose.type = 'button'; compose.className = 'vt-chat-compose'; compose.dataset.vtChatCompose = '1'; compose.setAttribute('aria-label','Tìm hoặc bắt đầu cuộc trò chuyện'); compose.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 5 4 4M4 20l4.3-.9L20 7.4 16.6 4 4.9 15.7 4 20Z"/><path d="m14.8 5.2 4 4"/></svg>';
      aside.appendChild(compose);
    }
    ensureChatBottomNav(root);
    const online = aside.querySelector('[data-vt-online-count]');
    if (online) {
      const count = onlineCount();
      online.textContent = count ? `${count} thành viên online` : 'Đang kết nối cộng đồng';
    }
    const search = aside.querySelector('.pzl-conv-search');
    if (search) search.hidden = false;
    applyConversationFilter(root);
  }


  function ensureChatBottomNav(root) {
    if (!root || root.querySelector('.vt-chat-bottom-nav')) return;
    const nav = document.createElement('nav');
    nav.className = 'vt-chat-bottom-nav';
    nav.setAttribute('aria-label','Điều hướng chính Vân Trì');
    nav.innerHTML = `
      <button type="button" data-vt-chat-nav="home"><span class="vt-chat-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg></span><span>Trang chủ</span></button>
      <button type="button" data-vt-chat-nav="wait"><span class="vt-chat-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-1.8a4.2 4.2 0 0 0-4.2-4.2H6.2A4.2 4.2 0 0 0 2 19.2V21M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-1.8a4.2 4.2 0 0 0-3.2-4.1M16 3.2a4 4 0 0 1 0 7.6"/></svg></span><span>Phòng chờ</span></button>
      <button type="button" class="is-active" data-vt-chat-nav="chat" aria-current="page"><span class="vt-chat-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.5A2.5 2.5 0 0 1 4 13z"/><circle cx="8.2" cy="9.6" r=".9" fill="currentColor" stroke="none"/><circle cx="12" cy="9.6" r=".9" fill="currentColor" stroke="none"/><circle cx="15.8" cy="9.6" r=".9" fill="currentColor" stroke="none"/></svg></span><span>Phòng Chat<br>Vân Trì</span></button>
      <button type="button" data-vt-chat-nav="games"><span class="vt-chat-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4h8v3a4 4 0 0 1-8 0V4ZM8 6H4v2a4 4 0 0 0 4 4M16 6h4v2a4 4 0 0 1-4 4M12 11v5M8 21h8M9 16h6v5H9z"/></svg></span><span>Trò chơi</span></button>
      <button type="button" data-vt-chat-nav="profile"><span class="vt-chat-nav-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.5" r="3.5"/><path d="M4.5 21v-1.8A5.2 5.2 0 0 1 9.7 14h4.6a5.2 5.2 0 0 1 5.2 5.2V21z"/></svg></span><span>Cá nhân</span></button>`;
    root.appendChild(nav);
  }

  function routeFromChatNav(key, root) {
    const click = selector => {
      const target = document.querySelector(selector);
      if (!target) return false;
      target.click();
      return true;
    };
    if (key === 'chat') { root.querySelector('#pzlTab-chat')?.click(); return; }
    if (key === 'home') {
      // This is the actual PeakZone main page, never the legacy lounge list.
      if (typeof window.PZReturnToMainInterface === 'function') {
        window.PZReturnToMainInterface();
        return;
      }
      if (typeof window.VTCloseMyProfile === 'function') window.VTCloseMyProfile();
      const main = document.getElementById('mainApp');
      const shell = document.getElementById('pzl');
      document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open', 'vt-chat-screen-active', 'vt-profile-open', 'vt-profile-own');
      if (shell) { shell.hidden = true; shell.setAttribute('aria-hidden', 'true'); }
      if (main) { main.classList.remove('hidden'); main.removeAttribute('aria-hidden'); }
      const guestMain = document.body.classList.contains('pz-guest-mode')
        || window.session?.role === 'guest'
        || (!window.session?.role && !!document.getElementById('guestHomeCard'));
      const target = guestMain ? 'rooms' : 'dashboard';
      if (typeof window.PZSwitchMainTab === 'function') window.PZSwitchMainTab(target);
      else document.getElementById(guestMain ? 'nav-rooms' : 'nav-dashboard')?.click();
      window.requestAnimationFrame?.(() => {
        if (guestMain) {
          window.pzApplyGuestTabs?.();
          if (typeof window.scrollGuestSection === 'function') window.scrollGuestSection('gSecLive');
          else document.getElementById('gSecLive')?.scrollIntoView?.({ behavior:'auto', block:'start' });
        } else window.scrollTo?.({ top:0, behavior:'auto' });
      });
      return;
    }
    if (key === 'wait') {
      if (click('#vtNav [data-nav="wait"]') || click('#pzHomeBottomNav [data-home-tab="lobby"]')) return;
      root.querySelector('#pzlTab-list')?.click();
      return;
    }
    if (key === 'games') {
      if (typeof window.PZOpenGamesHub === 'function' && window.PZOpenGamesHub()) return;
      root.querySelector('#pzlTab-boardrooms')?.click();
      return;
    }
    if (key === 'profile') {
      // Open the real current-member profile. The API now resolves the member
      // from the lobby runtime and unhides #pzl before mounting the profile.
      if (typeof window.VTOpenMyProfile === 'function') {
        Promise.resolve(window.VTOpenMyProfile()).then(opened => {
          if (!opened) {
            document.body.classList.remove('vt-profile-open', 'vt-profile-own');
            root.querySelector('.vt-chat-bottom-nav')?.style.removeProperty('display');
            console.warn('[Vân Trì chat navigation] profile was not opened');
          }
        }).catch(error => {
          document.body.classList.remove('vt-profile-open', 'vt-profile-own');
          root.querySelector('.vt-chat-bottom-nav')?.style.removeProperty('display');
          console.warn('[Vân Trì chat navigation] open profile failed', error);
        });
        return;
      }
      const me = window.PZGetCurrentLobbyMember?.() || window.__vtMe;
      if (me?.id && typeof window.VTProfile === 'function') {
        const root = document.getElementById('pzl');
        if (root) { root.hidden = false; root.removeAttribute('aria-hidden'); }
        window.VTProfile(me.id, me);
        return;
      }
      if (typeof window.toast === 'function') window.toast('Chưa tải được hồ sơ thành viên. Vui lòng thử kết nối lại sảnh.', 'info');
    }
  }

  function applyConversationFilter(root) {
    const list = root.querySelector('#pzlChatConversations');
    if (!list) return;
    list.querySelectorAll('.pzl-conversation-line').forEach(row => {
      const kind = row.dataset.chatKind || 'friend';
      const show = activeFilter === 'all' ||
        (activeFilter === 'groups' && kind === 'group') ||
        (activeFilter === 'friends' && kind === 'friend') ||
        (activeFilter === 'calls' && kind === 'call');
      row.hidden = !show;
    });
    root.querySelectorAll('[data-vt-chat-filter]').forEach(button => {
      button.setAttribute('aria-pressed', String(button.dataset.vtChatFilter === activeFilter));
    });
  }

  function ensureThreadDecor(root) {
    const main = root.querySelector('.pzl-chat-main');
    const head = main?.querySelector('.pzl-chat-header');
    const log = main?.querySelector('#pzlLog');
    const form = main?.querySelector('#pzlForm');
    if (!main || !head || !log || !form) return;

    if (!main.querySelector('.vt-chat-thread-modes')) {
      const modes = document.createElement('div'); modes.className = 'vt-chat-thread-modes';
      modes.innerHTML = `<button type="button" class="active" data-vt-chat-mode="chat"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v8a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.5A2.5 2.5 0 0 1 4 13z"/></svg> Chat</button><button type="button" data-chat-call="mic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5 8 3l3 4-2 2c1.1 2.2 2.8 3.9 5 5l2-2 4 3-1.5 3c-.4.8-1.3 1.2-2.2 1-6.6-1.5-11.3-6.2-12.8-12.8-.2-.9.2-1.8 1-2.2Z"/></svg> Gọi thoại</button><button type="button" data-chat-call="video"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg> Gọi video</button>`;
      head.after(modes);
    }
    if (!main.querySelector('.vt-chat-announcement')) {
      const announcement = document.createElement('div'); announcement.className = 'vt-chat-announcement';
      announcement.innerHTML = `<span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 13-5v14L3 14zM16 9l4-2v10l-4-2M6 15l2 5h4l-2-4"/></svg> Sân Vân Trì hôm nay thật sôi động!</span><button type="button" data-vt-announcement-close aria-label="Ẩn thông báo">×</button>`;
      main.querySelector('.vt-chat-thread-modes').after(announcement);
    }
    if (!main.querySelector('.vt-chat-quick-actions')) {
      const quick = document.createElement('div'); quick.className = 'vt-chat-quick-actions';
      quick.innerHTML = `<button type="button" data-chat-image-pick="1"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/></svg> Gửi ảnh</button><button type="button" data-chat-call="mic"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4.5 8 3l3 4-2 2c1.1 2.2 2.8 3.9 5 5l2-2 4 3-1.5 3c-.4.8-1.3 1.2-2.2 1-6.6-1.5-11.3-6.2-12.8-12.8-.2-.9.2-1.8 1-2.2Z"/></svg> Gọi thoại</button><button type="button" data-chat-call="video"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg> Gọi video</button><button type="button" data-chat-sticker-toggle="1"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 13v5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h8"/><path d="M15 4h5v5M20 4l-8 8M8 16h3"/></svg> Gửi quà</button>`;
      form.before(quick);
    }
    // Promote the existing recording and emoji controls into the composer row.
    // The core lobby script owns their click handlers, MediaRecorder lifecycle and sending.
    const voiceButton = form.querySelector('#pzlVoice');
    const inputWrap = form.querySelector('.pzl-chat-input-wrap');
    const emojiButton = form.querySelector('#pzlEmojiToggle');
    const sendButton = form.querySelector('#pzlSend');
    if (voiceButton && inputWrap) {
      voiceButton.classList.add('pzl-chat-voice-adjacent');
      voiceButton.setAttribute('aria-label', 'Ghi tin nhắn thoại');
      voiceButton.title = 'Chạm để ghi tin nhắn thoại';
      if (voiceButton.nextElementSibling !== inputWrap) form.insertBefore(voiceButton, inputWrap);
    }
    if (emojiButton && sendButton) {
      emojiButton.classList.remove('pzl-chat-emoji-infield');
      emojiButton.classList.add('pzl-chat-emoji-adjacent');
      emojiButton.setAttribute('aria-label', 'Mở bảng biểu tượng cảm xúc');
      emojiButton.title = 'Biểu tượng cảm xúc';
      if (emojiButton.parentElement !== form || emojiButton.nextElementSibling !== sendButton) form.insertBefore(emojiButton, sendButton);
    }
    const voiceMenu = main.querySelector('#pzlChatMoreMenu');
    if (voiceMenu && !voiceMenu.querySelector('[data-vt-trigger-voice]')) {
      const voice = document.createElement('button'); voice.type = 'button'; voice.dataset.vtTriggerVoice = '1'; voice.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 10v2a7 7 0 0 0 14 0v-2M12 19v3M8 22h8"/></svg> <span>Ghi tin nhắn thoại</span>';
      voiceMenu.appendChild(voice);
    }
    const plus = main.querySelector('#pzlMoreToggle');
    if (plus) { plus.setAttribute('aria-label','Mở thêm chức năng'); plus.title = 'Thêm chức năng'; }
  }

  function ensureCallObserver(root) {
    const videos = root.querySelector('#pzlVideos');
    if (!videos || videos.dataset.vtSpeakerObserved) return;
    videos.dataset.vtSpeakerObserved = '1';
    const enforceSpeaker = () => {
      const enabled = root.dataset.vtSpeaker !== 'off';
      videos.querySelectorAll('audio').forEach(audio => { audio.muted = !enabled; });
    };
    callObserver = new MutationObserver(enforceSpeaker);
    callObserver.observe(videos, { childList:true, subtree:true });
    enforceSpeaker();
  }

  function updateRoot(root) {
    if (!root || !root.querySelector('#pzlPane-chat')) return;
    ensureListHeader(root);
    ensureThreadDecor(root);
    ensureCallObserver(root);
    const isThread = root.querySelector('#pzlMessenger')?.classList.contains('thread-open');
    root.classList.toggle('vt-chat-thread-open', !!isThread);
    const isMobileChat = root.classList.contains('chat-mobile-mode');
    root.querySelectorAll('nav button[data-tab]').forEach(button => {
      const map = { list:'♟ Sảnh chờ', boardrooms:'🎮 Trò chơi', chat:'💬 Phòng Chat', call:'☎ Gọi' };
      button.textContent = map[button.dataset.tab] || button.textContent;
      button.setAttribute('aria-label', ({list:'Sảnh chờ',boardrooms:'Trò chơi và phòng cờ',chat:'Phòng Chat Vân Trì',call:'Gọi thoại và video'})[button.dataset.tab] || '');
    });
    if (isMobileChat !== lastNavMode) lastNavMode = isMobileChat;
  }

  function onRootClick(event) {
    const root = decoratedRoot;
    if (!root) return;
    const bottomNav = event.target.closest('[data-vt-chat-nav]');
    if (bottomNav) {
      event.preventDefault();
      routeFromChatNav(bottomNav.dataset.vtChatNav, root);
      return;
    }
    const communityBanner = event.target.closest('[data-vt-chat-community]');
    if (communityBanner) {
      event.preventDefault();
      window.PZOpenCommunity?.();
      return;
    }
    const filterToggle = event.target.closest('[data-vt-chat-filter-toggle]');
    if (filterToggle) {
      const filters = root.querySelector('.vt-chat-filters');
      if (filters) {
        filters.hidden = !filters.hidden;
        filterToggle.setAttribute('aria-expanded', String(!filters.hidden));
      }
      return;
    }
    const filter = event.target.closest('[data-vt-chat-filter]');
    if (filter) {
      activeFilter = filter.dataset.vtChatFilter || 'all';
      applyConversationFilter(root);
      return;
    }
    const more = event.target.closest('[data-vt-chat-more]');
    if (more) {
      const menu = root.querySelector('.vt-chat-more-menu');
      if (menu) menu.hidden = !menu.hidden;
      return;
    }
    const compose = event.target.closest('[data-vt-chat-compose]');
    if (compose) {
      root.querySelector('#pzlChatSearch')?.focus();
      return;
    }
    if (event.target.closest('[data-vt-chat-mode="chat"]')) {
      root.querySelector('#pzlLog')?.scrollTo({ top:root.querySelector('#pzlLog').scrollHeight, behavior:'smooth' });
      return;
    }
    const voice = event.target.closest('[data-vt-trigger-voice]');
    if (voice) {
      root.querySelector('#pzlChatMoreMenu').hidden = true;
      root.querySelector('#pzlVoice')?.click();
      return;
    }
    const closeAnnouncement = event.target.closest('[data-vt-announcement-close]');
    if (closeAnnouncement) {
      const bar = closeAnnouncement.closest('.vt-chat-announcement');
      if (bar) bar.hidden = true;
      return;
    }
  }

  function attach(root) {
    if (!root || decoratedRoot === root) return;
    if (decoratedRoot) decoratedRoot.removeEventListener('click', onRootClick);
    callObserver?.disconnect();
    listObserver?.disconnect();
    shellStateObserver?.disconnect();
    decoratedRoot = root;
    // The lobby builds its own stylesheet immediately before appending #pzl.
    // Move this layer to the end of <head> now so the redesign reliably wins.
    if (style.isConnected) document.head.appendChild(style);
    root.addEventListener('click', onRootClick);
    const syncExternalNav = () => {
      document.body.classList.toggle('vt-chat-screen-active', !root.hidden && root.classList.contains('chat-mobile-mode') && !root.classList.contains('pzl-chat-floating-shell'));
      scheduleChatViewport();
    };
    shellStateObserver = new MutationObserver(syncExternalNav);
    shellStateObserver.observe(root, { attributes:true, attributeFilter:['class','hidden'] });
    syncExternalNav();
    updateRoot(root);
    const list = root.querySelector('#pzlChatConversations');
    if (list) {
      listObserver?.disconnect();
      listObserver = new MutationObserver(() => applyConversationFilter(root));
      listObserver.observe(list, { childList:true, subtree:true });
    }
  }

  const findRoot = () => {
    const root = document.getElementById('pzl');
    if (root) attach(root);
  };
  const domObserver = new MutationObserver(() => { if (!decoratedRoot?.isConnected) findRoot(); });
  const start = () => {
    findRoot();
    domObserver.observe(document.body, { childList:true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once:true });
  else start();

  // The core call module updates state and media; this small presentation ticker
  // only formats the elapsed label and keeps newly-attached audio muted/unmuted.
  window.setInterval(() => {
    const root = document.getElementById('pzl');
    if (!root) return;
    const elapsed = root.querySelector('#pzlCallElapsed');
    if (elapsed && !elapsed.hidden) {
      const header = root.querySelector('#pzlPane-call .pzl-meet-head');
      const raw = Number(elapsed.dataset.startedAt || 0);
      if (raw > 0) {
        const seconds = Math.max(0, Math.floor((Date.now() - raw) / 1000));
        elapsed.textContent = `${String(Math.floor(seconds/60)).padStart(2,'0')}:${String(seconds%60).padStart(2,'0')}`;
      }
      if (header) header.dataset.vtCallActive = '1';
    }
    if (root.dataset.vtSpeaker === 'off') root.querySelectorAll('#pzlVideos audio').forEach(audio => { audio.muted = true; });
    const online = root.querySelector('[data-vt-online-count]');
    if (online && Array.isArray(window.__vtList)) { const count = onlineCount(); online.textContent = count ? `${count} thành viên online` : 'Đang kết nối cộng đồng'; }
  }, 1000);
})();
