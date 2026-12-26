const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const ui = read('assets/js/27-peakzone-tournaments.js');
const edge = read('supabase/functions/pz-tournaments/index.ts');
const sql = read('database/61_peakzone_stage4_5_tournament_dupr.sql');
const preflight = read('database/60_production_preflight_stage4_5.sql');
const backup = read('database/60A_backup_before_stage4_5.sql');
const combinedMigration = read('database/62_peakzone_pro_stage3_4_5_one_time_migration.sql');
const engine = read('assets/js/peakzone-dupr-engine.js');
const profileEdge = edge.split('async function duprForProfile')[1]?.split('function isDoubles')[0] || '';
const core = read('assets/js/01-core-app.js');
const html = read('index.html');

function ok(condition, message) { if (!condition) throw new Error(message); }

// Six separate owner tabs and six public sections.
ok(ui.includes("const adminTabs=[['overview','Tổng quan'],['athletes','Vận động viên'],['groups','Chia bảng'],['schedule','Lịch đấu'],['results','Kết quả'],['bracket','Sơ đồ']]"), 'Admin must expose six distinct tournament tabs.');
ok(ui.includes("const tabs=[['overview','Thông tin giải'],['athletes','Vận động viên'],['groups','Bảng đấu'],['schedule','Lịch thi đấu'],['results','Kết quả'],['bracket','Sơ đồ đấu']]"), 'Public tournament page must expose six sections.');
ok(ui.includes("const tabs=[['overview','Tổng quan'],['athletes','Vận động viên'],['groups','Bảng đấu'],['schedule','Lịch thi đấu'],['results','Kết quả'],['bracket','Sơ đồ đấu']]"), 'Guest dashboard must expose six sections.');

// Confirming any group/knockout result invokes the same atomic server function.
ok(edge.includes("if(action==='record_result')"), 'Missing result endpoint.');
ok(edge.includes("'pz_tournament_record_result_atomic'"), 'Tournament result endpoint must call atomic DUPR RPC.');
ok(profileEdge.includes('const singles=valid(match?.duprSingles);'), 'Tournament profile must not fall back from singles to legacy doubles rating.');
ok(profileEdge.includes('const doubles=valid(match?.duprDoubles) ?? general;'), 'Legacy rating may be used only as the doubles fallback.');
ok(edge.includes("if(action==='revert_result')"), 'Missing result revert endpoint.');
ok(edge.includes("'pz_tournament_revert_result_atomic'"), 'Revert endpoint must call atomic revert RPC.');
ok(edge.includes("if(action==='forfeit_match')"), 'Missing forfeit endpoint.');
ok(sql.includes('CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_tournament_dupr_events_match_id ON public.pz_tournament_dupr_events(match_id)'), 'DUPR events must have a database UNIQUE match_id index.');
ok(sql.includes('match_id uuid NOT NULL REFERENCES public.pz_tournament_matches(id) ON DELETE RESTRICT'), 'DUPR event history must protect parent match deletion.');
ok(sql.includes('FOR UPDATE'), 'SQL must serialize concurrent match/result writes.');
ok(sql.includes('revision=coalesce(revision,0)+1,updated_at=now()'), 'DUPR writes must increment state revision for multi-device conflict detection.');
ok(sql.includes("CHECK (stage IN ('group','knockout'))"), 'Both group and knockout stages must be supported.');
ok(sql.includes("CASE WHEN v_count<=4 THEN 0.06 WHEN v_count<=14 THEN 0.04 WHEN v_count<=29 THEN 0.03 ELSE 0.02 END"), 'SQL must use the agreed reduced K values.');
ok(engine.includes("0.06") && engine.includes("0.04") && engine.includes("0.03") && engine.includes("0.02"), 'Engine must contain reduced K thresholds.');
ok(sql.includes("'peakzone-dupr-v1.2.0'"), 'SQL history algorithm version must match Engine.');
ok(sql.includes("'algorithmVersion','peakzone-dupr-v1.2.0'"), 'Per-player history must record the current engine version.');
ok(sql.includes("'reversed'"), 'DUPR events must retain reversed status rather than be deleted.');
ok(sql.includes("INSERT INTO public.pz_tournament_dupr_audit"), 'DUPR audit log is required.');
ok(sql.includes('pz_tournament_dupr_audit_append_only') && sql.includes('BEFORE TRUNCATE ON public.pz_tournament_dupr_audit'), 'DUPR audit log must be append-only.');
ok(sql.includes('GRANT SELECT ON public.pz_tournament_dupr_events TO service_role') && !sql.includes('GRANT ALL ON public.pz_tournament_dupr_events TO service_role'), 'Service role must read events but cannot directly alter them.');
ok(sql.includes('pz_tournament_revert_result_atomic'), 'Atomic result rollback RPC is required.');
ok(sql.includes('CREATE TABLE IF NOT EXISTS public.pz_tournament_dupr_audit'), 'DUPR audit table is required.');
ok(sql.includes('ENABLE ROW LEVEL SECURITY'), 'RLS must be enabled.');
ok(sql.includes('REVOKE ALL ON public.pz_tournament_dupr_events FROM PUBLIC, anon, authenticated'), 'DUPR event writes must not be exposed to browser roles.');
ok(sql.includes('GRANT EXECUTE ON FUNCTION public.pz_tournament_record_result_atomic'), 'Atomic RPC must be granted to service_role.');

