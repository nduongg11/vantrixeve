-- Test the persistent ledger constraints and cross-midnight arithmetic.
-- Requires migration installed on a staging database. Everything rolls back.
BEGIN;
DO $$
DECLARE
  c text:='TEST-'||gen_random_uuid()::text;
  h text:=repeat('a',64);
  t1 timestamptz:='2026-12-29 23:59:59+07';
  t2 timestamptz:='2026-12-30 00:00:00+07';
  a bigint;
BEGIN
  INSERT INTO public.vt_ticket_fee_ledger(court_code,phone_hash,billing_day,started_at,room_code,amount)
  VALUES(c,h,'2026-12-29',t1,'A',60000);
  SELECT sum(amount-paid_amount) INTO a FROM public.vt_ticket_fee_ledger WHERE court_code=c;
  IF a<>60000 THEN RAISE EXCEPTION 'day 1'; END IF;
  -- The date changes; without an explicit start there is no INSERT.
  SELECT sum(amount-paid_amount) INTO a FROM public.vt_ticket_fee_ledger WHERE court_code=c;
  IF a<>60000 THEN RAISE EXCEPTION 'day 2 without start'; END IF;
  INSERT INTO public.vt_ticket_fee_ledger(court_code,phone_hash,billing_day,started_at,room_code,amount)
  VALUES(c,h,'2026-12-30',t2,'A',60000);
  INSERT INTO public.vt_ticket_fee_ledger(court_code,phone_hash,billing_day,started_at,room_code,amount)
  VALUES(c,h,'2026-12-30',t2,'B',80000)
  ON CONFLICT(court_code,phone_hash,billing_day) DO NOTHING;
  SELECT sum(amount-paid_amount) INTO a FROM public.vt_ticket_fee_ledger WHERE court_code=c;
  IF a<>120000 THEN RAISE EXCEPTION 'day 2 start and repeat'; END IF;
  UPDATE public.vt_ticket_fee_ledger SET paid_amount=60000 WHERE court_code=c AND billing_day='2026-12-29';
  SELECT sum(amount-paid_amount) INTO a FROM public.vt_ticket_fee_ledger WHERE court_code=c;
  IF a<>60000 THEN RAISE EXCEPTION 'old fee paid'; END IF;
END $$;
ROLLBACK;
