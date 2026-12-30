// Původ dat a ověření proti #639: docs/IPR-STEFANIK-POVRCHY.md.
import type { BufferGeometry } from 'three';
import type { BaseData, RailRec, RoadRec } from '../data/types';
import { WAY } from '../data/roadCodec.mjs';
import { bounds, intersects, offsetEdge, partition, pointsOf, type Point } from '../roads/platformProfile';
import { Buf, buildRoadGround, FIXED_ZEBRA, KIND, RAIL_HEAD, roadCode, trackLine, type RoadGeo, type RoadTileInput } from '../roads/roadGeometry';
import { curveTracks } from '../roads/trackCurve';
import { stefanikAxis as axis, stefanikPlan as plan } from './stefanikProfile';
import { stefanikApproaches } from './stefanikApproaches';

// Celá sada, nikoli výběr podle polohy či názvu. Pěší a obslužné osy jsou
// součástí kontroly desky, ne další asfalt nad vozovkou nebo tratí.
const main = [905486584, 905531150, 905531149, 144075033, 128721101, 941507322];
const bridge = [...main, 905438639, 905438631, 141493866, 141493871, 39481035, 106516487,
  144075031, 416050980, 905486583, 905531148, 1488761474];
const crossings = [375062135, 375062144, 904256662, 905438645, 1377439267];
const approaches = [
  ...crossings,
  905486581, 905525695, 905486574, 905486586, 905486587, 905438642,
  4086162, 4086164, 4646433, 22897803, 115721668, 135704733, 904197386, 904256663,
  905438641, 905438643, 905486588, 905486589, 905486590, 905486591, 905486592,
  905486594, 905525705, 905525706, 954423496, 954423497, 1118724581,
];

function hash(values: number[]) {
  let h = 2166136261;
  for (const n of values) h = Math.imul(h ^ Math.round(n * 1000), 16777619);
  return h >>> 0;
}

function lines(roads: RoadRec[], rails: RailRec[], base: boolean) {
  const ids = base ? bridge : bridge.concat(approaches);
  const selected = roads.filter(r => ids.includes(r.id));
  // Z #624 potřebujeme jen potvrzení identity, nikoliv výškový dotaz.
  const check = stefanikApproaches({ stefanikDeckAt: () => null })!;
  const tracks = rails.filter(r => (!base || r.bridge) && check.rail(r));
  const all: (RoadRec | RailRec)[] = [...selected, ...tracks];
  // FNV-1a v pořadí binárního vstupu (souřadnice v mm). Otisky souborů v protokolu.
  const signature = hash(all.flatMap(r => [r.id, ...Array.from(r.t, c => c.charCodeAt(0)),
    r.bridge ?? 0, r.tunnel ?? 0, 'w' in r ? r.w : 0, 'w' in r ? r.layer ?? 0 : 0, ...r.p]));
  if (signature !== (base ? 1272497661 : 2994510183)) throw Error('Neznámé osy Štefánikova mostu: ' + signature);
  return { selected, tracks };
}

export function stefanikSurfaceIds(data: Pick<BaseData, 'bridges' | 'bridgeRails'>) {
  const { selected, tracks } = lines(data.bridges, data.bridgeRails, true);
  return new Set([...selected, ...tracks].map(r => r.id));
}

// Konvexní části půdorysu #639. Odebíráme je jen z potvrzených horních
// pásů workeru. Zejména 22897804 a 106516486 pod okrajem zůstávají dole.
function footprint() {
  const { south, widen, wide, halfWidth: h, headWidth: w, side, skew, bank, north } = plan;
  const strip = (a: number, b: number, l: number, r = l) =>
    [axis.point(a, -l), axis.point(a, l), axis.point(b, r), axis.point(b, -r)];
  const end = (u: number) => axis.point(north + skew * u, u);
  return [strip(south, widen, h), strip(widen, wide, h, w),
    [axis.point(wide, -side), axis.point(wide, w), end(w), end(-side)],
    [axis.point(bank + skew * w, w), axis.point(bank + skew * side, side), end(side), end(w)]];
}
const cuts = footprint().map(p => ({ p, box: bounds(p) }));

