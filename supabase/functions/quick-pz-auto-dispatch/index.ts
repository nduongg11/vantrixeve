// PeakZone server-side automatic match dispatcher.
// Runs from Supabase Cron; does not depend on an owner browser being open.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-cron-secret',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { ...cors, 'Content-Type': 'application/json' },
});
const str = (v: unknown) => String(v ?? '');
const digits = (v: unknown) => str(v).replace(/\D/g, '');
const num = (v: unknown, fallback = 0) => Number.isFinite(Number(v)) ? Number(v) : fallback;
const singles = (t: string) => ['S', 'MS', 'WS'].includes(t);
const validType = (t: unknown) => ['OPEN', 'OD', 'S', 'MS', 'WS', 'MD', 'WD', 'XD'].includes(str(t)) ? str(t) : 'OD';
const uid = () => `m_${Date.now().toString(36)}${crypto.randomUUID().replaceAll('-', '').slice(0, 8)}`;


function effectiveDupr(p: any) {
  const raw = Number(p?.duprDoubles);
  if (Number.isFinite(raw) && raw >= 2 && raw <= 8) return raw;
  const common = Number(p?.dupr);
  if (Number.isFinite(common) && common >= 1.5 && common <= 8) return common;
  return 2.5;
}
function roomCourts(room: any): string[] {
  if (Array.isArray(room?.courts) && room.courts.length) return room.courts.map((x: unknown) => str(x).trim()).filter(Boolean);
  return str(room?.courtName || 'Sân 1').split(',').map(x => x.trim()).filter(Boolean);
}
function courtType(room: any, court: string) {
  return validType(room?.courtMatchTypes?.[court] || room?.defaultMatchType || 'OD');
}
function matchValid(type: string, teamA: any[], teamB: any[]) {
  const players = [...teamA, ...teamB];
  const needed = singles(type) ? 2 : 4;
  if (players.length !== needed || new Set(players.map(p => p.id)).size !== needed) return false;
  const genders = players.map(p => str(p.gender).toUpperCase());
  if (['MD', 'WD', 'XD', 'MS', 'WS'].includes(type) && genders.some(g => !['M', 'F'].includes(g))) return false;
  const okTeam = (team: any[]) => {
    const g = team.map(p => str(p.gender).toUpperCase());
    if (type === 'MD') return g.length === 2 && g.every(x => x === 'M');
    if (type === 'WD') return g.length === 2 && g.every(x => x === 'F');
    if (type === 'XD') return g.length === 2 && g.filter(x => x === 'M').length === 1 && g.filter(x => x === 'F').length === 1;
    if (type === 'MS') return g.length === 1 && g[0] === 'M';
    if (type === 'WS') return g.length === 1 && g[0] === 'F';
    return true;
  };
  return okTeam(teamA) && okTeam(teamB);
}
function syncLobbyPlayers(state: any, room: any, members: any[]) {
  let changed = false;
  const busy = new Set((state.matches || []).flatMap((m: any) => [...(m.teamA || []), ...(m.teamB || [])]));
  for (const e of members) {
    const phone = digits(e.phone);
    if (!phone || !e.ready || room?.kicked?.[phone]) continue;
    let p = state.players.find((x: any) => x.roomId === room.id && digits(x.phone) === phone);
    if (!p) {
      const old = state.players.find((x: any) => digits(x.phone) === phone) || {};
      p = {
        id: `p_lb_${room.id}_${phone}`, roomId: room.id, name: e.display_name || 'Khách', phone, lobbyMemberId: e.id,
        level: old.level || 'Trung Bình', group: old.group || '', gender: old.gender || 'U',
        ticketStartedAt: Date.now(), won: 0, lost: 0, redeemed: 0, playedCount: 0,
        approved: true, ticketPaid: false, ticketPaidAmt: 0, lostPaid: 0, waterPaidAmt: 0,
        redeemHistory: [], lastFinishedAt: 0, viaLobby: true,
      };
      if (old.dupr !== undefined) p.dupr = old.dupr;
      if (old.duprSingles !== undefined) p.duprSingles = old.duprSingles;
      if (old.duprDoubles !== undefined) p.duprDoubles = old.duprDoubles;
      state.players.push(p); changed = true;
    } else {
      if (p.lobbyMemberId !== e.id) { p.lobbyMemberId = e.id; changed = true; }
      if (!p.viaLobby || p.left) { p.viaLobby = true; p.left = false; delete p.manualReady; changed = true; }
    }
  }
  const here = new Set(members.map((e: any) => digits(e.phone)));
  for (const p of state.players) {
    if (p.roomId === room.id && p.viaLobby && !p.left && !here.has(digits(p.phone)) && !busy.has(p.id)) { p.left = true; changed = true; }
  }
  return changed;
}
function autoMatchRoom(state: any, room: any) {
  if (room.lobbyAuto === undefined) { room.lobbyAuto = true; room.autoDispatch = true; }
  if (!room.autoDispatch) return 0;
  let made = 0;
  for (let attempt = 0; attempt < 8; attempt++) {
    const busyIds = new Set((state.matches || []).flatMap((m: any) => [...(m.teamA || []), ...(m.teamB || [])]));
    const busyCourts = new Set((state.matches || []).map((m: any) => m.courtName));
    const court = roomCourts(room).find(c => !busyCourts.has(c));
    if (!court) break;
    const type = courtType(room, court);
    const required = singles(type) ? 2 : 4;
    let pool = state.players
      .filter((p: any) => p.roomId === room.id && p.approved !== false && !busyIds.has(p.id) && !p.left && ((p.viaLobby && p._lobbyReady === true) || (!p.viaLobby && p.manualReady === true)))
      .sort((a: any, b: any) => num(a.playedCount) - num(b.playedCount) || num(a.lastFinishedAt) - num(b.lastFinishedAt));
    const byGender = (g: string) => pool.filter((p: any) => str(p.gender).toUpperCase() === g);
    if (type === 'MS' || type === 'MD') pool = byGender('M');
    else if (type === 'WS' || type === 'WD') pool = byGender('F');
    else if (type === 'XD') pool = [...byGender('M').slice(0, 2), ...byGender('F').slice(0, 2)];
    if (pool.length < required) break;
    let teamA: any[], teamB: any[];
    if (singles(type)) {
      const selected = pool.slice(0, 2).sort((a: any, b: any) => effectiveDupr(b) - effectiveDupr(a));
      teamA = [selected[0]]; teamB = [selected[1]];
    } else {
      const selected = pool.slice(0, 4).sort((a: any, b: any) => (num(b.won) - num(b.lost)) - (num(a.won) - num(a.lost)));
      if (type === 'XD') {
        const men = selected.filter((p: any) => str(p.gender).toUpperCase() === 'M');
        const women = selected.filter((p: any) => str(p.gender).toUpperCase() === 'F');
        teamA = [men[0], women[0]]; teamB = [men[1], women[1]];
      } else { teamA = [selected[0], selected[3]]; teamB = [selected[1], selected[2]]; }
    }
    if (!matchValid(type, teamA, teamB)) break;
    const bet = Math.max(0, num(room.defaultBet));
    for (const p of [...teamA, ...teamB]) p.playedCount = num(p.playedCount) + 1;
    state.matches.push({ id: uid(), roomId: room.id, courtName: court, matchType: type,
      teamA: teamA.map(p => p.id), teamB: teamB.map(p => p.id), startedAt: Date.now(),
      betEnabled: bet > 0, betQty: bet });
    made++;
  }
  return made;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'POST required' }, 405);
  const cronSecret = Deno.env.get('PZ_DISPATCH_CRON_SECRET');
  if (!cronSecret || req.headers.get('x-cron-secret') !== cronSecret) return json({ error: 'Unauthorized' }, 401);
  const url = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceKey) return json({ error: 'Missing server configuration' }, 500);
  const supabase = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const requestedCourt = (await req.json().catch(() => ({})))?.court_code;
  const { data: states, error: stateError } = await supabase.from('peakzone_state')
    .select('court_code,data,revision').order('court_code');
  if (stateError) return json({ error: stateError.message }, 500);
  const targets = (states || []).filter((row: any) => !requestedCourt || str(row.court_code).toUpperCase() === str(requestedCourt).toUpperCase());
  const summary: any[] = [];
  for (const row of targets) {
    const courtCode = str(row.court_code).toUpperCase();
    // Read the persisted per-court mode; it remains active after midnight until
    // the owner explicitly starts the next xé vé day.
    const { data: mode, error: modeError } = await supabase.rpc('pz_lobby_mode_status', { p_court: courtCode });
    if (modeError || mode?.status !== 'ok') {
      summary.push({ court_code: courtCode, error: modeError?.message || `mode_status_${str(mode?.status || 'unknown')}`, skipped: 'mode_unavailable' });
      continue; // Fail closed: do not auto-create matches if the mode cannot be verified.
    }
    if (mode.social_lounge === true) {
      const { error } = await supabase.from('pz_lobby_members').update({ ready: false })
        .eq('court_code', courtCode).is('left_at', null);
      summary.push({ court_code: courtCode, skipped: 'social_lounge', ready_reset: !error, error: error?.message });
      continue;
    }
    const lockId = crypto.randomUUID();
    const { data: locked, error: lockError } = await supabase.rpc('pz_dispatch_claim', { p_court_code: courtCode, p_lock_id: lockId });
    if (lockError) { summary.push({ court_code: courtCode, error: lockError.message }); continue; }
    if (locked !== true) { summary.push({ court_code: courtCode, skipped: 'locked' }); continue; }
    try {
      let state = structuredClone(row.data || {});
      if (state.settings?.serverAutoDispatch !== true) { summary.push({ court_code: courtCode, skipped: 'not_enabled' }); continue; }
      state.rooms = Array.isArray(state.rooms) ? state.rooms : [];
      state.players = Array.isArray(state.players) ? state.players : [];
      state.matches = Array.isArray(state.matches) ? state.matches : [];
      const { data: members, error: memberError } = await supabase.from('pz_lobby_members')
        .select('id,room_code,phone,display_name,ready,last_seen,left_at')
        .eq('court_code', courtCode).is('left_at', null);
      if (memberError) throw memberError;
      let changed = false, matchesMade = 0;
      for (const room of state.rooms) {
        const roomCode = str(room.code).toUpperCase();
        const roomMembers = (members || []).filter((m: any) => str(m.room_code).toUpperCase() === roomCode)
          .map((m: any) => ({ ...m, online: Date.now() - new Date(m.last_seen).getTime() <= 60000 }));
        // Preserve the app's 60-second online rule. Offline-but-live sessions are not eligible.
        const eligibleMembers = roomMembers.filter((m: any) => m.ready && m.online);
        const allRoomMembers = roomMembers.map((m: any) => ({ ...m, ready: !!m.ready }));
        // syncRoom historically imports ready members, then getSmartQueue filters by online.
        if (syncLobbyPlayers(state, room, allRoomMembers)) changed = true;
        const readyPhones = new Set(eligibleMembers.map((m: any) => digits(m.phone)));
        for (const p of state.players) if (p.roomId === room.id && p.viaLobby) p._lobbyReady = readyPhones.has(digits(p.phone));
        const before = state.matches.length;
        const priorLobbyAuto = room.lobbyAuto, priorAutoDispatch = room.autoDispatch;
        matchesMade += autoMatchRoom(state, room);
        if (state.matches.length !== before || room.lobbyAuto !== priorLobbyAuto || room.autoDispatch !== priorAutoDispatch) changed = true;
      }
      // Internal eligibility marker must never be persisted in player records.
      for (const p of state.players) delete p._lobbyReady;
      if (changed || matchesMade > 0) {
        const { data: saved, error: saveError } = await supabase.rpc('peakzone_sync_state', {
          p_court_code: courtCode, p_data: state, p_expected_revision: Number(row.revision || 0),
        });
        if (saveError) throw saveError;
        const result = Array.isArray(saved) ? saved[0] : saved;
        if (!result?.ok) {
          summary.push({ court_code: courtCode, conflict: !!result?.conflict, message: result?.message || 'State revision conflict; retry next tick', matches: 0 });
          continue;
        }
      }
      summary.push({ court_code: courtCode, matches: matchesMade, synced: !!(changed || matchesMade) });
    } catch (error) {
      summary.push({ court_code: courtCode, error: error instanceof Error ? error.message : String(error) });
    } finally {
      try {
        const { error: releaseError } = await supabase.rpc('pz_dispatch_release', { p_court_code: courtCode, p_lock_id: lockId });
        if (releaseError) console.error('[pz-auto-dispatch] release lock failed:', releaseError.message);
      } catch (releaseError) {
        console.error('[pz-auto-dispatch] release lock exception:', releaseError);
      }
    }
  }
  return json({ ok: true, results: summary });
});
