/* Unpacks the Blender models. */
const Models = (() => {
  const T = THREE, bytes = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; }, cache = {};
  function part(d) { const g = new T.BufferGeometry(), p = new Int16Array(bytes(d.p)), n = new Int8Array(bytes(d.n)), c = new Uint8Array(bytes(d.c)), P = new Float32Array(p.length), N = new Float32Array(n.length), K = new Float32Array(c.length); for (let i = 0; i < p.length; i++) { P[i] = p[i] * d.s; N[i] = n[i] / 127; K[i] = (c[i] / 255) ** 2; } g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('color', new T.BufferAttribute(K, 3)); g.setIndex(new T.BufferAttribute(d.w ? new Uint32Array(bytes(d.i)) : new Uint16Array(bytes(d.i)), 1)); return g; }
  const parts = n => cache[n] || (cache[n] = Object.fromEntries(Object.entries(window.MODELS[n]).map(([k, d]) => [k, part(d)])));
  return { parts, geo: n => Object.values(parts(n))[0], make(n, over) { const G = new T.Group(); for (const [k, g] of Object.entries(parts(n))) { const o = new T.Mesh(g, over || World.MAT[k]); o.castShadow = k !== 'glass'; o.receiveShadow = k !== 'glass'; if (k === 'glass') o.renderOrder = 5; G.add(o); } return G; } };
})();
/* Water Lab 3D map: the real Cauvery basin from the dams to the sea. 1 unit is about 100 m. Heights are drawn 4 times taller.
   Buildings are drawn much larger than life so they can be seen on the map. No game rules in here. */
const World = (() => {
const T = THREE, V3 = T.Vector3, C = s => new T.Color(s), { clamp } = Sim, ss = T.MathUtils.smoothstep, lerp = T.MathUtils.lerp;
const time = { value: 0 }, dry = { value: 0 }, night = { value: 0 }, wet = { value: 0 }, mist = { value: 0 }, sunDir = { value: new V3(0.5, 0.6, 0.6).normalize() }, horizon = { value: C('#cfe3e2') }, zenith = { value: C('#4d9cc4') }, sunCol = { value: C('#fff1d6') }, fogD = { value: 0.0008 };
let renderer, scene, camera, sun, hemi, normalTex, noiseTex, heightTex, coverTex, zoneTex, normTex, idTex, shadowDirty = 3;
const MAT = {}, G = window.GEO, U = G.u, NX = G.nx, NZ = G.nz, X0 = G.x0, Z0 = G.z0, HX = (NX + 1) >> 1, HZ = (NZ + 1) >> 1;
const xy = (lon, lat) => [(lon - 78.5) * 1092.4, (11.15 - lat) * 1106], lonlat = (x, z) => [78.5 + x / 1092.4, 11.15 - z / 1106];
const SIP = new V3(...G.sip), FARM = new V3(...G.farm), FLT = G.flt, DUMP = new V3(...G.dump);
let H, zoneA, bankA, resA, treeA, cropA, builtA, watA, idA, alongA, maskA;

/* ---------- unpack the map ---------- */
async function inflate(b64) { const b = atob(b64), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return new Uint8Array(await new Response(new Blob([a]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer()); }
async function unpack() {
  const [h, c, z, b] = await Promise.all([G.h, G.c, G.z, G.b].map(inflate)), N = NX * NZ, M = HX * HZ; H = new Float32Array(N); let first = 0;
  for (let j = 0; j < NZ; j++) { let v = 0; for (let i = 0; i < NX; i++) { const o = j * NX + i, d = h[o] | h[o + N] << 8; if (!i) { first = (first + d) & 65535; v = first; } else v = (v + d) & 65535; H[o] = v / 256 - 40; } }
  treeA = new Uint8Array(N); cropA = new Uint8Array(N); builtA = new Uint8Array(N); watA = new Uint8Array(N); for (let i = 0; i < N; i++) { treeA[i] = c[i] & 15; cropA[i] = c[i] >> 4; builtA[i] = c[N + i] & 15; watA[i] = c[N + i] >> 4; }
  zoneA = new Uint8Array(M * 4); bankA = new Uint8Array(M); resA = new Uint8Array(M); for (let i = 0; i < M; i++) { zoneA[i * 4] = (z[i] & 15) * 17; zoneA[i * 4 + 1] = (z[i] >> 4) * 17; zoneA[i * 4 + 2] = (z[M + i] & 15) * 17; zoneA[i * 4 + 3] = (z[M + i] >> 4) * 17; bankA[i] = (b[i] & 15) * 17; resA[i] = b[i] >> 4; }
  G.h = G.c = G.z = G.b = null;
}
function height(x, z) { const a = clamp((x - X0) / U, 0, NX - 1.001), b = clamp((z - Z0) / U, 0, NZ - 1.001), i = a | 0, j = b | 0, u = a - i, v = b - j, o = j * NX + i; return (H[o] * (1 - u) + H[o + 1] * u) * (1 - v) + (H[o + NX] * (1 - u) + H[o + NX + 1] * u) * v; }
const cell = (x, z) => clamp(Math.round((z - Z0) / U), 0, NZ - 1) * NX + clamp(Math.round((x - X0) / U), 0, NX - 1), cellH = (x, z) => clamp(Math.round((z - Z0) / U / 2), 0, HZ - 1) * HX + clamp(Math.round((x - X0) / U / 2), 0, HX - 1);

/* ---------- noise ---------- */
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
let seedR = 11; const rnd = () => (seedR = (seedR * 48271) % 2147483647) / 2147483647;

/* ---------- rivers: the parts the simulation knows ---------- */
const RIVERS = [], byId = {};
function setupRivers() {
  const R = G.rivers, cut = (r, a, b) => r.map(c => c.slice(a, b + 1)), near = (r, x, z) => { let k = 0, m = 1e9; r[0].forEach((v, i) => { const d = Math.hypot(v - x, r[1][i] - z); if (d < m) { m = d; k = i; } }); return k; }, end = r => [r[0][r[0].length - 1], r[1][r[1].length - 1]];
  const c = R.CAU, i1 = near(c, ...end(R.BHA)), i2 = near(c, ...end(R.NOY)), i3 = near(c, ...end(R.AMA)), i4 = near(c, R.KOL[0][0], R.KOL[1][0]), L = c[0].length - 1;
  const no = R.NOY, n1 = near(no, FLT.x0, FLT.z), n2 = near(no, FLT.x1, FLT.z), list = [['c1', cut(c, 0, i1)], ['c2', cut(c, i1, i2), 'c1'], ['c3', cut(c, i2, i3), 'c2'], ['c4', cut(c, i3, i4), 'c3'], ['c5', cut(c, i4, L), 'c4'], ['b', R.BHA], ['n', cut(no, 0, n1)], ['nf', cut(no, n1, n2), 'n'], ['n2', cut(no, n2, no[0].length - 1), 'nf'], ['cha', R.CHA, 'nf'], ['chb', R.CHB, 'nf'], ['chc', R.CHC, 'nf'], ['a', R.AMA], ['k', R.KOL, 'c4'], ['ven', R.VEN, 'c5'], ['gac', R.GAC, 'c5'], ['lbp', R.LBP], ['up1', R.CUP], ['up2', R.MOY], ['up3', R.BUP], ['drn', R.DRN]];
  list.forEach(([id, p, parent], i) => { const s = [0]; for (let j = 1; j < p[0].length; j++) s.push(s[j - 1] + Math.hypot(p[0][j] - p[0][j - 1], p[1][j] - p[1][j - 1])); const r = { id, i: i + 1, x: p[0], z: p[1], y: p[2], w: p[3], s, len: s[s.length - 1], parent, start: 0, amt: 0, amtT: 0, head: 0, flow: 0.5, flowT: 0.5, col: C('#7a2a5a') }; RIVERS.push(r); byId[id] = r; });
  idA = new Uint8Array(NX * NZ); alongA = new Uint8Array(NX * NZ); maskA = new Uint8Array(NX * NZ);
  for (const r of [...RIVERS].reverse()) for (let j = 1; j < r.x.length; j++) for (let k = 0; k < 4; k++) { const t = k / 4, x = lerp(r.x[j - 1], r.x[j], t), z = lerp(r.z[j - 1], r.z[j], t), w = lerp(r.w[j - 1], r.w[j], t) / 2, al = lerp(r.s[j - 1], r.s[j], t) / r.len, q = Math.ceil((w + 3) / U), ci = Math.round((x - X0) / U), cj = Math.round((z - Z0) / U); for (let b = -q; b <= q; b++) for (let a = -q; a <= q; a++) { const i = ci + a, jj = cj + b; if (i < 0 || jj < 0 || i >= NX || jj >= NZ) continue; const d = Math.hypot(X0 + i * U - x, Z0 + jj * U - z), m = clamp((w - d) / U + 0.5, 0, 1) * 255, o = jj * NX + i; if (d < w + 3) { if (m >= maskA[o] || !idA[o]) { idA[o] = r.i; alongA[o] = al * 255; } if (m > maskA[o]) maskA[o] = m; } } }
}
const riverAt = (x, z) => { const o = cell(x, z); return maskA[o] > 90 ? RIVERS[idA[o] - 1] : null; };
const zoneAt = (x, z) => { const o = cellH(x, z) * 4; let k = -1, m = 100; for (let i = 0; i < 4; i++) if (zoneA[o + i] > m) { m = zoneA[o + i]; k = i; } return k; };
const lakeAt = (x, z) => { const k = 'MBA'[resA[cellH(x, z)] - 1]; return k && height(x, z) < LAKE[k].y ? k : null; };

/* ---------- pictures: satellite land, plants, soil. They sit in pics.js, so nothing is downloaded while you play ---------- */
const PIX = {};
async function pictures(low) {
  await Promise.all(Object.entries(window.PICS).map(async ([k, u]) => { const i = new Image(); i.src = u; await i.decode(); let im = i; if (low && i.width > 2048) { im = document.createElement('canvas'); im.width = 2048; im.height = i.height * 2048 / i.width; im.getContext('2d').drawImage(i, 0, 0, im.width, im.height); } const t = PIX[k] = new T.Texture(im); if (!/n$/.test(k)) t.colorSpace = T.SRGBColorSpace; if (/grass|dirt/.test(k)) t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = low ? 2 : 8; t.needsUpdate = true; renderer.initTexture(t); })); window.PICS = null;
}
/* ---------- textures made in code, so nothing is downloaded ---------- */
function makeTextures() {
  const N = 128, d = new Uint8Array(N * N * 4), w = []; for (let i = 0; i < 26; i++) { const k = 1 + (i >> 2); w.push([Math.round((rnd() * 2 - 1) * k * 1.6), Math.round((rnd() * 2 - 1) * k * 1.6), rnd() * 6.28, 1 / (1 + k * 0.6)]); }
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { let a = 0, b = 0; for (const [fx, fy, p, g] of w) { const c = Math.cos((fx * i + fy * j) / N * 6.2832 + p) * g; a += c * fx; b += c * fy; } const o = (j * N + i) * 4, L = Math.hypot(a * 0.09, b * 0.09, 1); d[o] = 127.5 + 127.5 * a * 0.09 / L; d[o + 1] = 127.5 + 127.5 * b * 0.09 / L; d[o + 2] = 127.5 + 127.5 / L; d[o + 3] = 255; }
  const fin = t => { t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t; };
  normalTex = fin(new T.DataTexture(d, N, N));
  const M = 256, e = new Uint8Array(M * M * 4), P = 8, tn = (x, y, p) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v), h = (q, r) => hash(((q % p) + p) % p + p, ((r % p) + p) % p); return lerp(lerp(h(i, j), h(i + 1, j), a), lerp(h(i, j + 1), h(i + 1, j + 1), a), b); };
  for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) { const x = i / M * P, y = j / M * P, o = (j * M + i) * 4; e[o] = 255 * (tn(x, y, P) * 0.5 + tn(x * 2, y * 2, P * 2) * 0.28 + tn(x * 4, y * 4, P * 4) * 0.22); e[o + 1] = 255 * (tn(x * 8, y * 8, P * 8) * 0.6 + tn(x * 16, y * 16, P * 16) * 0.4); e[o + 2] = 255 * tn(x, y * 0.5, P); e[o + 3] = 255; }
  noiseTex = fin(new T.DataTexture(e, M, M));
  
  // map textures
  const dt = (d, w, h, f, t, lin = true) => { const x = new T.DataTexture(d, w, h, f, t); x.magFilter = x.minFilter = lin ? T.LinearFilter : T.NearestFilter; x.needsUpdate = true; return x; }, gl = renderer.getContext();
  if (gl.getExtension('OES_texture_float_linear')) heightTex = dt(H, NX, NZ, T.RedFormat, T.FloatType); else { const f = new Uint16Array(H.length); for (let i = 0; i < f.length; i++) f[i] = T.DataUtils.toHalfFloat(H[i]); heightTex = dt(f, NX, NZ, T.RedFormat, T.HalfFloatType); }
  const cv = new Uint8Array(NX * NZ * 4), nm = new Uint8Array(NX * NZ * 4), id = new Uint8Array(NX * NZ * 4);
  for (let j = 0, o = 0; j < NZ; j++) for (let i = 0; i < NX; i++, o++) {
    cv[o * 4] = treeA[o] * 17; cv[o * 4 + 1] = cropA[o] * 17; cv[o * 4 + 2] = builtA[o] * 17; cv[o * 4 + 3] = watA[o] * 17;
    const a = (H[i < NX - 1 ? o + 1 : o] - H[i ? o - 1 : o]) / (2 * U), b = (H[j < NZ - 1 ? o + NX : o] - H[j ? o - NX : o]) / (2 * U), l = 1 / Math.hypot(a, b, 1), h = (j >> 1) * HX + (i >> 1);
    nm[o * 4] = 127.5 - 127 * a * l; nm[o * 4 + 1] = 127.5 - 127 * b * l; nm[o * 4 + 2] = bankA[h]; nm[o * 4 + 3] = maskA[o]; id[o * 4] = idA[o]; id[o * 4 + 1] = resA[h]; id[o * 4 + 2] = alongA[o]; id[o * 4 + 3] = 255;
  }
  const mip = t => { t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 4; return t; };
  coverTex = mip(dt(cv, NX, NZ, T.RGBAFormat)); normTex = mip(dt(nm, NX, NZ, T.RGBAFormat)); idTex = dt(id, NX, NZ, T.RGBAFormat, undefined, false); zoneTex = dt(zoneA, HX, HZ, T.RGBAFormat);
}
function canvasTex(w, h, draw, rx = 1, ry = 1) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 4; return t; }

