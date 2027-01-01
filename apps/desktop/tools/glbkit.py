"""Minimal deterministic glTF 2.0 binary (GLB) writer used by make-appearance.py.

Everything is generated from code: indexed triangle meshes with smooth normals,
one embedded PNG base-colour atlas and one metallic-roughness atlas per file,
named nodes and keyframed node animations. No external URI, no extension.
"""
import json
import math
import struct
from io import BytesIO
from PIL import Image, ImageColor, ImageDraw


def sgnpow(v, e):
    return math.copysign(abs(v) ** e, v)


def euler_xyz(rx, ry, rz):
    """Quaternion [x, y, z, w] for an XYZ Euler rotation given in degrees."""
    hx, hy, hz = math.radians(rx) / 2, math.radians(ry) / 2, math.radians(rz) / 2
    sx, cx, sy, cy, sz, cz = math.sin(hx), math.cos(hx), math.sin(hy), math.cos(hy), math.sin(hz), math.cos(hz)
    return [
        sx * cy * cz + cx * sy * sz,
        cx * sy * cz - sx * cy * sz,
        cx * cy * sz + sx * sy * cz,
        cx * cy * cz - sx * sy * sz,
    ]


def v_sub(a, b):
    return (a[0] - b[0], a[1] - b[1], a[2] - b[2])


def v_cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def v_norm(a):
    length = math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]) or 1.0
    return (a[0] / length, a[1] / length, a[2] / length)


def v_dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def q_mul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz]


def q_conj(q):
    return [-q[0], -q[1], -q[2], q[3]]


def q_turn(q, v):
    """Rotate a vector by a quaternion."""
    x, y, z = v
    qx, qy, qz, qw = q
    tx, ty, tz = 2 * (qy * z - qz * y), 2 * (qz * x - qx * z), 2 * (qx * y - qy * x)
    return (x + qw * tx + qy * tz - qz * ty, y + qw * ty + qz * tx - qx * tz, z + qw * tz + qx * ty - qy * tx)


def q_from_to(a, b):
    """Shortest rotation taking direction a to direction b."""
    a, b = v_norm(a), v_norm(b)
    d = v_dot(a, b)
    if d > 0.999999:
        return [0.0, 0.0, 0.0, 1.0]
    if d < -0.999999:
        axis = v_cross(a, (1.0, 0.0, 0.0))
        if v_dot(axis, axis) < 1e-9:
            axis = v_cross(a, (0.0, 0.0, 1.0))
        axis = v_norm(axis)
        return [axis[0], axis[1], axis[2], 0.0]
    c = v_cross(a, b)
    q = [c[0], c[1], c[2], 1.0 + d]
    length = math.sqrt(sum(k * k for k in q))
    return [k / length for k in q]


def two_bone(root, target, l1, l2, pole):
    """Two-bone IK: returns the middle joint and the clamped end point."""
    delta = v_sub(target, root)
    d = math.sqrt(v_dot(delta, delta))
    d = max(abs(l1 - l2) + 1e-4, min(l1 + l2 - 1e-4, d))
    n = v_norm(delta)
    a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
    h = math.sqrt(max(0.0, l1 * l1 - a * a))
    perp = v_sub(pole, tuple(v_dot(pole, n) * c for c in n))
    if v_dot(perp, perp) < 1e-9:
        perp = v_cross(n, (1.0, 0.0, 0.0))
    perp = v_norm(perp)
    mid = tuple(root[k] + a * n[k] + h * perp[k] for k in range(3))
    end = tuple(root[k] + d * n[k] for k in range(3))
    return mid, end


class Rect:
    """A region of a Sheet, in pixels, with its own painter."""

    def __init__(self, sheet, x, y, w, h):
        self.sheet, self.x, self.y, self.w, self.h = sheet, x, y, w, h
        self.d = ImageDraw.Draw(sheet.color)
        self.orm = ImageDraw.Draw(sheet.orm)

    def uv(self, u, v):
        """Map a 0..1 texture coordinate to an atlas coordinate."""
        pad = 0.5
        return ((self.x + pad + u * (self.w - 1)) / self.sheet.size, (self.y + pad + v * (self.h - 1)) / self.sheet.size)

    def fill(self, color):
        self.d.rectangle((self.x, self.y, self.x + self.w - 1, self.y + self.h - 1), fill=color)

    def px(self, u, v):
        """Pixel position of a 0..1 coordinate inside the region."""
        return (self.x + u * (self.w - 1), self.y + v * (self.h - 1))

    def gloss(self, rough, metal=0.0, box=None):
        x0, y0, x1, y1 = box or (self.x, self.y, self.x + self.w - 1, self.y + self.h - 1)
        self.orm.rectangle((x0, y0, x1, y1), fill=(255, int(rough * 255), int(metal * 255)))