// Vně ponechat interpolaci skutečných trojúhelníků včetně výšky,
// podélné fáze a masky; nedotazovat se znovu na výšku terénu.
function appendOutside(base: RoadGeo | null, upper: RoadGeo): RoadGeo {
  const b = new Buf();
  if (base) {
    b.pos = Array.from(base.position); b.col = Array.from(base.color); b.idx = Array.from(base.index);
    b.road = Array.from(base.road); b.mask = Array.from(base.mask); b.lane = Array.from(base.lane);
  }
  const { index, position, road, mask, lane, color } = upper;
  const xy = (v: number[]): Point => [v[0], v[1]];
  for (let i = 0; i < index.length; i += 3) {
    const j = index[i], kind = road[4 * j + 3] >> 8;
    const poly = [j, index[i + 1], index[i + 2]].map(k => [
      position[3*k], position[3*k+2], position[3*k+1], road[4*k], road[4*k+1], mask[k],
    ]);
    let pieces = [poly];
    if (kind !== KIND.curb && kind !== KIND.sidewalk && kind !== KIND.mosaic) {
      for (const cut of cuts) pieces = pieces.flatMap(p => !intersects(bounds(p.map(xy)), cut.box) ? [p]
        : partition(p, cut.p, xy, (a, c, t) => a.map((v, k) => v + (c[k] - v) * t)).outside);
    }
    // Na desce začíná nátěr přímo v počátku cesty (setLineDash níže).
    // Ultra nesmí na zbytku přechodu posouvat pruhy podle délky jednotlivých trojúhelníků.
    const code = kind === KIND.zebra ? road[4*j+3] | FIXED_ZEBRA : road[4*j+3];
    for (const p of pieces) {
      const vs = p.map(([x, z, y, u, s, m]) => b.v(x, y, z, [color[3*j], color[3*j+1], color[3*j+2]],
        u, s, road[4*j+2], code, m / 255, lane[j]));
      for (let k = 2; k < vs.length; k++) b.idx.push(vs[0], vs[k - 1], vs[k]);
    }
  }
  return finish(b);
}

function finish(b: Buf): RoadGeo {
  return { position: new Float32Array(b.pos), color: new Uint8Array(b.col), road: new Float32Array(b.road),
    mask: new Uint8Array(b.mask), lane: new Uint16Array(b.lane), index: new Uint32Array(b.idx) };
}

type Stroke = { path: Point[]; width: number; dash?: boolean };
export interface SurfacePaint {
  asphalt: Stroke[];
  zebras: Point[][];
  lanes: Stroke[];
  paint: Point[][];
  rails: Point[][];
}

/** Vstup těsně před buildRoadGround, pouze dlaždice 0,-2 a osazená deska.
 * Při neshodě zahodit pokus jako celek, nevyřazovat původní most. */
