// =====================================================================
// DayClose — staff day entry, manager match, settings (Phase 1)
// One app for phone and desktop. Updates itself: the phone always loads
// the latest version from the website, so nothing needs reinstalling.
// =====================================================================
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.45.4';
import { CONFIG } from './config.js';
import { parseList, matchList, aliasKey } from './stockparse.js';

const APP_VERSION = '2.0.10';
const sb = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'dayclose-auth' },
});

// ---------------------------------------------------------------- helpers
const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = (v) => { const n = Number(String(v ?? '').replace(/,/g, '')); return Number.isFinite(n) ? n : 0; };
// amounts: whole rupees from ₹1,000 up (paise only on small amounts, where they matter)
const inr = (n) => { const v = Math.abs(Number(n || 0)); return (Number(n) < 0 ? '−₹' : '₹') + v.toLocaleString('en-IN', { maximumFractionDigits: v >= 1000 ? 0 : 2 }); };
const todayIST = () => new Date().toLocaleDateString('en-CA', { timeZone: CONFIG.TIMEZONE });
const addDays = (d, n) => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const fmtDate = (d) => new Date(d + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const timeOf = (ts) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: CONFIG.TIMEZONE });
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : 'c' + Date.now() + Math.random().toString(16).slice(2));
const toEmail = (id) => { id = String(id || '').trim().toLowerCase(); return id.includes('@') ? id : `${id}@${CONFIG.LOGIN_DOMAIN}`; };
const isAdmin = () => ['owner', 'manager'].includes(S.profile?.role);
const isNetErr = (e) => !navigator.onLine || /fetch|network|load failed/i.test(e?.message || String(e));

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
function fail(e) { console.error(e); toast(isNetErr(e) ? 'No internet · इंटरनेट नहीं है' : (e?.message || 'Something went wrong')); }

const ICON = {
  back: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  next: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/></svg>',
  plus: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  mic: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>',
  send: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/></svg>',
  home: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11l9-8 9 8v10a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/></svg>',
  list: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></svg>',
  wallet: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="20" height="14" rx="2"/><path d="M16 13h2M2 10h20M6 6V4h12v2"/></svg>',
  gear: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  menu: '<svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>',
  logout: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/></svg>',
  box: '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8l-9-5-9 5v8l9 5 9-5z"/><path d="M3 8l9 5 9-5M12 13v8"/></svg>',
  bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8M10 20a2 2 0 0 0 4 0"/></svg>',
};

// ---------------------------------------------------------------- state
const S = {
  user: null, profile: null,
  outlets: [], cats: [], items: [], parties: [], settings: { comp_in_petpooja: false }, people: [],
  route: { name: 'boot' }, stack: [],
  sheet: null, draft: '', recording: false, dirty: false,
};
const outletById = (id) => S.outlets.find((o) => o.id === id);
// Wrapstick (1 No.) bills in Dwell from 24 Dec 2026 (was Petpooja). Dwell's outlet "Wrapstick" = 1 No.;
// every other Dwell counter is QSR's.
const DWELL_FROM = { QSR: '2000-01-01', WRAPSTICK: '2026-12-24' };
const usesDwell = (o, date) => {
  if (!o) return false;
  const from = DWELL_FROM[String(o.code || '').toUpperCase()];
  return (o.pos_name || '') === 'Dwell' || (from != null && (date || todayIST()) >= from);
};
const posName = (id, date) => (usesDwell(outletById(id), date) ? 'Dwell' : (outletById(id)?.pos_name || 'Petpooja'));
// Dwell's 1 No. outlet: "Wrapstick" (also "Wrapstick 1 No." / "1 No" spellings); QSR's counters are "Wrapstick-<counter>"
const isWsCounter = (name) => {
  const raw = String(name || '').trim().toLowerCase();
  const k = raw.replace(/[^a-z0-9]/g, '');
  return k === 'wrapstick' || k === 'wrapstick1' || k === 'wrapstick1no' || k === 'wrapstickno1' || /(^|[^a-z0-9])(1\s*no|no\.?\s*1)([^a-z0-9]|$)/.test(raw);
};
/// this outlet's share of a Dwell day (QSR = all counters except "Wrapstick"; Wrapstick = that one)
function dwellPart(o, w) {
  if (!w || w.error) return w;
  const ws = String(o?.code || '').toUpperCase() === 'WRAPSTICK';
  const cs = Array.isArray(w.counters) ? w.counters : [];
  if (!cs.length) return ws ? { ...w, total: 0, bills: 0, counters: [], all: [] } : w;
  const mine = cs.filter((c) => isWsCounter(c.name) === ws);
  return { ...w, all: cs.map((c) => c.name), total: Math.round(mine.reduce((a, c) => a + Number(c.total || 0), 0) * 100) / 100,
    bills: mine.reduce((a, c) => a + Number(c.bills || 0), 0), counters: mine };
}
const catById = (id) => S.cats.find((c) => c.id === id);

// ---------------------------------------------------------------- navigation
function go(name, params = {}, replace = false, swap = false) {
  const r = { name, ...params };
  if (replace || !S.stack.length) { S.stack = [r]; history.replaceState({ r: 1 }, ''); }
  else if (swap) { S.stack.push(r); history.replaceState({ r: S.stack.length }, ''); }  // reuse the closed sheet's history slot
  else { S.stack.push(r); history.pushState({ r: S.stack.length }, ''); }
  S.route = r; render();
}
let ignorePop = false;
window.addEventListener('popstate', () => {
  if (ignorePop) { ignorePop = false; return; }
  if (S.sheet) { closeSheet(true); return; }
  if (S.stack.length > 1) { S.stack.pop(); S.route = S.stack[S.stack.length - 1]; render(); }
});

// Animated "DayClose" title while the app starts (about 1.8 s), then fades into the app
const splashDone = new Promise((res) => {
  const el = document.querySelector('#app .splash');
  if (!el) return res();
  el.innerHTML = '<div class="splash-in"><img class="brand" src="wrapstick-logo.webp?v=2" alt="Wrapstick"><div class="title">DayClose</div><div class="line"></div><div class="tag">दिन का हिसाब · Daily cash close</div></div>';
  setTimeout(() => { el.classList.add('out'); setTimeout(res, 250); }, 600);
});
let renderSeq = 0;
async function render() {
  const seq = ++renderSeq;
  await splashDone;
  const r = S.route;
  const view = VIEWS[r.name];
  if (!view) return;
  try {
    const html = await view(r);
    if (seq !== renderSeq) return;
    const keepScroll = $('.body')?.scrollTop;
    $('#app').innerHTML = html;
    if (r.name === 'chat') { const c = $('.chat'); if (c) c.scrollTop = c.scrollHeight; const i = $('#freetext'); if (i) i.value = S.draft; }
    else if (keepScroll && $('.body') && r._same) $('.body').scrollTop = keepScroll;
  } catch (e) { fail(e); }
}
function refresh() { S.route._same = true; if (S.sheet) { S.dirty = true; return; } render(); }

// ---------------------------------------------------------------- sheets
function openSheet(sheet) {
  const wasOpen = !!S.sheet;
  S.sheet = sheet; renderSheet();
  if (!wasOpen) history.pushState({ sheet: 1 }, '');
  setTimeout(() => { const f = $('#sheet-root [autofocus]'); if (f) f.focus(); }, 60);
}
function renderSheet() {
  const root = $('#sheet-root');
  if (!S.sheet) { root.innerHTML = ''; return; }
  root.innerHTML = `<div class="sheet-bg" data-act="sheetBg"><div class="sheet" role="dialog" aria-modal="true">${SHEETS[S.sheet.type](S.sheet)}</div></div>`;
}
function closeSheet(fromPop = false) {
  if (!S.sheet) return;
  S.sheet = null; renderSheet();
  if (!fromPop) { ignorePop = true; history.back(); }
  if (S.dirty) { S.dirty = false; render(); }
}

// ---------------------------------------------------------------- data
async function loadRef() {
  const [o, c, q, p, s] = await Promise.all([
    sb.from('outlets').select('*').eq('active', true).order('sort'),
    sb.from('categories').select('*').order('sort'),
    sb.from('quick_items').select('*').order('sort'),
    sb.from('parties').select('*').order('name'),
    sb.from('settings').select('*').eq('id', 1).maybeSingle(),
  ]);
  for (const x of [o, c, q, p, s]) if (x.error) throw x.error;
  S.outlets = o.data; S.cats = c.data; S.items = q.data; S.parties = p.data; S.settings = s.data || S.settings;
}

// Offline-safe entry saving
const OB_KEY = 'dayclose-outbox';
const obGet = () => { try { return JSON.parse(localStorage.getItem(OB_KEY) || '[]'); } catch { return []; } };
const obSet = (a) => { try { localStorage.setItem(OB_KEY, JSON.stringify(a)); } catch {} };
async function saveEntry(row) {
  row.client_id = row.client_id || uid();
  let error;
  try { ({ error } = await sb.from('entries').insert(row)); } catch (e) { error = e; }
  if (!error || error.code === '23505') return true;
  if (isNetErr(error)) {
    obSet([...obGet(), { ...row, created_at: new Date().toISOString() }]);
    toast('Saved on phone · इंटरनेट आने पर भेज देंगे');
    return true;
  }
  throw error;
}
async function flushOutbox() {
  const box = obGet(); if (!box.length || !navigator.onLine) return;
  const left = [];
  for (const row of box) {
    const { created_at, ...r } = row;
    const { error } = await sb.from('entries').insert(r);
    if (error && error.code !== '23505') { if (isNetErr(error)) left.push(row); else console.warn('Dropped', row, error); }
  }
  obSet(left);
  if (left.length < box.length) { toast('Pending entries sent ✓'); refresh(); }
}
window.addEventListener('online', flushOutbox);

// Live updates + alerts
let chan = null, rtTimer = null;
function subscribe() {
  if (chan) sb.removeChannel(chan);
  const f = S.profile.role === 'staff' ? { filter: `outlet_id=eq.${S.profile.outlet_id}` } : {};
  chan = sb.channel('dayclose-live')
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', ...f }, (p) => {
      if (p.new.from_user !== S.user.id) notify(p.new.body, outletById(p.new.outlet_id)?.name);
      queueRefresh();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'days', ...f }, queueRefresh)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'entries', ...f }, queueRefresh)
    .subscribe();
}
function queueRefresh() {
  clearTimeout(rtTimer);
  // staff see their own chat quickly; the admin home gathers several changes into one reload
  const wait = S.route.name === 'chat' ? 400 : 2500;
  rtTimer = setTimeout(() => { if (['chat', 'match', 'home'].includes(S.route.name)) refresh(); }, wait);
}
async function notify(body, outletName) {
  toast((outletName ? outletName + ': ' : '') + body, 4000);
  try { navigator.vibrate?.([120, 60, 120]); } catch {}
  try {
    if (Notification?.permission === 'granted') {
      const reg = await navigator.serviceWorker?.getRegistration();
      const title = 'DayClose' + (outletName ? ' · ' + outletName : '');
      if (reg) reg.showNotification(title, { body, icon: 'icon-192.png', badge: 'icon-192.png', tag: 'dayclose' });
      else new Notification(title, { body });
    }
  } catch {}
}

// ---------------------------------------------------------------- text / voice understanding
const HI_DIGITS = '०१२३४५६७८९';
function parseText(t) {
  t = String(t || '').replace(/[०-९]/g, (c) => HI_DIGITS.indexOf(c));
  const m = t.match(/(\d[\d,]*(?:\.\d+)?)/);
  const amount = m ? num(m[1]) : 0;
  let name = m ? t.replace(m[0], ' ') : t;
  name = name.replace(/₹|rs\.?|rupees?|rupaye|रुपये|रुपए|रुपया/gi, ' ').replace(/\s+/g, ' ').trim();
  return { amount, name };
}
function itemsFor(outletId) {
  return S.items.filter((i) => i.active && (!i.outlet_id || i.outlet_id === outletId));
}
function matchItem(name, outletId) {
  const n = name.toLowerCase().trim(); if (!n) return null;
  let best = null, score = 0;
  for (const it of itemsFor(outletId)) {
    let s = 0;
    const lab = it.label.toLowerCase(), hi = (it.label_hi || '').toLowerCase();
    if (n === lab || (hi && n === hi)) s = 10;
    else if (n.includes(lab) || (hi && n.includes(hi))) s = 6 + lab.length / 20;
    for (const k of it.keywords || []) if (k.length >= 3 && n.includes(k.toLowerCase())) s = Math.max(s, 4 + k.length / 20);
    if (s > score) { score = s; best = it; }
  }
  return score >= 4 ? best : null;
}
function suggestCats(name) {
  const n = (name || '').toLowerCase();
  const cats = S.cats.filter((c) => c.active && c.kind === 'expense');
  const scored = cats.map((c) => {
    let s = 0;
    for (const k of c.keywords || []) if (k.length >= 3 && n.includes(k.toLowerCase())) s = Math.max(s, k.length);
    if (n && c.name.toLowerCase().split(/\W+/).some((w) => w.length >= 4 && n.includes(w))) s = Math.max(s, 3);
    return { c, s };
  });
  const sug = scored.filter((x) => x.s > 0).sort((a, b) => b.s - a.s).map((x) => x.c);
  const rest = cats.filter((c) => !sug.includes(c));
  return { sug, all: [...sug, ...rest] };
}

// ---------------------------------------------------------------- labels
const MODE_TAG = {
  expense: { cash: 'Today\'s cash · आज का कैश', reserve: 'Reserve cash · पीछे का कैश', wallet: 'Wallet · वॉलेट', online: 'Bank', none: '' },
  sale: { cash: 'Cash in hand', online: 'Online', aggregator: 'Bank next day' },
  other: { cash: 'Other income · cash', online: 'Other income · online' },
  adjustment: { cancel: 'Not paid · कैंसिल', complimentary: 'Complimentary', credit: 'Udhaar · will pay later', credit_paid: 'Udhaar received · उधार मिला' },
};
function tagOf(e) {
  if (e.kind === 'expense') return (MODE_TAG.expense[e.mode] || '') + (e.source === 'cashbook' ? ' · CashBook' : '');
  if (e.kind === 'sale' && e.sub === 'other') return MODE_TAG.other[e.mode === 'cash' ? 'cash' : 'online'];
  return MODE_TAG[e.kind][e.sub] || '';
}
const STATUS = {
  open: ['open', 'Open · चालू'], submitted: ['submitted', 'Closed – waiting match'],
  mismatch: ['mismatch', 'Mismatch'], matched: ['matched', 'Matched ✓'], locked: ['locked', 'Locked'],
};
const badge = (st) => `<span class="badge st-${STATUS[st]?.[0] || 'open'}">${esc(STATUS[st]?.[1] || st)}</span>`;
function diffText(d) {
  if (d == null) return '';
  d = Number(d);
  if (d === 0) return 'All matched';
  return d > 0 ? inr(d) + ' Short' : inr(-d) + ' Excess';
}
const msgClass = (b) => /short/i.test(b) ? 'short' : /excess/i.test(b) ? 'excess' : /matched/i.test(b) ? 'ok' : '';


// ---------------------------------------------------------------- WhatsApp day summary
// Purchase = stock bought; every other paid-out category counts as Expenses.
const PURCHASE_CATS = ['vegetables', 'grocery', 'dairy & bakery', 'meat & frozen', 'disposables & packaging', 'supplier payment'];
function dayShareText(d, ents, saleValue, priv = []) {
  const catName = (e) => (S.cats.find((c) => c.id === e.category_id)?.name || '').trim().toLowerCase();
  const isPurchase = (e) => PURCHASE_CATS.includes(catName(e));
  const sum = (f) => ents.filter(f).reduce((a, e) => a + Number(e.amount || 0), 0);
  const expenses = sum((e) => e.kind === 'expense' && !isPurchase(e));
  const purchase = sum((e) => e.kind === 'expense' && isPurchase(e));
  const comp = sum((e) => e.kind === 'adjustment' && e.sub === 'complimentary');
  const sale = saleValue === '' || saleValue == null ? null : Number(saleValue);
  const lines = [`*${d.outlet_name} · ${fmtDate(d.date)}*`];
  const add = (label, v) => { if (v != null && Number(v) !== 0) lines.push(`${label} - ${inr(v)}`); };
  add('Expenses', expenses);
  // 🔒 owner's admin-wallet payments (the share is only made by admins)
  for (const x of priv) lines.push(`Admin wallet 🔒 - ${inr(x.amount)} (${String(x.label).replace(/ \(UJRAT\)$/, '')})`);
  add('Purchase', purchase);
  add('Staff complimentary order', comp);
  const cg = ents.filter((e) => e.kind === 'adjustment' && e.sub === 'credit'), cp = ents.filter((e) => e.kind === 'adjustment' && e.sub === 'credit_paid');
  if (cg.length) lines.push(`Udhaar given - ${inr(cg.reduce((a, e) => a + Number(e.amount), 0))} (${cg.map((e) => creditName(e.label)).join(', ')})`);
  if (cp.length) lines.push(`Udhaar received - ${inr(cp.reduce((a, e) => a + Number(e.amount), 0))} (${cp.map((e) => creditName(e.label).replace(/^Udhaar received\s*·\s*/, '')).join(', ')})`);
  add('Cash in hand', d.cash_net);
  add('Online / PP', d.online);
  add(`Sale (${posName(d.outlet_id, d.date)})`, sale);
  if (d.difference != null && Number(d.difference) !== 0) lines.push(Number(d.difference) > 0 ? `Short - ${inr(d.difference)}` : `Excess - ${inr(-Number(d.difference))}`);
  return lines.join('\n');
}

// =====================================================================
// VIEWS
// =====================================================================
const VIEWS = {};

VIEWS.boot = async () => $('#app').innerHTML;

VIEWS.login = async (r) => {
  const signup = r.signup;
  return `<div class="login">
    <div class="logo">DayClose</div>
    <div class="muted">${signup ? 'Create account · नया खाता' : 'Login · लॉगिन करें'}</div>
    ${signup ? `<label class="f" for="lg_name">Your name · आपका नाम</label><input class="in" id="lg_name" autocomplete="name">` : ''}
    <label class="f" for="lg_id">Login ID</label>
    <input class="in" id="lg_id" autocapitalize="none" autocomplete="username" placeholder="e.g. camp1">
    <label class="f" for="lg_pin">PIN (6 digits)</label>
    <input class="in" id="lg_pin" type="password" inputmode="numeric" autocomplete="${signup ? 'new-password' : 'current-password'}" placeholder="••••••">
    <button class="btn teal" data-act="${signup ? 'doSignup' : 'doLogin'}">${signup ? 'Create account' : 'Login · लॉगिन'}</button>
    <button class="btn ghost" data-act="toggleSignup">${signup ? 'I already have a login' : 'First time? Create account'}</button>
    <div class="small muted center">v${APP_VERSION}</div>
  </div>`;
};

VIEWS.pending = async () => `<div class="login">
  <div class="logo">DayClose</div>
  <div class="banner b-note">Your login is created. Ask the manager to approve it and choose your outlet.<br>मैनेजर से अपना लॉगिन चालू करवाएँ।</div>
  <button class="btn teal" data-act="recheck">Check again · फिर देखें</button>
  <button class="btn ghost" data-act="signOut">Logout</button>
</div>`;

// ---------- STAFF CHAT (also used by manager for Wrapstick / QSR) ----------

// ---------- STAFF ATTENDANCE · face punch (Camp + Kondhwa share one staff pool) ----------
const istHour = () => Number(new Date().toLocaleString('en-GB', { timeZone: CONFIG.TIMEZONE, hour: '2-digit', hour12: false }));
const hhmm = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: CONFIG.TIMEZONE });
let faceMod = null;
const face = async () => (faceMod ||= await import('./face.js'));
// cached for 60 s so normal entry screens stay fast; punches / marks pass fresh = true
const attCache = new Map();
function attLoad(date, withFaces = false, fresh = false) {
  const key = date + (withFaces ? ':f' : '');
  const hit = attCache.get(key);
  if (!fresh && hit && Date.now() - hit.t < 60000) return hit.p;
  // attendance must never hold up the day screen: give up after 6 s and show the screen without it
  const p = Promise.race([attFetch(date, withFaces), new Promise((r) => setTimeout(() => r({ staff: [], on: false, slow: true }), 6000))])
    .catch(() => ({ staff: [], on: false }));
  attCache.set(key, { t: Date.now(), p });
  return p;
}
async function attFetch(date, withFaces) {
  const [a, b, c, f] = await Promise.all([
    sb.from('outlet_staff').select('*').eq('active', true).order('sort').order('name'),
    sb.from('staff_attendance').select('*').eq('date', date),
    sb.from('staff_punches').select('*').eq('date', date).neq('status', 'rejected').order('at'),
    withFaces ? sb.rpc('att_face_list', { p_outlet: null }) : Promise.resolve({ data: [] }),
  ]);
  if (a.error || b.error || c.error) return { staff: [], on: false }; // attendance not set up yet
  const marks = Object.fromEntries(b.data.map((m) => [m.staff_id, m.status]));
  const faces = new Set((f.data || []).map((x) => x.staff_id));
  const people = a.data.map((p) => {
    const mine = c.data.filter((x) => x.staff_id === p.id);
    const ok = mine.filter((x) => x.status === 'ok');
    const lastIn = [...ok].reverse().find((x) => x.kind === 'in');
    const firstIn = ok.find((x) => x.kind === 'in');
    const outAfter = lastIn ? [...ok].reverse().find((x) => x.kind === 'out' && x.at > lastIn.at && x.outlet_id === lastIn.outlet_id) : null;
    return { ...p, mark: marks[p.id] || null, where: lastIn?.outlet_id || null, inAt: firstIn?.at || null, lastInAt: lastIn?.at || null,
      outAt: outAfter?.at || null, pending: mine.filter((x) => x.status === 'pending'), face: faces.has(p.id) };
  });
  return { staff: people, on: people.length > 0, punches: c.data };
}
// who is "absent": not punched in anywhere and not marked present/off by hand
const attAbsentAfterNoon = (date) => date < todayIST() || istHour() >= 12;
const attNotIn = (att) => att.staff.filter((p) => !p.where && p.mark !== 'P' && p.mark !== 'O');
function attPersonLine(p) {
  const bits = [];
  if (p.where) bits.push(`${outletById(p.where)?.name || ''} · in ${hhmm(p.lastInAt)}${p.outAt ? ' · out ' + hhmm(p.outAt) : ''}`);
  if (p.mark === 'P' && !p.where) bits.push('Present (marked by hand)');
  if (p.mark === 'O') bits.push('Off');
  if (p.mark === 'A') bits.push('Absent (marked)');
  if (p.pending.length) bits.push(`⏳ ${p.pending.length} punch waiting for OK`);
  return bits.join(' · ');
}
// strip at the top of an outlet's day screen
function attBlock(att, outletId, date) {
  if (!att.on) return '';
  const here = att.staff.filter((p) => p.where === outletId);
  const notIn = attNotIn(att);
  const isToday = date === todayIST();
  const late = isToday && istHour() >= 11 && notIn.length;
  const hereTxt = here.length ? here.map((p) => `${esc(p.name)} ${p.outAt ? 'out ' + hhmm(p.outAt) : 'in ' + hhmm(p.lastInAt)}`).join(', ') : 'nobody yet';
  return `<div class="attcard ${late ? 'late' : ''}">
    <div class="atth"><div><b>👥 Here today:</b> ${hereTxt}
      ${notIn.length ? `<div class="attnote">${attAbsentAfterNoon(date) ? 'Absent' : 'Not in yet'}: ${esc(notIn.map((p) => p.name).join(', '))}</div>` : ''}</div>
      ${isToday && !isAdmin() ? `<button class="punchbtn" data-act="facePunch" data-outlet="${outletId}">📷 Punch in / out<small>सेल्फी हाज़िरी</small></button>` : ''}
      ${isAdmin() ? `<button class="pill-btn" data-act="attOpen" data-date="${date}">Details</button>` : ''}
    </div>
  </div>`;
}

VIEWS.chat = async (r) => {
  const outlet = outletById(r.outletId);
  const attP = attLoad(r.date);
  const [sumQ, entQ, msgQ, walQ] = await Promise.all([
    sb.from('day_summary').select('*').eq('id', r.dayId).maybeSingle(),
    sb.from('entries').select('*').eq('day_id', r.dayId).order('created_at'),
    sb.from('messages').select('*').eq('day_id', r.dayId).order('created_at'),
    sb.rpc('wallet_balance', { p_outlet: r.outletId, p_date: r.date }),
  ]);
  for (const x of [sumQ, entQ, msgQ]) if (x.error) throw x.error;
  const [billSet, att] = await Promise.all([billEntrySet(r.outletId, r.date), attP]);
  const d = sumQ.data;
  const pending = obGet().filter((e) => e.day_id === r.dayId).map((e) => ({ ...e, _pending: true }));
  const privDay = isAdmin() ? (await privList(r.date)).filter((x) => x.place === r.outletId && x.date === r.date) : [];
  const timeline = [
    ...privDay.map((p) => ({ t: 'p', at: p.at || (r.date + 'T00:00:00Z'), p })),
    ...entQ.data.map((e) => ({ t: 'e', at: e.created_at, e })),
    ...pending.map((e) => ({ t: 'e', at: e.created_at, e })),
    ...msgQ.data.map((m) => ({ t: 'm', at: m.created_at, m })),
  ].sort((a, b) => a.at.localeCompare(b.at));
  const all = [...entQ.data, ...pending];
  const sumBy = (f) => all.filter(f).reduce((a, e) => a + Number(e.amount), 0);
  const cashOut = sumBy((e) => e.kind === 'expense' && (e.mode === 'cash' || e.mode === 'reserve'));
  const walOut = sumBy((e) => e.kind === 'expense' && e.mode === 'wallet');
  const salesIn = sumBy((e) => e.kind === 'sale' && e.sub !== 'other');
  // cash at the outlet now = opening (reserve brought forward) + cash sale + other income in cash − paid from reserve
  const cashAvail = Number(d.opening_cash || 0) + sumBy((e) => e.kind === 'sale' && (e.sub === 'cash' || (e.sub === 'other' && e.mode === 'cash')))
    - sumBy((e) => e.kind === 'expense' && e.mode === 'reserve');
  const editable = !['matched', 'locked'].includes(d.status) || isAdmin();
  const items = itemsFor(r.outletId);
  const saleChips = items.filter((i) => i.kind !== 'expense');
  const expChips = items.filter((i) => i.kind === 'expense');
  const isToday = r.date === todayIST();
  const admin = isAdmin();

  const head = `<div class="topbar">
    ${admin ? `<button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>` : `<div class="avatar">${esc(outlet?.name?.[0] || 'D')}</div>`}
    <div class="grow">
      <div class="t1">${esc(outlet?.name || '')} · Day Close</div>
      <div class="t2" style="display:flex;align-items:center;gap:4px">
        <button class="icon-btn" style="width:28px;height:28px" aria-label="Previous day" data-act="chatDay" data-n="-1">${ICON.back}</button>
        <span>${isToday ? 'आज · ' : ''}${esc(fmtDate(r.date))}</span>
        ${isToday ? '' : `<button class="icon-btn" style="width:28px;height:28px" aria-label="Next day" data-act="chatDay" data-n="1">${ICON.next}</button>`}
      </div>
    </div>
    ${admin
      ? `<button class="pill-btn" data-act="openMatch" data-day="${d.id}">Match</button>`
      : (editable ? `<button class="pill-btn" data-act="closeDay">${d.status === 'mismatch' && Number(d.difference) > 0 ? 'Resend' : 'Close Day'}</button>` : badge(d.status))}
    ${admin ? '' : `<button class="icon-btn" aria-label="Menu and logout" data-act="staffMenu">${ICON.menu}</button>`}
  </div>`;

  const strip = `<div class="summary">
    <div><div class="k">Cash out · नकद</div><div class="v">${inr(cashOut)}</div></div>
    <div><div class="k">Wallet · वॉलेट</div><div class="v">${inr(walOut)}</div></div>
    ${admin
      ? `<div class="s"><div class="k">Sales · बिक्री</div><div class="v">${inr(salesIn)}</div></div>`
      : `<div class="s"><div class="k">Cash at outlet · कुल कैश</div><div class="v">${inr(cashAvail)}</div></div>`}
  </div>`;

  let bodyHtml = `<div class="sys">Opening cash ${inr(d.opening_cash)} · Wallet balance ${inr(walQ.data ?? 0)}</div>`;
  if (!timeline.length) bodyHtml += `<div class="sys" style="background:#fff;color:var(--muted)">Tap a button below to add today's entries<br>नीचे बटन दबाकर आज का हिसाब डालें</div>`;
  for (const x of timeline) {
    if (x.t === 'p') {
      const p = x.p;
      bodyHtml += `<button class="bubble expense privbub" data-act="privEdit" data-id="${esc(p.id)}" data-m="${r.date.slice(0, 8)}01">
        <div class="lb">🔒 ${esc(p.label)}</div>
        <div class="cat">Private · only you see this${p.note ? ' · ' + esc(p.note) : ''}</div>
        <div class="ln"><span class="amt">${inr(p.amount)}</span><span class="tag wallet">Admin wallet</span></div>
      </button>`;
      continue;
    }
    if (x.t === 'm') {
      const m = x.m, mine = m.from_user === S.user.id;
      bodyHtml += `<div class="msg ${mine ? 'mine' : msgClass(m.body)}">${esc(m.body)}<div class="time">${esc(timeOf(m.created_at))}</div></div>`;
    } else {
      const e = x.e, cat = catById(e.category_id);
      bodyHtml += `<button class="bubble ${e.kind} ${e._pending ? 'pending' : ''}" ${e._pending || !editable ? '' : `data-act="editEntry" data-id="${e.id}"`}>
        <div class="lb">${esc(e.label)}</div>
        ${e.kind === 'expense' && cat ? `<div class="cat">${esc(cat.name)}${e.needs_review ? ' · new' : ''}${billSet.has(e.id) ? ' · 🧾 bill' : ''}${e.proof_path ? ' · 📎 proof' : ''}</div>` : ''}
        <div class="ln"><span class="amt">${inr(e.amount)}</span><span class="tag ${e.mode === 'wallet' ? 'wallet' : (e.mode === 'reserve' ? 'reserve' : '')}">${esc(tagOf(e))} ${e._pending ? '⏳' : '✓'}</span></div>
      </button>`;
    }
  }
  if (!admin && monthEndHint(r.date)) {
    const { data: sc } = await sb.from('stock_counts').select('status').eq('outlet_id', r.outletId).eq('count_date', r.date).maybeSingle();
    bodyHtml += sc && sc.status !== 'draft'
      ? `<div class="banner b-ok center">Month-end stock count sent ✓ · स्टॉक गिनती भेज दी</div>`
      : `<button class="banner b-short" style="border:0;text-align:center;font-weight:700;width:100%" data-act="staffCount">📦 Month-end: enter today's CLOSING STOCK — tap to count<br>महीने का आखिरी दिन: आज का बचा हुआ स्टॉक गिनें और भेजें</button>`;
  }
  if (d.status === 'mismatch' && !admin && Number(d.difference) > 0) bodyHtml += `<div class="banner b-short">${esc(diffText(d.difference))} — add the missing entry, then tap Resend.<br>जो एंट्री छूट गई है वो डालें, फिर Resend दबाएँ।</div>`;
  if (d.status === 'matched' || d.status === 'locked') bodyHtml += `<div class="banner b-ok center">Day matched ✓ · हिसाब सही है</div>`;
  const cr = await creditsOpen(r.outletId);
  if (cr.length) bodyHtml += `<button class="banner b-note" style="border:0;width:100%;text-align:center;font-weight:700" data-act="creditList">📒 Udhaar baaki: ${cr.length} · ${inr(cr.reduce((a, c) => a + Number(c.due), 0))}${cr.some((c) => c.days >= 3) ? ' ⏰' : ''} — tap when paid · मिलने पर दबाएँ</button>`;

  const bottom = editable ? `
    <div class="chips" aria-label="Sales">${saleChips.map((i) => `<button class="chip ${i.kind === 'sale' ? 'sale' : 'adj'}" data-act="pickItem" data-id="${i.id}">${esc(i.label)}${i.label_hi ? ' · ' + esc(i.label_hi) : ''}</button>`).join('')}</div>
    <div class="chips" aria-label="Expenses">${expChips.map((i) => `<button class="chip" data-act="pickItem" data-id="${i.id}">${esc(i.label)}${i.label_hi ? ' · ' + esc(i.label_hi) : ''}</button>`).join('')}</div>
    <div class="inputbar">
      <button class="round" aria-label="New item" data-act="newItem">${ICON.plus}</button>
      <label for="freetext" class="hidden">Type an entry</label>
      <input id="freetext" placeholder="Type e.g. 120 bun · लिखें" enterkeyhint="send" autocomplete="off">
      <button class="round go ${S.recording ? 'rec' : ''}" id="micbtn" aria-label="Speak or send" data-act="micOrSend">${S.draft.trim() ? ICON.send : ICON.mic}</button>
    </div>` : '';

  S.att = att;
  return `<div class="screen">${head}${strip}${attBlock(att, r.outletId, r.date)}<div class="chat">${bodyHtml}</div>${bottom}</div>`;
};

// ---------- ADMIN HOME ----------
function adminNav(on) {
  const b = (k, icon, label) => `<button class="${on === k ? 'on' : ''}" data-act="nav" data-to="${k}">${icon}<span>${label}</span></button>`;
  return `<nav class="bottomnav">${b('home', ICON.home, 'Today')}${b('history', ICON.list, 'Reports')}${b('wallet', ICON.wallet, 'Wallet')}${b('stock', ICON.box, 'Stock')}${b('settings', ICON.gear, 'Settings')}</nav>`;
}

