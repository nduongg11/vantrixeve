-- SQL32: Phòng cờ công khai độc lập với phòng xé vé.
-- Chạy SAU SQL26 + SQL31. Không thay đổi dữ liệu PEAKZONE hiện có.
BEGIN;

CREATE TABLE IF NOT EXISTS public.pz_board_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code text NOT NULL,
  room_code text NOT NULL,
  room_name text NOT NULL,
  game_type text NOT NULL CHECK (game_type IN ('chess','xiangqi')),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_by_member_id uuid NOT NULL REFERENCES public.pz_lobby_members(id),
  created_by_name text NOT NULL DEFAULT 'Khách',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (court_code, room_code)
);
CREATE INDEX IF NOT EXISTS idx_pz_board_rooms_public ON public.pz_board_rooms(court_code,status,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_board_room_active_name
  ON public.pz_board_rooms(court_code,lower(btrim(room_name))) WHERE status='open';

CREATE TABLE IF NOT EXISTS public.pz_board_room_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.pz_board_rooms(id) ON DELETE CASCADE,
  lobby_member_id uuid NOT NULL REFERENCES public.pz_lobby_members(id),
  display_name text NOT NULL DEFAULT 'Khách',
  seat text CHECK (seat IN ('white','black') OR seat IS NULL),
  is_creator boolean NOT NULL DEFAULT false,
  mic_enabled boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  left_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_board_room_active_member
  ON public.pz_board_room_members(room_id,lobby_member_id) WHERE left_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_board_room_active_seat
  ON public.pz_board_room_members(room_id,seat) WHERE left_at IS NULL AND seat IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_pz_board_room_members_presence
  ON public.pz_board_room_members(room_id,left_at,last_seen);

CREATE TABLE IF NOT EXISTS public.pz_board_join_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.pz_board_rooms(id) ON DELETE CASCADE,
  lobby_member_id uuid NOT NULL REFERENCES public.pz_lobby_members(id),
  requester_name text NOT NULL DEFAULT 'Khách',
  requested_seat text NOT NULL DEFAULT 'auto' CHECK (requested_seat IN ('auto','white','black')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  reviewed_by uuid REFERENCES public.pz_lobby_members(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_board_pending_request
  ON public.pz_board_join_requests(room_id,lobby_member_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS idx_pz_board_requests_room ON public.pz_board_join_requests(room_id,status,created_at);

CREATE TABLE IF NOT EXISTS public.pz_board_games (
  room_id uuid PRIMARY KEY REFERENCES public.pz_board_rooms(id) ON DELETE CASCADE,
  game_type text NOT NULL CHECK (game_type IN ('chess','xiangqi')),
  game_state jsonb NOT NULL,
  moves jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting','playing','ended','abandoned')),
  revision integer NOT NULL DEFAULT 0,
  current_turn text NOT NULL DEFAULT 'w' CHECK (current_turn IN ('w','b')),
  winner text CHECK (winner IN ('w','b') OR winner IS NULL),
  result_reason text,
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.pz_board_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_board_room_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_board_join_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_board_games ENABLE ROW LEVEL SECURITY;
-- Browser clients cannot query these tables directly. All reads and writes go
-- through token-validated SECURITY DEFINER RPCs, keeping other court codes private.
REVOKE ALL PRIVILEGES ON TABLE public.pz_board_rooms,public.pz_board_room_members,public.pz_board_join_requests,public.pz_board_games FROM PUBLIC,anon,authenticated;
DROP POLICY IF EXISTS pz_board_rooms_public_read ON public.pz_board_rooms;
DROP POLICY IF EXISTS pz_board_members_public_read ON public.pz_board_room_members;
DROP POLICY IF EXISTS pz_board_requests_public_read ON public.pz_board_join_requests;
DROP POLICY IF EXISTS pz_board_games_public_read ON public.pz_board_games;

-- Private helper: validate a current lobby member token and return its member UUID.
CREATE OR REPLACE FUNCTION public.pz_board_actor(p_token text)
RETURNS uuid LANGUAGE sql SECURITY DEFINER STABLE SET search_path TO 'public','extensions','pg_temp' AS $f$
  SELECT m.id
  FROM public.pz_lobby_members m
  JOIN public.guest_sessions g ON g.id=m.session_id
  WHERE m.token_hash=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex')
    AND m.left_at IS NULL AND m.last_seen>now()-interval '3 minutes'
    AND g.status='active' AND g.expires_at>now()
    AND g.court_code=m.court_code AND g.room_code=m.room_code
  LIMIT 1
$f$;
REVOKE ALL ON FUNCTION public.pz_board_actor(text) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pz_board_list_rooms(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE
  v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE;
  v_stale record; v_other_seat text; v_rooms jsonb;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token);
  IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;

  -- Release presence and seats after a tab/device disappears for 90 seconds.
  FOR v_stale IN SELECT m.id,m.room_id,m.seat FROM public.pz_board_room_members m
    JOIN public.pz_board_rooms r ON r.id=m.room_id
    WHERE r.court_code=v_actor.court_code AND m.left_at IS NULL
      AND (m.last_seen<now()-interval '90 seconds' OR NOT EXISTS(
        SELECT 1 FROM public.pz_lobby_members lm
        JOIN public.guest_sessions gs ON gs.id=lm.session_id
        WHERE lm.id=m.lobby_member_id AND lm.left_at IS NULL
          AND gs.status='active' AND gs.expires_at>now()
          AND gs.court_code=lm.court_code AND gs.room_code=lm.room_code
      ))
    FOR UPDATE OF m
  LOOP
    IF v_stale.seat IS NOT NULL THEN
      SELECT m.seat INTO v_other_seat FROM public.pz_board_room_members m
       WHERE m.room_id=v_stale.room_id AND m.id<>v_stale.id AND m.left_at IS NULL AND m.seat IS NOT NULL
         AND m.last_seen>=now()-interval '90 seconds'
         AND EXISTS(SELECT 1 FROM public.pz_lobby_members lm JOIN public.guest_sessions gs ON gs.id=lm.session_id
           WHERE lm.id=m.lobby_member_id AND lm.left_at IS NULL
             AND gs.status='active' AND gs.expires_at>now()) LIMIT 1;
      UPDATE public.pz_board_games SET status='abandoned',
        winner=CASE WHEN v_other_seat='white' THEN 'w' WHEN v_other_seat='black' THEN 'b' ELSE NULL END,
        result_reason=CASE WHEN v_other_seat IS NULL THEN 'Ván dừng do cả hai người chơi mất kết nối' ELSE 'Đối thủ mất kết nối' END,
        updated_at=now()
       WHERE room_id=v_stale.room_id AND status='playing';
    END IF;
    UPDATE public.pz_board_room_members SET left_at=now(),seat=NULL,mic_enabled=false
      WHERE id=v_stale.id AND left_at IS NULL;
    UPDATE public.pz_board_join_requests SET status='cancelled',reviewed_at=now()
      WHERE room_id=v_stale.room_id AND lobby_member_id=(SELECT lobby_member_id FROM public.pz_board_room_members WHERE id=v_stale.id)
        AND status='pending';
  END LOOP;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'code',r.room_code,'name',r.room_name,'game_type',r.game_type,
    'created_by_name',r.created_by_name,'created_at',r.created_at,
    'members',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'member_id',m.lobby_member_id,'name',m.display_name,'seat',m.seat,
      'is_creator',m.is_creator,'mic_enabled',m.mic_enabled,'joined_at',m.joined_at
    ) ORDER BY CASE m.seat WHEN 'white' THEN 1 WHEN 'black' THEN 2 ELSE 3 END,m.joined_at)
      FROM public.pz_board_room_members m WHERE m.room_id=r.id AND m.left_at IS NULL AND m.last_seen>=now()-interval '90 seconds'),'[]'::jsonb),
    'requests',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',q.id,'member_id',q.lobby_member_id,'name',q.requester_name,'requested_seat',q.requested_seat,'created_at',q.created_at
    ) ORDER BY q.created_at) FROM public.pz_board_join_requests q WHERE q.room_id=r.id AND q.status='pending'),'[]'::jsonb),
    'game',(SELECT jsonb_build_object('game_type',g.game_type,'game_state',g.game_state,'moves',g.moves,
      'status',g.status,'revision',g.revision,'current_turn',g.current_turn,'winner',g.winner,'result_reason',g.result_reason,'updated_at',g.updated_at)
      FROM public.pz_board_games g WHERE g.room_id=r.id)
  ) ORDER BY r.created_at DESC),'[]'::jsonb)
  INTO v_rooms FROM public.pz_board_rooms r WHERE r.court_code=v_actor.court_code AND r.status='open';
  RETURN jsonb_build_object('status','ok','member_id',v_actor.id,'court_code',v_actor.court_code,'rooms',v_rooms);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_create_room(
  p_token text,p_code text,p_name text,p_game_type text,p_initial_state jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_room_id uuid; v_code text; v_name text; v_len integer;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  v_code:=upper(trim(coalesce(p_code,''))); v_name:=left(trim(coalesce(p_name,'')),60);
  IF v_code !~ '^[A-Z0-9][A-Z0-9_-]{2,15}$' OR length(v_name)<2 OR (p_game_type IS NULL OR p_game_type NOT IN('chess','xiangqi')) THEN
    RETURN jsonb_build_object('status','invalid'); END IF;
  v_len:=CASE WHEN p_game_type='chess' THEN 64 ELSE 90 END;
  IF CASE WHEN jsonb_typeof(p_initial_state->'position'->'b')='array'
       THEN jsonb_array_length(p_initial_state->'position'->'b')<>v_len ELSE true END
     OR length(p_initial_state::text)>50000
     OR coalesce(p_initial_state->'position'->>'turn','') NOT IN ('w','b')
     THEN RETURN jsonb_build_object('status','invalid_state'); END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor.court_code||':board:'||v_code,0));
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor.court_code||':board-name:'||lower(v_name),0));
  IF EXISTS(SELECT 1 FROM public.pz_board_rooms WHERE court_code=v_actor.court_code AND room_code=v_code)
    THEN RETURN jsonb_build_object('status','code_taken'); END IF;
  IF EXISTS(SELECT 1 FROM public.pz_board_rooms WHERE court_code=v_actor.court_code AND lower(btrim(room_name))=lower(v_name) AND status='open')
    THEN RETURN jsonb_build_object('status','name_taken'); END IF;
  INSERT INTO public.pz_board_rooms(court_code,room_code,room_name,game_type,created_by_member_id,created_by_name)
    VALUES(v_actor.court_code,v_code,v_name,p_game_type,v_actor.id,v_actor.display_name) RETURNING id INTO v_room_id;
  INSERT INTO public.pz_board_room_members(room_id,lobby_member_id,display_name,seat,is_creator)
    VALUES(v_room_id,v_actor.id,v_actor.display_name,'white',true);
  INSERT INTO public.pz_board_games(room_id,game_type,game_state,status,current_turn)
    VALUES(v_room_id,p_game_type,p_initial_state,'waiting',coalesce(p_initial_state->'position'->>'turn','w'));
  RETURN jsonb_build_object('status','ok','room_id',v_room_id);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_join_room(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_room public.pz_board_rooms%ROWTYPE; v_member_id uuid;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=p_room_id AND status='open' FOR UPDATE;
  IF NOT FOUND OR v_room.court_code<>v_actor.court_code THEN RETURN jsonb_build_object('status','no_room'); END IF;
  SELECT id INTO v_member_id FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor.id AND left_at IS NULL FOR UPDATE;
  IF v_member_id IS NULL THEN
    INSERT INTO public.pz_board_room_members(room_id,lobby_member_id,display_name)
      VALUES(p_room_id,v_actor.id,v_actor.display_name) RETURNING id INTO v_member_id;
  ELSE
    UPDATE public.pz_board_room_members SET display_name=v_actor.display_name,last_seen=now() WHERE id=v_member_id;
  END IF;
  RETURN jsonb_build_object('status','ok','member_id',v_member_id);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_leave_room(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_game public.pz_board_games%ROWTYPE; v_other text;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','ok'); END IF;
  IF v_m.seat IS NOT NULL THEN
    SELECT m.seat INTO v_other FROM public.pz_board_room_members m
      JOIN public.pz_lobby_members lm ON lm.id=m.lobby_member_id
      JOIN public.guest_sessions gs ON gs.id=lm.session_id
     WHERE m.room_id=p_room_id AND m.lobby_member_id<>v_actor_id AND m.left_at IS NULL AND m.seat IS NOT NULL
       AND m.last_seen>=now()-interval '90 seconds' AND lm.left_at IS NULL
       AND gs.status='active' AND gs.expires_at>now() LIMIT 1;
    UPDATE public.pz_board_games SET status='abandoned',winner=CASE WHEN v_other='white' THEN 'w' WHEN v_other='black' THEN 'b' ELSE NULL END,
      result_reason=CASE WHEN v_other IS NULL THEN 'Người chơi rời phòng' ELSE 'Đối thủ rời phòng' END,updated_at=now()
      WHERE room_id=p_room_id AND status='playing';
  END IF;
  UPDATE public.pz_board_room_members SET left_at=now(),seat=NULL,mic_enabled=false WHERE id=v_m.id;
  UPDATE public.pz_board_join_requests SET status='cancelled',reviewed_at=now() WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND status='pending';
  RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_request_seat(p_token text,p_room_id uuid,p_requested_seat text DEFAULT 'auto')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_room_member public.pz_board_room_members%ROWTYPE;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  IF p_requested_seat NOT IN('auto','white','black') THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  SELECT * INTO v_room_member FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_joined'); END IF;
  IF v_room_member.seat IS NOT NULL THEN RETURN jsonb_build_object('status','already_player'); END IF;
  IF EXISTS(SELECT 1 FROM public.pz_board_join_requests WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND status='pending')
    THEN RETURN jsonb_build_object('status','already_pending'); END IF;
  INSERT INTO public.pz_board_join_requests(room_id,lobby_member_id,requester_name,requested_seat)
    VALUES(p_room_id,v_actor.id,v_actor.display_name,p_requested_seat);
  RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_review_request(p_token text,p_request_id uuid,p_approve boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_q public.pz_board_join_requests%ROWTYPE; v_room public.pz_board_rooms%ROWTYPE; v_reviewer public.pz_board_room_members%ROWTYPE; v_seat text; v_member uuid;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_q FROM public.pz_board_join_requests WHERE id=p_request_id AND status='pending' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','request_gone'); END IF;
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=v_q.room_id AND status='open' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','no_room'); END IF;
  SELECT * INTO v_reviewer FROM public.pz_board_room_members WHERE room_id=v_q.room_id AND lobby_member_id=v_actor_id AND left_at IS NULL;
  IF NOT FOUND OR (v_actor_id<>v_room.created_by_member_id AND v_reviewer.seat IS NULL) THEN RETURN jsonb_build_object('status','forbidden'); END IF;
  IF NOT p_approve THEN
    UPDATE public.pz_board_join_requests SET status='rejected',reviewed_by=v_actor_id,reviewed_at=now() WHERE id=v_q.id;
    RETURN jsonb_build_object('status','ok','approved',false);
  END IF;
  IF v_q.requested_seat IN('white','black') THEN v_seat:=v_q.requested_seat;
  ELSE
    SELECT x.seat INTO v_seat FROM (VALUES ('white',1),('black',2)) x(seat,n)
    WHERE NOT EXISTS(SELECT 1 FROM public.pz_board_room_members m WHERE m.room_id=v_q.room_id AND m.seat=x.seat AND m.left_at IS NULL)
    ORDER BY x.n LIMIT 1;
  END IF;
  IF v_seat IS NULL OR EXISTS(SELECT 1 FROM public.pz_board_room_members WHERE room_id=v_q.room_id AND seat=v_seat AND left_at IS NULL)
    THEN RETURN jsonb_build_object('status','seat_taken'); END IF;
  SELECT m.id INTO v_member FROM public.pz_board_room_members m
   JOIN public.pz_lobby_members lm ON lm.id=m.lobby_member_id
   JOIN public.guest_sessions gs ON gs.id=lm.session_id
   WHERE m.room_id=v_q.room_id AND m.lobby_member_id=v_q.lobby_member_id AND m.left_at IS NULL
     AND lm.left_at IS NULL AND gs.status='active' AND gs.expires_at>now()
   FOR UPDATE OF m;
  IF v_member IS NULL THEN RETURN jsonb_build_object('status','member_left'); END IF;
  UPDATE public.pz_board_room_members SET seat=v_seat,last_seen=now() WHERE id=v_member;
  UPDATE public.pz_board_join_requests SET status='approved',reviewed_by=v_actor_id,reviewed_at=now() WHERE id=v_q.id;
  RETURN jsonb_build_object('status','ok','approved',true,'seat',v_seat);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_heartbeat(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  UPDATE public.pz_board_room_members SET last_seen=now() WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_joined'); END IF;
  RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_set_mic(p_token text,p_room_id uuid,p_enabled boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  UPDATE public.pz_board_room_members SET mic_enabled=coalesce(p_enabled,false),last_seen=now()
    WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_joined'); END IF;
  RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_start_game(p_token text,p_room_id uuid,p_initial_state jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_room public.pz_board_rooms%ROWTYPE; v_count integer; v_len integer;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=p_room_id AND status='open' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','no_room'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL AND seat IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_player'); END IF;
  SELECT count(*) INTO v_count FROM public.pz_board_room_members m
    JOIN public.pz_lobby_members lm ON lm.id=m.lobby_member_id
    JOIN public.guest_sessions gs ON gs.id=lm.session_id
   WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.seat IS NOT NULL
     AND m.last_seen>now()-interval '90 seconds' AND lm.left_at IS NULL
     AND gs.status='active' AND gs.expires_at>now();
  v_len:=CASE WHEN v_room.game_type='chess' THEN 64 ELSE 90 END;
  IF v_count<2 OR CASE WHEN jsonb_typeof(p_initial_state->'position'->'b')='array'
       THEN jsonb_array_length(p_initial_state->'position'->'b')<>v_len ELSE true END
     OR coalesce(p_initial_state->'position'->>'turn','') NOT IN ('w','b')
     OR length(p_initial_state::text)>50000 THEN RETURN jsonb_build_object('status','need_two_players'); END IF;
  INSERT INTO public.pz_board_games(room_id,game_type,game_state,moves,status,revision,current_turn,winner,result_reason,updated_at)
    VALUES(p_room_id,v_room.game_type,p_initial_state,'[]'::jsonb,'playing',1,coalesce(p_initial_state->'position'->>'turn','w'),NULL,NULL,now())
  ON CONFLICT(room_id) DO UPDATE SET game_type=EXCLUDED.game_type,game_state=EXCLUDED.game_state,moves='[]'::jsonb,
    status='playing',revision=public.pz_board_games.revision+1,current_turn=EXCLUDED.current_turn,winner=NULL,result_reason=NULL,updated_at=now()
    WHERE public.pz_board_games.status IN('waiting','ended','abandoned');
  IF NOT FOUND THEN RETURN jsonb_build_object('status','already_playing'); END IF;
  RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_submit_move(p_token text,p_room_id uuid,p_expected_revision integer,p_next_state jsonb,p_move jsonb,p_result jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_g public.pz_board_games%ROWTYPE; v_next text; v_status text; v_winner text;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL AND seat IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_player'); END IF;
  SELECT * INTO v_g FROM public.pz_board_games WHERE room_id=p_room_id FOR UPDATE;
  IF NOT FOUND OR v_g.status<>'playing' THEN RETURN jsonb_build_object('status','not_playing'); END IF;
  IF v_g.revision IS DISTINCT FROM p_expected_revision THEN RETURN jsonb_build_object('status','conflict','revision',v_g.revision); END IF;
  IF (v_m.seat='white' AND v_g.current_turn<>'w') OR (v_m.seat='black' AND v_g.current_turn<>'b') THEN RETURN jsonb_build_object('status','not_turn'); END IF;
  IF CASE WHEN jsonb_typeof(p_next_state->'position'->'b')='array'
       THEN jsonb_array_length(p_next_state->'position'->'b')<>CASE WHEN v_g.game_type='chess' THEN 64 ELSE 90 END ELSE true END
     OR coalesce(p_next_state->'position'->>'turn','') NOT IN ('w','b')
     OR p_next_state->'position'->>'turn'=v_g.current_turn
     OR jsonb_typeof(p_move) IS DISTINCT FROM 'object'
     OR length(p_next_state::text)>500000 THEN RETURN jsonb_build_object('status','invalid_state'); END IF;
  v_next:=p_next_state->'position'->>'turn';
  v_status:=CASE WHEN p_result IS NOT NULL AND jsonb_typeof(p_result)='object' THEN 'ended' ELSE 'playing' END;
  v_winner:=nullif(coalesce(p_result->>'winner',''),'');
  UPDATE public.pz_board_games SET game_state=p_next_state,moves=moves||jsonb_build_array(p_move),status=v_status,
    revision=revision+1,current_turn=v_next,winner=v_winner,result_reason=CASE WHEN v_status='ended' THEN left(coalesce(p_result->>'why','Ván đã kết thúc'),160) ELSE NULL END,updated_at=now()
    WHERE room_id=p_room_id;
  RETURN jsonb_build_object('status','ok','revision',v_g.revision+1);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_claim_draw(p_token text,p_room_id uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_g public.pz_board_games%ROWTYPE; v_key text; v_count integer; v_half integer;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL AND seat IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_player'); END IF;
  SELECT * INTO v_g FROM public.pz_board_games WHERE room_id=p_room_id AND status='playing' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_playing'); END IF;
  IF (v_m.seat='white' AND v_g.current_turn<>'w') OR (v_m.seat='black' AND v_g.current_turn<>'b') THEN RETURN jsonb_build_object('status','not_turn'); END IF;
  v_half:=coalesce((v_g.game_state->'position'->>'half')::integer,0);
  v_key:=v_g.game_state->'positionHistory'->>-1;
  v_count:=coalesce((v_g.game_state->'positionCounts'->>v_key)::integer,0);
  IF NOT ((v_g.game_type='chess' AND p_reason='50moves' AND v_half>=100) OR (v_g.game_type='chess' AND p_reason='repetition' AND v_count>=3))
    THEN RETURN jsonb_build_object('status','not_claimable'); END IF;
  UPDATE public.pz_board_games SET status='ended',winner=NULL,result_reason=CASE WHEN p_reason='50moves' THEN 'Hòa theo luật 50 nước (được tuyên bố)' ELSE 'Hòa do lặp vị trí 3 lần (được tuyên bố)' END,revision=revision+1,updated_at=now()
    WHERE room_id=p_room_id;
  RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_resign(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_g public.pz_board_games%ROWTYPE; v_other text;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL AND seat IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_player'); END IF;
  SELECT * INTO v_g FROM public.pz_board_games WHERE room_id=p_room_id AND status='playing' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_playing'); END IF;
  v_other:=CASE WHEN v_m.seat='white' THEN 'b' ELSE 'w' END;
  UPDATE public.pz_board_games SET status='ended',winner=v_other,result_reason='Đối thủ xin thua',revision=revision+1,updated_at=now() WHERE room_id=p_room_id;
  RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_voice_auth(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_id uuid; v_m public.pz_lobby_members%ROWTYPE;
BEGIN
  v_id:=public.pz_board_actor(p_token); IF v_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_m FROM public.pz_lobby_members WHERE id=v_id;
  IF NOT EXISTS(SELECT 1 FROM public.pz_board_room_members
    WHERE room_id=p_room_id AND lobby_member_id=v_id AND left_at IS NULL AND last_seen>now()-interval '90 seconds')
    THEN RETURN jsonb_build_object('status','not_in_room'); END IF;
  RETURN jsonb_build_object('status','ok','member_id',v_m.id,'display_name',v_m.display_name,'court_code',v_m.court_code);
END;$f$;

-- No table-wide Postgres Changes publication: clients use refresh-only Broadcast and RPC reads.


REVOKE ALL ON FUNCTION public.pz_board_list_rooms(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_create_room(text,text,text,text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_join_room(text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_leave_room(text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_request_seat(text,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_review_request(text,uuid,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_heartbeat(text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_set_mic(text,uuid,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_start_game(text,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_submit_move(text,uuid,integer,jsonb,jsonb,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_claim_draw(text,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_resign(text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_voice_auth(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_board_list_rooms(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_create_room(text,text,text,text,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_join_room(text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_leave_room(text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_request_seat(text,uuid,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_review_request(text,uuid,boolean) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_heartbeat(text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_set_mic(text,uuid,boolean) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_start_game(text,uuid,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_submit_move(text,uuid,integer,jsonb,jsonb,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_claim_draw(text,uuid,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_resign(text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_voice_auth(text,uuid) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
