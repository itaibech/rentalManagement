-- Transfer receipts: screenshots / bank confirmations attached to a transfer.
alter table rental.attachments add column if not exists transfer_id int references rental.transfers(id) on delete cascade;
notify pgrst, 'reload schema';
