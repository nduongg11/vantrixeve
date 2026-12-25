-- PEAKZONE SQL64 — Set the DUPR unranked baseline to 2.000.
-- Safe after SQL62/SQL63. Replaces only the existing tournament result RPC body.
-- Does not backfill player rows, rewrite ratings/history, or change prior events.
BEGIN;

DO $migration$
DECLARE
  v_fn regprocedure := to_regprocedure('public.pz_tournament_record_result_atomic(uuid,integer,integer,text,text)');
  v_definition text;
  v_old text := 'ELSE 2.500 END;';
  v_new text := 'ELSE 2.000 END;';
  v_old_count integer;
BEGIN
  IF v_fn IS NULL THEN
    RAISE EXCEPTION 'SQL64 stopped: public.pz_tournament_record_result_atomic(uuid,integer,integer,text,text) does not exist. Verify SQL62 before continuing.';
  END IF;

  v_definition := pg_get_functiondef(v_fn);
  v_old_count := (length(v_definition) - length(replace(v_definition, v_old, ''))) / length(v_old);

  IF v_old_count = 1 THEN
    v_definition := replace(v_definition, v_old, v_new);
  ELSIF v_old_count = 0 AND position(v_new IN v_definition) > 0 THEN
    RAISE NOTICE 'SQL64: DUPR baseline fallback is already 2.000.';
  ELSE
    RAISE EXCEPTION 'SQL64 stopped: expected exactly one old 2.500 fallback or an already-patched 2.000 fallback; found % old occurrence(s). Inspect function definition before proceeding.', v_old_count;
  END IF;

  v_definition := replace(v_definition, 'peakzone-dupr-v1.1.2', 'peakzone-dupr-v1.2.0');
  EXECUTE v_definition;

  v_definition := pg_get_functiondef(v_fn);
  IF position(v_old IN v_definition) > 0 OR position(v_new IN v_definition) = 0 THEN
    RAISE EXCEPTION 'SQL64 verification failed: tournament DUPR RPC does not contain the expected 2.000 baseline.';
  END IF;
END;
$migration$;

DO $metadata$
BEGIN
  IF to_regclass('public.pz_tournament_dupr_events') IS NOT NULL
     AND EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema='public' AND table_name='pz_tournament_dupr_events'
         AND column_name='algorithm_version'
     ) THEN
    ALTER TABLE public.pz_tournament_dupr_events
      ALTER COLUMN algorithm_version SET DEFAULT 'peakzone-dupr-v1.2.0';
  END IF;
END;
$metadata$;

COMMIT;

-- Verification result: expected function body records baseline 2.000 and engine version v1.2.0.
SELECT
  p.oid::regprocedure AS function_name,
  (pg_get_functiondef(p.oid) LIKE '%ELSE 2.000 END;%') AS baseline_2_000_enabled,
  (pg_get_functiondef(p.oid) NOT LIKE '%ELSE 2.500 END;%') AS old_baseline_removed,
  (pg_get_functiondef(p.oid) LIKE '%peakzone-dupr-v1.2.0%') AS engine_version_updated,
  p.prosecdef AS security_definer
FROM pg_proc p
JOIN pg_namespace n ON n.oid=p.pronamespace
WHERE n.nspname='public' AND p.proname='pz_tournament_record_result_atomic';
