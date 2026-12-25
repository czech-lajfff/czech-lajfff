#!/usr/bin/env python3
"""
Postavy pro úroveň Ultra: z dat MakeHuman (CC0) složí těla hry (public/people-ultra/*.glb) a textury (*.webp).
Popis, zdroje a otisky balíčků: docs/POSTAVY-ULTRA.md.

  python3 -I tools/people-ultra/build.py --mh=<makehuman>/makehuman/data --packs=<rozbalené balíčky> --out=public/people-ultra
Vyžaduje numpy, Pillow a scipy (jen offline nástroj, hra je nepotřebuje).
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from mh import Base, Clothes
from rig import BODIES, BONES, B, Pose, dims, smooth, top4
from glb import Glb
import textures
import extra

arg = {a.split('=')[0][2:]: a.split('=', 1)[1] for a in sys.argv[1:] if '=' in a}
MH, PACKS, OUT = arg['mh'], arg['packs'], arg['out']
SYS = PACKS + '/makehuman_system_assets/'
os.makedirs(OUT, exist_ok=True)

PART = dict(SKIN=0, HAIR=1, TOP=2, BOTTOM=3, SHOES=4, ACCENT=5, SLEEVE=6, SHIN=7, FACE=8, DETAIL=9, SPARE=10, SOLE=11)
C = {'caucasian': 1}
# tvar těla: pohlaví, věk, svaly, váha, výška (MakeHuman, 0–1) a drobné úpravy obličeje
SHAPES = {
    'man': ('male', {'young': 1}, .62, .48, C, .5, []),
    'man-broad': ('male', {'young': .65, 'old': .35}, .42, .80, C, .5, []),
    'woman': ('female', {'young': 1}, .5, .42, C, .5, []),
    'woman-bob': ('female', {'young': .85, 'old': .15}, .5, .5, C, .5, []),
    'boy': ('male', {'child': .85, 'young': .15}, .5, .45, C, .5, []),
    'girl': ('female', {'child': .9, 'young': .1}, .5, .45, C, .5, []),
    'senior-man': ('male', {'old': .85, 'young': .15}, .42, .62, C, .5, []),
    'senior-woman': ('female', {'old': .85, 'young': .15}, .42, .58, C, .5, []),
}
HAIR = {
    'short': SYS + 'hair/short02/short02.mhclo', 'crop': SYS + 'hair/short04/short04.mhclo', 'long': SYS + 'hair/long01/long01.mhclo',
    'bob': PACKS + '/hair01/hair/toigo_blunt_bob/toigo_blunt_bob.mhclo', 'ponytail': SYS + 'hair/ponytail01/ponytail01.mhclo',
}   # drdol ('bun') vzniká z culíku, viz extra.bun
K = SYS + 'clothes/'
# oděv: soubor, výběr komponent podle počtu vrcholů (None = vše), oblast mazání kůže ('top' / 'bottom'), barva z palety
GARMENTS = {
    'tee': dict(m=(K + 'male_casualsuit06/male_casualsuit06.mhclo', [2822]), f=(K + 'female_casualsuit01/female_casualsuit01.mhclo', [1311]), zone='top', part='TOP'),
    'shirt': dict(m=(K + 'male_casualsuit03/male_casualsuit03.mhclo', [1613]), zone='top', part='TOP'),
    'jacket': dict(m=(K + 'male_casualsuit05/male_casualsuit05.mhclo', [1659, 373, 277]), zone='top', part='TOP'),
    'jeans': dict(m=(K + 'male_casualsuit03/male_casualsuit03.mhclo', [886]), f=(K + 'female_casualsuit01/female_casualsuit01.mhclo', [886]), zone='bottom', part='BOTTOM'),
    'skirt': dict(m=(K + 'female_elegantsuit01/female_elegantsuit01.mhclo', [395]), zone='bottom', part='BOTTOM', only='f'),
    'hat': dict(m=(SYS + 'clothes/fedora01/fedora01.mhclo', None), zone='hat', part='ACCENT'),
    'shoes': dict(m=(K + 'shoes01/shoes01.mhclo', None), zone='shoes', part='SHOES'),
}
BIT = {g: i for i, g in enumerate(['tee', 'shirt', 'jacket', 'coat', 'jeans', 'shorts', 'skirt', 'shoes', 'cap', 'hat'])}


def components(c):
    p = np.arange(len(c.v0))
    def f(x):
        while p[x] != x: p[x] = p[p[x]]; x = p[x]
        return x
    for _, fc in c.faces:
        a = f(fc[0][0])
        for q in fc[1:]: p[f(q[0])] = a
    root = np.array([f(i) for i in range(len(p))])
    return {r: np.where(root == r)[0] for r in np.unique(root)}


def triangles(faces, keep=None):
    """trojúhelníky rohů (vrchol, uv) z mnohoúhelníků; čtverec podle MakeHuman pevnou úhlopříčkou"""
    out = []
    for fc in faces:
        if keep is not None and not all(keep[q[0]] for q in fc): continue
        for i in range(1, len(fc) - 1): out.append((fc[0], fc[i], fc[i + 1]))
    return out


def normals(p, tris):
    t = np.array([[q[0] for q in x] for x in tris])
    n = np.cross(p[t[:, 1]] - p[t[:, 0]], p[t[:, 2]] - p[t[:, 0]])
    out = np.zeros_like(p)
    for k in range(3): np.add.at(out, t[:, k], n)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def corners(tris):
    """jedinečné dvojice (vrchol, uv) → index vrcholu a uv, trojúhelníky"""
    m, vi, ti, idx = {}, [], [], []
    for x in tris:
        for q in x:
            if q not in m: m[q] = len(vi); vi.append(q[0]); ti.append(q[1])
            idx.append(m[q])
    return np.array(vi), np.array(ti), np.array(idx)


def main():
    base = Base(MH)
    body_faces = [f for g, f in base.faces if g == 'body']
    cache = {}
    def clothes(path):
        if path not in cache: cache[path] = Clothes(path)
        return cache[path]
    only = arg.get('only', '').split(',') if arg.get('only') else list(SHAPES)
    uvbox = textures.build(OUT, SYS, PACKS, clothes, GARMENTS, HAIR, components, skip=arg.get('textures') == '0')
    for name in only:
        sex, age, mus, wei, race, hei, det = SHAPES[name]
        female = sex == 'female'
        if female: det = [('breast/nipple-size-decr', 1), ('breast/nipple-point-decr', 1)]
        v = base.shape(sex, age, mus, wei, race, hei, det)
        # podrážka: nejnižší bod boty vůči chodidlu, v metrech
        sh = clothes(GARMENTS['shoes']['m'][0]).fit(v)
        b = BODIES[name]
        k = b['h'] / (v[:13380, 1].max() - v[:13380, 1].min())
        sole = max(0.0, (v[:13380, 1].min() - sh[:, 1].min()) * k)
        pose = Pose(base, v, b, sole)
        g = Glb(); H = b['h']
        yA = (v[:, 1] - pose.origin[1]) * pose.s   # výška v póze A (oblasti mazání)
        hide = np.zeros(len(base.v), int)
        garments = {}
        for gn, gd in GARMENTS.items():
            if gd.get('only') == 'f' and not female: continue
            path, sel = gd['f'] if female and 'f' in gd else gd['m']
            c = clothes(path)
            comp = components(c)
            keep = np.zeros(len(c.v0), bool); flat = np.zeros(len(c.v0), bool)
            for vs in comp.values():
                if sel is None or len(vs) in sel: keep[vs] = True
            garments[gn] = (c, keep)
            dl = np.zeros(len(base.v), bool); dl[[i for i in c.delete if i < len(base.v)]] = True
            if gd['zone'] == 'top': dl &= yA > .555 * H
            elif gd['zone'] == 'bottom': dl &= yA < .575 * H
            if gn == 'skirt': dl &= yA > .40 * H
            hide[dl] |= 1 << BIT[gn]
            if gn == 'jacket': hide[dl] |= 1 << BIT['coat']

        def expr(names): return base.shape(sex, age, mus, wei, race, hei, list(det) + names)
        E = 'expression/units/caucasian/'
        shapes = {
            'blink': expr([(E + 'eye-left-closure', 1), (E + 'eye-right-closure', 1)]),
            'smile': expr([(E + 'mouth-corner-puller', .7), (E + 'mouth-part-later', .15)]),
            'open': expr([(E + 'mouth-open', .6)]),
            'brow': expr([(E + 'eyebrows-left-up', 1), (E + 'eyebrows-right-up', 1)]),
        }

        def emit(mname, vA, W, tris, uvs, part, meta_hide=None, morph=None, rigid=None, extras=None, paint=None, shift=0):
            p = pose.apply(vA, W)
            mo = {k: pose.apply(q, W) - p for k, q in morph.items()} if morph else None
            G = pose.game_weights(p, W)
            if rigid is not None: G = rigid(p, G)
            return put(mname, extra.sculpt_shoulders(pose.d, p) + shift, G, tris, uvs, part, meta_hide, mo, paint)

        def put(mname, p, G, tris, uvs, part, meta_hide=None, morph=None, paint=None):
            n = normals(p, tris)
            if mname.startswith('hair-'):
                # normály vlasů z větší části podle tvaru hlavy: prameny se pak nelesknou po ploškách
                c = np.array([0, pose.points['L_EYE'][1] + .01 * H, pose.points['L_EYE'][2] - .045 * H]); r = p - c
                r[:, 1] = np.where(r[:, 1] < 0, r[:, 1] * .25, r[:, 1]); r /= np.maximum(np.linalg.norm(r, axis=1, keepdims=True), 1e-9)
                n = n * np.sign((n * r).sum(1) + 1e-9)[:, None] * .35 + r * .65; n /= np.linalg.norm(n, axis=1, keepdims=True)
            vi, ti, idx = corners(tris)
            if mname == 'eyes':  # průhledná rohovka až za bulvou, kreslí se v jednom volání
                q = idx.reshape(-1, 3); u = uvs[ti][q].mean(1); front = (u[:, 0] > .88) & (u[:, 1] < .12)
                print('  rohovka', front.sum()); idx = np.concatenate([q[~front], q[front]]).ravel()
            jt, wt = top4(G[vi])
            uv = uvs[ti] if len(uvs) else np.zeros((len(vi), 2)); uv = np.stack([uv[:, 0], 1 - uv[:, 1]], 1)
            meta = np.zeros((len(vi), 4), np.uint8); meta[:, 0] = part[vi] if isinstance(part, np.ndarray) else part
            if meta_hide is not None: meta[:, 1] = meta_hide[vi] & 255; meta[:, 2] = meta_hide[vi] >> 8
            if paint is not None: meta[:, 3] = paint[vi]
            mo = {k: q[vi] for k, q in morph.items()} if morph else None
            g.mesh(mname, p[vi], n[vi], uv, jt, wt, idx, None, mo, {'_META': meta})
            print(f'  {name}/{mname}: {len(vi)} vrcholů, {len(idx) // 3} trojúhelníků')
            return p

        nb = nb0 = 13380
        W = base.W
        bt = triangles(body_faces)
        # kůže: `part` 1 = noha (punčocháče), čtvrtá složka 255 = vše kromě paží
        ws = lambda *k: sum(W[:, i] for n, i in base.bi.items() if n.startswith(k))
        leg = (ws('upperleg', 'lowerleg', 'foot', 'toe') > .5).astype(np.uint8)
        arm = ws('shoulder', 'upperarm', 'lowerarm', 'wrist', 'metacarpal', 'finger', 'clavicle')
        suit = ((arm - ws('clavicle', 'shoulder') < .5) * 255).astype(np.uint8)     # trup a nohy; střih plavek počítá shader z klidové polohy
        sp0 = extra.sculpt_shoulders(pose.d, pose.apply(v, W)); sn = normals(sp0, bt); tuck = np.zeros(len(base.v), bool)
        for gn, (c, keep) in garments.items():
            if gn not in ('tee', 'shirt', 'jacket', 'jeans', 'skirt'): continue
            CW = c.weights(W); q = extra.sculpt_shoulders(pose.d, pose.apply(c.fit(v), CW)); t = triangles([f for _, f in c.faces], keep)
            cov = np.zeros(len(base.v), bool); cov[:nb0] = extra.covered(sp0[:nb0], sn[:nb0], q, t, .04 if gn == 'skirt' else .02)
            tuck |= cov
            if gn in ('tee', 'shirt', 'jacket'): 
                cov &= arm < .9
                cov &= ~((np.abs(sp0[:, 0]) < .047 * H) & (sp0[:, 1] > .72 * H)) & (sp0[:, 1] < pose.d['neckY'] + .005 * H)   # výstřih a límec
            hide[cov] |= 1 << BIT[gn]
            if gn == 'jacket': hide[cov] |= 1 << BIT['coat']
            if gn == 'jeans': hide[(hide >> BIT['jeans'] & 1 == 1) & (sp0[:, 1] > .345 * H)] |= 1 << BIT['shorts']
        p = emit('skin', v, W, bt, base.vt, leg, hide, {k: q for k, q in shapes.items()}, paint=suit, shift=-.0045 * sn * tuck[:, None])   # pod oděvem o 4,5 mm dovnitř, ať neprosvítá
        rest = p
        # oči, obočí a řasy
        def cloth_mesh(mname, c, keep, uvs, part, morph=False, rigid=None, mh=None):
            t = triangles([f for _, f in c.faces], keep)
            emit(mname, c.fit(v), c.weights(W), t, uvs, part, mh, {k: c.fit(q) for k, q in shapes.items() if k in ('blink', 'brow')} if morph else None, rigid)
        eyes = clothes(SYS + 'eyes/high-poly/high-poly.mhclo')
        def eye_rig(p, G):
            G = np.zeros_like(G); G[:, B['L_EYE']] = p[:, 0] > 0; G[:, B['R_EYE']] = p[:, 0] <= 0
            return G
        cloth_mesh('eyes', eyes, None, eyes.vt, PART['FACE'], rigid=eye_rig)
        def head_rig(p, G):
            G = np.zeros_like(G); G[:, B['HEAD']] = 1
            return G
        br = clothes(SYS + f'eyebrows/{"eyebrow010" if female else "eyebrow001"}/{"eyebrow010" if female else "eyebrow001"}.mhclo')
        cloth_mesh('brows', br, None, br.vt, PART['HAIR'], True, head_rig)
        la = clothes(SYS + 'eyelashes/eyelashes01/eyelashes01.mhclo')
        cloth_mesh('lashes', la, None, la.vt, PART['FACE'], True, head_rig)
        d = pose.d
        def hair_rig(p, G):
            G = np.zeros_like(G); w = smooth(d['neckY'] + .02 * H, d['neckY'] - .06 * H, p[:, 1])
            G[:, B['HEAD']] = 1 - w; G[:, B['CHEST']] = w
            return G
        head = np.zeros(len(base.v), bool); head[:nb] = (W[:nb, base.bi['head']] > .5) & (p[:nb, 1] > pose.points['L_EYE'][1] - .01 * H)
        headgear = lambda p, G: head_rig(p, G)
        cp, cuv, ct, rim = extra.cap(p, head, np.array([0, pose.points['L_EYE'][1], p[head][:, 2].max() - .01 * H]), H)
        put('cap', cp, head_rig(cp, np.zeros((len(cp), len(BONES)))), ct, cuv, PART['ACCENT'])
        neck = np.zeros(len(base.v), bool); neck[:nb] = np.abs(p[:nb, 1] - pose.d['neckY'] - .012 * H) < .012 * H
        neck &= np.abs(p[:, 0]) < .05 * H
        sp, suv, st = extra.scarf(p[:nb], neck[:nb], pose.d)
        sg = np.zeros((len(sp), len(BONES))); sw = .4 * smooth(pose.d['neckY'] - .02 * H, pose.d['neckY'] + .03 * H, sp[:, 1]); sg[:, B['HEAD']] = sw; sg[:, B['CHEST']] = 1 - sw
        put('scarf', sp, sg, st, suv, PART['ACCENT'])
        hc = clothes(GARMENTS['hat']['m'][0]); hp = pose.apply(hc.fit(v), hc.weights(W)); brim = np.percentile(hp[:, 1], 30)
        for hn, path in HAIR.items():
            c = clothes(path); q = pose.apply(c.fit(v), c.weights(W))
            mh = (q[:, 1] > np.array([rim(z) for z in q[:, 2]]) + .004 * H).astype(int) << BIT['cap']
            mh |= (q[:, 1] > brim - .006 * H).astype(int) << BIT['hat']
            cloth_mesh('hair-' + hn, c, None, c.vt, PART['HAIR'], rigid=hair_rig, mh=mh)
        c = clothes(HAIR['ponytail']); q = extra.sculpt_shoulders(pose.d, pose.apply(c.fit(v), c.weights(W)))
        q, uv2, t2 = extra.bun(q, c.vt, triangles([f for _, f in c.faces]), components(c), H)
        mh = (q[:, 1] > np.array([rim(z) for z in q[:, 2]]) + .004 * H).astype(int) << BIT['cap']
        mh |= (q[:, 1] > brim - .006 * H).astype(int) << BIT['hat']
        put('hair-bun', q, head_rig(q, np.zeros((len(q), len(BONES)))), t2, uv2, PART['HAIR'], mh)
        for gn, (c, keep) in garments.items():
            part = textures.parts(gn, c, PART); CW = c.weights(W); mh = None
            if gn in ('shirt', 'jacket'):
                sl = sum(CW[:, i] for n, i in base.bi.items() if n.startswith(('upperarm', 'lowerarm', 'wrist')))
                part[sl > .5] = PART['SLEEVE']
            if gn == 'jacket':
                for vs in components(c).values():
                    if len(vs) in (277, 373): part[vs] = PART['DETAIL']
            if gn == 'shoes': mh = (part == PART['DETAIL']).astype(int) << BIT['jeans']   # ponožka pod nohavicí
            cloth_mesh(gn, c, keep, uvbox[(gn, c.dir)], part, mh=mh, rigid=head_rig if gn == 'hat' else None)
            if gn == 'jeans':
                q = extra.sculpt_shoulders(pose.d, pose.apply(c.fit(v), CW)); G2 = pose.game_weights(q, CW)
                q, t = extra.shorts(q, triangles([f for _, f in c.faces], keep), H)
                put('shorts', q, G2, t, uvbox[(gn, c.dir)], part)
            if gn == 'jacket':
                q = pose.apply(c.fit(v), CW); t = triangles([f for _, f in c.faces], keep)
                q, G2, uv2, t2, part2 = extra.coat_skirt(extra.sculpt_shoulders(pose.d, q), pose.game_weights(q, CW), uvbox[(gn, c.dir)], t, part, H)
                put('coat', q, G2, t2, uv2, part2)
        g.save(f'{OUT}/{name}.glb', {'body': name, 'height': H, 'sole': sole, 'bones': pose.bones(), 'boneNames': BONES,
                                     'palm': {s: [float(x) for x in pose.points[s + '_palm']] for s in 'LR'},
                                     'across': {s: [float(x) for x in pose.points[s + '_across']] for s in 'LR'}})
        print(name, 'podrážka %.3f' % sole, os.path.getsize(f'{OUT}/{name}.glb') // 1024, 'kB')


if __name__ == '__main__': main()
