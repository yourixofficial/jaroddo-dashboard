import { computed, ref } from 'vue';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Profile } from '@/types';

// Module-level state — shared across every component that imports this file.
const session = ref<Session | null>(null);
const profile = ref<Profile | null>(null);
let initPromise: Promise<void> | null = null;

async function loadProfile(): Promise<void> {
  const userId = session.value?.user.id;
  if (!userId) {
    profile.value = null;
    return;
  }
  const { data } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  profile.value = data as Profile | null;
}

/** Restore the saved session once on start. Safe to call repeatedly. */
function init(): Promise<void> {
  initPromise ??= (async () => {
    const { data } = await supabase.auth.getSession();
    session.value = data.session;
    await loadProfile();

    // Don't call other supabase methods inside this callback — it can deadlock the client.
    supabase.auth.onAuthStateChange((_event, next) => {
      session.value = next;
      if (!next) profile.value = null;
    });
  })();
  return initPromise;
}

async function signIn(email: string, password: string): Promise<void> {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message);

  session.value = data.session;
  await loadProfile();
  if (profile.value?.role !== 'admin' || !profile.value.active) {
    await signOut();
    throw new Error('This account has no access to the dashboard.');
  }
}

/** Emails a link to /set-password. Uses the same email setup as invitations. */
async function sendPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/set-password`,
  });
  if (error) throw error;
}

async function signOut(): Promise<void> {
  await supabase.auth.signOut();
  session.value = null;
  profile.value = null;
}

export function useAuth() {
  return {
    session,
    profile,
    isAdmin: computed(() => session.value !== null && profile.value?.role === 'admin' && profile.value.active),
    init,
    signIn,
    signOut,
    sendPasswordReset,
    loadProfile,
  };
}
