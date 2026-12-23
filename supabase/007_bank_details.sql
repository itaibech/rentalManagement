-- Bank account per partner, shown in the transfer dialogs. Any partner can update them (page חשבונות בנק).
-- Values are entered in the app, never in this repo.
-- Apply once: npx supabase db query --remote=hyeslwlewvvjiyizoduf -f supabase/007_bank_details.sql
set search_path to rental, public;
create table if not exists bank_accounts (
  id serial primary key,
  member_id int not null unique references members(id) on delete cascade,
  holder text,
  bank text,
  branch text,
  account text not null,
  updated_at timestamptz not null default now(),
  updated_by text default (auth.jwt() ->> 'email')
);
alter table bank_accounts enable row level security;
drop policy if exists bank_accounts_members on bank_accounts;
create policy bank_accounts_members on bank_accounts for all using (rental.is_member()) with check (rental.is_member());
notify pgrst, 'reload schema';
