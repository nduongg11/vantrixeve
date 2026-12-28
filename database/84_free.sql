-- Chỉ áp dụng thủ công sau 78, 79 và 83. Sao lưu và đối soát trước khi chạy.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.pz_board_rooms,public.pz_board_room_members IN ACCESS EXCLUSIVE MODE;
DO $guard$
BEGIN
 IF EXISTS (SELECT FROM public.pz_board_room_members WHERE coin_escrow IS DISTINCT FROM 0)
 OR EXISTS (SELECT FROM public.pz_board_rooms WHERE status='open' AND coin_bet IS DISTINCT FROM 0)
 THEN RAISE EXCEPTION 'Còn phòng có cược hoặc số dư tạm giữ. Dừng để đối soát.'; END IF;
 IF to_regprocedure('public.pz_board_create_room(text,text,text,text,jsonb)') IS NULL
 THEN RAISE EXCEPTION 'Thiếu hàm tạo phòng miễn phí SQL78'; END IF;
END; $guard$;
REVOKE EXECUTE ON FUNCTION public.pz_board_coin_info(text),
 public.pz_board_coin_claim_daily(text),
 public.pz_board_create_room(text,text,text,text,jsonb,bigint)
 FROM PUBLIC,anon,authenticated;
ALTER TABLE public.pz_board_rooms ALTER COLUMN coin_bet SET DEFAULT 0;
ALTER TABLE public.pz_board_rooms DROP CONSTRAINT IF EXISTS vt_free_rooms;
ALTER TABLE public.pz_board_rooms ADD CONSTRAINT vt_free_rooms CHECK(coin_bet IS NOT DISTINCT FROM 0) NOT VALID;
ALTER TABLE public.pz_board_room_members DROP CONSTRAINT IF EXISTS vt_no_escrow;
ALTER TABLE public.pz_board_room_members ADD CONSTRAINT vt_no_escrow CHECK(coin_escrow IS NOT DISTINCT FROM 0);
CREATE OR REPLACE FUNCTION public.pz_board_settle_coin_pot(p_room_id uuid,p_result jsonb)
RETURNS jsonb LANGUAGE sql SET search_path='' AS $$ SELECT NULL::jsonb $$;
REVOKE EXECUTE ON FUNCTION public.pz_board_settle_coin_pot(uuid,jsonb) FROM PUBLIC,anon,authenticated;
-- Khôi phục truy vấn danh sách miễn phí từ SQL78, không truy cập ví.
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

COMMIT;
