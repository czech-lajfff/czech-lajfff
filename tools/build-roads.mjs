// OSM (data-raw/osm.json + volitelně data-raw/osm-nodes.json se semafory a přechody) → silniční graf
// public/data/roads.bin (formát: src/data/roadCodec.mjs). Graf pro auta (jednosměrky, rychlosti, semafory),
// kola a pěší; uzly jsou křižovatky, konce cest a dopravní uzly (semafor, přechod, STOP), hrany nesou tvar.
// Data odvozená z OpenStreetMap, © OpenStreetMap contributors, ODbL 1.0. Offline a deterministické.
// Použití: node tools/build-roads.mjs [--osm=data-raw/osm.json] [--nodes=data-raw/osm-nodes.json] [--out=public/data] [--bbox=S,W,N,E]
import { checkManifestForBuild } from './data-manifest.mjs';
import { readFile, readdir, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { toLocal, BBOX as DEFAULT_BBOX, round1 } from './lib/proj.mjs';
import { PARIZSKA_KERBS } from '../src/data/parizskaParking.mjs';
import { CAR, lanesOf, onewayOf, sidewalks, unmarkedCrossing } from './lib/roadTags.mjs';
import { bicycleDirections } from './lib/bicycle-directions.mjs';
import { ROAD_CLASSES, EDGE, NODE, WAY, SURFACES } from '../src/data/roadCodec.mjs';
import { legalRoadLimit, parseMaxspeed } from '../src/data/roadSpeed.mjs';

import { blankaBores, ringBores, ringPortals, selectThroughBores } from './lib/ringTunnels.mjs';
import { inclineGrade, modelProfile, portalNodes, tunnelWay } from './lib/tunnels.mjs';
import { CARRIAGE, footways, mappedWalks, VERIFIED_WAYS } from './lib/roadFit.mjs';
import { decodeTerrain, decodeTile } from '../src/data/worldCodec.mjs';
import { writeRoads } from './lib/road-files.mjs';

const argv = process.argv.slice(2);
const arg = (name, def) => { const a = argv.find((x) => x.startsWith(`--${name}=`)); return a ? a.slice(name.length + 3) : def; };
const OSM = arg('osm', 'data-raw/osm.json');
const NODES = arg('nodes', path.join(path.dirname(OSM), 'osm-nodes.json'));
// obrubníky z OSM (osm-from-pbf.mjs --sets=kerbs), nepovinné
const KERBS = arg('kerbs', path.join(path.dirname(OSM), 'osm-kerbs.json'));
const OUT = arg('out', 'public/data');
const bboxArg = arg('bbox');
const BBOX = bboxArg ? (([south, west, north, east]) => ({ south, west, north, east }))(bboxArg.split(',').map(Number)) : DEFAULT_BBOX;
const MARGIN = 150;
const [minX0, maxZ0] = toLocal(BBOX.south, BBOX.west);
const [maxX0, minZ0] = toLocal(BBOX.north, BBOX.east);
const CLIP = { minX: minX0 - MARGIN, minZ: minZ0 - MARGIN, maxX: maxX0 + MARGIN, maxZ: maxZ0 + MARGIN };
const inside = (x, z) => x >= CLIP.minX && x <= CLIP.maxX && z >= CLIP.minZ && z <= CLIP.maxZ;

await checkManifestForBuild('data-raw', [OSM, NODES, ...(existsSync(KERBS) ? [KERBS] : [])]);

const raw = JSON.parse(await readFile(OSM, 'utf8'));
const extra = existsSync(NODES) ? JSON.parse(await readFile(NODES, 'utf8')).elements : [];
const blanka = argv.includes('--blanka-preview');
const selected = blanka ? selectThroughBores(raw.elements, blankaBores, BBOX) : null;
if (blanka && (argv.includes('--okruh-preview') || argv.includes('--letna-model')))
  throw Error('Náhled Blanky a dřívější výřezy sestavujte samostatně');
const els = (selected?.elements ?? raw.elements).slice().sort((a, b) => (a.type < b.type ? -1 : a.type > b.type ? 1 : a.id - b.id));

// Malé výřezy bez ověřené osy zůstanou v běžném sestavení povrchové. Letenský
// model se sestavuje zvlášť proti výřezu fixtures a připojuje se k plnému grafu.
const letnaModel = argv.includes('--letna-model');
const portals = letnaModel ? portalNodes(els) : selected?.portals ?? new Set();
const ring = argv.includes('--okruh-preview');
const bores = ring ? ringBores.map(ways => ({ ways })) : selected?.bores ?? [];
const ringIds = new Set(bores.flatMap(b => b.ways));
if (ring) for (const id of ringPortals(els)) portals.add(id);
const terrain = letnaModel || ring || blanka ? decodeTerrain(await readFile(arg('terrain', 'public/data/terrain.bin'))) : null;
if ((letnaModel || ring || blanka) && path.resolve(OUT) === path.resolve('public/data'))
  throw Error('Modelovaný profil patří do samostatného --out, nikoli do přímé stavby silnic');
const sections = [];
const ringSections = new Map();

// ---------- klasifikace ----------
const CLS = Object.fromEntries(ROAD_CLASSES.map((c, i) => [c, i]));
const FAST = new Set(['motorway', 'motorway_link', 'trunk', 'trunk_link']);
/** třídy, po kterých jezdí auta řízená AI (bez obslužných, obytných zón a spojek dálnic) */
const AI = new Set(['trunk', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link', 'unclassified', 'residential', 'trunk_link']);
const ROAD_W = {
  motorway: 16, trunk: 14, primary: 12, secondary: 10, tertiary: 8, unclassified: 6, residential: 6.5,
  living_street: 5.5, service: 4, service_minor: 4, pedestrian: 6, footway: 2.5, crossing: 3, path: 2.2, cycleway: 2.5, steps: 2.5, track: 3,
  motorway_link: 7, trunk_link: 7, primary_link: 7, secondary_link: 6, tertiary_link: 6, bridleway: 2, busway: 7, square: 6,
};
const SPEED = {
  motorway: 80, motorway_link: 50, trunk: 70, trunk_link: 50, primary: 50, primary_link: 40, secondary: 50, secondary_link: 40,
  tertiary: 50, tertiary_link: 40, unclassified: 40, residential: 40, living_street: 20, service: 20, service_minor: 15, busway: 50,
};
const parseLen = (v) => {
  if (v == null) return undefined;
  const m = String(v).replace(',', '.').match(/-?\d+(\.\d+)?/);
  return m ? parseFloat(m[0]) : undefined;
};
function classOf(t, closed) {
  const h = t.highway;
  if (h === 'service' && ['parking_aisle', 'driveway', 'drive-through', 'emergency_access'].includes(t.service)) return 'service_minor';
  if ((h === 'footway' || h === 'path' || h === 'cycleway') && (t.footway === 'crossing' || t.cycleway === 'crossing' || t.path === 'crossing')) return 'crossing';
  if (h === 'pedestrian' && closed && t.area === 'yes') return 'square';
  if (t.area === 'yes') return null;
  return CLS[h] !== undefined ? h : null;
}
const no = (v) => v === 'no' || v === 'private';
const yes = (v) => v === 'yes' || v === 'designated' || v === 'permissive' || v === 'destination';
function access(t, cls) {
  const carTag = t.motor_vehicle ?? t.motorcar ?? t.vehicle ?? t.access;
  const car = CAR.has(cls) && !(no(carTag) && !yes(t.motorcar ?? t.motor_vehicle));
  let foot = !FAST.has(cls) || yes(t.foot);
  if (t.foot === 'no' || (no(t.access) && !yes(t.foot))) foot = false;
  if (t.sidewalk === 'no' && FAST.has(cls)) foot = false;
  let bike;
  if (cls === 'cycleway' || cls === 'path' || cls === 'track' || cls === 'crossing') bike = true;
  else if (cls === 'footway' || cls === 'pedestrian' || cls === 'square' || cls === 'bridleway') bike = yes(t.bicycle);
  else if (cls === 'steps') bike = false;
  else bike = CAR.has(cls) && !FAST.has(cls);
  if (FAST.has(cls) && yes(t.bicycle)) bike = true;
  if (t.bicycle === 'no' || t.bicycle === 'dismount' && cls !== 'crossing' || (no(t.access) && !yes(t.bicycle))) bike = false;
  if (cls === 'busway') bike = false;
  return { car, foot, bike };
}
function surfaceOf(t, cls) {
  const s = t.surface ?? '';
  if (/^(sett|cobblestone|unhewn_cobblestone|cobblestone:flattened)$/.test(s)) return 1;
  if (/^(paving_stones|paving_stones:\d+|bricks|stone|metal|wood)$/.test(s)) return 2;
  if (/^concrete/.test(s)) return 3;
  if (/^(unpaved|gravel|fine_gravel|dirt|ground|grass|compacted|pebblestone|earth|mud|sand|woodchips|rock)$/.test(s)) return 4;
  if (s === 'asphalt' || s === 'paved' || s === 'chipseal') return 0;
  if (['footway', 'pedestrian', 'crossing', 'steps', 'square'].includes(cls)) return 2;
  if (cls === 'path' || cls === 'track' || cls === 'bridleway') return 4;
  return 0;
}
// šířky podle domů a obrubníků (build-world.mjs, tools/lib/roadFit.mjs), ať graf a kreslená vozovka souhlasí
const WORLD = arg('world', path.join(OUT, 'world'));
const fitted = new Map();
if (existsSync(WORLD)) for (const f of (await readdir(WORLD)).filter((n) => /^t_.*\.bin$/.test(n)).sort())
  for (const r of decodeTile(await readFile(path.join(WORLD, f))).roads) if (CARRIAGE.has(r.t)) fitted.set(r.id, r.w);
/** Pařížská má za jízdním pásem stání na asfaltu: auta počítají s jízdním pásem, šířku k obrubníku drží PARIZSKA_KERBS */
const graphWidth = (id, typical) => PARIZSKA_KERBS.has(id) ? Math.min(typical, fitted.get(id) ?? Infinity) : fitted.get(id) ?? typical;
function widthOf(t, cls) {
  let w = ROAD_W[cls] ?? 4;
  const lanes = parseFloat(t.lanes);
  if (lanes > 0 && (ROAD_W[cls] ?? 0) >= 6) w = Math.max(w, lanes * 3.2 + 1);
  const wt = parseLen(t.width);
  if (wt && wt > 1 && wt < 40) w = wt;
  return w;
}

// ---------- dopravní uzly (semafory, přechody) podle souřadnic ----------
// uzel = poloha zaokrouhlená na 0,1 m (sloučí i duplicitní OSM uzly ve stejném místě)
const keyOf = (lat, lon) => { const [x, z] = toLocal(lat, lon); return `${Math.round(x * 10)},${Math.round(z * 10)}`; };
const nodeTags = new Map();
for (const e of [...els.filter((x) => x.type === 'node'), ...extra]) {
  const t = e.tags;
  if (!t) continue;
  if (!['traffic_signals', 'crossing', 'stop', 'give_way'].includes(t.highway) && t.crossing !== 'traffic_signals') continue;
  nodeTags.set(keyOf(e.lat, e.lon), t);
  if (portals.has(e.id)) nodeTags.set("portal:" + e.id, t);
}
const kerbs = new Set(existsSync(KERBS) ? JSON.parse(await readFile(KERBS, 'utf8')).elements.map((e) => keyOf(e.lat, e.lon)) : []);
const nodeFlagsOf = (t) => {
  if (!t) return 0;
  let f = 0;
  if (t.highway === 'traffic_signals') f |= NODE.SIGNAL;
  if (t.highway === 'crossing') f |= NODE.CROSSING | (unmarkedCrossing(t) ? NODE.UNMARKED : 0);
  if (t.crossing === 'traffic_signals') f |= NODE.SIGNAL_CROSSING | NODE.CROSSING;
  if (t.highway === 'stop') f |= NODE.STOP;
  if (t.highway === 'give_way') f |= NODE.GIVE_WAY;
  return f;
};

// ---------- cesty ----------
/** @type {{ id: number, t: object, cls: string, pts: {k: string, x: number, z: number}[], acc: object, oneway: number }[]} */
const ways = [];
for (const el of els) {
  if (el.type !== 'way' || !el.tags?.highway || !el.geometry) continue;
  const t = el.tags;
  const tube = ringIds.has(el.id) || (letnaModel && tunnelWay(el));
  if (!tube && ((t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage') || t.indoor === 'yes' || (parseInt(t.layer, 10) || 0) < 0)) continue;
  const g = el.geometry;
  const closed = g.length > 2 && g[0] && g[g.length - 1] && g[0].lat === g[g.length - 1].lat && g[0].lon === g[g.length - 1].lon;
  const cls = classOf(t, closed);
  if (!cls) continue;
  const acc = access(t, cls);
  if (blanka && tube) acc.foot = acc.bike = false;
  if (!acc.car && !acc.foot && !acc.bike) continue;
  // body; úseky zcela mimo oblast se vynechají (cesta se tam rozdělí)
  let run = [];
  const flush = () => { if (run.length >= 2) ways.push({ id: el.id, t, cls, pts: run, acc, oneway: onewayOf(t, cls) }); run = []; };
  let prevIn = false, prev = null;
  for (const [i,p] of g.entries()) {
    if (!p) { flush(); prev = null; continue; }
    const [x, z] = toLocal(p.lat, p.lon);
    const id = el.nodes?.[i];
    const coord = keyOf(p.lat, p.lon);
    const cur = { k: portals.has(id) ? 'portal:' + id : tube ? 'tube:' + id : coord, x: round1(x), z: round1(z) };
    const isIn = inside(x, z);
    if (isIn || prevIn) { if (!run.length && prev) run.push(prev); run.push(cur); }
    else flush();
    if (!isIn && prevIn) flush();
    prevIn = isIn; prev = cur;
  }
  flush();
}

// Modelovaná (neměřená) niveleta: spojnice ústí s krátkými přechodnicemi do skutečného sklonu příjezdů.
for (const w of ways) if (letnaModel && tunnelWay({id:w.id,tags:w.t})) {
  const incline = inclineGrade(w.t.incline);
  if (incline === undefined) throw Error('Letenský tunel nemá číselný tag incline');
  sections.push(...modelProfile(w.pts, terrain, widthOf(w.t, w.cls), ways, undefined, [], { length: 426, incline }));
}

// Jeden profil mezi portály, průběžné staničení i přes změnu OSM way.
for (const { ways: ids, levels } of bores) {
  const chain = ids.map(id => ways.find(w => w.id === id));
  const axis = chain.flatMap((w,i) => i ? w.pts.slice(1) : w.pts);
  const mrazovka = [792303863,863265332].includes(ids[0]);
  const lowPoint = mrazovka ? {distance:260, depth:12, fromEnd:ids[0] === 792303863} : undefined;
  // Kontrolní řezy Blanky mají sledovat oba okraje i za změnou počtu pruhů.
  // Každý úsek končí v jednom bodě osy, společný uzel cest se nezapočítá dvakrát.
  const width = blanka
    ? chain.flatMap(w => Array(w.pts.length - 1).fill(graphWidth(w.id, widthOf(w.t, w.cls))))
    : widthOf(chain[0].t, 'trunk');
  ringSections.set(ids[0], modelProfile(axis, terrain, width, ways.filter(w => !ringIds.has(w.id)),
    lowPoint, levels?.map(([id,y]) => ({ key:'tube:' + id, y }))));
  for (const [i,w] of chain.entries()) {
    w.tube = ids[0];
    if (i) Object.assign(w.pts[0], chain[i-1].pts.at(-1));
  }
}

// ---------- uzly grafu ----------
const use = new Map();
for (const w of ways) {
  w.pts.forEach((p, i) => {
    const extraUse = i === 0 || i === w.pts.length - 1 || p.profileNode ? 2 : 1;
    use.set(p.k, (use.get(p.k) ?? 0) + extraUse);
  });
}
const isGraphNode = (k) => (use.get(k) ?? 0) >= 2 || nodeTags.has(k);
const nodeIndex = new Map();
const nodeList = [];
const addNode = (p) => {
  if (!nodeIndex.has(p.k)) { nodeIndex.set(p.k, -1); nodeList.push({ k: p.k, x: p.x, z: p.z, flags: nodeFlagsOf(nodeTags.get(p.k)) | (kerbs.has(p.k) ? NODE.KERB : 0) }); }
};
for (const w of ways) for (const p of w.pts) if (isGraphNode(p.k)) addNode(p);
// rozdělení cest na hrany (uzavřená cesta s jediným uzlem dostane uzel v polovině)
const rawEdges = [];
for (const w of ways) {
  let start = 0;
  const pts = w.pts;
  const cut = [];
  for (let i = 0; i < pts.length; i++) if (i === 0 || i === pts.length - 1 || isGraphNode(pts[i].k)) cut.push(i);
  for (let c = 1; c < cut.length; c++) {
    const i0 = cut[c - 1], i1 = cut[c];
    if (pts[i0].k === pts[i1].k) {
      if (i1 - i0 < 3) continue;
      const mid = (i0 + i1) >> 1;
      addNode(pts[mid]);
      rawEdges.push({ w, i0, i1: mid }, { w, i0: mid, i1 });
    } else rawEdges.push({ w, i0, i1 });
    start = i1;
  }
  void start;
}
nodeList.sort((a, b) => {
  const ta = Math.floor(a.z / 500) - Math.floor(b.z / 500) || Math.floor(a.x / 500) - Math.floor(b.x / 500);
  return ta || a.z - b.z || a.x - b.x || (a.k < b.k ? -1 : a.k > b.k ? 1 : 0);
});
nodeList.forEach((n, i) => nodeIndex.set(n.k, i));
// Značení cesty přechodu má přednost před uzlem na silnici, kterou kříží.
{
  const onRoad = new Set(ways.filter((w) => CAR.has(w.cls)).flatMap((w) => w.pts.map((p) => p.k)));
  for (const w of ways) {
    const unmarked = w.cls === 'crossing' ? unmarkedCrossing(w.t) : null;
    if (unmarked === null) continue;
    for (const p of w.pts) {
      const n = onRoad.has(p.k) ? nodeList[nodeIndex.get(p.k)] : undefined;
      if (n) n.flags = unmarked ? n.flags | NODE.UNMARKED : n.flags & ~NODE.UNMARKED;
    }
  }
  // Cesta bez údaje o značení ho převezme z uzlů na silnici, jinak by měla zebru bez dopravních značek.
  for (const w of ways) if (w.cls === 'crossing' && unmarkedCrossing(w.t) === null) {
    const nodes = w.pts.filter((p) => onRoad.has(p.k)).map((p) => nodeList[nodeIndex.get(p.k)].flags).filter((f) => f & NODE.CROSSING);
    if (nodes.length && nodes.every((f) => f & NODE.UNMARKED)) w.unmarked = true;
  }
}

// ---------- tabulka cest ----------
const usedWays = [...new Set(rawEdges.map((e) => e.w))].sort((a, b) => a.id - b.id || a.pts[0].x - b.pts[0].x || a.pts[0].z - b.pts[0].z);
const wayIndex = new Map(usedWays.map((w, i) => [w, i]));
const names = [];
const nameIdx = new Map();
const nameOf = (s) => {
  if (!s) return -1;
  let i = nameIdx.get(s);
  if (i === undefined) { i = names.length; names.push(s); nameIdx.set(s, i); }
  return i;
};
const lineOf = (w) => w.pts.flatMap((p) => [p.x, p.z]);
const paths = footways(ways.map((w) => ({ p: lineOf(w), t: w.t })));
const wayRecs = usedWays.map((w) => {
  const t = w.t, cls = w.cls;
  let flags = sidewalks(t, cls);
  // kde OSM vede chodník zvlášť, dopočítaný by ležel vedle něj podruhé
  if (flags && CARRIAGE.has(cls) && !VERIFIED_WAYS.has(w.id)) {
    const mapped = mappedWalks(lineOf(w), widthOf(t, cls), paths);
    if (mapped.left !== undefined) flags &= ~WAY.SIDEWALK_L;
    if (mapped.right !== undefined) flags &= ~WAY.SIDEWALK_R;
  }
  if (w.oneway) flags |= WAY.ONEWAY;
  if (t.railway === 'tram' || t.embedded_rails === 'tram') flags |= WAY.TRAM;
  if (t.bridge && t.bridge !== 'no') flags |= WAY.BRIDGE;
  if (cls === 'crossing') flags |= w.unmarked || unmarkedCrossing(t) ? WAY.UNMARKED : 0;
  else if (t.junction === 'roundabout' || t.junction === 'circular') flags |= WAY.ROUNDABOUT;
  if (t.lit === 'yes') flags |= WAY.LIT;
  if (AI.has(cls) && w.acc.car) flags |= WAY.AI;
  return {
    id: w.id, cls: CLS[cls], lanes: lanesOf(t, cls, w.oneway), speed: Math.min(130, parseMaxspeed(t.maxspeed) ?? SPEED[cls] ?? 5),
    limit: legalRoadLimit(t.maxspeed, cls, t.motorroad === 'yes' || t.motorroad === 'designated'),
    w: graphWidth(w.id, widthOf(t, cls)), flags, surf: surfaceOf(t, cls), name: nameOf(t.name),
  };
});

// ---------- hrany ----------
const edges = rawEdges.map(({ w, i0, i1 }) => {
  const a = nodeIndex.get(w.pts[i0].k), b = nodeIndex.get(w.pts[i1].k);
  const shape = [];
  for (let i = i0 + 1; i < i1; i++) shape.push(w.pts[i].x, w.pts[i].z);
  const { car, foot, bike } = w.acc;
  let flags = bike ? bicycleDirections(w.t, w.oneway) : 0;
  if (car && w.oneway !== -1) flags |= EDGE.CAR_F;
  if (car && w.oneway !== 1) flags |= EDGE.CAR_B;
  if (foot) flags |= EDGE.FOOT;
  if (w.t.bridge && w.t.bridge !== 'no') flags |= EDGE.BRIDGE;
  // semafor platí pro vozidla přijíždějící k uzlu (traffic_signals:direction vůči směru cesty)
  if (car) {
    const sig = (k) => { const t = nodeTags.get(k); return t && (t.highway === 'traffic_signals' || t.crossing === 'traffic_signals') ? (t['traffic_signals:direction'] ?? t.direction ?? '') : null; };
    const sb = sig(w.pts[i1].k), sa = sig(w.pts[i0].k);
    if (sb !== null && sb !== 'backward') flags |= EDGE.SIG_B;
    if (sa !== null && sa !== 'forward') flags |= EDGE.SIG_A;
  }
  const p = w.pts[i0], q = w.pts[i1];
  const tunnel = p.floor === undefined ? undefined : {
    tube:w.tube ?? w.id, s0:p.station, s1:q.station, y0:p.floor, y1:q.floor,
    g0:p.grade ?? (q.floor-p.floor)/(q.station-p.station),
    g1:q.grade ?? (q.floor-p.floor)/(q.station-p.station),
  };
  return { a, b, way: wayIndex.get(w), flags, shape, tunnel };
}).filter((e) => e.a !== e.b || e.shape.length >= 4);
edges.sort((p, q) => p.a - q.a || p.b - q.b || p.way - q.way || (p.shape[0] ?? 0) - (q.shape[0] ?? 0) || (p.shape[1] ?? 0) - (q.shape[1] ?? 0));

await mkdir(OUT, { recursive: true });
const bytes = writeRoads(path.join(OUT, 'roads.bin'), { names, ways: wayRecs, nodes: nodeList, edges });
for (const [id,rows] of ringSections) await writeFile(path.join(OUT, 'okruh-' + id + '.csv'), rows.join('\n') + '\n');
if (letnaModel) await writeFile(path.join(OUT, 'letna-rez.csv'), sections.join('\n') + '\n');

const cnt = (f) => edges.filter((e) => e.flags & f).length;
const signals = nodeList.filter((n) => n.flags & NODE.SIGNAL).length;
const crossings = nodeList.filter((n) => n.flags & NODE.CROSSING).length;
console.log(`[roads] cesty ${wayRecs.length}, uzly ${nodeList.length} (semafory ${signals}, přechody ${crossings}), hrany ${edges.length} (auto ${cnt(EDGE.CAR_F | EDGE.CAR_B)}, kolo ${cnt(EDGE.BIKE_F | EDGE.BIKE_B)}, pěší ${cnt(EDGE.FOOT)}), názvy ${names.length}`);
console.log(`[roads] roads.bin ${(bytes.length / 1e6).toFixed(2)} MB před zabalením${extra.length ? '' : ' (bez osm-nodes.json: semafory jen z osm.json)'}; povrchy: ${SURFACES.map((s, i) => `${s} ${wayRecs.filter((w) => w.surf === i).length}`).join(', ')}`);