VIEWS.home = async (r) => {
  const date = r.date || todayIST();
  const outlets = S.outlets.filter((o) => o.kind === 'outlet');
  const [{ data, error }, att] = await Promise.all([sb.from('day_summary').select('*').eq('date', date), attLoad(date)]);
  if (error) throw error;
  const byOutlet = Object.fromEntries(data.map((d) => [d.outlet_id, d]));
  S.homeDays = { date, data };
  S.att = att;
  const attLine = (o) => {
    if (!att.on || !['CAMP', 'KONDHWA'].includes(String(o.code || '').toUpperCase()) && !att.staff.some((p) => p.where === o.id)) return '';
    const here = att.staff.filter((p) => p.where === o.id);
    if (!here.length) return `<div class="attt ${attAbsentAfterNoon(date) ? 'bad' : ''}">👥 nobody punched in here</div>`;
    return `<div class="attt"><div class="ap">👥 ${here.length} here</div>${here.map((p) => `<div class="ao"><span>${esc(p.name)}</span><b>${p.outAt ? 'out ' + hhmm(p.outAt) : hhmm(p.lastInAt)}</b></div>`).join('')}</div>`;
  };
  const notIn = att.on ? attNotIn(att) : [];
  const pend = att.on ? att.staff.reduce((a, p) => a + p.pending.length, 0) : 0;
  const attBanner = !att.on ? '' : `${pend ? `<button class="banner b-short" style="width:100%;text-align:left;border:0;cursor:pointer" data-act="attOpen" data-date="${date}">⏳ ${pend} punch(es) waiting for your OK — tap to check</button>` : ''}
    ${notIn.length ? `<button class="banner ${attAbsentAfterNoon(date) ? 'b-short' : 'b-note'}" style="width:100%;text-align:left;border:0;cursor:pointer" data-act="attOpen" data-date="${date}">👥 ${attAbsentAfterNoon(date) ? 'Absent today' : 'Not punched in yet'}: ${esc(notIn.map((p) => p.name).join(', '))}</button>` : `<button class="banner b-ok" style="width:100%;text-align:left;border:0;cursor:pointer" data-act="attOpen" data-date="${date}">👥 All staff punched in ✓</button>`}`;
  const reviews = data.reduce((a, d) => a + Number(d.review_count || 0), 0);
  const tiles = outlets.map((o) => {
    const d = byOutlet[o.id];
    let line = '', big = '';
    if (!d || !d.entry_count) line = o.staff_entry ? 'Waiting for staff' : 'You enter this outlet';
    else {
      line = `${d.entry_count} entries · should be ${inr(d.expected_sales)}`;
      if (d.difference != null && ['mismatch', 'matched', 'locked'].includes(d.status)) big = diffText(d.difference);
    }
    const col = d?.difference > 0 ? 'var(--short)' : d?.difference < 0 ? 'var(--excess)' : 'var(--teal-d)';
    return `<button class="tile sq" data-act="openOutlet" data-id="${o.id}">
      <div class="ini">${esc((o.name || '?')[0])}</div>
      <div class="name">${esc(o.name)}</div>
      ${badge(d?.status || 'open')}
      ${big ? `<div class="big" style="color:${col}">${esc(big)}</div>` : `<div class="sub">${esc(line)}</div>`}
      ${d?.status === 'submitted' ? `<div class="sub" style="color:var(--note-t,#5C4700);font-weight:600">Enter ${esc(posName(o.id))} sales</div>` : ''}
      ${attLine(o)}
      ${hasLiveSales(o, date) ? `<div class="live" id="live-${o.id}">${liveHtml(o, date)}</div>` : ''}
    </button>`;
  }).join('');
  setTimeout(() => loadLiveSales(date), 0);
  setTimeout(() => paintHealth(), 50);
  clearInterval(liveTimer);
  if (date === todayIST()) liveTimer = setInterval(() => { if (S.route.name === 'home') loadLiveSales(S.route.date || todayIST(), true); else clearInterval(liveTimer); }, 180000);
  return `<div class="screen wide">
    <div class="topbar">
      <div class="grow"><div class="t2">${esc(S.profile.name || 'Central Manager')}</div><div class="t1" style="font-size:20px;font-weight:700">Day Close</div></div>
      <button class="icon-btn dark" aria-label="Logout" title="Logout" data-act="signOut">${ICON.logout}</button>
      <button class="icon-btn dark" aria-label="Previous day" data-act="homeDay" data-n="-1">${ICON.back}</button>
      <div style="font-weight:600;font-size:14px;min-width:92px;text-align:center">${esc(fmtDate(date))}</div>
      <button class="icon-btn dark" aria-label="Next day" data-act="homeDay" data-n="1" ${date >= todayIST() ? 'disabled style="opacity:.3"' : ''}>${ICON.next}</button>
    </div>
    <div class="body">
      ${reviews ? `<div class="banner b-note">${reviews} new item(s) added by staff — check their category in the outlet's match screen.</div>` : ''}
      ${S.billSpace && invoiceMb() >= bundleLimit() ? `<button class="banner b-short" style="width:100%;text-align:left;border:0;cursor:pointer" data-act="openBillsArchive">📦 Invoice photos use ${invoiceMb().toFixed(0)} MB of the free 1 GB — tap to download the bills bundle</button>` : ''}
      <div id="health-card"></div>
      ${attBanner}
      <div class="tiles sqgrid">${tiles}</div>
      <button class="btn" data-act="shareAll" style="display:block;margin:16px auto 8px;background:#25D366;color:#fff;border:0;border-radius:999px;padding:12px 22px;font-weight:700;font-size:15px">📤 All outlets → WhatsApp</button>
    </div>
    ${adminNav('home')}
  </div>`;
};

// ---------- MATCH ----------
VIEWS.match = async (r) => {
  const [sumQ, entQ] = await Promise.all([
    sb.from('day_summary').select('*').eq('id', r.dayId).maybeSingle(),
    sb.from('entries').select('*').eq('day_id', r.dayId).order('created_at'),
  ]);
  if (sumQ.error) throw sumQ.error; if (entQ.error) throw entQ.error;
  const d = sumQ.data, ents = entQ.data;
  const [wal, billSet] = await Promise.all([sb.rpc('wallet_balance', { p_outlet: d.outlet_id, p_date: d.date }), billEntrySet(d.outlet_id, d.date)]);
  const expCats = S.cats.filter((c) => c.kind === 'expense' && c.active);
  const group = (title, list) => !list.length ? '' : `<div class="card"><h3>${esc(title)}</h3><div class="list">${list.map((e) => `
    <div class="li">
      <div class="grow"><div class="t">${esc(e.label)}${e.needs_review ? ' <span class="badge st-submitted">new</span>' : ''}</div>
      ${e.kind === 'expense' ? `<select aria-label="Category for ${esc(e.label)}" data-change="setCat" data-id="${e.id}">${expCats.map((c) => `<option value="${c.id}" ${c.id === e.category_id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : `<div class="s">${esc(tagOf(e))}</div>`}
      </div>
      ${billSet.has(e.id) ? `<button class="btn ghost sm" data-act="viewBill" data-entry="${e.id}">🧾 Bill</button>` : ''}
      ${e.proof_path ? `<button class="btn ghost sm" data-act="viewProof" data-path="${esc(e.proof_path)}">📎 Proof</button>` : ''}
      <div class="a">${inr(e.amount)}</div>
    </div>`).join('')}</div></div>`;
  // QSR bills in Dwell POS: its sales come from Dwell automatically
  const isDwell = usesDwell(outletById(d.outlet_id), d.date);
  const dw = isDwell && d.status !== 'locked' ? dwellPart(outletById(d.outlet_id), await dwellFor(d.date)) : null;
  const ppValue = d.petpooja_sales ?? (dw && dw.total != null ? dw.total : '');
  const dwLine = !dw ? '' : dw.error
    ? `<div class="small" style="color:#b42318;margin-top:8px">Dwell: ${esc(dw.error)} <button class="btn ghost sm" data-act="dwellRefresh" data-date="${d.date}">Try again</button></div>`
    : `<div class="small" style="margin-top:8px">From Dwell: <b>${inr(dw.total)}</b> · ${dw.bills} bills${dw.counters?.length > 1 ? ' (' + dw.counters.map((c) => `${esc(c.name.replace(/^Wrapstick-/, ''))} ${inr(c.total)}`).join(', ') + ')' : ''}
        ${!dw.counters?.length && dw.all ? `<br><span style="color:#b42318">Dwell sent no sales for this outlet. Counters Dwell sent: ${dw.all.length ? dw.all.map(esc).join(', ') : 'none'}</span>` : ''}
        ${d.petpooja_sales != null && Number(d.petpooja_sales) !== Number(dw.total) ? ` · <b style="color:#b42318">different from the matched figure</b>` : ''}
        <button class="btn ghost sm" data-act="dwellRefresh" data-date="${d.date}">Refresh</button></div>`;
  const diff = d.difference;
  const pos = posName(d.outlet_id, d.date);
  const res = d.petpooja_sales == null ? '' : `<div class="result ${diff > 0 ? 'r-short' : diff < 0 ? 'r-excess' : 'r-ok'}">
      <div class="k">RESULT</div><div class="v">${esc(diffText(diff))}</div>
      <div class="small">${diff > 0 ? 'Cash missing or an expense not entered.' : diff < 0 ? 'Unbilled sale or a wrong entry.' : `Cash, online and ${esc(pos)} agree.`}</div></div>`;
  const pv = isAdmin() ? (await privList(d.date)).filter((x) => x.place === d.outlet_id && x.date === d.date) : [];
  const wa = `https://wa.me/?text=${encodeURIComponent(dayShareText(d, ents, ppValue, pv))}`;
  const privGroup = pv.length ? `<div class="card privbox" style="max-width:none"><div class="ph">🔒 Private · admin wallet (not in match) · only you see this</div>${pv.map((x) => `<button class="privrow" data-act="privEdit" data-id="${esc(x.id)}" data-m="${d.date.slice(0, 8)}01"><span>${esc(x.label)}${x.note ? ` <span class="muted">· ${esc(x.note)}</span>` : ''}</span><b>${inr(x.amount)}</b></button>`).join('')}</div>` : '';
  const locked = d.status === 'locked';
  return `<div class="screen wide">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
      <div class="grow"><div class="t1">${esc(d.outlet_name)} · Match</div><div class="t2">${esc(fmtDate(d.date))}</div></div>
      ${badge(d.status)}
    </div>
    <div class="body">
      ${d.status === 'open' && outletById(d.outlet_id)?.staff_entry ? `<div class="banner b-note">Staff have not closed this day yet.</div>` : ''}
      ${d.status === 'submitted' ? `<div class="banner b-note">${esc(d.outlet_name)} has closed the day. Enter ${esc(pos)} sales to match.</div>` : ''}
      <div class="card">
        <label class="f" for="pp">${esc(pos)} total sales – ${esc(d.outlet_name)} (₹)</label>
        <div style="display:flex;gap:8px;margin-top:6px">
          <input class="in money" id="pp" type="number" inputmode="decimal" value="${ppValue}" placeholder="0" ${locked ? 'disabled' : ''}>
          ${locked ? '' : `<button class="btn teal" style="width:auto;padding:0 22px;height:66px" data-act="doMatch" data-day="${d.id}">Match</button>`}
        </div>
        ${dwLine}
      </div>
      ${res}
      <div class="card">
        <h3>Sales match</h3>
        <div class="row"><span class="l">Cash in hand (after expenses)</span><span>${inr(d.cash_net)}</span></div>
        <div class="row"><span class="l">+ Paid from today's cash</span><span>${inr(d.cash_expenses)}</span></div>
        <div class="row"><span class="l">+ Online (PP)</span><span>${inr(d.online)}</span></div>
        <div class="row"><span class="l">+ Ownly / aggregator</span><span>${inr(d.aggregator)}</span></div>
        <div class="row"><span class="l">+ Cancelled bills</span><span>${inr(d.cancelled)}</span></div>
        ${S.settings.comp_in_petpooja ? `<div class="row"><span class="l">+ Complimentary</span><span>${inr(d.complimentary)}</span></div>` : ''}
        ${Number(d.credit_given) ? `<div class="row"><span class="l">+ Udhaar given (pay later)</span><span>${inr(d.credit_given)}</span></div>` : ''}
        ${Number(d.credit_received) ? `<div class="row"><span class="l">− Udhaar received (old bills)</span><span>${inr(-Number(d.credit_received))}</span></div>` : ''}
        <div class="hr"></div>
        <div class="row b"><span>${esc(pos)} should show</span><span>${inr(d.expected_sales)}</span></div>
        ${d.petpooja_sales != null ? `<div class="row b"><span>${esc(pos)} shows</span><span>${inr(d.petpooja_sales)}</span></div>` : ''}
      </div>
      <div class="card">
        <h3>Cash & wallet (carried forward)</h3>
        <div class="row"><span class="l">Opening cash (reserve brought forward)</span><span>${inr(d.opening_cash)}</span></div>
        ${locked ? '<div class="small muted">Unlock the day (button at the bottom) to change the opening cash.</div>' : `<button class="btn ghost sm" style="margin:4px 0 6px" data-act="editOpening" data-day="${d.id}" data-v="${d.opening_cash}">✎ Change opening cash</button>`}
        <div class="row"><span class="l">+ Cash in hand (today)</span><span>${inr(d.cash_net)}</span></div>
        ${Number(d.other_income_cash) ? `<div class="row"><span class="l">+ Other income in cash (oil / gatta)</span><span>${inr(d.other_income_cash)}</span></div>` : ''}
        ${Number(d.reserve_expenses) ? `<div class="row"><span class="l">− Paid from reserve cash</span><span>${inr(d.reserve_expenses)}</span></div>` : ''}
        <div class="hr"></div>
        <div class="row b"><span>Closing cash</span><span>${inr(d.closing_cash)}</span></div>
        <div class="row"><span class="l">Wallet balance</span><span>${inr(wal.data ?? 0)}</span></div>
        <div class="row"><span class="l">Wallet spent today</span><span>${inr(d.wallet_expenses)}</span></div>
      </div>
      ${group('Sales', ents.filter((e) => e.kind === 'sale' && e.sub !== 'other'))}
      ${group('Other income — oil / gatta (not in match)', ents.filter((e) => e.kind === 'sale' && e.sub === 'other'))}
      ${group('Adjustments', ents.filter((e) => e.kind === 'adjustment'))}
      ${group("Paid from today's cash (in match)", ents.filter((e) => e.kind === 'expense' && e.mode === 'cash'))}
      ${group('Paid from reserve cash (not in match)', ents.filter((e) => e.kind === 'expense' && e.mode === 'reserve'))}
      ${group('Wallet / bank payments (not in match)', ents.filter((e) => e.kind === 'expense' && !['cash', 'reserve'].includes(e.mode)))}
      ${privGroup}
      ${d.note ? `<div class="banner b-note">Note: ${esc(d.note)}</div>` : ''}
      <div class="btnrow">
        <button class="btn ghost" data-act="openChat" data-outlet="${d.outlet_id}" data-date="${d.date}">Add / edit entries</button>
        <a class="btn ghost" style="display:flex;align-items:center;justify-content:center;text-decoration:none" href="${wa}" target="_blank" rel="noopener">📤 Share to WhatsApp</a>
        ${locked ? `<button class="btn ghost" data-act="unlock" data-day="${d.id}">Unlock</button>`
                 : (d.petpooja_sales != null ? `<button class="btn" data-act="lock" data-day="${d.id}" data-diff="${diff}">${diff ? 'Accept & lock' : 'Lock day'}</button>` : '')}
      </div>
    </div>
  </div>`;
};

// ---------- REPORTS (Phase 1: day list, category totals, CSV) ----------
VIEWS.history = async (r) => {
  const to = r.to || todayIST();
  const from = r.from || to.slice(0, 8) + '01';
  const outletId = r.outlet || '';
  let q = sb.from('day_summary').select('*').gte('date', from).lte('date', to).order('date', { ascending: false }).limit(2000);
  let qe = sb.from('entries').select('date,outlet_id,kind,sub,mode,label,amount,category_id').gte('date', from).lte('date', to).limit(20000);
  if (outletId) { q = q.eq('outlet_id', outletId); qe = qe.eq('outlet_id', outletId); }
  const [dq, eq] = await Promise.all([q, qe]);
  if (dq.error) throw dq.error; if (eq.error) throw eq.error;
  S._report = { days: dq.data, entries: eq.data, from, to };
  const days = dq.data, ents = eq.data;
  const T = (k) => days.reduce((a, d) => a + Number(d[k] || 0), 0);
  const sales = T('cash_net') + T('cash_expenses') + T('online') + T('aggregator');
  const exp = ents.filter((e) => e.kind === 'expense');
  const expTotal = exp.reduce((a, e) => a + Number(e.amount), 0);
  const short = days.filter((d) => d.difference > 0).reduce((a, d) => a + Number(d.difference), 0);
  const excess = days.filter((d) => d.difference < 0).reduce((a, d) => a - Number(d.difference), 0);
  const byCat = {};
  for (const e of exp) { const c = catById(e.category_id); const k = c ? c.grp + ' › ' + c.name : 'Uncategorised'; byCat[k] = (byCat[k] || 0) + Number(e.amount); }
  const catRows = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const comp = ents.filter((e) => e.sub === 'complimentary').reduce((a, e) => a + Number(e.amount), 0);
  return `<div class="screen wide">
    <div class="topbar"><div class="grow"><div class="t1" style="font-size:20px;font-weight:700">Reports</div><div class="t2">${esc(fmtDate(from))} – ${esc(fmtDate(to))}</div></div></div>
    <div class="body">
      <div class="btnrow"><button class="btn teal" data-act="openPL">📊 Generate P&L (month end)</button><button class="btn ghost" data-act="openPLSaved">Last P&L</button></div>
      <div class="card">
        <div class="grid2">
          <div><label class="f" for="r_from">From</label><input class="in" type="date" id="r_from" value="${from}"></div>
          <div><label class="f" for="r_to">To</label><input class="in" type="date" id="r_to" value="${to}"></div>
          <div><label class="f" for="r_outlet">Outlet</label><select class="in" id="r_outlet"><option value="">All outlets</option>${S.outlets.map((o) => `<option value="${o.id}" ${o.id === outletId ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>
        </div>
        <div class="btnrow" style="margin-top:10px">
          <button class="btn teal" data-act="runReport">Show</button>
          <button class="btn ghost" data-act="csvDays">Days → Excel (CSV)</button>
          <button class="btn ghost" data-act="csvEntries">All entries → Excel (CSV)</button>
          ${CONFIG.BILL_SCAN ? '' : '<!--'}<button class="btn ghost" data-act="csvBills">Bill items & prices → Excel (CSV)</button>${CONFIG.BILL_SCAN ? '' : '-->'}
        </div>
      </div>
      <div class="grid2">
        <div class="card"><h3>Sales received</h3><div style="font-size:24px;font-weight:700">${inr(sales)}</div></div>
        <div class="card"><h3>Expenses entered</h3><div style="font-size:24px;font-weight:700">${inr(expTotal)}</div></div>
        <div class="card"><h3>Sales − expenses</h3><div style="font-size:24px;font-weight:700">${inr(sales - expTotal)}</div><div class="small muted">Before Store invoices & salaries (Phase 2–3)</div></div>
        <div class="card" style="background:var(--short-l);color:var(--short)"><h3 style="color:var(--short)">Short / Excess</h3><div style="font-size:22px;font-weight:700">${inr(short)} short</div><div class="small">${inr(excess)} excess</div></div>
      </div>
      <div class="card"><h3>Expenses by category</h3>
        <div class="tablewrap"><table><thead><tr><th>Group › Category</th><th>Amount</th><th>Share</th></tr></thead><tbody>
        ${catRows.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${inr(v)}</td><td>${expTotal ? Math.round(v / expTotal * 100) : 0}%</td></tr>`).join('') || '<tr><td colspan="3" class="muted">No expenses</td></tr>'}
        </tbody>${comp ? `<tfoot><tr><td>Staff food (complimentary, at menu value)</td><td>${inr(comp)}</td><td></td></tr></tfoot>` : ''}</table></div>
      </div>
      <div class="card"><h3>Days</h3>
        <div class="tablewrap"><table>
          <thead><tr><th>Date</th><th class="l">Outlet</th><th class="l">Status</th><th>Should be</th><th>POS sales</th><th>Difference</th><th>Cash exp.</th><th>Wallet exp.</th><th>Closing cash</th></tr></thead>
          <tbody>${days.map((d) => `<tr data-act="openDay" data-day="${d.id}" style="cursor:pointer">
            <td>${esc(fmtDate(d.date))}</td><td class="l">${esc(d.outlet_name)}</td><td class="l">${badge(d.status)}</td>
            <td>${inr(d.expected_sales)}</td><td>${d.petpooja_sales == null ? '—' : inr(d.petpooja_sales)}</td>
            <td style="color:${d.difference > 0 ? 'var(--short)' : d.difference < 0 ? 'var(--excess)' : 'inherit'}">${d.difference == null ? '—' : esc(diffText(d.difference))}</td>
            <td>${inr(d.cash_expenses)}</td><td>${inr(d.wallet_expenses)}</td><td>${inr(d.closing_cash)}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No days in this range</td></tr>'}
          </tbody></table></div>
      </div>
    </div>
    ${adminNav('history')}
  </div>`;
};

// ---------- WALLET ----------
// ---------- 🔒 private payments (owner's admin wallet) ----------
// Kept in admin_settings ("private_pay:YYYY-MM"), which only the owner/admin can read.
// They never touch an outlet's cash or day close; the month-end P&L counts them.
const PRIV_KINDS = { expense: 'Expense (cost of that place)', equipment: 'Machine / equipment (not in profit)', advance: 'Salary advance (not a cost — UJRAT counts salary)', family: 'Family use (not a business cost)' };
const privKey = (d) => 'private_pay:' + String(d).slice(0, 7);
async function privList(month) {
  const { data } = await sb.from('admin_settings').select('value').eq('key', privKey(month)).maybeSingle();
  try { const a = JSON.parse(data?.value || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
async function privSave(month, list) {
  const { error } = await sb.from('admin_settings').upsert({ key: privKey(month), value: JSON.stringify(list) });
  if (error) throw error;
}
const privPlaceName = (id) => id === 'family' ? 'Family' : (outletById(id)?.name || '—');
async function privateCardHtml() {
  if (!isAdmin()) return '';
  const m = monthOf(todayIST());
  const list = (await privList(m)).sort((a, b) => (b.date + b.at).localeCompare(a.date + a.at));
  const tot = list.reduce((a, x) => a + Number(x.amount || 0), 0);
  return `<div class="card"><h3>🔒 Private payments · ${esc(monthName(m))}</h3>
    <div class="small muted" style="margin-bottom:8px">Paid from your admin wallet. Only you see these — not in staff screens or day close. Counted in the month-end P&L.</div>
    <div class="list">${list.map((x) => `<button class="li" data-act="privEdit" data-id="${esc(x.id)}" data-m="${m}"><div class="grow"><div class="t">${esc(x.label)}</div><div class="s">${esc(privPlaceName(x.place))} · ${esc(fmtDate(x.date))} · ${esc((PRIV_KINDS[x.kind] || '').split(' (')[0])}</div></div><div class="a">${inr(x.amount)}</div></button>`).join('') || '<div class="small muted">None this month</div>'}</div>
    ${list.length ? `<div class="row b" style="margin-top:6px"><span>Total</span><span>${inr(tot)}</span></div>` : ''}
    <div class="btnrow" style="margin-top:8px"><button class="btn teal" data-act="privAdd">＋ Private payment</button><button class="btn ghost" data-act="privMonth">Other month</button></div></div>`;
}
function privForm(x, onSave, onDelete) {
  const places = [...S.outlets.filter((o) => o.kind === 'outlet' || /store/i.test(o.name)).map((o) => [o.id, o.name]), ['family', 'Family']];
  openSheet({
    type: 'form', title: x ? 'Private payment' : '🔒 New private payment',
    fields: [
      { key: 'date', label: 'Date', type: 'date', value: x?.date || todayIST() },
      { key: 'place', label: 'For which place', type: 'select', options: places, value: x?.place || places[0]?.[0] },
      { key: 'kind', label: 'What kind', type: 'select', options: Object.entries(PRIV_KINDS), value: x?.kind || 'expense' },
      { key: 'label', label: 'What for (e.g. Raja advance, fryer)', type: 'text', value: x?.label || '' },
      { key: 'amount', label: 'Amount (₹)', type: 'number', value: x?.amount ?? '', money: true },
      { key: 'note', label: 'Note (optional)', type: 'text', value: x?.note || '' },
    ],
    hint: 'Only you can see this.',
    onSave,
    onDelete,
  });
}
VIEWS.wallet = async () => {
  const date = todayIST();
  const outlets = S.outlets.filter((o) => o.kind === 'outlet');
  const bals = await Promise.all(outlets.map((o) => sb.rpc('wallet_balance', { p_outlet: o.id, p_date: date })));
  const [txq, payq] = await Promise.all([
    sb.from('wallet_txns').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }).limit(40),
    sb.from('entries').select('*').eq('kind', 'expense').eq('mode', 'wallet').order('date', { ascending: false }).order('created_at', { ascending: false }).limit(60),
  ]);
  if (txq.error) throw txq.error; if (payq.error) throw payq.error;
  const cbq = await sb.from('cashbook_events').select('id,type,status,info,amount,txn_date,outlet_id,phone,received_at,payload').order('received_at', { ascending: false }).limit(60);
  const cbAll = cbq.error ? [] : cbq.data;
  const cbBad = cbAll.filter((e) => ['held', 'error', 'unverified'].includes(e.status));
  const cbWho = (e) => e.payload?.data?.merchant?.name || e.payload?.data?.upi_remark || e.payload?.data?.note || ({ 'virtual_account.transfer.out': 'Top-up', 'virtual_account.transfer.in': 'Taken back', 'virtual_account.loaded': 'Main account loaded' }[e.type] || e.type);
  const L = S.cbLast;
  const cbCard = cbq.error ? '' : `<div class="card"><h3>CashBook</h3>
    <button class="btn teal" data-act="cbImport" style="margin-bottom:8px">Import CashBook file (Excel)</button>
    <div class="small muted" style="margin-bottom:6px">CashBook → All Reports → Generate New Report → <b>Consolidated Company Account Statement</b> → Excel. Pick the file here. Old rows are skipped, so any date range is fine.</div>
    ${L ? `<div class="banner b-ok small">Last import: <b>${L.added}</b> added · ${L.matched} matched with entries made by hand · ${L.seen_before} already imported${L.to_check ? ` · <b>${L.to_check}</b> need a category (marked ⚠ below)` : ''}${L.held ? ` · ${L.held} on locked days` : ''}${L.errors ? ` · ${L.errors} errors` : ''}</div>` : ''}
    <div class="small muted" style="margin-bottom:6px">${cbAll.length ? `Last message ${esc(new Date(cbAll[0].received_at).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }))}` : 'No message from CashBook yet'}</div>
    ${cbBad.length ? `<div class="list">${cbBad.map((e) => `<div class="li"><div class="grow"><div class="t">${esc(cbWho(e))}</div><div class="s">${esc(outletById(e.outlet_id)?.name || e.phone || '')}${e.txn_date ? ' · ' + esc(fmtDate(e.txn_date)) : ''} · ${esc(e.info || e.status)}</div></div>${e.amount != null ? `<div class="a">${inr(e.amount)}</div>` : ''}${e.status !== 'unverified' ? `<button class="btn sm" data-act="cbRetry" data-id="${esc(e.id)}">Try again</button>` : ''}<button class="btn sm ghost" data-act="cbDismiss" data-id="${esc(e.id)}">Done by hand</button></div>`).join('')}</div>` : (cbAll.length ? '<div class="small" style="color:var(--teal-d)">✓ Everything from CashBook is entered</div>' : '')}
  </div>`;
  return `<div class="screen wide">
    <div class="topbar"><div class="grow"><div class="t1" style="font-size:20px;font-weight:700">Wallets</div><div class="t2">Money issued to outlets for payments</div></div></div>
    <div class="body">
      <div class="tiles">${outlets.map((o, i) => `<button class="tile" data-act="topup" data-id="${o.id}"><div class="name">${esc(o.name)}</div><div class="big">${inr(bals[i].data ?? 0)}</div><div class="sub">Tap to issue money · पैसे दें</div></button>`).join('')}</div>
      ${await privateCardHtml()}
      ${cbCard}
      <div class="card"><h3>Money issued · tap to edit</h3><div class="list">${txq.data.map((t) => `<button class="li" data-act="editWallet" data-id="${t.id}"><div class="grow"><div class="t">${esc(outletById(t.outlet_id)?.name || '')}</div><div class="s">${esc(fmtDate(t.date))}${t.note ? ' · ' + esc(t.note) : ''}</div></div><div class="a" style="color:${t.amount > 0 ? 'var(--teal-d)' : 'var(--short)'}">${t.amount > 0 ? '+' : ''}${inr(t.amount)}</div><span class="s">✎</span></button>`).join('') || '<div class="muted small">Nothing yet</div>'}</div></div>
      <div class="card"><h3>Payments from wallets · tap to edit</h3><div class="list">${payq.data.map((e) => `<button class="li" data-act="editEntry" data-id="${e.id}"><div class="grow"><div class="t">${esc(e.label)}</div><div class="s">${esc(outletById(e.outlet_id)?.name || '')} · ${esc(fmtDate(e.date))} · ${esc(catById(e.category_id)?.name || '')}${e.proof_path ? ' · 📎 proof' : ''}${e.source === 'cashbook' ? ' · CashBook' : ''}${e.needs_review ? ' · ⚠ choose category' : ''}</div></div><div class="a">${inr(e.amount)}</div><span class="s">✎</span></button>`).join('') || '<div class="muted small">No wallet payments yet</div>'}</div></div>
    </div>
    ${adminNav('wallet')}
  </div>`;
};

// ---------- SETTINGS ----------
VIEWS.settings = async (r) => {
  const tab = r.tab || 'buttons';
  const tabs = [['buttons', 'Buttons'], ['categories', 'Categories'], ['parties', 'Parties'], ['people', 'People'], ['attendance', 'Attendance'], ['options', 'Options']];
  let content = '';
  if (tab === 'buttons') {
    content = `<button class="btn teal" data-act="editItemCfg">+ Add button</button>
    <div class="card"><div class="list">${S.items.map((i) => `<button class="li" data-act="editItemCfg" data-id="${i.id}">
      <div class="grow"><div class="t">${esc(i.label)}${i.label_hi ? ' · ' + esc(i.label_hi) : ''}${i.active ? '' : ' <span class="badge st-open">hidden</span>'}</div>
      <div class="s">${esc(i.kind)}${i.sub ? ' / ' + esc(i.sub) : ''} · ${esc(catById(i.category_id)?.name || '—')} · ${esc(i.default_mode)} · ${esc(i.outlet_id ? outletById(i.outlet_id)?.name : 'All outlets')}</div></div>
      <div class="s">#${i.sort}</div></button>`).join('')}</div></div>`;
  } else if (tab === 'categories') {
    content = `<button class="btn teal" data-act="editCatCfg">+ Add category</button>
    <div class="card"><div class="list">${S.cats.map((c) => `<button class="li" data-act="editCatCfg" data-id="${c.id}">
      <div class="grow"><div class="t">${esc(c.name)}${c.name_hi ? ' · ' + esc(c.name_hi) : ''}${c.active ? '' : ' <span class="badge st-open">hidden</span>'}</div>
      <div class="s">${esc(c.grp)} · ${esc(c.kind)}${c.keywords?.length ? ' · ' + esc(c.keywords.slice(0, 6).join(', ')) : ''}</div></div></button>`).join('')}</div></div>`;
  } else if (tab === 'parties') {
    content = `<button class="btn teal" data-act="editPartyCfg">+ Add party / supplier</button>
    <div class="card"><div class="list">${S.parties.map((p) => `<button class="li" data-act="editPartyCfg" data-id="${p.id}">
      <div class="grow"><div class="t">${esc(p.name)}</div><div class="s">${esc(catById(p.category_id)?.name || '—')} · usually ${esc(p.default_mode)}${p.phone ? ' · ' + esc(p.phone) : ''}</div></div></button>`).join('') || '<div class="muted small">No parties yet</div>'}</div></div>`;
  } else if (tab === 'people') {
    const { data, error } = await sb.from('profiles').select('*').order('created_at');
    if (error) throw error;
    S.people = data;
    content = `<button class="btn teal" data-act="addPerson">+ Add staff login</button>
    <div class="card"><div class="list">${data.map((p) => `<button class="li" data-act="editPerson" data-id="${p.user_id}">
      <div class="grow"><div class="t">${esc(p.name || p.login_id)}</div><div class="s">Login: ${esc(p.login_id)} · ${esc(p.role)}${p.outlet_id ? ' · ' + esc(outletById(p.outlet_id)?.name || '') : ''}</div></div>
      ${p.role === 'pending' ? '<span class="badge st-submitted">approve</span>' : ''}</button>`).join('')}</div></div>`;
  } else if (tab === 'attendance') {
    const [{ data, error }, fl] = await Promise.all([
      sb.from('outlet_staff').select('*').order('active', { ascending: false }).order('name'),
      sb.rpc('att_face_list', { p_outlet: null }),
    ]);
    if (error) throw error;
    S.outletStaff = data;
    const faces = new Set((fl.data || []).map((x) => x.staff_id));
    content = `<div class="card"><label class="li" style="cursor:pointer"><div class="grow"><div class="t">Outlet phones can register faces</div><div class="s">ON: the Camp / Kondhwa logins can register anyone (menu ☰ → Register a face); you get an alert for each. Switch OFF when everyone is registered — then only ⭐ staff can.</div></div>
      <input type="checkbox" data-change="setFaceOpen" ${S.settings.face_open ? 'checked' : ''} style="width:24px;height:24px"></label></div>
    <div class="small muted" style="margin-bottom:8px">Camp and Kondhwa share one staff list. Register each face once (at any outlet); when they punch with a selfie, DayClose shows who is where. ⭐ = can register faces on the outlet phone.</div>
    <button class="btn teal" data-act="editAttStaff">+ Add staff</button>
    <div class="card"><div class="list">${data.map((p) => `<div class="li">
      <button class="grow" style="background:none;border:0;text-align:left;padding:0" data-act="editAttStaff" data-id="${p.id}">
        <div class="t">${p.can_register ? '⭐ ' : ''}${esc(p.name)}${p.active ? '' : ' <span class="badge st-open">not working</span>'}</div>
        <div class="s">${faces.has(p.id) ? '✓ face registered' : '✗ no face yet'} · usually ${esc(outletById(p.outlet_id)?.name || '')}</div></button>
      ${p.active ? `<button class="btn ghost sm" data-act="faceRegister" data-id="${p.id}">${faces.has(p.id) ? 'Re-register' : 'Register face'}</button>` : ''}
    </div>`).join('') || '<div class="muted small">No staff yet</div>'}</div></div>`;
  } else {
    const perm = typeof Notification !== 'undefined' ? Notification.permission : 'unsupported';
    content = `<div class="card">
      <h3>Matching</h3>
      <label class="li" style="cursor:pointer"><div class="grow"><div class="t">Petpooja total includes complimentary (staff food) bills</div><div class="s">Turn on only if Petpooja's sales figure counts complimentary bills</div></div>
      <input type="checkbox" data-change="setComp" ${S.settings.comp_in_petpooja ? 'checked' : ''} style="width:24px;height:24px"></label>
    </div>
    <div class="card"><h3>Bills</h3>
      <div class="btnrow"><button class="btn ghost" data-act="openBills">Bills by party</button><button class="btn ghost" data-act="openBillsArchive">Bill photos & space</button></div></div>
    <div class="card"><h3>Alerts on this device</h3>
      <div class="small muted" style="margin-bottom:8px">Status: ${esc(perm)}</div>
      <button class="btn ghost" data-act="enableAlerts">Turn on alerts</button></div>
    <div class="card"><h3>App</h3>
      <div class="small muted" style="margin-bottom:8px">Version ${APP_VERSION} · logged in as ${esc(S.profile.login_id)} (${esc(S.profile.role)})</div>
      <div class="btnrow"><button class="btn ghost" data-act="checkUpdate">Check for update</button><button class="btn danger" data-act="signOut">Logout</button></div></div>`;
  }
  return `<div class="screen wide">
    <div class="topbar"><div class="grow"><div class="t1" style="font-size:20px;font-weight:700">Settings</div></div></div>
    <div class="body">
      <div class="tabs">${tabs.map(([k, l]) => `<button class="${tab === k ? 'on' : ''}" data-act="setTab" data-tab="${k}">${l}</button>`).join('')}</div>
      ${content}
    </div>
    ${adminNav('settings')}
  </div>`;
};

// =====================================================================
// SHEETS
// =====================================================================
const SHEETS = {};

// Add / edit one entry
SHEETS.entry = (s) => {
  const isExp = s.kind === 'expense';
  const isOther = s.kind === 'sale' && s.sub === 'other';
  const isNew = s.isNewItem;
  const { sug, all } = isNew || (s.editId && isExp) ? suggestCats(s.name) : { sug: [], all: [] };
  const chosen = s.catId || (isNew ? sug[0]?.id : null);
  return `<div class="sheet-head"><div class="t">${esc(isNew ? 'New item · नया' : s.label)}</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
    ${isNew ? `
      <label class="f" for="sh_name">What is it for? · किस लिए? (e.g. Marker)</label>
      <input class="in" id="sh_name" data-model="name" value="${esc(s.name || '')}" placeholder="Type name · नाम लिखें" ${s.name ? '' : 'autofocus'}>
      <div class="f">Which category? · कौन सी श्रेणी?</div>
      <div class="catchips" id="catchips">${catChipsHtml(s)}</div>` : ''}
    ${isExp ? `<div class="seg">
      <button class="${s.mode === 'cash' ? 'on' : ''}" data-act="setMode" data-m="cash">Today's cash<small>आज के कैश से</small></button>
      <button class="${s.mode === 'reserve' ? 'on r' : ''}" data-act="setMode" data-m="reserve">Reserve cash<small>पीछे के कैश से</small></button>
      <button class="${s.mode === 'wallet' ? 'on w' : ''}" data-act="setMode" data-m="wallet">Wallet<small>वॉलेट से</small></button>
    </div>
    <div class="small muted" style="margin-top:4px">${s.mode === 'reserve' ? 'Old saved cash (e.g. boneless chicken, Anmol Traders) — not counted in today\'s sales match · आज की बिक्री में नहीं गिना जाएगा' : s.mode === 'wallet' ? 'Paid from the wallet — not counted in today\'s sales match' : 'Paid from today\'s sale cash — counted in the sales match'}</div>` : ''}
    ${isOther ? `<div class="seg">
      <button class="${s.mode === 'cash' ? 'on' : ''}" data-act="setMode" data-m="cash">Cash<small>नकद</small></button>
      <button class="${s.mode !== 'cash' ? 'on' : ''}" data-act="setMode" data-m="online">Online<small>ऑनलाइन</small></button>
    </div>
    <div class="small muted" style="margin-top:4px">Not a food sale — not counted in the Petpooja match · Petpooja मिलान में नहीं गिना जाएगा</div>` : ''}
    <label class="f" for="sh_amt">Amount · रकम (₹)</label>
    <div class="amtrow">
      <input class="in money" id="sh_amt" data-model="amount" type="number" inputmode="decimal" enterkeyhint="done" value="${esc(s.amount || '')}" placeholder="0" ${isNew && !s.name ? '' : 'autofocus'}>
      <button class="btn amtgo" data-act="saveEntry" aria-label="Save">${s.editId ? 'Save' : 'Add'}<small>${s.editId ? 'सेव' : 'जोड़ें'}</small></button>
    </div>
    ${isExp && s.mode === 'wallet' ? proofSectionHtml(s) : ''}
    ${isExp && (CONFIG.BILL_SCAN || s.hasBill) ? billSectionHtml(s) : ''}
    ${s.editId && isExp && !isNew ? `<label class="f" for="sh_cat">Category</label><select class="in" id="sh_cat" data-model="catId">${all.map((c) => `<option value="${c.id}" ${c.id === s.catId ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>` : ''}
    ${s.editId ? `<button class="btn danger" data-act="deleteEntry">Delete · हटाएँ</button>` : ''}`;
};
// ---------- bill photo ----------
const BILL_PROBLEM = {
  blurry: 'Photo is blurry — hold the phone steady · फोटो धुंधली है',
  dark: 'Too dark or shiny — use more light · रोशनी कम है',
  cut_off: 'Part of the bill is cut off — fit the whole bill · पूरा बिल फोटो में लें',
  too_far: 'Bill is too small — move closer · पास से फोटो लें',
  not_a_bill: 'This does not look like a bill · यह बिल नहीं लगता',
  other: 'Could not read the bill · बिल पढ़ा नहीं गया',
};
function billPhotoButtons(label) {
  return `<div class="seg">
    <button data-act="billPick" data-src="billcam">📷 ${label || 'Bill photo · बिल फोटो'}</button>
    <button data-act="billPick" data-src="billgal">Gallery / PDF</button>
  </div>
  <input type="file" accept="image/*" capture="environment" id="billcam" class="hidden">
  <input type="file" accept="image/*" id="billgal" class="hidden">`;
}
function billCardHtml(b, enteredAmount, pick) {
  const total = Number(b.total ?? b.items_total ?? 0);
  const fromItems = Math.round((Number(b.items_total) || 0) + (b.subtotal == null ? (Number(b.tax) || 0) - (Number(b.discount) || 0) : 0));
  const items = b.items || [];
  const sub = [b.bill_no ? 'Bill ' + b.bill_no : '', b.bill_date || ''].filter(Boolean).join(' · ');
  const amtWarn = enteredAmount && total && Math.abs(num(enteredAmount) - total) > 1;
  return `<div class="billcard">
    <div class="bc-h"><div class="grow"><div class="t">${esc(b.party_name || 'Bill')}</div>${sub ? `<div class="s">${esc(sub)}</div>` : ''}</div><div class="amt">${inr(total)}</div></div>
    ${items.length ? `<div class="tablewrap"><table class="bc-t"><thead><tr><th>Item</th><th>Qty</th><th>Rate</th><th>Amt</th></tr></thead><tbody>
      ${items.map((i) => `<tr><td>${esc(i.name)}</td><td>${i.qty ?? ''}${i.unit ? ' ' + esc(i.unit) : ''}</td><td>${i.rate != null ? inr(i.rate) : ''}</td><td>${i.amount != null ? inr(i.amount) : ''}</td></tr>`).join('')}
    </tbody></table></div>` : ''}
    ${Number(b.tax) ? `<div class="row"><span class="l">Tax / GST</span><span>${inr(b.tax)}</span></div>` : ''}
    ${Number(b.discount) ? `<div class="row"><span class="l">Discount</span><span>−${inr(b.discount)}</span></div>` : ''}
    ${b.adds_up === false ? `<div class="banner b-short">Items add up to ${inr(b.items_total)} but the bill says ${inr(b.subtotal ?? b.total)} — which is right? · कौन सा सही है?</div>
      ${pick ? `<div class="seg"><button data-act="${pick.act}" data-v="${fromItems}" ${pick.attr || ''}>Use ${inr(fromItems)} (items)</button><button data-act="${pick.act}" data-v="${total}" ${pick.attr || ''}>Use ${inr(total)} (bill total)</button></div>` : ''}`
      : b.adds_up ? `<div class="small" style="color:var(--teal-d);font-weight:600">✓ Items match the bill total</div>` : ''}
    ${b.confidence === 'low' ? `<div class="banner b-note">Some numbers were hard to read — please check them.</div>` : ''}
    ${amtWarn ? `<div class="banner b-note">Bill total ${inr(total)} · amount entered ${inr(enteredAmount)}</div>` : ''}
    ${b.notes ? `<div class="small muted">${esc(b.notes)}</div>` : ''}
  </div>`;
}
function pagesHtml(pages, pre, err) {
  const n = pages.length;
  return `<div class="pagesbox">
    <div class="f">Bill pages · बिल के पेज: ${n}</div>
    <div class="thumbs">${pages.map((p, k) => `<div class="thumb"><img src="${esc(p.url)}" alt="Page ${k + 1}"><span>${k + 1}</span></div>`).join('')}</div>
    ${err ? `<div class="banner b-short">${esc(err)}</div>` : `<div class="banner b-note">Is there another page? · क्या बिल का अगला पेज है?<br><span class="small">The total is usually on the last page.</span></div>`}
    <div class="seg">
      <button data-act="billPick" data-src="${pre}cam">＋ Next page · अगला पेज</button>
      <button data-act="billPick" data-src="${pre}gal">Gallery / PDF</button>
    </div>
    <button class="btn teal" data-act="${pre === 'scan' ? 'scanRead' : 'billRead'}">✓ Done · हो गया — read ${n} page${n > 1 ? 's' : ''}</button>
    <button class="btn ghost sm" style="align-self:flex-start" data-act="${pre === 'scan' ? 'scanClear' : 'billRemove'}">Start again</button>
  </div>`;
}
// A PDF bill (e.g. emailed / WhatsApp invoice) becomes one picture per page, then is read like photos.
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/';
const isPdf = (f) => /pdf/i.test(f.type) || /\.pdf$/i.test(f.name || '');
async function pdfToImages(file) {
  const pdfjs = await import(PDFJS + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.mjs';
  let doc;
  try { doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise; }
  catch (e) { throw new Error(/password/i.test(e?.message || '') ? 'This PDF has a password — open it, save without password, try again' : 'Could not open the PDF'); }
  const out = [];
  for (let i = 1; i <= Math.min(doc.numPages, 10); i++) {
    const page = await doc.getPage(i);
    const v0 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: Math.min(3, 2000 / Math.max(v0.width, v0.height)) });
    const c = document.createElement('canvas'); c.width = Math.round(vp.width); c.height = Math.round(vp.height);
    const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: ctx, viewport: vp }).promise;
    out.push(await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.92)));
  }
  if (doc.numPages > 10) toast('Only the first 10 pages of the PDF are read');
  return out;
}
async function photosToPages(files0) {
  const out = [];
  const files = [];
  for (const f of files0) { if (isPdf(f)) files.push(...(await pdfToImages(f))); else files.push(f); }
  for (const f of files) {
    const { b64 } = await compressImage(f);                  // sharper copy, only for reading the bill
    const { blob } = await compressImage(f, 1280, 0.6);      // smaller copy that is stored (about half the space)
    out.push({ blob, b64, url: URL.createObjectURL(blob) });
  }
  return out;
}
function billSectionHtml(s) {
  if (s.billBusy) return `<div class="billcard reading"><div class="spin"></div>Reading bill… · बिल पढ़ रहे हैं</div>`;
  if (!s.bill && s.pages?.length) return pagesHtml(s.pages, 'bill', s.billErr);
  if (s.billErr) return `<div class="banner b-short">${esc(s.billErr)}</div>${billPhotoButtons('Retake · फिर से फोटो')}`;
  if (s.bill) return billCardHtml(s.bill, s.amount, s.bill.adds_up === false ? { act: 'billUseTotal' } : null) + `<div class="btnrow"><button class="btn ghost sm" data-act="billPick" data-src="billcam">Retake · फिर से</button><button class="btn ghost sm" data-act="billRemove">Remove bill</button></div>
    <input type="file" accept="image/*" capture="environment" id="billcam" class="hidden"><input type="file" accept="image/*" id="billgal" class="hidden">`;
  if (s.hasBill) return `<button class="btn ghost" data-act="viewBill" data-entry="${s.editId}">🧾 View bill · बिल देखें</button>`;
  return billPhotoButtons();
}
async function compressImage(file, max = 1600, q = 0.78) {
  let img;
  try { img = await createImageBitmap(file); }
  catch { img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('Could not open photo')); i.src = URL.createObjectURL(file); }); }
  const scale = Math.min(1, max / Math.max(img.width, img.height));
  const c = document.createElement('canvas');
  c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', q));
  const b64 = await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(blob); });
  return { blob, b64 };
}
async function invokeReader(pages, tryNo = 0) {
  if (!navigator.onLine) throw new Error('offline');
  try { return await invokeReaderOnce(pages); }
  catch (e) {
    // Google "high demand" / busy: wait and try once more by itself
    if (tryNo < 1 && /busy|high demand|overload|unavailable|try again/i.test(e.message || '')) {
      await new Promise((r) => setTimeout(r, 6000));
      return invokeReader(pages, tryNo + 1);
    }
    throw e;
  }
}
async function invokeReaderOnce(pages) {
  const { data, error } = await sb.functions.invoke('read-bill', { body: { images: pages.map((p) => ({ image: p.b64, mime: 'image/jpeg' })) } });
  if (error) {
    let msg = error.message;
    try { const j = await error.context?.json?.(); if (j?.error) msg = j.error; } catch {}
    if (/not found|404|failed to send/i.test(msg)) msg = 'Bill reader is not set up yet (read-bill function + Gemini key).';
    throw new Error(msg);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}
async function addBillPages(files) {
  const s = S.sheet; if (!s || !files.length) return;
  try {
    const add = await photosToPages(files);
    s.pages = [...(s.pages || []), ...add]; s.bill = null; s.billErr = null;
    if (S.sheet === s) renderSheet();
  } catch (e) { fail(e); }
}
async function readBillPages() {
  const s = S.sheet; if (!s || !s.pages?.length) return;
  s.billErr = null; s.billBusy = true; renderSheet();
  try {
    const data = await invokeReader(s.pages);
    if (!data.usable) {
      s.billErr = (BILL_PROBLEM[data.problem] || BILL_PROBLEM.other) + (data.problem_detail ? ` (${data.problem_detail})` : '') + '. Tap "Start again" and take the photos again · दोबारा फोटो लें';
    } else {
      s.bill = data; s.billBlobs = s.pages.map((p) => p.blob);
      const total = Number(data.total ?? data.items_total ?? 0);
      if (total > 0 && !num(s.amount)) s.amount = String(total);
      if (s.isNewItem && !(s.name || '').trim() && data.party_name) s.name = data.party_name;
    }
  } catch (e) {
    s.billErr = isNetErr(e) || e.message === 'offline' ? 'Bill photo needs internet · बिल के लिए इंटरनेट चाहिए' : 'Could not read the bill: ' + e.message;
  } finally {
    if (S.sheet === s) { s.billBusy = false; renderSheet(); }
  }
}
const validDate = (d) => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(Date.parse(d)) ? d : null);
const numOrNull = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
async function attachBill(entry, s) {
  const b = s.bill;
  const blobs = s.billBlobs?.length ? s.billBlobs : [s.billBlob];
  const base = `${entry.outlet_id}/${entry.date}/${uid()}`;
  const paths = [];
  for (let k = 0; k < blobs.length; k++) {
    const pth = blobs.length > 1 ? `${base}-p${k + 1}.jpg` : `${base}.jpg`;
    const up = await sb.storage.from('bills').upload(pth, blobs[k], { contentType: 'image/jpeg', upsert: false });
    if (up.error) throw up.error;
    paths.push(pth);
  }
  const path = paths[0];
  const { data: bill, error } = await sb.from('bills').insert({
    entry_id: entry.id || null, outlet_id: entry.outlet_id, date: entry.date,
    party_name: b.party_name || null, party_id: s.partyId || null, bill_no: b.bill_no || null, bill_date: validDate(b.bill_date),
    subtotal: numOrNull(b.subtotal), tax: numOrNull(b.tax), discount: numOrNull(b.discount), total: numOrNull(b.total),
    items_total: numOrNull(b.items_total), adds_up: b.adds_up ?? null, confidence: b.confidence || null, image_path: path, image_paths: paths, raw: b,
  }).select('id').single();
  if (error) throw error;
  const rows = (b.items || []).map((i, k) => ({ bill_id: bill.id, outlet_id: entry.outlet_id, date: entry.date, party_name: b.party_name || null,
    name: String(i.name).slice(0, 200), qty: numOrNull(i.qty), unit: i.unit || null, rate: numOrNull(i.rate), amount: numOrNull(i.amount), sort: k }));
  if (rows.length) { const { error: e2 } = await sb.from('bill_items').insert(rows); if (e2) throw e2; }
  return bill.id;
}
async function insertEntryWithBill(row, s) {
  if (!navigator.onLine) throw new Error('Bill photo needs internet · बिल के लिए इंटरनेट चाहिए');
  row.client_id = uid();
  const { data, error } = await sb.from('entries').insert(row).select('id,outlet_id,date').single();
  if (error) throw error;
  try { await attachBill(data, s); }
  catch (e) { console.error(e); toast('Entry saved, but the bill photo could not be saved: ' + (e.message || e), 5000); }
}
SHEETS.billView = (s) => `<div class="sheet-head"><div class="t">Bill · बिल</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
  ${billCardHtml({ ...s.bill, items: s.items }, null, s.bill.adds_up === false ? { act: 'viewUseTotal' } : null)}
  <button class="btn ghost" data-act="billFix" data-id="${s.bill.id}">✎ Fix items · सुधारें</button>
  ${s.urls?.length ? s.urls.map((u, k) => `${s.urls.length > 1 ? `<div class="f">Page ${k + 1}</div>` : ''}<a href="${esc(u)}" target="_blank" rel="noopener"><img src="${esc(u)}" alt="Bill page ${k + 1}" style="width:100%;border-radius:12px;border:1px solid var(--line)"></a>`).join('') : (s.bill.photos_deleted_at ? `<div class="banner b-note">📦 Photo was downloaded and removed from DayClose. It is in your bundle <b>${esc(s.bill.bundle_name || '')}</b> on your computer.</div>` : '<div class="muted small">Photo not available</div>')}`;

