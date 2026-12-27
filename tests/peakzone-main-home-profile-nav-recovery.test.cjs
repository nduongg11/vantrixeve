const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const html = read('index.html');
const home = read('assets/js/vantri-home.js');
const lobby = read('assets/js/22-peakzone-lobby.js');
const lounge = read('assets/js/29-peakzone-lounge-home.js');
const chat = read('assets/js/30-vantri-chat-redesign.js');
const css = read('assets/css/vantri-mobile.css');

test('Home bridge switches the real PeakZone main application tab', () => {
  assert.match(html, /window\.PZSwitchMainTab\s*=\s*function\s*\(tab\)/);
  assert.match(html, /switchTab\(destination\)/);
  assert.match(home, /const targetTab = isGuestMain \? 'rooms' : 'dashboard'/);
  assert.match(home, /mainApp\.hidden = false/);
  assert.match(home, /shell\.hidden = true/);
  assert.match(home, /gSecLive/);
});

test('Home buttons in both lounge and chat route to the main interface', () => {
  assert.match(home, /data-vt-chat-nav="home"[\s\S]*?returnToMainInterface\(\)/);
  assert.match(lounge, /if \(tab === 'home'\)[\s\S]*?PZReturnToMainInterface/);
  assert.match(chat, /if \(key === 'home'\)[\s\S]*?PZReturnToMainInterface/);
});

test('Personal profile opens immediately without waiting for lobby restore', () => {
  assert.match(home, /function openMyProfile\(\)\s*\{/);
  assert.match(home, /const opened = openProfile\(profileMember\.id, profileMember, true\)/);
  assert.match(home, /PZLobbyOpen\(\)\)\.then\(/);
  assert.match(home, /chat-mobile-mode/);
  assert.match(home, /vt-profile-own/);
  assert.match(home, /data-vt-chat-nav="profile"[\s\S]*?openMyProfile\(\)/);
});

test('Personal profile dock is explicitly restored above historic hide rules', () => {
  assert.match(css, /html body\.vt-profile-open\.vt-profile-own #pzl #vtProfile\.vt-personal-profile-screen \.vt-personal-bottom-nav[\s\S]*?display:flex!important/);
  assert.match(css, /html body\.vt-profile-open\.vt-profile-own #pzl #vtProfile\.vt-personal-profile-screen/);
  assert.match(home, /document\.body\.classList\.toggle\('vt-profile-own', own\)/);
});

test('Lobby identity and all dependent assets are cache-busted in the same patch', () => {
  assert.match(lobby, /window\.PZGetCurrentLobbyMember\s*=/);
  assert.match(lobby, /window\.PZGetCurrentLobbyMembers\s*=/);
  for (const token of [
    '20261228-26-main-profile-recovery-04',
    '20261228-29-main-profile-recovery-04',
    '20261228-profile-identity-export-03',
    '20261228-main-home-profile-recovery-04'
  ]) assert.ok(html.includes(token), `missing asset cache-buster ${token}`);
});
