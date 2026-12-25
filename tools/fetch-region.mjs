// Stáhne podklady pro low-detail okolí Prahy (REGION z lib/region.mjs) do data-raw/ (jednou, existující přeskočí):
//  • Copernicus GLO-30 DEM, dlaždice N49 a N50 E014 (model povrchu 30 m, AWS Open Data) → data-raw/dem/
//    © DLR e.V. 2010–2014 a © Airbus Defence and Space GmbH 2014–2018, program Copernicus (EU, ESA).
//  • ESA WorldCover 10 m 2021 v200 (krajinný pokryv), výřez z COG dlaždice N48E012 čtený přes HTTP range
//    → data-raw/region/worldcover.bin + .json. © ESA WorldCover project 2021, CC BY 4.0.
//  • OSM přes Overpass: hlavní silnice, železnice, řeky v okolí a prvky letiště (dráhy, pojezdové dráhy,
//    odbavovací plochy, budovy) → data-raw/region/osm-region.json (+ meta). ODbL 1.0.
//  • OSM přes Overpass: budovy v okolí mimo herní oblast (obrysy a výškové tagy, po 8 × 8 dílech)
//    → data-raw/region/osm-buildings.json (+ meta). ODbL 1.0.
// Overpass šetrně: max. 2 souběžné dotazy, pauzy, exponenciální backoff a střídání zrcadel.
// Použití: node tools/fetch-region.mjs [--only=dem|landcover|osm|buildings]
import { writeManifestAfterFetch } from './data-manifest.mjs';
import { completeResult, cachedResult, queryHash } from './lib/overpass.mjs';
import { mkdir, writeFile, stat } from 'node:fs/promises';
import { createWriteStream, existsSync } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromUrl } from 'geotiff';
import { REGION } from './lib/region.mjs';
import { BBOX } from './lib/proj.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RAW = path.join(ROOT, 'data-raw');
const ONLY = (process.argv.find((a) => a.startsWith('--only=')) ?? '').slice(7);
const UA = 'prague-life-dev/0.1';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- Copernicus DEM ----------
export const demFile = (lat) => path.join(RAW, 'dem', `Copernicus_DSM_COG_10_N${lat}_00_E014_00_DEM.tif`);
async function fetchDem() {
  await mkdir(path.join(RAW, 'dem'), { recursive: true });
  for (const lat of [49, 50]) {
    const file = demFile(lat);
    if (existsSync(file) && (await stat(file)).size > 1e6) continue;
    const name = path.basename(file, '.tif');
    const url = `https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`;
    console.log(`[dem] ${url}`);
    const res = await fetch(url, { headers: { 'User-Agent': UA } });
    if (!res.ok) throw new Error(`DEM HTTP ${res.status}`);
    await pipeline(Readable.fromWeb(res.body), createWriteStream(file));
  }
}

// ---------- ESA WorldCover ----------
const WC_URL = 'https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_N48E012_Map.tif';
export const WC_FILE = path.join(RAW, 'region', 'worldcover.bin');
async function fetchLandcover() {
  if (existsSync(WC_FILE)) return;
  await mkdir(path.dirname(WC_FILE), { recursive: true });
  console.log(`[landcover] ${WC_URL}`);
  const tiff = await fromUrl(WC_URL, { headers: { 'User-Agent': UA } });
  const img = await tiff.getImage();
  const [ox, oy] = img.getOrigin();
  const [rx, ry] = img.getResolution();
  const m = 0.01; // rezerva ve stupních
  const px0 = Math.floor((REGION.west - m - ox) / rx), px1 = Math.ceil((REGION.east + m - ox) / rx);
  const py0 = Math.floor((REGION.north + m - oy) / ry), py1 = Math.ceil((REGION.south - m - oy) / ry);
  const [data] = await img.readRasters({ window: [px0, py0, px1, py1] });
  await writeFile(WC_FILE, Buffer.from(data.buffer, data.byteOffset, data.byteLength));
  const meta = { source: 'ESA WorldCover 10m 2021 v200', url: WC_URL, width: px1 - px0, height: py1 - py0,
    lon0: ox + px0 * rx, lat0: oy + py0 * ry, dLon: rx, dLat: ry, fetched: new Date().toISOString(), license: 'CC BY 4.0' };
  await writeFile(WC_FILE.replace(/\.bin$/, '.json'), JSON.stringify(meta, null, 2));
  console.log(`[landcover] ${meta.width} × ${meta.height} px`);
}

