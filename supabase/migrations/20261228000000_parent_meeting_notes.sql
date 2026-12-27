-- Notes a teacher writes after a parent meeting about one child.
-- Each teacher sees and changes only her own notes, and only for her own children.
create table if not exists public.parent_meeting_notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  child_id uuid not null references public.children_identity_secure(id) on delete cascade,
  meeting_date date not null default current_date,
  summary text not null check (char_length(summary) between 1 and 8000),
  follow_up text check (follow_up is null or char_length(follow_up) <= 4000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists parent_meeting_notes_child_idx
  on public.parent_meeting_notes (child_id, meeting_date desc);

alter table public.parent_meeting_notes enable row level security;

create policy "Owner can read own meeting notes" on public.parent_meeting_notes
  for select to authenticated using ((select auth.uid()) = user_id);

-- A note can only be attached to a child that belongs to the same teacher.
create policy "Owner can add own meeting notes" on public.parent_meeting_notes
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.children_identity_secure c
      where c.id = child_id and c.user_id = (select auth.uid())
    )
  );

create policy "Owner can update own meeting notes" on public.parent_meeting_notes
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check (
    (select auth.uid()) = user_id
    and exists (
      select 1 from public.children_identity_secure c
      where c.id = child_id and c.user_id = (select auth.uid())
    )
  );

create policy "Owner can delete own meeting notes" on public.parent_meeting_notes
  for delete to authenticated using ((select auth.uid()) = user_id);
