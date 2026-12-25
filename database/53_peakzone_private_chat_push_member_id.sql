-- PEAKZONE SQL53: bind Web Push subscriptions to authenticated lobby member UUIDs.
-- Additive/idempotent: keeps existing subscriptions and delivery history intact.
BEGIN;

DO $preflight$
DECLARE
  missing_columns text;
BEGIN
  IF to_regclass('public.pz_push_subscriptions') IS NULL THEN
    RAISE EXCEPTION 'Không tìm thấy public.pz_push_subscriptions. Hãy kiểm tra bảng Push hiện tại trước khi chạy SQL53.';
  END IF;
  IF to_regclass('public.pz_lobby_members') IS NULL THEN
    RAISE EXCEPTION 'Không tìm thấy public.pz_lobby_members. Hãy chạy các migration sảnh chờ trước SQL53.';
  END IF;

  SELECT string_agg(required.column_name, ', ' ORDER BY required.column_name)
    INTO missing_columns
  FROM (VALUES
    ('pz_push_subscriptions','id'),
    ('pz_push_subscriptions','court_code'),
    ('pz_push_subscriptions','endpoint'),
    ('pz_push_subscriptions','p256dh'),
    ('pz_push_subscriptions','auth'),
    ('pz_push_subscriptions','player_phone'),
    ('pz_push_subscriptions','role'),
    ('pz_lobby_members','id'),
    ('pz_lobby_members','session_id'),
    ('pz_lobby_members','court_code'),
    ('pz_lobby_members','room_code'),
    ('pz_lobby_members','phone'),
    ('pz_lobby_members','token_hash'),
    ('pz_lobby_members','left_at'),
    ('pz_lobby_members','last_seen')
  ) AS required(table_name, column_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM information_schema.columns c
    WHERE c.table_schema='public'
      AND c.table_name=required.table_name
      AND c.column_name=required.column_name
  );
  IF missing_columns IS NOT NULL THEN
    RAISE EXCEPTION 'Thiếu cột bắt buộc trong schema Push/sảnh chờ: %', missing_columns;
  END IF;
END
$preflight$;

-- One member may have many endpoints (phone, tablet, desktop, PWA).
ALTER TABLE public.pz_push_subscriptions
  ADD COLUMN IF NOT EXISTS member_id uuid;

DO $column_types$
DECLARE
  actual_type text;
BEGIN
  SELECT data_type INTO actual_type
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='pz_push_subscriptions' AND column_name='member_id';
  IF actual_type IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION 'public.pz_push_subscriptions.member_id phải có kiểu uuid (hiện tại: %).', coalesce(actual_type,'không tồn tại');
  END IF;
END
$column_types$;

-- Keep the legacy recipient_phone field for backward compatibility with SQL49
-- and old delivery records. New DM sends identify the recipient only by UUID.
CREATE TABLE IF NOT EXISTS public.pz_chat_push_deliveries (
  event_id bigint PRIMARY KEY,
  court_code text NOT NULL,
  recipient_phone text NOT NULL DEFAULT '',
  recipient_member_id uuid,
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending','sent','failed')),
  sent_count integer NOT NULL DEFAULT 0,
  failed_count integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pz_chat_push_deliveries
  ADD COLUMN IF NOT EXISTS recipient_member_id uuid;

DO $delivery_column_type$
DECLARE
  actual_type text;
BEGIN
  SELECT data_type INTO actual_type
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='pz_chat_push_deliveries' AND column_name='recipient_member_id';
  IF actual_type IS DISTINCT FROM 'uuid' THEN
    RAISE EXCEPTION 'public.pz_chat_push_deliveries.recipient_member_id phải có kiểu uuid (hiện tại: %).', coalesce(actual_type,'không tồn tại');
  END IF;
END
$delivery_column_type$;

ALTER TABLE public.pz_chat_push_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pz_chat_push_deliveries FROM PUBLIC, anon, authenticated;
GRANT ALL ON TABLE public.pz_chat_push_deliveries TO service_role;

-- Safe legacy backfill: link only when a normalized phone maps to exactly one
-- lobby member in the same court. Ambiguous numbers and OWNER remain unlinked;
-- those devices are linked securely on the next lobby entry using p_token.
WITH eligible_members AS (
  SELECT s.id AS subscription_id, min(m.id::text)::uuid AS member_id
  FROM public.pz_push_subscriptions s
  JOIN public.pz_lobby_members m
    ON m.court_code = s.court_code
   AND regexp_replace(coalesce(m.phone,''), '[^0-9]', '', 'g')
       = regexp_replace(coalesce(s.player_phone,''), '[^0-9]', '', 'g')
  WHERE s.member_id IS NULL
    AND s.role = 'guest'
    AND regexp_replace(coalesce(s.player_phone,''), '[^0-9]', '', 'g') <> ''
  GROUP BY s.id
  HAVING count(DISTINCT m.id) = 1
)
UPDATE public.pz_push_subscriptions s
SET member_id = e.member_id
FROM eligible_members e
WHERE s.id = e.subscription_id
  AND s.member_id IS NULL;

-- Enrich old delivery records only when the court/phone match is unambiguous.
WITH eligible_recipients AS (
  SELECT d.event_id, min(m.id::text)::uuid AS member_id
  FROM public.pz_chat_push_deliveries d
  JOIN public.pz_lobby_members m
    ON m.court_code = d.court_code
   AND regexp_replace(coalesce(m.phone,''), '[^0-9]', '', 'g')
       = regexp_replace(coalesce(d.recipient_phone,''), '[^0-9]', '', 'g')
  WHERE d.recipient_member_id IS NULL
    AND regexp_replace(coalesce(d.recipient_phone,''), '[^0-9]', '', 'g') <> ''
  GROUP BY d.event_id
  HAVING count(DISTINCT m.id) = 1
)
UPDATE public.pz_chat_push_deliveries d
SET recipient_member_id = e.member_id
FROM eligible_recipients e
WHERE d.event_id = e.event_id
  AND d.recipient_member_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_pz_push_subscriptions_court_member_id
  ON public.pz_push_subscriptions (court_code, member_id)
  WHERE member_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_pz_push_subscriptions_court_role_phone
  ON public.pz_push_subscriptions (court_code, role, player_phone);

CREATE INDEX IF NOT EXISTS idx_pz_chat_push_deliveries_court_recipient_member
  ON public.pz_chat_push_deliveries (court_code, recipient_member_id, event_id)
  WHERE recipient_member_id IS NOT NULL;

COMMIT;