function splitStefanik(input: RoadTileInput) {
  const { rect, roads, rails, stops, arrows = [] } = input;
  if (rect.minX !== 0 || rect.minZ !== -1000) throw Error('Jiná dlaždice.');
  const { selected, tracks } = lines(roads, rails, false);
  // U značek už není ID cesty. Vyžadujeme shodu úplných parametrů všech
  // 12 stopčar a 4 šipek včetně té, která zasahuje za severní hranu.
  function near({ x, z }: { x: number; z: number }) {
    const s = axis.station(x, z), u = axis.lateral(x, z);
    return s >= -32 && s - plan.skew * u <= 292 && Math.abs(u) < (s < 235 ? 18 : 98);
  }
  const marks = stops.filter(near), turns = arrows.filter(near);
  const signature = hash([...marks.flatMap(m => [m.x, m.z, m.h, m.u0, m.u1]),
    ...turns.flatMap(a => [a.x, a.z, a.h, a.width, a.turns])]);
  if (signature !== 4218415779) throw Error('Změněné značení: ' + signature);
  // Obě skupiny vidí všechny koleje, aby chodník předmostí nezasahoval do průjezdu tramvaje.
  const edgeRails = [...rails, ...input.edgeRails ?? []];
  // Kreslit po stejných obloucích jako trať ve městě. Osy z OSM zůstávají pro kontrolu otisku, desku i jízdu.
  const curved = curveTracks(rails, new Set(tracks)), smooth = curved.filter((_, i) => tracks.includes(rails[i]));
  // Pokračování výhybky na nábřeží patří do stejného výpočtu překryvů a výšek
  // jako její odbočky. Na desku nezasahuje, do malby mostovky je nepřidáváme.
  const exits = rails.filter(r => r.id === 1019203425 || r.id === 1019203426);
  // Zídky a mezery mezi pásy u předmostí tvoří ulice z obou skupin dohromady.
  // Metrové výplně mezi pásy jinak prorůstají šikmým lícem přes kolejnice i zebru.
  const fill = [new Buf(), new Buf(), new Buf(), new Buf()];
  // Pěšina končí v ose zebry. Dlažbu ukončit už u obruby, aby její
  // šikmý roh nevyčníval do asfaltu. Pěší graf zůstává spojený.
  const lower = roads.filter(r => !selected.includes(r)).map(r => {
    if (r.id !== 39481033 || r.p.length !== 6 || Math.hypot(r.p[4] - 402, r.p[5] + 900.3) > 0.01) return r;
    const p = r.p.slice();
    p[4] = (p[2] + p[4]) / 2;
    p[5] = (p[3] + p[5]) / 2;
    return { ...r, p };
  });
  const ground = buildRoadGround({ ...input, edgeRails,
    deckFill: (rect, q) => cuts.some(c => intersects(rect, c.box)) ? fill[q] : undefined, closing: { roads, rails: curved }, roads: lower,
    rails: rails.filter(r => !tracks.includes(r) && !exits.includes(r)), stops: stops.filter(m => !near(m)), arrows: arrows.filter(a => !near(a)) });
  const upper = { ...input, edgeRails, closing: null, roads: selected, rails: tracks, stops: marks, arrows: turns, crossings: [], platforms: [] };
  const rest = buildRoadGround({ ...upper, rails: [...smooth, ...exits] });
  for (const [q, buf] of fill.entries()) if (buf.idx.length) rest[q] = joinRoads(finish(buf), rest[q]);
  const surface: SurfacePaint = { asphalt: [], zebras: [], lanes: [], paint: [], rails: [] };
  // Použít stejné obrysy, včetně hrotů šipek a zkrácení stopčar.
  for (const g of buildRoadGround({ ...upper, roads: [], rails: [], grid: undefined, height: () => 0 })) {
    if (!g) continue;
    for (let i = 0; i < g.index.length; i += 3) surface.paint.push([0, 1, 2].map(j => {
      const v = 3 * g.index[i + j];
      return [g.position[v], g.position[v + 2]];
    }));
  }
  for (const r of selected) {
    const path = pointsOf(r.p), a = input.way(r.id);
    // V dlaždici jsou i tři mostní díly přechodu jako footway.
    // Druh crossing pochází ze silničního grafu, ne z RoadRec.
    if (a?.cls === 'crossing') {
      if (!(a.flags & WAY.UNMARKED)) surface.zebras.push(path);
      continue;
    }
    if (r.bridge && !main.includes(r.id)) continue;
    surface.asphalt.push({ path, width: r.w });
    if (!a || !(a.flags & WAY.ONEWAY)) continue;
    const hw = r.w / 2, bike = a.paint?.cycle === 2 ? Math.min(1.45, hw * 0.3) : 0;
    if (bike) surface.lanes.push({ path: offsetEdge(path, hw - bike), width: 0.13 });
    for (let i = 1; i < a.lanes; i++) surface.lanes.push({
      path: offsetEdge(path, -hw + i * (r.w - bike) / a.lanes), width: 0.13, dash: true,
    });
  }
  // Společné lože mezi vozovkami až k výhybkám. Jednotlivé pásy
  // odvozené od os při rozbíhání kolejí nechávaly uprostřed klín betonu.
  surface.asphalt.push({ path: [axis.point(plan.south, 0), axis.point(plan.wide, 0)], width: 7 });
  // Dvě normály v témže uzlu OSM se na výhybce liší. Spojit hlavy
  // téhož uzlu, ne libovolné blízké kolejnice, a nepohnout celou úsečkou.
  const ends = new Map<string, { line: Point[]; first: boolean; p: Point }[]>();
  for (const r of smooth) {
    const path = pointsOf(trackLine(r));
    // Na východní zebře mezi okrajem lože a vozovkou zbývá asi 10 cm
    // průhledného plátna. Na obou větvích v uzlu přetáhnout asfalt přes spáru.
    const crossing = [path[0], path[path.length - 1]].some(([x, z]) => Math.hypot(x - 405.5, z + 888.4) < 0.01);
    surface.asphalt.push({ path, width: crossing ? 3.4 : 3 });
    for (const side of [-1, 1]) {
      const line = offsetEdge(path, side * 0.7175);
      surface.rails.push(line);
      for (const i of [0, path.length - 1]) {
        const key = path[i].join(',');
        const group = ends.get(key) ?? [];
        group.push({ line, first: i === 0, p: line[i] });
        ends.set(key, group);
      }
    }
  }
  for (const group of ends.values()) for (const { line, first, p } of group) {
    const same = group.filter(v => Math.hypot(p[0] - v.p[0], p[1] - v.p[1]) < 0.4);
    if (same.length < 2) continue;
    const mean = (k: number) => same.reduce((s, v) => s + v.p[k], 0) / same.length;
    const joint: Point = [mean(0), mean(1)];
    if (first) line.unshift(joint);
    else line.push(joint);
  }
  return { surface, ground, rest };
}

