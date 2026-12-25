-- PeakZone: Guest session lifetime = 180 minutes.
-- Phase 1: enforce expiry without changing the current RPC signatures,
-- so the existing frontend remains compatible while the next security patch is prepared.
-- Run in Supabase SQL Editor. Review before applying to production.

BEGIN;

-- Backfill legacy active sessions that were created with expires_at = NULL.
-- Their expiry is calculated from created_at; this does not grant a fresh 180 minutes.
UPDATE public.guest_sessions
SET expires_at = created_at + interval '180 minutes'
WHERE status = 'active'
  AND expires_at IS NULL;

-- Mark already-expired active sessions as expired.
UPDATE public.guest_sessions
SET status = 'expired'
WHERE status = 'active'
  AND expires_at IS NOT NULL
  AND expires_at <= now();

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
    v_phone text := trim(coalesce(p_phone, ''));
BEGIN
    IF v_court_code = '' OR v_room_code = '' OR v_phone = '' THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Vui lòng nhập đủ thông tin');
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
        RETURN jsonb_build_object('status', 'error', 'message', 'Mã sân hoặc mã phòng không chính xác');
    END IF;

    IF COALESCE((v_room->>'locked')::boolean, false) THEN
        RETURN jsonb_build_object('status', 'error', 'message', 'Phòng hiện đang khóa');
    END IF;

    v_session_id := gen_random_uuid();
    v_user_id := 'guest_' || v_session_id::text;

    INSERT INTO public.guest_sessions (
        id, user_id, court_code, room_code, phone_hash, status, expires_at
    ) VALUES (
        v_session_id,
        v_user_id,
        v_court_code,
        v_room_code,
        NULL,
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

CREATE OR REPLACE FUNCTION public.is_guest_session_active(p_session_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
    SELECT EXISTS (
        SELECT 1
          FROM public.guest_sessions
         WHERE id = p_session_id
           AND status = 'active'
           AND expires_at IS NOT NULL
           AND expires_at > now()
    );
$function$;

COMMIT;

-- Follow-up migrations 23 and 24 bind snapshot reads to sessions and remove direct
-- client table access after the matching server/frontend changes are deployed.
