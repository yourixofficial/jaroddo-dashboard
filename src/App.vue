<template>
  <div v-if="!isConfigured" class="page">
    <div class="card card-body">
      <h1>Supabase isn't connected yet</h1>
      <p class="muted">
        Copy <code>.env.example</code> to <code>.env</code>, fill in your Supabase URL and key, then
        restart <code>npm run dev</code>.
      </p>
    </div>
  </div>

  <RouterView v-else-if="route.meta.public" />

  <div v-else class="shell">
    <header class="topbar">
      <RouterLink to="/collections" class="home" aria-label="JaRoddo dashboard"><BrandLogo /></RouterLink>
      <nav>
        <RouterLink to="/collections">Collections</RouterLink>
        <RouterLink to="/updates">Updates</RouterLink>
        <RouterLink to="/stock">Stock</RouterLink>
        <RouterLink to="/orders">Orders</RouterLink>
        <RouterLink to="/users">Users</RouterLink>
      </nav>
      <div class="account">
        <span class="muted small email">{{ profile?.email }}</span>
        <button class="btn btn-sm" @click="handleSignOut">Sign out</button>
      </div>
    </header>
    <main>
      <RouterView />
    </main>
  </div>
</template>

<script setup lang="ts">
import { watch } from 'vue';
import { RouterLink, RouterView, useRoute, useRouter } from 'vue-router';
import { useAuth } from '@/lib/auth';
import { isConfigured } from '@/lib/supabase';
import BrandLogo from '@/components/BrandLogo.vue';

const route = useRoute();
const router = useRouter();
const { profile, isAdmin, signOut } = useAuth();

// Session expired or signed out in another tab → back to the login screen.
watch(isAdmin, (admin) => {
  if (!admin && !route.meta.public) router.replace({ name: 'login' });
});

async function handleSignOut() {
  await signOut();
}
</script>

<style scoped>
.topbar {
  position: sticky; top: 0; z-index: 10;
  display: flex; align-items: center; gap: 32px;
  padding: 0 24px; height: 60px;
  background: var(--surface); border-bottom: 1px solid var(--border);
}
.home { text-decoration: none; display: flex; }
nav { display: flex; gap: 4px; flex: 1; }
nav a {
  padding: 8px 12px; border-radius: 8px;
  color: var(--muted); text-decoration: none; font-weight: 500;
}
nav a:hover { color: var(--text); background: var(--surface-2); }
nav a.router-link-active { color: var(--text); background: var(--surface-2); }
.account { display: flex; align-items: center; gap: 12px; }

@media (max-width: 640px) {
  /* Brand + sign out on the first row, tabs on a second row. */
  .topbar { flex-wrap: wrap; justify-content: space-between; gap: 4px 12px; height: auto; padding: 10px 16px 6px; }
  nav { order: 3; flex-basis: 100%; margin: 0 -8px; }
  nav a { padding: 6px 8px; font-size: 0.9rem; }
  .email { display: none; }
}
</style>
