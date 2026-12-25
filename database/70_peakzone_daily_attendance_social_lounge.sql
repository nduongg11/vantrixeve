-- PeakZone SQL70: daily attendance is separate from social-lounge presence.
-- Vietnam day boundary (Asia/Ho_Chi_Minh): attendance resets automatically at 00:00.
-- Guests choosing "Không đánh" remain authenticated in the lounge but do not consume
-- attendance capacity, enter the match queue, or trigger ticket billing.
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.pz_lobby_members') IS NULL THEN
    RAISE EXCEPTION 'SQL70 stopped: public.pz_lobby_members is missing.';
  END IF;
  IF to_regclass('public.guest_sessions') IS NULL THEN
    RAISE EXCEPTION 'SQL70 stopped: public.guest_sessions is missing.';
  END IF;
  IF to_regclass('public.peakzone_state') IS NULL THEN
    RAISE EXCEPTION 'SQL70 stopped: public.peakzone_state is missing.';
  END IF;
  IF to_regprocedure('public.pz_lobby_is_after_21h_vn()') IS NULL THEN
    RAISE EXCEPTION 'SQL70 stopped: public.pz_lobby_is_after_21h_vn() is missing.';
  END IF;
  IF to_regprocedure('public.pz_lobby_ready(text,boolean)') IS NULL THEN
    RAISE EXCEPTION 'SQL70 stopped: apply SQL69 before SQL70.';
  END IF;
END;
$preflight$;

ALTER TABLE public.pz_lobby_members
  ADD COLUMN IF NOT EXISTS attendance_date date,
  ADD COLUMN IF NOT EXISTS is_social_only boolean NOT NULL DEFAULT false;

