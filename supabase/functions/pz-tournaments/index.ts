import { createClient } from 'npm:@supabase/supabase-js@2';
import { createR2UploadUrl, deleteR2Object, isR2Configured, isR2ObjectPath, isR2TournamentPath, r2PublicUrl } from '../_shared/r2.ts';

// CORS is intentionally origin-agnostic for this browser endpoint.
// CORS is not authentication: all non-health actions still validate a PEAKZONE
// owner token or an active guest session below. The client does not use cookie
// credentials, so wildcard ACAO is valid and avoids stale domain allow-lists.
const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-api-version, cache-control, pragma, expires',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
function headersFor(_req: Request): Record<string, string> {
  return { ...CORS_HEADERS };
}
const json = (req: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers:{...headersFor(req),'Content-Type':'application/json'} });
const enc = new TextEncoder();
const digits = (v: unknown) => String(v || '').replace(/\D/g,'');
const safe = (v: unknown, max: number) => String(v ?? '').replace(/\u0000/g,'').trim().slice(0,max);
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const CATEGORY_CODES = new Set(['mens_singles','womens_singles','mens_doubles','womens_doubles','mixed_doubles']);
const CATEGORY_LABELS: Record<string,string> = { mens_singles:'Đơn nam',womens_singles:'Đơn nữ',mens_doubles:'Đôi nam',womens_doubles:'Đôi nữ',mixed_doubles:'Đôi nam nữ' };
const ALLOWED_MEDIA = new Set(['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']);
const errText = (e: any) => String(e?.message || e || 'Lỗi hệ thống').slice(0,500);
const toHex = (b: Uint8Array) => [...b].map(x=>x.toString(16).padStart(2,'0')).join('');
async function sha256(v: string) { return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(v)))); }
function publicUrl(db: any, path: string | null | undefined) { return !path ? '' : (isR2ObjectPath(path) ? r2PublicUrl(path) : db.storage.from('pz-tournaments').getPublicUrl(path).data.publicUrl); }
function communityAvatarUrl(db: any, path: string | null | undefined) { return !path ? '' : (isR2ObjectPath(path) ? r2PublicUrl(path) : db.storage.from('pz-community').getPublicUrl(path).data.publicUrl); }
function isTournamentMediaPath(path: string, court: string, tournamentId: string) { return path.startsWith(`${court}/${tournamentId}/`) || isR2TournamentPath(path,court,tournamentId); }

// Tournament access is based only on a valid signed-in PEAKZONE identity.
// No lobby member row, last_seen heartbeat, room presence, or lobby token is required.
// The persistent guest_sessions row is bound to session UUID and normalized phone hash.
async function persistentGuestAuth(db:any, sessionId:string, phoneValue:string, courtValue:string, displayName:string) {
  const sid=safe(sessionId,64), phone=digits(phoneValue), court= safe(courtValue,32).toUpperCase();
  if(!uuidRe.test(sid) || phone.length<9 || phone.length>15 || !court) throw new Error('Không xác thực được tài khoản PEAKZONE. Hãy đăng nhập lại.');
  const phoneHash=await sha256('peakzone:phone:'+phone);
  const {data:g,error}=await db.from('guest_sessions').select('id,user_id,court_code,room_code,phone_hash,status,expires_at')
    .eq('id',sid).eq('court_code',court).eq('phone_hash',phoneHash).eq('status','active')
    .gt('expires_at',new Date().toISOString()).maybeSingle();
  if(error) throw error;
  if(!g) throw new Error('Phiên đăng nhập PEAKZONE đã hết hạn. Hãy đăng nhập lại; không cần vào Sảnh chờ để đăng ký giải.');
  return {member:{display_name:safe(displayName,60)||'Thành viên'},guest:g,court:String(g.court_code).toUpperCase(),room:String(g.room_code||'').toUpperCase()};
}
async function ownerCourt(db: any, token: string) {
  if (!token || token.length < 40 || token.length > 200) throw new Error('Không có phiên xác thực chủ sân.');
  const { data, error } = await db.rpc('pz_owner_token_court',{p_owner:token});
  if (error || !data) throw new Error('Phiên chủ sân không hợp lệ hoặc đã hết hạn.');
  return String(data).toUpperCase();
}
async function ensureCategoryCourt(db:any, categoryId:string, court:string) {
  const {data,error}=await db.from('pz_tournament_categories').select('id,tournament:pz_tournaments!inner(court_code,deleted_at)').eq('id',categoryId).maybeSingle();
  if(error)throw error; return !!data && data.tournament?.court_code===court && !data.tournament?.deleted_at;
}
async function ensureMatchCourt(db:any, matchId:string, court:string) {
  const {data,error}=await db.from('pz_tournament_matches').select('id,category:pz_tournament_categories!inner(tournament:pz_tournaments!inner(court_code,deleted_at))').eq('id',matchId).maybeSingle();
  if(error)throw error; return !!data && data.category?.tournament?.court_code===court && !data.category?.tournament?.deleted_at;
}
async function ensureTournamentCourt(db:any, tournamentId:string, court:string) {
  const {data,error}=await db.from('pz_tournaments').select('id').eq('id',tournamentId).eq('court_code',court).is('deleted_at',null).maybeSingle();
  if(error)throw error; return !!data;
}

