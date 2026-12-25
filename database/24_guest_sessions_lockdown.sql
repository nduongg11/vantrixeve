-- PeakZone: remove direct client access to guest_sessions.
-- Prerequisite: deploy the matching pz-send-push Edge Function and frontend first,
-- then apply SQL 22, 23 and this SQL 24. The guest RPCs run SECURITY DEFINER.

BEGIN;

REVOKE ALL PRIVILEGES ON TABLE public.guest_sessions FROM PUBLIC, anon, authenticated;

-- Remove the old permissive policies that are no longer needed once clients
-- cannot access the table directly. SECURITY DEFINER RPCs execute as their owner.
DROP POLICY IF EXISTS guest_sessions_anon_insert ON public.guest_sessions;
DROP POLICY IF EXISTS guest_sessions_authenticated_manage ON public.guest_sessions;

COMMIT;

-- service_role retains its existing access for trusted server-side operations.
-- Do not grant direct table access back to anon/authenticated.
