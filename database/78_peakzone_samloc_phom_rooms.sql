-- SQL78: Mo rong phong cong khai PeakZone cho Sam loc + Phom (2-4 nguoi).
-- Dieu kien: SQL32 da duoc ap dung, Edge Function pz-board-move dang duoc su dung,
-- va SQL74 da thu hoi quyen start/submit truc tiep tu anon/authenticated.
-- Migration nay giu nguyen cac phong Co vua/Co tuong va du lieu cu.
BEGIN;

ALTER TABLE public.pz_board_rooms DROP CONSTRAINT IF EXISTS pz_board_rooms_game_type_check;
ALTER TABLE public.pz_board_rooms ADD CONSTRAINT pz_board_rooms_game_type_check
  CHECK (game_type IN ('chess','xiangqi','samloc','phom'));
ALTER TABLE public.pz_board_games DROP CONSTRAINT IF EXISTS pz_board_games_game_type_check;
ALTER TABLE public.pz_board_games ADD CONSTRAINT pz_board_games_game_type_check
  CHECK (game_type IN ('chess','xiangqi','samloc','phom'));
ALTER TABLE public.pz_board_room_members DROP CONSTRAINT IF EXISTS pz_board_room_members_seat_check;
ALTER TABLE public.pz_board_room_members ADD CONSTRAINT pz_board_room_members_seat_check
  CHECK (seat IS NULL OR seat IN ('white','black','p1','p2','p3','p4'));
ALTER TABLE public.pz_board_join_requests DROP CONSTRAINT IF EXISTS pz_board_join_requests_requested_seat_check;
ALTER TABLE public.pz_board_join_requests ADD CONSTRAINT pz_board_join_requests_requested_seat_check
  CHECK (requested_seat IN ('auto','white','black','p1','p2','p3','p4'));
ALTER TABLE public.pz_board_games DROP CONSTRAINT IF EXISTS pz_board_games_current_turn_check;
ALTER TABLE public.pz_board_games ADD CONSTRAINT pz_board_games_current_turn_check
  CHECK (current_turn IN ('w','b','p1','p2','p3','p4'));
ALTER TABLE public.pz_board_games DROP CONSTRAINT IF EXISTS pz_board_games_winner_check;
ALTER TABLE public.pz_board_games ADD CONSTRAINT pz_board_games_winner_check
  CHECK (winner IS NULL OR winner IN ('w','b','p1','p2','p3','p4'));

