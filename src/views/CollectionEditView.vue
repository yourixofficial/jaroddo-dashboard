<template>
  <div class="page">
    <RouterLink to="/collections" class="muted small back">← All collections</RouterLink>

    <p v-if="loading" class="muted">Loading…</p>
    <p v-else-if="notFound" class="alert alert-error">This collection doesn't exist (anymore).</p>

    <template v-else>
      <header class="page-header">
        <h1>{{ isNew ? 'New collection' : form.title || 'Untitled collection' }}</h1>
        <span v-if="!isNew" class="badge" :class="{ 'badge-live': form.published }">
          {{ form.published ? 'Live in app' : 'Draft' }}
        </span>
      </header>

      <form class="card card-body layout" @submit.prevent="save">
        <div class="form">
          <label class="field">
            <span>Title</span>
            <input v-model.trim="form.title" class="input" required placeholder="Fall / Winter 2026" />
          </label>

          <label class="field">
            <span>Description</span>
            <textarea v-model="form.description" class="input" placeholder="What makes this collection special?" />
          </label>

          <label class="check">
            <input v-model="form.published" type="checkbox" />
            <span>Published — visible in the app</span>
          </label>
          <p v-if="publishedAt" class="muted small">Published since {{ formatDate(publishedAt) }}</p>

          <p v-if="error" class="alert alert-error">{{ error }}</p>
          <p v-if="saved" class="alert alert-success">Saved.</p>

          <div class="form-actions">
            <button v-if="!isNew" type="button" class="btn btn-danger" @click="remove">Delete collection</button>
            <span class="spacer" />
            <button type="submit" class="btn btn-primary" :disabled="saving || uploading">
              {{ saving ? 'Saving…' : isNew ? 'Create collection' : 'Save changes' }}
            </button>
          </div>
        </div>

        <div class="field">
          <span>Cover image</span>
          <ImageUpload v-model="form.cover_image" folder="collections" @uploading="uploading = $event" />
        </div>
      </form>

      <section v-if="!isNew" class="section">
        <div class="section-header">
          <h2>Products <span class="muted">({{ products.length }})</span></h2>
          <button class="btn btn-primary" @click="openProduct(null)">+ Add product</button>
        </div>

        <div v-if="!products.length" class="empty">No products in this collection yet.</div>
        <div v-else class="grid">
          <div v-for="product in products" :key="product.id" class="card tile">
            <img v-if="mainImage(product)" :src="publicUrl(mainImage(product)!)" :alt="product.name" class="tile-image" loading="lazy" />
            <div v-else class="tile-image tile-placeholder">No photo</div>
            <div class="tile-body">
              <span class="tile-title">{{ product.name }}</span>
              <span class="muted small">{{ formatPrice(product.price) }}<template v-if="product.sizes?.length"> · {{ product.sizes.join(', ') }}</template></span>
              <div class="product-actions">
                <button class="btn btn-sm" @click="openProduct(product)">Edit</button>
                <button class="btn btn-sm btn-danger" @click="removeProduct(product)">Delete</button>
              </div>
            </div>
          </div>
        </div>
      </section>
      <p v-else class="muted section">Save the collection first, then you can add products to it.</p>
    </template>

    <ProductDialog
      v-if="!isNew"
      :open="productDialogOpen"
      :product="editingProduct"
      :collection-id="id"
      :next-position="nextPosition"
      @close="productDialogOpen = false"
      @saved="onProductSaved"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import ImageUpload from '@/components/ImageUpload.vue';
import ProductDialog from '@/components/ProductDialog.vue';
import { supabase } from '@/lib/supabase';
import { publicUrl, removeImages } from '@/lib/storage';
import { errorMessage, formatDate, formatPrice } from '@/lib/format';
import type { Collection, Product } from '@/types';

const props = defineProps<{ id: string }>();
const router = useRouter();

const isNew = computed(() => props.id === 'new');

