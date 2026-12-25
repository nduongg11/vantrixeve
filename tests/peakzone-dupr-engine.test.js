'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const Engine = require('../assets/js/peakzone-dupr-engine.js');

const p = (id, extras = {}) => ({ id, name: id, ...extras });
const match = (overrides = {}) => ({
  matchId: 'match-001',
  source: 'xeve',
  mode: 'singles',
  teamA: [p('A', { duprSingles: 3.5, duprSinglesMatches: 0 })],
  teamB: [p('B', { duprSingles: 3.5, duprSinglesMatches: 0 })],
  scoreA: 11,
  scoreB: 8,
  playedAt: '2026-12-25T10:00:00.000Z',
  ...overrides
});

function findPlayer(players, id) { return players.find(item => item.id === id); }

test('browser script exposes the shared global without CommonJS', () => {
  const context = { console };
  context.globalThis = context;
  const source = fs.readFileSync(path.join(__dirname, '../assets/js/peakzone-dupr-engine.js'), 'utf8');
  vm.runInNewContext(source, context);
  assert.equal(typeof context.PeakZoneDuprEngine.calculateMatch, 'function');
  assert.equal(context.PeakZoneDuprEngine.VERSION, Engine.VERSION);
});

// Expected probability and independent format model.
test('expected probability is 0.5 for equal ratings', () => {
  assert.equal(Engine.calculateExpectedWinProbability(3.5, 3.5), 0.5);
});

test('expected probabilities are complementary when teams are swapped', () => {
  const ab = Engine.calculateExpectedWinProbability(4.1, 3.2);
  const ba = Engine.calculateExpectedWinProbability(3.2, 4.1);
  assert.ok(Math.abs(ab + ba - 1) < 1e-12);
});

test('expected probability increases with a stronger team rating', () => {
  assert.ok(Engine.calculateExpectedWinProbability(4.0, 3.0) > 0.5);
  assert.ok(Engine.calculateExpectedWinProbability(3.0, 4.0) < 0.5);
});

// K bands.
test('K-factor uses the required match-count bands and boundaries', () => {
  const cases = [[0, .06], [4, .06], [5, .04], [14, .04], [15, .03], [29, .03], [30, .02], [300, .02]];
  for (const [count, expected] of cases) assert.equal(Engine.calculateKFactor(count), expected);
});

test('K-factor rejects negative, fractional and non-numeric counts', () => {
  for (const value of [-1, 1.5, NaN, 'not-a-number']) {
    assert.throws(() => Engine.calculateKFactor(value), { code: 'INVALID_MATCH_COUNT' });
  }
});

// Margin multiplier M.
test('M stays within 0.85 and 1.15 for all valid score margins', () => {
  const examples = [[11, 10], [11, 8], [15, 5], [21, 0], [0, 11]];
  for (const [a, b] of examples) {
    const m = Engine.calculateMarginMultiplier(a, b);
    assert.ok(m >= .85 && m <= 1.15, `M=${m} for ${a}-${b}`);
  }
});

test('M increases with score margin and reaches 1.15 on a shutout', () => {
  assert.ok(Engine.calculateMarginMultiplier(11, 8) < Engine.calculateMarginMultiplier(11, 3));
  assert.equal(Engine.calculateMarginMultiplier(11, 0), 1.15);
  assert.equal(Engine.calculateMarginMultiplier(0, 11), 1.15);
});

test('M is symmetric to team order', () => {
  assert.equal(Engine.calculateMarginMultiplier(11, 7), Engine.calculateMarginMultiplier(7, 11));
});

test('M rejects tied or invalid scores', () => {
  for (const [a, b] of [[11, 11], [-1, 11], [11, 8.5]]) {
    assert.throws(() => Engine.calculateMarginMultiplier(a, b), { code: 'INVALID_SCORE' });
  }
});

test('halved K keeps an equal-rating 11-8 win near +0.028 for a new player', () => {
  const result = Engine.calculateMatch(match());
  const winner = result.playerUpdates.find(x => x.playerId === 'A');
  const loser = result.playerUpdates.find(x => x.playerId === 'B');
  assert.equal(winner.k, .06);
  assert.equal(winner.delta, .028);
  assert.equal(loser.delta, -.028);
});

test('single-match rating movement cannot exceed 0.069 under the new K schedule', () => {
  const result = Engine.calculateMatch(match({
    teamA: [p('A', { duprSingles: 3.5, duprSinglesMatches: 0 })],
    teamB: [p('B', { duprSingles: 4.5, duprSinglesMatches: 0 })],
    scoreA: 11,
    scoreB: 0
  }));
  const winner = result.playerUpdates.find(x => x.playerId === 'A');
  assert.ok(winner.delta <= .069, `unexpectedly large gain: ${winner.delta}`);
});

