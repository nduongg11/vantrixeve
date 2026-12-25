-- PEAKZONE SQL56: persistent xé vé waiting state, independent from connectivity.
-- Apply AFTER SQL26, SQL27, SQL31, SQL36 and SQL46.
-- Additive migration: does not delete members, matches, players, payments or history.
BEGIN;

ALTER TABLE public.pz_lobby_members
  ADD COLUMN IF NOT EXISTS queue_status text NOT NULL DEFAULT 'checked_in',
  ADD COLUMN IF NOT EXISTS queue_started_at timestamptz;

-- Backfill only the new fields. Existing ready=true members remain eligible;
-- existing left rows remain historical and are never reactivated here.
UPDATE public.pz_lobby_members
   SET queue_status = CASE
       WHEN left_at IS NOT NULL THEN 'left'
       WHEN ready AND queue_status IN ('checked_in','waiting','offline') THEN 'active'
       WHEN NOT ready AND queue_status='active' THEN 'paused'
       ELSE queue_status
     END,
       queue_started_at = CASE
       WHEN left_at IS NOT NULL OR (NOT ready AND queue_status<>'active') THEN NULL
       WHEN ready THEN coalesce(queue_started_at, joined_at, last_seen, now())
       ELSE NULL
     END;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conrelid = 'public.pz_lobby_members'::regclass
       AND conname = 'pz_lobby_members_queue_status_check'
  ) THEN
    ALTER TABLE public.pz_lobby_members
      ADD CONSTRAINT pz_lobby_members_queue_status_check
      CHECK (queue_status IN ('checked_in','waiting','active','paused','offline','in_match','payment_pending','completed','left'));
  END IF;
END;
$migration$;

CREATE INDEX IF NOT EXISTS idx_pz_lobby_queue_state
  ON public.pz_lobby_members(court_code, room_code, queue_status, queue_started_at)
  WHERE left_at IS NULL;