export function stefanikRoadSurface(input: RoadTileInput) {
  const { surface, ground, rest } = splitStefanik(input);
  return { surface, ground: rest.map((g, i) => g ? appendOutside(ground[i], g) : ground[i]) };
}

/** o kolik smí pěší pás čnít nad mostovku, aby to byl ještě obrubník (m) */
const OVER_CURB = 0.25;

/**
 * Pěší pásy z předmostí zůstávají ve výšce ulice i tam, kde kryt desky leží o půl metru níž; kresbou
 * pak procházely lampy i postavy. V půdorysu desky se odříznou, chodí se tam po krytu.
 */
export function stefanikUncovered(g: RoadGeo, deckAt: (x: number, z: number) => number | null): RoadGeo {
  const { position, road, mask, lane, color, index } = g;
  const b = new Buf();
  b.pos = Array.from(position); b.col = Array.from(color);
  b.road = Array.from(road); b.mask = Array.from(mask); b.lane = Array.from(lane);
  const xy = (v: number[]): Point => [v[0], v[1]];
  let changed = false;
  // část nad deskou: rozhoduje nejvyšší roh, výška krytu se bere kousek dovnitř od něj (na hraně deska nemusí odpovědět)
  const high = (p: number[][]) => {
    const cx = p.reduce((s, v) => s + v[0], 0) / p.length, cz = p.reduce((s, v) => s + v[1], 0) / p.length;
    return p.some(([x, z, y]) => y - (deckAt(x + (cx - x) * 0.02, z + (cz - z) * 0.02) ?? Infinity) > OVER_CURB);
  };
  const lerp = (a: number[], c: number[], t: number) => a.map((v, k) => v + (c[k] - v) * t);
  for (let i = 0; i < index.length; i += 3) {
    const ids = [index[i], index[i + 1], index[i + 2]], j = ids[0], kind = road[4 * j + 3] >> 8;
    if (kind !== KIND.sidewalk && kind !== KIND.footway && kind !== KIND.mosaic) {
      b.idx.push(...ids);
      continue;
    }
    // o ořezu rozhoduje překryv plochy s deskou, ne těžiště: velký trojúhelník na ni zasahuje i jen rohem
    let pieces = [ids.map(k => [position[3*k], position[3*k+2], position[3*k+1], road[4*k], road[4*k+1], mask[k]])];
    const kept: number[][][] = [];
    let dropped = false;
    for (const cut of cuts) pieces = pieces.flatMap(p => {
      if (!intersects(bounds(p.map(xy)), cut.box)) return [p];
      const { inside, outside } = partition(p, cut.p, xy, lerp);
      if (inside.length > 2) {
        if (high(inside)) dropped = true;
        else kept.push(inside);
      }
      return outside;
    });
    if (!dropped) {
      b.idx.push(...ids);
      continue;
    }
    changed = true;
    for (const p of [...kept, ...pieces]) {
      const vs = p.map(([x, z, y, u, s, m]) => b.v(x, y, z, [color[3*j], color[3*j+1], color[3*j+2]],
        u, s, road[4*j+2], road[4*j+3], m / 255, lane[j]));
      for (let k = 2; k < vs.length; k++) b.idx.push(vs[0], vs[k - 1], vs[k]);
    }
  }
  return changed ? finish(b) : g;
}

