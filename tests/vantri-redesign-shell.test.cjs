const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const home = read('assets/js/vantri-home.js');
const community = read('assets/js/25-peakzone-community.js');
const mobileCss = read('assets/css/vantri-mobile.css');
const skinCss = read('assets/css/vantri-skin.css');
const index = read('index.html');
const night = read('assets/js/24-peakzone-night-cutoff.js');
const edgeCommunity = read('supabase/functions/pz-community/index.ts');


test('Home reads the existing lexical app state and does not invent a replacement state', () => {
  assert.match(home, /typeof state !== 'undefined' && state && typeof state === 'object'/);
  assert.doesNotMatch(home, /window\.state/);
  assert.match(home, /typeof saveState === 'function'/);
  assert.match(home, /typeof courtsOfRoom === 'function'/);
  assert.match(home, /jpeg\|png\|webp/);
});

test('Ticket action delegates to the existing backend-confirmed lobby operation', () => {
  assert.match(home, /window\.PZLobbyGuestStatus\?\./);
  assert.match(home, /window\.PZLobbySetReady\(!status\.ready\)/);
  assert.match(home, /result !== true/);
  assert.match(home, /actionBusy/);
  assert.match(home, /aria-busy=/);
  assert.match(mobileCss, /\.vt-action-inline\{display:none!important\}/);
  assert.match(mobileCss, /\.vt-action-dock\{position:fixed/);
});

test('The home feed preview is based only on the existing community bootstrap data', () => {
  assert.match(community, /async function warmHome\(force = false\)/);
  assert.match(community, /api\('bootstrap', \{ limit: 6 \}\)/);
  assert.match(community, /function homePreview\(\)[\s\S]*state\.posts\.slice\(0, 1\)/);
  assert.match(community, /window\.PZCommunityHomePreview = homePreview/);
  assert.doesNotMatch(community, /mockPosts|fakePosts|demoPosts/i);
  assert.match(community, /const face = `\<button[\s\S]*?author\.avatar_url \? `<img/);
  assert.doesNotMatch(community, /class="vt-feed-avatar"[^`]*\$\{avatar\(/);
});

test('Community health build matches the deployed source version', () => {
  const match = community.match(/const COMMUNITY_BUILD = '([^']+)'/);
  assert.ok(match, 'frontend COMMUNITY_BUILD exists');
  assert.ok(edgeCommunity.includes(match[1]), 'Edge Function source contains the same build version');
});

test('Profile and member-search overlay styles target the actual sibling overlay node', () => {
  assert.match(home, /dialog\.id = 'vtProfile'/);
  assert.match(home, /\$\('pzl'\)\?\.append\(dialog\)/);
  assert.match(mobileCss, /#pzl #vtProfile\.vt-profile-screen/);
  assert.match(mobileCss, /#pzl #vtProfile\.vt-members-screen/);
  assert.doesNotMatch(mobileCss, /#pzl #vtHome \.vt-profile-screen/);
  assert.doesNotMatch(mobileCss, /#pzl #vtHome \.vt-members-screen/);
});

test('Primary navigation has five required slots and no dedicated Community tab', () => {
  assert.match(home, /\['home','home','Trang chủ'\],\['wait','users','Phòng chờ'\],\['new','plus','Tạo mới'\],\['game','gamepad','Trò chơi'\],\['me','user','Cá nhân'\]/);
  assert.match(home, /key==='new'.*PZOpenCommunity/s);
  assert.doesNotMatch(home, /\['community'\s*,/);
});

test('Responsive breakpoints, safe areas and reduced-motion support are present', () => {
  for (const query of ['max-width:767px', 'min-width:768px', 'min-width:1024px', 'min-width:1600px']) {
    assert.ok(mobileCss.includes(query), `missing ${query}`);
  }
  assert.match(mobileCss, /env\(safe-area-inset-bottom/);
  assert.match(mobileCss, /prefers-reduced-motion:reduce/);
  assert.match(skinCss, /prefers-reduced-motion:reduce/);
  assert.match(index, /vantri-mobile\.css\?v=20261227-/);
});

test('All three legacy lobby bundles remain byte-identical', () => {
  const files = [
    'assets/js/22-peakzone-lobby.js',
    '22-peakzone-lobby.js',
    'assets/js/assets/js/22-peakzone-lobby.js'
  ];
  const hashes = files.map(file => require('node:crypto').createHash('sha256').update(read(file)).digest('hex'));
  assert.equal(new Set(hashes).size, 1);
});

test('21:00 / 00:00 rules remain on the existing Vietnam-time controller', () => {
  assert.match(night, /Asia\/Ho_Chi_Minh/);
  assert.match(night, /h >= 21/);
  assert.match(night, /pz_lobby_set_social_mode/);
  assert.match(night, /không kèm migration định nghĩa RPC này/);
  assert.doesNotMatch(night, /database\/37_peakzone_new_xeve_day\.sql/);
  assert.match(night, /Sau 21:00 chỉ khóa điểm danh, xé vé và gọi đồ[\s\S]*mở ngày mới từ 00:00 đến trước 21:00/);
});


test('Homepage waits for the authenticated lobby shell created after DOMContentLoaded', () => {
  assert.match(home, /function bootWhenLobbyExists\(\)/);
  assert.match(home, /new MutationObserver\(/);
  assert.match(home, /shellObserver\.observe\(document\.documentElement/);
  assert.match(home, /window\.addEventListener\('pz-lobby-ready', onLobbyReady\)/);
  assert.match(home, /let mountedShell = null/);
});

test('Homepage follows the supplied home layout without an extra quick-link row', () => {
  assert.match(home, /vt-checkin-banner/);
  assert.match(home, /vt-queue-panel/);
  assert.match(home, /vt-court-grid/);
  assert.match(home, /vt-feed-panel/);
  assert.match(home, /vt-online-panel/);
  assert.doesNotMatch(home, /class=\"vt-quick-links\"/);
  assert.match(mobileCss, /@media\(min-width:1024px\)[\s\S]*#pzl #vtHome\{display:block!important/);
});
