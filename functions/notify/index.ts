// =====================================================================
// DayClose · notify
// Called by the database (not by the app) when a message is added.
// Sends a push alert to each phone in "subs".
// Secrets (Edge Functions → Secrets): VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, PUSH_SECRET
// Settings: turn OFF "Verify JWT" (the database sends PUSH_SECRET instead).
// =====================================================================
import webpush from 'npm:web-push@3.6.7';

Deno.serve(async (req) => {
  if (req.method !== 'POST') return new Response('POST only', { status: 405 });
  if (!Deno.env.get('PUSH_SECRET') || req.headers.get('x-push-secret') !== Deno.env.get('PUSH_SECRET')) {
    return new Response('Not allowed', { status: 401 });
  }
  try {
    const { title, body, subs } = await req.json();
    webpush.setVapidDetails('mailto:alerts@dayclose.app', Deno.env.get('VAPID_PUBLIC_KEY')!, Deno.env.get('VAPID_PRIVATE_KEY')!);
    const payload = JSON.stringify({ title: title || 'DayClose', body: body || '', url: './' });
    const results = await Promise.allSettled((subs || []).map((s: { endpoint: string; p256dh: string; auth: string }) =>
      webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' })));
    const sent = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.length - sent;
    if (failed) console.log('push failed', results.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason?.statusCode || (r as PromiseRejectedResult).reason)));
    return new Response(JSON.stringify({ sent, failed }), { headers: { 'Content-Type': 'application/json' } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String((e as Error)?.message || e) }), { status: 500 });
  }
});
