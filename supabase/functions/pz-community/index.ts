import { createClient } from 'npm:@supabase/supabase-js@2';
import { createR2UploadUrl, isR2Configured, isR2ObjectPath, r2PublicUrl } from '../_shared/r2.ts';

const ALLOWED_ORIGINS = new Set([
  'https://xevesanvantri.netlify.app',
  'https://vantrixeve.netlify.app',
  'https://peakzone-0wpi.netlify.app',
  'https://peakzone-xevevantri.netlify.app',
  'https://peakzone-xevevt.netlify.app',
  'https://sanpick.edgeone.dev',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
]);
const corsHeadersFor = (origin: string) => {
  const validLocal = /^https?:\/\/localhost(?::\d+)?$/.test(origin);
  const allowedOrigin = ALLOWED_ORIGINS.has(origin) || validLocal ? origin : 'https://xevesanvantri.netlify.app';
  return {
    'Access-Control-Allow-Origin': allowedOrigin,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
  };
};
const json = (body: unknown, status = 200, headers: Record<string,string> = corsHeadersFor('https://xevesanvantri.netlify.app')) => new Response(JSON.stringify(body), {
  status, headers: { ...headers, 'Content-Type': 'application/json' },
});
const enc = new TextEncoder();
const digits = (v: unknown) => String(v || '').replace(/\D/g, '');
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const safeText = (v: unknown, max: number) => String(v ?? '').replace(/\u0000/g, '').trim().slice(0, max);
const toHex = (b: Uint8Array) => [...b].map(x => x.toString(16).padStart(2, '0')).join('');
async function sha256(value: string) {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value))));
}
function publicUrl(db: any, path: string | null | undefined) {
  if (!path) return '';
  if (isR2ObjectPath(path)) return r2PublicUrl(path);
  return db.storage.from('pz-community').getPublicUrl(path).data.publicUrl;
}
function publicMedia(db: any, media: any) {
  if (!media || typeof media !== 'object') return media;
  if (media.mime === 'video/youtube') {
    const id = String(media.video_id || '');
    if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return { ...media, url: '' };
    return { ...media, url: `https://www.youtube-nocookie.com/embed/${id}`, source_url: `https://www.youtube.com/watch?v=${id}` };
  }
  return { ...media, url: publicUrl(db, media.path) };
}
function extractYouTubeId(value: string) {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!['youtube.com','m.youtube.com','youtu.be','youtube-nocookie.com'].includes(host)) return '';
    let id = '';
    if (host === 'youtu.be') id = url.pathname.split('/').filter(Boolean)[0] || '';
    else id = url.searchParams.get('v') || (url.pathname.match(/^\/(?:embed|shorts|live)\/([A-Za-z0-9_-]{11})/) || [])[1] || '';
    return /^[A-Za-z0-9_-]{11}$/.test(id) ? id : '';
  } catch { return ''; }
}

const normalizeCode = (value: unknown) => String(value || '').trim().toUpperCase();
async function authenticate(db: any, token: string, ownerToken = '') {
  if (!token || token.length < 40 || token.length > 200) throw new Error('Phiên Sảnh giao lưu không hợp lệ. Hãy vào lại Sảnh chờ hoặc Trà đá Vân Trì.');
  const tokenHash = await sha256(token);
  const { data: member, error: memberError } = await db.from('pz_lobby_members')
    .select('id,session_id,court_code,room_code,phone,display_name,last_seen,left_at')
    .eq('token_hash', tokenHash).is('left_at', null).gt('last_seen', new Date(Date.now() - 3 * 60 * 1000).toISOString()).maybeSingle();
  if (memberError || !member) throw new Error('Phiên Sảnh giao lưu đã hết hạn. Vui lòng mở lại Sảnh chờ hoặc Trà đá Vân Trì.');
  const courtCode = normalizeCode(member.court_code), roomCode = normalizeCode(member.room_code);

  // The venue owner joins Trà đá Vân Trì with a lobby-member token, but does not
  // have a guest_sessions row. Verify the separate owner token and bind both
  // tokens to the same court before allowing community actions.
  if (ownerToken) {
    if (!ownerToken || ownerToken.length < 40 || ownerToken.length > 200) throw new Error('Phiên chủ sân không hợp lệ. Vui lòng đăng nhập lại chủ sân.');
    const { data: ownerCourt, error: ownerError } = await db.rpc('pz_owner_token_court', { p_owner: ownerToken });
    if (ownerError || !ownerCourt || normalizeCode(ownerCourt) !== courtCode) throw new Error('Phiên chủ sân không còn hiệu lực hoặc không thuộc sân này.');
    return { member, guest: null, isOwner: true, identityHash: await sha256('peakzone:community-owner:' + courtCode), courtCode, roomCode };
  }

  const { data: guest, error: guestError } = await db.from('guest_sessions')
    .select('id,court_code,room_code,phone_hash,status,expires_at')
    .eq('id', member.session_id).eq('status', 'active').gt('expires_at', new Date().toISOString()).maybeSingle();
  if (guestError || !guest || normalizeCode(guest.court_code) !== courtCode || normalizeCode(guest.room_code) !== roomCode || !guest.phone_hash) {
    throw new Error('Phiên khách không còn hiệu lực. Vui lòng đăng nhập lại.');
  }
  return { member, guest, isOwner: false, identityHash: guest.phone_hash, courtCode, roomCode };
}

async function ensureProfile(db: any, auth: any) {
  const displayName = safeText(auth.member.display_name, 60) || (auth.isOwner ? 'Chủ sân' : 'Thành viên');
  const identityHash = String(auth.identityHash || auth.guest?.phone_hash || '');
  if (!identityHash) throw new Error('Không xác định được danh tính hồ sơ Cộng đồng.');
  const { data: existing, error: readError } = await db.from('pz_community_profiles')
    .select('id,court_code,display_name,avatar_path,cover_path,bio').eq('court_code', auth.courtCode)
    .eq('phone_hash', identityHash).maybeSingle();
  if (readError) throw new Error('Không đọc được hồ sơ cộng đồng: ' + readError.message);
  let data = existing;
  // A stable per-court owner hash lets the owner keep one community profile without
  // manufacturing a guest identity or inserting a guest_sessions record.
  if (!data) {
    const { data: inserted, error } = await db.from('pz_community_profiles').insert({
      court_code: auth.courtCode, phone_hash: identityHash, display_name: displayName,
    }).select('id,court_code,display_name,avatar_path,cover_path,bio').single();
    if (error || !inserted) throw new Error('Không tạo được hồ sơ cộng đồng: ' + (error?.message || 'unknown'));
    data = inserted;
  } else if (data.display_name !== displayName) {
    const { data: updated, error } = await db.from('pz_community_profiles').update({
      display_name: displayName, updated_at: new Date().toISOString(),
    }).eq('id', data.id).select('id,court_code,display_name,avatar_path,cover_path,bio').single();
    if (error || !updated) throw new Error('Không đồng bộ được tên hồ sơ: ' + (error?.message || 'unknown'));
    data = updated;
  }
  return { ...data, bio: String(data.bio || ''), avatar_url: publicUrl(db, data.avatar_path), cover_url: publicUrl(db, data.cover_path) };
}

