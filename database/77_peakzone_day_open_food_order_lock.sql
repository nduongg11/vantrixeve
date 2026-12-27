-- VÂN TRÌ SQL77: persistent daily open/closed control plus server-side 21:00 food-order lock.
-- Keeps the existing social-only lobby entry, common chat and one community LiveKit room.
-- After 21:00 (and after midnight until the owner opens the new VN day):
--   * no new attendance, ticket queue, match dispatch, or guest food orders;
--   * social-only lobby access, chat, voice/video, community and games remain available;
--   * existing matches and existing food orders can still be completed, settled or edited.
-- Apply after SQL70 and SQL76. Additive; does not rewrite existing business data.
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.peakzone_state') IS NULL THEN
    RAISE EXCEPTION 'SQL77 stopped: public.peakzone_state is missing.';
  END IF;
  IF to_regclass('public.pz_lobby_members') IS NULL THEN
    RAISE EXCEPTION 'SQL77 stopped: public.pz_lobby_members is missing.';
  END IF;
  IF to_regclass('public.guest_sessions') IS NULL THEN
    RAISE EXCEPTION 'SQL77 stopped: public.guest_sessions is missing.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_lobby_members' AND column_name='attendance_date')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_lobby_members' AND column_name='is_social_only') THEN
    RAISE EXCEPTION 'SQL77 stopped: apply SQL70 before SQL77.';
  END IF;
  IF to_regprocedure('public.pz_owner_token_court(text)') IS NULL THEN
    RAISE EXCEPTION 'SQL77 stopped: pz_owner_token_court(text) is missing.';
  END IF;
  IF to_regprocedure('public.pz_lobby_is_after_21h_vn()') IS NULL THEN
    RAISE EXCEPTION 'SQL77 stopped: apply SQL36 first.';
  END IF;
  IF to_regprocedure('public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text)') IS NULL THEN
    RAISE EXCEPTION 'SQL77 stopped: apply SQL70 first.';
  END IF;
END;
$preflight$;

CREATE TABLE IF NOT EXISTS public.pz_lobby_day_control (
  court_code text NOT NULL,
  business_date date NOT NULL,
  is_open boolean NOT NULL DEFAULT false,
  opened_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (court_code,business_date),
  CONSTRAINT pz_lobby_day_control_court_not_blank CHECK (length(trim(court_code)) > 0)
);
ALTER TABLE public.pz_lobby_day_control ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pz_lobby_day_control FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.pz_lobby_day_control TO service_role;

