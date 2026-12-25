"""Čtení dat MakeHuman (CC0): základní síť, morfy, kostra, váhy a oblečení (.mhclo). Bez kódu MakeHuman (AGPL)."""
import json, os
import numpy as np


def load_obj(path):
    """v (n,3), vt (m,2), faces: [(skupina, [(vi, ti), ...]), ...]"""
    v, vt, faces, group = [], [], [], ''
    for line in open(path, encoding='utf-8', errors='replace'):
        p = line.split()
        if not p: continue
        if p[0] == 'v': v.append([float(x) for x in p[1:4]])
        elif p[0] == 'vt': vt.append([float(x) for x in p[1:3]])
        elif p[0] in ('g', 'o') and len(p) > 1: group = p[1]
        elif p[0] == 'f':
            faces.append((group, [tuple(int(x) - 1 if x else -1 for x in (q.split('/') + [''])[:2]) for q in p[1:]]))
    return np.array(v), np.array(vt) if vt else np.zeros((0, 2)), faces


class Base:
    def __init__(self, mh_data):
        self.dir = mh_data
        self.v, self.vt, self.faces = load_obj(f'{mh_data}/3dobjs/base.obj')
        sk = json.load(open(f'{mh_data}/rigs/default.mhskel'))
        self.bones, self.joints = sk['bones'], sk['joints']
        w = json.load(open(f'{mh_data}/rigs/default_weights.mhw'))['weights']
        self.names = list(self.bones)
        self.bi = {n: i for i, n in enumerate(self.names)}
        self.W = np.zeros((len(self.v), len(self.names)))
        for n, rows in w.items():
            for vi, x in rows: self.W[vi, self.bi[n]] = x
        s = self.W.sum(1, keepdims=True)
        self.W = np.where(s > 0, self.W / np.maximum(s, 1e-9), 0)
        self._t = {}

    def target(self, name):
        """posuny vrcholů morfu (cesta bez přípony vůči targets/)"""
        if name not in self._t:
            d = np.zeros_like(self.v)
            for line in open(f'{self.dir}/targets/{name}.target', encoding='utf-8', errors='replace'):
                p = line.split()
                if len(p) == 4 and p[0][0] != '#': d[int(p[0])] += [float(x) for x in p[1:]]
            self._t[name] = d
        return self._t[name]

    def shape(self, sex, age, muscle, weight, race, height=0.5, details=()):
        """
        Tělo z makro morfů. age: {'child','young','old'} → podíl; muscle/weight 0..1 (0,5 průměr);
        race: {'caucasian','asian','african'} → podíl; details: [(morf, váha)].
        """
        def tri(x): return {'min': max(0, 1 - 2 * x), 'average': 1 - abs(2 * x - 1), 'max': max(0, 2 * x - 1)}
        v = self.v.copy()
        m, w, h = tri(muscle), tri(weight), tri(height)
        for a, ka in age.items():
            for r, kr in race.items():
                if ka * kr: v += ka * kr * self.target(f'macrodetails/{r}-{sex}-{a}')
            for mn, km in m.items():
                for wn, kw in w.items():
                    k = ka * km * kw
                    if not k: continue
                    v += k * self.target(f'macrodetails/universal-{sex}-{a}-{mn}muscle-{wn}weight')
                    for hn in ('min', 'max'):
                        if h[hn]: v += k * h[hn] * self.target(f'macrodetails/height/{sex}-{a}-{mn}muscle-{wn}weight-{hn}height')
        for name, k in details: v += k * self.target(name)
        return v

    def joint(self, v, key): return v[self.joints[key]].mean(0)
    def head(self, v, bone): return self.joint(v, self.bones[bone]['head'])
    def tail(self, v, bone): return self.joint(v, self.bones[bone]['tail'])


class Clothes:
    """oblečení nebo vlasy navázané na základní síť (mhclo): poloha = barycentrická kombinace 3 vrcholů + odsazení"""
    def __init__(self, path):
        self.dir = os.path.dirname(path)
        self.scale, self.delete, self.material, rows, mode = {}, set(), None, [], None
        obj = None
        for line in open(path, encoding='utf-8', errors='replace'):
            p = line.split()
            if not p or p[0].startswith('#'): continue
            if p[0] in ('x_scale', 'y_scale', 'z_scale'): self.scale['xyz'.index(p[0][0])] = (int(p[1]), int(p[2]), float(p[3])); mode = None
            elif p[0] == 'verts': mode = 'v'
            elif p[0] == 'delete_verts': mode = 'd'
            elif p[0] == 'obj_file': obj = p[1]
            elif p[0] == 'material': self.material = ' '.join(p[1:])
            elif mode == 'v' and (p[0].lstrip('-').isdigit()): rows.append([float(x) for x in p])
            elif mode == 'd':
                i = 0
                while i < len(p):
                    if i + 2 < len(p) and p[i + 1] == '-': self.delete.update(range(int(p[i]), int(p[i + 2]) + 1)); i += 3
                    else: self.delete.add(int(p[i])); i += 1
        n = len(rows)
        self.ref = np.zeros((n, 3), int); self.w = np.zeros((n, 3)); self.off = np.zeros((n, 3))
        for i, r in enumerate(rows):
            if len(r) == 1: self.ref[i] = int(r[0]); self.w[i, 0] = 1
            else: self.ref[i] = r[:3]; self.w[i] = r[3:6]; self.off[i] = r[6:9]
        self.v0, self.vt, self.faces = load_obj(f'{self.dir}/{obj}')

    def fit(self, v):
        s = np.array([abs(v[self.scale[a][0], a] - v[self.scale[a][1], a]) / self.scale[a][2] if a in self.scale else 1.0 for a in range(3)])
        return (v[self.ref] * self.w[:, :, None]).sum(1) + self.off * s

    def weights(self, W):
        w = (W[self.ref] * np.maximum(self.w, 0)[:, :, None]).sum(1)
        return w / np.maximum(w.sum(1, keepdims=True), 1e-9)


def rot(axis, a):
    """matice otočení kolem osy (Rodrigues)"""
    x = np.asarray(axis, float); x = x / np.linalg.norm(x)
    K = np.array([[0, -x[2], x[1]], [x[2], 0, -x[0]], [-x[1], x[0], 0]])
    return np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K


def align(a, b):
    """nejkratší otočení směru a na b"""
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b)
    c = np.cross(a, b); s = np.linalg.norm(c)
    return np.eye(3) if s < 1e-9 else rot(c, np.arctan2(s, a @ b))
