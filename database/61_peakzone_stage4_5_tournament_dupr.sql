-- PEAKZONE SQL61 – Tournament DUPR, atomic results, audit, undo and live roster append.
-- Additive migration. Run only AFTER production preflight + private backup.
-- Existing tournament data, fixtures, results and registrations are preserved.
-- Browser clients do not get direct write access; the authenticated pz-tournaments
-- Edge Function invokes these RPCs with service_role after owner-token validation.

BEGIN;

DO $precheck$
BEGIN
  IF to_regclass('public.pz_tournaments') IS NULL
     OR to_regclass('public.pz_tournament_categories') IS NULL
     OR to_regclass('public.pz_tournament_registrations') IS NULL
     OR to_regclass('public.pz_tournament_matches') IS NULL
     OR to_regclass('public.pz_tournament_result_audit') IS NULL
     OR to_regclass('public.pz_community_profiles') IS NULL
     OR to_regclass('public.peakzone_state') IS NULL THEN
    RAISE EXCEPTION 'SQL61 stopped: one or more prerequisite PEAKZONE production tables are missing. Run SQL60 preflight and do not continue.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='peakzone_state' AND column_name='data')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_community_profiles' AND column_name='phone_hash')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='peakzone_state' AND column_name='revision')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='peakzone_state' AND column_name='updated_at') THEN
    RAISE EXCEPTION 'SQL61 stopped: expected peakzone_state.data/revision/updated_at or pz_community_profiles.phone_hash is missing.';
  END IF;
  IF EXISTS (
    SELECT required.table_name, required.column_name
    FROM (VALUES
      ('pz_tournament_registrations','registration_source'),
      ('pz_tournament_registrations','manual_player_one_name'),
      ('pz_tournament_registrations','manual_player_two_name'),
      ('pz_tournament_registrations','manual_player_one_dupr'),
      ('pz_tournament_registrations','manual_player_two_dupr'),
      ('pz_tournament_registrations','manual_roster_key'),
      ('pz_tournament_group_entries','dupr_seed'),
      ('pz_tournament_categories','group_rounds')
    ) AS required(table_name,column_name)
    WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name=required.table_name AND c.column_name=required.column_name)
  ) THEN
    RAISE EXCEPTION 'SQL61 stopped: manual roster/group schema is incomplete. Confirm SQL55 and SQL54 before continuing.';
  END IF;

  IF to_regclass('public.pz_tournament_dupr_events') IS NOT NULL AND EXISTS (
    SELECT 1 FROM (VALUES ('id'),('match_id'),('tournament_id'),('category_id'),('court_code'),('stage'),('mode'),
      ('score_a'),('score_b'),('algorithm_version'),('status'),('skip_reason'),('calculation'),('previous_result'),
      ('applied_at'),('reversed_at'),('reversal_reason'),('created_at'),('updated_at')) AS needed(column_name)
    WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name='pz_tournament_dupr_events' AND c.column_name=needed.column_name)
  ) THEN RAISE EXCEPTION 'Migration stopped: existing pz_tournament_dupr_events has an incompatible schema; inspect SQL60 before proceeding.'; END IF;
  IF to_regclass('public.pz_tournament_dupr_audit') IS NOT NULL AND EXISTS (
    SELECT 1 FROM (VALUES ('id'),('match_id'),('event_id'),('action'),('changed_by'),('details'),('created_at')) AS needed(column_name)
    WHERE NOT EXISTS (SELECT 1 FROM information_schema.columns c WHERE c.table_schema='public' AND c.table_name='pz_tournament_dupr_audit' AND c.column_name=needed.column_name)
  ) THEN RAISE EXCEPTION 'Migration stopped: existing pz_tournament_dupr_audit has an incompatible schema; inspect SQL60 before proceeding.'; END IF;
END;
$precheck$;

CREATE TABLE IF NOT EXISTS public.pz_tournament_dupr_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  match_id uuid NOT NULL REFERENCES public.pz_tournament_matches(id) ON DELETE RESTRICT,
  tournament_id uuid NOT NULL REFERENCES public.pz_tournaments(id) ON DELETE RESTRICT,
  category_id uuid NOT NULL REFERENCES public.pz_tournament_categories(id) ON DELETE RESTRICT,
  court_code text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('group','knockout')),
  mode text NOT NULL CHECK (mode IN ('singles','doubles')),
  score_a integer NOT NULL,
  score_b integer NOT NULL,
  algorithm_version text NOT NULL DEFAULT 'peakzone-dupr-v1.1.2',
  status text NOT NULL DEFAULT 'applied' CHECK (status IN ('applied','skipped_unlinked','reversed')),
  skip_reason text,
  calculation jsonb NOT NULL DEFAULT '{}'::jsonb,
  previous_result jsonb NOT NULL DEFAULT '{}'::jsonb,
  applied_at timestamptz,
  reversed_at timestamptz,
  reversal_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_pz_tournament_dupr_events_match_id ON public.pz_tournament_dupr_events(match_id);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_dupr_events_tournament
  ON public.pz_tournament_dupr_events(tournament_id, applied_at DESC);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_dupr_events_court
  ON public.pz_tournament_dupr_events(court_code, status, applied_at DESC);