/* ---------- Kit: build a model from simple solids, merged into one draw call ---------- */
class Kit {
  constructor() { this.g = []; this.m = []; this.ao = true; }
  add(geo, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, metal = false) {
    let g = geo.index ? geo.toNonIndexed() : geo; g.deleteAttribute('uv'); g.applyMatrix4(new T.Matrix4().compose(new V3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(rx, ry, rz)), new V3(1, 1, 1)));
    const c = C(color), p = g.attributes.position, a = new Float32Array(p.count * 3); for (let i = 0; i < p.count; i++) { const k = this.ao ? 0.72 + 0.28 * clamp(p.getY(i) / 2.2, 0, 1) : 1; a[i * 3] = c.r * k; a[i * 3 + 1] = c.g * k; a[i * 3 + 2] = c.b * k; } g.setAttribute('color', new T.BufferAttribute(a, 3)); (metal ? this.m : this.g).push(g); return this;
  }
  box(c, x, y, z, w, h, d, ry = 0, metal = false) { return this.add(new T.BoxGeometry(w, h, d), c, x, y + h / 2, z, 0, ry, 0, metal); }
  cyl(c, x, y, z, r, h, r2 = r, seg = 14, metal = false) { return this.add(new T.CylinderGeometry(r2, r, h, seg), c, x, y + h / 2, z, 0, 0, 0, metal); }
  rod(c, a, b, r = 0.1, metal = true) { const A = new V3(...a), B = new V3(...b), L = A.distanceTo(B), g = new T.CylinderGeometry(r, r, L, 7); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V3(0, 1, 0), B.clone().sub(A).normalize())); A.add(B).multiplyScalar(0.5); return this.add(g, c, A.x, A.y, A.z, 0, 0, 0, metal); }
  ball(c, x, y, z, r) { return this.add(new T.IcosahedronGeometry(r, 1), c, x, y, z); }
  shape(c, pts, depth, x, y, z, ry = 0) { const s = new T.Shape(pts.map(p => new T.Vector2(...p))); const g = new T.ExtrudeGeometry(s, { depth, bevelEnabled: false }); g.translate(0, 0, -depth / 2); return this.add(g, c, x, y, z, 0, ry, 0); }
  roof(c, x, y, z, w, h, d, ry = 0) { return this.shape(c, [[-w / 2, 0], [w / 2, 0], [0, h]], d, x, y, z, ry); }
  build() { const G = new T.Group(); for (const [l, mat] of [[this.g, MAT.std], [this.m, MAT.metal]]) if (l.length) { const o = new T.Mesh(T.mergeGeometries(l), mat); o.castShadow = o.receiveShadow = true; G.add(o); } return G; }
}

