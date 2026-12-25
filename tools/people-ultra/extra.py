"""Díly, které v balíčcích CC0 chybějí, sestavené z těla a oděvů v klidové póze hry: délka kabátu, čepice, šála."""
import numpy as np
from rig import B, smooth


def sculpt_shoulders(d, p):
    """
    Ramena po spuštění paží: klíční kost klesne a sval se zploští. Bez toho drží LBS rameno ve výšce z pózy A (vycpávky).
    Stejný posun pro kůži i oděvy.
    """
    H, sx, sy = d['H'], d['shoulderX'], d['shoulderY']
    q = p.copy(); ax = np.abs(p[:, 0])
    up = p[:, 1] - (sy - .012 * H)
    k = smooth(.035 * H, sx, ax) * smooth(0, .02 * H, up) * smooth(sy + .13 * H, sy + .07 * H, p[:, 1])
    q[:, 1] -= np.maximum(up, 0) * .42 * k
    out = ax - sx
    k = smooth(sy - .10 * H, sy - .01 * H, p[:, 1]) * (ax > sx)
    q[:, 0] -= np.sign(p[:, 0]) * np.maximum(out, 0) * .26 * k
    return q


def boundary(tris):
    e = {}
    for t in tris:
        a = [q[0] for q in t]
        for i in range(3): e.setdefault(frozenset((a[i], a[(i + 1) % 3])), []).append((a[i], a[(i + 1) % 3]))
    return [v[0] for v in e.values() if len(v) == 1]


def coat_skirt(p, G, uvs, tris, part, H, hem_y=.37):
    """prodlouží bundu od lemu dolů; vrátí rozšířené (p, G, uvs, tris, part)"""
    edges = boundary(tris)
    low = min(p[a, 1] for a, b in edges if abs(p[a, 0]) < .1 * H)
    nxt = {a: b for a, b in edges if max(p[a, 1], p[b, 1]) < low + .035 * H and max(abs(p[a, 0]), abs(p[b, 0])) < .135 * H}
    # nejdelší souvislý řetěz okraje = lem
    best = []
    starts = [a for a in nxt if a not in set(nxt.values())] or list(nxt)[:1]
    for s in starts:
        ch = [s]
        while ch[-1] in nxt and nxt[ch[-1]] != s and len(ch) < 999: ch.append(nxt[ch[-1]])
        closed = ch[-1] in nxt
        if len(ch) > len(best): best = ch; loop = closed
    ch = np.array(best); n = len(ch); rows = 14
    P0 = p[ch].copy()
    # díl začíná nad lemem bundy a překryje ho (přisazený pas kabátu)
    o = P0 - [0, 0, P0[:, 2].mean()]; o[:, 1] = 0; P0 += o / np.linalg.norm(o, axis=1, keepdims=True) * .0045 * H + [0, .022 * H, 0]
    Y = P0[:, 1]; drop = Y - hem_y * H
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P0, axis=0), axis=1))])
    # hladký kus látky uprostřed zad: měřítko UV podle okolních trojúhelníků
    t = np.array([[q[0] for q in x] for x in tris]); tu = np.array([[q[1] for q in x] for x in tris])
    c = p[t].mean(1); near = np.argsort((c[:, 0]) ** 2 + (c[:, 1] - .67 * H) ** 2 + 4 * np.maximum(c[:, 2] + .02 * H, 0) ** 2)[:30]
    e1 = np.linalg.norm(p[t[near, 1]] - p[t[near, 0]], axis=1); u1 = np.linalg.norm(uvs[tu[near, 1]] - uvs[tu[near, 0]], axis=1)
    dens = np.median(u1 / np.maximum(e1, 1e-6)); cuv = uvs[tu[near]].mean((0, 1)); half = .055
    tri = lambda x: np.abs((x / (2 * half)) % 2 - 1) * 2 * half - half
    nb, nu = len(p), len(uvs)
    pp, gg, uu, tt = [p], [G], [uvs], list(tris)
    centre = np.array([0, 0, P0[:, 2].mean()])
    base = G[ch].copy()
    for r in range(rows + 1):
        k = r / rows
        q = P0.copy(); q[:, 1] = Y - drop * k
        rad = q - centre; rad[:, 1] = 0
        l = np.linalg.norm(rad, axis=1, keepdims=True); a = np.arctan2(rad[:, 2], rad[:, 0])
        # mírné rozšíření a volné svislé záhyby, které k lemu zesílí
        fold = .0055 * H * k * (np.sin(a * 7 + .6) + .5 * np.sin(a * 13 + 2))
        q += rad / l * (.018 * H * k + fold)[:, None]
        w = np.zeros_like(base); side = smooth(-.05 * H, .05 * H, q[:, 0])
        m = .8 * smooth(0, .75, k)
        w[:, B['L_THIGH']] = side * m * .75; w[:, B['R_THIGH']] = (1 - side) * m * .75
        w[:, B['L_HIP_HALF']] = side * m * .25; w[:, B['R_HIP_HALF']] = (1 - side) * m * .25
        gg.append(base * (1 - m) + w); pp.append(q)
        uu.append(np.stack([cuv[0] + tri(s * dens), cuv[1] + tri(np.full(n, float((drop * k).mean()) * dens))], 1))
    for r in range(rows):
        for i in range(n if loop else n - 1):
            j = (i + 1) % n; o = lambda a, b: (nb + a * n + b, nu + a * n + b)
            # hrana bundy a → b; nový pás navazuje opačným směrem
            tt += [(o(r, j), o(r, i), o(r + 1, i)), (o(r, j), o(r + 1, i), o(r + 1, j))]
    N = len(pp) - 1
    print('   kabát: lem', n, 'vrcholů, uzavřený' if loop else 'vrcholů, rozepnutý', 'výška lemu %.3f H' % (Y.mean() / H))
    return np.concatenate(pp), np.concatenate(gg), np.concatenate(uu), tt, np.concatenate([part, np.full(N * n, 2, np.uint8)])