const form = reactive({
  title: '',
  description: '',
  cover_image: null as string | null,
  published: false,
});
const publishedAt = ref<string | null>(null);
const products = ref<Product[]>([]);
const loading = ref(false);
const notFound = ref(false);
const saving = ref(false);
const uploading = ref(false);
const saved = ref(false);
const error = ref('');

const productDialogOpen = ref(false);
const editingProduct = ref<Product | null>(null);
const nextPosition = computed(() =>
  products.value.length ? Math.max(...products.value.map((p) => p.sort_order ?? 0)) + 1 : 0,
);

function mainImage(product: Product): string | undefined {
  return [...product.product_images].sort((a, b) => a.sort_order - b.sort_order)[0]?.storage_path;
}

async function loadProducts() {
  const { data } = await supabase
    .from('products')
    .select('*, product_images(*)')
    .eq('collection_id', props.id)
    .order('sort_order');
  products.value = (data ?? []) as Product[];
}

async function load() {
  error.value = '';
  saved.value = false;
  notFound.value = false;
  if (isNew.value) {
    Object.assign(form, { title: '', description: '', cover_image: null, published: false });
    publishedAt.value = null;
    products.value = [];
    return;
  }

  loading.value = true;
  const { data } = await supabase.from('collections').select('*').eq('id', props.id).maybeSingle();
  if (!data) {
    notFound.value = true;
  } else {
    const c = data as Collection;
    Object.assign(form, {
      title: c.title,
      description: c.description ?? '',
      cover_image: c.cover_image,
      published: c.published,
    });
    publishedAt.value = c.published_at;
    await loadProducts();
  }
  loading.value = false;
}

watch(() => props.id, load, { immediate: true });

async function save() {
  saving.value = true;
  saved.value = false;
  error.value = '';
  const row = {
    ...form,
    description: form.description.trim() || null,
    // The app sorts by this date, so stamp it the first time a collection goes live.
    published_at: form.published ? (publishedAt.value ?? new Date().toISOString()) : publishedAt.value,
  };

  const { data, error: err } = isNew.value
    ? await supabase.from('collections').insert(row).select().single()
    : await supabase.from('collections').update(row).eq('id', props.id).select().single();
  saving.value = false;

  if (err) {
    error.value = errorMessage(err);
    return;
  }
  if (isNew.value) {
    router.replace(`/collections/${data.id}`);
  } else {
    publishedAt.value = (data as Collection).published_at;
    saved.value = true;
  }
}

async function remove() {
  const count = products.value.length;
  const warning = count ? ` This also deletes its ${count} product${count === 1 ? '' : 's'}.` : '';
  if (!confirm(`Delete "${form.title}"?${warning} This can't be undone.`)) return;

  const { error: err } = await supabase.from('collections').delete().eq('id', props.id);
  if (err) {
    error.value = errorMessage(err);
    return;
  }
  await removeImages([
    form.cover_image,
    ...products.value.flatMap((p) => p.product_images.map((img) => img.storage_path)),
  ]);
  router.replace('/collections');
}

function openProduct(product: Product | null) {
  editingProduct.value = product;
  productDialogOpen.value = true;
}

async function onProductSaved() {
  productDialogOpen.value = false;
  await loadProducts();
}

async function removeProduct(product: Product) {
  if (!confirm(`Delete "${product.name}"?`)) return;
  const { error: err } = await supabase.from('products').delete().eq('id', product.id);
  if (err) {
    alert(errorMessage(err));
    return;
  }
  await removeImages(product.product_images.map((img) => img.storage_path));
  products.value = products.value.filter((p) => p.id !== product.id);
}
</script>

<style scoped>
.back { display: inline-block; margin-bottom: 16px; text-decoration: none; }
.layout { display: grid; gap: 32px; grid-template-columns: 1fr 240px; align-items: start; }
.product-actions { display: flex; gap: 6px; margin-top: 8px; }

@media (max-width: 760px) {
  .layout { grid-template-columns: 1fr; }
}
</style>
