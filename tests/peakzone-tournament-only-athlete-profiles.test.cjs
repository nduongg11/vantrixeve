const fs=require('fs');
const path=require('path');
const root=path.resolve(__dirname,'..');
const sql=fs.readFileSync(path.join(root,'database/65_peakzone_tournament_only_athlete_profiles.sql'),'utf8');
const edge=fs.readFileSync(path.join(root,'supabase/functions/pz-tournaments/index.ts'),'utf8');
const ui=fs.readFileSync(path.join(root,'assets/js/27-peakzone-tournaments.js'),'utf8');
const assert=require('assert');
const tests=[
 ['separate tournament-only profile table',/CREATE TABLE IF NOT EXISTS public\.pz_tournament_athlete_profiles/.test(sql)],
 ['no app login or phone identity columns',!/phone_hash|auth\.users|guest_sessions/i.test(sql.match(/CREATE TABLE IF NOT EXISTS public\.pz_tournament_athlete_profiles[\s\S]*?\);/)[0])],
 ['profile links on registration',/manual_player_one_athlete_id uuid/.test(sql)&&/manual_player_two_athlete_id uuid/.test(sql)],
 ['manual insert trigger creates profiles',/BEFORE INSERT OR UPDATE ON public\.pz_tournament_registrations/.test(sql)&&/pz_tournament_ensure_manual_athlete_profiles/.test(sql)],
 ['baseline 2.000',/DEFAULT 2\.000/.test(sql)&&/v_singles numeric\(6,3\) := 2\.000/.test(sql)],
 ['organizer-entered DUPR is stored',/organizer_entered/.test(sql)],
 ['single/doubles ratings stay independent',/dupr_singles_matches/.test(sql)&&/dupr_doubles_matches/.test(sql)],
 ['DUPR event uses tournament-only participant type',/profile_kind','tournament_only'/.test(sql)],
 ['existing app players remain on community profile branch',/profile_kind','community'/.test(sql)&&/peakzone_state/.test(sql)],
 ['same-match retry can reprocess skipped_unlinked',/v_existing\.status='skipped_unlinked'/.test(sql)],
 ['duplicate event still protected by UNIQUE match id in previous migration',/uq_pz_tournament_dupr_events_match_id/.test(fs.readFileSync(path.join(root,'database/61_peakzone_stage4_5_tournament_dupr.sql'),'utf8'))],
 ['revert restores tournament-only profile',/v_manual_profile\.dupr_history/.test(sql)&&/profile_kind='tournament_only'/.test(sql)],
 ['history ordering prevents reverting newer matches',/v_last->>'matchId' IS DISTINCT FROM p_match_id::text/.test(sql)],
 ['Edge includes manual profiles in detail',/from\('pz_tournament_athlete_profiles'\)/.test(edge)],
 ['Edge exposes separate singles/doubles values',/dupr_singles/.test(edge)&&/dupr_doubles/.test(edge)],
 ['UI prioritizes current tournament profile values',/profile\.dupr_singles/.test(ui)&&/profile\.dupr_doubles/.test(ui)],
 ['UI lets owner retry skipped result',/data-pzt-retry-dupr/.test(ui)&&/api\('record_result'/.test(ui)],
 ['RLS enabled and no public access',/ENABLE ROW LEVEL SECURITY/.test(sql)&&/REVOKE ALL ON public\.pz_tournament_athlete_profiles FROM PUBLIC, anon, authenticated/.test(sql)],
];
let failed=0;for(const [name,ok] of tests){console.log(`${ok?'PASS':'FAIL'} ${name}`);if(!ok)failed++;}
console.log(`\n${tests.length-failed}/${tests.length} passed`);if(failed)process.exit(1);
