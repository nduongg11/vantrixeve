const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const ui = fs.readFileSync(path.join(root, 'assets/js/27-peakzone-tournaments.js'), 'utf8');
const edge = fs.readFileSync(path.join(root, 'supabase/functions/pz-tournaments/index.ts'), 'utf8');
const migration = fs.readFileSync(path.join(root, 'database/73_peakzone_prepare_manual_tournament_groups.sql'), 'utf8');

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

assert(ui.includes('Bốc thăm tự động'), 'UI must expose automatic group draw mode');
assert(ui.includes('Nhập bảng thủ công'), 'UI must expose manual group entry mode');
assert(ui.includes('data-pzt-prepare-manual'), 'UI must provide action to prepare empty manual groups');
assert(ui.includes("api('prepare_manual_groups'"), 'UI must call the manual group preparation action');
assert(ui.includes("api('save_group_assignments'"), 'UI must save manual team-to-group assignments');
assert(ui.includes('function knockoutPreviewLabel'), 'UI must preview the first knockout round from qualifier count');
assert(ui.includes("if(count>4)return `Vòng 1/${count}`"), 'UI must label round-of-16/32 according to match count');
assert(edge.includes("if(action==='prepare_manual_groups')"), 'Edge Function must handle manual group preparation');
assert(edge.includes("db.rpc('pz_admin_prepare_manual_tournament_groups'"), 'Edge Function must call the owner-only SQL function');
assert(edge.includes("if(action==='make_knockout')"), 'Edge Function must retain automatic knockout creation');
assert(edge.includes('const bracketSize=nextPower(qualifiers.length)'), 'Knockout must size its bracket from the actual qualifiers');
assert(edge.includes("patch.is_bye=true"), 'Knockout must flag BYE slots');
assert(migration.includes('FOR UPDATE'), 'Manual group preparation must lock the category row');
assert(migration.includes("v_category.registration_locked"), 'Manual group preparation must require locked registrations');
assert(migration.includes('v_has_results'), 'Manual group preparation must protect existing results');
assert(migration.includes('TO service_role'), 'Only service_role should execute the privileged migration function');
console.log('PASS: two group modes, manual assignment flow, auto Knock-out round labels, qualifier sizing, BYE slots, and database protections.');
