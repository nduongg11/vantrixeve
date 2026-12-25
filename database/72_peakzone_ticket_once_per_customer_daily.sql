-- PEAKZONE SQL72: enforce at most one xé-vé charge per verified guest / court / Vietnam day.
-- A unique server-side ledger prevents repeated starts, multiple rooms and concurrent devices
-- from creating more than one billable ticket marker for the same player on the same day.
-- Requires SQL69 + SQL70. Does not store raw phone numbers.
BEGIN;

DO $preflight$
BEGIN
  IF to_regclass('public.pz_lobby_members') IS NULL
     OR to_regclass('public.guest_sessions') IS NULL THEN
    RAISE EXCEPTION 'SQL72 stopped: pz_lobby_members or guest_sessions is missing.';
  END IF;
  IF to_regprocedure('public.pz_lobby_ready(text,boolean)') IS NULL
     OR to_regprocedure('public.pz_lobby_is_after_21h_vn()') IS NULL THEN
    RAISE EXCEPTION 'SQL72 stopped: apply SQL69 and SQL70 first.';
  END IF;
  IF (
    SELECT count(DISTINCT column_name)
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='pz_lobby_members'
      AND column_name IN (
        'id','session_id','court_code','room_code','token_hash','left_at',
        'ready','queue_status','queue_session_id','queue_started_at',
        'ticket_started_at','attendance_date','is_social_only','last_seen'
      )
  ) <> 14 THEN
    RAISE EXCEPTION 'SQL72 stopped: one or more required pz_lobby_members columns are missing; no changes were committed.';
  END IF;
  IF (
    SELECT count(DISTINCT column_name)
    FROM information_schema.columns
    WHERE table_schema='public' AND table_name='guest_sessions'
      AND column_name IN ('id','status','expires_at','court_code','room_code','phone_hash')
  ) <> 6 THEN
    RAISE EXCEPTION 'SQL72 stopped: required guest_sessions columns are missing; no changes were committed.';
  END IF;
END;
$preflight$;

CREATE TABLE IF NOT EXISTS public.pz_lobby_daily_ticket_charges (
  court_code text NOT NULL,
  phone_hash text NOT NULL,
  billing_day date NOT NULL,
  first_started_at timestamptz NOT NULL,
  lobby_member_id uuid REFERENCES public.pz_lobby_members(id) ON DELETE SET NULL,
  room_code text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pz_lobby_daily_ticket_charges_pk PRIMARY KEY (court_code, phone_hash, billing_day),
  CONSTRAINT pz_lobby_daily_ticket_phone_hash_format CHECK (phone_hash ~ '^[0-9a-f]{64}$')
);

ALTER TABLE public.pz_lobby_daily_ticket_charges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.pz_lobby_daily_ticket_charges FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.pz_lobby_daily_ticket_charges TO service_role;

