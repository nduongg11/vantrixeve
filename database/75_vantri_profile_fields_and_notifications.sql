-- VÂN TRÌ SQL75: public member profile cover/about and in-app community notifications.
-- Additive migration. Does not change attendance, queue, dispatch, finance,
-- authentication, messaging or the Asia/Ho_Chi_Minh 21:00/00:00 controllers.
-- Run only after migrations 43 and 49 are present on the target project.
BEGIN;

DO $preflight$
DECLARE
  v_missing text[] := ARRAY[]::text[];
BEGIN
  IF to_regclass('public.pz_community_profiles') IS NULL THEN
    v_missing := array_append(v_missing, 'public.pz_community_profiles (migration 43)');
  END IF;
  IF to_regclass('public.pz_community_profile_public') IS NULL THEN
    v_missing := array_append(v_missing, 'public.pz_community_profile_public (migration 43)');
  END IF;
  IF to_regclass('public.pz_community_posts') IS NULL THEN
    v_missing := array_append(v_missing, 'public.pz_community_posts (migration 43)');
  END IF;
  IF to_regclass('public.pz_community_comments') IS NULL THEN
    v_missing := array_append(v_missing, 'public.pz_community_comments (migration 43)');
  END IF;
  IF to_regclass('public.pz_community_reactions') IS NULL THEN
    v_missing := array_append(v_missing, 'public.pz_community_reactions (migration 43)');
  END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='pz-community') THEN
    v_missing := array_append(v_missing, 'storage bucket pz-community (migration 43)');
  END IF;
  IF to_regprocedure('public.pz_community_feed_stats(uuid[],uuid)') IS NULL THEN
    v_missing := array_append(v_missing, 'public.pz_community_feed_stats(uuid[],uuid) (migration 49)');
  END IF;
  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'SQL75 stopped. Missing prerequisites: %', array_to_string(v_missing, ', ')
      USING ERRCODE='55000';
  END IF;
END;
$preflight$;

-- Public profile fields. phone_hash remains private in pz_community_profiles.
ALTER TABLE public.pz_community_profiles
  ADD COLUMN IF NOT EXISTS cover_path text,
  ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';
ALTER TABLE public.pz_community_profile_public
  ADD COLUMN IF NOT EXISTS cover_path text,
  ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '';

DO $constraints$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.pz_community_profiles'::regclass
      AND conname='pz_community_profiles_bio_length_check'
  ) THEN
    ALTER TABLE public.pz_community_profiles
      ADD CONSTRAINT pz_community_profiles_bio_length_check CHECK (char_length(bio) <= 320) NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.pz_community_profile_public'::regclass
      AND conname='pz_community_profile_public_bio_length_check'
  ) THEN
    ALTER TABLE public.pz_community_profile_public
      ADD CONSTRAINT pz_community_profile_public_bio_length_check CHECK (char_length(bio) <= 320) NOT VALID;
  END IF;
END;
$constraints$;
ALTER TABLE public.pz_community_profiles VALIDATE CONSTRAINT pz_community_profiles_bio_length_check;
ALTER TABLE public.pz_community_profile_public VALIDATE CONSTRAINT pz_community_profile_public_bio_length_check;

-- Keep the safe public projection in sync without exposing private phone hashes.
CREATE OR REPLACE FUNCTION public.pz_sync_community_profile_public()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
BEGIN
  INSERT INTO public.pz_community_profile_public(
    id,court_code,display_name,avatar_path,cover_path,bio,updated_at
  ) VALUES (
    NEW.id,NEW.court_code,NEW.display_name,NEW.avatar_path,NEW.cover_path,coalesce(NEW.bio,''),NEW.updated_at
  )
  ON CONFLICT(id) DO UPDATE SET
    court_code=EXCLUDED.court_code,
    display_name=EXCLUDED.display_name,
    avatar_path=EXCLUDED.avatar_path,
    cover_path=EXCLUDED.cover_path,
    bio=EXCLUDED.bio,
    updated_at=EXCLUDED.updated_at;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_pz_sync_community_profile_public ON public.pz_community_profiles;
CREATE TRIGGER trg_pz_sync_community_profile_public
AFTER INSERT OR UPDATE OF court_code,display_name,avatar_path,cover_path,bio,updated_at
ON public.pz_community_profiles
FOR EACH ROW EXECUTE FUNCTION public.pz_sync_community_profile_public();

INSERT INTO public.pz_community_profile_public(
  id,court_code,display_name,avatar_path,cover_path,bio,updated_at
)
SELECT id,court_code,display_name,avatar_path,cover_path,coalesce(bio,''),updated_at
FROM public.pz_community_profiles
ON CONFLICT(id) DO UPDATE SET
  court_code=EXCLUDED.court_code,
  display_name=EXCLUDED.display_name,
  avatar_path=EXCLUDED.avatar_path,
  cover_path=EXCLUDED.cover_path,
  bio=EXCLUDED.bio,
  updated_at=EXCLUDED.updated_at;

GRANT SELECT ON public.pz_community_profile_public TO anon, authenticated;
REVOKE ALL ON public.pz_community_profiles FROM PUBLIC, anon, authenticated;

