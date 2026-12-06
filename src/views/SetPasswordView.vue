<template>
  <div class="center">
    <div class="card card-body form box">
      <div class="brand">
        <BrandLogo large />
      </div>

      <p v-if="checking" class="muted">Checking your link…</p>

      <template v-else-if="done">
        <h2>Password saved</h2>
        <p class="muted">You can now sign in to the {{ companyName }} app with your email address and new password.</p>
        <RouterLink v-if="isAdmin" to="/collections" class="btn btn-primary">Go to the dashboard</RouterLink>
      </template>

      <template v-else-if="!session">
        <h2>This link has expired</h2>
        <p class="muted">Links in invitation and reset emails can only be used once and expire after a while. Ask {{ companyName }} for a new one.</p>
      </template>

      <form v-else class="form" @submit.prevent="submit">
        <h2>Choose your password</h2>
        <p class="muted small">For {{ session.user.email }}</p>
        <label class="field">
          <span>New password</span>
          <input v-model="password" class="input" type="password" autocomplete="new-password" minlength="8" required />
          <span class="hint">At least 8 characters.</span>
        </label>
        <label class="field">
          <span>Repeat password</span>
          <input v-model="repeat" class="input" type="password" autocomplete="new-password" required />
        </label>

        <p v-if="error" class="alert alert-error">{{ error }}</p>

        <button class="btn btn-primary" type="submit" :disabled="saving">
          {{ saving ? 'Saving…' : 'Save password' }}
        </button>
      </form>
    </div>
  </div>
</template>

<script setup lang="ts">
import { companyName } from '@/lib/branding';
import BrandLogo from '@/components/BrandLogo.vue';
import { onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/lib/auth';
import { errorMessage } from '@/lib/format';

// Supabase signs the visitor in from the token in the email link before this page loads.
const { session, isAdmin, init, signOut } = useAuth();

const checking = ref(true);
const done = ref(false);
const password = ref('');
const repeat = ref('');
const saving = ref(false);
const error = ref('');

onMounted(async () => {
  await init();
  checking.value = false;
});

async function submit() {
  if (password.value !== repeat.value) {
    error.value = "The passwords don't match.";
    return;
  }
  saving.value = true;
  error.value = '';
  const { error: err } = await supabase.auth.updateUser({ password: password.value });
  saving.value = false;
  if (err) {
    error.value = errorMessage(err);
    return;
  }
  done.value = true;
  // Customers only use the app, so don't leave them signed in on this website.
  if (!isAdmin.value) await signOut();
}
</script>

<style scoped>
.center { min-height: 100vh; display: grid; place-items: center; padding: 16px; }
.box { width: min(400px, 100%); padding: 32px; }
.brand { text-align: center; margin-bottom: 8px; }
</style>