-- Backfill the first server-recorded ticket start for each verified customer/court/day.
-- If old duplicate markers exist for the same day, keep only the earliest member as billable.
WITH ranked AS (
  SELECT
    m.id AS member_id,
    upper(trim(m.court_code)) AS court_code,
    gs.phone_hash,
    (m.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date AS billing_day,
    m.ticket_started_at,
    upper(trim(m.room_code)) AS room_code,
    row_number() OVER (
      PARTITION BY upper(trim(m.court_code)), gs.phone_hash,
                   (m.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
      ORDER BY m.ticket_started_at ASC, m.id ASC
    ) AS rn
  FROM public.pz_lobby_members m
  JOIN public.guest_sessions gs ON gs.id=m.session_id
  WHERE m.ticket_started_at IS NOT NULL
    AND gs.phone_hash IS NOT NULL
)
INSERT INTO public.pz_lobby_daily_ticket_charges(
  court_code, phone_hash, billing_day, first_started_at, lobby_member_id, room_code
)
SELECT court_code, phone_hash, billing_day, ticket_started_at, member_id, room_code
FROM ranked
WHERE rn=1
ON CONFLICT (court_code, phone_hash, billing_day) DO NOTHING;

-- Clear any same-day duplicate member markers not selected as the ledger owner.
UPDATE public.pz_lobby_members m
SET ticket_started_at=NULL
FROM public.guest_sessions gs,
     public.pz_lobby_daily_ticket_charges ledger
WHERE gs.id=m.session_id
  AND ledger.court_code=upper(trim(m.court_code))
  AND ledger.phone_hash=gs.phone_hash
  AND ledger.billing_day=(m.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
  AND m.ticket_started_at IS NOT NULL
  AND ledger.lobby_member_id IS DISTINCT FROM m.id;

CREATE OR REPLACE FUNCTION public.pz_lobby_ready(p_token text,p_ready boolean)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public','extensions','pg_temp'
AS $function$
DECLARE
  hsh text;
  m public.pz_lobby_members%ROWTYPE;
  gs public.guest_sessions%ROWTYPE;
  v_today date := (now() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  v_social boolean := public.pz_lobby_is_after_21h_vn();
  v_first_started_at timestamptz;
  v_first_member_id uuid;
  v_ticket_already_used boolean := false;
BEGIN
  hsh:=encode(extensions.digest(convert_to(coalesce(p_token,''),'UTF8'),'sha256'),'hex');
  SELECT * INTO m FROM public.pz_lobby_members
  WHERE token_hash=hsh AND left_at IS NULL FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','gone'); END IF;

  SELECT * INTO gs FROM public.guest_sessions WHERE id=m.session_id;
  IF NOT FOUND OR gs.status<>'active' OR gs.expires_at IS NULL OR gs.expires_at<=now()
     OR gs.court_code<>m.court_code OR gs.room_code<>m.room_code THEN
    RETURN jsonb_build_object('status','session_expired');
  END IF;

  IF p_ready AND (m.is_social_only OR m.attendance_date IS DISTINCT FROM v_today) THEN
    RETURN jsonb_build_object('status','attendance_required','ready',false,
      'is_social_only',true,'attendance_date',m.attendance_date);
  END IF;

  IF v_social THEN
    UPDATE public.pz_lobby_members
       SET ready=false,queue_status='completed',queue_started_at=NULL,
           queue_session_id=NULL,last_seen=now()
     WHERE id=m.id;
    RETURN jsonb_build_object('status','closed','social',true,'ready',false,
      'queue_status','completed','ticket_started_at',m.ticket_started_at);
  END IF;

  IF coalesce(p_ready,false) THEN
    IF gs.phone_hash IS NULL OR gs.phone_hash !~ '^[0-9a-f]{64}$' THEN
      RETURN jsonb_build_object('status','bad_phone');
    END IF;

    -- Serialize cross-room/concurrent starts for the same customer/court/day.
    PERFORM pg_advisory_xact_lock(hashtextextended(
      upper(trim(m.court_code))||':'||gs.phone_hash||':'||v_today::text,0
    ));

    INSERT INTO public.pz_lobby_daily_ticket_charges(
      court_code,phone_hash,billing_day,first_started_at,lobby_member_id,room_code
    ) VALUES (
      upper(trim(m.court_code)),gs.phone_hash,v_today,now(),m.id,upper(trim(m.room_code))
    )
    ON CONFLICT (court_code,phone_hash,billing_day) DO NOTHING
    RETURNING first_started_at,lobby_member_id
      INTO v_first_started_at,v_first_member_id;

    IF v_first_member_id IS NULL THEN
      SELECT first_started_at,lobby_member_id
        INTO v_first_started_at,v_first_member_id
      FROM public.pz_lobby_daily_ticket_charges
      WHERE court_code=upper(trim(m.court_code))
        AND phone_hash=gs.phone_hash AND billing_day=v_today;
    END IF;

    v_ticket_already_used := v_first_member_id IS DISTINCT FROM m.id;

    UPDATE public.pz_lobby_members target
       SET ready=true,
           queue_status='active',
           queue_session_id=coalesce(target.queue_session_id,gen_random_uuid()),
           queue_started_at=CASE WHEN target.ready THEN coalesce(target.queue_started_at,now()) ELSE now() END,
           ticket_started_at=CASE WHEN v_first_member_id=target.id THEN v_first_started_at ELSE NULL END,
           last_seen=now()
     WHERE target.id=m.id
     RETURNING target.* INTO m;

    RETURN jsonb_build_object(
      'status','ok','ready',true,'queue_status','active',
      'queue_started_at',m.queue_started_at,'queue_session_id',m.queue_session_id,
      'ticket_started_at',m.ticket_started_at,
      'ticket_charge_already_used',v_ticket_already_used,
      'attendance_date',m.attendance_date
    );
  END IF;

  -- Pausing never deletes the daily ticket ledger or its server timestamp.
  UPDATE public.pz_lobby_members target
     SET ready=false,
         queue_status=CASE WHEN target.ready OR target.queue_status IN ('active','in_match') THEN 'paused' ELSE target.queue_status END,
         queue_started_at=NULL,last_seen=now()
   WHERE target.id=m.id RETURNING target.* INTO m;

  RETURN jsonb_build_object('status','ok','ready',false,
    'queue_status',m.queue_status,'queue_session_id',m.queue_session_id,
    'ticket_started_at',m.ticket_started_at,'attendance_date',m.attendance_date);
END;
$function$;

REVOKE ALL ON FUNCTION public.pz_lobby_ready(text,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.pz_lobby_ready(text,boolean) TO anon,authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;

SELECT count(*) AS daily_ticket_ledger_rows,
       count(DISTINCT (court_code,phone_hash,billing_day)) AS unique_customer_court_days
FROM public.pz_lobby_daily_ticket_charges;
