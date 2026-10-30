<template>
  <dialog ref="el" @close="emit('close')" @cancel.prevent="emit('close')">
    <div class="head">
      <h2>{{ title }}</h2>
      <button class="btn btn-ghost btn-sm" type="button" aria-label="Close" @click="emit('close')">✕</button>
    </div>
    <div class="body">
      <slot />
    </div>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';

const props = defineProps<{ open: boolean; title: string }>();
const emit = defineEmits<{ close: [] }>();

const el = ref<HTMLDialogElement | null>(null);

function sync() {
  if (!el.value) return;
  if (props.open && !el.value.open) el.value.showModal();
  if (!props.open && el.value.open) el.value.close();
}

watch(() => props.open, sync);
onMounted(sync);
</script>

<style scoped>
.head {
  display: flex; align-items: center; justify-content: space-between; gap: 12px;
  padding: 16px 20px; border-bottom: 1px solid var(--border);
}
.body { padding: 20px; }
</style>
