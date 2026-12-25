-- PEAKZONE PRO Stage 3/4/5 post-migration verification (READ ONLY).
-- Run only after SQL62 commits. All statements are SELECTs.
SELECT 'REQUIRED_FUNCTIONS' AS section, v.signature,
       (to_regprocedure(v.signature) IS NOT NULL) AS present
FROM (VALUES ('public.pz_lobby_resume(uuid)'),('public.pz_lobby_ready(text,boolean)'),
 ('public.pz_lobby_list(text,text,text,text)'),('public.pz_dispatch_claim(text,uuid)'),
 ('public.pz_dispatch_heartbeat(text,uuid)'),('public.pz_dispatch_release(text,uuid)'),
 ('public.pz_tournament_record_result_atomic(uuid,integer,integer,text,text)'),
 ('public.pz_tournament_revert_result_atomic(uuid,text,text)'),
 ('public.pz_tournament_forfeit_result_atomic(uuid,text,text,text)'),
 ('public.pz_admin_append_tournament_roster(uuid,jsonb)')) AS v(signature);

SELECT 'DUPR_TABLE_SECURITY' AS section, c.relname AS table_name, c.relrowsecurity AS rls_enabled,
 has_table_privilege('anon',format('%I.%I','public',c.relname),'SELECT') AS anon_can_select,
 has_table_privilege('authenticated',format('%I.%I','public',c.relname),'INSERT') AS authenticated_can_insert,
 has_table_privilege('service_role',format('%I.%I','public',c.relname),'SELECT') AS service_role_can_select,
 has_table_privilege('service_role',format('%I.%I','public',c.relname),'INSERT') AS service_role_can_insert,
 has_table_privilege('service_role',format('%I.%I','public',c.relname),'UPDATE') AS service_role_can_update,
 has_table_privilege('service_role',format('%I.%I','public',c.relname),'DELETE') AS service_role_can_delete
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname IN ('pz_tournament_dupr_events','pz_tournament_dupr_audit') ORDER BY c.relname;

SELECT 'UNIQUE_MATCH_GUARD' AS section, i.indexrelid::regclass AS unique_index, pg_get_indexdef(i.indexrelid) AS definition
FROM pg_index i WHERE i.indrelid='public.pz_tournament_dupr_events'::regclass AND i.indisunique
 AND i.indpred IS NULL AND i.indexprs IS NULL AND i.indnkeyatts=1
 AND (SELECT a.attname FROM pg_attribute a WHERE a.attrelid=i.indrelid AND a.attnum=i.indkey[0])='match_id';

SELECT 'AUDIT_IMMUTABILITY' AS section, t.tgname, t.tgenabled
FROM pg_trigger t WHERE t.tgrelid='public.pz_tournament_dupr_audit'::regclass AND NOT t.tgisinternal ORDER BY t.tgname;

SELECT 'REALTIME_TABLES' AS section, schemaname, tablename
FROM pg_publication_tables WHERE pubname='supabase_realtime' AND schemaname='public'
 AND tablename IN ('pz_tournament_groups','pz_tournament_group_entries','pz_tournament_result_audit','pz_tournament_dupr_events','pz_tournament_dupr_audit') ORDER BY tablename;

SELECT 'BACKUP_SNAPSHOTS' AS section, snapshot_id, source_table, backup_table, row_count, created_at
FROM pz_backups.snapshot_manifest ORDER BY created_at DESC, source_table;
