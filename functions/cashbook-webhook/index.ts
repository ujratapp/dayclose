// =====================================================================
// DayClose · cashbook-webhook
// CashBook (Payments) sends every wallet movement here. We check that the
// message is really from CashBook (signature + time), save it once in
// cashbook_events, answer "OK" straight away (CashBook wants a reply within
// 2 seconds) and then turn it into DayClose entries with cashbook_apply().
//
// Settings in Supabase → Edge Functions → cashbook-webhook:
//   • "Verify JWT" must be OFF (CashBook does not log in to Supabase)
// Secret (Supabase → Edge Functions → Secrets), once CashBook gives it:
//   CASHBOOK_WEBHOOK_SECRET   – the signing secret from CashBook
// Until that secret is added, messages are saved as "unverified" and are
// NOT entered in DayClose.
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const ok = (msg = 'ok') => new Response(JSON.stringify({ ok: true, msg }), { status: 200, headers: { 'Content-Type': 'application/json' } });
const bad = (status: number, msg: string) => new Response(JSON.stringify({ ok: false, error: msg }), { status, headers: { 'Content-Type': 'application/json' } });

async function hmacHex(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  return Array.from(new Uint8Array(sig)).map((b) => b.toString(16).padStart(2, '0')).join('');
}
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

Deno.serve(async (req) => {
  if (req.method === 'GET') return ok('DayClose CashBook webhook is running');
  if (req.method !== 'POST') return bad(405, 'POST only');

  const raw = await req.text();
  const secret = (Deno.env.get('CASHBOOK_WEBHOOK_SECRET') || '').trim();
  let verified = false;

  if (secret) {
    const sig = (req.headers.get('x-webhook-signature') || '').trim().toLowerCase();
    const ts = Number(req.headers.get('x-webhook-timestamp') || 0);
    if (!sig) return bad(401, 'No signature');
    if (!sameText(await hmacHex(secret, raw), sig)) return bad(401, 'Bad signature');
    if (!ts || Math.abs(Date.now() / 1000 - ts) > 300) return bad(401, 'Too old');
    verified = true;
  }

  let ev: any;
  try { ev = JSON.parse(raw); } catch { return bad(400, 'Not JSON'); }
  if (!ev || !ev.id || !ev.type) return bad(400, 'Missing id / type');

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

  // Save once. A repeat of the same event id is simply ignored.
  const { data: row, error } = await sb.from('cashbook_events').upsert({
    id: String(ev.id), type: String(ev.type), txn_id: ev.data?.txn_id ?? null, payload: ev,
    status: verified ? 'new' : 'unverified',
    info: verified ? null : 'Signing secret not added yet — not entered in DayClose',
  }, { onConflict: 'id', ignoreDuplicates: true }).select('id');
  if (error) return bad(500, 'Could not save'); // CashBook will try again later
  if (!row || row.length === 0) return ok('already received');
  if (!verified) return ok('saved (unverified)');

  // Enter it in DayClose after answering, so CashBook gets its reply fast.
  const work = sb.rpc('cashbook_apply', { p_event_id: String(ev.id) }).then(() => {}, () => {});
  // @ts-ignore EdgeRuntime exists on Supabase
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime.waitUntil) EdgeRuntime.waitUntil(work); else await work;
  return ok('received');
});
