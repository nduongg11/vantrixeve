const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const lobby = read('assets/js/22-peakzone-lobby.js');
const lounge = read('assets/js/29-peakzone-lounge-home.js');
const premiumHome = read('assets/js/vantri-home.js');
const index = read('index.html');

test('both Sảnh Trà Đá game buttons open the isolated games hub directly', () => {
  assert.match(lobby, /window\.PZOpenGamesHub = function \(\)[\s\S]*?show\('boardrooms'\)/);
  assert.match(lobby, /#vtNav \[data-nav="game"\], #pzHomeBottomNav \[data-home-tab="games"\]/);
  assert.match(lobby, /if \(d\.tab === 'boardrooms'\) \{ window\.PZOpenGamesHub\?\.\(\); return; \}/);
  assert.match(premiumHome, /if \(key==='game'\) \{ window\.PZOpenGamesHub\?\.\(\); return; \}/);
  assert.match(lounge, /if \(tab === 'games'\)[\s\S]*?window\.PZOpenGamesHub\?\.\(\)/);
});

test('opening games isolates Sảnh and legacy main homepage, while closing restores normal navigation', () => {
  assert.match(lobby, /body\.pz-games-overlay-open #pzl\{position:fixed!important;inset:0!important;z-index:10050!important/);
  assert.match(lobby, /body\.pz-games-overlay-open #mainApp\{visibility:hidden!important;pointer-events:none!important\}/);
  assert.match(lobby, /document\.body\.classList\.add\('pz-board-ui', 'pz-games-overlay-open'\)/);
  assert.match(lobby, /document\.body\.classList\.remove\('pz-board-ui', 'pz-games-overlay-open'\)/);
  assert.match(lobby, /show\('list'\);[\s\S]*?document\.body\.classList\.remove\('pz-board-ui', 'pz-games-overlay-open'\)/);
});

test('Sảnh Trà Đá has an explicit, separate return button to the legacy main homepage', () => {
  assert.match(premiumHome, /window\.PZReturnToMainInterface = returnToMainInterface/);
  assert.match(premiumHome, /data-vt="main-interface" aria-label="Về giao diện trang chủ chính"/);
  assert.ok(premiumHome.includes("if (key === 'main-interface' || key === 'home') { returnToMainInterface(); }"));
  assert.match(lounge, /data-home-main aria-label="Về giao diện trang chủ chính"/);
  assert.match(lounge, /window\.PZReturnToMainInterface\(\)/);
require('./assets.js').asset('vantri-home.js');
  assert.match(premiumHome,/const isGuestMain = document\.body\.classList\.contains\('pz-guest-mode'\)\s*\|\| window\.session\?\.role === 'guest'/);
  assert.match(premiumHome,/if \(isGuestMain\)\s*\{\s*activatePeakZoneMainHome\(\)/);
  assert.ok(premiumHome.includes("const targetTab = isGuestMain ? 'rooms' : 'dashboard'"));
});


test('lounge and waiting-room avatars remain circular and their photos fill the avatar frame', () => {
  assert.match(lounge, /\.pz-home-avatar \{[^}]*aspect-ratio:1 \/ 1;[^}]*border-radius:50%/);
  assert.match(lounge, /\.pz-home-avatar img \{[^}]*width:100% !important;[^}]*height:100% !important;[^}]*object-fit:cover/);
  assert.match(lounge, /\.pz-home-user-avatar img \{[^}]*width:100% !important;[^}]*height:100% !important;[^}]*border-radius:50%/);
  const mobileCss = read('assets/css/vantri-mobile.css');
  assert.match(mobileCss, /#pzl #vtHome \.vt-avatar > img,[\s\S]*?width:100% !important;[\s\S]*?height:100% !important;[\s\S]*?object-fit:cover/);
  assert.match(mobileCss, /#pzl #vtProfile \.vt-personal-avatar > img/);
});
