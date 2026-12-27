import { createClient } from 'npm:@supabase/supabase-js@2';

const ALLOWED_ORIGINS = new Set([
  'https://xevesanvantri.netlify.app',
  'https://vantrixeve.netlify.app',
  'https://peakzone-0wpi.netlify.app',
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
  return db.storage.from('pz-community').getPublicUrl(path).data.publicUrl;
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
    .select('id,court_code,display_name,avatar_path').eq('court_code', auth.courtCode)
    .eq('phone_hash', identityHash).maybeSingle();
  if (readError) throw new Error('Không đọc được hồ sơ cộng đồng: ' + readError.message);
  let data = existing;
  // A stable per-court owner hash lets the owner keep one community profile without
  // manufacturing a guest identity or inserting a guest_sessions record.
  if (!data) {
    const { data: inserted, error } = await db.from('pz_community_profiles').insert({
      court_code: auth.courtCode, phone_hash: identityHash, display_name: displayName,
    }).select('id,court_code,display_name,avatar_path').single();
    if (error || !inserted) throw new Error('Không tạo được hồ sơ cộng đồng: ' + (error?.message || 'unknown'));
    data = inserted;
  } else if (data.display_name !== displayName) {
    const { data: updated, error } = await db.from('pz_community_profiles').update({
      display_name: displayName, updated_at: new Date().toISOString(),
    }).eq('id', data.id).select('id,court_code,display_name,avatar_path').single();
    if (error || !updated) throw new Error('Không đồng bộ được tên hồ sơ: ' + (error?.message || 'unknown'));
    data = updated;
  }
  return { ...data, avatar_url: publicUrl(db, data.avatar_path) };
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
      const [profiles, publicProfiles, posts, reactions, comments, reports, calls, devices, pushDeliveries, feedStats, roomSend, ownerValidator, ownerPing, buckets] = await Promise.all([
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
      ]);
      const checks = {
        migration43_community_tables: [profiles,publicProfiles,posts,reactions,comments,reports,calls,devices].every(Boolean),
        migration43_storage_bucket: !!buckets,
        migration49_push_delivery_table: !!pushDeliveries,
        migration49_feed_stats_rpc: !!feedStats,
        migration49_room_send_rpc: !!roomSend,
        owner_token_validator: !!ownerValidator,
        owner_lobby_ping_rpc: !!ownerPing,
      };
      const ready = Object.values(checks).every(Boolean);
      return respond({ok:ready,service:'pz-community',version:'2026-12-26-owner-lounge-auth-health-04',ready,checks,...(!ready?{error:'Một hoặc nhiều đối tượng migration 43/49 hoặc quyền xác thực còn thiếu.'}:{})}, ready?200:503);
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
          const { data: publicRows, error: publicError } = await db.from('pz_community_profile_public').select('id,display_name,avatar_path').in('id', ids);
          if (publicError) throw publicError;
          profiles = publicRows || [];
        }
      }
      const idByHash = new Map(identityRows.map((x: any) => [x.phone_hash, x.id]));
      const publicById = new Map(profiles.map((p: any) => [p.id, p]));
      return respond({ ok: true, members: rows.map(x => { const profileId = idByHash.get(x.phone_hash); const p: any = profileId ? publicById.get(profileId) : null; return p ? { member_id: x.member_id, profile_id: profileId, display_name: p.display_name, avatar_url: publicUrl(db, p.avatar_path) } : null; }).filter(Boolean) });
    }

    if (action === 'profile') return respond({ ok: true, profile });

    if (action === 'upload_sign') {
      const mime = String(input.mime || '').toLowerCase();
      const size = Number(input.size || 0);
      const allowed = new Set(['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime']);
      if (!allowed.has(mime)) return respond({ error: 'Định dạng ảnh/video chưa được hỗ trợ.' }, 400);
      const max = mime.startsWith('video/') ? 25 * 1024 * 1024 : 10 * 1024 * 1024;
      if (!Number.isFinite(size) || size <= 0 || size > max) return respond({ error: mime.startsWith('video/') ? 'Video tối đa 25 MB.' : 'Mỗi ảnh tối đa 10 MB.' }, 400);
      const ext = ({ 'image/jpeg':'jpg','image/png':'png','image/webp':'webp','image/gif':'gif','video/mp4':'mp4','video/webm':'webm','video/quicktime':'mov' } as Record<string,string>)[mime];
      const path = `${courtCode}/${profile.id}/${crypto.randomUUID()}.${ext}`;
      const { data, error } = await db.storage.from('pz-community').createSignedUploadUrl(path, { upsert: false });
      if (error || !data?.token) throw new Error('Không tạo được link tải nội dung: ' + (error?.message || 'unknown'));
      return respond({ ok: true, path, token: data.token, url: publicUrl(db, path), mime, size });
    }

    if (action === 'profile_update') {
      const path = String(input.avatar_path || '');
      if (path && !path.startsWith(`${courtCode}/${profile.id}/`)) return respond({ error: 'Ảnh đại diện không thuộc hồ sơ của bạn.' }, 403);
      const { error } = await db.from('pz_community_profiles').update({ avatar_path: path || null, updated_at: new Date().toISOString() }).eq('id', profile.id);
      if (error) throw new Error('Không lưu được ảnh đại diện: ' + error.message);
      const { data, error: publicError } = await db.from('pz_community_profile_public').select('id,display_name,avatar_path').eq('id', profile.id).single();
      if (publicError || !data) throw new Error('Không đọc lại được avatar: ' + (publicError?.message || 'unknown'));
      const updated = { ...data, avatar_url: publicUrl(db, data.avatar_path) };
      return respond({ ok: true, profile: updated });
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
          id:c.id, content:c.content, parent_comment_id:c.parent_comment_id, created_at:c.created_at,
          author_name:c.author_name || 'Thành viên', avatar_url:publicUrl(db,c.avatar_path || null),
        })) : [];
        return { ...p,
          author: author ? { id: author.id, display_name: author.display_name, avatar_url: publicUrl(db, author.avatar_path) } : null,
          media: (Array.isArray(p.media) ? p.media : []).map((m: any) => ({ ...m, url: publicUrl(db, m.path) })),
          reaction_count: Object.values(counts).reduce((sum: number, value: any) => sum + Number(value || 0), 0),
          reaction_counts: counts,
          my_reaction: stats.my_reaction || null,
          comment_count: Number(stats.comment_count || 0),
          comments_preview: preview,
        };
      });
      return respond({ ok: true, profile, items, has_more: items.length === limit, next_before: items.length ? items[items.length - 1].created_at : null });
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
        if (!path.startsWith(`${courtCode}/${profile.id}/`) || !['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'].includes(mime)) throw new Error('Tệp đính kèm không hợp lệ.');
        return { path, mime, name: safeText(m.name, 120), size: Number(m.size) || 0 };
      });
      const verification = category === 'checkin' ? await isVerifiedCheckin(db, auth) : { ok: false, at: null };
      const { data, error } = await db.from('pz_community_posts').insert({
        court_code: courtCode, author_profile_id: profile.id, category, content, media: normalizedMedia,
        verified_checkin: !!verification.ok, verified_checkin_at: verification.at,
        verified_room_code: verification.ok ? (verification.roomCode || auth.roomCode) : null,
      }).select('id,court_code,author_profile_id,category,content,media,verified_checkin,verified_checkin_at,verified_room_code,created_at,updated_at').single();
      if (error || !data) throw new Error('Không đăng được bài: ' + (error?.message || 'unknown'));
      return respond({ ok: true, post: { ...data, author: { id: profile.id, display_name: profile.display_name, avatar_url: profile.avatar_url }, media: normalizedMedia.map((m: any) => ({ ...m, url: publicUrl(db, m.path) })), reaction_count: 0, comment_count: 0, my_reaction: null, comments_preview: [] } });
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
