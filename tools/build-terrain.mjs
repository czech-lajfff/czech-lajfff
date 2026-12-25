// Vytvoří public/data/terrain.bin (TerrainData, binárně Int16 v dm, viz src/data/types.ts a worldCodec.mjs).
// Výchozí zdroj (--source=dmr5g): DMR 5G ČÚZK – digitální model HOLÉHO terénu (2 m, staženo na 5 m v S-JTSK,
// viz fetch-dem.mjs). Jen lehké Gaussovo rozmazání (--dtm-sigma, m) proti šumu, žádné otevření ani maska budov.
// Záloha (pouze --source=copernicus): Copernicus GLO-30 je model POVRCHU
// (budovy, stromy) → aproximace holého terénu morfologickým otevřením (min filtr, pak max filtr)
// a Gaussovým rozmazáním. Výšky jsou relativní k hladině Vltavy (y = 0).
// Řeka se vyhloubí podle vodních ploch z public/data/world/base.bin (výstup build-world),
// bez něj podle přibližné osy Vltavy (s varováním).
// Úseky hladiny mezi jezy (#31): katalog tools/data/vltava.json + jezy a vrata komor z OSM
// (data-raw/osm-water.json z fetch-osm-water.mjs, záloha data-raw/osm.json) → public/data/river.json (OSM) a river-levels.json (výšky z DEM).
// Každý úsek má vlastní hladinu změřenou z DEM (p20 uvnitř úseku), y = 0 je úsek pod Staroměstským jezem;
// koryto a nábřeží se hloubí relativně k hladině úseku. Rybníky a tůně mimo úseky řeky se nehloubí.
// Copernicus: pokud jsou k dispozici budovy (dlaždice world/), DSM pod jejich půdorysy (+ okraj) se zahodí
// a terén se dopočítá z okolních ulic/náměstí (normalizovaná konvoluce) – jinak by husté Staré Město vyšlo o ~8 m výš.
// Offline: DMR 5G se čte z cache data-raw/dem/, nebo z ESRI ASCII gridu
// v EPSG:5514 (--dem-asc=soubor.asc, např. testovací fixture).
// Použití: node tools/build-terrain.mjs [--source=dmr5g|copernicus] [--no-carve] [--datum=m n. m.] [--out=public/data] [--cell=10]
//          [--bbox=S,W,N,E] [--dem-asc=soubor.asc] [--river=tools/data/vltava.json] [--weirs=data-raw/osm-water.json]
//          DMR 5G: [--dtm-res=5] [--dtm-sigma=8]   Copernicus: [--no-buildings] [--open=45] [--sigma=25] [--bdilate=20]
// Zdroje: Digitální model reliéfu ČR 5. generace (DMR 5G) © ČÚZK, CC BY 4.0.
//         Copernicus DEM GLO-30, © DLR e.V. 2010–2014 a © Airbus Defence and Space GmbH 2014–2018,
// poskytnuto v rámci programu COPERNICUS Evropskou unií a ESA.
import { checkManifestForBuild } from './data-manifest.mjs';
import { readFile, writeFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fromFile } from 'geotiff';
import { toLocal, toLatLon, BBOX as DEFAULT_BBOX, round1 } from './lib/proj.mjs';
import { DEM_FILE, loadDmr5g, dmr5gBBox, wgsToKrovak } from './fetch-dem.mjs';
import { encodeTerrain, decodeBase, decodeTile } from '../src/data/worldCodec.mjs';
import { loadOsmWays, riverSetup, measurePools, poolLevels, riverJson } from './lib/river.mjs';
import { writeRiver } from './lib/river-files.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const sarg = (name, def) => { const a = argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const OUT_DIR = path.resolve(sarg('out', path.join(ROOT, 'public', 'data')));
const OUT = path.join(OUT_DIR, 'terrain.bin');
const WORLD_DIR = path.join(OUT_DIR, 'world');
const DEM_ASC = sarg('dem-asc');
const bboxArg = sarg('bbox');
const RIVER_CATALOG = sarg('river', path.join(ROOT, 'tools', 'data', 'vltava.json'));
const WEIRS = sarg('weirs');
const DATUM = sarg('datum') === undefined ? null : Number(sarg('datum')); // hladina y = 0 (m n. m.) pro část města bez Vltavy
if (DATUM !== null && !(DATUM > 100 && DATUM < 400)) throw new Error('--datum: čekám nadmořskou výšku hladiny y = 0 v metrech');
await checkManifestForBuild(path.join(ROOT, 'data-raw'), [DEM_ASC, WEIRS,
  path.resolve(RIVER_CATALOG) !== path.join(ROOT, 'tools', 'data', 'vltava.json') ? RIVER_CATALOG : null]);
const BBOX = bboxArg ? (([south, west, north, east]) => ({ south, west, north, east }))(bboxArg.split(',').map(Number)) : DEFAULT_BBOX;

