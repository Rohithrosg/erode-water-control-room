/* Unpacks the Blender models. */
const Models = (() => {
  const T = THREE, bytes = s => { const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a.buffer; }, cache = {};
  function part(d) { const g = new T.BufferGeometry(), p = new Int16Array(bytes(d.p)), n = new Int8Array(bytes(d.n)), c = new Uint8Array(bytes(d.c)), P = new Float32Array(p.length), N = new Float32Array(n.length), K = new Float32Array(c.length); for (let i = 0; i < p.length; i++) { P[i] = p[i] * d.s; N[i] = n[i] / 127; K[i] = (c[i] / 255) ** 2; } g.setAttribute('position', new T.BufferAttribute(P, 3)); g.setAttribute('normal', new T.BufferAttribute(N, 3)); g.setAttribute('color', new T.BufferAttribute(K, 3)); g.setIndex(new T.BufferAttribute(d.w ? new Uint32Array(bytes(d.i)) : new Uint16Array(bytes(d.i)), 1)); return g; }
  const parts = n => cache[n] || (cache[n] = Object.fromEntries(Object.entries(window.MODELS[n]).map(([k, d]) => [k, part(d)])));
  return { parts, geo: n => Object.values(parts(n))[0], make(n, over) { const G = new T.Group(); for (const [k, g] of Object.entries(parts(n))) { const o = new T.Mesh(g, over || World.MAT[k]); o.castShadow = k !== 'glass'; o.receiveShadow = k !== 'glass'; if (k === 'glass') o.renderOrder = 5; G.add(o); } return G; } };
})();
/* Water Lab 3D scene: land, water, sky, light, plants. No game rules in here. */
const World = (() => {
const T = THREE, V3 = T.Vector3, C = s => new T.Color(s), { clamp } = Sim, ss = T.MathUtils.smoothstep, lerp = T.MathUtils.lerp;
const time = { value: 0 }, dry = { value: 0 }, sunDir = { value: new V3(0.5, 0.6, 0.6).normalize() }, horizon = { value: C('#cfe3e2') }, zenith = { value: C('#4d9cc4') }, sunCol = { value: C('#fff1d6') };
let renderer, scene, camera, controls, sun, hemi, normalTex, noiseTex, heightTex, shadowDirty = 3;
const MAT = {};

/* ---------- noise and the shape of the land ---------- */
const hash = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
const vnoise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = u * u * (3 - 2 * u), b = v * v * (3 - 2 * v); return lerp(lerp(hash(i, j), hash(i + 1, j), a), lerp(hash(i, j + 1), hash(i + 1, j + 1), a), b); };
const fbm = (x, y, o = 4) => { let s = 0, a = 0.5; for (let i = 0; i < o; i++) { s += a * vnoise(x, y); x = x * 2.03 + 7.1; y = y * 2.03 + 3.7; a *= 0.5; } return s / (1 - Math.pow(0.5, o)); };
let seedR = 11; const rnd = () => (seedR = (seedR * 48271) % 2147483647) / 2147483647;
const riverX = z => z < -48 ? 5 * Math.sin((z + 48) / 40) : 7 * Math.sin((z + 48) / 26);
const poolW = z => 1 + 2.0 * ss(-z, 18, 34) * (1 - ss(-z, 52, 66));
const DAMZ = -50, LEVEL0 = 1, LEVEL1 = 23.2, levelY = ft => LEVEL0 + (LEVEL1 - LEVEL0) * ft / 120;
const FLAT = [ // flat building sites: x, z, half width, half depth
  [-74, -8, 34, 13], [-68, 48, 36, 24], [-84, 87, 24, 10], [50, 0, 24, 17], [50, 41, 24, 17], [50, 82, 24, 17], [92, 28, 13, 30], [42, -22, 6, 5]];
const POND_AT = [-32, 92, 11];
function height(x, z) {
  const n = fbm(x * 0.03 + 9, z * 0.03 + 4), n2 = fbm(x * 0.012 + 40, z * 0.012 + 11);
  let y = 2 + (n - 0.5) * 1.6;
  const far = Math.max(Math.abs(x) - 130, z - 130, 0); y += ss(far, 0, 200) * (n2 * 14 - 2);
  const m = ss(-z, 26, 49); // hills begin north of here
  if (m > 0) {
    const hw = z > -48 ? 27 : 27 + 30 * ss(-z, 50, 110), lat = Math.abs(x - (z < -60 ? riverX(z) : 0)) - hw;
    const r = 1 - Math.abs(2 * fbm(x * 0.022 + 3, z * 0.022 + 8) - 1);
    y += m * (ss(lat, 0, 33) * (27 + 5 * r) + ss(lat, 22, 150) * (16 + 46 * r * n2)) + m * ss(-z, 250, 380) * 60 * (0.4 + r);
  }
  y += ss(-x, 170, 420) * (70 * fbm(x * 0.009, z * 0.009 + 5) + 6); // Western Ghats on the horizon
  for (const [a, b, w, d] of FLAT) { const q = Math.max(Math.abs(x - a) - w, Math.abs(z - b) - d); if (q < 6) y = lerp(2, y, ss(q, 0, 6)); }
  const rd = Math.abs(x - riverX(z)) / poolW(z); y = lerp(-1.7, y, ss(rd, 4.5, 11.5));
  const pd = Math.hypot(x - POND_AT[0], z - POND_AT[1]); if (pd < POND_AT[2] + 3) y = Math.min(y, lerp(-0.6, 2.3, ss(pd, POND_AT[2] * 0.45, POND_AT[2] + 1)));
  return y;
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
  const H = 256, f = new Uint16Array(H * H); for (let j = 0; j < H; j++) for (let i = 0; i < H; i++) f[j * H + i] = T.DataUtils.toHalfFloat(height(-130 + 260 * (i + 0.5) / H, -150 + 280 * (j + 0.5) / H));
  heightTex = new T.DataTexture(f, H, H, T.RedFormat, T.HalfFloatType); heightTex.magFilter = heightTex.minFilter = T.LinearFilter; heightTex.needsUpdate = true;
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

/* ---------- land ---------- */
function landColor(x, y, z, slope, out) {
  const n = fbm(x * 0.05, z * 0.05, 3), n2 = vnoise(x * 0.3, z * 0.3), rd = Math.abs(x - riverX(z)) / poolW(z);
  out.set('#7f9440').lerp(C('#a5723f'), clamp((n - 0.48) * 4, 0, 0.85)).lerp(C('#5f7f35'), n2 * 0.35);
  const hill = ss(y, 5, 16); out.lerp(C('#4a6b32').lerp(C('#7c8a45'), n), hill);
  out.lerp(C('#8d7a5e'), clamp((slope - 0.75) * 1.6, 0, 0.8) * hill);
  if (y > 40) out.lerp(C('#6f8a78'), ss(y, 40, 90) * 0.7);
  out.lerp(C('#c9ae7c'), (1 - ss(rd, 8, 13)) * 0.85 * (z > DAMZ ? 1 : 0.6));
  if (z < DAMZ - 2 && y < LEVEL1 + 0.8 && y > 1.5) out.lerp(C('#b79a6b'), 0.62); // bare shore the reservoir leaves behind
  for (const [a, b, w, d] of FLAT.slice(0, 3)) { const q = Math.max(Math.abs(x - a) - w, Math.abs(z - b) - d); if (q < 3) out.lerp(C('#a99c86'), 1 - ss(q, 0, 3)); }
}
function addLand() {
  const make = (x0, x1, z0, z1, nx, nz, hole) => {
    const pos = [], col = [], uv = [], idx = [], c = C('#fff'), dx = (x1 - x0) / nx, dz = (z1 - z0) / nz, hs = new Float32Array((nx + 1) * (nz + 1)); let i = 0;
    for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++) hs[i++] = height(x0 + a * dx, z0 + b * dz); i = 0;
    for (let b = 0; b <= nz; b++) for (let a = 0; a <= nx; a++, i++) { const x = x0 + a * dx, z = z0 + b * dz, y = hs[i], y1 = hs[a < nx ? i + 1 : i - 1], y2 = hs[b < nz ? i + nx + 1 : i - nx - 1]; landColor(x, y, z, Math.hypot(y1 - y, y2 - y) / dx, c); pos.push(x, hole && Math.abs(x) < 134 && z > -154 && z < 134 ? y - 1.2 : y, z); col.push(c.r, c.g, c.b); uv.push(x * 0.07, z * 0.07); }
    for (let b = 0; b < nz; b++) for (let a = 0; a < nx; a++) { const x = x0 + (a + 0.5) * dx, z = z0 + (b + 0.5) * dz; if (hole && x > -124 && x < 124 && z > -144 && z < 124) continue; const p = b * (nx + 1) + a; idx.push(p, p + nx + 1, p + 1, p + 1, p + nx + 1, p + nx + 2); }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const o = new T.Mesh(g, MAT.land); o.receiveShadow = true; o.castShadow = !hole; scene.add(o); return o;
  };
  make(-130, 130, -150, 130, 190, 205, false); make(-620, 620, -620, 620, 62, 62, true);
}
function ribbon(pts, w, mat, lift = 0.07, y) { // a road or river strip along points [x, z]
  const cur = new T.CatmullRomCurve3(pts.map(([x, z]) => new V3(x, 0, z))), n = Math.ceil(cur.getLength() / 1.6), pos = [], uv = [], idx = [], L = cur.getLength(), across = y === undefined ? 1 : 6;
  for (let i = 0; i <= n; i++) { const p = cur.getPointAt(i / n), t = cur.getTangentAt(i / n), nx = -t.z, nz = t.x; for (let k = 0; k <= across; k++) { const s = (k / across - 0.5) * (typeof w === 'number' ? w : w(p.z)), x = p.x + nx * s, z = p.z + nz * s; pos.push(x, y === undefined ? height(x, z) + lift : y, z); uv.push(k / across, i / n * L); } }
  const W = across + 1; for (let i = 0; i < n; i++) for (let k = 0; k < across; k++) { const a = i * W + k; idx.push(a, a + 1, a + W, a + 1, a + W + 1, a + W); }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); if (g.attributes.normal.getY(0) < 0) { g.index.array.reverse(); g.computeVertexNormals(); }
  const o = new T.Mesh(g, mat); o.receiveShadow = true; scene.add(o); return o;
}

