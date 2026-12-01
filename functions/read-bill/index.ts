// =====================================================================
// DayClose · read-bill
// Reads a bill/invoice photo with Google Gemini and returns:
//   - whether the photo is usable (and why not: blurry, cut off, ...)
//   - party, bill no, date, item lines (name, qty, unit, rate, amount), totals
// Only logged-in, approved DayClose users can call it.
//
// Secrets needed (Supabase → Edge Functions → Secrets):
//   GEMINI_API_KEY   – from https://aistudio.google.com/apikey
//   GEMINI_MODEL     – optional, default "gemini-flash-lite-latest" (fast; use "gemini-flash-latest" for harder bills)
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const PROMPT = `You read bills, invoices, challans and kachcha (handwritten) bills from Indian shops and suppliers.
Text may be English, Hindi or Marathi, printed or handwritten. Amounts are in Indian Rupees.

STEP 1 – Judge the photo. Set "usable" to false if ANY of these is true, and set "problem":
  "not_a_bill"  – the photo is not a bill/receipt/invoice
  "blurry"      – text is too blurred or shaky to read amounts reliably
  "dark"        – too dark or too much glare to read
  "cut_off"     – part of the bill (item lines or the total) is outside the photo
  "too_far"     – bill is too small in the photo to read
  "other"       – anything else that stops a reliable reading (explain in "problem_detail")
If the photo is readable, "usable" = true and "problem" = "none".

STEP 2 – If usable, read the bill exactly. Do NOT guess numbers you cannot see; use null.
  party_name: the seller/supplier name at the top (not the buyer)
  bill_no, bill_date (YYYY-MM-DD if a date is visible, else "")
  items: every item line with name (as written, translated to simple English if in Hindi/Marathi, keep brand),
         qty (number), unit (kg, g, pcs, dozen, ltr, box, pkt … or ""), rate (price per unit), amount (line total)
  subtotal, tax (total GST/tax), discount, total (the final amount payable)
  confidence: "high" if every number was clearly readable, "medium" if a few were hard, "low" otherwise
  notes: short remark if something looked odd (overwriting, corrections, missing total), else "".`;

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    usable: { type: 'BOOLEAN' },
    problem: { type: 'STRING', enum: ['none', 'not_a_bill', 'blurry', 'dark', 'cut_off', 'too_far', 'other'] },
    problem_detail: { type: 'STRING' },
    party_name: { type: 'STRING' },
    bill_no: { type: 'STRING' },
    bill_date: { type: 'STRING' },
    items: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
          qty: { type: 'NUMBER', nullable: true },
          unit: { type: 'STRING' },
          rate: { type: 'NUMBER', nullable: true },
          amount: { type: 'NUMBER', nullable: true },
        },
        required: ['name'],
      },
    },
    subtotal: { type: 'NUMBER', nullable: true },
    tax: { type: 'NUMBER', nullable: true },
    discount: { type: 'NUMBER', nullable: true },
    total: { type: 'NUMBER', nullable: true },
    confidence: { type: 'STRING', enum: ['high', 'medium', 'low'] },
    notes: { type: 'STRING' },
  },
  required: ['usable', 'problem', 'items', 'confidence'],
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  try {
    // 1. Who is calling?
    const token = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
    if (!token) return json({ error: 'Please log in again' }, 401);
    // Works with old (anon) and new (publishable) Supabase keys: falls back to the key the app sent
    const apiKey = Deno.env.get('SUPABASE_ANON_KEY') || Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || req.headers.get('apikey') || '';
    const sb = createClient(Deno.env.get('SUPABASE_URL')!, apiKey, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: { user } } = await sb.auth.getUser(token);
    if (!user) return json({ error: 'Please log in again' }, 401);
    const { data: prof } = await sb.from('profiles').select('role').eq('user_id', user.id).maybeSingle();
    if (!prof || prof.role === 'pending') return json({ error: 'Not allowed' }, 403);

    // 2. The photo
    // One photo ({image}) or several pages of the same bill ({images: [{image, mime}, ...]})
    const body = await req.json();
    const pages: { image: string; mime?: string }[] = Array.isArray(body.images) && body.images.length
      ? body.images : (body.image ? [{ image: body.image, mime: body.mime }] : []);
    if (!pages.length || pages.some((p) => !p?.image || typeof p.image !== 'string')) return json({ error: 'No photo received' }, 400);
    if (pages.length > 8) return json({ error: 'At most 8 pages per bill' }, 413);
    if (pages.reduce((a, p) => a + p.image.length, 0) > 12_000_000) return json({ error: 'Photos too large' }, 413);

    const key = Deno.env.get('GEMINI_API_KEY');
    if (!key) return json({ error: 'Bill reader not set up (GEMINI_API_KEY missing)' }, 500);
    const model = Deno.env.get('GEMINI_MODEL') || 'gemini-flash-lite-latest';

    // 3. Ask Gemini
    // Free Supabase plan stops a function after ~150 s, so give Gemini 60 s at most
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 60_000);
    let r: Response;
    try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      signal: ctrl.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [
          ...pages.map((p) => ({ inline_data: { mime_type: p.mime || 'image/jpeg', data: p.image } })),
          { text: pages.length > 1
            ? `These ${pages.length} photos are the pages of ONE bill, in order (page 1 first). Read all pages together as one bill: list the item lines from every page once (do not repeat lines that appear on two photos), and take the totals from the page that has them — usually the last page. Judge "usable" for the set: only false if a page needed for items or the total cannot be read.\n\n${PROMPT}`
            : PROMPT },
        ] }],
        // (no temperature: newer Gemini models reject sampling parameters)
        generationConfig: { response_mime_type: 'application/json', response_schema: SCHEMA },
      }),
    });
    } catch (e) {
      clearTimeout(timer);
      if ((e as Error)?.name === 'AbortError') return json({ error: 'Bill reader took too long. Try again, or take a closer photo of just the bill.' }, 504);
      throw e;
    }
    clearTimeout(timer);
    const g = await r.json();
    if (!r.ok) {
      const msg = g?.error?.message || `Gemini error ${r.status}`;
      return json({ error: r.status === 429 ? 'Bill reader is busy, try again in a minute' : msg }, 502);
    }
    const text = g?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || '').join('') || '';
    let bill;
    try { bill = JSON.parse(text); } catch { return json({ error: 'Could not read the bill, please retake' }, 502); }

    if (bill.problem === 'none') bill.problem = '';

    // 4. Check the arithmetic
    const items = Array.isArray(bill.items) ? bill.items.filter((i: { name?: string }) => i && i.name) : [];
    for (const it of items) {
      if ((it.amount == null || it.amount === 0) && it.qty != null && it.rate != null) it.amount = Math.round(it.qty * it.rate * 100) / 100;
    }
    const itemsTotal = Math.round(items.reduce((a: number, i: { amount?: number }) => a + (Number(i.amount) || 0), 0) * 100) / 100;
    const compareTo = bill.subtotal ?? bill.total;
    const expected = compareTo != null && bill.subtotal == null
      ? itemsTotal + (Number(bill.tax) || 0) - (Number(bill.discount) || 0)
      : itemsTotal;
    const tolerance = Math.max(2, Math.abs(Number(compareTo) || 0) * 0.01);
    const itemsOk = compareTo == null || !items.length ? null : Math.abs(expected - Number(compareTo)) <= tolerance;
    // Also the final total must agree with sub-total + tax − discount (handwritten totals are often misread)
    let totalOk: boolean | null = null;
    if (bill.subtotal != null && bill.total != null) {
      const want = Number(bill.subtotal) + (Number(bill.tax) || 0) - (Number(bill.discount) || 0);
      totalOk = Math.abs(want - Number(bill.total)) <= Math.max(2, Math.abs(Number(bill.total)) * 0.01);
    }
    const addsUp = itemsOk === false || totalOk === false ? false : (itemsOk ?? totalOk);
    if (bill.usable && !items.length && bill.total == null) { bill.usable = false; bill.problem = bill.problem || 'other'; bill.problem_detail = bill.problem_detail || 'No items or total found'; }

    return json({ ...bill, items, items_total: itemsTotal, adds_up: addsUp, model });
  } catch (e) {
    return json({ error: String((e as Error)?.message || e) }, 500);
  }
});
