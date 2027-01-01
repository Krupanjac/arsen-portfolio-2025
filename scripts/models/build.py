"""Builds the hero's models in Blender and packs them for the renderer.

    blender -b --factory-startup -P scripts/models/build.py -- [--preview folder]

Writes public/stage/models.bin: a JSON header (padded to 4 bytes, its length in
the first 4 bytes), then 16-byte vertices and 16-bit indices. A vertex is
int16 x, y, z and weight, int8 normal (4), uint8 material, shade (baked
occlusion) and 2 spare. Y is up. Colours live in the site's --gfx-* tokens, so
a vertex only names its material.
"""
import json
import math
import os
import random
import struct
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'public', 'stage', 'models.bin')
NEEDLE, LEAF, BARK, WOOD, ROOF, LAMP, FUR, STONE, ANTLER, PALE, PLUME, QUILL, LACQUER, ICE, CACTUS, BILL = range(16)
rnd = random.Random(7)


class Model:
    """Triangles with everything a vertex carries. Blender axes: z up."""

    def __init__(self):
        self.verts, self.tris = [], []

    def v(self, p, n, mat, shade=1.0, weight=0.0):
        self.verts.append([Vector(p), Vector(n).normalized(), mat, shade, weight])
        return len(self.verts) - 1

    def flat(self, points, mat, shade=1.0, weight=0.0):
        """A flat polygon with its own corners."""
        pts = [Vector(p) for p in points]
        n = (pts[1] - pts[0]).cross(pts[2] - pts[0])
        ids = [self.v(p, n, mat, shade, weight) for p in pts]
        for i in range(1, len(ids) - 1):
            self.tris.append((ids[0], ids[i], ids[i + 1]))

    def box(self, lo, hi, mat, shade=1.0, turn=None):
        c = [Vector((x, y, z)) for z in (lo[2], hi[2]) for y in (lo[1], hi[1]) for x in (lo[0], hi[0])]
        if turn:
            mid = (Vector(lo) + Vector(hi)) / 2
            c = [turn @ (p - mid) + mid for p in c]
        for f in ((0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)):
            self.flat([c[i] for i in f], mat, shade)

    def tube(self, a, b, ra, rb, sides, mat, shade=1.0, weights=(0.0, 0.0)):
        a, b = Vector(a), Vector(b)
        axis = (b - a).normalized()
        u = axis.orthogonal().normalized()
        w = axis.cross(u)
        ring = []
        for p, r, k in ((a, ra, weights[0]), (b, rb, weights[1])):
            for i in range(sides):
                d = u * math.cos(i / sides * math.tau) + w * math.sin(i / sides * math.tau)
                ring.append(self.v(p + d * r, d, mat, shade, k))
        for i in range(sides):
            j = (i + 1) % sides
            self.tris += [(ring[i], ring[j], ring[sides + j]), (ring[i], ring[sides + j], ring[sides + i])]

    def occlude(self, rays=64, reach=0.6, floor=0.25):
        """Bakes how much sky each vertex sees into its shade."""
        tree = BVHTree.FromPolygons([v[0] for v in self.verts], self.tris)
        for v in self.verts:
            hit = 0
            for _ in range(rays):
                d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized()
                if d.dot(v[1]) < 0:
                    d = -d
                if tree.ray_cast(v[0] + v[1] * 0.004, d, reach)[0] is not None:
                    hit += 1
            v[3] *= floor + (1 - floor) * (1 - hit / rays)