// Singles.
test('singles match changes singles rating/count only', () => {
  const a = p('A', { dupr: 3.4, duprSingles: 3.4, duprDoubles: 4.1, duprDoublesMatches: 19, duprSinglesMatches: 0 });
  const b = p('B', { dupr: 3.4, duprSingles: 3.4, duprDoubles: 3.8, duprDoublesMatches: 7, duprSinglesMatches: 0 });
  const result = Engine.applyMatch([a, b], match({ teamA: ['A'], teamB: ['B'] }));
  const afterA = findPlayer(result.players, 'A');
  const afterB = findPlayer(result.players, 'B');
  assert.equal(afterA.duprSinglesMatches, 1);
  assert.equal(afterB.duprSinglesMatches, 1);
  assert.equal(afterA.duprDoubles, 4.1);
  assert.equal(afterA.duprDoublesMatches, 19);
  assert.equal(afterB.duprDoubles, 3.8);
  assert.equal(afterB.duprDoublesMatches, 7);
  assert.equal(afterA.dupr, 3.4, 'legacy rating is preserved as a compatibility baseline');
  assert.equal(afterB.dupr, 3.4);
});

test('singles does not read the legacy doubles-only dupr field as a singles rating', () => {
  const a = p('A', { dupr: 4.8, duprDoubles: 4.8, duprSinglesMatches: 0 });
  const b = p('B', { dupr: 4.2, duprDoubles: 4.2, duprSinglesMatches: 0 });
  const result = Engine.calculateMatch(match({ teamA: [a], teamB: [b] }));
  assert.equal(result.teamRatingA, 2.0);
  assert.equal(result.teamRatingB, 2.0);
  assert.equal(result.playerUpdates.find(x => x.playerId === 'A').ratingSource, 'default');
});

test('singles uses one K value for each player independently', () => {
  const a = p('A', { duprSingles: 3.5, duprSinglesMatches: 0 });
  const b = p('B', { duprSingles: 3.5, duprSinglesMatches: 30 });
  const result = Engine.calculateMatch(match({ teamA: [a], teamB: [b] }));
  assert.equal(result.playerUpdates.find(x => x.playerId === 'A').k, .06);
  assert.equal(result.playerUpdates.find(x => x.playerId === 'B').k, .02);
  assert.notEqual(result.playerUpdates.find(x => x.playerId === 'A').delta, result.playerUpdates.find(x => x.playerId === 'B').delta);
});

// Doubles.
test('doubles team rating is the average of its two players', () => {
  const result = Engine.calculateMatch({
    matchId: 'double-001', source: 'tournament', mode: 'doubles',
    teamA: [p('A1', { duprDoubles: 3.0 }), p('A2', { duprDoubles: 4.0 })],
    teamB: [p('B1', { duprDoubles: 3.5 }), p('B2', { duprDoubles: 3.5 })],
    scoreA: 11, scoreB: 9
  });
  assert.equal(result.teamRatingA, 3.5);
  assert.equal(result.teamRatingB, 3.5);
  assert.equal(result.expectedWinProbabilityA, .5);
});

test('doubles gives each player their own K and own rating change', () => {
  const players = [
    p('A1', { duprDoubles: 3.2, duprDoublesMatches: 0 }),
    p('A2', { duprDoubles: 3.8, duprDoublesMatches: 30 }),
    p('B1', { duprDoubles: 3.5, duprDoublesMatches: 5 }),
    p('B2', { duprDoubles: 3.5, duprDoublesMatches: 15 })
  ];
  const result = Engine.applyMatch(players, {
    matchId: 'double-002', source: 'xeve', mode: 'doubles',
    teamA: ['A1', 'A2'], teamB: ['B1', 'B2'], scoreA: 11, scoreB: 7
  });
  const changes = Object.fromEntries(result.calculation.playerUpdates.map(x => [x.playerId, x]));
  assert.equal(changes.A1.k, .06);
  assert.equal(changes.A2.k, .02);
  assert.equal(changes.B1.k, .04);
  assert.equal(changes.B2.k, .03);
  assert.notEqual(changes.A1.delta, changes.A2.delta);
  assert.notEqual(changes.B1.delta, changes.B2.delta);
});