const catText = (s) => [s.name || '', ...((s.bill?.items || []).map((i) => i.name))].join(' ');
function catChipsHtml(s) {
  const { sug, all } = suggestCats(catText(s));
  const chosen = s.catId || sug[0]?.id;
  return all.slice(0, 14).map((c) => `<button class="${c.id === chosen ? 'on' : ''}" data-act="pickCat" data-id="${c.id}">${sug.includes(c) ? '★ ' : ''}${esc(c.name)}</button>`).join('')
    + `<button class="${s.catId === 'ASK' ? 'on' : ''}" data-act="pickCat" data-id="ASK">Not sure – ask manager</button>`;
}

// Close day confirmation
SHEETS.closeDay = (s) => {
  const d = s.d;
  return `<div class="sheet-head"><div class="t">Close day · दिन बंद करें</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
    <div class="row"><span class="l">Cash in hand · नकद</span><b>${inr(d.cash_net)}</b></div>
    <div class="row"><span class="l">Online / PP</span><b>${inr(d.online)}</b></div>
    <div class="row"><span class="l">Ownly</span><b>${inr(d.aggregator)}</b></div>
    <div class="row"><span class="l">Cancelled · कैंसिल</span><b>${inr(d.cancelled)}</b></div>
    <div class="row"><span class="l">Paid from today's cash · आज के कैश से</span><b>${inr(d.cash_expenses)}</b></div>
    <div class="hr"></div>
    <div class="row b"><span>Total sales · कुल बिक्री</span><span>${inr(d.expected_sales)}</span></div>
    <div class="small muted" style="margin:6px 0 2px">Not in sales · बिक्री में नहीं:</div>
    <div class="row"><span class="l">Paid from reserve cash · पीछे के कैश से</span><b>${inr(d.reserve_expenses)}</b></div>
    <div class="row"><span class="l">Paid from wallet · वॉलेट से</span><b>${inr(d.wallet_expenses)}</b></div>
    ${Number(d.other_income_cash) + Number(d.other_income_online) ? `<div class="row"><span class="l">Oil / Gatta sale · तेल / गत्ता</span><b>${inr(Number(d.other_income_cash) + Number(d.other_income_online))}</b></div>` : ''}
    ${d.cash_net === 0 ? `<div class="banner b-short">Cash in hand is ₹0. Did you forget to add "Cash"? · "Cash" डालना भूल गए?</div>` : ''}
    <button class="btn teal" data-act="confirmClose">Send to manager · मैनेजर को भेजें</button>`;
};

// Simple read-only sheet
SHEETS.info = (s) => `<div class="sheet-head"><div class="t">${esc(s.title)}</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
  <div style="max-height:65vh;overflow:auto">${s.body}</div>`;

