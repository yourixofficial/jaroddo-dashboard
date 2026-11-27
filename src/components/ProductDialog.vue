<template>
  <BaseDialog :open="open" :title="product ? 'Edit product' : 'Add product'" @close="emit('close')">
    <form class="form" @submit.prevent="save">
      <label class="field">
        <span>Name</span>
        <input v-model.trim="form.name" class="input" required placeholder="Relaxed Wool Coat" />
      </label>

      <div class="form-row">
        <label class="field">
          <span>Price (€)</span>
          <input v-model="form.price" class="input" inputmode="decimal" placeholder="480,00" />
        </label>
        <label class="field">
          <span>Position</span>
          <input v-model.number="form.sort_order" class="input" type="number" />
          <span class="hint">Lower numbers show first.</span>
        </label>
      </div>

      <div class="form-row">
        <label class="field">
          <span>Sizes</span>
          <input v-model="form.sizes" class="input" placeholder="S, M, L, XL" />
          <span class="hint">Separate with commas. Stock per size is set on the Stock page.</span>
        </label>
        <label class="field">
          <span>Colours</span>
          <input v-model="form.colors" class="input" placeholder="Black, Camel" />
          <span class="hint">Separate with commas.</span>
        </label>
      </div>

      <div class="form-row logo-row">
        <label class="check">
          <input v-model="form.allow_logo" type="checkbox" />
          <span>Customers can add their own logo</span>
        </label>
        <label v-if="form.allow_logo" class="field">
          <span>Extra for a logo (€)</span>
          <input v-model="form.logo_fee" class="input" inputmode="decimal" placeholder="0,00" />
          <span class="hint">Added to the price of each piece with a logo.</span>
        </label>
      </div>

      <label class="field">
        <span>Description <span class="muted">(optional)</span></span>
        <textarea v-model="form.description" class="input" placeholder="Fabric, fit, care…" />
      </label>

      <div class="field">
        <span>Photos</span>
        <ImageGallery v-model="form.images" @uploading="uploading = $event" />
        <span class="hint">The first photo is the main one. Large photos are resized automatically.</span>
      </div>

      <p v-if="error" class="alert alert-error">{{ error }}</p>

      <div class="form-actions">
        <button type="button" class="btn" @click="emit('close')">Cancel</button>
        <button type="submit" class="btn btn-primary" :disabled="saving || uploading">
          {{ saving ? 'Saving…' : 'Save product' }}
        </button>
      </div>
    </form>
  </BaseDialog>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import BaseDialog from './BaseDialog.vue';
import ImageGallery from './ImageGallery.vue';
import { supabase } from '@/lib/supabase';
import { removeImages } from '@/lib/storage';
import { errorMessage, parseList, parsePrice } from '@/lib/format';
import type { Product } from '@/types';

const props = defineProps<{ open: boolean; product: Product | null; collectionId: string; nextPosition: number }>();
const emit = defineEmits<{ close: []; saved: [] }>();

const form = reactive({
  name: '',
  price: '',
  sizes: '',
  colors: '',
  description: '',
  images: [] as string[],
  sort_order: 0,
  allow_logo: true,
  logo_fee: '',
});
const saving = ref(false);
const uploading = ref(false);
const error = ref('');

function originalImages(): string[] {
  return [...(props.product?.product_images ?? [])]
    .sort((a, b) => a.sort_order - b.sort_order)
    .map((img) => img.storage_path);
}

// Reset the form each time the dialog opens.
watch(
  () => props.open,
  (open) => {
    if (!open) return;
    const p = props.product;
    form.name = p?.name ?? '';
    form.price = p?.price != null ? p.price.toFixed(2).replace('.', ',') : '';
    form.sizes = (p?.sizes ?? []).join(', ');
    form.colors = (p?.colors ?? []).join(', ');
    form.description = p?.description ?? '';
    form.images = originalImages();
    form.sort_order = p?.sort_order ?? props.nextPosition;
    form.allow_logo = p?.allow_logo ?? true;
    form.logo_fee = p?.logo_fee ? Number(p.logo_fee).toFixed(2).replace('.', ',') : '';
    error.value = '';
  },
);

async function save() {
  const price = parsePrice(form.price);
  if (price !== null && (Number.isNaN(price) || price < 0)) {
    error.value = 'Enter a valid price, e.g. 480 or 129,95.';
    return;
  }
  const logoFee = parsePrice(form.logo_fee) ?? 0;
  if (Number.isNaN(logoFee) || logoFee < 0) {
    error.value = 'Enter a valid logo price, e.g. 10 or 7,50.';
    return;
  }

  saving.value = true;
  error.value = '';
  try {
    const row = {
      collection_id: props.collectionId,
      name: form.name,
      price,
      sizes: parseList(form.sizes),
      colors: parseList(form.colors),
      description: form.description.trim() || null,
      sort_order: Number(form.sort_order) || 0,
      allow_logo: form.allow_logo,
      logo_fee: form.allow_logo ? logoFee : 0,
    };

    let productId = props.product?.id;
    if (productId) {
      const { error: err } = await supabase.from('products').update(row).eq('id', productId);
      if (err) throw err;
    } else {
      const { data, error: err } = await supabase.from('products').insert(row).select('id').single();
      if (err) throw err;
      productId = data.id as string;
    }

    // Rewrite the photo list so its order matches what's on screen.
    const { error: delErr } = await supabase.from('product_images').delete().eq('product_id', productId);
    if (delErr) throw delErr;
    if (form.images.length) {
      const { error: insErr } = await supabase
        .from('product_images')
        .insert(form.images.map((storage_path, sort_order) => ({ product_id: productId, storage_path, sort_order })));
      if (insErr) throw insErr;
    }

    await removeImages(originalImages().filter((p) => !form.images.includes(p)));
    emit('saved');
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.logo-row { align-items: center; }
</style>
