// =====================================================================
// DayClose · face punch (selfie attendance)
// The camera picture never leaves the phone and is never saved. The phone
// turns the face into a "faceprint" (128 numbers) and sends only that; the
// database decides who it is. A random "moving selfie" check (blink, turn
// head, look up/down) stops someone using a photo of another person.
// Library: face-api (vladmandic) from jsDelivr, cached by the app after first use.
// =====================================================================
const LIB = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/dist/face-api.esm.js';
const MODELS = 'https://cdn.jsdelivr.net/npm/@vladmandic/face-api@1.7.15/model/';
let api = null;

async function loadApi(onStatus) {
  if (api) return api;
  onStatus?.('Getting face reader ready… (first time takes a minute)');
  const f = await import(LIB);
  await f.tf.ready();
  await Promise.all([
    f.nets.tinyFaceDetector.loadFromUri(MODELS),
    f.nets.faceLandmark68Net.loadFromUri(MODELS),
    f.nets.faceRecognitionNet.loadFromUri(MODELS),
  ]);
  api = f;
  return f;
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// ---- overlay UI (lives outside the normal screen so app refreshes don't touch it)
function ui() {
  let root = document.getElementById('face-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'face-root';
    document.body.appendChild(root);
  }
  return root;
}
function shell(title) {
  const root = ui();
  root.innerHTML = `<div class="fc">
    <div class="fc-top"><b>${esc(title)}</b><button class="fc-x" aria-label="Close" data-fc="close">×</button></div>
    <div class="fc-cam"><video playsinline muted autoplay></video><div class="fc-ring"></div></div>
    <div class="fc-say"></div><div class="fc-sub"></div><div class="fc-bar"><i></i></div>
    <div class="fc-actions"></div>
  </div>`;
  return {
    root,
    video: root.querySelector('video'),
    say: (t, cls = '') => { const e = root.querySelector('.fc-say'); e.innerHTML = t; e.className = 'fc-say ' + cls; },
    sub: (t) => { root.querySelector('.fc-sub').innerHTML = t || ''; },
    bar: (p) => { root.querySelector('.fc-bar i').style.width = Math.max(0, Math.min(100, p)) + '%'; },
    ring: (cls) => { root.querySelector('.fc-ring').className = 'fc-ring ' + (cls || ''); },
    actions: (html) => { root.querySelector('.fc-actions').innerHTML = html; },
  };
}
function closeUi() {
  const root = document.getElementById('face-root');
  if (root) root.innerHTML = '';
}

class Cancelled extends Error {}

async function openStream(video, facing) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } }, audio: false });
  video.srcObject = stream;
  const stop = () => stream.getTracks().forEach((t) => t.stop());
  // wait for the first picture (max 8 s), then make sure it is not a black picture
  const ready = await Promise.race([
    new Promise((r) => { if (video.readyState >= 2) r(true); else video.onloadeddata = () => r(true); }),
    sleep(8000).then(() => false),
  ]);
  await video.play().catch(() => {});
  if (!ready || !video.videoWidth) return { stop, black: true };
  return { stop, black: await isBlack(video) };
}

// true when the camera only gives a black picture (camera switched off in the phone, or busy)
async function isBlack(video) {
  const c = document.createElement('canvas'); c.width = 32; c.height = 24;
  const g = c.getContext('2d', { willReadFrequently: true });
  let best = 0;
  for (let i = 0; i < 6; i++) {
    try {
      g.drawImage(video, 0, 0, 32, 24);
      const d = g.getImageData(0, 0, 32, 24).data;
      let sum = 0;
      for (let k = 0; k < d.length; k += 4) sum += d[k] + d[k + 1] + d[k + 2];
      best = Math.max(best, sum / (d.length / 4) / 3);
    } catch { return false; }
    if (best > 10) return false;
    await sleep(400);
  }
  return true;
}

async function startCamera(video, say) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This phone browser cannot open the camera');
  // front camera; if it is black, try it once more (it may have been busy), then the back camera
  for (const [facing, wait] of [['user', 0], ['user', 900], ['environment', 300]]) {
    if (wait) { video.srcObject = null; await sleep(wait); }
    if (facing === 'environment') say?.('Front camera shows nothing — trying the back camera… · पीछे का कैमरा');
    const r = await openStream(video, facing);
    if (!r.black) return r.stop;
    r.stop();
  }
  video.srcObject = null;
  throw new Error('The camera shows only a black picture. ' +
    '1) Pull down the phone\'s top panel and turn ON "Camera access". ' +
    '2) Close the Camera app / WhatsApp / any scanner app. ' +
    '3) Close DayClose and open it again. · कैमरा काला दिख रहा है: फ़ोन में "Camera access" चालू करें, दूसरे ऐप बंद करें, फिर DayClose दोबारा खोलें।');
}

