-- Chỉ chạy sau khi quản trị viên xác nhận quyền sở hữu và đồng ý gắn dấu Vân Trì.
-- Không công khai số điện thoại hoặc hash; không thay đổi quyền tài khoản.
BEGIN;

CREATE TABLE IF NOT EXISTS public.vt_verified_account_pin (
  slot text PRIMARY KEY,
  profile_id uuid NOT NULL,
  court_code text NOT NULL,
  approved_phone_hashes text[] NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.vt_verified_account_pin ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vt_verified_account_pin FROM PUBLIC, anon, authenticated;

DO $pin$
DECLARE
  ph text := '0966936054';
  hashes text[];
  target public.pz_community_profiles%ROWTYPE;
  existing public.vt_verified_account_pin%ROWTYPE;
BEGIN
  SELECT array_agg(encode(extensions.digest(convert_to('peakzone:phone:'||n,'UTF8'),'sha256'),'hex'))
    INTO hashes FROM unnest(ARRAY[ph,'84'||substr(ph,2)]) AS nums(n);
  SELECT * INTO existing FROM public.vt_verified_account_pin WHERE slot='vantri-verified-01';
  IF FOUND THEN
    -- Re-running does not transfer a verification to a replacement account.
    IF NOT EXISTS (
      SELECT 1 FROM public.pz_community_profiles p
       WHERE p.id=existing.profile_id AND p.court_code=existing.court_code
       AND p.phone_hash=ANY(hashes)
    ) THEN
      RAISE EXCEPTION 'Hồ sơ đã ghim không còn hợp lệ; cần chủ sân xác minh lại.';
    END IF;
    IF NOT (existing.approved_phone_hashes @> hashes AND existing.approved_phone_hashes <@ hashes) THEN
      RAISE EXCEPTION 'Số đã ghim khác với số được duyệt; dừng migration.';
    END IF;
  ELSE
    -- Exactly one profile, otherwise migration fails rather than guessing venue/account.
    SELECT p.* INTO STRICT target FROM public.pz_community_profiles p WHERE p.phone_hash=ANY(hashes);
    INSERT INTO public.vt_verified_account_pin(slot,profile_id,court_code,approved_phone_hashes)
    VALUES('vantri-verified-01',target.id,target.court_code,hashes);
  END IF;
END;
$pin$;

CREATE OR REPLACE FUNCTION public.vt_verified_ids(p_token text,p_owner text)
RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp AS $fn$
DECLARE
  v_court text;
  v_ids text[];
BEGIN
  -- Authenticate the viewer independently, without exposing anyone's phone number.
  IF length(coalesce(p_owner,'')) BETWEEN 40 AND 200 THEN
    v_court:=public.pz_owner_token_court(p_owner);
  ELSIF length(coalesce(p_token,'')) BETWEEN 40 AND 200 THEN
    SELECT m.court_code INTO v_court
    FROM public.pz_lobby_members m
    JOIN public.guest_sessions g ON g.id=m.session_id
    WHERE m.token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex')
      AND m.left_at IS NULL AND m.last_seen>now()-interval '3 minutes'
      AND g.status='active' AND g.expires_at>now()
      AND g.court_code=m.court_code AND g.room_code=m.room_code
    LIMIT 1;
  END IF;
  IF v_court IS NULL THEN RETURN ARRAY[]::text[]; END IF;
  WITH pinned AS (
    SELECT p.id, pin.court_code, pin.approved_phone_hashes
    FROM public.vt_verified_account_pin pin JOIN public.pz_community_profiles p
      ON p.id=pin.profile_id AND p.court_code=pin.court_code
    WHERE pin.slot='vantri-verified-01' AND pin.court_code=v_court
      AND p.phone_hash=ANY(pin.approved_phone_hashes)
  ), approved_ids AS (
    SELECT 'p-'||p.id::text AS key FROM pinned p
    UNION
    SELECT 'm-'||m.id::text FROM pinned p
    JOIN public.pz_lobby_members m ON m.court_code=p.court_code
    JOIN public.guest_sessions g ON g.id=m.session_id
      AND g.court_code=m.court_code AND g.room_code=m.room_code
    WHERE g.phone_hash=ANY(p.approved_phone_hashes)
    -- Historical message authors remain identified when offline if their original
    -- server session row still exists. The viewer must be authenticated above.
  )
  SELECT array_agg(key ORDER BY key) INTO v_ids FROM approved_ids;
  RETURN coalesce(v_ids,ARRAY[]::text[]);
END;
$fn$;
REVOKE ALL ON FUNCTION public.vt_verified_ids(text,text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.vt_verified_ids(text,text) TO anon,authenticated;
NOTIFY pgrst,'reload schema';
COMMIT;
