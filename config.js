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
  BILL_SCAN: true,

  // Alerts when the app is closed (public part of the push key; safe to share)
  PUSH_PUBLIC_KEY: 'BAUFZxtUsS7ua9_w5BqbSk0hmy-Au9-X4SA30kyf2d5xR87Bo4JYkiBvW8BaFvn9Xr_Unuu7oJAX7teoujX1f48',

  // Restokk (ordering app) — to read Store prices for stock valuation. Publishable key is safe here.
  RESTOKK_URL: 'https://apzbjbkgjkmajbnhsxtj.supabase.co',
  RESTOKK_KEY: 'sb_publishable_m5ZEf_5uO4jXj6a-fWB2Jw_KuT0pG4X',
  TIMEZONE: 'Asia/Kolkata',
};
