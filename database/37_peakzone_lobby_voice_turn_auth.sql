-- PEAKZONE: validate an active lobby token before issuing short-lived TURN credentials.
-- No existing tables or chat/video RPC behavior is changed.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_lobby_voice_auth(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','extensions','pg_temp'
AS $f$
DECLARE
  v_hash text;
  v_member public.pz_lobby_members%ROWTYPE;
BEGIN
  IF length(coalesce(p_token,'')) < 32 OR length(coalesce(p_token,'')) > 256 THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  v_hash := encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex');
  SELECT * INTO v_member
    FROM public.pz_lobby_members
   WHERE token_hash = v_hash
     AND left_at IS NULL
     AND last_seen > now() - interval '3 minutes'
   LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  IF NOT EXISTS (
    SELECT 1
      FROM public.guest_sessions g
     WHERE g.id = v_member.session_id
       AND g.status = 'active'
       AND g.expires_at > now()
       AND g.court_code = v_member.court_code
       AND g.room_code = v_member.room_code
  ) THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  RETURN jsonb_build_object(
    'status','ok',
    'member_id',v_member.id,
    'court_code',v_member.court_code,
    'room_code',v_member.room_code
  );
END;
$f$;

REVOKE ALL ON FUNCTION public.pz_lobby_voice_auth(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_voice_auth(text) TO anon, authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
