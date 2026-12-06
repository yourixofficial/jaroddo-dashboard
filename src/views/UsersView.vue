<template>
  <div class="page">
    <header class="page-header">
      <div>
        <h1>Users</h1>
        <p class="muted">Customers sign in to the app with these accounts. Admins can also use this dashboard.</p>
      </div>
      <button class="btn btn-primary" @click="openCreate">+ New user</button>
    </header>

    <div v-if="notice" class="alert alert-success notice">
      <div v-if="notice.password">
        <strong>Account created.</strong> Share these login details with the customer:<br />
        Email: <code>{{ notice.email }}</code> · Password: <code>{{ notice.password }}</code>
      </div>
      <div v-else>
        <strong>Invitation sent</strong> to {{ notice.email }}. They choose their own password via the link in the email.
      </div>
      <div class="notice-actions">
        <button v-if="notice.password" class="btn btn-sm" @click="copyNotice">{{ copied ? 'Copied' : 'Copy' }}</button>
        <button class="btn btn-sm btn-ghost" @click="notice = null">Dismiss</button>
      </div>
    </div>

    <p v-if="error" class="alert alert-error">{{ error }}</p>
    <p v-else-if="loading" class="muted">Loading…</p>

    <section v-if="!loading && pending.length" class="section pending">
      <div class="section-header">
        <div>
          <h2>Waiting for approval <span class="badge badge-pending">{{ pending.length }}</span></h2>
          <p class="muted small">
            These customers created an account in the app. They can sign in and order once you approve them.
          </p>
        </div>
      </div>
      <div class="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Signed up</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="u in pending" :key="u.id">
              <td>{{ u.full_name || '—' }}</td>
              <td>{{ u.email || '—' }}</td>
              <td class="muted">{{ formatDate(u.created_at) }}</td>
              <td class="actions">
                <button class="btn btn-sm btn-primary" :disabled="busyId === u.id" @click="approve(u)">Approve</button>
                <button class="btn btn-sm btn-danger" :disabled="busyId === u.id" @click="reject(u)">Reject</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <div v-if="!loading && !error" class="card table-wrap">
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Email</th>
            <th>Role</th>
            <th>Status</th>
            <th>Created</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="u in approvedUsers" :key="u.id" :class="{ inactive: !u.active }">
            <td>{{ u.full_name || '—' }}</td>
            <td>{{ u.email || '—' }}</td>
            <td>
              <span class="badge" :class="{ 'badge-admin': u.role === 'admin' }">{{ u.role === 'admin' ? 'Admin' : 'Customer' }}</span>
            </td>
            <td>
              <span class="badge" :class="{ 'badge-live': u.active }">{{ u.active ? 'Active' : 'Blocked' }}</span>
            </td>
            <td class="muted">{{ formatDate(u.created_at) }}</td>
            <td class="actions">
              <button class="btn btn-sm" @click="openEdit(u)">Edit</button>
              <button v-if="u.id !== profile?.id" class="btn btn-sm btn-danger" @click="remove(u)">Delete</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <BaseDialog :open="dialog !== null" :title="dialog === 'create' ? 'New user' : 'Edit user'" @close="dialog = null">
      <form class="form" @submit.prevent="submit">
        <label class="field">
          <span>Name</span>
          <input v-model.trim="form.full_name" class="input" placeholder="Jane Doe" />
        </label>
        <label class="field">
          <span>Email</span>
          <input v-model.trim="form.email" class="input" type="email" required :disabled="dialog === 'edit'" />
        </label>

        <fieldset v-if="dialog === 'create'" class="field method">
          <span>How do they get their password?</span>
          <label class="check">
            <input v-model="form.method" type="radio" value="password" />
            <span>I set a password and share it myself</span>
          </label>
          <label class="check">
            <input v-model="form.method" type="radio" value="invite" />
            <span>Email an invitation — they choose their own</span>
          </label>
        </fieldset>

        <label v-if="dialog === 'edit' || form.method === 'password'" class="field">
          <span>{{ dialog === 'create' ? 'Password' : 'New password' }}</span>
          <div class="password">
            <input
              v-model="form.password"
              class="input"
              type="text"
              autocomplete="new-password"
              minlength="8"
              :required="dialog === 'create'"
              :placeholder="dialog === 'edit' ? 'Leave empty to keep the current password' : ''"
            />
            <button type="button" class="btn" @click="form.password = generatePassword()">Generate</button>
          </div>
          <span class="hint">At least 8 characters.</span>
        </label>

        <label class="field">
          <span>Role</span>
          <select v-model="form.role" class="input" :disabled="editingSelf">
            <option value="customer">Customer — app access only</option>
            <option value="admin">Admin — app + this dashboard</option>
          </select>
        </label>

        <label v-if="dialog === 'edit'" class="check">
          <input v-model="form.active" type="checkbox" :disabled="editingSelf" />
          <span>Active — can sign in</span>
        </label>

        <p v-if="formError" class="alert alert-error">{{ formError }}</p>

        <div class="form-actions">
          <button type="button" class="btn" @click="dialog = null">Cancel</button>
          <button type="submit" class="btn btn-primary" :disabled="saving">
            {{ saving ? 'Saving…' : submitLabel }}
          </button>
        </div>
      </form>
    </BaseDialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import BaseDialog from '@/components/BaseDialog.vue';
