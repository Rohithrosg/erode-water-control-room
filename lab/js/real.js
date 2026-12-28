/* Real view: walk on the ground, fly a drone, ride a waste truck, float in a round boat.
   Also the lights of the night, rain, and the "Best" picture (soft corner shadows, glow, colour).
   Everything here is only for looking. It never changes the water numbers. */
'use strict';
let Real;
function makeReal() {
const T = THREE, { V3, height, time, night, SIP, DUMP, hash, lerp } = World, clamp = (v, a, b) => Math.max(a, Math.min(b, v)), FC = Stage.FC;
const scene = World.scene, camera = World.camera, renderer = World.renderer;

/* ---------- lamps ---------- */
const lampMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { n: night, t: time, px: { value: 1 }, fd: { value: 0.0008 } },
  vertexShader: `attribute vec4 lamp;uniform float n,t,px,fd;varying vec3 c;void main(){vec4 m=modelViewMatrix*vec4(position,1.);float d=-m.z;gl_Position=projectionMatrix*m;float s=lamp.w*px/max(d,.1);gl_PointSize=clamp(s,1.6,90.);
    float far=min(1.,s/1.6);c=lamp.rgb*n*(.35+.65*far)*exp(-fd*fd*d*d*.35)*(.94+.06*sin(t*7.+position.x*3.));if(n<.02)gl_Position=vec4(2.,2.,2.,1.);}`,
  fragmentShader: `varying vec3 c;void main(){float r=length(gl_PointCoord-.5)*2.;float a=exp(-r*r*22.)*2.2+exp(-r*4.2)*.42*(1.-smoothstep(.75,1.,r));gl_FragColor=vec4(c*a,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    }` });
