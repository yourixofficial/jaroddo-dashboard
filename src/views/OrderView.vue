<template>
  <div class="page">
    <RouterLink to="/orders" class="back muted small">← All orders</RouterLink>

    <p v-if="error" class="alert alert-error">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>

    <template v-else-if="order">
      <header class="page-header">
        <div>
          <h1>Order #{{ order.order_number }}</h1>
          <p class="muted">
            {{ formatDateTime(order.created_at) }}
            · <span class="badge" :class="STATUS_BADGE[order.status]">{{ STATUS_LABELS[order.status] }}</span>
          </p>
        </div>
        <div class="form-actions">
          <button
            v-if="order.status === 'paid' && order.delivery_method === 'shipping'"
            class="btn btn-primary" :disabled="saving" @click="setStatus('shipped')"
          >Mark as shipped</button>
          <button
            v-if="order.status === 'paid' && order.delivery_method === 'pickup'"
            class="btn btn-primary" :disabled="saving" @click="setStatus('completed')"
          >Mark as picked up</button>
          <button
            v-if="order.status === 'shipped'"
            class="btn" :disabled="saving" @click="setStatus('completed')"
          >Mark as completed</button>
        </div>
      </header>

      <p v-if="actionError" class="alert alert-error">{{ actionError }}</p>
      <p v-if="order.status === 'pending'" class="alert pending-note">
        The customer hasn't finished paying yet. Don't ship until the status is <strong>Paid</strong>.
      </p>

      <div class="columns">
        <div class="card card-body">
          <h2>Items</h2>
          <table class="items">
            <tbody>
              <tr v-for="item in order.order_items" :key="item.id">
                <td>
                  {{ item.quantity }} × {{ item.product_name }}
                  <div v-if="item.size || item.color" class="muted small">
                    {{ [item.size && `Size ${item.size}`, item.color].filter(Boolean).join(' · ') }}
                  </div>
                  <div v-if="item.logo_path" class="logo">
                    <button
                      v-if="item.logo_layout" type="button" class="mockup-btn"
                      title="Show larger" @click="enlarged = item"
                    >
                      <LogoMockup :layout="item.logo_layout" :logo="logoUrls[item.logo_path]" />
                    </button>
                    <a v-else-if="logoUrls[item.logo_path]" :href="logoUrls[item.logo_path]" target="_blank" rel="noopener" class="logo-preview">
                      <img :src="logoUrls[item.logo_path]" alt="Customer logo" />
                    </a>
                    <div class="small">
                      <strong>Own logo</strong>
                      <template v-if="item.logo_layout">
                        <br />{{ describeLayout(item.logo_layout) }}
                        <br /><button type="button" class="link" @click="enlarged = item">Show larger</button> ·
                      </template>
                      <template v-else-if="item.logo_placement"> · {{ item.logo_placement }}<br /></template>
                      <a v-if="logoDownloads[item.logo_path]" :href="logoDownloads[item.logo_path]">Download PNG</a>
                      <span v-else class="muted">Logo not available</span>
                    </div>
                  </div>
                </td>
                <td class="num">{{ formatPrice(item.unit_price * item.quantity) }}</td>
              </tr>
              <tr>
                <td class="muted">Subtotal</td>
                <td class="num">{{ formatPrice(order.subtotal) }}</td>
              </tr>
              <tr v-if="Number(order.discount) > 0">
                <td class="muted">First-order discount</td>
                <td class="num">−{{ formatPrice(order.discount) }}</td>
              </tr>
              <tr>
                <td class="muted">{{ order.delivery_method === 'pickup' ? 'Pickup' : 'Shipping' }}</td>
                <td class="num">{{ formatPrice(order.shipping_cost) }}</td>
              </tr>
              <tr>
                <td><strong>Total</strong></td>
                <td class="num"><strong>{{ formatPrice(order.total) }}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>

        <div class="side">
          <div class="card card-body">
            <h2>{{ order.delivery_method === 'pickup' ? 'Pickup by' : 'Ship to' }}</h2>
            <p class="address">
              {{ order.full_name }}<br />
              <template v-if="order.delivery_method === 'shipping'">
                {{ order.street }}<br />{{ order.postal_code }} {{ order.city }}<br />{{ order.country }}<br />
              </template>
              <a :href="`mailto:${order.email}`">{{ order.email }}</a>
              <template v-if="order.phone"><br /><a :href="`tel:${order.phone}`">{{ order.phone }}</a></template>
            </p>
            <p v-if="order.note" class="note"><strong>Note:</strong> {{ order.note }}</p>
          </div>

          <div class="card card-body">
            <h2>Payment</h2>
            <dl>
              <dt>Method</dt><dd>{{ paymentMethodLabel(order.payment_method) }}</dd>
              <dt>Paid at</dt><dd>{{ order.paid_at ? formatDateTime(order.paid_at) : '—' }}</dd>
              <template v-if="order.payment_provider === 'mollie'">
                <dt>Mollie payment</dt>
                <dd class="mono">
                  <a v-if="order.mollie_payment_id" :href="`https://my.mollie.com/dashboard/payments/${order.mollie_payment_id}`" target="_blank" rel="noopener">{{ order.mollie_payment_id }}</a>
                  <template v-else>—</template>
                </dd>
              </template>
              <template v-else>
                <dt>Stripe payment</dt>
                <dd class="mono">
                  <a v-if="order.stripe_payment_intent" :href="`https://dashboard.stripe.com/payments/${order.stripe_payment_intent}`" target="_blank" rel="noopener">{{ order.stripe_payment_intent }}</a>
                  <template v-else>—</template>
                </dd>
              </template>
              <template v-if="order.fulfilled_at">
                <dt>{{ order.status === 'shipped' ? 'Shipped at' : 'Completed at' }}</dt>
                <dd>{{ formatDateTime(order.fulfilled_at) }}</dd>
              </template>
            </dl>
            <p class="muted small">Refunds are done in your {{ order.payment_provider === 'mollie' ? 'Mollie' : 'Stripe' }} dashboard (open the payment above).</p>
          </div>
        </div>
      </div>
    </template>

    <div v-else class="empty">This order could not be found.</div>

    <BaseDialog :open="!!enlarged" title="Logo placement" @close="enlarged = null">
      <div v-if="enlarged?.logo_layout && enlarged.logo_path" class="enlarged">
        <LogoMockup :layout="enlarged.logo_layout" :logo="logoUrls[enlarged.logo_path]" />
        <p class="small">
          <strong>{{ enlarged.quantity }} × {{ enlarged.product_name }}</strong>
          <template v-if="enlarged.size || enlarged.color"> · {{ [enlarged.size, enlarged.color].filter(Boolean).join(' · ') }}</template>
          <br />{{ describeLayout(enlarged.logo_layout) }}
        </p>
        <div class="form-actions">
          <a v-if="logoDownloads[enlarged.logo_path]" :href="logoDownloads[enlarged.logo_path]" class="btn">Download PNG</a>
          <button type="button" class="btn btn-primary" @click="enlarged = null">Close</button>
        </div>
      </div>
    </BaseDialog>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { supabase } from '@/lib/supabase';
