// Cấp token LiveKit cho sảnh. Bản viết mới (mã gốc không có trong ZIP): kiểm tra trên preview trước khi dùng.
import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import { AccessToken, RoomServiceClient } from 'npm:livekit-server-sdk@2.9.7';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const url = Deno.env.get('LIVEKIT_URL'), key = Deno.env.get('LIVEKIT_API_KEY'), secret = Deno.env.get('LIVEKIT_API_SECRET');
  if (!url || !key || !secret) return json({ error: 'LiveKit is not configured' }, 503);
  const body = await req.json().catch(() => null);
  const session = String(body?.p_token || ''), target = String(body?.p_target_member_id || '');
  if (session.length < 32 || session.length > 256) return json({ error: 'Invalid session' }, 401);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: actor, error } = await db.rpc('pz_lobby_voice_auth', { p_token: session });
  if (error || actor?.status !== 'ok' || !actor?.member_id) return json({ error: 'Session expired' }, 401);
  const { data: me } = await db.from('pz_lobby_members').select('id,court_code,room_code,display_name').eq('id', actor.member_id).maybeSingle();
  if (!me) return json({ error: 'Member not found' }, 401);

  let roomName = `vt-${me.court_code}-${me.room_code}`;
  if (target) {
    if (target === String(me.id)) return json({ error: 'Invalid target' }, 403);
    const { data: peer } = await db.from('pz_lobby_members').select('id').eq('id', target)
      .eq('court_code', me.court_code).eq('room_code', me.room_code).is('left_at', null).maybeSingle();
    if (!peer) return json({ error: 'Target is not in this room' }, 403);
    roomName += `-dm-${[String(me.id), target].sort().join('-')}`;
    // Phòng riêng: máy chủ LiveKit chỉ nhận 2 người.
    try {
      await new RoomServiceClient(url.replace(/^wss:/, 'https:'), key, secret).createRoom({ name: roomName, maxParticipants: 2, emptyTimeout: 60 });
    } catch (_) { return json({ error: 'Could not prepare private call' }, 502); }
  }
  const at = new AccessToken(key, secret, { identity: String(me.id), name: me.display_name || 'Thành viên', ttl: '15m' });
  at.addGrant({ roomJoin: true, room: roomName, canPublish: true, canSubscribe: true });
  return json({ url, token: await at.toJwt(), roomName });
});
