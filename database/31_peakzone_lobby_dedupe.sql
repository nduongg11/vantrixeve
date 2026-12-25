-- SQL31: prevent duplicate active lobby rows for the same phone in the same room.
-- Keeps history; older duplicate rows are marked as left, never deleted.
-- Also serializes joins for the same phone/room to avoid concurrent duplicate inserts.
BEGIN;

WITH ranked AS (
  SELECT id,
         row_number() OVER (
           PARTITION BY upper(trim(court_code)), upper(trim(room_code)), regexp_replace(phone, '[^0-9]', '', 'g')
           ORDER BY last_seen DESC, joined_at DESC, id DESC
         ) AS rn
  FROM public.pz_lobby_members
  WHERE left_at IS NULL
)
UPDATE public.pz_lobby_members m
   SET left_at = now(), ready = false
  FROM ranked r
 WHERE m.id = r.id AND r.rn > 1;

CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_lobby_one_active_phone_per_room
  ON public.pz_lobby_members (upper(trim(court_code)), upper(trim(room_code)), regexp_replace(phone, '[^0-9]', '', 'g'))
  WHERE left_at IS NULL;

CREATE OR REPLACE FUNCTION public.pz_lobby_join(
  p_court text, p_room text, p_phone text, p_name text, p_session_id uuid
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
  c text := upper(trim(coalesce(p_court,'')));
  rcode text := upper(trim(coalesce(p_room,'')));
  ph text := regexp_replace(coalesce(p_phone,''),'[^0-9]','','g');
  gh public.guest_sessions%ROWTYPE;
  roomj jsonb;
  slots integer := 20;
  used integer;
  tok text;
  mid uuid;
  nm text := left(trim(coalesce(p_name,'Khách')),60);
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

  -- One transaction at a time may join with this phone into this room.
  PERFORM pg_advisory_xact_lock(hashtextextended(c || ':' || rcode || ':' || ph, 0));

  SELECT r INTO roomj FROM public.peakzone_state s CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END) r
   WHERE upper(trim(s.court_code))=c AND upper(trim(r->>'code'))=rcode LIMIT 1;
  IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
  IF coalesce(roomj->'kicked'->>ph,'false')='true' THEN RETURN jsonb_build_object('status','kicked'); END IF;
  BEGIN slots:=greatest(1,least(200,coalesce(nullif(roomj->>'maxSlots','')::integer,20))); EXCEPTION WHEN others THEN slots:=20; END;

  -- A new login on another device replaces the older active lobby row for this phone.
  UPDATE public.pz_lobby_members
     SET left_at=now(), ready=false
   WHERE court_code=c AND room_code=rcode AND phone=ph
     AND left_at IS NULL AND session_id<>p_session_id;

  SELECT count(*) INTO used FROM public.pz_lobby_members
   WHERE court_code=c AND room_code=rcode AND left_at IS NULL
     AND last_seen>now()-interval '3 minutes' AND session_id<>p_session_id;
  IF used>=slots THEN RETURN jsonb_build_object('status','full'); END IF;

  tok:=encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO public.pz_lobby_members(session_id,court_code,room_code,phone,display_name,token_hash,ready,joined_at,last_seen,left_at)
  VALUES(p_session_id,c,rcode,ph,coalesce(nullif(nm,''),'Khách'),encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),false,now(),now(),NULL)
  ON CONFLICT(session_id) DO UPDATE SET court_code=EXCLUDED.court_code, room_code=EXCLUDED.room_code,
    phone=EXCLUDED.phone, display_name=EXCLUDED.display_name, token_hash=EXCLUDED.token_hash,
    ready=false, joined_at=now(), last_seen=now(), left_at=NULL
  RETURNING id INTO mid;
  RETURN jsonb_build_object('status','ok','token',tok,'id',mid,'ready',false);
END;
$f$;

REVOKE ALL ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