// Původní pásy zůstávají na konci kvadrantu pro případ, že základní
// osy (base.bin) neprošly kontrolou. Odřízne je až příjemce s hotovou deskou.
export function joinRoads(a: RoadGeo, b: RoadGeo | null, vertices = a.mask.length, indices = a.index.length): RoadGeo {
  const concat = <T extends Float32Array | Uint8Array | Uint16Array | Uint32Array>(a: T, n: number, b?: T) => {
    const out = new (a.constructor as new (length: number) => T)(n + (b?.length ?? 0));
    out.set(a.subarray(0, n));
    if (b) out.set(b, n);
    return out;
  };
  return {
    position: concat(a.position, 3 * vertices, b?.position), color: concat(a.color, 3 * vertices, b?.color),
    road: concat(a.road, 4 * vertices, b?.road), mask: concat(a.mask, vertices, b?.mask),
    lane: concat(a.lane, vertices, b?.lane), index: concat(a.index, indices, b?.index.map(i => i + vertices)),
  };
}

export function stefanikQuads(input: RoadTileInput): RoadGeo[] {
  const { surface, ground, rest } = splitStefanik(input);
  return ground.map((base, i) => {
    if (!base) throw Error('Neúplné kvadranty Štefánikova mostu.');
    const extra = rest[i], quad = extra ? joinRoads(base, extra) : base;
    quad.stefanik = { vertices: base.mask.length, indices: base.index.length, surface,
      cut: extra && appendOutside(null, extra) };
    return quad;
  });
}

// Tři výřezy v jednom atlasu po 5 cm. Švy na skutečných hranách líce
// (s = 110 a 244); na severu včetně obou šikmých větví v souřadnicích u,r.
const width = 3712, height = 2048, scale = 20;
/** rozměry podrobné mapy krytu Štefánikova mostu v pixelech */
export const STEFANIK_SURFACE_SIZE = { width, height };
function project(band: number, x: number, z: number): Point {
  const s = axis.station(x, z), u = axis.lateral(x, z);
  if (band === 2) return [width / 2 + scale * u, 1100 + scale * (s - plan.skew * u - 242)];
  return [32 + scale * (s - (band === 0 ? plan.south : 110)), 270 + band * 540 + scale * u];
}

/** o kolik je líc krytu nad výškou mostovky, po které se chodí (m) */
export const STEFANIK_COVER_LIFT = 0.04;

/** Přenést přímo indexované trojúhelníky líce po zaokrouhlení #639,
 * ne znovu vzorkovat profil v osách. Jediná vrstva, i na výhybkách. */
