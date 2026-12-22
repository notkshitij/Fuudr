drop function if exists public.admin_update_catalog_suggestion(
  uuid,
  text,
  text,
  text,
  double precision,
  double precision,
  text
);

create or replace function public.admin_update_catalog_suggestion(
  p_suggestion_id uuid,
  p_restaurant_name text,
  p_dish_name text,
  p_address text default null::text,
  p_latitude double precision default null::double precision,
  p_longitude double precision default null::double precision,
  p_maps_url text default null::text,
  p_existing_partner_id uuid default null::uuid
)
 returns void
 language plpgsql
 security definer
 set search_path to ''
as $function$
declare
  v_status text;
  v_restaurant_name text := btrim(coalesce(p_restaurant_name, ''));
  v_dish_name text := btrim(coalesce(p_dish_name, ''));
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
  v_maps_url text := nullif(btrim(coalesce(p_maps_url, '')), '');
begin
  if not public.can_moderate_reels() then raise exception 'Not authorized'; end if;
  if v_restaurant_name = '' then raise exception 'Restaurant name cannot be empty'; end if;
  if v_dish_name = '' then raise exception 'Dish name cannot be empty'; end if;
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'Enter both latitude and longitude, or leave both blank';
  end if;
  if p_latitude is not null and (p_latitude < -90 or p_latitude > 90) then
    raise exception 'Latitude must be between -90 and 90';
  end if;
  if p_longitude is not null and (p_longitude < -180 or p_longitude > 180) then
    raise exception 'Longitude must be between -180 and 180';
  end if;
  if p_existing_partner_id is not null and not exists (
    select 1 from public.partners where id = p_existing_partner_id
  ) then
    raise exception 'Selected restaurant not found';
  end if;

  select status into v_status
  from public.catalog_suggestions
  where id = p_suggestion_id
  for update;

  if not found then raise exception 'Suggestion not found'; end if;
  if v_status <> 'pending' then raise exception 'Only pending suggestions can be edited'; end if;

  update public.catalog_suggestions
    set restaurant_name = v_restaurant_name,
        dish_name = v_dish_name,
        address = v_address,
        latitude = p_latitude,
        longitude = p_longitude,
        maps_url = v_maps_url,
        existing_partner_id = p_existing_partner_id
    where id = p_suggestion_id;
end;
$function$;

revoke all on function public.admin_update_catalog_suggestion(uuid, text, text, text, double precision, double precision, text, uuid) from public, anon;
grant execute on function public.admin_update_catalog_suggestion(uuid, text, text, text, double precision, double precision, text, uuid) to authenticated;

notify pgrst, 'reload schema';