-- Preserve legacy active check-ins from the date they originally entered the lobby.
-- Older attendance is intentionally treated as expired after the next Vietnam midnight.
UPDATE public.pz_lobby_members
SET attendance_date = (joined_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
WHERE attendance_date IS NULL AND is_social_only = false;

CREATE INDEX IF NOT EXISTS idx_pz_lobby_members_daily_attendance
  ON public.pz_lobby_members(court_code, room_code, attendance_date, is_social_only)
  WHERE left_at IS NULL;

-- One RPC is used for either daily attendance or social-only lounge access.
CREATE OR REPLACE FUNCTION public.pz_lobby_join_daily(
  p_court text,
  p_room text,
  p_phone text,
  p_name text,
  p_session_id uuid,
  p_time_slots jsonb,
  p_attendance_mode text
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','extensions','pg_temp'
AS $function$
DECLARE
  c text := upper(trim(coalesce(p_court,'')));
  rcode text := upper(trim(coalesce(p_room,'')));
  ph text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  nm text := left(trim(coalesce(p_name,'Khách')),60);
  mode text := lower(trim(coalesce(p_attendance_mode,'')));
  v_today date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  gh public.guest_sessions%ROWTYPE;
  m public.pz_lobby_members%ROWTYPE;
  roomj jsonb;
  v_slots integer := 20;
  v_used integer := 0;
  v_token text;
  v_mode_locked boolean := false;
  v_has_existing boolean := false;
BEGIN
  IF c='' OR rcode='' OR length(ph)<9 OR length(ph)>15 OR p_session_id IS NULL THEN
    RETURN jsonb_build_object('status','bad_phone');
  END IF;
  IF mode NOT IN ('playing','social') THEN
    RETURN jsonb_build_object('status','invalid_attendance_mode');
  END IF;
  IF jsonb_typeof(p_time_slots) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid_time_slots');
  END IF;
  IF mode='playing' THEN
    IF public.pz_lobby_is_after_21h_vn() THEN
      RETURN jsonb_build_object('status','social_hours');
    END IF;
    IF jsonb_array_length(p_time_slots)<1 OR jsonb_array_length(p_time_slots)>24
      OR EXISTS (
        SELECT 1 FROM jsonb_array_elements(p_time_slots) AS t(v)
        WHERE jsonb_typeof(v)<>'string' OR length(v #>> '{}')>32
          OR (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9] - ([01][0-9]|2[0-3]):[0-5][0-9]$'
      )
      OR (SELECT count(DISTINCT v #>> '{}') FROM jsonb_array_elements(p_time_slots) AS t(v))<>jsonb_array_length(p_time_slots) THEN
      RETURN jsonb_build_object('status','invalid_time_slots');
    END IF;
  ELSIF jsonb_array_length(p_time_slots)<>0 THEN
    RETURN jsonb_build_object('status','invalid_time_slots');
  END IF;

  SELECT * INTO gh FROM public.guest_sessions WHERE id=p_session_id FOR UPDATE;
  IF NOT FOUND OR gh.status<>'active' OR gh.expires_at IS NULL OR gh.expires_at<=now()
     OR upper(trim(gh.court_code))<>c OR upper(trim(gh.room_code))<>rcode THEN
    RETURN jsonb_build_object('status','no_room');
  END IF;
  IF gh.phone_hash IS NULL OR gh.phone_hash<>encode(
    extensions.digest(convert_to('peakzone:phone:'||ph,'UTF8'),'sha256'),'hex'
  ) THEN
    RETURN jsonb_build_object('status','bad_phone');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(c||':'||rcode||':'||gh.phone_hash,0));

  SELECT r INTO roomj
  FROM public.peakzone_state s
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END
  ) r
  WHERE upper(trim(s.court_code))=c AND upper(trim(r->>'code'))=rcode
  LIMIT 1;
  IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
  IF coalesce(roomj->'kicked'->>ph,'false')='true' THEN
    UPDATE public.pz_lobby_members
       SET left_at=coalesce(left_at,now()),ready=false,queue_status='left',queue_started_at=NULL
     WHERE court_code=c AND room_code=rcode
       AND regexp_replace(phone,'[^0-9]','','g')=ph AND left_at IS NULL;
    RETURN jsonb_build_object('status','kicked');
  END IF;

  -- Reuse the existing phone/room member identity, including a row that left earlier.
  SELECT * INTO m
  FROM public.pz_lobby_members
  WHERE court_code=c AND room_code=rcode
    AND regexp_replace(phone,'[^0-9]','','g')=ph
  ORDER BY CASE WHEN left_at IS NULL THEN 0 ELSE 1 END, joined_at DESC
  LIMIT 1
  FOR UPDATE;
  v_has_existing := FOUND;

  IF EXISTS (
    SELECT 1 FROM public.pz_lobby_members x
    WHERE x.session_id=p_session_id AND (NOT v_has_existing OR x.id<>m.id)
  ) THEN
    RETURN jsonb_build_object('status','already_checked_in');
  END IF;

  IF mode='playing' THEN
    BEGIN
      v_slots:=greatest(1,least(200,coalesce(nullif(roomj->>'maxSlots','')::integer,20)));
    EXCEPTION WHEN others THEN v_slots:=20;
    END;
    SELECT count(*) INTO v_used
    FROM public.pz_lobby_members x
    WHERE x.court_code=c AND x.room_code=rcode
      AND x.left_at IS NULL
      AND x.attendance_date=v_today
      AND x.is_social_only=false
      AND (NOT v_has_existing OR x.id<>m.id);
    IF v_used>=v_slots THEN
      RETURN jsonb_build_object('status','full','attendance_date',v_today);
    END IF;
  END IF;

  v_token:=encode(extensions.gen_random_bytes(32),'hex');

  IF v_has_existing THEN
    -- Once a player explicitly started ticketing today, their attendance/billing
    -- marker cannot be downgraded by selecting social-only after the fact.
    IF mode='social'
      AND m.ticket_started_at IS NOT NULL
      AND (m.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=v_today THEN
      v_mode_locked:=true;
      UPDATE public.pz_lobby_members target
      SET session_id=p_session_id,
          token_hash=encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),
          display_name=coalesce(nullif(nm,''),target.display_name),
          attendance_date=v_today,
          is_social_only=false,
          left_at=NULL,
          last_seen=now()
      WHERE target.id=m.id
      RETURNING target.* INTO m;
    ELSIF mode='social' THEN
      UPDATE public.pz_lobby_members target
      SET session_id=p_session_id,
          token_hash=encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),
          display_name=coalesce(nullif(nm,''),target.display_name),
          attendance_date=v_today,
          is_social_only=true,
          ready=false,
          queue_status='completed',
          queue_started_at=NULL,
          queue_session_id=NULL,
          time_slots='[]'::jsonb,
          left_at=NULL,
          last_seen=now()
      WHERE target.id=m.id
      RETURNING target.* INTO m;
    ELSIF m.attendance_date=v_today AND m.is_social_only=false AND m.left_at IS NULL THEN
      -- Re-login on the same day: preserve the already-started queue and ticket timestamp.
      UPDATE public.pz_lobby_members target
      SET session_id=p_session_id,
          token_hash=encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),
          display_name=coalesce(nullif(nm,''),target.display_name),
          time_slots=p_time_slots,
          last_seen=now()
      WHERE target.id=m.id
      RETURNING target.* INTO m;
    ELSE
      -- New Vietnam date or converting a social viewer into a player today.
      UPDATE public.pz_lobby_members target
      SET session_id=p_session_id,
          token_hash=encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),
          display_name=coalesce(nullif(nm,''),target.display_name),
          attendance_date=v_today,
          is_social_only=false,
          ready=false,
          queue_status='checked_in',
          queue_started_at=NULL,
          queue_session_id=NULL,
          ticket_started_at=NULL,
          time_slots=p_time_slots,
          joined_at=CASE WHEN target.left_at IS NOT NULL OR target.attendance_date IS DISTINCT FROM v_today THEN now() ELSE target.joined_at END,
          left_at=NULL,
          last_seen=now()
      WHERE target.id=m.id
      RETURNING target.* INTO m;
    END IF;
  ELSE
    INSERT INTO public.pz_lobby_members(
      session_id,court_code,room_code,phone,display_name,token_hash,ready,
      joined_at,last_seen,left_at,time_slots,queue_status,queue_started_at,
      attendance_date,is_social_only,ticket_started_at,queue_session_id
    ) VALUES (
      p_session_id,c,rcode,ph,coalesce(nullif(nm,''),'Khách'),
      encode(extensions.digest(convert_to(v_token,'UTF8'),'sha256'),'hex'),
      false,now(),now(),NULL,
      CASE WHEN mode='social' THEN '[]'::jsonb ELSE p_time_slots END,
      CASE WHEN mode='social' THEN 'completed' ELSE 'checked_in' END,
      NULL,v_today,(mode='social'),NULL,NULL
    )
    RETURNING * INTO m;
  END IF;

  RETURN jsonb_build_object(
    'status','ok',
    'token',v_token,
    'id',m.id,
    'ready',m.ready,
    'queue_status',m.queue_status,
    'queue_started_at',m.queue_started_at,
    'queue_session_id',m.queue_session_id,
    'time_slots',coalesce(m.time_slots,'[]'::jsonb),
    'attendance_date',m.attendance_date,
    'is_social_only',m.is_social_only,
    'daily_reset_required',false,
    'ticket_started_at',m.ticket_started_at,
    'mode_locked',v_mode_locked,
    'social',public.pz_lobby_is_after_21h_vn()
  );
