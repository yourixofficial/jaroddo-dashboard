<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>Stock</h1>
        <p class="muted">
          How many pieces you have per size and colour. Stock goes down by itself when an order is paid.
        </p>
      </div>
      <div class="filters">
        <input v-model.trim="search" class="input" type="search" placeholder="Search products…" />
        <select v-model="filter" class="input">
          <option value="all">All products</option>
          <option value="low">Low or sold out</option>
          <option value="soldout">Sold out</option>
          <option value="untracked">Not tracked</option>
        </select>
      </div>
    </header>

    <p v-if="error" class="alert alert-error">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>
    <div v-else-if="!entries.length" class="empty">
      No products yet. Add products to a collection first.
    </div>
    <div v-else-if="!groups.length" class="empty">No products match.</div>

    <section v-for="group in groups" :key="group.id" class="group">
      <h2 class="group-title">
        <RouterLink :to="`/collections/${group.id}`">{{ group.title }}</RouterLink>
      </h2>

      <div v-for="e in group.entries" :key="e.product.id" class="card product">
        <div class="product-head">
          <img v-if="e.image" :src="publicUrl(e.image)" alt="" class="thumb" loading="lazy" />
          <div v-else class="thumb" />
          <div class="product-info">
            <span class="tile-title">{{ e.product.name }}</span>
            <span class="muted small">{{ formatPrice(e.product.price) }}</span>
          </div>
          <span v-if="e.track" class="badge" :class="statusOf(e).badge">{{ statusOf(e).label }}</span>
          <label class="check track">
            <input v-model="e.track" type="checkbox" @change="e.dirty = true" />
            <span>Track stock</span>
          </label>
        </div>

        <div v-if="e.track" class="matrix-wrap">
          <table class="matrix">
            <thead v-if="colorsOf(e).length > 1 || colorsOf(e)[0] !== ''">
              <tr>
                <th />
                <th v-for="c in colorsOf(e)" :key="c">{{ c }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="s in sizesOf(e)" :key="s">
                <th scope="row">{{ s || (colorsOf(e)[0] === '' ? 'In stock' : '') }}</th>
                <td v-for="c in colorsOf(e)" :key="c">
                  <input
                    v-model.number="e.qty[keyOf(s, c)]"
                    class="input qty"
                    :class="levelOf(e.qty[keyOf(s, c)])"
                    type="number" min="0" step="1" inputmode="numeric"
                    :aria-label="`Stock ${[e.product.name, s, c].filter(Boolean).join(' ')}`"
                    @input="e.dirty = true"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p v-else class="muted small untracked">Not tracked — customers can always order this product.</p>

        <div class="product-foot">
          <span v-if="e.track" class="muted small">{{ totalOf(e) }} in stock in total</span>
          <span class="spacer" />
          <span v-if="e.error" class="alert alert-error small">{{ e.error }}</span>
          <span v-else-if="e.saved && !e.dirty" class="saved small">Saved</span>
          <button class="btn btn-sm btn-primary" :disabled="!e.dirty || e.saving" @click="save(e)">
            {{ e.saving ? 'Saving…' : 'Save' }}
          </button>
        </div>
      </div>
    </section>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { onBeforeRouteLeave, RouterLink } from 'vue-router';
import { supabase } from '@/lib/supabase';
import { publicUrl } from '@/lib/storage';
import { errorMessage, formatPrice } from '@/lib/format';
import type { StockRow } from '@/types';

/** At or below this many pieces a size counts as "low". */
const LOW = 2;

interface ProductRow {
  id: string;
  name: string;
  price: number | null;
  sizes: string[] | null;
  colors: string[] | null;
  sort_order: number | null;
  track_stock: boolean;
  collection_id: string;
  collections: { title: string; created_at: string };
  product_images: { storage_path: string; sort_order: number | null }[];
  product_stock: Omit<StockRow, 'product_id'>[];
}

interface Entry {
  product: ProductRow;
  image: string | null;
  track: boolean;
  /** Keyed by keyOf(size, color). Empty string while an input is cleared. */
  qty: Record<string, number | ''>;
  /** Rows currently in the database, to clean up sizes/colours that no longer exist. */
  stored: string[];
  dirty: boolean;
  saving: boolean;
  saved: boolean;
  error: string;
}

const entries = ref<Entry[]>([]);
const loading = ref(true);
const error = ref('');
const search = ref('');
const filter = ref<'all' | 'low' | 'soldout' | 'untracked'>('all');

const keyOf = (size: string, color: string) => `${size}|${color}`;
const sizesOf = (e: Entry) => (e.product.sizes?.length ? e.product.sizes : ['']);
const colorsOf = (e: Entry) => (e.product.colors?.length ? e.product.colors : ['']);
const variantsOf = (e: Entry) => sizesOf(e).flatMap((s) => colorsOf(e).map((c) => ({ size: s, color: c })));
const quantitiesOf = (e: Entry) => variantsOf(e).map((v) => Number(e.qty[keyOf(v.size, v.color)]) || 0);
const totalOf = (e: Entry) => quantitiesOf(e).reduce((a, b) => a + b, 0);

function levelOf(q: number | '' | undefined): string {
  const n = Number(q) || 0;
  return n === 0 ? 'out' : n <= LOW ? 'low' : '';
}

function statusOf(e: Entry): { label: string; badge: string } {
  const q = quantitiesOf(e);
  if (q.every((n) => n === 0)) return { label: 'Sold out', badge: 'badge-out' };
  if (q.some((n) => n <= LOW)) return { label: q.some((n) => n === 0) ? 'Partly sold out' : 'Low stock', badge: 'badge-pending' };
  return { label: 'In stock', badge: 'badge-live' };
}

const groups = computed(() => {
  const term = search.value.toLowerCase();
  const visible = entries.value.filter((e) => {
    if (term && !e.product.name.toLowerCase().includes(term) && !e.product.collections.title.toLowerCase().includes(term)) {
      return false;
    }
    const q = quantitiesOf(e);
    switch (filter.value) {
      case 'untracked': return !e.track;
      case 'soldout': return e.track && q.every((n) => n === 0);
      case 'low': return e.track && q.some((n) => n <= LOW);
      default: return true;
    }
  });
  const byCollection = new Map<string, { id: string; title: string; entries: Entry[] }>();
  for (const e of visible) {
    const id = e.product.collection_id;
    if (!byCollection.has(id)) byCollection.set(id, { id, title: e.product.collections.title, entries: [] });
    byCollection.get(id)!.entries.push(e);
  }
  return [...byCollection.values()];
});

function toEntry(p: ProductRow): Entry {
  const qty: Record<string, number | ''> = {};
  for (const row of p.product_stock) qty[keyOf(row.size, row.color)] = row.quantity;
  const entry: Entry = {
    product: p,
    image: [...p.product_images].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))[0]?.storage_path ?? null,
    track: p.track_stock,
    qty,
    stored: p.product_stock.map((r) => keyOf(r.size, r.color)),
    dirty: false,
    saving: false,
    saved: false,
    error: '',
  };
  // Every size/colour gets an input, even if it has no row yet.
  for (const v of variantsOf(entry)) entry.qty[keyOf(v.size, v.color)] ??= 0;
  return reactive(entry) as Entry;
}

