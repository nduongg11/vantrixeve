-- PEAKZONE: chat room polls (vote creation, vote updates and closing).
-- Adds RPC functions only; existing chat tables and message history are reused.
-- Run after the current PEAKZONE lobby/chat migrations (including SQL36/SQL40).

BEGIN;

CREATE OR REPLACE FUNCTION public.pz_room_poll_create(
  p_token text,
  p_question text,
  p_options jsonb,
  p_allow_multiple boolean DEFAULT false
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  v_question text;
  v_option text;
  v_options jsonb := '[]'::jsonb;
  v_labels text[] := ARRAY[]::text[];
  v_item jsonb;
  v_poll_id uuid := gen_random_uuid();
  v_message_id uuid := gen_random_uuid();
  v_sent_at timestamptz := clock_timestamp();
BEGIN
  v_question := btrim(coalesce(p_question, ''));
  IF length(v_question) < 3 OR length(v_question) > 180 THEN
    RETURN jsonb_build_object('status','invalid_question');
  END IF;
  IF jsonb_typeof(p_options) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid_options');
  END IF;
  IF jsonb_array_length(p_options) < 2 OR jsonb_array_length(p_options) > 8 THEN
    RETURN jsonb_build_object('status','invalid_options');
  END IF;

  hsh := encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m
    FROM public.pz_lobby_members
   WHERE token_hash = hsh AND left_at IS NULL AND last_seen > now() - interval '3 minutes';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.guest_sessions g
     WHERE g.id = m.session_id AND g.status = 'active' AND g.expires_at > now()
       AND g.court_code = m.court_code AND g.room_code = m.room_code
  ) THEN
    RETURN jsonb_build_object('status','gone');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.pz_lobby_mutes
     WHERE court_code = m.court_code AND room_code = m.room_code AND member_id = m.id AND muted
  ) THEN
    RETURN jsonb_build_object('status','muted');
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_options) AS x(value) LOOP
    IF jsonb_typeof(v_item) IS DISTINCT FROM 'string' THEN
      RETURN jsonb_build_object('status','invalid_options');
    END IF;
    v_option := btrim(v_item #>> '{}');
    IF length(v_option) < 1 OR length(v_option) > 80 THEN
      RETURN jsonb_build_object('status','invalid_options');
    END IF;
    IF lower(v_option) = ANY(v_labels) THEN
      RETURN jsonb_build_object('status','duplicate_options');
    END IF;
    v_labels := array_append(v_labels, lower(v_option));
    v_options := v_options || jsonb_build_array(jsonb_build_object('id', gen_random_uuid()::text, 'text', v_option));
  END LOOP;

  INSERT INTO public.pz_room_events(court_code,room_code,member_id,event_type,payload)
  VALUES (
    m.court_code, m.room_code, m.id, 'chat',
    jsonb_build_object(
      'from',m.id::text,
      'name',left(m.display_name,60),
      'kind','poll_create',
      'pollId',v_poll_id::text,
      'messageId',v_message_id::text,
      'question',v_question,
      'options',v_options,
      'allowMultiple',coalesce(p_allow_multiple,false),
      'sentAt',v_sent_at
    )
  );
  UPDATE public.pz_lobby_members SET last_seen = now() WHERE id = m.id;
  RETURN jsonb_build_object('status','ok','pollId',v_poll_id::text,'messageId',v_message_id::text);
END;
$f$;

CREATE OR REPLACE FUNCTION public.pz_room_poll_vote(
  p_token text,
  p_poll_id uuid,
  p_option_ids jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  v_poll jsonb;
  v_choice_ids text[];
  v_allow_multiple boolean;
  v_closed boolean;
  v_sent_at timestamptz := clock_timestamp();
BEGIN
  IF p_poll_id IS NULL OR jsonb_typeof(p_option_ids) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('status','invalid_vote');
  END IF;
  IF jsonb_array_length(p_option_ids) < 1 OR jsonb_array_length(p_option_ids) > 8 THEN
    RETURN jsonb_build_object('status','invalid_vote');
  END IF;

  hsh := encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m
    FROM public.pz_lobby_members
   WHERE token_hash = hsh AND left_at IS NULL AND last_seen > now() - interval '3 minutes';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.guest_sessions g
     WHERE g.id = m.session_id AND g.status = 'active' AND g.expires_at > now()
       AND g.court_code = m.court_code AND g.room_code = m.room_code
  ) THEN
    RETURN jsonb_build_object('status','gone');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.pz_lobby_mutes
     WHERE court_code = m.court_code AND room_code = m.room_code AND member_id = m.id AND muted
  ) THEN
    RETURN jsonb_build_object('status','muted');
  END IF;

  -- Serialize votes and close actions within one poll.
  PERFORM pg_advisory_xact_lock(hashtext(p_poll_id::text), 41041);

  SELECT payload INTO v_poll
    FROM public.pz_room_events
   WHERE court_code = m.court_code AND room_code = m.room_code AND event_type = 'chat'
     AND payload->>'kind' = 'poll_create' AND payload->>'pollId' = p_poll_id::text
   ORDER BY id ASC LIMIT 1;
  IF v_poll IS NULL THEN RETURN jsonb_build_object('status','poll_not_found'); END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.pz_room_events
     WHERE court_code = m.court_code AND room_code = m.room_code AND event_type = 'chat'
       AND payload->>'kind' = 'poll_close' AND payload->>'pollId' = p_poll_id::text
  ) INTO v_closed;
  IF v_closed THEN RETURN jsonb_build_object('status','poll_closed'); END IF;

  SELECT coalesce((v_poll->>'allowMultiple')::boolean,false) INTO v_allow_multiple;
  SELECT array_agg(value) INTO v_choice_ids FROM jsonb_array_elements_text(p_option_ids) AS x(value);
  IF v_choice_ids IS NULL OR cardinality(v_choice_ids) < 1
     OR cardinality(v_choice_ids) <> (SELECT count(DISTINCT x) FROM unnest(v_choice_ids) AS u(x)) THEN
    RETURN jsonb_build_object('status','invalid_vote');
  END IF;
  IF NOT v_allow_multiple AND cardinality(v_choice_ids) <> 1 THEN
    RETURN jsonb_build_object('status','single_choice_only');
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(v_choice_ids) AS selected(option_id)
     WHERE NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(v_poll->'options') AS option_rows(option_row)
        WHERE option_rows.option_row->>'id' = selected.option_id
     )
  ) THEN
    RETURN jsonb_build_object('status','invalid_vote');
  END IF;

  INSERT INTO public.pz_room_events(court_code,room_code,member_id,event_type,payload)
  VALUES (
    m.court_code, m.room_code, m.id, 'chat',
    jsonb_build_object(
      'from',m.id::text,
      'name',left(m.display_name,60),
      'kind','poll_vote',
      'pollId',p_poll_id::text,
      'optionIds',to_jsonb(v_choice_ids),
      'sentAt',v_sent_at
    )
  );
  UPDATE public.pz_lobby_members SET last_seen = now() WHERE id = m.id;
  RETURN jsonb_build_object('status','ok');
