"""Water Lab models, built in Blender (bpy). Bevels, smooth shading by angle and baked ambient occlusion.
Writes js/models.js for the website and water-lab-models.blend / .glb for editing. Y is up, 1 unit is about 1.5 m."""
import bpy, bmesh, math, random, sys, json, base64
import numpy as np
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree
OUT = sys.argv[1]; random.seed(4)
pi = math.pi
def lin(h): h = h.lstrip('#'); return [((int(h[i:i+2], 16)/255+0.055)/1.055)**2.4 if int(h[i:i+2], 16) > 10 else int(h[i:i+2], 16)/255/12.92 for i in (0, 2, 4)]
class M:
    def __init__(s, name, maxedge=2.6, ao=4.0, ground=True): s.name, s.parts, s.maxedge, s.ao, s.ground = name, [], maxedge, ao, ground; ALL.append(s)
    def _add(s, bm, c, mat, bevel, m, soft=38):
        if bevel:
            es = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.6]
            if es: bmesh.ops.bevel(bm, geom=es, offset=bevel, segments=1, affect='EDGES', clamp_overlap=True)
        bm.transform(m); s.parts.append((bm, lin(c), mat, soft)); return s
    def box(s, c, x, y, z, w, h, d, ry=0, b=0.06, mat='std', rx=0, rz=0):
        bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bm.transform(Matrix.Diagonal((w, h, d, 1)))
        return s._add(bm, c, mat, min(b, w*.3, h*.3, d*.3), Matrix.Translation((x, y+h/2, z)) @ Euler((rx, ry, rz)).to_matrix().to_4x4())
    def cyl(s, c, x, y, z, r, h, r2=None, seg=20, b=0.05, mat='std', axis='y', cap=True):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=cap, segments=seg, radius1=r, radius2=r if r2 is None else max(r2, .001), depth=h)
        R = {'y': Matrix.Rotation(-pi/2, 4, 'X'), 'x': Matrix.Rotation(pi/2, 4, 'Y'), 'z': Matrix.Identity(4)}[axis]
        return s._add(bm, c, mat, b if cap else 0, Matrix.Translation((x, y+(h/2 if axis == 'y' else 0), z)) @ R)
    def ball(s, c, x, y, z, r, sy=1, sub=2, mat='std', noise=0):
        bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
        if noise:
            for v in bm.verts: v.co *= 1 + random.uniform(-noise, noise)
        return s._add(bm, c, mat, 0, Matrix.Translation((x, y, z)) @ Matrix.Diagonal((1, sy, 1, 1)), 80)
    def ext(s, c, pts, length, x=0, y=0, z=0, ry=0, b=0.05, mat='std', soft=38):
        """Profile [(u, y)] pushed out along the other horizontal axis. ry=0: u is x, length is along z."""
        bm = bmesh.new(); a = [bm.verts.new((u, v, -length/2)) for u, v in pts]; f = bm.faces.new(a); r = bmesh.ops.extrude_face_region(bm, geom=[f]); bmesh.ops.translate(bm, vec=(0, 0, length), verts=[g for g in r['geom'] if isinstance(g, bmesh.types.BMVert)]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return s._add(bm, c, mat, b, Matrix.Translation((x, y, z)) @ Matrix.Rotation(ry, 4, 'Y'), soft)
    def lathe(s, c, pts, x=0, y=0, z=0, seg=24, mat='std', soft=50):
        bm = bmesh.new(); vs = [[bm.verts.new((r*math.cos(2*pi*i/seg), h, r*math.sin(2*pi*i/seg))) for i in range(seg)] for r, h in pts]
        for a, b_ in zip(vs, vs[1:]):
            for i in range(seg): bm.faces.new((a[i], b_[i], b_[(i+1) % seg], a[(i+1) % seg]))
        return s._add(bm, c, mat, 0, Matrix.Translation((x, y, z)), soft)
    def tube(s, c, pts, r, seg=8, mat='metal', r2=None):
        P = [Vector(p) for p in pts]; bm = bmesh.new(); rings = []
        for i, p in enumerate(P):
            t = (P[min(i+1, len(P)-1)]-P[max(i-1, 0)]).normalized(); u = t.orthogonal().normalized() if i == 0 else (u - t*u.dot(t)).normalized(); w = t.cross(u); q = r if r2 is None else r+(r2-r)*i/(len(P)-1)
            rings.append([bm.verts.new(p+(u*math.cos(2*pi*k/seg)+w*math.sin(2*pi*k/seg))*q) for k in range(seg)])
        for a, b_ in zip(rings, rings[1:]):
            for k in range(seg): bm.faces.new((a[k], a[(k+1) % seg], b_[(k+1) % seg], b_[k]))
        bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1]); return s._add(bm, c, mat, 0, Matrix.Identity(4), 50)
    def rail(s, x0, z0, x1, z1, y, c='#e0b23a', h=1.0):
        n = max(1, round(math.hypot(x1-x0, z1-z0)/1.6))
        for i in range(n+1): t = i/n; s.tube(c, [(x0+(x1-x0)*t, y, z0+(z1-z0)*t), (x0+(x1-x0)*t, y+h, z0+(z1-z0)*t)], .045, 5)
        for k in (.55, 1): s.tube(c, [(x0, y+h*k, z0), (x1, y+h*k, z1)], .045, 5)
        return s
    def quadsheet(s, c, rows, mat='std', soft=60):
        bm = bmesh.new(); V = [[bm.verts.new(p) for p in r] for r in rows]
        for a, b_ in zip(V, V[1:]):
            for i in range(len(a)-1): bm.faces.new((a[i], a[i+1], b_[i+1], b_[i]))
        return s._add(bm, c, mat, 0, Matrix.Identity(4), soft)
ALL = []
CON, CON2, STEEL, DARK, RED, YEL = '#b9b3a4', '#a39c8b', '#8b979b', '#3d484c', '#b5392b', '#e0a92e'
# ---------------- Mettur dam. Upstream is -z. Sill of the flood gates at y 19.5, crest road at 25.
def dam(name, n, blocks, stone='#9b8f77', cap='#b7aa8e', tile='#a8462f'):
    """n flood gates in the middle, solid blocks on both sides. h is half the gated width."""
    h = n*1.6; m = M(name, 3.4, 7)
    for sx in (-1, 1):
        for i in range(blocks):
            w = 6.3; x = sx*(h+2+w/2+i*w); m.ext(['#b3ab98', '#aaa28f', '#b8b09e', '#a69e8c'][i%4], [(2.2, -3), (2.2, 25), (-2.2, 25), (-2.2, 22), (-15, 1.5), (-15, -3)], w-.1, x, 0, 0, pi/2, .1)
            for k in range(1, 6): m.box('#978f7c', x, 25-k*4.0, 2.6+(k*4.0-3)*12.8/20.5 if k*4 > 3 else 2.4, w-.5, .16, .34, b=.03)
        L = blocks*6.3+.4; c = sx*(h+2+L/2-.2); m.box('#c4bdac', c, 24.9, 0, L, .5, 5.4)
        for z in (-2.5, 2.5): m.box('#d5cfbf', c, 25.4, z, L, .95, .32)
    prof = [(-2.4, -3), (-2.4, 17.5), (-1.8, 19), (-.6, 19.5), (.8, 19.3), (2.4, 18.3), (4.2, 16.2), (6.4, 12.9), (8.8, 9), (11, 5.4), (13.2, 2.9), (15.6, 1.9), (18, 2.4), (18, -3)]
    for i in range(n): m.ext(['#aca592', '#a59e8b'][i % 2], [(-a, b) for a, b in prof], 3.17, (i-(n-1)/2)*3.2, 0, 0, pi/2, 0)
    for i in range(n+1):
        x = (i-n/2)*3.2; e = i in (0, n)
        m.ext('#c2bbaa', [(3.4, 12), (3.4, 25), (-3.4, 25), (-4.6, 20), (-6.4, 14)], .62 if not e else 1.1, x, 0, 0, pi/2, .1)
        for z in (-1.1, 1.1): m.box(STEEL, x, 26, z, .3, 4.4, .3, mat='metal', b=.03)
    m.box('#c9c2b1', 0, 24.9, .6, 2*h+1.8, .55, 6)
    for z in (-2.2, 3.4): m.box('#d8d2c2', 0, 25.45, z, 2*h+1.8, .95, .3)
    m.box(STEEL, 0, 30.2, 0, 2*h+1.2, .5, 2.8, mat='metal')
    for i in range(n): x = (i-(n-1)/2)*3.2; m.box('#2f6f8f', x, 30.7, 0, 2.1, 1.1, 1.7, b=.12); m.cyl(YEL, x, 31.0, 1.0, .35, 1.6, axis='x', mat='metal')
    for sx in (-1, 1):
        x = sx*(h+3.7); m.box(stone, x, 17, 0, 4.6, 13.4, 5.4, b=.18); m.box(cap, x, 30.4, 0, 5.4, .7, 6.2, b=.15)
        for dx in (-1.9, 1.9):
            for dz in (-2.2, 2.2): m.box(cap, x+dx, 31.1, dz, .7, 3.4, .7, b=.08)
        m.box(cap, x, 34.5, 0, 5.2, .6, 6, b=.12); m.lathe(tile, [(3.0, 0), (2.7, .8), (1.9, 1.8), (.8, 2.6), (.25, 3), (.12, 4), (0.01, 4.6)], x, 35.1, 0, 20)
        for k in range(3): m.box('#4a4438', x, 19.4+k*3.6, 2.75, 1.1, 1.9, .12, b=0)
        m.ext('#8f8671', [(-2.5, -3), (-2.5, 19), (-7, 14), (-19, 4.6), (-19, -3)], 1.0, sx*(h+.6), 0, 0, pi/2, .1)
        for q in (h+5.6, h+8.6): m.cyl('#5c5748', sx*q, 5.2, 12.4, 1.45, 3.2, axis='z', seg=22); m.cyl(DARK, sx*q, 5.2, 14.05, 1.1, .1, axis='z', seg=22, b=0)
    g = -h+2.1; m.box('#d9d3c4', g, -2, 21.5, 3.6, 28.4, 1.1, b=.12); m.box('#22333a', g, .9, 22.1, 1.5, 22.6, .1, b=0)
    for f in range(0, 121, 10): m.box('#c9261d' if f % 20 == 0 else '#26363c', g-1.25, .93+22.2*f/120, 22.1, .75 if f % 20 == 0 else .45, .16, .08, b=0)