export function stefanikSurfaceFaces(deck: BufferGeometry) {
  const position: number[] = [], uv: number[] = [];
  const { position: p, normal } = deck.attributes;
  const index = deck.getIndex();
  if (!index || !p || !normal) throw Error('Neúplná geometrie mostovky.');
  for (let i = 0; i < index.count; i += 3) {
    if (normal.getY(index.getX(i)) <= 0) continue;
    const ids = [index.getX(i), index.getX(i+1), index.getX(i+2)];
    const stations = ids.map(j => axis.station(p.getX(j), p.getZ(j)));
    const band = Math.max(...stations) <= 110.0001 ? 0 : Math.max(...stations) <= plan.widen + 0.0001 ? 1 : 2;
    if (Math.min(...stations) < [plan.south, 110, plan.widen][band] - 0.0001) throw Error('Chybí šev líce.');
    for (const j of ids) {
      const x = p.getX(j), z = p.getZ(j), [u, v] = project(band, x, z);
      position.push(x, p.getY(j) + STEFANIK_COVER_LIFT, z);
      uv.push(u / width, 1 - v / height);
    }
  }
  return { position: new Float32Array(position), uv: new Float32Array(uv) };
}

/**
 * Kolejnice na krytu mostu jako pásky se shaderem tramvajové trati (RoadMeshes): ocel se žlábkem jako jinde ve městě,
 * v textuře po 5 cm by z nich byly zubaté čáry. `rails` jsou dvojice levá, pravá; výšku dává `deckAt`, mimo desku pásek končí.
 * Výsledek patří kvadrantům dlaždice, takže nepřidá draw call.
 */
export function stefanikRailHeads(rails: readonly Point[][], deckAt: (x: number, z: number) => number | null): RoadGeo[] {
  const bufs = [0, 1, 2, 3].map(() => new Buf()), half = (RAIL_HEAD.to - RAIL_HEAD.from) / 2, middle = (RAIL_HEAD.to + RAIL_HEAD.from) / 2;
  const code = roadCode(0, false, 0, false, false, KIND.tram), asphalt: [number, number, number] = [73, 75, 78]; // jako kryt
  for (const [i, rail] of rails.entries()) {
    // spojený uzel výhybky opakuje krajní bod kolejnice; nulový úsek nemá směr
    const line = rail.filter((p, k) => !k || Math.hypot(p[0] - rail[k - 1][0], p[1] - rail[k - 1][1]) > 0.02);
    if (line.length < 2) continue;
    const u = i % 2 ? middle - 0.7175 : 0.7175 - middle, sides = [offsetEdge(line, u - half), offsetEdge(line, u + half)];
    let s0 = 0;
    for (let k = 1; k < line.length; k++) {
      const a = line[k - 1], b = line[k], length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const at = (t: number, side: 0 | 1): Point => {
        const p = sides[side][k - 1], q = sides[side][k];
        return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      };
      const on = (t: number) => deckAt(...at(t, 0)) !== null && deckAt(...at(t, 1)) !== null;
      // jemněji jen tam, kde se deska láme: pásek se nesmí propadnout pod kryt ani nad ním viset
      const bent = (t0: number, t1: number) => ([0, 1] as const).some((side) => [0.25, 0.5, 0.75].some((f) => {
        const h = [t0, t1, t0 + (t1 - t0) * f].map((t) => deckAt(...at(t, side)));
        return h[0] !== null && h[1] !== null && h[2] !== null && Math.abs(h[0] + (h[1] - h[0]) * f - h[2]) > 0.004;
      }));
      const n = Math.ceil(length / 8), parts = Array.from({ length: n }, (_, j) => [j / n, (j + 1) / n]);
      for (let next = parts.shift(); next; next = parts.shift()) {
        const [from, to] = next;
        if ((to - from) * length > 0.5 && (bent(from, to) || on(from) !== on(to))) { parts.unshift([from, (from + to) / 2], [(from + to) / 2, to]); continue; }
        const first = on(from), last = on(to);
        if (!first && !last) continue;
        // Každý kraj hlavy protíná šikmý řez jinde. Společný konec
        // nechával na druhé straně kolejnice až dva centimetry mezery.
        const limit = (side: 0 | 1) => {
          let inside = first ? from : to, outside = first ? to : from;
          for (let step = 0; step < 15; step++) {
            const t = (inside + outside) / 2;
            if (deckAt(...at(t, side)) !== null) inside = t; else outside = t;
          }
          return inside;
        };
        const x = (a[0] + b[0]) / 2, z = (a[1] + b[1]) / 2, out = bufs[(x >= 250 ? 1 : 0) + (z >= -750 ? 2 : 0)];
        const v = [from, to].flatMap((end, j) => ([0, 1] as const).map((side) => {
          const t = (j ? last : first) ? end : limit(side);
          const p = at(t, side);
          return out.v(p[0], deckAt(...p)! + 0.04 + RAIL_HEAD.lift, p[1], asphalt, (i % 2 ? 0.7175 : -0.7175) + u + (side ? half : -half), s0 + t * length, 1.45, code, 1);
        }));
        out.idx.push(v[0], v[1], v[2], v[1], v[3], v[2]);
      }
      s0 += length;
    }
  }
  return bufs.map((b) => ({ position: new Float32Array(b.pos), color: new Uint8Array(b.col), road: new Float32Array(b.road),
    mask: new Uint8Array(b.mask), lane: new Uint16Array(b.lane), index: new Uint32Array(b.idx) }));
}

