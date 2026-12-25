-- PEAKZONE SQL55: manual tournament roster import and pre-assigned groups.
-- Additive migration. Existing PEAKZONE profiles and existing tournament registrations are preserved.
-- Run after SQL45 and SQL54. Edge Function calls the RPC using service_role only.
BEGIN;

ALTER TABLE public.pz_tournament_registrations
  ALTER COLUMN player_one_profile_id DROP NOT NULL;

ALTER TABLE public.pz_tournament_registrations
  ADD COLUMN IF NOT EXISTS registration_source text NOT NULL DEFAULT 'player',
  ADD COLUMN IF NOT EXISTS manual_player_one_name text,
  ADD COLUMN IF NOT EXISTS manual_player_two_name text,
  ADD COLUMN IF NOT EXISTS manual_player_one_dupr numeric(4,2),
  ADD COLUMN IF NOT EXISTS manual_player_two_dupr numeric(4,2),
  ADD COLUMN IF NOT EXISTS manual_player_one_gender text,
  ADD COLUMN IF NOT EXISTS manual_player_two_gender text,
  ADD COLUMN IF NOT EXISTS manual_roster_key text;

DO $migration$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.pz_tournament_registrations'::regclass
      AND conname='pz_tournament_registrations_source_check'
  ) THEN
    ALTER TABLE public.pz_tournament_registrations
      ADD CONSTRAINT pz_tournament_registrations_source_check
      CHECK (registration_source IN ('player','manual'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.pz_tournament_registrations'::regclass
      AND conname='pz_tournament_registrations_player_profile_check'
  ) THEN
    ALTER TABLE public.pz_tournament_registrations
      ADD CONSTRAINT pz_tournament_registrations_player_profile_check
      CHECK (registration_source <> 'player' OR player_one_profile_id IS NOT NULL);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.pz_tournament_registrations'::regclass
      AND conname='pz_tournament_registrations_manual_name_check'
  ) THEN
    ALTER TABLE public.pz_tournament_registrations
      ADD CONSTRAINT pz_tournament_registrations_manual_name_check
      CHECK (registration_source <> 'manual' OR length(trim(coalesce(manual_player_one_name,''))) BETWEEN 1 AND 100);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid='public.pz_tournament_registrations'::regclass
      AND conname='pz_tournament_registrations_manual_dupr_check'
  ) THEN
    ALTER TABLE public.pz_tournament_registrations
      ADD CONSTRAINT pz_tournament_registrations_manual_dupr_check
      CHECK (
        (manual_player_one_dupr IS NULL OR manual_player_one_dupr BETWEEN 2.00 AND 8.00)
        AND (manual_player_two_dupr IS NULL OR manual_player_two_dupr BETWEEN 2.00 AND 8.00)
      );
  END IF;
END;
$migration$;

CREATE UNIQUE INDEX IF NOT EXISTS idx_pz_tournament_manual_roster_key
  ON public.pz_tournament_registrations(category_id, manual_roster_key)
  WHERE registration_source='manual'
    AND manual_roster_key IS NOT NULL
    AND status NOT IN ('cancelled','rejected');

CREATE INDEX IF NOT EXISTS idx_pz_tournament_manual_roster_source
  ON public.pz_tournament_registrations(category_id, registration_source, status);

