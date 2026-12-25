const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const migration = fs.readFileSync(path.join(root, 'database/48_peakzone_reuse_guest_identity.sql'), 'utf8');
const app = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const community = fs.readFileSync(path.join(root, 'assets/js/25-peakzone-community.js'), 'utf8');
const push = fs.readFileSync(path.join(root, 'supabase/functions/pz-send-push/index.ts'), 'utf8');
const dm = fs.readFileSync(path.join(root, 'database/47_peakzone_single_dm_threads_call_history.sql'), 'utf8');
function assert(ok, message) { if (!ok) throw new Error(message); }

assert(migration.includes('CREATE OR REPLACE FUNCTION public.create_guest_session'), 'SQL48 must replace the existing guest-session RPC');
assert(migration.includes("phone_hash = v_phone_hash"), 'identity lookup must be bound to the normalized phone hash');
assert(migration.includes('pg_advisory_xact_lock'), 'concurrent logins for the same phone must serialize');
assert(migration.includes("status IN ('active', 'expired')"), 'login must reuse an existing non-revoked session');
assert(migration.includes("'reused_identity', v_reused"), 'RPC must identify whether the prior identity was reused');
assert(!/\bDELETE\s+FROM\s+public\.(guest_sessions|pz_lobby_members|pz_room_events)\b/i.test(migration), 'SQL48 must not delete guest/member/chat history');
assert(migration.includes("SET status = 'expired'"), 'older duplicate active session rows should be retired without deletion');
assert(app.includes("String(p.roomId)===String(room.id)&&d(p.phone)===d(phone)"), 'runtime restore wrapper must match stable same-room phone rows');
assert(app.includes('function clearPersistentGuestSession()'), 'logout should clear only local persisted auth token');
assert(community.includes("slice(state.commentsOpen.has(p.id) ? 0 : -2)"), 'community must show at most two comment previews');
assert(community.includes('data-pzc-reaction-toggle'), 'reaction choices must be hidden behind a picker trigger');
assert(community.includes('data-pzc-reaction-picker'), 'reaction picker must be rendered');
assert(dm.includes('phone_hash'), 'private threads should group historical member aliases by phone hash');
assert(push.includes("'📵 Người nhận từ chối'") && push.includes("'📞 Gọi nhỡ'") && push.includes("kind:'call_log'"), 'call decline/missed statuses must be logged as private call_log events');
console.log('PASS: stable guest identity reuse, no history deletion, two-comment previews, reaction picker, single DM identity aliases and call status labels.');
