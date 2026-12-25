// OSM (data-raw/osm.json z Overpass `out geom`) → binární dlaždice světa v public/data/world/
// (formát: src/data/types.ts a src/data/worldCodec.mjs). Data jsou odvozená z OpenStreetMap,
// © OpenStreetMap contributors, ODbL 1.0. Běží offline a deterministicky (stejný vstup = stejné bajty).
// Použití: node tools/build-world.mjs [--osm=data-raw/osm.json] [--green=data-raw/osm-green.json] [--street=data-raw/osm-street.json] [--fuel=data-raw/osm-fuel.json]
//   [--addr=data-raw/osm-addr.json] [--parking=data-raw/osm-parizska-parking.json] [--surfaces=tools/data/ground-areas.json.gz] [--terrain=public/data/terrain.bin] [--out=public/data] [--bbox=S,W,N,E]
import { commercialTags } from '../src/data/placeNames.mjs';
import { tileName } from './lib/businessNames.mjs';
import { checkManifestForBuild } from './data-manifest.mjs';
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { fitPitch, groundPitch, pitchObstacles, PITCH_SNAPSHOT } from './lib/pitches.mjs';
import { FURN_KINDS } from '../src/data/worldCodec.mjs';
import { groundArea } from './lib/groundArea.mjs';
import { toLocal, BBOX as DEFAULT_BBOX, round1 } from './lib/proj.mjs';
import { ringArea, pointInRing, simplifyRing, geomToPts, polygonsOf } from './lib/outline.mjs';
import { raiseStackedParts, replaceOutlines, flattenSupports, centroid } from './lib/buildingParts.mjs';
import { PointGrid, Blocked, alongLine, rowKind, orchardTrees, hedgeProps, ROW_STEP, HEDGE_STEP } from './lib/green.mjs';
import { treeKind, KIND } from '../src/data/treeKinds.mjs';
import { placeFurniture, furnitureKind, osmDirection, SegIndex, placeShelter, shelterUnits, SHELTER_DEDUP, SHELTER_BENCH } from './lib/furniture.mjs';
import { isShelterHouse, outlineShelters } from './lib/shelterOutlines.mjs';
import { hasGarden, placeGarden, fillGarden, ACCESS_REACH, GARDEN_DEDUP, CAFE_TABLE } from './lib/cafes.mjs';
import { parkingSides, parkingSlots, parkingOrientation, taggedParkingBand, orientedParkingSlots, parkingBandAt, parkingFootprintHits, parkingAccessBlocked, hash01, ptKey, JUNCTION_GAP, CROSSING_GAP, TRAM_ON, TRAM_CLEAR, STOP_BEFORE, STOP_AFTER, OCCUPANCY } from './lib/parking.mjs';
import { parizskaParking, PARIZSKA_DATE } from './lib/parizskaParking.mjs';
import { PARIZSKA_CARRIAGE } from '../src/data/parizskaParking.mjs';
import { FUEL_SNAPSHOT } from './lib/fuelSnapshot.mjs';
import { layoutFuelStations, fuelSiteContains } from './lib/fuelLayout.mjs';
import { hotelStars } from './lib/hotelStars.mjs';
import { assignHouseNumbers } from './lib/houseNumbers.mjs';
import { checkedTile } from './lib/checkedTile.mjs';
import { BuildingEdges, CARRIAGE, clearanceAlong, crossingWidth, fitWidth, leastWidth, footways, mappedWalks, VERIFIED_WAYS } from './lib/roadFit.mjs';
import { lanesOf, onewayOf, sidewalks } from './lib/roadTags.mjs';
import { WAY } from '../src/data/roadCodec.mjs';
import { WORLD_SURFACES, WORLD_TERRAIN, worldPipelineHash } from './lib/pipelineHash.mjs';
import { TILE_SIZE, encodeBase, encodeLod, encodeOverview, tileFile, tileOf } from '../src/data/worldCodec.mjs';

