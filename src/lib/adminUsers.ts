import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Role } from '@/types';

type AdminUsersRequest =
  /** Without a password, Supabase emails an invitation link instead. */
  | { action: 'create'; email: string; full_name: string; role: Role; password?: string }
  | { action: 'update'; id: string; full_name?: string; role?: Role; active?: boolean; password?: string }
  | { action: 'delete'; id: string };

/** Calls the admin-users Edge Function (see supabase/functions/admin-users). */
export async function adminUsers(body: AdminUsersRequest): Promise<void> {
  const { error } = await supabase.functions.invoke('admin-users', { body });
  if (!error) return;

  if (error instanceof FunctionsHttpError) {
    const payload = await error.context.json().catch(() => null);
    throw new Error(payload?.error ?? error.message);
  }
  if (error instanceof FunctionsFetchError) {
    throw new Error('Could not reach the admin-users function. Has it been deployed in Supabase?');
  }
  throw error;
}
