// =====================================================================
// DayClose settings — fill these two values from
// Supabase → Project Settings → API  (Project URL and "anon public" key)
// The anon key is safe to put here; data is protected by the database rules.
// NEVER put the "service_role" key in this file.
// =====================================================================
export const CONFIG = {
  SUPABASE_URL: 'https://yrqvvtnrxecrogtadbqw.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_1_5qjneo3xkUjGJ95CsjUw_l8ZwQUzq',

  // Staff log in with a short ID like "camp1"; the app turns it into camp1@<LOGIN_DOMAIN>
  LOGIN_DOMAIN: 'dayclose.app',

  APP_NAME: 'DayClose',

  // Bill photo reading (needs the read-bill function + Gemini key). false = hide the camera button.
  BILL_SCAN: false,

  // Restokk (ordering app) — to read Store prices for stock valuation. Publishable key is safe here.
  RESTOKK_URL: 'https://apzbjbkgjkmajbnhsxtj.supabase.co',
  RESTOKK_KEY: 'sb_publishable_m5ZEf_5uO4jXj6a-fWB2Jw_KuT0pG4X',
  TIMEZONE: 'Asia/Kolkata',
};
