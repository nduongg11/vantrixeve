const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const boards = fs.readFileSync(path.join(root, 'assets/js/23-peakzone-public-boardrooms.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'manifest.json'), 'utf8'));

test('public board room uses focused layout and hides main lobby chrome', () => {
  assert.match(boards, /pzl-public-boardroom-focus/);
  assert.match(boards, /\.pzb-room-focus/);
  assert.match(boards, /data-act="back"/);
  assert.doesNotMatch(boards.match(/function renderRoom\(room\)[\s\S]*?function statusLabel/)[0], /data-act=\"leave\"/);
});

test('private live game toggles focused layout only while a game is active', () => {
  assert.match(lobby, /pzl-private-game-focus/);
  assert.match(lobby, /activeBoardGame = !!\(\(tab === 'chess' \|\| tab === 'xiangqi'\) && game && game.kind === tab\)/);
});

test('chess pawns render with a smaller dedicated class', () => {
  assert.match(boards, /piece\.toLowerCase\(\)==='p'\?'pawn':''/);
  assert.match(lobby, /p\.toLowerCase\(\) === 'p' \? 'pawn' : ''/);
  assert.match(boards, /i\.pawn/);
  assert.match(lobby, /i\.pawn/);
});

test('white chess pieces are opaque white with dark contour', () => {
  assert.match(boards, /i\.w\{color:#fff!important;opacity:1!important/);
  assert.match(lobby, /i\.w\{color:#fff!important;opacity:1!important/);
});

test('xiangqi discs are opaque and have stronger contrast', () => {
  assert.match(boards, /\.pzb-xq-point>i\{opacity:1!important/);
  assert.match(lobby, /pz-xiangqi-lines button\.pz-xq-point i\{opacity:1!important/);
});

test('room and app branding use the Vân Trì logo asset', () => {
  assert.match(boards, /peakzone-v3-transparent-192\.png/);
  assert.match(lobby, /peakzone-v3-transparent-192\.png/);
  assert.ok(manifest.icons.some(icon => icon.src.includes('peakzone-v3-transparent-512.png')));
  assert.match(index, /22-peakzone-lobby\.js\?v=20261226-final-requests-03[^"']*ui=20261226-final-requests-03/);
  assert.match(index, /23-peakzone-public-boardrooms\.js\?v=20261225-mobile-board-parity-05[^"']*ui=20261225-chess-room-focus-01/);
});
