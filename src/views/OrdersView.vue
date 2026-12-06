<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>Orders</h1>
        <p class="muted">Orders placed in the app. Payments are handled by Stripe or Mollie (see Settings); paid orders are ready to ship or hand over.</p>
      </div>
    </header>

    <div class="filters" role="tablist">
      <button
        v-for="f in FILTERS" :key="f.value" type="button" role="tab"
        class="btn btn-sm" :class="{ 'btn-primary': filter === f.value }" :aria-selected="filter === f.value"
        @click="filter = f.value"
      >
        {{ f.label }}<span v-if="f.value === 'todo' && todoCount" class="count">{{ todoCount }}</span>
      </button>
    </div>

    <p v-if="error" class="alert alert-error">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>
    <div v-else-if="!visible.length" class="empty">
      {{ filter === 'todo' ? 'Nothing to fulfil right now.' : 'No orders yet.' }}
    </div>

    <div v-else class="card table-wrap">
      <table>
        <thead>
          <tr>
            <th>Order</th>
            <th>Customer</th>
            <th>Date</th>
            <th>Delivery</th>
            <th>Total</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="o in visible" :key="o.id" class="clickable" @click="router.push(`/orders/${o.id}`)">
            <td><RouterLink :to="`/orders/${o.id}`" @click.stop><strong>#{{ o.order_number }}</strong></RouterLink></td>
            <td>{{ o.full_name }}<div class="muted small">{{ o.email }}</div></td>
            <td class="small">{{ formatDateTime(o.created_at) }}</td>
            <td class="small">{{ o.delivery_method === 'pickup' ? 'Pickup' : `Ship to ${o.city ?? ''}` }}</td>
            <td>{{ formatPrice(o.total) }}</td>
            <td><span class="badge" :class="STATUS_BADGE[o.status]">{{ STATUS_LABELS[o.status] }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>

    <!-- Shop settings -->
    <section class="section">
      <div class="section-header">
        <div>
          <h2>Shipping, pickup &amp; discount</h2>
          <p class="muted small">Used by the app's checkout. Changes apply to new orders straight away.</p>
        </div>
      </div>
      <form v-if="settingsForm" class="card card-body form" @submit.prevent="saveSettings">
        <div class="form-row">
          <label class="field">
            <span>Shipping fee (€)</span>
            <input v-model="settingsForm.fee" class="input" inputmode="decimal" required />
          </label>
          <label class="field">
            <span>Free shipping from (€)</span>
            <input v-model="settingsForm.freeFrom" class="input" inputmode="decimal" placeholder="Leave empty for never" />
            <span class="hint">Order subtotal (after any discount) at which shipping becomes free.</span>
          </label>
        </div>
        <label class="field discount">
          <span>First-order discount (%)</span>
          <input v-model="settingsForm.discount" class="input" inputmode="numeric" placeholder="0" />
          <span class="hint">Off the products (not shipping) of a customer's first paid order. 0 = no discount.</span>
        </label>
        <label class="check">
          <input v-model="settingsForm.pickup" type="checkbox" />
          Customers can pick up their order
        </label>
        <label v-if="settingsForm.pickup" class="field">
          <span>Pickup address &amp; opening hours</span>
          <textarea v-model="settingsForm.address" class="input" placeholder="Street 1, 1234 AB City&#10;Mon–Fri 10:00–17:00" />
          <span class="hint">Shown to customers at checkout when they choose pickup.</span>
        </label>
        <p v-if="settingsError" class="alert alert-error">{{ settingsError }}</p>
        <p v-if="settingsSaved" class="alert alert-success">Saved.</p>
        <div class="form-actions">
          <button class="btn btn-primary" :disabled="savingSettings">{{ savingSettings ? 'Saving…' : 'Save settings' }}</button>
        </div>
      </form>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import { supabase } from '@/lib/supabase';
import { errorMessage, formatDateTime, formatPrice, parsePrice } from '@/lib/format';
import { STATUS_BADGE, STATUS_LABELS } from '@/lib/orders';
import type { Order, ShopSettings } from '@/types';

type Filter = 'todo' | 'done' | 'all';
const FILTERS: { value: Filter; label: string }[] = [
  { value: 'todo', label: 'To fulfil' },
  { value: 'done', label: 'Shipped & completed' },
  { value: 'all', label: 'All' },
];

const router = useRouter();
const orders = ref<Order[]>([]);
const loading = ref(true);
const error = ref('');
const filter = ref<Filter>('todo');

const todoCount = computed(() => orders.value.filter((o) => o.status === 'paid').length);
const visible = computed(() => {
  switch (filter.value) {
    case 'todo': return orders.value.filter((o) => o.status === 'paid');
    case 'done': return orders.value.filter((o) => o.status === 'shipped' || o.status === 'completed');
    default: return orders.value;
  }
});

const settingsForm = ref<{ fee: string; freeFrom: string; pickup: boolean; address: string; discount: string } | null>(null);
const savingSettings = ref(false);
const settingsError = ref('');
const settingsSaved = ref(false);

const toInput = (n: number | null) => (n === null ? '' : String(n).replace('.', ','));

onMounted(async () => {
  const [ordersRes, settingsRes] = await Promise.all([
    supabase.from('orders').select('*, order_items (*)').order('created_at', { ascending: false }).limit(500),
    supabase.from('shop_settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  if (ordersRes.error) error.value = errorMessage(ordersRes.error);
  else orders.value = ordersRes.data as Order[];
  loading.value = false;

  if (settingsRes.error) {
    settingsError.value = errorMessage(settingsRes.error);
  } else {
    const s = settingsRes.data as ShopSettings | null;
    settingsForm.value = {
      fee: toInput(s?.shipping_fee ?? 0),
      freeFrom: toInput(s?.free_shipping_from ?? null),
      pickup: s?.pickup_enabled ?? true,
      address: s?.pickup_address ?? '',
      discount: String(s?.first_order_discount ?? 0),
    };
  }
});

async function saveSettings() {
  const f = settingsForm.value;
  if (!f) return;
  settingsError.value = '';
  settingsSaved.value = false;
  const fee = parsePrice(f.fee);
  const freeFrom = parsePrice(f.freeFrom);
  if (fee === null || Number.isNaN(fee) || fee < 0) { settingsError.value = 'Enter a valid shipping fee, e.g. 6,95.'; return; }
  if (freeFrom !== null && (Number.isNaN(freeFrom) || freeFrom < 0)) { settingsError.value = 'Enter a valid amount for free shipping, or leave it empty.'; return; }
  const discount = f.discount.trim() === '' ? 0 : Number(f.discount.trim());
  if (!Number.isInteger(discount) || discount < 0 || discount > 90) { settingsError.value = 'Enter a discount between 0 and 90 (whole percent).'; return; }

  savingSettings.value = true;
  const { error: err } = await supabase.from('shop_settings').update({
    shipping_fee: fee,
    free_shipping_from: freeFrom,
    pickup_enabled: f.pickup,
    pickup_address: f.address.trim(),
    first_order_discount: discount,
    updated_at: new Date().toISOString(),
  }).eq('id', 1);
  savingSettings.value = false;
  if (err) settingsError.value = errorMessage(err);
  else settingsSaved.value = true;
}
</script>

<style scoped>
.discount { max-width: 260px; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 16px; }
.count {
  margin-left: 4px; padding: 0 6px; border-radius: 999px;
  background: var(--tan); color: #fff; font-size: 0.75rem;
}
.clickable { cursor: pointer; }
.clickable:hover td { background: var(--surface-2); }
td a { text-decoration: none; }
</style>