-- Preserve today's current state when migration is installed. On later Vietnam dates,
-- the absence of a row means CLOSED until the owner explicitly opens that date.
INSERT INTO public.pz_lobby_day_control(court_code,business_date,is_open,opened_at,updated_at)
SELECT DISTINCT upper(trim(s.court_code)),
       (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,
       ((clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::time < time '21:00'),
       CASE WHEN (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::time < time '21:00' THEN now() ELSE NULL END,
       now()
FROM public.peakzone_state s
WHERE nullif(trim(s.court_code),'') IS NOT NULL
ON CONFLICT(court_code,business_date) DO NOTHING;

CREATE OR REPLACE FUNCTION public.pz_lobby_is_day_open(p_court text)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public,pg_temp
AS $function$
DECLARE
  v_court text := upper(trim(coalesce(p_court,'')));
  v_day date := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_time time := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::time;
  v_open boolean;
  v_has_history boolean;
BEGIN
  IF v_court='' THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pz-day:'||v_court,0));
  SELECT is_open INTO v_open
  FROM public.pz_lobby_day_control
  WHERE court_code=v_court AND business_date=v_day;
  IF FOUND THEN RETURN coalesce(v_open,false) AND v_time < time '21:00'; END IF;

  -- Record a closed day even when a venue first appears after 21:00. This
  -- prevents a venue created at night from being auto-opened at the next 00:00.
  IF v_time >= time '21:00' THEN
    INSERT INTO public.pz_lobby_day_control(court_code,business_date,is_open,opened_at,updated_at)
    VALUES(v_court,v_day,false,NULL,now())
    ON CONFLICT(court_code,business_date) DO NOTHING;
    RETURN false;
  END IF;

  SELECT EXISTS(SELECT 1 FROM public.pz_lobby_day_control WHERE court_code=v_court)
    INTO v_has_history;
  -- First-ever use of a venue before 21:00 may start normally. A new VN date
  -- with previous history is intentionally NOT auto-opened at 00:00.
  v_open := NOT v_has_history AND v_time < time '21:00';
  INSERT INTO public.pz_lobby_day_control(court_code,business_date,is_open,opened_at,updated_at)
  VALUES(v_court,v_day,v_open,CASE WHEN v_open THEN now() ELSE NULL END,now())
  ON CONFLICT(court_code,business_date) DO NOTHING;
  SELECT is_open INTO v_open FROM public.pz_lobby_day_control
  WHERE court_code=v_court AND business_date=v_day;
  RETURN coalesce(v_open,false) AND v_time < time '21:00';
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_is_day_open(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_is_day_open(text) TO service_role;

-- Preserve the established RPC signature but add a persistent owner-open check.
-- The original implementation is retained under a private core name so all its
-- existing phone/session/slot validation remains unchanged.
DO $rename_join$
BEGIN
  IF to_regprocedure('public.pz_lobby_join_daily_core(text,text,text,text,uuid,jsonb,text)') IS NULL THEN
    ALTER FUNCTION public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text)
      RENAME TO pz_lobby_join_daily_core;
  END IF;
END;
$rename_join$;
REVOKE ALL ON FUNCTION public.pz_lobby_join_daily_core(text,text,text,text,uuid,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.pz_lobby_join_daily(
 p_court text,p_room text,p_phone text,p_name text,p_session_id uuid,
 p_time_slots jsonb,p_attendance_mode text
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $function$
DECLARE
 v_mode text:=lower(trim(coalesce(p_attendance_mode,'')));
 v_court text:=upper(trim(coalesce(p_court,'')));
BEGIN
 IF v_mode='playing' THEN
   IF v_court='' OR NOT EXISTS (
     SELECT 1 FROM public.peakzone_state s WHERE upper(trim(s.court_code))=v_court
   ) THEN
     RETURN jsonb_build_object('status','no_room');
   END IF;
   IF NOT public.pz_lobby_is_day_open(v_court) THEN
     IF public.pz_lobby_is_after_21h_vn() THEN
       RETURN jsonb_build_object('status','social_hours','social',true,'attendance_allowed',false);
     END IF;
     RETURN jsonb_build_object('status','day_not_open','social',true,'attendance_allowed',false,
       'message','Chủ sân chưa mở ngày xé vé mới. Bạn vẫn có thể vào sảnh giao lưu.');
   END IF;
 END IF;
 RETURN public.pz_lobby_join_daily_core(
   p_court,p_room,p_phone,p_name,p_session_id,p_time_slots,p_attendance_mode
 );
END;
$function$;
REVOKE ALL ON FUNCTION public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.pz_lobby_mode_status(p_court text)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public,pg_temp
AS $function$
DECLARE
  v_court text := upper(trim(coalesce(p_court,'')));
  v_day date := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_time time := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::time;
  v_open boolean;
  v_opened_at timestamptz;
BEGIN
  IF v_court='' OR NOT EXISTS (
    SELECT 1 FROM public.peakzone_state s WHERE upper(trim(s.court_code))=v_court
  ) THEN RETURN jsonb_build_object('status','invalid_court'); END IF;
  v_open := public.pz_lobby_is_day_open(v_court);
  SELECT opened_at INTO v_opened_at FROM public.pz_lobby_day_control
   WHERE court_code=v_court AND business_date=v_day;
  RETURN jsonb_build_object(
    'status','ok',
    'court_code',v_court,
    'business_date',v_day,
    'vietnam_time',to_char(v_time,'HH24:MI:SS'),
    'social_lounge',NOT v_open,
    'day_open',v_open,
    'can_reopen',(NOT v_open AND v_time < time '21:00'),
    'opened_at',v_opened_at,
    'locked_features',CASE WHEN v_open THEN '[]'::jsonb ELSE '["attendance","ticket_queue","food_orders"]'::jsonb END,
    'available_features','["chat","voice_call","video_call","community","games"]'::jsonb
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.pz_lobby_mode_status(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_mode_status(text) TO anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.pz_lobby_set_social_mode(p_owner text,p_social boolean)
RETURNS jsonb
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public,pg_temp
AS $function$
DECLARE
  v_court text := upper(trim(coalesce(public.pz_owner_token_court(p_owner),'')));
  v_day date := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_time time := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::time;
  v_open boolean;
  v_opened timestamptz;
BEGIN
  IF v_court='' THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  IF coalesce(p_social,true)=false AND v_time >= time '21:00' THEN
    RETURN jsonb_build_object('status','cutoff_active','social_lounge',true,'can_reopen',false);
  END IF;
  v_open := NOT coalesce(p_social,true);
  INSERT INTO public.pz_lobby_day_control(court_code,business_date,is_open,opened_at,updated_at)
  VALUES(v_court,v_day,v_open,CASE WHEN v_open THEN now() ELSE NULL END,now())
  ON CONFLICT(court_code,business_date) DO UPDATE
    SET is_open=EXCLUDED.is_open,
        opened_at=CASE WHEN EXCLUDED.is_open THEN now() ELSE NULL END,
        updated_at=now();
  SELECT opened_at INTO v_opened FROM public.pz_lobby_day_control
   WHERE court_code=v_court AND business_date=v_day;
  RETURN jsonb_build_object('status','ok','court_code',v_court,'business_date',v_day,
    'social_lounge',NOT v_open,'day_open',v_open,'can_reopen',false,'opened_at',v_opened);
END;
$function$;
REVOKE ALL ON FUNCTION public.pz_lobby_set_social_mode(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_set_social_mode(text,boolean) TO anon,authenticated,service_role;

-- The lobby join RPC remains available for social-only lounge presence. Its capacity
-- and attendance counting apply only while the current VN day is explicitly open.
CREATE OR REPLACE FUNCTION public.pz_lobby_join(
 p_court text,p_room text,p_phone text,p_name text,p_session_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE
 c text:=upper(trim(coalesce(p_court,'')));
 rcode text:=upper(trim(coalesce(p_room,'')));
 ph text:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
 gh public.guest_sessions%ROWTYPE;
 roomj jsonb;
 slots integer:=20;
 used integer;
 tok text;
 mid uuid;
 nm text:=left(trim(coalesce(p_name,'Khách')),60);
 social boolean;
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
 SELECT r INTO roomj FROM public.peakzone_state s CROSS JOIN LATERAL jsonb_array_elements(
   CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END) r
  WHERE upper(trim(s.court_code))=c AND upper(trim(r->>'code'))=rcode LIMIT 1;
 IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
 IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
 IF coalesce(roomj->'kicked'->>ph,'false')='true' THEN RETURN jsonb_build_object('status','kicked'); END IF;
 social:=NOT public.pz_lobby_is_day_open(c);
 IF NOT social THEN
   BEGIN slots:=greatest(1,least(200,coalesce(nullif(roomj->>'maxSlots','')::integer,20))); EXCEPTION WHEN others THEN slots:=20; END;
   SELECT count(*) INTO used FROM public.pz_lobby_members
    WHERE court_code=c AND room_code=rcode AND left_at IS NULL
      AND last_seen>now()-interval '3 minutes' AND session_id<>p_session_id
      AND attendance_date=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AND is_social_only=false;
   IF used>=slots THEN RETURN jsonb_build_object('status','full'); END IF;
 END IF;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO public.pz_lobby_members(session_id,court_code,room_code,phone,display_name,token_hash,ready,joined_at,last_seen,left_at,time_slots,attendance_date,is_social_only,queue_status)
 VALUES(p_session_id,c,rcode,ph,coalesce(nullif(nm,''),'Khách'),encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),false,now(),now(),NULL,'[]'::jsonb,(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,social,CASE WHEN social THEN 'completed' ELSE 'checked_in' END)
 ON CONFLICT(session_id) DO UPDATE SET court_code=EXCLUDED.court_code,room_code=EXCLUDED.room_code,phone=EXCLUDED.phone,
 display_name=EXCLUDED.display_name,token_hash=EXCLUDED.token_hash,ready=false,joined_at=now(),last_seen=now(),left_at=NULL,time_slots='[]'::jsonb,
 attendance_date=EXCLUDED.attendance_date,is_social_only=EXCLUDED.is_social_only,queue_status=EXCLUDED.queue_status
 RETURNING id INTO mid;
 RETURN jsonb_build_object('status','ok','token',tok,'id',mid,'ready',false,'social',social);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_lobby_ping(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $function$
DECLARE hsh text; m public.pz_lobby_members%ROWTYPE; gs public.guest_sessions%ROWTYPE; v_today date:=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date; v_open boolean;
BEGIN
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;
 SELECT * INTO gs FROM public.guest_sessions WHERE id=m.session_id;
 IF NOT FOUND OR gs.status<>'active' OR gs.expires_at IS NULL OR gs.expires_at<=now()
    OR gs.court_code<>m.court_code OR gs.room_code<>m.room_code THEN
   RETURN jsonb_build_object('status','session_expired');
 END IF;
 v_open:=public.pz_lobby_is_day_open(m.court_code);
 IF m.attendance_date IS DISTINCT FROM v_today OR m.is_social_only OR NOT v_open THEN
   UPDATE public.pz_lobby_members SET ready=false,queue_status='completed',queue_started_at=NULL,queue_session_id=NULL,last_seen=now()
    WHERE id=m.id RETURNING * INTO m;
 ELSE
   UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id RETURNING * INTO m;
 END IF;
 RETURN jsonb_build_object('status','ok','ready',CASE WHEN v_open AND m.attendance_date=v_today AND NOT m.is_social_only THEN m.ready ELSE false END,
   'queue_status',m.queue_status,'queue_session_id',m.queue_session_id,'ticket_started_at',m.ticket_started_at,
   'attendance_date',m.attendance_date,'is_social_only',(m.is_social_only OR m.attendance_date IS DISTINCT FROM v_today OR NOT v_open),
   'daily_reset_required',(m.attendance_date IS DISTINCT FROM v_today),'social',NOT v_open);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_lobby_ready(p_token text,p_ready boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $function$
DECLARE hsh text; m public.pz_lobby_members%ROWTYPE; gs public.guest_sessions%ROWTYPE; v_today date:=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date; v_open boolean;
BEGIN
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;
 SELECT * INTO gs FROM public.guest_sessions WHERE id=m.session_id;
 IF NOT FOUND OR gs.status<>'active' OR gs.expires_at IS NULL OR gs.expires_at<=now()
    OR gs.court_code<>m.court_code OR gs.room_code<>m.room_code THEN RETURN jsonb_build_object('status','session_expired'); END IF;
 v_open:=public.pz_lobby_is_day_open(m.court_code);
 IF NOT v_open THEN
   UPDATE public.pz_lobby_members SET ready=false,queue_status='completed',queue_started_at=NULL,queue_session_id=NULL,last_seen=now()
    WHERE id=m.id;
   RETURN jsonb_build_object('status','closed','social',true,'ready',false,'queue_status','completed');
 END IF;
 IF p_ready AND (m.is_social_only OR m.attendance_date IS DISTINCT FROM v_today) THEN
   RETURN jsonb_build_object('status','attendance_required','ready',false,'is_social_only',true,'attendance_date',m.attendance_date);
 END IF;
 IF coalesce(p_ready,false) THEN
   UPDATE public.pz_lobby_members target SET ready=true,queue_status='active',
      queue_session_id=coalesce(target.queue_session_id,gen_random_uuid()),
      queue_started_at=CASE WHEN target.ready THEN coalesce(target.queue_started_at,now()) ELSE now() END,
      ticket_started_at=CASE WHEN target.ticket_started_at IS NULL OR (target.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date<>v_today THEN now() ELSE target.ticket_started_at END,
      last_seen=now()
    WHERE target.id=m.id RETURNING * INTO m;
   RETURN jsonb_build_object('status','ok','ready',true,'queue_status',m.queue_status,
     'queue_started_at',m.queue_started_at,'queue_session_id',m.queue_session_id,'ticket_started_at',m.ticket_started_at);
 END IF;
 UPDATE public.pz_lobby_members target SET ready=false,
    queue_status=CASE WHEN target.ready OR target.queue_status IN ('active','in_match') THEN 'paused' ELSE target.queue_status END,
    queue_started_at=NULL,last_seen=now()
  WHERE target.id=m.id RETURNING * INTO m;
 RETURN jsonb_build_object('status','ok','ready',false,'queue_status',m.queue_status,'queue_session_id',m.queue_session_id,'ticket_started_at',m.ticket_started_at);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_lobby_set_time_slots(p_token text,p_time_slots jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $function$
DECLARE hsh text; slots_count integer; mid uuid; m public.pz_lobby_members%ROWTYPE;
BEGIN
 hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
 SELECT * INTO m FROM public.pz_lobby_members WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
 IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;
 IF NOT public.pz_lobby_is_day_open(m.court_code) THEN
   UPDATE public.pz_lobby_members SET ready=false,last_seen=now() WHERE id=m.id;
   RETURN jsonb_build_object('status','closed','social',true);
 END IF;
 IF jsonb_typeof(p_time_slots) IS DISTINCT FROM 'array' THEN RETURN jsonb_build_object('status','invalid_time_slots'); END IF;
 slots_count:=jsonb_array_length(p_time_slots);
 IF slots_count<1 OR slots_count>24 OR EXISTS(
   SELECT 1 FROM jsonb_array_elements(p_time_slots) AS t(v)
   WHERE jsonb_typeof(v)<>'string' OR length(v #>> '{}')>32
     OR (v #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9] - ([01][0-9]|2[0-3]):[0-5][0-9]$'
 ) OR (SELECT count(DISTINCT v #>> '{}') FROM jsonb_array_elements(p_time_slots) AS t(v))<>slots_count THEN
   RETURN jsonb_build_object('status','invalid_time_slots');
 END IF;
 UPDATE public.pz_lobby_members SET time_slots=p_time_slots,last_seen=now()
  WHERE id=m.id AND last_seen>now()-interval '3 minutes' RETURNING id INTO mid;
 IF mid IS NULL THEN RETURN jsonb_build_object('status','gone'); END IF;
 RETURN jsonb_build_object('status','ok');
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_lobby_list(
 p_court text,p_room text,p_token text DEFAULT NULL,p_owner text DEFAULT NULL
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions,pg_temp AS $function$
DECLARE v_court text:=upper(trim(coalesce(p_court,''))); v_room text:=upper(trim(coalesce(p_room,'')));
 v_today date:=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date; v_token_hash text;
 v_authorized boolean:=false; v_is_owner boolean:=false; v_rows jsonb; v_day_open boolean;
BEGIN
 IF v_court='' OR v_room='' THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 IF coalesce(p_token,'')<>'' THEN
  v_token_hash:=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex');
  SELECT EXISTS(SELECT 1 FROM public.pz_lobby_members m WHERE m.token_hash=v_token_hash
   AND m.court_code=v_court AND m.room_code=v_room AND m.left_at IS NULL AND m.last_seen>now()-interval '3 minutes'
   AND EXISTS(SELECT 1 FROM public.guest_sessions g WHERE g.id=m.session_id AND g.status='active'
    AND g.expires_at>now() AND g.court_code=v_court AND g.room_code=v_room)) INTO v_authorized;
 ELSIF coalesce(p_owner,'')<>'' THEN
  v_authorized:=public.pz_owner_token_court(p_owner)=v_court; v_is_owner:=coalesce(v_authorized,false);
 END IF;
 IF NOT coalesce(v_authorized,false) THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
 IF NOT EXISTS (SELECT 1 FROM public.peakzone_state s WHERE upper(trim(s.court_code))=v_court) THEN
   RETURN jsonb_build_object('status','unauthorized');
 END IF;
 v_day_open:=public.pz_lobby_is_day_open(v_court);
 SELECT coalesce(jsonb_agg(jsonb_build_object(
  'id',m.id,'phone',CASE WHEN v_is_owner OR m.token_hash=v_token_hash THEN m.phone ELSE '' END,
  'name',m.display_name,'ready',CASE WHEN NOT v_day_open OR m.attendance_date IS DISTINCT FROM v_today OR m.is_social_only THEN false ELSE m.ready END,
  'queue_status',CASE WHEN NOT v_day_open OR m.attendance_date IS DISTINCT FROM v_today OR m.is_social_only THEN 'completed' ELSE m.queue_status END,
  'queue_started_at',CASE WHEN NOT v_day_open OR m.attendance_date IS DISTINCT FROM v_today OR m.is_social_only THEN NULL ELSE m.queue_started_at END,
  'ticket_started_at',m.ticket_started_at,'queue_session_id',CASE WHEN NOT v_day_open OR m.attendance_date IS DISTINCT FROM v_today OR m.is_social_only THEN NULL ELSE m.queue_session_id END,
  'joined_at',m.joined_at,'attendance_date',m.attendance_date,
  'is_social_only',(NOT v_day_open OR m.is_social_only OR m.attendance_date IS DISTINCT FROM v_today),
  'daily_reset_required',(m.attendance_date IS DISTINCT FROM v_today),'online',m.last_seen>now()-interval '60 seconds',
  'time_slots',CASE WHEN NOT v_day_open OR m.is_social_only OR m.attendance_date IS DISTINCT FROM v_today THEN '[]'::jsonb ELSE coalesce(m.time_slots,'[]'::jsonb) END
 ) ORDER BY coalesce(m.queue_started_at,m.joined_at),m.joined_at),'[]'::jsonb) INTO v_rows
 FROM public.pz_lobby_members m WHERE m.court_code=v_court AND m.room_code=v_room AND m.left_at IS NULL;
 RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_ping(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ping(text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_ready(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ready(text,boolean) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_set_time_slots(text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_set_time_slots(text,jsonb) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_list(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_list(text,text,text,text) TO anon,authenticated;

-- Independent hard guard: an attendance/queue transition cannot be written through
-- direct table access or an alternative SECURITY DEFINER function while day is closed.
CREATE OR REPLACE FUNCTION public.pz_guard_lobby_day_operations()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE
 v_open boolean;
 v_old_ticket_today boolean:=false;
BEGIN
 v_open:=public.pz_lobby_is_day_open(NEW.court_code);
 IF v_open THEN RETURN NEW; END IF;

 IF TG_OP='INSERT' THEN
   -- A social-only row is allowed at any time. A row marked as checked-in
   -- without the owner opening today's venue is not.
   IF NOT coalesce(NEW.is_social_only,false) THEN
     RAISE EXCEPTION 'VANTRI_DAY_CLOSED: Sau 21:00 hoặc trước khi chủ sân mở ngày mới, chỉ được vào sảnh giao lưu; không nhận điểm danh.' USING ERRCODE='P0001';
   END IF;
 ELSE
   v_old_ticket_today:=OLD.ticket_started_at IS NOT NULL
     AND (OLD.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date=(clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;

   -- Existing players who had already started xé vé earlier today keep their
   -- in-progress attendance marker; this does not allow a new queue transition.
   IF NOT coalesce(NEW.is_social_only,false)
      AND (OLD.is_social_only OR OLD.attendance_date IS DISTINCT FROM NEW.attendance_date)
      AND NOT v_old_ticket_today THEN
     RAISE EXCEPTION 'VANTRI_DAY_CLOSED: Sau 21:00 hoặc trước khi chủ sân mở ngày mới, chỉ được vào sảnh giao lưu; không nhận điểm danh.' USING ERRCODE='P0001';
   END IF;

   IF coalesce(NEW.ready,false) THEN
     RAISE EXCEPTION 'VANTRI_TICKET_CLOSED: Xé vé đang tạm khóa. Chat, gọi thoại và video chung vẫn hoạt động.' USING ERRCODE='P0001';
   END IF;

   IF NEW.ticket_started_at IS DISTINCT FROM OLD.ticket_started_at AND NEW.ticket_started_at IS NOT NULL THEN
     RAISE EXCEPTION 'VANTRI_TICKET_CLOSED: Không được bắt đầu xé vé khi ngày thi đấu đang khóa.' USING ERRCODE='P0001';
   END IF;
 END IF;
 RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_pz_guard_lobby_day_operations ON public.pz_lobby_members;
DROP TRIGGER IF EXISTS trg_pz_guard_lobby_day_operations_insert ON public.pz_lobby_members;
DROP TRIGGER IF EXISTS trg_pz_guard_lobby_day_operations_update ON public.pz_lobby_members;
CREATE TRIGGER trg_pz_guard_lobby_day_operations_insert
BEFORE INSERT ON public.pz_lobby_members
FOR EACH ROW EXECUTE FUNCTION public.pz_guard_lobby_day_operations();
CREATE TRIGGER trg_pz_guard_lobby_day_operations_update
BEFORE UPDATE OF attendance_date,is_social_only,ready,ticket_started_at ON public.pz_lobby_members
FOR EACH ROW EXECUTE FUNCTION public.pz_guard_lobby_day_operations();
REVOKE ALL ON FUNCTION public.pz_guard_lobby_day_operations() FROM PUBLIC,anon,authenticated;

-- Keep the existing SQL36 trigger, but make its guard persist until the owner opens
-- this Vietnam date (not merely until the clock rolls from 23:59 to 00:00).
CREATE OR REPLACE FUNCTION public.pz_block_new_matches_after_21h_vn()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE has_new_match boolean:=false;
BEGIN
 IF public.pz_lobby_is_day_open(NEW.court_code) THEN RETURN NEW; END IF;
 SELECT EXISTS(
  SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(NEW.data->'matches')='array' THEN NEW.data->'matches' ELSE '[]'::jsonb END) n(match_row)
  WHERE NOT EXISTS(
   SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(OLD.data->'matches')='array' THEN OLD.data->'matches' ELSE '[]'::jsonb END) o(match_row)
   WHERE (o.match_row->>'id')=(n.match_row->>'id') OR o.match_row=n.match_row
  )
 ) INTO has_new_match;
 IF has_new_match THEN
  RAISE EXCEPTION 'VANTRI_TICKET_CLOSED: Sau 21:00 hoặc trước khi chủ sân mở ngày mới, không nhận trận sân mới.' USING ERRCODE='P0001';
 END IF;
 RETURN NEW;
END;
$function$;

-- Server-side food-order cutoff. Existing orders may still be edited, marked paid,
-- reconciled and included in shift close; only newly appended order IDs are blocked.
CREATE OR REPLACE FUNCTION public.pz_block_new_food_orders_after_21h_vn()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE old_orders jsonb:='[]'::jsonb; new_orders jsonb:='[]'::jsonb; has_new_order boolean:=false;
BEGIN
 IF TG_OP='UPDATE' THEN
  old_orders:=CASE WHEN jsonb_typeof(OLD.data->'settings'->'orders')='array' THEN OLD.data->'settings'->'orders' ELSE '[]'::jsonb END;
 END IF;
 new_orders:=CASE WHEN jsonb_typeof(NEW.data->'settings'->'orders')='array' THEN NEW.data->'settings'->'orders' ELSE '[]'::jsonb END;
 IF public.pz_lobby_is_day_open(NEW.court_code) THEN RETURN NEW; END IF;
 SELECT EXISTS(
  SELECT 1 FROM jsonb_array_elements(new_orders) n(order_row)
  WHERE NOT EXISTS(
   SELECT 1 FROM jsonb_array_elements(old_orders) o(order_row)
   WHERE (coalesce(o.order_row->>'id','')<>'' AND o.order_row->>'id'=n.order_row->>'id')
      OR (coalesce(n.order_row->>'id','')='' AND o.order_row=n.order_row)
  )
 ) INTO has_new_order;
 IF has_new_order THEN
  RAISE EXCEPTION 'VANTRI_FOOD_ORDER_CLOSED: Sau 21:00 hoặc trước khi chủ sân mở ngày mới, hệ thống tạm khóa gọi đồ. Các đơn cũ vẫn được thu tiền và chốt ca.' USING ERRCODE='P0001';
 END IF;
 RETURN NEW;
END;
$function$;
DROP TRIGGER IF EXISTS trg_pz_block_new_food_orders_after_21h_insert ON public.peakzone_state;
DROP TRIGGER IF EXISTS trg_pz_block_new_food_orders_after_21h_update ON public.peakzone_state;
CREATE TRIGGER trg_pz_block_new_food_orders_after_21h_insert
BEFORE INSERT ON public.peakzone_state
FOR EACH ROW EXECUTE FUNCTION public.pz_block_new_food_orders_after_21h_vn();
CREATE TRIGGER trg_pz_block_new_food_orders_after_21h_update
BEFORE UPDATE OF data ON public.peakzone_state
FOR EACH ROW EXECUTE FUNCTION public.pz_block_new_food_orders_after_21h_vn();
REVOKE ALL ON FUNCTION public.pz_block_new_food_orders_after_21h_vn() FROM PUBLIC,anon,authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

-- Read-only verification. All rows should be true after successful application.
SELECT 'persistent day control table' AS check_name,to_regclass('public.pz_lobby_day_control') IS NOT NULL AS pass
UNION ALL SELECT 'mode status RPC',to_regprocedure('public.pz_lobby_mode_status(text)') IS NOT NULL
UNION ALL SELECT 'owner reopen RPC',to_regprocedure('public.pz_lobby_set_social_mode(text,boolean)') IS NOT NULL
UNION ALL SELECT 'guarded attendance RPC',to_regprocedure('public.pz_lobby_join_daily(text,text,text,text,uuid,jsonb,text)') IS NOT NULL
 AND to_regprocedure('public.pz_lobby_join_daily_core(text,text,text,text,uuid,jsonb,text)') IS NOT NULL
UNION ALL SELECT 'food-order insert guard',EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='trg_pz_block_new_food_orders_after_21h_update' AND NOT tgisinternal)
UNION ALL SELECT 'lobby operation guard',EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='trg_pz_guard_lobby_day_operations_insert' AND NOT tgisinternal)
 AND EXISTS(SELECT 1 FROM pg_trigger WHERE tgname='trg_pz_guard_lobby_day_operations_update' AND NOT tgisinternal);