END;
$function$;

-- Re-authentication returns the existing row without turning an old day's attendance
-- into today's attendance. The guest stays in the lounge as social-only until they
-- explicitly choose to check in for the current Vietnam date.
CREATE OR REPLACE FUNCTION public.pz_lobby_resume(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','extensions','pg_temp'
AS $function$
DECLARE
  gh public.guest_sessions%ROWTYPE;
  m public.pz_lobby_members%ROWTYPE;
  roomj jsonb;
  tok text;
  v_today date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_stale boolean := false;
  v_social boolean := public.pz_lobby_is_after_21h_vn();
BEGIN
  IF p_session_id IS NULL THEN RETURN jsonb_build_object('status','expired'); END IF;
  SELECT * INTO gh FROM public.guest_sessions
  WHERE id=p_session_id AND status='active' AND expires_at IS NOT NULL AND expires_at>now()
  FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','expired'); END IF;
  IF gh.phone_hash IS NULL THEN RETURN jsonb_build_object('status','not_checked_in'); END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    upper(trim(gh.court_code))||':'||upper(trim(gh.room_code))||':'||gh.phone_hash,0
  ));

  SELECT * INTO m FROM public.pz_lobby_members
  WHERE upper(trim(court_code))=upper(trim(gh.court_code))
    AND upper(trim(room_code))=upper(trim(gh.room_code))
    AND left_at IS NULL
    AND encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(phone,'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=gh.phone_hash
  ORDER BY joined_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_checked_in'); END IF;

  SELECT r INTO roomj FROM public.peakzone_state s
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END
  ) r
  WHERE upper(trim(s.court_code))=upper(trim(gh.court_code))
    AND upper(trim(r->>'code'))=upper(trim(gh.room_code)) LIMIT 1;
  IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
  IF coalesce(roomj->'kicked'->>regexp_replace(m.phone,'[^0-9]','','g'),'false')='true' THEN
    UPDATE public.pz_lobby_members SET left_at=coalesce(left_at,now()),ready=false,
      queue_status='left',queue_started_at=NULL WHERE id=m.id;
    RETURN jsonb_build_object('status','kicked');
  END IF;
  IF m.session_id<>gh.id AND EXISTS(
    SELECT 1 FROM public.pz_lobby_members x WHERE x.session_id=gh.id AND x.id<>m.id
  ) THEN
    RETURN jsonb_build_object('status','already_checked_in');
  END IF;

  v_stale := m.attendance_date IS DISTINCT FROM v_today;
  tok:=encode(extensions.gen_random_bytes(32),'hex');
  UPDATE public.pz_lobby_members target
  SET session_id=gh.id,
      token_hash=encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),
      ready=CASE WHEN v_stale OR m.is_social_only OR v_social THEN false ELSE m.ready END,
      queue_status=CASE WHEN v_stale OR m.is_social_only OR v_social THEN 'completed' WHEN m.ready THEN 'active' ELSE m.queue_status END,
      queue_started_at=CASE WHEN v_stale OR m.is_social_only OR v_social THEN NULL ELSE m.queue_started_at END,
      last_seen=now()
  WHERE target.id=m.id RETURNING target.* INTO m;

  RETURN jsonb_build_object(
    'status','ok','token',tok,'id',m.id,'ready',m.ready,
    'queue_status',m.queue_status,'queue_started_at',m.queue_started_at,
    'queue_session_id',m.queue_session_id,
    'time_slots',CASE WHEN v_stale OR m.is_social_only THEN '[]'::jsonb ELSE coalesce(m.time_slots,'[]'::jsonb) END,
    'attendance_date',m.attendance_date,
    'is_social_only',(m.is_social_only OR v_stale),
    'daily_reset_required',v_stale,
    'ticket_started_at',m.ticket_started_at,
    'social',v_social,'resumed',true
  );