class Sheet:
    """Base-colour and metallic-roughness atlases packed with a shelf packer."""

    def __init__(self, size=1024, rough=0.82, metal=0.0):
        self.size = size
        self.color = Image.new('RGB', (size, size), (128, 128, 128))
        self.orm = Image.new('RGB', (size, size), (255, int(rough * 255), int(metal * 255)))
        self.shelves = []  # [y, height, next x]

    def rect(self, w, h, color=None, rough=0.82, metal=0.0):
        """Allocate a w x h region on the first shelf that can hold it."""
        shelf = next((s for s in self.shelves if s[2] + w + 2 <= self.size and h <= s[1]), None)
        if shelf is None:
            y = 2 + sum(s[1] + 4 for s in self.shelves)
            if y + h + 2 > self.size:
                raise ValueError(f'atlas is full at y={y} for {w}x{h}')
            shelf = [y, h, 2]
            self.shelves.append(shelf)
        r = Rect(self, shelf[2], shelf[0], w, h)
        shelf[2] += w + 4
        r.gloss(rough, metal)
        if color is not None:
            r.fill(color)
        return r

    def png(self, image):
        out = BytesIO()
        image.save(out, format='PNG', optimize=True)
        return out.getvalue()


class Geo:
    """Indexed triangle mesh: positions, normals, uvs and indices."""

    def __init__(self):
        self.p, self.n, self.t, self.i = [], [], [], []

    @property
    def triangles(self):
        return len(self.i) // 3

    def add_grid(self, pts, rect, close_u=False, close_v=False, flip=False, cap0=None, cap1=None, uv=None, normals=None):
        """Add a smooth grid surface. pts[i][j] are points; u runs along i.

        normals, when given, is a matching grid of analytic normals; otherwise
        normals are estimated from neighbouring points.
        """
        nu, nv = len(pts), len(pts[0])
        base = len(self.p)
        for i in range(nu):
            for j in range(nv):
                if normals is not None:
                    normal = v_norm(normals[i][j])
                else:
                    if close_u:
                        ia, ib = (i - 1) % (nu - 1), (i + 1) % (nu - 1)
                    else:
                        ia, ib = max(0, i - 1), min(nu - 1, i + 1)
                    ja, jb = (j - 1) % nv if close_v else max(0, j - 1), (j + 1) % nv if close_v else min(nv - 1, j + 1)
                    normal = v_cross(v_sub(pts[ib][j], pts[ia][j]), v_sub(pts[i][jb], pts[i][ja]))
                    if v_dot(normal, normal) < 1e-18:
                        normal = cap0 if (j == 0 and cap0) else cap1 if (j == nv - 1 and cap1) else (0.0, 1.0, 0.0)
                    normal = v_norm(normal)
                if flip:
                    normal = (-normal[0], -normal[1], -normal[2])
                self.p.append(pts[i][j])
                self.n.append(normal)
                self.t.append(rect.uv(*(uv(i, j) if uv else (i / (nu - 1), 1 - j / (nv - 1)))))
        # Seams are duplicated in the grid, so every quad uses column i + 1 directly.
        for i in range(nu - 1):
            for j in range(nv - 1):
                a = base + i * nv + j
                b = base + (i + 1) * nv + j
                c = base + i * nv + (j + 1)
                d = base + (i + 1) * nv + (j + 1)
                tris = (a, c, b, b, c, d) if flip else (a, b, c, b, d, c)
                self.i.extend(tris)
        for end, normal in ((0, cap0), (nv - 1, cap1)):
            if normal is None:
                continue
            ring = [pts[i][end] for i in range(nu - 1 if close_u else nu)]
            centre = tuple(sum(p[k] for p in ring) / len(ring) for k in range(3))
            idx = len(self.p)
            self.p.append(centre)
            self.n.append(v_norm(normal))
            self.t.append(rect.uv(0.5, 1.0 if end == 0 else 0.0))
            for i in range(len(ring)):
                a = base + i * nv + end
                b = base + ((i + 1) % nu) * nv + end
                self.i.extend((idx, a, b) if (end == 0) != flip else (idx, b, a))
        return self

    def add_face(self, corners, normal, uvs, rect):
        """Add a flat polygon (fan) with explicit per-corner uvs in 0..1."""
        base = len(self.p)
        for point, (u, v) in zip(corners, uvs):
            self.p.append(point)
            self.n.append(normal)
            self.t.append(rect.uv(u, v))
        for k in range(1, len(corners) - 1):
            self.i.extend((base, base + k, base + k + 1))
        return self

    def extend(self, other):
        base = len(self.p)
        self.p.extend(other.p)
        self.n.extend(other.n)
        self.t.extend(other.t)
        self.i.extend(i + base for i in other.i)
        return self

    def move(self, x=0.0, y=0.0, z=0.0):
        self.p = [(p[0] + x, p[1] + y, p[2] + z) for p in self.p]
        return self

    def turn(self, rx=0.0, ry=0.0, rz=0.0):
        """Rotate in place by an XYZ Euler angle in degrees."""
        ax, ay, az = math.radians(rx), math.radians(ry), math.radians(rz)
        cx, sx, cy, sy, cz, sz = math.cos(ax), math.sin(ax), math.cos(ay), math.sin(ay), math.cos(az), math.sin(az)

        def apply(v):
            x, y, z = v
            x, y, z = x * cz - y * sz, x * sz + y * cz, z  # Z
            x, y, z = x * cy + z * sy, y, -x * sy + z * cy  # Y
            return (x, y * cx - z * sx, y * sx + z * cx)  # X

        self.p = [apply(p) for p in self.p]
        self.n = [apply(n) for n in self.n]
        return self

    def scale(self, sx=1.0, sy=None, sz=None):
        sy = sx if sy is None else sy
        sz = sx if sz is None else sz
        self.p = [(p[0] * sx, p[1] * sy, p[2] * sz) for p in self.p]
        self.n = [v_norm((n[0] / sx, n[1] / sy, n[2] / sz)) for n in self.n]
        if sx * sy * sz < 0:
            for k in range(0, len(self.i), 3):
                self.i[k + 1], self.i[k + 2] = self.i[k + 2], self.i[k + 1]
        return self