const argv = process.argv.slice(2);
const arg = (name, def) => { const a = argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const OSM = arg('osm', 'data-raw/osm.json');
// stromořadí, živé ploty, záhony a keře (tools/fetch-osm-green.mjs), samostatný soubor vedle osm.json
const GREEN = arg('green', OSM.replace(/\.json$/, '-green.json'));
const KERBS = arg('kerbs', OSM.replace(/\.json$/, '-kerbs.json'));
// náměstí a pěší plochy z relací a mobiliář (tools/fetch-osm-street.mjs)
const STREET = arg('street', OSM.replace(/\.json$/, '-street.json'));
// Historické obrysy čerpacích stanic; bez souboru zůstává původní svět.
const FUEL = arg('fuel', path.join(path.dirname(OSM), 'osm-fuel.json'));
// Výslovný doplněk hřišť: --pitches=data-raw/osm-pitches.json.
const PITCHES = arg('pitches', null);
// Doplněk jen pro městský výřez; fixture nebo jiný výřez jej dostane pouze přes --surfaces.
const SURFACES = arg('surfaces', path.resolve(OSM) === path.resolve('data-raw/osm.json') ? WORLD_SURFACES : null);
// DMR stejný jako ve hře; načítá se jen při použití doložené kóty.
const terrainArg = arg('terrain');
const TERRAIN = terrainArg ?? WORLD_TERRAIN;
const PARKING = arg('parking', null);
const OUT = arg('out', 'public/data');
const bboxArg = arg('bbox');
const ADDR = arg('addr');
const BBOX = bboxArg ? (([south, west, north, east]) => ({ south, west, north, east }))(bboxArg.split(',').map(Number)) : DEFAULT_BBOX;

const MARGIN = 150;
const [minX0, maxZ0] = toLocal(BBOX.south, BBOX.west);
const [maxX0, minZ0] = toLocal(BBOX.north, BBOX.east);
const CLIP = { minX: minX0 - MARGIN, minZ: minZ0 - MARGIN, maxX: maxX0 + MARGIN, maxZ: maxZ0 + MARGIN };

await checkManifestForBuild('data-raw', [OSM, GREEN, STREET, existsSync(KERBS) ? KERBS : null, PARKING, PITCHES, ADDR,
  SURFACES && path.resolve(SURFACES) !== path.resolve('tools/data/ground-areas.json.gz') ? SURFACES : null]);

const raw = JSON.parse(await readFile(OSM, 'utf8'));
// deterministické pořadí nezávislé na pořadí stahování dlaždic
const byId = (a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id);
// Starší hlavní výřez má cesty hřišť, ale ne uzly stolů ani relace hřišť.
const pitchExtra = PITCHES ? JSON.parse(await readFile(PITCHES, 'utf8')) : null;
if (pitchExtra && (pitchExtra.snapshot !== PITCH_SNAPSHOT || !Array.isArray(pitchExtra.elements)))
  throw new Error('Doplněk hřišť musí obsahovat prvky ze snímku ' + PITCH_SNAPSHOT);
const pitchKey = (e) => e.type + ':' + e.id;
const supplement = new Map((pitchExtra?.elements ?? []).map((e) => [pitchKey(e), e]));
if (supplement.size) for (const e of raw.elements) supplement.delete(pitchKey(e));
const els = raw.elements.concat([...supplement.values()]).sort(byId);
const parkingSupplement = PARKING ? JSON.parse(await readFile(PARKING, 'utf8')) : null;
if (parkingSupplement && parkingSupplement.date !== PARIZSKA_DATE) throw new Error('Nesouhlasí datum snímku parkování.');
const mappedParking = parizskaParking(els, parkingSupplement?.elements ?? []);

// obrubníky na přechodech (osm-from-pbf.mjs --sets=kerbs), nepovinné
const kerbs = new Set(existsSync(KERBS) ? JSON.parse(await readFile(KERBS, 'utf8')).elements.map((e) => ptKey(...toLocal(e.lat, e.lon))) : []);
const kerbWidth = new Map(), kerbCount = new Map();
/** větší změnu šířky (m) musí potvrdit aspoň dva přechody téže cesty */
const KERB_JUMP = 3;

const green = existsSync(GREEN) ? JSON.parse(await readFile(GREEN, 'utf8')).elements.sort(byId) : [];
const street = existsSync(STREET) ? JSON.parse(await readFile(STREET, 'utf8')).elements.sort(byId) : [];
const metaFile = path.join(path.dirname(OSM), path.basename(OSM).replace(/\.json$/, '') + '-meta.json');
const meta = existsSync(metaFile) ? JSON.parse(await readFile(metaFile, 'utf8')) : {};
const fuel = existsSync(FUEL) ? JSON.parse(await readFile(FUEL, 'utf8')) : null;
if (fuel) {
  if (fuel.snapshot !== FUEL_SNAPSHOT) throw new Error(`${FUEL}: očekáván snímek ${FUEL_SNAPSHOT}`);
  const day = FUEL_SNAPSHOT.slice(0, 10);
  if (meta.fetched && !meta.fetched.startsWith(day + 'T')) {
    throw new Error(`${metaFile}: datum stažení hlavního výřezu neodpovídá snímku čerpacích stanic (${day})`);
  }
  if (!meta.fetched) console.warn(`[world] ${metaFile}: datum hlavního výřezu nelze ověřit, očekáván ${day}`);
}
console.log(`[world] ${els.length} OSM elementů, zeleň ${green.length}, ulice ${street.length}`);

// ---------- geometrie ----------
/** Sutherland–Hodgman ořez polygonu na obdélník CLIP. */
function clipPoly(p) {
  const edges = [
    (x, z) => x >= CLIP.minX, (x, z) => x <= CLIP.maxX, (x, z) => z >= CLIP.minZ, (x, z) => z <= CLIP.maxZ,
  ];
  const inter = [
    (ax, az, bx, bz) => { const t = (CLIP.minX - ax) / (bx - ax); return [CLIP.minX, az + t * (bz - az)]; },
    (ax, az, bx, bz) => { const t = (CLIP.maxX - ax) / (bx - ax); return [CLIP.maxX, az + t * (bz - az)]; },
    (ax, az, bx, bz) => { const t = (CLIP.minZ - az) / (bz - az); return [ax + t * (bx - ax), CLIP.minZ]; },
    (ax, az, bx, bz) => { const t = (CLIP.maxZ - az) / (bz - az); return [ax + t * (bx - ax), CLIP.maxZ]; },
  ];
  let pts = p;
  for (let e = 0; e < 4; e++) {
    const out = [];
    const n = pts.length;
    if (!n) break;
    for (let i = 0; i < n; i += 2) {
      const cx = pts[i], cz = pts[i + 1];
      const px = pts[(i - 2 + n) % n], pz = pts[(i - 1 + n) % n];
      const cin = edges[e](cx, cz), pin = edges[e](px, pz);
      if (cin) {
        if (!pin) out.push(...inter[e](px, pz, cx, cz));
        out.push(cx, cz);
      } else if (pin) out.push(...inter[e](px, pz, cx, cz));
    }
    pts = out;
  }
  return pts;
}

const bboxOf = (p) => {
  let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
  for (let i = 0; i < p.length; i += 2) { a = Math.min(a, p[i]); b = Math.min(b, p[i + 1]); c = Math.max(c, p[i]); d = Math.max(d, p[i + 1]); }
  return [a, b, c, d];
};
const intersectsClip = (p) => { const [a, b, c, d] = bboxOf(p); return c >= CLIP.minX && a <= CLIP.maxX && d >= CLIP.minZ && b <= CLIP.maxZ; };
const insideClip = (x, z) => x >= CLIP.minX && x <= CLIP.maxX && z >= CLIP.minZ && z <= CLIP.maxZ;

const roundArr = (p) => p.map(round1);

function finishPoly(outer, holes) {
  if (!intersectsClip(outer)) return null;
  let o = clipPoly(outer);
  if (o.length < 6) return null;
  o = simplifyRing(roundArr(o));
  if (Math.abs(ringArea(o)) < 1) return null;
  const hs = holes
    .filter(intersectsClip)
    .map((h) => simplifyRing(roundArr(clipPoly(h))))
    .filter((h) => h.length >= 6 && Math.abs(ringArea(h)) > 1);
  return { p: o, holes: hs.length ? hs : undefined };
}

// ---------- výšky budov ----------
const parseLen = (v) => {
  if (v == null) return undefined;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  if (!m) return undefined;
  let n = parseFloat(m[0]);
  if (/ft|'/.test(v)) n *= 0.3048;
  return Number.isFinite(n) ? n : undefined;
};
const hash = (n) => { let x = n | 0; x = ((x >>> 16) ^ x) * 0x45d9f3b; x = ((x >>> 16) ^ x) * 0x45d9f3b; return (((x >>> 16) ^ x) >>> 0) / 4294967295; };

const TYPE_H = {
  house: [8, 11], detached: [7, 10], garage: [3, 3.5], garages: [3, 3.5], shed: [2.5, 3.5], roof: [4, 6], kiosk: [3, 3.5],
  church: [18, 26], cathedral: [30, 40], chapel: [8, 12], industrial: [8, 14], warehouse: [8, 12], hut: [3, 4], toilets: [3, 3.5],
  apartments: [15, 22], residential: [15, 21], office: [18, 26], commercial: [14, 22], retail: [10, 16], hotel: [16, 24],
  school: [12, 18], university: [15, 22], hospital: [15, 22], public: [14, 20], civic: [14, 20], government: [16, 22],
  train_station: [12, 18], transportation: [6, 10], service: [4, 6], greenhouse: [4, 6], construction: [10, 18], ruins: [4, 8],
};
// Veřejné psí výběhy a bodové cíle z OSM (Overpass 18. 12. 2026, viz docs/FAUNA.md);
// v osm-street.json nejsou, takže se čtou z verzovaného souboru a jsou součástí otisku pipeline.
let dogFile;
try {
  dogFile = JSON.parse(await readFile(new URL('./data/dog-places.json', import.meta.url), 'utf8'));
} catch (error) {
  throw new Error(`Chybí nebo je poškozený tools/data/dog-places.json: ${error instanceof Error ? error.message : String(error)}`);
}
const dogPlaces = dogFile?.dogPlaces;
if (!dogPlaces || !Array.isArray(dogPlaces.parks) || !dogPlaces.parks.length
    || !dogPlaces.parks.every((area) => Array.isArray(area?.p) && area.p.length >= 6)
    || !Array.isArray(dogPlaces.parkNodes) || !dogPlaces.parkNodes.every((p) => Array.isArray(p) && p.length === 2)
    || !Array.isArray(dogPlaces.bags) || !dogPlaces.bags.every((p) => Array.isArray(p) && p.length === 2)) {
  throw new Error('tools/data/dog-places.json je prázdný nebo nemá platné dogPlaces (parks, parkNodes, bags).');
}
// Kóty střech z IPR sem nepatří (jiná licence): jsou v building-heights.json a použije je až hra (#1419).
function buildingHeight(tags, id, area) {
  const h = parseLen(tags.height);
  if (h && h > 1) return h;
  // Počítáme jen z tagů tohoto obrysu: části nesmějí dodat počet pater ani výšku zbytku obrysu.
  const lv = parseFloat(tags['building:levels']);
  const rl = parseFloat(tags['roof:levels']) || 0;
  if (lv > 0) return lv * 3.3 + rl * 2.5 + 1;
  const t = tags.building || tags['building:part'] || 'yes';
  const r = TYPE_H[t];
  const u = hash(id);
  if (r) return r[0] + (r[1] - r[0]) * u;
  if (area < 25) return 3 + u;
  if (area < 80) return 6 + 4 * u;
  return 15 + 7 * u; // typický činžovní dům v centru: 4–6 pater
}

/**
 * Hradební zeď (src/world/cityWalls.ts): barrier=city_wall na obrysu budovy, bez počtu pater (dům na hradbě zůstává domem).
 * 1132256493 je úsek téže hradby u bašty sv. Alžběty bez značky. Hladová zeď: opuka, původně 4–4,5 m (OSM má height=10);
 * barokní hradby: cihelný líc, asi 6,5 m a poprseň (docs/VISUALS.md).
 */
const UNTAGGED_WALLS = new Set([1132256493]);
const isWall = (t, id) => (t.barrier === 'city_wall' && !t['building:levels']) || UNTAGGED_WALLS.has(id);
const wallProps = (t) => (t.name === 'Hladová zeď' ? { h: 4.5, c: '#b9ab8c' } : { h: parseLen(t.height) || 7, c: t['building:colour'] ?? '#a67a62' });

// ---------- klasifikace ----------
/** silnice, u kterých se stojí podél (parkovací tagy, u obytných i pravidlo bez tagů) */
const PARK_ROADS = new Set(['primary', 'secondary', 'tertiary', 'unclassified', 'residential', 'living_street', 'service']);
/** strany s parkováním po cestách (tools/lib/parking.mjs) */
const parkInfo = new Map();
/** značky OSM k záznamu silnice */
const roadTags = new Map();
const ROAD_W = {
  motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 8, unclassified: 6, residential: 6.5,
  living_street: 5.5, service: 4, pedestrian: 6, footway: 2.5, path: 2.2, cycleway: 2.5, steps: 2.5, track: 3,
  motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6, tertiary_link: 6, bridleway: 2, corridor: 2, busway: 7,
};
const AREA_OF = (t) => {
  if (t.natural === 'water' || t.waterway === 'riverbank') return 'water';
  if (t.leisure === 'park' || t.leisure === 'garden') return 'park';
  const surface = groundArea(t);
  if (surface) return surface;
  if (t.leisure === 'playground') return 'playground';
  if (t.landuse === 'forest' || t.natural === 'wood') return 'forest';
  if (t.natural === 'scrub' || t.natural === 'shrubbery') return 'scrub';
  if (t.landuse === 'flowerbed') return 'flowerbed';
  if (t.landuse === 'vineyard') return 'vineyard';
  if (t.landuse === 'orchard') return 'orchard';
  if (['grass', 'meadow', 'recreation_ground'].includes(t.landuse) || t.natural === 'grassland') return 'grass';
  if ((t.highway === 'pedestrian' && t.area === 'yes') || t.place === 'square') return 'square';
  return null;
};
/**
 * Sady vedené v OSM jen jako park: Seminářská zahrada na Petříně (asi 2 100 ovocných stromů,
 * https://prague.eu/cs/objevujte/seminarska-zahrada/).
 */
const ORCHARD_PARKS = new Set([14239612]);
/** Václavské náměstí: stromořadí nemají v OSM druh, rostou tu lípy (docs/VISUALS.md) */
const LIME_ROWS = new Set([265636841, 288784981, 288785050, 288785051, 288785108, 288785187, 349471599, 1121400820, 1144966059, 1559944552]);
const poiRecord = (id, x, z, k, tags, name, osmType) => {
  const record = { id, x: round1(x), z: round1(z), k, name, ...(osmType && { osmType }) };
  const rating = hotelStars(tags);
  if (rating !== undefined) record.hotelStars = rating;
  return record;
};
function poiKind(t) {
  if (t.amenity) {
    const a = t.amenity;
    if (a === 'place_of_worship') return 'church';
    return a;
  }
  if (t.shop) return t.shop === 'mall' || t.shop === 'department_store' ? 'mall' : 'shop';
  if (t.tourism) {
    if (['museum', 'gallery'].includes(t.tourism)) return 'museum';
    if (['attraction', 'viewpoint', 'artwork', 'zoo', 'theme_park', 'information', 'hotel', 'hostel'].includes(t.tourism)) return t.tourism;
    return null;
  }
  if (t.historic) return ['monument', 'memorial', 'castle', 'church', 'tower', 'city_gate'].includes(t.historic) ? 'historic' : null;
  return null;
}

// Zachovej výběr POI i bez jména. Rozhodnutí, zda jméno vypsat, patří do tileName.
const EXPORT_UNNAMED = new Set(['shop', 'mall', 'restaurant', 'pub', 'bar', 'cafe', 'fast_food', 'fuel',
  'bank', 'pharmacy', 'hotel', 'hostel', 'cinema', 'bicycle_rental', 'taxi', 'viewpoint']);

// ---------- průchod ----------
const commercialParts = new WeakSet();
const buildings = [], parts = [], roads = [], rails = [], areas = [], pois = [], trees = [], treeInfo = [], hedges = [], orchards = [], subwayEntrances = [];
/** podniky se zahrádkou (outdoor_seating=yes): [x, z, …] */
const cafes = [];
const addTree = (x, z, kind, h = 0) => { trees.push(round1(x), round1(z)); treeInfo.push(kind, h); };

const mappedSurfaces = new Set();
const tableTennis = [];
function addArea(el, t, k) {
  if (!k) return;
  for (const poly of polygonsOf(el)) {
    const f = finishPoly(poly.outer, poly.holes);
    if (!f) continue;
    const rec = { id: el.id, k, p: f.p, holes: f.holes, name: tileName(t, undefined, true) };
    if (!rec.holes) delete rec.holes;
    if (!rec.name) delete rec.name;
    if (groundArea(t)) mappedSurfaces.add(el.type + el.id);
    if (t.landuse === 'industrial' || t.amenity === 'parking') delete rec.name;
    if (PITCHES && k.startsWith('pitch')) {
      const pitch = fitPitch(t, poly.outer, poly.holes);
      if (pitch && insideClip(pitch.x, pitch.z)) {
        if (pitch.sport === 'table_tennis') tableTennis.push([pitch.x, pitch.z, pitch.h]);
        else rec.pitch = pitch;
      }
    }
    areas.push(rec);
    if (k === 'orchard') orchards.push({ ...rec, tags: t });
  }
}

// přístřešky zastávek zakreslené v OSM i jako budova: místo domu dostanou model v mobiliáři
const shelterOutlines = new Set(street.filter((el) => el.type === 'way' && FURN_KINDS[furnitureKind(el.tags)] === 'shelter').map((el) => el.id));
const shelterHouses = new Set();
for (const el of els) {
  const t = el.tags || {};
  if (el.type === 'node') {
    const [x, z] = toLocal(el.lat, el.lon);
    if (!insideClip(x, z)) continue;
    if (PITCHES && groundPitch(t) && t.sport === 'table_tennis') {
      tableTennis.push([x, z, osmDirection(t.direction) ?? 0]);
    }
    if (hasGarden(t)) cafes.push(x, z);
    if (t.natural === 'tree') { addTree(x, z, treeKind(t), parseLen(t.height) ?? 0); continue; }
    if (t.railway === 'subway_entrance') { subwayEntrances.push({ x: round1(x), z: round1(z), name: t.name }); continue; }
    const k = poiKind(t);
    if (k && (EXPORT_UNNAMED.has(k) || t.name)) pois.push(poiRecord(el.id, x, z, k, t, tileName(t, k)));
    continue;
  }
  let isBuilding = t.building && t.building !== 'no';
  if (isBuilding && el.type === 'way' && isShelterHouse(el.id, t.building, shelterOutlines)) { isBuilding = false; shelterHouses.add(el.id); }
  const isPart = t['building:part'] && t['building:part'] !== 'no';
  if ((isBuilding || isPart) && t.location !== 'underground' && t.tunnel !== 'yes') {
    for (const poly of polygonsOf(el)) {
      const f = finishPoly(poly.outer, poly.holes);
      if (!f) continue;
      const area = Math.abs(ringArea(f.p));
      const rec = {
        id: el.id, p: f.p, holes: f.holes,
        ...(fuel && { osmType: el.type }),
        h: round1(buildingHeight(t, el.id, area)),
        minH: parseLen(t.min_height) || (parseFloat(t['building:min_level']) > 0 ? parseFloat(t['building:min_level']) * 3.3 : undefined),
        c: t['building:colour'], rc: t['roof:colour'], rm: t['roof:material'], built: t.start_date, roof: t['roof:shape'], name: tileName(t),
        t: t.building || t['building:part'],
      };
      if (isWall(t, el.id)) Object.assign(rec, wallProps(t), { t: 'city_wall' });
      if (rec.minH) rec.minH = round1(rec.minH);
      for (const k of Object.keys(rec)) if (rec[k] === undefined) delete rec[k];
      if (isPart && !isBuilding) {
        if (commercialTags(t)) commercialParts.add(rec);
        parts.push(rec);
      } else buildings.push(rec);
    }
    continue;
  }
  if (el.type === 'way' && t.highway && el.geometry && t.area !== 'yes') {
    const p = geomToPts(el.geometry);
    if (!intersectsClip(p)) continue;
    let w = ROAD_W[t.highway];
    if (!w) continue;
    const lanes = parseFloat(t.lanes);
    if (lanes > 0 && ROAD_W[t.highway] >= 6) w = Math.max(w, lanes * 3.2 + 1);
    const wt = parseLen(t.width);
    if (wt && wt > 1 && wt < 40) w = wt;
    const rec = { id: el.id, p: roundArr(p), w, t: t.highway, name: t.name };
    if (t.bridge && t.bridge !== 'no') rec.bridge = 1;
    if (t.tunnel === 'building_passage') rec.bp = 1; // průchod budovou: povrchová cesta, v kolizích se vyřízne
    else if (t.tunnel && t.tunnel !== 'no') rec.tunnel = 1;
    if (t.covered === 'arcade' || t.covered === 'yes') rec.bp = 1;
    // podloubí: v OSM `covered=arcade`/`colonnade`, jižní strana Staroměstského náměstí jen `tunnel=building_passage`
    // s poznámkou „podloubí“
    if (t.covered === 'arcade' || t.covered === 'colonnade' || /podloub/i.test(t['note:cs'] ?? t.note ?? '')) rec.bp = rec.arc = 1;
    if (t.layer) rec.layer = parseInt(t.layer, 10) || 0;
    if (t.indoor === 'yes' || (rec.layer ?? 0) < 0) rec.tunnel = 1;
    // kandidát na bránu (níže): podchod pro pěší v úrovni ulice nebo těsně pod ní, ne vnitřní chodba
    if (rec.tunnel && t.indoor !== 'yes' && (rec.layer ?? 0) >= -1) rec.gate = 1;
    if (t.railway === 'tram' || t.embedded_rails === 'tram') rec.tram = 1;
    for (const k of Object.keys(rec)) if (rec[k] === undefined) delete rec[k];
    if (PARK_ROADS.has(t.highway) && !rec.bridge && !rec.tunnel && !rec.bp) {
      const ps = parkingSides(t, t.highway);
      if (ps.left || ps.right) parkInfo.set(rec, { ...ps, tags: t });
      // V těchto dvou jednosměrkách se stará typová šířka 6,5 m rozlévala i do parkovacího pásu.
      const mapped = mappedParking.get(el.id);
      if (!wt && t.oneway === 'yes' && t.sidewalk === 'separate' && t['parking:both'] === 'separate'
          && t['parking:left'] === undefined && t['parking:right'] === undefined
          && mapped?.some(b => b.side === 1) && mapped.some(b => b.side === -1)) {
        rec.w = PARIZSKA_CARRIAGE;
      }
    }
    roads.push(rec);
    roadTags.set(rec, t);
    // pěší zóny mohou být i plochou
  }
  if (el.type === 'way' && t.railway && el.geometry) {
    const p = geomToPts(el.geometry);
    if (!intersectsClip(p)) continue;
    const rec = { id: el.id, p: roundArr(p), t: t.railway };
    if (t.bridge && t.bridge !== 'no') rec.bridge = 1;
    if (t.tunnel && t.tunnel !== 'no') rec.tunnel = 1;
    rails.push(rec);
    continue;
  }
  if (el.type === 'way' && t.aerialway && el.geometry) {
    rails.push({ id: el.id, p: roundArr(geomToPts(el.geometry)), t: 'aerialway' });
    continue;
  }
  addArea(el, t, ORCHARD_PARKS.has(el.id) ? 'orchard' : AREA_OF(t));
  // turistické cíle zadané jako plocha → POI v těžišti
  if (el.type === 'way' && el.geometry && (t.tourism || t.historic) && t.name) {
    const kk = poiKind(t);
    if (kk) {
      const p = geomToPts(el.geometry);
      let cx = 0, cz = 0;
      for (let i = 0; i < p.length; i += 2) { cx += p[i]; cz += p[i + 1]; }
      cx /= p.length / 2; cz /= p.length / 2;
      if (insideClip(cx, cz)) pois.push(poiRecord(el.id, cx, cz, kk, t, tileName(t, kk), el.type));
    }
  }
}

// Chybějící obrysy (Geofabrik): stejné oříznutí a zjednodušení jako v hlavním výřezu.
if (SURFACES) {
  const ring = (coords) => coords.slice(0, -1).flatMap(([lon, lat]) => toLocal(lat, lon));
  for (const { id, type, k, polygons } of JSON.parse(gunzipSync(await readFile(SURFACES))).entries) {
    if (mappedSurfaces.has(type + id)) continue;
    for (const [outer, ...holes] of polygons) {
      const f = finishPoly(ring(outer), holes.map(ring));
      if (f) areas.push({ id, k, ...f });
    }
  }
}

// Budovy s building:part: obrys nahradíme částmi (OSM Simple 3D Buildings, opravy mapovacích chyb v lib/buildingParts).
// Mřížka 100 m kvůli rychlosti.
const raisedParts = raiseStackedParts(parts);
const partCentroids = parts.map((pt) => centroid(pt.p));
const PG = 100;
const partGrid = new Map();
parts.forEach((pt, i) => {
  const k = `${Math.floor(partCentroids[i][0] / PG)},${Math.floor(partCentroids[i][1] / PG)}`;
  (partGrid.get(k) ?? partGrid.set(k, []).get(k)).push(i);
});
const partsIn = (b) => {
  const [a, bb, c, d] = bboxOf(b.p);
  const out = [];
  for (let gz = Math.floor(bb / PG); gz <= Math.floor(d / PG); gz++)
    for (let gx = Math.floor(a / PG); gx <= Math.floor(c / PG); gx++)
      for (const i of partGrid.get(`${gx},${gz}`) ?? []) {
        const [px, pz] = partCentroids[i];
        if (px < a || px > c || pz < bb || pz > d) continue;
        if (parts[i].id !== b.id && pointInRing(px, pz, b.p)) out.push(i);
      }
  return out.sort((x, y) => x - y);
};
// části podle obalových obdélníků (zbytek obrysu odečítá i části, které do něj jen zasahují)
const partBoxes = parts.map((pt) => bboxOf(pt.p));
const partBoxGrid = new Map();
partBoxes.forEach(([a, b, c, d], i) => {
  for (let gz = Math.floor(b / PG); gz <= Math.floor(d / PG); gz++)
    for (let gx = Math.floor(a / PG); gx <= Math.floor(c / PG); gx++) (partBoxGrid.get(`${gx},${gz}`) ?? partBoxGrid.set(`${gx},${gz}`, []).get(`${gx},${gz}`)).push(i);
});
const partsNear = (b) => {
  const [a, bb, c, d] = bboxOf(b.p);
  const out = new Set();
  for (let gz = Math.floor(bb / PG); gz <= Math.floor(d / PG); gz++)
    for (let gx = Math.floor(a / PG); gx <= Math.floor(c / PG); gx++)
      for (const i of partBoxGrid.get(`${gx},${gz}`) ?? []) {
        const [pa, pb, pc, pd] = partBoxes[i];
        if (pc > a && pa < c && pd > bb && pb < d && parts[i].id !== b.id) out.add(i);
      }
  return [...out].sort((x, y) => x - y);
};
const { buildings: finalBuildings, replaced, kept: outlinesKept, partial: outlinesPartial, gates } = replaceOutlines(buildings, parts, partsIn, partsNear);
// Nahrazení obrysů může části bez jména přiřadit jméno obrysu.
for (const part of parts) if (commercialParts.has(part)) delete part.name;
finalBuildings.push(...parts);
// výchozí šířka podle třídy silnice se v úzké ulici rozlévala do domů a u jednosměrky vedle tramvaje přes ostrůvek
{
  const walls = new BuildingEdges(finalBuildings), tracks = new BuildingEdges([]);
  for (const r of rails) if (r.t === 'tram' && !r.bridge && !r.tunnel) tracks.addLine(r.p);
  const paths = footways([...roadTags].map(([r, t]) => ({ p: r.p, t })));
  // šířka podle přechodů od obrubníku k obrubníku (nejužší z nich); místo typové, ne místo zapsané v OSM
  if (kerbs.size) {
    const byNode = new Map();
    for (const [r] of roadTags) if (CARRIAGE.has(r.t) && !r.bridge && !r.tunnel && !r.bp)
      for (let i = 0; i < r.p.length; i += 2) { const k = ptKey(r.p[i], r.p[i + 1]), l = byNode.get(k); if (l) l.add(r); else byNode.set(k, new Set([r])); }
    for (const [c, t] of roadTags) {
      if (t.footway !== 'crossing' && t.cycleway !== 'crossing' && t.path !== 'crossing') continue;
      if (!kerbs.has(ptKey(c.p[0], c.p[1])) || !kerbs.has(ptKey(c.p.at(-2), c.p.at(-1)))) continue;
      const crossed = new Set();
      for (let i = 0; i < c.p.length; i += 2) for (const r of byNode.get(ptKey(c.p[i], c.p[i + 1])) ?? []) crossed.add(r);
      // dvě silnice s přechodem mezi obrubníky = dělená ulice nebo ústí křižovatky
      if (crossed.size !== 1) continue;
      const [r] = crossed, w = crossingWidth(c.p, r.p);
      if (!w) continue;
      kerbCount.set(r, (kerbCount.get(r) ?? 0) + 1);
      kerbWidth.set(r, Math.min(w, kerbWidth.get(r) ?? Infinity));
    }
    let wider = 0, narrower = 0, single = 0;
    for (const [r, w] of kerbWidth) {
      const t = roadTags.get(r);
      // u parkování podél ulice stojí auta za krajem jízdního pásu; přeměřila by se i s nimi
      if (parkInfo.has(r) || parseLen(t.width) || VERIFIED_WAYS.has(r.id) || w < leastWidth(lanesOf(t, r.t, !!onewayOf(t, r.t)), !!onewayOf(t, r.t), r.t)) continue;
      // vjezd na účelovou cestu se u chodníku rozšiřuje a jediný přechod může být v ústí nebo u vysazeného chodníku
      if (r.t === 'service') continue;
      if (Math.abs(w - r.w) > KERB_JUMP && kerbCount.get(r) < 2) { single++; continue; }
      if (w > r.w + 0.3) wider++; else if (w < r.w - 0.3) narrower++;
      r.w = w;
    }
    console.log(`[world] šířka vozovky podle obrubníků u přechodů: rozšířeno ${wider}, zúženo ${narrower} cest, nedoložený velký rozdíl ${single}`);
  }
  for (const [r, t] of roadTags) {
    if (r.bridge || r.tunnel || r.bp || !CARRIAGE.has(r.t) || VERIFIED_WAYS.has(r.id)) continue;
    const oneway = !!onewayOf(t, r.t), walk = sidewalks(t, r.t), mapped = mappedWalks(r.p, r.w, paths);
    r.w = fitWidth({ w: r.w, cls: r.t, lanes: lanesOf(t, r.t, oneway), oneway, mapped,
      walkL: walk & WAY.SIDEWALK_L && mapped.left === undefined, walkR: walk & WAY.SIDEWALK_R && mapped.right === undefined,
      clear: clearanceAlong(r.p, walls), tracks: clearanceAlong(r.p, tracks) });
  }
}
const flatSupports = flattenSupports(finalBuildings);

// krátký podchod pro pěší skrz budovu (brána v hradbě: pěšina pod Hladovou zdí je v OSM tunnel=yes, layer=-1, ne
// building_passage) = průchod na povrchu: v kolizích se stěna vyřízne. Delší, hlubší (metro) a vnitřní zůstávají.
const PED = new Set(['footway', 'path', 'steps', 'pedestrian']);
const segX = (ax, az, bx, bz, cx, cz, dx, dz) => {
  const d1 = (bx - ax) * (cz - az) - (bz - az) * (cx - ax), d2 = (bx - ax) * (dz - az) - (bz - az) * (dx - ax);
  const d3 = (dx - cx) * (az - cz) - (dz - cz) * (ax - cx), d4 = (dx - cx) * (bz - cz) - (dz - cz) * (bx - cx);
  return d1 * d2 < 0 && d3 * d4 < 0;
};
const lineLen = (q) => { let l = 0; for (let i = 2; i < q.length; i += 2) l += Math.hypot(q[i] - q[i - 2], q[i + 1] - q[i - 1]); return l; };
const crossesBuilding = (q) => {
  const [qa, qb, qc, qd] = bboxOf(q);
  return finalBuildings.some((bd) => {
    const [a, bb, c, d] = bboxOf(bd.p);
    if (c < qa || a > qc || d < qb || bb > qd) return false;
    const n = bd.p.length / 2;
    for (let i = 0; i + 3 < q.length; i += 2) for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      if (segX(q[i], q[i + 1], q[i + 2], q[i + 3], bd.p[j * 2], bd.p[j * 2 + 1], bd.p[k * 2], bd.p[k * 2 + 1])) return true;
    }
    return false;
  });
};
let gatePassages = 0;
for (const r of roads) {
  const gate = r.gate;
  delete r.gate;
  if (!gate || !PED.has(r.t) || lineLen(r.p) > 25 || !crossesBuilding(r.p)) continue;
  delete r.tunnel;
  r.bp = 1;
  gatePassages++;
}
// povrchová pěšina zmapovaná přes oba líce hradební zdi: ve zdi je otvor, i když cesta nemá značku průchodu
const cityWalls = finalBuildings.filter((b) => b.t === 'city_wall');
for (const r of roads) {
  if (r.bp || r.tunnel || r.bridge || !PED.has(r.t)) continue;
  for (const b of cityWalls) {
    let hits = 0;
    for (let i = 0; i + 3 < r.p.length; i += 2) for (let j = 0; j < b.p.length; j += 2) {
      const k = (j + 2) % b.p.length;
      if (segX(r.p[i], r.p[i + 1], r.p[i + 2], r.p[i + 3], b.p[j], b.p[j + 1], b.p[k], b.p[k + 1])) hits++;
    }
    if (hits >= 2) { r.bp = 1; gatePassages++; break; }
  }
}

// Identita prvku OSM (uzel a cesta mají oddělené řady id); poloha ani anonymizované jméno nejsou identita.
const seen = new Set();
const poiKey = (p) => JSON.stringify([p.osmType ?? 'node', p.id, p.k]);
const finalPois = pois.filter((p) => {
  const key = poiKey(p);
  if (seen.has(key)) return false;
  seen.add(key);
  return true;
});

// ---------- rozdělení do dlaždic ----------
const T = TILE_SIZE;
const tiles = new Map();
const tileAt = (tx, tz) => {
  const k = `${tx},${tz}`;
  let t = tiles.get(k);
  if (!t) { t = { tx, tz, buildings: [], roads: [], rails: [], areas: [], pois: [], trees: [], treeInfo: [], hedges: [], furn: [], cars: [] }; tiles.set(k, t); }
  return t;
};
const inTileRange = (x, z) => insideClip(x, z);

// Sloučíme adresní tagy podle OSM ID (uzly již mohou být mezi POI ve vstupu světa).
let houseNumbers, entryNodes = els;
if (ADDR) {
  const adr = JSON.parse(await readFile(ADDR, 'utf8'));
  if (adr.snapshot !== '2026-12-01T00:00:00Z') throw new Error('Doplněk adres není ze snímku 1. 12. 2026.');
  const addressInput = els.filter(e => e.type !== 'node');
  const rawNodes = new Map(els.filter(e => e.type === 'node').map(e => [e.id, e]));
  for (const e of adr.elements) {
    const orig = rawNodes.get(e.id);
    rawNodes.set(e.id, orig ? { ...e, tags: { ...orig.tags, ...e.tags } } : e);
  }
  entryNodes = [...rawNodes.values()];
  houseNumbers = assignHouseNumbers(addressInput.concat(entryNodes), finalBuildings, roads, insideClip);
}
for (const b of finalBuildings) {
  const [cx, cz] = centroid(b.p);
  const [tx, tz] = tileOf(cx, cz);
  tileAt(tx, tz).buildings.push(b);
}
for (const p of finalPois) { const [tx, tz] = tileOf(p.x, p.z); tileAt(tx, tz).pois.push(p); }

// ---------- stromořadí, sady, keře a živé ploty ----------
const single = trees.length / 2;
{
  const taken = new PointGrid(), blocked = new Blocked(), wood = new Blocked();
  for (let i = 0; i < trees.length; i += 2) taken.add(trees[i], trees[i + 1]);
  // OSM vede linii řady přesně, vozovka a budova v ní znamenají přerušení (křižovatka, průjezd)
  for (const r of roads) if (!r.tunnel && !r.bridge) blocked.addLine(r.p, ROAD_W[r.t] >= 4 ? r.w / 2 + 0.3 : 0.6);
  for (const b of finalBuildings) if (!b.minH) blocked.addPoly(b.p);
  for (const a of areas) if (a.k === 'forest') wood.addPoly(a.p);
  for (const el of green) {
    const t = el.tags ?? {};
    if (el.type === 'node') {
      const [x, z] = toLocal(el.lat, el.lon);
      if (t.natural === 'shrub' && insideClip(x, z)) addTree(x, z, KIND.ker, parseLen(t.height) ?? 0);
      continue;
    }
    if (t.natural === 'shrubbery' || t.landuse === 'flowerbed') { addArea(el, t, AREA_OF(t)); continue; }
    if (!el.geometry) continue;
    const p = geomToPts(el.geometry);
    if (p.length < 4 || !intersectsClip(p)) continue;
    const kind = treeKind(t), height = parseLen(t.height) ?? 0;
    if (t.natural === 'tree_row') {
      const k = LIME_ROWS.has(el.id) ? KIND.lipa : rowKind(kind, el.id), pts = alongLine(p, ROW_STEP);
      for (let i = 0; i < pts.length; i += 2) {
        const x = pts[i], z = pts[i + 1];
        if (!insideClip(x, z) || taken.near(x, z, 4.5) || blocked.hit(x, z)) continue;
        addTree(x, z, k, height);
        taken.add(x, z);
      }
    } else if (t.barrier === 'hedge') {
      const h = hedgeProps(t, kind, height), pts = alongLine(p, HEDGE_STEP).map(round1);
      for (let i = 0; i + 3 < pts.length; i += 2) {
        const x = (pts[i] + pts[i + 2]) / 2, z = (pts[i + 1] + pts[i + 3]) / 2;
        if (insideClip(x, z) && !blocked.hit(x, z)) hedges.push([pts[i], pts[i + 1], pts[i + 2], pts[i + 3], h.h, h.kind]);
      }
    }
  }
  const free = (x, z) => !taken.near(x, z, 4) && !blocked.hit(x, z) && !wood.hit(x, z);
  for (const o of orchards) {
    const pts = orchardTrees(o.p, o.holes, o.tags, o.id, free);
    for (let i = 0; i < pts.length; i += 3) { addTree(pts[i], pts[i + 1], pts[i + 2]); taken.add(pts[i], pts[i + 1]); }
  }
}
// ---------- náměstí z relací (osm-street.json) ----------
// Pěší plocha (highway=pedestrian, area:highway=pedestrian) je dlažba jako náměstí z cest v osm.json. Hranice náměstí
// (place=square) zahrnuje i vozovky a parky (Karlovo, Václavské): druh `plaza` slouží jen chodcům a zvukům okolí,
// zem, lampy, stánky ani výsadbu nemění.
for (const el of street) {
  if (el.type === 'node') continue;
  const t = el.tags ?? {};
  const pedestrian = t.highway === 'pedestrian' || t['area:highway'] === 'pedestrian';
  addArea(el, t, pedestrian ? 'square' : t.place === 'square' ? 'plaza' : null);
}
// ---------- mobiliář (osm-street.json) ----------
// Lavičky, koše, sloupky, stojany na kola, pítka, reklamní sloupy, piknikové stoly a kontejnery na tříděný odpad;
// ne uvnitř budov a na mostech, z vozovky na její okraj, natočené k nejbližší cestě (tools/lib/furniture.mjs).
let furnCount = 0, shelterCount = 0, gardenCount = 0, tableCount = 0;
const pitchBlocked = PITCHES ? pitchObstacles(roads, finalBuildings) : null;
if (pitchBlocked) for (const a of areas) if (a.pitch && pitchBlocked(a.pitch)) delete a.pitch;
const tableKind = FURN_KINDS.indexOf('table_tennis'), placedTables = new PointGrid(2);
for (const [x, z, h] of tableTennis) {
  // Vedle uzlu může být v OSM obrys téhož stolu; uzly jsou díky řazení načtené jako první.
  if (placedTables.near(x, z, 0.8) || pitchBlocked?.({ x, z, h, width: 1.525, length: 2.74 })) continue;
  placedTables.add(x, z);
  const [tx, tz] = tileOf(round1(x), round1(z));
  tileAt(tx, tz).furn.push(round1(x), round1(z), tableKind, h);
  furnCount++;
}
/** podniky se zahrádkou, které se nevešly, podle důvodu (výpis na konci) */
const gardenWhy = {};
/** středy přístřešků zastávek (stání aut u zastávek) */
const shelters = [];
{
  const seg = new SegIndex(), inBuilding = new Blocked(), onBridge = new Blocked();
  const tramSeg = new SegIndex();
  for (const r of rails) if (r.t === 'tram' && !r.bridge && !r.tunnel) tramSeg.add(r.p, 0, false);
  // pás tramvají a autobusů má v OSM paušální šířku, která sahá i přes nástupní ostrůvek: hranici tu drží koleje
  const onTracks = (r) => r.t === 'busway' && [0, r.p.length / 4 | 0, r.p.length / 2 - 1].every((i) => tramSeg.nearest(r.p[i * 2], r.p[i * 2 + 1], 0.6));
  for (const r of roads) {
    if (r.tunnel) continue;
    if (r.bridge) { onBridge.addLine(r.p, r.w / 2 + 1); continue; }
    seg.add(r.p, r.w / 2, ROAD_W[r.t] >= 4 && !onTracks(r) && r.t !== 'pedestrian' && r.t !== 'track');
  }
  for (const b of finalBuildings) if (!b.minH && b.h >= 2.2) inBuilding.addPoly(b.p);
  // přístřešky zastávek: uzly, obrysy (po modelech podél delší strany) a zastávky se shelter=yes bez zakresleného
  // přístřešku do SHELTER_DEDUP; lavička z OSM v přístřešku je jeho vlastní
  const KS = furnitureKind({ amenity: 'shelter', shelter_type: 'public_transport' }), raw = [];
  // přístřešky z obrysů budov: index středu v `raw` → umístění podle obrysu
  const placedAt = new Map(), tramAxes = new SegIndex();
  for (const r of rails) if (r.t === 'tram' && !r.tunnel) tramAxes.add(r.p, 1.3, false);
  for (const el of street) {
    if (furnitureKind(el.tags) !== KS) continue;
    if (el.type === 'node') raw.push(...toLocal(el.lat, el.lon));
    else if (el.type === 'way' && el.geometry) {
      const ring = el.geometry.flatMap((g) => toLocal(g.lat, g.lon));
      if (shelterHouses.has(el.id)) {
        const own = outlineShelters(ring, seg, tramAxes);
        for (let i = 0; i < own.length; i += 3) placedAt.set(raw.length + i / 3 * 2, own.slice(i, i + 3));
      }
      raw.push(...shelterUnits(ring));
    }
  }
  const drawn = raw.length;
  for (const el of street) {
    if (el.type !== 'node' || el.tags.highway !== 'bus_stop' || el.tags.shelter !== 'yes') continue;
    const [x, z] = toLocal(el.lat, el.lon);
    let dup = false;
    for (let i = 0; i < drawn && !dup; i += 2) dup = Math.hypot(raw[i] - x, raw[i + 1] - z) < SHELTER_DEDUP;
    if (!dup) raw.push(x, z);
  }
  for (let i = 0; i < raw.length; i += 2) {
    const x0 = raw[i], z0 = raw[i + 1];
    if (!insideClip(x0, z0) || inBuilding.hit(x0, z0) || onBridge.hit(x0, z0)) continue;
    const [x, z, h] = placedAt.get(i) ?? placeShelter(x0, z0, seg, (px, pz) => inBuilding.hit(px, pz), tramSeg);
    shelters.push(x, z);
    const [tx, tz] = tileOf(x, z);
    tileAt(tx, tz).furn.push(x, z, KS, h);
    furnCount++; shelterCount++;
  }
  const inShelter = (x, z) => { for (let i = 0; i < raw.length; i += 2) if (Math.hypot(raw[i] - x, raw[i + 1] - z) < SHELTER_BENCH) return true; return false; };
  for (const el of street) {
    if (el.type !== 'node') continue;
    const kind = furnitureKind(el.tags);
    if (kind < 0 || kind === KS) continue;
    const [x0, z0] = toLocal(el.lat, el.lon);
    if (!insideClip(x0, z0) || inBuilding.hit(x0, z0) || onBridge.hit(x0, z0)) continue;
    if (el.tags.amenity === 'bench' && inShelter(x0, z0)) continue;
    const [x, z, h] = placeFurniture(x0, z0, kind, el.tags, seg);
    const [tx, tz] = tileOf(x, z);
    tileAt(tx, tz).furn.push(x, z, kind, h);
    furnCount++;
  }
  // zahrádky: zakreslené plochy leisure=outdoor_seating (obrys vyplněný stolky, uzel jako podnik), pak podniky
  // s outdoor_seating=yes, které do GARDEN_DEDUP žádnou zakreslenou nemají (tools/lib/cafes.mjs)
  const inHouse = (px, pz) => inBuilding.hit(px, pz) || onBridge.hit(px, pz);
  // přístupy k podnikům pro zarovnání průchodů zahrádkami: nejbližší zeď budovy k POI (jako Places.snap)
  const gardenCell = 50, poiCell = 25;
  const poiGrid = new Map(), wallGrid = new Map(), doorGrid = new Map();
  const gridAdd = (grid, cell, x0, z0, x1, z1, value) => {
    for (let ix = Math.floor(x0 / cell); ix <= Math.floor(x1 / cell); ix++) for (let iz = Math.floor(z0 / cell); iz <= Math.floor(z1 / cell); iz++) {
      const k = `${ix},${iz}`, list = grid.get(k);
      if (list) list.push(value); else grid.set(k, [value]);
    }
  };
  for (const b of finalBuildings) {
    if (b.t === 'city_wall' || b.h < 2.2 || (b.minH ?? 0) > 2.5) continue;
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < b.p.length; i += 2) {
      if (b.p[i] < x0) x0 = b.p[i]; if (b.p[i] > x1) x1 = b.p[i];
      if (b.p[i + 1] < z0) z0 = b.p[i + 1]; if (b.p[i + 1] > z1) z1 = b.p[i + 1];
    }
    gridAdd(wallGrid, gardenCell, x0, z0, x1, z1, b);
  }
  for (let i = 0; i < finalPois.length; i++) { const p = finalPois[i]; gridAdd(poiGrid, poiCell, p.x, p.z, p.x, p.z, i); }
  for (const nodes of [entryNodes, street]) for (const el of nodes) {
    const entrance = el.tags?.entrance;
    if (el.type !== 'node' || !entrance || entrance === 'no') continue;
    const [x, z] = toLocal(el.lat, el.lon);
    if (insideClip(x, z)) gridAdd(doorGrid, poiCell, x, z, x, z, [x, z]);
  }
  const wallCache = new Map();
  const wallPoint = (i) => {
    if (wallCache.has(i)) return wallCache.get(i);
    const p = finalPois[i];
    let best = null, bd = 18;
    const ci = Math.floor(p.x / gardenCell), cj = Math.floor(p.z / gardenCell);
    const seen = new Set();
    for (let ix = ci - 1; ix <= ci + 1; ix++) for (let iz = cj - 1; iz <= cj + 1; iz++) {
      for (const b of wallGrid.get(`${ix},${iz}`) ?? []) {
        if (seen.has(b)) continue;
        seen.add(b);
        const r = b.p;
        for (let k = 0; k < r.length; k += 2) {
          const ax = r[k], az = r[k + 1], bx = r[(k + 2) % r.length], bz = r[(k + 3) % r.length];
          const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / l2));
          const wx = ax + dx * t, wz = az + dz * t, d = Math.hypot(p.x - wx, p.z - wz);
          if (d < bd) { bd = d; best = [wx, wz]; }
        }
      }
    }
    wallCache.set(i, best);
    return best;
  };
  const gardenAccess = (x, z, reach = ACCESS_REACH, mapped = false) => {
    const out = [], seen = new Set();
    for (let ix = Math.floor((x - reach) / poiCell); ix <= Math.floor((x + reach) / poiCell); ix++) {
      for (let iz = Math.floor((z - reach) / poiCell); iz <= Math.floor((z + reach) / poiCell); iz++) {
        const cell = `${ix},${iz}`;
        if (mapped) for (const door of doorGrid.get(cell) ?? []) {
          if (Math.hypot(door[0] - x, door[1] - z) <= reach) out.push(...door);
        }
        for (const i of poiGrid.get(cell) ?? []) {
          if (seen.has(i)) continue;
          seen.add(i);
          const p = finalPois[i];
          if (Math.hypot(p.x - x, p.z - z) > reach) continue;
          const wall = wallPoint(i);
          if (wall) out.push(...wall);
        }
      }
    }
    return out;
  };
  const drawnGardens = [], gardens = [];
  for (const el of street) {
    if (el.tags?.leisure !== 'outdoor_seating') continue;
    if (el.type === 'way' && el.geometry) {
      const ring = el.geometry.flatMap((g) => toLocal(g.lat, g.lon));
      let cx = 0, cz = 0;
      for (let i = 0; i < ring.length; i += 2) { cx += ring[i]; cz += ring[i + 1]; }
      cx /= ring.length / 2; cz /= ring.length / 2;
      if (!insideClip(cx, cz)) continue;
      drawnGardens.push(cx, cz);
      let radius = 0;
      for (let i = 0; i < ring.length; i += 2) radius = Math.max(radius, Math.hypot(ring[i] - cx, ring[i + 1] - cz));
      gardens.push(fillGarden(ring, seg, inHouse, gardenAccess(cx, cz, radius + ACCESS_REACH, true)));
    } else if (el.type === 'node') {
      const [x, z] = toLocal(el.lat, el.lon);
      if (!insideClip(x, z)) continue;
      drawnGardens.push(x, z);
      gardens.push(placeGarden(x, z, seg, inHouse, null, gardenAccess(x, z)));
    }
  }
  for (let i = 0; i < cafes.length; i += 2) {
    const x = cafes[i], z = cafes[i + 1];
    let dup = false;
    for (let j = 0; j < drawnGardens.length && !dup; j += 2) dup = Math.hypot(drawnGardens[j] - x, drawnGardens[j + 1] - z) < GARDEN_DEDUP;
    if (!dup) gardens.push(placeGarden(x, z, seg, inHouse, gardenWhy, gardenAccess(x, z)));
  }
  const KT = CAFE_TABLE;
  for (const g of gardens) {
    if (!g.length) continue;
    gardenCount++;
    for (let i = 0; i < g.length; i += 4) {
      const [tx, tz] = tileOf(g[i], g[i + 1]);
      tileAt(tx, tz).furn.push(g[i], g[i + 1], g[i + 2], g[i + 3]);
      furnCount++;
      if (g[i + 2] === KT) tableCount++;
    }
  }
}
// ---------- zaparkovaná auta podél ulic ----------
// Strany podle parking:* (u neoznačených obytných ulic obě), místa po 5,9 m napůl na obrubníku, ne do 9 m od
// křižovatky a 5 m od napojení pěší cesty (přechodu), ne v budovách, na zakresleném chodníku, kolejích tramvaje ani
// na jiné vozovce (souběžné jízdní pásy), ani u zastávky (STOP_BEFORE před označníkem nebo přístřeškem, STOP_AFTER za
// ním ve směru jízdy); obsazeno 85 % míst (deterministicky podle polohy). Auta vedle kolejí
// odsune k chodníku, aby kolem nich projela tramvaj (silnice ve hře jsou užší než skutečné).
let carCount = 0;
// Bit 1 vlevo, 2 vpravo ve směru OSM. Chodecké trasy z osy tu nesmějí vzniknout v parkovacím pásu.
const parkingNoWalk = {};
{
  const CAR_JOIN = new Set([...PARK_ROADS, 'motorway', 'trunk', 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link', 'tertiary_link', 'busway']);
  const seen = new Map(), junctions = new PointGrid();
  for (const r of roads) {
    if (!CAR_JOIN.has(r.t) || r.tunnel) continue;
    const keys = new Set();
    for (let i = 0; i < r.p.length; i += 2) keys.add(ptKey(r.p[i], r.p[i + 1]));
    for (const k of keys) {
      const n = (seen.get(k) ?? 0) + 1;
      seen.set(k, n);
      if (n === 2) { const [a, b] = k.split(',').map(Number); junctions.add(a / 10, b / 10); }
    }
  }
  // pěší cesty napojené na vozovku: tudy chodci přecházejí
  const crossings = new PointGrid();
  for (const r of roads) {
    if (!PED.has(r.t) && r.t !== 'cycleway') continue;
    for (let i = 0; i < r.p.length; i += 2) if (seen.has(ptKey(r.p[i], r.p[i + 1]))) crossings.add(r.p[i], r.p[i + 1]);
  }
  // Výslovné překážky pro nový režim; historické rozmístění bez orientace neměníme.
  const explicitCrossings = new PointGrid(), trunks = new PointGrid(), accesses = new Blocked();
  for (const el of els) {
    const t = el.tags;
    if (el.type === 'node' && t?.highway === 'crossing') explicitCrossings.add(...toLocal(el.lat, el.lon));
    if (el.type !== 'way' || !el.geometry || !t || (t.layer ?? 0) < 0 || t.tunnel === 'yes' || t.bridge === 'yes') continue;
    // Vjezd nebo zebra může končit u obrubníku bez společného uzlu s osou ulice.
    if (t.highway === 'service' && t.service === 'driveway') accesses.addLine(geomToPts(el.geometry), 3.5 + 0.36);
    if ((PED.has(t.highway) && t.footway === 'crossing') || t.cycleway === 'crossing') {
      accesses.addLine(geomToPts(el.geometry), CROSSING_GAP + 0.36);
    }
  }
  for (let i = 0; i < trees.length; i += 2) trunks.add(trees[i], trees[i + 1]);
  const inBuilding = new Blocked(), onPath = new Blocked(), carRoads = new SegIndex(), walking = new Blocked();
  for (const r of roads) if ((PED.has(r.t) || r.t === 'cycleway') && !r.tunnel && !r.bridge) walking.addLine(r.p, r.w / 2 + 0.36);
  for (const b of finalBuildings) if (!b.minH && b.h >= 2.2) inBuilding.addPoly(b.p);
  // samostatně zakreslené chodníky a cyklostezky (auto by na nich stálo) a tramvajové koleje
  for (const r of roads) if ((PED.has(r.t) || r.t === 'cycleway') && !r.tunnel && !r.bridge) onPath.addLine(r.p, 1.6);
  // zastávky: označníky autobusů a přístřešky (i tramvajové)
  const stops = new Map(), cellOf = (x, z) => `${Math.floor(x / 40)},${Math.floor(z / 40)}`;
  const addStop = (x, z) => { const k = cellOf(x, z), l = stops.get(k); if (l) l.push(x, z); else stops.set(k, [x, z]); };
  for (const el of street) if (el.type === 'node' && el.tags.highway === 'bus_stop') addStop(...toLocal(el.lat, el.lon));
  for (let i = 0; i < shelters.length; i += 2) addStop(shelters[i], shelters[i + 1]);
  const atStop = (x, z, h) => {
    const fx = Math.sin(h), fz = Math.cos(h);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const l of [stops.get(`${Math.floor(x / 40) + a},${Math.floor(z / 40) + b}`)]) if (l) for (let i = 0; i < l.length; i += 2) {
        const dx = l[i] - x, dz = l[i + 1] - z, f = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (f > -STOP_AFTER && f < STOP_BEFORE && side < 10) return true;
      }
    }
    return false;
  };
  const trams = new SegIndex();
  for (const r of rails) if (r.t === 'tram' && !r.tunnel) trams.add(r.p, 0, null);
  for (const r of roads) if (CAR_JOIN.has(r.t) && !r.tunnel) carRoads.add(r.p, r.w / 2, r);
  for (const [r, ps] of parkInfo) {
    const otherRoad = (x, z) => { const o = carRoads.nearest(x, z, 12, (s) => s[5] !== r); return !!o && o.d < o.half + 0.6; };
    const off = r.w / 2 + 0.35;
    for (const [side, on, flag] of [[1, ps.left, 'pkL'], [-1, ps.right, 'pkR']]) {
      if (!on) continue;
      const orientation = parkingOrientation(ps.tags, side);
      const mapped = (ps.tags[side > 0 ? 'parking:left' : 'parking:right'] ?? ps.tags['parking:both']) === 'separate'
        ? mappedParking.get(r.id)?.filter(b => b.side === side) : null;
      const half = r.w / 2;
      const band = orientation && taggedParkingBand(ps.tags, side, half);
      const layout = !!(mapped?.length || band);
      if (layout) parkingNoWalk[r.id] = (parkingNoWalk[r.id] ?? 0) | (side > 0 ? 1 : 2);
      const fits = (box, cx, cz, roadH) => {
        if (parkingAccessBlocked(box, cx, cz, roadH, junctions, crossings, explicitCrossings) || atStop(box.x, box.z, roadH) || hash01(Math.round(box.x * 10), Math.round(box.z * 10)) > OCCUPANCY) return true;
        return parkingFootprintHits(box, (x, z) => !insideClip(x, z) || inBuilding.hit(x, z) || walking.hit(x, z)
          || accesses.hit(x, z) || trunks.near(x, z, 0.91)
          || (carRoads.nearest(x, z, 21, s => s[5] !== r)?.edge ?? Infinity) < 0.96 || !!trams.nearest(x, z, 1.65)
          || !!carRoads.nearest(x, z, half - 0.01, s => s[5] === r));
      };
      // Na vnitřní hraně obrysu Pařížské tolerujeme 45 cm jen v mezeře před jízdním pásem;
      // vnější hranice u chodníku, stromů a fasád se neposouvá.
      const slots = mapped?.length ? mapped.flatMap(({ ring, orientation, facing, degrees }) =>
        orientedParkingSlots(r.p, side, orientation, (x, z, nx, nz) => parkingBandAt(ring, x, z, nx, nz, half, 0.45), fits, { facing, degrees }))
        : band ? orientedParkingSlots(r.p, side, orientation, () => band, fits)
        : parkingSlots(r.p, side, off, (x, z, cx, cz) =>
          !insideClip(x, z) || junctions.near(cx, cz, JUNCTION_GAP) || crossings.near(cx, cz, CROSSING_GAP) || inBuilding.hit(x, z) || onPath.hit(x, z) || otherRoad(x, z) || hash01(Math.round(x * 10), Math.round(z * 10)) > OCCUPANCY, r.id);
      let n = 0;
      for (let i = 0; i < slots.length; i += 3) {
        let x = slots[i], z = slots[i + 1];
        if (!layout && atStop(x, z, slots[i + 2])) continue;
        const tr = !layout && trams.nearest(x, z, TRAM_CLEAR);
        if (tr) {
          // na kolejích ne; vedle nich odsunout tak, aby od osy koleje bylo TRAM_CLEAR (tramvaj 2,5 m + auto 1,8 m)
          if (tr.d < TRAM_ON) continue;
          const k = TRAM_CLEAR / tr.d;
          x = Math.round((tr.px + (x - tr.px) * k) * 10) / 10; z = Math.round((tr.pz + (z - tr.pz) * k) * 10) / 10;
          if (inBuilding.hit(x, z) || onPath.hit(x, z)) continue;
          r.pkT = 1;
        }
        const [tx, tz] = tileOf(x, z);
        tileAt(tx, tz).cars.push(x, z, slots[i + 2]);
        carCount++; n++;
      }
      if (n) r[flag] = 1;
    }
    // Pařížská: stání leží na asfaltu vozovky, která sahá až k obrubníku; místa jsou už rozmístěná podle jízdního pásu
    if (mappedParking.has(r.id) && kerbWidth.get(r) > r.w) r.w = kerbWidth.get(r);
  }
}
for (let i = 0; i < trees.length; i += 2) {
  const [tx, tz] = tileOf(trees[i], trees[i + 1]), t = tileAt(tx, tz);
  t.trees.push(trees[i], trees[i + 1]);
  t.treeInfo.push(treeInfo[i], treeInfo[i + 1]);
}
for (const h of hedges) { const [tx, tz] = tileOf((h[0] + h[2]) / 2, (h[1] + h[3]) / 2); tileAt(tx, tz).hedges.push(...h); }

