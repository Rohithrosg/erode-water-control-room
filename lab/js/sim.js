/* Water Lab simulation. Pure functions: no DOM, no 3D. Used by the page and by the tests.
   Units: dam flow in cusecs, river filter flow in MLD (million litres a day), quality in mg/L.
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
// What the filtered water must meet before it may go to lakes and crops. It is never meant for drinking.
const LIMIT = { phLo: 6.5, phHi: 8.5, tds: 2000, cod: 250, bod: 30, tss: 100, col: 150, cr: 0.1, ec: 1000 };
const RIVER_LIMIT = { phLo: 6.5, phHi: 8.5, tds: 1500, cod: 75, bod: 15, tss: 60, col: 50, cr: 0.1, ec: 2500 };
const RIVER = { ph: 7.6, tds: 260, cod: 10, bod: 1.6, tss: 22, col: 8, cr: 0.004, ec: 200 };
const FACTORY = {
  textile:  { n: 'Textile dyeing unit', src: 'textile_dyeing', q: 30, w: { ph: 10.2, tds: 6200, cod: 950, bod: 310, tss: 320, col: 1300, cr: 0.6, ec: 30000 } },
  tannery:  { n: 'Leather tannery', src: 'tannery', q: 14, w: { ph: 4.2, tds: 8200, cod: 1750, bod: 720, tss: 900, col: 520, cr: 38, ec: 90000 } },
  chemical: { n: 'Chemical works', src: 'chemical', q: 18, w: { ph: 2.9, tds: 5200, cod: 820, bod: 260, tss: 240, col: 260, cr: 4, ec: 8000 } },
  bleach:   { n: 'Bleaching unit', src: 'bleaching', q: 20, w: { ph: 9.6, tds: 3600, cod: 420, bod: 150, tss: 260, col: 180, cr: 0.1, ec: 20000 } }
};
/* The nine layers of the filter that stands in the river, in the order the water meets them. v is the one dial of a layer.
   cap: how many MLD can pass. Nothing is poured into the water: only stone, air, plants, sand, carbon, a membrane and light. */
const LAYERS = [
  { k: 'rack', n: 'Trash rack', does: 'Steel bars stop cloth, plastic and branches. A rake lifts them out.', dial: 'Rake speed', u: '%', min: 0, max: 100, step: 1, def: 30, cap: v => 320 + v * 8 },
  { k: 'settle', n: 'Settling pool', does: 'The river slows down. Mud and heavy dirt sink to the floor.', dial: 'Time in the pool', u: 'hours', min: 1, max: 12, step: 0.5, def: 2, cap: v => 2700 / v },
  { k: 'lime', n: 'Limestone wall', does: 'Water passes through broken limestone. Acid is calmed and chromium turns solid.', dial: 'Wall thickness', u: 'm', min: 0.5, max: 4, step: 0.1, def: 1.5, cap: v => 900 / (0.8 + 0.3 * v) },
  { k: 'bio', n: 'Air and bacteria', does: 'Air bubbles feed natural bacteria on stones. They eat the organic waste.', dial: 'Air', u: '%', min: 0, max: 100, step: 1, def: 12, cap: () => 640 },
  { k: 'sand', n: 'Sand wall', does: 'Fine sand stops fine dirt and many germs.', dial: 'Wall thickness', u: 'm', min: 0.3, max: 3, step: 0.1, def: 1, cap: (v, l) => 760 / (0.6 + 0.7 * v) * (1 - 0.65 * l.wear) },
  { k: 'carbon', n: 'Coconut carbon wall', does: 'Carbon from coconut shells holds dye colour, smell and chemicals.', dial: 'Wall thickness', u: 'm', min: 0.3, max: 3, step: 0.1, def: 0.6, cap: v => 760 / (0.6 + 0.6 * v) },
  { k: 'reed', n: 'Reed bed', does: 'Reeds and their roots drink up what is left and keep the water alive.', dial: 'Reeds planted', u: '%', min: 0, max: 100, step: 1, def: 20, cap: v => 650 - v * 1.2 },
  { k: 'salt', n: 'Salt membrane', does: 'A part of the water goes through membranes that hold back salt. It runs on solar power.', dial: 'Share of the water', u: '%', min: 0, max: 80, step: 1, def: 5, cap: () => 700 },
  { k: 'uv', n: 'UV light', does: 'Strong light kills the germs that are left.', dial: 'Lamp power', u: '%', min: 0, max: 100, step: 1, def: 5, cap: () => 900 }
];
const newLayer = i => ({ v: LAYERS[i].def, wear: 0 }); // wear: sand gets blocked, carbon gets used up

