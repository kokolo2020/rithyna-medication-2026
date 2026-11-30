-- Therapist portraits are private directory data, keyed to the listing ID.
-- Existing directory RLS permits only the schedule-admin Papa for that team.
begin;
alter table public.care_directory add column therapist_jpeg text
 check (therapist_jpeg is null or (
   char_length(therapist_jpeg) between 20 and 24000 and
   char_length(therapist_jpeg)%4=0 and therapist_jpeg ~ '^/9j/[A-Za-z0-9+/]*={0,2}$'
 ));
grant update(therapist_jpeg) on public.care_directory to authenticated;
commit;