CREATE OR REPLACE FUNCTION public.pz_admin_import_tournament_roster(
  p_category_id uuid,
  p_players jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_category record;
  v_item jsonb;
  v_name text;
  v_partner text;
  v_team text;
  v_group_label text;
  v_gender text;
  v_partner_gender text;
  v_dupr_text text;
  v_partner_dupr_text text;
  v_dupr numeric(4,2);
  v_partner_dupr numeric(4,2);
  v_name_key text;
  v_partner_key text;
  v_roster_key text;
  v_snapshot jsonb;
  v_group_id uuid;
  v_registration_id uuid;
  v_order_no integer;
  v_seed_no integer;
  v_existing_count integer;
  v_input_count integer;
  v_added integer := 0;
  v_assigned integer := 0;
  v_groups_created integer := 0;
  v_group_count integer := 0;
  v_is_doubles boolean;
  v_has_results boolean;
  v_keys text[] := ARRAY[]::text[];
  v_player_keys text[] := ARRAY[]::text[];
BEGIN
  SELECT c.id,c.code,c.capacity,c.registration_locked,c.bracket_locked,c.tournament_id,t.status AS tournament_status
    INTO v_category
  FROM public.pz_tournament_categories c
  JOIN public.pz_tournaments t ON t.id=c.tournament_id
  WHERE c.id=p_category_id
  FOR UPDATE OF c;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy nội dung thi đấu.'; END IF;
  IF v_category.tournament_status IN ('completed','cancelled') THEN
    RAISE EXCEPTION 'Giải đã kết thúc hoặc đã hủy; không thể nhập thêm vận động viên.';
  END IF;
  IF v_category.bracket_locked THEN RAISE EXCEPTION 'Sơ đồ Knock-out đã khóa; không thể thay đổi danh sách vận động viên.'; END IF;
  IF p_players IS NULL OR jsonb_typeof(p_players)<>'array' THEN RAISE EXCEPTION 'Danh sách vận động viên không hợp lệ.'; END IF;
  v_input_count := jsonb_array_length(p_players);
  IF v_input_count<1 OR v_input_count>512 THEN RAISE EXCEPTION 'Mỗi lần nhập từ 1 đến 512 đội/vận động viên.'; END IF;
  v_is_doubles := right(v_category.code,8) = '_doubles';

  SELECT count(*) INTO v_existing_count
  FROM public.pz_tournament_registrations
  WHERE category_id=p_category_id AND status IN ('pending','approved');
  IF v_existing_count + v_input_count > v_category.capacity THEN
    RAISE EXCEPTION 'Danh sách vượt quá sức chứa của nội dung (%).', v_category.capacity;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.pz_tournament_matches m
    WHERE m.category_id=p_category_id
      AND ((m.stage='group' AND m.status IN ('completed','forfeit'))
        OR (m.stage='knockout' AND NOT m.is_bye AND m.status IN ('completed','forfeit'))
        OR m.score_a IS NOT NULL OR m.score_b IS NOT NULL)
  ) INTO v_has_results;
  IF v_has_results THEN RAISE EXCEPTION 'Đã có kết quả/tỷ số; không thể nhập lại danh sách để tránh sai lịch và bảng xếp hạng.'; END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_players)
  LOOP
    v_name := left(trim(coalesce(v_item->>'name','')),100);
    v_partner := left(trim(coalesce(v_item->>'partner_name','')),100);
    v_team := left(trim(coalesce(v_item->>'team_name','')),120);
    v_group_label := upper(left(trim(regexp_replace(trim(coalesce(v_item->>'group_label','')),'^bảng\s*','','i')),24));
    v_gender := lower(left(trim(coalesce(v_item->>'gender','')),12));
    v_partner_gender := lower(left(trim(coalesce(v_item->>'partner_gender','')),12));
    v_dupr_text := nullif(trim(coalesce(v_item->>'dupr','')),'');
    v_partner_dupr_text := nullif(trim(coalesce(v_item->>'partner_dupr','')),'');

    IF length(v_name)<1 THEN RAISE EXCEPTION 'Có dòng thiếu tên vận động viên.'; END IF;
    IF v_is_doubles AND length(v_partner)<1 THEN RAISE EXCEPTION 'Nội dung đôi cần nhập đủ tên vận động viên thứ hai.'; END IF;
    IF NOT v_is_doubles AND length(v_partner)>0 THEN RAISE EXCEPTION 'Nội dung đơn không nhận tên đồng đội; hãy chọn đúng nội dung đôi.'; END IF;
    IF v_dupr_text IS NOT NULL AND v_dupr_text !~ '^([2-7](\.[0-9]{1,2})?|8(\.0{1,2})?)$' THEN
      RAISE EXCEPTION 'Điểm DUPR của % phải nằm trong khoảng 2.00 đến 8.00.', v_name;
    END IF;
    IF v_partner_dupr_text IS NOT NULL AND v_partner_dupr_text !~ '^([2-7](\.[0-9]{1,2})?|8(\.0{1,2})?)$' THEN
      RAISE EXCEPTION 'Điểm DUPR của % phải nằm trong khoảng 2.00 đến 8.00.', v_partner;
    END IF;
    v_dupr := CASE WHEN v_dupr_text IS NULL THEN NULL ELSE v_dupr_text::numeric(4,2) END;
    v_partner_dupr := CASE WHEN v_partner_dupr_text IS NULL THEN NULL ELSE v_partner_dupr_text::numeric(4,2) END;

    v_name_key := lower(regexp_replace(trim(v_name),'\s+',' ','g'));
    v_partner_key := CASE WHEN v_partner='' THEN '' ELSE lower(regexp_replace(trim(v_partner),'\s+',' ','g')) END;
    IF v_partner_key<>'' AND v_partner_key=v_name_key THEN RAISE EXCEPTION 'Một vận động viên không thể đứng tên cả hai vị trí trong cùng một đội.'; END IF;
    IF v_name_key=ANY(v_player_keys) OR (v_partner_key<>'' AND v_partner_key=ANY(v_player_keys)) THEN
      RAISE EXCEPTION 'Một vận động viên đang xuất hiện nhiều lần trong danh sách vừa nhập: %.', v_name;
    END IF;
    IF EXISTS (
      SELECT 1 FROM public.pz_tournament_registrations r
      WHERE r.category_id=p_category_id AND r.registration_source='manual'
        AND r.status NOT IN ('cancelled','rejected')
        AND (
          lower(regexp_replace(trim(coalesce(r.manual_player_one_name,'')),'\s+',' ','g'))=v_name_key
          OR lower(regexp_replace(trim(coalesce(r.manual_player_two_name,'')),'\s+',' ','g'))=v_name_key
          OR (v_partner_key<>'' AND (
            lower(regexp_replace(trim(coalesce(r.manual_player_one_name,'')),'\s+',' ','g'))=v_partner_key
            OR lower(regexp_replace(trim(coalesce(r.manual_player_two_name,'')),'\s+',' ','g'))=v_partner_key
          ))
        )
    ) THEN RAISE EXCEPTION 'Một vận động viên trong dòng % đã có trong danh sách nhập trước đó.', v_name; END IF;
    v_player_keys := array_append(v_player_keys,v_name_key);
    IF v_partner_key<>'' THEN v_player_keys := array_append(v_player_keys,v_partner_key); END IF;
    IF v_partner_key<>'' AND v_partner_key<v_name_key THEN
      v_roster_key := v_partner_key || '|' || v_name_key;
    ELSE
      v_roster_key := v_name_key || CASE WHEN v_partner_key<>'' THEN '|' || v_partner_key ELSE '' END;
    END IF;
    IF v_roster_key = ANY(v_keys) THEN RAISE EXCEPTION 'Danh sách nhập có vận động viên/đội bị trùng: %.', v_name; END IF;
    v_keys := array_append(v_keys,v_roster_key);
    IF EXISTS (
      SELECT 1 FROM public.pz_tournament_registrations r
      WHERE r.category_id=p_category_id AND r.registration_source='manual'
        AND r.manual_roster_key=v_roster_key AND r.status NOT IN ('cancelled','rejected')
    ) THEN RAISE EXCEPTION 'Vận động viên/đội % đã có trong danh sách của nội dung này.', v_name; END IF;

    IF v_partner_key<>'' AND v_dupr IS NOT NULL AND v_partner_dupr IS NOT NULL THEN
      v_snapshot := jsonb_build_object('captured_at',now(),
        'player_one',jsonb_build_object('selected',v_dupr,'singles',CASE WHEN right(v_category.code,8)='_singles' THEN v_dupr ELSE NULL END,'doubles',CASE WHEN right(v_category.code,8)='_doubles' THEN v_dupr ELSE NULL END,'gender',nullif(v_gender,''),'source','manual_import','default_applied',false),
        'player_two',jsonb_build_object('selected',v_partner_dupr,'singles',CASE WHEN right(v_category.code,8)='_singles' THEN v_partner_dupr ELSE NULL END,'doubles',CASE WHEN right(v_category.code,8)='_doubles' THEN v_partner_dupr ELSE NULL END,'gender',nullif(v_partner_gender,''),'source','manual_import','default_applied',false));
    ELSE
      v_snapshot := jsonb_build_object('captured_at',now(),
        'player_one',jsonb_build_object('selected',v_dupr,'singles',CASE WHEN right(v_category.code,8)='_singles' THEN v_dupr ELSE NULL END,'doubles',CASE WHEN right(v_category.code,8)='_doubles' THEN v_dupr ELSE NULL END,'gender',nullif(v_gender,''),'source','manual_import','default_applied',false),
        'player_two',CASE WHEN v_partner_key<>'' THEN jsonb_build_object('selected',v_partner_dupr,'singles',CASE WHEN right(v_category.code,8)='_singles' THEN v_partner_dupr ELSE NULL END,'doubles',CASE WHEN right(v_category.code,8)='_doubles' THEN v_partner_dupr ELSE NULL END,'gender',nullif(v_partner_gender,''),'source','manual_import','default_applied',false) ELSE NULL END);
    END IF;

    INSERT INTO public.pz_tournament_registrations(
      category_id,player_one_profile_id,player_two_profile_id,team_name,status,
      dupr_at_registration,dupr_snapshot,registration_source,
      manual_player_one_name,manual_player_two_name,manual_player_one_dupr,manual_player_two_dupr,
      manual_player_one_gender,manual_player_two_gender,manual_roster_key,approved_at
    ) VALUES (
      p_category_id,NULL,NULL,
      coalesce(nullif(v_team,''),CASE WHEN v_partner_key<>'' THEN v_name || ' / ' || v_partner ELSE v_name END),
      'approved',v_snapshot,v_snapshot,'manual',v_name,nullif(v_partner,''),v_dupr,v_partner_dupr,
      nullif(v_gender,''),nullif(v_partner_gender,''),v_roster_key,now()
    ) RETURNING id INTO v_registration_id;
    v_added := v_added + 1;

    IF v_group_label<>'' THEN
      SELECT id INTO v_group_id FROM public.pz_tournament_groups
      WHERE category_id=p_category_id AND upper(label)=v_group_label LIMIT 1;
      IF v_group_id IS NULL THEN
        SELECT coalesce(max(order_no),0)+1 INTO v_order_no FROM public.pz_tournament_groups WHERE category_id=p_category_id;
        IF v_order_no>64 THEN RAISE EXCEPTION 'Mỗi nội dung tối đa 64 bảng.'; END IF;
        INSERT INTO public.pz_tournament_groups(category_id,label,order_no)
        VALUES(p_category_id,v_group_label,v_order_no) RETURNING id INTO v_group_id;
        v_groups_created := v_groups_created + 1;
      END IF;
      SELECT coalesce(max(seed_no),0)+1 INTO v_seed_no FROM public.pz_tournament_group_entries WHERE group_id=v_group_id;
      INSERT INTO public.pz_tournament_group_entries(group_id,registration_id,seed_no,dupr_seed)
      VALUES(v_group_id,v_registration_id,v_seed_no,
        CASE WHEN v_dupr IS NULL THEN v_partner_dupr WHEN v_partner_dupr IS NULL THEN v_dupr ELSE (v_dupr+v_partner_dupr)/2 END);
      v_assigned := v_assigned + 1;
    END IF;
  END LOOP;

  -- Roster changes invalidate only unplayed fixtures; historical results were rejected above.
  DELETE FROM public.pz_tournament_matches WHERE category_id=p_category_id AND stage IN ('group','knockout');
  SELECT count(*) INTO v_group_count FROM public.pz_tournament_groups WHERE category_id=p_category_id;
  UPDATE public.pz_tournament_categories
  SET registration_locked=false,bracket_locked=false,group_count=v_group_count
  WHERE id=p_category_id;

  RETURN jsonb_build_object(
    'ok',true,'imported',v_added,'assigned_to_existing_groups',v_assigned,
    'groups_created',v_groups_created,'group_count',v_group_count,
    'registration_reopened',true,'next_step','Khóa danh sách, sau đó lưu phân bảng để tạo lại lịch vòng bảng.'
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_admin_import_tournament_roster(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_admin_import_tournament_roster(uuid,jsonb) TO service_role;

COMMIT;
