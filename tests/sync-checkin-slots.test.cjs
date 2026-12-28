const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const lobby = fs.readFileSync(path.join(root, 'assets/js/22-peakzone-lobby.js'), 'utf8');
const home = fs.readFileSync(path.join(root, 'assets/js/vantri-home.js'), 'utf8');
const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'database/80_peakzone_checkin_once_time_slots_later.sql'), 'utf8');
const assert = require('node:assert/strict');

// First-time check-in does not open the time-slot picker; it submits an empty JSON array.
assert.match(lobby, /const selected = \[\];[\s\S]{0,500}p_time_slots: selected/);
// Later slot editing is still available from the lounge, and refreshes the server copy first.
assert.match(lobby, /async function editMyTimeSlots\([\s\S]*?await refresh\(\)[\s\S]*?chooseTimeSlots\(room, me\.timeSlots\)/);
assert.match(lobby, /data-member-edit="1"/);
// The duplicated edit action is removed from the member filter row.
assert.doesNotMatch(lobby, /data-member-edit="1">Sửa giờ của tôi/);
// Only one attendance card action is presented, with dynamic select/edit text.
assert.match(lobby, /CHỌN KHUNG GIỜ CHƠI/);
assert.match(lobby, /SỬA KHUNG GIỜ CHƠI/);
// Cross-device match snapshot bridge and events are enabled by the main page.
assert.match(index, /window\.PZRefreshSharedState/);
assert.match(index, /pz-shared-state-updated/);
assert.match(home, /refreshSharedMatchState/);
assert.match(home, /ownQueueStatus === 'in_match'/);
assert.match(home, /isOwnMatch \? 'Đang thi đấu'/);
assert.match(home, /phoneDigits\(person\?\.phone\) === mePhone/);
assert.match(home, /#pzlPane-list > #vtHome ~ #pzlCheckinCard/);
// SQL accepts an empty array for playing check-in, while retaining strict array/type validation.
assert.match(sql, /jsonb_array_length\(p_time_slots\)>24/);
assert.doesNotMatch(sql, /jsonb_array_length\(p_time_slots\)<1/);
assert.match(sql, /time_slots=CASE WHEN jsonb_array_length\(p_time_slots\)>0 THEN p_time_slots/);
console.log('PASS: 14 attendance, slot-edit, match-sync regression assertions');
