import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
// Supabase's newer dashboards hand out a "publishable key" (sb_publishable_...);
// older ones an "anon" key (eyJ...). Either works here -- accept both names.
const anonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

const looksReal = (v) => Boolean(v) && !/PASTE|XXXX|YOUR-PROJECT-REF/i.test(v)
export const supabaseConfigured = looksReal(url) && looksReal(anonKey)

if (!supabaseConfigured) {
  // eslint-disable-next-line no-console
  console.error(
    'Supabase env vars are missing or still placeholders. Edit .env.local with your ' +
      'real VITE_SUPABASE_URL and key (VITE_SUPABASE_ANON_KEY or VITE_SUPABASE_PUBLISHABLE_KEY), ' +
      'then restart `npm run dev`.'
  )
}

export const supabase = createClient(url || 'https://placeholder.supabase.co', anonKey || 'placeholder', {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true
  }
})
