-- PeakZone SQL30: server-side match dispatch lease + enable backend dispatcher.
-- Deploy the pz-auto-dispatch Edge Function and set its secrets BEFORE running this file.
-- This migration does not delete or rewrite players, matches, scores, or financial data.
BEGIN;

CREATE TABLE IF NOT EXISTS public.pz_dispatch_locks (
  court_code text PRIMARY KEY,
  lock_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pz_dispatch_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.pz_dispatch_locks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pz_dispatch_locks TO service_role;

CREATE OR REPLACE FUNCTION public.pz_dispatch_claim(p_court_code text, p_lock_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE claimed boolean := false;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' OR p_lock_id IS NULL OR nullif(upper(trim(p_court_code)), '') IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO public.pz_dispatch_locks(court_code, lock_id, expires_at, updated_at)
  VALUES (upper(trim(p_court_code)), p_lock_id, now() + interval '90 seconds', now())
  ON CONFLICT (court_code) DO UPDATE
    SET lock_id = EXCLUDED.lock_id, expires_at = EXCLUDED.expires_at, updated_at = now()
    WHERE public.pz_dispatch_locks.expires_at < now()
  RETURNING true INTO claimed;
  RETURN coalesce(claimed, false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_dispatch_release(p_court_code text, p_lock_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE released integer;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' THEN RETURN false; END IF;
  DELETE FROM public.pz_dispatch_locks
   WHERE court_code = upper(trim(coalesce(p_court_code, ''))) AND lock_id = p_lock_id;
  GET DIAGNOSTICS released = ROW_COUNT;
  RETURN released > 0;
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_dispatch_claim(text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pz_dispatch_release(text, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_dispatch_claim(text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_dispatch_release(text, uuid) TO service_role;

-- Hand off auto-dispatch from the owner browser to the Edge Function.
-- Only a single settings flag is changed; existing business/match records are untouched.
UPDATE public.peakzone_state
   SET data = jsonb_set(
       CASE WHEN jsonb_typeof(data) = 'object' THEN data ELSE '{}'::jsonb END,
       '{settings}',
       coalesce(data->'settings', '{}'::jsonb) || jsonb_build_object('serverAutoDispatch', true),
       true
   ),
   updated_at = now(),
   revision = coalesce(revision, 0) + 1
 WHERE jsonb_typeof(data) = 'object';

NOTIFY pgrst, 'reload schema';
COMMIT;