// Generic form
SHEETS.form = (s) => `<div class="sheet-head"><div class="t">${esc(s.title)}</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
  ${s.fields.map((f) => {
    const id = 'ff_' + f.key;
    if (f.type === 'check') return `<label class="li" style="cursor:pointer"><div class="grow t">${esc(f.label)}</div><input type="checkbox" id="${id}" ${f.value ? 'checked' : ''} style="width:24px;height:24px"></label>`;
    if (f.type === 'select') return `<label class="f" for="${id}">${esc(f.label)}</label><select class="in" id="${id}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(v) === String(f.value ?? '') ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    return `<label class="f" for="${id}">${esc(f.label)}</label><input class="in ${f.money ? 'money' : ''}" id="${id}" type="${f.type || 'text'}" ${f.type === 'number' ? 'inputmode="decimal"' : ''} value="${esc(f.value ?? '')}" placeholder="${esc(f.placeholder || '')}" ${f.autofocus ? 'autofocus' : ''}>`;
  }).join('')}
  ${s.hint ? `<div class="banner b-note">${esc(s.hint)}</div>` : ''}
  <button class="btn teal" data-act="formSave">${esc(s.saveLabel || 'Save')}</button>
  ${s.onDelete ? `<button class="btn danger" data-act="formDelete">${esc(s.deleteLabel || 'Delete')}</button>` : ''}`;
function readForm() {
  const v = {};
  for (const f of S.sheet.fields) {
    const el = $('#ff_' + f.key); if (!el) continue;
    v[f.key] = f.type === 'check' ? el.checked : f.type === 'number' ? (el.value === '' ? null : num(el.value)) : el.value.trim();
  }
  return v;
}
const KIND_OPTS = [['expense', 'Expense'], ['sale', 'Sale'], ['adjustment', 'Adjustment']];
const SUB_OPTS = [['', '— (expenses)'], ['cash', 'Sale: cash in hand'], ['online', 'Sale: online'], ['aggregator', 'Sale: aggregator (bank next day)'], ['cancel', 'Adjustment: cancelled bill'], ['complimentary', 'Adjustment: complimentary'], ['other', 'Other income: oil / gatta (not in match)']];
const MODE_OPTS = [['cash', "Today's cash"], ['reserve', 'Reserve cash (old cash)'], ['wallet', 'Wallet'], ['online', 'Online / bank'], ['none', 'None']];
const outletOpts = (allLabel) => [['', allLabel], ...S.outlets.map((o) => [o.id, o.name])];
const catOpts = (kind) => [['', '—'], ...S.cats.filter((c) => !kind || c.kind === kind).map((c) => [c.id, c.name])];

// =====================================================================
// ACTIONS
// =====================================================================
const ACT = {};
ACT.privAdd = () => privForm(null, async (v) => {
  if (!v.date) throw new Error('Choose the date');
  if (!(num(v.amount) > 0)) throw new Error('Enter the amount');
  if (!(v.label || '').trim()) throw new Error('Write what it was for');
  const m = monthOf(v.date), list = await privList(m);
  list.push({ id: uid(), date: v.date, place: v.place, kind: v.kind, label: v.label.trim(), amount: num(v.amount), note: v.note || '', at: new Date().toISOString() });
  await privSave(m, list);
});
ACT.privEdit = async (el) => {
  const m = el.dataset.m, list = await privList(m), x = list.find((y) => y.id === el.dataset.id); if (!x) return;
  privForm(x, async (v) => {
    if (!(num(v.amount) > 0)) throw new Error('Enter the amount');
    const rest = list.filter((y) => y.id !== x.id);
    const nx = { ...x, date: v.date, place: v.place, kind: v.kind, label: (v.label || '').trim(), amount: num(v.amount), note: v.note || '' };
    if (monthOf(v.date) === m) { await privSave(m, [...rest, nx]); }
    else { await privSave(m, rest); const l2 = await privList(monthOf(v.date)); await privSave(monthOf(v.date), [...l2, nx]); }
  }, async () => {
    if (!confirm('Delete this private payment?')) throw new Error('Cancelled');
    await privSave(m, list.filter((y) => y.id !== x.id));
  });
};
ACT.privMonth = async () => {
  const months = []; let d = monthOf(todayIST());
  for (let i = 0; i < 12; i++) { months.push(d); d = monthOf(addDays(d, -1)); }
  const rows = [];
  for (const mm of months.slice(0, 6)) { const l = await privList(mm); if (l.length) rows.push(`<div class="hr"></div><b>${esc(monthName(mm))}</b>` + l.map((x) => `<button class="li" data-act="privEdit" data-id="${esc(x.id)}" data-m="${mm}"><div class="grow"><div class="t">${esc(x.label)}</div><div class="s">${esc(privPlaceName(x.place))} · ${esc(fmtDate(x.date))}</div></div><div class="a">${inr(x.amount)}</div></button>`).join('')); }
  openSheet({ type: 'info', title: '🔒 Private payments · last 6 months', body: rows.join('') || '<div class="muted">None</div>' });
};

ACT.back = () => history.back();
ACT.nav = (el) => go(el.dataset.to, el.dataset.to === 'home' ? { date: todayIST() } : {}, true);
ACT.closeSheet = () => closeSheet();
ACT.sheetBg = (el, ev) => { if (ev.target === el) closeSheet(); };

// ---- login
ACT.toggleSignup = () => go('login', { signup: !S.route.signup }, true);
ACT.doLogin = async () => {
  const id = $('#lg_id').value, pin = $('#lg_pin').value;
  if (!id || !pin) return toast('Enter login ID and PIN');
  const { error } = await sb.auth.signInWithPassword({ email: toEmail(id), password: pin });
  if (error) return toast(/invalid/i.test(error.message) ? 'Wrong ID or PIN · गलत ID या PIN' : error.message);
  afterLogin();
};
ACT.doSignup = async () => {
  const name = $('#lg_name').value.trim(), id = $('#lg_id').value.trim(), pin = $('#lg_pin').value;
  if (!name || !id || pin.length < 6) return toast('Fill name, ID and a 6-digit PIN');
  const { data, error } = await sb.auth.signUp({ email: toEmail(id), password: pin, options: { data: { name } } });
  if (error) return toast(error.message);
  if (!data.session) return toast('Account made. In Supabase, turn OFF "Confirm email", then login.', 6000);
  afterLogin();
};
ACT.recheck = () => afterLogin();
ACT.signOut = async () => {
  if (!confirm('Logout from this phone? · इस फ़ोन से लॉगआउट करें?')) return;
  if (S.sheet) closeSheet(true);
  await dropPushSub();
  try { localStorage.removeItem(BOOT_KEY); } catch {} await sb.auth.signOut(); S.profile = null; if (chan) sb.removeChannel(chan); go('login', {}, true); };

// ---- staff chat
ACT.chatDay = async (el) => {
  const r = S.route, date = addDays(r.date, Number(el.dataset.n));
  if (date > todayIST()) return;
  openChat(r.outletId, date, true);
};
ACT.pickItem = (el) => {
  const it = S.items.find((i) => i.id === el.dataset.id);
  startEntry(it, '');
};
function startEntry(it, amount) {
  if (it.sub === 'credit') return startCredit(it, amount);
  openSheet({
    type: 'entry', itemId: it.id, label: it.label + (it.label_hi ? ' · ' + it.label_hi : ''),
    kind: it.kind, sub: it.sub, catId: it.category_id, partyId: it.party_id,
    mode: it.kind === 'expense' ? (['wallet', 'reserve'].includes(it.default_mode) ? it.default_mode : 'cash') : (it.sub === 'other' ? (it.default_mode === 'online' ? 'online' : 'cash') : it.sub === 'cash' ? 'cash' : it.kind === 'sale' ? 'online' : 'none'),
    amount: amount || '',
  });
}
// ---- Udhaar: customer will pay later
function startCredit(it, amount) {
  const r = S.route;
  openSheet({
    type: 'form', title: '📒 Udhaar · उधार (pay later)',
    fields: [
      { key: 'name', label: 'Customer name · ग्राहक का नाम', type: 'text', value: '' },
      { key: 'amount', label: 'Amount · रकम (₹)', type: 'number', value: amount || '', money: true },
      { key: 'phone', label: 'Phone (optional) · फ़ोन', type: 'text', value: '' },
    ],
    hint: 'Bill is in Petpooja but money not received yet. Reminder every 3 days until paid. · हर 3 दिन याद दिलाएंगे।',
    onSave: async (v) => {
      const name = (v.name || '').trim();
      if (!name) throw new Error('Write the customer name · नाम लिखें');
      if (!(num(v.amount) > 0)) throw new Error('Enter amount · रकम डालें');
      await saveEntry({ day_id: r.dayId, kind: 'adjustment', sub: 'credit', mode: 'none', quick_item_id: it?.id || null,
        label: 'Udhaar · ' + name, note: (v.phone || '').trim() || null, amount: num(v.amount), source: 'button' });
    },
  });
}
async function creditsOpen(outletId) {
  const { data, error } = await sb.from('credits_open').select('*').eq('outlet_id', outletId).order('date');
  return error ? [] : data;
}
const creditName = (l) => String(l || '').replace(/^Udhaar\s*·\s*/, '');
ACT.creditList = async () => {
  const r = S.route, list = await creditsOpen(r.outletId);
  openSheet({ type: 'info', title: '📒 Udhaar baaki · उधार बाकी', body: list.length ? `<div class="list">${list.map((c) => `
    <div class="li"><div class="grow"><div class="t">${esc(creditName(c.label))}${c.note ? ` <span class="muted small">· ${esc(c.note)}</span>` : ''}</div>
      <div class="s">${esc(fmtDate(c.date))} · ${c.days} din${Number(c.paid) ? ` · paid ${inr(c.paid)} of ${inr(c.amount)}` : ''}</div></div>
      <div style="text-align:right"><div class="a">${inr(c.due)}</div><button class="btn teal sm" style="width:auto;margin-top:4px" data-act="creditPay" data-id="${c.id}">Received ✓</button></div></div>`).join('')}</div>`
    : '<div class="muted">No udhaar pending ✓</div>' });
};
ACT.creditPay = async (el) => {
  const r = S.route, c = (await creditsOpen(r.outletId)).find((x) => x.id === el.dataset.id); if (!c) return toast('Already paid');
  openSheet({
    type: 'form', title: 'Udhaar received · ' + creditName(c.label),
    fields: [
      { key: 'amount', label: 'Amount received (₹)', type: 'number', value: Number(c.due), money: true },
      { key: 'mode', label: 'Paid how · कैसे मिला', type: 'select', options: [['cash', 'Cash · कैश (in drawer)'], ['online', 'Online / PP · ऑनलाइन']], value: 'cash' },
    ],
    hint: "It goes into today's cash or online count. It is not today's sale, so the match takes it off. · आज की बिक्री नहीं।",
    onSave: async (v) => {
      const amt = num(v.amount);
      if (!(amt > 0)) throw new Error('Enter amount');
      if (amt > Number(c.due) + 0.01) throw new Error('More than the udhaar (' + inr(c.due) + ')');
      await saveEntry({ day_id: r.dayId, kind: 'adjustment', sub: 'credit_paid', mode: v.mode === 'online' ? 'online' : 'cash',
        label: 'Udhaar received · ' + creditName(c.label), ref_id: c.id, amount: amt, source: 'button' });
    },
  });
};
ACT.newItem = (el, ev, name = '', amount = '') => openSheet({ type: 'entry', isNewItem: true, kind: 'expense', mode: 'cash', name, amount, catId: null });
ACT.setMode = (el) => { S.sheet.mode = el.dataset.m; renderSheet(); };
ACT.pickCat = (el) => { S.sheet.catId = el.dataset.id; $('#catchips').innerHTML = catChipsHtml(S.sheet); };
ACT.saveEntry = async (el) => {
  const s = S.sheet, r = S.route;
  const amount = num(s.amount);
  if (!(amount > 0)) return toast('Enter amount · रकम डालें');
  if (s.billBusy) return toast('Wait — reading bill… · बिल पढ़ रहे हैं');
  if (s.pages?.length && !s.bill) return toast('Tap "Done, read bill" first, or "Start again" to remove the photos · पहले "हो गया" दबाएँ', 4000);
  const billTotal = s.bill ? Number(s.bill.total ?? s.bill.items_total ?? 0) : 0;
  if (billTotal && Math.abs(billTotal - amount) > 1 && !confirm(`Bill total is ${inr(billTotal)} but amount is ${inr(amount)}. Save anyway? · फिर भी सेव करें?`)) return;
  el.disabled = true;
  try {
    if (s.proofBlob) s.proofPathNew = await uploadProof(s.outletId || r.outletId, s.date || r.date, s.proofBlob);
    if (s.editId) {
      const patch = { amount, mode: s.kind === 'expense' ? s.mode : undefined };
      if (s.proofPathNew) patch.proof_path = s.proofPathNew;
      if (s.kind === 'expense' && s.catId) { patch.category_id = s.catId; patch.needs_review = false; }
      Object.keys(patch).forEach((k) => patch[k] === undefined && delete patch[k]);
      const { data: upd, error } = await sb.from('entries').update(patch).eq('id', s.editId).select('id,outlet_id,date').single();
      if (error) throw error;
      if (s.bill && s.billBlobs?.length) { try { await attachBill(upd, s); } catch (e) { toast('Saved, but bill photo failed: ' + (e.message || e), 5000); } }
    } else if (s.isNewItem) {
      const name = (s.name || '').trim();
      if (!name) { el.disabled = false; return toast('Type what it is for · नाम लिखें'); }
      let catId = s.catId === 'ASK' ? (S.cats.find((c) => c.name === 'Other')?.id || null) : (s.catId || suggestCats(catText(s)).sug[0]?.id);
      if (!catId) { el.disabled = false; return toast('Choose a category · श्रेणी चुनें'); }
      // Save as a button for next time (same name at this outlet → reuse)
      let item = S.items.find((i) => i.label.toLowerCase() === name.toLowerCase() && (!i.outlet_id || i.outlet_id === r.outletId));
      if (!item) {
        const { data, error } = await sb.from('quick_items').insert({
          label: name, kind: 'expense', category_id: catId, default_mode: s.mode, outlet_id: r.outletId,
          keywords: [name.toLowerCase()], sort: 60,
        }).select().single();
        if (!error && data) { S.items.push(data); item = data; }
      }
      const row = { day_id: r.dayId, kind: 'expense', mode: s.mode, category_id: catId, quick_item_id: item?.id || null,
        label: name, amount, source: 'new', needs_review: s.catId === 'ASK' || !isAdmin(), proof_path: s.proofPathNew || null };
      await (s.bill && s.billBlobs?.length ? insertEntryWithBill(row, s) : saveEntry(row));
    } else {
      const row = { day_id: r.dayId, kind: s.kind, sub: s.sub, mode: s.mode, category_id: s.catId, party_id: s.partyId,
        quick_item_id: s.itemId, label: s.label, amount, source: s.source || 'button', proof_path: s.proofPathNew || null };
      await (s.bill && s.billBlobs?.length ? insertEntryWithBill(row, s) : saveEntry(row));
    }
    S.draft = '';
    closeSheet();
    render();
  } catch (e) { el.disabled = false; fail(e); }
};
ACT.editEntry = async (el) => {
  const { data: e, error } = await sb.from('entries').select('*').eq('id', el.dataset.id).single();
  if (error) return fail(error);
  let hasBill = false;
  try { const { data: b } = await sb.from('bills').select('id').eq('entry_id', e.id).limit(1); hasBill = !!(b && b.length); } catch {}
  openSheet({ type: 'entry', editId: e.id, label: e.label, kind: e.kind, sub: e.sub, mode: e.mode, catId: e.category_id, partyId: e.party_id, amount: String(Number(e.amount)), name: e.label, hasBill, proofPath: e.proof_path || null, outletId: e.outlet_id, date: e.date });
};
// Photo picker lives outside the screen, so a screen refresh while the gallery/camera is open can't lose the photo
function pickPhotos({ camera = false, multiple = false } = {}) {
  return new Promise((resolve) => {
    document.getElementById('dc-picker')?.remove();
    const inp = document.createElement('input');
    inp.type = 'file'; inp.accept = camera ? 'image/*' : 'image/*,application/pdf,.pdf'; inp.id = 'dc-picker'; inp.style.display = 'none';
    if (camera) inp.setAttribute('capture', 'environment');
    if (multiple) inp.multiple = true;
    inp.addEventListener('change', () => { S.picking = false; resolve([...(inp.files || [])]); }, { once: true });
    document.body.appendChild(inp);
    S.picking = true; clearTimeout(S._pickT); S._pickT = setTimeout(() => { S.picking = false; }, 180000);
    inp.click();
  });
}
ACT.billPick = async (el) => {
  const src = el.dataset.src || '';
  const files = await pickPhotos({ camera: src.endsWith('cam'), multiple: src.endsWith('gal') });
  if (!files.length) return;
  if (src.startsWith('scan')) addScanPages(files); else addBillPages(files);
};
ACT.billUseTotal = (el) => {
  const v = Number(el.dataset.v); const b = S.sheet.bill;
  b.total = v; if (b.subtotal != null && Math.abs(v - b.items_total) <= 2) b.subtotal = v; b.adds_up = true;
  S.sheet.amount = String(v); renderSheet(); toast('Amount set to ' + inr(v));
};
ACT.billRemove = () => { Object.assign(S.sheet, { bill: null, billBlob: null, billBlobs: null, billErr: null, pages: [] }); renderSheet(); };
ACT.billRead = () => readBillPages();
ACT.viewBillId = (el) => ACT.viewBill(el);
ACT.viewBill = async (el) => {
  const q = sb.from('bills').select('*');
  const { data: bills, error } = await (el.dataset.id ? q.eq('id', el.dataset.id) : q.eq('entry_id', el.dataset.entry)).order('created_at', { ascending: false }).limit(1);
  if (error) return fail(error);
  const bill = bills?.[0]; if (!bill) return toast('No bill photo');
  const [{ data: items }, signed] = await Promise.all([
    sb.from('bill_items').select('*').eq('bill_id', bill.id).order('sort'),
    Promise.all((bill.image_paths?.length ? bill.image_paths : (bill.image_path ? [bill.image_path] : [])).map((pth) => sb.storage.from('bills').createSignedUrl(pth, 600))),
  ]);
  openSheet({ type: 'billView', bill: { ...bill, bill_date: bill.bill_date || '' }, items: items || [], urls: signed.map((x) => x?.data?.signedUrl).filter(Boolean) });
};
ACT.deleteEntry = async () => {
  if (!confirm('Delete this entry? · यह एंट्री हटाएँ?')) return;
  const { error } = await sb.from('entries').delete().eq('id', S.sheet.editId);
  if (error) return fail(error);
  closeSheet(); render();
};
function handleText(text, source = 'text') {
  const { amount, name } = parseText(text);
  if (!name && !amount) return;
  const it = matchItem(name, S.route.outletId);
  if (it) { startEntry(it, amount ? String(amount) : ''); S.sheet.source = source; }
  else ACT.newItem(null, null, name.charAt(0).toUpperCase() + name.slice(1), amount ? String(amount) : '');
  $('#freetext') && ($('#freetext').value = '');
  S.draft = '';
  const b = $('#micbtn'); if (b) b.innerHTML = ICON.mic;
}
let recog = null;
ACT.micOrSend = () => {
  const text = ($('#freetext')?.value || '').trim();
  if (text) return handleText(text, 'text');
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) { $('#freetext')?.focus(); return toast('Use the 🎤 on your keyboard to speak · कीबोर्ड का माइक दबाएँ', 3500); }
  if (S.recording && recog) { recog.stop(); return; }
  recog = new SR(); recog.lang = 'hi-IN'; recog.interimResults = false; recog.maxAlternatives = 1;
  recog.onresult = (e) => { const t = e.results[0][0].transcript; toast('“' + t + '”'); handleText(t, 'voice'); };
  recog.onerror = (e) => toast(e.error === 'not-allowed' ? 'Allow microphone · माइक की अनुमति दें' : 'Could not hear · फिर बोलें');
  recog.onend = () => { S.recording = false; $('#micbtn')?.classList.remove('rec'); };
  S.recording = true; $('#micbtn')?.classList.add('rec'); toast('Speak now · अब बोलें', 1500);
  recog.start();
};
ACT.closeDay = async () => {
  const { data, error } = await sb.from('day_summary').select('*').eq('id', S.route.dayId).single();
  if (error) return fail(error);
  if (!data.entry_count) return toast('No entries yet · अभी कोई एंट्री नहीं');
  if (obGet().some((e) => e.day_id === S.route.dayId)) return toast('Some entries are waiting for internet ⏳');
  openSheet({ type: 'closeDay', d: { ...data, cash_net: Number(data.cash_net) } });
};
ACT.confirmClose = async (el) => {
  el.disabled = true;
  const { error } = await sb.rpc('submit_day', { p_day: S.route.dayId });
  if (error) { el.disabled = false; return fail(error); }
  closeSheet(); toast('Sent to manager ✓ · मैनेजर को भेज दिया'); render();
};

ACT.facePunch = async (el) => {
  const outletId = el.dataset.outlet;
  const list = (S.att?.staff || []).map((p) => ({ id: p.id, name: p.name }));
  (await face()).facePunch({ sb, outletId, staffList: list, onDone: () => { attCache.clear(); refresh(); } });
};
ACT.faceRegister = async (el) => {
  const p = (S.outletStaff || S.att?.staff || []).find((x) => x.id === el.dataset.id);
  if (!p) return;
  closeSheet();
  (await face()).faceRegister({ sb, person: { id: p.id, name: p.name }, needRegistrar: !isAdmin() && !S.settings.face_open, onDone: () => { attCache.clear(); refresh(); } });
};
ACT.staffFaceList = async () => {
  const att = await attLoad(todayIST(), true, true);
  S.att = att;
  openSheet({ type: 'faceList' });
};
ACT.attOpen = async (el) => {
  const date = el.dataset.date || todayIST();
  S.att = await attLoad(date, true, true);
  openSheet({ type: 'attDetail', date });
};
ACT.attMark = async (el) => {
  const p = S.att.staff.find((x) => x.id === el.dataset.id);
  const cur = p?.mark === el.dataset.s;
  const { error } = await sb.rpc('att_mark', { p_staff: el.dataset.id, p_date: S.sheet.date, p_status: cur ? '' : el.dataset.s });
  if (error) return toast(error.message);
  attCache.clear(); S.att = await attLoad(S.sheet.date, true, true); renderSheet(); refresh();
};
ACT.attDecide = async (el) => {
  const { error } = await sb.rpc('att_punch_decide', { p_id: el.dataset.id, p_ok: el.dataset.ok === '1' });
  if (error) return toast(error.message);
  attCache.clear(); S.att = await attLoad(S.sheet.date, true, true); renderSheet(); refresh();
};
ACT.attManual = (el) => {
  const p = S.att.staff.find((x) => x.id === el.dataset.id);
  const date = S.sheet.date;
  openSheet({
    type: 'form', title: 'Add punch by hand · ' + p.name,
    fields: [
      { key: 'outlet', label: 'Where', type: 'select', options: S.outlets.filter((o) => o.kind === 'outlet').map((o) => [o.id, o.name]), value: p.where || p.outlet_id },
      { key: 'kind', label: 'In or out', type: 'select', options: [['in', 'IN (came)'], ['out', 'OUT (left)']], value: p.where && !p.outAt ? 'out' : 'in' },
      { key: 'time', label: 'Time (24h, e.g. 10:30 or 22:30)', value: new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: CONFIG.TIMEZONE }) },
    ],
    onSave: async (v) => {
      if (!/^\d{1,2}:\d{2}$/.test(v.time)) throw new Error('Time like 10:30');
      const { error } = await sb.rpc('att_punch_manual', { p_staff: p.id, p_outlet: v.outlet, p_date: date, p_kind: v.kind, p_time: v.time });
      if (error) throw error;
    },
  });
};
ACT.editAttStaff = (el) => {
  const p = (S.outletStaff || []).find((x) => x.id === el.dataset.id) || { outlet_id: S.outlets.find((o) => String(o.code).toUpperCase() === 'CAMP')?.id, active: true, sort: 0, can_register: false };
  openSheet({
    type: 'form', title: p.id ? 'Edit staff' : 'Add staff',
    fields: [
      { key: 'name', label: 'Name', value: p.name, autofocus: !p.id },
      { key: 'outlet_id', label: 'Usually works at', type: 'select', options: staffOutletOpts(), value: p.outlet_id },
      { key: 'can_register', label: '⭐ Can register faces on the outlet phone', type: 'check', value: p.can_register },
      { key: 'active', label: 'Working', type: 'check', value: p.active },
    ],
    hint: p.id ? 'Someone who left: untick "Working". Their past punches stay.' : 'After saving, tap "Register face" next to the name.',
    onSave: async (v) => {
      if (!v.name) throw new Error('Name needed');
      const row = { name: v.name, outlet_id: v.outlet_id, can_register: v.can_register, active: v.active };
      const { error } = p.id ? await sb.from('outlet_staff').update(row).eq('id', p.id) : await sb.from('outlet_staff').insert(row);
      if (error) throw error;
    },
    onDelete: p.id ? async () => {
      if (!confirm('Delete ' + p.name + '\'s registered face? They will need to register again.')) return;
      const { error } = await sb.rpc('att_face_forget', { p_staff: p.id }); if (error) throw error;
    } : null,
    deleteLabel: 'Forget face',
  });
};
ACT.staffMenu = () => openSheet({ type: 'staffMenu' });
SHEETS.attDetail = (s) => {
  const att = S.att;
  const rows = att.staff.map((p) => `<div class="attrow"><div class="an"><div>${esc(p.name)}${p.face ? '' : ' <span class="badge st-open">no face</span>'}</div>
      <div class="s" style="font-weight:400;font-size:12px;color:var(--muted);white-space:normal">${esc(attPersonLine(p) || (attAbsentAfterNoon(s.date) ? 'Absent — no punch' : 'Not in yet'))}</div>
      ${p.pending.map((x) => `<div class="pend">⏳ ${x.kind.toUpperCase()} ${hhmm(x.at)} at ${esc(outletById(x.outlet_id)?.name || '')} — face not recognised
        <button class="btn sm" data-act="attDecide" data-id="${x.id}" data-ok="1">OK</button><button class="btn ghost sm" data-act="attDecide" data-id="${x.id}" data-ok="0">Reject</button></div>`).join('')}</div>
    <div class="ab">${['P', 'A', 'O'].map((k) => `<button class="${p.mark === k ? 'on ' + k : ''}" data-act="attMark" data-id="${p.id}" data-s="${k}">${k === 'P' ? 'Present' : k === 'A' ? 'Absent' : 'Off'}</button>`).join('')}
      <button data-act="attManual" data-id="${p.id}" title="Add punch by hand">＋</button></div></div>`).join('');
  return `<div class="sheet-head"><div class="t">Staff · ${esc(fmtDate(s.date))}</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
    <div class="small muted" style="margin-bottom:6px">Punches come from the selfie. Present / Absent / Off and ＋ are only for when a phone or face check fails.</div>
    <div class="attcard" style="max-height:none;border:0;padding:0">${rows}</div>`;
};
SHEETS.faceList = () => {
  const reg = S.profile && S.att.staff;
  return `<div class="sheet-head"><div class="t">Register a face · चेहरा रजिस्टर</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
    <div class="small muted" style="margin-bottom:8px">${S.settings.face_open ? 'Tap a name, then that person looks at the camera and follows the moves. The owner gets an alert.' : 'Only ⭐ staff can register faces. First the ⭐ person\'s face is checked, then the new person\'s. The owner gets an alert.'}</div>
    <div class="list">${reg.map((p) => `<button class="li" data-act="faceRegister" data-id="${p.id}"><div class="grow"><div class="t">${p.can_register ? '⭐ ' : ''}${esc(p.name)}</div><div class="s">${p.face ? '✓ registered — tap to register again' : '✗ not registered'}</div></div></button>`).join('')}</div>`;
};
SHEETS.staffMenu = () => `<div class="sheet-head"><div class="t">${esc(S.profile.name || 'Menu')}</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
  <button class="btn teal" data-act="staffCount">Stock count · स्टॉक गिनती</button>
  <button class="btn ghost" data-act="staffScan">📷 Scan supplier bill · बिल स्कैन</button>
  ${S.att?.on ? '<button class="btn ghost" data-act="staffFaceList">🙂 Register a face · चेहरा रजिस्टर</button>' : ''}
  <button class="btn ghost" data-act="enableAlerts">Turn on alerts · अलर्ट चालू करें</button>
  <button class="btn danger" data-act="signOut">Logout · लॉगआउट (change phone / outlet)</button>
  <div class="small muted center">DayClose v${APP_VERSION} · ${esc(S.profile.login_id)}</div>`;

// ---- admin home / match
// one WhatsApp message with the day's sales of every outlet
function allOutletsText() {
  const { date, data } = S.homeDays || { date: todayIST(), data: [] };
  const by = Object.fromEntries((data || []).map((d) => [d.outlet_id, d]));
  const num = (v) => Number(v || 0);
  const lines = [`*Day Close · ${fmtDate(date)}*`, ''];
  let tSale = 0, tCash = 0, tOnline = 0, tExp = 0;
  for (const o of S.outlets.filter((x) => x.kind === 'outlet')) {
    const d = by[o.id];
    let sale = d && d.petpooja_sales != null ? num(d.petpooja_sales) : null, note = '';
    if (sale == null && hasLiveSales(o, date)) {
      const w = dwellPart(o, dwellCache.get(date));
      if (w && !w.error && w.total != null) { sale = num(w.total); note = date === todayIST() ? ' (live)' : ''; }
    }
    if (sale == null && d && num(d.expected_sales)) { sale = num(d.expected_sales); note = ' (as entered)'; }
    const cash = num(d?.cash_net), online = num(d?.online);
    const exp = num(d?.cash_expenses) + num(d?.wallet_expenses) + num(d?.reserve_expenses);
    tSale += sale || 0; tCash += cash; tOnline += online; tExp += exp;
    lines.push(`*${o.name}*  (${posName(o.id, date)})`);
    lines.push(`Sale - ${sale == null ? 'not yet' : inr(sale)}${note}`);
    if (cash) lines.push(`Cash - ${inr(cash)}`);
    if (online) lines.push(`Online - ${inr(online)}`);
    if (exp) lines.push(`Expenses - ${inr(exp)}`);
    const diff = num(d?.difference);
    if (d && d.difference != null && diff) lines.push(diff > 0 ? `Short - ${inr(diff)}` : `Excess - ${inr(-diff)}`);
    if (d && d.status === 'locked') lines.push('✅ Locked');
    lines.push('');
  }
  lines.push(`*Total sale - ${inr(tSale)}*`);
  if (tCash) lines.push(`Total cash - ${inr(tCash)}`);
  if (tOnline) lines.push(`Total online - ${inr(tOnline)}`);
  if (tExp) lines.push(`Total expenses - ${inr(tExp)}`);
  return lines.join('\n');
}
ACT.shareAll = () => { window.open('https://wa.me/?text=' + encodeURIComponent(allOutletsText()), '_blank'); };
ACT.homeDay = (el) => { const d = addDays(S.route.date || todayIST(), Number(el.dataset.n)); if (d <= todayIST()) go('home', { date: d }, true); };
ACT.openOutlet = async (el) => {
  const { data, error } = await sb.rpc('open_day', { p_outlet: el.dataset.id, p_date: S.route.date || todayIST() });
  if (error) return fail(error);
  const o = outletById(el.dataset.id);
  if (!o.staff_entry && data.status === 'open') go('chat', { outletId: o.id, date: data.date, dayId: data.id });
  else go('match', { dayId: data.id });
};
ACT.openMatch = (el) => go('match', { dayId: el.dataset.day });
ACT.openDay = (el) => go('match', { dayId: el.dataset.day });
ACT.openChat = (el) => openChat(el.dataset.outlet, el.dataset.date);
// ---- Dwell POS (QSR): sales total from the dwell-sales server function ----
const dwellCache = new Map();
async function dwellFor(date, fresh = false) {
  const c = dwellCache.get(date);
  if (c && !fresh && (date !== todayIST() || Date.now() - c.at < 120000)) return c;
  let out;
  try {
    const { data, error } = await sb.functions.invoke('dwell-sales', { body: { date } });
    if (error) {
      let msg = error.message;
      try { msg = (await error.context.json()).error || msg; } catch (_) {}
      out = { error: msg };
    } else out = data;
  } catch (e) { out = { error: String(e.message || e) }; }
  if (!out.error) { out.at = Date.now(); dwellCache.set(date, out); }
  return out;
}
// Live sales on the Today tiles (Dwell for QSR now; Petpooja outlets later when its API comes)
let liveTimer = null;
const hasLiveSales = (o, date) => usesDwell(o, date || todayIST());
function liveHtml(o, date) {
  const w = dwellPart(o, dwellCache.get(date));
  const today = date === todayIST();
  if (!w) return `<span class="lv-k">${today ? '● Live sales' : 'Dwell sales'}</span><span class="lv-s">loading…</span>`;
  const t = new Date(w.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: CONFIG.TIMEZONE });
  const none = !w.counters?.length && w.all ? `<span class="lv-s" style="color:#b42318">not in Dwell's list: ${w.all.length ? w.all.map(esc).join(', ') : 'no counters'}</span>` : '';
  return `<span class="lv-k">${today ? '● Live sales' : 'Dwell sales'}</span><span class="lv-v">${inr(w.total)}</span><span class="lv-s">${w.bills} bills${today ? ' · ' + esc(t) : ''}</span>${none}`;
}
async function loadLiveSales(date, fresh = false) {
  if (!isAdmin()) return;
  for (const o of S.outlets.filter((x) => hasLiveSales(x, date))) {
    const w = await dwellFor(date, fresh);
    const el = document.getElementById('live-' + o.id);
    if (!el) continue;
    el.innerHTML = w.error ? `<span class="lv-k">Dwell</span><span class="lv-s">not available</span>` : liveHtml(o, date);
  }
}
ACT.dwellRefresh = (el) => { dwellCache.delete(el.dataset.date); refresh(); };
ACT.doMatch = async (el) => {
  const v = $('#pp').value;
  if (v === '') return toast('Enter the sales total');
  el.disabled = true;
  const { error } = await sb.rpc('match_day', { p_day: el.dataset.day, p_petpooja: num(v) });
  el.disabled = false;
  if (error) return fail(error);
  toast('Result sent to outlet ✓'); refresh();
};
ACT.editOpening = (el) => openSheet({
  type: 'form', title: 'Opening cash', fields: [{ key: 'amt', label: 'Opening cash (₹)', type: 'number', value: Number(el.dataset.v), money: true, autofocus: true }],
  hint: 'Normally this is yesterday\'s closing cash. Change it only for the first day or a correction.',
  onSave: async (v) => { const { error } = await sb.rpc('set_opening', { p_day: el.dataset.day, p_amount: v.amt || 0 }); if (error) throw error; },
});
ACT.lock = (el) => {
  const diff = Number(el.dataset.diff);
  if (!diff) return doLock(el.dataset.day, null);
  openSheet({ type: 'form', title: `Accept ${diffText(diff)}?`, fields: [{ key: 'note', label: 'Reason / note (optional)', value: '', autofocus: true }],
    hint: 'The difference stays recorded in reports.', saveLabel: 'Accept & lock',
    onSave: async (v) => doLock(el.dataset.day, v.note || null, true) });
};
async function doLock(day, note, fromSheet) {
  const { error } = await sb.rpc('lock_day', { p_day: day, p_note: note });
  if (error) { if (fromSheet) throw error; return fail(error); }
  if (!fromSheet) { toast('Day locked ✓'); refresh(); }
}
ACT.unlock = async (el) => { const { error } = await sb.rpc('unlock_day', { p_day: el.dataset.day }); if (error) return fail(error); refresh(); };

// ---- reports
ACT.runReport = () => go('history', { from: $('#r_from').value, to: $('#r_to').value, outlet: $('#r_outlet').value }, true);
function downloadCSV(name, rows) {
  const csv = rows.map((r) => r.map((c) => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
  const blob = new Blob(['﻿' + csv], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
ACT.csvDays = () => {
  const R = S._report; if (!R) return;
  downloadCSV(`DayClose_days_${R.from}_to_${R.to}.csv`, [
    ['Date', 'Outlet', 'Status', 'Opening cash', 'Cash in hand', 'Paid from today\'s cash', 'Online', 'Aggregator', 'Cancelled', 'Complimentary', 'Paid from reserve cash', 'Wallet expenses', 'Should be (Petpooja)', 'Petpooja', 'Difference (+short/-excess)', 'Closing cash', 'Note'],
    ...R.days.map((d) => [d.date, d.outlet_name, d.status, d.opening_cash, d.cash_net, d.cash_expenses, d.online, d.aggregator, d.cancelled, d.complimentary, d.reserve_expenses, d.wallet_expenses, d.expected_sales, d.petpooja_sales, d.difference, d.closing_cash, d.note]),
  ]);
};
ACT.csvEntries = () => {
  const R = S._report; if (!R) return;
  downloadCSV(`DayClose_entries_${R.from}_to_${R.to}.csv`, [
    ['Date', 'Outlet', 'Type', 'Sub-type', 'Paid by', 'Group', 'Category', 'Description', 'Amount'],
    ...R.entries.sort((a, b) => a.date.localeCompare(b.date)).map((e) => { const c = catById(e.category_id); return [e.date, outletById(e.outlet_id)?.name, e.kind, e.sub, e.mode, c?.grp, c?.name, e.label, e.amount]; }),
  ]);
};

ACT.csvBills = async () => {
  const R = S._report; if (!R) return;
  let q = sb.from('bill_items').select('*').gte('date', R.from).lte('date', R.to).order('date').limit(20000);
  const o = $('#r_outlet')?.value; if (o) q = q.eq('outlet_id', o);
  const { data, error } = await q;
  if (error) return fail(error);
  if (!data.length) return toast('No bill items in this range');
  downloadCSV(`DayClose_bill_items_${R.from}_to_${R.to}.csv`, [
    ['Date', 'Outlet', 'Party', 'Item', 'Qty', 'Unit', 'Rate', 'Amount'],
    ...data.map((i) => [i.date, outletById(i.outlet_id)?.name, i.party_name, i.name, i.qty, i.unit, i.rate, i.amount]),
  ]);
};

// ---- wallet
ACT.topup = (el) => openSheet({
  type: 'form', title: `Wallet · ${outletById(el.dataset.id).name}`,
  fields: [
    { key: 'amt', label: 'Amount issued (₹)  — use minus (−) to take back', type: 'number', money: true, autofocus: true },
    { key: 'date', label: 'Date', type: 'date', value: todayIST() },
    { key: 'note', label: 'Note (optional)' },
  ],
  saveLabel: 'Issue money',
  onSave: async (v) => {
    if (!v.amt) throw new Error('Enter amount');
    const { error } = await sb.from('wallet_txns').insert({ outlet_id: el.dataset.id, amount: v.amt, date: v.date || todayIST(), note: v.note || null });
    if (error) throw error;
  },
});

// CashBook Excel → DayClose (the database does the matching; see 17_cashbook_import.sql)
ACT.cbImport = async () => {
  document.getElementById('dc-picker')?.remove();
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = '.xlsx,.xls,.csv'; inp.id = 'dc-picker'; inp.style.display = 'none';
  const file = await new Promise((res) => { inp.addEventListener('change', () => res(inp.files?.[0] || null), { once: true }); document.body.appendChild(inp); inp.click(); });
  if (!file) return;
  toast('Reading the CashBook file…', 8000);
  try {
    const XLSX = await import('https://esm.sh/xlsx@0.18.5');
    const wb = XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]];
    const rows = XLSX.utils.sheet_to_json(ws, { raw: false, defval: null })
      .filter((r) => r['Txn Id'] && r['Type']);
    if (!rows.length || !('Debit' in rows[0] || 'Credit' in rows[0])) throw new Error('This is not the CashBook "Consolidated Company Account Statement" file');
    const tot = { rows: 0, new: 0, seen_before: 0, not_used: 0, added: 0, matched: 0, other_wallet: 0, held: 0, errors: 0, to_check: 0 };
    for (let i = 0; i < rows.length; i += 200) {
      toast(`Importing ${Math.min(i + 200, rows.length)} of ${rows.length}…`, 8000);
      const { data, error } = await sb.rpc('cashbook_import', { p_rows: rows.slice(i, i + 200) });
      if (error) throw error;
      for (const k of Object.keys(tot)) tot[k] += Number(data?.[k] || 0);
    }
    S.cbLast = tot;
    toast(`CashBook: ${tot.added} added, ${tot.matched} matched, ${tot.seen_before} already there`, 5000);
    render();
  } catch (e) { fail(e); }
};
ACT.cbRetry = async (el) => {
  const { data, error } = await sb.rpc('cashbook_retry', { p_event_id: el.dataset.id });
  if (error) return toast(error.message);
  toast(data === 'done' ? 'Entered ✓' : data === 'held' ? 'Day is still locked' : 'Could not enter — see note');
  render();
};
ACT.cbDismiss = async (el) => {
  if (!confirm('Mark this CashBook item as entered by hand?')) return;
  const { error } = await sb.rpc('cashbook_dismiss', { p_event_id: el.dataset.id });
  if (error) return toast(error.message);
  render();
};
ACT.editWallet = async (el) => {
  const { data: t, error } = await sb.from('wallet_txns').select('*').eq('id', el.dataset.id).single();
  if (error) return fail(error);
  openSheet({
    type: 'form', title: `Edit · ${outletById(t.outlet_id)?.name || 'Wallet'}`,
    fields: [
      { key: 'amt', label: 'Amount (₹) — minus (−) means taken back', type: 'number', value: Number(t.amount), money: true },
      { key: 'date', label: 'Date', type: 'date', value: t.date },
      { key: 'note', label: 'Note', value: t.note || '' },
    ],
    onSave: async (v) => {
      if (!v.amt) throw new Error('Enter amount');
      const { error: e2 } = await sb.from('wallet_txns').update({ amount: v.amt, date: v.date || t.date, note: v.note || null }).eq('id', t.id);
      if (e2) throw e2;
    },
    onDelete: async () => {
      if (!confirm('Delete this wallet entry?')) throw new Error('Cancelled');
      const { error: e3 } = await sb.from('wallet_txns').delete().eq('id', t.id); if (e3) throw e3;
    },
  });
};

// ---- settings
ACT.setTab = (el) => go('settings', { tab: el.dataset.tab }, true);
ACT.editItemCfg = (el) => {
  const it = S.items.find((i) => i.id === el.dataset.id) || { kind: 'expense', default_mode: 'cash', sort: 50, active: true, keywords: [] };
  openSheet({
    type: 'form', title: it.id ? 'Edit button' : 'New button',
    fields: [
      { key: 'label', label: 'Name (English)', value: it.label, autofocus: !it.id },
      { key: 'label_hi', label: 'Name (Hindi)', value: it.label_hi },
      { key: 'kind', label: 'Type', type: 'select', options: KIND_OPTS, value: it.kind },
      { key: 'sub', label: 'Sale / adjustment type', type: 'select', options: SUB_OPTS, value: it.sub || '' },
      { key: 'category_id', label: 'Category', type: 'select', options: catOpts(), value: it.category_id },
      { key: 'default_mode', label: 'Usually paid by', type: 'select', options: MODE_OPTS, value: it.default_mode },
      { key: 'outlet_id', label: 'Show at', type: 'select', options: outletOpts('All outlets'), value: it.outlet_id || '' },
      { key: 'keywords', label: 'Words staff may type (comma separated)', value: (it.keywords || []).join(', ') },
      { key: 'sort', label: 'Order (small = first)', type: 'number', value: it.sort },
      { key: 'active', label: 'Show this button', type: 'check', value: it.active },
    ],
    onSave: async (v) => {
      if (!v.label) throw new Error('Name needed');
      const row = { ...v, sub: v.sub || null, category_id: v.category_id || null, outlet_id: v.outlet_id || null, sort: v.sort ?? 50,
        keywords: v.keywords.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) };
      const { error } = it.id ? await sb.from('quick_items').update(row).eq('id', it.id) : await sb.from('quick_items').insert(row);
      if (error) throw error; await loadRef();
    },
    onDelete: it.id ? async () => { const { error } = await sb.from('quick_items').update({ active: false }).eq('id', it.id); if (error) throw error; await loadRef(); } : null,
    deleteLabel: 'Hide button',
  });
};
ACT.editCatCfg = (el) => {
  const c = S.cats.find((x) => x.id === el.dataset.id) || { kind: 'expense', grp: 'Other', sort: 100, active: true, keywords: [] };
  const groups = [...new Set(S.cats.map((x) => x.grp))];
  openSheet({
    type: 'form', title: c.id ? 'Edit category' : 'New category',
    fields: [
      { key: 'name', label: 'Name', value: c.name, autofocus: !c.id },
      { key: 'name_hi', label: 'Hindi name', value: c.name_hi },
      { key: 'grp', label: `P&L group (e.g. ${groups.slice(0, 4).join(', ')})`, value: c.grp },
      { key: 'kind', label: 'Type', type: 'select', options: KIND_OPTS, value: c.kind },
      { key: 'keywords', label: 'Words that suggest this category (comma separated)', value: (c.keywords || []).join(', ') },
      { key: 'sort', label: 'Order', type: 'number', value: c.sort },
      { key: 'active', label: 'Active', type: 'check', value: c.active },
    ],
    onSave: async (v) => {
      if (!v.name) throw new Error('Name needed');
      const row = { ...v, grp: v.grp || 'Other', sort: v.sort ?? 100, keywords: v.keywords.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean) };
      const { error } = c.id ? await sb.from('categories').update(row).eq('id', c.id) : await sb.from('categories').insert(row);
      if (error) throw error; await loadRef();
    },
  });
};
ACT.editPartyCfg = (el) => {
  const p = S.parties.find((x) => x.id === el.dataset.id) || { default_mode: 'cash', active: true };
  openSheet({
    type: 'form', title: p.id ? 'Edit party' : 'New party / supplier',
    fields: [
      { key: 'name', label: 'Party name', value: p.name, autofocus: !p.id },
      { key: 'category_id', label: 'Category', type: 'select', options: catOpts('expense'), value: p.category_id },
      { key: 'default_mode', label: 'Usually paid by', type: 'select', options: [['cash', "Today's cash"], ['reserve', 'Reserve cash (old cash)'], ['wallet', 'Wallet']], value: p.default_mode },
      { key: 'phone', label: 'Phone (optional)', type: 'tel', value: p.phone },
      { key: 'active', label: 'Active', type: 'check', value: p.active },
      ...(p.id ? [] : [{ key: 'button', label: 'Also add a quick button for staff', type: 'check', value: true }]),
    ],
    onSave: async (v) => {
      if (!v.name) throw new Error('Name needed');
      const { button, ...row } = v; row.category_id = row.category_id || null; row.phone = row.phone || null;
      if (p.id) { const { error } = await sb.from('parties').update(row).eq('id', p.id); if (error) throw error; }
      else {
        const { data, error } = await sb.from('parties').insert(row).select().single(); if (error) throw error;
        if (button) { const { error: e2 } = await sb.from('quick_items').insert({ label: data.name, kind: 'expense', category_id: data.category_id, party_id: data.id, default_mode: data.default_mode, keywords: [data.name.toLowerCase().split(' ')[0]], sort: 30 }); if (e2) throw e2; }
      }
      await loadRef();
    },
  });
};
const ROLE_OPTS = () => S.profile.role === 'owner'
  ? [['staff', 'Staff (one outlet)'], ['manager', 'Central manager / accountant'], ['owner', 'Owner / partner'], ['pending', 'Blocked / pending']]
  : [['staff', 'Staff (one outlet)'], ['pending', 'Blocked / pending']];
