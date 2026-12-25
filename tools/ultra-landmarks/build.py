#!/usr/bin/env python3
"""Povrchy památek úrovně Ultra (docs/ULTRA-PAMATKY.md): stáhne CC0 mapy a složí z nich dvojice WebP.

  python3 -I tools/ultra-landmarks/build.py <prázdná složka na stažené soubory> public/textures/ultra [název …]

`<název>-a.webp` = barva (sRGB), `<název>-b.webp` = normála x, y (OpenGL) a drsnost. Potřebuje Pillow.
Vypíše i průměrnou lineární barvu: shader bere texturu jako odchylku od ní, odstín kamene určuje model.
Stažené soubory jsou jen obrázky; nic z nich se nespouští.
"""
import hashlib, io, json, os, sys, urllib.request, zipfile
from PIL import Image

# název ve hře: (zdroj, id, strana v pixelech)
SURFACES = {
    'tesany-kamen': ('polyhaven', 'sandstone_cracks', 1024),
    'stuk': ('polyhaven', 'white_stucco', 1024),
    'bridlice': ('polyhaven', 'roof_slates_03', 1024),
    'tasky': ('polyhaven', 'clay_roof_tiles_03', 1024),
    'medenka': ('ambientcg', 'Metal058C', 1024),
}
# hřeben nebo okap na okraji předlohy se vynechá, zbyde sudý počet řad (podíl výšky shora)
CROP = {'bridlice': 0.1019}
UA = {'User-Agent': 'asset-fetch'}


def read(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r:
        return r.read()


def maps(source, asset, raw):
    def cached(name, url):
        path = f'{raw}/{name}'
        if not os.path.exists(path):
            with open(path, 'wb') as f:
                f.write(read(url))
        return path
    if source == 'polyhaven':
        files = json.loads(read(f'https://api.polyhaven.com/files/{asset}'))
        return [Image.open(cached(f'{asset}-{k}.jpg', files[k]['2k']['jpg']['url'])) for k in ('Diffuse', 'nor_gl', 'Rough')]
    with zipfile.ZipFile(cached(f'{asset}.zip', f'https://ambientcg.com/get?file={asset}_2K-JPG.zip')) as z:
        return [Image.open(io.BytesIO(z.read(f'{asset}_2K-JPG_{k}.jpg'))) for k in ('Color', 'NormalGL', 'Roughness')]


def main():
    raw, out = sys.argv[1:3]
    os.makedirs(raw, exist_ok=True)
    os.makedirs(out, exist_ok=True)
    for name in sys.argv[3:] or SURFACES:
        source, asset, size = SURFACES[name]
        color, normal, rough = maps(source, asset, raw)
        top = CROP.get(name, 0)
        fit = lambda im, mode: im.convert(mode).crop((0, round(im.height * top), im.width, im.height)).resize((size, size), Image.LANCZOS)
        a = fit(color, 'RGB')
        a.save(f'{out}/{name}-a.webp', quality=86, method=6)
        nx, ny, _ = fit(normal, 'RGB').split()
        # 16bitová drsnost by se převodem na 8 bitů oříznula
        r = rough if rough.mode in ('L', 'RGB') else rough.point(lambda v: v / 256)
        Image.merge('RGB', (nx, ny, fit(r, 'L'))).save(f'{out}/{name}-b.webp', quality=88, method=6)
        linear = [0.0, 0.0, 0.0]
        for c, h in enumerate(a.histogram()[i * 256:(i + 1) * 256] for i in range(3)):
            linear[c] = sum(n * (v / 255 / 12.92 if v <= 10 else ((v / 255 + 0.055) / 1.055) ** 2.4) for v, n in enumerate(h)) / sum(h)
        print(name, 'průměr', [round(v, 4) for v in linear])
        for k in ('a', 'b'):
            p = f'{out}/{name}-{k}.webp'
            print(' ', p, os.path.getsize(p), hashlib.sha256(open(p, 'rb').read()).hexdigest()[:16])


main()