# --- primitives -------------------------------------------------------------

def sel(rx, ry, rz, rect, e1=1.0, e2=1.0, seg=20, rings=12, uvfn=None, **kw):
    """Superellipsoid: e=1 is an ellipsoid, small e is a rounded box. Front is +Z."""
    pts, nrm = [], []
    for i in range(seg + 1):
        a = -math.pi + 2 * math.pi * i / seg
        row, nrow = [], []
        for j in range(rings + 1):
            v = -math.pi / 2 + math.pi * j / rings
            cv, sv = abs(math.cos(v)) ** e1, sgnpow(math.sin(v), e1)
            row.append((rx * cv * sgnpow(math.sin(a), e2), ry * sv, rz * cv * sgnpow(math.cos(a), e2)))
            cn = abs(math.cos(v)) ** (2 - e1)
            nrow.append((cn * sgnpow(math.cos(a), 2 - e2) / rx, sgnpow(math.sin(v), 2 - e1) / ry, cn * sgnpow(math.sin(a), 2 - e2) / rz))
        pts.append(row)
        nrm.append(nrow)
    if uvfn is not None:
        kw['uv'] = lambda i, j: uvfn(*pts[i][j])
    return Geo().add_grid(pts, rect, close_u=True, cap0=(0.0, -1.0, 0.0), cap1=(0.0, 1.0, 0.0), normals=nrm, **kw)


def planar_y(rx, rz):
    """Top-down texture mapping for a superellipsoid (u along x, v along z)."""
    return lambda x, y, z: (0.5 + x / (2 * rx), 0.5 + z / (2 * rz))