dam('dam', 16, 4); dam('dam9', 9, 6, '#a9714f', '#cfc3a6', '#3f6f7f')
g = M('gate', 9, 2, False); g.box(RED, 0, 0, 0, 2.56, 4.3, .22, b=.03, mat='metal')
for k in range(4): g.box('#8e2a20', 0, .35+k*1.05, .2, 2.5, .22, .26, b=.02, mat='metal')
for x in (-.8, .8): g.box('#8e2a20', x, 0, .2, .18, 4.3, .2, b=.02, mat='metal'); g.box(DARK, x, 4.3, 0, .1, 6, .1, b=0, mat='metal')
# ---------------- factories (footprint 14 x 18, front is +z)
def base(m, c='#b4aa97', w=14.4, d=18): m.box(c, 0, -.4, 0, w, .7, d, b=.08)
def shed(m, wall, roof, x, z, w, h, d, n=4, y=.3):
    m.box(wall, x, y, z, w, h, d, b=.05); m.box('#8b8577', x, y, z, w+.2, .7, d+.2, b=.04); s = d/n
    for i in range(n): zz = z-d/2+(i+.5)*s; m.ext(roof, [(s/2, 0), (-s/2, 0), (-s/2, 2.0)], w+.3, x, y+h, zz, pi/2, .03); m.box('#a9cbd2', x, y+h+.35, zz+s/2-.06, w-.6, 1.25, .1, b=0, rx=0) if i < n else 0
    for i in range(int(w//2.4)): m.box('#31474f', x-w/2+1.5+i*2.4, y+h*.52, z+d/2+.03, 1.4, 1.0, .1, b=0)
    for i in range(int(d//2.6)):
        for sx in (-1, 1): m.box('#31474f', x+sx*(w/2+.03), y+h*.52, z-d/2+1.6+i*2.6, .1, 1.0, 1.4, b=0)
def chimney(m, x, z, h, c='#a5533b'):
    m.cyl(c, x, .3, z, .95, h, .58, 18); 
    for k in (0.93, .8): m.cyl('#e9e3d6', x, .3+h*k, z, .95-.37*k+.05, h*.05, seg=18, b=0)
    m.cyl(DARK, x, .3+h, z, .66, .3, seg=18)
def sump(m): m.box('#8f897b', 3.2, .2, 7.3, 5.4, 1.5, 2.8, b=.08); m.box('#26302f', 3.2, 1.55, 7.3, 4.6, .2, 2.1, b=0); m.cyl(STEEL, 5.6, .2, 7.3, .5, 1.9, mat='metal')
m = M('textile'); base(m); shed(m, '#d8c7a4', '#a8573f', -1, -3, 11.6, 4.6, 10.5, 4); chimney(m, 5.4, -7.2, 13)
for i, c in enumerate(['#8a1f5c', '#1f5c8a', '#c98a1b']): m.cyl('#cfcabd', -5.2+i*2.6, .3, 4.6, 1.05, 2.2, seg=20); m.cyl(c, -5.2+i*2.6, 2.4, 4.6, .92, .18, seg=20, b=0)
for i in range(3): # drying racks with dyed cloth
    m.tube(DARK, [(-6.2+i*2.4, .3, 7.6), (-6.2+i*2.4, 3.4, 7.6)], .07, 6); m.box(['#b3286f', '#2773a8', '#e0a02a'][i], -5+i*2.4, 1.2, 7.6, 1.9, 2.0, .06, b=0)
m.tube(DARK, [(-6.4, 3.35, 7.6), (.9, 3.35, 7.6)], .06, 6); sump(m)
m = M('tannery'); base(m); shed(m, '#c0a88a', '#6d5a48', -1.4, -3.4, 10.8, 4, 9.4, 3); chimney(m, 5.6, -7.2, 10, '#8a6f5a')
for i in range(3):
    m.cyl('#7a5230', -4.6+i*3.0, 2.3, 4.1, 1.5, 2.2, axis='x', seg=22, b=.08); m.box(DARK, -4.6+i*3, .3, 4.1, 2.6, 1.1, 1.6, mat='metal')
    for k in (-.7, .7): m.cyl('#3f2c1b', -4.6+i*3.0+k, 2.3, 4.1, 1.56, .22, axis='x', seg=22, b=0)
for i in range(4): m.box(['#a8713f', '#8a5a30', '#b98654', '#7b4d29'][i], -6+i*1.5, 1.1, 7.7, 1.1, 1.8, .07, b=0)
m.tube(DARK, [(-6.8, 2.95, 7.7), (-.8, 2.95, 7.7)], .06, 6); sump(m)
m = M('chemical'); base(m); shed(m, '#cdd3cf', '#54707a', -3.2, -4.6, 7.2, 5, 7.4, 2)
for x, z, r, h, c in [(3.6, -5.8, 1.9, 7.4, '#e8e6dc'), (3.6, -1.2, 1.9, 5.8, '#d9b23c'), (-4.8, 2.4, 1.5, 4.4, '#e8e6dc'), (-1.2, 2.4, 1.5, 4.4, '#e8e6dc')]:
    m.cyl(c, x, .3, z, r, h, seg=26); m.lathe(c, [(r, 0), (r*.8, .5), (r*.35, .85), (.01, .95)], x, .3+h, z, 26); m.cyl('#b5392b', x, .3+h*.62, z, r+.03, .4, seg=26, b=0)
m.cyl(STEEL, .4, .3, -7.2, .75, 14.5, .6, 16, mat='metal')
for k in range(5): m.cyl(DARK, .4, 2.6+k*2.6, -7.2, .98, .22, seg=16, mat='metal')
m.tube(STEEL, [(.4, 13.6, -7.2), (2.4, 13.6, -7.2), (3.6, 11, -5.8), (3.6, 8.6, -5.8)], .2); m.tube('#b5392b', [(3.6, 5, -1.2), (.6, 5, -1.2), (.6, 3.4, 2.4), (-1.2, 3.4, 2.4)], .16); m.rail(-6.6, 4.6, 0, 4.6, .3); sump(m)
m = M('bleach'); base(m); shed(m, '#e6e8e4', '#7f9aa3', -1, -3.4, 11.4, 4.4, 9.8, 3); chimney(m, 5.8, -7.4, 9, '#c9c4b8')
for i in range(3): m.box('#c4c8c4', -5+i*3, .3, 4.5, 2.5, 1.7, 3, b=.08); m.box('#eef3ef', -5+i*3, 1.85, 4.5, 2.1, .2, 2.6, b=0); m.cyl(STEEL, -5+i*3, 2.6, 4.5, .55, 2.4, axis='x', mat='metal')
sump(m)
m = M('outfall'); m.box('#a39c8b', 0, -2.4, 0, 4.4, 3.4, 5.4, b=.1); m.cyl('#5c5748', 2.2, .1, 0, 1.0, 1.2, axis='x', seg=22); m.box('#dcd3bd', -.4, 1, -1.4, 2, 2.4, 1.8, b=.06); m.box('#2f6f8f', -.4, 3.4, -1.4, 2.4, .2, 2.2, b=.03); m.tube(STEEL, [(-.4, 3.5, -1.4), (-.4, 6.2, -1.4)], .08); m.box('#1f4b66', -.4, 5.2, -1.4, 1.5, .08, 1, rx=.5, b=0)
# ---------------- village and countryside
def house(n, wall, roof, w, d, h=2.7):
    m = M(n, 2.2); m.box('#a98f6c', 0, -.3, 0, w+1.6, .7, d+1.8, b=.06); m.box(wall, 0, .4, 0, w, h, d, b=.05); m.ext(roof, [(-w/2-.9, 0), (w/2+.9, 0), (w/2+.9, .15), (0, 2.1), (-w/2-.9, .15)], d+1.4, 0, .4+h, 0, b=.03)
    for i in range(int((d+1.2)//.7)): m.ext('#00000'+'0' if 0 else roof, [(-w/2-.95, .12), (0, 2.22), (w/2+.95, .12), (0, 2.08)], .16, 0, .4+h, -(d+1.2)/2+.35+i*.7, b=0)
    m.box('#5b3a22', 0, .4, d/2+.03, 1, 1.9, .1, b=0); [m.box('#2e6f73', x, 1.4, d/2+.03, .9, .9, .1, b=0) for x in (-w*.3, w*.3)]; [m.tube('#6b4a2e', [(x, .4, d/2+.8), (x, 3.2, d/2+.6)], .09, 6, 'std') for x in (-w/2, 0-w*.17, w*.17, w/2)]
house('house1', '#f0d9a8', '#a94f33', 6, 5); house('house2', '#a9cfc9', '#8f4630', 5.2, 6); house('house3', '#e8b9a0', '#b0603c', 7, 4.6)
m = M('gopuram', 1.6, 2.4); m.box('#b79f7c', 0, -.3, 0, 13, .8, 10, b=.1); m.box('#caa983', 0, .5, 0, 8.6, 4.2, 5.6, b=.1); m.box('#2c1d14', 0, .5, 2.8, 2, 3.2, .2, b=0)
TC = ['#d9675a', '#4fa3a0', '#e7b84a', '#7fae52', '#d9675a', '#5b8fc0']
for t in range(6):
    w, d, y = 8.2-t*1.0, 5.2-t*.62, 4.7+t*1.75; m.box('#ead9b0', 0, y, 0, w, 1.35, d, b=.05); m.box(TC[t], 0, y+1.35, 0, w+.45, .4, d+.45, b=.1); n = 7-t
    for i in range(n):
        for sz in (-1, 1): x = (i-(n-1)/2)*(w/n); m.box(TC[(t+i+1) % 6], x, y+.1, sz*(d/2+.08), .42, .95, .3, b=.06); m.ball('#f4e3c0', x, y+1.17, sz*(d/2+.1), .2, sub=1)
    m.box('#4a2f20', 0, y+.1, d/2+.05, .7, 1.05, .2, b=0)
m.cyl('#c98a3a', 0, 15.6, 0, 1.05, 2.9, axis='x', seg=18, b=.1); [m.lathe('#e6b530', [(.3, 0), (.34, .3), (.12, .6), (.05, 1.1), (.01, 1.2)], -1+i, 16.5, 0, 10, 'metal') for i in range(3)]
for a in (-1, 1): m.box('#c94f43', a*6, .5, 0, .5, 2, 9.6, b=.05); m.box('#f0e8d6', a*6, .5, 1, .54, 2, .8, b=0); m.box('#f0e8d6', a*6, .5, -2, .54, 2, .8, b=0)
m = M('fish', 9, 1, False); m.ball('#b9cdd2', 0, 0, 0, .5, .55, 2); m.quadsheet('#8fb0b8', [[(0, .3, -.45), (0, -.3, -.45)], [(0, .42, -.95), (0, -.42, -.95)]])
# ---------------- along the river to the sea
def block(n, cols, seed):
    random.seed(seed); m = M(n, 3.2, 4); m.box('#a39b8b', 0, -.8, 0, 22, 1.1, 22, b=.05)
    for i in range(4):
        for k in range(4):
            x, z = -8+i*5.3, -8+k*5.3
            if random.random() < .12: m.ball('#4f7d2f', x, 1.6, z, 1.5, sub=1, noise=.12); continue
            h = random.choice([3, 3, 4.5, 6, 8.5]); w, d = random.uniform(3.2, 4.4), random.uniform(3.2, 4.4); c = random.choice(cols); m.box(c, x, .3, z, w, h, d, b=.05); m.box('#cfc8b8', x, .3+h, z, w+.2, .3, d+.2, b=.03)
            for f in range(int(h//1.5)): m.box('#3a5158', x, .9+f*1.5, z+d/2+.02, w*.76, .6, .06, b=0); m.box('#3a5158', x+w/2+.02, .9+f*1.5, z, .06, .6, d*.76, b=0)
            if random.random() < .5: m.cyl(random.choice(['#22282a', '#d9b23c', '#5b8fb0']), x+w*.25, .6+h, z-d*.2, .5, .9, seg=10)
block('city1', ['#e8d9b8', '#d9a98a', '#a9c7c4', '#eae4d6', '#c9b28c'], 5); block('city2', ['#e6cfa4', '#b9cfae', '#dcd6c8', '#e0a890', '#9db6c6'], 9); random.seed(4)
m = M('barrage', 3); [m.box('#b7ad98', (i-7.5)*3, -3, 0, .9, 6.2, 5.4, b=.12) for i in range(16)]; m.box('#cfc6b2', 0, 3.1, 0, 47, .6, 5, b=.06); [m.box('#ded6c4', 0, 3.7, z, 47, .8, .3, b=.04) for z in (-2.3, 2.3)]; [m.ext('#9e937c', [(-1.2, 1.2), (1.2, .9), (3.4, -1.4), (3.4, -3), (-1.2, -3)], 2.1, (i-7)*3, 0, 0, pi/2, 0) for i in range(15)]
m = M('ship', 3, 3, False); m.ext('#8f2f28', [(-13, 0), (12, 0), (14, 2.2), (-14, 2.2)], 5.6, b=.1); m.ext('#26404e', [(-14, 2.2), (14, 2.2), (17, 5.2), (-14.4, 5.2)], 6, b=.1); m.box('#c9bda0', 0, 5.1, 0, 28, .3, 5.4); m.box('#f1efe8', -10.6, 5.3, 0, 4.6, 6, 5, b=.12); m.box('#22343a', -8.25, 9.4, 0, .1, 1, 4.4, b=0); m.cyl('#b5392b', -11.6, 11.2, 0, .9, 2.4, seg=16)
random.seed(12)
for i in range(7):
    for k in (-1, 1):
        for y in range(random.randint(1, 3)): m.box(random.choice(['#b5392b', '#2f6f8f', '#d9a02a', '#3f8f5c', '#c9c4b8']), -5.8+i*2.9, 5.4+y*1.5, k*1.3, 2.7, 1.45, 2.4, b=.04)
random.seed(4)
m = M('fishboat', 2, 2, False); m.ext('#2773a8', [(-3.4, 0), (2.6, 0), (4.6, 1.7), (-3.8, 1.5)], 1.9, b=.12); m.box('#e9d8a8', 0, 1.3, 0, 6.6, .15, 1.6, b=0); m.box('#f1efe8', -1.8, 1.4, 0, 1.8, 1.5, 1.4, b=.1); m.tube('#7a5230', [(.8, 1.4, 0), (.8, 5, 0)], .08); m.tube('#7a5230', [(.8, 4.6, 0), (3.8, 2.4, 0)], .05, 5)
m = M('lighthouse', 2.2, 3); m.cyl('#b9b3a4', 0, -.4, 0, 3.4, 1, seg=24); [m.cyl('#f1efe8' if i % 2 else '#b5392b', 0, .6+i*2.7, 0, 2.2-i*.17, 2.7, 2.2-(i+1)*.17, 24, 0) for i in range(6)]; m.cyl('#3d484c', 0, 16.8, 0, 1.8, .4, seg=24); m.cyl('#ffe9a0', 0, 17.2, 0, .9, 1.6, seg=16); m.lathe('#b5392b', [(1.3, 0), (.7, .8), (.01, 1.4)], 0, 18.8, 0, 18)
m = M('windmill', 4, 2); m.cyl('#eef0ee', 0, 0, 0, .7, 19, .4, 14); m.box('#eef0ee', 0, 18.8, -.2, 1, 1.1, 2.6, b=.2)
m = M('blades', 4, 1, False); [m.quadsheet('#f4f5f3', [[(math.sin(a)*r-math.cos(a)*w, math.cos(a)*r+math.sin(a)*w, 0), (math.sin(a)*r+math.cos(a)*w, math.cos(a)*r-math.sin(a)*w, .15)] for r, w in ((.4, .3), (2, .6), (9, .12))]) for a in (0, 2.094, 4.189)]; m.ball('#dfe3e1', 0, 0, .1, .55, sub=2)

# ---------------- the river filter. It stands across the river: 9 bays of 18, water runs to +x. y 0 is the clean water level after the last bay.
WALL, WALL2, DECK, BLUE = '#b5b0a4', '#a29d91', '#c9c5b9', '#2f6f8f'
m = M('rf_frame', 6, 6, False); m.box('#8f8b80', 0, -2.7, 0, 194, .6, 45, b=.05)
for a, b_ in ((-97, 82.5), (89.5, 97)): m.box(WALL, (a+b_)/2, -2.7, -22.6, b_-a, 7.4, 3, b=.12)
m.box(WALL, -89, -2.7, 22.6, 16, 7.4, 3, b=.12); m.box(WALL, 95, -2.7, 22.6, 4, 7.4, 3, b=.12)
m.box(WALL2, 0, -2.7, 22.6, 163, 1.3, 2.6, b=.1); m.box(WALL2, 0, 3.7, 22.6, 163, 1.0, 2.6, b=.1); m.box('#dff1f0', 0, -1.4, 23.2, 162, 5.1, .16, b=0, mat='glass')
for i in range(10): x = -81+i*18; m.box(WALL, x, -2.7, 22.7, 2.4, 7.6, 3.4, b=.15); m.box('#d9b23c', x, 1.4, 24.45, .9, 1.7, .06, b=0)
for a, b_, s in ((-97, 82, -1), (90, 97, -1), (-97, 82, 1), (90, 97, 1)):
    m.box(DECK, (a+b_)/2, 4.7, s*22.8, b_-a, .35, 4.8, b=.05); m.rail(a, s*20.6, b_, s*20.6, 5.05, h=1.1); m.rail(a, s*25, b_, s*25, 5.05, h=1.1)
for i in range(10):
    x, lv = -81+i*18, 2.4-.27*i
    for k in range(6): m.box(WALL2, x, -2.1, -17.6+k*7.05, .9, lv+2.75, 5.6, b=.08)
    m.box(WALL2, x, -2.1, 0, .7, lv+1.5, 41, b=0); m.box('#8d9793', x, 5.4, 0, 1.7, .22, 41.6, b=.03, mat='metal')
    for s in (-.85, .85): m.rail(x+s, -20.6, x+s, 20.6, 5.62, h=1.0)
    for z in (-12, 0, 12): m.box(WALL, x, lv+.6, z, 1.0, 4.9-lv, 1.1, b=.06)
# intake: six gates under a control house
for k in range(7): z = -19.5+k*6.5; m.ext(WALL, [(-97, -2.4), (-86, -2.4), (-86, 9.6), (-94, 9.6), (-97, 5.4)], 1.3, 0, 0, z, b=.15)
for k in range(6): z = -16.25+k*6.5; m.box('#b5392b', -91.4, .4, z, .3, 4.6, 5.0, b=.04, mat='metal'); [m.box('#8e2a20', -91.65, .8+q*1.3, z, .3, .28, 5.0, b=.02, mat='metal') for q in range(4)]; m.cyl(DARK, -90.6, 5.0, z, .12, 4.7, mat='metal')
m.box(DECK, -90.4, 9.5, 0, 14, .7, 47, b=.12); m.box('#dcd6c7', -90.4, 10.2, 0, 10.5, 5.0, 40, b=.12); m.box('#1f3d46', -90.4, 11.5, 0, 10.7, 2.3, 39, b=.02); [m.box('#dcd6c7', -90.4, 11.4, -19+q*3.8, 10.9, 2.5, .5, b=.03) for q in range(11)]
m.box('#a8462f', -90.4, 15.2, 0, 13, .5, 43, b=.1); m.ext('#a8462f', [(-6.6, 0), (6.6, 0), (0, 3.2)], 43, -90.4, 15.6, 0, b=.05); m.rail(-97, -23.3, -97, 23.3, 10.2); m.rail(-83.6, -23.3, -83.6, 23.3, 10.2)
for s in (-1, 1): # two towers in the old Tamil dam style
    z = s*25.6; m.box('#a58b69', -90.4, -2.4, z, 7.6, 20.5, 6.6, b=.2); m.box('#cdb58e', -90.4, 18.1, z, 8.6, .8, 7.6, b=.15); [m.box('#cdb58e', -90.4+dx, 18.9, z+dz, .8, 3.2, .8, b=.08) for dx in (-3, 3) for dz in (-2.6, 2.6)]; m.box('#cdb58e', -90.4, 22.1, z, 8, .6, 7.2, b=.12)
    m.lathe('#a8462f', [(4.4, 0), (3.9, 1.0), (2.7, 2.2), (1.2, 3.2), (.35, 3.7), (.16, 5), (.01, 5.7)], -90.4, 22.7, z, 22); [m.box('#3a3429', -90.4, 5+k*4.2, z+s*3.32, 1.5, 2.4, .12, b=0) for k in range(3)]; [m.box('#3a3429', -90.4+q*3.82, 5+k*4.2, z, .12, 2.4, 1.5, b=0) for k in range(3) for q in (-1, 1)]
# last sill: clean water leaves over steps
for k in range(3): m.box(WALL2, 92+k*1.7, -2.4, 0, 1.8, 2.3-k*.55, 41.5, b=.1)
def regulator(m, x, z, ry=0): # head gate of a village river
    m.box(WALL2, x, -2.7, z, 9.4, 1.0, 4, b=.1); [m.box(WALL, x+s*4.3, -2.7, z, 1.3, 9.4, 4.4, b=.12) for s in (-1, 1)]; m.box(DECK, x, 6.5, z, 10.4, .5, 4.8, b=.08); m.box(BLUE, x, 7.0, z, 1.6, 1.3, 1.4, b=.12, mat='metal'); [m.cyl(YEL, x+s*2.4, 7.0, z, .3, 1.3, mat='metal') for s in (-1, 1)]; m.rail(x-5, z+2.2, x+5, z+2.2, 7.0)
regulator(m, 86, -22.6); regulator(m, 86, 22.6)
m = M('rf_gate', 9, 2, False); m.box('#b5392b', 0, 0, 0, 7.0, 4.2, .3, b=.04, mat='metal'); [m.box('#8e2a20', 0, .4+k*1.2, .2, 6.8, .26, .3, b=.02, mat='metal') for k in range(4)]; [m.cyl(DARK, x, 4.2, 0, .12, 5.2, mat='metal') for x in (-2.4, 2.4)]
m = M('gantry', 4, 4, False)
for s in (-1, 1): m.box(YEL, 0, 0, s*22.8, 6.4, .8, 1.3, b=.1, mat='metal'); [m.tube(YEL, [(x, .8, s*22.8), (x*.5, 9.4, s*22)], .32, 8) for x in (-2.8, 2.8)]; m.box(YEL, 0, 4.4, s*22.4, 3.8, .4, .5, mat='metal'); [m.cyl(DARK, x, .1, s*22.8, .5, .5, axis='z', mat='metal') for x in (-2.4, 2.4)]
for x in (-1.5, 1.5): m.box(YEL, x, 9.4, 0, .7, 1.5, 47, b=.05, mat='metal'); [m.box('#26302f', x*1.26, 9.7, z, .06, .9, 1.0, rx=.6, b=0) for z in range(-20, 21, 4)]
m.box('#c9372c', 0, 10.9, -6, 3.8, 1.7, 3.6, b=.15); m.cyl(DARK, 0, 5.4, -6, .06, 5.5); m.box(DARK, 0, 4.4, -6, 1.0, 1.0, .8, b=.1); m.box('#dfe6e4', 1.2, 6.9, 20.2, 2.2, 2.4, 2.4, b=.15); m.box('#22343a', 1.2, 7.7, 18.95, 1.9, 1.2, .1, b=0)
# ---- the nine layers. y 0 is the water surface in the bay, water runs to +x, a bay is 17 x 41.
def cage(m, top=.7, c='#6b777a', x0=-6.6, x1=6.6):
    for x in (x0, x1):
        for k in range(9): m.box(c, x, -4.6, -20+k*5, .28, 4.6+top, .28, b=.02, mat='metal')
        for y in (-3.2, -1.8, -.4, top-.1): m.box(c, x, y, 0, .18, .18, 40.6, b=0, mat='metal')
        for k in range(40): m.box(c, x, -4.5, -20+k*1.02, .06, 4.5+top, .06, b=0, mat='metal')
    for z in (-20.3, 20.3): m.box(c, 0, top-.1, z, x1-x0, .2, .2, b=0, mat='metal')
m = M('L_rack', 5, 3, False)
for i in range(52): m.box('#5f6d72', -2.4, -4.8, -20+i*.784, .22, 7.4, .16, rz=-.36, b=0, mat='metal')
m.box(STEEL, -.9, 2.3, 0, 1.0, .5, 41, b=.05, mat='metal'); m.box('#8d9793', 2.2, 2.0, 0, 3.4, .22, 41, b=.03, mat='metal'); m.box('#2b3133', 4.9, 1.7, 0, 1.8, .3, 40, b=.05); [m.cyl(STEEL, 4.9, 1.85, -19+k*3.8, .3, 1.9, axis='x', mat='metal') for k in range(11)]; m.rail(3.8, -20, 3.8, 20, 2.2)
[m.tube(STEEL, [(4.9, -4.5, z), (4.9, 1.7, z)], .22, 6) for z in (-18, -6, 6, 18)]
m = M('rakecar', 5, 3, False); m.box(YEL, .6, 2.6, 0, 4.6, 1.6, 4.4, b=.18); m.box('#22343a', -1.75, 3.2, 0, .1, .8, 3.4, b=0); m.tube(YEL, [(-1.6, 4, -1.4), (-3.2, 5.4, -1.4), (-4.6, .4, -1.4)], .2); m.tube(YEL, [(-1.6, 4, 1.4), (-3.2, 5.4, 1.4), (-4.6, .4, 1.4)], .2); m.box(DARK, -4.6, 0, 0, .7, .5, 4.4, mat='metal'); [m.box(DARK, -4.3, -.8, -1.9+i*.42, .5, .9, .14, b=0, mat='metal') for i in range(10)]
m = M('L_settle', 5, 3, False)
for r in range(3):
    for i in range(26): m.box('#7fa3a8' if i % 2 else '#6f949a', -5.2+r*5.2, -3.4, -19+i*1.52, 3.9, 2.9, .09, rx=.5, b=0)
    m.box(STEEL, -7.3+r*5.2, -.5, 0, .25, .5, 40, mat='metal'); m.box('#c5cfce', -2.9+r*5.2, -.35, 0, .7, .5, 40.4, b=.03, mat='metal')
[m.cyl('#e07b25', 7.6, -.35, -19+k*2.4, .5, 1.9, axis='z', seg=12, b=.15) for k in range(17)]
m = M('scrapercar', 5, 3, False); m.box(YEL, 0, 1.2, 0, 2.0, .6, 41, b=.08, mat='metal'); m.rail(-.9, -20, -.9, 20, 1.8); m.rail(.9, -20, .9, 20, 1.8); m.box('#2f6f8f', 0, 1.8, -17, 1.6, 1.4, 2.2, b=.12); [m.tube(DARK, [(0, 1.2, z), (0, -.4, z)], .12) for z in (-15, -5, 5, 15)]; m.box('#5e6c70', 0, -.7, 0, .2, .7, 39, mat='metal')
m = M('L_lime', 5, 3, False); cage(m, .9)
m = M('L_sand', 5, 3, False); cage(m, .5, '#8a7a52'); [m.tube(BLUE, [(-6.6, 1.7, z), (6.6, 1.7, z)], .24) for z in (-15, -5, 5, 15)]; m.tube(BLUE, [(-7.6, 1.7, -20), (-7.6, 1.7, 20)], .34); [m.tube(BLUE, [(-7.6, 1.7, z), (-6.4, 1.7, z)], .24) for z in (-15, -5, 5, 15)]; [m.tube(BLUE, [(x, 1.7, z), (x, .8, z)], .1, 6) for x in (-4, 0, 4) for z in (-15, -5, 5, 15)]
m = M('L_carbon', 5, 3, False); cage(m, .5, '#3d484c'); m.box('#8d9793', 0, 1.6, 0, 2.0, .2, 41, b=.03, mat='metal'); m.rail(-1, -20, -1, 20, 1.8); m.rail(1, -20, 1, 20, 1.8)
for k in range(4): m.box(['#c9bfa4', '#b9ae90', '#d2c8ae', '#bfb497'][k], .1, 1.8+(k > 1)*.8, 12+(k % 2)*1.7, 1.3, .8, 1.5, ry=.1*k, b=.22)
m = M('L_bio', 5, 3, False)
for x in (-7, 7): m.tube(STEEL, [(x, 2.1, -20.4), (x, 2.1, 20.4)], .42, 12)
for i in range(9):
    z = -18+i*4.5; m.tube(STEEL, [(-7, 2.1, z), (-7, -3.6, z), (7, -3.6, z), (7, 2.1, z)], .17, 7)
    for x in (-3.6, 3.6): m.box('#2c5a44', x, -.55, z, 5.6, .7, 3.4, b=.06); [m.box('#3f7d5c', x-2.3+k*1.15, -.1, z, .16, .32, 3.4, b=0) for k in range(5)]
for z in (-17, 17): m.box('#2f8f6f', 0, 1.3, z, 4.6, 2.3, 3, b=.2); m.cyl(DARK, 2.9, 2.4, z, .85, .9, axis='x', mat='metal'); m.tube(STEEL, [(3.6, 2.4, z), (7, 2.3, z)], .3); m.box('#8d9793', 0, 1.0, z, 14, .3, 4, mat='metal')
m = M('L_reed', 5, 3, False)
for x in (-7.2, 0, 7.2): m.box('#7a5a3a', x, -.5, 0, .5, 1.1, 41, b=.06)
for z in (-20, -6.7, 6.7, 20): m.box('#7a5a3a', 0, -.5, z, 14.6, 1.1, .5, b=.06)
for x in (-3.6, 3.6): [m.box('#5b4731', x, -4.6, z, 6.6, 4.5, 12.6, b=0) for z in (-13.3, 0, 13.3)]
m = M('L_salt', 4, 3, False); m.box('#8d9793', 0, 1.0, 0, 15.4, .3, 40.6, b=.03, mat='metal')
for r in range(3):
    for k in range(13): x, z = -5+r*5, -18+k*3; m.cyl('#eef1ee', x, 1.3, z, 1.0, 5.2, seg=16, b=.12); m.cyl(BLUE, x, 1.2, z, 1.1, .5, seg=16, b=.04); m.cyl(BLUE, x, 6.4, z, 1.1, .5, seg=16, b=.04)
    m.tube('#3aa0c8', [(-5+r*5+.6, 7.5, -19.6), (-5+r*5+.6, 7.5, 19.6)], .3); m.tube('#b98a3a', [(-5+r*5-.6, 7.5, -19.6), (-5+r*5-.6, 7.5, 19.6)], .3)
[m.box('#4e5c60', x, 1.0, z, .35, 7.4, .35, mat='metal') for x in (-7.4, 7.4) for z in (-19.8, -6.6, 6.6, 19.8)]; [m.box(STEEL, 0, 8.2, z, 15.2, .35, .35, mat='metal') for z in (-19.8, -6.6, 6.6, 19.8)]
[m.box('#17324f', -6.4+q*3.2, 8.7+q*.32, z, 3.1, .12, 12.4, rz=.1, b=0) for q in range(5) for z in (-13.3, 0, 13.3)]
m = M('L_uv', 5, 3, False)
for r in range(5):
    x = -6.4+r*3.2; m.box('#c5cfce', x, 1.1, 0, 1.3, .7, 40.6, b=.06, mat='metal')
    for k in range(26): m.tube('#d9b8ff', [(x, -3.4, -19.4+k*1.55), (x, 1.1, -19.4+k*1.55)], .13, 6, 'std')
m.box('#5a3fa0', 0, 1.8, -17.8, 14.4, 2.4, 3.6, b=.15); m.box('#e7dcff', 0, 2.7, -15.95, 10, .8, .06, b=0); m.box('#5a3fa0', 0, 1.8, 17.8, 14.4, 2.4, 3.6, b=.15); m.box('#e7dcff', 0, 2.7, 19.65, 10, .8, .06, b=0)
m = M('hopper', 4, 4); [m.tube(STEEL, [(x, 0, z), (x, 7.6, z)], .3, 8) for x in (-3.4, 3.4) for z in (-3.2, 3.2)]; [m.box(STEEL, 0, y, z, 6.8, .3, .3, mat='metal') for y in (4.4, 7.5) for z in (-3.2, 3.2)]; m.ext('#6d7c80', [(-1.0, 4.9), (1.0, 4.9), (3.2, 7.4), (3.2, 11), (-3.2, 11), (-3.2, 7.4)], 6.2, b=.1, mat='metal'); m.box('#d9a02a', 0, 9.2, 3.14, 5.4, 1.0, .08, b=0)
m.tube('#6d7c80', [(0, 11.4, 1), (0, 10.4, 5), (0, 6.0, 12)], .75, 10); m.box('#c9372c', 0, 11, 0, 2.2, 1.0, 2.0, b=.12)
# ---------------- government chemical waste site
m = M('liner', 6, 6, False); a, b_, c, d = 18.2, 23.2, 11.5, 16.5
for (x0, z0, x1, z1), (u0, w0, u1, w1) in (((-a, -b_, a, -b_), (-c, -d, c, -d)), ((a, -b_, a, b_), (c, -d, c, d)), ((a, b_, -a, b_), (c, d, -c, d)), ((-a, b_, -a, -b_), (-c, d, -c, -d))):
    m.quadsheet('#23272a', [[(x0+(x1-x0)*t/8, .5, z0+(z1-z0)*t/8) for t in range(9)], [(u0+(u1-u0)*t/8, -5, w0+(w1-w0)*t/8) for t in range(9)]][::-1])
m.box('#2a2f32', 0, -5.3, 0, 2*c+.4, .4, 2*d+.4, b=0)
for s in (-1, 1): m.ext('#9a8b70', [(-2.2, -.4), (2.2, -.4), (.8, .75), (-.8, .75)], 2*b_+5, s*(a+1.0), 0, 0, b=.1); m.ext('#9a8b70', [(-2.2, -.4), (2.2, -.4), (.8, .75), (-.8, .75)], 2*a+1, 0, 0, s*(b_+1.0), pi/2, b=.1)
for k in range(5): [m.box('#33393c', -a*.8+k*a*.4, -5.0, s*(b_+d)/2, .25, 8.6, .12, rx=-s*.88, b=0) for s in (-1, 1)] if 0 else None
m = M('cover', 5, 4, False); m.ext('#5f8a3c', [(-20, 0), (20, 0), (13, 3.4), (-13, 3.4)], 48, b=.4); [m.tube('#d9dedb', [(x, 3, z), (x, 6, z), (x+.8, 6.4, z)], .2, 7) for x in (-8, 8) for z in (-14, 0, 14)]
m = M('wsite', 5, 4) ; F = '#7d898c'
def fence(x0, z0, x1, z1):
    L = math.hypot(x1-x0, z1-z0); n = max(1, round(L/4)); ry = -math.atan2(z1-z0, x1-x0); [m.box('#c9c5b9', x0+(x1-x0)*i/n, 0, z0+(z1-z0)*i/n, .3, 3.2, .3, b=.03) for i in range(n+1)]; [m.box(F, (x0+x1)/2, y, (z0+z1)/2, L, .09, .09, ry, b=0, mat='metal') for y in (.7, 1.5, 2.3, 3.0)]; m.box('#a29d91', (x0+x1)/2, -.3, (z0+z1)/2, L, .8, .35, ry, b=.03)
for q in ((-64, -44, 64, -44), (-64, 44, 64, 44), (-64, -44, -64, 44), (64, -44, 64, 20), (64, 33, 64, 44)): fence(*q)
for z in (19.6, 33.4): m.box('#1f5c46', 64, -.3, z, 2.6, 10, 2.6, b=.15); m.box('#e6b530', 64, 9.7, z, 3.2, .7, 3.2, b=.1)
m.box('#1f5c46', 64, 9.9, 26.5, 2.0, 3.6, 16.6, b=.12); m.box('#efe7d0', 65.05, 10.4, 26.5, .1, 2.7, 15.4, b=0); m.box('#efe7d0', 62.95, 10.4, 26.5, .1, 2.7, 15.4, b=0)
m.box('#77736b', 0, .02, 26.5, 126, .12, 9, b=0); [m.box('#d9d4c6', -60+i*6, .12, 26.5, 2.4, .06, .25, b=0) for i in range(21)]; m.box('#5e6c70', 48, .05, 26.5, 12, .35, 5, b=.05, mat='metal'); m.box('#dcd6c7', 48, 0, 21, 3.4, 3.2, 2.6, b=.08); m.box('#1f3d46', 48, 1.5, 22.33, 2.6, 1.1, .06, b=0); m.box('#a8462f', 48, 3.2, 21, 4.2, .3, 3.4, b=.05)
m.box('#e9e4d6', 30, 0, 38, 20, 6.4, 7, b=.1); m.box('#1f3d46', 30, 1.4, 34.45, 18, 1.5, .1, b=0); m.box('#1f3d46', 30, 4.2, 34.45, 18, 1.4, .1, b=0); m.box('#1f5c46', 30, 6.4, 38, 21, .5, 8, b=.08); m.box('#17324f', 27, 7.0, 38, 11, .15, 5, rx=-.18, b=0); m.tube('#e9ece8', [(38, 6.8, 38), (38, 14, 38)], .1); [m.box(c_, 39.6, 12.2+k*.6, 38, 3.2, .6, .06, b=0) for k, c_ in enumerate(('#138808', '#f4f4f0', '#ff9933'))]
m.box('#cdd3cf', -8, 0, 38, 26, 5, 8, b=.08); m.box('#26302f', -8, .2, 33.95, 24, 4.0, .1, b=0); m.ext('#54707a', [(-4.8, 0), (4.8, 0), (4.8, .3), (0, 2.2), (-4.8, .3)], 27, -8, 5, 38, pi/2, b=.05)
for i in range(16): m.cyl(['#d9a02a', '#2f6f8f', '#b5392b', '#3f8f5c'][i*7 % 4], -18.5+i*1.35, .1, 33.0-(i % 2)*1.3, .58, 1.6, seg=14, b=.05)
for x in (-34, -43): m.cyl('#d8d3c4', x, 0, 38, 3.7, 5.2, seg=28, b=.08); m.lathe('#d8d3c4', [(3.7, 0), (2.2, .9), (.01, 1.2)], x, 5.2, 38, 28); m.cyl('#d9a02a', x, 3.6, 38, 3.75, .8, seg=28, b=0); m.tube(STEEL, [(x, 1, 34.4), (x, .6, 30), (x*1.0, .4, 13)], .22)
m.box('#e07b25', -54, 0, 38, 4, 3.0, 5, b=.1); [m.tube('#d9dedb', [(x, 0, z), (x, 1.6, z)], .16, 7) for x in (-61, -21, 21, 61) for z in (-40, -14, 14)]; [m.box('#e6b530', x, 2.0, 44.2, 2.4, 1.6, .12, b=0) for x in (-50, -18, 14, 46)]; [m.box('#26302f', x, 2.5, 44.3, 1.0, .7, .1, b=0) for x in (-50, -18, 14, 46)]
for x, z in ((-61, 41), (61, -41)): [m.tube(STEEL, [(x+a_*1.3, 0, z+b_*1.3), (x+a_*.8, 10, z+b_*.8)], .16, 6) for a_ in (-1, 1) for b_ in (-1, 1)]; m.box('#dcd6c7', x, 10, z, 3.4, 2.6, 3.4, b=.08); m.box('#1f3d46', x, 10.9, z, 3.5, 1.0, 3.0, b=0); m.ext('#1f5c46', [(-2.3, 0), (2.3, 0), (0, 1.5)], 4.6, x, 12.6, z, b=.05)
# trucks and machines, front is +z
def wheels(m, xs, zs, r=.62, w=.46): [m.cyl('#1b1e20', x, r, z, r, w, axis='x', seg=18, b=.08) for x in xs for z in zs]; [m.cyl('#a8b0b2', x*1.13, r, z, r*.5, w*.9, axis='x', seg=12, b=.03, mat='metal') for x in xs for z in zs]
m = M('tipper', 2, 2); m.box('#e8a21c', 0, .95, 3.35, 2.5, 1.15, 2.0, b=.22); m.box('#e8a21c', 0, 2.0, 3.2, 2.42, 1.25, 1.6, b=.25); m.box('#18272c', 0, 2.2, 4.03, 2.1, .85, .1, rx=-.12, b=0); [m.box('#18272c', s*1.22, 2.25, 3.3, .06, .7, 1.1, b=0) for s in (-1, 1)]; m.box('#f4f1e6', 0, 1.35, 4.37, 2.3, .3, .06, b=0); [m.cyl('#fff6d8', s*.9, 1.1, 4.38, .2, .08, axis='z', seg=12, b=0) for s in (-1, 1)]; m.box('#2b3133', 0, .75, 4.4, 2.5, .3, .25, b=.05); m.box('#2b3133', 0, .85, -.6, 1.2, .35, 7.6, b=.04, mat='metal'); m.box('#8d9793', 0, 3.25, 3.1, 1.4, .3, .5, b=.08); m.box('#e07b25', 0, 3.5, 3.1, .9, .18, .3, b=.05); m.cyl(STEEL, 1.05, 1.5, 2.15, .12, 2.4, mat='metal'); [m.box('#2b3133', s*.98, .72, .9, .5, .7, 1.4, b=.1) for s in (-1, 1)]; wheels(m, (-1.02, 1.02), (3.3, -1.5, -2.9, -4.1))
m = M('tipbed', 2, 2, False); m.ext('#2f7a55', [(-1.25, 0), (1.25, 0), (1.4, 1.75), (1.28, 1.75), (1.14, .14), (-1.14, .14), (-1.28, 1.75), (-1.4, 1.75)], 6.3, 0, 0, 3.15, b=.02); m.box('#2f7a55', 0, .05, 6.25, 2.6, 2.2, .14, b=.03); m.box('#2f7a55', 0, 2.1, 6.6, 2.4, .12, 1.0, b=.03); m.box('#28694a', 0, .1, .05, 2.5, 1.55, .12, b=.03); [m.box('#28694a', s*1.34, .1, .5+k*.95, .12, 1.65, .16, rz=-s*.085, b=.02) for s in (-1, 1) for k in range(7)]; [m.box('#e6b530' if k % 2 else '#26302f', -1.1+k*.44, .25, -.03, .44, .3, .05, b=0) for k in range(6)]
m = M('tipload', 2, 2, False); m.ball('#5a4634', 0, 1.35, 3.1, 1.15, .62, 2, noise=.1); m.ball('#6a4f56', .1, 1.3, 1.5, 1.1, .5, 2, noise=.12); m.ball('#4f4a3a', -.1, 1.35, 4.7, 1.12, .55, 2, noise=.12)
m = M('dozer', 2, 2); m.box('#e8a21c', 0, 1.0, .1, 1.9, 1.3, 3.6, b=.15); m.box('#e8a21c', 0, 2.2, -.9, 1.8, 1.5, 1.6, b=.15); m.box('#18272c', 0, 2.6, -.05, 1.5, .8, .08, b=0); [m.box('#23282a', s*1.3, .1, 0, .75, 1.2, 4.6, b=.35) for s in (-1, 1)]; m.box('#c9cfcc', 0, .1, 3.2, 4.2, 1.6, .3, rx=-.12, b=.06, mat='metal'); [m.box('#e8a21c', s*1.75, .6, 1.7, .22, .3, 3.0, b=.04) for s in (-1, 1)]; m.cyl(DARK, .6, 2.2, 1.0, .1, 1.2)
m = M('digger', 2, 2); [m.box('#23282a', s*1.25, .1, 0, .8, 1.0, 4.4, b=.35) for s in (-1, 1)]; m.box('#e8a21c', 0, 1.3, -.4, 2.7, 1.4, 3.6, b=.2); m.box('#e8a21c', -.75, 2.6, .8, 1.2, 1.5, 1.6, b=.15); m.box('#18272c', -.75, 3.0, 1.63, 1.0, .9, .08, b=0); m.tube('#e8a21c', [(.5, 2.4, 1), (.5, 5.6, 3.4), (.5, 5.2, 5.0)], .3, 8, 'std'); m.tube('#e8a21c', [(.5, 5.6, 4.6), (.5, 2.4, 6.6)], .22, 8, 'std'); m.box(DARK, .5, 1.2, 6.4, 1.3, 1.3, 1.1, b=.2, mat='metal')
m = M('tractor', 2, 2); m.box('#b5392b', 0, .9, 1.1, .95, .85, 2.0, b=.15); m.box('#b5392b', 0, .9, -.6, 1.2, .5, 1.4, b=.1); m.box('#26302f', 0, 1.35, -.7, .7, .3, .7, b=.08); m.cyl(DARK, .3, 1.7, 1.4, .06, 1.0); [m.cyl('#1b1e20', s*.95, .95, -.7, .95, .42, axis='x', seg=20, b=.1) for s in (-1, 1)]; [m.cyl('#1b1e20', s*.72, .5, 1.6, .5, .3, axis='x', seg=16, b=.06) for s in (-1, 1)]; [m.cyl('#e6b530', s*1.05, .95, -.7, .45, .3, axis='x', seg=14, b=.03) for s in (-1, 1)]; m.box('#e6b530', 0, 2.6, -.6, 1.7, .1, 1.9, b=.03); [m.tube(DARK, [(x, 1.3, z), (x, 2.6, z)], .05, 5) for x in (-.7, .7) for z in (-1.3, .2)]
# ---------------- small works along the village rivers
m = M('sluice', 3, 3); m.box(WALL2, 0, -2.6, 0, 5.4, 2.7, 3.4, b=.1); [m.box(WALL, s*2.4, -2.6, 0, .9, 5.6, 3, b=.1) for s in (-1, 1)]; m.box(DECK, 0, 3.0, 0, 6, .35, 2.8, b=.06); m.box(BLUE, 0, 3.35, 0, .9, .8, .9, b=.1, mat='metal'); m.cyl('#c9372c', 0, 4.3, 0, .8, .12, seg=18, mat='metal'); m.rail(-2.8, 1.3, 2.8, 1.3, 3.3)
m = M('sluicegate', 9, 2, False); m.box('#2f6f8f', 0, 0, 0, 3.9, 2.4, .2, b=.03, mat='metal'); m.cyl(DARK, 0, 2.4, 0, .1, 2.2, mat='metal')
m = M('tfilter', 4, 4); m.box('#8f8b80', 0, -2.4, 0, 40, .6, 24, b=.05); [m.box(WALL, 0, -2.4, s*12, 40, 4.6, 1.4, b=.1) for s in (-1, 1)]; [m.box(WALL2, -19+i*5.4, -2.4, 0, .6, 3.6, 23, b=.05) for i in range(8)]; [m.rail(-20, s*12, 20, s*12, 2.2) for s in (-1, 1)]; m.box('#dcd6c7', -19.5, 2.2, 0, 4, 3.6, 25.4, b=.1); m.box('#1f3d46', -19.5, 3.4, 0, 4.1, 1.2, 23, b=0); m.box('#a8462f', -19.5, 5.8, 0, 5.4, .5, 27, b=.08); [m.box(BLUE, 18, 2.2, z, 1.2, 1.1, 1.2, b=.1, mat='metal') for z in (-8, 0, 8)]
m = M('well', 2, 2); m.lathe('#b9b3a4', [(1.9, 0), (1.9, 1.3), (1.5, 1.3), (1.5, -1)], 0, 0, 0, 24); [m.box('#6b4a2e', s*1.7, 0, 0, .25, 3.2, .25, b=.03) for s in (-1, 1)]; m.box('#6b4a2e', 0, 3.1, 0, 3.8, .22, .22, b=.03); m.cyl('#8a6a42', 0, 2.8, 0, .32, .3, axis='x', seg=14); m.box('#a49d8e', 0, -.2, 0, 5.4, .3, 5.4, b=.05)
m = M('cow', 2, 1.5); m.ball('#f0ebe0', 0, 1.25, 0, .55, .95, 2); m.ball('#f0ebe0', 0, 1.3, -.7, .5, .95, 2); m.ball('#f0ebe0', 0, 1.7, .25, .34, .9, 2); m.ball('#e6dfd0', 0, 1.65, 1.0, .3, .9, 2); m.box('#e6dfd0', 0, 1.3, 1.25, .3, .32, .45, b=.08); [m.tube('#4a4034', [(s*.15, 1.85, 1.0), (s*.4, 2.3, .95)], .05, 5, 'std') for s in (-1, 1)]; [m.tube('#e6dfd0', [(x, 1.0, z), (x, 0, z)], .11, 6, 'std') for x in (-.28, .28) for z in (.35, -.95)]

# ================= bake and write
RAYS = []
for i in range(36): u, v = (i+.5)/36, (i*0.618034) % 1; r = math.sqrt(u); RAYS.append((r*math.cos(2*pi*v), r*math.sin(2*pi*v), math.sqrt(1-u)))
def bake(m):
    co, tri, mats, cols, nor = [], [], [], [], []
    for bm, c, mat, soft in m.parts:
        bmesh.ops.triangulate(bm, faces=bm.faces[:])
        for _ in range(5):
            es = [e for e in bm.edges if e.calc_length() > m.maxedge]
            if not es or mat == 'glass': break
            bmesh.ops.subdivide_edges(bm, edges=es, cuts=1); bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 3])
        bm.normal_update(); cs = math.cos(math.radians(soft)); o = len(co); bm.verts.index_update(); co += [v.co.copy() for v in bm.verts]
        for f in bm.faces:
            tri.append([o+v.index for v in f.verts]); mats.append(mat); cols.append(c); ns = []
            for v in f.verts:
                n = Vector()
                for g in v.link_faces:
                    if g.normal.dot(f.normal) > cs: n += g.normal*g.calc_area()
                ns.append(n.normalized() if n.length > 1e-9 else f.normal.copy())
            nor.append(ns)
    solid = [t for t, k in zip(tri, mats) if k != 'glass']; tree = BVHTree.FromPolygons(co, solid); cache, out = {}, {}
    def ao(p, n):
        k = (round(p.x, 2), round(p.y, 2), round(p.z, 2), round(n.x, 1), round(n.y, 1), round(n.z, 1))
        if k in cache: return cache[k]
        t = n.orthogonal().normalized(); b = n.cross(t); q = p+n*.03; s = 0
        for x, y, z in RAYS:
            d = t*x+b*y+n*z; h = tree.ray_cast(q, d, m.ao)
            dist = h[3] if h[0] is not None else 1e9
            if m.ground and d.y < -.01: dist = min(dist, max(0, (q.y-.3)/-d.y))
            s += min(1, dist/m.ao)**.6
        cache[k] = .28+.72*s/len(RAYS); return cache[k]
    for t, k, c, ns in zip(tri, mats, cols, nor):
        P = out.setdefault(k, {'v': {}, 'p': [], 'n': [], 'c': [], 'i': []})
        for vi, n in zip(t, ns):
            p = co[vi]; a = 1 if k == 'glass' else ao(p, n); rgb = tuple(round(255*math.sqrt(min(1, x*a))) for x in c); key = (round(p.x, 3), round(p.y, 3), round(p.z, 3), round(n.x*127), round(n.y*127), round(n.z*127), rgb)
            if key not in P['v']: P['v'][key] = len(P['v']); P['p'] += key[:3]; P['n'] += key[3:6]; P['c'] += rgb
            P['i'].append(P['v'][key])
    return out
res, tot = {}, 0; bpy.ops.wm.read_factory_settings(use_empty=True)
b64 = lambda a: base64.b64encode(a.tobytes()).decode()
for j, m in enumerate(ALL):
    o = bake(m); r = {}
    for k, P in o.items():
        p = np.array(P['p'], 'f4').reshape(-1, 3); s = float(np.abs(p).max())/32767; r[k] = {'s': s, 'p': b64(np.round(p/s).astype('<i2')), 'n': b64(np.array(P['n'], 'i1')), 'c': b64(np.array(P['c'], 'u1')), 'i': b64(np.array(P['i'], '<u2' if len(p) < 65536 else '<u4')), 'w': len(p) >= 65536}; tot += len(P['i'])//3
        me = bpy.data.meshes.new(f'{m.name}_{k}'); q = p[:, [0, 2, 1]]*[1, -1, 1]; me.from_pydata(q.tolist(), [], np.array(P['i']).reshape(-1, 3).tolist()); ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT'); ca.data.foreach_set('color', np.c_[(np.array(P['c']).reshape(-1, 3)/255)**2, np.ones(len(p))].ravel())
        ob = bpy.data.objects.new(me.name, me); ob.location = ((j % 8)*34-120, (j//8)*34-80, 0); bpy.context.collection.objects.link(ob)
        if k not in bpy.data.materials: mt = bpy.data.materials.new(k); mt.use_nodes = True; at = mt.node_tree.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'Col'; bs = next(x for x in mt.node_tree.nodes if x.type == 'BSDF_PRINCIPLED'); mt.node_tree.links.new(at.outputs[0], bs.inputs['Base Color']); bs.inputs['Metallic'].default_value = .4 if k == 'metal' else 0
        me.materials.append(bpy.data.materials[k])
    res[m.name] = r; print(m.name, {k: len(P['i'])//3 for k, P in o.items()})
open(OUT+'/js/models.js', 'w').write('/* 3D models made in Blender (blender/models.py): packed positions, normals, colours with baked shading. */\nwindow.MODELS='+json.dumps(res, separators=(',', ':'))+';\n')
import os; os.makedirs(OUT+'/blender', exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=OUT+'/blender/water-lab-models.blend', compress=True); bpy.ops.export_scene.gltf(filepath=OUT+'/blender/water-lab-models.glb', export_format='GLB')
print('triangles', tot)
