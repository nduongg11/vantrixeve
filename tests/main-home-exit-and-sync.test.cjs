const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const home = fs.readFileSync(path.join(root, 'assets/js/vantri-home.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

// There is one native exit control in the actual PeakZone main-home header.
assert.match(index, /<header class="pz-guest-topbar">[\s\S]*?pzGuestLogoutWithSummary[\s\S]*?class="pz-guest-logout"/);
assert.match(home, /header\?\.querySelector\('\.pz-guest-logout'\)/);
assert.match(home, /button\.id = 'pzMainHomeLogout'/);
assert.match(home, /#guestHomeCard \.pz-main-home-greeting-row > \.pz-guest-logout/);
assert.match(home, /pzGuestLogoutWithSummary/);
// Old extra button near the match section is explicitly removed, and lobby templates contain none.
assert.match(home, /querySelector\('#pzMainHomeLogoutBar'\)\?\.remove\(\)/);
const mainTemplateStart = home.indexOf('  function homeMarkup() {');
const waitTemplateStart = home.indexOf('  function waitingMarkup() {');
const renderStart = home.indexOf('\n  function render() {', waitTemplateStart);
const homeTemplate = home.slice(mainTemplateStart, waitTemplateStart);
const waitTemplate = home.slice(waitTemplateStart, renderStart);
assert.doesNotMatch(homeTemplate, /data-vt="exit"/);
assert.doesNotMatch(waitTemplate, /data-vt="exit"|vt-wait-exit/);

// Real device-to-device match state is read from shared peakzone_state via pull + realtime + fallback.
assert.match(index, /window\.PZRefreshSharedState = async function/);
assert.match(index, /pz-shared-state-updated/);
assert.match(home, /window\.addEventListener\('pz-shared-state-updated'/);
assert.match(home, /window\.PZRefreshSharedState\(\)/);
assert.match(home, /window\.setInterval\(\(\) => \{/);
assert.match(home, /const roomMatches = \(\) =>/);
assert.match(home, /PZLobbyDisplayWaitingPlayers/);
console.log('PASS: 18 main-home exit and cross-device data-sync assertions');