/** zhustí polyline tak, aby žádný úsek nebyl delší než maxLen (kvůli přiřazení úseků do dlaždic) */
function densify(p, maxLen) {
  const out = [p[0], p[1]];
  for (let i = 2; i < p.length; i += 2) {
    const ax = p[i - 2], az = p[i - 1], bx = p[i], bz = p[i + 1];
    const n = Math.ceil(Math.hypot(bx - ax, bz - az) / maxLen);
    for (let k = 1; k < n; k++) out.push(round1(ax + ((bx - ax) * k) / n), round1(az + ((bz - az) * k) / n));
    out.push(bx, bz);
  }
  return out;
}
/** rozdělí polyline na kusy podle dlaždice středu úseku; navazující kusy sdílejí krajní body */
function splitByTile(p) {
  const d = densify(p, 100);
  const pieces = [];
  let cur = null, curKey = null;
  for (let i = 2; i < d.length; i += 2) {
    const mx = (d[i - 2] + d[i]) / 2, mz = (d[i - 1] + d[i + 1]) / 2;
    if (!inTileRange(mx, mz)) { cur = null; curKey = null; continue; }
    const [tx, tz] = tileOf(mx, mz);
    const k = `${tx},${tz}`;
    if (k !== curKey) { cur = { tx, tz, p: [d[i - 2], d[i - 1]] }; curKey = k; pieces.push(cur); }
    cur.p.push(d[i], d[i + 1]);
  }
  return pieces;
}
for (const r of roads) for (const piece of splitByTile(r.p)) tileAt(piece.tx, piece.tz).roads.push({ ...r, p: piece.p });
for (const r of rails) for (const piece of splitByTile(r.p)) tileAt(piece.tx, piece.tz).rails.push({ ...r, p: piece.p });