const staffOutletOpts = () => S.outlets.filter((o) => o.kind === 'outlet').map((o) => [o.id, o.name]);
ACT.addPerson = () => openSheet({
  type: 'form', title: 'Add staff login',
  fields: [
    { key: 'name', label: 'Name', autofocus: true },
    { key: 'login', label: 'Login ID (e.g. camp1)', placeholder: 'camp1' },
    { key: 'pin', label: 'PIN (6 digits)', type: 'tel' },
    { key: 'role', label: 'Role', type: 'select', options: ROLE_OPTS(), value: 'staff' },
    { key: 'outlet', label: 'Outlet (for staff)', type: 'select', options: staffOutletOpts() },
  ],
  hint: 'Give the staff member their Login ID and PIN. They log in once; the phone remembers.',
  saveLabel: 'Create login',
  onSave: async (v) => {
    if (!v.name || !v.login || !/^\d{6,}$/.test(v.pin)) throw new Error('Name, login ID and a 6-digit PIN are needed');
    const tmp = createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'dayclose-tmp' } });
    const { data, error } = await tmp.auth.signUp({ email: toEmail(v.login), password: v.pin, options: { data: { name: v.name } } });
    if (error) throw error;
    if (!data.user || (data.user.identities && !data.user.identities.length)) throw new Error('This login ID already exists');
    const { error: e2 } = await sb.rpc('set_profile', { p_user: data.user.id, p_name: v.name, p_role: v.role, p_outlet: v.outlet || null });
    if (e2) throw e2;
    toast(`Login created: ${v.login} / ${v.pin}`, 5000);
  },
});
ACT.editPerson = (el) => {
  const p = S.people.find((x) => x.user_id === el.dataset.id);
  openSheet({
    type: 'form', title: p.name || p.login_id,
    fields: [
      { key: 'name', label: 'Name', value: p.name },
      { key: 'role', label: 'Role', type: 'select', options: ROLE_OPTS(), value: p.role },
      { key: 'outlet', label: 'Outlet (for staff)', type: 'select', options: staffOutletOpts(), value: p.outlet_id },
    ],
    hint: `Login ID: ${p.login_id}. To change a forgotten PIN, delete the user in Supabase → Authentication and create the login again.`,
    onSave: async (v) => { const { error } = await sb.rpc('set_profile', { p_user: p.user_id, p_name: v.name, p_role: v.role, p_outlet: v.outlet || null }); if (error) throw error; },
  });
};
// ---- alerts that arrive even when the app is closed (web push)
function b64uToBytes(b64u) {
  const b64 = b64u.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (b64u.length % 4)) % 4);
  return Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
}
async function savePushSub(quiet) {
  try {
    if (!CONFIG.PUSH_PUBLIC_KEY || !('serviceWorker' in navigator) || !('PushManager' in window)) return false;
    if (Notification.permission !== 'granted') return false;
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64uToBytes(CONFIG.PUSH_PUBLIC_KEY) });
    const j = sub.toJSON();
    const { error } = await sb.rpc('save_push_sub', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
    if (error) throw error;
    return true;
  } catch (e) { if (!quiet) fail(e); return false; }
}
async function dropPushSub() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (sub) await sb.rpc('drop_push_sub', { p_endpoint: sub.endpoint });
  } catch {}
}
ACT.enableAlerts = async () => {
  if (typeof Notification === 'undefined') return toast('Alerts not supported on this device');
  const p = await Notification.requestPermission();
  if (p !== 'granted') return toast('Alerts blocked — allow notifications for DayClose in phone settings', 4000);
  const ok = await savePushSub(false);
  toast(ok ? 'Alerts on ✓ — even when the app is closed · अलर्ट चालू' : 'Alerts on while the app is open', 3500);
  if (S.route.name === 'settings') refresh();
};
ACT.checkUpdate = async () => {
  const reg = await navigator.serviceWorker?.getRegistration();
  if (reg) await reg.update();
  // forget the phone's copy of the app files so the newest ones load now
  try { for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) if (new URL(r.url).origin === location.origin) await c.delete(r); } } catch {}
  toast('Updating…'); setTimeout(() => location.reload(), 800);
};

ACT.formSave = async (el) => {
  el.disabled = true;
  try { await S.sheet.onSave(readForm()); attCache.clear(); closeSheet(); refresh(); toast('Saved ✓'); }
  catch (e) { el.disabled = false; fail(e); }
};
ACT.formDelete = async (el) => {
  el.disabled = true;
  try { await S.sheet.onDelete(); closeSheet(); refresh(); }
  catch (e) { el.disabled = false; fail(e); }
};

// ---- change handlers (selects / checkboxes)
const CHG = {};
CHG.setCat = async (el) => {
  const { error } = await sb.from('entries').update({ category_id: el.value, needs_review: false }).eq('id', el.dataset.id);
  if (error) return fail(error);
  toast('Category saved ✓');
};
CHG.setFaceOpen = async (el) => {
  const { error } = await sb.from('settings').update({ face_open: el.checked }).eq('id', 1);
  if (error) return fail(error);
  S.settings.face_open = el.checked;
  toast(el.checked ? 'Outlet phones can register faces' : 'Only ⭐ staff can register faces now');
};
CHG.setComp = async (el) => {
  const { error } = await sb.from('settings').update({ comp_in_petpooja: el.checked }).eq('id', 1);
  if (error) return fail(error);
  S.settings.comp_in_petpooja = el.checked; toast('Saved ✓');
};

// =====================================================================
// STOCK: price list (Restokk + invoice photos + manual) and month-end count
// =====================================================================
const monthEndHint = (d) => { const t = new Date(d + 'T00:00:00Z'); const next = new Date(t); next.setUTCDate(t.getUTCDate() + 1); return next.getUTCDate() === 1 || t.getUTCDate() === 1; };
const groupOf = (outletId) => outletById(outletId)?.price_group || outletById(outletId)?.code;
const groupLabel = (g) => { const os = S.outlets.filter((o) => o.price_group === g).map((o) => o.name); return os.length ? `${g} (${os.join(' + ')})` : g; };

async function openCount(outletId, date, replace = false, swap = false) {
  const { data, error } = await sb.rpc('open_count', { p_outlet: outletId, p_date: date });
  if (error) return fail(error);
  go('count', { countId: data.id, outletId }, replace, swap);
}

// ---------- Admin: Stock tab ----------
VIEWS.stock = async (r) => {
  const date = r.date || todayIST();
  const outlets = S.outlets.filter((o) => o.kind === 'outlet');
  const [cq, pq, lastQ, recentQ, trQ] = await Promise.all([
    sb.from('stock_counts').select('*').eq('count_date', date),
    sb.from('prices').select('price_group,source'),
    sb.from('admin_settings').select('value').eq('key', 'restokk_last_import').maybeSingle(),
    sb.from('stock_counts').select('*').order('count_date', { ascending: false }).limit(20),
    sb.from('stock_transfers').select('*').order('date', { ascending: false }).limit(30).then((r) => r, () => ({ data: [] })),
  ]);
  for (const x of [cq, pq, recentQ]) if (x.error) throw x.error;
  const byOutlet = Object.fromEntries(cq.data.map((c) => [c.outlet_id, c]));
  const groups = [...new Set(outlets.map((o) => o.price_group || o.code))];
  const pc = (g, src) => pq.data.filter((p) => p.price_group === g && (!src || p.source === src)).length;
  const linked = outlets.filter((o) => o.restokk_party).length;
  return `<div class="screen wide">
    <div class="topbar"><div class="grow"><div class="t1" style="font-size:20px;font-weight:700">Stock</div><div class="t2">Month-end count and price list</div></div></div>
    <div class="body">
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
          <h3 style="margin:0">Stock count · ${esc(fmtDate(date))}</h3>
          <input class="in" type="date" id="st_date" value="${date}" style="width:auto;height:44px" data-change="stockDate">
        </div>
        <div class="tiles" style="margin-top:12px">${outlets.map((o) => {
          const c = byOutlet[o.id];
          return `<button class="tile" data-act="openCountTile" data-id="${o.id}">
            <div style="display:flex;justify-content:space-between;align-items:center"><span class="name">${esc(o.name)}</span>${c ? `<span class="badge st-${c.status === 'locked' ? 'locked' : c.status === 'submitted' ? 'submitted' : 'open'}">${esc(c.status === 'draft' ? 'Counting' : c.status === 'submitted' ? 'Submitted' : 'Locked')}</span>` : '<span class="badge st-open">Not started</span>'}</div>
            ${c && c.total_value != null ? `<div class="big">${inr(c.total_value)}</div><div class="sub">${c.item_count || 0} items${c.unpriced ? ` · <b style="color:var(--short)">${c.unpriced} without price</b>` : ''}</div>` : `<div class="sub">Tap to ${o.staff_entry ? 'see / start' : 'count'}</div>`}
          </button>`; }).join('')}</div>
      </div>
      <div class="card">
        <h3>Price list</h3>
        <div class="tablewrap"><table><thead><tr><th>Price group</th><th>Store</th><th>Invoices</th><th>Manual</th><th>Total</th></tr></thead><tbody>
          ${groups.map((g) => `<tr data-act="openPrices" data-g="${esc(g)}" style="cursor:pointer"><td>${esc(groupLabel(g))}</td><td>${pc(g, 'store')}</td><td>${pc(g, 'bill')}</td><td>${pc(g, 'manual')}</td><td><b>${pc(g)}</b></td></tr>`).join('')}
        </tbody></table></div>
        <div class="small muted" style="margin:8px 0">Restokk: ${linked ? `${linked} outlet(s) linked` : 'not linked yet'}${lastQ.data?.value ? ' · last update ' + esc(new Date(lastQ.data.value).toLocaleString('en-IN', { timeZone: CONFIG.TIMEZONE, dateStyle: 'medium', timeStyle: 'short' })) : ''}</div>
        <div class="btnrow">
          <button class="btn teal" data-act="importRestokk">Update Store prices from Restokk</button>
          <button class="btn ghost" data-act="openScan">Scan supplier invoices</button>
          <button class="btn ghost" data-act="openBills">Bills by party</button>
          <button class="btn ghost" data-act="openBillsArchive">Bill photos & space</button>
          <button class="btn ghost" data-act="restokkSetup">Restokk link setup</button>
        </div>
      </div>
      <div class="card"><h3>Stock sent between outlets</h3>
        <div class="small muted" style="margin-bottom:8px">Goods moved without a bill (e.g. Kondhwa → Camp). Paste the WhatsApp list; any date, back dates too.</div>
        <div class="list">${(trQ.data || []).map((x) => `<button class="li" data-act="openTransfer" data-id="${x.id}">
          <div class="grow"><div class="t">${esc(outletById(x.from_outlet)?.name || '?')} → ${esc(outletById(x.to_outlet)?.name || '?')} · ${esc(fmtDate(x.date))}</div>
          <div class="s">${(x.lines || []).length} items${x.unpriced ? ` · <b style="color:var(--short)">${x.unpriced} without price</b>` : ''}${x.note ? ' · ' + esc(x.note) : ''}</div></div>
          <div class="a">${inr(x.total_value || 0)}</div></button>`).join('') || '<div class="muted small">Nothing yet</div>'}</div>
        <div class="btnrow" style="margin-top:8px"><button class="btn teal" data-act="newTransfer">📋 Stock sent — paste list</button></div>
      </div>
      <div class="card"><h3>Recent counts</h3><div class="list">${recentQ.data.map((c) => `<button class="li" data-act="openCountId" data-id="${c.id}" data-outlet="${c.outlet_id}">
        <div class="grow"><div class="t">${esc(outletById(c.outlet_id)?.name || '')} · ${esc(fmtDate(c.count_date))}</div><div class="s">${esc(c.status)} · ${c.item_count || 0} items</div></div>
        <div class="a">${c.total_value != null ? inr(c.total_value) : '—'}</div></button>`).join('') || '<div class="muted small">No counts yet</div>'}</div></div>
    </div>
    ${adminNav('stock')}
  </div>`;
};

// ---------- Count screen (staff + admin) ----------
VIEWS.count = async (r) => {
  const admin = isAdmin();
  let { data: c, error } = await sb.from('stock_counts').select('*').eq('id', r.countId).single();
  if (error) throw error;
  if (admin && c.status !== 'locked') { const v = await sb.rpc('value_count', { p_count: c.id }); if (!v.error && v.data) c = v.data; }
  const g = groupOf(c.outlet_id);
  const since = addDays(todayIST(), -120);
  const [lq, pq] = await Promise.all([
    sb.from('stock_count_lines').select('*').eq('count_id', c.id),
    sb.from('prices').select('*').eq('price_group', g).eq('in_count', true),
  ]);
  if (lq.error) throw lq.error; if (pq.error) throw pq.error;
  const lines = Object.fromEntries(lq.data.map((l) => [l.item_key, l]));
  const priceMap = Object.fromEntries(pq.data.map((p) => [p.item_key, p]));
  const keys = new Set([...pq.data.filter((p) => p.source !== 'store' || !p.last_date || p.last_date >= since).map((p) => p.item_key), ...Object.keys(lines)]);
  const rows = [...keys].map((k) => {
    const l = lines[k], p = priceMap[k];
    return { k, name: l?.name || p?.name || k, hi: l?.name_hi || p?.name_hi || '', unit: l?.unit || p?.unit || '', qty: l?.qty, rate: l?.rate ?? p?.rate, value: l?.value, fixed: l?.rate_fixed, src: p?.source || 'new', sort: p?.sort ?? 100 };
  });
  const q = (S.countSearch || '').toLowerCase().trim();
  const shown = rows.filter((x) => !q || x.name.toLowerCase().includes(q) || x.hi.includes(q)).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name));
  const editable = c.status === 'draft' || (admin && c.status !== 'locked');
  const counted = rows.filter((x) => x.qty != null && Number(x.qty) !== 0).length;
  S._count = { c, rows: Object.fromEntries(rows.map((x) => [x.k, x])) };
  const outlet = outletById(c.outlet_id);
  const st = c.status === 'draft' ? 'Counting · गिनती चालू' : c.status === 'submitted' ? 'Submitted · भेजा गया' : 'Locked';
  return `<div class="screen ${admin ? 'wide' : ''}">
    <div class="topbar">
      <button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
      <div class="grow"><div class="t1">Stock count · ${esc(outlet?.name || '')}</div><div class="t2">${esc(fmtDate(c.count_date))} · ${esc(st)}</div></div>
    </div>
    <div class="summary">
      <div><div class="k">Items counted · गिने</div><div class="v">${counted} / ${rows.length}</div></div>
      ${admin ? `<div class="s"><div class="k">Stock value</div><div class="v">${inr(c.total_value || 0)}</div></div>
      <div><div class="k">Without price</div><div class="v" style="color:${c.unpriced ? 'var(--short)' : 'inherit'}">${c.unpriced || 0}</div></div>` : ''}
    </div>
    <div style="padding:10px 12px 0;display:flex;gap:8px">
      <label for="cnt_q" class="hidden">Search item</label>
      <input class="in" id="cnt_q" placeholder="Search item · सामान खोजें" value="${esc(S.countSearch || '')}" style="height:46px" autocomplete="off">
      ${editable ? `<button class="btn ghost sm" data-act="addCountItem">+ Item</button>` : ''}
      ${editable && admin ? `<button class="btn ghost sm" data-act="pasteCount">📋 Paste list</button>` : ''}
    </div>
    <div class="body" style="gap:0">
      ${!rows.length ? `<div class="banner b-note">No items yet. ${admin ? 'Update prices from Restokk / scan invoices first, or add items with "+ Item".' : 'Tap "+ Item" to add what you have.'}</div>` : ''}
      <div class="card" style="padding:4px 12px"><div class="list">${shown.map((x) => `
        <div class="li cnt-row">
          <div class="grow"><div class="t">${esc(x.hi || x.name)}</div><div class="s">${x.hi ? esc(x.name) + ' · ' : ''}${esc(x.unit || '')}${admin ? ` · ${x.rate != null ? inr(x.rate) + '/' + esc(x.unit || 'unit') : '<b style="color:var(--short)">no price</b>'}` : ''}</div></div>
          ${admin ? `<button class="btn ghost sm" data-act="countRate" data-k="${esc(x.k)}" ${editable ? '' : 'disabled'}>${x.qty ? inr((Number(x.qty) || 0) * (Number(x.rate) || 0)) : 'Rate'}</button>` : ''}
          <label class="hidden" for="q_${esc(x.k)}">Quantity of ${esc(x.name)}</label>
          <input class="in qtybox" id="q_${esc(x.k)}" type="number" inputmode="decimal" step="any" data-qty="${esc(x.k)}" value="${x.qty ?? ''}" placeholder="0" ${editable ? '' : 'disabled'}>
        </div>`).join('')}</div></div>
    </div>
    <div class="inputbar" style="background:#fff;border-top:1px solid var(--line);padding-top:10px">
      ${c.status === 'draft' ? `<button class="btn teal" data-act="submitCount">Submit count · गिनती भेजें</button>` : ''}
      ${admin && c.status === 'submitted' ? `<button class="btn ghost" data-act="countStatus" data-s="draft">Reopen for staff</button><button class="btn" data-act="countStatus" data-s="locked">Lock count</button>` : ''}
      ${admin && c.status === 'locked' ? `<button class="btn ghost" data-act="countStatus" data-s="submitted">Unlock</button><button class="btn ghost" data-act="csvCount">Excel (CSV)</button>` : ''}
      ${admin && c.status === 'submitted' ? `<button class="btn ghost" data-act="csvCount">Excel (CSV)</button>` : ''}
      ${!admin && c.status !== 'draft' ? `<div class="banner b-ok" style="flex:1;text-align:center">Count sent to manager ✓</div>` : ''}
    </div>
  </div>`;
};

async function saveQty(k, val) {
  const C = S._count; if (!C) return;
  const x = C.rows[k]; if (!x) return;
  const qty = val === '' ? null : num(val);
  const { error } = await sb.from('stock_count_lines').upsert({
    count_id: C.c.id, outlet_id: C.c.outlet_id, item_key: k, name: x.name, name_hi: x.hi || null, unit: x.unit || null, qty, sort: x.sort,
  }, { onConflict: 'count_id,item_key' });
  if (error) return fail(error);
  x.qty = qty;
}
// =====================================================================
// SYSTEM HEALTH (admin home): when each automatic link last worked
// =====================================================================
let healthCache = null;
const agoText = (ts) => {
  if (!ts) return 'never';
  const m = Math.round((Date.now() - new Date(ts).getTime()) / 60000);
  if (m < 2) return 'just now';
  if (m < 60) return m + ' min ago';
  const h = Math.round(m / 60);
  if (h < 48) return h + ' h ago';
  return Math.round(h / 24) + ' days ago';
};
async function loadHealth(force = false) {
  if (!force && healthCache && Date.now() - healthCache.at < 5 * 60000) return healthCache.list;
  const list = [];
  const age = (ts) => (ts ? (Date.now() - new Date(ts).getTime()) / 3600000 : 1e9);
  const { data: h } = await sb.rpc('system_health');
  const P = h?.pings || {};
  // Tally -> Restockk (office computer)
  try {
    const key = await restokkKey();
    if (key) {
      const t = await restokkCall('dayclose_sync_health', { p_key: key });
      const problem = /problem|not read|did not answer/i.test(t.status || '');
      const a = age(t.last_sync);
      list.push({ k: 'tally', name: 'Tally → Restockk', st: a > 6 || problem ? 'bad' : a > 2 ? 'warn' : 'ok',
        text: `Last sync ${agoText(t.last_sync)}${problem ? ' · ' + String(t.status).slice(0, 120) : ''}`,
        fix: 'Office computer: open Tally (real companies) and Restockk, then tap Sync.' });
    } else list.push({ k: 'tally', name: 'Tally → Restockk', st: 'warn', text: 'Restokk link not set up', fix: 'Stock tab → Restokk link setup.' });
  } catch (e) { list.push({ k: 'tally', name: 'Tally → Restockk', st: 'bad', text: 'Could not check: ' + (e.message || e), fix: '' }); }
  // thumb machine (UJRAT reads eTimeOffice)
  const tm = P.thumb_machine?.detail || P.ujrat_feed?.detail || {};
  const ta = age(tm.etime_last_ok);
  list.push({ k: 'thumb', name: 'Thumb machine → UJRAT', st: ta > 3 ? 'bad' : ta > 1 ? 'warn' : 'ok',
    text: `Last punches read ${agoText(tm.etime_last_ok)}${tm.etime_last_error ? ' · ' + String(tm.etime_last_error).slice(0, 100) : ''}`,
    fix: 'Check the machine has power and internet; eTimeOffice login in UJRAT settings.' });
  // face punches -> UJRAT
  const fa = age(P.face_to_ujrat?.last_ok);
  list.push({ k: 'face', name: 'Face punches → UJRAT', st: fa > 1 ? 'bad' : fa > 0.4 ? 'warn' : 'ok', text: `Last read ${agoText(P.face_to_ujrat?.last_ok)}`, fix: 'Usually fixes itself within 10 minutes.' });
  // UJRAT -> DayClose salaries
  const ua = age(P.ujrat_feed?.last_ok);
  list.push({ k: 'ujrat', name: 'UJRAT salaries → DayClose', st: ua > 3 ? 'bad' : ua > 1.5 ? 'warn' : 'ok', text: `Last update ${agoText(P.ujrat_feed?.last_ok)}`, fix: 'Sent every hour by UJRAT.' });
  // Petpooja helper on the laptop
  const pa = age(P.petpooja?.last_ok);
  const waiting = Number(h?.petpooja_waiting || 0);
  list.push({ k: 'petpooja', name: 'Petpooja auto-match (laptop)', st: !P.petpooja ? 'warn' : pa > 30 || waiting ? 'bad' : pa > 14 ? 'warn' : 'ok',
    text: !P.petpooja ? 'No contact yet since this check started' : `Last contact ${agoText(P.petpooja.last_ok)}${waiting ? ` · ${waiting} closed day(s) waiting for Petpooja` : ''}${P.petpooja.error && P.petpooja.last_error > P.petpooja.last_ok ? ' · ' + P.petpooja.error : ''}`,
    fix: 'Turn on the laptop with the Petpooja helper, or enter Petpooja sales in Match.' });
  // CashBook (uploaded at month end)
  const ca = age(h?.cashbook_last) / 24;
  list.push({ k: 'cashbook', name: 'CashBook wallet statement', st: ca > 40 ? 'warn' : 'ok', text: `Last upload ${agoText(h?.cashbook_last)}`, fix: 'Upload at month end (Wallet tab, or the P&L steps).' });
  healthCache = { at: Date.now(), list };
  return list;
}
function healthCardHtml(list, open) {
  const dot = (st) => `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${st === 'ok' ? 'var(--teal)' : st === 'warn' ? '#e0a100' : 'var(--short)'};margin-right:8px;flex:none"></span>`;
  const bad = list.filter((x) => x.st === 'bad').length, warn = list.filter((x) => x.st === 'warn').length;
  const head = bad ? `${bad} need attention` : warn ? `OK · ${warn} to watch` : 'All working ✓';
  return `<button class="banner ${bad ? 'b-short' : warn ? 'b-note' : 'b-ok'}" style="width:100%;text-align:left;border:0;cursor:pointer" data-act="healthToggle">🩺 System health · ${esc(head)} ${open ? '▴' : '▾'}</button>
    ${open ? `<div class="card" style="margin-top:-4px"><div class="list">${list.map((x) => `<div class="li" style="align-items:flex-start">${dot(x.st)}<div class="grow"><div class="t">${esc(x.name)}</div><div class="s">${esc(x.text)}</div>${x.st !== 'ok' && x.fix ? `<div class="s" style="color:var(--short)">${esc(x.fix)}</div>` : ''}</div></div>`).join('')}</div>
      <div class="btnrow" style="margin-top:6px"><button class="btn ghost sm" data-act="healthRefresh">Check again</button></div></div>` : ''}`;
}
async function paintHealth(force = false) {
  const el = document.getElementById('health-card');
  if (!el || !isAdmin()) return;
  try {
    const list = await loadHealth(force);
    const el2 = document.getElementById('health-card');
    if (el2) el2.innerHTML = healthCardHtml(list, !!S.healthOpen);
  } catch (e) { console.warn('health', e); }
}
ACT.healthToggle = () => { S.healthOpen = !S.healthOpen; paintHealth(); };
ACT.healthRefresh = () => paintHealth(true);

// =====================================================================
// MONTHLY P&L (profit & loss) — step by step, then one statement per outlet
// =====================================================================
const PL_PURCHASE = ['vegetables', 'grocery', 'dairy & bakery', 'meat & frozen', 'disposables & packaging', 'supplier payment'];
const monthOf = (d) => d.slice(0, 8) + '01';
const monthEnd = (m) => { const x = new Date(m + 'T00:00:00Z'); x.setUTCMonth(x.getUTCMonth() + 1); x.setUTCDate(0); return x.toISOString().slice(0, 10); };
const monthName = (m) => new Date(m + 'T00:00:00Z').toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const plOutlets = () => S.outlets.filter((o) => o.kind === 'outlet');
const isQsr = (o) => /qsr/i.test(o?.code || '') || /qsr/i.test(o?.name || '');
const isOneNo = (o) => !isQsr(o) && /wrapstick|1\s*no/i.test(o?.name || '');
const isCamp = (o) => /camp/i.test(o?.name || '');
const isKon = (o) => /kondhwa/i.test(o?.name || '');
// UJRAT outlet name -> DayClose outlet (Store & Workshop -> null: not in any outlet P&L)
function outletForUjrat(name) {
  const n = String(name || '').toLowerCase();
  if (/store|workshop/.test(n)) return null;
  const os = plOutlets();
  if (/camp/.test(n)) return os.find(isCamp) || null;
  if (/kondhwa/.test(n)) return os.find(isKon) || null;
  if (/qsr/.test(n)) return os.find(isQsr) || null;
  if (/1\s*no|wrapstick/.test(n)) return os.find(isOneNo) || null;
  return os.find((o) => o.name.toLowerCase() === n) || null;
}
const PL_STEPS = ['Month', 'CashBook', 'Stock sent', 'Stock counts', 'Store bills', 'Your payments', 'Other costs', 'Store (Rajasthan)', 'Family & checks', 'Generate'];
// One task per screen: s = data step, p = which card of that step
const PL_PAGES = [
  { s: 0, p: 0, t: 'Which month?' },
  { s: 1, p: 0, t: 'Upload the CashBook statement', h: 'Brings every wallet payment of the month into the outlets.' },
  { s: 2, p: 0, t: 'Stock sent between outlets', h: 'Paste the WhatsApp lists of goods sent, e.g. Kondhwa → Camp.' },
  { s: 2, p: 1, t: 'Days before the lists started' },
  { s: 3, p: 0, t: 'Opening and closing stock' },
  { s: 4, p: 0, t: 'Store bills (Khatri / Classic)', h: 'Check the Tally bills of the month are all there.' },
  { s: 5, p: 0, t: 'Paid from your own wallet', h: 'Only what is not entered in DayClose.' },
  { s: 5, p: 1, t: 'Vegetables — staff food part' },
  { s: 5, p: 2, t: "Camp's share of Kondhwa purchases" },
  { s: 6, p: 0, t: 'Taxes — QSR' },
  { s: 6, p: 1, t: 'Other costs paid outside DayClose' },
  { s: 7, p: 0, t: 'Store: sales and stock' },
  { s: 7, p: 1, t: 'Store: running costs' },
  { s: 7, p: 2, t: 'Store: taxes' },
  { s: 8, p: 0, t: 'Family money' },
  { s: 8, p: 1, t: 'Cash & bank at month end' },
  { s: 8, p: 2, t: 'Month-end checks' },
  { s: 9, p: 0, t: 'All done — make the report', h: 'One statement per outlet, the Store, and the family total.' },
];
ACT.openPL = () => {
  const today = todayIST();
  const m = Number(today.slice(8, 10)) <= 15 ? monthOf(addDays(monthOf(today), -1)) : monthOf(today);
  S.pl = { step: 0, page: 0, month: m };
  go('pl');
};
const plGoPage = async (k) => { if (!S.pl) return; await plSaveInputs(); S.pl.page = Math.max(0, Math.min(PL_PAGES.length - 1, k)); render(); window.scrollTo(0, 0); };
ACT.plStep = (el) => plGoPage(PL_PAGES.findIndex((x) => x.s === Number(el.dataset.n)));
CHG.plJump = (el) => plGoPage(Number(el.value));
CHG.plMonth = (el) => { S.pl.month = el.value + '-01'; S.pl.inputs = null; S.pl.extra = null; render(); };
async function plInputs() {
  const P = S.pl;
  if (!P.inputs) {
    const { data, error } = await sb.from('pl_inputs').select('*').eq('month', P.month);
    if (error) throw error;
    P.inputs = data;
  }
  return P.inputs;
}
const plVal = (outletId, key) => S.pl?.inputs?.find((x) => x.outlet_id === outletId && x.key === key)?.amount;
async function plPut(outletId, key, label, amount) {
  const row = { month: S.pl.month, outlet_id: outletId, key, label, amount: Number(amount) || 0, updated_at: new Date().toISOString() };
  const { error } = await sb.from('pl_inputs').upsert(row, { onConflict: 'month,outlet_id,key' });
  if (error) throw error;
  const i = S.pl.inputs.findIndex((x) => x.outlet_id === outletId && x.key === key);
  if (i >= 0) S.pl.inputs[i] = row; else S.pl.inputs.push(row);
}
// fields on the current step: <input data-pl="outletId|key|label">
async function plExtra(force = false) {
  const P = S.pl;
  if (!P.extra || force) {
    const { data } = await sb.from('admin_settings').select('value').eq('key', 'pl_extra:' + P.month).maybeSingle();
    try { P.extra = JSON.parse(data?.value || '{}'); } catch { P.extra = {}; }
  }
  return P.extra;
}
function plStoreSalary(rows) {
  const by = {};
  for (const r of rows) (by[r.staff_name] = by[r.staff_name] || []).push(r);
  let total = 0, count = 0; const detail = [];
  for (const [name, rs] of Object.entries(by)) {
    const pay = rs[0].paid != null ? Number(rs[0].paid) : Number(rs[0].monthly_salary || 0);
    const md = rs.reduce((a, r) => a + Number(r.days || 0), 0);
    for (const r of rs) {
      if (!/store|workshop/i.test(r.outlet)) continue;
      const share = md > 0 ? pay * Number(r.days || 0) / md : pay / rs.length;
      total += share; count++; detail.push({ name, days: Number(r.days || 0), amount: share, paid: rs[0].paid != null });
    }
  }
  return { total, count, detail };
}
async function plSaveInputs() {
  const xs = [...document.querySelectorAll('[data-plx]')];
  if (xs.length) {
    const X = await plExtra();
    for (const el of xs) X[el.dataset.plx] = el.tagName === 'SELECT' ? el.value : (el.value === '' ? undefined : num(el.value));
    const { error } = await sb.from('admin_settings').upsert({ key: 'pl_extra:' + S.pl.month, value: JSON.stringify(X) });
    if (error) fail(error);
  }
  const els = [...document.querySelectorAll('[data-pl]')];
  for (const el of els) {
    const [o, key, label] = el.dataset.pl.split('|');
    if (el.value === '' && plVal(o, key) == null) continue;
    try { await plPut(o, key, label, el.value === '' ? 0 : num(el.value)); } catch (e) { fail(e); }
  }
}
ACT.plNext = () => plGoPage((S.pl?.page || 0) + 1);
ACT.plBack = () => plGoPage((S.pl?.page || 0) - 1);
ACT.plCount = (el) => openCount(el.dataset.o, el.dataset.d);
ACT.plOtherAdd = async (el) => {
  const o = el.dataset.o;
  openSheet({ type: 'form', title: `Other cost · ${outletById(o)?.name}`, fields: [
    { key: 'label', label: 'What (rent, electricity, gas, equipment…)', type: 'text', value: '' },
    { key: 'amt', label: 'Amount for the month (₹)', type: 'number', money: true, value: '' },
    { key: 'eq', label: 'This is equipment (fryer, utensils…), not a running cost', type: 'check', value: false },
  ], onSave: async (v) => {
    if (!v.label) throw new Error('Write what it is');
    await plPut(o, (v.eq ? 'equip:' : 'other:') + v.label.trim(), v.label.trim(), v.amt || 0);
  } });
};
ACT.plOtherDel = async (el) => {
  const { error } = await sb.from('pl_inputs').delete().eq('month', S.pl.month).eq('outlet_id', el.dataset.o).eq('key', el.dataset.k);
  if (error) return fail(error);
  S.pl.inputs = S.pl.inputs.filter((x) => !(x.outlet_id === el.dataset.o && x.key === el.dataset.k));
  render();
};

