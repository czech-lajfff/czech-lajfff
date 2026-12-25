"""Rozměry herní kostry (shodné s proportions() v src/people/archetypes.ts) a převod sítě MakeHuman do její klidové pózy."""
import math
import numpy as np
from mh import rot, align

BODIES = {
    'man': dict(h=1.79, build=1, kind='adult', f=False, belly=0),
    'man-broad': dict(h=1.76, build=1.1, kind='adult', f=False, belly=1),
    'woman': dict(h=1.67, build=.88, kind='adult', f=True, belly=0),
    'woman-bob': dict(h=1.70, build=.9, kind='adult', f=True, belly=0),
    'boy': dict(h=1.32, build=.95, kind='child', f=False, belly=0),
    'girl': dict(h=1.24, build=.92, kind='child', f=True, belly=0),
    'senior-man': dict(h=1.73, build=.98, kind='senior', f=False, belly=.5),
    'senior-woman': dict(h=1.61, build=.9, kind='senior', f=True, belly=.3),
}


def dims(b):
    H, child, senior, f = b['h'], b['kind'] == 'child', b['kind'] == 'senior', b['f']
    headR = H * (.082 if child else .064); headY = H - headR * 1.06
    d = dict(H=H, shoulderY=H * (.785 if child else .806 if senior else .815), tilt=.13 if f else .1,
             upper=H * (.165 if child else .186), fore=H * (.135 if child else .146), hand=H * .105,
             hipY=H * (.48 if child else .51), hipX=H * (.048 if child else .052) * (1.05 if f else 1),
             kneeY=H * (.26 if child else .285), ankleY=H * .042, shoulderX=H * (.1 if child else .106) * b['build'],
             waistY=H * (.6 if child else .62), chestY=H * (.69 if child else .72), chinY=headY - headR * .95)
    d['beltY'] = d['hipY'] + H * .06
    d['neckY'] = d['shoulderY'] + H * .022
    return d


# kosti: 0–13 jako BONE v avatarPose.ts, další jen pro Ultra (ultraRig.ts)
BONES = ['PELVIS', 'SPINE', 'CHEST', 'HEAD', 'L_UPPER_ARM', 'L_FOREARM', 'R_UPPER_ARM', 'R_FOREARM', 'L_THIGH', 'L_SHIN', 'L_FOOT',
         'R_THIGH', 'R_SHIN', 'R_FOOT',
         'L_EYE', 'R_EYE', 'L_SHOULDER_HALF', 'R_SHOULDER_HALF', 'L_ELBOW_HALF', 'R_ELBOW_HALF', 'L_HIP_HALF', 'R_HIP_HALF',
         'L_KNEE_HALF', 'R_KNEE_HALF', 'L_HAND', 'R_HAND', 'L_FINGERS', 'R_FINGERS', 'L_FINGERTIPS', 'R_FINGERTIPS',
         'L_THUMB', 'R_THUMB', 'L_TOES', 'R_TOES']
B = {n: i for i, n in enumerate(BONES)}
FINGERS = [f'finger{i}-{j}' for i in range(2, 6) for j in (1, 2, 3)]


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


