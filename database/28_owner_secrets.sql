-- PeakZone SQL28: tach dang nhap chu san khoi peakzone_state. Chay SAU SQL21. Khong xoa du lieu.
BEGIN;
CREATE TABLE IF NOT EXISTS public.pz_owner_secrets (
  court_code text PRIMARY KEY, email text NOT NULL, pass_hash text NOT NULL, version integer NOT NULL DEFAULT 1);
ALTER TABLE public.pz_owner_secrets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pz_owner_secrets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.pz_owner_secrets TO service_role;

-- Chi chay duoc trong SQL Editor: dat / dat lai mat khau
CREATE OR REPLACE FUNCTION public.pz_owner_reset(p_court text, p_email text, p_password text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
BEGIN
  IF length(coalesce(p_password,'')) < 10 THEN RAISE EXCEPTION 'Mat khau can it nhat 10 ky tu'; END IF;
  INSERT INTO public.pz_owner_secrets AS s (court_code,email,pass_hash)
  VALUES (upper(trim(p_court)), lower(trim(p_email)), extensions.crypt(p_password, extensions.gen_salt('bf',10)))
  ON CONFLICT (court_code) DO UPDATE SET email=excluded.email, pass_hash=excluded.pass_hash, version=s.version+1;
  RETURN 'ok';
END $f$;

CREATE OR REPLACE FUNCTION public.pz_owner_auth(p_court text, p_email text, p_code text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE c text := upper(trim(coalesce(p_court,''))); s public.pz_owner_secrets%ROWTYPE;
  a public.pz_owner_login_limits%ROWTYPE; tok text;
BEGIN
  SELECT * INTO s FROM public.pz_owner_secrets WHERE court_code=c;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_set'); END IF;
  INSERT INTO public.pz_owner_login_limits (court_code) VALUES (c) ON CONFLICT (court_code) DO NOTHING;
  SELECT * INTO a FROM public.pz_owner_login_limits WHERE court_code=c FOR UPDATE;
  IF a.blocked_until > now() THEN RETURN jsonb_build_object('status','blocked'); END IF;
  IF (p_email IS NOT NULL AND lower(trim(p_email)) <> s.email)
     OR extensions.crypt(coalesce(p_code,''), s.pass_hash) <> s.pass_hash THEN
    UPDATE public.pz_owner_login_limits SET failed_attempts=failed_attempts+1,
      blocked_until=CASE WHEN failed_attempts+1>=5 THEN now()+interval '15 minutes' END, updated_at=now()
     WHERE court_code=c;
    RETURN jsonb_build_object('status','denied');
  END IF;
  UPDATE public.pz_owner_login_limits SET failed_attempts=0, blocked_until=NULL, updated_at=now() WHERE court_code=c;
  tok := encode(extensions.gen_random_bytes(32),'hex');
  INSERT INTO public.pz_owner_sessions (token_hash,court_code,owner_email,pin_fingerprint,expires_at)
  VALUES (encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'), c, s.email,
    encode(extensions.digest(convert_to(s.pass_hash,'UTF8'),'sha256'),'hex'), now()+interval '8 hours');
  RETURN jsonb_build_object('status','ok','token',tok,'expires_at',now()+interval '8 hours');
END $f$;

CREATE OR REPLACE FUNCTION public.pz_owner_login(p_court text, p_code text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp'
AS $f$ SELECT public.pz_owner_auth(p_court, NULL, p_code) $f$;

CREATE OR REPLACE FUNCTION public.pz_owner_token_court(p_owner text)
RETURNS text LANGUAGE sql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
  SELECT o.court_code FROM public.pz_owner_sessions o JOIN public.pz_owner_secrets s ON s.court_code=o.court_code
   WHERE o.token_hash=encode(extensions.digest(convert_to(coalesce(p_owner,''),'UTF8'),'sha256'),'hex')
     AND o.expires_at>now() AND o.owner_email=s.email
     AND o.pin_fingerprint=encode(extensions.digest(convert_to(s.pass_hash,'UTF8'),'sha256'),'hex')
$f$;

CREATE OR REPLACE FUNCTION public.pz_owner_change(p_owner text, p_current text, p_email text, p_new text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public','pg_temp' AS $f$
DECLARE c text := public.pz_owner_token_court(p_owner); r jsonb; mail text; pass text;
BEGIN
  IF c IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  r := public.pz_owner_auth(c, NULL, p_current);
  IF r->>'status' <> 'ok' THEN RETURN r; END IF;
  IF coalesce(p_new,'') <> '' AND length(p_new) < 10 THEN RETURN jsonb_build_object('status','weak'); END IF;
  pass := coalesce(nullif(p_new,''), p_current);
  SELECT coalesce(nullif(lower(trim(p_email)),''), email) INTO mail FROM public.pz_owner_secrets WHERE court_code=c;
  UPDATE public.pz_owner_secrets SET email=mail, version=version+1,
    pass_hash=extensions.crypt(pass, extensions.gen_salt('bf',10)) WHERE court_code=c;
  RETURN public.pz_owner_auth(c, mail, pass);
END $f$;

REVOKE ALL ON FUNCTION public.pz_owner_reset(text,text,text), public.pz_owner_auth(text,text,text),
  public.pz_owner_login(text,text), public.pz_owner_token_court(text),
  public.pz_owner_change(text,text,text,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_owner_auth(text,text,text) TO anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.pz_owner_login(text,text), public.pz_owner_change(text,text,text,text) TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
COMMIT;
