const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const client = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
function assert(ok, message) { if (!ok) throw new Error(message); }

assert(client.includes("await fetchList(me.court, me.room, { kind: 'member', token: me.token });"),
  'cached member token must be checked against the authoritative list RPC after ping');
assert(client.includes("await rpc('pz_lobby_resume', { p_session_id: s.sessionId })"),
  'failed member-token validation must recover through the active guest session');
assert(/staleLobbyToken\s*=\s*\/.*unauthorized/.test(client),
  'only an authorization/token failure may rotate the lobby token');
assert(client.includes('cached lobby token rejected by list RPC; rotating through pz_lobby_resume'),
  'the fallback path must be traceable in browser logs');
assert(html.includes('fix=20261225-rejoin-stale-lobby-token-02'),
  'HTML must bust cache for the updated lobby script');
const recoveryStart = client.indexOf('cached lobby token rejected by list RPC; rotating through pz_lobby_resume');
const recoveryEnd = client.indexOf('const resumed = await rpc(\'pz_lobby_resume\'', recoveryStart);
const recoveryPath = client.slice(recoveryStart, recoveryEnd > recoveryStart ? recoveryEnd : undefined);
assert(!/clearPersistentGuestSession|logout\(/.test(recoveryPath),
  'stale lobby token recovery must not revoke the guest login session');
console.log('PASS: stale lobby token rejected by pz_lobby_list now falls back to pz_lobby_resume without deleting guest identity.');