/** Sutherland–Hodgman ořez ringu na obdélník */
function clipRect(p, R) {
  const tests = [
    [(x) => x >= R.minX, (ax, az, bx, bz) => [R.minX, az + ((R.minX - ax) / (bx - ax)) * (bz - az)]],
    [(x) => x <= R.maxX, (ax, az, bx, bz) => [R.maxX, az + ((R.maxX - ax) / (bx - ax)) * (bz - az)]],
    [(x, z) => z >= R.minZ, (ax, az, bx, bz) => [ax + ((R.minZ - az) / (bz - az)) * (bx - ax), R.minZ]],
    [(x, z) => z <= R.maxZ, (ax, az, bx, bz) => [ax + ((R.maxZ - az) / (bz - az)) * (bx - ax), R.maxZ]],
  ];
  let pts = p;
  for (const [inside, inter] of tests) {
    const out = [];
    const n = pts.length;
    if (!n) break;
    for (let i = 0; i < n; i += 2) {
      const cx = pts[i], cz = pts[i + 1];
      const px = pts[(i - 2 + n) % n], pz = pts[(i - 1 + n) % n];
      const cin = inside(cx, cz), pin = inside(px, pz);
      if (cin) { if (!pin) out.push(...inter(px, pz, cx, cz)); out.push(cx, cz); }
      else if (pin) out.push(...inter(px, pz, cx, cz));
    }
    pts = out;
  }
  return roundArr(pts);
}
const water = [];
for (const a of areas) {
  if (a.k === 'water') { water.push(a); continue; }
  const [x0, z0, x1, z1] = bboxOf(a.p);
  const [tx0, tz0] = tileOf(x0, z0), [tx1, tz1] = tileOf(x1, z1);
  for (let tz = tz0; tz <= tz1; tz++) for (let tx = tx0; tx <= tx1; tx++) {
    const R = { minX: tx * T - 2, minZ: tz * T - 2, maxX: (tx + 1) * T + 2, maxZ: (tz + 1) * T + 2 };
    const whole = x0 >= R.minX && x1 <= R.maxX && z0 >= R.minZ && z1 <= R.maxZ;
    const p = whole ? a.p : clipRect(a.p, R);
    if (p.length < 6 || Math.abs(ringArea(p)) < 1) continue;
    const holes = (a.holes ?? []).map((h) => (whole ? h : clipRect(h, R))).filter((h) => h.length >= 6 && Math.abs(ringArea(h)) > 1);
    const rec = { id: a.id, k: a.k, p };
    if (holes.length) rec.holes = holes;
    if (a.name) rec.name = a.name;
    if (a.pitch) rec.pitch = a.pitch;
    tileAt(tx, tz).areas.push(rec);
  }
}