import { supabase } from '@/lib/supabase';
import { adminUsers } from '@/lib/adminUsers';
import { useAuth } from '@/lib/auth';
import { errorMessage, formatDate } from '@/lib/format';
import { refreshPendingCount } from '@/lib/pendingUsers';
import type { Profile, Role } from '@/types';

const { profile } = useAuth();

const users = ref<Profile[]>([]);
const loading = ref(true);
const error = ref('');
const busyId = ref<string | null>(null);

// Sign-ups from the app wait in their own list until approved. (`approved` is missing
// only if setup.sql hasn't been re-run yet; treat those accounts as approved.)
const pending = computed(() => users.value.filter((u) => u.approved === false));
const approvedUsers = computed(() => users.value.filter((u) => u.approved !== false));

const dialog = ref<'create' | 'edit' | null>(null);
const editingId = ref<string | null>(null);
const form = reactive({
  full_name: '',
  email: '',
  password: '',
  role: 'customer' as Role,
  active: true,
  method: 'password' as 'password' | 'invite',
});
const saving = ref(false);
const formError = ref('');

const notice = ref<{ email: string; password?: string } | null>(null);
const copied = ref(false);

const editingSelf = computed(() => dialog.value === 'edit' && editingId.value === profile.value?.id);
const submitLabel = computed(() => {
  if (dialog.value === 'edit') return 'Save changes';
  return form.method === 'invite' ? 'Send invitation' : 'Create user';
});

async function load() {
  const { data, error: err } = await supabase.from('profiles').select('*').order('created_at', { ascending: false });
  if (err) error.value = errorMessage(err);
  else users.value = data as Profile[];
  loading.value = false;
  refreshPendingCount();
}

async function approve(user: Profile) {
  busyId.value = user.id;
  try {
    // Activating a pending account approves it (see the admin-users function).
    await adminUsers({ action: 'update', id: user.id, active: true });
    await load();
  } catch (err) {
    alert(errorMessage(err));
  } finally {
    busyId.value = null;
  }
}

async function reject(user: Profile) {
  if (!confirm(`Reject ${user.email ?? 'this sign-up'}? The account will be deleted.`)) return;
  busyId.value = user.id;
  try {
    await adminUsers({ action: 'delete', id: user.id });
    await load();
  } catch (err) {
    alert(errorMessage(err));
  } finally {
    busyId.value = null;
  }
}

onMounted(load);

function generatePassword(): string {
  // Unambiguous characters only, so it's easy to read out or type on a phone.
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint32Array(12));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

function openCreate() {
  Object.assign(form, { full_name: '', email: '', password: generatePassword(), role: 'customer', active: true, method: 'password' });
  editingId.value = null;
  formError.value = '';
  dialog.value = 'create';
}

function openEdit(user: Profile) {
  Object.assign(form, { full_name: user.full_name ?? '', email: user.email ?? '', password: '', role: user.role, active: user.active });
  editingId.value = user.id;
  formError.value = '';
  dialog.value = 'edit';
}

async function submit() {
  saving.value = true;
  formError.value = '';
  try {
    if (dialog.value === 'create') {
      const password = form.method === 'password' ? form.password : undefined;
      await adminUsers({ action: 'create', email: form.email, full_name: form.full_name, role: form.role, password });
      notice.value = { email: form.email, password };
      copied.value = false;
    } else if (editingId.value) {
      await adminUsers({
        action: 'update',
        id: editingId.value,
        full_name: form.full_name,
        role: form.role,
        active: form.active,
        ...(form.password ? { password: form.password } : {}),
      });
    }
    dialog.value = null;
    await load();
  } catch (err) {
    formError.value = errorMessage(err);
  } finally {
    saving.value = false;
  }
}

async function remove(user: Profile) {
  if (!confirm(`Delete ${user.email ?? 'this user'}? They will no longer be able to sign in.`)) return;
  try {
    await adminUsers({ action: 'delete', id: user.id });
    users.value = users.value.filter((u) => u.id !== user.id);
    refreshPendingCount();
  } catch (err) {
    alert(errorMessage(err));
  }
}

async function copyNotice() {
  if (!notice.value?.password) return;
  await navigator.clipboard.writeText(`Email: ${notice.value.email}\nPassword: ${notice.value.password}`);
  copied.value = true;
}
</script>

<style scoped>
.notice { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 20px; }
.notice-actions { display: flex; gap: 6px; }
.password { display: flex; gap: 8px; }
.method { border: 0; padding: 0; margin: 0; gap: 8px; }
tr.inactive td:not(.actions) { opacity: 0.55; }
code { font-size: 0.9em; }
.section.pending { margin-top: 0; margin-bottom: 28px; }
.pending h2 { display: flex; align-items: center; gap: 8px; }
</style>