/** barva asfaltu krytu: průměr vozovky ulice vedle i s kamenivem ze shaderu silnic */
export const COVER_ASPHALT = '#494b4e';

/** Pro místní materiál mostu. Všechny hlavy kolejnic se malují
 * až po žlábcích, aby ani na větvení další pás nesmazal předchozí. */
export function paintStefanikSurface(canvas: HTMLCanvasElement, data: SurfacePaint, resolution = 1) {
  canvas.width = width * resolution;
  canvas.height = height * resolution;
  const g = canvas.getContext('2d')!;
  const path = (points: Point[]) => {
    g.beginPath();
    g.moveTo(...points[0]);
    for (const p of points.slice(1)) g.lineTo(...p);
  };
  function stroke(line: Stroke, color: string) {
    path(line.path);
    g.strokeStyle = color;
    g.lineWidth = line.width;
    g.setLineDash(line.dash ? [3, 6] : []);
    g.stroke();
  }
  for (let band = 0; band < 3; band++) {
    g.save();
    g.scale(resolution, resolution);
    g.beginPath();
    g.rect(0, band * 540, width, band === 2 ? height - 1080 : 540);
    g.clip();
    const [u, v] = project(band, 0, 0), [a, b] = project(band, 1, 0), [c, d] = project(band, 0, 1);
    g.transform(a - u, b - v, c - u, d - v, u, v);
    g.lineJoin = g.lineCap = 'round';
    for (const l of data.asphalt) stroke(l, COVER_ASPHALT);
    g.lineCap = 'butt';
    for (const l of data.lanes) stroke(l, '#e8e6df');
    g.strokeStyle = '#e8e6df';
    g.lineWidth = 2.8;
    g.setLineDash([0.5, 0.5]);
    for (const crossing of data.zebras) {
      path(crossing);
      g.stroke();
    }
    for (const triangle of data.paint) {
      path(triangle);
      g.fillStyle = '#e8e6df';
      g.fill();
    }
    g.lineCap = 'round';
    for (const line of data.rails) stroke({ path: line, width: 0.16 }, '#222327');
    for (const line of data.rails) stroke({ path: line, width: 0.07 }, '#b7b6b2');
    g.restore();
  }
}

// Bez grafu a detailní dlaždice jen skutečné osy z ověřeného base.bin.
// Žádné domýšlení výhybek, předmostí nebo značení.
export function stefanikBasePaint(base: BaseData, ids: Set<number>): SurfacePaint {
  const asphalt = base.bridges.filter(r => main.includes(r.id)).map(r => ({ path: pointsOf(r.p), width: r.w }));
  const rails: Point[][] = [];
  for (const r of base.bridgeRails) if (ids.has(r.id)) {
    const path = pointsOf(r.p);
    asphalt.push({ path, width: 3 });
    for (const side of [-1, 1]) rails.push(offsetEdge(path, side * 0.7175));
  }
  return { asphalt, rails, zebras: [], paint: [], lanes: [] };
}
