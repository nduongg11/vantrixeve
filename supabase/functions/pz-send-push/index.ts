import { createClient } from 'npm:@supabase/supabase-js@2';
import webpush from 'npm:web-push@3.6.7';

const corsHeaders = {
  'Access-Control-Allow-Origin': 'https://xevesanvantri.netlify.app',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-pz-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
const enc = new TextEncoder();
const PUSH_HOSTS = /(^|\.)(fcm\.googleapis\.com|android\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/;
const notifiedOrders = new Set<string>(); // chống lặp trong cùng một phiên chạy của function

async function saveSubscription(
  db: any, courtCode: string, input: any, role: 'guest' | 'admin', phone: string, memberId: string | null = null
) {
  const endpoint = String(input.endpoint || ''), p256dh = String(input.p256dh || ''), auth = String(input.auth || '');
  let host = '';
  try { const u = new URL(endpoint); if (u.protocol === 'https:') host = u.hostname; } catch (_) { /* endpoint sai */ }
  if (!PUSH_HOSTS.test(host) || !p256dh || !auth || endpoint.length > 1000 || p256dh.length > 200 || auth.length > 100) {
    return json({ error: 'Đăng ký thiết bị không hợp lệ.' }, 400);
  }
  const { data: old, error: findError } = await db.from('pz_push_subscriptions')
    .select('id,role,member_id').eq('endpoint', endpoint).limit(1);
  if (findError) return json({ error: `Không đọc được danh sách thiết bị: ${findError.message}` }, 500);
  const existing = old?.[0];
  // Keep the existing role (especially admin) and member binding unless a freshly
  // authenticated lobby member explicitly links this browser subscription.
  const row = {
    court_code: courtCode, endpoint, p256dh, auth, player_phone: phone,
    role: existing?.role === 'admin' ? 'admin' : role,
    member_id: memberId || existing?.member_id || null,
    updated_at: new Date().toISOString()
  };
  const { error } = existing
    ? await db.from('pz_push_subscriptions').update(row).eq('id', existing.id)
    : await db.from('pz_push_subscriptions').insert(row);
  if (error) return json({ error: `Không lưu được thiết bị: ${error.message}` }, 500);
  return json({ ok: true });
}

async function pushTo(db: any, subs: any[], message: Record<string, string>, options: Record<string, unknown> = {}) {
  let sent = 0, failed = 0, removed = 0;
  await Promise.all(subs.map(async (sub: any) => {
    try {
      await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(message), options as any);
      sent++;
    } catch (err) {
      failed++;
      const code = Number((err as { statusCode?: number })?.statusCode || 0);
      if (code === 404 || code === 410) {
        const { error } = await db.from('pz_push_subscriptions').delete().eq('id', sub.id);
        if (!error) removed++;
      }
    }
  }));
  return { sent, failed, removed };
}
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
const fromB64url = (value: string) => Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - value.length % 4) % 4)), c => c.charCodeAt(0));
const toHex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');

async function pinHash(pin: string) {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode('peakzone:' + pin))));
}
async function signToken(payload: Record<string, unknown>, secret: string) {
  const header = b64url(enc.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const data = `${header}.${body}`;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(data)));
  return `${data}.${b64url(sig)}`;
}
async function verifyToken(token: string, secret: string) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const data = `${parts[0]}.${parts[1]}`;
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
  const valid = await crypto.subtle.verify('HMAC', key, fromB64url(parts[2]), enc.encode(data));
  if (!valid) return null;
  const payload = JSON.parse(new TextDecoder().decode(fromB64url(parts[1])));
  if (typeof payload.exp !== 'number' || payload.exp <= Math.floor(Date.now() / 1000) || payload.role !== 'admin') return null;
  return payload;
}

