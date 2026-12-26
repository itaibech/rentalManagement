-- Paying your share of an expense straight to whoever paid it: a transfer linked to the expense.
-- merge_expense turns a special payment ("X paid for Y") into such a transfer toward another expense,
-- in one step (balances stay exactly the same, the duplicate expense line disappears).
-- Apply once: npx supabase db query --remote=hyeslwlewvvjiyizoduf -f supabase/008_expense_payments.sql
set search_path to rental, public;

alter table transfers add column if not exists expense_id int references expenses(id) on delete set null;

create or replace function rental.merge_expense(src int, target int) returns int
language plpgsql security invoker set search_path = '' as $$
declare
  e rental.expenses;
  new_id int;
begin
  if not rental.is_member() then raise exception 'אין הרשאה'; end if;
  select * into e from rental.expenses where id = src;
  if e.id is null or not exists (select 1 from rental.expenses where id = target) or src = target then
    raise exception 'ההוצאה לא נמצאה';
  end if;
  if coalesce(array_length(e.for_members, 1), 0) <> 1 or e.for_members[1] = e.paid_by then
    raise exception 'אפשר לאחד רק תשלום מיוחד ששולם עבור שותף אחד';
  end if;
  insert into rental.transfers (date, from_member, to_member, amount, method, note, settled, expense_id)
    values (e.date, e.paid_by, e.for_members[1], e.amount, 'העברה בנקאית', e.description, e.settled, target)
    returning id into new_id;
  update rental.attachments set transfer_id = new_id, expense_id = null where expense_id = src;
  delete from rental.expenses where id = src;
  return new_id;
end $$;
revoke all on function rental.merge_expense(int, int) from public, anon;
grant execute on function rental.merge_expense(int, int) to authenticated;
notify pgrst, 'reload schema';
