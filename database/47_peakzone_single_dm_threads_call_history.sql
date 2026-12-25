-- PEAKZONE SQL47
-- Group private messages by one normalized phone identity across room re-entry,
-- and persist declined/missed call states for display in that same private thread.
-- Existing lobby members, message events and call invitations are never deleted.
BEGIN;

ALTER TABLE public.pz_call_push_invites
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.pz_call_push_invites
  ADD COLUMN IF NOT EXISTS responded_at timestamptz;

ALTER TABLE public.pz_call_push_invites
  DROP CONSTRAINT IF EXISTS pz_call_push_invites_status_check;
ALTER TABLE public.pz_call_push_invites
  ADD CONSTRAINT pz_call_push_invites_status_check
  CHECK (status IN ('sent','accepted','declined','cancelled','expired','missed','failed'));

CREATE INDEX IF NOT EXISTS idx_pz_call_push_invites_parties
  ON public.pz_call_push_invites(court_code,caller_member_id,recipient_member_id,created_at DESC);

-- Return one contact row per phone identity and include every historical member ID
-- for that person. The browser uses memberIds to show one DM thread after logout,
-- re-entry or a change of room within the same venue.
CREATE OR REPLACE FUNCTION public.pz_lobby_past_members(p_token text)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  my_phone_hash text;
  rowsj jsonb;