// Doplněk mění jen výstupní POI a stavby. Původní budovy dál určují rozmístění zeleně, mobiliáře a parkování.
let fuelStations;
if (fuel) {
  const osmKey = (type, id) => `${type}/${id}`;
  const baseByKey = new Map(els.map((el) => [osmKey(el.type, el.id), el.tags]));
  const sites = [], nodes = [], roofs = new Set(), extraRoofs = [];
  const surface = (t) => t.location !== 'underground' && (!t.tunnel || t.tunnel === 'no');
  const addFuelPoi = (p) => {
    const key = poiKey(p);
    if (seen.has(key)) return;
    seen.add(key);
    finalPois.push(p);
    tileAt(...tileOf(p.x, p.z)).pois.push(p);
  };
  for (const el of fuel.elements.slice().sort(byId)) {
    const t = el.tags ?? {};
    if (!surface(t)) continue;
    if (el.type === 'node') {
      if (t.amenity !== 'fuel') continue;
      const [x, z] = toLocal(el.lat, el.lon);
      if (insideClip(x, z)) nodes.push({ id: el.id, x: round1(x), z: round1(z), k: 'fuel' });
      continue;
    }
    const key = osmKey(el.type, el.id);
    const roof = t.building === 'roof';
    const canopy = t.man_made === 'canopy' && (!t.building || t.building === 'no')
      && (!t['building:part'] || t['building:part'] === 'no');
    if (roof) roofs.add(key);
    if (t.amenity !== 'fuel' && !roof && !canopy) continue;
    for (const { outer, holes } of polygonsOf(el)) {
      const f = finishPoly(outer, holes);
      if (!f) continue;
      if (t.amenity === 'fuel') {
        const [x, z] = centroid(f.p);
        sites.push({ ...f, id: el.id, osmType: el.type, x: round1(x), z: round1(z), k: 'fuel' });
      }
      // Samostatná konstrukce nemusí být v hlavním výřezu. Nenahrazovat jiný typ budovy
      // ani znovu nevkládat střechu, kterou už pipeline odstranila ve prospěch building:part.
      const base = baseByKey.get(key);
      const mappedBuilding = [base?.building, base?.['building:part']].some((v) => v && v !== 'no');
      if ((roof || canopy) && !mappedBuilding) {
        const levels = parseFloat(t['building:min_level']);
        extraRoofs.push({ ...f, id: el.id, t: 'roof',
          h: round1(buildingHeight({ ...t, building: 'roof' }, el.id, Math.abs(ringArea(f.p)))),
          minH: parseLen(t.min_height) ?? (levels > 0 ? levels * 3.3 : undefined) });
      }
    }
  }
  for (const node of nodes) addFuelPoi(node);
  for (const site of sites) {
    if (!nodes.some((n) => fuelSiteContains(site, n.x, n.z))) {
      const { id, osmType, x, z, k } = site;
      addFuelPoi({ id, osmType, x, z, k });
    }
  }
  const replacedRoofs = new Set(), stationShops = new Set(), extra = new Set(extraRoofs);
  const candidates = (b) => extra.has(b) || roofs.has(osmKey(b.osmType, b.id));
  const isShop = (b) => baseByKey.get(osmKey(b.osmType, b.id))?.shop === 'convenience';
  fuelStations = layoutFuelStations([...sites, ...nodes], [...finalBuildings, ...extraRoofs], roads,
    areas.filter((a) => ['water', 'square', 'plaza'].includes(a.k)), isShop,
    (roof, shop) => { replacedRoofs.add(roof); if (shop) stationShops.add(shop); }, candidates);
  // Nahrazený obrys odstranit z dotčené dlaždice i z podkladu pro LOD, jinak by se střechy překrývaly.
  for (const t of tiles.values()) {
    if (t.buildings.some((b) => replacedRoofs.has(b))) t.buildings = t.buildings.filter((b) => !replacedRoofs.has(b));
  }
  for (let i = finalBuildings.length - 1; i >= 0; i--) {
    const b = finalBuildings[i];
    if (replacedRoofs.has(b)) finalBuildings.splice(i, 1);
    else if (stationShops.has(b)) {
      Object.assign(b, { c: '#b7b9b8', rc: '#818584', rm: 'metal', t: 'retail' });
      delete b.name;
    }
  }
  for (const s of fuelStations) tileAt(...tileOf(s.x, s.z));
}

