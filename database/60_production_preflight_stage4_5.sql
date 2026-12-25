-- PEAKZONE PRO Stage 3/4/5 production schema preflight (READ ONLY).
-- This file performs SELECTs only. It does not create, update, delete, or lock rows.
-- Run against the exact production Supabase project before taking the snapshot/migration.
WITH expected(table_name, required_columns) AS (
  VALUES
    ('pz_tournaments', ARRAY['id','court_code','name','starts_at','status','published','format','capacity']),
    ('pz_tournament_categories', ARRAY['id','tournament_id','code','capacity','group_count','advancers_per_group','seeded_by_dupr','group_rounds','registration_locked','bracket_locked']),
    ('pz_tournament_registrations', ARRAY['id','category_id','player_one_profile_id','player_two_profile_id','status','dupr_at_registration','dupr_snapshot','registered_at','approved_at','registration_source','manual_player_one_name','manual_player_two_name','manual_player_one_dupr','manual_player_two_dupr','manual_player_one_gender','manual_player_two_gender','manual_roster_key']),
    ('pz_tournament_groups', ARRAY['id','category_id','label','order_no']),
    ('pz_tournament_group_entries', ARRAY['id','group_id','registration_id','seed_no','dupr_seed']),
    ('pz_tournament_matches', ARRAY['id','category_id','stage','group_id','round_no','match_no','team_a_registration_id','team_b_registration_id','score_a','score_b','status','winner_registration_id','next_match_id','next_slot','is_bye','result_note','updated_at']),
    ('pz_tournament_result_audit', ARRAY['id','match_id','changed_by','old_result','new_result','created_at']),
    ('pz_tournament_summaries', ARRAY['tournament_id','summary','poster_path','published','published_at','updated_at']),
    ('pz_tournament_gallery', ARRAY['id','tournament_id','media_path','mime','kind','created_at']),
    ('pz_community_profiles', ARRAY['id','court_code','phone_hash','display_name']),
    ('peakzone_state', ARRAY['court_code','data','revision','updated_at']),
    ('guest_sessions', ARRAY['id','court_code','room_code','phone_hash','status','expires_at']),
    ('pz_lobby_members', ARRAY['id','session_id','court_code','room_code','phone','display_name','token_hash','ready','joined_at','last_seen','left_at','time_slots','queue_status','queue_started_at'])
), column_check AS (
  SELECT e.table_name, r.column_name, (c.column_name IS NOT NULL) AS present
  FROM expected e
  CROSS JOIN LATERAL unnest(e.required_columns) AS r(column_name)
  LEFT JOIN information_schema.columns c
    ON c.table_schema='public' AND c.table_name=e.table_name AND c.column_name=r.column_name
)
SELECT 'REQUIRED_COLUMNS' AS section, table_name,
       jsonb_object_agg(column_name, present ORDER BY column_name) AS checks,
       bool_and(present) AS all_present
FROM column_check GROUP BY table_name ORDER BY table_name;

SELECT 'TABLE_RLS' AS section, c.relname AS table_name,
       c.relrowsecurity AS rls_enabled, c.relforcerowsecurity AS rls_forced
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public'
  AND c.relname IN ('pz_tournaments','pz_tournament_categories','pz_tournament_registrations',
    'pz_tournament_groups','pz_tournament_group_entries','pz_tournament_matches',
    'pz_tournament_result_audit','pz_tournament_summaries','pz_tournament_gallery',
    'pz_community_profiles','peakzone_state','guest_sessions','pz_lobby_members','pz_dispatch_locks')
ORDER BY c.relname;

SELECT 'POLICIES' AS section, schemaname, tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname='public'
  AND (tablename LIKE 'pz_tournament%' OR tablename IN ('pz_lobby_members','pz_dispatch_locks'))
ORDER BY tablename, policyname;

SELECT 'INDEXES_AND_CONSTRAINTS' AS section, t.relname AS table_name,
       i.relname AS index_name, pg_get_indexdef(i.oid) AS definition
FROM pg_class t JOIN pg_namespace n ON n.oid=t.relnamespace
JOIN pg_index ix ON ix.indrelid=t.oid JOIN pg_class i ON i.oid=ix.indexrelid
WHERE n.nspname='public'
  AND t.relname IN ('pz_lobby_members','pz_dispatch_locks','pz_tournament_registrations','pz_tournament_matches','pz_tournament_dupr_events')
ORDER BY t.relname, i.relname;

SELECT 'FOREIGN_KEYS' AS section, conrelid::regclass AS table_name,
       conname, confrelid::regclass AS referenced_table, confdeltype,
       pg_get_constraintdef(oid) AS definition
FROM pg_constraint
WHERE contype='f' AND connamespace='public'::regnamespace
  AND (conrelid::regclass::text LIKE 'pz_tournament%' OR conrelid::regclass::text='pz_lobby_members')
ORDER BY conrelid::regclass::text, conname;

SELECT 'FUNCTIONS' AS section, p.oid::regprocedure AS signature,
       p.prosecdef AS security_definer, p.proacl AS acl
FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname IN (
  'pz_lobby_is_after_21h_vn','pz_lobby_resume','pz_lobby_ready','pz_lobby_list',
  'pz_dispatch_claim','pz_dispatch_heartbeat','pz_dispatch_release',
  'pz_admin_import_tournament_roster','pz_admin_append_tournament_roster',
  'pz_tournament_record_result_atomic','pz_tournament_revert_result_atomic','pz_tournament_forfeit_result_atomic'
) ORDER BY p.proname;

SELECT 'CRYPTO_EXTENSION' AS section, e.extname, n.nspname AS extension_schema
FROM pg_extension e JOIN pg_namespace n ON n.oid=e.extnamespace WHERE e.extname='pgcrypto';

SELECT 'REALTIME_PUBLICATION' AS section, pubname, schemaname, tablename
FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public'
  AND (tablename LIKE 'pz_tournament%' OR tablename IN ('pz_community_profiles','pz_lobby_members'))
ORDER BY tablename;

SELECT 'DUPR_EVENT_TABLES' AS section,
       to_regclass('public.pz_tournament_dupr_events') AS events_table,
       to_regclass('public.pz_tournament_dupr_audit') AS audit_table,
       to_regclass('public.pz_dispatch_locks') AS dispatch_locks_table;

SELECT 'ESTIMATED_ROW_COUNTS' AS section, relname AS table_name, n_live_tup AS estimated_rows,
       last_analyze, last_autoanalyze
FROM pg_stat_user_tables WHERE schemaname='public'
  AND relname IN ('pz_tournaments','pz_tournament_categories','pz_tournament_registrations',
    'pz_tournament_groups','pz_tournament_group_entries','pz_tournament_matches',
    'pz_tournament_result_audit','pz_tournament_dupr_events','pz_tournament_dupr_audit',
    'pz_community_profiles','peakzone_state','guest_sessions','pz_lobby_members','pz_dispatch_locks')
ORDER BY relname;

SELECT 'REQUIRED_HELPERS' AS section,
       to_regprocedure('public.pz_lobby_is_after_21h_vn()') AS lobby_cutoff_helper,
       to_regprocedure('extensions.digest(bytea,text)') AS pgcrypto_digest,
       to_regprocedure('extensions.gen_random_bytes(integer)') AS pgcrypto_random_bytes;
