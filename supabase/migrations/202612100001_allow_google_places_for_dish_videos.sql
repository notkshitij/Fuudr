alter table public.dish_video_submissions
  alter column partner_id drop not null,
  add column google_place_id text check (google_place_id ~ '^[A-Za-z0-9_-]{1,1000}$'),
  add column restaurant_maps_url text generated always as (
    'https://www.google.com/maps/search/?api=1&query=restaurant&query_place_id=' || google_place_id
  ) stored,
  add constraint dish_video_restaurant_required
    check (partner_id is not null or google_place_id is not null);