def sel_uv(rx, ry, rz, e1, e2, x, y):
    """Texture coordinate of a point on the front (+Z) of a superellipsoid."""
    u = math.asin(max(-1.0, min(1.0, sgnpow(x / rx, 1 / e2)))) / (2 * math.pi) + 0.5
    v = math.asin(max(-1.0, min(1.0, sgnpow(y / ry, 1 / e1)))) / math.pi + 0.5
    return (u, 1 - v)


def lathe(profile, rect, seg=24, **kw):
    """Surface of revolution around Y. profile is [(radius, y), ...] bottom to top."""
    n = len(profile)
    tangents = []
    for k in range(n):
        a, b = profile[max(0, k - 1)], profile[min(n - 1, k + 1)]
        tangents.append(v_norm((b[0] - a[0], b[1] - a[1], 0.0)))
    pts, nrm = [], []
    for i in range(seg + 1):
        a = -math.pi + 2 * math.pi * i / seg
        pts.append([(r * math.sin(a), y, r * math.cos(a)) for r, y in profile])
        nrm.append([(t[1] * math.sin(a), -t[0], t[1] * math.cos(a)) for t in tangents])
    return Geo().add_grid(pts, rect, close_u=True, normals=nrm, **kw)


def capsule(r0, r1, length, rect, seg=14, rings=4):
    """Capsule hanging down from the origin: radius r0 at y=0, r1 at y=-length."""
    profile = [(r1 * math.sin(math.pi / 2 * k / rings), -length - r1 * math.cos(math.pi / 2 * k / rings)) for k in range(rings + 1)]
    profile += [(r0 * math.sin(math.pi / 2 * (1 - k / rings)), r0 * math.cos(math.pi / 2 * (1 - k / rings))) for k in range(rings + 1)]
    return lathe(profile, rect, seg, cap0=(0.0, -1.0, 0.0), cap1=(0.0, 1.0, 0.0))


def tube(path, radius, rect, seg=10, closed=False, **kw):
    """Round tube along a polyline. radius is a number or one radius per point."""
    n = len(path)
    radii = radius if isinstance(radius, (list, tuple)) else [radius] * n
    tangents = []
    for k in range(n):
        a = path[(k - 1) % n] if (closed or k > 0) else path[k]
        b = path[(k + 1) % n] if (closed or k < n - 1) else path[k]
        tangents.append(v_norm(v_sub(b, a)))
    normal = (1.0, 0.0, 0.0)
    if abs(v_dot(normal, tangents[0])) > 0.9:
        normal = (0.0, 0.0, 1.0)
    frames = []
    for t in tangents:
        normal = v_norm(v_sub(normal, tuple(v_dot(normal, t) * c for c in t)))
        frames.append((normal, v_cross(t, normal)))
    pts, nrm = [], []
    for i in range(seg + 1):
        b = 2 * math.pi * i / seg
        row, nrow = [], []
        for k in range(n):
            nrm_k, bin_ = frames[k]
            row.append(tuple(path[k][c] + radii[k] * (math.cos(b) * nrm_k[c] + math.sin(b) * bin_[c]) for c in range(3)))
            nrow.append(tuple(math.cos(b) * nrm_k[c] + math.sin(b) * bin_[c] for c in range(3)))
        pts.append(row)
        nrm.append(nrow)
    if closed:
        pts = [row + [row[0]] for row in pts]
        nrm = [row + [row[0]] for row in nrm]
    return Geo().add_grid(pts, rect, close_u=True, close_v=closed, normals=nrm, **kw)


def box(sx, sy, sz, rect, faces=None):
    """Sharp box centred on the origin. faces maps '+z' etc. to a Rect."""
    hx, hy, hz = sx / 2, sy / 2, sz / 2
    faces = faces or {}
    geo = Geo()
    spec = {
        '+z': ([(-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz)], (0, 0, 1)),
        '-z': ([(hx, -hy, -hz), (-hx, -hy, -hz), (-hx, hy, -hz), (hx, hy, -hz)], (0, 0, -1)),
        '+x': ([(hx, -hy, hz), (hx, -hy, -hz), (hx, hy, -hz), (hx, hy, hz)], (1, 0, 0)),
        '-x': ([(-hx, -hy, -hz), (-hx, -hy, hz), (-hx, hy, hz), (-hx, hy, -hz)], (-1, 0, 0)),
        '+y': ([(-hx, hy, hz), (hx, hy, hz), (hx, hy, -hz), (-hx, hy, -hz)], (0, 1, 0)),
        '-y': ([(-hx, -hy, -hz), (hx, -hy, -hz), (hx, -hy, hz), (-hx, -hy, hz)], (0, -1, 0)),
    }
    for name, (corners, normal) in spec.items():
        geo.add_face(corners, normal, [(0, 1), (1, 1), (1, 0), (0, 0)], faces.get(name, rect))
    return geo


