/* PEAKZONE 29 — Sảnh Trà Đá guest homepage redesign.
 * Presentation layer only: uses current guest-home, Lobby, state.matches and Community APIs.
 * Does not write database state, add APIs, or change matchmaking rules.
 */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = value => String(value == null ? '' : value).replace(/[&<>"']/g, ch => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' }[ch]));
  const initials = value => String(value || 'VT').trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || 'VT';
  let ticketActionBusy = false;
  const style = document.createElement('style');
  style.id = 'pz-lounge-home-redesign-styles';
  style.textContent = `
    body.pz-guest-mode { background:#06142c !important; color:#eff6ff; }
    body.pz-guest-mode #mainApp main { padding:0 0 calc(190px + env(safe-area-inset-bottom,0px)) !important; }
    body.pz-guest-mode #guestHomeCard { display:grid !important; grid-template-columns:minmax(0,1fr); gap:12px; width:100%; max-width:1180px; margin:0 auto !important; padding:8px 14px calc(150px + env(safe-area-inset-bottom,0px)) !important; background:transparent !important; color:#eaf3ff; }
    body.pz-guest-mode #guestHomeCard > * { min-width:0; margin:0 !important; }
    body.pz-guest-mode #guestHomeCard .pz-home-legacy-welcome { display:none !important; }
    body.pz-guest-mode #guestHomeCard .pz-guest-bottom-nav { display:none !important; }
    body.pz-guest-mode #guestHomeCard .pz-home-legacy-queue { display:none !important; }
    .pz-home-header { position:sticky; top:0; z-index:42; display:flex; align-items:center; justify-content:space-between; gap:12px; min-height:88px; padding:10px 2px 12px; background:linear-gradient(115deg,#06132b 0%,#092d61 58%,#073a78 100%); border-bottom:1px solid rgba(93,163,255,.18); }
    .pz-home-brand-lockup { display:flex; align-items:center; gap:12px; min-width:0; }
    .pz-home-brand-logo { flex:0 0 62px; width:62px; height:62px; object-fit:contain; filter:drop-shadow(0 5px 12px #0008); }
    .pz-home-brand-divider { width:1px; height:56px; background:rgba(191,219,254,.58); }
    .pz-home-brand-title { display:flex; flex-direction:column; min-width:0; color:#fff; }
    .pz-home-brand-title b { font-size:clamp(20px,5vw,30px); line-height:1.1; font-weight:900; letter-spacing:-.035em; }
    .pz-home-brand-title small { margin-top:5px; color:#c9d9ef; font-size:11px; line-height:1.3; white-space:normal; }
    .pz-home-head-actions { display:flex; align-items:center; gap:8px; flex:0 0 auto; }
    .pz-home-icon-btn,.pz-home-user-avatar { width:46px; height:46px; border-radius:50%; border:1px solid rgba(148,197,255,.42); display:grid; place-items:center; background:rgba(12,68,130,.7); color:#fff; font-size:20px; }
    .pz-home-user-avatar { box-sizing:border-box; aspect-ratio:1 / 1; flex:0 0 auto; overflow:hidden; padding:0; border:2px solid #fbbf24; background:#1d4b7b; font-size:13px; font-weight:900; }
    .pz-home-user-avatar img { display:block; width:100% !important; height:100% !important; max-width:none; border-radius:50%; object-fit:cover; object-position:center; }
    .pz-home-attendance { display:grid; grid-template-columns:58px minmax(0,1fr); gap:12px; align-items:center; min-height:126px; padding:16px; border:2px solid #fbbf24; border-radius:24px; background:linear-gradient(115deg,#ff9d00 0%,#f97300 56%,#e65c00 100%); box-shadow:0 12px 28px rgba(249,115,22,.17); color:white; }
    .pz-home-attendance-icon { display:grid; place-items:center; width:54px; height:54px; border-radius:17px; background:rgba(255,255,255,.16); font-size:39px; }
    .pz-home-attendance-copy { display:flex; flex-direction:column; gap:4px; min-width:0; }
    .pz-home-attendance-copy b { color:#fff; font-size:clamp(18px,4.6vw,25px); line-height:1.08; font-weight:950; letter-spacing:.01em; }
    .pz-home-attendance-copy strong { font-size:14px; line-height:1.25; font-weight:800; }
    .pz-home-attendance-copy small { color:#fff8ec; font-size:11px; line-height:1.35; overflow-wrap:anywhere; }
    .pz-home-attendance > button { grid-column:1/-1; min-height:48px; padding:10px 15px; border:0; border-radius:999px; background:#fff; color:#db5b00; font-size:14px; font-weight:950; box-shadow:0 4px 13px rgba(119,44,0,.2); }
    .pz-home-attendance > button:disabled { opacity:.7; }
    .pz-home-queue { padding:16px; border:1.5px solid #2787e9; border-radius:24px; background:radial-gradient(ellipse at 0 0,rgba(0,112,255,.29),transparent 53%),linear-gradient(145deg,#0b2c5a,#0c1d3b 65%,#09162e); box-shadow:0 10px 26px rgba(0,0,0,.2); }
    .pz-home-queue-head { display:flex; align-items:center; justify-content:space-between; gap:10px; }
    .pz-home-queue-status { display:flex; align-items:flex-start; gap:11px; min-width:0; }
    .pz-home-queue-status i,.pz-home-online-dot { flex:0 0 13px; width:13px; height:13px; margin-top:5px; border-radius:50%; background:#20e68a; box-shadow:0 0 0 5px rgba(32,230,138,.1); }
    .pz-home-queue-status b { display:block; color:#fff; font-size:19px; font-weight:900; line-height:1.2; }
    .pz-home-queue-status small { display:block; margin-top:5px; color:#c5d5ec; font-size:12px; line-height:1.35; }
    .pz-home-queue-head > button { flex:0 0 auto; min-height:40px; padding:8px 12px; border:1px solid rgba(125,185,255,.45); border-radius:999px; background:rgba(31,91,160,.6); color:#fff; font-size:12px; font-weight:850; }
    .pz-home-queue-body { display:grid; grid-template-columns:minmax(0,1fr) minmax(112px,.62fr); align-items:center; gap:10px; margin:20px 0 16px; }
    .pz-home-avatar-stack { display:flex; align-items:center; min-height:48px; padding-left:2px; }
    .pz-home-avatar { position:relative; display:grid; place-items:center; box-sizing:border-box; aspect-ratio:1 / 1; width:43px; height:43px; flex:0 0 43px; overflow:hidden; margin-left:-4px; padding:0; border:2px solid #dceeff; border-radius:50%; background:linear-gradient(145deg,#d9efff,#719ec8); color:#123252; font-size:11px; font-weight:900; }
    .pz-home-avatar:first-child { margin-left:0; }
    .pz-home-avatar img { display:block; width:100% !important; height:100% !important; max-width:none; border-radius:50%; object-fit:cover; object-position:center; }
    .pz-home-avatar-empty { color:#9db9db; background:rgba(12,35,69,.75); border-color:#3987d4; }
    .pz-home-avatar-more { color:#fff; background:#0d2446; border-color:#3688dd; font-size:14px; }
    .pz-home-waiting-count { display:block; margin-top:6px; color:#fff; font-size:26px; line-height:1.05; font-weight:950; }
    .pz-home-waiting-count small { font-size:13px; font-weight:650; }
    .pz-home-waiting-time { display:flex; flex-direction:column; align-items:center; justify-content:center; min-height:90px; padding-left:12px; border-left:1px solid rgba(147,197,253,.5); text-align:center; }
    .pz-home-waiting-time span { color:#fbbf24; font-size:25px; }
    .pz-home-waiting-time b { margin-top:4px; color:white; font-size:clamp(20px,5vw,29px); font-weight:950; font-variant-numeric:tabular-nums; }
    .pz-home-waiting-time small { margin-top:3px; color:#c9d8ec; font-size:11px; }
    .pz-home-queue-foot { display:flex; align-items:center; justify-content:space-between; gap:8px; padding-top:12px; border-top:1px solid rgba(148,190,236,.18); }
    .pz-home-queue-foot span { color:#b9cae2; font-size:10px; }
    .pz-home-queue-foot button { min-height:38px; padding:7px 13px; border-radius:999px; border:1px solid rgba(148,197,255,.4); background:rgba(30,64,110,.68); color:#fff; font-size:11px; font-weight:800; }
    #guestHomeCard #gSecLive.pz-home-matches { min-width:0; padding:15px !important; border:1px solid rgba(76,135,213,.36) !important; border-radius:22px !important; background:linear-gradient(145deg,#12294d,#0a1b35) !important; box-shadow:0 8px 22px rgba(0,0,0,.16); }
    #guestHomeCard #gSecLive.pz-home-matches > h3 { color:#fff !important; font-size:17px !important; font-weight:900 !important; }
    #guestHomeCard #gSecLive.pz-home-matches .text-\[11px\].uppercase { letter-spacing:.04em; }
    #guestHomeCard #gSecLive.pz-home-matches .rounded-xl { border-radius:14px; }
    .pz-home-side-card { min-width:0; overflow:hidden; border:1px solid rgba(76,135,213,.32); border-radius:22px; background:linear-gradient(150deg,#112849,#0c1c36); box-shadow:0 8px 22px rgba(0,0,0,.15); }
    .pz-home-side-heading { display:flex; align-items:center; gap:8px; min-height:53px; padding:12px 14px; border-bottom:1px solid rgba(148,190,236,.16); color:#fff; }
    .pz-home-side-heading b { font-size:14px; font-weight:900; }
    .pz-home-side-heading button { margin-left:auto; color:#e3efff; font-size:11px; font-weight:750; }
    .pz-home-side-icon { display:grid; place-items:center; width:27px; height:27px; border-radius:9px; background:#0877da; color:white; font-size:17px; }
    .pz-home-feed-body { padding:13px; }
    .pz-home-feed-author { display:flex; align-items:center; gap:9px; min-width:0; }
    .pz-home-feed-author .pz-home-avatar { width:38px; height:38px; flex-basis:38px; }
    .pz-home-feed-author b { display:block; min-width:0; overflow:hidden; color:#fff; font-size:12px; text-overflow:ellipsis; white-space:nowrap; }
    .pz-home-feed-author small { display:block; margin-top:2px; color:#a9bed6; font-size:10px; }
    .pz-home-feed-copy { display:-webkit-box; margin:10px 0; overflow:hidden; color:#e5effb; font-size:12px; line-height:1.45; white-space:pre-wrap; overflow-wrap:anywhere; -webkit-box-orient:vertical; -webkit-line-clamp:3; }
    .pz-home-feed-media { display:block; width:100%; max-height:180px; aspect-ratio:16/9; object-fit:cover; border-radius:12px; background:#07172b; }
    .pz-home-feed-meta { display:flex; justify-content:space-between; gap:8px; margin-top:9px; color:#b5c8e0; font-size:10px; }
    .pz-home-feed-body button { width:100%; min-height:40px; margin-top:10px; padding:8px 12px; border-radius:999px; background:#0c65b7; color:white; font-size:12px; font-weight:850; }
    .pz-home-side-heading .pz-home-online-dot { margin:0; flex-basis:11px; width:11px; height:11px; }
    .pz-home-side-heading small { margin-left:auto; color:#c4d5ed; font-size:11px; }
    .pz-home-online-list { display:grid; gap:1px; padding:6px 12px 10px; }
    .pz-home-online-row { display:flex; align-items:center; gap:10px; min-height:49px; color:#ecf5ff; font-size:12px; }
    .pz-home-online-row .pz-home-avatar { width:36px; height:36px; flex-basis:36px; font-size:10px; }
    .pz-home-online-row > span:nth-child(2) { min-width:0; flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
    .pz-home-online-row i { width:8px; height:8px; flex:0 0 8px; border-radius:50%; background:#20e68a; }
    .pz-home-empty { padding:8px 2px; color:#9fb2cc; font-size:11px; line-height:1.4; }
    .pz-home-online > button { display:block; width:100%; padding:10px; color:#dcecff; font-size:11px; }
    .pz-home-utilities { border:1px solid rgba(106,155,211,.26); border-radius:18px; background:#0d203d; color:#e8f2ff; }
    .pz-home-utilities > summary { display:flex; align-items:center; justify-content:space-between; min-height:49px; padding:0 14px; list-style:none; cursor:pointer; font-size:13px; font-weight:850; }
    .pz-home-utilities > summary::-webkit-details-marker { display:none; }
    .pz-home-utility-links { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:8px; padding:0 12px 13px; }
    .pz-home-utility-links button { min-height:44px; padding:8px; border:1px solid rgba(148,190,236,.2); border-radius:12px; background:#132b4c; color:#e8f2ff; font-size:11px; font-weight:750; text-align:left; }
    .pz-home-secondary-section { grid-column:1/-1; }
    .pz-home-legacy-nav { display:none !important; }
    .pz-home-sticky-ticket { position:fixed; left:50%; bottom:calc(82px + env(safe-area-inset-bottom,0px)); z-index:80; width:min(540px,calc(100% - 24px)); transform:translateX(-50%); padding:0; pointer-events:none; }
    .pz-home-sticky-ticket button { display:flex; align-items:center; justify-content:center; gap:12px; width:100%; min-height:56px; padding:9px 16px; border:1px solid #ffc34f; border-radius:18px; background:linear-gradient(110deg,#ffad08,#f47700); color:#fff; box-shadow:0 8px 24px rgba(249,115,22,.26); pointer-events:auto; text-align:left; }
    .pz-home-sticky-ticket button:active { transform:scale(.985); }
    .pz-home-sticky-ticket button:disabled { opacity:.75; }
    .pz-home-ticket-symbol { display:grid; place-items:center; width:34px; height:34px; flex:0 0 34px; border-radius:50%; background:rgba(255,255,255,.2); font-size:21px; font-weight:950; }
    .pz-home-sticky-ticket button > span:nth-child(2) { display:flex; flex-direction:column; gap:2px; }
    .pz-home-sticky-ticket b { font-size:14px; line-height:1.2; font-weight:950; }
    .pz-home-sticky-ticket small { font-size:10px; color:#fff7e8; line-height:1.2; }
    .pz-home-sticky-ticket button.is-social { background:linear-gradient(110deg,#166b9d,#124b84); border-color:#61b5ef; }
    body.pz-guest-mode .pz-home-bottom-nav { position:fixed; left:50%; bottom:calc(7px + env(safe-area-inset-bottom,0px)); z-index:85; display:grid; grid-template-columns:repeat(4,minmax(0,1fr)); align-items:center; gap:3px; width:min(620px,calc(100% - 16px)); min-height:66px; padding:6px 7px; border:1px solid rgba(121,171,227,.4); border-radius:22px; background:rgba(7,22,45,.97); box-shadow:0 12px 32px rgba(0,0,0,.42); transform:translateX(-50%); }
    body.pz-guest-mode .pz-home-bottom-nav button { display:flex; flex-direction:column; align-items:center; justify-content:center; gap:3px; min-width:0; min-height:50px; padding:4px 2px; border:0; border-radius:13px; background:transparent; color:#c6d5e8; }
    body.pz-guest-mode .pz-home-bottom-nav button span { font-size:21px; line-height:1; }
    body.pz-guest-mode .pz-home-bottom-nav button small { font-size:10px; line-height:1.1; font-weight:750; white-space:nowrap; }
    body.pz-guest-mode .pz-home-bottom-nav button.is-active { color:#ffb51c; }
    body.pz-guest-mode .pz-home-bottom-nav button.is-active span { filter:drop-shadow(0 2px 6px rgba(255,179,0,.28)); }
    body.pz-guest-mode .pz-home-bottom-nav button.pz-home-plus { width:62px; height:62px; justify-self:center; margin-top:-20px; border:3px solid #ffd04e; border-radius:50%; background:linear-gradient(145deg,#ffb800,#f47700); color:white; box-shadow:0 5px 16px rgba(249,115,22,.3); }
    body.pz-guest-mode .pz-home-bottom-nav button.pz-home-plus span { font-size:39px; font-weight:350; line-height:.8; }
    body.pz-guest-mode .pz-home-bottom-nav button.pz-home-plus small { display:none; }
    body.pz-guest-mode #guestHomeCard .pz-home-sticky-ticket.pz-tab-off { display:none !important; }
    @media (min-width:900px) {
      body.pz-guest-mode #mainApp main { padding-left:22px !important; padding-right:22px !important; }
      body.pz-guest-mode #guestHomeCard { grid-template-columns:minmax(0,1fr) minmax(260px,310px); grid-template-areas:"header header" "attendance attendance" "queue queue" "matches feed" "matches online" "utilities utilities"; align-items:start; gap:14px; max-width:1180px; padding-left:0 !important; padding-right:0 !important; }
      #pzLoungeHomeHeader { grid-area:header; }
      #pzHomeAttendance { grid-area:attendance; grid-template-columns:68px minmax(0,1fr) auto; min-height:118px; }
      #pzHomeAttendance > button { grid-column:auto; min-width:180px; }
      #pzHomeQueue { grid-area:queue; }
      #gSecLive { grid-area:matches; }
      #pzHomeFeed { grid-area:feed; }
      #pzHomeOnline { grid-area:online; }
      #pzHomeUtilities { grid-area:utilities; }
      .pz-home-secondary-section { grid-column:1/-1; }
      .pz-home-sticky-ticket { bottom:calc(88px + env(safe-area-inset-bottom,0px)); }
      body.pz-guest-mode .pz-home-bottom-nav { width:min(620px,calc(100% - 36px)); }
    }
    @media (max-width:420px) {
      body.pz-guest-mode #guestHomeCard { padding-left:10px !important; padding-right:10px !important; gap:10px; }
      .pz-home-header { min-height:76px; gap:7px; }
      .pz-home-brand-logo { width:54px; height:54px; flex-basis:54px; }
      .pz-home-brand-lockup { gap:8px; }
      .pz-home-brand-divider { height:48px; }
      .pz-home-brand-title small { font-size:9px; }
      .pz-home-head-actions { gap:5px; }
      .pz-home-icon-btn,.pz-home-user-avatar { width:38px; height:38px; }
      .pz-home-attendance { padding:13px; grid-template-columns:46px minmax(0,1fr); gap:8px; }
      .pz-home-attendance-icon { width:44px; height:44px; font-size:31px; }
      .pz-home-attendance-copy b { font-size:18px; }
      .pz-home-attendance-copy strong { font-size:12px; }
      .pz-home-attendance-copy small { font-size:10px; }
      .pz-home-queue { padding:13px; }
      .pz-home-queue-status b { font-size:17px; }
      .pz-home-queue-head > button { padding:7px 9px; font-size:10px; }
      .pz-home-avatar { width:38px; height:38px; flex-basis:38px; }
      .pz-home-waiting-time { min-width:100px; }
      .pz-home-waiting-count { font-size:23px; }
      .pz-home-queue-foot span { max-width:55%; }
    }
    @media (prefers-reduced-motion:reduce) {
      .pz-home-sticky-ticket button,.pz-home-bottom-nav button { transition:none !important; }
    }
  `;
  style.textContent += `
    /* Prevent flex shrink / global image rules from flattening online-member avatars. */
    #pzHomeOnline .pz-home-online-row{display:flex!important;align-items:center!important;min-width:0!important;}
    #pzHomeOnline .pz-home-online-row>.pz-home-avatar{display:grid!important;place-items:center!important;box-sizing:border-box!important;width:48px!important;height:48px!important;min-width:48px!important;max-width:48px!important;min-height:48px!important;max-height:48px!important;flex:0 0 48px!important;aspect-ratio:1/1!important;overflow:hidden!important;border-radius:50%!important;}
    #pzHomeOnline .pz-home-online-row>.pz-home-avatar>img{display:block!important;width:100%!important;height:100%!important;min-width:100%!important;min-height:100%!important;max-width:none!important;max-height:none!important;object-fit:cover!important;object-position:center!important;border-radius:50%!important;}
  `;
  style.textContent += `
    html body #pzl #pzlPane-game .pz-game-page-inner :is(.pz-game-head,.pz-game-status,.pz-game-select-banner,.pz-game-select-note,.pz-opponent-empty){
      background:linear-gradient(125deg,#103970,#061c42 72%)!important;color:white!important;border:1px solid #285ea2!important;border-radius:18px!important}
    html body #pzl #pzlPane-game .pz-live-game-inner .pz-board-frame{box-shadow:0 0 0 2px #356ab4,0 12px 32px #0005!important}
    html body #pzl #pzlPane-game .pz-game-status .pz-live-dot{background:#31ee99;box-shadow:0 0 8px #31ee9980}
    /* Shared lounge surfaces, scoped away from court management. */
    body.pz-guest-mode:not(.pz-peakzone-main-home) #guestHomeCard,
    #pzl:has(#pzlPane-list:not([hidden])) > main,
    #pzCommunityRoot .pzc-shell,#pzlPane-chat .pzl-conversations{
      background:radial-gradient(ellipse at 95% 0%,#0a3473,transparent 48%),#020f29!important;color:#f6faff}
    body:not(.pz-peakzone-main-home) #pzLoungeHomeHeader,
    #pzl:has(#pzlPane-list:not([hidden])) > header,#pzCommunityRoot .pzc-top,#pzl #pzlPane-chat .vt-chat-list-header{
      background:linear-gradient(135deg,#020f29 35%,#072455 35%,#062056 54%,#0b3975 54%,#061b42 78%)!important;
      border-bottom:1px solid #235591!important;color:white!important}
    body:not(.pz-peakzone-main-home) #guestHomeCard :is(#pzHomeQueue,#pzHomeOnline,#pzHomeFeed,#pzHomeUtilities,#gSecLive,#gSecProfile),
    #pzl #pzlPane-list #pzlCheckinCard,#pzCommunityRoot #pzcPosts .pzc-post{
      background:linear-gradient(135deg,#0d3470,#061c42 65%,#051637)!important;border:1px solid #245ba1!important;
      border-radius:18px!important;color:#f6faff!important;box-shadow:0 6px 18px #0003!important}
    #pzl #pzlPane-list #pzlMembers>.row{background:#091f48!important;border-color:#214c87!important;color:white!important}
    body:not(.pz-peakzone-main-home) #pzHomeAttendance{
      background:linear-gradient(118deg,#ff9e00,#f56600 60%,#dd4d00 60%,#ff8700)!important;border:1px solid #ffcf52!important;border-radius:18px}
    body:not(.pz-peakzone-main-home) #pzHomeAttendance>button{color:#a63800;background:white;min-height:44px}
    #pzl #pzlLobbyStatus #pzlStart.start:not(.on):not(.locked):not(:disabled){background:linear-gradient(#ffb509,#ff7100)!important;color:#2b1500!important;border-radius:26px!important;border:1px solid #ffcf52!important}
    body:not(.pz-peakzone-main-home) #pzHomeBottomNav,#pzCommunityRoot .pzc-bottom-nav,#pzl .vt-chat-bottom-nav{
      background:#031535!important;border-top:1px solid #28598f!important;box-shadow:0 -6px 20px #0003!important}
    #pzHomeBottomNav button.is-active{box-shadow:inset 0 3px #ffae00;color:#ffbd20!important;border-radius:5px}
    @media(min-width:380px) and (max-width:899px){
      body:not(.pz-peakzone-main-home) #pzHomeAttendance{grid-template-columns:40px minmax(0,1fr) auto;gap:8px;min-height:94px;padding:12px}
      #pzHomeAttendance .pz-home-attendance-icon{width:40px;height:40px;font-size:28px}
      #pzHomeAttendance .pz-home-attendance-copy b{font-size:16px}
      #pzHomeAttendance .pz-home-attendance-copy strong{font-size:12px}
      #pzHomeAttendance>button{grid-column:auto;padding:8px 10px;font-size:11px}
    }
    @media(max-width:379px){
      #pzLoungeHomeHeader .pz-home-brand-title b{font-size:16px}
      #pzLoungeHomeHeader .pz-home-brand-logo{width:40px;height:40px;flex-basis:40px}
      #pzLoungeHomeHeader .pz-home-brand-lockup{gap:5px}
    }
  `;
  if (!document.getElementById(style.id)) document.head.appendChild(style);
  const getSession = () => window.session || {};
  const getState = () => { try { return typeof state !== 'undefined' && state ? state : (window.state || {}); } catch (_) { return window.state || {}; } };
  const isGuest = () => getSession().role === 'guest';
  const getRoom = () => {
    const s = getSession(), st = getState();
    const rooms = Array.isArray(st.rooms) ? st.rooms : [];
    return rooms.find(room => room.id === s.roomId || String(room.code || '').toUpperCase() === String(s.roomCode || '').toUpperCase()) || {};
  };
  const status = () => { try { return window.PZLobbyGuestStatus?.() || { active:false, ready:false, social:false }; } catch (_) { return { active:false, ready:false, social:false }; } };
  const fmtTime = value => {
    const n = Number(value) > 0 ? Number(value) : Date.parse(value || '');
    if (!Number.isFinite(n) || n <= 0) return '';
    const elapsed = Math.max(0, Date.now() - n);
    const total = Math.floor(elapsed / 1000);
    const hh = String(Math.floor(total / 3600)).padStart(2, '0');
    const mm = String(Math.floor((total % 3600) / 60)).padStart(2, '0');
    const ss = String(total % 60).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  };
  const memberAvatar = (member, index) => {
    const name = member?.name || 'Thành viên';
    const profile = member?.lobbyMemberId ? window.PZCommunityProfileForMember?.(member.lobbyMemberId) : null;
    const src = profile?.avatar_url || member?.avatar_url || member?.avatarUrl || member?.photo_url || '';
    const safeSrc = typeof src === 'string' && /^(https?:|data:image\/)/i.test(src) ? src : '';
    return `<span class="pz-home-avatar" title="${esc(name)}">${safeSrc ? `<img src="${esc(safeSrc)}" alt="" loading="lazy" decoding="async">` : `<b>${esc(initials(name))}</b>`}</span>`;
  };
  const getWaiting = () => {
    const room = getRoom();
    try { return room.code && typeof window.PZLobbyDisplayWaitingPlayers === 'function' ? window.PZLobbyDisplayWaitingPlayers(room.code) : []; }
    catch (_) { return []; }
  };
  const getOnline = () => {
    const room = getRoom();
    try { return room.code && typeof window.PZLobbyDisplayOnlineMembers === 'function' ? window.PZLobbyDisplayOnlineMembers(room.code) : []; }
    catch (_) { return []; }
  };

  function getTimeSlots() {
    const s = status(), room = getRoom();
    const fromLobby = Array.isArray(s.timeSlots) ? s.timeSlots.filter(Boolean) : [];
    const fromRoom = Array.isArray(room.timeSlots) ? room.timeSlots.filter(Boolean) : [];
    const raw = String(room.timeRange || '').trim();
    const slots = fromLobby.length ? fromLobby : fromRoom.length ? fromRoom : raw ? [raw] : [];
    return slots.length ? slots.map(esc).join(' · ') : 'Khung giờ do sân cập nhật';
  }

  function buildHeader(box) {
    const old = box.querySelector('.pz-guest-topbar');
    old?.remove();
    // renderGuestHomeCard can run repeatedly after profile or lobby updates.
    // Keep one header node instead of prepending duplicate IDs on every render.
    if ($('pzLoungeHomeHeader')) return;
    const session = getSession();
    const name = session.name || 'Thành viên';
    const player = (getState().players || []).find(p => !p.left && String(p.phone || '').replace(/\D/g, '') === String(session.phone || '').replace(/\D/g, ''));
    const avatar = player?.avatar_url || player?.avatarUrl || player?.photo_url || '';
    const avatarHtml = typeof avatar === 'string' && /^https?:/i.test(avatar)
      ? `<img src="${esc(avatar)}" alt="" loading="lazy" decoding="async">`
      : `<b>${esc(initials(name))}</b>`;
    const node = document.createElement('header');
    node.id = 'pzLoungeHomeHeader';
    node.className = 'pz-home-header';
    node.innerHTML = `
      <div class="pz-home-brand-lockup">
        <img class="pz-home-brand-logo" src="/assets/icons/peakzone-v3-transparent-192.png" width="66" height="66" alt="Vân Trì Pickleball Club" decoding="async">
        <span class="pz-home-brand-divider" aria-hidden="true"></span>
        <span class="pz-home-brand-title"><b>Sảnh Trà Đá</b><small>Cùng chơi · Cùng vui · Cùng phát triển</small></span>
      </div>
      <div class="pz-home-head-actions">
        <button type="button" class="pz-home-icon-btn pz-home-main-btn" data-home-main aria-label="Về giao diện trang chủ chính" title="Trang chủ chính · Trực tiếp, Đăng ký, Giải đấu">⌂</button>
        <button type="button" class="pz-home-icon-btn" data-home-community aria-label="Mở bảng tin cộng đồng" title="Bảng tin cộng đồng">✉</button>
        <button type="button" class="pz-home-user-avatar" data-home-profile aria-label="Mở hồ sơ cá nhân" title="Hồ sơ cá nhân">${avatarHtml}</button>
      </div>`;
    box.prepend(node);
    node.querySelector('[data-home-main]')?.addEventListener('click', () => {
      if (typeof window.PZReturnToMainInterface === 'function') window.PZReturnToMainInterface();
      else {
        const root = $('pzl');
        const guestMain = document.body.classList.contains('pz-guest-mode') || window.session?.role === 'guest';
        document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open');
        if (guestMain && $('gSecLive')) {
          if (root) root.hidden = true;
          $('mainApp')?.classList.remove('hidden');
          if (typeof window.scrollGuestSection === 'function') window.scrollGuestSection('gSecLive');
          else $('gSecLive')?.scrollIntoView({ behavior:'smooth', block:'start' });
        } else {
          if (root) root.hidden = false;
          document.getElementById('pzlTab-list')?.click();
        }
      }
    });
    node.querySelector('[data-home-community]')?.addEventListener('click', openCommunity);
    node.querySelector('[data-home-profile]')?.addEventListener('click', () => {
      if (typeof window.VTOpenMyProfile === 'function') {
        Promise.resolve(window.VTOpenMyProfile()).catch(error => console.warn('[PZ lounge profile]', error));
      } else showSection('me');
    });
  }

  function buildAttendance(box) {
    let card = $('pzHomeAttendance');
    if (!card) {
      card = document.createElement('section');
      card.id = 'pzHomeAttendance';
      card.className = 'pz-home-attendance';
      const anchor = $('gSecLive');
      (anchor || box.firstElementChild)?.before(card);
    }
    const s = status();
    const attended = !!s.active && !s.dailyResetRequired && !s.social;
    card.innerHTML = `
      <div class="pz-home-attendance-icon" aria-hidden="true">🎟</div>
      <div class="pz-home-attendance-copy">
        <b>ĐIỂM DANH XÉ VÉ</b>
        <strong>${attended ? 'Bạn đã điểm danh hôm nay' : 'Bạn đã đến sân hôm nay?'}</strong>
        <small>◷ ${getTimeSlots()}</small>
      </div>
      <button type="button" data-home-checkin>${attended ? 'ĐÃ ĐIỂM DANH' : 'ĐIỂM DANH NGAY'}</button>`;
    card.querySelector('[data-home-checkin]')?.addEventListener('click', async event => {
      const button = event.currentTarget;
      if (button.disabled) return;
      button.disabled = true;
      button.textContent = 'ĐANG MỞ…';
      try { await window.PZLobbyOpen?.(); }
      catch (error) { console.warn('[PZ home check-in]', error); }
      finally { button.disabled = false; refreshHome(); }
    });
  }

  function buildQueue(box) {
    let card = $('pzHomeQueue');
    if (!card) {
      card = document.createElement('section');
      card.id = 'pzHomeQueue';
      card.className = 'pz-home-queue';
      const anchor = $('gSecLive');
      (anchor || $('pzHomeAttendance') || box.firstElementChild)?.before(card);
    }
    const s = status();
    const waiting = getWaiting();
    const time = s.ready ? fmtTime(s.queueStartedAt || s.ticketStartedAt) : ''; 
    const online = waiting.filter(member => member.lobbyOnline !== false);
    const display = waiting.slice(0, 5);
    const stateTitle = s.social ? 'Đang ở Sảnh Trà Đá' : s.ready ? 'Đang chờ ghép trận' : s.active ? 'Đã điểm danh · Chưa xé vé' : 'Phòng chờ ghép trận';
    const stateCopy = s.social ? 'Bạn đang tham gia giao lưu tự do.' : s.ready ? 'Bạn đang có mặt trong danh sách chờ ghép trận.' : s.active ? 'Bật xé vé để tham gia hàng chờ.' : 'Điểm danh trước, sau đó bắt đầu xé vé để vào hàng chờ.';
    card.innerHTML = `
      <div class="pz-home-queue-head">
        <div class="pz-home-queue-status"><i></i><div><b>${stateTitle}</b><small>${stateCopy}</small></div></div>
        <button type="button" data-home-lobby>Chi tiết <span aria-hidden="true">›</span></button>
      </div>
      <div class="pz-home-queue-body">
        <div class="pz-home-waiting-people">
          <div class="pz-home-avatar-stack">${display.length ? display.map(memberAvatar).join('') : '<span class="pz-home-avatar pz-home-avatar-empty">—</span>'}${waiting.length > display.length ? `<span class="pz-home-avatar pz-home-avatar-more">+${waiting.length - display.length}</span>` : ''}</div>
          <b class="pz-home-waiting-count">${waiting.length} <small>người đang chờ</small></b>
        </div>
        <div class="pz-home-waiting-time"><span>◷</span><b>${time || '--:--:--'}</b><small>${s.ready ? 'Thời gian xé vé' : 'Thời gian chờ'}</small></div>
      </div>
      <div class="pz-home-queue-foot"><span>${waiting.length ? `${online.length} người đang online trong hàng chờ` : 'Danh sách sẽ cập nhật khi có người sẵn sàng'}</span><button type="button" data-home-lobby>Vào phòng chờ</button></div>`;
    card.querySelectorAll('[data-home-lobby]').forEach(button => button.addEventListener('click', () => window.PZLobbyOpen?.()));
    const legacyQueue = $('gGuestLobbyQueue');
    if (legacyQueue) legacyQueue.classList.add('pz-home-legacy-queue');
  }

  function buildFeedCard(box) {
    let card = $('pzHomeFeed');
    if (!card) {
      card = document.createElement('section');
      card.id = 'pzHomeFeed';
      card.className = 'pz-home-side-card pz-home-feed';
      const live = $('gSecLive');
      (live || $('pzHomeQueue') || box.lastElementChild)?.after(card);
    }
    let latest = null;
    try { latest = window.PZCommunityHomePreview?.()?.[0] || null; } catch (_) {}
    let body = '<div class="pz-home-empty">Bảng tin sẽ hiển thị bài viết thực tế sau khi dữ liệu cộng đồng được tải.</div>';
    if (latest) {
      const author = String(latest.authorName || 'Thành viên');
      const avatar = typeof latest.authorAvatar === 'string' && /^https:\/\//i.test(latest.authorAvatar)
        ? `<img src="${esc(latest.authorAvatar)}" alt="" loading="lazy" decoding="async">`
        : `<b>${esc(initials(author))}</b>`;
      const media = latest.mediaUrl && /^https:\/\//i.test(latest.mediaUrl)
        ? (String(latest.mediaMime || '').startsWith('video/')
          ? `<video class="pz-home-feed-media" controls playsinline preload="none" src="${esc(latest.mediaUrl)}"></video>`
          : `<img class="pz-home-feed-media" src="${esc(latest.mediaUrl)}" alt="Ảnh bài viết cộng đồng" loading="lazy" decoding="async">`)
        : '';
      const when = latest.createdAt && !Number.isNaN(Date.parse(latest.createdAt))
        ? new Date(latest.createdAt).toLocaleString('vi-VN', { day:'2-digit', month:'2-digit', hour:'2-digit', minute:'2-digit' })
        : 'Cộng đồng Vân Trì';
      body = `<div class="pz-home-feed-author"><span class="pz-home-avatar">${avatar}</span><span style="min-width:0;flex:1"><b>${esc(author)}</b><small>${esc(when)}</small></span></div><p class="pz-home-feed-copy">${esc(latest.content || 'Bài viết có nội dung đa phương tiện.')}</p>${media}<div class="pz-home-feed-meta"><span>♥ ${Number(latest.reactionCount) || 0} cảm xúc</span><span>${Number(latest.commentCount) || 0} bình luận</span></div>`;
    }
    card.innerHTML = `
      <div class="pz-home-side-heading"><span class="pz-home-side-icon">▣</span><b>Bảng tin cộng đồng</b><button type="button" data-home-feed-open>Xem tất cả ›</button></div>
      <div class="pz-home-feed-body">${body}<button type="button" data-home-feed-open>${latest ? 'Mở bảng tin cộng đồng' : 'Mở cộng đồng'}</button></div>`;
    card.querySelectorAll('[data-home-feed-open]').forEach(button => button.addEventListener('click', openCommunity));
  }

  function buildOnlineCard(box) {
    let card = $('pzHomeOnline');
    if (!card) {
      card = document.createElement('section');
      card.id = 'pzHomeOnline';
      card.className = 'pz-home-side-card pz-home-online';
      const feed = $('pzHomeFeed');
      (feed || $('gSecLive') || box.lastElementChild)?.after(card);
    }
    const members = getOnline();
    const onlineMembers = members.filter(member => member.online !== false).slice(0, 6);
    card.innerHTML = `
      <div class="pz-home-side-heading"><span class="pz-home-online-dot"></span><b>Thành viên online</b><small>${members.length ? `${members.filter(member => member.online !== false).length} người` : 'Đang đồng bộ'}</small></div>
      <div class="pz-home-online-list">${onlineMembers.length ? onlineMembers.map(member => `<div class="pz-home-online-row">${memberAvatar(member)}<span>${window.PZVerifiedPhoneHtml(member)}</span><i></i></div>`).join('') : '<p class="pz-home-empty">Chưa có dữ liệu thành viên online từ sảnh.</p>'}</div>
      ${members.length > 6 ? '<button type="button" data-home-online-more>Xem thêm⌄</button>' : ''}`;
    card.querySelector('[data-home-online-more]')?.addEventListener('click', () => window.PZLobbyOpen?.());
  }

  function buildUtilityDetails(box) {
    let details = $('pzHomeUtilities');
    if (!details) {
      details = document.createElement('details');
      details.id = 'pzHomeUtilities';
      details.className = 'pz-home-utilities';
      const anchor = $('pzHomeOnline') || $('pzHomeFeed') || $('gSecLive');
      (anchor || box.lastElementChild)?.after(details);
    }
    if (!details.dataset.pzBuilt) {
      details.innerHTML = `
        <summary>Tiện ích và chức năng khác <span aria-hidden="true">⌄</span></summary>
        <div class="pz-home-utility-links">
          <button type="button" data-go-section="gSecRank">🏆 Bảng xếp hạng</button>
          <button type="button" data-go-section="gSecRegister">📝 Đăng ký / đặt sân</button>
          <button type="button" data-go-section="gSecTournament">🎾 Giải đấu</button>
          <button type="button" data-go-section="gSecProfile">👤 Thống kê cá nhân</button>
          <button type="button" data-home-dispatch>🎛 Điều phối trận</button>
          <button type="button" data-home-order>🥤 Gọi đồ</button>
        </div>`;
      details.dataset.pzBuilt = '1';
      details.querySelectorAll('[data-go-section]').forEach(button => button.addEventListener('click', () => showSection(button.dataset.goSection === 'gSecProfile' ? 'me' : button.dataset.goSection)));
      details.querySelector('[data-home-dispatch]')?.addEventListener('click', () => window.PZOpenGuestDispatch?.());
      details.querySelector('[data-home-order]')?.addEventListener('click', () => window.pzOpenGuestOrder?.());
    }

    const quick = box.querySelector('.pz-guest-main-actions');
    const lounge = $('pzLounge');
    const extra = [quick, lounge].filter(Boolean);
    if (document.body.classList.contains('pz-peakzone-main-home')) {
      const live = box.querySelector('#gSecLive');
      extra.forEach(node => { if (node && node.parentElement !== box && live) box.insertBefore(node, live); });
    } else {
      extra.forEach(node => { if (node.parentElement !== details) details.appendChild(node); });
    }
  }

  function buildStickyAction(box) {
    let dock = $('pzGuestStickyTicket');
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'pzGuestStickyTicket';
      dock.className = 'pz-home-sticky-ticket';
      dock.innerHTML = '<button type="button" id="pzGuestStickyTicketButton"><span class="pz-home-ticket-symbol" aria-hidden="true">▶</span><span><b>BẮT ĐẦU XÉ VÉ</b><small>Nhấn để bắt đầu chờ ghép trận</small></span></button>';
      const legacyNav = box.querySelector('.pz-guest-bottom-nav');
      (legacyNav || box.lastElementChild)?.before(dock);
    }
    const button = $('pzGuestStickyTicketButton');
    if (button && !button.dataset.bound) {
      button.dataset.bound = '1';
      button.addEventListener('click', handleTicketAction);
    }
    updateStickyAction();
  }

  function updateStickyAction() {
    const button = $('pzGuestStickyTicketButton');
    if (!button) return;
    const s = status();
    const copy = button.querySelector('span:nth-child(2)');
    const symbol = button.querySelector('.pz-home-ticket-symbol');
    if (s.social) {
      if (symbol) symbol.textContent = '🍵';
      if (copy) copy.innerHTML = '<b>VÀO SẢNH GIAO LƯU</b><small>Chat và kết nối cùng thành viên</small>';
      button.classList.add('is-social');
    } else if (s.ready) {
      if (symbol) symbol.textContent = 'Ⅱ';
      if (copy) copy.innerHTML = '<b>TẠM DỪNG XÉ VÉ</b><small>Bạn đang trong danh sách chờ ghép trận</small>';
      button.classList.remove('is-social');
    } else if (!s.active || s.dailyResetRequired) {
      if (symbol) symbol.textContent = '🎟';
      if (copy) copy.innerHTML = '<b>ĐIỂM DANH XÉ VÉ</b><small>Chọn trạng thái và khung giờ hôm nay</small>';
      button.classList.remove('is-social');
    } else {
      if (symbol) symbol.textContent = '▶';
      if (copy) copy.innerHTML = '<b>BẮT ĐẦU XÉ VÉ</b><small>Nhấn để tham gia hàng chờ ghép trận</small>';
      button.classList.remove('is-social');
    }
    button.disabled = ticketActionBusy;
    if (ticketActionBusy) button.setAttribute('aria-busy', 'true');
    else button.removeAttribute('aria-busy');
  }

  async function handleTicketAction() {
    const button = $('pzGuestStickyTicketButton');
    if (!button || button.disabled) return;
    const s = status();
    ticketActionBusy = true;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    const copy = button.querySelector('span:nth-child(2)');
    if (copy) copy.innerHTML = '<b>ĐANG CẬP NHẬT…</b><small>Đang xác nhận trạng thái với máy chủ</small>';
    try {
      if (!s.active || s.dailyResetRequired || s.social) {
        await window.PZLobbyOpen?.();
      } else if (typeof window.PZLobbySetReady === 'function') {
        const confirmed = await window.PZLobbySetReady(!s.ready);
        if (confirmed) {
          try { await window.PZLobbyRefresh?.(); } catch (_) {}
        }
      } else {
        await window.PZLobbyOpen?.();
      }
    } catch (error) {
      console.warn('[PZ sticky ticket action]', error);
    } finally {
      ticketActionBusy = false;
      button.disabled = false;
      button.removeAttribute('aria-busy');
      refreshHome();
    }
  }

  function buildBottomNav(box) {
    const old = box.querySelector('.pz-guest-bottom-nav');
    if (old) old.classList.add('pz-home-legacy-nav');
    let nav = $('pzHomeBottomNav');
    if (!nav) {
      nav = document.createElement('nav');
      nav.id = 'pzHomeBottomNav';
      nav.className = 'pz-home-bottom-nav';
      nav.setAttribute('aria-label', 'Điều hướng Sảnh Trà Đá');
      // Community is intentionally not a primary navigation tab. It is opened
      // from the homepage feed's “Xem tất cả” action, as specified by the UX.
      // No create-post/create-room action is wired to the center button in the
      // current product, so do not present a misleading plus shortcut.
      nav.innerHTML = `
        <button type="button" data-home-tab="home" class="is-active"><span>🏠</span><small>Trang chủ</small></button>
        <button type="button" data-home-tab="lobby"><span>👥</span><small>Phòng chờ</small></button>
        <button type="button" data-home-tab="games"><span>🎮</span><small>Trò chơi</small></button>
        <button type="button" data-home-tab="me"><span>👤</span><small>Cá nhân</small></button>`;
      document.body.appendChild(nav);
      nav.querySelectorAll('[data-home-tab]').forEach(button => button.addEventListener('click', () => handleNav(button.dataset.homeTab)));
    }
  }

  function setActiveNav(tab) {
    $('pzHomeBottomNav')?.querySelectorAll('[data-home-tab]').forEach(button => {
      button.classList.toggle('is-active', button.dataset.homeTab === tab);
      if (button.dataset.homeTab === 'community') button.classList.remove('is-active');
    });
  }

  async function handleNav(tab) {
    const pzl = $('pzl');
    if (tab === 'me') {
      setActiveNav('me');
      if (pzl) { pzl.hidden = false; pzl.removeAttribute('aria-hidden'); }
      document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open');
      if (typeof window.VTOpenMyProfile === 'function') {
        Promise.resolve(window.VTOpenMyProfile()).catch(error => console.warn('[PZ lounge profile]', error));
      } else showSection('me');
      return;
    }
    if (tab === 'home') {
      setActiveNav('home');
      if (typeof window.PZReturnToMainInterface === 'function') {
        window.PZReturnToMainInterface();
        return;
      }
      // Fail-safe: never route the explicit Home action back into the lounge.
      document.body.classList.remove('pz-board-ui', 'pz-games-overlay-open', 'vt-chat-screen-active');
      if (pzl) { pzl.hidden = true; pzl.setAttribute('aria-hidden', 'true'); }
      const main = $('mainApp');
      if (main) main.classList.remove('hidden');
      const guestMain = document.body.classList.contains('pz-guest-mode') || window.session?.role === 'guest' || !!$('guestHomeCard');
      const target = guestMain ? 'rooms' : 'dashboard';
      if (typeof window.PZSwitchMainTab === 'function') window.PZSwitchMainTab(target);
      else $(guestMain ? 'nav-rooms' : 'nav-dashboard')?.click();
      window.requestAnimationFrame?.(() => {
        if (guestMain) {
          window.pzApplyGuestTabs?.();
          window.scrollGuestSection?.('gSecLive');
          $('gSecLive')?.scrollIntoView?.({ behavior:'auto', block:'start' });
        } else window.scrollTo?.({ top:0, behavior:'auto' });
      });
      return;
    }
    if (tab === 'community') { if (pzl) pzl.hidden = true; document.body.classList.remove('pz-board-ui'); openCommunity(); return; }
    setActiveNav(tab);
    if (tab === 'games') {
      // Trò chơi không phải là trang xé vé: mở thẳng Phòng cờ, không gọi
      // PZLobbyOpen() (vốn có thể mở dashboard chủ sân hoặc chờ check-in).
      const opened = window.PZOpenGamesHub?.();
      if (!opened) console.warn('[PZ home nav] games hub could not be opened');
      return;
    }
    try {
      const opened = await window.PZLobbyOpen?.();
      if (tab === 'lobby' && opened) {
        setTimeout(() => document.getElementById('pzlTab-list')?.click(), 80);
      }
    } catch (error) { console.warn('[PZ home nav]', error); }
  }

  async function openCommunity() {
    const s = status();
    if (!s.active && typeof window.PZLobbyOpen === 'function') {
      try { await window.PZLobbyOpen(); } catch (error) { console.warn('[PZ community entry]', error); }
    }
    if (typeof window.PZOpenCommunity === 'function') window.PZOpenCommunity();
    else if (typeof window.PZLobbyOpen === 'function') window.PZLobbyOpen();
  }

  function showSection(section) {
    const id = section === 'me' ? 'gSecProfile' : section;
    if (typeof window.scrollGuestSection === 'function') window.scrollGuestSection(id === 'home' ? 'gSecLive' : id);
    setActiveNav(section === 'me' ? 'me' : 'home');
    if (section === 'home') window.scrollTo?.({ top:0, behavior:'smooth' });
  }

  function refreshHome() {
    const box = $('guestHomeCard');
    if (!box || !isGuest()) return;
    buildAttendance(box);
    buildQueue(box);
    buildOnlineCard(box);
    updateStickyAction();
  }

  function decorate() {
    if (!isGuest()) return;
    const box = $('guestHomeCard');
    if (!box || !$('gSecLive')) return;
    const oldWelcome = box.querySelector('.pz-guest-welcome');
    if (oldWelcome) oldWelcome.classList.add('pz-home-legacy-welcome');
    buildHeader(box);
    buildAttendance(box);
    buildQueue(box);
    buildFeedCard(box);
    buildOnlineCard(box);
    buildUtilityDetails(box);
    buildStickyAction(box);
    buildBottomNav(box);
    $('gSecLive')?.classList.add('pz-home-matches');
    $('gSecLive #gGuestLobbyQueue')?.classList.add('pz-home-legacy-queue');
    $('gSecProfile')?.classList.add('pz-home-secondary-section');
    $('gSecRank')?.classList.add('pz-home-secondary-section');
    $('gSecRegister')?.classList.add('pz-home-secondary-section');
    $('gSecTournament')?.classList.add('pz-home-secondary-section');
    refreshHome();
  }

  const base = window.renderGuestHomeCard;
  if (typeof base === 'function' && !base.__pzHomeRedesignWrapped) {
    const wrapped = function (...args) {
      const result = base.apply(this, args);
      try { decorate(); } catch (error) { console.warn('[PZ home redesign]', error); }
      if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => { try { decorate(); } catch (_) {} });
      return result;
    };
    wrapped.__pzHomeRedesignWrapped = true;
    window.renderGuestHomeCard = wrapped;
  }

  window.PZRefreshGuestLoungeHome = refreshHome;
  window.addEventListener('pz-lobby-ready', refreshHome);
  window.addEventListener('pz-lobby-list-updated', refreshHome);
  window.addEventListener('pz-community-home-updated', refreshHome);
  window.addEventListener('resize', () => { /* responsive layout is CSS-only */ }, { passive:true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshHome(); });
  const clockTimer = window.setInterval(() => {
    if (document.hidden) return;
    const node = document.querySelector('#pzHomeQueue .pz-home-waiting-time b');
    if (node) {
      const s = status();
      node.textContent = s.ready ? (fmtTime(s.queueStartedAt || s.ticketStartedAt) || '--:--:--') : '--:--:--';
    }
  }, 1000);
  window.addEventListener('pagehide', () => window.clearInterval(clockTimer), { once:true });

  const observer = new MutationObserver(() => {
    if (isGuest() && $('guestHomeCard') && !$('pzLoungeHomeHeader')) {
      try { decorate(); } catch (error) { console.warn('[PZ home observer]', error); }
    }
  });
  if (document.documentElement) observer.observe(document.documentElement, { childList:true, subtree:true });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', decorate, { once:true });
  else decorate();
})();
