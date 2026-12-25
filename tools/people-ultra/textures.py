"""Textury postav Ultra: výřezy oděvů podle UV, odstranění barev a log, detail a zastínění do jednoho obrázku (WebP)."""
import glob, os
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage
Image.MAX_IMAGE_PIXELS = None

# oděvy bez vlastní kresby (pruhy a loga se zahodí, zůstane střih, záhyby z normál a zastínění)
FLAT = {'tee', 'shirt'}
SIZE = {'shoes': 1024, 'skirt': 512, 'shorts': 512, 'hat': 512}


def lin(a): return np.where(a <= .04045, a / 12.92, ((a + .055) / 1.055) ** 2.4)


def tex(d, kind):
    kinds = {'diffuse': ('diff',), 'normal': ('norm',)}.get(kind, (kind,))
    r = [f for f in glob.glob(d + '/*.png') if any(k in os.path.basename(f).lower() for k in kinds)]
    return Image.open(sorted(r)[0]) if r else None


def parts(gn, c, PART):
    """díl palety po vrcholech oděvu"""
    base = {'tee': 'TOP', 'shirt': 'TOP', 'jacket': 'TOP', 'jeans': 'BOTTOM', 'skirt': 'BOTTOM', 'shorts': 'BOTTOM', 'hat': 'ACCENT', 'shoes': 'SHOES'}[gn]
    p = np.full(len(c.v0), PART[base], np.uint8)
    if gn in ('shoes', 'jacket'):
        n = {}
        uv = np.zeros((len(c.v0), 2)); cnt = np.zeros(len(c.v0))
        for _, f in c.faces:
            for q in f: uv[q[0]] = c.vt[q[1]]
        if gn == 'shoes':
            p[uv[:, 1] > .72] = PART['SOLE']      # podrážka je nahoře v textuře
            p[(uv[:, 1] > .72) & (uv[:, 0] > .8)] = PART['DETAIL']  # ponožka
    return p


def build(out, SYS, PACKS, clothes, garments, hair, components, skip=False):
    """vrátí přepočtené UV oděvů {(oděv, složka): vt}; textury zapíše do `out`"""
    box = {}
    for gn, gd in garments.items():
        for key in ('m', 'f'):
            if key not in gd: continue
            path, sel = gd[key]; c = clothes(path)
            keep = np.zeros(len(c.v0), bool)
            for vs in components(c).values():
                if sel is None or len(vs) in sel: keep[vs] = True
            used = np.array(sorted({q[1] for _, f in c.faces for q in f if keep[q[0]]}))
            uv = c.vt[used]; lo = np.maximum(uv.min(0) - .004, 0); hi = np.minimum(uv.max(0) + .004, 1)
            vt = (c.vt - lo) / (hi - lo)
            box[(gn, c.dir)] = vt
            if skip: continue
            tag = gn + ('-f' if key == 'f' else '')
            S = SIZE.get(gn, 1024)
            ratio = (hi - lo)
            w, h = (S, S)
            crop = lambda im: im.crop((int(lo[0] * im.width), int((1 - hi[1]) * im.height), int(np.ceil(hi[0] * im.width)), int(np.ceil((1 - lo[1]) * im.height)))).resize((w, h), Image.LANCZOS)
            dif, ao, nor = tex(c.dir, 'diffuse'), tex(c.dir, '_ao'), tex(c.dir, 'normal')
            rgb = np.asarray(crop(dif.convert('RGB')), float) / 255
            lum = lin(rgb) @ [.2126, .7152, .0722]
            mask = uvmask(c, keep, vt, S)
            med = np.median(lum[mask])
            det = np.full((S, S), .5) if gn in FLAT else np.clip(flatten(lum, mask, med) * .5, 0, 1)
            det = np.where(mask, det, .5); det = bleed(det, mask)
            a = np.asarray(crop(ao.convert('L')), float) / 255 if ao else np.ones((S, S))
            a = bleed(np.where(mask, a, 1), mask)
            img = np.stack([np.sqrt(det), a, np.zeros((S, S))], -1)
            Image.fromarray((img * 255).round().astype(np.uint8)).save(f'{out}/{tag}-d.webp', quality=88, method=6)
            if nor:
                nm = crop(nor.convert('RGB'))
                na = np.asarray(nm, float) / 255
                na = np.stack([bleed(np.where(mask, na[..., i], (.5, .5, 1)[i]), mask) for i in range(3)], -1)
                Image.fromarray((na * 255).round().astype(np.uint8)).save(f'{out}/{tag}-n.webp', quality=90, method=6)
            print('  textura', tag, 'medián %.3f' % med)
    if not skip:
        knit(out)
        for hn, path in hair.items():
            d = tex(os.path.dirname(path), 'diffuse') or Image.open(sorted(glob.glob(os.path.dirname(path) + '/*.png'))[0])
            a = np.asarray(d.convert('RGBA').resize((1024, 1024), Image.LANCZOS), float) / 255
            lum = lin(a[..., :3]) @ [.2126, .7152, .0722]; al = a[..., 3]
            if al.min() > .95: print('  ! účes bez alfy', hn)
            med = np.median(lum[al > .6]); L = np.clip(lum / max(med, 1e-3) * .35, 0, 1)
            L = np.clip(.35 + (L - .35) * max(1, min(4, .13 / L[al > .6].std())), 0, 1)     # matné předlohy dostanou stejný kontrast pramenů
            L = bleed(L, al > .3)
            o = np.stack([np.sqrt(L)] * 3 + [al], -1)
            Image.fromarray((o * 255).round().astype(np.uint8), 'RGBA').save(f'{out}/hair-{hn}.webp', quality=88, method=6, exact=True)
        for f, o, s in ((SYS + 'skins/young_caucasian_male/young_lightskinned_male_diffuse.png', 'skin-m', 2048),
                        (SYS + 'skins/young_caucasian_female/young_lightskinned_female_diffuse.png', 'skin-f', 2048),
                        (SYS + 'skins/old_caucasian_male/old_lightskinned_male_diffuse.png', 'skin-om', 2048),
                        (SYS + 'skins/old_caucasian_female/old_lightskinned_female_diffuse.png', 'skin-of', 2048),
                        (SYS + 'eyes/materials/brown_eye.png', 'eye', 512)):
            im = Image.open(f).convert('RGBA' if o == 'eye' else 'RGB').resize((s, s), Image.LANCZOS)
            if o != 'eye': im.paste(im.getpixel((int(s * .97), int(s * .7))), (int(s * .965), int(s * .74), s, s))  # nápis zdroje mimo UV
            im.save(f'{out}/{o}.webp', quality=88, method=6)
        for f, o in ((SYS + 'eyebrows/eyebrow001', 'brows-m'), (SYS + 'eyebrows/eyebrow010', 'brows-f'), (SYS + 'eyelashes/eyelashes01', 'lashes')):
            im = Image.open(sorted(glob.glob(f + '/*.png'))[0]).convert('RGBA'); im.thumbnail((512, 512)); print('  ', o, im.size)
            im.save(f'{out}/{o}.webp', quality=88, method=6, exact=True)
    return box