// ---- face measurements from the 68 landmark points
function measure(lm, box) {
  const p = lm.positions;
  const ear = (a) => (dist(p[a + 1], p[a + 5]) + dist(p[a + 2], p[a + 4])) / (2 * dist(p[a], p[a + 3]));
  const eyeL = p[36], eyeR = p[45], nose = p[30], chin = p[8];
  const mid = { x: (eyeL.x + eyeR.x) / 2, y: (eyeL.y + eyeR.y) / 2 };
  const eyeD = dist(eyeL, eyeR);
  return {
    ear: (ear(36) + ear(42)) / 2,
    yaw: (nose.x - mid.x) / eyeD, // turns sideways
    pitch: (nose.y - mid.y) / (chin.y - mid.y), // looks up / down
    size: box.width,
  };
}

// one frame: { m, det } or a problem text
async function look(f, video, withDesc = false) {
  const opts = new f.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.45 });
  const all = await f.detectAllFaces(video, opts);
  if (!all.length) return { problem: 'Face not seen · चेहरा कैमरे के सामने लाएँ' };
  const big = all.filter((d) => d.box.width > video.videoWidth * 0.12);
  if (big.length > 1) return { problem: 'Only one person in front of the camera · केवल एक व्यक्ति' };
  const box = (big[0] || all[0]).box;
  if (box.width < video.videoWidth * 0.15) return { problem: 'Come closer · थोड़ा पास आएँ' };
  let q = f.detectSingleFace(video, opts).withFaceLandmarks();
  if (withDesc) q = q.withFaceDescriptor();
  const det = await q;
  if (!det) return { problem: 'Face not seen · चेहरा कैमरे के सामने लाएँ' };
  return { det, m: measure(det.landmarks, det.detection.box) };
}

const CHALLENGES = [
  { key: 'turn', text: 'Turn your head a little to the side · सिर थोड़ा सा बगल में घुमाएँ' },
  { key: 'nod', text: 'Nod your head (yes) · सिर हाँ में हिलाएँ' },
  { key: 'blink', text: 'Blink your eyes · पलकें झपकाएँ' },
];
function pickChallenges(n = 2) {
  // head moves first (easiest to see), blink only when 3 moves are asked
  const head = CHALLENGES.filter((c) => c.key !== 'blink').sort(() => Math.random() - 0.5);
  return [...head, CHALLENGES.find((c) => c.key === 'blink')].slice(0, n);
}