CREATE TABLE IF NOT EXISTS public.pz_tournament_dupr_audit (
  id bigserial PRIMARY KEY,
  match_id uuid NOT NULL,
  event_id uuid REFERENCES public.pz_tournament_dupr_events(id) ON DELETE RESTRICT,
  action text NOT NULL CHECK (action IN ('apply','skip','revert','reapply')),
  changed_by text NOT NULL DEFAULT 'owner',
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_tournament_dupr_audit_match
  ON public.pz_tournament_dupr_audit(match_id, created_at DESC);

ALTER TABLE public.pz_tournament_dupr_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_tournament_dupr_audit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pz_tournament_dupr_events FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON public.pz_tournament_dupr_audit FROM PUBLIC, anon, authenticated, service_role;
-- The Edge Function only reads event status. Writes occur inside SECURITY DEFINER RPCs.
GRANT SELECT ON public.pz_tournament_dupr_events TO service_role;
GRANT SELECT ON public.pz_tournament_dupr_audit TO service_role;

-- Audit rows are append-only. Corrections append a new audit entry; prior audit is never edited.
CREATE OR REPLACE FUNCTION public.pz_tournament_dupr_audit_append_only()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $audit$
BEGIN
  RAISE EXCEPTION 'PEAKZONE DUPR audit is append-only; use the atomic result/revert RPCs.';
END;
$audit$;
REVOKE ALL ON FUNCTION public.pz_tournament_dupr_audit_append_only() FROM PUBLIC, anon, authenticated, service_role;
DROP TRIGGER IF EXISTS trg_pz_tournament_dupr_audit_no_update_delete ON public.pz_tournament_dupr_audit;
CREATE TRIGGER trg_pz_tournament_dupr_audit_no_update_delete
BEFORE UPDATE OR DELETE ON public.pz_tournament_dupr_audit
FOR EACH ROW EXECUTE FUNCTION public.pz_tournament_dupr_audit_append_only();
DROP TRIGGER IF EXISTS trg_pz_tournament_dupr_audit_no_truncate ON public.pz_tournament_dupr_audit;
CREATE TRIGGER trg_pz_tournament_dupr_audit_no_truncate
BEFORE TRUNCATE ON public.pz_tournament_dupr_audit
FOR EACH STATEMENT EXECUTE FUNCTION public.pz_tournament_dupr_audit_append_only();


CREATE OR REPLACE FUNCTION public.pz_tournament_record_result_atomic(
  p_match_id uuid,
  p_score_a integer,
  p_score_b integer,
  p_note text DEFAULT '',
  p_changed_by text DEFAULT 'owner'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_match public.pz_tournament_matches%ROWTYPE;
  v_cat public.pz_tournament_categories%ROWTYPE;
  v_tournament public.pz_tournaments%ROWTYPE;
  v_reg_a public.pz_tournament_registrations%ROWTYPE;
  v_reg_b public.pz_tournament_registrations%ROWTYPE;
  v_existing public.pz_tournament_dupr_events%ROWTYPE;
  v_next public.pz_tournament_matches%ROWTYPE;
  v_state_data jsonb;
  v_players jsonb;
  v_work_players jsonb;
  v_player jsonb;
  v_last_history jsonb;
  v_profile_id uuid;
  v_phone_hash text;
  v_side text;
  v_ids uuid[];
  v_sides text[];
  v_i integer;
  v_rating_field text;
  v_matches_field text;
  v_rating numeric;
  v_count integer;
  v_k numeric;
  v_rating_a numeric := 0;
  v_rating_b numeric := 0;
  v_expected_a numeric;
  v_expected_b numeric;
  v_m numeric;
  v_actual numeric;
  v_after numeric;
  v_delta numeric;
  v_updates jsonb := '[]'::jsonb;
  v_update jsonb;
  v_history jsonb;
  v_new_players jsonb;
  v_old_result jsonb;
  v_winner uuid;
  v_mode text;
  v_status text := 'applied';
  v_skip text := NULL;
  v_existing_found boolean := false;
  v_previous_event uuid;
BEGIN
  IF p_match_id IS NULL OR p_score_a IS NULL OR p_score_b IS NULL
     OR p_score_a < 0 OR p_score_b < 0 OR p_score_a = p_score_b THEN
    RAISE EXCEPTION 'Tỷ số không hợp lệ. Hai đội phải có điểm khác nhau.' USING ERRCODE='22023';
  END IF;

  SELECT * INTO v_match
  FROM public.pz_tournament_matches
  WHERE id=p_match_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy trận đấu.' USING ERRCODE='P0002'; END IF;
  IF v_match.team_a_registration_id IS NULL OR v_match.team_b_registration_id IS NULL THEN
    RAISE EXCEPTION 'Trận đấu chưa đủ hai đội.' USING ERRCODE='23514';
  END IF;
  IF v_match.stage='knockout' THEN
    SELECT * INTO v_cat FROM public.pz_tournament_categories WHERE id=v_match.category_id FOR UPDATE;
    IF NOT FOUND OR NOT v_cat.bracket_locked THEN
      RAISE EXCEPTION 'Chủ sân cần khóa sơ đồ Knock-out trước khi nhập kết quả.' USING ERRCODE='23514';
    END IF;
  ELSE
    SELECT * INTO v_cat FROM public.pz_tournament_categories WHERE id=v_match.category_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy nội dung thi đấu.'; END IF;
  END IF;
  SELECT * INTO v_tournament FROM public.pz_tournaments WHERE id=v_cat.tournament_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy giải đấu.'; END IF;

  SELECT * INTO v_existing
  FROM public.pz_tournament_dupr_events
  WHERE match_id=p_match_id
  FOR UPDATE;
  v_existing_found := FOUND;
  IF NOT v_existing_found AND v_match.status IN ('completed','forfeit') THEN
    RAISE EXCEPTION 'Trận này đã có kết quả trước khi bật DUPR Engine mới. Kết quả cũ được giữ nguyên và không tự tính lại; chỉ trận mới hoặc trận đã được hoàn tác hợp lệ mới được tính.' USING ERRCODE='23514';
  END IF;
  IF v_existing_found AND v_existing.status IN ('applied','skipped_unlinked') THEN
    IF v_existing.score_a=p_score_a AND v_existing.score_b=p_score_b THEN
      RETURN jsonb_build_object('ok',true,'already_applied',true,'dupr_status',v_existing.status,'event_id',v_existing.id);
    END IF;
    RAISE EXCEPTION 'Trận đã có kết quả/DUPR. Hãy hoàn tác kết quả trước khi nhập tỷ số mới.' USING ERRCODE='23505';
  END IF;

  IF v_match.next_match_id IS NOT NULL THEN
    SELECT * INTO v_next FROM public.pz_tournament_matches WHERE id=v_match.next_match_id FOR UPDATE;
    IF FOUND AND v_next.status IN ('completed','forfeit') AND NOT v_next.is_bye THEN
      RAISE EXCEPTION 'Vòng kế tiếp đã có kết quả. Hãy hoàn tác các trận sau trước.' USING ERRCODE='23514';
    END IF;
  END IF;

  SELECT * INTO v_reg_a FROM public.pz_tournament_registrations WHERE id=v_match.team_a_registration_id;
  SELECT * INTO v_reg_b FROM public.pz_tournament_registrations WHERE id=v_match.team_b_registration_id;
  IF NOT FOUND OR v_reg_a.id IS NULL OR v_reg_b.id IS NULL THEN
    RAISE EXCEPTION 'Không tìm thấy hồ sơ đăng ký của hai đội.';
  END IF;
  v_mode := CASE WHEN right(v_cat.code,8)='_singles' THEN 'singles' ELSE 'doubles' END;
  v_old_result := jsonb_build_object(
    'score_a',v_match.score_a,'score_b',v_match.score_b,'status',v_match.status,
    'winner_registration_id',v_match.winner_registration_id,'result_note',v_match.result_note
  );
  v_winner := CASE WHEN p_score_a>p_score_b THEN v_match.team_a_registration_id ELSE v_match.team_b_registration_id END;

  -- Manual entrants or incomplete profile links are recorded as an explicit skip;
  -- no partial team update is permitted.
  IF v_reg_a.registration_source='manual' OR v_reg_b.registration_source='manual'
     OR v_reg_a.player_one_profile_id IS NULL OR v_reg_b.player_one_profile_id IS NULL
     OR (v_mode='doubles' AND (v_reg_a.player_two_profile_id IS NULL OR v_reg_b.player_two_profile_id IS NULL)) THEN
    v_status := 'skipped_unlinked';
    v_skip := 'Một hoặc nhiều vận động viên được nhập thủ công/chưa liên kết hồ sơ PEAKZONE; kết quả vẫn được lưu nhưng không tự tính DUPR.';
  ELSE
    v_ids := ARRAY[v_reg_a.player_one_profile_id, v_reg_b.player_one_profile_id];
    v_sides := ARRAY['A','B'];
    IF v_mode='doubles' THEN
      v_ids := ARRAY[v_reg_a.player_one_profile_id,v_reg_a.player_two_profile_id,v_reg_b.player_one_profile_id,v_reg_b.player_two_profile_id];
      v_sides := ARRAY['A','A','B','B'];
    END IF;
    IF (SELECT count(DISTINCT x) FROM unnest(v_ids) AS ids(x)) <> cardinality(v_ids) THEN
      RAISE EXCEPTION 'Một vận động viên không thể xuất hiện ở hai vị trí trong cùng trận.' USING ERRCODE='23514';
    END IF;
    SELECT data INTO v_state_data FROM public.peakzone_state
    WHERE upper(trim(court_code))=upper(trim(v_tournament.court_code))
    FOR UPDATE;
    IF v_state_data IS NULL THEN
      v_status := 'skipped_unlinked';
      v_skip := 'Không tìm thấy bản ghi peakzone_state cho sân; không tự tạo điểm mới.';
    ELSE
      v_players := CASE WHEN jsonb_typeof(v_state_data->'state')='object'
        THEN v_state_data->'state'->'players' ELSE v_state_data->'players' END;
      IF jsonb_typeof(v_players)<>'array' THEN
        v_status := 'skipped_unlinked';
        v_skip := 'Danh sách players trong peakzone_state không hợp lệ; không cập nhật DUPR.';
      ELSE
        FOR v_i IN 1..array_length(v_ids,1) LOOP
          v_profile_id := v_ids[v_i];
          v_side := v_sides[v_i];
          SELECT phone_hash INTO v_phone_hash
          FROM public.pz_community_profiles
          WHERE id=v_profile_id AND upper(trim(court_code))=upper(trim(v_tournament.court_code));
          IF v_phone_hash IS NULL THEN
            v_status := 'skipped_unlinked';
            v_skip := 'Không tìm thấy phone_hash hồ sơ PEAKZONE tương ứng; không cập nhật một phần đội.';
            EXIT;
          END IF;
          SELECT e.player INTO v_player
          FROM jsonb_array_elements(v_players) AS e(player)
          WHERE encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(coalesce(e.player->>'phone',''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=v_phone_hash
          LIMIT 1;
          IF v_player IS NULL THEN
            v_status := 'skipped_unlinked';
            v_skip := 'Không tìm thấy vận động viên trong peakzone_state.players; không cập nhật một phần đội.';
            EXIT;
          END IF;
          v_rating_field := CASE WHEN v_mode='singles' THEN 'duprSingles' ELSE 'duprDoubles' END;
          v_matches_field := CASE WHEN v_mode='singles' THEN 'duprSinglesMatches' ELSE 'duprDoublesMatches' END;
          v_rating := CASE
            WHEN coalesce(v_player->>v_rating_field,'') ~ '^\d+(\.\d+)?$' THEN (v_player->>v_rating_field)::numeric
            WHEN v_mode='doubles' AND coalesce(v_player->>'dupr','') ~ '^\d+(\.\d+)?$' THEN (v_player->>'dupr')::numeric
            ELSE 2.500 END;
          v_count := CASE WHEN coalesce(v_player->>v_matches_field,'') ~ '^\d+$' THEN (v_player->>v_matches_field)::integer ELSE 0 END;
          IF v_rating < 2 OR v_rating > 8 THEN
            v_status := 'skipped_unlinked';
            v_skip := 'Điểm nền của một vận động viên nằm ngoài giới hạn 2.000–8.000; không cập nhật một phần đội.';
            EXIT;
          END IF;
          v_updates := v_updates || jsonb_build_array(jsonb_build_object(
            'profile_id',v_profile_id,'phone_hash',v_phone_hash,'side',v_side,
            'player_name',coalesce(v_player->>'name',v_player->>'displayName','Vận động viên'),
            'rating_field',v_rating_field,'matches_field',v_matches_field,
            'rating_before',v_rating,'matches_before',v_count,
            'rating_present',v_player ? v_rating_field,'matches_present',v_player ? v_matches_field,
            'legacy_before',v_player->'dupr','legacy_present',v_player ? 'dupr'
          ));
          IF v_side='A' THEN v_rating_a:=v_rating_a+v_rating; ELSE v_rating_b:=v_rating_b+v_rating; END IF;
        END LOOP;
      END IF;
    END IF;

    IF v_status='applied' THEN
      v_rating_a:=v_rating_a/(CASE WHEN v_mode='singles' THEN 1 ELSE 2 END);
      v_rating_b:=v_rating_b/(CASE WHEN v_mode='singles' THEN 1 ELSE 2 END);
      v_expected_a:=1/(1+power(10::numeric,(v_rating_b-v_rating_a)/0.625));
      v_expected_b:=1-v_expected_a;
      v_m:=round(greatest(0.85,least(1.15,0.85+0.30*(abs(p_score_a-p_score_b)::numeric/greatest(p_score_a,p_score_b)))),6);
      IF jsonb_array_length(v_updates)>0 THEN
        FOR v_i IN 0..jsonb_array_length(v_updates)-1 LOOP
          v_update:=v_updates->v_i;
          v_side:=v_update->>'side';
          v_rating:=(v_update->>'rating_before')::numeric;
          v_count:=(v_update->>'matches_before')::integer;
          v_k:=CASE WHEN v_count<=4 THEN 0.06 WHEN v_count<=14 THEN 0.04 WHEN v_count<=29 THEN 0.03 ELSE 0.02 END;
          v_actual:=CASE WHEN (v_side='A' AND p_score_a>p_score_b) OR (v_side='B' AND p_score_b>p_score_a) THEN 1 ELSE 0 END;
          v_after:=greatest(2.000,least(8.000,round(v_rating+v_k*(v_actual-CASE WHEN v_side='A' THEN v_expected_a ELSE v_expected_b END)*v_m,3)));
          v_delta:=round(v_after-v_rating,3);
          v_update:=v_update || jsonb_build_object(
            'rating_after',v_after,'matches_after',v_count+1,'delta',v_delta,'k',v_k,
            'expected_win_probability',round(CASE WHEN v_side='A' THEN v_expected_a ELSE v_expected_b END,6),
            'result',CASE WHEN v_actual=1 THEN 'win' ELSE 'loss' END
          );
          v_updates:=jsonb_set(v_updates,ARRAY[v_i::text],v_update,false);
        END LOOP;
      END IF;
    END IF;
  END IF;

  -- Save current match + bracket progression in the same transaction as DUPR.
  UPDATE public.pz_tournament_matches
  SET score_a=p_score_a,score_b=p_score_b,status='completed',winner_registration_id=v_winner,
      result_note=left(coalesce(p_note,''),500),updated_at=now()
  WHERE id=p_match_id;

  IF v_match.stage='knockout' AND v_match.next_match_id IS NOT NULL THEN
    SELECT * INTO v_next FROM public.pz_tournament_matches WHERE id=v_match.next_match_id FOR UPDATE;
    IF FOUND THEN
      IF v_match.next_slot='b' THEN
        UPDATE public.pz_tournament_matches SET team_b_registration_id=v_winner,updated_at=now() WHERE id=v_next.id;
      ELSE
        UPDATE public.pz_tournament_matches SET team_a_registration_id=v_winner,updated_at=now() WHERE id=v_next.id;
      END IF;
    END IF;
  END IF;

  IF v_existing_found THEN
    UPDATE public.pz_tournament_dupr_events
    SET tournament_id=v_tournament.id,category_id=v_cat.id,court_code=v_tournament.court_code,
        stage=v_match.stage,mode=v_mode,score_a=p_score_a,score_b=p_score_b,
        status=v_status,skip_reason=v_skip,calculation=jsonb_build_object(
          'player_updates',v_updates,'team_rating_a',v_rating_a,'team_rating_b',v_rating_b,
          'expected_win_probability_a',v_expected_a,'expected_win_probability_b',v_expected_b,
          'margin_multiplier',v_m,'winner_registration_id',v_winner),
        previous_result=v_old_result,applied_at=CASE WHEN v_status='applied' THEN now() ELSE NULL END,
        reversed_at=NULL,reversal_reason=NULL,updated_at=now()
    WHERE id=v_existing.id RETURNING id INTO v_previous_event;
  ELSE
    INSERT INTO public.pz_tournament_dupr_events(
      match_id,tournament_id,category_id,court_code,stage,mode,score_a,score_b,
      status,skip_reason,calculation,previous_result,applied_at
    ) VALUES (
      p_match_id,v_tournament.id,v_cat.id,v_tournament.court_code,v_match.stage,v_mode,p_score_a,p_score_b,
      v_status,v_skip,jsonb_build_object('player_updates',v_updates,'team_rating_a',v_rating_a,'team_rating_b',v_rating_b,
        'expected_win_probability_a',v_expected_a,'expected_win_probability_b',v_expected_b,
        'margin_multiplier',v_m,'winner_registration_id',v_winner),v_old_result,
      CASE WHEN v_status='applied' THEN now() ELSE NULL END
    ) RETURNING id INTO v_previous_event;
  END IF;

  IF v_status='applied' THEN
    -- Build updated player payload from the original array and write all linked ratings once.
    v_work_players:=v_players;
    FOR v_update IN SELECT value FROM jsonb_array_elements(v_updates) LOOP
      SELECT e.player INTO v_player FROM jsonb_array_elements(v_work_players) AS e(player)
      WHERE encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(coalesce(e.player->>'phone',''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=v_update->>'phone_hash'
      LIMIT 1;
      v_history:=coalesce(v_player->'duprHistory','[]'::jsonb) || jsonb_build_array(jsonb_build_object(
        'id','dupr:'||p_match_id::text||':'||(v_update->>'profile_id'),
        'matchId',p_match_id::text,'source','tournament','mode',v_mode,'playedAt',now(),
        'result',v_update->>'result','score',jsonb_build_object('a',p_score_a,'b',p_score_b),
        'ratingBefore',(v_update->>'rating_before')::numeric,'ratingAfter',(v_update->>'rating_after')::numeric,
        'delta',(v_update->>'delta')::numeric,'k',(v_update->>'k')::numeric,
        'expectedWinProbability',(v_update->>'expected_win_probability')::numeric,
        'marginMultiplier',round(v_m,6),'algorithmVersion','peakzone-dupr-v1.1.2'
      ));
      SELECT coalesce(jsonb_agg(
        CASE WHEN encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(coalesce(p->>'phone',''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=v_update->>'phone_hash'
          THEN (p || jsonb_build_object(v_update->>'rating_field',(v_update->>'rating_after')::numeric,
                 v_update->>'matches_field',(v_update->>'matches_after')::integer,'duprHistory',v_history))
               || CASE WHEN v_mode='doubles' THEN jsonb_build_object('dupr',(v_update->>'rating_after')::numeric) ELSE '{}'::jsonb END
          ELSE p END ORDER BY ord
      ),'[]'::jsonb) INTO v_new_players
      FROM jsonb_array_elements(v_work_players) WITH ORDINALITY AS x(p,ord);
      v_work_players:=v_new_players;
    END LOOP;
    IF jsonb_typeof(v_state_data->'state')='object' THEN
      v_state_data:=jsonb_set(v_state_data,'{state,players}',v_work_players,true);
    ELSE
      v_state_data:=jsonb_set(v_state_data,'{players}',v_work_players,true);
    END IF;
    UPDATE public.peakzone_state SET data=v_state_data,revision=coalesce(revision,0)+1,updated_at=now()
    WHERE upper(trim(court_code))=upper(trim(v_tournament.court_code));
  END IF;

  INSERT INTO public.pz_tournament_result_audit(match_id,changed_by,old_result,new_result)
  VALUES(p_match_id,left(coalesce(p_changed_by,'owner'),80),v_old_result,
    jsonb_build_object('score_a',p_score_a,'score_b',p_score_b,'status','completed','winner_registration_id',v_winner,'dupr_status',v_status));
  INSERT INTO public.pz_tournament_dupr_audit(match_id,event_id,action,changed_by,details)
  VALUES(p_match_id,v_previous_event,CASE WHEN v_status='applied' THEN 'apply' ELSE 'skip' END,
    left(coalesce(p_changed_by,'owner'),80),jsonb_build_object('status',v_status,'reason',v_skip,'score_a',p_score_a,'score_b',p_score_b));

  RETURN jsonb_build_object('ok',true,'match_id',p_match_id,'event_id',v_previous_event,
    'dupr_status',v_status,'skip_reason',v_skip,'idempotent',false);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_tournament_revert_result_atomic(
  p_match_id uuid,
  p_reason text DEFAULT 'Chủ sân hoàn tác kết quả',
  p_changed_by text DEFAULT 'owner'
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions, pg_temp
AS $function$
DECLARE
  v_match public.pz_tournament_matches%ROWTYPE;
  v_event public.pz_tournament_dupr_events%ROWTYPE;
  v_data jsonb;
  v_players jsonb;
  v_work jsonb;
  v_player jsonb;
  v_player_restored jsonb;
  v_last jsonb;
  v_update jsonb;
  v_hash text;
  v_history jsonb;
  v_new jsonb;
  v_old_result jsonb;
  v_previous_result jsonb;
  v_next public.pz_tournament_matches%ROWTYPE;
  v_col text;
  v_has_event boolean := false;
BEGIN
  SELECT * INTO v_match FROM public.pz_tournament_matches WHERE id=p_match_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy trận.'; END IF;
  SELECT * INTO v_event FROM public.pz_tournament_dupr_events WHERE match_id=p_match_id FOR UPDATE;
  v_has_event := FOUND;
  v_old_result:=jsonb_build_object('score_a',v_match.score_a,'score_b',v_match.score_b,'status',v_match.status,'winner_registration_id',v_match.winner_registration_id,'result_note',v_match.result_note);

  -- A forfeit has no numeric score and therefore intentionally has no DUPR event.
  -- It still has a result_audit row and can be reverted without touching player ratings.
  IF NOT v_has_event THEN
    IF v_match.status<>'forfeit' THEN RAISE EXCEPTION 'Trận chưa có kết quả DUPR hoặc kết quả bỏ cuộc để hoàn tác.'; END IF;
    SELECT old_result INTO v_previous_result
    FROM public.pz_tournament_result_audit
    WHERE match_id=p_match_id AND new_result->>'status'='forfeit'
    ORDER BY id DESC LIMIT 1;
    IF v_previous_result IS NULL THEN RAISE EXCEPTION 'Không tìm thấy audit gốc của kết quả bỏ cuộc.'; END IF;
    IF v_match.next_match_id IS NOT NULL THEN
      SELECT * INTO v_next FROM public.pz_tournament_matches WHERE id=v_match.next_match_id FOR UPDATE;
      IF FOUND THEN
        IF v_next.status IN ('completed','forfeit') AND NOT v_next.is_bye THEN
          RAISE EXCEPTION 'Vòng kế tiếp đã có kết quả. Hãy hoàn tác vòng sau trước.';
        END IF;
        v_col:=CASE WHEN v_match.next_slot='b' THEN 'team_b_registration_id' ELSE 'team_a_registration_id' END;
        IF v_col='team_b_registration_id' AND v_next.team_b_registration_id=v_match.winner_registration_id THEN
          UPDATE public.pz_tournament_matches SET team_b_registration_id=NULL,updated_at=now() WHERE id=v_next.id;
        ELSIF v_col='team_a_registration_id' AND v_next.team_a_registration_id=v_match.winner_registration_id THEN
          UPDATE public.pz_tournament_matches SET team_a_registration_id=NULL,updated_at=now() WHERE id=v_next.id;
        END IF;
      END IF;
    END IF;
    UPDATE public.pz_tournament_matches
    SET score_a=NULLIF(v_previous_result->>'score_a','')::integer,
        score_b=NULLIF(v_previous_result->>'score_b','')::integer,
        status=coalesce(nullif(v_previous_result->>'status',''),'scheduled'),
        winner_registration_id=NULLIF(v_previous_result->>'winner_registration_id','')::uuid,
        result_note=coalesce(v_previous_result->>'result_note',''),updated_at=now()
    WHERE id=p_match_id;
    INSERT INTO public.pz_tournament_result_audit(match_id,changed_by,old_result,new_result)
    VALUES(p_match_id,left(coalesce(p_changed_by,'owner'),80),v_old_result,v_previous_result||jsonb_build_object('reverted_forfeit',true));
    INSERT INTO public.pz_tournament_dupr_audit(match_id,event_id,action,changed_by,details)
    VALUES(p_match_id,NULL,'revert',left(coalesce(p_changed_by,'owner'),80),jsonb_build_object('reason',left(coalesce(p_reason,''),500),'forfeit_reverted',true,'dupr_reversed',false));
    RETURN jsonb_build_object('ok',true,'match_id',p_match_id,'dupr_reversed',false,'forfeit_reverted',true);
  END IF;
  IF v_event.status='reversed' THEN RAISE EXCEPTION 'Sự kiện DUPR của trận đã được hoàn tác.'; END IF;
  IF v_event.status='applied' THEN
    SELECT data INTO v_data FROM public.peakzone_state WHERE upper(trim(court_code))=upper(trim(v_event.court_code)) FOR UPDATE;
    IF v_data IS NULL THEN RAISE EXCEPTION 'Không tìm thấy peakzone_state để hoàn tác DUPR.'; END IF;
    v_players:=CASE WHEN jsonb_typeof(v_data->'state')='object' THEN v_data->'state'->'players' ELSE v_data->'players' END;
    v_work:=v_players;
    FOR v_update IN SELECT value FROM jsonb_array_elements(coalesce(v_event.calculation->'player_updates','[]'::jsonb)) LOOP
      v_hash:=v_update->>'phone_hash';
      SELECT e.player INTO v_player FROM jsonb_array_elements(v_work) AS e(player)
      WHERE encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(coalesce(e.player->>'phone',''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=v_hash
      LIMIT 1;
      IF v_player IS NULL THEN RAISE EXCEPTION 'Không tìm thấy hồ sơ người chơi để hoàn tác; dữ liệu được giữ nguyên.'; END IF;
      SELECT h INTO v_last FROM jsonb_array_elements(coalesce(v_player->'duprHistory','[]'::jsonb)) WITH ORDINALITY x(h,ord) ORDER BY ord DESC LIMIT 1;
      IF v_last->>'matchId' IS DISTINCT FROM p_match_id::text THEN
        RAISE EXCEPTION 'Người chơi đã có trận DUPR mới hơn. Hãy hoàn tác các trận mới hơn trước để tránh ghi đè điểm.';
      END IF;
      v_history:=coalesce((SELECT jsonb_agg(h ORDER BY ord) FROM jsonb_array_elements(coalesce(v_player->'duprHistory','[]'::jsonb)) WITH ORDINALITY x(h,ord) WHERE h->>'matchId'<>p_match_id::text),'[]'::jsonb);
      v_player_restored:=v_player;
      IF coalesce((v_update->>'rating_present')::boolean,false) THEN
        v_player_restored:=jsonb_set(v_player_restored,ARRAY[v_update->>'rating_field'],to_jsonb((v_update->>'rating_before')::numeric),true);
      ELSE
        v_player_restored:=v_player_restored - (v_update->>'rating_field');
      END IF;
      IF coalesce((v_update->>'matches_present')::boolean,false) THEN
        v_player_restored:=jsonb_set(v_player_restored,ARRAY[v_update->>'matches_field'],to_jsonb((v_update->>'matches_before')::integer),true);
      ELSE
        v_player_restored:=v_player_restored - (v_update->>'matches_field');
      END IF;
      IF v_event.mode='doubles' THEN
        IF coalesce((v_update->>'legacy_present')::boolean,false) THEN
          v_player_restored:=jsonb_set(v_player_restored,'{dupr}',v_update->'legacy_before',true);
        ELSE
          v_player_restored:=v_player_restored - 'dupr';
        END IF;
      END IF;
      v_player_restored:=jsonb_set(v_player_restored,'{duprHistory}',v_history,true);
      SELECT coalesce(jsonb_agg(
        CASE WHEN encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(coalesce(p->>'phone',''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=v_hash
          THEN v_player_restored ELSE p END ORDER BY ord
      ),'[]'::jsonb) INTO v_new
      FROM jsonb_array_elements(v_work) WITH ORDINALITY AS x(p,ord);
      v_work:=v_new;
    END LOOP;
    IF jsonb_typeof(v_data->'state')='object' THEN v_data:=jsonb_set(v_data,'{state,players}',v_work,true);
    ELSE v_data:=jsonb_set(v_data,'{players}',v_work,true); END IF;
    UPDATE public.peakzone_state SET data=v_data,revision=coalesce(revision,0)+1,updated_at=now() WHERE upper(trim(court_code))=upper(trim(v_event.court_code));
  END IF;

  IF v_match.next_match_id IS NOT NULL THEN
    SELECT * INTO v_next FROM public.pz_tournament_matches WHERE id=v_match.next_match_id FOR UPDATE;
    IF FOUND THEN
      IF v_next.status IN ('completed','forfeit') AND NOT v_next.is_bye THEN
        RAISE EXCEPTION 'Vòng kế tiếp đã có kết quả. Hãy hoàn tác vòng sau trước.';
      END IF;
      v_col:=CASE WHEN v_match.next_slot='b' THEN 'team_b_registration_id' ELSE 'team_a_registration_id' END;
      IF v_col='team_b_registration_id' AND v_next.team_b_registration_id=v_match.winner_registration_id THEN
        UPDATE public.pz_tournament_matches SET team_b_registration_id=NULL,updated_at=now() WHERE id=v_next.id;
      ELSIF v_col='team_a_registration_id' AND v_next.team_a_registration_id=v_match.winner_registration_id THEN
        UPDATE public.pz_tournament_matches SET team_a_registration_id=NULL,updated_at=now() WHERE id=v_next.id;
      END IF;
    END IF;
  END IF;

  UPDATE public.pz_tournament_matches
  SET score_a=NULLIF(v_event.previous_result->>'score_a','')::integer,
      score_b=NULLIF(v_event.previous_result->>'score_b','')::integer,
      status=coalesce(nullif(v_event.previous_result->>'status',''),'scheduled'),
      winner_registration_id=NULLIF(v_event.previous_result->>'winner_registration_id','')::uuid,
      result_note=coalesce(v_event.previous_result->>'result_note',''),
      updated_at=now()
  WHERE id=p_match_id;
  UPDATE public.pz_tournament_dupr_events
  SET status='reversed',reversed_at=now(),reversal_reason=left(coalesce(p_reason,'Hoàn tác kết quả'),500),updated_at=now()
  WHERE id=v_event.id;
  INSERT INTO public.pz_tournament_result_audit(match_id,changed_by,old_result,new_result)
  VALUES(p_match_id,left(coalesce(p_changed_by,'owner'),80),v_old_result,
    jsonb_build_object('status',coalesce(nullif(v_event.previous_result->>'status',''),'scheduled'),
      'score_a',NULLIF(v_event.previous_result->>'score_a','')::integer,
      'score_b',NULLIF(v_event.previous_result->>'score_b','')::integer,
      'winner_registration_id',NULLIF(v_event.previous_result->>'winner_registration_id','')::uuid,
      'dupr_reversed',v_event.status='applied'));
  INSERT INTO public.pz_tournament_dupr_audit(match_id,event_id,action,changed_by,details)
  VALUES(p_match_id,v_event.id,'revert',left(coalesce(p_changed_by,'owner'),80),jsonb_build_object('reason',left(coalesce(p_reason,''),500),'previous_event_status',v_event.status));
  RETURN jsonb_build_object('ok',true,'match_id',p_match_id,'dupr_reversed',v_event.status='applied');
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_tournament_forfeit_result_atomic(
  p_match_id uuid,
  p_winner_slot text,
  p_note text DEFAULT '',
  p_changed_by text DEFAULT 'owner'
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE
  v_match public.pz_tournament_matches%ROWTYPE;
  v_cat public.pz_tournament_categories%ROWTYPE;
  v_winner uuid;
  v_old jsonb;
  v_next public.pz_tournament_matches%ROWTYPE;
BEGIN
  IF p_winner_slot NOT IN ('a','b') THEN RAISE EXCEPTION 'Vị trí đội thắng bỏ cuộc không hợp lệ.'; END IF;
  SELECT * INTO v_match FROM public.pz_tournament_matches WHERE id=p_match_id FOR UPDATE;
  IF NOT FOUND OR v_match.team_a_registration_id IS NULL OR v_match.team_b_registration_id IS NULL THEN RAISE EXCEPTION 'Trận chưa đủ hai đội.'; END IF;
  IF v_match.status IN ('completed','forfeit') THEN RAISE EXCEPTION 'Trận đã có kết quả; hãy hoàn tác trước khi ghi nhận lại.'; END IF;
  IF v_match.stage='knockout' THEN
    SELECT * INTO v_cat FROM public.pz_tournament_categories WHERE id=v_match.category_id FOR UPDATE;
    IF NOT FOUND OR NOT v_cat.bracket_locked THEN RAISE EXCEPTION 'Chủ sân cần khóa sơ đồ Knock-out trước khi xác nhận bỏ cuộc.'; END IF;
  END IF;
  IF v_match.next_match_id IS NOT NULL THEN
    SELECT * INTO v_next FROM public.pz_tournament_matches WHERE id=v_match.next_match_id FOR UPDATE;
    IF FOUND AND v_next.status IN ('completed','forfeit') AND NOT v_next.is_bye THEN RAISE EXCEPTION 'Vòng kế tiếp đã có kết quả; không thể sửa trận này.'; END IF;
  END IF;
  v_winner:=CASE WHEN p_winner_slot='a' THEN v_match.team_a_registration_id ELSE v_match.team_b_registration_id END;
  v_old:=jsonb_build_object('score_a',v_match.score_a,'score_b',v_match.score_b,'status',v_match.status,'winner_registration_id',v_match.winner_registration_id,'result_note',v_match.result_note);
  UPDATE public.pz_tournament_matches SET score_a=NULL,score_b=NULL,status='forfeit',winner_registration_id=v_winner,
    result_note=left(coalesce(p_note,'Bỏ cuộc'),500),updated_at=now() WHERE id=p_match_id;
  IF v_match.stage='knockout' AND v_match.next_match_id IS NOT NULL THEN
    IF v_match.next_slot='b' THEN UPDATE public.pz_tournament_matches SET team_b_registration_id=v_winner,updated_at=now() WHERE id=v_match.next_match_id;
    ELSE UPDATE public.pz_tournament_matches SET team_a_registration_id=v_winner,updated_at=now() WHERE id=v_match.next_match_id; END IF;
  END IF;
  INSERT INTO public.pz_tournament_result_audit(match_id,changed_by,old_result,new_result)
  VALUES(p_match_id,left(coalesce(p_changed_by,'owner'),80),v_old,jsonb_build_object('status','forfeit','winner_registration_id',v_winner,'dupr_status','not_counted_no_score'));
  RETURN jsonb_build_object('ok',true,'match_id',p_match_id,'winner_registration_id',v_winner,'dupr_status','not_counted_no_score');
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_admin_append_tournament_roster(
  p_category_id uuid,
  p_players jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
DECLARE
  v_cat public.pz_tournament_categories%ROWTYPE;
  v_tournament public.pz_tournaments%ROWTYPE;
  v_item jsonb;
  v_name text;
  v_partner text;
  v_team text;
  v_label text;
  v_name_key text;
  v_partner_key text;
  v_roster_key text;
  v_dupr numeric(4,2);
  v_partner_dupr numeric(4,2);
  v_reg uuid;
  v_group uuid;
  v_seed integer;
  v_match_no integer;
  v_added integer:=0;
  v_fixtures integer:=0;
  v_existing uuid[];
  v_opponent uuid;
  v_round integer;
  v_doubles boolean;
  v_input_count integer;
  v_seen text[]:=ARRAY[]::text[];
  v_player_seen text[]:=ARRAY[]::text[];
  v_group_count integer;
  v_late_append boolean := false;
BEGIN
  IF p_players IS NULL OR jsonb_typeof(p_players)<>'array' THEN RAISE EXCEPTION 'Danh sách thêm mới không hợp lệ.'; END IF;
  v_input_count:=jsonb_array_length(p_players);
  IF v_input_count<1 OR v_input_count>256 THEN RAISE EXCEPTION 'Mỗi lần thêm từ 1 đến 256 đội/VĐV.'; END IF;
  SELECT * INTO v_cat FROM public.pz_tournament_categories WHERE id=p_category_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy nội dung thi đấu.'; END IF;
  SELECT * INTO v_tournament FROM public.pz_tournaments WHERE id=v_cat.tournament_id FOR UPDATE;
  IF NOT FOUND OR v_tournament.status NOT IN ('registration_open','in_progress') THEN
    RAISE EXCEPTION 'Chỉ được thêm người khi giải đang mở đăng ký hoặc đang thi đấu.';
  END IF;
  v_late_append := coalesce(v_cat.bracket_locked,false) OR EXISTS(SELECT 1 FROM public.pz_tournament_matches m WHERE m.category_id=p_category_id AND m.stage='knockout');
  -- Trà Đá Vân Trì and other live tournaments can keep accepting roster entries.
  -- Once a KO bracket exists/locks, new entrants are added to the approved roster
  -- only; the already published bracket and its results are never rewritten.
  v_doubles:=right(v_cat.code,8)='_doubles';
  SELECT count(*) INTO v_group_count FROM public.pz_tournament_registrations WHERE category_id=p_category_id AND status IN ('pending','approved');
  IF v_group_count+v_input_count>v_cat.capacity THEN RAISE EXCEPTION 'Danh sách vượt quá sức chứa của nội dung (%).',v_cat.capacity; END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_players) LOOP
    v_name:=left(trim(coalesce(v_item->>'name','')),100);
    v_partner:=left(trim(coalesce(v_item->>'partner_name','')),100);
    v_team:=left(trim(coalesce(v_item->>'team_name','')),120);
    v_label:=upper(left(trim(regexp_replace(trim(coalesce(v_item->>'group_label','')),'^bảng\s*','','i')),24));
    IF v_name='' OR (v_doubles AND v_partner='') OR (NOT v_doubles AND v_partner<>'') THEN
      RAISE EXCEPTION 'Tên vận động viên không hợp lệ hoặc không đúng thể thức đơn/đôi.';
    END IF;
    v_name_key:=lower(regexp_replace(trim(v_name),'\s+',' ','g'));
    v_partner_key:=CASE WHEN v_partner='' THEN '' ELSE lower(regexp_replace(trim(v_partner),'\s+',' ','g')) END;
    IF v_partner_key<>'' AND v_partner_key=v_name_key THEN RAISE EXCEPTION 'Một người không thể đứng tên hai vị trí trong cùng đội.'; END IF;
    IF v_name_key=ANY(v_player_seen) OR (v_partner_key<>'' AND v_partner_key=ANY(v_player_seen)) THEN RAISE EXCEPTION 'Danh sách thêm có vận động viên trùng nhau.'; END IF;
    IF EXISTS(
      SELECT 1
      FROM public.pz_tournament_registrations r
      WHERE r.category_id=p_category_id
        AND r.registration_source='manual'
        AND r.status NOT IN ('cancelled','rejected')
        AND (
          lower(regexp_replace(trim(coalesce(r.manual_player_one_name,'')),'\s+',' ','g'))=v_name_key
          OR (v_partner_key<>'' AND lower(regexp_replace(trim(coalesce(r.manual_player_one_name,'')),'\s+',' ','g'))=v_partner_key)
          OR lower(regexp_replace(trim(coalesce(r.manual_player_two_name,'')),'\s+',' ','g'))=v_name_key
          OR (v_partner_key<>'' AND lower(regexp_replace(trim(coalesce(r.manual_player_two_name,'')),'\s+',' ','g'))=v_partner_key)
        )
    ) THEN
      RAISE EXCEPTION 'Vận động viên % đã có trong danh sách.',v_name;
    END IF;
    v_player_seen:=array_append(v_player_seen,v_name_key);IF v_partner_key<>'' THEN v_player_seen:=array_append(v_player_seen,v_partner_key); END IF;
    v_roster_key:=CASE WHEN v_partner_key<>'' AND v_partner_key<v_name_key THEN v_partner_key||'|'||v_name_key ELSE v_name_key||CASE WHEN v_partner_key<>'' THEN '|'||v_partner_key ELSE '' END END;
    IF v_roster_key=ANY(v_seen) THEN RAISE EXCEPTION 'Đội bị trùng trong danh sách thêm.'; END IF;
    v_seen:=array_append(v_seen,v_roster_key);
    IF EXISTS(SELECT 1 FROM public.pz_tournament_registrations r WHERE r.category_id=p_category_id AND r.registration_source='manual' AND r.manual_roster_key=v_roster_key AND r.status NOT IN ('cancelled','rejected')) THEN
      RAISE EXCEPTION 'Đội % đã được thêm trước đó.',v_name;
    END IF;
    v_dupr:=NULLIF(trim(coalesce(v_item->>'dupr','')),'')::numeric;
    v_partner_dupr:=NULLIF(trim(coalesce(v_item->>'partner_dupr','')),'')::numeric;
    IF (v_dupr IS NOT NULL AND v_dupr NOT BETWEEN 2 AND 8) OR (v_partner_dupr IS NOT NULL AND v_partner_dupr NOT BETWEEN 2 AND 8) THEN
      RAISE EXCEPTION 'DUPR nhập thủ công phải nằm trong khoảng 2.00–8.00.';
    END IF;
    INSERT INTO public.pz_tournament_registrations(
      category_id,player_one_profile_id,player_two_profile_id,team_name,status,
      dupr_at_registration,dupr_snapshot,registration_source,manual_player_one_name,manual_player_two_name,
      manual_player_one_dupr,manual_player_two_dupr,manual_player_one_gender,manual_player_two_gender,manual_roster_key,approved_at
    ) VALUES (
      p_category_id,NULL,NULL,coalesce(nullif(v_team,''),CASE WHEN v_doubles THEN v_name||' / '||v_partner ELSE v_name END),'approved',
      jsonb_build_object('captured_at',now(),'player_one',jsonb_build_object('selected',v_dupr,'source','manual_append'),'player_two',CASE WHEN v_doubles THEN jsonb_build_object('selected',v_partner_dupr,'source','manual_append') ELSE NULL END),
      jsonb_build_object('captured_at',now(),'player_one',jsonb_build_object('selected',v_dupr,'source','manual_append'),'player_two',CASE WHEN v_doubles THEN jsonb_build_object('selected',v_partner_dupr,'source','manual_append') ELSE NULL END),
      'manual',v_name,NULLIF(v_partner,''),v_dupr,v_partner_dupr,NULLIF(left(trim(coalesce(v_item->>'gender','')),12),''),NULLIF(left(trim(coalesce(v_item->>'partner_gender','')),12),''),v_roster_key,now()
    ) RETURNING id INTO v_reg;
    v_added:=v_added+1;

    IF NOT v_late_append THEN
      IF v_label<>'' THEN
        SELECT id INTO v_group FROM public.pz_tournament_groups WHERE category_id=p_category_id AND upper(label)=v_label LIMIT 1;
        IF v_group IS NULL THEN
          INSERT INTO public.pz_tournament_groups(category_id,label,order_no)
          SELECT p_category_id,v_label,coalesce(max(order_no),0)+1 FROM public.pz_tournament_groups WHERE category_id=p_category_id
          RETURNING id INTO v_group;
        END IF;
      ELSE
        SELECT g.id INTO v_group FROM public.pz_tournament_groups g
        LEFT JOIN public.pz_tournament_group_entries e ON e.group_id=g.id
        WHERE g.category_id=p_category_id
        GROUP BY g.id,g.order_no ORDER BY count(e.id),g.order_no LIMIT 1;
      END IF;
      IF v_group IS NULL THEN
        INSERT INTO public.pz_tournament_groups(category_id,label,order_no)
        VALUES(p_category_id,'A',1) RETURNING id INTO v_group;
      END IF;

      SELECT coalesce(max(seed_no),0)+1 INTO v_seed FROM public.pz_tournament_group_entries WHERE group_id=v_group;
      INSERT INTO public.pz_tournament_group_entries(group_id,registration_id,seed_no,dupr_seed)
      VALUES(v_group,v_reg,v_seed,CASE WHEN v_dupr IS NULL THEN v_partner_dupr WHEN v_partner_dupr IS NULL THEN v_dupr ELSE (v_dupr+v_partner_dupr)/2 END);

      SELECT coalesce(array_agg(e.registration_id ORDER BY e.seed_no),'{}'::uuid[]) INTO v_existing
      FROM public.pz_tournament_group_entries e WHERE e.group_id=v_group AND e.registration_id<>v_reg;
      SELECT coalesce(max(match_no),0) INTO v_match_no FROM public.pz_tournament_matches WHERE group_id=v_group AND stage='group';
      FOREACH v_opponent IN ARRAY v_existing LOOP
        v_match_no:=v_match_no+1;
        INSERT INTO public.pz_tournament_matches(category_id,stage,group_id,round_no,match_no,team_a_registration_id,team_b_registration_id)
        VALUES(p_category_id,'group',v_group,1,v_match_no,v_opponent,v_reg);
        v_fixtures:=v_fixtures+1;
        IF v_cat.group_rounds='double' THEN
          v_match_no:=v_match_no+1;
          INSERT INTO public.pz_tournament_matches(category_id,stage,group_id,round_no,match_no,team_a_registration_id,team_b_registration_id)
          VALUES(p_category_id,'group',v_group,2,v_match_no,v_reg,v_opponent);
          v_fixtures:=v_fixtures+1;
        END IF;
      END LOOP;
    END IF;
  END LOOP;

  UPDATE public.pz_tournament_categories SET registration_locked=true WHERE id=p_category_id;
  RETURN jsonb_build_object('ok',true,'appended',v_added,'new_group_fixtures',v_fixtures,
    'pending_group_assignment',v_late_append,
    'preserved_existing_matches',true,'preserved_existing_results',true,
    'note',CASE WHEN v_late_append THEN 'Đã thêm vào danh sách giải đang diễn ra. Sơ đồ Knock-out đã khóa được giữ nguyên; VĐV mới chưa được gán vào nhánh hiện tại.' ELSE 'Đã thêm người; lịch/kết quả cũ được giữ nguyên. Các trận mới được tạo trong bảng đã chọn hoặc bảng ít đội nhất.' END);
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_tournament_record_result_atomic(uuid,integer,integer,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pz_tournament_revert_result_atomic(uuid,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pz_tournament_forfeit_result_atomic(uuid,text,text,text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.pz_admin_append_tournament_roster(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_tournament_record_result_atomic(uuid,integer,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_tournament_revert_result_atomic(uuid,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_tournament_forfeit_result_atomic(uuid,text,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_admin_append_tournament_roster(uuid,jsonb) TO service_role;

DO $realtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_groups; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_group_entries; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_result_audit; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_dupr_events; EXCEPTION WHEN duplicate_object THEN NULL; END;
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_dupr_audit; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END;
$realtime$;

COMMIT;
