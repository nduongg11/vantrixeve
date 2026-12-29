/* PEAKZONE / Vân Trì — mobile typography + separate group/direct video call UI.
   Presentation layer only; call transport, permissions, and signaling stay in 22-peakzone-lobby.js. */
(() => {
  'use strict';
  if (window.__PZ_VANTRI_CALL_UI_V2__) return;
  window.__PZ_VANTRI_CALL_UI_V2__ = true;

  const style = document.createElement('style');
  style.id = 'pz-vantri-call-ui-v2-style';
  style.textContent = String.raw`
/* Larger and more consistent text on the Vân Trì / PeakZone mobile surfaces. */
@media (max-width: 767px) {
  html body #pzl {font-size:16px!important;}
  html body #pzl #vtHome {font-size:16px!important;}
  html body #pzl #vtHome .vt-panel-heading h2,
  html body #pzl #vtHome h2 {font-size:18px!important;line-height:1.25!important;}
  html body #pzl #vtHome p,
  html body #pzl #vtHome .vt-panel p,
  html body #pzl #vtHome .vt-quick-links button span {font-size:15px!important;line-height:1.45!important;}
  html body #pzl #vtHome small,
  html body #pzl #vtHome .vt-panel small,
  html body #pzl #vtHome .vt-panel .muted {font-size:14px!important;line-height:1.4!important;}
  html body #pzl #vtProfile {font-size:16px!important;}
  html body #pzl #vtProfile p,
  html body #pzl #vtProfile .vt-profile-info,
  html body #pzl #vtProfile .vt-member-row span {font-size:15px!important;line-height:1.45!important;}
  html body #pzl #vtProfile small,
  html body #pzl #vtProfile .vt-member-row small {font-size:14px!important;line-height:1.4!important;}
  html body #pzl #pzCommunityRoot {font-size:16px!important;}
  html body #pzCommunityRoot .pzc-post-author b {font-size:17px!important;line-height:1.3!important;}
  html body #pzCommunityRoot .pzc-post-author small,
  html body #pzCommunityRoot .pzc-post-meta,
  html body #pzCommunityRoot .pzc-comment-meta {font-size:14px!important;line-height:1.4!important;}
  html body #pzCommunityRoot .pzc-post p,
  html body #pzCommunityRoot .pzc-comment-content {font-size:16px!important;line-height:1.55!important;}
  html body #pzCommunityRoot .pzc-post-actions button,
  html body #pzCommunityRoot .pzc-filter button {font-size:15px!important;min-height:42px!important;}
  html body #pzCommunityRoot .pzc-top h2 {font-size:21px!important;line-height:1.25!important;}
  html body #pzCommunityRoot .pzc-top small {font-size:14px!important;}
  html body #pzl #pzlPane-game .pz-game-brand b {font-size:21px!important;}
  html body #pzl #pzlPane-game .pz-game-brand small {font-size:14px!important;}
  html body #pzl #pzlPane-game .pz-game-brand em {font-size:15px!important;}
  html body #pzl #pzlPane-game .pz-game-exit {font-size:14px!important;min-height:40px!important;}
  html body #pzl #pzlPane-game .pz-opponent-heading b {font-size:19px!important;}
  html body #pzl #pzlPane-game .pz-opponent-heading small,
  html body #pzl #pzlPane-game .pz-opponent-meta small,
  html body #pzl #pzlPane-game .pz-opponent-empty small,
  html body #pzl #pzlPane-game .pz-game-select-note small {font-size:14px!important;line-height:1.45!important;}
  html body #pzl #pzlPane-game .pz-opponent-meta b,
  html body #pzl #pzlPane-game .pz-game-select-note b {font-size:16px!important;}
  html body #pzl #pzlPane-game .pz-opponent-empty b {font-size:18px!important;}
  html body #pzl #pzlPane-chat .pzl-chat-header-title b {font-size:18px!important;}
  html body #pzl #pzlPane-chat .pzl-chat-header-title small,
  html body #pzl #pzlPane-chat .pzl-conv-copy small,
  html body #pzl #pzlPane-chat .pzl-conv-meta {font-size:14px!important;line-height:1.4!important;}
  html body #pzl #pzlPane-chat .pzl-conv-copy b {font-size:16px!important;}
  html body #pzl #pzlLog .pzl-chat-text,
  html body #pzl #pzlForm input#pzlText {font-size:16px!important;line-height:1.5!important;}
  html body #pzl #pzlLog .pzl-chat-sender {font-size:14px!important;}
  html body #pzl #pzlLog .pzl-chat-time,
  html body #pzl #pzlLog .pzl-chat-day span {font-size:14px!important;}
  html body #pzl>#vtNav button span {font-size:12px!important;}
  html body #pzl #pzlPane-call .pzl-meet-prejoin b {font-size:18px!important;}
  html body #pzl #pzlPane-call .pzl-meet-prejoin p {font-size:15px!important;line-height:1.45!important;}
  html body #pzl #pzlPane-call .pzl-meet-join {font-size:15px!important;min-height:48px!important;}
}

/* Replace the generic header only for active video layouts; keep audio/prejoin UI intact. */
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-head,
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-head {display:none!important;}
#pzl .pz-call-group-head,
#pzl .pz-call-direct-head {display:none;box-sizing:border-box;}
#pzl.pzl-call-mode.pzl-group-video-mode .pz-call-group-head {
  position:relative;z-index:12;display:flex;align-items:center;gap:10px;flex:0 0 auto;
  min-height:76px;padding:calc(7px + env(safe-area-inset-top,0px)) 13px 8px;
  border-bottom:1px solid #27527d;background:linear-gradient(105deg,#061a36,#0a2e57 72%,#061a36);color:#fff;
}
#pzl .pz-call-back {
  display:grid;place-items:center;flex:0 0 42px;width:42px;height:42px;min-width:42px!important;min-height:42px!important;
  padding:0!important;border:1px solid #4277a7!important;border-radius:50%!important;background:#12375f!important;
  color:#fff!important;font-size:31px!important;line-height:1!important;
}
#pzl .pz-call-club-logo {display:grid;place-items:center;flex:0 0 47px;width:47px;height:51px;overflow:hidden;}
#pzl .pz-call-club-logo img {display:block;width:100%;height:100%;object-fit:contain;filter:drop-shadow(0 2px 5px #0007);}
#pzl .pz-call-group-title {display:grid;gap:4px;flex:1;min-width:0;}
#pzl .pz-call-group-title b {color:#fff;font-size:18px;line-height:1.15;font-weight:950;white-space:normal;}
#pzl .pz-call-group-title small {color:#c5ddf5;font-size:13px;line-height:1.25;}
#pzl .pz-call-group-count {display:flex;align-items:center;gap:5px;flex:0 0 auto;color:#e7f3ff;font-size:14px;font-weight:850;white-space:nowrap;}
#pzl .pz-call-group-count svg {width:24px;height:24px;fill:none;stroke:#9dd5ff;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;}
#pzl .pz-call-settings {
  display:grid;place-items:center;flex:0 0 40px;width:40px;height:40px;min-width:40px!important;min-height:40px!important;
  padding:0!important;border:1px solid #386b9b!important;border-radius:50%!important;background:#0f3158!important;color:#fff!important;
}
#pzl .pz-call-settings svg {width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;}

/* Group video: three-column member tiles, invite tile, controls, and the five-tab lounge navigation. */
#pzl.pzl-call-mode.pzl-group-video-mode {background:#06162d!important;color:#f3f8ff!important;}
#pzl.pzl-call-mode.pzl-group-video-mode>main {
  display:flex!important;flex:1 1 auto!important;min-height:0!important;height:100%!important;
  padding:0 0 calc(68px + env(safe-area-inset-bottom,0px))!important;overflow:hidden!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlPane-call {
  display:flex!important;flex:1 1 auto!important;flex-direction:column!important;min-height:0!important;height:100%!important;
  padding:0!important;border:0!important;border-radius:0!important;background:#06162d!important;overflow:hidden!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-stage {
  display:block!important;flex:1 1 auto!important;min-height:0!important;max-height:none!important;
  padding:9px 10px 12px!important;overflow-y:auto!important;overflow-x:hidden!important;background:#06162d!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos,
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-one-to-one,
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos.pzl-meet-group-call {
  display:grid!important;grid-template-columns:repeat(3,minmax(0,1fr))!important;align-content:start!important;align-items:stretch!important;
  gap:7px!important;width:100%!important;max-width:none!important;min-height:0!important;margin:0!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos figure.pzl-meet-tile {
  position:relative!important;inset:auto!important;grid-column:auto!important;width:100%!important;min-width:0!important;
  min-height:clamp(104px,17vh,148px)!important;max-height:none!important;height:auto!important;aspect-ratio:4/5!important;
  margin:0!important;overflow:hidden!important;border:1px solid #3b6e9e!important;border-radius:12px!important;
  background:linear-gradient(145deg,#123c69,#061a35)!important;box-shadow:0 4px 12px #0004!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos figure.pzl-meet-tile video {
  display:block!important;width:100%!important;height:100%!important;min-height:inherit!important;aspect-ratio:auto!important;object-fit:cover!important;background:#071a32!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-avatar {inset:7% 12% 25%!important;border:2px solid #8ac8f5!important;border-radius:50%!important;overflow:hidden!important;}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-avatar img {width:100%!important;height:100%!important;object-fit:cover!important;border-radius:50%!important;}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-overlay {
  position:absolute!important;left:0!important;right:0!important;bottom:0!important;display:flex!important;align-items:flex-end!important;
  min-height:35px!important;padding:17px 6px 6px!important;background:linear-gradient(transparent,#001020eF)!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-name {font-size:14px!important;line-height:1.2!important;font-weight:850!important;color:#fff!important;}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos figure.pzl-meet-tile .pzl-meet-badges {font-size:12px!important;line-height:1.15!important;color:#e6f4ff!important;}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlVideos .pzl-meet-screen-tile {grid-column:1/-1!important;aspect-ratio:16/9!important;min-height:180px!important;}
#pzl .pz-group-call-invite-tile {
  display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:5px!important;
  width:100%!important;min-width:0!important;min-height:clamp(104px,17vh,148px)!important;height:auto!important;aspect-ratio:4/5!important;
  padding:8px 4px!important;border:1px solid #315d89!important;border-radius:12px!important;background:linear-gradient(145deg,#102f55,#0a203e)!important;
  color:#eaf5ff!important;white-space:normal!important;text-align:center!important;
}
#pzl .pz-group-call-invite-plus {display:grid;place-items:center;width:42px;height:42px;border-radius:50%;background:#0b4b8c;color:#fff;font-size:32px;line-height:1;}
#pzl .pz-group-call-invite-tile b {font-size:14px!important;line-height:1.15!important;}
#pzl .pz-group-call-invite-tile small {font-size:13px!important;color:#d5e8fa!important;}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlCallBar {
  position:relative!important;inset:auto!important;z-index:9;flex:0 0 auto!important;margin:0!important;padding:10px 8px calc(10px + env(safe-area-inset-bottom,0px))!important;
  border-top:1px solid #21466d!important;background:linear-gradient(180deg,#0b2546,#07172f)!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-controls {display:flex!important;align-items:center!important;justify-content:space-around!important;gap:6px!important;flex-wrap:nowrap!important;}
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-control,
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-end {
  display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:5px!important;
  flex:0 1 61px!important;width:61px!important;min-width:0!important;height:67px!important;min-height:67px!important;padding:5px 2px!important;
  border:1px solid #365f8b!important;border-radius:50%!important;background:linear-gradient(145deg,#183b62,#102948)!important;color:#fff!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-control span,
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-end span {font-size:23px!important;line-height:1!important;}
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-control small,
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-end small {font-size:13px!important;line-height:1.1!important;color:#edf6ff!important;font-weight:850!important;white-space:nowrap!important;}
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-control.active {background:linear-gradient(145deg,#166b61,#104a4b)!important;border-color:#31c0a4!important;}
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-control.off {background:linear-gradient(145deg,#573a4c,#322b43)!important;border-color:#a15f78!important;}
#pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-end {flex:0 1 63px!important;width:63px!important;background:linear-gradient(145deg,#f04444,#c91f39)!important;border-color:#ff7278!important;}
#pzl.pzl-call-mode.pzl-group-video-mode>#vtNav {display:grid!important;visibility:visible!important;pointer-events:auto!important;}
#pzl.pzl-call-mode.pzl-group-video-mode>#vtNav button span {font-size:11px!important;}

/* One-to-one video: portrait remote video fills the screen, local preview floats in the top-right. */
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode>#vtNav {display:none!important;visibility:hidden!important;pointer-events:none!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode>main {
  position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;max-height:none!important;
  margin:0!important;padding:0!important;overflow:hidden!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlPane-call {
  position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;
  margin:0!important;padding:0!important;border:0!important;border-radius:0!important;overflow:hidden!important;background:#07182b!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-stage {
  position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;
  margin:0!important;padding:0!important;overflow:hidden!important;background:#07182b!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos,
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos.pzl-meet-one-to-one {
  position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;min-height:0!important;max-width:none!important;margin:0!important;padding:0!important;overflow:hidden!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me) {
  position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;
  margin:0!important;padding:0!important;aspect-ratio:auto!important;border:0!important;border-radius:0!important;background:#07182b!important;box-shadow:none!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me) video {
  display:block!important;width:100%!important;height:100%!important;min-height:0!important;max-height:none!important;aspect-ratio:auto!important;object-fit:cover!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me) .pzl-meet-overlay {display:none!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos #pzlVid-me {
  position:absolute!important;z-index:20!important;top:clamp(126px,15vh,176px)!important;right:14px!important;left:auto!important;bottom:auto!important;
  display:block!important;width:clamp(94px,25vw,126px)!important;height:auto!important;min-height:0!important;max-height:24vh!important;
  aspect-ratio:3/4!important;margin:0!important;border:2px solid #eaf5ff!important;border-radius:15px!important;background:#123a61!important;
  box-shadow:0 7px 22px #0008!important;overflow:hidden!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos #pzlVid-me video {width:100%!important;height:100%!important;aspect-ratio:auto!important;object-fit:cover!important;border-radius:13px!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos #pzlVid-me .pzl-meet-overlay {padding:18px 5px 5px!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pz-call-direct-head {
  position:absolute;z-index:25;top:calc(58px + env(safe-area-inset-top,0px));left:50%;transform:translateX(-50%);
  display:flex;align-items:center;justify-content:center;gap:9px;max-width:80vw;padding:7px 13px;border-radius:999px;
  background:rgba(7,23,43,.82);backdrop-filter:none;-webkit-backdrop-filter:none;color:#fff;text-align:left;pointer-events:none;
}
#pzl .pz-call-direct-icon {display:grid;place-items:center;flex:0 0 38px;width:38px;height:38px;border:1px solid #b9d8f4;border-radius:50%;background:#dcecff22;font-size:20px;}
#pzl .pz-call-direct-copy {display:grid;gap:2px;min-width:0;}
#pzl .pz-call-direct-copy b {font-size:18px;line-height:1.15;color:#fff;white-space:nowrap;}
#pzl .pz-call-direct-copy small {font-size:15px;line-height:1.2;color:#e5f2ff;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlCallBar {
  position:absolute!important;z-index:30!important;left:0!important;right:0!important;bottom:calc(72px + env(safe-area-inset-bottom,0px))!important;
  display:block!important;margin:0!important;padding:8px 12px!important;border:0!important;background:transparent!important;pointer-events:none!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-controls {display:flex!important;align-items:center!important;justify-content:center!important;gap:clamp(12px,5vw,24px)!important;flex-wrap:nowrap!important;pointer-events:auto!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-control,
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-end {
  display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:5px!important;
  flex:0 0 58px!important;width:58px!important;height:66px!important;min-width:58px!important;min-height:66px!important;padding:5px 2px!important;
  border:1px solid #6c8dac!important;border-radius:50%!important;background:rgba(8,29,52,.94)!important;color:#fff!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-control span,
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-end span {font-size:24px!important;line-height:1!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-control small,
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-end small {font-size:13px!important;line-height:1.1!important;color:#fff!important;font-weight:850!important;white-space:nowrap!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-control.active {background:rgba(13,86,86,.84)!important;border-color:#5ac8b5!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-control.off {background:rgba(85,43,54,.86)!important;border-color:#d07884!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-end {background:linear-gradient(145deg,#f44747,#c91e36)!important;border-color:#ff7777!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-call-more-menu {pointer-events:auto!important;bottom:calc(100% + 12px)!important;}

/* Group invitation picker launched from the + tile. */
#pzl .pz-group-call-invite-picker {position:fixed;z-index:100500;inset:0;display:grid;place-items:center;padding:20px;background:#020b18e8;backdrop-filter:none;-webkit-backdrop-filter:none;}
#pzl .pz-group-call-invite-card {width:min(420px,100%);max-height:min(76vh,680px);display:flex;flex-direction:column;overflow:hidden;border:1px solid #3974a7;border-radius:20px;background:linear-gradient(150deg,#12365e,#071a33);box-shadow:0 22px 60px #0009;color:#fff;}
#pzl .pz-group-call-invite-head {display:flex;align-items:center;justify-content:space-between;gap:10px;padding:15px 16px;border-bottom:1px solid #2a527a;}
#pzl .pz-group-call-invite-head b {font-size:17px;}
#pzl .pz-group-call-invite-head button {width:36px;height:36px;min-width:36px!important;min-height:36px!important;padding:0!important;border:1px solid #507ca3!important;border-radius:50%!important;background:#153c64!important;color:#fff!important;font-size:24px!important;}
#pzl .pz-group-call-invite-list {overflow:auto;padding:8px 12px 12px;}
#pzl .pz-group-call-invite-row {display:flex!important;align-items:center!important;gap:11px!important;width:100%!important;min-height:62px!important;margin:0!important;padding:8px!important;border:0!important;border-bottom:1px solid #244b73!important;border-radius:0!important;background:transparent!important;color:#fff!important;text-align:left!important;}
#pzl .pz-group-call-invite-avatar {display:grid;place-items:center;flex:0 0 42px;width:42px;height:42px;overflow:hidden;border:2px solid #72b9eb;border-radius:50%;background:#17436d;color:#fff;font-weight:900;}
#pzl .pz-group-call-invite-avatar img {width:100%;height:100%;object-fit:cover;border-radius:50%;}
#pzl .pz-group-call-invite-row>span:nth-child(2) {display:grid;gap:3px;flex:1;min-width:0;}
#pzl .pz-group-call-invite-row b {font-size:15px;}
#pzl .pz-group-call-invite-row small {font-size:13px;color:#9fc4e6;}
#pzl .pz-group-call-invite-row strong {font-size:14px;color:#8fd1ff;}
#pzl .pz-group-call-invite-empty {padding:18px 8px;text-align:center;color:#c3d9ef;font-size:14px;}

@media(max-width:390px) {
  #pzl.pzl-call-mode.pzl-group-video-mode .pz-call-group-title b {font-size:16px;}
  #pzl.pzl-call-mode.pzl-group-video-mode .pz-call-group-count {font-size:13px;}
  #pzl.pzl-call-mode.pzl-group-video-mode .pz-call-settings {flex-basis:36px;width:36px;height:36px;min-width:36px!important;min-height:36px!important;}
  #pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-control,
  #pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-end {flex-basis:54px!important;width:54px!important;height:62px!important;min-height:62px!important;}
  #pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-control small,
  #pzl.pzl-call-mode.pzl-group-video-mode .pzl-meet-end small {font-size:12px!important;}
}
@media(prefers-reduced-motion:reduce) {#pzl .pz-group-call-invite-picker *{animation:none!important;transition:none!important;}}
`;
  (document.body || document.documentElement).appendChild(style);

  const interactionStyle = document.createElement('style');
  interactionStyle.id = 'pz-vantri-call-interaction-style';
  interactionStyle.textContent = String.raw`
/* Floating video and compact call controls. No full-screen backdrop is used,
   so the lounge remains interactive outside the floating card. */
#pzl .pz-call-float-trigger {
  display:grid;place-items:center;flex:0 0 38px;width:38px;height:38px;min-width:38px!important;min-height:38px!important;
  padding:0!important;border:1px solid #4b89bf!important;border-radius:12px!important;background:#123a63!important;color:#fff!important;
}
#pzl .pz-call-float-trigger svg,#pzl .pz-call-float-window button svg {
  width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.9;stroke-linecap:round;stroke-linejoin:round;
}
#pzl .pz-call-direct-head {pointer-events:auto!important;gap:8px!important;max-width:calc(100vw - 24px)!important;}
#pzl .pz-call-direct-head .pz-call-direct-copy {max-width:min(48vw,230px);}
#pzl .pz-call-direct-head .pz-call-direct-copy b {overflow:hidden;text-overflow:ellipsis;}
#pzl .pz-call-direct-head .pz-call-float-trigger {margin-left:3px;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos #pzlVid-me {
  top:calc(14px + env(safe-area-inset-top,0px))!important;right:14px!important;left:auto!important;
  border:2px solid #36a5ff!important;border-radius:16px!important;touch-action:none!important;cursor:grab!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlVideos #pzlVid-me:active {cursor:grabbing!important;}
#pzl.pzl-call-mode.pzl-video-call-mode:not(.pz-call-controls-visible) #pzlCallBar,
#pzl.pzl-call-mode.pzl-group-video-mode:not(.pz-call-controls-visible) #pzlCallBar {
  display:none!important;opacity:0!important;visibility:hidden!important;pointer-events:none!important;transition:opacity .16s ease,visibility .16s ease!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode.pz-call-controls-visible #pzlCallBar {display:block!important;}
#pzl.pzl-call-mode.pzl-video-call-mode.pz-call-controls-visible #pzlCallBar,
#pzl.pzl-call-mode.pzl-group-video-mode.pz-call-controls-visible #pzlCallBar {
  opacity:1!important;visibility:visible!important;pointer-events:auto!important;transition:opacity .16s ease!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlCallBar {
  bottom:calc(14px + env(safe-area-inset-bottom,0px))!important;padding:8px 10px!important;
}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-controls {gap:clamp(8px,3vw,18px)!important;}
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-control,
#pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-end {
  flex:0 0 clamp(48px,13vw,58px)!important;width:clamp(48px,13vw,58px)!important;
  min-width:clamp(48px,13vw,58px)!important;height:clamp(52px,14vw,62px)!important;min-height:clamp(52px,14vw,62px)!important;
}
#pzl.pzl-call-mode.pzl-group-video-mode #pzlCallBar {padding-bottom:calc(10px + env(safe-area-inset-bottom,0px))!important;}
#pzl .pzl-meet-control span svg,#pzl .pzl-meet-end span svg {display:block;width:23px;height:23px;}
#pzl .pzl-meet-end {background:linear-gradient(145deg,#f04444,#bd1733)!important;border-color:#ff737b!important;color:#fff!important;}
#pzl .pzl-meet-end span svg {stroke:#fff!important;}

#pzl>.pz-call-float-window {
  position:fixed!important;z-index:100600!important;top:var(--vt-call-top,calc(82px + env(safe-area-inset-top,0px)))!important;right:var(--vt-call-right,12px)!important;left:var(--vt-call-left,auto)!important;
  display:flex!important;flex-direction:column!important;width:min(360px,calc(100vw - 24px))!important;max-width:calc(100vw - 24px)!important;
  min-width:0!important;margin:0!important;padding:0!important;overflow:hidden!important;
  border:2px solid #258ff0!important;border-radius:19px!important;background:#071a31!important;color:#f5faff!important;
  box-shadow:0 14px 38px #0009!important;pointer-events:auto!important;isolation:isolate;
}
#pzl .pz-call-float-head {
  display:flex;align-items:center;gap:8px;min-height:42px;padding:5px 7px 5px 12px;
  background:linear-gradient(105deg,#09294a,#104675);border-bottom:1px solid #2879b9;color:#fff;
  touch-action:none;cursor:grab;user-select:none;-webkit-user-select:none;
}
#pzl .pz-call-float-head:active {cursor:grabbing;}
#pzl .pz-call-float-head b {flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:850;}
#pzl .pz-call-float-head button {
  display:grid;place-items:center;flex:0 0 34px;width:34px;height:34px;min-width:34px!important;min-height:34px!important;
  padding:0!important;border:1px solid #5599d1!important;border-radius:10px!important;background:#154a78!important;color:#fff!important;
}
#pzl .pz-call-float-head button svg {width:18px;height:18px;}
#pzl .pz-call-float-body {position:relative;width:100%;min-height:0;overflow:hidden;background:#07182b;}
#pzl .pz-call-float-window #pzlVideos {
  position:relative!important;inset:auto!important;display:block!important;width:100%!important;height:auto!important;
  min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;overflow:hidden!important;background:#07182b!important;
}
#pzl .pz-call-float-window.direct #pzlVideos {aspect-ratio:16/10!important;}
#pzl .pz-call-float-window.direct #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me) {
  position:absolute!important;inset:0!important;display:block!important;width:100%!important;height:100%!important;
  min-height:0!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;border-radius:0!important;
  aspect-ratio:auto!important;background:#07182b!important;
}
#pzl .pz-call-float-window.direct #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me) video {
  display:block!important;width:100%!important;height:100%!important;object-fit:cover!important;
}
#pzl .pz-call-float-window.direct #pzlVideos figure.pzl-meet-tile:not(#pzlVid-me) .pzl-meet-overlay {display:none!important;}
#pzl .pz-call-float-window.direct #pzlVideos #pzlVid-me {
  position:absolute!important;z-index:5!important;top:9px!important;right:9px!important;left:auto!important;bottom:auto!important;
  display:block!important;width:clamp(66px,23vw,91px)!important;height:auto!important;min-height:0!important;max-height:62%!important;
  aspect-ratio:3/4!important;margin:0!important;border:2px solid #329df2!important;border-radius:12px!important;
  background:#123a61!important;box-shadow:0 5px 15px #0009!important;overflow:hidden!important;touch-action:none!important;
}
#pzl .pz-call-float-window.direct #pzlVideos #pzlVid-me video {width:100%!important;height:100%!important;object-fit:cover!important;border-radius:10px!important;}
#pzl .pz-call-float-window.group #pzlVideos {
  display:grid!important;grid-template-columns:repeat(2,minmax(0,1fr))!important;align-items:stretch!important;align-content:start!important;
  gap:5px!important;padding:6px!important;max-height:min(42vh,330px)!important;overflow-y:auto!important;
}
#pzl .pz-call-float-window.group #pzlVideos figure.pzl-meet-tile {
  position:relative!important;inset:auto!important;display:block!important;grid-column:auto!important;width:100%!important;min-width:0!important;
  min-height:0!important;height:auto!important;aspect-ratio:4/3!important;margin:0!important;border:1px solid #315e86!important;
  border-radius:10px!important;overflow:hidden!important;background:#102b49!important;
}
#pzl .pz-call-float-window.group #pzlVideos figure.pzl-meet-tile video {width:100%!important;height:100%!important;object-fit:cover!important;}
#pzl .pz-call-float-window.group #pzlVideos .pzl-meet-screen-tile {grid-column:1/-1!important;aspect-ratio:16/9!important;}
#pzl .pz-call-float-window #pzlCallBar {
  position:absolute!important;z-index:20!important;left:0!important;right:0!important;bottom:0!important;display:block!important;
  margin:0!important;padding:28px 7px 8px!important;border:0!important;background:linear-gradient(transparent,#061629eF 30%)!important;
  opacity:0!important;visibility:hidden!important;pointer-events:none!important;transition:opacity .16s ease,visibility .16s ease!important;
}
#pzl .pz-call-float-window.pz-call-controls-visible #pzlCallBar {opacity:1!important;visibility:visible!important;pointer-events:auto!important;}
#pzl .pz-call-float-window .pzl-meet-controls {display:flex!important;align-items:center!important;justify-content:center!important;gap:clamp(7px,2.4vw,13px)!important;flex-wrap:nowrap!important;pointer-events:auto!important;}
#pzl .pz-call-float-window .pzl-meet-control,
#pzl .pz-call-float-window .pzl-meet-end {
  display:flex!important;flex-direction:column!important;align-items:center!important;justify-content:center!important;gap:2px!important;
  flex:0 1 43px!important;width:43px!important;min-width:38px!important;height:46px!important;min-height:46px!important;
  padding:3px 1px!important;border:1px solid #52799b!important;border-radius:13px!important;background:#102d4c!important;color:#fff!important;
}
#pzl .pz-call-float-window .pzl-meet-control span svg,#pzl .pz-call-float-window .pzl-meet-end span svg {width:19px;height:19px;}
#pzl .pz-call-float-window .pzl-meet-control small,#pzl .pz-call-float-window .pzl-meet-end small {font-size:10px!important;line-height:1!important;font-weight:800!important;white-space:nowrap!important;}
#pzl .pz-call-float-window .pzl-meet-end {background:#c91f39!important;border-color:#ff737b!important;}
#pzl.pz-call-floating .pz-call-group-head,#pzl.pz-call-floating .pz-call-direct-head {display:none!important;}

/* Chat bubbles keep all text, line breaks and long URLs inside the message body. */
#pzl #pzlLog .pzl-chat-body {min-width:0!important;max-width:100%!important;}
#pzl #pzlLog .pzl-chat-bubble,#pzl #pzlLog .pzl-chat-media-message {
  box-sizing:border-box!important;max-width:min(100%,min(78vw,620px))!important;min-width:0!important;overflow-wrap:anywhere!important;word-break:break-word!important;
}
#pzl #pzlLog .pzl-chat-text {display:block!important;max-width:100%!important;white-space:pre-wrap!important;overflow-wrap:anywhere!important;word-break:break-word!important;}
#pzl #pzlLog .pzl-chat-group-time {display:block!important;margin:2px 0 5px!important;font-size:12px!important;line-height:1.2!important;color:#8293a9!important;}
#pzl #pzlLog .pzl-chat-state {display:flex!important;justify-content:flex-end!important;gap:4px!important;min-height:0!important;margin-top:3px!important;font-size:11px!important;}
@media(max-width:520px) {
  #pzl>.pz-call-float-window {top:var(--vt-call-top,calc(72px + env(safe-area-inset-top,0px)))!important;right:var(--vt-call-right,8px)!important;width:min(300px,calc(100vw - 16px))!important;max-width:calc(100vw - 16px)!important;border-radius:16px!important;}
  #pzl .pz-call-float-head {min-height:39px;padding:4px 6px 4px 10px;}
  #pzl .pz-call-float-head button {flex-basis:32px;width:32px;height:32px;min-width:32px!important;min-height:32px!important;}
  #pzl .pz-call-float-window.group #pzlVideos {max-height:36vh!important;}
  #pzl .pz-call-float-window .pzl-meet-controls {gap:5px!important;}
  #pzl .pz-call-float-window .pzl-meet-control,#pzl .pz-call-float-window .pzl-meet-end {
    flex:0 1 40px!important;width:40px!important;min-width:34px!important;height:43px!important;min-height:43px!important;
  }
  #pzl .pz-call-float-window .pzl-meet-control small,#pzl .pz-call-float-window .pzl-meet-end small {font-size:9px!important;}
  #pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode #pzlCallBar {bottom:calc(8px + env(safe-area-inset-bottom,0px))!important;}
  #pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-control,
  #pzl.pzl-call-mode.pzl-direct-call-mode.pzl-video-call-mode .pzl-meet-end {min-width:44px!important;}
  #pzl #pzlLog .pzl-chat-bubble,#pzl #pzlLog .pzl-chat-media-message {max-width:min(84vw,620px)!important;}
}
@media(prefers-reduced-motion:reduce) {#pzl .pz-call-float-window *,#pzl #pzlCallBar{transition:none!important;}}
`;
  (document.body || document.documentElement).appendChild(interactionStyle);


  function ensureHeaders() {
    const root = document.getElementById('pzl');
    const pane = document.getElementById('pzlPane-call');
    if (!root || !pane) return;

    if (!pane.querySelector('.pz-call-group-head')) {
      const groupHead = document.createElement('div');
      groupHead.className = 'pz-call-group-head';
      groupHead.innerHTML = `
        <button type="button" class="pz-call-back" data-call-lobby="1" aria-label="Quay về sảnh">‹</button>
        <span class="pz-call-club-logo"><img src="/assets/icons/peakzone-v3-transparent-192.png" alt="Vân Trì Pickleball Club"></span>
        <span class="pz-call-group-title"><b>Phòng Video Vân Trì</b><small data-pz-group-call-count>Đang kết nối thành viên</small></span>
        <span class="pz-call-group-count"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 21v-1.8a4.2 4.2 0 0 0-4.2-4.2H6.2A4.2 4.2 0 0 0 2 19.2V21M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM22 21v-1.8a4.2 4.2 0 0 0-3.2-4.1M16 3.2a4 4 0 0 1 0 7.6"/></svg><span data-pz-group-call-number>0</span></span>
        <button type="button" class="pz-call-float-trigger" data-pz-call-float="1" aria-label="Thu nhỏ cuộc gọi" title="Thu nhỏ cuộc gọi"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4H4v4M4 4l7 7M16 20h4v-4m0 4-7-7"/></svg></button>
        <button type="button" class="pz-call-settings" data-call="more-toggle" aria-label="Cài đặt cuộc gọi" title="Tùy chọn cuộc gọi"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 8.2a3.8 3.8 0 1 0 0 7.6 3.8 3.8 0 0 0 0-7.6Z"/><path d="m19.4 13.8 1.1.9-1.2 2.1-1.4-.4a7.7 7.7 0 0 1-1.6.9l-.3 1.5h-2.4l-.4-1.5a7.7 7.7 0 0 1-1.7-.9l-1.4.4-1.2-2.1 1.1-.9a7 7 0 0 1 0-1.8l-1.1-.9 1.2-2.1 1.4.4a7.7 7.7 0 0 1 1.7-.9l.4-1.5h2.4l.3 1.5a7.7 7.7 0 0 1 1.6.9l1.4-.4 1.2 2.1-1.1.9a7 7 0 0 1 0 1.8Z"/></svg></button>`;
      const stage = pane.querySelector('.pzl-meet-stage');
      pane.insertBefore(groupHead, stage || pane.firstChild);
    }

    if (!pane.querySelector('.pz-call-direct-head')) {
      const directHead = document.createElement('div');
      directHead.className = 'pz-call-direct-head';
      directHead.innerHTML = `<span class="pz-call-direct-icon" aria-hidden="true">👥</span><span class="pz-call-direct-copy"><b data-pz-direct-call-title>Cuộc gọi riêng</b><small data-pz-direct-call-time>Đang kết nối…</small></span><button type="button" class="pz-call-float-trigger" data-pz-call-float="1" aria-label="Thu nhỏ cuộc gọi" title="Thu nhỏ cuộc gọi"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4H4v4M4 4l7 7M16 20h4v-4m0 4-7-7"/></svg></button>`;
      pane.appendChild(directHead);
    }
    syncHeaders();
  }

  function syncHeaders() {
    const root = document.getElementById('pzl');
    const pane = document.getElementById('pzlPane-call');
    if (!root || !pane) return;
    const countSource = document.getElementById('pzlMeetCount');
    const countText = countSource?.textContent || '';
    const match = countText.match(/\d+/);
    const count = match ? match[0] : '0';
    const groupNumber = pane.querySelector('[data-pz-group-call-number]');
    if (groupNumber && groupNumber.textContent !== count) groupNumber.textContent = count;
    const groupCaption = pane.querySelector('[data-pz-group-call-count]');
    const nextCaption = Number(count) > 0 ? 'Kết nối · Giao lưu · Cùng chơi vui' : 'Đang chờ thành viên tham gia';
    // Only write when the value actually changes. This header is deliberately
    // excluded from the source observers below, preventing self-trigger loops.
    if (groupCaption && groupCaption.textContent !== nextCaption) groupCaption.textContent = nextCaption;
    const sourceTitle = document.getElementById('pzlCallTitle');
    const sourceTimer = document.getElementById('pzlCallElapsed');
    const title = pane.querySelector('[data-pz-direct-call-title]');
    const timer = pane.querySelector('[data-pz-direct-call-time]');
    if (title && sourceTitle && title.textContent !== sourceTitle.textContent) title.textContent = sourceTitle.textContent;
    if (timer && sourceTimer && timer.textContent !== sourceTimer.textContent) timer.textContent = sourceTimer.textContent;
    else if (timer && !sourceTimer && timer.textContent !== 'Đang kết nối…') timer.textContent = 'Đang kết nối…';
  }

  let boundRoot = null;
  let sourceObserver = null;
  let headerParentObserver = null;
  const observedSourceNodes = new WeakSet();

  function observeHeaderSource(node) {
    if (!node || !sourceObserver || observedSourceNodes.has(node)) return;
    observedSourceNodes.add(node);
    sourceObserver.observe(node, {subtree:true, childList:true, characterData:true});
  }

  function bindHeaderSources(root, pane) {
    if (root.__pzCallUiSourcesBound) return;
    root.__pzCallUiSourcesBound = true;
    sourceObserver = new MutationObserver(() => {
      // These are the only changing source fields needed by the added headers.
      observeHeaderSource(document.getElementById('pzlMeetCount'));
      observeHeaderSource(document.getElementById('pzlCallTitle'));
      observeHeaderSource(document.getElementById('pzlCallElapsed'));
      syncHeaders();
    });
    observeHeaderSource(document.getElementById('pzlMeetCount'));
    observeHeaderSource(document.getElementById('pzlCallTitle'));
    observeHeaderSource(document.getElementById('pzlCallElapsed'));

    // The elapsed element is created only after a call connects. Watch only
    // its immediate parent for that one insertion, never the full call DOM.
    const headerInfo = pane.querySelector('.pzl-meet-head > div');
    if (headerInfo) {
      headerParentObserver = new MutationObserver(() => {
        const elapsed = document.getElementById('pzlCallElapsed');
        if (elapsed) {
          observeHeaderSource(elapsed);
          syncHeaders();
          headerParentObserver.disconnect();
          headerParentObserver = null;
        }
      });
      headerParentObserver.observe(headerInfo, {childList:true});
    }
  }


  let floatingCall = null;
  let callControlsTimer = 0;
  const observedCallTiles = new WeakSet();
  let callRootObserver = null;
  let callGridObserver = null;
  let callBarObserver = null;

  const callSvg = {
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3m-4 0h8"/></svg>',
    mute: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 9v3a3 3 0 0 0 5.1 2.1M15 9V6a3 3 0 0 0-5.8-1M5 11a7 7 0 0 0 12 4.9M19 11a7 7 0 0 1-1 3.6M12 18v3m-4 0h8M3 3l18 18"/></svg>',
    phone: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 4h4l2 5-2.5 1.8a15 15 0 0 0 4.7 4.7L15 13l5 2v4c0 1.1-.9 2-2 2C10 21 3 14 3 6c0-1.1.9-2 2-2Z" transform="rotate(135 12 12)"/></svg>',
    speaker: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4Z"/><path d="M16 9a5 5 0 0 1 0 6m2.5-8.5a8.5 8.5 0 0 1 0 11"/></svg>',
    speakerOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 10v4h4l5 4V6l-5 4H4Z"/><path d="m17 9 5 6m0-6-5 6"/></svg>',
    camera: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="6" width="13" height="12" rx="2"/><path d="m16 10 5-3v10l-5-3z"/></svg>',
    cameraOff: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 8a2 2 0 0 1 2-2h8m3 2 5-3v10l-3-1.8M3 3l18 18M3 11v5a2 2 0 0 0 2 2h9"/></svg>',
    more: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></svg>',
    expand: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4H4v4m0-4 6 6m6 10h4v-4m0 4-6-6M14 4h6v6m0-6-6 6M4 14v6h6"/></svg>'
  };

  function normalizeCallIcons(bar) {
    if (!bar) return;
    bar.querySelectorAll('button[data-call]').forEach(button => {
      const type = button.dataset.call;
      const span = button.querySelector('span');
      if (!span) return;
      let key = '';
      if (type === 'end') key = 'phone';
      else if (type === 'mic-toggle') key = button.classList.contains('off') ? 'mute' : 'mic';
      else if (type === 'speaker-toggle') key = button.classList.contains('off') ? 'speakerOff' : 'speaker';
      else if (type === 'camera-toggle') key = button.classList.contains('off') ? 'cameraOff' : 'camera';
      else if (type === 'more-toggle') key = 'more';
      if (key && span.dataset.pzSvgIcon !== key) {
        span.dataset.pzSvgIcon = key;
        span.innerHTML = callSvg[key];
      }
    });
  }

  function activeCallElements() {
    const pane = document.getElementById('pzlPane-call');
    return {
      pane,
      stage: pane?.querySelector('.pzl-meet-stage'),
      videos: document.getElementById('pzlVideos'),
      bar: document.getElementById('pzlCallBar')
    };
  }

  function setCallControlsVisible(visible, autoHide = true) {
    const root = document.getElementById('pzl');
    if (!root) return;
    if (callControlsTimer) clearTimeout(callControlsTimer);
    callControlsTimer = 0;
    root.classList.toggle('pz-call-controls-visible', !!visible);
    floatingCall?.classList.toggle('pz-call-controls-visible', !!visible);
    if (visible && autoHide) {
      callControlsTimer = setTimeout(() => {
        root.classList.remove('pz-call-controls-visible');
        floatingCall?.classList.remove('pz-call-controls-visible');
        callControlsTimer = 0;
      }, 3600);
    }
  }

  function bindSelfPreviewDrag(root) {
    const videos = document.getElementById('pzlVideos');
    const tile = videos?.querySelector('#pzlVid-me');
    if (!tile || observedCallTiles.has(tile)) return;
    observedCallTiles.add(tile);
    let drag = null;
    tile.addEventListener('pointerdown', event => {
      if (event.button !== undefined && event.button !== 0) return;
      const parentRect = videos.getBoundingClientRect();
      const rect = tile.getBoundingClientRect();
      drag = { id:event.pointerId, dx:event.clientX-rect.left, dy:event.clientY-rect.top, parentRect, width:rect.width, height:rect.height };
      tile.style.setProperty('left', `${Math.max(0,rect.left-parentRect.left)}px`, 'important');
      tile.style.setProperty('top', `${Math.max(0,rect.top-parentRect.top)}px`, 'important');
      tile.style.setProperty('right', 'auto', 'important'); tile.style.setProperty('bottom', 'auto', 'important'); tile.style.setProperty('position', 'absolute', 'important');
      try { tile.setPointerCapture(event.pointerId); } catch (_) {}
    }, {passive:true});
    tile.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      const width = videos.clientWidth, height = videos.clientHeight;
      const left = Math.max(0,Math.min(width-drag.width,event.clientX-drag.parentRect.left-drag.dx));
      const top = Math.max(0,Math.min(height-drag.height,event.clientY-drag.parentRect.top-drag.dy));
      tile.style.setProperty('left', `${left}px`, 'important'); tile.style.setProperty('top', `${top}px`, 'important');
    }, {passive:true});
    const end = event => { if (drag?.id === event.pointerId) drag = null; };
    tile.addEventListener('pointerup', end, {passive:true});
    tile.addEventListener('pointercancel', end, {passive:true});
  }

  function resetSelfPreviewPosition() {
    const tile = document.getElementById('pzlVid-me');
    if (!tile) return;
    ['left','top','right','bottom','position'].forEach(property => tile.style.removeProperty(property));
  }

  function restoreCallElements() {
    const {stage,pane,videos,bar} = activeCallElements();
    resetSelfPreviewPosition();
    if (stage && videos) stage.appendChild(videos);
    if (pane && bar) pane.appendChild(bar);
  }

  function closeFloatingCall(restore = true) {
    if (callControlsTimer) clearTimeout(callControlsTimer);
    callControlsTimer = 0;
    if (restore) restoreCallElements();
    floatingCall?.remove();
    floatingCall = null;
    const root = document.getElementById('pzl');
    root?.classList.remove('pz-call-floating','pz-call-controls-visible');
  }

  function maximizeFloatingCall() {
    if (!floatingCall) return;
    closeFloatingCall(true);
    const opener = window.PZOpenCallPane;
    if (typeof opener === 'function') opener();
    else {
      const root = document.getElementById('pzl');
      const pane = document.getElementById('pzlPane-call');
      if (root && pane) {
        root.classList.add('pzl-call-mode');
        pane.hidden = false;
        const main = root.querySelector(':scope > main');
        main?.querySelectorAll(':scope > section').forEach(section => { if (section !== pane) section.hidden = true; });
      }
    }
  }

  function makeFloatingCallWindow() {
    if (floatingCall) return;
    const root = document.getElementById('pzl');
    const {pane,videos,bar} = activeCallElements();
    if (!root || !pane || !videos || !bar) return;
    const hasVideoCall = root.classList.contains('pzl-video-call-mode') || root.classList.contains('pzl-group-video-mode');
    if (!hasVideoCall) return;
    const direct = root.classList.contains('pzl-direct-call-mode');
    resetSelfPreviewPosition();
    const title = document.getElementById('pzlCallTitle')?.textContent?.trim() || (direct ? 'Cuộc gọi riêng' : 'Cuộc gọi nhóm');
    const floating = document.createElement('section');
    floating.className = `pz-call-float-window ${direct ? 'direct' : 'group'}`;
    floating.setAttribute('aria-label','Cửa sổ cuộc gọi video nổi');
    floating.innerHTML = `<div class="pz-call-float-head"><b></b><button type="button" data-pz-call-maximize="1" aria-label="Mở rộng cuộc gọi" title="Mở rộng cuộc gọi">${callSvg.expand}</button></div><div class="pz-call-float-body"></div>`;
    floating.querySelector('.pz-call-float-head b').textContent = title;
    const body = floating.querySelector('.pz-call-float-body');
    root.appendChild(floating);
    body.appendChild(videos);
    body.appendChild(bar);
    floatingCall = floating;
    root.classList.add('pz-call-floating');
    setCallControlsVisible(false,false);
    // Restore the screen the member was viewing before the call, without ending media.
    const minimize = pane.querySelector('.pzl-meet-minimize[data-call-lobby]') || pane.querySelector('[data-call-lobby]');
    if (minimize) minimize.click();
    bindSelfPreviewDrag(root);
    bindCallWindowDrag(floating);
  }

  function positionFloatingCall(floating,x,y) {
    const width=floating.offsetWidth,height=floating.offsetHeight;
    const left=Math.max(4,Math.min(window.innerWidth-width-4,x));
    const top=Math.max(4,Math.min(window.innerHeight-height-4,y));
    floating.style.setProperty('--vt-call-left',left+'px');
    floating.style.setProperty('--vt-call-top',top+'px');
    floating.style.setProperty('--vt-call-right','auto');
  }
  window.addEventListener('resize',()=>{
    if(!floatingCall)return;
    const rect=floatingCall.getBoundingClientRect();
    if(floatingCall.style.getPropertyValue('--vt-call-left') || rect.bottom>window.innerHeight || rect.right>window.innerWidth)
      positionFloatingCall(floatingCall,rect.left,rect.top);
  },{passive:true});
  function bindCallWindowDrag(floating) {
    const head = floating.querySelector('.pz-call-float-head');
    if (!head || head.dataset.dragBound) return;
    head.dataset.dragBound = '1';
    let drag = null;
    head.addEventListener('pointerdown', event => {
      if (event.target.closest('button') || (event.button !== undefined && event.button !== 0)) return;
      const rect = floating.getBoundingClientRect();
      drag = {id:event.pointerId,dx:event.clientX-rect.left,dy:event.clientY-rect.top};
      positionFloatingCall(floating,rect.left,rect.top);
      try { head.setPointerCapture(event.pointerId); } catch (_) {}
    });
    head.addEventListener('pointermove', event => {
      if (!drag || drag.id !== event.pointerId) return;
      positionFloatingCall(floating,event.clientX-drag.dx,event.clientY-drag.dy);
    });
    const end = event => { if (drag?.id === event.pointerId) drag = null; };
    head.addEventListener('pointerup',end); head.addEventListener('pointercancel',end);
  }

  function bindCallInteractions(root) {
    if (root.__pzCallInteractionsBound) return;
    root.__pzCallInteractionsBound = true;
    root.addEventListener('click', event => {
      const floatButton = event.target.closest('[data-pz-call-float]');
      if (floatButton) {
        event.preventDefault(); event.stopPropagation();
        makeFloatingCallWindow();
        return;
      }
      const maximizeButton = event.target.closest('[data-pz-call-maximize]');
      if (maximizeButton) {
        event.preventDefault(); event.stopPropagation();
        maximizeFloatingCall();
        return;
      }
      const callButton = event.target.closest('#pzlCallBar button[data-call]');
      if (callButton) { setCallControlsVisible(true,true); return; }
      const floatWindow = event.target.closest('.pz-call-float-window');
      if (floatWindow && !event.target.closest('.pz-call-float-head')) {
        const wasVisible = floatWindow.classList.contains('pz-call-controls-visible');
        setCallControlsVisible(!wasVisible,true);
        return;
      }
      const inStage = event.target.closest('#pzlPane-call .pzl-meet-stage');
      if (inStage && root.classList.contains('pzl-call-mode') && (root.classList.contains('pzl-video-call-mode') || root.classList.contains('pzl-group-video-mode'))) {
        const wasVisible = root.classList.contains('pz-call-controls-visible');
        setCallControlsVisible(!wasVisible,true);
      }
    }, true);

    // Keep the controls hidden at entry, then show them only after a deliberate tap.
    root.addEventListener('pointerdown', event => {
      if (event.target.closest('#pzlCallBar button[data-call]')) setCallControlsVisible(true,true);
    }, true);
    const bar = document.getElementById('pzlCallBar');
    if (bar && !callBarObserver) {
      callBarObserver = new MutationObserver(() => {
        normalizeCallIcons(bar);
        if (!bar.querySelector('button[data-call="end"]') && floatingCall) closeFloatingCall(true);
      });
      callBarObserver.observe(bar,{childList:true,subtree:true,attributes:true,attributeFilter:['class','aria-label']});
      normalizeCallIcons(bar);
    }
    const videos = document.getElementById('pzlVideos');
    if (videos && !callGridObserver) {
      callGridObserver = new MutationObserver(() => bindSelfPreviewDrag(root));
      callGridObserver.observe(videos,{childList:true,subtree:true});
      bindSelfPreviewDrag(root);
    }
    if (!callRootObserver) {
      callRootObserver = new MutationObserver(() => {
        const videoActive = root.classList.contains('pzl-video-call-mode') || root.classList.contains('pzl-group-video-mode');
        if (!videoActive && floatingCall) closeFloatingCall(true);
      });
      callRootObserver.observe(root,{attributes:true,attributeFilter:['class']});
    }
  }

  function init() {
    const root = document.getElementById('pzl');
    const pane = document.getElementById('pzlPane-call');
    if (!root || !pane) return false;
    if (boundRoot === root) return true;
    if (boundRoot) {
      closeFloatingCall(false);
      for(const observer of [sourceObserver,headerParentObserver,callBarObserver,callGridObserver,callRootObserver]) observer?.disconnect();
      sourceObserver=headerParentObserver=callBarObserver=callGridObserver=callRootObserver=null;
    }
    boundRoot = root;
    ensureHeaders();
    bindHeaderSources(root, pane);
    bindCallInteractions(root);
    syncHeaders();
    return true;
  }

  // #pzl is appended directly to body by the lobby module. Wait only for that
  // one insertion; do not observe every nested chat/video mutation on the page.
  init();
  if(document.body){
    const bootObserver=new MutationObserver(()=> {
      if(boundRoot?.isConnected)return;
      if(!init()&&boundRoot){
        closeFloatingCall(false);
        for(const observer of [sourceObserver,headerParentObserver,callBarObserver,callGridObserver,callRootObserver]) observer?.disconnect();
        sourceObserver=headerParentObserver=callBarObserver=callGridObserver=callRootObserver=null;
        boundRoot=null;
      }
    });
    bootObserver.observe(document.body,{childList:true});
  }
})();
