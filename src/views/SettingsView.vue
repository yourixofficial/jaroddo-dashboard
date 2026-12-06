<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>Settings</h1>
        <p class="muted">Your company name, logos, colours and payments — for the app and this dashboard.</p>
      </div>
    </header>

    <p v-if="loadError" class="alert alert-error">{{ loadError }}</p>
    <p v-else-if="!form" class="muted">Loading…</p>

    <template v-else>
      <!-- ── Company & branding ─────────────────────────────── -->
      <form class="stack" @submit.prevent="saveBranding">
        <section class="card card-body form">
          <h2>Company</h2>
          <label class="field name">
            <span>Company name</span>
            <input v-model="form.company_name" class="input" maxlength="60" required />
            <span class="hint">Shown in the app (login, texts, payment descriptions) and in this dashboard.</span>
          </label>
        </section>

        <section class="card card-body form">
          <div>
            <h2>Logos</h2>
            <p class="muted small">PNG with a transparent background or SVG works best. Max 5 MB each.</p>
          </div>
          <div class="logos">
            <div class="field">
              <span>Logo</span>
              <ImageUpload
                v-model="form.logo_path" folder="branding" aspect="16 / 9" fit="contain" :accept="LOGO_TYPES"
                @uploading="uploading = $event"
              />
              <span class="hint">Intro animation, login screens and the top of this dashboard. Empty = the built-in logo.</span>
            </div>
            <div class="field">
              <span>Logo for dark mode <em class="muted">(optional)</em></span>
              <ImageUpload
                v-model="form.logo_dark_path" folder="branding" aspect="16 / 9" fit="contain" :accept="LOGO_TYPES"
                preview-bg="#121110" @uploading="uploading = $event"
              />
              <span class="hint">A light version, for phones and computers in dark mode.</span>
            </div>
            <div class="field">
              <span>App icon &amp; favicon</span>
              <ImageUpload
                v-model="form.icon_path" folder="branding" aspect="1 / 1" fit="contain" :accept="ICON_TYPES"
                @uploading="uploading = $event"
              />
              <span class="hint">Square, at least 1024 × 1024 px. Browser tab icon right away; the icon on phones changes with the next app update (see below).</span>
            </div>
          </div>
        </section>

        <section class="card card-body form">
          <div>
            <h2>Logo sizes</h2>
            <p class="muted small">Previews at half size for the phone screens, real size for the dashboard bar.</p>
          </div>

          <div class="sizes">
            <div class="size">
              <label class="field">
                <span>Intro animation — {{ form.intro_logo_width }} px wide</span>
                <input v-model.number="form.intro_logo_width" type="range" min="80" max="600" step="10" />
              </label>
              <div class="phone intro-phone" @click="replay">
                <div :key="introKey" class="intro-logo" :style="{ width: `min(${form.intro_logo_width / 2}px, 86%)` }">
                  <BrandLogo :width="form.intro_logo_width / 2" :logo-path="form.logo_path" :logo-dark-path="null" />
                </div>
                <span class="replay small">Click to replay</span>
              </div>
            </div>

            <div class="size">
              <label class="field">
                <span>Login screens — {{ form.login_logo_width }} px wide</span>
                <input v-model.number="form.login_logo_width" type="range" min="80" max="480" step="10" />
              </label>
              <div class="phone login-phone">
                <div class="login-logo" :style="{ width: `min(${form.login_logo_width / 2}px, 80%)` }">
                  <BrandLogo :width="form.login_logo_width / 2" :logo-path="form.logo_path" :logo-dark-path="form.logo_dark_path" />
                </div>
                <div class="fake-input" /><div class="fake-input" />
                <div class="fake-btn" />
              </div>
            </div>

            <div class="size">
              <label class="field">
                <span>Dashboard top bar — {{ form.header_logo_height }} px high</span>
                <input v-model.number="form.header_logo_height" type="range" min="20" max="80" step="2" />
              </label>
              <div class="bar-preview">
                <BrandLogo :height="form.header_logo_height" :logo-path="form.logo_path" :logo-dark-path="form.logo_dark_path" />
                <span class="muted small">Collections · Updates · Stock …</span>
              </div>
            </div>
          </div>
        </section>

        <section class="card card-body form">
          <div>
            <h2>Theme colours</h2>
            <p class="muted small">Leave on “default” to keep the built-in colours.</p>
          </div>
          <div class="form-row">
            <div v-for="c in COLOR_FIELDS" :key="c.key" class="field">
              <span>{{ c.label }}</span>
              <div class="color">
                <input
                  type="color" :value="form[c.key] ?? c.fallback" :aria-label="c.label"
                  @input="form[c.key] = ($event.target as HTMLInputElement).value"
                />
                <input
                  class="input mono" :value="form[c.key] ?? ''" placeholder="default" maxlength="7"
                  @change="setHex(c.key, ($event.target as HTMLInputElement).value)"
                />
                <button v-if="form[c.key]" type="button" class="btn btn-sm btn-ghost" @click="form[c.key] = null">Default</button>
              </div>
              <span class="hint">{{ c.hint }}</span>
            </div>
          </div>
          <div class="swatches">
            <span class="swatch-btn" :style="primaryStyle">Primary button</span>
            <span class="swatch-accent" :style="{ background: form.accent_color ?? COLOR_FIELDS[1].fallback }">Accent</span>
          </div>
        </section>

        <p v-if="brandingError" class="alert alert-error">{{ brandingError }}</p>
        <p v-if="brandingSaved" class="alert alert-success">Saved. The app picks this up the next time it starts.</p>
        <div class="form-actions">
          <button class="btn btn-primary" :disabled="savingBranding || uploading">
            {{ uploading ? 'Uploading…' : savingBranding ? 'Saving…' : 'Save company & branding' }}
          </button>
        </div>
      </form>

      <!-- ── Payments ───────────────────────────────────────── -->
      <form v-if="pay" class="card card-body form section" autocomplete="off" @submit.prevent="savePayments">
        <div>
          <h2>Payments</h2>
          <p class="muted small">
            Customers pay in the app through your own Stripe or Mollie account. Secret keys are stored safely on the
            server: after saving, you only see the first and last characters.
          </p>
        </div>

        <div class="providers" role="radiogroup" aria-label="Payment provider">
          <label v-for="p in PROVIDERS" :key="p.value" class="provider" :class="{ active: payForm.provider === p.value }">
            <input v-model="payForm.provider" type="radio" name="provider" :value="p.value" />
            <strong>{{ p.label }}</strong>
            <span class="muted small">{{ p.hint }}</span>
            <span class="badge" :class="ready(p.value) ? 'badge-live' : ''">{{ ready(p.value) ? modeOf(p.value) : 'Not set up' }}</span>
          </label>
        </div>

        <template v-if="payForm.provider === 'stripe'">
          <label class="field">
            <span>Publishable key</span>
            <input v-model.trim="payForm.stripe_publishable_key" class="input mono" placeholder="pk_live_…" spellcheck="false" />
            <span class="hint">Stripe → Developers → API keys. Optional for now: the app uses Stripe's hosted checkout page.</span>
          </label>
          <SecretField
            v-model="payForm.stripe_secret_key" label="Secret key" placeholder="sk_live_…"
            :current="pay.stripe_secret_key" :cleared="cleared.stripe_secret_key"
            hint="Stripe → Developers → API keys → Secret key (sk_test_… while testing)."
            @clear="cleared.stripe_secret_key = !cleared.stripe_secret_key"
          />
          <SecretField
            v-model="payForm.stripe_webhook_secret" label="Webhook signing secret" placeholder="whsec_…"
            :current="pay.stripe_webhook_secret" :cleared="cleared.stripe_webhook_secret"
            hint="Shown after adding the webhook below in Stripe → Developers → Webhooks."
            @clear="cleared.stripe_webhook_secret = !cleared.stripe_webhook_secret"
          />
          <div class="howto">
            <strong>Stripe webhook</strong> — add an endpoint in Stripe → Developers → Webhooks:
            <div class="copy">
              <code>{{ webhookUrl('stripe-webhook') }}</code>
              <button type="button" class="btn btn-sm" @click="copy(webhookUrl('stripe-webhook'))">{{ copied === 'stripe' ? 'Copied' : 'Copy' }}</button>
            </div>
            Events: <code>checkout.session.completed</code>, <code>checkout.session.async_payment_succeeded</code>,
            <code>checkout.session.async_payment_failed</code>, <code>checkout.session.expired</code>.
          </div>
        </template>

        <template v-else>
          <SecretField
            v-model="payForm.mollie_api_key" label="API key" placeholder="live_…"
            :current="pay.mollie_api_key" :cleared="cleared.mollie_api_key"
            hint="Mollie → Developers → API keys (test_… while testing, live_… for real payments)."
            @clear="cleared.mollie_api_key = !cleared.mollie_api_key"
          />
          <div class="howto">
            <strong>Mollie webhook</strong> — nothing to set up: every payment tells Mollie to report back to
            <code>{{ webhookUrl('mollie-webhook') }}</code>.
            Choose the payment methods (iDEAL, cards, Bancontact, …) in your Mollie dashboard.
          </div>
        </template>

        <p v-if="payError" class="alert alert-error">{{ payError }}</p>
        <p v-if="paySaved" class="alert alert-success">Saved. New orders use these settings straight away.</p>
        <div class="form-actions">
          <button class="btn btn-primary" :disabled="savingPay">{{ savingPay ? 'Saving…' : 'Save payment settings' }}</button>
        </div>
      </form>

      <!-- ── App icon on phones ─────────────────────────────── -->
      <section class="card card-body section howto-card">
        <h2>App icon on phones</h2>
        <p class="muted small">
          Name, logos and colours above reach the app as soon as it restarts. The icon on the home screen and the
          native start screen are part of the installed app, so they change with the next app update: in the app
          project run <code>npm run brand</code>, then build and publish the app as usual.
        </p>
      </section>
    </template>
  </div>
