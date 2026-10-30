import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL;
const key = import.meta.env.VITE_SUPABASE_KEY;

export const isConfigured = Boolean(url && key);

// A placeholder client keeps imports working when .env is missing;
// App.vue shows a setup message instead of the dashboard in that case.
export const supabase = createClient(url || 'http://localhost', key || 'missing-key');
