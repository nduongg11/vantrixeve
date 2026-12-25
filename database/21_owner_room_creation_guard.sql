-- PeakZone: only a verified court owner may add rooms to peakzone_state.
-- This migration adds an owner login token and one-use room-creation permits.
-- It intentionally does not change peakzone_sync_state's optimistic-lock logic.
-- Run after reviewing the SQL and confirming adminEmail/adminPinHash (or legacy
-- adminPin) exist in peakzone_state.data.settings for each court.

BEGIN;

CREATE TABLE IF NOT EXISTS public.pz_owner_sessions (
    token_hash text PRIMARY KEY,
    court_code text NOT NULL,
    owner_email text NOT NULL,
    pin_fingerprint text,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL
);
ALTER TABLE public.pz_owner_sessions ADD COLUMN IF NOT EXISTS pin_fingerprint text;
CREATE INDEX IF NOT EXISTS idx_pz_owner_sessions_expiry
    ON public.pz_owner_sessions (expires_at);

CREATE TABLE IF NOT EXISTS public.pz_owner_login_limits (
    court_code text PRIMARY KEY,
    failed_attempts integer NOT NULL DEFAULT 0,
    blocked_until timestamptz NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pz_room_create_permits (
    court_code text NOT NULL,
    room_id text NOT NULL,
    room_code text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    expires_at timestamptz NOT NULL DEFAULT (now() + interval '10 minutes'),
    PRIMARY KEY (court_code, room_id, room_code)
);
CREATE INDEX IF NOT EXISTS idx_pz_room_create_permits_expiry
    ON public.pz_room_create_permits (expires_at);

ALTER TABLE public.pz_owner_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_owner_login_limits ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_room_create_permits ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.pz_owner_sessions FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.pz_owner_login_limits FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.pz_room_create_permits FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pz_owner_login(
    p_court text,
    p_code text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_court text := upper(trim(coalesce(p_court, '')));
    v_code text := coalesce(p_code, '');
    v_settings jsonb;
    v_email text;
    v_hash text;
    v_legacy text;
    v_actual text;
    v_valid boolean := false;
    v_attempts public.pz_owner_login_limits%ROWTYPE;
    v_token text;
    v_fingerprint text;
BEGIN
    IF v_court = '' OR length(trim(v_code)) = 0 THEN
        RETURN jsonb_build_object('status', 'invalid');
    END IF;

    INSERT INTO public.pz_owner_login_limits (court_code)
    VALUES (v_court)
    ON CONFLICT (court_code) DO NOTHING;

    SELECT * INTO v_attempts
      FROM public.pz_owner_login_limits
     WHERE court_code = v_court
     FOR UPDATE;

    IF v_attempts.blocked_until IS NOT NULL AND v_attempts.blocked_until > now() THEN
        RETURN jsonb_build_object('status', 'blocked');
    END IF;

    SELECT s.data->'settings'
      INTO v_settings
      FROM public.peakzone_state s
     WHERE upper(trim(s.court_code)) = v_court
     LIMIT 1;

    IF v_settings IS NULL OR jsonb_typeof(v_settings) <> 'object' THEN
        RETURN jsonb_build_object('status', 'not_set');
    END IF;

    v_email := nullif(trim(v_settings->>'adminEmail'), '');
    v_hash := nullif(lower(trim(v_settings->>'adminPinHash')), '');
    v_legacy := v_settings->>'adminPin';

    IF v_email IS NULL OR (v_hash IS NULL AND coalesce(v_legacy, '') = '') THEN
        RETURN jsonb_build_object('status', 'not_set');
    END IF;

    IF v_hash IS NOT NULL THEN
        v_actual := encode(
            extensions.digest(convert_to('peakzone:' || v_code, 'UTF8'), 'sha256'),
            'hex'
        );
        v_valid := (v_actual = v_hash);
    ELSE
        -- Compatibility for courts that still have only the legacy PIN field.
        v_valid := (v_code = v_legacy);
    END IF;

    IF NOT v_valid THEN
        UPDATE public.pz_owner_login_limits
           SET failed_attempts = failed_attempts + 1,
               blocked_until = CASE WHEN failed_attempts + 1 >= 5
                                    THEN now() + interval '15 minutes'
                                    ELSE NULL END,
               updated_at = now()
         WHERE court_code = v_court;
        RETURN jsonb_build_object('status', 'denied');
    END IF;

    UPDATE public.pz_owner_login_limits
       SET failed_attempts = 0, blocked_until = NULL, updated_at = now()
     WHERE court_code = v_court;

    v_token := encode(extensions.gen_random_bytes(32), 'hex');
    v_fingerprint := CASE WHEN v_hash IS NOT NULL THEN v_hash
        ELSE encode(extensions.digest(convert_to('peakzone:' || v_legacy, 'UTF8'), 'sha256'), 'hex') END;
    INSERT INTO public.pz_owner_sessions (token_hash, court_code, owner_email, pin_fingerprint, expires_at)
    VALUES (
        encode(extensions.digest(convert_to(v_token, 'UTF8'), 'sha256'), 'hex'),
        v_court, v_email, v_fingerprint, now() + interval '8 hours'
    );

    RETURN jsonb_build_object('status', 'ok', 'token', v_token, 'expires_at', now() + interval '8 hours');
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_owner_token_court(p_owner text)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_session public.pz_owner_sessions%ROWTYPE;
    v_settings jsonb;
    v_email text;
    v_hash text;
    v_legacy text;
    v_current_fingerprint text;
BEGIN
    IF coalesce(p_owner, '') = '' THEN RETURN NULL; END IF;
    SELECT * INTO v_session FROM public.pz_owner_sessions
     WHERE token_hash = encode(extensions.digest(convert_to(p_owner, 'UTF8'), 'sha256'), 'hex')
       AND expires_at > now();
    IF NOT FOUND THEN RETURN NULL; END IF;
    SELECT data->'settings' INTO v_settings FROM public.peakzone_state
     WHERE upper(trim(court_code)) = v_session.court_code LIMIT 1;
    IF jsonb_typeof(v_settings) IS DISTINCT FROM 'object' THEN RETURN NULL; END IF;
    v_email := nullif(trim(v_settings->>'adminEmail'), '');
    v_hash := nullif(lower(trim(v_settings->>'adminPinHash')), '');
    v_legacy := v_settings->>'adminPin';
    IF v_email IS NULL OR v_email <> v_session.owner_email THEN RETURN NULL; END IF;
    IF v_hash IS NOT NULL THEN v_current_fingerprint := v_hash;
    ELSIF coalesce(v_legacy, '') <> '' THEN
        v_current_fingerprint := encode(extensions.digest(convert_to('peakzone:' || v_legacy, 'UTF8'), 'sha256'), 'hex');
    ELSE RETURN NULL; END IF;
    IF v_session.pin_fingerprint IS NULL OR v_session.pin_fingerprint <> v_current_fingerprint THEN RETURN NULL; END IF;
    RETURN v_session.court_code;
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_room_permit_add(
    p_owner text,
    p_rooms jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_hash text;
    v_court text;
    v_item jsonb;
    v_id text;
    v_code text;
    v_count integer := 0;
BEGIN
    IF coalesce(p_owner, '') = '' OR jsonb_typeof(p_rooms) IS DISTINCT FROM 'array' THEN
        RETURN jsonb_build_object('status', 'invalid');
    END IF;
    IF jsonb_array_length(p_rooms) < 1 OR jsonb_array_length(p_rooms) > 100 THEN
        RETURN jsonb_build_object('status', 'invalid');
    END IF;

    v_court := public.pz_owner_token_court(p_owner);
    IF v_court IS NULL THEN
        RETURN jsonb_build_object('status', 'unauthorized');
    END IF;

    FOR v_item IN SELECT value FROM jsonb_array_elements(p_rooms)
    LOOP
        v_id := nullif(trim(v_item->>'id'), '');
        v_code := upper(trim(coalesce(v_item->>'code', '')));
        IF v_id IS NULL OR v_code = '' THEN
            RETURN jsonb_build_object('status', 'invalid');
        END IF;

        INSERT INTO public.pz_room_create_permits (court_code, room_id, room_code, expires_at)
        VALUES (v_court, v_id, v_code, now() + interval '10 minutes')
        ON CONFLICT (court_code, room_id, room_code)
        DO UPDATE SET created_at = now(), expires_at = now() + interval '10 minutes';
        v_count := v_count + 1;
    END LOOP;

    RETURN jsonb_build_object('status', 'ok', 'count', v_count);
END;
$function$;

-- Trigger guard: any newly introduced room must consume a short-lived permit
-- issued by pz_room_permit_add using a valid owner token. No change to the
-- existing peakzone_sync_state function body or revision protocol is needed.
CREATE OR REPLACE FUNCTION public.pz_enforce_owner_room_creation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_old_rooms jsonb := '[]'::jsonb;
    v_new_rooms jsonb := '[]'::jsonb;
    v_room jsonb;
    v_id text;
    v_code text;
    v_court text := upper(trim(coalesce(NEW.court_code, '')));
BEGIN
    IF NEW.data ? 'rooms' AND jsonb_typeof(NEW.data->'rooms') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'Danh sách phòng phải là một mảng hợp lệ.' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(NEW.data->'rooms') = 'array' THEN
        v_new_rooms := NEW.data->'rooms';
    END IF;

    IF TG_OP = 'INSERT' THEN
        IF jsonb_array_length(v_new_rooms) > 0 THEN
            RAISE EXCEPTION 'Phòng mới phải được tạo bởi chủ sân đã xác thực.'
                USING ERRCODE = '42501';
        END IF;
        RETURN NEW;
    END IF;

    -- A row moved to another court cannot carry its old room identities.
    IF upper(trim(coalesce(OLD.court_code, ''))) = v_court
       AND jsonb_typeof(OLD.data->'rooms') = 'array' THEN
        v_old_rooms := OLD.data->'rooms';
    END IF;

    FOR v_room IN SELECT value FROM jsonb_array_elements(v_new_rooms)
    LOOP
        v_id := nullif(trim(v_room->>'id'), '');
        v_code := upper(trim(coalesce(v_room->>'code', '')));
        IF v_id IS NULL OR v_code = '' THEN
            RAISE EXCEPTION 'Thông tin phòng không hợp lệ.' USING ERRCODE = '22023';
        END IF;

        IF NOT EXISTS (
            SELECT 1
              FROM jsonb_array_elements(v_old_rooms) AS old_room(value)
             WHERE trim(coalesce(old_room.value->>'id', '')) = v_id
               AND upper(trim(coalesce(old_room.value->>'code', ''))) = v_code
        ) THEN
            DELETE FROM public.pz_room_create_permits
             WHERE court_code = v_court
               AND room_id = v_id
               AND room_code = v_code
               AND expires_at > now();
            IF NOT FOUND THEN
                RAISE EXCEPTION 'Chỉ chủ sân đã xác thực mới được tạo phòng.'
                    USING ERRCODE = '42501';
            END IF;
        END IF;
    END LOOP;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_pz_owner_room_creation_guard ON public.peakzone_state;
CREATE TRIGGER trg_pz_owner_room_creation_guard
BEFORE INSERT OR UPDATE ON public.peakzone_state
FOR EACH ROW
EXECUTE FUNCTION public.pz_enforce_owner_room_creation();

REVOKE ALL ON FUNCTION public.pz_owner_login(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_permit_add(text, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_owner_token_court(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_enforce_owner_room_creation() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_owner_login(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_permit_add(text, jsonb) TO anon, authenticated;


-- Owner moderation: mute chat/video for a lobby member, with an audit log.
CREATE TABLE IF NOT EXISTS public.pz_lobby_mutes (
    court_code text NOT NULL,
    room_code text NOT NULL,
    member_id uuid NOT NULL,
    muted boolean NOT NULL DEFAULT true,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (court_code, room_code, member_id)
);
CREATE TABLE IF NOT EXISTS public.pz_lobby_mute_log (
    id bigserial PRIMARY KEY,
    court_code text NOT NULL,
    room_code text NOT NULL,
    member_id uuid NOT NULL,
    member_name text NOT NULL,
    member_phone text NOT NULL,
    action text NOT NULL CHECK (action IN ('khoa', 'mo')),
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pz_lobby_mute_log_room
    ON public.pz_lobby_mute_log (court_code, room_code, created_at DESC);
ALTER TABLE public.pz_lobby_mutes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pz_lobby_mute_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.pz_lobby_mutes FROM PUBLIC, anon, authenticated;
REVOKE ALL PRIVILEGES ON TABLE public.pz_lobby_mute_log FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.pz_mute_state(p_owner text, p_room text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_hash text;
    v_court text;
    v_room text := upper(trim(coalesce(p_room, '')));
    v_muted jsonb;
    v_log jsonb;
BEGIN
    v_court := public.pz_owner_token_court(p_owner);
    IF v_court IS NULL OR v_room = '' THEN
        RETURN jsonb_build_object('status', 'unauthorized');
    END IF;
    SELECT coalesce(jsonb_agg(member_id::text), '[]'::jsonb) INTO v_muted
      FROM public.pz_lobby_mutes
     WHERE court_code = v_court AND room_code = v_room AND muted;
    SELECT coalesce(jsonb_agg(jsonb_build_object(
        'at', extract(epoch FROM created_at) * 1000,
        'action', action, 'name', member_name, 'phone', member_phone
    ) ORDER BY created_at DESC), '[]'::jsonb) INTO v_log
      FROM (SELECT * FROM public.pz_lobby_mute_log
             WHERE court_code = v_court AND room_code = v_room
             ORDER BY created_at DESC LIMIT 100) q;
    RETURN jsonb_build_object('status', 'ok', 'muted', v_muted, 'log', v_log);
END;
$function$;

CREATE OR REPLACE FUNCTION public.pz_mute_set(
    p_owner text, p_room text, p_member text, p_muted boolean
)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_hash text;
    v_court text;
    v_room text := upper(trim(coalesce(p_room, '')));
    v_member uuid;
    v_name text;
    v_phone text;
BEGIN
    v_court := public.pz_owner_token_court(p_owner);
    IF v_court IS NULL THEN RETURN jsonb_build_object('status', 'unauthorized'); END IF;
    BEGIN v_member := p_member::uuid;
    EXCEPTION WHEN others THEN RETURN jsonb_build_object('status', 'gone'); END;
    SELECT display_name, phone INTO v_name, v_phone
      FROM public.pz_lobby_members
     WHERE id = v_member AND court_code = v_court AND room_code = v_room
       AND left_at IS NULL AND last_seen > now() - interval '3 minutes';
    IF NOT FOUND THEN RETURN jsonb_build_object('status', 'gone'); END IF;
    IF coalesce(p_muted, false) THEN
        INSERT INTO public.pz_lobby_mutes(court_code, room_code, member_id, muted, updated_at)
        VALUES(v_court, v_room, v_member, true, now())
        ON CONFLICT(court_code, room_code, member_id)
        DO UPDATE SET muted = true, updated_at = now();
        INSERT INTO public.pz_lobby_mute_log(court_code, room_code, member_id, member_name, member_phone, action)
        VALUES(v_court, v_room, v_member, v_name, v_phone, 'khoa');
    ELSE
        UPDATE public.pz_lobby_mutes SET muted = false, updated_at = now()
         WHERE court_code = v_court AND room_code = v_room AND member_id = v_member;
        INSERT INTO public.pz_lobby_mute_log(court_code, room_code, member_id, member_name, member_phone, action)
        VALUES(v_court, v_room, v_member, v_name, v_phone, 'mo');
    END IF;
    RETURN jsonb_build_object('status', 'ok');
END;
$function$;
REVOKE ALL ON FUNCTION public.pz_mute_state(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_mute_set(text, text, text, boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_mute_state(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_mute_set(text, text, text, boolean) TO anon, authenticated;

COMMIT;
