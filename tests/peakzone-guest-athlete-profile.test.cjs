const fs = require('fs');
const path = require('path');
const assert = require('assert');
const root = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'assets/js/27-peakzone-tournaments.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/pz-tournaments/index.ts'), 'utf8');

// The previously leaked source was caused by an accidental closing script tag
// inside the chốt-ca document template. The revenue block must have one close only.
const revenueStart = html.indexOf('<script id="pz-close-revenue-v2">');
assert(revenueStart >= 0, 'Revenue close script block is missing.');
const revenueClose = html.indexOf('</script>', revenueStart);
assert(revenueClose > revenueStart, 'Revenue close script block is not closed.');
const revenueSource = html.slice(revenueStart, revenueClose);
assert(!revenueSource.includes('</script'), 'Revenue close block contains a premature closing script tag.');
assert(revenueSource.includes('w.document.close()'), 'Print document close flow must remain inside the script.');
assert(revenueSource.includes('const html = `'), 'Report rendering template must remain inside the script.');

// Guest tournament tab renders a dedicated self-profile ahead of event data.
for (const marker of [
  'function guestAthleteProfileMarkup(result,details=[])',
  "api('my_profile')",
  '👤 Hồ sơ VĐV của tôi',
  'DUPR tổng quát',
  'DUPR đơn',
  'DUPR đôi',
  'Lịch sử đăng ký giải',
  'Trận đã đấu',
  'Thắng / Thua',
  "score(p.dupr_singles,'DUPR đơn',true)",
  "score(p.dupr_doubles,'DUPR đôi',true)"
]) assert(ui.includes(marker), `Guest athlete profile UI missing: ${marker}`);

// Profile data comes from the authenticated PEAKZONE identity and existing venue state.
for (const marker of [
  "if(action==='my_profile')",
  "duprForProfile(db,court,profile,'singles')",
  'display_name:profile.display_name',
  'avatar_url:publicUrl(db,profile.avatar_path)',
  'dupr_general:rating.general',
  'dupr_singles:rating.singles',
  'dupr_doubles:rating.doubles',
  'default_rating:defaultRating'
]) assert(edge.includes(marker), `Guest profile API field missing: ${marker}`);

assert(html.includes('27-peakzone-tournaments.js?v=20261225-stage4-realtime-multidevice-04'), 'Tournament asset cache version was not bumped.');
console.log('PASS: revenue page script integrity and guest self-profile (PEAKZONE identity, DUPR, tournament stats).');
