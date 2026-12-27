const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const lobby = read('assets/js/22-peakzone-lobby.js');
const index = read('index.html');

const header = lobby.match(/el\.innerHTML\s*=\s*`<header[\s\S]*?<\/header>/)?.[0] || '';
assert.match(header, /class="pzl-home-return"\s+data-do="home"/, 'Sảnh header must expose a dedicated go-home action');
assert.match(header, /aria-label="Về giao diện chính"/, 'Go-home control must have an accessible label');
assert.match(header, /<svg[\s\S]*?<path d="m3 10 9-7 9 7M5\.5 9v11h13V9M9\.5 20v-6h5v6"\/>/, 'Go-home control must use the shared SVG-style home icon');
assert.match(header, /<span>Trang chủ<\/span>/, 'Go-home action must be visibly labelled Trang chủ');

const handler = lobby.match(/\/\/ Home navigation only:[\s\S]*?else if \(d\.do === 'home' \|\| d\.do === 'hide'\) \{[^}]*\}/)?.[0] || '';
assert.match(handler, /d\.do === 'home' \|\| d\.do === 'hide'/, 'Go-home action must be handled separately');
assert.match(handler, /el\.hidden = true;\s*syncChatFabVisibility\(\)/, 'Go-home action must only hide the overlay and refresh launcher visibility');
assert.doesNotMatch(handler, /\bleave\(\)|\bdrop\(|requestLobbyLeave|clearPersistentGuestSession|\blogout\(/, 'Go-home action must not leave the room or clear the member session');

const openLobby = lobby.match(/async function openLobby\(\)\s*\{[\s\S]*?\n  \}/)?.[0] || '';
assert.match(openLobby, /if \(!me\) \{ blockedSession = ''; await join\(\); \}/, 'Opening the lobby should only join when no in-memory membership exists');
assert.match(openLobby, /if \(me && \$\('pzl'\)\) \{ \$\('pzl'\)\.hidden = false;/, 'Reopening the lobby must reveal the same existing membership');

const heartbeat = lobby.match(/setInterval\(async \(\) => \{[\s\S]*?\n  \}, 1500\)/)?.[0] || '';
assert.match(heartbeat, /if \(session\?\.role === 'guest'\) \{ if \(!me \|\| n % 3 === 0\) await guestTick\(\); \}/, 'Guest heartbeat must keep pinging while the lobby overlay is hidden');
assert.doesNotMatch(heartbeat, /\$\('pzl'\)\.hidden/, 'Heartbeat must not be conditional on lobby overlay visibility');
assert.match(index, /homeReturn=20261227-main-screen-01/, 'Lobby script cache must be invalidated for the updated header control');

console.log('PASS: Sảnh Trà Đá Trang chủ action only hides the overlay; room membership, queue readiness, guest session, Realtime channels and heartbeat remain intact.');
