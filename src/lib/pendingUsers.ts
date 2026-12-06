import { ref } from 'vue';
import { supabase } from './supabase';

/** Accounts created in the app that wait for an admin to approve them (badge on the Users tab). */
export const pendingCount = ref(0);

export async function refreshPendingCount(): Promise<void> {
  const { count, error } = await supabase
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('approved', false);
  if (!error) pendingCount.value = count ?? 0;
}