const opt = (name, def) => {
  const a = argv.find((s) => s.startsWith(`--${name}=`));
  return a ? Number(a.split('=')[1]) : def;
};
const SOURCE = (argv.find((s) => s.startsWith('--source=')) || '--source=dmr5g').slice(9);
if (SOURCE !== 'dmr5g' && SOURCE !== 'copernicus') throw new Error(`Neznámý --source=${SOURCE} (dmr5g | copernicus)`);
const DTM_RES = opt('dtm-res', 5); // m, rozlišení stahovaného DMR 5G
const DTM_SIGMA = opt('dtm-sigma', 8); // m, Gauss proti šumu DMR 5G
const CARVE = !argv.includes('--no-carve');
const USE_BUILDINGS = !argv.includes('--no-buildings');
const CELL = opt('cell', 10); // m
const MARGIN = 200; // m kolem BBOX
const OPEN_R = opt('open', 45); // poloměr morfologického otevření, m
const SIGMA = opt('sigma', 25); // Gauss, m
const BLD_DILATE = opt('bdilate', 20); // rozšíření masky budov (30m pixely DSM „rozmazávají“ budovy do okolí), m
const FILL_SIGMAS = [20, 40, 80, 160, 320]; // měřítka normalizované konvoluce pro dopočet terénu pod budovami, m
const RIVER_H = -3; // dno/hladina uvnitř vodních ploch
const BANK_H = 4; // max. výška nábřeží
const BANK_MIN = 0.6; // min. výška nábřeží nad hladinou (y = 0)
const RIVER_CLASS = 8; // voda s mediánem terénu nad touto výškou je rybník (nevyhlubuje se)
const BANK_D = 12; // šířka pásu nábřeží, m
const BANK_T = 40; // plynulý přechod za nábřežím, m
const WEIR_CREST = 0.3; // práh jezu / hráze mezi úseky pod horní hladinou, m

const REF = [
  ['Petřín (rozhledna)', 50.0835, 14.3951, '+140 … +145'],
  ['Letenská pláň', 50.096, 14.421, '+40 … +45'],
  ['Vyšehrad', 50.0644, 14.418, '~ +40'],
  ['Pražský hrad (nádvoří)', 50.0904, 14.4005, '+65 … +75'],
  ['Staroměstské nám.', 50.0875, 14.4213, '+5 … +7'],
];
// Body na řece pro odhad hladiny
const RIVER_SAMPLES = [
  [50.0865, 14.4114], // Karlův most
  [50.0755, 14.4125], // Jiráskův most
  [50.096, 14.438], // Štvanice
  [50.0812, 14.4108], // most Legií
  [50.0685, 14.4135], // železniční most Výtoň
];
// Přibližná osa Vltavy (jih → sever/východ) pro případ, že world.json chybí
const VLTAVA_AXIS = [
  [50.05, 14.414], [50.056, 14.417], [50.0625, 14.4158], [50.068, 14.4138], [50.073, 14.4128],
  [50.0755, 14.4125], [50.0812, 14.4108], [50.0865, 14.4114], [50.0893, 14.4138], [50.0925, 14.4168],
  [50.0945, 14.4245], [50.0958, 14.4335], [50.096, 14.438], [50.0975, 14.4455], [50.0995, 14.458],
];
const AXIS_HALF_WIDTH = 100;

// ---------- mřížka ----------
const [bx0] = toLocal(BBOX.north, BBOX.west);
const [bx1] = toLocal(BBOX.south, BBOX.east);
const bz0 = toLocal(BBOX.north, BBOX.west)[1];
const bz1 = toLocal(BBOX.south, BBOX.west)[1];
const x0 = round1(Math.floor((bx0 - MARGIN) / CELL) * CELL);
const z0 = round1(Math.floor((bz0 - MARGIN) / CELL) * CELL);
const nx = Math.ceil((bx1 + MARGIN - x0) / CELL) + 1;
const nz = Math.ceil((bz1 + MARGIN - z0) / CELL) + 1;
const N = nx * nz;
const idx = (ix, iz) => iz * nx + ix;

