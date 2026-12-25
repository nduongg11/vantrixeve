'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const Engine = require('../assets/js/peakzone-dupr-engine.js');
const Bridge = require('../assets/js/peakzone-dupr-match-bridge.js');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/pz-auto-dispatch/index.ts'), 'utf8');
const quickEdge = fs.readFileSync(path.join(root, 'supabase/functions/quick-pz-auto-dispatch/index.ts'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'database/59_peakzone_stage3_queue_and_dispatch.sql'), 'utf8');
const baseQueueSql = fs.readFileSync(path.join(root, 'database/56_peakzone_waiting_queue_persistence.sql'), 'utf8');

function playersSingles() {
  return [
    { id: 'A', name: 'A', dupr: 3.5, duprSingles: 3.5, duprSinglesMatches: 0, duprDoubles: 4.2, duprDoublesMatches: 12 },
    { id: 'B', name: 'B', dupr: 3.5, duprSingles: 3.5, duprSinglesMatches: 0, duprDoubles: 3.9, duprDoublesMatches: 21 }
  ];
}

test('confirmed xé vé singles results use the shared engine and current K schedule', () => {
  const players = playersSingles();
  const match = { id: 'xeve-s1', matchType: 'S', teamA: ['A'], teamB: ['B'] };
  const result = Bridge.applyMatch(Engine, players, match, { a: 11, b: 8 }, { playedAt: '2026-12-25T12:00:00.000Z' });
  assert.equal(result.status, 'applied');
  assert.equal(result.event.source, 'xeve');
  assert.equal(result.event.mode, 'singles');
  const a = result.players.find(p => p.id === 'A');
  const b = result.players.find(p => p.id === 'B');
  assert.equal(a.duprSingles, 3.528);
  assert.equal(b.duprSingles, 3.472);
  assert.equal(a.duprSinglesMatches, 1);
  assert.equal(a.duprDoubles, 4.2);
  assert.equal(a.duprDoublesMatches, 12);
  assert.equal(a.dupr, 3.5, 'singles must not overwrite the legacy/doubles alias');
});

test('confirmed doubles results update each player with their own K and preserve singles', () => {
  const players = [
    { id: 'A1', duprDoubles: 3.5, duprDoublesMatches: 0, duprSingles: 3.2, duprSinglesMatches: 9 },
    { id: 'A2', duprDoubles: 3.5, duprDoublesMatches: 30, duprSingles: 3.4, duprSinglesMatches: 6 },
    { id: 'B1', duprDoubles: 3.5, duprDoublesMatches: 5, duprSingles: 3.6, duprSinglesMatches: 7 },
    { id: 'B2', duprDoubles: 3.5, duprDoublesMatches: 15, duprSingles: 3.8, duprSinglesMatches: 8 }
  ];
  const result = Bridge.applyMatch(Engine, players,
    { id: 'xeve-d1', matchType: 'OD', teamA: ['A1', 'A2'], teamB: ['B1', 'B2'] },
    { a: 11, b: 8 }, {});
  const updates = result.calculation.playerUpdates;
  assert.deepEqual(updates.map(x => x.k), [.06, .02, .04, .03]);
  assert.notEqual(result.players.find(p => p.id === 'A1').duprDoubles, result.players.find(p => p.id === 'A2').duprDoubles);
  assert.equal(result.players.find(p => p.id === 'A1').duprSingles, 3.2);
  assert.equal(result.players.find(p => p.id === 'A1').dupr, result.players.find(p => p.id === 'A1').duprDoubles);
});

test('no exact score means no fabricated M or DUPR movement', () => {
  const result = Bridge.applyMatch(Engine, playersSingles(),
    { id: 'xeve-no-score', matchType: 'S', teamA: ['A'], teamB: ['B'] }, null, {});
  assert.equal(result.status, 'pending_score');
  assert.match(result.reason, /hệ số M/);
});

test('same match_id cannot be applied twice through bridge', () => {
  const players = playersSingles();
  const match = { id: 'xeve-once', matchType: 'S', teamA: ['A'], teamB: ['B'] };
  const first = Bridge.applyMatch(Engine, players, match, { a: 11, b: 8 }, {});
  assert.throws(() => Bridge.applyMatch(Engine, first.players, match, { a: 11, b: 8 }, { processedMatchIds: ['xeve-once'] }), { code: 'DUPLICATE_MATCH' });
});

test('index connects finishMatch to the bridge and persists event/idempotency metadata', () => {
  assert.ok(html.includes('peakzone-dupr-match-bridge.js'), 'bridge script must load after engine');
  assert.ok(html.includes('applyPeakZoneDuprMatch(m, finalScore, now)'), 'finishMatch must call the shared engine bridge');
  assert.ok(html.includes('duprProcessedMatchIds'), 'processed match ids must persist in application state');
  assert.ok(html.includes('duprEvents.push(event)'), 'engine events must persist in application state');
  assert.ok(html.includes('duprAlgorithmVersion'), 'match log must record algorithm version');
  assert.ok(!html.includes('applyDuprMatchUpdate(winPlayers, losePlayers'), 'legacy local DUPR formula must not be used for xé vé results');
});

