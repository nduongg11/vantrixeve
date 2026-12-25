-- PEAKZONE SQL71: soft-delete tournaments without deleting historical competition data.
-- Deleted tournaments are hidden from active/public listings; athlete history and DUPR remain intact.
BEGIN;
DO $preflight$
BEGIN
  IF to_regclass('public.pz_tournaments') IS NULL THEN
    RAISE EXCEPTION 'SQL71 stopped: public.pz_tournaments is missing. Apply the tournament migrations first.';
  END IF;
END;
$preflight$;
ALTER TABLE public.pz_tournaments
  ADD COLUMN IF NOT EXISTS deleted_at timestamptz;
CREATE INDEX IF NOT EXISTS idx_pz_tournaments_active_by_court
  ON public.pz_tournaments(court_code, starts_at DESC)
  WHERE deleted_at IS NULL;
NOTIFY pgrst,'reload schema';
COMMIT;
SELECT column_name,data_type
FROM information_schema.columns
WHERE table_schema='public' AND table_name='pz_tournaments' AND column_name='deleted_at';