def conifer(whorls=13, spread=0.235, seed=1):
    r = random.Random(seed)
    m = Model()
    m.tube((0, 0, -0.03), (0, 0, 0.96), 0.020, 0.003, 5, BARK, 0.55, (0.0, 0.9))
    for k in range(whorls):
        t = 0.09 + 0.87 * (k / (whorls - 1)) ** 0.93
        reach = spread * (1 - t) ** 0.80 + 0.018
        n = max(5, 9 - k // 3)
        turn = r.random() * 6.3
        for i in range(n):
            a = turn + (i + r.uniform(-0.25, 0.25)) / n * math.tau
            R = reach * r.uniform(0.78, 1.14)
            out = Vector((math.cos(a), math.sin(a), 0))
            side = Vector((-out.y, out.x, 0))
            w = R * 0.34 + 0.006
            z = t + r.uniform(-0.012, 0.012)
            sag = 0.34 * (1 - 0.5 * t)
            root, tip = Vector((0, 0, z + 0.035)), out * R + Vector((0, 0, z - sag * R))
            mid = out * R * 0.55 + Vector((0, 0, z + 0.016 - sag * R * 0.25))
            low = Vector((0, 0, -0.30 * w))
            up = lambda d, l: (d * 0.75 + Vector((0, 0, l)))
            sway = lambda q: max(0.0, t) ** 1.6 + 0.10 * q
            ids = [
                m.v(root, up(out, 0.5), NEEDLE, 0.30, sway(0)),
                m.v(mid + side * w + low, up(out + side * 0.9, 0.35), NEEDLE, 0.62, sway(0.6)),
                m.v(mid, up(out, 1.0), NEEDLE, 0.80, sway(0.5)),
                m.v(mid - side * w + low, up(out - side * 0.9, 0.35), NEEDLE, 0.62, sway(0.6)),
                m.v(tip, up(out, 0.5), NEEDLE, 1.0, sway(1.0)),
            ]
            m.tris += [(ids[0], ids[1], ids[2]), (ids[0], ids[2], ids[3]), (ids[1], ids[4], ids[2]), (ids[2], ids[4], ids[3])]
    top = m.v((0, 0, 1.0), (0, 0, 1), NEEDLE, 1.0, 1.0)
    ring = [m.v((0.014 * math.cos(i * 2.1), 0.014 * math.sin(i * 2.1), 0.93), (math.cos(i * 2.1), math.sin(i * 2.1), 0.4), NEEDLE, 0.8, 0.9) for i in range(3)]
    for i in range(3):
        m.tris.append((ring[i], ring[(i + 1) % 3], top))
    return m


def birch(wide=0.215, tall=0.335, mid=0.645, trunk=PALE, leaves=190, seed=5):
    r = random.Random(seed)
    m = Model()
    m.tube((0, 0, -0.03), (0.015, 0.01, 0.45), 0.020, 0.013, 6, trunk, 0.9, (0.0, 0.25))
    m.tube((0.015, 0.01, 0.45), (-0.01, 0.0, 0.88), 0.013, 0.003, 5, trunk, 0.8, (0.25, 0.8))
    for a, z in ((0.4, 0.36), (2.4, 0.43), (4.4, 0.50), (5.6, 0.60)):
        m.tube((0.01, 0.005, z), (0.8 * wide * math.cos(a), 0.8 * wide * math.sin(a), z + 0.19), 0.008, 0.002, 4, trunk, 0.7, (0.2, 0.6))
    for _ in range(leaves):
        d = Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0, 1))).normalized()
        k = r.random() ** 0.35
        taper = 1.0 - 0.35 * max(0.0, d.z)
        c = Vector((d.x * wide * k * taper, d.y * wide * k * taper, mid + d.z * tall * k))
        n = (d + Vector((r.uniform(-.5, .5), r.uniform(-.5, .5), r.uniform(-.3, .6)))).normalized()
        u = n.orthogonal().normalized()
        u.rotate(Matrix.Rotation(r.random() * 6.3, 3, n))
        w = n.cross(u)
        s = r.uniform(0.032, 0.055)
        soft = (d * 1.4 + n * 0.5 + Vector((0, 0, 0.35))).normalized()
        shade = 0.35 + 0.65 * k * (0.55 + 0.45 * (d.z * 0.5 + 0.5))
        sway = 0.35 + 0.65 * (c.z - 0.3)
        ids = [m.v(c + u * s, soft, LEAF, shade, sway), m.v(c + w * s * 0.62, soft, LEAF, shade * 0.85, sway),
               m.v(c - u * s, soft, LEAF, shade * 0.9, sway), m.v(c - w * s * 0.62, soft, LEAF, shade, sway)]
        m.tris += [(ids[0], ids[1], ids[2]), (ids[0], ids[2], ids[3])]
    return m


def from_bmesh(bm, mat, smooth=True, weight=None):
    m = Model()
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.normal_update()
    if smooth:
        for v in bm.verts:
            m.v(v.co, v.normal, mat, 1.0, weight(v.co) if weight else 0.0)
        bm.verts.index_update()
        m.tris = [tuple(v.index for v in f.verts) for f in bm.faces]
    else:
        for f in bm.faces:
            m.flat([v.co for v in f.verts], mat)
    return m


def boulder():
    r = random.Random(11)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.5)
    cuts = [(Vector((r.gauss(0, 1), r.gauss(0, 1), r.gauss(0.3, 1))).normalized(), r.uniform(0.30, 0.44)) for _ in range(11)]
    for v in bm.verts:
        for n, d in cuts:
            over = v.co.dot(n) - d
            if over > 0:
                v.co -= n * over
        v.co.z *= 0.72
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.03)
    m = from_bmesh(bm, STONE, smooth=False)
    m.occlude(reach=0.3)
    return m


