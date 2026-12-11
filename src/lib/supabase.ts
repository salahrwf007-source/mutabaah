import { createClient } from '@supabase/supabase-js';

export const SUPABASE_PROJECT_URL = (
  import.meta.env.VITE_SUPABASE_URL || 'https://pquntaraoocajpjrjgbb.supabase.co'
).trim();

export const SUPABASE_PUBLISHABLE_KEY = (
  import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_FXKM5uWfU_7T82SXouRG1w_LsBeEoQ7'
).trim();

export const isSupabaseConfigured = Boolean(SUPABASE_PROJECT_URL && SUPABASE_PUBLISHABLE_KEY);

export const supabaseClient = isSupabaseConfigured
  ? createClient(SUPABASE_PROJECT_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        persistSession: false,
        autoRefreshToken: false,
      },
    })
  : null;