// ---------- DEM ----------
async function loadCopernicus() {
  const file = DEM_FILE;
  if (!existsSync(file)) throw new Error(`Chybí místní DEM Copernicus: ${file}. Spusťte npm run data:dem -- --source=copernicus.`);
  const tiff = await fromFile(file);
  const img = await tiff.getImage();
  const [ox, oy] = img.getOrigin();
  const [rx, ry] = img.getResolution(); // ry < 0
  // Copernicus má GTRasterTypeGeoKey = PixelIsPoint → origin je střed pixelu [0,0].
  const isPoint = img.geoKeys?.GTRasterTypeGeoKey === 2;
  const off = isPoint ? 0 : 0.5;
  // rozsah lat/lon rozšířené oblasti + rezerva
  const c = [toLatLon(x0, z0), toLatLon(x0 + (nx - 1) * CELL, z0 + (nz - 1) * CELL)];
  const latMax = c[0][0], latMin = c[1][0], lonMin = c[0][1], lonMax = c[1][1];
  const W = img.getWidth(), H = img.getHeight();
  const px0 = Math.max(0, Math.floor((lonMin - ox) / rx - off) - 3);
  const px1 = Math.min(W, Math.ceil((lonMax - ox) / rx - off) + 4);
  const py0 = Math.max(0, Math.floor((latMax - oy) / ry - off) - 3);
  const py1 = Math.min(H, Math.ceil((latMin - oy) / ry - off) + 4);
  const [data] = await img.readRasters({ window: [px0, py0, px1, py1] });
  const w = px1 - px0, h = py1 - py0;
  const nodata = img.getGDALNoData();
  // bilineární vzorkování v lat/lon
  const sample = (lat, lon) => {
    const fx = (lon - ox) / rx - off - px0;
    const fy = (lat - oy) / ry - off - py0;
    const ix = Math.max(0, Math.min(w - 2, Math.floor(fx)));
    const iy = Math.max(0, Math.min(h - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - ix)), ty = Math.max(0, Math.min(1, fy - iy));
    const g = (x, y) => {
      const v = data[y * w + x];
      return nodata != null && v === nodata ? NaN : v;
    };
    const a = g(ix, iy), b = g(ix + 1, iy), cc = g(ix, iy + 1), d = g(ix + 1, iy + 1);
    return (a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + d * tx) * ty;
  };
  return {
    source: 'copernicus',
    sample,
    info: `Copernicus GLO-30 ${w}×${h} px, res ${(rx * 3600).toFixed(2)}″×${(-ry * 3600).toFixed(2)}″`,
  };
}

/** DMR 5G (holý terén) v S-JTSK: doplnění NoData, lehký Gauss, bilineární vzorkování přes WGS84 → EPSG:5514 */
async function loadDmr5gDem() {
  // rezerva: MARGIN + zaokrouhlení mřížky + jádro Gaussova filtru
  const d = await loadDmr5g(dmr5gBBox(MARGIN + 100, BBOX), DTM_RES, { offline: true });
  const { w, h, xmin, ymax, res } = d;
  const holes = fillNoData(d.data, w, h);
  const data = DTM_SIGMA > 0 ? blur2d(d.data, w, h, DTM_SIGMA / res) : d.data;
  const sample = (lat, lon) => {
    const [e, n] = wgsToKrovak(lat, lon);
    const fx = (e - xmin) / res - 0.5, fy = (ymax - n) / res - 0.5; // PixelIsArea → středy pixelů
    if (fx < 0 || fy < 0 || fx > w - 1 || fy > h - 1) return NaN;
    const ix = Math.min(w - 2, Math.floor(fx)), iy = Math.min(h - 2, Math.floor(fy));
    const tx = fx - ix, ty = fy - iy;
    const i = iy * w + ix;
    return (data[i] * (1 - tx) + data[i + 1] * tx) * (1 - ty) + (data[i + w] * (1 - tx) + data[i + w + 1] * tx) * ty;
  };
  return {
    source: 'dmr5g',
    sample,
    info: `DMR 5G ${w}×${h} px po ${res} m (EPSG:5514), NoData doplněno ${holes} px, Gauss σ ${DTM_SIGMA} m`,
  };
}

/** ESRI ASCII grid v EPSG:5514 (ncols, nrows, xllcorner, yllcorner, cellsize, NODATA_value) */
async function loadAscDem(file) {
  const txt = await readFile(file, 'utf8');
  const lines = txt.split(/\r?\n/);
  const hdr = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const m = lines[i].trim().match(/^([a-zA-Z_]+)\s+(-?[\d.eE+-]+)$/);
    if (!m) break;
    hdr[m[1].toLowerCase()] = Number(m[2]);
  }
  const w = hdr.ncols, h = hdr.nrows, res = hdr.cellsize, nd = hdr.nodata_value ?? -9999;
  const vals = lines.slice(i).join(' ').trim().split(/\s+/).map(Number);
  if (vals.length !== w * h) throw new Error(`${file}: čekáno ${w * h} hodnot, nalezeno ${vals.length}`);
  const data = new Float32Array(w * h);
  for (let k = 0; k < data.length; k++) data[k] = vals[k] === nd ? NaN : vals[k];
  fillNoData(data, w, h);
  const xmin = hdr.xllcorner, ymax = hdr.yllcorner + h * res;
  const sample = (lat, lon) => {
    const [e, n] = wgsToKrovak(lat, lon);
    const fx = Math.max(0, Math.min(w - 1.001, (e - xmin) / res - 0.5)), fy = Math.max(0, Math.min(h - 1.001, (ymax - n) / res - 0.5));
    const ix = Math.floor(fx), iy = Math.floor(fy), tx = fx - ix, ty = fy - iy;
    const j = iy * w + ix;
    const ix1 = Math.min(w - 1, ix + 1), iy1 = Math.min(h - 1, iy + 1);
    return (data[j] * (1 - tx) + data[iy * w + ix1] * tx) * (1 - ty) + (data[iy1 * w + ix] * (1 - tx) + data[iy1 * w + ix1] * tx) * ty;
  };
  return { source: 'asc', sample, info: `ASCII grid ${path.basename(file)} ${w}×${h} px po ${res} m (EPSG:5514)` };
}

