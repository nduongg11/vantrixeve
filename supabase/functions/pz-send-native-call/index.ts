import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = new Set([
  'https://vantrixeve.netlify.app',
  'https://xevesanvantri.netlify.app', // legacy Netlify host, if still used
  'capacitor://localhost',
  'http://localhost',
  'https://localhost'
]);
const cors = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400'
};
const json = (body: unknown, status=200) => new Response(JSON.stringify(body), { status, headers:{...cors,'Content-Type':'application/json'} });
const enc = new TextEncoder();
const digits = (v: unknown) => String(v || '').replace(/\D/g,'');
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/=/g,'').replace(/\+/g,'-').replace(/\//g,'_');
const hex = (b: Uint8Array) => [...b].map(x=>x.toString(16).padStart(2,'0')).join('');
async function hash(v: string) { return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(v)))); }
function pemBytes(pem: string) {
  const normalized = pem.replace(/\\n/g, '\n');
  const b64 = normalized.replace(/-----BEGIN [^-]+-----/g,'').replace(/-----END [^-]+-----/g,'').replace(/\s+/g,'');
  return Uint8Array.from(atob(b64), c=>c.charCodeAt(0));
}
async function signJwt(header: Record<string,unknown>, payload: Record<string,unknown>, key: CryptoKey, algorithm: AlgorithmIdentifier | RsaPssParams | EcdsaParams) {
  const head=b64url(enc.encode(JSON.stringify(header))), body=b64url(enc.encode(JSON.stringify(payload))), message=`${head}.${body}`;
  const signature=new Uint8Array(await crypto.subtle.sign(algorithm,key,enc.encode(message)));
  return `${message}.${b64url(signature)}`;
}
let cachedApns:{token:string,at:number}|null=null;
let cachedFcm:{token:string,at:number}|null=null;
async function apnsToken() {
  const now=Math.floor(Date.now()/1000); if(cachedApns && now-cachedApns.at<45*60)return cachedApns.token;
  const kid=Deno.env.get('APNS_KEY_ID')||'',team=Deno.env.get('APNS_TEAM_ID')||'',pem=Deno.env.get('APNS_PRIVATE_KEY')||'';
  if(!kid||!team||!pem)throw new Error('Thiếu APNS_KEY_ID, APNS_TEAM_ID hoặc APNS_PRIVATE_KEY.');
  const key=await crypto.subtle.importKey('pkcs8',pemBytes(pem),{name:'ECDSA',namedCurve:'P-256'},false,['sign']);
  const token=await signJwt({alg:'ES256',kid},{iss:team,iat:now},key,{name:'ECDSA',hash:'SHA-256'});
  cachedApns={token,at:now}; return token;
}
async function fcmAccessToken() {
  const now=Math.floor(Date.now()/1000); if(cachedFcm && now-cachedFcm.at<45*60)return cachedFcm.token;
  const email=Deno.env.get('FCM_CLIENT_EMAIL')||'',pem=Deno.env.get('FCM_PRIVATE_KEY')||'';
  if(!email||!pem)throw new Error('Thiếu FCM_CLIENT_EMAIL hoặc FCM_PRIVATE_KEY.');
  const key=await crypto.subtle.importKey('pkcs8',pemBytes(pem),{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['sign']);
  const nowSec=Math.floor(Date.now()/1000);
  const assertion=await signJwt({alg:'RS256',typ:'JWT'},{iss:email,scope:'https://www.googleapis.com/auth/firebase.messaging',aud:'https://oauth2.googleapis.com/token',iat:nowSec,exp:nowSec+3600},key,{name:'RSASSA-PKCS1-v1_5'});
  const response=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'urn:ietf:params:oauth:grant-type:jwt-bearer',assertion})});
  const data=await response.json().catch(()=>({})); if(!response.ok||!data.access_token)throw new Error('Không lấy được FCM OAuth token: '+(data.error_description||data.error||response.status));
  cachedFcm={token:data.access_token,at:nowSec}; return data.access_token;
}
class HttpError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function authMember(db: any, token: string, ownerToken = '') {
  if (!token || token.length < 40 || token.length > 200) {
    throw new HttpError(401, 'LOBBY_TOKEN_INVALID', 'Phiên Sảnh giao lưu không hợp lệ.');
  }
  const tokenHash = await hash(token);
  const { data: member, error: memberError } = await db.from('pz_lobby_members')
    .select('id,session_id,court_code,room_code,phone,display_name,last_seen,left_at')
    .eq('token_hash', tokenHash).is('left_at', null).maybeSingle();
  if (memberError) {
    console.error('[pz-send-native-call] member lookup failed', memberError);
    throw new HttpError(503, 'MEMBER_LOOKUP_FAILED', 'Không kiểm tra được thành viên trong Sảnh.');
  }
  if (!member) throw new HttpError(401, 'LOBBY_MEMBER_NOT_ACTIVE', 'Thành viên không còn hoạt động trong Sảnh.');