async function ensureProfile(db: any, auth: any) {
  const name=safe(auth.member.display_name,60)||'Thành viên';
  const { data:existing,error }=await db.from('pz_community_profiles').select('id,court_code,phone_hash,display_name,avatar_path')
    .eq('court_code',auth.court).eq('phone_hash',auth.guest.phone_hash).maybeSingle();
  if(error) throw error;
  if(existing){
    if(existing.display_name!==name){const {data,error:e}=await db.from('pz_community_profiles').update({display_name:name,updated_at:new Date().toISOString()}).eq('id',existing.id).select('id,court_code,phone_hash,display_name,avatar_path').single();if(e)throw e;return data;}
    return existing;
  }
  const {data,error:e}=await db.from('pz_community_profiles').insert({court_code:auth.court,phone_hash:auth.guest.phone_hash,display_name:name}).select('id,court_code,phone_hash,display_name,avatar_path').single();
  if(e||!data)throw e||new Error('Không tạo được hồ sơ người chơi.'); return data;
}
function rootState(data: any) { return data?.state && typeof data.state==='object' ? data.state : data || {}; }
function normalizePlayerGender(player:any):'male'|'female'|null {
  const raw=String(player?.gender ?? player?.sex ?? player?.gioi_tinh ?? player?.gioiTinh ?? '').trim().toLowerCase();
  const value=raw.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
  if(['m','male','man','men','nam','1'].includes(value))return 'male';
  if(['f','female','woman','women','nu','2'].includes(value))return 'female';
  return null;
}
async function duprForProfile(db:any,court:string,profile:any,mode:'singles'|'doubles',categoryCode='') {
  const {data,error}=await db.from('peakzone_state').select('data').eq('court_code',court).maybeSingle();
  const players=(!error&&data?.data&&Array.isArray(rootState(data.data)?.players))?rootState(data.data).players:[];
  let match:any=null;
  for(const p of players){const phone=digits(p?.phone);if(phone.length>=9 && await sha256('peakzone:phone:'+phone)===profile.phone_hash){match=p;break;}}
  // DUPR always comes from the existing PEAKZONE player profile. A gender-based
  // starting rating is used only when that profile has no rating for this format.
  const valid=(v:any)=>{const n=Number(v);return v!==null&&v!==undefined&&v!==''&&Number.isFinite(n)&&n>=2&&n<=8?Number(n.toFixed(3)):null;};
  const general=valid(match?.dupr);
  // The legacy `dupr` field belongs to historical doubles only.
  // Missing singles and doubles ratings each receive the same PEAKZONE 2.000 baseline.
  const singles=valid(match?.duprSingles);
  const doubles=valid(match?.duprDoubles) ?? general;
  const existing=mode==='singles'?singles:doubles;
  const baseline=2.0;
  const selected=existing ?? baseline;
  const gender=normalizePlayerGender(match);
  return {
    general,
    singles: singles ?? baseline,
    doubles: doubles ?? baseline,
    selected,
    gender,
    default_applied:existing==null,
    source:existing!=null?'peakzone_state.players':'baseline_2.000',
  };
}
function isDoubles(code:string){return code.endsWith('_doubles');}
async function getProfileMap(db:any,ids:string[]){
  const uniq=[...new Set(ids.filter(Boolean))]; if(!uniq.length)return new Map();
  const {data,error}=await db.from('pz_community_profile_public').select('id,court_code,display_name,avatar_path').in('id',uniq);
  if(error)throw error;
  return new Map((data||[]).map((x:any)=>[x.id,{id:x.id,display_name:x.display_name,avatar_url:communityAvatarUrl(db,x.avatar_path)}]));
}
async function getTournament(db:any,id:string,court:string,owner:boolean,profileId:string|null){
  const {data:t,error:te}=await db.from('pz_tournaments').select('*').eq('id',id).eq('court_code',court).is('deleted_at',null).maybeSingle();
  if(te)throw te; if(!t || (!owner && (!t.published||t.status==='draft')))throw new Error('Không tìm thấy giải đấu công khai.');
  const {data:cats,error:ce}=await db.from('pz_tournament_categories').select('*').eq('tournament_id',id).order('created_at');if(ce)throw ce;
  const categoryIds=(cats||[]).map((x:any)=>x.id);
  let regs:any[]=[],groups:any[]=[],entries:any[]=[],matches:any[]=[],gallery:any[]=[],summary:any=null;
  let claimedManualIds:string[]=[];
  if(!owner&&profileId){
    const {data:claimedRows,error:claimedError}=await db.from('pz_tournament_athlete_profiles')
      .select('id').eq('court_code',court).eq('claimed_profile_id',profileId);
    if(claimedError)throw claimedError;
    claimedManualIds=(claimedRows||[]).map((x:any)=>String(x.id));
  }
  if(categoryIds.length){
    let rq=db.from('pz_tournament_registrations').select('*').in('category_id',categoryIds).order('registered_at',{ascending:false});
    if(!owner){
      if(profileId){
        const clauses=[`status.eq.approved`,`player_one_profile_id.eq.${profileId}`,`player_two_profile_id.eq.${profileId}`];
        if(claimedManualIds.length){const idList=claimedManualIds.join(',');clauses.push(`manual_player_one_athlete_id.in.(${idList})`,`manual_player_two_athlete_id.in.(${idList})`);}
        rq=rq.or(clauses.join(','));
      }else rq=rq.eq('status','approved');
    }
    const [r,g,m]=await Promise.all([rq,db.from('pz_tournament_groups').select('*').in('category_id',categoryIds).order('order_no'),db.from('pz_tournament_matches').select('*').in('category_id',categoryIds).order('stage').order('round_no').order('match_no')]);
    if(r.error)throw r.error;if(g.error)throw g.error;if(m.error)throw m.error;regs=r.data||[];groups=g.data||[];matches=m.data||[];
    if(groups.length){const {data:en,error:e}=await db.from('pz_tournament_group_entries').select('*').in('group_id',groups.map((x:any)=>x.id));if(e)throw e;entries=en||[];}
  }
  const [gal,su,duprResult]=await Promise.all([
    db.from('pz_tournament_gallery').select('*').eq('tournament_id',id).order('created_at',{ascending:false}).limit(200),
    db.from('pz_tournament_summaries').select('*').eq('tournament_id',id).maybeSingle(),
    db.from('pz_tournament_dupr_events').select('id,match_id,status,mode,score_a,score_b,algorithm_version,skip_reason,applied_at,reversed_at').eq('tournament_id',id)
  ]);
  if(gal.error)throw gal.error;if(su.error)throw su.error;if(duprResult.error)throw duprResult.error;
  gallery=(gal.data||[]).map((x:any)=>({...x,url:publicUrl(db,x.media_path)}));summary=su.data&&(owner||su.data.published)?{...su.data,poster_url:publicUrl(db,su.data.poster_path)}:null;
  const duprByMatch=new Map((duprResult.data||[]).map((x:any)=>[x.match_id,x]));
  const profIds=regs.flatMap((r:any)=>[r.player_one_profile_id,r.player_two_profile_id]).filter(Boolean);
  const profiles=await getProfileMap(db,profIds);
  const manualAthleteIds=regs.flatMap((r:any)=>[r.manual_player_one_athlete_id,r.manual_player_two_athlete_id]).filter(Boolean);
  const {data:manualAthletes,error:maError}=manualAthleteIds.length
    ? await db.from('pz_tournament_athlete_profiles').select('id,court_code,display_name,gender,dupr_singles,dupr_doubles,dupr_singles_matches,dupr_doubles_matches,dupr_singles_source,dupr_doubles_source,phone_hash,claimed_profile_id').in('id',[...new Set(manualAthleteIds)])
    : {data:[],error:null};
  if(maError)throw maError;
  const manualAthleteMap=new Map((manualAthletes||[]).map((x:any)=>[x.id,{id:x.id,display_name:x.display_name,avatar_url:'',is_tournament_only:true,gender:x.gender,dupr_singles:Number(x.dupr_singles),dupr_doubles:Number(x.dupr_doubles),dupr_singles_matches:Number(x.dupr_singles_matches||0),dupr_doubles_matches:Number(x.dupr_doubles_matches||0),dupr_singles_source:x.dupr_singles_source,dupr_doubles_source:x.dupr_doubles_source,claimed_profile_id:x.claimed_profile_id||null,phone_on_file:owner?!!x.phone_hash:undefined}]));
  const categoryById=new Map((cats||[]).map((x:any)=>[x.id,x]));
  const enrichedRegs=regs.map((r:any)=>{
    const one=profiles.get(r.player_one_profile_id)||manualAthleteMap.get(r.manual_player_one_athlete_id)||(r.manual_player_one_name?{id:r.manual_player_one_athlete_id||null,display_name:r.manual_player_one_name,avatar_url:'',is_manual:true}:null);
    const two=profiles.get(r.player_two_profile_id)||manualAthleteMap.get(r.manual_player_two_athlete_id)||(r.manual_player_two_name?{id:r.manual_player_two_athlete_id||null,display_name:r.manual_player_two_name,avatar_url:'',is_manual:true}:null);
    return {...r,dupr_mode:String(categoryById.get(r.category_id)?.code||'').endsWith('_singles')?'singles':'doubles',
      is_mine:!!profileId&&(r.player_one_profile_id===profileId||r.player_two_profile_id===profileId||manualAthleteMap.get(r.manual_player_one_athlete_id)?.claimed_profile_id===profileId||manualAthleteMap.get(r.manual_player_two_athlete_id)?.claimed_profile_id===profileId),
      player_one:one,player_two:two};
  });
  const regMap=new Map(enrichedRegs.map((r:any)=>[r.id,r]));
  const enrichedMatches=matches.map((m:any)=>({...m,team_a:regMap.get(m.team_a_registration_id)||null,team_b:regMap.get(m.team_b_registration_id)||null,winner:regMap.get(m.winner_registration_id)||null,dupr_event:duprByMatch.get(m.id)||null}));
  return {tournament:{...t,cover_url:publicUrl(db,t.cover_path)},categories:cats||[],registrations:enrichedRegs,groups:groups||[],group_entries:entries||[],matches:enrichedMatches,gallery,summary};
}
function makeStandings(group:any,entries:any[],matches:any[],regMap:Map<string,any>){
  const rows=entries.filter(e=>e.group_id===group.id).map(e=>{const r=regMap.get(e.registration_id);const snap=r?.dupr_snapshot||r?.dupr_at_registration||{};const d1=Number(snap.player_one?.selected||0),d2=Number(snap.player_two?.selected||0);return {registration_id:e.registration_id,seed_no:e.seed_no,dupr_seed:e.dupr_seed||null,played:0,wins:0,losses:0,points:0,for:0,against:0,diff:0,team:r,dupr:(d1+d2)/(d2?2:1)};});
  const by=new Map(rows.map(x=>[x.registration_id,x]));
  for(const m of matches.filter(x=>x.stage==='group'&&x.group_id===group.id&&['completed','forfeit'].includes(x.status)&&x.winner_registration_id)){
    const a=by.get(m.team_a_registration_id),b=by.get(m.team_b_registration_id);if(!a||!b)continue;
    a.played++;b.played++;a.for+=Number(m.score_a||0);a.against+=Number(m.score_b||0);b.for+=Number(m.score_b||0);b.against+=Number(m.score_a||0);
    if(m.winner_registration_id===a.registration_id){a.wins++;b.losses++;a.points+=2;}else{b.wins++;a.losses++;b.points+=2;}
  }
  rows.forEach(x=>x.diff=x.for-x.against);
  const tiedByPoints=new Map<number,any[]>();for(const row of rows){const key=row.points;if(!tiedByPoints.has(key))tiedByPoints.set(key,[]);tiedByPoints.get(key)!.push(row);}
  for(const tied of tiedByPoints.values())if(tied.length>1){const ids=new Set(tied.map(x=>x.registration_id));const mini=new Map(tied.map(x=>[x.registration_id,0]));for(const m of matches.filter(x=>x.stage==='group'&&x.group_id===group.id&&['completed','forfeit'].includes(x.status)&&x.winner_registration_id)){if(ids.has(m.team_a_registration_id)&&ids.has(m.team_b_registration_id))mini.set(m.winner_registration_id,(mini.get(m.winner_registration_id)||0)+2);}tied.forEach(x=>x.head_to_head_points=mini.get(x.registration_id)||0);}
  rows.sort((a,b)=>b.points-a.points||b.head_to_head_points-a.head_to_head_points||b.wins-a.wins||b.diff-a.diff||b.for-a.for||b.dupr-a.dupr||a.seed_no-b.seed_no);
  return rows.map((x,i)=>({...x,rank:i+1,advances:false}));
}
function nextPower(n:number){let p=1;while(p<n)p*=2;return p;}
function groupLabel(index:number){let n=index+1,label='';while(n>0){const r=(n-1)%26;label=String.fromCharCode(65+r)+label;n=Math.floor((n-1)/26);}return label;}
async function handle(req:Request):Promise<Response>{
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers:headersFor(req)});
  if(req.method!=='POST')return json(req,{error:'Method not allowed'},405);
  try{
    const input=await req.json();
    const action=String(input.action||'list');
    // Public health probe: confirms the deployed function and CORS path without
    // touching the database or exposing secrets. All business actions below
    // continue to require an owner token or an active guest session.
    if(action==='health')return json(req,{ok:true,service:'pz-tournaments',health:'ok'});
    const url=Deno.env.get('SUPABASE_URL')||'',key=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||'';
    if(!url||!key)return json(req,{error:'Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY.'},500);
    const db=createClient(url,key,{auth:{persistSession:false}});
    let owner=false,court='',profile:any=null,auth:any=null;
    if(input.p_owner){court=await ownerCourt(db,String(input.p_owner));owner=true;}
    else if(input.p_session_id && input.p_phone && input.p_court_code){
      auth=await persistentGuestAuth(db,String(input.p_session_id),String(input.p_phone),String(input.p_court_code),String(input.p_display_name||''));
      court=auth.court;profile=await ensureProfile(db,auth);
    }
    else return json(req,{error:'Bạn cần đăng nhập tài khoản PEAKZONE còn hiệu lực để sử dụng Giải đấu. Không cần đang ở Sảnh chờ hoặc Trà đá.'},401);

    if(action==='my_profile'){
      if(owner||!profile)return json(req,{error:'Hồ sơ cá nhân chỉ dành cho tài khoản người chơi.'},403);
      const rating=await duprForProfile(db,court,profile,'singles');
      const genderLabel=rating.gender==='female'?'Nữ':(rating.gender==='male'?'Nam':'Chưa cập nhật');
      const defaultRating=2.0;
      // A candidate appears only when its stored phone hash matches this authenticated PEAKZONE profile.
      // Neither the raw phone nor its hash is returned to the browser.
      const [candidateResult,linkedResult]=await Promise.all([
        db.from('pz_tournament_athlete_profiles')
          .select('id,display_name,gender,dupr_singles,dupr_doubles,dupr_singles_matches,dupr_doubles_matches,created_at')
          .eq('court_code',court).eq('phone_hash',profile.phone_hash).is('claimed_profile_id',null)
          .order('created_at',{ascending:false}).limit(50),
        db.from('pz_tournament_athlete_profiles')
          .select('id,display_name,gender,dupr_singles,dupr_doubles,dupr_singles_matches,dupr_doubles_matches,dupr_history,created_at')
          .eq('court_code',court).eq('claimed_profile_id',profile.id)
          .order('created_at',{ascending:false}).limit(100)
      ]);
      if(candidateResult.error)throw candidateResult.error;
      if(linkedResult.error)throw linkedResult.error;
      return json(req,{ok:true,profile:{
        id:profile.id,
        display_name:profile.display_name||auth?.member?.display_name||'Vận động viên',
        avatar_url:communityAvatarUrl(db,profile.avatar_path),
        gender:rating.gender||null,
        gender_label:genderLabel,
        dupr_general:rating.general,
        dupr_singles:rating.singles,
        dupr_doubles:rating.doubles,
        default_rating:defaultRating,
        rating_source:rating.source,
        updated_at:new Date().toISOString()
      },claim_candidates:candidateResult.data||[],linked_manual_profiles:linkedResult.data||[]});
    }
    if(action==='set_manual_athlete_phone'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được cập nhật số điện thoại VĐV.'},403);
      const athleteId=String(input.athlete_profile_id||'');
      const phone=digits(input.phone);
      if(!uuidRe.test(athleteId))return json(req,{error:'Mã hồ sơ VĐV không hợp lệ.'},400);
      if(phone&&(phone.length<9||phone.length>15))return json(req,{error:'Số điện thoại cần có từ 9 đến 15 chữ số.'},400);
      const {data:athlete,error:findError}=await db.from('pz_tournament_athlete_profiles')
        .select('id,court_code,phone_hash,claimed_profile_id')
        .eq('id',athleteId).eq('court_code',court).maybeSingle();
      if(findError)throw findError;
      if(!athlete)return json(req,{error:'Không tìm thấy hồ sơ VĐV thuộc sân này.'},404);
      const phoneHash=phone?await sha256('peakzone:phone:'+phone):null;
      const {error:updateError}=await db.from('pz_tournament_athlete_profiles')
        .update({phone_hash:phoneHash,updated_at:new Date().toISOString()})
        .eq('id',athleteId).eq('court_code',court);
      if(updateError)throw updateError;
      return json(req,{ok:true,athlete_profile_id:athleteId,phone_on_file:!!phoneHash,linked:!!athlete.claimed_profile_id});
    }
    if(action==='claim_manual_athlete_profiles'){
      if(owner||!profile)return json(req,{error:'Chỉ tài khoản người chơi đã xác minh mới nhận hồ sơ VĐV.'},403);
      const ids=[...new Set((Array.isArray(input.athlete_profile_ids)?input.athlete_profile_ids:[]).map((x:any)=>String(x||'')))];
      if(!ids.length||ids.length>50||ids.some((id:string)=>!uuidRe.test(id)))return json(req,{error:'Danh sách hồ sơ cần liên kết không hợp lệ.'},400);
      const {data:rows,error:rowsError}=await db.from('pz_tournament_athlete_profiles')
        .select('id,claimed_profile_id').eq('court_code',court).eq('phone_hash',profile.phone_hash).in('id',ids);
      if(rowsError)throw rowsError;
      if((rows||[]).length!==ids.length||(rows||[]).some((r:any)=>r.claimed_profile_id&&r.claimed_profile_id!==profile.id)){
        return json(req,{error:'Một hoặc nhiều hồ sơ không khớp số điện thoại đã xác minh hoặc đã được tài khoản khác nhận.'},409);
      }
      const pending=ids.filter((id:string)=>(rows||[]).some((r:any)=>r.id===id&&!r.claimed_profile_id));
      if(pending.length){
        const {error:updateError}=await db.from('pz_tournament_athlete_profiles')
          .update({claimed_profile_id:profile.id,claimed_at:new Date().toISOString(),updated_at:new Date().toISOString()})
          .eq('court_code',court).eq('phone_hash',profile.phone_hash).is('claimed_profile_id',null).in('id',pending);
        if(updateError)throw updateError;
      }
      return json(req,{ok:true,claimed:ids.length,profile_id:profile.id});
    }
    if(action==='list'){
      let q=db.from('pz_tournaments').select('id,name,cover_path,description,starts_at,venue,registration_deadline,fee,capacity,format,status,prize,published,created_at').eq('court_code',court).is('deleted_at',null).order('starts_at',{ascending:false});
      if(!owner)q=q.eq('published',true).neq('status','draft');
      const {data,error}=await q;if(error)throw error;const ids=(data||[]).map((x:any)=>x.id);
      const {data:cats,error:ce}=ids.length?await db.from('pz_tournament_categories').select('id,tournament_id,code,label,capacity,group_count,advancers_per_group,registration_locked').in('tournament_id',ids):{data:[],error:null};if(ce)throw ce;
      return json(req,{ok:true,tournaments:(data||[]).map((t:any)=>({...t,cover_url:publicUrl(db,t.cover_path),categories:(cats||[]).filter((c:any)=>c.tournament_id===t.id)}))});
    }
    if(action==='detail'){
      if(!uuidRe.test(String(input.tournament_id||'')))return json(req,{error:'Mã giải không hợp lệ.'},400);
      return json(req,{ok:true,detail:await getTournament(db,String(input.tournament_id),court,owner,profile?.id||null)});
    }
    if(action==='partner_options'){
      if(owner)return json(req,{ok:true,partners:[]});
      const {data,error}=await db.from('pz_community_profile_public').select('id,display_name,avatar_path').eq('court_code',court).neq('id',profile.id).order('display_name').limit(300);if(error)throw error;
      return json(req,{ok:true,partners:(data||[]).map((p:any)=>({id:p.id,name:p.display_name,avatar_url:communityAvatarUrl(db,p.avatar_path)}))});
    }
    if(action==='create'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được tạo giải.'},403);
      const x=input.tournament||{},name=safe(x.name,120),starts=safe(x.starts_at,10);
      if(name.length<2||!/^\d{4}-\d{2}-\d{2}$/.test(starts))return json(req,{error:'Tên giải hoặc ngày tổ chức chưa hợp lệ.'},400);
      const cap=Math.max(2,Math.min(512,Number(x.capacity)||64)),fee=Math.max(0,Number(x.fee)||0);
      const status=['draft','registration_open'].includes(x.status)?x.status:'draft';
      const rawCats=Array.isArray(input.categories)?input.categories:[];
      const validCats=rawCats.filter((c:any)=>CATEGORY_CODES.has(c.code));
      if(!validCats.length)return json(req,{error:'Hãy chọn ít nhất một nội dung thi đấu.'},400);
      const format=['groups_knockout','round_robin','knockout'].includes(x.format)?x.format:'groups_knockout';
      const rows=validCats.map((c:any)=>({code:c.code,label:CATEGORY_LABELS[c.code],capacity:Math.max(2,Math.min(512,Number(c.capacity)||64)),group_count:format==='knockout'?0:Math.max(1,Math.min(64,Number(c.group_count)||1)),advancers_per_group:format==='knockout'?0:Math.max(1,Math.min(32,Number(c.advancers_per_group)||1)),seeded_by_dupr:!!c.seeded_by_dupr,group_rounds:c.group_rounds==='double'?'double':'single'}));
      const {data:t,error}=await db.from('pz_tournaments').insert({court_code:court,name,starts_at:starts,cover_path:safe(x.cover_path,500)||null,description:safe(x.description,3000),venue:safe(x.venue,180),registration_deadline:/^\d{4}-\d{2}-\d{2}$/.test(String(x.registration_deadline||''))?x.registration_deadline:null,fee,capacity:cap,format,status,prize:safe(x.prize,1500),published:status!=='draft'}).select('*').single();
      if(error||!t)throw error||new Error('Không tạo được giải.');
      const {error:catError}=await db.from('pz_tournament_categories').insert(rows.map((r:any)=>({...r,tournament_id:t.id})));if(catError){await db.from('pz_tournaments').delete().eq('id',t.id);throw catError;}
      return json(req,{ok:true,tournament:t});
    }
    if(action==='update'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được sửa giải.'},403);
      const id=String(input.tournament_id||''),x=input.tournament||{};if(!uuidRe.test(id))return json(req,{error:'Mã giải không hợp lệ.'},400);
      const patch:any={updated_at:new Date().toISOString()};
      for(const k of ['name','description','venue','prize','cover_path'])if(x[k]!==undefined)patch[k]=k==='cover_path'?(safe(x[k],500)||null):safe(x[k],k==='description'?3000:k==='prize'?1500:k==='name'?120:180);
      if(x.starts_at!==undefined&&/^\d{4}-\d{2}-\d{2}$/.test(String(x.starts_at)))patch.starts_at=x.starts_at;
      if(x.registration_deadline!==undefined)patch.registration_deadline=/^\d{4}-\d{2}-\d{2}$/.test(String(x.registration_deadline))?x.registration_deadline:null;
      if(x.fee!==undefined)patch.fee=Math.max(0,Number(x.fee)||0);if(x.capacity!==undefined)patch.capacity=Math.max(2,Math.min(512,Number(x.capacity)||2));
      if(x.format!==undefined&&['groups_knockout','round_robin','knockout'].includes(x.format))patch.format=x.format;
      const {data,error}=await db.from('pz_tournaments').update(patch).eq('id',id).eq('court_code',court).is('deleted_at',null).select('*').maybeSingle();if(error)throw error;if(!data)return json(req,{error:'Không tìm thấy giải hoặc giải đã được xóa.'},404);
      return json(req,{ok:true,tournament:data});
    }
    if(action==='delete'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được xóa giải.'},403);
      const id=String(input.tournament_id||'');
      if(!uuidRe.test(id))return json(req,{error:'Mã giải không hợp lệ.'},400);
      const {data:tournament,error:te}=await db.from('pz_tournaments').select('id,name,deleted_at').eq('id',id).eq('court_code',court).is('deleted_at',null).maybeSingle();
      if(te)throw te;
      if(!tournament)return json(req,{error:'Không tìm thấy giải hoặc giải đã được xóa.'},404);
      // Soft-delete: hide the tournament from both public and owner lists, but retain
      // registrations, athlete IDs, groups, matches, final scores and DUPR ledger.
      const now=new Date().toISOString();
      const {error:de}=await db.from('pz_tournaments').update({
        deleted_at:now,published:false,status:'cancelled',updated_at:now
      }).eq('id',id).eq('court_code',court).is('deleted_at',null);
      if(de)throw de;
      return json(req,{ok:true,deleted_id:id,soft_deleted:true,history_preserved:true});
    }
    if(action==='status'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được đổi trạng thái.'},403);
      const id=String(input.tournament_id||''),status=String(input.status||'');if(!uuidRe.test(id)||!['draft','registration_open','registration_closed','in_progress','completed','cancelled'].includes(status))return json(req,{error:'Trạng thái không hợp lệ.'},400);
      const {data,error}=await db.from('pz_tournaments').update({status,published:status!=='draft',updated_at:new Date().toISOString()}).eq('id',id).eq('court_code',court).is('deleted_at',null).select('*').maybeSingle();if(error)throw error;if(!data)return json(req,{error:'Không tìm thấy giải hoặc giải đã được xóa.'},404);return json(req,{ok:true,tournament:data});
    }
    if(action==='register'){
      if(owner||!profile)return json(req,{error:'Người chơi cần đăng nhập để đăng ký.'},403);
      const categoryId=String(input.category_id||''),partnerId=String(input.partner_profile_id||'');if(!uuidRe.test(categoryId)||(partnerId&&!uuidRe.test(partnerId)))return json(req,{error:'Nội dung hoặc đồng đội không hợp lệ.'},400);
      const {data:cat,error:ce}=await db.from('pz_tournament_categories').select('*,tournament:pz_tournaments!inner(id,court_code,status,registration_deadline)').eq('id',categoryId).maybeSingle();if(ce)throw ce;if(!cat||cat.tournament.court_code!==court)return json(req,{error:'Không tìm thấy nội dung thi đấu.'},404);
      if(cat.registration_locked||cat.tournament.status!=='registration_open')return json(req,{error:'Giải hiện không mở đăng ký hoặc danh sách đã khóa.'},409);
      if(cat.tournament.registration_deadline&&cat.tournament.registration_deadline<new Date().toISOString().slice(0,10))return json(req,{error:'Đã quá hạn đăng ký.'},409);
      const doubles=isDoubles(cat.code);if(doubles!==!!partnerId)return json(req,{error:doubles?'Nội dung đôi cần chọn đồng đội.':'Nội dung đơn không cần đồng đội.'},400);
      let partner:any=null;if(partnerId){if(partnerId===profile.id)return json(req,{error:'Không thể chọn chính mình làm đồng đội.'},400);const {data,error}=await db.from('pz_community_profiles').select('id,court_code,phone_hash,display_name,avatar_path').eq('id',partnerId).eq('court_code',court).maybeSingle();if(error)throw error;if(!data)return json(req,{error:'Không tìm thấy hồ sơ đồng đội tại PEAKZONE.'},404);partner=data;}
      const {count,error:countError}=await db.from('pz_tournament_registrations').select('id',{count:'exact',head:true}).eq('category_id',categoryId).in('status',['pending','approved']);if(countError)throw countError;if(Number(count||0)>=Number(cat.capacity))return json(req,{error:'Nội dung đã đủ số đội/vận động viên.'},409);
      const dupr1=await duprForProfile(db,court,profile,cat.code.endsWith('_singles')?'singles':'doubles',cat.code);
      const dupr2=partner?await duprForProfile(db,court,partner,cat.code.endsWith('_singles')?'singles':'doubles',cat.code):null;
      const teamName=safe(input.team_name,120)||(partner?`${profile.display_name} / ${partner.display_name}`:profile.display_name);
      const {data,error}=await db.from('pz_tournament_registrations').insert({category_id:categoryId,player_one_profile_id:profile.id,player_two_profile_id:partner?.id||null,team_name:teamName,status:'pending',dupr_at_registration:{player_one:dupr1,player_two:dupr2}}).select('*').single();
      if(error){if(/duplicate|already registered/i.test(error.message))return json(req,{error:'Bạn hoặc đồng đội đã đăng ký nội dung này.'},409);throw error;}
      return json(req,{ok:true,registration:data});
    }
    if(action==='cancel_registration'){
      if(owner||!profile)return json(req,{error:'Không có quyền hủy đăng ký.'},403);
      const id=String(input.registration_id||'');if(!uuidRe.test(id))return json(req,{error:'Mã đăng ký không hợp lệ.'},400);
      const {data:reg,error:re}=await db.from('pz_tournament_registrations').select('id,category_id,player_one_profile_id,player_two_profile_id,status,category:pz_tournament_categories!inner(registration_locked)').eq('id',id).maybeSingle();if(re)throw re;
      if(!reg||![reg.player_one_profile_id,reg.player_two_profile_id].includes(profile.id))return json(req,{error:'Không tìm thấy đăng ký của bạn.'},404);
      if(!await ensureCategoryCourt(db,reg.category_id,court))return json(req,{error:'Không tìm thấy đăng ký của bạn.'},404);
      if(reg.category.registration_locked||!['pending','approved'].includes(reg.status))return json(req,{error:'Đăng ký đã khóa hoặc không còn trạng thái có thể hủy.'},409);
      const {error}=await db.from('pz_tournament_registrations').update({status:'cancelled',updated_at:new Date().toISOString()}).eq('id',id);if(error)throw error;return json(req,{ok:true});
    }
    if(action==='import_roster'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được nhập danh sách vận động viên.'},403);
      const categoryId=String(input.category_id||'');
      if(!uuidRe.test(categoryId))return json(req,{error:'Mã nội dung thi đấu không hợp lệ.'},400);
      if(!Array.isArray(input.players)||input.players.length<1||input.players.length>512)return json(req,{error:'Danh sách phải có từ 1 đến 512 đội/vận động viên.'},400);
      if(!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Nội dung thi đấu không thuộc sân này.'},404);
      const {data:cat,error:ce}=await db.from('pz_tournament_categories').select('id,code,capacity,bracket_locked').eq('id',categoryId).maybeSingle();if(ce)throw ce;if(!cat)return json(req,{error:'Không tìm thấy nội dung thi đấu.'},404);
      if(cat.bracket_locked)return json(req,{error:'Sơ đồ Knock-out đã khóa; không thể nhập danh sách.'},409);
      const isDouble=String(cat.code||'').endsWith('_doubles');
      const players=input.players.map((p:any,index:number)=>{
        const name=safe(p?.name,100),partnerName=safe(p?.partner_name,100);
        const numberOrNull=(value:any)=>{if(value===null||value===undefined||String(value).trim()==='')return null;const n=Number(value);if(!Number.isFinite(n)||n<2||n>8)throw new Error(`Dòng ${index+1}: DUPR phải nằm trong khoảng 2.00 đến 8.00.`);return Number(n.toFixed(2));};
        if(!name)throw new Error(`Dòng ${index+1}: thiếu tên vận động viên.`);
        if(isDouble&&!partnerName)throw new Error(`Dòng ${index+1}: nội dung đôi cần tên VĐV thứ hai.`);
        if(!isDouble&&partnerName)throw new Error(`Dòng ${index+1}: nội dung đơn không nhận đồng đội.`);
        return {name,partner_name:partnerName||null,dupr:numberOrNull(p?.dupr),partner_dupr:numberOrNull(p?.partner_dupr),gender:safe(p?.gender,12),partner_gender:safe(p?.partner_gender,12),group_label:safe(p?.group_label,24).replace(/^bảng\s*/i,'').trim().toUpperCase(),team_name:safe(p?.team_name,120)};
      });
      const {data,error}=await db.rpc('pz_admin_import_tournament_roster',{p_category_id:categoryId,p_players:players});if(error)throw error;
      return json(req,{ok:true,...(data&&typeof data==='object'?data:{})});
    }
    if(action==='append_roster'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được thêm vận động viên vào giải đang mở.'},403);
      const categoryId=String(input.category_id||'');
      if(!uuidRe.test(categoryId)||!Array.isArray(input.players)||input.players.length<1||input.players.length>256)return json(req,{error:'Danh sách hoặc mã nội dung không hợp lệ.'},400);
      if(!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Nội dung thi đấu không thuộc sân này.'},404);
      const {data:cat,error:ce}=await db.from('pz_tournament_categories').select('id,code,bracket_locked').eq('id',categoryId).maybeSingle();if(ce)throw ce;if(!cat)return json(req,{error:'Không tìm thấy nội dung thi đấu.'},404);
      // Live roster additions are allowed; SQL RPC appends safely without mutating a locked KO bracket.
      const isDouble=String(cat.code||'').endsWith('_doubles');
      const players=input.players.map((p:any,index:number)=>{
        const name=safe(p?.name,100),partnerName=safe(p?.partner_name,100);
        const rating=(value:any)=>{if(value===null||value===undefined||String(value).trim()==='')return null;const n=Number(String(value).replace(',','.'));if(!Number.isFinite(n)||n<2||n>8)throw new Error(`Dòng ${index+1}: DUPR phải nằm trong khoảng 2.00 đến 8.00.`);return Number(n.toFixed(2));};
        if(!name)throw new Error(`Dòng ${index+1}: thiếu tên vận động viên.`);
        if(isDouble&&!partnerName)throw new Error(`Dòng ${index+1}: nội dung đôi cần tên VĐV thứ hai.`);
        if(!isDouble&&partnerName)throw new Error(`Dòng ${index+1}: nội dung đơn không nhận đồng đội.`);
        return {name,partner_name:partnerName||null,dupr:rating(p?.dupr),partner_dupr:rating(p?.partner_dupr),gender:safe(p?.gender,12),partner_gender:safe(p?.partner_gender,12),group_label:safe(p?.group_label,24).replace(/^bảng\s*/i,'').trim().toUpperCase(),team_name:safe(p?.team_name,120)};
      });
      const {data,error}=await db.rpc('pz_admin_append_tournament_roster',{p_category_id:categoryId,p_players:players});if(error)throw error;
      return json(req,{ok:true,...(data&&typeof data==='object'?data:{})});
    }
    if(action==='registration_decision'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới duyệt đăng ký.'},403);
      const id=String(input.registration_id||''),status=String(input.status||'');if(!uuidRe.test(id)||!['approved','rejected'].includes(status))return json(req,{error:'Dữ liệu duyệt không hợp lệ.'},400);
      const {data:existing,error:checkError}=await db.from('pz_tournament_registrations').select('id,category_id').eq('id',id).maybeSingle();if(checkError)throw checkError;if(!existing||!await ensureCategoryCourt(db,existing.category_id,court))return json(req,{error:'Không tìm thấy đăng ký.'},404);
      const {data:catLock,error:cl}=await db.from('pz_tournament_categories').select('registration_locked').eq('id',existing.category_id).maybeSingle();if(cl)throw cl;if(catLock?.registration_locked)return json(req,{error:'Danh sách đã khóa, không thể thay đổi đăng ký.'},409);
      const {data,error}=await db.from('pz_tournament_registrations').update({status,approved_at:status==='approved'?new Date().toISOString():null,updated_at:new Date().toISOString()}).eq('id',id).select('*').maybeSingle();if(error)throw error;if(!data)return json(req,{error:'Không tìm thấy đăng ký.'},404);return json(req,{ok:true,registration:data});
    }
    if(action==='lock_registrations'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới khóa danh sách.'},403);
      const categoryId=String(input.category_id||'');if(!uuidRe.test(categoryId))return json(req,{error:'Mã nội dung không hợp lệ.'},400);if(!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Không tìm thấy nội dung.'},404);
      const {data:cat,error:ce}=await db.from('pz_tournament_categories').select('id,code,tournament_id,registration_locked').eq('id',categoryId).maybeSingle();if(ce)throw ce;if(!cat)return json(req,{error:'Không tìm thấy nội dung.'},404);
      if(cat.registration_locked)return json(req,{error:'Danh sách đã khóa trước đó.'},409);
      const {count:pendingCount,error:pe0}=await db.from('pz_tournament_registrations').select('id',{count:'exact',head:true}).eq('category_id',categoryId).eq('status','pending');if(pe0)throw pe0;if(Number(pendingCount||0)>0)return json(req,{error:'Còn đăng ký đang chờ duyệt. Hãy duyệt hoặc từ chối hết trước khi khóa danh sách.'},409);
      const {data:regs,error}=await db.from('pz_tournament_registrations').select('id,player_one_profile_id,player_two_profile_id,registration_source,status').eq('category_id',categoryId).eq('status','approved');if(error)throw error;
      const ids=(regs||[]).filter((r:any)=>r.registration_source!=='manual').flatMap((r:any)=>[r.player_one_profile_id,r.player_two_profile_id]).filter(Boolean);const {data:profiles,error:pe}=ids.length?await db.from('pz_community_profiles').select('id,court_code,phone_hash').in('id',[...new Set(ids)]):{data:[],error:null};if(pe)throw pe;
      const profileMap=new Map((profiles||[]).map((x:any)=>[x.id,x]));
      for(const r of regs||[]){
        // Manual roster ratings are supplied by the organizer; preserve and label them as manual.
        if(r.registration_source==='manual'||!r.player_one_profile_id)continue;
        const p1=profileMap.get(r.player_one_profile_id),p2=r.player_two_profile_id?profileMap.get(r.player_two_profile_id):null;const mode=cat.code.endsWith('_singles')?'singles':'doubles';const s1=p1?await duprForProfile(db,court,p1,mode,cat.code):null;const s2=p2?await duprForProfile(db,court,p2,mode,cat.code):null;const snapshot={captured_at:new Date().toISOString(),player_one:s1,player_two:s2};const {error:ue}=await db.from('pz_tournament_registrations').update({dupr_snapshot:snapshot,updated_at:new Date().toISOString()}).eq('id',r.id);if(ue)throw ue;
      }
      const {error:le}=await db.from('pz_tournament_categories').update({registration_locked:true}).eq('id',categoryId);if(le)throw le;return json(req,{ok:true,locked:true,approved_count:(regs||[]).length});
    }
    if(action==='draw_groups'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới chia bảng.'},403);
      const categoryId=String(input.category_id||'');if(!uuidRe.test(categoryId))return json(req,{error:'Mã nội dung không hợp lệ.'},400);if(!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Không tìm thấy nội dung.'},404);
      const {data:cat,error:ce}=await db.from('pz_tournament_categories').select('*').eq('id',categoryId).maybeSingle();if(ce)throw ce;if(!cat)return json(req,{error:'Không tìm thấy nội dung.'},404);
      if(!cat.registration_locked)return json(req,{error:'Hãy khóa danh sách đăng ký trước khi chia bảng.'},409);
      if(cat.bracket_locked)return json(req,{error:'Sơ đồ đã khóa, không thể chia lại bảng.'},409);
      const {data:regs,error}=await db.from('pz_tournament_registrations').select('*').eq('category_id',categoryId).eq('status','approved').order('registered_at');if(error)throw error;
      const count=Number(input.group_count??cat.group_count),adv=Math.max(0,Number(input.advancers_per_group??cat.advancers_per_group));
      if(regs.length<2||!Number.isInteger(count)||count<1||count>64||count>regs.length||adv<1||adv>Math.floor(regs.length/count))return json(req,{error:'Cấu hình số bảng hoặc số đội đi tiếp không hợp lệ.'},400);
      const {data:oldMatches,error:om}=await db.from('pz_tournament_matches').select('id,status').eq('category_id',categoryId);if(om)throw om;if((oldMatches||[]).some((m:any)=>['completed','forfeit'].includes(m.status)))return json(req,{error:'Đã có kết quả trận đấu; không thể chia lại bảng.'},409);
      const {data:oldGroups,error:og}=await db.from('pz_tournament_groups').select('id').eq('category_id',categoryId);if(og)throw og;
      const {error:dm}=await db.from('pz_tournament_matches').delete().eq('category_id',categoryId);if(dm)throw dm;
      const oldGroupIds=(oldGroups||[]).map((x:any)=>x.id);
      if(oldGroupIds.length){const {error:de}=await db.from('pz_tournament_group_entries').delete().in('group_id',oldGroupIds);if(de)throw de;}
      const {error:dg}=await db.from('pz_tournament_groups').delete().eq('category_id',categoryId);if(dg)throw dg;
      const ranked=(regs||[]).map((r:any)=>{const s=r.dupr_snapshot||r.dupr_at_registration||{};const p1=Number(s.player_one?.selected||0),p2=Number(s.player_two?.selected||0);return {...r,duprSeed:(p1+p2)/(p2?2:1)};});
      const useSeed=input.seeded_by_dupr??cat.seeded_by_dupr;
      if(useSeed)ranked.sort((a:any,b:any)=>(b.duprSeed??-1)-(a.duprSeed??-1)||String(a.registered_at).localeCompare(String(b.registered_at)));
      else for(let i=ranked.length-1;i>0;i--){const r=new Uint32Array(1);crypto.getRandomValues(r);const j=r[0]%(i+1);[ranked[i],ranked[j]]=[ranked[j],ranked[i]];}
      const groups=[];for(let i=0;i<count;i++){const {data:g,error:ge}=await db.from('pz_tournament_groups').insert({category_id:categoryId,label:groupLabel(i),order_no:i+1}).select('*').single();if(ge)throw ge;groups.push(g);}
      const assigned=groups.map(()=>[]);ranked.forEach((r:any,i:number)=>{const row=Math.floor(i/count),col=i%count,index=row%2===0?col:count-1-col;assigned[index].push({registration_id:r.id,seed_no:assigned[index].length+1,dupr_seed:r.duprSeed||null});});
      for(let i=0;i<groups.length;i++){const batch=assigned[i].map(x=>({...x,group_id:groups[i].id}));if(batch.length){const {error:ie}=await db.from('pz_tournament_group_entries').insert(batch);if(ie)throw ie;}}
      for(let gi=0;gi<groups.length;gi++){const ids=assigned[gi].map(x=>x.registration_id);for(let i=0;i<ids.length;i++)for(let j=i+1;j<ids.length;j++){const {error:me}=await db.from('pz_tournament_matches').insert({category_id:categoryId,stage:'group',group_id:groups[gi].id,round_no:1,match_no:i*ids.length+j,team_a_registration_id:ids[i],team_b_registration_id:ids[j]});if(me)throw me;if(cat.group_rounds==='double'){const {error:de}=await db.from('pz_tournament_matches').insert({category_id:categoryId,stage:'group',group_id:groups[gi].id,round_no:2,match_no:i*ids.length+j,team_a_registration_id:ids[j],team_b_registration_id:ids[i]});if(de)throw de;}}}
      await db.from('pz_tournament_categories').update({group_count:count,advancers_per_group:adv,seeded_by_dupr:!!(input.seeded_by_dupr??cat.seeded_by_dupr),bracket_locked:false}).eq('id',categoryId);
      return json(req,{ok:true,groups:groups.length,teams:regs.length,advancers:count*adv});
    }
    if(action==='prepare_manual_groups'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được tạo khung bảng thủ công.'},403);
      const categoryId=String(input.category_id||'');
      if(!uuidRe.test(categoryId))return json(req,{error:'Mã nội dung không hợp lệ.'},400);
      if(!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Không tìm thấy nội dung.'},404);
      const groupCount=Number(input.group_count??4),advancers=Number(input.advancers_per_group??2);
      if(!Number.isInteger(groupCount)||groupCount<1||groupCount>64||!Number.isInteger(advancers)||advancers<1||advancers>32){
        return json(req,{error:'Số bảng hoặc số đội đi tiếp mỗi bảng không hợp lệ.'},400);
      }
      const {data,error}=await db.rpc('pz_admin_prepare_manual_tournament_groups',{
        p_category_id:categoryId,
        p_group_count:groupCount,
        p_advancers_per_group:advancers
      });
      if(error)throw error;
      return json(req,{ok:true,...(data&&typeof data==='object'?data:{})});
    }
    if(action==='save_group_assignments'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được chỉnh sửa danh sách bảng.'},403);
      const categoryId=String(input.category_id||'');
      if(!uuidRe.test(categoryId))return json(req,{error:'Mã nội dung không hợp lệ.'},400);
      if(!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Không tìm thấy nội dung.'},404);
      if(!Array.isArray(input.assignments)||input.assignments.length<2||input.assignments.length>512)return json(req,{error:'Danh sách phân bảng không hợp lệ.'},400);
      const assignments=input.assignments.map((x:any)=>({registration_id:String(x?.registration_id||''),group_id:String(x?.group_id||'')}));
      if(assignments.some((x:any)=>!uuidRe.test(x.registration_id)||!uuidRe.test(x.group_id)))return json(req,{error:'Có đội hoặc bảng được chọn không hợp lệ.'},400);
      const {data,error}=await db.rpc('pz_admin_save_tournament_group_assignments',{p_category_id:categoryId,p_assignments:assignments});
      if(error)throw error;
      return json(req,{ok:true,...(data&&typeof data==='object'?data:{})});
    }
    if(action==='swap_bracket_slots'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới chỉnh sửa cặp đấu.'},403);
      const categoryId=String(input.category_id||''),aId=String(input.match_a_id||''),bId=String(input.match_b_id||''),aSlot=String(input.slot_a||''),bSlot=String(input.slot_b||'');
      if(!uuidRe.test(categoryId)||!uuidRe.test(aId)||!uuidRe.test(bId)||aId===bId||!['a','b'].includes(aSlot)||!['a','b'].includes(bSlot))return json(req,{error:'Thông tin đổi cặp đấu không hợp lệ.'},400);
      if(!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Không tìm thấy nội dung.'},404);
      const {data:cat,error:ce}=await db.from('pz_tournament_categories').select('id,bracket_locked').eq('id',categoryId).maybeSingle();if(ce)throw ce;if(!cat)return json(req,{error:'Không tìm thấy nội dung.'},404);
      if(cat.bracket_locked)return json(req,{error:'Sơ đồ đã khóa, không thể đổi cặp.'},409);
      const {data:all,error:ae}=await db.from('pz_tournament_matches').select('*').eq('category_id',categoryId).eq('stage','knockout').order('round_no').order('match_no');if(ae)throw ae;
      if((all||[]).some((m:any)=>['completed','forfeit'].includes(m.status)&&!m.is_bye))return json(req,{error:'Đã có trận Knock-out thực tế; không thể đổi cặp.'},409);
      const firstRound=Math.min(...(all||[]).map((m:any)=>Number(m.round_no)||999));
      const first=(all||[]).filter((m:any)=>m.round_no===firstRound),ma=first.find((m:any)=>m.id===aId),mb=first.find((m:any)=>m.id===bId);
      if(!ma||!mb)return json(req,{error:'Chỉ được đổi vị trí ở vòng Knock-out đầu tiên.'},400);
      const ca= aSlot==='a'?ma.team_a_registration_id:ma.team_b_registration_id;
      const cb= bSlot==='a'?mb.team_a_registration_id:mb.team_b_registration_id;
      const nextA={team_a_registration_id:ma.team_a_registration_id,team_b_registration_id:ma.team_b_registration_id};
      const nextB={team_a_registration_id:mb.team_a_registration_id,team_b_registration_id:mb.team_b_registration_id};
      if(aSlot==='a')nextA.team_a_registration_id=cb;else nextA.team_b_registration_id=cb;
      if(bSlot==='a')nextB.team_a_registration_id=ca;else nextB.team_b_registration_id=ca;
      const normalize=(x:any)=>{const a=x.team_a_registration_id,b=x.team_b_registration_id;return a&&!b?{status:'completed',winner_registration_id:a,is_bye:true}:b&&!a?{status:'completed',winner_registration_id:b,is_bye:true}:{status:'scheduled',winner_registration_id:null,is_bye:false};};
      const patchA={...nextA,...normalize(nextA),score_a:null,score_b:null,result_note:'',updated_at:new Date().toISOString()};
      const patchB={...nextB,...normalize(nextB),score_a:null,score_b:null,result_note:'',updated_at:new Date().toISOString()};
      const {error:ua}=await db.from('pz_tournament_matches').update(patchA).eq('id',aId);if(ua)throw ua;
      const {error:ub}=await db.from('pz_tournament_matches').update(patchB).eq('id',bId);if(ub)throw ub;
      for(const [m,patched] of [[ma,patchA],[mb,patchB]] as any[]){if(m.next_match_id){const col=m.next_slot==='b'?'team_b_registration_id':'team_a_registration_id';const {error:un}=await db.from('pz_tournament_matches').update({[col]:patched.winner_registration_id,updated_at:new Date().toISOString()}).eq('id',m.next_match_id);if(un)throw un;}}
      return json(req,{ok:true,swapped:true});
    }
    if(action==='lock_bracket'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới khóa sơ đồ.'},403);
      const categoryId=String(input.category_id||'');if(!uuidRe.test(categoryId)||!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Không tìm thấy nội dung.'},404);
      const {data:cat,error:ce}=await db.from('pz_tournament_categories').select('id,bracket_locked').eq('id',categoryId).maybeSingle();if(ce)throw ce;if(!cat)return json(req,{error:'Không tìm thấy nội dung.'},404);
      const {data:matches,error:me}=await db.from('pz_tournament_matches').select('id,status,is_bye,team_a_registration_id,team_b_registration_id').eq('category_id',categoryId).eq('stage','knockout');if(me)throw me;
      if(!(matches||[]).length)return json(req,{error:'Hãy tạo sơ đồ Knock-out trước.'},409);
      if((matches||[]).some((m:any)=>['completed','forfeit'].includes(m.status)&&!m.is_bye))return json(req,{error:'Đã có kết quả trận, không thể thay đổi khóa sơ đồ.'},409);
      const {error}=await db.from('pz_tournament_categories').update({bracket_locked:true}).eq('id',categoryId);if(error)throw error;return json(req,{ok:true,locked:true});
    }
    if(action==='record_result'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới nhập kết quả.'},403);
      const id=String(input.match_id||''),sa=Number(input.score_a),sb=Number(input.score_b);
      if(!uuidRe.test(id))return json(req,{error:'Mã trận không hợp lệ.'},400);
      if(!Number.isInteger(sa)||!Number.isInteger(sb)||sa<0||sb<0||sa===sb)return json(req,{error:'Tỷ số không hợp lệ. Hai bên cần có tỷ số khác nhau.'},400);
      if(!await ensureMatchCourt(db,id,court))return json(req,{error:'Không tìm thấy trận.'},404);
      const {data,error}=await db.rpc('pz_tournament_record_result_atomic',{
        p_match_id:id,p_score_a:sa,p_score_b:sb,p_note:safe(input.note,500),p_changed_by:'owner'
      });
      if(error)throw error;
      return json(req,{ok:true,...(data&&typeof data==='object'?data:{})});
    }
    if(action==='revert_result'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới được hoàn tác kết quả.'},403);
      const id=String(input.match_id||'');if(!uuidRe.test(id))return json(req,{error:'Mã trận không hợp lệ.'},400);
      if(!await ensureMatchCourt(db,id,court))return json(req,{error:'Không tìm thấy trận.'},404);
      const {data,error}=await db.rpc('pz_tournament_revert_result_atomic',{
        p_match_id:id,p_reason:safe(input.reason,500)||'Chủ sân hoàn tác kết quả',p_changed_by:'owner'
      });
      if(error)throw error;
      return json(req,{ok:true,...(data&&typeof data==='object'?data:{})});
    }
    if(action==='forfeit_match'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới xử lý bỏ cuộc.'},403);
      const id=String(input.match_id||''),slot=String(input.winner_slot||'');
      if(!uuidRe.test(id)||!['a','b'].includes(slot))return json(req,{error:'Dữ liệu bỏ cuộc không hợp lệ.'},400);
      if(!await ensureMatchCourt(db,id,court))return json(req,{error:'Không tìm thấy trận.'},404);
      const {data,error}=await db.rpc('pz_tournament_forfeit_result_atomic',{
        p_match_id:id,p_winner_slot:slot,p_note:safe(input.note,500),p_changed_by:'owner'
      });
      if(error)throw error;
      return json(req,{ok:true,...(data&&typeof data==='object'?data:{})});
    }
    if(action==='schedule_match'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới xếp lịch trận.'},403);
      const id=String(input.match_id||'');if(!uuidRe.test(id))return json(req,{error:'Mã trận không hợp lệ.'},400);if(!await ensureMatchCourt(db,id,court))return json(req,{error:'Không tìm thấy trận.'},404);
      const patch:any={updated_at:new Date().toISOString(),court_label:safe(input.court_label,80)};
      if(input.scheduled_at===null||input.scheduled_at==='')patch.scheduled_at=null;
      else {const dt=new Date(input.scheduled_at);if(Number.isNaN(dt.getTime()))return json(req,{error:'Giờ thi đấu không hợp lệ.'},400);patch.scheduled_at=dt.toISOString();}
      const {data,error}=await db.from('pz_tournament_matches').update(patch).eq('id',id).select('*').maybeSingle();if(error)throw error;if(!data)return json(req,{error:'Không tìm thấy trận.'},404);return json(req,{ok:true,match:data});
    }
    if(action==='match_status'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới đổi trạng thái trận.'},403);
      const id=String(input.match_id||''),status=String(input.status||'');if(!uuidRe.test(id)||!['postponed','cancelled','scheduled'].includes(status))return json(req,{error:'Trạng thái trận không hợp lệ.'},400);if(!await ensureMatchCourt(db,id,court))return json(req,{error:'Không tìm thấy trận.'},404);
      const {data:match,error:me}=await db.from('pz_tournament_matches').select('id,status,score_a,score_b,winner_registration_id').eq('id',id).maybeSingle();if(me)throw me;if(!match)return json(req,{error:'Không tìm thấy trận.'},404);
      if(['completed','forfeit'].includes(match.status))return json(req,{error:'Trận đã có kết quả. Hãy sửa kết quả thay vì đổi trạng thái.'},409);
      const {data,error}=await db.from('pz_tournament_matches').update({status,updated_at:new Date().toISOString()}).eq('id',id).select('*').single();if(error)throw error;
      const {error:ae}=await db.from('pz_tournament_result_audit').insert({match_id:id,changed_by:'owner',old_result:{status:match.status},new_result:{status}});if(ae)throw ae;return json(req,{ok:true,match:data});
    }
    if(action==='make_knockout'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới tạo Knock-out.'},403);
      const categoryId=String(input.category_id||'');if(!uuidRe.test(categoryId))return json(req,{error:'Mã nội dung không hợp lệ.'},400);if(!await ensureCategoryCourt(db,categoryId,court))return json(req,{error:'Không tìm thấy nội dung.'},404);
      const {data:cat,error:ce}=await db.from('pz_tournament_categories').select('*,tournament:pz_tournaments!inner(format)').eq('id',categoryId).maybeSingle();if(ce)throw ce;if(!cat)return json(req,{error:'Không tìm thấy nội dung.'},404);
      if(cat.bracket_locked)return json(req,{error:'Sơ đồ Knock-out đã khóa.'},409);
      if(!cat.registration_locked)return json(req,{error:'Hãy khóa danh sách đăng ký trước khi tạo Knock-out.'},409);
      const {data:regs,error:re}=await db.from('pz_tournament_registrations').select('*').eq('category_id',categoryId).eq('status','approved');if(re)throw re;
      let qualifiers:any[]=[];
      if(cat.tournament?.format==='knockout'){
        const ranked=(regs||[]).map((r:any)=>{const s=r.dupr_snapshot||r.dupr_at_registration||{};const vals=[s.player_one?.selected,s.player_two?.selected].filter((v:any)=>v!==null&&v!==undefined&&Number.isFinite(Number(v)));return {...r,duprSeed:vals.length?vals.reduce((a:number,b:any)=>a+Number(b),0)/vals.length:null};});
        if(cat.seeded_by_dupr)ranked.sort((a:any,b:any)=>(b.duprSeed??-1)-(a.duprSeed??-1)||String(a.registered_at).localeCompare(String(b.registered_at)));
        qualifiers=ranked.map((r:any)=>({registration_id:r.id,rank:1,points:0,diff:0,for:0,group_id:null,group_label:''}));
      } else {
        const {data:groups,error:ge}=await db.from('pz_tournament_groups').select('*').eq('category_id',categoryId).order('order_no');if(ge)throw ge;
        const groupIds=(groups||[]).map((g:any)=>g.id);if(!groupIds.length)return json(req,{error:'Chưa có bảng. Hãy chia bảng trước.'},409);
        const {data:entries,error:ee}=await db.from('pz_tournament_group_entries').select('*').in('group_id',groupIds);if(ee)throw ee;
        const regMap=new Map((regs||[]).map((r:any)=>[r.id,r]));const {data:gm,error:me}=await db.from('pz_tournament_matches').select('*').eq('category_id',categoryId).eq('stage','group');if(me)throw me;
        if((gm||[]).some((m:any)=>!['completed','forfeit'].includes(m.status)))return json(req,{error:'Chưa hoàn thành toàn bộ trận vòng bảng.'},409);
        for(const g of groups||[]){const standings=makeStandings(g,entries||[],gm||[],regMap);standings.slice(0,Number(cat.advancers_per_group)||1).forEach((x:any)=>qualifiers.push({...x,group_id:g.id,group_label:g.label}));}
      }
      if(qualifiers.length<2)return json(req,{error:'Cần ít nhất hai đội đủ điều kiện vào Knock-out.'},400);
      qualifiers.sort((a,b)=>a.rank-b.rank||b.points-a.points||b.diff-a.diff||b.for-a.for||String(a.group_label||'').localeCompare(String(b.group_label||'')));
      const randomDraw=input.random_draw===true||(!cat.seeded_by_dupr&&input.random_draw!==false);
      if(randomDraw){for(let i=qualifiers.length-1;i>0;i--){const r=new Uint32Array(1);crypto.getRandomValues(r);const j=r[0]%(i+1);[qualifiers[i],qualifiers[j]]=[qualifiers[j],qualifiers[i]];}}
      const bracketSize=nextPower(qualifiers.length);const padded=[...qualifiers,...Array(bracketSize-qualifiers.length).fill(null)];
      for(let i=0;i<bracketSize/2;i++){const j=bracketSize-1-i;if(padded[i]&&padded[j]&&padded[i].group_id&&padded[j].group_id&&padded[i].group_id===padded[j].group_id){const swap=padded.findIndex((x:any,k:number)=>k>bracketSize/2&&x&&x.group_id!==padded[i].group_id);if(swap>0)[padded[j],padded[swap]]=[padded[swap],padded[j]];}}
      const {data:oldMatches,error:oldErr}=await db.from('pz_tournament_matches').select('id,status,is_bye').eq('category_id',categoryId).eq('stage','knockout');if(oldErr)throw oldErr;if((oldMatches||[]).some((m:any)=>['completed','forfeit'].includes(m.status)&&!m.is_bye))return json(req,{error:'Đã có kết quả Knock-out; không thể tạo lại sơ đồ.'},409);
      await db.from('pz_tournament_matches').delete().eq('category_id',categoryId).eq('stage','knockout');
      const rounds:any[][]=[];let matchesInRound=bracketSize/2,round=1;while(matchesInRound>=1){const rows=[];for(let i=0;i<matchesInRound;i++)rows.push({category_id:categoryId,stage:'knockout',round_no:round,match_no:i+1});const {data,error}=await db.from('pz_tournament_matches').insert(rows).select('*');if(error)throw error;rounds.push(data||[]);matchesInRound/=2;round++;}
      for(let r=0;r<rounds.length-1;r++)for(let i=0;i<rounds[r].length;i++){const next=rounds[r+1][Math.floor(i/2)];const {error}=await db.from('pz_tournament_matches').update({next_match_id:next.id,next_slot:i%2===0?'a':'b'}).eq('id',rounds[r][i].id);if(error)throw error;}
      for(let i=0;i<rounds[0].length;i++){const a=padded[i],b=padded[bracketSize-1-i];const patch:any={team_a_registration_id:a?.registration_id||null,team_b_registration_id:b?.registration_id||null};if(a&&!b){patch.status='completed';patch.winner_registration_id=a.registration_id;patch.is_bye=true;}const {error}=await db.from('pz_tournament_matches').update(patch).eq('id',rounds[0][i].id);if(error)throw error;
        if(a&&!b&&rounds.length>1){const next=rounds[1][Math.floor(i/2)];const slot=i%2===0?'team_a_registration_id':'team_b_registration_id';const {error:ne}=await db.from('pz_tournament_matches').update({[slot]:a.registration_id}).eq('id',next.id);if(ne)throw ne;}}
      await db.from('pz_tournament_categories').update({bracket_locked:false}).eq('id',categoryId);
      return json(req,{ok:true,bracket_size:bracketSize,qualifiers:qualifiers.length,rounds:rounds.length,random_draw:randomDraw,locked:false});
    }
    if(action==='finish'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới kết thúc giải.'},403);
      const id=String(input.tournament_id||'');if(!uuidRe.test(id))return json(req,{error:'Mã giải không hợp lệ.'},400);
      const {data:tournament,error:te}=await db.from('pz_tournaments').select('id,format').eq('id',id).eq('court_code',court).maybeSingle();if(te)throw te;if(!tournament)return json(req,{error:'Không tìm thấy giải.'},404);
      const {data:cats,error:ce}=await db.from('pz_tournament_categories').select('*').eq('tournament_id',id);if(ce)throw ce;
      const summary:any={tournament_id:id,finished_at:new Date().toISOString(),categories:[]};
      for(const c of cats||[]){
        const {data:regs,error:re}=await db.from('pz_tournament_registrations').select('*').eq('category_id',c.id).eq('status','approved');if(re)throw re;
        let champion:any=null,runner:any=null,third:any[]=[];let finalScore:any=null;
        const {data:ko,error:ke}=await db.from('pz_tournament_matches').select('*').eq('category_id',c.id).eq('stage','knockout').order('round_no',{ascending:false}).order('match_no');if(ke)throw ke;
        if((ko||[]).length){
          const topRound=Math.max(...(ko||[]).map((m:any)=>m.round_no||0));const final=(ko||[]).find((m:any)=>m.round_no===topRound);
          if(!final||!['completed','forfeit'].includes(final.status))return json(req,{error:`Nội dung ${c.label} chưa có kết quả chung kết được xác nhận.`},409);
          const winnerId=final.winner_registration_id;const finalistLoser=[final.team_a_registration_id,final.team_b_registration_id].find((x:any)=>x&&x!==winnerId);
          champion=(regs||[]).find((r:any)=>r.id===winnerId)||null;runner=(regs||[]).find((r:any)=>r.id===finalistLoser)||null;finalScore={a:final.score_a,b:final.score_b};
          const semis=(ko||[]).filter((m:any)=>m.round_no===topRound-1&&['completed','forfeit'].includes(m.status));
          third=semis.map((m:any)=>[m.team_a_registration_id,m.team_b_registration_id].find((x:any)=>x&&x!==m.winner_registration_id)).filter(Boolean).map((rid:string)=>(regs||[]).find((r:any)=>r.id===rid)).filter(Boolean);
        } else {
          if(tournament.format!=='round_robin')return json(req,{error:`Nội dung ${c.label} chưa có sơ đồ Knock-out và kết quả chung kết.`},409);
          const {data:groups,error:ge}=await db.from('pz_tournament_groups').select('*').eq('category_id',c.id).order('order_no');if(ge)throw ge;
          const gids=(groups||[]).map((g:any)=>g.id);if(!gids.length)return json(req,{error:`Nội dung ${c.label} chưa có lịch thi đấu.`},409);
          const {data:entries,error:ee}=await db.from('pz_tournament_group_entries').select('*').in('group_id',gids);if(ee)throw ee;
          const {data:gm,error:me}=await db.from('pz_tournament_matches').select('*').eq('category_id',c.id).eq('stage','group');if(me)throw me;
          if((gm||[]).some((m:any)=>!['completed','forfeit'].includes(m.status)))return json(req,{error:`Nội dung ${c.label} còn trận vòng bảng chưa xác nhận.`},409);
          const regMap=new Map((regs||[]).map((r:any)=>[r.id,r]));const ranked=(groups||[]).flatMap((g:any)=>makeStandings(g,entries||[],gm||[],regMap)).sort((a:any,b:any)=>b.points-a.points||b.wins-a.wins||b.diff-a.diff||b.for-a.for||a.seed_no-b.seed_no);
          champion=ranked[0]?.team||null;runner=ranked[1]?.team||null;third=ranked[2]?.team?[ranked[2].team]:[];
        }
        const allTeams=[champion,runner,...third].filter(Boolean);const profIds=allTeams.flatMap((r:any)=>[r.player_one_profile_id,r.player_two_profile_id]).filter(Boolean);const profiles=await getProfileMap(db,profIds);
        const teamView=(r:any)=>r?{id:r.id,name:r.team_name,player_one:profiles.get(r.player_one_profile_id)||(r.manual_player_one_name?{display_name:r.manual_player_one_name,avatar_url:''}:null),player_two:r.player_two_profile_id?profiles.get(r.player_two_profile_id)||null:(r.manual_player_two_name?{display_name:r.manual_player_two_name,avatar_url:''}:null),dupr_snapshot:r.dupr_snapshot,registration_source:r.registration_source}:null;
        summary.categories.push({category_id:c.id,label:c.label,champion:teamView(champion),runner_up:teamView(runner),third_place:third.map(teamView).filter(Boolean),final_score:finalScore});
      }
      const {error:up}=await db.from('pz_tournaments').update({status:'completed',updated_at:new Date().toISOString()}).eq('id',id).eq('court_code',court);if(up)throw up;
      const {error:su}=await db.from('pz_tournament_summaries').upsert({tournament_id:id,summary,published:false,updated_at:new Date().toISOString()},{onConflict:'tournament_id'});if(su)throw su;return json(req,{ok:true,summary});
    }
    if(action==='summary_publish'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới công bố tổng kết.'},403);
      const id=String(input.tournament_id||''),path=safe(input.poster_path,600);
      const categoryId=String(input.poster_category_id||''),categoryLabel=safe(input.poster_category_label,120);
      if(!uuidRe.test(id)||!isTournamentMediaPath(path,court,id))return json(req,{error:'Poster không hợp lệ.'},400);
      if(!categoryId||!uuidRe.test(categoryId))return json(req,{error:'Hãy chọn một nội dung thi đấu hợp lệ cho poster.'},400);
      if(!await ensureTournamentCourt(db,id,court))return json(req,{error:'Không tìm thấy giải đấu.'},404);
      const {data:s,error}=await db.from('pz_tournament_summaries').select('summary,poster_path').eq('tournament_id',id).maybeSingle();
      if(error)throw error;if(!s)return json(req,{error:'Chưa có dữ liệu tổng kết. Hãy kết thúc giải trước.'},404);
      const summaryData=s.summary&&typeof s.summary==='object'&&!Array.isArray(s.summary)?s.summary:{};
      const categories=Array.isArray(summaryData.categories)?summaryData.categories:[];
      const selected=categories.find((item:any)=>String(item.category_id)===categoryId);
      if(!selected)return json(req,{error:'Nội dung poster không thuộc tổng kết của giải này.'},404);
      const nextSummary={...summaryData,poster_category_id:categoryId,poster_category_label:categoryLabel||selected.label||'Nội dung',poster_replaced_at:new Date().toISOString()};
      const now=new Date().toISOString();
      const {error:up}=await db.from('pz_tournament_summaries').update({summary:nextSummary,poster_path:path,published:true,published_at:now,updated_at:now}).eq('tournament_id',id);
      if(up)throw up;
      // Remove only the previously published summary poster object after the new one is saved.
      const oldPath=String(s.poster_path||'');
      if(oldPath&&oldPath!==path&&isTournamentMediaPath(oldPath,court,id)){
        try {
          if (isR2ObjectPath(oldPath)) await deleteR2Object(oldPath);
          else {
            const {error:removeError}=await db.storage.from('pz-tournaments').remove([oldPath]);
            if(removeError)console.warn('[pz-tournaments] previous summary poster cleanup:',removeError.message);
          }
        } catch (removeError) { console.warn('[pz-tournaments] previous summary poster cleanup:',removeError); }
      }
      return json(req,{ok:true,poster_url:publicUrl(db,path),poster_category_id:categoryId,poster_category_label:nextSummary.poster_category_label,replaced_previous:true});
    }
    if(action==='upload_sign'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới tải ảnh giải đấu.'},403);
      const mime=String(input.mime||'').toLowerCase(),size=Number(input.size||0),id=String(input.tournament_id||'');if(!ALLOWED_MEDIA.has(mime)||!Number.isFinite(size)||size<=0||size>50*1024*1024)return json(req,{error:'Định dạng hoặc dung lượng tệp không hợp lệ (tối đa 50 MB).'},400);
      if(!uuidRe.test(id))return json(req,{error:'Mã giải không hợp lệ.'},400);if(!await ensureTournamentCourt(db,id,court))return json(req,{error:'Không tìm thấy giải đấu.'},404);
      const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov'} as Record<string,string>)[mime];
      const folder=String(input.folder||(mime.startsWith('video/')?'videos':'posts'));
      if(!['covers','posts','videos'].includes(folder)||(mime.startsWith('video/')&&folder!=='videos')||(!mime.startsWith('image/')&&folder!=='videos'))return json(req,{error:'Thư mục lưu ảnh/video giải đấu không hợp lệ.'},400);
      const useR2=isR2Configured();
      const path=useR2?`${folder}/tournaments/${court}/${id}/${crypto.randomUUID()}.${ext}`:`${court}/${id}/${crypto.randomUUID()}.${ext}`;
      if(useR2){const upload_url=await createR2UploadUrl(path,mime);return json(req,{ok:true,backend:'r2',path,upload_url,upload_headers:{'Content-Type':mime},url:publicUrl(db,path)});}
      const {data,error}=await db.storage.from('pz-tournaments').createSignedUploadUrl(path,{upsert:false});if(error||!data?.token)throw error||new Error('Không tạo được link tải tệp.');return json(req,{ok:true,backend:'supabase',path,token:data.token,url:publicUrl(db,path)});
    }
    if(action==='gallery_add'){
      if(!owner)return json(req,{error:'Chỉ chủ sân mới thêm album.'},403);
      const id=String(input.tournament_id||''),path=safe(input.media_path,600),mime=String(input.mime||'');if(!uuidRe.test(id)||!isTournamentMediaPath(path,court,id)||!ALLOWED_MEDIA.has(mime))return json(req,{error:'Ảnh/video album không hợp lệ.'},400);if(!await ensureTournamentCourt(db,id,court))return json(req,{error:'Không tìm thấy giải đấu.'},404);
      const {data,error}=await db.from('pz_tournament_gallery').insert({tournament_id:id,media_path:path,mime,kind:['opening','match','award','team','behind_scenes','video','moment'].includes(input.kind)?input.kind:'moment',caption:safe(input.caption,500)}).select('*').single();if(error)throw error;return json(req,{ok:true,item:{...data,url:publicUrl(db,path)}});
    }
    return json(req,{error:'Thao tác giải đấu không được hỗ trợ.'},400);
  }catch(e){console.error('[pz-tournaments]',e);return json(req,{error:errText(e)},400);}
}
Deno.serve(handle);
