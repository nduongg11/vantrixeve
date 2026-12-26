// Server tự tính nước đi và kết quả ván cờ; máy người chơi chỉ gửi ô đi / ô đến.
// engine.js là bản sao của assets/js/21-peakzone-games.js (test kiểm tra hai file giống nhau).
import './engine.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);

  const url = Deno.env.get('SUPABASE_URL');
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !key) return json({ error: 'Missing Supabase function configuration' }, 500);

  const body: any = await req.json().catch(() => null);
  const token = String(body?.p_token || '');
  const roomId = String(body?.p_room_id || '');
  if (token.length < 32 || token.length > 256 || !/^[0-9a-f-]{36}$/i.test(roomId)) return json({ status: 'unauthorized' });

  const headers = { 'Content-Type': 'application/json', apikey: key, Authorization: `Bearer ${key}` };
  const rest = async (path: string, args?: unknown) => {
    const res = await fetch(`${url}/rest/v1/${path}`, args ? { method: 'POST', headers, body: JSON.stringify(args) } : { headers });
    if (!res.ok) throw new Error(`Database request failed: ${res.status}`);
    return await res.json();
  };
  const G = (globalThis as any).PZGames;

  try {
    if (body.action === 'start') {
      const room = (await rest(`pz_board_rooms?id=eq.${roomId}&select=game_type`))[0];
      if (!room) return json({ status: 'no_room' });
      const engine = G[room.game_type];
      const position = engine.start(), k = engine.positionKey(position);
      // RPC vẫn tự kiểm tra phiên khách, ghế chơi và đủ hai người.
      return json(await rest('rpc/pz_board_start_game', {
        p_token: token, p_room_id: roomId,
        p_initial_state: { position, positionCounts: { [k]: 1 }, positionHistory: [k], moveHistory: [] },
      }));
    }
    if (body.action !== 'move') return json({ status: 'invalid_action' });

    const game = (await rest(`pz_board_games?room_id=eq.${roomId}&select=game_type,game_state,status,revision`))[0];
    if (!game || game.status !== 'playing') return json({ status: 'not_playing' });
    if (game.revision !== body.p_expected_revision) return json({ status: 'conflict', revision: game.revision });

    const engine = G[game.game_type];
    const state = game.game_state, old = state.position;
    const promo = String(body.promo || '');
    const move = engine.legal(old).find((m: any) => m.from === body.from && m.to === body.to && (m.promo || '') === promo);
    if (!move) return json({ status: 'illegal_move' });

    const position = engine.apply(old, move);
    const k = engine.positionKey(position);
    state.position = position;
    state.positionCounts = state.positionCounts || {};
    state.positionCounts[k] = (Number(state.positionCounts[k]) || 0) + 1;
    state.positionHistory = [...(state.positionHistory || []), k];
    state.moveHistory = [...(state.moveHistory || []), {
      side: old.turn, gaveCheck: engine.inCheck(position, position.turn), from: move.from, to: move.to, promo,
    }];
    const result = engine.result(position, state.positionCounts, state);
    const notation = `${move.from + 1} → ${move.to + 1}${promo ? ' = ' + promo.toUpperCase() : ''}`;

    // RPC kiểm tra phiên khách, đúng ghế, đúng lượt và revision trong cùng một giao dịch.
    return json(await rest('rpc/pz_board_submit_move', {
      p_token: token, p_room_id: roomId, p_expected_revision: game.revision, p_next_state: state,
      p_move: { from: move.from, to: move.to, promo, side: old.turn, notation, at: new Date().toISOString() },
      p_result: result,
    }));
  } catch (e) {
    console.error(e);
    return json({ error: 'Board move failed' }, 500);
  }
});