async function loadDem() {
  if (DEM_ASC) return loadAscDem(DEM_ASC);
  return SOURCE === 'dmr5g' ? loadDmr5gDem() : loadCopernicus();
}

/** doplní NaN v rastru průměrem platných sousedů (opakovaně od okrajů děr dovnitř); vrací počet doplněných px */
function fillNoData(a, w, h) {
  let todo = [];
  for (let i = 0; i < a.length; i++) if (Number.isNaN(a[i])) todo.push(i);
  const total = todo.length;
  if (total === a.length) throw new Error('raster neobsahuje žádná platná data');
  while (todo.length) {
    const upd = [], rest = [];
    for (const i of todo) {
      const x = i % w, y = (i / w) | 0;
      let s = 0, k = 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx, yy = y + dy;
          if ((dx || dy) && xx >= 0 && yy >= 0 && xx < w && yy < h) {
            const v = a[yy * w + xx];
            if (!Number.isNaN(v)) (s += v), k++;
          }
        }
      if (k) upd.push(i, s / k);
      else rest.push(i);
    }
    for (let j = 0; j < upd.length; j += 2) a[upd[j]] = upd[j + 1];
    todo = rest;
  }
  return total;
}

// ---------- filtry ----------
function discOffsets(rCells) {
  const r = Math.floor(rCells);
  const out = [];
  for (let dz = -r; dz <= r; dz++)
    for (let dx = -r; dx <= r; dx++) if (dx * dx + dz * dz <= rCells * rCells + 1e-6) out.push([dx, dz]);
  return out;
}
function rankFilter(src, rCells, isMin) {
  const offs = discOffsets(rCells);
  const dst = new Float32Array(N);
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      let m = isMin ? Infinity : -Infinity;
      for (const [dx, dz] of offs) {
        const x = ix + dx, z = iz + dz;
        if (x < 0 || z < 0 || x >= nx || z >= nz) continue;
        const v = src[idx(x, z)];
        if (isMin ? v < m : v > m) m = v;
      }
      dst[idx(ix, iz)] = m;
    }
  return dst;
}
const gaussBlur = (src, sigmaCells) => blur2d(src, nx, nz, sigmaCells);
/** separabilní Gauss na rastru w×h (okraje zrcadlením hodnoty krajního pixelu) */
function blur2d(src, nx, nz, sigmaCells) {
  const N = nx * nz, idx = (ix, iz) => iz * nx + ix;
  const r = Math.ceil(sigmaCells * 3);
  const k = [];
  let s = 0;
  for (let i = -r; i <= r; i++) s += k[i + r] = Math.exp(-(i * i) / (2 * sigmaCells * sigmaCells));
  for (let i = 0; i < k.length; i++) k[i] /= s;
  const tmp = new Float32Array(N), dst = new Float32Array(N);
  const clamp = (v, n) => (v < 0 ? 0 : v >= n ? n - 1 : v);
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      let a = 0;
      for (let i = -r; i <= r; i++) a += k[i + r] * src[idx(clamp(ix + i, nx), iz)];
      tmp[idx(ix, iz)] = a;
    }
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      let a = 0;
      for (let i = -r; i <= r; i++) a += k[i + r] * tmp[idx(ix, clamp(iz + i, nz))];
      dst[idx(ix, iz)] = a;
    }
  return dst;
}

// ---------- rasterizace vody ----------
/** even-odd scanline rasterizace prstenců (vnější + díry) – volá set(i) pro uzly uvnitř */
function rasterizeRings(rings, set) {
  let zmin = Infinity, zmax = -Infinity;
  for (const r of rings)
    for (let i = 1; i < r.length; i += 2) {
      if (r[i] < zmin) zmin = r[i];
      if (r[i] > zmax) zmax = r[i];
    }
  const iz0 = Math.max(0, Math.ceil((zmin - z0) / CELL)), iz1 = Math.min(nz - 1, Math.floor((zmax - z0) / CELL));
  const xs = [];
  for (let iz = iz0; iz <= iz1; iz++) {
    const z = z0 + iz * CELL;
    xs.length = 0;
    for (const r of rings) {
      const n = r.length / 2;
      for (let i = 0, j = n - 1; i < n; j = i++) {
        const xi = r[2 * i], zi = r[2 * i + 1], xj = r[2 * j], zj = r[2 * j + 1];
        if (zi > z !== zj > z) xs.push(xi + ((z - zi) / (zj - zi)) * (xj - xi));
      }
    }
    if (xs.length < 2) continue;
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const a = Math.max(0, Math.ceil((xs[k] - x0) / CELL));
      const b = Math.min(nx - 1, Math.floor((xs[k + 1] - x0) / CELL));
      for (let ix = a; ix <= b; ix++) set(idx(ix, iz));
    }
  }
}
function rasterizeAxis(mask) {
  const pts = VLTAVA_AXIS.map(([la, lo]) => toLocal(la, lo));
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      const px = x0 + ix * CELL, pz = z0 + iz * CELL;
      let best = Infinity;
      for (let i = 0; i + 1 < pts.length; i++) {
        const [ax, az] = pts[i], [bx, bz] = pts[i + 1];
        const vx = bx - ax, vz = bz - az;
        const t = Math.max(0, Math.min(1, ((px - ax) * vx + (pz - az) * vz) / (vx * vx + vz * vz)));
        const d = Math.hypot(px - ax - t * vx, pz - az - t * vz);
        if (d < best) best = d;
      }
      if (best <= AXIS_HALF_WIDTH) mask[idx(ix, iz)] = 1;
    }
}
/**
 * přibližná euklidovská vzdálenost (m) od masky – dvouprůchodový chamfer;
 * volitelně val/near: near[i] = val nejbližšího uzlu masky (hladina úseku pro nábřeží)
 */