async function load() {
  loading.value = true;
  error.value = '';
  const { data, error: err } = await supabase
    .from('products')
    .select(`
      id, name, price, sizes, colors, sort_order, track_stock, collection_id,
      collections ( title, created_at ),
      product_images ( storage_path, sort_order ),
      product_stock ( size, color, quantity )
    `);
  if (err) {
    error.value = errorMessage(err);
  } else {
    entries.value = (data as unknown as ProductRow[])
      .sort((a, b) =>
        b.collections.created_at.localeCompare(a.collections.created_at)
        || (a.sort_order ?? 0) - (b.sort_order ?? 0))
      .map(toEntry);
  }
  loading.value = false;
}

async function save(e: Entry) {
  const rows = variantsOf(e).map((v) => ({
    product_id: e.product.id,
    size: v.size,
    color: v.color,
    quantity: Math.max(0, Math.floor(Number(e.qty[keyOf(v.size, v.color)]) || 0)),
    updated_at: new Date().toISOString(),
  }));
  e.saving = true;
  e.error = '';
  try {
    const { error: trackErr } = await supabase.from('products').update({ track_stock: e.track }).eq('id', e.product.id);
    if (trackErr) throw trackErr;
    const { error: upsertErr } = await supabase.from('product_stock').upsert(rows, { onConflict: 'product_id,size,color' });
    if (upsertErr) throw upsertErr;
    // Remove sizes/colours that were taken off the product.
    const current = rows.map((r) => keyOf(r.size, r.color));
    for (const key of e.stored.filter((k) => !current.includes(k))) {
      const [size, color] = key.split('|');
      await supabase.from('product_stock').delete().match({ product_id: e.product.id, size, color });
    }
    e.stored = current;
    for (const r of rows) e.qty[keyOf(r.size, r.color)] = r.quantity;
    e.dirty = false;
    e.saved = true;
  } catch (err) {
    e.error = errorMessage(err);
  } finally {
    e.saving = false;
  }
}

onBeforeRouteLeave(() => {
  if (entries.value.some((e) => e.dirty)) return confirm('You have unsaved stock changes. Leave anyway?');
});

onMounted(load);
</script>

<style scoped>
.filters { display: flex; gap: 8px; flex-wrap: wrap; }
.filters .input { width: auto; min-width: 180px; }
.group { margin-bottom: 36px; }
.group-title { margin-bottom: 12px; }
.group-title a { text-decoration: none; }
.group-title a:hover { color: var(--tan-strong); }

.product { padding: 16px 20px; margin-bottom: 12px; display: grid; gap: 14px; }
.product-head { display: flex; align-items: center; gap: 14px; flex-wrap: wrap; }
.thumb {
  width: 48px; height: 60px; border-radius: 6px; object-fit: cover;
  background: var(--surface-2); flex: none;
}
.product-info { display: grid; flex: 1; min-width: 140px; }
.track { font-size: 0.9rem; }

.matrix-wrap { overflow-x: auto; }
.matrix { width: auto; border-collapse: separate; border-spacing: 6px 4px; margin: -4px -6px; }
.matrix th, .matrix td { padding: 0; border: 0; text-align: left; }
.matrix thead th { padding: 0 2px 2px; text-transform: none; letter-spacing: 0; font-size: 0.8rem; }
.matrix tbody th {
  padding-right: 10px; font-size: 0.85rem; font-weight: 600; color: var(--text);
  text-transform: none; letter-spacing: 0; white-space: nowrap;
}
.qty { width: 84px; min-height: 36px; padding: 6px 10px; text-align: right; font-variant-numeric: tabular-nums; }
.qty.low { border-color: #d9a640; background: #fdf3e1; }
.qty.out { border-color: var(--danger); background: var(--danger-bg); }
.untracked { margin: 0; }

.product-foot { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.product-foot .spacer { flex: 1; }
.product-foot .alert { padding: 4px 10px; }
.saved { color: var(--success); font-weight: 500; }
.badge-out { background: var(--danger-bg); color: var(--danger); }

@media (prefers-color-scheme: dark) {
  .qty.low { border-color: #8a6a1f; background: #3a2e14; }
}
</style>