/* ---------- land: squares of ground that get finer near the camera, all in one draw call ---------- */
const glc = h => { const c = C(h); return `vec3(${c.r.toFixed(4)},${c.g.toFixed(4)},${c.b.toFixed(4)})`; };
const CLOUD = p => `float cs_=1.-.42*smoothstep(.50,.68,texture2D(nz,${p}*.00042+vec2(t*.0011,t*.0004)).r*.7+texture2D(nz,${p}*.0013-vec2(t*.0014,0.)).r*.3);`; // shadows of clouds that drift over the land
const LAKE = { M: { y: -99 }, B: { y: -99 }, A: { y: -99 } };
const LU = { hole: { value: new T.Vector4(DUMP.x, DUMP.z - 17, 40, 0) }, zh: { value: new T.Vector4(0.35, 0.35, 0.35, 0.35) }, zs: { value: new T.Vector4(0, 0, 0, 0) }, lk: { value: new V3(-99, -99, -99) }, rc: { value: Array.from({ length: 24 }, () => new T.Vector4(0.1, 0.4, 0.45, 0)) }, rh: { value: new Float32Array(24) }, rf: { value: new Float32Array(24) }, seaA: { value: 0 }, fh: { value: 0.3 }, seaC: { value: C('#7a2a5a') } };
let land, patch, patchN = 0; const PMAX = 640;
function addLand() {
  const S = 24, pos = [], sk = [], idx = []; for (let j = -1; j <= S + 1; j++) for (let i = -1; i <= S + 1; i++) { pos.push(clamp(i, 0, S) / S, 0, clamp(j, 0, S) / S); sk.push(i < 0 || j < 0 || i > S || j > S ? 1 : 0); } const W = S + 3; for (let j = 0; j < W - 1; j++) for (let i = 0; i < W - 1; i++) { const p = j * W + i; idx.push(p, p + W, p + 1, p + 1, p + W, p + W + 1); }
  const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('sk', new T.Float32BufferAttribute(sk, 1)); g.setIndex(idx); patch = new T.InstancedBufferAttribute(new Float32Array(PMAX * 3), 3); patch.setUsage(T.DynamicDrawUsage); g.setAttribute('pt', patch);
  const m = MAT.land = new T.MeshLambertMaterial({ color: '#fff' });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, LU, { t: time, dry, hT: { value: heightTex }, cT: { value: coverTex }, zT: { value: zoneTex }, nT: { value: normTex }, iT: { value: idTex }, nz: { value: noiseTex }, hz: horizon, zn: zenith, org: { value: new T.Vector4(X0 - U / 2, Z0 - U / 2, 1 / (NX * U), 1 / (NZ * U)) }, sip: { value: new T.Vector4(SIP.x, SIP.z, 90, 50) }, frm: { value: new T.Vector4(DUMP.x, DUMP.z, 64, 44) }, sT: { value: PIX.sat }, s2T: { value: PIX.sat2 }, gT: { value: PIX.grass }, dT: { value: PIX.dirt }, dnT: { value: PIX.dirtn }, nearR: { value: (q => new T.Vector4(q[0], q[2], 1 / (q[1] - q[0]), 1 / (q[3] - q[2])))(window.PLANTS.near) } });
    s.vertexShader = 'attribute vec3 pt;attribute float sk;uniform sampler2D hT;uniform vec4 org;varying vec3 wp;\n' + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=vec3(pt.x+position.x*pt.z,0.,pt.y+position.z*pt.z);transformed.y=texture2D(hT,(transformed.xz-org.xy)*org.zw).r-sk*pt.z*.12;wp=transformed;');
    s.fragmentShader = `uniform sampler2D hT,cT,zT,nT,iT,nz,sT,s2T,gT,dT,dnT;uniform vec4 org,zh,zs,sip,frm,nearR,hole,rc[24];uniform float rh[24],rf[24],t,dry,seaA,fh;uniform vec3 lk,hz,zn,seaC;varying vec3 wp;vec3 gN;
    float h21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}\n` + s.fragmentShader.replace('#include <color_fragment>', `
    vec2 w=wp.xz;if(hole.w>.5){vec2 hq=abs(w-hole.xy);float hx=abs(mod(hq.x+20.,40.)-20.);if(hq.x<58.&&hx<18.&&hq.y<23.)discard;}vec2 uv=(w-org.xy)*org.zw;float dist=length(cameraPosition-wp);vec3 q1=texture2D(nz,w*.0031).rgb,q2=texture2D(nz,w*.021).rgb,q3=texture2D(nz,w*.13).rgb;float nr=1.-smoothstep(150.,520.,dist);
    vec4 c=texture2D(cT,uv+(q2.rb-.5)*6.*org.zw),nn=texture2D(nT,uv),zz=texture2D(zT,uv),id=texture2D(iT,uv);float H0=texture2D(hT,uv).r;
    vec2 nq=nn.xy*2.-1.;gN=normalize(vec3(nq.x,sqrt(max(.05,1.-dot(nq,nq))),nq.y));
    float fine=mix(.55,q3.g,nr);
    vec2 nu=(w-nearR.xy)*nearR.zw;float ni=smoothstep(0.,.03,min(min(nu.x,1.-nu.x),min(nu.y,1.-nu.y)));vec3 col=texture2D(sT,vec2(uv.x,1.-uv.y)).rgb;if(ni>0.)col=mix(col,texture2D(s2T,vec2(nu.x,1.-nu.y)).rgb,ni);
    col=pow(col,vec3(1.16))*vec3(1.12,1.06,.92);vec2 vq=abs(w-vec2(-835.,86.))-vec2(215.,205.);float vil=1.-smoothstep(-40.,30.,max(vq.x,vq.y)+(q1.r-.5)*60.);float lum=dot(col,vec3(.3,.59,.11));col=mix(col,vec3(.62,.98,.30)*(lum*.9+.02)*(.75+.5*q2.g),vil*.5*(1.-dry*.8));vec3 raw=col;float veg=smoothstep(-.004,.05,col.g-col.r*.92);float zw=clamp(dot(zz,vec4(1.)),0.,1.),hp=dot(zz,zh)/max(dot(zz,vec4(1.)),.001);
    // farm land gets greener when its crops are well, and turns to dust in the drought
    float farm=zw*smoothstep(.15,.6,c.g);vec3 lush=mix(${glc('#3f7a26')},${glc('#7da63a')},q2.r)*(.35+2.2*lum),dust=mix(${glc('#a5794a')},${glc('#c7a673')},q2.g)*(.45+1.6*lum);
    col=mix(col,lush,farm*smoothstep(.42,.95,hp)*.72);col=mix(col,dust,farm*smoothstep(.36,.05,hp)*.8);col=mix(col,dust,dry*veg*(.42+.3*q1.g)*(1.-c.r*.55)*(1.-farm*smoothstep(.4,.9,hp)));
    // close to the ground: real grass and soil pictures, coloured by the satellite picture
    float cl=1.-smoothstep(120.,620.,dist);if(cl>.0){mat2 ro=mat2(.8,.6,-.6,.8);vec3 gs=texture2D(gT,w*.083).rgb*.6+texture2D(gT,ro*w*.31).rgb*.4,ds=texture2D(dT,w*.071).rgb*.55+texture2D(dT,ro*w*.27).rgb*.45;float gv=smoothstep(.25,.75,veg+vil*.45*(1.-dry)+(q2.g-.5)*.9);vec3 dt=mix(ds/vec3(.27,.18,.11),gs/vec3(.16,.21,.06),gv);col*=mix(vec3(1.),clamp(dt,0.,2.6),cl*.72);col=mix(col,mix(ds*vec3(1.3,1.12,.9),gs*vec3(1.1,1.3,.9),gv),(1.-smoothstep(14.,130.,dist))*.42);
      vec3 nm_=texture2D(dnT,w*.12).xyz*2.-1.;gN=normalize(gN+vec3(nm_.x,0.,-nm_.y)*.5*cl);}
    float sl=1.-gN.y;vec3 rock=mix(${glc('#8d7a5e')},${glc('#b39b77')},q2.g);col=mix(col,rock*(.5+.5*fine)*(.5+2.*lum),smoothstep(.3,.62,sl)*(.25+.35*q2.r));
    col=mix(col,${glc('#c9ae7c')}*(.8+.35*fine),nn.b*.62*(1.-smoothstep(.2,.7,c.a)*.5)*(1.-smoothstep(500.,1500.,dist)));
    vec2 sd=abs(w-sip.xy)-sip.zw;float si=1.-smoothstep(-2.,5.,max(sd.x,sd.y)+(q2.r-.5)*7.);col=mix(col,mix(${glc('#a99c86')},${glc('#bdb09a')},q2.g)*(.72+.45*fine),si);
    vec2 fd=abs(w-frm.xy)-frm.zw;float fi=1.-smoothstep(-2.,5.,max(fd.x,fd.y)+(q2.r-.5)*8.);col=mix(col,mix(${glc('#8f7f66')},${glc('#a5937a')},q2.g)*(.72+.45*fine),fi);
    if(H0<.35)col=mix(col,${glc('#d9c48f')}*(.85+.25*fine),smoothstep(.35,.1,H0));
    if(id.g>.001)col=mix(col,mix(${glc('#a98a5b')},${glc('#c7ab78')},q2.g)*(.75+.4*fine),.75*(1.-smoothstep(.2,.45,sl)));
    col=mix(col,${glc('#2c6f7a')}+zn*.12,smoothstep(.3,.62,c.a)*smoothstep(500.,250.,dist)*.8);
    col+=${glc('#ffd23f')}*dot(zz,zs)*(.10+.07*sin(t*3.+w.x*.05+w.y*.05));
    // far away, the ground itself is painted with the water, because small shapes are lost in the big squares
    float fr_=smoothstep(190.,400.,dist),ww=0.;vec3 wc=vec3(0.);int ri=int(id.r*255.+.5);
    if(ri>0){vec4 k=rc[ri];float fz=smoothstep(700.,2400.,dist);ww=smoothstep(mix(.22,.07,fz),mix(.5,.3,fz),nn.a)*mix(.86,1.,rf[ri]);float al=id.b;float pz=smoothstep(0.,.55,k.a)*.96*step(al,rh[ri]);wc=mix(mix(${glc('#3f8f9a')},${glc('#1c5f78')},rf[ri]),k.rgb,pz)*mix(1.,.7,fz);}
    int gi=int(id.g*255.+.5);if(gi>0){float ly=gi==1?lk.x:gi==2?lk.y:lk.z;if(H0<ly){ww=1.;wc=mix(${glc('#3f9aa0')},${glc('#0f5470')},smoothstep(0.,9.,ly-H0));}}
    if(H0<-.02&&ri==0){ww=1.;wc=mix(${glc('#43aeb0')},${glc('#0b5a7c')},smoothstep(0.,12.,-H0));float pl=seaA*exp(-max(0.,-H0-1.)*.22)*(.6+.8*q1.g);wc=mix(wc,seaC,clamp(pl,0.,.85));}
    vec2 od=max(org.xy-w,w-org.xy-1./org.zw);float mist=smoothstep(-90.,12.,max(od.x,od.y)+(q1.r-.5)*70.)*step(-.02,H0);
    ww*=fr_;col=mix(col,wc*(.9+.16*q2.g)+hz*.05,ww);if(ww>.5)gN=vec3(0.,1.,0.);
    col=mix(col,hz*.95,mist*.96);if(mist>.5)gN=vec3(0.,1.,0.);
    diffuseColor.rgb=col;`).replace('#include <normal_fragment_begin>', 'vec3 normal=normalize((viewMatrix*vec4(gN,0.)).xyz);vec3 nonPerturbedNormal=normal;float faceDirection=1.;').replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
    ${CLOUD('wp.xz')}reflectedLight.directDiffuse*=cs_;`);
  };
  land = new T.Mesh(g, m); land.frustumCulled = false; land.receiveShadow = true; scene.add(land);
}
const fr = new T.Frustum(), pmx = new T.Matrix4(), bx = new T.Box3(); let detail = 1.55;
function choosePatches() {
  pmx.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); fr.setFromProjectionMatrix(pmx); patchN = 0; const cp = camera.position, a = patch.array;
  const go = (x, z, s) => { bx.min.set(x, -28, z); bx.max.set(x + s, 108, z + s); if (!fr.intersectsBox(bx)) return; const dx = Math.max(x - cp.x, 0, cp.x - x - s), dz = Math.max(z - cp.z, 0, cp.z - z - s), h = s < 200 ? height(x + s / 2, z + s / 2) : 0, d = Math.hypot(dx, dz, Math.max(0, cp.y - h - 4)); if (s > 40 && d < s * detail) { const k = s / 2; go(x, z, k); go(x + k, z, k); go(x, z + k, k); go(x + k, z + k, k); } else if (patchN < PMAX) { a.set([x, z, s], patchN * 3); patchN++; } };
  for (let j = -2; j < 3; j++) for (let i = -3; i < 3; i++) go(i * 1280, j * 1280 + 60, 1280); patch.needsUpdate = true; land.geometry.instanceCount = patchN;
}
function ribbon(pts, w, mat, lift = 0.12) { // a road along points [x, z]
  const cur = new T.CatmullRomCurve3(pts.map(([x, z]) => new V3(x, 0, z)), false, 'catmullrom', 0.25), L = cur.getLength(), n = Math.ceil(L / 3), pos = [], idx = []; for (let i = 0; i <= n; i++) { const p = cur.getPointAt(i / n), t = cur.getTangentAt(i / n); for (const k of [-0.5, 0.5]) { const x = p.x - t.z * w * k, z = p.z + t.x * w * k; pos.push(x, height(x, z) + lift, z); } if (i) { const a = i * 2; idx.push(a - 2, a - 1, a, a - 1, a + 1, a); } }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); if (g.attributes.normal.getY(0) < 0) { g.index.array.reverse(); g.computeVertexNormals(); } const o = new T.Mesh(g, mat); o.receiveShadow = true; scene.add(o); return o;
}

/* ---------- water ---------- */
const SKY = `vec3 skyc(vec3 v){vec3 c=mix(hz,zn,smoothstep(0.,.5,v.y));if(v.y>.03){vec2 p=v.xz/(v.y+.18);float n=texture2D(nz,p*.09+t*.0009).r*.65+texture2D(nz,p*.23-t*.0006).r*.35;c=mix(c,mix(hz,vec3(1.,.985,.96),.8*step(.2,hz.g)),smoothstep(.5,.72,n)*smoothstep(.03,.2,v.y)*.8);}return c;}`;
const CUT = { value: new T.Vector4(0, 0, 0, 0) }; // the river water is hidden where the filter holds it
function waterMat(o = {}) {
  return new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: time, nz: { value: noiseTex }, cut: CUT, nm: { value: normalTex }, hm: { value: heightTex }, iT: { value: idTex }, org: { value: new T.Vector4(X0 - U / 2, Z0 - U / 2, 1 / (NX * U), 1 / (NZ * U)) }, sun: sunDir, sc: sunCol, nt: night, wt: wet, hz: horizon, zn: zenith, deep: { value: C(o.deep || '#12414a') }, shal: { value: C(o.shallow || '#4f8f86') }, dirt: { value: C('#8a1f5c') }, amt: { value: 0 }, head: { value: 0 }, from: { value: 0 }, spd: { value: 1 }, river: { value: o.river ? 1 : 0 }, sea: { value: o.sea ? 1 : 0 }, rid: { value: o.rid || 0 }, far: { value: o.far || 520 }, fd: fogD },
    vertexShader: `uniform float t,sea;varying vec3 w;varying vec2 u;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;u=uv;gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader: `uniform float nt,wt,t,amt,head,from,spd,river,sea,rid,far,fd;uniform sampler2D nm,hm,iT,nz;uniform vec4 org,cut;uniform vec3 sun,sc,hz,zn,deep,shal,dirt;varying vec3 w;varying vec2 u;
    ${SKY}
    void main(){if(cut.w>.5&&w.x>cut.x&&w.x<cut.y&&abs(w.z-cut.z)<24.)discard;vec2 uv=(w.xz-org.xy)*org.zw;bool in_=uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.;float h=texture2D(hm,uv).r;if(!in_)h=sea>.5?-20.:99.;float d=w.y-h;if(d<-.05)discard;if(rid>.5&&abs(texture2D(iT,uv).g*255.-rid)>.4)discard;
    vec3 v=cameraPosition-w;float dist=length(v);v/=dist;float fade=1.-smoothstep(far*.72,far,dist);if(fade<.01)discard;
    vec2 a=river>.5?vec2(u.x*1.5,-u.y*.05+t*.07*spd):w.xz*.045+vec2(t*.008,t*.011),b=river>.5?vec2(u.x*2.3+.3,-u.y*.11+t*.11*spd):w.xz*.11-vec2(t*.013,t*.006);
    vec3 n1=texture2D(nm,a).xyz*2.-1.,n2=texture2D(nm,b).xyz*2.-1.;float k=(sea>.5?.42:.24)/(1.+dist*.008);vec3 n=normalize(vec3((n1.x+n2.x)*k,1.,(n1.y+n2.y)*k));
    float p=river>.5?amt*smoothstep(from-3.,from+6.,u.y)*(1.-smoothstep(head-26.,head,u.y)):amt*exp(-max(0.,d-1.)*.22);p=clamp(p*(1.+n1.x*.25),0.,1.);
    vec3 c=mix(shal,deep,smoothstep(0.,sea>.5?9.:4.5,d));c=mix(c,dirt*(.75+.35*n2.y),p);c*=mix(1.,.07,nt)*(1.-wt*.25);
    float f=pow(1.-max(dot(n,v),0.),4.)*.75+.04;vec3 r=reflect(-v,n);r.y=abs(r.y);vec3 s=skyc(r);c=mix(c,s,f*(1.-.45*p));
    c+=sc*(pow(max(dot(r,sun),0.),220.)*1.4+pow(max(dot(r,sun),0.),24.)*.08);
    float foam=smoothstep(.38,.0,d+n1.x*.35)*.55+river*smoothstep(.62,.95,n1.y*n2.x*1.8+spd*.05)*.35;if(sea>.5){float wv=sin(d*2.6-t*1.1+n1.x*2.);foam=smoothstep(.55,1.,wv)*smoothstep(3.4,.2,d)*.8+smoothstep(.5,.0,d)*.6+smoothstep(.75,.98,n1.x*n2.y*2.2)*.3*(1.-smoothstep(120.,500.,dist));}
    c=mix(c,vec3(.93,.95,.92)*mix(1.,.1,nt)*mix(vec3(1.),dirt+.45,p*.6),foam);
    float al=mix(.55,.96,smoothstep(0.,1.8,d));al=max(al,max(p*.95,f));al*=smoothstep(-.05,.08,d);
    float fg=1.-exp(-fd*fd*dist*dist);gl_FragColor=vec4(mix(c,hz,fg),al*fade);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` });
}
let sea;
function addWater() {
  for (const r of RIVERS) { // one strip of water for each part of the river
    const pos = [], uv = [], idx = [], A = 6, P = r.x.map((x, i) => new V3(x, r.y[i], r.z[i])), n = P.length; for (let i = 0; i < n; i++) { const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)], tx = b.x - a.x, tz = b.z - a.z, l = Math.hypot(tx, tz) || 1, w = r.w[i] * 1.22; for (let k = 0; k <= A; k++) { const s = (k / A - 0.5) * w; pos.push(P[i].x - tz / l * s, P[i].y, P[i].z + tx / l * s); uv.push(k / A, r.s[i]); } if (i) for (let k = 0; k < A; k++) { const q = (i - 1) * (A + 1) + k; idx.push(q, q + 1, q + A + 1, q + 1, q + A + 2, q + A + 1); } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); r.mesh = new T.Mesh(g, waterMat({ river: true })); r.mesh.material.side = T.DoubleSide; r.mesh.renderOrder = 1; r.U = r.mesh.material.uniforms; r.depth = clamp(r.w[r.w.length >> 1] * 0.08, 0.7, 2.4); scene.add(r.mesh);
  }
  'MBA'.split('').forEach((k, i) => { const b = G.dams[k].box, m = new T.Mesh(new T.PlaneGeometry(b[1] - b[0] + 30, b[3] - b[2] + 30).rotateX(-Math.PI / 2), waterMat({ deep: '#0b4c63', shallow: '#4c9f9f', rid: i + 1, far: 900 })); m.position.set((b[0] + b[1]) / 2, -99, (b[2] + b[3]) / 2); m.visible = false; m.renderOrder = 1; scene.add(m); LAKE[k].mesh = m; });
  sea = new T.Mesh(new T.PlaneGeometry(6200, 7000).rotateX(-Math.PI / 2), waterMat({ sea: true, deep: '#0b5574', shallow: '#4db3ae', far: 2600 })); sea.position.set(3350, 0, 100); sea.renderOrder = 1; scene.add(sea);
}
function runWater(dt) {
  const e = k => Math.min(1, dt * k);
  for (const r of RIVERS) {
    r.flow += (r.flowT - r.flow) * e(0.9); r.amt += (r.amtT - r.amt) * e(r.amtT > r.amt ? 1.4 : 0.6); const p = r.parent && byId[r.parent], open = !p || p.amtT < 0.03 || p.head >= p.len - 5 || r.own;
    if (r.amtT > 0.03) { if (open) r.head = Math.min(r.len + 40, Math.max(r.head, r.start) + dt * (70 + r.len * 0.12)); } else if (r.amt < 0.04) r.head = r.start; if (r.head < r.start) r.head = r.start;
    const u = r.U; u.amt.value = r.amt; u.head.value = r.head; u.from.value = r.start; u.dirt.value.copy(r.col); u.spd.value = 0.7 + 1.6 * r.flow; r.mesh.position.y = lerp(-r.depth * 0.72, 0.35, r.flow);
    LU.rc.value[r.i].set(r.col.r, r.col.g, r.col.b, r.start / r.len > 0.02 && r.head <= r.start ? 0 : r.amt); LU.rh.value[r.i] = r.head / r.len; LU.rf.value[r.i] = r.flow;
  }
  LU.lk.value.set(LAKE.M.y, LAKE.B.y, LAKE.A.y); for (const k in LAKE) { const l = LAKE[k]; l.mesh.visible = l.y > -90; l.mesh.position.y = l.y; }
}

