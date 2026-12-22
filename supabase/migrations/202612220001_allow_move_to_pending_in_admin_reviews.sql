create or replace function public.admin_decide_reel(reel_id uuid, decision text)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
begin
  if not public.can_moderate_reels() then raise exception 'Not authorized'; end if;
  if decision not in ('approved', 'rejected', 'pending') then raise exception 'Invalid decision'; end if;
  if decision = 'approved' and exists (
    select 1 from public.reels r
    join public.catalog_suggestions s on s.id = r.catalog_suggestion_id
    where r.id = reel_id and s.status <> 'approved'
  ) then
    raise exception 'Review the restaurant and dish before approving the video';
  end if;
  update public.reels set approval_status = decision where id = reel_id;
  if not found then raise exception 'Reel not found'; end if;
end;
$function$;

create or replace function public.admin_decide_catalog_suggestion(
  p_suggestion_id uuid,
  p_decision text,
  p_partner_id uuid default null::uuid,
  p_menu_item_id uuid default null::uuid
)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_suggestion public.catalog_suggestions%rowtype;
  v_partner_id uuid;
  v_menu_item_id uuid;
  v_menu_partner_id uuid;
begin
  if not public.can_moderate_reels() then raise exception 'Not authorized'; end if;
  if p_decision not in ('approved', 'rejected', 'pending') then raise exception 'Invalid decision'; end if;
  select * into v_suggestion from public.catalog_suggestions where id = p_suggestion_id for update;
  if not found then raise exception 'Suggestion not found'; end if;
  if p_decision = 'pending' then
    if v_suggestion.status <> 'approved' then
      raise exception 'Only approved suggestions can be moved back to pending';
    end if;
    update public.catalog_suggestions
      set status = 'pending',
          approved_partner_id = null,
          approved_menu_item_id = null,
          reviewed_at = null
      where id = p_suggestion_id;
    update public.reels
      set approval_status = 'pending',
          partner_id = v_suggestion.existing_partner_id,
          menu_item_id = null
      where catalog_suggestion_id = p_suggestion_id;
    return;
  end if;
  if v_suggestion.status <> 'pending' then raise exception 'Suggestion already reviewed'; end if;
  if p_decision = 'approved' then
    if v_suggestion.video_url is null then raise exception 'Video upload is not complete'; end if;
    v_partner_id := coalesce(p_partner_id, v_suggestion.existing_partner_id);
    if v_partner_id is null then
      if exists (
        select 1 from public.partners p
        where lower(btrim(p.restaurant_name)) = lower(btrim(v_suggestion.restaurant_name))
          and p.latitude between v_suggestion.latitude - 0.0015 and v_suggestion.latitude + 0.0015
          and p.longitude between v_suggestion.longitude - 0.0015 and v_suggestion.longitude + 0.0015
      ) then
        raise exception 'A nearby restaurant with this name already exists. Select it before approving.';
      end if;
      insert into public.partners (restaurant_name, address, latitude, longitude, google_map_link, restaurant_type, catalog_verified)
      values (v_suggestion.restaurant_name, v_suggestion.address, v_suggestion.latitude,
        v_suggestion.longitude, v_suggestion.maps_url, 'Restaurant', true)
      returning id into v_partner_id;
    elsif not exists (select 1 from public.partners where id = v_partner_id) then
      raise exception 'Restaurant not found';
    end if;
    update public.partners set catalog_verified = true where id = v_partner_id;
    v_menu_item_id := p_menu_item_id;
    if v_menu_item_id is not null then
      select partner_id into v_menu_partner_id from public.menu_items where id = v_menu_item_id;
      if v_menu_partner_id is distinct from v_partner_id then raise exception 'Dish does not belong to restaurant'; end if;
    else
      select id into v_menu_item_id from public.menu_items
      where partner_id = v_partner_id and lower(btrim(name)) = lower(btrim(v_suggestion.dish_name))
      order by created_at limit 1;
      if v_menu_item_id is null then
        insert into public.menu_items (partner_id, category_name, name, price)
        values (v_partner_id, 'Other', v_suggestion.dish_name, null)
        returning id into v_menu_item_id;
      end if;
    end if;
    update public.catalog_suggestions set status = 'approved', approved_partner_id = v_partner_id,
      approved_menu_item_id = v_menu_item_id, reviewed_at = now() where id = p_suggestion_id;
    update public.reels set partner_id = v_partner_id, menu_item_id = v_menu_item_id
      where catalog_suggestion_id = p_suggestion_id;
  else
    update public.catalog_suggestions set status = 'rejected', reviewed_at = now() where id = p_suggestion_id;
    update public.reels set approval_status = 'rejected' where catalog_suggestion_id = p_suggestion_id;
  end if;
end;
$function$;
