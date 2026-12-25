-- PeakZone lobby RPCs. Apply after SQL21, SQL22, SQL23 and SQL25.
-- Guest creation of rooms is not supported: join only an existing owner-created room.
BEGIN;

CREATE TABLE IF NOT EXISTS public.pz_lobby_members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), session_id uuid NOT NULL UNIQUE,
 court_code text NOT NULL, room_code text NOT NULL, phone text NOT NULL,
 display_name text NOT NULL DEFAULT 'Khách', token_hash text NOT NULL UNIQUE,
 ready boolean NOT NULL DEFAULT false, joined_at timestamptz NOT NULL DEFAULT now(),
 last_seen timestamptz NOT NULL DEFAULT now(), left_at timestamptz
);
CREATE INDEX IF NOT EXISTS idx_pz_lobby_members_room_active ON public.pz_lobby_members(court_code,room_code,left_at,last_seen);
CREATE TABLE IF NOT EXISTS public.pz_room_events (
 id bigserial PRIMARY KEY, court_code text NOT NULL, room_code text NOT NULL,
 member_id uuid NOT NULL, event_type text NOT NULL CHECK(event_type IN ('chat','rtc')),
 payload jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_room_events_room_id ON public.pz_room_events(court_code,room_code,id);
ALTER TABLE public.pz_lobby_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_room_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.pz_lobby_members FROM PUBLIC,anon,authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.pz_room_events FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pz_lobby_join(p_court text,p_room text,p_phone text,p_name text,p_session_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
 c text:=upper(trim(coalesce(p_court,''))); rcode text:=upper(trim(coalesce(p_room,'')));
 ph text:=regexp_replace(coalesce(p_phone,''),'[^0-9]','','g'); gh public.guest_sessions%ROWTYPE;
 roomj jsonb; slots integer:=20; used integer; tok text; mid uuid; nm text:=left(trim(coalesce(p_name,'Khách')),60);
BEGIN
 IF c='' OR rcode='' OR length(ph)<9 OR length(ph)>15 OR p_session_id IS NULL THEN RETURN jsonb_build_object('status','bad_phone'); END IF;
 SELECT * INTO gh FROM public.guest_sessions WHERE id=p_session_id FOR UPDATE;
 IF NOT FOUND OR gh.status<>'active' OR gh.expires_at IS NULL OR gh.expires_at<=now()
    OR upper(trim(gh.court_code))<>c OR upper(trim(gh.room_code))<>rcode THEN RETURN jsonb_build_object('status','no_room'); END IF;
 IF gh.phone_hash IS NULL OR gh.phone_hash<>encode(extensions.digest(convert_to('peakzone:phone:'||ph,'UTF8'),'sha256'),'hex') THEN
   RETURN jsonb_build_object('status','bad_phone'); END IF;
 SELECT r INTO roomj FROM public.peakzone_state s CROSS JOIN LATERAL jsonb_array_elements(
   CASE WHEN jsonb_typeof(s.data->'rooms')='array' THEN s.data->'rooms' ELSE '[]'::jsonb END) r
  WHERE upper(trim(s.court_code))=c AND upper(trim(r->>'code'))=rcode LIMIT 1;
 IF roomj IS NULL THEN RETURN jsonb_build_object('status','no_room'); END IF;
 IF coalesce(roomj->>'locked','false')='true' THEN RETURN jsonb_build_object('status','locked'); END IF;
 IF coalesce(roomj->'kicked'->>ph,'false')='true' THEN RETURN jsonb_build_object('status','kicked'); END IF;
 BEGIN slots:=greatest(1,least(200,coalesce(nullif(roomj->>'maxSlots','')::integer,20))); EXCEPTION WHEN others THEN slots:=20; END;
 SELECT count(*) INTO used FROM public.pz_lobby_members WHERE court_code=c AND room_code=rcode AND left_at IS NULL
   AND last_seen>now()-interval '3 minutes' AND session_id<>p_session_id;
 IF used>=slots THEN RETURN jsonb_build_object('status','full'); END IF;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO public.pz_lobby_members(session_id,court_code,room_code,phone,display_name,token_hash,ready,joined_at,last_seen,left_at)
 VALUES(p_session_id,c,rcode,ph,coalesce(nullif(nm,''),'Khách'),encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),false,now(),now(),NULL)
 ON CONFLICT(session_id) DO UPDATE SET court_code=EXCLUDED.court_code,room_code=EXCLUDED.room_code,phone=EXCLUDED.phone,
 display_name=EXCLUDED.display_name,token_hash=EXCLUDED.token_hash,ready=false,joined_at=now(),last_seen=now(),left_at=NULL
 RETURNING id INTO mid;
 RETURN jsonb_build_object('status','ok','token',tok,'id',mid,'ready',false);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_lobby_list(p_court text,p_room text,p_token text DEFAULT NULL,p_owner text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE
  v_court text:=upper(trim(coalesce(p_court,'')));
  v_room text:=upper(trim(coalesce(p_room,'')));
  v_token_hash text;
  v_authorized boolean:=false;
  v_is_owner boolean:=false;
  v_rows jsonb;
BEGIN
  IF coalesce(p_token,'')<>'' THEN
    v_token_hash:=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex');
    SELECT EXISTS(
      SELECT 1 FROM public.pz_lobby_members AS member_row
      WHERE member_row.token_hash=v_token_hash
        AND member_row.court_code=v_court AND member_row.room_code=v_room
        AND member_row.left_at IS NULL
        AND member_row.last_seen>now()-interval '3 minutes'
        AND EXISTS(
          SELECT 1 FROM public.guest_sessions AS guest_session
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

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',member_row.id,
    'phone',CASE WHEN v_is_owner OR member_row.token_hash=v_token_hash THEN member_row.phone ELSE '' END,
    'name',member_row.display_name,
    'ready',member_row.ready,
    'online',member_row.last_seen>now()-interval '60 seconds'
  ) ORDER BY member_row.joined_at),'[]'::jsonb)
  INTO v_rows
  FROM public.pz_lobby_members AS member_row
  WHERE member_row.court_code=v_court AND member_row.room_code=v_room AND member_row.left_at IS NULL;

  RETURN v_rows;
END;
$f$;

REVOKE ALL ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_list(text,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_ping(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_leave(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_lobby_ready(text,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_send(text,text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_pull(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_join(text,text,text,text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_list(text,text,text,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ping(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_leave(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ready(text,boolean) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_send(text,text,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_pull(text,bigint) TO anon,authenticated;
COMMIT;
