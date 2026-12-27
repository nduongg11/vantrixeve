const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const lobby = read('assets/js/22-peakzone-lobby.js');
const rootMirror = read('22-peakzone-lobby.js');
const nestedMirror = read('assets/js/assets/js/22-peakzone-lobby.js');
const html = read('index.html');
const home = read('assets/js/vantri-home.js');
const mobile = read('assets/css/vantri-mobile.css');

assert.equal(rootMirror, lobby, 'root lobby source mirror must match');
assert.equal(nestedMirror, lobby, 'nested lobby source mirror must match');
assert.equal((lobby.match(/id="pzlStart"/g) || []).length, 1, 'there must be exactly one real start/pause/resume button');
assert.match(lobby, /<div id="pzlLobbyStatus">[\s\S]*?<button type="button" id="pzlStart" data-do="start" class="start">🎾 BẮT ĐẦU XÉ VÉ<\/button>/, 'the real server-backed start button must remain in the lobby status dock');
assert.match(lobby, /rpc\('pz_lobby_ready', \{ p_token: me\.token, p_ready: on \}\)/, 'start/pause must continue to use the existing server RPC');
assert.match(home, /let actionBusy = false/, 'the redesigned home CTA must guard repeated taps');
assert.match(home, /window\.PZLobbySetReady\(!status\.ready\)/, 'the redesigned home CTA must call the existing Lobby action');
assert.match(mobile, /env\(safe-area-inset-bottom,0px\)/, 'the mobile navigation must respect the device safe area');
assert.match(mobile, /prefers-reduced-motion:reduce/, 'reduced-motion settings must be respected');
assert.match(mobile, /max-width:767px/, 'mobile-specific layout rules must exist');
assert.match(html, /vantri-mobile\.css\?v=20261227-19/, 'the responsive lobby stylesheet must be loaded');

console.log('PASS: active mobile waiting-room layout, single real ready button, existing ready RPC, loading guard, safe area and responsive rules.');
