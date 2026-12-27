// LiveKit token service for PEAKZONE.
// No-target requests join one stable venue-wide Vân Trì community room.
// Target requests keep the existing isolated two-person direct-call room.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { AccessToken, RoomServiceClient } from 'npm:livekit-server-sdk@2.9.7';

const ALLOWED_ORIGINS = new Set([
  'https://xevesanvantri.netlify.app',
  'https://vantrixeve.netlify.app',
  'https://peakzone-0wpi.netlify.app',
  'https://sanpick.edgeone.dev',
  'capacitor://localhost',
  'http://localhost',
  'https://localhost',
]);
const headersFor = (origin: string) => {
  const local = /^https?:\/\/localhost(?::\d+)?$/.test(origin);
  const allowed = ALLOWED_ORIGINS.has(origin) || local ? origin : 'https://xevesanvantri.netlify.app';
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Vary': 'Origin',
    'Cache-Control': 'no-store',
  };
};
const json = (body: unknown, status = 200, headers = headersFor('https://xevesanvantri.netlify.app')) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } });
const cleanRoomPart = (value: unknown) => String(value || '').trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '-').slice(0, 48) || 'VANTRI';

async function ensureLiveKitRoom(
  service: RoomServiceClient,
  roomName: string,
  maxParticipants: number,
  metadata: Record<string, unknown>,
) {
  const exists = async () => {
    const rooms = await service.listRooms([roomName]);
    return (rooms || []).some((room: any) => String(room.name) === roomName);
  };
  if (await exists()) return;
  try {
    await service.createRoom({
      name: roomName,
      maxParticipants,
      emptyTimeout: 300,
      metadata: JSON.stringify(metadata),
    });
  } catch (createError) {
    // Concurrent first joins can race to create the same room. Treat the race as
    // success only if the named room now exists; otherwise preserve the error.
    if (!(await exists().catch(() => false))) throw createError;
  }
}

Deno.serve(async (req: Request) => {
  const cors = headersFor(req.headers.get('origin') || '');
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405, cors);

  try {
    const url = Deno.env.get('LIVEKIT_URL');
    const key = Deno.env.get('LIVEKIT_API_KEY');
    const secret = Deno.env.get('LIVEKIT_API_SECRET');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!url || !key || !secret) return json({ error: 'LiveKit is not configured' }, 503, cors);
    if (!supabaseUrl || !serviceRoleKey) return json({ error: 'Supabase service credentials are not configured' }, 503, cors);
    if (!/^wss:\/\//i.test(url)) return json({ error: 'LIVEKIT_URL must start with wss://' }, 500, cors);

    const body = await req.json().catch(() => null);
    const session = String(body?.p_token || '');
    const ownerToken = String(body?.p_owner || '');
    const target = String(body?.p_target_member_id || '');
    if (session.length < 40 || session.length > 200) return json({ error: 'Invalid lobby session' }, 401, cors);
    if (ownerToken && (ownerToken.length < 40 || ownerToken.length > 200)) return json({ error: 'Invalid owner session' }, 401, cors);

    const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    const { data: actor, error: authError } = await db.rpc('pz_lobby_video_auth', {
      p_token: session,
      p_owner: ownerToken,
    });
    if (authError) {
      const message = String(authError.message || '');
      if (/pz_lobby_video_auth|does not exist|schema cache/i.test(message)) {
        return json({ code:'MIGRATION_REQUIRED', error:'Cần áp dụng database/76_vantri_livekit_community_video_auth.sql trước khi triển khai Function này.' }, 503, cors);
      }
      // A database/RPC failure is not a bad member token. Do not misreport all
      // backend failures as 401; that hid SQL/permission issues during call setup.
      console.error('[pz-lobby-livekit-token] video auth RPC failed', authError);
      return json({ code:'VIDEO_AUTH_RPC_ERROR', error:'Không kiểm tra được phiên gọi trên cơ sở dữ liệu.' }, 503, cors);
    }
    if (actor?.status !== 'ok' || !actor?.member_id) {
      const ownerAttempt = ownerToken.length > 0;
      return json({
        code: ownerAttempt ? 'OWNER_SESSION_INVALID' : 'MEMBER_NOT_ACTIVE',
        error: ownerAttempt ? 'Owner/lobby session is not authorized for video.' : 'Lobby member session is not active for video.',
      }, 401, cors);
    }

    const { data: me, error: memberError } = await db.from('pz_lobby_members')
      .select('id,court_code,room_code,display_name')
      .eq('id', actor.member_id).is('left_at', null).maybeSingle();
    if (memberError) {
      console.error('[pz-lobby-livekit-token] member lookup failed', memberError);
      return json({ code:'VIDEO_MEMBER_LOOKUP_ERROR', error:'Không đọc được hồ sơ thành viên cho cuộc gọi.' }, 503, cors);
    }
    if (!me) return json({ code:'MEMBER_NOT_ACTIVE', error:'Member is no longer active in the lounge.' }, 401, cors);

    const service = new RoomServiceClient(url.replace(/^wss:/, 'https:'), key, secret);
    const courtKey = cleanRoomPart(me.court_code);
    let roomName: string;
    let scope: 'community' | 'private';
    let maxParticipants: number;

    if (target) {
      if (target === String(me.id)) return json({ error: 'Invalid target' }, 403, cors);
      const { data: peer, error: peerError } = await db.from('pz_lobby_members')
        .select('id').eq('id', target).eq('court_code', me.court_code)
        .eq('room_code', me.room_code).is('left_at', null).maybeSingle();
      if (peerError || !peer) return json({ error: 'Target is not in this room' }, 403, cors);
      roomName = `vt-${courtKey}-${cleanRoomPart(me.room_code)}-dm-${[String(me.id), target].sort().join('-')}`;
      scope = 'private';
      maxParticipants = 2;
      await ensureLiveKitRoom(service, roomName, maxParticipants, { scope, court: courtKey });
    } else {
      // One room per Vân Trì venue, shared by active, authorized members even
      // when they joined different xé vé/lobby room codes.
      roomName = 'vt-van-tri-community-video';
      scope = 'community';
      maxParticipants = 200;
      await ensureLiveKitRoom(service, roomName, maxParticipants, { scope, title: 'Phòng Video Vân Trì' });
    }

    const access = new AccessToken(key, secret, {
      identity: String(me.id),
      name: String(me.display_name || (actor.is_owner ? 'Chủ sân' : 'Thành viên')).slice(0, 60),
      ttl: '4h',
    });
    access.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true });
    return json({ url, token: await access.toJwt(), roomName, scope, maxParticipants }, 200, cors);
  } catch (error) {
    console.error('[pz-lobby-livekit-token]', error);
    return json({ error: error instanceof Error ? error.message : 'Could not prepare LiveKit access' }, 502, cors);
  }
});