</template>

<script setup lang="ts">
import { computed, defineComponent, h, onMounted, reactive, ref, watch, type PropType } from 'vue';
import BrandLogo from '@/components/BrandLogo.vue';
import ImageUpload from '@/components/ImageUpload.vue';
import { supabase } from '@/lib/supabase';
import { removeImages } from '@/lib/storage';
import { errorMessage } from '@/lib/format';
import { contrastColor, setBranding } from '@/lib/branding';
import type { AppSettings, PaymentSettingsStatus } from '@/types';

const LOGO_TYPES = 'image/png,image/svg+xml,image/webp,image/jpeg';
const ICON_TYPES = 'image/png,image/jpeg,image/webp';
const HEX = /^#[0-9a-f]{6}$/i;

type ColorKey = 'primary_color' | 'accent_color';
const COLOR_FIELDS: { key: ColorKey; label: string; hint: string; fallback: string }[] = [
  { key: 'primary_color', label: 'Primary colour', hint: 'Buttons, links and highlights.', fallback: '#1a1a1a' },
  { key: 'accent_color', label: 'Accent colour', hint: 'Small accents: counters, focus rings, badges.', fallback: '#b8925a' },
];

const PROVIDERS = [
  { value: 'stripe' as const, label: 'Stripe', hint: 'Cards, iDEAL, Bancontact, Apple Pay, …' },
  { value: 'mollie' as const, label: 'Mollie', hint: 'iDEAL, cards, Bancontact, PayPal, …' },
];

