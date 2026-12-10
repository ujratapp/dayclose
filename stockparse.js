// Reads a WhatsApp stock list ("Spicy chicken 90kg", "12pkt tomato ketchup", "Palm oil adha pipa")
// and matches each line to an item of the price list. Used for stock counts and stock sent between outlets.

const UNIT_WORDS = {
  kg: 'kg', kgs: 'kg', kilo: 'kg', kilos: 'kg', kgm: 'kg',
  g: 'g', gm: 'g', gms: 'g', gram: 'g', grams: 'g', grm: 'g', grms: 'g', gr: 'g',
  l: 'ltr', lt: 'ltr', ltr: 'ltr', ltrs: 'ltr', litre: 'ltr', liter: 'ltr', litres: 'ltr', liters: 'ltr',
  ml: 'ml',
  pkt: 'pkt', pkts: 'pkt', packet: 'pkt', packets: 'pkt', pack: 'pkt', packs: 'pkt', pk: 'pkt',
  pc: 'pc', pcs: 'pc', pic: 'pc', pics: 'pc', piece: 'pc', pieces: 'pc', nos: 'pc', no: 'pc', nag: 'pc',
  box: 'box', boxes: 'box', bx: 'box',
  bag: 'bag', bags: 'bag', bori: 'bag',
  pipa: 'tin', tin: 'tin', tins: 'tin', dabba: 'tin', can: 'tin',
  bottle: 'bottle', bottles: 'bottle', btl: 'bottle',
  dozen: 'dozen', dz: 'dozen',
};
const HALF_WORDS = { adha: 0.5, aadha: 0.5, half: 0.5, aadhi: 0.5, adhi: 0.5, pauna: 0.75, sawa: 1.25, dedh: 1.5, dhai: 2.5 };
const FULL_WORDS = new Set(['full', 'pura', 'poora', 'bhara']);

const clean = (s) => s.toLowerCase().replace(/(\d)\.(\d)/g, '$1․$2').replace(/[^a-z0-9․ऀ-ॿ ]+/g, ' ').replace(/․/g, '.').replace(/\s+/g, ' ').trim();

/** One WhatsApp line -> { raw, name, qty, unit } (qty null when no number was found). */
export function parseLine(raw) {
  let s = ' ' + raw.toLowerCase().replace(/(\d),(\d)/g, '$1$2') + ' ';
  // "1kg500grm" / "1 kg 500 gm" -> 1.5 kg
  s = s.replace(/(\d+(?:\.\d+)?)\s*(kg|kgs|kilo)\s*(\d+)\s*(g|gm|gms|grm|grms|gram|grams)\b/g, (m, a, _u, b) => ` ${Number(a) + Number(b) / 1000}kg `);
  s = s.replace(/(\d+(?:\.\d+)?)\s*(l|lt|ltr|litre|liter)\s*(\d+)\s*ml\b/g, (m, a, _u, b) => ` ${Number(a) + Number(b) / 1000}ltr `);
  // split numbers glued to words: "90kg" -> "90 kg", "jalpino4kg" -> "jalpino 4 kg"
  s = s.replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2');
  const words = clean(s).split(' ').filter(Boolean);
  let qty = null, unit = '', mult = null;
  const nameWords = [];
  const nums = [];
  const isNum = (w) => /^\d+(\.\d+)?$/.test(w || '');
  const unitAt = words.findIndex((w, i) => UNIT_WORDS[w] && (isNum(words[i - 1]) || HALF_WORDS[words[i - 1]] != null));
  const hasNum = words.some(isNum);
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (isNum(w)) {
      if (words[i + 1] === 'inch' || words[i + 1] === 'in') { nameWords.push(w); i++; continue; } // a size: part of the name
      nums.push({ v: Number(w), i }); continue;
    }
    if (UNIT_WORDS[w] && (i === unitAt || (unitAt < 0 && !unit && hasNum))) { unit = UNIT_WORDS[w]; continue; }
    if (HALF_WORDS[w] != null) { mult = HALF_WORDS[w]; continue; }
    if (FULL_WORDS.has(w) && (!hasNum || ['tin', 'bag', 'box'].includes(UNIT_WORDS[words[i - 1]] || UNIT_WORDS[words[i + 1]]))) { if (mult == null) mult = 1; continue; }
    nameWords.push(w);
  }
  // a size number right before "inch"/"ml"/"gm" style words is part of the name (e.g. "Pizza box 12inch", "Bun 4inch", "8grm 17 box")
  if (nums.length > 1) {
    // keep the number that is followed by the main unit as the quantity; the others go into the name
    const byUnit = nums.find((n) => n.i + 1 === unitAt);
    const q = byUnit || nums[nums.length - 1];
    qty = q.v;
    for (const n of nums) if (n !== q) nameWords.push(String(n.v));
  } else if (nums.length === 1) qty = nums[0].v;
  if (mult != null) qty = qty == null ? mult : qty * mult;
  if (unit === 'g') { qty = qty == null ? null : qty / 1000; unit = 'kg'; }
  if (unit === 'ml') { qty = qty == null ? null : qty / 1000; unit = 'ltr'; }
  const name = nameWords.join(' ').trim();
  return { raw: raw.trim(), name, qty, unit };
}

