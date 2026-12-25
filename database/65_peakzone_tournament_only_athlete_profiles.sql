-- PEAKZONE SQL65: tournament-only athlete profiles for players who have not joined the app.
-- Additive migration. Does NOT create app logins, guest sessions, phone hashes or auth users.
-- Creates a separate competition profile per manually-entered registration participant.
-- Supports DUPR application and rollback for both app-linked and tournament-only athletes.
BEGIN;

DO $precheck$
BEGIN
  IF to_regclass('public.pz_tournament_registrations') IS NULL
     OR to_regclass('public.pz_tournament_categories') IS NULL
     OR to_regclass('public.pz_tournaments') IS NULL
     OR to_regclass('public.pz_tournament_matches') IS NULL
     OR to_regclass('public.pz_tournament_dupr_events') IS NULL
     OR to_regclass('public.pz_tournament_dupr_audit') IS NULL
     OR to_regclass('public.pz_tournament_result_audit') IS NULL
     OR to_regclass('public.pz_community_profiles') IS NULL
     OR to_regclass('public.peakzone_state') IS NULL THEN
    RAISE EXCEPTION 'SQL65 stopped: prerequisite tournament/DUPR tables are missing. Run SQL60 preflight and confirm SQL61/62 first.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_tournament_registrations' AND column_name='registration_source')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_tournament_registrations' AND column_name='manual_player_one_dupr')
     OR NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='pz_tournament_registrations' AND column_name='manual_player_one_name') THEN
    RAISE EXCEPTION 'SQL65 stopped: SQL55 manual roster columns are missing.';
  END IF;
END;
$precheck$;

CREATE TABLE IF NOT EXISTS public.pz_tournament_athlete_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  court_code text NOT NULL,
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 100),
  gender text,
  profile_kind text NOT NULL DEFAULT 'tournament_only' CHECK (profile_kind='tournament_only'),
  source_registration_id uuid NOT NULL,
  participant_slot text NOT NULL CHECK (participant_slot IN ('player_one','player_two')),
  dupr_singles numeric(6,3) NOT NULL DEFAULT 2.000 CHECK (dupr_singles BETWEEN 2.000 AND 8.000),
  dupr_doubles numeric(6,3) NOT NULL DEFAULT 2.000 CHECK (dupr_doubles BETWEEN 2.000 AND 8.000),
  dupr_singles_matches integer NOT NULL DEFAULT 0 CHECK (dupr_singles_matches >= 0),
  dupr_doubles_matches integer NOT NULL DEFAULT 0 CHECK (dupr_doubles_matches >= 0),
  dupr_singles_source text NOT NULL DEFAULT 'baseline_2.000' CHECK (dupr_singles_source IN ('baseline_2.000','organizer_entered','peakzone_engine')),
  dupr_doubles_source text NOT NULL DEFAULT 'baseline_2.000' CHECK (dupr_doubles_source IN ('baseline_2.000','organizer_entered','peakzone_engine')),
  dupr_history jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(dupr_history)='array'),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(source_registration_id,participant_slot)
);

ALTER TABLE public.pz_tournament_registrations
  ADD COLUMN IF NOT EXISTS manual_player_one_athlete_id uuid,
  ADD COLUMN IF NOT EXISTS manual_player_two_athlete_id uuid;

DO $constraints$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pz_tournament_registrations'::regclass AND conname='pz_tournament_reg_manual_one_athlete_fk') THEN
    ALTER TABLE public.pz_tournament_registrations ADD CONSTRAINT pz_tournament_reg_manual_one_athlete_fk FOREIGN KEY(manual_player_one_athlete_id) REFERENCES public.pz_tournament_athlete_profiles(id) ON DELETE RESTRICT;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pz_tournament_registrations'::regclass AND conname='pz_tournament_reg_manual_two_athlete_fk') THEN
    ALTER TABLE public.pz_tournament_registrations ADD CONSTRAINT pz_tournament_reg_manual_two_athlete_fk FOREIGN KEY(manual_player_two_athlete_id) REFERENCES public.pz_tournament_athlete_profiles(id) ON DELETE RESTRICT;
  END IF;