// Runs the moving-selfie check and returns faceprints taken during it.
// Throws Cancelled if closed. wantDescs = how many faceprints to collect.
async function liveCapture(s, f, { wantDescs = 2, steps = 2, isCancelled }) {
  const descs = [];
  const check = () => { if (isCancelled()) throw new Cancelled(); };
  const grabDesc = async () => {
    const r = await look(f, s.video, true);
    if (r.det?.descriptor && r.det.detection.score > 0.6) descs.push(Array.from(r.det.descriptor));
    return r;
  };

  // 1. steady face, first faceprint
  s.say('Look at the camera · कैमरे में देखें');
  let steady = 0, base = null;
  const t0 = Date.now();
  while (steady < 3) {
    check();
    if (Date.now() - t0 > 30000) throw new Error('Face not seen clearly. Try with more light.');
    const r = await look(f, s.video);
    if (r.problem) { s.sub(r.problem); s.ring('bad'); steady = 0; await sleep(120); continue; }
    s.sub(''); s.ring('ok'); steady++;
    base = base ? { ear: (base.ear * 3 + r.m.ear) / 4, yaw: (base.yaw * 3 + r.m.yaw) / 4, pitch: (base.pitch * 3 + r.m.pitch) / 4 } : r.m;
    await sleep(80);
  }
  await grabDesc();

  // 2. random movement(s) — small moves are enough; a still photo cannot move at all
  let list = pickChallenges(steps);
  for (let i = 0; i < list.length; i++) {
    let c = list[i];
    s.say(c.text, 'go');
    s.bar(0);
    let done = false, phase = 0, closed = false, lost = 0, peak = 0, switched = false;
    let tc = Date.now();
    while (!done) {
      check();
      if (Date.now() - tc > 20000) {
        // not seen: try one other, easier move once before giving up
        if (!switched) {
          switched = true;
          c = CHALLENGES.find((x) => x.key !== c.key && x.key !== 'blink') || CHALLENGES[0];
          s.say(c.text, 'go'); s.sub('Slowly · धीरे-धीरे');
          phase = 0; peak = 0; tc = Date.now(); continue;
        }
        throw new Error('Movement not seen. Hold the phone steady and move your head slowly.');
      }
      const r = await look(f, s.video);
      if (r.problem) { s.sub(r.problem); if (++lost > 60) throw new Error('Face lost. Try again.'); await sleep(60); continue; }
      const m = r.m;
      if (c.key === 'blink') {
        const drop = 1 - m.ear / base.ear;
        peak = Math.max(peak, drop);
        s.bar(Math.min(100, (drop / 0.18) * 100));
        if (!closed && drop > 0.18) closed = true;
        if (closed && drop < 0.08) done = true;
      } else {
        const v = c.key === 'turn' ? Math.abs(m.yaw - base.yaw) : Math.abs(m.pitch - base.pitch);
        const need = c.key === 'turn' ? 0.08 : 0.04;
        if (phase === 0) {
          s.bar(Math.min(100, (v / need) * 100));
          if (v > need) { phase = 1; s.sub('Good ✓ now back to the front · अब सीधा'); }
        } else if (v < need * 0.5) done = true;
      }
      if (!done && phase === 0 && !closed) s.sub(r.problem ? r.problem : '');
      await sleep(40);
    }
    s.bar(100); s.sub('✓');
    await grabDesc();
  }

  // 3. a few more faceprints looking straight
  s.say('Look straight at the camera · सीधे देखें', 'go');
  let tries = 0;
  while (descs.length < wantDescs && tries < 30) { check(); tries++; await grabDesc(); await sleep(150); }
  if (descs.length < Math.min(2, wantDescs)) throw new Error('Face not read well. Try with more light.');
  // the same face must be there from start to end (no swapping phone / person)
  const d0 = descs[0], dN = descs[descs.length - 1];
  const e = Math.sqrt(d0.reduce((a, v, k) => a + (v - dN[k]) ** 2, 0));
  if (e > 0.5) throw new Error('The face changed during the check. Try again.');
  return descs;
}

function avg(descs) {
  const out = new Array(128).fill(0);
  for (const d of descs) for (let i = 0; i < 128; i++) out[i] += d[i] / descs.length;
  return out.map((v) => Math.round(v * 1e6) / 1e6);
}
const round = (d) => d.map((v) => Math.round(v * 1e6) / 1e6);

// Generic flow wrapper: opens the camera, runs body(s, f, isCancelled), always cleans up.
async function withCamera(title, body) {
  const s = shell(title);
  let cancelled = false, stop = null;
  s.root.querySelector('[data-fc="close"]').onclick = () => { cancelled = true; stop?.(); closeUi(); };
  try {
    s.say('Opening camera… · कैमरा खुल रहा है');
    const f = await loadApi((t) => s.say(t));
    if (cancelled) throw new Cancelled();
    stop = await startCamera(s.video, (m) => s.say(m));
    return await body(s, f, () => cancelled);
  } finally {
    stop?.();
  }
}

function resultScreen(s, html, cls, buttons = '<button class="btn teal" data-fc="close2">OK</button>') {
  s.video.srcObject = null;
  s.root.querySelector('.fc-cam').classList.add('done');
  s.say(html, cls);
  s.sub('');
  s.bar(100);
  s.actions(buttons);
  const b = s.root.querySelector('[data-fc="close2"]');
  if (b) b.onclick = closeUi;
}

// ===================== PUBLIC =====================