function distanceFrom(mask, val = null, near = null) {
  const INF = 1e9;
  const d = new Float32Array(N);
  const nv = near ?? new Float32Array(N);
  for (let i = 0; i < N; i++) { d[i] = mask[i] ? 0 : INF; nv[i] = val && mask[i] ? val[i] : 0; }
  const a = 1, b = Math.SQRT2;
  const relax = (i, j, w) => { if (d[j] + w < d[i]) { d[i] = d[j] + w; nv[i] = nv[j]; } };
  for (let iz = 0; iz < nz; iz++)
    for (let ix = 0; ix < nx; ix++) {
      const i = idx(ix, iz);
      if (ix > 0) relax(i, i - 1, a);
      if (iz > 0) {
        relax(i, i - nx, a);
        if (ix > 0) relax(i, i - nx - 1, b);
        if (ix < nx - 1) relax(i, i - nx + 1, b);
      }
    }
  for (let iz = nz - 1; iz >= 0; iz--)
    for (let ix = nx - 1; ix >= 0; ix--) {
      const i = idx(ix, iz);
      if (ix < nx - 1) relax(i, i + 1, a);
      if (iz < nz - 1) {
        relax(i, i + nx, a);
        if (ix < nx - 1) relax(i, i + nx + 1, b);
        if (ix > 0) relax(i, i + nx - 1, b);
      }
    }
  for (let i = 0; i < N; i++) d[i] *= CELL;
  return d;
}

/** dopočet hodnot v uzlech s w=0 z okolních (w=1) – vícestupňová normalizovaná Gaussova konvoluce */
function fillMasked(src, valid) {
  const out = Float32Array.from(src);
  const done = Uint8Array.from(valid);
  const vw = new Float32Array(N), w = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    w[i] = valid[i] ? 1 : 0;
    vw[i] = valid[i] ? src[i] : 0;
  }
  let left = 0;
  for (let i = 0; i < N; i++) if (!done[i]) left++;
  for (const sg of FILL_SIGMAS) {
    if (!left) break;
    const bvw = gaussBlur(vw, sg / CELL), bw = gaussBlur(w, sg / CELL);
    for (let i = 0; i < N; i++)
      if (!done[i] && bw[i] > 0.02) {
        out[i] = bvw[i] / bw[i];
        done[i] = 1;
        left--;
      }
  }
  return { out, left };
}

const percentile = (arr, p) => {
  const s = [...arr].filter(Number.isFinite).sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.round((p / 100) * (s.length - 1))))];
};
const smoothstep = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
function sampleGrid(g, lat, lon) {
  const [x, z] = toLocal(lat, lon);
  const fx = (x - x0) / CELL, fz = (z - z0) / CELL;
  const ix = Math.max(0, Math.min(nx - 2, Math.floor(fx))), iz = Math.max(0, Math.min(nz - 2, Math.floor(fz)));
  const tx = fx - ix, tz = fz - iz;
  return (
    (g[idx(ix, iz)] * (1 - tx) + g[idx(ix + 1, iz)] * tx) * (1 - tz) +
    (g[idx(ix, iz + 1)] * (1 - tx) + g[idx(ix + 1, iz + 1)] * tx) * tz
  );
}

// ---------- hlavní běh ----------
const t0 = Date.now();
const dem = await loadDem();
console.log(`DEM okno: ${dem.info}`);
console.log(`Mřížka: ${nx}×${nz} uzlů po ${CELL} m, x0=${x0} z0=${z0}`);

// 1) vzorkování DSM
const dsm = new Float32Array(N);
for (let iz = 0; iz < nz; iz++)
  for (let ix = 0; ix < nx; ix++) {
    const [lat, lon] = toLatLon(x0 + ix * CELL, z0 + iz * CELL);
    dsm[idx(ix, iz)] = dem.sample(lat, lon);
  }
let nan = 0;
for (let i = 0; i < N; i++) if (!Number.isFinite(dsm[i])) nan++;
if (nan) throw new Error(`${nan} uzlů bez dat v DEM`);