const poolTex = World.canvasTex(64, 64, (x, w) => { const g = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); g.addColorStop(0, '#fff'); g.addColorStop(0.35, '#777'); g.addColorStop(1, '#000'); x.fillStyle = g; x.fillRect(0, 0, w, w); });
const poolMat = new T.MeshBasicMaterial({ map: poolTex, transparent: true, depthWrite: false, blending: T.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
const WARM = [1, 0.62, 0.27], WHITE = [0.8, 0.92, 1], AMBER = [1, 0.5, 0.16];
function lamps(list, pools) { // list: [x, y, z, colour, size]
  const G = new T.Group(), g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(list.flatMap(l => l.slice(0, 3)), 3)); g.setAttribute('lamp', new T.Float32BufferAttribute(list.flatMap(l => [...l[3], l[4]]), 4)); const p = new T.Points(g, lampMat); p.frustumCulled = false; p.renderOrder = 6; G.add(p);
  if (pools) { const m = new T.InstancedMesh(new T.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat, pools.length), M = new T.Matrix4(), c = new T.Color(); pools.forEach(([x, y, z, r, k], i) => { m.setMatrixAt(i, M.makeScale(r, 1, r).setPosition(x, y, z)); m.setColorAt(i, c.setRGB(...k)); }); m.frustumCulled = false; m.renderOrder = 2; G.add(m); }
  scene.add(G); return G;
}
// Towns: one lamp for many of the built-up cells of the land cover map, so real towns shine at night.
const city = (() => { const A = World.arrays, L = []; for (let j = 0; j < A.NZ; j++) for (let i = 0; i < A.NX; i++) { const b = A.builtA[j * A.NX + i]; if (b < 3) continue; const h = hash(i * 1.3, j * 0.7), h2 = hash(j + 7, i - 3); if (h > b / 15 * 0.3) continue; const x = A.X0 + (i + h2 - 0.5) * A.U, z = A.Z0 + (j + hash(i, j + 11) - 0.5) * A.U, y = height(x, z); if (y < 0.3) continue; L.push([x, y + 2.6, z, h2 > 0.84 ? WHITE : h2 > 0.5 ? AMBER : WARM, 1.5 + h2 * 1.5]); } return lamps(L); })();
const grid = (L, P, x, y, z, c, s, py, r) => { L.push([x, y, z, c, s]); P.push([x, py, z, r, c.map(k => k * 0.55)]); };
const works = { flt: (() => { const L = [], P = []; for (let x = -84; x <= 90; x += 14.5) for (const s of [-1, 1]) grid(L, P, FC.x + x, FC.y + 8.4, FC.z + s * 23.4, WARM, 5, FC.y + 5.3, 13); for (const s of [-19, -7, 7, 19]) L.push([FC.x - 97.5, FC.y + 11, FC.z + s, WARM, 6]); return lamps(L, P); })(),
  dump: (() => { const L = [], P = []; for (const x of [-61, -21, 21, 61]) for (const z of [-40, -14, 14, 40]) grid(L, P, DUMP.x + x, DUMP.y + 8.5, DUMP.z + z, WHITE, 6, DUMP.y + 0.35, 24); return lamps(L, P); })(),
  sip: (() => { const L = [], P = []; for (const x of [-88, -44, 0, 44, 88]) for (const z of [-48, -5, 44]) grid(L, P, SIP.x + x, SIP.y + 7, SIP.z + z, AMBER, 6, SIP.y + 0.5, 26); return lamps(L, P); })(),
  vil: (() => { const L = [], P = []; for (const [x, z] of Stage.V5) for (let i = 0; i < 4; i++) { const a = i * 1.6 + x, X = x + Math.cos(a) * 13, Z = z + Math.sin(a) * 13, y = height(X, Z); grid(L, P, X, y + 4.4, Z, WARM, 4, y + 0.4, 12); } return lamps(L, P); })(),
  dams: lamps('MBA'.split('').flatMap(k => { const D = Stage.DAM[k], L = []; D.G.updateMatrixWorld(true); const b = new T.Box3().setFromObject(D.G), n = 9; for (let i = 0; i < n; i++) L.push([lerp(b.min.x, b.max.x, (i + 0.5) / n), b.max.y + 0.4, (b.min.z + b.max.z) / 2, WARM, 6]); D.lampN = n; return Number.isFinite(b.min.x) ? L : []; })) };
works.dams.visible = false; // dams are drawn from their own place in the frame step
// Lamps on the dams and on the moving trucks change place, so they have their own small list.
const MAXL = 90, dyn = (() => { const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(MAXL * 3), 3)); g.setAttribute('lamp', new T.BufferAttribute(new Float32Array(MAXL * 4), 4)); const p = new T.Points(g, lampMat); p.frustumCulled = false; p.renderOrder = 6; scene.add(p); return p; })();
const beams = new T.InstancedMesh(new T.PlaneGeometry(7, 15).rotateX(-Math.PI / 2), poolMat, 12); beams.frustumCulled = false; beams.renderOrder = 2; beams.count = 0; scene.add(beams);
const v = new V3(), M4 = new T.Matrix4();
function runLamps() {
  const n = night.value, on = n > 0.02; city.visible = on; for (const k in works) if (k !== 'dams') works[k].visible = on; dyn.visible = beams.visible = on; poolMat.opacity = n * 0.6; lampMat.uniforms.px.value = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360); lampMat.uniforms.fd.value = scene.fog.density; if (!on) return;
  works.flt.visible = Stage.FL.built; works.dump.visible = Stage.WS.built; const P = dyn.geometry.attributes.position, L = dyn.geometry.attributes.lamp; let i = 0, b = 0; const put = (p, c, s) => { if (i < MAXL) { P.setXYZ(i, p.x, p.y, p.z); L.setXYZW(i++, c[0], c[1], c[2], s); } };
  for (const k of 'MBA') { const D = Stage.DAM[k]; if (!D.V || !Stage.ent['D' + k] || Stage.ent['D' + k].empty) continue; for (let j = -4; j <= 4; j++) put(v.set(j * 7.5, 26.5, 0).applyMatrix4(D.G.matrixWorld), WARM, 6); }
  for (const t of Stage.WS.trucks) { if (!t.G.visible || !Stage.WS.built) continue; for (const s of [-0.85, 0.85]) { put(v.set(s, 1.3, 4.6).applyMatrix4(t.G.matrixWorld), WHITE, 3); put(v.set(s, 1.2, -4.9).applyMatrix4(t.G.matrixWorld), [1, 0.06, 0.03], 1.6); } if (b < 12) beams.setMatrixAt(b++, M4.makeTranslation(0, 0.15, 11).premultiply(t.G.matrixWorld)); }
  dyn.geometry.setDrawRange(0, i); P.needsUpdate = L.needsUpdate = true; beams.count = b; beams.instanceMatrix.needsUpdate = true;
}

