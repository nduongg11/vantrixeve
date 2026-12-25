-- PEAKZONE SQL54: safe owner-only manual assignment of approved registrations to existing groups.
-- Run after SQL45. Called only by the pz-tournaments Edge Function using service_role.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_admin_save_tournament_group_assignments(
  p_category_id uuid,
  p_assignments jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_category record;
  v_approved_count integer;
  v_assignment_count integer;
  v_distinct_count integer;
  v_group_count integer;
  v_match_count integer := 0;
  v_group record;
  v_ids uuid[];
  v_n integer;
  v_i integer;
  v_j integer;
  v_match_no integer := 0;
BEGIN
  SELECT c.id,c.group_rounds,c.registration_locked,c.bracket_locked
    INTO v_category
  FROM public.pz_tournament_categories c
  WHERE c.id=p_category_id
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Không tìm thấy nội dung thi đấu.'; END IF;
  IF NOT v_category.registration_locked THEN
    RAISE EXCEPTION 'Hãy khóa danh sách đăng ký trước khi chỉnh sửa danh sách bảng.';
  END IF;
  IF v_category.bracket_locked THEN
    RAISE EXCEPTION 'Sơ đồ Knock-out đã khóa; không thể thay đổi danh sách bảng.';
  END IF;
  IF p_assignments IS NULL OR jsonb_typeof(p_assignments)<>'array' THEN
    RAISE EXCEPTION 'Danh sách phân bảng không hợp lệ.';
  END IF;

  SELECT count(*) INTO v_approved_count
  FROM public.pz_tournament_registrations r
  WHERE r.category_id=p_category_id AND r.status='approved';
  SELECT count(*),count(DISTINCT a.registration_id)
    INTO v_assignment_count,v_distinct_count
  FROM jsonb_to_recordset(p_assignments) AS a(registration_id uuid,group_id uuid);
  IF v_approved_count<2 OR v_assignment_count<>v_approved_count OR v_distinct_count<>v_assignment_count THEN
    RAISE EXCEPTION 'Mỗi đội đã duyệt phải được xếp đúng một lần vào một bảng.';
  END IF;

  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_assignments) AS a(registration_id uuid,group_id uuid)
    LEFT JOIN public.pz_tournament_registrations r
      ON r.id=a.registration_id AND r.category_id=p_category_id AND r.status='approved'
    WHERE r.id IS NULL
  ) THEN RAISE EXCEPTION 'Có đội không thuộc danh sách đã duyệt của nội dung này.'; END IF;

  SELECT count(*) INTO v_group_count
  FROM public.pz_tournament_groups g WHERE g.category_id=p_category_id;
  IF v_group_count<1 THEN RAISE EXCEPTION 'Chưa có bảng. Hãy bốc thăm chia bảng trước.'; END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_to_recordset(p_assignments) AS a(registration_id uuid,group_id uuid)
    LEFT JOIN public.pz_tournament_groups g ON g.id=a.group_id AND g.category_id=p_category_id
    WHERE g.id IS NULL
  ) THEN RAISE EXCEPTION 'Có lựa chọn bảng không thuộc nội dung thi đấu này.'; END IF;

  IF EXISTS (
    SELECT 1 FROM public.pz_tournament_matches m
    WHERE m.category_id=p_category_id
      AND ((m.stage='group' AND m.status IN ('completed','forfeit')) OR (m.stage='knockout' AND NOT m.is_bye AND m.status IN ('completed','forfeit')) OR m.score_a IS NOT NULL OR m.score_b IS NOT NULL)
  ) THEN RAISE EXCEPTION 'Đã có tỷ số/kết quả; không thể thay đổi phân bảng để bảo toàn kết quả.'; END IF;

  -- No result exists, so remove stale group fixtures and any unplayed knockout bracket.
  DELETE FROM public.pz_tournament_matches
  WHERE category_id=p_category_id AND stage IN ('group','knockout');
  DELETE FROM public.pz_tournament_group_entries
  WHERE group_id IN (SELECT id FROM public.pz_tournament_groups WHERE category_id=p_category_id);

  WITH raw AS (
    SELECT a.registration_id,a.group_id,e.ordinality
    FROM jsonb_array_elements(p_assignments) WITH ORDINALITY AS e(value,ordinality)
    CROSS JOIN LATERAL jsonb_to_record(e.value) AS a(registration_id uuid,group_id uuid)
  ), numbered AS (
    SELECT registration_id,group_id,
      row_number() OVER (PARTITION BY group_id ORDER BY ordinality)::integer AS seed_no
    FROM raw
  )
  INSERT INTO public.pz_tournament_group_entries(group_id,registration_id,seed_no,dupr_seed)
  SELECT n.group_id,n.registration_id,n.seed_no,
    CASE
      WHEN p1 IS NULL AND p2 IS NULL THEN NULL
      WHEN p2 IS NULL THEN p1
      WHEN p1 IS NULL THEN p2
      ELSE (p1+p2)/2
    END AS dupr_seed
  FROM numbered n
  JOIN public.pz_tournament_registrations r ON r.id=n.registration_id
  CROSS JOIN LATERAL (
    SELECT
      NULLIF(COALESCE(r.dupr_snapshot->'player_one'->>'selected',r.dupr_at_registration->'player_one'->>'selected'),'')::numeric AS p1,
      NULLIF(COALESCE(r.dupr_snapshot->'player_two'->>'selected',r.dupr_at_registration->'player_two'->>'selected'),'')::numeric AS p2
  ) ratings;

  FOR v_group IN
    SELECT id FROM public.pz_tournament_groups WHERE category_id=p_category_id ORDER BY order_no,id
  LOOP
    SELECT array_agg(registration_id ORDER BY seed_no,id)
      INTO v_ids FROM public.pz_tournament_group_entries WHERE group_id=v_group.id;
    v_n := COALESCE(array_length(v_ids,1),0);
    IF v_n>=2 THEN
      FOR v_i IN 1..(v_n-1) LOOP
        FOR v_j IN (v_i+1)..v_n LOOP
          v_match_no:=v_match_no+1;
          INSERT INTO public.pz_tournament_matches(category_id,stage,group_id,round_no,match_no,team_a_registration_id,team_b_registration_id)
          VALUES(p_category_id,'group',v_group.id,1,v_match_no,v_ids[v_i],v_ids[v_j]);
          v_match_count:=v_match_count+1;
          IF v_category.group_rounds='double' THEN
            INSERT INTO public.pz_tournament_matches(category_id,stage,group_id,round_no,match_no,team_a_registration_id,team_b_registration_id)
            VALUES(p_category_id,'group',v_group.id,2,v_match_no,v_ids[v_j],v_ids[v_i]);
            v_match_count:=v_match_count+1;
          END IF;
        END LOOP;
      END LOOP;
    END IF;
  END LOOP;

  RETURN jsonb_build_object('groups',v_group_count,'teams',v_approved_count,'matches',v_match_count);
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_admin_save_tournament_group_assignments(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_admin_save_tournament_group_assignments(uuid,jsonb) TO service_role;

COMMIT;
