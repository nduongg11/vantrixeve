-- PeakZone / Vân Trì: persistent follow relationships for public profiles.
-- Apply once after migration 43 (community profiles) and migration 75.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.pz_community_profiles') IS NULL THEN
    RAISE EXCEPTION 'Thiếu public.pz_community_profiles. Hãy chạy migration 43 trước.';
  END IF;
  IF to_regclass('public.pz_community_profile_public') IS NULL THEN
    RAISE EXCEPTION 'Thiếu public.pz_community_profile_public. Hãy chạy migration 43 trước.';
  END IF;
END;
$$;

CREATE TABLE IF NOT EXISTS public.pz_community_follows (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code text NOT NULL,
  follower_profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE CASCADE,
  following_profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pz_community_follows_unique UNIQUE (court_code, follower_profile_id, following_profile_id),
  CONSTRAINT pz_community_follows_no_self CHECK (follower_profile_id <> following_profile_id)
);

CREATE INDEX IF NOT EXISTS idx_pz_community_follows_followers
  ON public.pz_community_follows (court_code, following_profile_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pz_community_follows_following
  ON public.pz_community_follows (court_code, follower_profile_id, created_at DESC);

ALTER TABLE public.pz_community_follows ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pz_community_follows FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pz_community_follows TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
