'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const preflight = read('database/60_production_preflight_stage4_5.sql');
const backup = read('database/60A_backup_before_stage4_5.sql');
const migration = read('database/62_peakzone_pro_stage3_4_5_one_time_migration.sql');
const verify = read('database/63_post_migration_verify_stage3_4_5.sql');
const sql59 = read('database/59_peakzone_stage3_queue_and_dispatch.sql');
const sql61 = read('database/61_peakzone_stage4_5_tournament_dupr.sql');
const edgeA = read('supabase/functions/pz-auto-dispatch/index.ts');
const edgeB = read('supabase/functions/quick-pz-auto-dispatch/index.ts');
const lobby = read('assets/js/22-peakzone-lobby.js');
const tournamentUi = read('assets/js/27-peakzone-tournaments.js');
const bridge = read('assets/js/peakzone-dupr-match-bridge.js');
const html = read('index.html');

// These are source-contract tests, not a substitute for running SQL on production.
test('production preflight is read-only and uses the fixed foreign-key ORDER BY expression', () => {
  const executable = preflight.replace(/--.*$/gm, '');
  assert.doesNotMatch(executable, /\b(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP|TRUNCATE)\b/i);
  assert.match(preflight, /ORDER BY conrelid::regclass::text, conname;/);
  assert.doesNotMatch(preflight, /ORDER BY table_name::text, conname;/);
});

test('targeted backup includes queue, guest sessions, tournament and legacy player data', () => {
  for (const table of ['pz_tournaments','pz_tournament_matches','pz_lobby_members','guest_sessions','peakzone_state']) {
    assert.ok(backup.includes(table), `backup must include ${table}`);
  }
  assert.match(backup, /CREATE TABLE IF NOT EXISTS pz_backups\.snapshot_manifest/);
  assert.match(backup, /REVOKE ALL ON SCHEMA pz_backups FROM PUBLIC, anon, authenticated, service_role/);
  assert.match(backup, /RAISE EXCEPTION 'Snapshot stopped/);
});

test('combined migration is exactly one transaction and includes queue plus tournament stages', () => {
  assert.equal((migration.match(/^BEGIN;$/gm) || []).length, 1);
  assert.equal((migration.match(/^COMMIT;$/gm) || []).length, 1);
  assert.match(migration, /STAGE 3: QUEUE \/ DISPATCH/);
  assert.match(migration, /STAGE 4\/5: TOURNAMENT DUPR/);
  assert.match(migration, /CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_tournament_dupr_events_match_id/);
});

test('two dispatch workers share one per-court server lease', () => {
  assert.match(sql59, /court_code text PRIMARY KEY/);
  assert.match(sql59, /ON CONFLICT \(court_code\) DO UPDATE/);
  assert.match(sql59, /WHERE public\.pz_dispatch_locks\.expires_at < now\(\)/);
  assert.match(sql59, /coalesce\(auth\.role\(\), ''\) <> 'service_role'/);
  for (const source of [edgeA, edgeB]) {
    assert.match(source, /pz_dispatch_claim/);
    assert.match(source, /pz_dispatch_release/);
    assert.match(source, /p_expected_revision/);
  }
});

test('concurrent result confirmations serialize on the match row and are guarded by UNIQUE match_id', () => {
  const lockMatch = sql61.indexOf('FROM public.pz_tournament_matches\n  WHERE id=p_match_id\n  FOR UPDATE;');
  const checkEvent = sql61.indexOf('FROM public.pz_tournament_dupr_events\n  WHERE match_id=p_match_id\n  FOR UPDATE;');
  assert.ok(lockMatch >= 0 && checkEvent > lockMatch, 'match row must be locked before checking event state');
  assert.match(sql61, /CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_tournament_dupr_events_match_id ON public\.pz_tournament_dupr_events\(match_id\)/);
  assert.match(sql61, /IF v_existing_found AND v_existing\.status IN \('applied','skipped_unlinked'\)/);
});

test('legacy DUPR data is preserved and old completed tournament matches are not auto-rated', () => {
  assert.match(sql61, /v_mode='doubles' AND coalesce\(v_player->>'dupr',''\)/);
  assert.match(sql61, /Trận này đã có kết quả trước khi bật DUPR Engine mới/);
  assert.match(sql61, /status IN \('completed','forfeit'\)/);
  assert.match(migration, /queue_session_id = gen_random_uuid\(\)/);
  assert.doesNotMatch(migration, /UPDATE public\.pz_tournament_matches\s+SET\s+score_a\s*=\s*2\.5/i);
});

test('multi-device queue recovery keeps a stable row/session and Realtime has polling fallback', () => {
  assert.match(sql59, /ADD COLUMN IF NOT EXISTS queue_session_id uuid/);
  assert.match(sql59, /queue_session_id=coalesce\(target\.queue_session_id,gen_random_uuid\(\)\)/);
  assert.match(sql59, /PERFORM pg_advisory_xact_lock/);
  assert.match(lobby, /queueSessionId/);
  assert.match(tournamentUi, /postgres_changes/);
  assert.match(tournamentUi, /setInterval/);
});

test('pause is explicit, offline remains display-only, and queue state stays separate from payment', () => {
  for (const source of [edgeA, edgeB]) {
    assert.match(source, /roomMembers\.filter\(\(m: any\) => m\.ready/);
    assert.doesNotMatch(source, /eligibleMembers\s*=\s*roomMembers\.filter\([^\n]*online/);
  }
  assert.match(sql59, /queue_status=CASE WHEN target\.ready OR target\.queue_status IN \('active','in_match'\) THEN 'paused'/);
  assert.match(lobby, /p_ready: on/);
});

test('tournament result, revert, audit, RLS and live roster actions are server-side', () => {
  for (const fn of ['pz_tournament_record_result_atomic','pz_tournament_revert_result_atomic','pz_tournament_forfeit_result_atomic']) {
    assert.ok(sql61.includes(`public.${fn}`), `${fn} must exist`);
  }
  assert.match(sql61, /ENABLE ROW LEVEL SECURITY/);
  assert.match(sql61, /pz_tournament_dupr_audit_append_only/);
  assert.match(sql61, /REVOKE ALL ON public\.pz_tournament_dupr_events FROM PUBLIC, anon, authenticated/);
  assert.match(verify, /UNIQUE_MATCH_GUARD/);
  assert.match(verify, /AUDIT_IMMUTABILITY/);
  assert.match(tournamentUi, /append_roster/);
});

test('DUPR engine bridge remains shared by xé vé; display uses the match format', () => {
  assert.match(html, /peakzone-dupr-engine\.js/);
  assert.match(html, /peakzone-dupr-match-bridge\.js/);
  assert.match(bridge, /source: 'xeve'/);
  assert.match(read('assets/js/peakzone-dupr-display.js'), /function matchMode/);
});
