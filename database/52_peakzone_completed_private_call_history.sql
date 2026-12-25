-- PEAKZONE SQL52
-- Allow a successfully connected private call to transition from accepted to
-- completed. The Edge Function records exactly one call_log chat event for both
-- participants when the caller ends the call.
BEGIN;

ALTER TABLE public.pz_call_push_invites
  DROP CONSTRAINT IF EXISTS pz_call_push_invites_status_check;

ALTER TABLE public.pz_call_push_invites
  ADD CONSTRAINT pz_call_push_invites_status_check
  CHECK (status IN ('sent','accepted','declined','cancelled','expired','missed','failed','completed'));

NOTIFY pgrst, 'reload schema';
COMMIT;
