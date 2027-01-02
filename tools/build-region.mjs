// Vytvoří low-detail okolí Prahy a data letiště do public/data/region/ (viz src/data/regionTypes.ts):
//   terrain.bin    Copernicus GLO-30 DEM (model povrchu) → přibližný holý terén (morfologické otevření, rozmazání),
//                  buňka REGION_CELL m, výšky relativně k hladině Vltavy z public/data/terrain.bin; na městský
//                  terén napojené bez schodu (blendToCity), areál letiště zarovnaný do roviny
//   landcover.png  ESA WorldCover 2021 (10 m) → indexovaný PNG REGION_TEX² px
//   lines.bin      OSM: dálnice, silnice I.–II. třídy, železnice, řeky (zjednodušené)
//   airport.json   OSM: Letiště Václava Havla (dráhy, pojezdové dráhy, plochy, budovy, stání)
//   buildings.bin  OSM: budovy okolí mimo herní oblast a areál letiště jako natočené kvádry po dlaždicích 1 km
// Offline a deterministické: čte jen data-raw/ (stáhne tools/fetch-region.mjs) a public/data/terrain.bin.
// Použití: node tools/build-region.mjs [--raw=data-raw] [--out=public/data] [--tex=4096] [--cell=50]
//          [--city=public/data/terrain.bin] [--dem-asc=soubor.asc (lat/lon grid, fixture)]
import { checkManifestForBuild } from './data-manifest.mjs';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toLocal, toLatLon, BBOX } from './lib/proj.mjs';
import { REGION, REGION_CELL, REGION_TEX } from './lib/region.mjs';
import { encodeIndexedPng } from './lib/png.mjs';
import { pixelOffset } from './lib/demPixel.mjs';
import { encodeTerrain, decodeTerrain } from '../src/data/worldCodec.mjs';
import { encodeLines } from '../src/data/regionCodec.mjs';
import { encodeRegionBuildings } from '../src/data/regionBuildingsCodec.mjs';
import { extractRegionBuildings, tileBuildings } from './lib/regionBuildings.mjs';
import {
  buildLines, extractAirport, rasterRings, rankFilter, blur, blendToCity, fitPlane, flattenToPlane, sampleGrid,
  landcoverRaster, LANDCOVER_PALETTE, round1,
} from './lib/regionBuild.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const sarg = (name, def) => { const a = argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const RAW = path.resolve(sarg('raw', path.join(ROOT, 'data-raw')));
await checkManifestForBuild(RAW);
const OUT_BASE = path.resolve(sarg('out', path.join(ROOT, 'public', 'data')));
const OUT = path.join(OUT_BASE, 'region');
const TEX = Number(sarg('tex', REGION_TEX));
const CELL = Number(sarg('cell', REGION_CELL));
const t0 = Date.now();
const kb = (n) => `${(n / 1024).toFixed(0)} kB`;
const log = (m) => console.log(`[region ${((Date.now() - t0) / 1000).toFixed(1)} s] ${m}`);

// ---------- mřížka okolí ----------
const [rx0, rz0] = toLocal(REGION.north, REGION.west);
const [rx1, rz1] = toLocal(REGION.south, REGION.east);
const rect = { minX: rx0, minZ: rz0, maxX: rx1, maxZ: rz1 };
const x0 = Math.floor(rx0 / CELL) * CELL, z0 = Math.floor(rz0 / CELL) * CELL;
const nx = Math.ceil((rx1 - x0) / CELL) + 1, nz = Math.ceil((rz1 - z0) / CELL) + 1;
const grid = { x0, z0, cell: CELL, nx, nz, heights: new Float32Array(nx * nz) };

// městský terén (výšky relativně k hladině Vltavy)
const cityBuf = await readFile(path.resolve(sarg('city', path.join(OUT_BASE, 'terrain.bin'))));
const city = decodeTerrain(cityBuf);
const WL = city.waterLevelAsl;