BEGIN
  hsh := encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m FROM public.pz_lobby_members
   WHERE token_hash=hsh AND left_at IS NULL AND last_seen>now()-interval '3 minutes';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.guest_sessions g
    WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
      AND g.court_code=m.court_code AND g.room_code=m.room_code
  ) THEN
    RETURN jsonb_build_object('status','gone','members','[]'::jsonb);
  END IF;

  SELECT coalesce(g.phone_hash, encode(extensions.digest(
    convert_to('peakzone:phone:' || regexp_replace(coalesce(m.phone,''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex'))
    INTO my_phone_hash
    FROM public.guest_sessions g WHERE g.id=m.session_id;

  WITH identity_members AS (
    SELECT lm.id, lm.display_name, lm.joined_at, lm.left_at, lm.last_seen,
           lm.room_code,
           coalesce(gs.phone_hash, encode(extensions.digest(
             convert_to('peakzone:phone:' || regexp_replace(coalesce(lm.phone,''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')) AS phone_identity,
           (lm.room_code=m.room_code AND lm.left_at IS NULL AND lm.last_seen>now()-interval '60 seconds') AS is_online,
           row_number() OVER (
             PARTITION BY coalesce(gs.phone_hash, encode(extensions.digest(
               convert_to('peakzone:phone:' || regexp_replace(coalesce(lm.phone,''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex'))
             ORDER BY (lm.room_code=m.room_code AND lm.left_at IS NULL AND lm.last_seen>now()-interval '60 seconds') DESC,
                      lm.last_seen DESC, lm.joined_at DESC, lm.id DESC
           ) AS rn
      FROM public.pz_lobby_members lm
      LEFT JOIN public.guest_sessions gs ON gs.id=lm.session_id
     WHERE lm.court_code=m.court_code
       AND regexp_replace(coalesce(lm.phone,''),'[^0-9]','','g')<>''
  ), chosen AS (
    SELECT * FROM identity_members
     WHERE rn=1 AND phone_identity IS NOT NULL AND phone_identity<>my_phone_hash
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id::text,
    'memberIds', coalesce((
      SELECT jsonb_agg(im.id::text ORDER BY im.last_seen DESC, im.joined_at DESC)
        FROM identity_members im WHERE im.phone_identity=c.phone_identity
    ), '[]'::jsonb),
    'name', left(c.display_name,60),
    'roomCode', c.room_code,
    'online', c.is_online,
    'former', NOT c.is_online,
    'leftAt', c.left_at,
    'joinedAt', c.joined_at
  ) ORDER BY c.last_seen DESC), '[]'::jsonb)
    INTO rowsj FROM chosen c;

  RETURN jsonb_build_object('status','ok','members',coalesce(rowsj,'[]'::jsonb));
END;
$f$;

-- Pull normal room chat only from the current room, but pull direct messages
-- across all rooms for the same two phone identities. Cursor IDs are globally
-- increasing pz_room_events IDs, so a single conversation retains full history.
CREATE OR REPLACE FUNCTION public.pz_room_pull(p_token text,p_after bigint DEFAULT 0)
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER
SET search_path TO 'public','pg_temp'
AS $f$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  my_phone_hash text;
  ev jsonb;
  mu jsonb;
  cur bigint;
  alias_ids text[] := ARRAY[]::text[];
  after_id bigint := greatest(0,coalesce(p_after,0));
BEGIN
  hsh := encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m FROM public.pz_lobby_members
   WHERE token_hash=hsh AND left_at IS NULL AND last_seen>now()-interval '3 minutes';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM public.guest_sessions g
    WHERE g.id=m.session_id AND g.status='active' AND g.expires_at>now()
      AND g.court_code=m.court_code AND g.room_code=m.room_code
  ) THEN
    RETURN jsonb_build_object('status','gone','cursor',after_id,'muted','[]'::jsonb,'events','[]'::jsonb,'myAliases','[]'::jsonb);
  END IF;

  SELECT coalesce(g.phone_hash, encode(extensions.digest(
    convert_to('peakzone:phone:' || regexp_replace(coalesce(m.phone,''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex'))
    INTO my_phone_hash
    FROM public.guest_sessions g WHERE g.id=m.session_id;

  SELECT coalesce(array_agg(DISTINCT lm.id::text),'{}'::text[])
    INTO alias_ids
    FROM public.pz_lobby_members lm
    LEFT JOIN public.guest_sessions gs ON gs.id=lm.session_id
   WHERE lm.court_code=m.court_code
     AND regexp_replace(coalesce(lm.phone,''),'[^0-9]','','g')<>''
     AND coalesce(gs.phone_hash, encode(extensions.digest(
       convert_to('peakzone:phone:' || regexp_replace(coalesce(lm.phone,''),'[^0-9]','','g'),'UTF8'),'sha256'),'hex')) = my_phone_hash;

  SELECT coalesce(jsonb_agg(member_id::text),'[]'::jsonb) INTO mu
    FROM public.pz_lobby_mutes
   WHERE court_code=m.court_code AND room_code=m.room_code AND muted;

  WITH accessible AS (
    SELECT e.*
      FROM public.pz_room_events e
     WHERE e.court_code=m.court_code
       AND e.id>after_id
       AND (
         (e.event_type='chat' AND (
           (e.room_code=m.room_code AND nullif(e.payload->>'directTo','') IS NULL)
           OR (
             nullif(e.payload->>'directTo','') IS NOT NULL
             AND (e.member_id::text=ANY(alias_ids) OR e.payload->>'directTo'=ANY(alias_ids))
           )
         ))
         OR (e.event_type='rtc' AND e.room_code=m.room_code AND (
           nullif(e.payload->>'to','') IS NULL
           OR e.member_id::text=ANY(alias_ids)
           OR e.payload->>'to'=ANY(alias_ids)
         ))
       )
  )
  SELECT coalesce(max(a.id),after_id),
         coalesce(jsonb_agg(jsonb_build_object(
           'event',a.event_type,
           'payload',a.payload || jsonb_build_object(
             'eventId',a.id,
             'roomCode',a.room_code,
             'sentAt',coalesce(a.payload->'sentAt',to_jsonb(a.created_at))
           )
         ) ORDER BY a.id),'[]'::jsonb)
    INTO cur, ev FROM accessible a;

  UPDATE public.pz_lobby_members SET last_seen=now() WHERE id=m.id;
  RETURN jsonb_build_object(
    'status','ok','cursor',coalesce(cur,after_id),'muted',coalesce(mu,'[]'::jsonb),
    'events',coalesce(ev,'[]'::jsonb),'myAliases',to_jsonb(alias_ids)
  );
END;
$f$;

REVOKE ALL ON FUNCTION public.pz_lobby_past_members(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_past_members(text) TO anon,authenticated;
REVOKE ALL ON FUNCTION public.pz_room_pull(text,bigint) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_room_pull(text,bigint) TO anon,authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;