test('doubles match does not change singles ratings or counters', () => {
  const players = [
    p('A1', { duprSingles: 3.1, duprSinglesMatches: 12, duprDoubles: 3.3 }),
    p('A2', { duprSingles: 3.2, duprSinglesMatches: 8, duprDoubles: 3.4 }),
    p('B1', { duprSingles: 3.6, duprSinglesMatches: 19, duprDoubles: 3.5 }),
    p('B2', { duprSingles: 3.7, duprSinglesMatches: 20, duprDoubles: 3.6 })
  ];
  const result = Engine.applyMatch(players, {
    matchId: 'double-003', source: 'tournament', mode: 'doubles',
    teamA: ['A1', 'A2'], teamB: ['B1', 'B2'], scoreA: 11, scoreB: 6
  });
  assert.equal(findPlayer(result.players, 'A1').duprSingles, 3.1);
  assert.equal(findPlayer(result.players, 'A1').duprSinglesMatches, 12);
  assert.equal(findPlayer(result.players, 'B2').duprSingles, 3.7);
  assert.equal(findPlayer(result.players, 'B2').duprSinglesMatches, 20);
});

// Compatibility and safety.
test('legacy dupr is used as a baseline without overwriting it', () => {
  const result = Engine.applyMatch(
    [p('A', { dupr: 3.75 }), p('B', { dupr: 3.25 })],
    match({ teamA: ['A'], teamB: ['B'] })
  );
  const a = findPlayer(result.players, 'A');
  assert.equal(a.dupr, 3.75);
  assert.ok(Number.isFinite(a.duprSingles));
  assert.equal(a.duprSinglesMatches, 1);
});

test('missing format-specific match count starts at zero, not global playedCount', () => {
  const result = Engine.calculateMatch(match({
    teamA: [p('A', { duprSingles: 3.5, playedCount: 100 })],
    teamB: [p('B', { duprSingles: 3.5, playedCount: 200 })]
  }));
  assert.ok(result.playerUpdates.every(x => x.matchCountBefore === 0 && x.k === .06));
});

test('rating is clamped to 2.000–8.000 and delta reflects the actual clamped change', () => {
  const upper = Engine.calculateMatch(match({
    teamA: [p('A', { duprSingles: 7.999, duprSinglesMatches: 0 })],
    teamB: [p('B', { duprSingles: 7.999, duprSinglesMatches: 0 })],
    scoreA: 11, scoreB: 0
  }));
  const upperWinner = upper.playerUpdates.find(x => x.playerId === 'A');
  assert.equal(upperWinner.ratingAfter, 8.0);
  assert.equal(upperWinner.delta, .001);

  const lower = Engine.calculateMatch(match({
    matchId: 'lower-cap',
    teamA: [p('C', { duprSingles: 3.0, duprSinglesMatches: 0 })],
    teamB: [p('D', { duprSingles: 2.001, duprSinglesMatches: 0 })],
    scoreA: 11, scoreB: 0
  }));
  const lowerLoser = lower.playerUpdates.find(x => x.playerId === 'D');
  assert.equal(lowerLoser.ratingAfter, 2.0);
  assert.equal(lowerLoser.delta, -.001);
});

test('ratings and deltas are rounded to three decimal places', () => {
  const result = Engine.calculateMatch(match());
  for (const item of result.playerUpdates) {
    assert.equal(Number(item.ratingAfter.toFixed(3)), item.ratingAfter);
    assert.equal(Number(item.delta.toFixed(3)), item.delta);
  }
});

test('score ties and non-integer scores cannot be applied', () => {
  assert.throws(() => Engine.calculateMatch(match({ scoreA: 11, scoreB: 11 })), { code: 'DRAW_NOT_ALLOWED' });
  assert.throws(() => Engine.calculateMatch(match({ scoreA: 11.5, scoreB: 8 })), { code: 'INVALID_SCORE' });
});

test('match_id, source and player ids are mandatory', () => {
  assert.throws(() => Engine.calculateMatch(match({ matchId: '' })), { code: 'MATCH_ID_REQUIRED' });
  assert.throws(() => Engine.calculateMatch(match({ source: '' })), { code: 'MATCH_SOURCE_REQUIRED' });
  assert.throws(() => Engine.calculateMatch(match({ teamA: [p('', { duprSingles: 3.5 })] })), { code: 'PLAYER_ID_REQUIRED' });
});

test('wrong team sizes and repeated players are rejected', () => {
  assert.throws(() => Engine.calculateMatch(match({ teamA: [p('A'), p('A2')], teamB: [p('B')] })), { code: 'INVALID_TEAMS' });
  assert.throws(() => Engine.calculateMatch(match({ teamA: [p('A')], teamB: [p('A')] })), { code: 'DUPLICATE_PLAYER' });
});