/* ---------- rain: short lines that fall around the camera, wrapped in a box ---------- */
const rain = (() => {
  const N = 5200, p = new Float32Array(N * 6), e = new Float32Array(N * 2); for (let i = 0; i < N; i++) { const x = hash(i, 1), y = hash(i, 2), z = hash(i, 3); p.set([x, y, z, x, y, z], i * 6); e[i * 2 + 1] = 1; }
  const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(p, 3)); g.setAttribute('e', new T.BufferAttribute(e, 1));
  const l = new T.LineSegments(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: time, k: World.wet, n: night }, vertexShader: `attribute float e;uniform float t,k;varying float a;void main(){vec3 B=vec3(46.,34.,46.),s=position*B;s.y-=t*(58.+position.x*16.);s.x+=t*5.;vec3 w=mod(s-cameraPosition,B)-B*.5+cameraPosition;w+=e*vec3(-.13,1.5,0.);vec4 m=viewMatrix*vec4(w,1.);gl_Position=projectionMatrix*m;a=(1.-e)*k*smoothstep(1.,4.,-m.z)*(1.-smoothstep(12.,24.,-m.z))*step(position.z,k);}`,
    fragmentShader: `uniform float n;varying float a;void main(){gl_FragColor=vec4(mix(vec3(.82,.88,.92),vec3(.3,.36,.44),n),a*.5);}` })); l.frustumCulled = false; l.renderOrder = 7; l.visible = false; scene.add(l); return l;
})();

