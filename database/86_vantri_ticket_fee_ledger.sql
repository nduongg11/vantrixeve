-- DỰ THẢO: sổ phí vé vào sân độc lập, không tự động chuyển số dư lịch sử.
-- Kiểm thử với Supabase staging trước khi sử dụng. Không chạy trên production.
BEGIN;

DO $$
BEGIN
  IF to_regclass('public.pz_lobby_members') IS NULL
     OR to_regclass('public.guest_sessions') IS NULL
     OR to_regclass('public.peakzone_state') IS NULL
     OR to_regprocedure('public.pz_lobby_ready(text,boolean)') IS NULL
     OR to_regprocedure('public.pz_owner_token_court(text)') IS NULL THEN
    RAISE EXCEPTION 'Thiếu schema/RPC hiện có; dừng migration.';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.vt_ticket_fee_ledger (
  court_code text NOT NULL,
  phone_hash text NOT NULL CHECK (phone_hash ~ '^[0-9a-f]{64}$'),
  billing_day date NOT NULL,
  started_at timestamptz NOT NULL,
  room_code text NOT NULL,
  lobby_member_id uuid,
  customer_name text NOT NULL DEFAULT '',
  phone_last4 text NOT NULL DEFAULT '',
  amount bigint NOT NULL CHECK (amount >= 0),
  paid_amount bigint NOT NULL DEFAULT 0 CHECK (paid_amount >= 0 AND paid_amount <= amount),
  PRIMARY KEY (court_code, phone_hash, billing_day),
  CHECK (billing_day = (started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date)
);
ALTER TABLE public.vt_ticket_fee_ledger ADD COLUMN IF NOT EXISTS lobby_member_id uuid;
ALTER TABLE public.vt_ticket_fee_ledger ADD COLUMN IF NOT EXISTS customer_name text NOT NULL DEFAULT '';
ALTER TABLE public.vt_ticket_fee_ledger ADD COLUMN IF NOT EXISTS phone_last4 text NOT NULL DEFAULT '';
ALTER TABLE public.vt_ticket_fee_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vt_ticket_fee_ledger FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.vt_ticket_fee_ledger TO service_role;

-- Only the server-confirmed start marker can create a new daily fee.
-- Historical rows are never overwritten or removed when a new day starts.
CREATE OR REPLACE FUNCTION public.vt_capture_ticket_fee()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  v_day date;
  v_hash text;
  v_court text;
  v_room text;
  v_price_text text;
  v_price bigint;
BEGIN
  IF NEW.ticket_started_at IS NULL OR NOT coalesce(NEW.ready,false) OR coalesce(NEW.is_social_only,true) THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF NEW.ticket_started_at IS NOT DISTINCT FROM OLD.ticket_started_at THEN RETURN NEW; END IF;
  END IF;
  v_day := (NEW.ticket_started_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  IF v_day IS DISTINCT FROM (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
    OR NEW.attendance_date IS DISTINCT FROM v_day THEN RETURN NEW; END IF;
  v_court := upper(trim(NEW.court_code));
  v_room := upper(trim(NEW.room_code));
  SELECT gs.phone_hash INTO v_hash FROM public.guest_sessions gs
    WHERE gs.id=NEW.session_id AND gs.status='active'
      AND gs.expires_at>now() AND gs.court_code=NEW.court_code AND gs.room_code=NEW.room_code;
  IF v_hash IS NULL OR v_hash !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'Không xác định được khách để ghi phí vé.';
  END IF;
  -- One customer per venue per Vietnam calendar day, even across rooms/devices.
  -- A retry cannot change either the amount or prior payment.
  IF EXISTS (SELECT 1 FROM public.vt_ticket_fee_ledger
    WHERE court_code=v_court AND phone_hash=v_hash AND billing_day=v_day) THEN
    RETURN NEW;
  END IF;
  SELECT r.value->>'ticketPrice' INTO STRICT v_price_text
  FROM public.peakzone_state s
  CROSS JOIN LATERAL jsonb_array_elements((s.data::jsonb)->'rooms') AS r(value)
  WHERE upper(trim(s.court_code))=v_court
    AND upper(trim(r.value->>'code'))=v_room;
  IF v_price_text IS NULL OR v_price_text !~ '^[0-9]+$' THEN
    RAISE EXCEPTION 'Giá vé không hợp lệ; không tạo phí vé.';
  END IF;
  v_price := v_price_text::bigint;
  INSERT INTO public.vt_ticket_fee_ledger(court_code,phone_hash,billing_day,started_at,room_code,lobby_member_id,customer_name,phone_last4,amount)
  VALUES(v_court,v_hash,v_day,NEW.ticket_started_at,v_room,NEW.id,
    left(coalesce(NEW.display_name,''),80),right(regexp_replace(coalesce(NEW.phone,''),'[^0-9]','','g'),4),v_price)
  ON CONFLICT(court_code,phone_hash,billing_day) DO NOTHING;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.vt_capture_ticket_fee() FROM PUBLIC, anon, authenticated;
DROP TRIGGER IF EXISTS vt_capture_ticket_fee ON public.pz_lobby_members;
CREATE TRIGGER vt_capture_ticket_fee
AFTER INSERT OR UPDATE OF ticket_started_at ON public.pz_lobby_members
FOR EACH ROW EXECUTE FUNCTION public.vt_capture_ticket_fee();

-- Customer can see only their own ticket fees, authenticated by the existing lobby token.
CREATE OR REPLACE FUNCTION public.vt_my_ticket_fee_balance(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, extensions, pg_temp AS $$
DECLARE v_court text; v_hash text; v_today date; v_result jsonb;
BEGIN
  IF nullif(trim(p_token),'') IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT upper(trim(m.court_code)),g.phone_hash INTO v_court,v_hash
  FROM public.pz_lobby_members m JOIN public.guest_sessions g ON g.id=m.session_id
  WHERE m.token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex')
    AND m.left_at IS NULL AND g.status='active' AND g.expires_at>now()
    AND g.court_code=m.court_code AND g.room_code=m.room_code
  LIMIT 1;
  IF v_court IS NULL OR v_hash IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  v_today := (clock_timestamp() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date;
  SELECT jsonb_build_object(
    'status','ok','day',v_today,
    'previous_due',coalesce(sum(amount-paid_amount) FILTER (WHERE billing_day<v_today),0),
    'today_due',coalesce(sum(amount-paid_amount) FILTER (WHERE billing_day=v_today),0),
    'total_due',coalesce(sum(amount-paid_amount),0),
    'today_started',count(*) FILTER (WHERE billing_day=v_today)>0)
  INTO v_result FROM public.vt_ticket_fee_ledger
  WHERE court_code=v_court AND phone_hash=v_hash AND billing_day<=v_today;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.vt_my_ticket_fee_balance(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vt_my_ticket_fee_balance(text) TO anon,authenticated;

-- Isolated report for verified venue owner. No access to other venues.
CREATE OR REPLACE FUNCTION public.vt_owner_ticket_fees(p_owner text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_court text; v_result jsonb;
BEGIN
  IF nullif(trim(p_owner),'') IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  v_court:=upper(trim(coalesce(public.pz_owner_token_court(p_owner),'')));
  IF v_court='' THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  SELECT jsonb_build_object('status','ok','rows',coalesce(jsonb_agg(
    jsonb_build_object('customer_ref',phone_hash,'day',billing_day,'room',room_code,
      'member_id',lobby_member_id,'name',customer_name,'phone_last4',phone_last4,'amount',amount,'paid',paid_amount,'due',amount-paid_amount)
    ORDER BY billing_day,phone_hash),'[]'::jsonb))
    INTO v_result FROM public.vt_ticket_fee_ledger WHERE court_code=v_court;
  RETURN v_result;
END $$;
REVOKE ALL ON FUNCTION public.vt_owner_ticket_fees(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vt_owner_ticket_fees(text) TO anon, authenticated;

-- Set the verified amount paid for ONE dated ticket; optimistic compare prevents
-- overwriting a concurrent owner adjustment. No automatic settlement.
CREATE OR REPLACE FUNCTION public.vt_owner_ticket_set_paid(
 p_owner text,p_customer_ref text,p_day date,p_expected_paid bigint,p_paid bigint
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER
SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE v_court text; v_amount bigint; v_paid bigint;
BEGIN
  IF nullif(trim(p_owner),'') IS NULL THEN RETURN jsonb_build_object('status','unauthorized'); END IF;
  v_court:=upper(trim(coalesce(public.pz_owner_token_court(p_owner),'')));
  IF v_court='' OR p_day IS NULL OR p_paid IS NULL OR p_expected_paid IS NULL
    OR p_paid<0 THEN RETURN jsonb_build_object('status','invalid'); END IF;
  SELECT amount,paid_amount INTO v_amount,v_paid FROM public.vt_ticket_fee_ledger
  WHERE court_code=v_court AND phone_hash=p_customer_ref AND billing_day=p_day FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('status','not_found'); END IF;
  IF v_paid=p_paid THEN RETURN jsonb_build_object('status','ok','paid',v_paid); END IF;
  IF v_paid<>p_expected_paid THEN RETURN jsonb_build_object('status','conflict','paid',v_paid); END IF;
  IF p_paid>v_amount THEN RETURN jsonb_build_object('status','invalid_amount'); END IF;
  UPDATE public.vt_ticket_fee_ledger SET paid_amount=p_paid
  WHERE court_code=v_court AND phone_hash=p_customer_ref AND billing_day=p_day;
  RETURN jsonb_build_object('status','ok','paid',p_paid,'due',v_amount-p_paid);
END $$;
REVOKE ALL ON FUNCTION public.vt_owner_ticket_set_paid(text,text,date,bigint,bigint) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.vt_owner_ticket_set_paid(text,text,date,bigint,bigint) TO anon,authenticated;

NOTIFY pgrst,'reload schema';
COMMIT;