-- Base check-in. It reuses an existing active member row when the same phone
-- returns on a new/renewed guest session, preserving ready, queue time and slots.
CREATE OR REPLACE FUNCTION public.pz_lobby_join(
  p_court text, p_room text, p_phone text, p_name text, p_session_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
  c text := upper(trim(coalesce(p_court,'')));
  rcode text := upper(trim(coalesce(p_room,'')));
  ph text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  gh public.guest_sessions%ROWTYPE;
  lm public.pz_lobby_members%ROWTYPE;
  roomj jsonb;
  slots integer := 20;
  used integer;
  tok text;
  mid uuid;
  nm text := left(trim(coalesce(p_name,'Khách')),60);
  social boolean := public.pz_lobby_is_after_21h_vn();
BEGIN
  IF c='' OR rcode='' OR length(ph)<9 OR length(ph)>15 OR p_session_id IS NULL THEN
    RETURN jsonb_build_object('status','bad_phone');
  END IF;

  SELECT * INTO gh FROM public.guest_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR gh.status<>'active' OR gh.expires_at IS NULL OR gh.expires_at<=now()
     OR upper(trim(gh.court_code))<>c OR upper(trim(gh.room_code))<>rcode THEN
    RETURN jsonb_build_object('status','no_room');
  END IF;
  IF gh.phone_hash IS NULL OR gh.phone_hash<>encode(extensions.digest(convert_to('peakzone:phone:'||ph,'UTF8'),'sha256'),'hex') THEN
    RETURN jsonb_build_object('status','bad_phone');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(c||':'||rcode||':'||gh.phone_hash,0));

  SELECT r INTO roomj
    FROM public.peakzone_state s
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END) r
   WHERE upper(trim(s.court_code))=c AND upper(trim(r->>'code'))=rcode
   LIMIT 1;
  IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
  IF coalesce(roomj->'kicked'->>ph,'false')='true' THEN
    UPDATE public.pz_lobby_members
       SET left_at=coalesce(left_at,now()), ready=false, queue_status='left', queue_started_at=NULL
     WHERE court_code=c AND room_code=rcode AND regexp_replace(phone,'[^0-9]','','g')=ph AND left_at IS NULL;
    RETURN jsonb_build_object('status','kicked');
  END IF;

  -- Keep exactly one row per phone/room. A fresh authenticated guest session
  -- rebinds this row and rotates the token; the old device cannot create a duplicate.
  SELECT * INTO lm
    FROM public.pz_lobby_members
   WHERE court_code=c AND room_code=rcode
     AND regexp_replace(phone,'[^0-9]','','g')=ph
     AND left_at IS NULL
   ORDER BY joined_at DESC
   LIMIT 1
   FOR UPDATE;
  IF FOUND THEN
    IF lm.session_id<>p_session_id
       AND EXISTS(SELECT 1 FROM public.pz_lobby_members x WHERE x.session_id=p_session_id AND x.id<>lm.id) THEN
      RETURN jsonb_build_object('status','already_checked_in');
    END IF;

    tok:=encode(extensions.gen_random_bytes(32),'hex');
    UPDATE public.pz_lobby_members
       SET session_id=p_session_id,
           token_hash=encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),
           display_name=coalesce(nullif(nm,''),display_name),
           ready=CASE WHEN social THEN false ELSE ready END,
           queue_status=CASE WHEN social THEN 'completed' WHEN ready THEN 'active' ELSE queue_status END,
           queue_started_at=CASE WHEN social THEN NULL ELSE coalesce(queue_started_at,CASE WHEN ready THEN joined_at ELSE NULL END) END,
           last_seen=now()
     WHERE id=lm.id
     RETURNING id INTO mid;
    SELECT * INTO lm FROM public.pz_lobby_members WHERE id=mid;
    RETURN jsonb_build_object(
      'status','ok','token',tok,'id',mid,'ready',lm.ready,'resumed',true,
      'queue_status',lm.queue_status,'queue_started_at',lm.queue_started_at,
      'time_slots',coalesce(lm.time_slots,'[]'::jsonb),'social',social
    );
  END IF;

  IF NOT social THEN
    BEGIN
      slots:=greatest(1,least(200,coalesce(nullif(roomj->>'maxSlots','')::integer,20)));
    EXCEPTION WHEN others THEN slots:=20;
    END;
    -- Offline members still hold their check-in slot; only an explicit leave releases it.
    SELECT count(*) INTO used
      FROM public.pz_lobby_members
     WHERE court_code=c AND room_code=rcode AND left_at IS NULL
       AND queue_status NOT IN ('completed','left');
    IF used>=slots THEN RETURN jsonb_build_object('status','full'); END IF;
  END IF;

  tok:=encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO public.pz_lobby_members(
    session_id,court_code,room_code,phone,display_name,token_hash,ready,
    joined_at,last_seen,left_at,time_slots,queue_status,queue_started_at
  ) VALUES (
    p_session_id,c,rcode,ph,coalesce(nullif(nm,''),'Khách'),
    encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),false,
    now(),now(),NULL,'[]'::jsonb,'checked_in',NULL
  )
  ON CONFLICT(session_id) DO UPDATE SET
    court_code=EXCLUDED.court_code, room_code=EXCLUDED.room_code,
    phone=EXCLUDED.phone, display_name=EXCLUDED.display_name,
    token_hash=EXCLUDED.token_hash, ready=false, joined_at=now(), last_seen=now(),
    left_at=NULL, time_slots='[]'::jsonb, queue_status='checked_in', queue_started_at=NULL
  RETURNING id INTO mid;

  RETURN jsonb_build_object('status','ok','token',tok,'id',mid,'ready',false,
    'queue_status','checked_in','queue_started_at',NULL,'social',social,'resumed',false);
END;
$f$;

