-- PEAKZONE SQL69: bill only after the guest explicitly presses BẮT ĐẦU XÉ VÉ.
-- The authoritative timestamp is independent of check-in, owner-added walk-ins, queue sync and connectivity.
-- It survives pause/leave for the day and is renewed only when the guest explicitly starts on a later VN day.
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.pz_lobby_members') IS NULL THEN
    RAISE EXCEPTION 'SQL69 stopped: public.pz_lobby_members is missing; apply the lobby migrations first.';
  END IF;
  IF to_regclass('public.guest_sessions') IS NULL THEN
    RAISE EXCEPTION 'SQL69 stopped: public.guest_sessions is missing.';
  END IF;
  IF to_regprocedure('public.pz_lobby_is_after_21h_vn()') IS NULL THEN
    RAISE EXCEPTION 'SQL69 stopped: public.pz_lobby_is_after_21h_vn() is missing.';
  END IF;
END;
$preflight$;

ALTER TABLE public.pz_lobby_members
  ADD COLUMN IF NOT EXISTS ticket_started_at timestamptz;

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
    UPDATE public.pz_lobby_members
       SET ready=false,queue_status='completed',queue_started_at=NULL,queue_session_id=NULL,last_seen=now()
     WHERE id=m.id;
    RETURN jsonb_build_object('status','closed','social',true,'ready',false,'queue_status','completed',
      'ticket_started_at',m.ticket_started_at);
  END IF;

  IF coalesce(p_ready,false) THEN
    UPDATE public.pz_lobby_members AS target
       SET ready=true, queue_status='active',
           queue_session_id=coalesce(target.queue_session_id,gen_random_uuid()),
           queue_started_at=CASE WHEN target.ready THEN coalesce(target.queue_started_at,now()) ELSE now() END,
           ticket_started_at=CASE
             WHEN target.ticket_started_at IS NULL
               OR (target.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
                    <> (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
             THEN now()
             ELSE target.ticket_started_at
           END,
           last_seen=now()
     WHERE target.id=m.id
     RETURNING target.* INTO m;
    RETURN jsonb_build_object('status','ok','ready',true,'queue_status','active',
      'queue_started_at',m.queue_started_at,'queue_session_id',m.queue_session_id,
      'ticket_started_at',m.ticket_started_at);
  END IF;

  -- Pausing removes the queue timestamp, but must not erase the once-per-day ticket-start proof.
  UPDATE public.pz_lobby_members AS target
     SET ready=false,
         queue_status=CASE WHEN target.ready OR target.queue_status IN ('active','in_match') THEN 'paused' ELSE target.queue_status END,
         queue_started_at=NULL,
         last_seen=now()
   WHERE target.id=m.id
   RETURNING target.* INTO m;
  RETURN jsonb_build_object('status','ok','ready',false,
    'queue_status',m.queue_status,'queue_session_id',m.queue_session_id,
    'ticket_started_at',m.ticket_started_at);
END;
$f$;

CREATE OR REPLACE FUNCTION public.pz_lobby_list(
  p_court text,
  p_room text,
  p_token text DEFAULT NULL,
  p_owner text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $function$
DECLARE
  v_court text := upper(trim(coalesce(p_court,'')));
  v_room text := upper(trim(coalesce(p_room,'')));
  v_token_hash text;
  v_authorized boolean := false;
  v_is_owner boolean := false;
  v_rows jsonb;
BEGIN
  IF coalesce(p_token,'') <> '' THEN
    v_token_hash := encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex');
    SELECT EXISTS (
      SELECT 1 FROM public.pz_lobby_members AS member_row
      WHERE member_row.token_hash=v_token_hash
        AND member_row.court_code=v_court AND member_row.room_code=v_room
        AND member_row.left_at IS NULL
        AND member_row.last_seen > now()-interval '3 minutes'
        AND EXISTS (
          SELECT 1 FROM public.guest_sessions AS guest_session
          WHERE guest_session.id=member_row.session_id
            AND guest_session.status='active' AND guest_session.expires_at>now()
            AND guest_session.court_code=v_court AND guest_session.room_code=v_room
        )
    ) INTO v_authorized;
  ELSIF coalesce(p_owner,'') <> '' THEN
    v_authorized := public.pz_owner_token_court(p_owner)=v_court;
    v_is_owner := coalesce(v_authorized,false);
  END IF;

  IF NOT coalesce(v_authorized,false) THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  SELECT coalesce(jsonb_agg(
    jsonb_build_object(
      'id',member_row.id,
      'phone',CASE WHEN v_is_owner OR member_row.token_hash=v_token_hash THEN member_row.phone ELSE '' END,
      'name',member_row.display_name,
      'ready',member_row.ready,
      'queue_status',member_row.queue_status,
      'queue_started_at',member_row.queue_started_at,
      'ticket_started_at',member_row.ticket_started_at,
      'queue_session_id',member_row.queue_session_id,
      'joined_at',member_row.joined_at,
      'online',member_row.last_seen>now()-interval '60 seconds',
      'time_slots',coalesce(member_row.time_slots,'[]'::jsonb)
    ) ORDER BY coalesce(member_row.queue_started_at,member_row.joined_at),member_row.joined_at
  ),'[]'::jsonb)
  INTO v_rows
  FROM public.pz_lobby_members AS member_row
  WHERE member_row.court_code=v_court AND member_row.room_code=v_room AND member_row.left_at IS NULL;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_ready(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ready(text,boolean) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_lobby_list(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_list(text,text,text,text) TO anon,authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT column_name, data_type
FROM information_schema.columns
WHERE table_schema='public' AND table_name='pz_lobby_members'
  AND column_name IN ('queue_started_at','ticket_started_at')
ORDER BY column_name;