def cabin():
    m = Model()
    L, D, H, ridge = 0.50, 0.34, 0.36, 0.66
    # Stone footing, deep enough for a slope.
    m.box((-L - .02, -D - .02, -0.30), (L + .02, D + .02, 0.05), STONE, 0.9)
    # Log walls: courses that stand out and in, with the ends crossing at the corners.
    for c in range(6):
        z0, z1 = 0.05 + c * 0.052, 0.05 + (c + 1) * 0.052 - 0.006
        m.box((-L - .035, -D, z0), (L + .035, D, z1), WOOD, 0.95 if c % 2 else 0.82)
        m.box((-L, -D - .035, z0 + .01), (L, D + .035, z1 + .002), WOOD, 0.82 if c % 2 else 0.95)
    for s in (-1, 1):
        m.flat([(s * L, -D, H), (s * L, D, H), (s * L, 0, ridge)] if s > 0 else [(s * L, D, H), (s * L, -D, H), (s * L, 0, ridge)], WOOD, 0.8)
    # Roof slabs with an overhang, and battens down them.
    slope = math.atan2(ridge - H, D)
    for s in (-1, 1):
        e, z = D + 0.13, H - 0.13 * math.tan(slope)
        t = 0.035
        a = [(-L - .11, s * e, z), (L + .11, s * e, z), (L + .11, 0, ridge), (-L - .11, 0, ridge)]
        b = [(x, y, zz + t) for x, y, zz in a]
        quads = [b, a[::-1], [a[0], a[1], b[1], b[0]], [a[1], a[2], b[2], b[1]], [a[3], a[0], b[0], b[3]]]
        for q in quads:
            m.flat(q if s < 0 else q[::-1], ROOF)
        for i in range(9):
            x = -L - 0.10 + i * (2 * L + 0.20) / 8
            q = [(x - .008, s * e, z + t + .012), (x + .008, s * e, z + t + .012), (x + .008, 0, ridge + t + .012), (x - .008, 0, ridge + t + .012)]
            m.flat(q if s < 0 else q[::-1], ROOF, 0.75)
    m.box((0.20, 0.06, 0.45), (0.34, 0.20, 0.86), STONE, 0.95)
    m.box((0.185, 0.045, 0.84), (0.355, 0.215, 0.88), STONE, 0.8)
    # Front (toward -y): door, two windows, a porch on posts. Lit panes stand just proud of the logs.
    f = -D - 0.037
    m.box((-0.07, f - .010, 0.05), (0.07, f, 0.30), BARK, 0.8)
    for x in (-0.29, 0.29):
        m.box((x - .085, f - .012, 0.135), (x + .085, f, 0.285), BARK, 0.9)
        for dx in (-.038, .038):
            for z in (0.175, 0.245):
                m.flat([(x + dx - .032, f - .014, z - .030), (x + dx + .032, f - .014, z - .030), (x + dx + .032, f - .014, z + .030), (x + dx - .032, f - .014, z + .030)], LAMP)
    for s in (-1, 1):
        x = s * (L + 0.037)
        q = [(x, -0.09, 0.14), (x, 0.09, 0.14), (x, 0.09, 0.27), (x, -0.09, 0.27)]
        m.flat(q if s > 0 else q[::-1], LAMP)
    m.box((-L, -D - 0.24, 0.02), (L, -D, 0.05), WOOD, 0.8)
    for x in (-0.48, -0.16, 0.16, 0.48):
        m.box((x - .012, -D - .235, -0.28), (x + .012, -D - .21, 0.31), BARK, 0.9)
    q = [(-L - .08, -D - .28, 0.29), (L + .08, -D - .28, 0.29), (L + .08, -D - .02, 0.37), (-L - .08, -D - .02, 0.37)]
    m.flat(q, ROOF); m.flat(q[::-1], ROOF, 0.6)
    lamps = [v for v in m.verts if v[2] == LAMP]
    m.occlude()
    for v in lamps:
        v[3] = 1.0
    return m


def jetty():
    """Runs along +x from the shore at x = 0 to the water at x = 1."""
    r = random.Random(3)
    m = Model()
    for i in range(20):
        x = i * 0.05 - 0.05
        m.box((x + .003, -0.085 + r.uniform(-.006, .006), 0.085), (x + .046, 0.085 + r.uniform(-.006, .006), 0.10), WOOD, r.uniform(0.75, 1.0))
    for s in (-1, 1):
        m.box((-0.05, s * .06 - .008, 0.065), (0.95, s * .06 + .008, 0.085), BARK)
        for x in (0.10, 0.36, 0.63, 0.92):
            m.tube((x, s * .078, -0.25), (x, s * .078, 0.155 if x > .9 else 0.10), 0.011, 0.010, 6, BARK)
    m.tube((0.92, 0.078, 0.15), (0.92, 0.078, 0.34), 0.006, 0.005, 5, BARK)
    m.tube((0.92, 0.078, 0.33), (0.92, 0.030, 0.335), 0.004, 0.004, 4, BARK)
    m.occlude(reach=0.25)
    m.box((0.905, 0.016, 0.275), (0.935, 0.046, 0.320), LAMP)
    return m


