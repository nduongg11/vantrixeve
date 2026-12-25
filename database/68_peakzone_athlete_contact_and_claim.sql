-- PEAKZONE SQL68: optional athlete phone identity and verified account claim.
-- Additive migration: stores only a SHA-256 phone hash, never the raw phone.
-- Preserves athlete profile IDs, registration links, match history and DUPR history.
BEGIN;

DO $precheck$
BEGIN
  IF to_regclass('public.pz_tournament_athlete_profiles') IS NULL THEN
    RAISE EXCEPTION 'SQL68 stopped: run SQL65 first; pz_tournament_athlete_profiles is missing.';
  END IF;
  IF to_regclass('public.pz_community_profiles') IS NULL THEN
    RAISE EXCEPTION 'SQL68 stopped: pz_community_profiles is missing.';
  END IF;
END;
$precheck$;

ALTER TABLE public.pz_tournament_athlete_profiles
  ADD COLUMN IF NOT EXISTS phone_hash text,
  ADD COLUMN IF NOT EXISTS claimed_profile_id uuid,
  ADD COLUMN IF NOT EXISTS claimed_at timestamptz;

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.pz_tournament_athlete_profiles'::regclass
      AND conname='pz_tournament_athlete_claimed_profile_fk'
  ) THEN
    ALTER TABLE public.pz_tournament_athlete_profiles
      ADD CONSTRAINT pz_tournament_athlete_claimed_profile_fk
      FOREIGN KEY (claimed_profile_id)
      REFERENCES public.pz_community_profiles(id)
      ON DELETE SET NULL;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.pz_tournament_athlete_profiles'::regclass
      AND conname='pz_tournament_athlete_phone_hash_format'
  ) THEN
    ALTER TABLE public.pz_tournament_athlete_profiles
      ADD CONSTRAINT pz_tournament_athlete_phone_hash_format
      CHECK (phone_hash IS NULL OR phone_hash ~ '^[0-9a-f]{64}$');
  END IF;
END;
$constraints$;

CREATE INDEX IF NOT EXISTS idx_pz_tournament_athlete_phone_claim
  ON public.pz_tournament_athlete_profiles(court_code, phone_hash)
  WHERE phone_hash IS NOT NULL AND claimed_profile_id IS NULL;
CREATE INDEX IF NOT EXISTS idx_pz_tournament_athlete_claimed_profile
  ON public.pz_tournament_athlete_profiles(claimed_profile_id)
  WHERE claimed_profile_id IS NOT NULL;

ALTER TABLE public.pz_tournament_athlete_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pz_tournament_athlete_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT, UPDATE ON public.pz_tournament_athlete_profiles TO service_role;

-- Ensure visible tournament changes can be delivered to authorized subscribers.
DO $realtime$
DECLARE t text;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    FOREACH t IN ARRAY ARRAY[
      'pz_tournaments','pz_tournament_categories','pz_tournament_registrations',
      'pz_tournament_groups','pz_tournament_group_entries','pz_tournament_matches',
      'pz_tournament_dupr_events','pz_tournament_summaries','pz_tournament_gallery'
    ] LOOP
      IF to_regclass('public.'||t) IS NOT NULL THEN
        BEGIN
          EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I',t);
        EXCEPTION WHEN duplicate_object THEN
          NULL;
        END;
      END IF;
    END LOOP;
  END IF;
END;
$realtime$;

COMMIT;