END;
$function$;

-- Heartbeat reports midnight rollover without kicking the member out of the lounge.
CREATE OR REPLACE FUNCTION public.pz_lobby_ping(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','extensions','pg_temp'
AS $function$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  gs public.guest_sessions%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_stale boolean;
  v_social boolean := public.pz_lobby_is_after_21h_vn();
BEGIN
  hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;
  SELECT * INTO gs FROM public.guest_sessions WHERE id=m.session_id;
  IF NOT FOUND OR gs.status<>'active' OR gs.expires_at IS NULL OR gs.expires_at<=now()
     OR gs.court_code<>m.court_code OR gs.room_code<>m.room_code THEN
    RETURN jsonb_build_object('status','session_expired','ready',m.ready,'queue_status',m.queue_status);
  END IF;

  v_stale := m.attendance_date IS DISTINCT FROM v_today;
  IF v_stale OR m.is_social_only OR v_social THEN
    UPDATE public.pz_lobby_members
    SET ready=false,
        queue_status=CASE WHEN v_stale OR is_social_only OR v_social THEN 'completed' ELSE queue_status END,
        queue_started_at=CASE WHEN v_stale OR is_social_only OR v_social THEN NULL ELSE queue_started_at END,
        last_seen=now()
    WHERE id=m.id
    RETURNING * INTO m;
  ELSE
    UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id RETURNING * INTO m;
  END IF;

  RETURN jsonb_build_object(
    'status','ok',
    'ready',CASE WHEN v_stale OR m.is_social_only OR v_social THEN false ELSE m.ready END,
    'queue_status',m.queue_status,
    'queue_session_id',m.queue_session_id,
    'ticket_started_at',m.ticket_started_at,
    'attendance_date',m.attendance_date,
    'is_social_only',(m.is_social_only OR v_stale),
    'daily_reset_required',v_stale,
    'social',v_social
  );
END;
$function$;

-- A spectator/no-play row is never allowed to start a match queue or a ticket.
CREATE OR REPLACE FUNCTION public.pz_lobby_ready(p_token text,p_ready boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','extensions','pg_temp'
AS $function$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  gs public.guest_sessions%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_social boolean := public.pz_lobby_is_after_21h_vn();
BEGIN
  hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;
  SELECT * INTO gs FROM public.guest_sessions WHERE id=m.session_id;
  IF NOT FOUND OR gs.status<>'active' OR gs.expires_at IS NULL OR gs.expires_at<=now()
     OR gs.court_code<>m.court_code OR gs.room_code<>m.room_code THEN
    RETURN jsonb_build_object('status','session_expired');
  END IF;

  IF p_ready AND (m.is_social_only OR m.attendance_date IS DISTINCT FROM v_today) THEN
    RETURN jsonb_build_object('status','attendance_required','ready',false,
      'is_social_only',true,'attendance_date',m.attendance_date);
  END IF;

  IF v_social THEN
    UPDATE public.pz_lobby_members
       SET ready=false,queue_status='completed',queue_started_at=NULL,queue_session_id=NULL,last_seen=now()
     WHERE id=m.id;
    RETURN jsonb_build_object('status','closed','social',true,'ready',false,
      'queue_status','completed','ticket_started_at',m.ticket_started_at);
  END IF;

  IF coalesce(p_ready,false) THEN
    UPDATE public.pz_lobby_members target
       SET ready=true,queue_status='active',
           queue_session_id=coalesce(target.queue_session_id,gen_random_uuid()),
           queue_started_at=CASE WHEN target.ready THEN coalesce(target.queue_started_at,now()) ELSE now() END,
           ticket_started_at=CASE
             WHEN target.ticket_started_at IS NULL
               OR (target.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date<>v_today
             THEN now() ELSE target.ticket_started_at END,
           last_seen=now()
     WHERE target.id=m.id RETURNING target.* INTO m;
    RETURN jsonb_build_object('status','ok','ready',true,'queue_status','active',
      'queue_started_at',m.queue_started_at,'queue_session_id',m.queue_session_id,
      'ticket_started_at',m.ticket_started_at,'attendance_date',m.attendance_date);
  END IF;

  UPDATE public.pz_lobby_members target
     SET ready=false,
         queue_status=CASE WHEN target.ready OR target.queue_status IN ('active','in_match') THEN 'paused' ELSE target.queue_status END,
         queue_started_at=NULL,last_seen=now()
   WHERE target.id=m.id RETURNING target.* INTO m;
  RETURN jsonb_build_object('status','ok','ready',false,
    'queue_status',m.queue_status,'queue_session_id',m.queue_session_id,
    'ticket_started_at',m.ticket_started_at,'attendance_date',m.attendance_date);
END;
$function$;

-- Owner/member list: stale rows remain visible as lounge guests but do not count as attendance.
CREATE OR REPLACE FUNCTION public.pz_lobby_list(
  p_court text,
  p_room text,
  p_token text DEFAULT NULL,
  p_owner text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','extensions','pg_temp'
AS $function$
DECLARE
  v_court text := upper(trim(coalesce(p_court,'')));
  v_room text := upper(trim(coalesce(p_room,'')));
  v_today date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_token_hash text;
  v_authorized boolean := false;
  v_is_owner boolean := false;
  v_rows jsonb;
BEGIN
  IF coalesce(p_token,'') <> '' THEN
    v_token_hash := encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex');
    SELECT EXISTS (
      SELECT 1 FROM public.pz_lobby_members member_row
      WHERE member_row.token_hash=v_token_hash
        AND member_row.court_code=v_court AND member_row.room_code=v_room
        AND member_row.left_at IS NULL
        AND member_row.last_seen>now()-interval '3 minutes'
        AND EXISTS (
          SELECT 1 FROM public.guest_sessions guest_session
          WHERE guest_session.id=member_row.session_id
            AND guest_session.status='active' AND guest_session.expires_at>now()
            AND guest_session.court_code=v_court AND guest_session.room_code=v_room
        )
    ) INTO v_authorized;
  ELSIF coalesce(p_owner,'')<>'' THEN
    v_authorized:=public.pz_owner_token_court(p_owner)=v_court;
    v_is_owner:=coalesce(v_authorized,false);
  END IF;
  IF NOT coalesce(v_authorized,false) THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id',member_row.id,
      'phone',CASE WHEN v_is_owner OR member_row.token_hash=v_token_hash THEN member_row.phone ELSE '' END,
      'name',member_row.display_name,
      'ready',CASE WHEN member_row.attendance_date IS DISTINCT FROM v_today OR member_row.is_social_only THEN false ELSE member_row.ready END,
      'queue_status',CASE WHEN member_row.attendance_date IS DISTINCT FROM v_today OR member_row.is_social_only THEN 'completed' ELSE member_row.queue_status END,
      'queue_started_at',CASE WHEN member_row.attendance_date IS DISTINCT FROM v_today OR member_row.is_social_only THEN NULL ELSE member_row.queue_started_at END,
      'ticket_started_at',member_row.ticket_started_at,
      'queue_session_id',CASE WHEN member_row.attendance_date IS DISTINCT FROM v_today OR member_row.is_social_only THEN NULL ELSE member_row.queue_session_id END,
      'joined_at',member_row.joined_at,
      'attendance_date',member_row.attendance_date,
      'is_social_only',(member_row.is_social_only OR member_row.attendance_date IS DISTINCT FROM v_today),
      'daily_reset_required',(member_row.attendance_date IS DISTINCT FROM v_today),
      'online',member_row.last_seen>now()-interval '60 seconds',
      'time_slots',CASE WHEN member_row.is_social_only OR member_row.attendance_date IS DISTINCT FROM v_today THEN '[]'::jsonb ELSE coalesce(member_row.time_slots,'[]'::jsonb) END
    ) ORDER BY coalesce(member_row.queue_started_at,member_row.joined_at),member_row.joined_at
  ),'[]'::jsonb)
  INTO v_rows
  FROM public.pz_lobby_members member_row
  WHERE member_row.court_code=v_court AND member_row.room_code=v_room AND member_row.left_at IS NULL;
  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_resume(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_resume(uuid) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_ping(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ping(text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_ready(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ready(text,boolean) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_list(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_list(text,text,text,text) TO anon,authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT column_name,data_type
FROM information_schema.columns
WHERE table_schema='public' AND table_name='pz_lobby_members'
  AND column_name IN ('attendance_date','is_social_only','ticket_started_at')
ORDER BY column_name;