END;
$f$;

CREATE OR REPLACE FUNCTION public.pz_room_poll_close(
  p_token text,
  p_poll_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  v_poll jsonb;
BEGIN
  IF p_poll_id IS NULL THEN RETURN jsonb_build_object('status','invalid_poll'); END IF;
  hsh := encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m
    FROM public.pz_lobby_members
   WHERE token_hash = hsh AND left_at IS NULL AND last_seen > now() - interval '3 minutes';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.guest_sessions g
     WHERE g.id = m.session_id AND g.status = 'active' AND g.expires_at > now()
       AND g.court_code = m.court_code AND g.room_code = m.room_code
  ) THEN
    RETURN jsonb_build_object('status','gone');
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.pz_lobby_mutes
     WHERE court_code = m.court_code AND room_code = m.room_code AND member_id = m.id AND muted
  ) THEN
    RETURN jsonb_build_object('status','muted');
  END IF;

  PERFORM pg_advisory_xact_lock(hashtext(p_poll_id::text), 41041);
  SELECT payload INTO v_poll
    FROM public.pz_room_events
   WHERE court_code = m.court_code AND room_code = m.room_code AND event_type = 'chat'
     AND payload->>'kind' = 'poll_create' AND payload->>'pollId' = p_poll_id::text
   ORDER BY id ASC LIMIT 1;
  IF v_poll IS NULL THEN RETURN jsonb_build_object('status','poll_not_found'); END IF;
  IF v_poll->>'from' <> m.id::text THEN RETURN jsonb_build_object('status','not_poll_owner'); END IF;
  IF EXISTS (
    SELECT 1 FROM public.pz_room_events
     WHERE court_code = m.court_code AND room_code = m.room_code AND event_type = 'chat'
       AND payload->>'kind' = 'poll_close' AND payload->>'pollId' = p_poll_id::text
  ) THEN RETURN jsonb_build_object('status','already_closed'); END IF;

  INSERT INTO public.pz_room_events(court_code,room_code,member_id,event_type,payload)
  VALUES (
    m.court_code, m.room_code, m.id, 'chat',
    jsonb_build_object('from',m.id::text,'name',left(m.display_name,60),'kind','poll_close',
      'pollId',p_poll_id::text,'sentAt',clock_timestamp())
  );
  UPDATE public.pz_lobby_members SET last_seen = now() WHERE id = m.id;
  RETURN jsonb_build_object('status','ok');
END;
$f$;

REVOKE ALL ON FUNCTION public.pz_room_poll_create(text,text,jsonb,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_poll_vote(text,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.pz_room_poll_close(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_room_poll_create(text,text,jsonb,boolean) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_poll_vote(text,uuid,jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.pz_room_poll_close(text,uuid) TO anon, authenticated;

COMMIT;
