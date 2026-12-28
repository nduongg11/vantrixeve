const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const G = require(path.join(root, 'assets/js/21-peakzone-games.js'));

const seats = ['p1', 'p2', 'p3', 'p4'];
const stableRandom = () => 0.371;

test('Sâm lốc starts with four 10-card hands and validates the opening 3♠', () => {
  const state = G.samloc.start(seats, stableRandom);
  assert.deepEqual(state.players, seats);
  for (const seat of seats) assert.equal(state.hands[seat].length, 10);
  assert.equal(state.handCounts[state.turn], 10);
  assert.ok(state.hands[state.turn].includes(0), 'starter must hold 3♠ (card id 0)');
  const started = G.samloc.action(state, state.turn, { type: 'play', cards: [0] });
  assert.equal(started.error, undefined);
  assert.equal(started.state.handCounts[state.turn], 9);
  assert.equal(started.state.trick.cards[0], 0);
  assert.equal(G.samloc.action(state, state.turn, { type: 'pass' }).error, 'cannot_pass');
});

test('Phỏm deals correct hand sizes and performs draw/discard turns', () => {
  let state = G.phom.start(seats, stableRandom);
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

test('UI lists all four public room game types and migration masks hidden cards', () => {
  const hub = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
  const roomUi = fs.readFileSync(path.join(root, 'assets/js/23-peakzone-public-boardrooms.js'), 'utf8');
  const migration = fs.readFileSync(path.join(root, 'database/78_peakzone_samloc_phom_rooms.sql'), 'utf8');
  const coins = fs.readFileSync(path.join(root, 'database/79_peakzone_board_game_coins.sql'), 'utf8');
  const hubMirror = fs.readFileSync(path.join(root, '22-peakzone-lobby.js'));
  const hubNestedMirror = fs.readFileSync(path.join(root, 'assets/js/assets/js/22-peakzone-lobby.js'));
  const roomMirror = fs.readFileSync(path.join(root, '23-peakzone-public-boardrooms.js'));
  for (const kind of ['chess', 'xiangqi', 'samloc', 'phom']) {
    assert.match(hub, new RegExp(`data-board-open="${kind}"`));
    assert.match(roomUi, new RegExp(`value="${kind}"`));
  }
  assert.match(migration, /jsonb_object_agg\(k,CASE WHEN k=coalesce\(/);
  assert.match(roomUi, /gameSelect\.value=preferredGameType\|\|'chess'/);
  assert.match(migration, /'\{stock\}','\[\]'::jsonb,true/);
  assert.match(migration, /GRANT EXECUTE ON FUNCTION public\.pz_board_actor\(text\) TO service_role/);
  assert.match(migration, /GRANT SELECT ON public\.pz_board_rooms,public\.pz_board_games,public\.pz_board_room_members TO service_role/);
  assert.match(migration, /winner IN \('w','b','p1','p2','p3','p4'\)/);
  assert.match(coins, /pz_board_coin_wallets/);
  assert.match(coins, /balance bigint NOT NULL DEFAULT 1000/);
  assert.match(coins, /balance=balance\+100/);
  assert.match(coins, /coin_escrow/);
  assert.match(coins, /pz_board_settle_coin_pot/);
  assert.match(coins, /FOR UPDATE OF w,m/);
  assert.match(coins, /draw_refund/);
  assert.match(coins, /moveHistory/);
  assert.match(coins, /game_in_progress/);
  assert.match(coins, /coin_bet/);
  assert.deepEqual(hubMirror, fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js')));
  assert.deepEqual(hubNestedMirror, hubMirror);
  assert.deepEqual(roomMirror, fs.readFileSync(path.join(root, 'assets/js/23-peakzone-public-boardrooms.js')));
});

test('server and browser game engines are byte-identical', () => {
  const browser = fs.readFileSync(path.join(root, 'assets/js/21-peakzone-games.js'));
  const server = fs.readFileSync(path.join(root, 'supabase/functions/pz-board-move/engine.js'));
  assert.deepEqual(server, browser);
});
