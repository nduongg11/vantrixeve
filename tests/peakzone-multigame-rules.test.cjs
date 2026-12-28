const { test } = require('node:test');
const assert = require('node:assert/strict');
const G = require('../assets/js/21-peakzone-games.js');

const seats = ['p1', 'p2', 'p3', 'p4'];

// Card ids use suit*13 + (rank-3), suits ♠ ♣ ♦ ♥ and ranks 3..A,2.
const c = (rank, suit = 0) => suit * 13 + ((rank === 2 ? 15 : rank) - 3);

test('Sâm lốc recognises legal sets and prohibits 2 in a straight', () => {
  assert.equal(G.samloc.classify([c(3), c(4), c(5)]).type, 'straight');
  assert.equal(G.samloc.classify([c(13), c(14), c(15)]), null, 'K-A-2 is not a straight');
  assert.equal(G.samloc.classify([c(8, 0), c(8, 1)]).type, 'pair');
  assert.match(G.samloc.whiteWin([3, 4, 5, 6, 7].map(r => c(r, 0)).concat([9, 10, 11, 12, 14].map(r => c(r, 1)))), /đồng màu/,
    'ten cards of one colour qualify for tới trắng');
  assert.equal(G.samloc.beats(G.samloc.classify([c(3), c(3, 1), c(3, 2), c(3, 3)]), G.samloc.classify([c(15)])), true,
    'four of a kind cuts a single 2');
  assert.equal(G.samloc.beats(G.samloc.classify([c(7, 3)]), G.samloc.classify([c(7, 0)])), true,
    'higher suit breaks a same-rank single');
});

test('Sâm lốc deals 10 cards and requires the opening 3♠', () => {
  const state = G.samloc.start(seats, () => 0.371);
  assert.equal(state.players.length, 4);
  for (const seat of seats) assert.equal(state.hands[seat].length, 10);
  assert.ok(state.hands[state.turn].includes(0));
  assert.equal(G.samloc.action(state, state.turn, { type: 'play', cards: [1] }).error, 'must_play_three_spades');
  assert.equal(G.samloc.action(state, state.turn, { type: 'play', cards: [0] }).error, undefined);
});


test('Sâm lốc detects tới trắng in any seat, not only the 3♠ starter', () => {
  const p1 = [0, 1, 2, 3, 4, 32, 33, 34, 35, 37];
  const p2 = [5, 6, 7, 9, 10, 26, 27, 28, 29, 30];
  const p3 = [39, 40, 41, 42, 43, 45, 46, 47, 48, 50];
  const used = new Set([...p1, ...p2, ...p3]);
  const used2 = new Set([...used]);
  const p4 = Array.from({ length: 52 }, (_, i) => i).filter(x => !used2.has(x));
  const target = [...p1, ...p2, ...p3, ...p4];
  const working = target.slice(), swap = {};
  for (let i = 1; i < 52; i++) { const j = working.indexOf(i); swap[i] = j; [working[i], working[j]] = [working[j], working[i]]; }
  const randomValues = Array.from({ length: 51 }, (_, i) => { const k = 51 - i; return (swap[k] + 0.25) / (k + 1); });
  let at = 0;
  const state = G.samloc.start(seats, () => randomValues[at++]);
  assert.equal(state.turn, 'p1', 'p1 owns the 3♠ and opens');
  assert.equal(state.winner, 'p3', 'p3 is the other seat with a ten-card red hand');
  assert.equal(state.result.kind, 'white_win');
});

test('Sâm lốc cannot finish by playing a lone 2', () => {
  const state = {
    players: ['p1', 'p2'], hands: { p1: [c(2)], p2: [c(3)] }, turn: 'p1', trick: null,
    passed: [], lastPlayer: null, firstMove: false, moveHistory: [], winner: null,
    samCaller: null, samBlocked: false,
  };
  assert.equal(G.samloc.action(state, 'p1', { type: 'play', cards: [c(2)] }).error, 'cannot_finish_with_two');
});

