/* Water Lab simulation. Pure functions: no DOM, no 3D. Used by the page and by the tests.
   Units: river flow in cusecs, plant flow in MLD (million litres a day), quality in mg/L.
   mg/L x MLD = kg per day. */
(() => {
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MLD_PER_CUSEC = 2.4466;
// Three real dams. full, cap: published full level (ft) and storage (TMC). now: published level on 28 Dec 2026. sill, inflow, canal: model values.
const DAMS = {
  M: { full: 120, sill: 100, cap: 93.47, gates: 16, wide: 60, exp: 1.925, now: 61.64, sluice: 25000, canal: 2000, inflow: 9000 },
  B: { full: 105, sill: 88, cap: 32.8, gates: 9, wide: 40, exp: 2.2, now: 77.97, sluice: 8000, canal: 3000, inflow: 2600 },
  A: { full: 90, sill: 75.6, cap: 4.047, gates: 9, wide: 30, exp: 2.2, now: 63.06, sluice: 3000, canal: 1200, inflow: 700 }
};
const volOf = (ft, D = DAMS.M) => D.cap * Math.pow(clamp(ft, 0, D.full) / D.full, D.exp);
const ftOf = (v, D = DAMS.M) => D.full * Math.pow(clamp(v, 0, D.cap) / D.cap, 1 / D.exp);
const KEYS = ['tds', 'cod', 'bod', 'tss', 'col', 'cr', 'ec'];
const PARAMS = {
  ph:  { n: 'pH', u: '', max: 14 },
  tds: { n: 'Salt (TDS)', u: 'mg/L', max: 12000 },
  cod: { n: 'Chemicals (COD)', u: 'mg/L', max: 4000 },
  bod: { n: 'Organic waste (BOD)', u: 'mg/L', max: 1500 },
  tss: { n: 'Solids (TSS)', u: 'mg/L', max: 1200 },
  col: { n: 'Dye colour', u: 'PtCo', max: 2500 },
  cr:  { n: 'Chromium', u: 'mg/L', max: 60 },
  ec:  { n: 'Germs (E. coli)', u: 'per 100 mL', max: 1000000 }
};
// What the clean tank must meet before it may go to crops.
const LIMIT = { phLo: 6.5, phHi: 8.5, tds: 2000, cod: 250, bod: 30, tss: 100, col: 150, cr: 0.1, ec: 1000 };
// Lower grades of water have their own jobs, so they have their own limits. These two sets are choices made for this model.
const USE1 = { phLo: 6, phHi: 9, tds: 12000, cod: 1200, bod: 500, tss: 150, col: 900, cr: 2, ec: 200000 }; // road dust, no contact
const USE2 = { phLo: 6.5, phHi: 8.7, tds: 9000, cod: 250, bod: 30, tss: 30, col: 150, cr: 0.5, ec: 1000 }; // washing, toilets, fire service
const RIVER_LIMIT = { phLo: 6.5, phHi: 8.5, tds: 500, cod: 30, bod: 3, tss: 60, col: 30, cr: 0.05, ec: 2500 };
const RIVER = { ph: 7.6, tds: 260, cod: 10, bod: 1.6, tss: 22, col: 8, cr: 0.004, ec: 200 };
const POND = { ph: 8.7, tds: 720, cod: 85, bod: 32, tss: 140, col: 70, cr: 0.02, ec: 3000 };
const FACTORY = {
  textile:  { n: 'Textile dyeing unit', src: 'textile_dyeing', q: 30, w: { ph: 10.2, tds: 6200, cod: 950, bod: 310, tss: 320, col: 1300, cr: 0.6, ec: 30000 } },
  tannery:  { n: 'Leather tannery', src: 'tannery', q: 14, w: { ph: 4.2, tds: 8200, cod: 1750, bod: 720, tss: 900, col: 520, cr: 38, ec: 90000 } },
  chemical: { n: 'Chemical works', src: 'chemical', q: 18, w: { ph: 2.9, tds: 5200, cod: 820, bod: 260, tss: 240, col: 260, cr: 4, ec: 8000 } },
  bleach:   { n: 'Bleaching unit', src: 'bleaching', q: 20, w: { ph: 9.6, tds: 3600, cod: 420, bod: 150, tss: 260, col: 180, cr: 0.1, ec: 20000 } }
};
const UNITS = {
  screen: { n: 'Screen', does: 'A mesh catches cloth, fibre and big pieces.' },
  neutral: { n: 'pH balancing tank', does: 'Lime or acid brings the pH near 7.', key: 'dose', min: -100, max: 100, step: 1, def: 0 },
  coag: { n: 'Alum mixing tank', does: 'Alum makes dirt, dye and chromium stick together as flakes.', key: 'alum', min: 0, max: 600, step: 5, def: 0 },
  settle: { n: 'Settling tank', does: 'The flakes sink and leave as sludge.', key: 'hours', min: 0.5, max: 6, step: 0.5, def: 1 },
  bio: { n: 'Living bacteria tank', does: 'Bacteria eat the organic waste. They need air.', key: 'air', min: 0, max: 100, step: 1, def: 10 },
  filter: { n: 'Sand and carbon filter', does: 'You stack the layers. Sand stops fine dirt, carbon stops colour and smell.' },
  uf: { n: 'Fine membrane (UF)', does: 'Thousands of hollow threads with tiny holes stop the last dirt and almost all germs. It protects the RO.', key: 'press', min: 10, max: 100, step: 1, def: 30 },
  ro: { n: 'Reverse osmosis', does: 'A membrane separates the water: clean water on one side, salty brine on the other.', key: 'recovery', min: 40, max: 90, step: 1, def: 60 },
  uv: { n: 'UV light', does: 'Ultraviolet lamps kill the germs that are left. No chemical is added.', key: 'lamp', min: 0, max: 100, step: 1, def: 0 }
};
const UNIT_ORDER = ['screen', 'neutral', 'coag', 'settle', 'bio', 'filter', 'uf', 'ro', 'uv'];
const newUnit = t => { const u = { t }; if (UNITS[t].key) u[UNITS[t].key] = UNITS[t].def; if (t === 'filter') { u.layers = []; u.clog = 0; } return u; };

const plot = () => ({ moist: 0.35, health: 0.35, salt: 0 });
const blank = () => ({
  v: 2, day: 0, auto: true, // auto: the canal takes the extra when a dam is nearly full
  dams: Object.fromEntries(Object.entries(DAMS).map(([k, D]) => [k, { built: false, ft: 0, sluice: 0, canal: 0, gates: Array(D.gates).fill(0), hold: false }])),
  nino: 0, live: null, // live: today's inflow for each dam, in cusecs
  factories: Array(8).fill(null), units: Array(9).fill(null), evap: false, yard: false,
  tap1: 0.2, tap2: 0.3, // share of water taken out after settling and after the sand filter
  pipes: [], // {id, from, to, v: 0..1}
  fields: Array.from({ length: 6 }, plot), zones: Array.from({ length: 4 }, plot),
  towns: { E: null, T: null, K: null, R: null }, // null: not added. 0: untreated. 1 to 3: level of the town filter plant
  gw: 0.08, // groundwater pollution 0..1
  tot: { clean: 0, dirty: 0, salt: 0, sludge: 0, reuse: 0 }
});
// Town wastewater. Flows and strengths are model values, not measurements.
const TOWNS = {
  E: { n: 'Erode', q: 45, w: { ph: 7.9, tds: 1500, cod: 420, bod: 160, tss: 220, col: 350, cr: 0.05, ec: 500000 } },
  T: { n: 'Tiruppur', q: 80, w: { ph: 9.1, tds: 5200, cod: 700, bod: 220, tss: 240, col: 900, cr: 0.2, ec: 100000 } },
  K: { n: 'Karur', q: 30, w: { ph: 8.8, tds: 4600, cod: 620, bod: 190, tss: 210, col: 760, cr: 0.2, ec: 120000 } },
  R: { n: 'Tiruchirappalli', q: 70, w: { ph: 7.4, tds: 900, cod: 450, bod: 220, tss: 260, col: 120, cr: 0.02, ec: 800000 } }
};
const LEVELS = [
  { n: 'No filter', k: {} },
  { n: 'Basic: settle only', k: { tds: 1, cod: 0.6, bod: 0.65, tss: 0.35, col: 0.6, cr: 0.5, ec: 0.5 } },
  { n: 'Normal: bacteria and sand', k: { tds: 1, cod: 0.15, bod: 0.1, tss: 0.06, col: 0.15, cr: 0.2, ec: 0.002 } },
  { n: 'High: membranes and UV', k: { tds: 0.06, cod: 0.03, bod: 0.02, tss: 0.01, col: 0.02, cr: 0.03, ec: 0.000001 } }
];
const townWater = (t, l) => { const w = copyW(TOWNS[t].w), k = LEVELS[l].k; for (const p of KEYS) w[p] *= k[p] ?? 1; if (l) w.ph = clamp(w.ph, 6.8, 8.4); return w; };
// Real farm areas. need: cusecs in a normal year, model values.
const ZONES = [{ n: 'Mettur canal farms', dam: 'M', need: 1000 }, { n: 'Lower Bhavani farms', dam: 'B', need: 2300 }, { n: 'Amaravathi farms', dam: 'A', need: 900 }, { n: 'Cauvery delta', dam: null, need: 9000 }];

const copyW = w => ({ ph: w.ph, tds: w.tds, cod: w.cod, bod: w.bod, tss: w.tss, col: w.col, cr: w.cr, ec: w.ec || 0 });
function mix(list) { // [{q, w}] weighted by flow
  const L = list.filter(x => x.q > 1e-6); const q = L.reduce((a, x) => a + x.q, 0);
  if (!q) return { q: 0, w: copyW(RIVER) };
  const w = {}; for (const k of KEYS) w[k] = L.reduce((a, x) => a + x.q * x.w[k], 0) / q;
  // strong acids and bases count for more than near-neutral water
  let s = 0, t = 0; for (const x of L) { const g = x.q * (1 + Math.pow(10, Math.abs(x.w.ph - 7) - 2.2)); s += g * x.w.ph; t += g; }
  w.ph = s / t; return { q, w };
}
const rain = nino => clamp(1 - 0.22 * nino, 0.2, 1.1);
const gateFlow = (ft, o, D) => { const head = Math.max(0, ft - D.sill), h = Math.min((D.full - D.sill) * o, head); return 0.62 * D.wide * h * Math.sqrt(64.4 * Math.max(0, head - h / 2)); };

// One treatment unit. Returns the water that leaves, plus what was separated out.
function runUnit(u, q, w0, floc0) {
  const w = copyW(w0), f = { ...floc0 }, out = { q, sludge: 0, brineQ: 0, brine: null, note: '' };
  const all = k => w[k] + (f[k] || 0);
  switch (u.t) {
    case 'screen': out.sludge = q * w.tss * 0.32; w.tss *= 0.68; w.bod *= 0.95; w.cod *= 0.96; break;
    case 'neutral': w.ph = clamp(w.ph + u.dose * 0.07, 1, 13.5); w.tds += Math.abs(u.dose) * 3;
      out.note = w.ph < 6.5 ? 'Still acidic. Add lime.' : w.ph > 8.6 ? 'Too alkaline. Add acid.' : 'pH is in the safe band.'; break;
    case 'coag': {
      const opt = 60 + w.tss * 0.25 + w.col * 0.12, r = u.alum / opt;
      const win = Math.exp(-(((w.ph - 7.7) / 1.7) ** 2));
      const e = (1 - Math.exp(-2.6 * r)) * win * (r > 1.7 ? Math.max(0.6, 1 - (r - 1.7) * 0.25) : 1);
      const take = (k, c) => { const d = w[k] * c * e; w[k] -= d; f[k] = (f[k] || 0) + d; };
      take('tss', 0.94); take('col', 0.88); take('cod', 0.42); take('bod', 0.3); take('cr', 0.985);
      w.ph = clamp(w.ph - u.alum * 0.0012, 1, 13.5); w.tds += u.alum * 0.6; f.alum = (f.alum || 0) + u.alum * 0.45 * win;
      out.note = win < 0.6 ? 'Alum works poorly at this pH. Balance the pH first.' : r < 0.6 ? 'Needs more alum.' : r > 1.7 ? 'Too much alum.' : 'Good flakes are forming.'; break; }
    case 'settle': {
      const e = 1 - Math.exp(-u.hours * 1.25); let s = 0;
      for (const k of KEYS) if (f[k]) { s += (k === 'tss' ? 1 : k === 'cod' ? 0.6 : k === 'col' ? 0.1 : k === 'cr' ? 2 : 0) * f[k] * e; f[k] *= 1 - e; }
      if (f.alum) { s += f.alum * e; f.alum *= 1 - e; }
      const d = w.tss * 0.4 * e; w.tss -= d; out.sludge = q * (s + d);
      out.note = e < 0.85 ? 'Give the flakes more time to sink.' : 'The flakes are sinking well.'; break; }
    case 'bio': {
      const ph = clamp(1 - Math.max(0, 6 - w.ph, w.ph - 9) * 0.9, 0, 1), cr = 1 / (1 + (all('cr') / 6) ** 2), salt = 1 / (1 + (w.tds / 17000) ** 4);
      const life = ph * cr * salt, e = 0.95 * (1 - Math.exp(-u.air / 24)) * life; out.life = life;
      out.sludge = q * w.bod * e * 0.4; w.bod *= 1 - e; w.cod *= 1 - 0.78 * e; w.col *= 1 - 0.2 * e; w.tss += 12 * e;
      out.note = life < 0.5 ? (ph < 0.6 ? 'The bacteria are dying: wrong pH.' : cr < 0.6 ? 'The bacteria are dying: chromium is poisoning them.' : 'The bacteria are dying: too much salt.') : u.air < 14 ? 'The bacteria need more air.' : 'The bacteria are healthy.'; break; }
    case 'filter': {
      const L = u.layers, has = t => L.filter(x => x === t).length, good = L[L.length - 1] === 'gravel' ? 1 : 0.55;
      const c = 1 - (u.clog || 0) * 0.5, sand = has('sand'), carb = has('carbon');
      const eS = (1 - Math.pow(0.17, sand)) * good * c, eC = (1 - Math.pow(0.2, carb)) * good * c;
      out.load = (all('tss') + (f.alum || 0)) * (sand ? 1 : 0.2);
      for (const k of KEYS) if (f[k]) f[k] *= 1 - eS; if (f.alum) f.alum *= 1 - eS;
      out.sludge = q * all('tss') * eS * 0.5; w.tss *= 1 - eS; w.col *= 1 - eC; w.cod *= 1 - 0.55 * eC; w.bod *= 1 - 0.3 * Math.max(eS, eC); w.cr *= 1 - 0.35 * eC;
      out.note = !L.length ? 'Empty. Add layers, bottom first.' : good < 1 ? 'Put gravel at the bottom, or the sand washes out.' : !sand ? 'Add sand to stop fine dirt.' : !carb ? 'Add carbon to stop colour.' : (u.clog || 0) > 0.5 ? 'The filter is clogged. Backwash it.' : 'The layers are working.'; break; }
    case 'uf': {
      const cap = u.press * 2.2, over = q > cap ? cap / q : 1, hard = 1 - 0.35 * clamp((u.press - 75) / 25, 0, 1), dirt = clamp((all('tss') - 60) / 300, 0, 0.7), e = 0.985 * over * hard * (1 - dirt); out.foul = dirt;
      out.sludge = q * all('tss') * e * 0.6; for (const k of ['tss', 'col', 'cod', 'bod', 'cr']) { const c = { tss: 1, col: 0.25, cod: 0.25, bod: 0.35, cr: 0.15 }[k]; w[k] *= 1 - e * c; if (f[k]) f[k] *= 1 - e; } if (f.alum) f.alum *= 1 - e; w.ec *= 1 - Math.min(0.9995, e * 1.014);
      out.note = dirt > 0.25 ? 'Too much dirt is blocking the threads. Filter it better first.' : over < 0.98 ? 'Not enough pressure. Some water slips past.' : hard < 0.98 ? 'Pressure is too high for the threads.' : 'The threads are stopping dirt and germs well.'; break; }
    case 'uv': {
      const clear = clamp(1 - all('col') / 500 - all('tss') / 120, 0.05, 1), kill = u.lamp / 100 * 5 * clear; w.ec *= Math.pow(10, -kill); out.note = u.lamp < 5 ? 'The lamps are off.' : clear < 0.6 ? 'The water is too cloudy. Light cannot pass.' : w.ec > LIMIT.ec ? 'Raise the lamp power.' : 'The germs are gone. The light is working.'; break; }
    case 'ro': {
      const foul = clamp((all('tss') - 15) / 160, 0, 1) * 0.6 + clamp((all('col') - 150) / 900, 0, 1) * 0.4 + clamp((all('bod') - 60) / 300, 0, 1) * 0.5;
      const push = clamp((u.recovery - 78) / 12, 0, 1) * clamp(w.tds / 6000, 0, 1), eff = 1 - 0.6 * foul - 0.35 * push, r = u.recovery / 100;
      const rej = { tds: 0.965, cod: 0.9, bod: 0.88, tss: 0.99, col: 0.985, cr: 0.975, ec: 0.97 };
      const bq = q * (1 - r), b = { ph: clamp(w.ph + 0.3, 1, 13.5) };
      for (const k of KEYS) { const t = all(k), p = t * (1 - rej[k] * eff); b[k] = (t * q - p * q * r) / bq; w[k] = p; f[k] = 0; } f.alum = 0;
      w.ph = clamp(w.ph - 0.25, 1, 13.5); out.q = q * r; out.brineQ = bq; out.brine = b; out.foul = foul;
      out.note = foul > 0.3 ? 'Dirty water is blocking the membrane. Filter it better first.' : push > 0.4 ? 'Recovery is too high. Salt is leaking through.' : 'The membrane is separating salt from water.'; break; }
  }
  const g = { coag: 0.5, settle: 0.6, filter: u.t === 'filter' && u.layers.includes('sand') ? 0.2 : 1, bio: 1 - 0.9 * (out.life || 0) }[u.t]; if (g) w.ec *= g;
  out.w = w; out.floc = f; return out;
}
const seen = (w, f) => { const o = copyW(w); for (const k of KEYS) o[k] += f[k] || 0; return o; }; // what a lab sample would show

function judge(w, L = LIMIT) {
  const bad = []; if (w.ph < L.phLo - 0.005 || w.ph > L.phHi + 0.005) bad.push('ph');
  for (const k of KEYS) if (w[k] > L[k] * 1.0001) bad.push(k); return bad;
}
function riverScore(w) {
  const part = (v, a, b) => 1 - clamp((v - a) / (b - a), 0, 1);
  const s = [part(w.bod, 2.2, 18), part(w.cod, 15, 90), part(w.tds, 320, 1100), part(w.col, 14, 130), part(w.cr, 0.01, 0.4), part(Math.abs(w.ph - 7.5), 0.8, 2.6), part(Math.log10(w.ec + 1), 3.5, 5.6)];
  return Math.round(100 * (0.5 * Math.min(...s) + 0.5 * s.reduce((a, b) => a + b, 0) / s.length));
}

/* Where everything flows right now, given the state. */
function solve(S) {
  const R = { pipe: {}, stages: [], warn: [], dam: {}, reach: {} };
  const open = S.pipes.filter(p => p.v > 0.01), from = n => open.filter(p => p.from === n);
  R.rain = rain(S.nino);
  for (const k in DAMS) {
    const D = DAMS[k], d = S.dams[k], o = R.dam[k] = { inflow: S.live && S.live[k] !== undefined ? S.live[k] : D.inflow * R.rain ** 2.2, sluice: 0, spill: 0, over: 0, take: 0, canal: 0, gate: d.gates.map(() => 0) };
    if (!d.built) { o.release = o.inflow; continue; }
    const lv = clamp(d.ft / D.full, 0, 1), some = lv > 0.02 ? 1 : 0;
    o.sluice = some * D.sluice * (d.sluice / 100) * Math.sqrt(lv); o.canal = lv > 0.2 ? D.canal * (d.canal / 100) : 0;
    o.gate = d.gates.map(g => gateFlow(d.ft, g, D)); o.spill = o.gate.reduce((a, b) => a + b, 0);
    const gone = o.sluice + o.spill + o.canal; if (S.auto && lv >= 0.975) o.take = Math.max(0, o.inflow - gone); else if (d.ft >= D.full - 0.02) o.over = Math.max(0, o.inflow - gone);
    o.release = o.sluice + o.spill + o.over;
  }
  // factories
  const etp = [], outfall = [];
  R.fac = S.factories.map((f, i) => {
    if (!f) return null; const o = { q: f.q, w: f.w }, p = from('F' + i)[0];
    if (!p) { R.warn.push('F' + i); return { ...o, to: null }; }
    const q = f.q * p.v; R.pipe[p.id] = { q, w: f.w }; (p.to === 'ETP' ? etp : outfall).push({ q, w: f.w }); return { ...o, to: p.to, q };
  });
  const supply = S.fields.map(() => []), canalOk = S.dams.M.built && R.dam.M.release > 300;
  for (const p of from('CANAL')) { const x = { q: canalOk ? 9 * p.v : 0, w: RIVER }; R.pipe[p.id] = x; if (p.to[0] === 'L') supply[+p.to[1]].push(x); }
  // treatment line. Two taps take water out early for jobs that do not need the cleanest water.
  let m = mix(etp), q = m.q, w = m.w, floc = {}, sludge = 0, brineQ = 0, brine = null; R.inlet = { q, w: copyW(w) }; R.use = {}; R.saved = 0;
  const tap = (id, share, lim) => {
    const ps = from(id), t = ps.reduce((a, p) => a + p.v, 0), k = t ? q * share * Math.min(1, t) : 0, x = seen(w, floc), bad = k > 0.01 ? judge(x, lim) : []; q -= k;
    for (const p of ps) { const y = { q: t ? k * p.v / t : 0, w: x }; R.pipe[p.id] = y; R.use[p.to] = { ...y, bad }; if (!bad.length) R.saved += y.q; } return { q: k, w: x, bad, safe: k > 0.01 && !bad.length, ready: q > 0.01 };
  };
  R.lv1 = { q: 0, w: RIVER, bad: [] }; R.lv2 = { q: 0, w: RIVER, bad: [] };
  S.units.forEach(u => {
    if (!u) { R.stages.push(null); return; }
    const inn = seen(w, floc);
    if (q < 0.01) { R.stages.push({ q: 0, in: inn, out: inn, sludge: 0, note: 'Waiting for water.' }); return; }
    const o = runUnit(u, q, w, floc); q = o.q; w = o.w; floc = o.floc; sludge += o.sludge;
    if (o.brineQ) { const b = mix([{ q: brineQ, w: brine || RIVER }, { q: o.brineQ, w: o.brine }]); brineQ = b.q; brine = b.w; }
    R.stages.push({ q, in: inn, out: seen(w, floc), sludge: o.sludge, note: o.note, life: o.life, foul: o.foul, load: o.load });
    if (u.t === 'settle') R.lv1 = tap('W1', S.tap1, USE1); if (u.t === 'filter') R.lv2 = tap('W2', S.tap2, USE2);
  });
  const pb = from('BRINE')[0], ps = from('SLUDGE')[0];
  R.sludge = sludge; R.sludgeSafe = !!(ps && S.yard); if (ps) R.pipe[ps.id] = { q: sludge / 12000, w: { ...RIVER, tss: 900, col: 900 }, sludge: true };
  R.brineQ = brineQ; R.brine = brine; R.brineSafe = !!(pb && S.evap); if (pb) R.pipe[pb.id] = { q: brineQ, w: brine || RIVER, brine: true };
  R.salt = R.brineSafe && brine ? brineQ * brine.tds * pb.v : 0;
  let clean = seen(w, floc); if (R.brineSafe && brineQ > 0.01) { const c = mix([{ q, w: clean }, { q: brineQ * 0.9 * pb.v, w: { ph: 7, tds: 40, cod: 4, bod: 1, tss: 1, col: 2, cr: 0.001, ec: 0 } }]); q = c.q; clean = c.w; }
  R.clean = { q, w: clean }; R.bad = q > 0.01 ? judge(clean) : []; R.safe = q > 0.01 && !R.bad.length;
  const cps = from('CLEAN'), tot = cps.reduce((a, p) => a + p.v, 0); let sent = 0;
  for (const p of cps) { const x = { q: tot ? q * p.v / Math.max(1, tot) : 0, w: clean }; R.pipe[p.id] = x; sent += x.q; if (p.to === 'RIVER') outfall.push(x); else if (p.to[0] === 'L') supply[+p.to[1]].push(x); else R.use[p.to] = { ...x, bad: R.bad }; }
  R.spare = q - sent; if (R.spare > 0.01) outfall.push({ q: R.spare, w: clean });
  R.outfall = mix(outfall);
  // the river network, from the hills to the sea
  const town = t => S.towns[t] === null ? { q: 0, w: RIVER } : { q: TOWNS[t].q, w: townWater(t, S.towns[t]) }, riv = c => ({ q: c * MLD_PER_CUSEC, w: RIVER });
  const set = (k, L) => { const x = mix(L); return R.reach[k] = { q: x.q, cusec: x.q / MLD_PER_CUSEC, w: x.w, score: riverScore(x.w) }; };
  const c1 = set('c1', [riv(150 + R.dam.M.release)]), b = set('b', [riv(120 + R.dam.B.release)]), c2 = set('c2', [c1, b, town('E')]);
  const n = set('n', [riv(220 * R.rain), town('T'), ...outfall]), c3 = set('c3', [c2, n]), a = set('a', [riv(80 + R.dam.A.release), town('K')]), c4 = set('c4', [c3, a]), all = mix([c4, town('R')]);
  const need = ZONES[3].need * (1 + 0.12 * S.nino), qAll = all.q / MLD_PER_CUSEC, qk = 0.12 * qAll + 0.85 * Math.max(0, 0.88 * qAll - need * 1.1); set('k', [{ q: qk * MLD_PER_CUSEC, w: all.w }]); const c5 = set('c5', [{ q: (qAll - qk) * MLD_PER_CUSEC, w: all.w }]);
  R.zone = ZONES.map((z, i) => { const nd = z.need * (1 + 0.12 * S.nino), got = z.dam ? R.dam[z.dam].canal : c5.cusec * 0.9, x = z.dam ? RIVER : c5.w; return { q: Math.min(got, nd), need: nd, w: x, bad: z.dam ? [] : judge(x), sat: clamp(got / nd, 0, 1) }; });
  const left = Math.max(0, c5.cusec - R.zone[3].q); R.reach.sea = { cusec: left + qk, w: all.w, score: riverScore(all.w) };
  const L = [n, c3, c4, c5].map(x => x.score); R.score = Math.round(0.5 * Math.min(...L) + 0.5 * L.reduce((x, y) => x + y, 0) / 4);
  R.need = 8 * (1 + 0.12 * S.nino);
  R.field = supply.map(l => { const s = mix(l), bad = s.q > 0.01 ? judge(s.w) : []; return { q: s.q, w: s.w, bad, sat: clamp(s.q / R.need, 0, 1) }; });
  // what leaks to groundwater
  let leak = 0; R.fac.forEach(f => { if (f && !f.to) leak += f.q / 30; }); if (sludge > 50 && !R.sludgeSafe) leak += 0.5; if (brineQ > 0.05 && !R.brineSafe) leak += 0.7;
  R.field.forEach(f => { if (f.bad.length) leak += 0.35; }); leak += (100 - R.score) / 260; const well = R.use.WELL; if (well) leak += well.bad.length ? 0.6 : -0.3; R.leak = leak;
  R.dirtyIn = etp.reduce((x, y) => x + y.q, 0); R.raw = outfall.filter(x => judge(x.w).length).reduce((x, y) => x + y.q, 0) + R.fac.reduce((x, f) => x + (f && !f.to ? f.q : 0), 0) + Object.keys(S.towns).reduce((x, t) => x + (S.towns[t] === 0 ? TOWNS[t].q : 0), 0);
  return R;
}
/* Move time forward by dt days. */
function step(S, dt, R = solve(S)) {
  S.day += dt;
  for (const k in DAMS) { const d = S.dams[k], o = R.dam[k], D = DAMS[k]; if (d.built && !d.hold) d.ft = ftOf(volOf(d.ft, D) + (o.inflow - o.release - o.canal - o.take) * dt / 11574, D); }
  S.units.forEach((u, i) => { if (u && u.t === 'filter' && R.stages[i] && R.stages[i].q > 0) u.clog = clamp((u.clog || 0) + (R.stages[i].load || 0) * dt / 22000, 0, 1); });
  const k = 1 - Math.exp(-dt / 5);
  const grow = (f, r) => {
    const target = clamp(0.42 * R.rain - 0.06 * S.nino + 0.72 * r.sat, 0.03, 1); f.moist += (target - f.moist) * k;
    const tox = r.q > 0.01 ? r.bad.reduce((a, b) => a + ({ cr: 0.6, ph: 0.35, tds: 0.4, col: 0.25 }[b] || 0.2), 0) : 0;
    f.salt = clamp(f.salt + (tox > 0 ? 0.03 : -0.02) * dt, 0, 1);
    const h = clamp((f.moist - 0.12) / 0.55, 0, 1) * clamp(1 - tox, 0, 1) * (1 - 0.4 * f.salt); f.health += (h - f.health) * k * 0.8;
  };
  S.fields.forEach((f, i) => grow(f, R.field[i])); S.zones.forEach((f, i) => grow(f, R.zone[i]));
  S.gw = clamp(S.gw + (R.leak > 0.12 ? R.leak * 0.012 : -0.01) * dt, 0.02, 1);
  if (R.safe) S.tot.clean += R.clean.q * dt; S.tot.dirty += R.raw * dt; S.tot.salt += R.salt * dt / 1000; S.tot.reuse += R.saved * dt; if (R.sludgeSafe) S.tot.sludge += R.sludge * dt / 1000;
  return S;
}
const crops = S => { const a = [...S.fields, ...S.zones]; return a.reduce((x, f) => x + f.health, 0) / a.length; };

/* AI 1: the trained neural networks (scikit-learn MLPs) run on what cheap sensors can see. */
function makeModel(M) {
  const fwd = (net, x) => { let a = x; net.W.forEach((W, l) => { const z = net.b[l].slice(); a.forEach((v, i) => { if (v) W[i].forEach((c, j) => { z[j] += v * c; }); }); a = l < net.W.length - 1 ? z.map(v => Math.max(0, v)) : z; }); return a; };
  return (w, src, hour = 12) => {
    const h = hour / 24 * 2 * Math.PI, raw = [w.ph, w.tds, w.tds / 0.64, w.tss * 0.45, w.col, 28, clamp(7.4 - w.bod / 120, 0.5, 8), Math.sin(h), Math.cos(h), ...M.sources.map(s => s === src ? 1 : 0)];
    const x = raw.map((v, i) => (v - M.scaler.mean[i]) / M.scaler.std[i]), z = fwd(M.status, x), m = Math.max(...z), e = z.map(v => Math.exp(v - m)), t = e.reduce((a, b) => a + b, 0), p = e.map(v => v / t);
    return { cod: clamp(Math.expm1(fwd(M.cod, x)[0]), 0, 5000), p, status: M.classes[p.indexOf(Math.max(...p))] };
  };
}
/* AI 2: search for the best doses. Tries hundreds of settings on the simulated plant and keeps the best. */
const KNOBS = { neutral: 'dose', coag: 'alum', settle: 'hours', bio: 'air', uf: 'press', ro: 'recovery', uv: 'lamp' };
function cost(S) {
  const R = solve(S); if (R.clean.q < 0.01) return 1e6; let c = 0; const w = R.clean.w;
  c += Math.max(0, LIMIT.phLo + 0.2 - w.ph, w.ph - LIMIT.phHi + 0.2) * 40;
  for (const k of KEYS) c += k === 'ec' ? Math.max(0, Math.log10((w.ec + 1) / LIMIT.ec) + 0.4) * 30 + Math.log10(w.ec + 1) * 2 : Math.max(0, w[k] / LIMIT[k] - 0.8) * 30;
  if (R.lv1.bad.length) c += 6 * R.lv1.bad.length; if (R.lv2.bad.length) c += 12 * R.lv2.bad.length;
  S.units.forEach(u => { if (u) { if (u.t === 'neutral') c += Math.abs(u.dose) * 0.02; if (u.t === 'coag') c += u.alum * 0.006; if (u.t === 'bio') c += u.air * 0.012; if (u.t === 'settle') c += u.hours * 0.25; if (u.t === 'uv') c += u.lamp * 0.02 + Math.max(0, 45 - u.lamp) * 0.4; if (u.t === 'uf') { const s = R.stages[S.units.indexOf(u)]; c += u.press * 0.01 + Math.max(0, (s ? s.q : 0) / (u.press * 2.2) - 0.97) * 60; } if (u.t === 'ro') c += Math.max(0, u.recovery - 80) * 1.5; } });
  R.stages.forEach(s => { if (s) c += (s.load || 0) * 0.03 + (s.foul || 0) * 30; });
  return c - R.clean.q / Math.max(1, R.inlet.q) * 12;
}
function optimise(S0) {
  const S = JSON.parse(JSON.stringify(S0)), ks = []; let runs = 0; S.units.forEach((u, i) => { if (u && KNOBS[u.t]) ks.push([i, KNOBS[u.t], UNITS[u.t]]); if (u && u.t === 'filter') u.clog = 0.6; });
  if (!ks.length) return null; let best = null, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const get = () => ks.map(([i, k]) => S.units[i][k]), set = v => ks.forEach(([i, k], j) => { S.units[i][k] = v[j]; });
  const before = cost(S), start = get();
  for (let t = 0; t < 7; t++) {
    let x = t ? ks.map(([, , U]) => U.min + rnd() * (U.max - U.min)) : start.slice(); set(x); let c = cost(S), sz = 0.25; runs++;
    while (sz > 0.004) { let hit = false; for (let j = 0; j < ks.length; j++) for (const s of [-1, 1]) { const U = ks[j][2], y = x.slice(); y[j] = clamp(x[j] + s * sz * (U.max - U.min), U.min, U.max); set(y); const n = cost(S); runs++; if (n < c - 1e-6) { c = n; x = y; hit = true; } } if (!hit) sz /= 2; }
    if (!best || c < best.c) best = { c, x };
  }
  const v = best.x.map((a, j) => { const U = ks[j][2]; return Math.round(a / U.step) * U.step; }); set(v);
  return { set: ks.map(([i, k], j) => ({ i, k, v: v[j], was: start[j] })), runs, before, after: cost(S), safe: solve(S).safe };
}
/* Look ahead: run the same simulation on a copy. */
function forecast(S0, days = 60) { const S = JSON.parse(JSON.stringify(S0)), a = []; for (let i = 0; i <= days; i++) { a.push({ ft: S.dams.M.ft, health: crops(S) }); step(S, 1); } return a; }

const api = { clamp, DAMS, TOWNS, LEVELS, ZONES, USE1, USE2, townWater, crops, KEYS, PARAMS, LIMIT, RIVER_LIMIT, RIVER, POND, FACTORY, UNITS, UNIT_ORDER, KNOBS, newUnit, blank, solve, step, judge, riverScore, rain, volOf, ftOf, makeModel, optimise, forecast };
if (typeof module !== 'undefined') module.exports = api; else window.Sim = api;
})();
