<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>Collections</h1>
        <p class="muted">Only published collections are visible in the app.</p>
      </div>
      <RouterLink to="/collections/new" class="btn btn-primary">+ New collection</RouterLink>
    </header>

    <p v-if="error" class="alert alert-error">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>
    <div v-else-if="!collections.length" class="empty">
      No collections yet. Create your first one to start adding clothing.
    </div>

    <div v-else class="grid">
      <RouterLink v-for="c in collections" :key="c.id" :to="`/collections/${c.id}`" class="card tile">
        <img v-if="c.cover_image" :src="publicUrl(c.cover_image)" :alt="c.title" class="tile-image" loading="lazy" />
        <div v-else class="tile-image tile-placeholder">No cover</div>
        <div class="tile-body">
          <span class="tile-title">{{ c.title }}</span>
          <div class="tile-meta">
            <span class="muted small">{{ c.products[0]?.count ?? 0 }} products</span>
            <span class="badge" :class="{ 'badge-live': c.published }">{{ c.published ? 'Live' : 'Draft' }}</span>
          </div>
        </div>
      </RouterLink>
    </div>
  </div>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { supabase } from '@/lib/supabase';
import { publicUrl } from '@/lib/storage';
import { errorMessage } from '@/lib/format';
import type { Collection } from '@/types';

type CollectionWithCount = Collection & { products: { count: number }[] };

const collections = ref<CollectionWithCount[]>([]);
const loading = ref(true);
const error = ref('');

onMounted(async () => {
  const { data, error: err } = await supabase
    .from('collections')
    .select('*, products(count)')
    .order('created_at', { ascending: false });
  if (err) error.value = errorMessage(err);
  else collections.value = data as CollectionWithCount[];
  loading.value = false;
});
</script>
