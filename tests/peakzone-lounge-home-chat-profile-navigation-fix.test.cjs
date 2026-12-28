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
  assert.ok(!branch.includes("click('#vtNav") && branch.indexOf('PZReturnToMainInterface') < branch.indexOf('PZSwitchMainTab'),
    'must not prefer the legacy lounge-only Home click');
  assert.match(home, /if \(key === 'main-interface' \|\| key === 'home'\) \{ returnToMainInterface\(\); \}/);
});

test('Phòng Chat Cá nhân opens the actual current-user profile, not the guest statistics section', () => {
  const branch = chat.match(/if \(key === 'profile'\) \{[\s\S]*?\n    \}/)?.[0] || '';
  assert.ok(branch, 'profile route branch exists');
  assert.match(branch, /window\.VTOpenMyProfile\(\)/);
  assert.doesNotMatch(branch, /scrollGuestSection\?\.\('gSecProfile'\)/);
  assert.match(home,/function openMyProfile\(\)[\s\S]*?openProfile\(profileMember.id, profileMember, true\)/);
  assert.match(home, /window\.VTOpenMyProfile = openMyProfile/);
  assert.match(home,/destination === 'home'\) return returnToLoungeHome\(\)/);
  assert.match(lounge, /data-home-profile[\s\S]*?VTOpenMyProfile\(\)/, 'header avatar must open the personal profile');
  assert.match(lounge, /if \(tab === 'me'\)[\s\S]*?VTOpenMyProfile\(\)/, 'lounge Personal tab must open the personal profile');
});

test('profile dock remains visible while the underlying chat dock is suppressed', () => {
  assert.match(chat,/body\.vt-profile-open\.vt-profile-own #pzl>\.vt-chat-bottom-nav\{display:none!important/);
  assert.match(chat,/body\.vt-profile-open\.vt-profile-own #pzl #vtProfile \.vt-personal-bottom-nav\{[^}]*display:flex!important/);
require('./assets.js').asset('vantri-home.js');
require('./assets.js').asset('30-vantri-chat-redesign.js');
require('./assets.js').asset('29-peakzone-lounge-home.js');
});
