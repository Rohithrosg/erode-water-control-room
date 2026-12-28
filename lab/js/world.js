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
const time = { value: 0 }, dry = { value: 0 }, sunDir = { value: new V3(0.5, 0.6, 0.6).normalize() }, horizon = { value: C('#cfe3e2') }, zenith = { value: C('#4d9cc4') }, sunCol = { value: C('#fff1d6') }, fogD = { value: 0.0008 };
let renderer, scene, camera, sun, hemi, normalTex, noiseTex, heightTex, coverTex, zoneTex, normTex, idTex, shadowDirty = 3;
const MAT = {}, G = window.GEO, U = G.u, NX = G.nx, NZ = G.nz, X0 = G.x0, Z0 = G.z0, HX = (NX + 1) >> 1, HZ = (NZ + 1) >> 1;
const xy = (lon, lat) => [(lon - 78.5) * 1092.4, (11.15 - lat) * 1106], lonlat = (x, z) => [78.5 + x / 1092.4, 11.15 - z / 1106];
const SIP = new V3(...G.sip), FARM = new V3(...G.farm);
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
  const list = [['c1', cut(c, 0, i1)], ['c2', cut(c, i1, i2), 'c1'], ['c3', cut(c, i2, i3), 'c2'], ['c4', cut(c, i3, i4), 'c3'], ['c5', cut(c, i4, L), 'c4'], ['b', R.BHA], ['n', R.NOY], ['a', R.AMA], ['k', R.KOL, 'c4'], ['ven', R.VEN, 'c5'], ['gac', R.GAC, 'c5'], ['lbp', R.LBP], ['up1', R.CUP], ['up2', R.MOY], ['up3', R.BUP], ['drn', R.DRN]];
  list.forEach(([id, p, parent], i) => { const s = [0]; for (let j = 1; j < p[0].length; j++) s.push(s[j - 1] + Math.hypot(p[0][j] - p[0][j - 1], p[1][j] - p[1][j - 1])); const r = { id, i: i + 1, x: p[0], z: p[1], y: p[2], w: p[3], s, len: s[s.length - 1], parent, start: 0, amt: 0, amtT: 0, head: 0, flow: 0.5, flowT: 0.5, col: C('#7a2a5a') }; RIVERS.push(r); byId[id] = r; });
  idA = new Uint8Array(NX * NZ); alongA = new Uint8Array(NX * NZ); maskA = new Uint8Array(NX * NZ);
  for (const r of [...RIVERS].reverse()) for (let j = 1; j < r.x.length; j++) for (let k = 0; k < 4; k++) { const t = k / 4, x = lerp(r.x[j - 1], r.x[j], t), z = lerp(r.z[j - 1], r.z[j], t), w = lerp(r.w[j - 1], r.w[j], t) / 2, al = lerp(r.s[j - 1], r.s[j], t) / r.len, q = Math.ceil((w + 3) / U), ci = Math.round((x - X0) / U), cj = Math.round((z - Z0) / U); for (let b = -q; b <= q; b++) for (let a = -q; a <= q; a++) { const i = ci + a, jj = cj + b; if (i < 0 || jj < 0 || i >= NX || jj >= NZ) continue; const d = Math.hypot(X0 + i * U - x, Z0 + jj * U - z), m = clamp((w - d) / U + 0.5, 0, 1) * 255, o = jj * NX + i; if (d < w + 3) { if (m >= maskA[o] || !idA[o]) { idA[o] = r.i; alongA[o] = al * 255; } if (m > maskA[o]) maskA[o] = m; } } }
}
const riverAt = (x, z) => { const o = cell(x, z); return maskA[o] > 90 ? RIVERS[idA[o] - 1] : null; };
const zoneAt = (x, z) => { const o = cellH(x, z) * 4; let k = -1, m = 100; for (let i = 0; i < 4; i++) if (zoneA[o + i] > m) { m = zoneA[o + i]; k = i; } return k; };
const lakeAt = (x, z) => { const k = 'MBA'[resA[cellH(x, z)] - 1]; return k && height(x, z) < LAKE[k].y ? k : null; };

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
const LAKE = { M: { y: -99 }, B: { y: -99 }, A: { y: -99 } };
const LU = { zh: { value: new T.Vector4(0.35, 0.35, 0.35, 0.35) }, zs: { value: new T.Vector4() }, lk: { value: new V3(-99, -99, -99) }, rc: { value: Array.from({ length: 17 }, () => new T.Vector4(0.1, 0.4, 0.45, 0)) }, rh: { value: new Float32Array(17) }, rf: { value: new Float32Array(17) }, seaA: { value: 0 }, fh: { value: 0.3 }, seaC: { value: C('#7a2a5a') } };
let land, patch, patchN = 0; const PMAX = 640;
function addLand() {
  const S = 24, pos = [], sk = [], idx = []; for (let j = -1; j <= S + 1; j++) for (let i = -1; i <= S + 1; i++) { pos.push(clamp(i, 0, S) / S, 0, clamp(j, 0, S) / S); sk.push(i < 0 || j < 0 || i > S || j > S ? 1 : 0); } const W = S + 3; for (let j = 0; j < W - 1; j++) for (let i = 0; i < W - 1; i++) { const p = j * W + i; idx.push(p, p + W, p + 1, p + 1, p + W, p + W + 1); }
  const g = new T.InstancedBufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new T.Float32BufferAttribute(pos.map((_, i) => i % 3 === 1 ? 1 : 0), 3)); g.setAttribute('sk', new T.Float32BufferAttribute(sk, 1)); g.setIndex(idx); patch = new T.InstancedBufferAttribute(new Float32Array(PMAX * 3), 3); patch.setUsage(T.DynamicDrawUsage); g.setAttribute('pt', patch);
  const m = MAT.land = new T.MeshLambertMaterial({ color: '#fff' });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, LU, { t: time, dry, hT: { value: heightTex }, cT: { value: coverTex }, zT: { value: zoneTex }, nT: { value: normTex }, iT: { value: idTex }, nz: { value: noiseTex }, hz: horizon, zn: zenith, org: { value: new T.Vector4(X0 - U / 2, Z0 - U / 2, 1 / (NX * U), 1 / (NZ * U)) }, sip: { value: new T.Vector4(SIP.x, SIP.z, 119, 95) }, frm: { value: new T.Vector4(FARM.x, FARM.z, 90, 72) } });
    s.vertexShader = 'attribute vec3 pt;attribute float sk;uniform sampler2D hT;uniform vec4 org;varying vec3 wp;\n' + s.vertexShader.replace('#include <begin_vertex>', 'vec3 transformed=vec3(pt.x+position.x*pt.z,0.,pt.y+position.z*pt.z);transformed.y=texture2D(hT,(transformed.xz-org.xy)*org.zw).r-sk*pt.z*.12;wp=transformed;');
    s.fragmentShader = `uniform sampler2D hT,cT,zT,nT,iT,nz;uniform vec4 org,zh,zs,sip,frm,rc[17];uniform float rh[17],rf[17],t,dry,seaA,fh;uniform vec3 lk,hz,zn,seaC;varying vec3 wp;vec3 gN;
    float h21(vec2 p){p=fract(p*vec2(123.34,345.45));p+=dot(p,p+34.345);return fract(p.x*p.y);}\n` + s.fragmentShader.replace('#include <color_fragment>', `
    vec2 w=wp.xz,uv=(w-org.xy)*org.zw;float dist=length(cameraPosition-wp);vec3 q1=texture2D(nz,w*.0031).rgb,q2=texture2D(nz,w*.021).rgb,q3=texture2D(nz,w*.13).rgb;float nr=1.-smoothstep(150.,520.,dist);
    vec4 c=texture2D(cT,uv+(q2.rb-.5)*6.*org.zw),nn=texture2D(nT,uv),zz=texture2D(zT,uv),id=texture2D(iT,uv);float H0=texture2D(hT,uv).r;
    vec2 nq=nn.xy*2.-1.;gN=normalize(vec3(nq.x,sqrt(max(.05,1.-dot(nq,nq))),nq.y));
    float fine=mix(.55,q3.g,nr);
    vec3 col=mix(${glc('#a9824f')},${glc('#c4a873')},q1.r)*(.72+.5*fine);
    float zw=clamp(dot(zz,vec4(1.)),0.,1.),hp=mix(.52-.3*dry,dot(zz,zh)/max(dot(zz,vec4(1.)),.001),zw);
    vec2 p=mat2(.966,.259,-.259,.966)*w;p+=vec2(sin(w.y*.013)*9.,sin(w.x*.011+1.)*8.);vec2 cs=vec2(17.,11.);float row=floor(p.y/cs.y);p.x+=mod(row,2.)*7.+h21(vec2(row,3.))*9.;vec2 ce=floor(p/cs),fr=fract(p/cs);float fw=max(fwidth(p.x)/cs.x,fwidth(p.y)/cs.y),pk=1.-smoothstep(.12,.55,fw),r1=h21(ce),r2=h21(ce+7.7);
    r1=mix(q2.g,r1,pk);r2=mix(q2.r,r2,pk);float g=smoothstep(r1*.45,r1*.45+.42,hp);
    vec3 lush=mix(mix(${glc('#3f8f2c')},${glc('#86b93a')},r2),${glc('#d3bf4a')},smoothstep(.86,.95,r2)*.7),bare=mix(${glc('#a57c49')},${glc('#c9ab6b')},r2);vec3 fc=mix(bare,lush,g);
    float rows=.5+.5*sin((r2>.5?p.y:p.x)*3.4);fc*=1.-.22*rows*(1.-smoothstep(.12,.5,fw*7.));vec2 ed=min(fr,1.-fr)*cs;fc=mix(fc,${glc('#8d7a4c')},(1.-smoothstep(.25,.75,min(ed.x,ed.y)))*pk*.75);fc*=.8+.36*fine;
    col=mix(col,fc,smoothstep(.12,.5,c.g)*.94);
    vec3 tc=mix(${glc('#2f5a26')},${glc('#5d8638')},q2.g*.7+fine*.3);tc=mix(tc,${glc('#8c7a3e')},dry*.38);col=mix(col,tc*(.6+.6*fine),smoothstep(.1,.55,c.r));
    vec2 bc=floor(w/3.2);float bp=1.-smoothstep(.15,.6,fwidth(w.x)/3.2),b1=h21(bc);vec3 bcx=mix(${glc('#b9a68e')},mix(${glc('#d8c8a8')},${glc('#a8695a')},step(.72,b1)),bp*.8)*(.72+.4*b1*bp+.2*fine);vec2 bf=fract(w/3.2);bcx=mix(bcx,${glc('#8a857a')},bp*(1.-step(.16,min(bf.x,bf.y)))*.8);col=mix(col,bcx,smoothstep(.22,.6,c.b));
    float sl=1.-gN.y;vec3 rock=mix(${glc('#8d7a5e')},${glc('#b39b77')},q2.g);col=mix(col,rock*(.65+.6*fine),smoothstep(.22,.5,sl)*(.35+.4*q2.r));
    col=mix(col,${glc('#c9ae7c')}*(.8+.35*fine),nn.b*.85*(1.-smoothstep(.2,.7,c.a)*.5));
    vec2 sd=abs(w-sip.xy)-sip.zw;float si=1.-smoothstep(-2.,5.,max(sd.x,sd.y)+(q2.r-.5)*7.);col=mix(col,mix(${glc('#a99c86')},${glc('#bdb09a')},q2.g)*(.72+.45*fine),si);
    vec2 fd=abs(w-frm.xy)-frm.zw;float fi=1.-smoothstep(-2.,5.,max(fd.x,fd.y));col=mix(col,mix(${glc('#94754c')},${glc('#5f9c2c')},smoothstep(260.,520.,dist)*fh)*(.7+.5*fine),fi*.8);
    if(H0<.35)col=mix(col,${glc('#d9c48f')}*(.85+.25*fine),smoothstep(.35,.1,H0));
    if(id.g>.001)col=mix(col,mix(${glc('#a98a5b')},${glc('#c7ab78')},q2.g)*(.75+.4*fine),.75*(1.-smoothstep(.2,.45,sl)));
    col=mix(col,${glc('#2c6f7a')}+zn*.12,smoothstep(.3,.62,c.a));
    col+=${glc('#ffd23f')}*dot(zz,zs)*(.10+.07*sin(t*3.+w.x*.05+w.y*.05));
    // far away, the ground itself is painted with the water, because small shapes are lost in the big squares
    float fr_=smoothstep(190.,400.,dist),ww=0.;vec3 wc=vec3(0.);int ri=int(id.r*255.+.5);
    if(ri>0){vec4 k=rc[ri];float fz=smoothstep(700.,2400.,dist);ww=smoothstep(mix(.22,.07,fz),mix(.5,.3,fz),nn.a)*mix(.86,1.,rf[ri]);float al=id.b;float pz=smoothstep(0.,.55,k.a)*.96*step(al,rh[ri]);wc=mix(mix(${glc('#2f93b0')},${glc('#0f6d9c')},rf[ri]),k.rgb,pz)*mix(1.,.7,fz);}
    int gi=int(id.g*255.+.5);if(gi>0){float ly=gi==1?lk.x:gi==2?lk.y:lk.z;if(H0<ly){ww=1.;wc=mix(${glc('#3f9aa0')},${glc('#0f5470')},smoothstep(0.,9.,ly-H0));}}
    if(H0<-.02){ww=1.;wc=mix(${glc('#43aeb0')},${glc('#0b5a7c')},smoothstep(0.,12.,-H0));float pl=seaA*exp(-max(0.,-H0-1.)*.22)*(.6+.8*q1.g);wc=mix(wc,seaC,clamp(pl,0.,.85));}
    vec2 od=max(org.xy-w,w-org.xy-1./org.zw);float mist=smoothstep(-120.,12.,max(od.x,od.y)+(q1.r-.5)*70.)*step(-.02,H0);
    ww*=fr_;col=mix(col,wc*(.9+.16*q2.g)+hz*.05,ww);if(ww>.5)gN=vec3(0.,1.,0.);
    col=mix(col,hz*.95,mist*.96);if(mist>.5)gN=vec3(0.,1.,0.);
    diffuseColor.rgb=col;`).replace('#include <normal_fragment_begin>', 'vec3 normal=normalize((viewMatrix*vec4(gN,0.)).xyz);vec3 nonPerturbedNormal=normal;float faceDirection=1.;');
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
function waterMat(o = {}) {
  return new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: time, nm: { value: normalTex }, hm: { value: heightTex }, iT: { value: idTex }, org: { value: new T.Vector4(X0 - U / 2, Z0 - U / 2, 1 / (NX * U), 1 / (NZ * U)) }, sun: sunDir, sc: sunCol, hz: horizon, zn: zenith, deep: { value: C(o.deep || '#0d5361') }, shal: { value: C(o.shallow || '#4fa79b') }, dirt: { value: C('#8a1f5c') }, amt: { value: 0 }, head: { value: 0 }, from: { value: 0 }, spd: { value: 1 }, river: { value: o.river ? 1 : 0 }, sea: { value: o.sea ? 1 : 0 }, rid: { value: o.rid || 0 }, far: { value: o.far || 520 }, fd: fogD },
    vertexShader: `uniform float t,sea;varying vec3 w;varying vec2 u;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;u=uv;gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader: `uniform float t,amt,head,from,spd,river,sea,rid,far,fd;uniform sampler2D nm,hm,iT;uniform vec4 org;uniform vec3 sun,sc,hz,zn,deep,shal,dirt;varying vec3 w;varying vec2 u;
    void main(){vec2 uv=(w.xz-org.xy)*org.zw;bool in_=uv.x>0.&&uv.x<1.&&uv.y>0.&&uv.y<1.;float h=texture2D(hm,uv).r;if(!in_)h=sea>.5?-20.:99.;float d=w.y-h;if(d<-.05)discard;if(rid>.5&&abs(texture2D(iT,uv).g*255.-rid)>.4)discard;
    vec3 v=cameraPosition-w;float dist=length(v);v/=dist;float fade=1.-smoothstep(far*.72,far,dist);if(fade<.01)discard;
    vec2 a=river>.5?vec2(u.x*1.5,-u.y*.05+t*.07*spd):w.xz*.045+vec2(t*.008,t*.011),b=river>.5?vec2(u.x*2.3+.3,-u.y*.11+t*.11*spd):w.xz*.11-vec2(t*.013,t*.006);
    vec3 n1=texture2D(nm,a).xyz*2.-1.,n2=texture2D(nm,b).xyz*2.-1.;float k=.55/(1.+dist*.006);vec3 n=normalize(vec3((n1.x+n2.x)*k,1.,(n1.y+n2.y)*k));
    float p=river>.5?amt*smoothstep(from-3.,from+6.,u.y)*(1.-smoothstep(head-26.,head,u.y)):amt*exp(-max(0.,d-1.)*.22);p=clamp(p*(1.+n1.x*.25),0.,1.);
    vec3 c=mix(shal,deep,smoothstep(0.,sea>.5?9.:4.5,d));c=mix(c,dirt*(.75+.35*n2.y),p);
    float f=pow(1.-max(dot(n,v),0.),4.)*.75+.04;vec3 r=reflect(-v,n);vec3 s=mix(hz,zn,smoothstep(0.,.55,r.y));c=mix(c,s,f*(1.-.45*p));
    c+=sc*(pow(max(dot(r,sun),0.),220.)*1.4+pow(max(dot(r,sun),0.),24.)*.08);
    float foam=smoothstep(.38,.0,d+n1.x*.35)*.55+river*smoothstep(.62,.95,n1.y*n2.x*1.8+spd*.05)*.35;if(sea>.5){float wv=sin(d*2.6-t*1.1+n1.x*2.);foam=smoothstep(.55,1.,wv)*smoothstep(3.4,.2,d)*.8+smoothstep(.5,.0,d)*.6+smoothstep(.75,.98,n1.x*n2.y*2.2)*.3*(1.-smoothstep(120.,500.,dist));}
    c=mix(c,vec3(.93,.95,.92)*mix(vec3(1.),dirt+.45,p*.6),foam);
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
  sky = new T.Mesh(new T.SphereGeometry(1, 24, 14), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, depthTest: false, fog: false, uniforms: { t: time, hz: horizon, zn: zenith, sun: sunDir, sc: sunCol, nz: { value: noiseTex } },
    vertexShader: `varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 hz,zn,sun,sc;uniform float t;uniform sampler2D nz;varying vec3 d;void main(){vec3 v=normalize(d);vec3 c=mix(hz,zn,smoothstep(.0,.5,v.y));float s=max(dot(v,sun),0.);c+=sc*(pow(s,600.)*2.+pow(s,10.)*.16);
    if(v.y>.02){vec2 p=v.xz/(v.y+.18);float n=texture2D(nz,p*.09+t*.0009).r*.65+texture2D(nz,p*.23-t*.0006).r*.35;float k=smoothstep(.5,.72,n)*smoothstep(.02,.22,v.y);c=mix(c,mix(hz,vec3(1.,.985,.96),.8),k*.8);}
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` })); sky.renderOrder = -1; sky.frustumCulled = false; scene.add(sky);
  hemi = new T.HemisphereLight('#dcefff', '#8a7650', 1.25); scene.add(hemi);
  sun = new T.DirectionalLight('#fff1d6', 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.35; scene.add(sun, sun.target);
}
function setSky(hour, nino) {
  const a = (hour - 6) / 12.5 * Math.PI, e = Math.max(0.16, Math.sin(a) * 0.95), low = 1 - ss(e, 0.16, 0.6), h = clamp(nino / 3, 0, 1);
  sunDir.value.set(Math.cos(a) * 0.9, e, 0.62).normalize(); sunCol.value.set('#fff3df').lerp(C('#ffb066'), low * 0.85); sun.color.copy(sunCol.value); sun.intensity = lerp(3.1, 2.3, low);
  horizon.value.set('#cde4e6').lerp(C('#f3c79a'), low * 0.8).lerp(C('#e6cf9f'), h * 0.6); zenith.value.set('#3f93c2').lerp(C('#5c86b0'), low * 0.6).lerp(C('#8faeb0'), h * 0.5);
  scene.fog.color.copy(horizon.value); hemi.color.copy(zenith.value).lerp(C('#fff'), 0.6); hemi.intensity = lerp(1.35, 1.05, low); dry.value = h; shR = 0;
}
let shR = 0; const shC = new V3(); // the shadow area follows the place you look at
function aimSun() {
  const r = clamp(cam.dist * 0.62, 55, 420), t = controls.target; if (shR && Math.abs(r / shR - 1) < 0.25 && t.distanceTo(shC) < shR * 0.22) return; shR = r; shC.copy(t); const c = sun.shadow.camera; c.left = c.bottom = -r * 1.25; c.right = c.top = r * 1.25; c.near = 1; c.far = r * 6 + 260; c.updateProjectionMatrix(); sun.target.position.copy(t); sun.target.updateMatrixWorld(); sun.position.copy(sunDir.value).multiplyScalar(r * 3 + 130).add(t); sun.shadow.normalBias = 0.1 + r * 0.0022; shadowDirty = Math.max(shadowDirty, 1);
}

