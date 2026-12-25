-- PEAKZONE SQL48: reuse one stable guest identity/session row per phone + venue.
-- Logging out on a device does NOT revoke/delete the database identity.
-- Reuses guest_sessions.id and therefore the existing pz_lobby_members row/id.
-- Existing rows and chat/game history are never deleted.
-- Apply after SQL25 and the currently installed lobby migrations.

BEGIN;

CREATE OR REPLACE FUNCTION public.create_guest_session(
    p_court_code text,
    p_room_code text,
    p_phone text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_room jsonb;
    v_session public.guest_sessions%ROWTYPE;
    v_latest public.guest_sessions%ROWTYPE;
    v_court_code text := upper(trim(coalesce(p_court_code, '')));
    v_room_code text := upper(trim(coalesce(p_room_code, '')));
    v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
    v_phone_hash text;
    v_new_session_id uuid;
    v_reused boolean := false;
BEGIN
    IF v_court_code = '' OR v_room_code = '' OR length(v_phone_digits) < 9 OR length(v_phone_digits) > 15 THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Vui lòng nhập đúng mã sân, mã phòng và số điện thoại');
    END IF;

    SELECT r
      INTO v_room
      FROM public.peakzone_state s
      CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(s.data->'rooms') = 'array'
               THEN s.data->'rooms' ELSE '[]'::jsonb END
      ) AS r
     WHERE upper(trim(s.court_code)) = v_court_code
       AND upper(trim(r->>'code')) = v_room_code
     LIMIT 1;

    IF v_room IS NULL THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Mã sân hoặc mã phòng không chính xác');
    END IF;

    IF coalesce((v_room->>'locked')::boolean, false) THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Phòng hiện đang khóa');
    END IF;

    IF coalesce(v_room->'kicked'->>v_phone_digits, 'false') = 'true' THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Số điện thoại này đã bị chủ sân mời khỏi phòng');
    END IF;

    v_phone_hash := encode(
        extensions.digest(convert_to('peakzone:phone:' || v_phone_digits, 'UTF8'), 'sha256'),
        'hex'
    );

    -- Serialize simultaneous logins of the same phone at the same venue.
    PERFORM pg_advisory_xact_lock(hashtextextended(v_court_code || ':' || v_phone_hash, 0));

    -- A latest revoked record represents an explicit owner/self revocation; do not
    -- silently reactivate it. A later successful session supersedes older history.
    SELECT *
      INTO v_latest
      FROM public.guest_sessions
     WHERE court_code = v_court_code
       AND phone_hash = v_phone_hash
     ORDER BY created_at DESC NULLS LAST, id DESC
     LIMIT 1
     FOR UPDATE;

    IF FOUND AND v_latest.status = 'revoked' THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Phiên của số điện thoại này đã bị thu hồi. Vui lòng liên hệ chủ sân.');
    END IF;

    -- Reuse the most suitable existing non-revoked row. Prefer a currently valid
    -- session; otherwise renew the same expired row instead of inserting another.
    SELECT *
      INTO v_session
      FROM public.guest_sessions
     WHERE court_code = v_court_code
       AND phone_hash = v_phone_hash
       AND status IN ('active', 'expired')
     ORDER BY
       CASE WHEN status = 'active' AND expires_at > now() THEN 0
            WHEN status = 'active' THEN 1
            ELSE 2 END,
       created_at DESC NULLS LAST,
       id DESC
     LIMIT 1
     FOR UPDATE;

    IF FOUND THEN
        UPDATE public.guest_sessions
           SET user_id = coalesce(nullif(user_id, ''), 'guest_' || id::text),
               room_code = v_room_code,
               status = 'active',
               expires_at = now() + interval '180 minutes'
         WHERE id = v_session.id
         RETURNING * INTO v_session;

        -- Close duplicate active rows left by older releases. Nothing is deleted;
        -- their historical IDs remain available for chat/call-history aliasing.
        UPDATE public.guest_sessions
           SET status = 'expired',
               expires_at = now()
         WHERE court_code = v_court_code
           AND phone_hash = v_phone_hash
           AND id <> v_session.id
           AND status = 'active';

        v_reused := true;
    ELSE
        v_new_session_id := gen_random_uuid();
        INSERT INTO public.guest_sessions (
            id, user_id, court_code, room_code, phone_hash, status, expires_at
        ) VALUES (
            v_new_session_id,
            'guest_' || v_new_session_id::text,
            v_court_code,
            v_room_code,
            v_phone_hash,
            'active',
            now() + interval '180 minutes'
        )
        RETURNING * INTO v_session;
    END IF;

    RETURN jsonb_build_object(
        'status', 'ok',
        'session_id', v_session.id,
        'user_id', v_session.user_id,
        'court_code', v_session.court_code,
        'room_code', v_session.room_code,
        'expires_at', v_session.expires_at,
        'reused_identity', v_reused
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_guest_session(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_guest_session(text, text, text) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
