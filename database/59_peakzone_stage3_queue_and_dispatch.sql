-- PEAKZONE SQL59 – Stage 3: durable queue session, pause/resume and dispatch leases.
-- Apply AFTER SQL56, SQL57 and SQL58. Additive and safe to re-run.
-- Offline presence never changes ready/left/session state. Only an explicit pause
-- removes a player from match eligibility; the guest/member and queue session persist.
BEGIN;

ALTER TABLE public.pz_lobby_members
  ADD COLUMN IF NOT EXISTS queue_session_id uuid;

-- Backfill existing active/paused/in-match queue rows without touching their status.
UPDATE public.pz_lobby_members
   SET queue_session_id = gen_random_uuid()
 WHERE left_at IS NULL
   AND queue_status IN ('active','paused','in_match')
   AND queue_session_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_lobby_queue_session_id
  ON public.pz_lobby_members(queue_session_id) WHERE queue_session_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pz_lobby_queue_session_restore
  ON public.pz_lobby_members(court_code, room_code, queue_session_id) WHERE left_at IS NULL;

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
       SET left_at=coalesce(left_at,now()),ready=false,queue_status='left',queue_started_at=NULL,queue_session_id=NULL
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
         queue_session_id=CASE WHEN social OR was_left THEN NULL ELSE target.queue_session_id END,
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
    'queue_session_id',lm.queue_session_id,
    'time_slots',coalesce(lm.time_slots,'[]'::jsonb),
    'social',social,'social_only',false,'resumed',true,'rejoined',was_left
  );
END;
$f$;


REVOKE ALL ON FUNCTION public.pz_lobby_resume(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_resume(uuid) TO anon,authenticated;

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
    UPDATE public.pz_lobby_members SET ready=false,queue_status='completed',queue_started_at=NULL,queue_session_id=NULL,last_seen=now() WHERE id=m.id;
    RETURN jsonb_build_object('status','closed','social',true,'ready',false,'queue_status','completed');
  END IF;

  IF coalesce(p_ready,false) THEN
    UPDATE public.pz_lobby_members AS target
       SET ready=true, queue_status='active',
           queue_session_id=coalesce(target.queue_session_id,gen_random_uuid()),
           queue_started_at=CASE WHEN target.ready THEN coalesce(target.queue_started_at,now()) ELSE now() END,
           last_seen=now()
     WHERE target.id=m.id
     RETURNING target.* INTO m;
    RETURN jsonb_build_object('status','ok','ready',true,'queue_status','active','queue_started_at',m.queue_started_at,'queue_session_id',m.queue_session_id);
  END IF;

  UPDATE public.pz_lobby_members AS target
     SET ready=false,
         queue_status=CASE WHEN target.ready OR target.queue_status IN ('active','in_match') THEN 'paused' ELSE target.queue_status END,
         queue_started_at=NULL,
         last_seen=now()
   WHERE target.id=m.id
   RETURNING target.* INTO m;
  RETURN jsonb_build_object('status','ok','ready',false,
    'queue_status',m.queue_status,
    'queue_session_id',m.queue_session_id);
END;
$f$;


REVOKE ALL ON FUNCTION public.pz_lobby_ready(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ready(text,boolean) TO anon,authenticated;

CREATE OR REPLACE FUNCTION public.pz_lobby_leave(p_token text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE hsh text;
BEGIN
  hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  UPDATE public.pz_lobby_members
     SET left_at=coalesce(left_at,now()),ready=false,queue_status='left',queue_started_at=NULL,queue_session_id=NULL
   WHERE token_hash=hsh AND left_at IS NULL;
  RETURN jsonb_build_object('status','ok');
END;
$f$;


REVOKE ALL ON FUNCTION public.pz_lobby_leave(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_leave(text) TO anon,authenticated;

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
        'queue_session_id', member_row.queue_session_id,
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


REVOKE ALL ON FUNCTION public.pz_lobby_list(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_list(text,text,text,text) TO anon,authenticated;

-- Ensure the server-side dispatch lock table exists even on installations
-- where SQL30 was applied partially. Existing lock rows are preserved.
CREATE TABLE IF NOT EXISTS public.pz_dispatch_locks (
  court_code text PRIMARY KEY,
  lock_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pz_dispatch_locks ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.pz_dispatch_locks FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.pz_dispatch_locks TO service_role;

CREATE OR REPLACE FUNCTION public.pz_dispatch_claim(p_court_code text, p_lock_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE claimed boolean := false;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' OR p_lock_id IS NULL OR nullif(upper(trim(p_court_code)), '') IS NULL THEN
    RETURN false;
  END IF;
  INSERT INTO public.pz_dispatch_locks(court_code, lock_id, expires_at, updated_at)
  VALUES (upper(trim(p_court_code)), p_lock_id, now() + interval '5 minutes', now())
  ON CONFLICT (court_code) DO UPDATE
    SET lock_id = EXCLUDED.lock_id, expires_at = now() + interval '5 minutes', updated_at = now()
    WHERE public.pz_dispatch_locks.expires_at < now()
       OR public.pz_dispatch_locks.lock_id = EXCLUDED.lock_id
  RETURNING true INTO claimed;
  RETURN coalesce(claimed, false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_dispatch_release(p_court_code text, p_lock_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE released integer := 0;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' OR p_lock_id IS NULL THEN RETURN false; END IF;
  DELETE FROM public.pz_dispatch_locks
   WHERE court_code = upper(trim(coalesce(p_court_code,''))) AND lock_id = p_lock_id;
  GET DIAGNOSTICS released = ROW_COUNT;
  RETURN released > 0;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_dispatch_heartbeat(p_court_code text, p_lock_id uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE renewed integer := 0;
BEGIN
  IF coalesce(auth.role(), '') <> 'service_role' OR p_lock_id IS NULL THEN RETURN false; END IF;
  UPDATE public.pz_dispatch_locks
     SET expires_at = now() + interval '5 minutes', updated_at = now()
   WHERE court_code = upper(trim(coalesce(p_court_code,'')))
     AND lock_id = p_lock_id AND expires_at > now();
  GET DIAGNOSTICS renewed = ROW_COUNT;
  RETURN renewed > 0;
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_dispatch_claim(text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_dispatch_heartbeat(text,uuid) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_dispatch_release(text,uuid) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_dispatch_claim(text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_dispatch_heartbeat(text,uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_dispatch_release(text,uuid) TO service_role;

NOTIFY pgrst, 'reload schema';
COMMIT;