// ---------- DEM: Copernicus nebo ESRI ASCII grid v lat/lon (fixture) ----------
async function loadDem() {
  const asc = sarg('dem-asc');
  if (asc) {
    // ASCII grid ve stupních: ncols, nrows, xllcorner (lon), yllcorner (lat), cellsize (°)
    const txt = await readFile(asc, 'utf8');
    const lines = txt.trim().split(/\r?\n/);
    const hdr = {};
    let i = 0;
    for (; i < lines.length; i++) { const m = lines[i].trim().match(/^([a-zA-Z_]+)\s+(-?[\d.]+)$/); if (!m) break; hdr[m[1].toLowerCase()] = Number(m[2]); }
    const vals = lines.slice(i).join(' ').trim().split(/\s+/).map(Number);
    const { ncols, nrows, xllcorner, yllcorner, cellsize } = hdr;
    return (lat, lon) => {
      const fx = (lon - xllcorner) / cellsize - 0.5, fy = (yllcorner + nrows * cellsize - lat) / cellsize - 0.5;
      const ix = Math.max(0, Math.min(ncols - 2, Math.floor(fx))), iy = Math.max(0, Math.min(nrows - 2, Math.floor(fy)));
      const tx = Math.max(0, Math.min(1, fx - ix)), ty = Math.max(0, Math.min(1, fy - iy));
      const v = (a, b) => vals[b * ncols + a];
      return (v(ix, iy) * (1 - tx) + v(ix + 1, iy) * tx) * (1 - ty) + (v(ix, iy + 1) * (1 - tx) + v(ix + 1, iy + 1) * tx) * ty;
    };
  }
  const { fromFile } = await import('geotiff');
  const tiles = [];
  for (const lat of [49, 50]) {
    const file = path.join(RAW, 'dem', `Copernicus_DSM_COG_10_N${lat}_00_E014_00_DEM.tif`);
    if (!existsSync(file)) throw new Error(`chybí ${file} (spusť node tools/fetch-region.mjs)`);
    const img = await (await fromFile(file)).getImage();
    const [ox, oy] = img.getOrigin();
    const [rx, ry] = img.getResolution();
    const off = pixelOffset(img);
    const W = img.getWidth(), H = img.getHeight();
    // jen potřebné okno
    const px0 = Math.max(0, Math.floor((REGION.west - 0.02 - ox) / rx)), px1 = Math.min(W, Math.ceil((REGION.east + 0.02 - ox) / rx));
    const py0 = Math.max(0, Math.floor((Math.min(REGION.north + 0.02, oy) - oy) / ry)), py1 = Math.min(H, Math.ceil((REGION.south - 0.02 - oy) / ry));
    if (py1 <= py0) continue;
    const [data] = await img.readRasters({ window: [px0, py0, px1, py1] });
    tiles.push({ ox, oy, rx, ry, off, px0, py0, w: px1 - px0, h: py1 - py0, data, latMin: oy + H * ry, latMax: oy });
  }
  return (lat, lon) => {
    const t = tiles.find((q) => lat >= q.latMin && lat < q.latMax) ?? tiles[0];
    const fx = (lon - t.ox) / t.rx - t.off - t.px0, fy = (lat - t.oy) / t.ry - t.off - t.py0;
    const ix = Math.max(0, Math.min(t.w - 2, Math.floor(fx))), iy = Math.max(0, Math.min(t.h - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - ix)), ty = Math.max(0, Math.min(1, fy - iy));
    const v = (a, b) => t.data[b * t.w + a];
    return (v(ix, iy) * (1 - tx) + v(ix + 1, iy) * tx) * (1 - ty) + (v(ix, iy + 1) * (1 - tx) + v(ix + 1, iy + 1) * tx) * ty;
  };
}

const dem = await loadDem();
for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) {
  const [lat, lon] = toLatLon(x0 + ix * CELL, z0 + iz * CELL);
  grid.heights[iz * nx + ix] = dem(lat, lon) - WL;
}
log(`DEM ${nx} × ${nz} buněk po ${CELL} m`);
// model povrchu → terén: otevření (lesy, budovy) a rozmazání
const R = Math.max(1, Math.round(100 / CELL));
grid.heights = blur(rankFilter(rankFilter(grid.heights, nx, nz, R, true), nx, nz, R, false), nx, nz, 60 / CELL);
blendToCity(grid, city, 2000);
log('napojení na městský terén');

// ---------- letiště ----------
const osm = JSON.parse(await readFile(path.join(RAW, 'region', 'osm-region.json'), 'utf8'));
const meta = JSON.parse(await readFile(path.join(RAW, 'region', 'osm-region-meta.json'), 'utf8'));
const airport = extractAirport(osm.elements, toLocal);
const aeroMask = rasterRings([airport.aerodrome], grid);
const samples = [];
for (let iz = 0; iz < nz; iz++) for (let ix = 0; ix < nx; ix++) if (aeroMask[iz * nx + ix]) samples.push([x0 + ix * CELL, z0 + iz * CELL, grid.heights[iz * nx + ix]]);
const plane = fitPlane(samples);
flattenToPlane(grid, aeroMask, plane, 450);
log(`letiště: ${airport.runways.map((r) => r.ref).join(', ')}, rovina ${(plane.y0 + WL).toFixed(1)} m n. m., sklon ${(plane.gx * 1000).toFixed(2)} ‰ / ${(plane.gz * 1000).toFixed(2)} ‰`);

