-- PEAKZONE SQL45: tournament system. Additive; does not alter existing player/DUPR/chat tables.
-- Apply after SQL43 and SQL44. Tournament identity uses existing PEAKZONE community profiles.
BEGIN;

CREATE TABLE IF NOT EXISTS public.pz_tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code text NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 120),
  cover_path text,
  description text NOT NULL DEFAULT '',
  starts_at date NOT NULL,
  venue text NOT NULL DEFAULT '',
  registration_deadline date,
  fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (fee >= 0),
  capacity integer NOT NULL DEFAULT 64 CHECK (capacity BETWEEN 2 AND 512),
  format text NOT NULL DEFAULT 'groups_knockout' CHECK (format IN ('groups_knockout','round_robin','knockout')),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','registration_open','registration_closed','in_progress','completed','cancelled')),
  prize text NOT NULL DEFAULT '',
  published boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_tournaments_court_status ON public.pz_tournaments(court_code,status,starts_at DESC);

CREATE TABLE IF NOT EXISTS public.pz_tournament_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.pz_tournaments(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code IN ('mens_singles','womens_singles','mens_doubles','womens_doubles','mixed_doubles')),
  label text NOT NULL,
  capacity integer NOT NULL DEFAULT 64 CHECK (capacity BETWEEN 2 AND 512),
  group_count integer NOT NULL DEFAULT 0 CHECK (group_count BETWEEN 0 AND 64),
  advancers_per_group integer NOT NULL DEFAULT 0 CHECK (advancers_per_group BETWEEN 0 AND 32),
  seeded_by_dupr boolean NOT NULL DEFAULT false,
  group_rounds text NOT NULL DEFAULT 'single' CHECK (group_rounds IN ('single','double')),
  tiebreakers jsonb NOT NULL DEFAULT '["wins","head_to_head","point_diff","points_for","dupr"]'::jsonb,
  registration_locked boolean NOT NULL DEFAULT false,
  bracket_locked boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(tournament_id,code)
);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_categories_tournament ON public.pz_tournament_categories(tournament_id);

CREATE TABLE IF NOT EXISTS public.pz_tournament_registrations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.pz_tournament_categories(id) ON DELETE CASCADE,
  player_one_profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE RESTRICT,
  player_two_profile_id uuid REFERENCES public.pz_community_profiles(id) ON DELETE RESTRICT,
  team_name text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  dupr_at_registration jsonb NOT NULL DEFAULT '{}'::jsonb,
  dupr_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  registered_at timestamptz NOT NULL DEFAULT now(),
  approved_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (player_two_profile_id IS NULL OR player_two_profile_id <> player_one_profile_id)
);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_reg_category ON public.pz_tournament_registrations(category_id,status,registered_at);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pz_tournament_reg_player_one ON public.pz_tournament_registrations(category_id,player_one_profile_id) WHERE status <> 'cancelled' AND status <> 'rejected';
CREATE UNIQUE INDEX IF NOT EXISTS idx_pz_tournament_reg_player_two ON public.pz_tournament_registrations(category_id,player_two_profile_id) WHERE player_two_profile_id IS NOT NULL AND status <> 'cancelled' AND status <> 'rejected';

CREATE OR REPLACE FUNCTION public.pz_tournament_check_duplicate_players()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public','pg_temp' AS $f$
DECLARE v_capacity integer; v_active integer;
BEGIN
  SELECT capacity INTO v_capacity FROM public.pz_tournament_categories WHERE id=NEW.category_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Tournament category was not found'; END IF;
  IF NEW.status IN ('pending','approved') THEN
    SELECT count(*) INTO v_active FROM public.pz_tournament_registrations r
    WHERE r.category_id=NEW.category_id AND r.id<>coalesce(NEW.id,'00000000-0000-0000-0000-000000000000'::uuid)
      AND r.status IN ('pending','approved');
    IF v_active>=v_capacity THEN RAISE EXCEPTION 'Tournament category capacity has been reached'; END IF;
  END IF;
  IF NEW.player_two_profile_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.pz_tournament_registrations r
    WHERE r.category_id=NEW.category_id AND r.id<>coalesce(NEW.id,'00000000-0000-0000-0000-000000000000'::uuid)
      AND r.status NOT IN ('cancelled','rejected')
      AND (r.player_one_profile_id IN (NEW.player_one_profile_id,NEW.player_two_profile_id)
        OR r.player_two_profile_id IN (NEW.player_one_profile_id,NEW.player_two_profile_id))
  ) THEN RAISE EXCEPTION 'A player is already registered in this category'; END IF;
  IF EXISTS (
    SELECT 1 FROM public.pz_tournament_registrations r
    WHERE r.category_id=NEW.category_id AND r.id<>coalesce(NEW.id,'00000000-0000-0000-0000-000000000000'::uuid)
      AND r.status NOT IN ('cancelled','rejected')
      AND (r.player_one_profile_id=NEW.player_one_profile_id OR r.player_two_profile_id=NEW.player_one_profile_id
        OR (NEW.player_two_profile_id IS NOT NULL AND (r.player_one_profile_id=NEW.player_two_profile_id OR r.player_two_profile_id=NEW.player_two_profile_id)))
  ) THEN RAISE EXCEPTION 'A player is already registered in this category'; END IF;
  RETURN NEW;