async function getFollowStats(db: any, courtCode: string, viewerProfileId: string, targetProfileId: string) {
  const followerQuery = db.from('pz_community_follows').select('id', { count:'exact', head:true })
    .eq('court_code', courtCode).eq('following_profile_id', targetProfileId);
  const followingQuery = db.from('pz_community_follows').select('id', { count:'exact', head:true })
    .eq('court_code', courtCode).eq('follower_profile_id', targetProfileId);
  const relationQuery = viewerProfileId && viewerProfileId !== targetProfileId
    ? db.from('pz_community_follows').select('id').eq('court_code', courtCode)
        .eq('follower_profile_id', viewerProfileId).eq('following_profile_id', targetProfileId).maybeSingle()
    : Promise.resolve({ data:null, error:null });
  const [followers, following, relation] = await Promise.all([followerQuery, followingQuery, relationQuery]);
  if (followers.error) throw new Error('Không đọc được số người theo dõi: ' + followers.error.message);
  if (following.error) throw new Error('Không đọc được danh sách đang theo dõi: ' + following.error.message);
  if (relation.error) throw new Error('Không đọc được trạng thái theo dõi: ' + relation.error.message);
  return {
    followers_count:Number(followers.count || 0),
    following_count:Number(following.count || 0),
    is_following:!!relation.data,
  };
}

async function isVerifiedCheckin(db: any, auth: any) {
  if (auth.isOwner) return { ok: false, at: null };
  const { data: row, error } = await db.from('peakzone_state').select('data').eq('court_code', auth.courtCode).maybeSingle();
  if (error || !row?.data) return { ok: false, at: null };
  const root = row.data?.state && typeof row.data.state === 'object' ? row.data.state : row.data;
  const rooms = Array.isArray(root?.rooms) ? root.rooms : [];
  const players = Array.isArray(root?.players) ? root.players : [];
  const phone = digits(auth.member.phone);
  // Sảnh chờ and Trà đá Vân Trì share one feed. The social room code can differ
  // from the physical booking room, so verify against any live check-in belonging
  // to this same phone at this venue instead of requiring the current social room.
  const roomById = new Map(rooms.map((room: any) => [String(room?.id || ''), room]));
  const today = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Ho_Chi_Minh', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  const player = players.find((p: any) => {
    if (digits(p?.phone) !== phone || !String(p?.roomId || '') || !roomById.has(String(p.roomId)) || p?.left || !p?.checkedInAt) return false;
    const raw = p.checkedInAt;
    let ms = typeof raw === 'number' ? raw : Number(raw);
    if (!Number.isFinite(ms) || ms <= 0) ms = Date.parse(String(raw));
    if (!Number.isFinite(ms) || ms <= 0) return false;
    if (ms < 1e12) ms *= 1000; // tolerate Unix seconds from older check-in records
    const localDay = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Ho_Chi_Minh', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date(ms));
    return localDay === today;
  });
  if (!player) return { ok: false, at: null, roomCode: null };
  const checkedRoom: any = roomById.get(String(player.roomId));
  let stamp = typeof player.checkedInAt === 'number' ? player.checkedInAt : Number(player.checkedInAt);
  if (!Number.isFinite(stamp) || stamp <= 0) stamp = Date.parse(String(player.checkedInAt));
  if (stamp < 1e12) stamp *= 1000;
  return { ok: true, at: new Date(stamp).toISOString(), roomCode: String(checkedRoom?.code || '') };
}

