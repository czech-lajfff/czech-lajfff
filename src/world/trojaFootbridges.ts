import { BoxGeometry, BufferGeometry, Float32BufferAttribute, Matrix4, Vector3 } from 'three';
import type { RoadRec, TerrainData } from '../data/types';
import type { RiverMask } from './river';
import type { Terrain } from './Terrain';
import type { DeckSeg } from './bridgeEdges';

/**
 * Dvě služební lávky přes slalomový kanál v Troji. OSM vede každou jako tři cesty: schody, plošinu a schody. Obecný most by
 * z každé udělal samostatnou desku 6,5 m nad vodou s nájezdem dlouhým desítky metrů. Data IPR tu žádný most nemají.
 */
export const TROJA_FOOTBRIDGES = [[313849646, 313849648, 313849649], [313849647, 313849650, 313849651]] as const;
/** Pozinkovaná ocel podle fotografií (Wikimedia Commons, „Troja, sportovní kanál, vjezd (01)“, ŠJů, CC BY-SA 3.0). */
export const TROJA_STEEL = '#8f979b';
/** beton patek podle téže fotografie */
export const TROJA_CONCRETE = '#9c9c98';
/** světlá dlažba dělicí zdi podle ortofota ČÚZK */
export const TROJA_PAVING = '#b9b3a5';
/** spáry a mokrý pás při hladině */
export const TROJA_WET = '#5f625c';
/** délka betonového dílu (m) a výška vlhkého pásu nad hladinou */
const JOINT = 5.5, WET = 0.45;
/** výšky nad hladinou kanálu (odhad z fotografie): plošina a koruna patky */
const DECK = 2.95, LEDGE = 0.45;
const HW = 0.6, LEDGE_HW = 1.3, RAIL = 1.05;
/** pochozí díl, u dělicí zdi s přesným tvarem podlahy */
type Span = DeckSeg & { floorAt?: (x: number, z: number) => number | null };
type Wall = { ax: number; az: number; bx: number; bz: number; base: number; top: number };
type Flat = [x: number, z: number];

/** tyč obdélníkového průřezu mezi dvěma body */
function bar(a: Vector3, b: Vector3, w: number, h = w): BufferGeometry {
  const g = new BoxGeometry(w, h, a.distanceTo(b));
  const up = Math.abs(b.y - a.y) > 0.99 * a.distanceTo(b) ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0);
  return g.applyMatrix4(new Matrix4().lookAt(b, a, up).setPosition(a.clone().lerp(b, 0.5)));
}

/**
 * Dělicí zeď mezi slalomovým kanálem a řekou nad ostrovem: v OSM je to jen úzký pruh mezi dvěma vodními plochami a DMR
 * v něm má většinou dno. Hrany jsou z OSM (cesta 172484551 a relace 19221), hrot a konec holého betonu (x = 449) z ortofota
 * ČÚZK, koruna z bodů DMR, které na zdi leží (x = 456–474 a 396). Řádek: x, hrana kanálu, hrana řeky, koruna.
 */
const DAM: readonly (readonly [x: number, channel: number, river: number, y: number])[] = [
  [483.6, -2778.2, -2777.8, -3.75], [482.2, -2779.2, -2776.9, -3.75], [480.2, -2779.5, -2776.6, -3.75], [459, -2783, -2779.8, -3.8],
  [449, -2784.6, -2781.2, -4.25], [432, -2787.4, -2783.7, -4.8], [414, -2790.3, -2786.3, -5.35], [396, -2793.7, -2789, -5.9],
  [378, -2797.2, -2791.6, -5.95], [366, -2799.6, -2789.7, -5.9], [358, -2801.2, -2790.9, -5.85],
];
const PAVED_TO = 449;
/** délka dílu líce (m), po kterém se zjišťuje hladina */
const FACE = 2;
/** výška koruny zdi, dál než `reach` od ní undefined */
export function trojaDamAt(x: number, z: number, reach = 0): number | undefined {
  const i = DAM.findIndex((d) => d[0] <= x);
  if (i < 1) return;
  const [a, b] = [DAM[i - 1], DAM[i]], t = (x - a[0]) / (b[0] - a[0]), v = (k: 1 | 2 | 3) => a[k] + (b[k] - a[k]) * t;
  return z >= v(1) - reach && z <= v(2) + reach ? v(3) : undefined;
}

/**
 * Body výškové mřížky pod zdí pod hladinu. Mřížka má 10 m a na zdi leží jen tři body, bez úpravy z nich vedle úzké zdi
 * vyčnívaly světlé klíny; podle ortofota je z obou stran voda. Totéž platí pro dva body u jezu jižně od zdi, kde svah
 * od mělčího dna nad jezem vyčníval pod ním. Hloubku bere z nejhlubšího sousedního bodu ve vodě.
 */
