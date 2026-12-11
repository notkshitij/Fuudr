alter table public.dish_video_submissions
  drop constraint dish_video_submissions_google_place_id_check,
  add constraint dish_video_submissions_google_place_id_check
    check (
      char_length(google_place_id) between 1 and 1000
      and google_place_id ~ '^[A-Za-z0-9_-]+$'
    );
