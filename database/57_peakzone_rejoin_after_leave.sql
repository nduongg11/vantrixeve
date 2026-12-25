-- PEAKZONE SQL57: allow a guest to re-enter after explicitly leaving the lobby.
-- Apply AFTER SQL56. This does not erase old matches, payments, chat or audit history.
-- A left member row is reactivated only after that same phone-bound guest signs in again.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_lobby_resume(p_session_id uuid)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
  gh public.guest_sessions%ROWTYPE;
  lm public.pz_lobby_members%ROWTYPE;
  roomj jsonb;
  tok text;
  social boolean := public.pz_lobby_is_after_21h_vn();
  was_left boolean := false;
  slots integer := 20;
  used integer := 0;
BEGIN
  IF p_session_id IS NULL THEN
    RETURN jsonb_build_object('status','expired');
  END IF;

  SELECT * INTO gh
    FROM public.guest_sessions
   WHERE id=p_session_id AND status='active' AND expires_at IS NOT NULL AND expires_at>now()
   FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','expired'); END IF;
  IF gh.phone_hash IS NULL THEN RETURN jsonb_build_object('status','not_checked_in'); END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended(
    upper(trim(gh.court_code))||':'||upper(trim(gh.room_code))||':'||gh.phone_hash,0));

  -- Prefer a row already bound to this guest session. If none exists, recover
  -- the most recent row belonging to the same court/room/phone, including a
  -- row marked left by the explicit THOÁT PHÒNG action.
  SELECT * INTO lm
    FROM public.pz_lobby_members
   WHERE session_id=gh.id
   FOR UPDATE;

  IF FOUND THEN
    IF upper(trim(lm.court_code))<>upper(trim(gh.court_code))
       OR upper(trim(lm.room_code))<>upper(trim(gh.room_code))
       OR encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(lm.phone,'[^0-9]','','g'),'UTF8'),'sha256'),'hex')<>gh.phone_hash THEN
      RETURN jsonb_build_object('status','unauthorized');
    END IF;
  ELSE
    SELECT * INTO lm
      FROM public.pz_lobby_members
     WHERE upper(trim(court_code))=upper(trim(gh.court_code))
       AND upper(trim(room_code))=upper(trim(gh.room_code))
       AND encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(phone,'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=gh.phone_hash
     ORDER BY (left_at IS NULL) DESC, joined_at DESC
     LIMIT 1
     FOR UPDATE;
    IF NOT FOUND THEN RETURN jsonb_build_object('status','not_checked_in'); END IF;
  END IF;

  SELECT r INTO roomj
    FROM public.peakzone_state s
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END
    ) r
   WHERE upper(trim(s.court_code))=upper(trim(gh.court_code))
     AND upper(trim(r->>'code'))=upper(trim(gh.room_code))
   LIMIT 1;
  IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
  IF coalesce(roomj->'kicked'->>regexp_replace(lm.phone,'[^0-9]','','g'),'false')='true' THEN
    UPDATE public.pz_lobby_members
       SET left_at=coalesce(left_at,now()),ready=false,queue_status='left',queue_started_at=NULL
     WHERE id=lm.id;
    RETURN jsonb_build_object('status','kicked');
  END IF;

  was_left := lm.left_at IS NOT NULL;

  -- If an active row for this phone already exists on a different device/session,
  -- do not create a duplicate check-in or steal that active queue position.
  IF was_left AND EXISTS (
    SELECT 1 FROM public.pz_lobby_members x
     WHERE x.id<>lm.id AND x.court_code=lm.court_code AND x.room_code=lm.room_code
       AND regexp_replace(x.phone,'[^0-9]','','g')=regexp_replace(lm.phone,'[^0-9]','','g')
       AND x.left_at IS NULL
  ) THEN
    RETURN jsonb_build_object('status','already_checked_in');
  END IF;

  IF was_left AND NOT social THEN
    BEGIN
      slots:=greatest(1,least(200,coalesce(nullif(roomj->>'maxSlots','')::integer,20)));
    EXCEPTION WHEN others THEN slots:=20;
    END;
    SELECT count(*) INTO used
      FROM public.pz_lobby_members
     WHERE court_code=upper(trim(gh.court_code))
       AND room_code=upper(trim(gh.room_code))
       AND left_at IS NULL AND id<>lm.id
       AND queue_status NOT IN ('completed','left');
    IF used>=slots THEN RETURN jsonb_build_object('status','full'); END IF;
  END IF;

  -- Rotate the bearer token on every successful resume. A deliberate re-login
  -- after leaving becomes checked_in (not active/ready); the player must press
  -- BẮT ĐẦU XÉ VÉ again to rejoin automatic matching.
  tok:=encode(extensions.gen_random_bytes(32),'hex');
  UPDATE public.pz_lobby_members AS target
     SET session_id=gh.id,
         token_hash=encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),
         left_at=NULL,
         ready=CASE WHEN social OR was_left THEN false ELSE target.ready END,
         queue_status=CASE
           WHEN social THEN 'completed'
           WHEN was_left THEN 'checked_in'
           WHEN target.ready THEN 'active'
           ELSE coalesce(nullif(target.queue_status,''),'checked_in')
         END,
         queue_started_at=CASE
           WHEN social OR was_left THEN NULL
           ELSE coalesce(target.queue_started_at,CASE WHEN target.ready THEN target.joined_at ELSE NULL END)
         END,
         joined_at=CASE WHEN was_left THEN now() ELSE target.joined_at END,
         last_seen=now()
   WHERE target.id=lm.id
   RETURNING target.* INTO lm;

  RETURN jsonb_build_object(
    'status','ok','token',tok,'id',lm.id,'ready',lm.ready,
    'queue_status',lm.queue_status,'queue_started_at',lm.queue_started_at,
    'time_slots',coalesce(lm.time_slots,'[]'::jsonb),
    'social',social,'social_only',false,'resumed',true,'rejoined',was_left
  );
END;
$f$;

REVOKE ALL ON FUNCTION public.pz_lobby_resume(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_resume(uuid) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
