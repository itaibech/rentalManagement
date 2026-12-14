-- Insurance policy per apartment per period, with the policy document attached.
-- Apply once: npx supabase db query --remote=hyeslwlewvvjiyizoduf -f supabase/005_insurance.sql
set search_path to rental, public;

create table if not exists insurance (
  id serial primary key,
  apartment_id int not null references apartments(id) on delete cascade,
  insurer text,
  policy_number text,
  start_date date not null,
  end_date date not null check (end_date > start_date),
  premium numeric(10,2),
  notes text
);
alter table insurance enable row level security;
drop policy if exists insurance_members on insurance;
create policy insurance_members on insurance for all using (rental.is_member()) with check (rental.is_member());

alter table attachments add column if not exists insurance_id int references insurance(id) on delete cascade;
notify pgrst, 'reload schema';
