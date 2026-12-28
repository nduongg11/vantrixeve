-- PEAKZONE SQL83: allow a verified court owner to kick a guest from Sảnh Trà Đá.
-- Additive migration. Does not delete member history, ticket history, matches or payments.
-- A kicked guest is marked left and blocked from rejoining this room through the
-- existing room.kicked phone map checked by pz_lobby_join_daily / pz_lobby_resume.
-- Apply after SQL26, SQL56, SQL59, SQL67, SQL70 and the owner-auth migration (SQL21/28).

BEGIN;

DO $preflight$
DECLARE
  v_missing text[];
BEGIN
  IF to_regclass('public.pz_lobby_members') IS NULL THEN
    RAISE EXCEPTION 'SQL83 stopped: public.pz_lobby_members is missing.';
  END IF;
  IF to_regclass('public.peakzone_state') IS NULL THEN
    RAISE EXCEPTION 'SQL83 stopped: public.peakzone_state is missing.';
  END IF;
  IF to_regprocedure('public.pz_owner_token_court(text)') IS NULL THEN
    RAISE EXCEPTION 'SQL83 stopped: pz_owner_token_court(text) is missing. Apply the owner-auth migration first.';
  END IF;

  SELECT array_agg(required.column_name ORDER BY required.column_name)
    INTO v_missing
  FROM unnest(ARRAY[
    'id','court_code','room_code','phone','left_at','ready','queue_status',
    'queue_started_at','queue_session_id','last_seen'
  ]) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema='public'
      AND c.table_name='pz_lobby_members'
      AND c.column_name=required.column_name
  );
  IF coalesce(array_length(v_missing,1),0)>0 THEN
    RAISE EXCEPTION 'SQL83 stopped: pz_lobby_members is missing required columns: %', array_to_string(v_missing, ', ');
  END IF;

  SELECT array_agg(required.column_name ORDER BY required.column_name)
    INTO v_missing
  FROM unnest(ARRAY['court_code','data','updated_at','revision']) AS required(column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema='public'
      AND c.table_name='peakzone_state'
      AND c.column_name=required.column_name
  );
  IF coalesce(array_length(v_missing,1),0)>0 THEN
    RAISE EXCEPTION 'SQL83 stopped: peakzone_state is missing required columns: %', array_to_string(v_missing, ', ');
  END IF;
END;
$preflight$;

