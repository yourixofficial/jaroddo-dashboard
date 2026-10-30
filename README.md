# Jaroddo — Dashboard

Vue 3 + Vite admin dashboard for the Jaroddo app. Admins can:

- create, edit, publish and delete **collections** (title, description, cover image)
- add, edit and delete **products** in a collection (photos, price, sizes, colours, description)
- create, block, edit and delete **users** — with a password you share, or an invitation email

Data lives in Supabase and is shared with the Ionic app in `../Jaroddo-app`.

## Project structure

```
supabase/
  setup.sql                      Tables, security rules, storage — safe to run again any time
  functions/admin-users/index.ts Edge Function for creating/blocking/deleting logins
public/.htaccess                 Lets routes like /set-password work on Apache hosting
src/
  lib/          supabase client, auth, image storage, admin-users call, formatting
  components/   BaseDialog, ImageUpload (cover), ImageGallery (product photos), ProductDialog
  views/        Login, SetPassword, Collections, CollectionEdit, Users
```

Images are stored in the public `product-images` bucket. The database stores the **path**
(e.g. `products/3f2c….jpg`); turn it into a URL with
`supabase.storage.from('product-images').getPublicUrl(path)`.

## Setup (one time)

1. **Database** — Supabase → *SQL Editor* → *New query* → paste `supabase/setup.sql` → *Run*.
2. **Close public sign-up** — *Authentication* → *Sign In / Providers* → turn off
   *Allow new users to sign up* (keep Email enabled).
3. **Admin account** — *Authentication* → *Users* → *Add user* → *Create new user*
   (tick *Auto Confirm User*), then in the SQL Editor:
   ```sql
   insert into public.profiles (id, email) select id, email from auth.users on conflict do nothing;
   update public.profiles set role = 'admin', active = true where email = 'you@example.com';
   ```
4. **Edge Function** — *Edge Functions* → *Deploy a new function* → *Via Editor*. Name it exactly
   `admin-users`, replace the example code with `supabase/functions/admin-users/index.ts`, *Deploy*.
   (An older `invite-user` function can be deleted; `admin-users` replaces it.)
5. **Redirect URLs** — *Authentication* → *URL Configuration*:
   Site URL `https://jaroddo.jouwwebvriend.nl`; Redirect URLs `https://jaroddo.jouwwebvriend.nl/**`
   and `http://localhost:5173/**`.
6. **Email (only for invitations / password resets)** — Supabase's built-in mailer only sends to
   members of your Supabase team and just a few per hour. To email real customers, add your own
   SMTP server under *Authentication* → *Emails* → *SMTP Settings* (e.g. a mailbox on your hosting).
   Creating users with a password works without this.
7. **Keys** — `cp .env.example .env` and fill in the Project URL and the anon/publishable key
   (*Project Settings* → *API Keys*). Never use the secret/service_role key here.

## Development

```bash
npm install
npm run dev        # http://localhost:5173
```

## Production (jaroddo.jouwwebvriend.nl)

```bash
npm run build      # outputs dist/
```

Upload the **contents** of `dist/` — including the hidden `.htaccess` file — to the subdomain's
document root via FTP (in Finder, Cmd+Shift+. shows hidden files). Make sure SSL (HTTPS) is on.
The `.env` values are baked in at build time — rebuild after changing them.