// ---------- výstupy ----------
await mkdir(OUT, { recursive: true });
const terrainBytes = encodeTerrain({ x0, z0, cell: CELL, nx, nz, waterLevelAsl: WL, heights: grid.heights });
await writeFile(path.join(OUT, 'terrain.bin'), terrainBytes);

const airportOut = {
  snapshot: meta.fetched.slice(0, 10),
  plane: { x0: round1(plane.x0), z0: round1(plane.z0), y0: Math.round(plane.y0 * 100) / 100, gx: Math.round(plane.gx * 1e6) / 1e6, gz: Math.round(plane.gz * 1e6) / 1e6 },
  ...airport,
};
await writeFile(path.join(OUT, 'airport.json'), JSON.stringify(airportOut));

// linie: mimo vnitřek herní oblasti (tam kreslí detailní mapa města)
const cityRect = { minX: city.x0 + 600, minZ: city.z0 + 600, maxX: city.x0 + (city.nx - 1) * city.cell - 600, maxZ: city.z0 + (city.nz - 1) * city.cell - 600 };
const lines = buildLines(osm.elements, toLocal, { tol: 6, skipRect: cityRect });
const linesBytes = encodeLines(lines);
await writeFile(path.join(OUT, 'lines.bin'), linesBytes);

// budovy okolí: mimo herní oblast (tam jsou budovy města) a mimo areál letiště (budovy kreslí Airport)
const bFile = path.join(RAW, 'region', 'osm-buildings.json');
if (!existsSync(bFile)) throw new Error(`chybí ${bFile} (spusť node tools/fetch-region.mjs --only=buildings)`);
const bOsm = JSON.parse(await readFile(bFile, 'utf8'));
const [bx0, bz0] = toLocal(BBOX.north, BBOX.west), [bx1, bz1] = toLocal(BBOX.south, BBOX.east);
const bList = extractRegionBuildings(bOsm.elements, toLocal, { rect, skipRect: { minX: bx0, minZ: bz0, maxX: bx1, maxZ: bz1 }, skipRings: [airport.aerodrome] });
const BT = 1000, btx0 = Math.floor(rect.minX / BT) * BT, btz0 = Math.floor(rect.minZ / BT) * BT;
const bTiled = tileBuildings(bList, btx0, btz0, BT, Math.ceil((rect.maxX - btx0) / BT), Math.ceil((rect.maxZ - btz0) / BT));
const bBytes = encodeRegionBuildings(bTiled);
await writeFile(path.join(OUT, 'buildings.bin'), bBytes);
log(`budovy okolí: ${bList.length} z ${bOsm.elements.length} (${bTiled.tiles.length} dlaždic), ${kb(bBytes.length)}`);

// krajinný pokryv
const wcMeta = JSON.parse(await readFile(path.join(RAW, 'region', 'worldcover.json'), 'utf8'));
const wc = new Uint8Array(await readFile(path.join(RAW, 'region', 'worldcover.bin')));
const lc = landcoverRaster(wc, wcMeta, rect, TEX, toLatLon);
// vnitřek města překrývá přehledová mapa → jednolitá plocha (menší soubor)
const sx = TEX / (rect.maxX - rect.minX), sz = TEX / (rect.maxZ - rect.minZ);
for (let py = Math.ceil((cityRect.minZ - rect.minZ) * sz); py < (cityRect.maxZ - rect.minZ) * sz; py++)
  for (let px = Math.ceil((cityRect.minX - rect.minX) * sx); px < (cityRect.maxX - rect.minX) * sx; px++) lc[py * TEX + px] = 0;
const png = encodeIndexedPng(TEX, TEX, lc, LANDCOVER_PALETTE);
await writeFile(path.join(OUT, 'landcover.png'), png);

log(`terrain.bin ${kb(terrainBytes.length)}, landcover.png ${kb(png.length)}, lines.bin ${kb(linesBytes.length)} (${lines.length} linií), airport.json ${kb(JSON.stringify(airportOut).length)}`);
for (const [name, lat, lon] of [['Letiště (ARP)', 50.1008, 14.26], ['Kralupy (sever okolí)', 50.23, 14.30], ['Okraj města Zličín', 50.054, 14.29]]) {
  const [x, z] = toLocal(lat, lon);
  log(`  ${name}: ${(sampleGrid(grid, x, z) + WL).toFixed(1)} m n. m.`);
}
