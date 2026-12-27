const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const lobby = read('assets/js/22-peakzone-lobby.js');
const rootMirror = read('22-peakzone-lobby.js');
const nestedMirror = read('assets/js/assets/js/22-peakzone-lobby.js');
const html = read('index.html');

assert.equal(rootMirror, lobby, 'root lobby source mirror must match');
assert.equal(nestedMirror, lobby, 'nested lobby source mirror must match');
assert.equal((lobby.match(/id="pzlStart"/g) || []).length, 1, 'there must be exactly one real start/pause/resume button');
assert.match(lobby, /<div id="pzlActionDock"[\s\S]*?<button type="button" id="pzlStart" data-do="start" class="start">🎾 BẮT ĐẦU XÉ VÉ<\/button>[\s\S]*?<\/div>\s*<nav aria-label="Điều hướng Sảnh Trà Đá">/, 'the existing action must sit in a sticky dock directly above the bottom navigation');
assert.match(lobby, /rpc\('pz_lobby_ready', \{ p_token: me\.token, p_ready: on \}\)/, 'start/pause must continue to use the existing server RPC');
assert.match(lobby, /let readyActionBusy = false/ , 'repeated taps must be guarded while the request is pending');
assert.match(lobby, /start\.disabled = readyActionBusy \|\| ownerLounge \|\| socialMode \|\| attendanceBlocked/, 'the action control must disable while a request is pending');
assert.match(lobby, /classList\.toggle\('pzl-list-mode', t === 'list'\)/, 'the action dock must only be visible on the lounge list tab');
assert.match(lobby, /env\(safe-area-inset-bottom,0px\)/, 'the bottom navigation must respect the device safe area');
assert.match(lobby, /prefers-reduced-motion:reduce/, 'reduced-motion settings must be respected');
assert.match(lobby, /max-width:640px/, 'mobile-specific layout rules must exist');
assert.match(html, /mobile=20261227-sticky-ticket-action-01/, 'the browser must receive the redesigned lobby bundle');

console.log('PASS: mobile-first lounge layout, one sticky action button, existing ready RPC, loading guard, safe area and source mirrors.');
