const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '..');
const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const sha = (file) => crypto.createHash('sha256').update(fs.readFileSync(path.join(root, file))).digest('hex');

test('SQL75 adds profile cover/bio and a private in-app notification store', () => {
  const sql = read('database/75_vantri_profile_fields_and_notifications.sql');
  assert.match(sql, /ADD COLUMN IF NOT EXISTS cover_path text/i);
  assert.match(sql, /ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT ''/i);
  assert.match(sql, /to_regprocedure\('public\.pz_community_feed_stats\(uuid\[\],uuid\)'\) IS NULL/i);
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.pz_community_notifications/i);
  assert.match(sql, /ALTER TABLE public\.pz_community_notifications ENABLE ROW LEVEL SECURITY/i);
  assert.match(sql, /REVOKE ALL ON public\.pz_community_notifications FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /v_recipient=NEW\.profile_id THEN RETURN NEW/i);
  assert.match(sql, /trg_pz_community_notify_comment/i);
  assert.match(sql, /trg_pz_community_notify_reaction/i);
});

test('SQL76 keeps guest expiry checks and validates owner token with member token', () => {
  const sql = read('database/76_vantri_livekit_community_video_auth.sql');
  assert.match(sql, /g\.status='active'/i);
  assert.match(sql, /g\.expires_at>now\(\)/i);
  assert.match(sql, /public\.pz_lobby_owner_ping\(p_owner,p_token\)/i);
  assert.match(sql, /REVOKE ALL ON FUNCTION public\.pz_lobby_video_auth\(text,text\) FROM PUBLIC, anon, authenticated/i);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.pz_lobby_video_auth\(text,text\) TO service_role/i);
});

test('LiveKit token function returns one stable Vân Trì community room and preserves 1:1 private rooms', () => {
  const fn = read('supabase/functions/pz-lobby-livekit-token/index.ts');
  assert.match(fn, /pz_lobby_video_auth/);
  assert.match(fn, /roomName = 'vt-van-tri-community-video'/);
  assert.match(fn, /scope = 'community'/);
  assert.match(fn, /maxParticipants = 200/);
  assert.match(fn, /-dm-\$\{\[String\(me\.id\), target\]\.sort\(\)\.join\('-'\)\}/);
  assert.match(fn, /maxParticipants = 2/);
  assert.match(fn, /MIGRATION_REQUIRED/);
});

test('Community Edge Function scopes public profiles by current venue and supports member ID lookup', () => {
  const fn = read('supabase/functions/pz-community/index.ts');
  assert.match(fn, /action === 'profile_view'/);
  assert.match(fn, /action === 'member_profile'/);
  assert.match(fn, /\.eq\('court_code',courtCode\)/);
  assert.match(fn, /\.eq\('id',memberId\)/);
  assert.match(fn, /guestSession\.status === 'active'/);
  assert.match(fn, /normalizeCode\(guestSession\.room_code\) === normalizeCode\(targetMember\.room_code\)/);
  assert.match(fn, /Date\.parse\(String\(guestSession\.expires_at \|\| ''\)\) > Date\.now\(\)/);
  assert.match(fn, /notifications_list/);
  assert.match(fn, /notification_mark_read/);
  assert.match(fn, /court_image_upload_sign/);
  assert.match(fn, /if \(!auth\.isOwner\)/);
  assert.match(fn, /migration76_lobby_video_auth/);
  assert.match(fn, /migration77_persistent_day_control/);
  assert.match(fn, /migration77_mode_status_rpc/);
  assert.match(fn, /migration77_owner_open_rpc/);
  assert.match(fn, /migration77_guarded_attendance_rpc/);
});

test('Community client exposes profile, notification and court image APIs', () => {
  const js = read('assets/js/25-peakzone-community.js');
  for (const name of [
    'PZCommunityFetchProfileById', 'PZCommunityFetchProfileByMemberId',
    'PZCommunityUploadProfileAsset', 'PZCommunityUpdateCurrentProfile',
    'PZCommunityListNotifications', 'PZCommunityMarkNotificationRead',
    'PZCommunityUploadCourtImage'
  ]) assert.ok(js.includes(name), `missing bridge ${name}`);
require('./assets.js').community();
});