// ── Branding ────────────────────────────────────────────

const form = ref<AppSettings | null>(null);
let saved: AppSettings | null = null;
const loadError = ref('');
const uploading = ref(false);
const savingBranding = ref(false);
const brandingError = ref('');
const brandingSaved = ref(false);
const introKey = ref(0);

const primaryStyle = computed(() => {
  const bg = form.value?.primary_color ?? COLOR_FIELDS[0].fallback;
  return { background: bg, color: contrastColor(bg) };
});

function replay() { introKey.value++; }

function setHex(key: ColorKey, raw: string) {
  if (!form.value) return;
  const v = raw.trim();
  if (!v) { form.value[key] = null; return; }
  const hex = v.startsWith('#') ? v : `#${v}`;
  if (HEX.test(hex)) form.value[key] = hex.toLowerCase();
}

async function saveBranding() {
  const f = form.value;
  if (!f) return;
  brandingError.value = '';
  brandingSaved.value = false;
  const name = f.company_name.trim();
  if (!name) { brandingError.value = 'Enter the company name.'; return; }

  savingBranding.value = true;
  const { data, error } = await supabase.from('app_settings').update({
    company_name: name,
    logo_path: f.logo_path,
    logo_dark_path: f.logo_dark_path,
    icon_path: f.icon_path,
    primary_color: f.primary_color,
    accent_color: f.accent_color,
    intro_logo_width: f.intro_logo_width,
    login_logo_width: f.login_logo_width,
    header_logo_height: f.header_logo_height,
    updated_at: new Date().toISOString(),
  }).eq('id', 1).select().single();
  savingBranding.value = false;
  if (error) { brandingError.value = errorMessage(error); return; }

  // Clean up logos that were replaced or removed.
  const before = saved;
  const next = data as AppSettings;
  if (before) {
    const keep = new Set([next.logo_path, next.logo_dark_path, next.icon_path]);
    removeImages([before.logo_path, before.logo_dark_path, before.icon_path].filter((p) => p && !keep.has(p)));
  }
  saved = { ...next };
  form.value = { ...next };
  setBranding(next);
  brandingSaved.value = true;
}

