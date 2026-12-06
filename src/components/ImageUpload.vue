<template>
  <div
    class="upload"
    :class="{ dragging }"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <img v-if="modelValue" :src="publicUrl(modelValue)" alt="" class="preview" :style="{ aspectRatio: aspect, objectFit: fit, background: previewBg }" />
    <div v-else class="preview placeholder" :style="{ aspectRatio: aspect, background: previewBg }">
      <span>{{ uploading ? 'Uploading…' : 'Drop an image here' }}</span>
    </div>

    <div class="controls">
      <label class="btn btn-sm" :class="{ disabled: uploading }">
        {{ modelValue ? 'Replace' : 'Choose image' }}
        <input type="file" :accept="accept" hidden :disabled="uploading" @change="onPick" />
      </label>
      <button v-if="modelValue" type="button" class="btn btn-sm btn-ghost" :disabled="uploading" @click="emit('update:modelValue', null)">
        Remove
      </button>
    </div>
    <p v-if="error" class="alert alert-error small">{{ error }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { publicUrl, uploadImage, type ImageFolder } from '@/lib/storage';
import { errorMessage } from '@/lib/format';

const props = withDefaults(
  defineProps<{
    modelValue: string | null;
    folder: ImageFolder;
    aspect?: string;
    /** 'contain' for logos, so nothing is cut off. */
    fit?: 'cover' | 'contain';
    accept?: string;
    /** Background behind the preview, e.g. dark for a dark-mode logo. */
    previewBg?: string;
  }>(),
  { aspect: '4 / 5', fit: 'cover', accept: 'image/*', previewBg: undefined },
);
const emit = defineEmits<{ 'update:modelValue': [path: string | null]; uploading: [busy: boolean] }>();

const uploading = ref(false);
const dragging = ref(false);
const error = ref('');

async function upload(file: File | undefined) {
  if (!file) return;
  error.value = '';
  uploading.value = true;
  emit('uploading', true);
  try {
    emit('update:modelValue', await uploadImage(file, props.folder));
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    uploading.value = false;
    emit('uploading', false);
  }
}

function onPick(event: Event) {
  const input = event.target as HTMLInputElement;
  upload(input.files?.[0]);
  input.value = '';
}

function onDrop(event: DragEvent) {
  dragging.value = false;
  upload(event.dataTransfer?.files[0]);
}
</script>

<style scoped>
.upload { display: grid; gap: 10px; }
.preview {
  width: 100%; max-width: 240px; aspect-ratio: 4 / 5; object-fit: cover;
  border-radius: 8px; background: var(--surface-2); border: 1px solid var(--border);
}
.placeholder {
  display: grid; place-items: center; padding: 12px; text-align: center;
  color: var(--muted); font-size: 0.85rem; border-style: dashed;
}
.dragging .preview { border-color: var(--tan); }
.controls { display: flex; gap: 8px; }
label.disabled { opacity: 0.5; pointer-events: none; }
</style>
