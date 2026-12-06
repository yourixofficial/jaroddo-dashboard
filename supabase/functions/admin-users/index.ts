// Supabase Edge Function: admin-users
//
// Creating, blocking or deleting logins needs the secret (service-role) key, which must
// never be shipped to a browser. The dashboard calls this function instead; it checks
// that the caller is an active admin and then does the privileged work server-side.
// Replaces the separate invite-user function from the original setup.
//
// Body: { action: 'create', email, full_name?, role?, password? }   no password → invitation email
//       { action: 'update', id, full_name?, role?, active?, password? }   active: true also approves
//                                                                          an account that signed up in the app
//       { action: 'delete', id }

import { createClient } from 'npm:@supabase/supabase-js@2';

// Sites allowed to call this function. The first one is used for invitation links by default.
const ALLOWED_ORIGINS = ['https://jaroddo.jouwwebvriend.nl', 'http://localhost:5173'];

const MIN_PASSWORD = 8;
const BAN_FOREVER = '876000h'; // ~100 years: how Supabase blocks a login

Deno.serve(async (req) => {
  const origin = req.headers.get('Origin') ?? '';
  const siteUrl = ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0];
  const corsHeaders = {
    'Access-Control-Allow-Origin': siteUrl,
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const admin = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  // Who is calling, and are they an active admin?
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: { user: caller } } = await admin.auth.getUser(token);
  if (!caller) return json({ error: 'You are not signed in.' }, 401);

  const { data: me, error: meError } = await admin
    .from('profiles').select('role, active').eq('id', caller.id).maybeSingle();
  if (meError) return json({ error: `Could not check your profile: ${meError.message}` }, 500);
  if (!me) return json({ error: `No profile found for ${caller.email}.` }, 403);
  if (me.role !== 'admin' || !me.active) return json({ error: 'Only admins can manage users.' }, 403);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  const id = typeof body.id === 'string' ? body.id : '';
  const role = body.role === 'admin' || body.role === 'customer' ? body.role : undefined;
  const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : undefined;
  const password = typeof body.password === 'string' ? body.password : '';
  const active = typeof body.active === 'boolean' ? body.active : undefined;

  if (password && password.length < MIN_PASSWORD) {
    return json({ error: `Password must be at least ${MIN_PASSWORD} characters.` }, 400);
  }

  switch (body.action) {
    case 'create': {
      const email = String(body.email ?? '').trim().toLowerCase();
      if (!email) return json({ error: 'Email is required.' }, 400);

      const { data, error } = password
        ? await admin.auth.admin.createUser({
            email,
            password,
            email_confirm: true,
            user_metadata: { full_name: fullName ?? '' },
          })
        : await admin.auth.admin.inviteUserByEmail(email, {
            redirectTo: `${siteUrl}/set-password`,
            data: { full_name: fullName ?? '' },
          });
      if (error) return json({ error: error.message }, 400);

      const { error: profileError } = await admin.from('profiles').upsert({
        id: data.user.id,
        email,
        full_name: fullName || null,
        role: role ?? 'customer',
        active: true,
        // Made by an admin, so no approval needed (the sign-up trigger already made a pending row).
        approved: true,
      });
      if (profileError) {
        // Don't leave a login behind without a profile.
        await admin.auth.admin.deleteUser(data.user.id);
        return json({ error: profileError.message }, 500);
      }

      return json({ id: data.user.id });
    }

    case 'update': {
      if (!id) return json({ error: 'User id is required.' }, 400);
      if (id === caller.id && (role === 'customer' || active === false)) {
        return json({ error: "You can't remove your own admin access." }, 400);
      }

      const authChanges: { password?: string; ban_duration?: string } = {};
      if (password) authChanges.password = password;
      if (active !== undefined) authChanges.ban_duration = active ? 'none' : BAN_FOREVER;
      if (Object.keys(authChanges).length) {
        const { error } = await admin.auth.admin.updateUserById(id, authChanges);
        if (error) return json({ error: error.message }, 400);
      }

      const changes: Record<string, unknown> = {};
      if (fullName !== undefined) changes.full_name = fullName || null;
      if (role) changes.role = role;
      if (active !== undefined) changes.active = active;
      // Activating an account that signed up in the app is how an admin approves it.
      if (active === true) changes.approved = true;
      if (Object.keys(changes).length) {
        const { error } = await admin.from('profiles').update(changes).eq('id', id);
        if (error) return json({ error: error.message }, 500);
      }

      return json({ ok: true });
    }

    case 'delete': {
      if (!id) return json({ error: 'User id is required.' }, 400);
      if (id === caller.id) return json({ error: "You can't delete your own account." }, 400);

      // Deleting the login cascades to the profile row.
      const { error } = await admin.auth.admin.deleteUser(id);
      if (error) return json({ error: error.message }, 400);
      return json({ ok: true });
    }

    default:
      return json({ error: 'Unknown action.' }, 400);
  }
});