/* ---------- water ---------- */
function waterMat(o = {}) {
  return new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: time, nm: { value: normalTex }, hm: { value: heightTex }, sun: sunDir, sc: sunCol, hz: horizon, zn: zenith, deep: { value: C(o.deep || '#0d5361') }, shal: { value: C(o.shallow || '#4fa79b') }, dirt: { value: C('#8a1f5c') }, amt: { value: 0 }, head: { value: 0 }, oz: { value: 9999 }, spd: { value: 1 }, river: { value: o.river ? 1 : 0 }, cut: { value: -9999 }, fd: { value: 0.0021 } },
    vertexShader: `varying vec3 w;varying vec2 u;void main(){vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;u=uv;gl_Position=projectionMatrix*viewMatrix*p;}`,
    fragmentShader: `uniform float t,amt,head,oz,spd,river,fd,cut;uniform sampler2D nm,hm;uniform vec3 sun,sc,hz,zn,deep,shal,dirt;varying vec3 w;varying vec2 u;
    void main(){float h=texture2D(hm,vec2((w.x+130.)/260.,(w.z+150.)/280.)).r;bool in_=abs(w.x)<129.&&w.z>-149.&&w.z<129.;float d=in_?w.y-h:4.;if(d<-.05||w.z<cut)discard;
    vec2 a=river>.5?vec2(u.x*1.5,-u.y*.05+t*.07*spd):w.xz*.045+vec2(t*.008,t*.011),b=river>.5?vec2(u.x*2.3+.3,-u.y*.11+t*.11*spd):w.xz*.11-vec2(t*.013,t*.006);
    vec3 n1=texture2D(nm,a).xyz*2.-1.,n2=texture2D(nm,b).xyz*2.-1.;vec3 v=cameraPosition-w;float dist=length(v);v/=dist;float k=.55/(1.+dist*.012);vec3 n=normalize(vec3((n1.x+n2.x)*k,1.,(n1.y+n2.y)*k));
    float p=amt*smoothstep(oz-2.,oz+5.,w.z)*(1.-smoothstep(head-14.,head,w.z));float swirl=n1.x*.25;p=clamp(p*(1.+swirl),0.,1.);
    vec3 c=mix(shal,deep,smoothstep(0.,4.5,d));c=mix(c,dirt*(.75+.35*n2.y),p);
    float f=pow(1.-max(dot(n,v),0.),4.)*.75+.04;vec3 r=reflect(-v,n);vec3 s=mix(hz,zn,smoothstep(0.,.55,r.y));c=mix(c,s,f*(1.-.45*p));
    c+=sc*(pow(max(dot(r,sun),0.),220.)*1.6+pow(max(dot(r,sun),0.),24.)*.10);
    float foam=smoothstep(.38,.0,d+n1.x*.35)*.55+river*smoothstep(.62,.95,n1.y*n2.x*1.8+spd*.05)*.35;c=mix(c,vec3(.93,.95,.92)*mix(vec3(1.),dirt+.45,p*.6),foam);
    float al=mix(.5,.95,smoothstep(0.,2.2,d));al=max(al,max(p*.95,f));al*=smoothstep(-.05,.08,d);
    float fg=1.-exp(-fd*fd*dist*dist);gl_FragColor=vec4(mix(c,hz,fg),al);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` });
}
let river, lake, pond;
function addWater() {
  const pts = []; for (let z = -330; z <= 330; z += 12) pts.push([riverX(z), z]);
  river = ribbon(pts, z => 30 * poolW(z), waterMat({ river: true }), 0, 0); river.receiveShadow = false; river.renderOrder = 1;
  lake = new T.Mesh(new T.PlaneGeometry(300, 340).rotateX(-Math.PI / 2), waterMat({ deep: '#0b4c63', shallow: '#4c9f9f' })); lake.position.set(0, -9, DAMZ - 170.6); lake.visible = false; lake.renderOrder = 1; scene.add(lake);
  pond = new T.Mesh(new T.CircleGeometry(POND_AT[2] + 1, 40).rotateX(-Math.PI / 2), waterMat({ deep: '#3c6048', shallow: '#7d9a58' })); pond.position.set(POND_AT[0], 1.35, POND_AT[1]); pond.renderOrder = 1; scene.add(pond);
}