def cap(p, head, eye, H, off=.011):
    """pletená čepice: hladká skořepina kolem lebky s ohrnutým lemem. Vrací p, uv, tris, rovinu lemu (y nad ní je pod čepicí)."""
    q = p[head]
    top = q[:, 1].max(); c = np.array([0, eye[1] + .018 * H, (q[:, 2].min() + eye[2]) / 2 + .002 * H])
    r = q - c; l = np.linalg.norm(r, axis=1); u = r / l[:, None]
    rim = lambda z: eye[1] + .020 * H + (z - eye[2]) * .28      # vpředu na čele, vzadu níž přes týl
    nt, na = 16, 48
    P, UV = [], []
    for i in range(nt + 5):
        k = min(i / nt, 1)
        for a in range(na + 1):
            an = 2 * np.pi * a / na
            th = k * 1.75
            for _ in range(2 if k == 1 else 1):
                dr = np.array([np.sin(th) * np.sin(an), np.cos(th), np.sin(th) * np.cos(an)])
                w = np.exp((u @ dr - 1) / .006); R = (w * l).sum() / max(w.sum(), 1e-9) if w.sum() > 1e-6 else np.interp(dr[1], [-1, 1], [l.min(), l.max()])
            # řada po poledníku od temene k lemu: bod na skořepině posunutý tak, aby poslední řada ležela v rovině lemu
            pt = c + dr * (R + off + .012 * np.cos(th) ** 2)
            P.append(pt); UV.append((a / na, 1 - k))
    P = np.array(P).reshape(nt + 5, na + 1, 3)
    # posunout řady podél poledníku, aby lem seděl v rovině
    for a in range(na + 1):
        m = P[:nt + 1, a].copy(); f = m[:, 1] - np.array([rim(z) for z in m[:, 2]])
        cut = nt
        for i in range(1, nt + 1):
            if f[i] <= 0: cut = i - 1 + f[i - 1] / (f[i - 1] - f[i]); break
        t = np.linspace(0, cut, nt + 1); i0 = np.minimum(t.astype(int), nt - 1); fr = (t - i0)[:, None]
        P[:nt + 1, a] = m[i0] * (1 - fr) + m[i0 + 1] * fr
        ax = np.array([P[nt, a, 0] - c[0], 0, P[nt, a, 2] - c[2]]); ax /= np.linalg.norm(ax)
        # ohrnutý lem: ven, nahoru a zpět k čepici; poslední řada zavřená dovnitř
        e = P[nt, a].copy(); hgt = .036 * H * .72
        P[nt, a] = e - ax * .006
        P[nt + 1, a] = e + ax * .003 - [0, .002, 0]
        P[nt + 2, a] = e + ax * .0075 + [0, .006, 0]
        P[nt + 3, a] = e + ax * .0065 + [0, hgt - .004, 0]
        P[nt + 4, a] = e + ax * .001 + [0, hgt, 0]
    uv = np.array(UV).reshape(nt + 5, na + 1, 2)
    uv[nt + 1:, :, 1] = np.array([0, .04, .22, .26])[:, None]
    # ohrnutý lem je rub téže pleteniny: vlastní vrcholy a opačné pořadí
    P = np.concatenate([P, P[nt:nt + 1]]); uv = np.concatenate([uv, np.stack([uv[nt, :, 0], np.zeros(na + 1)], 1)[None]])
    tris = []
    ix = lambda i, a: i * (na + 1) + a
    for i in range(nt + 4):
        lo = nt + 5 if i == nt else i
        for a in range(na):
            for t in ((ix(lo, a), ix(i + 1, a), ix(i + 1, a + 1)), (ix(lo, a), ix(i + 1, a + 1), ix(lo, a + 1))):
                tris.append(tuple((x, x) for x in (t if i < nt else t[::-1])))
    return P.reshape(-1, 3), uv.reshape(-1, 2), tris, rim