/* ---------- sky and light ---------- */
let sky;
function addSky() {
  sky = new T.Mesh(new T.SphereGeometry(1, 24, 14), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: { t: time, hz: horizon, zn: zenith, sun: sunDir, sc: sunCol, nz: { value: noiseTex }, nt: night, wt: wet, ms: mist },
    vertexShader: `varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 hz,zn,sun,sc;uniform float t,nt,wt,ms;uniform sampler2D nz;varying vec3 d;void main(){vec3 v=normalize(d);vec3 c=mix(hz,zn,smoothstep(.0,.5,v.y));float s=max(dot(v,sun),0.);c+=sc*(pow(s,600.)*2.+pow(s,10.)*.16)*(1.-nt);
    if(nt>.3&&v.y>0.){vec3 g=v*150.,i=floor(g);float h=fract(sin(dot(i,vec3(12.99,78.23,37.72)))*43758.5),l=length(fract(g)-.5-.3*(vec3(h,fract(h*17.),fract(h*91.))-.5));float cl=(1.-wt)*(1.-ms*.7)*(nt-.3)*1.43;c+=vec3(.85,.92,1.)*step(.982,h)*smoothstep(.26,.0,l)*(.55+.45*sin(t*2.+h*900.))*smoothstep(.03,.25,v.y)*1.5*cl;float mn=smoothstep(.99935,.9996,s);c=mix(c,vec3(.98,.97,.9)*(1.15-.35*texture2D(nz,v.xy*9.).r),mn*cl);c+=vec3(.35,.45,.62)*pow(s,60.)*.22*cl;}
    if(v.y>.02){vec2 p=v.xz/(v.y+.18);float n=texture2D(nz,p*.09+t*.0009).r*.65+texture2D(nz,p*.23-t*.0006).r*.35;float k=smoothstep(.5,.72,n)*smoothstep(.02,.22,v.y);c=mix(c,mix(hz,vec3(1.,.985,.96),.8*(1.-nt)*(1.-wt*.75)),k*.8);c=mix(c,hz*(.75+.5*n),wt*.8);}
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` })); sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
  hemi = new T.HemisphereLight('#dcefff', '#8a7650', 1.25); scene.add(hemi);
  sun = new T.DirectionalLight('#fff1d6', 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.35; scene.add(sun, sun.target);
}
let skyH = 9, skyN = 0;
function setSky(hour, nino) {
  skyH = hour; skyN = nino; const H = clamp(hour, 6, 18.5), a = (H - 6) / 12.5 * Math.PI, e = Math.max(0.1, Math.sin(a) * 0.95), low = 1 - ss(e, 0.12, 0.6), h = clamp(nino / 3, 0, 1), n = Math.max(1 - ss(hour, 4.9, 6.3), ss(hour, 18.2, 19.6)), w = wet.value, g = Math.max(w * 0.85, mist.value * 0.45), dusk = 1 - Math.abs(2 * n - 1);
  night.value = n; const moon = n > 0.5; if (moon) sunDir.value.set(-0.42, 0.62, 0.5).normalize(); else sunDir.value.set(Math.cos(a) * 0.9, e, 0.62).normalize();
  sunCol.value.set('#fff3df').lerp(C('#ffa257'), low * 0.9); if (moon) sunCol.value.set('#a9c1ea'); sun.color.copy(sunCol.value); sun.intensity = (moon ? 1.15 * (2 * n - 1) : lerp(3.1, 2.4, low) * (1 - 2 * n)) * (1 - g * 0.78); sunCol.value.multiplyScalar((moon ? 0.35 * (2 * n - 1) : 1 - 1.4 * n) * (1 - g));
  horizon.value.set('#cde4e6').lerp(C('#f5bf8b'), low * 0.85).lerp(C('#e6cf9f'), h * 0.6 * (1 - low * 0.5)).lerp(C('#a9b4b6'), g).lerp(C('#c9674e'), dusk * 0.6 * (1 - g)).lerp(C('#0d1626'), ss(n, 0.25, 1)); zenith.value.set('#3f93c2').lerp(C('#54749f'), low * 0.7).lerp(C('#8faeb0'), h * 0.5).lerp(C('#7d8a90'), g).lerp(C('#030813'), ss(n, 0, 0.9));
  scene.fog.color.copy(horizon.value); hemi.color.copy(zenith.value).lerp(C('#fff'), 0.6 * (1 - n)).lerp(C('#4d6da6'), n * 0.8); hemi.intensity = lerp(lerp(1.35, 1.05, low), 0.85, n) * (1 - g * 0.15); scene.environmentIntensity = lerp(0.45, 0.12, n); renderer.toneMappingExposure = lerp(0.95, 1.3, n); dry.value = h * (1 - w * 0.6); shR = 0;
}
function setWeather(r_, m_) { wet.value = r_; mist.value = m_; setSky(skyH, skyN); }
let shR = 0; const shC = new V3(); // the shadow area follows the place you look at
function aimSun() {
  const r = clamp(cam.dist * 0.62, 55, 420), t = controls.target; if (shR && Math.abs(r / shR - 1) < 0.25 && t.distanceTo(shC) < shR * 0.22) return; shR = r; shC.copy(t); const c = sun.shadow.camera; c.left = c.bottom = -r * 1.25; c.right = c.top = r * 1.25; c.near = 1; c.far = r * 6 + 260; c.updateProjectionMatrix(); sun.target.position.copy(t); sun.target.updateMatrixWorld(); sun.position.copy(sunDir.value).multiplyScalar(r * 3 + 130).add(t); sun.shadow.normalBias = 0.1 + r * 0.0022; shadowDirty = Math.max(shadowDirty, 1);
}

