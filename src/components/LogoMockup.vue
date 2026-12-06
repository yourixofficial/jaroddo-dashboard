<template>
  <!-- Product photo at its own proportions with the customer's logo exactly where they put it.
       Uses the same relative positions as the app (src/components/LogoMockup.vue there). -->
  <div class="mockup" :class="{ blank: !photo }">
    <img v-if="photo" :src="photo" alt="" class="photo" />
    <div v-if="logo" class="logo" :style="logoStyle"><img :src="logo" alt="Customer logo" /></div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { publicUrl } from '@/lib/storage';
import type { LogoLayout } from '@/types';

const props = defineProps<{ layout: LogoLayout; logo: string | undefined }>();

const photo = computed(() => (props.layout.image ? publicUrl(props.layout.image) : null));
const logoStyle = computed(() => ({
  left: `${props.layout.x * 100}%`,
  top: `${props.layout.y * 100}%`,
  width: `${props.layout.width * 100}%`,
  transform: `translate(-50%, -50%) rotate(${props.layout.rotation}deg)`,
}));
</script>

<style scoped>
.mockup { position: relative; overflow: hidden; border-radius: 8px; background: var(--surface-2); }
.mockup.blank { aspect-ratio: 4 / 5; }
.photo { display: block; width: 100%; height: auto; }
.logo { position: absolute; }
.logo img { display: block; width: 100%; height: auto; }
</style>