def boat():
    """A rowing boat along x, waterline at z = 0."""
    m = Model()
    secs = []
    for i in range(9):
        t = i / 8
        x = -0.5 + t
        beam = 0.175 * (1 - abs(2 * t - 0.92) ** 2.6 * 0.98) if t < 0.96 else 0.006
        beam = max(beam, 0.006 if t > .5 else 0.10)
        sheer, keel = 0.095 + 0.085 * (2 * t - 0.9) ** 2, -0.045 + 0.06 * max(0, 2 * t - 1) ** 3
        secs.append([(x, beam * math.sin(a * math.pi / 2), keel + (sheer - keel) * (1 - math.cos(a * math.pi / 2)) ** 0.8) for a in (0, .33, .66, 1)])
    for s in (1, -1):
        for side, shade in ((1, 1.0), (-1, 0.7)):
            for i in range(8):
                for j in range(3):
                    q = [secs[i][j], secs[i + 1][j], secs[i + 1][j + 1], secs[i][j + 1]]
                    q = [(p[0], p[1] * s * (1 if side > 0 else 0.93), p[2] + (0 if side > 0 else 0.006)) for p in q]
                    m.flat(q if s * side < 0 else q[::-1], WOOD if j < 2 else BARK, shade)
    end = [(p[0], p[1], p[2]) for p in secs[0]] + [(p[0], -p[1], p[2]) for p in secs[0][::-1]]
    m.flat(end, WOOD); m.flat(end[::-1], WOOD, 0.7)
    for x in (-0.30, 0.0, 0.25):
        m.box((x - .035, -0.15, 0.055), (x + .035, 0.15, 0.068), WOOD, 0.9)
    for s in (-1, 1):
        m.tube((-0.28, s * 0.07, 0.078), (0.34, s * 0.05, 0.115), 0.006, 0.006, 5, PALE, 0.9)
    m.tube((0.40, 0, 0.05), (0.40, 0, 0.30), 0.006, 0.005, 5, BARK)
    m.occlude(reach=0.2)
    m.box((0.382, -0.018, 0.255), (0.418, 0.018, 0.305), LAMP)
    return m


def deer():
    """Stands along +x, one unit high at the shoulder. The weight is how far a vertex follows the neck down."""
    pts = {
        'rump': ((-.52, 0, .93), .165), 'belly': ((-.05, 0, .90), .175), 'chest': ((.38, 0, .94), .175),
        'neck0': ((.56, 0, 1.10), .115), 'neck1': ((.70, 0, 1.34), .075), 'head': ((.80, 0, 1.54), .075), 'snout': ((1.02, 0, 1.44), .036),
        'tail': ((-.70, 0, .96), .035),
    }
    edges = [('rump', 'belly'), ('belly', 'chest'), ('chest', 'neck0'), ('neck0', 'neck1'), ('neck1', 'head'), ('head', 'snout'), ('rump', 'tail')]
    for s, n in ((-1, 'l'), (1, 'r')):
        pts.update({
            'ear' + n: ((.72, s * .15, 1.66), .020), 'f1' + n: ((.40, s * .09, .66), .062), 'f2' + n: ((.43, s * .09, .38), .034),
            'f3' + n: ((.41, s * .09, .03), .026), 'h1' + n: ((-.50, s * .10, .66), .085), 'h2' + n: ((-.64, s * .10, .40), .038), 'h3' + n: ((-.58, s * .10, .03), .028)})
        edges += [('head', 'ear' + n), ('chest', 'f1' + n), ('f1' + n, 'f2' + n), ('f2' + n, 'f3' + n), ('rump', 'h1' + n), ('h1' + n, 'h2' + n), ('h2' + n, 'h3' + n)]
    names = list(pts)
    me = bpy.data.meshes.new('deer')
    me.from_pydata([pts[n][0] for n in names], [(names.index(a), names.index(b)) for a, b in edges], [])
    ob = bpy.data.objects.new('deer', me)
    bpy.context.scene.collection.objects.link(ob)
    ob.modifiers.new('skin', 'SKIN').use_smooth_shade = True
    for i, n in enumerate(names):
        me.skin_vertices[0].data[i].radius = (pts[n][1], pts[n][1] * (0.82 if n in ('rump', 'belly', 'chest') else 1.0))
    me.skin_vertices[0].data[1].use_root = True
    ob.modifiers.new('sub', 'SUBSURF').levels = 1
    dec = ob.modifiers.new('dec', 'DECIMATE')
    dec.ratio = 0.55
    bm = bmesh.new()
    bm.from_mesh(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh())
    bow = lambda p: max(0.0, min(1.0, (p.x - .40) / .26)) if p.z > 0.95 else 0.0
    m = from_bmesh(bm, FUR, True, bow)
    for v in m.verts:
        p = v[0]
        if (p.z < 0.80 and abs(p.x) < 0.35) or p.x < -0.66 and p.z > .8:
            v[2] = PALE
    m.occlude(reach=0.5)
    for s in (-1, 1):
        path = [(.78, s * .05, 1.62), (.66, s * .17, 1.80), (.62, s * .26, 2.00), (.74, s * .25, 2.18)]
        for a, b, ra, rb in ((0, 1, .020, .017), (1, 2, .017, .013), (2, 3, .013, .004)):
            m.tube(path[a], path[b], ra, rb, 4, ANTLER, 0.9, (1, 1))
        m.tube(path[1], (.86, s * .20, 1.94), .014, .003, 4, ANTLER, 0.9, (1, 1))
        m.tube(path[2], (.84, s * .33, 2.10), .011, .003, 4, ANTLER, 0.9, (1, 1))
    return m