import { errorMessage, formatDateTime, formatPrice } from '@/lib/format';
import { paymentMethodLabel, STATUS_BADGE, STATUS_LABELS } from '@/lib/orders';
import type { LogoLayout, Order, OrderItem, OrderStatus } from '@/types';
import BaseDialog from '@/components/BaseDialog.vue';
import LogoMockup from '@/components/LogoMockup.vue';

const props = defineProps<{ id: string }>();

const order = ref<Order | null>(null);
const loading = ref(true);
const error = ref('');
const saving = ref(false);
const actionError = ref('');
/** Signed (temporary) links to customer logos — the bucket is private. */
const logoUrls = ref<Record<string, string>>({});
const logoDownloads = ref<Record<string, string>>({});
const LINK_VALID_SECONDS = 60 * 60;
const enlarged = ref<OrderItem | null>(null);

/** Plain-language version of the layout, for the person printing it. */
function describeLayout(l: LogoLayout): string {
  const pct = (n: number) => `${Math.round(n * 100)}%`;
  const across = l.x < 0.42 ? 'left of centre' : l.x > 0.58 ? 'right of centre' : 'centred';
  const parts = [
    `${across} (${pct(l.x)} from left, ${pct(l.y)} from top)`,
    `${pct(l.width)} of the photo width`,
  ];
  if (l.rotation) parts.push(`rotated ${Math.round(l.rotation)}°`);
  if (!l.image) parts.push('product had no photo');
  return parts.join(' · ');
}