const LAKE_ML = 500, STORE_T = 3000, TRUCK_T = 150, CELL_T = 90000; // lake size, waste yard at the filter, what one truck moves in a day, one lined cell
const plot = () => ({ moist: 0.35, health: 0.35, salt: 0 });
const blank = () => ({
  v: 3, day: 0, auto: true, // auto: the canal takes the extra when a dam is nearly full
  dams: Object.fromEntries(Object.entries(DAMS).map(([k, D]) => [k, { built: false, ft: 0, sluice: 0, canal: 0, gates: Array(D.gates).fill(0), hold: false }])),
  nino: 0, live: null, // live: today's inflow for each dam, in cusecs
  factories: Array(8).fill(null),
  filter: { built: false, gate: 100, L: Array(9).fill(null) }, store: 0, // store: tonnes of waste waiting beside the filter
  dump: { built: false, cell: 0, fill: 0, done: 0 }, trucks: 0,
  canals: { A: 0, B: 0, C: 0 }, lakes: Array.from({ length: 6 }, () => ({ fill: 0.12, out: 0, w: copyW(RIVER) })), // three village rivers, two lakes on each, two fields on each lake
  fields: Array.from({ length: 12 }, plot), zones: Array.from({ length: 4 }, plot),
  towns: Object.fromEntries(Object.keys(TOWNS).map(k => [k, null])), // null: not added. 0: untreated. 1 to 3: size of the river filter at the town
  gw: 0.08, // groundwater pollution 0..1
  tot: { clean: 0, dirty: 0, waste: 0 }
});
const KINDS = {
  chem: ['Chemicals', { ph: 4.6, tds: 4200, cod: 900, bod: 200, tss: 260, col: 220, cr: 1.5, ec: 10000 }], paper: ['Paper', { ph: 7.9, tds: 2200, cod: 1200, bod: 380, tss: 600, col: 700, cr: 0.05, ec: 20000 }],
  dye: ['Cloth dyeing', { ph: 9.4, tds: 5600, cod: 800, bod: 240, tss: 220, col: 1100, cr: 0.2, ec: 20000 }], leather: ['Leather', { ph: 8.3, tds: 9000, cod: 2800, bod: 1100, tss: 1200, col: 500, cr: 24, ec: 90000 }],
  food: ['Rice and food', { ph: 6.2, tds: 1500, cod: 2600, bod: 1500, tss: 500, col: 220, cr: 0.01, ec: 600000 }], fish: ['Fish and ice', { ph: 6.8, tds: 3200, cod: 2100, bod: 1300, tss: 620, col: 160, cr: 0.01, ec: 900000 }]
}, KIND = kind => ({ kind, w: KINDS[kind][1] });
// Town wastewater. Flows and strengths are model values, not measurements.
const TOWNS = {
  E: { n: 'Erode', q: 45, w: { ph: 7.9, tds: 1500, cod: 420, bod: 160, tss: 220, col: 350, cr: 0.05, ec: 500000 } },
  T: { n: 'Tiruppur', q: 80, w: { ph: 9.1, tds: 5200, cod: 700, bod: 220, tss: 240, col: 900, cr: 0.2, ec: 100000 } },
  K: { n: 'Karur', q: 30, w: { ph: 8.8, tds: 4600, cod: 620, bod: 190, tss: 210, col: 760, cr: 0.2, ec: 120000 } },
  R: { n: 'Tiruchirappalli', q: 70, w: { ph: 7.4, tds: 900, cod: 450, bod: 220, tss: 260, col: 120, cr: 0.02, ec: 800000 } },
  // Factory areas from the dams to the sea. The places are real, the factories are examples. r: the river part they stand on.
  M: { n: 'Mettur', r: 'c1', q: 16, ...KIND('chem') }, G: { n: 'Sathyamangalam', r: 'b', q: 14, ...KIND('paper') }, B: { n: 'Bhavani', r: 'b', q: 14, ...KIND('dye') }, P: { n: 'Kodumudi', r: 'c2', q: 18, ...KIND('food') },
  U: { n: 'Pugalur', r: 'c3', q: 22, ...KIND('paper') }, D: { n: 'Dharapuram', r: 'a', q: 6, ...KIND('leather') }, Y: { n: 'Kulithalai', r: 'c4', q: 16, ...KIND('dye') }, L: { n: 'Lalgudi', r: 'k', q: 14, ...KIND('food') },
  J: { n: 'Thanjavur', r: 'c5', q: 14, ...KIND('food') }, H: { n: 'Kumbakonam', r: 'c5', q: 12, ...KIND('dye') }, Z: { n: 'Chidambaram', r: 'k', q: 16, ...KIND('chem') }, N: { n: 'Poompuhar', r: 'c5', q: 12, ...KIND('fish') }
};
const TOWNK = ['E', 'T', 'K', 'R'], SITEK = Object.keys(TOWNS).filter(k => TOWNS[k].kind); // SITEK is in order, from the dams to the sea
const LEVELS = [
  { n: 'No filter', k: {} },
  { n: 'Small: first 3 layers', k: { tds: 1, cod: 0.75, bod: 0.75, tss: 0.25, col: 0.85, cr: 0.3, ec: 0.6 } },
  { n: 'Medium: 7 layers', k: { tds: 1, cod: 0.15, bod: 0.1, tss: 0.06, col: 0.15, cr: 0.2, ec: 0.002 } },
  { n: 'Full: all 9 layers', k: { tds: 0.06, cod: 0.03, bod: 0.02, tss: 0.01, col: 0.02, cr: 0.03, ec: 0.000001 } }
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

/* One layer of the river filter. Returns the water that leaves and the tonnes a day it held back. */
function runLayer(i, l, q, w0) {
  const w = copyW(w0), v = l.v, o = { waste: 0, note: '', ok: true }, take = (k, c) => { const d = w[k] * clamp(c, 0, 1); w[k] -= d; o.waste += q * d / 1000 * ({ tss: 1, cod: 0.3, bod: 0, col: 0.05, cr: 2, tds: 1, ec: 0 }[k]); };
  const say = (t, ok = false) => { o.note = t; o.ok = ok; };
  switch (LAYERS[i].k) {
    case 'rack': take('tss', 0.12 + 0.1 * Math.min(1, v / 40)); take('bod', 0.04); v < 15 ? say('The bars are filling with trash. Raise the rake speed.') : say('Trash is lifted out all the time.', true); break;
    case 'settle': { const e = 1 - Math.exp(-0.42 * v); take('tss', 0.8 * e); take('cod', 0.18 * e); take('bod', 0.22 * e); take('cr', 0.25 * e); take('ec', 0.4 * e); e < 0.8 ? say('The mud needs more time to sink.') : say('Mud is sinking well.', true); break; }
    case 'lime': { const e = 1 - Math.exp(-1.2 * v); if (w.ph < 7.8) w.ph += (7.8 - w.ph) * e; take('cr', 0.88 * e * clamp((w.ph - 5.6) / 1.4, 0, 1)); w.tds += 20 * e; w.ph < 6.6 ? say('The water is still acidic. Make the wall thicker.') : w0.ph > 8.6 ? say('Acid is no problem here. Bacteria will bring this high pH down.', true) : say('pH is in the safe band.', true); break; }
    case 'bio': { const life = clamp(1 - Math.max(0, 6 - w.ph, w.ph - 10) * 0.8, 0, 1) / (1 + (w.cr / 5) ** 2) / (1 + (w.tds / 17000) ** 4), e = 0.95 * (1 - Math.exp(-v / 22)) * life; o.life = life; take('bod', e); take('cod', 0.68 * e); take('col', 0.4 * e); take('ec', 0.5 * e); if (w.ph > 8) w.ph += (7.9 - w.ph) * 0.9 * e; w.tss += 6 * e;
      life < 0.5 ? say(w.cr > 4 ? 'The bacteria are dying: chromium is poisoning them.' : 'The bacteria are dying: wrong pH.') : v < 18 ? say('The bacteria need more air.') : say('The bacteria are healthy.', true); break; }
    case 'sand': { const e = 1 - Math.exp(-2.6 * v); take('tss', 0.95 * e); take('ec', 0.93 * e); take('cr', 0.55 * e); take('cod', 0.12 * e); take('col', 0.12 * e); take('bod', 0.2 * e); l.wear > 0.55 ? say('The sand is blocked with dirt. Wash it.') : e < 0.77 ? say('The wall is too thin for fine dirt.') : say('Fine dirt is stopped.', true); break; }
    case 'carbon': { const e = (1 - Math.exp(-2.1 * v)) * (1 - 0.9 * l.wear); take('col', 0.94 * e); take('cod', 0.62 * e); take('cr', 0.4 * e); take('bod', 0.3 * e); l.wear > 0.6 ? say('The carbon is used up. Put in fresh carbon.') : e < 0.75 ? say('More carbon will hold more colour.') : say('The colour is held in the carbon.', true); break; }
    case 'reed': { const e = v / 100; take('bod', 0.5 * e); take('cod', 0.3 * e); take('tss', 0.5 * e); take('cr', 0.35 * e); take('ec', 0.75 * e); take('col', 0.15 * e); v < 20 ? say('Plant more reeds.') : say('The reeds are green and working.', true); break; }
    case 'salt': { const foul = clamp((w.tss - 20) / 120, 0, 0.8), e = v / 100 * 0.965 * (1 - 0.6 * foul); for (const k of KEYS) take(k, e * (k === 'tds' ? 1 : 0.9)); o.foul = foul; foul > 0.25 ? say('Dirt is blocking the membranes. Fix the layers before this one.') : w.tds > LIMIT.tds ? say('Still too salty for crops. Send a bigger share through.') : say('Salt is held back and dried.', true); break; }
    case 'uv': { const clear = clamp(1 - w.col / 500 - w.tss / 120, 0.05, 1); w.ec *= Math.pow(10, -v / 100 * 5 * clear); v < 5 ? say('The lamps are off.') : clear < 0.6 ? say('The water is too cloudy for the light.') : w.ec > LIMIT.ec ? say('Raise the lamp power.') : say('The germs are gone.', true); }
  }
  o.w = w; return o;
}
/* The whole filter: the river comes in, passes every layer that is built, and leaves. What does not fit goes around it, still dirty. */
function runFilter(F, q0, w0) {
  const gate = F.gate / 100; let cap = 760 * gate, slow = -1; F.L.forEach((l, i) => { if (!l) return; const c = LAYERS[i].cap(l.v, l) * gate; if (c < cap) { cap = c; slow = i; } });
  const q = Math.min(q0, cap), o = { q, cap, slow, by: q0 - q, waste: 0, st: [], in: copyW(w0) }; let w = copyW(w0);
  F.L.forEach((l, i) => { if (!l) return o.st.push(null); if (q < 0.01) return o.st.push({ q: 0, in: w, out: w, waste: 0, note: 'No water is coming in. Open the filter gates.', ok: false }); const r = runLayer(i, l, q, w); o.st.push({ q, in: w, out: r.w, waste: r.waste, note: r.note, ok: r.ok, life: r.life, foul: r.foul }); w = r.w; o.waste += r.waste; });
  o.w = w; o.bad = q > 0.01 ? judge(w) : []; o.safe = q > 0.01 && !o.bad.length; return o;
}

function judge(w, L = LIMIT) {
  const bad = []; if (w.ph < L.phLo - 0.005 || w.ph > L.phHi + 0.005) bad.push('ph');
  for (const k of KEYS) if (w[k] > L[k] * 1.0001) bad.push(k); return bad;
}
function riverScore(w) {
  const part = (v, a, b) => 1 - clamp((v - a) / (b - a), 0, 1);
  const s = [part(w.bod, 6, 45), part(w.cod, 35, 220), part(w.tds, 1100, 3400), part(w.col, 22, 240), part(w.cr, 0.05, 0.8), part(Math.abs(w.ph - 7.5), 0.8, 2.6), part(Math.log10(w.ec + 1), 3.5, 5.6)];
  return Math.round(100 * (0.5 * Math.min(...s) + 0.5 * s.reduce((a, b) => a + b, 0) / s.length));
}

/* Where everything flows right now, given the state. */
function solve(S) {
  const R = { dam: {}, reach: {} };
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
  const town = t => S.towns[t] === null ? { q: 0, w: RIVER } : { q: TOWNS[t].q, w: townWater(t, S.towns[t]) }, riv = c => ({ q: c * MLD_PER_CUSEC, w: RIVER }), at = id => SITEK.filter(k => TOWNS[k].r === id && S.towns[k] !== null).map(town);
  const set = (k, L) => { const x = mix(L); return R.reach[k] = { q: x.q, cusec: x.q / MLD_PER_CUSEC, w: x.w, score: riverScore(x.w) }; };
  // Noyyal: every factory drain and Tiruppur join it before the filter. In a drought there is little rain water left in it.
  R.fac = S.factories.map(f => f && { q: f.q, w: f.w }); const fac = R.fac.filter(Boolean); R.drain = mix(fac);
  const n = set('n', [riv(60 * R.rain ** 1.4), town('T'), ...fac]), F = S.filter; R.waste = n.q - 60 * R.rain ** 1.4 * MLD_PER_CUSEC; R.solid = fac.reduce((a, f) => a + f.q * 0.4, 0); R.site = SITEK.reduce((a, k) => a + (S.towns[k] === null ? 0 : TOWNS[k].q * (0.2 + 0.15 * S.towns[k])), 0); R.solid += R.site; // R.waste: used water in the river. R.solid: drums and dry waste of the factories, tonnes a day
  const flt = R.flt = F.built ? runFilter(F, n.q, n.w) : null, pool = flt ? { q: flt.q, w: flt.w } : { q: n.q * 0.6, w: n.w };
  // waste: trucks carry it from the factories and the filter to the government site
  const canGo = S.dump.built && S.dump.cell < 3 ? S.trucks * TRUCK_T : 0; R.make = R.solid + (flt ? flt.waste : 0); R.haul = Math.min(canGo, R.make + (S.store > 1 ? canGo : 0)); R.over = S.store >= STORE_T - 1 ? Math.max(0, R.make - R.haul) : 0;
  if (R.over > 0 && flt && pool.q > 0.01) { pool.w = copyW(pool.w); const back = R.over / Math.max(1, R.make); for (const k of KEYS) pool.w[k] += (flt.in[k] - flt.w[k]) * back; flt.w = pool.w; flt.bad = judge(pool.w); flt.safe = !flt.bad.length; }
  // the pool behind the filter feeds three village rivers; each has two lakes; each lake has two fields
  R.need = 8 * (1 + 0.12 * S.nino); const dry = 4 * (1 + 0.25 * S.nino); R.dry = dry;
  R.lake = S.lakes.map(l => { const out = l.fill > 0.02 ? Math.min(1, l.out / 80) * R.need * 2 : 0; return { out, inn: 0, rain: 2.2 * R.rain, bad: judge(l.w) }; });
  const want = 'ABC'.split('').map((k, c) => S.canals[k] / 100 * 60), wsum = want.reduce((a, b) => a + b, 0), kk = wsum > pool.q * 0.95 ? pool.q * 0.95 / wsum : 1; R.canal = {}; let used = 0;
  want.forEach((x, c) => { let t = 0; for (const i of [c * 2, c * 2 + 1]) { const l = R.lake[i], room = S.lakes[i].fill > 0.985 ? l.out + dry : 1e9; l.inn = Math.min(x * kk / 2, room); t += l.inn; } R.canal['ABC'[c]] = { q: t, w: pool.w }; used += t; });
  R.pool = { q: pool.q, w: pool.w, used, bad: pool.q > 0.01 ? judge(pool.w) : [] };
  R.field = S.fields.map((_, i) => { const l = R.lake[i >> 1], w = S.lakes[i >> 1].w, q = l.out / 2; return { q, w, bad: q > 0.01 ? l.bad : [], sat: clamp(q / R.need, 0, 1) }; });
  // the river network, from the hills to the sea
  const c1 = set('c1', [riv(150 + R.dam.M.release), ...at('c1')]), b = set('b', [riv(120 + R.dam.B.release), ...at('b')]), c2 = set('c2', [c1, b, town('E'), ...at('c2')]);
  const n2 = set('n2', flt ? [{ q: Math.max(0, flt.q - used), w: flt.w }, { q: flt.by, w: n.w }] : [{ q: n.q - used, w: n.w }]), c3 = set('c3', [c2, n2, ...at('c3')]), a = set('a', [riv(80 + R.dam.A.release), town('K'), ...at('a')]), c4 = set('c4', [c3, a, ...at('c4')]), all = mix([c4, town('R')]);
  const need = ZONES[3].need * (1 + 0.12 * S.nino), qAll = all.q / MLD_PER_CUSEC, qk = 0.12 * qAll + 0.85 * Math.max(0, 0.88 * qAll - need * 1.1); const kr = set('k', [{ q: qk * MLD_PER_CUSEC, w: all.w }, ...at('k')]); const c5 = set('c5', [{ q: (qAll - qk) * MLD_PER_CUSEC, w: all.w }, ...at('c5')]);
  R.zone = ZONES.map((z, i) => { const nd = z.need * (1 + 0.12 * S.nino), got = z.dam ? R.dam[z.dam].canal : c5.cusec * 0.9, x = z.dam ? RIVER : c5.w; return { q: Math.min(got, nd), need: nd, w: x, bad: z.dam ? [] : judge(x), sat: clamp(got / nd, 0, 1) }; });
  const left = Math.max(0, c5.cusec - R.zone[3].q); { const x = mix([{ q: left, w: c5.w }, { q: qk, w: kr.w }]); R.reach.sea = { cusec: left + qk, w: x.w, score: riverScore(x.w) }; }
  const L = [n2, c3, c4, c5].map(x => x.score); R.score = Math.round(0.5 * Math.min(...L, kr.score, b.score, a.score) + 0.5 * L.reduce((x, y) => x + y, 0) / 4);
  // what leaks to the ground and the wells. Good lakes push clean water down.
  let leak = (100 - R.score) / 260; if (R.solid > 0.5 && !(canGo > R.solid * 0.9)) leak += 0.45; if (R.over > 0) leak += 0.3; S.lakes.forEach((l, i) => { leak += R.lake[i].bad.length ? 0.2 * l.fill : -0.05 * l.fill; }); R.leak = leak;
  R.raw = (flt ? (judge(n.w).length ? flt.by : 0) + (flt.bad.length ? flt.q : 0) : judge(n.w).length ? R.waste : 0) + Object.keys(TOWNS).filter(t => t !== 'T').reduce((x, t) => x + (S.towns[t] === 0 ? TOWNS[t].q : 0), 0);
  return R;
}
const copy = S => JSON.parse(JSON.stringify(S));
/* Move time forward by dt days. */
function step(S, dt, R = solve(S)) {
  S.day += dt;
  for (const k in DAMS) { const d = S.dams[k], o = R.dam[k], D = DAMS[k]; if (d.built && !d.hold) d.ft = ftOf(volOf(d.ft, D) + (o.inflow - o.release - o.canal - o.take) * dt / 11574, D); }
  if (R.flt) S.filter.L.forEach((l, i) => { if (!l || !(R.flt.q > 0.01)) return; const x = R.flt.st[i].in, q = R.flt.q; if (LAYERS[i].k === 'sand') l.wear = clamp(l.wear + q * x.tss * dt / 2.6e6 / l.v, 0, 1); if (LAYERS[i].k === 'carbon') l.wear = clamp(l.wear + q * (x.col + 0.4 * x.cod) * dt / 3.4e7 / l.v, 0, 1); });
  S.store = clamp(S.store + (R.make - R.haul) * dt, 0, STORE_T); if (R.haul > 0) { const D = S.dump; D.fill += R.haul * dt / CELL_T; S.tot.waste += R.haul * dt; if (D.fill >= 1) { D.fill = 0; D.cell++; } }
  S.lakes.forEach((l, i) => { const r = R.lake[i], v = l.fill * LAKE_ML, add = (r.inn + r.rain) * dt; if (add > 0) l.w = mix([{ q: Math.max(v, 4), w: l.w }, { q: r.inn * dt, w: R.pool.w }, { q: r.rain * dt, w: RIVER }]).w; l.fill = clamp((v + add - (r.out + R.dry * (0.25 + 0.75 * l.fill)) * dt) / LAKE_ML, 0, 1); });
  const k = 1 - Math.exp(-dt / 5);
  const grow = (f, r) => {
    const target = clamp(0.46 * R.rain - 0.04 * S.nino + 0.72 * r.sat, 0.03, 1); f.moist += (target - f.moist) * k;
    const tox = r.q > 0.01 ? r.bad.reduce((a, b) => a + ({ cr: 0.6, ph: 0.35, tds: 0.4, col: 0.25 }[b] || 0.2), 0) : 0;
    f.salt = clamp(f.salt + (tox > 0 ? 0.03 : -0.02) * dt, 0, 1);
    const h = clamp((f.moist - 0.12) / 0.55, 0, 1) * clamp(1 - tox, 0, 1) * (1 - 0.4 * f.salt); f.health += (h - f.health) * k * 0.8;
  };
  S.fields.forEach((f, i) => grow(f, R.field[i])); S.zones.forEach((f, i) => grow(f, R.zone[i]));
  S.gw = clamp(S.gw + (R.leak > 0.12 ? R.leak * 0.012 : -0.01) * dt, 0.02, 1);
  if (R.flt && R.flt.safe) S.tot.clean += R.flt.q * dt; S.tot.dirty += R.raw * dt;
  return S;
}
const avg = l => l.reduce((a, f) => a + f.health, 0) / l.length;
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
/* AI 2: search for the best dials. Tries thousands of settings on the simulated filter, for the river of today and for the river of a strong El Niño, and keeps the best. */
function cost(F, list) { return list.reduce((a, [q, w]) => a + cost1(F, q, w), 0) / list.length; }
function cost1(F, q, w) {
  const o = runFilter(F, q, w); let c = 60 * o.by / Math.max(1, q) + Math.max(0, LIMIT.phLo + 0.2 - o.w.ph, o.w.ph - LIMIT.phHi + 0.2) * 40;
  for (const k of KEYS) c += k === 'ec' ? Math.max(0, Math.log10((o.w.ec + 1) / LIMIT.ec) + 0.5) * 30 : Math.max(0, o.w[k] / LIMIT[k] - 0.72) * 40;
  F.L.forEach((l, i) => { if (l) { const D = LAYERS[i]; c += (l.v - D.min) / (D.max - D.min) * (i === 7 ? 5 : 2); if (!o.st[i].ok) c += 15; } }); return c;
}
function optimise(S0) {
  const F = JSON.parse(JSON.stringify(S0.filter)), n = solve(S0).reach.n, D3 = copy(S0), ix = F.L.map((l, i) => l ? i : -1).filter(i => i >= 0); if (!F.built || !ix.length) return null; D3.nino = Math.max(2.3, S0.nino); D3.live = null; const n3 = solve(D3).reach.n, water = [[n.q * 1.15, n.w], [n3.q * 1.15, n3.w]]; F.gate = 100; F.L.forEach(l => { if (l) l.wear = Math.max(l.wear, 0.25); });
  let best = null, runs = 0, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, set = v => ix.forEach((i, j) => { F.L[i].v = v[j]; }), go = () => { runs++; return cost(F, water); }, start = ix.map(i => F.L[i].v), before = go();
  for (let t = 0; t < 6; t++) {
    let x = t ? ix.map(i => LAYERS[i].min + rnd() * (LAYERS[i].max - LAYERS[i].min)) : start.slice(); set(x); let c = go(), sz = 0.25;
    while (sz > 0.004) { let hit = false; for (let j = 0; j < ix.length; j++) for (const s of [-1, 1]) { const D = LAYERS[ix[j]], y = x.slice(); y[j] = clamp(x[j] + s * sz * (D.max - D.min), D.min, D.max); set(y); const e = go(); if (e < c - 1e-6) { c = e; x = y; hit = true; } } if (!hit) sz /= 2; }
    if (!best || c < best.c) best = { c, x };
  }
  const v = best.x.map((a, j) => { const D = LAYERS[ix[j]]; return +(Math.round(a / D.step) * D.step).toFixed(2); }); set(v); const o = runFilter(F, n.q, n.w);
  return { set: ix.map((i, j) => ({ i, v: v[j], was: start[j] })), runs, before, after: best.c, safe: o.safe && ix.length === 9, w: o.w };
}
/* Look ahead: run the same simulation on a copy. */
function forecast(S0, days = 60) { const S = copy(S0), a = []; for (let i = 0; i <= days; i++) { a.push({ lake: S.lakes.reduce((x, l) => x + l.fill, 0) / 6, health: avg(S.fields) }); step(S, 1); } return a; }
/* El Niño shield: how healthy are the twelve village fields after 90 very dry days, with this system and without it? */
function shield(S0, days = 90) {
  const run = on => { const S = copy(S0); S.nino = Math.max(2.3, S.nino); S.live = null; if (!on) { S.filter.built = false; S.canals = { A: 0, B: 0, C: 0 }; S.lakes.forEach(l => { l.fill = 0.12; l.out = 0; }); } S.fields.forEach(f => { f.health = f.moist = 0.5; f.salt = 0; }); for (let d = 0; d < days; d += 1) step(S, 1); return avg(S.fields); };
  return { on: run(true), off: run(false) };
}

const api = { clamp, DAMS, TOWNS, TOWNK, SITEK, KINDS, LEVELS, ZONES, LAYERS, LAKE_ML, STORE_T, TRUCK_T, CELL_T, townWater, crops, avg, KEYS, PARAMS, LIMIT, RIVER_LIMIT, RIVER, FACTORY, newLayer, blank, solve, step, judge, riverScore, rain, volOf, ftOf, makeModel, optimise, forecast, shield, mix };
if (typeof module !== 'undefined') module.exports = api; else window.Sim = api;
})();