/* ---------- ways to move ---------- */
const boat = (() => { // parisal: the round basket boat of the Cauvery
  const G = new T.Group(), out = new T.MeshStandardMaterial({ color: '#4a3524', roughness: 0.9, side: T.DoubleSide }), rim = new T.MeshStandardMaterial({ color: '#b08648', roughness: 0.8 }); const w = World.canvasTex(256, 128, (x, a, b) => { x.fillStyle = '#6d4d2b'; x.fillRect(0, 0, a, b); for (let i = 0; i < 32; i++) for (let j = 0; j < 16; j++) { x.fillStyle = (i + j) % 2 ? '#a37d48' : '#7d5a32'; x.fillRect(i * 8 + 1, j * 8 + 1, 6, 6); } }, 3, 1), inn = new T.MeshStandardMaterial({ map: w, roughness: 0.9, side: T.BackSide });
  const bowl = new T.SphereGeometry(1.7, 30, 10, 0, 6.2832, 1.75, 1.0); const a = new T.Mesh(bowl, out), c = new T.Mesh(bowl.clone().scale(0.97, 0.97, 0.97), inn), r = new T.Mesh(new T.TorusGeometry(1.68, 0.1, 8, 34).rotateX(Math.PI / 2), rim); r.position.y = -0.3; const fl = new T.Mesh(new T.CircleGeometry(1.05, 26).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ map: w, roughness: 0.95 })); fl.position.y = -1.28; const s = new T.Mesh(new T.BoxGeometry(2.7, 0.1, 0.5), rim); s.position.y = -0.62;
  const o = new T.Mesh(new T.CylinderGeometry(0.045, 0.045, 3.2, 6).rotateZ(1.25), rim); o.position.set(1.7, 0.05, -0.2); const bl = new T.Mesh(new T.BoxGeometry(0.75, 0.05, 0.32).rotateZ(-0.32), rim); bl.position.set(3.2, -0.45, -0.2); [a, c, r, fl, s, o, bl].forEach(m => { m.castShadow = true; G.add(m); }); G.oar = [o, bl]; G.visible = false; scene.add(G); return G;
})();
const F = { mode: null, p: new V3(), yaw: 0, pitch: 0, fov: 60, near: 0.25, scat: 300, dist: 230 }, key = new Set(), stick = { x: 0, y: 0, up: 0 }; let mine = null, vel = new V3(), bob = 0, ahead = 0, look = [0, 0], back = 11, truckYaw = null, route = null, along = 0, spd = 0;
// Height of the floor to stand on: the filter has a walkway, the waste site a flat yard, and small rivers can be crossed on foot.
function floor(x, z) { let h = Math.max(height(x, z), 0.15); for (const [a, b] of [[13, 0], [-13, 0], [0, 13], [0, -13]]) h = Math.max(h, Math.min(h + 3.5, height(x + a, z + b) - 1.1)); if (Stage.FL.built && Math.abs(z - FC.z) < 26 && Math.abs(x - FC.x) < 97) h = Math.max(h, FC.y + 5.2); if (Math.abs(x - DUMP.x) < 66 && Math.abs(z - DUMP.z) < 46) h = Math.max(h, DUMP.y + 0.2); return h; }
const EYE = 1.75;
function start(mode) {
  const from = F.mode, c = World.cam; if (mode === 'truck' && !(Stage.WS.built && Stage.view.trucks > 0)) return 'Build the waste site and send some trucks first.'; if (mode === 'boat' && !World.river.chb) return 'No river here.';
  World.stop(); boat.visible = false; look = [0, 0]; vel.set(0, 0, 0); spd = 0; if (!from) { F.p.copy(camera.position); F.yaw = c.yaw; F.pitch = c.pitch; }
  if (mode === 'walk') { let x = from ? F.p.x : c.x, z = from ? F.p.z : c.z; if (from === 'drone') { x = F.p.x; z = F.p.z; } if (c.dist > 750 && !from) { x = FC.x - 88; z = FC.z + 34; F.yaw = -0.62; } x = clamp(x, -1870, 1890); F.p.set(x, floor(x, z) + EYE, z); F.pitch = 0.04; F.fov = 62; }
  if (mode === 'drone') { if (from && from !== 'drone') F.p.y += 14; if (c.dist > 750 && !from) { F.p.set(FC.x - 120, FC.y + 42, FC.z + 78); F.yaw = -0.75; F.pitch = 0.3; } F.fov = 58; }
  if (mode === 'truck') { back = 16; mine = null; truckYaw = null; F.fov = 55; }
  if (mode === 'boat') { const r = World.river, P = []; for (const [id, a] of [['n2', 0], ['chb', 0]]) { if (id === 'n2') continue; const q = r[id]; for (let i = a; i < q.x.length; i++) P.push(new V3(q.x[i], q.y[i], q.z[i])); } route = new T.CatmullRomCurve3(P, false, 'centripetal'); route.arcLengthDivisions = 500; route.L = route.getLength(); along = 55; back = 8; F.fov = 58; boat.visible = true; }
  F.mode = mode; key.clear(); stick.x = stick.y = stick.up = 0; World.free = F; World.aspect(); step(0.001); return '';
}
function stop() {
  if (!F.mode) return; const y = Math.max(8, F.p.y - Math.max(0, height(F.p.x, F.p.z))), d = clamp(y / Math.max(0.12, Math.sin(clamp(F.pitch, 0.12, 1.4))), 18, 420), c = Math.cos(clamp(F.pitch, 0.12, 1.4)) * d; F.mode = null; World.free = null; boat.visible = false;
  Object.assign(World.cam, { x: F.p.x - Math.sin(F.yaw) * c, z: F.p.z - Math.cos(F.yaw) * c, dist: d, yaw: F.yaw, pitch: clamp(F.pitch, 0.12, 1.4) }); Object.assign(World.want, World.cam); World.aspect(); World.go({ dist: Math.max(110, d), pitch: 0.5 }, 1.2);
}
// Drag looks around. In the truck and the boat it swings the camera, and it swings back by itself.
F.look = (dx, dy) => { if (F.mode === 'truck' || F.mode === 'boat') { look[0] = clamp(look[0] + dx * 0.005, -3.1, 3.1); look[1] = clamp(look[1] + dy * 0.004, -0.35, 0.9); return; } F.yaw += dx * 0.0034 * F.fov / 60; F.pitch = clamp(F.pitch - dy * 0.0034 * F.fov / 60, F.mode === 'walk' ? -1.2 : -0.9, 1.45); };
F.zoom = f => { if (F.mode === 'truck' || F.mode === 'boat') back = clamp(back * f, F.mode === 'boat' ? 4.6 : 8, 42); else { F.fov = clamp(F.fov * Math.sqrt(f), 24, 72); World.aspect(); } };
const K = (...a) => a.some(k => key.has(k));
function step(dt) {
  runLamps(); rain.visible = World.wet.value > 0.02; if (!F.mode) return;
  const fx = -Math.sin(F.yaw), fz = -Math.cos(F.yaw); let mx = (K('KeyD') ? 1 : 0) - (K('KeyA') ? 1 : 0) + stick.x, mz = (K('KeyW', 'ArrowUp') ? 1 : 0) - (K('KeyS', 'ArrowDown') ? 1 : 0) - stick.y; const tn = (K('ArrowLeft') ? 1 : 0) - (K('ArrowRight') ? 1 : 0), run = K('ShiftLeft', 'ShiftRight'); F.yaw += tn * dt * 1.5; const l = Math.hypot(mx, mz); if (l > 1) { mx /= l; mz /= l; }
  if (F.mode === 'walk' || F.mode === 'drone') {
    const g = floor(F.p.x, F.p.z), high = F.p.y - g, s = F.mode === 'walk' ? (run ? 24 : 9) : (12 + high * 0.75) * (run ? 2.6 : 1), up = F.mode === 'drone' ? (K('KeyE', 'Space') ? 1 : 0) - (K('KeyQ', 'KeyC') ? 1 : 0) + stick.up : 0; v.set((fx * mz - fz * mx) * s, up * (8 + high * 0.5), (fz * mz + fx * mx) * s); vel.lerp(v, 1 - Math.exp(-dt * (F.mode === 'walk' ? 9 : 3.2)));
    F.p.x = clamp(F.p.x + vel.x * dt, -1880, 1900); F.p.z = clamp(F.p.z + vel.z * dt, -1040, 1150); const g2 = floor(F.p.x, F.p.z); if (F.mode === 'walk') { const sp = Math.hypot(vel.x, vel.z); bob += dt * (3.2 + sp * 0.55); const y = g2 + EYE + Math.sin(bob * 1.55) * 0.045 * Math.min(1, sp / 6); F.p.y += (y - F.p.y) * (1 - Math.exp(-dt * 10)); } else F.p.y = clamp(F.p.y + vel.y * dt, g2 + 1.6, 900);
    F.dist = F.mode === 'walk' ? 230 : clamp(200 + high * 1.4, 200, 1200); F.scat = F.mode === 'walk' ? 290 : clamp(300 + high * 2.4, 300, 760);
  } else if (F.mode === 'truck') {
    const W = Stage.WS, L = W.trucks.slice(0, Stage.view.trucks), gap = t => Math.min(99, ...L.filter(o => o !== t).map(o => o.G.position.distanceTo(t.G.position))); if (!L.includes(mine)) mine = L.reduce((a, t) => a && gap(a) >= gap(t) ? a : t, null); const k = mine; if (!k) { msg = 'The trucks have stopped.'; stop(); return; } const G = k.G, r = G.rotation.y; if (truckYaw === null) { truckYaw = r; } let d = (r - truckYaw) % 6.2832; if (d > Math.PI) d -= 6.2832; if (d < -Math.PI) d += 6.2832; truckYaw += d * (1 - Math.exp(-dt * 1.7)); const a = truckYaw + Math.PI + 0.3 + look[0], e = 0.42 + look[1]; F.p.set(G.position.x + Math.sin(a) * Math.cos(e) * back, 0, G.position.z + Math.cos(a) * Math.cos(e) * back); F.p.y = Math.max(G.position.y + 2.2 + Math.sin(e) * back, height(F.p.x, F.p.z) + 1); F.yaw = a; F.pitch = Math.atan2(F.p.y - G.position.y - 3.2, Math.cos(e) * back); F.dist = 230; F.scat = 300; relax(dt);
  } else {
    spd += ((K('ShiftLeft') ? 17 : 7.5) * (1 + mz * 0.8) - spd) * Math.min(1, dt); along += spd * dt; if (along > route.L - 10) along = 10; const u = along / route.L, p = route.getPointAt(u), q = route.getPointAt(Math.min(1, u + 9 / route.L)), t = time.value; const r = World.river.chb, y = p.y + r.mesh.position.y; boat.position.set(p.x, y + 1.02 + Math.sin(t * 1.3) * 0.05, p.z); boat.rotation.set(Math.sin(t * 1.1) * 0.03, Math.atan2(p.x - q.x, p.z - q.z) + Math.sin(t * 0.4) * 0.25, Math.sin(t * 0.9) * 0.035); boat.oar.forEach(o => { o.rotation.y = Math.sin(t * 1.8) * 0.35; });
    let h = Math.atan2(p.x - q.x, p.z - q.z); if (truckYaw === null || dt > 0.5) truckYaw = h; let d = (h - truckYaw) % 6.2832; if (d > Math.PI) d -= 6.2832; if (d < -Math.PI) d += 6.2832; truckYaw += d * (1 - Math.exp(-dt * 1.6)); const a = truckYaw + look[0], e = 0.3 + look[1]; F.p.set(p.x + Math.sin(a) * Math.cos(e) * back, y + 0.9 + Math.sin(e) * back, p.z + Math.cos(a) * Math.cos(e) * back); F.p.y = Math.max(F.p.y, height(F.p.x, F.p.z) + 0.9); F.yaw = a; F.pitch = Math.atan2(F.p.y - y - 1.5, Math.cos(e) * back); F.dist = 230; F.scat = 290; relax(dt);
  }
}
let held = false, msg = ''; const relax = dt => { if (!held) { const k = Math.exp(-dt * 0.5); look[0] *= k; look[1] *= k; } };

