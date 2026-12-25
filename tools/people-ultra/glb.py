"""Zápis GLB: kvantizované atributy (KHR_mesh_quantization), řídké morfy, vlastní údaje v extras."""
import json, struct
import numpy as np


class Glb:
    def __init__(self):
        self.bin = bytearray(); self.views, self.acc, self.meshes, self.nodes = [], [], [], []

    def _view(self, data, target=None):
        while len(self.bin) % 4: self.bin.append(0)
        v = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if target: v['target'] = target
        self.bin += data; self.views.append(v)
        return len(self.views) - 1

    def _acc(self, a, ctype, typ, norm=False, stride=None, target=34962, mm=False):
        n = len(a); raw = a
        if stride and stride > a.dtype.itemsize * a.shape[1]:
            raw = np.zeros((n, stride // a.dtype.itemsize), a.dtype); raw[:, :a.shape[1]] = a
        view = self._view(raw.tobytes(), target)
        if stride: self.views[view]['byteStride'] = stride
        d = {'bufferView': view, 'componentType': ctype, 'count': n, 'type': typ}
        if norm: d['normalized'] = True
        if mm: d['min'] = [int(x) for x in a.min(0)]; d['max'] = [int(x) for x in a.max(0)]
        self.acc.append(d)
        return len(self.acc) - 1

    def mesh(self, name, pos, nor, uv, joints, weights, idx, extras=None, morphs=None, attrs=None):
        c = (pos.max(0) + pos.min(0)) / 2; h = float((pos.max(0) - pos.min(0)).max() / 2)
        q = np.round((pos - c) / h * 32767).astype(np.int16)
        at = {'POSITION': self._acc(q, 5122, 'VEC3', True, 8, mm=True),
              'NORMAL': self._acc(np.round(nor * 127).astype(np.int8), 5120, 'VEC3', True, 4),
              'JOINTS_0': self._acc(joints, 5121, 'VEC4'), 'WEIGHTS_0': self._acc(weights, 5121, 'VEC4', True)}
        if uv is not None: at['TEXCOORD_0'] = self._acc(np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16), 5123, 'VEC2', True)
        for k, a in (attrs or {}).items(): at[k] = self._acc(a, 5121, 'VEC4', True)
        big = len(pos) > 65535
        ia = self._acc(idx.astype(np.uint32 if big else np.uint16).reshape(-1, 1), 5125 if big else 5123, 'SCALAR', target=34963)
        prim = {'attributes': at, 'indices': ia}
        ex = dict(extras or {})
        if morphs:
            prim['targets'] = []; ex['targetNames'] = list(morphs)
            for m in morphs.values():
                hit = np.where(np.abs(m).max(1) > 2e-5)[0]
                val = np.round(m[hit] / h * 32767).astype(np.int16)
                full = np.zeros((len(pos), 3), np.int16); full[hit] = val
                vi = self._view(hit.astype(np.uint16).tobytes()); vv = np.zeros((len(hit), 4), np.int16); vv[:, :3] = val
                # řídký accessor musí mít hodnoty těsně za sebou (bez výplně)
                vv = self._view(val.tobytes())
                self.acc.append({'componentType': 5122, 'normalized': True, 'count': len(pos), 'type': 'VEC3',
                                 'min': [int(x) for x in full.min(0)], 'max': [int(x) for x in full.max(0)],
                                 'sparse': {'count': len(hit), 'indices': {'bufferView': vi, 'componentType': 5123}, 'values': {'bufferView': vv}}})
                prim['targets'].append({'POSITION': len(self.acc) - 1})
        self.meshes.append({'name': name, 'primitives': [prim], 'extras': ex})
        self.nodes.append({'name': name, 'mesh': len(self.meshes) - 1, 'translation': [float(x) for x in c], 'scale': [h] * 3})

    def save(self, path, extras):
        while len(self.bin) % 4: self.bin.append(0)
        g = {'asset': {'version': '2.0', 'generator': 'tools/people-ultra', 'copyright': 'CC0 1.0 (MakeHuman)', 'extras': extras},
             'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
             'scene': 0, 'scenes': [{'nodes': list(range(len(self.nodes)))}], 'nodes': self.nodes, 'meshes': self.meshes,
             'accessors': self.acc, 'bufferViews': self.views, 'buffers': [{'byteLength': len(self.bin)}]}
        js = json.dumps(g, separators=(',', ':'), ensure_ascii=False).encode()
        js += b' ' * (-len(js) % 4)
        with open(path, 'wb') as f:
            f.write(struct.pack('<III', 0x46546C67, 2, 28 + len(js) + len(self.bin)))
            f.write(struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(self.bin), 0x004E4942) + self.bin)