/** Punch in / out at an outlet phone. staffList: [{id,name}] for the "not recognised" fallback. */
export async function facePunch({ sb, outletId, staffList, onDone }) {
  let fails = 0;
  try {
    await withCamera('Punch in / out · हाज़िरी', async (s, f, isCancelled) => {
      while (true) {
        let descs;
        try {
          descs = await liveCapture(s, f, { wantDescs: 3, steps: 0, isCancelled }); // punch: just recognise the face
        } catch (e) {
          if (e instanceof Cancelled) throw e;
          fails++;
          if (fails >= 3) return notRecognised(s);
          s.say(esc(e.message), 'bad'); s.ring('bad'); await sleep(2200); continue;
        }
        s.say('Checking… · जाँच हो रही है');
        const { data, error } = await sb.rpc('att_face_punch', { p_outlet: outletId, p_desc: avg(descs) });
        if (error) throw error;
        if (data.status === 'ok' || data.status === 'repeat') {
          const t = new Date(data.at).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' });
          const inOut = data.kind === 'in' ? 'IN · आए' : 'OUT · गए';
          resultScreen(s, `✓ ${esc(data.name)}<br><span class="big">${inOut} ${esc(t)}</span>${data.status === 'repeat' ? '<br><small>Already punched just now</small>' : ''}`, 'ok');
          onDone?.();
          return;
        }
        fails++;
        if (fails >= 3) return notRecognised(s);
        s.say(`Face not recognised (try ${fails} of 3) · पहचान नहीं हुई`, 'bad'); s.ring('bad');
        await sleep(2200);
      }
    });
  } catch (e) {
    if (e instanceof Cancelled) return;
    showError(e);
  }

  function notRecognised(s) {
    return new Promise((resolve) => {
      resultScreen(s, 'Face not recognised · पहचान नहीं हुई<br><small>Pick your name — the manager will approve it · अपना नाम चुनें</small>', 'bad',
        `<div class="fc-names">${staffList.map((p) => `<button class="btn ghost" data-fc-pick="${p.id}">${esc(p.name)}</button>`).join('')}</div>
         <button class="btn ghost" data-fc="close2">Cancel</button>`);
      s.root.querySelector('[data-fc="close2"]').onclick = () => { closeUi(); resolve(); };
      s.root.querySelectorAll('[data-fc-pick]').forEach((b) => {
        b.onclick = async () => {
          b.disabled = true;
          const { data, error } = await sb.rpc('att_punch_request', { p_staff: b.dataset.fcPick, p_outlet: outletId });
          if (error) { s.say(esc(error.message), 'bad'); b.disabled = false; return; }
          resultScreen(s, `${esc(data.name)} · ${data.kind === 'in' ? 'IN' : 'OUT'}<br><small>Sent to the manager for approval · मैनेजर की मंज़ूरी के लिए भेजा</small>`, 'note');
          onDone?.();
          resolve();
        };
      });
    });
  }
}

/** Register a face. person: {id,name}. needRegistrar: outlet phone (registrar's face checked first). */
export async function faceRegister({ sb, person, needRegistrar, onDone }) {
  try {
    await withCamera('Register face · ' + person.name, async (s, f, isCancelled) => {
      let registrar = null;
      if (needRegistrar) {
        s.sub('');
        s.actions('');
        s.say('First the person registering: look at the camera<br><small>पहले रजिस्टर करने वाला व्यक्ति</small>');
        await sleep(1500);
        const r = await liveCapture(s, f, { wantDescs: 2, steps: 1, isCancelled });
        registrar = avg(r);
        s.say(`Now ${esc(person.name)}: look at the camera<br><small>अब ${esc(person.name)}</small>`, 'go');
        s.bar(0);
        await sleep(2500);
      }
      s.sub('By registering, this person agrees that DayClose keeps a faceprint (numbers, not a photo) for attendance.');
      const descs = await liveCapture(s, f, { wantDescs: 5, steps: 2, isCancelled });
      s.say('Saving… · सेव हो रहा है');
      const { error } = await sb.rpc('att_face_enroll', { p_staff: person.id, p_descs: descs.map(round), p_registrar: registrar });
      if (error) throw error;
      resultScreen(s, `✓ Face registered · ${esc(person.name)}`, 'ok');
      onDone?.();
    });
  } catch (e) {
    if (e instanceof Cancelled) return;
    showError(e);
  }
}

function showError(e) {
  const root = ui();
  const msg = e?.name === 'NotAllowedError' ? 'Camera permission was refused. Allow the camera for DayClose in the phone settings.' : (e?.message || String(e));
  if (!root.innerHTML) shell('DayClose');
  const s = { root };
  root.querySelector('.fc-cam')?.classList.add('done');
  root.querySelector('.fc-say').innerHTML = esc(msg);
  root.querySelector('.fc-say').className = 'fc-say bad';
  root.querySelector('.fc-actions').innerHTML = '<button class="btn teal" data-fc="close2">OK</button>';
  root.querySelector('[data-fc="close2"]').onclick = closeUi;
  const v = root.querySelector('video'); if (v) v.srcObject = null;
  void s;
}
