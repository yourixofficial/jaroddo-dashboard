<template>
  <!-- Logo uploaded in Settings (with an optional version for dark mode)… -->
  <picture v-if="src" class="brand-logo" :style="sizeStyle">
    <source v-if="srcDark" :srcset="srcDark" media="(prefers-color-scheme: dark)" />
    <img :src="src" :alt="companyName" />
  </picture>
  <!-- …otherwise the built-in logo, inlined (not <img>) so its black lettering follows currentColor
       and turns light in dark mode. Hidden until the settings are known, so it never flashes. -->
  <span v-else-if="brandingReady || logoPath !== undefined" class="brand-logo builtin" :style="sizeStyle" :aria-label="companyName" v-html="logo" />
  <span v-else class="brand-logo" :style="sizeStyle" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
// Built-in vector logo (converted from misc/"logo jaroddo origineel.pdf" in the app project).
import logo from '@/assets/jaroddo-logo.svg?raw';
import { branding, brandingReady, companyName, DEFAULTS, logoDarkUrl, logoUrl } from '@/lib/branding';
import { publicUrl } from '@/lib/storage';

const props = defineProps<{
  /** Login-page size (width from Settings) instead of the top-bar size (height from Settings). */
  large?: boolean;
  /** Overrides for the live preview in Settings (undefined = the saved settings, null = built-in logo). */
  width?: number;
  height?: number;
  logoPath?: string | null;
  logoDarkPath?: string | null;
}>();

const src = computed(() => (props.logoPath === undefined ? logoUrl.value : props.logoPath && publicUrl(props.logoPath)));
const srcDark = computed(() => (props.logoDarkPath === undefined ? logoDarkUrl.value : props.logoDarkPath && publicUrl(props.logoDarkPath)));

const sizeStyle = computed(() => {
  if (props.large || props.width) {
    const w = props.width ?? branding.value?.login_logo_width ?? DEFAULTS.login_logo_width;
    return { '--logo-w': `${w}px`, '--logo-h': 'auto' };
  }
  const h = props.height ?? branding.value?.header_logo_height ?? DEFAULTS.header_logo_height;
  return { '--logo-w': 'auto', '--logo-h': `${h}px` };
});
</script>

<style scoped>
.brand-logo { display: inline-flex; color: var(--text); line-height: 0; max-width: 100%; min-height: var(--logo-h); }
.brand-logo img,
.brand-logo :deep(svg) {
  display: block; width: var(--logo-w); height: var(--logo-h); max-width: 100%; object-fit: contain;
}
</style>
