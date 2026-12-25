// Stahuje výškové podklady do data-raw/dem/ (jednou; existující soubory přeskočí):
//  • DMR 5G (výchozí, holý terén, 2 m) z veřejné ArcGIS ImageServer služby ČÚZK – oblast BBOX z lib/proj.mjs,
//    v nativním S-JTSK / Krovak East North (EPSG:5514), převzorkováno na ~5 m, Float32 GeoTIFF.
//    Zdroj: Digitální model reliéfu ČR 5. generace (DMR 5G) © ČÚZK, CC BY 4.0.
//  • Copernicus GLO-30 DEM (záloha, model povrchu 30 m; dlaždice N50 E014, COG, EPSG:4326).
//    Zdroj: Copernicus DEM GLO-30, © DLR e.V. 2010–2014 a © Airbus Defence and Space GmbH 2014–2018,
//    poskytnuto v rámci programu COPERNICUS Evropskou unií a ESA. Veřejný přístup bez autentizace (AWS Open Data).
// Použití: node tools/fetch-dem.mjs [--source=dmr5g|copernicus|all]
//          (nebo import { ensureDem, loadDmr5g, wgsToKrovak } z build-terrain.mjs)
import { writeManifestAfterFetch } from './data-manifest.mjs';
import { mkdir, rename, stat, writeFile } from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { fromFile } from 'geotiff';
import { BBOX } from './lib/proj.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DEM_DIR = path.join(ROOT, 'data-raw', 'dem');
const USER_AGENT = 'prague-life-dev/0.1';

// ======================= Copernicus GLO-30 =======================
const NAME = 'Copernicus_DSM_COG_10_N50_00_E014_00_DEM';
export const DEM_FILE = path.join(DEM_DIR, `${NAME}.tif`);
const URLS = [
  `https://copernicus-dem-30m.s3.amazonaws.com/${NAME}/${NAME}.tif`,
  `https://copernicus-dem-30m.s3.eu-central-1.amazonaws.com/${NAME}/${NAME}.tif`,
];

export async function ensureDem() {
  if (existsSync(DEM_FILE) && (await stat(DEM_FILE)).size > 1e6) return DEM_FILE;
  await mkdir(DEM_DIR, { recursive: true });
  let lastErr;
  for (const url of URLS) {
    try {
      console.log(`Stahuji DEM: ${url}`);
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
      const tmp = `${DEM_FILE}.part`;
      await pipeline(Readable.fromWeb(res.body), createWriteStream(tmp));
      await rename(tmp, DEM_FILE);
      console.log(`Uloženo: ${DEM_FILE} (${((await stat(DEM_FILE)).size / 1e6).toFixed(1)} MB)`);
      return DEM_FILE;
    } catch (e) {
      lastErr = e;
      console.warn(`  selhalo: ${e.message}`);
    }
  }
  throw new Error(
    `Nepodařilo se stáhnout Copernicus DEM (${lastErr?.message}). Stáhněte ručně ${URLS[0]} do ${DEM_FILE}.`,
  );
}

// ======================= WGS84 → S-JTSK / Krovak East North (EPSG:5514) =======================
// Helmertova transformace WGS84 → S-JTSK (7 parametrů, position vector, přesnost ~1 m) + Krovákovo zobrazení
// podle EPSG Guidance Note 7-2 (metoda 9819, ověřeno na kontrolním bodě EPSG na < 1 cm).
const DEG = Math.PI / 180;
const ELL_BESSEL = { a: 6377397.155, f: 1 / 299.1528128 };
const ELL_WGS84 = { a: 6378137, f: 1 / 298.257223563 };
const ecc2 = (el) => el.f * (2 - el.f);
function geoToEcef(el, lat, lon, h) {
  const e2 = ecc2(el), s = Math.sin(lat), N = el.a / Math.sqrt(1 - e2 * s * s);
  return [(N + h) * Math.cos(lat) * Math.cos(lon), (N + h) * Math.cos(lat) * Math.sin(lon), (N * (1 - e2) + h) * s];
}
function ecefToGeo(el, X, Y, Z) {
  const e2 = ecc2(el), p = Math.hypot(X, Y);
  let lat = Math.atan2(Z, p * (1 - e2));
  for (let i = 0; i < 6; i++) {
    const s = Math.sin(lat), N = el.a / Math.sqrt(1 - e2 * s * s);
    lat = Math.atan2(Z + e2 * N * s, p);
  }
  return [lat, Math.atan2(Y, X)];
}
// S-JTSK → WGS84: X_wgs = T + (1 + s) · R · X_sjtsk  (EPSG:5514 towgs84=570.8,85.7,462.8,4.998,1.587,5.261,3.56)
const HT = [570.8, 85.7, 462.8];
const HR = [4.998, 1.587, 5.261].map((v) => (v / 3600) * DEG);
const HS = 3.56e-6;
function wgsToBessel(latDeg, lonDeg, h = 250) {
  const [X, Y, Z] = geoToEcef(ELL_WGS84, latDeg * DEG, lonDeg * DEG, h);
  const [rx, ry, rz] = HR;
  const x = (X - HT[0]) / (1 + HS), y = (Y - HT[1]) / (1 + HS), z = (Z - HT[2]) / (1 + HS);
  // R⁻¹ ≈ Rᵀ (malé úhly)
  return ecefToGeo(ELL_BESSEL, x + rz * y - ry * z, -rz * x + y + rx * z, ry * x - rx * y + z);
}
const KE2 = ecc2(ELL_BESSEL), KE = Math.sqrt(KE2);
const K_PHI_C = 49.5 * DEG;
const K_LAM_0 = (24 + 50 / 60) * DEG; // 42°30' v. od Ferra
const K_ALPHA_C = (30 + 17 / 60 + 17.30311 / 3600) * DEG;
const K_PHI_P = 78.5 * DEG;
const K_KP = 0.9999;
const KB = Math.sqrt(1 + (KE2 * Math.cos(K_PHI_C) ** 4) / (1 - KE2));
const KA = (ELL_BESSEL.a * Math.sqrt(1 - KE2)) / (1 - KE2 * Math.sin(K_PHI_C) ** 2);
const KG0 = Math.asin(Math.sin(K_PHI_C) / KB);
const KT0 =
  (Math.tan(Math.PI / 4 + KG0 / 2) * ((1 + KE * Math.sin(K_PHI_C)) / (1 - KE * Math.sin(K_PHI_C))) ** ((KE * KB) / 2)) /
  Math.tan(Math.PI / 4 + K_PHI_C / 2) ** KB;