// Live roster append is allowed while the tournament is open/in progress;
// if knockout has begun, the current bracket is preserved and the entrant is queued roster-only.
ok(sql.includes("v_tournament.status NOT IN ('registration_open','in_progress')"), 'Live append must be constrained to open/in-progress tournaments.');
ok(sql.includes("v_late_append := coalesce(v_cat.bracket_locked,false) OR EXISTS"), 'Late entrants must not mutate a locked/live knockout bracket.');
ok(sql.includes("'pending_group_assignment',v_late_append"), 'Late entrants must be explicitly marked for safe pending assignment.');
ok(edge.includes("if(action==='append_roster')"), 'Append roster endpoint is missing.');
const appendBlock = edge.split("if(action==='append_roster')")[1]?.split("if(action===")[0] || '';
ok(!appendBlock.includes('cat.bracket_locked) return json') && !appendBlock.includes('if(cat.bracket_locked)'), 'Edge layer must not block add-participant operation for a live tournament.');
ok(ui.includes('Thêm người vào giải đang mở'), 'UI must show live add-participant controls.');

// Clicking/opening public tournament area force-loads live tournament data without a manual refresh.
ok(ui.includes("renderGuestTournamentSection(true)"), 'Guest tournament navigation must force-load current data.');
ok(ui.includes('whenever the tournament entry point is opened'), 'Opening the tournament list must fetch a fresh server snapshot.');
ok(!ui.includes('if(Date.now()-publicListCacheAt<30000)return;'), 'Opening the tournament list must not return stale cache without a fresh read.');
ok(ui.includes("renderAdminShell(true)"), 'Owner tournament navigation must force-load current data.');
ok(ui.includes('window.setInterval(()=>{if(document.visibilityState===\'hidden\')return;'), 'Tournament views must support background refresh while visible.');
ok(ui.includes("window.setInterval"), 'Live refresh is required.');

// Admin can enter scores for pending matches in Results, while public result section only shows finished matches.
ok(ui.includes("if(view==='results'&&!owner)ms=ms.filter(m=>['completed','forfeit'].includes(m.status));"), 'Admin Results tab must retain pending fixtures and score-entry forms.');
ok(ui.includes('Xác nhận kết quả & cập nhật DUPR'), 'Result form must clearly confirm result and DUPR update.');

// Shared engine in xé vé; no second independent local Elo implementation.
ok(core.includes('bridge.applyMatch(engine'), 'Queue matches must use the shared DUPR engine bridge.');
ok(!core.includes('K * (actual - expected) * margin'), 'Legacy duplicate DUPR formula must not remain in core app.');

// Production inspection script is read-only; snapshot script copies data and is kept separate.
ok(!/\b(CREATE|ALTER|INSERT|UPDATE|DELETE|DROP|TRUNCATE)\b/i.test(preflight.replace(/--.*$/gm, '')), 'Production preflight must remain read-only.');
ok(backup.includes('CREATE TABLE') && backup.includes('CREATE SCHEMA IF NOT EXISTS pz_backups'), 'Backup script must create a private data snapshot.');
ok(backup.includes('pz_tournament_matches') && backup.includes('peakzone_state') && backup.includes('pz_lobby_members'), 'Targeted snapshot must include tournament, player and queue data.');
ok(preflight.includes("('peakzone_state', ARRAY['court_code','data','revision','updated_at'])"), 'Preflight must verify revision fields before concurrent-safe writes.');
ok(preflight.includes("('pz_lobby_members', ARRAY['id','session_id','court_code','room_code','phone','display_name','token_hash','ready','joined_at','last_seen','left_at','time_slots','queue_status','queue_started_at'])"), 'Preflight must verify queue schema before Stage 3 migration.');
ok(combinedMigration.includes('SQL59') && combinedMigration.includes('SQL61'), 'Combined migration must include queue and tournament database stages.');
ok(combinedMigration.match(/\nBEGIN;/g)?.length === 1 && combinedMigration.match(/\nCOMMIT;/g)?.length === 1, 'Combined migration must use one atomic transaction.');

// Engine version and script cache bust are aligned.
ok(engine.includes('peakzone-dupr-v1.2.0'), 'Current shared DUPR Engine v1.2.0 is required.');
ok(sql.includes('ELSE 2.000 END;'), 'Tournament RPC must initialize unranked players at 2.000.');
ok(html.match(/27-peakzone-tournaments\.js\?v=\d{8}-[a-z0-9-]+/), 'Tournament script cache-buster must be bumped.');
const effectiveDuprInline = html.split("function effectiveDupr(p, mode = 'doubles')")[1]?.split('function duprReliability')[0] || '';
ok(effectiveDuprInline.includes('if (!isSingles && Number.isFinite(Number(p?.dupr))'), 'Inline runtime must never reuse legacy doubles rating for singles.');

console.log('PASS: Stage 4 tournament tabs, public live loading, live roster, atomic per-match DUPR, rollback, audit, RLS, production preflight, backup, and shared Engine integration.');
