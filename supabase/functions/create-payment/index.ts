// Supabase Edge Function: create-payment
//
// Called by the JaRoddo app at checkout. The Stripe secret key must never be in the app, so:
//   1. checks the caller is a signed-in, active customer
//   2. looks up every product in the database and recalculates all prices
//      (the app's prices are never trusted)
//   3. stores the order + order lines
//   4. creates a Stripe Checkout Session and returns its URL
// Stripe then calls the stripe-webhook function to tell us when the order is paid.
//
// Secrets (Edge Functions → Secrets): STRIPE_SECRET_KEY = sk_test_… while testing, sk_live_… in production.
//
// Body: {
//   items: [{ productId, size?, color?, quantity, logoPath?, logoPlacement? }],
//   delivery: { method: 'shipping' | 'pickup', fullName, phone?, street?, postalCode?, city?, country?, note? },
//   returnUrl?: 'http://localhost:8100/orders/{order}'   (web development only; the app uses RETURN_PAGE)
// }

import Stripe from 'npm:stripe@17';
import { createClient } from 'npm:@supabase/supabase-js@2';

// Countries we ship to with the flat fee. Add more here if needed.
const SHIP_COUNTRIES = ['NL', 'BE'];
// Page on the dashboard site that sends the customer back into the app (public/checkout-return.html).
const RETURN_PAGE = 'https://jaroddo.jouwwebvriend.nl/checkout-return.html?order={order}';
// Only local development may ask for a different return address.
const DEV_RETURN_PREFIXES = ['http://localhost', 'https://localhost'];
// How long the customer has to pay before the order expires (Stripe's minimum is 30 minutes).
const PAY_WITHIN_MINUTES = 31;
const MAX_LINES = 50;
const MAX_QUANTITY = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Where a customer's own logo can go. Keep in sync with LOGO_PLACEMENTS in the app (src/lib/logos.ts).
const LOGO_PLACEMENTS = ['Front', 'Back', 'Left chest'];
const LOGO_PATH = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.png$/i;