const KN = Math.sin(K_PHI_P);
const KR0 = (K_KP * KA) / Math.tan(K_PHI_P);
const KRP = KR0 * Math.tan(Math.PI / 4 + K_PHI_P / 2) ** KN;
/** Besselovy zeměpisné souřadnice (rad) → [Xp jižník, Yp západník] Křovákova zobrazení (m) */
function besselToKrovak(phi, lam) {
  const es = KE * Math.sin(phi);
  const U = 2 * (Math.atan((KT0 * Math.tan(phi / 2 + Math.PI / 4) ** KB) / ((1 + es) / (1 - es)) ** ((KE * KB) / 2)) - Math.PI / 4);
  const V = KB * (K_LAM_0 - lam);
  const T = Math.asin(Math.cos(K_ALPHA_C) * Math.sin(U) + Math.sin(K_ALPHA_C) * Math.cos(U) * Math.cos(V));
  const D = Math.asin((Math.cos(U) * Math.sin(V)) / Math.cos(T));
  const r = KRP / Math.tan(T / 2 + Math.PI / 4) ** KN;
  return [r * Math.cos(KN * D), r * Math.sin(KN * D)];
}
/** WGS84 (stupně) → EPSG:5514 [E, N] v metrech (obojí záporné) */
export function wgsToKrovak(lat, lon) {
  const [phi, lam] = wgsToBessel(lat, lon);
  const [Xp, Yp] = besselToKrovak(phi, lam);
  return [-Yp, -Xp];
}

// ======================= DMR 5G (ČÚZK ImageServer) =======================
const DMR5G_URL = 'https://ags.cuzk.cz/arcgis2/rest/services/dmr5g/ImageServer';
const DMR5G_NODATA = -9999;
const DMR5G_TILE = 2000; // px na dlaždici (služba povoluje max 15000×4100)

/** obdélník v EPSG:5514 pokrývající BBOX + margin (m), zarovnaný na násobky 100 m */
export function dmr5gBBox(margin = 300, bbox = BBOX) {
  let xmin = Infinity, ymin = Infinity, xmax = -Infinity, ymax = -Infinity;
  const S = 20;
  for (let i = 0; i <= S; i++)
    for (let j = 0; j <= S; j++) {
      if (i > 0 && i < S && j > 0 && j < S) continue; // stačí obvod
      const lat = bbox.south + ((bbox.north - bbox.south) * i) / S;
      const lon = bbox.west + ((bbox.east - bbox.west) * j) / S;
      const [e, n] = wgsToKrovak(lat, lon);
      xmin = Math.min(xmin, e), xmax = Math.max(xmax, e), ymin = Math.min(ymin, n), ymax = Math.max(ymax, n);
    }
  const f = (v) => Math.floor(v / 100) * 100, c = (v) => Math.ceil(v / 100) * 100;
  return { xmin: f(xmin - margin), ymin: f(ymin - margin), xmax: c(xmax + margin), ymax: c(ymax + margin) };
}

