-- PeakZone: bind each new guest session to the normalized phone number.
-- Existing sessions with phone_hash IS NULL are intentionally not upgraded:
-- guests must sign in again to receive a phone-bound session.
-- Apply only together with the matching lobby RPC migration/frontend release.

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
    v_session_id uuid;
    v_user_id text;
    v_court_code text := upper(trim(coalesce(p_court_code, '')));
    v_room_code text := upper(trim(coalesce(p_room_code, '')));
    v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
    v_phone_hash text;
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

    v_phone_hash := encode(
        extensions.digest(convert_to('peakzone:phone:' || v_phone_digits, 'UTF8'), 'sha256'),
        'hex'
    );
    v_session_id := gen_random_uuid();
    v_user_id := 'guest_' || v_session_id::text;

    INSERT INTO public.guest_sessions (
        id, user_id, court_code, room_code, phone_hash, status, expires_at
    ) VALUES (
        v_session_id,
        v_user_id,
        v_court_code,
        v_room_code,
        v_phone_hash,
        'active',
        now() + interval '180 minutes'
    );

    RETURN jsonb_build_object(
        'status', 'ok',
        'session_id', v_session_id,
        'user_id', v_user_id,
        'court_code', v_court_code,
        'room_code', v_room_code,
        'expires_at', now() + interval '180 minutes'
    );
END;
$function$;

REVOKE ALL ON FUNCTION public.create_guest_session(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_guest_session(text, text, text) TO anon, authenticated;

COMMIT;