test('offline is display metadata only; explicit ready controls eligibility in both dispatchers', () => {
  for (const source of [edge, quickEdge]) {
    assert.match(source, /roomMembers\.filter\(\(m: any\) => m\.ready && !room\?\.kicked/);
    assert.doesNotMatch(source, /eligibleMembers\s*=\s*roomMembers\.filter\([^\n]*online/);
    assert.match(source, /const eligibleMembers = roomMembers\.filter/);
    assert.match(source, /lobbyOnline/);
    assert.match(source, /stableMatchId\(courtCode, room, court, type, selectedPlayers\)/);
    assert.match(source, /queue_session_id/);
    assert.match(source, /syncMemberMatchStatuses/);
  }
});

test('stable dispatch IDs and optimistic state revision protect against duplicate matches', () => {
  assert.ok(edge.includes('function stableMatchId('));
  assert.ok(edge.includes('if ((state.matches || []).some((m: any) => str(m.id) === matchId)) break;'));
  assert.ok(edge.includes("p_expected_revision: Number(row.revision || 0)"));
  assert.ok(sql.includes("now() + interval '5 minutes'"));
  assert.ok(sql.includes('pz_dispatch_heartbeat'));
});

test('SQL persists a separate queue session and preserves it through pause/device resume', () => {
  assert.ok(sql.includes('ADD COLUMN IF NOT EXISTS queue_session_id uuid'));
  assert.match(sql, /queue_session_id=coalesce\(target\.queue_session_id,gen_random_uuid\(\)\)/);
  assert.match(sql, /queue_session_id=CASE WHEN social OR was_left THEN NULL ELSE target\.queue_session_id END/);
  assert.match(sql, /'queue_session_id',lm\.queue_session_id/);
  assert.match(sql, /'queue_session_id', member_row\.queue_session_id/);
  assert.ok(sql.includes("queue_status='left'"));
  assert.ok(sql.includes("THEN 'paused'"));
});

test('offline/expired ping does not mark the player left or clear ready', () => {
  const pingBlock = baseQueueSql.slice(baseQueueSql.indexOf('CREATE OR REPLACE FUNCTION public.pz_lobby_ping'), baseQueueSql.indexOf('IF social THEN'));
  assert.ok(pingBlock.includes("'status','session_expired','ready',m.ready"));
  assert.doesNotMatch(pingBlock, /SET\s+left_at\s*=|SET\s+ready\s*=\s*false/i);
  assert.ok(sql.includes('Offline presence never changes ready/left/session state'));
});

test('pause/resume remains an explicit guest action and keeps current match intact', () => {
  assert.ok(lobby.includes("else if (d.do === 'start') setReady(!me.ready)"));
  assert.ok(lobby.includes("p_ready: on"));
  assert.ok(sql.includes("queue_status=CASE WHEN target.ready OR target.queue_status IN ('active','in_match') THEN 'paused'"));
  assert.ok(lobby.includes('queueSessionId'));
  assert.ok(lobby.includes("e.queue_status === 'in_match'"));
});


test('new DUPR history/events/audit records have stable ids for multi-device merge', () => {
  const result = Bridge.applyMatch(Engine, playersSingles(),
    { id: 'xeve-history-id', matchType: 'S', teamA: ['A'], teamB: ['B'] },
    { a: 11, b: 8 }, {});
  const player = result.players.find(p => p.id === 'A');
  assert.equal(player.duprHistory.at(-1).id, 'dupr:xeve-history-id:A');
  assert.match(html, /id: `dupr-event:\$\{matchId\}`/);
  assert.match(html, /id: `dupr-audit:\$\{matchId\}`/);
  assert.match(html, /dupr-legacy:\$\{player\.id\}/);
});

test('server dispatcher owns auto matchmaking; browser cannot start a competing auto-match', () => {
  assert.match(html, /if \(state\.settings\?\.serverAutoDispatch === true\)\s*\{[\s\S]*?không tạo trận thủ công trùng lượt chờ/);
  assert.match(edge, /pz_dispatch_claim/);
  assert.match(quickEdge, /pz_dispatch_claim/);
});

test('SQL59 provisions protected dispatch lock table and exact release/heartbeat RPCs', () => {
  assert.match(sql, /CREATE TABLE IF NOT EXISTS public\.pz_dispatch_locks/);
  assert.match(sql, /ALTER TABLE public\.pz_dispatch_locks ENABLE ROW LEVEL SECURITY/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.pz_dispatch_release/);
  assert.match(sql, /CREATE OR REPLACE FUNCTION public\.pz_dispatch_heartbeat/);
  assert.match(sql, /GRANT EXECUTE ON FUNCTION public\.pz_dispatch_release\(text,uuid\) TO service_role/);
});

test('session completion is not triggered by offline presence or browser closure', () => {
  assert.match(edge, /online is display-only[\s\S]*eligibleMembers = roomMembers\.filter\(\(m: any\) => m\.ready/);
  assert.doesNotMatch(edge, /if \(!m\.online\)[\s\S]{0,160}queue_status:\s*'completed'/);
  assert.doesNotMatch(edge, /last_seen[\s\S]{0,180}queue_status:\s*'completed'/);
  assert.match(sql, /No left_at\/ready mutation: a user can sign in again and resume this row|left_at=NULL/);
});


test('owner waiting display also requires explicit ready=true and never infers eligibility from queue_status', () => {
  assert.match(lobby, /const ready = truthy\(e\.ready\) && e\.queue_status !== 'in_match'/);
  assert.doesNotMatch(lobby, /truthy\(e\.ready\)\s*\|\|\s*e\.queue_status === 'active'/);
});