END;
$constraints$;

CREATE INDEX IF NOT EXISTS idx_pz_tournament_athlete_profiles_court_name
  ON public.pz_tournament_athlete_profiles(court_code,lower(display_name));
CREATE INDEX IF NOT EXISTS idx_pz_tournament_athlete_profiles_history
  ON public.pz_tournament_athlete_profiles USING gin(dupr_history);

ALTER TABLE public.pz_tournament_athlete_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pz_tournament_athlete_profiles FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.pz_tournament_athlete_profiles TO service_role;

CREATE OR REPLACE FUNCTION public.pz_tournament_ensure_manual_athlete_profiles()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path=public,pg_temp
AS $trigger$
DECLARE
  v_court text;
  v_code text;
  v_mode text;
  v_rating numeric(6,3);
  v_singles numeric(6,3) := 2.000;
  v_doubles numeric(6,3) := 2.000;
  v_singles_source text := 'baseline_2.000';
  v_doubles_source text := 'baseline_2.000';
  v_name text;
  v_id uuid;
  v_slot text;
  v_gender text;
  v_existing_count integer;
BEGIN
  IF NEW.registration_source IS DISTINCT FROM 'manual' THEN RETURN NEW; END IF;
  SELECT t.court_code,c.code INTO v_court,v_code
  FROM public.pz_tournament_categories c
  JOIN public.pz_tournaments t ON t.id=c.tournament_id
  WHERE c.id=NEW.category_id;
  IF v_court IS NULL OR v_code IS NULL THEN RAISE EXCEPTION 'Không thể tạo hồ sơ VĐV giải đấu: thiếu sân hoặc nội dung.'; END IF;
  v_mode:=CASE WHEN right(v_code,8)='_singles' THEN 'singles' ELSE 'doubles' END;

  v_name:=left(trim(coalesce(NEW.manual_player_one_name,'')),100);
  IF v_name<>'' THEN
    v_gender:=NULLIF(left(trim(coalesce(NEW.manual_player_one_gender,'')),12),'');
    IF v_mode='singles' THEN
      v_rating:=coalesce(NEW.manual_player_one_dupr,2.000);
      IF NEW.manual_player_one_dupr IS NOT NULL THEN v_singles:=v_rating; v_singles_source:='organizer_entered'; END IF;
    ELSE
      v_rating:=coalesce(NEW.manual_player_one_dupr,2.000);
      IF NEW.manual_player_one_dupr IS NOT NULL THEN v_doubles:=v_rating; v_doubles_source:='organizer_entered'; END IF;
    END IF;
    IF NEW.manual_player_one_athlete_id IS NULL THEN
      INSERT INTO public.pz_tournament_athlete_profiles(
        court_code,display_name,gender,source_registration_id,participant_slot,
        dupr_singles,dupr_doubles,dupr_singles_source,dupr_doubles_source
      ) VALUES(v_court,v_name,v_gender,NEW.id,'player_one',v_singles,v_doubles,v_singles_source,v_doubles_source)
      ON CONFLICT(source_registration_id,participant_slot) DO UPDATE SET display_name=EXCLUDED.display_name,gender=EXCLUDED.gender,updated_at=now()
      RETURNING id INTO v_id;
      NEW.manual_player_one_athlete_id:=v_id;
    ELSE
      UPDATE public.pz_tournament_athlete_profiles
      SET display_name=v_name,gender=v_gender,
          dupr_singles=CASE WHEN v_mode='singles' AND dupr_singles_matches=0 AND jsonb_array_length(dupr_history)=0 THEN coalesce(NEW.manual_player_one_dupr,2.000) ELSE dupr_singles END,
          dupr_doubles=CASE WHEN v_mode='doubles' AND dupr_doubles_matches=0 AND jsonb_array_length(dupr_history)=0 THEN coalesce(NEW.manual_player_one_dupr,2.000) ELSE dupr_doubles END,
          dupr_singles_source=CASE WHEN v_mode='singles' AND dupr_singles_matches=0 AND jsonb_array_length(dupr_history)=0 THEN CASE WHEN NEW.manual_player_one_dupr IS NULL THEN 'baseline_2.000' ELSE 'organizer_entered' END ELSE dupr_singles_source END,
          dupr_doubles_source=CASE WHEN v_mode='doubles' AND dupr_doubles_matches=0 AND jsonb_array_length(dupr_history)=0 THEN CASE WHEN NEW.manual_player_one_dupr IS NULL THEN 'baseline_2.000' ELSE 'organizer_entered' END ELSE dupr_doubles_source END,
          updated_at=now()
      WHERE id=NEW.manual_player_one_athlete_id AND source_registration_id=NEW.id AND participant_slot='player_one';
      IF NOT FOUND THEN RAISE EXCEPTION 'Hồ sơ VĐV giải đấu VĐV 1 không khớp đăng ký.'; END IF;
    END IF;
  END IF;

  v_name:=left(trim(coalesce(NEW.manual_player_two_name,'')),100);
  IF v_name<>'' THEN
    v_gender:=NULLIF(left(trim(coalesce(NEW.manual_player_two_gender,'')),12),'');
    v_singles:=2.000; v_doubles:=2.000; v_singles_source:='baseline_2.000'; v_doubles_source:='baseline_2.000';
    IF v_mode='singles' THEN
      v_rating:=coalesce(NEW.manual_player_two_dupr,2.000);
      IF NEW.manual_player_two_dupr IS NOT NULL THEN v_singles:=v_rating; v_singles_source:='organizer_entered'; END IF;
    ELSE
      v_rating:=coalesce(NEW.manual_player_two_dupr,2.000);
      IF NEW.manual_player_two_dupr IS NOT NULL THEN v_doubles:=v_rating; v_doubles_source:='organizer_entered'; END IF;
    END IF;
    IF NEW.manual_player_two_athlete_id IS NULL THEN
      INSERT INTO public.pz_tournament_athlete_profiles(
        court_code,display_name,gender,source_registration_id,participant_slot,
        dupr_singles,dupr_doubles,dupr_singles_source,dupr_doubles_source
      ) VALUES(v_court,v_name,v_gender,NEW.id,'player_two',v_singles,v_doubles,v_singles_source,v_doubles_source)
      ON CONFLICT(source_registration_id,participant_slot) DO UPDATE SET display_name=EXCLUDED.display_name,gender=EXCLUDED.gender,updated_at=now()
      RETURNING id INTO v_id;
      NEW.manual_player_two_athlete_id:=v_id;
    ELSE
      UPDATE public.pz_tournament_athlete_profiles
      SET display_name=v_name,gender=v_gender,
          dupr_singles=CASE WHEN v_mode='singles' AND dupr_singles_matches=0 AND jsonb_array_length(dupr_history)=0 THEN coalesce(NEW.manual_player_two_dupr,2.000) ELSE dupr_singles END,
          dupr_doubles=CASE WHEN v_mode='doubles' AND dupr_doubles_matches=0 AND jsonb_array_length(dupr_history)=0 THEN coalesce(NEW.manual_player_two_dupr,2.000) ELSE dupr_doubles END,
          dupr_singles_source=CASE WHEN v_mode='singles' AND dupr_singles_matches=0 AND jsonb_array_length(dupr_history)=0 THEN CASE WHEN NEW.manual_player_two_dupr IS NULL THEN 'baseline_2.000' ELSE 'organizer_entered' END ELSE dupr_singles_source END,
          dupr_doubles_source=CASE WHEN v_mode='doubles' AND dupr_doubles_matches=0 AND jsonb_array_length(dupr_history)=0 THEN CASE WHEN NEW.manual_player_two_dupr IS NULL THEN 'baseline_2.000' ELSE 'organizer_entered' END ELSE dupr_doubles_source END,
          updated_at=now()
      WHERE id=NEW.manual_player_two_athlete_id AND source_registration_id=NEW.id AND participant_slot='player_two';
      IF NOT FOUND THEN RAISE EXCEPTION 'Hồ sơ VĐV giải đấu VĐV 2 không khớp đăng ký.'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$trigger$;
