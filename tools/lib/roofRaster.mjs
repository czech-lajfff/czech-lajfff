// Dlaždice rastru absolutních výšek budov IPR na disku (stahuje tools/fetch-roof-heights.mjs).
import { readdir } from 'node:fs/promises';
import path from 'node:path';
import { fromFile } from 'geotiff';

/** levý dolní roh mřížky zdroje v EPSG:5514 a strana dlaždice v metrech (= pixelech) */
export const ROOF_ORIGIN = [-757500.7777777761, -1059999.888888888];
export const ROOF_TILE = 2000;

/** Načte dlaždice z adresáře do tvaru pro tools/lib/roofHeights.mjs. Jiný než metrový rastr odmítne. */
export async function loadRoofRaster(dir, wanted) {
  const tiles = [];
  for (const name of (await readdir(dir)).filter((f) => /^abs_\d+_\d+\.tif$/.test(f)).sort()) {
    const [, i, j] = name.match(/^abs_(\d+)_(\d+)/).map(Number);
    if (wanted && !wanted.has(name)) continue;
    const image = await (await fromFile(path.join(dir, name))).getImage();
    if (image.getWidth() !== ROOF_TILE || image.getHeight() !== ROOF_TILE) throw new Error(`${name}: neočekávaný rozměr`);
    const [data] = await image.readRasters();
    tiles.push({ e0: ROOF_ORIGIN[0] + i * ROOF_TILE, n1: ROOF_ORIGIN[1] + (j + 1) * ROOF_TILE, w: ROOF_TILE, h: ROOF_TILE, data });
  }
  if (!tiles.length) throw new Error(`${dir}: chybí rastr, spusť tools/fetch-roof-heights.mjs`);
  return { cell: 1, tiles };
}