/* ---------- sky and light ---------- */
let sky;
function addSky() {
  sky = new T.Mesh(new T.SphereGeometry(560, 24, 14), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { t: time, hz: horizon, zn: zenith, sun: sunDir, sc: sunCol, nz: { value: noiseTex } },
    vertexShader: `varying vec3 d;void main(){d=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader: `uniform vec3 hz,zn,sun,sc;uniform float t;uniform sampler2D nz;varying vec3 d;void main(){vec3 v=normalize(d);vec3 c=mix(hz,zn,smoothstep(.0,.5,v.y));float s=max(dot(v,sun),0.);c+=sc*(pow(s,600.)*2.+pow(s,10.)*.16);
    if(v.y>.02){vec2 p=v.xz/(v.y+.18);float n=texture2D(nz,p*.09+t*.0009).r*.65+texture2D(nz,p*.23-t*.0006).r*.35;float k=smoothstep(.5,.72,n)*smoothstep(.02,.22,v.y);c=mix(c,mix(hz,vec3(1.,.985,.96),.8),k*.8);}
    gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` })); sky.renderOrder = -1; scene.add(sky);
  hemi = new T.HemisphereLight('#dcefff', '#8a7650', 1.25); scene.add(hemi);
  sun = new T.DirectionalLight('#fff1d6', 3); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); const c = sun.shadow.camera; c.left = -125; c.right = 125; c.top = 120; c.bottom = -120; c.near = 20; c.far = 520; sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.35; scene.add(sun, sun.target); sun.target.position.set(0, 0, 5);
}
function setSky(hour, nino) {
  const a = (hour - 6) / 12.5 * Math.PI, e = Math.max(0.16, Math.sin(a) * 0.95), low = 1 - ss(e, 0.16, 0.6), h = clamp(nino / 3, 0, 1);
  sunDir.value.set(Math.cos(a) * 0.9, e, 0.62).normalize(); sun.position.copy(sunDir.value).multiplyScalar(250).add(sun.target.position);
  sunCol.value.set('#fff3df').lerp(C('#ffb066'), low * 0.85); sun.color.copy(sunCol.value); sun.intensity = lerp(3.1, 2.3, low);
  horizon.value.set('#cde4e6').lerp(C('#f3c79a'), low * 0.8).lerp(C('#e6cf9f'), h * 0.75); zenith.value.set('#3f93c2').lerp(C('#5c86b0'), low * 0.6).lerp(C('#8faeb0'), h * 0.5);
  scene.fog.color.copy(horizon.value); hemi.color.copy(zenith.value).lerp(C('#fff'), 0.6); hemi.intensity = lerp(1.35, 1.05, low); dry.value = h; shadowDirty = 2;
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
const FIELDS = [{ n: 'Turmeric field', x: 50, z: 0 }, { n: 'Paddy field', x: 50, z: 41 }, { n: 'Banana farm', x: 50, z: 82 }], fieldU = [], fieldWet = [];
function instances(geo, mat, list, cast = true) { const o = new T.InstancedMesh(geo, mat, list.length), m = new T.Matrix4(), q = new T.Quaternion(), e = new T.Euler(), up = new V3(); list.forEach(([x, y, z, s, r], i) => { e.set(0, r, 0); m.compose(up.set(x, y, z), q.setFromEuler(e), new V3(s, s, s)); o.setMatrixAt(i, m); }); o.castShadow = cast; o.receiveShadow = false; o.computeBoundingSphere(); scene.add(o); return o; }
function addPlants() {
  const leafMat = o => new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide, ...o }), trees = [], palms = [];
  const free = (x, z, gap) => Math.abs(x - riverX(z)) > 13 && Math.hypot(x - POND_AT[0], z - POND_AT[1]) > 14 && !FLAT.some(([a, b, w, d]) => Math.abs(x - a) < w + gap && Math.abs(z - b) < d + gap) && !(Math.abs(x + 26) < 4 && z > -30) && !(Math.abs(z - 21) < 4 && x > -30 && x < 80);
  for (let i = 0; i < 2600 && trees.length < 430; i++) { const x = rnd() * 250 - 125, z = rnd() * 270 - 145, y = height(x, z); if (z < DAMZ + 6 ? y > LEVEL1 + 1.5 && fbm(x * 0.05, z * 0.05) > 0.36 : free(x, z, 3) && fbm(x * 0.06 + 5, z * 0.06) > 0.5) trees.push([x, y - 0.1, z, 0.8 + rnd() * 0.9, rnd() * 6.3]); }
  for (let i = 0; i < 900 && palms.length < 150; i++) { let x, z; if (i % 3 === 0) { x = 77 + rnd() * 3; z = rnd() * 120 - 20; } else if (i % 3 === 1) { x = rnd() * 220 - 110; z = rnd() * 150 - 30; } else { z = rnd() * 140 - 28; x = riverX(z) + (rnd() > 0.5 ? 1 : -1) * (14 + rnd() * 4); } if (free(x, z, 1.4)) palms.push([x, height(x, z) - 0.1, z, 0.85 + rnd() * 0.5, rnd() * 6.3]); }
  instances(Models.geo('tree'), sway(new T.MeshLambertMaterial({ vertexColors: true }), 0.012), trees); instances(Models.geo('palm'), sway(leafMat(), 0.018), palms);
  FIELDS.forEach((f, k) => {
    const bed = new Kit(), rows = [15, 17, 8][k], W = 42, D = 28; bed.ao = false; bed.box('#6f4a2c', f.x, 1.6, f.z, W + 2, 0.62, D + 2);
    for (let i = 0; i < rows; i++) bed.box(i % 2 ? '#7b5331' : '#845a36', f.x, 2.18, f.z - D / 2 + (i + 0.5) * D / rows, W, 0.22, D / rows * 0.55);
    for (const s of [-1, 1]) { bed.box('#94754c', f.x, 1.8, f.z + s * (D / 2 + 0.9), W + 3, 0.95, 0.9); bed.box('#94754c', f.x + s * (W / 2 + 0.9), 1.8, f.z, 0.9, 0.95, D + 2.6); } scene.add(bed.build());
    const wet = new T.Mesh(new T.PlaneGeometry(W, D).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: '#4c93a0', transparent: true, opacity: 0, roughness: 0.15, metalness: 0.1 })); wet.position.set(f.x, 2.27, f.z); scene.add(wet); fieldWet.push(wet);
    const u = { value: 0.35 }; fieldU.push(u); const L = [], step = [1.25, 0.95, 3][k]; for (let i = 0; i < rows; i++) for (let x = -W / 2 + 0.8; x < W / 2 - 0.4; x += step) L.push([f.x + x + (rnd() - 0.5) * 0.4, 2.3, f.z - D / 2 + (i + 0.5) * D / rows + (rnd() - 0.5) * 0.3, [1.3, 1.95, 1.4][k] * (0.85 + rnd() * 0.3), rnd() * 6.3]);
    instances(CROPS[k](), sway(leafMat(), 0.035, u), L, k === 2);
  });
}

/* ---------- pipes: clear pipe, water colour and direction visible ---------- */
function pipePath(a, b, lane) {
  const y = 4.4 + lane * 0.85, r = 1.1, P = [a.clone(), new V3(a.x, y, a.z)], mx = Math.abs(a.x - b.x) > 1, mz = Math.abs(a.z - b.z) > 1; if (mx && mz) P.push(lane % 2 ? new V3(a.x, y, b.z) : new V3(b.x, y, a.z)); P.push(new V3(b.x, y, b.z), b.clone());
  const c = new T.CurvePath(); let p = P[0]; for (let i = 1; i < P.length - 1; i++) { const d1 = P[i].clone().sub(P[i - 1]), d2 = P[i + 1].clone().sub(P[i]), q = Math.min(r, d1.length() / 2.1, d2.length() / 2.1); const s = P[i].clone().addScaledVector(d1.normalize(), -q), e = P[i].clone().addScaledVector(d2.normalize(), q); c.add(new T.LineCurve3(p, s)); c.add(new T.QuadraticBezierCurve3(s, P[i], e)); p = e; } c.add(new T.LineCurve3(p, P[P.length - 1])); return c;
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
  const tube = new T.Mesh(new T.TubeGeometry(path, Math.min(220, Math.ceil(L * 1.6)), R, 10), mat); tube.castShadow = true; G.add(tube);
  const k = new Kit(), up = new V3(0, 0, 1), n = Math.max(2, Math.round(L / 7)); for (let i = 0; i <= n; i++) { const s = i / n, p = path.getPointAt(s), t = path.getTangentAt(s), g = new T.CylinderGeometry(R + 0.2, R + 0.2, 0.32, 12); g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new V3(0, 1, 0), t)); k.add(g, '#5d6b6d', p.x, p.y, p.z, 0, 0, 0, true); const gy = Math.max(0, height(p.x, p.z)); if (i % 2 && Math.abs(t.y) < 0.2) { k.box('#8e9694', p.x, gy - 0.6, p.z, 0.4, p.y - gy + 0.5, 0.4); } }
  const m = path.getPointAt(0.5), wheel = new T.Group(); if (!straight) k.cyl('#5d6b6d', m.x, m.y, m.z, 0.16, 1.5, 0.16, 8, true); const w = new T.Mesh(new T.TorusGeometry(0.85, 0.13, 8, 20).rotateX(Math.PI / 2), new T.MeshStandardMaterial({ color: '#c8372d', roughness: 0.4 })); const sp = new T.Mesh(new T.BoxGeometry(1.6, 0.12, 0.14), w.material), s2 = sp.clone(); s2.rotation.y = Math.PI / 2; wheel.add(w, sp, s2); wheel.position.set(m.x, m.y + 1.5, m.z); G.add(k.build()); if (!straight) G.add(wheel);
  scene.add(G); return { G, mat, path, wheel, mid: m, L, tube };
}

/* ---------- start, frame, camera ---------- */
let quality = 1, avg = 16, slow = 0, fast = 0;
function init(canvas, low) {
  renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'default' }); renderer.toneMapping = T.ACESFilmicToneMapping; renderer.localClippingEnabled = true; renderer.toneMappingExposure = 0.86; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFShadowMap; renderer.shadowMap.autoUpdate = false;
  scene = new T.Scene(); scene.fog = new T.FogExp2('#cfe3e2', 0.0021); camera = new T.PerspectiveCamera(38, 1, 1, 1200); camera.position.set(-70, 72, 175);
  controls = new T.OrbitControls(camera, canvas); Object.assign(controls, { enableDamping: true, dampingFactor: 0.07, maxPolarAngle: 1.46, minDistance: 9, maxDistance: 260, zoomSpeed: 0.8, panSpeed: 0.9 }); controls.target.set(0, 4, 10);
  makeTextures();
  Object.assign(MAT, { std: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 }), metal: new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.35 }), glass: new T.MeshPhysicalMaterial({ color: '#e4f4f3', transparent: true, opacity: 0.16, roughness: 0.05, metalness: 0, depthWrite: false }) });
  MAT.land = new T.MeshLambertMaterial({ vertexColors: true }); MAT.land.onBeforeCompile = s => { s.uniforms.dry = dry; s.uniforms.nz = { value: noiseTex }; s.vertexShader = 'varying vec2 lu;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nlu=position.xz;'); s.fragmentShader = 'varying vec2 lu;uniform float dry;uniform sampler2D nz;\n' + s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
    float a=texture2D(nz,lu*.05).g,b=texture2D(nz,lu*.013).r;diffuseColor.rgb*=.62+.5*a+.28*b;float g=smoothstep(-.02,.09,diffuseColor.g-diffuseColor.r);diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.46,.33,.16)*(.55+a*.9),dry*(.25+.55*g));`); };
  addSky(); addLand(); addWater(); addPlants();
  const road = new T.MeshLambertMaterial({ color: '#77736b' }); ribbon([[-108, -26], [-70, -27], [-30, -26], [-26, 0], [-26, 40], [-27, 72], [-50, 76], [-100, 76]], 4.4, road); ribbon([[-26, 21], [-12, 21]], 4, road); ribbon([[16, 21], [40, 21], [76, 21], [78, 60]], 4, road);
  const pm = new T.PMREMGenerator(renderer), es = new T.Scene(), sk = sky.clone(); es.add(sk); setSky(9, 0); scene.environment = pm.fromScene(es, 0, 1, 900).texture; scene.environmentIntensity = 0.45; pm.dispose();
  quality = low ? 0.6 : 1; resize(); return { scene, camera, controls, renderer };
}
function resize() { const w = innerWidth, h = innerHeight; renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.5) * quality); renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w < h ? 58 : 38; camera.updateProjectionMatrix(); }
const hooks = [];
function frame(dt, real) {
  time.value += dt; controls.update(); const t = controls.target; t.set(clamp(t.x, -110, 110), clamp(t.y, 0, 28), clamp(t.z, -110, 110)); const g = Math.max(height(camera.position.x, camera.position.z), 0) + 1.6; if (camera.position.y < g) camera.position.y = g;
  for (const h of hooks) h(dt, time.value); if (shadowDirty > 0) { renderer.shadowMap.needsUpdate = true; shadowDirty--; }
  renderer.render(scene, camera);
  if (real) { // lower the resolution by itself when the graphics chip is struggling, raise it again when it is not
    avg += (real - avg) * 0.05; if (avg > 40) { slow++; fast = 0; } else if (avg < 24) { fast++; slow = 0; } else slow = fast = 0;
    if (slow > 70 && quality > 0.5) { quality -= 0.15; slow = 0; avg = 30; resize(); } if (fast > 500 && quality < 1) { quality = Math.min(1, quality + 0.1); fast = 0; resize(); }
  }
}
function fly(pos, tgt, s = 1.8) { gsap.killTweensOf([camera.position, controls.target]); const f = innerWidth < 700 ? 1.25 : 1, a = new V3(...tgt), b = new V3(...pos).sub(a).multiplyScalar(f).add(a); gsap.to(camera.position, { x: b.x, y: b.y, z: b.z, duration: s, ease: 'power3.inOut' }); gsap.to(controls.target, { x: a.x, y: a.y, z: a.z, duration: s, ease: 'power3.inOut' }); }
return { init, frame, resize, fly, setSky, height, riverX, levelY, Kit, MAT, makePipe, canvasTex, hooks, time, rnd, C, V3, DAMZ, LEVEL1, POND_AT, FIELDS, fieldU, fieldWet, sunDir, horizon, get noise() { return noiseTex; }, get normal() { return normalTex; }, get quality() { return quality; }, water: { get river() { return river; }, get lake() { return lake; }, get pond() { return pond; } }, touchShadows(n = 3) { shadowDirty = Math.max(shadowDirty, n); }, get scene() { return scene; }, get camera() { return camera; }, get controls() { return controls; }, get renderer() { return renderer; } };
})();
