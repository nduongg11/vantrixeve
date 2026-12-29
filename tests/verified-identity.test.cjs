const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const code=fs.readFileSync(path.join(__dirname,'../assets/js/peakzone-dupr-display.js'),'utf8');
const p='b1111111-1111-4111-8111-111111111111', m='c2222222-2222-4222-8222-222222222222', other='d3333333-3333-4333-8333-333333333333';
const listeners={}, calls=[];
let reply={data:['p-'+p,'m-'+m],error:null};
let context={token:'a-token'};
const els=[{dataset:{vtIdentity:'m-'+m},firstElementChild:null,set innerHTML(v){this._html=v;this.firstElementChild=v?{}:null;},get innerHTML(){return this._html||'';}}];
const w={session:{role:'guest'},PZLobbyCommunityContext:()=>context,
 addEventListener:(n,f)=>listeners[n]=f,setInterval:()=>{},
 document:{hidden:false,addEventListener:()=>{},querySelectorAll:()=>els,getElementById:()=>({})}};
vm.runInNewContext(code,{window:w,sbClient:{rpc:async(n,a)=>{calls.push([n,a]);return reply;}},setTimeout,clearTimeout});
(async()=>{
 const has=w.PZDuprDisplay.isPeakZoneVerifiedPhone;
 assert.equal(has({name:'Any',phone:'0966936054'}),false,'phone typed by client cannot grant');
 assert.equal(has({member_id:m}),false,'no server result yet');
 await listeners.load();
 assert.equal(has({profile_id:p}),true);
 assert.equal(has({member_id:m}),true);
 assert.equal(has({member_id:other}),false);
 assert.equal(has({profile_id:other,member_id:m}),false,'conflicting explicit profile never receives the badge');
 assert.ok(w.PZVerifiedPhoneHtml({name:'<test>',member_id:m}).includes('&lt;test&gt;'));
 assert.ok(els[0].innerHTML.includes('Vân Trì'));
 assert.ok(els[0].innerHTML.includes('pz-verified-seal') && els[0].innerHTML.includes('#1877F2'),'blue scalloped seal with white check');
 // No clearing while refreshing the same verified context.
 const keep=els[0].innerHTML;
 const pending=listeners.online();
 assert.equal(els[0].innerHTML,keep);
 await pending;
 // New identity must never keep previous scope's badge before RPC.
 context={token:'b-token'};
 reply={data:[],error:null};
 const changed=listeners['pz-lobby-ready']();
 assert.equal(has({member_id:m}),false);
 await changed;
 assert.equal(has({member_id:m}),false);
 // Owner uses owner token, not a stale guest token.
 w.session.role='admin';w.PZOwner={token:()=> 'owner-token'};
 reply={data:['p-'+p],error:null};
 await listeners['vt-owner-ready']();
 assert.equal(calls.at(-1)[1].p_token,'');
 assert.equal(calls.at(-1)[1].p_owner,'owner-token');
 assert.equal(has({profile_id:p}),true);
 listeners['vt-session-ended']();
 assert.equal(has({profile_id:p}),false);
 console.log('PASS: verified identity, escaping, scope change, logout, no flicker while refreshing');
})().catch(e=>{console.error(e);process.exitCode=1;});
