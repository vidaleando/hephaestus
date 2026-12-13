-- Files made by the app (cycle reports, Excel exports), briefly stored so browsers that can't save a
-- file generated on the page (Firefox for Android) can download it from a short-lived signed link.
-- Private: each user can only touch files in the folder named after their user id.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'exports',
  'exports',
  false,
  10485760,
  array['application/pdf', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']
)
on conflict (id) do nothing;

create policy "Users read their own exports"
  on storage.objects for select to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users add their own exports"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users replace their own exports"
  on storage.objects for update to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);

create policy "Users delete their own exports"
  on storage.objects for delete to authenticated
  using (bucket_id = 'exports' and (storage.foldername(name))[1] = (select auth.uid())::text);
