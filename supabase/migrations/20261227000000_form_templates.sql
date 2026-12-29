-- Forms a teacher uploads to be filled from her observations.
-- Each teacher sees and changes only her own forms. No admin policy on purpose.
create table if not exists public.form_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  kind text not null check (kind in ('docx', 'pdf', 'image')),
  storage_path text not null check (char_length(storage_path) <= 500),
  fields jsonb not null default '[]'::jsonb,
  page_count int not null default 1 check (page_count between 1 and 30),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists form_templates_user_id_idx on public.form_templates (user_id);

alter table public.form_templates enable row level security;

create policy "Owner can read own form templates" on public.form_templates
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Owner can add own form templates" on public.form_templates
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "Owner can update own form templates" on public.form_templates
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Owner can delete own form templates" on public.form_templates
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Private bucket: files live under a folder named by the owner's user id.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'form-templates', 'form-templates', false, 10485760,
  array[
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/pdf', 'image/png', 'image/jpeg'
  ]
)
on conflict (id) do nothing;

create policy "Owner can read own form files" on storage.objects
  for select to authenticated
  using (bucket_id = 'form-templates' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owner can upload own form files" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'form-templates' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Owner can delete own form files" on storage.objects
  for delete to authenticated
  using (bucket_id = 'form-templates' and (storage.foldername(name))[1] = (select auth.uid())::text);