  const { data: guest, error: guestError } = await db.from('guest_sessions')
    .select('id,court_code,room_code,phone_hash,status,expires_at')
    .eq('id', member.session_id).eq('status', 'active')
    .gt('expires_at', new Date().toISOString()).maybeSingle();
  if (guestError) {
    console.error('[pz-send-native-call] guest session lookup failed', guestError);
    throw new HttpError(503, 'GUEST_SESSION_LOOKUP_FAILED', 'Không kiểm tra được phiên khách.');
  }
  if (guest && guest.phone_hash && guest.court_code === member.court_code && guest.room_code === member.room_code) {
    return { member, guest, isOwner: false };
  }

  // Owner lounge members do not have guest_sessions. Require both the owner
  // token and this exact lobby-member token, validated by the existing RPC.
  if (ownerToken && ownerToken.length >= 40 && ownerToken.length <= 200) {
    const { data: ownerResult, error: ownerError } = await db.rpc('pz_lobby_owner_ping', {
      p_owner: ownerToken,
      p_token: token
    });
    if (ownerError) {
      console.error('[pz-send-native-call] owner session validation failed', ownerError);
      throw new HttpError(503, 'OWNER_SESSION_LOOKUP_FAILED', 'Không kiểm tra được phiên chủ sân.');
    }
    const ownerValid = ownerResult?.status === 'ok'
      && ownerResult?.is_owner === true
      && String(ownerResult?.court_code || '').toUpperCase() === String(member.court_code || '').toUpperCase();
    if (ownerValid) return { member, guest: null, isOwner: true };
    throw new HttpError(401, 'OWNER_SESSION_INVALID', 'Phiên chủ sân không còn hợp lệ. Hãy đăng nhập lại và vào Sảnh.');
  }

  throw new HttpError(401, 'GUEST_SESSION_INVALID', 'Phiên khách không còn hiệu lực. Hãy vào lại Sảnh Trà Đá.');
}