def quad(w, h, rect, axis='z'):
    """Single flat rectangle facing +Z (or +Y / -Z / +X) centred on the origin."""
    hw, hh = w / 2, h / 2
    if axis == 'y':
        corners, normal = [(-hw, 0, hh), (hw, 0, hh), (hw, 0, -hh), (-hw, 0, -hh)], (0, 1, 0)
    elif axis == '-z':
        corners, normal = [(hw, -hh, 0), (-hw, -hh, 0), (-hw, hh, 0), (hw, hh, 0)], (0, 0, -1)
    elif axis == 'x':
        corners, normal = [(0, -hh, hw), (0, -hh, -hw), (0, hh, -hw), (0, hh, hw)], (1, 0, 0)
    else:
        corners, normal = [(-hw, -hh, 0), (hw, -hh, 0), (hw, hh, 0), (-hw, hh, 0)], (0, 0, 1)
    return Geo().add_face(corners, normal, [(0, 1), (1, 1), (1, 0), (0, 0)], rect)


def join(*geos):
    out = Geo()
    for g in geos:
        out.extend(g)
    return out


# --- document ---------------------------------------------------------------

class Clip:
    def __init__(self, name, times):
        self.name, self.times = name, list(times)
        self.tracks = {}

    def key(self, node, rot=None, pos=None, scale=None, times=None):
        """Set one track; each argument is a list with one value per key time.

        Rotations are XYZ Euler angles in degrees, or a quaternion [x, y, z, w].
        """
        times = list(times) if times is not None else self.times
        if rot is not None:
            self.tracks.setdefault(node, {})['rotation'] = (times, [list(r) if len(r) == 4 else euler_xyz(*r) for r in rot])
        if pos is not None:
            self.tracks.setdefault(node, {})['translation'] = (times, [list(p) for p in pos])
        if scale is not None:
            self.tracks.setdefault(node, {})['scale'] = (times, [list(s) if isinstance(s, (list, tuple)) else [s, s, s] for s in scale])
        return self