-- Multi-time-slot wrapper. A resumed player keeps their existing slots and queue state.
CREATE OR REPLACE FUNCTION public.pz_lobby_join(
  p_court text, p_room text, p_phone text, p_name text, p_session_id uuid, p_time_slots jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
  result jsonb;
  tok text;
  slots_count integer;
  slots_saved jsonb;
  social boolean := public.pz_lobby_is_after_21h_vn();
BEGIN
  IF jsonb_typeof(p_time_slots) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid_time_slots');
  END IF;
  IF NOT social THEN
    slots_count:=jsonb_array_length(p_time_slots);
    IF slots_count<1 OR slots_count>24
      OR EXISTS(SELECT 1 FROM jsonb_array_elements(p_time_slots) AS t(v)
        WHERE jsonb_typeof(v)<>'string' OR length(v #>> '{}')>32
          OR (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9] - ([01][0-9]|2[0-3]):[0-5][0-9]$')
      OR (SELECT count(DISTINCT v #>> '{}') FROM jsonb_array_elements(p_time_slots) AS t(v))<>slots_count THEN
      RETURN jsonb_build_object('status','invalid_time_slots');
    END IF;
  END IF;

  result:=public.pz_lobby_join(p_court,p_room,p_phone,p_name,p_session_id);
  IF coalesce(result->>'status','')<>'ok' THEN RETURN result; END IF;
  tok:=result->>'token';

  IF coalesce(result->>'resumed','false')<>'true' THEN
    UPDATE public.pz_lobby_members
       SET time_slots=CASE WHEN social THEN '[]'::jsonb ELSE p_time_slots END,
           ready=false, queue_status='checked_in', queue_started_at=NULL, last_seen=now()
     WHERE session_id=p_session_id
       AND token_hash=encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex')
       AND left_at IS NULL;
  END IF;

  SELECT coalesce(time_slots,'[]'::jsonb) INTO slots_saved
    FROM public.pz_lobby_members
   WHERE token_hash=encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex') AND left_at IS NULL;
  RETURN result || jsonb_build_object('time_slots',coalesce(slots_saved,'[]'::jsonb),'social',social);
END;
$f$;

-- Restore an existing member row using the same phone-bound guest identity,
-- even when the old guest session expired and the user signs in again on another device.
CREATE OR REPLACE FUNCTION public.pz_lobby_resume(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
  gh public.guest_sessions%ROWTYPE;
  lm public.pz_lobby_members%ROWTYPE;
  roomj jsonb;
  tok text;
  social boolean := public.pz_lobby_is_after_21h_vn();
BEGIN
  IF p_session_id IS NULL THEN RETURN jsonb_build_object('status','expired'); END IF;
  SELECT * INTO gh FROM public.guest_sessions
   WHERE id=p_session_id AND status='active' AND expires_at IS NOT NULL AND expires_at>now()
   FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','expired'); END IF;
  IF gh.phone_hash IS NULL THEN RETURN jsonb_build_object('status','not_checked_in'); END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    upper(trim(gh.court_code))||':'||upper(trim(gh.room_code))||':'||gh.phone_hash,0));

  SELECT * INTO lm
    FROM public.pz_lobby_members
   WHERE upper(trim(court_code))=upper(trim(gh.court_code))
     AND upper(trim(room_code))=upper(trim(gh.room_code))
     AND left_at IS NULL
     AND encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(phone,'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=gh.phone_hash
   ORDER BY joined_at DESC
   LIMIT 1
   FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_checked_in'); END IF;

  SELECT r INTO roomj FROM public.peakzone_state s
    CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END) r
   WHERE upper(trim(s.court_code))=upper(trim(gh.court_code))
     AND upper(trim(r->>'code'))=upper(trim(gh.room_code))
   LIMIT 1;
  IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
  IF coalesce(roomj->'kicked'->>regexp_replace(lm.phone,'[^0-9]','','g'),'false')='true' THEN
    UPDATE public.pz_lobby_members SET left_at=coalesce(left_at,now()),ready=false,
      queue_status='left',queue_started_at=NULL WHERE id=lm.id;
    RETURN jsonb_build_object('status','kicked');
  END IF;

  IF lm.session_id<>gh.id
     AND EXISTS(SELECT 1 FROM public.pz_lobby_members x WHERE x.session_id=gh.id AND x.id<>lm.id) THEN
    RETURN jsonb_build_object('status','already_checked_in');
  END IF;

  tok:=encode(extensions.gen_random_bytes(32),'hex');
  UPDATE public.pz_lobby_members AS target
     SET session_id=gh.id,
         token_hash=encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),
         ready=CASE WHEN social THEN false ELSE target.ready END,
         queue_status=CASE WHEN social THEN 'completed' WHEN target.ready THEN 'active' ELSE target.queue_status END,
         queue_started_at=CASE WHEN social THEN NULL ELSE coalesce(target.queue_started_at,CASE WHEN target.ready THEN target.joined_at ELSE NULL END) END,
         last_seen=now()
   WHERE target.id=lm.id
   RETURNING target.* INTO lm;

  RETURN jsonb_build_object(
    'status','ok','token',tok,'id',lm.id,'ready',lm.ready,
    'queue_status',lm.queue_status,'queue_started_at',lm.queue_started_at,
    'time_slots',coalesce(lm.time_slots,'[]'::jsonb),
    'social',social,'social_only',false,'resumed',true
  );
END;
$f$;

-- Offline/expired sessions do not release seats. Only an explicit leave or owner action does.
CREATE OR REPLACE FUNCTION public.pz_lobby_ping(p_token text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  gs public.guest_sessions%ROWTYPE;
  social boolean := public.pz_lobby_is_after_21h_vn();
BEGIN
  hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;

  SELECT * INTO gs FROM public.guest_sessions WHERE id=m.session_id;
  IF NOT FOUND OR gs.status<>'active' OR gs.expires_at IS NULL OR gs.expires_at<=now()
     OR gs.court_code<>m.court_code OR gs.room_code<>m.room_code THEN
    -- No left_at/ready mutation: a user can sign in again and resume this row.
    RETURN jsonb_build_object('status','session_expired','ready',m.ready,'queue_status',m.queue_status);
  END IF;

  IF social THEN
    UPDATE public.pz_lobby_members
       SET ready=false,queue_status='completed',queue_started_at=NULL,last_seen=now()
     WHERE id=m.id;
    RETURN jsonb_build_object('status','ok','ready',false,'queue_status','completed','social',true);
  END IF;
  UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id;
  RETURN jsonb_build_object('status','ok','ready',m.ready,'queue_status',m.queue_status,'social',false);
END;
$f$;

-- `p_ready=false` is the explicit pause action; it never cancels an in-progress match.
CREATE OR REPLACE FUNCTION public.pz_lobby_ready(p_token text,p_ready boolean)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  gs public.guest_sessions%ROWTYPE;
  social boolean := public.pz_lobby_is_after_21h_vn();
BEGIN
  hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;

  SELECT * INTO gs FROM public.guest_sessions WHERE id=m.session_id;
  IF NOT FOUND OR gs.status<>'active' OR gs.expires_at IS NULL OR gs.expires_at<=now()
     OR gs.court_code<>m.court_code OR gs.room_code<>m.room_code THEN
    RETURN jsonb_build_object('status','session_expired');
  END IF;

  IF social THEN
    UPDATE public.pz_lobby_members SET ready=false,queue_status='completed',queue_started_at=NULL,last_seen=now() WHERE id=m.id;
    RETURN jsonb_build_object('status','closed','social',true,'ready',false,'queue_status','completed');
  END IF;

  IF coalesce(p_ready,false) THEN
    UPDATE public.pz_lobby_members
       SET ready=true, queue_status='active',
           queue_started_at=CASE WHEN ready THEN coalesce(queue_started_at,now()) ELSE now() END,
           last_seen=now()
     WHERE id=m.id;
    RETURN jsonb_build_object('status','ok','ready',true,'queue_status','active');
  END IF;

  UPDATE public.pz_lobby_members
     SET ready=false,
         queue_status=CASE WHEN ready OR queue_status IN ('active','in_match') THEN 'paused' ELSE queue_status END,
         queue_started_at=NULL,
         last_seen=now()
   WHERE id=m.id;
  RETURN jsonb_build_object('status','ok','ready',false,
    'queue_status',CASE WHEN m.ready OR m.queue_status IN ('active','in_match') THEN 'paused' ELSE m.queue_status END);
END;
$f$;

-- Explicit room exit only. This is the only guest action in this feature that releases the check-in row.
CREATE OR REPLACE FUNCTION public.pz_lobby_leave(p_token text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text;
BEGIN
  hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  UPDATE public.pz_lobby_members
     SET left_at=coalesce(left_at,now()),ready=false,queue_status='left',queue_started_at=NULL
   WHERE token_hash=hsh AND left_at IS NULL;
  RETURN jsonb_build_object('status','ok');
END;
$f$;

-- Queue state and online presence are returned as separate fields.
CREATE OR REPLACE FUNCTION public.pz_lobby_list(
  p_court text,
  p_room text,
  p_token text DEFAULT NULL,
  p_owner text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $function$
DECLARE
  v_court text := upper(trim(coalesce(p_court,'')));
  v_room text := upper(trim(coalesce(p_room,'')));
  v_token_hash text;
  v_authorized boolean := false;
  v_is_owner boolean := false;
  v_rows jsonb;
BEGIN
  IF coalesce(p_token,'') <> '' THEN
    v_token_hash := encode(
      extensions.digest(convert_to(p_token,'UTF8'),'sha256'),
      'hex'
    );

    SELECT EXISTS (
      SELECT 1
      FROM public.pz_lobby_members AS member_row
      WHERE member_row.token_hash = v_token_hash
        AND member_row.court_code = v_court
        AND member_row.room_code = v_room
        AND member_row.left_at IS NULL
        AND member_row.last_seen > now() - interval '3 minutes'
        AND EXISTS (
          SELECT 1
          FROM public.guest_sessions AS guest_session
          WHERE guest_session.id = member_row.session_id
            AND guest_session.status = 'active'
            AND guest_session.expires_at > now()
            AND guest_session.court_code = v_court
            AND guest_session.room_code = v_room
        )
    ) INTO v_authorized;

  ELSIF coalesce(p_owner,'') <> '' THEN
    v_authorized := public.pz_owner_token_court(p_owner) = v_court;
    v_is_owner := coalesce(v_authorized,false);
  END IF;

  IF NOT coalesce(v_authorized,false) THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', member_row.id,
        'phone', CASE
          WHEN v_is_owner OR member_row.token_hash = v_token_hash
            THEN member_row.phone
          ELSE ''
        END,
        'name', member_row.display_name,
        'ready', member_row.ready,
        'queue_status', member_row.queue_status,
        'queue_started_at', member_row.queue_started_at,
        'joined_at', member_row.joined_at,
        'online', member_row.last_seen > now() - interval '60 seconds',
        'time_slots', coalesce(member_row.time_slots,'[]'::jsonb)
      )
      ORDER BY coalesce(member_row.queue_started_at,member_row.joined_at),
               member_row.joined_at
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.pz_lobby_members AS member_row
  WHERE member_row.court_code = v_court
    AND member_row.room_code = v_room
    AND member_row.left_at IS NULL;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_resume(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_ping(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_ready(text,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_leave(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_list(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_resume(uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ping(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ready(text,boolean) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_leave(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_list(text,text,text,text) TO anon,authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