def cactus():
    m = Model()
    def limb(path, radii):
        """A ribbed column along a path, rounded off at the top."""
        sides = 10
        rings = []
        for i, (p, r) in enumerate(zip(path, radii)):
            p = Vector(p)
            axis = (Vector(path[min(i + 1, len(path) - 1)]) - Vector(path[max(i - 1, 0)])).normalized()
            u = axis.cross(Vector((0.3, 1, 0.1))).normalized()
            w = axis.cross(u)
            ring = []
            for s in range(sides):
                a = s / sides * math.tau
                d = u * math.cos(a) + w * math.sin(a)
                rib = s % 2
                ring.append(m.v(p + d * r * (1.0 if rib else 0.80), d, CACTUS, 1.0 if rib else 0.55, 0.0))
            rings.append(ring)
        for a, b in zip(rings, rings[1:]):
            for s in range(sides):
                j = (s + 1) % sides
                m.tris += [(a[s], a[j], b[j]), (a[s], b[j], b[s])]
    limb([(0, 0, -.03), (0, 0, .3), (0, 0, .6), (0, 0, .88), (0, 0, .97), (0, 0, 1.0)], [.075, .088, .085, .074, .045, .004])
    limb([(.05, 0, .36), (.19, 0, .37), (.25, 0, .44), (.25, 0, .68), (.25, 0, .75), (.25, 0, .77)], [.045, .050, .052, .050, .030, .003])
    limb([(-.05, 0, .48), (-.16, 0, .49), (-.21, 0, .55), (-.21, 0, .80), (-.21, 0, .87), (-.21, 0, .89)], [.042, .046, .048, .045, .028, .003])
    return m


def arch():
    """Rock over the river: one unit from the middle to the outside of a foot."""
    from mathutils import noise
    m = Model()
    n, sides = 46, 18
    rings = []
    for i in range(n + 1):
        a = math.pi * (i / n) 
        # Straight legs under a flattened arc.
        c, s = math.cos(a), math.sin(a)
        p = Vector((0.80 * math.copysign(abs(c) ** 0.75, c), 0.0, 0.92 * s ** 0.8 - 0.30 * (1 - s) ** 2))
        thick = 0.14 + 0.13 * (1 - s) ** 1.5
        out = Vector((c, 0, s * 0.9 + 0.1)).normalized()
        ring = []
        for k in range(sides):
            b = k / sides * math.tau
            d = out * math.cos(b) + Vector((0, 1, 0)) * math.sin(b) * 1.25
            q = p + d * thick
            q += Vector((noise.noise(q * 4.0), noise.noise(q * 4.0 + Vector((9, 0, 0))), 0.5 * noise.noise(q * 5.0 + Vector((0, 9, 0))))) * 0.12
            q += d * 0.05 * noise.noise(q * 9.0)
            # Hard beds stand out from the soft ones.
            q += d * 0.022 * (1 if math.sin(q.z * 38) > 0 else -1)
            ring.append(q)
        rings.append(ring)
    ids = []
    for i, ring in enumerate(rings):
        before, after = rings[max(i - 1, 0)], rings[min(i + 1, n)]
        mid = sum(ring, Vector()) / sides
        row = []
        for k, q in enumerate(ring):
            normal = (after[k] - before[k]).cross(ring[(k + 1) % sides] - ring[k - 1])
            row.append(m.v(q, normal if normal.dot(q - mid) > 0 else -normal, STONE))
        ids.append(row)
    for a, b in zip(ids, ids[1:]):
        for k in range(sides):
            j = (k + 1) % sides
            m.tris += [(a[k], b[k], b[j]), (a[k], b[j], a[j])]
    m.occlude(reach=0.5)
    return m


