import { computed, ref } from 'vue';
import { supabase } from './supabase';
import { publicUrl } from './storage';
import type { AppSettings } from '@/types';

/**
 * Getsuyoubi branding: company name, logos, colours (dashboard → Settings, table app_settings).
 * Readable before signing in, so the login page is branded too. The last known settings are
 * cached in localStorage so the right logo shows straight away on the next visit.
 */
const CACHE_KEY = 'getsuyoubi.branding';
export const PLATFORM_NAME = 'Getsuyoubi';

export const DEFAULTS: Omit<AppSettings, 'id' | 'updated_at'> = {
  company_name: PLATFORM_NAME,
  logo_path: null,
  logo_dark_path: null,
  icon_path: null,
  primary_color: null,
  accent_color: null,
  intro_logo_width: 280,
  login_logo_width: 240,
  header_logo_height: 40,
};

function readCache(): AppSettings | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    return raw ? (JSON.parse(raw) as AppSettings) : null;
  } catch {
    return null;
  }
}

const cached = readCache();
export const branding = ref<AppSettings | null>(cached);
/** True once we know the settings (from the cache or the database), so nothing flashes. */
export const brandingReady = ref(Boolean(cached));

export const companyName = computed(() => branding.value?.company_name || DEFAULTS.company_name);
export const logoUrl = computed(() => (branding.value?.logo_path ? publicUrl(branding.value.logo_path) : null));
export const logoDarkUrl = computed(() => (branding.value?.logo_dark_path ? publicUrl(branding.value.logo_dark_path) : null));
export const iconUrl = computed(() => (branding.value?.icon_path ? publicUrl(branding.value.icon_path) : null));

export async function loadBranding(): Promise<void> {
  const { data, error } = await supabase.from('app_settings').select('*').eq('id', 1).maybeSingle();
  if (!error && data) setBranding(data as AppSettings);
  brandingReady.value = true;
}

/** Use new settings everywhere (after loading, or straight after saving in Settings). */
export function setBranding(settings: AppSettings): void {
  branding.value = settings;
  brandingReady.value = true;
  try { localStorage.setItem(CACHE_KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ }
  applyBranding();
}

// ── Colours ───────────────────────────────────────────────────────────

function rgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Black or white, whichever reads better on the colour (WCAG relative luminance). */
export function contrastColor(hex: string): '#000000' | '#ffffff' {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return lum > 0.179 ? '#000000' : '#ffffff';
}

function themeCss(s: AppSettings | null): string {
  const rules: string[] = [];
  if (s?.primary_color) {
    rules.push(`--ink: ${s.primary_color}; --ink-contrast: ${contrastColor(s.primary_color)};`);
  }
  if (s?.accent_color) rules.push(`--tan: ${s.accent_color}; --tan-strong: ${s.accent_color};`);
  if (!rules.length) return '';
  const body = rules.join(' ');
  // Also in dark mode: the brand colour wins over the built-in light ink.
  return `:root { ${body} } @media (prefers-color-scheme: dark) { :root { ${body} } }`;
}

function setLink(rel: string, href: string): void {
  document.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`).forEach((l) => { l.href = href; l.removeAttribute('type'); });
}

/** Title, favicon and colours of the dashboard. */
export function applyBranding(): void {
  const s = branding.value;
  document.title = `${companyName.value} Dashboard`;

  let style = document.getElementById('brand-theme');
  if (!style) {
    style = document.createElement('style');
    style.id = 'brand-theme';
    document.head.appendChild(style);
  }
  style.textContent = themeCss(s);

  if (iconUrl.value) {
    setLink('icon', iconUrl.value);
    setLink('apple-touch-icon', iconUrl.value);
  }
}
