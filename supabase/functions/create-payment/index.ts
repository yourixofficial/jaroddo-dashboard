// Supabase Edge Function: create-payment
//
// Called by the Getsuyoubi app at checkout. Payment keys must never be in the app, so:
//   1. checks the caller is a signed-in, active customer
//   2. looks up every product in the database and recalculates all prices
//      (the app's prices are never trusted), including the first-order discount
//   3. stores the order + order lines
//   4. starts a payment with the provider chosen in dashboard → Settings → Payments:
//      a Stripe Checkout Session or a Mollie payment, and returns its checkout URL
// The provider then calls stripe-webhook / mollie-webhook to tell us when the order is paid.
//
// Keys come from the payment_settings table (dashboard → Settings). Fallback for older setups,
// Edge Functions → Secrets: STRIPE_SECRET_KEY / MOLLIE_API_KEY.
// Optional secret RETURN_PAGE: this client's checkout-return.html, e.g.
//   https://shop.example.com/checkout-return.html?order={order}
//
// Body: {
//   items: [{ productId, size?, color?, quantity, logoPath?, logoLayout? }],
//   logoLayout: { image: <product photo URL> | null, x, y, width, rotation }  (see parseLayout)
//   delivery: { method: 'shipping' | 'pickup', fullName, phone?, street?, postalCode?, city?, country?, note? },
//   returnUrl?: 'http://localhost:8100/orders/{order}'   (web development only; the app uses RETURN_PAGE)
//   locale?: 'nl' | 'en'   (language chosen in the app, for the Stripe payment page)
// }

import Stripe from 'npm:stripe@17';
import { createClient } from 'npm:@supabase/supabase-js@2';

// Countries we ship to with the flat fee. Add more here if needed.
const SHIP_COUNTRIES = ['NL', 'BE'];
// Page on the dashboard site that sends the customer back into the app (public/checkout-return.html).
const RETURN_PAGE = Deno.env.get('RETURN_PAGE') || 'https://jaroddo.jouwwebvriend.nl/checkout-return.html?order={order}';
// Only local development may ask for a different return address.
const DEV_RETURN_PREFIXES = ['http://localhost', 'https://localhost'];
// How long the customer has to pay before the order expires (Stripe's minimum is 30 minutes).
const PAY_WITHIN_MINUTES = 31;
const MAX_LINES = 50;
const MAX_QUANTITY = 20;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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

interface LogoLayout {
  /** Storage path of the product photo in product-images (the app sends its public URL), or null. */
  image: string | null;
  x: number;
  y: number;
  width: number;
  rotation: number;
}

/**
 * Where the customer placed their logo, relative to the product photo. Same ranges as clampLayout()
 * in the app (src/lib/logos.ts). Returns null when anything is off.
 */
function parseLayout(raw: unknown): LogoLayout | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  const num = (k: string, min: number, max: number) => {
    const n = Number(v[k]);
    return Number.isFinite(n) && n >= min && n <= max ? Math.round(n * 10000) / 10000 : null;
  };
  const x = num('x', 0, 1), y = num('y', 0, 1), width = num('width', 0.05, 1), rotation = num('rotation', -180, 180);
  if (x === null || y === null || width === null || rotation === null) return null;

  let image: string | null = null;
  if (v.image !== null && v.image !== undefined) {
    const marker = '/storage/v1/object/public/product-images/';
    const url = typeof v.image === 'string' ? v.image.slice(0, 600) : '';
    const at = url.indexOf(marker);
    if (at < 0) return null;
    // Checked against the product's own photos further down.
    image = decodeURIComponent(url.slice(at + marker.length).split('?')[0]);
  }
  return { image, x, y, width, rotation };
}

