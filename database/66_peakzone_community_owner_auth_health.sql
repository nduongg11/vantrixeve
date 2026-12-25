-- PEAKZONE SQL66
-- Fixes service-role verification of venue-owner lounge sessions in pz-community.
-- Also verifies migration 43 + 49 prerequisites used by the Community feed.
-- Additive and idempotent: does not alter posts, profiles, guest sessions or lobby rows.
BEGIN;

DO $preflight$
DECLARE
  v_missing text[] := ARRAY[]::text[];
  v_obj text;
BEGIN
  FOREACH v_obj IN ARRAY ARRAY[
    'public.pz_owner_token_court(text)',
    'public.pz_community_profiles',
    'public.pz_community_profile_public',
    'public.pz_community_posts',
    'public.pz_community_reactions',
    'public.pz_community_comments',
    'public.pz_community_reports',
    'public.pz_call_push_invites',
    'public.pz_native_call_devices',
    'public.pz_chat_push_deliveries',
    'public.pz_community_feed_stats(uuid[],uuid)',
    'public.pz_room_send(text,text,jsonb)',
    'public.pz_lobby_members',
    'public.guest_sessions'
  ] LOOP
    IF left(v_obj,7) = 'public.' AND position('(' IN v_obj) > 0 THEN
      IF to_regprocedure(v_obj) IS NULL THEN v_missing := array_append(v_missing,v_obj); END IF;
    ELSE
      IF to_regclass(v_obj) IS NULL THEN v_missing := array_append(v_missing,v_obj); END IF;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='pz-community') THEN
    v_missing := array_append(v_missing,'storage.buckets:pz-community');
  END IF;

  IF cardinality(v_missing) > 0 THEN
    RAISE EXCEPTION 'SQL66 stopped. Missing prerequisites from migrations 21/43/49: %', array_to_string(v_missing, ', ')
      USING ERRCODE='55000';
  END IF;
END;
$preflight$;

-- pz-community uses the service-role client. The owner token validator was
-- intentionally revoked from public/anon/authenticated; explicitly authorize
-- only the trusted Edge Function role to call it.
REVOKE ALL ON FUNCTION public.pz_owner_token_court(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_owner_token_court(text) TO service_role;

-- Preserve migration 49's service-role-only feed aggregation boundary.
REVOKE ALL ON FUNCTION public.pz_community_feed_stats(uuid[],uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_community_feed_stats(uuid[],uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Read-only verification result. Every expected row should report PASS.
WITH expected(object_name, present) AS (
  SELECT 'migration 43: pz_community_profiles', to_regclass('public.pz_community_profiles') IS NOT NULL UNION ALL
  SELECT 'migration 43: pz_community_profile_public', to_regclass('public.pz_community_profile_public') IS NOT NULL UNION ALL
  SELECT 'migration 43: pz_community_posts', to_regclass('public.pz_community_posts') IS NOT NULL UNION ALL
  SELECT 'migration 43: pz_community_reactions', to_regclass('public.pz_community_reactions') IS NOT NULL UNION ALL
  SELECT 'migration 43: pz_community_comments', to_regclass('public.pz_community_comments') IS NOT NULL UNION ALL
  SELECT 'migration 43: pz_community_reports', to_regclass('public.pz_community_reports') IS NOT NULL UNION ALL
  SELECT 'migration 43: pz_call_push_invites', to_regclass('public.pz_call_push_invites') IS NOT NULL UNION ALL
  SELECT 'migration 43: pz_native_call_devices', to_regclass('public.pz_native_call_devices') IS NOT NULL UNION ALL
  SELECT 'migration 43: storage bucket pz-community', EXISTS (SELECT 1 FROM storage.buckets WHERE id='pz-community') UNION ALL
  SELECT 'migration 49: pz_chat_push_deliveries', to_regclass('public.pz_chat_push_deliveries') IS NOT NULL UNION ALL
  SELECT 'migration 49: pz_community_feed_stats', to_regprocedure('public.pz_community_feed_stats(uuid[],uuid)') IS NOT NULL UNION ALL
  SELECT 'migration 49: pz_room_send', to_regprocedure('public.pz_room_send(text,text,jsonb)') IS NOT NULL UNION ALL
  SELECT 'owner auth: pz_owner_token_court', to_regprocedure('public.pz_owner_token_court(text)') IS NOT NULL UNION ALL
  SELECT 'owner auth: service_role may execute validator', has_function_privilege('service_role','public.pz_owner_token_court(text)','EXECUTE')
)
SELECT object_name, CASE WHEN present THEN 'PASS' ELSE 'FAIL' END AS status FROM expected ORDER BY object_name;

-- RLS and policy coverage for migration 43/49.
SELECT c.relname AS table_name, c.relrowsecurity AS rls_enabled,
       (SELECT count(*) FROM pg_policies p WHERE p.schemaname='public' AND p.tablename=c.relname) AS policy_count
FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
WHERE n.nspname='public' AND c.relname = ANY(ARRAY[
  'pz_community_profiles','pz_community_profile_public','pz_community_posts',
  'pz_community_reactions','pz_community_comments','pz_community_reports',
  'pz_call_push_invites','pz_native_call_devices','pz_chat_push_deliveries'
])
ORDER BY c.relname;

-- Realtime publication check for the community feed tables.
SELECT t.table_name,
       EXISTS (SELECT 1 FROM pg_publication_tables p
               WHERE p.pubname='supabase_realtime' AND p.schemaname='public' AND p.tablename=t.table_name) AS in_supabase_realtime
FROM (VALUES ('pz_community_posts'),('pz_community_comments'),('pz_community_reactions'),('pz_community_profile_public')) AS t(table_name)
ORDER BY t.table_name;