/* ---------- plants ---------- */
const sway = (m, amp, health) => { m.onBeforeCompile = s => { s.uniforms.t = time; s.uniforms.dry = dry; if (health) s.uniforms.hp = health;
  s.vertexShader = 'uniform float t;' + (health ? 'uniform float hp;' : '') + '\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
   ${health ? 'transformed.y*=.22+.9*hp;transformed.xz*=.55+.55*hp;transformed.x+=(1.-hp)*transformed.y*.5;' : ''}
   #ifdef USE_INSTANCING
   vec4 q=instanceMatrix*vec4(0.,0.,0.,1.);transformed.x+=sin(t*1.4+q.x*.35+q.z*.22)*${amp}*position.y;transformed.z+=cos(t*1.1+q.x*.2)*${amp}*.6*position.y;
   #endif`);
  s.fragmentShader = 'uniform float dry;' + (health ? 'uniform float hp;' : '') + '\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
   ${health ? 'diffuseColor.rgb=mix(vec3(.42,.27,.11)*(.6+diffuseColor.g),diffuseColor.rgb,smoothstep(.1,.72,hp));diffuseColor.rgb*=mix(vec3(1.),vec3(.72,1.5,.8),smoothstep(.6,.95,hp));' : 'float g=smoothstep(.0,.08,diffuseColor.g-diffuseColor.r);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.40,.30,.13)*(.5+diffuseColor.g*1.6),dry*g*.7);'}`); }; return m; };
const leaf = (c, w, l, bend, ry, y, tip = 0.1) => { const g = new T.PlaneGeometry(w, l, 1, 4), p = g.attributes.position, a = new Float32Array(p.count * 3), k = C(c); g.translate(0, l / 2, 0); for (let i = 0; i < p.count; i++) { const s = p.getY(i) / l; p.setX(i, p.getX(i) * (1 - s * (1 - tip)) * (s < 0.1 ? 0.5 : 1)); p.setZ(i, bend * s * s * l); p.setY(i, p.getY(i) - Math.abs(bend) * s * s * l * 0.55); const b = 0.65 + 0.5 * s; a[i * 3] = k.r * b; a[i * 3 + 1] = k.g * b; a[i * 3 + 2] = k.b * b; } g.setAttribute('color', new T.BufferAttribute(a, 3)); g.rotateY(ry); g.translate(0, y, 0); const o = g.toNonIndexed(); o.deleteAttribute('uv'); o.computeVertexNormals(); return o; };
const solid = (geo, c, x, y, z) => { const k = new Kit(); k.ao = false; k.add(geo, c, x, y, z); return k.g[0]; };
const CROPS = [
  () => { const l = []; for (let i = 0; i < 6; i++) l.push(leaf(i % 2 ? '#5fae33' : '#76c043', 0.42, 1.5, 0.35 + (i % 3) * 0.12, i * 1.05, 0, 0.15)); l.push(solid(new T.ConeGeometry(0.13, 0.55, 6), '#f0b323', 0, 1.0, 0)); return T.mergeGeometries(l); }, // turmeric
  () => { const l = []; for (let i = 0; i < 7; i++) l.push(leaf(i % 2 ? '#8dc63f' : '#6fb536', 0.13, 1.15, 0.3 + (i % 2) * 0.25, i * 0.9, 0, 0.1)); return T.mergeGeometries(l); }, // paddy
  () => { const l = [solid(new T.CylinderGeometry(0.13, 0.2, 1.5, 6), '#8ba05a', 0, 0.75, 0)]; for (let i = 0; i < 6; i++) l.push(leaf(i % 2 ? '#4fa03a' : '#63b545', 0.75, 2.1, 0.6, i * 1.05, 1.4, 0.35)); return T.mergeGeometries(l); } // banana
];
const KIND = [0, 1, 2, 1, 0, 2], FW = 52, FD = 62, FIELDS = [0, 1, 2, 3, 4, 5].map(i => ({ n: ['Turmeric field', 'Paddy field', 'Banana farm'][KIND[i]] + ' ' + (i < 3 ? 1 : 2), k: KIND[i], x: FARM.x + (i % 3 - 1) * 59, z: FARM.z + (i < 3 ? -36 : 36) })), fieldU = [], fieldWet = []; let fieldG;
function instances(geo, mat, list, cast = true) { const o = new T.InstancedMesh(geo, mat, list.length), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), up = new V3(); list.forEach(([x, y, z, s, r], i) => { e.set(0, r, 0); m.compose(up.set(x, y, z), q.setFromEuler(e), new V3(s, s, s)); o.setMatrixAt(i, m); }); o.castShadow = cast; o.receiveShadow = false; o.computeBoundingSphere(); scene.add(o); return o; }

function addFields() {
  const leafMat = o => new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, ...o }), y0 = FARM.y; fieldG = new T.Group(); scene.add(fieldG);
  FIELDS.forEach((f, i) => {
    const k = f.k, bed = new Kit(), rows = [24, 28, 13][k], W = FW, D = FD; bed.ao = false; bed.box('#6f4a2c', f.x, y0 - 0.4, f.z, W + 2, 0.62, D + 2); for (let j = 0; j < rows; j++) bed.box(j % 2 ? '#7b5331' : '#845a36', f.x, y0 + 0.18, f.z - D / 2 + (j + 0.5) * D / rows, W, 0.22, D / rows * 0.55);
    for (const s of [-1, 1]) { bed.box('#94754c', f.x, y0 - 0.2, f.z + s * (D / 2 + 0.9), W + 3, 0.95, 0.9); bed.box('#94754c', f.x + s * (W / 2 + 0.9), y0 - 0.2, f.z, 0.9, 0.95, D + 2.6); } const b = bed.build(); fieldG.add(b);
    const wet = new T.Mesh(new T.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: '#4c93a0', transparent: true, opacity: 0, roughness: 0.15, metalness: 0.1 })); wet.position.set(f.x, y0 + 0.27, f.z); fieldG.add(wet); fieldWet.push(wet);
    const u = { value: 0.35 }; fieldU.push(u); const L = [], st = [1.75, 1.35, 3.6][k]; for (let j = 0; j < rows; j++) for (let x = -W / 2 + 0.8; x < W / 2 - 0.4; x += st) L.push([f.x + x + (rnd() - 0.5) * 0.4, y0 + 0.3, f.z - D / 2 + (j + 0.5) * D / rows + (rnd() - 0.5) * 0.3, [1.7, 2.5, 1.7][k] * (0.85 + rnd() * 0.3), rnd() * 6.3]);
    const m = instances(CROPS[k](), sway(leafMat(), 0.035, u), L, k === 2); fieldG.add(m);
  });
}
/* Trees, palms and crops appear around the place you look at, wherever that is on the map. */
const scat = {}; let scX = 1e9, scZ = 1e9, scR = 0, scT = 0; const blocked = [];
function addScatter() {
  const tri = (list) => T.mergeGeometries(list), lm = () => new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, flatShading: true });
  const low = tri([solid(new T.CylinderGeometry(0.1, 0.22, 2, 4, 1, true), '#6e5437', 0, 1, 0), solid(new T.IcosahedronGeometry(1.35, 0), '#4f7d2f', 0, 3.0, 0), solid(new T.IcosahedronGeometry(1.0, 0), '#6f9c40', 0.6, 3.7, 0.3), solid(new T.IcosahedronGeometry(0.95, 0), '#446f2a', -0.7, 2.7, -0.4)]);
  const pl = [solid(new T.CylinderGeometry(0.12, 0.22, 6, 4, 1, true), '#8b7355', 0, 3, 0)]; for (let i = 0; i < 7; i++) pl.push(leaf(i % 2 ? '#5d9434' : '#47802c', 0.8, 3.1, 0.75, i * 0.9, 6.0, 0.1)); const palm = tri(pl);
  const tuft = tri([0, 1, 2].map(i => { const g = new T.PlaneGeometry(0.9, 1.1, 1, 1); g.translate(0, 0.55, 0); const c = C(i % 2 ? '#7cc043' : '#5ba535'), a = new Float32Array(12); for (let j = 0; j < 4; j++) { const k = j < 2 ? 1.1 : 0.55; a.set([c.r * k, c.g * k, c.b * k], j * 3); } g.setAttribute('color', new T.BufferAttribute(a, 3)); g.rotateY(i * 1.05); const o = g.toNonIndexed(); o.deleteAttribute('uv'); o.computeVertexNormals(); return o; }));
  const mk = (geo, mat, n, sh) => { const m = new T.InstancedMesh(geo, mat, n); m.frustumCulled = false; m.count = 0; m.castShadow = sh; m.instanceMatrix.setUsage(T.DynamicDrawUsage); m.setColorAt(0, C('#fff')); scene.add(m); return m; };
  scat.tree = mk(low, sway(lm(), 0.012), 3600, true); scat.palm = mk(palm, sway(lm(), 0.018), 900, true); scat.tuft = mk(tuft, sway(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }), 0.05), 6500, false);
}
const mtx = new T.Matrix4(), qt = new T.Quaternion(), eu = new T.Euler(), v1 = new V3(), v2 = new V3(), tc = new T.Color();
function scatter(dt) {
  const t = controls.target, R = cam.dist < 620 ? clamp(cam.dist * 1.25, 90, 430) : 0; scT += dt; if (Math.hypot(t.x - scX, t.z - scZ) < scR * 0.16 && Math.abs(R - scR) < scR * 0.2 && scT < 6 && (R > 0) === (scR > 0)) return; scX = t.x; scZ = t.z; scR = R; scT = 0; const { tree, palm, tuft } = scat; let a = 0, b = 0, c = 0;
  const free = (x, z) => { for (const [cx, cz, w, d] of blocked) if (Math.abs(x - cx) < w && Math.abs(z - cz) < d) return false; return true; }, put = (m, i, x, y, z, s, r) => { eu.set(0, r, 0); m.setMatrixAt(i, mtx.compose(v1.set(x, y, z), qt.setFromEuler(eu), v2.set(s, s, s))); };
  if (R) { const S = 8.5, i0 = Math.floor((t.x - R) / S), i1 = Math.ceil((t.x + R) / S), j0 = Math.floor((t.z - R) / S), j1 = Math.ceil((t.z + R) / S);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) { const h1 = hash(i, j), h2 = hash(i + 91.7, j - 33.1), x = (i + h1) * S, z = (j + h2) * S, d = Math.hypot(x - t.x, z - t.z); if (d > R || Math.abs(x) > 1910) continue; const o = cell(x, z); if (maskA[o] > 10 || watA[o] > 6) continue; const h3 = hash(i * 1.7, j * 2.3 + 5), y = height(x, z); if (y < 0.5) continue; const bank = bankA[cellH(x, z)], res = resA[cellH(x, z)], edge = ss(R - d, 0, R * 0.12);
      if (h3 < treeA[o] / 15 * 0.8 + 0.05 && a < 3600 && !res && bank < 60 && builtA[o] < 9 && free(x, z)) { put(tree, a, x, y - 0.1, z, (1.0 + h1 * 1.1) * edge, h2 * 6.3); tree.setColorAt(a++, tc.setRGB(0.8 + h2 * 0.4, 0.85 + h1 * 0.3, 0.8)); }
      else if (h3 > 0.9 - (bank > 40 ? 0.35 : 0) - (cropA[o] > 8 ? 0.03 : 0) && b < 900 && !res && bank < 200 && free(x, z)) put(palm, b++, x, y - 0.1, z, (0.95 + h1 * 0.6) * edge, h2 * 6.3); }
    if (cam.dist < 190) { const Q = clamp(cam.dist * 0.9, 45, 95), s = 2.3; for (let j = Math.floor((t.z - Q) / s); j * s < t.z + Q; j++) for (let i = Math.floor((t.x - Q) / s); i * s < t.x + Q; i++) { const x = (i + hash(i, j) * 0.5) * s, z = j * s, d = Math.hypot(x - t.x, z - t.z), o = cell(x, z); if (d > Q || cropA[o] < 8 || maskA[o] > 5 || treeA[o] > 7 || builtA[o] > 5 || c >= 6500 || bankA[cellH(x, z)] > 90 || resA[cellH(x, z)] || !free(x, z)) continue; const k = zoneAt(x, z), hp = k < 0 ? 0.45 - 0.25 * dry.value : LU.zh.value.getComponent(k), h3 = hash(Math.floor(i / 7), Math.floor(j / 5)); if (hp < h3 * 0.75) continue; put(tuft, c, x, height(x, z), z, (0.5 + hp) * ss(Q - d, 0, Q * 0.2), hash(i, j + 9) * 3); tuft.setColorAt(c++, tc.setRGB(1.25 - hp * 0.45, 0.85 + hp * 0.25, 0.7)); } } }
  tree.count = a; palm.count = b; tuft.count = c; for (const m of [tree, palm, tuft]) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; m.visible = m.count > 0; } for (let i = 0; i < b; i++) palm.setColorAt(i, tc.set('#fff')); shadowDirty = Math.max(shadowDirty, 1);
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
function control(el) {
  const P = new Map(); let mid = null; el.addEventListener('contextmenu', e => e.preventDefault()); el.style.touchAction = 'none';
  el.addEventListener('pointerdown', e => { P.set(e.pointerId, { x: e.clientX, y: e.clientY, b: e.button || (e.shiftKey ? 2 : 0) }); try { el.setPointerCapture(e.pointerId); } catch (_) {} mid = null; });
  el.addEventListener('pointermove', e => { const p = P.get(e.pointerId); if (!p) return; const ox = p.x, oy = p.y; p.x = e.clientX; p.y = e.clientY; if (P.size === 1) { p.b ? turn(p.x - ox, p.y - oy) : pan(ox, oy, p.x, p.y); return; } const [a, b] = [...P.values()], m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y), a: Math.atan2(b.y - a.y, b.x - a.x) }; if (mid) { zoomAt(m.x, m.y, mid.d / Math.max(20, m.d)); pan(mid.x, mid.y, m.x, m.y); let q = m.a - mid.a; if (q > Math.PI) q -= 6.2832; if (q < -Math.PI) q += 6.2832; want.yaw += q; } mid = m; });
  const up = e => { P.delete(e.pointerId); mid = null; }; el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.clientX, e.clientY, Math.exp(clamp(e.deltaY * (e.deltaMode ? 30 : 1), -240, 240) * 0.0016)); }, { passive: false });
}
function place(dt) {
  if (dt) { const e = 1 - Math.exp(-dt * 11); for (const k in cam) cam[k] += (want[k] - cam[k]) * e; } const ty = Math.max(0, height(cam.x, cam.z)) + lift * clamp(cam.dist / 60, 0.3, 1); tgtY += (ty - tgtY) * (dt ? 1 - Math.exp(-dt * 7) : 0); controls.target.set(cam.x, tgtY, cam.z);
  const c = Math.cos(cam.pitch) * cam.dist; camera.position.set(cam.x + Math.sin(cam.yaw) * c, tgtY + Math.sin(cam.pitch) * cam.dist, cam.z + Math.cos(cam.yaw) * c); const g = Math.max(height(camera.position.x, camera.position.z), 0) + 1.4 + cam.dist * 0.02; if (camera.position.y < g) camera.position.y = g; camera.lookAt(controls.target);
  const n = clamp(cam.dist * 0.05, 0.4, 60), f = cam.dist * 3 + 5200; if (Math.abs(camera.near - n) > n * 0.05 || Math.abs(camera.far - f) > 50) { camera.near = n; camera.far = f; camera.updateProjectionMatrix(); } fogD.value = scene.fog.density = 0.85 / (cam.dist * 1.55 + 1000); sky.position.copy(camera.position); sky.scale.setScalar(f * 0.8);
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
  renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' }); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.localClippingEnabled = true; renderer.toneMappingExposure = 0.86; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  scene = new T.Scene(); scene.fog = new T.FogExp2('#cfe3e2', 0.0008); camera = new T.PerspectiveCamera(38, 1, 1, 9000);
  makeTextures(); if (low) detail = 1.15;
  Object.assign(MAT, { std: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }), metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 }), glass: new T.MeshPhysicalMaterial({ color: '#e4f4f3', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, depthWrite: false }) });
  addSky(); addLand(); addWater(); blocked.push([SIP.x, SIP.z, 124, 99], [FARM.x, FARM.z, 92, 74]); addFields(); addScatter(); control(canvas);
  const pm = new T.PMREMGenerator(renderer), es = new T.Scene(), sk = sky.clone(); sk.material = sky.material; sk.scale.setScalar(500); es.add(sk); setSky(9, 0); scene.environment = pm.fromScene(es, 0, 1, 900).texture; scene.environmentIntensity = 0.45; pm.dispose();
  quality = low ? 0.6 : 1; resize(); return { scene, camera, controls, renderer };
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5) * quality); renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 55 : 38; camera.updateProjectionMatrix(); }
const hooks = [];
function frame(dt, real) {
  time.value += dt; place(Math.max(dt, real ? Math.min(real / 1000, 0.1) : dt)); camera.updateMatrixWorld(); runWater(dt); for (const h of hooks) h(dt, time.value); fieldG.visible = Math.hypot(FARM.x - camera.position.x, FARM.z - camera.position.z, camera.position.y) < 900; scatter(dt); aimSun(); choosePatches();
  if (shadowDirty > 0) { renderer.shadowMap.needsUpdate = true; shadowDirty--; } renderer.render(scene, camera);
  if (real) { // lower the resolution by itself when the graphics chip is struggling, raise it again when it is not
    avg += (real - avg) * 0.05; if (avg > 40) { slow++; fast = 0; } else if (avg < 24) { fast++; slow = 0; } else slow = fast = 0;
    if (slow > 70 && (quality > 0.5 || detail > 1)) { quality = Math.max(0.5, quality - 0.15); detail = Math.max(1, detail - 0.15); slow = 0; avg = 30; resize(); } if (fast > 500 && quality < 1) { quality = Math.min(1, quality + 0.1); fast = 0; resize(); }
  }
}
return { init, frame, resize, fly, go, stop, settle() { if (flying) flying.progress(1); }, get flying() { return !!flying; }, ground, zoomAt, cam, want, setSky, height, xy, lonlat, SIP, FARM, Kit, MAT, makePipe, canvasTex, hooks, time, rnd, hash, C, V3, FIELDS, FW, FD, fieldU, fieldWet, sunDir, horizon, zenith, RIVERS, river: byId, riverAt, zoneAt, lakeAt, LAKE, LU, ribbon, blocked, ss, lerp, controls, cell, get arrays() { return { H, treeA, cropA, builtA, watA, maskA, zoneA, resA, idA, NX, NZ, HX, HZ, X0, Z0, U }; }, get noise() { return noiseTex; }, get normal() { return normalTex; }, get quality() { return quality; }, get patches() { return patchN; }, touchShadows(n = 3) { shadowDirty = Math.max(shadowDirty, n); }, get scene() { return scene; }, get camera() { return camera; }, get renderer() { return renderer; } };
})();
