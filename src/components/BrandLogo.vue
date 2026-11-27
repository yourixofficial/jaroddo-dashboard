<template>
  <span class="brand-logo" :class="{ large }">
    <span class="mark"><img :src="mark" alt="" /></span>
    <span class="name">JaRoddo</span>
  </span>
</template>

<script setup lang="ts">
import mark from '@/assets/jaroddo-mark.png';

defineProps<{ large?: boolean }>();
</script>

<style scoped>
/* The JR mark is white, so it always sits on its black tile — like the app icon. */
.brand-logo { display: inline-flex; align-items: center; gap: 10px; }
.mark {
  display: grid; place-items: center;
  width: 36px; height: 36px; border-radius: 9px; background: #000;
}
.mark img { width: 74%; height: auto; }
.name {
  font-family: 'Chopsic', sans-serif;
  font-size: 1rem; line-height: 1; color: #9f0000;
}
.large { flex-direction: column; gap: 12px; }
.large .mark { width: 72px; height: 72px; border-radius: 16px; }
.large .name { font-size: 1.35rem; }
@media (prefers-color-scheme: dark) {
  .name { color: #e0645c; }
}
</style>
