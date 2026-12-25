-- PEAKZONE SQL58: fix PL/pgSQL ambiguity between local owner flag and a table column.
-- Apply AFTER SQL56 and SQL57. Safe to rerun; replaces only pz_lobby_list(text,text,text,text).
-- No lobby rows, guest sessions, matches, payments, or history are modified.
BEGIN;

CREATE OR REPLACE FUNCTION public.pz_lobby_list(
  p_court text,
  p_room text,
  p_token text DEFAULT NULL,
  p_owner text DEFAULT NULL
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $function$
DECLARE
  v_court text := upper(trim(coalesce(p_court,'')));
  v_room text := upper(trim(coalesce(p_room,'')));
  v_token_hash text;
  v_authorized boolean := false;
  v_is_owner boolean := false;
  v_rows jsonb;
BEGIN
  IF coalesce(p_token,'') <> '' THEN
    v_token_hash := encode(
      extensions.digest(convert_to(p_token,'UTF8'),'sha256'),
      'hex'
    );

    SELECT EXISTS (
      SELECT 1
      FROM public.pz_lobby_members AS member_row
      WHERE member_row.token_hash = v_token_hash
        AND member_row.court_code = v_court
        AND member_row.room_code = v_room
        AND member_row.left_at IS NULL
        AND member_row.last_seen > now() - interval '3 minutes'
        AND EXISTS (
          SELECT 1
          FROM public.guest_sessions AS guest_session
          WHERE guest_session.id = member_row.session_id
            AND guest_session.status = 'active'
            AND guest_session.expires_at > now()
            AND guest_session.court_code = v_court
            AND guest_session.room_code = v_room
        )
    ) INTO v_authorized;

  ELSIF coalesce(p_owner,'') <> '' THEN
    v_authorized := public.pz_owner_token_court(p_owner) = v_court;
    v_is_owner := coalesce(v_authorized,false);
  END IF;

  IF NOT coalesce(v_authorized,false) THEN
    RETURN jsonb_build_object('status','unauthorized');
  END IF;

  SELECT coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', member_row.id,
        'phone', CASE
          WHEN v_is_owner OR member_row.token_hash = v_token_hash
            THEN member_row.phone
          ELSE ''
        END,
        'name', member_row.display_name,
        'ready', member_row.ready,
        'queue_status', member_row.queue_status,
        'queue_started_at', member_row.queue_started_at,
        'joined_at', member_row.joined_at,
        'online', member_row.last_seen > now() - interval '60 seconds',
        'time_slots', coalesce(member_row.time_slots,'[]'::jsonb)
      )
      ORDER BY coalesce(member_row.queue_started_at,member_row.joined_at),
               member_row.joined_at
    ),
    '[]'::jsonb
  )
  INTO v_rows
  FROM public.pz_lobby_members AS member_row
  WHERE member_row.court_code = v_court
    AND member_row.room_code = v_room
    AND member_row.left_at IS NULL;

  RETURN v_rows;
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_list(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_list(text,text,text,text) TO anon,authenticated;
NOTIFY pgrst, 'reload schema';

COMMIT;
