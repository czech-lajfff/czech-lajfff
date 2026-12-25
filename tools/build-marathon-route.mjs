// Offline sestavení trasy maratonu po ulicích silničního grafu z OpenStreetMap (ODbL).
// Vstupem je jen pořadí ulic níže; žádné GPX ani souřadnice trati pořadatele se nepoužívají.
// Ulice jsou z veřejného seznamu uzavírek ročníku 2026, pořadí je odvozené z časů uzavírek a z kilometrů známých míst:
// https://www.runczech.com/en/events/vodafone-prague-marathon-2026/traffic-info-vodafone-prague-marathon-2026
// https://www.runczech.com/en/events/vodafone-prague-marathon-2026/course-description
// Dvě obrátky (Podolí a Smíchov) popis neuvádí; jejich poloha je zvolená tak, aby vyšla délka maratonu.
// Výsledek je proto přibližná trasa, ne oficiální trať.
// Spuštění: npx vite-node tools/build-marathon-route.mjs [--spacing 8] [--out soubor]
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { EDGE } from '../src/data/roadCodec.mjs';
import { unpackRoadsSync } from '../src/data/roadPack.mjs';
import { decodeBase } from '../src/data/worldCodec.mjs';
import { RoadGraph } from '../src/roads/RoadGraph.ts';
import { pointInRing } from '../src/core/util.ts';
import { toLocal } from './lib/proj.mjs';
import { readRoads } from './lib/road-files.mjs';

const arg = (name) => {
  const i = process.argv.indexOf(`--${name}`);
  return i < 0 ? null : process.argv[i + 1];
};
const outPath = arg('out') ?? 'src/data/marathonRoute.json';
const spacing = Number(arg('spacing') ?? 8);
if (!Number.isFinite(spacing) || spacing < 2) throw new Error('Rozestup --spacing musí být alespoň 2 m.');

const OFFICIAL_KM = 42.195;
const START = [50.08745, 14.42075]; // Staroměstské náměstí
// křižovatky, přes které vede jen celá ulice (jinak by stačilo dotknout se jejího začátku)
const PRASNA_BRANA = [50.08718, 14.42809];
const ZBOROVSKA_LIDICKA = [50.07256, 14.40835];
const SEKANINOVA_JAROMIROVA = [50.06543, 14.43355];
const TURN_PODOLI = [50.0507, 14.4162];
const TURN_SMICHOV = [50.0527, 14.4100];
const TESNOV = [50.0940, 14.4384];
const GAPS = [
  [[50.06366, 14.41611], [50.06333, 14.41622]],
  [[50.09394, 14.43738], [50.09398, 14.43689]],
];
/** severní část, běží se dvakrát: z Mánesova mostu přes Holešovice, Libeň a Karlín zpět na Staroměstské náměstí */
const NORTH = ['Mánesův most', 'Kosárkovo nábřeží', 'nábřeží Edvarda Beneše', 'nábřeží Kapitána Jaroše', 'Bubenské nábřeží',
  'Komunardů', 'Jateční', 'Jankovcova', 'Libeňský most', 'Štorchova', 'Voctářova', 'Rohanské nábřeží', TESNOV,
  'nábřeží Ludvíka Svobody', 'Dvořákovo nábřeží', 'Pařížská', 'Staroměstské náměstí'];
/** řetězec = ulice, kterou trasa musí projít; dvojice = bod, ke kterému musí doběhnout */
const COURSE = [
  'Staroměstské náměstí', 'Pařížská', 'Čechův most', 'nábřeží Edvarda Beneše', 'Klárov', 'Valdštejnská', 'Tomášská',
  'Malostranské náměstí', 'Mostecká', 'Karlův most', 'Křižovnická', ...NORTH,
  'Celetná', PRASNA_BRANA, 'Na příkopě', '28. října', 'Národní', 'Masarykovo nábřeží', 'Jiráskův most',
  'Dienzenhoferovy sady', 'Zborovská', ZBOROVSKA_LIDICKA, 'Lidická',
  'Palackého most', 'Rašínovo nábřeží', 'Svobodova', 'Na slupi', 'Sekaninova', SEKANINOVA_JAROMIROVA, 'Jaromírova', 'Na slupi', 'Svobodova',
  'Rašínovo nábřeží', 'Podolské nábřeží', TURN_PODOLI, 'Podolské nábřeží', 'Rašínovo nábřeží', 'Palackého most', 'Lidická',
  'Svornosti', 'Strakonická', TURN_SMICHOV, 'Strakonická', 'Hořejší nábřeží', 'Janáčkovo nábřeží', 'most Legií',
  'Smetanovo nábřeží', 'Křižovnická', ...NORTH, START,
];

