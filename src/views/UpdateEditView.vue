<template>
  <div class="page">
    <RouterLink to="/updates" class="muted small back">← All updates</RouterLink>

    <p v-if="loading" class="muted">Loading…</p>
    <p v-else-if="notFound" class="alert alert-error">This update doesn't exist (anymore).</p>

    <template v-else>
      <header class="page-header">
        <h1>{{ isNew ? 'New update' : form.title || 'Untitled update' }}</h1>
        <span v-if="!isNew" class="badge" :class="{ 'badge-live': form.published }">
          {{ form.published ? 'Live in app' : 'Draft' }}
        </span>
      </header>

      <form class="card card-body layout" @submit.prevent="save">
        <div class="form">
          <label class="field">
            <span>Title</span>
            <input v-model.trim="form.title" class="input" required placeholder="Fall/Winter 2026 — First Drop Is Live" />
          </label>

          <div class="form-row">
            <label class="field">
              <span>Category</span>
              <select v-model="form.category" class="input">
                <option v-for="c in UPDATE_CATEGORIES" :key="c" :value="c">{{ c }}</option>
              </select>
            </label>
            <label class="field">
              <span>Author</span>
              <input v-model.trim="form.author" class="input" required :placeholder="companyName" />
            </label>
          </div>

          <label class="field">
            <span>Summary</span>
            <textarea v-model="form.summary" class="input summary" required maxlength="300" placeholder="One or two sentences shown on the card in the feed." />
            <span class="hint">{{ form.summary.length }}/300 — shown in the feed and at the top of the article.</span>
          </label>

          <label class="field">
            <span>Article</span>
            <textarea v-model="form.body" class="input body" placeholder="The full story…" />
            <span class="hint">Leave an empty line between paragraphs.</span>
          </label>

          <label class="field">
            <span>Linked collection <span class="muted">(optional)</span></span>
            <select v-model="form.collection_id" class="input">
              <option :value="null">No link</option>
              <option v-for="c in collections" :key="c.id" :value="c.id">
                {{ c.title }}{{ c.published ? '' : ' (draft)' }}
              </option>
            </select>
            <span v-if="linkedDraft" class="hint warn">
              This collection is still a draft. Customers will only see the link once it's published.
            </span>
            <span v-else class="hint">Shows a button in the app that opens this collection.</span>
          </label>

          <label class="check">
            <input v-model="form.published" type="checkbox" />
            <span>Published — visible in the app</span>
          </label>
          <p v-if="publishedAt" class="muted small">Published on {{ formatDate(publishedAt) }}</p>

          <p v-if="error" class="alert alert-error">{{ error }}</p>
          <p v-if="saved" class="alert alert-success">Saved.</p>

          <div class="form-actions">
            <button v-if="!isNew" type="button" class="btn btn-danger" @click="remove">Delete update</button>
            <span class="spacer" />
            <button type="submit" class="btn btn-primary" :disabled="saving || uploading">
              {{ saving ? 'Saving…' : isNew ? 'Create update' : 'Save changes' }}
            </button>
          </div>
        </div>

        <div class="field">
          <span>Image</span>
          <ImageUpload v-model="form.image" folder="updates" aspect="3 / 2" @uploading="uploading = $event" />
        </div>
      </form>
    </template>
  </div>
</template>

<script setup lang="ts">
import { companyName } from '@/lib/branding';
import { computed, reactive, ref, watch } from 'vue';
import { RouterLink, useRouter } from 'vue-router';
import ImageUpload from '@/components/ImageUpload.vue';
import { supabase } from '@/lib/supabase';
import { removeImages } from '@/lib/storage';
import { errorMessage, formatDate } from '@/lib/format';
import { UPDATE_CATEGORIES, type Collection, type Update, type UpdateCategory } from '@/types';

const props = defineProps<{ id: string }>();
const router = useRouter();

const isNew = computed(() => props.id === 'new');

const EMPTY = {
  title: '',
  category: 'News' as UpdateCategory,
  author: companyName.value,
  summary: '',
  body: '',
  image: null as string | null,
  collection_id: null as string | null,
  published: false,
};
const form = reactive({ ...EMPTY });
const publishedAt = ref<string | null>(null);
const loading = ref(false);
const notFound = ref(false);
const saving = ref(false);
const uploading = ref(false);
const saved = ref(false);
const error = ref('');
const collections = ref<Pick<Collection, 'id' | 'title' | 'published'>[]>([]);
const linkedDraft = computed(() =>
  collections.value.some((c) => c.id === form.collection_id && !c.published));

async function loadCollections() {
  const { data } = await supabase
    .from('collections')
    .select('id, title, published')
    .order('created_at', { ascending: false });
  collections.value = data ?? [];
}
loadCollections();

async function load() {
  error.value = '';
  saved.value = false;
  notFound.value = false;
  if (isNew.value) {
    Object.assign(form, EMPTY);
    publishedAt.value = null;
    return;
  }

  loading.value = true;
  const { data } = await supabase.from('updates').select('*').eq('id', props.id).maybeSingle();
  if (!data) {
    notFound.value = true;
  } else {
    const u = data as Update;
    Object.assign(form, {
      title: u.title,
      category: u.category,
      author: u.author,
      summary: u.summary,
      body: u.body,
      image: u.image,
      collection_id: u.collection_id ?? null,
      published: u.published,
    });
    publishedAt.value = u.published_at;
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
    summary: form.summary.trim(),
    // Normalise line endings and drop trailing spaces so paragraphs split cleanly in the app.
    body: form.body.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trim(),
    // The app sorts by this date, so stamp it the first time an update goes live.
    published_at: form.published ? (publishedAt.value ?? new Date().toISOString()) : publishedAt.value,
  };

  const { data, error: err } = isNew.value
    ? await supabase.from('updates').insert(row).select().single()
    : await supabase.from('updates').update(row).eq('id', props.id).select().single();
  saving.value = false;

  if (err) {
    error.value = errorMessage(err);
    return;
  }
  if (isNew.value) {
    router.replace(`/updates/${data.id}`);
  } else {
    publishedAt.value = (data as Update).published_at;
    saved.value = true;
  }
}

async function remove() {
  if (!confirm(`Delete "${form.title}"? This can't be undone.`)) return;
  const { error: err } = await supabase.from('updates').delete().eq('id', props.id);
  if (err) {
    error.value = errorMessage(err);
    return;
  }
  await removeImages([form.image]);
  router.replace('/updates');
}
</script>

<style scoped>
.back { display: inline-block; margin-bottom: 16px; text-decoration: none; }
.layout { display: grid; gap: 32px; grid-template-columns: 1fr 300px; align-items: start; }
.layout :deep(.preview) { max-width: 300px; }
textarea.summary { min-height: 72px; }
.hint.warn { color: var(--tan-strong); }
textarea.body { min-height: 260px; }

@media (max-width: 760px) {
  .layout { grid-template-columns: 1fr; }
}
</style>