CREATE OR REPLACE FUNCTION public.pz_lobby_owner_kick(
  p_owner text,
  p_room text,
  p_member uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,extensions,pg_temp
AS $function$
DECLARE
  v_court text;
  v_room text := upper(trim(coalesce(p_room,'')));
  v_member public.pz_lobby_members%ROWTYPE;
  v_phone text;
  v_phone_hash text;
  v_data jsonb;
  v_rooms jsonb;
  v_room_found boolean := false;
BEGIN
  IF coalesce(length(p_owner),0)<40 OR coalesce(length(p_owner),0)>200
     OR v_room='' OR p_member IS NULL THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  -- The caller must present a live owner token for the court that owns this room.
  v_court := upper(trim(coalesce(public.pz_owner_token_court(p_owner),'')));
  IF v_court='' THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  -- Read the target's phone first, then acquire the same per-member advisory lock
  -- used by join/resume. This avoids racing a concurrent rejoin operation.
  SELECT * INTO v_member
  FROM public.pz_lobby_members m
  WHERE m.id=p_member
    AND upper(trim(m.court_code))=v_court
    AND upper(trim(m.room_code))=v_room
    AND m.left_at IS NULL;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','gone');
  END IF;

  v_phone := regexp_replace(coalesce(v_member.phone,''),'[^0-9]','','g');
  -- Owner lounge rows use a non-phone identity. Only a real guest phone can be kicked.
  IF length(v_phone)<9 OR length(v_phone)>15 THEN
    RETURN jsonb_build_object('status','owner_member');
  END IF;
  v_phone_hash := encode(
    extensions.digest(convert_to('peakzone:phone:'||v_phone,'UTF8'),'sha256'),
    'hex'
  );
  PERFORM pg_advisory_xact_lock(hashtextextended(v_court||':'||v_room||':'||v_phone_hash,0));

  SELECT * INTO v_member
  FROM public.pz_lobby_members m
  WHERE m.id=p_member
    AND upper(trim(m.court_code))=v_court
    AND upper(trim(m.room_code))=v_room
    AND m.left_at IS NULL
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('status','gone');
  END IF;

  v_phone := regexp_replace(coalesce(v_member.phone,''),'[^0-9]','','g');
  IF length(v_phone)<9 OR length(v_phone)>15 THEN
    RETURN jsonb_build_object('status','owner_member');
  END IF;
  IF coalesce(v_member.queue_status,'')='in_match' THEN
    RETURN jsonb_build_object('status','in_match');
  END IF;

  -- Lock and update the shared room definition first. The kicked phone marker
  -- is checked by the join and resume RPCs, so another device cannot re-enter.
  SELECT s.data INTO v_data
  FROM public.peakzone_state s
  WHERE upper(trim(s.court_code))=v_court
  FOR UPDATE;
  IF NOT FOUND OR jsonb_typeof(v_data) IS DISTINCT FROM 'object'
     OR jsonb_typeof(v_data->'rooms') IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','no_room');
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM jsonb_array_elements(v_data->'rooms') AS room_row(value)
    WHERE upper(trim(coalesce(room_row.value->>'code','')))=v_room
  ) INTO v_room_found;
  IF NOT v_room_found THEN
    RETURN jsonb_build_object('status','no_room');
  END IF;

  SELECT coalesce(jsonb_agg(
    CASE
      WHEN upper(trim(coalesce(room_row.value->>'code','')))=v_room THEN
        jsonb_set(
          CASE WHEN jsonb_typeof(room_row.value)='object' THEN room_row.value ELSE '{}'::jsonb END,
          '{kicked}',
          (CASE WHEN jsonb_typeof(room_row.value->'kicked')='object'
                THEN room_row.value->'kicked' ELSE '{}'::jsonb END)
            || jsonb_build_object(v_phone,true),
          true
        )
      ELSE room_row.value
    END
    ORDER BY room_row.ordinality
  ),'[]'::jsonb)
  INTO v_rooms
  FROM jsonb_array_elements(v_data->'rooms') WITH ORDINALITY AS room_row(value,ordinality);

  UPDATE public.peakzone_state s
  SET data=jsonb_set(v_data,'{rooms}',v_rooms,true),
      updated_at=now(),
      revision=revision+1
  WHERE upper(trim(s.court_code))=v_court;

  -- Keep the row as history; only remove it from the active lounge/queue.
  UPDATE public.pz_lobby_members m
  SET left_at=coalesce(m.left_at,now()),
      ready=false,
      queue_status='left',
      queue_started_at=NULL,
      queue_session_id=NULL,
      last_seen=now()
  WHERE m.id=p_member
    AND upper(trim(m.court_code))=v_court
    AND upper(trim(m.room_code))=v_room
    AND m.left_at IS NULL;

  IF NOT FOUND THEN
    -- Defensive guard; the transaction is rolled back if the state update could
    -- not be paired with the member update.
    RAISE EXCEPTION 'SQL83: member changed while the kick operation was running.';
  END IF;

  RETURN jsonb_build_object(
    'status','ok',
    'member_id',p_member,
    'room_code',v_room
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_owner_kick(text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_owner_kick(text,text,uuid) TO anon,authenticated,service_role;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT
  to_regprocedure('public.pz_lobby_owner_kick(text,text,uuid)') IS NOT NULL AS owner_kick_rpc_created,
  has_function_privilege('anon','public.pz_lobby_owner_kick(text,text,uuid)','EXECUTE') AS anon_can_call,
  has_function_privilege('authenticated','public.pz_lobby_owner_kick(text,text,uuid)','EXECUTE') AS authenticated_can_call;