// 3) hladina Vltavy – nízký percentil DEM v okolí bodů na řece (Copernicus i DMR 5G mají vodní plochy zarovnané)
const riverVals = [];
for (const [la, lo] of RIVER_SAMPLES) {
  const [cx, cz] = toLocal(la, lo);
  for (let dz = -40; dz <= 40; dz += 10)
    for (let dx = -40; dx <= 40; dx += 10) {
      const [lat, lon] = toLatLon(cx + dx, cz + dz);
      riverVals.push(dem.sample(lat, lon));
    }
}
if (DATUM === null && !riverVals.some(Number.isFinite))
  throw new Error('Ve výřezu není Vltava, hladinu y = 0 zadejte přes --datum (hodnota je v hlavičce terrain.bin celku).');
const legacyLevel = DATUM ?? round1(percentile(riverVals, 10));

// 2) holý terén
async function loadWorld() {
  const baseFile = path.join(WORLD_DIR, 'base.bin');
  if (!existsSync(baseFile)) return null;
  const base = decodeBase(await readFile(baseFile));
  // bbox zaokrouhlený na 0,1 m (stejně jako v river.json, aby hra rastrovala úseky na stejné mřížce)
  const bbox = { minX: round1(base.bbox.minX), minZ: round1(base.bbox.minZ), maxX: round1(base.bbox.maxX), maxZ: round1(base.bbox.maxZ) };
  const world = { areas: base.water, bbox, buildings: null };
  world.loadBuildings = async () => {
    const out = [];
    for (const f of (await readdir(WORLD_DIR)).filter((n) => /^t_-?\d+_-?\d+\.bin$/.test(n)).sort())
      out.push(...decodeTile(await readFile(path.join(WORLD_DIR, f))).buildings);
    return out;
  };
  return world;
}
const world = await loadWorld();

// 3b) úseky hladiny mezi jezy (#31): označení úseků v masce vody, hladina úseku z DEM
let river = null;
let waterLevelAsl = legacyLevel;
if (world && CARVE && existsSync(RIVER_CATALOG)) {
  const catalog = JSON.parse(await readFile(RIVER_CATALOG, 'utf8'));
  const weirFiles = WEIRS ? [WEIRS] : [path.join(ROOT, 'data-raw', 'osm-water.json'), path.join(ROOT, 'data-raw', 'osm.json')];
  const { file, ways } = await loadOsmWays(weirFiles);
  const setup = riverSetup(catalog, ways, world.bbox, toLocal);
  for (const w of setup.warnings) console.warn(`VAROVÁNÍ: ${w}`);
  if (setup.pools.length && DATUM !== null) throw new Error('--datum platí jen pro výřez bez Vltavy, tady hladinu určí úseky řeky.');
  if (setup.pools.length) {
    const measured = measurePools(setup, { bbox: world.bbox, water: world.areas }, (x, z) => { const [la, lo] = toLatLon(x, z); return dem.sample(la, lo); });
    const name = (k) => setup.pools[k]?.id ?? k;
    if (measured.leaks.length)
      throw new Error(`úseky řeky se propojují (chybí řez): ${measured.leaks.map((l) => `${name(l.a)} ↔ ${name(l.b)} u x=${l.x.toFixed(0)} z=${l.z.toFixed(0)}`).join('; ')}`);
    if (measured.missing.length) throw new Error(`semínko úseku mimo vodu: ${[...new Set(measured.missing)].map(name).join(', ')}`);
    const { datum, levels } = poolLevels(measured, legacyLevel);
    waterLevelAsl = datum;
    river = { setup, measured, levels, json: riverJson(setup, measured, datum, levels, world.bbox) };
    console.log(`Úseky Vltavy (${setup.cuts.length} řezů, jezy z ${file ? path.relative(ROOT, file) : '—'}):`);
    measured.pools.forEach((p, k) => console.log(`  ${p.id.padEnd(14)} hladina ${levels[k] >= 0 ? '+' : ''}${levels[k].toFixed(2)} m  (DEM p20 ${p.asl.toFixed(2)} m n. m., ${p.samples} vzorků)`));
    // kontrola proti úředním rozdílům hladin (jezy a komory)
    const seen = new Set();
    for (const c of setup.cuts) {
      const a = setup.pools.findIndex((p) => p.id === c.up), b = setup.pools.findIndex((p) => p.id === c.down);
      if (a < 0 || b < 0 || c.head === undefined || seen.has(c.name)) continue;
      seen.add(c.name);
      const d = levels[a] - levels[b];
      console.log(`  ${c.name}: rozdíl hladin ${d.toFixed(2)} m (úředně ${c.head.toFixed(2)} m, odchylka ${(d - c.head).toFixed(2)} m)`);
    }
  }
}
console.log(`Hladina y = 0: ${waterLevelAsl} m n. m.` + (DATUM !== null ? ' (zadaná)' : river ? ' (úsek pod Staroměstským jezem, DMR 5G)' : ` (p10 z ${riverVals.length} vzorků; p50 ${percentile(riverVals, 50).toFixed(1)})`));
if (world && dem.source === 'copernicus' && USE_BUILDINGS) world.buildings = await world.loadBuildings();
let ground;
if (dem.source === 'dmr5g' || dem.source === 'asc') {
  // DMR 5G už je holý terén (rozmazaný při načtení) – žádné otevření ani maska budov
  ground = dsm;
  console.log('Holý terén: DMR 5G (bez morfologického otevření a masky budov)');
} else {
  // Copernicus: otevření (min → max) + Gauss
  const rC = OPEN_R / CELL;
  const opened = rankFilter(rankFilter(dsm, rC, true), rC, false);
  let base = opened;
  if (USE_BUILDINGS && world?.buildings?.length) {
    const bmask = new Uint8Array(N);
    for (const b of world.buildings) rasterizeRings([b.p, ...(b.holes || [])], (i) => (bmask[i] = 1));
    // zarovnat i budovy menší než buňka: obsadit uzel nejblíže těžišti
    for (const b of world.buildings) {
      let sx = 0, sz = 0;
      const n = b.p.length / 2;
      for (let i = 0; i < n; i++) (sx += b.p[2 * i]), (sz += b.p[2 * i + 1]);
      const ix = Math.round((sx / n - x0) / CELL), iz = Math.round((sz / n - z0) / CELL);
      if (ix >= 0 && iz >= 0 && ix < nx && iz < nz) bmask[idx(ix, iz)] = 1;
    }
    const near = distanceFrom(bmask);
    const valid = new Uint8Array(N);
    let masked = 0;
    for (let i = 0; i < N; i++) {
      valid[i] = near[i] > BLD_DILATE ? 1 : 0;
      if (!valid[i]) masked++;
    }
    const { out, left } = fillMasked(opened, valid);
    // nikdy nad otevřený povrch
    for (let i = 0; i < N; i++) out[i] = Math.min(out[i], opened[i]);
    base = out;
    console.log(
      `Budovy: ${world.buildings.length} půdorysů, maskováno ${((100 * masked) / N).toFixed(1)} % uzlů` +
        (left ? `, ${left} uzlů nedopočteno (ponechán otevřený povrch)` : ''),
    );
  } else {
    console.warn(
      USE_BUILDINGS
        ? 'VAROVÁNÍ: world.json bez budov – holý terén jen morfologickým otevřením (husté čtvrti vyjdou o ~5–10 m výš).'
        : 'Budovy: vypnuto (--no-buildings)',
    );
  }
  ground = gaussBlur(base, SIGMA / CELL);
}
const h = new Float32Array(N);
for (let i = 0; i < N; i++) h[i] = ground[i] - waterLevelAsl;