test('Homepage shows notification list entry and stores court photo as Storage URL, not base64', () => {
  const js = read('assets/js/vantri-home.js');
  assert.match(js, /function openNotifications\(/);
  assert.match(js, /PZCommunityListNotifications/);
  assert.match(js, /notification_mark_read|PZCommunityMarkNotificationRead/);
  assert.match(js, /courtImagePaths/);
  assert.match(js, /PZCommunityUploadCourtImage/);
  assert.match(js, /delete app\.settings\.courtImages\[name\]/);
});

test('Lobby sends owner token to LiveKit and does not send hello invites for group video', () => {
  const js = read('assets/js/22-peakzone-lobby.js');
  assert.match(js,/const ownerToken = await refreshLiveKitLobbyPresence\(\);[\s\S]*?ownerToken \? \{ p_owner: ownerToken \} : \{\}/);
  assert.match(js, /else if \(mode !== 'group'\)/);
  assert.match(js, /Đã tham gia Phòng Video chung Vân Trì/);
  assert.match(js, /data-vt-profile-peer/);
});

test('One canonical lobby bundle is loaded', () => {
  const page = fs.readFileSync(path.join(root,'index.html'),'utf8');
  assert.equal(page.split('/assets/js/22-peakzone-lobby.js').length-1,1);
  for (const dir of ['','assets/js/assets/js'])
    assert.equal(fs.existsSync(path.join(root,dir,'22-peakzone-lobby.js')),false);
});


test('SQL77 locks only attendance, ticket queue and new food orders after 21:00 until owner opens a new VN day', () => {
  const sql = read('database/77_peakzone_day_open_food_order_lock.sql');
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.pz_lobby_day_control/i);
  assert.match(sql, /Asia\/Ho_Chi_Minh/i);
  assert.match(sql, /time '21:00'/i);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.pz_lobby_mode_status/i);
  assert.match(sql, /locked_features.*attendance.*ticket_queue.*food_orders/is);
  assert.match(sql, /available_features.*chat.*voice_call.*video_call.*community.*games/is);
  assert.match(sql, /pz_lobby_join_daily_core/i);
  assert.match(sql, /'status','day_not_open'/i);
  assert.match(sql, /'status','social_hours'/i);
  assert.match(sql, /CREATE TRIGGER trg_pz_guard_lobby_day_operations_insert/i);
  assert.match(sql, /CREATE TRIGGER trg_pz_guard_lobby_day_operations_update/i);
  assert.match(sql, /CREATE TRIGGER trg_pz_block_new_food_orders_after_21h_update/i);
  assert.match(sql, /Existing orders may still be edited, marked paid/i);
  assert.match(sql, /pz_lobby_set_social_mode/i);
  assert.match(sql, /v_court='' OR NOT EXISTS \([\s\S]*?FROM public\.peakzone_state s WHERE upper\(trim\(s\.court_code\)\)=v_court/i);
  assert.match(sql, /IF NOT coalesce\(v_authorized,false\) THEN RETURN jsonb_build_object\('status','unauthorized'\); END IF;[\s\S]*?v_day_open:=public\.pz_lobby_is_day_open\(v_court\)/i);
});

test('Night cutoff UI explains the three locked operations and keeps social features available', () => {
  const js = read('assets/js/24-peakzone-night-cutoff.js');
  assert.match(js, /điểm danh, xé vé và gọi đồ/i);
  assert.match(js, /chat, gửi ảnh\/tin thoại, gọi mic\/video chung, tham gia cộng đồng và chơi trò chơi/i);
  assert.match(js, /pz_lobby_mode_status/);
  assert.match(js, /pz_lobby_set_social_mode/);
});
