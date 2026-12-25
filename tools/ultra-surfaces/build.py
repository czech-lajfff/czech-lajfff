#!/usr/bin/env python3
"""Povrchy úrovně Ultra (docs/ULTRA-POVRCHY.md): stáhne CC0 mapy z Poly Haven a složí z nich dvojice WebP.

  python3 -I tools/ultra-surfaces/build.py <prázdná složka na stažené soubory> public/textures/ultra [název …]

`<název>-a.webp` = barva (sRGB), `<název>-b.webp` = normála x, y (OpenGL) a drsnost. Potřebuje Pillow.
Stažené soubory jsou jen obrázky; nic z nich se nespouští.
"""
import hashlib, json, os, sys, urllib.request
from PIL import Image

# název ve hře: (id na polyhaven.com, rozměr v pixelech)
SURFACES = {
    'plaster': ('painted_plaster_wall', 1024),
    'plaster-worn': ('white_plaster_02', 1024),
    'render': ('plastered_wall', 1024),
    'stone': ('rock_surface', 1024),
    'brick': ('red_brick', 1024),
    'wood': ('wood_table_worn', 512),
    'asphalt': ('asphalt_04', 1024),
    'concrete': ('concrete_floor_worn_001', 1024),
    'gravel': ('gravel_stones', 1024),
    'grass': ('leafy_grass', 1024),
    'litter': ('forest_leaves_03', 1024),
}
UA = {'User-Agent': 'asset-fetch'}


def get(url, path):
    if not os.path.exists(path):
        with urllib.request.urlopen(urllib.request.Request(url, headers=UA)) as r, open(path, 'wb') as f:
            f.write(r.read())
    return path


def main():
    raw, out = sys.argv[1:3]
    os.makedirs(raw, exist_ok=True)
    os.makedirs(out, exist_ok=True)
    for name in sys.argv[3:] or SURFACES:
        asset, size = SURFACES[name]
        files = json.load(urllib.request.urlopen(urllib.request.Request(f'https://api.polyhaven.com/files/{asset}', headers=UA)))
        # 2K zdroj se zmenší až tady, zrno tak zůstane ostřejší než v hotové 1K
        maps = {k: Image.open(get(files[k]['2k']['jpg']['url'], f'{raw}/{asset}-{k}.jpg')) for k in ('Diffuse', 'nor_gl', 'Rough')}
        fit = lambda im, mode: im.convert(mode).resize((size, size), Image.LANCZOS)
        fit(maps['Diffuse'], 'RGB').save(f'{out}/{name}-a.webp', quality=84, method=6)
        nx, ny, _ = fit(maps['nor_gl'], 'RGB').split()
        Image.merge('RGB', (nx, ny, fit(maps['Rough'], 'L'))).save(f'{out}/{name}-b.webp', quality=88, method=6)
        for k in ('a', 'b'):
            p = f'{out}/{name}-{k}.webp'
            print(p, os.path.getsize(p), hashlib.sha256(open(p, 'rb').read()).hexdigest()[:16])


main()
