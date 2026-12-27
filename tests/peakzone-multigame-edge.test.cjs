// Smoke-test the Supabase Edge Function card-game path with a mocked REST API.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const root = path.join(__dirname, '..');

test('Edge Function deals Sâm lốc on the server and validates a 3♠ first move', async () => {
  let handler, game, saved, actorSeat = 'p1';
  const seats = ['p1', 'p2', 'p3', 'p4'];
  const members = seats.map(seat => ({ seat, last_seen: new Date().toISOString() }));

  globalThis.Deno = { env: { get: () => 'x' }, serve: fn => { handler = fn; } };
  globalThis.fetch = async (url, opt = {}) => {
    if (url.includes('pz_board_rooms?')) return Response.json([{ game_type: game.game_type }]);
    if (url.includes('pz_board_games?')) return Response.json([game]);
    if (url.includes('pz_board_room_members?') && url.includes('lobby_member_id=eq.')) return Response.json([{ seat: actorSeat }]);
    if (url.includes('pz_board_room_members?')) return Response.json(members);
    if (url.includes('rpc/pz_board_actor')) return Response.json('member-id');
    if (url.includes('rpc/pz_board_start_game') || url.includes('rpc/pz_board_submit_move')) {
      saved = JSON.parse(opt.body);
      return Response.json({ status: 'ok' });
    }
    throw new Error(`Unexpected REST request: ${url}`);
  };

  await import(pathToFileURL(path.join(root, 'supabase/functions/pz-board-move/index.ts')));
  const send = async body => (await handler(new Request('http://x', {
    method: 'POST',
    body: JSON.stringify({ p_token: 'a'.repeat(64), p_room_id: '00000000-0000-0000-0000-000000000000', ...body }),
  }))).json();

  game = { game_type: 'samloc', status: 'waiting', revision: 0, game_state: {} };
  assert.equal((await send({ action: 'start' })).status, 'ok');
  const state = saved.p_initial_state;
  assert.equal(state.players.length, 4);
  assert.ok(state.players.every(seat => state.hands[seat].length === 10));
  actorSeat = state.turn;
  game = { game_type: 'samloc', status: 'playing', revision: 1, game_state: state };
  assert.equal((await send({ action: 'card', p_expected_revision: 1, p_action: { type: 'play', cards: [0] } })).status, 'ok');
  assert.equal(saved.p_next_state.handCounts[actorSeat], 9);
  assert.deepEqual(saved.p_move.action.cards, [0]);
});

test('Edge Function starts Phỏm and applies a discard through server validation', async () => {
  let handler, game, saved, actorSeat = 'p1';
  const seats = ['p1', 'p2', 'p3', 'p4'];
  const members = seats.map(seat => ({ seat, last_seen: new Date().toISOString() }));

  globalThis.Deno = { env: { get: () => 'x' }, serve: fn => { handler = fn; } };
  globalThis.fetch = async (url, opt = {}) => {
    if (url.includes('pz_board_rooms?')) return Response.json([{ game_type: game.game_type }]);
    if (url.includes('pz_board_games?')) return Response.json([game]);
    if (url.includes('pz_board_room_members?') && url.includes('lobby_member_id=eq.')) return Response.json([{ seat: actorSeat }]);
    if (url.includes('pz_board_room_members?')) return Response.json(members);
    if (url.includes('rpc/pz_board_actor')) return Response.json('member-id');
    if (url.includes('rpc/pz_board_start_game') || url.includes('rpc/pz_board_submit_move')) {
      saved = JSON.parse(opt.body);
      return Response.json({ status: 'ok' });
    }
    throw new Error(`Unexpected REST request: ${url}`);
  };

  await import(pathToFileURL(path.join(root, 'supabase/functions/pz-board-move/index.ts')).href + '?phom-test');
  const send = async body => (await handler(new Request('http://x', {
    method: 'POST',
    body: JSON.stringify({ p_token: 'b'.repeat(64), p_room_id: '00000000-0000-0000-0000-000000000000', ...body }),
  }))).json();

  game = { game_type: 'phom', status: 'waiting', revision: 0, game_state: {} };
  assert.equal((await send({ action: 'start' })).status, 'ok');
  const state = saved.p_initial_state;
  assert.deepEqual(seats.map(seat => state.hands[seat].length), [10, 9, 9, 9]);
  assert.equal(state.stockCount, 15);
  game = { game_type: 'phom', status: 'playing', revision: 1, game_state: state };
  const discard = state.hands.p1[0];
  actorSeat = 'p1';
  assert.equal((await send({ action: 'card', p_expected_revision: 1, p_action: { type: 'discard', card: discard } })).status, 'ok');
  assert.equal(saved.p_next_state.handCounts.p1, 9);
  assert.equal(saved.p_next_state.turn, 'p2');
});
