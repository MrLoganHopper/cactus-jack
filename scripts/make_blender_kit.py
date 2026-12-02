"""Generates the Blender starter templates in blender-kit/ (glTF, meters, glTF Y-up).
Import them in Blender with File > Import > glTF 2.0; they appear Z-up with the road along +Y.
Defaults mirror src/config/defaults.ts. Re-run if you change road sizes:  python scripts/make_blender_kit.py
"""
import base64, json, math, os, struct

OUT = os.path.join(os.path.dirname(__file__), '..', 'blender-kit')
L, W, LANE, SHOULDER, J = 180.0, 7.2, 1.8, 2.4, 28.0
CONNECTOR, FADE_AT = 70.0, 42.0
EYE = (-0.37, 1.22, 0.15)
K = 0.5522847498


class Gltf:
    def __init__(self):
        self.buf = bytearray(); self.views = []; self.acc = []; self.meshes = []; self.nodes = []; self.mats = []; self.matidx = {}

    def mat(self, name, rgba):
        if name not in self.matidx:
            self.matidx[name] = len(self.mats)
            self.mats.append({"name": name, "pbrMetallicRoughness": {"baseColorFactor": rgba, "metallicFactor": 0, "roughnessFactor": 0.9}})
        return self.matidx[name]

    def _add(self, data, comp, typ, count, mn=None, mx=None):
        while len(self.buf) % 4: self.buf.append(0)
        off = len(self.buf); self.buf += data
        self.views.append({"buffer": 0, "byteOffset": off, "byteLength": len(data)})
        a = {"bufferView": len(self.views) - 1, "componentType": comp, "count": count, "type": typ}
        if mn: a["min"], a["max"] = mn, mx
        self.acc.append(a); return len(self.acc) - 1

    def mesh(self, name, verts, idx, mode, matname, rgba):
        pos = b''.join(struct.pack('<3f', *v) for v in verts)
        mn = [min(v[k] for v in verts) for k in range(3)]; mx = [max(v[k] for v in verts) for k in range(3)]
        pa = self._add(pos, 5126, "VEC3", len(verts), mn, mx)
        ia = self._add(b''.join(struct.pack('<I', i) for i in idx), 5125, "SCALAR", len(idx))
        self.meshes.append({"name": name, "primitives": [{"attributes": {"POSITION": pa}, "indices": ia, "mode": mode, "material": self.mat(matname, rgba)}]})
        self.nodes.append({"name": name, "mesh": len(self.meshes) - 1})

    def box(self, name, c, s, rgba, mat=None):
        v = []; i = []
        for dx in (-1, 1):
            for dy in (-1, 1):
                for dz in (-1, 1): v.append((c[0] + dx * s[0] / 2, c[1] + dy * s[1] / 2, c[2] + dz * s[2] / 2))
        for a, b, cc, d in [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)]: i += [a, b, cc, a, cc, d]
        self.mesh(name, v, i, 4, mat or name, rgba)

    def quad(self, name, pts, rgba):
        self.mesh(name, pts, [0, 2, 1, 0, 3, 2], 4, name, rgba)

    def line(self, name, pts, rgba):
        self.mesh(name, pts, [k for j in range(len(pts) - 1) for k in (j, j + 1)], 1, name, rgba)

    def empty(self, name, t, yaw=0.0):
        n = {"name": name, "translation": list(t)}
        if yaw: n["rotation"] = [0, math.sin(yaw / 2), 0, math.cos(yaw / 2)]
        self.nodes.append(n)

    def save(self, fname):
        g = {"asset": {"version": "2.0", "generator": "INEVITABLE blender-kit"}, "scene": 0,
             "scenes": [{"nodes": list(range(len(self.nodes)))}], "nodes": self.nodes, "meshes": self.meshes,
             "materials": self.mats, "accessors": self.acc, "bufferViews": self.views,
             "buffers": [{"byteLength": len(self.buf), "uri": "data:application/octet-stream;base64," + base64.b64encode(bytes(self.buf)).decode()}]}
        with open(os.path.join(OUT, fname), 'w') as f: json.dump(g, f)
        print('wrote', fname)


ASPHALT = [0.12, 0.13, 0.14, 1]; SHOULDER_C = [0.2, 0.21, 0.19, 1]; MARK = [0.8, 0.78, 0.7, 1]
GUIDE = [1.0, 0.3, 0.1, 1]; PATH = [0.1, 0.8, 1.0, 1]; FIELD = [0.17, 0.23, 0.18, 1]; CONC = [0.47, 0.48, 0.44, 1]


def road(g, length, name='ROAD'):
    g.box(f'{name}_surface', (0, -0.1, -length / 2), (W, 0.2, length), ASPHALT, 'asphalt')
    for s in (-1, 1):
        g.box(f'{name}_shoulder_{"L" if s < 0 else "R"}', (s * (W / 2 + SHOULDER / 2), -0.115, -length / 2), (SHOULDER, 0.17, length), SHOULDER_C, 'shoulder')
        g.box(f'{name}_edgeline_{"L" if s < 0 else "R"}', (s * (W / 2 - 0.35), 0.006, -length / 2), (0.15, 0.012, length), MARK, 'marking')
    z = 3.0
    k = 0
    while z + 3 <= length + 1e-6:
        g.box(f'{name}_dash_{k:02d}', (0, 0.006, -(z + 1.5)), (0.15, 0.012, 3), MARK, 'marking'); z += 9; k += 1
    g.line('GUIDE_lane_path', [(LANE, 0.05, 0), (LANE, 0.05, -length)], PATH)


