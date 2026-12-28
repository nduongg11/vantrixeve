-- ============================================================================
-- Migration 84: Unlock Sâm Lốc & Phỏm + First Payment +500 Coins + Owner Reclaim
-- Vân Trì Pickleball / PeakZone Pro
-- ============================================================================

-- 1. Cột đánh dấu đã nhận thưởng 500 xu lần đầu thanh toán tại sân
alter table if exists public.pz_board_wallets
  add column if not exists first_payment_bonus_claimed boolean not null default false;

-- 2. Mở khóa cấu hình Sâm Lốc và Phỏm nếu có bảng cấu hình trò chơi
do $$
begin
  if exists (
    select 1 from information_schema.tables
    where table_schema = 'public' and table_name = 'pz_board_games'
  ) then
    update public.pz_board_games
    set is_locked = false,
        is_enabled = true,
        updated_at = now()
    where lower(slug) in ('samloc', 'sam-loc', 'sam_loc', 'phom', 'ta-la', 'tala');
  end if;
end $$;

-- 3. RPC cộng 500 xu khi khách thanh toán chơi lần đầu tại sân
create or replace function public.pz_grant_first_payment_bonus(p_member_id uuid)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_claimed boolean;
  v_new_balance bigint;
begin
  insert into public.pz_board_wallets (member_id, balance, first_payment_bonus_claimed)
  values (p_member_id, 0, false)
  on conflict (member_id) do nothing;

  select first_payment_bonus_claimed into v_claimed
  from public.pz_board_wallets
  where member_id = p_member_id
  for update;

  if v_claimed then
    return jsonb_build_object(
      'ok', false,
      'reason', 'already_claimed',
      'message', 'Khách đã nhận 500 xu thưởng thanh toán lần đầu trước đó.'
    );
  end if;

  update public.pz_board_wallets
  set balance = balance + 500,
      first_payment_bonus_claimed = true,
      updated_at = now()
  where member_id = p_member_id
  returning balance into v_new_balance;

  insert into public.pz_board_coin_ledger (member_id, delta, reason, note, created_at)
  values (p_member_id, 500, 'first_payment_bonus', 'Thưởng 500 xu thanh toán chơi lần đầu tại sân', now());

  return jsonb_build_object(
    'ok', true,
    'added', 500,
    'balance', v_new_balance
  );
end;
$$;

-- 4. RPC cho Chủ sân thu hồi số xu tùy chọn
create or replace function public.pz_owner_reclaim_coins(
  p_member_id uuid,
  p_amount bigint,
  p_note text default 'Chủ sân thu hồi xu'
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_balance bigint;
begin
  if p_amount is null or p_amount <= 0 then
    raise exception 'Số xu thu hồi phải lớn hơn 0';
  end if;

  select balance into v_balance
  from public.pz_board_wallets
  where member_id = p_member_id
  for update;

  if v_balance is null or v_balance < p_amount then
    raise exception 'Số dư không đủ để thu hồi';
  end if;

  update public.pz_board_wallets
  set balance = balance - p_amount,
      updated_at = now()
  where member_id = p_member_id
  returning balance into v_balance;

  insert into public.pz_board_coin_ledger (member_id, delta, reason, note, created_at)
  values (p_member_id, -p_amount, 'owner_reclaim', coalesce(nullif(trim(p_note), ''), 'Chủ sân thu hồi xu'), now());

  return jsonb_build_object(
    'ok', true,
    'reclaimed', p_amount,
    'balance', v_balance
  );
end;
$$;
