const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const api = require('../assets/js/peakzone-dupr-display.js');
const root = path.resolve(__dirname, '..');

test('detects singles and doubles from match type and team size', () => {
  assert.equal(api.matchMode({ matchType: 'MS', teamA: ['a'], teamB: ['b'] }), 'singles');
  assert.equal(api.matchMode({ matchType: 'OPEN', teamA: ['a', 'b'], teamB: ['c', 'd'] }), 'doubles');
  assert.equal(api.matchMode({ teamA: ['a'], teamB: ['b'] }), 'singles');
  assert.equal(api.matchMode({ teamA: ['a', 'b'], teamB: ['c', 'd'] }), 'doubles');
});

test('displays the matching DUPR next to each name without crossing singles and doubles', () => {
  const player = { id: 'p1', name: 'Lan', duprSingles: 3.125, duprDoubles: 3.625, dupr: 3.625 };
  const singles = api.playerNameHtml(player, { matchType: 'S', teamA: ['p1'], teamB: ['p2'] });
  const doubles = api.playerNameHtml(player, { matchType: 'OD', teamA: ['p1', 'p2'], teamB: ['p3', 'p4'] });
  assert.match(singles, /Lan/);
  assert.match(singles, /ĐƠN/);
  assert.match(singles, /3\.125/);
  assert.doesNotMatch(singles, /3\.625/);
  assert.match(doubles, /ĐÔI/);
  assert.match(doubles, /3\.625/);
  assert.doesNotMatch(doubles, /3\.125/);
});

test('does not use the legacy doubles rating as a singles rating', () => {
  const player = { id: 'p1', name: 'Minh', dupr: 3.45 };
  const html = api.playerNameHtml(player, 'singles');
  assert.match(html, /ĐƠN/);
  assert.match(html, /2\.000/);
  assert.match(html, /Điểm nền 2\.000/);
  assert.doesNotMatch(html, /3\.450/);
});

test('shows both separate ratings for waiting queue/player directory', () => {
  const player = { id: 'p1', name: 'Hoa', duprSingles: 2.875, duprDoubles: 3.25 };
  const html = api.playerNameHtml(player, 'both');
  assert.match(html, /ĐƠN/);
  assert.match(html, /2\.875/);
  assert.match(html, /ĐÔI/);
  assert.match(html, /3\.250/);
});

test('escapes player names and builds safe team name markup', () => {
  const html = api.teamNameHtml(['p1', 'p2'], [
    { id: 'p1', name: '<script>alert(1)</script>', duprSingles: 3.1 },
    { id: 'p2', name: 'Bình', duprSingles: 3.2 }
  ], { matchType: 'S', teamA: ['p1'], teamB: ['p2'] });
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.match(html, /DUPR/);
});

test('loads the display helper before the lobby and adds DUPR to live match views', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const displayAt = html.indexOf('/assets/js/peakzone-dupr-display.js');
  const lobbyAt = html.indexOf('/assets/js/22-peakzone-lobby.js');
  assert.ok(displayAt >= 0 && lobbyAt > displayAt, 'display helper must load before the lobby');
  assert.match(html, /duprTeamNameHtml\(m\.teamA, m\)/);
  assert.match(html, /teamName\(m\.teamA, m\)/);
  assert.match(html, /duprOptionLabel\(p, currentMode\)/);
  const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
  assert.match(lobby, /PZDuprPlayerNameHtml\(p, 'both'\)/);
});
