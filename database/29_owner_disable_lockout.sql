-- PeakZone SQL29: disable temporary owner-login lockout.
-- Run AFTER database/21_owner_room_creation_guard.sql and database/28_owner_secrets.sql.
-- Password/email verification and owner session tokens remain enabled.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_owner_auth(p_court text, p_email text, p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
DECLARE
  c text := upper(trim(coalesce(p_court,'')));
  s public.pz_owner_secrets%ROWTYPE;
  tok text;
BEGIN
  SELECT * INTO s FROM public.pz_owner_secrets WHERE court_code=c;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_set'); END IF;

  IF (p_email IS NOT NULL AND lower(trim(p_email)) <> s.email)
     OR extensions.crypt(coalesce(p_code,''), s.pass_hash) <> s.pass_hash THEN
    -- No failed-attempt counter and no timed lockout.
    RETURN jsonb_build_object('status','denied');
  END IF;

  -- Clear any lockout left by earlier versions.
  UPDATE public.pz_owner_login_limits
     SET failed_attempts=0, blocked_until=NULL, updated_at=now()
   WHERE court_code=c;

  tok := encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO public.pz_owner_sessions (token_hash,court_code,owner_email,pin_fingerprint,expires_at)
  VALUES (
    encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),
    c, s.email,
    encode(extensions.digest(convert_to(s.pass_hash,'UTF8'),'sha256'),'hex'),
    now()+interval '8 hours'
  );
  RETURN jsonb_build_object('status','ok','token',tok,'expires_at',now()+interval '8 hours');
END
$f$;

CREATE OR REPLACE FUNCTION public.pz_owner_login(p_court text, p_code text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
  SELECT public.pz_owner_auth(p_court, NULL, p_code)
$f$;

UPDATE public.pz_owner_login_limits
   SET failed_attempts=0, blocked_until=NULL, updated_at=now();

NOTIFY pgrst, 'reload schema';
COMMIT;
