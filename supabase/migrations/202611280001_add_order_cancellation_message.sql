alter table public.orders
  add column cancellation_message text
  check (char_length(cancellation_message) <= 500);