// ---------- LOD: zjednodušené obrysy ----------
function dpLine(p, eps) {
  const n = p.length / 2;
  if (n <= 2) return p.slice();
  const keep = new Uint8Array(n);
  keep[0] = keep[n - 1] = 1;
  const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    const ax = p[a * 2], az = p[a * 2 + 1], bx = p[b * 2], bz = p[b * 2 + 1];
    const L = Math.hypot(bx - ax, bz - az) || 1e-9;
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (az - p[i * 2 + 1]) - (ax - p[i * 2]) * (bz - az)) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > eps) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push(p[i * 2], p[i * 2 + 1]);
  return out;
}
/** zjednodušení uzavřeného obrysu: dvě lomené čáry mezi prvním bodem a bodem od něj nejvzdálenějším */
function dpRing(p, eps) {
  let far = 0, best = -1;
  for (let i = 2; i < p.length; i += 2) {
    const d = Math.hypot(p[i] - p[0], p[i + 1] - p[1]);
    if (d > best) { best = d; far = i; }
  }
  const out = [...dpLine(p.slice(0, far + 2), eps).slice(0, -2), ...dpLine([...p.slice(far), p[0], p[1]], eps).slice(0, -2)];
  return out.length >= 6 ? out : p.slice();
}
/** obrys bez křížících se hran (zjednodušení úzkého výběžku může hrany překřížit) */
function ringSimple(p) {
  const n = p.length / 2, q = (i) => [p[(i % n) * 2], p[(i % n) * 2 + 1]];
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    if (segX(...q(i), ...q(i + 1), ...q(j), ...q(j + 1))) return false;
  }
  return true;
}
/** zjednodušení, které obrys nepřekříží: jinak s menší odchylkou, nakonec původní obrys */
function reduceRing(p, eps) {
  for (const e of [eps, eps / 2, eps / 4]) { const q = dpRing(p, e); if (ringSimple(q)) return q; }
  return p.slice();
}
function convexHull(p) {
  const pts = [];
  for (let i = 0; i < p.length; i += 2) pts.push([p[i], p[i + 1]]);
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower = [], upper = [];
  for (const q of pts) { while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop(); lower.push(q); }
  for (let i = pts.length - 1; i >= 0; i--) { const q = pts[i]; while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop(); upper.push(q); }
  return lower.slice(0, -1).concat(upper.slice(0, -1));
}
/** obdélník s nejmenší plochou kolem obrysu (rotating calipers přes hranu konvexního obalu) */
function minRect(p) {
  const h = convexHull(p);
  let best = null;
  for (let i = 0; i < h.length; i++) {
    const [ax, az] = h[i], [bx, bz] = h[(i + 1) % h.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 1e-6) continue;
    const ux = (bx - ax) / L, uz = (bz - az) / L;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const [x, z] of h) {
      const s = x * ux + z * uz, t = -x * uz + z * ux;
      a0 = Math.min(a0, s); a1 = Math.max(a1, s); b0 = Math.min(b0, t); b1 = Math.max(b1, t);
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area - 1e-9) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  const { ux, uz, a0, a1, b0, b1 } = best;
  const pt = (s, t) => [round1(s * ux - t * uz), round1(s * uz + t * ux)];
  return [...pt(a0, b0), ...pt(a1, b0), ...pt(a1, b1), ...pt(a0, b1)];
}
/** o kolik m² smí opsaný obdélník v LOD přesahovat půdorys (a zároveň o 60 %) */
const LOD_RECT_EXTRA = 2500;
const lodTiles = new Map();
let lodCount = 0, lodPts = 0;
for (const b of finalBuildings) {
  const area = Math.abs(ringArea(b.p));
  // části zvednuté na nižší část (raiseStackedParts) zůstávají v LOD od země: jsou v ní schované; brány (tělo nad
  // průchodem) také, z dálky je průchod zavřený
  if (area < 30 || b.h < 3 || ((b.minH ?? 0) > 2.5 && !raisedParts.has(b.id) && !gates.has(b.id))) continue;
  // hradební zeď široká 2 m: opsaný obdélník lomené zdi by zakryl celý svah
  const wall = b.t === 'city_wall';
  let p = reduceRing(b.p, wall ? 0.4 : 1.5);
  if (p.length > 16 && !wall) {
    const rect = minRect(b.p);
    // velká členitá budova (Pražský hrad 11 000 m²: obdélník 45 000 m²) si nechá hrubší vlastní obrys (do 32 bodů)
    const extra = rect ? Math.abs(ringArea(rect)) - area : 0;
    if (rect && extra > LOD_RECT_EXTRA && extra > area * 0.6) {
      const own = [3, 5, 8, 12, 18, 27].map((eps) => dpRing(b.p, eps)).find((q) => q.length <= 64 && ringSimple(q));
      p = own ?? rect;
    } else p = rect ?? p;
  }
  if (!p || p.length < 6) continue;
  const [cx, cz] = centroid(b.p);
  const [tx, tz] = tileOf(cx, cz);
  const k = `${tx},${tz}`;
  let lt = lodTiles.get(k);
  if (!lt) { lt = { tx, tz, buildings: [] }; lodTiles.set(k, lt); }
  const rec = { id: b.id, h: b.h, p };
  for (const f of ['c', 'rc', 'rm', 'built', 'roof', 't']) if (b[f] !== undefined) rec[f] = b[f];
  lt.buildings.push(rec);
  lodCount++;
  lodPts += p.length / 2;
}