def uvmask(c, keep, vt, S):
    """pixely, které pokrývají trojúhelníky oděvu"""
    from PIL import ImageDraw
    im = Image.new('L', (S, S)); d = ImageDraw.Draw(im)
    for _, f in c.faces:
        if keep[f[0][0]]: d.polygon([(vt[q[1]][0] * S, (1 - vt[q[1]][1]) * S) for q in f], fill=255)
    return np.asarray(im) > 0


def bleed(a, mask):
    """hodnoty mimo UV ostrovy podle nejbližšího pixelu uvnitř (mipmapy bez švů)"""
    i = ndimage.distance_transform_edt(~mask, return_distances=False, return_indices=True)
    return a[tuple(i)]


def flatten(lum, mask, med):
    """kresba látky bez velkých světlých a tmavých skvrn (seprání, zapečené světlo): z rozmazaného jasu zbude třetina"""
    s = len(lum) / 14; w = ndimage.gaussian_filter(mask.astype(float), s)
    low = ndimage.gaussian_filter(np.where(mask, lum, 0), s) / np.maximum(w, 1e-3) / max(med, 1e-3)
    return lum / max(med, 1e-3) / np.maximum(low, .05) ** .7


def knit(out, S=512):
    """pletenina čepice a šály: svislá žebra z oček ve tvaru V (vlastní výpočet, bez předlohy)"""
    y, x = np.mgrid[0:S, 0:S] / S
    n, r = 48, 34
    c = (x * n) % 1; side = np.where(c < .5, c * 4 - 1, 3 - c * 4)      # dvě ramena očka
    row = (y * r + np.where(c < .5, c, 1 - c) * .9) % 1
    h = np.sqrt(np.clip(1 - side ** 2, 0, 1)) * (.55 + .45 * np.sin(np.pi * row) ** .6)
    h *= np.where(np.floor(x * n) % 4 < 2, 1, .62)                      # žebra 2 × 2
    h = ndimage.gaussian_filter(h, .8, mode='wrap')
    gx = (np.roll(h, 1, 1) - np.roll(h, -1, 1)) * 1.7; gy = (np.roll(h, 1, 0) - np.roll(h, -1, 0)) * 1.7
    l = np.sqrt(gx ** 2 + gy ** 2 + 1)
    nm = np.stack([gx / l, -gy / l, 1 / l], -1) * .5 + .5
    Image.fromarray((nm * 255).astype(np.uint8)).save(f'{out}/knit-n.webp', quality=90, method=6)
    d = np.stack([np.sqrt(np.clip(.3 + .3 * h, 0, 1)), np.clip(.45 + .6 * h, 0, 1), h * 0], -1)
    Image.fromarray((d * 255).astype(np.uint8)).save(f'{out}/knit-d.webp', quality=88, method=6)