// ── Payments ────────────────────────────────────────────

type SecretKey = 'stripe_secret_key' | 'stripe_webhook_secret' | 'mollie_api_key';
const pay = ref<PaymentSettingsStatus | null>(null);
const payForm = reactive({
  provider: 'stripe' as 'stripe' | 'mollie',
  stripe_publishable_key: '',
  stripe_secret_key: '',
  stripe_webhook_secret: '',
  mollie_api_key: '',
});
const cleared = reactive<Record<SecretKey, boolean>>({ stripe_secret_key: false, stripe_webhook_secret: false, mollie_api_key: false });
const savingPay = ref(false);
const payError = ref('');
const paySaved = ref(false);
const copied = ref('');

const PATTERNS: Record<SecretKey | 'stripe_publishable_key', [RegExp, string]> = {
  stripe_publishable_key: [/^pk_(test|live)_[A-Za-z0-9]+$/, 'The publishable key starts with pk_test_ or pk_live_.'],
  stripe_secret_key: [/^(sk|rk)_(test|live)_[A-Za-z0-9]+$/, 'The secret key starts with sk_test_ or sk_live_.'],
  stripe_webhook_secret: [/^whsec_[A-Za-z0-9+/=]+$/, 'The webhook signing secret starts with whsec_.'],
  mollie_api_key: [/^(test|live)_[A-Za-z0-9]+$/, 'The Mollie API key starts with test_ or live_.'],
};

function ready(provider: 'stripe' | 'mollie'): boolean {
  if (!pay.value) return false;
  return provider === 'stripe'
    ? Boolean(pay.value.stripe_secret_key && pay.value.stripe_webhook_secret)
    : Boolean(pay.value.mollie_api_key);
}

function modeOf(provider: 'stripe' | 'mollie'): string {
  const key = provider === 'stripe' ? pay.value?.stripe_secret_key : pay.value?.mollie_api_key;
  return key && /^(sk_|rk_)?test_/.test(key) ? 'Test mode' : 'Live';
}