async function handle(req:Request):Promise<Response>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
  if(req.method!=='POST')return json({error:'Method not allowed'},405);
  try{
    const url=Deno.env.get('SUPABASE_URL')||'', service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
    if(!url||!service)return json({error:'Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY.'},500);
    const input=await req.json(), db=createClient(url,service,{auth:{persistSession:false}});
    const action=String(input.action||'');
    const auth=await authMember(db,String(input.p_token||''),String(input.p_owner||''));
    const {member,guest,isOwner}=auth;
    if(action==='register_device'){
      if (isOwner || !guest?.phone_hash) return json({ok:false,registered:false,skipped:'owner_device_registration_not_supported'},200);
      const platform=String(input.platform||''), tokenType=String(input.token_type||''), deviceToken=String(input.device_token||'');
      if(!['ios','android'].includes(platform)||!['ios_voip','android_fcm'].includes(tokenType)||!deviceToken||deviceToken.length>8192) return json({error:'Thông tin thiết bị native không hợp lệ.'},400);
      if((platform==='ios'&&tokenType!=='ios_voip')||(platform==='android'&&tokenType!=='android_fcm'))return json({error:'Loại token không khớp nền tảng.'},400);
      const {error}=await db.from('pz_native_call_devices').upsert({court_code:member.court_code,phone_hash:guest.phone_hash,platform,token_type:tokenType,device_token:deviceToken,app_id:String(input.app_id||'com.vantri.peakzone').slice(0,160),updated_at:new Date().toISOString()},{onConflict:'court_code,phone_hash,platform,token_type,device_token'});
      if(error)throw error;
      return json({ok:true,registered:true});
    }
    if(action==='cancel_invite'){
      const targetId=String(input.target_member_id||''), callId=String(input.call_id||'');
      if(!targetId||!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(callId))return json({error:'Mã hủy cuộc gọi không hợp lệ.'},400);
      const {data:invite}=await db.from('pz_call_push_invites').select('call_id,recipient_member_id,status').eq('call_id',callId).eq('caller_member_id',member.id).eq('recipient_member_id',targetId).maybeSingle();
      if(!invite)return json({ok:true,sent:0,skipped:'invite_not_found'});
      if(invite.status!=='cancelled')await db.from('pz_call_push_invites').update({status:'cancelled'}).eq('call_id',callId);
      const {data:recipient}=await db.from('pz_lobby_members').select('id,session_id,court_code,room_code').eq('id',targetId).eq('court_code',member.court_code).eq('room_code',member.room_code).maybeSingle();
      if(!recipient)return json({ok:true,sent:0,skipped:'recipient_unavailable'});
      const {data:recipientSession}=await db.from('guest_sessions').select('phone_hash').eq('id',recipient.session_id).eq('status','active').gt('expires_at',new Date().toISOString()).maybeSingle();
      if(!recipientSession?.phone_hash)return json({ok:true,sent:0,skipped:'recipient_session_expired'});
      const {data:devices,error:deviceError}=await db.from('pz_native_call_devices').select('id,platform,token_type,device_token').eq('court_code',member.court_code).eq('phone_hash',recipientSession.phone_hash);
      if(deviceError)throw deviceError;
      let sent=0,failed=0,removed=0;
      for(const device of devices||[]){
        try{
          if(device.token_type==='ios_voip'&&device.platform==='ios'){
            const token=await apnsToken(),bundle=Deno.env.get('APNS_BUNDLE_ID')||'com.vantri.peakzone';
            const apnsHost=(Deno.env.get('APNS_ENVIRONMENT')||'production').toLowerCase()==='sandbox'?'api.sandbox.push.apple.com':'api.push.apple.com';
            const response=await fetch(`https://${apnsHost}/3/device/${encodeURIComponent(device.device_token)}`,{method:'POST',headers:{authorization:`bearer ${token}`,'apns-topic':`${bundle}.voip`,'apns-push-type':'voip','apns-priority':'10','apns-expiration':String(Math.floor(Date.now()/1000)+45)},body:JSON.stringify({aps:{'content-available':1},call_id:callId,call_action:'cancel'})});
            if(!response.ok){const body=await response.text();if([400,410].includes(response.status)){await db.from('pz_native_call_devices').delete().eq('id',device.id);removed++;}throw new Error(`APNs cancel ${response.status}: ${body.slice(0,120)}`);}sent++;
          }else if(device.token_type==='android_fcm'&&device.platform==='android'){
            const project=Deno.env.get('FCM_PROJECT_ID')||'',access=await fcmAccessToken();if(!project)throw new Error('Thiếu FCM_PROJECT_ID.');
            const response=await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`,{method:'POST',headers:{authorization:`Bearer ${access}`,'Content-Type':'application/json'},body:JSON.stringify({message:{token:device.device_token,data:{call_id:callId,call_action:'cancel'},android:{priority:'HIGH',ttl:'45s'}}})});
            const body=await response.json().catch(()=>({}));if(!response.ok){if([404,410].includes(response.status)){await db.from('pz_native_call_devices').delete().eq('id',device.id);removed++;}throw new Error(`FCM cancel ${response.status}: ${JSON.stringify(body).slice(0,120)}`);}sent++;
          }
        }catch(e){failed++;console.warn('[PEAKZONE native call cancel]',e);}
      }
      return json({ok:true,sent,failed,removed});
    }
    if(action!=='call_invite')return json({error:'Lệnh native call không được hỗ trợ.'},400);
    const targetId=String(input.target_member_id||''), callId=String(input.call_id||'');
    if(!targetId||!/^([0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/i.test(callId))return json({error:'Mã cuộc gọi không hợp lệ.'},400);
    const {data:recipient,error:targetError}=await db.from('pz_lobby_members').select('id,session_id,court_code,room_code,phone,last_seen,left_at').eq('id',targetId).eq('court_code',member.court_code).eq('room_code',member.room_code).maybeSingle();
    if(targetError||!recipient||recipient.id===member.id)return json({ok:true,sent:0,skipped:'recipient_unavailable'});
    const {data:recipientSession}=await db.from('guest_sessions').select('id,court_code,room_code,phone_hash,status,expires_at').eq('id',recipient.session_id).eq('status','active').gt('expires_at',new Date().toISOString()).maybeSingle();
    if(!recipientSession?.phone_hash||recipientSession.court_code!==recipient.court_code||recipientSession.room_code!==recipient.room_code)return json({ok:true,sent:0,skipped:'recipient_session_expired'});
    // Native push can target former room members too, provided their original
    // guest session remains active. Realtime and native UI deduplicate by call_id.
    const {data:prior}=await db.from('pz_call_push_invites').select('call_id').eq('call_id',callId).maybeSingle();
    if(prior)return json({ok:true,sent:0,skipped:'duplicate_call'});
    const expiresAt=new Date(Date.now()+45000).toISOString();
    const {error:insertError}=await db.from('pz_call_push_invites').insert({call_id:callId,court_code:member.court_code,room_code:member.room_code,caller_member_id:member.id,recipient_member_id:recipient.id,expires_at:expiresAt,call_video:!!input.video,status:'sent'});
    if(insertError&&!String(insertError.message||'').toLowerCase().includes('duplicate'))throw insertError;
    let avatar='';
    if (guest?.phone_hash) {
      const {data:profile}=await db.from('pz_community_profiles').select('avatar_path').eq('court_code',member.court_code).eq('phone_hash',guest.phone_hash).maybeSingle();
      if(profile?.avatar_path)avatar=`${url}/storage/v1/object/public/pz-community/${profile.avatar_path}`;
    }
    const payload={call_id:callId,expires_at:String(Date.now()+45000),caller_name:String(member.display_name||'Thành viên').slice(0,60),caller_avatar:avatar,call_mode:input.video?'video':'audio',room_code:String(member.room_code),caller_member_id:String(member.id)};
    const {data:devices,error:deviceError}=await db.from('pz_native_call_devices').select('id,platform,token_type,device_token').eq('court_code',member.court_code).eq('phone_hash',recipientSession.phone_hash);
    if(deviceError)throw deviceError;
    let sent=0,failed=0,removed=0;
    for(const device of devices||[]){
      try{
        if(device.token_type==='ios_voip'&&device.platform==='ios'){
          const token=await apnsToken(), bundle=Deno.env.get('APNS_BUNDLE_ID')||'com.vantri.peakzone';
          const apnsPayload={aps:{'content-available':1},...payload};
          const apnsHost=(Deno.env.get('APNS_ENVIRONMENT')||'production').toLowerCase()==='sandbox'?'api.sandbox.push.apple.com':'api.push.apple.com';
          const response=await fetch(`https://${apnsHost}/3/device/${encodeURIComponent(device.device_token)}`,{method:'POST',headers:{authorization:`bearer ${token}`,'apns-topic':`${bundle}.voip`,'apns-push-type':'voip','apns-priority':'10','apns-expiration':String(Math.floor(Date.now()/1000)+45)},body:JSON.stringify(apnsPayload)});
          if(!response.ok){const body=await response.text();if(response.status===410||response.status===400){await db.from('pz_native_call_devices').delete().eq('id',device.id);removed++;}throw new Error(`APNs ${response.status}: ${body.slice(0,150)}`);}sent++;
        }else if(device.token_type==='android_fcm'&&device.platform==='android'){
          const project=Deno.env.get('FCM_PROJECT_ID')||'', access=await fcmAccessToken(); if(!project)throw new Error('Thiếu FCM_PROJECT_ID.');
          const data=Object.fromEntries(Object.entries(payload).map(([k,v])=>[k,String(v??'')]));
          const response=await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(project)}/messages:send`,{method:'POST',headers:{authorization:`Bearer ${access}`,'Content-Type':'application/json'},body:JSON.stringify({message:{token:device.device_token,data,android:{priority:'HIGH',ttl:'45s'}}})});
          const body=await response.json().catch(()=>({}));if(!response.ok){if([404,410].includes(response.status)){await db.from('pz_native_call_devices').delete().eq('id',device.id);removed++;}throw new Error(`FCM ${response.status}: ${JSON.stringify(body).slice(0,150)}`);}sent++;
        }
      }catch(e){failed++;console.warn('[PEAKZONE native call push]',e);}
    }
    return json({ok:true,sent,failed,removed,expires_at:expiresAt,devices:(devices||[]).length});
  }catch(e){
    if (e instanceof HttpError) return json({error:e.message,code:e.code},e.status);
    console.error('[pz-send-native-call] unhandled error',e);
    return json({error:e instanceof Error?e.message:String(e),code:'NATIVE_CALL_INTERNAL_ERROR'},500);
  }
}
Deno.serve(async req=>{
  const response=await handle(req);const origin=req.headers.get('origin')||'';if(ALLOWED_ORIGINS.has(origin))response.headers.set('Access-Control-Allow-Origin',origin);response.headers.set('Vary','Origin');return response;
});
