-- Apply after the creator reward ledger and UPI withdrawal migrations.
-- Uses the same admin authorization as video/catalog approvals.
alter table public.creator_reward_withdrawals
  add column reviewed_by uuid references auth.users(id) on delete set null,
  add column reviewed_at timestamptz;
create index creator_reward_withdrawals_status_idx
  on public.creator_reward_withdrawals(status,created_at desc,id desc);

-- Allows admin realtime subscriptions to receive withdrawal events.
-- Creators retain their existing owner-only read policy and cannot write.
create policy "Admins read creator withdrawals" on public.creator_reward_withdrawals
  for select to authenticated using (public.can_moderate_reels());

create function public.admin_pending_creator_withdrawals_count()
returns bigint language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_moderate_reels() then raise exception 'Not authorized'; end if;
  return (select count(*) from public.creator_reward_withdrawals where status='pending');
end;
$$;

create function public.admin_creator_withdrawals(p_status text default 'pending',p_offset integer default 0,p_limit integer default 50)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rows jsonb; v_total bigint;
begin
  if not public.can_moderate_reels() then raise exception 'Not authorized'; end if;
  if p_status is null or p_status not in ('all','pending','paid','failed','cancelled') then raise exception 'Invalid status'; end if;
  if p_offset is null or p_offset < 0 or p_limit is null or p_limit < 1 or p_limit > 100 then raise exception 'Invalid page'; end if;
  select count(*) into v_total from public.creator_reward_withdrawals w where p_status='all' or w.status=p_status;
  select coalesce(jsonb_agg(to_jsonb(r) order by r.created_at desc,r.id desc),'[]'::jsonb) into v_rows from (
    select w.id,w.user_id,w.amount_paise,w.upi_id,w.status,w.payment_reference,w.created_at,w.updated_at,
      w.reviewed_by,w.reviewed_at,p.full_name as creator_name,p.username as creator_username
    from public.creator_reward_withdrawals w left join public.profiles p on p.id=w.user_id
    where p_status='all' or w.status=p_status
    order by w.created_at desc,w.id desc limit p_limit offset p_offset
  ) r;
  return jsonb_build_object('rows',v_rows,'total',v_total);
end;
$$;

create function public.admin_update_creator_withdrawal(p_id uuid,p_status text,p_payment_reference text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid;
  v_row public.creator_reward_withdrawals;
  v_reference text := nullif(btrim(p_payment_reference),'');
begin
  if not public.can_moderate_reels() then raise exception 'Not authorized'; end if;
  if p_status is null or p_status not in ('pending','paid','failed','cancelled') then raise exception 'Invalid status'; end if;
  if length(v_reference) > 200 then raise exception 'Payment reference must be 200 characters or fewer'; end if;
  if p_status='paid' and v_reference is null then raise exception 'Enter the UPI transaction reference before marking paid'; end if;
  select user_id into v_user from public.creator_reward_withdrawals where id=p_id;
  if not found then raise exception 'Withdrawal not found'; end if;
  if v_user is null then raise exception 'The creator account was deleted; this request cannot be changed'; end if;
  -- Same lock order as creator submissions: account, then withdrawal.
  perform 1 from public.creator_reward_accounts where user_id=v_user for update;
  select * into v_row from public.creator_reward_withdrawals where id=p_id for update;
  if not found then raise exception 'Withdrawal not found'; end if;
  if v_row.status <> 'pending' then
    if v_row.status=p_status and v_row.payment_reference is not distinct from v_reference then return to_jsonb(v_row); end if;
    raise exception 'This withdrawal is already finalized. Refresh to see its current status';
  end if;
  update public.creator_reward_withdrawals set status=p_status,payment_reference=v_reference,
    reviewed_by=(select auth.uid()),reviewed_at=now() where id=p_id returning * into v_row;
  return to_jsonb(v_row);
end;
$$;

revoke all on function public.admin_pending_creator_withdrawals_count() from public,anon;
revoke all on function public.admin_creator_withdrawals(text,integer,integer) from public,anon;
revoke all on function public.admin_update_creator_withdrawal(uuid,text,text) from public,anon;
grant execute on function public.admin_pending_creator_withdrawals_count() to authenticated;
grant execute on function public.admin_creator_withdrawals(text,integer,integer) to authenticated;
grant execute on function public.admin_update_creator_withdrawal(uuid,text,text) to authenticated;
notify pgrst, 'reload schema';