def scarf(p, neck, d):
    """šála obtočená kolem krku se dvěma volnými konci vpředu"""
    H = d['H']; q = p[neck]; c = np.array([0, d['neckY'] + .006 * H, q[:, 2].mean()])
    r = np.percentile(np.linalg.norm((q - c)[:, [0, 2]], axis=1), 90) + .017 * H
    n, m = 72, 14; P, UV = [], []
    for i in range(n + 1):
        t = i / n; a = t * 4 * np.pi + .3        # dva závity
        lift = .010 * H * np.sin(a / 2 + 1) - .004 * H * np.cos(a) + (.012 * H if t > .5 else -.004 * H)
        rr = r + .004 * H * np.sin(a * 1.5) + (.004 * H if t <= .5 else 0)
        o = np.array([np.sin(a), 0, np.cos(a)])
        ctr = c + o * rr + [0, lift - .012 * H * max(0, np.cos(a)), 0]
        for j in range(m + 1):
            b = 2 * np.pi * j / m; wob = 1 + .10 * np.sin(5 * a + 3 * b)
            P.append(ctr + (o * np.cos(b) * .012 * H + np.array([0, 1, 0]) * np.sin(b) * .019 * H) * wob); UV.append((t * 5 % 1 if False else t, j / m))
    T = []
    for i in range(n):
        for j in range(m): x = i * (m + 1) + j; T += [(x, x + m + 1, x + m + 2), (x, x + m + 2, x + 1)]
    # volné konce
    for sg, ln in ((1, .15), (-1, .12)):
        b0 = len(P); rows, cols = 12, 6
        zf = c[2] + r
        for back in (0, 1):
            for i in range(rows + 1):
                k = i / rows; y = c[1] - .012 * H - ln * H * k
                # leží na hrudi: přední plocha těla v daném místě
                x0 = sg * (.018 + .012 * k) * H
                nearp = p[(np.abs(p[:, 0] - x0) < .02 * H) & (np.abs(p[:, 1] - y) < .02 * H)]
                z = max(nearp[:, 2].max() if len(nearp) else zf, zf - .02 * H) + .020 * H
                for j in range(cols + 1):
                    v = j / cols - .5
                    P.append(np.array([x0 + v * .042 * H, y, z + (.006 * H if not back else 0) * (1 - (2 * v) ** 4) + .002 * H * np.cos(v * 9 + sg)])); UV.append((k * .5, j / cols))
        for back in (0, 1):
            o = b0 + back * (rows + 1) * (cols + 1)
            for i in range(rows):
                for j in range(cols):
                    x = o + i * (cols + 1) + j; t = [(x, x + cols + 1, x + cols + 2), (x, x + cols + 2, x + 1)]
                    T += [tuple(reversed(q)) for q in t] if back else t
    P = np.array(P); return P, np.array(UV), [tuple((x, x) for x in t) for t in T]


