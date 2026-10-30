<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>Updates</h1>
        <p class="muted">News, restocks, events and promotions in the app's Updates tab. Only published updates are visible.</p>
      </div>
      <RouterLink to="/updates/new" class="btn btn-primary">+ New update</RouterLink>
    </header>

    <p v-if="error" class="alert alert-error">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>
    <div v-else-if="!updates.length" class="empty">
      No updates yet. Post your first one to fill the app's Updates tab.
    </div>

    <div v-else class="list">
      <RouterLink v-for="u in updates" :key="u.id" :to="`/updates/${u.id}`" class="card row">
        <img v-if="u.image" :src="publicUrl(u.image)" alt="" class="thumb" loading="lazy" />
        <div v-else class="thumb tile-placeholder">No image</div>
        <div class="info">
          <div class="meta">
            <span class="badge">{{ u.category }}</span>
            <span class="badge" :class="{ 'badge-live': u.published }">{{ u.published ? 'Live' : 'Draft' }}</span>
            <span class="muted small">{{ formatDate(u.published_at ?? u.created_at) }} · {{ u.author }}</span>
          </div>
          <span class="title">{{ u.title }}</span>
          <span class="muted small summary">{{ u.summary }}</span>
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
import { errorMessage, formatDate } from '@/lib/format';
import type { Update } from '@/types';

const updates = ref<Update[]>([]);
const loading = ref(true);
const error = ref('');

onMounted(async () => {
  // Drafts (no publish date yet) first, then newest published.
  const { data, error: err } = await supabase
    .from('updates')
    .select('*')
    .order('published_at', { ascending: false, nullsFirst: true })
    .order('created_at', { ascending: false });
  if (err) error.value = errorMessage(err);
  else updates.value = data as Update[];
  loading.value = false;
});
</script>

<style scoped>
.list { display: grid; gap: 12px; }
.row { display: flex; gap: 16px; padding: 12px; text-decoration: none; align-items: center; }
.row:hover { border-color: var(--tan); }
.thumb {
  flex: none; width: 150px; aspect-ratio: 3 / 2; object-fit: cover;
  border-radius: 6px; background: var(--surface-2);
}
.info { display: grid; gap: 4px; min-width: 0; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.title { font-weight: 600; font-size: 1.05rem; }
.summary { display: -webkit-box; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }

@media (max-width: 640px) {
  .row { align-items: flex-start; }
  .thumb { width: 96px; }
}
</style>
