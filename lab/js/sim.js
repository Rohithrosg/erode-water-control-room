/* Water Lab simulation. Pure functions: no DOM, no 3D. Used by the page and by the tests.
   Units: river flow in cusecs, plant flow in MLD (million litres a day), quality in mg/L.
   mg/L x MLD = kg per day. */
(() => {
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MLD_PER_CUSEC = 2.4466;
const DAM = { full: 120, sill: 100, cap: 93.47, gates: 16, exp: 1.925 }; // exp fitted to 61.64 ft = 25.93 TMC (28 Dec 2026)
const volOf = ft => DAM.cap * Math.pow(clamp(ft, 0, DAM.full) / DAM.full, DAM.exp);
const ftOf = v => DAM.full * Math.pow(clamp(v, 0, DAM.cap) / DAM.cap, 1 / DAM.exp);
const KEYS = ['tds', 'cod', 'bod', 'tss', 'col', 'cr'];
const PARAMS = {
  ph:  { n: 'pH', u: '', max: 14 },
  tds: { n: 'Salt (TDS)', u: 'mg/L', max: 12000 },
  cod: { n: 'Chemicals (COD)', u: 'mg/L', max: 4000 },
  bod: { n: 'Organic waste (BOD)', u: 'mg/L', max: 1500 },
  tss: { n: 'Solids (TSS)', u: 'mg/L', max: 1200 },
  col: { n: 'Dye colour', u: 'PtCo', max: 2500 },
  cr:  { n: 'Chromium', u: 'mg/L', max: 60 }
};
// What the clean tank must meet before it may go to crops.
const LIMIT = { phLo: 6.5, phHi: 8.5, tds: 2000, cod: 250, bod: 30, tss: 100, col: 150, cr: 0.1 };
const RIVER_LIMIT = { phLo: 6.5, phHi: 8.5, tds: 500, cod: 30, bod: 3, tss: 60, col: 30, cr: 0.05 };
const RIVER = { ph: 7.6, tds: 260, cod: 10, bod: 1.6, tss: 22, col: 8, cr: 0.004 };
const POND = { ph: 8.7, tds: 720, cod: 85, bod: 32, tss: 140, col: 70, cr: 0.02 };
const FACTORY = {
  textile:  { n: 'Textile dyeing unit', src: 'textile_dyeing', q: 30, w: { ph: 10.2, tds: 6200, cod: 950, bod: 310, tss: 320, col: 1300, cr: 0.6 } },
  tannery:  { n: 'Leather tannery', src: 'tannery', q: 14, w: { ph: 4.2, tds: 8200, cod: 1750, bod: 720, tss: 900, col: 520, cr: 38 } },
  chemical: { n: 'Chemical works', src: 'chemical', q: 18, w: { ph: 2.9, tds: 5200, cod: 820, bod: 260, tss: 240, col: 260, cr: 4 } },
  bleach:   { n: 'Bleaching unit', src: 'bleaching', q: 20, w: { ph: 9.6, tds: 3600, cod: 420, bod: 150, tss: 260, col: 180, cr: 0.1 } }
};
const UNITS = {
  screen: { n: 'Screen', does: 'A mesh catches cloth, fibre and big pieces.' },
  neutral: { n: 'pH balancing tank', does: 'Lime or acid brings the pH near 7.', key: 'dose', min: -100, max: 100, step: 1, def: 0 },
  coag: { n: 'Alum mixing tank', does: 'Alum makes dirt, dye and chromium stick together as flakes.', key: 'alum', min: 0, max: 600, step: 5, def: 0 },
  settle: { n: 'Settling tank', does: 'The flakes sink and leave as sludge.', key: 'hours', min: 0.5, max: 6, step: 0.5, def: 1 },
  bio: { n: 'Living bacteria tank', does: 'Bacteria eat the organic waste. They need air.', key: 'air', min: 0, max: 100, step: 1, def: 10 },
  filter: { n: 'Sand and carbon filter', does: 'You stack the layers. Sand stops fine dirt, carbon stops colour and smell.' },
  ro: { n: 'Reverse osmosis', does: 'A membrane separates the water: clean water on one side, salty brine on the other.', key: 'recovery', min: 40, max: 90, step: 1, def: 60 }
};
const UNIT_ORDER = ['screen', 'neutral', 'coag', 'settle', 'bio', 'filter', 'ro'];
const newUnit = t => { const u = { t }; if (UNITS[t].key) u[UNITS[t].key] = UNITS[t].def; if (t === 'filter') { u.layers = []; u.clog = 0; } return u; };

const blank = () => ({
  v: 1, day: 0, auto: true, // auto: the canal takes the extra when the dam is nearly full
  dam: { built: false, ft: 0, sluice: 0, gates: Array(16).fill(0), hold: false },
  nino: 0, factories: [null, null, null, null],
  units: Array(7).fill(null), evap: false, yard: false,
  pipes: [], // {id, from, to, v: 0..1}
  fields: [0, 1, 2].map(() => ({ moist: 0.35, health: 0.35, salt: 0 })),
  gw: 0.08, // groundwater pollution 0..1
  tot: { clean: 0, dirty: 0, salt: 0, sludge: 0 }
});

const copyW = w => ({ ph: w.ph, tds: w.tds, cod: w.cod, bod: w.bod, tss: w.tss, col: w.col, cr: w.cr });
function mix(list) { // [{q, w}] weighted by flow
  const L = list.filter(x => x.q > 1e-6); const q = L.reduce((a, x) => a + x.q, 0);
  if (!q) return { q: 0, w: copyW(RIVER) };
  const w = {}; for (const k of KEYS) w[k] = L.reduce((a, x) => a + x.q * x.w[k], 0) / q;
  // strong acids and bases count for more than near-neutral water
  let s = 0, t = 0; for (const x of L) { const g = x.q * (1 + Math.pow(10, Math.abs(x.w.ph - 7) - 2.2)); s += g * x.w.ph; t += g; }
  w.ph = s / t; return { q, w };
}
const rain = nino => clamp(1 - 0.22 * nino, 0.2, 1.1);
const gateFlow = (ft, o) => { const head = Math.max(0, ft - DAM.sill), h = Math.min(20 * o, head); return 0.62 * 60 * h * Math.sqrt(64.4 * Math.max(0, head - h / 2)); };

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
      out.note = life < 0.5 ? (ph < 0.6 ? 'The bacteria are dying: wrong pH.' : cr < 0.6 ? 'The bacteria are dying: chromium is poisoning them.' : 'The bacteria are dying: too much salt.') : u.air < 25 ? 'The bacteria need more air.' : 'The bacteria are healthy.'; break; }
    case 'filter': {
      const L = u.layers, has = t => L.filter(x => x === t).length, good = L[L.length - 1] === 'gravel' ? 1 : 0.55;
      const c = 1 - (u.clog || 0) * 0.5, sand = has('sand'), carb = has('carbon');
      const eS = (1 - Math.pow(0.17, sand)) * good * c, eC = (1 - Math.pow(0.2, carb)) * good * c;
      out.load = (all('tss') + (f.alum || 0)) * (sand ? 1 : 0.2);
      for (const k of KEYS) if (f[k]) f[k] *= 1 - eS; if (f.alum) f.alum *= 1 - eS;
      out.sludge = q * all('tss') * eS * 0.5; w.tss *= 1 - eS; w.col *= 1 - eC; w.cod *= 1 - 0.55 * eC; w.bod *= 1 - 0.3 * Math.max(eS, eC); w.cr *= 1 - 0.35 * eC;
      out.note = !L.length ? 'Empty. Add layers, bottom first.' : good < 1 ? 'Put gravel at the bottom, or the sand washes out.' : !sand ? 'Add sand to stop fine dirt.' : !carb ? 'Add carbon to stop colour.' : (u.clog || 0) > 0.5 ? 'The filter is clogged. Backwash it.' : 'The layers are working.'; break; }
    case 'ro': {
      const foul = clamp((all('tss') - 15) / 160, 0, 1) * 0.6 + clamp((all('col') - 150) / 900, 0, 1) * 0.4 + clamp((all('bod') - 60) / 300, 0, 1) * 0.5;
      const push = clamp((u.recovery - 78) / 12, 0, 1) * clamp(w.tds / 6000, 0, 1), eff = 1 - 0.6 * foul - 0.35 * push, r = u.recovery / 100;
      const rej = { tds: 0.965, cod: 0.9, bod: 0.88, tss: 0.99, col: 0.985, cr: 0.975 };
      const bq = q * (1 - r), b = { ph: clamp(w.ph + 0.3, 1, 13.5) };
      for (const k of KEYS) { const t = all(k), p = t * (1 - rej[k] * eff); b[k] = (t * q - p * q * r) / bq; w[k] = p; f[k] = 0; } f.alum = 0;
      w.ph = clamp(w.ph - 0.25, 1, 13.5); out.q = q * r; out.brineQ = bq; out.brine = b; out.foul = foul;
      out.note = foul > 0.3 ? 'Dirty water is blocking the membrane. Filter it better first.' : push > 0.4 ? 'Recovery is too high. Salt is leaking through.' : 'The membrane is separating salt from water.'; break; }
  }
  out.w = w; out.floc = f; return out;
}
const seen = (w, f) => { const o = copyW(w); for (const k of KEYS) o[k] += f[k] || 0; return o; }; // what a lab sample would show

