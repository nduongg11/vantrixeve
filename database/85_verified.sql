-- Chỉ áp dụng sau khi quản trị viên xác nhận quyền sở hữu số và hồ sơ.
BEGIN;
-- Ghim ID lấy tại thời điểm quản trị viên duyệt, không tự chuyển tích sang tài khoản mới.
DO $pin$
DECLARE
 target uuid;
 ph text := regexp_replace('0966936054','[^0-9]','','g');
BEGIN
 ph := regexp_replace(ph,'^84([0-9]{9})$','0\1');
 SELECT id INTO STRICT target FROM public.pz_community_profiles
 WHERE phone_hash IN (
   SELECT encode(extensions.digest(convert_to('peakzone:phone:'||n,'UTF8'),'sha256'),'hex')
   FROM unnest(ARRAY[ph,'84'||substr(ph,2)]) AS t(n)
 );
 EXECUTE format($ddl$
 CREATE OR REPLACE FUNCTION public.vt_verified_ids(p_token text,p_owner text)
 RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $body$
 DECLARE court text; ids text[];
 BEGIN
   IF length(p_owner) BETWEEN 40 AND 200 THEN
     court := public.pz_owner_token_court(p_owner);
   ELSIF length(p_token) BETWEEN 40 AND 200 THEN
     SELECT court_code INTO court FROM public.pz_lobby_members WHERE id=public.pz_board_actor(p_token);
   END IF;
   IF court IS NULL THEN RETURN ARRAY[]::text[]; END IF;
   WITH profile AS (SELECT id,phone_hash FROM public.pz_community_profiles
     WHERE id=%L::uuid AND court_code=court)
   SELECT array_agg(DISTINCT k) INTO ids FROM (
     SELECT 'p-'||id AS k FROM profile
     UNION ALL
     SELECT 'm-'||m.id FROM public.pz_lobby_members m
       JOIN public.guest_sessions g ON g.id=m.session_id AND g.court_code=m.court_code AND g.room_code=m.room_code
       JOIN profile p ON p.phone_hash=g.phone_hash
       WHERE m.court_code=court AND m.left_at IS NULL AND g.status='active' AND g.expires_at>now()
   ) allowed;
   RETURN coalesce(ids,ARRAY[]::text[]);
 END; $body$;
 $ddl$,target);
END; $pin$;
REVOKE ALL ON FUNCTION public.vt_verified_ids(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.vt_verified_ids(text,text) TO anon,authenticated;
COMMIT;