async function fetchDmr5gTile(file, { xmin, ymin, xmax, ymax }, w, h) {
  if (existsSync(file) && (await stat(file)).size > 1000) return false;
  const q = new URLSearchParams({
    bbox: `${xmin},${ymin},${xmax},${ymax}`,
    bboxSR: '5514',
    imageSR: '5514',
    size: `${w},${h}`,
    format: 'tiff',
    pixelType: 'F32',
    noData: String(DMR5G_NODATA),
    noDataInterpretation: 'esriNoDataMatchAny',
    interpolation: 'RSP_BilinearInterpolation',
    adjustAspectRatio: 'false',
    f: 'image',
  });
  const url = `${DMR5G_URL}/exportImage?${q}`;
  console.log(`Stahuji DMR 5G: ${w}×${h} px [${xmin}, ${ymin}, ${xmax}, ${ymax}]`);
  let lastErr;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const buf = Buffer.from(await res.arrayBuffer());
      const magic = buf.subarray(0, 4).toString('latin1');
      if (magic !== 'II*\0' && magic !== 'MM\0*')
        throw new Error(`odpověď není TIFF: ${buf.subarray(0, 200).toString('utf8').replace(/\s+/g, ' ')}`);
      await writeFile(`${file}.part`, buf);
      await rename(`${file}.part`, file);
      return true;
    } catch (e) {
      lastErr = e;
      console.warn(`  pokus ${attempt} selhal: ${e.message}`);
      if (attempt < 3) await new Promise((r) => setTimeout(r, 2000 * attempt));
    }
  }
  throw new Error(`DMR 5G se nepodařilo stáhnout (${lastErr?.message})`);
}

/**
 * Stáhne (nebo z cache načte) DMR 5G pro obdélník v EPSG:5514 s rozlišením res (m) a složí mozaiku.
 * Vrací { data: Float32Array (NaN = bez dat), w, h, xmin, ymax, res, files } – řádky od severu, pixel = plocha.
 */
export async function loadDmr5g(bbox = dmr5gBBox(), res = 5, { offline = false } = {}) {
  if (!offline) await mkdir(DEM_DIR, { recursive: true });
  const { xmin, ymin, xmax, ymax } = bbox;
  const W = Math.round((xmax - xmin) / res), H = Math.round((ymax - ymin) / res);
  const data = new Float32Array(W * H).fill(NaN);
  const files = [];
  for (let ty = 0; ty < H; ty += DMR5G_TILE)
    for (let tx = 0; tx < W; tx += DMR5G_TILE) {
      const w = Math.min(DMR5G_TILE, W - tx), h = Math.min(DMR5G_TILE, H - ty);
      const tb = { xmin: xmin + tx * res, xmax: xmin + (tx + w) * res, ymax: ymax - ty * res, ymin: ymax - (ty + h) * res };
      const file = path.join(DEM_DIR, `dmr5g_5514_${tb.xmin}_${tb.ymin}_${tb.xmax}_${tb.ymax}_${res}m.tif`);
      if (offline && !existsSync(file)) throw new Error(`Chybí dlaždice ČÚZK DMR 5G: ${file}. Nejprve spusťte npm run data:dem pro odpovídající výřez.`);
      const fetched = !offline && await fetchDmr5gTile(file, tb, w, h); // sekvenčně
      files.push(file);
      const img = await (await fromFile(file)).getImage();
      if (img.getWidth() !== w || img.getHeight() !== h)
        throw new Error(`${path.basename(file)}: čekáno ${w}×${h}, přišlo ${img.getWidth()}×${img.getHeight()}`);
      const [ox, oy] = img.getOrigin();
      if (Math.abs(ox - tb.xmin) > res / 2 || Math.abs(oy - tb.ymax) > res / 2)
        throw new Error(`${path.basename(file)}: neočekávaný počátek ${ox}, ${oy}`);
      const [band] = await img.readRasters();
      const nd = img.getGDALNoData() ?? DMR5G_NODATA;
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const v = band[y * w + x];
          data[(ty + y) * W + tx + x] = v === nd || v <= -1000 || !Number.isFinite(v) ? NaN : v;
        }
      if (fetched) console.log(`  uloženo ${path.relative(ROOT, file)}`);
    }
  return { data, w: W, h: H, xmin, ymax, res, files };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const src = (process.argv.find((a) => a.startsWith('--source=')) || '--source=dmr5g').slice(9);
  (async () => {
    if (src === 'dmr5g' || src === 'all') {
      const d = await loadDmr5g();
      let nan = 0;
      for (const v of d.data) if (Number.isNaN(v)) nan++;
      console.log(`DMR 5G: ${d.w}×${d.h} px po ${d.res} m, bez dat ${nan} px`);
    }
    if (src === 'copernicus' || src === 'all') console.log(`Copernicus: ${await ensureDem()}`);
    if (['dmr5g', 'copernicus', 'all'].includes(src)) await writeManifestAfterFetch(ROOT);
  })().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