export function sinkTrojaDam(data: TerrainData, river: Pick<RiverMask, 'isWater'>): number {
  const { x0, z0, cell, nx, nz, heights } = data, found: [number, number][] = [];
  const clamp = (v: number, n: number) => Math.max(1, Math.min(n - 2, v));
  for (let iz = clamp(Math.floor((-2805 - z0) / cell), nz); iz <= clamp(Math.ceil((-2760 - z0) / cell), nz); iz++) {
    for (let ix = clamp(Math.floor((372 - x0) / cell), nx); ix <= clamp(Math.ceil((484 - x0) / cell), nx); ix++) {
      const x = x0 + ix * cell, z = z0 + iz * cell, i = iz * nx + ix;
      if (x < 372 || (trojaDamAt(x, z, 1.5) === undefined && !(Math.abs(x - 460) < 5 && z > -2775))) continue;
      const wet = [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([a, b]) => river.isWater(x + a * cell, z + b * cell)).map(([a, b]) => heights[i + a + b * nx]);
      if (wet.length && Math.min(...wet) < heights[i]) found.push([i, Math.min(...wet)]);
    }
  }
  for (const [i, h] of found) heights[i] = h;
  return found.length;
}

function dam(terrain: Pick<Terrain, 'heightAt' | 'isWater' | 'waterLevelAt'>, spans: Span[], walls: Wall[], navigation: Wall[]) {
  // Mezi uzly bývá dno hlouběji než v nich, proto se bere nejnižší bod obou sousedních dílů.
  const bed = (x: number, c: number, r: number) => Math.min(...[c - 1, c, (c + r) / 2, r, r + 1].map((z) => terrain.heightAt(x, z)));
  const parts = DAM.slice(1).map((b, i) => Math.min(...Array.from({ length: 11 }, (_, k) => {
    const a = DAM[i], at = (j: 0 | 1 | 2) => a[j] + ((b[j] - a[j]) * k) / 10;
    return bed(at(0), at(1), at(2));
  })));
  const bottom = DAM.map((_, i) => Math.min(parts[i] ?? Infinity, parts[i - 1] ?? Infinity) - 0.5);
  const quads = (faces: Vector3[][]): BufferGeometry => {
    const g = new BufferGeometry(), pos = faces.flat().flatMap((v) => [v.x, v.y, v.z]);
    g.setAttribute('position', new Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.setIndex(faces.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((k) => i * 4 + k)));
    g.computeVertexNormals();
    return g;
  };
  const concrete: Vector3[][] = [], paving: Vector3[][] = [], wet: Vector3[][] = [], joints: Vector3[][] = [];
  /** hladina u líce: vedle zdi, v místě bez vody dolní voda */
  const LOW = Math.min(...[-2796, -2780].map((z) => terrain.isWater(420, z) ? terrain.waterLevelAt(420, z) : Infinity));
  const levelAt = (x: number, z: number) => terrain.isWater(x, z) ? terrain.waterLevelAt(x, z) : LOW;
  const v = (i: number, side: 1 | 2, y = DAM[i][3]) => new Vector3(DAM[i][0], y, DAM[i][side]);
  const wall = (i: number, a: 1 | 2, j: number, b: 1 | 2) => {
    const [p, q] = [v(i, a), v(j, b)], [low, end] = [v(i, a, bottom[i]), v(j, b, bottom[j])];
    const len = Math.hypot(q.x - p.x, q.z - p.z) || 1, nx = (p.z - q.z) / len, nz = (q.x - p.x) / len;
    // U jezu se hladina podél líce mění skokem, líc se proto dělí tam, kde se mění.
    const n = Math.ceil(len / FACE), levels = Array.from({ length: n }, (_, k) => {
      const m = p.clone().lerp(q, (k + 0.5) / n);
      return levelAt(m.x - nx * 4, m.z - nz * 4);
    });
    for (let k = 0, to; k < n; k = to) {
      for (to = k + 1; to < n && Math.abs(levels[to] - levels[k]) < 0.05;) to++;
      const level = levels[k], [c, d] = [p.clone().lerp(q, k / n), p.clone().lerp(q, to / n)], [e, f] = [low.clone().lerp(end, k / n), low.clone().lerp(end, to / n)];
      const base = Math.min(e.y, f.y);
      // Plavec zdí neprojde. Kde je koruna nízko nad vodou, dá se na ni vylézt. Díly jsou krátké, aby stěna podle nižšího
      // konce nepřečnívala korunu a nezastavila chodce nahoře.
      if (i !== j && Math.min(c.y, d.y) > level + 1.3) {
        const steps = Math.ceil(Math.abs(c.y - d.y) / 0.15) || 1;
        for (let h = 0; h < steps; h++) {
          const [m, o] = [c.clone().lerp(d, h / steps), c.clone().lerp(d, (h + 1) / steps)];
          walls.push({ ax: m.x, az: m.z, bx: o.x, bz: o.z, base, top: Math.min(m.y, o.y) });
        }
      }
      // mokrý pás od dna kousek nad hladinu, nad ním suchý beton
      const line = level + WET, damp = (top: Vector3) => top.clone().setY(Math.min(line, top.y - 0.1));
      concrete.push([c, d, damp(d), damp(c)]);
      wet.push([damp(c), damp(d), f, e]);
      navigation.push({ ax: c.x, az: c.z, bx: d.x, bz: d.z, base, top: Math.max(c.y, d.y) });
    }
  };
  wall(0, 1, 0, 2);
  for (let i = 1; i < DAM.length; i++) {
    const [a, b] = [DAM[i - 1], DAM[i]];
    (a[0] <= PAVED_TO ? paving : concrete).push([v(i - 1, 2), v(i, 2), v(i, 1), v(i - 1, 1)].reverse());
    wall(i, 1, i - 1, 1);
    wall(i - 1, 2, i, 2);
    // Podlaha má přesný tvar koruny, i v lomech a kde se mění šířka; `hw` jen zapisuje díl do mřížky, proto s rezervou.
    spans.push({ ax: a[0], az: (a[1] + a[2]) / 2, bx: b[0], bz: (b[1] + b[2]) / 2, ha: a[3], hb: b[3],
      hw: Math.max(a[2] - a[1], b[2] - b[1]) / 2 + 0.5, floorAt: (x, z) => trojaDamAt(x, z) ?? null });
  }
  wall(DAM.length - 1, 2, DAM.length - 1, 1);
  // dilatační spáry přes korunu a oba líce až k mokrému pásu
  for (let x = DAM[1][0] - JOINT; x > DAM[DAM.length - 1][0]; x -= JOINT) {
    const i = DAM.findIndex((d) => d[0] <= x), [a, b] = [DAM[i - 1], DAM[i]], w = 0.03, out = 0.015;
    const at = (X: number, k: 1 | 2 | 3) => a[k] + ((b[k] - a[k]) * (X - a[0])) / (b[0] - a[0]);
    const y = at(x, 3) + out, [c, r] = [at(x, 1) - out, at(x, 2) + out];
    joints.push([new Vector3(x - w, y, r), new Vector3(x + w, y, r), new Vector3(x + w, y, c), new Vector3(x - w, y, c)]);
    for (const [z, side] of [[c, -1], [r, 1]] as const) {
      const low = Math.min(levelAt(x, z + side * 4) + WET, y - 0.1);
      const face = [new Vector3(x - w, y, z), new Vector3(x + w, y, z), new Vector3(x + w, low, z), new Vector3(x - w, low, z)];
      joints.push(side < 0 ? face : face.reverse());
    }
  }
  return { concrete: quads(concrete), paving: quads(paving), wet: quads(wet), joints: quads(joints) };
}