END;
$f$;
DROP TRIGGER IF EXISTS trg_pz_tournament_duplicate_players ON public.pz_tournament_registrations;
CREATE TRIGGER trg_pz_tournament_duplicate_players BEFORE INSERT OR UPDATE OF category_id,player_one_profile_id,player_two_profile_id,status
ON public.pz_tournament_registrations FOR EACH ROW EXECUTE FUNCTION public.pz_tournament_check_duplicate_players();

CREATE TABLE IF NOT EXISTS public.pz_tournament_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.pz_tournament_categories(id) ON DELETE CASCADE,
  label text NOT NULL,
  order_no integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(category_id,label), UNIQUE(category_id,order_no)
);
CREATE TABLE IF NOT EXISTS public.pz_tournament_group_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id uuid NOT NULL REFERENCES public.pz_tournament_groups(id) ON DELETE CASCADE,
  registration_id uuid NOT NULL REFERENCES public.pz_tournament_registrations(id) ON DELETE CASCADE,
  seed_no integer NOT NULL,
  dupr_seed numeric(5,3),
  UNIQUE(group_id,registration_id), UNIQUE(group_id,seed_no)
);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_group_entries_registration ON public.pz_tournament_group_entries(registration_id);

CREATE TABLE IF NOT EXISTS public.pz_tournament_matches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  category_id uuid NOT NULL REFERENCES public.pz_tournament_categories(id) ON DELETE CASCADE,
  stage text NOT NULL CHECK (stage IN ('group','knockout')),
  group_id uuid REFERENCES public.pz_tournament_groups(id) ON DELETE SET NULL,
  round_no integer NOT NULL DEFAULT 1,
  match_no integer NOT NULL DEFAULT 1,
  team_a_registration_id uuid REFERENCES public.pz_tournament_registrations(id) ON DELETE SET NULL,
  team_b_registration_id uuid REFERENCES public.pz_tournament_registrations(id) ON DELETE SET NULL,
  score_a integer,
  score_b integer,
  status text NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled','completed','postponed','cancelled','forfeit')),
  winner_registration_id uuid REFERENCES public.pz_tournament_registrations(id) ON DELETE SET NULL,
  court_label text NOT NULL DEFAULT '',
  scheduled_at timestamptz,
  next_match_id uuid REFERENCES public.pz_tournament_matches(id) ON DELETE SET NULL,
  next_slot text CHECK (next_slot IN ('a','b')),
  is_bye boolean NOT NULL DEFAULT false,
  result_note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (team_a_registration_id IS NULL OR team_b_registration_id IS NULL OR team_a_registration_id <> team_b_registration_id),
  CHECK (status <> 'completed' OR winner_registration_id IS NOT NULL OR is_bye)
);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_matches_category ON public.pz_tournament_matches(category_id,stage,round_no,match_no);

CREATE TABLE IF NOT EXISTS public.pz_tournament_result_audit (
  id bigserial PRIMARY KEY,
  match_id uuid NOT NULL REFERENCES public.pz_tournament_matches(id) ON DELETE CASCADE,
  changed_by text NOT NULL DEFAULT 'owner',
  old_result jsonb NOT NULL DEFAULT '{}'::jsonb,
  new_result jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_result_audit_match ON public.pz_tournament_result_audit(match_id,created_at DESC);

CREATE TABLE IF NOT EXISTS public.pz_tournament_summaries (
  tournament_id uuid PRIMARY KEY REFERENCES public.pz_tournaments(id) ON DELETE CASCADE,
  summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  poster_path text,
  published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.pz_tournament_gallery (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.pz_tournaments(id) ON DELETE CASCADE,
  media_path text NOT NULL,
  mime text NOT NULL CHECK (mime IN ('image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime')),
  kind text NOT NULL DEFAULT 'moment' CHECK (kind IN ('opening','match','award','team','behind_scenes','video','moment')),
  caption text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_gallery ON public.pz_tournament_gallery(tournament_id,created_at DESC);

-- Edge Function uses the existing owner token / guest lobby token. No direct table access from browsers.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['pz_tournaments','pz_tournament_categories','pz_tournament_registrations','pz_tournament_groups',
    'pz_tournament_group_entries','pz_tournament_matches','pz_tournament_result_audit','pz_tournament_summaries','pz_tournament_gallery']
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated',t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role',t);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION public.pz_tournament_check_duplicate_players() FROM PUBLIC, anon, authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.pz_tournament_result_audit_id_seq TO service_role;

INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('pz-tournaments','pz-tournaments',true,52428800,
  ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
ON CONFLICT (id) DO UPDATE SET public=true,file_size_limit=52428800,allowed_mime_types=EXCLUDED.allowed_mime_types;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournaments; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_categories; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_registrations; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_matches; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_summaries; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_gallery; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

COMMIT;