// 4) vyhloubení řeky
let carveInfo = CARVE ? 'výřez bez Vltavy, nic se nehloubí' : 'vypnuto (--no-carve)';
if (CARVE && DATUM === null) {
  const mask = new Uint8Array(N);
  const lvl = new Float32Array(N); // hladina úseku v uzlech řeky (m nad y = 0)
  let src;
  if (river) {
    // uzel mřížky je řeka, když ho rastr úseků (4 m) označil; hladina = hladina úseku
    const { labels, nx: rx, nz: rz, cell: rc } = river.measured;
    const b = world.bbox;
    for (let iz = 0; iz < nz; iz++)
      for (let ix = 0; ix < nx; ix++) {
        const jx = Math.floor((x0 + ix * CELL - b.minX) / rc), jz = Math.floor((z0 + iz * CELL - b.minZ) / rc);
        if (jx < 0 || jz < 0 || jx >= rx || jz >= rz) continue;
        const v = labels[jz * rx + jx];
        if (v) { mask[idx(ix, iz)] = 1; lvl[idx(ix, iz)] = river.levels[v - 1]; }
      }
    src = `úseky řeky (${river.levels.length}), rybníky a tůně se nehloubí`;
  } else if (world) {
    // vyhlubuje se jen voda v úrovni Vltavy (medián terénu uvnitř < RIVER_CLASS m nad hladinou);
    // rybníky výš ve svahu zůstávají (runtime je kreslí v jejich vlastní výšce, viz src/world/Terrain.ts)
    const water = (world.areas || []).filter((a) => a.k === 'water');
    let ponds = 0;
    for (const a of water) {
      const cells = [];
      const m = new Uint8Array(N);
      rasterizeRings([a.p, ...(a.holes || [])], (i) => (m[i] ^= 1));
      for (let i = 0; i < N; i++) if (m[i]) cells.push(h[i]);
      if (cells.length && percentile(cells, 50) > RIVER_CLASS) { ponds++; continue; }
      for (let i = 0; i < N; i++) mask[i] |= m[i];
    }
    src = `world/base.bin (${water.length} vodních ploch, ${ponds} rybníků ponecháno)`;
  } else {
    rasterizeAxis(mask);
    src = 'přibližná osa Vltavy';
    console.warn(
      'VAROVÁNÍ: world/base.bin neexistuje – řeka vyhloubena podle přibližné osy Vltavy (šířka 200 m).\n' +
        '          Po build-world spusťte build-terrain znovu.',
    );
  }
  const near = new Float32Array(N);
  const dist = distanceFrom(mask, lvl, near);
  // nejvyšší hladina úseků do BANK_D + BANK_T: hráz mezi dvěma úseky (např. plavební kanál vedle řeky pod
  // jezem Troja) musí držet horní vodu, ne jen tu nejbližší
  const top = Float32Array.from(near);
  const levelsSet = [...new Set(Array.from(lvl.filter((_, i) => mask[i])))].sort((a, b) => a - b);
  if (levelsSet.length > 1)
    for (const L of levelsSet) {
      const mk = new Uint8Array(N);
      for (let i = 0; i < N; i++) mk[i] = mask[i] && lvl[i] === L ? 1 : 0;
      const dk = distanceFrom(mk);
      for (let i = 0; i < N; i++) if (dk[i] <= BANK_D + BANK_T && L > top[i]) top[i] = L;
    }
  // úsečky řezů (jezy, vrata) pro rozlišení jez × hráz
  const cutSegs = [];
  for (const c of river?.setup.cuts ?? []) for (let k = 0; k + 3 < c.p.length; k += 2) cutSegs.push(c.p.slice(k, k + 4));
  const nearCut = (x, z, r) => cutSegs.some(([ax, az, bx, bz]) => {
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    return Math.hypot(x - ax - dx * t, z - az - dz * t) < r;
  });
  let inside = 0;
  for (let i = 0; i < N; i++) {
    if (mask[i]) {
      h[i] = lvl[i] + RIVER_H;
      // uzel řeky sousedící s výš položeným úsekem (jez, hráz užší než buňka mřížky): práh těsně pod horní
      // hladinou, aby horní voda nevisela nad korytem dolního úseku
      const ix = i % nx, iz = (i / nx) | 0;
      let up = -Infinity;
      for (let dz = -1; dz <= 1; dz++)
        for (let dx = -1; dx <= 1; dx++) {
          const x = ix + dx, z = iz + dz;
          if ((dx || dz) && x >= 0 && z >= 0 && x < nx && z < nz && mask[idx(x, z)] && lvl[idx(x, z)] > lvl[i] + 0.3) up = Math.max(up, lvl[idx(x, z)]);
        }
      // u jezu ne (přepad v meshi vody, src/world/river.ts), jen u hráze mezi úseky
      if (up > -Infinity && !nearCut(x0 + ix * CELL, z0 + iz * CELL, 12)) h[i] = up - WEIR_CREST;
      inside++;
      continue;
    }
    // nábřeží mezi BANK_MIN a BANK_H nad nejvyšší hladinou úseků v okolí
    const d = dist[i], L = top[i];
    const bank = Math.max(L + BANK_MIN, Math.min(h[i], L + BANK_H));
    if (d <= BANK_D) h[i] = bank;
    else if (d < BANK_D + BANK_T) {
      const t = smoothstep(BANK_D, BANK_D + BANK_T, d);
      h[i] = bank * (1 - t) + h[i] * t;
    }
  }
  carveInfo = `${src}, ${inside} uzlů vody (${((inside * CELL * CELL) / 1e6).toFixed(2)} km²)`;
}
console.log(`Řeka: ${carveInfo}`);

