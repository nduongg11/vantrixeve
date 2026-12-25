const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/pz-tournaments/index.ts'), 'utf8');
const board = fs.readFileSync(path.join(root, 'assets/js/23-peakzone-public-boardrooms.js'), 'utf8');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');

for (const text of [
  'function normalizePlayerGender',
  "if(['m','male','man','men','nam','1'].includes(value))return 'male'",
  "if(['f','female','woman','women','nu','2'].includes(value))return 'female'",
  "code.startsWith('mens_')",
  "code.startsWith('womens_')",
  "gender==='female'?2.0",
  "gender==='male'?2.5",
  'const selected=existing ?? defaultRating',
  "'peakzone_state.players'",
  'default_applied:existing==null && defaultRating!=null'
]) {
  if (!edge.includes(text)) throw new Error(`DUPR default behavior missing: ${text}`);
}
if (!edge.includes("duprForProfile(db,court,profile,cat.code.endsWith('_singles')?'singles':'doubles',cat.code)"))
  throw new Error('Registration must pass tournament category to the DUPR resolver.');
if (!edge.includes("duprForProfile(db,court,p1,mode,cat.code)"))
  throw new Error('DUPR snapshot at list lock must use the player gender/category resolver.');

for (const text of [
  '.pzb-board{display:grid;gap:0;width:100%;max-width:660px',
  'aspect-ratio:1',
  'font-size:clamp(27px,12.7cqw,84px)',
  'width:84%;height:84%',
  'border-radius:50%',
  '@media(max-width:760px)',
  '.pzb-board{width:100%;max-width:100%;border-width:5px}',
  '.pzb-xq-board{width:100%;max-width:620px'
]) {
  if (!board.includes(text)) throw new Error(`Responsive board style missing: ${text}`);
}
if (!html.includes('23-peakzone-public-boardrooms.js?v=20261225-mobile-board-parity-05')) throw new Error('Chess board asset cache version was not bumped.');
if (!html.includes('27-peakzone-tournaments.js?v=20261225-stage4-realtime-multidevice-04')) throw new Error('Tournament asset cache version was not bumped.');
console.log('PASS: PEAKZONE-profile DUPR, gender defaults (female 2.00 / male 2.50), mobile/desktop chess sizing and circular xiangqi pieces.');
