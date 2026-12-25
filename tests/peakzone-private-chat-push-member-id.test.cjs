const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = name => fs.readFileSync(path.join(root, name), 'utf8');

const edge = read('supabase/functions/pz-send-push/index.ts');
const push = read('assets/js/17-push-notifications.js');
const lobby = read('assets/js/22-peakzone-lobby.js');
const migration = read('database/53_peakzone_private_chat_push_member_id.sql');
const index = read('index.html');

assert.match(push, /action:'link_member_subscription'/,
  'browser must link its existing PushSubscription to the current lobby member');
assert.match(push, /pz-lobby-ready/,
  'push module must retry member binding after the user enters the lobby');
assert.match(push, /ctx\?\.memberId\|\|ctx\?\.id/,
  'push linking must use the lobby member UUID, including legacy context alias');
assert.match(lobby, /memberId:me\.id/,
  'lobby context must expose memberId');
assert.match(lobby, /await window\.pzLinkCurrentPushMember\(\)/,
  'lobby entry must complete/attempt binding before it is ready for chat');
assert.match(lobby, /targetMemberId:String\(outgoing\.directTo\)/,
  'private chat push must target the persisted direct-message recipient UUID');

const chatStart = edge.indexOf("if (action === 'chat_push')");
const chatEnd = edge.indexOf('// A PWA opened from a Web Push deep link', chatStart);
assert.ok(chatStart >= 0 && chatEnd > chatStart, 'private chat action must be present');
const chatBlock = edge.slice(chatStart, chatEnd);
assert.match(chatBlock, /\.eq\('member_id', String\(recipient\.id\)\)/,
  'private chat delivery must query subscriptions by recipient member_id');
assert.doesNotMatch(chatBlock, /\.eq\('player_phone'/,
  'private chat delivery must not use player_phone routing');
assert.doesNotMatch(chatBlock, /\.eq\('role', 'guest'\)/,
  'private chat delivery must include linked admin/owner devices too');
assert.match(chatBlock, /String\(recipient\.id\) === String\(sender\.id\)/,
  'private messages must never push to the sender themselves');
assert.match(chatBlock, /recipient_member_id: String\(recipient\.id\)/,
  'delivery log must record the recipient member UUID');

assert.match(edge, /if \(action === 'link_member_subscription'\)/,
  'Edge Function must expose an authenticated member-binding action');
assert.match(edge, /eq\('token_hash', tokenHash\)/,
  'member binding must resolve identity from a hashed lobby token');
assert.match(edge, /member_id: memberId \|\| existing\?\.member_id \|\| null/,
  'subscription updates must preserve existing member link unless authenticated relinking occurs');
assert.match(edge, /existing\?\.role === 'admin' \? 'admin' : role/,
  'linking must preserve owner/admin notification role');
assert.match(edge, /code === 404 \|\| code === 410/,
  'expired browser subscriptions must be removed');
assert.match(edge, /Promise\.all\(subs\.map/,
  'all linked devices for a member must receive the push');

assert.match(migration, /ADD COLUMN IF NOT EXISTS member_id uuid/,
  'SQL53 must add member_id without dropping existing subscriptions');
assert.match(migration, /recipient_member_id uuid/,
  'delivery log must store the member UUID');
assert.match(migration, /idx_pz_push_subscriptions_court_member_id/,
  'SQL53 must index lookup by court and member');
assert.doesNotMatch(migration, /DROP TABLE|TRUNCATE|DELETE FROM/i,
  'SQL53 must preserve existing data');
assert.match(index, /17-push-notifications\.js\?v=20261225-private-push-member-id-01/,
  'index must bust stale browser cache for the new push linker');
console.log('PASS: private DM Push now routes by court_code + member_id, links guest/owner devices, keeps multi-device delivery, and preserves existing notification roles.');