def torii():
    """A gate standing in the water, one unit from the middle to the end of its top beam."""
    m = Model()
    for s in (-1, 1):
        m.tube((s * .70, 0, -0.40), (s * .62, 0, 1.22), .062, .052, 10, LACQUER)
        m.tube((s * .705, 0, -0.40), (s * .69, 0, 0.10), .078, .078, 10, ROOF, 0.8)
        for y in (-.30, .30):
            m.tube((s * .68, y, -0.40), (s * .665, y, 0.52), .034, .030, 8, LACQUER)
            m.tube((s * .665, y, 0.52), (s * .665, y, 0.56), .044, .044, 8, ROOF)
        for z in (.12, .40):
            m.box((s * .675 - .018, -.38, z - .025), (s * .675 + .018, .38, z + .025), LACQUER)
    m.box((-.82, -.030, .88), (.82, .030, .97), LACQUER)
    m.box((-.05, -.022, .97), (.05, .022, 1.20), LACQUER)
    # The top beams sweep up at the ends.
    n = 14
    rise = lambda t: 0.085 * abs(t) ** 2.6
    for lo, hi, d, w, mat in ((1.19, 1.27, .055, .90, LACQUER), (1.27, 1.32, .085, 1.0, ROOF)):
        for i in range(n):
            a, b = -1 + 2 * i / n, -1 + 2 * (i + 1) / n
            q = [(a * w, rise(a)), (b * w, rise(b))]
            for y, flip in ((-d, 1), (d, -1)):
                f = [(q[0][0], y, lo + q[0][1]), (q[1][0], y, lo + q[1][1]), (q[1][0], y, hi + q[1][1]), (q[0][0], y, hi + q[0][1])]
                m.flat(f[::flip], mat)
            for z, flip in ((hi, 1), (lo, -1)):
                f = [(q[0][0], -d, z + q[0][1]), (q[1][0], -d, z + q[1][1]), (q[1][0], d, z + q[1][1]), (q[0][0], d, z + q[0][1])]
                m.flat(f[::flip], mat)
        for s in (-1, 1):
            f = [(s * w, -d, lo + rise(1)), (s * w, d, lo + rise(1)), (s * w, d, hi + rise(1)), (s * w, -d, hi + rise(1))]
            m.flat(f[::s], mat)
    m.occlude(reach=0.3)
    return m


def floe():
    """A handful of ice floes round the origin, waterline at z = 0."""
    r = random.Random(21)
    m = Model()
    for cx, cy, size in ((0, 0, .34), (.52, .30, .22), (-.50, .26, .26), (.30, -.48, .20), (-.38, -.46, .17), (.80, -.16, .13), (-.84, -.12, .12)):
        n = r.randint(6, 8)
        ring = [(a := (i + r.uniform(-.25, .25)) / n * math.tau, size * r.uniform(.75, 1.1)) for i in range(n)]
        up = r.uniform(.030, .055)
        tilt = (r.uniform(-.06, .06), r.uniform(-.06, .06))
        top = [(cx + q * .93 * math.cos(a), cy + q * .93 * math.sin(a), up + tilt[0] * q * math.cos(a) + tilt[1] * q * math.sin(a)) for a, q in ring]
        low = [(cx + q * math.cos(a), cy + q * math.sin(a), -.05) for a, q in ring]
        m.flat(top, ICE)
        for i in range(n):
            j = (i + 1) % n
            m.flat([low[i], low[j], top[j], top[i]], ICE, 0.72)
    return m