/* ---------- "Best" picture: soft shadows in corners, glow, light colour work ---------- */
const POST = (() => {
  let on = false, rt = null, ao, bl, W = 0, H = 0; const cam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), sc = new T.Scene(), quad = new T.Mesh(new T.PlaneGeometry(2, 2)); quad.frustumCulled = false; sc.add(quad); const VS = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', mk = (fs, un, extra) => new T.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms: un, depthTest: false, depthWrite: false, ...extra });
  const nf = { value: new T.Vector2() }, inv = { value: new T.Vector2() }, px = { value: new T.Vector2() }, LIN = 'float lin(vec2 p){float z=texture2D(dp,p).r;return nf.x*nf.y/(nf.y-z*(nf.y-nf.x));}';
  const mAO = mk(`varying vec2 u;uniform sampler2D dp;uniform vec2 nf,iv,px;${LIN}
    vec3 P(vec2 p){float z=lin(p);return vec3((p*2.-1.)*iv*z,-z);}
    void main(){vec3 p=P(u);float z=-p.z;if(z>1400.){gl_FragColor=vec4(1.);return;}vec3 a=P(u+vec2(px.x,0.))-p,b=p-P(u-vec2(px.x,0.)),c=P(u+vec2(0.,px.y))-p,d=p-P(u-vec2(0.,px.y));vec3 n=normalize(cross(abs(a.z)<abs(b.z)?a:b,abs(c.z)<abs(d.z)?c:d));
      float R=clamp(z*.022,.45,5.),r0=fract(52.9829*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))))*6.283,o=0.;for(int i=0;i<10;i++){float f=(float(i)+.6)/10.,an=r0+float(i)*2.4;vec2 s=vec2(cos(an),sin(an))*sqrt(f)*R/(z*iv)*.5;vec3 q=P(u+s)-p;float l=length(q);o+=max(0.,dot(q/max(l,1e-4),n)-.12)*(1.-smoothstep(R*.6,R*1.7,l));}
      float k=1.-clamp(o*.21,0.,.78);gl_FragColor=vec4(mix(k,1.,smoothstep(700.,1400.,z)));}`, { dp: { value: null }, nf, iv: inv, px });
  const mB = mk(`varying vec2 u;uniform sampler2D tx;uniform vec2 dir;uniform float first,lo;void main(){vec3 c=vec3(0.);float w=0.;for(int i=-6;i<=6;i++){float g=exp(-float(i*i)*.075);vec3 q=texture2D(tx,u+dir*float(i)).rgb;if(first>.5){q=min(q,vec3(12.));float m=max(q.r,max(q.g,q.b));q*=smoothstep(lo,lo*1.9,m);}c+=q*g;w+=g;}gl_FragColor=vec4(c/w,1.);}`, { tx: { value: null }, dir: { value: new T.Vector2() }, first: { value: 1 }, lo: { value: 1 } });
  const mOut = mk(`varying vec2 u;uniform sampler2D tx,ao,b1,dp;uniform vec2 nf,px;uniform float n,wet;${LIN}
    void main(){vec3 c=texture2D(tx,u).rgb;float z=lin(u),o=0.,w=0.;for(int j=-2;j<2;j++)for(int i=-2;i<2;i++){vec2 q=u+(vec2(float(i),float(j))+.5)*px;float k=1./(1.+abs(lin(q)-z)*16./max(z*.1,1.));o+=texture2D(ao,q).r*k;w+=k;}c*=mix(vec3(1.),mix(vec3(.05,.07,.13),vec3(1.),o/w),.92);
    c+=texture2D(b1,u).rgb*mix(.16,.62,n);vec2 v=u-.5;c*=1.-dot(v,v)*.42;float l=dot(c,vec3(.2126,.7152,.0722));c=mix(vec3(l),c,mix(1.1,.96,wet));gl_FragColor=vec4(c,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    gl_FragColor.rgb+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.9898,78.233)))*43758.5453)-.5)/255.;}`, { tx: { value: null }, ao: { value: null }, b1: { value: null }, dp: { value: null }, nf, px, n: night, wet: World.wet });
  const free = () => { if (rt) { rt.depthTexture.dispose(); [rt, ao, ...bl].forEach(r => r.dispose()); rt = null; } };
  function size(w, h) { free(); W = w; H = h; rt = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples: 4 }); rt.depthTexture = new T.DepthTexture(w, h, T.UnsignedIntType); const o = { depthBuffer: false }; ao = new T.WebGLRenderTarget(Math.ceil(w / 2), Math.ceil(h / 2), o); bl = [0, 1].map(() => new T.WebGLRenderTarget(Math.ceil(w / 4), Math.ceil(h / 4), { ...o, type: T.HalfFloatType })); }
  const pass = (m, to) => { quad.material = m; renderer.setRenderTarget(to); renderer.render(sc, cam); };
  function render() {
    const c = renderer.domElement; if (!rt || W !== c.width || H !== c.height) size(c.width, c.height); const sh = renderer.shadowMap.needsUpdate; renderer.setRenderTarget(rt); renderer.shadowMap.needsUpdate = sh; renderer.render(scene, camera); const t = Math.tan(camera.fov * Math.PI / 360); nf.value.set(camera.near, camera.far); inv.value.set(t * camera.aspect, t); px.value.set(1 / ao.width, 1 / ao.height); mAO.uniforms.dp.value = mOut.uniforms.dp.value = rt.depthTexture; pass(mAO, ao);
    const U = mB.uniforms; U.lo.value = lerp(1.15, 0.5, night.value); U.tx.value = rt.texture; U.first.value = 1; U.dir.value.set(1.3 / bl[0].width, 0); pass(mB, bl[0]); U.tx.value = bl[0].texture; U.first.value = 0; U.dir.value.set(0, 1.3 / bl[0].height); pass(mB, bl[1]); mOut.uniforms.tx.value = rt.texture; mOut.uniforms.ao.value = ao.texture; mOut.uniforms.b1.value = bl[1].texture; pass(mOut, null);
  }
  return { get on() { return on; }, set(v) { on = v; World.post = v ? render : null; if (!v) free(); } };
})();
// Picture: 'auto' turns "Best" on when the computer is fast enough and off again when it is not.
let pic = 'auto', good = 0; const setPic = p => { pic = p; good = 0; POST.set(p === 'best'); };
function watch(ms) { if (pic !== 'auto' || !ms || document.hidden) return; const a = World.avg; if (!POST.on) { if (good >= 0) { good = a < 19 && World.quality >= 1 ? good + 1 : 0; if (good > 240) POST.set(true); } } else if (a > 27) { if (++good > 300) { POST.set(false); good = -1; } } else good = 240; }
return { start, stop, step, watch, setPic, key, stick, F, floor, get mode() { return F.mode; }, get pic() { return pic; }, get best() { return POST.on; }, set held(x) { held = x; }, get msg() { const m = msg; msg = ''; return m; } };
}
