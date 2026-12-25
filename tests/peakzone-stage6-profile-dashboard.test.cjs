const test = require('node:test');
const assert = require('node:assert/strict');
const api = require('../assets/js/28-peakzone-dupr-profile-dashboard.js');

test('normalizes singles and doubles formats', () => {
  assert.equal(api.normalizeMode('MS'), 'singles');
  assert.equal(api.normalizeMode('', 'WS'), 'singles');
  assert.equal(api.normalizeMode('XD'), 'doubles');
  assert.equal(api.normalizeMode('', 'OPEN'), 'doubles');
  assert.equal(api.normalizeMode('unknown'), 'unknown');
});

test('keeps singles and doubles ratings independent', () => {
  const player = { duprSingles: 2.875, duprDoubles: 3.125, dupr: 3.125 };
  assert.equal(api.playerRating(player, 'singles'), 2.875);
  assert.equal(api.playerRating(player, 'doubles'), 3.125);
  assert.equal(api.playerRating({ dupr: 3.2 }, 'singles'), 2.0);
  assert.equal(api.playerRating({ dupr: null }, 'doubles'), 2.0);
});

test('filters match history by format and preserves outcomes/deltas', () => {
  const logs = [
    { id:'m1', kind:'match', winIds:['p1'], loseIds:['p2'], winNames:['A'], loseNames:['B'], matchType:'S', duprMode:'singles', duprDeltas:{p1:0.021}, score:{a:11,b:7}, ts:1000 },
    { id:'m2', kind:'match', winIds:['p2'], loseIds:['p1'], winNames:['B'], loseNames:['A'], matchType:'MD', duprMode:'doubles', duprDeltas:{p1:-0.014}, score:{a:11,b:8}, ts:2000 },
    { id:'m3', kind:'match', winIds:['p1'], loseIds:['p3'], undone:true, duprMode:'singles' }
  ];
  const players = [{id:'p1',name:'A'},{id:'p2',name:'B'}];
  const all = api.buildMatchHistory('p1', logs, players, 'all');
  assert.equal(all.length, 2);
  assert.equal(all[0].mode, 'doubles');
  assert.equal(all[0].delta, -0.014);
  assert.equal(api.buildMatchHistory('p1', logs, players, 'singles').length, 1);
  assert.equal(api.buildMatchHistory('p1', logs, players, 'doubles').length, 1);
});

test('builds exact per-mode timeline from player history', () => {
  const player = { duprSingles: 2.9, duprHistory: [
    {matchId:'m1',mode:'singles',playedAt:'2026-12-01T00:00:00Z',ratingBefore:2.85,ratingAfter:2.87,delta:0.02},
    {matchId:'m2',mode:'doubles',playedAt:'2026-12-02T00:00:00Z',ratingBefore:3.0,ratingAfter:3.01,delta:0.01},
    {matchId:'m3',mode:'singles',playedAt:'2026-12-03T00:00:00Z',ratingBefore:2.87,ratingAfter:2.9,delta:0.03}
  ]};
  const timeline = api.buildRatingTimeline(player, 'p1', [], 'singles');
  assert.equal(timeline.length, 2);
  assert.deepEqual(timeline.map(x => x.value), [2.87, 2.9]);
});

test('reconstructs synchronized timeline from match logs without fake deltas', () => {
  const player = { duprDoubles: 3.006 };
  const logs = [
    {id:'m1',kind:'match',winIds:['p1'],loseIds:['p2'],duprMode:'doubles',duprDeltas:{p1:0.004},ts:1000},
    {id:'m2',kind:'match',winIds:['p2'],loseIds:['p1'],duprMode:'doubles',duprDeltas:{p1:-0.008},ts:2000},
    {id:'m3',kind:'match',winIds:['p1'],loseIds:['p3'],duprMode:'doubles',ts:3000}
  ];
  const timeline = api.buildRatingTimeline(player, 'p1', logs, 'doubles');
  assert.equal(timeline.length, 2);
  assert.deepEqual(timeline.map(x => x.value), [3.014, 3.006]);
});

test('builds chart safely and labels empty histories', () => {
  assert.match(api.buildChartSvg([], 'DUPR Đơn'), /Chưa có lịch sử/);
  const svg = api.buildChartSvg([{value:2.75},{value:2.81},{value:2.8}], 'DUPR Đôi');
  assert.match(svg, /<svg/);
  assert.match(svg, /polyline/);
  assert.match(svg, /0\.050/);
});

