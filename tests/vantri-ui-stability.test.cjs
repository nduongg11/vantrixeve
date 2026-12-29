'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=n=>fs.readFileSync(require('node:path').join(__dirname,'../assets/js',n+'.js'),'utf8');
const reels=read('33-vantri-reels'),chat=read('22-peakzone-lobby'),layout=read('30-vantri-chat-redesign'),call=read('32-vantri-call-ui');
const slice=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
function reelHarness(){
 const videos=[],players=new Map();
 const root={hidden:false,querySelectorAll(sel){return sel==='[data-vtr-video]'?videos:[]}};
 const document={hidden:false},state={root,soundEnabled:false,activeCard:null,ytPlayers:players,playbackRate:1};
 const ctx={state,document,currentPlayer(){const card=state.activeCard;if(!card)return null;return {card,kind:card.kind,player:card.player}},syncSoundButtons(){},keepPlaying(){},startProgressTimer(){},setTimeout(){},console};
 vm.runInNewContext(slice(reels,'  function activeNow','  function syncCaptionsButtons')+
  slice(reels,'  function pauseNative','  document.addEventListener(\'visibilitychange\'')+
  slice(reels,'  function startYouTube','  const PRELOAD_AHEAD'),ctx);
 function video(id){
  const player={muted:true,paused:true,play(){this.paused=false;return Promise.resolve()},pause(){this.paused=true}};
  const card={kind:'file',player,isConnected:true,dataset:{videoId:id},querySelector(){return null},classList:{add(){}}};
  videos.push(player);return card;
 }
 function youtube(id){
  const player={vtrReady:true,muted:true,playing:false,mute(){this.muted=true},unMute(){this.muted=false},isMuted(){return this.muted},setVolume(){},setPlaybackRate(){},playVideo(){this.playing=true},pauseVideo(){this.playing=false}};
  const card={kind:'youtube',player,isConnected:true,dataset:{videoId:id},querySelector(){return null}};
  players.set(id,player);return card;
 }
 return {ctx,state,document,video,youtube};
}
test('Reels preference transfers to next file; old file muted and paused',async()=>{
 const {ctx,state,video}=reelHarness(),a=video('A'),b=video('B');
 state.activeCard=a;ctx.playNative(a,a.player);assert.equal(a.player.muted,true);
 ctx.setGlobalSound(true);assert.equal(a.player.muted,false);assert.equal(b.player.muted,true);
 ctx.pauseNative(a.player);state.activeCard=b;ctx.playNative(b,b.player);
 await Promise.resolve();
 assert.equal(a.player.paused,true);assert.equal(a.player.muted,true);assert.equal(b.player.muted,false);
 ctx.setGlobalSound(false);assert.equal(b.player.muted,true);
});
test('Reels unmuted autoplay not allowed: only current file falls back muted',async()=>{
 const {ctx,state,video}=reelHarness(),a=video('A');
 state.activeCard=a;state.soundEnabled=true;
 const calls=[];a.player.play=function(){calls.push(this.muted);return this.muted?Promise.resolve():Promise.reject(Object.assign(Error('blocked'),{name:'NotAllowedError'}))};
 ctx.playNative(a,a.player);await new Promise(setImmediate);
 assert.deepEqual(calls,[false,true]);assert.equal(state.soundEnabled,true);assert.equal(a.player.muted,true);
});
test('late play promise from previous card cannot unmute or restart it',async()=>{
 const {ctx,state,video}=reelHarness(),a=video('A'),b=video('B');
 let reject; a.player.play=()=>new Promise((_r,j)=>reject=j);
 state.soundEnabled=true;state.activeCard=a;ctx.playNative(a,a.player);
 ctx.pauseNative(a.player);state.activeCard=b;ctx.playNative(b,b.player);
 reject(Object.assign(Error('blocked'),{name:'NotAllowedError'}));await new Promise(setImmediate);
 assert.equal(a.player.muted,true);assert.equal(a.player.paused,true);assert.equal(b.player.muted,false);
});
test('YouTube starts next active video with preference; hidden card never auto plays',()=>{
 const {ctx,state,document,youtube}=reelHarness(),a=youtube('A'),b=youtube('B');
 state.activeCard=a;state.soundEnabled=true;ctx.startYouTube(a,a.player);
 assert.equal(a.player.muted,false);assert.equal(a.player.playing,true);
 a.player.pauseVideo();a.player.mute();state.activeCard=b;ctx.startYouTube(b,b.player);
 assert.equal(b.player.muted,false);assert.equal(b.player.playing,true);
 document.hidden=true;ctx.startYouTube(b,b.player);
 assert.equal(b.player.playing,false);assert.equal(b.player.muted,true);
});
test('call card preserves duration, escapes text and marks missed',()=>{
 const ctx={h:x=>String(x).replaceAll('<','&lt;').replaceAll('>','&gt;')};
 vm.runInNewContext(slice(chat,'  function callHistoryCard','  function chatMessageHtml'),ctx);
 const ended=ctx.callHistoryCard({callStatus:'completed',callVideo:true,durationSeconds:125,text:'📹 Cuộc gọi video đã kết thúc · 2:05'});
 assert.match(ended,/Cuộc gọi video đã kết thúc · 2:05/);assert.equal((ended.match(/2:05/g)||[]).length,1);
 assert.match(ctx.callHistoryCard({callStatus:'missed',text:'<img>'}),/is-missed.*&lt;img&gt;/);
 assert.match(ctx.callHistoryCard({callStatus:'completed',durationSeconds:61}),/1:01/);
});
test('keyboard changes only chat viewport; explicit zoom or blur clears adjustments',()=>{
 const props=new Map(),classes=new Set(['chat-mobile-mode']);
 const root={hidden:false,contains:()=>true,classList:{contains:k=>classes.has(k),toggle(k,v){v?classes.add(k):classes.delete(k)}},
 style:{removeProperty:k=>props.delete(k),getPropertyValue:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)}};
 const vv={height:510,offsetTop:20,scale:1};
 const ctx={decoratedRoot:root,viewportRaf:1,window:{visualViewport:vv},document:{documentElement:{clientHeight:844},activeElement:{matches:()=>true}}};
 vm.runInNewContext(slice(layout,'  function syncChatViewport()','  function scheduleChatViewport()'),ctx);
 ctx.syncChatViewport();assert.equal(props.get('--vt-chat-height'),'510px');assert.equal(props.get('--vt-chat-bottom'),'314px');
 assert.equal(classes.has('vt-keyboard-open'),true);
 vv.scale=1.2;ctx.syncChatViewport();assert.equal(props.size,0);assert.equal(classes.has('vt-keyboard-open'),false);
 vv.scale=1;ctx.syncChatViewport();ctx.document.activeElement={matches:()=>false};ctx.syncChatViewport();assert.equal(props.size,0);
});
test('dragging floating call uses CSS variables and clamps coords on rotation',()=>{
 const props=new Map(),floating={offsetWidth:300,offsetHeight:180,style:{setProperty:(k,v)=>props.set(k,v)}};
 const ctx={window:{innerWidth:390,innerHeight:844}};
 vm.runInNewContext(slice(call,'  function positionFloatingCall','  window.addEventListener(\'resize\''),ctx);
 ctx.positionFloatingCall(floating,800,1000);
 assert.equal(props.get('--vt-call-left'),'86px');assert.equal(props.get('--vt-call-top'),'660px');assert.equal(props.get('--vt-call-right'),'auto');
 ctx.window.innerHeight=390;ctx.positionFloatingCall(floating,-50,660);
 assert.equal(props.get('--vt-call-left'),'4px');assert.equal(props.get('--vt-call-top'),'206px');
});
test('chat refresh changes only different rows and keeps other DOM nodes in place',()=>{
 function node(id,html){return {dataset:{chatMessageId:id},outerHTML:html,classList:{contains:()=>false},parent:null,
  get nextElementSibling(){const children=this.parent?.children||[];return children[children.indexOf(this)+1]||null;},
  remove(){const a=this.parent?.children;if(a){a.splice(a.indexOf(this),1);this.parent=null;}}};}
 const a=node('A','old'),b=node('B','video'),c=node('C','text');
 const box={children:[a,b,c],moves:0,get firstElementChild(){return this.children[0]||null;},
  insertBefore(n,cursor){n.remove();const i=cursor?this.children.indexOf(cursor):this.children.length;this.children.splice(i,0,n);n.parent=this;this.moves++;}};
 box.children.forEach(n=>n.parent=box);
 const desired=[node('A','edited'),node('B','video'),node('C','text'),node('D','new')];
 const document={createElement(){return {content:{children:desired}}}};
 const ctx={document};vm.runInNewContext(slice(chat,'  function patchChatMarkup','  function renderChat()'),ctx);
 ctx.patchChatMarkup(box,'fixture');
 assert.equal(box.children[0],desired[0]);assert.equal(box.children[1],b);assert.equal(box.children[2],c);
 assert.equal(box.children[3],desired[3]);assert.equal(box.moves,2);
});
