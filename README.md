# Mr. Du Boulay's Edu Support

A class website with YouTube lesson links, a PDF library and subject chat. The page is plain HTML and JavaScript, and Supabase stores the data, files and logins.

## One-time setup

1. **Create the database.** In Supabase open SQL Editor, choose New query, paste all of `supabase-setup.sql`, and press Run.
2. **Check `config.js`.** It must hold your project URL and the publishable key (starts with `sb_publishable_`). Never put a secret key there.
3. **Turn on GitHub Pages.** In this repository open Settings, then Pages. Under Build and deployment choose Deploy from a branch, pick `main` and `/ (root)`, and save. The site address appears there after a minute.
4. **Create your account** on the live site with Create account.
5. **Make yourself a teacher.** In the SQL Editor run this with your email:

   ```sql
   update public.profiles set role = 'teacher'
     where id = (select id from auth.users where email = 'you@example.com');
   ```

   Reload the site. You can now post videos and upload PDFs.

## Who can do what

| | Not signed in | Student | Teacher |
|---|---|---|---|
| Watch videos, open PDFs | yes | yes | yes |
| Read and send chat | no | yes | yes |
| Delete own chat messages | | yes | yes |
| Post videos, upload PDFs | no | no | yes |
| Delete anything | no | no | yes |

## Settings worth checking in Supabase

- **Authentication, then Sign In / Providers, then Email.** If you turn off Confirm email, students can sign in right after creating an account. If you leave it on, each student must click a link in an email first. The free plan sends only a few confirmation emails per hour, so turning it off is easier for a class.
- **Authentication, then Sign In / Providers.** To stop strangers creating accounts, switch off Allow new users to sign up once your class has joined, or share one class sign-up window.
- To let students post videos too, change `public.is_teacher()` to `true` in the "teachers add videos" policy in `supabase-setup.sql` before running it.

## Notice board

Teachers see a **Post a notice** form above the tabs. Notices show a date and can be pinned to the top. Everyone who visits can read them, signed in or not. To switch this on, run `supabase-notices.sql` once in the Supabase SQL Editor.

## Files

- `index.html`: the page and its styles
- `app.js`: sign-in, videos, library and chat
- `config.js`: Supabase address and publishable key
- `supabase-setup.sql`: tables, access rules, PDF storage
- `supabase-notices.sql`: adds the notice board
- `img/`: banner and classroom pictures

## If you are stuck as Student

If you set yourself as a teacher but the site still says Student, or a red notice mentions permissions, run this once in the SQL Editor, then sign out and back in:

```sql
grant usage on schema public to anon, authenticated;
grant select on public.videos, public.documents to anon, authenticated;
grant insert, delete on public.videos, public.documents to authenticated;
grant select on public.profiles to authenticated;
grant select, insert, delete on public.messages to authenticated;
grant update (display_name) on public.profiles to authenticated;
```

If videos, the library or notices fail to load for visitors who are not signed in with "permission denied for table profiles", run `grant select on public.profiles to anon;` once. It is safe: the row rules still show no profiles to signed-out visitors.
