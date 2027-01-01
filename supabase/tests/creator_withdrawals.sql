-- Only run in an EMPTY disposable PostgreSQL database.
-- psql -v ON_ERROR_STOP=1 -v ledger_migration=/path/to/20270101020000_creator_reward_ledger.sql
--   -v upi_migration=/path/to/20270101030000_creator_upi_withdrawal_requests.sql -f supabase/tests/creator_withdrawals.sql
begin;
create schema auth;
do $$ begin
  if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
  if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
end; $$;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('test.user_id',true),'')::uuid $$;
grant usage on schema public,auth to authenticated,anon;
create table public.reels(
  id uuid primary key default gen_random_uuid(), profile_owner_id uuid,
  approval_status text not null default 'pending', video_url text, created_at timestamptz default now()
);
insert into auth.users select ('00000000-0000-0000-0000-' || lpad(n::text,12,'0'))::uuid from generate_series(1,4) n;
insert into public.reels(profile_owner_id,approval_status,video_url)
select '00000000-0000-0000-0000-000000000001','approved','video' from generate_series(1,10);
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('test.jwt',true),''),'{}')::jsonb $$;
create table public.profiles(id uuid primary key,full_name text,username text);
insert into public.profiles values ('00000000-0000-0000-0000-000000000001','Creator One','creator1');
create or replace function public.can_moderate_reels()
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare allowed boolean;
begin
  if (select auth.uid()) is null then return false; end if;
  if (select auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin'
    or lower((select auth.jwt() ->> 'email')) = 'solvers.real@gmail.com' then return true; end if;
  if to_regclass('public.admin_users') is not null then
    execute 'select exists(select 1 from public.admin_users where lower(email) = lower($1) and is_active is not false)'
      into allowed using (select auth.jwt() ->> 'email');
    if allowed then return true; end if;
  end if;
  return false;
end;
$$;
revoke all on function public.can_moderate_reels() from public;
grant execute on function public.can_moderate_reels() to authenticated, anon;

\i :ledger_migration
\i :upi_migration
\ir ../migrations/20270101040000_admin_creator_withdrawals.sql
create function public.test_assert(p_condition boolean,p_message text)
returns void language plpgsql as $$ begin
  if p_condition is distinct from true then raise exception 'FAILED: %',p_message; end if;
end; $$;
create function public.test_reject(p_sql text,p_message text)
returns void language plpgsql as $$ begin
  execute p_sql;
  raise exception 'FAILED: statement accepted';
exception when raise_exception then
  if sqlerrm <> p_message then raise; end if;
end; $$;
select set_config('test.user_id','00000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select public.request_creator_reward_withdrawal(5000,'creator@bank','10000000-0000-4000-8000-000000000001');
select public.test_reject($q$select public.admin_creator_withdrawals()$q$,'Not authorized');
select public.test_reject($q$select public.admin_pending_creator_withdrawals_count()$q$,'Not authorized');
select public.test_reject($q$select public.admin_update_creator_withdrawal(gen_random_uuid(),'failed')$q$,'Not authorized');
reset role;
-- A second creator receives their own rewards and submits another request.
select set_config('test.user_id','00000000-0000-0000-0000-000000000002',true);
insert into public.reels(profile_owner_id,approval_status,video_url) select auth.uid(),'approved','video' from generate_series(1,5);
select public.request_creator_reward_withdrawal(5000,'second@bank','10000000-0000-4000-8000-000000000002');
set local role authenticated;
select public.test_assert((select count(*) from public.creator_reward_withdrawals)=1,'creator reads own request only');
reset role;
-- Same trusted JWT metadata and primary email checks as production moderation.
select set_config('test.user_id','00000000-0000-0000-0000-000000000004',true);
select set_config('test.jwt','{"app_metadata":{"role":"super_admin"}}',true);
set local role authenticated;
select public.test_assert(public.admin_pending_creator_withdrawals_count()=2,'badge counts all pending requests');
select public.test_assert((select count(*) from public.creator_reward_withdrawals)=2,'admin realtime read policy includes all requests');
select public.test_assert((public.admin_creator_withdrawals('all')->>'total')::int=2,'list total');
select public.test_assert(jsonb_array_length(public.admin_creator_withdrawals('pending',0,1)->'rows')=1,'pagination works');
select public.test_assert((public.admin_creator_withdrawals('paid')->>'total')::int=0,'status filter works');
select public.test_assert(exists(select 1 from jsonb_array_elements(public.admin_creator_withdrawals()->'rows') r where r->>'creator_username'='creator1' and r->>'upi_id'='creator@bank'),'admin receives name and saved UPI');
select public.test_reject($q$select public.admin_creator_withdrawals('bad')$q$,'Invalid status');
select public.test_reject($q$select public.admin_creator_withdrawals('pending',0,101)$q$,'Invalid page');
select public.test_reject($q$select public.admin_update_creator_withdrawal(gen_random_uuid(),'paid',' ')$q$,'Enter the UPI transaction reference before marking paid');
select public.test_reject($q$select public.admin_update_creator_withdrawal(gen_random_uuid(),'invalid')$q$,'Invalid status');
select public.test_reject($q$select public.admin_update_creator_withdrawal(gen_random_uuid(),'failed')$q$,'Withdrawal not found');
select public.admin_update_creator_withdrawal((select id from public.creator_reward_withdrawals where upi_id='creator@bank'),'pending',' TX-1 ');
select public.test_assert((select payment_reference from public.creator_reward_withdrawals where upi_id='creator@bank')='TX-1','pending reference saved and trimmed');
select public.admin_update_creator_withdrawal((select id from public.creator_reward_withdrawals where upi_id='creator@bank'),'paid','TX-1');
select public.admin_update_creator_withdrawal((select id from public.creator_reward_withdrawals where upi_id='creator@bank'),'paid','TX-1');
select public.test_assert(public.admin_pending_creator_withdrawals_count()=1,'paid requests leave pending badge');
select public.test_assert((select reviewed_by=auth.uid() and reviewed_at is not null from public.creator_reward_withdrawals where upi_id='creator@bank'),'admin identity and timestamp recorded');
select public.test_reject($q$select public.admin_update_creator_withdrawal((select id from public.creator_reward_withdrawals where upi_id='creator@bank'),'failed')$q$,'This withdrawal is already finalized. Refresh to see its current status');
select public.test_reject($q$select public.admin_update_creator_withdrawal((select id from public.creator_reward_withdrawals where upi_id='creator@bank'),'paid','DIFFERENT')$q$,'This withdrawal is already finalized. Refresh to see its current status');
select public.admin_update_creator_withdrawal((select id from public.creator_reward_withdrawals where upi_id='second@bank'),'failed');
select public.test_assert(public.admin_pending_creator_withdrawals_count()=0,'failed request leaves pending badge');
reset role;
select set_config('test.jwt','{}',true);
select set_config('test.user_id','00000000-0000-0000-0000-000000000001',true);
set local role authenticated;
select public.test_assert((public.get_creator_reward_summary()->>'available_paise')::int=7000,'paid withdrawal does not deduct twice');
select public.test_assert((select count(*) from public.creator_reward_withdrawals)=1,'creator still cannot read other destinations');
do $$ begin
  update public.creator_reward_withdrawals set payment_reference='forged';
  raise exception 'FAILED: direct update accepted';
exception when insufficient_privilege then null; end; $$;
reset role;
select set_config('test.user_id','00000000-0000-0000-0000-000000000002',true);
select public.test_assert((public.get_creator_reward_summary()->>'available_paise')::int=7000,'failed request releases funds');
rollback;
