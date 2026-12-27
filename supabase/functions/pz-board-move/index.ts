// Server owns card dealing and validates every board/card action before persistence.
// engine.js is kept identical to assets/js/21-peakzone-games.js.
import './engine.js';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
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
      if (room.game_type === 'samloc' || room.game_type === 'phom') {
        const members = await rest(`pz_board_room_members?room_id=eq.${roomId}&left_at=is.null&seat=not.is.null&select=seat,last_seen&order=seat.asc`);
        const now = Date.now();
        const players = (members || []).filter((m: any) => m.last_seen && now - new Date(m.last_seen).getTime() < 90000)
          .map((m: any) => String(m.seat)).filter((s: string) => /^p[1-4]$/.test(s)).sort();
        if (players.length < 2 || players.length > 4) return json({ status: 'need_two_players' });
        // Fisher-Yates with Web Crypto randomness on the server.
        const random = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; };
        const initial = G[room.game_type].start(players, random);
        return json(await rest('rpc/pz_board_start_game', {
          p_token: token, p_room_id: roomId, p_initial_state: initial,
        }));
      }
      const engine = G[room.game_type];
      if (!engine) return json({ status: 'unsupported_game' });
      const position = engine.start(), k = engine.positionKey(position);
      return json(await rest('rpc/pz_board_start_game', {
        p_token: token, p_room_id: roomId,
        p_initial_state: { position, positionCounts: { [k]: 1 }, positionHistory: [k], moveHistory: [] },
      }));
    }

    if (body.action !== 'move' && body.action !== 'card') return json({ status: 'invalid_action' });
    const game = (await rest(`pz_board_games?room_id=eq.${roomId}&select=game_type,game_state,status,revision`))[0];
    if (!game || game.status !== 'playing') return json({ status: 'not_playing' });
    if (game.revision !== body.p_expected_revision) return json({ status: 'conflict', revision: game.revision });

    if (body.action === 'card') {
      if (game.game_type !== 'samloc' && game.game_type !== 'phom') return json({ status: 'wrong_game' });
      const actor = await rest('rpc/pz_board_actor', { p_token: token });
      if (!actor) return json({ status: 'unauthorized' });
      const member = (await rest(`pz_board_room_members?room_id=eq.${roomId}&lobby_member_id=eq.${actor}&left_at=is.null&select=seat`))[0];
      const seat = String(member?.seat || '');
      if (!/^p[1-4]$/.test(seat)) return json({ status: 'not_player' });
      const applied = G[game.game_type].action(game.game_state, seat, body.p_action || {});
      if (applied?.error) return json({ status: applied.error });
      const state = applied.state;
      const action = body.p_action || {};
      const notation = String(action.type || 'action').slice(0, 30) + (Array.isArray(action.cards) ? ': ' + action.cards.join(',') : action.card !== undefined ? ': ' + action.card : '');
      return json(await rest('rpc/pz_board_submit_move', {
        p_token: token, p_room_id: roomId, p_expected_revision: game.revision,
        p_next_state: state,
        p_move: { seat, action, notation, at: new Date().toISOString() },
        p_result: applied.result,
      }));
    }

    if (game.game_type !== 'chess' && game.game_type !== 'xiangqi') return json({ status: 'wrong_game' });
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
    const result = game.game_type === 'chess'
      ? engine.result(position, state.positionCounts)
      : engine.result(position, state.positionCounts, state);
    const notation = `${move.from + 1} → ${move.to + 1}${promo ? ' = ' + promo.toUpperCase() : ''}`;

    return json(await rest('rpc/pz_board_submit_move', {
      p_token: token, p_room_id: roomId, p_expected_revision: game.revision, p_next_state: state,
      p_move: { from: move.from, to: move.to, promo, side: old.turn, notation, at: new Date().toISOString() },
      p_result: result,
    }));
  } catch (e) {
    console.error(e);
    return json({ error: 'Board/card action failed' }, 500);
  }
});
