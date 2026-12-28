-- Vân Trì / PeakZone: allow one daily check-in without choosing time slots immediately.
-- Run once after migrations 70 and 77 (the latter keeps the current pz_lobby_set_time_slots policy).
BEGIN;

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
    -- Khung giờ là thông tin tùy chọn tại bước điểm danh. Người chơi có thể
    -- chọn/sửa sau khi vào Sảnh Trà Đá qua pz_lobby_set_time_slots.
    IF jsonb_array_length(p_time_slots)>24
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
          time_slots=CASE WHEN jsonb_array_length(p_time_slots)>0 THEN p_time_slots ELSE coalesce(target.time_slots,'[]'::jsonb) END,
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

REVOKE ALL ON FUNCTION public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
