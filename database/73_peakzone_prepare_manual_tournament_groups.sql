-- PEAKZONE SQL73: prepare empty tournament groups for owner-managed manual assignment.
-- Run after SQL45 and SQL54 (both are part of the existing tournament foundation).
-- This function only creates the group shells. The existing SQL54 RPC then assigns
-- each approved registration exactly once and generates the group fixtures atomically.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_admin_prepare_manual_tournament_groups(
  p_category_id uuid,
  p_group_count integer,
  p_advancers_per_group integer
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $function$
DECLARE
  v_category record;
  v_approved_count integer;
  v_has_results boolean;
  v_i integer;
  v_num integer;
  v_rem integer;
  v_label text;
BEGIN
  SELECT c.id,c.registration_locked,c.bracket_locked,c.group_rounds
    INTO v_category
  FROM public.pz_tournament_categories c
  WHERE c.id=p_category_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy nội dung thi đấu.';
  END IF;
  IF NOT v_category.registration_locked THEN
    RAISE EXCEPTION 'Hãy khóa danh sách đăng ký trước khi nhập bảng thủ công.';
  END IF;
  IF v_category.bracket_locked THEN
    RAISE EXCEPTION 'Sơ đồ Knock-out đã khóa; không thể tạo lại bảng.';
  END IF;
  IF p_group_count IS NULL OR p_group_count<1 OR p_group_count>64 THEN
    RAISE EXCEPTION 'Số bảng phải từ 1 đến 64.';
  END IF;
  IF p_advancers_per_group IS NULL OR p_advancers_per_group<1 OR p_advancers_per_group>32 THEN
    RAISE EXCEPTION 'Số đội đi tiếp mỗi bảng phải từ 1 đến 32.';
  END IF;

  SELECT count(*)::integer INTO v_approved_count
  FROM public.pz_tournament_registrations r
  WHERE r.category_id=p_category_id AND r.status='approved';
  IF v_approved_count<2 THEN
    RAISE EXCEPTION 'Cần ít nhất hai đội/VĐV đã được duyệt để chia bảng.';
  END IF;
  IF p_group_count>v_approved_count THEN
    RAISE EXCEPTION 'Số bảng không thể lớn hơn số đội/VĐV đã được duyệt.';
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.pz_tournament_matches m
    WHERE m.category_id=p_category_id
      AND m.stage IN ('group','knockout')
      AND (
        m.status IN ('completed','forfeit')
        OR m.score_a IS NOT NULL
        OR m.score_b IS NOT NULL
        OR m.winner_registration_id IS NOT NULL AND NOT COALESCE(m.is_bye,false)
      )
  ) INTO v_has_results;
  IF v_has_results THEN
    RAISE EXCEPTION 'Đã có tỷ số/kết quả. Không thể tạo lại bảng để bảo toàn lịch sử thi đấu.';
  END IF;

  -- No played result exists: replace only the unplayed group/knockout structure.
  DELETE FROM public.pz_tournament_matches
  WHERE category_id=p_category_id AND stage IN ('group','knockout');

  DELETE FROM public.pz_tournament_group_entries
  WHERE group_id IN (
    SELECT g.id FROM public.pz_tournament_groups g WHERE g.category_id=p_category_id
  );

  DELETE FROM public.pz_tournament_groups
  WHERE category_id=p_category_id;

  FOR v_i IN 1..p_group_count LOOP
    v_num:=v_i;
    v_label:='';
    WHILE v_num>0 LOOP
      v_rem:=(v_num-1)%26;
      v_label:=chr(65+v_rem)||v_label;
      v_num:=(v_num-1)/26;
    END LOOP;

    INSERT INTO public.pz_tournament_groups(category_id,label,order_no)
    VALUES(p_category_id,v_label,v_i);
  END LOOP;

  UPDATE public.pz_tournament_categories
  SET group_count=p_group_count,
      advancers_per_group=p_advancers_per_group,
      seeded_by_dupr=false,
      bracket_locked=false,
      updated_at=now()
  WHERE id=p_category_id;

  RETURN jsonb_build_object(
    'mode','manual',
    'groups',p_group_count,
    'approved_teams',v_approved_count,
    'advancers_per_group',p_advancers_per_group,
    'assignments_required',true
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_admin_prepare_manual_tournament_groups(uuid,integer,integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_admin_prepare_manual_tournament_groups(uuid,integer,integer)
  TO service_role;

COMMIT;