function webhookUrl(fn: string): string {
  return `${import.meta.env.VITE_SUPABASE_URL?.replace(/\/+$/, '')}/functions/v1/${fn}`;
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    copied.value = 'stripe';
    setTimeout(() => { copied.value = ''; }, 1500);
  } catch { /* clipboard not available */ }
}

async function loadPayments() {
  const { data, error } = await supabase.rpc('payment_settings_status');
  if (error) { payError.value = errorMessage(error); return; }
  pay.value = data as PaymentSettingsStatus;
  payForm.provider = pay.value.provider;
  payForm.stripe_publishable_key = pay.value.stripe_publishable_key ?? '';
  payForm.stripe_secret_key = '';
  payForm.stripe_webhook_secret = '';
  payForm.mollie_api_key = '';
  cleared.stripe_secret_key = cleared.stripe_webhook_secret = cleared.mollie_api_key = false;
}

async function savePayments() {
  payError.value = '';
  paySaved.value = false;
  const changes: Record<string, string> = { provider: payForm.provider };

  if (payForm.stripe_publishable_key !== (pay.value?.stripe_publishable_key ?? '')) {
    changes.stripe_publishable_key = payForm.stripe_publishable_key;
  }
  for (const key of ['stripe_secret_key', 'stripe_webhook_secret', 'mollie_api_key'] as SecretKey[]) {
    if (payForm[key]) changes[key] = payForm[key].trim();
    else if (cleared[key]) changes[key] = '';
  }
  for (const [key, value] of Object.entries(changes)) {
    const rule = PATTERNS[key as keyof typeof PATTERNS];
    if (rule && value && !rule[0].test(value)) { payError.value = rule[1]; return; }
  }
  if (payForm.provider === 'stripe' && !pay.value?.stripe_secret_key && !changes.stripe_secret_key) {
    payError.value = 'Add the Stripe secret key, or choose Mollie.';
    return;
  }
  if (payForm.provider === 'mollie' && !pay.value?.mollie_api_key && !changes.mollie_api_key) {
    payError.value = 'Add the Mollie API key, or choose Stripe.';
    return;
  }

  savingPay.value = true;
  const { error } = await supabase.rpc('save_payment_settings', { p: changes });
  savingPay.value = false;
  if (error) { payError.value = errorMessage(error); return; }
  await loadPayments();
  paySaved.value = true;
}

// Saved/error messages disappear as soon as something changes again.
watch(form, () => { brandingSaved.value = false; }, { deep: true });
watch(payForm, () => { paySaved.value = false; });

onMounted(async () => {
  const { data, error } = await supabase.from('app_settings').select('*').eq('id', 1).maybeSingle();
  if (error || !data) {
    loadError.value = error ? errorMessage(error) : 'Settings not found. Run supabase/setup.sql again in the Supabase SQL editor.';
    return;
  }
  saved = { ...(data as AppSettings) };
  form.value = { ...(data as AppSettings) };
  await loadPayments();
});

/** Password-style field that shows the masked saved key, with a "Remove" toggle. */
const SecretField = defineComponent({
  props: {
    modelValue: { type: String, required: true },
    label: { type: String, required: true },
    placeholder: { type: String, default: '' },
    hint: { type: String, default: '' },
    current: { type: String as PropType<string | null>, default: null },
    cleared: { type: Boolean, default: false },
  },
  emits: ['update:modelValue', 'clear'],
  setup(props, { emit }) {
    return () => h('label', { class: 'field' }, [
      h('span', props.label),
      h('div', { class: 'secret' }, [
        h('input', {
          class: 'input mono',
          type: 'password',
          autocomplete: 'new-password',
          spellcheck: 'false',
          value: props.modelValue,
          disabled: props.cleared,
          placeholder: props.cleared
            ? 'Will be removed when you save'
            : props.current ? `Saved: ${props.current} — type to replace` : props.placeholder,
          onInput: (e: Event) => emit('update:modelValue', (e.target as HTMLInputElement).value),
        }),
        props.current
          ? h('button', { type: 'button', class: 'btn btn-sm btn-ghost', onClick: () => emit('clear') }, props.cleared ? 'Undo' : 'Remove')
          : null,
      ]),
      props.hint ? h('span', { class: 'hint' }, props.hint) : null,
    ]);
  },
});
</script>

