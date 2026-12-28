const test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const read=f=>fs.readFileSync('assets/js/'+f+'.js','utf8');
const lobby=read('22-peakzone-lobby');
test('Only authenticated server IDs get the badge, and names are escaped', async()=>{
 const id='afa34043-1234-4321-9876-123456789abc';
 const events={};
 const ctx={addEventListener:(key,fn)=>events[key]=fn,PZLobbyCommunityContext:()=>({token:'mock'}),
 sbClient:{rpc:async()=>({data:['p-'+id]})}};
 ctx.window=ctx;
 vm.runInNewContext(read('peakzone-dupr-display'),ctx);
 const html=ctx.PZVerifiedPhoneHtml;
 assert.doesNotMatch(html({name:'<img>',verified:true,profile_id:id}),/<img|<svg/);
 await events.load();
 assert.match(html({name:'An',profile_id:id}),/<svg/);
 assert.doesNotMatch(html({name:'An',phone:'fake',member_id:id}),/<svg/);
 ctx.sbClient.rpc=async()=>({error:true});
 await events.online();
 assert.doesNotMatch(html({name:'An',profile_id:id}),/<svg/);
});
test('Draft isolation and pending send across threads',async()=>{
 const input={value:'nhóm'};
 const ctx={$:()=>input,me:{id:'1'},chatSending:false,sendChatPayload:()=>new Promise(r=>ctx.resolve=r)};
 const submit=lobby.split("$('pzlForm').addEventListener('submit', ")[1].split("\n    });")[0];
 vm.runInNewContext("let activeChatPeer='group';"+lobby.slice(lobby.indexOf('  const textDrafts ='),lobby.indexOf('  function openChatThread('))+';this.submit='+submit+'\n}',ctx);
 ctx.switchThread('2');assert.equal(input.value,'');
 input.value='riêng';const pending=ctx.submit({preventDefault(){}});
 ctx.switchThread('group');assert.equal(input.value,'nhóm');
 ctx.resolve(true);await pending;assert.equal(input.value,'nhóm');
 ctx.switchThread('2');assert.equal(input.value,'');
 input.value='a';const p=ctx.submit({preventDefault(){}});
 input.value='b';ctx.resolve(true);await p;assert.equal(input.value,'b');
});
test('Room creation uses a single free RPC on double submission and recovers on conflict',async()=>{
 const s=read('23-peakzone-public-boardrooms');
 const button={},form={id:'pzb-create-form',dataset:{},querySelector:()=>button,setAttribute(){},removeAttribute(){}};
 let calls=0,resolve;
 const ctx={LABEL:{chess:'Cờ vua'},FormData:class{get(k){return {game_type:'chess',code:'vt01',name:'Thử'}[k]}},
 actorToken:()=>'',initialBundle:()=>({}),notify(){},call:(fn,args)=>{calls++;assert.equal(args.p_coin_bet,undefined);return new Promise(r=>resolve=r)}};
 vm.runInNewContext(s.slice(s.indexOf('  async function onSubmit'),s.indexOf('  async function onClick')),ctx);
 const ev={target:form,preventDefault(){}};
 const pending=ctx.onSubmit(ev);await ctx.onSubmit(ev);assert.equal(calls,1);assert.equal(button.disabled,true);
 resolve({status:'code_taken'});await pending;assert.equal(button.disabled,false);
});
test('Free games always deal the mandatory opener without duplicate cards',()=>{
 const G=require('../assets/js/21-peakzone-games.js');
 assert.equal(read('21-peakzone-games'),fs.readFileSync('supabase/functions/pz-board-move/engine.js','utf8'));
 let seed=1;
 const rng=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)/4294967296);
 for(const n of [2,3,4]) for(let i=0;i<1000;i++){
   const state=G.samloc.start(['p1','p2','p3','p4'].slice(0,n),rng);
   assert.ok(state.hands[state.turn].includes(0));
   assert.equal(new Set(Object.values(state.hands).flat()).size,10*n);
 }
});