REVOKE ALL ON FUNCTION public.pz_tournament_ensure_manual_athlete_profiles() FROM PUBLIC,anon,authenticated,service_role;
DROP TRIGGER IF EXISTS trg_pz_tournament_ensure_manual_athlete_profiles ON public.pz_tournament_registrations;
CREATE TRIGGER trg_pz_tournament_ensure_manual_athlete_profiles
BEFORE INSERT OR UPDATE ON public.pz_tournament_registrations
FOR EACH ROW EXECUTE FUNCTION public.pz_tournament_ensure_manual_athlete_profiles();

-- Backfill existing manual registrations. Each registration participant receives a stable tournament-only profile.
UPDATE public.pz_tournament_registrations
SET manual_player_one_name=manual_player_one_name
WHERE registration_source='manual'
  AND (manual_player_one_athlete_id IS NULL OR (manual_player_two_name IS NOT NULL AND manual_player_two_athlete_id IS NULL));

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
  v_kinds text[];
  v_slots jsonb;
  v_participant jsonb;
  v_kind text;
  v_athlete public.pz_tournament_athlete_profiles%ROWTYPE;
  v_event_previous jsonb;
  v_history_item jsonb;
  v_has_app boolean := false;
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
  IF v_existing_found AND v_existing.status='applied' THEN
    IF v_existing.score_a=p_score_a AND v_existing.score_b=p_score_b THEN
      RETURN jsonb_build_object('ok',true,'already_applied',true,'dupr_status',v_existing.status,'event_id',v_existing.id);
    END IF;
    RAISE EXCEPTION 'Trận đã có kết quả/DUPR. Hãy hoàn tác kết quả trước khi nhập tỷ số mới.' USING ERRCODE='23505';
  ELSIF v_existing_found AND v_existing.status='skipped_unlinked' THEN
    IF v_existing.score_a<>p_score_a OR v_existing.score_b<>p_score_b THEN
      RAISE EXCEPTION 'Kết quả đã lưu nhưng DUPR chưa tính. Hãy giữ nguyên tỷ số để thử liên kết/tính lại; muốn sửa tỷ số phải hoàn tác trước.' USING ERRCODE='23505';
    END IF;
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

  -- Resolve every participant to either a PEAKZONE app profile or a tournament-only athlete profile.
  -- A tournament-only profile is NOT an app login and has no phone/auth identity.
  v_ids := ARRAY[]::uuid[];
  v_sides := ARRAY[]::text[];
  v_kinds := ARRAY[]::text[];
  v_ids := array_append(v_ids,CASE WHEN v_reg_a.registration_source='manual' THEN v_reg_a.manual_player_one_athlete_id ELSE v_reg_a.player_one_profile_id END);
  v_sides := array_append(v_sides,'A');
  v_kinds := array_append(v_kinds,CASE WHEN v_reg_a.registration_source='manual' THEN 'tournament_only' ELSE 'community' END);
  IF v_mode='doubles' THEN
    v_ids := array_append(v_ids,CASE WHEN v_reg_a.registration_source='manual' THEN v_reg_a.manual_player_two_athlete_id ELSE v_reg_a.player_two_profile_id END);
    v_sides := array_append(v_sides,'A');
    v_kinds := array_append(v_kinds,CASE WHEN v_reg_a.registration_source='manual' THEN 'tournament_only' ELSE 'community' END);
  END IF;
  v_ids := array_append(v_ids,CASE WHEN v_reg_b.registration_source='manual' THEN v_reg_b.manual_player_one_athlete_id ELSE v_reg_b.player_one_profile_id END);
  v_sides := array_append(v_sides,'B');
  v_kinds := array_append(v_kinds,CASE WHEN v_reg_b.registration_source='manual' THEN 'tournament_only' ELSE 'community' END);
  IF v_mode='doubles' THEN
    v_ids := array_append(v_ids,CASE WHEN v_reg_b.registration_source='manual' THEN v_reg_b.manual_player_two_athlete_id ELSE v_reg_b.player_two_profile_id END);
    v_sides := array_append(v_sides,'B');
    v_kinds := array_append(v_kinds,CASE WHEN v_reg_b.registration_source='manual' THEN 'tournament_only' ELSE 'community' END);
  END IF;
  IF EXISTS (SELECT 1 FROM unnest(v_ids) AS x(id) WHERE id IS NULL) THEN
    v_status := 'skipped_unlinked';
    v_skip := 'Một hoặc nhiều VĐV chưa có hồ sơ PEAKZONE hoặc hồ sơ vận động viên giải đấu. Hãy tạo/khôi phục hồ sơ rồi thử tính lại.';
  ELSIF (SELECT count(DISTINCT x) FROM unnest(v_ids) AS ids(x)) <> cardinality(v_ids) THEN
    RAISE EXCEPTION 'Một vận động viên không thể xuất hiện ở hai vị trí trong cùng trận.' USING ERRCODE='23514';
  ELSE
    v_has_app := EXISTS (SELECT 1 FROM unnest(v_kinds) AS k(kind) WHERE kind='community');
    IF v_has_app THEN
      SELECT data INTO v_state_data FROM public.peakzone_state
      WHERE upper(trim(court_code))=upper(trim(v_tournament.court_code))
      FOR UPDATE;
      IF v_state_data IS NULL THEN
        v_status := 'skipped_unlinked';
        v_skip := 'Không tìm thấy bản ghi peakzone_state cho sân; hồ sơ giải đấu vẫn được giữ nguyên.';
      ELSE
        v_players := CASE WHEN jsonb_typeof(v_state_data->'state')='object'
          THEN v_state_data->'state'->'players' ELSE v_state_data->'players' END;
        IF jsonb_typeof(v_players)<>'array' THEN
          v_status := 'skipped_unlinked';
          v_skip := 'Danh sách players trong peakzone_state không hợp lệ; không cập nhật DUPR.';
        END IF;
      END IF;
    END IF;

    IF v_status='applied' THEN
      FOR v_i IN 1..cardinality(v_ids) LOOP
        v_profile_id := v_ids[v_i];
        v_side := v_sides[v_i];
        v_kind := v_kinds[v_i];
        v_rating_field := CASE WHEN v_mode='singles' THEN 'duprSingles' ELSE 'duprDoubles' END;
        v_matches_field := CASE WHEN v_mode='singles' THEN 'duprSinglesMatches' ELSE 'duprDoublesMatches' END;
        IF v_kind='tournament_only' THEN
          SELECT * INTO v_athlete
          FROM public.pz_tournament_athlete_profiles
          WHERE id=v_profile_id AND upper(trim(court_code))=upper(trim(v_tournament.court_code))
          FOR UPDATE;
          IF NOT FOUND THEN
            v_status := 'skipped_unlinked';
            v_skip := 'Không tìm thấy hồ sơ VĐV giải đấu đã liên kết với đăng ký.';
            EXIT;
          END IF;
          v_rating := CASE WHEN v_mode='singles' THEN v_athlete.dupr_singles ELSE v_athlete.dupr_doubles END;
          v_count := CASE WHEN v_mode='singles' THEN v_athlete.dupr_singles_matches ELSE v_athlete.dupr_doubles_matches END;
          v_phone_hash := NULL;
          v_updates := v_updates || jsonb_build_array(jsonb_build_object(
            'profile_kind','tournament_only','profile_id',v_profile_id,'athlete_profile_id',v_profile_id,
            'side',v_side,'player_name',v_athlete.display_name,'rating_field',v_rating_field,'matches_field',v_matches_field,
            'rating_before',v_rating,'matches_before',v_count,'rating_present',true,'matches_present',true,
            'rating_source_before',CASE WHEN v_mode='singles' THEN v_athlete.dupr_singles_source ELSE v_athlete.dupr_doubles_source END
          ));
        ELSE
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
          v_rating := CASE
            WHEN coalesce(v_player->>v_rating_field,'') ~ '^\d+(\.\d+)?$' THEN (v_player->>v_rating_field)::numeric
            WHEN v_mode='doubles' AND coalesce(v_player->>'dupr','') ~ '^\d+(\.\d+)?$' THEN (v_player->>'dupr')::numeric
            ELSE 2.000 END;
          v_count := CASE WHEN coalesce(v_player->>v_matches_field,'') ~ '^\d+$' THEN (v_player->>v_matches_field)::integer ELSE 0 END;
          IF v_rating < 2 OR v_rating > 8 THEN
            v_status := 'skipped_unlinked';
            v_skip := 'Điểm nền của một vận động viên nằm ngoài giới hạn 2.000–8.000; không cập nhật một phần đội.';
            EXIT;
          END IF;
          v_updates := v_updates || jsonb_build_array(jsonb_build_object(
            'profile_kind','community','profile_id',v_profile_id,'phone_hash',v_phone_hash,'side',v_side,
            'player_name',coalesce(v_player->>'name',v_player->>'displayName','Vận động viên'),
            'rating_field',v_rating_field,'matches_field',v_matches_field,
            'rating_before',v_rating,'matches_before',v_count,
            'rating_present',v_player ? v_rating_field,'matches_present',v_player ? v_matches_field,
            'legacy_before',v_player->'dupr','legacy_present',v_player ? 'dupr'
          ));
        END IF;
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
  v_event_previous:=CASE WHEN v_existing_found AND v_existing.status='skipped_unlinked' THEN coalesce(v_existing.previous_result,v_old_result) ELSE v_old_result END;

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
        previous_result=v_event_previous,applied_at=CASE WHEN v_status='applied' THEN now() ELSE NULL END,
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
        'margin_multiplier',v_m,'winner_registration_id',v_winner),v_event_previous,
      CASE WHEN v_status='applied' THEN now() ELSE NULL END
    ) RETURNING id INTO v_previous_event;
  END IF;

  IF v_status='applied' THEN
    v_work_players:=v_players;
    FOR v_update IN SELECT value FROM jsonb_array_elements(v_updates) LOOP
      v_history_item:=jsonb_build_object(
        'id','dupr:'||p_match_id::text||':'||(v_update->>'profile_id'),
        'matchId',p_match_id::text,'source','tournament','mode',v_mode,'playedAt',now(),
        'result',v_update->>'result','score',jsonb_build_object('a',p_score_a,'b',p_score_b),
        'ratingBefore',(v_update->>'rating_before')::numeric,'ratingAfter',(v_update->>'rating_after')::numeric,
        'delta',(v_update->>'delta')::numeric,'k',(v_update->>'k')::numeric,
        'expectedWinProbability',(v_update->>'expected_win_probability')::numeric,
        'marginMultiplier',round(v_m,6),'algorithmVersion','peakzone-dupr-v1.2.0'
      );
      IF coalesce(v_update->>'profile_kind','community')='tournament_only' THEN
        IF v_mode='singles' THEN
          UPDATE public.pz_tournament_athlete_profiles
          SET dupr_singles=(v_update->>'rating_after')::numeric,
              dupr_singles_matches=(v_update->>'matches_after')::integer,
              dupr_singles_source='peakzone_engine',
              dupr_history=coalesce(dupr_history,'[]'::jsonb)||jsonb_build_array(v_history_item),
              updated_at=now()
          WHERE id=(v_update->>'athlete_profile_id')::uuid;
        ELSE
          UPDATE public.pz_tournament_athlete_profiles
          SET dupr_doubles=(v_update->>'rating_after')::numeric,
              dupr_doubles_matches=(v_update->>'matches_after')::integer,
              dupr_doubles_source='peakzone_engine',
              dupr_history=coalesce(dupr_history,'[]'::jsonb)||jsonb_build_array(v_history_item),
              updated_at=now()
          WHERE id=(v_update->>'athlete_profile_id')::uuid;
        END IF;
      ELSE
        SELECT e.player INTO v_player FROM jsonb_array_elements(v_work_players) AS e(player)
        WHERE encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(coalesce(e.player->>'phone',''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=v_update->>'phone_hash'
        LIMIT 1;
        IF v_player IS NULL THEN RAISE EXCEPTION 'Không tìm thấy hồ sơ PEAKZONE khi ghi DUPR; giao dịch đã được rollback.'; END IF;
        v_history:=coalesce(v_player->'duprHistory','[]'::jsonb)||jsonb_build_array(v_history_item);
        SELECT coalesce(jsonb_agg(
          CASE WHEN encode(extensions.digest(convert_to('peakzone:phone:'||regexp_replace(coalesce(p->>'phone',''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')=v_update->>'phone_hash'
            THEN (p || jsonb_build_object(v_update->>'rating_field',(v_update->>'rating_after')::numeric,
                   v_update->>'matches_field',(v_update->>'matches_after')::integer,'duprHistory',v_history))
                 || CASE WHEN v_mode='doubles' THEN jsonb_build_object('dupr',(v_update->>'rating_after')::numeric) ELSE '{}'::jsonb END
            ELSE p END ORDER BY ord
        ),'[]'::jsonb) INTO v_new_players
        FROM jsonb_array_elements(v_work_players) WITH ORDINALITY AS x(p,ord);
        v_work_players:=v_new_players;
      END IF;
    END LOOP;
    IF v_has_app THEN
      IF jsonb_typeof(v_state_data->'state')='object' THEN
        v_state_data:=jsonb_set(v_state_data,'{state,players}',v_work_players,true);
      ELSE
        v_state_data:=jsonb_set(v_state_data,'{players}',v_work_players,true);
      END IF;
      UPDATE public.peakzone_state SET data=v_state_data,revision=coalesce(revision,0)+1,updated_at=now()
      WHERE upper(trim(court_code))=upper(trim(v_tournament.court_code));
    END IF;
  END IF;

  INSERT INTO public.pz_tournament_result_audit(match_id,changed_by,old_result,new_result)
  VALUES(p_match_id,left(coalesce(p_changed_by,'owner'),80),v_old_result,
    jsonb_build_object('score_a',p_score_a,'score_b',p_score_b,'status','completed','winner_registration_id',v_winner,'dupr_status',v_status));
  INSERT INTO public.pz_tournament_dupr_audit(match_id,event_id,action,changed_by,details)
  VALUES(p_match_id,v_previous_event,CASE WHEN v_status='applied' AND v_existing_found AND v_existing.status='skipped_unlinked' THEN 'reapply' WHEN v_status='applied' THEN 'apply' ELSE 'skip' END,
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
  v_has_app boolean := false;
  v_manual_profile public.pz_tournament_athlete_profiles%ROWTYPE;
  v_profile_kind text;
  v_athlete_id uuid;
  v_rating_field text;
  v_matches_field text;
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
    v_has_app:=EXISTS(
      SELECT 1 FROM jsonb_array_elements(coalesce(v_event.calculation->'player_updates','[]'::jsonb)) u(value)
      WHERE coalesce(u.value->>'profile_kind','community')<>'tournament_only'
    );
    IF v_has_app THEN
      SELECT data INTO v_data FROM public.peakzone_state WHERE upper(trim(court_code))=upper(trim(v_event.court_code)) FOR UPDATE;
      IF v_data IS NULL THEN RAISE EXCEPTION 'Không tìm thấy peakzone_state để hoàn tác DUPR.'; END IF;
      v_players:=CASE WHEN jsonb_typeof(v_data->'state')='object' THEN v_data->'state'->'players' ELSE v_data->'players' END;
      IF jsonb_typeof(v_players)<>'array' THEN RAISE EXCEPTION 'Danh sách VĐV không hợp lệ; không thể hoàn tác DUPR.'; END IF;
      v_work:=v_players;
    END IF;
    FOR v_update IN SELECT value FROM jsonb_array_elements(coalesce(v_event.calculation->'player_updates','[]'::jsonb)) LOOP
      v_profile_kind:=coalesce(v_update->>'profile_kind','community');
      IF v_profile_kind='tournament_only' THEN
        v_athlete_id:=coalesce(v_update->>'athlete_profile_id',v_update->>'profile_id')::uuid;
        SELECT * INTO v_manual_profile FROM public.pz_tournament_athlete_profiles WHERE id=v_athlete_id FOR UPDATE;
        IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy hồ sơ VĐV giải đấu để hoàn tác; dữ liệu được giữ nguyên.'; END IF;
        SELECT h INTO v_last FROM jsonb_array_elements(coalesce(v_manual_profile.dupr_history,'[]'::jsonb)) WITH ORDINALITY x(h,ord) ORDER BY ord DESC LIMIT 1;
        IF v_last->>'matchId' IS DISTINCT FROM p_match_id::text THEN
          RAISE EXCEPTION 'VĐV đã có trận DUPR mới hơn. Hãy hoàn tác các trận mới hơn trước.';
        END IF;
        v_history:=coalesce((SELECT jsonb_agg(h ORDER BY ord) FROM jsonb_array_elements(coalesce(v_manual_profile.dupr_history,'[]'::jsonb)) WITH ORDINALITY x(h,ord) WHERE h->>'matchId'<>p_match_id::text),'[]'::jsonb);
        v_rating_field:=v_update->>'rating_field';
        v_matches_field:=v_update->>'matches_field';
        IF v_rating_field='duprSingles' THEN
          UPDATE public.pz_tournament_athlete_profiles
          SET dupr_singles=(v_update->>'rating_before')::numeric,
              dupr_singles_matches=(v_update->>'matches_before')::integer,
              dupr_singles_source=coalesce(nullif(v_update->>'rating_source_before',''),'baseline_2.000'),
              dupr_history=v_history,updated_at=now()
          WHERE id=v_athlete_id;
        ELSE
          UPDATE public.pz_tournament_athlete_profiles
          SET dupr_doubles=(v_update->>'rating_before')::numeric,
              dupr_doubles_matches=(v_update->>'matches_before')::integer,
              dupr_doubles_source=coalesce(nullif(v_update->>'rating_source_before',''),'baseline_2.000'),
              dupr_history=v_history,updated_at=now()
          WHERE id=v_athlete_id;
        END IF;
      ELSE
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
      END IF;
    END LOOP;
    IF v_has_app THEN
      IF jsonb_typeof(v_data->'state')='object' THEN v_data:=jsonb_set(v_data,'{state,players}',v_work,true);
      ELSE v_data:=jsonb_set(v_data,'{players}',v_work,true); END IF;
      UPDATE public.peakzone_state SET data=v_data,revision=coalesce(revision,0)+1,updated_at=now()
      WHERE upper(trim(court_code))=upper(trim(v_event.court_code));
    END IF;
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

REVOKE ALL ON FUNCTION public.pz_tournament_record_result_atomic(uuid,integer,integer,text,text) FROM PUBLIC,anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_tournament_revert_result_atomic(uuid,text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.pz_tournament_record_result_atomic(uuid,integer,integer,text,text) TO service_role;
GRANT EXECUTE ON FUNCTION public.pz_tournament_revert_result_atomic(uuid,text,text) TO service_role;

DO $realtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname='supabase_realtime') THEN
    BEGIN ALTER PUBLICATION supabase_realtime ADD TABLE public.pz_tournament_athlete_profiles; EXCEPTION WHEN duplicate_object THEN NULL; END;
  END IF;
END;
$realtime$;

COMMIT;