/* ---------- weather on concrete and steel: stains, dust near the ground, small bumps ---------- */
function weather(m, k) {
  m.onBeforeCompile = s => { s.uniforms.nz = { value: noiseTex }; s.uniforms.nt = night; s.vertexShader = 'varying vec3 wq,wn_;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
    #ifdef USE_INSTANCING
    mat4 wm_=modelMatrix*instanceMatrix;
    #else
    mat4 wm_=modelMatrix;
    #endif
    wq=(wm_*vec4(transformed,1.)).xyz;wn_=mat3(wm_)*objectNormal;`);
    s.fragmentShader = 'varying vec3 wq,wn_;uniform sampler2D nz;uniform float nt;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    vec3 an=normalize(wn_);vec2 wu=abs(an.y)>.6?wq.xz:abs(an.x)>abs(an.z)?wq.zy:wq.xy;float side=1.-abs(an.y);
    vec3 g1=texture2D(nz,wu*.031).rgb,g2=texture2D(nz,wu*.21).rgb;float st=texture2D(nz,vec2(wu.x*.33,wu.y*.022)).g; // long stains that run down the walls
    float gr=(g1.r-.5)*.34+(g2.g-.5)*.30-side*smoothstep(.52,.78,st)*.30;diffuseColor.rgb*=1.+gr*${k.toFixed(2)};diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.05,.93,.76),g1.g*.4*${k.toFixed(2)});`)
    .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
    #ifdef USE_COLOR
    if(nt>.02){vec3 vc=vColor.rgb;float w_=step(vc.r*1.55,vc.b)*step(vc.r,vc.g)*step(vc.g,vc.b)*step(vc.b,vc.g*1.6)*step(vc.b,.2)*step(.004,vc.b)*step(.6,side);vec3 rm=floor(wq/vec3(3.2,1.5,3.2)+.01);float h_=fract(sin(dot(rm,vec3(12.99,78.23,37.72)))*43758.5);totalEmissiveRadiance+=mix(vec3(1.,.6,.25),vec3(.85,.9,1.),step(.8,h_))*w_*step(.3,h_)*(.5+h_)*nt*.95;}
    #endif`)
    .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+(g2.r-.5)*.35,.12,1.);`)
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n{vec3 b=vec3(dFdx(g2.g+g1.r),dFdy(g2.g+g1.r),0.);normal=normalize(normal-b*.35*${k.toFixed(2)});}`); }; return m;
}
/* ---------- plants: each one is a picture taken from four heights, always turned to the camera. Two triangles for a whole tree. ---------- */
const fieldHP = { value: new Float32Array(14).fill(1) };
function flora(set, n, o = {}) {
  const P = window.PLANTS[set], cols = set === 'T' ? 4 : 8, rows = Math.ceil(P.length * 4 / cols), kd = Array.from({ length: 12 }, (_, i) => new T.Vector2(...(P[i] || [1, 1]))), g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setAttribute('normal', new T.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
  const ip = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4), ia = new T.InstancedBufferAttribute(new Float32Array(n * 4), 4); g.setAttribute('ip', ip); g.setAttribute('ia', ia); g.instanceCount = 0;
  const vert = (s, sh) => { Object.assign(s.uniforms, { t: time, dry, kd: { value: kd }, gw: fieldHP, tA: { value: PIX[set + 'a'] }, tN: { value: PIX[set + 'n'] }, nz: { value: noiseTex } });
    s.vertexShader = `attribute vec4 ip,ia;uniform vec2 kd[12];uniform float t,gw[14];varying vec2 fu;varying vec3 fT,fB,fF,fw;varying float fh,ft;\n` + s.vertexShader.replace('#include <begin_vertex>', `
      int k_=int(ia.x+.5);float hp_=gw[int(ia.w+.5)],gro=ia.w>.5?mix(.42,1.08,smoothstep(0.,.9,hp_)):1.,R_=kd[k_].x*ip.w*gro,hc=kd[k_].y*ip.w*gro;vec3 C_=ip.xyz+vec3(0.,hc,0.);
      vec3 F_=${sh ? 'normalize(vec3(viewMatrix[0][2],viewMatrix[1][2],viewMatrix[2][2]))' : 'normalize(cameraPosition-C_)'};float e_=asin(clamp(F_.y,-1.,1.))+(ia.y-.5)*.14;float fr_=e_<.28?0.:e_<.74?1.:e_<1.2?2.:3.;
      vec3 X_=normalize(cross(vec3(0.,1.,0.),F_)),Y_=cross(F_,X_);float of=max(0.,R_*sqrt(max(0.,1.-F_.y*F_.y))-hc*max(0.,F_.y));
      float sw=sin(t*1.3+ip.x*.31+ip.z*.23)*.022*(position.y+1.)*(1.-F_.y*.6);vec3 transformed=C_+X_*(position.x+sw)*R_+Y_*position.y*R_+F_*of*${sh ? '.2' : '1.'};
      float q_=float(k_)*4.+fr_;vec2 pu=position.xy*.5+.5;if(ia.y>.5)pu.x=1.-pu.x;pu=mix(vec2(.006),vec2(.994),pu);fu=vec2((mod(q_,${cols}.)+pu.x)/${cols}.,1.-(floor(q_/${cols}.)+1.-pu.y)/${rows}.);
      float fl=ia.y>.5?-1.:1.;fT=(viewMatrix*vec4(X_*fl,0.)).xyz;fB=(viewMatrix*vec4(Y_,0.)).xyz;fF=(viewMatrix*vec4(F_,0.)).xyz;fw=C_;fh=ia.w>.5?hp_:2.;ft=ia.z;`); };
  const m = new T.MeshLambertMaterial({ color: '#fff', alphaTest: 0.42 }); m.alphaToCoverage = true; m.customProgramCacheKey = () => 'flora' + set; m.onBeforeCompile = s => { vert(s, false);
    s.fragmentShader = `uniform sampler2D tA,tN,nz;uniform float t,dry;varying vec2 fu;varying vec3 fT,fB,fF,fw;varying float fh,ft;\n` + s.fragmentShader.replace('#include <color_fragment>', `
      vec4 px=texture2D(tA,fu);vec2 fz=fwidth(fu)*vec2(${set === 'T' ? '2048.,2048.' : '2048.,1536.'});float lod=max(0.,.5*log2(max(dot(fz,fz)*.5,1.)));diffuseColor=vec4(px.rgb*ft,px.a*(1.+lod*.28));
      float gn=smoothstep(-.01,.06,px.g-px.r*.96),ill=fh<1.5?1.-smoothstep(.12,.68,fh):dry*.42*(.5+ft*.5);float lu=dot(px.rgb,vec3(.3,.6,.1));diffuseColor.rgb=mix(diffuseColor.rgb,lu*vec3(1.75,1.2,.52)*ft,ill*gn*.9);`)
      .replace('#include <normal_fragment_begin>', 'vec3 tn_=texture2D(tN,fu).xyz*2.-1.;vec3 normal=normalize(fT*tn_.x+fB*tn_.y+fF*max(tn_.z,.05));vec3 nonPerturbedNormal=normal;float faceDirection=1.;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${CLOUD('fw.xz')}reflectedLight.directDiffuse*=cs_;reflectedLight.indirectDiffuse*=1.12;`); };
  const d = new T.MeshDepthMaterial({ alphaTest: 0.5 }); d.onBeforeCompile = s => { vert(s, true); s.fragmentShader = 'uniform sampler2D tA;varying vec2 fu;\n' + s.fragmentShader.replace('#include <map_fragment>', 'diffuseColor.a=texture2D(tA,fu).a;'); }; d.customProgramCacheKey = () => 'florad' + set;
  const o3 = new T.Mesh(g, m); o3.customDepthMaterial = d; o3.frustumCulled = false; o3.castShadow = o.shadow !== false; o3.receiveShadow = false; (o.parent || scene).add(o3);
  let c = 0; return { mesh: o3, n, reset() { c = 0; }, add(x, y, z, s, k, tint = 1, f = 0) { if (c >= n) return; ip.array.set([x, y, z, s], c * 4); ia.array.set([k, hash(x * 0.37, z * 0.71), tint, f], c * 4); c++; }, done() { g.instanceCount = c; ip.needsUpdate = ia.needsUpdate = true; o3.visible = c > 0; }, get count() { return c; } };
}
/* ---------- fields: twelve of them, nine kinds of crop ---------- */
const CROP = { paddy: ['Paddy', 0, 1.0, 1.95], turmeric: ['Turmeric', 1, 1.3, 2.1], banana: ['Banana', 2, 1.3, 3.5], cane: ['Sugarcane', 3, 1.25, 2.1], maize: ['Maize', 4, 1.25, 2.1], cotton: ['Cotton', 5, 1.35, 2.35], nut: ['Groundnut', 6, 1.25, 2.4], flower: ['Marigold', 7, 1.4, 2.4], coco: ['Coconut', -1, 0.82, 6.4] };
const FW = 44, FD = 34, fieldU = [], fieldWet = [], FIELDS = G.fields.map(([x, z], i) => { const k = ['paddy', 'turmeric', 'cane', 'banana', 'paddy', 'coco', 'maize', 'cotton', 'nut', 'flower', 'turmeric', 'banana'][i]; return { x, z, k, n: CROP[k][0] + (['turmeric', 'paddy', 'banana'].includes(k) ? (i < 4 ? ' 1' : ' 2') : '') }; }); let fieldG;
function addFields() {
  fieldG = new T.Group(); scene.add(fieldG); const y0 = FLT.g, crops = flora('P', 5200, { parent: fieldG }), palms = flora('T', 90, { parent: fieldG }), kit = new Kit(); kit.ao = false;
  FIELDS.forEach((f, i) => {
    const [, kind, sc, st] = CROP[f.k], u = { value: 0.35 }, wet = { value: 0 }; fieldU.push(u); fieldWet.push(wet);
    const m = new T.MeshStandardMaterial({ color: '#fff', roughness: 1 }); m.onBeforeCompile = s => { Object.assign(s.uniforms, { hp: u, wet, dT: { value: PIX.dirt }, nz: { value: noiseTex }, t: time }); s.vertexShader = 'varying vec3 fp;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nfp=(modelMatrix*vec4(transformed,1.)).xyz;'); s.fragmentShader = `varying vec3 fp;uniform float hp,wet,t;uniform sampler2D dT,nz;float fur;\n` + s.fragmentShader.replace('#include <color_fragment>', `
      vec3 so=texture2D(dT,fp.xz*.16).rgb*.6+texture2D(dT,fp.zx*.53).rgb*.4;fur=.5+.5*sin(fp.z*${(6.2832 / st).toFixed(3)});float n_=texture2D(nz,fp.xz*.05).r;vec3 b_=so*vec3(1.75,1.35,1.15)*(.62+.5*fur);b_=mix(b_,b_*vec3(.42,.40,.42),clamp(wet*1.1-fur*.35,0.,1.));float ds=length(cameraPosition-fp);b_=mix(b_,mix(vec3(.30,.27,.10),vec3(.10,.24,.045),smoothstep(.25,.8,hp))*(.7+.5*n_),smoothstep(420.,1000.,ds)*.85);diffuseColor.rgb=b_;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(1.,.14,smoothstep(.35,.9,wet*1.15-fur*.6));'); }; m.customProgramCacheKey = () => 'field' + st;
    const o = new T.Mesh(new T.PlaneGeometry(FW, FD).rotateX(-Math.PI / 2), m); o.position.set(f.x, y0 + 0.12, f.z); o.receiveShadow = true; fieldG.add(o);
    for (const s of [-1, 1]) { kit.box('#6f6a38', f.x, y0 - 0.5, f.z + s * (FD / 2 + 0.7), FW + 2.8, 0.78, 1.3); kit.box('#746c3c', f.x + s * (FW / 2 + 0.6), y0 - 0.5, f.z, 1.3, 0.78, FD + 2); }
    for (let z = -FD / 2 + st * 0.5; z < FD / 2; z += st) for (let x = -FW / 2 + st * 0.5; x < FW / 2; x += st) (kind < 0 ? palms : crops).add(f.x + x + (rnd() - 0.5) * st * 0.3, y0 + 0.1, f.z + z + (rnd() - 0.5) * st * 0.18, sc * (0.88 + rnd() * 0.24), kind < 0 ? 2 : kind, 0.86 + rnd() * 0.28, i + 1);
    if (kind < 0) for (let z = -FD / 2 + 2; z < FD / 2; z += 3) for (let x = -FW / 2 + 2; x < FW / 2; x += 3) crops.add(f.x + x + rnd(), y0 + 0.1, f.z + z + rnd(), 0.9, 9, 0.9, i + 1);
  }); crops.done(); palms.done(); const b = kit.build(); fieldG.add(b);
}
/* ---------- village lakes ---------- */
const VLAKE = G.lakes.map(([x, z, r]) => ({ x, z, r, lv: 0, to: 0, amt: 0, amtT: 0, col: C('#7a2a5a') }));
function setLake(i, lv, amt, col) { const l = VLAKE[i]; l.to = lv; l.amtT = amt; if (col) l.col.copy(col); }
function addLakes() { for (const l of VLAKE) { const m = l.mesh = new T.Mesh(new T.PlaneGeometry(l.r * 2.7, l.r * 2.7).rotateX(-Math.PI / 2), waterMat({ deep: '#174b50', shallow: '#5f9382', far: 1500 })); m.position.set(l.x, 0, l.z); m.renderOrder = 1; scene.add(m); } }
function runLakes(dt) { for (const l of VLAKE) { l.lv += (l.to - l.lv) * Math.min(1, dt * 0.9); l.amt += (l.amtT - l.amt) * Math.min(1, dt * 0.7); l.mesh.position.y = lerp(FLT.g - 3.7, FLT.g - 0.62, l.lv); l.mesh.visible = l.lv > 0.01; const u = l.mesh.material.uniforms; u.amt.value = l.amt; u.dirt.value.copy(l.col); } }
/* Trees, palms, bushes and grass appear around the place you look at, wherever that is on the map. */
const scat = {}; let scX = 1e9, scZ = 1e9, scR = 0, scT = 0; const blocked = [];
function addScatter(low) { scat.T = flora('T', low ? 2600 : 6500); scat.P = flora('P', low ? 2600 : 7000, { shadow: false }); scat.B = flora('P', low ? 900 : 2400); addLakes(); }
function scatter() {
  const t = controls.target, R = roam ? roam.scat : cam.dist < 1250 ? clamp(cam.dist * 1.2, 90, 760) : 0; if (Math.hypot(t.x - scX, t.z - scZ) < (roam && cam.dist < 260 ? 15 : scR * 0.14) && Math.abs(R - scR) < scR * 0.18 && (R > 0) === (scR > 0) && !scT) return; scX = t.x; scZ = t.z; scR = R; scT = 0; const { T: A, P: P_, B } = scat; A.reset(); P_.reset(); B.reset();
  const near = blocked.filter(([x, z, w, d]) => Math.abs(x - t.x) < R + w && Math.abs(z - t.z) < R + d), free = (x, z) => { for (const [cx, cz, w, d] of near) if (Math.abs(x - cx) < w && Math.abs(z - cz) < d) return false; return true; };
  if (R) { const S = R < 330 ? 7 : R < 560 ? 9.5 : 12.5, i0 = Math.floor((t.x - R) / S), i1 = Math.ceil((t.x + R) / S), j0 = Math.floor((t.z - R) / S), j1 = Math.ceil((t.z + R) / S), big = S / 7;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const h1 = hash(i, j), h2 = hash(i + 91.7, j - 33.1), x = (i + h1) * S, z = (j + h2) * S, d = Math.hypot(x - t.x, z - t.z); if (d > R || Math.abs(x) > 1910) continue; const o = cell(x, z); if (maskA[o] > 10 || watA[o] > 6) continue; const h3 = hash(i * 1.7, j * 2.3 + 5), y = height(x, z); if (y < 0.5) continue; const oh = cellH(x, z), bank = bankA[oh], res = resA[oh]; if (res || !free(x, z)) continue; const e = (0.35 + 0.65 * ss(R - d, 0, R * 0.12)), tr = treeA[o] / 15;
      if (h3 < tr * 0.75 + (Math.abs(x + 835) < 230 && Math.abs(z - 86) < 220 ? 0.2 : 0.06) && builtA[o] < 9 && bank < 200) A.add(x, y - 0.12, z, (h1 > 0.45 ? 0.088 : 0.1) * (0.75 + h2 * 0.75) * e, h1 > 0.45 ? 0 : 1, 0.82 + h2 * 0.36);
      else if (h3 > 0.93 - (bank > 40 ? 0.3 : 0) - (cropA[o] > 8 ? 0.02 : 0)) A.add(x, y - 0.12, z, (h2 > 0.62 ? 0.72 : 0.8) * (0.8 + h1 * 0.4) * e, h2 > 0.62 && bank < 40 ? 3 : 2, 0.85 + h1 * 0.3);
      else if (h3 > 0.72) B.add(x, y - 0.05, z, 0.055 * (0.6 + h2 * 0.9) * e, h1 > 0.72 ? 11 : 10, 0.8 + h2 * 0.4); }
    if (cam.dist < 260) { const Q = roam ? 62 : clamp(cam.dist * 0.95, 40, 130), s = Q < 63 ? 1.7 : 2.6; for (let j = Math.floor((t.z - Q) / s); j * s < t.z + Q; j++) for (let i = Math.floor((t.x - Q) / s); i * s < t.x + Q; i++) { const h1 = hash(i, j), x = (i + h1) * s, z = (j + hash(j, i + 4)) * s, d = Math.hypot(x - t.x, z - t.z), o = cell(x, z); if (d > Q || h1 > 0.62 || maskA[o] > 60 || builtA[o] > 6 || !free(x, z)) continue; const oh = cellH(x, z), bk = bankA[oh]; if (resA[oh]) continue; const y = height(x, z), e = ss(Q - d, 0, Q * 0.2); if (bk > 60 && h1 < 0.3) { P_.add(x, y - 0.05, z, 0.95 * e * (0.7 + h1), 8, 1); continue; } P_.add(x, y - 0.03, z, (0.45 + h1) * e, h1 > 0.5 && !(i % 3) ? 6 : 9, 0.75 + h1 * 0.5); } } }
  A.done(); P_.done(); B.done(); shadowDirty = Math.max(shadowDirty, 1);
}

/* ---------- pipes: clear pipe, water colour and direction visible ---------- */
function pipePath(a, b, lane) {
  const up = 5.2 + (lane % 7) * 0.85, X = lane % 2 ? [a.x, b.z] : [b.x, a.z], P = [a.clone()], add = (x, z) => P.push(new V3(x, Math.max(height(x, z), Math.min(a.y, b.y) - 3, 0) + up, z)), seg = (x0, z0, x1, z1) => { const n = Math.max(1, Math.round(Math.hypot(x1 - x0, z1 - z0) / 26)); for (let i = 1; i <= n; i++) add(lerp(x0, x1, i / n), lerp(z0, z1, i / n)); };
  add(a.x, a.z); const mx = Math.abs(a.x - b.x) > 1, mz = Math.abs(a.z - b.z) > 1; if (mx && mz) { seg(a.x, a.z, ...X); seg(...X, b.x, b.z); } else seg(a.x, a.z, b.x, b.z); P.push(b.clone());
  const c = new T.CurvePath(); let p = P[0]; for (let i = 1; i < P.length - 1; i++) { const d1 = P[i].clone().sub(P[i - 1]), d2 = P[i + 1].clone().sub(P[i]), q = Math.min(1.1, d1.length() / 2.1, d2.length() / 2.1); const s = P[i].clone().addScaledVector(d1.normalize(), -q), e = P[i].clone().addScaledVector(d2.normalize(), q); c.add(new T.LineCurve3(p, s)); c.add(new T.QuadraticBezierCurve3(s, P[i], e)); p = e; } c.add(new T.LineCurve3(p, P[P.length - 1])); return c;
}
function makePipe(a, b, lane, small, straight) {
  let path; if (straight) { path = new T.CurvePath(); path.add(new T.LineCurve3(a, b)); } else path = pipePath(a, b, lane);
  const G = new T.Group(), L = path.getLength(), R = small ? 0.36 : 0.55;
  const mat = new T.ShaderMaterial({ transparent: true, uniforms: { t: time, c: { value: C('#4fb3b8') }, f: { value: 0 }, L: { value: L }, show: { value: 0 }, sun: sunDir, hz: horizon },
    vertexShader: `varying vec2 u;varying vec3 n,v;void main(){u=uv;vec4 p=modelMatrix*vec4(position,1.);n=normalize(mat3(modelMatrix)*normal);v=normalize(cameraPosition-p.xyz);gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader: `uniform float t,f,L,show;uniform vec3 c,sun,hz;varying vec2 u;varying vec3 n,v;void main(){if(u.x>show)discard;float s=u.x*L;float w=fract(s*.22-t*(.35+f*.5)+abs(fract(u.y+.25)-.5)*.6);float on=step(.01,f);float band=smoothstep(.0,.25,w)*smoothstep(.75,.45,w);
    float l=.5+.5*max(dot(n,sun),0.)+.12*n.y;float fr=pow(1.-max(dot(n,v),0.),2.5);vec3 e=mix(vec3(.62,.68,.68),c*(.8+.75*band),.18+.82*on);e*=l;e=mix(e,hz,fr*.55);vec3 h=normalize(sun+v);e+=pow(max(dot(n,h),0.),70.)*.8;gl_FragColor=vec4(e,.97);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` });
  const tube = new T.Mesh(new T.TubeGeometry(path, Math.min(420, Math.ceil(L * 1.6)), R, 10), mat); tube.castShadow = true; G.add(tube);
  const k = new Kit(), up = new V3(0, 0, 1), n = Math.max(2, Math.round(L / 7)); for (let i = 0; i <= n; i++) { const s = i / n, p = path.getPointAt(s), t = path.getTangentAt(s), g = new T.CylinderGeometry(R + 0.2, R + 0.2, 0.32, 12); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V3(0, 1, 0), t)); k.add(g, '#5d6b6d', p.x, p.y, p.z, 0, 0, 0, true); const gy = height(p.x, p.z); if (i % 2 && Math.abs(t.y) < 0.2) { k.box('#8e9694', p.x, gy - 0.6, p.z, 0.4, p.y - gy + 0.5, 0.4); } }
  const m = path.getPointAt(0.5), wheel = new T.Group(); if (!straight) k.cyl('#5d6b6d', m.x, m.y, m.z, 0.16, 1.5, 0.16, 8, true); const w = new T.Mesh(new T.TorusGeometry(0.85, 0.13, 8, 20).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: '#c8372d', roughness: 0.4 })); const sp = new T.Mesh(new T.BoxGeometry(1.6, 0.12, 0.14), w.material), s2 = sp.clone(); s2.rotation.y = Math.PI / 2; wheel.add(w, sp, s2); wheel.position.set(m.x, m.y + 1.5, m.z); G.add(k.build()); if (!straight) G.add(wheel);
  scene.add(G); return { G, mat, path, wheel, mid: m, L, tube };
}