// ---------- OSM (Overpass) ----------
const MIRRORS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
];
const penalty = new Map(MIRRORS.map((m, i) => [m, i * 0.1]));
const pick = () => [...penalty.entries()].sort((a, b) => a[1] - b[1])[0][0];
/** areál letiště (s rezervou) */
export const AIRPORT_BBOX = [50.075, 14.19, 50.13, 14.32];
/** cesta k mezipaměti Overpass odpovědi: stejný soubor pro stejný dotaz, jiný při změně dotazu */
export const cacheFile = (file, query) => file.replace(/\.json$/, `_${queryHash(query)}.json`);
const qLines = (b) => `[out:json][timeout:180];
(
  way["highway"~"^(motorway|trunk|primary|secondary|motorway_link|trunk_link)$"](${b});
  way["railway"="rail"]["service"!~"."](${b});
  way["waterway"="river"](${b});
);
out geom qt;`;
const qAirport = (b) => `[out:json][timeout:180];
(
  way["aeroway"](${b});
  relation["aeroway"](${b});
  node["aeroway"~"^(control_tower|gate|holding_position|windsock)$"](${b});
  way["building"](${b});
  relation["building"](${b});
);
out geom qt;`;

async function overpass(query, file, attempts = 10) {
  const cache = cacheFile(file, query);
  const cached = await cachedResult(cache);
  if (cached) return cached;
  for (let attempt = 0; attempt < attempts; attempt++) {
    const url = pick();
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 200_000);
      const res = await fetch(url, { method: 'POST', signal: ctrl.signal,
        headers: { 'User-Agent': UA, 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(query) });
      clearTimeout(t);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      const json = completeResult(JSON.parse(text));
      await writeFile(cache, text);
      penalty.set(url, Math.max(0, penalty.get(url) - 0.5));
      await sleep(1500);
      return json;
    } catch (e) {
      console.warn(`  [${url.split('/')[2]}] ${e.message}`);
      penalty.set(url, penalty.get(url) + (/HTTP 429|HTTP 504/.test(e.message) ? 1 : 3));
      await sleep(Math.min(60_000, 3000 * 2 ** Math.min(attempt, 8)) * (0.75 + Math.random() * 0.5));
    }
  }
  throw new Error('Overpass selhal: ' + cache);
}

async function fetchOsm() {
  const dir = path.join(RAW, 'region', 'osm');
  await mkdir(dir, { recursive: true });
  const G = 3;
  const jobs = [];
  const dLat = (REGION.north - REGION.south) / G, dLon = (REGION.east - REGION.west) / G;
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
    const b = [REGION.south + i * dLat, REGION.west + j * dLon, REGION.south + (i + 1) * dLat, REGION.west + (j + 1) * dLon].map((v) => v.toFixed(4)).join(',');
    jobs.push({ q: qLines(b), file: path.join(dir, `lines_${i}_${j}.json`) });
  }
  jobs.push({ q: qAirport(AIRPORT_BBOX.join(',')), file: path.join(dir, 'airport.json') });
  const merged = new Map();
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      const json = await overpass(j.q, j.file);
      for (const el of json.elements) merged.set(el.type + el.id, el);
      console.log(`[osm] ${path.basename(j.file)}: ${json.elements.length} el.`);
    }
  };
  await Promise.all([worker(), worker()]);
  const elements = [...merged.values()].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
  await writeFile(path.join(RAW, 'region', 'osm-region.json'), JSON.stringify({ elements }));
  await writeFile(path.join(RAW, 'region', 'osm-region-meta.json'), JSON.stringify({ region: REGION, airport: AIRPORT_BBOX,
    fetched: new Date().toISOString(), count: elements.length, source: 'OpenStreetMap via Overpass API, ODbL 1.0' }, null, 2));
  console.log(`[osm] celkem ${elements.length} elementů`);
}