class Doc:
    def __init__(self, name, sheet):
        self.name, self.sheet = name, sheet
        self.nodes, self.index, self.clips = [], {}, []
        self.node('root', parent=None)

    def node(self, name, parent='root', pos=(0.0, 0.0, 0.0), rot=(0.0, 0.0, 0.0), scale=(1.0, 1.0, 1.0), geo=None):
        if name in self.index:
            raise ValueError(f'duplicate node {name}')
        if parent is not None and parent not in self.index:
            raise ValueError(f'unknown parent {parent}')
        self.index[name] = len(self.nodes)
        self.nodes.append(dict(name=name, parent=parent, pos=list(pos), rot=list(rot), scale=list(scale), geo=geo))
        return name

    def clip(self, name, times):
        c = Clip(name, times)
        self.clips.append(c)
        return c

    def triangles(self):
        return sum(n['geo'].triangles for n in self.nodes if n['geo'])

    def write(self):
        blob, views, accessors, meshes = bytearray(), [], [], []

        def view(data, target=None):
            while len(blob) % 4:
                blob.append(0)
            views.append(dict(buffer=0, byteOffset=len(blob), byteLength=len(data), **({'target': target} if target else {})))
            blob.extend(data)
            return len(views) - 1

        def accessor(data, kind, component, target=None, minmax=False):
            values = struct.pack('<%d%s' % (len(data), component), *data)
            width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[kind]
            item = dict(bufferView=view(values, target), componentType={'f': 5126, 'I': 5125, 'H': 5123}[component],
                        count=len(data) // width, type=kind)
            if minmax:
                # Bound each component of the serialized values, including float32 rounding.
                cols = list(zip(*struct.iter_unpack(f'<{width}{component}', values)))
                item['min'], item['max'] = [min(c) for c in cols], [max(c) for c in cols]
            accessors.append(item)
            return len(accessors) - 1

        def vec_accessor(values, kind, target=None, minmax=False):
            flat = [round(c, 6) for v in values for c in v]
            return accessor(flat, kind, 'f', target, minmax)

        for n in self.nodes:
            if not n['geo']:
                continue
            g = n['geo']
            large = len(g.p) > 65535
            attrs = dict(POSITION=vec_accessor(g.p, 'VEC3', 34962, minmax=True),
                         NORMAL=vec_accessor(g.n, 'VEC3', 34962), TEXCOORD_0=vec_accessor(g.t, 'VEC2', 34962))
            idx = accessor(g.i, 'SCALAR', 'I' if large else 'H', 34963)
            meshes.append(dict(name=n['name'], primitives=[dict(attributes=attrs, indices=idx, material=0)]))
            n['mesh'] = len(meshes) - 1
        images = [dict(bufferView=view(self.sheet.png(self.sheet.color)), mimeType='image/png', name=self.name + '-color'),
                  dict(bufferView=view(self.sheet.png(self.sheet.orm)), mimeType='image/png', name=self.name + '-orm')]
        gltf_nodes = []
        for n in self.nodes:
            item = dict(name=n['name'], translation=[round(c, 6) for c in n['pos']], rotation=[round(c, 6) for c in euler_xyz(*n['rot'])], scale=[round(c, 6) for c in n['scale']])
            if 'mesh' in n:
                item['mesh'] = n['mesh']
            kids = [k for k, m in enumerate(self.nodes) if m['parent'] == n['name']]
            if kids:
                item['children'] = kids
            gltf_nodes.append(item)
        animations = []
        for clip in self.clips:
            inputs = {}
            samplers, channels = [], []
            for node in sorted(clip.tracks):
                for path in ('translation', 'rotation', 'scale'):
                    if path not in clip.tracks[node]:
                        continue
                    times, values = clip.tracks[node][path]
                    key = tuple(times)
                    if key not in inputs:
                        inputs[key] = accessor([round(t, 6) for t in times], 'SCALAR', 'f', minmax=True)
                    samplers.append(dict(input=inputs[key], output=vec_accessor(values, 'VEC4' if path == 'rotation' else 'VEC3'), interpolation='LINEAR'))
                    channels.append(dict(sampler=len(samplers) - 1, target=dict(node=self.index[node], path=path)))
            animations.append(dict(name=clip.name, samplers=samplers, channels=channels))
        while len(blob) % 4:
            blob.append(0)
        gltf = dict(
            asset=dict(version='2.0', generator='poke-life make-appearance.py'),
            scene=0,
            scenes=[dict(name=self.name, nodes=[0])],
            nodes=gltf_nodes,
            meshes=meshes,
            materials=[dict(name=self.name, pbrMetallicRoughness=dict(baseColorTexture=dict(index=0), metallicRoughnessTexture=dict(index=1), metallicFactor=1.0, roughnessFactor=1.0))],
            textures=[dict(sampler=0, source=0), dict(sampler=0, source=1)],
            samplers=[dict(magFilter=9729, minFilter=9987, wrapS=33071, wrapT=33071)],
            images=images,
            bufferViews=views,
            accessors=accessors,
            buffers=[dict(byteLength=len(blob))],
        )
        if animations:
            gltf['animations'] = animations
        text = json.dumps(gltf, ensure_ascii=False, separators=(',', ':'), sort_keys=False).encode('utf8')
        text += b' ' * ((4 - len(text) % 4) % 4)
        total = 12 + 8 + len(text) + 8 + len(blob)
        return b''.join([
            struct.pack('<4sII', b'glTF', 2, total),
            struct.pack('<I4s', len(text), b'JSON'), text,
            struct.pack('<I4s', len(blob), b'BIN\x00'), bytes(blob),
        ])


def shade(hex_color, amount):
    """Lighten (amount > 0) or darken (amount < 0) a hex colour."""
    r, g, b = hex_color if isinstance(hex_color, tuple) else ImageColor.getrgb(hex_color)
    if amount >= 0:
        return tuple(int(c + (255 - c) * amount) for c in (r, g, b))
    return tuple(int(c * (1 + amount)) for c in (r, g, b))
