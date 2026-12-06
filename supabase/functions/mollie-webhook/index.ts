// Supabase Edge Function: mollie-webhook
//
// Mollie calls this URL whenever the status of a payment changes. Mollie only sends the payment
// id ("id=tr_…"); we always fetch the payment from the Mollie API with our own key, so nobody can
// fake a payment by calling this URL. create-payment passes this URL to Mollie with every payment,
// so nothing has to be set up in the Mollie dashboard.
//
// IMPORTANT: deploy with "Enforce JWT verification" turned OFF — Mollie can't send a Supabase login.
// Key: dashboard → Settings → Payments (Mollie API key). Fallback: secret MOLLIE_API_KEY.

import { createClient } from 'npm:@supabase/supabase-js@2';

const db = createClient(
  Deno.env.get('SUPABASE_URL')!,
  Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,
  { auth: { persistSession: false, autoRefreshToken: false } },
);

const UNPAID = ['pending', 'failed', 'canceled', 'expired'];
const PAYMENT_ID = /^tr_[A-Za-z0-9]+$/;

interface MolliePayment {
  id: string;
  status: 'open' | 'pending' | 'authorized' | 'paid' | 'canceled' | 'expired' | 'failed';
  amount: { currency: string; value: string };
  method: string | null;
  metadata?: { order_id?: string } | null;
}

const ok = () => new Response('ok', { status: 200 });

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('Method not allowed', { status: 405 });

  let id = '';
  try {
    id = String((await req.formData()).get('id') ?? '');
  } catch {
    return new Response('Bad request', { status: 400 });
  }
  // Mollie's advice: answer 200 for unknown ids too, so nobody can probe which ids exist.
  if (!PAYMENT_ID.test(id)) return ok();

  const { data: keys } = await db.from('payment_settings').select('mollie_api_key').eq('id', 1).maybeSingle();
  const apiKey = keys?.mollie_api_key || Deno.env.get('MOLLIE_API_KEY');
  if (!apiKey) {
    console.error('Mollie API key missing: add it in the dashboard → Settings → Payments');
    return new Response('Not configured', { status: 500 });
  }

  try {
    const res = await fetch(`https://api.mollie.com/v2/payments/${id}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (res.status === 404) return ok(); // Not one of ours (or a test/live key mix-up).
    if (!res.ok) throw new Error(`Mollie API ${res.status}`);
    const payment = (await res.json()) as MolliePayment;

    const { data: order } = await db
      .from('orders').select('id, status, total').eq('mollie_payment_id', payment.id).maybeSingle();
    if (!order) return ok();

    if (payment.status === 'paid') {
      if (!UNPAID.includes(order.status)) return ok(); // Already paid / shipped.
      const expected = Math.round(Number(order.total) * 100);
      const paid = Math.round(Number(payment.amount.value) * 100);
      if (payment.amount.currency !== 'EUR' || paid !== expected) {
        console.error('Amount mismatch', payment.id, payment.amount, order.total);
        return ok();
      }
      const { data: updated, error } = await db.from('orders').update({
        status: 'paid',
        paid_at: new Date().toISOString(),
        payment_method: payment.method,
      }).eq('id', order.id).in('status', UNPAID).select('id');
      if (error) throw error;
      // Only the request that actually marked it paid takes the items out of stock (Mollie may retry).
      if (updated?.length) {
        const { error: stockError } = await db.rpc('take_order_stock', { p_order_id: order.id });
        if (stockError) console.error('Could not update stock for order', order.id, stockError);
      }
    } else if (payment.status === 'failed' || payment.status === 'canceled' || payment.status === 'expired') {
      await db.from('orders').update({ status: payment.status })
        .eq('id', order.id)
        .eq('status', 'pending'); // Never undo a payment.
    }
    // open / pending / authorized: nothing to do yet.
  } catch (err) {
    console.error('Mollie webhook failed', id, err);
    // A non-2xx makes Mollie retry later.
    return new Response('Handler error', { status: 500 });
  }

  return ok();
});
