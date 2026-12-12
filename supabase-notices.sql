-- Notice board for Mr. Du Boulay's Edu Support
-- Run this once in Supabase > SQL Editor > New query. (It adds to the setup you already ran.)

create table public.notices (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  body text not null check (char_length(body) between 1 and 2000),
  pinned boolean not null default false,
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.notices enable row level security;

-- Anyone can read notices. Only teachers post or remove them.
create policy "anyone views notices" on public.notices
  for select to anon, authenticated using (true);
create policy "teachers add notices" on public.notices
  for insert to authenticated with check (public.is_teacher() and author_id = auth.uid());
create policy "teachers remove notices" on public.notices
  for delete to authenticated using (public.is_teacher());

-- Lets visitors who are not signed in load lists that include author names. Row rules still hide every profile from them.
grant select on public.profiles to anon;
grant select on public.notices to anon, authenticated;
grant insert, delete on public.notices to authenticated;

alter publication supabase_realtime add table public.notices;
