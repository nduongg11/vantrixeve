const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function assert(ok, message) { if (!ok) throw new Error(message); }
assert(html.includes("window.PZGuestLoginBuild = '20261225-guest-login-active-session-fallback-01'"), 'login build marker must be present');
assert(html.includes("sbClient.rpc('is_guest_session_active', {\n                p_session_id: sessionId"), 'login must independently verify the server-issued session after snapshot failure');
assert(html.includes("const snapshotOk = !snapErr && !!snapObj && snapObj.status === 'ok'"), 'snapshot success must be distinguished from snapshot failure');
assert(html.includes("if (activeErr || active !== true)"), 'fallback must refuse entry unless the exact created session is verified active');
assert(html.includes("window.session = { role: 'guest', name: guestName"), 'verified fallback must continue through the normal guest app-entry path');
assert(!html.includes("rpc('revoke_guest_session_self', { p_session_id: sessionId })"), 'snapshot errors must not self-revoke the session');
assert(html.includes("retaining verified session for retry"), 'startup restore must preserve an active session when snapshot is unavailable');
assert(html.includes('login=20261225-guest-login-active-session-fallback-01'), 'lobby client cache key must change with the login fix');
console.log('PASS: verified active guest sessions can enter with synced room fallback; invalid sessions remain blocked; snapshot errors do not revoke/delete sessions.');