// ---------- přehledová vrstva (mapa celého města) ----------
const OV_SKIP = new Set(['footway', 'path', 'steps', 'cycleway', 'track', 'bridleway', 'corridor']);
const overview = {
  bbox: { minX: round1(CLIP.minX), minZ: round1(CLIP.minZ), maxX: round1(CLIP.maxX), maxZ: round1(CLIP.maxZ) },
  areas: areas.filter((a) => a.k !== 'plaza' && Math.abs(ringArea(a.p)) > 400).map((a) => {
    const rec = { id: a.id, k: a.k, p: a.p };
    const holes = (a.holes ?? []).filter((h) => Math.abs(ringArea(h)) > 400);
    if (holes.length) rec.holes = holes;
    return rec;
  }),
  roads: roads.filter((r) => !OV_SKIP.has(r.t) && !r.tunnel).map((r) => ({ ...r, name: undefined, p: dpLine(r.p, 2) })),
  rails: rails.filter((r) => (r.t === 'tram' || r.t === 'rail') && !r.tunnel && !r.bridge).map((r) => ({ ...r, p: dpLine(r.p, 2) })),
};

// ---------- zápis ----------
const pipelineInputs = [];
if (SURFACES) pipelineInputs.push(path.resolve(SURFACES));
if (terrainArg !== undefined) pipelineInputs.push(path.resolve(TERRAIN));
const pipeline = worldPipelineHash(pipelineInputs);
const outDir = path.join(OUT, 'world');
if (existsSync(outDir)) await rm(outDir, { recursive: true });
await mkdir(outDir, { recursive: true });
const sortTiles = (a, b) => a.tz - b.tz || a.tx - b.tx;
const tileList = [...tiles.values()].sort(sortTiles);
const list = [];
let total = 0, maxTile = 0;
let houseNumberCount = 0;
for (const t of tileList) {
  // Indexy až po odstranění nahrazených střech čerpacích stanic, které posune další budovy.
  if (houseNumbers) t.buildings.forEach((b, building) => {
    for (const { red, blue, edge, u, y } of houseNumbers.get(b) ?? []) {
      (t.houseNumbers ??= []).push({ building, edge, u, y, red, blue });
      houseNumberCount++;
    }
  });
  const bytes = checkedTile(t);
  await writeFile(path.join(outDir, tileFile(t.tx, t.tz)), bytes);
  list.push([t.tx, t.tz, bytes.length, t.buildings.length]);
  total += bytes.length;
  maxTile = Math.max(maxTile, bytes.length);
}
const base = {
  bbox: overview.bbox,
  water,
  bridges: roads.filter((r) => r.bridge && !r.tunnel),
  bridgeRails: rails.filter((r) => r.bridge && (r.t === 'tram' || r.t === 'rail')),
  passages: roads.filter((r) => r.bp),
  subwayEntrances,
};
const baseBytes = encodeBase(base);
const lodBytes = encodeLod({ tiles: [...lodTiles.values()].sort(sortTiles) });
const ovBytes = encodeOverview(overview);
await writeFile(path.join(outDir, 'base.bin'), baseBytes);
await writeFile(path.join(outDir, 'lod.bin'), lodBytes);
await writeFile(path.join(outDir, 'overview.bin'), ovBytes);
const txs = tileList.map((t) => t.tx), tzs = tileList.map((t) => t.tz);
const hotelRatings = Object.fromEntries(finalPois.filter(p => p.k === 'hotel' && p.hotelStars !== undefined).map(p => [String(p.id), p.hotelStars]));
const manifest = {
  dogPlaces,
  ...(Object.keys(hotelRatings).length ? { hotelStars: hotelRatings } : {}),
  ...(fuelStations && { fuelStations }),
  ...(Object.keys(parkingNoWalk).length ? { parkingNoWalk } : {}),
  version: 1,
  tileSize: T,
  bbox: overview.bbox,
  tiles: { minTx: Math.min(...txs), minTz: Math.min(...tzs), maxTx: Math.max(...txs), maxTz: Math.max(...tzs) },
  list,
  snapshot: meta.fetched ?? '',
  files: { base: baseBytes.length, lod: lodBytes.length, overview: ovBytes.length },
  counts: { buildings: finalBuildings.length, roads: roads.length, rails: rails.length, areas: areas.length, pois: finalPois.length, trees: trees.length / 2, hedges: hedges.length, furniture: furnCount, shelters: shelterCount, cafeGardens: gardenCount, cafeTables: tableCount, parkedCars: carCount, subwayEntrances: subwayEntrances.length, lodBuildings: lodCount },
};
await writeFile(path.join(outDir, 'index.json'), JSON.stringify(manifest));

