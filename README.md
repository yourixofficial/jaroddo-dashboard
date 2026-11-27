# JaRoddo — Dashboard

Vue 3 + Vite admin dashboard for the JaRoddo app. Admins can:

- create, edit, publish and delete **collections** (title, description, cover image)
- add, edit and delete **products** in a collection (photos, price, sizes, colours, description)
- create, block, edit and delete **users** — with a password you share, or an invitation email
- see and fulfil **orders** from the app's shop, and set shipping costs / pickup

Data lives in Supabase and is shared with the Ionic app in `../Jaroddo-app`.

## Project structure

```
supabase/
  setup.sql                      Tables, security rules, storage — safe to run again any time
  functions/admin-users/index.ts Edge Function for creating/blocking/deleting logins
  functions/create-payment/      Edge Function: checks the cart, stores the order, starts a Stripe Checkout payment
  functions/stripe-webhook/      Edge Function: Stripe reports payment status here → order marked paid
public/checkout-return.html      Page Stripe returns customers to; it opens the app again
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

## Shop & Stripe payments (one time)

The app's cart and checkout create orders through Edge Functions; the Stripe secret key only
lives in Supabase, never in the app or this dashboard.

1. **Database** — run `supabase/setup.sql` again (adds `orders`, `order_items`, `shop_settings`;
   also converts the old Mollie column if that version was run).
2. **Stripe key** — Stripe dashboard (in **Test mode**) → *Developers* → *API keys* → copy the
   *Secret key* (`sk_test_…`). In Supabase → *Edge Functions* → *Secrets* add `STRIPE_SECRET_KEY`.
3. **create-payment** — *Edge Functions* → *Deploy a new function* → *Via Editor*, name it exactly
   `create-payment`, paste `supabase/functions/create-payment/index.ts`, *Deploy*. Keep
   *Enforce JWT verification* **on**.
4. **stripe-webhook** — same, name `stripe-webhook`, paste `supabase/functions/stripe-webhook/index.ts`.
   Then in the function's *Details* turn *Enforce JWT verification* **off** (Stripe can't log in; every
   request is checked with the webhook signing secret instead), and *Save*.
5. **Webhook** — Stripe → *Developers* → *Webhooks* → *Add endpoint*:
   URL `https://<your-project>.supabase.co/functions/v1/stripe-webhook`, events
   `checkout.session.completed`, `checkout.session.async_payment_succeeded`,
   `checkout.session.async_payment_failed`, `checkout.session.expired`.
   Copy its *Signing secret* (`whsec_…`) into the Supabase secret `STRIPE_WEBHOOK_SECRET`.
6. **Payment methods** — Stripe → *Settings* → *Payment methods*: turn on iDEAL, Bancontact, cards,
   Apple Pay / Google Pay, etc. Checkout shows whatever is enabled there that fits the customer.
7. **Return page** — upload this dashboard again: `public/checkout-return.html` must be live at
   `https://jaroddo.jouwwebvriend.nl/checkout-return.html`. Stripe sends customers there after paying
   and it opens the app.
8. **Shipping** — Dashboard → *Orders* → *Shipping & pickup*: set the fee, free-shipping amount and
   pickup address.
9. **Test** — place an order in the app and pay with card `4242 4242 4242 4242` (any future date, any
   CVC), or choose iDEAL and click *Authorize* on Stripe's test page. The order should turn *Paid* in
   the app and in *Orders* within seconds.
10. **Go live** — switch Stripe to live mode, then repeat steps 2 and 5 with the live secret key and a
    live webhook endpoint (it has its own `whsec_…`).

If you deployed the earlier Mollie version: delete the `mollie-webhook` function and the
`MOLLIE_API_KEY` secret in Supabase.

Shipping countries (NL, BE) are set at the top of `create-payment/index.ts`. Unpaid orders expire
after ~30 minutes.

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
