const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const lobby = read('assets/js/22-peakzone-lobby.js');
const core = read('assets/js/01-core-app.js');
const tournament = read('assets/js/27-peakzone-tournaments.js');
const tournamentsFn = read('supabase/functions/pz-tournaments/index.ts');
const sql69 = read('database/69_peakzone_ticket_billing_start_guard.sql');
const sql70 = read('database/70_peakzone_daily_attendance_social_lounge.sql');
const sql71 = read('database/71_peakzone_tournament_soft_delete.sql');
const checks = [
  ['Ticket fee requires an explicitly verified server timestamp', core.includes("p?.ticketStartVerified === true && p?.ticketChargeProof === 'supabase_ticket_started_at' && startedAt > 0") && /ticket_started_at/.test(sql69)],
  ['Old stale charge flags are cleared when server has no ticket_started_at', /delete p.ticketChargeProof/.test(lobby) && /p\.ticketStartVerified !== false/.test(lobby)],
  ['Manual owner-added player gets a VN attendance date but no ticket timestamp', /attendanceSource: 'owner_manual'/.test(core) && !/ticketStartVerified:\s*true/.test(core.slice(core.indexOf('const newP ='), core.indexOf('const newP =') + 1600))],
  ['No-play visitors can choose social-only attendance', /data-attendance-mode="social"/.test(lobby) && /p_attendance_mode:\s*modeChoice\.mode/.test(lobby)],
  ['Social-only visitors remain lounge members but cannot enter the queue', /is_social_only/.test(sql70) && /attendance_required/.test(sql70) && /truthy\(e\.is_social_only\)/.test(lobby)],
  ['Attendance day uses Asia/Ho_Chi_Minh and resets by date', /Asia\/Ho_Chi_Minh/.test(sql70) && /attendance_date IS DISTINCT FROM v_today/.test(sql70)],
  ['No-play choice leaves chat / boardrooms / calls tabs available', /\['boardrooms', '♟ Phòng cờ'\]/.test(lobby) && /\['chat', '💬 Chat'\]/.test(lobby) && /\['call', '📹 Mic\/Video'\]/.test(lobby)],
  ['Poster is data-driven and rebuilt from clean court photo (not flattened sample)', /vantri-poster-court-background\.webp/.test(tournament) && /width=1122,height=1402/.test(tournament) && /DUPR SNAPSHOT:/i.test(tournament) && /CHUNG KẾT/.test(tournament) && /uniqueTournamentIds/.test(tournament) && /frameVariant===1/.test(tournament) && /frameVariant===2/.test(tournament) && !/vantri-results-template\.webp/.test(tournament) && /pzt-summary-poster/.test(tournament)],
  ['Poster publishing overwrites the single summary poster', /api\('summary_publish'/.test(tournament) && !/gallery_add',\{tournament_id:currentId,media_path:uploaded\.path,mime:'image\/png'/.test(tournament)],
  ['Old poster items are hidden from the gallery', /visibleTournamentGallery\(d\.gallery\)/.test(tournament) && /poster kết quả/.test(tournament.toLowerCase())],
  ['Tournament delete preserves history through soft-delete', /soft_delete|deleted_at/.test(tournamentsFn) && /deleted_at:now/.test(tournamentsFn) && /deleted_at/.test(sql71) && !/db\.from\('pz_tournaments'\)\.delete\(\)\.eq\('id',id\)/.test(tournamentsFn)],
  ['Soft-deleted tournaments are excluded from list and detail', /\.is\('deleted_at',null\)/.test(tournamentsFn)],
  ['CORS includes vantrixeve.netlify.app and community probe uses call_id', /https:\/\/vantrixeve\.netlify\.app/.test(read('supabase/functions/pz-community/index.ts')) && /probe\('pz_call_push_invites','call_id'\)/.test(read('supabase/functions/pz-community/index.ts'))],
  ['Safe area uses viewport-fit=cover and env safe-area inset', /viewport-fit=cover/.test(read('index.html')) && /safe-area-inset-bottom/.test(read('index.html'))],
];
let failures=0;
for (const [name, ok] of checks) { console.log(`${ok?'PASS':'FAIL'} ${name}`); if(!ok) failures++; }
console.log(`\n${checks.length-failures}/${checks.length} checks passed`);
if(failures) process.exit(1);
