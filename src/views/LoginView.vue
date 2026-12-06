<template>
  <div class="login">
    <form class="card card-body form" @submit.prevent="submit">
      <div class="brand">
        <BrandLogo large />
        <p class="muted small">Dashboard</p>
      </div>

      <label class="field">
        <span>Email</span>
        <input v-model.trim="email" class="input" type="email" autocomplete="username" required />
      </label>
      <label class="field">
        <span>Password</span>
        <input v-model="password" class="input" type="password" autocomplete="current-password" required />
      </label>

      <p v-if="error" class="alert alert-error">{{ error }}</p>
      <p v-if="resetSent" class="alert alert-success">If that account exists, a reset link is on its way.</p>

      <button class="btn btn-primary" type="submit" :disabled="loading">
        {{ loading ? 'Signing in…' : 'Sign in' }}
      </button>
      <button class="btn btn-ghost btn-sm" type="button" :disabled="loading" @click="forgot">Forgot password?</button>
    </form>
    <p class="powered muted small">Powered by {{ PLATFORM_NAME }}</p>
  </div>
</template>

<script setup lang="ts">
import BrandLogo from '@/components/BrandLogo.vue';
import { PLATFORM_NAME } from '@/lib/branding';
import { ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/format';

const route = useRoute();
const router = useRouter();
const { signIn, sendPasswordReset } = useAuth();

const email = ref('');
const password = ref('');
const loading = ref(false);
const error = ref('');
const resetSent = ref(false);

async function submit() {
  loading.value = true;
  error.value = '';
  resetSent.value = false;
  try {
    await signIn(email.value, password.value);
    const redirect = typeof route.query.redirect === 'string' ? route.query.redirect : '/collections';
    router.replace(redirect);
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}

async function forgot() {
  error.value = '';
  resetSent.value = false;
  if (!email.value) {
    error.value = 'Enter your email address first.';
    return;
  }
  loading.value = true;
  try {
    await sendPasswordReset(email.value);
    resetSent.value = true;
  } catch (err) {
    error.value = errorMessage(err);
  } finally {
    loading.value = false;
  }
}
</script>

<style scoped>
.login { min-height: 100vh; display: grid; place-items: center; align-content: center; gap: 16px; padding: 16px; }
.powered { margin: 0; letter-spacing: 0.04em; }
form { width: min(380px, 100%); padding: 32px; }
.brand { text-align: center; margin-bottom: 8px; }
.brand p { margin: 4px 0 0; letter-spacing: 0.1em; text-transform: uppercase; }
</style>