test('separates match/queue state from payment state', () => {
  assert.equal(api.deriveQueueLabel({active:true,ready:true,queueStatus:'active'}, false), 'Đang chờ ghép trận');
  assert.equal(api.deriveQueueLabel({active:true,ready:false,queueStatus:'paused'}, false), 'Đã tạm dừng xé vé');
  assert.equal(api.deriveQueueLabel({active:true,ready:true,queueStatus:'in_match'}, true), 'Đang thi đấu');
  assert.equal(api.derivePaymentLabel({paid:0,due:50000}).status, 'unpaid');
  assert.equal(api.derivePaymentLabel({paid:20000,due:30000}).status, 'partial');
  assert.equal(api.derivePaymentLabel({paid:50000,due:0,total:50000}).status, 'paid');
  assert.equal(api.derivePaymentLabel({paid:0,due:0,total:0}).status, 'none');
});


test('calculates payment status when bill total is omitted', () => {
  assert.equal(api.derivePaymentLabel({ paid: 0, due: 50000 }).status, 'unpaid');
  assert.equal(api.derivePaymentLabel({ paid: 25000, due: 25000 }).status, 'partial');
  assert.equal(api.derivePaymentLabel({ paid: 50000, due: 0 }).status, 'paid');
  assert.equal(api.derivePaymentLabel({ paid: 0, due: 0 }).status, 'none');
});

test('limits rendered chart points for mobile and long-term histories', () => {
  const timeline = Array.from({ length: 500 }, (_, index) => ({ value: 3 + index / 1000, note: 'Trận' }));
  const svg = api.buildChartSvg(timeline, 'DUPR Đôi');
  assert.match(svg, /500 lần cập nhật/);
  assert.equal((svg.match(/<circle /g) || []).length, 120);
});


test('includes tournament DUPR history when tournament results are not in local xé-vé logs', () => {
  const history = api.buildMatchHistory(
    'p1',
    [],
    [{ id: 'p1', name: 'VĐV A' }],
    'all',
    [
      { matchId: 'tournament-match-1', source: 'tournament', mode: 'singles', playedAt: '2026-12-20T10:00:00Z', result: 'win', score: { a: 11, b: 8 }, delta: 0.024 },
      { matchId: 'tournament-match-2', source: 'tournament', mode: 'doubles', playedAt: '2026-12-21T10:00:00Z', result: 'loss', score: { a: 7, b: 11 }, delta: -0.017 }
    ],
    'VĐV A'
  );
  assert.equal(history.length, 2);
  assert.equal(history[0].sourceLabel, 'Giải đấu');
  assert.equal(history[0].mode, 'doubles');
  assert.equal(history[1].result, 'THẮNG');
  assert.equal(history[1].delta, 0.024);
  assert.equal(api.buildMatchHistory('p1', [], [{ id: 'p1', name: 'VĐV A' }], 'singles', [
    { matchId: 'tm1', mode: 'doubles', result: 'win', delta: 0.01 }
  ]).length, 0);
});


test('deduplicates tournament history already represented by a local match log', () => {
  const logs = [{
    id: 'same-match', kind: 'match', matchId: 'same-match', duprMode: 'singles',
    winIds: ['p1'], loseIds: ['p2'], winNames: ['VĐV A'], loseNames: ['VĐV B'],
    duprDeltas: { p1: 0.02 }, ts: 2000
  }];
  const history = api.buildMatchHistory('p1', logs, [{ id: 'p1', name: 'VĐV A' }], 'all', [
    { matchId: 'same-match', source: 'tournament', mode: 'singles', result: 'win', delta: 0.02, playedAt: '2026-12-20T10:00:00Z' }
  ], 'VĐV A');
  assert.equal(history.length, 1);
  assert.equal(history[0].sourceLabel, 'Xé vé');
  assert.equal(history[0].opponentNames[0], 'VĐV B');
});

test('index loads the responsive DUPR dashboard once and bridges guest pause/resume', () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const root = path.resolve(__dirname, '..');
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
  assert.equal((html.match(/28-peakzone-dupr-profile-dashboard\.js/g) || []).length, 1);
  assert.match(html, /20261225-stage6-dupr-profile-baseline-2-0-03/);
  assert.match(lobby, /window\.PZLobbySetReady = async function \(on\)/);
  assert.match(lobby, /queueSessionId:/);
  assert.match(html, /id=\"gSecProfile\"/);
  assert.match(html, /id=\"apfBodyDupr\"/);
  const dashboard = fs.readFileSync(path.join(root, 'assets/js/28-peakzone-dupr-profile-dashboard.js'), 'utf8');
  assert.match(dashboard, /const actionDisabled = !queue.active \|\| social \|\| typeof root\.PZLobbySetReady !== 'function'/);
});