VIEWS.pl = async () => {
  const P = S.pl; if (!P) { ACT.openPL(); return ''; }
  const m = P.month, to = monthEnd(m);
  await plInputs();
  const os = plOutlets();
  const pg = PL_PAGES[P.page] || PL_PAGES[0];
  P.step = pg.s;
  const nav = () => '';
  let cards = null;
  const money = (o, key, label, ph = '0') => `<input class="in money" type="number" inputmode="decimal" step="any" data-pl="${o}|${esc(key)}|${esc(label)}" value="${plVal(o, key) ?? ''}" placeholder="${ph}" style="height:46px">`;
  let body = '';
  if (P.step === 0) {
    body = `<div class="card">
      <input class="in" type="month" value="${m.slice(0, 7)}" data-change="plMonth" style="height:48px">
      <div class="small muted" style="margin-top:8px">Do this after the month ends (on the 1st or later), when the closing stock is counted. You can come back to any step; what you type is saved.</div></div>`;
  } else if (P.step === 1) {
    const { data: last } = await sb.from('cashbook_events').select('received_at').order('received_at', { ascending: false }).limit(1);
    body = `<div class="card">
      <div class="small" style="margin-bottom:8px">Download the "Consolidated Company Account Statement" Excel for the whole month from CashBook and upload it. This brings every wallet payment into the outlets' days.</div>
      <div class="small muted" style="margin-bottom:8px">Last upload: ${last?.[0] ? esc(new Date(last[0].received_at).toLocaleString('en-IN', { timeZone: CONFIG.TIMEZONE, dateStyle: 'medium', timeStyle: 'short' })) : 'never'}</div>
      <button class="btn teal" data-act="cbImport">Upload CashBook file (Excel)</button>
      ${S.cbLast ? `<div class="small" style="margin-top:8px">Just uploaded: ${S.cbLast.added} added, ${S.cbLast.matched} matched, ${S.cbLast.seen_before} already there${S.cbLast.to_check ? `, <b>${S.cbLast.to_check} to check</b> in the Wallet tab` : ''}</div>` : ''}</div>`;
  } else if (P.step === 2) {
    const { data: tr } = await sb.from('stock_transfers').select('*').gte('date', m).lte('date', to).order('date');
    const sum = (tr || []).reduce((a, x) => a + Number(x.total_value || 0), 0);
    cards = [`<div class="card">
      <div class="small" style="margin-bottom:8px">Paste the WhatsApp lists of goods sent (e.g. Kondhwa → Camp). Any date in the month.</div>
      <div class="list">${(tr || []).map((x) => `<button class="li" data-act="openTransfer" data-id="${x.id}"><div class="grow"><div class="t">${esc(outletById(x.from_outlet)?.name)} → ${esc(outletById(x.to_outlet)?.name)} · ${esc(fmtDate(x.date))}</div><div class="s">${(x.lines || []).length} items${x.unpriced ? ` · <b style="color:var(--short)">${x.unpriced} without price</b>` : ''}</div></div><div class="a">${inr(x.total_value)}</div></button>`).join('') || '<div class="muted small">None this month</div>'}</div>
      ${tr?.length ? `<div class="row b" style="margin-top:6px"><span>Total moved</span><span>${inr(sum)}</span></div>` : ''}
      <button class="btn teal" style="margin-top:10px" data-act="newTransfer">📋 Paste a stock-sent list</button></div>`,
      `<div class="card">
      <div class="small" style="margin-bottom:6px">If goods moved from Kondhwa to Camp without notes, Camp + Kondhwa purchases up to this day are added together and shared by each outlet's sales. Leave empty if every movement is pasted above.</div>
      <label class="f">Share purchases by sales up to day (1–31)</label>
      <input class="in" type="number" inputmode="numeric" data-pl="${os.find(isKon)?.id || os[0]?.id}|pool_until|Pool Camp + Kondhwa purchases up to day" value="${plVal(os.find(isKon)?.id || os[0]?.id, 'pool_until') ?? ''}" placeholder="e.g. 10" style="height:46px;max-width:160px"></div>`];
  } else if (P.step === 3) {
    const prev = addDays(m, -1);
    const { data: cs } = await sb.from('stock_counts').select('*').in('count_date', [m, prev, to]);
    const cnt = (o, d1, d2) => (cs || []).find((c) => c.outlet_id === o.id && (c.count_date === d1 || c.count_date === d2));
    body = `<div class="card">
      <div class="small" style="margin-bottom:8px">Opening = count on ${esc(fmtDate(m))} (or the night before). Closing = count on ${esc(fmtDate(to))}. Open a count to paste the WhatsApp list. No count = zero stock.</div>
      ${os.map((o) => { const a = cnt(o, m, prev), b = cnt(o, to, to);
        const cell = (lbl, c, d) => `<button class="pl-row" data-act="plCount" data-o="${o.id}" data-d="${d}"><span class="l">${lbl}</span><span class="v ${c ? '' : 'muted'}">${c ? `${inr(c.total_value || 0)}${c.unpriced ? ` · ${c.unpriced} no price` : ''}` : 'Not counted ›'}</span></button>`;
        return `<div class="pl-group"><div class="pl-gname">${esc(o.name)}</div>${cell('Opening ' + fmtDate(a?.count_date || m), a, a?.count_date || m)}${cell('Closing ' + fmtDate(to), b, to)}</div>`; }).join('')}
      </div>`;
  } else if (P.step === 4) {
    let rows = [], err = '';
    const parties = [...new Set(os.map((o) => o.restokk_party).filter(Boolean))];
    try { const key = await restokkKey(); if (key && parties.length) rows = await restokkCall('dayclose_invoices', { p_key: key, p_parties: parties, p_from: m, p_to: to }); } catch (e) { err = e.message || String(e); }
    P.invoices = rows;
    let syncTxt = '';
    try { const key = await restokkKey(); if (key) { const t = await restokkCall('dayclose_sync_health', { p_key: key }); syncTxt = `Tally bills in Restockk up to ${t.last_bill ? fmtDate(t.last_bill) : '—'} · last sync ${agoText(t.last_sync)}`; if (t.last_bill && t.last_bill < to) syncTxt += ' — NOT complete for this month yet: sync Tally first.'; } } catch {}
    body = `<div class="card">
      <div class="small muted" style="margin-bottom:6px">${esc(syncTxt)}</div>
      ${err ? `<div class="banner b-short">${esc(err)}</div>` : ''}
      ${os.map((o) => { const mine = rows.filter((r) => r.party === o.restokk_party); const amt = mine.reduce((a, r) => a + Number(r.debit || 0) - Number(r.credit || 0), 0);
        return `<div class="pl-row static"><span class="l">${esc(o.name)}<span class="small muted" style="display:block">${esc(o.restokk_party || 'not linked to Tally')} · ${mine.length} bills</span></span><span class="v">${inr(amt)}</span></div>`; }).join('')}
      <div class="small muted" style="margin-top:6px">Counted as paid in cash on the bill date. Disposables are billed here by use.</div>
      <button class="btn ghost sm" style="margin-top:8px;width:auto" data-act="restokkSetup">Change which Tally party belongs to which outlet</button></div>`;
  } else if (P.step === 5) {
    const q = os.find(isQsr), one = os.find(isOneNo);
    cards = [`<div class="card">
      ${q ? `<label class="f">Eggs + milk for shakes — QSR only (₹)</label>${money(q.id, 'owner:Eggs and milk', 'Eggs and milk (paid by owner)')}` : ''}
      ${q || one ? `<label class="f" style="margin-top:10px">Staff ration goods — QSR + 1 No. together (₹)</label>${money((q || one).id, 'ration_total', 'Staff ration (QSR + 1 No.)')}
      <div class="small muted">Split between QSR and 1 No. by number of staff (days worked from UJRAT).</div>` : ''}</div>`,
      `<div class="card"><div class="small muted">Enter the staff-food part you worked out for each outlet. If the vegetable bill is NOT entered in DayClose, also enter the shop (raw material) part.</div>
      ${[q, one].filter(Boolean).map((o) => `<div class="grid2" style="margin-top:6px">
        <div><label class="f">${esc(o.name)} · staff food part (₹)</label>${money(o.id, 'veg_staff', 'Vegetables — staff food part')}</div>
        <div><label class="f">${esc(o.name)} · raw material, only if not in DayClose (₹)</label>${money(o.id, 'veg_shop', 'Vegetables — raw material (paid outside DayClose)')}</div></div>`).join('')}
      </div>`, `<div class="card"><div class="small muted">Camp / Kondhwa shared items (buns etc. paid by Kondhwa for Camp): enter Camp's share; it moves from Kondhwa to Camp.</div>
      ${os.find(isCamp) ? `<label class="f">Camp's share of Kondhwa's purchases (₹)</label>${money(os.find(isCamp).id, 'shift_in', 'Camp share of Kondhwa purchases')}` : ''}
      </div>`];
  } else if (P.step === 6) {
    const others = (o) => (P.inputs || []).filter((x) => x.outlet_id === o.id && (x.key.startsWith('other:') || x.key.startsWith('equip:')));
    const qx = os.find(isQsr);
    cards = [qx ? `<div class="card">${money(qx.id, 'tax', 'Taxes')}<div class="small muted">Total taxes for QSR this month, entered by you. Leave empty if none.</div></div>` : `<div class="card"><div class="muted">No QSR outlet.</div></div>`,
      `<div class="card">
      <div class="small muted" style="margin-bottom:6px">Rent, electricity bill, gas, Petpooja subscription, internet, transport — only if NOT already entered in DayClose. Equipment is shown separately, not as food cost.</div>
      ${os.map((o) => `<div style="margin:8px 0"><b>${esc(o.name)}</b>
        ${others(o).map((x) => `<div class="row"><span class="l">${esc(x.label)}${x.key.startsWith('equip:') ? ' (equipment)' : ''}</span><span>${inr(x.amount)} <button class="btn ghost sm" style="width:auto;padding:0 8px" data-act="plOtherDel" data-o="${o.id}" data-k="${esc(x.key)}">✕</button></span></div>`).join('')}
        <button class="btn ghost sm" style="width:auto" data-act="plOtherAdd" data-o="${o.id}">+ Add cost</button></div>`).join('')}
      </div>`];
  } else if (P.step === 7) {
    const X = await plExtra();
    let st = null, err = '';
    try {
      const key = await restokkKey();
      const own = [...new Set(os.map((o) => o.restokk_party).filter(Boolean))];
      if (key) st = await restokkCall('dayclose_store_month', { p_key: key, p_from: m, p_to: to, p_own: own });
    } catch (e2) { err = e2.message || String(e2); }
    P.store = st;
    const { data: ss } = await sb.from('ujrat_salaries').select('*').eq('month', m);
    const storeSal = plStoreSalary(ss || []);
    const fx = (k, label, ph = '0') => `<label class="f" style="margin-top:8px">${label}</label><input class="in money" type="number" inputmode="decimal" step="any" data-plx="${k}" value="${X[k] ?? ''}" placeholder="${ph}" style="height:46px">`;
    cards = [`<div class="card">
      ${err ? `<div class="banner b-short">${esc(err)}</div>` : ''}
      <div class="small" style="margin-bottom:6px"><b>Sales from Tally (real companies), automatic:</b></div>
      ${(st?.firms || []).map((f) => `<div class="pl-group"><div class="pl-gname">${esc(f.firm)} <span class="small muted">bills up to ${f.last_bill ? esc(fmtDate(f.last_bill)) : '—'}</span></div>
        <div class="pl-row static"><span class="l">To own outlets</span><span class="v">${inr(f.sales_own)}</span></div>
        <div class="pl-row static"><span class="l">To franchisees</span><span class="v">${inr(f.sales_franchise)}</span></div></div>`).join('') || '<div class="muted small">No data</div>'}
      <div class="small muted">Store staff salaries from UJRAT (Store & Workshop): <b>${inr(Math.round(storeSal.total))}</b> (${storeSal.count} staff).</div>
      <div class="small" style="margin-top:12px"><b>From the Tally books / your CA, for the whole Store:</b></div>
      ${fx('store_open', 'Opening stock of the Store (₹)')}
      ${fx('store_purchase', 'Purchases of the Store this month — goods bought for resale + raw material (₹)')}
      ${fx('store_close', 'Closing stock of the Store (₹)')}
      ${fx('store_other_income', 'Other income of the Store (₹)')}</div>`,
      `<div class="card"><div class="small muted">Only if not already in the Store's purchases.</div>
      ${fx('store_freight', 'Freight / transport / bus charges (₹)')}
      ${fx('store_rent', 'Rent (₹)')}
      ${fx('store_power', 'Electricity / gas / water (₹)')}
      ${fx('store_wages_extra', 'Wages paid outside UJRAT (₹)')}
      ${fx('store_other_exp', 'Other Store expenses (₹)')}
      ${fx('store_equip', 'Equipment bought for the Store (not a running cost) (₹)')}</div>`,
      `<div class="card"><div class="small muted">Entered by you, before the report.</div>
      ${fx('tax_khatri', 'Taxes — Khatri Trading Company (₹)')}
      ${fx('tax_classic', 'Taxes — Classic Food (₹)')}
      <div class="small muted" style="margin-top:8px">Workshop: ${st?.workshop?.in_use ? `materials bought ${inr(st.workshop.materials_bought)}, products sent ${inr(st.workshop.products_sent)} (from Restockk)` : 'not recorded in Restockk yet — its raw material and labour are inside the Store figures.'}</div>
      </div>`];
  } else if (P.step === 8) {
    const X = await plExtra();
    const fx = (k, label) => `<label class="f" style="margin-top:8px">${label}</label><input class="in money" type="number" inputmode="decimal" step="any" data-plx="${k}" value="${X[k] ?? ''}" placeholder="0" style="height:46px">`;
    const yn = (k, q) => `<div class="li" style="flex-wrap:wrap;gap:6px"><div class="grow t" style="min-width:220px">${q}</div>
      <select class="in" data-plx="${k}" style="width:auto;height:42px"><option value="">—</option><option value="yes" ${X[k] === 'yes' ? 'selected' : ''}>Yes</option><option value="no" ${X[k] === 'no' ? 'selected' : ''}>No</option><option value="partly" ${X[k] === 'partly' ? 'selected' : ''}>Partly</option></select></div>`;
    cards = [`<div class="card">
      ${fx('drawings', 'Money taken out by the family this month (₹)')}
      <div class="small muted">Shown separately: it does not reduce any outlet's profit.</div></div>`,
      `<div class="card">
      ${fx('bank_store', 'Store bank accounts — Khatri + Classic (₹)')}
      ${fx('bank_raj', 'QSR + 1 No. bank accounts (₹)')}
      ${fx('bank_pune', 'Camp + Kondhwa bank accounts (₹)')}
      ${fx('cash_other', 'Cash kept outside DayClose (₹)')}
      <div class="small muted">Outlets' cash in hand and wallets are taken from DayClose automatically.</div></div>`,
      `<div class="card"><div class="list">
      ${yn('chk_parchi', 'Vegetable seller gave separate parchis (staff food / each outlet)?')}
      ${yn('chk_tagged', 'Every payment from your own wallet tagged to an outlet or the Store in CashBook?')}
      ${yn('chk_stock', 'Stock counted on the last night at all places (incl. the Store)?')}
      ${yn('chk_staff', 'Every staff member listed in UJRAT at the place they actually work?')}
      ${yn('chk_drawings', 'Family withdrawals kept out of outlet expenses?')}
      ${yn('chk_ca', 'CA cleared the Store ↔ QSR / 1 No. balances with a journal entry (every quarter)?')}
      </div><div class="small muted" style="margin-top:6px">Any "No" is printed on the report, so you know which figures are less exact.</div></div>`];
  } else {
    body = `<div class="card">
      <div class="small" style="margin-bottom:8px">Makes one statement for each outlet and one for the Store for ${esc(monthName(m))}, plus the family total (Store + all outlets) and cash at month end.</div>
      <button class="btn teal" data-act="plGenerate" style="height:56px;font-size:17px">📊 Generate full report</button></div>`;
  }
  const card = cards ? (cards[pg.p] || cards[0]) : body;
  const n = PL_PAGES.length, k = P.page;
  const last = k === n - 1;
  return `<div class="screen">
    <div class="topbar"><button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
      <div class="grow"><div class="t1">Profit & Loss · ${esc(monthName(m))}</div><div class="t2">Step ${k + 1} of ${n}</div></div></div>
    <div class="body pl-wiz">
      <div class="pl-prog"><span style="width:${Math.round(((k + 1) / n) * 100)}%"></span></div>
      <div class="pl-title">${esc(pg.t)}</div>
      ${pg.h ? `<div class="pl-hint">${esc(pg.h)}</div>` : ''}
      ${card}
      <div class="pl-nav">
        ${k ? '<button class="btn ghost" data-act="plBack">← Back</button>' : '<span></span>'}
        ${last ? '<span></span>' : `<button class="btn teal" data-act="plNext">${k === n - 2 ? 'Finish →' : 'Next →'}</button>`}
      </div>
      <label class="pl-jump small muted">Go to step
        <select data-change="plJump">${PL_PAGES.map((x, i) => `<option value="${i}" ${i === k ? 'selected' : ''}>${i + 1}. ${esc(x.t)}</option>`).join('')}</select></label>
    </div></div>`;
};

