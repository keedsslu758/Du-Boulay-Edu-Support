-- Mr. Du Boulay's Edu Support: Supabase setup
-- Paste this whole file into Supabase > SQL Editor > New query, then press Run.
-- It is safe to run once on a new project.

-- 1. People ---------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Student'
    check (char_length(display_name) between 1 and 40),
  role text not null default 'student' check (role in ('student', 'teacher')),
  created_at timestamptz not null default now()
);

-- Every new account gets a profile. Everyone starts as a student.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(left(trim(new.raw_user_meta_data ->> 'display_name'), 40), ''), 'Student')
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'teacher');
$$;

-- 2. Content --------------------------------------------------------------
create table public.videos (
  id uuid primary key default gen_random_uuid(),
  video_id text not null check (video_id ~ '^[A-Za-z0-9_-]{11}$'),
  title text not null check (char_length(title) between 1 and 120),
  note text not null default '' check (char_length(note) <= 300),
  subject text not null default 'other'
    check (subject in ('math', 'science', 'languages', 'history', 'other')),
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.documents (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  subject text not null default 'other'
    check (subject in ('math', 'science', 'languages', 'history', 'other')),
  file_path text not null,
  file_name text not null default '',
  size_bytes bigint not null default 0,
  author_id uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  channel text not null default 'general'
    check (channel in ('general', 'math', 'science', 'languages', 'history', 'other')),
  text text not null check (char_length(text) between 1 and 1000),
  author_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now()
);

create index messages_channel_created_idx on public.messages (channel, created_at desc);

-- 3. Access rules ---------------------------------------------------------
alter table public.profiles  enable row level security;
alter table public.videos    enable row level security;
alter table public.documents enable row level security;
alter table public.messages  enable row level security;

-- Profiles: signed-in people see names. You can change only your own display name.
create policy "signed-in read profiles" on public.profiles
  for select to authenticated using (true);
create policy "edit own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from anon, authenticated;
grant update (display_name) on public.profiles to authenticated;

-- Videos and library: anyone can view. Only teachers add or remove.
-- To let students post videos too, change is_teacher() to true in the insert policy below.
create policy "anyone views videos" on public.videos
  for select to anon, authenticated using (true);
create policy "teachers add videos" on public.videos
  for insert to authenticated with check (public.is_teacher() and author_id = auth.uid());
create policy "teachers remove videos" on public.videos
  for delete to authenticated using (public.is_teacher());

create policy "anyone views documents" on public.documents
  for select to anon, authenticated using (true);
create policy "teachers add documents" on public.documents
  for insert to authenticated with check (public.is_teacher() and author_id = auth.uid());
create policy "teachers remove documents" on public.documents
  for delete to authenticated using (public.is_teacher());

-- Chat: signed-in people read and write. You can delete your own messages; teachers can delete any.
create policy "signed-in read messages" on public.messages
  for select to authenticated using (true);
create policy "signed-in send messages" on public.messages
  for insert to authenticated with check (author_id = auth.uid());
create policy "remove own or any as teacher" on public.messages
  for delete to authenticated using (author_id = auth.uid() or public.is_teacher());

-- Permissions for the web page. Newer Supabase projects do not grant these automatically.
grant usage on schema public to anon, authenticated;
grant select on public.videos, public.documents to anon, authenticated;
grant insert, delete on public.videos, public.documents to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, delete on public.messages to authenticated;

-- 4. PDF storage ----------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pdfs', 'pdfs', true, 33554432, array['application/pdf'])
on conflict (id) do nothing;

create policy "teachers upload pdfs" on storage.objects
  for insert to authenticated with check (bucket_id = 'pdfs' and public.is_teacher());
create policy "teachers delete pdfs" on storage.objects
  for delete to authenticated using (bucket_id = 'pdfs' and public.is_teacher());

-- 5. Live updates ---------------------------------------------------------
alter publication supabase_realtime add table public.videos, public.documents, public.messages;

-- 6. Make yourself a teacher (run AFTER you have created your account on the site) ----
-- Replace the email, remove the two dashes at the start of the line, and run it:
-- update public.profiles set role = 'teacher'
--   where id = (select id from auth.users where email = 'you@example.com');
