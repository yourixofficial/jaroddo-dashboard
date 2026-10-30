<template>
  <div class="gallery" :class="{ dragging }" @dragover.prevent="dragging = true" @dragleave.prevent="dragging = false" @drop.prevent="onDrop">
    <div v-for="(path, index) in modelValue" :key="path" class="thumb">
      <img :src="publicUrl(path)" alt="" />
      <span v-if="index === 0" class="badge main">Main</span>
      <div class="thumb-actions">
        <button type="button" class="btn btn-sm" :disabled="index === 0" aria-label="Move left" @click="move(index, -1)">←</button>
        <button type="button" class="btn btn-sm" :disabled="index === modelValue.length - 1" aria-label="Move right" @click="move(index, 1)">→</button>
        <button type="button" class="btn btn-sm btn-danger" aria-label="Remove" @click="remove(index)">✕</button>
      </div>
    </div>

    <label class="thumb add" :class="{ disabled: uploading }">
      <span>{{ uploading ? 'Uploading…' : '+ Add photos' }}</span>
      <span class="muted small">or drop them here</span>
      <input type="file" accept="image/*" multiple hidden :disabled="uploading" @change="onPick" />
    </label>
  </div>
  <p v-if="error" class="alert alert-error small">{{ error }}</p>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { publicUrl, uploadImage } from '@/lib/storage';
import { errorMessage } from '@/lib/format';

const props = defineProps<{ modelValue: string[] }>();
const emit = defineEmits<{ 'update:modelValue': [paths: string[]]; uploading: [busy: boolean] }>();

const uploading = ref(false);
const dragging = ref(false);
const error = ref('');

async function upload(files: FileList | null | undefined) {
  if (!files?.length) return;
  error.value = '';
  uploading.value = true;
  emit('uploading', true);
  const paths = [...props.modelValue];
  try {
    for (const file of Array.from(files)) {
      paths.push(await uploadImage(file, 'products'));
      emit('update:modelValue', [...paths]);
    }
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    uploading.value = false;
    emit('uploading', false);
  }
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  upload(input.files);
  input.value = '';
}

function onDrop(event: DragEvent) {
  dragging.value = false;
  upload(event.dataTransfer?.files);
}

function move(index: number, delta: number) {
  const next = [...props.modelValue];
  [next[index], next[index + delta]] = [next[index + delta], next[index]];
  emit('update:modelValue', next);
}

function remove(index: number) {
  emit('update:modelValue', props.modelValue.filter((_, i) => i !== index));
}
</script>

<style scoped>
.gallery { display: grid; gap: 10px; grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); }
.thumb {
  position: relative; aspect-ratio: 4 / 5; overflow: hidden;
  border: 1px solid var(--border); border-radius: 8px; background: var(--surface-2);
}
.thumb img { width: 100%; height: 100%; object-fit: cover; }
.main { position: absolute; top: 6px; left: 6px; background: var(--surface); color: var(--text); }
.thumb-actions {
  position: absolute; inset: auto 0 0 0; display: flex; justify-content: center; gap: 4px;
  padding: 6px; background: linear-gradient(transparent, rgb(0 0 0 / 0.45));
}
.thumb-actions .btn { min-height: 26px; padding: 0 7px; }
.add {
  display: grid; place-content: center; gap: 2px; padding: 8px; text-align: center;
  border-style: dashed; cursor: pointer; font-size: 0.85rem; font-weight: 500;
}
.add:hover, .dragging .add { border-color: var(--tan); }
.add.disabled { opacity: 0.5; pointer-events: none; }
</style>
