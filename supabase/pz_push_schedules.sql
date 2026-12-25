-- PeakZone: lịch gửi lời mời ra sân tự động (múi giờ Asia/Ho_Chi_Minh)
create table if not exists public.pz_push_schedules (
  id uuid primary key default gen_random_uuid(),
  court_code text not null,
  owner_email text not null,
  title text not null check (char_length(title) between 1 and 60),
  body text not null check (char_length(body) between 1 and 240),
  send_time time not null,
  audience text not null default 'all' check (audience in ('all','selected')),
  selected_phones jsonb not null default '[]'::jsonb,
  days_of_week integer[] not null default array[0,1,2,3,4,5,6], -- 0=CN ... 6=T7
  url text not null default '/',
  enabled boolean not null default true,
  last_sent_date date,
  last_sent_at timestamptz,
  last_sent_count integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists pz_push_schedules_due_idx on public.pz_push_schedules (court_code, enabled, send_time);
alter table public.pz_push_schedules enable row level security;
-- Không tạo policy cho anon/authenticated. Edge Function dùng service-role key.