-- Room list: return only the current member's own hand for card games.
CREATE OR REPLACE FUNCTION public.pz_board_list_rooms(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE
  v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE;
  v_stale record; v_other_seat text; v_rooms jsonb;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token);
  IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;

  FOR v_stale IN SELECT m.id,m.room_id,m.seat FROM public.pz_board_room_members m
    JOIN public.pz_board_rooms r ON r.id=m.room_id
    WHERE r.court_code=v_actor.court_code AND m.left_at IS NULL
      AND (m.last_seen<now()-interval '90 seconds' OR NOT EXISTS(
        SELECT 1 FROM public.pz_lobby_members lm JOIN public.guest_sessions gs ON gs.id=lm.session_id
        WHERE lm.id=m.lobby_member_id AND lm.left_at IS NULL AND gs.status='active'
          AND gs.expires_at>now() AND gs.court_code=lm.court_code AND gs.room_code=lm.room_code))
    FOR UPDATE OF m
  LOOP
    IF v_stale.seat IS NOT NULL THEN
      SELECT m.seat INTO v_other_seat FROM public.pz_board_room_members m
       WHERE m.room_id=v_stale.room_id AND m.id<>v_stale.id AND m.left_at IS NULL AND m.seat IS NOT NULL
         AND m.last_seen>=now()-interval '90 seconds'
         AND EXISTS(SELECT 1 FROM public.pz_lobby_members lm JOIN public.guest_sessions gs ON gs.id=lm.session_id
           WHERE lm.id=m.lobby_member_id AND lm.left_at IS NULL AND gs.status='active' AND gs.expires_at>now()) LIMIT 1;
      UPDATE public.pz_board_games SET status='abandoned',
        winner=CASE WHEN v_other_seat='white' THEN 'w' WHEN v_other_seat='black' THEN 'b' ELSE NULL END,
        result_reason=CASE WHEN v_other_seat IS NULL THEN 'Ván dừng do người chơi mất kết nối' ELSE 'Đối thủ mất kết nối' END,
        updated_at=now() WHERE room_id=v_stale.room_id AND status='playing';
    END IF;
    UPDATE public.pz_board_room_members SET left_at=now(),seat=NULL,mic_enabled=false WHERE id=v_stale.id AND left_at IS NULL;
    UPDATE public.pz_board_join_requests SET status='cancelled',reviewed_at=now()
      WHERE room_id=v_stale.room_id AND lobby_member_id=(SELECT lobby_member_id FROM public.pz_board_room_members WHERE id=v_stale.id)
        AND status='pending';
  END LOOP;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'code',r.room_code,'name',r.room_name,'game_type',r.game_type,
    'created_by_name',r.created_by_name,'created_at',r.created_at,
    'members',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'member_id',m.lobby_member_id,'name',m.display_name,'seat',m.seat,
      'is_creator',m.is_creator,'mic_enabled',m.mic_enabled,'joined_at',m.joined_at,
      'online',true
    ) ORDER BY CASE m.seat WHEN 'white' THEN 1 WHEN 'black' THEN 2 WHEN 'p1' THEN 1 WHEN 'p2' THEN 2 WHEN 'p3' THEN 3 WHEN 'p4' THEN 4 ELSE 5 END,m.joined_at)
      FROM public.pz_board_room_members m WHERE m.room_id=r.id AND m.left_at IS NULL AND m.last_seen>=now()-interval '90 seconds'),'[]'::jsonb),
    'requests',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'id',q.id,'member_id',q.lobby_member_id,'name',q.requester_name,'requested_seat',q.requested_seat,'created_at',q.created_at
    ) ORDER BY q.created_at) FROM public.pz_board_join_requests q WHERE q.room_id=r.id AND q.status='pending'),'[]'::jsonb),
    'game',(SELECT jsonb_build_object(
      'game_type',g.game_type,
      'game_state',CASE WHEN g.game_type IN ('samloc','phom') THEN
        jsonb_set(
          jsonb_set(g.game_state,'{hands}',coalesce((
            SELECT jsonb_object_agg(k,CASE WHEN k=coalesce((SELECT mine.seat FROM public.pz_board_room_members mine
              WHERE mine.room_id=r.id AND mine.lobby_member_id=v_actor_id AND mine.left_at IS NULL LIMIT 1),'')
              THEN val ELSE '[]'::jsonb END)
            FROM jsonb_each(coalesce(g.game_state->'hands','{}'::jsonb)) h(k,val)
          ),'{}'::jsonb),true),
          '{stock}','[]'::jsonb,true
        )
        ELSE g.game_state END,
      'moves',g.moves,'status',g.status,'revision',g.revision,'current_turn',g.current_turn,
      'winner',g.winner,'result_reason',g.result_reason,'updated_at',g.updated_at)
      FROM public.pz_board_games g WHERE g.room_id=r.id)
  ) ORDER BY r.created_at DESC),'[]'::jsonb)
  INTO v_rooms FROM public.pz_board_rooms r WHERE r.court_code=v_actor.court_code AND r.status='open';
  RETURN jsonb_build_object('status','ok','member_id',v_actor.id,'court_code',v_actor.court_code,'rooms',v_rooms);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_create_room(
  p_token text,p_code text,p_name text,p_game_type text,p_initial_state jsonb
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_room_id uuid; v_code text; v_name text; v_len integer; v_card boolean;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  v_code:=upper(trim(coalesce(p_code,''))); v_name:=left(trim(coalesce(p_name,'')),60);
  IF v_code !~ '^[A-Z0-9][A-Z0-9_-]{2,15}$' OR length(v_name)<2 OR p_game_type IS NULL OR p_game_type NOT IN('chess','xiangqi','samloc','phom') THEN
    RETURN jsonb_build_object('status','invalid'); END IF;
  v_card:=p_game_type IN('samloc','phom');
  IF v_card THEN
    IF jsonb_typeof(p_initial_state) IS DISTINCT FROM 'object' OR length(p_initial_state::text)>50000 THEN
      RETURN jsonb_build_object('status','invalid_state'); END IF;
  ELSE
    v_len:=CASE WHEN p_game_type='chess' THEN 64 ELSE 90 END;
    IF CASE WHEN jsonb_typeof(p_initial_state->'position'->'b')='array'
         THEN jsonb_array_length(p_initial_state->'position'->'b')<>v_len ELSE true END
       OR length(p_initial_state::text)>50000 OR coalesce(p_initial_state->'position'->>'turn','') NOT IN ('w','b')
       THEN RETURN jsonb_build_object('status','invalid_state'); END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor.court_code||':board:'||v_code,0));
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor.court_code||':board-name:'||lower(v_name),0));
  IF EXISTS(SELECT 1 FROM public.pz_board_rooms WHERE court_code=v_actor.court_code AND room_code=v_code)
    THEN RETURN jsonb_build_object('status','code_taken'); END IF;
  IF EXISTS(SELECT 1 FROM public.pz_board_rooms WHERE court_code=v_actor.court_code AND lower(btrim(room_name))=lower(v_name) AND status='open')
    THEN RETURN jsonb_build_object('status','name_taken'); END IF;
  INSERT INTO public.pz_board_rooms(court_code,room_code,room_name,game_type,created_by_member_id,created_by_name)
    VALUES(v_actor.court_code,v_code,v_name,p_game_type,v_actor.id,v_actor.display_name) RETURNING id INTO v_room_id;
  INSERT INTO public.pz_board_room_members(room_id,lobby_member_id,display_name,seat,is_creator)
    VALUES(v_room_id,v_actor.id,v_actor.display_name,CASE WHEN v_card THEN 'p1' ELSE 'white' END,true);
  INSERT INTO public.pz_board_games(room_id,game_type,game_state,status,current_turn)
    VALUES(v_room_id,p_game_type,p_initial_state,'waiting',CASE WHEN v_card THEN 'p1' ELSE coalesce(p_initial_state->'position'->>'turn','w') END);
  RETURN jsonb_build_object('status','ok','room_id',v_room_id);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_request_seat(p_token text,p_room_id uuid,p_requested_seat text DEFAULT 'auto')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_room public.pz_board_rooms%ROWTYPE; v_room_member public.pz_board_room_members%ROWTYPE;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=p_room_id AND status='open';
  IF NOT FOUND OR v_room.court_code<>v_actor.court_code THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF p_requested_seat IS NULL OR p_requested_seat NOT IN('auto','white','black','p1','p2','p3','p4') THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF v_room.game_type IN('chess','xiangqi') AND p_requested_seat NOT IN('auto','white','black') THEN RETURN jsonb_build_object('status','invalid'); END IF;
  IF v_room.game_type IN('samloc','phom') AND p_requested_seat NOT IN('auto','p1','p2','p3','p4') THEN RETURN jsonb_build_object('status','invalid'); END IF;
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
  IF v_room.game_type IN('chess','xiangqi') THEN
    IF v_q.requested_seat IN('white','black') THEN v_seat:=v_q.requested_seat;
    ELSE
      SELECT x.seat INTO v_seat FROM (VALUES ('white',1),('black',2)) x(seat,n)
      WHERE NOT EXISTS(SELECT 1 FROM public.pz_board_room_members m WHERE m.room_id=v_q.room_id AND m.seat=x.seat AND m.left_at IS NULL)
      ORDER BY x.n LIMIT 1;
    END IF;
  ELSE
    IF v_q.requested_seat IN('p1','p2','p3','p4') THEN v_seat:=v_q.requested_seat;
    ELSE
      SELECT x.seat INTO v_seat FROM (VALUES ('p1',1),('p2',2),('p3',3),('p4',4)) x(seat,n)
      WHERE NOT EXISTS(SELECT 1 FROM public.pz_board_room_members m WHERE m.room_id=v_q.room_id AND m.seat=x.seat AND m.left_at IS NULL)
      ORDER BY x.n LIMIT 1;
    END IF;
  END IF;
  IF v_seat IS NULL OR EXISTS(SELECT 1 FROM public.pz_board_room_members WHERE room_id=v_q.room_id AND seat=v_seat AND left_at IS NULL)
    THEN RETURN jsonb_build_object('status','seat_taken'); END IF;
  SELECT m.id INTO v_member FROM public.pz_board_room_members m
   JOIN public.pz_lobby_members lm ON lm.id=m.lobby_member_id JOIN public.guest_sessions gs ON gs.id=lm.session_id
   WHERE m.room_id=v_q.room_id AND m.lobby_member_id=v_q.lobby_member_id AND m.left_at IS NULL
     AND lm.left_at IS NULL AND gs.status='active' AND gs.expires_at>now() FOR UPDATE OF m;
  IF v_member IS NULL THEN RETURN jsonb_build_object('status','member_left'); END IF;
  UPDATE public.pz_board_room_members SET seat=v_seat,last_seen=now() WHERE id=v_member;
  UPDATE public.pz_board_join_requests SET status='approved',reviewed_by=v_actor_id,reviewed_at=now() WHERE id=v_q.id;
  RETURN jsonb_build_object('status','ok','approved',true,'seat',v_seat);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_start_game(p_token text,p_room_id uuid,p_initial_state jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_room public.pz_board_rooms%ROWTYPE; v_count integer; v_len integer; v_turn text;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=p_room_id AND status='open' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','no_room'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL AND seat IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_player'); END IF;
  SELECT count(*) INTO v_count FROM public.pz_board_room_members m
    JOIN public.pz_lobby_members lm ON lm.id=m.lobby_member_id JOIN public.guest_sessions gs ON gs.id=lm.session_id
   WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.seat IS NOT NULL AND m.last_seen>now()-interval '90 seconds'
     AND lm.left_at IS NULL AND gs.status='active' AND gs.expires_at>now();
  IF v_room.game_type IN('samloc','phom') THEN
    v_turn:=coalesce(p_initial_state->>'turn','');
    IF v_count<2 OR v_count>4 OR jsonb_typeof(p_initial_state->'players') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_initial_state->'players')<>v_count
       OR jsonb_typeof(p_initial_state->'hands') IS DISTINCT FROM 'object'
       OR v_turn NOT IN('p1','p2','p3','p4')
       OR length(p_initial_state::text)>500000
       OR NOT EXISTS(SELECT 1 FROM public.pz_board_room_members WHERE room_id=p_room_id AND seat=v_turn AND left_at IS NULL)
       THEN RETURN jsonb_build_object('status','need_two_players'); END IF;
  ELSE
    v_len:=CASE WHEN v_room.game_type='chess' THEN 64 ELSE 90 END;
    v_turn:=coalesce(p_initial_state->'position'->>'turn','');
    IF v_count<>2 OR CASE WHEN jsonb_typeof(p_initial_state->'position'->'b')='array'
       THEN jsonb_array_length(p_initial_state->'position'->'b')<>v_len ELSE true END
       OR v_turn NOT IN('w','b') OR length(p_initial_state::text)>50000
       THEN RETURN jsonb_build_object('status','need_two_players'); END IF;
  END IF;
  INSERT INTO public.pz_board_games(room_id,game_type,game_state,moves,status,revision,current_turn,winner,result_reason,updated_at)
    VALUES(p_room_id,v_room.game_type,p_initial_state,'[]'::jsonb,'playing',1,v_turn,NULL,NULL,now())
  ON CONFLICT(room_id) DO UPDATE SET game_type=EXCLUDED.game_type,game_state=EXCLUDED.game_state,moves='[]'::jsonb,
    status='playing',revision=public.pz_board_games.revision+1,current_turn=EXCLUDED.current_turn,winner=NULL,result_reason=NULL,updated_at=now()
    WHERE public.pz_board_games.status IN('waiting','ended','abandoned');
  IF NOT FOUND THEN RETURN jsonb_build_object('status','already_playing'); END IF;
  RETURN jsonb_build_object('status','ok');
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_submit_move(p_token text,p_room_id uuid,p_expected_revision integer,p_next_state jsonb,p_move jsonb,p_result jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_g public.pz_board_games%ROWTYPE; v_next text; v_status text; v_winner text; v_board_len integer;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL AND seat IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_player'); END IF;
  SELECT * INTO v_g FROM public.pz_board_games WHERE room_id=p_room_id FOR UPDATE;
  IF NOT FOUND OR v_g.status<>'playing' THEN RETURN jsonb_build_object('status','not_playing'); END IF;
  IF v_g.revision IS DISTINCT FROM p_expected_revision THEN RETURN jsonb_build_object('status','conflict','revision',v_g.revision); END IF;
  IF v_g.game_type IN('samloc','phom') THEN
    IF v_m.seat NOT IN('p1','p2','p3','p4') OR v_m.seat<>v_g.current_turn THEN RETURN jsonb_build_object('status','not_turn'); END IF;
    v_next:=coalesce(p_next_state->>'turn','');
    IF jsonb_typeof(p_next_state->'hands') IS DISTINCT FROM 'object'
       OR jsonb_typeof(p_next_state->'players') IS DISTINCT FROM 'array'
       OR v_next NOT IN('p1','p2','p3','p4')
       OR NOT EXISTS(SELECT 1 FROM public.pz_board_room_members WHERE room_id=p_room_id AND seat=v_next AND left_at IS NULL)
       OR jsonb_typeof(p_move) IS DISTINCT FROM 'object' OR length(p_next_state::text)>500000
       THEN RETURN jsonb_build_object('status','invalid_state'); END IF;
  ELSE
    IF (v_m.seat='white' AND v_g.current_turn<>'w') OR (v_m.seat='black' AND v_g.current_turn<>'b') THEN RETURN jsonb_build_object('status','not_turn'); END IF;
    v_board_len:=CASE WHEN v_g.game_type='chess' THEN 64 ELSE 90 END;
    IF CASE WHEN jsonb_typeof(p_next_state->'position'->'b')='array'
         THEN jsonb_array_length(p_next_state->'position'->'b')<>v_board_len ELSE true END
       OR coalesce(p_next_state->'position'->>'turn','') NOT IN ('w','b')
       OR p_next_state->'position'->>'turn'=v_g.current_turn
       OR jsonb_typeof(p_move) IS DISTINCT FROM 'object' OR length(p_next_state::text)>500000
       THEN RETURN jsonb_build_object('status','invalid_state'); END IF;
    v_next:=p_next_state->'position'->>'turn';
  END IF;
  v_status:=CASE WHEN p_result IS NOT NULL AND jsonb_typeof(p_result)='object' THEN 'ended' ELSE 'playing' END;
  v_winner:=nullif(coalesce(p_result->>'winner',''),'');
  UPDATE public.pz_board_games SET game_state=p_next_state,moves=moves||jsonb_build_array(p_move),status=v_status,
    revision=revision+1,current_turn=v_next,winner=v_winner,
    result_reason=CASE WHEN v_status='ended' THEN left(coalesce(p_result->>'why','Ván đã kết thúc'),160) ELSE NULL END,updated_at=now()
    WHERE room_id=p_room_id;
  RETURN jsonb_build_object('status','ok','revision',v_g.revision+1);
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
  IF v_g.game_type IN('samloc','phom') THEN
    UPDATE public.pz_board_games SET status='ended',winner=NULL,result_reason='Người chơi xin dừng ván',revision=revision+1,updated_at=now() WHERE room_id=p_room_id;
  ELSE
    v_other:=CASE WHEN v_m.seat='white' THEN 'b' ELSE 'w' END;
    UPDATE public.pz_board_games SET status='ended',winner=v_other,result_reason='Đối thủ xin thua',revision=revision+1,updated_at=now() WHERE room_id=p_room_id;
  END IF;
  RETURN jsonb_build_object('status','ok');
END;$f$;

-- Giữ bảo mật: client không được ghi thẳng start/move; Edge Function dùng service_role.
REVOKE EXECUTE ON FUNCTION public.pz_board_start_game(text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE EXECUTE ON FUNCTION public.pz_board_submit_move(text,uuid,integer,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_start_game(text,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_board_submit_move(text,uuid,integer,jsonb,jsonb,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_board_actor(text) TO service_role;
GRANT SELECT ON public.pz_board_rooms,public.pz_board_games,public.pz_board_room_members TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_board_list_rooms(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_create_room(text,text,text,text,jsonb) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_request_seat(text,uuid,text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_review_request(text,uuid,boolean) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