async function loadLogos(o: Order) {
  const paths = [...new Set(o.order_items.map((i) => i.logo_path).filter((p): p is string => !!p))];
  if (!paths.length) return;
  const bucket = supabase.storage.from('customer-logos');
  const [{ data: view }, downloads] = await Promise.all([
    bucket.createSignedUrls(paths, LINK_VALID_SECONDS),
    Promise.all(paths.map((p) =>
      bucket.createSignedUrl(p, LINK_VALID_SECONDS, { download: `order-${o.order_number}-logo.png` }))),
  ]);
  for (const v of view ?? []) if (v.path && v.signedUrl) logoUrls.value[v.path] = v.signedUrl;
  paths.forEach((p, i) => { const url = downloads[i].data?.signedUrl; if (url) logoDownloads.value[p] = url; });
}

onMounted(async () => {
  const { data, error: err } = await supabase
    .from('orders').select('*, order_items (*)').eq('id', props.id).maybeSingle();
  if (err) error.value = errorMessage(err);
  else order.value = data as Order | null;
  loading.value = false;
  if (order.value) loadLogos(order.value);
});

async function setStatus(status: OrderStatus) {
  if (!order.value) return;
  saving.value = true;
  actionError.value = '';
  const fulfilled_at = new Date().toISOString();
  const { error: err } = await supabase.from('orders').update({ status, fulfilled_at }).eq('id', order.value.id);
  saving.value = false;
  if (err) actionError.value = errorMessage(err);
  else order.value = { ...order.value, status, fulfilled_at };
}
</script>

<style scoped>
.back { display: inline-block; margin-bottom: 16px; text-decoration: none; }
.columns { display: grid; gap: 20px; grid-template-columns: 3fr 2fr; align-items: start; }
.side { display: grid; gap: 20px; }
h2 { margin-bottom: 12px; }
.items td { padding: 10px 0; }
.num { text-align: right; white-space: nowrap; }
.address { line-height: 1.6; margin: 0; }
.logo { display: flex; align-items: flex-start; gap: 12px; margin-top: 8px; }
.mockup-btn {
  flex: none; width: 120px; padding: 0; border: 1px solid var(--border); border-radius: 9px;
  background: none; cursor: zoom-in;
}
.mockup-btn:hover { border-color: var(--tan); }
.link { padding: 0; border: 0; background: none; color: inherit; font: inherit; text-decoration: underline; cursor: pointer; }
.enlarged { display: grid; gap: 12px; }
.enlarged p { margin: 0; line-height: 1.5; }
.logo-preview {
  display: grid; place-items: center; flex: none;
  width: 72px; height: 72px; padding: 6px; border-radius: 8px; border: 1px solid var(--border);
  /* Checkerboard so transparent and white logos stay visible. */
  background: repeating-conic-gradient(var(--surface-2) 0 25%, var(--surface) 0 50%) 0 0 / 14px 14px;
}
.logo-preview img { max-width: 100%; max-height: 100%; object-fit: contain; }
.note { margin: 12px 0 0; }
dl { display: grid; grid-template-columns: auto 1fr; gap: 6px 16px; margin: 0 0 12px; }
dt { color: var(--muted); }
dd { margin: 0; }
.mono { font-family: ui-monospace, monospace; font-size: 0.85rem; word-break: break-all; }
.pending-note { background: #fdf3e1; color: #8a5a00; margin-bottom: 16px; }
@media (prefers-color-scheme: dark) {
  .pending-note { background: #3a2e14; color: #f1cf8a; }
}
@media (max-width: 800px) {
  .columns { grid-template-columns: 1fr; }
}
</style>
