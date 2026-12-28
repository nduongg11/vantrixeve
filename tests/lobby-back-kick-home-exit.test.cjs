const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const home = fs.readFileSync(path.join(root, 'assets/js/vantri-home.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'database/83_peakzone_owner_kick_lounge_member.sql'), 'utf8');

// Sảnh Trà Đá maintains an app history and restores a prior view instead of routing home.
assert.match(lobby, /const loungeNavigation = \{ stack: \[\], origin: null, restoring: false \}/);
assert.match(lobby, /function captureLoungeNavigationSnapshot\(kind\)/);
assert.match(lobby, /function restoreLoungeNavigationSnapshot\(snapshot\)/);
assert.match(lobby, /function goBackLounge\(fallback = 'list'\)/);
assert.match(lobby, /show\(t, options = \{\}\)\s*\{\s*if \(!options\.noHistory/);
assert.match(lobby, /else if \(d\.do === 'hide'\)\s*\{\s*goBackLounge\('list'\)/);
assert.match(lobby, /else if \(d\.chatExit !== undefined\)[\s\S]*?goBackLounge\('list'\)/);
assert.match(lobby, /else if \(d\.boardBack \|\| d\.boardMenu\) goBackLounge\('boardrooms'\)/);

// Owner-only kick control: not self, not the owner, and not while in a live match.
assert.match(lobby, /const canKick = !!me\?\.isOwnerLounge && !isSelf && !e\.is_owner/);
assert.match(lobby, /data-lobby-kick="\$\{h\(e\.id\)\}"/);
assert.match(lobby, /function kickLoungeMember\(code, memberId, button\)/);
assert.match(lobby, /queue_status\s*\|\| ''\) === 'in_match'/);
assert.match(lobby, /pz_lobby_owner_kick/);
assert.match(sql, /CREATE OR REPLACE FUNCTION public\.pz_lobby_owner_kick\(\s*p_owner text,\s*p_room text,\s*p_member uuid/s);
assert.match(sql, /public\.pz_owner_token_court\(p_owner\)/);
assert.match(sql, /jsonb_build_object\(v_phone,true\)/);
assert.match(sql, /queue_status='left'/);
assert.match(sql, /RETURN jsonb_build_object\(\s*'status','in_match'/s);

// Main-home exit is moved into the greeting row and remains the session-summary exit.
assert.match(home, /\.pz-main-home-greeting-row/);
assert.match(home, /const welcome = box\.querySelector\('\.pz-guest-welcome'\)/);
assert.match(home, /row\.append\(button\)/);
assert.match(home, /button\.id = 'pzMainHomeLogout'/);
assert.match(home, /background:linear-gradient\(120deg,#be123c,#e11d48\)/);
assert.match(home, /env\(safe-area-inset-top,0px\)/);
assert.match(home, /pzGuestLogoutWithSummary/);
assert.match(index, /vantri-home\.js\?v=20261228-mainhome-greeting-exit-safearea-back-kick-02/);
assert.match(index, /22-peakzone-lobby\.js\?v=20261228-lounge-history-kick-ownerhub-84/);
// New lounge DOM is initially hidden so the origin is captured before join()
// invokes enter() and reveals the lounge. Owner dashboard is restorable too.
assert.match(lobby, /const el = document\.createElement\('div'\); el\.id = 'pzl'; el\.hidden = true;/);
const openLobbyStart = lobby.indexOf('async function openLobby() {');
const openLobbyEnd = lobby.indexOf('window.PZLobbyOpen = openLobby;', openLobbyStart);
const openLobbyBody = lobby.slice(openLobbyStart, openLobbyEnd);
const guestOpenBody = openLobbyBody.slice(openLobbyBody.indexOf("if (session?.role !== 'guest')"));
assert.ok(guestOpenBody.indexOf('build()') < guestOpenBody.indexOf('captureLoungeOriginIfNeeded()'));
assert.ok(guestOpenBody.indexOf('captureLoungeOriginIfNeeded()') < guestOpenBody.indexOf('await join()'));
assert.match(lobby, /ownerHubOpen: !!\(ownerHubOpen && session\?\.role === 'admin'\)/);
assert.match(lobby, /if \(snapshot\.ownerHubOpen && session\?\.role === 'admin'\)[\s\S]*?renderOwnerLobbyDashboard\(\)/);
console.log('PASS: lounge back history, entry origin, owner dashboard restore, kick permissions and main-home safe-area exit checks');
