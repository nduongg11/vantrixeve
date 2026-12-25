-- PeakZone: multi-time-slot check-in and room directory views.
-- Apply AFTER SQL26. Does not change guest-session expiry or owner authorization.
BEGIN;

ALTER TABLE public.pz_lobby_members
  ADD COLUMN IF NOT EXISTS time_slots jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.pz_lobby_join(
  p_court text, p_room text, p_phone text, p_name text, p_session_id uuid, p_time_slots jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE result jsonb; tok text; slots_count integer;
BEGIN
  IF jsonb_typeof(p_time_slots) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid_time_slots');
  END IF;
  slots_count := jsonb_array_length(p_time_slots);
  IF slots_count < 1 OR slots_count > 24
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_time_slots) AS t(v) WHERE jsonb_typeof(v) <> 'string'
       OR length(v #>> '{}') > 32 OR (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9] - ([01][0-9]|2[0-3]):[0-5][0-9]$')
     OR (SELECT count(DISTINCT v #>> '{}') FROM jsonb_array_elements(p_time_slots) AS t(v)) <> slots_count THEN
    RETURN jsonb_build_object('status','invalid_time_slots');
  END IF;
  result := public.pz_lobby_join(p_court,p_room,p_phone,p_name,p_session_id);
  IF result->>'status' <> 'ok' THEN RETURN result; END IF;
  tok := result->>'token';
  UPDATE public.pz_lobby_members
     SET time_slots = p_time_slots
   WHERE session_id = p_session_id
     AND token_hash = encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex')
     AND left_at IS NULL;
  RETURN result || jsonb_build_object('time_slots',p_time_slots);
END;
$f$;

CREATE OR REPLACE FUNCTION public.pz_lobby_set_time_slots(p_token text,p_time_slots jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text; slots_count integer; mid uuid;
BEGIN
  IF jsonb_typeof(p_time_slots) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid_time_slots'); END IF;
  slots_count := jsonb_array_length(p_time_slots);
  IF slots_count < 1 OR slots_count > 24
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(p_time_slots) AS t(v) WHERE jsonb_typeof(v) <> 'string'
       OR length(v #>> '{}') > 32 OR (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9] - ([01][0-9]|2[0-3]):[0-5][0-9]$')
     OR (SELECT count(DISTINCT v #>> '{}') FROM jsonb_array_elements(p_time_slots) AS t(v)) <> slots_count THEN
    RETURN jsonb_build_object('status','invalid_time_slots');
  END IF;
  hsh := encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  UPDATE public.pz_lobby_members m SET time_slots=p_time_slots,last_seen=now()
   WHERE m.token_hash=hsh AND m.left_at IS NULL AND m.last_seen>now()-interval '3 minutes'
     AND EXISTS (SELECT 1 FROM public.guest_sessions g WHERE g.id=m.session_id AND g.status='active'
       AND g.expires_at>now() AND g.court_code=m.court_code AND g.room_code=m.room_code)
   RETURNING m.id INTO mid;
  IF mid IS NULL THEN RETURN jsonb_build_object('status','gone'); END IF;
  RETURN jsonb_build_object('status','ok');
END;
$f$;

CREATE OR REPLACE FUNCTION public.pz_lobby_list(p_court text,p_room text,p_token text DEFAULT NULL,p_owner text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE c text:=upper(trim(coalesce(p_court,''))); r text:=upper(trim(coalesce(p_room,''))); hsh text; ok boolean:=false; is_owner boolean:=false; rowsj jsonb;
BEGIN
 IF coalesce(p_token,'')<>'' THEN
  hsh:=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex');
  SELECT true INTO ok FROM public.pz_lobby_members WHERE token_hash=hsh AND court_code=c AND room_code=r AND left_at IS NULL AND last_seen>now()-interval '3 minutes'
    AND EXISTS(SELECT 1 FROM public.guest_sessions g WHERE g.id=session_id AND g.status='active' AND g.expires_at>now() AND g.court_code=c AND g.room_code=r);
 ELSIF coalesce(p_owner,'')<>'' THEN
  ok := public.pz_owner_token_court(p_owner)=c;
  is_owner := coalesce(ok,false);
 END IF;
 IF NOT coalesce(ok,false) THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',id,'phone',CASE WHEN is_owner OR token_hash=hsh THEN phone ELSE '' END,
   'name',display_name,'ready',ready,'online',last_seen>now()-interval '60 seconds','time_slots',time_slots) ORDER BY joined_at),'[]'::jsonb)
 INTO rowsj FROM public.pz_lobby_members WHERE court_code=c AND room_code=r AND left_at IS NULL;
 RETURN rowsj;
END;
$f$;

REVOKE ALL ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_set_time_slots(text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_list(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_set_time_slots(text,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_list(text,text,text,text) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;


-- Verify the RPC is present and PostgREST can refresh its schema cache.
SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname = 'pz_lobby_set_time_slots'
  AND pg_get_function_identity_arguments(p.oid) = 'p_token text, p_time_slots jsonb';
