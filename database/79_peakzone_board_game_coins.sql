-- SQL79: Xu ao, cuoc phong va thanh toan pot nguyen tu cho cac phong PeakZone.
-- Chay SAU SQL78. Khong lien quan xu/so du tai chinh cua san va khong co nap/rut tien that.
BEGIN;

ALTER TABLE public.pz_board_rooms
  ADD COLUMN IF NOT EXISTS coin_bet bigint NOT NULL DEFAULT 0;
ALTER TABLE public.pz_board_rooms DROP CONSTRAINT IF EXISTS pz_board_rooms_coin_bet_check;
ALTER TABLE public.pz_board_rooms ADD CONSTRAINT pz_board_rooms_coin_bet_check
  CHECK (coin_bet BETWEEN 0 AND 1000000);
ALTER TABLE public.pz_board_room_members
  ADD COLUMN IF NOT EXISTS coin_escrow bigint NOT NULL DEFAULT 0;
ALTER TABLE public.pz_board_games
  ADD COLUMN IF NOT EXISTS coin_settlement jsonb;

CREATE TABLE IF NOT EXISTS public.pz_board_coin_wallets (
  member_id uuid PRIMARY KEY REFERENCES public.pz_lobby_members(id) ON DELETE CASCADE,
  court_code text NOT NULL,
  balance bigint NOT NULL DEFAULT 1000 CHECK (balance >= 0),
  last_daily_bonus date,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_board_coin_wallets_court ON public.pz_board_coin_wallets(court_code,balance DESC);

CREATE TABLE IF NOT EXISTS public.pz_board_coin_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.pz_lobby_members(id) ON DELETE CASCADE,
  room_id uuid REFERENCES public.pz_board_rooms(id) ON DELETE SET NULL,
  amount bigint NOT NULL CHECK (amount <> 0),
  balance_after bigint NOT NULL CHECK (balance_after >= 0),
  reason text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_board_coin_ledger_member ON public.pz_board_coin_ledger(member_id,created_at DESC);
ALTER TABLE public.pz_board_coin_wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_board_coin_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.pz_board_coin_wallets,public.pz_board_coin_ledger FROM PUBLIC,anon,authenticated;

-- Internal settlement helper. A draw refunds each player's own ante; otherwise winners split the pot.
CREATE OR REPLACE FUNCTION public.pz_board_settle_coin_pot(p_room_id uuid,p_result jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE
  v_pot bigint; v_winners text[] := ARRAY[]::text[]; v_raw text; v_count integer;
  v_share bigint; v_remainder bigint; v_i integer := 0; v_m record; v_payout bigint;
  v_balance bigint; v_payouts jsonb := '[]'::jsonb; v_settlement jsonb;
BEGIN
  SELECT coalesce(sum(coin_escrow),0) INTO v_pot
    FROM public.pz_board_room_members WHERE room_id=p_room_id AND left_at IS NULL;
  IF v_pot<=0 THEN RETURN jsonb_build_object('pot',0,'winners',jsonb_build_array(),'payouts',jsonb_build_array()); END IF;

  IF jsonb_typeof(p_result->'winners')='array' THEN
    SELECT coalesce(array_agg(DISTINCT x),'{}'::text[]) INTO v_winners
      FROM jsonb_array_elements_text(p_result->'winners') AS t(x);
  ELSE
    v_raw:=nullif(p_result->>'winner','');
    IF v_raw='w' THEN v_raw:='white'; ELSIF v_raw='b' THEN v_raw:='black'; END IF;
    IF v_raw IS NOT NULL THEN v_winners:=ARRAY[v_raw]; END IF;
  END IF;

  SELECT coalesce(array_agg(DISTINCT m.seat ORDER BY m.seat),'{}'::text[]) INTO v_winners
    FROM public.pz_board_room_members m
    WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.coin_escrow>0 AND m.seat=ANY(v_winners);
  v_count:=coalesce(array_length(v_winners,1),0);
  IF v_count>0 THEN
    v_share:=v_pot/v_count; v_remainder:=v_pot%v_count;
  ELSE
    v_share:=0; v_remainder:=0;
  END IF;

  FOR v_m IN
    SELECT m.lobby_member_id,m.seat,m.display_name,m.coin_escrow,w.court_code
      FROM public.pz_board_room_members m
      JOIN public.pz_lobby_members lm ON lm.id=m.lobby_member_id
      JOIN public.pz_board_coin_wallets w ON w.member_id=m.lobby_member_id
     WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.coin_escrow>0
     ORDER BY m.seat,m.lobby_member_id
     FOR UPDATE OF w,m
  LOOP
    IF v_count=0 THEN
      v_payout:=v_m.coin_escrow;
    ELSIF v_m.seat=ANY(v_winners) THEN
      v_i:=v_i+1; v_payout:=v_share+CASE WHEN v_i<=v_remainder THEN 1 ELSE 0 END;
    ELSE
      v_payout:=0;
    END IF;
    IF v_payout>0 THEN
      UPDATE public.pz_board_coin_wallets SET balance=balance+v_payout,updated_at=now()
       WHERE member_id=v_m.lobby_member_id RETURNING balance INTO v_balance;
      INSERT INTO public.pz_board_coin_ledger(member_id,room_id,amount,balance_after,reason,details)
       VALUES(v_m.lobby_member_id,p_room_id,v_payout,v_balance,
         CASE WHEN v_count=0 THEN 'draw_refund' ELSE 'game_payout' END,
         jsonb_build_object('seat',v_m.seat,'stake',v_m.coin_escrow,'winners',to_jsonb(v_winners)));
    END IF;
    v_payouts:=v_payouts||jsonb_build_array(jsonb_build_object('seat',v_m.seat,'name',v_m.display_name,'stake',v_m.coin_escrow,'payout',v_payout));
  END LOOP;
  UPDATE public.pz_board_room_members SET coin_escrow=0 WHERE room_id=p_room_id AND coin_escrow>0;
  v_settlement:=jsonb_build_object('pot',v_pot,'winners',to_jsonb(v_winners),'draw',v_count=0,'payouts',v_payouts,'settled_at',now());
  UPDATE public.pz_board_games SET coin_settlement=v_settlement,updated_at=now() WHERE room_id=p_room_id;
  RETURN v_settlement;
END;$f$;
REVOKE ALL ON FUNCTION public.pz_board_settle_coin_pot(uuid,jsonb) FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION public.pz_board_coin_info(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor public.pz_lobby_members%ROWTYPE; v_balance bigint; v_last date;
BEGIN
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=public.pz_board_actor(p_token);
  IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  INSERT INTO public.pz_board_coin_wallets(member_id,court_code) VALUES(v_actor.id,v_actor.court_code)
    ON CONFLICT(member_id) DO NOTHING;
  SELECT balance,last_daily_bonus INTO v_balance,v_last FROM public.pz_board_coin_wallets WHERE member_id=v_actor.id;
  RETURN jsonb_build_object('status','ok','balance',v_balance,'daily_bonus',100,'daily_bonus_available',v_last IS DISTINCT FROM (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_coin_claim_daily(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor public.pz_lobby_members%ROWTYPE; v_balance bigint;
BEGIN
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=public.pz_board_actor(p_token);
  IF NOT FOUND THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  INSERT INTO public.pz_board_coin_wallets(member_id,court_code) VALUES(v_actor.id,v_actor.court_code)
    ON CONFLICT(member_id) DO NOTHING;
  UPDATE public.pz_board_coin_wallets SET balance=balance+100,last_daily_bonus=(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date,updated_at=now()
   WHERE member_id=v_actor.id AND last_daily_bonus IS DISTINCT FROM (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
   RETURNING balance INTO v_balance;
  IF NOT FOUND THEN
    SELECT balance INTO v_balance FROM public.pz_board_coin_wallets WHERE member_id=v_actor.id;
    RETURN jsonb_build_object('status','daily_already_claimed','balance',v_balance);
  END IF;
  INSERT INTO public.pz_board_coin_ledger(member_id,amount,balance_after,reason,details)
   VALUES(v_actor.id,100,v_balance,'daily_bonus',jsonb_build_object('date',(now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date));
  RETURN jsonb_build_object('status','ok','balance',v_balance,'claimed',100);
END;$f$;

-- Six-argument overload used by the updated UI; the older five-argument RPC remains free-play compatible.
CREATE OR REPLACE FUNCTION public.pz_board_create_room(
  p_token text,p_code text,p_name text,p_game_type text,p_initial_state jsonb,p_coin_bet bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_room_id uuid; v_code text; v_name text; v_len integer; v_card boolean;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  v_code:=upper(trim(coalesce(p_code,''))); v_name:=left(trim(coalesce(p_name,'')),60);
  IF v_code !~ '^[A-Z0-9][A-Z0-9_-]{2,15}$' OR length(v_name)<2 OR p_game_type IS NULL
    OR p_game_type NOT IN('chess','xiangqi','samloc','phom') OR p_coin_bet IS NULL OR p_coin_bet NOT BETWEEN 0 AND 1000000 THEN
    RETURN jsonb_build_object('status','invalid'); END IF;
  v_card:=p_game_type IN('samloc','phom');
  IF v_card THEN
    IF jsonb_typeof(p_initial_state) IS DISTINCT FROM 'object' OR length(p_initial_state::text)>50000 THEN RETURN jsonb_build_object('status','invalid_state'); END IF;
  ELSE
    v_len:=CASE WHEN p_game_type='chess' THEN 64 ELSE 90 END;
    IF CASE WHEN jsonb_typeof(p_initial_state->'position'->'b')='array' THEN jsonb_array_length(p_initial_state->'position'->'b')<>v_len ELSE true END
      OR length(p_initial_state::text)>50000 OR coalesce(p_initial_state->'position'->>'turn','') NOT IN ('w','b') THEN
      RETURN jsonb_build_object('status','invalid_state'); END IF;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor.court_code||':board:'||v_code,0));
  PERFORM pg_advisory_xact_lock(hashtextextended(v_actor.court_code||':board-name:'||lower(v_name),0));
  IF EXISTS(SELECT 1 FROM public.pz_board_rooms WHERE court_code=v_actor.court_code AND room_code=v_code) THEN RETURN jsonb_build_object('status','code_taken'); END IF;
  IF EXISTS(SELECT 1 FROM public.pz_board_rooms WHERE court_code=v_actor.court_code AND lower(btrim(room_name))=lower(v_name) AND status='open') THEN RETURN jsonb_build_object('status','name_taken'); END IF;
  INSERT INTO public.pz_board_rooms(court_code,room_code,room_name,game_type,created_by_member_id,created_by_name,coin_bet)
    VALUES(v_actor.court_code,v_code,v_name,p_game_type,v_actor.id,v_actor.display_name,p_coin_bet) RETURNING id INTO v_room_id;
  INSERT INTO public.pz_board_room_members(room_id,lobby_member_id,display_name,seat,is_creator)
    VALUES(v_room_id,v_actor.id,v_actor.display_name,CASE WHEN v_card THEN 'p1' ELSE 'white' END,true);
  INSERT INTO public.pz_board_games(room_id,game_type,game_state,status,current_turn)
    VALUES(v_room_id,p_game_type,p_initial_state,'waiting',CASE WHEN v_card THEN 'p1' ELSE coalesce(p_initial_state->'position'->>'turn','w') END);
  RETURN jsonb_build_object('status','ok','room_id',v_room_id,'coin_bet',p_coin_bet);
END;$f$;

-- Prevent joining a new playing seat while a round is in progress.
CREATE OR REPLACE FUNCTION public.pz_board_request_seat(p_token text,p_room_id uuid,p_requested_seat text DEFAULT 'auto')
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_room public.pz_board_rooms%ROWTYPE; v_room_member public.pz_board_room_members%ROWTYPE;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=p_room_id AND status='open';
  IF NOT FOUND OR v_room.court_code<>v_actor.court_code THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF EXISTS(SELECT 1 FROM public.pz_board_games WHERE room_id=p_room_id AND status='playing') THEN RETURN jsonb_build_object('status','game_in_progress'); END IF;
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
  IF p_approve AND EXISTS(SELECT 1 FROM public.pz_board_games WHERE room_id=v_q.room_id AND status='playing') THEN RETURN jsonb_build_object('status','game_in_progress'); END IF;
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


-- Leaving a live room is treated as resignation so no player's escrow is stranded.
CREATE OR REPLACE FUNCTION public.pz_board_leave_room(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE
  v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_g public.pz_board_games%ROWTYPE;
  v_room public.pz_board_rooms%ROWTYPE; v_other_seats text[]; v_other text; v_result jsonb;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token);
  IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  -- Lock the room before membership rows, matching start/delete lock order.
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=p_room_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','no_room'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members
   WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','ok'); END IF;

  IF v_m.seat IS NOT NULL THEN
    SELECT * INTO v_g FROM public.pz_board_games WHERE room_id=p_room_id AND status='playing' FOR UPDATE;
    IF FOUND THEN
      SELECT coalesce(array_agg(m.seat ORDER BY m.seat),'{}'::text[]) INTO v_other_seats
        FROM public.pz_board_room_members m
       WHERE m.room_id=p_room_id AND m.lobby_member_id<>v_actor_id AND m.left_at IS NULL AND m.seat IS NOT NULL
         AND m.last_seen>=now()-interval '90 seconds'
         AND EXISTS(SELECT 1 FROM public.pz_lobby_members lm JOIN public.guest_sessions gs ON gs.id=lm.session_id
           WHERE lm.id=m.lobby_member_id AND lm.left_at IS NULL AND gs.status='active' AND gs.expires_at>now());
      v_other:=v_other_seats[1];
      IF v_g.game_type IN('samloc','phom') THEN
        v_result:=jsonb_build_object('winner',coalesce(v_other,''),'winners',to_jsonb(v_other_seats),'why','Người chơi rời phòng');
        UPDATE public.pz_board_games SET status='abandoned',winner=v_other,result_reason='Người chơi rời phòng',revision=revision+1,updated_at=now() WHERE room_id=p_room_id;
      ELSE
        v_result:=jsonb_build_object('winner',CASE WHEN v_other='white' THEN 'w' WHEN v_other='black' THEN 'b' ELSE '' END,'why','Người chơi rời phòng');
        UPDATE public.pz_board_games SET status='abandoned',winner=CASE WHEN v_other='white' THEN 'w' WHEN v_other='black' THEN 'b' ELSE NULL END,
          result_reason='Người chơi rời phòng',revision=revision+1,updated_at=now() WHERE room_id=p_room_id;
      END IF;
      IF v_other IS NULL THEN v_result:=jsonb_build_object('winners','[]'::jsonb,'why','Không còn đối thủ trực tuyến'); END IF;
      PERFORM public.pz_board_settle_coin_pot(p_room_id,v_result);
    END IF;
  END IF;
  UPDATE public.pz_board_room_members SET left_at=now(),seat=NULL,mic_enabled=false WHERE id=v_m.id;
  UPDATE public.pz_board_join_requests SET status='cancelled',reviewed_at=now()
   WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND status='pending';
  RETURN jsonb_build_object('status','ok');
END;$f$;

-- Replace start to reserve each ante atomically before the server deals the cards / starts the board.
CREATE OR REPLACE FUNCTION public.pz_board_start_game(p_token text,p_room_id uuid,p_initial_state jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE
  v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_room public.pz_board_rooms%ROWTYPE;
  v_count integer; v_len integer; v_turn text; v_seats text[]; v_player record; v_player_info jsonb; v_balance bigint; v_existing_status text;
  v_initial_result jsonb; v_status text; v_winner text; v_reason text;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=p_room_id AND status='open' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','no_room'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL AND seat IS NOT NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_player'); END IF;
  SELECT status INTO v_existing_status FROM public.pz_board_games WHERE room_id=p_room_id FOR UPDATE;
  IF v_existing_status='playing' THEN RETURN jsonb_build_object('status','already_playing'); END IF;
  SELECT count(*) INTO v_count FROM public.pz_board_room_members m
    JOIN public.pz_lobby_members lm ON lm.id=m.lobby_member_id JOIN public.guest_sessions gs ON gs.id=lm.session_id
   WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.seat IS NOT NULL AND m.last_seen>now()-interval '90 seconds'
     AND lm.left_at IS NULL AND gs.status='active' AND gs.expires_at>now();
  IF v_room.game_type IN('samloc','phom') THEN
    v_turn:=coalesce(p_initial_state->>'turn','');
    IF v_count<2 OR v_count>4 OR jsonb_typeof(p_initial_state->'players') IS DISTINCT FROM 'array'
       OR jsonb_array_length(p_initial_state->'players')<>v_count OR jsonb_typeof(p_initial_state->'hands') IS DISTINCT FROM 'object'
       OR v_turn NOT IN('p1','p2','p3','p4') OR length(p_initial_state::text)>500000
       OR NOT EXISTS(SELECT 1 FROM public.pz_board_room_members WHERE room_id=p_room_id AND seat=v_turn AND left_at IS NULL)
       THEN RETURN jsonb_build_object('status','need_two_players'); END IF;
    SELECT array_agg(x ORDER BY ord) INTO v_seats FROM jsonb_array_elements_text(p_initial_state->'players') WITH ORDINALITY p(x,ord);
  ELSE
    v_len:=CASE WHEN v_room.game_type='chess' THEN 64 ELSE 90 END;
    v_turn:=coalesce(p_initial_state->'position'->>'turn','');
    IF v_count<>2 OR CASE WHEN jsonb_typeof(p_initial_state->'position'->'b')='array' THEN jsonb_array_length(p_initial_state->'position'->'b')<>v_len ELSE true END
       OR v_turn NOT IN('w','b') OR length(p_initial_state::text)>50000 THEN RETURN jsonb_build_object('status','need_two_players'); END IF;
    v_seats:=ARRAY['white','black'];
  END IF;
  IF v_room.coin_bet>0 THEN
    INSERT INTO public.pz_board_coin_wallets(member_id,court_code)
      SELECT m.lobby_member_id,lm.court_code FROM public.pz_board_room_members m
      JOIN public.pz_lobby_members lm ON lm.id=m.lobby_member_id
      WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.seat=ANY(v_seats)
      ON CONFLICT(member_id) DO NOTHING;
    PERFORM 1 FROM public.pz_board_coin_wallets w
      JOIN public.pz_board_room_members m ON m.lobby_member_id=w.member_id
     WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.seat=ANY(v_seats)
     ORDER BY w.member_id FOR UPDATE OF w;
    SELECT jsonb_build_object('seat',m.seat,'name',m.display_name,'balance',w.balance) INTO v_player_info
      FROM public.pz_board_room_members m JOIN public.pz_board_coin_wallets w ON w.member_id=m.lobby_member_id
     WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.seat=ANY(v_seats) AND w.balance<v_room.coin_bet LIMIT 1;
    IF v_player_info IS NOT NULL THEN RETURN jsonb_build_object('status','insufficient_coins','player',v_player_info); END IF;
    FOR v_player IN
      SELECT m.lobby_member_id,m.seat,w.balance FROM public.pz_board_room_members m
      JOIN public.pz_board_coin_wallets w ON w.member_id=m.lobby_member_id
      WHERE m.room_id=p_room_id AND m.left_at IS NULL AND m.seat=ANY(v_seats) ORDER BY m.seat
    LOOP
      UPDATE public.pz_board_coin_wallets SET balance=balance-v_room.coin_bet,updated_at=now()
       WHERE member_id=v_player.lobby_member_id RETURNING balance INTO v_balance;
      INSERT INTO public.pz_board_coin_ledger(member_id,room_id,amount,balance_after,reason,details)
       VALUES(v_player.lobby_member_id,p_room_id,-v_room.coin_bet,v_balance,'room_ante',jsonb_build_object('seat',v_player.seat,'ante',v_room.coin_bet));
      UPDATE public.pz_board_room_members SET coin_escrow=v_room.coin_bet
       WHERE room_id=p_room_id AND lobby_member_id=v_player.lobby_member_id;
    END LOOP;
  END IF;
  v_initial_result:=CASE WHEN jsonb_typeof(p_initial_state->'result')='object' THEN p_initial_state->'result' ELSE NULL END;
  v_status:=CASE WHEN v_initial_result IS NULL THEN 'playing' ELSE 'ended' END;
  v_winner:=nullif(coalesce(v_initial_result->>'winner',''),'');
  v_reason:=nullif(v_initial_result->>'why','');
  INSERT INTO public.pz_board_games(room_id,game_type,game_state,moves,status,revision,current_turn,winner,result_reason,coin_settlement,updated_at)
    VALUES(p_room_id,v_room.game_type,p_initial_state,'[]'::jsonb,v_status,1,v_turn,v_winner,v_reason,NULL,now())
  ON CONFLICT(room_id) DO UPDATE SET game_type=EXCLUDED.game_type,game_state=EXCLUDED.game_state,moves='[]'::jsonb,
    status=EXCLUDED.status,revision=public.pz_board_games.revision+1,current_turn=EXCLUDED.current_turn,winner=EXCLUDED.winner,
    result_reason=EXCLUDED.result_reason,coin_settlement=NULL,updated_at=now()
    WHERE public.pz_board_games.status IN('waiting','ended','abandoned');
  IF NOT FOUND THEN RETURN jsonb_build_object('status','already_playing'); END IF;
  IF v_initial_result IS NOT NULL AND v_room.coin_bet>0 THEN PERFORM public.pz_board_settle_coin_pot(p_room_id,v_initial_result); END IF;
  RETURN jsonb_build_object('status','ok','ended',v_initial_result IS NOT NULL);
END;$f$;

-- Room listing returns wallet metadata and masks every other player's cards while a hand is active.
CREATE OR REPLACE FUNCTION public.pz_board_list_rooms(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_stale record; v_other_seat text; v_other_seats text[]; v_stale_game_type text; v_settle_result jsonb; v_rooms jsonb; v_balance bigint; v_last date;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token);
  IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  INSERT INTO public.pz_board_coin_wallets(member_id,court_code) VALUES(v_actor.id,v_actor.court_code) ON CONFLICT(member_id) DO NOTHING;
  SELECT balance,last_daily_bonus INTO v_balance,v_last FROM public.pz_board_coin_wallets WHERE member_id=v_actor.id;

  FOR v_stale IN SELECT m.id,m.room_id,m.seat FROM public.pz_board_room_members m JOIN public.pz_board_rooms r ON r.id=m.room_id
    WHERE r.court_code=v_actor.court_code AND m.left_at IS NULL
      AND (m.last_seen<now()-interval '90 seconds' OR NOT EXISTS(
        SELECT 1 FROM public.pz_lobby_members lm JOIN public.guest_sessions gs ON gs.id=lm.session_id
        WHERE lm.id=m.lobby_member_id AND lm.left_at IS NULL AND gs.status='active' AND gs.expires_at>now()
          AND gs.court_code=lm.court_code AND gs.room_code=lm.room_code))
    FOR UPDATE OF m
  LOOP
    IF v_stale.seat IS NOT NULL THEN
      SELECT game_type INTO v_stale_game_type FROM public.pz_board_rooms WHERE id=v_stale.room_id;
      SELECT coalesce(array_agg(m.seat ORDER BY m.seat),'{}'::text[]) INTO v_other_seats
        FROM public.pz_board_room_members m
       WHERE m.room_id=v_stale.room_id AND m.id<>v_stale.id AND m.left_at IS NULL AND m.seat IS NOT NULL
         AND m.last_seen>=now()-interval '90 seconds'
         AND EXISTS(SELECT 1 FROM public.pz_lobby_members lm JOIN public.guest_sessions gs ON gs.id=lm.session_id
           WHERE lm.id=m.lobby_member_id AND lm.left_at IS NULL AND gs.status='active' AND gs.expires_at>now());
      v_other_seat:=v_other_seats[1];
      IF v_stale_game_type IN('samloc','phom') THEN
        v_settle_result:=jsonb_build_object('winner',coalesce(v_other_seat,''),'winners',to_jsonb(v_other_seats));
      ELSE
        v_settle_result:=jsonb_build_object('winner',CASE WHEN v_other_seat='white' THEN 'w' WHEN v_other_seat='black' THEN 'b' ELSE coalesce(v_other_seat,'') END);
      END IF;
      UPDATE public.pz_board_games SET status='abandoned',
        winner=CASE WHEN v_stale_game_type IN('chess','xiangqi') THEN CASE WHEN v_other_seat='white' THEN 'w' WHEN v_other_seat='black' THEN 'b' ELSE NULL END ELSE v_other_seat END,
        result_reason=CASE WHEN v_other_seat IS NULL THEN 'Ván dừng do người chơi mất kết nối' ELSE 'Đối thủ mất kết nối' END,
        revision=revision+1,updated_at=now() WHERE room_id=v_stale.room_id AND status='playing';
      IF v_other_seat IS NULL THEN v_settle_result:=jsonb_build_object('winners','[]'::jsonb,'why','Không còn người chơi trực tuyến'); END IF;
      PERFORM public.pz_board_settle_coin_pot(v_stale.room_id,v_settle_result);
    END IF;
    UPDATE public.pz_board_room_members SET left_at=now(),seat=NULL,mic_enabled=false WHERE id=v_stale.id AND left_at IS NULL;
    UPDATE public.pz_board_join_requests SET status='cancelled',reviewed_at=now()
      WHERE room_id=v_stale.room_id AND lobby_member_id=(SELECT lobby_member_id FROM public.pz_board_room_members WHERE id=v_stale.id) AND status='pending';
  END LOOP;

  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id',r.id,'code',r.room_code,'name',r.room_name,'game_type',r.game_type,'coin_bet',r.coin_bet,
    'is_creator',(r.created_by_member_id=v_actor.id),
    'created_by_name',r.created_by_name,'created_at',r.created_at,
    'members',coalesce((SELECT jsonb_agg(jsonb_build_object('member_id',m.lobby_member_id,'name',m.display_name,'seat',m.seat,
      'is_creator',m.is_creator,'mic_enabled',m.mic_enabled,'joined_at',m.joined_at,'online',true)
      ORDER BY CASE m.seat WHEN 'white' THEN 1 WHEN 'black' THEN 2 WHEN 'p1' THEN 1 WHEN 'p2' THEN 2 WHEN 'p3' THEN 3 WHEN 'p4' THEN 4 ELSE 5 END,m.joined_at)
      FROM public.pz_board_room_members m WHERE m.room_id=r.id AND m.left_at IS NULL AND m.last_seen>=now()-interval '90 seconds'),'[]'::jsonb),
    'requests',coalesce((SELECT jsonb_agg(jsonb_build_object('id',q.id,'member_id',q.lobby_member_id,'name',q.requester_name,'requested_seat',q.requested_seat,'created_at',q.created_at)
      ORDER BY q.created_at) FROM public.pz_board_join_requests q WHERE q.room_id=r.id AND q.status='pending'),'[]'::jsonb),
    'game',(SELECT jsonb_build_object('game_type',g.game_type,
      'game_state',CASE WHEN g.game_type IN('samloc','phom') AND g.status NOT IN('ended','abandoned') THEN
        jsonb_set(
          jsonb_set(
            jsonb_set(g.game_state,'{hands}',coalesce((SELECT jsonb_object_agg(k,CASE WHEN k=coalesce((SELECT mine.seat FROM public.pz_board_room_members mine
              WHERE mine.room_id=r.id AND mine.lobby_member_id=v_actor_id AND mine.left_at IS NULL LIMIT 1),'') THEN val ELSE '[]'::jsonb END)
              FROM jsonb_each(coalesce(g.game_state->'hands','{}'::jsonb)) h(k,val)),'{}'::jsonb),true),
            '{stock}','[]'::jsonb,true),
          '{moveHistory}',coalesce((SELECT jsonb_agg(CASE WHEN item->>'type'='draw' AND item->>'seat'<>coalesce((SELECT mine.seat FROM public.pz_board_room_members mine
            WHERE mine.room_id=r.id AND mine.lobby_member_id=v_actor_id AND mine.left_at IS NULL LIMIT 1),'') THEN item-'card' ELSE item END ORDER BY ord)
            FROM jsonb_array_elements(coalesce(g.game_state->'moveHistory','[]'::jsonb)) WITH ORDINALITY moves(item,ord)),'[]'::jsonb),true)
        WHEN g.game_type IN('samloc','phom') THEN jsonb_set(g.game_state,'{stock}','[]'::jsonb,true)
        ELSE g.game_state END,
      'moves',g.moves,'status',g.status,'revision',g.revision,'current_turn',g.current_turn,'winner',g.winner,
      'result_reason',g.result_reason,'coin_settlement',g.coin_settlement,'updated_at',g.updated_at)
      FROM public.pz_board_games g WHERE g.room_id=r.id)
  ) ORDER BY r.created_at DESC),'[]'::jsonb)
  INTO v_rooms FROM public.pz_board_rooms r WHERE r.court_code=v_actor.court_code AND r.status='open';
  RETURN jsonb_build_object('status','ok','member_id',v_actor.id,'court_code',v_actor.court_code,'rooms',v_rooms,
    'wallet',jsonb_build_object('balance',v_balance,'daily_bonus',100,'daily_bonus_available',v_last IS DISTINCT FROM (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date));
END;$f$;

-- The existing server-validated move RPC now settles the pot exactly once at game end.
CREATE OR REPLACE FUNCTION public.pz_board_submit_move(p_token text,p_room_id uuid,p_expected_revision integer,p_next_state jsonb,p_move jsonb,p_result jsonb DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_g public.pz_board_games%ROWTYPE; v_next text; v_status text; v_winner text; v_board_len integer; v_settlement jsonb;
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
    IF jsonb_typeof(p_next_state->'hands') IS DISTINCT FROM 'object' OR jsonb_typeof(p_next_state->'players') IS DISTINCT FROM 'array'
       OR v_next NOT IN('p1','p2','p3','p4') OR NOT EXISTS(SELECT 1 FROM public.pz_board_room_members WHERE room_id=p_room_id AND seat=v_next AND left_at IS NULL)
       OR jsonb_typeof(p_move) IS DISTINCT FROM 'object' OR length(p_next_state::text)>500000 THEN RETURN jsonb_build_object('status','invalid_state'); END IF;
  ELSE
    IF (v_m.seat='white' AND v_g.current_turn<>'w') OR (v_m.seat='black' AND v_g.current_turn<>'b') THEN RETURN jsonb_build_object('status','not_turn'); END IF;
    v_board_len:=CASE WHEN v_g.game_type='chess' THEN 64 ELSE 90 END;
    IF CASE WHEN jsonb_typeof(p_next_state->'position'->'b')='array' THEN jsonb_array_length(p_next_state->'position'->'b')<>v_board_len ELSE true END
       OR coalesce(p_next_state->'position'->>'turn','') NOT IN('w','b') OR p_next_state->'position'->>'turn'=v_g.current_turn
       OR jsonb_typeof(p_move) IS DISTINCT FROM 'object' OR length(p_next_state::text)>500000 THEN RETURN jsonb_build_object('status','invalid_state'); END IF;
    v_next:=p_next_state->'position'->>'turn';
  END IF;
  v_status:=CASE WHEN p_result IS NOT NULL AND jsonb_typeof(p_result)='object' THEN 'ended' ELSE 'playing' END;
  v_winner:=nullif(coalesce(p_result->>'winner',''),'');
  UPDATE public.pz_board_games SET game_state=p_next_state,moves=moves||jsonb_build_array(p_move),status=v_status,revision=revision+1,
    current_turn=v_next,winner=v_winner,result_reason=CASE WHEN v_status='ended' THEN left(coalesce(p_result->>'why','Ván đã kết thúc'),160) ELSE NULL END,
    coin_settlement=NULL,updated_at=now() WHERE room_id=p_room_id;
  IF v_status='ended' THEN v_settlement:=public.pz_board_settle_coin_pot(p_room_id,p_result); END IF;
  RETURN jsonb_build_object('status','ok','revision',v_g.revision+1,'coin_settlement',v_settlement);
END;$f$;

CREATE OR REPLACE FUNCTION public.pz_board_resign(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_m public.pz_board_room_members%ROWTYPE; v_g public.pz_board_games%ROWTYPE; v_other text; v_winners jsonb; v_result jsonb;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_m FROM public.pz_board_room_members WHERE room_id=p_room_id AND lobby_member_id=v_actor_id AND left_at IS NULL AND seat IS NOT NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_player'); END IF;
  SELECT * INTO v_g FROM public.pz_board_games WHERE room_id=p_room_id AND status='playing' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_playing'); END IF;
  IF v_g.game_type IN('samloc','phom') THEN
    SELECT coalesce(jsonb_agg(seat ORDER BY seat),'[]'::jsonb) INTO v_winners FROM public.pz_board_room_members
      WHERE room_id=p_room_id AND left_at IS NULL AND seat IS NOT NULL AND seat<>v_m.seat;
    v_result:=jsonb_build_object('winner',coalesce(v_winners->>0,''),'winners',v_winners,'why','Người chơi xin thua');
    UPDATE public.pz_board_games SET status='ended',winner=nullif(v_result->>'winner',''),result_reason='Người chơi xin thua',revision=revision+1,updated_at=now() WHERE room_id=p_room_id;
  ELSE
    v_other:=CASE WHEN v_m.seat='white' THEN 'b' ELSE 'w' END;
    v_result:=jsonb_build_object('winner',v_other,'why','Đối thủ xin thua');
    UPDATE public.pz_board_games SET status='ended',winner=v_other,result_reason='Đối thủ xin thua',revision=revision+1,updated_at=now() WHERE room_id=p_room_id;
  END IF;
  PERFORM public.pz_board_settle_coin_pot(p_room_id,v_result);
  RETURN jsonb_build_object('status','ok');
END;$f$;

-- Delete room: release any ante that was reserved but not yet settled.
CREATE OR REPLACE FUNCTION public.pz_board_delete_room(p_token text,p_room_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','extensions','pg_temp' AS $f$
DECLARE v_actor_id uuid; v_actor public.pz_lobby_members%ROWTYPE; v_room public.pz_board_rooms%ROWTYPE;
BEGIN
  v_actor_id:=public.pz_board_actor(p_token); IF v_actor_id IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT * INTO v_actor FROM public.pz_lobby_members WHERE id=v_actor_id;
  SELECT * INTO v_room FROM public.pz_board_rooms WHERE id=p_room_id AND court_code=v_actor.court_code AND status='open' FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','no_room'); END IF;
  IF v_room.created_by_member_id<>v_actor.id THEN RETURN jsonb_build_object('status','forbidden'); END IF;
  IF EXISTS(SELECT 1 FROM public.pz_board_games WHERE room_id=p_room_id AND status='playing') THEN
    RETURN jsonb_build_object('status','game_in_progress');
  END IF;
  PERFORM public.pz_board_settle_coin_pot(p_room_id,jsonb_build_object('winners','[]'::jsonb,'why','Phòng bị xóa · hoàn xu cược'));
  DELETE FROM public.pz_board_rooms WHERE id=v_room.id;
  RETURN jsonb_build_object('status','ok','room_id',v_room.id);
END;$f$;

-- Client can only read its own balance via token-validated functions; mutations remain in SECURITY DEFINER RPCs.
REVOKE ALL ON FUNCTION public.pz_board_coin_info(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_coin_claim_daily(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_create_room(text,text,text,text,jsonb,bigint) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_board_start_game(text,uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_board_submit_move(text,uuid,integer,jsonb,jsonb,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_board_settle_coin_pot(uuid,jsonb) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_board_delete_room(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_board_coin_info(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_coin_claim_daily(text) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_create_room(text,text,text,text,jsonb,bigint) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_delete_room(text,uuid) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_board_start_game(text,uuid,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_board_submit_move(text,uuid,integer,jsonb,jsonb,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_board_actor(text) TO service_role;
GRANT SELECT ON public.pz_board_rooms,public.pz_board_games,public.pz_board_room_members,public.pz_board_coin_wallets,public.pz_board_coin_ledger TO service_role;
NOTIFY pgrst,'reload schema';
COMMIT;