const str = (v: unknown, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const toCents = (euros: number) => Math.round(euros * 100);
const toEuros = (cents: number) => cents / 100;
const withParam = (url: string, param: string) => `${url}${url.includes('?') ? '&' : '?'}${param}`;

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Method not allowed.' }, 405);

  const db = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
    { auth: { persistSession: false, autoRefreshToken: false } },
  );

  // ── Payment provider + keys (dashboard → Settings → Payments) ──
  const [{ data: pay }, { data: app }] = await Promise.all([
    db.from('payment_settings').select('provider, stripe_secret_key, mollie_api_key').eq('id', 1).maybeSingle(),
    db.from('app_settings').select('company_name').eq('id', 1).maybeSingle(),
  ]);
  const company = app?.company_name || 'the shop';
  const provider: 'stripe' | 'mollie' = pay?.provider === 'mollie' ? 'mollie' : 'stripe';
  const stripeKey = pay?.stripe_secret_key || Deno.env.get('STRIPE_SECRET_KEY');
  const mollieKey = pay?.mollie_api_key || Deno.env.get('MOLLIE_API_KEY');
  if (provider === 'stripe' && !stripeKey) {
    return json({ error: 'Payments are not set up yet (add the Stripe secret key in the dashboard → Settings).' }, 500);
  }
  if (provider === 'mollie' && !mollieKey) {
    return json({ error: 'Payments are not set up yet (add the Mollie API key in the dashboard → Settings).' }, 500);
  }

  // ── Who is buying? ──
  const token = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '');
  const { data: { user } } = await db.auth.getUser(token);
  if (!user?.email) return json({ error: 'Please sign in again.' }, 401);
  const { data: profile } = await db.from('profiles').select('active').eq('id', user.id).maybeSingle();
  // No profile, blocked, or still waiting for approval (accounts created in the app).
  if (!profile?.active) return json({ error: 'Your account is not active yet.' }, 403);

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
      logoLayout: i.logoPath ? parseLayout(i.logoLayout) : null,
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
      if (!l.logoLayout) return json({ error: 'Please place your logo on the product again.' }, 400);
      const { error: logoError } = await db.storage.from('customer-logos').createSignedUrl(l.logoPath, 60);
      if (logoError) return json({ error: 'Your logo could not be found. Please upload it again.' }, 400);
    }
  }

  const ids = [...new Set(lines.map((l) => l.productId))];
  const { data: products, error: productsError } = await db
    .from('products')
    .select('id, name, price, sizes, colors, track_stock, allow_logo, logo_fee, collections!inner ( published ), product_images ( storage_path ), product_stock ( size, color, quantity )')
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
      return json({ error: `"${p.name}" can't be ordered online. Please contact ${company}.` }, 409);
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
    // The logo must be placed on one of this product's own photos (or on none if it has no photos).
    if (l.logoLayout?.image && !(p.product_images ?? []).some((img: { storage_path: string }) => img.storage_path === l.logoLayout!.image)) {
      return json({ error: `The photos of "${p.name}" have changed. Please place your logo again.` }, 409);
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
      logo_layout: l.logoPath ? l.logoLayout : null,
    });
  }

  // ── Delivery & shipping costs ──
  const { data: settings } = await db.from('shop_settings').select('*').eq('id', 1).maybeSingle();

  // ── First-order discount: on the products (not shipping) of a customer's first paid order.
  //    Unpaid, failed or expired orders don't count, so an abandoned checkout doesn't use it up. ──
  const discountPercent = Math.min(90, Math.max(0, Math.round(Number(settings?.first_order_discount ?? 0))));
  let discountCents = 0;
  if (discountPercent > 0) {
    const { count, error: countError } = await db
      .from('orders')
      .select('id', { count: 'exact', head: true })
      .eq('user_id', user.id)
      .in('status', ['paid', 'shipped', 'completed']);
    if (countError) return json({ error: 'Could not check your orders. Please try again.' }, 500);
    if (count === 0) discountCents = Math.round((subtotalCents * discountPercent) / 100);
  }
  const discountedCents = subtotalCents - discountCents;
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
    // Free shipping is based on what the customer pays for the products (after the discount).
    shippingCents = freeFrom !== null && freeFrom !== undefined && discountedCents >= toCents(Number(freeFrom)) ? 0 : fee;
  }
  const totalCents = discountedCents + shippingCents;

  // ── Store the order ──
  const { data: order, error: orderError } = await db
    .from('orders')
    .insert({
      user_id: user.id,
      email: user.email,
      payment_provider: provider,
      delivery_method: method,
      ...delivery,
      ...(method === 'pickup' ? { street: null, postal_code: null, city: null, country: null } : {}),
      subtotal: toEuros(subtotalCents),
      discount: toEuros(discountCents),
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

  // ── Start the payment ──
  const requested = str(body.returnUrl, 300);
  const template = DEV_RETURN_PREFIXES.some((p) => requested.startsWith(p)) ? requested : RETURN_PAGE;
  const returnUrl = template.replace('{order}', order.id);
  const locale = body.locale === 'nl' || body.locale === 'en' ? body.locale : null;
  const failed = async () => {
    await db.from('orders').update({ status: 'failed' }).eq('id', order.id);
    return json({ error: 'The payment could not be started. Please try again later.' }, 502);
  };

  // ── Mollie: one payment for the order total (discount and shipping are already in it) ──
  if (provider === 'mollie') {
    let payment: { id?: string; _links?: { checkout?: { href?: string } } };
    try {
      const res = await fetch('https://api.mollie.com/v2/payments', {
        method: 'POST',
        headers: { Authorization: `Bearer ${mollieKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: { currency: 'EUR', value: (totalCents / 100).toFixed(2) },
          description: `${company} order ${order.order_number}`.slice(0, 255),
          redirectUrl: returnUrl,
          cancelUrl: withParam(returnUrl, 'canceled=1'),
          webhookUrl: `${Deno.env.get('SUPABASE_URL')}/functions/v1/mollie-webhook`,
          // Payment methods (iDEAL, cards, Bancontact, …) come from the Mollie dashboard.
          ...(locale ? { locale: locale === 'nl' ? 'nl_NL' : 'en_US' } : {}),
          metadata: { order_id: order.id, order_number: String(order.order_number) },
        }),
      });
      payment = await res.json();
      if (!res.ok) {
        console.error('Mollie error', res.status, payment);
        return failed();
      }
    } catch (err) {
      console.error('Mollie error', err);
      return failed();
    }
    const checkoutUrl = payment._links?.checkout?.href;
    if (!payment.id || !checkoutUrl) return failed();
    await db.from('orders').update({ mollie_payment_id: payment.id }).eq('id', order.id);
    return json({ orderId: order.id, orderNumber: order.order_number, checkoutUrl });
  }

  // ── Stripe Checkout Session ──
  const stripe = new Stripe(stripeKey!, { httpClient: Stripe.createFetchHttpClient() });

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
              l.size && `Size ${l.size}`, l.color, l.logo_path && 'With own logo',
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
    // A one-off coupon for exactly this order's discount, so Stripe charges the same total as ours.
    const discounts = discountCents > 0
      ? [{
        coupon: (await stripe.coupons.create({
          amount_off: discountCents,
          currency: 'eur',
          duration: 'once',
          max_redemptions: 1,
          name: `First order ${discountPercent}% off`,
        })).id,
      }]
      : undefined;

    session = await stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: lineItems,
      ...(discounts ? { discounts } : {}),
      // Payment methods (iDEAL, cards, Bancontact, Apple Pay, …) come from the Stripe dashboard.
      customer_email: user.email,
      client_reference_id: order.id,
      metadata: { order_id: order.id, order_number: String(order.order_number) },
      payment_intent_data: {
        description: `${company} order ${order.order_number}`,
        metadata: { order_id: order.id, order_number: String(order.order_number) },
      },
      // The app's language; otherwise Stripe follows the browser.
      locale: locale ?? 'auto',
      expires_at: Math.floor(Date.now() / 1000) + PAY_WITHIN_MINUTES * 60,
      success_url: returnUrl,
      cancel_url: withParam(returnUrl, 'canceled=1'),
    });
  } catch (err) {
    console.error('Stripe error', err);
    return failed();
  }

  if (!session.url) return failed();

  await db.from('orders').update({ stripe_session_id: session.id }).eq('id', order.id);

  return json({ orderId: order.id, orderNumber: order.order_number, checkoutUrl: session.url });
});