<style scoped>
.stack { display: grid; gap: 20px; }
.name { max-width: 420px; }
.mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 0.85rem; }
em { font-style: normal; font-weight: 400; }

.logos { display: grid; gap: 20px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
.logos :deep(.preview) { max-width: 100%; padding: 8px; }

/* ── Size previews ── */
.sizes { display: grid; gap: 24px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); align-items: start; }
.size { display: grid; gap: 12px; }
input[type='range'] { width: 100%; accent-color: var(--ink); }
.phone {
  position: relative; width: 195px; height: 400px; margin: 0 auto; overflow: hidden;
  border: 6px solid var(--text); border-radius: 26px;
}
.intro-phone { display: grid; place-items: center; background: #fff; color: #231f20; cursor: pointer; }
.intro-logo { display: flex; justify-content: center; animation: intro 1.2s cubic-bezier(0.22, 1, 0.36, 1) both; }
.intro-logo :deep(.brand-logo) { color: #231f20; }
.replay { position: absolute; bottom: 10px; color: #8c877f; }
@keyframes intro {
  from { opacity: 0; transform: scale(0.85); filter: blur(4px); }
  to   { opacity: 1; transform: none; filter: none; }
}
.login-phone { display: flex; flex-direction: column; align-items: center; padding: 48px 14px 0; background: var(--bg); }
.login-logo { display: flex; justify-content: center; margin-bottom: 20px; }
.fake-input { width: 100%; height: 22px; margin-bottom: 6px; border-radius: 5px; background: var(--surface); border: 1px solid var(--border); }
.fake-btn { width: 100%; height: 22px; margin-top: 8px; border-radius: 5px; background: var(--ink); }
.bar-preview {
  display: flex; align-items: center; gap: 16px; padding: 10px 14px; min-height: 60px; overflow: hidden;
  border: 1px solid var(--border); border-radius: 8px; background: var(--surface);
}
.bar-preview > :deep(.brand-logo) { flex-shrink: 0; }

/* ── Colours ── */
.color { display: flex; align-items: center; gap: 8px; }
.color input[type='color'] {
  width: 44px; height: 40px; padding: 2px; flex-shrink: 0; cursor: pointer;
  border: 1px solid var(--border); border-radius: 8px; background: var(--surface);
}
.color .input { max-width: 130px; }
.swatches { display: flex; gap: 12px; align-items: center; }
.swatch-btn { padding: 8px 16px; border-radius: 8px; font-weight: 500; }
.swatch-accent { padding: 2px 10px; border-radius: 999px; color: #fff; font-size: 0.8rem; font-weight: 600; }

/* ── Payments ── */
.providers { display: grid; gap: 12px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); }
.provider {
  position: relative; display: grid; gap: 4px; padding: 14px 16px; cursor: pointer;
  border: 1px solid var(--border); border-radius: 10px;
}
.provider.active { border-color: var(--ink); box-shadow: 0 0 0 1px var(--ink); }
.provider input { position: absolute; opacity: 0; pointer-events: none; }
.provider .badge { justify-self: start; margin-top: 4px; }
:deep(.secret) { display: flex; gap: 8px; align-items: center; }
.howto { padding: 12px 14px; border-radius: 8px; background: var(--surface-2); font-size: 0.88rem; line-height: 1.7; }
.howto code, .howto-card code { font-size: 0.8rem; word-break: break-all; }
.copy { display: flex; align-items: center; gap: 8px; margin: 6px 0; }
.copy code { padding: 4px 8px; border-radius: 6px; background: var(--surface); }
.howto-card p { margin: 6px 0 0; }
</style>
