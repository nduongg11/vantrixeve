const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const home = read('assets/js/vantri-home.js');
const css = read('assets/css/vantri-mobile.css');
const community = read('assets/js/25-peakzone-community.js');
const edge = read('supabase/functions/pz-community/index.ts');
const index = read('index.html');

test('Homepage exposes a working chat entry without adding a sixth bottom-navigation tab', () => {
  assert.match(home, /data-vt="chat"[^>]*aria-label="Phòng Chat Vân Trì"/);
  assert.match(home, /key === 'chat' \|\| key === 'video'|key === 'chat'/);
  assert.ok(home.includes("['home','home','Trang chủ'],['wait','users','Phòng chờ'],['new','plus','Tạo mới'],['game','gamepad','Trò chơi'],['me','user','Cá nhân']"));
});

test('Mobile Home places community feed and online members side by side using real data containers', () => {
  assert.match(css, /grid-template-areas:"queue queue" "matches matches" "feed online" "room room"/);
  assert.match(home, /vt-panel vt-feed-panel/);
  assert.match(home, /vt-panel vt-online-panel/);
  assert.match(home,/online\.slice\(0,5\)\.map[\s\S]*?data-vt=\"members\"/);
});

test('Community search calls the authenticated Edge Function and does not search only a local preview', () => {
  assert.match(community, /api\('search_posts', \{ query, limit:20 \}\)/);
  assert.match(community, /data-pzc-search/);
  assert.match(community, /addEventListener\('input', onRootInput\)/);
  assert.match(edge, /if \(action === 'search_posts'\)/);
  assert.match(edge, /\.eq\('court_code', courtCode\)\.eq\('is_deleted', false\)/);
  assert.match(edge, /\.ilike\('content'/);
  assert.match(edge, /pz_community_feed_stats/);
});

test('Community build version is synchronized between frontend and Edge Function', () => {
  const m = community.match(/const COMMUNITY_BUILD = '([^']+)'/);
  assert.ok(m);
  assert.ok(edge.includes(m[1]));
});

test('Static assets retain cache-busting URLs', () => {
  assert.match(index, /vantri-home\.js\?v=/);
  assert.match(index, /25-peakzone-community\.js\?v=/);
});
