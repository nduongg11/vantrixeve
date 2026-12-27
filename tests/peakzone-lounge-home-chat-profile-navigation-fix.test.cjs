const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const chat = read('assets/js/30-vantri-chat-redesign.js');
const home = read('assets/js/vantri-home.js');
const lounge = read('assets/js/29-peakzone-lounge-home.js');
const index = read('index.html');

test('Phòng Chat Home returns directly to the real main PeakZone interface', () => {
  const branch = chat.match(/if \(key === 'home'\) \{[\s\S]*?\n    \}/)?.[0] || '';
  assert.ok(branch, 'Home route branch exists');
  assert.match(branch, /window\.PZReturnToMainInterface\(\)/);
  assert.ok(branch.indexOf('PZReturnToMainInterface') < branch.indexOf("click('#vtNav [data-nav=\"home\"]')"),
    'must not prefer the legacy lounge-only Home click');
  assert.match(home, /if \(key === 'main-interface' \|\| key === 'home'\) \{ returnToMainInterface\(\); \}/);
});

test('Phòng Chat Cá nhân opens the actual current-user profile, not the guest statistics section', () => {
  const branch = chat.match(/if \(key === 'profile'\) \{[\s\S]*?\n    \}/)?.[0] || '';
  assert.ok(branch, 'profile route branch exists');
  assert.match(branch, /window\.VTOpenMyProfile\(\)/);
  assert.doesNotMatch(branch, /scrollGuestSection\?\.\('gSecProfile'\)/);
  assert.match(home, /async function openMyProfile\(\)[\s\S]*?openProfile\(me\.id, me\)/);
  assert.match(home, /window\.VTOpenMyProfile = openMyProfile/);
  assert.match(home, /if \(destination === 'home'\) return returnToMainInterface\(\)/);
  assert.match(lounge, /data-home-profile[\s\S]*?VTOpenMyProfile\(\)/, 'header avatar must open the personal profile');
  assert.match(lounge, /if \(tab === 'me'\)[\s\S]*?VTOpenMyProfile\(\)/, 'lounge Personal tab must open the personal profile');
});

test('profile dock remains visible while the underlying chat dock is suppressed', () => {
  assert.match(chat, /body\.vt-profile-open #pzl>\.vt-chat-bottom-nav\{display:none!important/);
  assert.match(chat, /body\.vt-profile-open #pzl #vtProfile \.vt-personal-bottom-nav\{display:flex!important/);
  assert.match(index, /vantri-home\.js\?v=20261228-26[^"']*navfix=20261228-profile-home-01/);
  assert.match(index, /30-vantri-chat-redesign\.js\?v=20261228-chat-icons-04&navfix=20261228-main-profile-route-01/);
  assert.match(index, /29-peakzone-lounge-home\.js\?v=20261228-main-return-avatar-fill-04&profile-nav=20261228-personal-profile-route-01/);
});