/* ---------- camera: works like a map. Zoom goes to the place under the cursor. ---------- */
const cam = { x: 0, z: 0, dist: 2300, yaw: 0, pitch: 1.1 }, want = { ...cam }, controls = { target: new V3() }, LIM = { min: 9, max: 3300 }; let flying = null, tgtY = 0, lift = 3;
const ray = new T.Raycaster(), vv = new T.Vector2();
function toRay(x, y) { vv.set(x / innerWidth * 2 - 1, -(y / innerHeight) * 2 + 1); ray.setFromCamera(vv, camera); return ray.ray; }
function ground(x, y) { const r = toRay(x, y), o = r.origin, d = r.direction; if (d.y > -0.004) return null; let t = Math.max(0, (o.y - 110) / -d.y), last = t; const f = k => o.y + d.y * k - Math.max(0, height(o.x + d.x * k, o.z + d.z * k)); for (let i = 0; i < 260; i++) { const h = f(t); if (h < 0.05) break; last = t; t += Math.max(0.6, h * 0.45); if (t > 9000) return null; } for (let i = 0; i < 12; i++) { const m = (last + t) / 2; f(m) < 0 ? t = m : last = m; } return new V3(o.x + d.x * t, o.y + d.y * t, o.z + d.z * t); }
const autoPitch = d => lerp(0.46, 1.16, ss(Math.log(d), Math.log(60), Math.log(1700)));
const fix = s => { s.dist = clamp(s.dist, LIM.min, LIM.max); s.pitch = clamp(s.pitch, 0.12, 1.5); s.x = clamp(s.x, -1880, 1900); s.z = clamp(s.z, -1040, 1150); };
function stop() { if (flying) { flying.kill(); flying = null; } }
function zoomAt(x, y, f) { stop(); const p = ground(x, y), d0 = want.dist; want.dist = clamp(d0 * f, LIM.min, LIM.max); const k = want.dist / d0; if (p) { want.x = p.x + (want.x - p.x) * k; want.z = p.z + (want.z - p.z) * k; } want.pitch += (autoPitch(want.dist) - want.pitch) * clamp(Math.abs(Math.log(k)) * 0.75, 0, 0.6); fix(want); }
const lvl = new T.Plane(new V3(0, 1, 0), 0);
function pan(x0, y0, x1, y1) { stop(); lvl.constant = -controls.target.y; const a = toRay(x0, y0).intersectPlane(lvl, new V3()), b = toRay(x1, y1).intersectPlane(lvl, new V3()); if (!a || !b) return; const l = Math.min(1, cam.dist * 1.5 / Math.max(1e-6, a.distanceTo(b))); want.x += (a.x - b.x) * l; want.z += (a.z - b.z) * l; fix(want); cam.x += (want.x - cam.x) * 0.9; cam.z += (want.z - cam.z) * 0.9; place(0); camera.updateMatrixWorld(); }
function turn(dx, dy) { stop(); want.yaw -= dx * 0.0052; want.pitch += dy * 0.0042; fix(want); }
/* Turn around a place on the ground, so that place stays under the finger. */
function swing(p, dx, dy) { stop(); const y0 = want.yaw, q0 = want.pitch; want.yaw -= dx * 0.0062; want.pitch += dy * 0.0046; fix(want); if (!p) return; const a = want.yaw - y0, c = Math.cos(a), s = Math.sin(a), x = want.x - p.x, z = want.z - p.z; want.x = p.x + x * c + z * s; want.z = p.z - x * s + z * c; fix(want); }
const grip = { on: false, moved: 0, t: 0, p: null, x: 0, y: 0, auto: 0 }; // double tap and hold
function runGrip(dt) { if (!grip.on || grip.moved > 6 || performance.now() - grip.t < 420) { grip.auto = 0; return; } grip.auto = Math.min(1, grip.auto + dt * 1.2); swing(grip.p, -dt * 62 * grip.auto, 0); }
function control(el) {
  const P = new Map(); let mid = null, tap = [0, 0, 0], d0 = [0, 0, 0]; el.addEventListener('contextmenu', e => e.preventDefault()); el.style.touchAction = 'none';
  el.addEventListener('pointerdown', e => { P.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button || (e.shiftKey ? 2 : 0) }); try { el.setPointerCapture(e.pointerId); } catch (_) {} mid = null; const n = e.timeStamp; d0 = [e.clientX, e.clientY, n]; grip.on = false; if (roam) { roam.held && roam.held(true); return; }
    if (P.size === 1 && !e.button && !e.shiftKey && n - tap[2] < 450 && Math.hypot(e.clientX - tap[0], e.clientY - tap[1]) < 32) { stop(); const g = ground(e.clientX, e.clientY); Object.assign(grip, { on: true, moved: 0, t: n, auto: 0, x: e.clientX, y: e.clientY, p: g && Math.hypot(g.x - cam.x, g.z - cam.z) < cam.dist * 1.3 ? g : null }); grip.show && grip.show(true); } });
  el.addEventListener('pointermove', e => { const p = P.get(e.pointerId); if (!p) return; const ox = p.x, oy = p.y; p.x = e.clientX; p.y = e.clientY; if (roam) { if (P.size === 1) roam.look(p.x - ox, p.y - oy); else { const [a, b] = [...P.values()], d = Math.hypot(a.x - b.x, a.y - b.y); if (mid) roam.zoom(mid.d / Math.max(20, d)); mid = { d }; } return; } if (P.size === 1) { if (grip.on) { grip.moved += Math.hypot(p.x - ox, p.y - oy); swing(grip.p, p.x - ox, p.y - oy); } else p.b ? turn(p.x - ox, p.y - oy) : pan(ox, oy, p.x, p.y); return; } const [a, b] = [...P.values()], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; if (mid) { zoomAt(m.x, m.y, mid.d / Math.max(20, m.d)); pan(mid.x, mid.y, m.x, m.y); let q = m.a - mid.a; if (q > Math.PI) q -= 6.2832; if (q < -Math.PI) q += 6.2832; want.yaw += q; } mid = m; });
  const up = e => { P.delete(e.pointerId); mid = null; if (roam && !P.size && roam.held) roam.held(false); const n = e.timeStamp; tap = !grip.on && e.type === 'pointerup' && !e.button && n - d0[2] < 400 && Math.hypot(e.clientX - d0[0], e.clientY - d0[1]) < 8 ? [e.clientX, e.clientY, n] : [0, 0, 0]; if (grip.on) { grip.on = false; grip.was = grip.moved > 6 || n - grip.t > 420; grip.show && grip.show(false); } else grip.was = false; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { e.preventDefault(); if (roam) return roam.zoom(Math.exp(clamp(e.deltaY, -240, 240) * 0.0012)); zoomAt(e.clientX, e.clientY, Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0016)); }, { passive: false });
}
const haze = () => 0.85 / (cam.dist * 1.55 + 1000) * (1 + mist.value * 3.6 + wet.value * 1.5);
let roam = null; // a camera that is not tied to the map: walk, drone, truck, boat
function place(dt) {
  if (roam) { const f = roam, c = Math.cos(f.pitch), fx = -Math.sin(f.yaw), fz = -Math.cos(f.yaw), k = Math.min(60, 26 + Math.max(0, f.p.y - height(f.p.x, f.p.z)) * 0.7); Object.assign(cam, { x: f.p.x + fx * k, z: f.p.z + fz * k, dist: f.dist, yaw: f.yaw, pitch: clamp(f.pitch, 0.12, 1.5) }); Object.assign(want, cam); tgtY = Math.max(0, height(cam.x, cam.z)); controls.target.set(cam.x, tgtY, cam.z); camera.position.copy(f.p); camera.lookAt(f.p.x + fx * c, f.p.y - Math.sin(f.pitch), f.p.z + fz * c); if (camera.near !== f.near || camera.far !== 6000) { camera.near = f.near; camera.far = 6000; camera.updateProjectionMatrix(); } fogD.value = scene.fog.density = haze(); sky.position.copy(camera.position); sky.scale.setScalar(4800); return; }
  if (dt) { const e = 1 - Math.exp(-dt * 11); for (const k in cam) cam[k] += (want[k] - cam[k]) * e; } const ty = Math.max(0, height(cam.x, cam.z)) + lift * clamp(cam.dist / 60, 0.3, 1); tgtY += (ty - tgtY) * (dt ? 1 - Math.exp(-dt * 7) : 0); controls.target.set(cam.x, tgtY, cam.z);
  const c = Math.cos(cam.pitch) * cam.dist; camera.position.set(cam.x + Math.sin(cam.yaw) * c, tgtY + Math.sin(cam.pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * c); const g = Math.max(height(camera.position.x, camera.position.z), 0) + 1.4 + cam.dist * 0.02; if (camera.position.y < g) camera.position.y = g; camera.lookAt(controls.target);
  const n = clamp(cam.dist * 0.05, 0.4, 60), f = cam.dist * 3 + 5200; if (Math.abs(camera.near - n) > n * 0.05 || Math.abs(camera.far - f) > 50) { camera.near = n; camera.far = f; camera.updateProjectionMatrix(); } fogD.value = scene.fog.density = haze(); sky.position.copy(camera.position); sky.scale.setScalar(f * 0.8);
}
/* Fly to a state. Long trips rise first, so you see the map go by. */
function go(o, s = 1.8, done) {
  stop(); const a = { ...cam }, b = { ...want, ...o }; fix(b); let dy = (b.yaw - a.yaw) % 6.28318; if (dy > Math.PI) dy -= 6.28318; if (dy < -Math.PI) dy += 6.28318; const L = Math.hypot(b.x - a.x, b.z - a.z), hop = Math.max(0, Math.log(clamp(L * 0.75, 1, 1600) / Math.max(a.dist, b.dist))), q = { t: 0 };
  flying = gsap.to(q, { t: 1, duration: s + hop * 0.9 + Math.min(1.2, L / 900), ease: 'power2.inOut', onUpdate() { const t = q.t, m = hop > 0 ? ss(t, 0.12, 0.88) : t, up = Math.sin(Math.PI * t) ** 1.5 * hop; cam.x = lerp(a.x, b.x, m); cam.z = lerp(a.z, b.z, m); cam.dist = Math.exp(lerp(Math.log(a.dist), Math.log(b.dist), t) + up); cam.yaw = a.yaw + dy * t; cam.pitch = lerp(a.pitch, b.pitch, t) + Math.min(up, 0.6) * 0.45 * (1.2 - b.pitch); Object.assign(want, cam); }, onComplete() { flying = null; done && done(); } });
}
function fly(pos, tgt, s) { const dx = pos[0] - tgt[0], dy = pos[1] - tgt[1], dz = pos[2] - tgt[2], d = Math.hypot(dx, dy, dz) * (innerWidth < 700 ? 1.3 : 1); go({ x: tgt[0], z: tgt[2], dist: d, yaw: Math.atan2(dx, dz), pitch: Math.asin(clamp(dy / Math.hypot(dx, dy, dz), 0.1, 0.99)) }, s); }

/* ---------- start and frame ---------- */
let quality = 1, avg = 16, slow = 0, fast = 0;
async function init(canvas, low) {
  await unpack(); setupRivers();
  renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' }); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.localClippingEnabled = true; renderer.toneMappingExposure = 0.95; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  scene = new T.Scene(); scene.fog = new T.FogExp2('#cfe3e2', 0.0008); camera = new T.PerspectiveCamera(38, 1, 1, 9000);
  makeTextures(); if (low) detail = 1.15;
  await pictures(low); Object.assign(MAT, { std: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }), metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 }), glass: new T.MeshPhysicalMaterial({ color: '#e4f4f3', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, depthWrite: false }) });
  weather(MAT.std, 1); weather(MAT.metal, 0.6); addSky(); addLand(); addWater(); blocked.push([SIP.x, SIP.z, 97, 57], [DUMP.x, DUMP.z, 72, 52], [(FLT.x0 + FLT.x1) / 2, FLT.z, 112, 37], ...FIELDS.map(f => [f.x, f.z, 26, 21]), ...G.lakes.map(l => [l[0], l[1], l[2] * 1.12, l[2] * 1.12])); addFields(); addScatter(low); control(canvas);
  const pm = new T.PMREMGenerator(renderer), es = new T.Scene(), sk = sky.clone(); sk.material = sky.material; sk.scale.setScalar(500); es.add(sk); setSky(9, 0); scene.environment = pm.fromScene(es, 0, 1, 900).texture; scene.environmentIntensity = 0.45; pm.dispose();
  quality = low ? 0.6 : 1; resize(); return { scene, camera, controls, renderer };
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5) * quality); renderer.setSize(w, h, false); aspect(); }
function aspect() { const w = innerWidth, h = innerHeight; camera.aspect = w / h; camera.fov = roam ? Math.min(88, roam.fov * (w < h ? 1.25 : 1)) : w < h ? 55 : 38; camera.updateProjectionMatrix(); }
const draw = () => { if (post) post(); else renderer.render(scene, camera); }; let post = null;
const hooks = [];
function frame(dt, real) {
  time.value += dt; runGrip(dt); place(Math.max(dt, real ? Math.min(real / 1000, 0.1) : dt)); camera.updateMatrixWorld(); runWater(dt); runLakes(dt); for (const h of hooks) h(dt, time.value); fieldG.visible = Math.hypot(FARM.x - camera.position.x, FARM.z - camera.position.z, camera.position.y) < 1250; scatter(dt); aimSun(); choosePatches();
  if (shadowDirty > 0) { renderer.shadowMap.needsUpdate = true; shadowDirty--; } draw();
  if (real) { // lower the resolution by itself when the graphics chip is struggling, raise it again when it is not
    avg += (real - avg) * 0.05; if (avg > 40) { slow++; fast = 0; } else if (avg < 24) { fast++; slow = 0; } else slow = fast = 0;
    if (slow > 70 && (quality > 0.5 || detail > 1)) { quality = Math.max(0.5, quality - 0.15); detail = Math.max(1, detail - 0.15); slow = 0; avg = 30; resize(); draw(); } if (fast > 500 && quality < 1) { quality = Math.min(1, quality + 0.1); fast = 0; resize(); draw(); }
  }
}
return { init, frame, resize, fly, go, stop, settle() { if (flying) flying.progress(1); }, get flying() { return !!flying; }, ground, zoomAt, cam, want, setSky, height, xy, lonlat, SIP, FARM, FLT, DUMP, CUT, VLAKE, PIX, fieldHP, flora, waterMat, weather, Kit, MAT, makePipe, canvasTex, hooks, time, rnd, hash, C, V3, FIELDS, FW, FD, fieldU, fieldWet, setLake, sunDir, horizon, zenith, RIVERS, river: byId, riverAt, zoneAt, lakeAt, LAKE, LU, ribbon, blocked, ss, lerp, controls, cell, get arrays() { return { H, treeA, cropA, builtA, watA, maskA, zoneA, resA, idA, NX, NZ, HX, HZ, X0, Z0, U }; }, get noise() { return noiseTex; }, get normal() { return normalTex; }, get quality() { return quality; }, get patches() { return patchN; }, get free() { return roam; }, set free(f) { roam = f; scR = 0; scT = 1; }, get post() { return post; }, set post(f) { post = f; }, get avg() { return avg; }, aspect, setWeather, night, wet, mist, grip, swing, touchShadows(n = 3) { shadowDirty = Math.max(shadowDirty, n); }, get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; } };
})();
