// Supabase Edge Function: stripe-webhook
//
// Stripe calls this URL when a Checkout Session is paid, fails or expires. Every request is
// checked with the webhook signing secret, so nobody else can mark an order as paid.
//
// IMPORTANT: deploy with "Enforce JWT verification" turned OFF — Stripe can't send a Supabase login.
// Keys: dashboard → Settings → Payments (Stripe secret key + webhook signing secret whsec_…).
// Fallback for older setups, Edge Functions → Secrets: STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET.
// Stripe dashboard → Developers → Webhooks → endpoint URL:
//   https://<project>.supabase.co/functions/v1/stripe-webhook
// Events: checkout.session.completed, checkout.session.async_payment_succeeded,
//         checkout.session.async_payment_failed, checkout.session.expired

import Stripe from 'npm:stripe@17';
import { createClient } from 'npm:@supabase/supabase-js@2';

const cryptoProvider = Stripe.createSubtleCryptoProvider();

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const UNPAID = ['pending', 'failed', 'canceled', 'expired'];

/** "card", or the wallet used with it ("apple_pay"), "ideal", "bancontact", … */
async function paymentMethodOf(stripe: Stripe, paymentIntentId: string | null): Promise<string | null> {
  if (!paymentIntentId) return null;
  try {
    const pi = await stripe.paymentIntents.retrieve(paymentIntentId, { expand: ['payment_method'] });
    const pm = pi.payment_method as Stripe.PaymentMethod | null;
    if (!pm) return null;
    return pm.type === 'card' && pm.card?.wallet?.type ? pm.card.wallet.type : pm.type;
  } catch {
    return null;
  }
}

async function markPaid(stripe: Stripe, session: Stripe.Checkout.Session): Promise<void> {
  const { data: order } = await db
    .from('orders').select('id, status, total').eq('stripe_session_id', session.id).maybeSingle();
  if (!order || !UNPAID.includes(order.status)) return; // Unknown, or already paid/shipped.

  if (session.currency !== 'eur' || session.amount_total !== Math.round(Number(order.total) * 100)) {
    console.error('Amount mismatch', session.id, session.amount_total, session.currency, order.total);
    return;
  }
  const paymentIntent = typeof session.payment_intent === 'string'
    ? session.payment_intent
    : session.payment_intent?.id ?? null;

  const { data: updated, error } = await db.from('orders').update({
    status: 'paid',
    paid_at: new Date().toISOString(),
    stripe_payment_intent: paymentIntent,
    payment_method: await paymentMethodOf(stripe, paymentIntent),
  }).eq('id', order.id).in('status', UNPAID).select('id');
  if (error) throw error;
  // Only the request that actually marked it paid takes the items out of stock (Stripe may retry).
  if (updated?.length) {
    const { error: stockError } = await db.rpc('take_order_stock', { p_order_id: order.id });
    if (stockError) console.error('Could not update stock for order', order.id, stockError);
  }
}

async function markUnpaid(session: Stripe.Checkout.Session, status: 'failed' | 'expired'): Promise<void> {
  await db.from('orders').update({ status })
    .eq('stripe_session_id', session.id)
    .eq('status', 'pending'); // Never undo a payment.
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  const { data: keys } = await db
    .from('payment_settings').select('stripe_secret_key, stripe_webhook_secret').eq('id', 1).maybeSingle();
  const secretKey = keys?.stripe_secret_key || Deno.env.get('STRIPE_SECRET_KEY') || '';
  const webhookSecret = keys?.stripe_webhook_secret || Deno.env.get('STRIPE_WEBHOOK_SECRET') || '';
  if (!secretKey || !webhookSecret) {
    console.error('Stripe keys missing: add them in the dashboard → Settings → Payments');
    return new Response('Not configured', { status: 500 });
  }
  const stripe = new Stripe(secretKey, { httpClient: Stripe.createFetchHttpClient() });

  const signature = req.headers.get('Stripe-Signature');
  const body = await req.text();
  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(
      body, signature ?? '', webhookSecret, undefined, cryptoProvider,
    );
  } catch (err) {
    console.error('Invalid webhook signature', err);
    return new Response('Invalid signature', { status: 400 });
  }

  try {
    const session = event.data.object as Stripe.Checkout.Session;
    switch (event.type) {
      case 'checkout.session.completed':
        // Cards and iDEAL are paid straight away; slower methods report back via async_payment_*.
        if (session.payment_status === 'paid') await markPaid(stripe, session);
        break;
      case 'checkout.session.async_payment_succeeded':
        await markPaid(stripe, session);
        break;
      case 'checkout.session.async_payment_failed':
        await markUnpaid(session, 'failed');
        break;
      case 'checkout.session.expired':
        await markUnpaid(session, 'expired');
        break;
    }
  } catch (err) {
    console.error('Webhook handling failed', event.type, err);
    // A non-2xx makes Stripe retry later.
    return new Response('Handler error', { status: 500 });
  }

  return new Response(JSON.stringify({ received: true }), { headers: { 'Content-Type': 'application/json' } });
});