test('Phỏm card values and sequences follow A=1, 2=2, J/Q/K=11/12/13', () => {
  const values = [c(11, 0), c(12, 1), c(13, 2), c(14, 3), c(2, 0)];
  assert.equal(G.phom.score(values).deadwood, 39);
  assert.equal(G.phom.isMeld([c(13), c(14), c(2)]), false, 'K-A-2 is not a run');
  assert.equal(G.phom.isMeld([c(12), c(13), c(14)]), true, 'Q-K-A is a run');
  assert.equal(G.phom.isMeld([c(14), c(2), c(3)]), true, 'A-2-3 is a run');
  assert.equal(G.phom.isMeld([c(3), c(4), c(5), c(6), c(7)]), true, 'a run can contain more than four cards');
  assert.equal(G.phom.isMeld([c(3, 0), c(3, 1), c(3, 2)]), true, 'three suits of one rank form a set');
});

test('Phỏm deals 10/9 cards, draws, discards and reaches the next seat', () => {
  let state = G.phom.start(seats, () => 0.371);
  assert.deepEqual(seats.map(s => state.hands[s].length), [10, 9, 9, 9]);
  assert.equal(state.stockCount, 15);
  const first = state.turn;
  let result = G.phom.action(state, first, { type: 'discard', card: state.hands[first][0] });
  assert.equal(result.error, undefined);
  state = result.state;
  assert.equal(state.turn, 'p2');
  result = G.phom.action(state, 'p2', { type: 'draw', source: 'stock' });
  assert.equal(result.error, undefined);
  state = result.state;
  assert.equal(state.hands.p2.length, 10);
  assert.equal(state.stockCount, 14);
  result = G.phom.action(state, 'p2', { type: 'discard', card: state.hands.p2[0] });
  assert.equal(result.error, undefined);
  assert.equal(result.state.turn, 'p3');
});

test('Phỏm only allows eating a discard when it forms a phom and applies chốt penalty', () => {
  const discard = c(3, 0);
  const state = {
    players: ['p1', 'p2'], hands: { p1: [c(9)], p2: [c(3, 1), c(3, 2), c(4), c(5), c(6), c(7), c(8), c(9), c(10)] },
    turn: 'p2', stock: [c(11)], stockCount: 1, discard: [discard], discardBy: ['p1'],
    firstTurn: false, drew: false, drawSource: null, roundTurns: 6, maxTurns: 8,
    turnsTaken: { p1: 4, p2: 3 }, chotPenalty: { p1: 0, p2: 0 }, moveHistory: [],
    winner: null, phase: 'playing', melds: {}, shown: [], layoffPassed: [],
  };
  const eaten = G.phom.action(state, 'p2', { type: 'draw', source: 'discard' });
  assert.equal(eaten.error, undefined);
  assert.equal(eaten.state.hands.p2.length, 10);
  assert.equal(eaten.state.chotPenalty.p1, 5);
  assert.equal(G.phom.action(state, 'p2', { type: 'draw', source: 'stock' }).error, undefined);
});

test('Phỏm supports hạ phỏm, sending deadwood and rejects sending a card already in a phom', () => {
  const state = {
    players: ['p1', 'p2'], hands: { p1: [c(6), c(3, 1), c(4, 1), c(5, 1)], p2: [c(9)] },
    turn: 'p1', stock: [], stockCount: 0, discard: [], discardBy: [], firstTurn: false, drew: false,
    roundTurns: 8, maxTurns: 8, turnsTaken: { p1: 4, p2: 4 }, chotPenalty: { p1: 0, p2: 0 },
    moveHistory: [], winner: null, phase: 'layoff', melds: { p2: [[c(3), c(4), c(5)]] },
    shown: ['p1', 'p2'], layoffPassed: [],
  };
  const sent = G.phom.action(state, 'p1', { type: 'layoff', card: c(6), target: 'p2', meldIndex: 0 });
  assert.equal(sent.error, undefined);
  assert.deepEqual(sent.state.melds.p2[0], [c(3), c(4), c(5), c(6)]);
  assert.equal(sent.state.hands.p1.includes(c(6)), false);
  const extend = G.phom.action({ ...state, hands: { ...state.hands, p1: [c(7), c(9)] }, melds: { p2: [[c(3), c(4), c(5), c(6)]] } }, 'p1', { type: 'layoff', card: c(7), target: 'p2', meldIndex: 0 });
  assert.equal(extend.error, undefined, 'a five-card phom sequence can be extended');
  const invalid = { ...state, hands: { ...state.hands, p1: [c(3, 1), c(4, 1), c(5, 1)] } };
  assert.equal(G.phom.action(invalid, 'p1', { type: 'layoff', card: c(3, 1), target: 'p2', meldIndex: 0 }).error, 'cannot_send_phom_card');
});