def eagle(body=.50, chord=.38, sweep=.08, tail=.25):
    """
    A bald eagle: broad dark wings with open fingers, white head and tail, a
    hooked yellow bill. In flight along +x with its wings out flat: one unit from the middle to a
    wing tip. The shader bends the wings at the shoulder and the wrist, going
    by how far out a vertex is.
    """
    m = Model()
    # Body, neck, head and bill, as rings along x: x, height, half width, half depth, material.
    rings = [(-.29, .012, .016, .012, ICE), (-.215, .008, .050, .038, ICE), (-.20, .007, .056, .044, PLUME), (-.10, 0, .090, .080, PLUME), (.04, -.006, .102, .094, PLUME),
             (.15, -.002, .090, .084, PLUME), (.215, .010, .066, .064, PLUME), (.225, .012, .066, .064, ICE), (.275, .024, .056, .056, ICE), (.33, .030, .052, .052, ICE),
             (.372, .026, .036, .038, ICE), (.376, .024, .024, .030, BILL), (.415, .022, .019, .027, BILL), (.445, .010, .013, .021, BILL), (.458, -.014, .005, .010, BILL)]
    sides, last = 10, None
    for x, z, w, d, mat in rings:
        ring = []
        for i in range(sides):
            a = i / sides * math.tau
            n = Vector((0.15 if x > body * .2 else -0.15, math.cos(a) / max(w, .01) * .05, math.sin(a) / max(d, .01) * .05))
            ring.append(m.v((x, w * math.cos(a), z + d * math.sin(a)), n, mat, 1.0 if math.sin(a) > -.2 else .86))
        if last:
            for i in range(sides):
                j = (i + 1) % sides
                m.tris += [(last[i], ring[j], ring[i]), (last[i], last[j], ring[j])]
        last = ring

    def feather(root, way, length, width, mat, lift, shade):
        root, way = Vector(root), Vector(way).normalized()
        across = Vector((-way.y, way.x, 0))
        pts = [(0, .55), (.55, 1.0), (.86, .80), (1.0, .18)]
        left = [m.v(root + way * length * t + across * width * k * .5 + Vector((0, 0, lift * (1 - t * .5))), (across.x * .35, across.y * .35, 1), mat, shade * (1 - .18 * t)) for t, k in pts]
        right = [m.v(root + way * length * t - across * width * k * .5 + Vector((0, 0, lift * (1 - t * .5) - .004)), (-across.x * .35, -across.y * .35, 1), mat, shade * (.86 - .18 * t)) for t, k in pts]
        for i in range(len(pts) - 1):
            m.tris += [(left[i], right[i], right[i + 1]), (left[i], right[i + 1], left[i + 1])]

    lead = lambda s: body * .24 + (.10 * s / .45 if s < .45 else .10 - sweep * ((s - .45) / .55) ** 1.5)
    wide = lambda s: chord * (1.0 - .10 * s if s < .45 else .955 - .62 * ((s - .45) / .55) ** 1.4)
    for side in (-1, 1):
        # The arm with its coverts: a cambered skin over the front of the wing.
        rows = []
        for i in range(11):
            s = .05 + .87 * i / 10
            x0, c = lead(s), wide(s) * .52
            rows.append([m.v((x0 - c * k, side * s, .012 + z * (1.1 - s)), (nx, 0, 1), PLUME, sh) for k, z, nx, sh in
                         ((0, -.004, .9, .85), (.16, .030, .25, 1.0), (.55, .026, -.1, .92), (1.0, .004, -.25, .78))])
        for a, b in zip(rows, rows[1:]):
            for k in range(3):
                m.tris += [(a[k], b[k], b[k + 1]), (a[k], b[k + 1], a[k + 1])] if side > 0 else [(a[k], b[k + 1], b[k]), (a[k], a[k + 1], b[k + 1])]
        # Secondaries trail straight back; primaries fan out toward the tip.
        for i in range(11):
            s = .07 + .40 * i / 10
            feather((lead(s) - wide(s) * .34, side * s, .010), (-1, side * .10 * i / 10, 0), wide(s) * .70, .080, QUILL, .003, 1.0 if i % 2 else .86)
        for i in range(10):
            t = i / 9
            s = .48 + .40 * t
            turn = .12 + 1.18 * t ** 1.15
            long = (wide(s) * .62) * (1 - t) + (1.0 - s + .02) * 1.05 * t + .07 * math.sin(math.pi * t)
            feather((lead(s) - wide(s) * (.34 - .22 * t), side * s, .012), (-math.cos(turn), side * math.sin(turn), 0), long, .078 - .030 * t, QUILL, .003, 1.0 if i % 2 else .86)
    for i in range(9):
        a = (i - 4) / 4
        feather((-body * .42, a * .022, .012), (-1, a * .42, 0), tail * (1 - .12 * abs(a)), .056, ICE, .003 * (4 - abs(i - 4)), .9)
    return m


def pack(models):
    header, verts, indices = {}, b'', b''
    first = 0
    for name, m in models.items():
        scale = max(max(abs(c) for c in v[0]) for v in m.verts)
        header[name] = {'scale': round(scale, 5), 'first': first, 'vertices': len(m.verts), 'offset': len(indices), 'count': len(m.tris) * 3}
        for p, n, mat, shade, weight in m.verts:
            # Blender's z up to y up, keeping it right-handed.
            q = [int(round(c / scale * 32767)) for c in (p.x, p.z, -p.y)]
            verts += struct.pack('<4h4b4B', *q, int(round(max(0, min(1, weight)) * 32767)),
                                 *[int(round(c * 127)) for c in (n.x, n.z, -n.y)], 0,
                                 mat, int(round(max(0, min(1, shade)) * 255)), 0, 0)
        for t in m.tris:
            indices += struct.pack('<3H', *[first + i for i in t])
        first += len(m.verts)
        print(f'{name}: {len(m.verts)} vertices, {len(m.tris)} triangles')
    head = json.dumps({'vertexBytes': len(verts), 'models': header}, separators=(',', ':')).encode()
    head += b' ' * (-len(head) % 4)
    with open(OUT, 'wb') as f:
        f.write(struct.pack('<I', len(head)) + head + verts + indices)
    print(OUT, os.path.getsize(OUT), 'bytes')


