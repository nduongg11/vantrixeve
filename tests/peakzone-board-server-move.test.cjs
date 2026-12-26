// Chạy Edge Function pz-board-move với database giả.
const fs = require('fs'), path = require('path'), assert = require('assert');
const { pathToFileURL } = require('url');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
assert.strictEqual(read('supabase/functions/pz-board-move/engine.js'), read('assets/js/21-peakzone-games.js'), 'engine.js phải giống 21-peakzone-games.js');

(async () => {
  let handler, game, saved;
  globalThis.Deno = { env: { get: () => 'x' }, serve: h => { handler = h; } };
  globalThis.fetch = async (url, opt) => {
    if (url.includes('pz_board_rooms?')) return Response.json([{ game_type: game.game_type }]);
    if (url.includes('pz_board_games?')) return Response.json([game]);
    saved = JSON.parse(opt.body);
    return Response.json({ status: 'ok' });
  };
  await import(pathToFileURL(path.join(root, 'supabase/functions/pz-board-move/index.ts')));
  const send = async body => (await handler(new Request('http://x', { method: 'POST', body: JSON.stringify({
    p_token: 'a'.repeat(64), p_room_id: '00000000-0000-0000-0000-000000000000', ...body }) }))).json();

  for (const [kind, from, to, bad] of [['chess', 52, 36, 28], ['xiangqi', 54, 45, 36]]) {
    game = { game_type: kind, status: 'playing', revision: 1 };
    assert.strictEqual((await send({ action: 'start' })).status, 'ok');
    game.game_state = saved.p_initial_state;
    saved = null;
    assert.strictEqual((await send({ action: 'move', p_expected_revision: 1, from, to: bad, p_result: { winner: 'w' } })).status, 'illegal_move');
    assert.strictEqual(saved, null);
    assert.strictEqual((await send({ action: 'move', p_expected_revision: 0, from, to })).status, 'conflict');
    assert.strictEqual((await send({ action: 'move', p_expected_revision: 1, from, to, p_result: { winner: 'w' } })).status, 'ok');
    assert.strictEqual(saved.p_result, null, 'kết quả do client gửi phải bị bỏ qua');
    assert.strictEqual(saved.p_next_state.position.turn, 'b');
  }
  console.log('PASS: server-side board moves');
})().catch(e => { console.error(e); process.exit(1); });
