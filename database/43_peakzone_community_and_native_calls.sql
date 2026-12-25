-- PEAKZONE Community + native call device registry.
-- Additive migration: does not alter existing lobby, chat, check-in, booking or finance tables.
-- Apply after the current PeakZone migrations (including 42).
BEGIN;

CREATE TABLE IF NOT EXISTS public.pz_community_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code text NOT NULL,
  phone_hash text NOT NULL,
  display_name text NOT NULL DEFAULT 'Thành viên',
  avatar_path text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (court_code, phone_hash)
);


-- Public projection deliberately excludes phone_hash; hashed phone identifiers stay private.
CREATE TABLE IF NOT EXISTS public.pz_community_profile_public (
  id uuid PRIMARY KEY REFERENCES public.pz_community_profiles(id) ON DELETE CASCADE,
  court_code text NOT NULL,
  display_name text NOT NULL DEFAULT 'Thành viên',
  avatar_path text,
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_community_profile_public_court ON public.pz_community_profile_public(court_code);

CREATE OR REPLACE FUNCTION public.pz_sync_community_profile_public()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.pz_community_profile_public(id,court_code,display_name,avatar_path,updated_at)
  VALUES(NEW.id,NEW.court_code,NEW.display_name,NEW.avatar_path,NEW.updated_at)
  ON CONFLICT(id) DO UPDATE SET court_code=EXCLUDED.court_code,
    display_name=EXCLUDED.display_name,avatar_path=EXCLUDED.avatar_path,updated_at=EXCLUDED.updated_at;
  RETURN NEW;
END; $$;
DROP TRIGGER IF EXISTS trg_pz_sync_community_profile_public ON public.pz_community_profiles;
CREATE TRIGGER trg_pz_sync_community_profile_public
AFTER INSERT OR UPDATE OF court_code,display_name,avatar_path,updated_at ON public.pz_community_profiles
FOR EACH ROW EXECUTE FUNCTION public.pz_sync_community_profile_public();
INSERT INTO public.pz_community_profile_public(id,court_code,display_name,avatar_path,updated_at)
SELECT id,court_code,display_name,avatar_path,updated_at FROM public.pz_community_profiles
ON CONFLICT(id) DO UPDATE SET court_code=EXCLUDED.court_code,display_name=EXCLUDED.display_name,
  avatar_path=EXCLUDED.avatar_path,updated_at=EXCLUDED.updated_at;

CREATE TABLE IF NOT EXISTS public.pz_community_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code text NOT NULL,
  author_profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE RESTRICT,
  category text NOT NULL DEFAULT 'moment' CHECK (category IN ('checkin','achievement','gathering','moment')),
  content text NOT NULL DEFAULT '',
  media jsonb NOT NULL DEFAULT '[]'::jsonb,
  verified_checkin boolean NOT NULL DEFAULT false,
  verified_checkin_at timestamptz,
  verified_room_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  is_deleted boolean NOT NULL DEFAULT false,
  CHECK (char_length(content) <= 2200),
  CHECK (jsonb_typeof(media) = 'array')
);
CREATE INDEX IF NOT EXISTS idx_pz_community_posts_feed
  ON public.pz_community_posts(court_code, created_at DESC) WHERE is_deleted = false;
