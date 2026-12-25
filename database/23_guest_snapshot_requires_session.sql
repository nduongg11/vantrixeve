-- PeakZone: bind guest room snapshot reads to a live guest session.
-- Apply only after deploying the matching frontend changes in this ZIP.
-- The old two-argument function is dropped so it cannot remain as an unrestricted overload.

BEGIN;

DROP FUNCTION IF EXISTS public.get_guest_room_snapshot(text, text);

CREATE FUNCTION public.get_guest_room_snapshot(
    p_court_code text,
    p_room_code text,
    p_session_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE
    v_room jsonb;
    v_court_code text := upper(trim(coalesce(p_court_code, '')));
    v_room_code text := upper(trim(coalesce(p_room_code, '')));
BEGIN
    IF v_court_code = '' OR v_room_code = '' OR p_session_id IS NULL THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Thiếu thông tin phiên khách');
    END IF;

    -- Session is a bearer credential: it must be active, unexpired and bound
    -- to exactly this court + room.
    IF NOT EXISTS (
        SELECT 1
          FROM public.guest_sessions gs
         WHERE gs.id = p_session_id
           AND upper(trim(gs.court_code)) = v_court_code
           AND upper(trim(gs.room_code)) = v_room_code
           AND gs.status = 'active'
           AND gs.expires_at IS NOT NULL
           AND gs.expires_at > now()
    ) THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Phiên khách không hợp lệ hoặc đã hết hạn');
    END IF;

    SELECT r
      INTO v_room
      FROM public.peakzone_state s
      CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN jsonb_typeof(s.data->'rooms') = 'array'
               THEN s.data->'rooms' ELSE '[]'::jsonb END
      ) AS r
     WHERE upper(trim(s.court_code)) = v_court_code
       AND upper(r->>'code') = v_room_code
     LIMIT 1;

    IF v_room IS NULL THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Không tìm thấy phòng');
    END IF;

    IF COALESCE((v_room->>'locked')::boolean, false) THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Phòng hiện đang khóa');
    END IF;

    RETURN jsonb_build_object(
        'status', 'ok',
        'court_code', v_court_code,
        'room_code', v_room->>'code',
        'room', v_room
    );
END;
$function$;

-- Guest can revoke only the bearer session they possess (e.g. failed local setup).
CREATE OR REPLACE FUNCTION public.revoke_guest_session_self(p_session_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
    IF p_session_id IS NULL THEN
        RETURN false;
    END IF;

    UPDATE public.guest_sessions
       SET status = 'revoked',
           revoked_by = 'self'
     WHERE id = p_session_id
       AND status = 'active';

    RETURN FOUND;
END;
$function$;

-- Keep guest RPCs callable by anon clients; authorization is enforced inside them.
REVOKE ALL ON FUNCTION public.get_guest_room_snapshot(text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.revoke_guest_session_self(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_guest_room_snapshot(text, text, uuid) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.revoke_guest_session_self(uuid) TO anon, authenticated;

COMMIT;