export function parseList(text) {
  const out = [];
  let prev = null;
  for (const line of String(text || '').split(/\r?\n/)) {
    const t = line.replace(/^[\s.\-*•·\d]+[.)]\s+/, '').trim();
    if (!t || t.startsWith('#')) continue;
    if (/^(this is|ye|yeh|total|for kondhwa|for camp|camp|kondhwa|stock|opening|closing)\b/i.test(t) && !/\d/.test(t)) continue;
    const p = parseLine(t);
    // a line with only a quantity ("20 pic") belongs to the line before it ("Campa orange")
    if (!p.name && p.qty != null && prev && prev.qty == null) { prev.qty = p.qty; prev.unit = prev.unit || p.unit; prev.raw += ' ' + p.raw; continue; }
    if (!p.name) continue;
    out.push(p);
    prev = p;
  }
  return out;
}

// ---------- matching
const ALIAS_WORDS = {
  cerrebge: 'carry bag', cereebge: 'carry bag', carrybag: 'carry bag', cary: 'carry', bage: 'bag',
  mall: 'small', smole: 'small', smol: 'small', choti: 'small', chota: 'small', bada: 'large', badi: 'large',
  frys: 'fries', frech: 'french', franch: 'french', frise: 'fries', masal: 'masala',
  pati: 'patty', patti: 'patty', pety: 'patty', petty: 'patty', paty: 'patty',
  veggie: 'veg', veggies: 'veg', nuget: 'nuggets', nugets: 'nuggets', nugget: 'nuggets', pop: 'pops',
  mayo: 'mayonaise', mayonnaise: 'mayonaise', toping: 'topping', topings: 'topping',
  chiily: 'chilli', chilly: 'chilli', chili: 'chilli', fleks: 'flex', flakes: 'flex', flake: 'flex',
  jalpino: 'jalepeno', jalapeno: 'jalepeno', jalapino: 'jalepeno',
  oill: 'oil', sunflower: 'sunflower', sun: 'sunflower',
  filer: 'filler', fillers: 'filler', fillar: 'filler',
  buket: 'bucket', glubs: 'gloves', gloves: 'gloves', glove: 'gloves',
  leman: 'lemon', current: 'current', turken: 'turken', lebnese: 'lebanese',
  paking: 'packing', packing: 'packing', pauch: 'sachete', pouch: 'sachete', sachet: 'sachete',
  ketchup: 'ketchup', tomato: 'ketchup', strawbery: 'strawberry', hazelnut: 'hazelnut',
  garbage: 'garbag', papar: 'paper', palat: 'plate', plat: 'plate',
  shak: 'shake', pepper: 'paper', butter: 'butter',
  pyaj: 'onion', pyaz: 'onion',
};
const tokens = (s) => clean(s.replace(/(\d)\s*("|inch\b|in\b)/gi, '$1 ')).split(' ').filter((w) => w && !['inch', 'of'].includes(w))
  .flatMap((w) => (ALIAS_WORDS[w] || w).split(' '));

function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[n];
}
const wordSim = (a, b) => {
  if (a === b) return 1;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return 0.85;
  const d = lev(a, b), L = Math.max(a.length, b.length);
  return L >= 4 && d <= Math.max(1, Math.floor(L / 4)) ? 1 - d / L : 0;
};

/** score 0..1 of a parsed name against an item name */
export function similarity(name, itemName) {
  const a = tokens(name), b = tokens(itemName);
  if (!a.length || !b.length) return 0;
  let hit = 0;
  for (const w of a) hit += Math.max(0, ...b.map((x) => wordSim(w, x)));
  let back = 0;
  for (const w of b) back += Math.max(0, ...a.map((x) => wordSim(w, x)));
  return (hit / a.length) * 0.65 + (back / b.length) * 0.35;
}

/**
 * catalog: [{ key, name, name_hi, unit }], aliases: { "normalised name": key }
 * returns each parsed line with .match (catalog item or null), .score and .options (best few)
 */
export function matchList(lines, catalog, aliases = {}) {
  return lines.map((p) => {
    const ak = aliasKey(p.name);
    const fixed = aliases[ak] && catalog.find((c) => c.key === aliases[ak]);
    const scored = catalog.map((c) => ({ c, s: Math.max(similarity(p.name, c.name), c.name_hi ? similarity(p.name, c.name_hi) : 0) }))
      .filter((x) => x.s > 0.2).sort((x, y) => y.s - x.s);
    const best = fixed ? { c: fixed, s: 1 } : scored[0];
    return { ...p, match: best && best.s >= 0.6 ? best.c : null, score: best ? best.s : 0, options: scored.slice(0, 6).map((x) => x.c), remembered: !!fixed };
  });
}
export const aliasKey = (name) => tokens(name).join(' ');