class Pose:
    """
    Z tvaru v souřadnicích MakeHuman (dm, paže v A) do klidové pózy hry: ruce podél těla s odtažením `tilt`, nohy svisle
    pod kyčlemi, klouby přesně tam, kde je má `restJoints` v avatarRig.ts. LBS s původními vahami, stejné pro tělo i oblečení.
    """
    def __init__(self, base, v, b, sole):
        self.base, self.d = base, dims(b)
        d = self.d
        body = v[:13380]
        y0, top = body[:, 1].min(), body[:, 1].max()
        # celková výška včetně podrážky = výška těla ve hře (vlasy ji mírně přesáhnou)
        s = self.s = (d['H'] - sole) / (top - y0)
        J = lambda n: (base.head(v, n) - [0, y0, 0]) * s + [0, sole, 0]
        z0 = (J('upperleg01.L')[2] + J('shoulder01.L')[2]) / 2
        self.origin = np.array([0, y0 - sole / s, z0 / s])
        j = lambda n, t=False: ((base.tail(v, n) if t else base.head(v, n)) - self.origin) * s
        self.j = j
        n = len(base.names)
        A = np.zeros((n, 3, 4)); A[:, :3, :3] = np.eye(3)
        def aff(R, old, new, scale=None):
            L = R if scale is None else R @ scale
            return np.hstack([L, (new - L @ old)[:, None]])
        def stretch(axis, k):
            a = axis / np.linalg.norm(axis)
            return np.eye(3) + (k - 1) * np.outer(a, a)
        self.points = {}
        for side, sg in (('L', 1), ('R', -1)):
            sh, el, wr = j('upperarm01.' + side), j('lowerarm01.' + side), j('wrist.' + side)
            nsh = np.array([sg * d['shoulderX'], d['shoulderY'], 0.0])
            down = np.array([sg * math.sin(d['tilt']), -math.cos(d['tilt']), 0.0])
            nel, nwr = nsh + down * d['upper'], nsh + down * (d['upper'] + d['fore'])
            set_ = lambda name, M: A.__setitem__(base.bi[name + '.' + side], M)
            # rameno se při spuštění paže stočí jen částečně (klíční kost klesne)
            Ru = align(el - sh, nel - nsh)
            ax = np.array([0, 0, 1.0]); ang = -sg * math.acos(np.clip((el - sh) @ down / np.linalg.norm(el - sh), -1, 1))
            cl = j('clavicle.' + side); move = nsh - sh
            set_('clavicle', aff(rot(ax, ang * .06), cl, cl + move * .25))
            sh1 = j('shoulder01.' + side)
            set_('shoulder01', aff(rot(ax, ang * .33), sh, nsh))
            set_('breast', A[base.bi['breast.' + side]] * 1)
            Mu = aff(Ru, sh, nsh, stretch(el - sh, d['upper'] / np.linalg.norm(el - sh)))
            set_('upperarm01', Mu); set_('upperarm02', Mu)
            Rf = align(Ru @ (wr - el), nwr - nel) @ Ru
            # dlaně k tělu: hřbet ruky ven a mírně dopředu
            fdir = down
            k1, k2, k3 = j('finger2-1.' + side), j('finger5-1.' + side), j('finger3-1.' + side)
            across = Rf @ (k2 - k1); across -= fdir * (across @ fdir)
            want = np.array([-sg * .35, 0, -1.0]); want -= fdir * (want @ fdir)
            tw = math.atan2(np.cross(across, want) @ fdir, across @ want)
            fs = stretch(wr - el, d['fore'] / np.linalg.norm(wr - el))
            set_('lowerarm01', aff(rot(fdir, tw * .35) @ Rf, el, nel, fs))
            set_('lowerarm02', aff(rot(fdir, tw * .75) @ Rf, el, nel, fs))
            Rh = rot(fdir, tw) @ Rf
            # ruka v ose předloktí
            Rh = align(Rh @ (k3 - wr), down * 1.0 + np.array([0, 0, .12])) @ Rh
            hand = aff(Rh, wr, nwr)
            for nme in ('wrist', 'metacarpal1', 'metacarpal2', 'metacarpal3', 'metacarpal4'): set_(nme, hand)
            ap = lambda M, p: M[:, :3] @ p + M[:, 3]
            hk = [ap(hand, j(f'finger{i}-1.{side}')) for i in range(2, 6)]
            acr = hk[3] - hk[0]
            pn = np.cross(acr, down); pn /= np.linalg.norm(pn)
            if pn @ np.array([-sg, 0, 0]) < 0: pn = -pn  # dlaň k tělu
            tipmid = []
            for i in range(2, 6):
                M = hand
                for q, curl in ((1, .30 + .05 * (i - 2)), (2, .42 + .05 * (i - 2)), (3, .25)):
                    p = ap(M, j(f'finger{i}-{q}.{side}'))
                    e = ap(M, j(f'finger{i}-{q}.{side}', True)); dr = e - p; dr /= np.linalg.norm(dr)
                    axf = np.cross(dr, pn); axf /= np.linalg.norm(axf)
                    R = rot(axf, curl)
                    M = np.hstack([R @ M[:, :3], (p + R @ (M[:, 3] - p))[:, None]])
                    set_(f'finger{i}-{q}', M)
                    if q == 2: tipmid.append(p)
            M = hand
            for q, curl in ((1, .18), (2, .22), (3, .2)):
                p = ap(M, j(f'finger1-{q}.{side}'))
                e = ap(M, j(f'finger1-{q}.{side}', True)); dr = e - p; dr /= np.linalg.norm(dr)
                tgt = (hk[0] + down * .03 - p); axf = np.cross(dr, tgt); axf /= np.linalg.norm(axf)
                R = rot(axf, curl)
                M = np.hstack([R @ M[:, :3], (p + R @ (M[:, 3] - p))[:, None]])
                set_(f'finger1-{q}', M)
                if q == 1: thumb = p
            self.points.update({f'{side}_HAND': nwr, f'{side}_FINGERS': np.mean(hk, 0), f'{side}_FINGERTIPS': np.mean(tipmid, 0),
                                f'{side}_THUMB': thumb, f'{side}_palm': pn, f'{side}_across': acr / np.linalg.norm(acr)})
            # nohy svisle pod kyčle
            hp, kn, an = j('upperleg01.' + side), j('lowerleg01.' + side), j('foot.' + side)
            nh = np.array([sg * d['hipX'], d['hipY'], 0.0]); nk = np.array([sg * d['hipX'], d['kneeY'], .004 * d['H']])
            na = np.array([sg * d['hipX'], an[1], -.004 * d['H']])
            hp2 = np.array([sg * abs(hp[0]) * .5 + sg * d['hipX'] * .5, d['hipY'], hp[2]])
            Rt = align(kn - hp, nk - hp2); Mt = aff(Rt, kn, nk, stretch(kn - hp, np.linalg.norm(nk - hp2) / np.linalg.norm(kn - hp)))
            half = aff(rot(ax, 0) @ align(kn - hp, (nk - hp2) * .5 + (kn - hp) * .5), hp, hp2)
            set_('pelvis', A[base.bi['pelvis.' + side]] * 1)
            set_('upperleg01', half); set_('upperleg02', Mt)
            Rs = align(an - kn, na - nk); Ms = aff(Rs, kn, nk, stretch(an - kn, np.linalg.norm(na - nk) / np.linalg.norm(an - kn)))
            set_('lowerleg01', Ms); set_('lowerleg02', Ms)
            toe = j('toe2-1.' + side) - an; yaw = math.atan2(toe[0], toe[2]) - sg * .12
            Rft = rot([0, 1, 0], -yaw); foot = aff(Rft, an, na)
            for nme in base.names:
                if nme.endswith('.' + side) and (nme.startswith('foot') or nme.startswith('toe')): A[base.bi[nme]] = foot
            self.points[f'{side}_TOES'] = ap(foot, j('toe2-1.' + side))
            self.points[f'{side}_EYE'] = j('eye.' + side)
        # breast: identita (kosti v trupu se nehýbou)
        for side in 'LR': A[base.bi['breast.' + side]] = np.hstack([np.eye(3), np.zeros((3, 1))])
        self.A = A

    def apply(self, p, W):
        """body v souřadnicích MakeHuman → klidová póza hry (m)"""
        q = (p - self.origin) * self.s
        M = np.einsum('vb,bij->vij', W, self.A)
        return np.einsum('vij,vj->vi', M[:, :, :3], q) + M[:, :, 3]

    def bones(self):
        """polohy kostí v klidové póze (pořadí BONES)"""
        d = self.d; ex, ey = d['shoulderX'] + d['upper'] * math.sin(d['tilt']), d['shoulderY'] - d['upper'] * math.cos(d['tilt'])
        j = {'PELVIS': (0, d['hipY'], 0), 'SPINE': (0, d['beltY'], 0), 'CHEST': (0, d['chestY'], 0), 'HEAD': (0, d['neckY'], 0)}
        for s, sg in (('L', 1), ('R', -1)):
            j[s + '_UPPER_ARM'] = j[s + '_SHOULDER_HALF'] = (sg * d['shoulderX'], d['shoulderY'], 0)
            j[s + '_FOREARM'] = j[s + '_ELBOW_HALF'] = (sg * ex, ey, 0)
            j[s + '_THIGH'] = j[s + '_HIP_HALF'] = (sg * d['hipX'], d['hipY'], 0)
            j[s + '_SHIN'] = j[s + '_KNEE_HALF'] = (sg * d['hipX'], d['kneeY'], 0)
            j[s + '_FOOT'] = (sg * d['hipX'], d['ankleY'], 0)
            for k in ('EYE', 'HAND', 'FINGERS', 'FINGERTIPS', 'THUMB', 'TOES'): j[f'{s}_{k}'] = tuple(self.points[f'{s}_{k}'])
        return [list(map(float, j[n])) for n in BONES]

    def game_weights(self, p, W):
        """váhy herních kostí (n × kosti) z vah MakeHuman a výšky v klidové póze `p`"""
        base, d, H = self.base, self.d, self.d['H']
        n = len(p); G = np.zeros((n, len(BONES)))
        w = lambda *names: sum(W[:, base.bi[x]] for x in names)
        limb = np.zeros(n)
        for s in 'LR':
            q = lambda *names: w(*[x + '.' + s for x in names])
            sh, ua, la = q('shoulder01'), q('upperarm01', 'upperarm02'), q('lowerarm01', 'lowerarm02')
            hd = q('wrist', 'metacarpal1', 'metacarpal2', 'metacarpal3', 'metacarpal4')
            f1 = q(*[f'finger{i}-1' for i in range(2, 6)]); f2 = q(*[f'finger{i}-{k}' for i in range(2, 6) for k in (2, 3)])
            th = q('finger1-1', 'finger1-2', 'finger1-3')
            G[:, B[s + '_SHOULDER_HALF']] = sh
            # loket a koleno: v místě ohybu část váhy na kost s polovičním úhlem (drží objem)
            e = np.minimum(ua, la) * 1.1
            G[:, B[s + '_ELBOW_HALF']] = e; G[:, B[s + '_UPPER_ARM']] = ua - e / 2; G[:, B[s + '_FOREARM']] = la - e / 2
            G[:, B[s + '_HAND']] = hd; G[:, B[s + '_FINGERS']] = f1; G[:, B[s + '_FINGERTIPS']] = f2; G[:, B[s + '_THUMB']] = th
            u1, u2, l = q('upperleg01'), q('upperleg02'), q('lowerleg01', 'lowerleg02')
            toes = sum(W[:, base.bi[x]] for x in base.names if x.startswith('toe') and x.endswith(s)); ft = q('foot')
            # upperleg01 = přechod kyčle: nahoře poloviční kost, dole stehno
            k = smooth(d['hipY'] + .01 * H, d['hipY'] - .09 * H, p[:, 1])
            e = np.minimum(u2, l) * 1.1
            G[:, B[s + '_HIP_HALF']] = u1 * (1 - k); G[:, B[s + '_THIGH']] = u1 * k + u2 - e / 2
            G[:, B[s + '_KNEE_HALF']] = e; G[:, B[s + '_SHIN']] = l - e / 2; G[:, B[s + '_FOOT']] = ft; G[:, B[s + '_TOES']] = toes
        limb = G.sum(1)
        rest = np.clip(1 - limb, 0, 1)
        y = p[:, 1]
        head = w(*[x for x in base.names if x == 'head' or x in ('neck02', 'neck03') or base_parent_head(base, x)]) + w('neck01') * .5
        head = np.clip(head, 0, rest)
        torso = rest - head
        G[:, B['HEAD']] += head
        c = smooth(d['waistY'], d['chestY'], y); s_ = smooth(d['beltY'] - .03 * H, d['beltY'] + .02 * H, y)
        G[:, B['CHEST']] += torso * c; G[:, B['SPINE']] += torso * (1 - c) * s_; G[:, B['PELVIS']] += torso * (1 - c) * (1 - s_)
        return G


_heads = {}
def base_parent_head(base, x):
    if x not in _heads:
        p = x
        while p and p != 'head': p = base.bones[p]['parent']
        _heads[x] = p == 'head' and x != 'head'
    return _heads[x]


def top4(G):
    """4 nejsilnější kosti, součet vah 255"""
    idx = np.argsort(-G, 1)[:, :4]; w = np.take_along_axis(G, idx, 1); w = np.maximum(w, 0); w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    q = np.round(w * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    idx = np.where(q > 0, idx, 0)
    return idx.astype(np.uint8), q.astype(np.uint8)
