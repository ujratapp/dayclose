// =====================================================================
// DayClose · dwell-sales
// Asks the Dwell POS sales API (QSR's billing software) for one day's sales
// and returns the total of all Dwell counters (both counters are QSR):
//   { date, total, bills, counters: [{ name, total, bills }] }
// Only logged-in owner / manager can call it. The Dwell key stays here on the
// server and never goes to the phones.
//
// Secret needed (Supabase → Edge Functions → Secrets):
//   DWELL_API_KEY   – the key from the Dwell developer
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const DWELL_URL = 'https://rwqqcwdbrqiyjlokayky.supabase.co/functions/v1/sales-api';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    // 1. Who is calling? (owner / manager only)
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Please log in again' }, 401);
    const apiKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || req.headers.get('apikey') || '';
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, apiKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return json({ error: 'Please log in again' }, 401);
    const { data: prof } = await sb.from('profiles').select('role').eq('user_id', user.id).maybeSingle();
    if (!prof || !['owner', 'manager'].includes(prof.role)) return json({ error: 'Not allowed' }, 403);

    // 2. Which day?
    const body = await req.json().catch(() => ({}));
    const date = String(body.date || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return json({ error: 'Date missing' }, 400);

    const key = Deno.env.get('DWELL_API_KEY');
    if (!key) return json({ error: 'Dwell not set up (DWELL_API_KEY missing in Supabase secrets)' }, 500);

    // 3. Ask Dwell
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25_000);
    let r: Response;
    try {
      r = await fetch(`${DWELL_URL}?date=${date}`, { headers: { 'x-api-key': key }, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
    const text = await r.text();
    if (!r.ok) return json({ error: `Dwell answered ${r.status}: ${text.slice(0, 200)}` }, 502);
    const d = JSON.parse(text);
    const counters = (Array.isArray(d.outlets) ? d.outlets : []).map((o: Record<string, unknown>) => ({
      name: String(o.outlet_name ?? ''),
      total: Number(o.total_sales ?? 0),
      bills: Number(o.invoice_count ?? 0),
    }));
    const total = counters.length ? counters.reduce((a: number, c: { total: number }) => a + c.total, 0) : Number(d.total_sales ?? 0);
    const bills = counters.length ? counters.reduce((a: number, c: { bills: number }) => a + c.bills, 0) : Number(d.total_invoice_count ?? 0);
    return json({ date: d.business_date ?? date, total: Math.round(total * 100) / 100, bills, counters });
  } catch (e) {
    return json({ error: `Could not read Dwell: ${e instanceof Error ? e.message : e}` }, 500);
  }
});