// ---------- budovy okolí ----------
const qBuildings = (b) => `[out:json][timeout:300];
(
  way["building"]["building"!~"^(no|construction|ruins|roof|demolished|proposed)$"]["location"!="underground"](${b});
  relation["building"]["type"="multipolygon"](${b});
);
out geom qt;`;
async function fetchBuildings() {
  const dir = path.join(RAW, 'region', 'buildings');
  await mkdir(dir, { recursive: true });
  const G = 8;
  const dLat = (REGION.north - REGION.south) / G, dLon = (REGION.east - REGION.west) / G;
  const jobs = [];
  for (let i = 0; i < G; i++) for (let j = 0; j < G; j++) {
    const s = REGION.south + i * dLat, w = REGION.west + j * dLon, n = s + dLat, e = w + dLon;
    // díl celý uvnitř herní oblasti (tam má město vlastní budovy) se nestahuje
    if (s >= BBOX.south && n <= BBOX.north && w >= BBOX.west && e <= BBOX.east) continue;
    jobs.push({ q: qBuildings([s, w, n, e].map((v) => v.toFixed(4)).join(',')), file: path.join(dir, `b_${i}_${j}.json`) });
  }
  const merged = new Map();
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const j = jobs[next++];
      const json = await overpass(j.q, j.file, 40);
      for (const el of json.elements) {
        // jen potřebné: obrys (zaokrouhlený na 1e-6°) a tagy pro výšku a druh
        const tags = {};
        for (const k of ['building', 'building:levels', 'height', 'roof:shape', 'roof:levels', 'min_height', 'building:min_level', 'layer', 'aeroway', 'man_made'])
          if (el.tags?.[k] !== undefined) tags[k] = el.tags[k];
        const r6 = (v) => Math.round(v * 1e6) / 1e6;
        const geom = (g) => g?.map((q) => ({ lat: r6(q.lat), lon: r6(q.lon) }));
        if (el.type === 'way') merged.set('w' + el.id, { type: 'way', id: el.id, tags, geometry: geom(el.geometry) });
        else merged.set('r' + el.id, { type: 'relation', id: el.id, tags, members: (el.members ?? []).filter((m) => m.type === 'way' && m.geometry).map((m) => ({ type: 'way', role: m.role, geometry: geom(m.geometry) })) });
      }
      console.log(`[budovy] ${path.basename(j.file)}: ${json.elements.length} el.`);
    }
  };
  await Promise.all([worker(), worker()]);
  const elements = [...merged.values()].sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));
  await writeFile(path.join(RAW, 'region', 'osm-buildings.json'), JSON.stringify({ elements }));
  await writeFile(path.join(RAW, 'region', 'osm-buildings-meta.json'), JSON.stringify({ region: REGION, fetched: new Date().toISOString(),
    count: elements.length, source: 'OpenStreetMap via Overpass API, ODbL 1.0' }, null, 2));
  console.log(`[budovy] celkem ${elements.length} budov`);
}

if (!ONLY || ONLY === 'dem') await fetchDem();
if (!ONLY || ONLY === 'landcover') await fetchLandcover();
if (!ONLY || ONLY === 'osm') await fetchOsm();
if (!ONLY || ONLY === 'buildings') await fetchBuildings();

if (!ONLY || ['dem', 'landcover', 'osm', 'buildings'].includes(ONLY)) await writeManifestAfterFetch(ROOT);
