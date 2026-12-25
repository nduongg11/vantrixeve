-- PEAKZONE SQL46: allow an invited former room member to resume their existing
-- guest-backed lobby identity after tapping a direct-call notification.
-- No data is deleted. Reuses the existing guest_sessions and pz_lobby_members rows.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_lobby_resume(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
DECLARE
  gh public.guest_sessions%ROWTYPE;
  lm public.pz_lobby_members%ROWTYPE;
  result jsonb;
  slots jsonb := '[]'::jsonb;
BEGIN
  IF p_session_id IS NULL THEN
    RETURN jsonb_build_object('status','expired');
  END IF;

  SELECT * INTO gh
    FROM public.guest_sessions
   WHERE id = p_session_id
     AND status = 'active'
     AND expires_at IS NOT NULL
     AND expires_at > now()
   FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','expired');
  END IF;

  SELECT * INTO lm
    FROM public.pz_lobby_members
   WHERE session_id = gh.id
     AND upper(trim(court_code)) = upper(trim(gh.court_code))
     AND upper(trim(room_code)) = upper(trim(gh.room_code))
   LIMIT 1;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','not_checked_in');
  END IF;

  -- Do not silently displace the same phone if it is currently active on another session/device.
  IF EXISTS (
    SELECT 1
      FROM public.pz_lobby_members other
     WHERE other.court_code = lm.court_code
       AND other.room_code = lm.room_code
       AND regexp_replace(coalesce(other.phone,''),'[^0-9]','','g') = regexp_replace(coalesce(lm.phone,''),'[^0-9]','','g')
       AND other.session_id <> lm.session_id
       AND other.left_at IS NULL
       AND other.last_seen > now() - interval '3 minutes'
  ) THEN
    RETURN jsonb_build_object('status','already_checked_in');
  END IF;

  -- pz_lobby_join validates the phone hash, room lock/kick rules, current capacity,
  -- and reactivates the same row with a fresh random bearer token. It does not set ready=true.
  result := public.pz_lobby_join(
    gh.court_code,
    gh.room_code,
    lm.phone,
    lm.display_name,
    gh.id
  );
  IF coalesce(result->>'status','') <> 'ok' THEN
    RETURN result;
  END IF;

  SELECT coalesce(time_slots,'[]'::jsonb) INTO slots
    FROM public.pz_lobby_members
   WHERE session_id = gh.id
     AND token_hash = encode(extensions.digest(convert_to(result->>'token','UTF8'),'sha256'),'hex')
     AND left_at IS NULL;

  RETURN result || jsonb_build_object(
    'time_slots', coalesce(slots,'[]'::jsonb),
    'social', coalesce(public.pz_lobby_is_after_21h_vn(), false),
    'social_only', false
  );
END;
$f$;

REVOKE ALL ON FUNCTION public.pz_lobby_resume(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_resume(uuid) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