// ---------- the calculation ----------
async function plCompute(m) {
  const to = monthEnd(m), prev = addDays(m, -1);
  const os = plOutlets();
  const [dq, eq, cq, tq, sq, iq] = await Promise.all([
    sb.from('day_summary').select('*').gte('date', m).lte('date', to).limit(5000),
    sb.from('entries').select('date,outlet_id,kind,sub,mode,label,amount,category_id').gte('date', m).lte('date', to).limit(50000),
    sb.from('stock_counts').select('*').in('count_date', [prev, m, to]),
    sb.from('stock_transfers').select('*').gte('date', m).lte('date', to),
    sb.from('ujrat_salaries').select('*').eq('month', m),
    sb.from('pl_inputs').select('*').eq('month', m),
  ]);
  for (const x of [dq, eq, cq, tq, sq, iq]) if (x.error) throw x.error;
  // value the counts again (prices may have changed)
  for (const c of cq.data) { if (c.status !== 'locked') { const v = await sb.rpc('value_count', { p_count: c.id }); if (!v.error && v.data) Object.assign(c, v.data); } }
  let inv = [];
  const parties = [...new Set(os.map((o) => o.restokk_party).filter(Boolean))];
  let invNote = '';
  try { const key = await restokkKey(); if (key && parties.length) inv = await restokkCall('dayclose_invoices', { p_key: key, p_parties: parties, p_from: m, p_to: to }); } catch (e) { invNote = 'Store bills could not be read: ' + (e.message || e); }
  const inp = (o, k) => Number(iq.data.find((x) => x.outlet_id === o && x.key === k)?.amount || 0);
  const anyInp = (k) => iq.data.find((x) => x.key === k);
  const catName = (id) => (S.cats.find((c) => c.id === id)?.name || 'Other');
  const isPurchase = (e) => e.kind === 'expense' && PL_PURCHASE.includes(catName(e.category_id).trim().toLowerCase());

  // salaries: each person's month salary shared by days worked at each outlet
  const sal = {}; const salDetail = {};
  const byStaff = {};
  for (const r of sq.data) (byStaff[r.staff_name] = byStaff[r.staff_name] || []).push(r);
  for (const [name, rows] of Object.entries(byStaff)) {
    const total = rows[0].paid != null ? Number(rows[0].paid) : Number(rows[0].monthly_salary || 0);
    const md = rows.reduce((a, r) => a + Number(r.days || 0), 0);
    for (const r of rows) {
      const o = outletForUjrat(r.outlet); if (!o) continue;
      const share = md > 0 ? total * Number(r.days || 0) / md : total / rows.length;
      sal[o.id] = (sal[o.id] || 0) + share;
      (salDetail[o.id] = salDetail[o.id] || []).push({ name, days: Number(r.days || 0), amount: share, paid: rows[0].paid != null });
    }
  }
  // staff-days for the ration split
  const staffDays = (o) => (salDetail[o.id] || []).reduce((a, x) => a + (x.days || 0), 0) || (salDetail[o.id] || []).length;

  const res = {};
  for (const o of os) {
    const days = dq.data.filter((d) => d.outlet_id === o.id);
    const ents = eq.data.filter((e) => e.outlet_id === o.id);
    const salesDays = days.filter((d) => d.petpooja_sales != null);
    const sales = salesDays.reduce((a, d) => a + Number(d.petpooja_sales), 0);
    const missingSales = days.filter((d) => d.petpooja_sales == null && Number(d.expected_sales || 0) > 0);
    const salesEst = missingSales.reduce((a, d) => a + Number(d.expected_sales || 0), 0);
    const otherIncome = ents.filter((e) => e.kind === 'sale' && e.sub === 'other').reduce((a, e) => a + Number(e.amount), 0);
    const open = cq.data.find((c) => c.outlet_id === o.id && (c.count_date === m || c.count_date === prev));
    const close = cq.data.find((c) => c.outlet_id === o.id && c.count_date === to);
    const myInv = inv.filter((r) => r.party && r.party === o.restokk_party);
    const storeBills = myInv.reduce((a, r) => a + Number(r.debit || 0) - Number(r.credit || 0), 0);
    const localBuy = ents.filter(isPurchase).reduce((a, e) => a + Number(e.amount), 0);
    const tIn = tq.data.filter((t) => t.to_outlet === o.id).reduce((a, t) => a + Number(t.total_value || 0), 0);
    const tOut = tq.data.filter((t) => t.from_outlet === o.id).reduce((a, t) => a + Number(t.total_value || 0), 0);
    const expByCat = {};
    // salary / advance paid from the outlet's cash or wallet: UJRAT already counts the salary, so not again here
    const isSalaryPay = (e) => /staff salary/i.test(catName(e.category_id)) || /sel+ery|salary|advance/i.test(e.label || '');
    const salPaidHere = ents.filter((e) => e.kind === 'expense' && isSalaryPay(e)).reduce((a, e) => a + Number(e.amount), 0);
    for (const e of ents.filter((e) => e.kind === 'expense' && !isPurchase(e) && !isSalaryPay(e))) expByCat[catName(e.category_id)] = (expByCat[catName(e.category_id)] || 0) + Number(e.amount);
    const comp = ents.filter((e) => e.kind === 'adjustment' && e.sub === 'complimentary').reduce((a, e) => a + Number(e.amount), 0);
    const short = days.filter((d) => Number(d.difference) > 0).reduce((a, d) => a + Number(d.difference), 0);
    const excess = days.filter((d) => Number(d.difference) < 0).reduce((a, d) => a - Number(d.difference), 0);
    const others = iq.data.filter((x) => x.outlet_id === o.id && x.key.startsWith('other:')).map((x) => ({ label: x.label, amount: Number(x.amount) }));
    const equip = iq.data.filter((x) => x.outlet_id === o.id && x.key.startsWith('equip:')).map((x) => ({ label: x.label, amount: Number(x.amount) }));
    res[o.id] = { o, sales, salesEst, missingSales: missingSales.length, closedDays: days.length, otherIncome, open: Number(open?.total_value || 0), openCount: !!open, openUnpriced: open?.unpriced || 0,
      close: Number(close?.total_value || 0), closeCount: !!close, closeUnpriced: close?.unpriced || 0, storeBills, storeBillCount: myInv.length, localBuy, tIn, tOut,
      owner: [], expByCat, salPaidHere, comp, short, excess, others, equip, salary: sal[o.id] || 0, salDetail: salDetail[o.id] || [], gst: 0, shift: 0 };
  }
  // your own payments
  const q = os.find(isQsr), one = os.find(isOneNo), camp = os.find(isCamp), kon = os.find(isKon);
  if (q && res[q.id]) { const eg = inp(q.id, 'owner:Eggs and milk'); if (eg) res[q.id].owner.push({ label: 'Eggs + milk (paid by owner)', amount: eg }); }
  const ration = q ? inp(q.id, 'ration_total') : one ? inp(one.id, 'ration_total') : 0;
  if (ration && (q || one)) {
    const dq_ = q ? staffDays(q) : 0, d1 = one ? staffDays(one) : 0, tot = dq_ + d1 || 1;
    if (q) res[q.id].owner.push({ label: `Staff ration (share by staff: ${Math.round(dq_ / tot * 100)}%)`, amount: ration * dq_ / tot });
    if (one) res[one.id].owner.push({ label: `Staff ration (share by staff: ${Math.round(d1 / tot * 100)}%)`, amount: ration * d1 / tot });
  }
  // vegetable bill: staff-food part becomes an expense (taken out of food purchases); shop part paid outside DayClose is a purchase
  for (const o of os) {
    const r = res[o.id]; if (!r) continue;
    r.vegStaff = inp(o.id, 'veg_staff');
    const shop = inp(o.id, 'veg_shop');
    if (shop) r.owner.push({ label: 'Vegetables — raw material (paid outside DayClose)', amount: shop });
  }
  // Camp's share of Kondhwa purchases
  if (camp && kon) { const s = inp(camp.id, 'shift_in'); if (s) { res[camp.id].shift += s; res[kon.id].shift -= s; } }
  // pooling: Camp + Kondhwa purchases up to day N shared by sales
  const poolDay = Number(iq.data.find((x) => x.key === 'pool_until')?.amount || 0);
  if (camp && kon && poolDay > 0) {
    const until = m.slice(0, 8) + String(Math.min(poolDay, Number(to.slice(8)))).padStart(2, '0');
    const buy = (o) => eq.data.filter((e) => e.outlet_id === o.id && e.date <= until && isPurchase(e)).reduce((a, e) => a + Number(e.amount), 0)
      + inv.filter((r) => r.party && r.party === o.restokk_party && r.date <= until).reduce((a, r) => a + Number(r.debit || 0) - Number(r.credit || 0), 0);
    const sale = (o) => dq.data.filter((d) => d.outlet_id === o.id && d.date <= until).reduce((a, d) => a + Number(d.petpooja_sales ?? d.expected_sales ?? 0), 0);
    const pool = buy(camp) + buy(kon), sc = sale(camp), sk = sale(kon);
    if (sc + sk > 0) {
      const campShare = pool * sc / (sc + sk);
      const adj = campShare - buy(camp);
      res[camp.id].shift += adj; res[kon.id].shift -= adj;
      res[camp.id].poolNote = res[kon.id].poolNote = `1–${poolDay}: Camp + Kondhwa purchases ${inr(pool)} shared by sales (Camp ${Math.round(sc / (sc + sk) * 100)}%)`;
    }
  }
  // 🔒 private payments from the owner's admin wallet
  const priv = await privList(m);
  for (const x of priv) {
    const r = res[x.place]; if (!r) continue;
    if (x.kind === 'expense') r.others.push({ label: '🔒 ' + x.label, amount: Number(x.amount || 0) });
    else if (x.kind === 'equipment') r.equip.push({ label: '🔒 ' + x.label, amount: Number(x.amount || 0) });
  }
  const privAdv = priv.filter((x) => x.kind === 'advance').reduce((a, x) => a + Number(x.amount || 0), 0);
  // totals
  for (const r of Object.values(res)) {
    r.ownerTotal = r.owner.reduce((a, x) => a + x.amount, 0);
    r.vegStaff = r.vegStaff || 0;
    r.purchases = r.storeBills + r.localBuy + r.ownerTotal + r.tIn - r.tOut + r.shift - r.vegStaff;
    r.cogs = r.open + r.purchases - r.close;
    r.income = r.sales + r.otherIncome;
    r.gross = r.income - r.cogs;
    r.expTotal = Object.values(r.expByCat).reduce((a, x) => a + x, 0);
    r.othersTotal = r.others.reduce((a, x) => a + x.amount, 0);
    r.tax = Number(iq.data.find((x) => x.outlet_id === r.o.id && x.key === 'tax')?.amount || 0);
    r.net = r.gross - r.expTotal - r.vegStaff - r.salary - r.tax - r.othersTotal - r.short + r.excess;
    r.equipTotal = r.equip.reduce((a, x) => a + x.amount, 0);
  }
  // ---- Store (Rajasthan): Khatri + Classic + Workshop
  const xq = await sb.from('admin_settings').select('value').eq('key', 'pl_extra:' + m).maybeSingle();
  let X = {}; try { X = JSON.parse(xq.data?.value || '{}'); } catch {}
  let st = null, stNote = '';
  try { const key = await restokkKey(); if (key) st = await restokkCall('dayclose_store_month', { p_key: key, p_from: m, p_to: to, p_own: parties }); } catch (e) { stNote = 'Store sales could not be read: ' + (e.message || e); }
  const stSal = plStoreSalary(sq.data);
  const n0 = (k) => Number(X[k] || 0);
  const store = {
    firms: st?.firms || [], salesOwn: (st?.firms || []).reduce((a, f) => a + Number(f.sales_own || 0), 0),
    salesFr: (st?.firms || []).reduce((a, f) => a + Number(f.sales_franchise || 0), 0), otherIncome: n0('store_other_income'),
    open: n0('store_open'), purchase: n0('store_purchase'), close: n0('store_close'),
    salary: stSal.total, salDetail: stSal.detail, freight: n0('store_freight'), rent: n0('store_rent'), power: n0('store_power'),
    wagesExtra: n0('store_wages_extra'), otherExp: n0('store_other_exp'), equip: n0('store_equip'), note: stNote,
    taxKhatri: n0('tax_khatri'), taxClassic: n0('tax_classic'),
    privExp: priv.filter((x) => x.kind === 'expense' && outletById(x.place) && /store/i.test(outletById(x.place).name) && !res[x.place]).reduce((a, x) => a + Number(x.amount || 0), 0),
    filled: X.store_purchase != null || X.store_open != null || X.store_close != null,
  };
  store.income = store.salesOwn + store.salesFr + store.otherIncome;
  store.cogs = store.open + store.purchase - store.close;
  store.gross = store.income - store.cogs;
  store.otherExp += store.privExp;
  store.equip += priv.filter((x) => x.kind === 'equipment' && !res[x.place] && x.place !== 'family').reduce((a, x) => a + Number(x.amount || 0), 0);
  store.expTotal = store.salary + store.freight + store.rent + store.power + store.wagesExtra + store.otherExp + store.taxKhatri + store.taxClassic;
  store.net = store.gross - store.expTotal;
  // ---- common expense: payments to local suppliers (kirana, eggs, milk & paneer) of QSR + 1 No. (Restockk, owner only)
  let common = { total: 0, suppliers: [], note: '' };
  try { const key = await restokkKey(); if (key) { const c = await restokkCall('dayclose_local_payments', { p_key: key, p_from: m, p_to: to }); common = { total: Number(c?.total || 0), suppliers: c?.suppliers || [], note: '' }; } } catch (e) { common.note = 'Local supplier payments could not be read: ' + (e.message || e); }
  // ---- family: cash at month end + checks
  const outletCash = os.reduce((a, o) => { const last = dq.data.filter((d) => d.outlet_id === o.id).sort((x, y) => y.date.localeCompare(x.date))[0]; return a + Number(last?.closing_cash || 0); }, 0);
  let wallets = 0;
  for (const o of os) { const w = await sb.rpc('wallet_balance', { p_outlet: o.id, p_date: to }); if (!w.error) wallets += Number(w.data || 0); }
  const family = { drawings: n0('drawings') + priv.filter((x) => x.kind === 'family').reduce((a, x) => a + Number(x.amount || 0), 0), privAdvances: privAdv, bankStore: n0('bank_store'), bankRaj: n0('bank_raj'), bankPune: n0('bank_pune'), cashOther: n0('cash_other'), outletCash, wallets,
    checks: ['chk_parchi', 'chk_tagged', 'chk_stock', 'chk_staff', 'chk_drawings', 'chk_ca'].map((k) => [k, X[k] || ''] ) };
  return { m, to, res, store, family, common, invNote, generated: new Date().toISOString() };
}
ACT.plGenerate = async (el) => {
  el.disabled = true; toast('Working out the P&L…', 8000);
  try {
    const R = await plCompute(S.pl.month);
    await sb.from('pl_reports').upsert(Object.values(R.res).map((r) => ({ month: R.m, outlet_id: r.o.id, data: { ...r, o: { id: r.o.id, name: r.o.name } }, generated_at: R.generated })), { onConflict: 'month,outlet_id' });
    await sb.from('admin_settings').upsert({ key: 'pl_report_extra:' + R.m, value: JSON.stringify({ store: R.store, family: R.family, common: R.common }) });
    S.plReport = R;
    go('plReport');
  } catch (e) { fail(e); } finally { el.disabled = false; }
};
VIEWS.plReport = async () => {
  const R = S.plReport; if (!R) return VIEWS.pl();
  const L = (label, v, cls = '') => `<tr class="${cls}"><td>${label}</td><td style="text-align:right;white-space:nowrap">${v == null ? '' : inr(Math.round(v))}</td></tr>`;
  const sub = (label, v) => L(`<span style="padding-left:14px">${label}</span>`, v, 'muted');
  const stmt = (r) => {
    const warn = [];
    if (!r.openCount && !isQsr(r.o) && !isOneNo(r.o)) warn.push('No opening stock count — taken as zero.');
    if (!r.closeCount) warn.push('No closing stock count — taken as zero.');
    if (r.openUnpriced || r.closeUnpriced) warn.push(`${r.openUnpriced + r.closeUnpriced} stock item(s) have no price.`);
    if (r.missingSales) warn.push(`${r.missingSales} day(s) without Petpooja/Dwell sales (not counted; their entries add up to ${inr(r.salesEst)}).`);
    if (r.o.restokk_party == null && r.storeBillCount === 0 && (isQsr(r.o) || isOneNo(r.o))) warn.push('Not linked to a Tally party — store bills missing.');
    const loss = r.net < 0;
    return `<div class="card pl-stmt" style="page-break-after:always">
      <div style="text-align:center;margin-bottom:6px"><div style="font-size:18px;font-weight:700">${esc(r.o.name)}</div>
        <div class="small">Profit & Loss Statement for ${esc(monthName(R.m))}</div></div>
      ${warn.length ? `<div class="banner b-note small">${warn.map(esc).join('<br>')}</div>` : ''}
      <table class="pl-table" style="width:100%;border-collapse:collapse">
        <tr><th style="text-align:left">Particulars</th><th style="text-align:right">₹</th></tr>
        <tr><td colspan="2"><b>Income</b></td></tr>
        ${sub(`Sales (${esc(posName(r.o.id))})`, r.sales)}
        ${r.otherIncome ? sub('Other income (oil / gatta)', r.otherIncome) : ''}
        ${L('<b>Total income</b>', r.income, 'b')}
        <tr><td colspan="2" style="padding-top:8px"><b>Cost of goods sold</b></td></tr>
        ${sub('Opening stock', r.open)}
        ${sub(`Store bills — Tally (${r.storeBillCount})`, r.storeBills)}
        ${r.localBuy ? sub('Local purchases (cash / wallet)', r.localBuy) : ''}
        ${r.owner.map((x) => sub(esc(x.label), x.amount)).join('')}
        ${r.tIn ? sub('Stock received from other outlet', r.tIn) : ''}
        ${r.tOut ? sub('Less: stock sent to other outlet', -r.tOut) : ''}
        ${r.shift ? sub(r.shift > 0 ? 'Share of shared purchases' : 'Less: share given to other outlet', r.shift) : ''}
        ${r.vegStaff ? sub('Less: vegetables used as staff food', -r.vegStaff) : ''}
        ${sub('Less: closing stock', -r.close)}
        ${L('<b>Cost of goods sold</b>', r.cogs, 'b')}
        ${L(`<b>Gross ${r.gross < 0 ? 'loss' : 'profit'}</b> <span class="small muted">(${r.income ? Math.round(r.gross / r.income * 100) : 0}% of income)</span>`, r.gross, 'b')}
        <tr><td colspan="2" style="padding-top:8px"><b>Expenses</b></td></tr>
        ${sub(`Staff salaries (${r.salDetail.length})`, r.salary)}
        ${r.vegStaff ? sub('Staff food — vegetables', r.vegStaff) : ''}
        ${Object.entries(r.expByCat).sort((a, b) => b[1] - a[1]).map(([k, v]) => sub(esc(k), v)).join('')}
        ${r.others.map((x) => sub(esc(x.label), x.amount)).join('')}
        ${r.short ? sub('Cash short', r.short) : ''}
        ${r.excess ? sub('Less: cash excess', -r.excess) : ''}
        ${r.tax ? sub('Taxes', r.tax) : ''}
        ${L('<b>Total expenses</b>', r.expTotal + r.vegStaff + r.salary + r.tax + r.othersTotal + r.short - r.excess, 'b')}
        <tr style="border-top:2px solid currentColor"><td style="padding-top:6px;font-size:17px"><b>Net ${loss ? 'LOSS' : 'PROFIT'}</b></td><td style="text-align:right;font-size:17px;padding-top:6px;color:${loss ? 'var(--short)' : 'var(--teal-d)'}"><b>${inr(Math.round(Math.abs(r.net)))}</b></td></tr>
      </table>
      <div class="small muted" style="margin-top:8px">${r.comp ? `Staff food (complimentary) at menu value: ${inr(r.comp)} — already inside cost of goods.<br>` : ''}${r.equipTotal ? `Equipment bought (not in profit): ${r.equip.map((x) => esc(x.label) + ' ' + inr(x.amount)).join(', ')}<br>` : ''}${r.poolNote ? esc(r.poolNote) + '<br>' : ''}${r.salPaidHere ? `Salary / advances paid from this outlet's cash or wallet: ${inr(r.salPaidHere)} — not counted again (the salary line above is from UJRAT).<br>` : ''}Store bills counted as paid in cash on the bill date.</div>
      ${r.salDetail.length ? `<details style="margin-top:6px"><summary class="small">Salary details</summary><div class="small">${r.salDetail.map((x) => `${esc(x.name)}: ${x.days} days · ${inr(Math.round(x.amount))}${x.paid ? '' : ' (monthly rate)'}`).join('<br>')}</div></details>` : ''}
    </div>`;
  };
  const all = Object.values(R.res);
  const T = (k) => all.reduce((a, r) => a + (r[k] || 0), 0);
  const totalNet = T('net');
  const Sx = R.store, F = R.family;
  const CHK = { chk_parchi: 'Separate vegetable parchis', chk_tagged: 'Own-wallet payments tagged', chk_stock: 'Stock counted at all places', chk_staff: 'UJRAT staff at the right place', chk_drawings: 'Family withdrawals kept out', chk_ca: 'CA cleared Store ↔ outlet balances' };
  const storeStmt = !Sx ? '' : `<div class="card pl-stmt" style="page-break-after:always">
      <div style="text-align:center;margin-bottom:6px"><div style="font-size:18px;font-weight:700">Store — Khatri Trading + Classic Food + Workshop</div>
        <div class="small">Profit & Loss Statement for ${esc(monthName(R.m))}</div></div>
      ${!Sx.filled ? '<div class="banner b-note small">Store opening stock / purchases / closing stock not entered (step 8) — the Store result is not complete.</div>' : ''}
      ${Sx.note ? `<div class="banner b-short small">${esc(Sx.note)}</div>` : ''}
      <table class="pl-table" style="width:100%;border-collapse:collapse">
        <tr><th style="text-align:left">Particulars</th><th style="text-align:right">₹</th></tr>
        <tr><td colspan="2"><b>Income</b></td></tr>
        ${Sx.firms.map((f) => sub(`${esc(f.firm)} — sales to franchisees`, Number(f.sales_franchise))).join('')}
        ${Sx.firms.map((f) => sub(`${esc(f.firm)} — sales to own outlets`, Number(f.sales_own))).join('')}
        ${Sx.otherIncome ? sub('Other income', Sx.otherIncome) : ''}
        ${L('<b>Total income</b>', Sx.income, 'b')}
        <tr><td colspan="2" style="padding-top:8px"><b>Cost of goods sold</b></td></tr>
        ${sub('Opening stock', Sx.open)}${sub('Purchases', Sx.purchase)}${sub('Less: closing stock', -Sx.close)}
        ${L('<b>Cost of goods sold</b>', Sx.cogs, 'b')}
        ${L(`<b>Gross ${Sx.gross < 0 ? 'loss' : 'profit'}</b>`, Sx.gross, 'b')}
        <tr><td colspan="2" style="padding-top:8px"><b>Expenses</b></td></tr>
        ${sub(`Store & Workshop salaries (${Sx.salDetail.length})`, Sx.salary)}
        ${Sx.wagesExtra ? sub('Other wages', Sx.wagesExtra) : ''}${Sx.freight ? sub('Freight / transport', Sx.freight) : ''}${Sx.rent ? sub('Rent', Sx.rent) : ''}${Sx.power ? sub('Electricity / gas / water', Sx.power) : ''}${Sx.otherExp ? sub('Other expenses', Sx.otherExp) : ''}${Sx.taxKhatri ? sub('Taxes — Khatri Trading', Sx.taxKhatri) : ''}${Sx.taxClassic ? sub('Taxes — Classic Food', Sx.taxClassic) : ''}
        ${L('<b>Total expenses</b>', Sx.expTotal, 'b')}
        <tr style="border-top:2px solid currentColor"><td style="padding-top:6px;font-size:17px"><b>Net ${Sx.net < 0 ? 'LOSS' : 'PROFIT'}</b></td><td style="text-align:right;font-size:17px;padding-top:6px;color:${Sx.net < 0 ? 'var(--short)' : 'var(--teal-d)'}"><b>${inr(Math.round(Math.abs(Sx.net)))}</b></td></tr>
      </table>
      <div class="small muted" style="margin-top:8px">Sales to own outlets are the same bills the outlets count as purchases, so in the family total they cancel out.${Sx.equip ? ` Equipment bought (not in profit): ${inr(Sx.equip)}.` : ''}</div>
      ${Sx.salDetail.length ? `<details style="margin-top:6px"><summary class="small">Salary details</summary><div class="small">${Sx.salDetail.map((x) => `${esc(x.name)}: ${x.days} days · ${inr(Math.round(x.amount))}${x.paid ? '' : ' (monthly rate)'}`).join('<br>')}</div></details>` : ''}
    </div>`;
  const C = R.common || { total: 0, suppliers: [] };
  const commonExp = Number(C.total || 0);
  const netAfter = totalNet - commonExp;
  const famNet = netAfter + (Sx ? Sx.net : 0);
  const cashTotal = F ? F.bankStore + F.bankRaj + F.bankPune + F.cashOther + F.outletCash + F.wallets : 0;
  const familyCard = !F ? '' : `<div class="card"><h3>Family total · ${esc(monthName(R.m))}</h3>
      <table class="pl-table" style="width:100%;border-collapse:collapse">
        ${all.map((r) => L(esc(r.o.name), r.net)).join('')}
        ${commonExp ? L('Common expense — local suppliers (QSR + 1 No.)', -commonExp) : ''}
        ${Sx ? L('Store (Khatri + Classic + Workshop)', Sx.net) : ''}
        <tr style="border-top:2px solid currentColor"><td><b>Family ${famNet < 0 ? 'LOSS' : 'PROFIT'}</b></td><td style="text-align:right;color:${famNet < 0 ? 'var(--short)' : 'var(--teal-d)'}"><b>${inr(Math.round(Math.abs(famNet)))}</b></td></tr>
        ${F.drawings ? L('Taken out by the family (not a cost)', F.drawings) : ''}
        ${F.drawings ? L('<b>Left in the business</b>', famNet - F.drawings, 'b') : ''}
      </table>
      ${F.privAdvances ? `<div class="small muted" style="margin-top:6px">🔒 Salary advances paid privately: ${inr(F.privAdvances)} — not counted again (UJRAT counts the salaries).</div>` : ''}
      <div style="margin-top:10px"><b>Cash & bank at month end</b></div>
      <table class="pl-table" style="width:100%;border-collapse:collapse">
        ${L('Outlets: cash in hand (DayClose)', F.outletCash)}${L('Outlets: wallets (DayClose)', F.wallets)}
        ${F.bankStore ? L('Store bank accounts', F.bankStore) : ''}${F.bankRaj ? L('QSR + 1 No. bank', F.bankRaj) : ''}${F.bankPune ? L('Camp + Kondhwa bank', F.bankPune) : ''}${F.cashOther ? L('Other cash', F.cashOther) : ''}
        ${L('<b>Total cash & bank</b>', cashTotal, 'b')}
      </table>
      <div style="margin-top:10px"><b>Month-end checks</b></div>
      <div class="small">${F.checks.map(([k, v]) => `${v === 'yes' ? '✓' : v === 'no' ? '✗' : v === 'partly' ? '◐' : '—'} ${esc(CHK[k])}${v === 'no' ? ' — figures depending on this are estimates' : ''}`).join('<br>')}</div>
    </div>`;
  const summary = `<div class="card"><h3>All outlets · ${esc(monthName(R.m))}</h3><div class="tablewrap"><table><thead><tr><th>Outlet</th><th>Income</th><th>Cost of goods</th><th>Gross</th><th>Expenses</th><th>Net</th></tr></thead><tbody>
    ${all.map((r) => `<tr><td>${esc(r.o.name)}</td><td>${inr(Math.round(r.income))}</td><td>${inr(Math.round(r.cogs))}</td><td>${inr(Math.round(r.gross))}</td><td>${inr(Math.round(r.gross - r.net))}</td><td style="color:${r.net < 0 ? 'var(--short)' : 'var(--teal-d)'}"><b>${r.net < 0 ? 'Loss ' : ''}${inr(Math.round(Math.abs(r.net)))}</b></td></tr>`).join('')}
    <tr><td><b>Total</b></td><td><b>${inr(Math.round(T('income')))}</b></td><td><b>${inr(Math.round(T('cogs')))}</b></td><td><b>${inr(Math.round(T('gross')))}</b></td><td><b>${inr(Math.round(T('gross') - totalNet))}</b></td><td style="color:${totalNet < 0 ? 'var(--short)' : 'var(--teal-d)'}"><b>${totalNet < 0 ? 'Loss ' : ''}${inr(Math.round(Math.abs(totalNet)))}</b></td></tr>
    ${commonExp ? `<tr><td colspan="5">Common expense — local suppliers, shop goods + staff food (QSR + 1 No.)${(C.suppliers || []).length ? `<div class="small muted">${C.suppliers.map((x) => esc(x.supplier) + ' ' + inr(Math.round(Number(x.amount)))).join(' · ')}</div>` : ''}</td><td style="color:var(--short)">− ${inr(Math.round(commonExp))}</td></tr>
    <tr><td colspan="5"><b>Net profit — all outlets</b></td><td style="color:${netAfter < 0 ? 'var(--short)' : 'var(--teal-d)'}"><b>${netAfter < 0 ? 'Loss ' : ''}${inr(Math.round(Math.abs(netAfter)))}</b></td></tr>` : ''}
    </tbody></table></div>${C.note ? `<div class="banner b-short small">${esc(C.note)}</div>` : ''}${R.invNote ? `<div class="banner b-short small">${esc(R.invNote)}</div>` : ''}</div>`;
  return `<div class="screen wide">
    <div class="topbar no-print"><button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
      <div class="grow"><div class="t1">P&L · ${esc(monthName(R.m))}</div><div class="t2">Generated ${esc(new Date(R.generated).toLocaleString('en-IN', { timeZone: CONFIG.TIMEZONE, dateStyle: 'medium', timeStyle: 'short' }))}</div></div></div>
    <div class="body">
      <div class="btnrow no-print"><button class="btn teal" data-act="plPrint">🖨 Print / save as PDF</button><button class="btn ghost" data-act="plShare">📤 WhatsApp summary</button></div>
      ${familyCard}
      ${summary}
      ${all.map(stmt).join('')}
      ${storeStmt}
    </div></div>`;
};
ACT.plPrint = () => window.print();
ACT.plShare = () => {
  const R = S.plReport; if (!R) return;
  const lines = [`*P&L · ${monthName(R.m)}*`];
  for (const r of Object.values(R.res)) lines.push(`${r.o.name}: Sales ${inr(Math.round(r.income))} · ${r.net < 0 ? 'LOSS' : 'Profit'} ${inr(Math.round(Math.abs(r.net)))}`);
  const ce = Number(R.common?.total || 0);
  if (ce) lines.push(`Common expense (local suppliers, QSR + 1 No.): − ${inr(Math.round(ce))}`);
  if (R.store) lines.push(`Store: Sales ${inr(Math.round(R.store.income))} · ${R.store.net < 0 ? 'LOSS' : 'Profit'} ${inr(Math.round(Math.abs(R.store.net)))}`);
  const tot = Object.values(R.res).reduce((a, r) => a + r.net, 0) - ce + (R.store ? R.store.net : 0);
  lines.push(`*Family total: ${tot < 0 ? 'LOSS' : 'Profit'} ${inr(Math.round(Math.abs(tot)))}*`);
  window.open('https://wa.me/?text=' + encodeURIComponent(lines.join('\n')), '_blank');
};
ACT.openPLSaved = async () => {
  // re-open the last generated month without recalculating
  const { data, error } = await sb.from('pl_reports').select('*').order('generated_at', { ascending: false }).limit(20);
  if (error) return fail(error);
  if (!data.length) return ACT.openPL();
  const m = data[0].month;
  const res = {};
  for (const x of data.filter((d) => d.month === m)) { const o = outletById(x.outlet_id); if (o) res[o.id] = { ...x.data, o }; }
  const ex = await sb.from('admin_settings').select('value').eq('key', 'pl_report_extra:' + m).maybeSingle();
  let extra = {}; try { extra = JSON.parse(ex.data?.value || '{}'); } catch {}
  S.plReport = { m, to: monthEnd(m), res, store: extra.store, family: extra.family, common: extra.common, generated: data[0].generated_at };
  go('plReport');
};


// ---------- WhatsApp stock list → stock count / stock sent between outlets ----------
async function stockCatalog(outletId) {
  const g = groupOf(outletId);
  const [pq, aq] = await Promise.all([
    sb.from('prices').select('item_key,name,name_hi,unit,rate,price_group').eq('price_group', g),
    sb.from('admin_settings').select('value').eq('key', 'stock_aliases').maybeSingle(),
  ]);
  if (pq.error) throw pq.error;
  let aliases = {};
  try { aliases = JSON.parse(aq.data?.value || '{}'); } catch {}
  const catalog = pq.data.map((p) => ({ key: p.item_key, name: p.name || p.item_key, name_hi: p.name_hi || '', unit: p.unit || '', rate: p.rate }));
  return { catalog, aliases };
}
const newKey = (name) => 'm:' + aliasKey(name).replace(/\s+/g, '-').slice(0, 60);
ACT.pasteCount = () => {
  const C = S._count; if (!C) return;
  S.paste = { target: 'count', countId: C.c.id, outletId: C.c.outlet_id, date: C.c.count_date, text: '' };
  go('stockPaste');
};
ACT.newTransfer = () => {
  const outlets = S.outlets.filter((o) => o.kind === 'outlet');
  const kon = outlets.find((o) => /kondhwa/i.test(o.name)), camp = outlets.find((o) => /camp/i.test(o.name));
  const opts = outlets.map((o) => [o.id, o.name]);
  openSheet({
    type: 'form', title: 'Stock sent between outlets',
    fields: [
      { key: 'date', label: 'Date the goods went (back date is fine)', type: 'date', value: todayIST() },
      { key: 'from', label: 'From', type: 'select', options: opts, value: kon?.id || outlets[0]?.id },
      { key: 'to', label: 'To', type: 'select', options: opts, value: camp?.id || outlets[1]?.id },
      { key: 'note', label: 'Note (optional)', type: 'text', value: '' },
    ],
    hint: 'Next: paste the WhatsApp list of what was sent.',
    onSave: async (v) => {
      if (!v.date) throw new Error('Choose the date');
      if (v.from === v.to) throw new Error('From and To must be different outlets');
      S.paste = { target: 'transfer', outletId: v.from, toOutlet: v.to, date: v.date, note: v.note || '', text: '' };
      setTimeout(() => go('stockPaste'), 50);
    },
  });
};
ACT.openTransfer = async (el) => {
  const { data: x, error } = await sb.from('stock_transfers').select('*').eq('id', el.dataset.id).single();
  if (error) return fail(error);
  const rows = (x.lines || []).map((l) => `<div class="row"><span class="l">${esc(l.name)} · ${esc(String(l.qty ?? ''))} ${esc(l.unit || '')}</span><span>${l.value != null ? inr(l.value) : '<b style="color:var(--short)">no price</b>'}</span></div>`).join('');
  openSheet({ type: 'info', title: `${outletById(x.from_outlet)?.name} → ${outletById(x.to_outlet)?.name} · ${fmtDate(x.date)}`,
    body: `${rows}<div class="hr"></div><div class="row b"><span>Total</span><span>${inr(x.total_value || 0)}</span></div>${x.note ? `<div class="small muted">${esc(x.note)}</div>` : ''}
      <div class="btnrow" style="margin-top:10px"><button class="btn danger" data-act="deleteTransfer" data-id="${x.id}">Delete</button></div>` });
};
ACT.deleteTransfer = async (el) => {
  if (!confirm('Delete this stock transfer?')) return;
  const { error } = await sb.from('stock_transfers').delete().eq('id', el.dataset.id);
  if (error) return fail(error);
  closeSheet(); toast('Deleted'); refresh();
};
ACT.pasteRead = async () => {
  const P = S.paste; if (!P) return;
  P.text = $('#paste_txt')?.value || '';
  const parsed = parseList(P.text);
  if (!parsed.length) return toast('No items found in the text');
  const { catalog, aliases } = await stockCatalog(P.outletId);
  P.catalog = catalog; P.aliases = aliases;
  P.lines = matchList(parsed, catalog, aliases).map((l, i) => ({ ...l, i, pick: l.match ? l.match.key : (l.name ? 'new' : 'skip') }));
  render();
};
ACT.pasteBack = () => { if (S.paste) S.paste.lines = null; render(); };
ACT.pasteSave = async (el) => {
  const P = S.paste; if (!P?.lines) return;
  const rows = [];
  for (const l of P.lines) {
    const pick = $(`#pk_${l.i}`)?.value || l.pick;
    const qtyS = $(`#pq_${l.i}`)?.value;
    if (pick === 'skip') continue;
    const qty = qtyS === '' || qtyS == null ? null : num(qtyS);
    if (qty == null) continue;
    const item = pick === 'new' ? null : P.catalog.find((c) => c.key === pick);
    rows.push({ l, item, qty, key: item ? item.key : newKey(l.name), name: item ? item.name : l.name.replace(/\b\w/g, (c) => c.toUpperCase()), unit: item ? item.unit : l.unit, rate: item?.rate ?? null });
  }
  if (!rows.length) return toast('Nothing to save');
  el.disabled = true;
  try {
    // remember the picks, so the same WhatsApp words match by themselves next time
    const al = { ...(P.aliases || {}) };
    for (const r of rows) if (r.item && r.l.name) al[aliasKey(r.l.name)] = r.item.key;
    await sb.from('admin_settings').upsert({ key: 'stock_aliases', value: JSON.stringify(al) });
    if (P.target === 'count') {
      const { error } = await sb.from('stock_count_lines').upsert(rows.map((r) => ({
        count_id: P.countId, outlet_id: P.outletId, item_key: r.key, name: r.name, unit: r.unit || null, qty: r.qty, sort: 100,
      })), { onConflict: 'count_id,item_key' });
      if (error) throw error;
      toast(`${rows.length} items added to the count ✓`, 3000);
      const id = P.countId, o = P.outletId; S.paste = null;
      go('count', { countId: id, outletId: o }, true);
    } else {
      const lines = rows.map((r) => ({ item_key: r.key, name: r.name, unit: r.unit || null, qty: r.qty, rate: r.rate, value: r.rate != null ? Math.round(r.qty * r.rate * 100) / 100 : null, from_text: r.l.raw }));
      const { error } = await sb.from('stock_transfers').insert({
        date: P.date, from_outlet: P.outletId, to_outlet: P.toOutlet, note: P.note || null, lines, source_text: P.text,
        total_value: lines.reduce((a, x) => a + (x.value || 0), 0), unpriced: lines.filter((x) => x.value == null).length,
      });
      if (error) throw error;
      toast(`Stock sent saved ✓ (${rows.length} items)`, 3000);
      S.paste = null;
      go('stock', {}, true);
    }
  } catch (e) { fail(e); } finally { el.disabled = false; }
};
VIEWS.stockPaste = async () => {
  const P = S.paste;
  if (!P) return VIEWS.stock({});
  const title = P.target === 'count' ? `Paste stock list · ${outletById(P.outletId)?.name || ''} · ${fmtDate(P.date)}`
    : `Stock sent · ${outletById(P.outletId)?.name || ''} → ${outletById(P.toOutlet)?.name || ''} · ${fmtDate(P.date)}`;
  const top = `<div class="topbar"><button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
    <div class="grow"><div class="t1">${esc(title)}</div><div class="t2">${P.lines ? 'Check each line, then Save' : 'Copy the WhatsApp message and paste it here'}</div></div></div>`;
  if (!P.lines) {
    return `<div class="screen wide">${top}<div class="body">
      <div class="card"><label class="f" for="paste_txt">WhatsApp list</label>
        <textarea class="in" id="paste_txt" rows="14" style="height:auto;min-height:260px;font-size:15px" placeholder="Spicy chicken 90kg&#10;12pkt tomato ketchup&#10;Palm oil adha pipa">${esc(P.text || '')}</textarea>
        <div class="small muted" style="margin-top:6px">One item per line, any order: "Mayo 20 box", "12pkt ketchup", "1kg500grm", "adha pipa" all work.</div>
        <div class="btnrow" style="margin-top:10px"><button class="btn teal" data-act="pasteRead">Read list</button></div></div>
    </div></div>`;
  }
  const cat = [...P.catalog].sort((a, b) => a.name.localeCompare(b.name));
  const opt = (c, sel) => `<option value="${esc(c.key)}" ${sel ? 'selected' : ''}>${esc(c.name)}${c.unit ? ' (' + esc(c.unit) + ')' : ''}</option>`;
  const ok = P.lines.filter((l) => l.match).length;
  return `<div class="screen wide">${top}<div class="body">
    <div class="banner ${ok === P.lines.length ? 'b-ok' : 'b-note'}">${ok} of ${P.lines.length} lines matched by themselves. Check the quantity is in the item's unit (shown in brackets) — e.g. "Mayo 20 box" may need to become packets.</div>
    <div class="card" style="padding:4px 12px"><div class="list">${P.lines.map((l) => {
      const unitWarn = l.match && l.unit && l.match.unit && !l.match.unit.toLowerCase().startsWith(l.unit.slice(0, 2));
      return `<div class="li" style="flex-wrap:wrap;gap:6px">
        <div style="width:100%" class="small muted">“${esc(l.raw)}”${l.remembered ? ' · remembered' : ''}</div>
        <select class="in" id="pk_${l.i}" style="flex:1;min-width:200px;height:44px;${l.match ? '' : 'border-color:var(--short)'}">
          ${l.options.length ? `<optgroup label="Best matches">${l.options.map((c) => opt(c, c.key === l.pick)).join('')}</optgroup>` : ''}
          <option value="new" ${l.pick === 'new' ? 'selected' : ''}>+ New item: ${esc(l.name)}</option>
          <option value="skip" ${l.pick === 'skip' ? 'selected' : ''}>— Skip this line —</option>
          <optgroup label="All items">${cat.map((c) => opt(c, false)).join('')}</optgroup>
        </select>
        <input class="in qtybox" id="pq_${l.i}" type="number" inputmode="decimal" step="any" value="${l.qty ?? ''}" placeholder="qty" style="width:96px;height:44px">
        <span class="small" style="min-width:52px;${unitWarn ? 'color:var(--short);font-weight:600' : ''}">${esc(l.unit || '')}${unitWarn ? ' ⚠' : ''}</span>
      </div>`; }).join('')}</div></div>
    <div class="btnrow"><button class="btn ghost" data-act="pasteBack">Edit text</button><button class="btn teal" data-act="pasteSave">Save</button></div>
  </div></div>`;
};
ACT.openCountTile = (el) => openCount(el.dataset.id, S.route.date || todayIST());
ACT.openCountId = (el) => go('count', { countId: el.dataset.id, outletId: el.dataset.outlet });
ACT.staffCount = () => {
  if (S.sheet) { closeSheet(true); return openCount(S.profile.outlet_id, todayIST(), false, true); }  // from the ⋮ menu
  openCount(S.profile.outlet_id, todayIST());
};
ACT.addCountItem = () => openSheet({
  type: 'form', title: 'Add item · सामान जोड़ें',
  fields: [
    { key: 'name', label: 'Item name · नाम', autofocus: true },
    { key: 'unit', label: 'Unit (kg, pkt, pcs, ltr…)', value: 'pcs' },
    { key: 'qty', label: 'Quantity · मात्रा', type: 'number' },
    ...(isAdmin() ? [{ key: 'rate', label: 'Rate per unit (₹) — also saved to the price list', type: 'number' }] : []),
  ],
  saveLabel: 'Add · जोड़ें',
  onSave: async (v) => {
    if (!v.name) throw new Error('Type the item name');
    const C = S._count, k = v.name.toLowerCase().trim();
    if (isAdmin() && v.rate) {
      const { error: pe } = await sb.from('prices').upsert({ price_group: groupOf(C.c.outlet_id), item_key: k, name: v.name, unit: v.unit || null, rate: v.rate, source: 'manual', last_date: todayIST(), updated_at: new Date().toISOString() }, { onConflict: 'price_group,item_key' });
      if (pe) throw pe;
    }
    const { error } = await sb.from('stock_count_lines').upsert({ count_id: C.c.id, outlet_id: C.c.outlet_id, item_key: k, name: v.name, unit: v.unit || null, qty: v.qty, sort: 90 }, { onConflict: 'count_id,item_key' });
    if (error) throw error;
  },
});
ACT.countRate = (el) => {
  const C = S._count, x = C.rows[el.dataset.k];
  openSheet({
    type: 'form', title: x.name,
    fields: [
      { key: 'rate', label: `Rate per ${x.unit || 'unit'} (₹)`, type: 'number', value: x.rate ?? '', money: true, autofocus: true },
      { key: 'save', label: 'Also update the price list', type: 'check', value: true },
    ],
    hint: x.src === 'store' ? 'This price comes from Store invoices (Restokk).' : x.src === 'bill' ? 'This price comes from a supplier invoice photo.' : '',
    onSave: async (v) => {
      if (v.rate == null) throw new Error('Enter a rate');
      const { error } = await sb.from('stock_count_lines').upsert({ count_id: C.c.id, outlet_id: C.c.outlet_id, item_key: x.k, name: x.name, name_hi: x.hi || null, unit: x.unit || null, qty: x.qty ?? null, rate: v.rate, rate_fixed: !v.save, rate_source: 'manual', sort: x.sort }, { onConflict: 'count_id,item_key' });
      if (error) throw error;
      if (v.save) {
        const { error: pe } = await sb.from('prices').upsert({ price_group: groupOf(C.c.outlet_id), item_key: x.k, name: x.name, name_hi: x.hi || null, unit: x.unit || null, rate: v.rate, source: 'manual', last_date: todayIST(), updated_at: new Date().toISOString() }, { onConflict: 'price_group,item_key' });
        if (pe) throw pe;
      }
    },
  });
};
ACT.submitCount = async (el) => {
  const C = S._count;
  const counted = Object.values(C.rows).filter((x) => x.qty != null && Number(x.qty) !== 0).length;
  if (!counted) return toast('Enter at least one quantity · मात्रा डालें');
  if (!confirm(`Send stock count (${counted} items) to manager? · मैनेजर को भेजें?`)) return;
  el.disabled = true;
  const { error } = await sb.rpc('submit_count', { p_count: C.c.id });
  if (error) { el.disabled = false; return fail(error); }
  toast('Count sent ✓ · गिनती भेज दी'); refresh();
};
ACT.countStatus = async (el) => {
  const { error } = await sb.rpc('set_count_status', { p_count: S._count.c.id, p_status: el.dataset.s });
  if (error) return fail(error);
  refresh();
};
ACT.csvCount = () => {
  const C = S._count;
  const rows = Object.values(C.rows).filter((x) => x.qty != null && Number(x.qty) !== 0).sort((a, b) => a.name.localeCompare(b.name));
  downloadCSV(`DayClose_stock_${outletById(C.c.outlet_id)?.name}_${C.c.count_date}.csv`, [
    ['Item', 'Hindi', 'Unit', 'Qty', 'Rate', 'Value', 'Price from'],
    ...rows.map((x) => [x.name, x.hi, x.unit, x.qty, x.rate, Math.round((Number(x.qty) || 0) * (Number(x.rate) || 0) * 100) / 100, x.src]),
    ['', '', '', '', 'Total', C.c.total_value],
  ]);
};
CHG.stockDate = (el) => go('stock', { date: el.value || todayIST() }, true);