def shorts(p, tris, H, cut=.315):
    """kraťasy z džín: kruh sítě pod řezem se stáhne na jeho výšku, nohavice se k lemu rozšíří"""
    q = p.copy()
    keep = [t for t in tris if max(p[c[0], 1] for c in t) > cut * H]
    q[:, 1] = np.maximum(q[:, 1], cut * H)
    for sg in (1, -1):
        m = (np.sign(p[:, 0]) == sg) & (p[:, 1] < .46 * H)
        ring = m & (p[:, 1] < (cut + .06) * H) & (p[:, 1] > (cut - .03) * H); c = q[ring].mean(0)
        k = smooth(.46 * H, cut * H, q[m, 1])[:, None] * .13
        q[m] += (q[m] - c) * [1, 0, 1] * k
    return q, keep


def covered(skin, sn, g, tris, edge=.02):
    """vrcholy kůže schované těsně pod oděvem (dál od jeho okraje), aby při pohybu neprosvítaly"""
    from scipy.spatial import cKDTree
    used = np.array(sorted({c[0] for t in tris for c in t})); n = np.zeros_like(g)
    t = np.array([[c[0] for c in x] for x in tris]); f = np.cross(g[t[:, 1]] - g[t[:, 0]], g[t[:, 2]] - g[t[:, 0]])
    for k in range(3): np.add.at(n, t[:, k], f)
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    # hustší vzorky: vrcholy a těžiště
    pts = np.concatenate([g[used], g[t].mean(1)]); nn = np.concatenate([n[used], f / np.maximum(np.linalg.norm(f, axis=1, keepdims=True), 1e-12)])
    d, i = cKDTree(pts).query(skin)
    # švy: okraj na stejném místě jako jiný okraj není okraj
    b = np.array(sorted({v for e in boundary(tris) for v in e}))
    db = cKDTree(g[b]).query(skin)[0] if len(b) else np.full(len(skin), 9.)
    return (d < .028) & (((skin - pts[i]) * nn[i]).sum(1) < .009) & (db > edge) & ((sn * nn[i]).sum(1) > .5)


def bun(p, uvs, tris, comp, H):
    """drdol: účes s ohonem bez ohonu a místo něj stočený pramen (vrcholy, uv, trojúhelníky)"""
    tail = [vs for vs in comp.values() if p[vs, 2].max() < -.02 * H]
    drop = np.zeros(len(p), bool)
    for vs in tail: drop[vs] = True
    keep = [t for t in tris if not drop[t[0][0]]]
    q = p[drop]; root = q[q[:, 1] > np.percentile(q[:, 1], 88)].mean(0)
    cap_back = p[~drop]; near = cap_back[np.argsort(((cap_back - root) ** 2).sum(1))[:20]].mean(0)
    n = np.array([0, .25, -1.0]); n /= np.linalg.norm(n)
    up = np.array([0, 1.0, 0]); up -= n * (up @ n); up /= np.linalg.norm(up); side = np.cross(up, n)
    c = near + n * .005 * H
    P, U, T = [], [], []
    na, nr = 64, 26
    for i in range(nr + 1):
        th = np.pi * .5 * 1.25 * i / nr                      # od vrcholu drdolu k hlavě
        for a in range(na + 1):
            an = 2 * np.pi * a / na
            coil = (th / (np.pi * .5) * 2.6 + a / na) % 1      # stočený pramen: 2,6 závitu
            R = .0245 * H * (1 + .10 * np.sin(np.pi * coil) ** .7 - .05)
            P.append(c + n * np.cos(th) * R * .82 + (up * np.sin(an) + side * np.cos(an)) * np.sin(th) * R)
            U.append((.476 + .03 * coil, .14 + .20 * abs((a / na * 4) % 2 - 1)))
    nb, nu = len(p), len(uvs)
    for i in range(nr):
        for a in range(na):
            x = i * (na + 1) + a
            for t in ((x, x + na + 1, x + na + 2), (x, x + na + 2, x + 1)): T.append(tuple((nb + k, nu + k) for k in t))
    return np.concatenate([p, P]), np.concatenate([uvs, U]), keep + T