const roadsBytes = unpackRoadsSync(readFileSync('public/data/roads.bin')); // otisk platí pro rozbalený graf
const graph = new RoadGraph(readRoads());
const base = decodeBase(readFileSync('public/data/world/base.bin'));
const { a: A, b: B, len: LEN, flags: FLAGS } = graph.d.edges;
const lower = (s) => s.toLocaleLowerCase('cs');
const listed = new Set(COURSE.filter((c) => typeof c === 'string').map(lower));
const names = graph.d.names.map(lower);
const nameId = new Int32Array(graph.edgeCount), weight = new Float64Array(graph.edgeCount);
const FOOTWAYS = new Set(['footway', 'path', 'steps', 'cycleway', 'crossing']);
for (let e = 0; e < graph.edgeCount; e++) {
  nameId[e] = graph.d.ways.name[graph.d.edges.way[e]];
  if (!graph.allowed(e, true, 'foot')) { weight[e] = Infinity; continue; }
  // závod běží po vozovce: ulice mimo seznam a chodníky jen jako krátké spojky
  weight[e] = LEN[e] * (nameId[e] < 0 ? 2 : listed.has(names[nameId[e]]) ? 1.4 : 4) * (graph.className(e) === 'steps' ? 5 : FOOTWAYS.has(graph.className(e)) ? 1.5 : 1);
}

// Místa, kde pěší graf chybí (Vyšehradský tunel, podjezd Hlávkova mostu): dva konce do 40 m od sebe spojuje přímá mezera.
const gaps = new Map(), { x: X, z: Z } = graph.d.nodes;
for (const ends of GAPS) {
  const [n, m] = ends.map((latLon) => {
    const p = graph.nearest(...toLocal(...latLon), 'foot', 5);
    if (!p) throw new Error(`U mezery ${latLon.join(', ')} není pěší hrana.`);
    return p.s < LEN[p.edge] / 2 ? A[p.edge] : B[p.edge];
  });
  const d = Math.hypot(X[n] - X[m], Z[n] - Z[m]);
  if (d > 40) throw new Error(`Mezera ${ends.join(' – ')} měří ${d.toFixed(1)} m.`);
  for (const [from, to] of [[n, m], [m, n]]) gaps.set(from, [...(gaps.get(from) ?? []), { to, d }]);
}

class Heap {
  k = []; v = [];
  push(key, val) {
    let i = this.k.length;
    while (i) { const p = (i - 1) >> 1; if (this.k[p] <= key) break; this.k[i] = this.k[p]; this.v[i] = this.v[p]; i = p; }
    this.k[i] = key; this.v[i] = val;
  }
  pop() {
    const val = this.v[0], key = this.k.pop(), last = this.v.pop(), n = this.k.length;
    for (let i = 0; n;) {
      let c = i * 2 + 1;
      if (c + 1 < n && this.k[c + 1] < this.k[c]) c++;
      if (c >= n || this.k[c] >= key) { this.k[i] = key; this.v[i] = last; break; }
      this.k[i] = this.k[c]; this.v[i] = this.v[c]; i = c;
    }
    return val;
  }
}

const N = graph.nodeCount;
const nodeNear = (latLon) => {
  const [x, z] = toLocal(...latLon), p = graph.nearest(x, z, 'foot', 250, (e) => !FOOTWAYS.has(graph.className(e)) && listed.has(lower(graph.nameOf(e) ?? '')));
  if (!p) throw new Error(`Bod ${latLon.join(', ')} nemá v okolí ulici.`);
  return p.s < LEN[p.edge] / 2 ? A[p.edge] : B[p.edge];
};

