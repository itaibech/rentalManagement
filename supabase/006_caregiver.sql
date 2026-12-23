-- מטפלת fund: instead of paying לינה directly, a partner can pay into the caregiver fund.
-- Such a transfer still counts as paid to לינה (balances unchanged); held_by keeps the cash (default איה).
-- Payments to the caregiver come out of the fund, each with proof attached.
-- Apply once: npx supabase db query --remote=hyeslwlewvvjiyizoduf -f supabase/006_caregiver.sql
set search_path to rental, public;

alter table transfers add column if not exists caregiver boolean not null default false;
alter table transfers add column if not exists held_by int references members(id);
alter table transfers add column if not exists created_at timestamptz not null default now();
alter table transfers add column if not exists created_by text default (auth.jwt() ->> 'email');

create or replace function rental.default_fund_holder() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.caregiver and new.held_by is null then
    new.held_by := (select id from rental.members where name = 'איה');
  end if;
  return new;
end $$;
drop trigger if exists transfers_fund_holder on transfers;
create trigger transfers_fund_holder before insert or update on transfers for each row execute function rental.default_fund_holder();

create table if not exists caregiver_payments (
  id serial primary key,
  date date not null default current_date,
  amount numeric(10,2) not null check (amount > 0),
  paid_by int not null references members(id),
  method text not null default 'העברה בנקאית',
  note text,
  created_at timestamptz not null default now(),
  created_by text default (auth.jwt() ->> 'email')
);
alter table caregiver_payments enable row level security;
drop policy if exists caregiver_payments_members on caregiver_payments;
create policy caregiver_payments_members on caregiver_payments for all using (rental.is_member()) with check (rental.is_member());

alter table attachments add column if not exists caregiver_payment_id int references caregiver_payments(id) on delete cascade;
notify pgrst, 'reload schema';