function judge(w, L = LIMIT) {
  const bad = []; if (w.ph < L.phLo - 0.005 || w.ph > L.phHi + 0.005) bad.push('ph');
  for (const k of KEYS) if (w[k] > L[k] * 1.0001) bad.push(k); return bad;
}
function riverScore(w) {
  const part = (v, a, b) => 1 - clamp((v - a) / (b - a), 0, 1);
  const s = [part(w.bod, 2.2, 18), part(w.cod, 15, 90), part(w.tds, 320, 1100), part(w.col, 14, 130), part(w.cr, 0.01, 0.4), part(Math.abs(w.ph - 7.5), 0.8, 2.6)];
  return Math.round(100 * (0.5 * Math.min(...s) + 0.5 * s.reduce((a, b) => a + b, 0) / s.length));
}

/* Where everything flows right now, given the state. */
function solve(S) {
  const R = { pipe: {}, stages: [], warn: [] }, d = S.dam;
  const open = S.pipes.filter(p => p.v > 0.01), from = n => open.filter(p => p.from === n), to = n => S.pipes.filter(p => p.to === n);
  R.rain = rain(S.nino); R.inflow = 9000 * R.rain ** 2.2;
  if (d.built) {
    const lv = clamp(d.ft / DAM.full, 0, 1);
    R.sluice = d.ft > 2 ? 25000 * (d.sluice / 100) * Math.sqrt(lv) : 0;
    R.gate = d.gates.map(o => gateFlow(d.ft, o)); R.spill = R.gate.reduce((a, b) => a + b, 0);
    R.take = S.auto && d.ft >= 117 ? Math.max(0, R.inflow - R.sluice - R.spill) : 0;
    R.over = R.take ? 0 : d.ft >= DAM.full - 0.02 ? Math.max(0, R.inflow - R.sluice - R.spill) : 0;
    R.release = R.sluice + R.spill + R.over; R.river = 150 + R.release;
  } else { R.sluice = R.spill = R.over = 0; R.gate = Array(16).fill(0); R.release = R.inflow; R.river = Math.max(300, R.inflow * 0.35); }
  // factories
  const etp = [], outfall = [];
  R.fac = S.factories.map((f, i) => {
    if (!f) return null; const o = { q: f.q, w: f.w }; const ps = from('F' + i);
    if (!ps.length) { R.warn.push('F' + i); return { ...o, to: null }; }
    const p = ps[0], q = f.q * p.v; R.pipe[p.id] = { q, w: f.w }; (p.to === 'ETP' ? etp : outfall).push({ q, w: f.w }); return { ...o, to: p.to, q };
  });
  const pond = []; const supply = [[], [], []];
  for (const p of from('POND')) { const x = { q: 10 * p.v, w: POND }; R.pipe[p.id] = x; if (p.to === 'ETP') etp.push(x); else if (p.to[0] === 'L') supply[+p.to[1]].push(x); }
  const canalOk = d.built && d.ft > 25; let canalQ = 0;
  for (const p of from('CANAL')) { const x = { q: canalOk ? 9 * p.v : 0, w: RIVER }; R.pipe[p.id] = x; canalQ += x.q; if (p.to[0] === 'L') supply[+p.to[1]].push(x); }
  // treatment line
  let m = mix(etp), q = m.q, w = m.w, floc = {}, sludge = 0, brineQ = 0, brine = null; R.inlet = { q, w: copyW(w) };
  S.units.forEach((u, i) => {
    if (!u) { R.stages.push(null); return; }
    const inn = seen(w, floc);
    if (q < 0.01) { R.stages.push({ q: 0, in: inn, out: inn, sludge: 0, note: 'Waiting for water.' }); return; }
    const o = runUnit(u, q, w, floc); q = o.q; w = o.w; floc = o.floc; sludge += o.sludge;
    if (o.brineQ) { const b = mix([{ q: brineQ, w: brine || RIVER }, { q: o.brineQ, w: o.brine }]); brineQ = b.q; brine = b.w; }
    R.stages.push({ q, in: inn, out: seen(w, floc), sludge: o.sludge, note: o.note, life: o.life, foul: o.foul, load: o.load });
  });
  const pb = from('BRINE')[0], ps = from('SLUDGE')[0];
  R.sludge = sludge; R.sludgeSafe = !!(ps && S.yard); if (ps) R.pipe[ps.id] = { q: sludge / 12000, w: { ph: 7, tds: 0, cod: 0, bod: 0, tss: 900, col: 900, cr: 0 }, sludge: true };
  R.brineQ = brineQ; R.brine = brine; R.brineSafe = !!(pb && S.evap); if (pb) R.pipe[pb.id] = { q: brineQ, w: brine || RIVER, brine: true };
  R.salt = R.brineSafe && brine ? brineQ * brine.tds * pb.v : 0;
  let clean = seen(w, floc); if (R.brineSafe && brineQ > 0.01) { const c = mix([{ q, w: clean }, { q: brineQ * 0.9 * pb.v, w: { ph: 7, tds: 40, cod: 4, bod: 1, tss: 1, col: 2, cr: 0.001 } }]); q = c.q; clean = c.w; }
  R.clean = { q, w: clean }; R.bad = q > 0.01 ? judge(clean) : []; R.safe = q > 0.01 && !R.bad.length;
  // clean water out
  const cps = from('CLEAN'), tot = cps.reduce((a, p) => a + p.v, 0), wants = [];
  for (const p of cps) { const x = { q: tot ? q * p.v / Math.max(1, tot) : 0, w: clean }; R.pipe[p.id] = x; wants.push(x.q); if (p.to === 'RIVER') outfall.push(x); else if (p.to[0] === 'L') supply[+p.to[1]].push(x); }
  const left = q - wants.reduce((a, b) => a + b, 0); R.spare = left; if (left > 0.01) outfall.push({ q: left, w: clean });
  // river below the outfall
  R.outfall = mix(outfall); const base = { q: R.river * MLD_PER_CUSEC, w: RIVER }; const down = mix([base, ...outfall]); R.down = down; R.score = riverScore(down.w);
  R.loadBad = outfall.reduce((a, x) => a + x.q * (x.w.cod + x.w.tds * 0.1), 0);
  // fields
  R.need = 8 * (1 + 0.12 * S.nino);
  R.field = supply.map(L => { const s = mix(L), bad = s.q > 0.01 ? judge(s.w) : []; return { q: s.q, w: s.w, bad, sat: clamp(s.q / R.need, 0, 1) }; });
  // what leaks to groundwater
  let leak = 0; R.fac.forEach(f => { if (f && !f.to) leak += f.q / 30; }); if (sludge > 50 && !R.sludgeSafe) leak += 0.5; if (brineQ > 0.05 && !R.brineSafe) leak += 0.7;
  R.field.forEach(f => { if (f.bad.length) leak += 0.35; }); leak += (100 - R.score) / 260; R.leak = leak;
  R.dirtyIn = etp.reduce((a, x) => a + x.q, 0); R.raw = outfall.filter(x => judge(x.w).length).reduce((a, x) => a + x.q, 0) + R.fac.reduce((a, f) => a + (f && !f.to ? f.q : 0), 0);
  return R;
}
/* Move time forward by dt days. */
function step(S, dt, R = solve(S)) {
  const d = S.dam; S.day += dt;
  if (d.built && !d.hold) d.ft = ftOf(volOf(d.ft) + (R.inflow - R.release - (R.take || 0)) * dt / 11574);
  S.units.forEach((u, i) => { if (u && u.t === 'filter' && R.stages[i] && R.stages[i].q > 0) u.clog = clamp((u.clog || 0) + (R.stages[i].load || 0) * dt / 22000, 0, 1); });
  const k = 1 - Math.exp(-dt / 5);
  S.fields.forEach((f, i) => {
    const r = R.field[i], target = clamp(0.42 * R.rain - 0.06 * S.nino + 0.72 * r.sat, 0.03, 1); f.moist += (target - f.moist) * k;
    const tox = r.q > 0.01 ? r.bad.reduce((a, b) => a + ({ cr: 0.6, ph: 0.35, tds: 0.4, col: 0.25 }[b] || 0.2), 0) : 0;
    f.salt = clamp(f.salt + (tox > 0 ? 0.03 : -0.02) * dt, 0, 1);
    const h = clamp((f.moist - 0.12) / 0.55, 0, 1) * clamp(1 - tox, 0, 1) * (1 - 0.4 * f.salt); f.health += (h - f.health) * k * 0.8;
  });
  S.gw = clamp(S.gw + (R.leak > 0.12 ? R.leak * 0.012 : -0.01) * dt, 0.02, 1);
  if (R.safe) S.tot.clean += R.clean.q * dt; S.tot.dirty += R.raw * dt; S.tot.salt += R.salt * dt / 1000; if (R.sludgeSafe) S.tot.sludge += R.sludge * dt / 1000;
  return S;
}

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
const KNOBS = { neutral: 'dose', coag: 'alum', settle: 'hours', bio: 'air', ro: 'recovery' };
function cost(S) {
  const R = solve(S); if (R.clean.q < 0.01) return 1e6; let c = 0; const w = R.clean.w;
  c += Math.max(0, LIMIT.phLo + 0.2 - w.ph, w.ph - LIMIT.phHi + 0.2) * 40;
  for (const k of KEYS) c += Math.max(0, w[k] / LIMIT[k] - 0.8) * 30;
  S.units.forEach(u => { if (u) { if (u.t === 'neutral') c += Math.abs(u.dose) * 0.02; if (u.t === 'coag') c += u.alum * 0.006; if (u.t === 'bio') c += u.air * 0.012; if (u.t === 'settle') c += u.hours * 0.25; if (u.t === 'ro') c += Math.max(0, u.recovery - 80) * 1.5; } });
  R.stages.forEach(s => { if (s) c += (s.load || 0) * 0.03 + (s.foul || 0) * 30; });
  return c - R.clean.q / Math.max(1, R.inlet.q) * 12;
}
function optimise(S0) {
  const S = JSON.parse(JSON.stringify(S0)), ks = []; let runs = 0; S.units.forEach((u, i) => { if (u && KNOBS[u.t]) ks.push([i, KNOBS[u.t], UNITS[u.t]]); if (u && u.t === 'filter') u.clog = 0.6; });
  if (!ks.length) return null; let best = null, seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; const get = () => ks.map(([i, k]) => S.units[i][k]), set = v => ks.forEach(([i, k], j) => { S.units[i][k] = v[j]; });
  const before = cost(S), start = get();
  for (let t = 0; t < 8; t++) {
    let x = t ? ks.map(([, , U]) => U.min + rnd() * (U.max - U.min)) : start.slice(); set(x); let c = cost(S), sz = 0.25; runs++;
    while (sz > 0.004) { let hit = false; for (let j = 0; j < ks.length; j++) for (const s of [-1, 1]) { const U = ks[j][2], y = x.slice(); y[j] = clamp(x[j] + s * sz * (U.max - U.min), U.min, U.max); set(y); const n = cost(S); runs++; if (n < c - 1e-6) { c = n; x = y; hit = true; } } if (!hit) sz /= 2; }
    if (!best || c < best.c) best = { c, x };
  }
  const v = best.x.map((a, j) => { const U = ks[j][2]; return Math.round(a / U.step) * U.step; }); set(v);
  return { set: ks.map(([i, k], j) => ({ i, k, v: v[j], was: start[j] })), runs, before, after: cost(S), safe: solve(S).safe };
}
/* Look ahead: run the same simulation on a copy. */
function forecast(S0, days = 60) { const S = JSON.parse(JSON.stringify(S0)), a = []; for (let i = 0; i <= days; i++) { a.push({ ft: S.dam.ft, health: S.fields.reduce((x, f) => x + f.health, 0) / 3 }); step(S, 1); } return a; }

const api = { clamp, DAM, KEYS, PARAMS, LIMIT, RIVER_LIMIT, RIVER, POND, FACTORY, UNITS, UNIT_ORDER, KNOBS, newUnit, blank, solve, step, judge, riverScore, rain, volOf, ftOf, makeModel, optimise, forecast };
if (typeof module !== 'undefined') module.exports = api; else window.Sim = api;
})();
