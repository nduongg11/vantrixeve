const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const migration = fs.readFileSync(path.join(root, 'database/58_peakzone_fix_lobby_list_is_owner_ambiguous.sql'), 'utf8');
const source56 = fs.readFileSync(path.join(root, 'database/56_peakzone_waiting_queue_persistence.sql'), 'utf8');
function assert(ok, message) { if (!ok) throw new Error(message); }

assert(migration.includes('v_is_owner boolean'), 'hotfix must use a uniquely named owner flag');
assert(!/\bis_owner\s+boolean/i.test(migration), 'hotfix must not declare the ambiguous is_owner variable');
assert(/FROM public\.pz_lobby_members AS member_row/i.test(migration), 'member table must have an explicit alias');
assert(/member_row\.token_hash\s*=\s*v_token_hash/i.test(migration), 'member columns must be qualified');
assert(/WHEN v_is_owner OR member_row\.token_hash = v_token_hash/i.test(migration), 'phone visibility must preserve owner/self access');
assert(/GRANT EXECUTE ON FUNCTION public\.pz_lobby_list\(text,text,text,text\) TO anon,authenticated/i.test(migration), 'RPC execute permissions must be restored');
assert(source56.includes('v_is_owner boolean'), 'base SQL56 source must contain the corrected list RPC');
assert(!/\bis_owner\s+boolean/i.test(source56), 'base SQL56 must not reintroduce the ambiguous variable');
console.log('PASS: pz_lobby_list uses a unique owner flag and qualified member columns.');
