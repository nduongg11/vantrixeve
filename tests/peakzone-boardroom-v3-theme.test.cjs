const fs = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const home = fs.readFileSync(path.join(root, 'assets/js/29-peakzone-lounge-home.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

test('games hub follows the Vân Trì navy and orange reference', () => {
  assert.match(lobby, /class="pz-board-page-header"/);
  assert.match(lobby, /src="\/assets\/images\/vantri-games-hero\.webp"/);
  assert.match(lobby, /data-board-open="chess"/);
  assert.match(lobby, /data-board-open="xiangqi"/);
  assert.match(lobby, /class="pz-board-game-card chess"/);
  assert.match(lobby, /class="pz-board-game-card xiangqi"/);
  for (const asset of ['vantri-games-hero.webp','vantri-chess-card-art.webp','vantri-xiangqi-card-art.webp']) {
    assert.ok(fs.existsSync(path.join(root, 'assets/images', asset)), `${asset} exists`);
  }
});

test('chess and xiangqi entry screens share the navy/blue/orange theme', () => {
  assert.match(lobby, /pzl-game-page-focus/);
  assert.match(lobby, /pz-game-select-banner/);
  assert.match(lobby, /pz-opponent-section/);
  assert.match(lobby, /data-invite=/);
  assert.match(lobby, /pz-board-frame/);
});

test('game bottom navigation stays accessible and routes home/lobby correctly', () => {
  assert.match(lobby, /document\.body\.classList\.toggle\('pz-board-ui', isBoardUi\)/);
  assert.match(lobby, /body\.pz-board-ui #pzHomeBottomNav,[\s\S]*?body\.pz-board-ui #pzMobileDock,[\s\S]*?display:none!important/);
  assert.match(home, /if \(pzl\) pzl\.hidden = true/);
  assert.match(home, /pzlTab-list/);
  assert.match(home, /window\.PZOpenGamesHub\?\.\(\)/, 'games navigation opens the dedicated hub directly');
  assert.match(index, /games=20261228-games-nav-fix-02/);
});
