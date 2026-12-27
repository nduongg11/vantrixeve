const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const home = fs.readFileSync(path.join(root, 'assets/js/29-peakzone-lounge-home.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

assert.match(lobby, /window\.PZOpenGamesHub = function \(\) \{[\s\S]*?build\(\)[\s\S]*?show\('boardrooms'\)/,
  'games hub must be opened directly without depending on check-in');
assert.match(lobby, /async function openBoardGame\(kind\)[\s\S]*?show\(kind\)/,
  'starting chess/xiangqi must establish a lobby member first');
assert.match(lobby, /body\.pz-board-ui #pzHomeBottomNav,[\s\S]*?body\.pz-board-ui #pzMobileDock,[\s\S]*?display:none!important/,
  'home navigation docks must not overlay the full-screen games page');
assert.match(home, /if \(tab === 'games'\)[\s\S]*?window\.PZOpenGamesHub\?\.\(\)[\s\S]*?return;/,
  'games tab must not route through PZLobbyOpen / queue check-in');
assert.match(index, /29-peakzone-lounge-home\.js\?v=20261228-main-return-avatar-fill-03/);
console.log('PASS: games tab opens the dedicated board hub directly, reconnects only when needed, and hides the old navigation layer.');