def plainer(m, squares):
    """The same thing for when it is a few dozen pixels high: corners that share a square of a coarse lattice become one."""
    size = max(max(abs(c) for c in v[0]) for v in m.verts) * 2 / squares
    groups, place = {}, []
    for p, n, mat, shade, weight in m.verts:
        # Faces that look different ways stay apart, or a roof would melt into its wall.
        way = max(range(3), key=lambda i: abs(n[i]))
        key = (mat, way, n[way] > 0, *[round(c / size) for c in p])
        groups.setdefault(key, []).append((p, n, mat, shade, weight))
        place.append(key)
    low = type(m)()
    index = {}
    for key, some in groups.items():
        k = len(some)
        mean = lambda i: sum((v[i] for v in some[1:]), some[0][i].copy()) / k
        index[key] = len(low.verts)
        low.verts.append((mean(0), mean(1).normalized(), some[0][2], sum(v[3] for v in some) / k, sum(v[4] for v in some) / k))
    done = set()
    for t in m.tris:
        a = [index[place[i]] for i in t]
        if len(set(a)) == 3 and frozenset(a) not in done:
            done.add(frozenset(a))
            low.tris.append(tuple(a))
    return low


def preview(models, folder):
    scene = bpy.context.scene
    colours = {NEEDLE: '24422c', LEAF: '8a9a3c', BARK: '4d3a2d', WOOD: '8a5f3c', ROOF: '3a3236', LAMP: 'ffb45e', FUR: '8a5f3e', STONE: '8d8a88', ANTLER: 'c9b79a', PALE: 'd8d0c2', PLUME: '5b4230', QUILL: '2e2320', LACQUER: 'c8432a', ICE: 'e8f2fa', CACTUS: '5f7340', BILL: 'e0a02c'}
    lin = lambda h: [(int(h[i:i + 2], 16) / 255) ** 2.2 for i in (0, 2, 4)]
    for ob in list(scene.collection.objects):
        bpy.data.objects.remove(ob)
    mat = bpy.data.materials.new('v')
    mat.use_nodes = True
    attr = mat.node_tree.nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'c'
    mat.node_tree.links.new(attr.outputs[0], mat.node_tree.nodes['Principled BSDF'].inputs['Base Color'])
    x = 0
    for name, m in models.items():
        me = bpy.data.meshes.new(name)
        me.from_pydata([v[0] for v in m.verts], [], m.tris)
        col = me.color_attributes.new('c', 'FLOAT_COLOR', 'POINT')
        for i, v in enumerate(m.verts):
            col.data[i].color = [c * v[3] for c in lin(colours[v[2]])] + [1]
        me.normals_split_custom_set_from_vertices([v[1] for v in m.verts])
        me.materials.append(mat)
        ob = bpy.data.objects.new(name, me)
        big = {'conifer': 2.2, 'spruce': 2.2, 'birch': 2.0, 'cabin': 1.9, 'jetty': 1.7, 'boat': 1.6}.get(name, 1.0)
        ob.scale = [big] * 3
        ob.rotation_euler[2] = {'cabin': 0.5, 'jetty': -0.6, 'boat': 0.6, 'deer': -0.4}.get(name, 0)
        if name == 'eagle':
            ob.rotation_euler = (0.9, 0, -0.5)
        ob.location.x = x
        x += 2.1
        scene.collection.objects.link(ob)
    mid = x / 2 - 1.05
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type, cam.data.ortho_scale = 'ORTHO', x
    cam.location, cam.rotation_euler = (mid, -12, 4.6), (math.radians(73), 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.rotation_euler = 4, (0.8, 0.3, 0.6)
    scene.collection.objects.link(sun)
    scene.world = bpy.data.worlds.new('w')
    scene.world.use_nodes = True
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.35, 0.5, 0.75, 1)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples, scene.cycles.device = 24, 'CPU'
    scene.render.resolution_x, scene.render.resolution_y = 210 * len(models), 420
    scene.render.filepath = os.path.join(folder, 'models.png')
    bpy.ops.render.render(write_still=True)


models = {
    'conifer': conifer(), 'spruce': conifer(15, 0.165, 4), 'birch': birch(), 'boulder': boulder(),
    'cabin': cabin(), 'jetty': jetty(), 'boat': boat(), 'deer': deer(),
    'cherry': birch(0.33, 0.25, 0.70, BARK, 230, 9), 'cactus': cactus(), 'arch': arch(), 'torii': torii(), 'floe': floe(),
    'eagle': eagle(),
}
for name, squares in {'cabin': 16, 'jetty': 18, 'boat': 12, 'deer': 14, 'eagle': 22}.items():
    models[name + '_low'] = plainer(models[name], squares)
pack(models)
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if args[:1] == ['--preview']:
    preview(models, args[1])