async function handle(req: Request): Promise<Response> {
  const responseHeaders = corsHeadersFor(req.headers.get('origin') || '');
  const respond = (body: unknown, status = 200) => json(body, status, responseHeaders);
  if (req.method === 'OPTIONS') return new Response('ok', { headers: responseHeaders });
  if (req.method !== 'POST') return respond({ error: 'Method not allowed' }, 405);
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !serviceKey) return respond({ error: 'Thiếu SUPABASE_URL hoặc SUPABASE_SERVICE_ROLE_KEY.' }, 500);
    const input = await req.json();
    const action = String(input.action || 'bootstrap');
    const db = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

    // Read-only deployment diagnostic for migration 43, migration 49 and owner auth.
    // This branch deliberately does not require a guest or owner token.
    if (action === 'health') {
      const probe = async (table: string, column: string) => {
        const { error } = await db.from(table).select(column, { head:true, count:'exact' }).limit(1);
        return !error;
      };
      const [profiles, publicProfiles, posts, reactions, comments, reports, calls, devices, pushDeliveries, feedStats, roomSend, ownerValidator, ownerPing, buckets, profileExtension, publicProfileExtension, notifications, videoAuth, dayControl, dayModeRpc, dayOpenRpc, guardedAttendanceRpc, follows] = await Promise.all([
        probe('pz_community_profiles','id'), probe('pz_community_profile_public','id'),
        probe('pz_community_posts','id'), probe('pz_community_reactions','post_id'),
        probe('pz_community_comments','id'), probe('pz_community_reports','id'),
        probe('pz_call_push_invites','call_id'), probe('pz_native_call_devices','id'),
        probe('pz_chat_push_deliveries','event_id'),
        db.rpc('pz_community_feed_stats',{p_post_ids:[],p_profile_id:null}).then((r:any)=>!r.error).catch(()=>false),
        db.rpc('pz_room_send',{p_token:'health-probe',p_event:'__healthcheck__',p_payload:{}}).then((r:any)=>!r.error && r.data?.status==='invalid').catch(()=>false),
        db.rpc('pz_owner_token_court',{p_owner:''}).then((r:any)=>!r.error && (r.data===null || r.data==='')).catch(()=>false),
        db.rpc('pz_lobby_owner_ping',{p_owner:'',p_token:''}).then((r:any)=>!r.error && r.data?.status==='unauthorized').catch(()=>false),
        db.storage.listBuckets().then((r:any)=>!r.error && (r.data||[]).some((b:any)=>b.id==='pz-community')).catch(()=>false),
        probe('pz_community_profiles','cover_path,bio'),
        probe('pz_community_profile_public','cover_path,bio'),
        probe('pz_community_notifications','id'),
        db.rpc('pz_lobby_video_auth',{p_token:'health-probe-invalid',p_owner:''}).then((r:any)=>!r.error && r.data?.status==='unauthorized').catch(()=>false),
        db.from('pz_lobby_day_control').select('court_code',{head:true,count:'exact'}).limit(1).then((r:any)=>!r.error).catch(()=>false),
        db.rpc('pz_lobby_mode_status',{p_court:''}).then((r:any)=>!r.error && r.data?.status==='invalid_court').catch(()=>false),
        db.rpc('pz_lobby_set_social_mode',{p_owner:'',p_social:false}).then((r:any)=>!r.error && r.data?.status==='unauthorized').catch(()=>false),
        db.rpc('pz_lobby_join_daily',{p_court:'',p_room:'',p_phone:'',p_name:'',p_session_id:null,p_time_slots:[],p_attendance_mode:'invalid'}).then((r:any)=>!r.error && r.data?.status==='bad_phone').catch(()=>false),
        probe('pz_community_follows','id'),
      ]);
      const checks = {
        migration43_community_tables: [profiles,publicProfiles,posts,reactions,comments,reports,calls,devices].every(Boolean),
        migration43_storage_bucket: !!buckets,
        migration49_push_delivery_table: !!pushDeliveries,
        migration49_feed_stats_rpc: !!feedStats,
        migration49_room_send_rpc: !!roomSend,
        owner_token_validator: !!ownerValidator,
        owner_lobby_ping_rpc: !!ownerPing,
        migration75_profile_cover_bio: !!profileExtension && !!publicProfileExtension,
        migration75_notifications_table: !!notifications,
        migration76_lobby_video_auth: !!videoAuth,
        migration77_persistent_day_control: !!dayControl,
        migration77_mode_status_rpc: !!dayModeRpc,
        migration77_owner_open_rpc: !!dayOpenRpc,
        migration77_guarded_attendance_rpc: !!guardedAttendanceRpc,
        migration82_community_follows: !!follows,
      };
      const ready = Object.entries(checks).filter(([key])=>key!=='migration76_lobby_video_auth').every(([,value])=>Boolean(value));
      const video_ready = !!videoAuth;
      return respond({ok:ready,service:'pz-community',version:'2026-12-28-community-r2-profile-crop-post-02',ready,video_ready,checks,...(!ready?{error:'Một hoặc nhiều đối tượng migration 43/49/75/77 hoặc quyền xác thực còn thiếu.'}:{})}, ready?200:503);
    }

    const auth = await authenticate(db, String(input.p_token || ''), String(input.p_owner || ''));
    const profile = await ensureProfile(db, auth);
    const courtCode = auth.courtCode;

    if (action === 'room_profiles') {
      const { data: members, error } = await db.from('pz_lobby_members').select('id,phone,display_name')
        .eq('court_code', courtCode).eq('room_code', auth.roomCode).order('joined_at', { ascending: false }).limit(300);
      if (error) throw error;
      // Match lobby members to private identity hashes server-side. Only public profile
      // id/name/avatar fields are returned; phone numbers and hashes never leave the Edge Function.
      const rows = await Promise.all((members || []).map(async (m: any) => ({
        member_id: m.id,
        phone_hash: auth.isOwner && String(m.id) === String(auth.member.id)
          ? auth.identityHash
          : await sha256('peakzone:phone:' + digits(m.phone)),
      })));
      const values = [...new Set(rows.map(x => x.phone_hash))];
      let identityRows: any[] = [], profiles: any[] = [];
      if (values.length) {
        const { data, error: e } = await db.from('pz_community_profiles').select('id,phone_hash').eq('court_code', courtCode).in('phone_hash', values);
        if (e) throw e;
        identityRows = data || [];
        const ids = [...new Set(identityRows.map((x: any) => x.id))];
        if (ids.length) {
          const { data: publicRows, error: publicError } = await db.from('pz_community_profile_public').select('id,display_name,avatar_path,cover_path,bio').in('id', ids);
          if (publicError) throw publicError;
          profiles = publicRows || [];
        }
      }
      const idByHash = new Map(identityRows.map((x: any) => [x.phone_hash, x.id]));
      const publicById = new Map(profiles.map((p: any) => [p.id, p]));
      return respond({ ok: true, members: rows.map(x => { const profileId = idByHash.get(x.phone_hash); const p: any = profileId ? publicById.get(profileId) : null; return p ? { member_id: x.member_id, profile_id: profileId, display_name: p.display_name, bio: String(p.bio || ''), avatar_url: publicUrl(db, p.avatar_path), cover_url: publicUrl(db, p.cover_path) } : null; }).filter(Boolean) });
    }

    if (action === 'profile') return respond({ ok: true, profile });

    if (action === 'follow_toggle') {
      const targetProfileId = String(input.target_profile_id || '');
      if (!uuidRe.test(targetProfileId)) return respond({ error:'Mã hồ sơ cần theo dõi không hợp lệ.' },400);
      if (targetProfileId === profile.id) return respond({ error:'Bạn không thể tự theo dõi chính mình.' },400);
      const { data: target, error: targetError } = await db.from('pz_community_profile_public')
        .select('id').eq('id',targetProfileId).eq('court_code',courtCode).maybeSingle();
      if (targetError) throw targetError;
      if (!target) return respond({ error:'Không tìm thấy hồ sơ này trong cộng đồng Vân Trì.' },404);
      const { data: existing, error: existingError } = await db.from('pz_community_follows')
        .select('id').eq('court_code',courtCode).eq('follower_profile_id',profile.id)
        .eq('following_profile_id',targetProfileId).maybeSingle();
      if (existingError) throw existingError;
      let isFollowing = false;
      if (existing) {
        const { error } = await db.from('pz_community_follows').delete().eq('id',existing.id).eq('court_code',courtCode);
        if (error) throw new Error('Không bỏ theo dõi được: ' + error.message);
      } else {
        const { error } = await db.from('pz_community_follows').insert({
          court_code:courtCode, follower_profile_id:profile.id, following_profile_id:targetProfileId,
        });
        if (error && error.code !== '23505') throw new Error('Không lưu được lượt theo dõi: ' + error.message);
        isFollowing = true;
      }
      const stats = await getFollowStats(db,courtCode,profile.id,targetProfileId);
      return respond({ ok:true, ...stats, is_following:isFollowing });
    }

    if (action === 'profile_view') {
      const profileId = String(input.profile_id || '');
      if (!uuidRe.test(profileId)) return respond({ error: 'Mã hồ sơ không hợp lệ.' }, 400);
      const { data: target, error: targetError } = await db.from('pz_community_profile_public')
        .select('id,court_code,display_name,avatar_path,cover_path,bio,updated_at')
        .eq('id', profileId).eq('court_code', courtCode).maybeSingle();
      if (targetError) throw targetError;
      if (!target) return respond({ error: 'Không tìm thấy hồ sơ trong cộng đồng Vân Trì.' }, 404);
      const { data: targetPosts, error: postsError } = await db.from('pz_community_posts')
        .select('id,category,content,media,created_at,updated_at')
        .eq('court_code', courtCode).eq('author_profile_id', profileId).eq('is_deleted', false)
        .order('created_at', { ascending: false }).limit(10);
      if (postsError) throw postsError;
      const followStats = await getFollowStats(db,courtCode,profile.id,target.id);
      const publicProfile = {
        id: target.id, display_name: target.display_name, bio: String(target.bio || ''),
        avatar_url: publicUrl(db, target.avatar_path), cover_url: publicUrl(db, target.cover_path),
        updated_at: target.updated_at, ...followStats,
      };
      const items = (targetPosts || []).map((post:any) => ({
        ...post,
        media: (Array.isArray(post.media) ? post.media : []).map((media:any) => publicMedia(db, media)),
      }));
      return respond({ ok: true, profile: publicProfile, items });
    }

    if (action === 'member_profile') {
      const memberId = String(input.member_id || '');
      if (!uuidRe.test(memberId)) return respond({ error:'Mã thành viên không hợp lệ.' },400);
      // A shared LiveKit room can contain participants from multiple xé vé rooms.
      // Resolve their public profile by member ID inside the same court, without
      // exposing phone numbers or hashes to the caller.
      const { data: targetMember, error: memberLookupError } = await db.from('pz_lobby_members')
        .select('id,session_id,court_code,room_code,phone,display_name,left_at,last_seen')
        .eq('id',memberId).eq('court_code',courtCode).is('left_at',null)
        .gt('last_seen',new Date(Date.now()-3*60*1000).toISOString()).maybeSingle();
      if (memberLookupError) throw memberLookupError;
      if (!targetMember) return respond({ error:'Thành viên không còn hoạt động trong Vân Trì.' },404);
      const { data: guestSession, error: guestLookupError } = targetMember.session_id
        ? await db.from('guest_sessions').select('phone_hash,status,expires_at,court_code,room_code')
            .eq('id',targetMember.session_id).maybeSingle()
        : { data:null, error:null };
      if (guestLookupError) throw guestLookupError;
      let identityHash = '';
      if (guestSession) {
        // A lobby row by itself is not enough to read a guest profile: its
        // underlying guest session must still be active and match this venue.
        const sessionValid = guestSession.status === 'active'
          && Date.parse(String(guestSession.expires_at || '')) > Date.now()
          && normalizeCode(guestSession.court_code) === courtCode
          && normalizeCode(guestSession.room_code) === normalizeCode(targetMember.room_code);
        if (sessionValid) identityHash = String(guestSession.phone_hash || '');
      } else if (!targetMember.session_id
        && String(targetMember.display_name || '').trim().toLocaleLowerCase('vi') === 'chủ sân') {
        // Owners deliberately have no guest_sessions row. The owner profile is
        // addressed by a separate per-venue identity hash and stays public-only.
        identityHash = await sha256('peakzone:community-owner:' + courtCode);
      }
      if (!identityHash) return respond({ ok:true, profile:null, items:[], member_id:memberId });
      const { data: targetIdentity, error: identityError } = await db.from('pz_community_profiles')
        .select('id').eq('court_code',courtCode).eq('phone_hash',identityHash).maybeSingle();
      if (identityError) throw identityError;
      if (!targetIdentity) return respond({ ok:true, profile:null, items:[], member_id:memberId });
      const { data: target, error: targetError } = await db.from('pz_community_profile_public')
        .select('id,court_code,display_name,avatar_path,cover_path,bio,updated_at')
        .eq('id',targetIdentity.id).eq('court_code',courtCode).maybeSingle();
      if (targetError) throw targetError;
      if (!target) return respond({ error:'Không tìm thấy hồ sơ công khai.' },404);
      const { data: targetPosts, error: postsError } = await db.from('pz_community_posts')
        .select('id,category,content,media,created_at,updated_at')
        .eq('court_code',courtCode).eq('author_profile_id',target.id).eq('is_deleted',false)
        .order('created_at',{ascending:false}).limit(10);
      if (postsError) throw postsError;
      const followStats = await getFollowStats(db,courtCode,profile.id,target.id);
      const publicProfile = { id:target.id, display_name:target.display_name, bio:String(target.bio||''),
        avatar_url:publicUrl(db,target.avatar_path), cover_url:publicUrl(db,target.cover_path), updated_at:target.updated_at, ...followStats };
      const items = (targetPosts||[]).map((post:any)=>({ ...post,
        media:(Array.isArray(post.media)?post.media:[]).map((media:any)=>publicMedia(db,media)) }));
      return respond({ ok:true, profile:publicProfile, items, member_id:memberId });
    }

    if (action === 'upload_sign') {
      const mime = String(input.mime || '').toLowerCase();
      const size = Number(input.size || 0);
      const allowed = new Set(['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']);
      if (!allowed.has(mime)) return respond({ error: 'Định dạng ảnh/video chưa được hỗ trợ.' }, 400);
      const max = mime.startsWith('video/') ? 25 * 1024 * 1024 : 10 * 1024 * 1024;
      if (!Number.isFinite(size) || size <= 0 || size > max) return respond({ error: mime.startsWith('video/') ? 'Video tối đa 25 MB.' : 'Mỗi ảnh tối đa 10 MB.' }, 400);
      const ext = ({ 'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov' } as Record<string,string>)[mime];
      const requestedFolder = String(input.folder || (mime.startsWith('video/') ? 'videos' : 'posts'));
      const allowedFolders = new Set(['avatars','covers','posts','videos']);
      if (!allowedFolders.has(requestedFolder) || (mime.startsWith('video/') && requestedFolder !== 'videos') || (!mime.startsWith('image/') && requestedFolder !== 'videos')) {
        return respond({ error:'Thư mục tải ảnh/video không hợp lệ.' },400);
      }
      if (['avatars','covers'].includes(requestedFolder) && !mime.startsWith('image/')) return respond({ error:'Ảnh hồ sơ chỉ hỗ trợ tệp hình ảnh.' },400);
      const useR2 = isR2Configured();
      const path = useR2
        ? `${requestedFolder}/${courtCode}/${profile.id}/${crypto.randomUUID()}.${ext}`
        : `${courtCode}/${profile.id}/${crypto.randomUUID()}.${ext}`;
      if (useR2) {
        const upload_url = await createR2UploadUrl(path, mime);
        return respond({ ok:true, backend:'r2', path, upload_url, upload_headers:{'Content-Type':mime}, url:publicUrl(db,path), mime, size });
      }
      // Safe compatibility fallback: until R2 secrets are configured, keep the existing Supabase upload path.
      const { data, error } = await db.storage.from('pz-community').createSignedUploadUrl(path, { upsert: false });
      if (error || !data?.token) throw new Error('Không tạo được link tải nội dung: ' + (error?.message || 'unknown'));
      return respond({ ok:true, backend:'supabase', path, token:data.token, url:publicUrl(db,path), mime, size });
    }

    if (action === 'court_image_upload_sign') {
      if (!auth.isOwner) return respond({ error:'Chỉ chủ sân đã xác thực mới được đổi ảnh sân.' },403);
      const mime = String(input.mime || '').toLowerCase();
      const size = Number(input.size || 0);
      if (!['image/jpeg','image/png','image/webp'].includes(mime)) return respond({ error:'Ảnh sân chỉ hỗ trợ JPG, PNG hoặc WebP.' },400);
      if (!Number.isFinite(size) || size <= 0 || size > 8*1024*1024) return respond({ error:'Ảnh sân tối đa 8 MB.' },400);
      const ext = ({'image/jpeg':'jpg','image/png':'png','image/webp':'webp'} as Record<string,string>)[mime];
      const useR2 = isR2Configured();
      const path = useR2 ? `covers/${courtCode}/_court-images/${crypto.randomUUID()}.${ext}` : `${courtCode}/_court-images/${crypto.randomUUID()}.${ext}`;
      if (useR2) {
        const upload_url = await createR2UploadUrl(path,mime);
        return respond({ok:true,backend:'r2',path,upload_url,upload_headers:{'Content-Type':mime},url:publicUrl(db,path),mime,size});
      }
      const { data, error } = await db.storage.from('pz-community').createSignedUploadUrl(path,{upsert:false});
      if (error || !data?.token) throw new Error('Không tạo được link tải ảnh sân: '+(error?.message||'unknown'));
      return respond({ ok:true, backend:'supabase', path, token:data.token, url:publicUrl(db,path), mime, size });
    }

    if (action === 'profile_update') {
      const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
      for (const field of ['avatar_path','cover_path'] as const) {
        if (Object.prototype.hasOwnProperty.call(input, field)) {
          const path = String(input[field] || '');
          const legacyPrefix = `${courtCode}/${profile.id}/`;
          const r2Prefix = `${field === 'avatar_path' ? 'avatars' : 'covers'}/${courtCode}/${profile.id}/`;
          if (path && !path.startsWith(legacyPrefix) && !path.startsWith(r2Prefix)) {
            return respond({ error: field === 'cover_path' ? 'Ảnh bìa không thuộc hồ sơ của bạn.' : 'Ảnh đại diện không thuộc hồ sơ của bạn.' }, 403);
          }
          update[field] = path || null;
        }
      }
      if (Object.prototype.hasOwnProperty.call(input, 'bio')) {
        update.bio = safeText(input.bio, 320);
      }
      if (Object.keys(update).length === 1) return respond({ error: 'Không có thông tin hồ sơ cần cập nhật.' }, 400);

      const assetKind = String(input.profile_asset_kind || '');
      const assetField = assetKind === 'avatar' ? 'avatar_path' : assetKind === 'cover' ? 'cover_path' : '';
      const assetPath = assetField ? String(input[assetField] || '') : '';
      const assetMime = String(input.profile_asset_mime || '').toLowerCase();
      const validAssetMime = ['image/jpeg','image/png','image/webp'].includes(assetMime);
      const expectedAssetFolder = assetKind === 'avatar' ? 'avatars' : 'covers';
      const r2AssetPrefix = `${expectedAssetFolder}/${courtCode}/${profile.id}/`;
      const legacyAssetPrefix = `${courtCode}/${profile.id}/`;
      const assetChanged = !!assetField && !!assetPath && assetPath !== String(profile[assetField] || '');
      if (assetChanged && (!validAssetMime || (!assetPath.startsWith(r2AssetPrefix) && !assetPath.startsWith(legacyAssetPrefix)))) {
        return respond({ error:'Thông tin ảnh hồ sơ không hợp lệ để đăng bài.' },400);
      }

      const { data, error } = await db.from('pz_community_profiles').update(update)
        .eq('id', profile.id).eq('court_code', courtCode)
        .select('id,court_code,display_name,avatar_path,cover_path,bio,updated_at').single();
      if (error || !data) throw new Error('Không lưu được hồ sơ: ' + (error?.message || 'không có dữ liệu trả về'));
      const updated = { ...data, bio: String(data.bio || ''), avatar_url: publicUrl(db, data.avatar_path), cover_url: publicUrl(db, data.cover_path) };

      let profilePost: any = null;
      let profilePostError = '';
      if (assetChanged && data[assetField] === assetPath) {
        const content = assetKind === 'avatar' ? 'Đã cập nhật ảnh đại diện.' : 'Đã cập nhật ảnh bìa.';
        const postMedia = [{ path:assetPath, mime:assetMime, name:assetKind === 'avatar' ? 'Ảnh đại diện' : 'Ảnh bìa', size:0 }];
        const { data: post, error: postError } = await db.from('pz_community_posts').insert({
          court_code:courtCode, author_profile_id:profile.id, category:'moment', content, media:postMedia,
          verified_checkin:false, verified_checkin_at:null, verified_room_code:null,
        }).select('id,court_code,author_profile_id,category,content,media,verified_checkin,verified_checkin_at,verified_room_code,created_at,updated_at').single();
        if (postError || !post) profilePostError = postError?.message || 'Không tạo được bài viết hồ sơ.';
        else profilePost = { ...post, author:{ id:profile.id, display_name:data.display_name, avatar_url:updated.avatar_url }, media:postMedia.map((m:any)=>publicMedia(db,m)), reaction_count:0, comment_count:0, my_reaction:null, comments_preview:[] };
      }
      return respond({ ok:true, profile:updated, profile_post:profilePost, profile_post_created:!!profilePost, ...(profilePostError ? { profile_post_error:profilePostError } : {}) });
    }

    if (action === 'notifications_list') {
      const limit = Math.max(1, Math.min(50, Number(input.limit) || 30));
      const [rowsResult, countResult] = await Promise.all([
        db.from('pz_community_notifications')
          .select('id,notification_type,post_id,comment_id,message,data,created_at,read_at,actor_profile_id')
          .eq('court_code', courtCode).eq('recipient_profile_id', profile.id)
          .order('created_at', { ascending: false }).limit(limit),
        db.from('pz_community_notifications').select('id', { count: 'exact', head: true })
          .eq('court_code', courtCode).eq('recipient_profile_id', profile.id).is('read_at', null),
      ]);
      if (rowsResult.error) throw rowsResult.error;
      if (countResult.error) throw countResult.error;
      const actorIds = [...new Set((rowsResult.data || []).map((row:any) => row.actor_profile_id))];
      const { data: actors, error: actorsError } = actorIds.length
        ? await db.from('pz_community_profile_public').select('id,display_name,avatar_path').eq('court_code', courtCode).in('id', actorIds)
        : { data: [], error: null };
      if (actorsError) throw actorsError;
      const actorMap = new Map((actors || []).map((actor:any) => [actor.id, actor]));
      const items = (rowsResult.data || []).map((row:any) => {
        const actor:any = actorMap.get(row.actor_profile_id);
        return { ...row, actor: actor ? { id:actor.id, display_name:actor.display_name, avatar_url:publicUrl(db,actor.avatar_path) } : null };
      });
      return respond({ ok:true, items, unread_count:Number(countResult.count || 0) });
    }

    if (action === 'notification_mark_read') {
      const notificationId = String(input.notification_id || '');
      const markAll = input.all === true;
      if (!markAll && !uuidRe.test(notificationId)) return respond({ error:'Mã thông báo không hợp lệ.' },400);
      let query = db.from('pz_community_notifications').update({ read_at:new Date().toISOString() })
        .eq('court_code',courtCode).eq('recipient_profile_id',profile.id).is('read_at',null);
      if (!markAll) query = query.eq('id',notificationId);
      const { error } = await query;
      if (error) throw error;
      const { count, error:countError } = await db.from('pz_community_notifications')
        .select('id',{count:'exact',head:true}).eq('court_code',courtCode)
        .eq('recipient_profile_id',profile.id).is('read_at',null);
      if (countError) throw countError;
      return respond({ ok:true, unread_count:Number(count || 0) });
    }

    if (action === 'search_posts') {
      const rawQuery = safeText(input.query || input.q, 80);
      if (rawQuery.length < 2) return respond({ ok:true, query:rawQuery, items:[] });
      const limit = Math.max(1, Math.min(25, Number(input.limit) || 20));
      // Escape PostgREST LIKE wildcards so users search literal text rather than
      // accidentally expanding a broad wildcard query. The result remains scoped
      // to the authenticated member's court and excludes deleted posts.
      const escapedQuery = rawQuery.replace(/[\\%_]/g, '\\$&');
      const { data: posts, error } = await db.from('pz_community_posts')
        .select('id,court_code,author_profile_id,category,content,media,verified_checkin,verified_checkin_at,verified_room_code,created_at,updated_at')
        .eq('court_code', courtCode).eq('is_deleted', false)
        .ilike('content', '%' + escapedQuery + '%')
        .order('created_at', { ascending:false }).limit(limit);
      if (error) throw error;
      const postIds = (posts || []).map((p: any) => p.id);
      const profileIds = [...new Set((posts || []).map((p: any) => p.author_profile_id))];
      const [profileResult, statsResult] = await Promise.all([
        profileIds.length
          ? db.from('pz_community_profile_public').select('id,display_name,avatar_path').in('id', profileIds)
          : Promise.resolve({ data:[], error:null }),
        postIds.length
          ? db.rpc('pz_community_feed_stats', { p_post_ids:postIds, p_profile_id:profile.id })
          : Promise.resolve({ data:[], error:null }),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (statsResult.error) throw new Error('Không tải được thống kê kết quả tìm kiếm: ' + statsResult.error.message);
      const profileMap = new Map((profileResult.data || []).map((p: any) => [p.id, p]));
      const statsMap = new Map((statsResult.data || []).map((row: any) => [row.post_id, row]));
      const items = (posts || []).map((p: any) => {
        const author: any = profileMap.get(p.author_profile_id);
        const stats: any = statsMap.get(p.id) || {};
        const counts = stats.reaction_counts && typeof stats.reaction_counts === 'object' ? stats.reaction_counts : {};
        const preview = Array.isArray(stats.comments_preview) ? stats.comments_preview.map((c: any) => ({
          id:c.id, profile_id:c.profile_id, content:c.content, parent_comment_id:c.parent_comment_id, created_at:c.created_at,
          author_name:c.author_name || 'Thành viên', avatar_url:publicUrl(db,c.avatar_path || null),
        })) : [];
        return { ...p,
          author: author ? { id:author.id, display_name:author.display_name, avatar_url:publicUrl(db,author.avatar_path) } : null,
          media: (Array.isArray(p.media) ? p.media : []).map((m: any) => publicMedia(db,m)),
          reaction_count: Object.values(counts).reduce((sum: number, value: any) => sum + Number(value || 0), 0),
          reaction_counts:counts, my_reaction:stats.my_reaction || null,
          comment_count:Number(stats.comment_count || 0), comments_preview:preview,
        };
      });
      return respond({ ok:true, query:rawQuery, items });
    }

    if (action === 'bootstrap') {
      const before = String(input.before || '');
      const limit = Math.max(1, Math.min(30, Number(input.limit) || 20));
      let query = db.from('pz_community_posts').select('id,court_code,author_profile_id,category,content,media,verified_checkin,verified_checkin_at,verified_room_code,created_at,updated_at')
        .eq('court_code', courtCode).eq('is_deleted', false).order('created_at', { ascending: false }).limit(limit);
      if (before) { const stamp = new Date(before); if (!Number.isNaN(stamp.getTime())) query = query.lt('created_at', stamp.toISOString()); }
      const { data: posts, error } = await query;
      if (error) throw error;
      const postIds = (posts || []).map((p: any) => p.id);
      const profileIds = [...new Set((posts || []).map((p: any) => p.author_profile_id))];
      const [profileResult, statsResult] = await Promise.all([
        profileIds.length
          ? db.from('pz_community_profile_public').select('id,display_name,avatar_path').in('id', profileIds)
          : Promise.resolve({ data: [], error: null }),
        postIds.length
          ? db.rpc('pz_community_feed_stats', { p_post_ids: postIds, p_profile_id: profile.id })
          : Promise.resolve({ data: [], error: null }),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (statsResult.error) throw new Error('Không tải được thống kê cộng đồng: ' + statsResult.error.message);
      const profiles: any[] = profileResult.data || [];
      const feedStats: any[] = statsResult.data || [];
      const pMap = new Map(profiles.map((p: any) => [p.id, p]));
      const statsMap = new Map(feedStats.map((row: any) => [row.post_id, row]));
      const items = (posts || []).map((p: any) => {
        const author: any = pMap.get(p.author_profile_id);
        const stats: any = statsMap.get(p.id) || {};
        const counts = stats.reaction_counts && typeof stats.reaction_counts === 'object' ? stats.reaction_counts : {};
        const preview = Array.isArray(stats.comments_preview) ? stats.comments_preview.map((c: any) => ({
          id:c.id, profile_id:c.profile_id, content:c.content, parent_comment_id:c.parent_comment_id, created_at:c.created_at,
          author_name:c.author_name || 'Thành viên', avatar_url:publicUrl(db,c.avatar_path || null),
        })) : [];
        return { ...p,
          author: author ? { id: author.id, display_name: author.display_name, avatar_url: publicUrl(db, author.avatar_path) } : null,
          media: (Array.isArray(p.media) ? p.media : []).map((m: any) => publicMedia(db,m)),
          reaction_count: Object.values(counts).reduce((sum: number, value: any) => sum + Number(value || 0), 0),
          reaction_counts: counts,
          my_reaction: stats.my_reaction || null,
          comment_count: Number(stats.comment_count || 0),
          comments_preview: preview,
        };
      });
      return respond({ ok: true, profile, items, has_more: items.length === limit, next_before: items.length ? items[items.length - 1].created_at : null });
    }

    if (action === 'video_feed') {
      const before = String(input.before || '');
      const limit = Math.max(1, Math.min(30, Number(input.limit) || 24));
      let query = db.from('pz_community_posts')
        .select('id,court_code,author_profile_id,category,content,media,created_at,updated_at')
        .eq('court_code', courtCode).eq('is_deleted', false)
        .order('created_at', { ascending:false }).limit(limit);
      if (before) {
        const stamp = new Date(before);
        if (!Number.isNaN(stamp.getTime())) query = query.lt('created_at', stamp.toISOString());
      }
      // Every uploaded or linked Reels post stores exactly one video as media[0].
      let result = await query.filter('media->0->>mime', 'like', 'video/%');
      if (result.error) {
        // Compatibility fallback for PostgREST versions that do not accept JSON path filters.
        let fallback = db.from('pz_community_posts')
          .select('id,court_code,author_profile_id,category,content,media,created_at,updated_at')
          .eq('court_code', courtCode).eq('is_deleted', false)
          .order('created_at', { ascending:false }).limit(250);
        if (before) {
          const stamp = new Date(before);
          if (!Number.isNaN(stamp.getTime())) fallback = fallback.lt('created_at', stamp.toISOString());
        }
        const backup = await fallback;
        if (backup.error) throw backup.error;
        result = { data:(backup.data || []).filter((p:any) => Array.isArray(p.media) && p.media.some((m:any) => String(m?.mime || '').startsWith('video/'))).slice(0, limit), error:null } as any;
      }
      if (result.error) throw result.error;
      const posts: any[] = result.data || [];
      const postIds = posts.map((p:any) => p.id);
      const profileIds = [...new Set(posts.map((p:any) => p.author_profile_id))];
      const [profileResult, statsResult] = await Promise.all([
        profileIds.length
          ? db.from('pz_community_profile_public').select('id,display_name,avatar_path').in('id', profileIds)
          : Promise.resolve({ data:[], error:null }),
        postIds.length
          ? db.rpc('pz_community_feed_stats', { p_post_ids:postIds, p_profile_id:profile.id })
          : Promise.resolve({ data:[], error:null }),
      ]);
      if (profileResult.error) throw profileResult.error;
      if (statsResult.error) throw new Error('Không tải được tương tác video: ' + statsResult.error.message);
      const pMap = new Map((profileResult.data || []).map((p:any) => [p.id,p]));
      const statsMap = new Map((statsResult.data || []).map((row:any) => [row.post_id,row]));
      const items = posts.map((post:any) => {
        const author:any = pMap.get(post.author_profile_id);
        const stats:any = statsMap.get(post.id) || {};
        const counts = stats.reaction_counts && typeof stats.reaction_counts === 'object' ? stats.reaction_counts : {};
        return {
          ...post,
          author:author ? { id:author.id, display_name:author.display_name, avatar_url:publicUrl(db,author.avatar_path) } : null,
          media:(Array.isArray(post.media) ? post.media : []).map((m:any) => publicMedia(db,m)),
          reaction_count:Object.values(counts).reduce((sum:number,value:any) => sum + Number(value || 0),0),
          reaction_counts:counts,
          my_reaction:stats.my_reaction || null,
          comment_count:Number(stats.comment_count || 0),
        };
      });
      return respond({ ok:true, items, has_more:items.length === limit, next_before:items.length ? items[items.length - 1].created_at : null });
    }

    if (action === 'video_link_create') {
      const rawUrl = safeText(input.url, 700);
      const videoId = extractYouTubeId(rawUrl);
      if (!videoId) return respond({ error:'Link YouTube không hợp lệ. Hãy dùng link youtube.com hoặc youtu.be công khai.' },400);
      const content = safeText(input.content, 2200);
      const media = [{ mime:'video/youtube', video_id:videoId, source_url:`https://www.youtube.com/watch?v=${videoId}`, name:'Video YouTube', size:0 }];
      const { data, error } = await db.from('pz_community_posts').insert({
        court_code:courtCode, author_profile_id:profile.id, category:'moment', content, media,
        verified_checkin:false, verified_checkin_at:null, verified_room_code:null,
      }).select('id,court_code,author_profile_id,category,content,media,created_at,updated_at').single();
      if (error || !data) throw new Error('Không đăng được link video: ' + (error?.message || 'unknown'));
      return respond({ ok:true, post:{
        ...data,
        author:{ id:profile.id, display_name:profile.display_name, avatar_url:profile.avatar_url },
        media:media.map((m:any) => publicMedia(db,m)),
        reaction_count:0, comment_count:0, my_reaction:null,
      }});
    }

    if (action === 'post_create') {
      const content = safeText(input.content, 2200);
      const category = String(input.category || 'moment');
      const allowedCategories = new Set(['checkin','achievement','gathering','moment']);
      const mediaInput = Array.isArray(input.media) ? input.media.slice(0, 10) : [];
      if (!allowedCategories.has(category)) return respond({ error: 'Loại bài đăng không hợp lệ.' }, 400);
      if (!content && !mediaInput.length) return respond({ error: 'Hãy viết nội dung hoặc chọn ảnh/video.' }, 400);
      if (!mediaInput.length && Array.isArray(input.media) && input.media.length) return respond({ error: 'Bài đăng có quá nhiều tệp.' }, 400);
      const isVideo = mediaInput.some((x: any) => String(x?.mime || '').startsWith('video/'));
      if ((isVideo && (mediaInput.length !== 1 || !String(mediaInput[0]?.mime || '').startsWith('video/'))) || (!isVideo && mediaInput.length > 10)) return respond({ error: 'Mỗi bài đăng dùng tối đa 10 ảnh hoặc 1 video.' }, 400);
      const normalizedMedia = mediaInput.map((m: any) => {
        const path = String(m.path || ''), mime = String(m.mime || '').toLowerCase();
        const legacyPath = path.startsWith(`${courtCode}/${profile.id}/`);
        const r2Path = mime.startsWith('video/')
          ? path.startsWith(`videos/${courtCode}/${profile.id}/`)
          : path.startsWith(`posts/${courtCode}/${profile.id}/`);
        if ((!legacyPath && !r2Path) || !['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'].includes(mime)) throw new Error('Tệp đính kèm không hợp lệ.');
        return { path, mime, name: safeText(m.name, 120), size: Number(m.size) || 0 };
      });
      const verification = category === 'checkin' ? await isVerifiedCheckin(db, auth) : { ok: false, at: null };
      const { data, error } = await db.from('pz_community_posts').insert({
        court_code: courtCode, author_profile_id: profile.id, category, content, media: normalizedMedia,
        verified_checkin: !!verification.ok, verified_checkin_at: verification.at,
        verified_room_code: verification.ok ? (verification.roomCode || auth.roomCode) : null,
      }).select('id,court_code,author_profile_id,category,content,media,verified_checkin,verified_checkin_at,verified_room_code,created_at,updated_at').single();
      if (error || !data) throw new Error('Không đăng được bài: ' + (error?.message || 'unknown'));
      return respond({ ok: true, post: { ...data, author: { id: profile.id, display_name: profile.display_name, avatar_url: profile.avatar_url }, media: normalizedMedia.map((m: any) => publicMedia(db,m)), reaction_count: 0, comment_count: 0, my_reaction: null, comments_preview: [] } });
    }

    if (action === 'react_toggle') {
      const postId = String(input.post_id || ''), reaction = String(input.reaction || 'like');
      if (!uuidRe.test(postId) || !['like','love','haha','wow','clap','sad','angry'].includes(reaction)) return respond({ error: 'Lượt cảm xúc không hợp lệ.' }, 400);
      const { data: post, error: pe } = await db.from('pz_community_posts').select('id').eq('id', postId).eq('court_code', courtCode).eq('is_deleted', false).maybeSingle();
      if (pe || !post) return respond({ error: 'Không tìm thấy bài viết.' }, 404);
      const { data: existing, error: re } = await db.from('pz_community_reactions').select('id,reaction').eq('post_id', postId).eq('profile_id', profile.id).maybeSingle();
      if (re) throw re;
      if (existing && existing.reaction === reaction) {
        const { error } = await db.from('pz_community_reactions').delete().eq('id', existing.id);
        if (error) throw error;
        return respond({ ok: true, reacted: false, reaction: null });
      }
      const { error } = await db.from('pz_community_reactions').upsert({ post_id: postId, profile_id: profile.id, reaction }, { onConflict: 'post_id,profile_id' });
      if (error) throw error;
      return respond({ ok: true, reacted: true, reaction });
    }

    if (action === 'comment_create') {
      const postId = String(input.post_id || ''), content = safeText(input.content, 1200);
      const parentId = String(input.parent_comment_id || '');
      if (!uuidRe.test(postId) || !content || (parentId && !uuidRe.test(parentId))) return respond({ error: 'Bình luận không hợp lệ.' }, 400);
      const { data: post } = await db.from('pz_community_posts').select('id').eq('id', postId).eq('court_code', courtCode).eq('is_deleted', false).maybeSingle();
      if (!post) return respond({ error: 'Bài viết không còn tồn tại.' }, 404);
      if (parentId) {
        const { data: parent } = await db.from('pz_community_comments').select('id,post_id,is_deleted').eq('id', parentId).eq('post_id', postId).maybeSingle();
        if (!parent || parent.is_deleted) return respond({ error: 'Bình luận được trả lời không còn tồn tại.' }, 404);
      }
      const { data, error } = await db.from('pz_community_comments').insert({ post_id: postId, profile_id: profile.id, parent_comment_id: parentId || null, content }).select('id,post_id,parent_comment_id,content,created_at').single();
      if (error || !data) throw new Error('Không gửi được bình luận: ' + (error?.message || 'unknown'));
      return respond({ ok: true, comment: { ...data, author_name: profile.display_name, avatar_url: profile.avatar_url } });
    }

    if (action === 'comments_list') {
      const postId = String(input.post_id || '');
      if (!uuidRe.test(postId)) return respond({ error: 'Mã bài viết không hợp lệ.' }, 400);
      const { data: rows, error } = await db.from('pz_community_comments').select('id,profile_id,parent_comment_id,content,created_at').eq('post_id', postId).eq('is_deleted', false).order('created_at', { ascending: true }).limit(100);
      if (error) throw error;
      const ids = [...new Set((rows || []).map((x: any) => x.profile_id))];
      const { data: people, error: e } = ids.length ? await db.from('pz_community_profile_public').select('id,display_name,avatar_path').in('id', ids) : { data: [], error: null };
      if (e) throw e;
      const map = new Map((people || []).map((p: any) => [p.id,p]));
      return respond({ ok: true, comments: (rows || []).map((c: any) => { const p: any = map.get(c.profile_id); return { ...c, author_name:p?.display_name || 'Thành viên', avatar_url:publicUrl(db,p?.avatar_path), mine:c.profile_id === profile.id }; }) });
    }

    if (action === 'post_update') {
      const postId = String(input.post_id || ''), content = safeText(input.content, 2200);
      if (!uuidRe.test(postId)) return respond({ error: 'Mã bài viết không hợp lệ.' }, 400);
      const { data: current, error: currentError } = await db.from('pz_community_posts').select('id,media')
        .eq('id', postId).eq('author_profile_id', profile.id).eq('court_code', courtCode).eq('is_deleted', false).maybeSingle();
      if (currentError) throw currentError;
      if (!current) return respond({ error: 'Bạn chỉ có thể sửa bài viết của mình.' }, 403);
      if (!content && !(Array.isArray(current.media) && current.media.length)) return respond({ error: 'Bài viết cần có nội dung hoặc ảnh/video.' }, 400);
      const { data, error } = await db.from('pz_community_posts').update({ content, updated_at: new Date().toISOString() })
        .eq('id', postId).eq('author_profile_id', profile.id).eq('court_code', courtCode)
        .select('id,content,updated_at').single();
      if (error || !data) throw new Error('Không sửa được bài viết: ' + (error?.message || 'unknown'));
      return respond({ ok: true, post: data });
    }

    if (action === 'post_delete') {
      const postId = String(input.post_id || '');
      if (!uuidRe.test(postId)) return respond({ error: 'Mã bài viết không hợp lệ.' }, 400);
      const { data, error } = await db.from('pz_community_posts').update({ is_deleted: true, updated_at: new Date().toISOString() })
        .eq('id', postId).eq('author_profile_id', profile.id).eq('court_code', courtCode).select('id').maybeSingle();
      if (error) throw error;
      if (!data) return respond({ error: 'Bạn chỉ có thể xóa bài viết của mình.' }, 403);
      return respond({ ok: true });
    }

    if (action === 'post_report') {
      const postId = String(input.post_id || ''), reason = safeText(input.reason || 'other', 40), details = safeText(input.details, 500);
      if (!uuidRe.test(postId)) return respond({ error: 'Mã bài viết không hợp lệ.' }, 400);
      const { data: post } = await db.from('pz_community_posts').select('id').eq('id', postId).eq('court_code', courtCode).eq('is_deleted', false).maybeSingle();
      if (!post) return respond({ error: 'Không tìm thấy bài viết.' }, 404);
      const { error } = await db.from('pz_community_reports').upsert({ post_id: postId, reporter_profile_id: profile.id, reason, details }, { onConflict: 'post_id,reporter_profile_id' });
      if (error) throw error;
      return respond({ ok: true });
    }

    return respond({ error: 'Lệnh cộng đồng không được hỗ trợ.' }, 400);
  } catch (err) {
    return respond({ error: err instanceof Error ? err.message : String(err) }, 400);
  }
}

Deno.serve(async (req) => {
  const response = await handle(req);
  const origin = req.headers.get('origin') || '';
  if (ALLOWED_ORIGINS.has(origin)) response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set('Vary', 'Origin');
  return response;
});
