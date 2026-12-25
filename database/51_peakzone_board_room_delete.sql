-- PEAKZONE SQL51: owner-only deletion for public chess rooms.
-- Apply after SQL32. Keeps room visibility and gameplay rules unchanged.
BEGIN;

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
    'created_by_name',r.created_by_name,'created_at',r.created_at,'is_creator',(r.created_by_member_id=v_actor.id),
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

CREATE OR REPLACE FUNCTION public.pz_board_delete_room(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE
  v_actor_id uuid;
  v_actor public.pz_lobby_members%ROWTYPE;
  v_room public.pz_board_rooms%ROWTYPE;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token);
  IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  SELECT * INTO v_room FROM public.pz_board_rooms
    WHERE id=p_room_id AND court_code=v_actor.court_code AND status='open'
    FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF v_room.created_by_member_id<>v_actor.id THEN
    RETURN jsonb_build_object('status','forbidden');
  END IF;
  -- Related game state, requests and member rows are removed by ON DELETE CASCADE.
  DELETE FROM public.pz_board_rooms WHERE id=v_room.id;
  RETURN jsonb_build_object('status','ok','room_id',v_room.id);
END;$f$;

REVOKE ALL ON FUNCTION public.pz_board_list_rooms(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_delete_room(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_board_list_rooms(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_delete_room(text,uuid) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