// Dijkstra po vrstvách: stav n = ulice ještě neprošlá, n + N = prošlá. Další vrstva začíná v uzlech, kde je ulice hotová.
let entry = new Float64Array(N).fill(Infinity);
entry[nodeNear(START)] = 0;
const layers = [];
for (const step of COURSE) {
  const target = typeof step === 'string' ? -1 : nodeNear(step);
  const wanted = typeof step === 'string' ? lower(step) : null;
  if (wanted && !names.includes(wanted)) throw new Error(`Ulice „${step}“ v grafu není.`);
  const dist = new Float64Array(N * 2).fill(Infinity), parent = new Int32Array(N * 2).fill(-1), via = new Int32Array(N * 2), heap = new Heap();
  for (let n = 0; n < N; n++) if (entry[n] < Infinity) { dist[n] = entry[n]; heap.push(entry[n], n); }
  const settled = new Uint8Array(N * 2);
  while (heap.k.length) {
    const state = heap.pop();
    if (settled[state]) continue;
    settled[state] = 1;
    const n = state % N, done = state >= N;
    if (n === target) break;
    if (!done) for (const { to, d } of gaps.get(n) ?? []) {
      const cost = dist[state] + d;
      if (cost < dist[to]) { dist[to] = cost; parent[to] = state; via[to] = -1; heap.push(cost, to); }
    }
    for (let k = graph.adjStart[n]; k < graph.adjStart[n + 1]; k++) {
      const e = graph.adjEdge[k], on = wanted !== null && nameId[e] >= 0 && names[nameId[e]] === wanted;
      if (weight[e] === Infinity || (done && !on)) continue;
      const cost = dist[state] + (on ? LEN[e] * (FOOTWAYS.has(graph.className(e)) ? 2 : 1) : weight[e]);
      const next = (A[e] === n ? B[e] : A[e]) + (on ? N : 0);
      if (cost < dist[next]) { dist[next] = cost; parent[next] = state; via[next] = e; heap.push(cost, next); }
    }
  }
  layers.push({ parent, via });
  entry = new Float64Array(N).fill(Infinity);
  if (target >= 0) entry[target] = dist[target]; else entry.set(dist.subarray(N));
  if (!entry.some((v) => v < Infinity)) throw new Error(`Na „${step}“ se nedá pěšky navázat.`);
}

// zpětný průchod vrstvami
const path = [];
let node = nodeNear(START);
for (let i = COURSE.length - 1; i >= 0; i--) {
  const { parent, via } = layers[i];
  let state = node + (typeof COURSE[i] === 'string' ? N : 0);
  while (parent[state] >= 0) {
    const e = via[state];
    path.push({ e, forward: e >= 0 && B[e] === state % N });
    state = parent[state];
  }
  node = state % N;
}
path.reverse();

// vzorky po pevném rozestupu a vždy v uzlu, aby zatáčky zůstaly na ulici
const wet = (x, z) => base.water.some((area) => pointInRing(x, z, area.p) && !(area.holes ?? []).some((h) => pointInRing(x, z, h)));
const samples = [], pts = [], streets = [];
let courseM = 0, fresh = true;
for (const { e, forward } of path) {
  if (e < 0) { fresh = true; continue; } // za mezerou začni přesně v uzlu
  const n = Math.max(1, Math.ceil(LEN[e] / spacing));
  for (let j = fresh ? 0 : 1; j <= n; j++) {
    // zaokrouhlení dolů: vzorek nesmí přesáhnout konec hrany
    const s = Math.floor((forward ? j / n : 1 - j / n) * LEN[e] * 10), p = graph.pointAt(e, s / 10);
    if (wet(p.x, p.z) && !(FLAGS[e] & EDGE.BRIDGE)) throw new Error(`Vzorek nad vodou není na mostě (${p.x.toFixed(1)}, ${p.z.toFixed(1)}).`);
    samples.push([e, s]); pts.push(p);
  }
  fresh = false;
  const name = graph.nameOf(e) ?? '–';
  if (streets.at(-1)?.name !== name) streets.push({ name, from: courseM, len: 0 });
  streets.at(-1).len += LEN[e]; courseM += LEN[e];
}
let graphDistance = 0, maxGap = 0;
for (let i = 1; i < pts.length; i++) {
  const d = Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
  graphDistance += d; maxGap = Math.max(maxGap, d);
}
const hash = createHash('sha256').update(roadsBytes).digest('hex');
writeFileSync(outPath, `${JSON.stringify({
  version: 1,
  graphSha256: hash,
  source: 'Přibližná trasa sestavená po ulicích z OpenStreetMap (ODbL) podle veřejného seznamu uzavírek 2026; není to oficiální trať',
  officialDistanceKm: OFFICIAL_KM,
  sampleSpacingM: spacing,
  graphDistanceM: Number(graphDistance.toFixed(2)),
  maxSampleGapM: Number(maxGap.toFixed(2)),
  // [index hrany v public/data/roads.bin, vzdálenost s od uzlu a v decimetrech]
  samples,
})}\n`);
if (process.argv.includes('--verbose')) for (const s of streets) console.log(`${(s.from / 1000).toFixed(2).padStart(6)} km  ${s.name} (${s.len.toFixed(0)} m)`);
console.log(`Trasa: ${samples.length} vzorků, ${(graphDistance / 1000).toFixed(3)} km (odchylka ${(graphDistance / 1000 - OFFICIAL_KM).toFixed(3)} km), největší rozestup ${maxGap.toFixed(1)} m.`);