-- In-app activity notifications. These records are private to their recipient;
-- all reads/writes are performed by pz-community with the service-role client.
CREATE TABLE IF NOT EXISTS public.pz_community_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code text NOT NULL,
  recipient_profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE CASCADE,
  actor_profile_id uuid NOT NULL REFERENCES public.pz_community_profiles(id) ON DELETE CASCADE,
  notification_type text NOT NULL CHECK (notification_type IN ('comment','reaction')),
  source_id uuid NOT NULL,
  post_id uuid NOT NULL REFERENCES public.pz_community_posts(id) ON DELETE CASCADE,
  comment_id uuid REFERENCES public.pz_community_comments(id) ON DELETE CASCADE,
  message text NOT NULL DEFAULT '',
  data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz,
  CONSTRAINT pz_community_notifications_event_unique
    UNIQUE(recipient_profile_id,actor_profile_id,notification_type,source_id)
);
CREATE INDEX IF NOT EXISTS idx_pz_community_notifications_recipient_created
  ON public.pz_community_notifications(court_code,recipient_profile_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pz_community_notifications_unread
  ON public.pz_community_notifications(court_code,recipient_profile_id,created_at DESC)
  WHERE read_at IS NULL;

ALTER TABLE public.pz_community_notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pz_community_notifications FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.pz_community_notifications TO service_role;

CREATE OR REPLACE FUNCTION public.pz_community_notify_comment()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_recipient uuid;
  v_court text;
  v_actor_name text;
BEGIN
  SELECT p.author_profile_id,p.court_code
    INTO v_recipient,v_court
  FROM public.pz_community_posts p
  WHERE p.id=NEW.post_id AND p.is_deleted=false;
  IF v_recipient IS NULL OR v_recipient=NEW.profile_id THEN RETURN NEW; END IF;

  SELECT coalesce(display_name,'Thành viên') INTO v_actor_name
  FROM public.pz_community_profile_public WHERE id=NEW.profile_id;

  INSERT INTO public.pz_community_notifications(
    court_code,recipient_profile_id,actor_profile_id,notification_type,
    source_id,post_id,comment_id,message,data,created_at,read_at
  ) VALUES (
    v_court,v_recipient,NEW.profile_id,'comment',NEW.id,NEW.post_id,NEW.id,
    left(coalesce(v_actor_name,'Thành viên'),60)||' đã bình luận bài viết của bạn.',
    jsonb_build_object('post_id',NEW.post_id,'comment_id',NEW.id),clock_timestamp(),NULL
  )
  ON CONFLICT(recipient_profile_id,actor_profile_id,notification_type,source_id)
  DO UPDATE SET message=EXCLUDED.message,data=EXCLUDED.data,created_at=EXCLUDED.created_at,read_at=NULL;
  RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_community_notify_reaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_recipient uuid;
  v_court text;
  v_actor_name text;
BEGIN
  IF TG_OP='UPDATE' AND OLD.reaction IS NOT DISTINCT FROM NEW.reaction THEN RETURN NEW; END IF;

  SELECT p.author_profile_id,p.court_code
    INTO v_recipient,v_court
  FROM public.pz_community_posts p
  WHERE p.id=NEW.post_id AND p.is_deleted=false;
  IF v_recipient IS NULL OR v_recipient=NEW.profile_id THEN RETURN NEW; END IF;

  SELECT coalesce(display_name,'Thành viên') INTO v_actor_name
  FROM public.pz_community_profile_public WHERE id=NEW.profile_id;

  INSERT INTO public.pz_community_notifications(
    court_code,recipient_profile_id,actor_profile_id,notification_type,
    source_id,post_id,message,data,created_at,read_at
  ) VALUES (
    v_court,v_recipient,NEW.profile_id,'reaction',NEW.id,NEW.post_id,
    left(coalesce(v_actor_name,'Thành viên'),60)||' đã bày tỏ cảm xúc với bài viết của bạn.',
    jsonb_build_object('post_id',NEW.post_id,'reaction',NEW.reaction),clock_timestamp(),NULL
  )
  ON CONFLICT(recipient_profile_id,actor_profile_id,notification_type,source_id)
  DO UPDATE SET message=EXCLUDED.message,data=EXCLUDED.data,created_at=EXCLUDED.created_at,read_at=NULL;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_pz_community_notify_comment ON public.pz_community_comments;
CREATE TRIGGER trg_pz_community_notify_comment
AFTER INSERT ON public.pz_community_comments
FOR EACH ROW WHEN (NEW.is_deleted=false)
EXECUTE FUNCTION public.pz_community_notify_comment();

DROP TRIGGER IF EXISTS trg_pz_community_notify_reaction ON public.pz_community_reactions;
CREATE TRIGGER trg_pz_community_notify_reaction
AFTER INSERT OR UPDATE OF reaction ON public.pz_community_reactions
FOR EACH ROW EXECUTE FUNCTION public.pz_community_notify_reaction();

REVOKE ALL ON FUNCTION public.pz_sync_community_profile_public() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pz_community_notify_comment() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pz_community_notify_reaction() FROM PUBLIC, anon, authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

-- Read-only post-migration verification.
SELECT 'profile cover/bio' AS check_name,
       EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_community_profiles' AND column_name='cover_path')
       AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_community_profiles' AND column_name='bio')
       AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_community_profile_public' AND column_name='cover_path')
       AND EXISTS(SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_community_profile_public' AND column_name='bio') AS pass
UNION ALL
SELECT 'in-app notifications table',to_regclass('public.pz_community_notifications') IS NOT NULL
UNION ALL
SELECT 'notification triggers',
       EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='trg_pz_community_notify_comment' AND NOT tgisinternal)
       AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='trg_pz_community_notify_reaction' AND NOT tgisinternal);