const corsHeaders = {
  // The app calls from https://localhost (Android), capacitor://localhost (iOS) or a dev server.
  // Access is controlled by the user's login token, not by origin.
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const toCents = (euros: number) => Math.round(euros * 100);
const toEuros = (cents: number) => cents / 100;
const withParam = (url: string, param: string) => `${url}${url.includes('?') ? '&' : '?'}${param}`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const stripeKey = Deno.env.get('STRIPE_SECRET_KEY');
  if (!stripeKey) return json({ error: 'Payments are not set up yet (STRIPE_SECRET_KEY is missing).' }, 500);
  const stripe = new Stripe(stripeKey, { httpClient: Stripe.createFetchHttpClient() });

  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  // ── Who is buying? ──
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: { user } } = await db.auth.getUser(token);
  if (!user?.email) return json({ error: 'Please sign in again.' }, 401);
  const { data: profile } = await db.from('profiles').select('active').eq('id', user.id).maybeSingle();
  if (profile && !profile.active) return json({ error: 'This account has been deactivated.' }, 403);

  let body: Record<string, unknown>;
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Invalid request body.' }, 400);
  }

  // ── Cart lines ──
  const rawItems = Array.isArray(body.items) ? body.items : [];
  if (!rawItems.length) return json({ error: 'Your cart is empty.' }, 400);
  if (rawItems.length > MAX_LINES) return json({ error: 'Too many items in one order.' }, 400);

  const lines = rawItems.map((raw) => {
    const i = (raw ?? {}) as Record<string, unknown>;
    return {
      productId: str(i.productId, 40),
      size: str(i.size, 40),
      color: str(i.color, 40),
      quantity: Number(i.quantity),
      logoPath: str(i.logoPath, 100),
      logoPlacement: str(i.logoPlacement, 40),
    };
  });
  for (const l of lines) {
    if (!UUID.test(l.productId)) return json({ error: 'Unknown product in cart.' }, 400);
    if (!Number.isInteger(l.quantity) || l.quantity < 1 || l.quantity > MAX_QUANTITY) {
      return json({ error: `Quantity must be between 1 and ${MAX_QUANTITY}.` }, 400);
    }
    if (l.logoPath) {
      // Customers can only order with a logo they uploaded themselves.
      if (!LOGO_PATH.test(l.logoPath) || !l.logoPath.startsWith(`${user.id}/`)) {
        return json({ error: 'Please upload your logo again.' }, 400);
      }
      if (!LOGO_PLACEMENTS.includes(l.logoPlacement)) return json({ error: 'Choose where your logo goes.' }, 400);
      const { error: logoError } = await db.storage.from('customer-logos').createSignedUrl(l.logoPath, 60);
      if (logoError) return json({ error: 'Your logo could not be found. Please upload it again.' }, 400);
    }
  }

  const ids = [...new Set(lines.map((l) => l.productId))];
  const { data: products, error: productsError } = await db
    .from('products')
    .select('id, name, price, sizes, colors, track_stock, allow_logo, logo_fee, collections!inner ( published ), product_stock ( size, color, quantity )')
    .in('id', ids)
    .eq('collections.published', true);
  if (productsError) return json({ error: 'Could not check the products. Please try again.' }, 500);
  const byId = new Map((products ?? []).map((p) => [p.id, p]));

  // ── Stock: the same size/colour can be in the cart more than once (e.g. with different logos) ──
  const wanted = new Map<string, number>();
  for (const l of lines) {
    const key = `${l.productId}|${l.size}|${l.color}`;
    wanted.set(key, (wanted.get(key) ?? 0) + l.quantity);
  }
  for (const [key, qty] of wanted) {
    const [productId, size, color] = key.split('|');
    const p = byId.get(productId);
    if (!p?.track_stock) continue;
    const row = (p.product_stock ?? []).find((s: { size: string; color: string }) => s.size === size && s.color === color);
    const available = row?.quantity ?? 0;
    if (qty > available) {
      const variant = [size && `size ${size}`, color].filter(Boolean).join(', ');
      const what = `"${p.name}"${variant ? ` (${variant})` : ''}`;
      return json({
        error: available > 0
          ? `Only ${available} of ${what} left. Please update your cart.`
          : `${what} is sold out. Please remove it from your cart.`,
      }, 409);
    }
  }

  let subtotalCents = 0;
  const orderLines = [];
  for (const l of lines) {
    const p = byId.get(l.productId);
    if (!p) return json({ error: 'One of the items is no longer available. Please update your cart.' }, 409);
    if (p.price === null || Number(p.price) <= 0) {
      return json({ error: `"${p.name}" can't be ordered online. Please contact JaRoddo.` }, 409);
    }
    const sizes: string[] = p.sizes ?? [];
    const colors: string[] = p.colors ?? [];
    if (sizes.length ? !sizes.includes(l.size) : l.size) {
      return json({ error: `Please choose a valid size for "${p.name}".` }, 409);
    }
    if (colors.length ? !colors.includes(l.color) : l.color) {
      return json({ error: `Please choose a valid colour for "${p.name}".` }, 409);
    }
    if (l.logoPath && !p.allow_logo) {
      return json({ error: `A logo can't be added to "${p.name}". Please remove it from your cart and add it again.` }, 409);
    }
    const unitCents = toCents(Number(p.price)) + (l.logoPath ? toCents(Number(p.logo_fee ?? 0)) : 0);
    subtotalCents += unitCents * l.quantity;
    orderLines.push({
      product_id: p.id,
      product_name: p.name,
      size: l.size || null,
      color: l.color || null,
      unit_price: toEuros(unitCents),
      quantity: l.quantity,
      logo_path: l.logoPath || null,
      logo_placement: l.logoPath ? l.logoPlacement : null,
    });
  }

  // ── Delivery & shipping costs ──
  const { data: settings } = await db.from('shop_settings').select('*').eq('id', 1).maybeSingle();
  const d = (body.delivery ?? {}) as Record<string, unknown>;
  const method = d.method === 'pickup' ? 'pickup' : d.method === 'shipping' ? 'shipping' : '';
  const delivery = {
    full_name: str(d.fullName, 120),
    phone: str(d.phone, 40) || null,
    street: str(d.street, 200),
    postal_code: str(d.postalCode, 20).toUpperCase(),
    city: str(d.city, 100),
    country: str(d.country, 2).toUpperCase() || 'NL',
    note: str(d.note, 500) || null,
  };
  if (!method) return json({ error: 'Choose shipping or pickup.' }, 400);
  if (!delivery.full_name) return json({ error: 'Please enter your name.' }, 400);

  let shippingCents = 0;
  if (method === 'pickup') {
    if (settings && !settings.pickup_enabled) return json({ error: 'Pickup is currently not available.' }, 400);
  } else {
    if (!delivery.street || !delivery.postal_code || !delivery.city) {
      return json({ error: 'Please enter your full delivery address.' }, 400);
    }
    if (!SHIP_COUNTRIES.includes(delivery.country)) {
      return json({ error: 'We currently only ship to the Netherlands and Belgium.' }, 400);
    }
    const fee = toCents(Number(settings?.shipping_fee ?? 0));
    const freeFrom = settings?.free_shipping_from;
    shippingCents = freeFrom !== null && freeFrom !== undefined && subtotalCents >= toCents(Number(freeFrom)) ? 0 : fee;
  }
  const totalCents = subtotalCents + shippingCents;

  // ── Store the order ──
  const { data: order, error: orderError } = await db
    .from('orders')
    .insert({
      user_id: user.id,
      email: user.email,
      delivery_method: method,
      ...delivery,
      ...(method === 'pickup' ? { street: null, postal_code: null, city: null, country: null } : {}),
      subtotal: toEuros(subtotalCents),
      shipping_cost: toEuros(shippingCents),
      total: toEuros(totalCents),
    })
    .select('id, order_number')
    .single();
  if (orderError || !order) return json({ error: 'Could not create the order. Please try again.' }, 500);

  const { error: linesError } = await db
    .from('order_items')
    .insert(orderLines.map((l) => ({ ...l, order_id: order.id })));
  if (linesError) {
    await db.from('orders').delete().eq('id', order.id);
    return json({ error: 'Could not create the order. Please try again.' }, 500);
  }

  // ── Create the Stripe Checkout Session ──
  const requested = str(body.returnUrl, 300);
  const template = DEV_RETURN_PREFIXES.some((p) => requested.startsWith(p)) ? requested : RETURN_PAGE;
  const returnUrl = template.replace('{order}', order.id);

  const lineItems: Stripe.Checkout.SessionCreateParams.LineItem[] = orderLines.map((l) => ({
    quantity: l.quantity,
    price_data: {
      currency: 'eur',
      unit_amount: toCents(l.unit_price),
      product_data: {
        name: l.product_name,
        ...(l.size || l.color || l.logo_path
          ? {
            description: [
              l.size && `Size ${l.size}`, l.color, l.logo_path && `Own logo (${l.logo_placement})`,
            ].filter(Boolean).join(' · '),
          }
          : {}),
      },
    },
  }));
  if (shippingCents > 0) {
    lineItems.push({
      quantity: 1,
      price_data: { currency: 'eur', unit_amount: shippingCents, product_data: { name: 'Shipping' } },
    });
  }

  let session: Stripe.Checkout.Session;
  try {
    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: lineItems,
      // Payment methods (iDEAL, cards, Bancontact, Apple Pay, …) come from the Stripe dashboard.
      customer_email: user.email,
      client_reference_id: order.id,
      metadata: { order_id: order.id, order_number: String(order.order_number) },
      payment_intent_data: {
        description: `JaRoddo order ${order.order_number}`,
        metadata: { order_id: order.id, order_number: String(order.order_number) },
      },
      locale: 'auto',
      expires_at: Math.floor(Date.now() / 1000) + PAY_WITHIN_MINUTES * 60,
      success_url: returnUrl,
      cancel_url: withParam(returnUrl, 'canceled=1'),
    });
  } catch (err) {
    console.error('Stripe error', err);
    await db.from('orders').update({ status: 'failed' }).eq('id', order.id);
    return json({ error: 'The payment could not be started. Please try again later.' }, 502);
  }

  if (!session.url) {
    await db.from('orders').update({ status: 'failed' }).eq('id', order.id);
    return json({ error: 'The payment could not be started. Please try again later.' }, 502);
  }

  await db.from('orders').update({ stripe_session_id: session.id }).eq('id', order.id);

  return json({ orderId: order.id, orderNumber: order.order_number, checkoutUrl: session.url });
});
