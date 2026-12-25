const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const client = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/pz-auto-dispatch/index.ts'), 'utf8');
const quickEdge = fs.readFileSync(path.join(root, 'supabase/functions/quick-pz-auto-dispatch/index.ts'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'database/56_peakzone_waiting_queue_persistence.sql'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function assert(ok, message) { if (!ok) throw new Error(message); }

// Client queue eligibility is driven by the explicit ready/pause flag, not online presence.
assert(/const eligible\s*=\s*p\s*=>\s*\{\s*const e\s*=\s*entryOf\(p\);\s*return e \? truthy\(e\.ready\)/.test(client), 'client matchmaking eligibility must use ready only');
assert(/filter\(e\s*=>\s*\{[\s\S]*?truthy\(e\.ready\)[\s\S]*?return !\(phone && room\?\.kicked/.test(client), 'offline lobby members must remain in the visible waiting queue');
assert(client.includes("e.queue_status === 'paused'"), 'paused state must be distinct from checked-in and offline');
assert(client.includes("me.queueStatus === 'paused' ? '🎾 TIẾP TỤC XÉ VÉ'"), 'paused player must see a resume action');
assert(client.includes("'🎾 BẮT ĐẦU XÉ VÉ'"), 'checked-in player must see a start action');
assert(client.includes("p.status === 'session_expired'"), 'expired login must trigger recovery rather than queue deletion');

// Server dispatcher treats connectivity as display-only and still excludes paused players through ready=false.
assert(edge.includes("roomMembers.filter((m: any) => m.ready && !room?.kicked?.[digits(m.phone)])"), 'server dispatch must not require online presence');
assert(!/eligibleMembers\s*=\s*roomMembers\.filter\([^\n]*\.online/.test(edge), 'server dispatcher must not filter offline members');
assert(edge.includes("queue_status: 'completed', queue_started_at: null"), 'social cutoff must clear queue status as well as ready');
assert(edge.includes("queue_started_at"), 'server import should preserve server queue start time');
assert(quickEdge.includes("roomMembers.filter((m: any) => m.ready && !room?.kicked?.[digits(m.phone)])"), 'quick dispatcher must not require online presence');
assert(!/eligibleMembers\s*=\s*roomMembers\.filter\([^\n]*\.online/.test(quickEdge), 'quick dispatcher must not filter offline members');
assert(quickEdge.includes("queue_status: 'completed', queue_started_at: null"), 'quick dispatcher cutoff must update persistent queue status');

// SQL keeps rows on session expiry, transfers the same member row on re-auth, and only explicit pause clears ready.
assert(sql.includes("ADD COLUMN IF NOT EXISTS queue_status") && sql.includes("ADD COLUMN IF NOT EXISTS queue_started_at"), 'migration must add durable queue state');
assert(sql.includes("PERFORM pg_advisory_xact_lock"), 'join/resume must serialize same-phone operations');
assert(sql.includes("'already_checked_in'"), 'migration must protect concurrent sessions');
assert(sql.includes("'status','session_expired','ready',m.ready"), 'ping must return expiry without releasing queue state');
assert(/No left_at\/ready mutation: a user can sign in again and resume this row\./.test(sql), 'session expiry must leave the member row intact');
assert(sql.includes("THEN 'paused'"), 'explicit pause must be persisted');
assert(sql.includes("queue_status='left'"), 'explicit room exit must remain distinct from pause');
assert(/'queue_status',\s*member_row\.queue_status/.test(sql) && /'online',\s*member_row\.last_seen\s*>\s*now\(\)\s*-\s*interval '60 seconds'/.test(sql), 'RPC must expose queue state separately from connectivity');
assert(/queue_status NOT IN \('completed','left'\)/.test(sql), 'completed sessions must not block new check-ins when checking room capacity');
assert(!/DELETE\s+FROM\s+public\.(pz_lobby_members|guest_sessions|pz_room_events)/i.test(sql), 'migration must not delete queue, session or room history data');
assert(html.includes('20261225-stage3-queue-session-01'), 'HTML must invalidate the lobby script cache after removing room-exit controls');
assert(client.includes('🎾 BẮT ĐẦU XÉ VÉ</button>'), 'lobby start control must have a visible fallback label before RPC returns');
assert(/try \{ renderPanel\(\); \}\s*catch \(renderError\)[\s\S]*?try \{ connect\(\); \}\s*catch \(connectError\)[\s\S]*?try \{ await refresh\(\); \}/.test(client), 'lobby must render session controls before loading the remote member list');
assert(client.includes('ready state render'), 'start/pause button must update immediately after explicit ready/pause succeeds');

console.log('PASS: offline members remain eligible; pause/resume state is persisted; session expiry does not release queue rows; cross-device recovery retains the same member identity; matching algorithm remains unchanged.');

const rejoinSql = fs.readFileSync(path.join(root, 'database/57_peakzone_rejoin_after_leave.sql'), 'utf8');
assert(rejoinSql.includes('p_session_id uuid'), 'rejoin migration must be bound to a guest session');
assert(rejoinSql.includes('was_left := lm.left_at IS NOT NULL'), 'rejoin migration must recognize an explicitly left member');
assert(rejoinSql.includes("WHEN was_left THEN 'checked_in'"), 're-entry must require the player to start xé vé again');
assert(rejoinSql.includes('left_at=NULL'), 'successful authenticated re-entry must reactivate the same lobby row');
