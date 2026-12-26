const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');

const core = read('assets/js/01-core-app.js');
const finance = read('assets/js/02-business-finance.js');
const lobby = read('assets/js/22-peakzone-lobby.js');
const lobbyRoot = read('22-peakzone-lobby.js');
const lobbyNested = read('assets/js/assets/js/22-peakzone-lobby.js');
const dispatch = read('supabase/functions/pz-auto-dispatch/index.ts');
const quickDispatch = read('supabase/functions/quick-pz-auto-dispatch/index.ts');
const sql69 = read('database/69_peakzone_ticket_billing_start_guard.sql');
const sql70 = read('database/70_peakzone_daily_attendance_social_lounge.sql');
const sql72 = read('database/72_peakzone_ticket_once_per_customer_daily.sql');
const poster = read('assets/js/27-peakzone-tournaments.js');
const tournamentEdge = read('supabase/functions/pz-tournaments/index.ts');

// The three deployed/source mirrors of the lobby module must never drift.
assert.equal(lobbyRoot, lobby, 'root and assets/js lobby source mirrors must match');
assert.equal(lobbyNested, lobby, 'nested lobby source mirror must match');

// Only a server timestamp written by the explicit ready/start RPC can bill a ticket.
assert.match(core, /ticketStartVerified === true && p\?\.ticketChargeProof === 'supabase_ticket_started_at'/);
assert.match(core, /const ticket = ticketEligible \? roomTicket : 0/);
assert.match(core, /const ticketDue = ticketEligible && !ticketPaidToday \? ticket : 0/);
assert.match(finance, /const ticketAmt = p \? billOf\(p\)\.ticket : 0/);
assert.doesNotMatch(finance, /billOf\(p\)\.ticket \|\| getRoom\(p\)\?\.ticketPrice/, 'finance must not infer a ticket fee from room price');
assert.match(lobby, /rpc\('pz_lobby_ready', \{ p_token: me\.token, p_ready: on \}\)/);
assert.match(lobby, /p\.ticketChargeStartedAt = 0; p\.ticketStartVerified = false; delete p\.ticketChargeProof/);
assert.match(dispatch, /ticketChargeProof: e\.ticket_started_at[\s\S]{0,180}supabase_ticket_started_at/);
assert.match(dispatch, /ticketStartVerified = false; delete p\.ticketChargeProof/);
assert.match(quickDispatch, /ticketStartVerified = false; delete p\.ticketChargeProof/);
assert.match(sql69, /ticket_started_at=CASE[\s\S]*THEN now\(\)/);

// Server-enforced one ticket per customer/court/VN day, even across rooms/devices.
assert.match(sql72, /CREATE TABLE IF NOT EXISTS public\.pz_lobby_daily_ticket_charges/);
assert.match(sql72, /PRIMARY KEY \(court_code, phone_hash, billing_day\)/);
assert.match(sql72, /pg_advisory_xact_lock\(hashtextextended/);
assert.match(sql72, /ON CONFLICT \(court_code,phone_hash,billing_day\) DO NOTHING/);
assert.match(sql72, /ticket_started_at=CASE WHEN v_first_member_id=target\.id THEN v_first_started_at ELSE NULL END/);
assert.match(sql72, /Pausing never deletes the daily ticket ledger/);
assert.match(sql72, /Asia\/Ho_Chi_Minh/);
assert.doesNotMatch(sql72, /phone\s+text\s+NOT NULL/i, 'daily ledger must not store raw phone numbers');

// Daily attendance and social-only lounge are separate; social users remain in room but no queue.
assert.match(sql70, /p_attendance_mode text/);
assert.match(sql70, /mode NOT IN \('playing','social'\)/);
assert.match(sql70, /attendance_date IS DISTINCT FROM v_today/);
assert.match(sql70, /is_social_only/);
assert.match(sql70, /attendance_required/);
assert.match(lobby, /data-attendance-mode="social"/);
assert.match(lobby, /KHÔNG ĐÁNH · VÀO SẢNH XEM\/GIAO LƯU/i);
assert.match(lobby, /truthy\(e\.is_social_only\)/);
assert.match(lobby, /attendance_date/);

// A single current poster is generated from clean photography + vector text; the sample
// poster is never used as a flattened background, so sample text cannot bleed through.
assert.match(poster, /pzt-summary-poster/);
assert.match(poster, /visibleTournamentGallery/);
assert.match(poster, /legacyPosterName/);
assert.match(poster, /isLegacyPoster/);
assert.match(poster, /poster kết quả/i);
assert.match(poster, /summary_publish/);
assert.match(tournamentEdge, /replaced_previous:true/);
assert.match(poster, /DUPR SNAPSHOT:/i);
assert.match(poster, /category\.champion/);
assert.match(poster, /category\.runner_up/);
assert.match(poster, /CHUNG KẾT/);
assert.match(poster, /01 poster đang chọn/);
assert.match(poster, /clearPosterPreviewForSwitch/);
assert.match(poster, /uniqueTournamentIds/);
assert.match(poster, /frameVariant===1/);
assert.match(poster, /frameVariant===2/);
assert.match(poster, /vantri-poster-court-background\.webp/);
assert.match(poster, /peakzone-v3-transparent-192\.png/);
assert.doesNotMatch(poster, /drawImage\(template/);
assert.doesNotMatch(poster, /vantri-results-template\.webp/);
assert.ok(fs.existsSync(path.join(root, 'assets/images/vantri-poster-court-background.webp')));
assert.ok(fs.existsSync(path.join(root, 'assets/icons/peakzone-v3-transparent-192.png')));

console.log('PASS: ticket billing only on explicit server start; once per player/court/VN day; social-only and midnight attendance; data-driven single poster with per-event frame variants and no flattened sample overlay.');