CREATE INDEX IF NOT EXISTS idx_pz_community_posts_author
  ON public.pz_community_posts(author_profile_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.pz_community_reactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.pz_community_posts(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE CASCADE,
  reaction text NOT NULL DEFAULT 'like' CHECK (reaction IN ('like','love','haha','wow','clap')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(post_id, profile_id)
);
CREATE INDEX IF NOT EXISTS idx_pz_community_reactions_post ON public.pz_community_reactions(post_id);

CREATE TABLE IF NOT EXISTS public.pz_community_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.pz_community_posts(id) ON DELETE CASCADE,
  profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE CASCADE,
  content text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  is_deleted boolean NOT NULL DEFAULT false,
  CHECK (char_length(content) BETWEEN 1 AND 1200)
);
CREATE INDEX IF NOT EXISTS idx_pz_community_comments_post ON public.pz_community_comments(post_id, created_at ASC);
ALTER TABLE public.pz_community_comments
  ADD COLUMN IF NOT EXISTS parent_comment_id uuid REFERENCES public.pz_community_comments(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS idx_pz_community_comments_parent
  ON public.pz_community_comments(parent_comment_id) WHERE parent_comment_id IS NOT NULL;
ALTER TABLE public.pz_community_reactions REPLICA IDENTITY FULL;

CREATE TABLE IF NOT EXISTS public.pz_community_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.pz_community_posts(id) ON DELETE CASCADE,
  reporter_profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE CASCADE,
  reason text NOT NULL DEFAULT 'other',
  details text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','reviewing','resolved','ignored')),
  UNIQUE(post_id, reporter_profile_id)
);

-- Call invitation idempotency and native device registration; separate from chat data.
CREATE TABLE IF NOT EXISTS public.pz_call_push_invites (
  call_id uuid PRIMARY KEY,
  court_code text NOT NULL,
  room_code text NOT NULL,
  caller_member_id uuid NOT NULL,
  recipient_member_id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  call_video boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'sent' CHECK (status IN ('sent','accepted','declined','cancelled','expired'))
);
ALTER TABLE public.pz_call_push_invites ADD COLUMN IF NOT EXISTS call_video boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.pz_native_call_devices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code text NOT NULL,
  phone_hash text NOT NULL,
  platform text NOT NULL CHECK (platform IN ('ios','android')),
  token_type text NOT NULL CHECK (token_type IN ('ios_voip','android_fcm')),
  device_token text NOT NULL,
  app_id text NOT NULL DEFAULT 'com.vantri.peakzone',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(court_code, phone_hash, platform, token_type, device_token)
);
CREATE INDEX IF NOT EXISTS idx_pz_native_call_devices_user
  ON public.pz_native_call_devices(court_code, phone_hash, platform);

ALTER TABLE public.pz_community_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_community_profile_public ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_community_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_community_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_community_reports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_call_push_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_native_call_devices ENABLE ROW LEVEL SECURITY;

-- Public community content may be read by anyone with the public venue link.
-- All inserts/updates/deletes are performed by the Edge Function using service-role credentials.
DROP POLICY IF EXISTS pz_community_profiles_read ON public.pz_community_profiles;
DROP POLICY IF EXISTS pz_community_profile_public_read ON public.pz_community_profile_public;
CREATE POLICY pz_community_profile_public_read ON public.pz_community_profile_public
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS pz_community_posts_read ON public.pz_community_posts;
CREATE POLICY pz_community_posts_read ON public.pz_community_posts
  FOR SELECT TO anon, authenticated USING (is_deleted = false);
DROP POLICY IF EXISTS pz_community_reactions_read ON public.pz_community_reactions;
CREATE POLICY pz_community_reactions_read ON public.pz_community_reactions
  FOR SELECT TO anon, authenticated USING (true);
DROP POLICY IF EXISTS pz_community_comments_read ON public.pz_community_comments;
CREATE POLICY pz_community_comments_read ON public.pz_community_comments
  FOR SELECT TO anon, authenticated USING (is_deleted = false);

REVOKE ALL ON public.pz_community_profiles, public.pz_community_profile_public,
  public.pz_community_posts, public.pz_community_reactions, public.pz_community_comments,
  public.pz_community_reports, public.pz_call_push_invites,
  public.pz_native_call_devices FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.pz_community_profile_public, public.pz_community_posts,
  public.pz_community_reactions, public.pz_community_comments TO anon, authenticated;

-- Private identity, reports and call-device tokens are never exposed via anon REST.
REVOKE ALL ON public.pz_community_reports, public.pz_call_push_invites,
  public.pz_native_call_devices FROM anon, authenticated;

-- Dedicated public-read bucket; uploads use one-time signed upload URLs issued by pz-community.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('pz-community', 'pz-community', true, 26214400,
  ARRAY['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 26214400,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- Enable Realtime only for the additive Community tables.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_community_posts; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_community_comments; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_community_reactions; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_community_profile_public; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END $$;

COMMIT;