test('mode-specific ratings outside allowed bounds are rejected', () => {
  assert.throws(() => Engine.calculateMatch(match({ teamA: [p('A', { duprSingles: 8.1 })] })), { code: 'INVALID_RATING' });
});

test('match application appends per-player history, source and audit record', () => {
  const result = Engine.applyMatch([p('A'), p('B')], match({ teamA: ['A'], teamB: ['B'] }));
  assert.equal(result.event.match_id, 'match-001');
  assert.equal(result.event.source, 'xeve');
  assert.equal(result.event.status, 'applied');
  assert.equal(findPlayer(result.players, 'A').duprHistory.length, 1);
  assert.equal(findPlayer(result.players, 'A').duprHistory[0].matchId, 'match-001');
  assert.equal(result.audit.action, 'apply');
});

test('same match id is blocked by player history or processed ids', () => {
  const once = Engine.applyMatch([p('A'), p('B')], match({ teamA: ['A'], teamB: ['B'] }));
  assert.throws(() => Engine.applyMatch(once.players, match({ teamA: ['A'], teamB: ['B'] })), { code: 'DUPLICATE_MATCH' });
  assert.throws(() => Engine.applyMatch([p('A'), p('B')], match({ teamA: ['A'], teamB: ['B'] }), { processedMatchIds: ['match-001'] }), { code: 'DUPLICATE_MATCH' });
});

test('replay sorts events chronologically and applies each match once', () => {
  const basePlayers = [p('A', { duprSingles: 3.5 }), p('B', { duprSingles: 3.5 })];
  const later = match({ matchId: 'm-2', teamA: ['A'], teamB: ['B'], playedAt: '2026-12-25T12:00:00Z', scoreA: 11, scoreB: 5 });
  const earlier = match({ matchId: 'm-1', teamA: ['B'], teamB: ['A'], playedAt: '2026-12-25T11:00:00Z', scoreA: 11, scoreB: 9 });
  const result = Engine.replayMatches({ basePlayers, matches: [later, earlier] });
  assert.deepEqual(result.events.map(e => e.match_id), ['m-1', 'm-2']);
  assert.equal(result.events.length, 2);
  assert.equal(result.auditLog.length, 2);
});

test('replay rejects duplicate match ids', () => {
  const m1 = match({ teamA: ['A'], teamB: ['B'] });
  const m2 = match({ teamA: ['B'], teamB: ['A'] });
  assert.throws(() => Engine.replayMatches({ basePlayers: [p('A'), p('B')], matches: [m1, m2] }), { code: 'DUPLICATE_MATCH' });
});

test('edited result is recalculated from baseline with an audit action', () => {
  const basePlayers = [p('A', { duprSingles: 3.5 }), p('B', { duprSingles: 3.5 })];
  const corrected = match({ scoreA: 8, scoreB: 11, playedAt: '2026-12-25T10:00:00Z' });
  const result = Engine.replayMatches({ basePlayers, matches: [corrected], recalculateMatchIds: ['match-001'] });
  assert.equal(result.events[0].winner, 'B');
  assert.equal(result.auditLog[0].action, 'recalculate');
  assert.ok(findPlayer(result.players, 'A').duprSingles < 3.5);
});


test('replay replaces old history entries for recalculated matches but keeps unrelated history', () => {
  const basePlayers = [
    p('A', { duprSingles: 3.5, duprHistory: [{ matchId: 'old-unrelated', mode: 'doubles' }, { matchId: 'match-001', mode: 'singles', delta: 99 }] }),
    p('B', { duprSingles: 3.5, duprHistory: [{ matchId: 'match-001', mode: 'singles', delta: 99 }] })
  ];
  const result = Engine.replayMatches({
    basePlayers,
    matches: [match({ teamA: ['A'], teamB: ['B'] })],
    recalculateMatchIds: ['match-001']
  });
  const aHistory = findPlayer(result.players, 'A').duprHistory;
  assert.equal(aHistory.filter(item => item.matchId === 'match-001').length, 1);
  assert.equal(aHistory.filter(item => item.matchId === 'old-unrelated').length, 1);
});

test('cancelled result is omitted from replay and audited', () => {
  const basePlayers = [p('A', { duprSingles: 3.5 }), p('B', { duprSingles: 3.5 })];
  const result = Engine.replayMatches({
    basePlayers,
    matches: [match({ teamA: ['A'], teamB: ['B'] })],
    cancelledMatchIds: ['match-001']
  });
  assert.equal(result.events.length, 0);
  assert.equal(findPlayer(result.players, 'A').duprSingles, 3.5);
  assert.equal(result.auditLog[0].action, 'cancel');
});
