-- PEAKZONE SQL67: owner heartbeat for Trà đá Vân Trì / community owner sessions.
-- The guest heartbeat pz_lobby_ping validates guest_sessions and therefore must not be used by owner-lounge members.
-- Additive, idempotent. Does not create guest_sessions or modify queue readiness.
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.pz_lobby_members') IS NULL THEN
    RAISE EXCEPTION 'SQL67 stopped: public.pz_lobby_members is missing.';
  END IF;
  IF to_regprocedure('public.pz_owner_token_court(text)') IS NULL THEN
    RAISE EXCEPTION 'SQL67 stopped: public.pz_owner_token_court(text) is missing. Apply owner migration first.';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pz_lobby_members'
      AND column_name IN ('id','court_code','token_hash','last_seen','left_at')
    GROUP BY table_schema,table_name
    HAVING count(DISTINCT column_name)=5
  ) THEN
    RAISE EXCEPTION 'SQL67 stopped: required pz_lobby_members columns are missing.';
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.pz_lobby_owner_ping(p_owner text, p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,extensions,pg_temp
AS $function$
DECLARE
  v_owner_court text;
  v_token_hash text;
  v_member_id uuid;
  v_room_code text;
BEGIN
  IF coalesce(length(p_owner),0) < 40 OR coalesce(length(p_owner),0) > 200
     OR coalesce(length(p_token),0) < 40 OR coalesce(length(p_token),0) > 200 THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  v_owner_court := public.pz_owner_token_court(p_owner);
  IF v_owner_court IS NULL THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  v_token_hash := encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex');
  SELECT m.id,m.room_code INTO v_member_id,v_room_code
  FROM public.pz_lobby_members AS m
  WHERE m.token_hash=v_token_hash
    AND upper(trim(m.court_code))=upper(trim(v_owner_court))
    AND m.left_at IS NULL
  FOR UPDATE;

  IF v_member_id IS NULL THEN
    RETURN jsonb_build_object('status','gone');
  END IF;

  UPDATE public.pz_lobby_members
  SET last_seen=now()
  WHERE id=v_member_id;

  RETURN jsonb_build_object(
    'status','ok',
    'id',v_member_id,
    'court_code',upper(trim(v_owner_court)),
    'room_code',upper(trim(v_room_code)),
    'ready',false,
    'is_owner',true,
    'last_seen',now()
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_owner_ping(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_owner_ping(text,text) TO anon,authenticated,service_role;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT to_regprocedure('public.pz_lobby_owner_ping(text,text)') AS owner_ping_rpc,
       has_function_privilege('anon','public.pz_lobby_owner_ping(text,text)','EXECUTE') AS anon_can_call,
       has_function_privilege('authenticated','public.pz_lobby_owner_ping(text,text)','EXECUTE') AS authenticated_can_call,
       has_function_privilege('service_role','public.pz_lobby_owner_ping(text,text)','EXECUTE') AS service_role_can_call;
