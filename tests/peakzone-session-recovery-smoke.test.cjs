const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const sql = fs.readFileSync(path.join(root, 'database/50_peakzone_restore_self_revoked_identity.sql'), 'utf8');
const app = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function assert(ok, message) { if (!ok) throw new Error(message); }
assert(sql.includes("coalesce(v_latest.revoked_by, '') <> 'self'"), 'owner/admin/unknown revocations must remain blocked');
assert(sql.includes("status = 'revoked' AND revoked_by = 'self'"), 'self-revoked session must be selectable for recovery');
assert(sql.includes('revoked_by = NULL'), 'recovery must clear self-revocation marker');
assert(sql.includes("'session_id', v_session.id"), 'recovery must return the original session id');
assert(!/DELETE\s+FROM\s+public\.(guest_sessions|pz_lobby_members|pz_room_events)/i.test(sql), 'must not delete session or history data');
const failedSnapshotHandling = app.includes("const snapshotOk = !snapErr && !!snapObj && snapObj.status === 'ok'")
  && app.includes("sbClient.rpc('is_guest_session_active', {\n                p_session_id: sessionId")
  && app.includes('if (activeErr || active !== true)');
assert(failedSnapshotHandling, 'failed snapshot must use server-side active-session verification before fallback entry');
assert(!app.includes("rpc('revoke_guest_session_self', { p_session_id: sessionId })"), 'failed snapshot must not revoke the session');
console.log('PASS: self-revoked session recovery, same identity retained, admin revocation preserved, failed snapshot no longer self-revokes.');