export function trojaFootbridges(roads: readonly Pick<RoadRec, 'id' | 'p'>[], terrain: Pick<Terrain, 'heightAt' | 'isWater' | 'waterLevelAt'>) {
  const ids = new Set<number>(), spans: Span[] = [], walls: Wall[] = [], navigation: Wall[] = [];
  /** nosné díly i z dálky, zábradlí a stupně jen zblízka, patky z betonu */
  const frame: BufferGeometry[] = [], detail: BufferGeometry[] = [], ledges: BufferGeometry[] = [], paving: BufferGeometry[] = [], wet: BufferGeometry[] = [], joints: BufferGeometry[] = [];
  for (const way of TROJA_FOOTBRIDGES) {
    const [stairA, platform, stairB] = way.map((id) => roads.find((r) => r.id === id));
    if (!stairA || !platform || !stairB) continue;
    const p = platform.p, tops: Flat[] = [[p[0], p[1]], [p[p.length - 2], p[p.length - 1]]];
    const feet: Flat[] = [[stairA.p[0], stairA.p[1]], [stairB.p[0], stairB.p[1]]];
    const cx = (tops[0][0] + tops[1][0]) / 2, cz = (tops[0][1] + tops[1][1]) / 2;
    if (!terrain.isWater(cx, cz)) continue;
    const water = terrain.waterLevelAt(cx, cz), y = water + DECK;
    const span = Math.hypot(tops[1][0] - tops[0][0], tops[1][1] - tops[0][1]);
    const ux = (tops[1][0] - tops[0][0]) / span, uz = (tops[1][1] - tops[0][1]) / span;
    /** bod na lávce: s podél plošiny, n napříč */
    const at = (s: number, n: number, h: number) => new Vector3(tops[0][0] + s * ux - n * uz, h, tops[0][1] + s * uz + n * ux);
    const guard = (a: Vector3, b: Vector3, base: number, top: number) => walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base, top });
    for (const id of way) ids.add(id);

    frame.push(bar(at(0, 0, y - 0.06), at(span, 0, y - 0.06), HW * 2, 0.12));
    spans.push({ ax: tops[0][0], az: tops[0][1], bx: tops[1][0], bz: tops[1][1], ha: y, hb: y, hw: HW });
    for (const n of [-HW, HW]) {
      frame.push(bar(at(0, n, y + RAIL), at(span, n, y + RAIL), 0.05));
      detail.push(bar(at(0, n, y + 0.55), at(span, n, y + 0.55), 0.04));
      const posts = Math.round(span / 1.5);
      for (let i = 0; i <= posts; i++) detail.push(bar(at((span * i) / posts, n, y), at((span * i) / posts, n, y + RAIL), 0.04));
      guard(at(0, n, 0), at(span, n, 0), y - 0.12, y + RAIL);
    }

    for (const [k, [fx, fz]] of feet.entries()) {
      const top = k ? span : 0, dir = k ? 1 : -1;
      const run = Math.abs((fx - tops[k][0]) * ux + (fz - tops[k][1]) * uz), foot = top + dir * run;
      // Na dělicí zdi stojí schody přímo na koruně.
      const onDam = trojaDamAt(fx, fz, 0.5), floor = onDam ?? water + LEDGE;
      // Patka sahá od nohou lávky až tam, kde je břeh stejně vysoko; na úzké dělicí hrázi končí metr za schody.
      let reach = 1;
      for (let d = 1; d <= 8; d += 0.25) {
        const q = at(foot + dir * d, 0, 0);
        if (terrain.heightAt(q.x, q.z) >= floor - 0.1) { reach = d; break; }
      }
      const inner = top - dir * 0.3, outer = foot + dir * reach;
      let bottom = floor - 1;
      for (let i = 0; i <= 8; i++) for (const n of [-LEDGE_HW, LEDGE_HW]) {
        const q = at(inner + ((outer - inner) * i) / 8, n, 0);
        bottom = Math.min(bottom, terrain.heightAt(q.x, q.z) - 0.3);
      }
      // horní plocha patky nesmí splývat s korunou zdi
      const cap = onDam === undefined ? floor : floor - 0.02, mid = (bottom + cap) / 2;
      ledges.push(bar(at(inner, 0, mid), at(outer, 0, mid), LEDGE_HW * 2, cap - bottom));
      const [i0, o0] = [at(inner, 0, 0), at(outer, 0, 0)];
      spans.push({ ax: i0.x, az: i0.z, bx: o0.x, bz: o0.z, ha: floor, hb: floor, hw: LEDGE_HW });
      const corners = [at(inner, -LEDGE_HW, 0), at(inner, LEDGE_HW, 0), at(outer, LEDGE_HW, 0), at(outer, -LEDGE_HW, 0)];
      for (let i = 0; i < 4; i++) {
        const a = corners[i], b = corners[(i + 1) % 4];
        navigation.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z, base: bottom, top: floor });
      }

      const steps = Math.round((y - floor) / 0.23);
      for (let i = 1; i < steps; i++) detail.push(bar(at(foot - (dir * run * i) / steps, -HW, floor + ((y - floor) * i) / steps), at(foot - (dir * run * i) / steps, HW, floor + ((y - floor) * i) / steps), 0.2, 0.03));
      for (const n of [-HW, HW]) {
        frame.push(bar(at(top, n, floor), at(top, n, y), 0.1), bar(at(foot, n, floor), at(top, n, y), 0.05, 0.14));
        detail.push(bar(at(foot, n, floor + RAIL), at(top, n, y + RAIL), 0.05), bar(at(foot, n, floor), at(foot, n, floor + RAIL), 0.05),
          bar(at(top, n, floor + 1.4), at(top - dir * 1.9, n, y - 0.12), 0.06));
        guard(at(foot, n, 0), at(top, n, 0), floor, y + RAIL);
      }
      spans.push({ ax: fx, az: fz, bx: tops[k][0], bz: tops[k][1], ha: floor, hb: y, hw: HW });
    }
  }
  if (ids.size) {
    const parts = dam(terrain, spans, walls, navigation);
    ledges.push(parts.concrete);
    paving.push(parts.paving);
    wet.push(parts.wet);
    joints.push(parts.joints);
  }
  return { ids, spans, walls, navigation, frame, detail, ledges, paving, wet, joints };
}
