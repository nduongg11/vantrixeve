-- PEAKZONE PRO Stage 3/4/5 targeted data snapshot.
-- Run after reviewing SQL60. Run a FULL Supabase backup/PITR or pg_dump separately first.
-- This snapshot is additive: every run creates new uniquely named CTAS tables.
-- It is NOT a full database backup and does not capture schema, policies, storage objects, secrets, or Edge Function secrets.
-- peakzone_state is restricted to the player JSON needed for DUPR restoration.
BEGIN;
CREATE SCHEMA IF NOT EXISTS pz_backups;
REVOKE ALL ON SCHEMA pz_backups FROM PUBLIC, anon, authenticated, service_role;
CREATE TABLE IF NOT EXISTS pz_backups.snapshot_manifest (
  snapshot_id uuid NOT NULL, backup_table text NOT NULL, source_table text NOT NULL,
  row_count bigint NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(snapshot_id, source_table)
);
REVOKE ALL ON pz_backups.snapshot_manifest FROM PUBLIC, anon, authenticated, service_role;
DO $backup$
DECLARE
  v_snapshot uuid := gen_random_uuid();
  v_suffix text := substr(replace(gen_random_uuid()::text,'-',''),1,10);
  v_table text; v_backup text; v_count bigint;
  v_required text[] := ARRAY['pz_tournaments','pz_tournament_categories','pz_tournament_registrations',
    'pz_tournament_groups','pz_tournament_group_entries','pz_tournament_matches',
    'pz_tournament_result_audit','pz_tournament_summaries','pz_tournament_gallery',
    'pz_community_profiles','pz_lobby_members','guest_sessions'];
  v_optional text[] := ARRAY['pz_dispatch_locks','pz_tournament_dupr_events','pz_tournament_dupr_audit'];
BEGIN
  FOREACH v_table IN ARRAY v_required LOOP
    IF to_regclass(format('public.%I',v_table)) IS NULL THEN
      RAISE EXCEPTION 'Snapshot stopped: required production table public.% does not exist. No migration has been run.', v_table;
    END IF;
    v_backup := format('b_%s_%s',v_suffix,v_table);
    EXECUTE format('CREATE TABLE pz_backups.%I AS TABLE public.%I',v_backup,v_table);
    EXECUTE format('SELECT count(*) FROM pz_backups.%I',v_backup) INTO v_count;
    INSERT INTO pz_backups.snapshot_manifest(snapshot_id,backup_table,source_table,row_count)
    VALUES(v_snapshot,v_backup,v_table,v_count);
  END LOOP;
  FOREACH v_table IN ARRAY v_optional LOOP
    IF to_regclass(format('public.%I',v_table)) IS NOT NULL THEN
      v_backup := format('b_%s_%s',v_suffix,v_table);
      EXECUTE format('CREATE TABLE pz_backups.%I AS TABLE public.%I',v_backup,v_table);
      EXECUTE format('SELECT count(*) FROM pz_backups.%I',v_backup) INTO v_count;
      INSERT INTO pz_backups.snapshot_manifest(snapshot_id,backup_table,source_table,row_count)
      VALUES(v_snapshot,v_backup,v_table,v_count);
    END IF;
  END LOOP;
  IF to_regclass('public.peakzone_state') IS NULL THEN
    RAISE EXCEPTION 'Snapshot stopped: public.peakzone_state does not exist.';
  END IF;
  v_backup := format('b_%s_peakzone_state_players',v_suffix);
  EXECUTE format($sql$
    CREATE TABLE pz_backups.%I AS
    SELECT court_code,
      CASE WHEN jsonb_typeof(data->'state')='object'
        THEN jsonb_build_object('state',jsonb_build_object('players',coalesce(data->'state'->'players','[]'::jsonb)))
        ELSE jsonb_build_object('players',coalesce(data->'players','[]'::jsonb)) END AS player_data
    FROM public.peakzone_state
  $sql$,v_backup);
  EXECUTE format('SELECT count(*) FROM pz_backups.%I',v_backup) INTO v_count;
  INSERT INTO pz_backups.snapshot_manifest(snapshot_id,backup_table,source_table,row_count)
  VALUES(v_snapshot,v_backup,'peakzone_state.players_only',v_count);
  RAISE NOTICE 'PEAKZONE targeted snapshot created: %',v_snapshot;
END;
$backup$;
COMMIT;
SELECT snapshot_id, source_table, backup_table, row_count, created_at
FROM pz_backups.snapshot_manifest ORDER BY created_at DESC, source_table;