def bezier(p0, p1, p2, p3, n=48):
    out = []
    for i in range(n + 1):
        t = i / n; u = 1 - t
        out.append((u**3 * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t**3 * p3[0], 0.05,
                    u**3 * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t**3 * p3[1]))
    return out


os.makedirs(OUT, exist_ok=True)

# 1) straight module (open, corridor, underpass, elevated, tunnel, desolate)
g = Gltf()
road(g, L)
g.empty('ENTRY', (0, 0, 0)); g.empty('EXIT_STRAIGHT', (0, 0, -L))
g.empty('LAMP_example', (W / 2 + SHOULDER + 0.8 - 2.4, 8.1, -60))
g.box('GUIDE_car_1.8m_lane', (LANE, 0.7, -6), (1.8, 1.4, 4.4), GUIDE)
g.box('GUIDE_eye_height', (LANE + EYE[0], EYE[1], -4), (0.05, 0.05, 0.05), GUIDE)
g.line('GUIDE_seam_entry', [(-30, 0.05, 0), (30, 0.05, 0)], GUIDE)
g.line('GUIDE_seam_exit', [(-30, 0.05, -L), (30, 0.05, -L)], GUIDE)
g.box('GUIDE_below_grade_22m', (0, -11, -L / 2), (0.1, 22, 0.1), GUIDE)
g.save('straight_180m.gltf')

# 2) junction
g = Gltf()
g.box('JUNCTION_surface', (0, -0.1, -J / 2), (J, 0.2, J), ASPHALT, 'asphalt')
g.empty('ENTRY', (0, 0, 0))
g.empty('EXIT_STRAIGHT', (0, 0, -J))
g.empty('EXIT_LEFT', (-J / 2, 0, -J / 2), math.pi / 2)
g.empty('EXIT_RIGHT', (J / 2, 0, -J / 2), -math.pi / 2)
g.line('GUIDE_path_straight', [(LANE, 0.05, 0), (LANE, 0.05, -J)], PATH)
for exit_, yaw, sx, sz, r in (('left', math.pi / 2, -J / 2, -J / 2, J / 2 + LANE), ('right', -math.pi / 2, J / 2, -J / 2, J / 2 - LANE)):
    ex = sx + math.cos(yaw) * LANE; ez = sz - math.sin(yaw) * LANE
    fx, fz = -math.sin(yaw), -math.cos(yaw); k = K * r
    g.line(f'GUIDE_path_{exit_}', bezier((LANE, 0), (LANE, -k), (ex - fx * k, ez - fz * k), (ex, ez)), PATH)
for nm, pts in (('GUIDE_mouth_entry', [(-W / 2, 0.05, 0), (W / 2, 0.05, 0)]), ('GUIDE_mouth_straight', [(-W / 2, 0.05, -J), (W / 2, 0.05, -J)]),
                ('GUIDE_mouth_left', [(-J / 2, 0.05, -J / 2 - W / 2), (-J / 2, 0.05, -J / 2 + W / 2)]), ('GUIDE_mouth_right', [(J / 2, 0.05, -J / 2 - W / 2), (J / 2, 0.05, -J / 2 + W / 2)])):
    g.line(nm, pts, GUIDE)
g.save('junction_28m.gltf')

# 3) connector (the last piece before the ending: must be dark from ~25 m on)
g = Gltf()
road(g, CONNECTOR)
g.empty('ENTRY', (0, 0, 0)); g.empty('EXIT_STRAIGHT', (0, 0, -CONNECTOR))
g.empty('FADE_STARTS_HERE', (0, 0, -FADE_AT))
g.line('GUIDE_fade_line', [(-15, 0.05, -FADE_AT), (15, 0.05, -FADE_AT)], GUIDE)
g.save('connector_70m.gltf')

# 4) destination set (field + approach); the cube is a separate asset
g = Gltf()
g.quad('FIELD_guide', [(-200, -0.04, 60), (200, -0.04, 60), (200, -0.04, -340), (-200, -0.04, -340)], FIELD)
g.quad('APPROACH_road', [(-3.6, 0, 40), (3.6, 0, 40), (1.6, 0, -62), (-1.6, 0, -62)], ASPHALT)
g.empty('CAR_ENTRY', (0, 0, 0)); g.empty('CAR_STOPS_HERE', (0, 0, -86))
g.box('GUIDE_cube_4m_(separate_asset)', (0, 2, -100), (4, 4, 4), CONC)
g.line('GUIDE_car_path', [(0, 0.05, 0), (0, 0.05, -86)], PATH)
g.save('destination_set.gltf')

# 5) cabin (vehicle origin = lane center on the ground, -Z forward)
g = Gltf()
ex, ey, ez = EYE
g.empty('VEHICLE_ORIGIN', (0, 0, 0)); g.empty('CAMERA_EYE', EYE)
g.empty('WHEEL_CENTER', (ex - 0.27, ey - 0.27, ez - 0.55))
g.empty('GAUGES', (ex - 0.27, ey - 0.31, ez - 0.72)); g.empty('RADIO_SCREEN', (ex + 0.10, ey - 0.33, ez - 0.70))
g.empty('MIRROR', (ex + 0.04, ey + 0.11, ez - 0.62))
g.empty('HEADLIGHT_L', (-0.72, 0.72, -2.05)); g.empty('HEADLIGHT_R', (0.72, 0.72, -2.05))
d = 0.85; L_, R_, T_, B_ = -0.84, 0.9, 0.25, -0.27
g.line('GUIDE_windshield_opening', [(ex + L_, ey + B_, ez - d), (ex + R_, ey + B_, ez - d), (ex + R_, ey + T_, ez - d), (ex + L_, ey + T_, ez - d), (ex + L_, ey + B_, ez - d)], GUIDE)
g.save('cabin_reference.gltf')