// ---------- Price list ----------
VIEWS.prices = async (r) => {
  const g = r.g;
  const { data, error } = await sb.from('prices').select('*').eq('price_group', g).order('name');
  if (error) throw error;
  const q = (S.priceSearch || '').toLowerCase();
  const list = data.filter((p) => !q || p.name.toLowerCase().includes(q) || (p.name_hi || '').includes(q));
  const srcLabel = { store: 'Store', bill: 'Invoice', manual: 'Manual' };
  return `<div class="screen wide">
    <div class="topbar"><button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
      <div class="grow"><div class="t1">Price list · ${esc(groupLabel(g))}</div><div class="t2">${data.length} items</div></div></div>
    <div class="body">
      <div class="btnrow"><input class="in" id="pr_q" placeholder="Search" value="${esc(S.priceSearch || '')}" style="flex:3;height:46px" autocomplete="off"><button class="btn teal sm" data-act="editPrice" data-g="${esc(g)}">+ Add item</button></div>
      <div class="card"><div class="tablewrap"><table><thead><tr><th>Item</th><th>Unit</th><th>Rate</th><th class="l">From</th><th>Date</th><th>On count</th></tr></thead><tbody>
        ${list.map((p) => `<tr data-act="editPrice" data-g="${esc(g)}" data-id="${p.id}" style="cursor:pointer"><td>${esc(p.name)}${p.name_hi ? `<div class="small muted">${esc(p.name_hi)}</div>` : ''}</td><td>${esc(p.unit || '')}</td><td><b>${p.rate != null ? inr(p.rate) : '—'}</b></td><td class="l">${esc(srcLabel[p.source] || p.source)}${p.source_ref ? `<div class="small muted">${esc(p.source_ref)}</div>` : ''}</td><td>${p.last_date ? esc(fmtDate(p.last_date)) : ''}</td><td>${p.in_count ? '✓' : '—'}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No prices yet</td></tr>'}
      </tbody></table></div></div>
    </div>
  </div>`;
};
ACT.openPrices = (el) => { S.priceSearch = ''; go('prices', { g: el.dataset.g }); };
ACT.editPrice = async (el) => {
  const g = el.dataset.g;
  let p = { in_count: true, sort: 100 };
  if (el.dataset.id) { const { data, error } = await sb.from('prices').select('*').eq('id', el.dataset.id).single(); if (error) return fail(error); p = data; }
  openSheet({
    type: 'form', title: p.id ? p.name : 'New item',
    fields: [
      { key: 'name', label: 'Item name', value: p.name, autofocus: !p.id },
      { key: 'name_hi', label: 'Hindi name (shown to staff)', value: p.name_hi },
      { key: 'unit', label: 'Unit (kg, pkt, pcs…) — staff count in this unit', value: p.unit },
      { key: 'rate', label: 'Rate per unit (₹)', type: 'number', value: p.rate, money: true },
      { key: 'sort', label: 'Order on count list (small = first)', type: 'number', value: p.sort },
      { key: 'in_count', label: 'Show on stock count list', type: 'check', value: p.in_count },
    ],
    hint: p.id && p.source !== 'manual' ? `Now from ${p.source === 'store' ? 'Store invoice (Restokk)' : 'supplier invoice photo'}${p.source_ref ? ' · ' + p.source_ref : ''}. Changing the rate makes it a manual price until a newer invoice arrives.` : '',
    onSave: async (v) => {
      if (!v.name) throw new Error('Name needed');
      const rateChanged = Number(v.rate) !== Number(p.rate);
      const row = { price_group: g, item_key: v.name.toLowerCase().trim(), name: v.name, name_hi: v.name_hi || null, unit: v.unit || null, rate: v.rate, sort: v.sort ?? 100, in_count: v.in_count, updated_at: new Date().toISOString(),
        ...(rateChanged || !p.id ? { source: 'manual', source_ref: null, last_date: todayIST() } : {}) };
      const { error } = p.id ? await sb.from('prices').update(row).eq('id', p.id) : await sb.from('prices').insert(row);
      if (error) throw error;
    },
    onDelete: p.id ? async () => { if (!confirm('Delete this item from the price list?')) throw new Error('Cancelled'); const { error } = await sb.from('prices').delete().eq('id', p.id); if (error) throw error; } : null,
  });
};

// ---------- Restokk link ----------
async function restokkCall(fn, body) {
  if (!CONFIG.RESTOKK_URL || !CONFIG.RESTOKK_KEY) throw new Error('Restokk address missing in config.js');
  const res = await fetch(`${CONFIG.RESTOKK_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: CONFIG.RESTOKK_KEY, Authorization: `Bearer ${CONFIG.RESTOKK_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => null);
  if (!res.ok) {
    const m = j?.message || `Restokk error ${res.status}`;
    throw new Error(/wrong dayclose key/i.test(m) ? 'Wrong Restokk key — check Restokk link setup' : /could not find the function/i.test(m) ? 'Run update 25 in Restokk first' : m);
  }
  return j;
}
async function restokkKey() {
  const { data } = await sb.from('admin_settings').select('value').eq('key', 'restokk_key').maybeSingle();
  return data?.value || '';
}
ACT.restokkSetup = async () => {
  const key = await restokkKey();
  openSheet({
    type: 'form', title: 'Restokk link · step 1',
    fields: [{ key: 'key', label: 'DayClose key (shown after running update 25 in Restokk)', value: key, autofocus: !key }],
    hint: 'Only owner/manager can see this key.', saveLabel: 'Next',
    onSave: async (v) => {
      if (!v.key) throw new Error('Paste the key');
      const parties = await restokkCall('dayclose_parties', { p_key: v.key });
      const { error } = await sb.from('admin_settings').upsert({ key: 'restokk_key', value: v.key });
      if (error) throw error;
      setTimeout(() => restokkStep2(parties), 350);
    },
  });
};
function restokkStep2(parties) {
  const opts = [['', '— none (no Store prices) —'], ...parties.map((p) => [p.party, `${p.party} · last bill ${fmtDate(p.last_bill)}`])];
  const outlets = S.outlets.filter((o) => o.kind === 'outlet');
  openSheet({
    type: 'form', title: 'Restokk link · step 2',
    fields: outlets.map((o) => ({ key: 'o_' + o.id, label: `${o.name} gets Store goods billed to:`, type: 'select', options: opts, value: o.restokk_party || '' })),
    hint: 'Camp and Kondhwa share one Pune invoice: choose the same party for both. They also share one price list.',
    saveLabel: 'Save & update prices',
    onSave: async (v) => {
      for (const o of outlets) {
        const val = v['o_' + o.id] || null;
        if ((o.restokk_party || null) !== val) { const { error } = await sb.from('outlets').update({ restokk_party: val }).eq('id', o.id); if (error) throw error; }
      }
      await loadRef();
      setTimeout(() => ACT.importRestokk(), 300);
    },
  });
}
ACT.importRestokk = async (el) => {
  const key = await restokkKey();
  if (!key) return ACT.restokkSetup();
  const parties = [...new Set(S.outlets.map((o) => o.restokk_party).filter(Boolean))];
  if (!parties.length) return ACT.restokkSetup();
  if (el) el.disabled = true;
  toast('Getting prices from Restokk…', 1500);
  try {
    const rows = await restokkCall('dayclose_prices', { p_key: key, p_parties: parties, p_days: 120 });
    const { data, error } = await sb.rpc('import_store_prices', { p_rows: rows });
    if (error) throw error;
    toast(`Store prices updated ✓ (${rows.length} items)`, 3500);
    refresh();
  } catch (e) { fail(e); } finally { if (el) el.disabled = false; }
};

// ---------- Monthly supplier invoice scan ----------
VIEWS.scan = async () => {
  const admin = isAdmin();
  const outlets = S.outlets.filter((o) => o.kind === 'outlet' && (admin || o.id === S.profile.outlet_id));
  const sel = admin ? (S.scanOutlet || outlets[0]?.id) : S.profile.outlet_id;
  S.scanOutlet = sel;
  const jobs = S.scanJobs || [];
  let rq = sb.from('bills').select('id,party_name,bill_no,bill_date,date,total,adds_up,outlet_id').order('created_at', { ascending: false }).limit(30);
  if (!admin) rq = rq.eq('outlet_id', S.profile.outlet_id);
  const { data: recent } = await rq;
  return `<div class="screen wide">
    <div class="topbar"><button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
      <div class="grow"><div class="t1">Scan supplier bills · बिल स्कैन</div><div class="t2">${admin ? "Prices from local suppliers' bills" : 'फोटो लें — पूरा बिल, साफ़ रोशनी'}</div></div></div>
    <div class="body">
      <div class="card">
        <label class="f" for="scan_outlet">Bills are for</label>
        <select class="in" id="scan_outlet" data-change="scanOutlet">${outlets.map((o) => `<option value="${o.id}" ${o.id === sel ? 'selected' : ''}>${esc(o.name)}${admin ? ' — price list ' + esc(groupLabel(o.price_group || o.code)) : ''}</option>`).join('')}</select>
        <div style="margin-top:10px">${(S.scanPages || []).length ? pagesHtml(S.scanPages, 'scan', null) : `<div class="seg">
          <button data-act="billPick" data-src="scancam">📷 Take photo</button>
          <button data-act="billPick" data-src="scangal">Photos or PDF · गैलरी</button>
        </div>
        <div class="small muted" style="margin-top:8px">One bill at a time. A bill with several pages: add every page, then tap "Done". Flat, bright, whole page in the frame.<br>एक बार में एक बिल। कई पेज हों तो सारे पेज जोड़ें, फिर "हो गया" दबाएँ।</div>`}</div>
      </div>
      ${jobs.map((j, i) => `<div class="card">
        <div style="display:flex;justify-content:space-between;gap:8px"><b>Bill ${jobs.length - i}</b><span class="small muted">${j.pages > 1 ? j.pages + ' pages' : '1 page'}</span></div>
        ${j.state === 'reading' ? `<div class="billcard reading"><div class="spin"></div>Reading… · पढ़ रहे हैं</div>` : ''}
        ${j.state === 'error' ? `<div class="banner b-short">${esc(j.msg)}</div><div class="small muted">Take the photos of this bill again above · ऊपर से फिर फोटो लें</div>` : ''}
        ${j.state === 'saved' ? billCardHtml(j.bill, null, j.bill.adds_up === false ? { act: 'scanUseTotal', attr: `data-i="${i}"` } : null) + `<button class="btn ghost sm" data-act="billFix" data-id="${j.billId}" data-i="${i}">✎ Fix items · सुधारें</button><div class="banner b-ok">Saved ✓ · ${j.bill.items.length} items${isAdmin() ? ' added to the price list' : ' · बिल सेव हो गया'}</div>` : ''}
      </div>`).join('')}
      <div class="card"><h3>Recent bills · पिछले बिल (tap to view / fix)</h3><div class="list">${(recent || []).map((b) => `<button class="li" data-act="viewBillId" data-id="${b.id}">
        <div class="grow"><div class="t">${esc(b.party_name || 'Bill')}${b.adds_up === false ? ' <span class="badge st-mismatch">check total</span>' : ''}</div>
        <div class="s">${admin ? esc(outletById(b.outlet_id)?.name || '') + ' · ' : ''}${b.bill_no ? 'Bill ' + esc(b.bill_no) + ' · ' : ''}${esc(fmtDate(b.bill_date || b.date))}</div></div>
        <div class="a">${b.total != null ? inr(b.total) : ''}</div></button>`).join('') || '<div class="muted small">No bills yet</div>'}</div></div>
    </div>
  </div>`;
};
ACT.openScan = () => go('scan');
ACT.staffScan = () => { S.scanOutlet = S.profile.outlet_id; if (S.sheet) { closeSheet(true); go('scan', {}, false, true); } else go('scan'); };
ACT.scanUseTotal = async (el) => {
  const j = S.scanJobs[Number(el.dataset.i)]; const v = Number(el.dataset.v);
  const { error } = await sb.from('bills').update({ total: v, adds_up: true }).eq('id', j.billId);
  if (error) return fail(error);
  j.bill.total = v; j.bill.adds_up = true; toast('Total saved: ' + inr(v)); render();
};
CHG.scanOutlet = (el) => { S.scanOutlet = el.value; };
async function addScanPages(files) {
  try {
    const add = await photosToPages(files);
    S.scanPages = [...(S.scanPages || []), ...add];
    if (S.route.name === 'scan') render();
  } catch (e) { fail(e); }
}
ACT.scanClear = () => { S.scanPages = []; render(); };
ACT.scanRead = async () => {
  const pages = S.scanPages || []; if (!pages.length) return;
  const outletId = S.scanOutlet || S.outlets.find((o) => o.kind === 'outlet')?.id;
  S.scanJobs = S.scanJobs || [];
  const job = { state: 'reading', pages: pages.length };
  S.scanJobs.unshift(job); S.scanPages = []; render();
  try {
    const data = await invokeReader(pages);
    if (!data.usable) throw new Error((BILL_PROBLEM[data.problem] || BILL_PROBLEM.other) + (data.problem_detail ? ` (${data.problem_detail})` : '') + '.');
    if (!data.items?.length) throw new Error('No item lines with prices found on this bill.');
    const billId = await attachBill({ id: null, outlet_id: outletId, date: validDate(data.bill_date) || todayIST() }, { bill: data, billBlobs: pages.map((p) => p.blob), partyId: null });
    Object.assign(job, { state: 'saved', bill: data, billId });
  } catch (e) { Object.assign(job, { state: 'error', msg: isNetErr(e) || e.message === 'offline' ? 'No internet · इंटरनेट नहीं है' : e.message }); }
  if (S.route.name === 'scan') render();
};

// ---------- correct a scanned bill ----------
SHEETS.billFix = (s) => `<div class="sheet-head"><div class="t">Fix bill · ${esc(s.bill.party_name || '')}</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
  <div class="small muted">Change what was read wrong. Rates also update the price list.</div>
  ${s.items.map((it, k) => `<div class="card" style="padding:10px;display:flex;flex-direction:column;gap:6px">
    <input class="in" style="height:44px;font-size:15px" id="fx_n_${k}" value="${esc(it.name)}" aria-label="Item name">
    <div style="display:flex;gap:6px;align-items:center">
      <input class="in" style="height:44px;font-size:15px" type="number" inputmode="decimal" step="any" id="fx_q_${k}" value="${it.qty ?? ''}" placeholder="Qty" aria-label="Quantity">
      <input class="in" style="height:44px;font-size:15px;max-width:80px" id="fx_u_${k}" value="${esc(it.unit || '')}" placeholder="Unit" aria-label="Unit">
      <input class="in" style="height:44px;font-size:15px" type="number" inputmode="decimal" step="any" id="fx_r_${k}" value="${it.rate ?? ''}" placeholder="Rate" aria-label="Rate">
    </div></div>`).join('')}
  <label class="f" for="fx_total">Bill total (₹)</label>
  <input class="in money" type="number" inputmode="decimal" id="fx_total" value="${s.bill.total ?? ''}">
  <button class="btn teal" data-act="billFixSave">Save · सेव करें</button>`;
ACT.billFix = async (el) => {
  const id = el.dataset.id; if (!id || id === 'undefined') return toast('Bill not saved');
  const [bq, iq] = await Promise.all([sb.from('bills').select('*').eq('id', id).single(), sb.from('bill_items').select('*').eq('bill_id', id).order('sort')]);
  if (bq.error) return fail(bq.error); if (iq.error) return fail(iq.error);
  openSheet({ type: 'billFix', bill: bq.data, items: iq.data, scanIndex: el.dataset.i });
};
ACT.billFixSave = async (el) => {
  const s = S.sheet; el.disabled = true;
  try {
    let itemsTotal = 0;
    for (let k = 0; k < s.items.length; k++) {
      const it = s.items[k];
      const name = $('#fx_n_' + k).value.trim() || it.name;
      const qty = $('#fx_q_' + k).value === '' ? null : num($('#fx_q_' + k).value);
      const unit = $('#fx_u_' + k).value.trim() || null;
      const rate = $('#fx_r_' + k).value === '' ? null : num($('#fx_r_' + k).value);
      const amount = qty != null && rate != null ? Math.round(qty * rate * 100) / 100 : it.amount;
      itemsTotal += Number(amount) || 0;
      if (name !== it.name || qty !== (it.qty == null ? null : Number(it.qty)) || unit !== (it.unit || null) || rate !== (it.rate == null ? null : Number(it.rate))) {
        const { error } = await sb.from('bill_items').update({ name, qty, unit, rate, amount }).eq('id', it.id);
        if (error) throw error;
      }
      Object.assign(it, { name, qty, unit, rate, amount });
    }
    const total = $('#fx_total').value === '' ? null : num($('#fx_total').value);
    const tax = Number(s.bill.tax) || 0, disc = Number(s.bill.discount) || 0;
    const addsUp = total == null ? null : Math.abs(itemsTotal + tax - disc - total) <= Math.max(2, total * 0.01);
    const { error } = await sb.from('bills').update({ total, items_total: Math.round(itemsTotal * 100) / 100, adds_up: addsUp }).eq('id', s.bill.id);
    if (error) throw error;
    if (s.scanIndex != null && S.scanJobs?.[Number(s.scanIndex)]) Object.assign(S.scanJobs[Number(s.scanIndex)].bill, { items: s.items, total, items_total: itemsTotal, adds_up: addsUp });
    closeSheet(); toast('Bill corrected ✓'); refresh();
  } catch (e) { el.disabled = false; fail(e); }
};
ACT.viewUseTotal = async (el) => {
  const v = Number(el.dataset.v), b = S.sheet.bill;
  const { error } = await sb.from('bills').update({ total: v, adds_up: true }).eq('id', b.id);
  if (error) return fail(error);
  b.total = v; b.adds_up = true; renderSheet(); toast('Total saved: ' + inr(v));
};


// ---------- wallet payment screenshot ----------
function proofSectionHtml(s) {
  return `<div class="proofbox">
    <div class="f">📎 Payment screenshot (optional) · स्क्रीनशॉट (ज़रूरी नहीं)</div>
    ${s.proofUrl ? `<img src="${esc(s.proofUrl)}" alt="Payment screenshot" class="proofimg">` : ''}
    <div class="btnrow">
      ${s.proofPath && !s.proofBlob ? `<button class="btn ghost sm" data-act="viewProof" data-path="${esc(s.proofPath)}">View screenshot</button>` : ''}
      <button class="btn ${s.proofBlob || s.proofPath ? 'ghost' : 'teal'} sm" data-act="pickProof">${s.proofBlob || s.proofPath ? 'Change' : 'Attach screenshot · जोड़ें'}</button>
    </div>
  </div>`;
}
ACT.pickProof = async () => {
  const files = await pickPhotos({ camera: false, multiple: false });
  if (!files.length || !S.sheet) return;
  try {
    const { blob } = await compressImage(files[0], 1100, 0.6);  // screenshot is kept only 7 days
    if (S.sheet.proofUrl && S.sheet.proofBlob) URL.revokeObjectURL(S.sheet.proofUrl);
    Object.assign(S.sheet, { proofBlob: blob, proofUrl: URL.createObjectURL(blob) });
    renderSheet();
  } catch (e) { fail(e); }
};
async function uploadProof(outletId, date, blob) {
  if (!navigator.onLine) throw new Error('Screenshot needs internet · स्क्रीनशॉट के लिए इंटरनेट चाहिए');
  const path = `${outletId}/${date}/proof-${uid()}.jpg`;
  const up = await sb.storage.from('bills').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (up.error) throw up.error;
  return path;
}
ACT.viewProof = async (el) => {
  const { data, error } = await sb.storage.from('bills').createSignedUrl(el.dataset.path, 600);
  if (error) return fail(error);
  const wasOpen = !!S.sheet;
  if (wasOpen && S.sheet.type === 'entry') { S.sheet.proofUrl = data.signedUrl; renderSheet(); return; }
  openSheet({ type: 'proofView', url: data.signedUrl });
};
SHEETS.proofView = (s) => `<div class="sheet-head"><div class="t">Payment screenshot</div><button class="close" aria-label="Close" data-act="closeSheet">×</button></div>
  <a href="${esc(s.url)}" target="_blank" rel="noopener"><img src="${esc(s.url)}" alt="Payment screenshot" style="width:100%;border-radius:12px;border:1px solid var(--line)"></a>`;


// ---------------------------------------------------------------- events
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (fn) { ev.preventDefault(); Promise.resolve(fn(el, ev)).catch(fail); }
});
document.addEventListener('change', (ev) => {
  if (ev.target.dataset?.qty !== undefined && ev.target.dataset.qty) { saveQty(ev.target.dataset.qty, ev.target.value); return; }
  const el = ev.target.closest('[data-change]');
  if (el && CHG[el.dataset.change]) CHG[el.dataset.change](el);
  const m = ev.target.closest('[data-model]');
  if (m && S.sheet) S.sheet[m.dataset.model] = m.value;
});
document.addEventListener('input', (ev) => {
  const m = ev.target.closest('[data-model]');
  if (m && S.sheet) {
    S.sheet[m.dataset.model] = m.value;
    if (m.dataset.model === 'name' && $('#catchips')) { if (S.sheet.catId !== 'ASK') S.sheet.catId = null; $('#catchips').innerHTML = catChipsHtml(S.sheet); }
  }
  if (ev.target.id === 'cnt_q' || ev.target.id === 'pr_q') {
    if (ev.target.id === 'cnt_q') S.countSearch = ev.target.value; else S.priceSearch = ev.target.value;
    clearTimeout(S._srch); const id = ev.target.id;
    S._srch = setTimeout(async () => { await render(); const i = document.getElementById(id); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 350);
  }
  if (ev.target.id === 'freetext') {
    const had = S.draft.trim(); S.draft = ev.target.value;
    if (!!had !== !!S.draft.trim()) { const b = $('#micbtn'); if (b) b.innerHTML = S.draft.trim() ? ICON.send : ICON.mic; }
  }
});
document.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  if (ev.target.id === 'cnt_q' || ev.target.id === 'pr_q') {
    if (ev.target.id === 'cnt_q') S.countSearch = ev.target.value; else S.priceSearch = ev.target.value;
    clearTimeout(S._srch); const id = ev.target.id;
    S._srch = setTimeout(async () => { await render(); const i = document.getElementById(id); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }, 350);
  }
  if (ev.target.id === 'freetext') { ev.preventDefault(); handleText(ev.target.value, 'text'); }
  else if (ev.target.id === 'lg_pin') { ev.preventDefault(); (S.route.signup ? ACT.doSignup : ACT.doLogin)(); }
  else if (ev.target.id === 'sh_amt') { ev.preventDefault(); ev.target.blur(); $('[data-act="saveEntry"]')?.click(); }
});
document.addEventListener('visibilitychange', () => {
  if (S.picking) return;  // coming back from camera/gallery: don't refresh
  if (document.visibilityState === 'visible' && S.profile && S.profile.role !== 'pending') { flushOutbox(); if (S.route.name === 'chat' && S.route.date !== todayIST() && S.profile.role === 'staff') openChat(S.profile.outlet_id, todayIST(), true); else refresh(); }
});

// ---------------------------------------------------------------- start
async function billEntrySet(outletId, date) {
  try {
    const { data, error } = await sb.from('bills').select('entry_id').eq('outlet_id', outletId).eq('date', date);
    if (error) return new Set();
    return new Set((data || []).map((b) => b.entry_id));
  } catch { return new Set(); }
}
async function openChat(outletId, date, replace = false) {
  const { data, error } = await sb.rpc('open_day', { p_outlet: outletId, p_date: date });
  if (error) return fail(error);
  go('chat', { outletId, date, dayId: data.id }, replace);
}
// =====================================================================
// Bill photos & storage (free plan: 1 GB)
//  - payment screenshots are deleted after 7 days (entry stays)
//  - invoice photos: at the limit (default 600 MB) the owner downloads a ZIP
//    bundle: "<Mon-YYYY>_<from>-<to>_<Outlet>/<Party>/<date>.jpg", then the
//    downloaded photos are deleted except the current month (or week).
//    Bill details (party, number, items, totals) always stay in DayClose.
// =====================================================================
const PROOF_KEEP_DAYS = 7;
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const safeName = (s) => String(s || '').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60) || 'Unknown';
const billDate = (b) => b.bill_date || b.date;
function billParty(b) {
  const p = b.party_id ? S.parties.find((x) => x.id === b.party_id) : null;
  return (b.party_name || '').trim() || p?.name || 'Unknown party';
}
const billPaths = (b) => (b.image_paths?.length ? b.image_paths : (b.image_path ? [b.image_path] : []));
const bundlePeriod = () => (S.settings.bill_bundle_period === 'week' ? 'week' : 'fortnight');
const bundleLimit = () => Number(S.settings.bill_bundle_limit_mb || 600);
function keepFrom(per = bundlePeriod()) {
  const t = todayIST();
  if (per !== 'week') return t.slice(0, 8) + '01';                       // this month
  const d = new Date(t + 'T00:00:00Z'); const back = (d.getUTCDay() + 6) % 7;  // Monday of this week
  return addDays(t, -back);
}
function periodFolder(d, per, outletName) {
  const [y, m, day] = d.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  let from, to;
  if (per === 'week') { from = Math.floor((day - 1) / 7) * 7 + 1; to = Math.min(from + 6, last); if (from === 29) to = last; }
  else { from = day <= 15 ? 1 : 16; to = day <= 15 ? 15 : last; }
  const p2 = (n) => String(n).padStart(2, '0');
  return `${MON[m - 1]}-${y}_${p2(from)}-${p2(to)}_${safeName(outletName)}`;
}
async function refreshBillSpace() {
  try { const { data, error } = await sb.rpc('bills_storage'); if (!error) S.billSpace = data; } catch {}
  return S.billSpace;
}
const invoiceMb = (sp = S.billSpace) => (sp ? Math.max(0, Number(sp.total_mb) - Number(sp.proof_mb)) : 0);
// Runs once after an owner/manager logs in
async function houseKeep() {
  try {
    const { data: old } = await sb.rpc('old_proofs', { p_days: PROOF_KEEP_DAYS });
    for (let i = 0; old && i < old.length; i += 100) {
      const chunk = old.slice(i, i + 100);
      const rm = await sb.storage.from('bills').remove(chunk.map((x) => x.proof_path));
      if (rm.error) throw rm.error;
      await sb.rpc('clear_proofs', { p_ids: chunk.map((x) => x.id) });
    }
  } catch (e) { console.warn('Screenshot clean-up:', e); }
  const was = S.billSpace && invoiceMb() >= bundleLimit();
  await refreshBillSpace();
  if (S.route.name === 'home' && (S.billSpace && invoiceMb() >= bundleLimit()) !== was) refresh();
}
async function freeOldPhotos(per = bundlePeriod()) {
  const keep = keepFrom(per);
  const { data, error } = await sb.from('bills').select('id,image_path,image_paths')
    .not('downloaded_at', 'is', null).is('photos_deleted_at', null)
    .or(`bill_date.lt.${keep},and(bill_date.is.null,date.lt.${keep})`).limit(5000);
  if (error) throw error;
  let n = 0;
  for (let i = 0; i < data.length; i += 50) {
    const chunk = data.slice(i, i + 50);
    const paths = chunk.flatMap(billPaths);
    if (paths.length) { const rm = await sb.storage.from('bills').remove(paths); if (rm.error) throw rm.error; }
    const { error: e2 } = await sb.rpc('bills_mark_photos_deleted', { p_ids: chunk.map((b) => b.id) });
    if (e2) throw e2;
    n += chunk.length;
  }
  return n;
}

// ---------- Bills by party (any outlet, oldest first) ----------
VIEWS.bills = async (r) => {
  const outlets = S.outlets.filter((o) => o.kind === 'outlet');
  const sel = r.outletId || S.billsOutlet || outlets[0]?.id;
  S.billsOutlet = sel;
  const { data, error } = await sb.from('bills')
    .select('id,party_name,party_id,bill_no,bill_date,date,total,adds_up,photos_deleted_at,bundle_name')
    .eq('outlet_id', sel).limit(5000);
  if (error) throw error;
  const groups = new Map();
  for (const b of data) {
    const name = billParty(b); const key = name.toLowerCase();
    if (!groups.has(key)) groups.set(key, { name, bills: [] });
    groups.get(key).bills.push(b);
  }
  for (const g of groups.values()) g.bills.sort((a, b) => billDate(a).localeCompare(billDate(b)));
  const g = r.party ? groups.get(r.party) : null;
  const outletSel = `<div class="card"><label class="f" for="bills_outlet">Outlet</label>
    <select class="in" id="bills_outlet" data-change="billsOutlet">${outlets.map((o) => `<option value="${o.id}" ${o.id === sel ? 'selected' : ''}>${esc(o.name)}</option>`).join('')}</select></div>`;
  const body = g
    ? `<div class="card"><h3>${esc(g.name)} · ${g.bills.length} bill${g.bills.length > 1 ? 's' : ''} · ${inr(g.bills.reduce((a, b) => a + Number(b.total || 0), 0))}</h3><div class="list">${g.bills.map((b) => `<button class="li" data-act="viewBillId" data-id="${b.id}">
        <div class="grow"><div class="t">${esc(fmtDate(billDate(b)))}${b.bill_no ? ' · Bill ' + esc(b.bill_no) : ''}${b.adds_up === false ? ' <span class="badge st-mismatch">check total</span>' : ''}</div>
        <div class="s">${b.photos_deleted_at ? '📦 Photo in your bundle ' + esc(b.bundle_name || '') : '🧾 Photo available'}</div></div>
        <div class="a">${b.total != null ? inr(b.total) : ''}</div></button>`).join('')}</div></div>`
    : `<div class="card"><h3>Parties · ${groups.size}</h3><div class="list">${[...groups.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name)).map(([k, x]) => `<button class="li" data-act="billsParty" data-key="${esc(k)}">
        <div class="grow"><div class="t">${esc(x.name)}</div><div class="s">${x.bills.length} bill${x.bills.length > 1 ? 's' : ''} · ${esc(fmtDate(billDate(x.bills[0])))} → ${esc(fmtDate(billDate(x.bills[x.bills.length - 1])))}</div></div>
        <div class="a">${inr(x.bills.reduce((a, b) => a + Number(b.total || 0), 0))}</div></button>`).join('') || '<div class="muted small">No bills for this outlet yet</div>'}</div></div>`;
  return `<div class="screen wide">
    <div class="topbar"><button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
      <div class="grow"><div class="t1">${g ? esc(g.name) : 'Bills by party'}</div><div class="t2">${esc(outletById(sel)?.name || '')} · oldest first</div></div></div>
    <div class="body">${g ? '' : outletSel}${body}</div>
  </div>`;
};
ACT.openBills = () => go('bills');
ACT.billsParty = (el) => go('bills', { outletId: S.billsOutlet, party: el.dataset.key });
CHG.billsOutlet = (el) => { S.billsOutlet = el.value; S.route.outletId = el.value; render(); };

// ---------- Bill photos & space: download bundle, free space ----------
VIEWS.billsArchive = async () => {
  const sp = await refreshBillSpace();
  const per = bundlePeriod();
  const keep = keepFrom(per);
  const [pq, fq] = await Promise.all([
    sb.from('bills').select('id', { count: 'exact', head: true }).is('downloaded_at', null).is('photos_deleted_at', null),
    sb.from('bills').select('id', { count: 'exact', head: true }).not('downloaded_at', 'is', null).is('photos_deleted_at', null)
      .or(`bill_date.lt.${keep},and(bill_date.is.null,date.lt.${keep})`),
  ]);
  const pending = pq.count || 0, freeable = fq.count || 0;
  const inv = invoiceMb(sp), lim = bundleLimit();
  return `<div class="screen wide">
    <div class="topbar"><button class="icon-btn" aria-label="Back" data-act="back">${ICON.back}</button>
      <div class="grow"><div class="t1">Bill photos & space</div><div class="t2">Free storage limit 1 GB</div></div></div>
    <div class="body">
      <div class="card"><h3>Space used</h3>
        <div class="row"><span class="l">Invoice photos</span><span><b>${sp ? inv.toFixed(0) + ' MB' : '—'}</b></span></div>
        <div class="row"><span class="l">Payment screenshots (kept ${PROOF_KEEP_DAYS} days)</span><span>${sp ? Number(sp.proof_mb).toFixed(0) + ' MB' : '—'}</span></div>
        <div class="small muted" style="margin-top:6px">You are asked to download the bundle when invoice photos reach ${lim} MB.</div>
        ${sp && inv >= lim ? `<div class="banner b-short" style="margin-top:8px">Over ${lim} MB — please download the bundle below.</div>` : ''}
      </div>
      <div class="card"><h3>Download bundle</h3>
        <div class="small muted" style="margin-bottom:8px">All invoice photos not downloaded before (${pending} bill${pending === 1 ? '' : 's'}), in one ZIP:<br>
          <b>${per === 'week' ? 'Dec-2026_01-07' : 'Dec-2026_01-15'}_Camp</b> → <b>Party name</b> → <b>2026-12-03.jpg</b><br>
          After you confirm the ZIP is saved, photos are deleted from DayClose except ${per === 'week' ? 'this week' : 'this month'}. Bill details always stay.</div>
        <label class="f">Folders and keeping</label>
        <div class="seg" style="margin:6px 0 10px">
          <button class="${per === 'fortnight' ? 'on' : ''}" data-act="billPeriod" data-v="fortnight">By fortnight · keep this month</button>
          <button class="${per === 'week' ? 'on' : ''}" data-act="billPeriod" data-v="week">By week · keep this week</button>
        </div>
        <button class="btn teal" data-act="makeBundle" ${pending ? '' : 'disabled'}>⬇ Download bundle (${pending} bill${pending === 1 ? '' : 's'})</button>
        <div id="bundleStatus" class="small" style="margin-top:8px"></div>
        <div class="small muted" style="margin-top:6px">Best on the computer (Chrome / Edge): it asks where to save the ZIP.</div>
      </div>
      ${freeable ? `<div class="card"><h3>Free space now</h3>
        <div class="small muted" style="margin-bottom:8px">${freeable} bill${freeable === 1 ? '' : 's'} already downloaded and older than ${per === 'week' ? 'this week' : 'this month'}.</div>
        <button class="btn ghost" data-act="freeBillPhotos">Delete these photos from DayClose</button></div>` : ''}
    </div>
  </div>`;
};
ACT.openBillsArchive = () => go('billsArchive');
ACT.billPeriod = async (el) => {
  const v = el.dataset.v;
  const { error } = await sb.from('settings').update({ bill_bundle_period: v }).eq('id', 1);
  if (error) return fail(error);
  S.settings.bill_bundle_period = v; render();
};
ACT.freeBillPhotos = async (el) => {
  if (!confirm('Delete the photos of bills you have already downloaded? Bill details stay in DayClose.')) return;
  el.disabled = true;
  try { const n = await freeOldPhotos(); toast(`${n} bill photo(s) deleted ✓`); } catch (e) { fail(e); }
  render();
};
ACT.makeBundle = async (el) => {
  const st = (t) => { const x = $('#bundleStatus'); if (x) x.textContent = t; };
  el.disabled = true;
  try {
    st('Collecting bills…');
    const { data: bills, error } = await sb.from('bills')
      .select('id,outlet_id,party_name,party_id,bill_no,bill_date,date,image_path,image_paths')
      .is('downloaded_at', null).is('photos_deleted_at', null).limit(10000);
    if (error) throw error;
    const per = bundlePeriod();
    const files = []; const used = new Set();
    for (const b of bills.sort((x, y) => billDate(x).localeCompare(billDate(y)))) {
      const d = billDate(b); const paths = billPaths(b);
      const dir = `${periodFolder(d, per, outletById(b.outlet_id)?.name || 'Outlet')}/${safeName(billParty(b))}`;
      paths.forEach((p, k) => {
        const base = `${d}${b.bill_no ? ' - ' + safeName(b.bill_no) : ''}${paths.length > 1 ? ' p' + (k + 1) : ''}`;
        let name = `${dir}/${base}.jpg`, n = 2;
        while (used.has(name.toLowerCase())) name = `${dir}/${base} (${n++}).jpg`;
        used.add(name.toLowerCase());
        files.push({ bill: b.id, path: p, name, date: d });
      });
    }
    if (!files.length) { st(''); toast('No new bill photos'); el.disabled = false; return; }
    st('Preparing download links…');
    const urls = {};
    for (let i = 0; i < files.length; i += 100) {
      const { data, error: e2 } = await sb.storage.from('bills').createSignedUrls(files.slice(i, i + 100).map((f) => f.path), 3600);
      if (e2) throw e2;
      for (const x of data) if (x.signedUrl) urls[x.path] = x.signedUrl;
    }
    const zipName = `DayClose bills upto ${todayIST()}.zip`;
    let target = null;
    if (window.showSaveFilePicker) {
      try { target = await window.showSaveFilePicker({ suggestedName: zipName, types: [{ description: 'ZIP file', accept: { 'application/zip': ['.zip'] } }] }); }
      catch (e) { if (e.name === 'AbortError') { st(''); el.disabled = false; return; } }
    }
    const { downloadZip } = await import('https://esm.sh/client-zip@2.4.5');
    const missing = new Set();
    async function* gen() {
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        st(`Adding photo ${i + 1} of ${files.length}…`);
        const u = urls[f.path];
        const res = u ? await fetch(u).catch(() => null) : null;
        if (!res || !res.ok) { missing.add(f.bill); continue; }
        yield { name: f.name, input: res, lastModified: new Date(f.date + 'T12:00:00') };
      }
    }
    const zip = downloadZip(gen());
    if (target) {
      const w = await target.createWritable();
      await zip.body.pipeTo(w);
    } else {
      const blob = await zip.blob();
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = zipName;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    }
    const ok = bills.filter((b) => billPaths(b).length && !missing.has(b.id));
    st(`ZIP saved: ${files.length - [...missing].length} photo(s) from ${ok.length} bill(s).${missing.size ? ` ${missing.size} bill(s) could not be added and stay in DayClose.` : ''}`);
    const per2 = per === 'week' ? 'this week' : 'this month';
    if (!confirm(`Open the ZIP "${zipName}" and check the photos.\n\nIs it saved and opening correctly?\n\nOK = yes: DayClose remembers these bills as downloaded and deletes their photos (except ${per2}).\nCancel = not yet: nothing is deleted.`)) { el.disabled = false; return; }
    for (let i = 0; i < ok.length; i += 200) {
      const { error: e3 } = await sb.rpc('bills_mark_downloaded', { p_ids: ok.slice(i, i + 200).map((b) => b.id), p_bundle: zipName.replace(/\.zip$/, '') });
      if (e3) throw e3;
    }
    st('Deleting downloaded photos…');
    const n = await freeOldPhotos(per);
    const sp = await refreshBillSpace();
    toast(`Bundle done ✓ · ${n} bill photo(s) deleted`);
    if (sp && invoiceMb(sp) >= bundleLimit() && per === 'fortnight') {
      alert(`Invoice photos still use ${invoiceMb(sp).toFixed(0)} MB (this month's bills).\nSwitch "Folders and keeping" to "By week · keep this week" and tap "Free space now" to keep only this week's photos.`);
    }
    render();
  } catch (e) { el.disabled = false; st(''); fail(e); }
};

const BOOT_KEY = 'dayclose-boot';
async function afterLogin(sessionUser) {
  let user = sessionUser;
  if (!user) { ({ data: { user } } = await sb.auth.getUser()); }
  if (!user) return go('login', {}, true);
  S.user = user;
  // Open straight away with what this phone had last time; fresh data follows in the background
  let cached = null;
  try { cached = JSON.parse(localStorage.getItem(BOOT_KEY) || 'null'); } catch {}
  if (cached && cached.uid === user.id && cached.profile && cached.ref) {
    S.profile = cached.profile;
    Object.assign(S, cached.ref);
    if (!['pending'].includes(S.profile.role) && !(S.profile.role === 'staff' && !S.profile.outlet_id)) {
      startSession();
      loadBoot(user).then((changed) => { if (changed) refresh(); }).catch(() => {});
      return;
    }
  }
  try { await loadBoot(user); } catch (e) { return fail(e); }
  const p = S.profile;
  if (!p || p.role === 'pending' || (p.role === 'staff' && !p.outlet_id)) return go('pending', {}, true);
  startSession();
}
async function loadBoot(user) {
  const { data: p, error } = await sb.from('profiles').select('*').eq('user_id', user.id).maybeSingle();
  if (error) throw error;
  const before = JSON.stringify([S.profile, S.outlets, S.cats, S.items, S.parties, S.settings]);
  S.profile = p;
  if (p && p.role !== 'pending') await loadRef();
  const ref = { outlets: S.outlets, cats: S.cats, items: S.items, parties: S.parties, settings: S.settings };
  try { localStorage.setItem(BOOT_KEY, JSON.stringify({ uid: user.id, profile: p, ref })); } catch {}
  return before !== JSON.stringify([S.profile, S.outlets, S.cats, S.items, S.parties, S.settings]);
}
function startSession() {
  const p = S.profile;
  subscribe();
  flushOutbox();
  savePushSub(true);  // keeps this phone's alerts linked to this login
  if (['owner', 'manager'].includes(p.role)) setTimeout(houseKeep, 15000);  // old payment screenshots + storage size (after the app has opened)
  if (p.role === 'staff') return openChat(p.outlet_id, todayIST(), true);
  go('home', { date: todayIST() }, true);
}
// If the app is still on the logo after 20 s (very slow internet, stuck old files), offer a way out
function bootWatchdog() {
  setTimeout(() => {
    if (!document.querySelector('#app .splash')) return;
    const el = document.querySelector('#app');
    el.innerHTML = `<div class="login"><div class="logo">DayClose</div>
      <div class="banner b-note">Taking too long to open. Check the internet, then tap Try again.<br>बहुत देर हो रही है — इंटरनेट देखें, फिर Try again दबाएँ।</div>
      <button class="btn teal" onclick="location.reload()">Try again</button>
      <button class="btn ghost" id="dc-fresh">Load fresh app files</button></div>`;
    document.getElementById('dc-fresh').onclick = async () => {
      try { for (const r of (await navigator.serviceWorker?.getRegistrations?.()) || []) await r.unregister(); } catch {}
      try { for (const k of await caches.keys()) await caches.delete(k); } catch {}
      location.reload();
    };
  }, 20000);
}
bootWatchdog();
async function boot() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
    // No automatic reload when a new version installs: app files are always fetched fresh
    // from the internet (network-first), so the app is already up to date when it opens.
  }
  if (CONFIG.SUPABASE_URL.includes('YOUR-PROJECT')) {
    $('#app').innerHTML = '<div class="login"><div class="logo">DayClose</div><div class="banner b-short">Open config.js and add your Supabase URL and key.</div></div>';
    return;
  }
  try {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return go('login', {}, true);
    await afterLogin(session.user);
  } catch (e) { fail(e); go('login', {}, true); }
}
boot();