// 5) výstup (Int16 v decimetrech)
let mn = Infinity, mx = -Infinity;
for (let i = 0; i < N; i++) {
  if (h[i] < mn) mn = h[i];
  if (h[i] > mx) mx = h[i];
}
mn = round1(mn); mx = round1(mx);
const bytes = encodeTerrain({ x0, z0, cell: CELL, nx, nz, waterLevelAsl, heights: h });
await mkdir(path.dirname(OUT), { recursive: true });
await writeFile(OUT, bytes);
if (river) writeRiver(OUT_DIR, river.json);

const attribution = dem.source === 'copernicus'
  ? 'Copernicus DEM GLO-30, © DLR e.V. 2010–2014 a © Airbus Defence and Space GmbH 2014–2018, poskytnuto Evropskou unií a ESA.'
  : dem.source === 'asc' ? dem.info : 'DMR 5G © ČÚZK, CC BY 4.0';
await writeFile(path.join(OUT_DIR, 'terrain-source.txt'), attribution + '\n');
console.log(`\nZdroj: ${attribution}`);
console.log(`nx=${nx} nz=${nz} (${N} uzlů), hladina ${waterLevelAsl} m n. m., výšky min ${mn} / max ${mx} m nad hladinou`);
const rawLabel = dem.source === 'copernicus' ? 'DSM' : 'DTM';
console.log(`Referenční body (${rawLabel} nad hladinou → výsledek [m n. m.], očekáváno):`);
for (const [name, la, lo, exp] of REF) {
  const raw = dem.sample(la, lo) - waterLevelAsl;
  const fin = sampleGrid(h, la, lo);
  console.log(
    `  ${name.padEnd(24)} ${rawLabel} ${raw.toFixed(1).padStart(6)}  →  ${fin.toFixed(1).padStart(6)} m` +
      ` [${(fin + waterLevelAsl).toFixed(1)}]   (${exp})`,
  );
}
console.log(`\nZapsáno ${path.relative(ROOT, OUT)}: ${(bytes.length / 1024).toFixed(0)} kB za ${((Date.now() - t0) / 1000).toFixed(1)} s`);