async function handle(req: Request): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405);

  try {
    const vapidPrivateKey = Deno.env.get('VAPID_PRIVATE_KEY');
    const vapidPublicKey = Deno.env.get('VAPID_PUBLIC_KEY');
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const sessionSecret = Deno.env.get('PUSH_SESSION_SECRET');
    if (!vapidPrivateKey || !vapidPublicKey || !supabaseUrl || !serviceRoleKey || !sessionSecret) {
      return json({ error: 'Thiếu cấu hình Edge Function. Cần VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY và PUSH_SESSION_SECRET; đồng thời kiểm tra cấu hình Supabase.' }, 500);
    }

    const input = await req.json();
    const action = String(input.action || 'send');
    const courtCode = String(input.court_code || '').trim().toUpperCase();
    const db = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });


    if (action === 'dispatch_scheduled') {
      const cronSecret = Deno.env.get('PZ_PUSH_CRON_SECRET') || '';
      if (!cronSecret || req.headers.get('x-pz-cron-secret') !== cronSecret) return json({ error: 'Không được phép chạy lịch.' }, 401);
      const now = new Date();
      const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(now);
      const part = (k: string) => parts.find(p => p.type === k)?.value || '';
      const today = `${part('year')}-${part('month')}-${part('day')}`;
      const hhmm = `${part('hour')}:${part('minute')}`;
      const weekdayName = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Ho_Chi_Minh', weekday: 'short' }).format(now);
      const weekday = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(weekdayName);
      const { data: schedules, error: schedulesError } = await db.from('pz_push_schedules').select('*').eq('enabled', true).eq('send_time', hhmm + ':00');
      if (schedulesError) return json({ error: schedulesError.message }, 500);
      let processed = 0, sentTotal = 0;
      for (const schedule of (schedules || []).filter((x: any) => x.last_sent_date !== today && (x.days_of_week || [0,1,2,3,4,5,6]).includes(weekday))) {
        const { data: subs, error: subError } = await db.from('pz_push_subscriptions').select('id,endpoint,p256dh,auth,player_phone').eq('court_code', schedule.court_code);
        if (subError) continue;
        const selected = new Set((schedule.selected_phones || []).map((v: string) => String(v).replace(/\D/g, '')));
        const targets = (subs || []).filter((sub: any) => schedule.audience !== 'selected' || selected.has(String(sub.player_phone || '').replace(/\D/g, '')));
        webpush.setVapidDetails('https://xevesanvantri.netlify.app', vapidPublicKey, vapidPrivateKey);
        let sent = 0;
        await Promise.all(targets.map(async (sub: any) => {
          try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify({ title: schedule.title, body: schedule.body, url: schedule.url || '/' })); sent++; }
          catch (err) { const code = Number((err as any)?.statusCode || 0); if (code === 404 || code === 410) await db.from('pz_push_subscriptions').delete().eq('id', sub.id); }
        }));
        await db.from('pz_push_schedules').update({ last_sent_date: today, last_sent_at: now.toISOString(), last_sent_count: sent }).eq('id', schedule.id);
        processed++; sentTotal += sent;
      }
      return json({ ok: true, date: today, time: hhmm, processed, sent: sentTotal });
    }

    if (!courtCode) return json({ error: 'Thiếu court_code.' }, 400);
    const { data: stateRow, error: stateError } = await db.from('peakzone_state').select('data').eq('court_code', courtCode).maybeSingle();
    if (stateError || !stateRow?.data) return json({ error: 'Không xác minh được cấu hình chủ sân trên máy chủ.' }, 403);
    const settings = (stateRow.data as Record<string, any>)?.settings || {};

    // Link the browser's already-authorized PushSubscription to the authenticated
    // lobby member. This is deliberately token/member based; OWNER is not a phone.
    if (action === 'link_member_subscription') {
      const lobbyToken = String(input.p_token || '');
      if (!lobbyToken || lobbyToken.length < 40 || lobbyToken.length > 200) {
        return json({ error: 'Phiên sảnh để liên kết thiết bị không hợp lệ.' }, 400);
      }
      const tokenHash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(lobbyToken))));
      const { data: member, error: memberError } = await db.from('pz_lobby_members')
        .select('id,session_id,court_code,room_code,phone,last_seen,left_at')
        .eq('token_hash', tokenHash).eq('court_code', courtCode).is('left_at', null)
        .gt('last_seen', new Date(Date.now() - 3 * 60 * 1000).toISOString()).maybeSingle();
      if (memberError || !member) return json({ error: 'Phiên thành viên trong sảnh đã hết hạn. Hãy vào lại sảnh.' }, 401);
      const { data: memberSession, error: memberSessionError } = await db.from('guest_sessions')
        .select('id,status,expires_at,court_code,room_code')
        .eq('id', member.session_id).eq('status', 'active')
        .gt('expires_at', new Date().toISOString()).maybeSingle();
      if (memberSessionError || !memberSession || memberSession.court_code !== member.court_code
          || memberSession.room_code !== member.room_code) {
        return json({ error: 'Phiên tài khoản trong sảnh không còn hiệu lực.' }, 401);
      }
      const memberPhone = String(member.phone || '').replace(/\D/g, '').slice(0, 12);
      const saved = await saveSubscription(db, courtCode, input, 'guest', memberPhone, String(member.id));
      return saved;
    }

    // Private-message push. The receiver is resolved exclusively by the persisted
    // room member UUID and the Push rows linked to that member_id; phone and role
    // are intentionally not part of recipient routing (OWNER has no phone number).
    if (action === 'chat_push') {
      const senderToken = String(input.p_token || '');
      const eventIdRaw = String(input.event_id || '');
      const targetMemberId = String(input.target_member_id || '');
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
      if (!senderToken || senderToken.length < 40 || senderToken.length > 200 || !/^\d{1,18}$/.test(eventIdRaw) || !uuidRe.test(targetMemberId)) {
        return json({ error: 'Yêu cầu thông báo tin nhắn riêng không hợp lệ.' }, 400);
      }
      const senderHash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(senderToken))));
      const { data: sender, error: senderError } = await db.from('pz_lobby_members')
        .select('id,session_id,court_code,room_code,phone,display_name,last_seen,left_at')
        .eq('token_hash', senderHash).eq('court_code', courtCode).is('left_at', null)
        .gt('last_seen', new Date(Date.now() - 3 * 60 * 1000).toISOString()).maybeSingle();
      if (senderError || !sender) return json({ error: 'Phiên người gửi đã hết hạn.' }, 401);
      const { data: senderSession } = await db.from('guest_sessions')
        .select('id,status,expires_at,court_code,room_code')
        .eq('id', sender.session_id).eq('status', 'active').gt('expires_at', new Date().toISOString()).maybeSingle();
      if (!senderSession || senderSession.court_code !== sender.court_code || senderSession.room_code !== sender.room_code) {
        return json({ error: 'Phiên người gửi không còn hiệu lực.' }, 401);
      }
      const { data: eventRow, error: eventError } = await db.from('pz_room_events')
        .select('id,event_type,payload,member_id,court_code,room_code')
        .eq('id', Number(eventIdRaw)).eq('court_code', sender.court_code).eq('room_code', sender.room_code)
        .eq('member_id', sender.id).eq('event_type', 'chat').maybeSingle();
      if (eventError || !eventRow) return json({ error: 'Không tìm thấy tin nhắn đã lưu.' }, 404);
      const chatPayload = eventRow.payload || {};
      const kind = String(chatPayload.kind || 'text');
      const allowedKinds = new Set(['text','sticker','image','voice','voice_done','video_done']);
      if (String(chatPayload.directTo || '') !== targetMemberId || !allowedKinds.has(kind)) {
        return json({ error: 'Tin nhắn này không phải tin nhắn riêng đủ điều kiện gửi thông báo.' }, 403);
      }
      const { data: recipient, error: recipientError } = await db.from('pz_lobby_members')
        .select('id,court_code,room_code,display_name')
        .eq('id', targetMemberId).eq('court_code', sender.court_code).eq('room_code', sender.room_code).maybeSingle();
      if (recipientError || !recipient) return json({ error: 'Không tìm thấy người nhận tin nhắn.' }, 404);
      if (String(recipient.id) === String(sender.id)) {
        return json({ ok: true, sent: 0, failed: 0, skipped: 'self_message' });
      }
      // A member can have several devices. No role or phone filter: owner devices
      // keep role=admin but are eligible when linked to this member_id.
      const { data: subscriptions, error: subscriptionError } = await db.from('pz_push_subscriptions')
        .select('id,endpoint,p256dh,auth')
        .eq('court_code', sender.court_code).eq('member_id', String(recipient.id));
      if (subscriptionError) return json({ error: 'Không đọc được thiết bị Push đã liên kết với người nhận.' }, 500);
      if (!subscriptions?.length) {
        return json({ ok: true, sent: 0, failed: 0, skipped: 'recipient_push_not_registered', reason: 'member_id_not_linked' });
      }

      // Idempotency: a retried request for the same chat event must not spam devices.
      const { error: logInsertError } = await db.from('pz_chat_push_deliveries').insert({
        event_id: Number(eventIdRaw), court_code: sender.court_code, recipient_phone: '',
        recipient_member_id: String(recipient.id), status: 'sending'
      });
      if (logInsertError?.code === '23505') {
        const { data: prior } = await db.from('pz_chat_push_deliveries')
          .select('status,sent_count,failed_count,recipient_member_id,updated_at,created_at')
          .eq('event_id', Number(eventIdRaw)).maybeSingle();
        const priorAge = Date.now() - Date.parse(prior?.updated_at || prior?.created_at || 0);
        if (prior?.status === 'sent' || (prior?.status === 'sending' && priorAge < 2 * 60 * 1000)) {
          return json({ ok: true, sent: Number(prior.sent_count || 0), failed: Number(prior.failed_count || 0), duplicate: true });
        }
        await db.from('pz_chat_push_deliveries').update({
          status: 'sending', recipient_member_id: String(recipient.id), recipient_phone: '',
          updated_at: new Date().toISOString()
        }).eq('event_id', Number(eventIdRaw));
      } else if (logInsertError) {
        return json({ error: 'Không tạo được nhật ký gửi thông báo.' }, 500);
      }

      webpush.setVapidDetails('https://xevesanvantri.netlify.app', vapidPublicKey, vapidPrivateKey);
      let result: { sent:number; failed:number; removed:number };
      try {
        result = await pushTo(db, subscriptions || [], {
          title: `Tin nhắn từ ${String(sender.display_name || 'Thành viên').slice(0, 50)}`,
          body: 'Bạn có tin nhắn riêng mới trên PEAKZONE.',
          kind: 'chat', url: '/?pz_open_chat=1', event_id: eventIdRaw, tag: `pz-chat-${eventIdRaw}`,
        }, { TTL: 86400, urgency: 'normal' });
      } catch (pushError) {
        await db.from('pz_chat_push_deliveries').update({ status: 'failed', updated_at: new Date().toISOString() })
          .eq('event_id', Number(eventIdRaw));
        throw pushError;
      }
      await db.from('pz_chat_push_deliveries').update({
        status: result.sent > 0 ? 'sent' : 'failed',
        recipient_member_id: String(recipient.id), recipient_phone: '',
        sent_count: result.sent, failed_count: result.failed, updated_at: new Date().toISOString()
      }).eq('event_id', Number(eventIdRaw));
      return json({ ok: true, ...result });
    }

    // A PWA opened from a Web Push deep link must revalidate the invite before
    // showing an accept/reject prompt. No caller or room data is trusted from URL params.
    if (action === 'call_lookup') {
      const recipientToken = String(input.p_token || ''), callId = String(input.call_id || '');
      if (!recipientToken || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(callId)) return json({ error: 'Mã cuộc gọi không hợp lệ.' }, 400);
      const recipientHash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(recipientToken))));
      const { data: recipient, error: recipientError } = await db.from('pz_lobby_members')
        .select('id,session_id,court_code,room_code,display_name,phone,token_hash,left_at')
        .eq('token_hash', recipientHash).eq('court_code', courtCode).is('left_at', null)
        .gt('last_seen', new Date(Date.now() - 3 * 60 * 1000).toISOString()).maybeSingle();
      if (recipientError || !recipient) return json({ error: 'Phiên người nhận đã hết hạn. Hãy vào lại Sảnh giao lưu.' }, 401);
      const { data: recipientSession } = await db.from('guest_sessions').select('id,court_code,room_code,status,expires_at,phone_hash')
        .eq('id', recipient.session_id).eq('status','active').gt('expires_at',new Date().toISOString()).maybeSingle();
      if (!recipientSession || recipientSession.court_code !== recipient.court_code) return json({ error: 'Phiên người nhận không còn hiệu lực.' }, 401);
      const { data: invite, error: inviteError } = await db.from('pz_call_push_invites').select('call_id,court_code,room_code,caller_member_id,recipient_member_id,expires_at,call_video,status')
        .eq('call_id',callId).eq('court_code',recipient.court_code).eq('status','sent').gt('expires_at',new Date().toISOString()).maybeSingle();
      if (inviteError) return json({ error: 'Không kiểm tra được lời mời cuộc gọi.' }, 500);
      if (!invite) return json({ error: 'Cuộc gọi đã kết thúc hoặc hết thời gian chờ.' }, 410);
      // A verified phone may have a new lobby-member UUID after signing out/in.
      // Match the new session to the originally invited phone, not the stale UUID.
      const { data: invitedMember } = await db.from('pz_lobby_members').select('id,phone,court_code,room_code')
        .eq('id',invite.recipient_member_id).eq('court_code',recipient.court_code).maybeSingle();
      const invitedPhone = String(invitedMember?.phone || '').replace(/\D/g,'');
      const currentPhone = String(recipient.phone || '').replace(/\D/g,'');
      if (!invitedMember || !invitedPhone || invitedPhone !== currentPhone) return json({ error:'Lời mời này không dành cho tài khoản đang đăng nhập.' },403);
      if (String(recipient.room_code) !== String(invite.room_code)) return json({ error:'Hãy vào đúng phòng đã nhận lời mời để kết nối cuộc gọi.' },409);
      const { data: caller } = await db.from('pz_lobby_members').select('id,display_name,session_id')
        .eq('id',invite.caller_member_id).eq('court_code',recipient.court_code).eq('room_code',invite.room_code).is('left_at',null).maybeSingle();
      if (!caller || String(caller.phone || '').replace(/\D/g,'') === currentPhone) return json({ error: 'Người gọi không còn trong sảnh.' }, 410);
      const { data: callerSession } = await db.from('guest_sessions').select('phone_hash,court_code,room_code')
        .eq('id',caller.session_id).eq('status','active').gt('expires_at',new Date().toISOString()).maybeSingle();
      if (!callerSession || callerSession.court_code !== recipient.court_code || callerSession.room_code !== invite.room_code) return json({ error:'Phiên người gọi không còn hiệu lực.' },410);
      let callerAvatar = '';
      if (callerSession?.phone_hash) {
        const { data: profile } = await db.from('pz_community_profiles').select('avatar_path').eq('court_code',recipient.court_code).eq('phone_hash',callerSession.phone_hash).maybeSingle();
        if (profile?.avatar_path) callerAvatar = `${supabaseUrl}/storage/v1/object/public/pz-community/${profile.avatar_path}`;
      }
      return json({ ok:true, call:{ call_id:callId, caller_member_id:caller.id, caller_name:String(caller.display_name||'Thành viên'), caller_avatar:callerAvatar, video:invite.call_video===true, expires_at:invite.expires_at } });
    }

    // Acknowledge a direct-call decision and keep a single call log in the
    // same private conversation. The caller cannot forge a recipient decision.
    if (action === 'call_update' || action === 'call_status') {
      const actorToken = String(input.p_token || ''), callId = String(input.call_id || '');
      if (!actorToken || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(callId)) {
        return json({ error:'Yêu cầu trạng thái cuộc gọi không hợp lệ.' },400);
      }
      const actorHash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(actorToken))));
      const { data: actor, error: actorError } = await db.from('pz_lobby_members')
        .select('id,session_id,court_code,room_code,display_name,phone,last_seen,left_at')
        .eq('token_hash',actorHash).eq('court_code',courtCode).is('left_at',null)
        .gt('last_seen',new Date(Date.now()-3*60*1000).toISOString()).maybeSingle();
      if (actorError || !actor) return json({ error:'Phiên Sảnh chờ đã hết hạn. Hãy vào lại phòng.' },401);
      const { data: actorSession } = await db.from('guest_sessions').select('id,status,expires_at,court_code,room_code')
        .eq('id',actor.session_id).eq('status','active').gt('expires_at',new Date().toISOString()).maybeSingle();
      if (!actorSession || actorSession.court_code !== actor.court_code) return json({ error:'Phiên người dùng không còn hiệu lực.' },401);
      const { data: invite, error: inviteError } = await db.from('pz_call_push_invites')
        .select('call_id,court_code,room_code,caller_member_id,recipient_member_id,call_video,status,expires_at')
        .eq('call_id',callId).eq('court_code',actor.court_code).maybeSingle();
      if (inviteError || !invite) return json({ error:'Không tìm thấy lời mời cuộc gọi.' },404);
      if (String(actorSession.room_code) !== String(invite.room_code)) return json({ error:'Phiên không ở đúng phòng của cuộc gọi.' },403);
      const partyIds = [String(invite.caller_member_id),String(invite.recipient_member_id)];
      const { data: parties, error: partyError } = await db.from('pz_lobby_members')
        .select('id,phone,court_code,room_code').in('id',partyIds).eq('court_code',actor.court_code);
      if (partyError) return json({ error:'Không thể xác minh hai người trong cuộc gọi.' },500);
      const actorPhone = String(actor.phone || '').replace(/\D/g,'');
      const callerParty = (parties || []).find((p:any) => String(p.id) === String(invite.caller_member_id));
      const recipientParty = (parties || []).find((p:any) => String(p.id) === String(invite.recipient_member_id));
      const isCaller = !!callerParty && actorPhone !== '' && String(callerParty.phone || '').replace(/\D/g,'') === actorPhone;
      const isRecipient = !!recipientParty && actorPhone !== '' && String(recipientParty.phone || '').replace(/\D/g,'') === actorPhone;
      if (isCaller === isRecipient) return json({ error:'Tài khoản này không thuộc hai người trong cuộc gọi.' },403);
      if (action === 'call_status') {
        if (!isCaller) return json({ error:'Chỉ người gọi mới được xem trạng thái cuộc gọi.' },403);
        return json({ ok:true, status:String(invite.status), expires_at:invite.expires_at });
      }
      const requested = String(input.status || '');
      const recipientDecision = requested === 'accepted' || requested === 'declined';
      const callerDecision = requested === 'missed' || requested === 'cancelled' || requested === 'failed';
      const completionDecision = requested === 'completed';
      if (!recipientDecision && !callerDecision && !completionDecision) return json({ error:'Trạng thái cuộc gọi không được hỗ trợ.' },400);
      if (recipientDecision && !isRecipient) return json({ error:'Chỉ người nhận mới được xác nhận hoặc từ chối cuộc gọi.' },403);
      if (callerDecision && !isCaller) return json({ error:'Chỉ người gọi mới được kết thúc hoặc ghi nhận cuộc gọi nhỡ.' },403);
      if (completionDecision && !isCaller && !isRecipient) return json({ error:'Chỉ người tham gia cuộc gọi mới được ghi nhận kết thúc.' },403);
      const now = new Date().toISOString();
      const allowedPrior = requested === 'completed' ? ['accepted']
        : (requested === 'missed' || requested === 'failed' ? ['sent','accepted'] : ['sent']);
      const { data: changed, error: updateError } = await db.from('pz_call_push_invites')
        .update({ status:requested, updated_at:now, responded_at:now })
        .eq('call_id',callId).in('status',allowedPrior)
        .select('call_id,court_code,room_code,caller_member_id,recipient_member_id,call_video,status').maybeSingle();
      if (updateError) return json({ error:'Không lưu được trạng thái cuộc gọi.' },500);
      if (!changed) return json({ ok:true, status:String(invite.status), logged:false, duplicate:true });
      if (requested === 'accepted') return json({ ok:true,status:requested,logged:false });
      const otherId = isCaller ? String(changed.recipient_member_id) : String(changed.caller_member_id);
      const durationSeconds = Math.max(0, Math.min(86400, Math.floor(Number(input.duration_seconds) || 0)));
      const durationLabel = durationSeconds > 0
        ? `${Math.floor(durationSeconds / 60)}:${String(durationSeconds % 60).padStart(2,'0')}` : '';
      const label = requested === 'completed'
        ? `${changed.call_video === true ? '📹 Cuộc gọi video' : '☎️ Cuộc gọi thoại'} đã kết thúc${durationLabel ? ` · ${durationLabel}` : ''}`
        : requested === 'declined' ? '📵 Người nhận từ chối'
        : requested === 'missed' || requested === 'failed' ? '📞 Gọi nhỡ'
        : '📞 Cuộc gọi đã hủy';
      const logPayload = {
        from:String(actor.id), name:String(actor.display_name || 'Thành viên'), directTo:otherId,
        kind:'call_log', callStatus:requested === 'failed' ? 'missed' : requested,
        callVideo:changed.call_video === true, callId, durationSeconds, text:label,
        messageId:crypto.randomUUID(), sentAt:now
      };
      const { data: callLog, error: logError } = await db.from('pz_room_events').insert({
        court_code:changed.court_code, room_code:changed.room_code, member_id:actor.id,
        event_type:'chat', payload:logPayload
      }).select('id').single();
      if (logError) return json({ error:'Đã lưu trạng thái nhưng chưa ghi được lịch sử trong chat.' },500);
      return json({ ok:true,status:requested,logged:true,event_id:Number(callLog?.id)||0 });
    }

    // Cancel a previously pushed incoming-call notification. The cancellation is
    // authenticated against the original caller and exact target; it never trusts
    // a client-supplied phone number or push endpoint.
    if (action === 'call_cancel') {
      const callerToken = String(input.p_token || '');
      const targetId = String(input.target_member_id || '');
      const callId = String(input.call_id || '');
      if (!callerToken || !targetId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(callId)) {
        return json({ error: 'Yêu cầu hủy cuộc gọi không hợp lệ.' }, 400);
      }
      const callerHash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(callerToken))));
      const { data: caller, error: callerError } = await db.from('pz_lobby_members')
        .select('id,court_code,room_code,phone').eq('token_hash', callerHash).eq('court_code', courtCode)
        .is('left_at', null).gt('last_seen', new Date(Date.now() - 3 * 60 * 1000).toISOString()).maybeSingle();
      if (callerError || !caller) return json({ error: 'Phiên gọi của người gọi đã hết hạn.' }, 401);
      const { data: invite } = await db.from('pz_call_push_invites').select('call_id,recipient_member_id,status,expires_at')
        .eq('call_id', callId).eq('caller_member_id', caller.id).eq('recipient_member_id', targetId).maybeSingle();
      if (!invite) return json({ ok: true, sent: 0, skipped: 'invite_not_found' });
      if (invite.status === 'sent') await db.from('pz_call_push_invites').update({ status: 'cancelled', updated_at:new Date().toISOString(), responded_at:new Date().toISOString() }).eq('call_id', callId).eq('status','sent');
      const { data: recipient } = await db.from('pz_lobby_members').select('phone')
        .eq('id', targetId).eq('court_code', caller.court_code).eq('room_code', caller.room_code).maybeSingle();
      const recipientPhone = String(recipient?.phone || '').replace(/\D/g, '');
      if (!recipientPhone) return json({ ok: true, sent: 0, skipped: 'recipient_phone_missing' });
      const { data: subscriptions, error: subError } = await db.from('pz_push_subscriptions')
        .select('id,endpoint,p256dh,auth').eq('court_code', caller.court_code).eq('role', 'guest').eq('player_phone', recipientPhone);
      if (subError) return json({ error: 'Không đọc được thiết bị Push của người nhận.' }, 500);
      webpush.setVapidDetails('https://xevesanvantri.netlify.app', vapidPublicKey, vapidPrivateKey);
      const result = await pushTo(db, subscriptions || [], { title: 'call_cancel', body: '', kind: 'call_cancel', call_id: callId, tag: `pz-call-${callId}` } as any, { TTL: 45, urgency: 'high' });
      return json({ ok: true, ...result });
    }

    // Direct-call Web Push fallback. The caller must be active; the recipient may be a former
    // room member, but their original guest session must still be active and phone-bound.
    if (action === 'call_invite') {
      const callerToken = String(input.p_token || '');
      const targetId = String(input.target_member_id || '');
      const callId = String(input.call_id || '');
      if (!callerToken || !targetId || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(callId)) {
        return json({ error: 'Lời mời cuộc gọi không hợp lệ.' }, 400);
      }
      const callerHash = toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(callerToken))));
      const { data: caller, error: callerError } = await db.from('pz_lobby_members')
        .select('id,session_id,court_code,room_code,phone,display_name,last_seen,left_at')
        .eq('token_hash', callerHash).eq('court_code', courtCode).is('left_at', null)
        .gt('last_seen', new Date(Date.now() - 3 * 60 * 1000).toISOString()).maybeSingle();
      if (callerError || !caller) return json({ error: 'Phiên gọi của người gọi đã hết hạn.' }, 401);
      const { data: callerSession } = await db.from('guest_sessions').select('id,status,expires_at,phone_hash,court_code,room_code')
        .eq('id', caller.session_id).eq('status', 'active').gt('expires_at', new Date().toISOString()).maybeSingle();
      if (!callerSession || callerSession.court_code !== caller.court_code || callerSession.room_code !== caller.room_code) return json({ error: 'Phiên người gọi không còn hiệu lực.' }, 401);
      const { data: recipient, error: recipientError } = await db.from('pz_lobby_members')
        .select('id,session_id,court_code,room_code,phone,display_name,last_seen,left_at')
        .eq('id', targetId).eq('court_code', caller.court_code).eq('room_code', caller.room_code).maybeSingle();
      const recordMissedForTarget = async (reason: string, targetRoom = caller.room_code) => {
        const now = new Date().toISOString();
        const { data: prior } = await db.from('pz_call_push_invites').select('call_id,status')
          .eq('call_id',callId).maybeSingle();
        let shouldLog = false;
        if (!prior) {
          const { error: missedInsertError } = await db.from('pz_call_push_invites').insert({
            call_id:callId, court_code:caller.court_code, room_code:targetRoom,
            caller_member_id:caller.id, recipient_member_id:targetId,
            expires_at:now, call_video:!!input.video, status:'missed', updated_at:now, responded_at:now
          });
          if (missedInsertError) return json({ error:'Không lưu được trạng thái gọi nhỡ.' },500);
          shouldLog = true;
        } else if (prior.status === 'sent' || prior.status === 'accepted') {
          const { data: changed, error: missedUpdateError } = await db.from('pz_call_push_invites')
            .update({ status:'missed', updated_at:now, responded_at:now })
            .eq('call_id',callId).in('status',['sent','accepted']).select('call_id').maybeSingle();
          if (missedUpdateError) return json({ error:'Không cập nhật được trạng thái gọi nhỡ.' },500);
          shouldLog = !!changed;
        }
        if (shouldLog) {
          const logPayload = { from:String(caller.id), name:String(caller.display_name || 'Thành viên'), directTo:String(targetId),
            kind:'call_log', callStatus:'missed', callVideo:!!input.video, callId,
            text:'Gọi nhỡ', messageId:crypto.randomUUID(), sentAt:now };
          const { error: logError } = await db.from('pz_room_events').insert({
            court_code:caller.court_code, room_code:caller.room_code, member_id:caller.id, event_type:'chat', payload:logPayload
          });
          if (logError) return json({ error:'Đã ghi nhận cuộc gọi nhỡ nhưng không lưu được nhật ký chat.' },500);
        }
        return json({ ok:true, sent:0, failed:0, skipped:reason, status:'missed' });
      };
      if (recipientError || !recipient || recipient.id === caller.id) return await recordMissedForTarget('recipient_unavailable');
      // Recipient may have left the room or signed out. Their persistent member row
      // and verified phone remain the identity anchor for the push notification.
      if (String(recipient.room_code) !== String(caller.room_code)) return await recordMissedForTarget('recipient_not_in_call_room');
      // Do not infer foreground state from last_seen: browsers can suspend a PWA
      // immediately after a heartbeat. Always deliver; the Service Worker suppresses
      // a duplicate system notification only when a PEAKZONE window is visible/focused.
      const forceWebFallback = input.force_web === true;
      const { data: priorInvite } = await db.from('pz_call_push_invites').select('call_id').eq('call_id', callId).maybeSingle();
      if (priorInvite && !forceWebFallback) return json({ ok: true, skipped: 'duplicate_call' });
      const expiresAt = new Date(Date.now() + 45000).toISOString();
      const { error: inviteError } = await db.from('pz_call_push_invites').insert({
        call_id: callId, court_code: caller.court_code, room_code: caller.room_code,
        caller_member_id: caller.id, recipient_member_id: recipient.id, expires_at: expiresAt, call_video: !!input.video, status: 'sent'
      });
      if (inviteError && !String(inviteError.message || '').toLowerCase().includes('duplicate')) return json({ error: 'Không ghi được lời mời cuộc gọi.' }, 500);
      const recipientPhone = String(recipient.phone || '').replace(/\D/g, '');
      if (!recipientPhone) return json({ ok: true, skipped: 'recipient_phone_missing' });
      const { data: subscriptions, error: subError } = await db.from('pz_push_subscriptions')
        .select('id,endpoint,p256dh,auth').eq('court_code', caller.court_code).eq('role', 'guest').eq('player_phone', recipientPhone);
      if (subError) return json({ error: 'Không đọc được thiết bị Push của người nhận.' }, 500);
      if (!subscriptions?.length) return json({ ok: true, sent: 0, skipped: 'no_web_push_subscription' });
      let callerAvatar = '';
      if (callerSession.phone_hash) {
        const { data: cp } = await db.from('pz_community_profiles').select('avatar_path').eq('court_code', caller.court_code).eq('phone_hash', callerSession.phone_hash).maybeSingle();
        if (cp?.avatar_path) callerAvatar = `${supabaseUrl}/storage/v1/object/public/pz-community/${cp.avatar_path}`;
      }
      webpush.setVapidDetails('https://xevesanvantri.netlify.app', vapidPublicKey, vapidPrivateKey);
      const video = !!input.video;
      const message = {
        title: 'Cuộc gọi đến',
        body: `${String(caller.display_name || 'Thành viên').slice(0, 60)} đang gọi ${video ? 'video' : 'thoại'} cho bạn.`,
        url: `/?pz_call=${encodeURIComponent(callId)}&pz_room=${encodeURIComponent(caller.room_code)}`,
        kind: 'call', call_id: callId, caller_name: String(caller.display_name || 'Thành viên').slice(0, 60),
        caller_avatar: callerAvatar, caller_member_id: String(caller.id), call_mode: video ? 'video' : 'audio', tag: `pz-call-${callId}`,
        expires_at: expiresAt, require_interaction: true
      };
      let sent = 0, failed = 0;
      await Promise.all(subscriptions.map(async (sub: any) => {
        try {
          await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(message), { TTL: 45, urgency: 'high' });
          sent++;
        } catch (err) {
          failed++;
          const code = Number((err as any)?.statusCode || 0);
          if (code === 404 || code === 410) await db.from('pz_push_subscriptions').delete().eq('id', sub.id);
        }
      }));
      return json({ ok: true, sent, failed, expires_at: expiresAt });
    }

    const { data: secret, error: secretError } = await db.from('pz_owner_secrets').select('email,version').eq('court_code', courtCode).maybeSingle();
    if (secretError || !secret) return json({ error: 'Chưa thiết lập tài khoản chủ sân trên máy chủ.' }, 403);
    const adminEmail = String(secret.email);

    if (action === 'issue_session') {
      const email = String(input.email || '').trim().toLowerCase();
      const pin = String(input.pin || '');
      if (!email || !pin || email !== adminEmail) return json({ error: 'Email hoặc PIN chủ sân không đúng.' }, 401);
      const { data: auth, error: authError } = await db.rpc('pz_owner_auth', { p_court: courtCode, p_email: email, p_code: pin });
      if (authError || auth?.status !== 'ok') return json({ error: 'Email hoặc PIN chủ sân không đúng.' }, 401);
      const token = await signToken({
        role: 'admin', court_code: courtCode, email,
        pin_hash: String(secret.version),
        exp: Math.floor(Date.now() / 1000) + 8 * 60 * 60,
      }, sessionSecret);
      return json({ ok: true, token, expires_in: 28800 });
    }


    // Khách đăng ký nhận thông báo (không cần phiên chủ sân).
    if (action === 'save_subscription') {
      return await saveSubscription(db, courtCode, input, 'guest', String(input.player_phone || '').replace(/\D/g, '').slice(0, 12));
    }

    // Báo đơn mới cho chủ sân: chỉ nhận mã đơn có thật, mới tạo; nội dung do máy chủ tự dựng.
    if (action === 'order_created') {
      const orderId = String(input.order_id || '');
      const order = (Array.isArray(settings.orders) ? settings.orders : []).find((o: any) => String(o.id) === orderId);
      if (!orderId || !order) return json({ error: 'Không tìm thấy đơn.' }, 404);
      const key = `${courtCode}:${orderId}`;
      if (Date.now() - Number(order.ts || 0) > 10 * 60 * 1000 || notifiedOrders.has(key)) return json({ ok: true, skipped: true });
      const { data: owners, error: ownersError } = await db.from('pz_push_subscriptions').select('id,endpoint,p256dh,auth').eq('court_code', courtCode).eq('role', 'admin');
      if (ownersError) return json({ error: ownersError.message }, 500);
      notifiedOrders.add(key);
      webpush.setVapidDetails('https://xevesanvantri.netlify.app', vapidPublicKey, vapidPrivateKey);
      const result = await pushTo(db, owners || [], {
        title: '🥤 Đơn gọi món mới',
        body: `${String(order.who || 'Khách').slice(0, 60)}: ${Number(order.qty) || 1} x ${String(order.name || '').slice(0, 80)}`,
        url: '/',
      });
      return json({ ok: true, ...result });
    }

    const auth = req.headers.get('authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const claims = token ? await verifyToken(token, sessionSecret) : null;
    if (!claims || claims.court_code !== courtCode || claims.email !== adminEmail) {
      return json({ error: 'Phiên chủ sân không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.' }, 401);
    }
    if (claims.pin_hash !== String(secret.version)) return json({ error: 'PIN chủ sân đã thay đổi. Vui lòng đăng nhập lại.' }, 401);

    // Owner-only guest session management. This uses the same signed owner token
    // issued after email + PIN verification; never trust a client-supplied court alone.
    if (action === 'guest_sessions_list') {
      const { data, error } = await db
        .from('guest_sessions')
        .select('id, room_code, status, created_at, expires_at')
        .eq('court_code', courtCode)
        .eq('status', 'active')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false });
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, sessions: data || [] });
    }

    if (action === 'guest_session_revoke') {
      const sessionId = String(input.session_id || '').trim();
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(sessionId)) {
        return json({ error: 'Mã phiên khách không hợp lệ.' }, 400);
      }
      const { data, error } = await db
        .from('guest_sessions')
        .update({ status: 'revoked', revoked_by: 'admin' })
        .eq('id', sessionId)
        .eq('court_code', courtCode)
        .eq('status', 'active')
        .select('id')
        .maybeSingle();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, revoked: !!data });
    }

    if (action === 'schedule_list') {
      const { data, error } = await db.from('pz_push_schedules').select('id,title,body,send_time,audience,enabled,selected_phones,last_sent_at,last_sent_count').eq('court_code', courtCode).eq('owner_email', adminEmail).order('send_time');
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, schedules: data || [] });
    }
    if (action === 'schedule_create') {
      const title = String(input.title || '').trim().slice(0, 60), body = String(input.body || '').trim().slice(0, 240);
      const sendTime = String(input.send_time || '');
      const audience = input.audience === 'selected' ? 'selected' : 'all';
      const selectedPhones = Array.isArray(input.selected_phones) ? [...new Set(input.selected_phones.map((v: unknown) => String(v).replace(/\D/g, '')).filter((v: string) => v.length >= 9 && v.length <= 12))] : [];
      if (!title || !body || !/^([01]\d|2[0-3]):[0-5]\d$/.test(sendTime)) return json({ error: 'Tiêu đề, nội dung hoặc giờ gửi không hợp lệ.' }, 400);
      if (audience === 'selected' && !selectedPhones.length) return json({ error: 'Cần chọn ít nhất một số điện thoại.' }, 400);
      const days = Array.isArray(input.days_of_week) ? input.days_of_week.filter((v: unknown) => Number.isInteger(v) && Number(v) >= 0 && Number(v) <= 6) : [0,1,2,3,4,5,6];
      const { data, error } = await db.from('pz_push_schedules').insert({ court_code: courtCode, owner_email: adminEmail, title, body, send_time: sendTime + ':00', audience, selected_phones: selectedPhones, days_of_week: days.length ? days : [0,1,2,3,4,5,6], url: '/', enabled: true }).select('id').single();
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, id: data.id });
    }
    if (action === 'schedule_toggle' || action === 'schedule_delete') {
      const id = String(input.schedule_id || '');
      if (!id) return json({ error: 'Thiếu mã lịch.' }, 400);
      const query = db.from('pz_push_schedules').update(action === 'schedule_toggle' ? { enabled: !!input.enabled } : { enabled: false }).eq('id', id).eq('court_code', courtCode).eq('owner_email', adminEmail);
      const { error } = await query;
      if (error) return json({ error: error.message }, 500);
      if (action === 'schedule_delete') { const { error: delError } = await db.from('pz_push_schedules').delete().eq('id', id).eq('court_code', courtCode).eq('owner_email', adminEmail); if (delError) return json({ error: delError.message }, 500); }
      return json({ ok: true });
    }

    if (action === 'register_admin_subscription') return await saveSubscription(db, courtCode, input, 'admin', '');
    if (action !== 'send') return json({ error: 'Lệnh không được hỗ trợ.' }, 400);

    const title = String(input.title || '').trim().slice(0, 60);
    const body = String(input.body || '').trim().slice(0, 240);
    const url = String(input.url || '/');
    if (!title || !body) return json({ error: 'Thiếu title hoặc body.' }, 400);
    if (!url.startsWith('/') || url.startsWith('//')) return json({ error: 'URL thông báo không hợp lệ.' }, 400);

    const { data: subscriptions, error } = await db
      .from('pz_push_subscriptions')
      .select('id, endpoint, p256dh, auth')
      .eq('court_code', courtCode);
    if (error) return json({ error: `Không đọc được danh sách thiết bị: ${error.message}` }, 500);

    webpush.setVapidDetails('https://xevesanvantri.netlify.app', vapidPublicKey, vapidPrivateKey);
    const { sent, failed, removed } = await pushTo(db, subscriptions || [], { title, body, url });
    return json({ ok: true, total: (subscriptions || []).length, sent, failed, removed });
  } catch (err) {
    return json({ error: err instanceof Error ? err.message : String(err) }, 500);
  }
}

const ALLOWED_ORIGINS = new Set(['https://xevesanvantri.netlify.app', 'capacitor://localhost', 'http://localhost', 'https://localhost']);
Deno.serve(async (req) => {
  const res = await handle(req);
  const origin = req.headers.get('origin') || '';
  if (ALLOWED_ORIGINS.has(origin)) res.headers.set('Access-Control-Allow-Origin', origin);
  res.headers.set('Vary', 'Origin');
  return res;
});