console.log(`[world] adres na fasádách: ${houseNumberCount}`);

const cnt = (arr, f) => arr.reduce((m, x) => ((m[f(x)] = (m[f(x)] || 0) + 1), m), {});
const mb = (n) => (n / 1e6).toFixed(2) + ' MB';
console.log(`[world] budovy ${finalBuildings.length} (obrysů nahrazeno částmi: ${replaced}, ponecháno pod částmi nad zemí: ${outlinesKept}, zbytků obrysů pokrytých částmi jen zčásti: ${outlinesPartial}, částí zvednutých na nižší část: ${raisedParts.size}, bran: ${gates.size}, podpěr nástaveb s plochou střechou: ${flatSupports.size}), silnice ${roads.length}, koleje ${rails.length}, plochy ${areas.length}, POI ${finalPois.length}, stromy ${trees.length / 2}, vstupy metra ${subwayEntrances.length}`);
console.log('[world] plochy:', cnt(areas, (a) => a.k));
console.log(`[world] stromy ${trees.length / 2} (jednotlivé ${single}, ze stromořadí, sadů a keřů ${trees.length / 2 - single}), živé ploty ${hedges.length} úseků, mobiliář ${furnCount} (přístřešky zastávek ${shelterCount}, zahrádky ${gardenCount} se ${tableCount} stolky), zaparkovaná auta ${carCount}`);
console.log(`[world] zahrádky vynechané: ${Object.entries(gardenWhy).map(([k, v]) => `${k} ${v}`).join(', ')}`);
console.log('[world] koleje:', cnt(rails, (r) => r.t));
console.log(`[world] dlaždice: ${tileList.length} × ${T} m, celkem ${mb(total)}, největší ${mb(maxTile)}`);
console.log(`[world] base ${mb(baseBytes.length)}, lod ${mb(lodBytes.length)} (${lodCount} budov, ${(lodPts / Math.max(1, lodCount)).toFixed(1)} bodů/budovu), overview ${mb(ovBytes.length)}`);
console.log(`[world] průchody: ${gatePassages} krátkých podchodů pro pěší skrz budovy (brány) jako průchod`);
await writeFile(path.join(outDir, 'pipeline.json'), JSON.stringify(pipeline) + '\n');
