-- VÂN TRÌ SQL76: server-side authorization for the venue-wide LiveKit room.
-- Guest sessions keep the existing session/expiry checks. Owner lounge sessions
-- are admitted only when BOTH the owner token and lobby-member token match via
-- the existing pz_lobby_owner_ping RPC. No room/check-in/queue records are changed.
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.pz_lobby_members') IS NULL THEN
    RAISE EXCEPTION 'SQL76 stopped: public.pz_lobby_members is missing.';
  END IF;
  IF to_regclass('public.guest_sessions') IS NULL THEN
    RAISE EXCEPTION 'SQL76 stopped: public.guest_sessions is missing.';
  END IF;
  IF to_regprocedure('public.pz_lobby_owner_ping(text,text)') IS NULL THEN
    RAISE EXCEPTION 'SQL76 stopped: pz_lobby_owner_ping(text,text) is missing. Apply migration 67 first.';
  END IF;
  IF to_regprocedure('public.pz_owner_token_court(text)') IS NULL THEN
    RAISE EXCEPTION 'SQL76 stopped: pz_owner_token_court(text) is missing. Apply owner authentication migration first.';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.pz_lobby_video_auth(p_token text, p_owner text DEFAULT '')
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_hash text;
  v_member public.pz_lobby_members%ROWTYPE;
  v_guest_valid boolean := false;
  v_owner_result jsonb;
  v_is_owner boolean := false;
BEGIN
  IF coalesce(length(p_token),0) < 40 OR coalesce(length(p_token),0) > 200 THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  v_hash := encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex');
  SELECT * INTO v_member
  FROM public.pz_lobby_members
  WHERE token_hash=v_hash
    AND left_at IS NULL
    AND last_seen > now() - interval '3 minutes'
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.guest_sessions g
    WHERE g.id=v_member.session_id
      AND g.status='active'
      AND g.expires_at>now()
      AND g.court_code=v_member.court_code
      AND g.room_code=v_member.room_code
  ) INTO v_guest_valid;

  IF NOT v_guest_valid THEN
    -- Owner sessions intentionally do not create guest_sessions rows.
    -- Validate the owner token and the lobby token together; never accept an
    -- owner token by itself and never mint a guest session as a side effect.
    IF coalesce(length(p_owner),0) < 40 OR coalesce(length(p_owner),0) > 200 THEN
      RETURN jsonb_build_object('status','unauthorized');
    END IF;
    v_owner_result := public.pz_lobby_owner_ping(p_owner,p_token);
    IF coalesce(v_owner_result->>'status','') <> 'ok'
       OR upper(trim(coalesce(v_owner_result->>'court_code',''))) <> upper(trim(v_member.court_code))
       OR coalesce(v_owner_result->>'is_owner','false') <> 'true' THEN
      RETURN jsonb_build_object('status','unauthorized');
    END IF;
    v_is_owner := true;
  END IF;

  RETURN jsonb_build_object(
    'status','ok',
    'member_id',v_member.id,
    'court_code',upper(trim(v_member.court_code)),
    'room_code',upper(trim(v_member.room_code)),
    'display_name',left(coalesce(v_member.display_name,'Thành viên'),60),
    'is_owner',v_is_owner
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_video_auth(text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_video_auth(text,text) TO service_role;

NOTIFY pgrst,'reload schema';
COMMIT;

-- Read-only verification.
SELECT to_regprocedure('public.pz_lobby_video_auth(text,text)') IS NOT NULL AS function_exists,
       has_function_privilege('service_role','public.pz_lobby_video_auth(text,text)','EXECUTE') AS service_role_can_execute,
       has_function_privilege('anon','public.pz_lobby_video_auth(text,text)','EXECUTE') AS anon_cannot_execute;
